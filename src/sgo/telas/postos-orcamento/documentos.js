/* Documentos do orçamento de postos: PDF do cliente, PDF interno e Excel interno com fórmulas. */
var DOC_BRL = function (v) { return Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/[\u00a0\u202f]/g, " "); };
var DOC_PCT = function (v) { return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%"; };
var DOC_NUM = function (v) { return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 }); };
var DOC_LOGO = "";
(function () {
  var e = new Image();
  e.onload = function () {
    try {
      var c = document.createElement("canvas"); c.width = e.naturalWidth * 2; c.height = e.naturalHeight * 2;
      var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = "high"; x.drawImage(e, 0, 0, c.width, c.height);
      DOC_LOGO = c.toDataURL("image/jpeg", 0.92);
    } catch (err) { /* sai sem logo */ }
  };
  e.src = "/img/logo-ancora.png";
})();

/** Linhas de custo de um turno, na ordem dos documentos internos: [chave, rótulo, grupo]. */
var DOC_LINHAS = [
  ["sal", "Salários", "base"], ["grat", "Gratificação", "base"], ["peric", "Periculosidade", "base"], ["noturno", "Adicional noturno, com hora reduzida", "base"], ["extra", "Adicional de hora extra e domingo", "base"], ["dsr", "Descanso semanal", "base"], ["intervalo", "Intervalo pago", "base"],
  ["fgts", "FGTS", "enc"], ["inss", "INSS, RAT e terceiros", "enc"], ["ferias", "Férias", "enc"], ["terco", "1/3 de férias", "enc"], ["dec", "13º salário", "enc"], ["aviso", "Aviso prévio", "enc"], ["fgtsP", "FGTS sobre férias, 13º e aviso", "enc"], ["inssP", "INSS, RAT e terceiros sobre férias, 13º e aviso", "enc"], ["multa", "Multa do FGTS", "enc"],
  ["cesta", "Cesta básica", "ben"], ["saude", "Saúde ocupacional", "ben"], ["seguro", "Seguro de vida", "ben"], ["ppr", "PPR", "ben"], ["pre", "Prêmio de assiduidade", "ben"], ["vr", "Vale-refeição", "ben"],
  ["uni", "Uniforme", "ins"], ["cur", "Curso de reciclagem", "ins"], ["veic", "Veículo da ronda", "ins"]
];
var DOC_GRUPOS = [["base", "Salários e adicionais"], ["enc", "Encargos e provisões"], ["ben", "Benefícios"], ["ins", "Uniforme, curso e veículo"]];
function docNumHora(h) { var m = Math.round(h * 60); return Math.floor(m / 60) + "h" + (m % 60 ? String(m % 60).padStart(2, "0") : ""); }
/** Resumo do posto por hora: horas no mês e valor da hora. */
function docHoras(x) { return docNumHora(x.turnos[0].dur) + " por dia, cerca de " + DOC_NUM(Math.round(x.horas)) + " horas por mês, " + DOC_BRL(x.vhora) + " por hora."; }
function docIntervalo(p, t) { if (p.h === "hora") return !t.ivh ? "Não se aplica" : docNumHora(t.ivh) + (p.iv ? ", trabalha e recebe" : ", não trabalha e não recebe"); return p.h === "com" ? "Não se aplica" : p.iv === 1 ? "1 hora paga" : p.iv === 0.5 ? "Meia hora paga" : "Outra pessoa rende"; }

/** CNPJ ou CPF com a pontuação (o cadastro guarda só os números). */
function docDocumento(v) {
  var s = String(v || "");
  if (/^\d{14}$/.test(s)) return s.replace(/(..)(...)(...)(....)(..)/, "$1.$2.$3/$4-$5");
  return /^\d{11}$/.test(s) ? s.replace(/(...)(...)(...)(..)/, "$1.$2.$3-$4") : s;
}

/* ---------- PDF ---------- */
function docPdf(o) {
  if (!window.jspdf) throw new Error("O gerador de PDF não carregou. Verifique a internet e recarregue a tela.");
  var J = window.jspdf.jsPDF, d = new J({ unit: "mm", format: "a4" }), W = 210, M = 16, PRE = [29, 24, 19], AM = [254, 215, 6], CZ = [102, 97, 90], y = 37, interno = o.tipo === "interno";
  var T = function (s) { return String(s).replace(/[\u00a0\u202f]/g, " ").replace(/–/g, "-"); };
  if (DOC_LOGO) try { d.addImage(DOC_LOGO, "JPEG", M, 8, 22, 21.7); } catch (e) { /* sem logo */ }
  d.setTextColor(125, 99, 0); d.setFont("helvetica", "bold"); d.setFontSize(8); d.text("GRUPO ÂNCORA · POSTOS DE SERVIÇO", M + 27, 15);
  d.setTextColor.apply(d, PRE); d.setFontSize(15); d.text(interno ? "Planilha de custo (uso interno)" : "Orçamento de postos de serviço", M + 27, 22);
  d.setFont("helvetica", "normal"); d.setFontSize(9); d.setTextColor.apply(d, CZ); d.text("Emitido em " + new Date().toLocaleDateString("pt-BR"), W - M, 22, { align: "right" });
  d.setFillColor.apply(d, AM); d.rect(M, 32, W - 2 * M, 1.6, "F");
  var fim = function (g) { y = d.lastAutoTable.finalY + (g == null ? 4 : g); };
  var cabe = function (h) { if (y + h > 276) { d.addPage(); y = 20; } };
  var info = function (l) { d.autoTable({ startY: y, margin: { left: M, right: M, bottom: 20 }, theme: "plain", styles: { fontSize: 9, cellPadding: 1.1, textColor: [20, 32, 44] }, columnStyles: { 0: { textColor: CZ, cellWidth: 50 }, 1: { fontStyle: "bold" } }, body: l.map(function (x) { return x.map(T); }) }); fim(); };
  var tab = function (head, body, foot, cols, pad) {
    d.autoTable({ startY: y, margin: { left: M, right: M, top: 18, bottom: 20 }, theme: "striped", showFoot: "lastPage", rowPageBreak: "avoid", head: [head.map(T)], body: body.map(function (l) { return l.map(T); }), foot: foot ? [foot.map(T)] : undefined,
      headStyles: { fillColor: PRE, textColor: AM, fontSize: 9 }, styles: { fontSize: 8.5, cellPadding: pad || 1.4, textColor: [20, 32, 44] }, alternateRowStyles: { fillColor: [247, 246, 243] }, footStyles: { fillColor: [253, 243, 196], textColor: [20, 32, 44], fontStyle: "bold" }, columnStyles: cols || {},
      didParseCell: function (c) { var s = (cols || {})[c.column.index]; if (c.section !== "body" && s && s.halign) c.cell.styles.halign = s.halign; if (c.section === "body" && c.row.raw && c.row.raw[0] && /^Subtotal|^Custo do posto/.test(c.row.raw[0])) c.cell.styles.fontStyle = "bold"; } });
    fim();
  };
  var titulo = function (t) { cabe(30); d.setFont("helvetica", "bold"); d.setFontSize(11); d.setTextColor.apply(d, PRE); d.text(T(t), M, y + 3); y += 6; };
  var destaque = function (l) {
    var h = 6 + l.length * 7; cabe(h + 14); d.setFillColor.apply(d, PRE); d.rect(M, y, W - 2 * M, h, "F"); d.setFillColor.apply(d, AM); d.rect(M, y, 1.8, h, "F"); var yy = y + 8;
    l.forEach(function (x, i) { d.setFont("helvetica", i ? "normal" : "bold"); d.setFontSize(i ? 10 : 12); d.setTextColor(255, 255, 255); d.text(T(x[0]), M + 5, yy); d.setTextColor.apply(d, AM); d.text(T(x[1]), W - M - 4, yy, { align: "right" }); yy += 7; }); y += h + 6;
  };
  var notas = function (l) { d.setFont("helvetica", "normal"); d.setFontSize(8.5); l.forEach(function (n) { var s = d.splitTextToSize(T(n), W - 2 * M); cabe(s.length * 4 + 2); d.setTextColor.apply(d, CZ); d.text(s, M, y); y += s.length * 4 + 1; }); };
  var D = { halign: "right" }, C = { halign: "center" }, r = o.calc, G = o.par.G;
  var ini = [["Orçamento", o.num ? "Orçamento Posto " + o.num : "Ainda não salvo"], ["Cliente", o.cli.razao && o.cli.razao !== o.cli.nome ? o.cli.nome + " (" + o.cli.razao + ")" : o.cli.nome || "Não escolhido"]];
  if (o.cli.documento) ini.push(["CNPJ / CPF", docDocumento(o.cli.documento)]);
  if (o.cli.cidade) ini.push(["Cidade", o.cli.cidade]);

  if (!interno) {
    info(ini);
    titulo("Postos contratados");
    tab(["Posto", "Horário", "Pessoas", "Postos", "Valor por posto", "Valor mensal"], r.postos.map(function (x) { return [x.nome, x.horario.longo + (x.p.h === "hora" ? "\n" + docHoras(x) : ""), x.n * x.p.q, x.p.q, DOC_BRL(x.unit), DOC_BRL(x.total)]; }), ["Total por mês", "", r.pessoas, r.qtd, "", DOC_BRL(r.total)], { 0: { cellWidth: 34 }, 2: C, 3: C, 4: Object.assign({ cellWidth: 29 }, D), 5: Object.assign({ cellWidth: 29 }, D) });
    destaque([["Valor mensal", DOC_BRL(r.total)]]);
    var tem = function (k) { return r.postos.some(function (x) { return x.turnos.some(function (t) { return t[k] > 0; }); }); };
    var topo = 0, baixo = 0, li = function (l) { return l.filter(function (x) { return x[0] === true || tem(x[0]); }).map(function (x) { return x[1]; }); };
    var reg = tem("fgts"); // há alguém registrado? (freelancer não tem FGTS, férias nem 13º)
    titulo("Itens contemplados no valor");
    [["Remuneração e adicionais", li([[true, reg ? "Salários dos colaboradores" : "Remuneração dos colaboradores"], ["grat", "Gratificação de função"], ["peric", "Adicional de periculosidade"], ["noturno", "Adicional noturno e hora noturna reduzida"], ["extra", "Adicional de hora extra e de domingo"], ["dsr", "Descanso semanal remunerado"], ["intervalo", "Intervalo intrajornada indenizado"]])],
      ["Encargos sociais e trabalhistas", !reg ? ["Contribuição previdenciária"] : ["FGTS", "INSS patronal, RAT e contribuições a terceiros", "Férias acrescidas de 1/3 constitucional", "13º salário", "Aviso prévio e multa rescisória do FGTS"]],
      ["Benefícios aos colaboradores", li([["vr", "Vale-refeição"], ["cesta", "Cesta básica"], ["saude", "Saúde ocupacional (PCMSO e exames)"], ["seguro", "Seguro de vida"], ["ppr", "Participação nos resultados (PPR)"], ["pre", "Prêmio de assiduidade"]])],
      ["Operação", li([["uni", "Uniformes e equipamentos"], ["cur", "Curso de reciclagem de vigilante"], ["veic", "Veículo para ronda"]]).concat(["Supervisão operacional"])],
      ["Tributos", ["ISS, CBS e IBS"]]
    ].forEach(function (b, i) {
      if (!b[1].length) return;
      // duas colunas: remuneração e encargos | benefícios, operação e tributos
      if (i === 0) { cabe(78); topo = y; } else if (i === 2) { baixo = y; y = topo; }
      var X = i < 2 ? M : W / 2 + 4;
      d.autoTable({ startY: y, margin: { left: X, bottom: 20 }, tableWidth: W / 2 - M - 4, theme: "plain", head: [[T(b[0])]], headStyles: { textColor: PRE, fontStyle: "bold", fontSize: 10, cellPadding: { top: 1.5, bottom: 0.8, left: 0 } }, styles: { fontSize: 9, cellPadding: { top: 0.5, bottom: 0.5, left: 3 }, textColor: [20, 32, 44] }, body: b[1].map(function (i) { return ["• " + T(i)]; }) }); fim(1.5);
    });
    y = Math.max(y, baixo) + 5;
    var nt = ["O valor mensal contempla todos os itens acima" + (reg ? ", conforme a convenção coletiva vigente de cada categoria." : ".")];
    var ph = r.postos.filter(function (x) { return x.p.h === "hora"; });
    if (ph.length) nt.push("Nos postos por hora, o valor mensal considera a média de dias do mês. Trabalho em feriado é combinado à parte.");
    if (ph.some(function (x) { return x.turnos[0].ivh && !x.p.iv; })) nt.push("Há postos por hora em que o intervalo do colaborador não está incluído no valor.");
    if (r.postos.some(function (x) { return !x.p.vr; })) nt.push(tem("vr") ? "Nos postos sem vale-refeição incluído, a refeição é fornecida pelo cliente." : "A refeição dos colaboradores é fornecida pelo cliente.");
    if (r.postos.some(function (x) { return x.p.h !== "com" && x.p.h !== "hora" && x.p.iv === 0; })) nt.push("Há postos em que o intervalo dos colaboradores é rendido por outra pessoa, sem custo neste orçamento.");
    nt.push("Atendimento: atendimento@ancoraseguranca.com.br");
    notas(nt);
  } else {
    info(ini.concat([["Margem", DOC_PCT(o.dados.mg)], ["ISS", DOC_PCT(o.dados.iss)], ["Despesas indiretas", DOC_PCT(G.di)], ["Parâmetros", "Versão de " + o.parData]]).concat(o.lib && o.lib.status !== "ok" ? [["Liberação da margem", ({ pendente: "Aguardando liberação", liberada: "Liberada por " + o.lib.por, recusada: "Recusada por " + o.lib.por })[o.lib.status] + (o.lib.motivo ? ". Motivo do pedido: " + o.lib.motivo : "")]] : []));
    titulo("Resumo");
    tab(["Posto", "Horário", "Postos", "Custo por posto", "Preço por posto", "Total por mês"], r.postos.map(function (x) { return [x.nome, x.horario.nome, x.p.q, DOC_BRL(x.custo), DOC_BRL(x.unit), DOC_BRL(x.total)]; }), ["Total", "", r.qtd, "", "", DOC_BRL(r.total)], { 2: C, 3: D, 4: D, 5: D });
    var t = r.tot, pc = function (v) { return DOC_PCT(v / r.total * 100); };
    tab(["Para onde vai o dinheiro", "Valor por mês", "% do total"], [["Salários e adicionais", t.base], ["Encargos e provisões", t.enc], ["Benefícios", t.ben], ["Uniforme, curso e veículo", t.ins], ["Despesas indiretas (" + DOC_PCT(G.di) + ")", t.di], ["ISS (" + DOC_PCT(o.dados.iss) + ")", t.iss], ["Margem (" + DOC_PCT(o.dados.mg) + ")", t.margem], ["CBS e IBS (" + DOC_PCT(G.cbs) + ")", t.cbs]].map(function (l) { return [l[0], DOC_BRL(l[1]), pc(l[1])]; }), ["Total por mês", DOC_BRL(r.total), "100%"], { 1: D, 2: D });
    destaque([["Valor mensal", DOC_BRL(r.total)], ["Custo", DOC_BRL(t.custo)], ["Margem líquida, após IRPJ e CSLL", DOC_BRL(t.liquido) + " (" + pc(t.liquido) + ")"]]);
    r.postos.forEach(function (x, i) {
      d.addPage(); y = 18;
      titulo("Posto " + (i + 1) + ": " + x.nome + ", " + x.horario.nome.toLowerCase());
      var ph = x.p.h === "hora", free = ph && x.p.qc === "free", t0 = x.turnos[0];
      var mud = o.dados.A && o.dados.A[x.p.f] || {}, conv = o.par.F[x.p.f];
      info([["Quantidade", x.p.q + (x.p.q === 1 ? " posto" : " postos") + ", " + x.n + (x.n === 1 ? " pessoa" : " pessoas") + " em cada"]].concat(ph ? [["Quem cobre", POSTO_COBRE[x.p.qc].nome], ["Horas", docHoras(x) + (t0.hp + t0.ivh > t0.dur && !(free && x.p.vu) ? " Custo pelo mínimo de " + docNumHora(G.hm) + " por dia." : "")]] : []).concat(free ? [["Valor combinado", DOC_BRL(x.p.vh) + (x.p.vu ? " por dia" : " por hora")]] : [["Salário base", DOC_BRL(x.x.sal) + (mud.sal != null ? " (convenção: " + DOC_BRL(conv.sal) + ")" : "")], ["Gratificação", DOC_PCT(x.x.gr) + (mud.gr != null ? " (convenção: " + DOC_PCT(conv.gr) + ")" : "")], ["Periculosidade", DOC_PCT(x.x.per)], ["Intervalo", docIntervalo(x.p, t0)]], [ ["Refeição", x.p.vr ? "Vale-refeição de " + DOC_BRL(x.x.vr) + " por dia" : "Cliente fornece"]], free ? [] : [["Valor da hora", DOC_BRL(t0.hora) + " (divisor " + DOC_NUM(G.div) + ")"]]));
      var dois = x.turnos.length > 1, corpo = [];
      DOC_GRUPOS.forEach(function (g) {
        DOC_LINHAS.filter(function (l) { return l[2] === g[0]; }).forEach(function (l) { var v = x.turnos.map(function (k) { return k[l[0]]; }), s = v.reduce(function (a, b) { return a + b; }, 0); if (s > 0.004) corpo.push([l[1]].concat(dois ? v.map(DOC_BRL) : []).concat([DOC_BRL(s)])); });
        if (x[g[0]] > 0.004) corpo.push(["Subtotal " + g[1].toLowerCase()].concat(dois ? x.turnos.map(function (k) { return DOC_BRL(k[g[0]]); }) : []).concat([DOC_BRL(x[g[0]])]));
      });
      corpo.push(["Custo do posto"].concat(dois ? x.turnos.map(function (k) { return DOC_BRL(k.custo); }) : []).concat([DOC_BRL(x.custo)]));
      tab(["Custo mensal de um posto"].concat(dois ? x.turnos.map(function (k) { return POSTO_TURNOS[k.turno]; }) : []).concat(["Total"]), corpo, null, dois ? { 1: D, 2: D, 3: D } : { 1: D }, 1);
      tab(["Formação do preço", "Valor"], [["Custo do posto", DOC_BRL(x.custo)], ["Despesas indiretas (" + DOC_PCT(G.di) + ")", DOC_BRL(x.di)], ["ISS (" + DOC_PCT(o.dados.iss) + ")", DOC_BRL(x.iss)], ["Margem (" + DOC_PCT(o.dados.mg) + ")", DOC_BRL(x.margem)], ["CBS e IBS (" + DOC_PCT(G.cbs) + ")", DOC_BRL(x.cbs)]], ["Preço por posto, por mês", DOC_BRL(x.unit)], { 1: D }, 1);
    });
    notas(["Documento de uso interno. Não enviar ao cliente."]);
  }
  var n = d.getNumberOfPages();
  for (var i = 1; i <= n; i++) { d.setPage(i); d.setDrawColor(213, 219, 226); d.line(M, 284, W - M, 284); d.setFont("helvetica", "normal"); d.setFontSize(8); d.setTextColor.apply(d, CZ); d.text("Grupo Âncora" + (interno ? " · uso interno" : ""), M, 289); d.text(i + " de " + n, W / 2, 289, { align: "center" }); d.text("atendimento@ancoraseguranca.com.br", W - M, 289, { align: "right" }); }
  return d.output("blob");
}

/* ---------- Excel com fórmulas ---------- */
var XLS_E = { def: 0, neg: 1, tit: 2, kick: 3, head: 4, cur: 5, pct: 6, totL: 7, totCur: 8, desL: 9, desCur: 10, nota: 11, lbl: 12, headR: 13, txt: 14, inCur: 15, inPct: 16, inNum: 17, num: 18, fat: 19, inInt: 20 };
function xlsZip(files) {
  var tb = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tb[n] = c >>> 0; }
  var crc = function (b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = tb[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  var enc = new TextEncoder(), parts = [], cen = [], off = 0;
  files.forEach(function (f) {
    var nm = enc.encode(f[0]), d = typeof f[1] === "string" ? enc.encode(f[1]) : f[1], r = crc(d), h = new DataView(new ArrayBuffer(30)), e = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, r, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, nm.length, true);
    e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x800, true); e.setUint16(14, 33, true); e.setUint32(16, r, true); e.setUint32(20, d.length, true); e.setUint32(24, d.length, true); e.setUint16(28, nm.length, true); e.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), nm, d); cen.push(new Uint8Array(e.buffer), nm); off += 30 + nm.length + d.length;
  });
  var cs = cen.reduce(function (a, b) { return a + b.length; }, 0), z = new DataView(new ArrayBuffer(22));
  z.setUint32(0, 0x06054b50, true); z.setUint16(8, files.length, true); z.setUint16(10, files.length, true); z.setUint32(12, cs, true); z.setUint32(16, off, true);
  return new Blob(parts.concat(cen, [new Uint8Array(z.buffer)]), { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
function xlsEstilos() {
  var F = function (b, s, c) { return "<font>" + (b ? "<b/>" : "") + '<sz val="' + s + '"/>' + (c ? '<color rgb="FF' + c + '"/>' : "") + '<name val="Calibri"/></font>'; };
  var X = function (nf, fo, fi, bo, dir) { return '<xf numFmtId="' + nf + '" fontId="' + fo + '" fillId="' + fi + '" borderId="' + bo + '" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"' + (dir ? ' applyAlignment="1"><alignment horizontal="' + dir + '"/></xf>' : "/>"); };
  var fi = function (c) { return '<fill><patternFill patternType="solid"><fgColor rgb="FF' + c + '"/><bgColor indexed="64"/></patternFill></fill>'; };
  var xs = [X(0, 0, 0, 0), X(0, 1, 0, 0), X(0, 2, 0, 0), X(0, 3, 0, 0), X(0, 4, 2, 0), X(164, 0, 0, 1), X(165, 7, 0, 1), X(0, 1, 4, 0), X(164, 1, 4, 0), X(0, 5, 2, 0), X(164, 6, 2, 0), X(0, 7, 0, 0), X(0, 0, 0, 1), X(0, 4, 2, 0, "right"), X(0, 0, 0, 1, "right"), X(164, 1, 3, 1), X(165, 1, 3, 1), X(4, 1, 3, 1), X(4, 0, 0, 1), X(166, 0, 0, 1), X(1, 1, 3, 1)];
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="0.00%"/><numFmt numFmtId="166" formatCode="0.000000"/></numFmts><fonts count="8">' + F(0, 11) + F(1, 11) + F(1, 16, "1D1813") + F(1, 9, "7D6300") + F(1, 11, "FED706") + F(1, 12, "FFFFFF") + F(1, 14, "FED706") + F(0, 9, "66615A") + '</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' + fi("1D1813") + fi("FFF2B3") + fi("F1EFE9") + '</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFDCD9D2"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="' + xs.length + '">' + xs.join("") + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}
/** Pasta de trabalho interna: Resumo, Parâmetros (amarelo = editável) e uma aba por posto. Cada célula leva a fórmula e o valor já calculado. */
function docExcel(o) {
  var E = XLS_E, G = o.par.G, r = o.calc, abas = [], esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""); };
  var L = "ABCDEFGH", aba = function (nome, larg) { var a = { nome: nome, larg: larg, l: [] }; a.add = function () { a.l.push([].slice.call(arguments)); return a.l.length; }; abas.push(a); return a; };
  var c = function (v, s, f) { return { v: v, s: s, f: f }; };
  var RES = aba("Resumo", [44, r.postos.some(function (x) { return x.p.h === "hora"; }) ? 44 : 20, 12, 18, 18, 18]), PAR = aba("Parâmetros", [46, 18, 18, 18, 18, 30]);

  // Parâmetros
  var P = {}, X = {}, PQ = "'Parâmetros'!";
  PAR.add(c("GRUPO ÂNCORA · POSTOS DE SERVIÇO", E.kick)); PAR.add(c("Convenções e parâmetros deste orçamento", E.tit)); PAR.add(c("Células amarelas são editáveis: ao mudar, todas as abas recalculam.", E.nota)); PAR.add();
  var par = function (k, nome, tipo, v) { var n = PAR.add(c(nome, E.lbl), tipo === "pct" ? c(v / 100, E.inPct) : c(v, tipo === "cur" ? E.inCur : E.inNum)); P[k] = PQ + "$B$" + n; };
  PAR.add(c("Deste orçamento", E.head), c("Valor", E.headR)); par("mg", "Margem", "pct", o.dados.mg); par("iss", "ISS da cidade", "pct", o.dados.iss); PAR.add();
  PAR.add(c("Regras e encargos", E.head), c("Valor", E.headR));
  POSTO_CAMPOS_G.forEach(function (g) { if (["mg", "iss", "mm", "min"].indexOf(g[0]) < 0) par(g[0], g[1], g[2], G[g[0]]); });
  PAR.add();
  var fs = r.postos.map(function (x) { return x.p.f; }).filter(function (f, i, a) { return a.indexOf(f) === i; });
  PAR.add.apply(PAR, [c("Convenção de cada função", E.head)].concat(fs.map(function (f) { return c(o.par.F[f].nome, E.headR); })));
  fs.forEach(function (f) { X[f] = {}; });
  POSTO_CAMPOS_F.forEach(function (q) { var n = PAR.add.apply(PAR, [c(q[1], E.lbl)].concat(fs.map(function (f) { var v = postoFuncao(o.dados, o.par, f)[q[0]]; return q[2] === "pct" ? c(v / 100, E.inPct) : c(v, E.inCur); }))); fs.forEach(function (f, i) { X[f][q[0]] = PQ + "$" + L[i + 1] + "$" + n; }); });

  // Uma aba por posto
  var ref = r.postos.map(function (x, i) {
    var nome = "Posto " + (i + 1), A = aba(nome, [48, 20, 20, 20]), t = x.turnos, Z = x.p.h === "hora", free = Z && x.p.qc === "free", reg = !Z || x.p.qc === "reg", f = X[x.p.f], R = {}, col = t.map(function (_, j) { return L[j + 1]; }), TC = L[t.length + 1];
    A.add(c("GRUPO ÂNCORA · POSTOS DE SERVIÇO", E.kick)); A.add(c(nome + ": " + x.nome + ", " + x.horario.nome.toLowerCase(), E.tit)); A.add(c("Custo e preço de um posto, por mês. Uso interno.", E.nota)); A.add();
    var cab = function (s, tot) { A.add.apply(A, [c(s, E.head)].concat(t.map(function (k) { return c(POSTO_TURNOS[k.turno], E.headR); })).concat([c(tot ? "Total" : "", E.headR)])); };
    // entrada ou conta por turno: fx recebe a coluna e o turno e devolve a fórmula
    var lin = function (k, nome2, est, fx, tot, estL) { var n = A.l.length + 1; R[k] = n; A.add.apply(A, [c(nome2, estL || E.lbl)].concat(t.map(function (q, j) { var z = fx ? fx(col[j], q) : null; return c(q[k], est, z); })).concat(tot ? [c(t.reduce(function (a, q) { return a + q[k]; }, 0), est, t.length > 1 ? "SUM(B" + n + ":" + L[t.length] + n + ")" : "B" + n)] : [])); };
    var q = function (k, C) { return C + R[k]; };
    cab("Dados do posto");
    lin("n", Z ? "Pessoas" : "Pessoas no turno", E.inInt);
    if (Z) {
      if (free) lin("vh", "Valor combinado com o freelancer, por " + (x.p.vu ? "dia" : "hora"), E.inCur);
      lin("ndn", "Dias por semana, sem domingo", E.inInt); lin("ndd", "Domingos por semana", E.inInt); lin("dur", "Horas por dia, do início ao fim", E.inNum); lin("not", "Horas entre 22h e 5h, por dia", E.inNum); lin("ivh", "Intervalo por dia (horas)", E.inNum);
      lin("dias", "Dias por mês", E.num, function (C) { return "(" + q("ndn", C) + "+" + q("ndd", C) + ")*" + P.dm + "/7"; });
      lin("hp", "Horas normais pagas por dia", E.num, function (C) { return "MAX(" + q("dur", C) + "," + P.hm + ")-" + q("ivh", C); });
      lin("hmes", "Horas normais pagas por mês", E.num, function (C) { return q("hp", C) + "*" + q("dias", C); });
      if (!free) lin("hadd", "Horas de adicional (hora extra e domingo)", E.num, function (C) { var h = (reg ? "MAX(0," + q("hp", C) + "-8)" : q("hp", C)) + "*" + P.hx, d = x.p.dom ? q("hp", C) + "*" + P.hd : h; return "(" + q("ndn", C) + "*" + h + "+" + q("ndd", C) + "*" + d + ")*" + P.dm + "/7"; });
      if (reg) lin("prop", "Parte da cesta, PPR e prêmio (1 = inteiro)", E.num, function (C) { return x.p.bn ? "1" : "MIN(1," + q("hmes", C) + "/(" + q("n", C) + "*" + P.div + "))"; });
    } else lin("dias", "Dias por mês", E.num, function (C, k) { return k.turno === "com" ? P.dc : P.dm; });
    lin("hnot", "Horas noturnas por mês", E.num, function (C, k) { return Z ? (free ? "0" : q("not", C) + "*" + q("dias", C)) : k.turno === "noi" ? P.hn : "0"; });
    var iv = A.add.apply(A, [c("Intervalo pago por dia (horas)", E.lbl)].concat(t.map(function () { return c(Z ? t[0].ivp || 0 : x.p.h === "com" ? 0 : x.p.iv, E.inNum); }))), vr = A.add.apply(A, [c("Vale-refeição (1 = sim, 0 = não)", E.lbl)].concat(t.map(function () { return c(x.p.vr, E.inInt); })));
    lin("hora", "Valor da hora", E.cur, function (C) { return free ? q("vh", C) + (x.p.vu ? "/" + q("hp", C) : "") : f.sal + "*(1+" + f.gr + "+" + f.per + ")/" + P.div; });
    lin("fator", "Fator da hora noturna", E.fat, function () { return "(1+" + P["not"] + ")*60/52.5-1"; });
    A.add(); cab("Salários e adicionais", 1);
    var D = E.cur, a0 = A.l.length + 1, soma = function (k, nome2, i0, i1) { lin(k, nome2, E.totCur, function (C) { return "SUM(" + C + i0 + ":" + C + i1 + ")"; }, 1, E.totL); };
    lin("sal", "Salários", D, function (C) { return free ? q("vh", C) + "*" + q(x.p.vu ? "dias" : "hmes", C) : Z ? q("hmes", C) + "*" + f.sal + "/" + P.div : q("n", C) + "*" + f.sal; }, 1); lin("grat", "Gratificação", D, function (C) { return free ? "0" : q("sal", C) + "*" + f.gr; }, 1); lin("peric", "Periculosidade", D, function (C) { return free ? "0" : q("sal", C) + "*" + f.per; }, 1);
    lin("noturno", "Adicional noturno, com hora reduzida", D, function (C) { return q("hora", C) + "*" + q("fator", C) + "*" + q("hnot", C) + (Z && !free ? "*(1+" + q("hadd", C) + "/" + q("hmes", C) + ")" : ""); }, 1);
    if (Z && !free) { lin("extra", "Adicional de hora extra e domingo", D, function (C) { return q("hora", C) + "*" + q("hadd", C); }, 1); lin("dsr", "Descanso semanal", D, function (C) { return "SUM(" + q("sal", C) + ":" + q("extra", C) + ")*" + P.dsr; }, 1); }
    lin("intervalo", "Intervalo pago", D, function (C) { return q("hora", C) + "*(1+" + f.he + ")*" + q("dias", C) + "*" + C + iv; }, 1);
    soma("base", "Subtotal", a0, A.l.length); A.add(); cab("Encargos e provisões", 1); a0 = A.l.length + 1;
    var B = function (C) { return q("base", C); }, pv = function (C) { return "SUM(" + q("ferias", C) + ":" + q("aviso", C) + ")"; };
    var se = function (g) { return function (C) { return free ? "0" : g(C); }; }; // freelancer: só o INSS
    lin("fgts", "FGTS", D, se(function (C) { return B(C) + "*" + P.fgts; }), 1); lin("inss", free ? "INSS sobre freelancer" : "INSS, RAT e terceiros", D, function (C) { return B(C) + "*" + (free ? P.fi : P.inss); }, 1); lin("ferias", "Férias", D, se(function (C) { return B(C) + "/12"; }), 1); lin("terco", "1/3 de férias", D, function (C) { return q("ferias", C) + "/3"; }, 1); lin("dec", "13º salário", D, se(function (C) { return B(C) + "/12"; }), 1); lin("aviso", "Aviso prévio", D, se(function (C) { return B(C) + "/12"; }), 1);
    lin("fgtsP", "FGTS sobre férias, 13º e aviso", D, function (C) { return pv(C) + "*" + P.fgts; }, 1); lin("inssP", "INSS, RAT e terceiros sobre férias, 13º e aviso", D, function (C) { return pv(C) + "*" + P.inss; }, 1); lin("multa", "Multa do FGTS", D, function (C) { return "(" + q("fgts", C) + "+" + q("fgtsP", C) + ")*" + P.multa; }, 1);
    soma("enc", "Subtotal", a0, A.l.length); A.add(); cab("Benefícios", 1); a0 = A.l.length + 1;
    [["cesta", "Cesta básica"], ["saude", "Saúde ocupacional"], ["seguro", "Seguro de vida"], ["ppr", "PPR"], ["pre", "Prêmio de assiduidade"]].forEach(function (b) { lin(b[0], b[1], D, function (C) { return reg ? q("n", C) + "*" + f[b[0]] + (b[0] === "ppr" ? "/12" : "") + (Z && b[0] !== "saude" && b[0] !== "seguro" ? "*" + q("prop", C) : "") : "0"; }, 1); });
    lin("vr", "Vale-refeição", D, function (C) { return C + vr + "*" + f.vr + "*" + q("dias", C); }, 1);
    soma("ben", "Subtotal", a0, A.l.length); A.add(); cab("Uniforme, curso e veículo", 1); a0 = A.l.length + 1;
    lin("uni", "Uniforme", D, function (C, k) { return !reg ? "0" : k.turno === "noi" || (Z && k.not > k.dur / 2) ? f.un : f.ud; }, 1); lin("cur", "Curso de reciclagem", D, function (C) { return !reg ? "0" : q("n", C) + "*" + f.cur + "/24"; }, 1); lin("veic", "Veículo da ronda", D, function () { return f.moto + "/" + t.length; }, 1);
    soma("ins", "Subtotal", a0, A.l.length); A.add();
    lin("custo", "Custo do posto", E.totCur, function (C) { return [q("base", C), q("enc", C), q("ben", C), q("ins", C)].join("+"); }, 1, E.totL); A.add();
    A.add(c("Formação do preço", E.head), c("Valor", E.headR)); var U = {}, u = function (k, nome2, v, fx, e1, e2) { U[k] = A.add(c(nome2, e1 || E.lbl), c(v, e2 || D, fx)); };
    u("custo", "Custo do posto", x.custo, TC + R.custo); u("preco", "Preço antes de CBS e IBS", x.preco, "B" + U.custo + "/(1-" + P.di + "-" + P.mg + "-" + P.iss + ")");
    u("di", "Despesas indiretas", x.di, "B" + U.preco + "*" + P.di); u("iss", "ISS", x.iss, "B" + U.preco + "*" + P.iss); u("margem", "Margem", x.margem, "B" + U.preco + "*" + P.mg); u("cbs", "CBS e IBS (sobre o preço sem ISS)", x.cbs, "(B" + U.preco + "-B" + U.iss + ")*" + P.cbs); u("liquido", "Margem líquida, após IRPJ e CSLL", x.liquido, "B" + U.margem + "*(1-" + P.ir + "-" + P.cs + ")");
    u("unit", "Preço por posto, por mês", x.unit, "ROUND(B" + U.preco + "+B" + U.cbs + ",2)", E.desL, E.desCur);
    var Q = "'" + nome + "'!"; ["base", "enc", "ben", "ins"].forEach(function (k) { U[k] = TC + R[k]; }); ["custo", "di", "iss", "margem", "cbs", "liquido", "unit"].forEach(function (k) { U[k] = "B" + U[k]; }); for (var k in U) U[k] = Q + U[k]; return U;
  });

  // Resumo
  RES.add(c("GRUPO ÂNCORA · POSTOS DE SERVIÇO", E.kick)); RES.add(c("Planilha de custo (uso interno)", E.tit)); RES.add(c("Emitido em " + new Date().toLocaleDateString("pt-BR") + ". Quantidades em amarelo podem ser alteradas.", E.nota)); RES.add();
  [["Orçamento", o.num ? "Orçamento Posto " + o.num : "Ainda não salvo"], ["Cliente", o.cli.nome || "Não escolhido"], ["CNPJ / CPF", docDocumento(o.cli.documento)], ["Cidade", o.cli.cidade || ""]].forEach(function (l) { if (l[1]) RES.add(c(l[0], E.lbl), c(l[1], E.def)); });
  RES.add(); RES.add(c("Posto", E.head), c("Horário", E.head), c("Postos", E.headR), c("Custo por posto", E.headR), c("Preço por posto", E.headR), c("Total por mês", E.headR));
  var i0 = RES.l.length + 1; r.postos.forEach(function (x, i) { var n = RES.l.length + 1; RES.add(c(i + 1 + ". " + x.nome, E.lbl), c(x.horario.nome, E.lbl), c(x.p.q, E.inInt), c(x.custo, E.cur, ref[i].custo), c(x.unit, E.cur, ref[i].unit), c(x.total, E.cur, "C" + n + "*E" + n)); });
  var i1 = RES.l.length, nt = RES.add(c("Valor mensal da proposta", E.desL), c("", E.desL), c("", E.desL), c("", E.desL), c("", E.desL), c(r.total, E.desCur, "SUM(F" + i0 + ":F" + i1 + ")")); RES.add();
  RES.add(c("Para onde vai o dinheiro", E.head), c("Valor por mês", E.headR), c("% do total", E.headR));
  var somaQ = function (k) { return ref.map(function (u, i) { return "$C$" + (i0 + i) + "*" + u[k]; }).join("+"); }, comp = function (nome, k, e1, e2) { var n = RES.l.length + 1; RES.add(c(nome, e1 || E.lbl), c(r.tot[k], e2 || E.cur, somaQ(k)), c(r.tot[k] / r.total, E.pct, "B" + n + "/$F$" + nt)); };
  comp("Salários e adicionais", "base"); comp("Encargos e provisões", "enc"); comp("Benefícios", "ben"); comp("Uniforme, curso e veículo", "ins"); comp("Despesas indiretas", "di"); comp("ISS", "iss"); comp("Margem", "margem"); comp("CBS e IBS", "cbs");
  RES.add(); comp("Custo total", "custo", E.totL, E.totCur); comp("Margem líquida, após IRPJ e CSLL", "liquido", E.totL, E.totCur); RES.add(); RES.add(c("Documento de uso interno. Não enviar ao cliente.", E.nota));

  var H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', NS = "http://schemas.openxmlformats.org/", files = [];
  files.push(["[Content_Types].xml", H + '<Types xmlns="' + NS + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + abas.map(function (_, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join("") + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>']);
  files.push(["_rels/.rels", H + '<Relationships xmlns="' + NS + 'package/2006/relationships"><Relationship Id="rId1" Type="' + NS + 'officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>']);
  files.push(["xl/workbook.xml", H + '<workbook xmlns="' + NS + 'spreadsheetml/2006/main" xmlns:r="' + NS + 'officeDocument/2006/relationships"><sheets>' + abas.map(function (a, i) { return '<sheet name="' + esc(a.nome) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") + '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>']);
  files.push(["xl/_rels/workbook.xml.rels", H + '<Relationships xmlns="' + NS + 'package/2006/relationships">' + abas.map(function (_, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + NS + 'officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join("") + '<Relationship Id="rId' + (abas.length + 1) + '" Type="' + NS + 'officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>']);
  files.push(["xl/styles.xml", xlsEstilos()]);
  abas.forEach(function (a, i) {
    var sd = a.l.map(function (l, n) { return '<row r="' + (n + 1) + '">' + l.map(function (x, j) { var at = '<c r="' + L[j] + (n + 1) + '" s="' + x.s + '"'; return typeof x.v === "number" ? at + ">" + (x.f ? "<f>" + esc(x.f) + "</f>" : "") + "<v>" + x.v + "</v></c>" : at + ' t="inlineStr"><is><t xml:space="preserve">' + esc(x.v) + "</t></is></c>"; }).join("") + "</row>"; }).join("");
    files.push(["xl/worksheets/sheet" + (i + 1) + ".xml", H + '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>' + a.larg.map(function (w, j) { return '<col min="' + (j + 1) + '" max="' + (j + 1) + '" width="' + w + '" customWidth="1"/>'; }).join("") + "</cols><sheetData>" + sd + '</sheetData><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="1"/></worksheet>']);
  });
  return xlsZip(files);
}
