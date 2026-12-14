/**
 * PDF da OS nas telas Histórico e OS finalizadas.
 * - Via do cliente: reutiliza window.sgoVia (via-montar.js)
 * - Nossa via: relatório interno com materiais, checklist e histórico
 */
import viaMontarSrc from "./via-montar.js?raw";

export type OsCard = Record<string, unknown> & {
  id?: string;
  num?: string;
  cliente?: string;
  cidade?: string;
  documento?: string;
  cpf?: string;
  cnpj?: string;
  tecnico?: string;
  auxiliar?: string;
  servico?: string;
  tipo?: string;
  sub?: string;
  obs?: string;
  orc?: string;
  ticket?: string;
  agenda?: string;
  finDate?: string;
  ci?: number;
  co?: number;
  pausaMs?: number;
  itens?: Array<Record<string, unknown>>;
  hist?: Array<{ quando?: string; quem?: string; acao?: string }>;
  checks?: Array<Record<string, unknown>>;
  rel?: {
    texto?: string;
    fotos?: string[];
    assinatura?: string;
    assinNome?: string;
    por?: string;
    quando?: string;
  };
  fech?: Record<string, unknown>;
  orcamento?: { id?: string; num?: string };
};

type SgoVia = {
  montar: (c: OsCard) => string;
  baixarPdf: (c: OsCard) => Promise<unknown>;
  nomeArquivo: (c: OsCard) => string;
};

function esc(s: unknown) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

function brl(v: unknown) {
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function ensureSgoVia(): SgoVia {
  const w = window as unknown as { sgoVia?: SgoVia };
  if (w.sgoVia) return w.sgoVia;
  // via-montar.js define window.sgoVia ao executar
  // eslint-disable-next-line no-eval
  (0, eval)(viaMontarSrc);
  if (!w.sgoVia) throw new Error("Gerador da via do cliente não carregou.");
  return w.sgoVia;
}

function precosDe(d: Record<string, unknown>) {
  const itens = Array.isArray(d.itens) ? d.itens : [];
  let prodSub = 0;
  let allSub = 0;
  const lista: Array<{ nome: string; qtd: number; preco: number; total: number }> = [];
  for (const raw of itens) {
    const i = raw as Record<string, unknown>;
    if (!i) continue;
    const linha = Number(i.total) || 0;
    allSub += linha;
    if (i.tipo === "servico") continue;
    prodSub += linha;
    const qtd = Number(i.qtd) || 1;
    lista.push({
      nome: (String(i.descricao || "") + (i.obs ? " (" + i.obs + ")" : "")).slice(0, 120),
      qtd,
      preco: Math.round((linha / qtd) * 100) / 100,
      total: linha,
    });
  }
  const desc = Math.min(allSub, Math.max(0, Number(d.desconto) || 0));
  return {
    itens: lista,
    desconto: allSub > 0 ? Math.round(desc * (prodSub / allSub) * 100) / 100 : 0,
  };
}

async function comDocumento(c: OsCard): Promise<OsCard> {
  if (c.documento || c.cpf || c.cnpj || !c.id) return c;
  try {
    const r = await fetch("/api/geo/os?id=" + encodeURIComponent(c.id), {
      credentials: "same-origin",
      headers: { "x-sgo": "1" },
    });
    if (!r.ok) return c;
    const j = (await r.json()) as { documento?: string };
    if (!j?.documento) return c;
    return { ...c, documento: j.documento };
  } catch {
    return c;
  }
}

async function comPrecos(c: OsCard): Promise<OsCard> {
  if ((c.produtosOrc as unknown[])?.length || (c.produtosVia as unknown[])?.length) return c;
  const id = (c.orcamento as { id?: string } | undefined)?.id;
  const num = (c.orcamento as { num?: string } | undefined)?.num || c.orc;
  if (!id && !num) return c;
  try {
    const r = await fetch("/api/orcamento-ver/" + encodeURIComponent(String(id || num)), {
      credentials: "same-origin",
      headers: { "x-sgo": "1" },
    });
    if (!r.ok) return c;
    const j = (await r.json()) as { item?: { dados?: Record<string, unknown> } };
    const d = j?.item?.dados;
    if (!d) return c;
    const pack = precosDe(d);
    return { ...c, produtosVia: pack.itens, descontoProd: pack.desconto };
  } catch {
    return c;
  }
}

async function prepararVia(c: OsCard) {
  return comPrecos(await comDocumento(c));
}

function tipoLabel(c: OsCard) {
  const map: Record<string, string> = {
    pedido: "Instalação",
    manut: "Manutenção",
    monit: "Monitoramento",
    prev: "Manutenção preventiva",
    ret: "Retrabalho",
    gar: "Garantia",
    visita: "Visita técnica",
  };
  const base = map[String(c.tipo || "")] || "Atendimento";
  return base + (c.sub ? " · " + c.sub : "");
}

function docFmt(c: OsCard) {
  const raw = String(c.documento || c.cpf || c.cnpj || "").trim();
  const d = raw.replace(/\D+/g, "");
  if (!raw) return { label: "CPF/CNPJ", valor: "—" };
  if (d.length === 14)
    return { label: "CNPJ", valor: d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") };
  if (d.length === 11)
    return { label: "CPF", valor: d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") };
  return { label: "CPF/CNPJ", valor: raw };
}

function hm(ms: number) {
  try {
    return new Date(ms).toLocaleTimeString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function dataHora(ms: number) {
  try {
    return new Date(ms).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  } catch {
    return "—";
  }
}

function dur(ci?: number, co?: number, pausaMs?: number) {
  if (!ci || !co) return "—";
  const min = Math.max(0, Math.round((co - ci - (Number(pausaMs) || 0)) / 6e4));
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? h + " h" + (m ? " " + String(m).padStart(2, "0") + " min" : "") : m + " min";
}

function stItem(t: Record<string, unknown>) {
  if (t.st === "aplicado")
    return "Usado " + String(t.usado ?? t.qtd ?? "") + (t.dev ? " · devolvido " + t.dev : "");
  if (t.st === "extra") return "Extra";
  return String(t.st || "—");
}

function montarViaInterna(c: OsCard) {
  const doc = docFmt(c);
  const agora = new Date();
  const emitido = agora.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const fech = (c.fech || {}) as Record<string, unknown>;
  const rel = c.rel || {};
  const itens = Array.isArray(c.itens) ? c.itens : [];
  const hist = Array.isArray(c.hist) ? c.hist : [];
  const checks = Array.isArray(c.checks) ? c.checks : [];
  const fotos = (rel.fotos || []).filter((u) => String(u).startsWith("/"));
  const origem = [c.orcamento?.num || c.orc, c.ticket].filter(Boolean).join(" · ") || "—";
  const equipe = c.tecnico
    ? String(c.tecnico) + (c.auxiliar ? " · auxiliar: " + c.auxiliar : "")
    : "—";

  const css =
    "@page{size:A4;margin:12mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
    "body{margin:0;font:12px/1.45 Inter,system-ui,sans-serif;color:#141414;background:#fff}" +
    ".folha{max-width:186mm;margin:0 auto;padding:0;background:#fff}" +
    ".top{display:flex;align-items:center;gap:14px;border-bottom:4px solid #FFD200;padding-bottom:10px}" +
    ".top img{width:58px;height:58px;object-fit:contain}.top .emp{flex:1}.top .emp b{display:block;font-size:17px}" +
    ".top .emp span{color:#555;font-size:11px}.top .os{text-align:right}" +
    ".top .os .k{display:inline-block;background:#141414;color:#FFD200;font-weight:800;font-size:10.5px;letter-spacing:.6px;text-transform:uppercase;padding:3px 8px;border-radius:4px}" +
    ".top .os .n{font-size:20px;font-weight:800;margin-top:4px}.top .os .d{color:#555;font-size:11px}" +
    "h2{font-size:11px;letter-spacing:.7px;text-transform:uppercase;margin:16px 0 6px;padding-bottom:4px;border-bottom:1px solid #ddd}" +
    ".g{display:grid;grid-template-columns:repeat(3,1fr);gap:6px 18px}.g .l{font-size:9.5px;letter-spacing:.5px;text-transform:uppercase;color:#666}.g .v{font-weight:600}" +
    "table{width:100%;border-collapse:collapse}th{font-size:9.5px;letter-spacing:.5px;text-transform:uppercase;color:#666;text-align:left;font-weight:600;padding:4px 6px;border-bottom:1px solid #ccc}" +
    "td{padding:5px 6px;border-bottom:1px solid #eee;vertical-align:top}" +
    ".rel{white-space:pre-wrap;background:#f7f7f3;border-left:3px solid #FFD200;padding:8px 10px;border-radius:0 6px 6px 0}" +
    ".fotos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.fotos img{width:100%;height:140px;object-fit:cover;border-radius:6px;border:1px solid #ddd}" +
    ".rod{margin-top:18px;border-top:1px solid #ddd;padding-top:6px;font-size:10px;color:#666;display:flex;justify-content:space-between;gap:10px}" +
    "section{break-inside:avoid}.vazio{color:#777;font-style:italic}";

  let h = '<div class="folha">';
  h +=
    '<div class="top"><img src="/img/logo-ancora.png" alt=""><div class="emp"><b>ÂNCORA SEGURANÇA</b><span>Portaria remota · monitoramento · segurança eletrônica</span></div>' +
    '<div class="os"><span class="k">Nossa via · uso interno</span><div class="n">OS Nº ' +
    esc(c.num) +
    '</div><div class="d">Emitido em ' +
    esc(emitido) +
    "</div></div></div>";

  h +=
    '<section><h2>Cliente e serviço</h2><div class="g">' +
    '<div><div class="l">Cliente</div><div class="v">' +
    esc(c.cliente || "—") +
    "</div></div>" +
    "<div><div class=\"l\">" +
    esc(doc.label) +
    '</div><div class="v">' +
    esc(doc.valor) +
    "</div></div>" +
    '<div><div class="l">Cidade</div><div class="v">' +
    esc(c.cidade || "—") +
    "</div></div>" +
    '<div><div class="l">Tipo</div><div class="v">' +
    esc(tipoLabel(c)) +
    "</div></div>" +
    '<div style="grid-column:span 2"><div class="l">Serviço</div><div class="v">' +
    esc(c.servico || "—") +
    "</div></div>" +
    '<div><div class="l">Origem</div><div class="v">' +
    esc(origem) +
    "</div></div>" +
    '<div><div class="l">Equipe</div><div class="v">' +
    esc(equipe) +
    "</div></div>" +
    '<div><div class="l">Agenda</div><div class="v">' +
    esc(c.agenda || "—") +
    "</div></div>" +
    '<div><div class="l">Finalizada</div><div class="v">' +
    esc(c.finDate ? c.finDate.split("-").reverse().join("/") : "—") +
    "</div></div></div></section>";

  h +=
    '<section><h2>Atendimento no local</h2><div class="g">' +
    '<div><div class="l">Check-in</div><div class="v">' +
    esc(c.ci ? hm(Number(c.ci)) : "—") +
    "</div></div>" +
    '<div><div class="l">Check-out</div><div class="v">' +
    esc(c.co ? hm(Number(c.co)) : "—") +
    "</div></div>" +
    '<div><div class="l">Tempo no local</div><div class="v">' +
    esc(dur(Number(c.ci), Number(c.co), Number(c.pausaMs))) +
    "</div></div>" +
    '<div><div class="l">Tempo fechado</div><div class="v">' +
    esc(fech.minutos != null ? String(fech.minutos) + " min" : "—") +
    "</div></div></div></section>";

  if (c.obs) {
    h += '<section><h2>Observação</h2><div class="rel">' + esc(c.obs) + "</div></section>";
  }

  h +=
    '<section><h2>Resolução</h2><div class="rel">' +
    (rel.texto ? esc(rel.texto) : '<span class="vazio">Sem resolução registrada.</span>') +
    "</div>" +
    (rel.por
      ? '<div style="margin-top:6px;color:#555;font-size:11px">' +
        esc(rel.por) +
        (rel.quando ? " · " + esc(rel.quando) : "") +
        "</div>"
      : "") +
    "</section>";

  h +=
    '<section><h2>Materiais</h2>' +
    (itens.length
      ? "<table><tr><th>Qtd</th><th>Item</th><th>Situação</th></tr>" +
        itens
          .map(
            (t) =>
              "<tr><td>" +
              esc(t.qtd) +
              "</td><td>" +
              esc(t.nome) +
              "</td><td>" +
              esc(stItem(t)) +
              "</td></tr>",
          )
          .join("") +
        "</table>"
      : '<div class="vazio">Nenhum material nesta OS.</div>') +
    "</section>";

  if (checks.length) {
    h += "<section><h2>Checklists</h2>";
    for (const ch of checks) {
      const itensCh = Array.isArray(ch.itens) ? (ch.itens as Array<Record<string, unknown>>) : [];
      h +=
        "<div style=\"margin-bottom:10px\"><b>" +
        esc(ch.nome) +
        "</b> · " +
        esc(ch.status === "feito" ? "feito" : "pendente") +
        (ch.obs ? "<div class=\"rel\" style=\"margin-top:4px\">" + esc(ch.obs) + "</div>" : "");
      if (itensCh.length) {
        h +=
          "<table style=\"margin-top:4px\"><tr><th>Item</th><th>Resultado</th><th>Obs.</th></tr>" +
          itensCh
            .map((it) => {
              const res =
                it.resultado === "ok" ? "OK" : it.resultado === "nok" ? "NÃO" : it.resultado === "na" ? "N/A" : "—";
              return (
                "<tr><td>" +
                esc(it.rotulo) +
                "</td><td>" +
                esc(res) +
                "</td><td>" +
                esc(it.obs || it.valor || "—") +
                "</td></tr>"
              );
            })
            .join("") +
          "</table>";
      }
      h += "</div>";
    }
    h += "</section>";
  }

  if (fotos.length) {
    h +=
      '<section><h2>Fotos</h2><div class="fotos">' +
      fotos.map((u, i) => '<img src="' + esc(u) + '" alt="Foto ' + (i + 1) + '">').join("") +
      "</div></section>";
  }

  if (rel.assinatura && String(rel.assinatura).startsWith("/")) {
    h +=
      '<section><h2>Assinatura do cliente</h2><img src="' +
      esc(rel.assinatura) +
      '" alt="Assinatura" style="max-height:90px;max-width:280px;border-bottom:1.5px solid #141414">' +
      '<div style="font-size:11px;color:#555;margin-top:4px">' +
      esc(rel.assinNome || "Cliente") +
      "</div></section>";
  }

  if (hist.length) {
    h +=
      "<section><h2>Histórico interno</h2><table><tr><th>Quando</th><th>Quem</th><th>Ação</th></tr>" +
      hist
        .map(
          (t) =>
            "<tr><td>" +
            esc(t.quando) +
            "</td><td>" +
            esc(t.quem) +
            "</td><td>" +
            esc(t.acao) +
            "</td></tr>",
        )
        .join("") +
      "</table></section>";
  }

  h +=
    '<div class="rod"><span>Âncora Segurança · uso interno</span><span>OS ' +
    esc(c.num) +
    " · " +
    esc(dataHora(Date.now())) +
    "</span></div></div>";

  return {
    titulo: "OS-" + c.num + " · nossa via",
    css,
    corpo: h,
    html:
      '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>' +
      esc("OS-" + c.num + " · nossa via") +
      "</title><style>" +
      css +
      "</style></head><body>" +
      h +
      "</body></html>",
  };
}

function nomeArquivoInterno(c: OsCard) {
  const cli = String(c.cliente || "cliente")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return ("OS-" + c.num + " - " + cli + " - nossa via").slice(0, 120) + ".pdf";
}

async function pdfDeHtml(html: string, nome: string) {
  const velho = document.getElementById("os-pdf-frame");
  if (velho) velho.remove();
  const fr = document.createElement("iframe");
  fr.id = "os-pdf-frame";
  fr.setAttribute("aria-hidden", "true");
  fr.tabIndex = -1;
  fr.style.cssText = "position:fixed;left:-10000px;top:0;width:820px;height:1200px;border:0";
  document.body.appendChild(fr);
  const doc = fr.contentWindow!.document;
  doc.open();
  doc.write(html);
  doc.close();

  const win = fr.contentWindow!;
  const H2P = "https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js";
  const waitImgs = Promise.all(
    [].slice.call(doc.images).map(
      (im: HTMLImageElement) =>
        im.complete
          ? 0
          : new Promise((ok) => {
              im.onload = im.onerror = () => ok(0);
              setTimeout(() => ok(0), 8000);
            }),
    ),
  );
  await waitImgs;
  if (!(win as unknown as { html2pdf?: unknown }).html2pdf) {
    await new Promise<void>((ok, erro) => {
      const s = doc.createElement("script");
      s.src = H2P;
      s.onload = () =>
        (win as unknown as { html2pdf?: unknown }).html2pdf
          ? ok()
          : erro(new Error("gerador de PDF indisponível"));
      s.onerror = () => erro(new Error("não foi possível carregar o gerador de PDF"));
      doc.head.appendChild(s);
    });
  }
  const folha = doc.querySelector(".folha");
  if (!folha) throw new Error("Folha do PDF não encontrada.");
  const o = win.JSON.parse(
    JSON.stringify({
      margin: [10, 10, 10, 10],
      filename: nome,
      image: { type: "jpeg", quality: 0.92 },
      html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff", windowWidth: 820 },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      pagebreak: { mode: ["css", "legacy"], avoid: ["section", "tr", ".fotos img"] },
    }),
  );
  try {
    await (win as unknown as { html2pdf: () => { set: (x: unknown) => { from: (el: Element) => { save: () => Promise<unknown> } } } }).html2pdf()
      .set(o)
      .from(folha)
      .save();
  } finally {
    setTimeout(() => fr.remove(), 1500);
  }
}

/** Baixa o PDF da via do cliente (mesmo layout do Quadro de OS). */
export async function baixarViaCliente(card: OsCard) {
  const via = ensureSgoVia();
  const pronto = await prepararVia(card);
  await via.baixarPdf(pronto);
  return via.nomeArquivo(pronto);
}

/** Baixa o PDF da nossa via (uso interno: materiais, checklist e histórico). */
export async function baixarViaInterna(card: OsCard) {
  const completo = await comDocumento(card);
  const pack = montarViaInterna(completo);
  await pdfDeHtml(pack.html, nomeArquivoInterno(completo));
  return nomeArquivoInterno(completo);
}
