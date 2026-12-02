import "@tanstack/react-start/server-only";

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { DueItem } from "@/db/schema";
import type { DocumentPdfResult } from "@/server/omie/documents";
import { isClosedReceivableStatus } from "@/server/omie/status";

/**
 * Cópia própria dos PDFs de cobrança (boleto, NFS-e, NF-e) servidos em /d/<token>.
 *
 * O endereço que a Omie devolve vence em cerca de um dia; depois disso o link só abria se a Omie
 * respondesse na hora do clique. Guardando o PDF aqui (pasta de arquivos do SGO, `cobranca/`),
 * o link abre mesmo com a Omie fora do ar ou bloqueada.
 *
 * Uma cópia por título (id do due_item). A limpeza diária apaga o que não serve mais.
 */

/** Boleto guardado há mais que isso é conferido de novo na Omie no próximo clique (se ela falhar, vale a cópia). */
const RECHECK_BOLETO_MS = 3 * 24 * 60 * 60 * 1000;
/** No envio, cópia mais nova que isso é reaproveitada (mesmo título para vários telefones). */
const FRESH_COPY_MS = 10 * 60 * 1000;
/** Título pago/cancelado: a cópia some depois deste prazo (o banco às vezes fecha título ainda aberto). */
const CLOSED_GRACE_MS = 3 * 24 * 60 * 60 * 1000;
/** Teto: nenhuma cópia fica mais que isso sem ser regravada. */
const MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 15 * 1024 * 1024;

export type StoredPdfMeta = {
  dueItemId: number;
  itemType: string;
  filename: string;
  size: number;
  sha256: string;
  storedAt: number;
  /** Vencimento e valor do título quando a cópia foi feita — boleto que mudou não é mais servido. */
  dueDate: string;
  amount: string;
  sourceUrl: string | null;
};

export type StoredPdf = { bytes: Buffer; meta: StoredPdfMeta };

function storeDir() {
  return resolve(process.cwd(), process.env["SGO_ARQUIVOS_DIR"] || "data/arquivos", "cobranca");
}

function pathsOf(dueItemId: number) {
  const dir = storeDir();
  return { pdf: join(dir, `${dueItemId}.pdf`), meta: join(dir, `${dueItemId}.json`) };
}

function isPdf(buffer: Buffer) {
  return (
    buffer.length >= 100 &&
    buffer.length <= MAX_BYTES &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  );
}

function sha256Of(buffer: Buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function dueKey(value: unknown) {
  return String(value ?? "").slice(0, 10);
}

function amountKey(value: unknown) {
  if (value == null || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : "";
}

function safeFilename(value: string | null | undefined, fallback: string) {
  const cleaned = String(value ?? "")
    .replace(/[^\w.-]+/g, "_")
    .slice(0, 80);
  if (!cleaned) return fallback;
  return /\.pdf$/i.test(cleaned) ? cleaned : `${cleaned}.pdf`;
}

export async function readStoredPdf(dueItemId: number): Promise<StoredPdf | null> {
  if (!Number.isInteger(dueItemId) || dueItemId <= 0) return null;
  const p = pathsOf(dueItemId);
  try {
    const [bytes, rawMeta] = await Promise.all([readFile(p.pdf), readFile(p.meta, "utf8")]);
    const meta = JSON.parse(rawMeta) as StoredPdfMeta;
    // Conteúdo que não bate com a ficha = gravação interrompida ou PDF e ficha de gravações distintas: não confia.
    if (!isPdf(bytes) || meta.dueItemId !== dueItemId || meta.sha256 !== sha256Of(bytes)) return null;
    return { bytes, meta };
  } catch {
    return null;
  }
}

export async function saveStoredPdf(
  item: Pick<DueItem, "id" | "itemType" | "dueDate" | "amount">,
  bytes: Buffer,
  info?: { filename?: string | null; sourceUrl?: string | null },
): Promise<StoredPdf | null> {
  if (!isPdf(bytes)) return null;
  const p = pathsOf(item.id);
  const meta: StoredPdfMeta = {
    dueItemId: item.id,
    itemType: String(item.itemType),
    filename: safeFilename(info?.filename, `documento-${item.id}.pdf`),
    size: bytes.length,
    sha256: sha256Of(bytes),
    storedAt: Date.now(),
    dueDate: dueKey(item.dueDate),
    amount: amountKey(item.amount),
    sourceUrl: info?.sourceUrl?.trim() || null,
  };
  await mkdir(storeDir(), { recursive: true });
  // Grava em arquivo temporário e troca no final: quem está lendo nunca vê PDF pela metade.
  const tag = `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await writeFile(p.pdf + tag, bytes);
    await writeFile(p.meta + tag, JSON.stringify(meta));
    await rename(p.pdf + tag, p.pdf);
    await rename(p.meta + tag, p.meta);
  } catch (error) {
    await rm(p.pdf + tag, { force: true }).catch(() => undefined);
    await rm(p.meta + tag, { force: true }).catch(() => undefined);
    throw error;
  }
  return { bytes, meta };
}

/** Boleto cujo vencimento ou valor mudou depois da cópia: a cópia não vale mais. Nota fiscal não muda. */
export function isStoredPdfOutdated(stored: StoredPdf, item: Pick<DueItem, "itemType" | "dueDate" | "amount">) {
  if (item.itemType !== "boleto") return false;
  return stored.meta.dueDate !== dueKey(item.dueDate) || stored.meta.amount !== amountKey(item.amount);
}

/** Boleto guardado há dias: vale conferir na Omie se foi reemitido. Se a Omie falhar, a cópia continua valendo. */
export function shouldRecheckStoredPdf(stored: StoredPdf, item: Pick<DueItem, "itemType">, now = Date.now()) {
  return item.itemType === "boleto" && now - stored.meta.storedAt > RECHECK_BOLETO_MS;
}

/** Baixa do endereço (CDN) e confere que é PDF de verdade. Não usa a API da Omie. */
export async function downloadPdf(url: string, timeoutMs = 12_000): Promise<Buffer | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      redirect: "follow",
      headers: { Accept: "application/pdf,application/octet-stream,*/*" },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > MAX_BYTES) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    return isPdf(buffer) ? buffer : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function bytesFromBase64(value: string) {
  try {
    const trimmed = value.trim();
    const raw = trimmed.includes(",") && /base64/i.test(trimmed.slice(0, 80)) ? trimmed.slice(trimmed.indexOf(",") + 1) : trimmed;
    const buffer = Buffer.from(raw.replace(/\s+/g, ""), "base64");
    return isPdf(buffer) ? buffer : null;
  } catch {
    return null;
  }
}

/**
 * Pega o PDF da resposta da Omie (arquivo embutido ou endereço), guarda a cópia e devolve.
 * Nunca lança: se não der para guardar, devolve null e quem chamou segue como antes.
 */
export async function storePdfFromResult(
  item: DueItem,
  result: DocumentPdfResult,
  downloadTimeoutMs = 12_000,
): Promise<StoredPdf | null> {
  try {
    const doc = result.document;
    let bytes: Buffer | null = doc?.base64 ? bytesFromBase64(doc.base64) : null;
    const url = result.link?.trim() || doc?.url?.trim() || "";
    if (!bytes && url) bytes = await downloadPdf(url, downloadTimeoutMs);
    if (!bytes) return null;
    return await saveStoredPdf(item, bytes, { filename: doc?.filename ?? null, sourceUrl: url || null });
  } catch (error) {
    console.warn("[doc-store] não foi possível guardar o PDF", { dueItemId: item.id, error });
    return null;
  }
}

/** No envio: garante a cópia do título. Reaproveita a que acabou de ser gravada (vários telefones). */
export async function ensureStoredPdfForSend(item: DueItem, result: DocumentPdfResult): Promise<StoredPdf | null> {
  try {
    const current = await readStoredPdf(item.id);
    if (current && !isStoredPdfOutdated(current, item) && Date.now() - current.meta.storedAt < FRESH_COPY_MS) {
      return current;
    }
    return await storePdfFromResult(item, result, 8_000);
  } catch {
    return null;
  }
}

export function storedPdfResponse(stored: StoredPdf) {
  return new Response(new Uint8Array(stored.bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${stored.meta.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

type DueItemInfo = { status: string | null; validLinks: number };

async function loadDueItemInfo(ids: number[]): Promise<Map<number, DueItemInfo>> {
  const out = new Map<number, DueItemInfo>();
  if (!ids.length) return out;
  const { getDb } = await import("@/db/schema");
  const db = await getDb();
  const rows = (await db`
    select d.id, d.status,
           (select count(*) from doc_links l
             where l.due_item_id = d.id and (l.expires_at is null or l.expires_at > now()))::int as valid_links
    from due_items d
    where d.id in ${db(ids)}
  `) as Array<{ id: number; status: string | null; valid_links: number }>;
  for (const row of rows) out.set(Number(row.id), { status: row.status, validLinks: Number(row.valid_links) });
  return out;
}

export type CleanupSummary = { removed: number; kept: number; freedBytes: number; keptBytes: number; reasons: Record<string, number> };

/**
 * Limpeza das cópias. Apaga quando:
 *  - o título não existe mais no banco;
 *  - nenhum link válido aponta para o título (os links vencem em 45 dias);
 *  - o título está pago/cancelado e a cópia tem mais de 3 dias;
 *  - a cópia tem mais de 60 dias.
 * Se o banco não responder, não apaga nada.
 */
export async function cleanupStoredPdfs(
  loadInfo: (ids: number[]) => Promise<Map<number, DueItemInfo>> = loadDueItemInfo,
  now = Date.now(),
): Promise<CleanupSummary> {
  const summary: CleanupSummary = { removed: 0, kept: 0, freedBytes: 0, keptBytes: 0, reasons: {} };
  const dir = storeDir();
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return summary;
  }

  const ids = new Set<number>();
  for (const name of names) {
    const match = /^(\d+)\.(pdf|json)$/.exec(name);
    if (match) {
      ids.add(Number(match[1]));
      continue;
    }
    // Sobra de gravação interrompida.
    if (name.includes(".tmp-")) {
      const st = await stat(join(dir, name)).catch(() => null);
      if (st && now - st.mtimeMs > 60 * 60 * 1000) await rm(join(dir, name), { force: true }).catch(() => undefined);
    }
  }
  if (!ids.size) return summary;

  const info = await loadInfo([...ids]);

  for (const id of ids) {
    const p = pathsOf(id);
    const st = await stat(p.pdf).catch(() => null);
    let storedAt = st?.mtimeMs ?? 0;
    try {
      const meta = JSON.parse(await readFile(p.meta, "utf8")) as StoredPdfMeta;
      if (Number.isFinite(meta.storedAt)) storedAt = meta.storedAt;
    } catch {
      // sem ficha: vale a data do arquivo
    }
    const item = info.get(id);
    const age = now - storedAt;
    const reason = !st
      ? "ficha sem pdf"
      : !item
        ? "título não existe mais"
        : item.validLinks === 0
          ? "sem link válido"
          : isClosedReceivableStatus(item.status) && age > CLOSED_GRACE_MS
            ? "título pago ou cancelado"
            : age > MAX_AGE_MS
              ? "cópia com mais de 60 dias"
              : null;
    if (!reason) {
      summary.kept += 1;
      summary.keptBytes += st?.size ?? 0;
      continue;
    }
    await rm(p.pdf, { force: true });
    await rm(p.meta, { force: true });
    summary.removed += 1;
    summary.freedBytes += st?.size ?? 0;
    summary.reasons[reason] = (summary.reasons[reason] ?? 0) + 1;
  }
  return summary;
}
