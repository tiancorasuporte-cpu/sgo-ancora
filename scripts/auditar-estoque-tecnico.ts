/**
 * Auditoria do estoque do técnico (SÓ LEITURA: não grava nada).
 *
 * Uso, na raiz do projeto com o .env de produção:
 *   bun scripts/auditar-estoque-tecnico.ts
 *
 * Mostra:
 *  1. Material sem baixa registrado pelo servidor (tabela estoque_pend): o que o técnico usou e não saiu do estoque dele.
 *  2. OS com check-out/finalizadas com itens do técnico sem nenhuma baixa (confere direto nos lançamentos).
 *  3. Saldos negativos nas equipes do SGO e nas bolsas Assist.
 * Sai com código 1 se encontrar algum problema (útil para agendar e alertar).
 */
import postgres from "postgres";

const sql = postgres({
  host: process.env["PGHOST"],
  port: Number(process.env["PGPORT"] || 5432),
  username: process.env["PGUSER"],
  password: process.env["PGPASSWORD"],
  database: process.env["PGDATABASE"],
  max: 2,
  connection: { search_path: process.env["SGO_SCHEMA"] || "sgo,public" },
  onnotice: () => undefined,
});

const chave = (s: unknown) =>
  String(s ?? "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

let problemas = 0;
const quando = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
console.log(`===== Auditoria do estoque do técnico · ${quando} =====`);

// 1. registrado pelo servidor
const temPend = await sql`SELECT to_regclass('estoque_pend') IS NOT NULL AS ok`;
const pend = temPend[0]?.["ok"]
  ? await sql`SELECT os_num, tecnico, nome, faltou, motivo, local, desde FROM estoque_pend ORDER BY tecnico, os_num, seq`
  : [];
console.log(`\n1) Material sem baixa registrado pelo servidor: ${pend.length}`);
for (const p of pend) {
  console.log(
    `   OS ${p["os_num"]} · ${p["tecnico"]} · ${Number(p["faltou"])} ${p["nome"]} · ${p["motivo"]}${p["local"] ? " · " + p["local"] : ""}`,
  );
}
problemas += pend.length;

// 2. conferência direta: itens do técnico em OS com check-out/finalizadas sem baixa completa
const oss = await sql`SELECT id, stage, dados FROM ordens_servico WHERE stage >= 5`;
const faltando: string[] = [];
for (const r of oss) {
  type Item = { st?: string; origem?: string; nome?: string; qtd?: string };
  let c: { stage?: number; co?: unknown; num?: string; tecnico?: string; itens?: Item[] };
  try {
    c = JSON.parse(String(r["dados"]));
  } catch {
    continue;
  }
  const s = Number(c.stage ?? r["stage"]);
  if (!(s >= 6 || (s === 5 && c.co))) continue;
  const ex = (c.itens || []).filter((i) => i && i.st === "extra" && i.origem !== "empresa");
  if (!ex.length) continue;
  const id = String(r["id"]);
  const eqm =
    await sql`SELECT p.descricao AS n, SUM(CASE WHEN m.para = 'cliente' THEN m.qtd ELSE -m.qtd END) AS q
    FROM estoque_mov m JOIN produtos p ON p.id = m.produto_id
    WHERE m.os_id = ${id} AND ((m.de LIKE 'eq:%' AND m.para = 'cliente') OR (m.de = 'cliente' AND m.para LIKE 'eq:%')) GROUP BY p.descricao`;
  const bm =
    await sql`SELECT ts.nome AS n, SUM(CASE WHEN m.tipo = 'uso_os' THEN m.quantidade ELSE -m.quantidade END) AS q
    FROM public.team_stock_moves m LEFT JOIN public.team_stock ts ON ts.team_id = m.team_id AND ts.product_id = m.product_id
    WHERE m.sgo_os_id = ${id} GROUP BY ts.nome`;
  const feito: Record<string, number> = {};
  for (const x of [...eqm, ...bm])
    feito[chave(x["n"])] = (feito[chave(x["n"])] || 0) + Number(x["q"]);
  const quer: Record<string, { nome: string; q: number }> = {};
  for (const i of ex) {
    const k = chave(i.nome);
    const atual = quer[k] || { nome: String(i.nome || ""), q: 0 };
    atual.q += parseInt(String(i.qtd), 10) || 1;
    quer[k] = atual;
  }
  for (const [k, v] of Object.entries(quer)) {
    const f = feito[k] || 0;
    if (f + 1e-3 < v.q)
      faltando.push(`   OS ${c.num} · ${c.tecnico} · ${v.nome}: usou ${v.q}, baixado ${f}`);
  }
}
console.log(
  `\n2) Itens do técnico sem baixa completa em OS com check-out/finalizadas: ${faltando.length}`,
);
for (const l of faltando) console.log(l);
problemas += faltando.length;

// 3. saldos negativos
const negEq = await sql`SELECT x.l AS local, e.nome AS equipe, p.descricao, SUM(x.q) AS saldo FROM (
    SELECT para AS l, produto_id, qtd AS q FROM estoque_mov UNION ALL SELECT de, produto_id, -qtd FROM estoque_mov) x
  LEFT JOIN produtos p ON p.id = x.produto_id
  LEFT JOIN equipes_tecnicas e ON 'eq:' || e.id = x.l
  WHERE x.l LIKE 'eq:%' GROUP BY x.l, e.nome, p.descricao HAVING SUM(x.q) < -0.0005 ORDER BY 1, 3`;
const negBolsa = await sql`SELECT t.name AS equipe, ts.nome, ts.quantidade FROM public.team_stock ts
  LEFT JOIN public.assist_teams t ON t.id = ts.team_id WHERE ts.quantidade < 0 ORDER BY 1, 2`;
console.log(
  `\n3) Saldos negativos · equipes do SGO: ${negEq.length} · bolsas Assist: ${negBolsa.length}`,
);
for (const n of negEq)
  console.log(`   equipe ${n["equipe"] || n["local"]} · ${n["descricao"]} · ${Number(n["saldo"])}`);
for (const n of negBolsa)
  console.log(`   bolsa ${n["equipe"]} · ${n["nome"]} · ${Number(n["quantidade"])}`);
problemas += negEq.length + negBolsa.length;

console.log(
  problemas ? `\nResultado: ${problemas} ponto(s) para conferir.` : "\nResultado: tudo certo.",
);
await sql.end();
process.exit(problemas ? 1 : 0);
