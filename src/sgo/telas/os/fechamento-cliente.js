// Complemento da tela de OS (roda no navegador).
/* eslint-disable */
// @ts-nocheck
if (typeof window !== "undefined") {
/* Passo 8 · Finalizado / Fechamento com cliente
   No painel da OS finalizada que ainda está no passo 8, mostra o botão "Fechamento com o cliente feito".
   Ao confirmar, a OS sai do quadro e vai para Assistência › OS finalizadas (onde fica o envio para a Omie).
   Bonificação: quem tem "Pode bonificar OS" pede (com o motivo) e conta como a 1ª aprovação; outra pessoa autorizada
   aprova. Com 2 aprovações o servidor fecha a OS como bonificada (sem cobrança, não vai para a Omie) e ela vai para
   OS finalizadas. Depende de window.sgoTela (tela de OS).
   Fechamento: pergunta no próprio painel o meio de comunicação (o último usado fica salvo) e o nome de quem atendeu. */
(function () {
  "use strict";
  var LAST = 7;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function cardAberto() { var T = window.sgoTela; return T && T.state && T.state.openId ? T.find(T.state.openId) : null; }
  var EU = null, euPedido = false, ocupado = false;
  /* formulário de fechamento aberto (id da OS) */
  var FORM = null;
  var MEIOS = ["WhatsApp", "Telefone", "Pessoalmente", "Outro"];
  function meioSalvo() { try { var v = localStorage.getItem("sgo.fechCli.meio"); return MEIOS.indexOf(v) >= 0 ? v : "WhatsApp"; } catch (e) { return "WhatsApp"; } }
  function carregarEu() {
    if (euPedido) return; euPedido = true;
    fetch("/api/eu", { credentials: "same-origin", headers: { "x-sgo": "1" } }).then(function (r) { return r.json(); })
      .then(function (d) { EU = d || {}; botao(); }).catch(function () { EU = {}; });
  }
  function podeBonif() { return !!(EU && (EU.admin || EU.bonifica_os)); }
  function bonifApi(corpo, okMsg) {
    if (ocupado) return; ocupado = true;
    fetch("/api/os/bonificar", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-sgo": "1" }, body: JSON.stringify(corpo) })
      .then(function (r) { return r.json().then(function (d) { return { st: r.status, d: d }; }); })
      .then(function (x) {
        ocupado = false;
        var T = window.sgoTela;
        if (x.st !== 200) { if (T) T.showToast("err", (x.d && x.d.erro) || "Não deu para concluir. Tente de novo."); else alert((x.d && x.d.erro) || "Erro"); return; }
        if (T) { T.showToast("ok", x.d.finalizada ? "OS " + x.d.num + " bonificada: foi para OS finalizadas." : okMsg); if (x.d.finalizada) T.setState({ openId: null }); }
        window.dispatchEvent(new Event("sgo:sincronizar"));
      })
      .catch(function () { ocupado = false; alert("Sem conexão. Tente de novo."); });
  }
  function nomesAprov(b) { return (b.aprov || []).map(function (a) { return esc(a.nome); }).join(", "); }
  var cssOk = false;
  function css() {
    if (cssOk) return; cssOk = true;
    var st = document.createElement("style");
    st.textContent = ".fc-row{margin-top:12px;display:flex;flex-direction:column;gap:6px}" +
      ".fc-btn{font:700 14px Inter,system-ui,sans-serif;width:100%;min-height:46px;padding:0 14px;border-radius:9px;border:0;background:#FFD200;color:#141414;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px}" +
      ".fc-btn:hover{background:#F2C500}.fc-btn:focus-visible{outline:2px solid #141414;outline-offset:2px}" +
      ".fc-dica{font:400 12.5px/1.45 Inter,system-ui,sans-serif;color:#5A5A5A}" +
      ".fc-ok{font:600 13px Inter,system-ui,sans-serif;background:#E3F1E6;color:#1E5A2D;border-radius:9px;padding:10px 12px}" +
      ".fc-ok a{color:#141414}" +
      ".fc-btn2{font:700 13.5px Inter,system-ui,sans-serif;width:100%;min-height:42px;padding:0 14px;border-radius:9px;border:1.5px solid #5B2A86;background:#fff;color:#5B2A86;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px}" +
      ".fc-btn2:hover{background:#F6EFFC}.fc-btn2.cheio{background:#5B2A86;color:#fff}.fc-btn2.cheio:hover{background:#4A2270}" +
      ".fc-btn2.neg{border-color:#B42318;color:#B42318}.fc-btn2.neg:hover{background:#FDECEA}" +
      ".fc-bonif{font:500 13px/1.45 Inter,system-ui,sans-serif;background:#F3E8FF;color:#3B1A5A;border-radius:9px;padding:10px 12px}" +
      ".fc-bonif b{font-weight:700}.fc-duo{display:flex;gap:8px}.fc-duo>*{flex:1}" +
      ".fc-form{border:1.5px solid #141414;border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:10px;background:#FFFBEA}" +
      ".fc-form p{margin:0;font:700 14px Inter,system-ui,sans-serif;color:#141414}" +
      ".fc-form .fc-lb{font:600 12.5px Inter,system-ui,sans-serif;color:#3D3D3D;display:block;margin-bottom:6px}" +
      ".fc-meios{display:flex;flex-wrap:wrap;gap:6px}" +
      ".fc-meio{font:600 13px Inter,system-ui,sans-serif;min-height:36px;padding:0 14px;border-radius:18px;border:1.5px solid #C9C9C2;background:#fff;color:#141414;cursor:pointer}" +
      ".fc-meio[aria-pressed=true]{background:#141414;border-color:#141414;color:#FFD200}" +
      ".fc-form input[type=text]{font:400 14px Inter,system-ui,sans-serif;width:100%;box-sizing:border-box;min-height:40px;padding:0 10px;border:1.5px solid #C9C9C2;border-radius:8px;background:#fff}" +
      ".fc-form input[type=text]:focus{outline:2px solid #141414;outline-offset:0}" +
      ".fc-cinza{font:700 13.5px Inter,system-ui,sans-serif;min-height:46px;border-radius:9px;border:1.5px solid #C9C9C2;background:#fff;color:#3D3D3D;cursor:pointer}";
    document.head.appendChild(st);
  }
  function botao() {
    var painel = document.querySelector("aside.z2i");
    var atual = document.querySelector(".fc-row");
    var T = window.sgoTela, c = painel ? cardAberto() : null;
    if (!c || c.stage !== LAST || !T || !T.ehFechadaCli) { if (atual) atual.remove(); return; }
    carregarEu();
    var fechada = T.ehFechadaCli(c.id), bo = c.bonif || null;
    if (FORM && FORM !== c.id) FORM = null;
    var chave = c.id + "|" + (fechada ? 1 : 0) + "|" + (bo ? bo.status + (bo.aprov || []).length : "") + "|" + (podeBonif() ? 1 : 0) + "|" + (FORM ? "f" : "");
    if (atual && atual.dataset.k === chave && painel.contains(atual)) return;
    if (atual) atual.remove();
    var alvo = painel.querySelector(".vc-row");
    if (!alvo) { var bts = painel.querySelectorAll("button"); for (var i = 0; i < bts.length; i++) if (/Imprimir OS/.test(bts[i].textContent)) { alvo = bts[i].parentElement; break; } }
    if (!alvo) return;
    css();
    var row = document.createElement("div"); row.className = "fc-row"; row.dataset.k = chave;
    if (bo && bo.status === "pendente") {
      var jaAprovei = EU && (bo.aprov || []).some(function (a) { return String(a.id) === String(EU.id); });
      var falta = Math.max(1, (bo.minimo || 2) - (bo.aprov || []).length);
      row.innerHTML = '<div class="fc-bonif"><b>Bonificação aguardando aprovação</b> · ' + (bo.aprov || []).length + " de " + (bo.minimo || 2) +
        "<br>Motivo: " + esc(bo.motivo) + "<br>Pedida por " + esc(bo.pedido && bo.pedido.nome) + (nomesAprov(bo) ? " · aprovada por " + nomesAprov(bo) : "") +
        "<br>Falta" + (falta > 1 ? "m " + falta + " pessoas autorizadas" : " 1 pessoa autorizada") + " aprovar.</div>" +
        (podeBonif()
          ? '<div class="fc-duo">' + (jaAprovei ? "" : '<button type="button" class="fc-btn2 cheio" data-b="aprovar">Aprovar bonificação</button>') +
            '<button type="button" class="fc-btn2 neg" data-b="recusar">' + (bo.pedido && EU && String(bo.pedido.id) === String(EU.id) ? "Cancelar pedido" : "Recusar") + "</button></div>"
          : '<span class="fc-dica">Só quem tem a permissão "Pode bonificar OS" aprova.</span>');
      Array.prototype.forEach.call(row.querySelectorAll("[data-b]"), function (bt) {
        bt.onclick = function () {
          var k = cardAberto(); if (!k) return;
          if (bt.dataset.b === "aprovar") {
            if (!window.confirm("Aprovar a bonificação da OS " + k.num + "?\nA OS não será cobrada do cliente e não vai para a Omie.")) return;
            bonifApi({ id: k.id, acao: "aprovar" }, "Bonificação aprovada. Aguardando a próxima aprovação.");
          } else {
            var m = window.prompt("Motivo (opcional) para " + bt.textContent.toLowerCase() + " a bonificação da OS " + k.num + ":", "");
            if (m === null) return;
            bonifApi({ id: k.id, acao: "recusar", motivo: m }, "Bonificação " + (bt.textContent === "Recusar" ? "recusada" : "cancelada") + ". A OS segue no passo 8.");
          }
        };
      });
    } else if (fechada) {
      var f = c.fechCli && c.fechCli.quando ? new Date(c.fechCli.quando) : null;
      if (bo && bo.status === "aprovada") row.innerHTML = '<div class="fc-bonif"><b>✓ OS bonificada</b> (sem cobrança, não vai para a Omie) · aprovada por ' + nomesAprov(bo) + ". Motivo: " + esc(bo.motivo) + '. Está em <a href="/assistencia/finalizadas" data-link="">OS finalizadas</a>.</div>';
      else row.innerHTML = '<div class="fc-ok">✓ Fechamento com o cliente feito' + (f ? " em " + f.toLocaleDateString("pt-BR") + (c.fechCli.por ? " por " + esc(c.fechCli.por) : "") : "") +
        (c.fechCli && c.fechCli.meio ? " · " + esc(c.fechCli.meio) + (c.fechCli.contato ? " com " + esc(c.fechCli.contato) : "") : "") +
        '. Esta OS está em <a href="/assistencia/finalizadas" data-link="">OS finalizadas</a>.</div>';
    } else if (FORM === c.id) {
      var meio = meioSalvo();
      row.innerHTML = '<div class="fc-form" role="group" aria-label="Fechamento com o cliente"><p>Fechamento com o cliente · OS ' + esc(c.num) + "</p>" +
        '<div><span class="fc-lb" id="fc-meio-lb">Meio de comunicação</span><div class="fc-meios" role="group" aria-labelledby="fc-meio-lb">' +
        MEIOS.map(function (m) { return '<button type="button" class="fc-meio" data-meio="' + m + '" aria-pressed="' + (m === meio) + '">' + m + "</button>"; }).join("") + "</div></div>" +
        '<div class="fc-outro"' + (meio === "Outro" ? "" : " hidden") + '><label class="fc-lb" for="fc-outro">Qual meio?</label><input type="text" id="fc-outro" maxlength="60" placeholder="Ex.: e-mail"></div>' +
        '<div><label class="fc-lb" for="fc-contato">Com quem falou (nome do cliente)</label><input type="text" id="fc-contato" maxlength="80" autocomplete="off"></div>' +
        '<div class="fc-duo"><button type="button" class="fc-cinza" data-f="nao">Voltar</button><button type="button" class="fc-btn" data-f="sim">Confirmar fechamento</button></div>' +
        '<span class="fc-dica">A OS sai do quadro e vai para Assistência › OS finalizadas, onde fica o envio para a Omie.</span></div>';
      Array.prototype.forEach.call(row.querySelectorAll("[data-meio]"), function (b) {
        b.onclick = function () {
          Array.prototype.forEach.call(row.querySelectorAll("[data-meio]"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
          row.querySelector(".fc-outro").hidden = b.dataset.meio !== "Outro";
          if (b.dataset.meio === "Outro") row.querySelector("#fc-outro").focus();
        };
      });
      row.querySelector('[data-f="nao"]').onclick = function () { FORM = null; botao(); };
      row.querySelector('[data-f="sim"]').onclick = function () {
        var k = cardAberto(); if (!k) return;
        var sel = row.querySelector('[data-meio][aria-pressed="true"]'), m = sel ? sel.dataset.meio : "";
        var outro = String(row.querySelector("#fc-outro").value || "").trim(), contato = String(row.querySelector("#fc-contato").value || "").trim();
        if (!m) { window.sgoTela.showToast("err", "Escolha o meio de comunicação."); return; }
        if (m === "Outro" && !outro) { window.sgoTela.showToast("err", "Escreva qual foi o meio de comunicação."); row.querySelector("#fc-outro").focus(); return; }
        if (contato.length < 2) { window.sgoTela.showToast("err", "Escreva com quem você falou."); row.querySelector("#fc-contato").focus(); return; }
        try { localStorage.setItem("sgo.fechCli.meio", m); } catch (e) {}
        FORM = null;
        window.sgoTela.fecharComCliente(k.id, { meio: m === "Outro" ? outro : m, contato: contato });
      };
      setTimeout(function () { var i = row.querySelector("#fc-contato"); if (i) i.focus(); }, 0);
    } else {
      row.innerHTML = '<button type="button" class="fc-btn"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>Fechamento com o cliente feito</button>' +
        '<span class="fc-dica">A OS sai do quadro e vai para Assistência › OS finalizadas, onde fica o envio para a Omie.</span>' +
        (bo && bo.status === "recusada" ? '<span class="fc-dica">Bonificação ' + (bo.recusa && bo.pedido && String(bo.recusa.id) === String(bo.pedido.id) ? "cancelada" : "recusada") + " por " + esc(bo.recusa && bo.recusa.nome) + (bo.recusa && bo.recusa.motivo ? " (" + esc(bo.recusa.motivo) + ")" : "") + ".</span>" : "") +
        (podeBonif() ? '<button type="button" class="fc-btn2" data-b="pedir">Bonificar OS (sem cobrança)</button><span class="fc-dica">Precisa da aprovação de mais uma pessoa autorizada. Bonificada, a OS não vai para a Omie.</span>' : "");
      row.querySelector("button").onclick = function () {
        var k = cardAberto();
        if (!k) return;
        FORM = k.id; botao();
      };
      var bp = row.querySelector('[data-b="pedir"]');
      if (bp) bp.onclick = function () {
        var k = cardAberto(); if (!k) return;
        var m = window.prompt("Bonificar a OS " + k.num + " (sem cobrança do cliente).\nQual o motivo?", "");
        if (m === null) return;
        if (String(m).trim().length < 3) { alert("Escreva o motivo da bonificação."); return; }
        bonifApi({ id: k.id, acao: "pedir", motivo: m }, "Bonificação pedida. Falta outra pessoa autorizada aprovar.");
      };
    }
    alvo.parentNode.insertBefore(row, alvo);
  }
  var ag = false;
  new MutationObserver(function () { if (ag) return; ag = true; requestAnimationFrame(function () { ag = false; botao(); }); }).observe(document.documentElement, { childList: true, subtree: true });
})();

}
