import{ACOES as U,rotulo as _,minha as ia,ckAplica,ckItemOk,ckForaDaFaixa}from"./regras.js";
/* Meu estoque no App do Técnico · v26 (anexado ao /tecnico/app.js)
   Confirmar retirada, ver o que está comigo, devolver ao Estoque e usar material do meu estoque na OS. */
const ES = {
  d: null, carregando: !1, erro: null, em: 0,
  q3(n) { return Math.round((Number(n) || 0) * 1e3) / 1e3; },
  nf(n) { return ES.q3(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 }); },
  un(i) { return String(i.unidade || "un").toLowerCase(); },
  disp(i) { return ES.q3(i.saldo - (i.reservado || 0)); },
  async api(m, u, b) {
    const r = await fetch(u, { method: m, credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json", "x-sgo": "1" }, body: b ? JSON.stringify(b) : void 0 });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || (navigator.onLine === !1 ? "Sem internet agora." : "Falha (" + r.status + ")"));
    return j;
  },
  async atualizar(forcar) {
    if (ES.carregando || (!forcar && ES.d && Date.now() - ES.em < 6e4)) return;
    ES.carregando = !0;
    try {
      ES.d = await ES.api("GET", "/api/tecnico/estoque");
      ES.erro = null;
      v.gravar("est.cache", ES.d);
    } catch (e) {
      ES.erro = navigator.onLine === !1 ? "Sem internet. Mostrando o último estoque carregado." : e.message;
      if (!ES.d) ES.d = v.ler("est.cache", null);
    } finally {
      ES.carregando = !1; ES.em = Date.now(); ES.badge();
      if (o.aba === "estoque" && !o.osId) p();
    }
  },
  badge() {
    const b = c("#n-est");
    if (!b) return;
    const n = ES.d && ES.d.docs ? ES.d.docs.filter((d) => d.tipo === "retirada" && d.status === "aguardando").length : 0;
    b.hidden = !n; b.textContent = n;
  },
  tela(s) {
    F("App do T\xE9cnico \xB7 " + (o.eu.equipe || ""), "Meu estoque");
    const d = ES.d;
    let h = ES.erro ? '<div class="vazio" style="padding:12px 16px;text-align:left;background:#FDE2E1;color:#8E1B1B;border-radius:10px;margin:12px 16px 0">' + r(ES.erro) + "</div>" : "";
    if (!d) { s.innerHTML = h + '<div class="vazio"><b>Carregando o seu estoque…</b>Precisa de internet na primeira vez.</div>'; ES.atualizar(); return; }
    const ret = d.docs.filter((x) => x.tipo === "retirada" && x.status === "aguardando");
    const retDiv = d.docs.filter((x) => x.tipo === "retirada" && x.status === "divergencia");
    const dev = d.docs.filter((x) => x.tipo === "devolucao" && x.status === "aguardando");
    const devOk = d.docs.filter((x) => x.tipo === "devolucao" && x.status === "conferida");
    const lst = (its, k) => '<ul class="est-ul">' + its.map((i) => "<li><b>" + ES.nf(k ? i[k] : i.qtd) + " " + r(ES.un(i)) + "</b> " + r(i.descricao) + "</li>").join("") + "</ul>";
    for (const x of ret) h += '<section class="bloco est-pend"><h2>Material para confirmar \xB7 ' + r(x.num) + '</h2><p class="dica" style="margin:0 0 6px">O Estoque lan\xE7ou que voc\xEA pegou este material' + (x.criado_por ? " (" + r(x.criado_por) + ")" : "") + ". Confira antes de confirmar.</p>" + lst(x.itens) + (x.obs ? '<p class="dica">' + r(x.obs) + "</p>" : "") + '<div class="acoes"><button type="button" class="big big-yellow" data-est-conf="' + x.id + '">Confirmo que peguei</button><button type="button" class="big big-ghost" data-est-div="' + x.id + '">Est\xE1 diferente</button></div></section>';
    for (const x of retDiv) h += '<section class="bloco"><h2>' + r(x.num) + ' \xB7 aguardando o Estoque</h2><p class="dica" style="margin:0">Voc\xEA apontou: ' + r(x.divergencia || "") + ". O Estoque vai corrigir e lan\xE7ar de novo.</p></section>";
    const its = d.itens || [];
    h += '<section class="bloco"><h2>Comigo agora \xB7 ' + r(d.equipe.nome) + "</h2>";
    h += its.length ? '<div class="est-lista">' + its.map((i) => {
      const di = ES.disp(i);
      return '<div class="est-it">' + (i.foto_id ? '<img class="prod-foto" alt="" src="/api/tecnico/produtos/' + Number(i.foto_id) + "/foto?v=" + Number(i.foto || 0) + '">' : "") + '<div><b>' + r(i.descricao) + "</b><small>" + r(i.codigo) + (i.reservado ? " \xB7 " + ES.nf(i.reservado) + " j\xE1 usado na OS " + r((i.reservado_os || []).join(", ")) + " (sai quando executar)" : "") + '</small></div><span class="est-q' + (di < 0 ? " neg" : "") + '">' + ES.nf(di) + "<small>" + r(ES.un(i)) + "</small></span></div>";
    }).join("") + "</div>" : '<p class="dica" style="margin:0">Voc\xEA n\xE3o tem material com voc\xEA.</p>';
    h += '<div class="acoes">' + (its.some((i) => ES.disp(i) > 0) ? '<button type="button" class="big big-ghost" data-est-devolver>Devolver material ao Estoque</button>' : "") + '<button type="button" class="big big-ghost" data-est-atualizar>' + (ES.carregando ? "Atualizando…" : "Atualizar") + "</button></div></section>";
    for (const x of dev) h += '<section class="bloco"><h2>' + r(x.num) + ' \xB7 devolu\xE7\xE3o aguardando o Estoque</h2><p class="dica" style="margin:0 0 6px">Entregue o material no Estoque; ele confere e d\xE1 a entrada.</p>' + lst(x.itens) + "</section>";
    for (const x of devOk) h += '<section class="bloco"><h2>' + r(x.num) + " \xB7 conferida pelo Estoque</h2>" + (x.divergencia ? '<p class="dica" style="margin:0;color:#8E1B1B">' + r(x.divergencia) + " \xB7 a diferen\xE7a continua no seu estoque.</p>" : '<p class="dica" style="margin:0">Tudo certo.</p>') + "</section>";
    s.innerHTML = h;
    ES.atualizar();
  },
  css() {
    if (document.getElementById("est-css")) return;
    const st = document.createElement("style"); st.id = "est-css";
    st.textContent = ".est-pend{box-shadow:inset 0 0 0 2px #141414;background:#FFF8D6}.est-ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font:500 15px Inter,sans-serif}" +
      ".est-lista{display:flex;flex-direction:column}.est-it{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #EEEEEA}.est-it:last-child{border-bottom:0}.est-it>div{flex:1;min-width:0}.est-it b{display:block;font:600 15px Inter,sans-serif}.est-it small{display:block;font:400 12.5px Inter,sans-serif;color:#5a5a5a}" +
      ".est-q{font:800 22px Inter,sans-serif;text-align:right;white-space:nowrap}.est-q small{display:block;font:600 11px Inter,sans-serif;color:#5a5a5a;text-transform:uppercase}.est-q.neg{color:#B3261E}" +
      ".est-esc{display:flex;flex-direction:column;gap:6px;max-height:42vh;overflow:auto;margin:4px 0}.est-esc .opc small{display:block}.est-dv{display:grid;grid-template-columns:1fr 90px;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid #EEEEEA}.est-dv b{display:block;font:600 14.5px Inter,sans-serif}.est-dv small{color:#5a5a5a}.prod-foto{width:56px;height:56px;object-fit:contain;border-radius:8px;background:#F6F6F4;flex:none}";
    document.head.appendChild(st);
  },
  async acao(btn, fn) {
    btn.disabled = !0;
    try { await fn(); } catch (e) { M(e.message, !0); } finally { btn.disabled = !1; }
  },
  clique(ev) {
    const b = ev.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-est-atualizar")) { ES.atualizar(!0); p(); return; }
    if (b.dataset.estConf) return ES.acao(b, async () => { await ES.api("POST", "/api/tecnico/estoque/retirada/" + b.dataset.estConf, { acao: "confirmar" }); M("Retirada confirmada. O material est\xE1 no seu estoque."); await ES.atualizar(!0); });
    if (b.dataset.estDiv) {
      const id = b.dataset.estDiv;
      E('<h2>O que est\xE1 diferente?</h2><p class="sub">O Estoque vai ver e corrigir a retirada.</p><textarea id="f-ediv" class="field" placeholder="Ex.: peguei 3 baterias, n\xE3o 4"></textarea><div class="acoes"><button type="button" class="big big-yellow" data-ok>Enviar</button><button type="button" class="big big-ghost" data-fechar>Cancelar</button></div>', (e) =>
        c("[data-ok]", e).addEventListener("click", (x) => ES.acao(x.currentTarget, async () => {
          const t = c("#f-ediv", e).value.trim();
          if (!t) return S(e, "Descreva a diferen\xE7a.");
          await ES.api("POST", "/api/tecnico/estoque/retirada/" + id, { acao: "divergencia", texto: t });
          k(); M("Diferen\xE7a enviada ao Estoque."); await ES.atualizar(!0);
        })));
      return;
    }
    if (b.hasAttribute("data-est-devolver")) return ES.devolver();
  },
  devolver() {
    const its = (ES.d && ES.d.itens || []).filter((i) => ES.disp(i) > 0);
    E('<h2>Devolver ao Estoque</h2><p class="sub">Marque o que voc\xEA est\xE1 entregando. O Estoque confere e d\xE1 a entrada; o que n\xE3o devolver continua com voc\xEA.</p><div class="est-esc">' + its.map((i, n) => '<div class="est-dv"><div><b>' + r(i.descricao) + "</b><small>Comigo: " + ES.nf(ES.disp(i)) + " " + r(ES.un(i)) + '</small></div><input class="field" type="number" min="0" step="1" inputmode="decimal" data-dv="' + n + '" value="0" aria-label="Quantidade de ' + r(i.descricao) + ' para devolver"></div>').join("") + '</div><button type="button" class="lnk" data-tudo>Devolver tudo</button><label class="flabel" for="f-dobs">Observa\xE7\xE3o (opcional)</label><input id="f-dobs" class="field" maxlength="300"><div class="acoes"><button type="button" class="big big-yellow" data-ok>Enviar devolu\xE7\xE3o</button><button type="button" class="big big-ghost" data-fechar>Cancelar</button></div>', (e) => {
      c("[data-tudo]", e).addEventListener("click", () => e.querySelectorAll("[data-dv]").forEach((x) => { x.value = ES.disp(its[+x.dataset.dv]); }));
      c("[data-ok]", e).addEventListener("click", (x) => ES.acao(x.currentTarget, async () => {
        const lista = [...e.querySelectorAll("[data-dv]")].map((x) => ({ i: its[+x.dataset.dv], q: parseFloat(String(x.value).replace(",", ".")) || 0 })).filter((x) => x.q > 0);
        if (!lista.length) return S(e, "Informe a quantidade de pelo menos um item.");
        const mais = lista.find((x) => x.q > ES.disp(x.i) + 1e-3);
        if (mais) return S(e, "Voc\xEA tem s\xF3 " + ES.nf(ES.disp(mais.i)) + " de " + mais.i.descricao + ".");
        const j = await ES.api("POST", "/api/tecnico/estoque/devolucao", { itens: lista.map((x) => ({ produto_id: x.i.produto_id, qtd: x.q })), obs: c("#f-dobs", e).value });
        k(); M("Devolu\xE7\xE3o " + j.num + " enviada. Entregue o material no Estoque."); await ES.atualizar(!0);
      }));
    });
  },
  /* "Usei um item a mais": escolher do meu estoque (ou outro produto, do estoque da empresa) */
  extra(a) {
    const its = (ES.d && ES.d.itens || []).filter((i) => ES.disp(i) > 0);
    const lista = its.length ? its.map((i, n) => '<label class="opc" data-busca="' + r((i.descricao + " " + i.codigo).toLowerCase()) + '"><input type="radio" name="f-p" value="' + n + '">' + (i.foto_id ? '<img class="prod-foto" alt="" src="/api/tecnico/produtos/' + Number(i.foto_id) + "/foto?v=" + Number(i.foto || 0) + '">' : "") + '<span><b>' + r(i.descricao) + "</b><small>Tenho " + ES.nf(ES.disp(i)) + " " + r(ES.un(i)) + "</small></span></label>").join("") : '<p class="dica" style="margin:0">Voc\xEA n\xE3o tem material no seu estoque' + (ES.d ? "" : " (ou ele ainda n\xE3o carregou)") + ".</p>";
    E('<h2>Usei um item a mais</h2><p class="sub">Entra na OS para cobrar do cliente. Sai do seu estoque quando a OS for executada.</p>' +
      (its.length > 6 ? '<input id="f-bus" class="field" type="search" placeholder="Filtrar meu estoque" aria-label="Filtrar meu estoque">' : "") +
      '<div class="est-esc" role="radiogroup" aria-label="Produto">' + lista + '<label class="opc"><input type="radio" name="f-p" value="outro"' + (its.length ? "" : " checked") + '><span><b>Outro produto</b><small>N\xE3o est\xE1 no meu estoque \xB7 saiu do estoque da empresa</small></span></label></div>' +
      '<div id="f-outro"' + (its.length ? " hidden" : "") + '><input id="f-n" class="field" placeholder="Nome do produto" aria-label="Nome do produto"></div>' +
      '<label class="flabel" for="f-q">Quantidade</label><input id="f-q" class="field" type="number" min="1" inputmode="numeric" value="1"><div class="acoes"><button type="button" class="big big-yellow" data-ok>Incluir item</button><button type="button" class="big big-ghost" data-fechar>Cancelar</button></div>', (e) => {
      const bus = c("#f-bus", e);
      bus && bus.addEventListener("input", () => { const t = bus.value.trim().toLowerCase(); e.querySelectorAll("[data-busca]").forEach((l) => { l.hidden = t && l.dataset.busca.indexOf(t) < 0; }); });
      e.querySelectorAll("input[name=f-p]").forEach((x) => x.addEventListener("change", () => { c("#f-outro", e).hidden = x.value !== "outro"; }));
      c("[data-ok]", e).addEventListener("click", async () => {
        const sel = c("input[name=f-p]:checked", e), q = parseInt(c("#f-q", e).value, 10);
        if (!sel) return S(e, "Escolha o produto.");
        if (!(q > 0)) return S(e, "Informe a quantidade.");
        let dados;
        if (sel.value === "outro") {
          const n = c("#f-n", e).value.trim();
          if (!n) return S(e, "Informe o nome do produto.");
          dados = { qtd: q, nome: n, origem: "empresa" };
        } else {
          const i = its[+sel.value];
          if (q > ES.disp(i) + 1e-3) return S(e, "Voc\xEA tem s\xF3 " + ES.nf(ES.disp(i)) + " " + ES.un(i) + " de " + i.descricao + ".");
          dados = { qtd: q, nome: i.descricao, origem: "tecnico", pid: i.produto_id };
        }
        if (await y(a.id, "extra", dados, "Item adicional inclu\xEDdo na OS.")) { k(); ES.d && (ES.em = 0); }
      });
    });
  },
  instalar() {
    ES.css();
    sa.extra = (a) => ES.extra(a);
    document.addEventListener("click", ES.clique);
    ES.atualizar();
    setInterval(() => { document.hidden || ES.atualizar(); }, 12e4);
  }
};

/* Assinatura do cliente no check-out · v24 (anexado ao /tecnico/app.js) */
const SA = {
  html(e) {
    const tem = !!v.ler("assn." + e.id, "");
    return '<section class="bloco"><h2>Assinatura do cliente</h2><p class="dica" style="margin:0 0 8px">Peça para o cliente assinar com o dedo. Se ele não estiver no local, deixe em branco.</p>' +
      '<div class="assin-quadro"><canvas id="assin-cv" role="img" aria-label="Área para o cliente assinar"></canvas><span class="assin-dica" aria-hidden="true"' + (tem ? " hidden" : "") + '>Assine aqui</span></div>' +
      '<button type="button" class="assin-limpar" id="assin-limpar"' + (tem ? "" : " hidden") + '>Limpar assinatura</button>' +
      '<label class="assin-rot" for="assin-nome">Nome de quem assinou</label><input id="assin-nome" class="field" autocomplete="off" maxlength="80" placeholder="Nome do cliente ou responsável" value="' + r(v.ler("assnome." + e.id, "")) + '"></section>';
  },
  ligar(a, e) {
    const cv = c("#assin-cv", a);
    if (!cv) return;
    if (!document.getElementById("assin-css")) {
      const st = document.createElement("style"); st.id = "assin-css";
      st.textContent = ".assin-quadro{position:relative;border:2px dashed #BDBDB5;border-radius:10px;background:#fff;height:170px;touch-action:none}.assin-quadro canvas{display:block;width:100%;height:100%;touch-action:none;border-radius:8px}.assin-dica{position:absolute;left:12px;bottom:10px;font:600 13px Inter,sans-serif;color:#9a9a94;pointer-events:none}.assin-limpar{all:unset;cursor:pointer;font:600 14px Inter,sans-serif;text-decoration:underline;padding:10px 0}.assin-rot{display:block;font:600 12px Inter,sans-serif;text-transform:uppercase;letter-spacing:.4px;color:#3d3d3d;margin:10px 0 4px}";
      document.head.appendChild(st);
    }
    const nome = c("#assin-nome", a), limpa = c("#assin-limpar", a), dica = c(".assin-dica", a);
    nome && nome.addEventListener("input", () => v.gravar("assnome." + e.id, nome.value));
    const dpr = Math.max(1, window.devicePixelRatio || 1), W = cv.clientWidth || 300, Hh = cv.clientHeight || 170;
    cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr);
    const g2 = cv.getContext("2d");
    g2.scale(dpr, dpr); g2.lineWidth = 2.4; g2.lineCap = "round"; g2.lineJoin = "round"; g2.strokeStyle = "#141414";
    const salvo = v.ler("assn." + e.id, "");
    if (salvo) { const im = new Image(); im.onload = () => g2.drawImage(im, 0, 0, W, Hh); im.src = salvo; }
    let des = false, ult = null;
    const pos = (ev) => { const b = cv.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; };
    cv.addEventListener("pointerdown", (ev) => { ev.preventDefault(); des = true; ult = pos(ev); try { cv.setPointerCapture(ev.pointerId); } catch {} g2.beginPath(); g2.arc(ult[0], ult[1], 1.1, 0, 7); g2.fillStyle = "#141414"; g2.fill(); if (dica) dica.hidden = true; });
    cv.addEventListener("pointermove", (ev) => { if (!des) return; ev.preventDefault(); const q = pos(ev); g2.beginPath(); g2.moveTo(ult[0], ult[1]); g2.lineTo(q[0], q[1]); g2.stroke(); ult = q; });
    const fim = () => { if (!des) return; des = false; v.gravar("assn." + e.id, cv.toDataURL("image/png")); if (limpa) limpa.hidden = false; };
    cv.addEventListener("pointerup", fim); cv.addEventListener("pointercancel", fim); cv.addEventListener("pointerleave", fim);
    limpa && limpa.addEventListener("click", () => { g2.clearRect(0, 0, W, Hh); v.apagar("assn." + e.id); limpa.hidden = true; if (dica) dica.hidden = false; });
  },
  async tirar(osId) {
    const d = v.ler("assn." + osId, "");
    if (!d) return null;
    for (const f of o.fotos.filter((f) => f.os === osId && f.assin && !f.enviada)) { await j("fotos", f.id); ea(f.id); o.fotos = o.fotos.filter((x) => x !== f); }
    const im = await new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = d; });
    const cv = document.createElement("canvas"), esc = Math.min(1, 900 / im.width);
    cv.width = Math.round(im.width * esc); cv.height = Math.round(im.height * esc);
    const g2 = cv.getContext("2d"); g2.fillStyle = "#fff"; g2.fillRect(0, 0, cv.width, cv.height); g2.drawImage(im, 0, 0, cv.width, cv.height);
    const blob = await new Promise((ok) => cv.toBlob(ok, "image/jpeg", 0.85));
    if (!blob) return null;
    const n = { id: X(), os: osId, blob, criada: Date.now(), enviada: !1, falhou: !1, assin: !0 };
    await m("fotos", n); o.fotos.push(n);
    return n.id;
  },
  nome(osId) { return String(v.ler("assnome." + osId, "") || "").trim().slice(0, 80); },
  limpar(osId) { v.apagar("assn." + osId); v.apagar("assnome." + osId); }
};
/* Checklist no App do Técnico · v27 (anexado ao /tecnico/app.js)
   Aparece na OS depois do check-in. Cada item tem um tipo: Sim / Não / Não se aplica, foto (só pela câmera,
   com carimbo de OS, data, hora e GPS), número com faixa, texto ou escolha. O rascunho fica no celular
   (funciona sem internet); no check-out vira a ação "checklist" (uma por checklist) e o servidor confere tudo
   de novo: sem os obrigatórios, não tem check-out. OS sem checklist segue como antes. */
const CK = {
  chave(osId) { return "ck." + osId; },
  rasc(osId) { const d = v.ler(CK.chave(osId), {}); return d && typeof d === "object" ? d : {}; },
  /* item da OS com o que já foi respondido no celular por cima */
  item(osId, chId, it) {
    const d = CK.rasc(osId), rr = d[chId] && d[chId].itens && d[chId].itens[it.id];
    const out = Object.assign({}, it);
    if (rr) for (const k of ["resultado", "valor", "obs", "fotos"]) if (rr[k] !== undefined) out[k] = rr[k];
    if (!Array.isArray(out.fotos)) out.fotos = [];
    return out;
  },
  obsGeral(osId, ch) { const d = CK.rasc(osId); return d[ch.id] && d[ch.id].obs != null ? d[ch.id].obs : ch.obs || ""; },
  mudar(osId, chId, itId, p) {
    const d = CK.rasc(osId);
    d[chId] = d[chId] || { itens: {} };
    d[chId].itens = d[chId].itens || {};
    if (itId == null) Object.assign(d[chId], p);
    else d[chId].itens[itId] = Object.assign({}, d[chId].itens[itId] || {}, p);
    v.gravar(CK.chave(osId), d);
  },
  comRascunho(os) {
    return Object.assign({}, os, { checks: (os.checks || []).map((ch) => Object.assign({}, ch, { obs: CK.obsGeral(os.id, ch), itens: (ch.itens || []).map((it) => CK.item(os.id, ch.id, it)) })) });
  },
  achar(os, chId, itId) {
    const ch = (os.checks || []).find((x) => x.id === chId);
    const it = ch && (ch.itens || []).find((x) => x.id === itId);
    return ch ? { ch, it: it ? CK.item(os.id, ch.id, it) : null } : null;
  },
  mexeu(it) { return !!(it.resultado || (it.valor != null && String(it.valor).trim() !== "") || (it.fotos && it.fotos.length)); },
  fotoSrc(osId, id) {
    const f = o.fotos.find((x) => x.id === id);
    return f ? ha(f) : "/api/fotos/" + encodeURIComponent(osId) + "/" + encodeURIComponent(id) + ".jpg";
  },
  idEl(chId, itId) { return "ck-" + chId + "-" + itId; },
  htmlItem(os, ch, base) {
    const it = CK.item(os.id, ch.id, base), t = it.tipo || "check", ok = ckItemOk(it, os) && CK.mexeu(it);
    const k = ' data-ck="' + r(ch.id) + '" data-it="' + r(it.id) + '"';
    let h = '<div class="ck-it' + (ok ? " ck-ok" : "") + '" id="' + r(CK.idEl(ch.id, it.id)) + '"><div class="ck-rot">' + (ok ? '<span class="ck-v" aria-label="Feito">✓</span>' : "") + r(it.rotulo) + (it.obrigatorio === false ? " <small>opcional</small>" : "") + "</div>" + (it.dica ? '<p class="ck-dica">' + r(it.dica) + "</p>" : "");
    if (t === "check")
      h += '<div class="ck-ops" role="group" aria-label="' + r(it.rotulo) + '">' + [["ok", "Sim"], ["nok", "Não"], ["na", "Não se aplica"]].map((p) => '<button type="button" class="ck-op' + (it.resultado === p[0] ? " ck-on ck-on-" + p[0] : "") + '" aria-pressed="' + (it.resultado === p[0]) + '"' + k + ' data-ck-res="' + p[0] + '">' + p[1] + "</button>").join("") + "</div>";
    else if (t === "escolha")
      h += '<div class="ck-ops ck-ops-lista" role="group" aria-label="' + r(it.rotulo) + '">' + (it.opcoes || []).map((op, n) => '<button type="button" class="ck-op' + (it.valor === op ? " ck-on ck-on-ok" : "") + '" aria-pressed="' + (it.valor === op) + '"' + k + ' data-ck-op="' + n + '">' + r(op) + "</button>").join("") + "</div>";
    else if (t === "numero") {
      const faixa = typeof it.min === "number" && typeof it.max === "number" ? "entre " + it.min + " e " + it.max : typeof it.min === "number" ? "mínimo " + it.min : typeof it.max === "number" ? "máximo " + it.max : "";
      h += '<div class="ck-num"><input class="field" inputmode="decimal" autocomplete="off"' + k + ' data-ck-val aria-label="' + r(it.rotulo) + '" value="' + r(it.valor == null ? "" : it.valor) + '">' + (it.unidade ? "<span>" + r(it.unidade) + "</span>" : "") + "</div>" + (faixa ? '<p class="ck-dica">Esperado: ' + r(faixa) + (it.unidade ? " " + r(it.unidade) : "") + "</p>" : "");
    } else if (t === "texto")
      h += '<input class="field" autocomplete="off"' + k + ' data-ck-val aria-label="' + r(it.rotulo) + '" value="' + r(it.valor == null ? "" : it.valor) + '">';
    const pedeFoto = t === "foto" || (t === "check" && it.fotoSeNao && it.resultado === "nok");
    if (pedeFoto || it.fotos.length) {
      const min = t === "foto" ? Math.max(1, Number(it.fotoMin) || 1) : 1;
      h += (it.fotos.length ? '<div class="fotos ck-fotos">' + it.fotos.map((id) => { const f = o.fotos.find((x) => x.id === id); return '<div class="foto"><img class="thumb" src="' + r(CK.fotoSrc(os.id, id)) + '" alt="Foto: ' + r(it.rotulo) + '">' + (f && !f.enviada ? '<span class="foto-st">' + (f.falhou ? "Não enviada" : "No celular") + "</span>" : "") + '<button type="button" class="foto-x"' + k + ' data-ck-xfoto="' + r(id) + '" aria-label="Remover foto">×</button></div>'; }).join("") + "</div>" : "") +
        '<label class="photo-btn ck-cam"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>Tirar foto' + (pedeFoto ? " · " + Math.min(it.fotos.length, min) + " de " + min : "") + '<input type="file" accept="image/*" capture="environment"' + k + " data-ck-foto></label>";
    }
    const fora = t === "numero" && ckForaDaFaixa(it);
    if ((t === "check" && (it.resultado === "nok" || it.resultado === "na")) || fora)
      h += '<input class="field ck-obs" autocomplete="off"' + k + ' data-ck-obs aria-label="Observação: ' + r(it.rotulo) + '" placeholder="' + (it.resultado === "na" ? "Por que não se aplica? *" : fora ? "Fora do esperado: explique *" : it.fotoSeNao ? "O que está errado? *" : "O que está errado?") + '" value="' + r(it.obs || "") + '">';
    return h + "</div>";
  },
  progresso(os, ch) {
    const obrig = (ch.itens || []).filter((it) => it.obrigatorio !== false && ckAplica(it, os));
    const feitos = obrig.filter((it) => ckItemOk(CK.item(os.id, ch.id, it), os)).length;
    return { feitos, total: obrig.length };
  },
  html(os) {
    const lista = (os.checks || []).filter((ch) => (ch.itens || []).length);
    if (!lista.length) return "";
    return lista.map((ch) => {
      const pr = CK.progresso(os, ch), pct = pr.total ? Math.round((pr.feitos / pr.total) * 100) : 100;
      let h = '<section class="bloco ck-bloco" data-ck-bloco="' + r(ch.id) + '"><h2>Checklist · ' + r(ch.nome) + '</h2><p class="ck-prog" data-ck-prog="' + r(ch.id) + '">' + pr.feitos + " de " + pr.total + ' obrigatórios feitos</p><div class="ck-barra" aria-hidden="true"><i data-ck-barra="' + r(ch.id) + '" style="width:' + pct + '%"></i></div>';
      let sec = null;
      for (const it of (ch.itens || []).filter((x) => ckAplica(x, os))) {
        const s2 = it.secao || "";
        if (s2 !== sec) { sec = s2; if (s2) h += '<h3 class="ck-sec">' + r(s2) + "</h3>"; }
        h += CK.htmlItem(os, ch, it);
      }
      const gid = "ckg-" + ch.id;
      return h + '<label class="flabel ck-geral-l" for="' + r(gid) + '">Observação geral deste checklist *</label><textarea id="' + r(gid) + '" class="field" data-ck="' + r(ch.id) + '" data-ck-geral placeholder="Ex.: instalação concluída, todas as câmeras gravando.">' + r(CK.obsGeral(os.id, ch)) + "</textarea></section>";
    }).join("");
  },
  /* redesenha só um item e o progresso (não perde o lugar na tela) */
  atualizar(chId, itId, foco) {
    const os = o.osId && T(o.osId);
    if (!os) return;
    const a = CK.achar(os, chId, itId);
    const el = document.getElementById(CK.idEl(chId, itId));
    if (!a || !a.it || !el) return p();
    const base = (a.ch.itens || []).find((x) => x.id === itId);
    el.outerHTML = CK.htmlItem(os, a.ch, base);
    const pr = CK.progresso(os, a.ch), pg = c('[data-ck-prog="' + chId + '"]'), br = c('[data-ck-barra="' + chId + '"]');
    pg && (pg.textContent = pr.feitos + " de " + pr.total + " obrigatórios feitos");
    br && (br.style.width = (pr.total ? Math.round((pr.feitos / pr.total) * 100) : 100) + "%");
    if (foco) { const f = c(foco); f && f.focus({ preventScroll: !0 }); }
  },
  async carimbar(arq, os, gps) {
    let img;
    try { img = await createImageBitmap(arq, { imageOrientation: "from-image" }); } catch { img = await new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = URL.createObjectURL(arq); }); }
    const e = Math.min(1, 1600 / Math.max(img.width, img.height)), W = Math.round(img.width * e), H = Math.round(img.height * e);
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const g2 = cv.getContext("2d");
    g2.drawImage(img, 0, 0, W, H);
    const d = new Date(), dd = (n) => (n < 10 ? "0" : "") + n;
    const l1 = "OS " + (os.num || "") + " · " + (os.cliente || "");
    const l2 = dd(d.getDate()) + "/" + dd(d.getMonth() + 1) + "/" + d.getFullYear() + " " + dd(d.getHours()) + ":" + dd(d.getMinutes()) + (gps ? " · " + gps.lat.toFixed(5) + ", " + gps.lng.toFixed(5) : " · sem GPS");
    const fs = Math.max(14, Math.round(W / 40)), pd = Math.round(fs * 0.6), bh = fs * 2 + pd * 3;
    g2.fillStyle = "rgba(0,0,0,.62)"; g2.fillRect(0, H - bh, W, bh);
    g2.fillStyle = "#fff"; g2.textBaseline = "top";
    const corta = (s, max) => { if (g2.measureText(s).width <= max) return s; while (s.length > 4 && g2.measureText(s + "…").width > max) s = s.slice(0, -1); return s + "…"; };
    g2.font = "700 " + fs + "px sans-serif"; g2.fillText(corta(l1, W - pd * 2), pd, H - bh + pd);
    g2.font = "500 " + fs + "px sans-serif"; g2.fillText(corta(l2, W - pd * 2), pd, H - bh + pd * 2 + fs);
    return new Promise((ok, erro) => cv.toBlob((b) => (b ? ok(b) : erro(new Error("foto"))), "image/jpeg", 0.72));
  },
  async foto(inp) {
    const chId = inp.dataset.ck, itId = inp.dataset.it, arqs = [...(inp.files || [])];
    inp.value = "";
    const os = o.osId && T(o.osId);
    if (!os || !arqs.length) return;
    M("Preparando a foto…");
    const gps = await aa(), ids = [];
    for (const arq of arqs) {
      try {
        const blob = await CK.carimbar(arq, os, gps), n = { id: X(), os: os.id, blob, criada: Date.now(), enviada: !1, falhou: !1, ck: chId + ":" + itId };
        await m("fotos", n); o.fotos.push(n); ids.push(n.id);
      } catch { M("Não foi possível ler essa foto.", !0); }
    }
    const a = CK.achar(os, chId, itId);
    if (!a || !a.it) return;
    CK.mudar(os.id, chId, itId, { fotos: a.it.fotos.concat(ids) });
    ids.length && M(ids.length === 1 ? "Foto guardada." : ids.length + " fotos guardadas.");
    CK.atualizar(chId, itId);
    g();
  },
  async clique(ev) {
    const b = ev.target.closest("button[data-ck]");
    if (!b || !o.osId) return;
    const os = T(o.osId), chId = b.dataset.ck, itId = b.dataset.it, a = os && CK.achar(os, chId, itId);
    if (!a || !a.it) return;
    if (b.dataset.ckRes) {
      CK.mudar(os.id, chId, itId, { resultado: b.dataset.ckRes });
      return CK.atualizar(chId, itId, '[data-ck="' + chId + '"][data-it="' + itId + '"][data-ck-res="' + b.dataset.ckRes + '"]');
    }
    if (b.dataset.ckOp != null) {
      const op = (a.it.opcoes || [])[+b.dataset.ckOp];
      if (op == null) return;
      CK.mudar(os.id, chId, itId, { valor: op });
      return CK.atualizar(chId, itId, '[data-ck="' + chId + '"][data-it="' + itId + '"][data-ck-op="' + b.dataset.ckOp + '"]');
    }
    if (b.dataset.ckXfoto) {
      const id = b.dataset.ckXfoto, f = o.fotos.find((x) => x.id === id);
      CK.mudar(os.id, chId, itId, { fotos: a.it.fotos.filter((x) => x !== id) });
      if (f && !f.enviada) { await j("fotos", f.id); ea(f.id); o.fotos = o.fotos.filter((x) => x !== f); }
      return CK.atualizar(chId, itId);
    }
  },
  digitar(ev) {
    const e = ev.target;
    if (!e.dataset || e.dataset.ck == null || !o.osId) return;
    if (e.hasAttribute("data-ck-geral")) return CK.mudar(o.osId, e.dataset.ck, null, { obs: e.value });
    if (e.hasAttribute("data-ck-val")) return CK.mudar(o.osId, e.dataset.ck, e.dataset.it, { valor: e.value });
    if (e.hasAttribute("data-ck-obs")) return CK.mudar(o.osId, e.dataset.ck, e.dataset.it, { obs: e.value });
  },
  mudou(ev) {
    const e = ev.target;
    if (!e.dataset || e.dataset.ck == null) return;
    if (e.hasAttribute("data-ck-foto")) return CK.foto(e);
    if (e.hasAttribute("data-ck-val") || e.hasAttribute("data-ck-obs")) {
      // só redesenha se mudou o estado (ex.: número fora da faixa pede a explicação)
      const os = o.osId && T(o.osId), a = os && CK.achar(os, e.dataset.ck, e.dataset.it), el = document.getElementById(CK.idEl(e.dataset.ck, e.dataset.it));
      if (!a || !a.it || !el) return;
      const certo = ckItemOk(a.it, os) && CK.mexeu(a.it), temObs = !!el.querySelector("[data-ck-obs]");
      const pedeObs = (a.it.tipo === "numero" && ckForaDaFaixa(a.it)) || ((a.it.tipo || "check") === "check" && (a.it.resultado === "nok" || a.it.resultado === "na"));
      if (certo !== el.classList.contains("ck-ok") || pedeObs !== temObs) CK.atualizar(e.dataset.ck, e.dataset.it);
    }
  },
  /* No check-out: confere no celular, mostra o que falta e envia as respostas antes do check-out */
  async antesCheckout(os) {
    if (!(os.checks || []).length) return !0;
    const cr = CK.comRascunho(os), falta = [];
    for (const ch of cr.checks) {
      for (const it of ch.itens || []) if (!ckItemOk(it, cr)) falta.push({ ch, it });
      if (!String(ch.obs || "").trim()) falta.push({ ch, geral: !0 });
    }
    if (falta.length) {
      const f = falta[0];
      document.querySelectorAll(".ck-falta").forEach((x) => x.classList.remove("ck-falta"));
      for (const x of falta) { const el = x.geral ? c('[data-ck-geral][data-ck="' + x.ch.id + '"]') : document.getElementById(CK.idEl(x.ch.id, x.it.id)); el && el.classList.add("ck-falta"); }
      M("Checklist incompleto: " + (f.geral ? "escreva a observação geral de " + f.ch.nome : f.it.rotulo) + (falta.length > 1 ? " (e mais " + (falta.length - 1) + ")" : "") + ".", !0);
      const el = f.geral ? c('[data-ck-geral][data-ck="' + f.ch.id + '"]') : document.getElementById(CK.idEl(f.ch.id, f.it.id));
      el && el.scrollIntoView({ block: "center", behavior: "smooth" });
      return !1;
    }
    const d = CK.rasc(os.id);
    for (const ch of cr.checks) {
      if (!d[ch.id]) continue;
      const ok = await y(os.id, "checklist", { checkId: ch.id, obs: ch.obs, itens: (ch.itens || []).map((it) => ({ id: it.id, resultado: it.resultado || null, valor: it.valor == null ? null : it.valor, obs: it.obs || "", fotos: it.fotos || [] })) }, "Checklist " + ch.nome + " guardado.");
      if (!ok) return !1;
    }
    v.apagar(CK.chave(os.id));
    return !0;
  },
  css() {
    if (document.getElementById("ck-css")) return;
    const st = document.createElement("style");
    st.id = "ck-css";
    st.textContent = ".ck-prog{margin:0 0 6px;font:600 13px Inter,sans-serif;color:#5a5a5a}.ck-barra{height:8px;border-radius:8px;background:#EEEEEA;overflow:hidden;margin-bottom:6px}.ck-barra i{display:block;height:100%;background:#1F9D55;transition:width .2s}" +
      ".ck-sec{margin:14px 0 4px;font:800 12px Inter,sans-serif;letter-spacing:.05em;text-transform:uppercase;color:#5a5a5a}" +
      ".ck-it{padding:10px 0;border-bottom:1px solid #EEEEEA;display:flex;flex-direction:column;gap:8px}.ck-it:last-of-type{border-bottom:0}.ck-rot{font:600 15px Inter,sans-serif;display:flex;gap:6px;align-items:baseline}.ck-rot small{font-weight:500;color:#5a5a5a}" +
      ".ck-v{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#1F9D55;color:#fff;font-size:13px;flex:none}.ck-dica{margin:0;font:500 13px Inter,sans-serif;color:#5a5a5a}" +
      ".ck-ops{display:flex;gap:6px;flex-wrap:wrap}.ck-op{flex:1 1 0;min-height:44px;border:1.5px solid #BDBDB5;background:#fff;border-radius:10px;font:600 14px Inter,sans-serif;color:#141414;padding:6px 10px}.ck-ops-lista .ck-op{flex:1 1 45%}" +
      ".ck-on-ok{background:#1F9D55;border-color:#1F9D55;color:#fff}.ck-on-nok{background:#B3261E;border-color:#B3261E;color:#fff}.ck-on-na{background:#5a5a5a;border-color:#5a5a5a;color:#fff}" +
      ".ck-num{display:flex;gap:8px;align-items:center}.ck-num .field{max-width:160px}.ck-num span{font:600 14px Inter,sans-serif;color:#5a5a5a}.ck-cam{margin-top:0}.ck-fotos{margin:0}" +
      ".ck-falta{box-shadow:inset 3px 0 0 #B3261E;padding-left:10px;background:#FDF1F0;border-radius:6px}.ck-geral-l{margin-top:12px}";
    document.head.appendChild(st);
  },
  instalar() {
    CK.css();
    document.addEventListener("click", CK.clique);
    document.addEventListener("input", CK.digitar);
    document.addEventListener("change", CK.mudou);
  }
};
const ra="sgo-tecnico";let G;function la(){return new Promise((a,e)=>{const t=indexedDB.open(ra,1);t.onupgradeneeded=()=>{const s=t.result;s.createObjectStore("os",{keyPath:"id"}),s.createObjectStore("fila",{keyPath:"seq",autoIncrement:!0}),s.createObjectStore("fotos",{keyPath:"id"}),s.createObjectStore("meta")},t.onsuccess=()=>a(t.result),t.onerror=()=>e(t.error)})}function L(a){return new Promise((e,t)=>{a.onsuccess=()=>e(a.result),a.onerror=()=>t(a.error)})}const I=(a,e)=>G.transaction(a,e||"readonly").objectStore(a),R=a=>L(I(a).getAll()),m=(a,e,t)=>L(I(a,"readwrite").put(e,t)),j=(a,e)=>L(I(a,"readwrite").delete(e)),B=(a,e)=>L(I(a).get(e));async function W(){for(const a of["os","fila","fotos","meta"])await L(I(a,"readwrite").clear())}const o={eu:null,os:new Map,fila:[],fotos:[],aba:"os",osId:null,sync:{estado:"ok",quando:null},recusas:[],instalar:null},O=new Map,c=(a,e)=>(e||document).querySelector(a),r=a=>String(a==null?"":a).replace(/[&<>"']/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[e]),$=a=>(a<10?"0":"")+a,x=a=>{const e=new Date(a);return $(e.getHours())+":"+$(e.getMinutes())},X=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,12),K=a=>JSON.parse(JSON.stringify(a)),ca=a=>parseInt(a.qtd,10)||1,da={pendente:"A separar",separado:"Separado",comprar:"A comprar",comprado:"Comprado",recebido:"Recebido",campo:"Com voc\xEA",extra:"Adicional",aplicado:"Aplicado",chegou:"Chegou"},ua={ok:"OK do material",div:"Diverg\xEAncia",checkin:"Check-in",checkout:"Check-out",req:"Pedido de material",extra:"Item adicional",lev:"Or\xE7amento",aceitar:"Aceite da confer\xEAncia",contestar:"Contesta\xE7\xE3o da confer\xEAncia"};function Q(a){return a.tipo==="ret"||a.tipo==="gar"?(a.tipo==="ret"?"Retrabalho":"Garantia")+(a.vinculo&&a.vinculo.origemNum?" da OS "+a.vinculo.origemNum:"")+(a.sub?" \xB7 "+a.sub:""):a.tipo==="prev"?"Manuten\xE7\xE3o preventiva"+(a.sub?" \xB7 "+a.sub:""):a.tipo==="manut"?"Manuten\xE7\xE3o \xB7 "+a.sub:a.tipo==="monit"?"Monitoramento \xB7 "+a.sub:a.tipo==="visita"?"Or\xE7amento \xB7 visita t\xE9cnica":"Instala\xE7\xE3o (pedido aprovado)"}function J(a){if(!a.agDate)return"A definir";const[e,t,s]=a.agDate.split("-"),n=["Dom","Seg","Ter","Qua","Qui","Sex","S\xE1b"],i=new Date(+e,+t-1,+s),l=new Date;l.setHours(0,0,0,0);const d=Math.round((i-l)/864e5);return(d===0?"Hoje":d===1?"Amanh\xE3":n[i.getDay()]+" "+s+"/"+t)+" \xB7 "+(a.hora||a.periodo||"")}const v={ler(a,e){try{const t=localStorage.getItem("sgo.tec."+a);return t==null?e:JSON.parse(t)}catch{return e}},gravar(a,e){try{localStorage.setItem("sgo.tec."+a,JSON.stringify(e))}catch{}},apagar(a){try{localStorage.removeItem("sgo.tec."+a)}catch{}}};function T(a){const e=o.os.get(a);if(!e)return null;let t=K(e.dados);for(const s of o.fila){if(s.os!==a||!U[s.tipo])continue;const n=U[s.tipo](t,K(s),o.eu,_(s.quando),s.quando);n.card&&(t=n.card)}return t}const z=a=>o.fila.filter(e=>e.os===a).length+o.fotos.filter(e=>e.os===a&&!e.enviada&&!e.falhou).length;function fa(){if(!o.eu)return[];const a=[];for(const e of o.os.keys()){const t=T(e);t&&(ia(t,o.eu)||z(e))&&a.push(t)}return a}function q(a){return a.stage===4&&a.envio&&a.envio.div?{k:"div",badge:"Diverg\xEAncia enviada",cls:"b-div",ordem:4}:a.stage===4&&a.envio?{k:"ok",badge:"Nova \xB7 aguardando seu OK",cls:"b-wait",ordem:1}:a.stage===4?{k:"agendada",badge:"Agendada",cls:"b-info",ordem:6}:a.stage===5&&a.confPend?{k:"conf",badge:"Confer\xEAncia para aceitar",cls:"b-wait",ordem:2}:a.stage===5&&!a.ci?{k:"checkin",badge:"Em execu\xE7\xE3o \xB7 fazer check-in ao chegar",cls:"b-exec",ordem:3}:a.stage===5&&!a.co?{k:"local",badge:"No local \xB7 check-in "+x(a.ci),cls:"b-site",ordem:0}:a.stage===5&&a.confContest?{k:"contest",badge:"Confer\xEAncia contestada",cls:"b-div",ordem:5}:a.stage===5?{k:"saiu",badge:"Check-out feito \xB7 aguardando confer\xEAncia",cls:"b-info",ordem:5}:a.stage===6?{k:"executada",badge:"Executada",cls:"b-site",ordem:7}:a.stage<4?{k:"voltou",badge:"Voltou para a Assist\xEAncia",cls:"b-info",ordem:8}:{k:"outro",badge:"Em andamento",cls:"b-info",ordem:9}}class D extends Error{}async function N(a,e,t){const s=await fetch(e,{method:a,credentials:"same-origin",headers:{"content-type":"application/json","x-sgo":"1"},body:t?JSON.stringify(t):void 0});if(s.status===401||s.redirected)throw new D;const n=await s.json().catch(()=>({}));if(!s.ok){const i=new Error(n.erro||"Erro "+s.status);throw i.status=s.status,i}return n}let P=!1,V=!1;async function g(){if(o.eu){if(P){V=!0;return}P=!0,o.sync.estado="envio",H();try{for(const t of o.fotos.filter(s=>!s.enviada&&!s.falhou)){const s=await fetch("/api/tecnico/fotos/"+t.os+"/"+t.id+".jpg",{method:"PUT",credentials:"same-origin",headers:{"content-type":"image/jpeg","x-sgo":"1"},body:t.blob});if(s.status===401||s.redirected)throw new D;if(s.ok)t.enviada=!0;else if(s.status>=400&&s.status<500)t.falhou=!0,Y(t.os,"Foto",(await s.json().catch(()=>({}))).erro||"Foto n\xE3o aceita.");else throw new Error("servidor");await m("fotos",t)}for(;o.fila.length;){const t=o.fila.slice(0,50),s=await N("POST","/api/tecnico/acoes",{acoes:t.map(({seq:i,...l})=>l)});let n=!1;for(const i of s.resultados){const l=t.find(d=>d.id===i.id);if(l){if(i.status==="erro"){n=!0;break}if(i.status==="ok"&&i.dados){const d={id:i.os,versao:i.versao,dados:i.dados};o.os.set(d.id,d),await m("os",d)}i.status==="recusada"&&Y(l.os,ua[l.tipo]||l.tipo,i.motivo),o.fila=o.fila.filter(d=>d.seq!==l.seq),await j("fila",l.seq)}}if(n||s.resultados.length<t.length)throw new Error("servidor")}const a=await N("GET","/api/tecnico/os");o.eu=Object.assign({},o.eu,a.eu),await m("meta",o.eu,"eu");const e=new Set;for(const t of a.docs){const s={id:t.dados.id,versao:t.versao,dados:t.dados};e.add(s.id),o.os.set(s.id,s),await m("os",s)}for(const t of[...o.os.keys()])if(!(e.has(t)||z(t))){o.os.delete(t),await j("os",t);for(const s of o.fotos.filter(n=>n.os===t))await j("fotos",s.id),ea(s.id);o.fotos=o.fotos.filter(s=>s.os!==t),v.apagar("rel."+t),v.apagar("chk."+t)}o.sync={estado:"ok",quando:Date.now()},await m("meta",o.sync.quando,"quando")}catch(a){if(a instanceof D){Z();return}o.sync.estado=navigator.onLine?"erro":"off"}finally{P=!1,p(),V&&(V=!1,setTimeout(g,300))}}}function Y(a,e,t){const s=o.os.get(a);o.recusas.push({quando:Date.now(),num:s?s.dados.num:"",cliente:s?s.dados.cliente:"",oque:e,motivo:t}),m("meta",o.recusas,"recusas")}function Z(){P=!1,c("#conteudo").innerHTML='<div class="vazio"><b>Entre de novo</b>Seu acesso foi encerrado pela Assist\xEAncia (senha trocada ou usu\xE1rio desativado). '+(o.fila.length?"As "+o.fila.length+" a\xE7\xF5es guardadas continuam no celular e s\xE3o enviadas assim que voc\xEA entrar.":"")+'<div class="acoes"><a class="big big-yellow" href="/login?volta=/app">Entrar</a></div></div>'}async function y(a,e,t,s){const n=T(a),i={id:X(),tipo:e,os:a,quando:Date.now(),dados:t||{}},l=U[e](n,K(i),o.eu,_(i.quando),i.quando);return l.erro?(M(l.erro,!0),!1):(i.seq=await m("fila",i),o.fila.push(i),M(s+(navigator.onLine?"":" Sem sinal: ficou guardado no celular e vai sozinho quando a internet voltar.")),p(),g(),!0)}function aa(){return new Promise(a=>{if(!navigator.geolocation)return a(null);navigator.geolocation.getCurrentPosition(e=>a({lat:e.coords.latitude,lng:e.coords.longitude,prec:e.coords.accuracy}),()=>a(null),{enableHighAccuracy:!0,timeout:8e3,maximumAge:6e4})})}async function pa(a){let e;try{e=await createImageBitmap(a,{imageOrientation:"from-image"})}catch{e=await new Promise((i,l)=>{const d=new Image;d.onload=()=>i(d),d.onerror=l,d.src=URL.createObjectURL(a)})}const t=1600,s=Math.min(1,t/Math.max(e.width,e.height)),n=document.createElement("canvas");return n.width=Math.round(e.width*s),n.height=Math.round(e.height*s),n.getContext("2d").drawImage(e,0,0,n.width,n.height),new Promise(i=>n.toBlob(i,"image/jpeg",.72))}async function ba(a,e){for(const t of e)try{const s=await pa(t),n={id:X(),os:a,blob:s,criada:Date.now(),enviada:!1,falhou:!1};await m("fotos",n),o.fotos.push(n)}catch{M("N\xE3o foi poss\xEDvel ler essa foto.",!0)}p(),g()}function ha(a){return O.has(a.id)||O.set(a.id,URL.createObjectURL(a.blob)),O.get(a.id)}function ea(a){O.has(a)&&(URL.revokeObjectURL(O.get(a)),O.delete(a))}function H(){const a=c("#sync"),e=o.fila.length+o.fotos.filter(i=>!i.enviada&&!i.falhou).length,t=e===1?"1 item guardado no celular":e+" itens guardados no celular";let s,n;o.sync.estado==="envio"?(s="Enviando e atualizando\u2026",n="s-envio"):!navigator.onLine||o.sync.estado==="off"?(s="Sem sinal \xB7 "+(e?t+", v\xE3o quando a internet voltar":"mostrando o que foi baixado"+(o.sync.quando?" \xE0s "+x(o.sync.quando):"")),n="s-off"):e?(s=t+" aguardando envio \xB7 toque para tentar",n="s-pend"):o.sync.estado==="erro"?(s="N\xE3o foi poss\xEDvel atualizar \xB7 toque para tentar de novo",n="s-erro"):(s="Tudo enviado"+(o.sync.quando?" \xB7 atualizado \xE0s "+x(o.sync.quando):""),n=""),a.textContent=s,a.className="sync "+n}function F(a,e,t){const s=c(".topo"),n=c(".logo",s);let i=c(".voltar",s);t&&!i&&(i=document.createElement("button"),i.type="button",i.className="voltar",i.setAttribute("aria-label","Voltar para a lista"),i.innerHTML='<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',i.addEventListener("click",()=>history.back()),s.insertBefore(i,n)),!t&&i&&i.remove(),n.hidden=!!t,c("#t-kicker").textContent=a,c("#t-titulo").textContent=e}function p(){H();const a=fa(),e=a.filter(n=>["ok","conf","checkin","local"].includes(q(n).k)).length,t=c("#n-os");t.hidden=!e,t.textContent=e,document.querySelectorAll(".abas button").forEach(n=>n.setAttribute("aria-current",n.dataset.aba===o.aba?"page":"false")),c("#m-instalar").hidden=!o.instalar;const s=c("#conteudo");if(!o.eu){F("App do T\xE9cnico","Carregando\u2026");return}if(o.aba==="monit")return ma(s);if(o.aba==="estoque")return ES.tela(s);if(o.osId){const n=T(o.osId);if(n)return qa(s,n);o.osId=null}va(s,a)}function ma(a){F("App do T\xE9cnico \xB7 "+(o.eu.equipe||""),"Monitoramento"),a.innerHTML='<div class="vazio"><b>Em breve</b>Aqui v\xE3o aparecer os dados do software de monitoramento do cliente (zonas, eventos e contatos), para consultar na hora da manuten\xE7\xE3o.</div>'}function va(a,e){F("App do T\xE9cnico \xB7 "+(o.eu.equipe||""),"Minhas OS"),e.sort((l,d)=>q(l).ordem-q(d).ordem||String(l.agDate||"").localeCompare(String(d.agDate||"")));const t=e.filter(l=>!["agendada","div"].includes(q(l).k)),s=e.filter(l=>["agendada","div"].includes(q(l).k));let n="";o.instalar&&(n+='<div class="instalar"><span>Instale o app no celular para abrir mais r\xE1pido e usar sem sinal.</span><button type="button" data-instalar>Instalar</button></div>'),o.recusas.length&&(n+='<div class="recusas" role="alert"><b>'+(o.recusas.length===1?"Uma a\xE7\xE3o n\xE3o foi aceita pelo sistema":o.recusas.length+" a\xE7\xF5es n\xE3o foram aceitas pelo sistema")+"</b>"+o.recusas.slice(-4).map(l=>r(l.oque)+(l.num?" na OS "+r(l.num):"")+": "+r(l.motivo)).join("<br>")+'<br><button type="button" data-limpar-recusas>Entendi</button></div>');const i=l=>{const d=q(l),w=z(l.id);return'<button type="button" class="os'+(d.k==="ok"?" os-new":"")+'" data-abrir="'+r(l.id)+'"><span class="badge '+d.cls+'">'+r(d.badge)+'</span><span class="os-num">OS '+r(l.num)+" \xB7 "+r(Q(l))+'</span><span class="os-cli">'+r(l.cliente)+'</span><span class="os-sub">'+r(l.servico||"")+'</span><span class="os-meta"><span>'+r(l.cidade||"")+"</span><span>"+r(J(l))+"</span>"+(l.auxiliar?"<span>Auxiliar: "+r(l.auxiliar)+"</span>":"")+"</span>"+(w?'<span class="pend-tag">\u25CF '+w+(w===1?" item aguardando envio":" itens aguardando envio")+"</span>":"")+"</button>"};e.length?(t.length&&(n+='<h2 class="secao">Para fazer</h2><div class="lista">'+t.map(i).join("")+"</div>"),s.length&&(n+='<h2 class="secao">Agendadas e aguardando a Assist\xEAncia</h2><div class="lista">'+s.map(i).join("")+"</div>")):n+='<div class="vazio"><b>Nenhuma OS no momento</b>Quando a Assist\xEAncia enviar uma OS para a '+r(o.eu.equipe||"sua equipe")+", ela aparece aqui."+(o.sync.quando?"":"<br>Abra o app com internet ao menos uma vez para baixar suas OS.")+"</div>",a.innerHTML=n}function ga(a){return'<section class="bloco"><h2>Dados da OS</h2><div class="dados"><div class="dado todo"><span>Cliente</span><b>'+r(a.cliente)+'</b></div><div class="dado"><span>Cidade</span><b>'+r(a.cidade||"\u2014")+'</b></div><div class="dado"><span>Agendamento</span><b>'+r(J(a))+'</b></div><div class="dado todo"><span>Servi\xE7o</span><b>'+r(Q(a))+(a.servico?" \xB7 "+r(a.servico):"")+'</b></div><div class="dado"><span>Equipe</span><b>'+r(a.tecnico||a.envio&&a.envio.equipe||"\u2014")+'</b></div><div class="dado"><span>Auxiliar</span><b>'+r(a.auxiliar||"Sem auxiliar")+"</b></div>"+(a.orc||a.ticket?'<div class="dado todo"><span>Origem</span><b>'+r([a.orc,a.ticket].filter(Boolean).join(" \xB7 "))+"</b></div>":"")+"</div></section>"+(a.obs?'<section class="bloco"><h2>Observa\xE7\xE3o</h2><p class="obs">'+r(a.obs)+"</p></section>":"")}function ya(a,e){const t=a.itens||[];return t.length?'<section class="bloco"><h2>'+(e||"Material")+'</h2><ul class="itens">'+t.map(s=>'<li><span class="q">'+r(s.qtd)+"</span><span>"+r(s.nome)+'</span><span class="tag">'+r(s.st==="extra"?s.origem==="empresa"?"Adicional \xB7 empresa":"Adicional \xB7 seu estoque":da[s.st]||"")+"</span></li>").join("")+"</ul></section>":'<section class="bloco"><h2>'+(e||"Material")+'</h2><p class="dica" style="margin:0">Esta OS n\xE3o tem material vinculado.</p></section>'}function ka(a){return'<section class="bloco"><details><summary>Hist\xF3rico da OS</summary><ul class="hist">'+(a.hist||[]).slice().reverse().map(t=>"<li>"+r(t.acao)+"<small>"+r(t.quando)+" \xB7 "+r(t.quem)+"</small></li>").join("")+"</ul></details></section>"}const wa='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg>';function qa(a,e){F("OS "+e.num+" \xB7 "+Q(e),e.cliente,!0);const t=q(e),s=z(e.id),n=r(e.id);let i="",l="";if(t.k==="ok"){const b=v.ler("chk."+e.id,{}),h=e.itens||[],u=h.every((f,C)=>b[C]);i='<section class="bloco status"><h2>Nova OS \xB7 confira antes de sair</h2><p>'+(h.length?'Confira o material separado pelo Estoque. Marque cada item que est\xE1 com voc\xEA e toque em "Dar OK". O material passa para o seu estoque.':'Confira os dados da OS e toque em "Dar OK" para iniciar.')+"</p></section>",l='<section class="bloco">'+(h.length?"<h2>Confer\xEAncia do material</h2>"+h.map((f,C)=>'<button type="button" class="chk-row" role="checkbox" aria-checked="'+!!b[C]+'" data-chk="'+C+'"><span class="box'+(b[C]?" box-on":"")+'">'+wa+'</span><b style="min-width:40px">'+r(f.qtd)+"</b><span>"+r(f.nome)+"</span></button>").join(""):"")+'<div class="acoes"><button type="button" class="big big-yellow" data-acao="ok"'+(u?"":' aria-disabled="true"')+">"+(h.length?"Material conferido \xB7 dar OK":"Dar OK e iniciar")+"</button>"+(u?"":'<p class="dica" style="margin:0;text-align:center">Marque todos os itens para liberar o OK.</p>')+'<button type="button" class="big big-ghost" data-folha="div">Apontar diverg\xEAncia</button></div></section>'}else if(t.k==="div")i='<section class="bloco status st-div"><h2>Diverg\xEAncia enviada</h2><p>'+r(e.envio.div)+'</p><p class="dica" style="color:#fff">A Assist\xEAncia vai tratar e reenviar a OS para voc\xEA.</p></section>';else if(t.k==="agendada")i='<section class="bloco status"><h2>Agendada para '+r(J(e))+"</h2><p>A OS foi reservada para voc\xEA. No dia, a Assist\xEAncia envia para o app e a\xED voc\xEA confere o material e d\xE1 o OK.</p></section>";else if(t.k==="checkin")i='<section class="bloco status"><h2>Em execu\xE7\xE3o</h2><p>Ao chegar no cliente, fa\xE7a o check-in. O hor\xE1rio fica registrado na OS.</p></section>',l='<section class="bloco"><div class="acoes" style="margin:0"><button type="button" class="big big-dark" data-acao="checkin">Cheguei no local \xB7 fazer check-in</button><button type="button" class="big big-ghost" data-folha="req">Falta material \xB7 pedir ao Estoque</button></div></section>';else if(t.k==="local"){const b=o.fotos.filter(u=>u.os===e.id&&!u.assin&&!u.ck),h=v.ler("rel."+e.id,"");i='<section class="bloco status st-ok"><h2>No local desde '+x(e.ci)+"</h2><p>Tire as fotos, descreva o que foi feito e fa\xE7a o check-out ao sair.</p></section>",l=CK.html(e)+'<section class="bloco"><h2>Fotos do atendimento</h2>'+(b.length?'<div class="fotos">'+b.map(u=>'<div class="foto"><img class="thumb" src="'+ha(u)+'" alt="Foto do atendimento">'+(u.enviada?"":'<span class="foto-st">'+(u.falhou?"N\xE3o enviada":"No celular")+"</span>")+'<button type="button" class="foto-x" data-tirar-foto="'+r(u.id)+'" aria-label="Remover foto">\xD7</button></div>').join("")+"</div>":"")+'<label class="photo-btn"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>Tirar foto<input type="file" accept="image/*" capture="environment" data-foto></label><label class="photo-btn" style="margin-top:8px">Escolher da galeria<input type="file" accept="image/*" multiple data-foto></label></section>'+(e.tipo==="visita"?'<section class="bloco"><h2>Or\xE7amento levantado</h2>'+(e.lev&&e.lev.itens.length?'<ul class="itens">'+e.lev.itens.map(u=>'<li><span class="q">'+r(u.qtd)+"</span><span>"+r(u.nome)+(u.obs?" \xB7 <small>"+r(u.obs)+"</small>":"")+"</span></li>").join("")+"</ul>":'<p class="dica" style="margin:0 0 10px">Liste os equipamentos e servi\xE7os para o Comercial montar o or\xE7amento.</p>')+'<div class="acoes"><button type="button" class="big big-ghost" data-folha="lev">'+(e.lev?"Editar or\xE7amento":"Incluir or\xE7amento")+"</button></div></section>":"")+'<section class="bloco"><h2><label for="rel">Resolu\xE7\xE3o \xB7 o que foi feito</label></h2><textarea id="rel" class="field" placeholder="Ex.: troquei a fonte da c\xE2mera 3, testei a grava\xE7\xE3o com o cliente.">'+r(h)+'</textarea></section>'+SA.html(e)+'<section class="bloco"><div class="acoes" style="margin:0"><button type="button" class="big big-yellow" data-acao="checkout">Terminei \xB7 fazer check-out</button><button type="button" class="big big-ghost" data-folha="extra">Usei um item a mais</button><button type="button" class="big big-ghost" data-folha="req">Falta material \xB7 pedir ao Estoque</button></div></section>'}else if(t.k==="saiu"||t.k==="contest")i='<section class="bloco status'+(t.k==="contest"?" st-div":"")+'"><h2>'+(t.k==="contest"?"Voc\xEA contestou a confer\xEAncia":"Check-out feito \xE0s "+x(e.co))+"</h2><p>"+(t.k==="contest"?r(e.confContest)+". O Estoque vai refazer a confer\xEAncia.":"O Estoque vai conferir o material que voltou. Voc\xEA recebe aqui para aceitar.")+"</p></section>",e.rel&&(l='<section class="bloco"><h2>Resolu\xE7\xE3o</h2><p class="obs">'+r(e.rel.texto)+"</p>"+(e.rel.fotos&&e.rel.fotos.length?'<p class="dica">'+e.rel.fotos.length+(e.rel.fotos.length===1?" foto":" fotos")+(s?" \xB7 guardado no celular, aguardando envio":" \xB7 enviado")+"</p>":"")+"</section>");else if(t.k==="conf"){const b=e.confPend,h=b.itens.filter(f=>f.st==="aplicado"),u=b.itens.filter(f=>f.st==="extra");i='<section class="bloco status"><h2>Confer\xEAncia do Estoque</h2><p>Confira o que o Estoque lan\xE7ou. Se estiver certo, aceite. A OS passa para Executado.</p></section>',l='<section class="bloco"><h2>Material</h2>'+(h.length?'<table class="conf"><thead><tr><th scope="col">Item</th><th scope="col">Saiu</th><th scope="col">Usou</th><th scope="col">Volta</th></tr></thead><tbody>'+h.map(f=>"<tr><td>"+r(f.nome)+"</td><td>"+ca(f)+"</td><td>"+r(f.usado)+"</td><td>"+r(f.dev)+"</td></tr>").join("")+"</tbody></table>":'<p class="dica" style="margin:0">Sem material de estoque nesta OS.</p>')+(u.length?'<h2 style="margin-top:14px">Itens adicionais</h2><ul class="itens">'+u.map(f=>'<li><span class="q">'+r(f.qtd)+"</span><span>"+r(f.nome)+"</span></li>").join("")+"</ul>":"")+'<p class="dica">'+r(b.resumo)+'</p><div class="acoes"><button type="button" class="big big-yellow" data-acao="aceitar">Est\xE1 certo \xB7 aceitar</button><button type="button" class="big big-ghost" data-folha="contestar">N\xE3o concordo</button></div></section>'}else t.k==="executada"?i='<section class="bloco status st-ok"><h2>OS executada</h2><p>Confer\xEAncia aceita. Obrigado!</p></section>':t.k==="voltou"&&(i='<section class="bloco status"><h2>OS voltou para a Assist\xEAncia</h2><p>'+(e.fromTecnico?"O seu pedido de material foi registrado. Quando o material estiver separado, a OS volta para voc\xEA.":"A Assist\xEAncia retirou esta OS do seu app.")+"</p></section>");const d=s?'<section class="bloco" style="background:#FFF6CC"><p class="dica" style="margin:0;color:#141414">\u25CF '+s+(s===1?" item guardado no celular, aguardando envio.":" itens guardados no celular, aguardando envio.")+"</p></section>":"";a.innerHTML=i+d+l+ga(e)+(t.k==="conf"||t.k==="ok"?"":ya(e))+ka(e),a.dataset.os=e.id;const w=c("#rel",a);w&&w.addEventListener("input",()=>v.gravar("rel."+e.id,w.value)),SA.ligar(a,e)}function E(a,e){const t=c("#folha");t.innerHTML='<div class="folha" role="dialog" aria-modal="true">'+a+"</div>",t.hidden=!1;const s=c(".folha",t);e&&e(s);const n=s.querySelector("textarea, input:not([type=radio]), select, button");n&&n.focus()}function k(){const a=c("#folha");a.hidden=!0,a.innerHTML=""}const ta=(a,e)=>'<div class="linha"><input class="field" type="number" min="1" inputmode="numeric" aria-label="Quantidade" value="'+r(a||1)+'"><input class="field" aria-label="Produto" placeholder="Produto" value="'+r(e||"")+'"><button type="button" class="linha-x" data-tirar-linha aria-label="Remover linha">\xD7</button></div>';function oa(a){return[...a.querySelectorAll(".linha")].map(e=>{const t=e.querySelectorAll("input");return{qtd:t[0].value,nome:t[1].value.trim(),obs:t[2]?t[2].value.trim():""}}).filter(e=>e.nome)}function S(a,e){let t=c(".erro",a);t||(t=document.createElement("div"),t.className="erro",t.setAttribute("role","alert"),c(".acoes",a).before(t)),t.textContent=e}const sa={div(a){E('<h2>Apontar diverg\xEAncia</h2><p class="sub">OS '+r(a.num)+" \xB7 "+r(a.cliente)+'</p><label class="flabel" for="f-div">O que est\xE1 diferente?</label><textarea id="f-div" class="field" placeholder="Ex.: veio 1 c\xE2mera a menos; endere\xE7o n\xE3o confere."></textarea><div class="acoes"><button type="button" class="big big-yellow" data-ok>Enviar diverg\xEAncia</button><button type="button" class="big big-ghost" data-fechar>Cancelar</button></div>',e=>c("[data-ok]",e).addEventListener("click",async()=>{const t=c("#f-div",e).value.trim();if(!t)return S(e,"Descreva a diverg\xEAncia.");await y(a.id,"div",{texto:t},"Diverg\xEAncia registrada.")&&k()}))},req(a){E('<h2>Pedir material ao Estoque</h2><p class="sub">A OS volta para Separa\xE7\xE3o e retorna a voc\xEA quando o material estiver pronto.</p><span class="flabel">Produtos</span><div data-linhas>'+ta()+'</div><button type="button" class="lnk" data-mais>+ Outro produto</button><label class="flabel" for="f-obs">Observa\xE7\xE3o (opcional)</label><input id="f-obs" class="field" maxlength="300"><div class="acoes"><button type="button" class="big big-yellow" data-ok>Enviar pedido</button><button type="button" class="big big-ghost" data-fechar>Cancelar</button></div>',e=>{c("[data-mais]",e).addEventListener("click",()=>c("[data-linhas]",e).insertAdjacentHTML("beforeend",ta())),c("[data-ok]",e).addEventListener("click",async()=>{const t=oa(e);if(!t.length)return S(e,"Informe pelo menos um produto.");if(t.some(s=>!(parseInt(s.qtd,10)>0)))return S(e,"Confira as quantidades.");await y(a.id,"req",{itens:t,obs:c("#f-obs",e).value},"Pedido de material registrado. A OS voltou para Separa\xE7\xE3o.")&&(k(),Sa())})})},extra(a){E('<h2>Usei um item a mais</h2><p class="sub">Entra como item adicional na OS (para incluir no or\xE7amento).</p><div class="linha" style="grid-template-columns:72px 1fr"><input id="f-q" class="field" type="number" min="1" inputmode="numeric" value="1" aria-label="Quantidade"><input id="f-n" class="field" placeholder="Produto" aria-label="Produto"></div><span class="flabel">De onde saiu</span><label class="opc"><input type="radio" name="f-o" value="tecnico" checked><span><b>Do meu estoque</b>J\xE1 estava no carro / estoque do t\xE9cnico</span></label><label class="opc"><input type="radio" name="f-o" value="empresa"><span><b>Do estoque da empresa</b>Retirado no almoxarifado para esta OS</span></label><div class="acoes"><button type="button" class="big big-yellow" data-ok>Incluir item</button><button type="button" class="big big-ghost" data-fechar>Cancelar</button></div>',e=>c("[data-ok]",e).addEventListener("click",async()=>{const t=c("#f-q",e).value,s=c("#f-n",e).value.trim();if(!s||!(parseInt(t,10)>0))return S(e,"Informe o produto e a quantidade.");await y(a.id,"extra",{qtd:t,nome:s,origem:c("input[name=f-o]:checked",e).value},"Item adicional inclu\xEDdo na OS.")&&k()}))},lev(a){const e=a.lev&&a.lev.itens.length?a.lev.itens:[{qtd:"1x",nome:"",obs:""}],t=s=>'<div class="linha" style="grid-template-columns:64px 1fr 44px"><input class="field" type="number" min="1" inputmode="numeric" aria-label="Quantidade" value="'+(parseInt(s.qtd,10)||1)+'"><input class="field" aria-label="Equipamento ou servi\xE7o" placeholder="Equipamento ou servi\xE7o" value="'+r(s.nome)+'"><button type="button" class="linha-x" data-tirar-linha aria-label="Remover linha">\xD7</button><input class="field" style="grid-column:2/4" aria-label="Detalhe" placeholder="Detalhe (opcional)" value="'+r(s.obs||"")+'"></div>';E('<h2>Or\xE7amento levantado</h2><p class="sub">Vai para o Comercial quando a visita for conclu\xEDda.</p><div data-linhas>'+e.map(t).join("")+'</div><button type="button" class="lnk" data-mais>+ Outro item</button><label class="flabel" for="f-obs">Observa\xE7\xF5es gerais</label><textarea id="f-obs" class="field">'+r(a.lev?a.lev.obs:"")+'</textarea><div class="acoes"><button type="button" class="big big-yellow" data-ok>Salvar or\xE7amento</button><button type="button" class="big big-ghost" data-fechar>Cancelar</button></div>',s=>{c("[data-mais]",s).addEventListener("click",()=>c("[data-linhas]",s).insertAdjacentHTML("beforeend",t({qtd:1,nome:""}))),c("[data-ok]",s).addEventListener("click",async()=>{const n=oa(s);if(!n.length)return S(s,"Inclua pelo menos um equipamento ou servi\xE7o.");await y(a.id,"lev",{itens:n,obs:c("#f-obs",s).value},"Or\xE7amento salvo na OS.")&&k()})})},contestar(a){E('<h2>N\xE3o concordo com a confer\xEAncia</h2><p class="sub">O Estoque vai refazer a confer\xEAncia.</p><label class="flabel" for="f-m">O que est\xE1 diferente?</label><textarea id="f-m" class="field" placeholder="Ex.: usei 3 c\xE2meras, n\xE3o 2."></textarea><div class="acoes"><button type="button" class="big big-yellow" data-ok>Enviar</button><button type="button" class="big big-ghost" data-fechar>Cancelar</button></div>',e=>c("[data-ok]",e).addEventListener("click",async()=>{const t=c("#f-m",e).value.trim();if(!t)return S(e,"Explique o que est\xE1 diferente.");await y(a.id,"contestar",{motivo:t},"Contesta\xE7\xE3o registrada.")&&k()}))},sair(){const a=o.fila.length+o.fotos.filter(e=>!e.enviada&&!e.falhou).length;E("<h2>Sair do app?</h2>"+(a?'<p class="sub" style="color:#8C1D18;font-weight:600">Aten\xE7\xE3o: '+a+(a===1?" item ainda n\xE3o foi enviado":" itens ainda n\xE3o foram enviados")+'. Se sair agora, eles ser\xE3o perdidos. Conecte-se \xE0 internet e espere aparecer "Tudo enviado".</p>':'<p class="sub">Para entrar de novo, voc\xEA vai precisar do usu\xE1rio e da senha.</p>')+'<div class="acoes"><button type="button" class="big '+(a?"big-ghost":"big-yellow")+'" data-ok>'+(a?"Sair mesmo assim":"Sair")+'</button><button type="button" class="big '+(a?"big-yellow":"big-ghost")+'" data-fechar>Continuar no app</button></div>',e=>c("[data-ok]",e).addEventListener("click",async()=>{try{await N("POST","/api/logout")}catch(t){if(!(t instanceof D))return S(e,"Sem internet. Para sair, conecte-se e tente de novo.")}await W(),v.apagar("eu"),location.replace("/login")}))}};function Sa(){o.osId&&history.back()}document.addEventListener("click",async a=>{const e=a.target.closest("button, [data-abrir]");if(!e){!c("#menu").hidden&&!a.target.closest("#menu")&&A();return}if(e.closest("#folha")&&e.hasAttribute("data-fechar"))return k();if(e.hasAttribute("data-tirar-linha")){const n=e.closest(".linha");n.parentElement.children.length>1?n.remove():n.querySelectorAll("input").forEach((i,l)=>{i.value=l===0?1:""});return}if(e.dataset.abrir){o.osId=e.dataset.abrir,history.pushState({os:o.osId},"","/app#"+o.osId),p(),scrollTo(0,0),c("#conteudo").focus();return}if(e.dataset.aba){o.aba=e.dataset.aba,o.osId&&(o.osId=null,history.replaceState({},"","/app")),p(),scrollTo(0,0);return}if(e.id==="sync"){g();return}if(e.id==="btn-menu"){c("#menu").hidden?Oa():A();return}if(e.id==="m-atualizar"){A(),g();return}if(e.id==="m-sair"){A(),sa.sair();return}if(e.id==="m-instalar"||e.hasAttribute("data-instalar")){A(),xa();return}if(e.hasAttribute("data-limpar-recusas")){o.recusas=[],await m("meta",[],"recusas"),p();return}const t=o.osId&&T(o.osId);if(!t)return;if(e.dataset.chk!=null){const n=v.ler("chk."+t.id,{});n[e.dataset.chk]=!n[e.dataset.chk],v.gravar("chk."+t.id,n),p();const i=c('[data-chk="'+e.dataset.chk+'"]');i&&i.focus();return}if(e.dataset.folha){sa[e.dataset.folha](t);return}if(e.dataset.tirarFoto){const n=o.fotos.find(i=>i.id===e.dataset.tirarFoto);n&&(await j("fotos",n.id),ea(n.id),o.fotos=o.fotos.filter(i=>i!==n),p());return}const s=e.dataset.acao;if(!(!s||e.getAttribute("aria-disabled")==="true")){if(s==="ok")return y(t.id,"ok",{},"OK enviado. A OS est\xE1 em execu\xE7\xE3o com voc\xEA.");if(s==="aceitar")return y(t.id,"aceitar",{},"Confer\xEAncia aceita. OS executada.");if(s==="checkin"){e.setAttribute("aria-disabled","true"),e.textContent="Registrando\u2026";const n=await aa();return y(t.id,"checkin",{gps:n},"Check-in registrado \xE0s "+x(Date.now())+".")}if(s==="checkout"){const n=(c("#rel")||{}).value||"";if(!n.trim()){M("Descreva a resolu\xE7\xE3o antes do check-out.",!0),c("#rel").focus();return}if(!(await CK.antesCheckout(t)))return;e.setAttribute("aria-disabled","true"),e.textContent="Registrando\u2026";const i=await aa(),l=o.fotos.filter(d=>d.os===t.id&&!d.falhou&&!d.assin&&!d.ck).map(d=>d.id);let sa=null;try{sa=await SA.tirar(t.id)}catch{}await y(t.id,"checkout",{texto:n,fotos:l,gps:i,assinatura:sa,assinNome:SA.nome(t.id)},"Check-out registrado.")?(v.apagar("rel."+t.id),SA.limpar(t.id)):p()}}}),document.addEventListener("change",a=>{const e=a.target;e.matches("[data-foto]")&&e.files&&e.files.length&&o.osId&&ba(o.osId,[...e.files])}),document.addEventListener("keydown",a=>{a.key==="Escape"&&(c("#folha").hidden?c("#menu").hidden||A():k())}),c("#folha").addEventListener("click",a=>{a.target.id==="folha"&&k()});function Oa(){c("#menu-quem").innerHTML="<b>"+r(o.eu?o.eu.nome:"")+"</b>"+r(o.eu&&o.eu.equipe?o.eu.equipe:""),c("#menu").hidden=!1,c("#btn-menu").setAttribute("aria-expanded","true"),c("#m-atualizar").focus()}function A(){c("#menu").hidden=!0,c("#btn-menu").setAttribute("aria-expanded","false")}window.addEventListener("popstate",()=>{o.osId=(location.hash||"").slice(1)||null,k(),p()});let na;function M(a,e){const t=c("#aviso");t.textContent=a,t.className="aviso"+(e?" av-erro":""),t.hidden=!1,clearTimeout(na),na=setTimeout(()=>{t.hidden=!0},e?6e3:4e3)}window.addEventListener("beforeinstallprompt",a=>{a.preventDefault(),o.instalar=a,p()}),window.addEventListener("appinstalled",()=>{o.instalar=null,p(),M("App instalado. O \xEDcone da \xC2ncora est\xE1 na tela inicial.")});async function xa(){if(o.instalar){o.instalar.prompt();try{await o.instalar.userChoice}catch{}o.instalar=null,p()}}async function Ea(){"serviceWorker"in navigator&&navigator.serviceWorker.register("/app-sw.js",{scope:"/app"}).catch(()=>{});try{G=await la()}catch{c("#conteudo").innerHTML='<div class="vazio"><b>N\xE3o foi poss\xEDvel abrir o armazenamento do celular</b>Feche o modo an\xF4nimo do navegador e abra de novo.</div>';return}o.eu=await B("meta","eu")||null,o.sync.quando=await B("meta","quando")||null,o.recusas=await B("meta","recusas")||[];for(const a of await R("os"))o.os.set(a.id,a);o.fila=(await R("fila")).sort((a,e)=>a.seq-e.seq),o.fotos=await R("fotos"),o.osId=(location.hash||"").slice(1)||null,o.osId&&history.replaceState({os:o.osId},"","/app#"+o.osId),navigator.onLine||(o.sync.estado="off"),p();try{const a=await N("GET","/api/eu");if(a.perfil!=="tecnico"){location.replace("/painel");return}o.eu&&o.eu.id!==a.id&&(await W(),o.os.clear(),o.fila=[],o.fotos=[],o.recusas=[]),o.eu={id:a.id,nome:a.nome,equipe:a.equipe},await m("meta",o.eu,"eu"),g()}catch(a){if(a instanceof D){o.fila.length?Z():location.replace("/login?volta=/app");return}o.sync.estado="off",o.eu||(c("#conteudo").innerHTML='<div class="vazio"><b>Sem internet</b>Abra o app com internet uma vez para baixar suas OS. Depois ele funciona mesmo sem sinal.</div>'),H()}}window.addEventListener("online",()=>g()),window.addEventListener("offline",()=>{o.sync.estado="off",H()}),document.addEventListener("visibilitychange",()=>{document.hidden||g()}),setInterval(()=>{document.hidden||g()},6e4),ES.instalar(),CK.instalar(),Ea();
