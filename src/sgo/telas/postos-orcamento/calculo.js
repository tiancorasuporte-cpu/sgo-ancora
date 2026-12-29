/**
 * Orçamento de postos (3 passos) — cálculo único, usado pela tela, pelo servidor, pelos PDFs e pelo Excel.
 * Modelo: planilhas HBA corrigidas para cliente privado, Lucro Real, 2027.
 * Na tela este arquivo entra como texto (sem os "export"); no servidor é importado normalmente.
 */
export const POSTO_HORARIOS = {
  com: { nome: "Comercial", dica: "Seg. a sexta, 1 pessoa", longo: "Horário comercial, segunda a sexta-feira", turnos: ["com"], n: 1 },
  dia: { nome: "12h de dia", dica: "Todo dia, 2 pessoas", longo: "12 horas diurnas, todos os dias (escala 12x36)", turnos: ["dia"], n: 2 },
  noi: { nome: "12h à noite", dica: "Todo dia, 2 pessoas", longo: "12 horas noturnas, todos os dias (escala 12x36)", turnos: ["noi"], n: 2 },
  h24: { nome: "24 horas", dica: "Todo dia, 4 pessoas", longo: "24 horas, todos os dias (escala 12x36)", turnos: ["dia", "noi"], n: 4 },
  hora: { nome: "Por hora", dica: "Você escolhe dias e horário", longo: "Por hora", turnos: ["hora"], n: 1 },
};
export const POSTO_TURNOS = { com: "Horário comercial", dia: "Turno do dia", noi: "Turno da noite", hora: "Por hora" };

/** Quem cobre o posto por hora. */
export const POSTO_COBRE = {
  reg: { nome: "Registrado por hora", dica: "Horas, descanso semanal e encargos" },
  he: { nome: "Hora extra", dica: "Funcionário da casa" },
  free: { nome: "Freelancer", dica: "Valor combinado" },
};
/** Campos a mais do posto por hora. dd: dias (0 = domingo); dom: domingo com adicional; bn: benefícios inteiros; vu: valor do freelancer por dia. */
export const POSTO_HORA_PADRAO = { dd: [1, 2, 3, 4, 5], de: "18:00", ate: "22:00", qc: "reg", dom: 1, bn: 1, vh: null, vu: 0 };

/** Regras gerais: [chave, rótulo, tipo (pct, num, cur), grupo]. */
export const POSTO_CAMPOS_G = [
  ["di", "Despesas indiretas", "pct", "regras"],
  ["mm", "Margem mínima sem liberação", "pct", "regras"],
  ["mg", "Margem inicial do orçamento", "pct", "regras"],
  ["iss", "ISS inicial do orçamento", "pct", "regras"],
  ["cbs", "CBS e IBS", "pct", "regras"],
  ["min", "Salário mínimo", "cur", "regras"],
  ["not", "Adicional noturno", "pct", "encargos"],
  ["div", "Divisor de horas", "num", "encargos"],
  ["hn", "Horas noturnas por mês", "num", "encargos"],
  ["dm", "Dias por mês, posto 12x36", "num", "encargos"],
  ["dc", "Dias por mês, comercial", "num", "encargos"],
  ["hx", "Posto por hora: adicional de hora extra", "pct", "encargos"],
  ["hd", "Posto por hora: adicional de domingo", "pct", "encargos"],
  ["dsr", "Posto por hora: descanso semanal", "pct", "encargos"],
  ["hm", "Posto por hora: mínimo de horas por dia", "num", "encargos"],
  ["fi", "INSS sobre freelancer", "pct", "encargos"],
  ["fgts", "FGTS", "pct", "encargos"],
  ["inss", "INSS, RAT e terceiros", "pct", "encargos"],
  ["multa", "Multa do FGTS", "pct", "encargos"],
  ["ir", "IRPJ sobre a margem", "pct", "encargos"],
  ["cs", "CSLL sobre a margem", "pct", "encargos"],
];
/** Convenção de cada função. */
export const POSTO_CAMPOS_F = [
  ["sal", "Salário base", "cur"],
  ["gr", "Gratificação", "pct"],
  ["per", "Periculosidade", "pct"],
  ["he", "Adicional da hora do intervalo", "pct"],
  ["cesta", "Cesta básica por pessoa", "cur"],
  ["saude", "Saúde ocupacional por pessoa", "cur"],
  ["seguro", "Seguro de vida por pessoa", "cur"],
  ["ppr", "PPR por ano, por pessoa", "cur"],
  ["pre", "Prêmio de assiduidade por pessoa", "cur"],
  ["vr", "Vale-refeição por dia", "cur"],
  ["cur", "Curso a cada 2 anos, por pessoa", "cur"],
  ["ud", "Uniforme por mês, turno do dia", "cur"],
  ["un", "Uniforme por mês, turno da noite", "cur"],
  ["moto", "Veículo por posto, por mês", "cur"],
];
export const POSTO_PADRAO = {
  G: { di: 12, mm: 10, mg: 13.35, iss: 3, cbs: 10.5, min: 1743, not: 20, div: 210, hn: 213.15, dm: 30.44, dc: 22, hx: 60, hd: 100, dsr: 16.67, hm: 4, fi: 20, fgts: 8, inss: 28.8, multa: 40, ir: 25, cs: 9 },
  F: {
    porteiro: { nome: "Porteiro", sal: 2162.6, gr: 0, per: 0, he: 50, cesta: 151.91, saude: 40.88, seguro: 33.43, ppr: 356.39, pre: 315, vr: 21.8, cur: 0, ud: 278.42, un: 300.91, moto: 0 },
    recepcionista: { nome: "Recepcionista", sal: 1995.25, gr: 0, per: 0, he: 50, cesta: 151.91, saude: 40.88, seguro: 33.43, ppr: 356.39, pre: 315, vr: 21.8, cur: 0, ud: 124.21, un: 124.21, moto: 0 },
    vigilante: { nome: "Vigilante", sal: 2271.74, gr: 10, per: 30, he: 60, cesta: 208.45, saude: 24.27, seguro: 33.88, ppr: 567.94, pre: 0, vr: 34.75, cur: 814, ud: 373.69, un: 405.78, moto: 0 },
    ronda: { nome: "Vigilante com ronda", sal: 2271.74, gr: 10, per: 30, he: 60, cesta: 208.45, saude: 24.27, seguro: 33.88, ppr: 567.94, pre: 0, vr: 34.75, cur: 814, ud: 402.51, un: 434.59, moto: 960.51 },
  },
};

export function postoR2(v) {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}
/** Convenção da função com os ajustes feitos neste orçamento (salário, gratificação, veículo). */
export function postoFuncao(dados, par, f) {
  return Object.assign({}, par.F[f], (dados.A || {})[f] || {});
}
const postoMin = (s) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3)) : NaN);
/** Horas do início ao fim (passa da meia-noite se o fim for menor) e quantas caem entre 22h e 5h. */
export function postoJanela(p) {
  const a = postoMin(p.de), z = postoMin(p.ate), b = z > a ? z : z + 1440;
  const cruza = (i, f) => Math.max(0, Math.min(b, f) - Math.max(a, i));
  return { dur: (b - a) / 60, not: (cruza(-120, 300) + cruza(1320, 1740) + cruza(2760, 3180)) / 60 };
}
function postoDias(dd) {
  const nomes = ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."], L = [1, 2, 3, 4, 5, 6, 0].filter((d) => dd.includes(d));
  if (L.length === 7) return "todos os dias";
  if (L.length === 1) return ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][L[0]];
  const pos = (d) => (d + 6) % 7;
  if (L.length > 2 && pos(L[L.length - 1]) - pos(L[0]) === L.length - 1) return nomes[L[0]] + " a " + nomes[L[L.length - 1]];
  return L.slice(0, -1).map((d) => nomes[d]).join(", ") + " e " + nomes[L[L.length - 1]];
}
/** Nome e descrição do horário de um posto. No posto por hora saem dos dias e horas escolhidos. */
export function postoHorario(p) {
  if (p.h !== "hora") return POSTO_HORARIOS[p.h] || { nome: "", dica: "", longo: "", turnos: [], n: 0 };
  const hh = (s) => String(Number(String(s).slice(0, 2))) + "h" + (String(s).slice(3) === "00" ? "" : String(s).slice(3));
  const nome = "Por hora, " + postoDias(p.dd || []) + ", " + hh(p.de) + " às " + hh(p.ate);
  return Object.assign({}, POSTO_HORARIOS.hora, { nome, longo: nome });
}
/** Encargos e provisões sobre r.base, iguais para todo empregado registrado. */
function postoEncargos(r, G) {
  r.fgts = (r.base * G.fgts) / 100;
  r.inss = (r.base * G.inss) / 100;
  r.ferias = r.base / 12;
  r.terco = r.ferias / 3;
  r.dec = r.base / 12;
  r.aviso = r.base / 12;
  r.prov = r.ferias + r.terco + r.dec + r.aviso;
  r.fgtsP = (r.prov * G.fgts) / 100;
  r.inssP = (r.prov * G.inss) / 100;
  r.multa = ((r.fgts + r.fgtsP) * G.multa) / 100;
  r.enc = r.fgts + r.inss + r.prov + r.fgtsP + r.inssP + r.multa;
}
/** Custo do posto por hora, conforme quem cobre. */
export function postoTurnoHora(p, x, G) {
  const reg = p.qc === "reg", free = p.qc === "free", j = postoJanela(p), r = { turno: "hora", dur: j.dur, not: j.not };
  r.ndd = p.dd.includes(0) ? 1 : 0;
  r.ndn = p.dd.length - r.ndd;
  // uma pessoa faz até 44 horas por semana e precisa de um dia de folga
  r.n = Math.max(Math.ceil((p.dd.length * r.dur) / 44), p.dd.length === 7 ? 2 : 1);
  const sem = G.dm / 7;
  r.dias = p.dd.length * sem;
  r.ivh = free ? 0 : r.dur > 6 ? 1 : r.dur > 4 ? 0.25 : 0;
  r.ivp = p.iv ? r.ivh : 0;
  r.hp = Math.max(r.dur, G.hm) - r.ivh; // horas normais pagas por dia
  r.hmes = r.hp * r.dias;
  r.hnot = free ? 0 : r.not * r.dias;
  r.fator = ((1 + G.not / 100) * 60) / 52.5 - 1;
  r.hint = r.ivp * r.dias;
  if (free) {
    r.vh = p.vh;
    r.hora = p.vu ? p.vh / r.hp : p.vh;
    r.sal = p.vu ? p.vh * r.dias : p.vh * r.hmes;
    r.grat = r.peric = r.noturno = r.intervalo = r.extra = r.dsr = r.hadd = 0;
    r.base = r.sal;
    r.fgts = r.ferias = r.terco = r.dec = r.aviso = r.prov = r.fgtsP = r.inssP = r.multa = 0;
    r.inss = r.enc = (r.base * G.fi) / 100;
  } else {
    r.sal = (r.hmes * x.sal) / G.div;
    r.grat = (r.sal * x.gr) / 100;
    r.peric = (r.sal * x.per) / 100;
    r.hora = (x.sal * (1 + (x.gr + x.per) / 100)) / G.div;
    // horas equivalentes de adicional: hora extra paga tudo; registrado, só o que passa de 8 no dia
    const he = ((reg ? Math.max(0, r.hp - 8) : r.hp) * G.hx) / 100, dom = p.dom ? (r.hp * G.hd) / 100 : he;
    r.hadd = (r.ndn * he + r.ndd * dom) * sem;
    r.extra = r.hora * r.hadd;
    r.noturno = r.hora * r.fator * r.hnot * (1 + r.hadd / r.hmes);
    r.dsr = ((r.sal + r.grat + r.peric + r.noturno + r.extra) * G.dsr) / 100;
    r.intervalo = r.hora * (1 + x.he / 100) * r.hint;
    r.base = r.sal + r.grat + r.peric + r.noturno + r.extra + r.dsr + r.intervalo;
    postoEncargos(r, G);
  }
  // quem já é da casa e o freelancer não geram benefício, uniforme nem curso novos
  const n = reg ? r.n : 0;
  r.prop = p.bn ? 1 : Math.min(1, r.hmes / (r.n * G.div));
  r.cesta = n * x.cesta * r.prop;
  r.saude = n * x.saude;
  r.seguro = n * x.seguro;
  r.ppr = ((n * x.ppr) / 12) * r.prop;
  r.pre = n * x.pre * r.prop;
  r.vr = p.vr ? x.vr * r.dias : 0;
  r.ben = r.cesta + r.saude + r.seguro + r.ppr + r.pre + r.vr;
  r.uni = reg ? (r.not > r.dur / 2 ? x.un : x.ud) : 0;
  r.cur = (n * x.cur) / 24;
  r.veic = x.moto;
  r.ins = r.uni + r.cur + r.veic;
  r.custo = r.base + r.enc + r.ben + r.ins;
  return r;
}
export function postoTurno(p, turno, x, G) {
  if (turno === "hora") return postoTurnoHora(p, x, G);
  const com = turno === "com", noite = turno === "noi", n = com ? 1 : 2, r = { turno, n };
  r.dias = com ? G.dc : G.dm;
  r.sal = n * x.sal;
  r.grat = (r.sal * x.gr) / 100;
  r.peric = (r.sal * x.per) / 100;
  r.hora = (r.sal + r.grat + r.peric) / n / G.div;
  r.fator = ((1 + G.not / 100) * 60) / 52.5 - 1;
  r.hnot = noite ? G.hn : 0;
  r.noturno = r.hora * r.fator * r.hnot;
  r.hint = com ? 0 : G.dm * p.iv;
  r.intervalo = r.hora * (1 + x.he / 100) * r.hint;
  r.extra = r.dsr = 0;
  r.base = r.sal + r.grat + r.peric + r.noturno + r.intervalo;
  postoEncargos(r, G);
  r.cesta = n * x.cesta;
  r.saude = n * x.saude;
  r.seguro = n * x.seguro;
  r.ppr = (n * x.ppr) / 12;
  r.pre = n * x.pre;
  r.vr = p.vr ? x.vr * r.dias : 0;
  r.ben = r.cesta + r.saude + r.seguro + r.ppr + r.pre + r.vr;
  r.uni = noite ? x.un : x.ud;
  r.cur = (n * x.cur) / 24;
  r.veic = x.moto / POSTO_HORARIOS[p.h].turnos.length;
  r.ins = r.uni + r.cur + r.veic;
  r.custo = r.base + r.enc + r.ben + r.ins;
  return r;
}
export function postoCalcular(dados, par, p) {
  const G = par.G, x = postoFuncao(dados, par, p.f), t = POSTO_HORARIOS[p.h].turnos.map((k) => postoTurno(p, k, x, G));
  const soma = (k) => t.reduce((a, r) => a + r[k], 0), r = { p, x, turnos: t, nome: x.nome, horario: postoHorario(p), n: soma("n") };
  r.base = soma("base"); r.enc = soma("enc"); r.ben = soma("ben"); r.ins = soma("ins"); r.custo = soma("custo");
  r.preco = r.custo / (1 - (G.di + dados.mg + dados.iss) / 100);
  r.di = (r.preco * G.di) / 100;
  r.iss = (r.preco * dados.iss) / 100;
  r.margem = (r.preco * dados.mg) / 100;
  r.cbs = ((r.preco - r.iss) * G.cbs) / 100;
  r.liquido = r.margem * (1 - (G.ir + G.cs) / 100);
  r.unit = postoR2(r.preco + r.cbs);
  r.total = postoR2(r.unit * p.q);
  if (p.h === "hora") {
    r.horas = t[0].dur * t[0].dias;
    r.vhora = postoR2(r.unit / r.horas);
  }
  return r;
}
export function postoOrcamento(dados, par) {
  const L = dados.posts.map((p) => postoCalcular(dados, par, p)), soma = (k) => L.reduce((a, r) => a + r[k] * r.p.q, 0);
  const t = { base: 0, enc: 0, ben: 0, ins: 0, custo: 0, di: 0, iss: 0, margem: 0, cbs: 0, liquido: 0 };
  for (const k in t) t[k] = soma(k);
  return { postos: L, tot: t, total: postoR2(L.reduce((a, r) => a + r.total, 0)), pessoas: soma("n"), qtd: L.reduce((a, r) => a + r.p.q, 0) };
}
/** Confere os dados do orçamento. Devolve { erro, passo } ou null. */
export function postoValidar(d, par) {
  const num = (v) => typeof v === "number" && isFinite(v);
  if (!d || !Array.isArray(d.posts) || !d.posts.length) return { passo: 0, erro: "Inclua pelo menos um posto." };
  if (d.posts.length > 40) return { passo: 0, erro: "O limite é de 40 tipos de posto por proposta." };
  for (const p of d.posts) {
    if (!p || !Object.prototype.hasOwnProperty.call(par.F, p.f) || !Object.prototype.hasOwnProperty.call(POSTO_HORARIOS, p.h)) return { passo: 0, erro: "Escolha a função e o horário de cada posto." };
    if (!Number.isInteger(p.q) || p.q < 1 || p.q > 999) return { passo: 0, erro: "Cada posto precisa de quantidade 1 ou mais, sem vírgula." };
    if (![0, 0.5, 1].includes(p.iv) || ![0, 1].includes(p.vr)) return { passo: 0, erro: "Confira o intervalo e a refeição dos postos." };
    if (p.h === "hora") {
      if (!Array.isArray(p.dd) || !p.dd.length || p.dd.some((d, i) => !Number.isInteger(d) || d < 0 || d > 6 || p.dd.indexOf(d) !== i)) return { passo: 0, erro: "Marque os dias da semana do posto por hora." };
      const j = postoJanela(p);
      if (!num(j.dur)) return { passo: 0, erro: "Informe a hora de início e de fim do posto por hora." };
      if (p.de === p.ate) return { passo: 0, erro: "No posto por hora, o início e o fim não podem ser iguais." };
      if (j.dur > 12) return { passo: 0, erro: "O posto por hora vai até 12 horas por dia. Acima disso, divida em dois postos ou use 24 horas." };
      if (!Object.prototype.hasOwnProperty.call(POSTO_COBRE, p.qc) || ![0, 1].includes(p.dom) || ![0, 1].includes(p.bn) || ![0, 1].includes(p.vu)) return { passo: 0, erro: "Escolha quem cobre o posto por hora." };
      if (p.qc === "free" && (!num(p.vh) || p.vh <= 0 || p.vh > 100000)) return { passo: 0, erro: "Informe o valor combinado com o freelancer." };
    }
    const x = postoFuncao(d, par, p.f);
    if (!num(x.sal) || x.sal < par.G.min) return { passo: 1, erro: "O salário de " + x.nome + " não pode ficar abaixo do mínimo de " + par.G.min.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) + "." };
    if (x.sal > 100000 || !num(x.gr) || x.gr < 0 || x.gr > 200 || !num(x.moto) || x.moto < 0 || x.moto > 1000000) return { passo: 1, erro: "Confira a gratificação e o veículo de " + x.nome + "." };
  }
  if (!num(d.iss) || d.iss < 2 || d.iss > 5) return { passo: 2, erro: "O ISS vai de 2% a 5%." };
  if (!num(d.mg) || d.mg < 0 || d.mg > 40) return { passo: 2, erro: "A margem vai de 0% a 40%." };
  if (par.G.di + d.mg + d.iss >= 95) return { passo: 2, erro: "Despesas, ISS e margem somados passam do limite." };
  return null;
}
/** Confere os parâmetros. Devolve a mensagem do erro ou "". */
export function postoValidarPar(par) {
  const ok = (v, max) => typeof v === "number" && isFinite(v) && v >= 0 && v <= max;
  if (!par || !par.G || !par.F) return "Parâmetros incompletos.";
  for (const [k, nome, tipo] of POSTO_CAMPOS_G) if (!ok(par.G[k], tipo === "pct" ? 100 : 100000)) return "Confira o campo " + nome + ".";
  if (par.G.div < 1) return "O divisor de horas precisa ser maior que zero.";
  if (par.G.hm > 12) return "O mínimo de horas por dia vai até 12.";
  if (par.G.iss < 2 || par.G.iss > 5) return "O ISS vai de 2% a 5%.";
  if (par.G.mg > 40 || par.G.mm > 40) return "A margem vai de 0% a 40%.";
  if (par.G.di > 50) return "Despesas indiretas vão até 50%.";
  if (par.G.ir + par.G.cs > 100) return "Confira IRPJ e CSLL.";
  for (const f in POSTO_PADRAO.F) {
    if (!par.F[f]) return "Falta a função " + POSTO_PADRAO.F[f].nome + ".";
    for (const [k, nome, tipo] of POSTO_CAMPOS_F) if (!ok(par.F[f][k], tipo === "pct" ? 200 : 100000)) return "Confira " + nome + " de " + POSTO_PADRAO.F[f].nome + ".";
    if (par.F[f].sal < par.G.min) return "O salário de " + POSTO_PADRAO.F[f].nome + " está abaixo do salário mínimo.";
  }
  return "";
}
