/**
 * SGO Âncora — Monitoramento › Rastreamento: rastreadores da Full Track ligados aos contratos da Omie e às contas do Moni.
 *
 * A Full Track é SÓ LIDA (login + consultas). Nada de comando, bloqueio, instalação ou cadastro por aqui.
 * A cópia fica em sgo.ft_cache (uma linha por consulta) e é atualizada a cada hora quando alguém abre a tela,
 * ou no botão "Sincronizar Full Track". O vínculo rastreador ↔ contrato Omie ↔ conta Moni fica em sgo.rast_vinculos.
 *
 * .env: FULLTRACK_USUARIO e FULLTRACK_SENHA (usuário da plataforma Full Track). FULLTRACK_URL é opcional.
 */
import "@tanstack/react-start/server-only";

import { sgoSql } from "./d1";

type Sql = ReturnType<typeof sgoSql>;
type Row = Record<string, unknown>;
type Eu = { login: string; nome?: string; perfil: string; permissoes: string[]; permissoes_nivel?: Record<string, string> };

const PERM = "mon-rast";
const MINUTOS_SYNC = 60;
const CONSULTAS: Record<string, string> = {
  trackers: "/trackers/all",
  products: "/trackers/products",
  vehicles: "/vehicles/all",
  vtypes: "/vehicles/types",
  clients: "/clients/all",
  events: "/events/all",
  instalados: "/workshop/list",
  estoque: "/workshop/trackers",
  alerts: "/alerts/all",
};

function json(d: unknown, status = 200) {
  return Response.json(d, { status, headers: { "cache-control": "no-store" } });
}
const txt = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s || null;
};
const dig = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/* ---------------- banco ---------------- */

let pronto: Promise<void> | null = null;
export async function garantirRastreamento(sql: Sql) {
  pronto ??= (async () => {
    await sql.unsafe(`
      create table if not exists sgo.ft_cache (
        chave text primary key,
        dados jsonb not null default '[]'::jsonb,
        em timestamptz not null default now()
      );
      create table if not exists sgo.ft_sinc (
        id int primary key default 1,
        em timestamptz, ok boolean, erro text, origem text, por text, reservado_em timestamptz
      );
      create table if not exists sgo.rast_vinculos (
        rastreador_id bigint primary key,
        omie_contrato_id bigint,
        moni_empresa int,
        moni_codigo int,
        obs text,
        atualizado_em timestamptz not null default now(),
        atualizado_por text
      );
      insert into sgo.ft_sinc (id) values (1) on conflict do nothing;
    `);
  })().catch((e) => {
    pronto = null;
    throw e;
  });
  return pronto;
}

/* ---------------- Full Track (só leitura) ---------------- */

function config() {
  const usuario = (process.env["FULLTRACK_USUARIO"] ?? "").trim();
  const senha = process.env["FULLTRACK_SENHA"] ?? "";
  const base = (process.env["FULLTRACK_URL"] ?? "https://web-service2.ftdata.com.br").trim().replace(/\/+$/, "");
  return usuario && senha ? { usuario, senha, base } : null;
}

const TOKEN = "__sgo_ft_token__";
async function token(forcar = false): Promise<string> {
  const g = globalThis as Record<string, unknown>;
  const atual = g[TOKEN] as { t: string; ate: number } | undefined;
  if (!forcar && atual && atual.ate > Date.now()) return atual.t;
  const c = config();
  if (!c) throw new Error("Full Track não configurada: coloque FULLTRACK_USUARIO e FULLTRACK_SENHA no .env do servidor.");
  const r = await fetch(c.base + "/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: c.usuario, password: c.senha }),
  });
  const j = (await r.json().catch(() => ({}))) as Row;
  const t = txt(j["access_token"]);
  if (!r.ok || !t) throw new Error("A Full Track recusou o login (HTTP " + r.status + "). Confira o usuário e a senha no .env.");
  g[TOKEN] = { t, ate: Date.now() + 25 * 60_000 };
  return t;
}

async function consultar(caminho: string): Promise<Row[]> {
  const c = config()!;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const r = await fetch(c.base + caminho, { headers: { authorization: "Bearer " + (await token(tentativa > 0)) } });
    if (r.status === 401 && tentativa === 0) continue;
    if (r.status === 404) return []; // a Full Track responde 404 quando a lista está vazia
    const j = (await r.json().catch(() => null)) as unknown;
    if (!r.ok) throw new Error("Full Track " + caminho + ": HTTP " + r.status);
    const d = Array.isArray(j) ? j : (j as Row | null)?.["data"];
    if (Array.isArray(d)) return d as Row[];
    if (d && typeof d === "object") return Object.values(d as Row) as Row[];
    return [];
  }
  return [];
}

export async function sincronizarFullTrack(origem: string, por: string | null) {
  const sql = sgoSql();
  await garantirRastreamento(sql);
  const t0 = Date.now();
  try {
    const lidos: Record<string, Row[]> = {};
    for (const [chave, caminho] of Object.entries(CONSULTAS)) lidos[chave] = await consultar(caminho);
    if (!lidos["trackers"]!.length) throw new Error("A Full Track não devolveu nenhum rastreador.");
    for (const [chave, dados] of Object.entries(lidos)) {
      await sql`insert into sgo.ft_cache (chave, dados, em) values (${chave}, ${sql.json(dados as never)}, now())
                on conflict (chave) do update set dados = excluded.dados, em = now()`;
    }
    await sql`update sgo.ft_sinc set em = now(), ok = true, erro = null, origem = ${origem}, por = ${por}, reservado_em = null where id = 1`;
    return { ok: true, rastreadores: lidos["trackers"]!.length, ms: Date.now() - t0 };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`update sgo.ft_sinc set em = now(), ok = false, erro = ${msg}, origem = ${origem}, por = ${por}, reservado_em = null where id = 1`;
    throw e;
  }
}

/** Ao abrir a tela: se a cópia tem mais de uma hora, atualiza em segundo plano (um processo por vez). */
async function talvezSincronizar(sql: Sql) {
  if (!config()) return;
  const r = await sql`
    update sgo.ft_sinc set reservado_em = now()
    where id = 1 and (em is null or em < now() - make_interval(mins => ${MINUTOS_SYNC}))
      and (reservado_em is null or reservado_em < now() - interval '10 minutes')
    returning id`;
  if (r.length) void sincronizarFullTrack("automático (ao abrir)", null).catch((e) => console.warn("[sgo] Full Track", e instanceof Error ? e.message : e));
}

/* ---------------- montagem da lista ---------------- */

/** "30/11/2026 23:07:14" -> ISO; "01/01/1970…" (vazio na Full Track) -> null.
 * A Full Track manda data e hora em UTC (conferido: comunicação às 18:07 com o relógio em 15:07 de Brasília). Só data (sem hora) fica como dia local. */
function dataFt(v: unknown): string | null {
  const s = String(v ?? "").trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (m) {
    if (m[3] === "1970") return null;
    return `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6] ?? "00"}Z`;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) {
    if (m[1] === "1970" || m[1] === "0000") return null;
    return m[4] ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}Z` : `${m[1]}-${m[2]}-${m[3]}T00:00:00-03:00`;
  }
  return null;
}

async function cache(sql: Sql) {
  const rows = await sql`select chave, dados, em from sgo.ft_cache`;
  const d: Record<string, Row[]> = {};
  let em: string | null = null;
  for (const r of rows) {
    d[String(r["chave"])] = (typeof r["dados"] === "string" ? JSON.parse(r["dados"] as string) : r["dados"]) as Row[];
    if (r["chave"] === "trackers") em = new Date(r["em"] as string).toISOString();
  }
  return { d, em };
}

type Contrato = { id: number; empresa: string; numero: string | null; cliente: string | null; doc: string; situacao: string; valor: number | null; descricao: string | null };

async function contratosPorId(sql: Sql, ids: number[]) {
  const m = new Map<number, Contrato>();
  if (!ids.length) return m;
  const rows = await sql`select id, omie_app_name, numero, cliente_nome, cnpj_cpf, situacao, valor_mensal, descricao_resumo from public.omie_contratos where id = any(${ids})`;
  for (const r of rows) m.set(Number(r["id"]), linhaContrato(r));
  return m;
}
function linhaContrato(r: Row): Contrato {
  return {
    id: Number(r["id"]),
    empresa: String(r["omie_app_name"] ?? ""),
    numero: txt(r["numero"]),
    cliente: txt(r["cliente_nome"]),
    doc: dig(r["cnpj_cpf"]),
    situacao: String(r["situacao"] ?? ""),
    valor: r["valor_mensal"] == null ? null : Number(r["valor_mensal"]),
    descricao: txt(r["descricao_resumo"]),
  };
}

/** Parte "rastreio" do rateio de cada contrato (R$/mês). Sem rateio, não entra no mapa (vale o contrato inteiro). */
async function fatiasRastreio(sql: Sql, ids: number[]) {
  const m = new Map<number, number>();
  if (!ids.length) return m;
  try {
    const { calcular } = await import("./contrato-rateio");
    const rows = await sql`select r.omie_contrato_id id, r.servico, r.modo, r.valor, c.valor_mensal from sgo.contrato_rateio r join public.omie_contratos c on c.id = r.omie_contrato_id where r.omie_contrato_id = any(${ids})`;
    const por = new Map<number, { total: number | null; partes: { servico: string; modo: "valor" | "pct" | "restante"; valor: number | null }[] }>();
    for (const r of rows) {
      const id = Number(r["id"]);
      const e = por.get(id) ?? { total: r["valor_mensal"] == null ? null : Number(r["valor_mensal"]), partes: [] };
      e.partes.push({ servico: String(r["servico"]), modo: String(r["modo"]) as "valor", valor: r["valor"] == null ? null : Number(r["valor"]) });
      por.set(id, e);
    }
    for (const [id, e] of por) m.set(id, calcular(e.total, e.partes).linhas.filter((l) => l.servico === "rastreio").reduce((s, l) => s + (l.reais ?? 0), 0));
  } catch {
    /* rateio ainda não instalado */
  }
  return m;
}

async function montar(sql: Sql) {
  const { d, em } = await cache(sql);
  const trackers = d["trackers"] ?? [];
  const prod = new Map((d["products"] ?? []).map((p) => [String(p["ras_prd_id"]), p]));
  const cli = new Map((d["clients"] ?? []).map((c) => [String(c["ras_cli_id"]), c]));
  const tipos = new Map((d["vtypes"] ?? []).map((t) => [String(t["ras_vtp_id"] ?? t["ras_vti_id"] ?? t["id"] ?? ""), txt(t["ras_vtp_desc"] ?? t["ras_vti_desc"] ?? t["descricao"])]));
  const vei = new Map<string, Row>();
  for (const v of d["vehicles"] ?? []) if (v["ras_vei_equipamento"]) vei.set(String(v["ras_vei_equipamento"]), v);
  const eve = new Map((d["events"] ?? []).map((e) => [String(e["ras_ras_id"]), e]));
  const inst = new Map((d["instalados"] ?? []).map((w) => [String(w["ras_ras_id_aparelho"]), w]));
  const estoque = new Set((d["estoque"] ?? []).map((w) => String(w["ras_ras_id_aparelho"])));
  const alertas = new Map<string, number>();
  for (const a of d["alerts"] ?? []) {
    const k = String(a["ras_eal_id_veiculo"] ?? "");
    if (k) alertas.set(k, (alertas.get(k) ?? 0) + 1);
  }

  const vinc = new Map<number, Row>();
  for (const v of await sql`select * from sgo.rast_vinculos`) vinc.set(Number(v["rastreador_id"]), v);

  // Sugestões pelo CPF/CNPJ: contrato ativo da Omie (de preferência com "rastre" na descrição) e conta do Moni.
  const docs = [...new Set([...cli.values()].map((c) => dig(c["ras_cli_cnpj"])).filter((x) => x.length >= 11))];
  const ctrDoc = new Map<string, Contrato[]>();
  const moniDoc = new Map<string, Row[]>();
  if (docs.length) {
    const cs = await sql`
      select id, omie_app_name, numero, cliente_nome, cnpj_cpf, situacao, valor_mensal, descricao_resumo
      from public.omie_contratos
      where excluido_em is null and situacao = '10' and regexp_replace(coalesce(cnpj_cpf,''), '[^0-9]', '', 'g') = any(${docs})`;
    for (const r of cs) {
      const c = linhaContrato(r);
      (ctrDoc.get(c.doc) ?? ctrDoc.set(c.doc, []).get(c.doc)!).push(c);
    }
    try {
      const ms = await sql`
        select empresa, codigo, segundo_codigo, nome, documento, cidade, cancelado
        from public.moni_contas
        where excluido_em is null and coalesce(cancelado, false) = false
          and ltrim(regexp_replace(coalesce(documento,''), '[^0-9]', '', 'g'), '0') = any(${docs.map((x) => x.replace(/^0+/, ""))})`;
      for (const r of ms) {
        const k = dig(r["documento"]).replace(/^0+/, "");
        (moniDoc.get(k) ?? moniDoc.set(k, []).get(k)!).push(r);
      }
    } catch {
      /* espelho do Moni indisponível */
    }
  }
  const ctrIds = [...new Set([...vinc.values()].map((v) => Number(v["omie_contrato_id"])).filter((x) => x > 0))];
  const ctrs = await contratosPorId(sql, ctrIds);
  const fatias = await fatiasRastreio(sql, ctrIds);
  const moniLig = new Map<string, Row>();
  const chavesMoni = [...vinc.values()].filter((v) => v["moni_codigo"]).map((v) => [Number(v["moni_empresa"]), Number(v["moni_codigo"])] as const);
  if (chavesMoni.length) {
    try {
      const ms = await sql`select empresa, codigo, segundo_codigo, nome, cidade, cancelado from public.moni_contas where codigo = any(${chavesMoni.map((c) => c[1])})`;
      for (const r of ms) moniLig.set(r["empresa"] + ":" + r["codigo"], r);
    } catch {
      /* ignore */
    }
  }
  // quantos rastreadores dividem cada contrato (para não somar o mesmo contrato duas vezes)
  const porContrato = new Map<number, number>();
  for (const v of vinc.values()) if (v["omie_contrato_id"]) porContrato.set(Number(v["omie_contrato_id"]), (porContrato.get(Number(v["omie_contrato_id"])) ?? 0) + 1);

  const contaMoni = (r: Row) => ({
    empresa: Number(r["empresa"]),
    codigo: Number(r["codigo"]),
    conta: txt(r["segundo_codigo"]) ?? String(r["codigo"]),
    nome: txt(r["nome"]),
    cidade: txt(r["cidade"]),
    cancelada: !!r["cancelado"],
  });

  const itens = trackers.map((t) => {
    const id = Number(t["ras_ras_id"]);
    const aparelho = String(t["ras_ras_id_aparelho"] ?? "");
    const p = prod.get(String(t["ras_ras_prd_id"]));
    const c = cli.get(String(t["ras_ras_cli_id"]));
    const v = vei.get(String(id));
    const e = eve.get(String(id));
    const w = inst.get(aparelho);
    const lig = vinc.get(id);
    const doc = c ? dig(c["ras_cli_cnpj"]) : "";
    const ctrId = lig?.["omie_contrato_id"] ? Number(lig["omie_contrato_id"]) : null;
    const ctr = ctrId ? ctrs.get(ctrId) ?? null : null;
    const fatia = ctrId != null && fatias.has(ctrId) ? fatias.get(ctrId)! : null;
    const sugCtr = !ctrId && doc ? (ctrDoc.get(doc) ?? []).slice().sort((a, b) => Number(/rastre/i.test(b.descricao ?? "")) - Number(/rastre/i.test(a.descricao ?? ""))) : [];
    const moniK = lig?.["moni_codigo"] ? lig["moni_empresa"] + ":" + lig["moni_codigo"] : null;
    const moni = moniK ? (moniLig.get(moniK) ? contaMoni(moniLig.get(moniK)!) : { empresa: Number(lig!["moni_empresa"]), codigo: Number(lig!["moni_codigo"]), conta: String(lig!["moni_codigo"]), nome: null, cidade: null, cancelada: false }) : null;
    const sugMoni = !moni && doc ? (moniDoc.get(doc.replace(/^0+/, "")) ?? []).map(contaMoni) : [];
    const ult = dataFt(e?.["ras_ras_data_ult_comunicacao"]) ?? dataFt(e?.["ras_eve_data_enviado"]);
    const ativo = String(t["ras_ras_status"]) === "1";
    return {
      id,
      aparelho,
      imei: txt(t["ras_ras_imei"]),
      ativo,
      situacao: !ativo ? "inativo" : v || w ? "instalado" : estoque.has(aparelho) ? "estoque" : "sem_veiculo",
      chip: txt(t["ras_ras_chip"]),
      linha: txt(t["ras_ras_linha"]),
      operadora: txt(t["ras_ope_nome"]),
      modelo: p ? [txt(p["ras_prd_fabricante"]), txt(p["ras_prd_desc"])].filter(Boolean).join(" ") : null,
      modeloVersao: p ? [txt(p["ras_prd_modelo"]), txt(p["ras_prd_versao"])].filter(Boolean).join(" · ") || null : null,
      cliente: c
        ? { id: Number(c["ras_cli_id"]), nome: txt(c["ras_cli_desc"]), razao: txt(c["ras_cli_razao"]), doc, tipo: txt(c["ras_cli_tipo"]), cidade: txt(c["ras_cli_cidade"]), uf: txt(c["ras_cli_uf"]), endereco: [txt(c["ras_cli_endereco"]), txt(c["ras_cli_bairro"])].filter(Boolean).join(" · ") || null, liberado: String(c["ras_cli_liberado"] ?? "") === "S" }
        : null,
      veiculo: v
        ? { id: Number(v["ras_vei_id"]), placa: txt(v["ras_vei_placa"]), nome: txt(v["ras_vei_veiculo"]), modelo: txt(v["ras_vei_modelo"]), ano: txt(v["ras_vei_ano"]), cor: txt(v["ras_vei_cor"]), chassi: txt(v["ras_vei_chassi"]), renavam: txt(v["ras_vei_renavam"]), tipo: tipos.get(String(v["ras_vei_tipo"])) ?? null, odometro: v["ras_vei_odometro"] == null ? null : Number(v["ras_vei_odometro"]), cadastro: txt(v["ras_vei_data_cadastro"]) }
        : null,
      instalacao: w ? txt(w["ras_ins_data_instalacao"]) : null,
      ultima: ult,
      posicao: e
        ? { lat: Number(e["ras_eve_latitude"]) || null, lng: Number(e["ras_eve_longitude"]) || null, ignicao: Number(e["ras_eve_ignicao"]) === 1, velocidade: Number(e["ras_eve_velocidade"]) || 0, bateria: e["ras_eve_porc_bat_backup"] == null ? null : Number(e["ras_eve_porc_bat_backup"]), voltagem: e["ras_eve_voltagem"] == null ? null : Number(e["ras_eve_voltagem"]), satelites: e["ras_eve_satelites"] == null ? null : Number(e["ras_eve_satelites"]), sinal: e["ras_eve_nivel_sinal_gprs"] == null ? null : Number(e["ras_eve_nivel_sinal_gprs"]) }
        : null,
      alertas: v ? alertas.get(String(v["ras_vei_id"])) ?? 0 : 0,
      contrato: ctr ? { ...ctr, rastreio: fatia, divide: porContrato.get(ctr.id) ?? 1 } : null,
      sugContrato: sugCtr.slice(0, 3),
      moni,
      sugMoni: sugMoni.slice(0, 3),
      obs: txt(lig?.["obs"]),
    };
  });
  const sinc = (await sql`select em, ok, erro, origem from sgo.ft_sinc where id = 1`)[0] ?? null;
  return {
    configurada: !!config(),
    copiaEm: em,
    sinc: sinc ? { em: sinc["em"] ? new Date(sinc["em"] as string).toISOString() : null, ok: sinc["ok"], erro: txt(sinc["erro"]), origem: txt(sinc["origem"]) } : null,
    itens,
  };
}

/* ---------------- buscas para ligar ---------------- */

async function buscarContratos(sql: Sql, q: string) {
  const termo = q.trim();
  const d = dig(termo);
  if (termo.length < 2) return [];
  const like = "%" + termo.toLowerCase() + "%";
  const rows = await sql`
    select id, omie_app_name, numero, cliente_nome, cnpj_cpf, situacao, valor_mensal, descricao_resumo
    from public.omie_contratos
    where excluido_em is null
      and (lower(coalesce(cliente_nome,'')) like ${like} or lower(coalesce(numero,'')) like ${like} or lower(coalesce(descricao_resumo,'')) like ${like}
           or (${d.length >= 3} and regexp_replace(coalesce(cnpj_cpf,''), '[^0-9]', '', 'g') like ${"%" + d + "%"}))
    order by (situacao = '10') desc, cliente_nome
    limit 30`;
  return rows.map(linhaContrato);
}

async function buscarMoni(sql: Sql, q: string) {
  const termo = q.trim();
  if (termo.length < 2) return [];
  const like = "%" + termo.toLowerCase() + "%";
  const d = dig(termo);
  const rows = await sql`
    select empresa, codigo, segundo_codigo, nome, cidade, cancelado
    from public.moni_contas
    where excluido_em is null
      and (lower(coalesce(nome,'')) like ${like} or lower(coalesce(segundo_codigo,'')) like ${like} or codigo::text = ${termo}
           or (${d.length >= 3} and regexp_replace(coalesce(documento,''), '[^0-9]', '', 'g') like ${"%" + d + "%"}))
    order by cancelado nulls first, nome
    limit 30`;
  return rows.map((r) => ({ empresa: Number(r["empresa"]), codigo: Number(r["codigo"]), conta: txt(r["segundo_codigo"]) ?? String(r["codigo"]), nome: txt(r["nome"]), cidade: txt(r["cidade"]), cancelada: !!r["cancelado"] }));
}

/* ---------------- rotas ---------------- */

export async function atenderRastreamento(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/rastreamento")) return null;
  const metodo = request.method;
  if (metodo !== "GET" && request.headers.get("x-sgo") !== "1") return json({ erro: "Requisição recusada." }, 403);
  const { usuarioSgo, ehAdminSgo } = await import("./sessao");
  const eu = (await usuarioSgo(request)) as Eu | null;
  if (!eu) return json({ erro: "Faça login para continuar." }, 401);
  const admin = ehAdminSgo(eu as never);
  if (!admin && !eu.permissoes.includes(PERM)) return json({ erro: "Sem permissão para Rastreamento." }, 403);
  const podeMudar = admin || eu.permissoes_nivel?.[PERM] !== "ver";
  const rota = url.pathname.slice("/api/rastreamento".length) || "/";
  const sql = sgoSql();
  const por = eu.nome || eu.login;
  try {
    await garantirRastreamento(sql);
    if (metodo === "GET" && rota === "/") {
      // primeira vez (cópia vazia): lê a Full Track agora; depois, só em segundo plano a cada hora
      const vazia = !(await sql`select 1 from sgo.ft_cache where chave = ${"trackers"}`).length;
      if (vazia && config()) await sincronizarFullTrack("primeira leitura", por).catch(() => null);
      else await talvezSincronizar(sql);
      return json({ ...(await montar(sql)), podeMudar });
    }
    if (metodo === "POST" && rota === "/sincronizar") {
      if (!config()) return json({ erro: "Full Track não configurada: coloque FULLTRACK_USUARIO e FULLTRACK_SENHA no .env do servidor." }, 400);
      return json(await sincronizarFullTrack("manual", por));
    }
    if (metodo === "GET" && rota === "/contratos") return json({ itens: await buscarContratos(sql, url.searchParams.get("q") ?? "") });
    if (metodo === "GET" && rota === "/moni") return json({ itens: await buscarMoni(sql, url.searchParams.get("q") ?? "") });
    if (metodo === "POST" && rota === "/vinculo") {
      if (!podeMudar) return json({ erro: "Seu acesso a Rastreamento é só consulta." }, 403);
      const b = ((await request.json().catch(() => ({}))) || {}) as Row;
      const ids = (Array.isArray(b["rastreadores"]) ? (b["rastreadores"] as unknown[]) : []).map(Number).filter((x) => Number.isInteger(x) && x > 0);
      if (!ids.length) return json({ erro: "Nenhum rastreador escolhido." }, 400);
      const muda = (k: string) => Object.prototype.hasOwnProperty.call(b, k);
      if (muda("contratoId") && b["contratoId"] != null) {
        const ok = await sql`select 1 from public.omie_contratos where id = ${Number(b["contratoId"])}`;
        if (!ok.length) return json({ erro: "Contrato não encontrado." }, 400);
      }
      const moni = b["moni"] as Row | null | undefined;
      for (const id of ids) {
        await sql`insert into sgo.rast_vinculos (rastreador_id, atualizado_por) values (${id}, ${por}) on conflict do nothing`;
        if (muda("contratoId")) await sql`update sgo.rast_vinculos set omie_contrato_id = ${b["contratoId"] == null ? null : Number(b["contratoId"])}, atualizado_em = now(), atualizado_por = ${por} where rastreador_id = ${id}`;
        if (muda("moni")) await sql`update sgo.rast_vinculos set moni_empresa = ${moni ? Number(moni["empresa"]) : null}, moni_codigo = ${moni ? Number(moni["codigo"]) : null}, atualizado_em = now(), atualizado_por = ${por} where rastreador_id = ${id}`;
        if (muda("obs")) await sql`update sgo.rast_vinculos set obs = ${txt(b["obs"])}, atualizado_em = now(), atualizado_por = ${por} where rastreador_id = ${id}`;
      }
      return json({ ok: true, alterados: ids.length });
    }
    return json({ erro: "Não encontrado." }, 404);
  } catch (e) {
    console.error("[sgo] rastreamento", e);
    return json({ erro: e instanceof Error ? e.message : "Falha no Rastreamento." }, 500);
  }
}
