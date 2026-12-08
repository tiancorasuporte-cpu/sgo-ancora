/**
 * SGO Âncora — Dashboards de setor para TV (/tv?s=<setor>).
 *
 * Tela cheia que mostra o setor em tempo real (hoje: tickets do setor). Abre de dois jeitos:
 *  - usuário logado com "Dashboards (TV)" (mon-dash), "Display do painel" ou "Painel de informações", ou administrador;
 *  - link sem login com o código (?t=) de qualquer display do Painel de informações. É assim que o dashboard
 *    entra como recado no display (tipo "dashboard") e roda junto com imagens e recados.
 * Dados em /tv/dados?s=<setor>. A página consulta a cada 30 s.
 */
import "@tanstack/react-start/server-only";

import { sgoSql } from "./d1";
import { DASHBOARD_TV_HTML } from "./dashboard-tv";

type Linha = Record<string, unknown>;
type Eu = { login: string; nome?: string; perfil: string; permissoes: string[] };

const ATIVOS = ["aberto", "andamento", "encaminhado", "teste"];
const PRIO: Record<string, number> = { Urgente: 0, Alta: 1, Normal: 2, Baixa: 3 };
const BR = 3 * 3600e3;

function json(d: unknown, status = 200) {
  return new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
export function ehRotaDashboard(pathname: string) {
  return pathname === "/tv" || pathname.startsWith("/tv/");
}
function podeVer(eu: Eu | null, ehAdmin: (u: never) => boolean) {
  return !!eu && (ehAdmin(eu as never) || ["mon-dash", "mon-display", "mon-recados"].some((p) => eu.permissoes.includes(p)));
}

/** dia (AAAA-MM-DD) no horário de Brasília */
function diaBR(ms: number) {
  return new Date(ms - BR).toISOString().slice(0, 10);
}
/** "Bruna (Engenharia)" → "Bruna" */
function soNome(s: string) {
  return String(s || "").replace(/\s*\([^)]*\)\s*$/, "").trim() || "—";
}
/** descrição em uma linha, sem marcação (o ticket aceita markdown) */
function resumo(s: string) {
  return String(s || "")
    .replace(/[#*_`>|]+/g, " ")
    .replace(/-{3,}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 110);
}

type Ev = { t: string; tipo: string; quem: string };

async function dadosSetor(setor: string) {
  const sql = sgoSql();
  const [st] = await sql`select id, nome, nome_curto from sgo.setores where id = ${setor}`;
  if (!st) return null;
  const agora = Date.now();
  const hoje = diaBR(agora);
  const [y, m] = hoje.split("-").map(Number) as [number, number];
  const iniMes = Date.UTC(y, m - 1, 1) + BR;
  const iniMesAnt = Date.UTC(m === 1 ? y - 1 : y, m === 1 ? 11 : m - 2, 1) + BR;
  const iniHoje = Date.parse(hoje + "T00:00:00Z") + BR;
  // só o necessário de cada ticket (a linha do tempo tem anexos pesados: fica só tipo, quando e quem)
  const rows = await sql`
    select id, num, status, criado_em,
      dados::jsonb->>'cli' cli, left(dados::jsonb->>'desc', 400) descr, dados::jsonb->>'prio' prio, dados::jsonb->>'resp' resp,
      (select coalesce(jsonb_agg(jsonb_build_object('t', e->>'t', 'tipo', e->>'tipo', 'quem', e->>'quem')), '[]'::jsonb)
         from jsonb_array_elements(coalesce(dados::jsonb->'tl', '[]'::jsonb)) e) tl
    from sgo.tickets
    where setores::jsonb ? ${setor}
      and (status = any(${ATIVOS}) or atualizado_em >= ${iniMesAnt} or criado_em >= ${iniMesAnt})`;

  const tks = rows.map((r: Linha) => ({
    id: String(r["id"]),
    num: String(r["num"] || ""),
    status: String(r["status"] || ""),
    criado: Number(r["criado_em"] || 0),
    cli: String(r["cli"] || ""),
    desc: resumo(String(r["descr"] || "")),
    prio: String(r["prio"] || "Normal"),
    resp: soNome(String(r["resp"] || "")),
    tl: ((r["tl"] as Ev[]) || []).map((e) => ({ t: Date.parse(e.t) || 0, tipo: String(e.tipo || ""), quem: soNome(String(e.quem || "")) })),
  }));

  const ativos = tks.filter((t) => ATIVOS.includes(t.status));
  const fila = ativos.filter((t) => t.status === "aberto" || t.status === "encaminhado");
  const atendendo = ativos.filter((t) => t.status === "andamento");
  const teste = ativos.filter((t) => t.status === "teste");

  // soluções (um ticket reaberto e resolvido de novo conta uma vez no período, pela última solução)
  const ultSol = (t: (typeof tks)[number], de: number, ate: number) => {
    const l = t.tl.filter((e) => e.tipo === "solucao" && e.t >= de && e.t < ate);
    return l.length ? l[l.length - 1]! : null;
  };
  const solMes = tks.map((t) => ({ t, e: ultSol(t, iniMes, Infinity) })).filter((x) => x.e) as { t: (typeof tks)[number]; e: { t: number; tipo: string; quem: string } }[];
  const solAnt = tks.filter((t) => ultSol(t, iniMesAnt, iniMes)).length;
  const solHoje = solMes.filter((x) => x.e.t >= iniHoje).length;
  const abertosMes = tks.filter((t) => t.criado >= iniMes);
  const abertosHoje = abertosMes.filter((t) => t.criado >= iniHoje).length;
  const viraramOS = tks.filter((t) => t.tl.some((e) => e.tipo === "os" && e.t >= iniMes)).length;

  // tempo até começar o atendimento (tickets abertos no mês) e até resolver (resolvidos no mês)
  const media = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const inicio = media(
    abertosMes
      .map((t) => {
        const e = t.tl.find((x) => x.tipo !== "abertura" && x.tipo !== "editou");
        return e ? (e.t - t.criado) / 6e4 : null;
      })
      .filter((x): x is number => x != null && x >= 0),
  );
  const resolucao = media(solMes.map((x) => (x.e.t - x.t.criado) / 36e5).filter((x) => x >= 0));

  // por dia do mês: abertos × resolvidos
  const dias: { d: string; abertos: number; resolvidos: number }[] = [];
  const nDias = Number(hoje.slice(8, 10));
  for (let i = 1; i <= nDias; i++) dias.push({ d: String(i).padStart(2, "0"), abertos: 0, resolvidos: 0 });
  abertosMes.forEach((t) => { const k = Number(diaBR(t.criado).slice(8, 10)) - 1; if (dias[k]) dias[k]!.abertos++; });
  solMes.forEach((x) => { const k = Number(diaBR(x.e.t).slice(8, 10)) - 1; if (dias[k]) dias[k]!.resolvidos++; });

  // quem mais resolveu no mês
  const porQuem = new Map<string, number>();
  solMes.forEach((x) => porQuem.set(x.e.quem, (porQuem.get(x.e.quem) || 0) + 1));
  const ranking = [...porQuem.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome)).slice(0, 6);

  // fila agora: urgência, depois o mais antigo
  const lista = ativos
    .slice()
    .sort((a, b) => (PRIO[a.prio] ?? 2) - (PRIO[b.prio] ?? 2) || a.criado - b.criado)
    .slice(0, 30)
    .map((t) => ({ id: t.id, num: t.num, cli: t.cli, desc: t.desc, prio: t.prio, status: t.status, resp: t.status === "andamento" || t.status === "teste" ? t.resp : "", idadeMin: Math.max(0, Math.round((agora - t.criado) / 6e4)) }));

  const ultimos = solMes
    .slice()
    .sort((a, b) => b.e.t - a.e.t)
    .slice(0, 8)
    .map((x) => ({ id: x.t.id, num: x.t.num, cli: x.t.cli, quem: x.e.quem, quando: x.e.t }));

  return {
    setor: { id: String(st["id"]), nome: String(st["nome"]), curto: String(st["nome_curto"] || st["nome"]) },
    agora,
    mes: hoje.slice(0, 7),
    fila: fila.length,
    atendendo: atendendo.length,
    teste: teste.length,
    urgentes: ativos.filter((t) => t.prio === "Urgente").length,
    mais24: fila.filter((t) => agora - t.criado > 864e5).length,
    resolvidosHoje: solHoje,
    resolvidosMes: solMes.length,
    resolvidosMesAnterior: solAnt,
    abertosHoje,
    abertosMes: abertosMes.length,
    viraramOS,
    tempoInicioMin: inicio == null ? null : Math.round(inicio),
    tempoResolucaoH: resolucao == null ? null : Math.round(resolucao * 10) / 10,
    dias,
    ranking,
    lista,
    ultimos,
  };
}

/** /tv (página), /tv/setores (lista para escolher) e /tv/dados?s=<setor> */
export async function atenderDashboard(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!ehRotaDashboard(url.pathname)) return null;
  if (url.pathname === "/tv" || url.pathname === "/tv/") {
    return new Response(DASHBOARD_TV_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  const sql = sgoSql();
  // acesso: código de um display do Painel de informações (TV sem login) ou usuário com permissão
  const t = url.searchParams.get("t");
  let ok = false;
  if (t) {
    try {
      const [d] = await sql`select id from sgo.painel_displays where token = ${t}`;
      ok = !!d;
    } catch {
      ok = false;
    }
  }
  if (!ok) {
    const { usuarioSgo, ehAdminSgo } = await import("./sessao");
    const eu = (await usuarioSgo(request)) as Eu | null;
    if (!podeVer(eu, ehAdminSgo as never)) {
      return json({ erro: t ? "Este link não vale mais. Peça o link novo no SGO (Painel de informações › Link sem login)." : eu ? "Sem permissão para os dashboards. Peça ao administrador para liberar \"Dashboards (TV)\" em Usuários." : "Faça login no SGO ou abra pelo link do display." }, eu && !t ? 403 : 401);
    }
  }
  try {
    if (url.pathname === "/tv/setores") {
      const rs = await sql`select id, nome from sgo.setores where ativo = 1 and recebe_tickets = 1 order by nome`;
      return json({ itens: rs.map((r: Linha) => ({ id: String(r["id"]), nome: String(r["nome"]) })) });
    }
    if (url.pathname === "/tv/dados") {
      const s = String(url.searchParams.get("s") || "");
      if (!/^[a-z0-9_-]{1,30}$/i.test(s)) return json({ erro: "Escolha o setor." }, 400);
      const d = await dadosSetor(s);
      if (!d) return json({ erro: "Setor não encontrado." }, 404);
      return json(d);
    }
  } catch (e) {
    console.error("[sgo] dashboard", e);
    return json({ erro: "Falha ao montar o dashboard." }, 500);
  }
  return json({ erro: "Não encontrado." }, 404);
}
