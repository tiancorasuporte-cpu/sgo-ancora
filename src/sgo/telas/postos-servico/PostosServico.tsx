/**
 * SGO Âncora — Postos de Serviço (terceirização).
 *
 * Três telas do mesmo módulo (servidor: src/sgo/server/postos-servico.ts):
 * - Escalas: visão de hoje/amanhã em todos os postos e a escala do mês de um posto, dia a dia.
 *   Gerar → conferir → lançar. Depois de lançada, cada troca muda só o "realizado".
 * - Postos e funções: funções (parâmetros da escala), postos por cliente e as vagas com a equipe.
 * - Fechamento do mês: escala lançada × realizada, quem cobriu, quem faltou e quanto pagar.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { apiDc } from "@/sgo/lib/dc";

export type AbaPostos = "escalas" | "postos" | "fechamento" | "financeiro";

type Funcao = {
  id: number;
  nome: string;
  tipo: string;
  escala: string;
  dias: string;
  folgaDia: number | null;
  horaIni: string;
  horaFim: string;
  valorDia: number;
  valorHora: number;
  cobraDia: number;
  cobraHora: number;
  cor: string;
  obs: string;
  ativo: boolean;
};
type Vaga = { id: number; funcaoId: number; rotulo: string; equipe: number[]; inicio: string; ordem: number; partic?: Partic | null };
/** Particularidades da função no posto, dia a dia (índice = dia da semana, 0 = domingo). null = segue o posto. */
type Partic = { ref: ("posto" | "nos")[]; alm: number[]; he?: number[] };
/** Minutos → "h:mm" (12 → "0:12"). */
function hm(min: number) {
  return Math.floor(min / 60) + ":" + String(min % 60).padStart(2, "0");
}
/** "0:12", "1:30", "12" (minutos) ou "1h" → minutos (até 12 h). */
function lerHm(t: string): number {
  const s = String(t || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return 0;
  let min = 0;
  const a = /^(\d{1,2})[:h](\d{0,2})m?i?n?$/.exec(s);
  if (a) min = Number(a[1]) * 60 + (Number(a[2]) || 0);
  else min = Number(s.replace(/min?$/, "").replace(",", ".")) || 0;
  return Math.min(720, Math.max(0, Math.round(min)));
}
const DIAS_PARTIC: [number, string][] = [[1, "Seg"], [2, "Ter"], [3, "Qua"], [4, "Qui"], [5, "Sex"], [6, "Sáb"], [0, "Dom"]];
function particDoPosto(p: { refeicao: "posto" | "nos"; almocoPagoMin: number }): Partic {
  return { ref: Array(7).fill(p.refeicao), alm: Array(7).fill(p.almocoPagoMin || 0) };
}
/** Resumo curto: "Refeição paga: Seg, Qua, Sex · Almoço pago: 30 min Seg, Qua". */
function particResumo(pa: Partic): string {
  const dias = (ok: (d: number) => boolean) => DIAS_PARTIC.filter(([d]) => ok(d)).map(([, n]) => n);
  const ref = dias((d) => pa.ref[d] === "nos");
  const partes = [ref.length === 7 ? "Refeição paga todos os dias" : ref.length ? "Refeição paga: " + ref.join(", ") : "Refeição: o posto fornece"];
  for (const min of [60, 30]) {
    const a = dias((d) => pa.alm[d] === min);
    if (a.length) partes.push("Almoço pago " + (min === 60 ? "1 h" : "30 min") + ": " + (a.length === 7 ? "todos os dias" : a.join(", ")));
  }
  if (!pa.alm.some(Boolean)) partes.push("sem almoço pago");
  if (pa.he && pa.he.some(Boolean)) {
    // agrupa os dias pelo valor: "Hora extra 0:12: Seg, Ter… · 1:30: Dom"
    const he = pa.he;
    const vals = [...new Set(DIAS_PARTIC.map(([d]) => he[d] || 0).filter(Boolean))];
    partes.push("Hora extra " + vals.map((m) => hm(m) + (he.every((x) => x === m) ? " todos os dias" : ": " + dias((d) => he[d] === m).join(", "))).join(" · "));
  }
  return partes.join(" · ");
}
type VeiculoPosto = { id: number; veiculoId: number; inicio: string; fim: string; pct: number; obs: string };
type VeiculoFrota = { id: number; nome: string; placa: string; modelo: string; ativo: boolean };
type Posto = { id: number; codigo: string; cliente: string; parceiroId: number | null; nome: string; endereco: string; cidade: string; contato: string; obs: string; refeicao: "posto" | "nos"; almocoPagoMin: number; ativo: boolean; vagas: Vaga[]; veiculos: VeiculoPosto[]; omie?: { app: string; projetoId: number; projetoNome: string; por: string } | null; contrato?: ContratoOmie | null };
type ContratoOmie = { id: number; empresa: string; numero: string; cliente: string; doc: string; situacao: string; valor: number | null; por?: string; sumiu?: boolean };
type Colab = { id: number; nome: string; funcao: string; telefone: string; ativo: boolean; funcaoPrincipal: number | null; funcoesSec: number[] };
type Opcao = { id: string; nome: string; dica?: string; paga?: boolean };
type Celula = { vagaId: number; dia: string; prev: number | null; real: number | null; motivo: string; obs: string; valor: number | null; cobIni: string; cobFim: string; cobrar: boolean; valorCobrado: number | null; por: string; em: string };
type CustoExtra = { id: number; postoId: number; dia: string; categoria: string; descricao: string; custo: number; cobrar: boolean; cobrado: number; por: string };
type Base = {
  hoje: string;
  funcoes: Funcao[];
  postos: Posto[];
  frota: VeiculoFrota[];
  omieEmpresas?: { id: string; nome: string }[];
  colaboradores: Colab[];
  escalas: Opcao[];
  diasCobertos: Opcao[];
  motivos: Opcao[];
  categoriasCusto: Opcao[];
  pode: { escala: { ver: boolean; usar: boolean }; postos: { ver: boolean; usar: boolean }; fech: { ver: boolean }; fin?: { ver: boolean }; excluirPosto?: boolean };
};
type Parceiro = { id: number; razao: string; fantasia: string | null; documento: string | null; cidade: string | null; uf: string | null; endereco: string | null; bairro: string | null };

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const SEMANA_LONGA = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const TIPOS = [
  { id: "vigilante", nome: "Vigilante" },
  { id: "porteiro", nome: "Porteiro" },
  { id: "recepcionista", nome: "Recepcionista" },
  { id: "operador", nome: "Operador de monitoramento" },
  { id: "outro", nome: "Outro" },
];
/* Cores das pessoas na escala (texto escuro em todas, contraste AA). */
const CORES = ["#FFE27A", "#BFE3C6", "#BCD4F2", "#F6C9B5", "#D9C8F0", "#C9E8E8", "#F2D0E4", "#E3E1B0", "#CFE0B4", "#F0D9A8"];

const p2 = (n: number) => (n < 10 ? "0" : "") + n;
const brl = (v: number | null | undefined) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dm = (s: string) => (s ? s.slice(8, 10) + "/" + s.slice(5, 7) : "");
const dataBr = (s: string) => (s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "");
/** "P0001 · CCO Fugini": código fixo do posto + nome. */
const nomePosto = (p: { codigo?: string; nome: string }) => (p.codigo ? p.codigo + " · " : "") + p.nome;
const semanaDe = (iso: string) => new Date(Date.parse(iso + "T12:00:00Z")).getUTCDay();
const mesTexto = (mes: string) => {
  const [a, m] = mes.split("-").map(Number);
  return MESES[(m || 1) - 1] + " " + a;
};
function somarMes(mes: string, passo: number) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a!, m! - 1 + passo, 1));
  return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1);
}
function curto(nome: string) {
  const p = nome.trim().split(/\s+/);
  if (p.length < 2) return p[0] || "";
  const ult = p[p.length - 1]!;
  return p[0] + " " + ult[0] + ".";
}
function horario(f: Funcao | undefined) {
  return f && f.horaIni && f.horaFim ? f.horaIni + "–" + f.horaFim : "";
}
/** Horas entre "HH:MM" e "HH:MM" (passa da meia-noite quando o fim é menor). */
function horasEntre(ini: string, fim: string) {
  if (!/^\d\d:\d\d$/.test(ini) || !/^\d\d:\d\d$/.test(fim)) return 0;
  const m = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  let d = m(fim) - m(ini);
  if (d <= 0) d += 24 * 60;
  return Math.round((d / 60) * 100) / 100;
}
function cobraHora(f: Funcao | undefined) {
  if (!f) return 0;
  if (f.cobraHora) return f.cobraHora;
  const h = horasEntre(f.horaIni, f.horaFim);
  return h ? f.cobraDia / h : 0;
}
function numBr(t: string) {
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}
function valorHora(f: Funcao | undefined) {
  if (!f) return 0;
  if (f.valorHora) return f.valorHora;
  const h = horasEntre(f.horaIni, f.horaFim);
  return h ? f.valorDia / h : 0;
}
function hh(h: string) {
  return h.endsWith(":00") ? h.slice(0, 2) + "h" : h.replace(":", "h");
}
function fmtHoras(n: number) {
  const h = Math.floor(n), m = Math.round((n - h) * 60);
  return m ? h + "h" + String(m).padStart(2, "0") : h + "h";
}
function norm(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function Fechar(props: { onClick: () => void }) {
  return (
    <button type="button" className="x-btn" onClick={props.onClick} aria-label="Fechar">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}
function Janela(props: { titulo: string; sub?: string; onFechar: () => void; children: React.ReactNode; pe: React.ReactNode; largo?: boolean }) {
  const fundo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Com uma janela aberta por cima de outra, o Esc fecha só a de cima.
      const todas = document.querySelectorAll(".hist-modal");
      if (todas[todas.length - 1] !== fundo.current) return;
      props.onFechar();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [props]);
  return (
    <div ref={fundo} className="hist-modal" role="presentation" onClick={props.onFechar}>
      <div className={"hist-janela ps-janela" + (props.largo ? " ps-janela-larga" : "")} role="dialog" aria-modal="true" aria-labelledby="ps-tt" onClick={(e) => e.stopPropagation()}>
        <header className="hist-topo">
          <div>
            <h2 id="ps-tt">{props.titulo}</h2>
            {props.sub ? <p>{props.sub}</p> : null}
          </div>
          <Fechar onClick={props.onFechar} />
        </header>
        <div className="hist-corpo">{props.children}</div>
        <footer className="ps-pe">{props.pe}</footer>
      </div>
    </div>
  );
}

/** Quem pode cobrir a troca, em cards: tem a função do posto (principal ou secundária) e não está em escala em outro posto no dia. */
type Ocupado = { colab: number; vagaId: number; dia: string; posto: string; funcao: string; horario: string; ini: string; fim: string };
/** Minutos desde 00:00 do dia-base até "hh:mm" do dia d. */
function minDe(base: string, d: string, hm: string) {
  const dd = (Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(+base.slice(0, 4), +base.slice(5, 7) - 1, +base.slice(8, 10))) / 864e5;
  const [h, m] = (hm || "0:0").split(":").map(Number);
  return dd * 1440 + (h || 0) * 60 + (m || 0);
}
/** Turno em minutos [início, fim) a partir do dia-base; fim antes do início = vira o dia. */
function turno(base: string, d: string, ini: string, fim: string): [number, number] | null {
  if (!ini || !fim) return null;
  const a = minDe(base, d, ini);
  let b = minDe(base, d, fim);
  if (b <= a) b += 1440;
  return [a, b];
}
/** Se colocar o colaborador neste turno faz ele trabalhar 24 h ou mais seguidas (com até 1 h de intervalo entre os turnos). */
function emenda24(colab: number, itens: Ocupado[], dia: string, ini: string, fim: string, vagaId: number) {
  const alvo = turno(dia, dia, ini, fim);
  if (!alvo) return null;
  const outros = itens
    .filter((o) => o.colab === colab && !(o.vagaId === vagaId && o.dia === dia))
    .map((o) => ({ o, t: turno(dia, o.dia, o.ini, o.fim) }))
    .filter((x): x is { o: Ocupado; t: [number, number] } => !!x.t)
    .sort((a, b) => a.t[0] - b.t[0]);
  let [a, b] = alvo;
  const juntos: Ocupado[] = [];
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const x of outros) {
      if (juntos.includes(x.o)) continue;
      if (x.t[0] <= b + 60 && x.t[1] >= a - 60) { a = Math.min(a, x.t[0]); b = Math.max(b, x.t[1]); juntos.push(x.o); mudou = true; }
    }
  }
  const horas = (b - a) / 60;
  if (!juntos.length || horas < 24) return null;
  const txt = juntos.map((o) => o.posto + " · " + o.funcao + " " + o.ini + "–" + o.fim + " (" + dm(o.dia) + ")").join(" + ");
  return "Cumpre os requisitos, mas vai emendar " + String(Math.round(horas * 10) / 10).replace(".", ",") + " h seguidas: " + txt + " + este turno.";
}
function EscolheCobertura(props: {
  colabs: Colab[];
  valor: number | null;
  onEscolher: (id: number | null) => void;
  funcao: Funcao | undefined;
  dia: string;
  vagaId: number;
  permitirVazio?: string;
  rotulo: string;
  /** horário do turno a cobrir (na cobertura por horas, das… às…); sem isso, o da função */
  ini?: string;
  fim?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [ocup, setOcup] = useState<Ocupado[] | null>(null);
  const [erro, setErro] = useState("");
  const [todos, setTodos] = useState(false);
  const [q, setQ] = useState("");
  const atual = props.colabs.find((c) => c.id === props.valor);
  const fid = props.funcao?.id;
  function abrir() {
    setAberto(true);
    setTodos(false);
    setQ("");
    setErro("");
    apiDc("GET", "/api/postos-servico/ocupados?dia=" + props.dia)
      .then((r) => { if (r.__status !== 200) throw new Error(String(r.erro || "Não consegui ver a escala dos outros postos.")); setOcup((r.itens as Ocupado[]) || []); })
      .catch((e: unknown) => { setErro(e instanceof Error ? e.message : "Não consegui ver a escala dos outros postos."); setOcup([]); });
  }
  const grupos = useMemo(() => {
    const emOutro = new Map<number, Ocupado>();
    for (const o of ocup || []) if (o.dia === props.dia && o.vagaId !== props.vagaId && !emOutro.has(o.colab)) emOutro.set(o.colab, o);
    const t = norm(q.trim());
    const ativos = props.colabs.filter((c) => c.ativo && (!t || norm(c.nome).includes(t)));
    const temFuncao = (c: Colab) => !!fid && (c.funcaoPrincipal === fid || c.funcoesSec.includes(fid));
    const ordem = (a: Colab, b: Colab) => (a.funcaoPrincipal === fid ? 0 : 1) - (b.funcaoPrincipal === fid ? 0 : 1) || a.nome.localeCompare(b.nome, "pt-BR");
    const livres = ativos.filter((c) => temFuncao(c) && !emOutro.has(c.id)).sort(ordem);
    const outros = ativos.filter((c) => !livres.includes(c)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
      .map((c) => ({ c, motivo: emOutro.has(c.id) ? "Em escala: " + [emOutro.get(c.id)!.posto, emOutro.get(c.id)!.funcao, emOutro.get(c.id)!.horario].filter(Boolean).join(" · ") : "Não tem a função " + (props.funcao?.nome || "do posto") }));
    return { livres, outros };
  }, [ocup, props.colabs, props.vagaId, fid, q, props.funcao]);
  const tIni = props.ini || props.funcao?.horaIni || "", tFim = props.fim || props.funcao?.horaFim || "";
  const aviso = (id: number) => (ocup ? emenda24(id, ocup, props.dia, tIni, tFim, props.vagaId) : null);
  const avisoEscolhido = props.valor != null ? aviso(props.valor) : null;
  function escolher(id: number | null) {
    props.onEscolher(id);
    setAberto(false);
  }
  const card = (c: Colab, motivo?: string) => (
    <button key={c.id} type="button" className={"ps-cob-card" + (c.id === props.valor ? " on" : "") + (motivo ? " ps-cob-fora" : "")} onClick={() => escolher(c.id)} aria-pressed={c.id === props.valor}>
      <b>{c.nome}</b>
      {motivo ? <span className="ps-cob-motivo">{motivo}</span> : <span className="ps-sug-tag">{c.funcaoPrincipal === fid ? "função principal" : "função secundária"}</span>}
      {c.telefone ? <span className="os-mute">{c.telefone}</span> : null}
      {aviso(c.id) ? <span className="ps-cob-24" role="note">⚠ {aviso(c.id)}</span> : null}
    </button>
  );
  return (
    <>
      <button type="button" className="field ps-cob-campo" onClick={abrir}>
        <span>{atual ? atual.nome : props.valor == null ? props.permitirVazio || "Escolher colaborador" : "#" + props.valor}</span>
        <span className="ps-cob-trocar">Escolher ›</span>
      </button>
      {avisoEscolhido ? <span className="ps-cob-24" role="alert">⚠ {avisoEscolhido}</span> : null}
      {aberto ? (
        <Janela
          titulo={props.rotulo}
          sub={(props.funcao ? props.funcao.nome + (horario(props.funcao) ? " · " + horario(props.funcao) : "") + " · " : "") + dm(props.dia)}
          largo
          onFechar={() => setAberto(false)}
          pe={<button type="button" className="btn-ghost" onClick={() => setAberto(false)}>Fechar</button>}
        >
          <p className="os-mute" style={{ margin: 0 }}>
            Aparece quem tem <b>{props.funcao?.nome || "esta função"}</b> como função principal ou secundária e <b>não está em escala em nenhum outro posto</b> neste dia.
          </p>
          <input className="field" placeholder="Filtrar pelo nome (opcional)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filtrar pelo nome" />
          {erro ? <p className="ps-desc">{erro}</p> : null}
          {ocup == null ? (
            <p className="os-mute">Conferindo a escala de todos os postos…</p>
          ) : (
            <>
              <div className="ps-cob-grade">
                {props.permitirVazio ? (
                  <button type="button" className={"ps-cob-card ps-cob-vazio" + (props.valor == null ? " on" : "")} onClick={() => escolher(null)}>
                    <b>{props.permitirVazio}</b>
                    <span className="os-mute">deixa o dia descoberto</span>
                  </button>
                ) : null}
                {grupos.livres.map((c) => card(c))}
              </div>
              {!grupos.livres.length ? (
                <p className="ps-desc" style={{ margin: 0 }}>
                  Ninguém disponível com essa função neste dia. Confira as funções em Colaboradores ou veja abaixo quem está fora da regra.
                </p>
              ) : null}
              {grupos.outros.length ? (
                <button type="button" className="lnk-btn" style={{ alignSelf: "flex-start" }} onClick={() => setTodos((v) => !v)} aria-expanded={todos}>
                  {todos ? "Esconder" : "Mostrar"} quem está fora da regra ({grupos.outros.length})
                </button>
              ) : null}
              {todos ? <div className="ps-cob-grade">{grupos.outros.map((o) => card(o.c, o.motivo))}</div> : null}
            </>
          )}
        </Janela>
      ) : null}
    </>
  );
}

/** Escolha de colaborador (Cadastros › Colaboradores: funcionários e freelancers do Omie). */
function EscolheColab(props: {
  id: string;
  colabs: Colab[];
  valor: number | null;
  onEscolher: (id: number | null) => void;
  permitirVazio?: string;
  excluir?: number[];
  /** Função da vaga: quem tem ela como principal aparece primeiro, depois quem tem como secundária. */
  funcaoId?: number;
}) {
  const [q, setQ] = useState("");
  const [aberto, setAberto] = useState(false);
  const atual = props.colabs.find((c) => c.id === props.valor);
  const lista = useMemo(() => {
    const t = norm(q.trim());
    const peso = (c: Colab) => (!props.funcaoId ? 0 : c.funcaoPrincipal === props.funcaoId ? 0 : c.funcoesSec.includes(props.funcaoId) ? 1 : 2);
    return props.colabs
      .filter((c) => c.ativo && !(props.excluir || []).includes(c.id) && (!t || norm(c.nome).includes(t)))
      .sort((a, b) => peso(a) - peso(b) || a.nome.localeCompare(b.nome, "pt-BR"))
      .slice(0, 30);
  }, [q, props.colabs, props.excluir, props.funcaoId]);
  return (
    <div className="ps-escolhe">
      <input
        id={props.id}
        className="field"
        autoComplete="off"
        placeholder={atual ? atual.nome : "Buscar colaborador pelo nome"}
        value={q}
        onFocus={() => setAberto(true)}
        onBlur={() => setTimeout(() => setAberto(false), 180)}
        onChange={(e) => {
          setQ(e.target.value);
          setAberto(true);
        }}
      />
      {aberto ? (
        <ul className="ps-sug" role="listbox" aria-label="Colaboradores">
          {props.permitirVazio ? (
            <li>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { props.onEscolher(null); setQ(""); setAberto(false); }}>
                <b>{props.permitirVazio}</b>
              </button>
            </li>
          ) : null}
          {lista.map((c) => (
            <li key={c.id}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { props.onEscolher(c.id); setQ(""); setAberto(false); }}>
                <b>
                  {c.nome}
                  {props.funcaoId && c.funcaoPrincipal === props.funcaoId ? <span className="ps-sug-tag">função principal</span> : props.funcaoId && c.funcoesSec.includes(props.funcaoId) ? <span className="ps-sug-tag">função secundária</span> : null}
                </b>
                <span className="os-mute">{[c.funcao, c.telefone].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          ))}
          {!lista.length ? (
            <li className="os-mute ps-sug-vazio">
              Ninguém em atividade com esse nome. Só aparece quem está marcado <b>em atividade</b> em{" "}
              <a href="/cadastros/colaboradores">Cadastros › Colaboradores</a> (colaborador novo: cadastre no Omie com a tag Funcionário ou Freelancer e sincronize lá).
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

export function PostosServico({ aba }: { aba: AbaPostos }) {
  const [base, setBase] = useState<Base | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");

  async function carregar() {
    const r = await apiDc("GET", "/api/postos-servico");
    if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível abrir Postos de Serviço."));
    setBase(r as unknown as Base);
  }
  useEffect(() => {
    void carregar().catch((e: Error) => setErro(e.message));
  }, []);

  const titulos: Record<AbaPostos, [string, string]> = {
    escalas: ["Escalas", "Quem trabalha em cada posto, dia a dia. Gere a escala do mês, confira e lance; depois disso cada troca fica registrada."],
    postos: ["Postos e funções", "Cadastre as funções com os parâmetros de escala, os postos de cada cliente e a equipe de cada função no posto."],
    fechamento: ["Fechamento do mês", "Compara a escala lançada no começo do mês com a que fechou: trocas, coberturas, faltas e o que pagar."],
    financeiro: ["Análise financeira", "Quanto cada posto custa no mês: coberturas, custos extras e veículos do Frotas, e o que cobrar do cliente."],
  };

  return (
    <div className="tela-os ck-pagina ps-pagina">
      <header className="ck-topo">
        <div>
          <div className="ck-kicker">Postos de serviço</div>
          <h1>{titulos[aba][0]}</h1>
          <p>{titulos[aba][1]}</p>
        </div>
      </header>
      {erro ? (
        <div className="os-erro" role="alert">
          {erro}{" "}
          <button type="button" className="ps-link" onClick={() => setErro("")}>
            Fechar
          </button>
        </div>
      ) : null}
      {aviso ? <div className="ps-ok" role="status">{aviso}</div> : null}
      {!base ? (
        !erro ? <p className="os-mute">Carregando…</p> : null
      ) : aba === "escalas" ? (
        <Escalas base={base} setErro={setErro} setAviso={setAviso} />
      ) : aba === "postos" ? (
        <Cadastro base={base} recarregar={carregar} setErro={setErro} setAviso={setAviso} />
      ) : (
        aba === "financeiro" ? <Financeiro base={base} setErro={setErro} /> : <Fechamento base={base} setErro={setErro} />
      )}
    </div>
  );
}

/* =====================================================================================
   ESCALAS
   ===================================================================================== */

type PropsAba = { base: Base; setErro: (s: string) => void; setAviso: (s: string) => void };

function Escalas({ base, setErro, setAviso }: PropsAba) {
  const postos = base.postos.filter((p) => p.ativo && p.vagas.length);
  const funcoes = useMemo(() => new Map(base.funcoes.map((f) => [f.id, f])), [base.funcoes]);
  const colabs = useMemo(() => new Map(base.colaboradores.map((c) => [c.id, c])), [base.colaboradores]);
  const nome = (id: number | null) => (id == null ? "" : colabs.get(id)?.nome || "Colaborador #" + id);
  const [postoId, setPostoId] = useState<number>(() => {
    const q = Number(new URLSearchParams(window.location.search).get("posto"));
    return q || postos[0]?.id || 0;
  });
  const [mes, setMes] = useState(base.hoje.slice(0, 7));
  const [dados, setDados] = useState<{ dias: string[]; lancada: { em: string; por: string } | null; escala: Celula[]; custos: CustoExtra[] } | null>(null);
  const [panAberto, setPanAberto] = useState<number | null>(null);
  const [panorama, setPanorama] = useState<{ dia: string; amanha: string; itens: { vagaId: number; dia: string; prev: number | null; real: number | null; motivo: string; cobIni?: string; cobFim?: string }[] } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [editar, setEditar] = useState<{ vaga: Vaga; dia: string; cel: Celula | null } | null>(null);
  const postoBase = postos.find((p) => p.id === postoId) || null;
  // Colunas da escala da esquerda para a direita pelo horário de entrada (quem entra mais cedo primeiro);
  // função sem horário vai para o fim. Empate mantém a ordem do cadastro.
  const posto = useMemo(() => {
    if (!postoBase) return null;
    const ent = (v: Vaga) => {
      const h = funcoes.get(v.funcaoId)?.horaIni || "";
      return /^\d\d:\d\d$/.test(h) ? h : "99:99";
    };
    return { ...postoBase, vagas: [...postoBase.vagas].sort((a, b) => ent(a).localeCompare(ent(b))) };
  }, [postoBase, funcoes]);
  const usar = base.pode.escala.usar;

  async function carregarEscala(pid = postoId, m = mes) {
    if (!pid) return;
    setDados(null);
    const r = await apiDc("GET", "/api/postos-servico/escala?posto=" + pid + "&mes=" + m);
    if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível abrir a escala."));
    setDados(r as unknown as typeof dados);
  }
  async function carregarPanorama() {
    const r = await apiDc("GET", "/api/postos-servico/panorama");
    if (r.__status === 200) setPanorama(r as unknown as typeof panorama);
  }
  useEffect(() => {
    void carregarPanorama();
  }, []);
  useEffect(() => {
    void carregarEscala().catch((e: Error) => setErro(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postoId, mes]);

  const porCelula = useMemo(() => new Map((dados?.escala || []).map((c) => [c.vagaId + "|" + c.dia, c])), [dados]);
  const corDe = useMemo(() => {
    const ids: number[] = [];
    for (const v of postoBase?.vagas || []) for (const id of v.equipe) if (!ids.includes(id)) ids.push(id);
    for (const c of dados?.escala || []) for (const id of [c.prev, c.real]) if (id != null && !ids.includes(id)) ids.push(id);
    return new Map(ids.map((id, i) => [id, CORES[i % CORES.length]!]));
  }, [postoBase, dados]);

  async function acao(rota: "gerar" | "lancar" | "reabrir", extra?: Record<string, unknown>) {
    setOcupado(true);
    setErro("");
    setAviso("");
    try {
      const r = await apiDc("POST", "/api/postos-servico/escala/" + rota, { posto: postoId, mes, ...extra });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível concluir."));
      setAviso(
        rota === "gerar"
          ? "Escala de " + mesTexto(mes).toLowerCase() + " gerada. Confira os dias e, se estiver certa, lance a escala."
          : rota === "lancar"
            ? "Escala lançada. A partir de agora cada troca fica registrada para o fechamento do mês."
            : "Lançamento desfeito: a escala voltou a ser rascunho.",
      );
      await carregarEscala();
      await carregarPanorama();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível concluir.");
    } finally {
      setOcupado(false);
    }
  }

  async function exportarPdf() {
    if (!posto || !dados) return;
    const [{ jsPDF }, autoTableMod] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    const autoTable = autoTableMod.default;
    // Mesmo formato da escala que o pessoal já usa no papel: dias nas linhas, funções nas colunas.
    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const M = 12;
    let logo: string | null = null;
    try {
      const b = await fetch("/ancora-logo.png").then((r) => (r.ok ? r.blob() : null));
      if (b) logo = await new Promise<string>((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.readAsDataURL(b); });
    } catch {
      logo = null;
    }
    doc.setDrawColor(20, 20, 20);
    doc.setLineWidth(0.4);
    doc.rect(M, 10, W - 2 * M, 22);
    if (logo) doc.addImage(logo, "PNG", W - M - 20, 12, 17, 17);
    doc.setTextColor(20, 20, 20);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.text(("ANCORA X " + posto.cliente + " · " + posto.nome).toUpperCase(), W / 2, 16.5, { align: "center", maxWidth: W - 2 * M - 44 });
    doc.setFontSize(11);
    doc.text("Escala de Serviço - " + mesTexto(mes), W / 2, 23, { align: "center" });
    doc.setFontSize(9.5);
    if (posto.contato) doc.text("Contato 24 h - " + posto.contato, W / 2, 29, { align: "center" });
    if (!dados.lancada) {
      doc.setTextColor(179, 38, 30);
      doc.setFontSize(7.5);
      doc.text("ESCALA PRÉVIA", M + 2, 14);
      doc.setTextColor(20, 20, 20);
    }
    const head = [
      [
        { content: "Dia", rowSpan: 2 },
        { content: "Semana", rowSpan: 2 },
        ...posto.vagas.map((v) => {
          const f = funcoes.get(v.funcaoId);
          return { content: horario(f) ? "Horário:\n" + horario(f).replace(/:/g, "h").replace("–", " às ") : "" };
        }),
      ],
      posto.vagas.map((v) => {
        const f = funcoes.get(v.funcaoId);
        return { content: (f?.nome || "") + (v.rotulo ? " · " + v.rotulo : "") };
      }),
    ];
    const body = dados.dias.map((d) => {
      const w = semanaDe(d);
      return [
        String(Number(d.slice(8))),
        SEMANA_LONGA[w]!,
        ...posto.vagas.map((v) => {
          return textoCelula(porCelula.get(v.id + "|" + d));
        }),
      ];
    });
    autoTable(doc, {
      startY: 32,
      head,
      body,
      theme: "grid",
      styles: { fontSize: 8.6, cellPadding: { top: 0.9, bottom: 0.9, left: 1.2, right: 1.2 }, halign: "center", valign: "middle", lineColor: [60, 60, 60], lineWidth: 0.15, textColor: [20, 20, 20] },
      headStyles: { fillColor: [20, 20, 20], textColor: [255, 210, 0], fontStyle: "bold", fontSize: 8.6 },
      columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 30 } },
      margin: { left: M, right: M },
      didParseCell: (h) => {
        if (h.section === "head" && h.row.index === 1) {
          h.cell.styles.fillColor = [255, 246, 204];
          h.cell.styles.textColor = [20, 20, 20];
        }
        if (h.section === "body" && h.column.index === 1) {
          const w = semanaDe(dados.dias[h.row.index]!);
          if (w === 0 || w === 6) {
            h.cell.styles.textColor = [142, 27, 27];
            h.cell.styles.fontStyle = "bold";
          }
        }
      },
    });
    let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    doc.setLineWidth(0.15);
    doc.setDrawColor(60, 60, 60);
    const linhas = Math.max(3, Math.min(8, Math.floor((H - 14 - y - 7) / 6)));
    doc.rect(M, y, W - 2 * M, 7 + linhas * 6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text("Anotações", W / 2, y + 5, { align: "center" });
    for (let i = 0; i < linhas; i++) {
      y += i === 0 ? 7 : 6;
      doc.line(M, y, W - M, y);
    }
    doc.setTextColor(90, 90, 90);
    doc.setFontSize(7);
    doc.text("SGO Âncora · " + (dados.lancada ? "escala lançada em " + dados.lancada.em : "escala prévia") + " · impresso em " + new Date().toLocaleString("pt-BR"), M, H - 6);
    doc.save("Escala " + posto.cliente + " - " + posto.nome + " - " + mes + ".pdf");
  }

  /** Texto da célula na exportação (com a cobertura por horas, quando houver). */
  function textoCelula(c: Celula | undefined) {
    if (!c || c.real == null) return "";
    if (c.cobIni && c.prev != null) return nome(c.prev) + " + " + nome(c.real) + " (" + hh(c.cobIni) + " às " + hh(c.cobFim) + ")";
    return nome(c.real);
  }

  async function exportarExcel() {
    if (!posto || !dados) return;
    const XLSX = await import("xlsx");
    // Mesmo desenho da planilha usada hoje: título, mês e contato em cima; dias nas linhas, funções nas colunas.
    const n = 2 + posto.vagas.length;
    const linha = (primeira: string) => [primeira, ...Array(n - 1).fill("")];
    const aoa: (string | number)[][] = [
      linha(("ANCORA X " + posto.cliente + " · " + posto.nome).toUpperCase()),
      linha("Escala de Serviço - " + mesTexto(mes)),
      linha(posto.contato ? "Contato 24 h - " + posto.contato : ""),
      linha(dados.lancada ? "Escala lançada em " + dados.lancada.em : "ESCALA PRÉVIA (ainda não lançada)"),
      ["Dia", "Semana", ...posto.vagas.map((v) => {
        const fu = funcoes.get(v.funcaoId);
        return horario(fu) ? "Horário: " + horario(fu).replace(/:/g, "h").replace("–", " às ") : "";
      })],
      ["", "", ...posto.vagas.map((v) => (funcoes.get(v.funcaoId)?.nome || "") + (v.rotulo ? " · " + v.rotulo : ""))],
      ...dados.dias.map((d) => [Number(d.slice(8)), SEMANA_LONGA[semanaDe(d)]!, ...posto.vagas.map((v) => textoCelula(porCelula.get(v.id + "|" + d)))]),
      linha(""),
      linha("Anotações"),
      linha(""),
      linha(""),
      linha(""),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const fim = dados.dias.length + 6;
    ws["!merges"] = [
      ...[0, 1, 2, 3].map((r) => ({ s: { r, c: 0 }, e: { r, c: n - 1 } })),
      { s: { r: 4, c: 0 }, e: { r: 5, c: 0 } },
      { s: { r: 4, c: 1 }, e: { r: 5, c: 1 } },
      ...[fim + 1, fim + 2, fim + 3, fim + 4, fim + 5].map((r) => ({ s: { r, c: 0 }, e: { r, c: n - 1 } })),
    ];
    ws["!cols"] = [{ wch: 6 }, { wch: 15 }, ...posto.vagas.map(() => ({ wch: 30 }))];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Escala");
    // Segunda aba: as trocas do mês, para quem confere o pagamento.
    const trocas = dados.escala
      .filter((c) => (c.cobIni && c.prev != null) || (dados.lancada && c.prev !== c.real))
      .sort((a, b) => a.dia.localeCompare(b.dia))
      .map((c) => {
        const v = posto.vagas.find((x) => x.id === c.vagaId);
        const fu = v ? funcoes.get(v.funcaoId) : undefined;
        return {
          Dia: dm(c.dia) + "/" + c.dia.slice(0, 4),
          Função: (fu?.nome || "") + (v?.rotulo ? " · " + v.rotulo : ""),
          "Escala lançada": c.prev != null ? nome(c.prev) : "ninguém",
          "Quem cobriu": c.real != null ? nome(c.real) : "ninguém",
          Cobertura: c.cobIni ? c.cobIni + " às " + c.cobFim : "dia inteiro",
          Motivo: base.motivos.find((m) => m.id === c.motivo)?.nome || c.motivo || "",
          Observação: c.obs,
          "Registrado por": c.por + (c.em ? " · " + c.em : ""),
        };
      });
    if (trocas.length) {
      const wt = XLSX.utils.json_to_sheet(trocas);
      wt["!cols"] = [{ wch: 12 }, { wch: 24 }, { wch: 26 }, { wch: 26 }, { wch: 16 }, { wch: 18 }, { wch: 30 }, { wch: 24 }];
      XLSX.utils.book_append_sheet(wb, wt, "Trocas");
    }
    XLSX.writeFile(wb, "Escala " + posto.cliente + " - " + posto.nome + " - " + mes + ".xlsx");
  }

  if (!postos.length)
    return (
      <section className="ck-card">
        <h2>Nenhum posto com funções cadastradas</h2>
        <p className="os-mute">
          Cadastre as funções, os postos e a equipe de cada função em <a href="/postos-servico/postos">Postos e funções</a>. Depois volte aqui para gerar a escala.
        </p>
      </section>
    );

  const hoje = base.hoje;
  const nTrocas = (dados?.escala || []).filter((c) => (c.cobIni && c.prev != null) || (dados?.lancada && c.prev !== c.real)).length;
  const nDescobertos = (dados?.escala || []).filter((c) => c.real == null).length;

  return (
    <>
      {/* Visão do dia: todos os postos, hoje e amanhã */}
      {panorama ? (
        <section className="ck-card">
          <div className="ps-head">
            <h2>Hoje, {dm(panorama.dia)} · e amanhã, {dm(panorama.amanha)}</h2>
            <span className="os-mute">Clique num posto para ver quem trabalha hoje e amanhã.</span>
          </div>
          <div className="ps-panorama">
            {postos.map((p) => {
              const doDia = (d: string) => p.vagas.map((v) => panorama.itens.find((i) => i.vagaId === v.id && i.dia === d));
              const hojeIt = doDia(panorama.dia);
              const cobertas = hojeIt.filter((x) => x && x.real != null).length;
              const semNinguem = hojeIt.filter((x) => x && x.real == null).length;
              const trocas = hojeIt.filter((x) => x && ((x.cobIni && x.prev != null) || (x.prev !== x.real && x.motivo))).length;
              const semAmanha = doDia(panorama.amanha).filter((x) => x && x.real == null).length;
              return (
                <button key={p.id} type="button" className={"ps-pan ps-posto-clica" + (p.id === postoId ? " ps-pan-on" : "")} onClick={() => setPanAberto(p.id)}>
                  {p.codigo ? <span className="ps-pan-cod">{p.codigo}</span> : null}
                  <b>{p.cliente}</b>
                  <span className="os-mute">{p.nome}</span>
                  <span className="ps-pan-resumo">
                    <span><b>{p.vagas.length}</b> {p.vagas.length === 1 ? "função" : "funções"}</span>
                    <span>Hoje: <b>{cobertas}</b> {cobertas === 1 ? "coberta" : "cobertas"}</span>
                  </span>
                  {semNinguem ? <span className="ps-desc">Hoje: {semNinguem} sem ninguém</span> : null}
                  {semAmanha ? <span className="ps-desc">Amanhã: {semAmanha} sem ninguém</span> : null}
                  {trocas ? <span className="ps-trocado">Hoje: {trocas} {trocas === 1 ? "troca" : "trocas"}</span> : null}
                  <span className="ps-posto-abrir">Ver funções de hoje e amanhã ›</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {panorama && panAberto != null && postos.find((p) => p.id === panAberto) ? (() => {
        const p = postos.find((x) => x.id === panAberto)!;
        return (
          <Janela
            largo
            titulo={p.cliente}
            sub={p.nome + " · hoje, " + dm(panorama.dia) + " e amanhã, " + dm(panorama.amanha)}
            onFechar={() => setPanAberto(null)}
            pe={
              <>
                <button type="button" className="btn-ghost" onClick={() => setPanAberto(null)}>Fechar</button>
                <button type="button" className="btn-dark" onClick={() => { setPostoId(p.id); setPanAberto(null); }}>Abrir escala do mês</button>
              </>
            }
          >
            <div className="ps-pan-det">
              {p.vagas.map((v) => {
                const f = funcoes.get(v.funcaoId);
                const h = panorama.itens.find((i) => i.vagaId === v.id && i.dia === panorama.dia);
                const a = panorama.itens.find((i) => i.vagaId === v.id && i.dia === panorama.amanha);
                const cel = (x: typeof h) =>
                  !x ? <span className="os-mute">folga do posto</span> : x.real == null ? <span className="ps-desc">sem ninguém</span> : x.cobIni && x.prev != null ? (
                    <span className="ps-trocado">{curto(nome(x.prev))} + {curto(nome(x.real))} {hh(x.cobIni)}–{hh(x.cobFim || "")}</span>
                  ) : <span className={x.prev !== x.real && x.motivo ? "ps-trocado" : ""}>{curto(nome(x.real))}</span>;
                return (
                  <span key={v.id} className="ps-pan-l">
                    <small>{(f?.nome || "") + (v.rotulo ? " · " + v.rotulo : "")}{horario(f) ? " · " + horario(f) : ""}</small>
                    <span>
                      Hoje {cel(h)} <span className="os-mute">→ amanhã</span> {cel(a)}
                    </span>
                  </span>
                );
              })}
            </div>
          </Janela>
        );
      })() : null}

      <div className="ps-barra">
        <div className="ps-campo">
          <label className="flabel" htmlFor="ps-posto">Posto</label>
          <select id="ps-posto" className="field" value={postoId} onChange={(e) => setPostoId(Number(e.target.value))}>
            {[...new Set(postos.map((p) => p.cliente))].map((cli) => (
              <optgroup key={cli} label={cli}>
                {postos.filter((p) => p.cliente === cli).map((p) => (
                  <option key={p.id} value={p.id}>{p.cliente} · {nomePosto(p)}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="ps-mes" role="group" aria-label="Mês">
          <button type="button" aria-label="Mês anterior" onClick={() => setMes(somarMes(mes, -1))}>‹</button>
          <b>{mesTexto(mes)}</b>
          <button type="button" aria-label="Próximo mês" onClick={() => setMes(somarMes(mes, 1))}>›</button>
        </div>
        <div className="ps-acoes">
          {dados && !dados.lancada && usar ? (
            <>
              <button
                type="button"
                className="btn-ghost"
                disabled={ocupado}
                onClick={() => {
                  if (dados.escala.length && !window.confirm("Gerar de novo apaga o que foi ajustado à mão neste mês e refaz a escala pela equipe de cada função. Continuar?")) return;
                  void acao("gerar");
                }}
              >
                {dados.escala.length ? "Gerar de novo" : "Gerar escala do mês"}
              </button>
              <button
                type="button"
                className="btn-dark"
                disabled={ocupado || !dados.escala.length}
                onClick={() => {
                  if (!window.confirm("Lançar a escala de " + mesTexto(mes).toLowerCase() + "? Ela vira a escala prevista do mês; depois disso só dá para registrar trocas.")) return;
                  void acao("lancar");
                }}
              >
                Lançar escala
              </button>
            </>
          ) : null}
          {dados && dados.lancada && usar && base.pode.postos.usar && base.pode.fech.ver ? null : null}
          <button type="button" className="btn-ghost" disabled={!dados || !dados.escala.length} onClick={() => void exportarPdf().catch((e: Error) => setErro("Não foi possível gerar o PDF: " + e.message))}>
            Exportar PDF
          </button>
          <button type="button" className="btn-ghost" disabled={!dados || !dados.escala.length} onClick={() => void exportarExcel().catch((e: Error) => setErro("Não foi possível gerar o Excel: " + e.message))}>
            Exportar Excel
          </button>
        </div>
      </div>

      {dados ? (
        <div className={"ps-status " + (dados.lancada ? "ps-status-ok" : "ps-status-rasc")} role="status">
          {dados.lancada ? (
            <>
              <b>Escala lançada</b> em {dados.lancada.em}
              {dados.lancada.por ? " por " + dados.lancada.por : ""}. {nTrocas ? nTrocas + (nTrocas === 1 ? " troca registrada" : " trocas registradas") + " no mês." : "Nenhuma troca até agora."}
              {usar ? " Clique num dia para registrar uma troca." : ""}
            </>
          ) : dados.escala.length ? (
            <>
              <b>Rascunho:</b> a escala ainda não foi lançada. Ajuste o que precisar clicando nos dias e depois clique em “Lançar escala”.
            </>
          ) : (
            <>
              <b>Sem escala neste mês.</b> {usar ? "Clique em “Gerar escala do mês”: o sistema preenche pela equipe e pelo tipo de escala de cada função." : ""}
            </>
          )}
          {nDescobertos ? <span className="ps-desc"> · {nDescobertos} {nDescobertos === 1 ? "dia sem ninguém" : "dias sem ninguém"}</span> : null}
        </div>
      ) : null}

      {posto && dados ? (
        <section className="ck-card ps-grade-card">
          <div className="ps-grade-rolagem">
            <table className="ps-grade" aria-label={"Escala de " + posto.cliente + " · " + posto.nome}>
              <thead>
                <tr>
                  <th scope="col" className="ps-dia">Dia</th>
                  <th scope="col" className="ps-sem">Semana</th>
                  {posto.vagas.map((v) => {
                    const f = funcoes.get(v.funcaoId);
                    return (
                      <th key={v.id} scope="col" className="ps-colf">
                        <small>{horario(f) ? "Horário: " + horario(f).replace(/:/g, "h").replace("–", " às ") : base.escalas.find((e) => e.id === f?.escala)?.nome}</small>
                        <b>{f?.nome || "Função"}</b>
                        {v.rotulo ? <span>{v.rotulo}</span> : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {dados.dias.map((d) => {
                  const w = semanaDe(d);
                  return (
                    <tr key={d} className={(d === hoje ? "ps-hoje " : "") + (w === 0 || w === 6 ? "ps-fds" : "")}>
                      <th scope="row" className="ps-dia">{Number(d.slice(8))}</th>
                      <td className="ps-sem">{SEMANA_LONGA[w]}</td>
                      {posto.vagas.map((v) => {
                        const c = porCelula.get(v.id + "|" + d) || null;
                        const parcial = !!c && !!c.cobIni && c.prev != null && c.real != null;
                        const trocado = parcial || (!!dados.lancada && !!c && c.prev !== c.real);
                        const titulo = !c
                          ? "Sem cobertura neste dia"
                          : parcial
                          ? nome(c.prev) + " saiu; " + nome(c.real) + " cobriu das " + c.cobIni + " às " + c.cobFim +
                            (c.motivo ? " (" + (base.motivos.find((m) => m.id === c.motivo)?.nome || c.motivo) + ")" : "") + (c.obs ? " · " + c.obs : "")
                          : (c.real == null ? "Sem ninguém" : nome(c.real)) +
                            (trocado ? " · no lugar de " + (nome(c.prev) || "ninguém") + (c.motivo ? " (" + (base.motivos.find((m) => m.id === c.motivo)?.nome || c.motivo) + ")" : "") : "") +
                            (c.obs ? " · " + c.obs : "");
                        const conteudo = !c ? "" : c.real == null ? "sem ninguém" : parcial ? (
                          <>
                            <span>{curto(nome(c.prev))}</span>
                            <small>+ {curto(nome(c.real))} · {hh(c.cobIni)}–{hh(c.cobFim)}</small>
                          </>
                        ) : nome(c.real);
                        const estilo = !c || c.real == null ? undefined : parcial
                          ? { background: "linear-gradient(180deg," + corDe.get(c.prev!) + " 0 55%," + corDe.get(c.real) + " 55% 100%)" }
                          : { background: corDe.get(c.real) };
                        const cls = "ps-cel" + (!c ? " ps-cel-off" : c.real == null ? " ps-cel-desc" : "") + (parcial ? " ps-cel-parcial" : "") + (trocado ? " ps-cel-troca" : "");
                        return (
                          <td key={v.id}>
                            {usar ? (
                              <button type="button" className={cls} style={estilo} title={titulo} aria-label={dm(d) + ": " + titulo} onClick={() => setEditar({ vaga: v, dia: d, cel: c })}>
                                {conteudo}
                              </button>
                            ) : (
                              <span className={cls} style={estilo} title={titulo}>
                                {conteudo}
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="ps-legenda">
            {[...corDe.entries()].map(([id, cor]) => {
              const n = (dados.escala || []).filter((c) => (c.cobIni && c.prev != null ? c.prev : c.real) === id).length;
              return (
                <span key={id} className="ps-leg">
                  <i style={{ background: cor }} aria-hidden="true" />
                  {nome(id)} <span className="os-mute">· {n} {n === 1 ? "dia" : "dias"}</span>
                </span>
              );
            })}
            {dados.lancada ? (
              <span className="ps-leg">
                <i className="ps-leg-troca" aria-hidden="true" /> troca (diferente da escala lançada)
              </span>
            ) : null}
            <span className="ps-leg">
              <i className="ps-leg-desc" aria-hidden="true" /> sem ninguém
            </span>
          </div>
        </section>
      ) : posto ? (
        <p className="os-mute">Carregando a escala…</p>
      ) : null}

      {posto && dados ? (
        <CustosExtras
          base={base}
          posto={posto}
          mes={mes}
          custos={dados.custos || []}
          usar={usar}
          setErro={setErro}
          setAviso={setAviso}
          onMudou={() => void carregarEscala()}
        />
      ) : null}

      {dados?.lancada && base.pode.escala.usar ? (
        <p className="os-mute ps-rodape">
          Lançou errado? O administrador pode{" "}
          <button
            type="button"
            className="ps-link"
            onClick={() => {
              if (window.confirm("Desfazer o lançamento? A escala volta a ser rascunho e as trocas registradas passam a valer como escala prevista (o comparativo do mês se perde).")) void acao("reabrir");
            }}
          >
            desfazer o lançamento
          </button>
          .
        </p>
      ) : null}

      {editar && dados ? (
        <Troca
          base={base}
          funcao={funcoes.get(editar.vaga.funcaoId)}
          vaga={editar.vaga}
          dia={editar.dia}
          cel={editar.cel}
          lancada={!!dados.lancada}
          nome={nome}
          onFechar={() => setEditar(null)}
          onSalvo={(msg) => {
            setEditar(null);
            setAviso(msg);
            void carregarEscala();
            void carregarPanorama();
          }}
        />
      ) : null}
    </>
  );
}

/* Custos extras do posto no mês (hora extra, transporte, uniforme…), com custo e o que se cobra do cliente. */
function CustosExtras(props: {
  base: Base;
  posto: Posto;
  mes: string;
  custos: CustoExtra[];
  usar: boolean;
  setErro: (s: string) => void;
  setAviso: (s: string) => void;
  onMudou: () => void;
}) {
  const { base, posto, mes, custos, usar } = props;
  const [form, setForm] = useState<CustoExtra | null>(null);
  const totCusto = custos.reduce((s, c) => s + c.custo, 0);
  const totCobrado = custos.reduce((s, c) => s + c.cobrado, 0);
  const novo = (): CustoExtra => {
    const hoje = base.hoje.slice(0, 7) === mes ? base.hoje : mes + "-01";
    return { id: 0, postoId: posto.id, dia: hoje, categoria: "outro", descricao: "", custo: 0, cobrar: false, cobrado: 0, por: "" };
  };
  async function remover(c: CustoExtra) {
    if (!window.confirm("Excluir o custo extra “" + c.descricao + "” (" + brl(c.custo) + ")?")) return;
    const r = await apiDc("DELETE", "/api/postos-servico/custos/" + c.id);
    if (r.__status !== 200) return props.setErro(String(r.erro || "Não foi possível excluir."));
    props.setAviso("Custo extra excluído.");
    props.onMudou();
  }
  return (
    <section className="ck-card" id="custos">
      <div className="ps-head">
        <h2>Custos extras · {mesTexto(mes)}</h2>
        {usar ? (
          <button type="button" className="btn-ghost" onClick={() => setForm(novo())}>
            + Custo extra
          </button>
        ) : null}
      </div>
      {!custos.length ? (
        <p className="os-mute">Nenhum custo extra neste posto no mês. Use para hora extra, transporte, uniforme, material… com o motivo e se vai ser cobrado do cliente.</p>
      ) : (
        <div className="ps-tabela" role="table" aria-label="Custos extras do posto">
          <div className="ps-tr ps-th ps-tr-cex" role="row">
            <span role="columnheader">Data</span>
            <span role="columnheader">Tipo · motivo</span>
            <span role="columnheader" className="r">Custo</span>
            <span role="columnheader" className="r">Cobrado</span>
            <span role="columnheader" />
          </div>
          {custos.map((c) => (
            <div key={c.id} className="ps-tr ps-tr-cex" role="row">
              <span role="cell">{dm(c.dia)}</span>
              <span role="cell">
                <b>{base.categoriasCusto.find((k) => k.id === c.categoria)?.nome || c.categoria}</b> <span className="os-mute">· {c.descricao}</span>
                {c.por ? <span className="os-mute ps-bloco">{c.por}</span> : null}
              </span>
              <span role="cell" className="r">{brl(c.custo)}</span>
              <span role="cell" className="r">{c.cobrar ? brl(c.cobrado) : <span className="os-mute">não cobra</span>}</span>
              <span role="cell" className="r">
                {usar ? (
                  <>
                    <button type="button" className="ps-link" onClick={() => setForm(c)}>Editar</button>{" "}
                    <button type="button" className="ps-link" onClick={() => void remover(c)}>Excluir</button>
                  </>
                ) : null}
              </span>
            </div>
          ))}
          <div className="ps-tr ps-tr-cex ps-tr-tot" role="row">
            <span role="cell" />
            <span role="cell"><b>Total do mês</b></span>
            <span role="cell" className="r"><b>{brl(totCusto)}</b></span>
            <span role="cell" className="r"><b>{brl(totCobrado)}</b></span>
            <span role="cell" />
          </div>
        </div>
      )}
      {form ? (
        <FormCusto
          base={base}
          posto={posto}
          inicial={form}
          onFechar={() => setForm(null)}
          onSalvo={(msg) => {
            setForm(null);
            props.setAviso(msg);
            props.onMudou();
          }}
        />
      ) : null}
    </section>
  );
}

function FormCusto(props: { base: Base; posto: Posto; inicial: CustoExtra; onFechar: () => void; onSalvo: (msg: string) => void }) {
  const i = props.inicial;
  const txt = (n: number) => (n ? String(n).replace(".", ",") : "");
  const [dia, setDia] = useState(i.dia);
  const [categoria, setCategoria] = useState(i.categoria);
  const [descricao, setDescricao] = useState(i.descricao);
  const [custo, setCusto] = useState(txt(i.custo));
  const [cobrar, setCobrar] = useState(i.cobrar);
  const [cobrado, setCobrado] = useState(txt(i.cobrado));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  async function salvar() {
    if (!descricao.trim()) return setErro("Informe o motivo do custo extra.");
    if (!custo.trim()) return setErro("Informe o valor de custo.");
    if (cobrar && !numBr(cobrado)) return setErro("Informe quanto vai ser cobrado do cliente.");
    setSalvando(true);
    setErro("");
    try {
      const r = await apiDc(i.id ? "PUT" : "POST", "/api/postos-servico/custos" + (i.id ? "/" + i.id : ""), {
        postoId: props.posto.id, dia, categoria, descricao, custo, cobrar, cobrado: cobrar ? cobrado : null,
      });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível salvar."));
      props.onSalvo("Custo extra de " + brl(numBr(custo)) + " salvo.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }
  return (
    <Janela
      titulo={i.id ? "Editar custo extra" : "Novo custo extra"}
      sub={props.posto.cliente + " · " + props.posto.nome}
      onFechar={props.onFechar}
      pe={
        <>
          <button type="button" className="btn-ghost" onClick={props.onFechar}>Cancelar</button>
          <button type="button" className="btn-dark" disabled={salvando} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar"}</button>
        </>
      }
    >
      <div className="ps-grid2">
        <div className="ps-campo">
          <label className="flabel" htmlFor="ce-dia">Data</label>
          <input id="ce-dia" className="field" type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="ce-cat">Tipo</label>
          <select id="ce-cat" className="field" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            {props.base.categoriasCusto.map((k) => (
              <option key={k.id} value={k.id}>{k.nome}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="ps-campo">
        <label className="flabel" htmlFor="ce-desc">Motivo</label>
        <input id="ce-desc" className="field" maxLength={300} value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Uber do vigilante noturno, posto sem transporte" />
      </div>
      <div className="ps-grid2">
        <div className="ps-campo">
          <label className="flabel" htmlFor="ce-custo">Custo (o que a Âncora paga)</label>
          <input id="ce-custo" className="field" inputMode="decimal" placeholder="0,00" value={custo} onChange={(e) => setCusto(e.target.value)} />
        </div>
        <div className="ps-campo">
          <span className="flabel">Cliente</span>
          <label className="ps-check">
            <input type="checkbox" checked={cobrar} onChange={(e) => setCobrar(e.target.checked)} /> Cobrar do cliente
          </label>
        </div>
      </div>
      {cobrar ? (
        <div className="ps-campo">
          <label className="flabel" htmlFor="ce-cob">Valor cobrado do cliente</label>
          <input id="ce-cob" className="field" inputMode="decimal" placeholder={custo || "0,00"} value={cobrado} onChange={(e) => setCobrado(e.target.value)} />
        </div>
      ) : null}
      {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
    </Janela>
  );
}

function Troca(props: {
  base: Base;
  funcao: Funcao | undefined;
  vaga: Vaga;
  dia: string;
  cel: Celula | null;
  lancada: boolean;
  nome: (id: number | null) => string;
  onFechar: () => void;
  onSalvo: (msg: string) => void;
}) {
  const { base, funcao, vaga, dia, cel, lancada, nome } = props;
  const [quem, setQuem] = useState<number | null>(cel ? cel.real : null);
  const [parcial, setParcial] = useState(!!cel?.cobIni);
  const trocaExiste = !!cel && (!!cel.cobIni || (lancada && cel.prev !== cel.real));
  const [cobrar, setCobrar] = useState(trocaExiste ? !!cel?.cobrar : !!funcao?.cobraDia);
  const [cobradoTxt, setCobradoTxt] = useState(cel?.valorCobrado != null ? String(cel.valorCobrado).replace(".", ",") : "");
  const [cobIni, setCobIni] = useState(cel?.cobIni || "");
  const [cobFim, setCobFim] = useState(cel?.cobFim || funcao?.horaFim || "");
  const [motivo, setMotivo] = useState(cel?.motivo || "falta");
  const [valor, setValor] = useState(cel?.valor != null ? String(cel.valor).replace(".", ",") : "");
  const [obs, setObs] = useState(cel?.obs || "");
  const [ate, setAte] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Na cobertura por horas, quem sai é o titular do dia (o da escala lançada; no rascunho, quem está na célula).
  const titular = cel ? (cel.cobIni ? cel.prev : lancada ? cel.prev : cel.real) : null;
  const podeParcial = !!cel && titular != null;
  const ehParcial = parcial && podeParcial;
  const voltaPrevisto = cel != null && (lancada || ehParcial || !!cel.cobIni) && quem === (cel.cobIni ? cel.prev : lancada ? cel.prev : undefined);
  const mot = base.motivos.find((m) => m.id === motivo);
  const atual = cel ? cel.real : null;
  const horasCob = ehParcial ? horasEntre(cobIni, cobFim) : 0;
  const vh = valorHora(funcao);
  const pedeMotivo = (lancada || ehParcial) && !voltaPrevisto;

  async function salvar() {
    if (pedeMotivo && !motivo) return setErro("Escolha o motivo da troca.");
    if (ehParcial && !voltaPrevisto) {
      if (quem == null) return setErro("Escolha quem cobriu as horas.");
      if (quem === titular) return setErro("Quem cobre precisa ser outra pessoa.");
      if (!cobIni || !cobFim || cobIni === cobFim) return setErro("Informe o horário da cobertura (das… às…).");
    }
    setSalvando(true);
    setErro("");
    try {
      const r = await apiDc("PUT", "/api/postos-servico/escala/dia", {
        vagaId: vaga.id,
        dia,
        ate: ate || null,
        colaboradorId: quem,
        motivo: pedeMotivo ? motivo : null,
        valor: pedeMotivo && mot?.paga && valor.trim() ? valor : null,
        cobrar: pedeMotivo && quem != null && cobrar,
        valorCobrado: pedeMotivo && quem != null && cobrar && cobradoTxt.trim() ? cobradoTxt : null,
        cobIni: ehParcial && !voltaPrevisto ? cobIni : null,
        cobFim: ehParcial && !voltaPrevisto ? cobFim : null,
        obs,
      });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível salvar."));
      const n = Number(r.dias) || 1;
      props.onSalvo(
        (ehParcial && !voltaPrevisto && quem != null
          ? nome(quem) + " cobrindo das " + cobIni + " às " + cobFim
          : quem == null ? "Dia marcado sem ninguém" : nome(quem) + " na escala") + (n > 1 ? " em " + n + " dias" : " em " + dm(dia)) + ".",
      );
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Janela
      titulo={(lancada ? "Troca · " : "Escala · ") + dm(dia) + " (" + SEMANA[semanaDe(dia)] + ")"}
      sub={(funcao?.nome || "") + (vaga.rotulo ? " · " + vaga.rotulo : "") + (horario(funcao) ? " · " + horario(funcao) : "")}
      onFechar={props.onFechar}
      pe={
        <>
          <button type="button" className="btn-ghost" onClick={props.onFechar}>Cancelar</button>
          <button type="button" className="btn-dark" disabled={salvando} onClick={() => void salvar()}>
            {salvando ? "Salvando…" : lancada && !voltaPrevisto && quem !== atual ? "Registrar troca" : "Salvar"}
          </button>
        </>
      }
    >
      <div className="ps-fatos">
        {lancada ? (
          <span>
            <small>Escala lançada</small>
            <b>{cel?.prev != null ? nome(cel.prev) : "ninguém"}</b>
          </span>
        ) : null}
        <span>
          <small>{lancada ? "Trabalhando agora" : "Na escala"}</small>
          <b>{atual != null ? nome(atual) : cel ? "ninguém" : "dia sem cobertura"}</b>
        </span>
        {cel?.por ? (
          <span>
            <small>Última alteração</small>
            <b>{cel.por}{cel.em ? " · " + cel.em : ""}</b>
          </span>
        ) : null}
      </div>
      {podeParcial ? (
        <div className="ps-campo">
          <span className="flabel" id="ps-cob-l">Cobertura</span>
          <div className="ps-seg" role="radiogroup" aria-labelledby="ps-cob-l">
            <button type="button" role="radio" aria-checked={!parcial} className={!parcial ? "on" : ""} onClick={() => setParcial(false)}>Dia inteiro</button>
            <button type="button" role="radio" aria-checked={parcial} className={parcial ? "on" : ""} onClick={() => { setParcial(true); if (quem === titular) setQuem(null); }}>Só algumas horas</button>
          </div>
          {ehParcial ? (
            <span className="os-mute">
              {nome(titular)} trabalhou parte do turno e saiu (ex.: passou mal). Quem cobre recebe pelas horas; {nome(titular).split(" ")[0]} continua com o dia na escala.
            </span>
          ) : null}
        </div>
      ) : null}
      {ehParcial ? (
        <div className="ps-grid2">
          <div className="ps-campo">
            <label className="flabel" htmlFor="ps-cini">Cobertura das</label>
            <input id="ps-cini" className="field" type="time" value={cobIni} onChange={(e) => setCobIni(e.target.value)} />
          </div>
          <div className="ps-campo">
            <label className="flabel" htmlFor="ps-cfim">até as</label>
            <input id="ps-cfim" className="field" type="time" value={cobFim} onChange={(e) => setCobFim(e.target.value)} />
            {horasCob ? <span className="os-mute">{fmtHoras(horasCob)} de cobertura{horario(funcao) ? " · turno " + horario(funcao) : ""}</span> : null}
          </div>
        </div>
      ) : null}
      <div className="ps-campo">
        <label className="flabel">{ehParcial ? "Quem cobriu essas horas" : lancada ? "Quem vai trabalhar neste dia" : "Colaborador"}</label>
        <EscolheCobertura
          colabs={base.colaboradores}
          valor={quem}
          onEscolher={setQuem}
          funcao={funcao}
          dia={dia}
          vagaId={vaga.id}
          rotulo={ehParcial ? "Quem cobriu essas horas" : "Quem pode cobrir"}
          ini={ehParcial ? cobIni : undefined}
          fim={ehParcial ? cobFim : undefined}
          permitirVazio={ehParcial ? undefined : "Sem ninguém neste dia"}
        />
        <span className="ps-escolhido">
          Escolhido: <b>{quem == null ? "ninguém" : nome(quem)}</b>
          {voltaPrevisto && quem !== atual ? <span className="os-mute"> · volta para a escala lançada (a troca é desfeita)</span> : null}
        </span>
      </div>
      {pedeMotivo ? (
        <div className="ps-grid2">
          <div className="ps-campo">
            <label className="flabel" htmlFor="ps-mot">Motivo</label>
            <select id="ps-mot" className="field" value={motivo} onChange={(e) => setMotivo(e.target.value)}>
              {base.motivos.map((m) => (
                <option key={m.id} value={m.id}>{m.nome}</option>
              ))}
            </select>
            {mot?.dica ? <span className="os-mute">{mot.dica}</span> : null}
          </div>
          {mot?.paga && quem != null ? (
            <div className="ps-campo">
              <label className="flabel" htmlFor="ps-val">Valor a pagar pela cobertura</label>
              <input
                id="ps-val"
                className="field"
                inputMode="decimal"
                placeholder={ehParcial ? brl(Math.round(horasCob * vh * 100) / 100) + " (calculado)" : funcao ? brl(funcao.valorDia) + " (padrão da função)" : ""}
                value={valor}
                onChange={(e) => setValor(e.target.value)}
              />
              <span className="os-mute">
                {ehParcial
                  ? "Custo. Em branco calcula pelas horas: " + fmtHoras(horasCob) + " × " + brl(vh) + " por hora."
                  : "Custo. Em branco usa o valor da função: " + brl(funcao?.valorDia) + " por dia."}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
      {pedeMotivo && quem != null ? (
        <div className="ps-grid2">
          <div className="ps-campo">
            <span className="flabel">Cliente</span>
            <label className="ps-check">
              <input type="checkbox" checked={cobrar} onChange={(e) => setCobrar(e.target.checked)} /> Cobrar esta cobertura do cliente
            </label>
            {!cobrar ? <span className="os-mute">Fica só como custo do posto.</span> : null}
          </div>
          {cobrar ? (
            <div className="ps-campo">
              <label className="flabel" htmlFor="ps-cob">Valor cobrado do cliente</label>
              <input
                id="ps-cob"
                className="field"
                inputMode="decimal"
                placeholder={brl(ehParcial ? Math.round(horasCob * cobraHora(funcao) * 100) / 100 : funcao?.cobraDia) + (ehParcial ? " (calculado)" : " (padrão da função)")}
                value={cobradoTxt}
                onChange={(e) => setCobradoTxt(e.target.value)}
              />
              <span className="os-mute">
                {ehParcial
                  ? "Em branco calcula: " + fmtHoras(horasCob) + " × " + brl(cobraHora(funcao)) + " por hora."
                  : "Em branco usa o valor cobrado da função: " + brl(funcao?.cobraDia) + " por dia."}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="ps-grid2">
        <div className="ps-campo">
          <label className="flabel" htmlFor="ps-ate">Repetir até (opcional)</label>
          <input id="ps-ate" className="field" type="date" min={dia} value={ate} onChange={(e) => setAte(e.target.value)} />
          <span className="os-mute">
            Para férias ou afastamento: troca {atual != null ? nome(atual).split(" ")[0] : "a mesma pessoa"} em todos os dias dela até esta data.
          </span>
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="ps-obs">Observação</label>
          <input id="ps-obs" className="field" value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: atestado de 2 dias" />
        </div>
      </div>
      {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
    </Janela>
  );
}

/* =====================================================================================
   POSTOS E FUNÇÕES
   ===================================================================================== */

function Cadastro({ base, recarregar, setErro, setAviso }: PropsAba & { recarregar: () => Promise<void> }) {
  const usar = base.pode.postos.usar;
  const funcoes = useMemo(() => new Map(base.funcoes.map((f) => [f.id, f])), [base.funcoes]);
  const colabs = useMemo(() => new Map(base.colaboradores.map((c) => [c.id, c])), [base.colaboradores]);
  const [fForm, setFForm] = useState<Funcao | null>(null);
  const [pForm, setPForm] = useState<Posto | null>(null);
  const [vForm, setVForm] = useState<{ posto: Posto; vaga: Vaga } | null>(null);
  const [veForm, setVeForm] = useState<{ posto: Posto; link: VeiculoPosto } | null>(null);
  // Posto aberto na janela de detalhe (funções, equipe e veículos). Lido da base a cada render para refletir o que foi salvo.
  const [aberto, setAberto] = useState<number | null>(null);
  const postoAberto = aberto == null ? null : base.postos.find((p) => p.id === aberto) || null;
  const frota = useMemo(() => new Map(base.frota.map((v) => [v.id, v])), [base.frota]);
  const [busca, setBusca] = useState("");
  const [inativos, setInativos] = useState(false);

  const [modo, setModo] = useState<"cards" | "lista">(() => {
    try {
      return localStorage.getItem("pst-modo-postos") === "lista" ? "lista" : "cards";
    } catch {
      return "cards";
    }
  });
  function trocarModo(m: "cards" | "lista") {
    setModo(m);
    try {
      localStorage.setItem("pst-modo-postos", m);
    } catch {
      /* sem localStorage: só não lembra a escolha */
    }
  }

  // Busca por cliente, posto, cidade, função ou pessoa da equipe; ordem: cliente e depois posto.
  const termo = norm(busca.trim());
  const postos = base.postos
    .filter((p) => {
      if (!inativos && !p.ativo) return false;
      if (!termo) return true;
      const texto = [
        p.codigo, p.cliente, p.nome, p.cidade, p.endereco,
        ...p.vagas.flatMap((v) => [funcoes.get(v.funcaoId)?.nome || "", v.rotulo, ...v.equipe.map((id) => colabs.get(id)?.nome || "")]),
        ...p.veiculos.flatMap((l) => [frota.get(l.veiculoId)?.nome || "", frota.get(l.veiculoId)?.placa || ""]),
      ].join(" ");
      return norm(texto).includes(termo);
    })
    .sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR") || a.nome.localeCompare(b.nome, "pt-BR"));
  const clientes = [...new Set(postos.map((p) => p.cliente))];
  const novaVaga = (p: Posto) =>
    setVForm({ posto: p, vaga: { id: 0, funcaoId: base.funcoes.find((f) => f.ativo)?.id || 0, rotulo: "", equipe: [], inicio: base.hoje, ordem: p.vagas.length } });
  const novoVeiculo = (p: Posto) => setVeForm({ posto: p, link: { id: 0, veiculoId: 0, inicio: base.hoje, fim: "", pct: 100, obs: "" } });

  async function salvo(msg: string) {
    setFForm(null);
    setPForm(null);
    setVForm(null);
    setVeForm(null);
    setAviso(msg);
    await recarregar().catch((e: Error) => setErro(e.message));
  }

  const funcaoVazia: Funcao = { id: 0, nome: "", tipo: "vigilante", escala: "12x36", dias: "todos", folgaDia: null, horaIni: "07:00", horaFim: "19:00", valorDia: 0, valorHora: 0, cobraDia: 0, cobraHora: 0, cor: "", obs: "", ativo: true };
  const postoVazio: Posto = { id: 0, codigo: "", cliente: "", parceiroId: null, nome: "", endereco: "", cidade: "", contato: "", obs: "", refeicao: "posto", almocoPagoMin: 0, ativo: true, vagas: [], veiculos: [] };

  return (
    <>
      <section className="ck-card">
        <div className="ps-head">
          <h2>Postos de serviço</h2>
          <div className="ps-acoes">
            <input className="field ps-busca" type="search" aria-label="Buscar posto" placeholder="Buscar cliente, posto, cidade ou pessoa" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <label className="ps-chk">
              <input type="checkbox" checked={inativos} onChange={(e) => setInativos(e.target.checked)} /> Mostrar inativos
            </label>
            <div className="ps-seg" role="radiogroup" aria-label="Exibir postos como">
              <button type="button" role="radio" aria-checked={modo === "cards"} className={modo === "cards" ? "on" : ""} onClick={() => trocarModo("cards")}>Cards</button>
              <button type="button" role="radio" aria-checked={modo === "lista"} className={modo === "lista" ? "on" : ""} onClick={() => trocarModo("lista")}>Lista</button>
            </div>
            {usar ? (
              <button type="button" className="btn-dark" disabled={!base.funcoes.some((f) => f.ativo)} title={base.funcoes.length ? "" : "Cadastre uma função primeiro"} onClick={() => setPForm(postoVazio)}>
                Novo posto
              </button>
            ) : null}
          </div>
        </div>
        {postos.length ? (
          <p className="os-mute">
            {postos.length} {postos.length === 1 ? "posto" : "postos"} · {clientes.length} {clientes.length === 1 ? "cliente" : "clientes"} ·{" "}
            {postos.reduce((n, p) => n + p.vagas.length, 0)} funções · {new Set(postos.flatMap((p) => p.vagas.flatMap((v) => v.equipe))).size} pessoas
          </p>
        ) : (
          <p className="os-mute">{base.postos.length ? "Nenhum posto com esse filtro." : "Nenhum posto cadastrado ainda."}</p>
        )}

        {modo === "cards" ? (
          <div className="ps-postos">
            {postos.map((p) => {
              const pessoas = new Set(p.vagas.flatMap((v) => v.equipe)).size;
              return (
                <article
                  key={p.id}
                  className={"ps-posto ps-posto-clica" + (p.ativo ? "" : " ps-inativo")}
                  tabIndex={0}
                  aria-label={"Abrir funções e equipe do posto " + nomePosto(p)}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a,button")) return;
                    setAberto(p.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                    e.preventDefault();
                    setAberto(p.id);
                  }}
                >
                  <header>
                    <div>
                      <span className="ps-posto-cli">{p.cliente}</span>
                      <b>{nomePosto(p)}</b>
                      {!p.ativo ? <span className="chip chip-warn">inativo</span> : null}
                      <span className="os-mute">{[p.endereco, p.cidade].filter(Boolean).join(" · ") || "sem endereço"}</span>
                    </div>
                    <div className="ps-acoes">
                      <a className="btn-ghost sm" href={"/postos-servico/escalas?posto=" + p.id}>Escala</a>
                      {usar ? (
                        <button type="button" className="btn-ghost sm" onClick={() => setPForm(p)}>
                          Editar
                        </button>
                      ) : null}
                    </div>
                  </header>
                  <div className="ps-posto-resumo">
                    <span><b>{p.vagas.length}</b> {p.vagas.length === 1 ? "função" : "funções"}</span>
                    <span><b>{pessoas}</b> {pessoas === 1 ? "pessoa" : "pessoas"}</span>
                    {p.veiculos.length ? <span><b>{p.veiculos.length}</b> {p.veiculos.length === 1 ? "veículo" : "veículos"}</span> : null}
                    {p.contato ? <span className="os-mute">Contato: {p.contato}</span> : null}
                  </div>
                  <div className="ps-posto-resumo">
                    <span className="os-mute">Refeição: <b>{p.refeicao === "nos" ? "nós pagamos" : "o posto fornece"}</b></span>
                    {p.almocoPagoMin ? <span className="os-mute">Almoço pago: <b>{p.almocoPagoMin === 60 ? "1 hora" : "meia hora"}</b></span> : null}
                    {p.vagas.some((v) => v.partic) ? <span className="os-mute">Regra própria em <b>{p.vagas.filter((v) => v.partic).length}</b> {p.vagas.filter((v) => v.partic).length === 1 ? "função" : "funções"}</span> : null}
                  </div>
                  <span className="ps-posto-abrir" aria-hidden="true">Ver funções e equipe ›</span>
                </article>
              );
            })}
          </div>
        ) : postos.length ? (
          <div className="ps-tabela" role="table" aria-label="Postos de serviço">
            <div className="ps-tr ps-th ps-tr-plist" role="row">
              <span role="columnheader">Cliente · posto</span>
              <span role="columnheader">Cidade</span>
              <span role="columnheader">Funções e veículos</span>
              <span role="columnheader" className="r">Pessoas</span>
              <span role="columnheader" />
            </div>
            {postos.map((p) => (
              <div key={p.id} className={"ps-tr ps-tr-plist" + (p.ativo ? "" : " ps-inativo")} role="row">
                <span role="cell">
                  <span className="ps-posto-cli">{p.cliente}</span>
                  <b>{nomePosto(p)}</b>
                  {!p.ativo ? <span className="chip chip-warn">inativo</span> : null}
                </span>
                <span role="cell">{p.cidade || <span className="os-mute">—</span>}</span>
                <span role="cell" className="ps-plist-func">
                  {p.vagas.length
                    ? p.vagas.map((v) => {
                        const f = funcoes.get(v.funcaoId);
                        const txt = (f?.nome || "Função removida") + (v.rotulo ? " · " + v.rotulo : "");
                        const pessoas = v.equipe.map((id) => colabs.get(id)?.nome || "#" + id).join(", ") || "sem equipe";
                        return usar ? (
                          <button key={v.id} type="button" className="ps-pessoa ps-pessoa-btn" title={pessoas + " · clique para editar"} onClick={() => setVForm({ posto: p, vaga: v })}>
                            {txt}
                          </button>
                        ) : (
                          <span key={v.id} className="ps-pessoa" title={pessoas}>{txt}</span>
                        );
                      })
                    : <span className="os-mute">nenhuma função</span>}
                  {p.veiculos.map((l) => {
                    const v = frota.get(l.veiculoId);
                    const txt = "Veículo: " + (v?.nome || "#" + l.veiculoId) + (v?.placa ? " · " + v.placa : "");
                    return usar ? (
                      <button key={"v" + l.id} type="button" className="ps-pessoa ps-pessoa-btn ps-pessoa-veic" title="Clique para editar o vínculo" onClick={() => setVeForm({ posto: p, link: l })}>
                        {txt}
                      </button>
                    ) : (
                      <span key={"v" + l.id} className="ps-pessoa ps-pessoa-veic">{txt}</span>
                    );
                  })}
                  {usar && p.ativo ? (
                    <>
                      <button type="button" className="ps-pessoa ps-pessoa-btn ps-pessoa-add" aria-label={"Adicionar função ao posto " + p.nome} onClick={() => novaVaga(p)}>
                        + função
                      </button>
                      <button type="button" className="ps-pessoa ps-pessoa-btn ps-pessoa-add" aria-label={"Vincular veículo ao posto " + p.nome} onClick={() => novoVeiculo(p)}>
                        + veículo
                      </button>
                    </>
                  ) : null}
                </span>
                <span role="cell" className="r">{new Set(p.vagas.flatMap((v) => v.equipe)).size}</span>
                <span role="cell" className="r ps-acoes ps-acoes-fim">
                  <a className="btn-ghost sm" href={"/postos-servico/escalas?posto=" + p.id}>Escala</a>
                  {usar ? (
                    <button type="button" className="btn-ghost sm" onClick={() => setPForm(p)}>
                      Editar
                    </button>
                  ) : null}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="ck-card">
        <div className="ps-head">
          <h2>Funções</h2>
          {usar ? (
            <button type="button" className="btn-dark" onClick={() => setFForm(funcaoVazia)}>
              Nova função
            </button>
          ) : null}
        </div>
        <p className="os-mute">Cada função guarda os parâmetros da escala: tipo (12x36, 6x1, 5x2), horário, dias cobertos e o valor pago por dia de cobertura.</p>
        {!base.funcoes.length ? (
          <p className="os-mute">Nenhuma função ainda. Comece por aqui: por exemplo “Vigilante diurno”, 12x36, 07:00–19:00.</p>
        ) : (
          <div className="ps-tabela" role="table" aria-label="Funções">
            <div className="ps-tr ps-th ps-tr-func" role="row">
              <span role="columnheader">Função</span>
              <span role="columnheader">Escala</span>
              <span role="columnheader">Horário</span>
              <span role="columnheader">Dias</span>
              <span role="columnheader" className="r">Cobertura por dia · custo / cobra</span>
              <span role="columnheader" />
            </div>
            {base.funcoes.map((f) => (
              <div key={f.id} className={"ps-tr ps-tr-func" + (f.ativo ? "" : " ps-inativo")} role="row">
                <span role="cell">
                  <b>{f.nome}</b> <span className="os-mute">· {TIPOS.find((t) => t.id === f.tipo)?.nome || f.tipo}</span>
                  {!f.ativo ? <span className="chip chip-warn">inativa</span> : null}
                </span>
                <span role="cell">
                  {base.escalas.find((e) => e.id === f.escala)?.nome || f.escala}
                  {f.escala === "6x1" && f.folgaDia != null ? <span className="os-mute"> · folga {SEMANA[f.folgaDia]}</span> : null}
                </span>
                <span role="cell">{horario(f) || "—"}</span>
                <span role="cell">{base.diasCobertos.find((d) => d.id === f.dias)?.nome || f.dias}</span>
                <span role="cell" className="r">{brl(f.valorDia)} <span className="os-mute">/ {f.cobraDia ? brl(f.cobraDia) : "não cobra"}</span></span>
                <span role="cell" className="r">
                  {usar ? (
                    <button type="button" className="btn-ghost sm" onClick={() => setFForm(f)}>
                      Editar
                    </button>
                  ) : null}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {postoAberto ? (
        <Janela
          largo
          titulo={nomePosto(postoAberto)}
          sub={postoAberto.cliente + ([postoAberto.endereco, postoAberto.cidade].filter(Boolean).length ? " · " + [postoAberto.endereco, postoAberto.cidade].filter(Boolean).join(" · ") : "")}
          onFechar={() => setAberto(null)}
          pe={
            <>
              <a className="btn-ghost" href={"/postos-servico/escalas?posto=" + postoAberto.id}>Escala</a>
              {usar ? <button type="button" className="btn-ghost" onClick={() => setPForm(postoAberto)}>Editar posto</button> : null}
              <button type="button" className="btn-dark" onClick={() => setAberto(null)}>Fechar</button>
            </>
          }
        >
          {(() => {
            const p = postoAberto;
            const pessoas = new Set(p.vagas.flatMap((v) => v.equipe)).size;
            return (
              <div className="ps-posto-det">
                <div className="ps-posto-resumo">
                  <span><b>{p.vagas.length}</b> {p.vagas.length === 1 ? "função" : "funções"}</span>
                  <span><b>{pessoas}</b> {pessoas === 1 ? "pessoa" : "pessoas"}</span>
                  {p.veiculos.length ? <span><b>{p.veiculos.length}</b> {p.veiculos.length === 1 ? "veículo" : "veículos"}</span> : null}
                  {p.contato ? <span className="os-mute">Contato: {p.contato}</span> : null}
                  <span className="os-mute">Refeição: <b>{p.refeicao === "nos" ? "nós pagamos" : "o posto fornece"}</b></span>
                  {p.almocoPagoMin ? <span className="os-mute">Almoço pago: <b>{p.almocoPagoMin === 60 ? "1 hora" : "meia hora"}</b></span> : null}
                </div>
      {p.vagas.length ? (
        <ul className="ps-vagas">
          {p.vagas.map((v) => {
            const f = funcoes.get(v.funcaoId);
            return (
              <li key={v.id}>
                <div>
                  <b>{f?.nome || "Função removida"}</b>
                  {v.rotulo ? <span> · {v.rotulo}</span> : null}
                  <span className="os-mute">
                    {" "}· {[base.escalas.find((e) => e.id === f?.escala)?.nome, horario(f)].filter(Boolean).join(" · ")}
                  </span>
                  {v.partic ? <span className="ps-partic-vaga">Regra própria · {particResumo(v.partic)}</span> : null}
                  <span className="ps-equipe">
                    {v.equipe.length
                      ? v.equipe.map((id, i) => (
                          <span key={id} className="ps-pessoa">
                            {f?.escala === "6x1" ? (i === 0 ? "Titular: " : i === 1 ? "Folguista: " : "") : (f?.escala === "5x2" || f?.escala === "manual") && v.equipe.length > 1 ? i + 1 + "ª semana: " : f?.escala === "5x2" && i === 0 ? "Titular: " : ""}
                            {colabs.get(id)?.nome || "#" + id}
                          </span>
                        ))
                      : <span className="ps-desc">sem equipe</span>}
                  </span>
                </div>
                {usar ? (
                  <button type="button" className="btn-ghost sm" onClick={() => setVForm({ posto: p, vaga: v })}>
                    Editar
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="os-mute">Nenhuma função neste posto ainda.</p>
      )}
      {p.veiculos.length ? (
        <ul className="ps-vagas ps-veics" aria-label={"Veículos do posto " + p.nome}>
          {p.veiculos.map((l) => {
            const v = frota.get(l.veiculoId);
            return (
              <li key={l.id}>
                <div>
                  <span className="ps-veic-tag">Veículo</span> <b>{v?.nome || "Veículo #" + l.veiculoId}</b>
                  {v?.placa ? <span className="os-mute"> · {v.placa}</span> : null}
                  <span className="os-mute ps-bloco">
                    desde {dataBr(l.inicio)}
                    {l.pct < 100 ? " · " + l.pct.toLocaleString("pt-BR") + "% do custo neste posto" : ""}
                  </span>
                </div>
                {usar ? (
                  <button type="button" className="btn-ghost sm" onClick={() => setVeForm({ posto: p, link: l })}>
                    Editar
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {usar && p.ativo ? (
        <div className="ps-acoes">
          <button type="button" className="btn-ghost sm ps-add" onClick={() => novaVaga(p)}>
            + Adicionar função ao posto
          </button>
          <button type="button" className="btn-ghost sm ps-add" onClick={() => novoVeiculo(p)}>
            + Vincular veículo
          </button>
        </div>
      ) : null}
              </div>
            );
          })()}
        </Janela>
      ) : null}
      {fForm ? <FormFuncao base={base} inicial={fForm} onFechar={() => setFForm(null)} onSalvo={salvo} /> : null}
      {pForm ? <FormPosto inicial={pForm} funcoes={base.funcoes} empresas={base.omieEmpresas || []} podeExcluir={!!base.pode.excluirPosto} onFechar={() => setPForm(null)} onSalvo={salvo} /> : null}
      {vForm ? <FormVaga base={base} posto={vForm.posto} inicial={vForm.vaga} onFechar={() => setVForm(null)} onSalvo={salvo} /> : null}
      {veForm ? <FormVeiculo base={base} posto={veForm.posto} inicial={veForm.link} onFechar={() => setVeForm(null)} onSalvo={salvo} /> : null}
    </>
  );
}

function FormFuncao(props: { base: Base; inicial: Funcao; onFechar: () => void; onSalvo: (msg: string) => void }) {
  const [f, setF] = useState({
    ...props.inicial,
    valorTxt: props.inicial.valorDia ? String(props.inicial.valorDia).replace(".", ",") : "",
    valorHoraTxt: props.inicial.valorHora ? String(props.inicial.valorHora).replace(".", ",") : "",
    cobraDiaTxt: props.inicial.cobraDia ? String(props.inicial.cobraDia).replace(".", ",") : "",
    cobraHoraTxt: props.inicial.cobraHora ? String(props.inicial.cobraHora).replace(".", ",") : "",
  });
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const set = (x: Partial<typeof f>) => setF((a) => ({ ...a, ...x }));
  const esc = props.base.escalas.find((e) => e.id === f.escala);
  async function salvar() {
    if (!f.nome.trim()) return setErro("Informe o nome da função.");
    setSalvando(true);
    try {
      const r = await apiDc(f.id ? "PUT" : "POST", "/api/postos-servico/funcoes" + (f.id ? "/" + f.id : ""), { ...f, valorDia: f.valorTxt, valorHora: f.valorHoraTxt, cobraDia: f.cobraDiaTxt, cobraHora: f.cobraHoraTxt });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível salvar."));
      props.onSalvo("Função “" + f.nome.trim() + "” salva.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }
  return (
    <Janela
      titulo={f.id ? "Editar função" : "Nova função"}
      sub="Os parâmetros valem para todos os postos que usam esta função."
      onFechar={props.onFechar}
      pe={
        <>
          <button type="button" className="btn-ghost" onClick={props.onFechar}>Cancelar</button>
          <button type="button" className="btn-dark" disabled={salvando} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar função"}</button>
        </>
      }
    >
      <div className="ps-grid2">
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-nome">Nome da função</label>
          <input id="pf-nome" className="field" value={f.nome} maxLength={80} placeholder="Ex.: Vigilante diurno" onChange={(e) => set({ nome: e.target.value })} />
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-tipo">Tipo</label>
          <select id="pf-tipo" className="field" value={f.tipo} onChange={(e) => set({ tipo: e.target.value })}>
            {TIPOS.map((t) => (
              <option key={t.id} value={t.id}>{t.nome}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="ps-grid2">
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-esc">Escala</label>
          <select id="pf-esc" className="field" value={f.escala} onChange={(e) => set({ escala: e.target.value, dias: e.target.value === "5x2" ? "seg-sex" : e.target.value === "12x36" ? "todos" : f.dias })}>
            {props.base.escalas.map((e) => (
              <option key={e.id} value={e.id}>{e.nome}</option>
            ))}
          </select>
          {esc?.dica ? <span className="os-mute">{esc.dica}</span> : null}
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-dias">Dias em que o posto precisa desta função</label>
          <select id="pf-dias" className="field" value={f.dias} onChange={(e) => set({ dias: e.target.value })}>
            {props.base.diasCobertos.map((d) => (
              <option key={d.id} value={d.id}>{d.nome}</option>
            ))}
          </select>
        </div>
      </div>
      {f.escala === "6x1" ? (
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-folga">Dia da folga do titular</label>
          <select id="pf-folga" className="field" value={f.folgaDia ?? ""} onChange={(e) => set({ folgaDia: e.target.value === "" ? null : Number(e.target.value) })}>
            <option value="">Escolha…</option>
            {SEMANA.map((s, i) => (
              <option key={s} value={i}>{s}</option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="ps-grid3">
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-ini">Entrada</label>
          <input id="pf-ini" className="field" type="time" value={f.horaIni} onChange={(e) => set({ horaIni: e.target.value })} />
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-fim">Saída</label>
          <input id="pf-fim" className="field" type="time" value={f.horaFim} onChange={(e) => set({ horaFim: e.target.value })} />
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-val">Custo por dia de cobertura</label>
          <input id="pf-val" className="field" inputMode="decimal" placeholder="0,00" value={f.valorTxt} onChange={(e) => set({ valorTxt: e.target.value })} />
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-vh">Custo por hora de cobertura</label>
          <input
            id="pf-vh"
            className="field"
            inputMode="decimal"
            placeholder={(() => {
              const v = valorHora({ ...f, valorHora: 0, valorDia: Number(f.valorTxt.replace(/\./g, "").replace(",", ".")) || 0 });
              return v ? brl(v) + " (dia ÷ horas)" : "0,00";
            })()}
            value={f.valorHoraTxt}
            onChange={(e) => set({ valorHoraTxt: e.target.value })}
          />
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-cd">Cobrado do cliente por dia</label>
          <input id="pf-cd" className="field" inputMode="decimal" placeholder="0,00 (não cobra)" value={f.cobraDiaTxt} onChange={(e) => set({ cobraDiaTxt: e.target.value })} />
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="pf-ch">Cobrado do cliente por hora</label>
          <input
            id="pf-ch"
            className="field"
            inputMode="decimal"
            placeholder={(() => {
              const v = cobraHora({ ...f, cobraHora: 0, cobraDia: numBr(f.cobraDiaTxt) });
              return v ? brl(v) + " (dia ÷ horas)" : "0,00";
            })()}
            value={f.cobraHoraTxt}
            onChange={(e) => set({ cobraHoraTxt: e.target.value })}
          />
        </div>
      </div>
      <p className="os-mute">
        Custo é o que se paga a quem cobre (dia inteiro ou por hora); cobrado é o que se cobra do cliente quando a cobertura é repassada. Com valor cobrado preenchido, as trocas já vêm marcadas para cobrar. Em branco, o valor por hora é o do dia dividido pelas horas do turno. Tudo dá para mudar em cada troca.
      </p>
      <div className="ps-campo">
        <label className="flabel" htmlFor="pf-obs">Observação</label>
        <textarea id="pf-obs" className="field" rows={2} value={f.obs} onChange={(e) => set({ obs: e.target.value })} />
      </div>
      {f.id ? (
        <label className="ps-chk">
          <input type="checkbox" checked={f.ativo} onChange={(e) => set({ ativo: e.target.checked })} /> Função ativa
        </label>
      ) : null}
      {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
    </Janela>
  );
}

/** Vincular um veículo do Frotas ao posto (os custos dele entram na Análise financeira do posto). */
function FormVeiculo(props: { base: Base; posto: Posto; inicial: VeiculoPosto; onFechar: () => void; onSalvo: (msg: string) => void }) {
  const [f, setF] = useState(props.inicial);
  const [pct, setPct] = useState(String(props.inicial.pct).replace(".", ","));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [desv, setDesv] = useState(false);
  const [fim, setFim] = useState(props.base.hoje);
  const set = (x: Partial<VeiculoPosto>) => setF((a) => ({ ...a, ...x }));
  const novo = !f.id;
  const veiculo = props.base.frota.find((v) => v.id === f.veiculoId);
  const ocupados = new Set(props.posto.veiculos.map((l) => l.veiculoId));
  const opcoes = props.base.frota.filter((v) => (v.ativo && !ocupados.has(v.id)) || v.id === f.veiculoId);
  const nomeV = veiculo ? veiculo.nome + (veiculo.placa ? " · " + veiculo.placa : "") : "o veículo";

  async function enviar(metodo: "POST" | "PUT" | "DELETE", corpo: Record<string, unknown>, msg: string) {
    setSalvando(true);
    setErro("");
    try {
      const r = await apiDc(metodo, "/api/postos-servico/veiculos" + (f.id ? "/" + f.id : ""), corpo);
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível salvar."));
      props.onSalvo(msg);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
      setSalvando(false);
    }
  }
  function salvar() {
    if (!f.veiculoId) return setErro("Escolha o veículo.");
    const n = numBr(pct);
    if (!(n > 0 && n <= 100)) return setErro("A parte do custo vai de 1% a 100%.");
    void enviar(novo ? "POST" : "PUT", { postoId: props.posto.id, veiculoId: f.veiculoId, inicio: f.inicio, pct: n, obs: f.obs }, nomeV + (novo ? " vinculado ao posto." : " atualizado."));
  }

  return (
    <Janela
      titulo={novo ? "Vincular veículo" : "Veículo do posto"}
      sub={props.posto.cliente + " · " + nomePosto(props.posto)}
      onFechar={props.onFechar}
      pe={
        <>
          <button type="button" className="btn-ghost" onClick={props.onFechar}>Cancelar</button>
          <button type="button" className="btn-dark" disabled={salvando || !props.base.frota.length} onClick={salvar}>{salvando ? "Salvando…" : novo ? "Vincular" : "Salvar"}</button>
        </>
      }
    >
      {!props.base.frota.length ? (
        <p className="os-mute">Nenhum veículo no Frotas. Cadastre o veículo em Operações › Frota e volte aqui.</p>
      ) : (
        <>
          <div className="ps-campo">
            <label className="flabel" htmlFor="pv-vei">Veículo do Frotas</label>
            <select id="pv-vei" className="field" disabled={!novo} value={f.veiculoId || ""} onChange={(e) => set({ veiculoId: Number(e.target.value) || 0 })}>
              <option value="">— escolha —</option>
              {opcoes.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.nome}{v.placa ? " · " + v.placa : ""}{v.modelo ? " · " + v.modelo : ""}{v.ativo ? "" : " (inativo)"}
                </option>
              ))}
            </select>
          </div>
          <div className="ps-grid2">
            <div className="ps-campo">
              <label className="flabel" htmlFor="pv-ini">Vinculado desde</label>
              <input id="pv-ini" className="field" type="date" value={f.inicio} onChange={(e) => set({ inicio: e.target.value })} />
            </div>
            <div className="ps-campo">
              <label className="flabel" htmlFor="pv-pct">Parte do custo neste posto (%)</label>
              <input id="pv-pct" className="field" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
            </div>
          </div>
          <p className="os-mute">
            Abastecimentos, despesas e serviços lançados no Frotas para este veículo, a partir desta data, entram no custo do posto (em Análise financeira). Se o
            veículo atende mais de um posto, divida a porcentagem entre eles (ex.: 50% e 50%).
          </p>
          <div className="ps-campo">
            <label className="flabel" htmlFor="pv-obs">Observação</label>
            <input id="pv-obs" className="field" maxLength={300} value={f.obs} placeholder="Ex.: moto da ronda noturna" onChange={(e) => set({ obs: e.target.value })} />
          </div>
          {!novo ? (
            <div className="ps-situacao">
              {!desv ? (
                <button type="button" className="btn-ghost sm ps-excluir" onClick={() => setDesv(true)}>
                  Desvincular veículo…
                </button>
              ) : (
                <div className="ps-excluir-conf" role="alert">
                  <b>Desvincular {nomeV} deste posto?</b>
                  <span>Os custos até a data abaixo continuam no posto (histórico). Depois dela, os lançamentos do Frotas deixam de entrar.</span>
                  <div className="ps-campo">
                    <label className="flabel" htmlFor="pv-fim">Último dia no posto</label>
                    <input id="pv-fim" className="field" type="date" value={fim} onChange={(e) => setFim(e.target.value)} />
                  </div>
                  <div className="ps-acoes">
                    <button type="button" className="btn-ghost sm" disabled={salvando} onClick={() => setDesv(false)}>Não desvincular</button>
                    <button type="button" className="btn-perigo sm" disabled={salvando} onClick={() => void enviar("DELETE", { fim }, nomeV + " desvinculado do posto.")}>
                      {salvando ? "Salvando…" : "Sim, desvincular"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </>
      )}
      {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
    </Janela>
  );
}

/**
 * Cria no Omie o Projeto do posto ("P0003 · Nome do posto") na empresa escolhida. Só cria o projeto:
 * não vincula contrato nem lançamento. Se já existir um projeto com esse nome lá, só anota.
 */
function CriarProjetoOmie(props: { postoId: number; nomeProjeto: string; empresas: { id: string; nome: string }[]; onFeito: (msg: string) => void; onCancelar: () => void; textoCancelar: string }) {
  const [empresa, setEmpresa] = useState(props.empresas.find((e) => /angela/i.test(e.nome))?.id || props.empresas[0]?.id || "");
  const [erro, setErro] = useState("");
  const [criando, setCriando] = useState(false);
  async function criar() {
    if (!empresa) return setErro("Escolha a empresa.");
    setCriando(true);
    setErro("");
    try {
      const r = await apiDc("POST", "/api/postos-servico/postos/" + props.postoId + "/projeto-omie", { empresa });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível criar o projeto."));
      props.onFeito(
        r.existente
          ? "O projeto “" + String(r.nome) + "” já existia no Omie (" + String(r.empresa) + "): ficou anotado no posto."
          : "Projeto “" + String(r.nome) + "” criado no Omie (" + String(r.empresa) + ").",
      );
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível criar o projeto.");
      setCriando(false);
    }
  }
  return (
    <div className="ps-omie-proj">
      <div className="ps-campo">
        <span className="flabel">Nome do projeto no Omie</span>
        <b>{props.nomeProjeto.slice(0, 70)}</b>
      </div>
      <div className="ps-campo">
        <label className="flabel" htmlFor="po-emp">Empresa do Omie</label>
        <select id="po-emp" className="field" value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
          {props.empresas.map((e) => (
            <option key={e.id} value={e.id}>{e.nome}</option>
          ))}
        </select>
      </div>
      <p className="os-mute">Cria só o projeto, para o pessoal escolher este posto nos lançamentos do Omie. Não vincula contrato nem lançamento nenhum.</p>
      {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
      <div className="ps-acoes">
        <button type="button" className="btn-ghost sm" disabled={criando} onClick={props.onCancelar}>{props.textoCancelar}</button>
        <button type="button" className="btn-dark sm" disabled={criando} onClick={() => void criar()}>{criando ? "Criando no Omie…" : "Sim, criar projeto"}</button>
      </div>
    </div>
  );
}

/** Contrato da Omie que paga o posto: só anota no SGO (não mexe na Omie). Aparece em Faturamento › Todos os contratos. */
function ContratoDoPosto(props: { postoId: number; atual: ContratoOmie | null; cliente: string; onFeito: (msg: string) => void }) {
  const [busca, setBusca] = useState(props.atual ? "" : props.cliente);
  const [abrir, setAbrir] = useState(false);
  const [itens, setItens] = useState<ContratoOmie[] | null>(null);
  const [erro, setErro] = useState("");
  const [gravando, setGravando] = useState(false);
  useEffect(() => {
    if (!abrir) return;
    const q = busca.trim();
    if (q.length < 2) {
      setItens(null);
      return;
    }
    const t = setTimeout(() => {
      apiDc("GET", "/api/postos-servico/contratos-omie?q=" + encodeURIComponent(q))
        .then((r) => {
          if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível buscar os contratos."));
          setItens((r.itens as ContratoOmie[]) || []);
        })
        .catch((e) => setErro(e instanceof Error ? e.message : "Não foi possível buscar os contratos."));
    }, 300);
    return () => clearTimeout(t);
  }, [busca, abrir]);
  async function gravar(c: ContratoOmie | null) {
    setGravando(true);
    setErro("");
    try {
      const r = await apiDc("POST", "/api/postos-servico/postos/" + props.postoId + "/contrato", { contratoId: c ? c.id : null });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível gravar o contrato."));
      props.onFeito(c ? "Contrato " + (c.numero || "s/ nº") + " ligado ao posto." : "Contrato desligado do posto.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gravar o contrato.");
      setGravando(false);
    }
  }
  const linha = (c: ContratoOmie) => (
    <>
      <b>{c.numero || "s/ nº"}</b> · {c.cliente || "—"}
      <span className="os-mute">
        {" "}· {c.empresa} · {c.situacao}
        {c.valor != null ? " · " + brl(c.valor) + "/mês" : ""}
      </span>
    </>
  );
  return (
    <div className="ps-situacao">
      <span className="flabel">Contrato na Omie</span>
      {props.atual ? (
        <span>
          {props.atual.sumiu ? <b>Contrato {props.atual.id} não está mais na lista da Omie</b> : linha(props.atual)}
          {props.atual.por ? <span className="os-mute"> · ligado por {props.atual.por}</span> : null}
        </span>
      ) : (
        <span className="os-mute">Nenhum contrato ligado. Ligando, o posto aparece em Faturamento › Todos os contratos.</span>
      )}
      {!abrir ? (
        <div className="ps-ctr-acoes">
          <button type="button" className="btn-ghost sm" onClick={() => setAbrir(true)}>
            {props.atual ? "Trocar contrato…" : "Ligar contrato…"}
          </button>
          {props.atual ? (
            <button type="button" className="lnk-btn" disabled={gravando} onClick={() => { if (window.confirm("Desligar o contrato deste posto?")) void gravar(null); }}>
              Desligar
            </button>
          ) : null}
        </div>
      ) : (
        <div className="ps-ctr-busca">
          <input className="field" type="search" value={busca} placeholder="Buscar contrato pelo cliente, número ou CNPJ" aria-label="Buscar contrato na Omie" onChange={(e) => setBusca(e.target.value)} />
          {itens && !itens.length ? <span className="os-mute">Nenhum contrato encontrado.</span> : null}
          {(itens || []).map((c) => (
            <div key={c.id} className="ps-ctr-it">
              <span>{linha(c)}</span>
              {props.atual?.id === c.id ? (
                <span className="os-mute">ligado</span>
              ) : (
                <button type="button" className="btn-dark sm" disabled={gravando} onClick={() => void gravar(c)}>
                  Ligar
                </button>
              )}
            </div>
          ))}
          <button type="button" className="lnk-btn ps-add" onClick={() => setAbrir(false)}>
            Cancelar
          </button>
        </div>
      )}
      {erro ? <span className="os-erro">{erro}</span> : null}
    </div>
  );
}

function FormPosto(props: { inicial: Posto; funcoes: Funcao[]; empresas: { id: string; nome: string }[]; podeExcluir: boolean; onFechar: () => void; onSalvo: (msg: string) => void }) {
  const [f, setF] = useState(props.inicial);
  const [cli, setCli] = useState<Parceiro[]>([]);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [confirmaExcluir, setConfirmaExcluir] = useState(false);
  // Depois de criar um posto novo: pergunta se cria o projeto no Omie.
  const [criado, setCriado] = useState<{ id: number; nome: string; msg: string } | null>(null);
  const [abrirProjeto, setAbrirProjeto] = useState(false);
  async function excluir() {
    setSalvando(true);
    setErro("");
    try {
      const r = await apiDc("DELETE", "/api/postos-servico/postos/" + f.id);
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível excluir."));
      props.onSalvo("Posto “" + props.inicial.nome + "” excluído. O histórico continua no fechamento dos meses.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível excluir.");
      setSalvando(false);
    }
  }
  const set = (x: Partial<Posto>) => setF((a) => ({ ...a, ...x }));
  const setPartic = (vid: number, pa: Partic | null) => setF((a) => ({ ...a, vagas: a.vagas.map((v) => (v.id === vid ? { ...v, partic: pa } : v)) }));
  useEffect(() => {
    const q = f.cliente.trim();
    if (f.parceiroId || q.length < 3) {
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
  async function salvar() {
    if (!f.cliente.trim()) return setErro("Informe o cliente.");
    if (!f.nome.trim()) return setErro("Informe o nome do posto.");
    setSalvando(true);
    try {
      const r = await apiDc(f.id ? "PUT" : "POST", "/api/postos-servico/postos" + (f.id ? "/" + f.id : ""), { ...f, particVagas: f.vagas.map((v) => ({ id: v.id, partic: v.partic || null })) });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível salvar."));
      const cod = f.codigo || String(r.codigo || "");
      const msg = "Posto “" + (cod ? cod + " · " : "") + f.nome.trim() + "” salvo." + (f.id ? "" : " Agora adicione as funções e a equipe do posto.");
      if (!f.id && props.empresas.length && r.id) {
        setCriado({ id: Number(r.id), nome: (cod ? cod + " · " : "") + f.nome.trim(), msg });
        return;
      }
      props.onSalvo(msg);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }
  if (criado) {
    return (
      <Janela titulo="Posto criado" sub={criado.nome} onFechar={() => props.onSalvo(criado.msg)} pe={null}>
        <p>
          <b>Criar o projeto deste posto no Omie?</b>
        </p>
        <CriarProjetoOmie
          postoId={criado.id}
          nomeProjeto={criado.nome}
          empresas={props.empresas}
          textoCancelar="Não, agora não"
          onCancelar={() => props.onSalvo(criado.msg + " Projeto no Omie não criado (dá para criar depois em Editar).")}
          onFeito={(m) => props.onSalvo(criado.msg + " " + m)}
        />
      </Janela>
    );
  }
  return (
    <Janela
      titulo={f.id ? "Editar posto" + (f.codigo ? " " + f.codigo : "") : "Novo posto de serviço"}
      sub={f.id ? "O código do posto é fixo e não muda." : "Ex.: cliente HBA · posto “Vigilância 24h” ou “Recepção”. O código (P0001…) é gerado ao salvar."}
      onFechar={props.onFechar}
      pe={
        <>
          <button type="button" className="btn-ghost" onClick={props.onFechar}>Cancelar</button>
          <button type="button" className="btn-dark" disabled={salvando} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar posto"}</button>
        </>
      }
    >
      <div className="ps-campo ps-rel">
        <label className="flabel" htmlFor="pp-cli">Cliente</label>
        <input id="pp-cli" className="field" autoComplete="off" value={f.cliente} placeholder="Nome, fantasia ou CNPJ do cadastro" onChange={(e) => set({ cliente: e.target.value, parceiroId: null })} />
        {f.parceiroId ? <span className="os-mute">Cliente do cadastro</span> : null}
        {cli.length ? (
          <ul className="ps-sug" role="listbox" aria-label="Clientes do cadastro">
            {cli.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() =>
                    set({
                      cliente: p.fantasia || p.razao,
                      parceiroId: p.id,
                      endereco: f.endereco || [p.endereco, p.bairro].filter(Boolean).join(" · "),
                      cidade: f.cidade || [p.cidade, p.uf].filter(Boolean).join(" - "),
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
      <div className="ps-campo">
        <label className="flabel" htmlFor="pp-nome">Nome do posto</label>
        <input id="pp-nome" className="field" value={f.nome} maxLength={120} placeholder="Ex.: Vigilância 24h" onChange={(e) => set({ nome: e.target.value })} />
      </div>
      <div className="ps-grid2">
        <div className="ps-campo">
          <label className="flabel" htmlFor="pp-end">Endereço do posto</label>
          <input id="pp-end" className="field" value={f.endereco} onChange={(e) => set({ endereco: e.target.value })} />
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="pp-cid">Cidade</label>
          <input id="pp-cid" className="field" value={f.cidade} onChange={(e) => set({ cidade: e.target.value })} />
        </div>
      </div>
      <div className="ps-campo">
        <label className="flabel" htmlFor="pp-cont">Contato 24 h (sai no cabeçalho da escala)</label>
        <input id="pp-cont" className="field" value={f.contato} maxLength={120} placeholder="Ex.: 16 9.9999-9999 (Monitoramento)" onChange={(e) => set({ contato: e.target.value })} />
      </div>
      <fieldset className="ps-partic">
        <legend>Particularidades do posto</legend>
        <div className="ps-campo">
          <span className="flabel">Refeição do colaborador</span>
          <div className="ps-seg" role="group" aria-label="Refeição do colaborador">
            <button type="button" className={f.refeicao === "posto" ? "on" : ""} onClick={() => set({ refeicao: "posto" })}>O posto fornece</button>
            <button type="button" className={f.refeicao === "nos" ? "on" : ""} onClick={() => set({ refeicao: "nos" })}>Nós pagamos</button>
          </div>
        </div>
        <label className="ps-check">
          <input type="checkbox" checked={f.almocoPagoMin > 0} onChange={(e) => set({ almocoPagoMin: e.target.checked ? 60 : 0 })} /> Pagamos o intervalo de almoço (o colaborador trabalha no horário do almoço)
        </label>
        {f.almocoPagoMin > 0 ? (
          <div className="ps-campo ps-partic-sub">
            <span className="flabel">Quanto do almoço é pago?</span>
            <div className="ps-seg" role="group" aria-label="Quanto do almoço é pago">
              <button type="button" className={f.almocoPagoMin === 60 ? "on" : ""} onClick={() => set({ almocoPagoMin: 60 })}>1 hora (não descansa)</button>
              <button type="button" className={f.almocoPagoMin === 30 ? "on" : ""} onClick={() => set({ almocoPagoMin: 30 })}>Meia hora (descansa 30 min)</button>
            </div>
          </div>
        ) : null}
      </fieldset>
      {f.id && f.vagas.length ? (
        <fieldset className="ps-partic">
          <legend>Particularidades por função</legend>
          <p className="os-mute ps-partic-dica">
            Cada função segue a regra do posto (acima). Quando uma função for diferente, marque <b>Regra própria</b> e monte dia a dia: quem paga a refeição e quanto do almoço é pago.
          </p>
          {f.vagas.map((v) => {
            const fn = props.funcoes.find((x) => x.id === v.funcaoId);
            const pa = v.partic;
            return (
              <div key={v.id} className="ps-pf">
                <div className="ps-pf-cab">
                  <span>
                    <b>{fn?.nome || "Função removida"}</b>
                    {v.rotulo ? " · " + v.rotulo : ""}
                    {fn ? <span className="os-mute"> · {horario(fn)}</span> : null}
                  </span>
                  <div className="ps-seg" role="group" aria-label={"Regra da função " + (fn?.nome || "")}>
                    <button type="button" className={pa ? "" : "on"} onClick={() => setPartic(v.id, null)}>Segue o posto</button>
                    <button type="button" className={pa ? "on" : ""} onClick={() => setPartic(v.id, pa || particDoPosto(f))}>Regra própria</button>
                  </div>
                </div>
                {pa ? (
                  <div className="ps-pf-tab" role="table" aria-label={"Particularidades de " + (fn?.nome || "") + " por dia"}>
                    <div role="row" className="ps-pf-lin">
                      <span role="columnheader" />
                      {DIAS_PARTIC.map(([d, n]) => <span key={d} role="columnheader" className="ps-pf-dia">{n}</span>)}
                    </div>
                    <div role="row" className="ps-pf-lin">
                      <span role="rowheader" className="ps-pf-rot">Refeição</span>
                      {DIAS_PARTIC.map(([d, n]) => (
                        <button
                          key={d}
                          type="button"
                          role="cell"
                          className={"ps-pf-cel" + (pa.ref[d] === "nos" ? " on" : "")}
                          title={n + ": " + (pa.ref[d] === "nos" ? "nós pagamos a refeição" : "o posto fornece a refeição") + " (clique para trocar)"}
                          onClick={() => setPartic(v.id, { ...pa, ref: pa.ref.map((x, i) => (i === d ? (x === "nos" ? "posto" : "nos") : x)) })}
                        >
                          {pa.ref[d] === "nos" ? "Nós" : "Posto"}
                        </button>
                      ))}
                    </div>
                    <div role="row" className="ps-pf-lin">
                      <span role="rowheader" className="ps-pf-rot">Almoço pago</span>
                      {DIAS_PARTIC.map(([d, n]) => (
                        <button
                          key={d}
                          type="button"
                          role="cell"
                          className={"ps-pf-cel" + (pa.alm[d] ? " on" : "")}
                          title={n + ": " + (pa.alm[d] === 60 ? "pagamos 1 hora de almoço (não descansa)" : pa.alm[d] === 30 ? "pagamos meia hora de almoço (descansa 30 min)" : "não pagamos o almoço") + " (clique para trocar)"}
                          onClick={() => setPartic(v.id, { ...pa, alm: pa.alm.map((x, i) => (i === d ? (x === 0 ? 60 : x === 60 ? 30 : 0) : x)) })}
                        >
                          {pa.alm[d] === 60 ? "1 h" : pa.alm[d] === 30 ? "30 min" : "—"}
                        </button>
                      ))}
                    </div>
                    <label className="ps-check ps-pf-he">
                      <input
                        type="checkbox"
                        checked={!!pa.he}
                        onChange={(e) => setPartic(v.id, e.target.checked ? { ...pa, he: Array(7).fill(0) } : { ref: pa.ref, alm: pa.alm })}
                      />{" "}
                      Tem hora extra fixa (o colaborador faz minutos ou horas a mais todo dia e pagamos como hora extra)
                    </label>
                    {pa.he ? (
                      <>
                        <div role="row" className="ps-pf-lin">
                          <span role="rowheader" className="ps-pf-rot">Hora extra</span>
                          {DIAS_PARTIC.map(([d, n]) => (
                            <input
                              key={d + "-" + pa.he![d]}
                              role="cell"
                              className="ps-pf-cel ps-pf-inp"
                              inputMode="numeric"
                              defaultValue={pa.he![d] ? hm(pa.he![d]!) : ""}
                              placeholder="0:00"
                              aria-label={"Hora extra de " + n + " (h:mm)"}
                              title={n + ": hora extra do dia em h:mm (ex.: 0:12 = 12 minutos)"}
                              onBlur={(e) => {
                                const min = lerHm(e.target.value);
                                if (min !== pa.he![d]) setPartic(v.id, { ...pa, he: pa.he!.map((x, i) => (i === d ? min : x)) });
                                else e.target.value = min ? hm(min) : "";
                              }}
                            />
                          ))}
                        </div>
                        <div className="ps-pf-he-acoes">
                          <button type="button" className="btn-ghost sm" onClick={() => setPartic(v.id, { ...pa, he: Array(7).fill(pa.he![1] || pa.he!.find(Boolean) || 0) })}>
                            Repetir {pa.he[1] ? hm(pa.he[1]) : "o valor"} em todos os dias
                          </button>
                          <span className="os-mute">Digite em h:mm, ex.: 0:12 = 12 minutos, 1:30 = uma hora e meia.</span>
                        </div>
                      </>
                    ) : null}
                    <p className="os-mute ps-pf-leg">Clique no dia para trocar. Refeição: Posto ↔ Nós. Almoço: — → 1 h → 30 min. {particResumo(pa)}.</p>
                  </div>
                ) : null}
              </div>
            );
          })}
        </fieldset>
      ) : null}
      <div className="ps-campo">
        <label className="flabel" htmlFor="pp-obs">Observação</label>
        <textarea id="pp-obs" className="field" rows={2} value={f.obs} onChange={(e) => set({ obs: e.target.value })} />
      </div>
      {f.id && (props.inicial.omie || props.empresas.length) ? (
        <div className="ps-situacao">
          <span className="flabel">Projeto no Omie</span>
          {props.inicial.omie ? (
            <span>
              <b>{props.inicial.omie.projetoNome}</b>
              <span className="os-mute">
                {" "}· {props.empresas.find((e) => e.id === props.inicial.omie!.app)?.nome || props.inicial.omie.app}
                {props.inicial.omie.por ? " · criado por " + props.inicial.omie.por : ""}
              </span>
            </span>
          ) : !abrirProjeto ? (
            <button type="button" className="btn-ghost sm ps-add" onClick={() => setAbrirProjeto(true)}>
              Criar projeto no Omie…
            </button>
          ) : (
            <CriarProjetoOmie
              postoId={f.id}
              nomeProjeto={nomePosto(props.inicial)}
              empresas={props.empresas}
              textoCancelar="Cancelar"
              onCancelar={() => setAbrirProjeto(false)}
              onFeito={(m) => props.onSalvo(m)}
            />
          )}
        </div>
      ) : null}
      {f.id ? <ContratoDoPosto postoId={f.id} atual={props.inicial.contrato || null} cliente={props.inicial.cliente} onFeito={(m) => props.onSalvo(m)} /> : null}
      {f.id ? (
        <div className="ps-situacao">
          <span className="flabel">Situação do posto</span>
          <div className="ps-seg" role="radiogroup" aria-label="Situação do posto">
            <button type="button" role="radio" aria-checked={f.ativo} className={f.ativo ? "on" : ""} onClick={() => set({ ativo: true })}>Ativo</button>
            <button type="button" role="radio" aria-checked={!f.ativo} className={!f.ativo ? "on" : ""} onClick={() => set({ ativo: false })}>Desativado</button>
          </div>
          <span className="os-mute">
            Desativado: o posto sai das escalas e da lista (aparece em “Mostrar inativos”) e pode ser reativado quando quiser. Clique em Salvar posto para valer.
          </span>
          {props.podeExcluir ? (
            !confirmaExcluir ? (
              <button type="button" className="btn-ghost sm ps-excluir" onClick={() => setConfirmaExcluir(true)}>
                Excluir posto…
              </button>
            ) : (
              <div className="ps-excluir-conf" role="alert">
                <b>Excluir “{props.inicial.nome}”?</b>
                <span>
                  O posto some de todas as telas e não dá para reativar. O histórico fica: escalas até hoje, trocas, custos extras e meses lançados continuam no
                  Fechamento do mês. A escala de amanhã em diante é apagada.
                </span>
                <div className="ps-acoes">
                  <button type="button" className="btn-ghost sm" disabled={salvando} onClick={() => setConfirmaExcluir(false)}>Não excluir</button>
                  <button type="button" className="btn-perigo sm" disabled={salvando} onClick={() => void excluir()}>{salvando ? "Excluindo…" : "Sim, excluir o posto"}</button>
                </div>
              </div>
            )
          ) : null}
        </div>
      ) : null}
      {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
    </Janela>
  );
}

function FormVaga(props: { base: Base; posto: Posto; inicial: Vaga; onFechar: () => void; onSalvo: (msg: string) => void }) {
  const { base, posto } = props;
  const [f, setF] = useState(props.inicial);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const set = (x: Partial<Vaga>) => setF((a) => ({ ...a, ...x }));
  const funcao = base.funcoes.find((x) => x.id === f.funcaoId);
  const colabs = useMemo(() => new Map(base.colaboradores.map((c) => [c.id, c])), [base.colaboradores]);
  const mover = (i: number, passo: number) => {
    const eq = f.equipe.slice();
    const j = i + passo;
    if (j < 0 || j >= eq.length) return;
    [eq[i], eq[j]] = [eq[j]!, eq[i]!];
    set({ equipe: eq });
  };
  const papel = (i: number) =>
    funcao?.escala === "12x36" ? (i === 0 ? "trabalha no dia de início" : "reveza (" + (i + 1) + "º)") : funcao?.escala === "6x1" ? (i === 0 ? "titular" : i === 1 ? "folguista (cobre a folga)" : "reserva") : (funcao?.escala === "5x2" || funcao?.escala === "manual") && f.equipe.length > 1 ? (i === 0 ? "semana do início" : "reveza por semana (" + (i + 1) + "º)") : funcao?.escala === "5x2" ? (f.equipe.length > 1 ? (i === 0 ? "semana do início" : "reveza por semana (" + (i + 1) + "º)") : "titular") : "";
  async function salvar() {
    if (!f.funcaoId) return setErro("Escolha a função.");
    setSalvando(true);
    try {
      const r = await apiDc(f.id ? "PUT" : "POST", "/api/postos-servico/vagas" + (f.id ? "/" + f.id : ""), { ...f, postoId: posto.id });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível salvar."));
      props.onSalvo((funcao?.nome || "Função") + " salva no posto " + posto.nome + ". A escala dos meses ainda não lançados pode ser gerada de novo para usar a equipe nova.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }
  async function remover() {
    if (!window.confirm("Tirar esta função do posto? Ela some da escala dos próximos meses (os meses já lançados continuam no histórico).")) return;
    const r = await apiDc("DELETE", "/api/postos-servico/vagas/" + f.id);
    if (r.__status !== 200) return setErro(String(r.erro || "Não foi possível remover."));
    props.onSalvo("Função removida do posto " + posto.nome + ".");
  }
  return (
    <Janela
      titulo={(f.id ? "Editar função no posto" : "Adicionar função ao posto") + " · " + posto.nome}
      sub={posto.cliente}
      onFechar={props.onFechar}
      pe={
        <>
          {f.id ? (
            <button type="button" className="btn-ghost ps-esq" onClick={() => void remover()}>
              Tirar do posto
            </button>
          ) : null}
          <button type="button" className="btn-ghost" onClick={props.onFechar}>Cancelar</button>
          <button type="button" className="btn-dark" disabled={salvando} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar"}</button>
        </>
      }
    >
      <div className="ps-grid2">
        <div className="ps-campo">
          <label className="flabel" htmlFor="pv-func">Função</label>
          <select id="pv-func" className="field" value={f.funcaoId} onChange={(e) => set({ funcaoId: Number(e.target.value) })}>
            {base.funcoes
              .filter((x) => x.ativo || x.id === f.funcaoId)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nome} · {base.escalas.find((e) => e.id === x.escala)?.nome}
                  {horario(x) ? " · " + horario(x) : ""}
                </option>
              ))}
          </select>
        </div>
        <div className="ps-campo">
          <label className="flabel" htmlFor="pv-rot">Identificação (opcional)</label>
          <input id="pv-rot" className="field" value={f.rotulo} maxLength={60} placeholder="Ex.: Portaria 2, Turma A" onChange={(e) => set({ rotulo: e.target.value })} />
        </div>
      </div>
      {funcao?.escala === "12x36" ? (
        <div className="ps-campo">
          <label className="flabel" htmlFor="pv-ini">Dia de início do revezamento</label>
          <input id="pv-ini" className="field" type="date" value={f.inicio} onChange={(e) => set({ inicio: e.target.value })} />
          <span className="os-mute">O 1º da equipe trabalha neste dia, o 2º no dia seguinte e assim por diante.</span>
        </div>
      ) : null}
      <div className="ps-campo">
        <span className="flabel">Equipe desta função no posto</span>
        <span className="os-mute">{base.escalas.find((e) => e.id === funcao?.escala)?.dica || ""}</span>
        {f.equipe.length ? (
          <ol className="ps-eq">
            {f.equipe.map((id, i) => (
              <li key={id}>
                <span>
                  <b>{colabs.get(id)?.nome || "#" + id}</b> {papel(i) ? <span className="os-mute">· {papel(i)}</span> : null}
                </span>
                <span className="ps-acoes">
                  <button type="button" className="btn-ghost sm" aria-label="Subir" disabled={i === 0} onClick={() => mover(i, -1)}>↑</button>
                  <button type="button" className="btn-ghost sm" aria-label="Descer" disabled={i === f.equipe.length - 1} onClick={() => mover(i, 1)}>↓</button>
                  <button type="button" className="btn-ghost sm" onClick={() => set({ equipe: f.equipe.filter((x) => x !== id) })}>Tirar</button>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="ps-desc">Ninguém na equipe ainda.</p>
        )}
        <EscolheColab
          id="pv-add"
          colabs={base.colaboradores}
          valor={null}
          excluir={f.equipe}
          funcaoId={f.funcaoId || undefined}
          onEscolher={(id) => {
            if (id && !f.equipe.includes(id)) set({ equipe: [...f.equipe, id] });
          }}
        />
        <span className="os-mute">Busque pelo nome para adicionar. Aparecem só os colaboradores em atividade (Cadastros › Colaboradores); quem tem esta função vem primeiro.</span>
      </div>
      {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
    </Janela>
  );
}

/* =====================================================================================
   FECHAMENTO DO MÊS
   ===================================================================================== */

type Troca = { dia: string; posto: string; postoId: number; funcao: string; horario: string; cobertura: string; horas: number; previsto: string; realizado: string; motivo: string; obs: string; valor: number; cobrar?: boolean; cobrado?: number; por: string; em: string };
type Fech = {
  mes: string;
  postos: { id: number; cliente: string; nome: string; lancada: { em: string; por: string } | null; trocas: number; descobertos: number; valor: number }[];
  trocas: Troca[];
  pessoas: { id: number; nome: string; previstos: number; trabalhados: number; coberturas: number; ausencias: number; horasCobertas: number; horasSaida: number; valor: number }[];
  total: number;
};
type CustoVeiculo = { postoId: number; posto: string; veiculoId: number; veiculo: string; placa: string; dia: string; tipo: string; descricao: string; valor: number; pct: number; valorPosto: number };
type Fin = {
  mes: string;
  postos: {
    id: number; cliente: string; nome: string; lancada: { em: string; por: string } | null; trocas: number; descobertos: number; valor: number;
    custoCoberturas: number; custoExtras: number; custoVeiculos: number; custo: number; cobradoCoberturas: number; cobradoExtras: number; cobrado: number;
  }[];
  custos: (CustoExtra & { posto: string; categoriaNome: string })[];
  veiculos: CustoVeiculo[];
  totais: { custoCoberturas: number; custoExtras: number; custoVeiculos: number; custo: number; cobrado: number };
  trocas: Troca[];
};

/** "3 dias + 4h", "4h", "2" ou "—". */
function juntar(dias: number, horas: number) {
  if (!dias && !horas) return "—";
  if (!horas) return String(dias);
  return (dias ? dias + " + " : "") + fmtHoras(horas);
}

/** Mês ‹ › + filtro de posto + Excel: barra comum ao Fechamento e à Análise financeira. */
function BarraMes(props: { base: Base; mes: string; setMes: (m: string) => void; postoId: number; setPostoId: (n: number) => void; pronto: boolean; onExcel: () => void }) {
  return (
    <div className="ps-barra">
      <div className="ps-mes" role="group" aria-label="Mês">
        <button type="button" aria-label="Mês anterior" onClick={() => props.setMes(somarMes(props.mes, -1))}>‹</button>
        <b>{mesTexto(props.mes)}</b>
        <button type="button" aria-label="Próximo mês" onClick={() => props.setMes(somarMes(props.mes, 1))}>›</button>
      </div>
      <div className="ps-campo">
        <label className="flabel" htmlFor="pf-posto">Posto</label>
        <select id="pf-posto" className="field" value={props.postoId} onChange={(e) => props.setPostoId(Number(e.target.value))}>
          <option value={0}>Todos os postos</option>
          {props.base.postos.map((p) => (
            <option key={p.id} value={p.id}>{p.cliente} · {nomePosto(p)}</option>
          ))}
        </select>
      </div>
      <div className="ps-acoes">
        <button type="button" className="btn-ghost" disabled={!props.pronto} onClick={props.onExcel}>
          Baixar Excel
        </button>
      </div>
    </div>
  );
}

function useMesPosto<T>(base: Base, rota: string, setErro: (s: string) => void) {
  const [mes, setMes] = useState(base.hoje.slice(0, 7));
  const [postoId, setPostoId] = useState(0);
  const [d, setD] = useState<T | null>(null);
  useEffect(() => {
    setD(null);
    void apiDc("GET", "/api/postos-servico/" + rota + "?mes=" + mes + (postoId ? "&posto=" + postoId : ""))
      .then((r) => {
        if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível abrir."));
        setD(r as unknown as T);
      })
      .catch((e: Error) => setErro(e.message));
  }, [mes, postoId, rota, setErro]);
  return { mes, setMes, postoId, setPostoId, d };
}

/* =====================================================================================
   FECHAMENTO DO MÊS (operacional: trocas, coberturas e o que pagar a quem cobriu)
   ===================================================================================== */

function Fechamento({ base, setErro }: { base: Base; setErro: (s: string) => void }) {
  const { mes, setMes, postoId, setPostoId, d } = useMesPosto<Fech>(base, "fechamento", setErro);
  const semLanc = (d?.postos || []).filter((p) => !p.lancada);

  async function excel() {
    if (!d) return;
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const p1 = d.pessoas.map((p) => ({ Colaborador: p.nome, "Dias previstos": p.previstos, "Dias trabalhados": p.trabalhados, "Coberturas (dias)": p.coberturas, "Coberturas (horas)": p.horasCobertas, "Ausências (dias substituído)": p.ausencias, "Saídas (horas cobertas por outro)": p.horasSaida, "Valor a receber": p.valor }));
    const s1 = XLSX.utils.json_to_sheet(p1);
    s1["!cols"] = [{ wch: 34 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 22 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, s1, "Por colaborador");
    const p2s = d.trocas.map((t) => ({ Dia: dm(t.dia) + "/" + t.dia.slice(0, 4), Posto: t.posto, Função: t.funcao, Horário: t.horario, Cobertura: t.cobertura, Horas: t.horas || "", "Escala lançada": t.previsto || "ninguém", "Quem trabalhou": t.realizado || "ninguém", Motivo: t.motivo, "A pagar": t.valor, Observação: t.obs, "Registrado por": t.por, Quando: t.em }));
    const s2 = XLSX.utils.json_to_sheet(p2s);
    s2["!cols"] = [{ wch: 12 }, { wch: 34 }, { wch: 24 }, { wch: 12 }, { wch: 14 }, { wch: 8 }, { wch: 28 }, { wch: 28 }, { wch: 22 }, { wch: 10 }, { wch: 30 }, { wch: 18 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, s2, "Trocas");
    const s3 = XLSX.utils.json_to_sheet(
      d.postos.map((p) => ({ Cliente: p.cliente, Posto: p.nome, "Escala lançada": p.lancada ? p.lancada.em : "não lançada", Trocas: p.trocas, "Dias sem ninguém": p.descobertos, "A pagar por coberturas": p.valor })),
    );
    s3["!cols"] = [{ wch: 26 }, { wch: 26 }, { wch: 18 }, { wch: 8 }, { wch: 14 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, s3, "Por posto");
    XLSX.writeFile(wb, "Fechamento postos de serviço " + d.mes + ".xlsx");
  }

  return (
    <>
      <BarraMes base={base} mes={mes} setMes={setMes} postoId={postoId} setPostoId={setPostoId} pronto={!!d} onExcel={() => void excel().catch((e: Error) => setErro("Não foi possível gerar a planilha: " + e.message))} />

      {!d ? (
        <p className="os-mute">Carregando…</p>
      ) : (
        <>
          <div className="ps-kpis">
            <div className="ps-kpi ps-kpi-dark"><span>A pagar por coberturas</span><b>{brl(d.total)}</b><small>quem cobriu falta, folga ou atestado</small></div>
            <div className="ps-kpi"><span>Trocas</span><b>{d.trocas.length}</b><small>dias diferentes da escala lançada</small></div>
            <div className={"ps-kpi" + (d.postos.some((p) => p.descobertos) ? " ps-kpi-late" : "")}><span>Dias sem ninguém</span><b>{d.postos.reduce((s, p) => s + p.descobertos, 0)}</b><small>posto descoberto</small></div>
            <div className="ps-kpi"><span>Postos lançados</span><b>{d.postos.length - semLanc.length}/{d.postos.length}</b><small>com escala lançada no mês</small></div>
          </div>
          {base.pode.fin?.ver ? (
            <p className="os-mute">
              Custo total, veículos e o que cobrar do cliente ficam em <a href="/postos-servico/financeiro">Análise financeira</a>.
            </p>
          ) : null}

          {semLanc.length ? (
            <section className="ck-card ps-alerta">
              <h2>{semLanc.length === 1 ? "1 posto sem escala lançada" : semLanc.length + " postos sem escala lançada"}</h2>
              <p className="os-mute">Sem a escala lançada não há o que comparar: as trocas desses postos não entram no fechamento.</p>
              <ul className="ps-ul">
                {semLanc.map((p) => (
                  <li key={p.id}>
                    <a href={"/postos-servico/escalas?posto=" + p.id}>{p.cliente} · {nomePosto(p)}</a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="ck-card">
            <h2>Por colaborador</h2>
            {!d.pessoas.length ? (
              <p className="os-mute">Nenhuma escala neste mês.</p>
            ) : (
              <div className="ps-tabela" role="table" aria-label="Resumo por colaborador">
                <div className="ps-tr ps-th ps-tr-pes" role="row">
                  <span role="columnheader">Colaborador</span>
                  <span role="columnheader" className="r">Previstos</span>
                  <span role="columnheader" className="r">Trabalhados</span>
                  <span role="columnheader" className="r">Coberturas</span>
                  <span role="columnheader" className="r">Substituído</span>
                  <span role="columnheader" className="r">A receber</span>
                </div>
                {d.pessoas.map((p) => (
                  <div key={p.id} className="ps-tr ps-tr-pes" role="row">
                    <span role="cell"><b>{p.nome}</b></span>
                    <span role="cell" className="r">{p.previstos}</span>
                    <span role="cell" className="r">{p.trabalhados}</span>
                    <span role="cell" className="r">{juntar(p.coberturas, p.horasCobertas)}</span>
                    <span role="cell" className="r">{juntar(p.ausencias, p.horasSaida)}</span>
                    <span role="cell" className="r">{p.valor ? <b>{brl(p.valor)}</b> : "—"}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <TabelaTrocas trocas={d.trocas} financeiro={false} />
        </>
      )}
    </>
  );
}

function TabelaTrocas({ trocas, financeiro }: { trocas: Troca[]; financeiro: boolean }) {
  return (
    <section className="ck-card">
      <h2>{financeiro ? "Coberturas do mês · custo e repasse" : "Trocas do mês · escala lançada × realizada"}</h2>
      {!trocas.length ? (
        <p className="os-mute">Nenhuma troca registrada. Tudo foi cumprido como lançado.</p>
      ) : (
        <div className="ps-tabela" role="table" aria-label="Trocas do mês">
          <div className="ps-tr ps-th ps-tr-tro" role="row">
            <span role="columnheader">Dia</span>
            <span role="columnheader">Posto · função</span>
            <span role="columnheader">Escala lançada</span>
            <span role="columnheader">Quem trabalhou</span>
            <span role="columnheader">Motivo</span>
            <span role="columnheader" className="r">{financeiro ? "Custo · cobrado" : "A pagar"}</span>
          </div>
          {trocas.map((t, i) => (
            <div key={i} className="ps-tr ps-tr-tro" role="row">
              <span role="cell">{dm(t.dia)} <span className="os-mute">{SEMANA[semanaDe(t.dia)]}</span></span>
              <span role="cell">
                {t.posto}
                <span className="os-mute ps-bloco">{t.funcao}{t.horario ? " · " + t.horario : ""}</span>
              </span>
              <span role="cell">{t.previsto || <span className="os-mute">ninguém</span>}</span>
              <span role="cell">
                {t.realizado ? <b>{t.realizado}</b> : <span className="ps-desc">ninguém</span>}
                {t.horas ? <span className="os-mute ps-bloco">só {t.cobertura.replace("–", " às ")} ({fmtHoras(t.horas)})</span> : null}
              </span>
              <span role="cell">
                {t.motivo}
                {t.obs ? <span className="os-mute ps-bloco">{t.obs}</span> : null}
                <span className="os-mute ps-bloco">{t.por}{t.em ? " · " + t.em : ""}</span>
              </span>
              <span role="cell" className="r">
                {t.valor ? brl(t.valor) : "—"}
                {financeiro ? <span className="os-mute ps-bloco">{t.cobrar ? "cobra " + brl(t.cobrado || 0) : "não cobra"}</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* =====================================================================================
   ANÁLISE FINANCEIRA (acesso próprio: pst-fin)
   ===================================================================================== */

function Financeiro({ base, setErro }: { base: Base; setErro: (s: string) => void }) {
  const { mes, setMes, postoId, setPostoId, d } = useMesPosto<Fin>(base, "financeiro", setErro);

  async function excel() {
    if (!d) return;
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const s1 = XLSX.utils.json_to_sheet(
      d.postos.map((p) => ({
        Cliente: p.cliente, Posto: p.nome, Coberturas: p.custoCoberturas, "Custos extras": p.custoExtras, Veículos: p.custoVeiculos, "Custo total": p.custo,
        "Cobrado coberturas": p.cobradoCoberturas, "Cobrado extras": p.cobradoExtras, "Cobrado total": p.cobrado,
      })),
    );
    s1["!cols"] = [{ wch: 26 }, { wch: 26 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, s1, "Por posto");
    if (d.veiculos.length) {
      const s2 = XLSX.utils.json_to_sheet(
        d.veiculos.map((c) => ({ Data: dm(c.dia) + "/" + c.dia.slice(0, 4), Posto: c.posto, Veículo: c.veiculo, Placa: c.placa, Tipo: c.tipo, Descrição: c.descricao, "Valor no Frotas": c.valor, "% do posto": c.pct, "Custo no posto": c.valorPosto })),
      );
      s2["!cols"] = [{ wch: 12 }, { wch: 30 }, { wch: 18 }, { wch: 10 }, { wch: 14 }, { wch: 36 }, { wch: 14 }, { wch: 10 }, { wch: 14 }];
      XLSX.utils.book_append_sheet(wb, s2, "Veículos");
    }
    if (d.custos.length) {
      const s3 = XLSX.utils.json_to_sheet(
        d.custos.map((c) => ({ Data: dm(c.dia) + "/" + c.dia.slice(0, 4), Posto: c.posto, Tipo: c.categoriaNome, Motivo: c.descricao, Custo: c.custo, "Cobrar do cliente": c.cobrar ? "sim" : "não", "Cobrado do cliente": c.cobrado, "Lançado por": c.por })),
      );
      s3["!cols"] = [{ wch: 12 }, { wch: 30 }, { wch: 22 }, { wch: 40 }, { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 18 }];
      XLSX.utils.book_append_sheet(wb, s3, "Custos extras");
    }
    const cob = d.trocas.filter((t) => t.valor || t.cobrado);
    if (cob.length) {
      const s4 = XLSX.utils.json_to_sheet(
        cob.map((t) => ({ Dia: dm(t.dia) + "/" + t.dia.slice(0, 4), Posto: t.posto, Função: t.funcao, Cobertura: t.cobertura, "Quem trabalhou": t.realizado, Motivo: t.motivo, Custo: t.valor, "Cobrado do cliente": t.cobrado || 0 })),
      );
      s4["!cols"] = [{ wch: 12 }, { wch: 30 }, { wch: 24 }, { wch: 14 }, { wch: 28 }, { wch: 20 }, { wch: 12 }, { wch: 14 }];
      XLSX.utils.book_append_sheet(wb, s4, "Coberturas");
    }
    XLSX.writeFile(wb, "Análise financeira postos " + d.mes + ".xlsx");
  }

  return (
    <>
      <BarraMes base={base} mes={mes} setMes={setMes} postoId={postoId} setPostoId={setPostoId} pronto={!!d} onExcel={() => void excel().catch((e: Error) => setErro("Não foi possível gerar a planilha: " + e.message))} />

      {!d ? (
        <p className="os-mute">Carregando…</p>
      ) : (
        <>
          <div className="ps-kpis">
            <div className="ps-kpi ps-kpi-dark"><span>Custo do mês</span><b>{brl(d.totais.custo)}</b><small>coberturas + extras + veículos</small></div>
            <div className="ps-kpi"><span>Coberturas</span><b>{brl(d.totais.custoCoberturas)}</b><small>pago a quem cobriu</small></div>
            <div className="ps-kpi"><span>Custos extras</span><b>{brl(d.totais.custoExtras)}</b><small>lançados na escala</small></div>
            <div className="ps-kpi"><span>Veículos</span><b>{brl(d.totais.custoVeiculos)}</b><small>do Frotas, veículos vinculados</small></div>
            <div className="ps-kpi"><span>Cobrar do cliente</span><b>{brl(d.totais.cobrado)}</b><small>coberturas e extras repassados</small></div>
          </div>

          <section className="ck-card ps-fin-aviso">
            <h2>Receita e lucro do posto</h2>
            <p className="os-mute">
              Ainda faltam duas partes para fechar o resultado: o <b>faturamento do contrato no Omie</b> (receita do posto) e o <b>custo fixo dos titulares</b>{" "}
              (salário e encargos). Hoje a análise mostra os custos variáveis lançados no SGO e no Frotas.
            </p>
          </section>

          {d.postos.length ? (
            <section className="ck-card">
              <h2>Por posto</h2>
              <div className="ps-tabela" role="table" aria-label="Custo por posto">
                <div className="ps-tr ps-th ps-tr-fin" role="row">
                  <span role="columnheader">Posto</span>
                  <span role="columnheader" className="r">Coberturas</span>
                  <span role="columnheader" className="r">Custos extras</span>
                  <span role="columnheader" className="r">Veículos</span>
                  <span role="columnheader" className="r">Custo total</span>
                  <span role="columnheader" className="r">Cobrar do cliente</span>
                </div>
                {d.postos.map((p) => (
                  <div key={p.id} className="ps-tr ps-tr-fin" role="row">
                    <span role="cell">
                      <b>{p.cliente}</b> <span className="os-mute">· {p.nome}</span>
                    </span>
                    <span role="cell" className="r">{p.custoCoberturas ? brl(p.custoCoberturas) : "—"}</span>
                    <span role="cell" className="r">{p.custoExtras ? brl(p.custoExtras) : "—"}</span>
                    <span role="cell" className="r">{p.custoVeiculos ? brl(p.custoVeiculos) : "—"}</span>
                    <span role="cell" className="r"><b>{brl(p.custo)}</b></span>
                    <span role="cell" className="r">{p.cobrado ? brl(p.cobrado) : "—"}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <p className="os-mute">Nenhum posto com movimento neste mês.</p>
          )}

          <section className="ck-card">
            <h2>Veículos do mês</h2>
            {!d.veiculos.length ? (
              <p className="os-mute">
                Nenhum custo de veículo no mês. Vincule os veículos do Frotas ao posto em <a href="/postos-servico/postos">Postos e funções</a>; os abastecimentos, despesas e
                serviços lançados no Frotas aparecem aqui.
              </p>
            ) : (
              <div className="ps-tabela" role="table" aria-label="Custos de veículos do mês">
                <div className="ps-tr ps-th ps-tr-vei" role="row">
                  <span role="columnheader">Data</span>
                  <span role="columnheader">Posto</span>
                  <span role="columnheader">Veículo</span>
                  <span role="columnheader">Lançamento no Frotas</span>
                  <span role="columnheader" className="r">Valor</span>
                  <span role="columnheader" className="r">No posto</span>
                </div>
                {d.veiculos.map((c, i) => (
                  <div key={i} className="ps-tr ps-tr-vei" role="row">
                    <span role="cell">{dm(c.dia)}</span>
                    <span role="cell">{c.posto}</span>
                    <span role="cell">
                      <b>{c.veiculo}</b>
                      {c.placa ? <span className="os-mute"> · {c.placa}</span> : null}
                    </span>
                    <span role="cell">
                      <b>{c.tipo}</b>
                      {c.descricao ? <span className="os-mute"> · {c.descricao}</span> : null}
                    </span>
                    <span role="cell" className="r">{brl(c.valor)}</span>
                    <span role="cell" className="r">
                      <b>{brl(c.valorPosto)}</b>
                      {c.pct < 100 ? <span className="os-mute ps-bloco">{c.pct.toLocaleString("pt-BR")}% do veículo</span> : null}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {d.custos.length ? (
            <section className="ck-card">
              <h2>Custos extras do mês</h2>
              <div className="ps-tabela" role="table" aria-label="Custos extras do mês">
                <div className="ps-tr ps-th ps-tr-ext" role="row">
                  <span role="columnheader">Data</span>
                  <span role="columnheader">Posto</span>
                  <span role="columnheader">Tipo · motivo</span>
                  <span role="columnheader" className="r">Custo</span>
                  <span role="columnheader" className="r">Cobrado</span>
                </div>
                {d.custos.map((c) => (
                  <div key={c.id} className="ps-tr ps-tr-ext" role="row">
                    <span role="cell">{dm(c.dia)}</span>
                    <span role="cell">{c.posto}</span>
                    <span role="cell">
                      <b>{c.categoriaNome}</b> <span className="os-mute">· {c.descricao}</span>
                    </span>
                    <span role="cell" className="r">{brl(c.custo)}</span>
                    <span role="cell" className="r">{c.cobrar ? brl(c.cobrado) : <span className="os-mute">não cobra</span>}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <TabelaTrocas trocas={d.trocas.filter((t) => t.valor || t.cobrado)} financeiro />
        </>
      )}
    </>
  );
}
