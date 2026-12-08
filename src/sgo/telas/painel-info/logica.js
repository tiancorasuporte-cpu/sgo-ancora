/* Painel de informações: a líder monta recados (texto, imagem, vídeo), escolhe os displays e dá o play em cada um. */

"use strict";
var $ = function (s) { return document.querySelector(s); };
var S = { d: null, disp: null, ed: null, enviando: null };
try { S.disp = Number(localStorage.getItem("sgo-painel-disp")) || null; } catch (e) {}
var CORES = [["amarelo", "#FFD200"], ["preto", "#141414"], ["branco", "#FFFFFF"], ["vermelho", "#B3261E"], ["azul", "#1D3F6E"], ["verde", "#1E6B34"]];
var NOME_TIPO = { texto: "Texto", imagem: "Imagem", video: "Vídeo", dashboard: "Dashboard" };
function nomeDash(id) { var x = ((S.d && S.d.dashboards) || []).filter(function (d) { return d.id === id; })[0]; return x ? x.nome : id || ""; }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function quando(s) { if (!s) return ""; var d = new Date(s); return d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }
function dataBR(s) { if (!s) return ""; var p = String(s).split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
function hoje() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
function mb(n) { return (n / 1048576).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " MB"; }
function toast(t) { var e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.remove("on"); }, 3600); }
function api(m, u, b) {
  return fetch(u, { method: m, credentials: "same-origin", headers: { "content-type": "application/json", "x-sgo": "1" }, body: b ? JSON.stringify(b) : undefined }).then(function (r) {
    if (r.status === 401) { (window.top || window).location.href = "/login"; throw new Error("Sessão expirada"); }
    return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.erro || "Erro " + r.status); return d; });
  });
}
function arq(id) { return "/painel-display/arquivo/" + id; }
function cur() { var L = S.d ? S.d.displays : []; return L.filter(function (x) { return x.id === S.disp; })[0] || L[0] || null; }
function nomeDisp(id) { var x = (S.d ? S.d.displays : []).filter(function (d) { return d.id === id; })[0]; return x ? x.nome : ""; }
// Abrir display: link comum de nova aba (target), sem window.open — a aba atual nunca sai do lugar.
function linkDisplay(id, txt, cls) { return '<a class="' + cls + '" href="/painel-display?d=' + id + '" target="_blank" rel="noopener">' + txt + "</a>"; }

// ---------- miniatura 16:9 (mesmo visual do display) ----------
function mini(s, video) {
  if (s.tipo === "dashboard") {
    // no editor: o dashboard de verdade, reduzido; na lista: só a etiqueta (não abre um dashboard por recado)
    if (video && s.dash) return '<iframe title="Prévia do dashboard" src="/tv?s=' + encodeURIComponent(s.dash) + '&embed=1" style="position:absolute;left:0;top:0;width:400%;height:400%;border:0;transform:scale(.25);transform-origin:0 0;pointer-events:none"></iframe>';
    return '<div style="position:absolute;inset:0;background:#0E0E0F;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font:600 13px Inter,sans-serif">' +
      '<svg width="46" height="30" viewBox="0 0 46 30" aria-hidden="true"><rect x="2" y="14" width="6" height="16" rx="2" fill="#4C86DB"/><rect x="10" y="6" width="6" height="24" rx="2" fill="#B88F00"/><rect x="20" y="10" width="6" height="20" rx="2" fill="#4C86DB"/><rect x="28" y="2" width="6" height="28" rx="2" fill="#B88F00"/><rect x="38" y="12" width="6" height="18" rx="2" fill="#4C86DB"/></svg>' +
      '<span style="color:#FFD200;text-transform:uppercase;letter-spacing:.08em;font-size:11px">Dashboard</span><span>' + esc(nomeDash(s.dash) || "Escolha o setor") + "</span></div>";
  }
  if (s.tipo === "texto") return '<div class="tx c-' + esc(s.cor || "amarelo") + '"><div class="fx"></div>' + (s.titulo ? "<h3>" + esc(s.titulo) + "</h3>" : "") + (s.texto ? "<p>" + esc(s.texto) + "</p>" : "") + (!s.titulo && !s.texto ? '<p style="opacity:.6">Escreva o recado…</p>' : "") + "</div>";
  var leg = s.titulo || s.texto ? '<div class="leg">' + (s.titulo ? "<b>" + esc(s.titulo) + "</b>" : "") + (s.texto ? "<span>" + esc(s.texto) + "</span>" : "") + "</div>" : "";
  if (!s.arquivoId) return '<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#9a9a94;font:600 13px Inter,sans-serif">' + (s.tipo === "video" ? "Envie o vídeo" : "Envie a imagem") + "</div>" + leg;
  return (s.tipo === "imagem" ? '<img alt="" src="' + arq(s.arquivoId) + '">' : '<video muted playsinline preload="metadata" ' + (video ? "controls " : "") + 'src="' + arq(s.arquivoId) + '#t=0.5"></video>') + leg;
}

// ---------- dados ----------
function carregar() {
  return api("GET", "/api/painel-info").then(function (d) { S.d = d; if (!cur()) S.disp = null; else S.disp = cur().id; desenhar(); }).catch(function (e) { $("#grade").innerHTML = '<div class="vz">' + esc(e.message) + "</div>"; });
}
function desenhar() {
  var d = S.d, e = cur(); if (!e) return;
  $("#disps").innerHTML = d.displays.map(function (x) { return '<button type="button" role="tab" data-d="' + x.id + '" aria-selected="' + (x.id === e.id) + '" class="' + (x.id === e.id ? "on" : "") + '"><i class="' + (x.transmitindo ? "on" : "") + '"></i>' + esc(x.nome) + "</button>"; }).join("");
  var meus = d.slides.filter(function (s) { return s.displays.indexOf(e.id) >= 0; }), ativos = meus.filter(function (s) { return s.ativo; }).length;
  $("#ar").innerHTML = "<div>" +
    '<div style="font:800 20px \'Barlow Semi Condensed\',sans-serif;text-transform:uppercase;margin-bottom:6px">Display ' + esc(e.nome) + "</div>" +
    (e.transmitindo ? '<span class="st on"><i></i>Transmitindo</span>' : '<span class="st off"><i></i>Parado</span>') +
    '<div class="inf">' + (e.transmitindo ? "<b>" + e.qtdNoAr + (e.qtdNoAr === 1 ? " recado" : " recados") + " no ar</b> desde " + esc(quando(e.publicadoEm)) + (e.publicadoPor ? " · play por " + esc(e.publicadoPor) : "") : "Este display mostra a tela de espera.") +
    "<br>" + (e.displayOnline ? "Display conectado agora." : e.displayVistoEm ? "Display visto pela última vez em " + esc(quando(e.displayVistoEm)) + "." : "Nenhum computador abriu este display ainda.") + "</div>" +
    (e.transmitindo && e.mudouDesdePlay ? '<span class="mud">Há mudanças que ainda não estão neste display. Dê o play para atualizar.</span>' : "") + "</div>" +
    '<div class="acoes">' +
    (e.transmitindo ? (e.mudouDesdePlay ? '<button type="button" class="btn play" id="b-play">▶ Atualizar o display</button>' : "") + '<button type="button" class="btn parar" id="b-parar">■ Parar transmissão</button>'
      : '<button type="button" class="btn play" id="b-play"' + (ativos ? "" : " disabled") + ">▶ Transmitir (play)</button>") +
    linkDisplay(e.id, "Abrir display", "btn ghost") + '<button type="button" class="btn ghost" id="b-link">Link sem login</button></div>';
  if ($("#b-play")) $("#b-play").onclick = function () {
    var b = this; b.disabled = true;
    api("POST", "/api/painel-info/play", { display: e.id }).then(function (r) { toast(r.nome + ": " + r.slides + (r.slides === 1 ? " recado" : " recados") + " no ar. O display atualiza em até 15 segundos."); return carregar(); }).catch(function (er) { toast(er.message); b.disabled = false; });
  };
  if ($("#b-parar")) $("#b-parar").onclick = function () {
    if (!confirm("Parar a transmissão do display " + e.nome + "? Ele passa a mostrar a tela de espera.")) return;
    api("POST", "/api/painel-info/parar", { display: e.id }).then(function () { toast("Transmissão parada em " + e.nome + "."); return carregar(); }).catch(function (er) { toast(er.message); });
  };
  $("#b-link").onclick = abrirLink;
  var noAr = {}; (e.noAr || []).forEach(function (id) { noAr[id] = 1; });
  var h = hoje();
  $("#grade").innerHTML = meus.length ? meus.map(function (s, i) {
    var venc = s.fim && s.fim < h, agd = s.inicio && s.inicio > h;
    var outros = s.displays.filter(function (x) { return x !== e.id; }).map(nomeDisp).filter(Boolean);
    return '<article class="sl' + (s.ativo ? "" : " off") + '" data-id="' + s.id + '"><div class="tb"><div class="mini">' + mini(s) + '</div><span class="pos">' + (i + 1) + "</span>" + (e.transmitindo && noAr[s.id] ? '<span class="noar">no ar</span>' : "") + "</div>" +
      '<div class="cp"><div class="t">' + esc(s.tipo === "dashboard" ? "Dashboard · " + nomeDash(s.dash) : s.titulo || (s.texto ? s.texto.split("\n")[0] : "") || NOME_TIPO[s.tipo]) + "</div><div>" +
      '<span class="tag">' + NOME_TIPO[s.tipo] + "</span>" + (s.tipo === "video" ? '<span class="tag">' + (s.som ? "com som" : "sem som") + "</span>" : '<span class="tag">' + s.duracao + " s</span>") +
      (s.ativo ? "" : '<span class="tag">desativado</span>') + (venc ? '<span class="tag venc">venceu ' + dataBR(s.fim) + "</span>" : s.fim ? '<span class="tag">até ' + dataBR(s.fim) + "</span>" : "") + (agd ? '<span class="tag agd">a partir de ' + dataBR(s.inicio) + "</span>" : "") +
      "</div>" + (outros.length ? '<div class="ds">Também em: ' + esc(outros.join(", ")) + "</div>" : "") + '<div class="sub">' + (s.atualizadoPor ? "Por " + esc(s.atualizadoPor) + " · " : "") + esc(quando(s.atualizadoEm)) + "</div></div>" +
      '<div class="ac"><button type="button" class="btn ghost sm" data-a="sobe" aria-label="Subir" title="Passar antes"' + (i === 0 ? " disabled" : "") + '>↑</button><button type="button" class="btn ghost sm" data-a="desce" aria-label="Descer" title="Passar depois"' + (i === meus.length - 1 ? " disabled" : "") + '>↓</button>' +
      '<button type="button" class="btn ghost sm" data-a="edit">Editar</button><button type="button" class="btn ghost sm" data-a="ativo">' + (s.ativo ? "Desativar" : "Ativar") + '</button><button type="button" class="btn danger sm" data-a="del">Excluir</button></div></article>';
  }).join("") : '<div class="vz" style="grid-column:1/-1">Nenhum recado no display <b>' + esc(e.nome) + "</b>. Comece com <b>+ Recado de texto</b>, <b>+ Imagem</b>, <b>+ Vídeo</b> ou <b>+ Dashboard</b>.</div>";
}

// ---------- editor ----------
function abrirEd(tipo, s) {
  var e = cur();
  S.ed = s ? JSON.parse(JSON.stringify(s)) : { id: 0, tipo: tipo, titulo: "", texto: "", arquivoId: null, dash: tipo === "dashboard" ? ((S.d.dashboards || [])[0] || {}).id || "" : null, cor: "amarelo", duracao: tipo === "dashboard" ? 30 : 15, som: false, ativo: true, inicio: null, fim: null, displays: e ? [e.id] : [] };
  $("#me-t").textContent = s ? "Editar recado" : "Novo recado";
  $("#me-tit").value = S.ed.titulo; $("#me-txt").value = S.ed.texto; $("#me-dur").value = S.ed.duracao; $("#me-som").checked = !!S.ed.som;
  $("#me-ini").value = S.ed.inicio || ""; $("#me-fim").value = S.ed.fim || ""; $("#me-arq").value = "";
  $("#me-err").style.display = "none"; $("#me-prog").hidden = true;
  $("#me-cores").innerHTML = CORES.map(function (c) { return '<button type="button" role="radio" class="cor" data-c="' + c[0] + '" style="background:' + c[1] + '" aria-label="' + c[0] + '"></button>'; }).join("");
  $("#me-dash").innerHTML = (S.d.dashboards || []).map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.nome) + "</option>"; }).join("");
  $("#me-disp").innerHTML = S.d.displays.map(function (x) { return '<label><input type="checkbox" data-dsp="' + x.id + '"' + (S.ed.displays.indexOf(x.id) >= 0 ? " checked" : "") + "> " + esc(x.nome) + "</label>"; }).join("");
  edTipo();
  $("#med").classList.add("on");
  setTimeout(function () { (S.ed.tipo === "texto" ? $("#me-tit") : S.ed.tipo === "dashboard" ? $("#me-dash") : $("#me-drop")).focus(); }, 60);
}
function edTipo() {
  var t = S.ed.tipo, l = S.d.limites;
  document.querySelectorAll("#me-tipo [data-t]").forEach(function (b) { b.classList.toggle("on", b.dataset.t === t); b.disabled = !!S.ed.id && b.dataset.t !== t; });
  $("#me-arq-f").style.display = t === "texto" || t === "dashboard" ? "none" : "";
  $("#me-dash-f").style.display = t === "dashboard" ? "" : "none";
  $("#me-tit-f").style.display = $("#me-txt-f").style.display = t === "dashboard" ? "none" : "";
  if (t === "dashboard") { if (!S.ed.dash) S.ed.dash = ((S.d.dashboards || [])[0] || {}).id || ""; $("#me-dash").value = S.ed.dash; $("#me-dash-abrir").href = "/tv?s=" + encodeURIComponent(S.ed.dash); }
  $("#me-cor-f").style.display = t === "texto" ? "" : "none";
  $("#me-dur-f").style.display = t === "video" ? "none" : "";
  $("#me-som-f").style.display = t === "video" ? "" : "none";
  $("#me-arq-l").textContent = t === "video" ? "Vídeo" : "Imagem";
  $("#me-arq").accept = t === "video" ? "video/mp4,video/webm,video/quicktime" : "image/jpeg,image/png,image/webp,image/gif";
  $("#me-arq-lim").textContent = t === "video" ? "MP4, WEBM ou MOV · até " + l.videoMb + " MB · passa inteiro e vai para o próximo" : "JPG, PNG, WEBP ou GIF · até " + l.imagemMb + " MB";
  $("#me-arq-txt").textContent = S.ed.arquivoId ? (S.ed.arquivoNome ? S.ed.arquivoNome : "Arquivo enviado") + " · clique para trocar" : "Clique para escolher o arquivo";
  $("#me-tit-l").textContent = t === "texto" ? "Título" : "Título na legenda (opcional)";
  $("#me-txt-l").textContent = t === "texto" ? "Recado" : "Texto da legenda (opcional)";
  document.querySelectorAll("#me-cores .cor").forEach(function (b) { var on = b.dataset.c === S.ed.cor; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
  prever();
}
function prever() {
  var s = S.ed; s.titulo = $("#me-tit").value; s.texto = $("#me-txt").value;
  // o dashboard só recarrega a prévia quando troca de setor (não a cada tecla no tempo)
  var chave = s.tipo === "dashboard" ? "dash:" + s.dash : "";
  if (!chave || $("#me-prev").dataset.k !== chave) $("#me-prev").innerHTML = mini(s, true);
  $("#me-prev").dataset.k = chave;
  if (s.tipo === "dashboard") { $("#me-prev-info").textContent = "Fica " + (Number($("#me-dur").value) || 30) + " segundos na tela e se atualiza sozinho. Se for o único recado, fica direto."; return; }
  $("#me-prev-info").textContent = s.tipo === "video" ? "O vídeo passa inteiro" + (s.som ? ", com som." : ", sem som.") : "Fica " + (Number($("#me-dur").value) || 15) + " segundos na tela.";
  var v = $("#me-prev video");
  if (v) v.onloadedmetadata = function () { if (isFinite(v.duration)) $("#me-prev-info").textContent = "Vídeo de " + Math.round(v.duration) + " segundos" + (s.som ? ", com som." : ", sem som."); };
}
function erroEd(m) { var e = $("#me-err"); e.textContent = m; e.style.display = m ? "block" : "none"; }
function enviarArquivo(f) {
  var t = S.ed.tipo, l = S.d.limites, lim = (t === "video" ? l.videoMb : l.imagemMb) * 1048576;
  if (t === "video" ? !/^video\//.test(f.type) : !/^image\//.test(f.type)) { erroEd(t === "video" ? "Escolha um arquivo de vídeo." : "Escolha um arquivo de imagem."); return; }
  if (f.size > lim) { erroEd("Arquivo de " + mb(f.size) + ". O máximo é " + mb(lim) + "."); return; }
  erroEd("");
  var x = new XMLHttpRequest(); S.enviando = x;
  $("#me-prog").hidden = false; $("#me-prog i").style.width = "0";
  $("#me-arq-txt").textContent = "Enviando " + f.name + "…"; $("#me-ok").disabled = true;
  x.open("POST", "/api/painel-info/arquivo");
  x.setRequestHeader("content-type", f.type); x.setRequestHeader("x-nome", encodeURIComponent(f.name)); x.setRequestHeader("x-sgo", "1");
  x.upload.onprogress = function (e) { if (e.lengthComputable) $("#me-prog i").style.width = Math.round(e.loaded / e.total * 100) + "%"; };
  x.onload = function () {
    S.enviando = null; $("#me-ok").disabled = false;
    var d = {}; try { d = JSON.parse(x.responseText); } catch (er) {}
    if (x.status !== 200) { erroEd(d.erro || "Falha ao enviar (" + x.status + ")."); $("#me-prog").hidden = true; edTipo(); return; }
    S.ed.arquivoId = d.id; S.ed.arquivoNome = d.nome; $("#me-prog i").style.width = "100%";
    setTimeout(function () { $("#me-prog").hidden = true; }, 600); edTipo();
  };
  x.onerror = function () { S.enviando = null; $("#me-ok").disabled = false; erroEd("Falha de conexão ao enviar."); $("#me-prog").hidden = true; edTipo(); };
  x.send(f);
}
function salvarEd() {
  var s = S.ed;
  if (S.enviando) { erroEd("Espere terminar o envio do arquivo."); return; }
  s.titulo = $("#me-tit").value.trim(); s.texto = $("#me-txt").value.trim();
  if (s.tipo === "dashboard") { s.titulo = ""; s.texto = ""; s.arquivoId = null; s.dash = $("#me-dash").value; if (!s.dash) { erroEd("Escolha o setor do dashboard."); return; } }
  s.duracao = Number($("#me-dur").value) || 15; s.som = $("#me-som").checked;
  s.inicio = $("#me-ini").value || null; s.fim = $("#me-fim").value || null;
  s.displays = [].slice.call(document.querySelectorAll("#me-disp [data-dsp]")).filter(function (c) { return c.checked; }).map(function (c) { return Number(c.dataset.dsp); });
  if (!s.displays.length) { erroEd("Marque em qual display o recado aparece."); return; }
  $("#me-ok").disabled = true;
  api("POST", "/api/painel-info/slide", s).then(function () {
    var vivos = s.displays.map(function (id) { return S.d.displays.filter(function (x) { return x.id === id && x.transmitindo; })[0]; }).filter(Boolean);
    fecharEd(); toast(vivos.length ? "Recado salvo. Dê o play em " + vivos.map(function (x) { return x.nome; }).join(" e ") + " para atualizar." : "Recado salvo."); return carregar();
  }).catch(function (e) { erroEd(e.message); }).then(function () { $("#me-ok").disabled = false; });
}
function fecharEd() { if (S.enviando) { S.enviando.abort(); S.enviando = null; } $("#med").classList.remove("on"); }
function abrirLink() { var e = cur(); $("#ml-t").textContent = "Link sem login · " + e.nome; $("#ml-url").textContent = e.linkSemLogin; $("#mlk").classList.add("on"); }

// ---------- displays ----------
function abrirGd() { desenharGd(); $("#mgd").classList.add("on"); setTimeout(function () { $("#mg-novo").focus(); }, 60); }
function desenharGd() {
  $("#mg-lista").innerHTML = S.d.displays.map(function (x) {
    return '<div class="it-d" data-d="' + x.id + '"><label for="mg-n-' + x.id + '" style="position:absolute;width:1px;height:1px;overflow:hidden">Nome do display</label><input id="mg-n-' + x.id + '" class="field" maxlength="60" value="' + esc(x.nome) + '">' +
      '<button type="button" class="btn ghost sm" data-g="salvar">Renomear</button>' + linkDisplay(x.id, "Abrir", "btn ghost sm") +
      (S.d.displays.length > 1 ? '<button type="button" class="btn danger sm" data-g="excluir">Excluir</button>' : "") + "</div>";
  }).join("");
}

// ---------- eventos ----------
$("#disps").onclick = function (e) { var b = e.target.closest("[data-d]"); if (!b) return; S.disp = Number(b.dataset.d); try { localStorage.setItem("sgo-painel-disp", S.disp); } catch (er) {} desenhar(); };
$("#b-gdisp").onclick = abrirGd;
document.querySelector(".novos").onclick = function (e) { var b = e.target.closest("[data-novo]"); if (b && S.d) abrirEd(b.dataset.novo); };
$("#grade").onclick = function (e) {
  var b = e.target.closest("[data-a]"); if (!b) return;
  var c = cur(), L = S.d.slides.filter(function (s) { return s.displays.indexOf(c.id) >= 0; });
  var id = Number(b.closest("[data-id]").dataset.id), i = L.findIndex(function (s) { return s.id === id; }), s = L[i];
  var a = b.dataset.a;
  if (a === "edit") { abrirEd(s.tipo, s); return; }
  if (a === "ativo") { api("POST", "/api/painel-info/ativo", { id: id, ativo: !s.ativo }).then(carregar).catch(function (er) { toast(er.message); }); return; }
  if (a === "del") {
    var outros = s.displays.filter(function (x) { return x !== c.id; }).map(nomeDisp).filter(Boolean);
    if (confirm("Excluir este recado?" + (outros.length ? " Ele sai também de: " + outros.join(", ") + "." : "") + " Nos displays que estão no ar, ele sai no próximo play.")) api("POST", "/api/painel-info/excluir", { id: id }).then(function () { toast("Recado excluído."); return carregar(); }).catch(function (er) { toast(er.message); });
    return;
  }
  // ordem: troca com o vizinho dentro deste display, mantendo a ordem geral
  var j = a === "sobe" ? i - 1 : i + 1; if (j < 0 || j >= L.length) return;
  var todos = S.d.slides.map(function (x) { return x.id; }), p1 = todos.indexOf(id), p2 = todos.indexOf(L[j].id);
  todos[p1] = L[j].id; todos[p2] = id;
  api("POST", "/api/painel-info/ordem", { ids: todos }).then(carregar).catch(function (er) { toast(er.message); });
};
$("#me-tipo").onclick = function (e) { var b = e.target.closest("[data-t]"); if (!b || b.disabled) return; S.ed.tipo = b.dataset.t; if (S.ed.tipo === "texto" || S.ed.tipo === "dashboard") S.ed.arquivoId = null; if (S.ed.tipo === "dashboard" && S.ed.duracao === 15) $("#me-dur").value = S.ed.duracao = 30; edTipo(); };
$("#me-dash").onchange = function () { S.ed.dash = this.value; edTipo(); };
$("#me-cores").onclick = function (e) { var b = e.target.closest("[data-c]"); if (!b) return; S.ed.cor = b.dataset.c; edTipo(); };
$("#me-tit").oninput = prever; $("#me-txt").oninput = prever; $("#me-dur").oninput = prever; $("#me-som").onchange = function () { S.ed.som = this.checked; prever(); };
$("#me-arq").onchange = function () { if (this.files && this.files[0]) enviarArquivo(this.files[0]); };
$("#me-drop").onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#me-arq").click(); } };
$("#me-drop").setAttribute("tabindex", "0");
$("#me-ok").onclick = salvarEd; $("#me-canc").onclick = fecharEd; $("#me-x").onclick = fecharEd;
$("#med").onclick = function (e) { if (e.target === $("#med")) fecharEd(); };
$("#ml-x").onclick = function () { $("#mlk").classList.remove("on"); };
$("#mlk").onclick = function (e) { if (e.target === $("#mlk")) $("#mlk").classList.remove("on"); };
$("#ml-copiar").onclick = function () {
  var t = cur().linkSemLogin;
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast("Link copiado."); }).catch(function () { toast("Copie o link mostrado na tela."); });
};
$("#ml-novo").onclick = function () {
  var e = cur();
  if (!confirm("Gerar um novo link para " + e.nome + "? Os computadores abertos pelo link antigo param de funcionar até abrir o novo.")) return;
  api("POST", "/api/painel-info/novo-link", { display: e.id }).then(carregar).then(function () { $("#ml-url").textContent = cur().linkSemLogin; toast("Novo link gerado."); }).catch(function (er) { toast(er.message); });
};
$("#mg-x").onclick = function () { $("#mgd").classList.remove("on"); };
$("#mgd").onclick = function (e) { if (e.target === $("#mgd")) $("#mgd").classList.remove("on"); };
$("#mg-add").onclick = function () {
  var n = $("#mg-novo").value.trim(); if (!n) { $("#mg-novo").focus(); return; }
  api("POST", "/api/painel-info/display", { nome: n }).then(function (r) { $("#mg-novo").value = ""; S.disp = r.id; toast("Display " + n + " criado."); return carregar(); }).then(desenharGd).catch(function (er) { toast(er.message); });
};
$("#mg-novo").onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); $("#mg-add").onclick(); } };
$("#mg-lista").onclick = function (e) {
  var b = e.target.closest("[data-g]"); if (!b) return;
  var id = Number(b.closest("[data-d]").dataset.d), nome = nomeDisp(id);
  if (b.dataset.g === "salvar") { var n = $("#mg-n-" + id).value.trim(); api("POST", "/api/painel-info/display", { display: id, nome: n }).then(function () { toast("Display renomeado."); return carregar(); }).then(desenharGd).catch(function (er) { toast(er.message); }); return; }
  if (b.dataset.g === "excluir" && confirm("Excluir o display " + nome + "? Os recados dele continuam nos outros displays em que estiverem; os que eram só dele ficam sem display.")) {
    api("POST", "/api/painel-info/display-excluir", { display: id }).then(function () { toast("Display excluído."); return carregar(); }).then(desenharGd).catch(function (er) { toast(er.message); });
  }
};
document.addEventListener("keydown", function (e) {
  if (e.key !== "Escape") return;
  if ($("#mlk").classList.contains("on")) $("#mlk").classList.remove("on");
  else if ($("#mgd").classList.contains("on")) $("#mgd").classList.remove("on");
  else if ($("#med").classList.contains("on")) fecharEd();
});
// estado dos displays (conectado / mudanças) a cada 20 s
setInterval(function () { if (!$("#med").classList.contains("on") && !$("#mgd").classList.contains("on")) api("GET", "/api/painel-info").then(function (d) { S.d = d; desenhar(); }).catch(function () {}); }, 20000);

carregar();
