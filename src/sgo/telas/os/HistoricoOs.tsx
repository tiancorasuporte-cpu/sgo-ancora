import { useEffect, useState } from "react";

import { apiDc } from "@/sgo/lib/dc";
import { gravarFotosOs, IncluirFoto } from "@/sgo/telas/os/IncluirFoto";
import { ligarFinanceiroOs } from "@/sgo/telas/os/complementos";
import { baixarViaCliente, baixarViaInterna, type OsCard } from "@/sgo/telas/os/os-pdf";

type FinOs = { abrir: (id: string) => void; pode: () => Promise<boolean> };
function finOs(): FinOs | null {
  return typeof window === "undefined" ? null : ((window as unknown as { sgoFinOs?: FinOs }).sgoFinOs ?? null);
}

type Resumo = {
  id: string;
  num: string;
  cliente: string;
  cidade: string;
  servico: string;
  tecnico: string;
  tipo: string;
  sub: string;
  agenda: string;
  quando: number;
  /** OS excluída (vem da auditoria: só número, quem excluiu e quando) */
  excluida?: boolean;
  excluidoPor?: string;
};

type Situacao = "finalizadas" | "excluidas" | "todas";
const SITUACOES: { v: Situacao; label: string }[] = [
  { v: "finalizadas", label: "Finalizadas" },
  { v: "excluidas", label: "Excluídas" },
  { v: "todas", label: "Todas" },
];

type Item = { qtd: string; nome: string; st: string; usado?: number | null; dev?: number | null };
type CheckItem = {
  id?: string;
  rotulo: string;
  resultado: string;
  obs: string;
  valor?: string;
  fotos?: string[];
};
const RES: Record<string, string> = { ok: "OK", nok: "NÃO", na: "N/A" };
type Check = { id?: string; nome: string; status: string; obs: string; itens: CheckItem[] };
type Hist = { quando: string; quem: string; acao: string };
type Detalhe = Resumo & {
  obs: string;
  subproblema: { nome: string; problema: string } | null;
  rel: {
    texto: string;
    fotos: string[];
    assinatura: string;
    assinNome: string;
    por: string;
    quando: string;
  };
  itens: Item[];
  checks: Check[];
  hist: Hist[];
};

const TIPOS: Record<string, string> = {
  pedido: "Instalação",
  manut: "Manutenção",
  monit: "Monitoramento",
  prev: "Manutenção preventiva",
  ret: "Retrabalho",
  gar: "Garantia",
  visita: "Visita técnica",
};

function quando(ms: number) {
  if (!ms) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

const POR_PAGINA = 20;

export function HistoricoOs() {
  const [q, setQ] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [itens, setItens] = useState<Resumo[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [os, setOs] = useState<Detalhe | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [situacao, setSituacao] = useState<Situacao>("finalizadas");
  const [verFin, setVerFin] = useState(false);
  const [fotoBusy, setFotoBusy] = useState("");
  const [card, setCard] = useState<OsCard | null>(null);
  const [pdfBusy, setPdfBusy] = useState<"cli" | "int" | "">("");

  // Análise financeira da OS: só para quem tem "Vê análise financeira" (ou administrador)
  useEffect(() => {
    ligarFinanceiroOs();
    void finOs()?.pode().then(setVerFin);
  }, []);

  async function buscar(extra?: {
    q?: string;
    de?: string;
    ate?: string;
    pagina?: number;
    situacao?: Situacao;
  }) {
    const busca = extra?.q ?? q;
    const inicio = extra?.de ?? de;
    const fim = extra?.ate ?? ate;
    const pag = Math.max(1, extra?.pagina ?? pagina);
    setOcupado(true);
    setErro("");
    const params = new URLSearchParams();
    if (busca.trim()) params.set("q", busca.trim());
    if (inicio) params.set("de", inicio);
    if (fim) params.set("ate", fim);
    params.set("pagina", String(pag));
    params.set("por", String(POR_PAGINA));
    const sit = extra?.situacao ?? situacao;
    if (sit !== "finalizadas") params.set("situacao", sit);
    try {
      const r = await apiDc(
        "GET",
        "/api/os/historico" + (params.toString() ? "?" + params.toString() : ""),
      );
      if (r.__status !== 200) {
        setErro(String(r.erro || "Não foi possível buscar o histórico."));
        return;
      }
      const lista = (r.itens as Resumo[]) || [];
      const tot = typeof r.total === "number" ? r.total : lista.length;
      const pagOk = typeof r.pagina === "number" ? r.pagina : pag;
      setItens(lista);
      setTotal(tot);
      setPagina(pagOk);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível buscar o histórico.");
    } finally {
      setOcupado(false);
    }
  }

  function iso(d: Date) {
    const p = (n: number) => (n < 10 ? "0" : "") + n;
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function periodo(dias: number | "mes" | "tudo") {
    const hoje = new Date();
    let inicio = "";
    const fim = dias === "tudo" ? "" : iso(hoje);
    if (dias === "mes") {
      inicio = iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
    } else if (typeof dias === "number") {
      const d = new Date(hoje);
      d.setDate(d.getDate() - (dias - 1));
      inicio = iso(d);
    }
    setDe(inicio);
    setAte(fim);
    setPagina(1);
    void buscar({ de: inicio, ate: fim, pagina: 1 });
  }

  function irPagina(nova: number) {
    const totPag = Math.max(1, Math.ceil(total / POR_PAGINA) || 1);
    const alvo = Math.min(Math.max(1, nova), totPag);
    setPagina(alvo);
    void buscar({ pagina: alvo });
  }

  function fechar() {
    setAberta(null);
    setOs(null);
    setCard(null);
    setPdfBusy("");
  }

  async function abrir(id: string, silencioso?: boolean) {
    setAberta(id);
    if (!silencioso) {
      setOs(null);
      setCard(null);
    }
    setErro("");
    try {
      const r = await apiDc("GET", "/api/os/historico?id=" + encodeURIComponent(id));
      if (r.__status !== 200) {
        setErro(String(r.erro || "Não foi possível abrir a OS."));
        setAberta(null);
        return;
      }
      setOs(r.os as Detalhe);
      setCard((r.card as OsCard) || null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível abrir a OS.");
      setAberta(null);
    }
  }

  async function baixarPdf(tipo: "cli" | "int") {
    if (!card || !os || os.excluida) return;
    setPdfBusy(tipo);
    setErro("");
    try {
      if (tipo === "cli") await baixarViaCliente(card);
      else await baixarViaInterna(card);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gerar o PDF.");
    } finally {
      setPdfBusy("");
    }
  }

  async function incluirFoto(
    destino: "rel" | "check",
    files: File[],
    alvo?: { checkId: string; itemId: string },
  ) {
    if (!os) return;
    const id = os.id;
    setFotoBusy(destino === "rel" ? "rel" : "check:" + (alvo?.itemId || ""));
    setErro("");
    try {
      await gravarFotosOs(id, destino, files, alvo);
      await abrir(id, true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível incluir a foto.");
    } finally {
      setFotoBusy("");
    }
  }

  useEffect(() => {
    if (!aberta) return;
    function tecla(e: KeyboardEvent) {
      if (e.key === "Escape") fechar();
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [aberta]);

  useEffect(() => {
    void buscar({ q: "", de: "", ate: "", pagina: 1 });
  }, []);

  const tipo = os ? TIPOS[os.tipo] || os.tipo : "";
  const totPag = Math.max(1, Math.ceil(total / POR_PAGINA) || 1);
  const ini = total === 0 ? 0 : (pagina - 1) * POR_PAGINA + 1;
  const fim = Math.min(pagina * POR_PAGINA, total);

  return (
    <div className="tela-os ck-pagina">
      <header className="ck-topo">
        <div>
          <div className="ck-kicker">Assistência técnica</div>
          <h1>Histórico de OS</h1>
          <p>
            OS finalizadas e excluídas. Pesquise pelo número, cliente, cidade, técnico ou serviço.
          </p>
        </div>
        <a className="btn-ghost" href="/assistencia/os">
          Voltar ao quadro
        </a>
      </header>

      <form
        className="ck-card hist-busca"
        onSubmit={(e) => {
          e.preventDefault();
          setPagina(1);
          void buscar({ pagina: 1 });
        }}
      >
        <input
          className="field hist-q"
          value={q}
          placeholder="OS, cliente, cidade, técnico ou serviço"
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="hist-periodo">
          <span>De</span>
          <input
            className="field"
            type="date"
            value={de}
            aria-label="Data inicial"
            onChange={(e) => setDe(e.target.value)}
          />
          <span>Até</span>
          <input
            className="field"
            type="date"
            value={ate}
            aria-label="Data final"
            onChange={(e) => setAte(e.target.value)}
          />
        </div>
        <button type="submit" className="btn-dark" disabled={ocupado}>
          {ocupado ? "Buscando…" : "Buscar"}
        </button>
        <div className="hist-atalhos">
          <div className="hist-sit" role="group" aria-label="Situação da OS">
            {SITUACOES.map((s) => (
              <button
                key={s.v}
                type="button"
                className={situacao === s.v ? "hist-sit-on" : ""}
                aria-pressed={situacao === s.v}
                onClick={() => {
                  setSituacao(s.v);
                  setPagina(1);
                  fechar();
                  void buscar({ pagina: 1, situacao: s.v });
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => periodo(7)}>
            7 dias
          </button>
          <button type="button" onClick={() => periodo(30)}>
            30 dias
          </button>
          <button type="button" onClick={() => periodo("mes")}>
            Este mês
          </button>
          <button type="button" onClick={() => periodo("tudo")}>
            Tudo
          </button>
        </div>
      </form>

      {erro ? <div className="os-erro">{erro}</div> : null}

      <section className="ck-card">
        <h2>
          {(() => {
            const nome =
              situacao === "excluidas"
                ? ["excluída", "excluídas"]
                : situacao === "todas"
                  ? ["", ""]
                  : ["finalizada", "finalizadas"];
            if (total === 0) return situacao === "todas" ? "Nenhuma OS" : "Nenhuma OS " + nome[0];
            return total === 1 ? ("1 OS " + nome[0]).trim() : (total + " OS " + nome[1]).trim();
          })()}
        </h2>
        {situacao !== "finalizadas" ? (
          <p className="os-mute hist-nota">
            A OS excluída sai do sistema; fica registrado só o número, quem excluiu e quando.
          </p>
        ) : null}
        <div className="hist-lista">
          {itens.map((item) =>
            item.excluida ? (
              <div key={item.id} className="hist-linha hist-linha-exc">
                <strong>OS {item.num || "—"}</strong>
                <span>
                  <span className="hist-tag-exc">Excluída</span>
                </span>
                <span className="os-mute">Excluída por {item.excluidoPor || "—"}</span>
                <span className="os-mute">—</span>
                <span className="os-mute">{quando(item.quando)}</span>
              </div>
            ) : (
              <button
                key={item.id}
                type="button"
                className={aberta === item.id ? "hist-linha hist-linha-on" : "hist-linha"}
                onClick={() => void abrir(item.id)}
              >
                <strong>OS {item.num}</strong>
                <span>{item.cliente}</span>
                <span className="os-mute">
                  {[item.cidade, TIPOS[item.tipo] || item.tipo].filter(Boolean).join(" · ")}
                </span>
                <span className="os-mute">{item.tecnico || "—"}</span>
                <span className="os-mute">{quando(item.quando)}</span>
              </button>
            ),
          )}
        </div>
        {total > 0 ? (
          <div className="hist-pag">
            <span className="hist-pag-info">
              Mostrando {ini}–{fim} de {total}
              {totPag > 1 ? " · pág. " + pagina + "/" + totPag : ""}
            </span>
            {totPag > 1 ? (
              <div className="hist-pag-btns">
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={ocupado || pagina <= 1}
                  onClick={() => irPagina(pagina - 1)}
                >
                  Anterior
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={ocupado || pagina >= totPag}
                  onClick={() => irPagina(pagina + 1)}
                >
                  Próxima
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {aberta ? (
        <div className="hist-modal" role="presentation" onClick={fechar}>
          <div
            className="hist-janela"
            role="dialog"
            aria-modal="true"
            aria-label={os ? "OS " + os.num : "OS"}
            onClick={(e) => e.stopPropagation()}
          >
            <header className="hist-topo">
              <div>
                <h2>{os ? "OS " + os.num : "Abrindo OS"}</h2>
                <p>{os ? os.cliente : "Carregando o atendimento…"}</p>
              </div>
              <button type="button" className="x-btn" onClick={fechar} aria-label="Fechar">
                <svg
                  aria-hidden="true"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </header>
            <div className="hist-corpo">
              {!os ? <p className="os-mute">Carregando…</p> : null}
              {os ? (
                <>
                  <p className="os-mute">
                    {[os.cidade, tipo, os.sub, os.servico].filter(Boolean).join(" · ")}
                  </p>
                  <div className="hist-fatos">
                    <span>Técnico: {os.tecnico || "—"}</span>
                    <span>Agenda: {os.agenda || "—"}</span>
                    <span>Finalizada: {quando(os.quando) || "—"}</span>
                  </div>
                  {!os.excluida && card ? (
                    <div className="os-pdf-row" role="group" aria-label="Baixar PDF da OS">
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={!!pdfBusy}
                        onClick={() => void baixarPdf("cli")}
                      >
                        {pdfBusy === "cli" ? "Gerando…" : "PDF · via do cliente"}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={!!pdfBusy}
                        onClick={() => void baixarPdf("int")}
                      >
                        {pdfBusy === "int" ? "Gerando…" : "PDF · nossa via"}
                      </button>
                    </div>
                  ) : null}
                  {verFin ? (
                    <button
                      type="button"
                      className="hist-fin-btn"
                      onClick={() => finOs()?.abrir(os.id)}
                    >
                      Análise financeira da OS
                    </button>
                  ) : null}
                  {os.subproblema?.nome ? (
                    <p className="os-mute">
                      Problema: {os.subproblema.problema ? os.subproblema.problema + " · " : ""}
                      {os.subproblema.nome}
                    </p>
                  ) : null}
                  {os.obs ? (
                    <div>
                      <h3>Observação</h3>
                      <p className="z3m">{os.obs}</p>
                    </div>
                  ) : null}
                  <div>
                    <h3>Resolução</h3>
                    <p className="z3m">{os.rel.texto || "Sem texto de resolução."}</p>
                    {os.rel.por ? (
                      <p className="os-mute">
                        {os.rel.por}
                        {os.rel.quando ? " · " + os.rel.quando : ""}
                      </p>
                    ) : null}
                    {os.rel.fotos.length ? (
                      <div className="hist-fotos">
                        {os.rel.fotos.map((url) => (
                          <a key={url} href={url} target="_blank" rel="noreferrer">
                            <img src={url} alt="Foto da OS" />
                          </a>
                        ))}
                      </div>
                    ) : null}
                    {!os.excluida ? (
                      <IncluirFoto busy={fotoBusy === "rel"} onFiles={(files) => void incluirFoto("rel", files)} />
                    ) : null}
                    {os.rel.assinatura ? (
                      <div className="hist-assin">
                        <img src={os.rel.assinatura} alt="Assinatura do cliente" />
                        <span>{os.rel.assinNome || "Assinatura do cliente"}</span>
                      </div>
                    ) : null}
                  </div>
                  {os.itens.length ? (
                    <div>
                      <h3>Materiais</h3>
                      <ul className="hist-ul">
                        {os.itens.map((item, i) => (
                          <li key={item.nome + i}>
                            {item.st === "aplicado" && item.usado != null
                              ? item.usado + "× " + item.nome + (item.dev ? " · devolvido " + item.dev : "")
                              : item.qtd + " " + item.nome}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {os.checks.length ? (
                    <div>
                      <h3>Checklists</h3>
                      {os.checks.map((ch, i) => (
                        <div key={ch.nome + i} className="os-bloco">
                          <div className="os-head">
                            <strong>{ch.nome}</strong>
                            <span
                              className={ch.status === "feito" ? "chip chip-ok" : "chip chip-warn"}
                            >
                              {ch.status === "feito" ? "Preenchido" : "Pendente"}
                            </span>
                          </div>
                          {ch.obs ? (
                            <p className="z3m">{ch.obs}</p>
                          ) : (
                            <p className="os-mute">Sem observação.</p>
                          )}
                          {ch.itens.map((it, j) => (
                            <div key={it.rotulo + j}>
                              <p className="os-mute">
                                {it.resultado
                                  ? (RES[it.resultado] || it.resultado.toUpperCase()) + " · "
                                  : ""}
                                {it.rotulo}
                                {it.valor ? ": " + it.valor : ""}
                                {it.obs ? " — " + it.obs : ""}
                              </p>
                              {it.fotos && it.fotos.length ? (
                                <div className="os-ck-fotos">
                                  {it.fotos.map((f) => (
                                    <a
                                      key={f}
                                      href={f}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={"Abrir foto: " + it.rotulo}
                                    >
                                      <img src={f} alt={"Foto: " + it.rotulo} loading="lazy" />
                                    </a>
                                  ))}
                                </div>
                              ) : null}
                              {ch.id && it.id ? (
                                <IncluirFoto
                                  busy={fotoBusy === "check:" + it.id}
                                  onFiles={(files) =>
                                    void incluirFoto("check", files, { checkId: ch.id || "", itemId: it.id || "" })
                                  }
                                />
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {os.hist.length ? (
                    <div>
                      <h3>Histórico</h3>
                      <ul className="hist-ul">
                        {os.hist.map((h, i) => (
                          <li key={h.quando + i}>
                            <span className="os-mute">
                              {[h.quando, h.quem].filter(Boolean).join(" · ")}
                            </span>
                            <div>{h.acao}</div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
