/**
 * SGO Âncora — Assistência Técnica › Manutenção preventiva.
 *
 * Cadastro dos clientes com contrato de preventiva e acompanhamento das preventivas do mês.
 * As OS do mês são abertas sozinhas no começo de cada mês (servidor: src/sgo/server/preventivas.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";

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
/** Situação da mensalidade do contrato na Omie (só consulta: na preventiva nada é enviado para a Omie). */
type SitMes = { mes: string; situacao: string; texto: string; vencimento: string; pagamento: string; boleto: boolean };
type SitPrev = { contratoNumero: string; empresa: string; contratoSituacao: string; encontrado: boolean; atrasadas: number; erro: string; atualizadoEm: number; mes: SitMes };
function chipSit(s: string) {
  return s === "paga" ? "chip chip-ok" : s === "vencida" ? "chip chip-late" : s === "parcial" ? "chip chip-warn" : s === "a_vencer" ? "chip pv-chip-run" : "chip";
}
function textoSit(x: SitPrev | undefined): string {
  if (!x) return "Ainda não conferido na Omie";
  if (!x.encontrado) return "Contrato não encontrado na Omie";
  if (x.erro) return "Erro ao consultar a Omie";
  return x.mes.texto;
}
/** Porcentagem da preventiva sobre a mensalidade do contrato (ex.: R$ 650 de R$ 6.400 = 10,16%). */
function pctPrev(valor: number | null | undefined, total: number | null | undefined): string {
  if (valor == null || !total) return "";
  return (Math.round((valor / total) * 10000) / 100).toFixed(2).replace(".", ",") + "%";
}
function dataBr(d: string) {
  return d ? d.slice(8, 10) + "/" + d.slice(5, 7) : "";
}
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

/** Rateio do contrato Omie entre serviços (src/sgo/server/contrato-rateio.ts). */
type LinhaRateio = { servico: string; nome: string; modo: "valor" | "pct" | "restante"; valor: number | null; reais: number | null; pct: number | null };
type Rateio = { linhas: LinhaRateio[]; fixo: number; disponivel: number | null; naoRateado: number; estourado: boolean; contrato?: { id: number; numero: string; cliente: string; valor: number | null; empresa: string; situacao: string } };
/** Contrato com parte de preventiva no rateio, mas sem cadastro aqui. */
type SemPrev = { id: number; numero: string; cliente: string; valor: number | null; empresa: string; motivo: string; prevReais: number | null };

/** Parte da mensalidade Omie que é preventiva, conforme o que foi digitado no formulário. */
function prevCalc(f: Form, disponivel?: number | null): number | null {
  const total = f.omie?.valor ?? null;
  const n = numBr(f.prevValor);
  if (f.prevModo === "total") return disponivel !== undefined ? disponivel : total;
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
  const [aba, setAba] = useState<"mes" | "contratos">("mes");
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
  const [sit, setSit] = useState<{ itens: Record<string, SitPrev>; ultima: number; mes: string } | null>(null);
  const [sitRodando, setSitRodando] = useState(false);
  const [semPrev, setSemPrev] = useState<SemPrev[]>([]);

  // Contratos que têm parte de Preventiva no rateio (Faturamento › Contratos) mas não estão cadastrados aqui.
  async function carregarSemPrev() {
    const r = await apiDc("GET", "/api/contrato-rateio/acerto").catch(() => null);
    if (!r || r.__status !== 200) return;
    setSemPrev(((r.itens as (SemPrev & { tipo: string })[]) || []).filter((x) => x.tipo === "sem-preventiva"));
  }
  /** Abre "Novo contrato" já com o contrato Omie escolhido (o valor da preventiva vem do rateio). */
  async function novoComContrato(id: number) {
    const r = await apiDc("GET", "/api/contrato-rateio?id=" + id).catch(() => null);
    const c = r && r.__status === 200 ? (r as unknown as Rateio).contrato : null;
    if (!c) { setErro("Não consegui abrir o contrato " + id + "."); return; }
    setAba("contratos");
    setForm({ ...formVazio(hoje), omie: { id: c.id, numero: c.numero, cliente: c.cliente, valor: c.valor, empresa: c.empresa, situacao: c.situacao } });
  }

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
    if (r.hoje) setHoje(String(r.hoje));
    setAgenda((r.agenda as typeof agenda) || null);
    void carregarSemPrev();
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

  // Link vindo de Faturamento › Contratos: /assistencia/preventiva?novo=<id do contrato Omie>.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const id = Number(q.get("novo"));
    if (!usar || !id) return;
    q.delete("novo");
    window.history.replaceState(null, "", window.location.pathname + (q.toString() ? "?" + q : ""));
    void novoComContrato(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usar]);

  useEffect(() => {
    void carregar().catch((e: Error) => setErro(e.message));
    void carregarMes().catch((e: Error) => setErro(e.message));
    void carregarSit().catch(() => undefined);
    void apiDc("GET", "/api/equipes")
      .then((r) => {
        const t = (r.tecnicos as { nome: string; equipe?: string }[] | undefined) || [];
        setEquipes([...new Set(t.map((x) => x.equipe || "Equipe " + String(x.nome || "").split(" ")[0]))].sort((a, b) => a.localeCompare(b, "pt-BR")));
      })
      .catch(() => undefined);
  }, []);

  async function carregarSit(m = mes) {
    const r = await apiDc("GET", "/api/os/omie-situacao/preventivas?mes=" + m);
    if (r.__status !== 200) return;
    setSit({ itens: (r.itens as Record<string, SitPrev>) || {}, ultima: Number(r.ultima) || 0, mes: m });
    return !!r.rodando;
  }
  async function atualizarSit() {
    setSitRodando(true);
    setErro("");
    try {
      const r = await apiDc("POST", "/api/os/omie-situacao/preventivas/atualizar", {});
      if (r.__status !== 200) throw new Error(String(r.erro || "Falha ao consultar a Omie."));
      // a consulta roda no servidor; confere a cada 3 s até terminar
      for (let i = 0; i < 60; i++) {
        await new Promise((ok) => setTimeout(ok, 3000));
        if (!(await carregarSit())) break;
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao consultar a Omie.");
    } finally {
      setSitRodando(false);
    }
  }

  function trocarMes(passo: number) {
    const [a, m] = mes.split("-").map(Number);
    const d = new Date(a!, m! - 1 + passo, 1);
    const novo = d.getFullYear() + "-" + p2(d.getMonth() + 1);
    setMes(novo);
    void carregarMes(novo);
    void carregarSit(novo).catch(() => undefined);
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

      {usar && semPrev.length ? (
        <div className="pv-rateio pv-semprev" role="alert">
          <b>
            {semPrev.length === 1 ? "1 contrato tem" : semPrev.length + " contratos têm"} parte de Preventiva no rateio, mas não {semPrev.length === 1 ? "está cadastrado" : "estão cadastrados"} aqui. As OS desses contratos não abrem.
          </b>
          <ul>
            {semPrev.map((x) => (
              <li key={x.id}>
                <span>
                  <b>{x.numero || "s/ nº"}</b> · {x.cliente} · {x.empresa} · Preventiva no rateio: <b>{x.prevReais == null ? "—" : brl(x.prevReais)}</b>/mês
                </span>
                <button type="button" className="btn-ghost" onClick={() => void novoComContrato(x.id)}>
                  Cadastrar preventiva
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="seg" role="tablist" aria-label="Visão">
        <button type="button" role="tab" aria-selected={aba === "mes"} className={"seg-btn" + (aba === "mes" ? " seg-on" : "")} onClick={() => setAba("mes")}>
          Preventivas do mês
        </button>
        <button type="button" role="tab" aria-selected={aba === "contratos"} className={"seg-btn" + (aba === "contratos" ? " seg-on" : "")} onClick={() => setAba("contratos")}>
          Contratos ({contratos.filter((c) => c.ativo).length})
        </button>
      </div>

      {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
      {aviso ? <div className="pv-ok" role="status">{aviso}</div> : null}

      {aba === "mes" ? (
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
            <div className="pv-head">
              <h2>Mensalidades de {mesTxt.toLowerCase()} na Omie</h2>
              <button type="button" className="btn-ghost" disabled={sitRodando} onClick={() => void atualizarSit()}>
                {sitRodando ? "Consultando a Omie…" : "Atualizar situação na Omie"}
              </button>
            </div>
            <p className="os-mute">
              Só consulta: o contrato é vinculado à Omie e o SGO confere lá se a mensalidade foi faturada e paga. Nada é enviado daqui.
              {sit?.ultima ? " Conferido em " + new Date(sit.ultima).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + "." : " Atualiza sozinho uma vez por dia."}
            </p>
            {(() => {
              const vinc = contratos.filter((c) => c.omie && (c.ativo || sit?.itens[String(c.id)]));
              if (!vinc.length) return <p className="os-mute">Nenhum contrato vinculado à Omie.</p>;
              return (
                <div className="pv-tabela pv-tab-omie" role="table" aria-label="Mensalidades na Omie">
                  <div className="pv-tr pv-th" role="row">
                    <span role="columnheader">Cliente</span>
                    <span role="columnheader">Contrato Omie</span>
                    <span role="columnheader">Situação</span>
                    <span role="columnheader">Vencimento</span>
                    <span role="columnheader">Pagamento</span>
                  </div>
                  {vinc.map((c) => {
                    const x = sit?.itens[String(c.id)];
                    return (
                      <div key={c.id} className="pv-tr" role="row">
                        <span role="cell">
                          <b>{c.cliente}</b>
                          {c.cidade ? <span className="os-mute"> · {c.cidade}</span> : null}
                        </span>
                        <span role="cell">{c.omie?.numero}{x?.empresa ? <span className="os-mute"> · {x.empresa}</span> : null}</span>
                        <span role="cell">
                          <span className={x && x.encontrado && !x.erro ? chipSit(x.mes.situacao) : x ? "chip chip-late" : "chip"} title={x?.erro || undefined}>{textoSit(x)}</span>
                          {x && x.atrasadas ? <span className="pv-falta"> · {x.atrasadas === 1 ? "1 mensalidade atrasada" : x.atrasadas + " mensalidades atrasadas"}</span> : null}
                          {x && x.contratoSituacao && x.contratoSituacao !== "Ativo" ? <span className="os-mute"> · contrato {x.contratoSituacao.toLowerCase()} na Omie</span> : null}
                        </span>
                        <span role="cell">{x?.mes.vencimento ? dataBr(x.mes.vencimento) : "—"}</span>
                        <span role="cell">{x?.mes.pagamento ? dataBr(x.mes.pagamento) : "—"}</span>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </section>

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
                  {c.omie ? (() => {
                    const x = sit?.itens[String(c.id)];
                    return (
                      <div>
                        <dt>Mensalidade de {mesTxt.toLowerCase()}</dt>
                        <dd>
                          <span className={x && x.encontrado && !x.erro ? chipSit(x.mes.situacao) : x ? "chip chip-late" : "chip"}>{textoSit(x)}</span>
                          {x && x.atrasadas ? <span className="pv-falta"> · {x.atrasadas === 1 ? "1 atrasada" : x.atrasadas + " atrasadas"}</span> : null}
                        </dd>
                      </div>
                    );
                  })() : null}
                  {c.omie ? <div><dt>Valor da preventiva</dt><dd>{c.valorPrev != null ? brl(c.valorPrev) + "/mês" + (c.prevModo === "total" ? (c.omie.valor != null && Math.abs(c.valorPrev - c.omie.valor) > 0.005 ? " (restante do contrato · " + pctPrev(c.valorPrev, c.omie.valor) + ")" : " (valor inteiro · 100%)") :pctPrev(c.valorPrev, c.omie.valor) ? " · " + pctPrev(c.valorPrev, c.omie.valor) + " do contrato" : "") : "—"}</dd></div> : null}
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
  const [rateio, setRateio] = useState<Rateio | null>(null);
  const mensal = props.freqs.find((x) => x.id === f.freq)?.mensal ?? true;
  const omieId = f.omie?.id ?? null;
  // Rateio do contrato: o que dele já está em outros serviços (portaria, comodato…).
  useEffect(() => {
    setRateio(null);
    if (!omieId) return;
    let vivo = true;
    void apiDc("GET", "/api/contrato-rateio?id=" + omieId)
      .then((r) => { if (vivo && r.__status === 200) setRateio(r as unknown as Rateio); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [omieId]);
  const outras = (rateio?.linhas || []).filter((l) => l.servico !== "preventiva");
  // Parte da preventiva já combinada no rateio do contrato (Faturamento › Contratos).
  const prevRateio = (rateio?.linhas || []).find((l) => l.servico === "preventiva") || null;
  const prevPreenchida = useRef<number | null>(props.form.id ? props.form.omie?.id ?? null : null);
  const [trouxe, setTrouxe] = useState(false);
  useEffect(() => {
    if (!rateio || !omieId || !prevRateio || prevPreenchida.current === omieId) return;
    prevPreenchida.current = omieId;
    const v = prevRateio.valor == null ? "" : String(prevRateio.valor).replace(".", ",");
    setF((x) => ({ ...x, prevModo: prevRateio.modo === "restante" ? "total" : prevRateio.modo, prevValor: prevRateio.modo === "restante" ? "" : v }));
    setTrouxe(true);
  }, [rateio, omieId, prevRateio]);
  const donoRestante = outras.find((l) => l.modo === "restante") || null;
  const fixoOutras = outras.reduce((s, l) => s + (l.modo === "restante" ? 0 : l.reais || 0), 0);
  const total = f.omie?.valor ?? null;
  const disponivel = total == null ? null : Math.max(0, Math.round((total - fixoOutras) * 100) / 100);
  // Outro serviço já fica com o restante: a preventiva precisa de valor ou porcentagem.
  useEffect(() => {
    if (donoRestante && f.prevModo === "total") setF((x) => ({ ...x, prevModo: "valor" }));
  }, [donoRestante, f.prevModo]);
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
              {prevRateio ? (
                <div className="pv-rateio pv-rateio-ok" role="note">
                  No rateio deste contrato a <b>Preventiva</b> está com <b>{prevRateio.reais == null ? "—" : brl(prevRateio.reais)}/mês</b>
                  {prevRateio.pct != null ? " (" + String(prevRateio.pct).replace(".", ",") + "%)" : ""}
                  {prevRateio.modo === "restante" ? ", ficando com o restante" : prevRateio.modo === "pct" ? ", em porcentagem" : ""}.{" "}
                  {trouxe ? "Já trouxe esse valor para cá. " : ""}Se mudar aqui, o rateio do contrato muda junto ao salvar.
                </div>
              ) : null}
              {outras.length ? (
                <div className="pv-rateio" role="note">
                  <b>Este contrato já está dividido com outros serviços:</b>
                  <ul>
                    {outras.map((l) => (
                      <li key={l.servico}>
                        {l.nome}: <b>{l.reais == null ? "—" : brl(l.reais)}</b>
                        {l.pct != null ? " (" + String(l.pct).replace(".", ",") + "%)" : ""}
                        {l.modo === "restante" ? " · fica com o restante" : ""}
                      </li>
                    ))}
                  </ul>
                  {donoRestante ? (
                    <span>
                      O restante do contrato é de <b>{donoRestante.nome}</b>. Informe o valor ou a porcentagem da preventiva: ele sai da parte de {donoRestante.nome}.
                    </span>
                  ) : (
                    <span>
                      Disponível para a preventiva: <b>{disponivel == null ? "—" : brl(disponivel)}</b>
                      {total && disponivel != null ? " (" + pctPrev(disponivel, total) + ")" : ""}.{" "}
                      {f.prevModo !== "total" ? (
                        <button type="button" className="btn-ghost" onClick={() => set({ prevModo: "total", prevValor: "" })}>
                          Vincular o restante
                        </button>
                      ) : null}
                    </span>
                  )}
                </div>
              ) : null}
              <div className="pv-prev">
                <div className="pv-radios" role="radiogroup" aria-labelledby="pv-pv-l">
                  {([["total", outras.length ? "Restante do contrato" : "Valor inteiro"], ["valor", "Valor em R$"], ["pct", "Porcentagem"]] as const)
                    .filter(([id]) => !(id === "total" && donoRestante))
                    .map(([id, nome]) => (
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
                  const v = prevCalc(f, outras.length ? disponivel : undefined);
                  if (v == null) return f.omie.valor == null ? "O contrato da Omie está sem valor." : "Informe " + (f.prevModo === "pct" ? "a porcentagem." : "o valor.");
                  if (disponivel != null && f.prevModo !== "total" && outras.length && v > (donoRestante ? (total ?? 0) - fixoOutras : disponivel) + 0.005)
                    return "Preventiva: " + brl(v) + "/mês · passa do disponível (" + brl(donoRestante ? Math.max(0, (total ?? 0) - fixoOutras) : disponivel) + "). Diminua o valor.";
                  if (f.prevModo === "total" && outras.length) return "Preventiva: " + brl(v) + "/mês = " + pctPrev(v, f.omie.valor) + " do contrato (o que sobra depois dos outros serviços).";
                  return "Preventiva: " + brl(v) + "/mês" + (f.omie.valor != null && f.prevModo !== "total" ? " = " + pctPrev(v, f.omie.valor) + " de " + brl(f.omie.valor) + " do contrato · o resto (" + brl(Math.max(0, f.omie.valor - v - fixoOutras)) + ") é outro serviço. O líquido da preventiva é essa mesma porcentagem do que a Omie receber." : " (o contrato inteiro).");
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
