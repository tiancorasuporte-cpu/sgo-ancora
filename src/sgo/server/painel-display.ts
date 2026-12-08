/**
 * SGO Âncora — página do display do Painel de informações (tela cheia no computador do monitoramento).
 * Roda sozinha: busca a versão publicada a cada 15 s e passa os slides (texto, imagem, vídeo).
 */
export const PAINEL_DISPLAY_HTML = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#141414">
<link rel="icon" href="/img/logo-ancora.png"><title>Painel de informações · Âncora Segurança</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@700;800&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}html,body{margin:0;height:100%;background:#0b0b0b;color:#fff;font-family:Inter,system-ui,sans-serif;overflow:hidden}
body.semcursor{cursor:none}
#palco{position:fixed;left:0;top:0;right:0;bottom:7vh;overflow:hidden;background:#0b0b0b}
.sl{position:absolute;inset:0;opacity:0;transition:opacity .7s ease;display:flex}
.sl.on{opacity:1}
.tx{flex-direction:column;justify-content:center;padding:5vh 7vw;gap:3vh}
.tx h1{margin:0;font:800 clamp(40px,7vw,150px)/1.02 'Barlow Semi Condensed',sans-serif;text-transform:uppercase;letter-spacing:.5px;overflow-wrap:anywhere}
.tx p{margin:0;font:500 clamp(22px,3.3vw,72px)/1.3 Inter,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere}
.tx .faixa{width:14vw;height:1.2vh;border-radius:99px}
.c-amarelo{background:#FFD200;color:#141414}.c-amarelo .faixa{background:#141414}
.c-preto{background:#141414;color:#fff}.c-preto h1{color:#FFD200}.c-preto .faixa{background:#FFD200}
.c-branco{background:#fff;color:#141414}.c-branco .faixa{background:#FFD200}
.c-vermelho{background:#B3261E;color:#fff}.c-vermelho .faixa{background:#fff}
.c-azul{background:#1D3F6E;color:#fff}.c-azul .faixa{background:#FFD200}
.c-verde{background:#1E6B34;color:#fff}.c-verde .faixa{background:#FFD200}
.md{background:#000;align-items:center;justify-content:center}
.md img,.md video{width:100%;height:100%;object-fit:contain;display:block}
.db{background:#0E0E0F}.db iframe{border:0;width:100%;height:100%;display:block}
.leg{position:absolute;left:0;right:0;bottom:0;padding:2.2vh 4vw 2.6vh;background:linear-gradient(transparent,#000000d9 35%);}
.leg b{display:block;font:800 clamp(26px,3.6vw,80px)/1.05 'Barlow Semi Condensed',sans-serif;text-transform:uppercase;color:#FFD200}
.leg span{display:block;font:500 clamp(18px,2vw,44px)/1.3 Inter,sans-serif;white-space:pre-wrap}
#rodape{position:fixed;left:0;right:0;bottom:0;height:7vh;background:#141414;border-top:.5vh solid #FFD200;display:flex;align-items:center;gap:1.6vw;padding:0 2.4vw}
#rodape img{height:4.6vh;width:auto}
#rodape .emp{font:800 clamp(14px,1.9vh,30px) 'Barlow Semi Condensed',sans-serif;text-transform:uppercase;letter-spacing:.5px}
#rodape .emp small{display:block;font:500 clamp(10px,1.3vh,20px) Inter,sans-serif;color:#bdbdb5;text-transform:none;letter-spacing:0}
#pontos{flex:1;display:flex;justify-content:center;gap:.6vw}
#pontos i{width:1.1vh;height:1.1vh;border-radius:50%;background:#ffffff40}#pontos i.on{background:#FFD200}
#rel{text-align:right;font:700 clamp(18px,3.4vh,56px) Inter,sans-serif;font-variant-numeric:tabular-nums;line-height:1}
#rel small{display:block;font:500 clamp(10px,1.4vh,22px) Inter,sans-serif;color:#bdbdb5;margin-top:.3vh}
#espera{position:fixed;inset:0 0 7vh 0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:3vh;background:radial-gradient(circle at 50% 40%,#2a2a2a,#0b0b0b 70%)}
#espera.on{display:flex}#espera img{height:18vh}
#espera .h{font:800 clamp(60px,15vh,260px) Inter,sans-serif;font-variant-numeric:tabular-nums;line-height:1}
#espera .t{font:600 clamp(16px,2.6vh,40px) Inter,sans-serif;color:#bdbdb5;text-align:center;padding:0 6vw}
#tela{position:fixed;right:2vw;bottom:9vh;z-index:5;font:700 16px Inter,sans-serif;background:#FFD200;color:#141414;border:0;border-radius:10px;padding:12px 18px;cursor:pointer;box-shadow:0 8px 30px #0008;transition:opacity .3s}
#tela.some{opacity:0;pointer-events:none}
#tela:focus-visible{outline:3px solid #fff;outline-offset:3px}
</style></head>
<body>
<div id="palco" aria-live="polite"></div>
<div id="espera" class="on"><img src="/img/logo-ancora.png" alt=""><div class="h" id="esp-h">--:--</div><div class="t" id="esp-t">Carregando o painel…</div></div>
<div id="rodape"><img src="/img/logo-ancora.png" alt="Âncora Segurança"><div class="emp">Âncora Segurança<small id="nome-disp">Painel de informações</small></div><div id="pontos" aria-hidden="true"></div><div id="rel"><span id="rel-h">--:--</span><small id="rel-d"></small></div></div>
<button type="button" id="tela">Tela cheia (F)</button>
<script>
(function () {
  "use strict";
  var Q = new URLSearchParams(location.search), T = Q.get("t") || "", D = Q.get("d") || "";
  function u(p) { var q = T ? "t=" + encodeURIComponent(T) : D ? "d=" + encodeURIComponent(D) : ""; return p + (q ? (p.indexOf("?") < 0 ? "?" : "&") + q : ""); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  var palco = document.getElementById("palco"), espera = document.getElementById("espera"), pontos = document.getElementById("pontos");
  var versao = -1, lista = [], idx = -1, timer = null, atual = null, transmitindo = false, pendente = null;
  var TZ = { timeZone: "America/Sao_Paulo" };
  function hoje() { var p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); return p; }
  function relogio() {
    var d = new Date(), h = d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    var dt = d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "long" });
    document.getElementById("rel-h").textContent = h; document.getElementById("esp-h").textContent = h;
    document.getElementById("rel-d").textContent = dt.charAt(0).toUpperCase() + dt.slice(1);
  }
  setInterval(relogio, 1000); relogio();
  function validos(l) { var d = hoje(); return l.filter(function (s) { return (!s.inicio || s.inicio <= d) && (!s.fim || s.fim >= d); }); }
  function mostrarEspera(txt) {
    clearTimeout(timer); idx = -1; atual = null;
    palco.innerHTML = ""; pontos.innerHTML = "";
    document.getElementById("esp-t").textContent = txt;
    espera.classList.add("on");
  }
  function desenharPontos() { pontos.innerHTML = lista.length > 1 ? lista.map(function (_, i) { return '<i class="' + (i === idx ? "on" : "") + '"></i>'; }).join("") : ""; }
  function criar(s) {
    var el = document.createElement("div");
    if (s.tipo === "texto") {
      el.className = "sl tx c-" + (s.cor || "amarelo");
      el.innerHTML = '<div class="faixa"></div>' + (s.titulo ? "<h1>" + esc(s.titulo) + "</h1>" : "") + (s.texto ? "<p>" + esc(s.texto) + "</p>" : "");
    } else if (s.tipo === "dashboard") {
      // dashboard de setor (/tv): a própria página se atualiza; o acesso vai junto (código do display ou login)
      el.className = "sl db";
      el.innerHTML = '<iframe title="Dashboard" src="/tv?s=' + encodeURIComponent(s.dash || "") + "&embed=1" + (T ? "&t=" + encodeURIComponent(T) : "") + '"></iframe>';
    } else {
      el.className = "sl md";
      var src = u("/painel-display/arquivo/" + s.arquivoId);
      el.innerHTML = (s.tipo === "imagem" ? '<img alt="" src="' + src + '">' : '<video playsinline preload="auto" src="' + src + '"></video>') +
        (s.titulo || s.texto ? '<div class="leg">' + (s.titulo ? "<b>" + esc(s.titulo) + "</b>" : "") + (s.texto ? "<span>" + esc(s.texto) + "</span>" : "") + "</div>" : "");
    }
    return el;
  }
  function proximo() {
    clearTimeout(timer);
    if (pendente) { aplicar(pendente); pendente = null; return; }
    var L = validos(lista);
    if (!L.length) { mostrarEspera(transmitindo ? "Nenhum recado válido para hoje." : "Aguardando transmissão."); return; }
    lista = L; idx = (idx + 1) % lista.length;
    var s = lista[idx], el = criar(s), velho = atual;
    palco.appendChild(el); espera.classList.remove("on");
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add("on"); }); });
    if (velho) setTimeout(function () { var v = velho.querySelector("video"); if (v) { v.pause(); v.removeAttribute("src"); v.load(); } velho.remove(); }, 800);
    atual = el; desenharPontos();
    if (s.tipo === "video") {
      var v = el.querySelector("video"), comecou = false;
      v.muted = !s.som;
      v.onended = function () { if (lista.length === 1) { v.currentTime = 0; v.play().catch(function () {}); } else proximo(); };
      v.onplaying = function () { comecou = true; };
      v.onerror = function () { timer = setTimeout(proximo, 3000); };
      var tenta = v.play();
      if (tenta && tenta.catch) tenta.catch(function () { v.muted = true; v.play().catch(function () {}); });
      timer = setTimeout(function () { if (!comecou) proximo(); }, 15000);
      v.addEventListener("playing", function () { clearTimeout(timer); timer = setTimeout(proximo, Math.max(10, (v.duration || 600)) * 1000 + 2000); }, { once: true });
    } else {
      if (lista.length > 1) timer = setTimeout(proximo, Math.max(5, s.duracao || 15) * 1000);
      // pré-carrega a próxima imagem
      var n = lista[(idx + 1) % lista.length];
      if (n && n.tipo === "imagem") { var im = new Image(); im.src = u("/painel-display/arquivo/" + n.arquivoId); }
    }
  }
  function aplicar(d) {
    transmitindo = !!d.transmitindo; versao = d.versao; lista = validos(d.slides || []); idx = -1;
    if (!transmitindo) { mostrarEspera("Aguardando transmissão. A líder dá o play no SGO (Monitoramento › Painel de informações)."); return; }
    if (!lista.length) { mostrarEspera("Nenhum recado válido para hoje."); return; }
    proximo();
  }
  function buscar() {
    fetch(u("/painel-display/dados"), { credentials: "same-origin", cache: "no-store" }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.erro || "Erro " + r.status); return d; });
    }).then(function (d) {
      if (d.nome) { document.getElementById("nome-disp").textContent = "Painel de informações · " + d.nome; document.title = d.nome + " · Painel de informações"; }
      if (d.versao === versao) return;
      // mudou: troca na hora se está parado/em espera; senão entra no fim do slide atual (ou já, se parou)
      if (!atual || !d.transmitindo || lista.length <= 1) aplicar(d); else pendente = d;
    }).catch(function (e) { if (versao < 0) mostrarEspera(e.message || "Sem conexão com o SGO."); });
  }
  buscar(); setInterval(buscar, 15000);
  // virou outro dia: revalida as datas dos recados
  var dia = hoje(); setInterval(function () { if (hoje() !== dia) { dia = hoje(); versao = -1; buscar(); } }, 60000);
  // tela cheia, cursor e tela sempre ligada
  var bt = document.getElementById("tela"), parado = null;
  function cheia() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(function () {}); }
  bt.onclick = cheia; document.addEventListener("dblclick", cheia);
  document.addEventListener("keydown", function (e) { if (e.key === "f" || e.key === "F") cheia(); });
  function mexeu() { bt.classList.remove("some"); document.body.classList.remove("semcursor"); clearTimeout(parado); parado = setTimeout(function () { bt.classList.add("some"); document.body.classList.add("semcursor"); }, 3500); }
  document.addEventListener("mousemove", mexeu); mexeu();
  document.addEventListener("fullscreenchange", function () { bt.textContent = document.fullscreenElement ? "Sair da tela cheia (F)" : "Tela cheia (F)"; });
  var lock = null;
  function acordar() { if (navigator.wakeLock && document.visibilityState === "visible") navigator.wakeLock.request("screen").then(function (l) { lock = l; }).catch(function () {}); }
  document.addEventListener("visibilitychange", acordar); acordar();
})();
</script>
</body></html>`;
