// Complemento da tela de OS (roda no navegador).
/* eslint-disable */
// @ts-nocheck
if (typeof window !== "undefined") {
/* Passo 8 · Finalizado / Fechamento com cliente
   No painel da OS finalizada que ainda está no passo 8, mostra o botão "Fechamento com o cliente feito".
   Ao confirmar, a OS sai do quadro e vai para Assistência › OS finalizadas (onde fica o envio para a Omie).
   Depende de window.sgoTela (tela de OS). */
(function () {
  "use strict";
  var LAST = 7;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function cardAberto() { var T = window.sgoTela; return T && T.state && T.state.openId ? T.find(T.state.openId) : null; }
  var cssOk = false;
  function css() {
    if (cssOk) return; cssOk = true;
    var st = document.createElement("style");
    st.textContent = ".fc-row{margin-top:12px;display:flex;flex-direction:column;gap:6px}" +
      ".fc-btn{font:700 14px Inter,system-ui,sans-serif;width:100%;min-height:46px;padding:0 14px;border-radius:9px;border:0;background:#FFD200;color:#141414;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px}" +
      ".fc-btn:hover{background:#F2C500}.fc-btn:focus-visible{outline:2px solid #141414;outline-offset:2px}" +
      ".fc-dica{font:400 12.5px/1.45 Inter,system-ui,sans-serif;color:#5A5A5A}" +
      ".fc-ok{font:600 13px Inter,system-ui,sans-serif;background:#E3F1E6;color:#1E5A2D;border-radius:9px;padding:10px 12px}" +
      ".fc-ok a{color:#141414}";
    document.head.appendChild(st);
  }
  function botao() {
    var painel = document.querySelector("aside.z2i");
    var atual = document.querySelector(".fc-row");
    var T = window.sgoTela, c = painel ? cardAberto() : null;
    if (!c || c.stage !== LAST || !T || !T.ehFechadaCli) { if (atual) atual.remove(); return; }
    var fechada = T.ehFechadaCli(c.id), chave = c.id + "|" + (fechada ? 1 : 0);
    if (atual && atual.dataset.k === chave && painel.contains(atual)) return;
    if (atual) atual.remove();
    var alvo = painel.querySelector(".vc-row");
    if (!alvo) { var bts = painel.querySelectorAll("button"); for (var i = 0; i < bts.length; i++) if (/Imprimir OS/.test(bts[i].textContent)) { alvo = bts[i].parentElement; break; } }
    if (!alvo) return;
    css();
    var row = document.createElement("div"); row.className = "fc-row"; row.dataset.k = chave;
    if (fechada) {
      var f = c.fechCli && c.fechCli.quando ? new Date(c.fechCli.quando) : null;
      row.innerHTML = '<div class="fc-ok">✓ Fechamento com o cliente feito' + (f ? " em " + f.toLocaleDateString("pt-BR") + (c.fechCli.por ? " por " + esc(c.fechCli.por) : "") : "") +
        '. Esta OS está em <a href="/assistencia/finalizadas" data-link="">OS finalizadas</a>.</div>';
    } else {
      row.innerHTML = '<button type="button" class="fc-btn"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>Fechamento com o cliente feito</button>' +
        '<span class="fc-dica">A OS sai do quadro e vai para Assistência › OS finalizadas, onde fica o envio para a Omie.</span>';
      row.querySelector("button").onclick = function () {
        var k = cardAberto();
        if (!k) return;
        if (!window.confirm("Confirmar o fechamento com o cliente da OS " + k.num + "?\nEla sai do quadro e vai para OS finalizadas.")) return;
        window.sgoTela.fecharComCliente(k.id);
      };
    }
    alvo.parentNode.insertBefore(row, alvo);
  }
  var ag = false;
  new MutationObserver(function () { if (ag) return; ag = true; requestAnimationFrame(function () { ag = false; botao(); }); }).observe(document.documentElement, { childList: true, subtree: true });
})();

}
