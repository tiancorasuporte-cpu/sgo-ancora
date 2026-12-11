/**
 * SGO Âncora — Manutenção preventiva (Assistência Técnica).
 *
 * - Cadastro dos clientes com contrato de preventiva (sgo.preventivas): periodicidade (semanal a anual),
 *   semana do mês, sistemas cobertos, se as peças entram no contrato e o vínculo com o contrato da Omie
 *   (a mensalidade continua sendo cobrada lá; aqui nada é faturado).
 * - No começo de cada mês o sistema abre as OS "Preventiva" do mês em "Aguardando agendamento", com a semana
 *   prevista. A Assistência só escolhe o dia. A tabela sgo.preventiva_os garante uma OS por data prevista.
 * - API em /api/preventivas (tela Assistência › Manutenção preventiva e fechamento da OS).
 */
import "@tanstack/react-start/server-only";

import { sgoSql } from "./d1";

type Sql = ReturnType<typeof sgoSql>;
type Row = Record<string, unknown>;

export const PERM_PREV = "at-prev";

/* ---------------- periodicidade ---------------- */

export const FREQS = {
  semanal: { nome: "Semanal", dias: 7, meses: 0 },
  quinzenal: { nome: "Quinzenal (a cada 15 dias)", dias: 14, meses: 0 },
  mensal: { nome: "Mensal", dias: 0, meses: 1 },
  bimestral: { nome: "Bimestral (a cada 2 meses)", dias: 0, meses: 2 },
  trimestral: { nome: "Trimestral (a cada 3 meses)", dias: 0, meses: 3 },
  semestral: { nome: "Semestral (a cada 6 meses)", dias: 0, meses: 6 },
  anual: { nome: "Anual", dias: 0, meses: 12 },
} as const;
export type Freq = keyof typeof FREQS;

export const PECAS = {
  inclusas: "Peças incluídas no contrato",
  cobradas: "Peças cobradas à parte",
  avaliar: "Avaliar em cada visita",
} as const;
export type Pecas = keyof typeof PECAS;

export type Regra = { freq: Freq; semana: number | null; inicio: string; fim?: string | null };
export type Ocorrencia = { de: string; ate: string; rot: string };

const p2 = (n: number) => (n < 10 ? "0" : "") + n;
function iso(d: Date) {
  return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate());
}
function dt(s: string) {
  const [a, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(a!, (m ?? 1) - 1, d ?? 1));
}
function somaDias(s: string, n: number) {
  const d = dt(s);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}
function ultimoDia(ano: number, mes: number) {
  return new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
}
function dm(s: string) {
  return s.slice(8, 10) + "/" + s.slice(5, 7);
}
function faixa(de: string, ate: string) {
  return de.slice(5, 7) === ate.slice(5, 7) ? de.slice(8, 10) + " a " + dm(ate) : dm(de) + " a " + dm(ate);
}

/** Datas previstas de um contrato dentro do mês (mes 0-11). */
export function ocorrenciasDoMes(r: Regra, ano: number, mes: number): Ocorrencia[] {
  const f = FREQS[r.freq];
  if (!f || !/^\d{4}-\d{2}-\d{2}$/.test(r.inicio || "")) return [];
  const ini = iso(new Date(Date.UTC(ano, mes, 1)));
  const fimMes = iso(new Date(Date.UTC(ano, mes, ultimoDia(ano, mes))));
  const out: Ocorrencia[] = [];
  if (f.dias) {
    const passo = f.dias;
    const dias = Math.round((dt(ini).getTime() - dt(r.inicio).getTime()) / 864e5);
    let d = dias <= 0 ? r.inicio : somaDias(r.inicio, Math.ceil(dias / passo) * passo);
    while (d <= fimMes) {
      const ate = somaDias(d, 6);
      out.push({ de: d, ate, rot: "Semana de " + faixa(d, ate) });
      d = somaDias(d, passo);
    }
  } else {
    const a0 = Number(r.inicio.slice(0, 4)), m0 = Number(r.inicio.slice(5, 7)) - 1;
    const dif = ano * 12 + mes - (a0 * 12 + m0);
    if (dif >= 0 && dif % f.meses === 0) {
      const sem = Math.min(5, Math.max(1, Number(r.semana) || 1));
      const ult = ultimoDia(ano, mes);
      // Semana 5 = dia 29 ao fim; em fevereiro sem dia 29, vira a última semana do mês.
      const d1 = sem === 5 ? (ult >= 29 ? 29 : ult - 6) : (sem - 1) * 7 + 1, d2 = sem === 5 ? ult : sem * 7;
      const de = ano + "-" + p2(mes + 1) + "-" + p2(d1), ate = ano + "-" + p2(mes + 1) + "-" + p2(d2);
      out.push({ de, ate, rot: "Semana " + sem + " · " + faixa(de, ate) });
    }
  }
  return out.filter((o) => o.ate >= r.inicio && (!r.fim || o.de <= r.fim));
}

/** Próxima data prevista a partir de hoje (até 2 anos à frente). */
export function proximaOcorrencia(r: Regra, hoje: string): Ocorrencia | null {
  let ano = Number(hoje.slice(0, 4)), mes = Number(hoje.slice(5, 7)) - 1;
  for (let i = 0; i < 25; i++) {
    const o = ocorrenciasDoMes(r, ano, mes).find((x) => x.ate >= hoje);
    if (o) return o;
    mes++;
    if (mes > 11) { mes = 0; ano++; }
  }
  return null;
}

export function hojeSP() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return p.slice(0, 10);
}
function rotuloAgora() {
  const p = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  return p.replace(",", "");
}
function norm(s: unknown) {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/* ---------------- banco ---------------- */

export async function garantirPreventivas(sql: Sql) {
  await sql.unsafe(`
    create table if not exists sgo.preventivas (
      id bigint generated by default as identity primary key,
      cliente text not null,
      parceiro_id bigint,
      documento text,
      cidade text,
      endereco text,
      omie_contrato_id integer,
      freq text not null,
      semana smallint,
      inicio date not null,
      sistemas text,
      pecas text not null default 'avaliar',
      equipe text,
      tempo_min integer,
      obs text,
      ativo boolean not null default true,
      fim date,
      criado_por text not null,
      criado_em timestamptz not null default now(),
      atualizado_por text,
      atualizado_em timestamptz not null default now()
    )
  `);
  await sql.unsafe(`
    create table if not exists sgo.preventiva_os (
      preventiva_id bigint not null references sgo.preventivas(id) on delete cascade,
      data_prevista date not null,
      ate date not null,
      rotulo text not null,
      os_id text,
      num text,
      criado_em timestamptz not null default now(),
      primary key (preventiva_id, data_prevista)
    )
  `);
  await sql.unsafe("create index if not exists preventiva_os_os_idx on sgo.preventiva_os (os_id)");
  // Parte do contrato Omie que é preventiva: 'total' (valor inteiro), 'valor' (R$ por mês) ou 'pct' (% da mensalidade).
  await sql.unsafe("alter table sgo.preventivas add column if not exists prev_modo text");
  await sql.unsafe("alter table sgo.preventivas add column if not exists prev_valor numeric");
  // Menu: Assistência Técnica › Manutenção preventiva. Quem já usa o Quadro de OS ganha o acesso.
  await sql.unsafe(`
    with novo as (
      insert into sgo.menu_itens (id, grupo, titulo, ordem, destino, url, ativo, pai)
      values ('${PERM_PREV}', 'Assistência Técnica', 'Manutenção preventiva', 52, 'novo', '/assistencia/preventiva', 1, null)
      on conflict (id) do nothing
      returning id
    )
    insert into sgo.usuario_permissoes (usuario_id, item_id)
    select p.usuario_id, n.id from sgo.usuario_permissoes p cross join novo n where p.item_id = 'at-os'
    on conflict do nothing
  `);
}

const COLS = `p.id, p.cliente, p.parceiro_id, p.documento, p.cidade, p.endereco, p.omie_contrato_id, p.freq, p.semana,
  to_char(p.inicio, 'YYYY-MM-DD') inicio, p.sistemas, p.pecas, p.equipe, p.tempo_min, p.obs, p.ativo,
  to_char(p.fim, 'YYYY-MM-DD') fim, p.prev_modo, p.prev_valor, to_char(p.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') criado_dia,
  c.numero omie_numero, c.cliente_nome omie_cliente, c.valor_mensal omie_valor, c.situacao omie_situacao, c.omie_app_name omie_empresa`;

async function temContratosOmie(sql: Sql) {
  const [r] = await sql`select to_regclass('public.omie_contratos') is not null as ok`;
  return !!r?.["ok"];
}

async function lerContratos(sql: Sql, so?: { id?: number | undefined; ativos?: boolean }) {
  const omie = await temContratosOmie(sql);
  const join = omie ? "left join public.omie_contratos c on c.id = p.omie_contrato_id" : "left join (select null::int id, null::text numero, null::text cliente_nome, null::numeric valor_mensal, null::text situacao, null::text omie_app_name) c on false";
  const onde: string[] = [];
  const args: unknown[] = [];
  if (so?.id) { args.push(so.id); onde.push(`p.id = $${args.length}`); }
  if (so?.ativos) onde.push("p.ativo");
  const rows = await sql.unsafe(`select ${COLS} from sgo.preventivas p ${join} ${onde.length ? "where " + onde.join(" and ") : ""} order by p.cliente`, args as never[]);
  // A parte da preventiva vem do rateio do contrato (Contratos › Rateio); prev_modo/prev_valor ficam só de espelho.
  const ids = [...new Set(rows.map((r) => Number(r["omie_contrato_id"])).filter((n) => n > 0))];
  if (ids.length) {
    try {
      const { partesPreventiva } = await import("./contrato-rateio");
      const m = await partesPreventiva(sql, ids);
      for (const r of rows) {
        const p = m.get(Number(r["omie_contrato_id"]));
        if (p) Object.assign(r, { prev_modo: p.modo === "restante" ? "total" : p.modo, prev_valor: p.valor, rateio_reais: p.reais });
      }
    } catch (e) {
      console.warn("[sgo] preventivas: rateio do contrato", e instanceof Error ? e.message : e);
    }
  }
  return rows;
}

function regraDe(r: Row): Regra {
  return { freq: String(r["freq"]) as Freq, semana: r["semana"] == null ? null : Number(r["semana"]), inicio: String(r["inicio"] || ""), fim: (r["fim"] as string) || null };
}

/** Quanto da mensalidade do contrato Omie é preventiva (o resto é outro serviço: monitoramento, locação…). */
function valorPreventiva(r: Row) {
  const modo = (["valor", "pct"].includes(String(r["prev_modo"])) ? String(r["prev_modo"]) : "total") as "total" | "valor" | "pct";
  const n = r["prev_valor"] == null ? null : Number(r["prev_valor"]);
  const total = r["omie_valor"] == null ? null : Number(r["omie_valor"]);
  let valorPrev = modo === "valor" ? n : modo === "pct" ? (total == null || n == null ? null : Math.round(total * n) / 100) : total;
  // No rateio, "total" é o restante do contrato depois das outras partes (portaria, comodato…).
  if (r["rateio_reais"] !== undefined) valorPrev = r["rateio_reais"] == null ? null : Number(r["rateio_reais"]);
  return { prevModo: modo, prevValor: modo === "total" ? null : n, valorPrev };
}

function contratoJson(r: Row, hoje: string) {
  const regra = regraDe(r);
  const f = FREQS[regra.freq];
  return {
    id: Number(r["id"]),
    cliente: String(r["cliente"] || ""),
    parceiroId: r["parceiro_id"] == null ? null : Number(r["parceiro_id"]),
    documento: (r["documento"] as string) || null,
    cidade: (r["cidade"] as string) || "",
    endereco: (r["endereco"] as string) || "",
    freq: regra.freq,
    freqNome: f ? f.nome : regra.freq,
    semana: regra.semana,
    inicio: regra.inicio,
    fim: regra.fim,
    sistemas: (r["sistemas"] as string) || "",
    pecas: (String(r["pecas"] || "avaliar") as Pecas),
    pecasNome: PECAS[String(r["pecas"] || "avaliar") as Pecas] || "",
    equipe: (r["equipe"] as string) || "",
    tempoMin: r["tempo_min"] == null ? null : Number(r["tempo_min"]),
    obs: (r["obs"] as string) || "",
    ativo: !!r["ativo"],
    ...valorPreventiva(r),
    omie: r["omie_contrato_id"] == null
      ? null
      : {
          id: Number(r["omie_contrato_id"]),
          numero: (r["omie_numero"] as string) || "",
          cliente: (r["omie_cliente"] as string) || "",
          valor: r["omie_valor"] == null ? null : Number(r["omie_valor"]),
          situacao: (r["omie_situacao"] as string) || "",
          empresa: (r["omie_empresa"] as string) || "",
        },
    proxima: r["ativo"] ? proximaOcorrencia(regra, hoje) : null,
  };
}
export type ContratoPrev = ReturnType<typeof contratoJson>;

/* ---------------- geração das OS ---------------- */

async function proximoNumOs(sql: Sql) {
  const [r] = await sql`select coalesce(max(nullif(regexp_replace(num, '\\D', '', 'g'), '')::bigint), 0) + 1 as n from sgo.ordens_servico`;
  return String(Number(r?.["n"]) || 1).padStart(5, "0");
}
function aleatorio(n: number) {
  const c = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < n; i++) s += c[Math.floor(Math.random() * c.length)];
  return s;
}

async function abrirOsPreventiva(sql: Sql, c: ContratoPrev, o: Ocorrencia, por: string) {
  const agora = Date.now();
  const sist = c.sistemas.trim();
  const obs = [
    "Manutenção preventiva do contrato de " + c.cliente + " · " + c.freqNome.toLowerCase() + ".",
    "Semana prevista: " + o.rot + ". Agende o dia com o cliente dentro dessa semana.",
    sist ? "Sistemas cobertos: " + sist + "." : "",
    c.pecasNome ? c.pecasNome + "." : "",
    c.tempoMin ? "Tempo estimado: " + Math.floor(c.tempoMin / 60) + "h" + p2(c.tempoMin % 60) + "." : "",
    c.endereco ? "Endereço: " + c.endereco : "",
    c.obs ? "Observação do contrato: " + c.obs : "",
  ].filter(Boolean).join("\n");
  for (let tent = 0; tent < 4; tent++) {
    const num = await proximoNumOs(sql), id = "os-" + aleatorio(6);
    const dados = {
      id, num, tipo: "prev", sub: sist || null, cliente: c.cliente, cidade: c.cidade || "—", endereco: c.endereco || null,
      obs, servico: "Manutenção preventiva" + (sist ? " · " + sist : ""),
      stage: 3, agenda: "Preventiva · semana " + faixa(o.de, o.ate), tecnico: null, pending: null, itens: [],
      preventiva: {
        id: c.id, freq: c.freq, freqNome: c.freqNome, alvo: o, pecas: c.pecas, sistemas: sist, equipe: c.equipe || null,
        tempoMin: c.tempoMin, omie: c.omie ? { id: c.omie.id, numero: c.omie.numero, valor: c.omie.valor, empresa: c.omie.empresa, valorPrev: c.valorPrev } : null,
      },
      hist: [{ quando: rotuloAgora(), quem: por, acao: "OS de manutenção preventiva aberta automaticamente · " + o.rot + " · direto para agendamento" }],
    };
    try {
      await sql.begin(async (tx) => {
        await tx`insert into sgo.ordens_servico (id, num, stage, dados, versao, atualizado_em, atualizado_por) values (${id}, ${num}, 3, ${JSON.stringify(dados)}, 1, ${agora}, ${"preventiva"})`;
        await tx`insert into sgo.auditoria (quando, email, colecao, doc_id, num, acao) values (${agora}, ${"preventiva"}, ${"os"}, ${id}, ${num}, ${"OS de manutenção preventiva aberta (" + c.cliente + " · " + o.rot + ")"})`;
      });
      return { id, num };
    } catch (e) {
      if (!/unique|duplicate/i.test(String((e as Error)?.message))) throw e;
    }
  }
  throw new Error("Não consegui numerar a OS de preventiva.");
}

/** Abre as OS de preventiva que faltam no mês (idempotente). Devolve as OS criadas. */
export async function gerarPreventivasDoMes(opts: { ano: number; mes: number; por: string; id?: number }) {
  const sql = sgoSql();
  const hoje = hojeSP();
  const contratos = (await lerContratos(sql, { id: opts.id, ativos: true })).map((r) => ({ c: contratoJson(r, hoje), criado: String(r["criado_dia"] || ""), regra: regraDe(r) }));
  const criadas: { num: string; cliente: string; rot: string }[] = [];
  const erros: string[] = [];
  for (const { c, criado, regra } of contratos) {
    // Não abre OS para semana que já tinha passado quando o contrato foi cadastrado.
    const ocs = ocorrenciasDoMes(regra, opts.ano, opts.mes).filter((o) => o.ate >= criado);
    for (const o of ocs) {
      const res = await sql`
        insert into sgo.preventiva_os (preventiva_id, data_prevista, ate, rotulo)
        values (${c.id}, ${o.de}, ${o.ate}, ${o.rot})
        on conflict do nothing returning preventiva_id`;
      if (!res.length) continue;
      try {
        const os = await abrirOsPreventiva(sql, c, o, opts.por);
        await sql`update sgo.preventiva_os set os_id = ${os.id}, num = ${os.num} where preventiva_id = ${c.id} and data_prevista = ${o.de}`;
        criadas.push({ num: os.num, cliente: c.cliente, rot: o.rot });
      } catch (e) {
        await sql`delete from sgo.preventiva_os where preventiva_id = ${c.id} and data_prevista = ${o.de} and os_id is null`;
        erros.push(c.cliente + ": " + ((e as Error)?.message || "falha"));
      }
    }
  }
  return { criadas, erros };
}

/* ---------------- agenda automática (começo do mês) ---------------- */

const CHAVE = "__sgo_prev_agenda__";
type Estado = { timer: ReturnType<typeof setInterval> | null; rodando: boolean };
function estado(): Estado {
  const g = globalThis as Record<string, unknown>;
  if (!g[CHAVE]) g[CHAVE] = { timer: null, rodando: false } satisfies Estado;
  return g[CHAVE] as Estado;
}

/** Uma vez por dia (horário de Brasília) confere o mês atual e abre as OS que faltam. No dia 1 abre todas do mês. */
export async function verificarAgendaPreventivas() {
  if (process.env["PREVENTIVA_AUTO"] === "false") return;
  const st = estado();
  if (st.rodando) return;
  st.rodando = true;
  try {
    const { garantirInstalacao } = await import("./instalar");
    await garantirInstalacao();
    const sql = sgoSql();
    await sql`insert into sgo.moni_agenda (chave) values ('preventivas') on conflict do nothing`;
    const ok = await sql`
      update sgo.moni_agenda set reservado_em = now()
      where chave = 'preventivas'
        and (ultimo_em is null or (ultimo_em at time zone 'America/Sao_Paulo')::date < (now() at time zone 'America/Sao_Paulo')::date)
        and (reservado_em is null or reservado_em < now() - interval '30 minutes')
      returning chave`;
    if (!ok.length) return;
    const hoje = hojeSP();
    try {
      const r = await gerarPreventivasDoMes({ ano: Number(hoje.slice(0, 4)), mes: Number(hoje.slice(5, 7)) - 1, por: "Sistema (preventivas)" });
      await sql`update sgo.moni_agenda set ultimo_em = now(), ultimo_ok = ${r.erros.length === 0}, ultimo_erro = ${r.erros.join(" | ") || null}, origem = 'automático', resumo = ${sql.json({ criadas: r.criadas.length } as never)} where chave = 'preventivas'`;
      if (r.criadas.length) console.info(`[sgo] preventivas: ${r.criadas.length} OS aberta(s) para ${hoje.slice(0, 7)}`);
    } catch (e) {
      await sql`update sgo.moni_agenda set ultimo_em = now(), ultimo_ok = false, ultimo_erro = ${(e as Error)?.message || "falha"} where chave = 'preventivas'`;
      throw e;
    }
  } catch (e) {
    console.warn("[sgo] preventivas automáticas falharam:", e instanceof Error ? e.message : e);
  } finally {
    st.rodando = false;
  }
}

export function iniciarAgendaPreventivas() {
  const st = estado();
  if (st.timer) return;
  st.timer = setInterval(() => void verificarAgendaPreventivas(), 10 * 60_000);
  setTimeout(() => void verificarAgendaPreventivas(), 20_000);
}

/* ---------------- API ---------------- */

type Eu = { id: number; login: string; nome: string; perfil: string; permissoes: string[]; permissoes_nivel?: Record<string, "ver" | "usar"> };

function json(d: unknown, status = 200) {
  return Response.json(d, { status, headers: { "cache-control": "no-store" } });
}
function texto(v: unknown, max = 300) {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
}

function validar(b: Row) {
  const cliente = texto(b["cliente"], 160);
  if (!cliente) throw new Error("Informe o cliente.");
  const freq = String(b["freq"] || "") as Freq;
  if (!FREQS[freq]) throw new Error("Escolha a periodicidade.");
  const inicio = String(b["inicio"] || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio)) throw new Error("Informe a data de início.");
  const mensalOuMais = FREQS[freq].meses > 0;
  const semana = mensalOuMais ? Number(b["semana"]) : null;
  if (mensalOuMais && !(semana! >= 1 && semana! <= 5)) throw new Error("Escolha a semana do mês.");
  const pecas = String(b["pecas"] || "avaliar") as Pecas;
  if (!PECAS[pecas]) throw new Error("Escolha como ficam as peças.");
  const fim = b["fim"] ? String(b["fim"]) : null;
  if (fim && !/^\d{4}-\d{2}-\d{2}$/.test(fim)) throw new Error("Data de fim inválida.");
  const tempo = b["tempoMin"] == null || b["tempoMin"] === "" ? null : Math.max(0, Math.min(24 * 60, Math.round(Number(b["tempoMin"]) || 0))) || null;
  const omie = b["omieContratoId"] == null || b["omieContratoId"] === "" ? null : Number(b["omieContratoId"]) || null;
  const parceiro = b["parceiroId"] == null || b["parceiroId"] === "" ? null : Number(b["parceiroId"]) || null;
  let prevModo = omie && ["valor", "pct"].includes(String(b["prevModo"])) ? String(b["prevModo"]) : "total";
  let prevValor: number | null = null;
  if (prevModo !== "total") {
    const x = Number(String(b["prevValor"] ?? "").replace(",", "."));
    if (!(x >= 0) || String(b["prevValor"] ?? "").trim() === "") throw new Error(prevModo === "pct" ? "Informe a porcentagem da preventiva." : "Informe o valor da preventiva.");
    if (prevModo === "pct" && x > 100) throw new Error("Informe uma porcentagem de 0 a 100.");
    prevValor = Math.round(x * 100) / 100;
  }
  if (!omie) prevModo = "total";
  return {
    cliente, freq, inicio, semana, pecas, fim, tempo, omie, parceiro, prevModo, prevValor,
    documento: texto(b["documento"], 20), cidade: texto(b["cidade"], 80), endereco: texto(b["endereco"], 240),
    sistemas: texto(b["sistemas"], 200), equipe: texto(b["equipe"], 120), obs: texto(b["obs"], 1000),
    ativo: b["ativo"] === undefined ? true : !!b["ativo"],
  };
}

function statusOs(stage: number | null, d: Row | null, ate: string, hoje: string) {
  if (stage == null || !d) return { txt: "OS não encontrada", cls: "late" };
  const atras = stage < 6 && ate < hoje;
  if (stage >= 7) return { txt: "Finalizada", cls: "ok" };
  if (stage === 6) return { txt: "Executada · falta fechar", cls: "ok" };
  if (stage === 5) return { txt: "Em execução", cls: "run" };
  if (stage === 4) return { txt: "Agendada" + (d["agDate"] ? " " + dm(String(d["agDate"])) : "") + (atras ? " · atrasada" : ""), cls: atras ? "late" : "run" };
  if (stage === 3) return { txt: atras ? "Não agendada · semana já passou" : "Aguardando agendamento", cls: atras ? "late" : "wait" };
  return { txt: "Voltou para separação/compras", cls: "wait" };
}
function minutosOs(d: Row) {
  const f = d["fech"] as Row | undefined;
  if (f && Number(f["minutos"]) > 0) return Number(f["minutos"]);
  const l = ((d["visitas"] as Row[]) || []).slice();
  if (d["ci"]) l.push({ ci: d["ci"], co: d["co"] || null });
  return Math.round(l.reduce((s, v) => { const fim = Number(v["co"] || v["fim"] || 0), ci = Number(v["ci"] || 0); return s + (fim > ci ? (fim - ci) / 6e4 : 0); }, 0));
}

/** Custo por hora do técnico e do auxiliar (Cadastros › Mão de obra › Custo por hora). */
async function custoHora(sql: Sql) {
  try {
    const [r] = await sql`select valor from sgo.crm_config where chave = 'mo_custo_hora'`;
    const x = r ? (JSON.parse(String(r["valor"] || "{}")) as Row) : {};
    const n = (v: unknown) => (Number(v) > 0 ? Number(v) : null);
    return { tec: n(x["tec"]), aux: n(x["aux"]) };
  } catch {
    return { tec: null as number | null, aux: null as number | null };
  }
}

async function relatorioFinanceiro(sql: Sql, de: string, ate: string, hoje: string) {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const ch = await custoHora(sql);
  // contratos que valiam no mês (ativos, ou encerrados depois do começo do mês)
  const contratos = (await lerContratos(sql))
    .map((r) => contratoJson(r, hoje))
    .filter((c) => c.inicio <= ate && (c.ativo || (c.fim && c.fim >= de)));
  // OS de preventiva finalizadas no mês
  const rows = await sql`
    select id, num, dados from sgo.ordens_servico
    where stage >= 7 and dados::jsonb->>'tipo' = 'prev' and dados::jsonb->>'finDate' between ${de} and ${ate}`;
  const porId = new Map(contratos.map((c) => [c.id, c]));
  const porNome = new Map(contratos.map((c) => [norm(c.cliente), c]));
  const os: { contratoId: number | null; id: string; num: string; cliente: string; fim: string; minutos: number; pessoas: string[]; auxiliar: string; custoTec: number; custoAux: number; custo: number }[] = [];
  for (const r of rows) {
    let d: Row;
    try { d = JSON.parse(String(r["dados"] || "{}")) as Row; } catch { continue; }
    if (d["tipo"] !== "prev") continue;
    const fim = String(d["finDate"] || "");
    if (!(fim >= de && fim <= ate)) continue;
    const f = (d["fech"] as Row) || null;
    const pv = (d["preventiva"] as Row) || null;
    const cob = (f?.["cobertura"] as Row) || null;
    const idC = Number(pv?.["id"] || cob?.["preventivaId"] || 0);
    const c = (idC && porId.get(idC)) || porNome.get(norm(String(d["cliente"] || ""))) || null;
    const minutos = minutosOs(d);
    const pessoas = Array.isArray(f?.["pessoas"]) && (f!["pessoas"] as unknown[]).length ? (f!["pessoas"] as string[]) : d["tecnico"] ? [String(d["tecnico"])] : [];
    const auxiliar = String(f?.["auxiliar"] || d["auxiliar"] || "");
    const h = minutos / 60, nTec = Math.max(1, pessoas.length);
    const custoTec = ch.tec != null ? h * ch.tec * nTec : 0, custoAux = auxiliar && ch.aux != null ? h * ch.aux : 0;
    os.push({ contratoId: c ? c.id : null, id: String(r["id"]), num: String(r["num"] || ""), cliente: String(d["cliente"] || ""), fim, minutos, pessoas, auxiliar, custoTec: r2(custoTec), custoAux: r2(custoAux), custo: r2(custoTec + custoAux) });
  }
  os.sort((a, b) => a.fim.localeCompare(b.fim) || a.num.localeCompare(b.num));
  const linhas = contratos.map((c) => {
    const l = os.filter((o) => o.contratoId === c.id);
    const minutos = l.reduce((s, o) => s + o.minutos, 0), custo = r2(l.reduce((s, o) => s + o.custo, 0));
    const receita = c.valorPrev ?? 0;
    return {
      contratoId: c.id, cliente: c.cliente, cidade: c.cidade, ativo: c.ativo, freqNome: c.freqNome,
      omie: c.omie ? { numero: c.omie.numero, valor: c.omie.valor } : null,
      prevModo: c.prevModo, prevValor: c.prevValor, valorPrev: c.valorPrev,
      os: l, minutos, custo, resultado: r2(receita - custo),
    };
  }).sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
  const semContrato = os.filter((o) => o.contratoId == null);
  const avisos: string[] = [];
  if (ch.tec == null) avisos.push("Sem o custo por hora do técnico (Cadastros › Mão de obra): o custo ficou zerado.");
  else if (os.some((o) => o.auxiliar) && ch.aux == null) avisos.push("Sem o custo por hora do auxiliar (Cadastros › Mão de obra): o auxiliar não entrou no custo.");
  const semValor = linhas.filter((l) => l.valorPrev == null).length;
  if (semValor) avisos.push(semValor + (semValor === 1 ? " contrato sem" : " contratos sem") + " valor de preventiva (sem contrato Omie vinculado ou contrato sem valor).");
  return { de, ate, custoHora: ch, linhas, semContrato, avisos };
}

export async function atenderPreventivas(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/preventivas")) return null;
  if (request.method !== "GET" && request.headers.get("x-sgo") !== "1") return json({ erro: "Requisição recusada." }, 403);
  const { usuarioSgo, ehAdminSgo } = await import("./sessao");
  const eu = (await usuarioSgo(request)) as Eu | null;
  if (!eu) return json({ erro: "Faça login para continuar." }, 401);
  const admin = ehAdminSgo(eu);
  const ver = admin || eu.permissoes.includes(PERM_PREV);
  const usar = admin || (ver && eu.permissoes_nivel?.[PERM_PREV] !== "ver");
  const rota = url.pathname.slice("/api/preventivas".length) || "/";
  const sql = sgoSql();
  const hoje = hojeSP();
  try {
    // Fechamento da OS: contrato de preventiva ativo deste cliente (quem usa o Quadro de OS também pode ler).
    if (request.method === "GET" && rota === "/cliente") {
      if (!ver && !eu.permissoes.includes("at-os") && !eu.permissoes.includes("at-agenda")) return json({ erro: "Sem permissão." }, 403);
      const id = Number(url.searchParams.get("id") || 0);
      const nome = norm(url.searchParams.get("nome"));
      const lista = (await lerContratos(sql, { ativos: true })).map((r) => contratoJson(r, hoje));
      const c = (id && lista.find((x) => x.id === id)) || (nome ? lista.find((x) => norm(x.cliente) === nome) : null) || null;
      return json({ contrato: c });
    }
    // Relatório financeiro (Assistência › Relatório financeiro › Manutenção preventiva): admin ou quem tem o Relatório financeiro.
    // Valor da preventiva × custo do técnico nas OS de preventiva finalizadas no mês.
    if (request.method === "GET" && rota === "/financeiro") {
      if (!admin && !eu.permissoes.includes("at-relfin-prev")) return json({ erro: "Sem permissão para a aba \"Manutenção preventiva\" do Relatório financeiro." }, 403);
      const m = /^(\d{4})-(\d{2})$/.exec(url.searchParams.get("mes") || hoje.slice(0, 7));
      if (!m) return json({ erro: "Mês inválido." }, 400);
      const de = m[1] + "-" + m[2] + "-01", ate = m[1] + "-" + m[2] + "-" + p2(ultimoDia(Number(m[1]), Number(m[2]) - 1));
      return json(await relatorioFinanceiro(sql, de, ate, hoje));
    }
    if (!ver) return json({ erro: "Sem permissão para Manutenção preventiva." }, 403);

    if (request.method === "GET" && rota === "/") {
      const lista = (await lerContratos(sql)).map((r) => contratoJson(r, hoje));
      const ult = await sql`
        select distinct on (po.preventiva_id) po.preventiva_id, to_char(po.data_prevista, 'YYYY-MM-DD') de, po.rotulo, po.num, o.stage
        from sgo.preventiva_os po left join sgo.ordens_servico o on o.id = po.os_id
        order by po.preventiva_id, po.data_prevista desc`;
      const ultPor = new Map(ult.map((u) => [Number(u["preventiva_id"]), { de: String(u["de"]), rot: String(u["rotulo"]), num: (u["num"] as string) || "", stage: u["stage"] == null ? null : Number(u["stage"]) }]));
      const [ag] = await sql`select to_char(ultimo_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') quando, ultimo_ok, ultimo_erro from sgo.moni_agenda where chave = 'preventivas'`;
      return json({
        contratos: lista.map((c) => ({ ...c, ultima: ultPor.get(c.id) || null })),
        freqs: Object.entries(FREQS).map(([id, f]) => ({ id, nome: f.nome, mensal: f.meses > 0 })),
        pecas: Object.entries(PECAS).map(([id, nome]) => ({ id, nome })),
        usar, admin, hoje,
        agenda: ag ? { quando: ag["quando"] || null, ok: ag["ultimo_ok"], erro: ag["ultimo_erro"] || null } : null,
      });
    }

    if (request.method === "GET" && rota === "/mes") {
      const m = /^(\d{4})-(\d{2})$/.exec(url.searchParams.get("mes") || hoje.slice(0, 7));
      if (!m) return json({ erro: "Mês inválido." }, 400);
      const ano = Number(m[1]), mes = Number(m[2]) - 1;
      const de = m[1] + "-" + m[2] + "-01", ate = m[1] + "-" + m[2] + "-" + p2(ultimoDia(ano, mes));
      const rows = await sql`
        select po.preventiva_id, to_char(po.data_prevista, 'YYYY-MM-DD') de, to_char(po.ate, 'YYYY-MM-DD') ate, po.rotulo, po.os_id, po.num,
               p.cliente, p.cidade, o.stage, o.dados
        from sgo.preventiva_os po
        join sgo.preventivas p on p.id = po.preventiva_id
        left join sgo.ordens_servico o on o.id = po.os_id
        where po.data_prevista between ${de} and ${ate}
        order by po.data_prevista, p.cliente`;
      const itens = rows.map((r) => {
        let d: Row | null = null;
        try { d = r["dados"] ? (JSON.parse(String(r["dados"])) as Row) : null; } catch { d = null; }
        const stage = r["stage"] == null ? null : Number(r["stage"]);
        const st = statusOs(stage, d, String(r["ate"]), hoje);
        const f = (d?.["fech"] as Row) || null;
        const cob = (f?.["cobertura"] as Row) || null;
        return {
          contratoId: Number(r["preventiva_id"]), cliente: String(r["cliente"] || ""), cidade: (r["cidade"] as string) || "",
          de: String(r["de"]), ate: String(r["ate"]), rot: String(r["rotulo"]), osId: (r["os_id"] as string) || null, num: (r["num"] as string) || "",
          stage, status: st.txt, cls: st.cls, tecnico: (d?.["tecnico"] as string) || "", agDate: (d?.["agDate"] as string) || "",
          finDate: (d?.["finDate"] as string) || "", minutos: d ? minutosOs(d) : 0,
          valorRef: cob ? Number(cob["valorMORef"]) || 0 : 0, valorCobrado: f ? Number(f["valorTotal"]) || 0 : 0,
        };
      });
      // Previstas no mês que ainda não viraram OS (ex.: mês futuro ou contrato novo).
      const lista = (await lerContratos(sql, { ativos: true })).map((r) => ({ c: contratoJson(r, hoje), regra: regraDe(r) }));
      const tem = new Set(itens.map((i) => i.contratoId + "|" + i.de));
      const faltam = lista.flatMap(({ c, regra }) =>
        ocorrenciasDoMes(regra, ano, mes).filter((o) => !tem.has(c.id + "|" + o.de)).map((o) => ({ contratoId: c.id, cliente: c.cliente, cidade: c.cidade, de: o.de, ate: o.ate, rot: o.rot })),
      );
      return json({ mes: m[1] + "-" + m[2], itens, faltam, hoje });
    }

    if (request.method === "GET" && rota === "/contratos-omie") {
      if (!(await temContratosOmie(sql))) return json({ itens: [] });
      const q = String(url.searchParams.get("q") || "").trim().slice(0, 60);
      const dig = q.replace(/\D+/g, "");
      const like = "%" + q + "%";
      const rows = q.length < 2
        ? []
        : await sql`
            select id, numero, cliente_nome, cnpj_cpf, situacao, valor_mensal, omie_app_name, descricao_resumo
            from public.omie_contratos
            where cliente_nome ilike ${like} or numero ilike ${like}
              or (${dig.length >= 4} and regexp_replace(coalesce(cnpj_cpf, ''), '\\D', '', 'g') like ${"%" + dig + "%"})
            order by (situacao = '10') desc, cliente_nome
            limit 20`;
      return json({
        itens: rows.map((r) => ({
          id: Number(r["id"]), numero: (r["numero"] as string) || "", cliente: (r["cliente_nome"] as string) || "", doc: (r["cnpj_cpf"] as string) || "",
          ativo: r["situacao"] === "10", valor: r["valor_mensal"] == null ? null : Number(r["valor_mensal"]), empresa: (r["omie_app_name"] as string) || "",
          resumo: (r["descricao_resumo"] as string) || "",
        })),
      });
    }

    if (!usar) return json({ erro: "Você só pode ver as preventivas." }, 403);
    let body: Row = {};
    try { body = (await request.json()) as Row; } catch { body = {}; }
    const quem = eu.nome || eu.login;

    if (request.method === "POST" && rota === "/gerar") {
      const m = /^(\d{4})-(\d{2})$/.exec(String(body["mes"] || hoje.slice(0, 7)));
      if (!m) return json({ erro: "Mês inválido." }, 400);
      const r = await gerarPreventivasDoMes({ ano: Number(m[1]), mes: Number(m[2]) - 1, por: quem });
      return json(r);
    }

    if ((request.method === "POST" && rota === "/") || (request.method === "PUT" && /^\/\d+$/.test(rota))) {
      const v = validar(body);
      let id = request.method === "PUT" ? Number(rota.slice(1)) : 0;
      // Rateio do contrato: a parte da preventiva não pode somar mais que o contrato com as outras partes.
      const rateio = await import("./contrato-rateio");
      const [antigo] = id ? await sql`select omie_contrato_id from sgo.preventivas where id = ${id}` : [];
      const ctrAntigo = antigo?.["omie_contrato_id"] == null ? null : Number(antigo["omie_contrato_id"]);
      if (v.omie) {
        const outras = (await rateio.lerPartes(sql, v.omie)).filter((p) => p.servico !== "preventiva");
        const dono = outras.find((p) => p.modo === "restante");
        if (v.prevModo === "total" && dono) {
          throw new Error(`Informe o valor ou a porcentagem da preventiva: o restante deste contrato já é de "${rateio.SERVICOS.find((s) => s.id === dono.servico)?.nome ?? dono.servico}".`);
        }
        const parte = { servico: "preventiva", modo: (v.prevModo === "total" ? "restante" : v.prevModo) as "valor" | "pct" | "restante", valor: v.prevValor };
        rateio.validarPartes((await sql`select valor_mensal from public.omie_contratos where id = ${v.omie}`).map((r) => (r["valor_mensal"] == null ? null : Number(r["valor_mensal"])))[0] ?? null, [...outras, parte]);
        await rateio.gravarParte(sql, v.omie, parte, "preventiva", quem, "preventiva");
      }
      // Trocou de contrato: a parte da preventiva sai do contrato antigo (se nenhuma outra preventiva usa ele).
      if (ctrAntigo && ctrAntigo !== v.omie) {
        const [outra] = await sql`select 1 from sgo.preventivas where omie_contrato_id = ${ctrAntigo} and id <> ${id} limit 1`;
        if (!outra) await rateio.gravarParte(sql, ctrAntigo, null, "preventiva", quem, "preventiva");
      }
      if (id) {
        const r = await sql`
          update sgo.preventivas set cliente = ${v.cliente}, parceiro_id = ${v.parceiro}, documento = ${v.documento}, cidade = ${v.cidade},
            endereco = ${v.endereco}, omie_contrato_id = ${v.omie}, freq = ${v.freq}, semana = ${v.semana}, inicio = ${v.inicio},
            sistemas = ${v.sistemas}, pecas = ${v.pecas}, equipe = ${v.equipe}, tempo_min = ${v.tempo}, obs = ${v.obs},
            ativo = ${v.ativo}, fim = ${v.fim}, prev_modo = ${v.prevModo}, prev_valor = ${v.prevValor}, atualizado_por = ${quem}, atualizado_em = now()
          where id = ${id} returning id`;
        if (!r.length) return json({ erro: "Contrato não encontrado." }, 404);
      } else {
        const [r] = await sql`
          insert into sgo.preventivas (cliente, parceiro_id, documento, cidade, endereco, omie_contrato_id, freq, semana, inicio, sistemas, pecas, equipe, tempo_min, obs, ativo, fim, prev_modo, prev_valor, criado_por, atualizado_por)
          values (${v.cliente}, ${v.parceiro}, ${v.documento}, ${v.cidade}, ${v.endereco}, ${v.omie}, ${v.freq}, ${v.semana}, ${v.inicio}, ${v.sistemas}, ${v.pecas}, ${v.equipe}, ${v.tempo}, ${v.obs}, ${v.ativo}, ${v.fim}, ${v.prevModo}, ${v.prevValor}, ${quem}, ${quem})
          returning id`;
        id = Number(r?.["id"]);
      }
      // Já deixa no quadro as preventivas deste mês que ainda não passaram.
      let geradas: { num: string; cliente: string; rot: string }[] = [];
      if (v.ativo) {
        const g = await gerarPreventivasDoMes({ ano: Number(hoje.slice(0, 4)), mes: Number(hoje.slice(5, 7)) - 1, por: quem, id });
        geradas = g.criadas;
      }
      const [row] = await lerContratos(sql, { id });
      return json({ contrato: row ? contratoJson(row, hoje) : null, geradas });
    }
    return json({ erro: "Não encontrado." }, 404);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Falha nas preventivas.";
    if (!/^(Informe|Escolha|Data|A soma|A porcentagem|Só um|O contrato está sem valor)/.test(msg)) console.error("[sgo] preventivas", e);
    return json({ erro: msg }, 400);
  }
}
