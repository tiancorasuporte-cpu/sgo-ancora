/* Rastreamento: rastreadores da Full Track (só leitura) ligados aos contratos da Omie e às contas do Moni. */

"use strict";
var $ = function (s) { return document.querySelector(s); };
var S = { d: null, vis: "ativos", q: "", tipo: "", com: "", mod: "", kpi: "", ord: null, lim: 200, aberto: null, buscaT: null };
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function num(n) { return Number(n || 0).toLocaleString("pt-BR"); }
function brl(v) { return v == null ? "—" : "R$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function doc(d) { d = String(d || ""); if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"); if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4"); return d; }
function quando(s) { if (!s) return "nunca"; var d = new Date(s); return d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }
function dataBR(s) { if (!s) return "—"; var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s)); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s); }
function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
function toast(t) { var e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.remove("on"); }, 3600); }
function api(m, u, b) {
  return fetch(u, { method: m, credentials: "same-origin", headers: { "content-type": "application/json", "x-sgo": "1" }, body: b ? JSON.stringify(b) : undefined }).then(function (r) {
    if (r.status === 401) { (window.top || window).location.href = "/login"; throw new Error("Sessão expirada"); }
    return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.erro || "Erro " + r.status); return d; });
  });
}
var SITC = { "10": "Ativo", "00": "Em elaboração", "90": "Suspenso", "99": "Cancelado" };

// ---------- regras ----------
/** Horas desde a última comunicação (null = nunca comunicou). */
function horas(i) { return i.ultima ? (Date.now() - new Date(i.ultima).getTime()) / 36e5 : null; }
function faixaCom(i) { var h = horas(i); return h == null ? "nunca" : h <= 24 ? "24h" : h <= 168 ? "7d" : h <= 720 ? "30d" : "mais30"; }
var COM = { "24h": ["c-ok", "Comunicando (até 24 h)"], "7d": ["c-am", "1 a 7 dias sem comunicar"], "30d": ["c-ver", "7 a 30 dias sem comunicar"], mais30: ["c-mort", "Mais de 30 dias sem comunicar"], nunca: ["", "Nunca comunicou"] };
function emUso(i) { return i.ativo && (i.situacao === "instalado" || i.situacao === "sem_veiculo"); }
/** monitorado | so | sug (sem contrato, com sugestão) | sem (sem contrato) */
function tipo(i) { return i.contrato ? (i.moni ? "monitorado" : "so") : i.sugContrato && i.sugContrato.length ? "sug" : "sem"; }
var TIPO = { monitorado: ["st-mon", "Monitorado"], so: ["st-so", "Só rastreador"], sug: ["st-sug", "Contrato sugerido"], sem: ["st-semctr", "Sem contrato"] };
/** R$/mês do contrato que cabe a este rastreador (parte "rastreamento" do rateio, ou o contrato inteiro), dividido entre os rastreadores do mesmo contrato. */
function valorRast(i) { var c = i.contrato; if (!c) return null; var base = c.rastreio != null ? c.rastreio : c.valor; return base == null ? null : base / (c.divide || 1); }
function rotuloVeic(i) { return i.veiculo ? [i.veiculo.placa, i.veiculo.nome].filter(Boolean).join(" · ") : ""; }

// ---------- carga ----------
function carregar() {
  return api("GET", "/api/rastreamento").then(function (d) {
    S.d = d;
    $("#aviso").hidden = d.configurada;
    if (!d.configurada) $("#aviso").innerHTML = "<b>Full Track não configurada.</b> Coloque <code>FULLTRACK_USUARIO</code> e <code>FULLTRACK_SENHA</code> no .env do servidor e reinicie.";
    var s = d.sinc;
    $("#sinc").innerHTML = "Full Track: " + esc(quando(d.copiaEm)) + (s && s.origem ? " (" + esc(s.origem) + ")" : "") + (s && s.ok === false ? ' <b style="color:#8E1B1B" title="' + esc(s.erro || "") + '">· última tentativa falhou</b>' : "") + '<br><span style="opacity:.8">atualiza sozinho a cada 1 hora ao abrir</span>';
    $("#b-sync").disabled = !d.configurada;
    if (!d.itens.length && d.configurada && !d.copiaEm) { $("#tb").innerHTML = '<tr><td colspan="9" class="vazio">Lendo a Full Track pela primeira vez… clique em "Sincronizar Full Track" se demorar.</td></tr>'; }
    desenhar();
    if (S.aberto != null) abrir(S.aberto, true);
  }).catch(function (e) { $("#tb").innerHTML = '<tr><td colspan="9" class="vazio">' + esc(e.message) + "</td></tr>"; });
}

// ---------- lista ----------
function base() {
  var L = (S.d && S.d.itens) || [];
  return L.filter(function (i) {
    return S.vis === "todos" ? true : S.vis === "ativos" ? emUso(i) : S.vis === "estoque" ? i.ativo && i.situacao === "estoque" : !i.ativo;
  });
}
function filtrar(L, semKpi) {
  var q = norm(S.q), qd = S.q.replace(/\D/g, "");
  return L.filter(function (i) {
    if (S.tipo && tipo(i) !== S.tipo) return false;
    if (S.com && faixaCom(i) !== S.com) return false;
    if (S.mod && (i.modelo || "—") !== S.mod) return false;
    if (!semKpi && S.kpi && !kpiOk(S.kpi, i)) return false;
    if (q) {
      var c = i.cliente || {}, v = i.veiculo || {}, k = i.contrato || {};
      var t = norm([c.nome, c.razao, c.cidade, v.placa, v.nome, v.modelo, i.aparelho, i.imei, i.chip, i.linha, i.modelo, k.numero, k.cliente, i.moni && i.moni.conta, i.moni && i.moni.nome].join(" "));
      if (t.indexOf(q) < 0 && !(qd.length >= 3 && ((c.doc || "").indexOf(qd) >= 0 || String(i.aparelho).indexOf(qd) >= 0 || String(i.chip || "").indexOf(qd) >= 0))) return false;
    }
    return true;
  });
}
var KPIS = {
  com: function (i) { return faixaCom(i) === "24h"; },
  atraso: function (i) { var f = faixaCom(i); return f === "7d"; },
  parado: function (i) { var f = faixaCom(i); return f === "30d" || f === "mais30" || f === "nunca"; },
  semctr: function (i) { return !i.contrato; },
  mon: function (i) { return tipo(i) === "monitorado"; },
};
function kpiOk(k, i) { return KPIS[k] ? KPIS[k](i) : true; }

function kpis(L) {
  var n = function (k) { return L.filter(KPIS[k]).length; };
  var vistos = {}, soma = 0, nctr = 0;
  L.forEach(function (i) { var c = i.contrato; if (!c || vistos[c.id]) return; vistos[c.id] = 1; nctr++; soma += (c.rastreio != null ? c.rastreio : c.valor) || 0; });
  var C = [
    ["", "", num(L.length), S.vis === "estoque" ? "rastreadores no estoque" : S.vis === "inativos" ? "rastreadores inativos" : "rastreadores " + (S.vis === "todos" ? "no total" : "em uso")],
    ["com", "k-ok", num(n("com")), "comunicando (até 24 h)"],
    ["atraso", "k-am", num(n("atraso")), "1 a 7 dias sem comunicar"],
    ["parado", "k-ver", num(n("parado")), "mais de 7 dias sem comunicar"],
    ["semctr", "k-ver", num(n("semctr")), "sem contrato da Omie ligado"],
    ["mon", "k-vin", num(n("mon")), "monitorados (conta no Moni)"],
  ];
  $("#kpis").innerHTML = C.map(function (c) {
    return '<button type="button" class="kpi ' + c[1] + (S.kpi === c[0] && c[0] ? " on" : "") + '" data-kpi="' + c[0] + '" aria-pressed="' + (S.kpi === c[0] && !!c[0]) + '"><b>' + c[2] + "</b><span>" + c[3] + "</span></button>";
  }).join("") + '<div class="kpi k-din"><b>' + brl(soma) + "</b><span>mensalidade de rastreamento · " + num(nctr) + (nctr === 1 ? " contrato" : " contratos") + "</span></div>";
}

function selects(L) {
  var cTipo = {}, cCom = {}, cMod = {};
  L.forEach(function (i) { cTipo[tipo(i)] = (cTipo[tipo(i)] || 0) + 1; cCom[faixaCom(i)] = (cCom[faixaCom(i)] || 0) + 1; var m = i.modelo || "—"; cMod[m] = (cMod[m] || 0) + 1; });
  var op = function (v, rot, n, sel) { return '<option value="' + esc(v) + '"' + (sel === v ? " selected" : "") + ">" + esc(rot) + (n != null ? " (" + num(n) + ")" : "") + "</option>"; };
  $("#f-tipo").innerHTML = op("", "Todos os tipos", L.length, S.tipo) + ["monitorado", "so", "sug", "sem"].filter(function (k) { return cTipo[k]; }).map(function (k) { return op(k, TIPO[k][1], cTipo[k], S.tipo); }).join("");
  $("#f-com").innerHTML = op("", "Qualquer comunicação", L.length, S.com) + ["24h", "7d", "30d", "mais30", "nunca"].filter(function (k) { return cCom[k]; }).map(function (k) { return op(k, COM[k][1], cCom[k], S.com); }).join("");
  $("#f-mod").innerHTML = op("", "Todos os modelos", L.length, S.mod) + Object.keys(cMod).sort(function (a, b) { return cMod[b] - cMod[a]; }).map(function (k) { return op(k, k, cMod[k], S.mod); }).join("");
}

// ordenação pelo cabeçalho
var COLS = [["cliente", "Cliente"], ["veiculo", "Placa / veículo"], ["modelo", "Modelo"], ["aparelho", "Aparelho / chip"], ["ultima", "Última comunicação"], ["tipo", "Tipo"], ["contrato", "Contrato Omie"], ["valor", "R$/mês", 1]];
var NUMERICAS = { valor: 1, ultima: 1 };
function chaveOrd(i, k) {
  if (k === "cliente") return (i.cliente && i.cliente.nome) || "";
  if (k === "veiculo") return rotuloVeic(i);
  if (k === "modelo") return i.modelo || "";
  if (k === "aparelho") return i.aparelho || "";
  if (k === "ultima") return i.ultima ? new Date(i.ultima).getTime() : 0;
  if (k === "tipo") return TIPO[tipo(i)][1];
  if (k === "contrato") return (i.contrato && i.contrato.numero) || "";
  if (k === "valor") return valorRast(i) || 0;
  return "";
}
function ordenar(a, b) {
  if (!S.ord) { var h = (horas(b) == null ? 1e9 : horas(b)) - (horas(a) == null ? 1e9 : horas(a)); return h || String((a.cliente && a.cliente.nome) || "").localeCompare(String((b.cliente && b.cliente.nome) || ""), "pt-BR"); }
  var k = S.ord.k, va = chaveOrd(a, k), vb = chaveOrd(b, k), r;
  if (NUMERICAS[k]) r = va - vb;
  else { if (!va !== !vb) return va ? -1 : 1; r = String(va).localeCompare(String(vb), "pt-BR", { numeric: true, sensitivity: "base" }); }
  return S.ord.asc ? r : -r;
}
function cabecalho() {
  $("#th").innerHTML = "<tr>" + COLS.map(function (c) {
    var o = S.ord && S.ord.k === c[0] ? S.ord : null;
    return '<th class="ord' + (o ? " on" : "") + '" data-ord="' + c[0] + '" tabindex="0"' + (c[2] ? ' style="text-align:right"' : "") + (o ? ' aria-sort="' + (o.asc ? "ascending" : "descending") + '"' : "") + ">" + c[1] + '<span class="seta">' + (o ? (o.asc ? " ▲" : " ▼") : " ↕") + "</span></th>";
  }).join("") + "</tr>";
}

function desenhar() {
  if (!S.d) return;
  var B = base();
  selects(B);
  var semK = filtrar(B, true);
  kpis(semK);
  var F = filtrar(B, false).sort(ordenar);
  cabecalho();
  $("#tb").innerHTML = F.length ? F.slice(0, S.lim).map(function (i) {
    var c = i.cliente || {}, f = COM[faixaCom(i)], t = TIPO[tipo(i)], k = i.contrato;
    var alerta = emUso(i) && (faixaCom(i) === "mais30" || faixaCom(i) === "nunca");
    return '<tr class="lin' + (alerta ? " alerta" : "") + '" data-i="' + i.id + '" tabindex="0">' +
      "<td><b>" + esc(c.nome || "—") + "</b>" + (c.doc ? '<div class="sub">' + esc(doc(c.doc)) + "</div>" : "") + "</td>" +
      "<td>" + (i.veiculo ? "<b>" + esc(i.veiculo.placa || "s/ placa") + '</b><div class="sub">' + esc(i.veiculo.nome || "") + "</div>" : i.situacao === "estoque" ? '<span class="st st-est">no estoque</span>' : '<span class="sub">—</span>') + "</td>" +
      "<td>" + esc(i.modelo || "—") + "</td>" +
      "<td>" + esc(i.aparelho) + '<div class="sub">' + esc([i.operadora, i.linha].filter(Boolean).join(" · ")) + "</div></td>" +
      '<td><span class="com ' + f[0] + '"><i></i>' + esc(i.ultima ? quando(i.ultima) : "nunca") + "</span></td>" +
      '<td><span class="st ' + t[0] + '">' + t[1] + "</span>" + (i.alertas ? '<div class="al">' + i.alertas + " alerta(s) em aberto</div>" : "") + "</td>" +
      "<td>" + (k ? "<b>" + esc(k.numero || "s/ nº") + '</b><div class="sub">' + esc(k.empresa) + (k.situacao !== "10" ? " · " + esc(SITC[k.situacao] || k.situacao) : "") + "</div>" : i.sugContrato && i.sugContrato.length ? '<span class="sub">sugerido: ' + esc(i.sugContrato[0].numero || "") + "</span>" : '<span class="sub">—</span>') + "</td>" +
      '<td class="num">' + (k ? brl(valorRast(i)) + (k.divide > 1 ? '<div class="sub">÷ ' + k.divide + " rastreadores</div>" : "") : '<span class="sub">—</span>') + "</td></tr>";
  }).join("") + (F.length > S.lim ? '<tr><td colspan="8"><div class="mais"><button type="button" class="btn ghost sm" id="b-mais">Mostrar mais ' + num(Math.min(200, F.length - S.lim)) + "</button></div></td></tr>" : "")
    : '<tr><td colspan="8" class="vazio">' + (S.d.itens.length ? "Nenhum rastreador neste filtro." : "Nenhum rastreador lido da Full Track ainda.") + "</td></tr>";
  $("#contagem").textContent = num(F.length) + (F.length === 1 ? " rastreador" : " rastreadores");
}

// ---------- gaveta ----------
function item(id) { return S.d && S.d.itens.filter(function (x) { return x.id === id; })[0]; }
function dl(pares) { return '<dl class="dl">' + pares.filter(function (p) { return p[1] != null && p[1] !== ""; }).map(function (p) { return "<dt>" + p[0] + "</dt><dd>" + p[1] + "</dd>"; }).join("") + "</dl>"; }
function linhaContrato(k, botao) {
  return '<div class="it-c"><div style="min-width:0"><div class="t">' + esc(k.numero || "s/ nº") + " · " + esc(k.cliente || "") + '</div><div class="sub">' + esc([k.empresa, SITC[k.situacao] || k.situacao, brl(k.valor) + "/mês", k.descricao].filter(Boolean).join(" · ")) + "</div></div>" + botao + "</div>";
}
function linhaMoni(m, botao) {
  return '<div class="it-c"><div style="min-width:0"><div class="t">' + esc(m.conta) + " · " + esc(m.nome || "") + (m.cancelada ? ' <span class="st st-cancelada">cancelada</span>' : "") + '</div><div class="sub">' + esc(["empresa " + m.empresa, m.cidade].filter(Boolean).join(" · ")) + "</div></div>" + botao + "</div>";
}
function irmaos(i) { return i.cliente ? S.d.itens.filter(function (x) { return x.cliente && x.cliente.id === i.cliente.id && emUso(x); }) : [i]; }

function abrir(id, recarga) {
  var i = item(id); if (!i) return fechar();
  S.aberto = id;
  var c = i.cliente || {}, v = i.veiculo, p = i.posicao, k = i.contrato, pode = S.d.podeMudar, f = COM[faixaCom(i)];
  $("#g-k").textContent = (i.modelo || "Rastreador") + " · aparelho " + i.aparelho;
  $("#g-t").textContent = (v && v.placa ? v.placa + " · " : "") + (c.nome || "Sem cliente");
  var h = "";
  h += dl([
    ["Situação", (i.ativo ? (i.situacao === "estoque" ? '<span class="st st-est">no estoque</span>' : '<span class="st st-vinculada">ativo</span>') : '<span class="st st-ina">inativo</span>') + " " + '<span class="st ' + TIPO[tipo(i)][0] + '">' + TIPO[tipo(i)][1] + "</span>"],
    ["Comunicação", '<span class="com ' + f[0] + '"><i></i>' + esc(i.ultima ? quando(i.ultima) : "nunca comunicou") + "</span>"],
    ["Modelo", esc(i.modelo || "—") + (i.modeloVersao ? ' <span class="sub">(' + esc(i.modeloVersao) + ")</span>" : "")],
    ["Aparelho", esc(i.aparelho) + (i.imei ? " · IMEI " + esc(i.imei) : "")],
    ["Chip", esc([i.operadora, i.chip].filter(Boolean).join(" · ") || "—")],
    ["Linha", esc(i.linha || "")],
    ["Instalação", i.instalacao ? esc(dataBR(i.instalacao)) : ""],
  ]);
  if (v) {
    h += '<div class="sec">Veículo</div>' + dl([
      ["Placa", "<b>" + esc(v.placa || "—") + "</b>"], ["Veículo", esc(v.nome || "")], ["Modelo", esc(v.modelo || "")], ["Tipo", esc(v.tipo || "")],
      ["Ano · cor", esc([v.ano, v.cor].filter(Boolean).join(" · "))], ["Chassi", esc(v.chassi || "")], ["Renavam", esc(v.renavam || "")],
      ["Odômetro", v.odometro ? num(v.odometro) + " km" : ""], ["Cadastro", v.cadastro ? esc(dataBR(v.cadastro)) : ""],
    ]);
  }
  if (p) {
    var mapa = p.lat && p.lng && Math.abs(p.lat) <= 90 ? '<a class="mapa" href="https://www.google.com/maps?q=' + p.lat + "," + p.lng + '" target="_blank" rel="noopener">Ver no mapa ↗</a>' : "";
    h += '<div class="sec">Última posição</div>' + dl([
      ["Quando", esc(i.ultima ? quando(i.ultima) : "—")], ["Ignição", p.ignicao ? "ligada" : "desligada"], ["Velocidade", num(p.velocidade) + " km/h"],
      ["Bateria", p.bateria != null ? p.bateria + "%" : ""], ["Voltagem", p.voltagem ? String(p.voltagem).replace(".", ",") + " V" : ""], ["Satélites", p.satelites != null ? String(p.satelites) : ""],
      ["Mapa", mapa], ["Alertas", i.alertas ? '<span class="al">' + i.alertas + " em aberto na Full Track</span>" : ""],
    ]);
  }
  h += '<div class="sec">Cliente na Full Track</div>' + dl([
    ["Nome", esc(c.nome || "—")], ["Razão social", c.razao && c.razao !== c.nome ? esc(c.razao) : ""], ["CPF/CNPJ", esc(c.doc ? doc(c.doc) : "—")],
    ["Endereço", esc([c.endereco, c.cidade, c.uf].filter(Boolean).join(" · "))], ["Acesso", c.id ? (c.liberado ? "liberado" : '<span class="al">bloqueado na Full Track</span>') : ""],
  ]);

  // contrato da Omie
  var irm = irmaos(i), nIrm = irm.length;
  var marcarTodos = nIrm > 1 && pode ? '<label class="ck"><input type="checkbox" id="g-todos" checked> aplicar aos ' + nIrm + " rastreadores em uso deste cliente</label>" : "";
  h += '<div class="sec">Contrato da Omie</div><div class="lig">';
  if (k) {
    h += linhaContrato(k, pode ? '<span class="acoes"><button type="button" class="btn danger sm" data-desctr="1">Desligar</button></span>' : "");
    h += '<div class="info">' + (k.rastreio != null ? "Este contrato tem rateio: vale a parte <b>Rastreamento</b>, " + brl(k.rastreio) + "/mês" : "Sem rateio: vale o contrato inteiro, " + brl(k.valor) + "/mês") + (k.divide > 1 ? ", dividida entre " + k.divide + " rastreadores (" + brl(valorRast(i)) + " cada)." : ".") + " Para separar monitoramento e rastreamento, use Faturamento / Contratos › Todos os contratos › Dividir entre serviços.</div>";
  } else if (i.sugContrato && i.sugContrato.length) {
    h += '<div class="sub">Contratos ativos na Omie com o mesmo CPF/CNPJ:</div>' + i.sugContrato.map(function (s) { return linhaContrato(s, pode ? '<button type="button" class="btn adv sm" data-ligctr="' + s.id + '">Ligar</button>' : ""); }).join("");
  } else {
    h += '<div class="info">Nenhum contrato ativo da Omie com o CPF/CNPJ deste cliente. Busque abaixo pelo nome, número ou CNPJ de quem paga.</div>';
  }
  if (pode) h += marcarTodos + '<label for="g-qc" style="position:absolute;width:1px;height:1px;overflow:hidden">Buscar contrato na Omie</label><input id="g-qc" class="field" type="search" placeholder="' + (k ? "Trocar: buscar" : "Buscar") + ' contrato na Omie pelo cliente, número ou CNPJ"><div class="res-busca" id="g-rc"></div>';
  h += "</div>";

  // conta do Moni
  h += '<div class="sec">Conta no Moni (rastreamento monitorado)</div><div class="lig">';
  if (i.moni) {
    h += linhaMoni(i.moni, '<span class="acoes"><button type="button" class="btn ghost sm" data-vermoni="' + i.moni.empresa + ":" + i.moni.codigo + '">Abrir conta</button>' + (pode ? '<button type="button" class="btn danger sm" data-desmoni="1">Desligar</button>' : "") + "</span>");
  } else if (i.sugMoni && i.sugMoni.length) {
    h += '<div class="sub">Contas do Moni com o mesmo CPF/CNPJ:</div>' + i.sugMoni.map(function (m) { return linhaMoni(m, pode ? '<button type="button" class="btn adv sm" data-ligmoni="' + m.empresa + ":" + m.codigo + '">Ligar</button>' : ""); }).join("");
  } else {
    h += '<div class="info">Sem conta do Moni ligada: este rastreador conta como <b>Só rastreador</b> (locação + aplicativo).</div>';
  }
  if (pode) h += '<label for="g-qm" style="position:absolute;width:1px;height:1px;overflow:hidden">Buscar conta no Moni</label><input id="g-qm" class="field" type="search" placeholder="Buscar conta no Moni pelo código, nome ou CPF/CNPJ"><div class="res-busca" id="g-rm"></div>';
  h += "</div>";

  h += '<div class="sec">Observação</div><div class="lig">' + (pode ? '<textarea id="g-obs" class="field" rows="2" placeholder="Anotação interna sobre este rastreador">' + esc(i.obs || "") + '</textarea><span class="acoes"><button type="button" class="btn ghost sm" id="g-obs-s">Salvar observação</button></span>' : '<div class="info">' + esc(i.obs || "Sem observação.") + "</div>") + "</div>";

  $("#g-corpo").innerHTML = h;
  if (!recarga) { $("#fundo").classList.add("on"); $("#gav").classList.add("on"); }
}
function fechar() { S.aberto = null; $("#fundo").classList.remove("on"); $("#gav").classList.remove("on"); }

function alvos() {
  var i = item(S.aberto); if (!i) return [];
  var todos = $("#g-todos");
  return todos && todos.checked ? irmaos(i).map(function (x) { return x.id; }) : [i.id];
}
function gravar(corpo, msg) {
  corpo.rastreadores = alvos();
  return api("POST", "/api/rastreamento/vinculo", corpo).then(function (r) { toast(msg + (r.alterados > 1 ? " (" + r.alterados + " rastreadores)" : "")); return carregar(); }).catch(function (e) { toast(e.message); });
}
function buscar(tipoB, q, alvo) {
  clearTimeout(S.buscaT);
  if (q.trim().length < 2) { $(alvo).innerHTML = ""; return; }
  S.buscaT = setTimeout(function () {
    api("GET", "/api/rastreamento/" + tipoB + "?q=" + encodeURIComponent(q)).then(function (d) {
      $(alvo).innerHTML = d.itens.length ? d.itens.map(function (x) {
        return tipoB === "contratos" ? linhaContrato(x, '<button type="button" class="btn adv sm" data-ligctr="' + x.id + '">Ligar</button>') : linhaMoni(x, '<button type="button" class="btn adv sm" data-ligmoni="' + x.empresa + ":" + x.codigo + '">Ligar</button>');
      }).join("") : '<div class="sub">Nada encontrado.</div>';
    }).catch(function (e) { $(alvo).innerHTML = '<div class="al">' + esc(e.message) + "</div>"; });
  }, 300);
}

// ---------- eventos ----------
document.querySelector(".seg").onclick = function (e) {
  var b = e.target.closest("[data-vis]"); if (!b) return;
  S.vis = b.dataset.vis; S.kpi = ""; S.lim = 200;
  document.querySelectorAll(".seg button").forEach(function (x) { x.classList.toggle("on", x === b); });
  desenhar();
};
$("#kpis").onclick = function (e) { var b = e.target.closest("[data-kpi]"); if (!b) return; var k = b.dataset.kpi; S.kpi = S.kpi === k || !k ? "" : k; S.lim = 200; desenhar(); };
$("#q").oninput = function () { S.q = this.value; S.lim = 200; desenhar(); };
$("#f-tipo").onchange = function () { S.tipo = this.value; S.lim = 200; desenhar(); };
$("#f-com").onchange = function () { S.com = this.value; S.lim = 200; desenhar(); };
$("#f-mod").onchange = function () { S.mod = this.value; S.lim = 200; desenhar(); };
function clicaOrd(e) {
  var th = e.target.closest("th[data-ord]"); if (!th) return;
  var k = th.dataset.ord;
  S.ord = S.ord && S.ord.k === k ? { k: k, asc: !S.ord.asc } : { k: k, asc: !(k === "valor" || k === "ultima") };
  desenhar();
}
$("#th").onclick = clicaOrd;
$("#th").onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); clicaOrd(e); } };
$("#tb").onclick = function (e) {
  if (e.target.closest("#b-mais")) { S.lim += 200; desenhar(); return; }
  var tr = e.target.closest("tr[data-i]"); if (tr) abrir(Number(tr.dataset.i));
};
$("#tb").onkeydown = function (e) { if (e.key !== "Enter") return; var tr = e.target.closest("tr[data-i]"); if (tr) abrir(Number(tr.dataset.i)); };
$("#g-corpo").onclick = function (e) {
  var b;
  if ((b = e.target.closest("[data-ligctr]"))) return gravar({ contratoId: Number(b.dataset.ligctr) }, "Contrato ligado.");
  if (e.target.closest("[data-desctr]")) return gravar({ contratoId: null }, "Contrato desligado.");
  if ((b = e.target.closest("[data-ligmoni]"))) { var p = b.dataset.ligmoni.split(":"); return gravar({ moni: { empresa: Number(p[0]), codigo: Number(p[1]) } }, "Conta do Moni ligada."); }
  if (e.target.closest("[data-desmoni]")) return gravar({ moni: null }, "Conta do Moni desligada.");
  if ((b = e.target.closest("[data-vermoni]"))) { location.href = "/monitoramento/contas?conta=" + encodeURIComponent(b.dataset.vermoni); return; }
  if (e.target.closest("#g-obs-s")) { var i = item(S.aberto); if (!i) return; return api("POST", "/api/rastreamento/vinculo", { rastreadores: [i.id], obs: $("#g-obs").value }).then(function () { toast("Observação salva."); return carregar(); }).catch(function (er) { toast(er.message); }); }
};
$("#g-corpo").oninput = function (e) {
  if (e.target.id === "g-qc") buscar("contratos", e.target.value, "#g-rc");
  if (e.target.id === "g-qm") buscar("moni", e.target.value, "#g-rm");
};
$("#g-x").onclick = fechar; $("#fundo").onclick = fechar;
document.addEventListener("keydown", function (e) { if (e.key === "Escape" && S.aberto != null) fechar(); });
$("#b-sync").onclick = function () {
  var b = this, txt = b.innerHTML; b.disabled = true; b.textContent = "Lendo a Full Track…";
  api("POST", "/api/rastreamento/sincronizar").then(function (r) { toast(num(r.rastreadores) + " rastreadores lidos da Full Track."); return carregar(); })
    .catch(function (e) { toast(e.message); }).then(function () { b.disabled = false; b.innerHTML = txt; });
};

carregar();
