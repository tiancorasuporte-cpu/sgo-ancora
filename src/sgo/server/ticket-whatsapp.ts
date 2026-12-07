/**
 * Avisa o cliente no WhatsApp (Integgri / WABA) quando a TI
 * aceita, comenta ou resolve um chamado aberto pelo portal.
 */
import "@tanstack/react-start/server-only";

import { isInteggriConfigured, sendInteggriTemplate } from "@/server/integgri";

import { sgoSql } from "./d1";

type Doc = Record<string, unknown>;
type Ev = { t?: string; tipo?: string; quem?: string; titulo?: string; texto?: string };

const TPL_ACEITO = "chamado_aceito_pelo_ti";
const TPL_COMENTADO = "chamado_comentado";
const TPL_RESOLVIDO = "chamado_resolvido";

function texto(v: unknown, max = 80, fallback = "") {
  const s = String(v ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, max);
  return s || fallback;
}

function primeiroNome(v: unknown) {
  return texto(String(v ?? "").split(/\s+/)[0], 40, "cliente");
}

function eventos(d: Doc): Ev[] {
  return Array.isArray(d["tl"]) ? (d["tl"] as Ev[]) : [];
}

function eventosNovos(antes: Doc, depois: Doc): Ev[] {
  const a = eventos(antes);
  const b = eventos(depois);
  if (b.length <= a.length) return [];
  const prefixoIgual = b.slice(0, a.length).every((ev, i) => ev?.t === a[i]?.t && ev?.tipo === a[i]?.tipo);
  if (prefixoIgual) return b.slice(a.length);
  const velhos = new Set(a.map((ev) => String(ev?.t || "") + "|" + String(ev?.tipo || "")));
  return b.filter((ev) => !velhos.has(String(ev?.t || "") + "|" + String(ev?.tipo || "")));
}

export function decidirAvisos(antes: Doc, depois: Doc) {
  const portal = depois["portal"] === true || depois["portalContaId"] != null;
  if (!portal) return [] as Array<{ template: string; vars: string[] }>;

  const statusAnt = String(antes["status"] || "");
  const statusNovo = String(depois["status"] || "");
  const novos = eventosNovos(antes, depois);
  const nome = primeiroNome(depois["contato"] || antes["contato"]);
  const num = texto(depois["num"] || antes["num"], 20, "chamado");
  const avisos: Array<{ template: string; vars: string[] }> = [];

  const resolveu = statusNovo === "resolvido" && statusAnt !== "resolvido" && statusAnt !== "os";
  if (resolveu) {
    const ev = [...novos].reverse().find((e) => e?.tipo === "solucao");
    const quem = texto(ev?.quem || depois["resp"] || antes["resp"], 60, "TI");
    avisos.push({ template: TPL_RESOLVIDO, vars: [nome, num, quem] });
    return avisos;
  }

  const aceitou =
    statusNovo === "andamento" &&
    (statusAnt === "aberto" || statusAnt === "encaminhado") &&
    novos.some((e) => e?.tipo === "assumiu");
  if (aceitou) {
    const ev = novos.find((e) => e?.tipo === "assumiu");
    const quem = texto(depois["resp"] || ev?.quem, 60, "TI");
    avisos.push({ template: TPL_ACEITO, vars: [nome, quem, num] });
  }

  if (novos.some((e) => e?.tipo === "coment")) {
    avisos.push({ template: TPL_COMENTADO, vars: [nome, num] });
  }
  return avisos;
}

async function telefoneDoChamado(depois: Doc) {
  const direto = String(depois["tel"] || "").replace(/\D/g, "");
  if (direto.length >= 10) return direto;
  const id = Number(depois["portalContaId"]);
  if (!Number.isFinite(id) || id <= 0) return "";
  const sql = sgoSql();
  const [row] = await sql`select telefone from sgo.portal_contas where id = ${id} limit 1`;
  return String(row?.["telefone"] || "").replace(/\D/g, "");
}

export async function avisarChamadoWhatsApp(antes: Doc, depois: Doc) {
  const avisos = decidirAvisos(antes, depois);
  if (!avisos.length) return;
  if (!isInteggriConfigured()) {
    console.warn("[ticket-whatsapp] Integgri sem token; aviso não enviado", depois["num"]);
    return;
  }
  const fone = await telefoneDoChamado(depois);
  if (fone.length < 10) {
    console.warn("[ticket-whatsapp] chamado sem telefone", depois["num"]);
    return;
  }
  for (const aviso of avisos) {
    try {
      const r = await sendInteggriTemplate(fone, aviso.template, { variables: aviso.vars });
      console.info("[ticket-whatsapp]", aviso.template, depois["num"], r.channel);
    } catch (e) {
      console.error("[ticket-whatsapp]", aviso.template, depois["num"], e instanceof Error ? e.message : e);
    }
  }
}
