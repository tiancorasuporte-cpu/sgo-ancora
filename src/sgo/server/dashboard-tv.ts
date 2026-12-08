/**
 * Página do dashboard de setor para TV (/tv?s=<setor>). Atende pelo dashboard.ts.
 * Parâmetros: s = setor; t = código de um display (sem login); embed=1 = dentro do display (sem botão de tela cheia).
 * Obs.: o script fica dentro de um template string — nada de crase nem cifrão-chave no código do navegador.
 */
export const DASHBOARD_TV_HTML = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><link rel="icon" href="/img/logo-ancora.png"><title>Dashboard · Âncora Segurança</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%;background:#0E0E0F;color:#F2F2F2;font-family:"Segoe UI",Roboto,Arial,sans-serif;overflow:hidden}
body{display:grid;grid-template-rows:auto auto 1fr;gap:1.6vh;padding:2.2vh 2vw}
.card{background:#1C1C1C;border:1px solid #2A2A2A;border-radius:1.2vh;padding:1.8vh 1.4vw;min-width:0;min-height:0}
.ct{font-size:1.55vh;letter-spacing:.12em;text-transform:uppercase;color:#9A9A9A;font-weight:600;display:flex;align-items:center;gap:.6vw}
.ct b{color:#F2F2F2;letter-spacing:0;text-transform:none;font-size:1.7vh;font-weight:600;margin-left:auto}
/* topo */
#topo{display:flex;align-items:center;gap:1.2vw}
#topo img{height:5.6vh}
#topo .tit{display:flex;flex-direction:column;line-height:1.1}
#topo .tit small{font-size:1.6vh;letter-spacing:.14em;text-transform:uppercase;color:#FFD200;font-weight:700}
#topo .tit h1{font-size:4vh;font-weight:700}
#topo .ao{margin-left:auto;display:flex;align-items:center;gap:.5vw;font-size:1.6vh;color:#9A9A9A}
#topo .ao i{width:1.1vh;height:1.1vh;border-radius:50%;background:#46A758;display:inline-block;animation:pulsa 2s infinite}
#topo .ao.off i{background:#E5484D;animation:none}
@keyframes pulsa{0%,100%{opacity:1}50%{opacity:.35}}
#rel{text-align:right;line-height:1.05;margin-left:1.6vw}
#rel b{font-size:4.6vh;font-weight:700;font-variant-numeric:tabular-nums}
#rel small{display:block;font-size:1.6vh;color:#9A9A9A}
#cheia{margin-left:1vw;background:#2A2A2A;color:#DDD;border:0;border-radius:.8vh;padding:.9vh 1vw;font-size:1.5vh;cursor:pointer}
body.embed #cheia,body.embed #rel{display:none}
/* kpis */
#kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:1.2vw}
.kpi{position:relative;overflow:hidden;padding:2vh 1.5vw 1.8vh}
.kpi::before{content:"";position:absolute;left:0;top:0;bottom:0;width:.45vw;background:var(--c)}
.kpi .n{font-size:10.5vh;font-weight:700;line-height:1;margin-top:.8vh;font-variant-numeric:tabular-nums}
.kpi .s{font-size:1.9vh;color:#B5B5B5;margin-top:.9vh;min-height:2.4vh}
.kpi .s em{font-style:normal;color:#F2F2F2;font-weight:600}
.kpi .s .up{color:#46A758}.kpi .s .dn{color:#E5484D}
.kpi.pisca{animation:brilho 1.6s ease-out}
@keyframes brilho{0%{box-shadow:0 0 0 .4vh #FFD200}100%{box-shadow:0 0 0 0 transparent}}
/* corpo */
#corpo{display:grid;grid-template-columns:1.5fr 1fr;gap:1.2vw;min-height:0}
#esq{display:grid;grid-template-rows:1fr auto;gap:1.6vh;min-height:0}
#graf{display:flex;flex-direction:column}
#graf svg{flex:1;width:100%;min-height:0;margin-top:1vh}
.leg{display:flex;gap:1.6vw;font-size:1.7vh;color:#B5B5B5}
.leg span{display:flex;align-items:center;gap:.45vw}.leg i{width:1.4vh;height:1.4vh;border-radius:.3vh;display:inline-block}
.leg em{font-style:normal;color:#F2F2F2;font-weight:600}
#baixo{display:grid;grid-template-columns:1.15fr 1fr;gap:1.2vw}
.rk{display:flex;flex-direction:column;gap:1vh;margin-top:1.4vh}
.rk div{display:grid;grid-template-columns:2.6vh 9vw 1fr 3vw;align-items:center;gap:.6vw;font-size:1.9vh}
.rk .p{color:#9A9A9A;font-weight:700}.rk div:first-child .p{color:#FFD200}
.rk .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rk .bar{height:1.3vh;background:#2A2A2A;border-radius:.65vh;overflow:hidden}
.rk .bar i{display:block;height:100%;background:#B88F00;border-radius:.65vh;transition:width .8s}
.rk .q{text-align:right;font-weight:700;font-variant-numeric:tabular-nums}
.tp{display:grid;grid-template-columns:1fr 1fr;gap:1.2vh 1vw;margin-top:1.4vh}
.tp div{background:#151515;border-radius:.9vh;padding:1.2vh .9vw}
.tp b{display:block;font-size:3.6vh;font-weight:700;font-variant-numeric:tabular-nums}
.tp small{font-size:1.5vh;color:#9A9A9A}
.vazio{color:#777;font-size:1.8vh;margin-top:1.6vh}
/* fila */
#fila{display:flex;flex-direction:column;min-height:0}
#lista{flex:1;display:flex;flex-direction:column;gap:1vh;margin-top:1.4vh;min-height:0;transition:opacity .5s}
#lista.some{opacity:0}
.tk{display:grid;grid-template-columns:1fr auto;gap:.3vh .8vw;background:#151515;border-radius:.9vh;padding:1.2vh .9vw;border-left:.35vw solid #3A3A3A}
.tk.Urgente{border-left-color:#E5484D}.tk.Alta{border-left-color:#F5A524}
.tk .c{font-size:2.05vh;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk .c small{color:#9A9A9A;font-weight:400;margin-right:.5vw}
.tk .i{font-size:1.75vh;color:#9A9A9A;text-align:right;white-space:nowrap}
.tk .d{font-size:1.7vh;color:#B5B5B5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk .st{font-size:1.5vh;text-align:right;white-space:nowrap}
.st .pr{font-weight:700;margin-right:.5vw}.st .pr.Urgente{color:#FF6B70}.st .pr.Alta{color:#F5A524}
.st .and{color:#4C86DB;font-weight:600}.st .tes{color:#B88F00;font-weight:600}.st .fil{color:#9A9A9A}
#pag{font-size:1.5vh;color:#777;text-align:right;margin-top:.8vh;min-height:1.8vh}
.ok-fila{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1vh;color:#46A758;font-size:2.4vh;font-weight:600}
.ok-fila b{font-size:7vh}
/* aviso de resolvido */
#toast{position:fixed;left:50%;bottom:4vh;transform:translate(-50%,16vh);background:#FFD200;color:#141414;border-radius:1.4vh;padding:1.8vh 2.2vw;font-size:2.6vh;font-weight:700;box-shadow:0 1vh 4vh rgba(0,0,0,.5);transition:transform .6s cubic-bezier(.2,.9,.3,1.2);display:flex;align-items:center;gap:1vw;max-width:80vw}
#toast.on{transform:translate(-50%,0)}
#toast span{font-weight:400;font-size:2.1vh}
/* escolha de setor / erro */
#escolha{position:fixed;inset:0;background:#0E0E0F;display:none;flex-direction:column;align-items:center;justify-content:center;gap:3vh;padding:4vh;text-align:center}
#escolha.on{display:flex}
#escolha img{height:9vh}#escolha h2{font-size:3.6vh}#escolha p{color:#9A9A9A;font-size:2vh;max-width:60vw}
#setores{display:flex;flex-wrap:wrap;gap:1.2vw;justify-content:center;max-width:80vw}
#setores a{background:#1C1C1C;border:1px solid #333;color:#F2F2F2;text-decoration:none;border-radius:1.2vh;padding:2.2vh 2.4vw;font-size:2.4vh;font-weight:600}
#setores a:hover{border-color:#FFD200;color:#FFD200}
#escolha .lk{color:#FFD200;font-size:2vh}
</style></head>
<body>
<header id="topo">
  <img src="/img/logo-ancora.png" alt="Âncora Segurança">
  <div class="tit"><small id="sub">Tickets · Dashboard do setor</small><h1 id="nome">Carregando…</h1></div>
  <div class="ao" id="ao"><i></i><span id="ao-t">Ao vivo</span></div>
  <div id="rel"><b id="hora">--:--</b><small id="data"></small></div>
  <button id="cheia" type="button">Tela cheia (F)</button>
</header>
<section id="kpis">
  <div class="card kpi" id="k-fila" style="--c:#F5A524"><div class="ct">Aguardando atendimento</div><div class="n" data-v="0">0</div><div class="s" id="s-fila"></div></div>
  <div class="card kpi" id="k-and" style="--c:#4C86DB"><div class="ct">Em atendimento agora</div><div class="n" data-v="0">0</div><div class="s" id="s-and"></div></div>
  <div class="card kpi" id="k-hoje" style="--c:#46A758"><div class="ct">Resolvidos hoje</div><div class="n" data-v="0">0</div><div class="s" id="s-hoje"></div></div>
  <div class="card kpi" id="k-mes" style="--c:#FFD200"><div class="ct">Resolvidos no mês</div><div class="n" data-v="0">0</div><div class="s" id="s-mes"></div></div>
</section>
<section id="corpo">
  <div id="esq">
    <div class="card" id="graf">
      <div class="ct">Abertos × resolvidos por dia <b id="g-mes"></b></div>
      <div class="leg" style="margin-top:1vh"><span><i style="background:#4C86DB"></i>Abertos <em id="l-ab">0</em></span><span><i style="background:#B88F00"></i>Resolvidos <em id="l-rs">0</em></span></div>
      <svg id="svg" preserveAspectRatio="none" role="img" aria-label="Tickets abertos e resolvidos por dia do mês"></svg>
    </div>
    <div id="baixo">
      <div class="card"><div class="ct">Quem mais resolveu no mês</div><div class="rk" id="rk"></div></div>
      <div class="card"><div class="ct">Tempos do mês</div><div class="tp">
        <div><b id="t-ini">—</b><small>até iniciar o atendimento</small></div>
        <div><b id="t-res">—</b><small>até resolver (média)</small></div>
        <div><b id="t-ab">0</b><small>tickets abertos no mês</small></div>
        <div><b id="t-os">0</b><small>viraram OS no mês</small></div>
      </div></div>
    </div>
  </div>
  <div class="card" id="fila"><div class="ct">Fila agora <b id="f-tot"></b></div><div id="lista"></div><div id="pag"></div></div>
</section>
<div id="toast"><b>✓</b><div id="toast-t"></div></div>
<div id="escolha"><img src="/img/logo-ancora.png" alt=""><h2 id="esc-h">Qual setor mostrar?</h2><p id="esc-p">Escolha o setor. Depois é só deixar a tela aberta na TV — ela se atualiza sozinha.</p><div id="setores"></div></div>
<script>
(function () {
  var q = new URLSearchParams(location.search);
  var S = q.get("s") || "", T = q.get("t") || "";
  if (q.get("embed") === "1") document.body.classList.add("embed");
  var MES = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
  var ult = null, pagina = 0, timerPag = null;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function api(p) { return fetch(p + (p.indexOf("?") < 0 ? "?" : "&") + (T ? "t=" + encodeURIComponent(T) : ""), { credentials: "same-origin", cache: "no-store" }).then(function (r) { return r.json().then(function (j) { j.__st = r.status; return j; }); }); }

  // relógio (horário de Brasília)
  function relogio() {
    var d = new Date();
    $("hora").textContent = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
    var dt = d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", timeZone: "America/Sao_Paulo" });
    $("data").textContent = dt.charAt(0).toUpperCase() + dt.slice(1);
  }
  relogio(); setInterval(relogio, 1000);

  function idade(min) { if (min < 60) return min + " min"; if (min < 1440) return Math.floor(min / 60) + " h"; var d = Math.floor(min / 1440); return d + (d === 1 ? " dia" : " dias"); }
  function horas(h) { if (h == null) return "—"; if (h < 1) return Math.round(h * 60) + " min"; if (h < 48) return String(h).replace(".", ",") + " h"; return Math.round(h / 24) + " dias"; }
  function minutos(m) { if (m == null) return "—"; if (m < 60) return m + " min"; if (m < 2880) return (Math.round(m / 6) / 10).toString().replace(".", ",") + " h"; return Math.round(m / 1440) + " dias"; }

  // número que sobe até o valor novo
  function conta(card, v) {
    var el = card.querySelector(".n"), de = Number(el.getAttribute("data-v")) || 0;
    el.setAttribute("data-v", v);
    if (de === v) { el.textContent = v; return; }
    if (ult) { card.classList.remove("pisca"); void card.offsetWidth; card.classList.add("pisca"); }
    var t0 = performance.now(), dur = 900;
    function passo(t) { var k = Math.min(1, (t - t0) / dur); k = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(de + (v - de) * k); if (k < 1) requestAnimationFrame(passo); }
    requestAnimationFrame(passo);
  }

  function grafico(d) {
    var svg = $("svg"), r = svg.getBoundingClientRect(), W = Math.max(300, r.width), H = Math.max(120, r.height);
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    var dias = d.dias || [], n = dias.length || 1;
    var max = 1; dias.forEach(function (x) { max = Math.max(max, x.abertos, x.resolvidos); });
    var passo = max <= 5 ? 1 : max <= 10 ? 2 : max <= 25 ? 5 : 10; max = Math.ceil(max / passo) * passo;
    var L = 34, B = 26, Tp = 8, pw = W - L - 6, ph = H - B - Tp, gw = pw / n, bw = Math.max(2, Math.min(18, (gw - 4) / 2 - 1));
    var h = "";
    for (var y = 0; y <= max; y += passo) { var yy = Tp + ph - ph * y / max; h += '<line x1="' + L + '" x2="' + (W - 6) + '" y1="' + yy + '" y2="' + yy + '" stroke="#2A2A2A" stroke-width="1"/><text x="' + (L - 8) + '" y="' + (yy + 4) + '" fill="#777" font-size="12" text-anchor="end">' + y + "</text>"; }
    function barra(x, v, cor, rot) {
      if (!v) return "";
      var bh = Math.max(2, ph * v / max), y0 = Tp + ph, rr = Math.min(4, bw / 2, bh);
      return '<path d="M' + x + " " + y0 + "V" + (y0 - bh + rr) + "Q" + x + " " + (y0 - bh) + " " + (x + rr) + " " + (y0 - bh) + "H" + (x + bw - rr) + "Q" + (x + bw) + " " + (y0 - bh) + " " + (x + bw) + " " + (y0 - bh + rr) + "V" + y0 + 'Z" fill="' + cor + '"><title>' + rot + "</title></path>";
    }
    dias.forEach(function (x, i) {
      var cx = L + gw * i + gw / 2, hoje = i === n - 1;
      h += barra(cx - bw - 1, x.abertos, "#4C86DB", "Dia " + x.d + ": " + x.abertos + " abertos");
      h += barra(cx + 1, x.resolvidos, "#B88F00", "Dia " + x.d + ": " + x.resolvidos + " resolvidos");
      if (hoje || n <= 16 || i % 2 === 0) h += '<text x="' + cx + '" y="' + (H - 8) + '" fill="' + (hoje ? "#FFD200" : "#888") + '" font-size="12" font-weight="' + (hoje ? 700 : 400) + '" text-anchor="middle">' + (hoje ? "hoje" : x.d) + "</text>";
    });
    svg.innerHTML = h;
  }

  function ranking(d) {
    var rk = d.ranking || [], m = rk.length ? rk[0].n : 1;
    $("rk").innerHTML = rk.length ? rk.slice(0, 5).map(function (x, i) {
      return '<div><span class="p">' + (i + 1) + 'º</span><span class="nm">' + esc(x.nome) + '</span><span class="bar"><i style="width:' + Math.round(100 * x.n / m) + '%"></i></span><span class="q">' + x.n + "</span></div>";
    }).join("") : '<p class="vazio">Ninguém resolveu tickets neste mês ainda.</p>';
  }

  var POR_PAG = 6;
  function fila(d) {
    var l = d.lista || [], tot = d.fila + d.atendendo + d.teste;
    $("f-tot").textContent = tot ? tot + (tot === 1 ? " ticket ativo" : " tickets ativos") : "";
    var paginas = Math.max(1, Math.ceil(l.length / POR_PAG));
    if (pagina >= paginas) pagina = 0;
    function mostra() {
      if (!l.length) { $("lista").innerHTML = '<div class="ok-fila"><b>✓</b>Fila zerada. Bom trabalho!</div>'; $("pag").textContent = ""; return; }
      var it = l.slice(pagina * POR_PAG, pagina * POR_PAG + POR_PAG);
      $("lista").innerHTML = it.map(function (t) {
        var st = t.status === "andamento" ? '<span class="and">Em atendimento' + (t.resp ? " · " + esc(t.resp) : "") + "</span>" : t.status === "teste" ? '<span class="tes">Em teste' + (t.resp ? " · " + esc(t.resp) : "") + "</span>" : '<span class="fil">' + (t.status === "encaminhado" ? "Encaminhado" : "Na fila") + "</span>";
        var pr = t.prio === "Urgente" || t.prio === "Alta" ? '<span class="pr ' + t.prio + '">' + (t.prio === "Urgente" ? "▲ Urgente" : "Alta") + "</span>" : "";
        return '<div class="tk ' + esc(t.prio) + '"><div class="c"><small>#' + esc(t.num) + "</small>" + esc(t.cli || "Sem cliente") + '</div><div class="i">há ' + idade(t.idadeMin) + '</div><div class="d">' + esc(t.desc || "—") + '</div><div class="st">' + pr + st + "</div></div>";
      }).join("");
      $("pag").textContent = paginas > 1 ? "Página " + (pagina + 1) + " de " + paginas + (l.length >= 30 ? " · os 30 mais urgentes" : "") : "";
    }
    mostra();
    clearInterval(timerPag);
    if (paginas > 1) timerPag = setInterval(function () {
      $("lista").classList.add("some");
      setTimeout(function () { pagina = (pagina + 1) % paginas; mostra(); $("lista").classList.remove("some"); }, 500);
    }, 9000);
  }

  function toast(txt) {
    $("toast-t").innerHTML = txt; $("toast").classList.add("on");
    setTimeout(function () { $("toast").classList.remove("on"); }, 7000);
  }

  function pinta(d) {
    $("nome").textContent = d.setor.nome;
    document.title = d.setor.nome + " · Dashboard · Âncora Segurança";
    var mm = Number(d.mes.slice(5, 7)) - 1;
    $("g-mes").textContent = MES[mm] + " de " + d.mes.slice(0, 4);
    conta($("k-fila"), d.fila);
    conta($("k-and"), d.atendendo);
    conta($("k-hoje"), d.resolvidosHoje);
    conta($("k-mes"), d.resolvidosMes);
    var sf = [];
    if (d.urgentes) sf.push('<em style="color:#FF6B70">' + d.urgentes + (d.urgentes === 1 ? " urgente" : " urgentes") + "</em>");
    if (d.mais24) sf.push("<em>" + d.mais24 + "</em> há mais de 24 h");
    $("s-fila").innerHTML = sf.join(" · ") || (d.fila ? "nenhum urgente" : "fila zerada");
    $("s-and").innerHTML = d.teste ? "+ <em>" + d.teste + "</em> em teste com o cliente" : "&nbsp;";
    $("s-hoje").innerHTML = "<em>" + d.abertosHoje + "</em> " + (d.abertosHoje === 1 ? "aberto" : "abertos") + " hoje";
    var dif = d.resolvidosMes - d.resolvidosMesAnterior;
    $("s-mes").innerHTML = "mês passado: <em>" + d.resolvidosMesAnterior + "</em>" + (d.resolvidosMesAnterior || d.resolvidosMes ? ' <span class="' + (dif >= 0 ? "up" : "dn") + '">' + (dif >= 0 ? "▲ +" : "▼ ") + dif + "</span>" : "");
    $("l-ab").textContent = d.abertosMes; $("l-rs").textContent = d.resolvidosMes;
    $("t-ini").textContent = minutos(d.tempoInicioMin);
    $("t-res").textContent = horas(d.tempoResolucaoH);
    $("t-ab").textContent = d.abertosMes; $("t-os").textContent = d.viraramOS;
    grafico(d); ranking(d); fila(d);
    // aviso quando sai um resolvido novo
    if (ult && d.ultimos && d.ultimos.length) {
      var conhecidos = {}; (ult.ultimos || []).forEach(function (x) { conhecidos[x.id + ":" + x.quando] = 1; });
      var novo = d.ultimos.filter(function (x) { return !conhecidos[x.id + ":" + x.quando]; })[0];
      if (novo) toast("Ticket #" + esc(novo.num) + " resolvido <span>por " + esc(novo.quem) + (novo.cli ? " · " + esc(novo.cli) : "") + "</span>");
    }
    ult = d;
  }

  function carregar() {
    api("/tv/dados?s=" + encodeURIComponent(S)).then(function (d) {
      if (d.erro) { if (d.__st === 401 || d.__st === 403 || d.__st === 404) return escolha(d.erro); throw new Error(d.erro); }
      $("ao").className = "ao"; $("ao-t").textContent = "Ao vivo";
      pinta(d);
    }).catch(function () { $("ao").className = "ao off"; $("ao-t").textContent = "Sem conexão — tentando de novo"; });
  }

  function escolha(msg) {
    $("escolha").classList.add("on");
    if (msg) {
      $("esc-h").textContent = "Não deu para abrir o dashboard";
      $("esc-p").textContent = msg;
      $("setores").innerHTML = T ? "" : '<a href="/login?volta=' + encodeURIComponent(location.pathname + location.search) + '">Entrar no SGO</a>';
      return;
    }
    api("/tv/setores").then(function (r) {
      if (r.erro) return escolha(r.erro);
      $("setores").innerHTML = (r.itens || []).map(function (s) { return '<a href="?s=' + encodeURIComponent(s.id) + (T ? "&t=" + encodeURIComponent(T) : "") + '">' + esc(s.nome) + "</a>"; }).join("");
    });
  }

  if (!S) escolha(); else { carregar(); setInterval(carregar, 30000); }
  window.addEventListener("resize", function () { if (ult) grafico(ult); });

  // tela cheia e tela sempre acesa
  function cheia() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(function () {}); }
  $("cheia").addEventListener("click", cheia);
  document.addEventListener("keydown", function (e) { if (e.key === "f" || e.key === "F") cheia(); });
  document.addEventListener("fullscreenchange", function () { $("cheia").textContent = document.fullscreenElement ? "Sair da tela cheia (F)" : "Tela cheia (F)"; });
  var lock = null;
  function acordar() { if (navigator.wakeLock && document.visibilityState === "visible") navigator.wakeLock.request("screen").then(function (l) { lock = l; }).catch(function () {}); }
  acordar(); document.addEventListener("visibilitychange", acordar);
  // recarrega a página de madrugada para pegar versão nova
  setInterval(function () { var h = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }); if (h === "04:00") location.reload(); }, 60000);
})();
</script>
</body></html>`;
