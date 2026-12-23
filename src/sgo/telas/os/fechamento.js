// Complemento original da tela (roda no navegador).
/* eslint-disable */
// @ts-nocheck
if (typeof window !== "undefined") {
/* Fechamento da OS (Executado → Finalizado) · v23
   Mostra o tempo no cliente (check-in/check-out de todas as visitas), quem executou e
   sugere a mão de obra pelo Cadastro de Mão de obra. A Assistência confirma ou ajusta. */
(function () {
  "use strict";
  var TOL = 10; // minutos de tolerância antes de cobrar mais uma hora
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
  function num(v) { var n = parseFloat(String(v == null ? "" : v).replace(/\./g, "").replace(",", ".")); return isFinite(n) ? n : NaN; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hm(ms) { var d = new Date(ms); return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function hora(ms) { var d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function durTxt(min) { min = Math.round(min); return min < 60 ? min + " min" : Math.floor(min / 60) + " h" + (min % 60 ? " " + pad(min % 60) + " min" : ""); }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  // todas as idas ao cliente: as que ficaram guardadas + a atual
  function visitas(c) {
    var l = (c.visitas || []).slice();
    if (c.ci) l.push({ ci: c.ci, co: c.co || null, fim: null, pausaMs: Number(c.pausaMs) || 0 });
    return l.map(function (v) {
      // o tempo em que a OS ficou pausada não conta como tempo no cliente
      var fim = v.co || v.fim || null, pausa = Number(v.pausaMs) || 0, min = fim && fim > v.ci ? Math.max(0, fim - v.ci - pausa) / 6e4 : 0;
      return { ci: v.ci, co: v.co || null, fim: fim, min: min, semCo: !v.co, pausaMin: Math.round(pausa / 6e4) };
    });
  }
  function papel(x) { return /aux/.test(norm(x.categoria + " " + x.descricao)) ? "aux" : "tec"; }
  function unid(x) { var u = norm(x.unidade); return u.indexOf("meio") >= 0 ? "M" : u === "dia" ? "D" : u === "hora" ? "H" : null; }
  // combinação mais barata de dia (8 h), meio dia (4 h) e hora que cobre as horas cobradas
  function sugerir(tabela, quem, minutos) {
    if (!(minutos > 0)) return null;
    var it = { H: null, M: null, D: null };
    tabela.forEach(function (x) { if (papel(x) === quem && x.preco_venda != null) { var u = unid(x); if (u && !it[u]) it[u] = x; } });
    if (!it.H && !it.M && !it.D) return null;
    var hb = Math.max(1, Math.ceil((minutos - TOL) / 60)), best = null;
    for (var d = 0; d <= Math.ceil(hb / 8) + 1; d++) for (var m = 0; m <= 2; m++) {
      var h = Math.max(0, hb - 8 * d - 4 * m);
      if ((d && !it.D) || (m && !it.M) || (h && !it.H)) continue;
      var v = d * (it.D ? it.D.preco_venda : 0) + m * (it.M ? it.M.preco_venda : 0) + h * (it.H ? it.H.preco_venda : 0);
      var n = d + m + h;
      if (!best || v < best.v - 0.001 || (Math.abs(v - best.v) < 0.001 && n < best.n)) best = { v: v, n: n, d: d, m: m, h: h };
    }
    if (!best) return null;
    var q = {};
    if (best.d) q[it.D.id] = best.d; if (best.m) q[it.M.id] = best.m; if (best.h) q[it.H.id] = best.h;
    return { horas: hb, valor: best.v, qtd: q };
  }
  function css() {
    if (document.getElementById("fx-css")) return;
    var s = document.createElement("style"); s.id = "fx-css";
    s.textContent = ".fx-f{position:fixed;inset:0;background:#1414148c;z-index:9000;display:flex;align-items:flex-start;justify-content:center;padding:28px 14px;overflow:auto;font:14px Inter,system-ui,sans-serif;color:#141414}" +
      ".fx-m{background:#fff;border-radius:14px;width:100%;max-width:760px;box-shadow:0 20px 60px #00000059;display:flex;flex-direction:column}" +
      ".fx-t{display:flex;justify-content:space-between;gap:12px;padding:16px 20px;background:#141414;color:#fff;border-radius:14px 14px 0 0;border-bottom:4px solid #FFD200}" +
      ".fx-t .k{font:700 11px Inter,sans-serif;letter-spacing:.6px;text-transform:uppercase;color:#FFD200}.fx-t h2{margin:2px 0 0;font:800 21px system-ui,sans-serif;text-transform:uppercase}.fx-t p{margin:4px 0 0;color:#cfcfc8;font-size:13px}" +
      ".fx-x{border:0;background:none;color:#fff;font-size:26px;width:36px;height:36px;border-radius:6px;cursor:pointer}.fx-x:hover{background:#ffffff1f}" +
      ".fx-c{padding:16px 20px;display:flex;flex-direction:column;gap:14px}.fx-s{display:flex;flex-direction:column;gap:8px}.fx-h{font:800 14px system-ui,sans-serif;text-transform:uppercase;letter-spacing:.3px;display:flex;align-items:center;gap:8px}.fx-h i{font-style:normal;width:22px;height:22px;border-radius:50%;background:#141414;color:#FFD200;font-size:12px;display:inline-flex;align-items:center;justify-content:center}" +
      ".fx-tempo{display:flex;gap:14px;flex-wrap:wrap;align-items:stretch}.fx-big{background:#141414;color:#fff;border-radius:12px;padding:12px 16px;min-width:190px;border-left:5px solid #FFD200}.fx-big small{display:block;color:#FFD200;font:700 11px Inter,sans-serif;text-transform:uppercase;letter-spacing:.5px}.fx-big b{font:800 30px system-ui,sans-serif;line-height:1.1}" +
      ".fx-vis{flex:1;min-width:240px;display:flex;flex-direction:column;gap:4px;font-size:13px}.fx-vis div{display:flex;justify-content:space-between;gap:8px;background:#F6F6F2;border-radius:8px;padding:6px 10px}.fx-warn{background:#FFF1D6;color:#7A4A00;border-radius:8px;padding:8px 10px;font-weight:600;font-size:13px}" +
      ".fx-pp{display:flex;flex-wrap:wrap;gap:6px}.fx-pp label{display:inline-flex;align-items:center;gap:6px;border:1.5px solid #D6D6CF;border-radius:20px;padding:5px 10px;cursor:pointer;font-weight:500}.fx-pp label:has(input:checked){border-color:#141414;background:#FFF6CC}.fx-pp input{accent-color:#141414}" +
      ".fx-tb{width:100%;border-collapse:collapse;font-size:13.5px}.fx-tb th{text-align:left;font:700 11px Inter,sans-serif;text-transform:uppercase;letter-spacing:.4px;color:#FFD200;background:#141414;padding:8px 10px}.fx-tb td{padding:7px 10px;border-bottom:1px solid #EEEEEA}.fx-tb .r{text-align:right;font-variant-numeric:tabular-nums}.fx-tb input{width:64px;min-height:34px;border:1px solid #BDBDB5;border-radius:6px;text-align:center;font:600 13px Inter,sans-serif}" +
      ".fx-sug{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#E3F1E6;color:#1E5A2D;border-radius:10px;padding:10px 12px;font-weight:600}.fx-sug button{margin-left:auto}" +
      ".fx-tot{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap}.fx-tot label{display:flex;flex-direction:column;gap:4px;font:600 12px Inter,sans-serif;text-transform:uppercase;color:#3d3d3d}.fx-tot input,.fx-in{min-height:42px;border:1px solid #BDBDB5;border-radius:8px;padding:8px 12px;font:600 15px Inter,sans-serif}.fx-tot input{width:170px}" +
      ".fx-dif{font-weight:700;font-size:13px;padding:6px 10px;border-radius:8px}.fx-dif.up{background:#E3F1E6;color:#1E5A2D}.fx-dif.dn{background:#FDE2E1;color:#8E1B1B}" +
      ".fx-b{border:1.5px solid #141414;background:#fff;border-radius:8px;padding:0 14px;min-height:40px;font:600 13px Inter,sans-serif;cursor:pointer}.fx-b:hover{background:#F1F1EC}.fx-b.y{background:#FFD200;border-color:#FFD200}.fx-b.y:hover{background:#F2C500}.fx-b.sm{min-height:32px;padding:0 10px}" +
      ".fx-a{display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid #E6E6E0;flex-wrap:wrap}.fx-err{background:#FDECEA;color:#8C1D18;border:1px solid #F5C2BE;border-radius:8px;padding:10px 12px;font-weight:500}.fx-dica{font-size:12.5px;color:#5a5a5a}" +
      ".fx-man{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.fx-man input{width:70px}" +
      ".fx-prev{background:#FFF4E6;border-radius:12px;padding:12px 14px;box-shadow:inset 0 0 0 1.5px #C2410C}.fx-prev .fx-h i{background:#C2410C;color:#fff}.fx-prev .fx-man input{width:18px;height:18px;accent-color:#C2410C}.fx-prev .fx-dica{color:#5a2a0a}" +
      ".fx-gar{background:#FFF1EF;border-radius:12px;padding:12px 14px;box-shadow:inset 0 0 0 1.5px #B3261E}.fx-gar .fx-h i{background:#B3261E;color:#fff}.fx-gar .fx-man{font-weight:600;min-height:36px}.fx-gar .fx-man input{width:18px;height:18px;accent-color:#141414}" +
      ".fx-cx{background:#E3ECF7;border-radius:12px;padding:12px 14px;box-shadow:inset 0 0 0 1.5px #1D3F6E}.fx-cxg{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}.fx-cxg label{display:flex;flex-direction:column;gap:4px;font:600 12px Inter,sans-serif;text-transform:uppercase;color:#1D3F6E}.fx-cxg .fx-in{background:#fff;width:100%;text-transform:none}.fx-cx .fx-dica{color:#1d2a3a}.fx-in.fx-falta{border:2px solid #B3261E}" +
      ".fx-orc{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#E7EFFF;color:#1D3F6E;border-radius:10px;padding:10px 12px;font-size:13.5px}.fx-orc button{margin-left:auto}" +
      ".fx-tb input[data-mp]{width:110px;text-align:right}.fx-geral{display:flex;justify-content:space-between;align-items:center;gap:12px;background:#141414;color:#fff;border-radius:10px;padding:12px 16px;font-weight:700}.fx-geral b{color:#FFD200;font-size:19px}.fx-geral small{display:block;font-weight:500;color:#bdbdb5;font-size:12px}";
    document.head.appendChild(s);
  }
  window.sgoFechamento = function (card, papelUsuario, ok) {
    css();
    var SG = (window.SGO && SGO.equipes) || {}, tabela = (SG.maoobra || []).slice();
    var eq = (SG.tecnicos || []).filter(function (t) { return t.equipe === card.tecnico; })[0];
    var pessoas = eq ? [eq.nome].concat(eq.outros || []) : (card.tecnico ? [card.tecnico] : []);
    var orcSv = (card.servicosOrc || []).filter(function (x) { return x && x.qtd > 0; }), orcTot = Math.round(orcSv.reduce(function (t, x) { return t + (Number(x.total) || 0); }, 0) * 100) / 100;
    var V = visitas(card), minCheck = V.reduce(function (s, v) { return s + v.min; }, 0);
    /* material a cobrar: adicionais usados em campo; sem orçamento, também o material aplicado (com orçamento ele já foi cobrado no orçamento) */
    var temOrc = !!(card.orcamento || card.orc);
    var mat = (card.itens || []).map(function (i) {
      var q = i.st === "extra" ? (parseInt(i.qtd, 10) || 1) : i.st === "aplicado" && !temOrc ? (parseInt(i.usado, 10) || 0) : 0;
      return q > 0 ? { nome: i.nome, pid: i.pid, qtd: q, origem: i.st === "extra" ? (i.origem === "empresa" ? "adicional · estoque da empresa" : "adicional · estoque do técnico") : "material da OS", preco: "", achou: null } : null;
    }).filter(Boolean);
    var matCarregando = mat.length > 0;
    if (mat.length) fetch("/api/estoque/precos", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-sgo": "1" }, body: JSON.stringify({ itens: mat.map(function (m) { return { nome: m.nome, pid: m.pid }; }) }) })
      .then(function (r) { return r.ok ? r.json() : { itens: [] }; })
      .then(function (j) { (j.itens || []).forEach(function (p, k) { var m = mat[k]; if (!m) return; m.achou = !!p.produto_id; m.codigo = p.codigo || ""; if (p.preco != null && m.preco === "") m.preco = Number(p.preco).toFixed(2).replace(".", ","); }); })
      .catch(function () {}).then(function () { matCarregando = false; if (document.body.contains(f)) desenhar(); });
    function r2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
    function nomeN(s) { return norm(s).replace(/[^a-z0-9]+/g, " ").trim(); }
    /* Comodato: cada material lançado a mais pelo técnico entra no comodato (recalcula a mensalidade com as
       mesmas condições do orçamento), é cobrado à parte ou não é cobrado (consumo / cortesia). */
    var C0 = card.comodato && card.comodato.ativo ? card.comodato : null;
    var DESTS = [["comodato", "Entra no comodato"], ["cobrar", "Cobrar à parte"], ["nao", "Não cobrar (consumo / cortesia)"]];
    function calcCom(base) {
      var pct = Number(C0.pct_mes) || 0, meses = Number(C0.meses) || 0, dep = Number(C0.pct_depreciacao) || 0, dp = Number(C0.desc_pct) || 0;
      if (!meses) return Number(C0.mensalidade) || 0;
      var taxa = r2(base * (pct / 100) * meses), parcela = Math.ceil((base + taxa) / meses), cheia = Math.round(parcela * (1 + dep / 100));
      return r2(cheia - r2(cheia * dp / 100));
    }
    if (C0) mat.forEach(function (m) { m.dest = ""; });
    // item que já estava no orçamento: mesmo preço unitário do orçamento (com o desconto do item)
    if (C0 && mat.length && card.orcamento && card.orcamento.id) fetch("/api/orcamento-ver/" + encodeURIComponent(card.orcamento.id), { credentials: "same-origin", headers: { "x-sgo": "1" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var mp = {};
        ((j && j.item && j.item.dados && j.item.dados.itens) || []).forEach(function (i) { if (i.tipo === "servico") return; mp[nomeN(i.descricao || i.nome)] = r2((Number(i.preco) || 0) * (1 - Math.min(100, Math.max(0, Number(i.desc) || 0)) / 100)); });
        mat.forEach(function (m) { var u = mp[nomeN(m.nome)]; if (u != null && u > 0) { m.preco = u.toFixed(2).replace(".", ","); m.doOrc = true; } });
      })
      .catch(function () {}).then(function () { if (document.body.contains(f)) desenhar(); });
    function comAcr() { return C0 ? r2(mat.reduce(function (t, m) { var p = num(m.preco); return t + (m.dest === "comodato" && isFinite(p) ? p * m.qtd : 0); }, 0)) : 0; }
    function totalMat() { return mat.reduce(function (t, m) { var p = num(m.preco); return t + (m.dest === "comodato" || m.dest === "nao" ? 0 : isFinite(p) ? p * m.qtd : 0); }, 0); }
    var st = {
      manual: !minCheck, horasMan: "", minMan: "",
      marcados: pessoas.slice(), aux: card.auxiliar || "",
      qtd: {}, valor: "", motivo: "", err: ""
    };
    /* Contrato de manutenção preventiva: a mensalidade já cobre a mão de obra (e, conforme o contrato, as peças).
       Na OS "Preventiva" vem marcado; numa corretiva do mesmo cliente a Assistência decide se o contrato cobre. */
    var PEC = { inclusas: "Peças incluídas no contrato", cobradas: "Peças cobradas à parte", avaliar: "Peças: avaliar em cada visita" };
    var ehPrev = card.tipo === "prev", pv = card.preventiva || null;
    st.cob = null;
    /* Retrabalho / garantia: confirmar no fechamento se foi mesmo (sem cobrança) ou se foi causa do cliente (cobra normal) */
    var vinc = card.vinculo && (card.tipo === "ret" || card.tipo === "gar") ? card.vinculo : null;
    var VNOME = { ret: "Retrabalho", gar: "Garantia" };
    var CAUSAS_SIM = [["instalacao", "Falha de instalação / serviço nosso"], ["equipamento", "Defeito do equipamento"]];
    var CAUSAS_NAO = [["cliente", "Intervenção do cliente (mexeu, desligou, outro técnico)"], ["mau_uso", "Mau uso"], ["externa", "Causa externa (raio, queda de energia, obra)"], ["sem_defeito", "Não era defeito (configuração, orientação)"]];
    st.gar = { conf: "", causa: "", constat: "" };
    function causaTxt(k) { var x = CAUSAS_SIM.concat(CAUSAS_NAO).filter(function (c) { return c[0] === k; })[0]; return x ? x[1] : ""; }
    function cobAtual() {
      if (vinc) { var sim = st.gar.conf === "sim"; return { mo: sim, mat: sim && mat.length > 0 }; }
      return { mo: !!(st.cob && st.cob.mo), mat: !!(st.cob && st.cob.mat && mat.length) };
    }
    var COBTXT = vinc ? "coberto pela " + (card.tipo === "gar" ? "garantia" : "garantia do serviço") : "coberto pelo contrato";
    function usarContrato(c) {
      var ant = st.cob;
      st.cob = { c: c, mo: ant ? ant.mo : ehPrev, mat: ant ? ant.mat : ehPrev && c.pecas === "inclusas" };
    }
    if (pv) usarContrato({ id: pv.id, cliente: card.cliente, freqNome: pv.freqNome || "", pecas: pv.pecas || "avaliar", omie: pv.omie || null });
    if (!vinc) fetch("/api/preventivas/cliente?" + (pv && pv.id ? "id=" + encodeURIComponent(pv.id) : "nome=" + encodeURIComponent(card.cliente || "")), { credentials: "same-origin", headers: { "x-sgo": "1" } })
      .then(function (r) { return r.ok ? r.json() : { contrato: null }; }).catch(function () { return { contrato: null }; })
      .then(function (j) { if (j && j.contrato) { usarContrato(j.contrato); if (document.body.contains(f)) desenhar(); } });
    /* OS de conectar monitoramento: empresa do Moni (padrão Âncora), conta conectada e empresa que fatura a mensalidade */
    var temMensal = !!(card.mensal && card.mensal.itens && card.mensal.itens.length);
    var ehCx = temMensal || (card.tipo === "monit" && norm(card.sub) === "conectar");
    var EMPM = [["angela", "Angela"], ["ancora", "Âncora"], ["belfer", "Belfer"]];
    function mensalDoMoni(nome) { var n = norm(nome); return n.indexOf("angela") >= 0 ? "angela" : n.indexOf("ancora") >= 0 ? "ancora" : n.indexOf("belfer") >= 0 ? "belfer" : ""; }
    /* Serviço mensal: o que foi conectado de fato (pode passar do orçado: mais um ponto, outro serviço) */
    var mOrcTot = temMensal ? r2(card.mensal.total) : 0, svcMes = [];
    st.mx = temMensal ? card.mensal.itens.map(function (i) { var q = Math.round(Number(i.qtd) || 0); return { codigo: i.codigo || "", descricao: i.descricao || "", unidade: i.unidade || "MÊS", preco: Number(i.preco) || 0, desc: Number(i.desc) || 0, orc: q, qtd: String(q), obs: i.obs || "" }; }) : [];
    st.ajMot = ""; st.ajAprov = "";
    if (temMensal) fetch("/api/precos", { credentials: "same-origin", headers: { "x-sgo": "1" } })
      .then(function (r) { return r.ok ? r.json() : { servicos: [] }; }).catch(function () { return { servicos: [] }; })
      .then(function (j) { svcMes = (j.servicos || []).filter(function (s) { return /mes/.test(norm(s.unidade)) && s.preco_venda != null; }); if (document.body.contains(f)) desenhar(); });
    function mxTot(x) { return r2((parseInt(x.qtd, 10) || 0) * (num(x.preco) || 0) * (1 - Math.min(100, Math.max(0, x.desc)) / 100)); }
    function mxTotal() { return r2(st.mx.reduce(function (t, x) { return t + mxTot(x); }, 0)); }
    function ajMensal() { return temMensal && Math.abs(mxTotal() - mOrcTot) > 0.009; }
    var cx0 = card.conexao || {};
    st.cx = { emp: cx0.moniEmpresa || 3, conta: cx0.conta || "", mensal: card.omieEmpresaMensal || "", mensalAuto: !card.omieEmpresaMensal, achada: null, buscando: false };
    var empresasMoni = [{ codigo: 3, nome: "ANCORA SEGURANCA" }], tBusca = null;
    function nomeEmpMoni(c) { var e = empresasMoni.filter(function (x) { return x.codigo === Number(c); })[0]; return e ? e.nome : "Empresa " + c; }
    function ajustarMensal() { if (st.cx.mensalAuto) st.cx.mensal = mensalDoMoni(nomeEmpMoni(st.cx.emp)); }
    function buscarConta() {
      clearTimeout(tBusca);
      var c = st.cx.conta.trim(); st.cx.achada = null;
      if (!c) { st.cx.buscando = false; return; }
      st.cx.buscando = true;
      tBusca = setTimeout(function () {
        var emp = st.cx.emp;
        fetch("/api/moni-ficha/achar?empresa=" + encodeURIComponent(emp) + "&conta=" + encodeURIComponent(c), { credentials: "same-origin", headers: { "x-sgo": "1" } })
          .then(function (r) { return r.ok ? r.json() : { conta: null }; }).catch(function () { return { conta: null }; })
          .then(function (j) { if (st.cx.conta.trim() !== c || st.cx.emp !== emp) return; st.cx.buscando = false; st.cx.achada = j.conta || false; if (document.body.contains(f)) desenhar(); });
      }, 450);
    }
    if (ehCx) {
      ajustarMensal();
      fetch("/api/moni-ficha/empresas", { credentials: "same-origin", headers: { "x-sgo": "1" } })
        .then(function (r) { return r.ok ? r.json() : { itens: [] }; }).catch(function () { return { itens: [] }; })
        .then(function (j) {
          if (j.itens && j.itens.length) empresasMoni = j.itens;
          if (!cx0.moniEmpresa) { var a = empresasMoni.filter(function (x) { return /ancora/.test(norm(x.nome)); })[0]; if (a) st.cx.emp = a.codigo; }
          ajustarMensal(); if (st.cx.conta) buscarConta(); if (document.body.contains(f)) desenhar();
        });
    }
    function minutos() { if (!st.manual) return minCheck; var h = parseInt(st.horasMan, 10) || 0, m = parseInt(st.minMan, 10) || 0; return h * 60 + m; }
    function sug() {
      var mi = minutos(), a = sugerir(tabela, "tec", mi), b = st.aux ? sugerir(tabela, "aux", mi) : null;
      if (!a && !b) return null;
      var q = {}, v = 0, t = [];
      [a, b].forEach(function (s) { if (!s) return; v += s.valor; Object.keys(s.qtd).forEach(function (k) { q[k] = (q[k] || 0) + s.qtd[k]; }); });
      tabela.forEach(function (x) { if (q[x.id]) t.push(q[x.id] + " × " + x.descricao); });
      return { valor: v, qtd: q, texto: t.join(" + "), horas: (a || b).horas };
    }
    function totalItens() { return tabela.reduce(function (s, x) { return s + (st.qtd[x.id] || 0) * (x.preco_venda || 0); }, 0); }
    function aplicarSug() { var s = sug(); st.qtd = s ? Object.assign({}, s.qtd) : {}; st.valor = ""; }
    aplicarSug();
    var f = document.createElement("div"); f.className = "fx-f";
    f.innerHTML = '<div class="fx-m" role="dialog" aria-modal="true" aria-labelledby="fx-tt"><div class="fx-t"><div><div class="k">OS ' + esc(card.num) + ' · fechamento</div><h2 id="fx-tt">Finalizar a OS</h2><p>' + esc(card.cliente || "") + (card.servico ? " · " + esc(card.servico) : "") + '</p></div><button type="button" class="fx-x" aria-label="Fechar">×</button></div><div class="fx-c" id="fx-c"></div><div class="fx-a"><button type="button" class="fx-b" data-x>Cancelar</button><button type="button" class="fx-b y" id="fx-ok">Confirmar e finalizar</button></div></div>';
    document.body.appendChild(f);
    function fechar() { f.remove(); document.removeEventListener("keydown", tecla); }
    function tecla(e) { if (e.key === "Escape") fechar(); }
    document.addEventListener("keydown", tecla);
    f.querySelector(".fx-x").onclick = fechar; f.querySelector("[data-x]").onclick = fechar;
    function desenhar() {
      var ae = document.activeElement, foco = null, pos = null;
      if (ae && f.contains(ae)) { foco = ae.id ? "#" + ae.id : ae.dataset && ae.dataset.q ? '[data-q="' + ae.dataset.q + '"]' : ae.dataset && ae.dataset.mp ? '[data-mp="' + ae.dataset.mp + '"]' : ae.dataset && ae.dataset.mx ? '[data-mx="' + ae.dataset.mx + '"]' : ae.dataset && ae.dataset.mxp ? '[data-mxp="' + ae.dataset.mxp + '"]' : null; try { pos = ae.selectionStart; } catch (e) { pos = null; } }
      var mi = minutos(), s = sug(), tot = totalItens(), fin = st.valor === "" ? tot : num(st.valor);
      var h = st.err ? '<div class="fx-err" role="alert">' + esc(st.err) + "</div>" : "";
      if (ehCx) {
        h += '<div class="fx-s fx-cx"><div class="fx-h"><i>✓</i>Conexão do monitoramento</div><div class="fx-cxg">' +
          '<label>Empresa no Moni<select id="fx-cxe" class="fx-in">' + empresasMoni.map(function (e) { return '<option value="' + e.codigo + '"' + (e.codigo === Number(st.cx.emp) ? " selected" : "") + ">" + e.codigo + " · " + esc(e.nome) + "</option>"; }).join("") + "</select></label>" +
          '<label>Número da conta conectada<input id="fx-cxc" class="fx-in" inputmode="numeric" maxlength="12" placeholder="Ex.: 0123" value="' + esc(st.cx.conta) + '"></label>' +
          (temMensal ? '<label>Empresa da mensalidade<select id="fx-cxm" class="fx-in' + (st.cx.mensal ? "" : " fx-falta") + '"><option value="">Escolha…</option>' + EMPM.map(function (x) { return '<option value="' + x[0] + '"' + (st.cx.mensal === x[0] ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") + "</select></label>" : "") +
          "</div>";
        var ac = st.cx.achada;
        h += '<div class="fx-dica">' + (!st.cx.conta.trim() ? "Informe a conta que o técnico conectou no Moni." : st.cx.buscando ? "Procurando a conta no Moni…" : ac ? "<b>Conta " + esc(ac.conta) + " no Moni:</b> " + esc(ac.nome) + (ac.enderecoCompleto ? " · " + esc(ac.enderecoCompleto) : "") + (ac.cancelada ? " · <b>cancelada no Moni</b>" : "") : "Conta ainda não encontrada no Moni (ele sincroniza a cada 15 min). Pode finalizar assim mesmo; ela entra quando aparecer.") + "</div>";
        if (temMensal) {
          var mt = mxTotal(), dm = r2(mt - mOrcTot);
          h += '<div class="fx-h" style="margin-top:4px"><i>$</i>O que foi conectado</div>';
          h += '<table class="fx-tb"><thead><tr><th>Serviço mensal</th><th class="r">Orçado</th><th class="r">Conectado</th><th class="r">Valor/mês</th></tr></thead><tbody>' + st.mx.map(function (x, k) {
            return "<tr><td>" + esc(x.descricao) + ' <span class="fx-dica">· ' + (x.novo ? "fora do orçamento" : brl(x.preco) + (x.desc ? " (−" + String(x.desc).replace(".", ",") + "%)" : "") + " cada") + "</span>" +
              (x.novo ? '<div class="fx-man" style="margin-top:4px"><span class="fx-dica">Valor unitário</span><input class="fx-in" inputmode="decimal" data-mxp="' + k + '" value="' + esc(x.preco) + '" style="width:110px" aria-label="Valor unitário de ' + esc(x.descricao) + '"><button type="button" class="fx-b sm" data-mxr="' + k + '">Remover</button></div>' : "") +
              '</td><td class="r">' + (x.novo ? "—" : x.orc) + '</td><td class="r"><input inputmode="numeric" data-mx="' + k + '" value="' + esc(x.qtd) + '" aria-label="Quantidade conectada de ' + esc(x.descricao) + '"></td><td class="r">' + brl(mxTot(x)) + "</td></tr>";
          }).join("") + "</tbody></table>";
          if (svcMes.length) h += '<select id="fx-mxa" class="fx-in" style="max-width:460px"><option value="">+ Adicionar outro serviço mensal…</option>' + svcMes.map(function (s2, k) { return '<option value="' + k + '">' + esc((s2.codigo ? s2.codigo + " · " : "") + s2.descricao) + " · " + brl(s2.preco_venda) + "/mês</option>"; }).join("") + "</select>";
          h += '<div class="fx-dica">Mensalidade orçada <b>' + brl(mOrcTot) + "/mês</b>" + (dm ? ' → conectada <b>' + brl(mt) + '/mês</b> <span class="fx-dif ' + (dm > 0 ? "up" : "dn") + '">' + (dm > 0 ? "+" : "−") + brl(Math.abs(dm)) + "</span>" : " · conectado igual ao orçado") + (card.mensal.prazo_meses ? " · " + card.mensal.prazo_meses + " meses" : "") + ". Ao finalizar, a conta fica como <b>contrato pendente</b> em Faturamento › Contratos / Monitoramento" + (dm ? ", já com o valor conectado" : "") + ".</div>";
        }
        h += "</div>";
      }
      if (C0) {
        var mOrcC = Number(C0.mensalidade) || 0, base0 = Number(C0.valor_base) || 0, acr = comAcr(), novaC = acr > 0 ? calcCom(r2(base0 + acr)) : mOrcC;
        h += '<div class="fx-s fx-cx"><div class="fx-h"><i>✓</i>Comodato · material a mais</div>';
        if (!mat.length) h += '<div class="fx-dica">O técnico não lançou material além do orçamento. A mensalidade do comodato continua <b>' + brl(mOrcC) + "/mês</b>.</div>";
        else {
          h += '<div class="fx-dica">Escolha o destino de cada item que o técnico lançou a mais. Equipamento que fica com o cliente entra no comodato; cabo, conector e fita costumam ser consumo.</div>';
          h += '<table class="fx-tb"><thead><tr><th>Produto</th><th class="r">Qtd.</th><th class="r">Valor unit.</th><th>Destino</th></tr></thead><tbody>' + mat.map(function (m, k) {
            return "<tr><td>" + esc(m.nome) + ' <span class="fx-dica">· ' + esc(m.origem) + (m.doOrc ? " · preço do orçamento" : m.achou === false ? " · sem cadastro" : "") + '</span></td><td class="r">' + m.qtd + '</td><td class="r"><input inputmode="decimal" data-mp="' + k + '" value="' + esc(m.preco) + '" placeholder="0,00" aria-label="Valor unitário de ' + esc(m.nome) + '"></td>' +
              '<td><select class="fx-in' + (m.dest ? "" : " fx-falta") + '" data-cd="' + k + '" style="min-height:34px;font-size:13px;padding:4px 8px" aria-label="Destino de ' + esc(m.nome) + '"><option value="">Escolha…</option>' + DESTS.map(function (d) { return '<option value="' + d[0] + '"' + (m.dest === d[0] ? " selected" : "") + ">" + d[1] + "</option>"; }).join("") + "</select></td></tr>";
          }).join("") + "</tbody></table>";
          h += '<div class="fx-dica">Mensalidade do comodato <b>' + brl(mOrcC) + "/mês</b>" + (acr > 0 ? ' → <b>' + brl(novaC) + '/mês</b> <span class="fx-dif up">+' + brl(r2(novaC - mOrcC)) + "</span> · valor dos equipamentos " + brl(base0) + " + " + brl(acr) + " = " + brl(r2(base0 + acr)) : "") +
            " · mesmas condições do orçamento: " + String(C0.pct_mes).replace(".", ",") + "% ao mês, " + C0.meses + " meses" + (Number(C0.pct_depreciacao) ? ", depreciação " + String(C0.pct_depreciacao).replace(".", ",") + "%" : "") + (Number(C0.desc_pct) ? ", desconto " + String(C0.desc_pct).replace(".", ",") + "%" : "") + ".</div>";
        }
        h += "</div>";
      }
      if (ajMensal() || comAcr() > 0) {
        h += '<div class="fx-s fx-gar"><div class="fx-h"><i>!</i>Diferença em relação ao orçamento · obrigatório</div>' +
          '<label class="fx-dica" for="fx-ajm">Motivo</label><input id="fx-ajm" class="fx-in" maxlength="300" value="' + esc(st.ajMot) + '" placeholder="Ex.: cliente pediu mais uma câmera na hora da instalação">' +
          '<label class="fx-dica" for="fx-aja">Quem aprovou com o cliente</label><input id="fx-aja" class="fx-in" maxlength="160" value="' + esc(st.ajAprov) + '" placeholder="Ex.: João (cliente) aprovou por WhatsApp com o Gabriel">' +
          '<div class="fx-dica">O orçamento original não muda. O orçado e o ajustado ficam no histórico da OS.</div></div>';
      }
      var cb0 = cobAtual(), cobMO = cb0.mo, cobMat = cb0.mat;
      if (vinc) {
        var lista = st.gar.conf === "sim" ? CAUSAS_SIM : st.gar.conf === "nao" ? CAUSAS_NAO : [];
        h += '<div class="fx-s fx-gar"><div class="fx-h"><i>!</i>' + VNOME[card.tipo] + " da OS " + esc(vinc.origemNum || "") + " · confirmação obrigatória</div>" +
          '<div class="fx-dica"><b>Problema relatado:</b> ' + esc(vinc.problema || "") + (vinc.origemTec ? " · OS original executada por " + esc(vinc.origemTec) : "") + (vinc.dentroPrazo === false ? " · <b>aberta fora do prazo</b>" : "") + "</div>" +
          '<div class="fx-dica"><b>O que a equipe constatou no cliente?</b></div>' +
          '<label class="fx-man"><input type="radio" name="fx-gc" value="sim"' + (st.gar.conf === "sim" ? " checked" : "") + ">Foi mesmo " + VNOME[card.tipo].toLowerCase() + ": não cobrar</label>" +
          '<label class="fx-man"><input type="radio" name="fx-gc" value="nao"' + (st.gar.conf === "nao" ? " checked" : "") + ">Não foi: intervenção do cliente ou causa externa · cobrar do cliente</label>";
        if (lista.length) h += '<label class="fx-dica" for="fx-gca">Causa</label><select id="fx-gca" class="fx-in' + (st.gar.causa ? "" : " fx-falta") + '" style="max-width:420px"><option value="">Escolha…</option>' + lista.map(function (x) { return '<option value="' + x[0] + '"' + (st.gar.causa === x[0] ? " selected" : "") + ">" + esc(x[1]) + "</option>"; }).join("") + "</select>";
        if (st.gar.conf) h += '<label class="fx-dica" for="fx-gco">' + (st.gar.conf === "nao" ? "O que foi constatado (obrigatório)" : "O que foi constatado (opcional)") + '</label><input id="fx-gco" class="fx-in" maxlength="300" value="' + esc(st.gar.constat) + '" placeholder="' + (st.gar.conf === "nao" ? "Ex.: cliente trocou o roteador e desconectou o DVR" : "Ex.: conector do sensor da sala estava solto") + '">';
        if (st.gar.conf === "sim") h += '<div class="fx-dica">Mão de obra e material ficam registrados como custo da empresa, sem cobrança. O valor abaixo vale como referência.</div>';
        if (st.gar.conf === "nao") h += '<div class="fx-dica">Fechamento normal: a mão de obra e o material são cobrados do cliente e a OS vai para a Omie.</div>';
        h += "</div>";
      }
      if (st.cob) {
        var cc = st.cob.c;
        h += '<div class="fx-s fx-prev"><div class="fx-h"><i>✓</i>Contrato de manutenção preventiva</div><div class="fx-dica">' + esc(cc.cliente || card.cliente || "") + (cc.freqNome ? " · " + esc(cc.freqNome) : "") + (cc.omie ? " · contrato Omie " + esc(cc.omie.numero || "") + (cc.omie.valor != null ? " (" + brl(cc.omie.valor) + "/mês)" : "") + (cc.valorPrev != null && cc.valorPrev !== cc.omie.valor ? " · preventiva " + brl(cc.valorPrev) + "/mês" : "") : "") + " · " + esc(PEC[cc.pecas] || "") + "</div>";
        if (!ehPrev) h += '<div class="fx-dica"><b>Esta OS não é a preventiva do calendário.</b> Marque abaixo só se o contrato cobrir este atendimento.</div>';
        h += '<label class="fx-man"><input type="checkbox" id="fx-cmo"' + (cobMO ? " checked" : "") + ">Mão de obra coberta pelo contrato (não cobrar)</label>";
        if (mat.length) h += '<label class="fx-man"><input type="checkbox" id="fx-cmat"' + (st.cob.mat ? " checked" : "") + ">Material coberto pelo contrato (não cobrar)</label>";
        if (cobMO) h += '<div class="fx-dica">O tempo do técnico continua registrado para o relatório de preventivas. A mão de obra abaixo vale só como referência de custo.</div>';
        h += "</div>";
      }
      // 1. tempo
      h += '<div class="fx-s"><div class="fx-h"><i>1</i>Tempo no cliente</div><div class="fx-tempo"><div class="fx-big"><small>' + (st.manual ? "Informado à mão" : "Pelo check-in e check-out") + "</small><b>" + (mi ? durTxt(mi) : "—") + "</b></div>";
      if (V.length) h += '<div class="fx-vis">' + V.map(function (v, i) { return "<div><span>" + (V.length > 1 ? i + 1 + "ª ida · " : "") + hm(v.ci) + " → " + (v.co ? hora(v.co) : v.fim ? hora(v.fim) + " (sem check-out)" : "sem check-out") + (v.pausaMin ? " · pausada " + durTxt(v.pausaMin) : "") + "</span><b>" + (v.min ? durTxt(v.min) : "—") + "</b></div>"; }).join("") + "</div>";
      h += "</div>";
      if (!V.length) h += '<div class="fx-warn">Esta OS não tem check-in e check-out no app. Informe o tempo que a equipe ficou no cliente.</div>';
      else if (V.some(function (v) { return v.semCo; })) h += '<div class="fx-warn">Uma das idas ficou sem check-out. O tempo foi contado até a OS sair da execução; confira com o técnico.</div>';
      h += '<label class="fx-man" style="font-weight:500"><input type="checkbox" id="fx-mck"' + (st.manual ? " checked" : "") + (V.length ? "" : " disabled") + ' style="width:18px;height:18px;accent-color:#141414">Corrigir o tempo à mão</label>';
      if (st.manual) h += '<div class="fx-man"><input class="fx-in" id="fx-hh" inputmode="numeric" value="' + esc(st.horasMan) + '" aria-label="Horas"> h <input class="fx-in" id="fx-mm" inputmode="numeric" value="' + esc(st.minMan) + '" aria-label="Minutos"> min</div>';
      h += "</div>";
      // 2. quem executou
      h += '<div class="fx-s"><div class="fx-h"><i>2</i>Quem executou</div><div class="fx-dica">' + esc(card.tecnico || "Equipe não informada") + ". Desmarque quem não foi.</div>";
      h += '<div class="fx-pp">' + pessoas.map(function (p, i) { return '<label><input type="checkbox" data-p="' + i + '"' + (st.marcados.indexOf(p) >= 0 ? " checked" : "") + ">" + esc(p) + (i === 0 && eq ? " · principal" : "") + "</label>"; }).join("") + "</div>";
      var auxs = (SG.auxiliares || []).map(function (a) { return a.nome; });
      if (st.aux && auxs.indexOf(st.aux) < 0) auxs.unshift(st.aux);
      h += '<label class="fx-dica" for="fx-aux">Auxiliar técnico</label><select id="fx-aux" class="fx-in" style="max-width:320px"><option value="">Sem auxiliar</option>' + auxs.map(function (a) { return "<option" + (a === st.aux ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("") + "</select></div>";
      // 3. mão de obra
      h += '<div class="fx-s"><div class="fx-h"><i>3</i>Mão de obra</div>';
      if (orcSv.length) h += '<div class="fx-orc"><div><b>Previsto no orçamento' + (card.orc ? " " + esc(card.orc) : "") + ':</b> ' + esc(orcSv.map(function (x) { return (Math.round(x.qtd * 100) / 100).toString().replace(".", ",") + " × " + x.descricao; }).join(" + ")) + " = " + brl(orcTot) + '</div><button type="button" class="fx-b sm" id="fx-uo">Usar o do orçamento</button></div>';
      if (!tabela.length) h += '<div class="fx-warn">Nenhuma mão de obra com valor em Cadastros › Mão de obra. Informe o valor final abaixo.</div>';
      else {
        h += s ? '<div class="fx-sug">Sugestão pelo tempo (' + s.horas + (s.horas === 1 ? " hora cobrada" : " horas cobradas") + "): " + esc(s.texto) + " = " + brl(s.valor) + '<button type="button" class="fx-b sm" id="fx-us">Usar sugestão</button></div>' : '<div class="fx-warn">Sem tempo registrado, não há sugestão. Escolha as quantidades.</div>';
        h += '<table class="fx-tb"><thead><tr><th>Mão de obra</th><th class="r">Valor</th><th class="r">Qtd.</th><th class="r">Subtotal</th></tr></thead><tbody>' + tabela.map(function (x) { var q = st.qtd[x.id] || 0; return "<tr><td>" + esc(x.descricao) + (x.categoria ? ' <span class="fx-dica">· ' + esc(x.categoria) + "</span>" : "") + '</td><td class="r">' + brl(x.preco_venda) + " /" + esc(String(x.unidade || "").toLowerCase()) + '</td><td class="r"><input inputmode="numeric" data-q="' + x.id + '" value="' + q + '" aria-label="Quantidade de ' + esc(x.descricao) + '"></td><td class="r">' + brl(q * (x.preco_venda || 0)) + "</td></tr>"; }).join("") + "</tbody></table>";
      }
      h += '<div class="fx-tot"><label>' + (cobMO ? "Mão de obra de referência (não cobrada)" : "Valor final da mão de obra") + '<input id="fx-val" inputmode="decimal" placeholder="' + esc(tot.toLocaleString("pt-BR", { minimumFractionDigits: 2 })) + '" value="' + esc(st.valor) + '"></label>';
      if (!cobMO && s && isFinite(fin) && Math.abs(fin - s.valor) > 0.009) h += '<span class="fx-dif ' + (fin > s.valor ? "up" : "dn") + '">' + (fin > s.valor ? "+" : "−") + brl(Math.abs(fin - s.valor)) + " em relação à sugestão</span>";
      h += "</div>";
      var precisa = !cobMO && s && isFinite(fin) && Math.abs(fin - s.valor) > 0.009;
      if (precisa || (!s && !cobMO)) h += '<label class="fx-dica" for="fx-mot">' + (s ? "Motivo do ajuste (obrigatório)" : "Observação (opcional)") + '</label><input id="fx-mot" class="fx-in" maxlength="300" value="' + esc(st.motivo) + '" placeholder="Ex.: cliente com contrato, cobrar só a visita">';
      h += '<div class="fx-dica">Em branco, vale a soma da tabela acima. O material já foi conferido na etapa Executado.</div></div>';
      // 4. material a cobrar
      var vm = totalMat();
      h += '<div class="fx-s"><div class="fx-h"><i>4</i>' + (cobMat ? "Material usado (" + COBTXT + ")" : "Material a cobrar do cliente") + "</div>";
      if (C0 && mat.length) {
        var cob = mat.filter(function (m) { return m.dest === "cobrar"; });
        h += cob.length ? '<table class="fx-tb"><thead><tr><th>Produto</th><th class="r">Qtd.</th><th class="r">Valor unit.</th><th class="r">Subtotal</th></tr></thead><tbody>' + cob.map(function (m) { var p = num(m.preco); return "<tr><td>" + esc(m.nome) + '</td><td class="r">' + m.qtd + '</td><td class="r">' + brl(isFinite(p) ? p : 0) + '</td><td class="r">' + brl(isFinite(p) ? p * m.qtd : 0) + "</td></tr>"; }).join("") + "</tbody></table>" : '<div class="fx-dica">Nenhum item marcado como "Cobrar à parte" no quadro do comodato.</div>';
      } else if (!mat.length) h += '<div class="fx-dica">' + (temOrc ? "O material desta OS já está no orçamento" + (card.orc ? " " + esc(card.orc) : "") + ". Nenhum item adicional para cobrar." : "Nenhum material usado nesta OS.") + "</div>";
      else {
        if (matCarregando) h += '<div class="fx-dica">Buscando os preços no cadastro de produtos…</div>';
        h += '<table class="fx-tb"><thead><tr><th>Produto</th><th class="r">Qtd.</th><th class="r">Valor unit.</th><th class="r">Subtotal</th></tr></thead><tbody>' + mat.map(function (m, k) { var p = num(m.preco); return "<tr><td>" + esc(m.nome) + ' <span class="fx-dica">· ' + esc(m.origem) + (m.achou === false ? " · sem cadastro" : "") + '</span></td><td class="r">' + m.qtd + '</td><td class="r"><input inputmode="decimal" data-mp="' + k + '" value="' + esc(m.preco) + '" placeholder="0,00" aria-label="Valor unitário de ' + esc(m.nome) + '"></td><td class="r">' + brl(isFinite(p) ? p * m.qtd : 0) + "</td></tr>"; }).join("") + "</tbody></table>";
        if (cobMat) h += '<div class="fx-dica"><b>' + (vinc ? "Coberto pela garantia" : "Coberto pelo contrato de preventiva") + ':</b> o material fica registrado na OS, mas não é cobrado.</div>';
        if (temOrc) h += '<div class="fx-dica">O material previsto no orçamento' + (card.orc ? " " + esc(card.orc) : "") + ' já foi cobrado nele; aqui entram só os adicionais.</div>';
        h += '<div class="fx-dica">Preço de venda do cadastro; pode ajustar. O material sai do estoque quando a OS é executada.</div>';
      }
      h += "</div>";
      var finC = cobMO ? 0 : isFinite(fin) ? fin : 0, vmC = cobMat ? 0 : vm;
      h += '<div class="fx-geral"><span>Valor fechado do atendimento<small>Mão de obra ' + (cobMO ? (vinc ? "coberta pela garantia" : "coberta pelo contrato") : brl(finC)) + (mat.length ? " + material " + (cobMat ? COBTXT : brl(vmC)) : "") + "</small></span><b>" + brl(finC + vmC) + "</b></div>";
      var c = f.querySelector("#fx-c"); c.innerHTML = h;
      ligar();
      var el = foco && f.querySelector(foco);
      if (el) { el.focus(); try { if (pos != null && el.setSelectionRange) el.setSelectionRange(pos, pos); } catch (e) {} }
    }
    function ligar() {
      var q = function (s) { return f.querySelector(s); };
      Array.prototype.forEach.call(f.querySelectorAll("input,select"), function (x) { x.addEventListener("input", function () { st.err = ""; var e = f.querySelector(".fx-err"); if (e) e.remove(); }); });
      q("#fx-mck").onchange = function () { st.manual = this.checked || !minCheck; if (st.manual && !st.horasMan && minCheck) { st.horasMan = String(Math.floor(minCheck / 60)); st.minMan = String(Math.round(minCheck % 60)); } aplicarSug(); desenhar(); };
      if (q("#fx-hh")) { q("#fx-hh").oninput = function () { st.horasMan = this.value.replace(/\D/g, ""); aplicarSug(); desenhar(); }; q("#fx-mm").oninput = function () { st.minMan = this.value.replace(/\D/g, ""); aplicarSug(); desenhar(); }; }
      Array.prototype.forEach.call(f.querySelectorAll("[data-p]"), function (b) { b.onchange = function () { var p = pessoas[+b.dataset.p]; st.marcados = st.marcados.filter(function (x) { return x !== p; }); if (b.checked) st.marcados.push(p); }; });
      q("#fx-aux").onchange = function () { st.aux = this.value; aplicarSug(); desenhar(); };
      if (q("#fx-cxe")) q("#fx-cxe").onchange = function () { st.cx.emp = Number(this.value); ajustarMensal(); buscarConta(); desenhar(); };
      if (q("#fx-cxc")) q("#fx-cxc").oninput = function () { st.cx.conta = this.value.replace(/[^0-9A-Za-z-]/g, ""); buscarConta(); desenhar(); };
      if (q("#fx-cxm")) q("#fx-cxm").onchange = function () { st.cx.mensal = this.value; st.cx.mensalAuto = false; desenhar(); };
      if (q("#fx-uo")) q("#fx-uo").onclick = function () { st.qtd = {}; orcSv.forEach(function (x) { if (tabela.some(function (t) { return t.id === x.mo_id; })) st.qtd[x.mo_id] = (st.qtd[x.mo_id] || 0) + Math.round(x.qtd); }); st.valor = orcTot.toFixed(2).replace(".", ","); var sg = sug(); st.motivo = sg && Math.abs(orcTot - sg.valor) > 0.009 ? "Conforme o orçamento" + (card.orc ? " " + card.orc : "") : ""; st.err = ""; desenhar(); };
      Array.prototype.forEach.call(f.querySelectorAll('input[name="fx-gc"]'), function (r) { r.onchange = function () { if (st.gar.conf !== this.value) st.gar.causa = this.value === "sim" ? (card.tipo === "gar" ? "equipamento" : "instalacao") : ""; st.gar.conf = this.value; st.err = ""; desenhar(); }; });
      if (q("#fx-gca")) q("#fx-gca").onchange = function () { st.gar.causa = this.value; st.err = ""; desenhar(); };
      if (q("#fx-gco")) q("#fx-gco").oninput = function () { st.gar.constat = this.value; };
      if (q("#fx-cmo")) q("#fx-cmo").onchange = function () { st.cob.mo = this.checked; st.err = ""; desenhar(); };
      if (q("#fx-cmat")) q("#fx-cmat").onchange = function () { st.cob.mat = this.checked; desenhar(); };
      if (q("#fx-us")) q("#fx-us").onclick = function () { aplicarSug(); st.motivo = ""; desenhar(); };
      Array.prototype.forEach.call(f.querySelectorAll("[data-q]"), function (i) { i.oninput = function () { st.qtd[i.dataset.q] = Math.max(0, Math.min(999, parseInt(i.value, 10) || 0)); desenhar(); }; });
      q("#fx-val").oninput = function () { st.valor = this.value; desenhar(); };
      if (q("#fx-mot")) q("#fx-mot").oninput = function () { st.motivo = this.value; };
      Array.prototype.forEach.call(f.querySelectorAll("[data-mp]"), function (i) { i.oninput = function () { mat[+i.dataset.mp].preco = i.value; desenhar(); }; });
      Array.prototype.forEach.call(f.querySelectorAll("[data-cd]"), function (s) { s.onchange = function () { mat[+s.dataset.cd].dest = this.value; st.err = ""; desenhar(); }; });
      Array.prototype.forEach.call(f.querySelectorAll("[data-mx]"), function (i) { i.oninput = function () { st.mx[+i.dataset.mx].qtd = i.value.replace(/\D/g, "").slice(0, 4); desenhar(); }; });
      Array.prototype.forEach.call(f.querySelectorAll("[data-mxp]"), function (i) { i.oninput = function () { st.mx[+i.dataset.mxp].preco = i.value; desenhar(); }; });
      Array.prototype.forEach.call(f.querySelectorAll("[data-mxr]"), function (b) { b.onclick = function () { st.mx.splice(+b.dataset.mxr, 1); desenhar(); }; });
      if (q("#fx-mxa")) q("#fx-mxa").onchange = function () {
        var s2 = svcMes[+this.value]; if (!s2) return;
        var ja = st.mx.filter(function (x) { return x.codigo && x.codigo === s2.codigo; })[0];
        if (ja) ja.qtd = String((parseInt(ja.qtd, 10) || 0) + 1);
        else st.mx.push({ codigo: s2.codigo || "", descricao: s2.descricao, unidade: s2.unidade || "MÊS", preco: Number(s2.preco_venda).toFixed(2).replace(".", ","), desc: 0, orc: 0, qtd: "1", obs: "", novo: true });
        desenhar();
      };
      if (q("#fx-ajm")) q("#fx-ajm").oninput = function () { st.ajMot = this.value; };
      if (q("#fx-aja")) q("#fx-aja").oninput = function () { st.ajAprov = this.value; };
    }
    f.querySelector("#fx-ok").onclick = function () {
      var mi = Math.round(minutos()), s = sug(), tot = totalItens(), fin = st.valor === "" ? tot : num(st.valor);
      var cb1 = cobAtual(), cobMO = cb1.mo, cobMat = cb1.mat;
      st.err = "";
      if (vinc && !st.gar.conf) st.err = "Confirme se foi mesmo " + VNOME[card.tipo].toLowerCase() + " ou se foi causa do cliente.";
      else if (vinc && !st.gar.causa) st.err = "Escolha a causa do problema.";
      else if (vinc && st.gar.conf === "nao" && st.gar.constat.trim().length < 5) st.err = "Descreva o que foi constatado no cliente (por que não é garantia).";
      if (st.err) { desenhar(); return; }
      // OS de monitoramento com serviço mensal: a empresa que fatura a mensalidade é obrigatória
      if (ehCx && !st.cx.conta.trim()) st.err = "Informe o número da conta conectada no Moni.";
      else if (temMensal && !st.cx.mensal) st.err = "Escolha a Empresa da mensalidade (Angela, Âncora ou Belfer).";
      else if (temMensal && st.mx.some(function (x) { return x.novo && !(num(x.preco) > 0); })) st.err = "Informe o valor unitário do serviço mensal adicionado.";
      else if (temMensal && !(mxTotal() > 0)) st.err = "A mensalidade conectada ficou zerada. Confira as quantidades conectadas.";
      else if (C0 && mat.some(function (m) { return !m.dest; })) st.err = "Escolha o destino de cada material lançado a mais: comodato, cobrar à parte ou não cobrar.";
      else if (C0 && mat.some(function (m) { return m.dest === "comodato" && !(num(m.preco) > 0); })) st.err = "Informe o valor unitário dos itens que entram no comodato.";
      else if ((ajMensal() || comAcr() > 0) && st.ajMot.trim().length < 5) st.err = "Explique o motivo da diferença em relação ao orçamento.";
      else if ((ajMensal() || comAcr() > 0) && st.ajAprov.trim().length < 3) st.err = "Informe quem aprovou a diferença com o cliente.";
      else if (!(mi > 0)) st.err = "Informe o tempo no cliente.";
      else if (!st.marcados.length) st.err = "Marque pelo menos um técnico que executou.";
      else if (!isFinite(fin) || fin < 0) st.err = "Valor final da mão de obra inválido.";
      else if (!cobMO && s && Math.abs(fin - s.valor) > 0.009 && !st.motivo.trim()) st.err = "Explique o motivo do ajuste da mão de obra.";
      else if (mat.some(function (m) { var p = num(m.preco); return m.preco !== "" && (!isFinite(p) || p < 0); })) st.err = "Confira o valor unitário do material.";
      if (st.err) { desenhar(); return; }
      fin = Math.round(fin * 100) / 100;
      var itens = tabela.filter(function (x) { return st.qtd[x.id] > 0; }).map(function (x) { return { id: x.id, descricao: x.descricao, unidade: x.unidade, categoria: x.categoria || "", qtd: st.qtd[x.id], preco: x.preco_venda }; });
      var quem = (window.EU && EU.nome) || papelUsuario || "Assistência";
      var fe = {
        quando: Date.now(), por: quem, minutos: mi, manual: !!st.manual, minCheck: Math.round(minCheck),
        visitas: V.map(function (v) { return { ci: v.ci, co: v.co, min: Math.round(v.min), pausaMin: v.pausaMin || 0 }; }),
        equipe: card.tecnico || "", pessoas: st.marcados.slice(), auxiliar: st.aux || null,
        mo: itens, valorItens: Math.round(tot * 100) / 100, valorMO: cobMO ? 0 : fin,
        sugestao: s ? { valor: s.valor, texto: s.texto, horas: s.horas } : null,
        ajuste: !cobMO && s && Math.abs(fin - s.valor) > 0.009 ? st.motivo.trim() : null, obs: !cobMO && !s && st.motivo.trim() ? st.motivo.trim() : null
      };
      fe.mat = mat.map(function (m) { var p = num(m.preco), v = isFinite(p) ? Math.round(p * 100) / 100 : 0; if (C0 && m.dest === "comodato") return { descricao: m.nome, codigo: m.codigo || "", qtd: m.qtd, preco: v, comodato: true, origem: m.origem }; if (C0 && m.dest === "nao") return { descricao: m.nome, codigo: m.codigo || "", qtd: m.qtd, preco: 0, precoRef: v, coberto: true, naoCobrado: true, origem: m.origem }; return cobMat ? { descricao: m.nome, codigo: m.codigo || "", qtd: m.qtd, preco: 0, precoRef: v, coberto: true, origem: m.origem } : { descricao: m.nome, codigo: m.codigo || "", qtd: m.qtd, preco: v, origem: m.origem }; });
      fe.valorMat = Math.round(fe.mat.reduce(function (t, m) { return t + (m.comodato ? 0 : m.qtd * m.preco); }, 0) * 100) / 100;
      var quemAj = (window.EU && EU.nome) || papelUsuario || "Assistência";
      if (C0 && comAcr() > 0) {
        var acrF = comAcr(), baseF = r2((Number(C0.valor_base) || 0) + acrF);
        fe.comodatoAjuste = {
          mensalidadeOrc: Number(C0.mensalidade) || 0, valorBaseOrc: Number(C0.valor_base) || 0, acrescimo: acrF, valorBase: baseF, mensalidade: calcCom(baseF),
          itens: fe.mat.filter(function (m) { return m.comodato; }).map(function (m) { return { descricao: m.descricao, codigo: m.codigo, qtd: m.qtd, preco: m.preco }; }),
          motivo: st.ajMot.trim(), aprovadoPor: st.ajAprov.trim(), quando: Date.now(), por: quemAj
        };
      }
      if (ajMensal()) {
        var itensMx = st.mx.filter(function (x) { return (parseInt(x.qtd, 10) || 0) > 0; }).map(function (x) { var q = parseInt(x.qtd, 10) || 0; return { codigo: x.codigo, descricao: x.descricao, unidade: x.unidade, qtd: q, preco: r2(num(x.preco)), desc: x.desc, total: mxTot(x), obs: x.obs, qtdOrc: x.orc || 0 }; });
        fe.mensalAjuste = { totalOrc: mOrcTot, total: mxTotal(), itens: itensMx, motivo: st.ajMot.trim(), aprovadoPor: st.ajAprov.trim(), quando: Date.now(), por: quemAj };
      }
      fe.valorTotal = Math.round((fe.valorMO + fe.valorMat) * 100) / 100;
      if (vinc) {
        var vsim = st.gar.conf === "sim";
        fe.vinculo = {
          tipo: card.tipo, origemId: vinc.origemId || null, origemNum: vinc.origemNum || "", confirmado: vsim,
          causa: st.gar.causa, causaTxt: causaTxt(st.gar.causa), constatacao: st.gar.constat.trim() || null, origemTec: vinc.origemTec || ""
        };
        if (vsim) fe.cobertura = {
          tipo: card.tipo === "gar" ? "garantia" : "retrabalho", origemNum: vinc.origemNum || "", cliente: card.cliente || "",
          mo: cobMO, mat: cobMat, valorMORef: cobMO ? fin : 0,
          valorMatRef: cobMat ? Math.round(fe.mat.reduce(function (t, m) { return t + m.qtd * (m.precoRef || 0); }, 0) * 100) / 100 : 0
        };
      }
      if (!vinc && st.cob && (cobMO || cobMat)) {
        var c0 = st.cob.c;
        fe.cobertura = {
          tipo: "preventiva", preventivaId: c0.id || null, cliente: c0.cliente || card.cliente || "",
          contratoOmie: c0.omie ? { id: c0.omie.id, numero: c0.omie.numero || "", valor: c0.omie.valor == null ? null : c0.omie.valor, valorPrev: c0.valorPrev == null ? null : c0.valorPrev } : null,
          mo: cobMO, mat: cobMat, valorMORef: cobMO ? fin : 0,
          valorMatRef: cobMat ? Math.round(fe.mat.reduce(function (t, m) { return t + m.qtd * (m.precoRef || 0); }, 0) * 100) / 100 : 0
        };
      }
      fe.resumo = (vinc ? (st.gar.conf === "sim" ? VNOME[card.tipo] + (card.tipo === "gar" ? " confirmada (" : " confirmado (") + causaTxt(st.gar.causa) + ") · " : VNOME[card.tipo] + (card.tipo === "gar" ? " negada (" : " negado (") + causaTxt(st.gar.causa) + ": " + st.gar.constat.trim() + ") · cobrado do cliente · ") : "") + "tempo no cliente " + durTxt(mi) + (st.manual ? " (corrigido à mão)" : "") + (cobMO ? " · mão de obra " + (vinc ? "coberta pela garantia" : "coberta pelo contrato de preventiva") + " (referência " + brl(fin) + ")" : " · mão de obra " + brl(fin) + (fe.ajuste ? " (ajustada: " + fe.ajuste + ")" : s ? " (conforme sugestão)" : "")) + (fe.mat.length ? " · material " + (cobMat ? COBTXT : brl(fe.valorMat)) + " · total " + brl(fe.valorTotal) : "");
      fe.valorTxt = brl(fe.valorTotal);
      if (fe.mensalAjuste) fe.resumo += " · mensalidade conectada " + brl(fe.mensalAjuste.total) + "/mês (orçado " + brl(fe.mensalAjuste.totalOrc) + "; " + fe.mensalAjuste.motivo + "; aprovado por " + fe.mensalAjuste.aprovadoPor + ")";
      if (fe.comodatoAjuste) fe.resumo += " · comodato recalculado " + brl(fe.comodatoAjuste.mensalidadeOrc) + " → " + brl(fe.comodatoAjuste.mensalidade) + "/mês (+" + brl(fe.comodatoAjuste.acrescimo) + " em equipamentos; " + fe.comodatoAjuste.motivo + "; aprovado por " + fe.comodatoAjuste.aprovadoPor + ")";
      if (C0 && mat.some(function (m) { return m.dest === "nao"; })) fe.resumo += " · material a mais sem cobrança: " + mat.filter(function (m) { return m.dest === "nao"; }).map(function (m) { return m.qtd + "× " + m.nome; }).join(", ");
      if (ehCx) {
        var ach = st.cx.achada || null;
        fe.conexao = { moniEmpresa: Number(st.cx.emp), moniEmpresaNome: nomeEmpMoni(st.cx.emp), conta: st.cx.conta.trim(), contaNome: ach ? ach.nome : null, empresaMensal: temMensal ? st.cx.mensal : null, quando: Date.now(), por: quem };
        fe.resumo += " · conectada a conta " + fe.conexao.conta + " (" + fe.conexao.moniEmpresaNome + ")" + (temMensal ? " · mensalidade na " + EMPM.filter(function (x) { return x[0] === st.cx.mensal; })[0][1] : "");
      }
      fechar(); ok(fe);
    };
    desenhar();
  };
})();

}
