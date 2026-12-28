/**
 * Situação na Omie das OS enviadas (pedido de venda + OS de serviço).
 *
 * Para cada OS com faturamento "enviado":
 *  - confere se o pedido / a OS de serviço ainda existem na Omie (ConsultarPedido / ConsultarOS);
 *  - busca os títulos a receber gerados por eles (ListarMovimentos filtrado por nCodOS = código do pedido/OS);
 *  - grava em sgo.os_omie_receb a situação (paga, vencida, a vencer, aguardando faturar, não encontrado...)
 *    e os valores (faturado, pago, juros, multa, desconto, líquido da Omie, em aberto).
 *
 * Atualiza sozinho uma vez por dia (agenda em sgo.moni_agenda, chave 'os-receber') e pelo botão "Atualizar agora".
 */
import "@tanstack/react-start/server-only";

import { listOmieApps, omieCall, omiePaginate, type OmieAppConfig } from "@/server/omie/client";

import { sgoSql } from "./d1";

type Row = Record<string, unknown>;

export type Titulo = {
  codigo: number;
  parcela: string;
  vencimento: string; // AAAA-MM-DD
  pagamento: string; // AAAA-MM-DD ou ""
  status: string; // RECEBIDO, A VENCER, ATRASADO, VENCE HOJE, CANCELADO...
  tipo: string; // BOL, PIX, CRT...
  boleto: boolean;
  valor: number;
  pago: number;
  juros: number;
  multa: number;
  desconto: number;
  liquido: number;
  aberto: number;
};

export type Parte = {
  tipo: "pedido" | "os";
  codigo: number;
  numero: string;
  existe: boolean | null; // null = não deu para conferir agora
  etapa: string;
  faturado: boolean;
  cancelado: boolean;
  titulos: Titulo[];
  erro?: string;
};

export type Situacao =
  | "nao_encontrado"
  | "cancelado"
  | "vencida"
  | "paga"
  | "parcial"
  | "a_vencer"
  | "aguardando"
  | "erro";

export type Resumo = {
  situacao: Situacao;
  texto: string;
  detalhe: string;
  partes: Parte[];
  valor: number; // soma dos títulos não cancelados
  pago: number;
  juros: number;
  multa: number;
  desconto: number;
  liquido: number;
  aberto: number;
  vencido: number;
  proxVenc: string;
  ultPag: string;
  atualizadoEm: number;
};

const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;
const txt = (v: unknown, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function iso(br: unknown) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(br ?? "").trim());
  return m && m[3] !== "0000" ? `${m[3]}-${m[2]}-${m[1]}` : "";
}
function hojeSP() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}
function naoExiste(msg: string) {
  return /n[aã]o cadastrad|n[aã]o encontrad|n[aã]o existe|inexistente/i.test(msg);
}

/** A Omie recusa 2 chamadas iguais ao mesmo tempo ("já existe uma requisição desse método sendo executada"): espera e tenta de novo. */
async function chamar<T>(run: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (i < 3 && /sendo executada|tente novamente em alguns instantes|consumo redundante|redundant/i.test(msg)) {
        const seg = Number(/aguarde\s+(\d+)\s*segundo/i.exec(msg)?.[1]) || 4 * (i + 1);
        await new Promise((ok) => setTimeout(ok, Math.min(90, seg + 2) * 1000));
        continue;
      }
      throw e;
    }
  }
}

function appDaEmpresa(empresa: string): OmieAppConfig | null {
  const apps = listOmieApps();
  const alvo = empresa.toLowerCase() === "angela" ? "angela" : "belfer";
  return apps.find((a) => a.name.toLowerCase().includes(alvo) || a.id.toLowerCase().includes(alvo)) ?? null;
}

async function titulosDe(app: OmieAppConfig, codigo: number, campo: "nCodOS" | "nCodCtr" = "nCodOS"): Promise<Titulo[]> {
  const movs = await chamar(() => omiePaginate<{ nPagina?: number; nTotPaginas?: number; movimentos?: Row[] }>(
    app,
    "/financas/mf/",
    "ListarMovimentos",
    (page) => ({ nPagina: page, nRegPorPagina: 200, cNatureza: "R", [campo]: codigo }),
    (resp) => ({ page: resp.nPagina ?? 1, totalPages: resp.nTotPaginas ?? 1, items: resp.movimentos ?? [] }),
  ));
  const out: Titulo[] = [];
  const vistos = new Set<number>();
  for (const m of movs as Row[]) {
    const d = ((m["detalhes"] as Row) ?? {}) as Row;
    const rs = ((m["resumo"] as Row) ?? {}) as Row;
    if (Number(d[campo]) !== codigo) continue;
    if (String(d["cGrupo"] ?? "CONTA_A_RECEBER") !== "CONTA_A_RECEBER") continue;
    if (String(d["cOrigem"] ?? "").toUpperCase() === "BAXR") continue;
    const cod = Number(d["nCodTitulo"]) || 0;
    if (cod && vistos.has(cod)) continue;
    if (cod) vistos.add(cod);
    const status = txt(d["cStatus"], 30).toUpperCase() || "A VENCER";
    const valor = r2(d["nValorTitulo"]);
    const liquidado = String(rs["cLiquidado"] ?? "").toUpperCase() === "S";
    const pago = r2(rs["nValPago"] ?? (status === "RECEBIDO" || liquidado ? valor : 0));
    out.push({
      codigo: cod,
      parcela: txt(d["cNumParcela"], 20),
      vencimento: iso(d["dDtVenc"]),
      pagamento: iso(d["dDtPagamento"]),
      status,
      tipo: txt(d["cTipo"], 10).toUpperCase(),
      boleto: !!txt(d["cNumBoleto"]) || txt(d["cTipo"]).toUpperCase() === "BOL",
      valor,
      pago,
      juros: r2(rs["nJuros"]),
      multa: r2(rs["nMulta"]),
      desconto: r2(rs["nDesconto"]),
      liquido: r2(rs["nValLiquido"] ?? pago),
      aberto: r2(rs["nValAberto"] ?? (pago ? 0 : valor)),
    });
  }
  out.sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.parcela.localeCompare(b.parcela));
  return out;
}

async function consultarParte(app: OmieAppConfig, tipo: "pedido" | "os", codigo: number, numero: string): Promise<Parte> {
  const parte: Parte = { tipo, codigo, numero, existe: null, etapa: "", faturado: false, cancelado: false, titulos: [] };
  try {
    if (tipo === "pedido") {
      const r = await chamar(() => omieCall<Row>(app, "/produtos/pedido/", "ConsultarPedido", { codigo_pedido: codigo }));
      const pv = ((r["pedido_venda_produto"] as Row) ?? r) as Row;
      const cab = ((pv["cabecalho"] as Row) ?? {}) as Row;
      const info = ((pv["infoCadastro"] as Row) ?? {}) as Row;
      parte.existe = true;
      parte.etapa = txt(cab["etapa"], 10);
      parte.faturado = String(info["faturado"] ?? "").toUpperCase() === "S" || parte.etapa === "60";
      parte.cancelado = String(info["cancelado"] ?? "").toUpperCase() === "S";
      if (!parte.numero) parte.numero = txt(cab["numero_pedido"], 20);
    } else {
      const r = await chamar(() => omieCall<Row>(app, "/servicos/os/", "ConsultarOS", { nCodOS: codigo }));
      const cab = ((r["Cabecalho"] as Row) ?? {}) as Row;
      const info = ((r["InfoCadastro"] as Row) ?? {}) as Row;
      parte.existe = true;
      parte.etapa = txt(cab["cEtapa"], 10);
      parte.faturado = String(info["cFaturada"] ?? "").toUpperCase() === "S" || parte.etapa === "60";
      parte.cancelado = String(info["cCancelada"] ?? "").toUpperCase() === "S";
      if (!parte.numero) parte.numero = txt(cab["cNumOS"], 20);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (naoExiste(msg)) parte.existe = false;
    else parte.erro = msg.slice(0, 200) || "Falha ao consultar a Omie.";
  }
  try {
    parte.titulos = await titulosDe(app, codigo);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    // sem movimento a Omie às vezes responde "não existem registros": isso é lista vazia, não erro
    if (!/n[aã]o exist|nenhum registro|sem registro/i.test(msg)) parte.erro = parte.erro || msg.slice(0, 200) || "Falha ao buscar os títulos.";
  }
  return parte;
}

function resumir(partes: Parte[], agora: number): Resumo {
  const hoje = hojeSP();
  const todos = partes.flatMap((p) => p.titulos);
  const validos = todos.filter((t) => !t.status.includes("CANCEL"));
  const soma = (f: (t: Titulo) => number) => r2(validos.reduce((s, t) => s + f(t), 0));
  const abertos = validos.filter((t) => t.status !== "RECEBIDO" && t.aberto > 0.004);
  const vencidos = abertos.filter((t) => t.status === "ATRASADO" || (t.vencimento && t.vencimento < hoje));
  const recebidos = validos.filter((t) => t.status === "RECEBIDO" || t.pago > 0.004);
  const proxVenc = abertos.map((t) => t.vencimento).filter(Boolean).sort()[0] || "";
  const ultPag = recebidos.map((t) => t.pagamento).filter(Boolean).sort().pop() || "";
  const nome = (p: Parte) => (p.tipo === "pedido" ? "pedido " : "OS de serviço ") + (p.numero || p.codigo);

  let situacao: Situacao;
  let texto: string;
  let detalhe = "";
  const sumiu = partes.filter((p) => p.existe === false);
  const canc = partes.filter((p) => p.existe && p.cancelado);
  const erros = partes.filter((p) => p.erro && p.existe !== false);
  if (sumiu.length) {
    situacao = "nao_encontrado";
    texto = "Não encontrado na Omie";
    detalhe = sumiu.map(nome).join(" e ") + (sumiu.length > 1 ? " não existem mais" : " não existe mais") + " na Omie (excluído?)";
  } else if (canc.length && !validos.length) {
    situacao = "cancelado";
    texto = "Cancelado na Omie";
    detalhe = canc.map(nome).join(" e ") + " cancelado na Omie";
  } else if (vencidos.length) {
    situacao = "vencida";
    texto = "Vencida";
    detalhe = vencidos.length + (vencidos.length === 1 ? " parcela vencida" : " parcelas vencidas") + " · " + r2(vencidos.reduce((s, t) => s + t.aberto, 0)).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  } else if (validos.length && !abertos.length) {
    situacao = "paga";
    texto = "Paga";
    detalhe = ultPag ? "último pagamento em " + ultPag.split("-").reverse().join("/") : "";
  } else if (recebidos.length && abertos.length) {
    situacao = "parcial";
    texto = "Paga em parte";
    detalhe = recebidos.length + " de " + validos.length + " parcelas pagas" + (proxVenc ? " · próximo venc. " + proxVenc.split("-").reverse().join("/") : "");
  } else if (abertos.length) {
    situacao = "a_vencer";
    const comBoleto = abertos.some((t) => t.boleto);
    texto = comBoleto ? "Boleto gerado · a vencer" : "Faturada · a vencer";
    detalhe = (abertos.length > 1 ? abertos.length + " parcelas" : "1 parcela") + (proxVenc ? " · venc. " + proxVenc.split("-").reverse().join("/") : "");
  } else if (erros.length && partes.every((p) => p.existe !== true)) {
    situacao = "erro";
    texto = "Não deu para conferir";
    detalhe = erros[0]!.erro || "";
  } else {
    situacao = "aguardando";
    texto = "Aguardando faturar na Omie";
    detalhe = partes
      .map((p) => nome(p) + (p.faturado ? " faturado, sem título ainda" : p.etapa ? " na etapa " + p.etapa : ""))
      .join(" · ");
  }
  return {
    situacao,
    texto,
    detalhe,
    partes,
    valor: soma((t) => t.valor),
    pago: soma((t) => t.pago),
    juros: soma((t) => t.juros),
    multa: soma((t) => t.multa),
    desconto: soma((t) => t.desconto),
    liquido: soma((t) => (t.pago > 0 ? t.liquido : 0)),
    aberto: soma((t) => (t.status === "RECEBIDO" ? 0 : t.aberto)),
    vencido: r2(vencidos.reduce((s, t) => s + t.aberto, 0)),
    proxVenc,
    ultPag,
    atualizadoEm: agora,
  };
}

/* ---------------- banco ---------------- */

let tabelaOk = false;
async function garantirTabela() {
  if (tabelaOk) return;
  const sql = sgoSql();
  await sql`
    create table if not exists sgo.os_omie_receb (
      os_id text primary key,
      dados jsonb not null,
      atualizado_em bigint not null
    )`;
  tabelaOk = true;
}

type OsEnviada = {
  id: string;
  num: string;
  cliente: string;
  cidade: string;
  tipo: string;
  empresa: string;
  enviadoEm: number;
  enviadoTxt: string;
  enviadoPor: string;
  totalEnviado: number;
  pedidoCodigo: number;
  pedidoNumero: string;
  osCodigo: number;
  osNumero: string;
};

async function osEnviadas(ids?: string[]): Promise<OsEnviada[]> {
  const sql = sgoSql();
  const rows = await sql<{ id: string; num: string; dados: string }[]>`
    select id, num, dados from sgo.ordens_servico
    where stage = 7 and dados::jsonb -> 'faturamento' ->> 'status' = 'enviado'`;
  const out: OsEnviada[] = [];
  for (const r of rows) {
    if (ids && !ids.includes(r.id)) continue;
    let d: Row;
    try {
      d = JSON.parse(r.dados) as Row;
    } catch {
      continue;
    }
    const fat = (d["faturamento"] ?? {}) as Row;
    const om = (fat["omie"] ?? {}) as Row;
    const com = (d["comodato"] ?? null) as Row | null;
    out.push({
      id: r.id,
      num: r.num,
      cliente: txt(d["cliente"], 160),
      cidade: txt(d["cidade"], 80),
      tipo: txt(d["tipo"], 20) || "pedido",
      empresa: (com && com["ativo"]) || String(d["omieEmpresa"] || "").toLowerCase() === "angela" ? "Angela" : "Belfer",
      enviadoEm: Number(fat["quando"]) || 0,
      enviadoTxt: txt(fat["quandoTxt"], 20),
      enviadoPor: txt(fat["por"], 80),
      totalEnviado: r2(fat["total"]),
      pedidoCodigo: Number(om["pedidoCodigo"]) || 0,
      pedidoNumero: txt(om["pedidoNumero"], 20),
      osCodigo: Number(om["osCodigo"]) || 0,
      osNumero: txt(om["osNumero"], 20),
    });
  }
  return out;
}

async function atualizarUma(o: OsEnviada): Promise<Resumo> {
  const agora = Date.now();
  const app = appDaEmpresa(o.empresa);
  let res: Resumo;
  if (!app) {
    res = resumir([], agora);
    res.situacao = "erro";
    res.texto = "Não deu para conferir";
    res.detalhe = "Empresa " + o.empresa + " não configurada na Omie.";
  } else {
    const partes: Parte[] = [];
    if (o.pedidoCodigo) partes.push(await consultarParte(app, "pedido", o.pedidoCodigo, o.pedidoNumero));
    if (o.osCodigo) partes.push(await consultarParte(app, "os", o.osCodigo, o.osNumero));
    res = resumir(partes, agora);
    if (!partes.length) {
      res.situacao = "erro";
      res.texto = "Sem número da Omie";
      res.detalhe = "A OS foi marcada como enviada, mas não guardou o código do pedido nem da OS de serviço.";
    }
  }
  const sql = sgoSql();
  await sql`
    insert into sgo.os_omie_receb (os_id, dados, atualizado_em)
    values (${o.id}, ${sql.json(res as never)}, ${agora})
    on conflict (os_id) do update set dados = excluded.dados, atualizado_em = excluded.atualizado_em`;
  return res;
}

/* ---------------- contratos de manutenção preventiva ----------------
 * Na preventiva nada vai do SGO para a Omie: o contrato só é VINCULADO (sgo.preventivas.omie_contrato_id → public.omie_contratos)
 * e aqui o SGO CONSULTA as mensalidades que a Omie gerou para ele (ListarMovimentos filtrado por nCodCtr).
 * Grava todas as mensalidades em sgo.prev_omie_receb; a tela escolhe o mês (pelo vencimento). */

export type MesPrev = {
  mes: string; // AAAA-MM do vencimento
  situacao: Situacao | "sem_titulo";
  texto: string;
  valor: number;
  pago: number;
  liquido: number;
  aberto: number;
  vencimento: string;
  pagamento: string;
  boleto: boolean;
};
export type ResumoPrev = {
  contratoNumero: string;
  empresa: string;
  contratoSituacao: string; // situação do contrato na Omie (sincronizada)
  encontrado: boolean;
  titulos: Titulo[];
  atrasadas: number;
  atrasadoValor: number;
  erro: string;
  atualizadoEm: number;
};

let tabelaPrevOk = false;
async function garantirTabelaPrev() {
  if (tabelaPrevOk) return;
  const sql = sgoSql();
  await sql`
    create table if not exists sgo.prev_omie_receb (
      preventiva_id integer primary key,
      dados jsonb not null,
      atualizado_em bigint not null
    )`;
  tabelaPrevOk = true;
}

/** Situação de um mês do contrato, a partir das mensalidades com vencimento naquele mês. */
export function mesDoContrato(r: ResumoPrev | null | undefined, mes: string): MesPrev {
  const hoje = hojeSP();
  const ts = (r?.titulos || []).filter((t) => t.vencimento.slice(0, 7) === mes);
  const val = ts.filter((t) => !t.status.includes("CANCEL"));
  const soma = (f: (t: Titulo) => number) => r2(val.reduce((x, t) => x + f(t), 0));
  const abertos = val.filter((t) => t.status !== "RECEBIDO" && t.aberto > 0.004);
  const venc = abertos.filter((t) => t.status === "ATRASADO" || (t.vencimento && t.vencimento < hoje));
  const pagos = val.filter((t) => t.status === "RECEBIDO" || t.pago > 0.004);
  let situacao: MesPrev["situacao"];
  let texto: string;
  if (!ts.length) {
    situacao = "sem_titulo";
    texto = "Ainda não faturado na Omie";
  } else if (!val.length) {
    situacao = "cancelado";
    texto = "Cobrança cancelada na Omie";
  } else if (venc.length) {
    situacao = "vencida";
    texto = "Vencida";
  } else if (!abertos.length) {
    situacao = "paga";
    texto = "Paga";
  } else if (pagos.length) {
    situacao = "parcial";
    texto = "Paga em parte";
  } else {
    situacao = "a_vencer";
    texto = abertos.some((t) => t.boleto) ? "Boleto gerado · a vencer" : "Faturada · a vencer";
  }
  return {
    mes,
    situacao,
    texto,
    valor: soma((t) => t.valor),
    pago: soma((t) => t.pago),
    liquido: soma((t) => (t.pago > 0 ? t.liquido : 0)),
    aberto: soma((t) => (t.status === "RECEBIDO" ? 0 : t.aberto)),
    vencimento: val.map((t) => t.vencimento).sort()[0] || "",
    pagamento: pagos.map((t) => t.pagamento).filter(Boolean).sort().pop() || "",
    boleto: val.some((t) => t.boleto),
  };
}

type PrevOmie = { id: number; codigo: number; numero: string; appId: string; appNome: string; situacao: string; existe: boolean };

async function contratosPrev(ids?: number[]): Promise<PrevOmie[]> {
  const sql = sgoSql();
  const [ok] = await sql`select to_regclass('public.omie_contratos') is not null as ok`;
  if (!ok || !ok["ok"]) return [];
  const rows = await sql<{ id: number; codigo: string | null; numero: string | null; app_id: string | null; app_nome: string | null; situacao: string | null; cid: number | null }[]>`
    select p.id, c.codigo_contrato::text codigo, c.numero, c.omie_app_id app_id, c.omie_app_name app_nome, c.situacao, c.id cid
    from sgo.preventivas p left join public.omie_contratos c on c.id = p.omie_contrato_id
    where p.omie_contrato_id is not null`;
  return rows
    .filter((r) => !ids || ids.includes(Number(r.id)))
    .map((r) => ({
      id: Number(r.id),
      codigo: Number(r.codigo) || 0,
      numero: txt(r.numero, 30),
      appId: txt(r.app_id, 40),
      appNome: txt(r.app_nome, 40),
      situacao: txt(r.situacao, 10),
      existe: r.cid != null,
    }));
}

const SIT_CONTRATO: Record<string, string> = { "10": "Ativo", "20": "Suspenso", "30": "Cancelado", "40": "Encerrado", "50": "Encerrado" };

async function atualizarUmContrato(c: PrevOmie) {
  const agora = Date.now();
  const res: ResumoPrev = {
    contratoNumero: c.numero,
    empresa: c.appNome,
    contratoSituacao: SIT_CONTRATO[c.situacao] || c.situacao,
    encontrado: c.existe && !!c.codigo,
    titulos: [],
    atrasadas: 0,
    atrasadoValor: 0,
    erro: "",
    atualizadoEm: agora,
  };
  if (res.encontrado) {
    const apps = listOmieApps();
    const app = apps.find((a) => a.id === c.appId) || apps.find((a) => a.name.toLowerCase() === c.appNome.toLowerCase()) || null;
    if (!app) res.erro = "Empresa " + (c.appNome || c.appId) + " não configurada na Omie.";
    else {
      try {
        res.titulos = await titulosDe(app, c.codigo, "nCodCtr");
      } catch (e) {
        const msg = e instanceof Error ? e.message : "";
        if (!/n[aã]o exist|nenhum registro|sem registro/i.test(msg)) res.erro = msg.slice(0, 200) || "Falha ao buscar as mensalidades.";
      }
    }
  }
  const hoje = hojeSP();
  const atr = res.titulos.filter((t) => !t.status.includes("CANCEL") && t.status !== "RECEBIDO" && t.aberto > 0.004 && (t.status === "ATRASADO" || (t.vencimento && t.vencimento < hoje)));
  res.atrasadas = atr.length;
  res.atrasadoValor = r2(atr.reduce((x, t) => x + t.aberto, 0));
  const sql = sgoSql();
  await sql`
    insert into sgo.prev_omie_receb (preventiva_id, dados, atualizado_em)
    values (${c.id}, ${sql.json(res as never)}, ${agora})
    on conflict (preventiva_id) do update set dados = excluded.dados, atualizado_em = excluded.atualizado_em`;
}

export async function atualizarContratosPrev(ids?: number[]) {
  const st = estado();
  if (st.rodandoPrev) return;
  st.rodandoPrev = true;
  try {
    await garantirTabelaPrev();
    for (const c of await contratosPrev(ids)) {
      try {
        await atualizarUmContrato(c);
      } catch (e) {
        console.warn("[sgo] situação Omie do contrato de preventiva", c.numero, e instanceof Error ? e.message : e);
      }
    }
  } finally {
    st.rodandoPrev = false;
  }
}

/** Para a tela de preventivas e o relatório financeiro: { [preventivaId]: resumo + o mês pedido }. */
export async function situacaoContratosPrev(mes: string) {
  await garantirTabelaPrev();
  const sql = sgoSql();
  const rows = await sql<{ preventiva_id: number; dados: ResumoPrev; atualizado_em: number }[]>`select preventiva_id, dados, atualizado_em from sgo.prev_omie_receb`;
  const itens: Record<string, { contratoNumero: string; empresa: string; contratoSituacao: string; encontrado: boolean; atrasadas: number; atrasadoValor: number; erro: string; atualizadoEm: number; mes: MesPrev }> = {};
  for (const r of rows) {
    const d = r.dados;
    itens[String(r.preventiva_id)] = {
      contratoNumero: d.contratoNumero,
      empresa: d.empresa,
      contratoSituacao: d.contratoSituacao,
      encontrado: d.encontrado,
      atrasadas: d.atrasadas,
      atrasadoValor: d.atrasadoValor,
      erro: d.erro,
      atualizadoEm: d.atualizadoEm,
      mes: mesDoContrato(d, mes),
    };
  }
  return { itens, ultima: rows.reduce((m, r) => Math.max(m, Number(r.atualizado_em) || 0), 0), rodando: estado().rodandoPrev };
}

/* ---------------- atualização (botão e agenda diária) ---------------- */

type Estado = { rodandoPrev?: boolean; rodando: boolean; feitas: number; total: number; inicio: number; fim: number; erro: string; timer: ReturnType<typeof setInterval> | null };
const CHAVE = "__sgo_os_receber__";
function estado(): Estado {
  const g = globalThis as Record<string, unknown>;
  if (!g[CHAVE]) g[CHAVE] = { rodando: false, feitas: 0, total: 0, inicio: 0, fim: 0, erro: "", timer: null } satisfies Estado;
  return g[CHAVE] as Estado;
}

export async function atualizarSituacoes(ids?: string[]) {
  const st = estado();
  if (st.rodando) return;
  st.rodando = true;
  st.erro = "";
  st.inicio = Date.now();
  st.feitas = 0;
  try {
    await garantirTabela();
    const lista = await osEnviadas(ids);
    st.total = lista.length;
    for (const o of lista) {
      try {
        await atualizarUma(o);
      } catch (e) {
        st.erro = e instanceof Error ? e.message : "falha";
        console.warn("[sgo] situação Omie da OS", o.num, st.erro);
      }
      st.feitas++;
    }
  } finally {
    st.rodando = false;
    st.fim = Date.now();
  }
}

/** Uma vez por dia (a partir das 7h de Brasília) atualiza a situação de todas as OS enviadas. */
async function verificarAgenda() {
  try {
    const hora = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date()));
    if (hora < 7) return;
    const { garantirInstalacao } = await import("./instalar");
    await garantirInstalacao();
    const sql = sgoSql();
    await sql`insert into sgo.moni_agenda (chave) values ('os-receber') on conflict do nothing`;
    const ok = await sql`
      update sgo.moni_agenda set reservado_em = now()
      where chave = 'os-receber'
        and (ultimo_em is null or (ultimo_em at time zone 'America/Sao_Paulo')::date < (now() at time zone 'America/Sao_Paulo')::date)
        and (reservado_em is null or reservado_em < now() - interval '30 minutes')
      returning chave`;
    if (!ok.length) return;
    await atualizarSituacoes();
    await atualizarContratosPrev();
    const st = estado();
    await sql`update sgo.moni_agenda set ultimo_em = now(), ultimo_ok = ${!st.erro}, ultimo_erro = ${st.erro || null}, origem = 'automático', resumo = ${sql.json({ os: st.total } as never)} where chave = 'os-receber'`;
  } catch (e) {
    console.warn("[sgo] situação Omie das OS (diária) falhou:", e instanceof Error ? e.message : e);
  }
}

export function iniciarAgendaReceberOs() {
  const st = estado();
  if (st.timer) return;
  st.timer = setInterval(() => void verificarAgenda(), 30 * 60_000);
  setTimeout(() => void verificarAgenda(), 60_000);
}

/* ---------------- API ---------------- */

function json(d: unknown, status = 200) {
  return Response.json(d, { status, headers: { "cache-control": "no-store" } });
}

/**
 * GET  /api/os/omie-situacao            → { itens: { [osId]: Resumo }, ... } (situação, para OS finalizadas)
 * GET  /api/os/omie-situacao?lista=1    → { lista: [...OS enviadas + resumo] } (relatório financeiro)
 * POST /api/os/omie-situacao/atualizar  → começa a atualizar agora (body opcional { ids: [] })
 */
export async function atenderOsReceber(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/os/omie-situacao")) return null;
  if (request.headers.get("x-sgo") !== "1") return json({ erro: "Requisição recusada." }, 403);
  const { usuarioSgo, ehAdminSgo } = await import("./sessao");
  const eu = await usuarioSgo(request);
  if (!eu) return json({ erro: "Faça login para continuar." }, 401);
  const admin = ehAdminSgo(eu);
  const verOs = admin || eu.permissoes.includes("at-os");
  // valores: cada aba do Relatório financeiro tem a sua permissão (Usuários › Relatório financeiro)
  const verFin = admin || eu.permissoes.includes("at-relfin-omie");
  const verFinPrev = admin || eu.permissoes.includes("at-relfin-prev");
  const verPrev = admin || eu.permissoes.includes("at-prev");

  // contratos de manutenção preventiva (só consulta na Omie)
  if (url.pathname.startsWith("/api/os/omie-situacao/preventivas")) {
    if (!verPrev && !verFinPrev) return json({ erro: "Sem permissão." }, 403);
    if (url.pathname === "/api/os/omie-situacao/preventivas/atualizar" && request.method === "POST") {
      if (!estado().rodandoPrev) void atualizarContratosPrev();
      return json({ ok: true, rodando: true });
    }
    if (request.method !== "GET") return json({ erro: "Método não permitido" }, 405);
    const mes = /^\d{4}-\d{2}$/.test(url.searchParams.get("mes") || "") ? String(url.searchParams.get("mes")) : hojeSP().slice(0, 7);
    const r = await situacaoContratosPrev(mes);
    // sem a permissão do relatório financeiro, a tela de preventivas recebe só a situação (sem valores)
    if (!verFinPrev) {
      for (const k of Object.keys(r.itens)) {
        const m = r.itens[k]!.mes;
        r.itens[k]!.mes = { ...m, valor: 0, pago: 0, liquido: 0, aberto: 0 };
        r.itens[k]!.atrasadoValor = 0;
      }
    }
    return json({ ...r, mes, valores: verFinPrev });
  }
  if (!verOs && !verFin) return json({ erro: "Sem permissão." }, 403);
  await garantirTabela();
  const st = estado();
  const status = { rodando: st.rodando, feitas: st.feitas, total: st.total, fim: st.fim, erro: st.erro };

  if (url.pathname === "/api/os/omie-situacao/atualizar" && request.method === "POST") {
    let ids: string[] | undefined;
    try {
      const b = (await request.json()) as { ids?: unknown };
      if (Array.isArray(b.ids)) ids = b.ids.map(String).slice(0, 500);
    } catch {
      ids = undefined;
    }
    if (!st.rodando) void atualizarSituacoes(ids);
    return json({ ok: true, ...status, rodando: true });
  }
  if (request.method !== "GET") return json({ erro: "Método não permitido" }, 405);

  const sql = sgoSql();
  const rows = await sql<{ os_id: string; dados: Resumo; atualizado_em: number }[]>`select os_id, dados, atualizado_em from sgo.os_omie_receb`;
  const mapa: Record<string, Resumo> = {};
  for (const r of rows) mapa[r.os_id] = r.dados;
  const ultima = rows.reduce((m, r) => Math.max(m, Number(r.atualizado_em) || 0), 0);

  if (url.searchParams.get("lista") === "1") {
    if (!verFin) return json({ erro: "Sem permissão para a aba \"OS enviadas para a Omie\" do Relatório financeiro." }, 403);
    const os = await osEnviadas();
    const lista = os.map((o) => ({ ...o, receb: mapa[o.id] ?? null }));
    lista.sort((a, b) => b.enviadoEm - a.enviadoEm);
    return json({ lista, ultima, ...status });
  }
  // para OS finalizadas: a situação; os valores vindos da Omie só para quem vê o Relatório financeiro (aba OS enviadas)
  type TituloTela = { parcela: string; vencimento: string; pagamento: string; status: string; boleto: boolean; valor?: number; pago?: number };
  const itens: Record<string, Pick<Resumo, "situacao" | "texto" | "detalhe" | "proxVenc" | "ultPag" | "atualizadoEm"> & { valor?: number; pago?: number; aberto?: number; partes: { tipo: string; numero: string; existe: boolean | null; titulos: TituloTela[] }[] }> = {};
  for (const [id, r] of Object.entries(mapa)) {
    itens[id] = {
      situacao: r.situacao,
      texto: r.texto,
      detalhe: r.detalhe,
      proxVenc: r.proxVenc,
      ultPag: r.ultPag,
      atualizadoEm: r.atualizadoEm,
      ...(verFin ? { valor: r.valor, pago: r.pago, aberto: r.aberto } : {}),
      partes: (r.partes || []).map((p) => ({
        tipo: p.tipo,
        numero: p.numero,
        existe: p.existe,
        titulos: p.titulos.map((t) => ({
          parcela: t.parcela,
          vencimento: t.vencimento,
          pagamento: t.pagamento,
          status: t.status,
          boleto: t.boleto,
          ...(verFin ? { valor: t.valor, pago: t.pago } : {}),
        })),
      })),
    };
  }
  return json({ itens, ultima, valores: verFin, ...status });
}
