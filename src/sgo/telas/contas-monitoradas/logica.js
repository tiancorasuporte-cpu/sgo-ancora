/* Contas monitoradas: lista de todas as contas do Moni e ficha técnica (lida na hora no Moni, só leitura). */

"use strict";
var $ = function (s) { return document.querySelector(s); };
var S = { d: null, q: "", emp: "todas", st: "ativas", lim: 200, aberto: null, ficha: null, aba: "principal", pedido: 0 };
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function num(n) { return Number(n || 0).toLocaleString("pt-BR"); }
function doc(d) { d = String(d || ""); if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"); if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4"); return d; }
function quando(s) { if (!s) return "nunca"; var d = new Date(s); return d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }
function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
function toast(t) { var e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.remove("on"); }, 3600); }
function api(m, u, b) {
  return fetch(u, { method: m, credentials: "same-origin", headers: { "content-type": "application/json", "x-sgo": "1" }, body: b ? JSON.stringify(b) : undefined }).then(function (r) {
    if (r.status === 401) { (window.top || window).location.href = "/login"; throw new Error("Sessão expirada"); }
    return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.erro || "Erro " + r.status); return d; });
  });
}
function chave(i) { return i.empresa + ":" + i.codigo; }

function linhaAgenda(rot, a, fallback, regra, auto) {
  var em = a && a.em ? a.em : fallback;
  var falhou = a && a.ok === false;
  return rot + ": " + esc(quando(em)) + (a && a.origem ? " (" + esc(a.origem) + ")" : "") + (falhou ? ' <b style="color:#8E1B1B" title="' + esc(a.erro || "") + '">· falhou</b>' : "") + '<br><span style="opacity:.8">' + (auto ? regra : "atualização automática desligada") + "</span>";
}
// ---------- lista ----------
function carregar() {
  $("#tb").innerHTML = '<tr><td colspan="7" class="vazio">Carregando…</td></tr>';
  return api("GET", "/api/moni-ficha").then(function (d) {
    d.mapa = {};
    d.itens.forEach(function (i) { i._b = norm([i.conta, i.codigo, i.nome, i.razao, i.doc, i.endereco, i.cidade, i.empresaNome].join(" ")); d.mapa[chave(i)] = i; });
    S.d = d; empresas(); desenhar();
    // vindo de outra tela (ex.: Todos os contratos › Abrir conta): ?conta=empresa:codigo abre a ficha da conta
    var pedida = new URLSearchParams(location.search).get("conta");
    if (pedida && d.mapa[pedida]) abrir(pedida);
  }).catch(function (e) { $("#tb").innerHTML = '<tr><td colspan="7" class="vazio">' + esc(e.message) + "</td></tr>"; });
}
function empresas() {
  var n = {};
  S.d.itens.forEach(function (i) { if (!i.cancelada) n[i.empresa] = (n[i.empresa] || 0) + 1; });
  $("#emp").innerHTML = '<option value="todas">Todas as empresas</option>' + S.d.empresas.map(function (e) { return '<option value="' + e.codigo + '">' + e.codigo + " · " + esc(e.nome) + " (" + num(n[e.codigo] || 0) + ")</option>"; }).join("");
  $("#emp").value = S.emp;
}
function situacao(i) { return i.cancelada ? "canceladas" : i.suspensa ? "suspensas" : "ativas"; }
function lista() {
  var q = norm(S.q).trim(), qd = S.q.replace(/\D/g, "");
  return S.d.itens.filter(function (i) {
    if (S.emp !== "todas" && String(i.empresa) !== S.emp) return false;
    if (S.st === "ativas" ? i.cancelada : S.st !== "todas" && situacao(i) !== S.st) return false;
    if (!q) return true;
    if (i._b.indexOf(q) >= 0) return true;
    return qd.length >= 3 && String(i.doc || "").indexOf(qd) >= 0;
  }).sort(function (a, b) { return (a.empresa - b.empresa) || String(a.conta).localeCompare(String(b.conta), "pt-BR", { numeric: true }) || String(a.particao || "").localeCompare(String(b.particao || "")); });
}
function pills(i) {
  return (i.cancelada ? '<span class="st st-ca">Cancelada</span>' : i.suspensa ? '<span class="st st-su">Suspensa</span>' : '<span class="st st-at">Ativa</span>');
}
function desenhar() {
  if (!S.d) return;
  var base = S.d.itens.filter(function (i) { return S.emp === "todas" || String(i.empresa) === S.emp; });
  var c = { ativas: 0, suspensas: 0, canceladas: 0, todas: base.length };
  base.forEach(function (i) { if (!i.cancelada) c.ativas++; if (i.suspensa && !i.cancelada) c.suspensas++; if (i.cancelada) c.canceladas++; });
  $("#chips").innerHTML = [["ativas", "Ativas"], ["suspensas", "Suspensas"], ["canceladas", "Canceladas"], ["todas", "Todas"]].map(function (x) { return '<button type="button" class="chip' + (S.st === x[0] ? " on" : "") + '" data-st="' + x[0] + '" aria-pressed="' + (S.st === x[0]) + '">' + x[1] + " <em>" + num(c[x[0]]) + "</em></button>"; }).join("");
  var ativasTot = S.d.itens.filter(function (i) { return !i.cancelada; }).length;
  $("#resumo").innerHTML = "<span><b>" + num(ativasTot) + "</b> contas ativas</span><span><b>" + num(S.d.empresas.length) + "</b> empresas no Moni</span>";
  var ag = S.d.agenda || {};
  $("#sinc").innerHTML = linhaAgenda("Lista do Moni", ag.moni, S.d.sincronizado, "automático a cada 15 min", ag.auto !== false);
  var L = lista(); S.vis = L;
  $("#tb").innerHTML = !L.length ? '<tr><td colspan="7" class="vazio">' + (S.d.itens.length ? "Nenhuma conta neste filtro." : "Nenhuma conta ainda. Clique em “Atualizar lista do Moni”.") + "</td></tr>" :
    L.slice(0, S.lim).map(function (i) {
      return '<tr class="lin" data-k="' + chave(i) + '" tabindex="0"><td><span class="sub">' + i.empresa + "</span> " + esc(i.empresaNome) + '</td><td><span class="cod">' + esc(i.conta) + "</span></td><td>" + esc(i.particao || "—") + "</td><td><div>" + esc(i.nome) + '</div><div class="sub">' + esc([i.doc ? doc(i.doc) : "", i.endereco].filter(Boolean).join(" · ")) + "</div></td><td>" + esc(i.tipo || "—") + "</td><td>" + esc(i.cidade || "—") + "</td><td>" + pills(i) + "</td></tr>";
    }).join("") + (L.length > S.lim ? '<tr><td colspan="7"><div style="display:flex;justify-content:center;padding:10px"><button type="button" class="btn ghost sm" id="b-mais">Mostrar mais ' + num(Math.min(200, L.length - S.lim)) + " de " + num(L.length - S.lim) + "</button></div></td></tr>" : "");
  $("#contagem").textContent = num(L.length) + (L.length === 1 ? " conta" : " contas");
}

// ---------- ficha ----------
function cp(rot, v, cls, pre) { var vazio = v == null || v === "" || (Array.isArray(v) && !v.length); return '<div class="cp ' + (cls || "c3") + '"><small>' + rot + '</small><div class="' + (vazio ? "vz" : "") + (pre ? " pre" : "") + '">' + (vazio ? "—" : Array.isArray(v) ? v.map(esc).join("<br>") : esc(v)) + "</div></div>"; }
function abrir(k) {
  var i = S.d && S.d.mapa[k]; if (!i) return;
  S.aberto = k; S.ficha = null; S.aba = "principal";
  $("#g-k").textContent = i.empresa + " · " + i.empresaNome + (i.particao ? " · partição " + i.particao : "");
  $("#g-t").textContent = i.conta + " · " + i.nome;
  $("#g-corpo").innerHTML = '<div class="carr">Lendo a conta no Moni…</div>';
  $("#fundo").classList.add("on"); $("#gav").classList.add("on");
  var meu = ++S.pedido;
  api("GET", "/api/moni-ficha/conta?codigo=" + i.codigo).then(function (f) { if (meu !== S.pedido) return; S.ficha = f; ficha(); })
    .catch(function (e) { if (meu === S.pedido) $("#g-corpo").innerHTML = '<div class="carr">' + esc(e.message) + '<div style="margin-top:12px"><button type="button" class="btn ghost sm" id="g-de-novo">Tentar de novo</button></div></div>'; });
}
function ficha() {
  var f = S.ficha, A = [["principal", "Principal"], ["alarme", "Alarme e setores", f.setores.length], ["prov", "Providências", f.providencias.length], ["usu", "Usuários", f.usuarios.length], ["com", "Comunicação", f.vias.length + f.dispositivos.length]];
  var h = '<div class="abas" role="tablist">' + A.map(function (a) { return '<button type="button" role="tab" data-aba="' + a[0] + '" aria-selected="' + (S.aba === a[0]) + '" class="' + (S.aba === a[0] ? "on" : "") + '">' + a[1] + (a[2] != null ? "<em>" + a[2] + "</em>" : "") + "</button>"; }).join("") + '</div><div class="painel">' + ({ principal: abaPrincipal, alarme: abaAlarme, prov: abaProv, usu: abaUsu, com: abaCom }[S.aba])(f) + '<div class="sub">Lido no Moni em ' + esc(quando(f.lidoEm)) + ". Senhas, palavra-chave e contrassenha não são mostradas.</div></div>";
  $("#g-corpo").innerHTML = h;
}
function abaPrincipal(f) {
  var p = f.principal;
  var st = (p.cancelada ? '<span class="st st-ca">Cancelada' + (p.canceladaEm ? " em " + esc(p.canceladaEm) : "") + "</span>" : '<span class="st st-at">Ativa</span>') + (p.suspensa ? '<span class="st st-su">Suspensa' + (p.suspensaEm ? " desde " + esc(p.suspensaEm) : "") + "</span>" : "") + (p.modoTeste ? '<span class="st st-mt">Em modo teste</span>' : "") + (p.cortesia ? '<span class="st st-co">Cortesia</span>' : "");
  return '<div>' + st + "</div>" +
    '<div class="form">' +
    cp("Código", p.conta, "c2") + cp("Partição", p.particao, "c2") + cp("Tipo", p.tipo, "c4") + cp("Cadastro", p.cadastro, "c4") +
    cp("Nome", p.nome, "c8") + cp("Km previsto", p.kmPrevisto, "c4") +
    cp("Razão social", p.razao, "c12") +
    cp("Endereço", p.endereco, "c10") + cp("Número", p.numero, "c2") +
    cp("Telefones", f.telefones, "c12") +
    cp("Complemento", p.complemento, "c4") + cp("Bairro", p.bairro, "c5") + cp("CEP", p.cep, "c3") +
    cp("Cidade", p.cidade, "c6") + cp("Região", p.regiao, "c6") +
    cp("RG", p.rg, "c3") + cp("CPF", p.cpf, "c3") + cp("CNPJ", p.cnpj, "c3") + cp("Inscrição estadual", p.ie, "c3") +
    cp("Empresa", p.empresaNome, "c6") + cp("Contato", p.contato, "c3") + cp("E-mail", p.email, "c3") +
    (p.informacoes ? cp("Informações", p.informacoes, "c12", true) : "") + (p.detalhes ? cp("Detalhes", p.detalhes, "c12", true) : "") +
    "</div>" + (p.mapa ? '<div><a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + p.mapa.lat + "," + p.mapa.lng + '">Ver no mapa</a></div>' : "");
}
function abaAlarme(f) {
  var a = f.alarme;
  var h = '<div class="estado"><div><small>Situação do alarme</small><b>' + (a.ligado == null ? "—" : a.ligado ? '<span class="st st-arm">Armado</span>' : '<span class="st st-des">Desarmado</span>') + "</b></div>" +
    "<div><small>Último evento</small><b>" + esc(a.ultimoEvento || "—") + "</b></div><div><small>Último arme/desarme</small><b>" + esc(a.ultimoArmeDesarme || "—") + "</b></div>" +
    "<div><small>Último disparo</small><b>" + esc(a.ultimoDisparo || "—") + "</b></div><div><small>Último teste automático</small><b>" + esc(a.ultimoTeste || "—") + "</b></div><div><small>Primeiro evento</small><b>" + esc(a.primeiroEvento || "—") + "</b></div></div>";
  h += '<div class="tit">Setores (' + f.setores.length + ')</div>' + (f.setores.length ? '<div class="tw" style="padding:0"><table class="tbl mini"><thead><tr><th style="width:80px">Setor</th><th>Descrição</th><th>Equipamento</th></tr></thead><tbody>' + f.setores.map(function (s) { return '<tr><td class="num" style="text-align:left"><b>' + s.setor + "</b></td><td>" + esc(s.descricao || "—") + "</td><td>" + esc(s.equipamento || "—") + "</td></tr>"; }).join("") + "</tbody></table></div>" : '<div class="aviso">Nenhum setor cadastrado.</div>');
  if (f.zonas.length) h += '<div class="tit">Zonas (' + f.zonas.length + ')</div><div class="tw" style="padding:0"><table class="tbl mini"><thead><tr><th style="width:80px">Zona</th><th>Descrição</th></tr></thead><tbody>' + f.zonas.map(function (z) { return "<tr><td><b>" + z.codigo + "</b></td><td>" + esc(z.descricao || "—") + "</td></tr>"; }).join("") + "</tbody></table></div>";
  return h;
}
function abaProv(f) {
  if (!f.providencias.length) return '<div class="aviso">Nenhuma providência cadastrada.</div>';
  return '<div class="tw" style="padding:0"><table class="tbl mini"><thead><tr><th style="width:40px">#</th><th>Nome</th><th>Telefone</th><th>Celular</th><th>E-mail / local</th><th>Observação</th></tr></thead><tbody>' +
    f.providencias.map(function (p, n) { return "<tr><td>" + (n + 1) + "</td><td><b>" + esc(p.nome || "—") + "</b></td><td>" + esc(p.telefone || "—") + "</td><td>" + esc(p.celular || "—") + "</td><td>" + esc([p.email, p.local].filter(Boolean).join(" · ") || "—") + '</td><td class="sub">' + esc(p.obs || "") + "</td></tr>"; }).join("") + "</tbody></table></div>";
}
function abaUsu(f) {
  if (!f.usuarios.length) return '<div class="aviso">Nenhum usuário do alarme cadastrado.</div>';
  return '<div class="tw" style="padding:0"><table class="tbl mini"><thead><tr><th style="width:70px">Nº</th><th>Nome</th><th>Telefone</th><th>Celular</th><th>Observação</th></tr></thead><tbody>' +
    f.usuarios.map(function (u) { return "<tr><td><b>" + u.numero + "</b></td><td>" + esc(u.nome || "—") + "</td><td>" + esc(u.telefone || "—") + "</td><td>" + esc(u.celular || "—") + '</td><td class="sub">' + esc(u.obs || "") + "</td></tr>"; }).join("") + "</tbody></table></div>";
}
function abaCom(f) {
  var p = f.principal;
  var h = '<div class="form">' + cp("Código da central", p.central, "c4") + cp("SIM card", p.simcard, "c4") + cp("Telefone do painel", p.fonePainel, "c4") + "</div>";
  h += '<div class="tit">Vias de comunicação (' + f.vias.length + ')</div>' + (f.vias.length ? '<div class="tw" style="padding:0"><table class="tbl mini"><thead><tr><th>Via</th><th>Origem</th><th>Receptor</th><th>Tipo de conexão</th><th>Último evento</th></tr></thead><tbody>' + f.vias.map(function (v) { return "<tr><td><b>" + v.codigo + "</b></td><td>" + esc(v.origem == null ? "—" : v.origem) + "</td><td>" + esc(v.receptor == null ? "—" : v.receptor) + "</td><td>" + esc(v.tipo == null ? "—" : v.tipo) + "</td><td>" + esc(v.ultimoEvento || "—") + "</td></tr>"; }).join("") + "</tbody></table></div>" : '<div class="aviso">Nenhuma via de comunicação.</div>');
  if (f.dispositivos.length) h += '<div class="tit">Dispositivos de conexão (' + f.dispositivos.length + ')</div><div class="tw" style="padding:0"><table class="tbl mini"><thead><tr><th>Código</th><th>Descrição</th><th>IP</th><th>Status</th></tr></thead><tbody>' + f.dispositivos.map(function (d) { return "<tr><td><b>" + d.codigo + "</b></td><td>" + esc(d.descricao || "—") + "</td><td>" + esc(d.ip || "—") + "</td><td>" + esc(d.status == null ? "—" : d.status) + "</td></tr>"; }).join("") + "</tbody></table></div>";
  return h;
}
function fechar() { S.aberto = null; S.pedido++; $("#fundo").classList.remove("on"); $("#gav").classList.remove("on"); }

// ---------- eventos ----------
$("#q").oninput = function () { S.q = this.value; S.lim = 200; clearTimeout(S.tq); S.tq = setTimeout(desenhar, 180); };
$("#emp").onchange = function () { S.emp = this.value; S.lim = 200; desenhar(); };
$("#chips").onclick = function (e) { var b = e.target.closest("[data-st]"); if (!b) return; S.st = b.dataset.st; S.lim = 200; desenhar(); };
$("#tb").onclick = function (e) {
  if (e.target.closest("#b-mais")) { S.lim += 200; desenhar(); return; }
  var tr = e.target.closest("tr[data-k]"); if (tr) abrir(tr.dataset.k);
};
$("#tb").onkeydown = function (e) { if (e.key !== "Enter") return; var tr = e.target.closest("tr[data-k]"); if (tr) abrir(tr.dataset.k); };
$("#g-corpo").onclick = function (e) {
  var b = e.target.closest("[data-aba]"); if (b) { S.aba = b.dataset.aba; ficha(); return; }
  if (e.target.closest("#g-de-novo") && S.aberto) abrir(S.aberto);
};
$("#g-x").onclick = fechar; $("#fundo").onclick = fechar;
document.addEventListener("keydown", function (e) { if (e.key === "Escape" && S.aberto) fechar(); });
$("#b-sync").onclick = function () {
  var b = this, txt = b.innerHTML; b.disabled = true; b.textContent = "Lendo o Moni…";
  api("POST", "/api/moni-ficha/sincronizar").then(function (r) { toast(num(r.contas) + " contas de " + num(r.empresas) + " empresas atualizadas."); return carregar(); })
    .catch(function (e) { toast(e.message); }).then(function () { b.disabled = false; b.innerHTML = txt; });
};

carregar();
