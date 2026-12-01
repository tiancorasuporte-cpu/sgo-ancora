/* Lógica original da tela do SGO (executada pelo motor de telas isoladas: src/sgo/lib/tela-isolada.ts). */

"use strict";
var TIPOS = { pedido: { nome: "Pedido · instalação", curto: "Pedido", c: "var(--t-pedido)" }, manut: { nome: "Manutenção", curto: "Manut.", c: "var(--t-manut)" }, monit: { nome: "Monitoramento", curto: "Monit.", c: "var(--t-monit)" }, prev: { nome: "Manutenção preventiva", curto: "Prev.", c: "var(--t-prev)" }, ret: { nome: "Retrabalho", curto: "Retrab.", c: "var(--t-ret)" }, gar: { nome: "Garantia", curto: "Garant.", c: "var(--t-gar)" }, visita: { nome: "Orçamento · visita", curto: "Orç.", c: "var(--t-visita)" } };
var ORDEM = ["pedido", "manut", "monit", "prev", "ret", "gar", "visita"];
var MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
var hoje = new Date(), S = { ano: hoje.getFullYear(), mes: hoje.getMonth(), d: null, aba: "tec", f: { tipo: "", equipe: "", tec: "", aux: "" } };
try { var u = new URLSearchParams(location.search).get("mes"); if (/^\d{4}-\d{2}$/.test(u)) { S.ano = +u.slice(0, 4); S.mes = +u.slice(5) - 1; } } catch (e) {}
function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function brl(v) { return (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function pad(n) { return (n < 10 ? "0" : "") + n; }
function horas(min) { min = Math.round(min || 0); return Math.floor(min / 60) + "h" + pad(min % 60); }
function ini(n) { var p = String(n || "?").trim().split(/\s+/); return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase(); }
function dbr(iso) { return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) : ""; }
function api(u) { return fetch(u, { credentials: "same-origin", headers: { "x-sgo": "1" } }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.erro || "Erro " + r.status); return j; }); }); }
function periodo() { var de = S.ano + "-" + pad(S.mes + 1) + "-01", ult = new Date(S.ano, S.mes + 1, 0).getDate(); return { de: de, ate: S.ano + "-" + pad(S.mes + 1) + "-" + pad(ult) }; }
function carregar() {
  $("#m-txt").textContent = MESES[S.mes] + " " + S.ano;
  $("#corpo").innerHTML = '<div class="vazio">Carregando…</div>';
  var p = periodo();
  api("/api/relatorios/os?de=" + p.de + "&ate=" + p.ate).then(function (d) { S.d = d; opcoes(); desenhar(); }).catch(function (e) { $("#corpo").innerHTML = '<div class="erro">' + esc(e.message) + "</div>"; });
}
function uniq(l) { var o = []; l.forEach(function (x) { if (x && o.indexOf(x) < 0) o.push(x); }); return o.sort(function (a, b) { return a.localeCompare(b, "pt-BR"); }); }
function opcoes() {
  var os = S.d.os;
  function fill(id, vals, rot, cur) { var s = $(id); s.innerHTML = '<option value="">' + rot + "</option>" + vals.map(function (v) { return '<option value="' + esc(v[0]) + '"' + (v[0] === cur ? " selected" : "") + ">" + esc(v[1]) + "</option>"; }).join(""); }
  fill("#f-tipo", ORDEM.map(function (t) { return [t, TIPOS[t].nome]; }), "Todos os tipos", S.f.tipo);
  fill("#f-equipe", uniq(os.map(function (o) { return o.equipe; })).map(function (x) { return [x, x]; }), "Todas as equipes", S.f.equipe);
  fill("#f-tec", uniq([].concat.apply([], os.map(function (o) { return o.pessoas; }))).map(function (x) { return [x, x]; }), "Todos os técnicos", S.f.tec);
  fill("#f-aux", uniq(os.map(function (o) { return o.auxiliar; })).map(function (x) { return [x, x]; }), "Todos os auxiliares", S.f.aux);
}
function filtradas() { var f = S.f; return S.d.os.filter(function (o) { return (!f.tipo || o.tipo === f.tipo) && (!f.equipe || o.equipe === f.equipe) && (!f.tec || o.pessoas.indexOf(f.tec) >= 0) && (!f.aux || o.auxiliar === f.aux); }); }
function soma(l, k) { return l.reduce(function (s, o) { return s + (o[k] || 0); }, 0); }
function porTipo(l) { var r = {}; ORDEM.forEach(function (t) { r[t] = 0; }); l.forEach(function (o) { r[o.tipo] = (r[o.tipo] || 0) + 1; }); return r; }
function mini(l) { var t = porTipo(l); return '<div class="mini">' + ORDEM.filter(function (k) { return t[k]; }).map(function (k) { return '<span style="--c:' + TIPOS[k].c + '" title="' + TIPOS[k].nome + '">' + t[k] + " " + TIPOS[k].curto + "</span>"; }).join("") + "</div>"; }
function agrupar(l, chave) { var m = {}; l.forEach(function (o) { chave(o).forEach(function (k) { if (!k) return; (m[k] = m[k] || []).push(o); }); }); return Object.keys(m).map(function (k) { return { nome: k, os: m[k] }; }); }
function desenhar() {
  var l = filtradas(), mo = soma(l, "valorMO"), min = soma(l, "minutos"), orc = soma(l, "valorOrc"), aj = l.filter(function (o) { return o.ajuste; }).length;
  var semFech = l.filter(function (o) { return !o.fechado; }).length;
  $("#alerta").innerHTML = (S.d.pendentes ? '<div class="alerta">⚠ ' + S.d.pendentes + (S.d.pendentes === 1 ? " OS executada aguarda" : " OS executadas aguardam") + ' o fechamento da Assistência (tempo e mão de obra). Elas entram no relatório quando forem finalizadas. <a href="#" data-ir="/assistencia/os">Abrir Quadro de OS</a></div>' : "") +
    (semFech ? '<div class="alerta" style="margin-top:8px">' + semFech + (semFech === 1 ? " OS foi finalizada" : " OS foram finalizadas") + " antes do fechamento com mão de obra (sem valor).</div>" : "");
  $("#kpis").innerHTML = '<div class="kpi dark"><span>Total produzido no mês</span><b>' + brl(mo + orc) + '</b><small>instalações (produtos do orçamento) + mão de obra</small></div><div class="kpi"><span>Mão de obra</span><b>' + brl(mo) + "</b><small>" + (min ? brl(mo / (min / 60)) + " por hora no cliente" : "—") + '</small></div><div class="kpi"><span>OS finalizadas</span><b>' + l.length + "</b><small>" + (l.length ? "média de " + horas(min / l.length) + " por OS" : "") + '</small></div><div class="kpi"><span>Horas no cliente</span><b>' + horas(min) + '</b><small>pelo check-in e check-out</small></div><div class="kpi"><span>Instalações executadas</span><b>' + brl(orc) + "</b><small>" + l.filter(function (o) { return o.tipo === "pedido"; }).length + " pedido(s) · valor do orçamento" + (soma(l, "mensal") ? " · + " + brl(soma(l, "mensal")) + "/mês" : "") + '</small></div>' + (function () { var pv = l.filter(function (o) { return o.tipo === "prev" || o.coberto; }); return '<div class="kpi"><span>Preventivas (contrato)</span><b>' + pv.length + "</b><small>" + (pv.length ? horas(soma(pv, "minutos")) + " no cliente · referência " + brl(soma(pv, "valorMORef")) : "nenhuma no mês") + "</small></div>"; })() + '<div class="kpi"><span>Mão de obra ajustada</span><b>' + aj + "</b><small>" + (aj ? "OS com valor diferente da sugestão" : "todas conforme a sugestão") + "</small></div>";
  var tt = porTipo(l), mx = Math.max(1, Math.max.apply(null, ORDEM.map(function (k) { return tt[k]; })));
  $("#tipos").innerHTML = ORDEM.map(function (k) { var ls = l.filter(function (o) { return o.tipo === k; }); return '<button type="button" class="tp' + (S.f.tipo === k ? " on" : "") + '" style="--c:' + TIPOS[k].c + '" data-tp="' + k + '" aria-pressed="' + (S.f.tipo === k) + '"><div class="n"><b>' + ls.length + "</b><span>" + TIPOS[k].nome + '</span></div><div class="bar"><i style="width:' + (ls.length / mx * 100) + '%"></i></div><div class="l"><span>' + horas(soma(ls, "minutos")) + " no cliente</span><b>" + brl(soma(ls, "valorMO")) + "</b></div>" + (k === "pedido" && soma(ls, "valorOrc") ? '<div class="l"><span>Produtos instalados</span><b>' + brl(soma(ls, "valorOrc")) + "</b></div>" : "") + "</button>"; }).join("");
  $$("[data-tp]").forEach(function (b) { b.onclick = function () { S.f.tipo = S.f.tipo === b.dataset.tp ? "" : b.dataset.tp; $("#f-tipo").value = S.f.tipo; desenhar(); }; });
  $$("[data-ir]").forEach(function (a) { a.onclick = function (e) { e.preventDefault(); try { parent.postMessage({ sgo: "ir", url: a.dataset.ir }, "*"); } catch (er) {} }; });
  if (!S.d.os.length) { $("#corpo").innerHTML = '<div class="vazio">Nenhuma OS finalizada em ' + MESES[S.mes].toLowerCase() + " de " + S.ano + ".</div>"; return; }
  if (!l.length) { $("#corpo").innerHTML = '<div class="vazio">Nenhuma OS com esses filtros.</div>'; return; }
  $("#corpo").innerHTML = S.aba === "os" ? tabelaOS(l) : S.aba === "prev" ? tabelaPrev(l) : S.aba === "vinc" ? tabelaVinc(l) : tabelaGrupo(l, S.aba);
}
function tabelaGrupo(l, aba) {
  var g = agrupar(l, aba === "tec" ? function (o) { return o.pessoas; } : aba === "aux" ? function (o) { return [o.auxiliar]; } : function (o) { return [o.equipe]; });
  if (!g.length) return '<div class="vazio">' + (aba === "aux" ? "Nenhuma OS com auxiliar técnico neste mês." : "Sem dados.") + "</div>";
  g.forEach(function (x) { x.min = soma(x.os, "minutos"); x.mo = soma(x.os, "valorMO"); x.ax = soma(x.os, "valorAux"); x.orc = soma(x.os, "valorOrc"); });
  g.sort(function (a, b) { return (b.mo + b.orc) - (a.mo + a.orc) || b.min - a.min; });
  var mx = Math.max.apply(null, g.map(function (x) { return x.min; })) || 1;
  var rot = aba === "tec" ? "Técnico" : aba === "aux" ? "Auxiliar técnico" : "Equipe";
  var h = '<div class="box"><table><thead><tr><th>' + rot + '</th><th>OS por tipo</th><th class="r">OS</th><th>Horas no cliente</th><th class="r">Média por OS</th>' + (aba === "aux" ? '<th class="r">Mão de obra do auxiliar</th><th class="r">Mão de obra total das OS</th>' : '<th class="r">Instalações<br>(produtos)</th><th class="r">Mão de obra</th><th class="r">Total produzido</th><th class="r">R$/h mão de obra</th>') + '</tr></thead><tbody>' +
    g.map(function (x) { return '<tr><td><div class="pess"><span class="av' + (aba === "aux" ? " aux" : "") + '">' + esc(ini(x.nome)) + "</span>" + esc(x.nome) + "</div></td><td>" + mini(x.os) + '</td><td class="r"><b>' + x.os.length + '</b></td><td><div class="hbar"><b>' + horas(x.min) + '</b><div class="bar"><i style="width:' + (x.min / mx * 100) + '%"></i></div></div></td><td class="r">' + horas(x.min / x.os.length) + '</td>' + (aba === "aux" ? '<td class="r"><b>' + brl(x.ax) + '</b></td><td class="r">' + brl(x.mo) + "</td>" : '<td class="r">' + (x.orc ? brl(x.orc) : "—") + '</td><td class="r">' + brl(x.mo) + '</td><td class="r"><b>' + brl(x.mo + x.orc) + '</b></td><td class="r">' + (x.min ? brl(x.mo / (x.min / 60)) : "—") + "</td>") + "</tr>"; }).join("") + "</tbody>";
  if (aba === "eq") h += '<tfoot><tr><td>Total da assistência</td><td>' + mini(l) + '</td><td class="r">' + l.length + "</td><td>" + horas(soma(l, "minutos")) + '</td><td class="r"></td><td class="r">' + brl(soma(l, "valorOrc")) + '</td><td class="r">' + brl(soma(l, "valorMO")) + '</td><td class="r">' + brl(soma(l, "valorOrc") + soma(l, "valorMO")) + '</td><td class="r"></td></tr></tfoot>';
  h += "</table>";
  if (aba !== "eq") h += '<div class="nota">Cada pessoa recebe o tempo, a mão de obra e o valor das instalações das OS em que participou. Quando dois vão juntos, a OS conta para os dois, por isso a soma desta tabela pode passar do total da assistência (veja a aba Por equipe).</div>';
  return h + "</div>";
}
/* Preventivas: por cliente/contrato, tempo gasto e mão de obra de referência x mensalidade do contrato */
function tabelaPrev(l) {
  var pv = l.filter(function (o) { return o.tipo === "prev" || o.coberto; });
  var ctr = {}; (S.d.preventivas || []).forEach(function (p) { ctr[p.id] = p; });
  if (!pv.length) return '<div class="vazio">Nenhuma OS de preventiva (ou coberta por contrato) finalizada neste mês.</div>';
  var g = {}; pv.forEach(function (o) { var k = o.prevId ? "c" + o.prevId : "n" + o.cliente; (g[k] = g[k] || { nome: o.cliente, id: o.prevId, os: [] }).os.push(o); });
  var gs = Object.keys(g).map(function (k) { var x = g[k], c = x.id ? ctr[x.id] : null; x.nome = c ? c.cliente : x.nome; x.min = soma(x.os, "minutos"); x.ref = soma(x.os, "valorMORef") + soma(x.os, "valorMatRef"); x.cob = soma(x.os, "valorMO") + soma(x.os, "valorOrc"); x.mensal = c ? c.mensal : null; x.omie = c ? c.omie : ""; return x; });
  gs.sort(function (a, b) { return b.min - a.min; });
  var mx = Math.max.apply(null, gs.map(function (x) { return x.min; })) || 1;
  return '<div class="box"><table><thead><tr><th>Cliente / contrato</th><th class="r">Visitas</th><th>Horas no cliente</th><th>Técnicos</th><th class="r">Mão de obra + material<br>de referência</th><th class="r">Mensalidade<br>(Omie)</th><th class="r">Referência ÷<br>mensalidade</th></tr></thead><tbody>' +
    gs.map(function (x) { var pes = uniq([].concat.apply([], x.os.map(function (o) { return o.pessoas; }))); var pct = x.mensal ? Math.round(x.ref / x.mensal * 100) : null; return '<tr><td class="cli"><b>' + esc(x.nome) + "</b>" + (x.omie ? '<div class="mut">Contrato Omie ' + esc(x.omie) + "</div>" : x.id ? "" : '<div class="mut">sem contrato cadastrado</div>') + '</td><td class="r"><b>' + x.os.length + '</b></td><td><div class="hbar"><b>' + horas(x.min) + '</b><div class="bar"><i style="width:' + (x.min / mx * 100) + '%"></i></div></div></td><td>' + esc(pes.join(", ")) + '</td><td class="r">' + brl(x.ref) + (x.cob ? '<div class="mut">cobrado à parte ' + brl(x.cob) + "</div>" : "") + '</td><td class="r">' + (x.mensal != null ? brl(x.mensal) : '<span class="mut">—</span>') + '</td><td class="r">' + (pct == null ? '<span class="mut">—</span>' : '<b style="color:' + (pct > 100 ? "#B3261E" : "#1E6B34") + '">' + pct + "%</b>") + "</td></tr>"; }).join("") +
    '</tbody><tfoot><tr><td>Total · ' + gs.length + (gs.length === 1 ? " cliente" : " clientes") + '</td><td class="r">' + pv.length + "</td><td>" + horas(soma(pv, "minutos")) + '</td><td></td><td class="r">' + brl(soma(pv, "valorMORef") + soma(pv, "valorMatRef")) + '</td><td class="r"></td><td class="r"></td></tr></tfoot></table>' +
    '<div class="nota">A preventiva não gera cobrança na OS: a mensalidade é faturada pelo contrato na Omie. A referência é quanto essa mão de obra (e o material coberto) custaria se fosse cobrada, pela tabela de Mão de obra. Acima de 100% da mensalidade, o contrato consumiu mais do que paga. Para ver as horas de cada técnico só em preventivas, filtre o tipo “Manutenção preventiva” e use a aba Por técnico.</div></div>';
}
/* Retrabalho / garantia: quantas, quanto custou para a empresa (sem cobrança) e quantas foram negadas e cobradas */
function tabelaVinc(l) {
  var vs = l.filter(function (o) { return o.tipo === "ret" || o.tipo === "gar"; });
  if (!vs.length) return '<div class="vazio">Nenhuma OS de retrabalho ou garantia finalizada neste mês.</div>';
  var conf = vs.filter(function (o) { return !o.vincRes || o.vincRes.confirmado; }), neg = vs.filter(function (o) { return o.vincRes && !o.vincRes.confirmado; });
  var ref = function (o) { return (o.valorMORef || 0) + (o.valorMatRef || 0); }, cob = function (o) { return (o.valorMO || 0) + (o.valorMat || 0); };
  var somaF = function (ls, fn) { return ls.reduce(function (s, o) { return s + fn(o); }, 0); };
  var nRet = vs.filter(function (o) { return o.tipo === "ret"; }).length, nGar = vs.length - nRet;
  var h = '<div class="kpis vc-kpis"><div class="kpi dark"><span>Retrabalho e garantia no mês</span><b>' + vs.length + "</b><small>" + nRet + " retrabalho · " + nGar + " garantia</small></div>" +
    '<div class="kpi"><span>Confirmadas · sem custo ao cliente</span><b>' + conf.length + "</b><small>" + horas(soma(conf, "minutos")) + " de técnico · " + brl(somaF(conf, ref)) + " absorvido pela empresa</small></div>" +
    '<div class="kpi"><span>Garantia negada · cobradas</span><b>' + neg.length + "</b><small>" + brl(somaF(neg, cob)) + " cobrado do cliente</small></div>" +
    '<div class="kpi"><span>Tempo até o problema</span><b>' + (function () { var d = vs.map(function (o) { return o.vinc && o.vinc.diasDesde; }).filter(function (x) { return x != null; }); if (!d.length) return "—"; var md = Math.round(d.reduce(function (a, b) { return a + b; }, 0) / d.length); return md + (md === 1 ? " dia" : " dias"); })() + "</b><small>média depois da finalização da OS original</small></div></div>";
  // por causa
  var gc = {}; vs.forEach(function (o) { var k = o.vincRes ? o.vincRes.causaTxt || "Sem causa" : "Ainda sem confirmação"; (gc[k] = gc[k] || { nome: k, conf: !o.vincRes || o.vincRes.confirmado, os: [] }).os.push(o); });
  var cs = Object.keys(gc).map(function (k) { return gc[k]; }).sort(function (a, b) { return b.os.length - a.os.length; });
  h += '<div class="box"><table><thead><tr><th>Causa</th><th>Resultado</th><th class="r">OS</th><th>Horas</th><th class="r">Absorvido<br>(sem cobrança)</th><th class="r">Cobrado<br>do cliente</th></tr></thead><tbody>' +
    cs.map(function (x) { return '<tr><td><b>' + esc(x.nome) + "</b></td><td>" + (x.conf ? '<span class="tag" style="--c:var(--t-ret)">sem cobrança</span>' : '<span class="tag" style="--c:#1E5A2D">cobrada</span>') + '</td><td class="r"><b>' + x.os.length + "</b></td><td>" + horas(soma(x.os, "minutos")) + '</td><td class="r">' + (x.conf ? brl(somaF(x.os, ref)) : "—") + '</td><td class="r">' + (x.conf ? "—" : brl(somaF(x.os, cob))) + "</td></tr>"; }).join("") + "</tbody></table></div>";
  // por técnico da OS original (só as confirmadas: falha nossa / equipamento)
  var gt = agrupar(conf, function (o) { return o.vinc && o.vinc.origemTec ? o.vinc.origemTec.split(/\s*,\s*/) : ["Não informado"]; });
  gt.forEach(function (x) { x.ret = x.os.filter(function (o) { return o.tipo === "ret"; }).length; x.gar = x.os.length - x.ret; x.min = soma(x.os, "minutos"); x.ref = somaF(x.os, ref); });
  gt.sort(function (a, b) { return b.os.length - a.os.length || b.ref - a.ref; });
  if (gt.length) h += '<div class="box"><table><thead><tr><th>Quem executou a OS original</th><th class="r">Retrabalho</th><th class="r">Garantia</th><th>Horas gastas no retorno</th><th class="r">Absorvido</th></tr></thead><tbody>' +
    gt.map(function (x) { return '<tr><td><div class="pess"><span class="av">' + esc(ini(x.nome)) + "</span>" + esc(x.nome) + '</div></td><td class="r"><b>' + x.ret + '</b></td><td class="r">' + x.gar + "</td><td>" + horas(x.min) + '</td><td class="r">' + brl(x.ref) + "</td></tr>"; }).join("") + "</tbody></table>" +
    '<div class="nota">Só entram as confirmadas no fechamento (falha nossa ou defeito do equipamento). Retrabalho aponta falha no serviço; garantia aponta defeito do equipamento.</div></div>';
  // lista
  h += '<div class="box"><table><thead><tr><th>OS</th><th>Tipo</th><th>OS original</th><th>Cliente</th><th>Problema / constatado</th><th>Resultado</th><th class="r">Tempo</th><th class="r">Valor</th></tr></thead><tbody>' +
    vs.map(function (o) { var t = TIPOS[o.tipo]; var v = o.vinc || {}, r = o.vincRes; return "<tr><td><b>" + esc(o.num) + "</b><div class=\"mut\">" + dbr(o.fim) + '</div></td><td><span class="tag" style="--c:' + t.c + '">' + t.curto + "</span></td><td>" + (v.origemNum ? "OS " + esc(v.origemNum) : "—") + (v.diasDesde != null ? '<div class="mut">problema ' + v.diasDesde + (v.diasDesde === 1 ? " dia" : " dias") + " depois" + (v.dentroPrazo ? "" : " · fora do prazo") + "</div>" : "") + '</td><td class="cli">' + esc(o.cliente) + "</td><td>" + esc(v.problema || "") + (r && r.constatacao ? '<div class="mut">Constatado: ' + esc(r.constatacao) + "</div>" : "") + "</td><td>" + (r ? (r.confirmado ? "Confirmado · " : "Negado · ") + esc(r.causaTxt) : "—") + '</td><td class="r">' + horas(o.minutos) + '</td><td class="r">' + (r && !r.confirmado ? brl(cob(o)) + '<div class="mut">cobrado</div>' : brl(ref(o)) + '<div class="mut">absorvido</div>') + "</td></tr>"; }).join("") +
    "</tbody></table><div class=\"nota\">Absorvido = mão de obra e material pelo preço de tabela que não foram cobrados. As horas são o tempo no cliente registrado pelo app.</div></div>";
  return h;
}
function tabelaOS(l) {
  return '<div class="box"><table><thead><tr><th>OS</th><th>Finalizada</th><th>Tipo</th><th>Cliente</th><th>Equipe / técnicos</th><th>Auxiliar</th><th class="r">Tempo</th><th class="r">Mão de obra</th><th class="r">Instalação<br>(orçamento)</th></tr></thead><tbody>' +
    l.map(function (o) { var t = TIPOS[o.tipo] || TIPOS.pedido; return "<tr><td><b>" + esc(o.num) + "</b></td><td>" + dbr(o.fim) + '</td><td><span class="tag" style="--c:' + t.c + '">' + t.curto + "</span>" + (o.sub ? ' <span class="mut">' + esc(o.sub) + "</span>" : "") + '</td><td class="cli">' + esc(o.cliente) + (o.cidade ? '<div class="mut">' + esc(o.cidade) + "</div>" : "") + "</td><td>" + esc(o.equipe) + '<div class="mut">' + esc(o.pessoas.join(", ")) + "</div></td><td>" + (esc(o.auxiliar) || '<span class="mut">—</span>') + '</td><td class="r">' + (o.minutos ? horas(o.minutos) : "—") + (o.manual ? '<div class="mut">corrigido</div>' : "") + '</td><td class="r mo"><b>' + (o.fechado ? (o.coberto && !o.valorMO ? '<span class="mut">contrato</span>' : brl(o.valorMO)) : '<span class="sf">sem fechamento</span>') + "</b>" + (o.coberto ? '<div class="mut">ref. ' + brl(o.valorMORef) + "</div>" : "") + (o.ajuste ? '<span class="aj" title="' + esc("Sugestão " + brl(o.sugestao) + " · " + o.ajuste) + '">ajustada</span>' : "") + (o.mo ? '<div class="mut">' + esc(o.mo) + "</div>" : "") + '</td><td class="r">' + (o.valorOrc ? brl(o.valorOrc) + '<div class="mut">' + esc(o.orcNum) + "</div>" : '<span class="mut">—</span>') + "</td></tr>"; }).join("") +
    '</tbody><tfoot><tr><td colspan="6">Total · ' + l.length + ' OS</td><td class="r">' + horas(soma(l, "minutos")) + '</td><td class="r">' + brl(soma(l, "valorMO")) + '</td><td class="r">' + brl(soma(l, "valorOrc")) + "</td></tr></tfoot></table></div>";
}
function csv() {
  var l = filtradas(), sep = ";", n = function (v) { return String((Math.round((v || 0) * 100) / 100).toFixed(2)).replace(".", ","); };
  var q = function (s) { return '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"'; };
  var linhas = [["OS", "Finalizada", "Tipo", "Subtipo", "Cliente", "Cidade", "Equipe", "Técnicos", "Auxiliar", "Minutos no cliente", "Horas no cliente", "Tempo corrigido à mão", "Mão de obra (R$)", "Sugestão (R$)", "Motivo do ajuste", "Itens de mão de obra", "Orçamento", "Valor do orçamento (R$)", "Mensal do orçamento (R$)", "Coberta por contrato de preventiva", "Mão de obra de referência (R$)"].map(q).join(sep)];
  l.forEach(function (o) { linhas.push([q(o.num), q(dbr(o.fim) + "/" + o.fim.slice(0, 4)), q((TIPOS[o.tipo] || {}).nome || o.tipo), q(o.sub), q(o.cliente), q(o.cidade), q(o.equipe), q(o.pessoas.join(", ")), q(o.auxiliar), o.minutos, n(o.minutos / 60), q(o.manual ? "sim" : "não"), n(o.valorMO), o.sugestao == null ? "" : n(o.sugestao), q(o.ajuste || ""), q(o.mo), q(o.orcNum), n(o.valorOrc), n(o.mensal), q(o.coberto ? "sim" : "não"), n(o.valorMORef)].join(sep)); });
  var b = new Blob(["﻿" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" }), a = document.createElement("a");
  a.href = URL.createObjectURL(b); a.download = "relatorio-os-" + S.ano + "-" + pad(S.mes + 1) + ".csv"; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
$("#m-ant").onclick = function () { S.mes--; if (S.mes < 0) { S.mes = 11; S.ano--; } carregar(); };
$("#m-prox").onclick = function () { S.mes++; if (S.mes > 11) { S.mes = 0; S.ano++; } carregar(); };
[["#f-tipo", "tipo"], ["#f-equipe", "equipe"], ["#f-tec", "tec"], ["#f-aux", "aux"]].forEach(function (p) { $(p[0]).onchange = function () { S.f[p[1]] = this.value; desenhar(); }; });
$$(".abas button").forEach(function (b) { b.onclick = function () { S.aba = b.dataset.a; $$(".abas button").forEach(function (z) { z.classList.toggle("on", z === b); z.setAttribute("aria-selected", z === b); }); if (S.d) desenhar(); }; });
$("#b-csv").onclick = function () { if (S.d) csv(); };
$("#b-imp").onclick = function () { window.print(); };
carregar();

