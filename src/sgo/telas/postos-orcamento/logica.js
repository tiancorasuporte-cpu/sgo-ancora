/* Orçamento de postos em 3 passos. O cálculo está em calculo.js e os documentos em documentos.js. */
var $ = function (i) { return document.getElementById(i); };
var R = DOC_BRL, N = DOC_PCT, API = "/api/orcamento-postos";
var FUNCOES = Object.keys(POSTO_PADRAO.F); // ordem fixa: o banco não guarda a ordem das chaves
var S = null, B = { itens: [], param: null, pode: {}, filtro: "", anteriores: 0 }, V = 0, PE = null, cid = 0, ocupado = false;

function el(t, a) {
  var e = document.createElement(t);
  for (var k in a || {}) if (a[k] != null) k.slice(0, 2) === "on" ? (e[k] = a[k]) : e.setAttribute(k, a[k]);
  for (var i = 2; i < arguments.length; i++) if (arguments[i] != null) e.append(arguments[i]);
  return e;
}
function toast(t) { var e = $("toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.remove("on"); }, 4000); }
function api(m, u, b) {
  return fetch(API + u, { method: m, credentials: "same-origin", headers: { "content-type": "application/json", "x-sgo": "1" }, body: b ? JSON.stringify(b) : undefined }).then(function (r) {
    if (r.status === 401) { (window.top || window).location.href = "/login"; throw new Error("Sessão expirada"); }
    return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.erro || "Erro " + r.status); e.passo = d.passo; e.param = d.param; throw e; } return d; });
  });
}
function data(s) { return s ? new Date(s).toLocaleDateString("pt-BR") : ""; }
function copia(o) { return JSON.parse(JSON.stringify(o)); }
function dados() { return { posts: S.posts, A: S.A, iss: S.iss, mg: S.mg }; }
/** O que muda o orçamento: compara com o que está salvo. Ajuste igual à convenção não conta. */
function marca() {
  var A = {};
  S.posts.forEach(function (p) { var a = S.A[p.f] || {}, c = S.par.dados.F[p.f]; ["sal", "gr", "moto"].forEach(function (k) { if (a[k] != null && a[k] !== c[k]) (A[p.f] = A[p.f] || {})[k] = a[k]; }); });
  return JSON.stringify([S.cli && S.cli.id, S.par.id, S.iss, S.mg, S.mot, S.posts.map(function (p) { return [p.f, p.h, p.q, p.iv, p.vr].concat(p.h === "hora" ? [p.dd.slice().sort(), p.de, p.ate, p.qc, p.dom, p.bn, p.vh, p.vu] : []); }), Object.keys(A).sort().map(function (f) { return [f, A[f].sal, A[f].gr, A[f].moto]; })]);
}
function mudou() { return S.base !== marca(); }
function novo() {
  var g = B.param.dados.G;
  S = { id: 0, num: "", versao: 0, cli: null, par: B.param, iss: g.iss, mg: g.mg, mot: "", A: {}, passo: 0, lib: null, criado_por: "", posts: [{ f: "porteiro", h: "h24", q: 1, iv: 0.5, vr: 0 }] };
  S.base = marca();
}
function deItem(r, passo) {
  var i = r.item;
  S = { id: i.id, num: i.num, versao: i.versao, cli: { id: i.parceiro_id, nome: i.cliente, razao: i.parceiro.razao, documento: i.parceiro.documento, cidade: limpaCidade(i.parceiro.cidade) }, par: r.param, iss: i.dados.iss, mg: i.dados.mg, mot: i.lib.motivo, A: i.dados.A || {}, posts: i.dados.posts, passo: passo || 0, lib: i.lib, criado_por: i.criado_por, em: i.atualizado_em, por: i.atualizado_por };
  S.base = marca();
}
function limpaCidade(c) { return String(c || "").replace(/\s*\([A-Z]{2}\)\s*$/, ""); }
function minimo() { return B.param.dados.G.mm; }
/** Precisa de liberação? Uma margem já liberada vale enquanto não baixar dela. */
function falta() { return S.mg < minimo() && !(S.lib && S.lib.status === "liberada" && S.lib.margem != null && S.mg >= S.lib.margem); }
function sair() { return !mudou() || confirm("Há alterações não salvas neste orçamento. Continuar mesmo assim?"); }

/* ---------- campos ---------- */
function campo(rot, o, k, at, dep) { var i = "c" + cid++, inp = el("input", Object.assign({ id: i, type: "number", min: 0, step: 0.01 }, at || {})); inp.value = o[k]; inp.oninput = function () { o[k] = inp.value === "" ? NaN : Number(inp.value); (dep || calc)(); }; return el("div", {}, el("label", { for: i }, rot), inp); }
function escolha(rot, o, k, op) { var i = "c" + cid++, s = el("select", { id: i }); op.forEach(function (x) { s.append(el("option", { value: x[0] }, x[1])); }); s.value = o[k]; s.onchange = function () { o[k] = Number(s.value); calc(); }; return el("div", {}, el("label", { for: i }, rot), s); }
function hora(rot, o, k, dep) { var i = "c" + cid++, inp = el("input", { id: i, type: "time" }); inp.value = o[k]; inp.oninput = function () { o[k] = inp.value; dep(); calc(); }; return el("div", {}, el("label", { for: i }, rot), inp); }
function grade() { var g = el("div", { class: "g" }); [].slice.call(arguments).forEach(function (x) { if (x) g.append(x); }); return g; }
function linhas(b, L) { b.replaceChildren.apply(b, L.map(function (l) { return el("div", { class: "r" }, el("span", {}, l[0]), el("span", {}, R(l[1]))); })); }

/** Campos do posto por hora: dias, horário e quem cobre. dep é chamada quando o horário muda. */
function porHora(p, op, dep) {
  if (p.h !== "hora") return [];
  var dias = el("div", { class: "dias", role: "group", "aria-label": "Dias da semana" });
  [[1, "Seg"], [2, "Ter"], [3, "Qua"], [4, "Qui"], [5, "Sex"], [6, "Sáb"], [0, "Dom"]].forEach(function (x) { dias.append(el("button", { type: "button", class: "o", "aria-pressed": String(p.dd.includes(x[0])), onclick: function () { var i = p.dd.indexOf(x[0]); i < 0 ? p.dd.push(x[0]) : p.dd.splice(i, 1); desenharPostos(); calc(); } }, x[1])); });
  var free = p.qc === "free";
  return [el("div", { class: "ph" }, el("p", { class: "rot" }, "Dias da semana"), dias, grade(hora("Começa às", p, "de", dep), hora("Termina às", p, "ate", dep)),
    el("p", { class: "rot mt" }, "Quem cobre"), op("Quem cobre", Object.keys(POSTO_COBRE), "qc", function (c) { return [POSTO_COBRE[c].nome, el("small", {}, POSTO_COBRE[c].dica)]; }),
    grade(free ? campo("Valor combinado (R$)", p, "vh") : null, free ? escolha("O valor é", p, "vu", [[0, "Por hora"], [1, "Por dia"]]) : null,
      !free && p.dd.includes(0) ? escolha("Domingo", p, "dom", [[1, "Com adicional de " + N(S.par.dados.G.hd)], [0, "Sem adicional de domingo"]]) : null,
      p.qc === "reg" ? escolha("Cesta, PPR e prêmio", p, "bn", [[1, "Valor inteiro"], [0, "Proporcional às horas"]]) : null),
    el("p", { class: "m mt phr" }))];
}
/** Intervalo: no posto por hora só existe acima de 4 horas seguidas, e o freelancer já recebe o horário todo. */
function campoIntervalo(p) {
  if (p.h === "com") return null;
  if (p.h !== "hora") return escolha("Intervalo de almoço", p, "iv", [[0.5, "Meia hora paga"], [1, "1 hora paga"], [0, "Outra pessoa rende"]]);
  var d = postoJanela(p).dur;
  return p.qc === "free" || !(d > 4) ? null : escolha("Intervalo de " + (d > 6 ? "1 hora" : "15 minutos"), p, "iv", [[p.iv || 0.5, "Trabalha no intervalo e recebe"], [0, "Não trabalha e não recebe"]]);
}
function desenharPostos() {
  var F = S.par.dados.F;
  $("lista").replaceChildren.apply($("lista"), S.posts.map(function (p, i) {
    var op = function (rot, chaves, k, txt) { var g = grade(); g.setAttribute("role", "group"); g.setAttribute("aria-label", rot); chaves.forEach(function (c) { var b = el("button", { type: "button", class: "o", "aria-pressed": String(p[k] === c), onclick: function () { p[k] = c; if (c === "hora" && !p.dd) Object.assign(p, copia(POSTO_HORA_PADRAO)); desenharPostos(); calc(); } }); b.append.apply(b, txt(c)); g.append(b); }); return g; };
    // o intervalo depende da duração: troca só este campo, para não tirar o foco de quem digita a hora
    var iv = el("div"), verIv = function () { var c = campoIntervalo(p); iv.hidden = !c; iv.replaceChildren(c || ""); }; verIv();
    var t = el("div", { class: "t" }, el("h3", {}, "Posto " + (i + 1)), el("b", { class: "vp" }));
    if (S.posts.length > 1) t.append(el("button", { type: "button", "aria-label": "Remover posto " + (i + 1), onclick: function () { S.posts.splice(i, 1); desenharPostos(); calc(); } }, "Remover"));
    return el.apply(null, ["div", { class: "c" }, t, op("Função", FUNCOES, "f", function (c) { return [F[c].nome]; }), op("Horário", Object.keys(POSTO_HORARIOS), "h", function (c) { return [POSTO_HORARIOS[c].nome, el("small", {}, POSTO_HORARIOS[c].dica)]; })].concat(porHora(p, op, verIv), [
      grade(campo("Quantos postos iguais", p, "q", { min: 1, step: 1 }), iv, escolha("Refeição", p, "vr", [[0, "Cliente fornece"], [1, "Âncora paga vale-refeição"]]))]));
  }));
}
function usadas() { return S.posts.map(function (p) { return p.f; }).filter(function (f, i, a) { return a.indexOf(f) === i; }); }
function desenharSalarios() {
  $("sals").replaceChildren.apply($("sals"), usadas().map(function (f) {
    var c = S.par.dados.F[f], a = (S.A[f] = Object.assign({ sal: c.sal, gr: c.gr, moto: c.moto }, S.A[f]));
    var nota = el("p", { class: "m mt" }), ver = function () { var d = []; if (a.sal !== c.sal) d.push("salário " + R(c.sal)); if (a.gr !== c.gr) d.push("gratificação " + N(c.gr)); if (a.moto !== c.moto) d.push("veículo " + R(c.moto)); nota.textContent = d.length ? "Diferente da convenção: " + d.join(", ") + "." : "Igual à convenção cadastrada."; calc(); };
    var x = el("div", { class: "c" }, el("div", { class: "t" }, el("h3", {}, c.nome)), grade(campo("Salário base (R$)", a, "sal", {}, ver), campo("Gratificação (%)", a, "gr", { step: 0.5 }, ver), c.moto || a.moto ? campo("Veículo por posto, por mês (R$)", a, "moto", {}, ver) : null), nota, S.posts.some(function (p) { return p.f === f && p.h === "hora" && p.qc === "free"; }) ? el("p", { class: "m" }, "O posto coberto por freelancer não usa este salário, e sim o valor combinado no passo 1.") : null);
    ver(); return x;
  }));
}
function cliente() {
  var i = $("cli-i"), t = $("cli").value.trim();
  i.className = "m" + (S.cli ? " ok" : t ? " warn" : "");
  i.textContent = S.cli ? "✓ " + ([S.cli.razao !== S.cli.nome ? S.cli.razao : "", docDocumento(S.cli.documento), S.cli.cidade].filter(Boolean).join(" · ") || "Cliente do cadastro") : t ? "Escolha o cliente na lista. Se não existir, cadastre em Cadastros › Clientes e fornecedores." : "Vem do cadastro de clientes do sistema.";
}

/* ---------- resultado ---------- */
function calc() {
  if (!S) return null;
  var d = dados(), v = postoValidar(d, S.par.dados), dif = mudou(), st = S.lib && S.lib.status;
  $("erro").textContent = "";
  document.querySelectorAll(".st button").forEach(function (b, i) { i === S.passo ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current"); });
  [0, 1, 2].forEach(function (i) { $("s" + i).hidden = i !== S.passo; });
  $("vo").hidden = !S.passo;
  var dc = $("doc"); dc.replaceChildren(el("span", {}, S.id ? "Orçamento Posto " + S.num : "Novo orçamento"));
  if (S.id) dc.append(el("span", { class: "chip " + (dif ? "pend" : "ok") }, dif ? "Alterações não salvas" : "Salvo"));
  if (st && st !== "ok") dc.append(chipLib(st));
  if (S.id || dif) dc.append(el("button", { type: "button", onclick: function () { if (sair()) { novo(); tudo(); $("cli").focus(); } } }, "Começar outro"));
  var baixa = S.mg < minimo(), f = falta();
  $("al").hidden = !(baixa && f && !(st === "pendente" && !dif));
  $("alt").textContent = "Margem de " + N(S.mg) + ", abaixo do mínimo de " + N(minimo()) + ". " + (B.pode.desc ? "Você pode liberar: ao salvar, o desconto fica registrado no seu nome." : "A proposta do cliente só sai depois de liberada.");
  liberacao(dif);
  $("aviso").replaceChildren(); if (S.par.id !== B.param.id) $("aviso").append(el("div", { class: "box", style: "margin:0 0 16px" }, el("p", {}, "Este orçamento usa os parâmetros de " + data(S.par.em) + ". Há uma versão mais nova, de " + data(B.param.em) + "."), el("div", { class: "bts" }, el("button", { type: "button", onclick: function () { S.par = B.param; S.A = {}; tudo(); toast("Parâmetros atualizados. Confira os salários e o preço."); } }, "Usar os parâmetros atuais"))));
  var av = $("av"); av.disabled = ocupado; av.hidden = S.passo === 2 && !B.pode.usar;
  av.textContent = S.passo < 2 ? "Continuar" : !dif && S.id ? "Salvo" : f && !B.pode.desc ? "Salvar e pedir liberação" : "Salvar orçamento";
  if (S.passo === 2 && S.id && !dif) av.disabled = true;
  if (v) { $("rs").textContent = "Confira os campos"; $("tt").textContent = "—"; $("erro").textContent = v.erro; document.querySelectorAll(".vp,.phr").forEach(function (e) { e.textContent = ""; }); $("liq").textContent = ""; documentos(dif, true); return null; }
  var r = postoOrcamento(d, S.par.dados), t = r.tot, G = S.par.dados.G;
  document.querySelectorAll(".vp").forEach(function (e, i) { e.textContent = r.postos[i] ? R(r.postos[i].total) + " por mês" : ""; });
  var ph = r.postos.filter(function (x) { return x.p.h === "hora"; });
  document.querySelectorAll(".phr").forEach(function (e, i) { var x = ph[i], k = x && x.turnos[0]; e.textContent = x ? docHoras(x) + (k.dur < G.hm && !(x.p.qc === "free" && x.p.vu) ? " Cobrado pelo mínimo de " + docNumHora(G.hm) + " por dia." : "") + (x.n > 1 ? " Precisa de " + x.n + " pessoas para respeitar 44 horas por semana e a folga." : "") + " Feriados não têm acréscimo na conta." : ""; });
  linhas($("pp"), r.postos.map(function (x) { return [(x.p.q > 1 ? x.p.q + "x " : "") + x.nome + ", " + x.horario.nome.toLowerCase(), x.total]; }).concat([["Total por mês", r.total]]));
  linhas($("br"), [["Salários e adicionais", t.base], ["Encargos, férias, 13º e rescisão", t.enc], ["Benefícios", t.ben], ["Uniforme, curso e veículo", t.ins], ["Despesas indiretas (" + N(G.di) + ")", t.di], ["ISS (" + N(S.iss) + ")", t.iss], ["Margem (" + N(S.mg) + ")", t.margem], ["CBS e IBS (" + N(G.cbs) + ")", t.cbs], ["Total por mês", r.total]]);
  $("liq").textContent = "Sobram " + R(t.liquido) + " por mês depois de IRPJ e CSLL.";
  $("rs").textContent = r.qtd + (r.qtd === 1 ? " posto, " : " postos, ") + r.pessoas + (r.pessoas === 1 ? " pessoa" : " pessoas") + ", por mês"; $("tt").textContent = R(r.total);
  documentos(dif, false);
  return r;
}
function chipLib(s) { return el("span", { class: "chip " + ({ pendente: "pend", liberada: "ok", recusada: "rec" })[s] }, ({ pendente: "Aguardando liberação", liberada: "Margem liberada", recusada: "Margem recusada" })[s]); }
function documentos(dif, erro) {
  var st = S.lib && S.lib.status, ok = S.id && !dif && !erro && (st === "ok" || st === "liberada");
  $("d-cli").disabled = !ok; $("d-int").disabled = $("d-xls").disabled = erro || !S.id || dif;
  $("dm").textContent = !S.id || dif ? "Salve o orçamento para gerar os documentos." : ok ? "O PDF do cliente não mostra custo nem margem." : "O PDF do cliente fica bloqueado até a margem ser liberada. Os internos já podem ser gerados.";
}
var libChave = "";
function liberacao(dif) {
  var l = S.lib, b = $("lib"), chave = JSON.stringify([S.id, S.versao, dif, l]);
  if (chave === libChave) return; libChave = chave; b.replaceChildren();
  if (!l || l.status === "ok" || !l.status) return;
  var x = el("div", { class: "box" });
  if (l.status === "pendente") {
    x.append(el("p", {}, "Liberação pedida por " + l.pedidoPor + ". Motivo: " + l.motivo));
    if (B.pode.desc && !dif) {
      var ob = el("textarea", { rows: 2, maxlength: 500, "aria-label": "Observação da resposta", placeholder: "Observação (obrigatória para recusar)" });
      var ir = function (ok) { if (!ok && !ob.value.trim()) { ob.focus(); toast("Explique o motivo da recusa."); return; } acao(api("POST", "/" + S.id + "/liberacao", { ok: ok, obs: ob.value, versao: S.versao }), function (r) { deItem(r, 2); toast(ok ? "Margem liberada." : "Pedido recusado."); }); };
      x.append(ob, el("div", { class: "bts" }, el("button", { type: "button", class: "p", onclick: function () { ir(true); } }, "Liberar margem"), el("button", { type: "button", onclick: function () { ir(false); } }, "Recusar")));
    }
  } else x.append(el("p", {}, (l.status === "liberada" ? "Margem de " + N(l.margem) + " liberada por " : "Pedido recusado por ") + l.por + " em " + data(l.em) + "." + (l.obs ? " " + l.obs : "") + (l.status === "recusada" ? " Ajuste a margem ou o motivo e salve de novo." : "")));
  b.append(x);
}

/* ---------- salvar e documentos ---------- */
function acao(p, ok) { ocupado = true; calc(); return p.then(function (r) { ocupado = false; ok(r); return recarregar().then(tudo); }).catch(function (e) { ocupado = false; if (e.param) B.param = e.param; if (e.passo != null) passo(e.passo); else calc(); $("erro").textContent = e.message; }); }
function recarregar() { return api("GET", "/").then(function (d) { B.itens = d.itens; B.param = d.param; B.pode = d.pode; B.anteriores = d.anteriores; B.eu = d.eu; }); }
/** Erro que impede sair do passo n (ou ""). */
function trava(n) {
  if (n === 0 && !S.cli) return "Escolha o cliente na lista do cadastro.";
  var v = postoValidar(dados(), S.par.dados); if (v && v.passo <= n) return v.erro;
  return n === 2 && falta() && !S.mot.trim() ? "Explique o motivo do desconto." : "";
}
function passo(n) { S.passo = n; if (n === 1) desenharSalarios(); calc(); window.scrollTo(0, 0); }
function ir(n) { for (var i = 0; i < n; i++) { var e = trava(i); if (e) { passo(i); $("erro").textContent = e; if (i === 0 && !S.cli) $("cli").focus(); return; } } passo(n); }
function salvar() {
  for (var i = 0; i < 3; i++) { var e = trava(i); if (e) { if (i !== S.passo) passo(i); $("erro").textContent = e; if (i === 2 && falta()) $("mot").focus(); return; } }
  acao(api(S.id ? "PUT" : "POST", S.id ? "/" + S.id : "/", { parceiro_id: S.cli.id, dados: dados(), param_id: S.par.id, motivo: S.mot, versao: S.versao }), function (r) { deItem(r, 2); toast(r.item.lib.status === "pendente" ? "Salvo. O pedido de liberação aparece no Painel." : "Orçamento Posto " + r.item.num + " salvo."); });
}
function gerar(tipo) {
  try {
    var o = { tipo: tipo, num: S.num, cli: S.cli, dados: copia(dados()), par: S.par.dados, parData: data(S.par.em), lib: S.lib, calc: postoOrcamento(dados(), S.par.dados) }, xls = tipo === "excel", b = xls ? docExcel(o) : docPdf(o), u = URL.createObjectURL(b);
    var nome = ((tipo === "cliente" ? "Orcamento" : "Custo interno") + " Posto " + S.num + " - " + S.cli.nome).replace(/[\\/:*?"<>|]/g, "") + (xls ? ".xlsx" : ".pdf");
    var baixar = function () { var a = el("a", { href: u, download: nome }); document.body.append(a); a.click(); a.remove(); };
    if (xls) { baixar(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); toast("Planilha gerada."); return; }
    var ov = el("div", { class: "ov", role: "dialog", "aria-modal": "true", "aria-label": tipo === "cliente" ? "PDF do cliente" : "PDF interno" }), fechar = function () { ov.remove(); URL.revokeObjectURL(u); document.removeEventListener("keydown", esc); }, esc = function (e) { if (e.key === "Escape") fechar(); };
    var bt = el("button", { type: "button", class: "p", onclick: baixar }, "Baixar PDF");
    ov.append(el("div", { class: "bts" }, bt, el("button", { type: "button", onclick: fechar }, "Fechar")), el("iframe", { src: u, title: nome })); document.querySelector(".po").append(ov); document.addEventListener("keydown", esc); bt.focus();
  } catch (e) { $("erro").textContent = e.message; }
}

/* ---------- lista ---------- */
function norm(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
function resumo(i) { return i.dados.posts.map(function (p) { return (p.q > 1 ? p.q + "x " : "") + (POSTO_PADRAO.F[p.f] || {}).nome + " " + postoHorario(p).nome.toLowerCase(); }).join(", "); }
function abrir(id) { return api("GET", "/" + id).then(function (r) { deItem(r, 2); V = 0; tudo(); }).catch(function (e) { toast(e.message); }); }
function desenharLista() {
  var q = norm($("bus").value).split(/\s+/).filter(Boolean), pend = B.itens.filter(function (i) { return i.lib.status === "pendente"; }).length;
  $("flt").replaceChildren.apply($("flt"), [["", "Todos (" + B.itens.length + ")"], ["pendente", "Aguardando liberação (" + pend + ")"]].map(function (f) { return el("button", { type: "button", "aria-pressed": String(B.filtro === f[0]), onclick: function () { B.filtro = f[0]; desenharLista(); } }, f[1]); }));
  var L = B.itens.filter(function (i) { var t = norm([i.num, i.cliente, i.parceiro.razao, i.parceiro.documento, i.parceiro.cidade, resumo(i), i.criado_por, i.atualizado_por].join(" ")); return (!B.filtro || i.lib.status === B.filtro) && q.every(function (x) { return t.includes(x); }); });
  $("tab").replaceChildren.apply($("tab"), L.length ? L.map(function (i) {
    var b = el("button", { type: "button", class: "li", onclick: function () { if (S.id === i.id ? !mudou() || sair() : sair()) abrir(i.id); } }, el("b", {}, i.num), el("span", {}, el("b", {}, i.cliente), el("small", {}, [docDocumento(i.parceiro.documento), limpaCidade(i.parceiro.cidade)].filter(Boolean).join(" · "))), el("span", { class: "d" }, resumo(i), el("small", {}, data(i.atualizado_em) + " · " + i.atualizado_por + " · margem " + N(i.margem))), i.lib.status === "ok" ? el("span") : chipLib(i.lib.status), el("span", { class: "v" }, R(i.total)));
    var pode = B.pode.admin || (B.pode.usar && i.criado_por === B.eu);
    return el("div", { class: "linha" }, b, pode ? el("button", { type: "button", class: "x", "aria-label": "Excluir orçamento " + i.num, onclick: function () { if (confirm("Excluir o Orçamento Posto " + i.num + ", de " + i.cliente + "?")) api("DELETE", "/" + i.id).then(function () { if (S.id === i.id) novo(); toast("Orçamento excluído."); return recarregar().then(tudo); }).catch(function (e) { toast(e.message); }); } }, "Excluir") : null);
  }) : [el("div", { class: "c vz" }, B.itens.length ? "Nenhum orçamento encontrado." : "Nenhum orçamento salvo ainda.")]);
  $("ant").replaceChildren(); $("ant").append(el("a", { href: "/comercial/postos-anterior" }, "Abrir a tela anterior" + (B.anteriores ? " (" + B.anteriores + (B.anteriores === 1 ? " orçamento salvo nela)" : " orçamentos salvos nela)") : ""))); $("ant").style.margin = "18px 0 30px";
}

/* ---------- convenções e parâmetros ---------- */
function rotulo(c) { return c[1] + (c[2] === "pct" ? " (%)" : c[2] === "cur" ? " (R$)" : ""); }
function desenharParametros() {
  var pode = B.pode.par, nada = function () { bot.disabled = false; er.textContent = ""; }, box = $("pcampos"); PE = copia(B.param.dados);
  $("pinfo").textContent = (pode ? "Vale para os orçamentos novos; os já salvos não mudam." : "Só consulta. Para alterar, peça a permissão ao administrador.") + " Última alteração: " + data(B.param.em) + ", " + B.param.por + ".";
  var cx = function (t, cs, o) { var g = grade.apply(null, cs.map(function (c) { return campo(rotulo(c), o, c[0], pode ? {} : { disabled: "" }, nada); })); return el("div", { class: "c" }, el("div", { class: "t" }, el("h3", {}, t)), g); };
  var er = el("p", { class: "cli warn", role: "alert", style: "color:#8E1D12" }), bot = el("button", { type: "button", class: "p", disabled: "" }, "Salvar parâmetros");
  bot.onclick = function () {
    var e = postoValidarPar(PE); if (e) { er.textContent = e; return; }
    bot.disabled = true;
    api("PUT", "/parametros", { base: B.param.id, dados: PE }).then(function (r) { var seguir = !S.id; B.param = r.param; if (seguir) { var limpo = !mudou(); S.par = r.param; S.A = {}; if (limpo) { S.iss = r.param.dados.G.iss; S.mg = r.param.dados.G.mg; S.base = marca(); } } tudo(); toast("Parâmetros salvos."); }).catch(function (e2) { bot.disabled = false; er.textContent = e2.message; });
  };
  box.replaceChildren(cx("Regras da empresa", POSTO_CAMPOS_G.filter(function (c) { return c[3] === "regras"; }), PE.G));
  FUNCOES.forEach(function (f) { box.append(cx(PE.F[f].nome, POSTO_CAMPOS_F, PE.F[f])); });
  box.append(cx("Encargos e horas", POSTO_CAMPOS_G.filter(function (c) { return c[3] === "encargos"; }), PE.G));
  if (pode) box.append(er, el("div", { class: "bts", style: "margin-bottom:30px" }, bot));
}

/* ---------- tela ---------- */
function tudo() {
  [0, 1, 2].forEach(function (i) { $("v" + i).hidden = i !== V; }); $("barra").hidden = V !== 0; $("doc").hidden = V !== 0;
  document.querySelectorAll(".tabs button").forEach(function (b, i) { b.setAttribute("aria-pressed", String(i === V)); });
  $("nsal").textContent = B.itens.length ? "(" + B.itens.length + ")" : "";
  if (V === 1) desenharLista(); else if (V === 2) desenharParametros();
  $("cli").value = S.cli ? S.cli.nome : $("cli").value && !S.id && mudou() ? $("cli").value : ""; $("iss").value = S.iss; $("mg").value = $("mr").value = S.mg; $("mot").value = S.mot;
  cliente(); desenharPostos(); if (S.passo === 1) desenharSalarios(); calc();
}
document.querySelectorAll(".tabs button").forEach(function (b, i) { b.onclick = function () { V = i; tudo(); window.scrollTo(0, 0); if (i === 1) recarregar().then(function () { if (V === 1) desenharLista(); }).catch(function () {}); }; });
document.querySelectorAll(".st button").forEach(function (b, i) { b.onclick = function () { ir(i); }; });
$("add").onclick = function () { S.posts.push({ f: "porteiro", h: "dia", q: 1, iv: 0.5, vr: 0 }); desenharPostos(); calc(); };
$("vo").onclick = function () { passo(S.passo - 1); };
$("av").onclick = function () { S.passo < 2 ? ir(S.passo + 1) : salvar(); };
$("cli").addEventListener("input", function (e) { if (!e.isTrusted) return; if (S.cli && $("cli").value.trim() !== S.cli.nome) S.cli = null; cliente(); calc(); });
$("cli").addEventListener("sgo-busca", function (e) { var x = e.detail.item; S.cli = { id: Number(x.id), nome: x.fantasia || x.razao, razao: x.razao, documento: x.documento, cidade: limpaCidade(x.cidade) }; $("cli").value = S.cli.nome; cliente(); calc(); });
$("iss").oninput = function () { S.iss = $("iss").value === "" ? NaN : Number($("iss").value); calc(); };
$("mg").oninput = function () { S.mg = $("mg").value === "" ? NaN : Number($("mg").value); $("mr").value = S.mg || 0; calc(); };
$("mr").oninput = function () { S.mg = Number($("mr").value); $("mg").value = S.mg; calc(); };
$("mot").oninput = function () { S.mot = $("mot").value; calc(); };
$("bus").oninput = function () { if (V !== 1 && $("bus").value) { V = 1; tudo(); } else desenharLista(); }; // a busca do topo também abre a lista
$("d-cli").onclick = function () { gerar("cliente"); }; $("d-int").onclick = function () { gerar("interno"); }; $("d-xls").onclick = function () { gerar("excel"); };
document.querySelector(".po").style.visibility = "hidden";
recarregar().then(function () {
  novo(); document.querySelector(".po").style.visibility = ""; tudo();
  var id = new URLSearchParams(location.search).get("orc"); if (id && /^\d+$/.test(id)) abrir(id);
}).catch(function (e) { document.querySelector(".po").style.visibility = ""; document.querySelector(".po").replaceChildren(el("div", { class: "c vz" }, e.message)); });
