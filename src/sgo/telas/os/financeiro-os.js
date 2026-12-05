// Complemento original da tela (roda no navegador).
/* eslint-disable */
// @ts-nocheck
if (typeof window !== "undefined" && !window.sgoFinOs) {

/* Análise financeira da OS finalizada: o que foi cobrado do cliente × o que custou de verdade.
   window.sgoFinOs.abrir(id) abre a janela (Quadro de OS e Histórico de OS).
   No Quadro, a OS finalizada aberta ganha o botão "Análise financeira" para quem tem "Vê análise financeira das OS" (Usuários › Quadro de OS). */
(function () {
  "use strict";
  var LAST = 7;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
  function n2(v) { return (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function pct(v, b) { return b ? n2(v / b * 100) + "%" : "—"; }
  function dur(min) { min = Math.max(0, Math.round(min || 0)); var h = Math.floor(min / 60), m = min % 60; return h ? h + " h" + (m ? " " + (m < 10 ? "0" : "") + m + " min" : "") : m + " min"; }
  function dIso(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; }
  var TIPOS = { pedido: "Instalação", manut: "Manutenção", monit: "Monitoramento", prev: "Manutenção preventiva", ret: "Retrabalho", gar: "Garantia", visita: "Visita técnica" };
  function api(u) {
    return fetch(u, { credentials: "same-origin", headers: { "x-sgo": "1" } }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.erro || "Erro " + r.status); return j; });
    });
  }
  var podeP = null;
  function pode() {
    if (!podeP) podeP = api("/api/eu").then(function (e) { return !!(e && (e.admin || e.ver_fin_os)); }).catch(function () { podeP = null; return false; });
    return podeP;
  }

  function css() {
    if (document.getElementById("fo-css")) return;
    var s = document.createElement("style"); s.id = "fo-css";
    s.textContent = ".fo-f{position:fixed;inset:0;background:#1414148c;z-index:9500;display:flex;align-items:flex-start;justify-content:center;padding:28px 14px;overflow:auto;font:14px Inter,system-ui,sans-serif;color:#141414}" +
      ".fo-m{background:#fff;border-radius:14px;width:100%;max-width:880px;box-shadow:0 20px 60px #00000059;overflow:hidden}" +
      ".fo-t{display:flex;justify-content:space-between;gap:12px;padding:16px 20px;background:#141414;color:#fff;border-bottom:4px solid #FFD200}" +
      ".fo-t .k{font:700 11px Inter,sans-serif;letter-spacing:.6px;text-transform:uppercase;color:#FFD200}.fo-t h2{margin:2px 0 0;font:800 21px system-ui,sans-serif;text-transform:uppercase}.fo-t p{margin:4px 0 0;color:#cfcfc8;font-size:13px}" +
      ".fo-x{border:0;background:none;color:#fff;font-size:26px;width:40px;height:40px;border-radius:8px;cursor:pointer;flex:none}.fo-x:hover{background:#ffffff1f}.fo-x:focus-visible{outline:3px solid #FFD200}" +
      ".fo-c{padding:18px 20px 22px;display:flex;flex-direction:column;gap:16px}" +
      ".fo-kp{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.fo-kp div{background:#F3F3EF;border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:2px}" +
      ".fo-kp span{font-size:12px;color:#3d3d3d}.fo-kp b{font:800 21px system-ui,sans-serif;font-variant-numeric:tabular-nums}.fo-kp small{font-size:12px;color:#5a5a5a}" +
      ".fo-kp .liq{background:#141414;color:#fff;border-left:5px solid #FFD200}.fo-kp .liq b{color:#FFD200}.fo-kp .liq span,.fo-kp .liq small{color:#ddd}.fo-kp .neg b{color:#B3261E}.fo-kp .liq.neg b{color:#FF8A80}" +
      ".fo-c h3{margin:0 0 6px;font:800 13px system-ui,sans-serif;letter-spacing:.5px;text-transform:uppercase}" +
      ".fo-c table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}.fo-c th{font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#5a5a5a;text-align:left;font-weight:700;padding:6px 8px;border-bottom:1.5px solid #141414}" +
      ".fo-c td{padding:7px 8px;border-bottom:1px solid #E6E6E0;vertical-align:top}.fo-c .r{text-align:right;white-space:nowrap}.fo-c .mut{color:#5a5a5a;font-size:12.5px}.fo-c .sc{color:#B3261E;font-weight:700}" +
      ".fo-dre td{padding:6px 8px}.fo-dre .sub td{font-weight:700;background:#F3F3EF}.fo-dre .neg td.r{color:#B3261E}.fo-dre .liq td{background:#141414;color:#FFD200;font-weight:800;font-size:15px;border:0}.fo-dre .liq td.r.ng{color:#FF8A80}" +
      ".fo-av{background:#FFF1D6;color:#7A4A00;border-radius:10px;padding:10px 14px;font-weight:600;margin:0;padding-left:30px}.fo-av li{margin:2px 0}" +
      ".fo-mo{background:#F3F3EF;border-radius:10px;padding:10px 14px;line-height:1.6}" +
      ".fo-nota{font-size:12.5px;color:#5a5a5a;margin:0}" +
      "@media (max-width:640px){.fo-kp{grid-template-columns:1fr 1fr}.fo-c{padding:14px 12px}.fo-esc{display:none}}" +
      ".fo-row{margin-top:12px}.fo-btn{font:700 14px Inter,system-ui,sans-serif;width:100%;min-height:46px;padding:0 14px;border-radius:9px;border:1.5px solid #141414;background:#141414;color:#FFD200;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px}" +
      ".fo-btn:hover{background:#2b2b2b}.fo-btn:focus-visible{outline:3px solid #FFD200;outline-offset:2px}";
    document.head.appendChild(s);
  }

  function corpo(x) {
    var o = x.os, cfg = x.config || {}, p = o.produtos, mo = o.maoObra;
    var h = '<div class="fo-kp">' +
      "<div><span>Cobrado do cliente</span><b>" + brl(o.receita) + "</b><small>produtos " + brl(p.venda) + " · mão de obra " + brl(mo.venda) + "</small></div>" +
      "<div><span>Custo real</span><b>" + brl(o.custo) + "</b><small>produtos " + brl(p.custo) + " · mão de obra " + brl(mo.custo) + "</small></div>" +
      "<div><span>Impostos + comissão</span><b>" + brl(o.impostos + o.comissao) + "</b><small>impostos " + brl(o.impostos) + " · comissão " + brl(o.comissao) + "</small></div>" +
      '<div class="liq' + (o.liquido < 0 ? " neg" : "") + '"><span>Lucro líquido</span><b>' + brl(o.liquido) + "</b><small>margem " + (o.margem == null ? "—" : n2(o.margem) + "%") + "</small></div></div>";
    if (o.avisos && o.avisos.length) h += '<ul class="fo-av">' + o.avisos.map(function (a) { return "<li>" + esc(a) + "</li>"; }).join("") + "</ul>";
    var ng = function (v) { return v < 0 ? " ng" : ""; };
    h += '<div><h3>Resultado</h3><table class="fo-dre"><thead><tr><th></th><th class="r">Cobrado</th><th class="r">Custo real</th><th class="r">Resultado</th></tr></thead><tbody>' +
      "<tr><td>Produtos</td><td class=\"r\">" + brl(p.venda) + '</td><td class="r">' + brl(p.custo) + '</td><td class="r">' + brl(p.venda - p.custo) + "</td></tr>" +
      "<tr><td>Mão de obra</td><td class=\"r\">" + brl(mo.venda) + '</td><td class="r">' + brl(mo.custo) + '</td><td class="r">' + brl(mo.venda - mo.custo) + "</td></tr>" +
      '<tr class="sub"><td>Total</td><td class="r">' + brl(o.receita) + '</td><td class="r">' + brl(o.custo) + '</td><td class="r">' + brl(o.receita - o.custo) + "</td></tr>" +
      '<tr class="neg"><td colspan="3">(–) Impostos sobre produtos (' + n2(cfg.imp_produto) + '%)</td><td class="r">− ' + brl(o.impProd) + "</td></tr>" +
      '<tr class="neg"><td colspan="3">(–) Impostos sobre serviços (' + n2(cfg.imp_servico) + '%)</td><td class="r">− ' + brl(o.impServ) + "</td></tr>" +
      '<tr class="neg"><td colspan="3">(–) Comissão <span class="mut">· ' + esc(o.comFonte) + '</span></td><td class="r">− ' + brl(o.comissao) + "</td></tr>" +
      '<tr class="liq"><td colspan="3">= Lucro líquido' + (o.margem == null ? "" : " · margem " + n2(o.margem) + "%") + '</td><td class="r' + ng(o.liquido) + '">' + brl(o.liquido) + "</td></tr></tbody></table></div>";
    // mão de obra
    var linhaTec = mo.horaTec == null ? "sem custo de hora do técnico no cadastro de Mão de obra"
      : dur(o.minutos) + " × " + mo.nTec + (mo.nTec === 1 ? " técnico" : " técnicos") + " × " + brl(mo.horaTec) + "/h = <b>" + brl(mo.custoTec) + "</b>";
    var linhaAux = !mo.aux ? "" : mo.horaAux == null ? "<br>Auxiliar (" + esc(o.auxiliar) + "): sem custo de hora do auxiliar no cadastro"
      : "<br>Auxiliar (" + esc(o.auxiliar) + "): " + dur(o.minutos) + " × " + brl(mo.horaAux) + "/h = <b>" + brl(mo.custoAux) + "</b>";
    var porHora = mo.horas > 0 ? brl(mo.venda / mo.horas) + "/h no cliente" : "—";
    h += '<div><h3>Mão de obra</h3><div class="fo-mo">Cobrado: <b>' + brl(mo.venda) + '</b> <span class="mut">(' + esc(mo.fonte) + ")</span> · rendeu " + porHora +
      "<br>Tempo no cliente: <b>" + dur(o.minutos) + "</b> · " + esc((o.pessoas || []).join(", ") || "—") +
      "<br>Custo: " + linhaTec + linhaAux + "</div></div>";
    // produtos
    var it = p.itens || [];
    h += "<div><h3>Produtos</h3>" + (it.length ? "<table><thead><tr><th>Produto</th><th class=\"r\">Qtd</th><th class=\"r\">Cobrado</th><th class=\"r fo-esc\">Custo unit.</th><th class=\"r\">Custo</th><th class=\"fo-esc\">Origem do custo</th></tr></thead><tbody>" +
      it.map(function (i) {
        return "<tr><td>" + esc(i.descricao) + '<div class="mut">' + esc(i.origem) + '</div></td><td class="r">' + esc(String(i.qtd).replace(".", ",")) + '</td><td class="r">' + brl(i.venda) + '</td><td class="r fo-esc">' + (i.custoUnit == null ? '<span class="sc">—</span>' : brl(i.custoUnit)) +
          '</td><td class="r">' + (i.custo == null ? '<span class="sc">sem custo</span>' : brl(i.custo)) + '</td><td class="fo-esc mut">' + esc(i.fonte) + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="fo-nota">Nenhum produto cobrado nesta OS.</p>') + "</div>";
    h += '<p class="fo-nota">Cobrado = o que foi fechado com o cliente (orçamento com descontos + adicionais do fechamento; mão de obra pelo valor fechado na finalização). ' +
      "Custo do produto pela última compra (sem compra, custo médio do cadastro). Custo da mão de obra = tempo real no cliente × custo/hora do cadastro de Mão de obra. " +
      "Alíquotas e % de comissão padrão: Análise de lucro do orçamento.</p>";
    return h;
  }

  function fechar() { var f = document.getElementById("fo-f"); if (f) f.remove(); if (fechar.volta && fechar.volta.focus) { try { fechar.volta.focus(); } catch (e) {} } }
  function abrir(id) {
    css();
    fechar.volta = document.activeElement;
    var velho = document.getElementById("fo-f"); if (velho) velho.remove();
    var f = document.createElement("div"); f.id = "fo-f"; f.className = "fo-f";
    f.innerHTML = '<div class="fo-m" role="dialog" aria-modal="true" aria-labelledby="fo-tit"><div class="fo-t"><div><span class="k">Análise financeira</span><h2 id="fo-tit">Carregando…</h2><p></p></div>' +
      '<button type="button" class="fo-x" aria-label="Fechar">×</button></div><div class="fo-c"><p class="fo-nota">Calculando custo, impostos e comissão…</p></div></div>';
    document.body.appendChild(f);
    f.querySelector(".fo-x").onclick = fechar;
    f.addEventListener("click", function (e) { if (e.target === f) fechar(); });
    f.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); fechar(); } });
    f.querySelector(".fo-x").focus();
    api("/api/financeiro-os?id=" + encodeURIComponent(id)).then(function (x) {
      if (!document.body.contains(f)) return;
      var o = x.os;
      f.querySelector("#fo-tit").textContent = "OS " + o.num + " · " + (o.cliente || "");
      f.querySelector(".fo-t p").textContent = [TIPOS[o.tipo] || o.tipo, o.sub, o.fim ? "finalizada em " + dIso(o.fim) : "", o.orcNum ? "orçamento " + o.orcNum : "", o.cobertura ? "coberta (" + o.cobertura + ")" : "", o.bonificada ? "bonificada · sem cobrança" : ""].filter(Boolean).join(" · ");
      f.querySelector(".fo-c").innerHTML = corpo(x);
    }).catch(function (e) {
      if (!document.body.contains(f)) return;
      f.querySelector("#fo-tit").textContent = "Não deu para abrir";
      f.querySelector(".fo-c").innerHTML = '<p class="fo-av" style="list-style:none;padding-left:14px">' + esc(e.message) + "</p>";
    });
  }

  /* ---------- botão no painel da OS finalizada (Quadro de OS) ---------- */
  function cardAberto() { var T = window.sgoTela; return T && T.state && T.state.openId ? T.find(T.state.openId) : null; }
  var ok = false;
  function botao() {
    var painel = document.querySelector("aside.z2i");
    var atual = document.querySelector(".fo-row");
    var c = painel ? cardAberto() : null;
    if (!ok || !c || c.stage !== LAST) { if (atual) atual.remove(); return; }
    if (atual && atual.dataset.os === c.id && painel.contains(atual)) return;
    if (atual) atual.remove();
    var alvo = painel.querySelector(".vc-row");
    if (!alvo) { var bts = painel.querySelectorAll("button"); for (var i = 0; i < bts.length; i++) if (/Imprimir OS/.test(bts[i].textContent)) { alvo = bts[i].parentElement; break; } }
    if (!alvo) return;
    css();
    var row = document.createElement("div"); row.className = "fo-row"; row.dataset.os = c.id;
    row.innerHTML = '<button type="button" class="fo-btn"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>Análise financeira</button>';
    row.querySelector("button").onclick = function () { var k = cardAberto(); if (k) abrir(k.id); };
    alvo.parentNode.insertBefore(row, alvo.nextSibling);
  }
  window.sgoFinOs = { abrir: abrir, pode: pode };
  pode().then(function (v) { ok = v; botao(); });
  var ag = false;
  new MutationObserver(function () { if (ag) return; ag = true; requestAnimationFrame(function () { ag = false; botao(); }); }).observe(document.documentElement, { childList: true, subtree: true });
})();

}
