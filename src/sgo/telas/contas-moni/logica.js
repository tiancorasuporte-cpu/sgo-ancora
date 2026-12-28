/* Contas monitoradas (Moni) × contratos Omie. O Moni só é lido; vínculos ficam no SGO. */

"use strict";
var $ = function (s) { return document.querySelector(s); };
// Faturamento / Contratos › Todos os contratos abre esta mesma tela com ?modo=todos.
var MODO_TODOS = new URLSearchParams(location.search).get("modo") === "todos";
var S = { d: null, aba: MODO_TODOS ? "todos" : "contas", vinc: "", q: "", emp: "todas", st: "pend", sel: {}, lim: 200, aberto: null, abertoCtr: null, alvo: null, q2: "", app2: "", sit2: null, sitM: "", lim2: 200 };
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function brl(n) { return n == null || n === "" ? "—" : Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function num(n) { return Number(n || 0).toLocaleString("pt-BR"); }
function doc(d) { d = String(d || ""); if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"); if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4"); return d; }
function dataBR(s) { if (!s) return "—"; var p = String(s).slice(0, 10).split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : s; }
function quando(s) { if (!s) return "nunca"; var d = new Date(s); return d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }
function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
function toast(t) { var e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.remove("on"); }, 3600); }
function api(m, u, b) {
  return fetch(u, { method: m, credentials: "same-origin", headers: { "content-type": "application/json", "x-sgo": "1" }, body: b ? JSON.stringify(b) : undefined }).then(function (r) {
    if (r.status === 401) { (window.top || window).location.href = "/login"; throw new Error("Sessão expirada"); }
    return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.erro || d.msg || "Erro " + r.status); e.status = r.status; e.dados = d; throw e; } return d; });
  });
}
function chave(i) { return i.empresa + ":" + i.codigo; }
function ref(i) { return { empresa: i.empresa, conta: i.codigo }; }
function porChave(k) { return (S.d && S.d.mapa[k]) || null; }
var ROT = { sem: "Sem contrato", sugerida: "Sugerida", vinculada: "Vinculada", isenta: "Sem cobrança", cancelada: "Cancelada", excluida: "Excluída no Moni" };

function linhaAgenda(rot, a, fallback, regra, auto) {
  var em = a && a.em ? a.em : fallback;
  var falhou = a && a.ok === false;
  return rot + ": " + esc(quando(em)) + (a && a.origem ? " (" + esc(a.origem) + ")" : "") + (falhou ? ' <b style="color:#8E1B1B" title="' + esc(a.erro || "") + '">· falhou</b>' : "") + '<br><span style="opacity:.8">' + (auto ? regra : "atualização automática desligada") + "</span>";
}
// ---------- dados ----------
function carregar() {
  $("#tb").innerHTML = '<tr><td colspan="6" class="vazio">Carregando…</td></tr>';
  return api("GET", "/api/moni-contas").then(function (d) {
    d.mapa = {}; d.itens.forEach(function (i) { i._b = norm([i.conta, i.codigo, i.nome, i.razao, i.doc, i.dono && i.dono.nome, i.contrato && (i.contrato.numero + " " + i.contrato.cliente), i.empresaNome, i.isencao].join(" ")); d.mapa[chave(i)] = i; });
    S.d = d;
    Object.keys(S.sel).forEach(function (k) { if (!d.mapa[k]) delete S.sel[k]; });
    empresasSelect(); desenhar();
    if (S.aberto && d.mapa[S.aberto]) abrir(S.aberto);
    else if (S.abertoCtr) abrirContrato(S.abertoCtr);
  }).catch(function (e) { $("#tb").innerHTML = '<tr><td colspan="6" class="vazio">' + esc(e.message) + "</td></tr>"; });
}
function empresasSelect() {
  var d = S.d, n = {};
  d.itens.forEach(function (i) { if (!i.cancelada) n[i.empresa] = (n[i.empresa] || 0) + 1; });
  var h = '<option value="todas">Todas as empresas do Moni</option><option value="proprias">Nossas (' + esc(d.empresas.filter(function (e) { return e.propria; }).map(function (e) { return e.nome; }).join(" + ")) + ")</option><option value=\"terceiras\">Só terceiras</option>";
  d.empresas.forEach(function (e) { h += '<option value="' + e.codigo + '">' + e.codigo + " · " + esc(e.nome) + " (" + num(n[e.codigo] || 0) + ")" + (e.propria ? "" : " · terceira") + "</option>"; });
  $("#emp").innerHTML = h; $("#emp").value = S.emp;
}
function daEmpresa(i) {
  if (S.emp === "todas") return true;
  if (S.emp === "proprias") return i.propria;
  if (S.emp === "terceiras") return !i.propria;
  return String(i.empresa) === S.emp;
}
function passaStatus(i, st) {
  if (st === "todas") return true;
  if (st === "cancelada") return i.cancelada && !i.excluida;
  if (st === "excluida") return !!i.excluida;
  if (st === "resolvido") return alertaResolvido(i);
  if (i.cancelada) return st === "alerta" && i.alertas.length > 0;
  if (st === "pend") return i.status === "sem" || i.status === "sugerida";
  if (st === "alerta") return i.alertas.length > 0;
  if (st === "osp") return !!i.osPendente;
  if (st === "nova") return i.nova && (i.status === "sem" || i.status === "sugerida");
  return i.status === st;
}
/** Alerta resolvido e ainda valendo (mesma situação, antes da data de revisão). */
function alertaResolvido(i) { return !!(i.resolucao && !i.resolucao.vencida && i.alertasResolvidos && i.alertasResolvidos.length); }
/** Pode marcar na tabela: conta normal, ou cancelada/excluída só para resolver ou reabrir alerta. */
function selecionavel(i) { return !i.semMoni && (!i.cancelada || i.alertas.length > 0 || alertaResolvido(i)); }
function lista() {
  var q = norm(S.q).trim(), qd = S.q.replace(/\D/g, "");
  return S.d.itens.filter(function (i) {
    if (!daEmpresa(i) || !passaStatus(i, S.st)) return false;
    if (!q) return true;
    return i._b.indexOf(q) >= 0 || (qd.length >= 3 && String(i.doc || "").indexOf(qd) >= 0);
  }).sort(function (a, b) { return (b.nova - a.nova) || (a.empresa - b.empresa) || String(a.conta).localeCompare(String(b.conta), "pt-BR", { numeric: true }); });
}

// ---------- desenho ----------
function desenhar() {
  if (!S.d) return;
  var base = S.d.itens.filter(daEmpresa), c = { sem: 0, sugerida: 0, vinculada: 0, isenta: 0, alerta: 0, nova: 0, cancelada: 0, excluida: 0, osp: 0, resolvido: 0 };
  base.forEach(function (i) {
    if (i.alertas.length) c.alerta++;
    if (alertaResolvido(i)) c.resolvido++;
    if (i.osPendente) c.osp++;
    if (i.cancelada) { if (i.excluida) c.excluida++; else c.cancelada++; return; }
    c[i.status]++;
    if (i.nova && (i.status === "sem" || i.status === "sugerida")) c.nova++;
  });
  var K = [["pend", "k-sem", c.sem + c.sugerida, "Pendentes (sem contrato)"], ["sugerida", "k-sug", c.sugerida, "Com sugestão pronta"], ["osp", "k-sug", c.osp, "Conectadas por OS · contrato pendente"], ["nova", "k-sem", c.nova, "Novas sem contrato (30 dias)"], ["vinculada", "k-vin", c.vinculada, "Vinculadas"], ["isenta", "k-ise", c.isenta, "Sem cobrança"], ["alerta", "k-al", c.alerta, "Com alerta"], ["resolvido", "k-vin", c.resolvido, "Alertas resolvidos"]];
  $("#kpis").innerHTML = K.map(function (k) { return '<button type="button" class="kpi ' + k[1] + (S.st === k[0] ? " on" : "") + '" data-st="' + k[0] + '"><b>' + num(k[2]) + "</b><span>" + k[3] + "</span></button>"; }).join("");
  var CH = [["pend", "Pendentes"], ["sem", "Sem contrato"], ["sugerida", "Sugeridas"], ["vinculada", "Vinculadas"], ["isenta", "Sem cobrança"], ["alerta", "Com alerta"], ["resolvido", "Alertas resolvidos"], ["osp", "Contrato pendente (OS)"], ["nova", "Novas"], ["cancelada", "Canceladas no Moni"], ["excluida", "Excluídas no Moni"], ["todas", "Todas"]];
  var cc = { pend: c.sem + c.sugerida, sem: c.sem, sugerida: c.sugerida, vinculada: c.vinculada, isenta: c.isenta, alerta: c.alerta, resolvido: c.resolvido, osp: c.osp, nova: c.nova, cancelada: c.cancelada, excluida: c.excluida, todas: base.length };
  $("#chips").innerHTML = CH.map(function (x) { return '<button type="button" class="chip' + (S.st === x[0] ? " on" : "") + '" data-st="' + x[0] + '" aria-pressed="' + (S.st === x[0]) + '">' + x[1] + " <em>" + num(cc[x[0]]) + "</em></button>"; }).join("");
  var s = S.d.sincronizado, ag = S.d.agenda || {};
  $("#sinc").innerHTML = linhaAgenda("Moni", ag.moni, s.moni, "automático a cada 15 min", ag.auto !== false) + "<br>" + linhaAgenda("Contratos Omie", ag.omie, s.omie, "automático todo dia à meia-noite", ag.auto !== false);
  terceira(); tabela(); lote(); contratos();
}
function terceira() {
  var el = $("#terc"), e = S.d.empresas.filter(function (x) { return String(x.codigo) === S.emp; })[0];
  if (!e || e.propria) { el.hidden = true; return; }
  var its = S.d.itens.filter(function (i) { return i.empresa === e.codigo && !i.cancelada && !i.semMoni; });
  var pend = its.filter(function (i) { return i.status === "sem" || i.status === "sugerida"; });
  var ctr = {}; its.forEach(function (i) { if (i.contrato) ctr[i.contrato.id] = i.contrato; });
  var ids = Object.keys(ctr);
  el.hidden = false;
  el.innerHTML = "<div><b>" + esc(e.nome) + "</b> é empresa terceira: normalmente todas as contas dela ficam num contrato só. " + num(its.length) + " contas ativas, <b>" + num(pend.length) + " sem contrato</b>." +
    (ids.length ? " Já vinculadas a: " + ids.map(function (id) { var x = ctr[id]; return esc((x.numero || "s/ nº") + " · " + (x.cliente || "")); }).join("; ") + "." : "") + "</div>" +
    (pend.length ? '<button type="button" class="btn dark" id="b-terc">Vincular as ' + num(pend.length) + " contas pendentes a um contrato</button>" : "");
  var b = $("#b-terc");
  if (b) b.onclick = function () { escolherContrato(pend.map(ref), e.nome + " · " + num(pend.length) + " contas sem contrato", ids.length === 1 ? Number(ids[0]) : null); };
}
function celContrato(i) {
  if (i.contrato) {
    var x = i.contrato;
    return "<div><b>" + esc(x.numero || "s/ nº") + "</b> · " + esc(x.cliente || "") + (i.pagadorDiferente ? '<span class="tag" title="Contrato no nome de outra pessoa, confirmado">pagador diferente</span>' : "") + '</div><div class="sub">' + esc(x.app) + " · " + brl(x.valor) + " · " + num(x.contas) + (x.contas === 1 ? " conta" : " contas") + (x.situacao !== "10" ? " · " + esc(x.situacaoLabel) : "") + "</div>";
  }
  if (i.isencao) return '<div class="sub">Motivo: ' + esc(i.isencao) + "</div>";
  if (i.semMoni) return '<span class="sub">Aguardando a conta aparecer no Moni para vincular.</span>';
  if (i.cancelada) return '<span class="sub">—</span>';
  if (i.sugestoes.length) {
    var g = i.sugestoes[0];
    return '<div class="sug"><button type="button" class="btn adv sm" data-vinc="' + g.id + '" title="Vincular a este contrato">Vincular</button><span class="sub" title="' + esc((g.numero || "") + " · " + (g.cliente || "")) + '">' + esc((g.numero || "s/ nº") + " · " + (g.cliente || "")) + "</span>" +
      (i.sugestoes.length > 1 ? '<button type="button" class="btn ghost sm" data-esc="1">+' + (i.sugestoes.length - 1) + " opções</button>" : "") + "</div>";
  }
  return '<button type="button" class="btn ghost sm" data-esc="1">Escolher contrato</button>';
}
function tabela() {
  var L = lista(), tb = $("#tb");
  S.vis = L;
  if (!L.length) { tb.innerHTML = '<tr><td colspan="6" class="vazio">' + (S.d.itens.length ? "Nenhuma conta neste filtro." : "Nenhuma conta ainda. Clique em “Sincronizar Moni e Omie”.") + "</td></tr>"; }
  else tb.innerHTML = L.slice(0, S.lim).map(function (i) {
    var k = chave(i), sel = !!S.sel[k];
    return '<tr class="lin' + (sel ? " sel" : "") + '" data-k="' + k + '"><td class="ck"><input type="checkbox" data-ck="' + k + '"' + (sel ? " checked" : "") + (selecionavel(i) ? "" : " disabled") + ' aria-label="Selecionar conta ' + esc(i.conta) + '"></td>' +
      "<td><b>" + esc(i.conta) + "</b>" + (i.nova ? '<span class="tag t-nova">nova</span>' : "") + (i.suspensa ? '<span class="tag t-susp">suspensa</span>' : "") + '<div class="sub">' + (i.propria ? "" : '<span class="tag t-terc" style="margin:0">terceira</span> ') + esc(i.empresaNome) + "</div></td>" +
      "<td><div>" + esc(i.nome) + '</div><div class="sub">' + esc([i.doc ? doc(i.doc) : "sem CPF/CNPJ", i.endereco].filter(Boolean).join(" · ")) + "</div></td>" +
      "<td>" + (i.dono ? "<div>" + esc(i.dono.nome) + '</div><div class="sub">' + (i.dono.auto ? "achado pelo CPF/CNPJ" : "definido manualmente") + "</div>" : '<span class="sub">—</span>') + "</td>" +
      '<td><span class="st st-' + i.status + '">' + ROT[i.status] + "</span>" + (i.osPendente ? '<div class="osp" title="Conectada no fechamento da OS ' + esc(i.osPendente.num) + '"><b>Contrato pendente</b> · OS ' + esc(i.osPendente.num) + (i.osPendente.valor != null ? " · " + brl(i.osPendente.valor) + "/mês" : "") + osAcima(i.osPendente) + (i.osPendente.comodato ? " · comodato " + brl(i.osPendente.comodato.valor) + "/mês (OS " + esc(i.osPendente.comodato.os) + ")" + (i.osPendente.comodato.orcado != null && Math.abs(i.osPendente.comodato.valor - i.osPendente.comodato.orcado) > 0.009 ? ' <span class="osp-ac" title="' + esc(i.osPendente.comodato.motivo || "") + '">' + (i.osPendente.comodato.valor > i.osPendente.comodato.orcado ? "+" : "−") + brl(Math.abs(i.osPendente.comodato.valor - i.osPendente.comodato.orcado)) + " acima do orçado</span>" : "") : "") + (i.osPendente.prazo ? " · " + i.osPendente.prazo + " meses" : "") + (i.osPendente.empresaMensal ? " · faturar na " + esc(i.osPendente.empresaMensal) : "") + (i.osPendente.quando ? " · conectada em " + i.osPendente.quando.split("-").reverse().join("/") : "") + "</div>" : "") + i.alertas.map(function (a) { return '<div class="al">⚠ ' + esc(a) + "</div>"; }).join("") + (i.alertaVoltou && i.alertas.length ? '<div class="sub">↺ alerta voltou: ' + esc(i.alertaVoltou) + "</div>" : "") + (alertaResolvido(i) ? '<div class="al-ok">✓ Alerta resolvido · ' + esc(i.resolucao.motivo) + (i.resolucao.revisarEm ? " · revisar em " + dataBR(i.resolucao.revisarEm) : "") + "</div>" : "") + "</td>" +
      "<td>" + celContrato(i) + "</td></tr>";
  }).join("") + (L.length > S.lim ? '<tr><td colspan="6"><div class="mais"><button type="button" class="btn ghost sm" id="b-mais">Mostrar mais ' + num(Math.min(200, L.length - S.lim)) + " de " + num(L.length - S.lim) + "</button></div></td></tr>" : "");
  $("#contagem").textContent = num(L.length) + (L.length === 1 ? " conta" : " contas");
  var sels = L.filter(selecionavel);
  var ckt = $("#ck-todas"); ckt.checked = sels.length > 0 && sels.every(function (i) { return S.sel[chave(i)]; }); ckt.indeterminate = !ckt.checked && sels.some(function (i) { return S.sel[chave(i)]; });
}
function selecionadas() { return Object.keys(S.sel).map(porChave).filter(Boolean); }
function lote() {
  var L = selecionadas(), el = $("#lote");
  if (!L.length) { el.hidden = true; return; }
  var comSug = L.filter(function (i) { return !i.contrato && !i.isencao && i.sugestoes.length; });
  var comAl = L.filter(function (i) { return i.alertas.length > 0; }), resol = L.filter(alertaResolvido), soAlerta = L.some(function (i) { return i.cancelada; });
  var bAl = (comAl.length ? '<button type="button" class="btn adv sm" data-l="ral">Resolver alerta (' + num(comAl.length) + ")…</button>" : "") + (resol.length ? '<button type="button" class="btn ghost sm" data-l="reab">Reabrir alerta (' + num(resol.length) + ")</button>" : "");
  el.hidden = false;
  if (soAlerta) { el.innerHTML = "<span><b>" + num(L.length) + "</b> " + (L.length === 1 ? "conta selecionada" : "contas selecionadas") + ' <span class="sub">(com conta cancelada: só ações de alerta)</span></span>' + bAl + '<button type="button" class="btn ghost sm" data-l="lim">Limpar seleção</button>'; return; }
  el.innerHTML = "<span><b>" + num(L.length) + "</b> " + (L.length === 1 ? "conta selecionada" : "contas selecionadas") + "</span>" +
    (comSug.length ? '<button type="button" class="btn adv sm" data-l="sug">Aceitar sugestões (' + num(comSug.length) + ")</button>" : "") + bAl +
    '<button type="button" class="btn ghost sm" data-l="ctr">Vincular a um contrato…</button><button type="button" class="btn ghost sm" data-l="ise">Sem cobrança…</button><button type="button" class="btn ghost sm" data-l="des">Desvincular</button><button type="button" class="btn ghost sm" data-l="lim">Limpar seleção</button>';
}

// ---------- ações ----------
function acao(corpo, ok) {
  return api("POST", "/api/moni-contas/acao", corpo).then(function (r) { toast(ok(r)); return carregar(); }).catch(function (e) {
    if (e.status === 409 && e.dados && e.dados.confirmar) {
      if (!confirm(e.dados.msg)) { toast("Nada foi vinculado."); return; }
      corpo.confirmar = true; return acao(corpo, ok);
    }
    toast(e.message);
  });
}
function vincular(refs, contratoId) {
  return conferirRateio(contratoId).then(function (r) {
    if (r === "parar") { toast("Nada foi vinculado."); return; }
    return vincularDireto(refs, contratoId);
  });
}
function vincularDireto(refs, contratoId) {
  return acao({ acao: "vincular", contas: refs, contratoId: contratoId }, function (r) { return r.contas ? num(r.contas) + (r.contas === 1 ? " conta vinculada." : " contas vinculadas.") : "Já estava vinculada a este contrato."; });
}
function aceitarSugestoes(L) {
  var g = {};
  L.forEach(function (i) { var id = i.sugestoes[0].id; (g[id] = g[id] || []).push(ref(i)); });
  var ids = Object.keys(g), n = 0;
  if (!confirm("Vincular " + L.length + " conta(s) ao contrato sugerido de cada uma? (" + ids.length + " contrato(s) diferentes)")) return;
  var seq = Promise.resolve();
  ids.forEach(function (id) { seq = seq.then(function () { return api("POST", "/api/moni-contas/acao", { acao: "vincular", contas: g[id], contratoId: Number(id) }).then(function (r) { n += r.contas || 0; }).catch(function (e) { if (e.status === 409 && e.dados && e.dados.confirmar) { if (confirm(e.dados.msg)) return api("POST", "/api/moni-contas/acao", { acao: "vincular", contas: g[id], contratoId: Number(id), confirmar: true }).then(function (r) { n += r.contas || 0; }); return; } toast(e.message); }); }); });
  seq.then(function () { S.sel = {}; toast(num(n) + " conta(s) vinculadas pelas sugestões."); carregar(); });
}
function escolherContrato(refs, titulo, preferido) {
  S.alvo = { refs: refs, preferido: preferido || null, sug: [] };
  if (refs.length === 1) { var i = porChave(refs[0].empresa + ":" + refs[0].conta); if (i) S.alvo.sug = i.sugestoes; }
  $("#mc-sub").textContent = titulo;
  $("#mc-q").value = ""; $("#mc-todos").checked = false;
  $("#mctr").classList.add("on"); buscarContratos(); setTimeout(function () { $("#mc-q").focus(); }, 60);
}
function buscarContratos() {
  var q = $("#mc-q").value.trim(), el = $("#mc-lista"), A = S.alvo;
  var topo = (A.sug || []).filter(function () { return !q; });
  el.innerHTML = '<div class="sub">Buscando…</div>';
  clearTimeout(buscarContratos.t);
  buscarContratos.t = setTimeout(function () {
    api("GET", "/api/moni-contas/contratos?q=" + encodeURIComponent(q) + ($("#mc-todos").checked ? "&todos=1" : "")).then(function (d) {
      var vistos = {}, L = topo.concat(d.itens).filter(function (x) { if (vistos[x.id]) return false; vistos[x.id] = 1; return true; });
      if (!L.length) { el.innerHTML = '<div class="vazio">Nenhum contrato encontrado.</div>'; return; }
      el.innerHTML = L.map(function (x) {
        var sug = (A.sug || []).some(function (s) { return s.id === x.id; }) || A.preferido === x.id;
        return '<div class="it-c' + (sug ? " sugerido" : "") + '"><div><div class="t">' + esc(x.numero || "s/ nº") + " · " + esc(x.cliente || "") + (sug ? ' <span class="tag t-nova">sugerido</span>' : "") + '</div><div class="sub">' + esc([x.app, x.doc ? doc(x.doc) : "", brl(x.valor), x.situacaoLabel, num(x.contas) + " conta(s) já ligadas"].filter(Boolean).join(" · ")) + "</div>" + (x.descricao ? '<div class="sub">' + esc(x.descricao) + "</div>" : "") + '</div><button type="button" class="btn adv sm" data-c="' + x.id + '">Vincular</button></div>';
      }).join("");
    }).catch(function (e) { el.innerHTML = '<div class="vazio">' + esc(e.message) + "</div>"; });
  }, q ? 300 : 0);
}
function resolverAlerta(refs, titulo) {
  if (!refs.length) return;
  S.ralAlvo = refs; $("#ra-sub").textContent = titulo;
  $("#ra-mot").innerHTML = '<option value="">Escolha…</option>' + (S.d.motivosAlerta || []).map(function (m) { return "<option>" + esc(m) + "</option>"; }).join("");
  $("#ra-obs").value = ""; $("#ra-rev").value = "";
  var am = new Date(Date.now() + 86400000); $("#ra-rev").min = am.toISOString().slice(0, 10);
  $("#mral").classList.add("on"); setTimeout(function () { $("#ra-mot").focus(); }, 60);
}
function reabrirAlerta(refs) {
  if (!refs.length || !confirm(refs.length === 1 ? "Reabrir o alerta desta conta? Ele volta para a fila de alertas." : "Reabrir o alerta de " + refs.length + " contas? Eles voltam para a fila de alertas.")) return;
  acao({ acao: "reabrir-alerta", contas: refs }, function (r) { S.sel = {}; return num(r.contas) + (r.contas === 1 ? " alerta reaberto." : " alertas reabertos."); });
}
function isentar(refs, titulo) {
  S.iseAlvo = refs; $("#mi-sub").textContent = titulo;
  $("#mi-mot").value = ""; $("#mi-outro").value = ""; $("#mi-obs").value = ""; $("#mi-outro-f").hidden = true;
  $("#mise").classList.add("on"); setTimeout(function () { $("#mi-mot").focus(); }, 60);
}

// ---------- gaveta ----------
function abrir(k) {
  var i = porChave(k); if (!i) return;
  S.aberto = k; S.abertoCtr = null;
  $("#g-k").textContent = i.empresaNome + (i.propria ? "" : " · terceira");
  $("#g-t").textContent = "Conta " + i.conta + " · " + i.nome;
  var h = '<dl class="dl"><dt>Situação</dt><dd><span class="st st-' + i.status + '">' + ROT[i.status] + "</span>" + (i.excluidaEm ? ' <span class="sub">não veio mais do Moni desde ' + dataBR(i.excluidaEm) + "</span>" : "") + (i.suspensa ? ' <span class="tag t-susp">suspensa no Moni</span>' : "") + (i.cortesia ? ' <span class="tag">cortesia no Moni</span>' : "") + i.alertas.map(function (a) { return '<div class="al">⚠ ' + esc(a) + "</div>"; }).join("") + "</dd>" +
    "<dt>Nome no Moni</dt><dd>" + esc(i.nome) + (i.razao && i.razao !== i.nome ? '<div class="sub">' + esc(i.razao) + "</div>" : "") + "</dd>" +
    "<dt>CPF/CNPJ</dt><dd>" + (i.doc ? esc(doc(i.doc)) : '<span class="sub">não preenchido no Moni</span>') + "</dd>" +
    "<dt>Endereço</dt><dd>" + esc(i.endereco || "—") + "</dd>" +
    "<dt>Cadastro no Moni</dt><dd>" + dataBR(i.cadastro) + (i.nova ? ' <span class="tag t-nova">nova</span>' : "") + '<div class="sub">Código interno ' + i.codigo + "</div></dd></dl>";
  h += '<div class="sec">Dono (cliente)</div><div class="full">' + (i.dono ? "<b>" + esc(i.dono.nome) + "</b>" + (i.dono.doc ? " · " + esc(doc(i.dono.doc)) : "") + '<div class="sub">' + (i.dono.auto ? "Achado no cadastro pelo CPF/CNPJ da conta." : "Definido manualmente.") + "</div>" : '<span class="sub">Nenhum cliente ligado a esta conta.</span>') +
    '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><label for="g-cq" style="position:absolute;width:1px;height:1px;overflow:hidden">Buscar cliente</label><input id="g-cq" class="field" placeholder="Buscar cliente pelo nome ou CPF/CNPJ para trocar o dono" style="flex:1 1 240px">' + (i.dono && !i.dono.auto ? '<button type="button" class="btn ghost sm" id="g-cx">Tirar dono</button>' : "") + '</div><div class="lista-c" id="g-cl" style="margin-top:6px"></div></div>';
  h += '<div class="sec">Contrato Omie</div><div class="full">' + (i.contrato ? celContrato(i) + '<div class="sub" style="margin-top:4px">Desde ' + dataBR(i.desde) + "</div>" : i.isencao ? "<b>Sem cobrança</b> · " + esc(i.isencao) + '<div class="sub">Desde ' + dataBR(i.desde) + "</div>" : '<span class="sub">Nenhum contrato.</span>') +
    (i.cancelada ? "" : '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button type="button" class="btn adv sm" id="g-ctr">' + (i.contrato ? "Trocar contrato" : "Escolher contrato") + '</button><button type="button" class="btn ghost sm" id="g-ise">Sem cobrança…</button>' + (i.contrato || i.isencao ? '<button type="button" class="btn danger sm" id="g-des">Desvincular</button>' : "") + "</div>") + "</div>";
  if (!i.contrato && !i.isencao && i.sugestoes.length) h += '<div class="sec">Sugestões</div><div class="full lista-c">' + i.sugestoes.map(function (x) { return '<div class="it-c sugerido"><div><div class="t">' + esc(x.numero || "s/ nº") + " · " + esc(x.cliente || "") + '</div><div class="sub">' + esc([x.app, x.doc ? doc(x.doc) : "", brl(x.valor), num(x.contas) + " conta(s)"].join(" · ")) + '</div></div><button type="button" class="btn adv sm" data-gv="' + x.id + '">Vincular</button></div>'; }).join("") + "</div>";
  if (i.alertas.length || i.resolucao) {
    h += '<div class="sec">Alerta</div><div class="full">';
    if (i.alertas.length) h += i.alertas.map(function (a) { return '<div class="al">⚠ ' + esc(a) + "</div>"; }).join("") + (i.alertaVoltou ? '<div class="sub">↺ Voltou: ' + esc(i.alertaVoltou) + (i.resolucao ? " · antes: " + esc(i.resolucao.motivo) : "") + "</div>" : "") + '<div style="margin-top:8px"><button type="button" class="btn adv sm" id="g-ral">Resolver alerta…</button></div>';
    else if (alertaResolvido(i)) h += '<div class="al-ok">✓ Resolvido: ' + esc(i.resolucao.motivo) + "</div>" + (i.resolucao.obs ? '<div style="margin-top:4px;white-space:pre-wrap">' + esc(i.resolucao.obs) + "</div>" : "") + '<div class="sub">' + esc(i.resolucao.por) + " em " + quando(i.resolucao.em) + " · alerta: " + esc(i.alertasResolvidos.join(" · ")) + (i.resolucao.revisarEm ? " · volta em " + dataBR(i.resolucao.revisarEm) : "") + '</div><div style="margin-top:8px"><button type="button" class="btn ghost sm" id="g-reab">Reabrir alerta</button></div>';
    h += '<div class="hist" id="g-alh" style="margin-top:8px"></div></div>';
  }
  if (i.contrato) h += '<div class="sec">Rateio do contrato entre serviços</div><div class="full" id="gc-rat"><div class="sub">Carregando…</div></div>';
  h += '<div class="sec">Histórico</div><div class="hist" id="g-hist"><div class="sub">Carregando…</div></div>';
  $("#g-corpo").innerHTML = h;
  S.ratId = i.contrato ? i.contrato.id : null;
  if (i.contrato) carregarRateioGaveta(i.contrato.id);
  $("#fundo").classList.add("on"); $("#gav").classList.add("on");
  var r = ref(i), tit = "Conta " + i.conta + " · " + i.nome;
  if ($("#g-ctr")) $("#g-ctr").onclick = function () { escolherContrato([r], tit); };
  if ($("#g-ise")) $("#g-ise").onclick = function () { isentar([r], tit); };
  if ($("#g-ral")) $("#g-ral").onclick = function () { resolverAlerta([r], tit); };
  if ($("#g-reab")) $("#g-reab").onclick = function () { reabrirAlerta([r]); };
  if ($("#g-alh")) api("GET", "/api/moni-contas/alertas-historico?empresa=" + i.empresa + "&conta=" + i.codigo).then(function (d) {
    var ant = d.itens.filter(function (x) { return !x.ativo; });
    $("#g-alh").innerHTML = ant.length ? '<div class="sub" style="margin-bottom:4px">Resoluções anteriores</div>' + ant.map(function (x) { return "<div><b>" + esc(x.motivo) + '</b><div class="sub">' + esc(x.por) + " em " + quando(x.em) + (x.reabertoPor ? " · reaberto por " + esc(x.reabertoPor) + " em " + quando(x.reabertoEm) : " · substituída") + (x.obs ? " · " + esc(x.obs) : "") + "</div></div>"; }).join("") : "";
  }).catch(function () { /* histórico é complemento */ });
  if ($("#g-des")) $("#g-des").onclick = function () { if (confirm("Desvincular a conta " + i.conta + "? Ela volta a ficar pendente.")) acao({ acao: "desvincular", contas: [r] }, function () { return "Conta desvinculada."; }); };
  if ($("#g-cx")) $("#g-cx").onclick = function () { acao({ acao: "dono", contas: [r], parceiroId: null }, function () { return "Dono retirado."; }); };
  $("#g-corpo").onclick = function (e) {
    var b = e.target.closest("[data-gv]"); if (b) { vincular([r], Number(b.dataset.gv)); return; }
    var c = e.target.closest("[data-dono]"); if (c) acao({ acao: "dono", contas: [r], parceiroId: Number(c.dataset.dono) }, function () { return "Dono atualizado."; });
    var vc = e.target.closest("[data-vinc]"); if (vc) vincular([r], Number(vc.dataset.vinc));
  };
  $("#g-cq").oninput = function () {
    var q = this.value.trim(), el = $("#g-cl"); clearTimeout(abrir.t);
    if (q.length < 2) { el.innerHTML = ""; return; }
    abrir.t = setTimeout(function () {
      api("GET", "/api/moni-contas/clientes?q=" + encodeURIComponent(q)).then(function (d) {
        el.innerHTML = d.itens.length ? d.itens.map(function (p) { return '<div class="it-c"><div><div class="t">' + esc(p.nome) + '</div><div class="sub">' + esc([p.razao !== p.nome ? p.razao : "", p.doc ? doc(p.doc) : "", p.cidade].filter(Boolean).join(" · ")) + '</div></div><button type="button" class="btn ghost sm" data-dono="' + p.id + '">Usar como dono</button></div>'; }).join("") : '<div class="sub">Nenhum cliente encontrado.</div>';
      }).catch(function (e) { el.innerHTML = '<div class="sub">' + esc(e.message) + "</div>"; });
    }, 300);
  };
  api("GET", "/api/moni-contas/historico?empresa=" + i.empresa + "&conta=" + i.codigo).then(function (d) {
    $("#g-hist").innerHTML = d.itens.length ? d.itens.map(function (x) { return "<div><b>" + (x.contrato ? esc(x.contrato) : "Sem cobrança · " + esc(x.isencao || "")) + "</b>" + (x.pagadorDiferente ? ' <span class="tag">pagador diferente</span>' : "") + '<div class="sub">' + dataBR(x.inicio) + " até " + (x.fim ? dataBR(x.fim) : "hoje") + " · por " + esc(x.por) + (x.encerradoPor ? ", encerrado por " + esc(x.encerradoPor) : "") + (x.obs ? " · " + esc(x.obs) : "") + "</div></div>"; }).join("") : '<div class="sub">Ainda não teve contrato nem isenção.</div>';
  }).catch(function () { $("#g-hist").innerHTML = ""; });
}
function fechar() { S.aberto = null; S.abertoCtr = null; $("#fundo").classList.remove("on"); $("#gav").classList.remove("on"); }

// ---------- abas "Contratos Moni" (com conta ligada) e "Demais contratos" (sem conta) ----------
var SITC = { "10": "Ativo", "00": "Em elaboração", "90": "Suspenso", "99": "Cancelado", EX: "Excluído na Omie" };
function stCtr(x) { return '<span class="st ' + (x.situacao === "10" ? "st-vinculada" : x.situacao === "99" || x.situacao === "EX" ? "st-cancelada" : "st-sugerida") + '">' + esc(x.situacaoLabel || SITC[x.situacao] || x.situacao) + "</span>"; }
function contasDoContrato(id) { return S.d.itens.filter(function (i) { return i.contrato && i.contrato.id === id; }); }
function contratos() {
  if (!S.d || S.aba === "contas") { if ($("#c-acerto")) $("#c-acerto").hidden = true; return; }
  carregarAcerto(false);
  var moni = S.aba === "moni", todos = S.aba === "todos";
  var base = S.d.contratos.filter(function (x) { return todos || (moni ? x.contas > 0 : x.contas === 0); });
  // Todos os contratos: filtros em seletores numa linha só (tipo · situação · empresa) no lugar dos botões.
  $("#f-todos").hidden = !todos; $("#chips-sit").hidden = todos; $("#chips2").hidden = todos;
  if (todos) {
    var serv = S.servCtr || {};
    var temServ = function (x, s) { return !!serv[x.id] && serv[x.id][s] != null; };
    var temPostos = function (x) { return !!(S.postosCtr || {})[x.id] || temServ(x, "postos"); };
    var TIPOS = [["", "Todos os contratos", function () { return true; }], ["com", "Com conta do Moni", function (x) { return x.contas > 0; }], ["sem", "Sem conta do Moni", function (x) { return x.contas === 0; }],
      ["preventiva", "Com preventiva", function (x) { return temServ(x, "preventiva"); }], ["comodato", "Com locação / comodato", function (x) { return temServ(x, "comodato"); }],
      ["postos", "Com postos de serviço", temPostos]];
    $("#f-vinc").innerHTML = TIPOS.map(function (t) { return '<option value="' + t[0] + '"' + (S.vinc === t[0] ? " selected" : "") + ">" + t[1] + " (" + num(base.filter(t[2]).length) + ")</option>"; }).join("");
    var fT = TIPOS.filter(function (t) { return t[0] === S.vinc; })[0] || TIPOS[0];
    base = base.filter(fT[2]);
  }
  // situação: em "Demais" começa só nos ativos (os cancelados sem conta não interessam no dia a dia)
  var sits = {}; base.forEach(function (x) { sits[x.situacao] = (sits[x.situacao] || 0) + 1; });
  if (!moni && S.sit2 == null) S.sit2 = "10";
  var sit = moni ? S.sitM || "" : S.sit2 || "";
  if (todos) $("#f-sit").innerHTML = '<option value="">Todas as situações (' + num(base.length) + ")</option>" + ["10", "90", "00", "99", "EX"].filter(function (k) { return sits[k]; }).map(function (k) { return '<option value="' + k + '"' + (sit === k ? " selected" : "") + ">" + SITC[k] + " (" + num(sits[k]) + ")</option>"; }).join("");
  $("#chips-sit").innerHTML = '<button type="button" class="chip' + (!sit ? " on" : "") + '" data-sit="">Todas as situações <em>' + num(base.length) + "</em></button>" +
    ["10", "90", "00", "99", "EX"].filter(function (k) { return sits[k]; }).map(function (k) { return '<button type="button" class="chip' + (sit === k ? " on" : "") + '" data-sit="' + k + '">' + SITC[k] + " <em>" + num(sits[k]) + "</em></button>"; }).join("");
  var L1 = base.filter(function (x) { return !sit || x.situacao === sit; }), apps = {};
  L1.forEach(function (x) { apps[x.app] = (apps[x.app] || 0) + 1; });
  if (S.app2 && !apps[S.app2]) S.app2 = "";
  if (todos) $("#f-app").innerHTML = '<option value="">Todas as empresas (' + num(L1.length) + ")</option>" + Object.keys(apps).sort().map(function (a) { return '<option value="' + esc(a) + '"' + (S.app2 === a ? " selected" : "") + ">" + esc(a) + " (" + num(apps[a]) + ")</option>"; }).join("");
  $("#chips2").innerHTML = '<button type="button" class="chip' + (!S.app2 ? " on" : "") + '" data-app="">Todas as empresas Omie <em>' + num(L1.length) + "</em></button>" + Object.keys(apps).sort().map(function (a) { return '<button type="button" class="chip' + (S.app2 === a ? " on" : "") + '" data-app="' + esc(a) + '">' + esc(a) + " <em>" + num(apps[a]) + "</em></button>"; }).join("");
  var q = norm(S.q2), qd = S.q2.replace(/\D/g, "");
  var F = L1.filter(function (x) { return (!S.app2 || x.app === S.app2) && (!q || norm([x.numero, x.cliente, x.descricao, x.observacao, x.dadosAdic].join(" ")).indexOf(q) >= 0 || (qd.length >= 3 && String(x.doc || "").indexOf(qd) >= 0)); })
    .sort(function (a, b) { return S.ord2 ? ordCtr(a, b) : moni ? (b.contas - a.contas) || String(a.cliente || "").localeCompare(String(b.cliente || ""), "pt-BR") : String(a.cliente || "").localeCompare(String(b.cliente || ""), "pt-BR"); });
  $("#c-info").innerHTML = todos
    ? "<b>Todos os contratos da Omie</b>, com ou sem conta do Moni ligada. Clique no contrato para ver valor, observação, rateio entre serviços e as contas ligadas."
    : moni
    ? "Contratos da Omie que têm <b>conta do Moni ligada</b>. Clique no contrato para ver todas as contas dele. Em vermelho: contrato que não está ativo na Omie, mas tem conta ligada."
    : "Contratos da Omie <b>sem nenhuma conta do Moni</b>. Pode ser cobrança de quem não está sendo monitorado, ou contrato de outro serviço (portaria, rastreamento…). Clique para ligar contas a ele.";
  $("#th2").innerHTML = "<tr>" + thOrd("app", "Empresa Omie") + thOrd("numero", "Contrato") + thOrd("cliente", "Cliente") + thOrd("doc", "CPF/CNPJ") + thOrd("situacao", "Situação") + thOrd("valor", "Valor mensal", 1) + (todos ? thOrd("contas", "Contas Moni", 1) + thOrd("descricao", "Descrição") : moni ? thOrd("contas", "Contas", 1) : thOrd("descricao", "Descrição")) + "</tr>";
  $("#tb2").innerHTML = F.length ? F.slice(0, S.lim2).map(function (x) {
    var canc = moni ? contasDoContrato(x.id).filter(function (i) { return i.cancelada; }).length : 0;
    var alerta = moni && x.situacao !== "10";
    return '<tr class="lin' + (alerta ? " alerta" : "") + '" data-c="' + x.id + '" tabindex="0"><td>' + esc(x.app) + "</td><td><b>" + esc(x.numero || "s/ nº") + "</b></td><td>" + esc(x.cliente || "—") + "</td><td>" + esc(x.doc ? doc(x.doc) : "—") + "</td><td>" + stCtr(x) + '</td><td class="num">' + brl(x.valor) + "</td>" +
      (todos ? '<td class="num">' + (x.contas ? "<b>" + num(x.contas) + "</b>" : '<span class="sub">—</span>') + '</td><td class="sub">' + esc(x.descricao || "") + "</td>" : moni ? '<td class="num"><b>' + num(x.contas) + "</b>" + (canc ? '<div class="al">' + canc + " cancelada(s) no Moni</div>" : "") + "</td>" : '<td class="sub">' + esc(x.descricao || "") + "</td>") + "</tr>";
  }).join("") + (F.length > S.lim2 ? '<tr><td colspan="8"><div class="mais"><button type="button" class="btn ghost sm" id="b-mais2">Mostrar mais ' + num(Math.min(200, F.length - S.lim2)) + " de " + num(F.length - S.lim2) + "</button></div></td></tr>" : "")
    : '<tr><td colspan="8" class="vazio">Nenhum contrato neste filtro.</td></tr>';
  if (todos) cardsTodos(F);
  $("#contagem2").textContent = num(F.length) + (F.length === 1 ? " contrato" : " contratos") + (moni || todos ? " · " + num(F.reduce(function (s, x) { return s + x.contas; }, 0)) + " contas ligadas" : "");
}
// Ordenação da tabela de contratos: clique no cabeçalho. Valor e contas começam do maior; texto e número começam do menor (A→Z, 1→9).
var ORD_NUM = { valor: 1, contas: 1 };
function thOrd(k, rot, dir) {
  var o = S.ord2 && S.ord2.k === k ? S.ord2 : null;
  return '<th class="ord' + (o ? " on" : "") + '" data-ord="' + k + '"' + (dir ? ' style="text-align:right"' : "") + ' tabindex="0" title="Ordenar por ' + esc(rot.toLowerCase()) + '"' + (o ? ' aria-sort="' + (o.asc ? "ascending" : "descending") + '"' : "") + ">" + esc(rot) + '<span class="seta">' + (o ? (o.asc ? " ▲" : " ▼") : " ↕") + "</span></th>";
}
function ordCtr(a, b) {
  var k = S.ord2.k, r;
  if (ORD_NUM[k]) r = (Number(a[k]) || 0) - (Number(b[k]) || 0);
  else if (k === "situacao") r = String(SITC[a.situacao] || a.situacao || "").localeCompare(String(SITC[b.situacao] || b.situacao || ""), "pt-BR");
  else {
    var va = String(a[k] == null ? "" : a[k]).trim(), vb = String(b[k] == null ? "" : b[k]).trim();
    if (!va !== !vb) return va ? -1 : 1; // vazios sempre no fim
    r = va.localeCompare(vb, "pt-BR", { numeric: true, sensitivity: "base" });
  }
  return (S.ord2.asc ? r : -r) || String(a.cliente || "").localeCompare(String(b.cliente || ""), "pt-BR");
}
function clicaOrd(e) {
  var th = e.target.closest("th[data-ord]"); if (!th) return;
  var k = th.dataset.ord;
  S.ord2 = S.ord2 && S.ord2.k === k ? { k: k, asc: !S.ord2.asc } : { k: k, asc: !ORD_NUM[k] };
  S.lim2 = 200; contratos();
}
$("#th2").onclick = clicaOrd;
$("#th2").onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); clicaOrd(e); } };
// Cards de Todos os contratos: somam só o que está no filtro (ativos, por padrão).
function brlReal(v) { return brl(v); }
function cardsTodos(F) {
  var serv = S.servCtr || {}, soma = function (L, f) { return L.reduce(function (s, x) { return s + (f(x) || 0); }, 0); };
  var fatia = function (s) { return function (x) { return serv[x.id] ? serv[x.id][s] || 0 : 0; }; };
  var com = F.filter(function (x) { return x.contas > 0; });
  var nPrev = F.filter(function (x) { return fatia("preventiva")(x) > 0; }).length, nCom = F.filter(function (x) { return fatia("comodato")(x) > 0; }).length;
  // Postos de serviço: contrato ligado a um posto (Postos e funções) ou com parte "postos" no rateio. Vale a parte do rateio; sem rateio, o contrato inteiro.
  var pst = S.postosCtr || {}, valPst = function (x) { return serv[x.id] && serv[x.id].postos != null ? serv[x.id].postos : pst[x.id] ? x.valor || 0 : 0; };
  var LP = F.filter(function (x) { return !!pst[x.id] || (serv[x.id] && serv[x.id].postos != null); });
  // Totais em R$ só para quem tem "Vê os totais em R$" (ou é administrador); os demais veem as quantidades.
  var brl = S.d && S.d.verValores === false ? function () { return '<span class="oculto" title="Sem permissão para ver os totais em R$">R$ •••••</span>'; } : brlReal;
  var C = [
    ["Contratos no filtro", num(F.length), "", "#141414"],
    ["Valor mensal total", brl(soma(F, function (x) { return x.valor; })), "soma da mensalidade na Omie", "#FFD200"],
    ["Com conta do Moni", brl(soma(com, function (x) { return x.valor; })), num(com.length) + (com.length === 1 ? " contrato" : " contratos"), CORES.monit],
    ["Preventiva (rateio)", brl(soma(F, fatia("preventiva"))), num(nPrev) + (nPrev === 1 ? " contrato" : " contratos"), CORES.preventiva],
    ["Locação / Comodato (rateio)", brl(soma(F, fatia("comodato"))), num(nCom) + (nCom === 1 ? " contrato" : " contratos"), CORES.comodato],
    ["Postos de serviço", brl(soma(LP, valPst)), num(LP.length) + (LP.length === 1 ? " contrato" : " contratos"), CORES.postos],
  ];
  $("#c-cards").innerHTML = C.map(function (c) { return '<div class="kc" style="border-left-color:' + c[3] + '"><div class="kc-v">' + c[1] + '</div><div class="kc-t">' + c[0] + "</div>" + (c[2] ? '<div class="sub">' + c[2] + "</div>" : "") + "</div>"; }).join("");
}
function obsHtml(obs, adic, carregando) {
  var h = "";
  if (obs) h += '<div class="obs-c">' + esc(obs) + "</div>";
  if (adic) h += '<div class="flabel" style="margin-top:10px">Dados adicionais da NF</div><div class="obs-c">' + esc(adic) + "</div>";
  if (!h) h = '<div class="sub">' + (carregando || "Sem observação no contrato.") + "</div>";
  else if (carregando) h += '<div class="sub" style="margin-top:6px">Atualizando com a Omie…</div>';
  return h;
}
function abrirContrato(id) {
  var x = S.d.contratos.filter(function (c) { return c.id === id; })[0]; if (!x) return;
  S.aberto = null; S.abertoCtr = id; S.ratId = id;
  var L = contasDoContrato(id).sort(function (a, b) { return (a.empresa - b.empresa) || String(a.conta).localeCompare(String(b.conta), "pt-BR", { numeric: true }); });
  $("#g-k").textContent = x.app + " · contrato Omie";
  $("#g-t").textContent = (x.numero || "s/ nº") + " · " + (x.cliente || "");
  var h = '<dl class="dl"><dt>Situação</dt><dd>' + stCtr(x) + (x.situacao !== "10" && L.length ? '<div class="al">⚠ Contrato não está ativo na Omie, mas tem conta ligada</div>' : "") + "</dd>" +
    "<dt>Cliente</dt><dd>" + esc(x.cliente || "—") + "</dd><dt>CPF/CNPJ</dt><dd>" + esc(x.doc ? doc(x.doc) : "—") + "</dd>" +
    "<dt>Valor mensal</dt><dd>" + brl(x.valor) + "</dd><dt>Vigência</dt><dd>" + dataBR(x.inicio) + (x.fim ? " até " + dataBR(x.fim) : "") + "</dd>" +
    (x.descricao ? "<dt>Descrição</dt><dd>" + esc(x.descricao) + "</dd>" : "") + "</dl>";
  var PS = (S.postosCtr || {})[id] || [];
  if (PS.length) h += '<div class="sec">Postos de serviço ligados (' + PS.length + ')</div><div class="full lista-c">' + PS.map(function (p) { return '<div class="it-c"><div style="min-width:0"><div class="t">' + esc((p.codigo ? p.codigo + " · " : "") + p.nome) + (p.ativo ? "" : ' <span class="st st-cancelada">desativado</span>') + '</div><div class="sub">' + esc(p.cliente || "") + "</div></div></div>"; }).join("") + '<div class="sub" style="margin-top:4px">O vínculo é feito em Postos de Serviço › Postos e funções (Editar o posto).</div></div>';
  h += '<div class="sec">Rateio do contrato entre serviços</div><div class="full" id="gc-rat"><div class="sub">Carregando…</div></div>';
  h += '<div class="sec">Observação do contrato (Omie)</div><div class="full" id="gc-obs">' + obsHtml(x.observacao, x.dadosAdic, "Lendo a observação na Omie…") + "</div>";
  h += '<div class="sec">Contas ligadas (' + L.length + ")</div>";
  h += L.length ? '<div class="full lista-c">' + L.map(function (i) {
    return '<div class="it-c"><div style="min-width:0"><div class="t">' + esc(i.conta) + " · " + esc(i.nome) + (i.cancelada ? ' <span class="st st-cancelada">' + (i.excluida ? "excluída no Moni" : "cancelada") + "</span>" : "") + (i.suspensa ? ' <span class="tag t-susp">suspensa</span>' : "") + (i.pagadorDiferente ? ' <span class="tag">pagador diferente</span>' : "") + '</div><div class="sub">' + esc([i.empresaNome, i.endereco].filter(Boolean).join(" · ")) + (i.desde ? " · desde " + dataBR(i.desde) : "") + '</div></div><span style="display:flex;gap:6px;flex:none"><button type="button" class="btn ghost sm" data-ver="' + chave(i) + '">Abrir conta</button><button type="button" class="btn danger sm" data-des="' + chave(i) + '">Desvincular</button></span></div>';
  }).join("") + "</div>" : '<div class="full info">Nenhuma conta do Moni ligada a este contrato.</div>';
  h += '<div class="sec">Ligar outra conta a este contrato</div><div class="full"><label for="gc-q" style="position:absolute;width:1px;height:1px;overflow:hidden">Buscar conta no Moni</label><input id="gc-q" class="field" type="search" placeholder="Buscar conta no Moni pelo código, nome ou endereço"><div class="lista-c" id="gc-l" style="margin-top:6px"></div></div>';
  $("#g-corpo").innerHTML = h;
  $("#fundo").classList.add("on"); $("#gav").classList.add("on");
  carregarRateioGaveta(id);
  $("#g-corpo").onclick = function (e) {
    var v = e.target.closest("[data-ver]"); if (v) { if (MODO_TODOS) location.href = "/monitoramento/contas?conta=" + encodeURIComponent(v.dataset.ver); else abrir(v.dataset.ver); return; }
    var d = e.target.closest("[data-des]");
    if (d) { var i = porChave(d.dataset.des); if (i && confirm("Desvincular a conta " + i.conta + " · " + i.nome + " deste contrato? Ela volta a ficar pendente.")) acao({ acao: "desvincular", contas: [ref(i)] }, function () { return "Conta desvinculada."; }); return; }
    var b = e.target.closest("[data-lig]");
    if (b) { var p = b.dataset.lig.split(":"); vincular([{ empresa: Number(p[0]), conta: Number(p[1]) }], id); }
  };
  // observação atualizada na hora (a Omie só manda na consulta do contrato)
  var meu = abrirContrato.pedido = (abrirContrato.pedido || 0) + 1;
  api("GET", "/api/moni-contas/contrato-obs?id=" + id).then(function (o) {
    x.observacao = o.observacao; x.dadosAdic = o.dadosAdic;
    var el = $("#gc-obs"); if (el && meu === abrirContrato.pedido && S.abertoCtr === id) el.innerHTML = obsHtml(o.observacao, o.dadosAdic, "");
  }).catch(function (e) {
    var el = $("#gc-obs"); if (el && meu === abrirContrato.pedido && S.abertoCtr === id) el.innerHTML = obsHtml(x.observacao, x.dadosAdic, "") + '<div class="sub" style="margin-top:6px">Não consegui ler a Omie agora (' + esc(e.message) + "). Mostrando a última observação guardada.</div>";
  });
  $("#gc-q").oninput = function () {
    var q = this.value.trim(), el = $("#gc-l"); clearTimeout(abrirContrato.t);
    if (q.length < 2) { el.innerHTML = ""; return; }
    abrirContrato.t = setTimeout(function () {
      api("GET", "/api/moni-ficha/buscar?q=" + encodeURIComponent(q)).then(function (d) {
        el.innerHTML = d.itens.length ? d.itens.map(function (c) {
          var k = c.empresa + ":" + c.codigo, i = porChave(k), ja = i && i.contrato;
          return '<div class="it-c"><div style="min-width:0"><div class="t">' + esc(c.conta) + " · " + esc(c.nome) + '</div><div class="sub">' + esc([c.empresaNome, c.enderecoCompleto].filter(Boolean).join(" · ")) + (ja ? " · hoje no contrato " + esc((i.contrato.numero || "s/ nº") + " · " + (i.contrato.cliente || "")) : "") + '</div></div>' +
            (ja && i.contrato.id === id ? '<span class="sub">já ligada</span>' : '<button type="button" class="btn adv sm" data-lig="' + k + '">' + (ja ? "Trocar para este" : "Ligar") + "</button>") + "</div>";
        }).join("") : '<div class="sub">Nenhuma conta encontrada.</div>';
      }).catch(function (er) { el.innerHTML = '<div class="sub">' + esc(er.message) + "</div>"; });
    }, 300);
  };
}

// ---------- rateio do contrato entre serviços (preventiva, portaria, comodato…) ----------
/* Contrato pendente: conectado acima (ou abaixo) do orçado no fechamento da OS */
function osAcima(o) {
  if (!o || o.valorOrcado == null || o.valor == null) return "";
  var d = o.valor - o.valorOrcado, tt = o.ajuste ? (o.ajuste.motivo || "") + (o.ajuste.aprovadoPor ? " · aprovado por " + o.ajuste.aprovadoPor : "") : "";
  return ' <span class="osp-ac" title="' + esc(tt) + '">' + (d > 0 ? "+" + brl(d) + " acima do orçado" : "−" + brl(-d) + " abaixo do orçado") + " (orçado " + brl(o.valorOrcado) + ")</span>";
}
var CORES = { preventiva: "#2F6FDB", portaria: "#141414", hibrida: "#6B6B6B", monit: "#1E8E5A", rastreio: "#8A5CD1", acesso: "#C27C0E", postos: "#0E7C86", comodato: "#D14E2B", outros: "#A3A39B" };
// Serviços que vêm das contas do Moni: se o contrato já tem um deles, ligar mais contas não pergunta de novo.
var SERV_MONI = { portaria: 1, hibrida: 1, monit: 1, rastreio: 1, acesso: 1, postos: 1 };
function r2(n) { return Math.round(n * 100) / 100; }
function numBr(t) { var v = String(t == null ? "" : t).trim(); if (!v) return NaN; return Number(v.indexOf(",") >= 0 ? v.replace(/\./g, "").replace(",", ".") : v); }
function pctTxt(n) { return n == null ? "—" : String(r2(n)).replace(".", ",") + "%"; }
/** Mesmo cálculo do servidor (contrato-rateio.ts): R$ de cada parte, o que sobra e se estourou. */
function calcRat(total, linhas) {
  var L = linhas.map(function (l) {
    var v = l.modo === "restante" ? null : numBr(l.valor);
    var reais = l.modo === "valor" ? (isNaN(v) ? null : v) : l.modo === "pct" ? (total == null || isNaN(v) ? null : r2(total * v / 100)) : null;
    return { servico: l.servico, modo: l.modo, valor: l.valor, reais: reais };
  });
  var fixo = r2(L.reduce(function (s, l) { return s + (l.reais || 0); }, 0));
  var temRest = L.some(function (l) { return l.modo === "restante"; });
  var sobra = total == null ? null : r2(total - fixo);
  L.forEach(function (l) { if (l.modo === "restante") l.reais = sobra == null ? null : Math.max(0, sobra); l.pct = total && l.reais != null ? r2(l.reais / total * 100) : null; });
  return { linhas: L, fixo: fixo, sobra: sobra, estourado: total != null && fixo > total + 0.005, naoRateado: total == null || temRest ? 0 : Math.max(0, sobra || 0), temRest: temRest };
}
function nomeServ(id) { var s = (S.servicos || []).filter(function (x) { return x.id === id; })[0]; return s ? s.nome : id; }
function barraRat(total, linhas, naoRateado) {
  if (!total) return "";
  return '<div class="rat-barra" aria-hidden="true">' + linhas.map(function (l) { return l.reais ? '<span style="width:' + Math.min(100, l.reais / total * 100) + "%;background:" + (CORES[l.servico] || "#999") + '"></span>' : ""; }).join("") + "</div>";
}
function resumoRatHtml(d) {
  if (!d.linhas.length) return '<div class="sub">Este contrato ainda não foi dividido entre serviços.' + (d.origens && d.origens.contasMoni ? " Tem " + num(d.origens.contasMoni) + " conta(s) do Moni ligadas." : "") + "</div>";
  var h = barraRat(d.total, d.linhas, d.naoRateado) + '<div class="rat-leg">' + d.linhas.map(function (l) {
    return "<div><i style=\"background:" + (CORES[l.servico] || "#999") + '"></i>' + esc(l.nome) + ": <b>" + brl(l.reais) + "</b> (" + pctTxt(l.pct) + ")" + (l.modo === "restante" ? ' <span class="sub">· restante</span>' : l.modo === "pct" ? ' <span class="sub">· ' + pctTxt(l.valor) + " fixo</span>" : "") + "</div>";
  }).join("");
  if (d.naoRateado > 0.005) h += '<div class="al" style="color:#7A5A00">Sem serviço definido: ' + brl(d.naoRateado) + " (" + pctTxt(d.total ? d.naoRateado / d.total * 100 : null) + ")</div>";
  if (d.estourado) h += '<div class="al">⚠ As partes somam ' + brl(d.fixo) + ", mais que o contrato (" + brl(d.total) + ")</div>";
  return h + "</div>";
}
function carregarRateioGaveta(id) {
  var el = $("#gc-rat"); if (!el) return;
  api("GET", "/api/contrato-rateio?id=" + id).then(function (d) {
    S.servicos = d.servicos;
    var el2 = $("#gc-rat"); if (!el2 || S.ratId !== id) return;
    var p = d.origens && d.origens.preventivas.length ? '<div class="sub" style="margin-top:6px">Preventiva cadastrada: ' + d.origens.preventivas.map(function (x) { return esc(x.cliente) + (x.ativo ? "" : " (encerrada)"); }).join(", ") + "</div>" : "";
    el2.innerHTML = resumoRatHtml(d) + p + (d.editar ? '<div style="margin-top:8px"><button type="button" class="btn adv sm" id="gc-rat-ed">' + (d.linhas.length ? "Editar rateio" : "Dividir entre serviços") + "</button></div>" : "");
    var b = $("#gc-rat-ed"); if (b) b.onclick = function () { abrirRateio(id, { dados: d, depois: function () { carregarRateioGaveta(id); carregarAcerto(true); } }); };
  }).catch(function (e) { var el3 = $("#gc-rat"); if (el3) el3.innerHTML = '<div class="sub">' + esc(e.message) + "</div>"; });
}
/** Abre o editor de rateio. o: { dados, msg, linhas (pré-preenchidas), depois, pular, cancelar }. */
function abrirRateio(id, o) {
  o = o || {};
  var pronto = o.dados ? Promise.resolve(o.dados) : api("GET", "/api/contrato-rateio?id=" + id);
  return pronto.then(function (d) {
    S.servicos = d.servicos;
    S.rat = { id: id, d: d, o: o, linhas: o.linhas || d.linhas.map(function (l) { return { servico: l.servico, modo: l.modo, valor: l.valor == null ? "" : String(l.valor).replace(".", ",") }; }) };
    var c = d.contrato;
    $("#mr-t").textContent = (c.numero || "s/ nº") + " · " + (c.cliente || "");
    $("#mr-sub").innerHTML = esc(c.empresa) + " · valor do contrato <b>" + brl(c.valor) + "/mês</b> · " + esc(c.situacaoLabel || "");
    $("#mr-msg").hidden = !o.msg; $("#mr-msg").innerHTML = o.msg || "";
    $("#mr-pular").hidden = !o.pular;
    $("#mr-ok").textContent = o.pular ? "Salvar rateio e vincular" : "Salvar rateio";
    $("#mr-ok").disabled = !d.editar;
    if (!S.rat.linhas.length) S.rat.linhas.push({ servico: "", modo: "restante", valor: "" });
    desenharRat();
    $("#mrat").classList.add("on");
  }).catch(function (e) { toast(e.message); if (o.cancelar) o.cancelar(); });
}
function desenharRat() {
  var R = S.rat, total = R.d.contrato.valor, c = calcRat(total, R.linhas.filter(function (l) { return l.servico; }));
  var usados = {}; R.linhas.forEach(function (l) { if (l.servico) usados[l.servico] = 1; });
  var k = 0;
  $("#mr-tb").innerHTML = R.linhas.map(function (l, i) {
    var calc = l.servico ? c.linhas[k++] : null;
    var opts = '<option value="">Escolha o serviço…</option>' + S.servicos.map(function (s) { return '<option value="' + s.id + '"' + (s.id === l.servico ? " selected" : "") + (usados[s.id] && s.id !== l.servico ? " disabled" : "") + ">" + esc(s.nome) + "</option>"; }).join("");
    var outroRest = R.linhas.some(function (x, j) { return j !== i && x.modo === "restante"; });
    var modos = [["restante", "Restante"], ["valor", "R$ fixo"], ["pct", "% do contrato"]].map(function (m) { return '<option value="' + m[0] + '"' + (m[0] === l.modo ? " selected" : "") + (m[0] === "restante" && outroRest ? " disabled" : "") + ">" + m[1] + "</option>"; }).join("");
    return '<tr><td><label style="position:absolute;width:1px;height:1px;overflow:hidden" for="mr-s' + i + '">Serviço</label><select class="field" id="mr-s' + i + '" data-i="' + i + '" data-f="servico">' + opts + "</select></td>" +
      '<td><label style="position:absolute;width:1px;height:1px;overflow:hidden" for="mr-m' + i + '">Forma</label><select class="field" id="mr-m' + i + '" data-i="' + i + '" data-f="modo">' + modos + "</select></td>" +
      '<td class="num">' + (l.modo === "restante" ? '<span class="sub">o que sobra</span>' : '<label style="position:absolute;width:1px;height:1px;overflow:hidden" for="mr-v' + i + '">' + (l.modo === "pct" ? "Porcentagem" : "Valor em reais") + '</label><input class="field" id="mr-v' + i + '" inputmode="decimal" data-i="' + i + '" data-f="valor" value="' + esc(l.valor) + '" placeholder="' + (l.modo === "pct" ? "0 %" : "0,00") + '">') + "</td>" +
      '<td class="num">' + (calc ? brl(calc.reais) : "—") + '</td><td class="num">' + (calc ? pctTxt(calc.pct) : "—") + "</td>" +
      '<td><button type="button" class="btn ghost sm" data-rm="' + i + '" aria-label="Remover esta parte">×</button></td></tr>';
  }).join("");
  var h = "<span>Contrato: <b>" + brl(total) + "</b></span><span>Partes fixas: <b>" + brl(c.fixo) + "</b></span>";
  if (c.estourado) h += '<span class="ruim">⚠ Passa do contrato em <b>' + brl(r2(c.fixo - total)) + "</b></span>";
  else if (c.temRest) h += "<span>Restante: <b>" + brl(c.sobra) + "</b></span>";
  else if (total != null) h += "<span" + (c.naoRateado > 0.005 ? ' class="ruim"' : "") + ">Sem serviço definido: <b>" + brl(c.naoRateado) + "</b></span>";
  $("#mr-res").innerHTML = h;
}
function fecharRat(cancelou) {
  $("#mrat").classList.remove("on");
  var o = S.rat && S.rat.o; S.rat = null;
  if (cancelou && o && o.cancelar) o.cancelar();
}
function salvarRat() {
  var R = S.rat; if (!R) return;
  var L = R.linhas.filter(function (l) { return l.servico; });
  if (R.linhas.some(function (l) { return !l.servico && (l.modo !== "restante" || String(l.valor).trim()); })) { toast("Escolha o serviço de cada parte (ou remova a linha)."); return; }
  var c = calcRat(R.d.contrato.valor, L);
  if (c.estourado) { toast("A soma das partes passa do valor do contrato."); return; }
  var partes = L.map(function (l) { return { servico: l.servico, modo: l.modo, valor: l.modo === "restante" ? null : String(l.valor).trim() === "" ? null : numBr(l.valor) }; });
  $("#mr-ok").disabled = true;
  api("POST", "/api/contrato-rateio", { id: R.id, partes: partes, origem: R.o.pular ? "vínculo Moni" : "contratos" }).then(function () {
    var o = R.o; S.rat = null; $("#mrat").classList.remove("on");
    toast("Rateio salvo.");
    if (o.depois) o.depois();
  }).catch(function (e) { toast(e.message); }).then(function () { $("#mr-ok").disabled = false; });
}
$("#mr-tb").oninput = function (e) { var t = e.target; if (t.dataset.f !== "valor") return; S.rat.linhas[Number(t.dataset.i)].valor = t.value; var pos = t.selectionStart; desenharRat(); var n = $("#mr-v" + t.dataset.i); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (er) { /* campo sem seleção */ } } };
$("#mr-tb").onchange = function (e) { var t = e.target, f = t.dataset.f; if (!f || f === "valor") return; var l = S.rat.linhas[Number(t.dataset.i)]; l[f] = t.value; if (f === "modo" && t.value === "restante") l.valor = ""; desenharRat(); };
$("#mr-tb").onclick = function (e) { var b = e.target.closest("[data-rm]"); if (!b) return; S.rat.linhas.splice(Number(b.dataset.rm), 1); desenharRat(); };
$("#mr-add").onclick = function () { var rest = S.rat.linhas.some(function (l) { return l.modo === "restante"; }); S.rat.linhas.push({ servico: "", modo: rest ? "valor" : "restante", valor: "" }); desenharRat(); };
$("#mr-ok").onclick = salvarRat;
$("#mr-canc").onclick = function () { fecharRat(true); };
$("#mr-x").onclick = function () { fecharRat(true); };
$("#mr-pular").onclick = function () { var o = S.rat.o; S.rat = null; $("#mrat").classList.remove("on"); if (o.pular) o.pular(); };
$("#mrat").onclick = function (e) { if (e.target === $("#mrat")) fecharRat(true); };

/** Ao ligar a primeira conta do Moni a um contrato que já tem partes de outros serviços: pergunta o rateio antes. */
function conferirRateio(contratoId) {
  var c = S.d && S.d.contratos.filter(function (x) { return x.id === contratoId; })[0];
  if (c && c.contas > 0) return Promise.resolve("seguir");
  return api("GET", "/api/contrato-rateio?id=" + contratoId).then(function (d) {
    S.servicos = d.servicos;
    if (!d.linhas.length || d.linhas.some(function (l) { return SERV_MONI[l.servico]; })) return "seguir";
    var total = d.contrato.valor;
    var ja = d.linhas.map(function (l) { return esc(l.nome) + " <b>" + brl(l.reais) + "</b> (" + pctTxt(l.pct) + ")"; }).join(", ");
    var rest = d.linhas.filter(function (l) { return l.modo === "restante"; })[0];
    var linhas = d.linhas.map(function (l) { return { servico: l.servico, modo: l.modo, valor: l.valor == null ? "" : String(l.valor).replace(".", ",") }; });
    var msg = "Este contrato (" + brl(total) + "/mês) já tem " + ja + ".<br>";
    if (!rest) {
      linhas.push({ servico: "monit", modo: "restante", valor: "" });
      msg += "Disponível: <b>" + brl(d.disponivel) + "</b> (" + pctTxt(total ? d.disponivel / total * 100 : null) + "). Deixei o <b>restante</b> para o serviço destas contas: confira o serviço e salve.";
    } else {
      var lr = linhas.filter(function (l) { return l.modo === "restante"; })[0];
      lr.modo = "valor"; lr.valor = "";
      linhas.push({ servico: "monit", modo: "restante", valor: "" });
      msg += "Hoje <b>" + esc(rest.nome) + "</b> fica com " + (d.linhas.length === 1 ? "o contrato inteiro" : "o restante") + ". Informe quanto dele é de " + esc(rest.nome) + "; o serviço destas contas fica com o restante.";
    }
    return new Promise(function (res) {
      abrirRateio(contratoId, { dados: d, linhas: linhas, msg: msg, depois: function () { res("seguir"); }, pular: function () { res("seguir"); }, cancelar: function () { res("parar"); } });
    });
  }).catch(function () { return "seguir"; });
}

// ---------- contratos para acertar ----------
function carregarAcerto(forcar) {
  if (S.acerto && !forcar) { desenharAcerto(); return; }
  api("GET", "/api/contrato-rateio/acerto").then(function (d) { S.acerto = d.itens; desenharAcerto(); }).catch(function () { S.acerto = []; desenharAcerto(); });
}
function desenharAcerto() {
  var el = $("#c-acerto"), L = S.acerto || [];
  if ($("#mace").classList.contains("on")) abrirAcerto();
  if (!L.length || S.aba === "contas") { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = "<span><b>" + num(L.length) + (L.length === 1 ? " contrato precisa" : " contratos precisam") + "</b> de acerto no rateio entre serviços.</span>" + '<button type="button" class="btn dark sm" id="b-acerto">Ver e acertar</button>';
  $("#b-acerto").onclick = abrirAcerto;
}
function abrirAcerto() {
  var L = S.acerto || [];
  $("#ma-lista").innerHTML = L.length ? L.map(function (x) {
    return '<div class="it-c"><div style="min-width:0"><div class="t">' + esc(x.numero || "s/ nº") + " · " + esc(x.cliente) + '</div><div class="sub">' + esc(x.empresa) + " · " + brl(x.valor) + "/mês · " + esc(x.partes) + '</div><div class="al">' + esc(x.motivo) + '</div></div>' + (x.tipo === "sem-preventiva" ? '<a class="btn adv sm" href="/assistencia/preventiva?novo=' + x.id + '">Cadastrar preventiva</a>' : '<button type="button" class="btn adv sm" data-ace="' + x.id + '">Acertar</button>') + "</div>";
  }).join("") : '<div class="vazio">Nenhum contrato para acertar.</div>';
  $("#mace").classList.add("on");
}
$("#ma-lista").onclick = function (e) { var b = e.target.closest("[data-ace]"); if (!b) return; abrirRateio(Number(b.dataset.ace), { depois: function () { carregarAcerto(true); } }); };
$("#ma-x").onclick = function () { $("#mace").classList.remove("on"); };
$("#mace").onclick = function (e) { if (e.target === $("#mace")) $("#mace").classList.remove("on"); };

// ---------- eventos ----------
$(".seg").onclick = function (e) {
  var b = e.target.closest("[data-aba]"); if (!b) return;
  S.aba = b.dataset.aba;
  document.querySelectorAll(".seg [data-aba]").forEach(function (x) { x.classList.toggle("on", x === b); });
  $("#aba-contas").style.display = S.aba === "contas" ? "flex" : "none";
  $("#aba-contratos").style.display = S.aba === "contas" ? "none" : "flex";
  S.lim2 = 200; contratos();
};
$("#q").oninput = function () { S.q = this.value; S.lim = 200; clearTimeout(S.tq); S.tq = setTimeout(desenhar, 200); };
$("#emp").onchange = function () { S.emp = this.value; S.lim = 200; S.sel = {}; desenhar(); };
function trocarStatus(e) { var b = e.target.closest("[data-st]"); if (!b) return; S.st = b.dataset.st; S.lim = 200; desenhar(); }
$("#kpis").onclick = trocarStatus; $("#chips").onclick = trocarStatus;
$("#tb").onclick = function (e) {
  if (e.target.closest("#b-mais")) { S.lim += 200; tabela(); return; }
  var tr = e.target.closest("tr[data-k]"); if (!tr) return;
  var k = tr.dataset.k, i = porChave(k);
  var ck = e.target.closest("[data-ck]");
  if (ck) { if (ck.checked) S.sel[k] = 1; else delete S.sel[k]; tr.classList.toggle("sel", ck.checked); lote(); tabela(); return; }
  if (e.target.closest(".ck") || (i && i.semMoni)) return;
  var v = e.target.closest("[data-vinc]"); if (v) { vincular([ref(i)], Number(v.dataset.vinc)); return; }
  if (e.target.closest("[data-esc]")) { escolherContrato([ref(i)], "Conta " + i.conta + " · " + i.nome); return; }
  abrir(k);
};
$("#ck-todas").onchange = function () {
  var on = this.checked;
  (S.vis || []).forEach(function (i) { if (i.cancelada || i.semMoni) return; if (on) S.sel[chave(i)] = 1; else delete S.sel[chave(i)]; });
  tabela(); lote();
};
$("#lote").onclick = function (e) {
  var b = e.target.closest("[data-l]"); if (!b) return;
  var L = selecionadas(), refs = L.map(ref), tit = num(L.length) + (L.length === 1 ? " conta selecionada" : " contas selecionadas");
  if (b.dataset.l === "lim") { S.sel = {}; tabela(); lote(); return; }
  if (b.dataset.l === "sug") { aceitarSugestoes(L.filter(function (i) { return !i.contrato && !i.isencao && i.sugestoes.length; })); return; }
  if (b.dataset.l === "ctr") { escolherContrato(refs, tit); return; }
  if (b.dataset.l === "ral") { resolverAlerta(L.filter(function (i) { return i.alertas.length > 0; }).map(ref), tit); return; }
  if (b.dataset.l === "reab") { reabrirAlerta(L.filter(alertaResolvido).map(ref)); return; }
  if (b.dataset.l === "ise") { isentar(refs, tit); return; }
  if (b.dataset.l === "des" && confirm("Desvincular " + tit + "? Elas voltam a ficar pendentes.")) acao({ acao: "desvincular", contas: refs }, function (r) { S.sel = {}; return num(r.contas) + " conta(s) desvinculadas."; });
};
$("#mc-q").oninput = buscarContratos; $("#mc-todos").onchange = buscarContratos;
$("#mc-lista").onclick = function (e) {
  var b = e.target.closest("[data-c]"); if (!b) return;
  var A = S.alvo; $("#mctr").classList.remove("on");
  vincular(A.refs, Number(b.dataset.c)).then(function () { if (A.refs.length > 1) S.sel = {}; });
};
$("#mc-x").onclick = function () { $("#mctr").classList.remove("on"); };
$("#mctr").onclick = function (e) { if (e.target === $("#mctr")) $("#mctr").classList.remove("on"); };
$("#mi-mot").onchange = function () { $("#mi-outro-f").hidden = this.value !== "outro"; };
function fecharIse() { $("#mise").classList.remove("on"); }
function fecharRal() { $("#mral").classList.remove("on"); }
$("#ra-x").onclick = fecharRal; $("#ra-canc").onclick = fecharRal;
$("#mral").onclick = function (e) { if (e.target === $("#mral")) fecharRal(); };
$("#ra-ok").onclick = function () {
  var mot = $("#ra-mot").value, obs = $("#ra-obs").value.trim(), rev = $("#ra-rev").value;
  if (!mot) { toast("Escolha o motivo."); $("#ra-mot").focus(); return; }
  if (mot === "Outro" && !obs) { toast("Com o motivo “Outro”, escreva a observação."); $("#ra-obs").focus(); return; }
  var b = this; b.disabled = true;
  acao({ acao: "resolver-alerta", contas: S.ralAlvo, motivo: mot, obs: obs, revisarEm: rev || null }, function (r) { S.sel = {}; fecharRal(); return num(r.contas) + (r.contas === 1 ? " alerta resolvido." : " alertas resolvidos."); })
    .then(function () { b.disabled = false; });
};
$("#mi-x").onclick = fecharIse; $("#mi-canc").onclick = fecharIse;
$("#mise").onclick = function (e) { if (e.target === $("#mise")) fecharIse(); };
$("#mi-ok").onclick = function () {
  var m = $("#mi-mot").value === "outro" ? $("#mi-outro").value.trim() : $("#mi-mot").value;
  if (!m) { toast("Escolha o motivo."); $("#mi-mot").focus(); return; }
  fecharIse();
  acao({ acao: "isentar", contas: S.iseAlvo, motivo: m, obs: $("#mi-obs").value.trim() }, function (r) { if (S.iseAlvo.length > 1) S.sel = {}; return num(r.contas) + " conta(s) marcadas sem cobrança."; });
};
$("#g-x").onclick = fechar; $("#fundo").onclick = fechar;
document.addEventListener("keydown", function (e) {
  if (e.key !== "Escape") return;
  if ($("#mrat").classList.contains("on")) fecharRat(true);
  else if ($("#mace").classList.contains("on")) $("#mace").classList.remove("on");
  else if ($("#mise").classList.contains("on")) fecharIse();
  else if ($("#mctr").classList.contains("on")) $("#mctr").classList.remove("on");
  else if (S.aberto) fechar();
});
$("#q2").oninput = function () { S.q2 = this.value; S.lim2 = 200; contratos(); };
$("#f-vinc").onchange = function () { S.vinc = this.value; S.lim2 = 200; contratos(); };
$("#f-sit").onchange = function () { S.sit2 = this.value; S.lim2 = 200; contratos(); };
$("#f-app").onchange = function () { S.app2 = this.value; S.lim2 = 200; contratos(); };
$("#chips2").onclick = function (e) { var b = e.target.closest("[data-app]"); if (!b) return; S.app2 = b.dataset.app; S.lim2 = 200; contratos(); };
$("#chips-sit").onclick = function (e) { var b = e.target.closest("[data-sit]"); if (!b) return; if (S.aba === "moni") S.sitM = b.dataset.sit; else S.sit2 = b.dataset.sit; S.lim2 = 200; contratos(); };
$("#tb2").onclick = function (e) {
  if (e.target.closest("#b-mais2")) { S.lim2 += 200; contratos(); return; }
  var tr = e.target.closest("tr[data-c]"); if (tr) abrirContrato(Number(tr.dataset.c));
};
$("#tb2").onkeydown = function (e) { if (e.key !== "Enter") return; var tr = e.target.closest("tr[data-c]"); if (tr) abrirContrato(Number(tr.dataset.c)); };
$("#b-sync").onclick = function () {
  var b = this, txt = b.innerHTML; b.disabled = true;
  b.textContent = "Lendo o Moni…";
  api("POST", "/api/moni-contas/sincronizar", { o: "moni" }).then(function (r) {
    toast("Moni: " + num(r.contas) + " contas de " + num(r.empresas) + " empresas.");
    b.textContent = "Lendo contratos da Omie…";
    return api("POST", "/api/moni-contas/sincronizar", { o: "omie" });
  }).then(function (r) { toast("Omie: " + num(r.total) + " contratos atualizados."); return carregar(); })
    .catch(function (e) { toast(e.message); })
    .then(function () { b.disabled = false; b.innerHTML = txt; });
};

if (MODO_TODOS) {
  $("#c-cards").hidden = false;
  api("GET", "/api/contrato-rateio/servicos").then(function (d) { S.servCtr = d.mapa || {}; S.postosCtr = d.postos || {}; contratos(); }).catch(function () {});
  // Só a lista de todos os contratos: sem as abas de contas do Moni.
  $(".seg").hidden = true;
  $("#aba-contas").style.display = "none";
  $("#aba-contratos").style.display = "flex";
}
carregar();
