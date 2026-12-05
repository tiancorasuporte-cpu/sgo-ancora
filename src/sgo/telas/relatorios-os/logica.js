/* Lógica original da tela do SGO (executada pelo motor de telas isoladas: src/sgo/lib/tela-isolada.ts). */

"use strict";
var TIPOS = { pedido: { nome: "Pedido · instalação", curto: "Pedido", c: "var(--t-pedido)" }, manut: { nome: "Manutenção", curto: "Manut.", c: "var(--t-manut)" }, monit: { nome: "Monitoramento", curto: "Monit.", c: "var(--t-monit)" }, prev: { nome: "Manutenção preventiva", curto: "Prev.", c: "var(--t-prev)" }, ret: { nome: "Retrabalho", curto: "Retrab.", c: "var(--t-ret)" }, gar: { nome: "Garantia", curto: "Garant.", c: "var(--t-gar)" }, visita: { nome: "Orçamento · visita", curto: "Orç.", c: "var(--t-visita)" } };
var ORDEM = ["pedido", "manut", "monit", "prev", "ret", "gar", "visita"];
var MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
var hoje = new Date(), S = { ano: hoje.getFullYear(), mes: hoje.getMonth(), d: null, aba: "tec", f: { tipo: "", equipe: "", tec: "", aux: "" } };
/* modo=fin: tela "Relatório financeiro" (item próprio do menu) — mostra só o relatório financeiro */
var MODO_FIN = false;
try { MODO_FIN = new URLSearchParams(location.search).get("modo") === "fin"; } catch (e) {}
if (MODO_FIN) S.aba = "fin";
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
  F.de = p.de; F.ate = p.ate;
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
  if (S.aba === "fin") { $("#alerta").innerHTML = ""; $("#kpis").innerHTML = ""; $("#tipos").innerHTML = ""; if (FSUB === "omie") omieDesenhar(); else if (FSUB === "prev") prevDesenhar(); else finDesenhar(); return; }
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
/* ===== Relatório financeiro: lucro líquido de cada OS finalizada no período (só "Vê análise financeira das OS") =====
   Cobrado do cliente (produtos e mão de obra) × custo real (última compra; tempo no cliente × custo/hora), menos impostos e comissão. */
var F = { de: "", ate: "", d: null, chave: "", carregando: false, erro: "", aberta: {}, off: {} };
/* ===== Relatório financeiro › sub-abas: "Análise das OS" (custo × cobrado), "OS enviadas para a Omie" (pago × líquido)
   e "Manutenção preventiva" (valor da preventiva × custo do técnico) ===== */
var FSUB = "analise";
/* abas que o usuário pode ver (Usuários › Relatório financeiro › Análise das OS / OS enviadas para a Omie / Manutenção preventiva) */
var FABAS = [["analise", "at-relfin-os", "Análise das OS"], ["omie", "at-relfin-omie", "OS enviadas para a Omie"], ["prev", "at-relfin-prev", "Manutenção preventiva"]];
var FPODE = { analise: true, omie: true, prev: true };
var OM = { d: null, carregando: false, erro: "", rodando: false, sit: "" };
function subAbas() {
  return '<div class="abas fin-sub" role="tablist">' + FABAS.filter(function (a) { return FPODE[a[0]]; }).map(function (a) {
    return '<button type="button" role="tab" data-fsub="' + a[0] + '" class="' + (FSUB === a[0] ? "on" : "") + '" aria-selected="' + (FSUB === a[0]) + '">' + a[2] + "</button>";
  }).join("") + "</div>";
}
$("#corpo").addEventListener("click", function (e) {
  var b = e.target && e.target.closest ? e.target.closest("[data-fsub]") : null;
  if (!b || b.dataset.fsub === FSUB) return;
  FSUB = b.dataset.fsub; desenhar();
  // atualiza o endereço (?aba=) para o menu lateral acender a aba certa; a tela não é recarregada
  try { parent.postMessage({ sgo: "ir", url: "/assistencia/relatorio-financeiro?aba=" + FSUB }, parent.location.origin); } catch (er) {}
});
/* aba escolhida pelo menu lateral (mesma tela, só muda o ?aba=) */
window.addEventListener("sgo:relfin-aba", function (e) {
  var x = e && e.detail;
  if (!x || x === FSUB || !FPODE[x]) return;
  FSUB = x; desenhar();
});
var SIT_OM = { paga: ["Paga", "ok"], parcial: ["Paga em parte", "info"], a_vencer: ["A vencer", "info"], aguardando: ["Aguardando faturar", "pend"], vencida: ["Vencida", "ruim"], nao_encontrado: ["Não encontrado na Omie", "ruim"], cancelado: ["Cancelado na Omie", "ruim"], erro: ["Não deu para conferir", "pend"] };
function omCarregar() {
  OM.carregando = true;
  return api("/api/os/omie-situacao?lista=1").then(function (d) { OM.d = d; OM.erro = ""; OM.rodando = !!d.rodando; }).catch(function (e) { OM.erro = e.message; })
    .then(function () { OM.carregando = false; });
}
function omAtualizar(bt) {
  if (OM.rodando) return;
  OM.rodando = true; if (bt) { bt.disabled = true; bt.textContent = "Consultando a Omie…"; }
  fetch("/api/os/omie-situacao/atualizar", { method: "POST", credentials: "same-origin", headers: { "x-sgo": "1", "content-type": "application/json" }, body: "{}" })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.erro || "Erro " + r.status); }); })
    .then(function () {
      var n = 0;
      (function volta() {
        setTimeout(function () {
          omCarregar().then(function () {
            n++;
            if (OM.rodando && n < 120) { if (S.aba === "fin" && FSUB === "omie") { var b2 = $("#om-atu"); if (b2 && OM.d) b2.textContent = "Consultando a Omie… " + (OM.d.feitas || 0) + "/" + (OM.d.total || "?"); } volta(); }
            else { OM.rodando = false; if (S.aba === "fin" && FSUB === "omie") omieDesenhar(); }
          });
        }, 3000);
      })();
    })
    .catch(function (e) { OM.rodando = false; alert(e.message); omieDesenhar(); });
}
/* --- Manutenção preventiva: só o valor da preventiva de cada contrato × custo do técnico nas OS de preventiva finalizadas no mês --- */
var PV = { ano: S.ano, mes: S.mes, d: null, om: null, chave: "", carregando: false, erro: "", aberto: {}, rodando: false };
function pvSit(x) {
  if (!x) return ["Não conferido", "pend"];
  if (!x.encontrado) return ["Contrato não encontrado na Omie", "ruim"];
  if (x.erro) return ["Não deu para conferir", "pend"];
  if (x.mes.situacao === "sem_titulo") return ["Ainda não faturado", "pend"];
  return [x.mes.texto, (SIT_OM[x.mes.situacao] || ["", "pend"])[1]];
}
function prevDesenhar() {
  var ch = PV.ano + "-" + pad(PV.mes + 1);
  var barra = subAbas() + '<div class="fin-barra"><div class="mes" role="group" aria-label="Mês"><button type="button" id="pv-ant" aria-label="Mês anterior">‹</button><b>' + MESES[PV.mes] + " " + PV.ano + '</b><button type="button" id="pv-prox" aria-label="Próximo mês">›</button></div>' +
    '<span class="mut">Só o valor da preventiva de cada contrato (não a mensalidade inteira) × custo do técnico nas OS de preventiva finalizadas no mês. A mensalidade é só consultada na Omie.</span>' +
    '<button type="button" class="btn" id="pv-om"' + (PV.rodando ? " disabled" : "") + ">" + (PV.rodando ? "Consultando a Omie…" : "Atualizar situação na Omie") + "</button></div>";
  function ligar() {
    var a = $("#pv-ant"), p = $("#pv-prox");
    if (a) a.onclick = function () { PV.mes--; if (PV.mes < 0) { PV.mes = 11; PV.ano--; } prevDesenhar(); };
    if (p) p.onclick = function () { PV.mes++; if (PV.mes > 11) { PV.mes = 0; PV.ano++; } prevDesenhar(); };
    var bo = $("#pv-om");
    if (bo) bo.onclick = function () {
      PV.rodando = true; prevDesenhar();
      var n = 0;
      function confere() {
        api("/api/os/omie-situacao/preventivas?mes=" + ch).then(function (r) {
          PV.om = r;
          if (r.rodando && ++n < 60) setTimeout(confere, 3000); else { PV.rodando = false; }
          if (S.aba === "fin" && FSUB === "prev") prevDesenhar();
        }).catch(function (e) { PV.rodando = false; PV.erro = e.message; prevDesenhar(); });
      }
      fetch("/api/os/omie-situacao/preventivas/atualizar", { method: "POST", credentials: "same-origin", headers: { "x-sgo": "1", "content-type": "application/json" }, body: "{}" })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.erro || "Erro " + r.status); }); })
        .then(function () { setTimeout(confere, 3000); })
        .catch(function (e) { PV.rodando = false; alert(e.message); prevDesenhar(); });
    };
    $$("[data-pv]").forEach(function (tr) { tr.onclick = function () { PV.aberto[tr.dataset.pv] = !PV.aberto[tr.dataset.pv]; prevDesenhar(); }; tr.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tr.onclick(); } }; });
  }
  if (PV.chave !== ch) {
    if (!PV.carregando) {
      PV.carregando = true;
      Promise.all([api("/api/preventivas/financeiro?mes=" + ch), api("/api/os/omie-situacao/preventivas?mes=" + ch).catch(function () { return null; })])
        .then(function (rr) { PV.d = rr[0]; PV.om = rr[1]; PV.erro = ""; }).catch(function (e) { PV.d = null; PV.erro = e.message; })
        .then(function () { PV.chave = ch; PV.carregando = false; if (S.aba === "fin" && FSUB === "prev") prevDesenhar(); });
    }
    $("#corpo").innerHTML = barra + '<div class="vazio">Calculando…</div>'; ligar(); return;
  }
  if (PV.erro || !PV.d) { $("#corpo").innerHTML = barra + '<div class="erro">' + esc(PV.erro || "Sem dados.") + "</div>"; ligar(); return; }
  var f = PV.d, linhas = f.linhas || [], sem = f.semContrato || [], chh = f.custoHora || {};
  var todas = [].concat.apply([], linhas.map(function (l) { return l.os || []; })).concat(sem);
  var rec = linhas.reduce(function (t, l) { return t + (l.valorPrev || 0); }, 0);
  var min = todas.reduce(function (t, o) { return t + (o.minutos || 0); }, 0), cus = todas.reduce(function (t, o) { return t + (o.custo || 0); }, 0), res = rec - cus;
  var semMin = sem.reduce(function (t, o) { return t + (o.minutos || 0); }, 0), semCus = sem.reduce(function (t, o) { return t + (o.custo || 0); }, 0);
  var omi = (PV.om && PV.om.itens) || {};
  function om(l) { return omi[String(l.contratoId)]; }
  /* Fatia da preventiva no contrato (0–1): em % é a própria porcentagem; em valor é valor ÷ mensalidade do contrato.
     O líquido da preventiva é essa mesma fatia do que a Omie recebe líquido (descontos/taxas proporcionais). */
  function fatia(l) {
    if (!l.omie) return null;
    if (l.prevModo === "total") return 1;
    if (l.prevModo === "pct") return l.prevValor == null ? null : l.prevValor / 100;
    return l.omie.valor && l.valorPrev != null ? l.valorPrev / l.omie.valor : null;
  }
  function pctFatia(l) { var q = fatia(l); return q == null ? "" : (Math.round(q * 10000) / 100).toFixed(2).replace(".", ",") + "%"; }
  function r2(v) { return Math.round(v * 100) / 100; }
  /* {rec: recebido líquido da preventiva, prev: previsto (recebido + em aberto), tem: a Omie já faturou o mês} */
  function liqPrev(l) {
    var x = om(l), q = fatia(l);
    if (!x || !x.encontrado || x.erro || q == null || x.mes.situacao === "sem_titulo" || x.mes.situacao === "cancelado") return { tem: false, rec: 0, prev: 0 };
    return { tem: true, rec: r2((x.mes.liquido || 0) * q), prev: r2(((x.mes.liquido || 0) + (x.mes.aberto || 0)) * q) };
  }
  var omFat = 0, omAtr = 0, lqRec = 0, lqPrev = 0, semFat = 0;
  linhas.forEach(function (l) {
    var x = om(l), lq = liqPrev(l);
    if (x && x.encontrado) { omFat += x.mes.valor || 0; omAtr += x.atrasadoValor || 0; }
    if (lq.tem) { lqRec += lq.rec; lqPrev += lq.prev; } else semFat += l.valorPrev || 0;
    // resultado pelo líquido da preventiva quando a Omie já faturou o mês; senão, pelo valor cheio
    l.base = lq.tem ? lq.prev : l.valorPrev || 0;
    l.resultadoLiq = r2(l.base - (l.custo || 0));
  });
  var baseTot = linhas.reduce(function (t, l) { return t + l.base; }, 0);
  res = r2(baseTot - cus);
  var h = barra + '<div class="kpis fin-kpis">' +
    '<div class="kpi"><span>Preventivas no mês</span><b>' + brl(rec) + "</b><small>" + linhas.length + (linhas.length === 1 ? " contrato" : " contratos") + " · só o valor da preventiva</small></div>" +
    '<div class="kpi"><span>Horas no cliente</span><b>' + horas(min) + "</b><small>" + todas.length + (todas.length === 1 ? " OS finalizada" : " OS finalizadas") + "</small></div>" +
    '<div class="kpi"><span>Custo do técnico</span><b>' + brl(cus) + "</b><small>técnico " + (chh.tec == null ? "sem custo" : brl(chh.tec) + "/h") + " · auxiliar " + (chh.aux == null ? "sem custo" : brl(chh.aux) + "/h") + "</small></div>" +
    '<div class="kpi"><span>Preventiva líquida</span><b>' + brl(lqPrev) + "</b><small>" + brl(lqRec) + " já recebido" + (lqPrev - lqRec > 0.004 ? " · " + brl(lqPrev - lqRec) + " a receber" : "") + (semFat ? " · " + brl(semFat) + " ainda não faturado" : "") + "</small></div>" +
    '<div class="kpi dark"><span>Resultado líquido</span><b' + (res < 0 ? ' style="color:#FF8A80"' : "") + ">" + brl(res) + "</b><small>" + (baseTot ? "margem " + pctTxt(Math.round(res / baseTot * 1000) / 10) + " · " : "") + "preventiva líquida − custo do técnico</small></div>" +
    '<div class="kpi"><span>Mensalidades na Omie</span><b>' + brl(omFat) + "</b><small>contrato inteiro" + (omAtr ? " · " + brl(omAtr) + " atrasado" : "") + "</small></div></div>" +
    (PV.om && PV.om.ultima ? '<p class="mut">Omie conferida em ' + new Date(PV.om.ultima).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + ". Atualiza sozinho uma vez por dia.</p>" : '<p class="mut">Omie ainda não conferida: use “Atualizar situação na Omie”.</p>');
  if (f.avisos && f.avisos.length) h += '<div class="alerta">⚠ ' + f.avisos.map(esc).join(" · ") + "</div>";
  if (!linhas.length) h += '<div class="vazio">Nenhum contrato de preventiva valendo neste mês.</div>';
  else {
    h += '<div class="box"><table class="fin-tab"><thead><tr><th>Cliente</th><th>Contrato Omie</th><th class="r">Valor<br>preventiva</th><th class="r">OS</th><th class="r">Horas</th><th class="r">Mensalidade<br>Omie</th><th class="r">Preventiva<br>líquida</th><th class="r">Custo<br>técnico</th><th class="r">Resultado<br>líquido</th><th>Situação na Omie</th></tr></thead><tbody>' +
      linhas.map(function (l) {
        var ab = !!PV.aberto[l.contratoId];
        var r = '<tr class="fin-l' + (ab ? " on" : "") + '" data-pv="' + esc(l.contratoId) + '" tabindex="0" aria-expanded="' + ab + '"><td><b>' + esc(l.cliente) + "</b>" + (l.cidade ? ' <span class="mut">· ' + esc(l.cidade) + "</span>" : "") + (!l.ativo ? ' <span class="mut">· encerrado</span>' : "") + "</td>" +
          "<td>" + (l.omie ? esc(l.omie.numero) + (l.omie.valor != null ? " · " + brl(l.omie.valor) : "") : '<span class="fin-neg">não vinculado</span>') + "</td>" +
          '<td class="r">' + (l.valorPrev == null ? "—" : brl(l.valorPrev)) + (pctFatia(l) ? '<div class="mut">' + pctFatia(l) + " do contrato</div>" : "") + "</td>" +
          '<td class="r">' + (l.os || []).length + '</td><td class="r">' + (l.minutos ? horas(l.minutos) : "—") + "</td>" +
          (function () {
            var x = om(l), si = pvSit(l.omie ? x : null), lq = liqPrev(l);
            var fim = '<td class="r">' + brl(l.custo) + '</td><td class="r"><b' + (l.resultadoLiq < 0 ? ' class="fin-neg"' : "") + ">" + brl(l.resultadoLiq) + "</b>" + (lq.tem ? "" : '<div class="mut">pelo valor cheio</div>') + "</td>";
            if (!l.omie) return '<td class="r">—</td><td class="r">—</td>' + fim + '<td class="mut">não vinculado</td>';
            var ok = x && x.encontrado && !x.erro && x.mes.situacao !== "sem_titulo";
            return '<td class="r">' + (ok ? brl(x.mes.valor) : "—") + "</td>" +
              '<td class="r">' + (lq.tem ? "<b>" + brl(lq.prev) + "</b>" + '<div class="mut">' + (lq.prev - lq.rec > 0.004 ? (lq.rec ? brl(lq.rec) + " recebido" : "a receber") : "recebido") + "</div>" : "—") + "</td>" + fim +
              '<td><span class="om-sit om-' + si[1] + '">' + esc(si[0]) + "</span>" +
              (ok && x.mes.vencimento ? '<div class="mut">venc. ' + dbr(x.mes.vencimento) + (x.mes.pagamento ? " · pago " + dbr(x.mes.pagamento) : x.mes.aberto ? " · " + brl(x.mes.aberto) + " em aberto" : "") + "</div>" : "") +
              (x && x.atrasadas ? '<div class="fin-neg">' + x.atrasadas + (x.atrasadas === 1 ? " mensalidade atrasada" : " mensalidades atrasadas") + " · " + brl(x.atrasadoValor) + "</div>" : "") + "</td>";
          })() + "</tr>";
        if (ab) r += '<tr class="fin-det"><td colspan="10">' + ((l.os || []).length ? l.os.map(function (o) {
          return "<div><b>OS " + esc(o.num) + "</b> · finalizada " + dbr(o.fim) + " · " + horas(o.minutos) + " · " + esc((o.pessoas || []).join(", ") || "sem técnico") + (o.auxiliar ? " + " + esc(o.auxiliar) : "") + " · custo " + brl(o.custoTec) + (o.custoAux ? " + auxiliar " + brl(o.custoAux) : "") + " = <b>" + brl(o.custo) + "</b></div>";
        }).join("") : '<div class="mut">Nenhuma OS de preventiva finalizada neste mês.</div>') + "</td></tr>";
        return r;
      }).join("") +
      '</tbody><tfoot><tr><td colspan="2">Total · ' + linhas.length + (linhas.length === 1 ? " contrato" : " contratos") + '</td><td class="r">' + brl(rec) + '</td><td class="r">' + (todas.length - sem.length) + '</td><td class="r">' + horas(min - semMin) + '</td><td class="r">' + brl(omFat) + '</td><td class="r">' + brl(lqPrev) + '</td><td class="r">' + brl(cus - semCus) + '</td><td class="r">' + brl(r2(baseTot - (cus - semCus))) + "</td><td></td></tr></tfoot></table></div>" +
      '<p class="mut">Preventiva líquida = a mesma porcentagem da preventiva aplicada ao que a Omie recebe líquido da mensalidade (descontos e taxas ficam proporcionais). Enquanto a Omie não fatura o mês, o resultado usa o valor cheio. Clique no cliente para ver as OS. Custo do técnico = tempo no cliente × custo por hora do técnico (× técnicos marcados no fechamento) + auxiliar, de Cadastros › Mão de obra.</p>';
  }
  if (sem.length) h += '<div class="box"><h3>OS de preventiva sem contrato encontrado</h3><p class="mut">Finalizadas no mês como preventiva, mas sem contrato de preventiva deste cliente. O custo entra no total de cima.</p><ul>' +
    sem.map(function (o) { return "<li><b>OS " + esc(o.num) + "</b> · " + esc(o.cliente) + " · " + dbr(o.fim) + " · " + horas(o.minutos) + " · custo " + brl(o.custo) + "</li>"; }).join("") + "</ul></div>";
  $("#corpo").innerHTML = h; ligar();
}
function omieDesenhar() {
  var barra = subAbas() + '<div class="fin-barra"><label>Enviadas de <input type="date" class="sel" id="om-de" value="' + esc(F.de) + '"></label><label>até <input type="date" class="sel" id="om-ate" value="' + esc(F.ate) + '"></label><button type="button" class="btn" id="om-ir">Aplicar período</button>' +
    '<select class="sel" id="om-sit" aria-label="Situação"><option value="">Todas as situações</option>' + Object.keys(SIT_OM).map(function (k) { return '<option value="' + k + '"' + (OM.sit === k ? " selected" : "") + ">" + SIT_OM[k][0] + "</option>"; }).join("") + "</select>" +
    '<span class="sp"></span>' + (OM.d && OM.d.ultima ? '<span class="mut">Situação de ' + new Date(OM.d.ultima).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) + "</span>" : "") +
    '<button type="button" class="btn" id="om-atu"' + (OM.rodando ? " disabled" : "") + ">" + (OM.rodando ? "Consultando a Omie…" : "Atualizar situação na Omie") + "</button></div>";
  function ligar() {
    var ir = $("#om-ir"); if (ir) ir.onclick = function () { var de = $("#om-de").value, ate = $("#om-ate").value; if (!de || !ate || de > ate) { alert("Período inválido: confira as datas."); return; } F.de = de; F.ate = ate; F.chave = ""; omieDesenhar(); };
    var st = $("#om-sit"); if (st) st.onchange = function () { OM.sit = st.value; omieDesenhar(); };
    var at = $("#om-atu"); if (at) at.onclick = function () { omAtualizar(at); };
  }
  if (!OM.d && !OM.erro) {
    if (!OM.carregando) omCarregar().then(function () { if (S.aba === "fin" && FSUB === "omie") omieDesenhar(); });
    $("#corpo").innerHTML = barra + '<div class="vazio">Carregando as OS enviadas para a Omie…</div>'; ligar(); return;
  }
  if (OM.erro) { $("#corpo").innerHTML = barra + '<div class="erro">' + esc(OM.erro) + "</div>"; ligar(); return; }
  var de = new Date(F.de + "T00:00:00").getTime(), ate = new Date(F.ate + "T23:59:59").getTime();
  var todos = (OM.d.lista || []).filter(function (o) { return o.enviadoEm >= de && o.enviadoEm <= ate; });
  var l = todos.filter(function (o) { return !OM.sit || (o.receb && o.receb.situacao === OM.sit); });
  var sm = function (fn) { return l.reduce(function (s, o) { return s + (fn(o) || 0); }, 0); };
  var rb = function (o, k) { return o.receb ? o.receb[k] || 0 : 0; };
  var env = sm(function (o) { return o.totalEnviado; }), fat = sm(function (o) { return rb(o, "valor"); }), pag = sm(function (o) { return rb(o, "pago"); }), liq = sm(function (o) { return rb(o, "liquido"); }), abe = sm(function (o) { return rb(o, "aberto"); }), ven = sm(function (o) { return rb(o, "vencido"); });
  var cont = {}; todos.forEach(function (o) { var k = o.receb ? o.receb.situacao : "sem"; cont[k] = (cont[k] || 0) + 1; });
  var h = barra + '<div class="kpis fin-kpis">' +
    '<div class="kpi"><span>Enviado para a Omie</span><b>' + brl(env) + "</b><small>" + l.length + " OS · faturado lá " + brl(fat) + "</small></div>" +
    '<div class="kpi"><span>Recebido</span><b>' + brl(pag) + "</b><small>" + (cont.paga || 0) + " pagas" + (cont.parcial ? " · " + cont.parcial + " em parte" : "") + "</small></div>" +
    '<div class="kpi"><span>Em aberto</span><b>' + brl(abe) + "</b><small>" + (ven ? "vencido " + brl(ven) : "nada vencido") + (cont.aguardando ? " · " + cont.aguardando + " aguardando faturar" : "") + "</small></div>" +
    '<div class="kpi dark"><span>Líquido que entrou</span><b>' + brl(liq) + "</b><small>pago − descontos + juros/multa (Omie)</small></div></div>";
  var alerta = (cont.nao_encontrado ? cont.nao_encontrado + (cont.nao_encontrado === 1 ? " OS não foi encontrada" : " OS não foram encontradas") + " na Omie (pedido/OS de serviço excluído). " : "") + (cont.sem ? cont.sem + " OS ainda sem consulta na Omie: clique em Atualizar situação na Omie." : "");
  if (alerta) h += '<div class="alerta">⚠ ' + esc(alerta) + "</div>";
  if (!l.length) { $("#corpo").innerHTML = h + '<div class="vazio">Nenhuma OS enviada para a Omie neste período' + (OM.sit ? " com essa situação" : "") + ".</div>"; ligar(); return; }
  h += '<div class="box"><table class="fin-tab om-tab"><thead><tr><th>OS</th><th>Cliente</th><th>Omie</th><th>Situação</th><th class="r">Enviado</th><th class="r">Faturado<br>na Omie</th><th class="r">Pago</th><th class="r">Juros +<br>multa</th><th class="r">Desconto</th><th class="r">Líquido</th><th class="r">Em aberto</th></tr></thead><tbody>' +
    l.map(function (o) {
      var r = o.receb, si = r ? SIT_OM[r.situacao] || [r.texto, "pend"] : ["Não consultada", "pend"];
      var nums = [o.pedidoNumero ? "Pedido " + esc(o.pedidoNumero) : "", o.osNumero ? "OS serv. " + esc(o.osNumero) : ""].filter(Boolean).join("<br>");
      return "<tr><td><b>" + esc(o.num) + '</b><div class="mut">' + esc(o.enviadoTxt || "") + "</div></td><td>" + esc(o.cliente) + '<div class="mut">' + esc(o.empresa) + "</div></td><td>" + (nums || "—") + "</td>" +
        '<td><span class="om-sit om-' + si[1] + '">' + esc(si[0]) + "</span>" + (r && r.detalhe ? '<div class="mut">' + esc(r.detalhe) + "</div>" : "") + "</td>" +
        '<td class="r">' + brl(o.totalEnviado) + '</td><td class="r">' + (r ? brl(r.valor) : "—") + '</td><td class="r">' + (r ? brl(r.pago) : "—") + '</td><td class="r">' + (r ? brl((r.juros || 0) + (r.multa || 0)) : "—") + '</td><td class="r">' + (r ? brl(r.desconto) : "—") +
        '</td><td class="r"><b>' + (r ? brl(r.liquido) : "—") + '</b></td><td class="r">' + (r ? brl(r.aberto) : "—") + "</td></tr>";
    }).join("") +
    '</tbody><tfoot><tr><td colspan="4">Total · ' + l.length + ' OS</td><td class="r">' + brl(env) + '</td><td class="r">' + brl(fat) + '</td><td class="r">' + brl(pag) + '</td><td class="r">' + brl(sm(function (o) { return rb(o, "juros") + rb(o, "multa"); })) + '</td><td class="r">' + brl(sm(function (o) { return rb(o, "desconto"); })) + '</td><td class="r">' + brl(liq) + '</td><td class="r">' + brl(abe) + "</td></tr></tfoot></table></div>" +
    '<p class="mut">Período pela data de envio para a Omie. Valores vindos dos títulos a receber da Omie (pedido de venda + OS de serviço). Líquido = valor pago − descontos + juros e multa, como a Omie mostra. A situação é atualizada sozinha uma vez por dia.</p>';
  $("#corpo").innerHTML = h; ligar();
}
function finFiltradas() { return finBase().filter(function (o) { return !F.off[o.tipo]; }); }
function finBase() { var f = S.f; return F.d.os.filter(function (o) { return (!f.tipo || o.tipo === f.tipo) && (!f.equipe || o.equipe === f.equipe) && (!f.tec || o.pessoas.indexOf(f.tec) >= 0) && (!f.aux || o.auxiliar === f.aux); }); }
function finSoma(l, fn) { return l.reduce(function (s, o) { return s + (fn(o) || 0); }, 0); }
function pctTxt(v) { return v == null ? "—" : String(v).replace(".", ",") + "%"; }
function finDesenhar() {
  var ch = F.de + "|" + F.ate;
  var barra = subAbas() + '<div class="fin-barra"><label>De <input type="date" class="sel" id="fin-de" value="' + esc(F.de) + '"></label><label>Até <input type="date" class="sel" id="fin-ate" value="' + esc(F.ate) + '"></label><button type="button" class="btn" id="fin-ir">Aplicar período</button><span class="sp"></span><button type="button" class="btn" id="fin-xls"' + (F.d && F.chave === ch ? "" : " disabled") + ">Exportar Excel</button></div>";
  function ligar() {
    var ir = $("#fin-ir"); if (ir) ir.onclick = function () { var de = $("#fin-de").value, ate = $("#fin-ate").value; if (!de || !ate || de > ate) { alert("Período inválido: confira as datas."); return; } F.de = de; F.ate = ate; finDesenhar(); };
    var xl = $("#fin-xls"); if (xl) xl.onclick = function () { finExcel(xl); };
    var cs = $("#fin-cfg-ok"); if (cs) cs.onclick = function () {
      var v = function (id) { return String($(id).value || "").trim().replace(",", "."); };
      cs.disabled = true; cs.textContent = "Salvando…";
      fetch("/api/analise-lucro/config", { method: "PUT", credentials: "same-origin", headers: { "x-sgo": "1", "content-type": "application/json" }, body: JSON.stringify({ imp_produto: v("#fin-ip"), imp_servico: v("#fin-is"), comissao: v("#fin-co") }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.erro || "Erro " + r.status); return j; }); })
        .then(function () { F.chave = ""; finDesenhar(); })
        .catch(function (e) { alert(e.message); cs.disabled = false; cs.textContent = "Salvar padrão"; });
    };
    $$("[data-ft]").forEach(function (b) { b.onclick = function () { var k = b.dataset.ft; if (F.off[k]) delete F.off[k]; else F.off[k] = true; finDesenhar(); }; });
    var ft = $("#fin-tp-todos"); if (ft) ft.onclick = function () { F.off = {}; finDesenhar(); };
    $$("[data-fo]").forEach(function (tr) { tr.onclick = function () { F.aberta[tr.dataset.fo] = !F.aberta[tr.dataset.fo]; finDesenhar(); }; tr.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tr.onclick(); } }; });
  }
  if (F.chave !== ch) {
    if (!F.carregando) {
      F.carregando = true;
      api("/api/financeiro-os?de=" + F.de + "&ate=" + F.ate).then(function (d) { F.d = d; F.erro = ""; }).catch(function (e) { F.d = null; F.erro = e.message; })
        .then(function () { F.chave = ch; F.carregando = false; if (S.aba === "fin") finDesenhar(); });
    }
    $("#corpo").innerHTML = barra + '<div class="vazio">Calculando custo, impostos e comissão de cada OS…</div>'; ligar(); return;
  }
  if (F.erro || !F.d) { $("#corpo").innerHTML = barra + '<div class="erro">' + esc(F.erro || "Sem dados.") + "</div>"; ligar(); return; }
  var l = finFiltradas(), cfg = F.d.config || {}, chh = F.d.custoHora || {};
  var rec = finSoma(l, function (o) { return o.receita; }), cus = finSoma(l, function (o) { return o.custo; }), imp = finSoma(l, function (o) { return o.impostos; }), com = finSoma(l, function (o) { return o.comissao; }), liq = finSoma(l, function (o) { return o.liquido; });
  var nAv = l.filter(function (o) { return o.avisos && o.avisos.length; }).length;
  var pctIn = function (n) { return String(Number(n) || 0).replace(".", ","); }, ro = F.d.podeAlterar ? "" : " readonly";
  var cfgBox = '<div class="fin-cfg"><b>Padrão de impostos e comissão</b>' +
    '<label>Imposto sobre produtos <span><input class="sel" id="fin-ip" inputmode="decimal" value="' + pctIn(cfg.imp_produto) + '"' + ro + '>%</span></label>' +
    '<label>Imposto sobre serviços <span><input class="sel" id="fin-is" inputmode="decimal" value="' + pctIn(cfg.imp_servico) + '"' + ro + '>%</span></label>' +
    '<label>Comissão do vendedor <span><input class="sel" id="fin-co" inputmode="decimal" value="' + pctIn(cfg.comissao) + '"' + ro + '>%</span></label>' +
    (F.d.podeAlterar ? '<button type="button" class="btn" id="fin-cfg-ok">Salvar padrão</button>' : '<small>Só o administrador altera.</small>') +
    '<small class="fin-cfg-n">O mesmo padrão da análise financeira do orçamento (lá continua igual). Comissão: a da venda no CRM; OS com orçamento e sem venda no CRM usa este %.</small></div>';
  var base = finBase(), nOff = ORDEM.filter(function (k) { return F.off[k]; }).length;
  var cards = '<div class="fin-tps-topo"><span>Clique nos tipos para acender ou apagar no relatório.</span>' + (nOff ? '<button type="button" class="lnk" id="fin-tp-todos">Acender todos</button>' : "") + '</div><div class="fin-tps">' + ORDEM.map(function (k) {
    var ls = base.filter(function (o) { return o.tipo === k; }), on = !F.off[k];
    return '<button type="button" class="fin-tp' + (on ? " on" : "") + '" style="--c:' + TIPOS[k].c + '" data-ft="' + k + '" aria-pressed="' + on + '" title="' + (on ? "Clique para tirar do relatório" : "Clique para mostrar no relatório") + '"><div class="n"><b>' + ls.length + "</b><span>" + TIPOS[k].nome + '</span></div><div class="l"><span>' + horas(soma(ls, "minutos")) + " no cliente</span><b>" + brl(finSoma(ls, function (o) { return o.liquido; })) + "</b></div></button>";
  }).join("") + "</div>";
  var h = barra + cfgBox + cards + '<div class="kpis fin-kpis"><div class="kpi"><span>Cobrado dos clientes</span><b>' + brl(rec) + "</b><small>produtos " + brl(finSoma(l, function (o) { return o.produtos.venda; })) + " · mão de obra " + brl(finSoma(l, function (o) { return o.maoObra.venda; })) + "</small></div>" +
    '<div class="kpi"><span>Custo real</span><b>' + brl(cus) + "</b><small>produtos " + brl(finSoma(l, function (o) { return o.produtos.custo; })) + " · mão de obra " + brl(finSoma(l, function (o) { return o.maoObra.custo; })) + "</small></div>" +
    '<div class="kpi"><span>Impostos + comissão</span><b>' + brl(imp + com) + "</b><small>impostos " + brl(imp) + " · comissão " + brl(com) + "</small></div>" +
    '<div class="kpi dark"><span>Lucro líquido · ' + l.length + " OS</span><b" + (liq < 0 ? ' style="color:#FF8A80"' : "") + ">" + brl(liq) + "</b><small>margem " + (rec ? pctTxt(Math.round(liq / rec * 1000) / 10) : "—") + "</small></div></div>";
  if (nAv) h += '<div class="alerta">⚠ ' + nAv + (nAv === 1 ? " OS tem" : " OS têm") + " aviso no cálculo (produto sem custo, OS sem fechamento ou sem custo/hora). Clique na OS para ver.</div>";
  if (!l.length) { $("#corpo").innerHTML = h + '<div class="vazio">Nenhuma OS finalizada neste período' + (S.f.tipo || S.f.equipe || S.f.tec || S.f.aux ? " com esses filtros" : "") + (nOff && base.length ? " nos tipos acesos" : "") + ".</div>"; ligar(); return; }
  h += '<div class="box"><table class="fin-tab"><thead><tr><th>OS</th><th>Tipo</th><th>Cliente</th><th class="r">Tempo</th><th class="r">Venda<br>produtos</th><th class="r">Custo<br>produtos</th><th class="r">Venda<br>mão de obra</th><th class="r">Custo<br>mão de obra</th><th class="r">Impostos</th><th class="r">Comissão</th><th class="r">Lucro<br>líquido</th><th class="r">Margem</th></tr></thead><tbody>' +
    l.map(function (o) {
      var t = TIPOS[o.tipo] || TIPOS.pedido, ab = !!F.aberta[o.id], mo = o.maoObra;
      var r = '<tr class="fin-l' + (ab ? " on" : "") + '" data-fo="' + esc(o.id) + '" tabindex="0" aria-expanded="' + ab + '"><td><b>' + esc(o.num) + "</b>" + (o.avisos && o.avisos.length ? ' <span class="fin-av" title="Tem aviso no cálculo">⚠</span>' : "") + '<div class="mut">' + dbr(o.fim) + '</div></td><td><span class="tag" style="--c:' + t.c + '">' + t.curto + "</span>" + (o.cobertura ? '<div class="mut">coberta</div>' : "") + (o.bonificada ? '<div class="mut fin-bonif">bonificada</div>' : "") + '</td><td class="cli">' + esc(o.cliente) + '<div class="mut">' + esc(o.pessoas.join(", ")) + (o.auxiliar ? " + " + esc(o.auxiliar) : "") + "</div></td>" +
        '<td class="r">' + horas(o.minutos) + '</td><td class="r">' + brl(o.produtos.venda) + '</td><td class="r">' + brl(o.produtos.custo) + (o.produtos.semCusto ? '<div class="mut fin-sc">' + o.produtos.semCusto + " sem custo</div>" : "") + '</td><td class="r">' + brl(mo.venda) + '</td><td class="r">' + brl(mo.custo) +
        '</td><td class="r">' + brl(o.impostos) + '</td><td class="r">' + brl(o.comissao) + '</td><td class="r"><b' + (o.liquido < 0 ? ' class="fin-neg"' : "") + ">" + brl(o.liquido) + '</b></td><td class="r">' + pctTxt(o.margem) + "</td></tr>";
      if (ab) {
        var cTec = mo.horaTec == null ? "sem custo de hora do técnico no cadastro" : horas(o.minutos) + " × " + mo.nTec + (mo.nTec === 1 ? " técnico" : " técnicos") + " × " + brl(mo.horaTec) + "/h = " + brl(mo.custoTec);
        var cAux = !mo.aux ? "" : mo.horaAux == null ? " · auxiliar sem custo de hora no cadastro" : " · auxiliar " + horas(o.minutos) + " × " + brl(mo.horaAux) + "/h = " + brl(mo.custoAux);
        r += '<tr class="fin-det"><td colspan="12"><div><b>Mão de obra:</b> cobrado ' + brl(mo.venda) + " (" + esc(mo.fonte) + ")" + (mo.horas > 0 ? " · rendeu " + brl(mo.venda / mo.horas) + "/h no cliente" : "") + " · custo " + cTec + cAux + "</div>" +
          "<div><b>Impostos:</b> produtos " + brl(o.impProd) + " (" + pctTxt(cfg.imp_produto) + ") · serviços " + brl(o.impServ) + " (" + pctTxt(cfg.imp_servico) + ") · <b>Comissão:</b> " + brl(o.comissao) + " (" + esc(o.comFonte) + ")" + (o.orcNum ? " · orçamento " + esc(o.orcNum) : "") + "</div>" +
          (o.avisos && o.avisos.length ? '<div class="fin-avt">⚠ ' + o.avisos.map(esc).join(" · ") + "</div>" : "") + "</td></tr>";
      }
      return r;
    }).join("") +
    '</tbody><tfoot><tr><td colspan="3">Total · ' + l.length + ' OS</td><td class="r">' + horas(soma(l, "minutos")) + '</td><td class="r">' + brl(finSoma(l, function (o) { return o.produtos.venda; })) + '</td><td class="r">' + brl(finSoma(l, function (o) { return o.produtos.custo; })) + '</td><td class="r">' + brl(finSoma(l, function (o) { return o.maoObra.venda; })) + '</td><td class="r">' + brl(finSoma(l, function (o) { return o.maoObra.custo; })) +
    '</td><td class="r">' + brl(imp) + '</td><td class="r">' + brl(com) + '</td><td class="r">' + brl(liq) + '</td><td class="r">' + (rec ? pctTxt(Math.round(liq / rec * 1000) / 10) : "—") + "</td></tr></tfoot></table>" +
    '<div class="nota">Clique na OS para ver o cálculo. Cobrado = orçamento com descontos + adicionais do fechamento; mão de obra pelo valor fechado na finalização. Custo do produto pela última compra (sem compra, custo médio do cadastro). ' +
    "Custo da mão de obra = tempo real no cliente × custo/hora do cadastro de Mão de obra (técnico " + (chh.tec == null ? "sem custo" : brl(chh.tec) + "/h") + ", auxiliar " + (chh.aux == null ? "sem custo" : brl(chh.aux) + "/h") + "). " +
    "Impostos: " + pctTxt(cfg.imp_produto) + " sobre produtos e " + pctTxt(cfg.imp_servico) + " sobre serviços. Comissão: a da venda no CRM; orçamento sem venda no CRM usa " + pctTxt(cfg.comissao) + ".</div></div>";
  $("#corpo").innerHTML = h; ligar();
}
function finLib(u) { return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = u; s.onload = ok; s.onerror = function () { no(new Error("não foi possível carregar o gerador de Excel (verifique a internet)")); }; document.head.appendChild(s); }); }
function finExcel(bt) {
  if (!F.d) return;
  var l = finFiltradas(), cfg = F.d.config || {};
  bt.disabled = true;
  (window.ExcelJS ? Promise.resolve() : finLib("https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js")).then(function () {
    var X = window.ExcelJS, wb = new X.Workbook(); wb.creator = "SGO Âncora"; wb.created = new Date();
    var ws = wb.addWorksheet("Relatório financeiro", { views: [{ showGridLines: false, state: "frozen", ySplit: 9 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    ws.columns = [{ width: 10 }, { width: 12 }, { width: 16 }, { width: 38 }, { width: 30 }, { width: 9 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 13 }, { width: 13 }, { width: 15 }, { width: 9 }, { width: 50 }];
    var PRETO = "FF141414", AMA = "FFFFD200", AMA2 = "FFFFF6CC", CINZA = "FFF3F3EF", LIN = "FFD6D6CF", BR = "FFFFFFFF", VERM = "FFB3261E";
    var fino = { style: "thin", color: { argb: LIN } }, borda = { top: fino, left: fino, bottom: fino, right: fino }, MO = '"R$" #,##0.00;[Red]-"R$" #,##0.00';
    var fundo = function (c, cor) { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: cor } }; };
    var faixa = function (n, t, cor, ct, tam, neg, alt) { ws.mergeCells("A" + n + ":P" + n); var c = ws.getCell("A" + n); c.value = t; fundo(c, cor); c.font = { size: tam, bold: !!neg, color: { argb: ct } }; c.alignment = { vertical: "middle", indent: 1 }; ws.getRow(n).height = alt; };
    var dbr4 = function (iso) { return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : ""; };
    faixa(1, "RELATÓRIO FINANCEIRO DE OS · " + dbr4(F.d.de) + " a " + dbr4(F.d.ate), PRETO, AMA, 16, true, 30);
    var fora = ORDEM.filter(function (k) { return F.off[k]; }).map(function (k) { return TIPOS[k].nome; });
    var filtro = [S.f.tipo ? (TIPOS[S.f.tipo] || {}).nome : "", S.f.equipe, S.f.tec, S.f.aux, fora.length ? "sem " + fora.join(", ") : ""].filter(Boolean).join(" · ");
    faixa(2, "Lucro líquido de cada OS finalizada (cobrado × custo real)" + (filtro ? " · filtro: " + filtro : "") + " · gerado em " + new Date().toLocaleString("pt-BR"), PRETO, BR, 10, false, 18);
    ws.mergeCells("A3:P3"); fundo(ws.getCell("A3"), AMA); ws.getRow(3).height = 4;
    [["Imposto sobre produtos", (cfg.imp_produto || 0) / 100], ["Imposto sobre serviços", (cfg.imp_servico || 0) / 100]].forEach(function (x, k) {
      var n = 5 + k; ws.mergeCells("A" + n + ":C" + n); var a = ws.getCell("A" + n), b = ws.getCell("D" + n); a.value = x[0]; a.font = { bold: true }; fundo(a, CINZA); b.value = x[1]; b.numFmt = "0.00%"; fundo(b, AMA2); b.border = borda; b.alignment = { horizontal: "left" };
    });
    ws.mergeCells("E5:P6"); var nt = ws.getCell("E5"); nt.value = "As alíquotas em D5:D6 podem ser alteradas: impostos e lucro recalculam. Comissão: a da venda no CRM; orçamento sem venda no CRM usa " + (cfg.comissao || 0) + "%."; nt.font = { italic: true, size: 9, color: { argb: "FF5A5A5A" } }; nt.alignment = { wrapText: true, vertical: "middle" };
    var hr = 9, cab = ["OS", "Finalizada", "Tipo", "Cliente", "Técnicos", "Horas", "Venda produtos", "Custo produtos", "Venda mão de obra", "Custo mão de obra", "Receita", "Impostos", "Comissão", "Lucro líquido", "Margem", "Observações"];
    cab.forEach(function (t, k) { var c = ws.getRow(hr).getCell(k + 1); c.value = t; fundo(c, PRETO); c.font = { bold: true, color: { argb: AMA } }; c.alignment = { horizontal: k >= 5 && k <= 14 ? "right" : "left", vertical: "middle", wrapText: true }; c.border = borda; });
    ws.getRow(hr).height = 30;
    var n = hr + 1, ini = n;
    l.forEach(function (o, k) {
      var row = ws.getRow(n), mo = o.maoObra;
      var obs = [mo.fonte, o.comFonte].concat(o.avisos || []).filter(Boolean).join(" · ");
      var v = [o.num, o.fim ? new Date(o.fim + "T12:00:00") : null, ((TIPOS[o.tipo] || {}).nome || o.tipo) + (o.cobertura ? " (coberta)" : "") + (o.bonificada ? " (bonificada)" : ""), o.cliente, o.pessoas.join(", ") + (o.auxiliar ? " + " + o.auxiliar : ""), Math.round(o.minutos / 60 * 100) / 100,
        o.produtos.venda, o.produtos.custo, mo.venda, mo.custo, { formula: "G" + n + "+I" + n }, { formula: "ROUND(G" + n + "*$D$5+I" + n + "*$D$6,2)" }, o.comissao,
        { formula: "K" + n + "-L" + n + "-M" + n + "-H" + n + "-J" + n }, { formula: 'IF(K' + n + '=0,"",N' + n + "/K" + n + ")" }, obs];
      v.forEach(function (val, c) { var cl = row.getCell(c + 1); cl.value = val; cl.border = borda; if (c === 1) cl.numFmt = "dd/mm/yyyy"; if (c === 5) cl.numFmt = "0.00"; if (c >= 6 && c <= 13) cl.numFmt = MO; if (c === 14) cl.numFmt = "0.0%"; if (c === 15) { cl.font = { size: 9, color: { argb: o.avisos && o.avisos.length ? VERM : "FF5A5A5A" } }; cl.alignment = { wrapText: true, vertical: "top" }; } if (c === 13) cl.font = { bold: true }; if (k % 2) fundo(cl, "FFFAFAF7"); });
      n++;
    });
    var fim = n - 1, tr = ws.getRow(n);
    tr.getCell(1).value = "TOTAL · " + l.length + " OS";
    ["F", "G", "H", "I", "J", "K", "L", "M", "N"].forEach(function (col) { var c = ws.getCell(col + n); c.value = l.length ? { formula: "SUM(" + col + ini + ":" + col + fim + ")" } : 0; c.numFmt = col === "F" ? "0.00" : MO; });
    ws.getCell("O" + n).value = { formula: 'IF(K' + n + '=0,"",N' + n + "/K" + n + ")" }; ws.getCell("O" + n).numFmt = "0.0%";
    for (var c = 1; c <= 16; c++) { var cl = tr.getCell(c); fundo(cl, PRETO); cl.font = { bold: true, color: { argb: AMA } }; cl.border = borda; }
    ws.mergeCells("A" + n + ":E" + n); tr.height = 22;
    ws.mergeCells("A" + (n + 2) + ":P" + (n + 2)); var rod = ws.getCell("A" + (n + 2));
    rod.value = "Cobrado = orçamento com descontos + adicionais do fechamento; mão de obra pelo valor fechado na finalização. Custo do produto pela última compra (sem compra, custo médio do cadastro). Custo da mão de obra = tempo real no cliente × custo/hora do cadastro de Mão de obra (técnicos marcados + auxiliar).";
    rod.font = { italic: true, size: 9, color: { argb: "FF5A5A5A" } }; rod.alignment = { wrapText: true }; ws.getRow(n + 2).height = 28;
    ws.autoFilter = { from: { row: hr, column: 1 }, to: { row: Math.max(hr, fim), column: 16 } };
    return wb.xlsx.writeBuffer();
  }).then(function (buf) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = "Relatorio financeiro de OS " + F.d.de + " a " + F.d.ate + ".xlsx"; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }).catch(function (e) { alert("Não foi possível gerar o Excel: " + e.message); }).then(function () { bt.disabled = false; });
}
if (MODO_FIN) {
  var brr = $(".barra"), abs = $(".abas"); if (brr) brr.hidden = true; if (abs) abs.hidden = true;
  $("#corpo").innerHTML = '<p class="mut">Carregando…</p>';
  var p0 = periodo(); F.de = p0.de; F.ate = p0.ate;
  api("/api/eu").then(function (e) {
    var perms = (e && e.permissoes) || [];
    FABAS.forEach(function (a) { FPODE[a[0]] = !!(e && (e.admin || perms.indexOf(a[1]) >= 0)); });
    var livres = FABAS.filter(function (a) { return FPODE[a[0]]; }).map(function (a) { return a[0]; });
    var pedida = ""; try { pedida = new URLSearchParams(location.search).get("aba") || ""; } catch (er) {}
    if (!livres.length) { $("#corpo").innerHTML = '<div class="alerta">Você não tem acesso a nenhuma aba do Relatório financeiro. Peça ao administrador para liberar em Usuários.</div>'; return; }
    FSUB = livres.indexOf(pedida) >= 0 ? pedida : livres[0];
    desenhar();
  }).catch(function () { $("#corpo").innerHTML = '<div class="alerta">Não foi possível conferir o seu acesso. Atualize a página.</div>'; });
}
$("#m-ant").onclick = function () { S.mes--; if (S.mes < 0) { S.mes = 11; S.ano--; } carregar(); };
$("#m-prox").onclick = function () { S.mes++; if (S.mes > 11) { S.mes = 0; S.ano++; } carregar(); };
[["#f-tipo", "tipo"], ["#f-equipe", "equipe"], ["#f-tec", "tec"], ["#f-aux", "aux"]].forEach(function (p) { $(p[0]).onchange = function () { S.f[p[1]] = this.value; desenhar(); }; });
$$(".abas button").forEach(function (b) { b.onclick = function () { S.aba = b.dataset.a; $$(".abas button").forEach(function (z) { z.classList.toggle("on", z === b); z.setAttribute("aria-selected", z === b); }); if (S.d) desenhar(); }; });
$("#b-csv").onclick = function () { if (S.d) csv(); };
$("#b-hist").onclick = function () { try { parent.postMessage({ sgo: "ir", url: "/assistencia/historico" }, "*"); } catch (er) {} };
$("#b-imp").onclick = function () { window.print(); };
if (!MODO_FIN) carregar();

