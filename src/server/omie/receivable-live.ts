import "@tanstack/react-start/server-only";

import type { DueItem } from "@/db/schema";
import { listOmieApps, omieCall, type OmieAppConfig } from "@/server/omie/client";
import {
  isCancelledReceivableStatus,
  isClosedReceivableStatus,
  isOpenReceivableStatus,
  isPaidReceivableStatus,
} from "@/server/omie/status";

/**
 * Por parcela (app+omie_code+due): boleto + uma nota ligada (se houver).
 * Antes só ficava o boleto e a NF sumia da tela/envio (ex.: Marcenaria Rossi).
 * Templates WABA já fatiam em lotes de 2–3 links.
 */
export function preferPayableDocsPerTitle(items: DueItem[]): DueItem[] {
  const groups = new Map<string, DueItem[]>();
  const passthrough: DueItem[] = [];

  for (const item of items) {
    const code = item.omieCode;
    if (!code) {
      passthrough.push(item);
      continue;
    }
    const key = `${item.omieAppId}|${code}|${item.dueDate.slice(0, 10)}`;
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }

  const picked: DueItem[] = [...passthrough];
  for (const list of groups.values()) {
    const boleto = list.find((row) => row.itemType === "boleto");
    const nfe = list.find((row) => row.itemType === "nfe");
    const nfse = list.find((row) => row.itemType === "nfse");
    const fiscal = nfe ?? nfse;
    if (boleto && fiscal) {
      picked.push(boleto, fiscal);
      continue;
    }
    if (boleto) {
      picked.push(boleto);
      continue;
    }
    picked.push(fiscal ?? list[0]!);
  }
  return picked;
}

/** Extrai nCodTitulo do item (boleto, titulo:, ou …:titulo:N). */
export function tituloCodeFromDueItem(item: {
  itemType: string;
  omieCode: number | null;
  integrationCode: string | null;
}): number | null {
  const integ = item.integrationCode?.trim() || "";
  const tituloMatch = /(?:^|:)titulo:(\d+)/i.exec(integ);
  if (tituloMatch) {
    const n = Number(tituloMatch[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (item.itemType === "boleto" && item.omieCode && item.omieCode > 0) return item.omieCode;
  // Companions fiscais costumam gravar omie_code = nCodTitulo.
  if ((item.itemType === "nfe" || item.itemType === "nfse") && item.omieCode && item.omieCode > 0) {
    return item.omieCode;
  }
  return null;
}

function flattenTituloRecord(hit: Record<string, unknown>) {
  const cab = (
    (hit["cabecTitulo"] as Record<string, unknown> | undefined) ??
    (hit["Cabecalho"] as Record<string, unknown> | undefined) ??
    (hit["cabecalho"] as Record<string, unknown> | undefined) ??
    (hit["detalhes"] as Record<string, unknown> | undefined) ??
    (hit["Detalhes"] as Record<string, unknown> | undefined) ??
    {}
  ) as Record<string, unknown>;
  const resumo = (
    (hit["resumo"] as Record<string, unknown> | undefined) ??
    (hit["Resumo"] as Record<string, unknown> | undefined) ??
    {}
  ) as Record<string, unknown>;
  return { ...hit, ...resumo, ...cab };
}

function statusFromTituloRecord(record: Record<string, unknown>) {
  const candidates = [
    record["cStatus"],
    record["status_titulo"],
    record["cDesStatus"],
    record["status"],
    record["cLiquidado"],
    record["cStatusTitulo"],
  ];
  for (const raw of candidates) {
    const value = String(raw ?? "").trim();
    if (value) return value;
  }
  return null;
}

function recordTituloCode(record: Record<string, unknown>) {
  const n =
    Number(record["nCodTitulo"] ?? record["codigo_lancamento_omie"] ?? record["nCodigoTitulo"] ?? 0) ||
    0;
  return n > 0 ? n : null;
}

/** Omie às vezes deixa cStatus “aberto” mas já preenche data/valor de pagamento. */
function hasPaymentEvidence(record: Record<string, unknown>) {
  const payDate = String(
    record["dDtPagamento"] ??
      record["data_pagamento"] ??
      record["dDtCredito"] ??
      record["dDtLiquidacao"] ??
      "",
  ).trim();
  if (payDate && payDate !== "00/00/0000" && !/^0+\/0+\/0+$/.test(payDate)) {
    return true;
  }

  const paidFlag = String(record["cLiquidado"] ?? record["liquidado"] ?? "")
    .trim()
    .toUpperCase();
  if (paidFlag === "S" || paidFlag === "SIM" || paidFlag === "1") return true;

  const valorPago = Number(
    record["nValPago"] ?? record["valor_pago"] ?? record["nValorPago"] ?? record["nValLiquidado"] ?? 0,
  );
  const valorTitulo = Number(
    record["nValorTitulo"] ?? record["valor_documento"] ?? record["nValDocumento"] ?? 0,
  );
  if (Number.isFinite(valorPago) && valorPago > 0) {
    if (!Number.isFinite(valorTitulo) || valorTitulo <= 0) return true;
    if (valorPago >= valorTitulo * 0.99) return true;
  }
  return false;
}

type TituloVerdict =
  | { kind: "open"; status: string | null }
  | { kind: "closed"; status: string | null; closedAs: "RECEBIDO" | "CANCELADO" }
  /** Omie respondeu, mas sem status reconhecível: não prova aberto nem pago. */
  | { kind: "unknown"; status: string | null };

function interpretTituloOpen(record: Record<string, unknown>): TituloVerdict {
  const status = statusFromTituloRecord(record);

  if (isCancelledReceivableStatus(status)) {
    return { kind: "closed", status, closedAs: "CANCELADO" };
  }
  if (isPaidReceivableStatus(status) || isClosedReceivableStatus(status)) {
    return { kind: "closed", status, closedAs: "RECEBIDO" };
  }
  if (hasPaymentEvidence(record)) {
    return { kind: "closed", status: status || "RECEBIDO", closedAs: "RECEBIDO" };
  }
  if (isOpenReceivableStatus(status)) {
    return { kind: "open", status };
  }
  return { kind: "unknown", status };
}

type TituloLookup = { found: true; record: Record<string, unknown> } | { found: false };

/**
 * Busca 1 título na Omie. Erro de API (REDUNDANT, bloqueio, rede) sobe como exceção:
 * antes virava "sem registro" e o título era gravado como RECEBIDO sem ter sido pago.
 */
async function fetchTituloLive(app: OmieAppConfig, nCodTitulo: number): Promise<TituloLookup> {
  // ContaReceber é a fonte mais confiável para 1 título.
  try {
    const cr = await omieCall<Record<string, unknown>>(
      app,
      "/financas/contareceber/",
      "ConsultarContaReceber",
      { codigo_lancamento_omie: nCodTitulo },
    );
    const flat = flattenTituloRecord(cr);
    const code = recordTituloCode(flat);
    if (!code || code === nCodTitulo) return { found: true, record: flat };
  } catch {
    // tenta PesquisarLancamentos abaixo (se também falhar, o erro sobe)
  }

  const response = await omieCall<{
    titulosEncontrados?: Record<string, unknown>[];
  }>(app, "/financas/pesquisartitulos/", "PesquisarLancamentos", {
    nPagina: 1,
    nRegPorPagina: 5,
    nCodTitulo,
    cNatureza: "R",
  });
  const hits = response.titulosEncontrados ?? [];
  for (const hit of hits) {
    const flat = flattenTituloRecord(hit);
    const code = recordTituloCode(flat);
    if (code === nCodTitulo) return { found: true, record: flat };
  }
  // Sem match explícito: se veio 1 e o filtro foi por código, usa.
  if (hits.length === 1) return { found: true, record: flattenTituloRecord(hits[0]!) };

  return { found: false };
}

/**
 * A Omie recusa a 3ª consulta idêntica em 60s ("Consumo redundante detectado").
 * Um envio manual consulta o mesmo título várias vezes (prévia, gate, link por telefone,
 * pós-envio), então a resposta é reaproveitada por alguns segundos.
 */
const LIVE_OK_TTL_MS = 45_000;
/** Erro fica guardado por menos tempo: não insiste na Omie, mas tenta de novo logo. */
const LIVE_ERROR_TTL_MS = 15_000;
const LIVE_CACHE_MAX = 500;

type LiveCacheEntry = { expiresAt: number; lookup: Promise<TituloLookup> };
const liveCache = new Map<string, LiveCacheEntry>();

function fetchTituloLiveCached(app: OmieAppConfig, nCodTitulo: number): Promise<TituloLookup> {
  const key = `${app.id}|${nCodTitulo}`;
  const now = Date.now();
  const hit = liveCache.get(key);
  if (hit && hit.expiresAt > now) return hit.lookup;

  if (liveCache.size >= LIVE_CACHE_MAX) {
    for (const [entryKey, entry] of liveCache) {
      if (entry.expiresAt <= now) liveCache.delete(entryKey);
    }
  }

  const entry: LiveCacheEntry = {
    expiresAt: now + LIVE_OK_TTL_MS,
    lookup: fetchTituloLive(app, nCodTitulo),
  };
  entry.lookup.catch(() => {
    entry.expiresAt = Math.min(entry.expiresAt, Date.now() + LIVE_ERROR_TTL_MS);
  });
  liveCache.set(key, entry);
  return entry.lookup;
}

export type LiveOpenCheck =
  | { ok: true; open: true; status: string | null; nCodTitulo: number }
  | {
      ok: true;
      open: false;
      status: string | null;
      nCodTitulo: number;
      closedAs: "RECEBIDO" | "CANCELADO";
    }
  | { ok: false; error: string; nCodTitulo: number | null };

/**
 * Confirma na Omie se o título ainda está cobrável.
 * - `ok: false` = não deu para confirmar (erro de API, app ausente, sem código, título não
 *   encontrado, status desconhecido). O automático não envia; nada é gravado no banco.
 * - `open: false` só com prova da Omie (status pago/cancelado ou pagamento registrado).
 */
export async function verifyDueItemOpenLive(item: DueItem): Promise<LiveOpenCheck> {
  const nCodTitulo = tituloCodeFromDueItem(item);
  if (!nCodTitulo) {
    return {
      ok: false,
      error: "Sem código de título Omie para confirmar se está em aberto.",
      nCodTitulo: null,
    };
  }

  const app = listOmieApps().find((entry) => entry.id === item.omieAppId);
  if (!app) {
    return {
      ok: false,
      error: `App Omie não encontrado (${item.omieAppId}).`,
      nCodTitulo,
    };
  }

  try {
    const lookup = await fetchTituloLiveCached(app, nCodTitulo);
    if (!lookup.found) {
      return {
        ok: false,
        error: "Título não encontrado na Omie para confirmar se está em aberto.",
        nCodTitulo,
      };
    }

    const verdict = interpretTituloOpen(lookup.record);
    if (verdict.kind === "open") {
      return { ok: true, open: true, status: verdict.status, nCodTitulo };
    }
    if (verdict.kind === "closed") {
      return {
        ok: true,
        open: false,
        status: verdict.status,
        nCodTitulo,
        closedAs: verdict.closedAs,
      };
    }
    return {
      ok: false,
      error: `Status do título não reconhecido na Omie (${verdict.status?.trim() || "vazio"}).`,
      nCodTitulo,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Falha ao consultar título na Omie.",
      nCodTitulo,
    };
  }
}

export type WronglyClosedTitle = {
  id: number;
  omieAppName: string;
  clientName: string | null;
  documentNumber: string | null;
  dueDate: string;
  localStatus: string | null;
  liveStatus: string;
};

/**
 * Desfaz fechamentos indevidos: boletos gravados como pagos que a Omie ainda mostra em aberto
 * (erro "Consumo redundante" da Omie era lido como pagamento). Reabre boleto + notas da parcela.
 * Sem `apply`, só lista o que reabriria.
 */
export async function reopenWronglyClosedDueItems(options?: {
  days?: number;
  limit?: number;
  apply?: boolean;
  onProgress?: (done: number, total: number) => void;
}) {
  const { listRecentlyPaidBoletos, reopenDueItemsOfTitle } = await import("@/db/due-items");
  const items = await listRecentlyPaidBoletos(options?.days ?? 7, options?.limit ?? 1000);
  const wronglyClosed: WronglyClosedTitle[] = [];
  const unconfirmed: Array<{ id: number; error: string }> = [];
  let confirmedPaid = 0;
  let reopenedRows = 0;

  for (let index = 0; index < items.length; index++) {
    const item = items[index]!;
    const live = await verifyDueItemOpenLive(item);
    options?.onProgress?.(index + 1, items.length);

    if (!live.ok) {
      unconfirmed.push({ id: item.id, error: live.error });
      continue;
    }
    if (!live.open) {
      confirmedPaid += 1;
      continue;
    }

    const liveStatus = live.status?.trim().toUpperCase() || "A VENCER";
    wronglyClosed.push({
      id: item.id,
      omieAppName: item.omieAppName,
      clientName: item.clientName,
      documentNumber: item.documentNumber,
      dueDate: item.dueDate,
      localStatus: item.status,
      liveStatus,
    });
    if (options?.apply && item.omieCode) {
      reopenedRows += await reopenDueItemsOfTitle({
        omieAppId: item.omieAppId,
        omieCode: item.omieCode,
        dueDate: item.dueDate,
        status: liveStatus,
      });
    }
  }

  return { checked: items.length, confirmedPaid, unconfirmed, wronglyClosed, reopenedRows };
}

/**
 * Confere na Omie boletos locais ainda "em aberto" (vencidos/perto do vencimento)
 * e fecha título + companions se já estiverem pagos.
 */
export async function reconcilePaidOpenDueItems(limit = 80) {
  const { listOpenBoletosForLiveReconcile, updateDueItemStatus, closeCompanionFiscalDueItems } =
    await import("@/db/due-items");
  const items = await listOpenBoletosForLiveReconcile(limit);
  let checked = 0;
  let closed = 0;

  for (const item of items) {
    checked += 1;
    const live = await verifyDueItemOpenLive(item);
    if (!live.ok || live.open) continue;
    const status = live.closedAs;
    await updateDueItemStatus(item.id, status);
    if (item.omieCode) {
      await closeCompanionFiscalDueItems({
        omieAppId: item.omieAppId,
        omieCode: item.omieCode,
        dueDate: item.dueDate,
        status,
      });
    }
    closed += 1;
  }

  return { checked, closed };
}
