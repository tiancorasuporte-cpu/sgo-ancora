/**
 * SGO Âncora — Assistência Técnica › Manutenção preventiva.
 *
 * Cadastro dos clientes com contrato de preventiva e acompanhamento das preventivas do mês.
 * As OS do mês são abertas sozinhas no começo de cada mês (servidor: src/sgo/server/preventivas.ts).
 */
import { useEffect, useMemo, useState } from "react";

import { apiDc } from "@/sgo/lib/dc";

type Omie = { id: number; numero: string; cliente: string; valor: number | null; situacao?: string; empresa: string; ativo?: boolean; doc?: string; resumo?: string };
type Ocorrencia = { de: string; ate: string; rot: string };
type Contrato = {
  id: number;
  cliente: string;
  parceiroId: number | null;
  documento: string | null;
  cidade: string;
  endereco: string;
  freq: string;
  freqNome: string;
  semana: number | null;
  inicio: string;
  fim: string | null;
  sistemas: string;
  pecas: string;
  pecasNome: string;
  equipe: string;
  tempoMin: number | null;
  obs: string;
  ativo: boolean;
  omie: Omie | null;
  prevModo: "total" | "valor" | "pct";
  prevValor: number | null;
  valorPrev: number | null;
  proxima: Ocorrencia | null;
  ultima: { de: string; rot: string; num: string; stage: number | null } | null;
};
type Opcao = { id: string; nome: string; mensal?: boolean };
type ItemMes = {
  contratoId: number;
  cliente: string;
  cidade: string;
  de: string;
  ate: string;
  rot: string;
  osId: string | null;
  num: string;
  stage: number | null;
  status: string;
  cls: string;
  tecnico: string;
  minutos: number;
  valorRef: number;
  valorCobrado: number;
};
type FinOs = { id: string; num: string; cliente: string; fim: string; minutos: number; pessoas: string[]; auxiliar: string; custoTec: number; custoAux: number; custo: number };
type FinLinha = {
  contratoId: number; cliente: string; cidade: string; ativo: boolean; freqNome: string;
  omie: { numero: string; valor: number | null } | null; prevModo: string; prevValor: number | null; valorPrev: number | null;
  os: FinOs[]; minutos: number; custo: number; resultado: number;
};
type Fin = { custoHora: { tec: number | null; aux: number | null }; linhas: FinLinha[]; semContrato: FinOs[]; avisos: string[] };
type Falta = { contratoId: number; cliente: string; cidade: string; de: string; ate: string; rot: string };
type Parceiro = { id: number; razao: string; fantasia: string | null; documento: string | null; cidade: string | null; uf: string | null; endereco: string | null; bairro: string | null };

const SISTEMAS = ["CFTV", "Alarme", "Controle de acesso", "Portão / automatizador", "Interfonia", "Cerca elétrica", "Outros"];
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

const p2 = (n: number) => (n < 10 ? "0" : "") + n;
const brl = (v: number | null | undefined) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dm = (s: string) => (s ? s.slice(8, 10) + "/" + s.slice(5, 7) : "");
const horas = (min: number) => {
  const m = Math.round(min || 0);
  return Math.floor(m / 60) + "h" + p2(m % 60);
};

type Form = {
  id: number | null;
  cliente: string;
  parceiroId: number | null;
  documento: string;
  cidade: string;
  endereco: string;
  omie: Omie | null;
  freq: string;
  semana: string;
  inicio: string;
  sistemas: string[];
  pecas: string;
  equipe: string;
  tempoH: string;
  tempoM: string;
  obs: string;
  ativo: boolean;
  fim: string;
  prevModo: "total" | "valor" | "pct";
  prevValor: string;
};

/** "1.200,50" → 1200.5; "45.5" → 45.5; vazio → NaN */
const numBr = (t: string) => { const v = t.trim(); return v ? Number(v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v) : NaN; };

/** Parte da mensalidade Omie que é preventiva, conforme o que foi digitado no formulário. */
function prevCalc(f: Form): number | null {
  const total = f.omie?.valor ?? null;
  const n = numBr(f.prevValor);
  if (f.prevModo === "total") return total;
  if (!f.prevValor.trim() || !(n >= 0)) return null;
  return f.prevModo === "valor" ? n : total == null ? null : Math.round(total * n) / 100;
}

function formVazio(hoje: string): Form {
  return {
    id: null, cliente: "", parceiroId: null, documento: "", cidade: "", endereco: "", omie: null,
    freq: "mensal", semana: "1", inicio: hoje.slice(0, 7) + "-01", sistemas: [], pecas: "avaliar", equipe: "",
    tempoH: "", tempoM: "", obs: "", ativo: true, fim: "", prevModo: "total", prevValor: "",
  };
}
function formDe(c: Contrato): Form {
  return {
    id: c.id, cliente: c.cliente, parceiroId: c.parceiroId, documento: c.documento || "", cidade: c.cidade, endereco: c.endereco,
    omie: c.omie, freq: c.freq, semana: String(c.semana || 1), inicio: c.inicio,
    sistemas: c.sistemas ? c.sistemas.split(",").map((s) => s.trim()).filter(Boolean) : [],
    pecas: c.pecas, equipe: c.equipe, tempoH: c.tempoMin ? String(Math.floor(c.tempoMin / 60)) : "",
    tempoM: c.tempoMin ? String(c.tempoMin % 60) : "", obs: c.obs, ativo: c.ativo, fim: c.fim || "",
    prevModo: c.prevModo || "total", prevValor: c.prevValor == null ? "" : String(c.prevValor).replace(".", ","),
  };
}

function abrirQuadroPreventivas() {
  try {
    localStorage.setItem("sgo.os.tipoF", JSON.stringify("prev"));
  } catch {
    /* sem armazenamento local: abre o quadro sem filtro */
  }
  window.location.href = "/assistencia/os";
}

export function Preventiva() {
  const [aba, setAba] = useState<"mes" | "contratos" | "fin">("mes");
  const [admin, setAdmin] = useState(false);
  const [fin, setFin] = useState<Fin | null>(null);
  const [finErro, setFinErro] = useState("");
  const [finAberto, setFinAberto] = useState<Record<number, boolean>>({});
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [freqs, setFreqs] = useState<Opcao[]>([]);
  const [pecas, setPecas] = useState<Opcao[]>([]);
  const [usar, setUsar] = useState(false);
  const [hoje, setHoje] = useState(() => {
    const d = new Date();
    return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
  });
  const [agenda, setAgenda] = useState<{ quando: string | null; ok: boolean | null; erro: string | null } | null>(null);
  const [mes, setMes] = useState(() => hoje.slice(0, 7));
  const [doMes, setDoMes] = useState<{ itens: ItemMes[]; faltam: Falta[] } | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [busca, setBusca] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [equipes, setEquipes] = useState<string[]>([]);

  async function carregar() {
    setErro("");
    const r = await apiDc("GET", "/api/preventivas");
    if (r.__status !== 200) {
      setErro(String(r.erro || "Não foi possível abrir as preventivas."));
      return;
    }
    setContratos(r.contratos as Contrato[]);
    setFreqs(r.freqs as Opcao[]);
    setPecas(r.pecas as Opcao[]);
    setUsar(!!r.usar);
    setAdmin(!!r.admin);
    if (r.hoje) setHoje(String(r.hoje));
    setAgenda((r.agenda as typeof agenda) || null);
  }
  async function carregarMes(m = mes) {
    setDoMes(null);
    const r = await apiDc("GET", "/api/preventivas/mes?mes=" + m);
    if (r.__status !== 200) {
      setErro(String(r.erro || "Não foi possível abrir as preventivas do mês."));
      return;
    }
    setDoMes({ itens: r.itens as ItemMes[], faltam: r.faltam as Falta[] });
  }

  useEffect(() => {
    void carregar().catch((e: Error) => setErro(e.message));
    void carregarMes().catch((e: Error) => setErro(e.message));
    void apiDc("GET", "/api/equipes")
      .then((r) => {
        const t = (r.tecnicos as { nome: string; equipe?: string }[] | undefined) || [];
        setEquipes([...new Set(t.map((x) => x.equipe || "Equipe " + String(x.nome || "").split(" ")[0]))].sort((a, b) => a.localeCompare(b, "pt-BR")));
      })
      .catch(() => undefined);
  }, []);

  async function carregarFin(m = mes) {
    setFin(null);
    setFinErro("");
    const r = await apiDc("GET", "/api/preventivas/financeiro?mes=" + m);
    if (r.__status !== 200) {
      setFinErro(String(r.erro || "Não foi possível abrir o relatório financeiro."));
      return;
    }
    setFin({ custoHora: r.custoHora as Fin["custoHora"], linhas: r.linhas as FinLinha[], semContrato: r.semContrato as FinOs[], avisos: r.avisos as string[] });
  }

  function trocarMes(passo: number) {
    const [a, m] = mes.split("-").map(Number);
    const d = new Date(a!, m! - 1 + passo, 1);
    const novo = d.getFullYear() + "-" + p2(d.getMonth() + 1);
    setMes(novo);
    void carregarMes(novo);
    if (aba === "fin") void carregarFin(novo).catch((e: Error) => setFinErro(e.message));
  }

  function abrirFin() {
    setAba("fin");
    void carregarFin().catch((e: Error) => setFinErro(e.message));
  }

  async function gerarMes() {
    setOcupado(true);
    setErro("");
    setAviso("");
    try {
      const r = await apiDc("POST", "/api/preventivas/gerar", { mes });
      if (r.__status !== 200) throw new Error(String(r.erro || "Falha ao abrir as OS."));
      const n = (r.criadas as unknown[]).length;
      setAviso(n ? n + (n === 1 ? " OS de preventiva aberta" : " OS de preventiva abertas") + " em Aguardando agendamento." : "Nenhuma OS nova: as preventivas deste mês já estavam abertas.");
      if ((r.erros as string[]).length) setErro((r.erros as string[]).join(" · "));
      await carregarMes();
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao abrir as OS.");
    } finally {
      setOcupado(false);
    }
  }

  const kpi = useMemo(() => {
    const l = doMes?.itens || [];
    const fin = l.filter((i) => (i.stage ?? 0) >= 6);
    return {
      previstas: l.length + (doMes?.faltam.length || 0),
      agendadas: l.filter((i) => i.stage === 4 || i.stage === 5).length,
      aguardando: l.filter((i) => i.stage === 3).length,
      feitas: fin.length,
      atrasadas: l.filter((i) => i.cls === "late").length,
      minutos: fin.reduce((s, i) => s + (i.minutos || 0), 0),
      ref: fin.reduce((s, i) => s + (i.valorRef || 0), 0),
    };
  }, [doMes]);

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return contratos.filter((c) => !q || (c.cliente + " " + c.cidade + " " + (c.omie?.numero || "") + " " + c.sistemas).toLowerCase().includes(q));
  }, [contratos, busca]);

  const [a, m] = mes.split("-").map(Number);
  const mesTxt = MESES[(m || 1) - 1] + " " + a;

  return (
    <div className="tela-os ck-pagina pv-pagina">
      <header className="ck-topo">
        <div>
          <div className="ck-kicker">Assistência técnica</div>
          <h1>Manutenção preventiva</h1>
          <p>
            Clientes com contrato de preventiva. No começo de cada mês as OS do mês entram sozinhas no Quadro de OS em
            “Aguardando agendamento”, marcadas como <span className="tipo tipo-prev">Preventiva</span>.
          </p>
        </div>
        <div className="pv-acoes">
          <button type="button" className="btn-ghost" onClick={abrirQuadroPreventivas}>
            Ver no Quadro de OS
          </button>
          {usar ? (
            <button type="button" className="btn-dark" onClick={() => setForm(formVazio(hoje))}>
              Novo contrato
            </button>
          ) : null}
        </div>
      </header>

      <div className="seg" role="tablist" aria-label="Visão">
        <button type="button" role="tab" aria-selected={aba === "mes"} className={"seg-btn" + (aba === "mes" ? " seg-on" : "")} onClick={() => setAba("mes")}>
          Preventivas do mês
        </button>
        <button type="button" role="tab" aria-selected={aba === "contratos"} className={"seg-btn" + (aba === "contratos" ? " seg-on" : "")} onClick={() => setAba("contratos")}>
          Contratos ({contratos.filter((c) => c.ativo).length})
        </button>
        {admin ? (
          <button type="button" role="tab" aria-selected={aba === "fin"} className={"seg-btn" + (aba === "fin" ? " seg-on" : "")} onClick={abrirFin}>
            Relatório financeiro
          </button>
        ) : null}
      </div>

      {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
      {aviso ? <div className="pv-ok" role="status">{aviso}</div> : null}

      {aba === "fin" ? (
        <>
          <div className="pv-barra">
            <div className="pv-mes" role="group" aria-label="Mês">
              <button type="button" aria-label="Mês anterior" onClick={() => trocarMes(-1)}>‹</button>
              <b>{mesTxt}</b>
              <button type="button" aria-label="Próximo mês" onClick={() => trocarMes(1)}>›</button>
            </div>
            <span className="os-mute">
              Só o valor da preventiva de cada contrato (não a mensalidade inteira) × custo do técnico nas OS de preventiva finalizadas no mês.
            </span>
          </div>
          {finErro ? <div className="os-erro" role="alert">{finErro}</div> : null}
          {!fin && !finErro ? <p className="os-mute">Calculando…</p> : null}
          {fin ? (() => {
            const rec = fin.linhas.reduce((t, l) => t + (l.valorPrev || 0), 0);
            const todas = fin.linhas.flatMap((l) => l.os).concat(fin.semContrato);
            const min = todas.reduce((t, o) => t + o.minutos, 0);
            const cus = todas.reduce((t, o) => t + o.custo, 0);
            const res = rec - cus;
            const ch = fin.custoHora;
            return (
              <>
                <div className="pv-kpis">
                  <div className="pv-kpi"><span>Preventivas no mês</span><b>{brl(rec)}</b><small>{fin.linhas.length} {fin.linhas.length === 1 ? "contrato" : "contratos"} · só o valor da preventiva</small></div>
                  <div className="pv-kpi"><span>Horas no cliente</span><b>{horas(min)}</b><small>{todas.length} {todas.length === 1 ? "OS finalizada" : "OS finalizadas"}</small></div>
                  <div className="pv-kpi"><span>Custo do técnico</span><b>{brl(cus)}</b><small>técnico {ch.tec == null ? "sem custo" : brl(ch.tec) + "/h"} · auxiliar {ch.aux == null ? "sem custo" : brl(ch.aux) + "/h"}</small></div>
                  <div className="pv-kpi pv-kpi-dark"><span>Resultado</span><b className={res < 0 ? "pv-neg" : ""}>{brl(res)}</b><small>{rec ? "margem " + (Math.round((res / rec) * 1000) / 10).toLocaleString("pt-BR") + "%" : "preventiva − custo do técnico"}</small></div>
                </div>
                {fin.avisos.length ? <div className="pv-aviso" role="status">⚠ {fin.avisos.join(" · ")}</div> : null}
                <section className="ck-card">
                  <h2>Contratos em {mesTxt.toLowerCase()}</h2>
                  {!fin.linhas.length ? <p className="os-mute">Nenhum contrato de preventiva valendo neste mês.</p> : (
                    <div className="pv-tabela pv-fin" role="table" aria-label="Relatório financeiro das preventivas">
                      <div className="pv-tr pv-th" role="row">
                        <span role="columnheader">Cliente</span>
                        <span role="columnheader">Contrato Omie</span>
                        <span role="columnheader" className="r">Valor preventiva</span>
                        <span role="columnheader" className="r">OS</span>
                        <span role="columnheader" className="r">Horas</span>
                        <span role="columnheader" className="r">Custo técnico</span>
                        <span role="columnheader" className="r">Resultado</span>
                      </div>
                      {fin.linhas.map((l) => {
                        const ab = !!finAberto[l.contratoId];
                        return (
                          <div key={l.contratoId} role="rowgroup">
                            <button type="button" className={"pv-tr pv-fin-l" + (ab ? " pv-fin-on" : "")} role="row" aria-expanded={ab} onClick={() => setFinAberto({ ...finAberto, [l.contratoId]: !ab })}>
                              <span role="cell"><b>{l.cliente}</b>{l.cidade ? <span className="os-mute"> · {l.cidade}</span> : null}{!l.ativo ? <span className="os-mute"> · encerrado</span> : null}</span>
                              <span role="cell">{l.omie ? l.omie.numero + (l.omie.valor != null ? " · " + brl(l.omie.valor) : "") : <span className="pv-falta">não vinculado</span>}</span>
                              <span role="cell" className="r">{l.valorPrev == null ? "—" : brl(l.valorPrev)}{l.prevModo === "pct" && l.prevValor != null ? <small className="os-mute"> ({String(l.prevValor).replace(".", ",")}%)</small> : null}</span>
                              <span role="cell" className="r">{l.os.length}</span>
                              <span role="cell" className="r">{l.minutos ? horas(l.minutos) : "—"}</span>
                              <span role="cell" className="r">{brl(l.custo)}</span>
                              <span role="cell" className={"r" + (l.resultado < 0 ? " pv-neg" : "")}><b>{brl(l.resultado)}</b></span>
                            </button>
                            {ab ? (
                              <div className="pv-fin-det">
                                {l.os.length ? l.os.map((o) => (
                                  <div key={o.id}>
                                    <b>OS {o.num}</b> · finalizada {dm(o.fim)} · {horas(o.minutos)} · {o.pessoas.join(", ") || "sem técnico"}{o.auxiliar ? " + " + o.auxiliar : ""} · custo {brl(o.custoTec)}{o.custoAux ? " + auxiliar " + brl(o.custoAux) : ""} = <b>{brl(o.custo)}</b>
                                  </div>
                                )) : <div className="os-mute">Nenhuma OS de preventiva finalizada neste mês.</div>}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                      <div className="pv-tr pv-fin-tot" role="row">
                        <span role="cell">Total · {fin.linhas.length} {fin.linhas.length === 1 ? "contrato" : "contratos"}</span>
                        <span role="cell" />
                        <span role="cell" className="r">{brl(rec)}</span>
                        <span role="cell" className="r">{todas.length - fin.semContrato.length}</span>
                        <span role="cell" className="r">{horas(min - fin.semContrato.reduce((t, o) => t + o.minutos, 0))}</span>
                        <span role="cell" className="r">{brl(cus - fin.semContrato.reduce((t, o) => t + o.custo, 0))}</span>
                        <span role="cell" className="r">{brl(rec - (cus - fin.semContrato.reduce((t, o) => t + o.custo, 0)))}</span>
                      </div>
                    </div>
                  )}
                  <p className="os-mute">Clique no cliente para ver as OS. Custo do técnico = tempo no cliente × custo por hora do técnico (× técnicos marcados no fechamento) + auxiliar, de Cadastros › Mão de obra.</p>
                </section>
                {fin.semContrato.length ? (
                  <section className="ck-card">
                    <h2>OS de preventiva sem contrato encontrado</h2>
                    <p className="os-mute">Finalizadas no mês como preventiva, mas sem contrato de preventiva deste cliente. O custo entra no total de cima.</p>
                    <ul className="pv-ul">
                      {fin.semContrato.map((o) => (
                        <li key={o.id}><b>OS {o.num}</b> · {o.cliente} · {dm(o.fim)} · {horas(o.minutos)} · custo {brl(o.custo)}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </>
            );
          })() : null}
        </>
      ) : aba === "mes" ? (
        <>
          <div className="pv-barra">
            <div className="pv-mes" role="group" aria-label="Mês">
              <button type="button" aria-label="Mês anterior" onClick={() => trocarMes(-1)}>‹</button>
              <b>{mesTxt}</b>
              <button type="button" aria-label="Próximo mês" onClick={() => trocarMes(1)}>›</button>
            </div>
            <span className="os-mute">
              {agenda?.quando ? "Abertura automática conferida em " + agenda.quando + (agenda.ok === false ? " · com erro: " + (agenda.erro || "") : "") : "A abertura automática roda uma vez por dia."}
            </span>
          </div>

          <div className="pv-kpis">
            <div className="pv-kpi pv-kpi-dark"><span>Previstas</span><b>{kpi.previstas}</b><small>no mês</small></div>
            <div className="pv-kpi"><span>Aguardando agendamento</span><b>{kpi.aguardando}</b><small>OS abertas sem data</small></div>
            <div className="pv-kpi"><span>Agendadas</span><b>{kpi.agendadas}</b><small>com data ou em execução</small></div>
            <div className="pv-kpi"><span>Feitas</span><b>{kpi.feitas}</b><small>executadas ou finalizadas</small></div>
            <div className={"pv-kpi" + (kpi.atrasadas ? " pv-kpi-late" : "")}><span>Atrasadas</span><b>{kpi.atrasadas}</b><small>semana prevista já passou</small></div>
            <div className="pv-kpi"><span>Horas no cliente</span><b>{horas(kpi.minutos)}</b><small>{kpi.ref ? "mão de obra de referência " + brl(kpi.ref) : "das preventivas feitas"}</small></div>
          </div>

          {doMes && doMes.faltam.length ? (
            <section className="ck-card pv-faltam">
              <div className="pv-head">
                <h2>{doMes.faltam.length === 1 ? "1 preventiva ainda sem OS" : doMes.faltam.length + " preventivas ainda sem OS"}</h2>
                {usar ? (
                  <button type="button" className="btn-dark" disabled={ocupado} onClick={() => void gerarMes()}>
                    {ocupado ? "Abrindo…" : "Abrir as OS de " + mesTxt.toLowerCase()}
                  </button>
                ) : null}
              </div>
              <p className="os-mute">
                O sistema abre sozinho as OS do mês atual. Para adiantar um mês que ainda não começou, use o botão.
              </p>
              <ul className="pv-ul">
                {doMes.faltam.map((x) => (
                  <li key={x.contratoId + x.de}>
                    <b>{x.rot}</b> · {x.cliente}
                    {x.cidade ? <span className="os-mute"> · {x.cidade}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="ck-card">
            <h2>OS de preventiva em {mesTxt.toLowerCase()}</h2>
            {!doMes ? <p className="os-mute">Carregando…</p> : null}
            {doMes && !doMes.itens.length ? <p className="os-mute">Nenhuma OS de preventiva aberta neste mês.</p> : null}
            {doMes && doMes.itens.length ? (
              <div className="pv-tabela" role="table" aria-label="Preventivas do mês">
                <div className="pv-tr pv-th" role="row">
                  <span role="columnheader">Semana prevista</span>
                  <span role="columnheader">Cliente</span>
                  <span role="columnheader">OS</span>
                  <span role="columnheader">Situação</span>
                  <span role="columnheader">Equipe</span>
                  <span role="columnheader" className="r">Tempo</span>
                </div>
                {doMes.itens.map((i) => (
                  <div key={i.contratoId + i.de} className="pv-tr" role="row">
                    <span role="cell">{i.rot}</span>
                    <span role="cell">
                      <b>{i.cliente}</b>
                      {i.cidade ? <span className="os-mute"> · {i.cidade}</span> : null}
                    </span>
                    <span role="cell">{i.num ? "OS " + i.num : "—"}</span>
                    <span role="cell">
                      <span className={"chip " + (i.cls === "ok" ? "chip-ok" : i.cls === "late" ? "chip-late" : i.cls === "run" ? "pv-chip-run" : "chip-warn")}>{i.status}</span>
                    </span>
                    <span role="cell" className="os-mute">{i.tecnico || "—"}</span>
                    <span role="cell" className="r">{i.minutos ? horas(i.minutos) : "—"}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        </>
      ) : (
        <section className="ck-card">
          <div className="pv-head">
            <h2>{lista.length === 1 ? "1 contrato" : lista.length + " contratos"}</h2>
            <input className="field pv-busca" value={busca} placeholder="Buscar cliente, cidade ou contrato" aria-label="Buscar contrato" onChange={(e) => setBusca(e.target.value)} />
          </div>
          {!lista.length ? <p className="os-mute">{contratos.length ? "Nenhum contrato com essa busca." : "Nenhum cliente com preventiva cadastrado ainda."}</p> : null}
          <div className="pv-contratos">
            {lista.map((c) => (
              <article key={c.id} className={"pv-ct" + (c.ativo ? "" : " pv-ct-off")}>
                <div className="pv-ct-top">
                  <div>
                    <h3>{c.cliente}</h3>
                    <p className="os-mute">{[c.cidade, c.sistemas].filter(Boolean).join(" · ") || "Sem sistemas informados"}</p>
                  </div>
                  {c.ativo ? <span className="tipo tipo-prev">Ativo</span> : <span className="chip">Encerrado</span>}
                </div>
                <dl className="pv-dl">
                  <div><dt>Periodicidade</dt><dd>{c.freqNome}{c.semana ? " · semana " + c.semana : ""}</dd></div>
                  <div><dt>Próxima</dt><dd>{c.proxima ? c.proxima.rot + (c.proxima.de.slice(0, 7) !== hoje.slice(0, 7) ? " · " + (MESES[Number(c.proxima.de.slice(5, 7)) - 1] || "").toLowerCase() : "") : "—"}</dd></div>
                  <div><dt>Última OS</dt><dd>{c.ultima ? (c.ultima.num ? "OS " + c.ultima.num + " · " : "") + dm(c.ultima.de) : "—"}</dd></div>
                  <div><dt>Peças</dt><dd>{c.pecasNome}</dd></div>
                  <div><dt>Contrato Omie</dt><dd>{c.omie ? c.omie.numero + (c.omie.valor != null ? " · " + brl(c.omie.valor) + "/mês" : "") : <span className="pv-falta">não vinculado</span>}</dd></div>
                  {c.omie ? <div><dt>Valor da preventiva</dt><dd>{c.valorPrev != null ? brl(c.valorPrev) + "/mês" + (c.prevModo === "pct" ? " (" + String(c.prevValor ?? 0).replace(".", ",") + "%)" : c.prevModo === "total" ? " (valor inteiro)" : "") : "—"}</dd></div> : null}
                  <div><dt>Equipe preferida</dt><dd>{c.equipe || "—"}{c.tempoMin ? " · " + horas(c.tempoMin) + " previstas" : ""}</dd></div>
                </dl>
                {usar ? (
                  <button type="button" className="btn-ghost" onClick={() => setForm(formDe(c))}>
                    Editar
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      )}

      {form ? (
        <FormContrato
          form={form}
          freqs={freqs}
          pecas={pecas}
          equipes={equipes}
          onFechar={() => setForm(null)}
          onSalvo={(n, geradas) => {
            setForm(null);
            setAviso("Contrato de " + n + " salvo." + (geradas ? " " + geradas + (geradas === 1 ? " OS de preventiva aberta" : " OS de preventiva abertas") + " para este mês." : ""));
            void carregar();
            void carregarMes();
          }}
        />
      ) : null}
    </div>
  );
}

function FormContrato(props: {
  form: Form;
  freqs: Opcao[];
  pecas: Opcao[];
  equipes: string[];
  onFechar: () => void;
  onSalvo: (cliente: string, geradas: number) => void;
}) {
  const [f, setF] = useState<Form>(props.form);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [cli, setCli] = useState<Parceiro[]>([]);
  const [omieQ, setOmieQ] = useState("");
  const [omieL, setOmieL] = useState<Omie[]>([]);
  const mensal = props.freqs.find((x) => x.id === f.freq)?.mensal ?? true;
  const set = (p: Partial<Form>) => {
    setErro("");
    setF((x) => ({ ...x, ...p }));
  };

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key === "Escape") props.onFechar();
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  useEffect(() => {
    const q = f.cliente.trim();
    if (q.length < 3 || f.parceiroId) {
      setCli([]);
      return;
    }
    const t = setTimeout(() => {
      void apiDc("GET", "/api/cadastros/busca?tipo=cliente&limite=8&q=" + encodeURIComponent(q))
        .then((r) => setCli((r.itens as Parceiro[]) || []))
        .catch(() => setCli([]));
    }, 300);
    return () => clearTimeout(t);
  }, [f.cliente, f.parceiroId]);

  useEffect(() => {
    const q = omieQ.trim();
    if (q.length < 2) {
      setOmieL([]);
      return;
    }
    const t = setTimeout(() => {
      void apiDc("GET", "/api/preventivas/contratos-omie?q=" + encodeURIComponent(q))
        .then((r) => setOmieL((r.itens as Omie[]) || []))
        .catch(() => setOmieL([]));
    }, 300);
    return () => clearTimeout(t);
  }, [omieQ]);

  async function salvar() {
    if (!f.cliente.trim()) return setErro("Informe o cliente.");
    if (!f.inicio) return setErro(mensal ? "Informe o mês da primeira preventiva." : "Informe a data da primeira preventiva.");
    const tempo = (parseInt(f.tempoH, 10) || 0) * 60 + (parseInt(f.tempoM, 10) || 0);
    setSalvando(true);
    try {
      const corpo = {
        cliente: f.cliente.trim(), parceiroId: f.parceiroId, documento: f.documento, cidade: f.cidade, endereco: f.endereco,
        omieContratoId: f.omie ? f.omie.id : null, freq: f.freq, semana: mensal ? Number(f.semana) : null,
        inicio: mensal ? f.inicio.slice(0, 7) + "-01" : f.inicio, sistemas: f.sistemas.join(", "), pecas: f.pecas,
        equipe: f.equipe, tempoMin: tempo || null, obs: f.obs, ativo: f.ativo,
        prevModo: f.omie ? f.prevModo : "total", prevValor: f.omie && f.prevModo !== "total" ? (Number.isFinite(numBr(f.prevValor)) ? numBr(f.prevValor) : f.prevValor) : null, fim: f.ativo ? f.fim || null : f.fim || new Date().toISOString().slice(0, 10),
      };
      const r = await apiDc(f.id ? "PUT" : "POST", "/api/preventivas" + (f.id ? "/" + f.id : ""), corpo);
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível salvar."));
      props.onSalvo(corpo.cliente, ((r.geradas as unknown[]) || []).length);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="hist-modal" role="presentation" onClick={props.onFechar}>
      <div className="hist-janela pv-janela" role="dialog" aria-modal="true" aria-labelledby="pv-tt" onClick={(e) => e.stopPropagation()}>
        <header className="hist-topo">
          <div>
            <h2 id="pv-tt">{f.id ? "Editar contrato de preventiva" : "Novo contrato de preventiva"}</h2>
            <p>As OS entram sozinhas no Quadro de OS no começo de cada mês.</p>
          </div>
          <button type="button" className="x-btn" onClick={props.onFechar} aria-label="Fechar">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>
        <div className="hist-corpo pv-form">
          <div className="pv-campo pv-rel">
            <label className="flabel" htmlFor="pv-cli">Cliente</label>
            <input
              id="pv-cli"
              className="field"
              autoComplete="off"
              value={f.cliente}
              placeholder="Nome, fantasia ou CNPJ/CPF do cadastro"
              onChange={(e) => set({ cliente: e.target.value, parceiroId: null })}
            />
            {f.parceiroId ? <span className="os-mute">Cliente do cadastro{f.documento ? " · " + f.documento : ""}</span> : null}
            {cli.length ? (
              <ul className="pv-sug" role="listbox" aria-label="Clientes do cadastro">
                {cli.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() =>
                        set({
                          cliente: p.fantasia || p.razao,
                          parceiroId: p.id,
                          documento: p.documento || "",
                          cidade: [p.cidade, p.uf].filter(Boolean).join(" - "),
                          endereco: [p.endereco, p.bairro].filter(Boolean).join(" · "),
                        })
                      }
                    >
                      <b>{p.fantasia || p.razao}</b>
                      <span className="os-mute">{[p.documento, p.cidade].filter(Boolean).join(" · ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="pv-grid2">
            <div className="pv-campo">
              <label className="flabel" htmlFor="pv-cid">Cidade</label>
              <input id="pv-cid" className="field" value={f.cidade} onChange={(e) => set({ cidade: e.target.value })} />
            </div>
            <div className="pv-campo">
              <label className="flabel" htmlFor="pv-end">Endereço</label>
              <input id="pv-end" className="field" value={f.endereco} onChange={(e) => set({ endereco: e.target.value })} />
            </div>
          </div>

          <div className="pv-campo pv-rel">
            <span className="flabel">Contrato na Omie (mensalidade)</span>
            {f.omie ? (
              <div className="pv-omie">
                <span>
                  <b>{f.omie.numero}</b> · {f.omie.cliente}
                  {f.omie.valor != null ? " · " + brl(f.omie.valor) + "/mês" : ""}
                  {f.omie.empresa ? <span className="os-mute"> · {f.omie.empresa}</span> : null}
                </span>
                <button type="button" className="btn-ghost" onClick={() => set({ omie: null })}>Trocar</button>
              </div>
            ) : (
              <>
                <input className="field" value={omieQ} placeholder="Buscar pelo cliente, número do contrato ou CNPJ" aria-label="Buscar contrato na Omie" onChange={(e) => setOmieQ(e.target.value)} />
                {omieL.length ? (
                  <ul className="pv-sug" role="listbox" aria-label="Contratos da Omie">
                    {omieL.map((o) => (
                      <li key={o.id}>
                        <button type="button" onClick={() => { set({ omie: o }); setOmieQ(""); setOmieL([]); }}>
                          <b>{o.numero} · {o.cliente}</b>
                          <span className="os-mute">
                            {[o.valor != null ? brl(o.valor) + "/mês" : "", o.empresa, o.ativo ? "ativo" : "inativo"].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <span className="os-mute">A cobrança mensal continua na Omie. O vínculo serve para o fechamento e os relatórios.</span>
              </>
            )}
          </div>

          {f.omie ? (
            <div className="pv-campo">
              <span className="flabel" id="pv-pv-l">Quanto dessa mensalidade é preventiva?</span>
              <div className="pv-prev">
                <div className="pv-radios" role="radiogroup" aria-labelledby="pv-pv-l">
                  {([["total", "Valor inteiro"], ["valor", "Valor em R$"], ["pct", "Porcentagem"]] as const).map(([id, nome]) => (
                    <label key={id} className={"pv-radio" + (f.prevModo === id ? " pv-radio-on" : "")}>
                      <input type="radio" name="pv-prevmodo" checked={f.prevModo === id} onChange={() => set({ prevModo: id })} />
                      {nome}
                    </label>
                  ))}
                </div>
                {f.prevModo !== "total" ? (
                  <span className="pv-prev-in">
                    {f.prevModo === "valor" ? <span>R$</span> : null}
                    <input className="field" inputMode="decimal" aria-label={f.prevModo === "pct" ? "Porcentagem da preventiva" : "Valor da preventiva por mês"} placeholder={f.prevModo === "pct" ? "0" : "0,00"} value={f.prevValor} onChange={(e) => set({ prevValor: e.target.value })} />
                    {f.prevModo === "pct" ? <span>%</span> : <span>/mês</span>}
                  </span>
                ) : null}
              </div>
              <span className="os-mute">
                {(() => {
                  const v = prevCalc(f);
                  if (v == null) return f.omie.valor == null ? "O contrato da Omie está sem valor." : "Informe " + (f.prevModo === "pct" ? "a porcentagem." : "o valor.");
                  return "Preventiva: " + brl(v) + "/mês" + (f.omie.valor != null && f.prevModo !== "total" ? " de " + brl(f.omie.valor) + " do contrato · o resto (" + brl(Math.max(0, f.omie.valor - v)) + ") é outro serviço." : " (o contrato inteiro).");
                })()}
              </span>
            </div>
          ) : null}

          <div className="pv-grid2">
            <div className="pv-campo">
              <label className="flabel" htmlFor="pv-freq">Periodicidade</label>
              <select id="pv-freq" className="field" value={f.freq} onChange={(e) => set({ freq: e.target.value })}>
                {props.freqs.map((x) => (
                  <option key={x.id} value={x.id}>{x.nome}</option>
                ))}
              </select>
            </div>
            {mensal ? (
              <div className="pv-campo">
                <label className="flabel" htmlFor="pv-sem">Semana do mês</label>
                <select id="pv-sem" className="field" value={f.semana} onChange={(e) => set({ semana: e.target.value })}>
                  <option value="1">Semana 1 (dias 1 a 7)</option>
                  <option value="2">Semana 2 (dias 8 a 14)</option>
                  <option value="3">Semana 3 (dias 15 a 21)</option>
                  <option value="4">Semana 4 (dias 22 a 28)</option>
                  <option value="5">Semana 5 (dia 29 ao fim)</option>
                </select>
              </div>
            ) : null}
            <div className="pv-campo">
              <label className="flabel" htmlFor="pv-ini">{mensal ? "Mês da primeira preventiva" : "Data da primeira preventiva"}</label>
              {mensal ? (
                <input id="pv-ini" className="field" type="month" value={f.inicio.slice(0, 7)} onChange={(e) => set({ inicio: e.target.value ? e.target.value + "-01" : "" })} />
              ) : (
                <input id="pv-ini" className="field" type="date" value={f.inicio} onChange={(e) => set({ inicio: e.target.value })} />
              )}
            </div>
          </div>
          <p className="os-mute">
            {mensal
              ? "A Assistência agenda o dia dentro da semana escolhida, conforme a carga de OS. Nos meses seguintes, conta a partir do mês da primeira preventiva."
              : "Repete a cada " + (f.freq === "semanal" ? "7" : "14") + " dias a partir da data da primeira preventiva. Cada visita aparece com a semana prevista."}
          </p>

          <div className="pv-campo">
            <span className="flabel">Sistemas cobertos</span>
            <div className="pv-chips">
              {SISTEMAS.map((s) => {
                const on = f.sistemas.includes(s);
                return (
                  <button key={s} type="button" aria-pressed={on} className={"pv-tog" + (on ? " pv-tog-on" : "")} onClick={() => set({ sistemas: on ? f.sistemas.filter((x) => x !== s) : [...f.sistemas, s] })}>
                    {s}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pv-campo">
            <span className="flabel">Peças e material</span>
            <div className="pv-radios" role="radiogroup" aria-label="Peças e material">
              {props.pecas.map((p) => (
                <label key={p.id} className={"pv-radio" + (f.pecas === p.id ? " pv-radio-on" : "")}>
                  <input type="radio" name="pv-pecas" checked={f.pecas === p.id} onChange={() => set({ pecas: p.id })} />
                  {p.nome}
                </label>
              ))}
            </div>
            <span className="os-mute">No fechamento da OS dá para mudar caso a caso.</span>
          </div>

          <div className="pv-grid2">
            <div className="pv-campo">
              <label className="flabel" htmlFor="pv-eq">Equipe preferida</label>
              <select id="pv-eq" className="field" value={f.equipe} onChange={(e) => set({ equipe: e.target.value })}>
                <option value="">Qualquer equipe</option>
                {(f.equipe && !props.equipes.includes(f.equipe) ? [f.equipe, ...props.equipes] : props.equipes).map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </select>
            </div>
            <div className="pv-campo">
              <span className="flabel">Tempo estimado da visita</span>
              <div className="pv-tempo">
                <input className="field" inputMode="numeric" aria-label="Horas" value={f.tempoH} onChange={(e) => set({ tempoH: e.target.value.replace(/\D/g, "").slice(0, 2) })} /> h
                <input className="field" inputMode="numeric" aria-label="Minutos" value={f.tempoM} onChange={(e) => set({ tempoM: e.target.value.replace(/\D/g, "").slice(0, 2) })} /> min
              </div>
            </div>
          </div>

          <div className="pv-campo">
            <label className="flabel" htmlFor="pv-obs">Observação para o técnico</label>
            <textarea id="pv-obs" className="field" rows={3} value={f.obs} placeholder="Ex.: falar com o zelador; limpar câmeras externas e testar baterias" onChange={(e) => set({ obs: e.target.value })} />
          </div>

          <div className="pv-grid2">
            <label className="pv-check">
              <input type="checkbox" checked={f.ativo} onChange={(e) => set({ ativo: e.target.checked })} />
              Contrato ativo (abre as OS todo mês)
            </label>
            <div className="pv-campo">
              <label className="flabel" htmlFor="pv-fim">Fim do contrato (opcional)</label>
              <input id="pv-fim" className="field" type="date" value={f.fim} onChange={(e) => set({ fim: e.target.value })} />
            </div>
          </div>

          {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
        </div>
        <footer className="pv-rodape">
          <button type="button" className="btn-ghost" onClick={props.onFechar}>Cancelar</button>
          <button type="button" className="btn-dark" disabled={salvando} onClick={() => void salvar()}>
            {salvando ? "Salvando…" : "Salvar contrato"}
          </button>
        </footer>
      </div>
    </div>
  );
}
