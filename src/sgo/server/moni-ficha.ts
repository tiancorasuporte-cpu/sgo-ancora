/**
 * SGO Âncora — Monitoramento › Contas monitoradas: lista de todas as contas do Moni e a ficha técnica de cada uma.
 *
 * O Moni é SÓ LIDO. A lista vem do espelho local (public.moni_contas, atualizado pela sincronização);
 * a ficha é lida na hora no Moni. Senhas, palavra-chave e contrassenha NÃO são lidas.
 */
import "@tanstack/react-start/server-only";

import { sgoSql } from "./d1";

type Linha = Record<string, unknown>;
type Eu = { login: string; perfil: string; permissoes: string[] };

const TIPO: Record<number, string> = { 1: "Residencial", 2: "Comercial", 3: "Industrial", 4: "Patrimônio público", 5: "Veraneio", 6: "Condomínio", 7: "Cooperativa", 8: "Igreja" };

function json(d: unknown, status = 200) {
  return Response.json(d, { status, headers: { "cache-control": "no-store" } });
}
function txt(v: unknown) {
  const s = String(v ?? "").trim();
  return s || null;
}
/** "27/11/2026 23:43:01:198" -> "27/11/2026 23:43" ("…00:00" vira só a data). */
function dataMoni(v: unknown) {
  const m = /^(\d{2}\/\d{2}\/\d{4})(?:\s+(\d{2}:\d{2}))?/.exec(String(v ?? ""));
  if (!m) return null;
  return m[2] && m[2] !== "00:00" ? `${m[1]} ${m[2]}` : m[1]!;
}
function fone(ddd: unknown, num: unknown, ramal?: unknown) {
  const n = String(num ?? "").replace(/\D/g, "");
  if (!n || n === "0") return null;
  const d = String(ddd ?? "").replace(/\D/g, "");
  const f = n.length === 9 ? n.replace(/^(\d{5})(\d{4})$/, "$1-$2") : n.length === 8 ? n.replace(/^(\d{4})(\d{4})$/, "$1-$2") : n;
  const r = Number(ramal ?? 0) > 0 ? ` r. ${ramal}` : "";
  return (d && d !== "0" ? `(${d}) ` : "") + f + r;
}
function doc(v: unknown, tam: 11 | 14) {
  const d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!d) return null;
  const p = d.padStart(tam, "0");
  return tam === 11 ? p.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : p.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}
function sim(v: unknown) {
  return Number(v ?? 0) === 1;
}

async function ler(comando: string): Promise<Linha[]> {
  const { moniLerDados } = await import("@/server/moni/client");
  const rows = (await moniLerDados(comando)) as Linha[];
  const erro = rows[0] && (rows[0]["Erro"] ?? rows[0]["erro"]);
  if (erro) throw new Error("Moni: " + String(erro));
  return rows;
}

/** Lista local (todas as empresas do Moni). */
export async function listarContasMoni() {
  const sql = sgoSql();
  const [contas, empresas, ult] = await Promise.all([
    sql`select empresa, codigo, segundo_codigo, particao, nome, razao_social, documento, tipo, suspenso, cancelado, data_cadastro, endereco, bairro, cidade from public.moni_contas where excluido_em is null`,
    sql`select codigo, nome from sgo.moni_empresas order by codigo`,
    sql`select max(synced_at) moni from public.moni_contas`,
  ]);
  const nomeEmp = new Map(empresas.map((e) => [Number(e["codigo"]), String(e["nome"])]));
  return {
    empresas: empresas.map((e) => ({ codigo: Number(e["codigo"]), nome: String(e["nome"]) })),
    sincronizado: ult[0]?.["moni"] ?? null,
    agenda: await (await import("./moni-contas")).infoAtualizacoes(),
    itens: contas.map((c) => ({
      empresa: Number(c["empresa"]),
      empresaNome: nomeEmp.get(Number(c["empresa"])) ?? `Empresa ${c["empresa"]}`,
      codigo: Number(c["codigo"]),
      conta: (c["segundo_codigo"] as string) || String(c["codigo"]),
      particao: (c["particao"] as string) || null,
      nome: c["nome"],
      razao: c["razao_social"] || null,
      doc: c["documento"] || null,
      tipo: c["tipo"] == null ? null : TIPO[Number(c["tipo"])] ?? `Tipo ${c["tipo"]}`,
      suspensa: !!c["suspenso"],
      cancelada: !!c["cancelado"],
      cadastro: c["data_cadastro"] ? new Date(c["data_cadastro"] as string).toISOString().slice(0, 10) : null,
      endereco: [c["endereco"], c["bairro"]].filter(Boolean).join(" · ") || null,
      cidade: c["cidade"] || null,
    })),
  };
}

/** Ficha técnica de uma conta, lida na hora no Moni (só SELECT). */
export async function fichaConta(codigo: number) {
  if (!Number.isInteger(codigo) || codigo <= 0) throw new Error("Conta inválida.");
  const [c] = await ler(
    `SELECT C.CODIGO, C.SEGUNDOCODIGO, C.PARTICAO, C.TEMPARTICAO, C.NOME, C.TIPO, C.RAZAOSOCIAL, C.KMPREVISTO, C.ENDERECO, C.NUMERO, C.COMPLEMENTO, C.BAIRRO, C.CEP,
       C.RG, C.CPF, C.CGC, C.INSCRICAO, C.EMPRESA, C.CONTATO, C.EMAIL, C.DATACADASTRO, C.CANCELADO, C.DATACANCELAMENTO, C.SUSPENSO, C.SUSPENSAOEM, C.MODOTESTE, C.MODOTESTEEM,
       C.LATITUDE, C.LONGITUDE, C.CODIGOCENTRAL, C.SIMCARD, C.SIMCARD2, C.DDDPAINEL, C.TELEFONEPAINEL, C.CORTESIA,
       CI.DESCRICAO AS CIDADE, CI.UF AS UF, R.DESCRICAO AS REGIAO, E.NOME AS EMPRESANOME
     FROM Clientes C
     LEFT JOIN Cidades CI ON CI.CODIGO = C.CODIGOCIDADE
     LEFT JOIN CidadesRegioes R ON R.CODIGOCIDADE = C.CODIGOCIDADE AND R.CODIGO = C.CODIGOREGIAO
     LEFT JOIN Empresas E ON E.CODIGO = C.EMPRESA
     WHERE C.CODIGO = ${codigo}`,
  );
  if (!c) throw new Error("Conta não encontrada no Moni.");
  const [tel, set, zon, prov, usu, ult, vias, disp, obs] = await Promise.all([
    ler(`SELECT ORDEM, DDD, TELEFONE, RAMAL FROM ClientesTelefones WHERE CLIENTE = ${codigo} ORDER BY ORDEM, CODIGO`),
    ler(`SELECT S.SETOR, S.DESCRICAO, E.DESCRICAO AS EQUIP FROM ClientesSetores S LEFT JOIN Equipamentos E ON E.CODIGO = S.EQUIPAMENTO WHERE S.CLIENTE = ${codigo} ORDER BY S.SETOR`),
    ler(`SELECT CODIGO, DESCRICAO FROM ClientesZonas WHERE CLIENTE = ${codigo} ORDER BY CODIGO`),
    ler(`SELECT ORDEM, CODIGO, NOME, DDD, TELEFONE, RAMAL, DDDCELULAR, CELULAR, EMAIL, LOCAL, OBSERVACAO FROM ClientesProvidencias WHERE CLIENTE = ${codigo} ORDER BY ORDEM, CODIGO`),
    ler(`SELECT NUMERO, NOME, DDD, TELEFONE, DDDCELULAR, CELULAR, OBSERVACAO FROM ClientesUsuarios WHERE CLIENTE = ${codigo} ORDER BY NUMERO`),
    ler(`SELECT PRIMEIRAOCORRENCIA, ULTIMAOCORRENCIA, ULTIMOTESTEAUTOMATICO, ULTIMODISPARO, ALARMELIGADO, ULTIMOOPENCLOSE FROM ClientesUltEventos WHERE CLIENTE = ${codigo}`),
    ler(`SELECT CODIGO, ORIGEM, RECEPTOR, TIPOCONEXAO, ULTIMOEVENTO FROM ClientesViasComunicacao WHERE CLIENTE = ${codigo} ORDER BY CODIGO`),
    ler(`SELECT CODIGO, DESCRICAO, IP1, PORTA1, STATUS FROM ClientesDispositivosConexao WHERE CLIENTE = ${codigo} ORDER BY CODIGO`),
    ler(`SELECT INFORMACOES, DETALHES FROM Clientes WHERE CODIGO = ${codigo}`).catch(() => [] as Linha[]),
  ]);
  const u = ult[0] ?? {};
  const lat = Number(String(c["LATITUDE"] ?? "").replace(",", ".")), lng = Number(String(c["LONGITUDE"] ?? "").replace(",", "."));
  return {
    principal: {
      codigo: Number(c["CODIGO"]),
      conta: txt(c["SEGUNDOCODIGO"]) ?? String(c["CODIGO"]),
      particao: txt(c["PARTICAO"]),
      nome: txt(c["NOME"]),
      tipo: c["TIPO"] == null ? null : TIPO[Number(c["TIPO"])] ?? `Tipo ${c["TIPO"]}`,
      razao: txt(c["RAZAOSOCIAL"]),
      kmPrevisto: Number(c["KMPREVISTO"] ?? 0) || null,
      endereco: txt(c["ENDERECO"]), numero: txt(c["NUMERO"]), complemento: txt(c["COMPLEMENTO"]), bairro: txt(c["BAIRRO"]),
      cep: c["CEP"] ? String(c["CEP"]).padStart(8, "0").replace(/^(\d{5})(\d{3})$/, "$1-$2") : null,
      cidade: [txt(c["CIDADE"]), txt(c["UF"])].filter(Boolean).join(" - ") || null,
      regiao: txt(c["REGIAO"]),
      rg: txt(c["RG"]), cpf: doc(c["CPF"], 11), cnpj: doc(c["CGC"], 14), ie: txt(c["INSCRICAO"]),
      empresa: Number(c["EMPRESA"]), empresaNome: txt(c["EMPRESANOME"]),
      contato: txt(c["CONTATO"]), email: txt(c["EMAIL"]),
      cadastro: dataMoni(c["DATACADASTRO"]),
      cancelada: sim(c["CANCELADO"]), canceladaEm: dataMoni(c["DATACANCELAMENTO"]),
      suspensa: sim(c["SUSPENSO"]), suspensaEm: dataMoni(c["SUSPENSAOEM"]),
      modoTeste: sim(c["MODOTESTE"]), modoTesteEm: dataMoni(c["MODOTESTEEM"]),
      cortesia: sim(c["CORTESIA"]),
      mapa: Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) ? { lat, lng } : null,
      central: c["CODIGOCENTRAL"] == null ? null : Number(c["CODIGOCENTRAL"]),
      simcard: [txt(c["SIMCARD"]), txt(c["SIMCARD2"])].filter(Boolean),
      fonePainel: fone(c["DDDPAINEL"], c["TELEFONEPAINEL"]),
      informacoes: txt(obs[0]?.["INFORMACOES"]), detalhes: txt(obs[0]?.["DETALHES"]),
    },
    telefones: tel.map((t) => fone(t["DDD"], t["TELEFONE"], t["RAMAL"])).filter(Boolean),
    alarme: {
      ligado: u["ALARMELIGADO"] == null ? null : sim(u["ALARMELIGADO"]),
      ultimoEvento: dataMoni(u["ULTIMAOCORRENCIA"]),
      primeiroEvento: dataMoni(u["PRIMEIRAOCORRENCIA"]),
      ultimoDisparo: dataMoni(u["ULTIMODISPARO"]),
      ultimoTeste: dataMoni(u["ULTIMOTESTEAUTOMATICO"]),
      ultimoArmeDesarme: dataMoni(u["ULTIMOOPENCLOSE"]),
    },
    setores: set.map((s) => ({ setor: Number(s["SETOR"]), descricao: txt(s["DESCRICAO"]), equipamento: txt(s["EQUIP"]) })),
    zonas: zon.map((z) => ({ codigo: Number(z["CODIGO"]), descricao: txt(z["DESCRICAO"]) })),
    providencias: prov.map((p) => ({
      nome: txt(p["NOME"]), telefone: fone(p["DDD"], p["TELEFONE"], p["RAMAL"]), celular: fone(p["DDDCELULAR"], p["CELULAR"]),
      email: txt(p["EMAIL"]), local: txt(p["LOCAL"]), obs: txt(p["OBSERVACAO"]),
    })),
    usuarios: usu.map((x) => ({ numero: Number(x["NUMERO"]), nome: txt(x["NOME"]), telefone: fone(x["DDD"], x["TELEFONE"]), celular: fone(x["DDDCELULAR"], x["CELULAR"]), obs: txt(x["OBSERVACAO"]) })),
    vias: vias.map((v) => ({ codigo: Number(v["CODIGO"]), origem: v["ORIGEM"] ?? null, receptor: v["RECEPTOR"] ?? null, tipo: v["TIPOCONEXAO"] ?? null, ultimoEvento: dataMoni(v["ULTIMOEVENTO"]) })),
    dispositivos: disp.map((d) => ({ codigo: Number(d["CODIGO"]), descricao: txt(d["DESCRICAO"]), ip: txt(d["IP1"]) ? `${d["IP1"]}${Number(d["PORTA1"] ?? 0) ? ":" + d["PORTA1"] : ""}` : null, status: d["STATUS"] ?? null })),
    lidoEm: new Date().toISOString(),
  };
}

/** Números do monitoramento para o Painel (espelho local do Moni + vínculos com contratos). */
export async function resumoMoni() {
  const sql = sgoSql();
  const prop = String(process.env["MONI_EMPRESAS_PROPRIAS"] || "1,3").split(/[,; ]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  const [r] = await sql`
    select
      count(*) filter (where (not m.cancelado and m.excluido_em is null))::int ativas,
      count(*) filter (where (not m.cancelado and m.excluido_em is null) and m.empresa = any(${prop}::int[]))::int proprias,
      count(*) filter (where (not m.cancelado and m.excluido_em is null) and m.suspenso)::int suspensas,
      count(*) filter (where (not m.cancelado and m.excluido_em is null) and v.id is null)::int sem_contrato,
      count(*) filter (where (not m.cancelado and m.excluido_em is null) and v.id is null and m.data_cadastro >= current_date - 30)::int novas_sem_contrato,
      count(distinct m.empresa) filter (where (not m.cancelado and m.excluido_em is null))::int empresas,
      max(m.synced_at) atualizado
    from public.moni_contas m
    left join sgo.moni_conta_vinculos v on v.empresa = m.empresa and v.conta = m.codigo and v.fim is null`;
  return {
    ativas: Number(r?.["ativas"] ?? 0), proprias: Number(r?.["proprias"] ?? 0), suspensas: Number(r?.["suspensas"] ?? 0),
    semContrato: Number(r?.["sem_contrato"] ?? 0), novasSemContrato: Number(r?.["novas_sem_contrato"] ?? 0),
    empresas: Number(r?.["empresas"] ?? 0), atualizado: r?.["atualizado"] ?? null,
  };
}

// ---------------------------------------------------------------- contas para ticket / OS
type ContaCurta = {
  empresa: number; empresaNome: string; codigo: number; conta: string; particao: string | null;
  nome: string; documento: string | null; endereco: string | null; bairro: string | null; cidade: string | null;
  enderecoCompleto: string; motivo?: string;
};
function curta(r: Linha, motivo?: string): ContaCurta {
  const end = [r["endereco"], r["bairro"], r["cidade"]].map((x) => String(x ?? "").trim()).filter(Boolean).join(" · ");
  return {
    empresa: Number(r["empresa"]), empresaNome: String(r["empresa_nome"] ?? `Empresa ${r["empresa"]}`),
    codigo: Number(r["codigo"]), conta: (r["segundo_codigo"] as string) || String(r["codigo"]), particao: (r["particao"] as string) || null,
    nome: String(r["nome"] ?? ""), documento: (r["documento"] as string) || null,
    endereco: (r["endereco"] as string) || null, bairro: (r["bairro"] as string) || null, cidade: (r["cidade"] as string) || null,
    enderecoCompleto: end, ...(motivo ? { motivo } : {}),
  };
}

/** Contas do Moni (não canceladas) ligadas a um cliente: pelo dono definido, pelo CPF/CNPJ ou pelo nome igual. */
export async function contasDoCliente(parceiroId: number | null, docIn: string, nome: string) {
  const sql = sgoSql();
  let doc = docIn.replace(/\D/g, "");
  if (!doc && parceiroId) {
    const [p] = await sql`select documento from sgo.parceiros where id = ${parceiroId}`;
    doc = String(p?.["documento"] ?? "").replace(/\D/g, "");
  }
  if (doc.length !== 11 && doc.length !== 14) doc = "";
  const n = nome.trim().toUpperCase();
  const rows = await sql`
    select m.*, e.nome empresa_nome,
      case when d.parceiro_id is not null then 'dono' when ${doc} <> '' and m.documento = ${doc} then 'cpf' else 'nome' end motivo
    from public.moni_contas m
    left join sgo.moni_empresas e on e.codigo = m.empresa
    left join sgo.moni_conta_dono d on d.empresa = m.empresa and d.conta = m.codigo and d.parceiro_id = ${parceiroId ?? -1}
    where (not m.cancelado and m.excluido_em is null) and (
      d.parceiro_id is not null
      or (${doc} <> '' and m.documento = ${doc})
      or (${n.length >= 4} and (upper(trim(m.nome)) = ${n} or upper(trim(coalesce(m.razao_social,''))) = ${n}))
    )
    order by m.empresa, m.segundo_codigo nulls last, m.codigo
    limit 50`;
  return rows.map((r) => curta(r, String(r["motivo"])));
}

/** Busca livre de conta (código da conta no Moni ou nome), para quando o cliente não está ligado. */
export async function buscarContasMoni(q: string) {
  const sql = sgoSql();
  const t = q.trim();
  if (t.length < 2) return [];
  const so = /^\d{1,6}$/.test(t);
  const rows = await sql`
    select m.*, e.nome empresa_nome from public.moni_contas m
    left join sgo.moni_empresas e on e.codigo = m.empresa
    where (not m.cancelado and m.excluido_em is null) and (
      (${so} and (m.segundo_codigo = ${t.padStart(4, "0")} or m.segundo_codigo = ${t} or m.codigo::text = ${t}))
      or m.nome ilike ${"%" + t + "%"} or coalesce(m.razao_social,'') ilike ${"%" + t + "%"} or coalesce(m.endereco,'') ilike ${"%" + t + "%"}
    )
    order by (m.segundo_codigo = ${t.padStart(4, "0")}) desc, m.empresa, m.nome
    limit 25`;
  return rows.map((r) => curta(r));
}

export async function atenderMoniFicha(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/moni-ficha")) return null;
  const { usuarioSgo, ehAdminSgo } = await import("./sessao");
  const eu = (await usuarioSgo(request)) as Eu | null;
  if (!eu) return json({ erro: "Faça login para continuar." }, 401);
  const rota = url.pathname.slice("/api/moni-ficha".length) || "/";
  // Resumo para o Painel (só contagens): qualquer usuário logado.
  if (request.method === "GET" && rota === "/resumo") {
    try {
      return json(await resumoMoni());
    } catch (e) {
      console.error("[sgo] moni-ficha resumo", e);
      return json({ erro: "Falha ao ler o resumo do Moni." }, 500);
    }
  }
  // Fechamento da OS de conectar: empresas do Moni e a conta pelo número (qualquer usuário logado).
  if (request.method === "GET" && (rota === "/empresas" || rota === "/achar")) {
    try {
      const sql = sgoSql();
      if (rota === "/empresas") {
        const r = await sql`select codigo, nome from sgo.moni_empresas order by codigo`;
        return json({ itens: r.map((e) => ({ codigo: Number(e["codigo"]), nome: String(e["nome"]) })) });
      }
      const emp = Number(url.searchParams.get("empresa") || 0), t = (url.searchParams.get("conta") ?? "").trim();
      if (!emp || !t) return json({ conta: null });
      const r = await sql`
        select m.*, e.nome empresa_nome from public.moni_contas m left join sgo.moni_empresas e on e.codigo = m.empresa
        where m.empresa = ${emp} and (m.segundo_codigo = ${t} or m.segundo_codigo = ${t.padStart(4, "0")})
        order by m.cancelado nulls first limit 1`;
      return json({ conta: r[0] ? { ...curta(r[0]), cancelada: !!r[0]["cancelado"] } : null });
    } catch (e) {
      console.error("[sgo] moni-ficha empresas", e);
      return json({ erro: "Falha ao ler o Moni." }, 500);
    }
  }
  // Ticket e OS: qualquer usuário logado pode ver as contas do cliente (só nome, conta e endereço).
  if (request.method === "GET" && (rota === "/do-cliente" || rota === "/buscar")) {
    try {
      if (rota === "/buscar") return json({ itens: await buscarContasMoni(url.searchParams.get("q") ?? "") });
      const pid = Number(url.searchParams.get("parceiro") || 0);
      return json({ itens: await contasDoCliente(Number.isFinite(pid) && pid > 0 ? pid : null, url.searchParams.get("doc") ?? "", url.searchParams.get("nome") ?? "") });
    } catch (e) {
      console.error("[sgo] moni-ficha contas", e);
      return json({ erro: e instanceof Error ? e.message : "Falha ao buscar contas." }, 500);
    }
  }
  // OS em teste (Quadro de OS): só os setores da conta, para marcar o que está em teste. Qualquer usuário logado.
  if (request.method === "GET" && rota === "/setores") {
    try {
      const codigo = Number(url.searchParams.get("codigo"));
      if (!Number.isInteger(codigo) || codigo <= 0) return json({ erro: "Conta inválida." }, 400);
      const set = await ler(
        `SELECT S.SETOR, S.DESCRICAO, E.DESCRICAO AS EQUIP FROM ClientesSetores S LEFT JOIN Equipamentos E ON E.CODIGO = S.EQUIPAMENTO WHERE S.CLIENTE = ${codigo} ORDER BY S.SETOR`,
      );
      return json({ setores: set.map((s) => ({ setor: Number(s["SETOR"]), descricao: txt(s["DESCRICAO"]), equipamento: txt(s["EQUIP"]) })) });
    } catch (e) {
      console.error("[sgo] moni-ficha setores", e);
      return json({ erro: e instanceof Error ? e.message : "Falha ao ler os setores no Moni." }, 500);
    }
  }
  // Ficha de uma conta: Admin, mon-contas, ou técnico no app de campo (setores / usuários / providências na OS).
  if (request.method === "GET" && rota === "/conta") {
    if (!ehAdminSgo(eu as never) && !eu.permissoes.includes("mon-contas") && eu.perfil !== "tecnico") {
      return json({ erro: "Sem permissão para Contas monitoradas." }, 403);
    }
    try {
      return json(await fichaConta(Number(url.searchParams.get("codigo"))));
    } catch (e) {
      console.error("[sgo] moni-ficha conta", e);
      return json({ erro: e instanceof Error ? e.message : "Falha ao ler o Moni." }, 500);
    }
  }
  if (!ehAdminSgo(eu as never) && !eu.permissoes.includes("mon-contas")) return json({ erro: "Sem permissão para Contas monitoradas." }, 403);
  try {
    if (request.method === "GET" && rota === "/") return json(await listarContasMoni());
    if (request.method === "POST" && rota === "/sincronizar") {
      if (request.headers.get("x-sgo") !== "1") return json({ erro: "Requisição recusada." }, 403);
      const { sincronizarMoni } = await import("./moni-contas");
      return json(await sincronizarMoni());
    }
    return json({ erro: "Não encontrado." }, 404);
  } catch (e) {
    console.error("[sgo] moni-ficha", e);
    return json({ erro: e instanceof Error ? e.message : "Falha ao ler o Moni." }, 500);
  }
}
