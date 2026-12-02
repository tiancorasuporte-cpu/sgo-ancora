import { createFileRoute } from "@tanstack/react-router";

import type { StoredPdf } from "@/server/doc-store";

// NFS-e/NF-e fazem várias idas à Omie (+ download). 8s estourava em produção
// ("Renovação Omie excedeu 8000ms" → 503 no /d/*).
const OMIE_REFRESH_MS = 25_000;
// Consulta de 1 título (status). Se estourar, vale o status gravado no banco.
const OMIE_STATUS_MS = 8_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} excedeu ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function plainResponse(body: string, status: number, extraHeaders?: HeadersInit) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "private, no-store",
      ...extraHeaders,
    },
  });
}

export const Route = createFileRoute("/d/$token")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const { ensureSchema } = await import("@/db/schema");
          await ensureSchema();
          const {
            getDocLinkRow,
            looksLikeEphemeralOmieUrl,
            touchDocLink,
          } = await import("@/db/doc-links");
          const { closedReceivablePublicMessage } = await import("@/server/omie/status");
          const row = await getDocLinkRow(params.token);
          if (!row) {
            return plainResponse("Documento não encontrado ou expirado.", 404);
          }

          let dueItemStatus: string | null = null;
          let dueItemType: string | null = null;
          let dueItemDoc: string | null = null;
          let omieStatus: string | null = null;
          let reserve: StoredPdf | null = null;
          let boletoChanged = false;

          // Com due_item_id: tenta PDF/link fresco na Omie (URLs assinadas expiram).
          // Timeout curto — retries longos da Omie estouram o Cloudflare (502).
          if (row.dueItemId) {
            const { getDueItemById } = await import("@/db/due-items");
            const dueItem = await getDueItemById(row.dueItemId);
            if (dueItem) {
              dueItemStatus = dueItem.status;
              dueItemType = dueItem.itemType;
              dueItemDoc = dueItem.documentNumber;
            }

            // Banco diz pago/cancelado e a URL salva é efêmera: responde sem tentar o PDF
            // (Omie não regenera PDF de título liquidado). Antes confirma o título na Omie —
            // o banco já fechou título em aberto e o cliente recebia "já foi pago" à toa.
            if (looksLikeEphemeralOmieUrl(row.targetUrl)) {
              const earlyClosed = closedReceivablePublicMessage({
                itemType: dueItemType,
                status: dueItemStatus,
                documentNumber: dueItemDoc,
              });
              if (earlyClosed) {
                let openStatus: string | null = null;
                if (dueItem) {
                  try {
                    const { verifyDueItemOpenLive } = await import("@/server/omie/receivable-live");
                    const live = await withTimeout(
                      verifyDueItemOpenLive(dueItem),
                      OMIE_STATUS_MS,
                      "Checagem de status Omie",
                    );
                    if (live.ok && live.open) openStatus = live.status?.trim() || "A VENCER";
                  } catch (error) {
                    console.warn("[doc-link] checagem de status Omie falhou", error);
                  }
                }
                if (!openStatus) {
                  await touchDocLink(row.token);
                  return plainResponse(earlyClosed, 410);
                }
                // Omie confirma em aberto: ignora o status do banco e segue para renovar o PDF.
                dueItemStatus = openStatus;
              }
            }

            // Cópia própria do PDF (guardada no envio ou no primeiro clique): abre sem depender da Omie.
            // O endereço que a Omie devolve vence em cerca de um dia.
            const store = dueItem ? await import("@/server/doc-store") : null;
            if (dueItem && store) {
              const stored = await store.readStoredPdf(dueItem.id);
              if (stored && store.isStoredPdfOutdated(stored, dueItem)) {
                // Vencimento ou valor do boleto mudou depois da cópia: não entrega boleto antigo.
                boletoChanged = true;
              } else if (stored) {
                if (!store.shouldRecheckStoredPdf(stored, dueItem)) {
                  await touchDocLink(row.token);
                  return store.storedPdfResponse(stored);
                }
                // Boleto guardado há dias: confere na Omie se foi reemitido; se ela falhar, vale a cópia.
                reserve = stored;
              }
            }

            try {
              // Consulta com memória curta: clique repetido (ou logo após o envio) não vai à Omie de novo.
              // A Omie recusa consulta repetida e, insistindo, bloqueia a chave da empresa por 30 min.
              const outcome = await withTimeout(
                (async () => {
                  const { listOmieApps } = await import("@/server/omie/client");
                  const { resolveDueItemPdfCached } = await import("@/server/omie/doc-pdf-cache");
                  if (!dueItem) return null;
                  const app = listOmieApps().find((entry) => entry.id === dueItem.omieAppId);
                  if (!app) return null;
                  return resolveDueItemPdfCached(app, dueItem);
                })(),
                OMIE_REFRESH_MS,
                "Renovação Omie",
              );
              const refreshed = outcome?.result ?? null;
              if (outcome && outcome.source === "omie" && !refreshed?.link && !refreshed?.document) {
                console.warn("[doc-link] Omie não devolveu o PDF", {
                  token: row.token,
                  dueItemId: row.dueItemId,
                  status: refreshed?.status ?? null,
                });
              }

              if (refreshed) {
                omieStatus = refreshed.status;
                const freshUrl =
                  refreshed.link?.trim() ||
                  (refreshed.document?.url ? refreshed.document.url.trim() : "") ||
                  "";
                const freshIsHttp = Boolean(freshUrl && /^https?:\/\//i.test(freshUrl));

                // Guarda a cópia e entrega daqui. Se não der para baixar o PDF, segue com o endereço da Omie.
                if (dueItem && store && (freshIsHttp || refreshed.document?.base64)) {
                  const saved = await store.storePdfFromResult(dueItem, refreshed);
                  if (saved) {
                    await touchDocLink(
                      row.token,
                      freshIsHttp && looksLikeEphemeralOmieUrl(row.targetUrl) ? freshUrl : null,
                    );
                    return store.storedPdfResponse(saved);
                  }
                }

                if (freshIsHttp) {
                  // Redirect sempre com URL fresca; só persiste se a antiga era efêmera
                  // (evita contaminar o link salvo com outro documento no refresh).
                  if (looksLikeEphemeralOmieUrl(row.targetUrl)) {
                    await touchDocLink(row.token, freshUrl);
                  } else {
                    await touchDocLink(row.token);
                  }
                  return Response.redirect(freshUrl, 302);
                }
                if (refreshed.document?.base64) {
                  const raw = refreshed.document.base64.includes(",")
                    ? refreshed.document.base64.slice(refreshed.document.base64.indexOf(",") + 1)
                    : refreshed.document.base64;
                  const bytes = Buffer.from(raw, "base64");
                  const filename =
                    refreshed.document.filename?.replace(/[^\w.\-]+/g, "_") ||
                    `documento-${row.dueItemId}.pdf`;
                  await touchDocLink(row.token);
                  return new Response(bytes, {
                    status: 200,
                    headers: {
                      "Content-Type": refreshed.document.mimetype || "application/pdf",
                      "Content-Disposition": `inline; filename="${filename}"`,
                      "Cache-Control": "private, no-store",
                    },
                  });
                }

                const closedMsg = closedReceivablePublicMessage({
                  itemType: dueItemType,
                  status: dueItemStatus,
                  omieStatus: refreshed.status,
                  documentNumber: refreshed.documentNumber ?? dueItemDoc,
                });
                if (closedMsg) {
                  await touchDocLink(row.token);
                  return plainResponse(closedMsg, 410);
                }
              }
            } catch (error) {
              console.warn("[doc-link] refresh Omie falhou/timeout, usando URL salva", error);
            }

            // A Omie não respondeu (ou recusou) e não disse que o título fechou: vale a cópia guardada.
            if (reserve && store) {
              await touchDocLink(row.token);
              return store.storedPdfResponse(reserve);
            }
          }

          // Sem refresh: a URL salva é da Omie e pode ter expirado. Confere se ainda abre —
          // se abrir, entrega o PDF gravado no envio; só avisa quando ela morreu de fato.
          if (looksLikeEphemeralOmieUrl(row.targetUrl) && row.dueItemId) {
            await touchDocLink(row.token);

            const closedMsg = closedReceivablePublicMessage({
              itemType: dueItemType,
              status: dueItemStatus,
              omieStatus,
              documentNumber: dueItemDoc,
            });
            if (closedMsg) {
              return plainResponse(closedMsg, 410);
            }

            const { isSavedDocumentUrlAlive } = await import("@/server/omie/doc-pdf-cache");
            // Boleto que mudou: a URL salva é do boleto antigo, não serve de reserva.
            if (!boletoChanged && (await isSavedDocumentUrlAlive(row.targetUrl))) {
              return Response.redirect(row.targetUrl, 302);
            }

            return plainResponse(
              "Não foi possível renovar o PDF na Omie agora. Tente de novo em instantes ou baixe pelo painel Vencimentos.",
              503,
              { "Retry-After": "30" },
            );
          }

          await touchDocLink(row.token);
          return Response.redirect(row.targetUrl, 302);
        } catch (error) {
          console.error("[doc-link]", error);
          return plainResponse("Falha ao abrir documento.", 500);
        }
      },
    },
  },
});
