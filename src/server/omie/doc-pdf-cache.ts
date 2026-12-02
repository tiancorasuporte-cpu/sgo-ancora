import "@tanstack/react-start/server-only";

import type { DueItem } from "@/db/schema";
import type { OmieAppConfig } from "@/server/omie/client";
import { resolveDueItemPdfWithStatus, type DocumentPdfResult } from "@/server/omie/documents";

/**
 * PDF/link de um título com memória curta.
 *
 * A Omie recusa a mesma consulta repetida em sequência e, se as recusas se acumulam, bloqueia a
 * chave da empresa inteira por 30 min ("API bloqueada por consumo indevido"). Cada clique no link
 * /d/* e cada envio para um telefone do mesmo cliente fazia a mesma consulta — o cliente que
 * recarregava a página derrubava os boletos de todo mundo. Aqui:
 *  - resposta boa vale por alguns minutos (cliques e envios seguintes não vão à Omie);
 *  - pedidos simultâneos do mesmo título dividem uma única consulta;
 *  - depois de uma recusa, espera antes de consultar de novo (o tempo que a Omie informar).
 */
const FRESH_MS = 10 * 60_000;
const DEFAULT_COOLDOWN_MS = 60_000;
const DEFAULT_BLOCK_MS = 30 * 60_000;
const MAX_WAIT_MS = 60 * 60_000;
const MAX_ENTRIES = 40;

type Resolver = (app: OmieAppConfig, item: DueItem) => Promise<DocumentPdfResult>;

export type CachedPdfOutcome = {
  result: DocumentPdfResult;
  /** omie = consultou agora; cache = resposta boa recente; espera = Omie recusou há pouco, não consultou. */
  source: "omie" | "cache" | "espera";
};

const fresh = new Map<string, { at: number; result: DocumentPdfResult }>();
const inFlight = new Map<string, Promise<DocumentPdfResult>>();
const itemWait = new Map<string, { until: number; status: string | null }>();
const appWait = new Map<string, { until: number; status: string | null }>();

function keyOf(app: OmieAppConfig, item: DueItem) {
  return [app.id, item.itemType, item.id, item.omieCode ?? ""].join("|");
}

export function hasUsablePdf(result: DocumentPdfResult | null | undefined) {
  if (!result) return false;
  return Boolean(result.link?.trim() || result.document?.url?.trim() || result.document?.base64);
}

function isAppBlockStatus(status: string | null) {
  return /API bloqueada|consumo indevido|MISUSE_API/i.test(status ?? "");
}

/** "Tente novamente em 1395 segundos" / "Aguarde 30 segundos" → ms. */
function waitFromStatus(status: string | null) {
  const match = /(\d+)\s*segundo/i.exec(status ?? "");
  if (!match) return null;
  const ms = Number(match[1]) * 1000;
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, MAX_WAIT_MS) : null;
}

function emptyResult(item: DueItem, status: string | null): DocumentPdfResult {
  return {
    document: null,
    status: status ?? "Omie indisponível no momento.",
    link: null,
    barcode: null,
    documentNumber: item.documentNumber ?? null,
  };
}

function remember(key: string, result: DocumentPdfResult, now: number) {
  fresh.delete(key);
  fresh.set(key, { at: now, result });
  while (fresh.size > MAX_ENTRIES) {
    const oldest = fresh.keys().next().value;
    if (oldest === undefined) break;
    fresh.delete(oldest);
  }
}

export async function resolveDueItemPdfCached(
  app: OmieAppConfig,
  item: DueItem,
  resolver: Resolver = resolveDueItemPdfWithStatus,
): Promise<CachedPdfOutcome> {
  const key = keyOf(app, item);
  const now = Date.now();

  const hit = fresh.get(key);
  if (hit && now - hit.at < FRESH_MS) return { result: hit.result, source: "cache" };
  if (hit) fresh.delete(key);

  const blocked = appWait.get(app.id);
  if (blocked && blocked.until > now) return { result: emptyResult(item, blocked.status), source: "espera" };
  const waiting = itemWait.get(key);
  if (waiting && waiting.until > now) return { result: emptyResult(item, waiting.status), source: "espera" };

  let pending = inFlight.get(key);
  if (!pending) {
    pending = resolver(app, item)
      .then((result) => {
        const at = Date.now();
        if (hasUsablePdf(result)) {
          remember(key, result, at);
          itemWait.delete(key);
          return result;
        }
        const status = result.status ?? null;
        const wait = waitFromStatus(status);
        if (isAppBlockStatus(status)) {
          appWait.set(app.id, { until: at + (wait ?? DEFAULT_BLOCK_MS) + 5_000, status });
        } else {
          itemWait.set(key, { until: at + Math.max(wait ?? 0, DEFAULT_COOLDOWN_MS), status });
          if (itemWait.size > 500) {
            for (const [k, v] of itemWait) if (v.until <= at) itemWait.delete(k);
          }
        }
        return result;
      })
      .finally(() => {
        inFlight.delete(key);
      });
    inFlight.set(key, pending);
  }
  return { result: await pending, source: "omie" };
}

/**
 * A URL do PDF gravada no envio ainda abre? Consulta 1 byte no CDN (não é a API da Omie,
 * não conta no limite de consumo). Página de erro/expirado não conta como PDF.
 */
export async function isSavedDocumentUrlAlive(url: string, timeoutMs = 6_000) {
  if (!/^https?:\/\//i.test(url)) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { Range: "bytes=0-0" },
      redirect: "follow",
      signal: controller.signal,
    });
    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    await response.body?.cancel().catch(() => undefined);
    if (response.status !== 200 && response.status !== 206) return false;
    return !/html|xml|json|text\/plain/.test(type);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
