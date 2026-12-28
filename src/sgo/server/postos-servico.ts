/**
 * SGO Âncora — Postos de Serviço (terceirização: vigilante, porteiro, recepcionista…).
 *
 * Estrutura: cliente → posto de serviço → vagas (cada vaga é uma função do posto, ex.: "Vigilante diurno").
 * - Funções (sgo.pst_funcoes): parâmetros de cada função — tipo de escala (12x36, 6x1, 5x2, manual),
 *   horário, dias cobertos e o valor pago por dia de cobertura (troca).
 * - Vagas (sgo.pst_vagas): a função dentro do posto e a equipe que reveza nela (colaboradores do
 *   Omie, tags Funcionário e Freelancer das 3 empresas: sgo.parceiros com a tag "Colaborador").
 * - Escala (sgo.pst_escala): um registro por vaga e dia, com quem estava previsto (prev_id) e quem
 *   trabalhou de fato (real_id). Enquanto o mês não é "lançado", mexer na escala muda os dois. Depois de
 *   lançada, a escala prevista fica congelada e as trocas só mudam o realizado — no fechamento do mês o
 *   sistema compara prevista × realizada e mostra quem cobriu, quem faltou e quanto pagar.
 * - Integração futura com o Facilities: a troca lançada lá deve chamar `registrarTroca` daqui.
 * - API em /api/postos-servico (telas: Postos de Serviço › Escalas, Postos e funções, Fechamento do mês).
 */
import "@tanstack/react-start/server-only";

import { sgoSql } from "./d1";

type Sql = ReturnType<typeof sgoSql>;
type Row = Record<string, unknown>;

export const PERM_ESCALA = "pst-escala";
export const PERM_POSTOS = "pst-postos";
export const PERM_FECH = "pst-fech";
export const PERM_COLAB = "cad-colab";
/** Análise financeira dos postos (custo × receita): acesso separado, liberado um a um. */
export const PERM_FIN = "pst-fin";

/** Tipos de escala. "revezamento" = cada dia é de uma pessoa da equipe, em ordem (12x36 com 2 pessoas). */
export const ESCALAS: Record<string, { nome: string; dica: string }> = {
  "12x36": { nome: "12x36", dica: "Trabalha 12h e folga 36h: a equipe reveza dia sim, dia não (normalmente 2 pessoas)." },
  "6x1": { nome: "6x1", dica: "O titular trabalha 6 dias e folga 1 na semana; no dia da folga entra o folguista (2º da equipe)." },
  "5x2": { nome: "5x2 / comercial", dica: "Trabalha de segunda a sexta (ou conforme os dias cobertos). Com 2 ou mais na equipe, eles revezam a cada semana." },
  manual: { nome: "Manual", dica: "Com 1 pessoa, o sistema não preenche: a escala é montada dia a dia. Com 2 ou mais na equipe, eles revezam a cada semana nos dias cobertos." },
};
export const DIAS_COBERTOS: Record<string, string> = {
  todos: "Todos os dias",
  "seg-sex": "Segunda a sexta",
  "seg-sab": "Segunda a sábado",
  sab: "Só sábado",
  dom: "Só domingo",
};
/** Tipos de custo extra do posto (o motivo vai na descrição). */
export const CATEGORIAS_CUSTO = [
  { id: "hora_extra", nome: "Hora extra" },
  { id: "transporte", nome: "Transporte / deslocamento" },
  { id: "alimentacao", nome: "Alimentação" },
  { id: "uniforme", nome: "Uniforme / EPI" },
  { id: "equipamento", nome: "Equipamento / material" },
  { id: "treinamento", nome: "Treinamento / reciclagem" },
  { id: "outro", nome: "Outro" },
];
/** Mesmos motivos do Facilities (para a integração): `paga` = a cobertura gera valor a pagar. */
export const MOTIVOS: { id: string; nome: string; paga: boolean; dica?: string }[] = [
  { id: "falta", nome: "Falta", paga: true },
  { id: "atestado", nome: "Atestado", paga: true },
  { id: "folga", nome: "Folga trabalhada", paga: true },
  { id: "ferias", nome: "Férias", paga: true },
  { id: "troca", nome: "Permuta entre colegas", paga: false, dica: "Um faz o dia do outro, sem valor a pagar" },
  { id: "falta_nao_remunerada", nome: "Remanejamento sem custo", paga: false, dica: "Quem já estava escalado foi deslocado para cá" },
  { id: "outro", nome: "Outro", paga: true },
];
const MOTIVO_PAGA = new Map(MOTIVOS.map((m) => [m.id, m.paga]));

/* ---------------- datas ---------------- */

const p2 = (n: number) => (n < 10 ? "0" : "") + n;
const DIA = 864e5;
function hojeSP() {
  return new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
}
function diaUtc(iso: string) {
  return Date.parse(iso + "T00:00:00Z");
}
function isoDe(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}
function diasDoMes(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const n = new Date(Date.UTC(a!, m!, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => mes + "-" + p2(i + 1));
}
function mesValido(s: unknown) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || "")) ? String(s) : null;
}
function diaValido(s: unknown) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !Number.isNaN(diaUtc(String(s))) ? String(s) : null;
}
/** 0 = domingo … 6 = sábado */
function semana(iso: string) {
  return new Date(diaUtc(iso)).getUTCDay();
}
function cobre(dias: string, iso: string) {
  const w = semana(iso);
  if (dias === "seg-sex") return w >= 1 && w <= 5;
  if (dias === "seg-sab") return w >= 1;
  if (dias === "sab") return w === 6;
  if (dias === "dom") return w === 0;
  return true;
}

/* ---------------- banco ---------------- */

export async function garantirPostosServico(sql: Sql) {
  await sql.unsafe(`
    create table if not exists sgo.pst_funcoes (
      id bigint generated by default as identity primary key,
      nome text not null,
      tipo text not null default 'vigilante',
      escala text not null default '12x36',
      dias text not null default 'todos',
      folga_dia smallint,
      hora_ini text,
      hora_fim text,
      valor_dia numeric(12,2) not null default 0,
      cor text,
      obs text,
      ativo boolean not null default true,
      criado_em timestamptz not null default now()
    )
  `);
  await sql.unsafe(`
    create table if not exists sgo.pst_postos (
      id bigint generated by default as identity primary key,
      cliente text not null,
      parceiro_id bigint,
      nome text not null,
      endereco text,
      cidade text,
      obs text,
      ativo boolean not null default true,
      criado_por text,
      criado_em timestamptz not null default now()
    )
  `);
  await sql.unsafe("alter table sgo.pst_postos add column if not exists contato text");
  // Particularidades do posto: quem dá a refeição ('posto' = o posto fornece, 'nos' = a Âncora paga) e
  // quanto do intervalo de almoço é pago para o colaborador trabalhar (0, 30 ou 60 minutos).
  await sql.unsafe("alter table sgo.pst_postos add column if not exists refeicao text not null default 'posto', add column if not exists almoco_pago_min int not null default 0");
  // Particularidades por função (vaga) quando forem diferentes do posto, dia a dia: { ref: 7 × 'posto'|'nos', alm: 7 × 0|30|60 },
  // índice = dia da semana (0 = domingo … 6 = sábado). null = segue a regra do posto.
  await sql.unsafe("alter table sgo.pst_vagas add column if not exists partic jsonb");
  // Exclusão (só admin): o posto some das telas, mas escala, trocas e custos já feitos ficam para o histórico.
  await sql.unsafe("alter table sgo.pst_postos add column if not exists excluido_em timestamptz, add column if not exists excluido_por text");
  // Código fixo do posto (P0001, P0002…): gerado na criação por uma sequência própria, nunca muda nem é reaproveitado.
  await sql.unsafe("create sequence if not exists sgo.pst_posto_cod");
  await sql.unsafe("alter table sgo.pst_postos add column if not exists codigo text");
  for (const r of await sql`select id from sgo.pst_postos where codigo is null order by id`) {
    await sql`update sgo.pst_postos set codigo = 'P' || lpad(nextval('sgo.pst_posto_cod')::text, 4, '0') where id = ${Number(r["id"])} and codigo is null`;
  }
  await sql.unsafe("alter table sgo.pst_postos alter column codigo set default 'P' || lpad(nextval('sgo.pst_posto_cod')::text, 4, '0')");
  await sql.unsafe("create unique index if not exists pst_postos_codigo on sgo.pst_postos (codigo)");
  // Vínculo futuro com o Omie (ainda sem tela): o posto será ligado a um Projeto do Omie com o nome do posto,
  // usado no contrato, contas a pagar/receber e OS avulsas. Por ele o SGO trará receitas e custos do posto
  // (leitura apenas — o SGO não grava no Omie). omie_app = empresa (Angela, Belfer, Âncora).
  await sql.unsafe(
    "alter table sgo.pst_postos add column if not exists omie_app text, add column if not exists omie_projeto_id bigint, add column if not exists omie_projeto_nome text",
  );
  await sql.unsafe("alter table sgo.pst_postos add column if not exists omie_projeto_em timestamptz, add column if not exists omie_projeto_por text");
  // Contrato da Omie que paga o posto (um contrato pode pagar vários postos). Aparece em Faturamento › Todos os contratos.
  await sql.unsafe("alter table sgo.pst_postos add column if not exists omie_contrato_id bigint, add column if not exists omie_contrato_em timestamptz, add column if not exists omie_contrato_por text");
  // Veículos da Frota vinculados ao posto (ex.: vigilante motorizado). Os custos lançados no Frotas
  // (abastecimento, despesa, serviço) entre o início e o fim do vínculo entram no custo do posto, na
  // proporção \`pct\` (quando o mesmo veículo atende mais de um posto). Desvincular só fecha o período.
  await sql.unsafe(`
    create table if not exists sgo.pst_veiculos (
      id bigint generated by default as identity primary key,
      posto_id bigint not null references sgo.pst_postos(id) on delete cascade,
      veiculo_id integer not null,
      inicio date not null default current_date,
      fim date,
      pct numeric(5,2) not null default 100,
      obs text,
      criado_por text,
      criado_em timestamptz not null default now(),
      alterado_por text,
      alterado_em timestamptz
    )
  `);
  await sql.unsafe("create index if not exists pst_veiculos_posto on sgo.pst_veiculos (posto_id)");
  await sql.unsafe(`
    create table if not exists sgo.pst_vagas (
      id bigint generated by default as identity primary key,
      posto_id bigint not null references sgo.pst_postos(id) on delete cascade,
      funcao_id bigint not null references sgo.pst_funcoes(id),
      rotulo text,
      equipe jsonb not null default '[]',
      inicio date not null default current_date,
      ordem integer not null default 0,
      ativo boolean not null default true,
      criado_em timestamptz not null default now()
    )
  `);
  await sql.unsafe(`
    create table if not exists sgo.pst_escala (
      vaga_id bigint not null references sgo.pst_vagas(id) on delete cascade,
      dia date not null,
      prev_id integer,
      real_id integer,
      motivo text,
      obs text,
      valor numeric(12,2),
      alterado_por text,
      alterado_em timestamptz,
      primary key (vaga_id, dia)
    )
  `);
  await sql.unsafe("create index if not exists pst_escala_dia_idx on sgo.pst_escala (dia)");
  // Cobertura parcial: quem cobriu (real_id) só ficou das cob_ini às cob_fim; o previsto fez o resto do turno.
  await sql.unsafe("alter table sgo.pst_escala add column if not exists cob_ini text, add column if not exists cob_fim text");
  await sql.unsafe("alter table sgo.pst_funcoes add column if not exists valor_hora numeric(12,2) not null default 0");
  // Custo × cobrado: o que se paga a quem cobre e o que se cobra do cliente (quando cobra).
  await sql.unsafe("alter table sgo.pst_funcoes add column if not exists cobra_dia numeric(12,2) not null default 0, add column if not exists cobra_hora numeric(12,2) not null default 0");
  await sql.unsafe("alter table sgo.pst_escala add column if not exists cobrar boolean not null default false, add column if not exists valor_cobrado numeric(12,2)");
  await sql.unsafe(`
    create table if not exists sgo.pst_custos (
      id bigint generated by default as identity primary key,
      posto_id bigint not null references sgo.pst_postos(id) on delete cascade,
      dia date not null,
      categoria text not null default 'outro',
      descricao text not null,
      valor_custo numeric(12,2) not null default 0,
      cobrar boolean not null default false,
      valor_cobrado numeric(12,2) not null default 0,
      criado_por text,
      criado_em timestamptz not null default now(),
      alterado_por text,
      alterado_em timestamptz
    )
  `);
  await sql.unsafe("create index if not exists pst_custos_posto_dia_idx on sgo.pst_custos (posto_id, dia)");
  // Ficha do colaborador no SGO: o Omie traz todo mundo que já trabalhou; aqui se marca quem está em
  // atividade e as funções que exerce. Só quem está em atividade entra nas escalas dos postos.
  await sql.unsafe(`
    create table if not exists sgo.pst_colab (
      parceiro_id bigint primary key,
      em_atividade boolean not null default false,
      funcao_principal bigint,
      funcoes_sec jsonb not null default '[]',
      obs text,
      alterado_por text,
      alterado_em timestamptz
    )
  `);
  // Contatos do colaborador (1º, 2º e 3º): só no SGO, não vão para o Omie.
  await sql.unsafe(`alter table sgo.pst_colab add column if not exists contatos jsonb not null default '[]'`);
  await sql.unsafe(`
    create table if not exists sgo.pst_meses (
      posto_id bigint not null references sgo.pst_postos(id) on delete cascade,
      mes text not null,
      lancada_em timestamptz not null default now(),
      lancada_por text,
      primary key (posto_id, mes)
    )
  `);
  // Menu: grupo "Postos de Serviço" (entre Monitoramento e Operações). Quem usa o Facilities ganha o acesso.
  for (const [id, titulo, ordem, url] of [
    [PERM_ESCALA, "Escalas", 65, "/postos-servico/escalas"],
    [PERM_POSTOS, "Postos e funções", 66, "/postos-servico/postos"],
    [PERM_FECH, "Fechamento do mês", 67, "/postos-servico/fechamento"],
  ] as const) {
    await sql.unsafe(
      `with novo as (
        insert into sgo.menu_itens (id, grupo, titulo, ordem, destino, url, ativo, pai)
        values ($1, 'Postos de Serviço', $2, $3, 'novo', $4, 1, null)
        on conflict (id) do nothing
        returning id
      )
      insert into sgo.usuario_permissoes (usuario_id, item_id)
      select p.usuario_id, n.id from sgo.usuario_permissoes p cross join novo n where p.item_id = 'op-facilities'
      on conflict do nothing`,
      [id, titulo, ordem, url],
    );
  }
  // Análise financeira: não herda de ninguém (valores). O admin vê; os demais são liberados em Usuários.
  await sql.unsafe(
    `insert into sgo.menu_itens (id, grupo, titulo, ordem, destino, url, ativo, pai)
     values ($1, 'Postos de Serviço', $2, $3, 'novo', $4, 1, null) on conflict (id) do nothing`,
    [PERM_FIN, "Análise financeira", 68, "/postos-servico/financeiro"],
  );
  // Cadastros › Colaboradores (o banco vem do Omie: tags Funcionário e Freelancer). Quem vê Clientes e fornecedores ganha.
  await sql.unsafe(
    `with novo as (
      insert into sgo.menu_itens (id, grupo, titulo, ordem, destino, url, ativo, pai)
      values ($1, 'Cadastros', 'Colaboradores', 85, 'novo', '/cadastros/colaboradores', 1, null)
      on conflict (id) do nothing
      returning id
    )
    insert into sgo.usuario_permissoes (usuario_id, item_id)
    select p.usuario_id, n.id from sgo.usuario_permissoes p cross join novo n where p.item_id = 'cad-parceiros'
    on conflict do nothing`,
    [PERM_COLAB],
  );
}

/* ---------------- leitura ---------------- */

/**
 * Colaboradores = cadastros do Omie (as 3 empresas) com a tag Funcionário ou Freelancer, que a
 * sincronização de Cadastros marca como "Colaborador" em sgo.parceiros.
 */
type ContatoColab = { nome: string; relacao: string; telefone: string; telefone2: string; obs: string };
function lerContatos(v: unknown): ContatoColab[] {
  const lista = Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
  const t = (x: unknown, n: number) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  return lista.slice(0, 3).map((c) => ({
    nome: t(c?.["nome"], 120),
    relacao: t(c?.["relacao"], 60),
    telefone: t(c?.["telefone"], 30),
    telefone2: t(c?.["telefone2"], 30),
    obs: t(c?.["obs"], 300),
  }));
}

async function lerColaboradores(sql: Sql) {
  const r = await sql`
    select p.id, p.razao, p.fantasia, p.documento, p.telefone, p.cidade, p.uf, p.situacao, p.tags, p.extra,
      k.em_atividade, k.funcao_principal, k.funcoes_sec, k.obs, k.contatos, k.alterado_por,
      to_char(k.alterado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') alterado_em, fp.nome funcao_principal_nome
    from sgo.parceiros p
    left join sgo.pst_colab k on k.parceiro_id = p.id
    left join sgo.pst_funcoes fp on fp.id = k.funcao_principal
    where p.tags like '%"Colaborador"%'
    order by p.razao`;
  return r.map((c) => {
    let tags: string[] = [];
    let extra: Record<string, unknown> = {};
    try { tags = JSON.parse(String(c["tags"] || "[]")) as string[]; } catch { tags = []; }
    try { extra = JSON.parse(String(c["extra"] || "{}")) as Record<string, unknown>; } catch { extra = {}; }
    const porApp = (extra["omie_por_app"] as Record<string, { nome: string; tags: string[]; inativo: boolean }> | undefined) || {};
    const empresas = Object.values(porApp)
      .filter((x) => (x.tags || []).some((t) => t === "Funcionário" || t === "Freelancer"))
      .map((x) => x.nome + (x.inativo ? " (inativo)" : ""));
    const vinculo = [tags.includes("Funcionário") ? "Funcionário" : "", tags.includes("Freelancer") ? "Freelancer" : ""].filter(Boolean).join(" e ");
    const ativoOmie = c["situacao"] !== "Inativo";
    const emAtividade = !!c["em_atividade"];
    return {
      id: Number(c["id"]),
      nome: String(c["razao"] || c["fantasia"] || ""),
      funcao: [(c["funcao_principal_nome"] as string) || "", vinculo].filter(Boolean).join(" · "),
      emAtividade,
      ativoOmie,
      funcaoPrincipal: c["funcao_principal"] == null ? null : Number(c["funcao_principal"]),
      funcoesSec: ((c["funcoes_sec"] as number[] | null) || []).map(Number),
      obs: (c["obs"] as string) || "",
      contatos: ((c["contatos"] as ContatoColab[] | null) || []).slice(0, 3),
      alteradoPor: (c["alterado_por"] as string) || "",
      alteradoEm: (c["alterado_em"] as string) || "",
      vinculo,
      empresas,
      documento: (c["documento"] as string) || "",
      cidade: (() => {
        const cid = String(c["cidade"] || "").trim(), uf = String(c["uf"] || "").trim();
        return !uf || cid.toUpperCase().includes("(" + uf.toUpperCase() + ")") ? cid : [cid, uf].filter(Boolean).join("/");
      })(),
      telefone: (c["telefone"] as string) || "",
      // Disponível para as escalas: em atividade aqui no SGO e ativo no Omie.
      ativo: emAtividade && ativoOmie,
    };
  });
}
function funcaoJson(f: Row) {
  return {
    id: Number(f["id"]),
    nome: String(f["nome"]),
    tipo: String(f["tipo"] || ""),
    escala: String(f["escala"]),
    dias: String(f["dias"] || "todos"),
    folgaDia: f["folga_dia"] == null ? null : Number(f["folga_dia"]),
    horaIni: (f["hora_ini"] as string) || "",
    horaFim: (f["hora_fim"] as string) || "",
    valorDia: Number(f["valor_dia"]) || 0,
    valorHora: Number(f["valor_hora"]) || 0,
    cobraDia: Number(f["cobra_dia"]) || 0,
    cobraHora: Number(f["cobra_hora"]) || 0,
    cor: (f["cor"] as string) || "",
    obs: (f["obs"] as string) || "",
    ativo: !!f["ativo"],
  };
}
type Funcao = ReturnType<typeof funcaoJson>;
/** Horas entre dois horários "HH:MM" (passa da meia-noite quando o fim é menor). */
export function horasEntre(ini: string, fim: string) {
  const m = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  let d = m(fim) - m(ini);
  if (d <= 0) d += 24 * 60;
  return Math.round((d / 60) * 100) / 100;
}
/** Valor da hora de cobertura: o da função ou, sem ele, o valor do dia dividido pelas horas do turno. */
function valorHora(f: Funcao) {
  if (f.valorHora) return f.valorHora;
  const h = f.horaIni && f.horaFim ? horasEntre(f.horaIni, f.horaFim) : 0;
  return h ? f.valorDia / h : 0;
}
/** Valor da hora cobrada do cliente: o da função ou o valor cobrado do dia dividido pelas horas do turno. */
function cobraHora(f: Funcao) {
  if (f.cobraHora) return f.cobraHora;
  const h = f.horaIni && f.horaFim ? horasEntre(f.horaIni, f.horaFim) : 0;
  return h ? f.cobraDia / h : 0;
}
async function lerFuncoes(sql: Sql) {
  return (await sql`select * from sgo.pst_funcoes order by ativo desc, nome`).map(funcaoJson);
}
const SIT_CTR: Record<string, string> = { "00": "Em elaboração", "10": "Ativo", "90": "Suspenso", "99": "Cancelado" };
/** Contrato da Omie ligado ao posto, como a tela mostra. */
function contratoJson(id: number, c: Record<string, unknown> | undefined, por = "") {
  if (!c) return { id, empresa: "", numero: "", cliente: "", doc: "", situacao: "", valor: null as number | null, por, sumiu: true };
  const sit = c["excluido_em"] ? "Excluído na Omie" : SIT_CTR[String(c["situacao"] ?? "")] || String(c["situacao"] ?? "");
  return {
    id, empresa: String(c["omie_app_name"] || ""), numero: String(c["numero"] || ""), cliente: String(c["cliente_nome"] || ""), doc: String(c["cnpj_cpf"] || ""),
    situacao: sit, valor: c["valor_mensal"] == null ? null : Number(c["valor_mensal"]), por, sumiu: false,
  };
}
/** "P0001 · CCO Fugini": código fixo do posto + nome. */
const nomeP = (p: { codigo?: string; nome: string }) => (p.codigo ? p.codigo + " · " : "") + p.nome;
/** Postos cadastrados. Os excluídos só entram com `comExcluidos` (fechamento: histórico dos meses). */
async function lerPostos(sql: Sql, comExcluidos = false) {
  const postos = comExcluidos
    ? await sql`select * from sgo.pst_postos order by ativo desc, cliente, nome`
    : await sql`select * from sgo.pst_postos where excluido_em is null order by ativo desc, cliente, nome`;
  const vagas = await sql`select v.*, to_char(v.inicio, 'YYYY-MM-DD') ini from sgo.pst_vagas v where v.ativo order by v.posto_id, v.ordem, v.id`;
  const idsCtr = [...new Set(postos.map((p) => Number(p["omie_contrato_id"])).filter((n) => n > 0))];
  const ctrs = new Map<number, Record<string, unknown>>();
  if (idsCtr.length) {
    for (const c of await sql`select id, omie_app_name, numero, cliente_nome, cnpj_cpf, situacao, valor_mensal, excluido_em from public.omie_contratos where id = any(${idsCtr})`) ctrs.set(Number(c["id"]), c);
  }
  const veics = await sql`
    select l.*, to_char(l.inicio, 'YYYY-MM-DD') ini, to_char(l.fim, 'YYYY-MM-DD') fi from sgo.pst_veiculos l
    where l.fim is null or l.fim >= ${hojeSP()} order by l.posto_id, l.id`;
  return postos.map((p) => ({
    id: Number(p["id"]),
    codigo: (p["codigo"] as string) || "",
    cliente: String(p["cliente"]),
    parceiroId: p["parceiro_id"] == null ? null : Number(p["parceiro_id"]),
    nome: String(p["nome"]),
    endereco: (p["endereco"] as string) || "",
    cidade: (p["cidade"] as string) || "",
    contato: (p["contato"] as string) || "",
    obs: (p["obs"] as string) || "",
    refeicao: p["refeicao"] === "nos" ? "nos" : "posto",
    almocoPagoMin: Number(p["almoco_pago_min"]) || 0,
    ativo: !!p["ativo"],
    excluido: p["excluido_em"] != null,
    omie: p["omie_projeto_id"]
      ? {
          app: String(p["omie_app"] || ""),
          projetoId: Number(p["omie_projeto_id"]),
          projetoNome: String(p["omie_projeto_nome"] || ""),
          por: (p["omie_projeto_por"] as string) || "",
        }
      : null,
    contrato: p["omie_contrato_id"] ? contratoJson(Number(p["omie_contrato_id"]), ctrs.get(Number(p["omie_contrato_id"])), (p["omie_contrato_por"] as string) || "") : null,
    veiculos: veics
      .filter((l) => Number(l["posto_id"]) === Number(p["id"]))
      .map((l) => ({
        id: Number(l["id"]),
        veiculoId: Number(l["veiculo_id"]),
        inicio: String(l["ini"]),
        fim: (l["fi"] as string) || "",
        pct: Number(l["pct"]) || 0,
        obs: (l["obs"] as string) || "",
      })),
    vagas: vagas
      .filter((v) => Number(v["posto_id"]) === Number(p["id"]))
      .map((v) => ({
        id: Number(v["id"]),
        funcaoId: Number(v["funcao_id"]),
        rotulo: (v["rotulo"] as string) || "",
        equipe: ((v["equipe"] as number[]) || []).map(Number),
        inicio: String(v["ini"]),
        ordem: Number(v["ordem"]) || 0,
        partic: limparPartic(v["partic"]),
      })),
  }));
}
/** Particularidades da função no posto, dia a dia (índice 0 = domingo). null = segue o posto. */
export type Partic = { ref: ("posto" | "nos")[]; alm: number[]; he?: number[] };
export function limparPartic(x: unknown): Partic | null {
  if (typeof x === "string") { try { x = JSON.parse(x); } catch { return null; } }
  if (!x || typeof x !== "object") return null;
  const o = x as { ref?: unknown; alm?: unknown; he?: unknown };
  if (!Array.isArray(o.ref) || !Array.isArray(o.alm)) return null;
  const ref: ("posto" | "nos")[] = [], alm: number[] = [];
  for (let d = 0; d < 7; d++) {
    ref.push(o.ref[d] === "nos" ? "nos" : "posto");
    const m = Number(o.alm[d]);
    alm.push(m === 30 || m === 60 ? m : 0);
  }
  // Hora extra fixa por dia, em minutos (ex.: 12 = 12 min todo dia). Só existe quando marcada.
  if (Array.isArray(o.he)) {
    const he: number[] = [];
    for (let d = 0; d < 7; d++) he.push(Math.min(720, Math.max(0, Math.round(Number(o.he[d]) || 0))));
    return { ref, alm, he };
  }
  return { ref, alm };
}
type Posto = Awaited<ReturnType<typeof lerPostos>>[number];
type Vaga = Posto["vagas"][number];

/* ---------------- geração ---------------- */

/** Quem a regra da função põe na vaga neste dia (null = dia sem cobertura ou sem pessoa). */
function previstoDoDia(f: Funcao, v: Vaga, dia: string): { cobre: boolean; quem: number | null } {
  if (!cobre(f.dias, dia)) return { cobre: false, quem: null };
  const eq = v.equipe;
  if ((f.escala === "manual" && eq.length < 2) || !eq.length) return { cobre: true, quem: null };
  if (f.escala === "12x36") {
    const n = Math.round((diaUtc(dia) - diaUtc(v.inicio)) / DIA);
    return { cobre: true, quem: eq[((n % eq.length) + eq.length) % eq.length] ?? null };
  }
  if (f.escala === "6x1" && f.folgaDia != null && semana(dia) === f.folgaDia) return { cobre: true, quem: eq[1] ?? null };
  if ((f.escala === "5x2" || f.escala === "manual") && eq.length > 1) {
    // 5x2 ou manual com 2 ou mais na equipe: revezam a cada semana (segunda a domingo), a partir da semana do início
    // ex.: vigilância só de domingo com 2 vigilantes = um domingo de cada
    const seg = (iso: string) => diaUtc(iso) - ((semana(iso) + 6) % 7) * DIA;
    const n = Math.round((seg(dia) - seg(v.inicio)) / (7 * DIA));
    return { cobre: true, quem: eq[((n % eq.length) + eq.length) % eq.length] ?? null };
  }
  return { cobre: true, quem: eq[0] ?? null };
}

async function mesLancado(sql: Sql, postoId: number, mes: string) {
  const [r] = await sql`select to_char(lancada_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') em, lancada_por por from sgo.pst_meses where posto_id = ${postoId} and mes = ${mes}`;
  return r ? { em: String(r["em"]), por: (r["por"] as string) || "" } : null;
}

async function gerarMes(sql: Sql, posto: Posto, funcoes: Map<number, Funcao>, mes: string, por: string, soVazios: boolean) {
  const dias = diasDoMes(mes);
  let n = 0;
  for (const v of posto.vagas) {
    const f = funcoes.get(v.funcaoId);
    if (!f) continue;
    for (const dia of dias) {
      const p = previstoDoDia(f, v, dia);
      if (!p.cobre) {
        if (!soVazios) await sql`delete from sgo.pst_escala where vaga_id = ${v.id} and dia = ${dia}`;
        continue;
      }
      if (soVazios) {
        await sql`
          insert into sgo.pst_escala (vaga_id, dia, prev_id, real_id, alterado_por, alterado_em)
          values (${v.id}, ${dia}, ${p.quem}, ${p.quem}, ${por}, now())
          on conflict (vaga_id, dia) do nothing`;
      } else {
        await sql`
          insert into sgo.pst_escala (vaga_id, dia, prev_id, real_id, alterado_por, alterado_em)
          values (${v.id}, ${dia}, ${p.quem}, ${p.quem}, ${por}, now())
          on conflict (vaga_id, dia) do update set prev_id = excluded.prev_id, real_id = excluded.real_id,
            motivo = null, obs = null, valor = null, cob_ini = null, cob_fim = null, cobrar = false, valor_cobrado = null,
            alterado_por = excluded.alterado_por, alterado_em = now()`;
      }
      n++;
    }
  }
  return n;
}

async function lerEscala(sql: Sql, postoId: number, de: string, ate: string) {
  const rows = await sql`
    select e.vaga_id, to_char(e.dia, 'YYYY-MM-DD') dia, e.prev_id, e.real_id, e.motivo, e.obs, e.valor, e.cob_ini, e.cob_fim, e.cobrar, e.valor_cobrado, e.alterado_por,
      to_char(e.alterado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') alterado_em
    from sgo.pst_escala e join sgo.pst_vagas v on v.id = e.vaga_id
    where v.posto_id = ${postoId} and e.dia between ${de} and ${ate}`;
  return rows.map((r) => ({
    vagaId: Number(r["vaga_id"]),
    dia: String(r["dia"]),
    prev: r["prev_id"] == null ? null : Number(r["prev_id"]),
    real: r["real_id"] == null ? null : Number(r["real_id"]),
    motivo: (r["motivo"] as string) || "",
    obs: (r["obs"] as string) || "",
    valor: r["valor"] == null ? null : Number(r["valor"]),
    cobIni: (r["cob_ini"] as string) || "",
    cobFim: (r["cob_fim"] as string) || "",
    cobrar: !!r["cobrar"],
    valorCobrado: r["valor_cobrado"] == null ? null : Number(r["valor_cobrado"]),
    por: (r["alterado_por"] as string) || "",
    em: (r["alterado_em"] as string) || "",
  }));
}

/**
 * Troca num dia (ou num período): quem trabalhou de fato. Com `ate`, troca a mesma pessoa em todos os
 * dias dela no período (ex.: férias). Com `cobIni`/`cobFim`, a cobertura é só daquelas horas (ex.: o titular
 * passou mal às 14h): o previsto continua no dia e quem cobriu recebe pelas horas.
 * Também é o ponto de entrada da futura integração com o Facilities.
 */
export async function registrarTroca(
  sql: Sql,
  t: { vagaId: number; dia: string; ate?: string | null; colaboradorId: number | null; motivo: string | null; obs: string | null; valor: number | null; por: string; cobIni?: string | null; cobFim?: string | null; cobrar?: boolean; valorCobrado?: number | null },
) {
  const [v] = await sql`select posto_id from sgo.pst_vagas where id = ${t.vagaId}`;
  if (!v) throw new Error("Vaga não encontrada.");
  const postoId = Number(v["posto_id"]);
  const ate = t.ate && t.ate > t.dia ? t.ate : t.dia;
  const [base] = await sql`select real_id from sgo.pst_escala where vaga_id = ${t.vagaId} and dia = ${t.dia}`;
  const quemSai = base ? (base["real_id"] == null ? null : Number(base["real_id"])) : null;
  const parcial = !!(t.cobIni && t.cobFim && t.colaboradorId != null);
  const cobrar = !!t.cobrar && t.colaboradorId != null;
  const vCob = cobrar ? (t.valorCobrado ?? null) : null;
  let n = 0;
  for (let ms = diaUtc(t.dia); ms <= diaUtc(ate); ms += DIA) {
    const dia = isoDe(ms);
    const [cel] = await sql`select prev_id, real_id from sgo.pst_escala where vaga_id = ${t.vagaId} and dia = ${dia}`;
    // No período, só troca os dias da mesma pessoa do primeiro dia (os outros dias seguem como estão).
    if (dia !== t.dia) {
      if (!cel) continue;
      const r = cel["real_id"] == null ? null : Number(cel["real_id"]);
      if (r !== quemSai) continue;
    }
    const lancada = await mesLancado(sql, postoId, dia.slice(0, 7));
    const prev = cel ? (cel["prev_id"] == null ? null : Number(cel["prev_id"])) : null;
    const volta = t.colaboradorId === prev && (lancada || parcial); // voltou ao previsto: limpa a troca
    if (parcial && !volta) {
      // Cobertura de algumas horas: o previsto fica (no rascunho, quem estava na célula) e quem cobriu entra no realizado.
      const titular = lancada ? prev : cel ? (cel["real_id"] == null ? null : Number(cel["real_id"])) : null;
      if (titular == null) throw new Error("Cobertura por horas precisa de alguém escalado no dia (" + dia.slice(8) + "/" + dia.slice(5, 7) + ").");
      await sql`
        insert into sgo.pst_escala (vaga_id, dia, prev_id, real_id, motivo, obs, valor, cob_ini, cob_fim, cobrar, valor_cobrado, alterado_por, alterado_em)
        values (${t.vagaId}, ${dia}, ${titular}, ${t.colaboradorId}, ${t.motivo}, ${t.obs}, ${t.valor}, ${t.cobIni!}, ${t.cobFim!}, ${cobrar}, ${vCob}, ${t.por}, now())
        on conflict (vaga_id, dia) do update set prev_id = excluded.prev_id, real_id = excluded.real_id, motivo = excluded.motivo,
          obs = excluded.obs, valor = excluded.valor, cob_ini = excluded.cob_ini, cob_fim = excluded.cob_fim,
          cobrar = excluded.cobrar, valor_cobrado = excluded.valor_cobrado,
          alterado_por = excluded.alterado_por, alterado_em = now()`;
    } else if (!lancada) {
      await sql`
        insert into sgo.pst_escala (vaga_id, dia, prev_id, real_id, motivo, obs, valor, alterado_por, alterado_em)
        values (${t.vagaId}, ${dia}, ${t.colaboradorId}, ${t.colaboradorId}, null, ${t.obs}, null, ${t.por}, now())
        on conflict (vaga_id, dia) do update set prev_id = excluded.prev_id, real_id = excluded.real_id, motivo = null,
          obs = excluded.obs, valor = null, cob_ini = null, cob_fim = null, cobrar = false, valor_cobrado = null, alterado_por = excluded.alterado_por, alterado_em = now()`;
    } else {
      await sql`
        insert into sgo.pst_escala (vaga_id, dia, prev_id, real_id, motivo, obs, valor, cobrar, valor_cobrado, alterado_por, alterado_em)
        values (${t.vagaId}, ${dia}, null, ${t.colaboradorId}, ${volta ? null : t.motivo}, ${t.obs}, ${volta ? null : t.valor}, ${!volta && cobrar}, ${volta ? null : vCob}, ${t.por}, now())
        on conflict (vaga_id, dia) do update set real_id = excluded.real_id, motivo = excluded.motivo, obs = excluded.obs,
          valor = excluded.valor, cob_ini = null, cob_fim = null, cobrar = excluded.cobrar, valor_cobrado = excluded.valor_cobrado, alterado_por = excluded.alterado_por, alterado_em = now()`;
    }
    n++;
  }
  return n;
}

/* ---------------- custos extras ---------------- */

const r2 = (n: number) => Math.round(n * 100) / 100;

async function lerCustos(sql: Sql, postoId: number | null, de: string, ate: string) {
  const rows = postoId
    ? await sql`select c.*, to_char(c.dia, 'YYYY-MM-DD') d from sgo.pst_custos c where c.posto_id = ${postoId} and c.dia between ${de} and ${ate} order by c.dia, c.id`
    : await sql`select c.*, to_char(c.dia, 'YYYY-MM-DD') d from sgo.pst_custos c where c.dia between ${de} and ${ate} order by c.dia, c.id`;
  return rows.map((r) => ({
    id: Number(r["id"]),
    postoId: Number(r["posto_id"]),
    dia: String(r["d"]),
    categoria: String(r["categoria"]),
    descricao: String(r["descricao"]),
    custo: Number(r["valor_custo"]) || 0,
    cobrar: !!r["cobrar"],
    cobrado: r["cobrar"] ? Number(r["valor_cobrado"]) || 0 : 0,
    por: (r["alterado_por"] as string) || (r["criado_por"] as string) || "",
  }));
}

/* ---------------- veículos (Frotas) ---------------- */

/** Veículos cadastrados no Frotas (tabela do sistema base, schema public). */
/** Empresas do Omie configuradas (Angela, Belfer, Âncora): só id e nome, nunca as chaves. */
async function empresasOmie() {
  try {
    const { listOmieApps } = await import("@/server/omie/client");
    return listOmieApps().map((a) => ({ id: a.id, nome: a.name }));
  } catch {
    return [];
  }
}

async function lerFrota(sql: Sql) {
  try {
    const r = await sql`select id, name, plate, brand, model, active from public.fleet_vehicles order by active desc, name`;
    return r.map((v) => ({
      id: Number(v["id"]),
      nome: String(v["name"] || ""),
      placa: (v["plate"] as string) || "",
      modelo: [v["brand"], v["model"]].filter(Boolean).join(" "),
      ativo: !!v["active"],
    }));
  } catch {
    return [];
  }
}

/**
 * Lançamentos de custo do Frotas (abastecimento, despesa, serviço) dos veículos vinculados aos postos,
 * dentro do período do vínculo e do mês. Cada lançamento entra no posto pela % do vínculo.
 */
async function custosVeiculos(sql: Sql, de: string, ate: string, idsPostos: Set<number>) {
  const links = (
    await sql`
      select l.*, to_char(l.inicio, 'YYYY-MM-DD') ini, to_char(l.fim, 'YYYY-MM-DD') fi from sgo.pst_veiculos l
      where l.inicio <= ${ate} and (l.fim is null or l.fim >= ${de})`
  ).filter((l) => idsPostos.has(Number(l["posto_id"])));
  if (!links.length) return [];
  const ids = [...new Set(links.map((l) => Number(l["veiculo_id"])))];
  const frota = new Map((await lerFrota(sql)).map((v) => [v.id, v]));
  let lanc: Row[] = [];
  try {
    lanc = await sql`
      select 'Abastecimento' tipo, r.id, r.vehicle_id, to_char(r.occurred_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') dia,
             concat_ws(' · ', nullif(r.fuel_type, ''), nullif(r.station, '')) descr, r.total_amount::float valor
      from public.fleet_refuelings r
      where r.vehicle_id in ${sql(ids)} and (r.occurred_at at time zone 'America/Sao_Paulo')::date between ${de} and ${ate}
      union all
      select 'Despesa', e.id, e.vehicle_id, to_char(e.occurred_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'),
             concat_ws(' · ', coalesce(nullif(e.title, ''), e.expense_type), nullif(e.supplier, '')), e.amount::float
      from public.fleet_expenses e
      where e.vehicle_id in ${sql(ids)} and (e.occurred_at at time zone 'America/Sao_Paulo')::date between ${de} and ${ate}
      union all
      select 'Serviço', v.id, v.vehicle_id, to_char(v.occurred_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'),
             concat_ws(' · ', coalesce(nullif(v.title, ''), v.service_type), nullif(v.location, '')), v.amount::float
      from public.fleet_services v
      where v.vehicle_id in ${sql(ids)} and (v.occurred_at at time zone 'America/Sao_Paulo')::date between ${de} and ${ate}
      order by 4, 1`;
  } catch (e) {
    console.error("[sgo] postos: custos do Frotas", e);
    return [];
  }
  const out: { postoId: number; veiculoId: number; veiculo: string; placa: string; dia: string; tipo: string; descricao: string; valor: number; pct: number; valorPosto: number }[] = [];
  for (const x of lanc) {
    const vid = Number(x["vehicle_id"]);
    const dia = String(x["dia"]);
    for (const l of links) {
      if (Number(l["veiculo_id"]) !== vid) continue;
      if (String(l["ini"]) > dia || (l["fi"] && String(l["fi"]) < dia)) continue;
      const valor = Number(x["valor"]) || 0;
      const pct = Number(l["pct"]) || 0;
      const v = frota.get(vid);
      out.push({
        postoId: Number(l["posto_id"]), veiculoId: vid, veiculo: v?.nome || "Veículo #" + vid, placa: v?.placa || "",
        dia, tipo: String(x["tipo"]), descricao: String(x["descr"] || ""), valor, pct, valorPosto: r2((valor * pct) / 100),
      });
    }
  }
  return out;
}

/* ---------------- fechamento ---------------- */

async function fechamento(sql: Sql, mes: string, postoId: number | null) {
  const de = mes + "-01", ate = diasDoMes(mes).slice(-1)[0]!;
  const funcoes = new Map((await lerFuncoes(sql)).map((f) => [f.id, f]));
  const postos = (await lerPostos(sql, true)).filter((p) => !postoId || p.id === postoId);
  const cols = new Map((await lerColaboradores(sql)).map((c) => [c.id, c.nome]));
  const nome = (id: number | null) => (id == null ? "" : cols.get(id) || "Colaborador #" + id);
  const lanc = new Map(
    (await sql`select posto_id, to_char(lancada_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') em, lancada_por por from sgo.pst_meses where mes = ${mes}`).map((r) => [
      Number(r["posto_id"]),
      { em: String(r["em"]), por: (r["por"] as string) || "" },
    ]),
  );
  const trocas: Row[] = [];
  const pessoas = new Map<number, { id: number; nome: string; previstos: number; trabalhados: number; coberturas: number; ausencias: number; horasCobertas: number; horasSaida: number; valor: number }>();
  const pessoa = (id: number) => {
    let p = pessoas.get(id);
    if (!p) pessoas.set(id, (p = { id, nome: nome(id), previstos: 0, trabalhados: 0, coberturas: 0, ausencias: 0, horasCobertas: 0, horasSaida: 0, valor: 0 }));
    return p;
  };
  const resumoPostos: Row[] = [];
  const idsPostos = new Set(postos.map((p) => p.id));
  const custos = (await lerCustos(sql, postoId, de, ate)).filter((c) => idsPostos.has(c.postoId));
  const veiculos = await custosVeiculos(sql, de, ate, idsPostos);
  const temCusto = (id: number) => custos.some((c) => c.postoId === id) || veiculos.some((c) => c.postoId === id);
  for (const p of postos) {
    if (!p.vagas.length && !p.veiculos.length && !temCusto(p.id)) continue;
    const esc = await lerEscala(sql, p.id, de, ate);
    // Posto excluído só aparece nos meses em que teve escala ou custo.
    if (p.excluido && !esc.length && !temCusto(p.id)) continue;
    const l = lanc.get(p.id) || null;
    let nTrocas = 0, descobertos = 0, valor = 0, cobradoTrocas = 0;
    for (const e of esc) {
      const v = p.vagas.find((x) => x.id === e.vagaId);
      const f = v ? funcoes.get(v.funcaoId) : undefined;
      if (!v || !f) continue;
      const parcial = !!(e.cobIni && e.cobFim && e.real != null && e.prev != null);
      const horas = parcial ? horasEntre(e.cobIni, e.cobFim) : 0;
      if (e.prev != null) pessoa(e.prev).previstos++;
      // Na cobertura por horas o previsto trabalhou o dia (parte dele); quem cobriu conta só as horas.
      if (parcial) pessoa(e.prev!).trabalhados++;
      else if (e.real != null) pessoa(e.real).trabalhados++;
      if (e.real == null) descobertos++;
      if ((!l && !parcial) || e.prev === e.real) continue;
      const paga = e.real != null && (MOTIVO_PAGA.get(e.motivo) ?? true);
      const vl = paga ? (e.valor ?? (parcial ? Math.round(horas * valorHora(f) * 100) / 100 : f.valorDia)) : 0;
      const cobrado = e.cobrar && e.real != null ? (e.valorCobrado ?? (parcial ? Math.round(horas * cobraHora(f) * 100) / 100 : f.cobraDia)) : 0;
      cobradoTrocas += cobrado;
      if (e.real != null) {
        const pr = pessoa(e.real);
        if (parcial) pr.horasCobertas += horas;
        else pr.coberturas++;
        pr.valor += vl;
      }
      if (e.prev != null) {
        if (parcial) pessoa(e.prev).horasSaida += horas;
        else pessoa(e.prev).ausencias++;
      }
      nTrocas++;
      valor += vl;
      trocas.push({
        dia: e.dia,
        posto: p.cliente + " · " + nomeP(p),
        postoId: p.id,
        funcao: f.nome + (v.rotulo ? " · " + v.rotulo : ""),
        horario: f.horaIni && f.horaFim ? f.horaIni + "–" + f.horaFim : "",
        cobertura: parcial ? e.cobIni + "–" + e.cobFim : "dia inteiro",
        horas,
        previsto: nome(e.prev),
        realizado: e.real == null ? "" : nome(e.real),
        motivo: MOTIVOS.find((m) => m.id === e.motivo)?.nome || (e.motivo ? e.motivo : e.real == null ? "Sem cobertura" : "Sem motivo"),
        obs: e.obs,
        valor: vl,
        cobrar: e.cobrar,
        cobrado,
        por: e.por,
        em: e.em,
      });
    }
    const extras = custos.filter((c) => c.postoId === p.id);
    const custoExtras = extras.reduce((s, c) => s + c.custo, 0);
    const cobradoExtras = extras.reduce((s, c) => s + c.cobrado, 0);
    const custoVeiculos = veiculos.filter((c) => c.postoId === p.id).reduce((s, c) => s + c.valorPosto, 0);
    resumoPostos.push({
      id: p.id, cliente: p.cliente, nome: nomeP(p) + (p.excluido ? " (excluído)" : ""), lancada: l, trocas: nTrocas, descobertos, valor,
      custoCoberturas: r2(valor), custoExtras: r2(custoExtras), custoVeiculos: r2(custoVeiculos), custo: r2(valor + custoExtras + custoVeiculos),
      cobradoCoberturas: r2(cobradoTrocas), cobradoExtras: r2(cobradoExtras), cobrado: r2(cobradoTrocas + cobradoExtras),
    });
  }
  trocas.sort((a, b) => String(a["dia"]).localeCompare(String(b["dia"])) || String(a["posto"]).localeCompare(String(b["posto"])));
  return {
    mes,
    postos: resumoPostos,
    trocas,
    pessoas: [...pessoas.values()].sort((a, b) => b.valor - a.valor || a.nome.localeCompare(b.nome, "pt-BR")),
    total: trocas.reduce((s, t) => s + Number(t["valor"] || 0), 0),
    custos: custos.map((c) => {
      const p = postos.find((x) => x.id === c.postoId)!;
      return { ...c, posto: p.cliente + " · " + nomeP(p), categoriaNome: CATEGORIAS_CUSTO.find((k) => k.id === c.categoria)?.nome || c.categoria };
    }),
    veiculos: veiculos.map((c) => {
      const p = postos.find((x) => x.id === c.postoId)!;
      return { ...c, posto: p.cliente + " · " + nomeP(p) };
    }),
    totais: {
      custoCoberturas: r2(resumoPostos.reduce((s, p) => s + Number(p["custoCoberturas"] || 0), 0)),
      custoExtras: r2(resumoPostos.reduce((s, p) => s + Number(p["custoExtras"] || 0), 0)),
      custoVeiculos: r2(resumoPostos.reduce((s, p) => s + Number(p["custoVeiculos"] || 0), 0)),
      custo: r2(resumoPostos.reduce((s, p) => s + Number(p["custo"] || 0), 0)),
      cobrado: r2(resumoPostos.reduce((s, p) => s + Number(p["cobrado"] || 0), 0)),
    },
  };
}

/* ---------------- API ---------------- */

type Eu = { id: number; login: string; nome: string; perfil: string; permissoes: string[]; permissoes_nivel?: Record<string, string> };

function json(d: unknown, status = 200) {
  return Response.json(d, { status, headers: { "cache-control": "no-store" } });
}
function texto(v: unknown, max = 300) {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
}
function hora(v: unknown) {
  const s = String(v || "").trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null;
}
function numero(v: unknown) {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export async function atenderPostosServico(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/postos-servico")) return null;
  const metodo = request.method;
  if (metodo !== "GET" && request.headers.get("x-sgo") !== "1") return json({ erro: "Requisição recusada." }, 403);
  const { usuarioSgo, ehAdminSgo } = await import("./sessao");
  const eu = (await usuarioSgo(request)) as Eu | null;
  if (!eu) return json({ erro: "Faça login para continuar." }, 401);
  const admin = ehAdminSgo(eu);
  const ver = (p: string) => admin || eu.permissoes.includes(p);
  const usar = (p: string) => admin || (ver(p) && eu.permissoes_nivel?.[p] !== "ver");
  if (!ver(PERM_ESCALA) && !ver(PERM_POSTOS) && !ver(PERM_FECH) && !ver(PERM_COLAB) && !ver(PERM_FIN)) return json({ erro: "Sem permissão para Postos de Serviço." }, 403);
  const rota = url.pathname.slice("/api/postos-servico".length) || "/";
  const sql = sgoSql();
  const por = eu.nome || eu.login;
  const corpo = async () => {
    try {
      return ((await request.json()) || {}) as Row;
    } catch {
      return {} as Row;
    }
  };
  const semUso = (p: string, area: string) => (usar(p) ? null : json({ erro: "Seu acesso a " + area + " é só consulta." }, 403));

  try {
    if (metodo === "GET" && rota === "/") {
      return json({
        hoje: hojeSP(),
        funcoes: await lerFuncoes(sql),
        postos: await lerPostos(sql),
        frota: await lerFrota(sql),
        omieEmpresas: await empresasOmie(),
        colaboradores: await lerColaboradores(sql),
        escalas: Object.entries(ESCALAS).map(([id, e]) => ({ id, ...e })),
        diasCobertos: Object.entries(DIAS_COBERTOS).map(([id, nome]) => ({ id, nome })),
        motivos: MOTIVOS,
        categoriasCusto: CATEGORIAS_CUSTO,
        pode: {
          escala: { ver: ver(PERM_ESCALA), usar: usar(PERM_ESCALA) },
          postos: { ver: ver(PERM_POSTOS), usar: usar(PERM_POSTOS) },
          fech: { ver: ver(PERM_FECH) },
          fin: { ver: ver(PERM_FIN) },
          excluirPosto: admin,
        },
      });
    }

    /* ---- funções ---- */
    let m = /^\/funcoes(?:\/(\d+))?$/.exec(rota);
    if (m && (metodo === "POST" || metodo === "PUT")) {
      const bloq = semUso(PERM_POSTOS, "Postos e funções");
      if (bloq) return bloq;
      const b = await corpo();
      const nome = texto(b["nome"], 80);
      if (!nome) return json({ erro: "Informe o nome da função." }, 400);
      const escala = ESCALAS[String(b["escala"])] ? String(b["escala"]) : null;
      if (!escala) return json({ erro: "Escolha o tipo de escala." }, 400);
      const dias = DIAS_COBERTOS[String(b["dias"])] ? String(b["dias"]) : "todos";
      const folga = b["folgaDia"] == null || b["folgaDia"] === "" ? null : Math.max(0, Math.min(6, Number(b["folgaDia"]) | 0));
      if (escala === "6x1" && folga == null) return json({ erro: "Na escala 6x1, escolha o dia da folga do titular." }, 400);
      const vals = {
        nome, tipo: texto(b["tipo"], 30) || "outro", escala, dias, folga_dia: escala === "6x1" ? folga : null,
        hora_ini: hora(b["horaIni"]), hora_fim: hora(b["horaFim"]), valor_dia: numero(b["valorDia"]) ?? 0, valor_hora: numero(b["valorHora"]) ?? 0,
        cobra_dia: numero(b["cobraDia"]) ?? 0, cobra_hora: numero(b["cobraHora"]) ?? 0,
        cor: texto(b["cor"], 16), obs: texto(b["obs"], 1000), ativo: b["ativo"] === undefined ? true : !!b["ativo"],
      };
      if (m[1]) {
        await sql`update sgo.pst_funcoes set ${sql(vals)} where id = ${Number(m[1])}`;
        return json({ ok: true, id: Number(m[1]) });
      }
      const [r] = await sql`insert into sgo.pst_funcoes ${sql(vals)} returning id`;
      return json({ ok: true, id: Number(r!["id"]) });
    }

    /* ---- postos ---- */
    m = /^\/postos(?:\/(\d+))?$/.exec(rota);
    /* ---- criar o Projeto do Omie do posto (só cria o projeto; não vincula lançamentos) ---- */
    const mp = /^\/postos\/(\d+)\/projeto-omie$/.exec(rota);
    if (mp && metodo === "POST") {
      const bloq = semUso(PERM_POSTOS, "Postos e funções");
      if (bloq) return bloq;
      const id = Number(mp[1]);
      const [p] = await sql`select id, codigo, nome, omie_projeto_id from sgo.pst_postos where id = ${id} and excluido_em is null`;
      if (!p) return json({ erro: "Posto não encontrado." }, 404);
      if (p["omie_projeto_id"]) return json({ erro: "Este posto já tem projeto no Omie." }, 400);
      const b = await corpo();
      const { listOmieApps, omieCall } = await import("@/server/omie/client");
      const app = listOmieApps().find((a) => a.id === String(b["empresa"] || ""));
      if (!app) return json({ erro: "Escolha a empresa do Omie." }, 400);
      const codigo = String(p["codigo"] || "");
      const nome = nomeP({ codigo, nome: String(p["nome"]) }).slice(0, 70);
      const codInt = ("SGO-" + (codigo || "POSTO" + id)).slice(0, 20);
      const norm = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
      // 1) Já existe um projeto com esse nome nessa empresa? Então só anota (não duplica).
      let projetoId = 0;
      let existente = false;
      const lista = (await omieCall(app, "/geral/projetos/", "ListarProjetos", {
        pagina: 1, registros_por_pagina: 50, apenas_importado_api: "N", nome_projeto: nome,
      }).catch(() => ({}))) as { cadastro?: { codigo?: number; codInt?: string; nome?: string }[] };
      const igual = (lista.cadastro || []).find((x) => norm(x.nome) === norm(nome) || (x.codInt && x.codInt === codInt));
      if (igual?.codigo) {
        projetoId = Number(igual.codigo);
        existente = true;
      } else {
        // 2) Cria. O código de integração (SGO-P0003) impede duplicar se a chamada for repetida.
        try {
          const r = (await omieCall(app, "/geral/projetos/", "IncluirProjeto", { codint: codInt, nome, inativo: "N" })) as { codigo?: number; descricao?: string };
          projetoId = Number(r.codigo) || 0;
        } catch (e) {
          return json({ erro: "O Omie recusou a criação do projeto: " + (e instanceof Error ? e.message : String(e)) }, 502);
        }
        if (!projetoId) return json({ erro: "O Omie não devolveu o código do projeto criado." }, 502);
      }
      await sql`
        update sgo.pst_postos set omie_app = ${app.id}, omie_projeto_id = ${projetoId}, omie_projeto_nome = ${nome},
          omie_projeto_em = now(), omie_projeto_por = ${por}
        where id = ${id}`;
      return json({ ok: true, existente, projetoId, nome, empresa: app.name });
    }
    /* ---- contrato da Omie que paga o posto (só anota no SGO; não mexe na Omie) ---- */
    if (metodo === "GET" && rota === "/contratos-omie") {
      const q = String(url.searchParams.get("q") || "").trim();
      const qd = q.replace(/\D/g, "");
      const like = "%" + q.replace(/[%_\\]/g, "") + "%";
      const rows = q.length < 2
        ? []
        : await sql`
          select id, omie_app_name, numero, cliente_nome, cnpj_cpf, situacao, valor_mensal, excluido_em from public.omie_contratos
          where (cliente_nome ilike ${like} or numero ilike ${like} or (${qd.length >= 3} and regexp_replace(coalesce(cnpj_cpf, ''), '[^0-9]', '', 'g') like ${"%" + qd + "%"}))
          order by excluido_em is not null, situacao <> '10', cliente_nome, numero limit 30`;
      return json({ itens: rows.map((c) => contratoJson(Number(c["id"]), c)) });
    }
    const mc = /^\/postos\/(\d+)\/contrato$/.exec(rota);
    if (mc && metodo === "POST") {
      const bloq = semUso(PERM_POSTOS, "Postos e funções");
      if (bloq) return bloq;
      const id = Number(mc[1]);
      const b = await corpo();
      const ctr = b["contratoId"] == null || b["contratoId"] === "" ? null : Number(b["contratoId"]);
      const [p] = await sql`select id from sgo.pst_postos where id = ${id} and excluido_em is null`;
      if (!p) return json({ erro: "Posto não encontrado." }, 404);
      if (ctr != null) {
        if (!Number.isFinite(ctr) || ctr <= 0) return json({ erro: "Contrato inválido." }, 400);
        const [c] = await sql`select id from public.omie_contratos where id = ${ctr}`;
        if (!c) return json({ erro: "Contrato não encontrado. Atualize os contratos da Omie." }, 404);
      }
      await sql`update sgo.pst_postos set omie_contrato_id = ${ctr}, omie_contrato_em = now(), omie_contrato_por = ${ctr == null ? null : por} where id = ${id}`;
      return json({ ok: true });
    }
    if (m && m[1] && metodo === "DELETE") {
      if (!admin) return json({ erro: "Só o administrador pode excluir um posto. Você pode desativá-lo." }, 403);
      const id = Number(m[1]);
      const [p] = await sql`select nome from sgo.pst_postos where id = ${id} and excluido_em is null`;
      if (!p) return json({ erro: "Posto não encontrado." }, 404);
      // Mantém o que já aconteceu (escala até hoje, trocas, custos, meses lançados); tira só a escala futura.
      await sql.begin(async (tx) => {
        await tx`update sgo.pst_postos set excluido_em = now(), excluido_por = ${por}, ativo = false where id = ${id}`;
        await tx`delete from sgo.pst_escala e using sgo.pst_vagas v where v.id = e.vaga_id and v.posto_id = ${id} and e.dia > ${hojeSP()}`;
      });
      return json({ ok: true });
    }
    if (m && (metodo === "POST" || metodo === "PUT")) {
      const bloq = semUso(PERM_POSTOS, "Postos e funções");
      if (bloq) return bloq;
      const b = await corpo();
      const cliente = texto(b["cliente"], 160);
      const nome = texto(b["nome"], 120);
      if (!cliente) return json({ erro: "Informe o cliente." }, 400);
      if (!nome) return json({ erro: "Informe o nome do posto (ex.: Vigilância 24h)." }, 400);
      const vals = {
        cliente, nome, parceiro_id: b["parceiroId"] ? Number(b["parceiroId"]) || null : null,
        endereco: texto(b["endereco"], 240), cidade: texto(b["cidade"], 80), contato: texto(b["contato"], 120), obs: texto(b["obs"], 1000),
        refeicao: b["refeicao"] === "nos" ? "nos" : "posto",
        almoco_pago_min: [30, 60].includes(Number(b["almocoPagoMin"])) ? Number(b["almocoPagoMin"]) : 0,
        ativo: b["ativo"] === undefined ? true : !!b["ativo"],
      };
      if (m[1]) {
        const pid = Number(m[1]);
        await sql`update sgo.pst_postos set ${sql(vals)} where id = ${pid} and excluido_em is null`;
        // Particularidades por função (só das vagas deste posto).
        if (Array.isArray(b["particVagas"])) {
          for (const it of b["particVagas"] as { id?: unknown; partic?: unknown }[]) {
            const vid = Number(it && it.id);
            if (!vid) continue;
            const pa = limparPartic(it.partic);
            await sql`update sgo.pst_vagas set partic = ${pa ? sql.json(pa) : null} where id = ${vid} and posto_id = ${pid}`;
          }
        }
        return json({ ok: true, id: pid });
      }
      const [r] = await sql`insert into sgo.pst_postos ${sql({ ...vals, criado_por: por })} returning id, codigo`;
      return json({ ok: true, id: Number(r!["id"]), codigo: String(r!["codigo"] || "") });
    }

    /* ---- veículos do posto (Frotas) ---- */
    m = /^\/veiculos(?:\/(\d+))?$/.exec(rota);
    if (m && (metodo === "POST" || metodo === "PUT" || metodo === "DELETE")) {
      const bloq = semUso(PERM_POSTOS, "Postos e funções");
      if (bloq) return bloq;
      const b = await corpo();
      if (metodo === "DELETE") {
        // Desvincular: fecha o período (os custos até o fim continuam no posto). Sem nenhum dia vinculado, apaga.
        if (!m[1]) return json({ erro: "Vínculo não informado." }, 400);
        const id = Number(m[1]);
        const fim = diaValido(b["fim"]) || hojeSP();
        const [l] = await sql`select to_char(inicio, 'YYYY-MM-DD') ini from sgo.pst_veiculos where id = ${id}`;
        if (!l) return json({ erro: "Vínculo não encontrado." }, 404);
        if (fim < String(l["ini"])) await sql`delete from sgo.pst_veiculos where id = ${id}`;
        else await sql`update sgo.pst_veiculos set fim = ${fim}, alterado_por = ${por}, alterado_em = now() where id = ${id}`;
        return json({ ok: true });
      }
      const inicio = diaValido(b["inicio"]) || hojeSP();
      const pct = numero(b["pct"]) ?? 100;
      if (pct <= 0 || pct > 100) return json({ erro: "A parte do custo para o posto vai de 1% a 100%." }, 400);
      let postoId: number, veiculoId: number;
      if (m[1]) {
        const [l] = await sql`select posto_id, veiculo_id from sgo.pst_veiculos where id = ${Number(m[1])}`;
        if (!l) return json({ erro: "Vínculo não encontrado." }, 404);
        postoId = Number(l["posto_id"]);
        veiculoId = Number(l["veiculo_id"]);
      } else {
        postoId = Number(b["postoId"]) || 0;
        veiculoId = Number(b["veiculoId"]) || 0;
        const [p] = await sql`select id from sgo.pst_postos where id = ${postoId} and excluido_em is null`;
        if (!p) return json({ erro: "Posto não encontrado." }, 404);
        if (!(await lerFrota(sql)).some((v) => v.id === veiculoId)) return json({ erro: "Escolha um veículo do Frotas." }, 400);
        const [ja] = await sql`select id from sgo.pst_veiculos where posto_id = ${postoId} and veiculo_id = ${veiculoId} and (fim is null or fim >= ${hojeSP()})`;
        if (ja) return json({ erro: "Este veículo já está vinculado a este posto." }, 400);
      }
      // O mesmo veículo pode atender mais de um posto, mas a soma das partes não passa de 100%.
      const [soma] = await sql`
        select coalesce(sum(pct), 0)::float s, string_agg(p.cliente || ' · ' || coalesce(p.codigo || ' · ', '') || p.nome, ', ') nomes
        from sgo.pst_veiculos l join sgo.pst_postos p on p.id = l.posto_id
        where l.veiculo_id = ${veiculoId} and (l.fim is null or l.fim >= ${inicio}) and p.excluido_em is null
          and l.id <> ${m[1] ? Number(m[1]) : 0}`;
      if (Number(soma?.["s"]) + pct > 100.001)
        return json({ erro: `Este veículo já tem ${Number(soma!["s"])}% do custo em outro posto (${String(soma!["nomes"])}). A soma não pode passar de 100%.` }, 400);
      const vals = { inicio, pct, obs: texto(b["obs"], 300), alterado_por: por, alterado_em: new Date() };
      if (m[1]) {
        await sql`update sgo.pst_veiculos set ${sql(vals)} where id = ${Number(m[1])}`;
        return json({ ok: true, id: Number(m[1]) });
      }
      const [r] = await sql`insert into sgo.pst_veiculos ${sql({ ...vals, posto_id: postoId, veiculo_id: veiculoId, criado_por: por })} returning id`;
      return json({ ok: true, id: Number(r!["id"]) });
    }

    /* ---- vagas (função dentro do posto + equipe) ---- */
    m = /^\/vagas(?:\/(\d+))?$/.exec(rota);
    if (m && (metodo === "POST" || metodo === "PUT" || metodo === "DELETE")) {
      const bloq = semUso(PERM_POSTOS, "Postos e funções");
      if (bloq) return bloq;
      if (metodo === "DELETE") {
        if (!m[1]) return json({ erro: "Vaga não informada." }, 400);
        await sql`update sgo.pst_vagas set ativo = false where id = ${Number(m[1])}`;
        return json({ ok: true });
      }
      const b = await corpo();
      const funcaoId = Number(b["funcaoId"]) || 0;
      const postoId = Number(b["postoId"]) || 0;
      if (!funcaoId) return json({ erro: "Escolha a função." }, 400);
      const equipe = Array.isArray(b["equipe"]) ? [...new Set((b["equipe"] as unknown[]).map(Number).filter((n) => n > 0))].slice(0, 12) : [];
      const inicio = diaValido(b["inicio"]) || hojeSP();
      const vals = { funcao_id: funcaoId, rotulo: texto(b["rotulo"], 60), equipe: sql.json(equipe), inicio, ordem: Number(b["ordem"]) || 0 };
      if (m[1]) {
        await sql`update sgo.pst_vagas set ${sql(vals)} where id = ${Number(m[1])}`;
        return json({ ok: true, id: Number(m[1]) });
      }
      if (!postoId) return json({ erro: "Posto não informado." }, 400);
      const [r] = await sql`insert into sgo.pst_vagas ${sql({ ...vals, posto_id: postoId })} returning id`;
      return json({ ok: true, id: Number(r!["id"]) });
    }

    /* ---- colaborador novo (entra no cadastro do Facilities) ---- */
    /* ---- Cadastros › Colaboradores: o banco de colaboradores (vem do Omie) e onde cada um está alocado ---- */
    if (metodo === "GET" && rota === "/colaboradores") {
      if (!ver(PERM_COLAB) && !ver(PERM_POSTOS) && !ver(PERM_ESCALA)) return json({ erro: "Sem permissão para Colaboradores." }, 403);
      const colabs = await lerColaboradores(sql);
      const postos = await lerPostos(sql);
      const funcoes = new Map((await lerFuncoes(sql)).map((f) => [f.id, f]));
      const aloc = new Map<number, string[]>();
      for (const p of postos) {
        if (!p.ativo) continue;
        for (const v of p.vagas) for (const id of v.equipe) {
          const l = aloc.get(id) || [];
          l.push(p.cliente + " · " + nomeP(p) + " — " + (funcoes.get(v.funcaoId)?.nome || "função") + (v.rotulo ? " · " + v.rotulo : ""));
          aloc.set(id, l);
        }
      }
      const [ult] = await sql`select max(atualizado_em) m from sgo.parceiros where tags like '%"Colaborador"%' and origem = 'omie'`;
      return json({
        funcoes: (await lerFuncoes(sql)).filter((f) => f.ativo).map((f) => ({ id: f.id, nome: f.nome, hora: f.horaIni && f.horaFim ? f.horaIni + " às " + f.horaFim : "" })),
        podeEditar: usar(PERM_COLAB) || usar(PERM_POSTOS),
        itens: colabs.map((c) => ({ ...c, postos: aloc.get(c.id) || [] })),
        sincronizadoEm: ult?.["m"] ? Number(ult["m"]) : null,
        podeSincronizar: admin || eu.permissoes.includes("cad-parceiros") || eu.permissoes.includes(PERM_COLAB),
      });
    }
    m = /^\/colaboradores\/(\d+)$/.exec(rota);
    if (m && metodo === "PUT") {
      if (!usar(PERM_COLAB) && !usar(PERM_POSTOS)) return json({ erro: "Seu acesso a Colaboradores é só consulta." }, 403);
      const id = Number(m[1]);
      const [p] = await sql`select id from sgo.parceiros where id = ${id} and tags like '%"Colaborador"%'`;
      if (!p) return json({ erro: "Colaborador não encontrado." }, 404);
      const b = await corpo();
      const emAtividade = b["emAtividade"] === true;
      const principal = Number(b["funcaoPrincipal"]) || null;
      const sec = [...new Set((Array.isArray(b["funcoesSec"]) ? (b["funcoesSec"] as unknown[]) : []).map(Number).filter((x) => x && x !== principal))].slice(0, 10);
      if (emAtividade && !principal) return json({ erro: "Escolha a função principal de quem está em atividade." }, 400);
      if (principal || sec.length) {
        const ok = await sql`select id from sgo.pst_funcoes where id in ${sql([...(principal ? [principal] : []), ...sec])}`;
        if (ok.length !== (principal ? 1 : 0) + sec.length) return json({ erro: "Função inválida." }, 400);
      }
      const contatos = lerContatos(b["contatos"]);
      for (const [i, k] of contatos.entries()) {
        const algo = k.nome || k.relacao || k.telefone || k.telefone2 || k.obs;
        if (algo && !k.nome) return json({ erro: `Informe o nome do ${i + 1}º contato.` }, 400);
        if (algo && !k.telefone && !k.telefone2) return json({ erro: `Informe o telefone do ${i + 1}º contato.` }, 400);
      }
      // Guarda na ordem 1º, 2º, 3º, sem buracos.
      const contatosOk = contatos.filter((k) => k.nome);
      await sql`
        insert into sgo.pst_colab (parceiro_id, em_atividade, funcao_principal, funcoes_sec, obs, contatos, alterado_por, alterado_em)
        values (${id}, ${emAtividade}, ${principal}, ${sql.json(sec)}, ${texto(b["obs"], 1000)}, ${sql.json(contatosOk)}, ${por}, now())
        on conflict (parceiro_id) do update set em_atividade = excluded.em_atividade, funcao_principal = excluded.funcao_principal,
          funcoes_sec = excluded.funcoes_sec, obs = excluded.obs, contatos = excluded.contatos,
          alterado_por = excluded.alterado_por, alterado_em = now()`;
      return json({ ok: true });
    }
    if (metodo === "POST" && rota === "/colaboradores") {
      return json({ erro: "Colaborador novo se cadastra no Omie, com a tag Funcionário ou Freelancer. Depois é só sincronizar em Cadastros › Colaboradores." }, 410);
    }
    /* ---- escala do posto no mês ---- */
    if (metodo === "GET" && rota === "/escala") {
      if (!ver(PERM_ESCALA)) return json({ erro: "Sem permissão para Escalas." }, 403);
      const postoId = Number(url.searchParams.get("posto")) || 0;
      const mes = mesValido(url.searchParams.get("mes")) || hojeSP().slice(0, 7);
      if (!postoId) return json({ erro: "Escolha o posto." }, 400);
      const dias = diasDoMes(mes);
      return json({
        mes, dias, lancada: await mesLancado(sql, postoId, mes),
        escala: await lerEscala(sql, postoId, dias[0]!, dias[dias.length - 1]!),
        custos: await lerCustos(sql, postoId, dias[0]!, dias[dias.length - 1]!),
      });
    }

    /* ---- custos extras do posto ---- */
    m = /^\/custos(?:\/(\d+))?$/.exec(rota);
    if (m && (metodo === "POST" || metodo === "PUT" || metodo === "DELETE")) {
      const bloq = semUso(PERM_ESCALA, "Escalas");
      if (bloq) return bloq;
      if (metodo === "DELETE") {
        if (!m[1]) return json({ erro: "Custo não informado." }, 400);
        await sql`delete from sgo.pst_custos where id = ${Number(m[1])}`;
        return json({ ok: true });
      }
      const b = await corpo();
      const postoId = Number(b["postoId"]) || 0;
      const dia = diaValido(b["dia"]);
      const descricao = texto(b["descricao"], 300);
      const custo = numero(b["custo"]);
      const cobrar = b["cobrar"] === true;
      const cobrado = cobrar ? numero(b["cobrado"]) : 0;
      if (!postoId || !dia) return json({ erro: "Informe o posto e a data." }, 400);
      if (!descricao) return json({ erro: "Informe o motivo do custo extra." }, 400);
      if (custo == null || custo < 0) return json({ erro: "Informe o valor de custo." }, 400);
      if (cobrar && (cobrado == null || cobrado <= 0)) return json({ erro: "Informe quanto vai ser cobrado do cliente." }, 400);
      const categoria = CATEGORIAS_CUSTO.some((k) => k.id === b["categoria"]) ? String(b["categoria"]) : "outro";
      const vals = { posto_id: postoId, dia, categoria, descricao, valor_custo: custo, cobrar, valor_cobrado: cobrado ?? 0 };
      if (m[1]) {
        await sql`update sgo.pst_custos set ${sql(vals)}, alterado_por = ${por}, alterado_em = now() where id = ${Number(m[1])}`;
        return json({ ok: true, id: Number(m[1]) });
      }
      const [r] = await sql`insert into sgo.pst_custos ${sql({ ...vals, criado_por: por })} returning id`;
      return json({ ok: true, id: Number(r!["id"]) });
    }
    if (metodo === "POST" && (rota === "/escala/gerar" || rota === "/escala/lancar" || rota === "/escala/reabrir")) {
      const bloq = semUso(PERM_ESCALA, "Escalas");
      if (bloq) return bloq;
      const b = await corpo();
      const postoId = Number(b["posto"]) || 0;
      const mes = mesValido(b["mes"]);
      if (!postoId || !mes) return json({ erro: "Escolha o posto e o mês." }, 400);
      const posto = (await lerPostos(sql)).find((p) => p.id === postoId);
      if (!posto) return json({ erro: "Posto não encontrado." }, 404);
      const lanc = await mesLancado(sql, postoId, mes);
      if (rota === "/escala/reabrir") {
        if (!admin) return json({ erro: "Só o administrador pode desfazer o lançamento." }, 403);
        await sql`delete from sgo.pst_meses where posto_id = ${postoId} and mes = ${mes}`;
        // Sem lançamento, a escala volta a ser uma só: o que foi realizado passa a ser o previsto.
        await sql`update sgo.pst_escala e set prev_id = e.real_id, motivo = null, valor = null from sgo.pst_vagas v
          where e.cob_ini is null and v.id = e.vaga_id and v.posto_id = ${postoId} and to_char(e.dia, 'YYYY-MM') = ${mes}`;
        return json({ ok: true });
      }
      if (lanc) return json({ erro: "A escala de " + mes.slice(5) + "/" + mes.slice(0, 4) + " já foi lançada em " + lanc.em + ". Agora só dá para registrar trocas." }, 409);
      if (rota === "/escala/gerar") {
        const funcoes = new Map((await lerFuncoes(sql)).map((f) => [f.id, f]));
        const n = await gerarMes(sql, posto, funcoes, mes, por, b["soVazios"] === true);
        return json({ ok: true, dias: n });
      }
      const [tem] = await sql`select count(*)::int n from sgo.pst_escala e join sgo.pst_vagas v on v.id = e.vaga_id where v.posto_id = ${postoId} and to_char(e.dia, 'YYYY-MM') = ${mes}`;
      if (!Number(tem?.["n"])) return json({ erro: "Gere a escala do mês antes de lançar." }, 400);
      await sql`insert into sgo.pst_meses (posto_id, mes, lancada_por) values (${postoId}, ${mes}, ${por}) on conflict do nothing`;
      return json({ ok: true });
    }
    if (metodo === "PUT" && rota === "/escala/dia") {
      const bloq = semUso(PERM_ESCALA, "Escalas");
      if (bloq) return bloq;
      const b = await corpo();
      const vagaId = Number(b["vagaId"]) || 0;
      const dia = diaValido(b["dia"]);
      const ate = diaValido(b["ate"]);
      if (!vagaId || !dia) return json({ erro: "Dados inválidos." }, 400);
      if (ate && (ate < dia || diaUtc(ate) - diaUtc(dia) > 62 * DIA)) return json({ erro: "Período inválido (máximo de 2 meses)." }, 400);
      const colaboradorId = b["colaboradorId"] == null || b["colaboradorId"] === "" ? null : Number(b["colaboradorId"]) || null;
      const motivo = MOTIVO_PAGA.has(String(b["motivo"])) ? String(b["motivo"]) : null;
      const cobIni = hora(b["cobIni"]), cobFim = hora(b["cobFim"]);
      if ((b["cobIni"] || b["cobFim"]) && (!cobIni || !cobFim || cobIni === cobFim)) return json({ erro: "Informe o horário da cobertura (início e fim)." }, 400);
      if (cobIni && colaboradorId == null) return json({ erro: "Escolha quem cobriu as horas." }, 400);
      if (cobIni && !motivo) return json({ erro: "Escolha o motivo da cobertura." }, 400);
      let n = 0;
      try {
        n = await registrarTroca(sql, {
          vagaId, dia, ate, colaboradorId, motivo, obs: texto(b["obs"], 500), valor: numero(b["valor"]), por, cobIni, cobFim,
          cobrar: b["cobrar"] === true, valorCobrado: numero(b["valorCobrado"]),
        });
      } catch (e) {
        return json({ erro: (e as Error).message }, 400);
      }
      return json({ ok: true, dias: n });
    }

    /* ---- quem já está em escala num dia, em qualquer posto (para escolher quem cobre uma troca) ----
     * Mês gerado: o que está gravado na escala (na cobertura por horas, quem cobriu e o titular).
     * Mês ainda não gerado: o que a regra da função põe no dia. */
    if (metodo === "GET" && rota === "/ocupados") {
      if (!ver(PERM_ESCALA)) return json({ erro: "Sem permissão para Escalas." }, 403);
      const dia = diaValido(url.searchParams.get("dia"));
      if (!dia) return json({ erro: "Dia inválido." }, 400);
      // o dia anterior e o seguinte entram para o aviso de quem emendaria 24 h de trabalho
      const dias = [isoDe(diaUtc(dia) - DIA), dia, isoDe(diaUtc(dia) + DIA)];
      const [postos, funcs] = await Promise.all([lerPostos(sql), lerFuncoes(sql)]);
      const fmap = new Map(funcs.map((f) => [f.id, f]));
      const rows = await sql`select vaga_id, to_char(dia, 'YYYY-MM-DD') dia, prev_id, real_id, cob_ini, cob_fim from sgo.pst_escala where dia in (${dias[0]}, ${dias[1]}, ${dias[2]})`;
      const grav = new Map(rows.map((r) => [Number(r["vaga_id"]) + "|" + String(r["dia"]), r]));
      const itens: { colab: number; vagaId: number; dia: string; posto: string; funcao: string; horario: string; ini: string; fim: string }[] = [];
      for (const p of postos) {
        if (!p.ativo) continue;
        for (const v of p.vagas) {
          const f = fmap.get(v.funcaoId);
          const hi = f ? f.horaIni : "", hf = f ? f.horaFim : "";
          for (const d of dias) {
            const quem: { c: number; ini: string; fim: string }[] = [];
            const g = grav.get(v.id + "|" + d);
            if (g) {
              const ci = (g["cob_ini"] as string) || "", cf = (g["cob_fim"] as string) || "";
              if (g["real_id"] != null) quem.push({ c: Number(g["real_id"]), ini: ci || hi, fim: ci ? cf : hf });
              // cobertura por horas: o titular fez o resto do turno (conta o turno inteiro dele, para não esconder o aviso)
              if (ci && g["prev_id"] != null) quem.push({ c: Number(g["prev_id"]), ini: hi, fim: hf });
            } else if (f && d >= v.inicio) {
              const pr = previstoDoDia(f as Funcao, v, d);
              if (pr.quem != null) quem.push({ c: pr.quem, ini: hi, fim: hf });
            }
            for (const q of quem) itens.push({ colab: q.c, vagaId: v.id, dia: d, posto: nomeP(p), funcao: f ? f.nome : "", horario: f && hi ? hi + "–" + hf : "", ini: q.ini, fim: q.fim });
          }
        }
      }
      return json({ dia, itens });
    }

    /* ---- visão do dia: quem está em cada posto hoje e amanhã ---- */
    if (metodo === "GET" && rota === "/panorama") {
      if (!ver(PERM_ESCALA)) return json({ erro: "Sem permissão para Escalas." }, 403);
      const dia = diaValido(url.searchParams.get("dia")) || hojeSP();
      const amanha = isoDe(diaUtc(dia) + DIA);
      const rows = await sql`
        select e.vaga_id, to_char(e.dia, 'YYYY-MM-DD') dia, e.prev_id, e.real_id, e.motivo, e.cob_ini, e.cob_fim
        from sgo.pst_escala e join sgo.pst_vagas v on v.id = e.vaga_id and v.ativo
        join sgo.pst_postos pp on pp.id = v.posto_id and pp.excluido_em is null
        where e.dia in (${dia}, ${amanha})`;
      return json({
        dia, amanha,
        itens: rows.map((r) => ({
          vagaId: Number(r["vaga_id"]), dia: String(r["dia"]),
          prev: r["prev_id"] == null ? null : Number(r["prev_id"]), real: r["real_id"] == null ? null : Number(r["real_id"]),
          motivo: (r["motivo"] as string) || "",
          cobIni: (r["cob_ini"] as string) || "", cobFim: (r["cob_fim"] as string) || "",
        })),
      });
    }

    /* ---- fechamento do mês ---- */
    if (metodo === "GET" && rota === "/fechamento") {
      if (!ver(PERM_FECH)) return json({ erro: "Sem permissão para o Fechamento do mês." }, 403);
      const mes = mesValido(url.searchParams.get("mes")) || hojeSP().slice(0, 7);
      const fx = await fechamento(sql, mes, Number(url.searchParams.get("posto")) || null);
      // O fechamento é operacional (o que pagar a quem cobriu). Custos, receita e resultado ficam na Análise financeira.
      return json({
        mes: fx.mes,
        postos: fx.postos.map((p) => ({ id: p["id"], cliente: p["cliente"], nome: p["nome"], lancada: p["lancada"], trocas: p["trocas"], descobertos: p["descobertos"], valor: p["valor"] })),
        trocas: fx.trocas.map((t) => ({ ...t, cobrar: undefined, cobrado: undefined })),
        pessoas: fx.pessoas,
        total: fx.total,
      });
    }

    /* ---- análise financeira (acesso próprio) ---- */
    if (metodo === "GET" && rota === "/financeiro") {
      if (!ver(PERM_FIN)) return json({ erro: "Sem permissão para a Análise financeira dos postos." }, 403);
      const mes = mesValido(url.searchParams.get("mes")) || hojeSP().slice(0, 7);
      return json(await fechamento(sql, mes, Number(url.searchParams.get("posto")) || null));
    }

    return json({ erro: "Não encontrado." }, 404);
  } catch (e) {
    console.error("[sgo] postos de serviço", e);
    return json({ erro: e instanceof Error ? e.message : "Erro inesperado." }, 500);
  }
}
