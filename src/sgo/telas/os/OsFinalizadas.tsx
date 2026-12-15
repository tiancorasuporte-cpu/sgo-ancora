import { useEffect, useMemo, useState } from "react";

import { apiDc } from "@/sgo/lib/dc";
import { gravarFotosOs, IncluirFoto } from "@/sgo/telas/os/IncluirFoto";
import { ligarFinanceiroOs, ligarOmieEnvio } from "@/sgo/telas/os/complementos";
import { baixarViaCliente, baixarViaInterna, type OsCard } from "@/sgo/telas/os/os-pdf";

/* Assistência › OS finalizadas: OS que já passaram do passo 8 (fechamento com o cliente).
 * Cartões "A enviar para a Omie" / "Enviadas" / "Todas" filtram a lista; as enviadas mostram os números gerados na Omie.
 * Clicar na OS abre todos os detalhes; o envio em si é feito no painel da OS do quadro. */

type Omie = { status: "enviado" | "plano" | "pendente" | "desconsiderada"; quando?: string; por?: string; modo?: string; pedido?: string; os?: string; motivo?: string };
type Item = {
  id: string;
  num: string;
  cliente: string;
  cidade: string;
  tipo: string;
  sub: string;
  servico: string;
  equipe: string;
  finDate: string;
  fechEm: number | null;
  fechPor: string;
  fechMeio?: string;
  fechContato?: string;
  legado: boolean;
  valor: number | null;
  cobertura: string;
  empresa: string;
  omie: Omie;
  bonif: Bonif | null;
};
/* OS bonificada no passo 8 (sem cobrança, não vai para a Omie), aprovada por 2 pessoas autorizadas */
type Bonif = { motivo: string; por: string[]; em?: number | null };
type Linha = { descricao: string; codigo?: string; unidade?: string; qtd: number; unit: number; total: number; origem?: string };
type Fat = {
  produtos: Linha[];
  servicos: Linha[];
  desconto: number;
  valorProdutos: number;
  valorServicos: number;
  total: number;
  fonteMO: string;
  cobertura: string;
};
type CheckItem = { id?: string; rotulo: string; resultado: string; obs: string; valor?: string; fotos?: string[] };
type Detalhe = {
  id: string;
  num: string;
  cliente: string;
  cidade: string;
  servico: string;
  tecnico: string;
  tipo: string;
  sub: string;
  obs: string;
  subproblema: { nome: string; problema: string } | null;
  rel: { texto: string; fotos: string[]; assinatura: string; assinNome: string; por: string; quando: string };
  itens: { qtd: string; nome: string; st: string; usado?: number | null; dev?: number | null }[];
  checks: { id?: string; nome: string; status: string; obs: string; itens: CheckItem[] }[];
  hist: { quando: string; quem: string; acao: string }[];
};
type Extra = {
  finDate: string;
  auxiliar: string;
  equipe: string;
  minutos: number;
  orcamento: string;
  resumoFech: string;
  fechEm: number | null;
  fechPor: string;
  fechMeio?: string;
  fechContato?: string;
  empresa: string;
  omie: Omie;
  bonif: Bonif | null;
};
/* Situação na Omie (paga, vencida, a vencer...) — atualizada 1x por dia e pelo botão. Valores ficam no Relatório financeiro. */
type SitTitulo = { parcela: string; vencimento: string; pagamento: string; status: string; boleto: boolean; valor?: number; pago?: number };
type Sit = {
  situacao: string;
  texto: string;
  detalhe: string;
  proxVenc: string;
  ultPag: string;
  atualizadoEm: number;
  valor?: number; // soma dos títulos na Omie (só para quem vê o Relatório financeiro)
  pago?: number;
  aberto?: number;
  partes: { tipo: string; numero: string; existe: boolean | null; titulos: SitTitulo[] }[];
};
const SIT_CLASSE: Record<string, string> = {
  paga: "ofz-sit-ok",
  parcial: "ofz-sit-info",
  a_vencer: "ofz-sit-info",
  aguardando: "ofz-sit-pend",
  vencida: "ofz-sit-ruim",
  nao_encontrado: "ofz-sit-ruim",
  cancelado: "ofz-sit-ruim",
  erro: "ofz-sit-pend",
};
function SitChip({ s }: { s: Sit | undefined }) {
  if (!s) return <span className="ofz-sit ofz-sit-pend">Situação ainda não consultada</span>;
  return <span className={"ofz-sit " + (SIT_CLASSE[s.situacao] || "ofz-sit-pend")}>{s.texto}</span>;
}
const quandoTxt = (ms: number) => (ms ? new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");

type Filtro = "enviar" | "enviadas" | "bonif" | "todas";
/* Período da tela: por padrão só o mês atual. A data da OS é a da finalização (finDate) ou, sem ela, a do fechamento com o cliente. */
type ModoPeriodo = "mes" | "dia" | "intervalo" | "tudo";
const p2 = (n: number) => (n < 10 ? "0" : "") + n;
const isoDe = (dt: Date) => dt.getFullYear() + "-" + p2(dt.getMonth() + 1) + "-" + p2(dt.getDate());
const dataItem = (i: { finDate: string; fechEm: number | null }) => (i.finDate ? i.finDate.slice(0, 10) : i.fechEm ? isoDe(new Date(i.fechEm)) : "");
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const mesTxt = (m: string) => (m ? MESES[Number(m.slice(5, 7)) - 1] + " de " + m.slice(0, 4) : "");
type Aberta = { os: Detalhe; fat: Fat; extra: Extra; card: Record<string, unknown> };

type OpcoesEnvio = {
  salvar: (fat: unknown, hist: unknown) => Promise<void>;
  aviso: (texto: string) => void;
  aoEnviar: () => void;
};
type OmieEnvio = { abrir: (card: Record<string, unknown>, opts: OpcoesEnvio) => void };
function omieEnvio(): OmieEnvio | null {
  return typeof window === "undefined" ? null : ((window as unknown as { sgoOmieEnvio?: OmieEnvio }).sgoOmieEnvio ?? null);
}

type FinOs = { abrir: (id: string) => void; pode: () => Promise<boolean> };
function finOs(): FinOs | null {
  return typeof window === "undefined" ? null : ((window as unknown as { sgoFinOs?: FinOs }).sgoFinOs ?? null);
}

const TIPOS: Record<string, string> = {
  pedido: "Instalação",
  manut: "Manutenção",
  monit: "Monitoramento",
  prev: "Preventiva",
  ret: "Retrabalho",
  gar: "Garantia",
  visita: "Visita técnica",
};
const RES: Record<string, string> = { ok: "OK", nok: "NÃO", na: "N/A" };
const brl = (v: number | null | undefined) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const qtdTxt = (n: number) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const dIso = (s: string) => (s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "—");
const dMs = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString("pt-BR") : "");
const horas = (min: number) =>
  min ? (min >= 60 ? Math.floor(min / 60) + " h" + (min % 60 ? " " + (min % 60) + " min" : "") : min + " min") : "—";

function NumerosOmie({ omie }: { omie: Omie }) {
  return (
    <span className="ofz-nums">
      <span>
        <small>Pedido de venda (produtos)</small>
        <b>{omie.pedido || "—"}</b>
      </span>
      <span>
        <small>OS de serviço</small>
        <b>{omie.os || "—"}</b>
      </span>
    </span>
  );
}

export function OsFinalizadas() {
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("enviar");
  const hojeIso = isoDe(new Date());
  const [modo, setModo] = useState<ModoPeriodo>("mes");
  const [fSit, setFSit] = useState("");
  const [mes, setMes] = useState(hojeIso.slice(0, 7));
  const [dia, setDia] = useState(hojeIso);
  const [de, setDe] = useState(hojeIso.slice(0, 8) + "01");
  const [ate, setAte] = useState(hojeIso);
  const [ocupado, setOcupado] = useState("");
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [aberta, setAberta] = useState<Aberta | null>(null);
  const [verFin, setVerFin] = useState(false);
  const [sit, setSit] = useState<Record<string, Sit>>({});
  const [sitUltima, setSitUltima] = useState(0);
  const [sitRodando, setSitRodando] = useState(false);
  const [fotoBusy, setFotoBusy] = useState("");
  const [pdfBusy, setPdfBusy] = useState<"cli" | "int" | "">("");

  async function carregarSit() {
    const r = await apiDc("GET", "/api/os/omie-situacao");
    if (r.__status !== 200) return false;
    setSit((r.itens as Record<string, Sit>) || {});
    setSitUltima(Number(r.ultima) || 0);
    setSitRodando(!!r.rodando);
    return !!r.rodando;
  }
  async function atualizarSit() {
    setSitRodando(true);
    setAviso("");
    const r = await apiDc("POST", "/api/os/omie-situacao/atualizar", {});
    if (r.__status !== 200) {
      setSitRodando(false);
      setErro(String(r.erro || "Não foi possível atualizar a situação na Omie."));
      return;
    }
    for (let i = 0; i < 120; i++) {
      await new Promise((ok) => setTimeout(ok, 3000));
      const rodando = await carregarSit();
      if (!rodando) break;
    }
    setSitRodando(false);
    setAviso("Situação na Omie atualizada.");
  }

  async function carregar() {
    setErro("");
    const r = await apiDc("GET", "/api/os/finalizadas");
    if (r.__status !== 200) {
      setErro(String(r.erro || "Não foi possível abrir as OS finalizadas."));
      setItens([]);
      return;
    }
    setItens((r.itens as Item[]) || []);
  }
  useEffect(() => {
    void carregar().catch((e: Error) => setErro(e.message));
    void carregarSit().catch(() => undefined);
    ligarFinanceiroOs();
    ligarOmieEnvio();
    void finOs()
      ?.pode()
      .then(setVerFin)
      .catch(() => setVerFin(false));
  }, []);

  async function abrir(id: string, silencioso?: boolean) {
    setAbertaId(id);
    if (!silencioso) setAberta(null);
    setErro("");
    try {
      const r = await apiDc("GET", "/api/os/finalizadas?id=" + encodeURIComponent(id));
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível abrir a OS."));
      setAberta({ os: r.os as Detalhe, fat: r.fat as Fat, extra: r.extra as Extra, card: r.card as Record<string, unknown> });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível abrir a OS.");
      setAbertaId(null);
    }
  }
  async function incluirFoto(
    destino: "rel" | "check",
    files: File[],
    alvo?: { checkId: string; itemId: string },
  ) {
    if (!aberta) return;
    const id = aberta.os.id;
    setFotoBusy(destino === "rel" ? "rel" : "check:" + (alvo?.itemId || ""));
    setErro("");
    setAviso("");
    try {
      await gravarFotosOs(id, destino, files, alvo);
      setAviso(files.length === 1 ? "Foto incluída." : "Fotos incluídas.");
      await abrir(id, true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível incluir a foto.");
    } finally {
      setFotoBusy("");
    }
  }

  function fechar() {
    setAbertaId(null);
    setAberta(null);
    setPdfBusy("");
  }

  async function baixarPdf(tipo: "cli" | "int") {
    if (!aberta?.card) return;
    setPdfBusy(tipo);
    setErro("");
    try {
      const card = aberta.card as OsCard;
      if (tipo === "cli") await baixarViaCliente(card);
      else await baixarViaInterna(card);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gerar o PDF.");
    } finally {
      setPdfBusy("");
    }
  }
  useEffect(() => {
    if (!abertaId) return;
    const tecla = (e: KeyboardEvent) => {
      // com a janela de envio para a Omie aberta por cima, o Esc fecha só ela
      if (e.key === "Escape" && !document.querySelector(".om-f")) fechar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [abertaId]);

  function enviarOmie() {
    const a = aberta;
    const env = omieEnvio();
    if (!a || !env) {
      setErro("A janela de envio para a Omie não carregou. Atualize a página.");
      return;
    }
    const id = a.os.id;
    env.abrir(a.card, {
      salvar: async (fat, hist) => {
        const r = await apiDc("POST", "/api/os/finalizadas/faturamento", { id, faturamento: fat, hist });
        if (r.__status !== 200) throw new Error(String(r.erro || "falha ao gravar"));
      },
      aviso: (texto) => setAviso(texto),
      aoEnviar: () => {
        void carregar();
        void abrir(id);
      },
    });
  }

  async function voltar(it: { id: string; num: string }) {
    if (!window.confirm("Voltar a OS " + it.num + " para o passo 8 (fechamento com o cliente)?")) return;
    setOcupado(it.id);
    setAviso("");
    try {
      const r = await apiDc("POST", "/api/os/finalizadas/voltar", { id: it.id });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível voltar a OS."));
      setAviso("OS " + it.num + " voltou para o passo 8 do Quadro de OS.");
      fechar();
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível voltar a OS.");
    } finally {
      setOcupado("");
    }
  }

  const noPeriodo = useMemo(() => {
    const l = itens || [];
    if (modo === "tudo") return l;
    return l.filter((i) => {
      const dt = dataItem(i);
      if (!dt) return false;
      if (modo === "mes") return !mes || dt.slice(0, 7) === mes;
      if (modo === "dia") return !dia || dt === dia;
      return (!de || dt >= de) && (!ate || dt <= ate);
    });
  }, [itens, modo, mes, dia, de, ate]);
  const periodoTxt =
    modo === "tudo"
      ? "todo o período"
      : modo === "mes"
        ? mesTxt(mes) || "todos os meses"
        : modo === "dia"
          ? dia ? dIso(dia) : "qualquer dia"
          : (de ? dIso(de) : "o início") + " até " + (ate ? dIso(ate) : "hoje");
  function mudarMes(delta: number) {
    const base = mes || hojeIso.slice(0, 7);
    const dt = new Date(Number(base.slice(0, 4)), Number(base.slice(5, 7)) - 1 + delta, 1);
    setMes(dt.getFullYear() + "-" + p2(dt.getMonth() + 1));
  }
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return noPeriodo.filter((i) => {
      const env = i.omie.status === "enviado";
      if (fSit) {
        const s = sit[i.id];
        if (!env) return false;
        if (fSit === "sem" ? !!s : !s || !(fSit === "problema" ? s.situacao === "nao_encontrado" || s.situacao === "cancelado" || s.situacao === "erro" : s.situacao === fSit)) return false;
      }
      if (filtro === "enviar" && (env || i.bonif || i.omie.status === "desconsiderada")) return false;
      if (filtro === "enviadas" && !env) return false;
      if (filtro === "bonif" && !i.bonif) return false;
      return (
        !t ||
        (i.num + " " + i.cliente + " " + i.cidade + " " + i.servico + " " + (i.omie.pedido || "") + " " + (i.omie.os || ""))
          .toLowerCase()
          .includes(t)
      );
    });
  }, [noPeriodo, filtro, q, fSit, sit]);
  /* Valor = o da OS no SGO. Pago = o que já foi recebido nos títulos da Omie (só aparece para quem vê o Relatório financeiro). */
  const valoresOmie = Object.values(sit).some((s) => typeof s.pago === "number");
  const pagoOmie = (i: Item) => {
    const s = sit[i.id];
    return i.omie.status === "enviado" && s && typeof s.pago === "number" ? s.pago : null;
  };
  const kpi = useMemo(() => {
    const l = noPeriodo;
    const soma = (x: Item[]) => x.reduce((s, i) => s + (i.valor || 0), 0);
    const a = l.filter((i) => i.omie.status !== "enviado" && i.omie.status !== "desconsiderada" && !i.bonif);
    const e = l.filter((i) => i.omie.status === "enviado");
    const b = l.filter((i) => i.bonif);
    const enviadasPago = e.reduce((s, i) => s + (pagoOmie(i) || 0), 0);
    return { aEnviar: a.length, aEnviarValor: soma(a), enviadas: e.length, enviadasValor: soma(e), enviadasPago, bonif: b.length, bonifValor: soma(b), todas: l.length, todasValor: soma(l) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noPeriodo, sit]);
  function cartaoFiltro(v: Filtro, titulo: string, n: number, valor: number, escuro?: boolean, extra?: string) {
    return (
      <button
        type="button"
        className={"ofz-kpi" + (escuro ? " ofz-kpi-dark" : "") + (filtro === v ? " on" : "")}
        onClick={() => setFiltro(v)}
        aria-pressed={filtro === v}
      >
        <span>{titulo}</span>
        <b>{n}</b>
        <small>{brl(valor)}</small>
        {extra ? <small>{extra}</small> : null}
      </button>
    );
  }

  const d = aberta?.os;
  const x = aberta?.extra;
  const f = aberta?.fat;

  return (
    <div className="tela-os ck-pagina ofz">
      <header className="ck-topo">
        <div>
          <div className="ck-kicker">Assistência técnica</div>
          <h1>OS finalizadas</h1>
          <p>Ordens que já foram finalizadas com o cliente e estão aguardando para serem enviadas para a Omie.</p>
        </div>
      </header>

      {erro ? (
        <div className="os-erro" role="alert">
          {erro}
        </div>
      ) : null}
      {aviso ? (
        <div className="ofz-ok" role="status">
          {aviso}
        </div>
      ) : null}

      <div className="ofz-periodo" role="group" aria-label="Período">
        <span className="flabel">Período</span>
        <select className="field" value={modo} aria-label="Tipo de período" onChange={(e) => setModo(e.target.value as ModoPeriodo)}>
          <option value="mes">Mês</option>
          <option value="dia">Dia</option>
          <option value="intervalo">De / até</option>
          <option value="tudo">Todo o período</option>
        </select>
        {modo === "mes" ? (
          <>
            <button type="button" className="btn-ghost" aria-label="Mês anterior" onClick={() => mudarMes(-1)}>
              ‹
            </button>
            <input className="field" type="month" value={mes} aria-label="Mês" onChange={(e) => setMes(e.target.value)} />
            <button type="button" className="btn-ghost" aria-label="Próximo mês" onClick={() => mudarMes(1)}>
              ›
            </button>
          </>
        ) : null}
        {modo === "dia" ? <input className="field" type="date" value={dia} aria-label="Dia" onChange={(e) => setDia(e.target.value)} /> : null}
        {modo === "intervalo" ? (
          <>
            <label className="ofz-per-l">
              de <input className="field" type="date" value={de} max={ate || undefined} onChange={(e) => setDe(e.target.value)} />
            </label>
            <label className="ofz-per-l">
              até <input className="field" type="date" value={ate} min={de || undefined} onChange={(e) => setAte(e.target.value)} />
            </label>
          </>
        ) : null}
        {modo !== "mes" || mes !== hojeIso.slice(0, 7) ? (
          <button
            type="button"
            className="lnk-btn"
            onClick={() => {
              setModo("mes");
              setMes(hojeIso.slice(0, 7));
            }}
          >
            Voltar para o mês atual
          </button>
        ) : null}
        <span className="ofz-sp" />
        <span className="os-mute">
          Mostrando OS finalizadas em {periodoTxt}: {noPeriodo.length} de {(itens || []).length}
        </span>
      </div>

      <div className="ofz-kpis">
        {cartaoFiltro("enviar", "A enviar para a Omie", kpi.aEnviar, kpi.aEnviarValor, true)}
        {cartaoFiltro("enviadas", "Enviadas", kpi.enviadas, kpi.enviadasValor, false, valoresOmie ? "pago na Omie " + brl(kpi.enviadasPago) : "")}
        {cartaoFiltro("bonif", "Bonificadas (sem cobrança)", kpi.bonif, kpi.bonifValor)}
        {cartaoFiltro("todas", "Todas", kpi.todas, kpi.todasValor)}
      </div>

      <div className="ofz-barra">
        <input
          className="field"
          type="search"
          value={q}
          placeholder="Buscar por OS, cliente, cidade ou número na Omie…"
          aria-label="Buscar"
          onChange={(e) => setQ(e.target.value)}
        />
        <select className="field ofz-fsit" value={fSit} aria-label="Situação na Omie" onChange={(e) => {
            setFSit(e.target.value);
            if (e.target.value && (filtro === "enviar" || filtro === "bonif")) setFiltro("enviadas");
          }}>
          <option value="">Situação na Omie: todas</option>
          <option value="paga">Paga</option>
          <option value="parcial">Paga em parte</option>
          <option value="a_vencer">A vencer</option>
          <option value="aguardando">Aguardando faturar</option>
          <option value="vencida">Vencida</option>
          <option value="problema">Não encontrada / cancelada</option>
          <option value="sem">Ainda não consultada</option>
        </select>
        <button type="button" className="btn-ghost" onClick={() => void carregar()}>
          Atualizar
        </button>
        <span className="ofz-sp" />
        <span className="os-mute">{sitRodando ? "Consultando a Omie…" : sitUltima ? "Situação na Omie de " + quandoTxt(sitUltima) : "Situação na Omie ainda não consultada"}</span>
        <button type="button" className="btn-dark" disabled={sitRodando} onClick={() => void atualizarSit()}>
          {sitRodando ? "Atualizando…" : "Atualizar situação na Omie"}
        </button>
      </div>

      <section className="ck-card">
        {!itens ? <p className="os-mute">Carregando…</p> : null}
        {itens && !lista.length ? (
          <p className="os-mute">
            {fSit ? "Nenhuma OS com essa situação na Omie" : filtro === "enviar" ? "Nenhuma OS esperando envio para a Omie" : filtro === "enviadas" ? "Nenhuma OS enviada" : filtro === "bonif" ? "Nenhuma OS bonificada" : "Nenhuma OS finalizada"} em {periodoTxt}.
          </p>
        ) : null}
        {lista.length ? (
          <div className="ofz-tab-w">
            <table className="ofz-tab ofz-tab-click">
              <thead>
                <tr>
                  <th>OS</th>
                  <th>Cliente</th>
                  <th>Tipo</th>
                  <th>Finalizada</th>
                  <th>Fechada c/ cliente</th>
                  <th className="r">Valor (SGO)</th>
                  {valoresOmie ? <th className="r">Pago (Omie)</th> : null}
                  <th>Omie</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((i) => (
                  <tr key={i.id} onClick={() => void abrir(i.id)}>
                    <td>
                      <button type="button" className="ofz-num" onClick={(e) => { e.stopPropagation(); void abrir(i.id); }}>
                        {i.num}
                      </button>
                    </td>
                    <td>
                      {i.cliente}
                      <div className="os-mute">{[i.cidade, i.equipe].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td>
                      {TIPOS[i.tipo] || i.tipo}
                      {i.sub ? <div className="os-mute">{i.sub}</div> : null}
                    </td>
                    <td>{dIso(i.finDate)}</td>
                    <td>
                      {i.fechEm ? dMs(i.fechEm) : <span className="os-mute">antes do passo novo</span>}
                      {i.fechPor ? <div className="os-mute">{i.fechPor}</div> : null}
                      {i.fechMeio ? <div className="os-mute">{i.fechMeio + (i.fechContato ? " · com " + i.fechContato : "")}</div> : null}
                    </td>
                    <td className="r">{i.valor == null ? "—" : brl(i.valor)}</td>
                    {valoresOmie ? (
                      <td className="r">
                        {pagoOmie(i) == null ? (
                          <span className="os-mute">—</span>
                        ) : (
                          <>
                            {brl(pagoOmie(i))}
                            {sit[i.id]!.aberto ? <div className="os-mute">em aberto {brl(sit[i.id]!.aberto)}</div> : null}
                          </>
                        )}
                      </td>
                    ) : null}
                    <td>
                      {i.bonif ? (
                        <>
                          <span className="ofz-st ofz-bonif">Bonificada · sem cobrança</span>
                          <div className="os-mute">aprovada por {i.bonif.por.join(" e ")}</div>
                        </>
                      ) : i.omie.status === "desconsiderada" ? (
                        <>
                          <span className="ofz-st ofz-cob">Desconsiderada</span>
                          <div className="os-mute">antes do procedimento de envio</div>
                        </>
                      ) : i.omie.status === "enviado" ? (
                        <>
                          <NumerosOmie omie={i.omie} />
                          <div className="ofz-sit-l">
                            <SitChip s={sit[i.id]} />
                            {sit[i.id]?.detalhe ? <span className="os-mute">{sit[i.id]!.detalhe}</span> : null}
                          </div>
                          <div className="os-mute">
                            {i.empresa}
                            {i.omie.quando ? " · " + i.omie.quando : ""}
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="ofz-st ofz-pend">{i.omie.status === "plano" ? "Plano salvo · não enviada" : "A enviar"}</span>
                          {i.cobertura ? <div className="os-mute">Coberta · {i.cobertura}</div> : null}
                          <div className="os-mute">{i.empresa}</div>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {abertaId ? (
        <div className="hist-modal" role="presentation" onClick={fechar}>
          <div
            className="hist-janela ofz-janela"
            role="dialog"
            aria-modal="true"
            aria-label={d ? "OS " + d.num : "OS"}
            onClick={(e) => e.stopPropagation()}
          >
            <header className="hist-topo">
              <div>
                <h2>{d ? "OS " + d.num : "Abrindo OS"}</h2>
                <p>{d ? d.cliente : "Carregando…"}</p>
              </div>
              <button type="button" className="x-btn" onClick={fechar} aria-label="Fechar">
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </header>
            <div className="hist-corpo">
              {!d || !x || !f ? <p className="os-mute">Carregando…</p> : null}
              {d && x && f ? (
                <>
                  <p className="os-mute">{[d.cidade, TIPOS[d.tipo] || d.tipo, d.sub, d.servico].filter(Boolean).join(" · ")}</p>

                  {x.bonif ? (
                    <div className="ofz-omie ofz-omie-bonif">
                      <div className="ofz-omie-st">
                        <span className="flabel">Bonificada · sem cobrança</span>
                        <b>Não vai para a Omie</b>
                      </div>
                      <p className="ofz-bonif-txt">
                        Motivo: {x.bonif.motivo || "—"}
                        <br />
                        Aprovada por {x.bonif.por.join(" e ")}
                        {x.bonif.em ? " em " + dMs(x.bonif.em) : ""}
                      </p>
                      <div className="ofz-omie-acoes">
                        {verFin ? (
                          <button type="button" className="btn-ghost" onClick={() => finOs()?.abrir(d.id)}>
                            Análise financeira
                          </button>
                        ) : null}
                        <button type="button" className="lnk-btn" disabled={ocupado === d.id} onClick={() => void voltar({ id: d.id, num: d.num })}>
                          Voltar ao passo 8 (desfaz a bonificação)
                        </button>
                      </div>
                    </div>
                  ) : (
                  <div className={"ofz-omie" + (x.omie.status === "enviado" ? " ofz-omie-env" : "")}>
                    <div className="ofz-omie-st">
                      <span className="flabel">Omie · {x.empresa}</span>
                      <b>
                        {x.omie.status === "enviado"
                          ? "Enviada" + (x.omie.quando ? " em " + x.omie.quando : "") + (x.omie.por ? " por " + x.omie.por : "")
                          : x.omie.status === "plano"
                            ? "Plano salvo, ainda não enviada"
                            : x.omie.status === "desconsiderada"
                              ? "Desconsiderada (fora da fila de envio)"
                              : "Ainda não enviada"}
                      </b>
                      {x.omie.status === "desconsiderada" && x.omie.motivo ? (
                        <span className="os-mute">
                          {x.omie.motivo}
                          {x.omie.por ? " · " + x.omie.por : ""}
                          {x.omie.quando ? " em " + x.omie.quando : ""}
                        </span>
                      ) : null}
                    </div>
                    {x.omie.status === "enviado" ? <NumerosOmie omie={x.omie} /> : null}
                    {x.omie.status === "enviado" ? (
                      <div className="ofz-sit-box">
                        <div className="ofz-sit-l">
                          <span className="flabel">Situação na Omie</span>
                          <SitChip s={sit[d.id]} />
                          {sit[d.id]?.detalhe ? <span className="os-mute">{sit[d.id]!.detalhe}</span> : null}
                        </div>
                        {typeof sit[d.id]?.valor === "number" ? (
                          <div className="ofz-sit-val">
                            Valor na Omie <b>{brl(sit[d.id]!.valor)}</b>
                            {" · recebido "}
                            <b>{brl(sit[d.id]!.pago)}</b>
                            {sit[d.id]!.aberto ? (
                              <>
                                {" · em aberto "}
                                <b>{brl(sit[d.id]!.aberto)}</b>
                              </>
                            ) : null}
                          </div>
                        ) : null}
                        {(sit[d.id]?.partes || []).map((p) => (
                          <div key={p.tipo + p.numero} className="ofz-parte">
                            <b>
                              {p.tipo === "pedido" ? "Pedido de venda " : "OS de serviço "}
                              {p.numero || "—"}
                            </b>
                            {p.existe === false ? (
                              <span className="ofz-sit ofz-sit-ruim">Não encontrado na Omie</span>
                            ) : p.titulos.length ? (
                              <ul>
                                {p.titulos.map((t, k) => (
                                  <li key={k}>
                                    Parcela {t.parcela || k + 1}
                                    {typeof t.valor === "number" ? " · " + brl(t.valor) : ""} · venc. {dIso(t.vencimento)} · {t.status.toLowerCase()}
                                    {t.pagamento ? " em " + dIso(t.pagamento) : ""}
                                    {t.boleto ? " · boleto" : ""}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <span className="os-mute">Sem título a receber ainda (aguardando faturar).</span>
                            )}
                          </div>
                        ))}
                        {sit[d.id] ? <span className="os-mute">Consultado em {quandoTxt(sit[d.id]!.atualizadoEm)}. Os valores pagos ficam no Relatório financeiro.</span> : null}
                      </div>
                    ) : null}
                    <div className="ofz-omie-acoes">
                      {x.omie.status !== "enviado" ? (
                        <button type="button" className="btn-adv" onClick={enviarOmie}>
                          Enviar para a Omie
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => {
                            if (window.confirm("Esta OS já foi enviada para a Omie. Enviar de novo?")) enviarOmie();
                          }}
                        >
                          Enviar de novo
                        </button>
                      )}
                      {verFin ? (
                        <button type="button" className="btn-ghost" onClick={() => finOs()?.abrir(d.id)}>
                          Análise financeira
                        </button>
                      ) : null}
                      {x.omie.status !== "enviado" ? (
                        <button
                          type="button"
                          className="lnk-btn"
                          disabled={ocupado === d.id}
                          onClick={() => void voltar({ id: d.id, num: d.num })}
                        >
                          Voltar ao passo 8
                        </button>
                      ) : null}
                    </div>
                  </div>
                  )}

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

                  <div className="hist-fatos">
                    <span>Técnico: {x.equipe || d.tecnico || "—"}</span>
                    {x.auxiliar ? <span>Auxiliar: {x.auxiliar}</span> : null}
                    <span>Tempo no cliente: {horas(x.minutos)}</span>
                    <span>Finalizada: {dIso(x.finDate)}</span>
                    <span>
                      Fechada c/ cliente: {x.fechEm ? dMs(x.fechEm) + (x.fechPor ? " · " + x.fechPor : "") : "antes do passo novo"}
                    </span>
                    {x.fechMeio ? <span>Contato: {x.fechMeio + (x.fechContato ? " com " + x.fechContato : "")}</span> : null}
                    {x.orcamento ? <span>Orçamento: {x.orcamento}</span> : null}
                  </div>

                  <div>
                    <h3>Produtos</h3>
                    {f.produtos.length ? (
                      <div className="ofz-tab-w">
                        <table className="ofz-tab">
                          <thead>
                            <tr>
                              <th>Produto</th>
                              <th className="r">Qtd</th>
                              <th className="r">Unitário</th>
                              <th className="r">Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {f.produtos.map((p, i) => (
                              <tr key={p.descricao + i}>
                                <td>
                                  {p.descricao}
                                  <div className="os-mute">{[p.codigo ? "cód. " + p.codigo : "", p.origem].filter(Boolean).join(" · ")}</div>
                                </td>
                                <td className="r">{qtdTxt(p.qtd)}</td>
                                <td className="r">{brl(p.unit)}</td>
                                <td className="r">{brl(p.total)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="os-mute">Sem produtos para faturar.</p>
                    )}
                  </div>

                  <div>
                    <h3>Serviços · mão de obra</h3>
                    {f.servicos.length ? (
                      <div className="ofz-tab-w">
                        <table className="ofz-tab">
                          <thead>
                            <tr>
                              <th>Serviço</th>
                              <th className="r">Qtd</th>
                              <th className="r">Unitário</th>
                              <th className="r">Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {f.servicos.map((s, i) => (
                              <tr key={s.descricao + i}>
                                <td>{s.descricao}</td>
                                <td className="r">
                                  {qtdTxt(s.qtd)}
                                  {s.unidade ? " " + s.unidade.toLowerCase() : ""}
                                </td>
                                <td className="r">{brl(s.unit)}</td>
                                <td className="r">{brl(s.total)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="os-mute">Sem mão de obra cobrada{f.cobertura ? " (coberta: " + f.cobertura + ")" : ""}.</p>
                    )}
                    <p className="os-mute">Mão de obra: {f.fonteMO}.</p>
                  </div>

                  <div className="ofz-totais">
                    <span>
                      Produtos {brl(f.valorProdutos)}
                      {f.desconto ? " (desconto " + brl(f.desconto) + ")" : ""}
                    </span>
                    <span>Serviços {brl(f.valorServicos)}</span>
                    <b>Total {brl(f.total)}</b>
                  </div>
                  <p className="os-mute">Valores previstos para a Omie. O valor final é conferido na hora do envio.</p>

                  {x.resumoFech ? (
                    <div>
                      <h3>Fechamento da OS</h3>
                      <p className="z3m">{x.resumoFech}</p>
                    </div>
                  ) : null}
                  {d.subproblema?.nome ? (
                    <p className="os-mute">
                      Problema: {d.subproblema.problema ? d.subproblema.problema + " · " : ""}
                      {d.subproblema.nome}
                    </p>
                  ) : null}
                  {d.obs ? (
                    <div>
                      <h3>Observação</h3>
                      <p className="z3m">{d.obs}</p>
                    </div>
                  ) : null}
                  <div>
                    <h3>Resolução</h3>
                    <p className="z3m">{d.rel.texto || "Sem texto de resolução."}</p>
                    {d.rel.por ? (
                      <p className="os-mute">
                        {d.rel.por}
                        {d.rel.quando ? " · " + d.rel.quando : ""}
                      </p>
                    ) : null}
                    {d.rel.fotos.length ? (
                      <div className="hist-fotos">
                        {d.rel.fotos.map((url) => (
                          <a key={url} href={url} target="_blank" rel="noreferrer">
                            <img src={url} alt="Foto da OS" />
                          </a>
                        ))}
                      </div>
                    ) : null}
                    <IncluirFoto busy={fotoBusy === "rel"} onFiles={(files) => void incluirFoto("rel", files)} />
                    {d.rel.assinatura ? (
                      <div className="hist-assin">
                        <img src={d.rel.assinatura} alt="Assinatura do cliente" />
                        <span>{d.rel.assinNome || "Assinatura do cliente"}</span>
                      </div>
                    ) : null}
                  </div>
                  {d.itens.length ? (
                    <div>
                      <h3>Materiais aplicados</h3>
                      <ul className="hist-ul">
                        {d.itens.map((it, i) => (
                          <li key={it.nome + i}>
                            {it.st === "aplicado" && it.usado != null
                              ? it.usado + "× " + it.nome + (it.dev ? " · devolvido " + it.dev : "")
                              : it.qtd + " " + it.nome}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {d.checks.length ? (
                    <div>
                      <h3>Checklists</h3>
                      {d.checks.map((ch, i) => (
                        <div key={ch.nome + i} className="os-bloco">
                          <div className="os-head">
                            <strong>{ch.nome}</strong>
                            <span className={ch.status === "feito" ? "chip chip-ok" : "chip chip-warn"}>
                              {ch.status === "feito" ? "Preenchido" : "Pendente"}
                            </span>
                          </div>
                          {ch.obs ? <p className="z3m">{ch.obs}</p> : null}
                          {ch.itens.map((it, j) => (
                            <div key={(it.id || it.rotulo) + j}>
                              <p className="os-mute">
                                {it.resultado ? (RES[it.resultado] || it.resultado.toUpperCase()) + " · " : ""}
                                {it.rotulo}
                                {it.valor ? ": " + it.valor : ""}
                                {it.obs ? " — " + it.obs : ""}
                              </p>
                              {it.fotos && it.fotos.length ? (
                                <div className="os-ck-fotos">
                                  {it.fotos.map((f) => (
                                    <a key={f} href={f} target="_blank" rel="noreferrer">
                                      <img src={f} alt={"Foto: " + it.rotulo} />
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
                  {d.hist.length ? (
                    <div>
                      <h3>Histórico</h3>
                      <ul className="hist-ul">
                        {d.hist.map((h, i) => (
                          <li key={h.quando + i}>
                            <span className="os-mute">{[h.quando, h.quem].filter(Boolean).join(" · ")}</span>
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
