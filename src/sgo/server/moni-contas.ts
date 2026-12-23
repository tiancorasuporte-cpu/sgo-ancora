/**
 * SGO Âncora — Contas monitoradas (Moni) × contratos Omie.
 *
 * O Moni é SÓ LIDO (SELECT via Moni Integração). Vínculos, donos e isenções ficam no banco do SGO.
 * Uma conta tem no máximo um vínculo aberto: um contrato Omie (que pode ter várias contas) ou uma isenção.
 */
import "@tanstack/react-start/server-only";

import { sgoSql } from "./d1";

type Eu = { login: string; perfil: string; permissoes: string[] };
type Linha = Record<string, unknown>;

const SIT_CONTRATO: Record<string, string> = { "00": "Em elaboração", "10": "Ativo", "90": "Suspenso", "99": "Cancelado", EX: "Excluído na Omie" };

function json(d: unknown, status = 200) {
  return Response.json(d, { status, headers: { "cache-control": "no-store" } });
}
function digitos(v: unknown) {
  return String(v ?? "").replace(/\D/g, "");
}
function cpfValido(c: string) {
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(c[t])) return false;
  }
  return true;
}
function cnpjValido(c: string) {
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [12, 13]) {
    const p = t === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(c[i]) * p[i]!;
    const d = s % 11 < 2 ? 0 : 11 - (s % 11);
    if (d !== Number(c[t])) return false;
  }
  return true;
}
/** CPF/CNPJ do Moni (CGC vem com zeros à esquerda; CPF às vezes "0"). */
function docMoni(cgc: unknown, cpf: unknown): string | null {
  for (const v of [cgc, cpf]) {
    const d = digitos(v).replace(/^0+/, "");
    if (!d) continue;
    const c11 = d.padStart(11, "0"), c14 = d.padStart(14, "0");
    if (d.length <= 11 && cpfValido(c11)) return c11;
    if (cnpjValido(c14)) return c14;
    if (d.length <= 11) return c11;
    return c14;
  }
  return null;
}
/** "04/06/2026 00:00:00:000" -> "2026-06-04" */
function dataMoni(v: unknown): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(v ?? ""));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
/** Empresas do Moni que são nossas (Angela e Âncora): conta a conta, com dono e pagador. As outras são terceiras. */
function empresasProprias(): Set<number> {
  const l = String(process.env["MONI_EMPRESAS_PROPRIAS"] || "1,3").split(/[,; ]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return new Set(l.length ? l : [1, 3]);
}

async function lerMoni(comando: string): Promise<Linha[]> {
  const { moniLerDados } = await import("@/server/moni/client");
  const rows = (await moniLerDados(comando)) as Linha[];
  const erro = rows[0] && (rows[0]["Erro"] ?? rows[0]["erro"]);
  if (erro) throw new Error("Moni: " + String(erro));
  return rows;
}

// ---------------------------------------------------------------- sincronização
/** Guarda quando cada atualização rodou (manual ou automática) — usado pelo agendador e mostrado nas telas. */
export async function registrarAtualizacao(chave: "moni" | "omie", ok: boolean, origem: string, resumo: unknown, erro?: string) {
  const sql = sgoSql();
  await sql`insert into sgo.moni_agenda (chave, ultimo_em, ultimo_ok, ultimo_erro, origem, resumo, reservado_em)
    values (${chave}, now(), ${ok}, ${erro ?? null}, ${origem}, ${sql.json((resumo ?? null) as never)}, null)
    on conflict (chave) do update set ultimo_em = now(), ultimo_ok = excluded.ultimo_ok, ultimo_erro = excluded.ultimo_erro,
      origem = excluded.origem, resumo = excluded.resumo, reservado_em = null`;
}

export async function infoAtualizacoes() {
  const sql = sgoSql();
  const rows = await sql`select chave, ultimo_em, ultimo_ok, ultimo_erro, origem from sgo.moni_agenda`;
  const m: Record<string, unknown> = {};
  for (const r of rows) m[String(r["chave"])] = { em: r["ultimo_em"], ok: r["ultimo_ok"], erro: r["ultimo_erro"], origem: r["origem"] };
  return { moni: m["moni"] ?? null, omie: m["omie"] ?? null, auto: process.env["MONI_SYNC_AUTO"] !== "false" };
}

export async function sincronizarMoni(origem = "manual") {
  try {
    const r = await lerMoniContas();
    await registrarAtualizacao("moni", true, origem, r);
    return r;
  } catch (e) {
    await registrarAtualizacao("moni", false, origem, null, e instanceof Error ? e.message : String(e)).catch(() => {});
    throw e;
  }
}

async function lerMoniContas() {
  const sql = sgoSql();
  const empresas = await lerMoni("SELECT CODIGO, NOME FROM Empresas");
  const contas = await lerMoni(
    "SELECT C.EMPRESA, C.CODIGO, C.SEGUNDOCODIGO, C.PARTICAO, C.NOME, C.RAZAOSOCIAL, C.CGC, C.CPF, C.TIPO, C.SUSPENSO, C.CANCELADO, C.DATACADASTRO, C.CORTESIA, C.ENDERECO, C.NUMERO, C.BAIRRO, C.CEP, CI.DESCRICAO AS CIDADE, CI.UF AS UF FROM Clientes C LEFT JOIN Cidades CI ON CI.CODIGO = C.CODIGOCIDADE",
  );
  const emp = empresas
    .map((e) => ({ codigo: Number(e["CODIGO"]), nome: String(e["NOME"] ?? "").trim() }))
    .filter((e) => Number.isFinite(e.codigo) && e.nome);
  const lin = contas
    .map((c) => {
      const end = [String(c["ENDERECO"] ?? "").trim(), String(c["NUMERO"] ?? "").trim()].filter(Boolean).join(", ");
      return {
        empresa: Number(c["EMPRESA"] ?? 1) || 1,
        codigo: Number(c["CODIGO"]),
        segundo_codigo: String(c["SEGUNDOCODIGO"] ?? "").trim().slice(0, 20) || null,
        nome: String(c["NOME"] ?? "").trim().slice(0, 120) || "(sem nome)",
        razao_social: String(c["RAZAOSOCIAL"] ?? "").trim().slice(0, 120) || null,
        cgc: digitos(c["CGC"]).slice(0, 32) || null,
        documento: docMoni(c["CGC"], c["CPF"]),
        tipo: c["TIPO"] == null ? null : Number(c["TIPO"]),
        suspenso: Number(c["SUSPENSO"] ?? 0) === 1,
        cancelado: Number(c["CANCELADO"] ?? 0) === 1,
        cortesia: Number(c["CORTESIA"] ?? 0) === 1,
        data_cadastro: dataMoni(c["DATACADASTRO"]),
        endereco: end.slice(0, 120) || null,
        bairro: String(c["BAIRRO"] ?? "").trim().slice(0, 60) || null,
        cep: c["CEP"] ? String(c["CEP"]).slice(0, 16) : null,
        particao: String(c["PARTICAO"] ?? "").trim().slice(0, 4) || null,
        cidade: [String(c["CIDADE"] ?? "").trim(), String(c["UF"] ?? "").trim()].filter(Boolean).join(" - ").slice(0, 80) || null,
      };
    })
    .filter((c) => Number.isFinite(c.codigo));

  await sql.begin(async (tx) => {
    for (const e of emp) {
      await tx`insert into sgo.moni_empresas (codigo, nome, visto_em) values (${e.codigo}, ${e.nome}, now())
        on conflict (codigo) do update set nome = excluded.nome, visto_em = now()`;
    }
    for (let i = 0; i < lin.length; i += 500) {
      const lote = tx.json(lin.slice(i, i + 500) as never);
      await tx.unsafe(
        `insert into public.moni_contas (empresa, codigo, segundo_codigo, nome, razao_social, cgc, documento, tipo, suspenso, cancelado, cortesia, data_cadastro, endereco, bairro, cep, particao, cidade, synced_at, visto_em)
         select empresa, codigo, segundo_codigo, nome, razao_social, cgc, documento, tipo, suspenso, cancelado, cortesia, data_cadastro, endereco, bairro, cep, particao, cidade, now(), now()
         from json_to_recordset($1::json) as x(empresa smallint, codigo int, segundo_codigo text, nome text, razao_social text, cgc text, documento text, tipo smallint, suspenso boolean, cancelado boolean, cortesia boolean, data_cadastro date, endereco text, bairro text, cep text, particao text, cidade text)
         on conflict (empresa, codigo) do update set
           segundo_codigo = excluded.segundo_codigo, nome = excluded.nome, razao_social = excluded.razao_social,
           cgc = excluded.cgc, documento = excluded.documento, tipo = excluded.tipo, suspenso = excluded.suspenso,
           cancelado = excluded.cancelado, cortesia = excluded.cortesia, data_cadastro = excluded.data_cadastro,
           endereco = excluded.endereco, bairro = excluded.bairro, cep = excluded.cep, particao = excluded.particao, cidade = excluded.cidade,
           excluido_em = null, synced_at = now()`,
        [lote as never],
      );
    }
  });
  const excluidas = await marcarContasExcluidas(lin.map((c) => ({ empresa: c.empresa, codigo: c.codigo })));
  return { empresas: emp.length, contas: lin.length, ativas: lin.filter((c) => !c.cancelado).length, excluidas };
}

/**
 * Contas que não vieram na leitura completa do Moni = excluídas lá (ou trocadas de empresa).
 * Não apaga (o vínculo e o histórico ficam): só marca excluido_em, para sair das pendentes e gerar alerta.
 * Proteção: se a leitura veio muito menor que o que já temos, não marca nada (falha de leitura).
 */
async function marcarContasExcluidas(vistas: { empresa: number; codigo: number }[]) {
  const sql = sgoSql();
  const [r] = await sql`select count(*)::int n from public.moni_contas where excluido_em is null`;
  const temos = Number(r?.["n"] ?? 0);
  if (!vistas.length || vistas.length < temos * 0.8) return 0;
  const rows = await sql.unsafe(
    `update public.moni_contas m set excluido_em = now()
     where m.excluido_em is null and not exists (
       select 1 from json_to_recordset($1::json) as x(empresa smallint, codigo int) where x.empresa = m.empresa and x.codigo = m.codigo)
     returning m.codigo`,
    [sql.json(vistas as never) as never],
  );
  return rows.length;
}

/** Observação e dados adicionais da NF do contrato: só vêm na consulta individual (ConsultarContrato). */
function linhasOmie(v: unknown) {
  return String(v ?? "").split("|").map((l) => l.replace(/\s{3,}/g, "  ").trim()).filter(Boolean).join("\n") || null;
}
export async function lerObservacaoContrato(id: number) {
  const sql = sgoSql();
  const [c] = await sql`select id, omie_app_id, codigo_contrato, observacoes, dados_adic_nf, obs_lida_em from public.omie_contratos where id = ${id}`;
  if (!c) throw new Error("Contrato não encontrado.");
  const { listOmieApps, omieCall } = await import("@/server/omie/client");
  const app = listOmieApps().find((a) => a.id === c["omie_app_id"]);
  if (!app) throw new Error("Empresa Omie do contrato não está configurada.");
  const r = (await omieCall(app, "/servicos/contrato/", "ConsultarContrato", { contratoChave: { nCodCtr: Number(c["codigo_contrato"]) } })) as Record<string, unknown>;
  const cad = ((r["contratoCadastro"] ?? r) as Record<string, Record<string, unknown>>);
  const obs = linhasOmie(cad["observacoes"]?.["cObsContrato"]);
  const adic = linhasOmie(cad["infAdic"]?.["cDadosAdicNF"]);
  await sql`update public.omie_contratos set observacoes = ${obs}, dados_adic_nf = ${adic}, obs_lida_em = now() where id = ${id}`;
  return { observacao: obs, dadosAdic: adic, lidaEm: new Date().toISOString() };
}
/** Preenche a observação de todos os contratos (roda na atualização da meia-noite; uma consulta por contrato). */
export async function preencherObservacoesContratos() {
  const sql = sgoSql();
  const ids = await sql`select id from public.omie_contratos where excluido_em is null order by (situacao = '10') desc, obs_lida_em nulls first, id`;
  let ok = 0, falhas = 0;
  for (const r of ids) {
    try { await lerObservacaoContrato(Number(r["id"])); ok++; } catch { falhas++; }
  }
  return { ok, falhas };
}

export async function sincronizarContratosOmie(origem = "manual", comObservacoes = false) {
  const { syncAllOmieContratos } = await import("@/server/omie/contracts");
  try {
    const r = await syncAllOmieContratos();
    if (comObservacoes) {
      const t0 = Date.now();
      const o = await preencherObservacoesContratos();
      console.info(`[sgo] observações de contratos Omie: ${o.ok} lidas, ${o.falhas} falhas, ${Math.round((Date.now() - t0) / 1000)} s`);
      (r as Record<string, unknown>)["observacoes"] = o;
    }
    const falhas = r.perApp.filter((p) => p.error);
    await registrarAtualizacao("omie", falhas.length === 0, origem, r, falhas.map((f) => `${f.appName}: ${f.error}`).join("; ") || undefined);
    return r;
  } catch (e) {
    await registrarAtualizacao("omie", false, origem, null, e instanceof Error ? e.message : String(e)).catch(() => {});
    throw e;
  }
}

// ---------------------------------------------------------------- leitura
type Contrato = {
  id: number; app: string; numero: string | null; cliente: string | null; doc: string | null;
  situacao: string; situacaoLabel: string; valor: number | null; descricao: string | null; contas: number;
};
function contratoDe(r: Linha, contas = 0): Contrato {
  // Excluído na Omie: situação própria ("EX"), nunca conta como ativo.
  const s = r["excluido_em"] ? "EX" : String(r["situacao"] ?? "").padStart(2, "0");
  return {
    id: Number(r["omie_contrato_id"] ?? r["id"]), app: String(r["omie_app_name"] ?? ""), numero: (r["numero"] as string) || null,
    cliente: (r["cliente_nome"] as string) || null, doc: digitos(r["cnpj_cpf"]) || null,
    situacao: s, situacaoLabel: SIT_CONTRATO[s] ?? s, valor: r["valor_mensal"] == null ? null : Number(r["valor_mensal"]),
    descricao: (r["descricao_resumo"] as string) || null, contas,
  };
}

async function contagemContas(sql: ReturnType<typeof sgoSql>) {
  const rows = await sql`select omie_contrato_id id, count(*)::int n from sgo.moni_conta_vinculos where fim is null and omie_contrato_id is not null group by 1`;
  return new Map(rows.map((r) => [Number(r["id"]), Number(r["n"])]));
}

/** Lista completa (todas as empresas do Moni) com situação calculada. */
export async function listarContas() {
  const sql = sgoSql();
  const prop = empresasProprias();
  const [contas, empresas, vinc, donos, ativos, qtd, ult, todos] = await Promise.all([
    sql`select empresa, codigo, segundo_codigo, nome, razao_social, documento, tipo, suspenso, cancelado, cortesia, data_cadastro, endereco, bairro, excluido_em from public.moni_contas`,
    sql`select codigo, nome from sgo.moni_empresas order by codigo`,
    sql`select v.*, c.omie_app_name, c.numero, c.cliente_nome, c.cnpj_cpf, c.situacao, c.valor_mensal, c.descricao_resumo, c.excluido_em
        from sgo.moni_conta_vinculos v left join public.omie_contratos c on c.id = v.omie_contrato_id where v.fim is null`,
    sql`select d.empresa, d.conta, p.id, coalesce(nullif(p.fantasia,''), p.razao) nome, p.documento from sgo.moni_conta_dono d join sgo.parceiros p on p.id = d.parceiro_id`,
    sql`select id, omie_app_name, numero, cliente_nome, cnpj_cpf, situacao, valor_mensal, descricao_resumo from public.omie_contratos where situacao = '10' and excluido_em is null`,
    contagemContas(sql),
    sql`select max(synced_at) moni, (select max(synced_at) from public.omie_contratos) omie from public.moni_contas`,
    sql`select id, omie_app_name, numero, cliente_nome, cnpj_cpf, situacao, valor_mensal, descricao_resumo, vigencia_ini, vigencia_fim, observacoes, dados_adic_nf, obs_lida_em, excluido_em from public.omie_contratos`,
  ]);
  const docs = [...new Set(contas.map((c) => c["documento"] as string).filter(Boolean))];
  const parcs = docs.length
    ? await sql`select distinct on (documento) id, coalesce(nullif(fantasia,''), razao) nome, documento from sgo.parceiros where documento = any(${docs}) order by documento, id`
    : [];
  const parcPorDoc = new Map(parcs.map((p) => [String(p["documento"]), { id: Number(p["id"]), nome: String(p["nome"] ?? ""), doc: String(p["documento"]) }]));
  const donoPorConta = new Map(donos.map((d) => [`${d["empresa"]}:${d["conta"]}`, { id: Number(d["id"]), nome: String(d["nome"] ?? ""), doc: digitos(d["documento"]) || null }]));
  const vincPorConta = new Map(vinc.map((v) => [`${v["empresa"]}:${v["conta"]}`, v]));
  const ctrPorDoc = new Map<string, Contrato[]>();
  for (const r of ativos) {
    const c = contratoDe(r, qtd.get(Number(r["id"])) ?? 0);
    if (!c.doc) continue;
    ctrPorDoc.set(c.doc, [...(ctrPorDoc.get(c.doc) ?? []), c]);
  }
  const nomeEmp = new Map(empresas.map((e) => [Number(e["codigo"]), String(e["nome"])]));
  // Empresa terceira: o contrato mais usado pelas contas já vinculadas dela vira sugestão para as outras.
  const usoEmp = new Map<number, Map<number, { c: Contrato; n: number }>>();
  for (const v of vinc) {
    const e = Number(v["empresa"]);
    if (prop.has(e) || !v["omie_contrato_id"] || v["excluido_em"] || String(v["situacao"]).padStart(2, "0") !== "10") continue;
    const m = usoEmp.get(e) ?? new Map();
    const id = Number(v["omie_contrato_id"]);
    const x = m.get(id) ?? { c: contratoDe(v, qtd.get(id) ?? 0), n: 0 };
    x.n++; m.set(id, x); usoEmp.set(e, m);
  }
  const sugEmp = new Map([...usoEmp].map(([e, m]) => [e, [...m.values()].sort((x, y) => y.n - x.n).map((x) => ({ ...x.c, id: Number(x.c.id) }))]));
  const hoje = Date.now();

  const itens = contas.map((c) => {
    const k = `${c["empresa"]}:${c["codigo"]}`;
    const doc = (c["documento"] as string) || null;
    const donoExp = donoPorConta.get(k) ?? null;
    const donoAuto = !donoExp && doc ? parcPorDoc.get(doc) ?? null : null;
    const dono = donoExp ?? donoAuto;
    const v = vincPorConta.get(k);
    const contrato = v && v["omie_contrato_id"] ? contratoDe(v, qtd.get(Number(v["omie_contrato_id"])) ?? 0) : null;
    const sugestoes = !v ? [...new Map([...(doc ? ctrPorDoc.get(doc) ?? [] : []), ...(dono?.doc ? ctrPorDoc.get(dono.doc) ?? [] : []), ...(sugEmp.get(Number(c["empresa"])) ?? [])].map((x) => [x.id, x])).values()] : [];
    // Excluída no Moni (sumiu da leitura): tratada como cancelada, com marcação própria.
    const excluida = !!c["excluido_em"];
    const cancelada = !!c["cancelado"] || excluida;
    const alertas: string[] = [];
    let status: string;
    if (excluida) {
      status = "excluida";
      if (contrato && contrato.situacao === "10") alertas.push("Excluída no Moni, mas o contrato está ativo na Omie");
    } else if (cancelada) {
      status = "cancelada";
      if (contrato && contrato.situacao === "10") alertas.push("Cancelada no Moni, mas o contrato está ativo na Omie");
    } else if (contrato) {
      status = "vinculada";
      if (contrato.situacao === "EX") alertas.push("Contrato excluído na Omie");
      else if (contrato.situacao !== "10") alertas.push(`Contrato ${contrato.situacaoLabel.toLowerCase()} na Omie`);
    } else if (v && v["isencao"]) status = "isenta";
    else if (v) status = "sem"; // vínculo aberto sem contrato (contrato apagado na Omie)
    else status = sugestoes.length ? "sugerida" : "sem";
    const cad = c["data_cadastro"] ? new Date(c["data_cadastro"] as string).getTime() : 0;
    return {
      empresa: Number(c["empresa"]), empresaNome: nomeEmp.get(Number(c["empresa"])) ?? `Empresa ${c["empresa"]}`,
      propria: prop.has(Number(c["empresa"])),
      codigo: Number(c["codigo"]), conta: (c["segundo_codigo"] as string) || String(c["codigo"]),
      nome: c["nome"], razao: c["razao_social"] || null, doc, tipo: c["tipo"],
      suspensa: !!c["suspenso"], cancelada, excluida, cortesia: !!c["cortesia"],
      excluidaEm: excluida ? new Date(c["excluido_em"] as string).toISOString().slice(0, 10) : null,
      cadastro: c["data_cadastro"] ? new Date(c["data_cadastro"] as string).toISOString().slice(0, 10) : null,
      nova: !cancelada && cad > 0 && hoje - cad < 30 * 86400000,
      endereco: [c["endereco"], c["bairro"]].filter(Boolean).join(" · ") || null,
      dono: dono ? { ...dono, auto: !!donoAuto } : null,
      status, alertas,
      contrato, isencao: (v?.["isencao"] as string) || null, pagadorDiferente: !!v?.["pagador_diferente"],
      desde: v?.["inicio"] ? new Date(v["inicio"] as string).toISOString().slice(0, 10) : null,
      sugestoes: sugestoes.slice(0, 5),
    };
  });

  // Contas conectadas por OS (fechamento da OS de conectar): enquanto não tiverem contrato, ficam como "contrato pendente".
  const cxs = await sql`
    select o.id, o.num, o.dados::jsonb->'conexao' cx, o.dados::jsonb->'mensal' m, o.dados::jsonb->'mensalOrc' mo, o.dados::jsonb->'fech'->'mensalAjuste' aj,
      o.dados::jsonb->>'cliente' cli, o.dados::jsonb->>'cidade' cid, o.dados::jsonb->>'omieEmpresaMensal' emp,
      i.num inum, i.dados::jsonb->'comodato' com, i.dados::jsonb->'fech'->'comodatoAjuste' caj
    from sgo.ordens_servico o
    left join sgo.ordens_servico i on i.id = o.dados::jsonb->'irma'->>'id'
    where o.stage = 7 and o.dados::jsonb->'conexao'->>'conta' is not null`.catch(() => []);
  const EMPM: Record<string, string> = { angela: "Angela", ancora: "Âncora", belfer: "Belfer" };
  const porConta = new Map(itens.map((i) => [`${i.empresa}:${i.conta}`, i] as const));
  const semMoni: typeof itens = [];
  for (const r of cxs) {
    const cx = r["cx"] as { moniEmpresa: number; moniEmpresaNome?: string; conta: string; contaNome?: string | null; quando?: number };
    const m = r["m"] as { total?: number; prazo_meses?: number | null; inicio?: string } | null;
    // Conectado diferente do orçado (fechamento da OS) e o comodato da OS de instalação ligada, já recalculado se houve material a mais
    const mo = r["mo"] as { total?: number } | null, aj = r["aj"] as { motivo?: string; aprovadoPor?: string } | null;
    const com = r["com"] as { ativo?: boolean; mensalidade?: number; meses?: number } | null, caj = r["caj"] as { mensalidade?: number; mensalidadeOrc?: number; motivo?: string } | null;
    const os = {
      id: String(r["id"]), num: String(r["num"]), quando: cx.quando ? new Date(cx.quando).toISOString().slice(0, 10) : null,
      valor: m?.total ?? null, prazo: m?.prazo_meses ?? null, inicio: m?.inicio || null,
      empresaMensal: r["emp"] ? EMPM[String(r["emp"])] ?? String(r["emp"]) : null,
      valorOrcado: mo && mo.total != null && m?.total != null && Math.abs(Number(mo.total) - Number(m.total)) > 0.009 ? Number(mo.total) : null,
      ajuste: aj ? { motivo: aj.motivo || "", aprovadoPor: aj.aprovadoPor || "" } : null,
      comodato: com && com.ativo
        ? { os: String(r["inum"] ?? ""), valor: Number(caj?.mensalidade ?? com.mensalidade) || 0, orcado: caj ? Number(caj.mensalidadeOrc) || 0 : null, meses: com.meses ?? null, motivo: caj?.motivo || null }
        : null,
    };
    const conta = String(cx.conta).trim();
    const it = porConta.get(`${cx.moniEmpresa}:${conta}`) ?? porConta.get(`${cx.moniEmpresa}:${conta.padStart(4, "0")}`);
    if (it) {
      if (!it.contrato && !it.isencao && !it.cancelada) Object.assign(it, { osPendente: os });
      continue;
    }
    // ainda não chegou do Moni: entra na lista mesmo assim, para não se perder
    semMoni.push({
      empresa: Number(cx.moniEmpresa), empresaNome: cx.moniEmpresaNome || nomeEmp.get(Number(cx.moniEmpresa)) || `Empresa ${cx.moniEmpresa}`,
      propria: prop.has(Number(cx.moniEmpresa)), codigo: 0, conta, nome: cx.contaNome || String(r["cli"] ?? ""), razao: null, doc: null, tipo: null,
      suspensa: false, cancelada: false, excluida: false, excluidaEm: null, cortesia: false, cadastro: null, nova: true, endereco: (r["cid"] as string) || null, dono: null,
      status: "sem", alertas: ["Conta ainda não encontrada no Moni (confira o número ou aguarde a sincronização)"],
      contrato: null, isencao: null, pagadorDiferente: false, desde: null, sugestoes: [],
      ...{ osPendente: os, semMoni: true },
    } as (typeof itens)[number]);
  }
  itens.push(...semMoni);
  await aplicarResolucoes(sql, itens as unknown as ItemAlerta[]);

  // Contratos ativos sem nenhuma conta vinculada
  // Todos os contratos Omie com a quantidade de contas ligadas (abas "Contratos Moni" e "Demais contratos").
  const dataIso = (v: unknown) => (v ? new Date(v as string).toISOString().slice(0, 10) : null);
  const contratos = todos.map((r) => ({
    ...contratoDe(r, qtd.get(Number(r["id"])) ?? 0), inicio: dataIso(r["vigencia_ini"]), fim: dataIso(r["vigencia_fim"]),
    observacao: (r["observacoes"] as string) || null, dadosAdic: (r["dados_adic_nf"] as string) || null, obsLidaEm: r["obs_lida_em"] ?? null,
  }));
  return {
    empresas: empresas.map((e) => ({ codigo: Number(e["codigo"]), nome: String(e["nome"]), propria: prop.has(Number(e["codigo"])) })),
    itens, contratos,
    sincronizado: { moni: ult[0]?.["moni"] ?? null, omie: ult[0]?.["omie"] ?? null },
    agenda: await infoAtualizacoes(),
    contratosAtivos: ativos.length,
    motivosAlerta: MOTIVOS_ALERTA,
  };
}

export async function buscarContratos(q: string, todos: boolean) {
  const sql = sgoSql();
  const t = q.trim(), d = digitos(t);
  const qtd = await contagemContas(sql);
  const rows = await sql`
    select id, omie_app_name, numero, cliente_nome, cnpj_cpf, situacao, valor_mensal, descricao_resumo, excluido_em
    from public.omie_contratos
    where excluido_em is null and (${todos} or situacao = '10')
      and (${t} = '' or cliente_nome ilike ${"%" + t + "%"} or numero ilike ${"%" + t + "%"} or descricao_resumo ilike ${"%" + t + "%"}
           or (${d.length >= 4} and regexp_replace(coalesce(cnpj_cpf,''), '\\D', '', 'g') like ${"%" + d + "%"})
           or (${d.length > 0 && d.length < 4} and codigo_contrato::text = ${d}))
    order by (situacao = '10') desc, cliente_nome
    limit 40`;
  return rows.map((r) => contratoDe(r, qtd.get(Number(r["id"])) ?? 0));
}

export async function buscarClientes(q: string) {
  const sql = sgoSql();
  const t = q.trim(), d = digitos(t);
  if (t.length < 2) return [];
  const rows = await sql`
    select id, razao, fantasia, documento, cidade, uf from sgo.parceiros
    where coalesce(situacao,'Ativo') <> 'Excluído'
      and (busca ilike ${"%" + t.toLowerCase() + "%"} or (${d.length >= 4} and documento like ${"%" + d + "%"}))
    order by razao limit 20`;
  return rows.map((r) => ({ id: Number(r["id"]), nome: (r["fantasia"] as string) || (r["razao"] as string), razao: r["razao"], doc: r["documento"] || null, cidade: [r["cidade"], r["uf"]].filter(Boolean).join("/") || null }));
}

export async function historicoConta(empresa: number, conta: number) {
  const sql = sgoSql();
  const rows = await sql`
    select v.*, c.numero, c.cliente_nome, c.omie_app_name from sgo.moni_conta_vinculos v
    left join public.omie_contratos c on c.id = v.omie_contrato_id
    where v.empresa = ${empresa} and v.conta = ${conta} order by v.inicio desc, v.id desc`;
  return rows.map((r) => ({
    contrato: r["omie_contrato_id"] ? `${r["numero"] || "s/ nº"} · ${r["cliente_nome"] || ""} (${r["omie_app_name"] || ""})` : null,
    isencao: r["isencao"] || null, pagadorDiferente: !!r["pagador_diferente"], obs: r["obs"] || null,
    inicio: r["inicio"] ? new Date(r["inicio"] as string).toISOString().slice(0, 10) : null,
    fim: r["fim"] ? new Date(r["fim"] as string).toISOString().slice(0, 10) : null,
    por: r["criado_por"], encerradoPor: r["encerrado_por"] || null,
  }));
}

// ---------------------------------------------------------------- alertas resolvidos
/** Motivos para resolver um alerta (o texto livre vai na observação). */
export const MOTIVOS_ALERTA = [
  "Faturado antecipado (anual / 12 meses)",
  "Cancelamento em andamento (falta acertar na Omie ou no Moni)",
  "Cliente em negociação / acordo",
  "Contrato cobre outro serviço que continua ativo",
  "Corrigido no Moni ou na Omie (aguardando sincronizar)",
  "Outro",
];
type ItemAlerta = {
  empresa: number; codigo: number; status: string; alertas: string[];
  contrato: { id: number; situacao: string } | null;
  alertasResolvidos?: string[];
  resolucao?: Record<string, unknown> | null;
  alertaVoltou?: string | null;
};
/** A "assinatura" do alerta: se a situação mudar (contrato, situação do contrato, status da conta), o alerta volta. */
function assinaturaAlerta(i: ItemAlerta) {
  return [i.status, i.contrato?.id ?? "", i.contrato?.situacao ?? "", i.alertas.join(";")].join("|");
}
async function aplicarResolucoes(sql: ReturnType<typeof sgoSql>, itens: ItemAlerta[]) {
  let rows: Linha[] = [];
  try {
    rows = await sql`select * from sgo.moni_alerta_resolucao where ativo order by resolvido_em`;
  } catch {
    return; // tabela ainda não criada
  }
  if (!rows.length) return;
  const por = new Map(rows.map((r) => [`${r["empresa"]}:${r["conta"]}`, r]));
  const hoje = new Date().toISOString().slice(0, 10);
  for (const i of itens) {
    const r = i.codigo ? por.get(`${i.empresa}:${i.codigo}`) : undefined;
    if (!r) continue;
    const revisar = r["revisar_em"] ? new Date(r["revisar_em"] as string).toISOString().slice(0, 10) : null;
    const info = {
      id: Number(r["id"]), motivo: r["motivo"], obs: r["obs"] || null, por: r["resolvido_por"],
      em: new Date(r["resolvido_em"] as string).toISOString(), revisarEm: revisar, alertas: r["alertas"] || null,
    };
    if (!i.alertas.length) continue; // sem alerta hoje: a resolução fica guardada, sem efeito
    if (String(r["assinatura"]) !== assinaturaAlerta(i)) {
      i.alertaVoltou = "A situação mudou depois da resolução de " + info.em.slice(0, 10).split("-").reverse().join("/");
      i.resolucao = { ...info, vencida: true };
      continue;
    }
    if (revisar && revisar <= hoje) {
      i.alertaVoltou = "Data de revisão chegou (" + revisar.split("-").reverse().join("/") + ")";
      i.resolucao = { ...info, vencida: true };
      continue;
    }
    i.alertasResolvidos = i.alertas;
    i.alertas = [];
    i.resolucao = info;
  }
}

async function resolverAlertas(b: Linha, lista: Ref[], eu: Eu) {
  const sql = sgoSql();
  const motivo = String(b["motivo"] ?? "").trim();
  if (!MOTIVOS_ALERTA.includes(motivo)) return json({ erro: "Escolha o motivo." }, 400);
  const obs = String(b["obs"] ?? "").trim().slice(0, 1000) || null;
  if (motivo === "Outro" && !obs) return json({ erro: "Com o motivo \"Outro\", escreva a observação." }, 400);
  const revisar = /^\d{4}-\d{2}-\d{2}$/.test(String(b["revisarEm"] ?? "")) ? String(b["revisarEm"]) : null;
  if (revisar && revisar <= new Date().toISOString().slice(0, 10)) return json({ erro: "A data de revisão precisa ser no futuro." }, 400);
  const { itens } = await listarContas();
  const mapa = new Map((itens as unknown as ItemAlerta[]).map((i) => [`${i.empresa}:${i.codigo}`, i]));
  const alvo = lista.map((r) => mapa.get(`${r.empresa}:${r.conta}`)).filter((i): i is ItemAlerta => !!i && i.alertas.length > 0 && i.codigo > 0);
  if (!alvo.length) return json({ erro: "Nenhuma das contas escolhidas tem alerta em aberto." }, 400);
  await sql.begin(async (tx) => {
    for (const i of alvo) {
      await tx`update sgo.moni_alerta_resolucao set ativo = false where empresa = ${i.empresa} and conta = ${i.codigo} and ativo`;
      await tx`insert into sgo.moni_alerta_resolucao (empresa, conta, assinatura, alertas, motivo, obs, revisar_em, resolvido_por)
        values (${i.empresa}, ${i.codigo}, ${assinaturaAlerta(i)}, ${i.alertas.join(" · ")}, ${motivo}, ${obs}, ${revisar}, ${eu.login})`;
    }
  });
  await auditar(sql, eu, alvo.map((i) => `${i.empresa}:${i.codigo}`), "Alerta resolvido · " + motivo + (obs ? " · " + obs.slice(0, 120) : ""));
  return json({ ok: true, contas: alvo.length });
}

async function reabrirAlertas(lista: Ref[], eu: Eu) {
  const sql = sgoSql();
  let n = 0;
  for (const r of lista) {
    const res = await sql`update sgo.moni_alerta_resolucao set ativo = false, reaberto_por = ${eu.login}, reaberto_em = now()
      where empresa = ${r.empresa} and conta = ${r.conta} and ativo`;
    n += res.count;
  }
  await auditar(sql, eu, lista.map((r) => `${r.empresa}:${r.conta}`), "Alerta reaberto");
  return json({ ok: true, contas: n });
}

async function auditar(sql: ReturnType<typeof sgoSql>, eu: Eu, chaves: string[], acao: string) {
  try {
    for (const k of chaves) {
      await sql`insert into sgo.auditoria (quando, email, colecao, doc_id, num, acao) values (${Date.now()}, ${eu.login}, ${"moni-conta"}, ${k}, ${null}, ${acao.slice(0, 300)})`;
    }
  } catch {
    /* auditoria é complemento: não bloqueia */
  }
}

export async function historicoAlertas(empresa: number, conta: number) {
  const sql = sgoSql();
  const rows = await sql`select * from sgo.moni_alerta_resolucao where empresa = ${empresa} and conta = ${conta} order by resolvido_em desc limit 30`;
  return rows.map((r) => ({
    motivo: r["motivo"], obs: r["obs"] || null, alertas: r["alertas"] || null, por: r["resolvido_por"],
    em: new Date(r["resolvido_em"] as string).toISOString(), revisarEm: r["revisar_em"] ? new Date(r["revisar_em"] as string).toISOString().slice(0, 10) : null,
    ativo: !!r["ativo"], reabertoPor: r["reaberto_por"] || null, reabertoEm: r["reaberto_em"] ? new Date(r["reaberto_em"] as string).toISOString() : null,
  }));
}

// ---------------------------------------------------------------- ações
type Ref = { empresa: number; conta: number };
function refs(b: Linha): Ref[] {
  const l = Array.isArray(b["contas"]) ? (b["contas"] as Linha[]) : [{ empresa: b["empresa"], conta: b["conta"] }];
  return l.map((x) => ({ empresa: Number(x["empresa"]), conta: Number(x["conta"]) })).filter((x) => Number.isFinite(x.empresa) && Number.isFinite(x.conta));
}

export async function executarAcao(b: Linha, eu: Eu) {
  const sql = sgoSql();
  const acao = String(b["acao"] ?? "");
  const lista = refs(b);
  if (!lista.length) return json({ erro: "Nenhuma conta informada." }, 400);
  if (lista.length > 1000) return json({ erro: "No máximo 1.000 contas por vez." }, 400);

  if (acao === "resolver-alerta") return await resolverAlertas(b, lista, eu);
  if (acao === "reabrir-alerta") return await reabrirAlertas(lista, eu);

  if (acao === "dono") {
    const pid = b["parceiroId"] == null || b["parceiroId"] === "" ? null : Number(b["parceiroId"]);
    for (const r of lista) {
      if (pid == null) await sql`delete from sgo.moni_conta_dono where empresa = ${r.empresa} and conta = ${r.conta}`;
      else await sql`insert into sgo.moni_conta_dono (empresa, conta, parceiro_id, por) values (${r.empresa}, ${r.conta}, ${pid}, ${eu.login})
        on conflict (empresa, conta) do update set parceiro_id = excluded.parceiro_id, por = excluded.por, em = now()`;
    }
    return json({ ok: true, contas: lista.length });
  }

  if (acao === "desvincular") {
    const n = await fecharAbertos(sql, lista, eu.login);
    return json({ ok: true, contas: n });
  }

  if (acao === "isentar") {
    const motivo = String(b["motivo"] ?? "").trim();
    if (motivo.length < 3) return json({ erro: "Informe o motivo da isenção." }, 400);
    await sql.begin(async (tx) => {
      await fecharAbertos(tx as never, lista, eu.login);
      for (const r of lista) {
        await tx`insert into sgo.moni_conta_vinculos (empresa, conta, isencao, obs, criado_por) values (${r.empresa}, ${r.conta}, ${motivo.slice(0, 200)}, ${String(b["obs"] ?? "").slice(0, 500) || null}, ${eu.login})`;
      }
    });
    return json({ ok: true, contas: lista.length });
  }

  if (acao === "vincular") {
    const cid = Number(b["contratoId"]);
    const [ctr] = await sql`select id, cnpj_cpf, cliente_nome, numero, situacao from public.omie_contratos where id = ${cid}`;
    if (!ctr) return json({ erro: "Contrato não encontrado. Atualize os contratos da Omie." }, 404);
    const ctrDoc = digitos(ctr["cnpj_cpf"]) || null;
    const prop = empresasProprias();
    // Pagador diferente: só nas empresas próprias (em empresa terceira o contrato é da própria empresa terceira).
    const infos = await sql`
      select m.empresa, m.codigo, m.nome, m.documento, p.documento dono_doc, d.parceiro_id
      from public.moni_contas m
      left join sgo.moni_conta_dono d on d.empresa = m.empresa and d.conta = m.codigo
      left join sgo.parceiros p on p.id = d.parceiro_id
      where (m.empresa, m.codigo) in (select * from unnest(${lista.map((r) => r.empresa)}::smallint[], ${lista.map((r) => r.conta)}::int[]))`;
    const diferentes = infos.filter((i) => {
      if (!prop.has(Number(i["empresa"])) || !ctrDoc) return false;
      const ds = [i["documento"], digitos(i["dono_doc"])].filter(Boolean);
      return ds.length > 0 && !ds.includes(ctrDoc);
    });
    if (diferentes.length && !b["confirmar"]) {
      return json({
        confirmar: true,
        msg: `O contrato ${ctr["numero"] || ""} está no nome de ${ctr["cliente_nome"] || "outra pessoa"}, diferente do dono de ${diferentes.length === 1 ? "1 conta" : diferentes.length + " contas"}: ${diferentes.slice(0, 5).map((i) => i["nome"]).join(", ")}${diferentes.length > 5 ? "…" : ""}. Confirmar o pagador diferente?`,
      }, 409);
    }
    const difSet = new Set(diferentes.map((i) => `${i["empresa"]}:${i["codigo"]}`));
    const [parcCtr] = ctrDoc ? await sql`select id from sgo.parceiros where documento = ${ctrDoc} order by id limit 1` : [];
    let novos = 0;
    await sql.begin(async (tx) => {
      for (const r of lista) {
        const [ab] = await tx`select id, omie_contrato_id from sgo.moni_conta_vinculos where empresa = ${r.empresa} and conta = ${r.conta} and fim is null`;
        if (ab && Number(ab["omie_contrato_id"]) === cid) continue;
        if (ab) await tx`update sgo.moni_conta_vinculos set fim = current_date, encerrado_por = ${eu.login}, encerrado_em = now() where id = ${ab["id"]}`;
        await tx`insert into sgo.moni_conta_vinculos (empresa, conta, omie_contrato_id, pagador_diferente, obs, criado_por)
          values (${r.empresa}, ${r.conta}, ${cid}, ${difSet.has(`${r.empresa}:${r.conta}`)}, ${String(b["obs"] ?? "").slice(0, 500) || null}, ${eu.login})`;
        novos++;
        // Conta da Âncora sem dono e sem CPF/CNPJ: o dono passa a ser quem paga o contrato.
        const info = infos.find((i) => Number(i["empresa"]) === r.empresa && Number(i["codigo"]) === r.conta);
        if (prop.has(r.empresa) && parcCtr && info && !info["parceiro_id"] && !info["documento"]) {
          await tx`insert into sgo.moni_conta_dono (empresa, conta, parceiro_id, por) values (${r.empresa}, ${r.conta}, ${parcCtr["id"]}, ${eu.login}) on conflict do nothing`;
        }
      }
    });
    return json({ ok: true, contas: novos });
  }

  return json({ erro: "Ação desconhecida." }, 400);
}

async function fecharAbertos(sql: ReturnType<typeof sgoSql>, lista: Ref[], login: string) {
  let n = 0;
  for (const r of lista) {
    const res = await sql`update sgo.moni_conta_vinculos set fim = current_date, encerrado_por = ${login}, encerrado_em = now()
      where empresa = ${r.empresa} and conta = ${r.conta} and fim is null`;
    n += res.count;
  }
  return n;
}

// ---------------------------------------------------------------- rotas HTTP
export async function atenderMoniContas(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/moni-contas")) return null;
  const { usuarioSgo, ehAdminSgo } = await import("./sessao");
  const eu = (await usuarioSgo(request)) as Eu | null;
  if (!eu) return json({ erro: "Faça login para continuar." }, 401);
  if (!ehAdminSgo(eu as never) && !eu.permissoes.includes("fat-contratos") && !eu.permissoes.includes("fat-todos")) return json({ erro: "Sem permissão para Faturamento / Contratos." }, 403);
  const rota = url.pathname.slice("/api/moni-contas".length) || "/";
  try {
    if (request.method === "GET") {
      if (rota === "/") return json({ ...(await listarContas()), verValores: ehAdminSgo(eu as never) || !!(eu as { ver_val_ctr?: boolean }).ver_val_ctr });
      if (rota === "/contratos") return json({ itens: await buscarContratos(url.searchParams.get("q") ?? "", url.searchParams.get("todos") === "1") });
      if (rota === "/clientes") return json({ itens: await buscarClientes(url.searchParams.get("q") ?? "") });
      if (rota === "/contrato-obs") return json(await lerObservacaoContrato(Number(url.searchParams.get("id"))));
      if (rota === "/historico") return json({ itens: await historicoConta(Number(url.searchParams.get("empresa")), Number(url.searchParams.get("conta"))) });
      if (rota === "/alertas-historico") return json({ itens: await historicoAlertas(Number(url.searchParams.get("empresa")), Number(url.searchParams.get("conta"))), motivos: MOTIVOS_ALERTA });
      return json({ erro: "Não encontrado." }, 404);
    }
    if (request.method === "POST") {
      if (request.headers.get("x-sgo") !== "1") return json({ erro: "Requisição recusada." }, 403);
      let b: Linha = {};
      try { b = (await request.json()) as Linha; } catch { b = {}; }
      if (rota === "/sincronizar") {
        const o = String(b["o"] ?? "moni");
        return json(o === "omie" ? await sincronizarContratosOmie() : await sincronizarMoni());
      }
      if (rota === "/acao") return await executarAcao(b, eu);
      return json({ erro: "Não encontrado." }, 404);
    }
    return json({ erro: "Método não permitido." }, 405);
  } catch (e) {
    console.error("[sgo] moni-contas", e);
    return json({ erro: e instanceof Error ? e.message : "Falha nas contas monitoradas." }, 500);
  }
}
