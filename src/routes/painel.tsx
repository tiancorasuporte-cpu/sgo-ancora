import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import { api } from "@/sgo/lib/api";
import { exigirLogin } from "@/sgo/lib/guarda";

/** SGO Âncora — Painel (visão geral da operação, dados reais, atualiza a cada minuto). */
export const Route = createFileRoute("/painel")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: Painel,
});

const ETAPAS = ["OS aberta · pedido", "Em separação", "Compras", "Aguardando agendamento", "Agendado", "Em execução", "Executado", "Finalizado (semana)"];
const TIPOS: [string, string][] = [
  ["pedido", "Pedido · instalação"],
  ["manut", "Manutenção"],
  ["monit", "Monitoramento"],
  ["visita", "Orçamento (visita)"],
];

type Equipe = {
  nome: string;
  status: "local" | "execucao" | "agendada" | "livre" | string;
  hoje: number;
  atual?: { num: string; cliente: string; cidade?: string; ci?: number } | null;
  proxima?: { num: string; agDate?: string; periodo?: string; cidade?: string } | null;
};
type Dados = {
  gerado: number;
  os: {
    andamento: number;
    tipos: Record<string, number>;
    etapas: number[];
    parado: number[];
    tPedidoDias: number | null;
    tManutDias: number | null;
    finMes: number;
    finMesExtras: number;
    tempoLocal: Record<string, { min: number | null; n: number }>;
  };
  tickets: { abertos: number; mais24: number; urgentes: number; porSetor: { id: string; nome: string; n: number }[]; primeiroMin: number | null; mes: number; viraramOS: number };
  orcamentos: { salvos: number; enviados: number; aprovados: number; valorAprovado: number; mensalAprovado: number };
  estoque: { comSaldo: number; produtos: number; aComprar: number; paraSeparar: number; confPend: number; comEquipes: number; docsPend: number };
  compras: { atrasadas: number; aguardando: number };
  equipes: Equipe[];
  atencao: { cor: string; t: string; s: string; link: string; g?: string }[];
  atencaoTotal: number;
  levantamentos: number;
};

const n = (v: number | null | undefined) => (v || 0).toLocaleString("pt-BR");
function brl(v: number) {
  v = v || 0;
  if (v >= 1e5) return "R$ " + (v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function dias(v: number | null) {
  if (v == null) return "—";
  if (v < 1) {
    const h = Math.round(v * 24);
    return h < 1 ? "menos de 1 h" : h + " h";
  }
  const d = Math.round(v * 10) / 10;
  return d.toLocaleString("pt-BR") + (d === 1 ? " dia" : " dias");
}
function mins(v: number | null) {
  if (v == null) return "—";
  v = Math.round(v);
  if (v < 60) return v + " min";
  const h = Math.floor(v / 60),
    m = v % 60;
  return h + " h" + (m ? " " + String(m).padStart(2, "0") : "");
}
const dm = (s?: string) => (s ? s.split("-").reverse().slice(0, 2).join("/") : "");
function hm(ms: number) {
  const d = new Date(ms);
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}
const plural = (x: number, a: string, b: string) => x + " " + (x === 1 ? a : b);

function Barra({ lbl, val, max, txt, amarela }: { lbl: ReactNode; val: number; max: number; txt: ReactNode; amarela?: boolean }) {
  const p = max ? Math.round((val / max) * 100) : 0;
  return (
    <>
      <span style={{ font: "500 13px Inter,sans-serif" }}>{lbl}</span>
      <div className="track">
        <div className={"fill" + (amarela ? " fill-y" : "")} style={{ width: p + "%" }} />
      </div>
      <span className="num" style={{ font: "700 13px Inter,sans-serif", textAlign: "right" }}>
        {txt}
      </span>
    </>
  );
}

type Moni = { ativas: number; proprias: number; suspensas: number; semContrato: number; novasSemContrato: number; empresas: number; atualizado: string | null };

function Painel() {
  const [d, setD] = useState<Dados | null>(null);
  const [moni, setMoni] = useState<Moni | null>(null);
  const [erro, setErro] = useState("");
  /* Precisa de atenção: mostra 10; "Ver todos" abre a lista inteira, com filtro por tipo */
  const [attTodos, setAttTodos] = useState(false);
  const [attTipo, setAttTipo] = useState("");
  useEffect(() => {
    let vivo = true;
    const carregar = (primeira: boolean) => {
      // números do Moni (espelho local, atualizado a cada 15 min); se falhar, o resto do Painel segue
      void api<Moni>("GET", "/api/moni-ficha/resumo")
        .then((x) => vivo && setMoni(x))
        .catch(() => undefined);
      return api<Dados>("GET", "/api/painel")
        .then((x) => vivo && setD(x))
        .catch((e: Error) => primeira && vivo && setErro(e.message || ""));
    };
    void carregar(true);
    const t = setInterval(() => void carregar(false), 60000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, []);

  if (erro && !d) return <div className="erro">Não foi possível carregar o Painel. {erro}</div>;
  if (!d) return <div className="loading">Carregando…</div>;

  const o = d.os,
    t = d.tickets,
    c = d.orcamentos,
    e = d.estoque;
  const eqCampo = d.equipes.filter((q) => q.status === "local" || q.status === "execucao").length;
  const eqLocal = d.equipes.filter((q) => q.status === "local").length;
  const eqCam = d.equipes.filter((q) => q.status === "execucao").length;
  const eqLivre = d.equipes.length - eqCampo;
  const conv = c.salvos ? Math.round((c.aprovados / c.salvos) * 100) : 0;
  const maxT = Math.max(...TIPOS.map((k) => o.tempoLocal[k[0]]?.min || 0)) || 1;
  const maxS = Math.max(...t.porSetor.map((s) => s.n)) || 1;
  const maxC = c.salvos || 1;

  const hoje = new Date();
  const dataLonga = hoje.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
  const vinculadas = moni ? Math.max(0, moni.ativas - moni.semContrato) : 0;
  const pVinc = moni && moni.ativas ? Math.round((vinculadas / moni.ativas) * 100) : 0;
  const pEnv = c.salvos ? Math.round((c.enviados / c.salvos) * 100) : 0;
  const totalSetor = t.porSetor.reduce((s, x) => s + x.n, 0);

  return (
    <div className="pn">
      <style>{CSS_PAINEL}</style>

      {/* ---------- faixa de abertura ---------- */}
      <section className="pn-hero" aria-label="Indicadores principais">
        <div className="pn-hero-top">
          <div>
            <div className="pn-k">Visão geral da operação</div>
            <div className="pn-data">{dataLonga.charAt(0).toUpperCase() + dataLonga.slice(1)}</div>
          </div>
          <a className={"pn-att-badge" + (d.atencaoTotal ? " on" : "")} href="#pn-atencao" onClick={() => setAttTodos(true)}>
            {d.atencaoTotal ? plural(d.atencaoTotal, "item precisa de atenção", "itens precisam de atenção") : "Nada pendente agora"}
          </a>
        </div>
        <div className="pn-hero-kpis">
          <Hk lbl="Tickets abertos" val={n(t.abertos)} sub={`${n(t.mais24)} há mais de 24 h · ${plural(t.urgentes, "urgente", "urgentes")}`} alerta={!!t.urgentes} href="/tickets" />
          <Hk lbl="OS em andamento" val={n(o.andamento)} sub={`${o.tipos["pedido"] || 0} pedidos · ${o.tipos["manut"] || 0} manut. · ${o.tipos["monit"] || 0} monit. · ${o.tipos["visita"] || 0} visitas`} href="/assistencia/os" />
          <Hk lbl="Equipes em campo" val={`${eqCampo} / ${d.equipes.length}`} sub={`${eqLocal} no local · ${eqCam} a caminho · ${plural(eqLivre, "livre", "livres")}`} href="/assistencia/agenda" />
          <Hk lbl="Contas monitoradas" val={moni ? n(moni.ativas) : "—"} sub={moni ? `${n(moni.proprias)} nossas · ${n(moni.suspensas)} suspensas` : "carregando o Moni…"} href="/monitoramento/contas" />
          <Hk lbl="Orçamentos no mês" val={n(c.salvos)} sub={`${plural(c.aprovados, "aprovado", "aprovados")} · ${conv}% de conversão`} href="/comercial/orcamentos" />
        </div>
      </section>

      {/* ---------- precisa de atenção ---------- */}
      {d.atencao.length ? (
        <section className="pn-atencao" id="pn-atencao" aria-label="Precisa de atenção">
          <h2 className="pn-h">Precisa de atenção</h2>
          {attTodos ? (
            <div className="pn-att-tipos" role="group" aria-label="Filtrar por tipo">
              {[["", d.atencao.length] as [string, number]]
                .concat(
                  Object.entries(
                    d.atencao.reduce<Record<string, number>>((m, a) => {
                      const g = a.g || "Outros";
                      m[g] = (m[g] || 0) + 1;
                      return m;
                    }, {}),
                  ).sort((x, y) => y[1] - x[1]),
                )
                .map(([g, q]) => (
                  <button key={g || "todos"} type="button" className="pn-att-tipo" aria-pressed={attTipo === g} onClick={() => setAttTipo(g)}>
                    {g || "Todos"} <b>{q}</b>
                  </button>
                ))}
            </div>
          ) : null}
          <div className="pn-att-lista">
            {(attTodos ? d.atencao.filter((a) => !attTipo || (a.g || "Outros") === attTipo) : d.atencao.slice(0, 10)).map((a, i) => (
              <a key={i} className={"pn-att " + (a.cor === "red" ? "c-red" : a.cor === "yel" ? "c-yel" : "c-blue")} href={a.link} data-link="">
                <b>{a.t}</b>
                <span>{a.s}</span>
              </a>
            ))}
            {!attTodos && d.atencao.length > 10 ? (
              <button type="button" className="pn-mais" onClick={() => setAttTodos(true)}>
                Ver todos ({d.atencao.length})
              </button>
            ) : null}
          </div>
          {attTodos ? (
            <button type="button" className="pn-mais pn-menos" onClick={() => { setAttTodos(false); setAttTipo(""); }}>
              Mostrar só os 10 primeiros
            </button>
          ) : null}
        </section>
      ) : null}

      {/* ---------- setores ---------- */}
      <div className="pn-setores">
        <Setor cor="assist" titulo="Assistência Técnica" sub="ordens de serviço e equipes" link="/assistencia/os" lt="Quadro de OS" icone={IC.ferramenta}>
          <div className="pn-bloco">
            <div className="pn-bt">Fluxo das OS</div>
            <div className="pn-fluxo">
              {ETAPAS.map((nome, i) => (
                <div key={i} className={"pn-etapa" + (o.etapas[i] ? " tem" : "") + (i < 7 && o.parado[i] ? " parada" : "")} title={i < 7 && o.parado[i] ? "OS parada há mais de 2 dias" : undefined}>
                  <b>{o.etapas[i]}</b>
                  <span>{nome}</span>
                </div>
              ))}
            </div>
            <span className="pn-nota">Contorno vermelho: etapa com OS parada há mais de 2 dias.</span>
          </div>
          <div className="pn-tiles">
            <Tile lbl="OS aberta → executada" val={dias(o.tPedidoDias)} sub="pedidos de instalação" />
            <Tile lbl="Manutenção até execução" val={dias(o.tManutDias)} sub="meta: até 2 dias" alerta={(o.tManutDias || 0) > 2} />
            <Tile lbl="Finalizadas no mês" val={n(o.finMes)} sub={o.finMesExtras + " com itens adicionais"} />
          </div>
          <div className="pn-bloco">
            <div className="pn-bt">
              Equipes hoje{" "}
              <a className="lnk" href="/assistencia/agenda" data-link="">
                Agenda
              </a>
            </div>
            <div className="pn-equipes">
              {d.equipes.length ? (
                d.equipes.map((q, i) => {
                  const st = q.status === "local" ? ["No local", "p-site"] : q.status === "execucao" ? ["A caminho", "p-way"] : q.status === "agendada" ? ["Agendada hoje", "p-way"] : ["Livre", "p-free"];
                  const l1 = q.atual ? "OS " + q.atual.num + " · " + q.atual.cliente : "Sem OS em execução";
                  const l2 =
                    q.status === "local" && q.atual?.ci
                      ? "Check-in " + hm(q.atual.ci)
                      : q.atual
                        ? q.atual.cidade && q.atual.cidade !== "—"
                          ? q.atual.cidade
                          : "Em execução"
                        : plural(q.hoje, "OS agendada hoje", "OS agendadas hoje");
                  const p = q.proxima;
                  const l3 = p ? (q.atual ? "Depois: " : "Próxima: ") + "OS " + p.num + " · " + dm(p.agDate) + (p.periodo ? " · " + p.periodo : "") + (p.cidade && p.cidade !== "—" ? " · " + p.cidade : "") : "Sem outras OS agendadas";
                  return (
                    <div key={i} className="pn-eq">
                      <div className="pn-eq-t">
                        <b>{q.nome}</b>
                        <span className={"pill " + st[1]}>{st[0]}</span>
                      </div>
                      <span className="pn-eq-1">{l1}</span>
                      <span className="pn-nota">{l2}</span>
                      <span className="pn-nota">{l3}</span>
                    </div>
                  );
                })
              ) : (
                <span className="pn-vazio">Nenhuma equipe técnica ativa.</span>
              )}
            </div>
          </div>
          <div className="pn-bloco">
            <div className="pn-bt">Tempo médio no local (mês)</div>
            <div className="pn-barras">
              {TIPOS.map((k) => {
                const v = o.tempoLocal[k[0]] || { min: 0, n: 0 };
                return <Barra key={k[0]} lbl={k[1]} val={v.min || 0} max={maxT} txt={v.n ? mins(v.min) : "—"} amarela />;
              })}
            </div>
          </div>
        </Setor>

        <Setor cor="monit" titulo="Monitoramento" sub="contas do Moni e contratos" link="/faturamento/contratos" lt="Contratos" icone={IC.escudo}>
          <div className="pn-tiles dois">
            <Tile lbl="Contas ativas" val={moni ? n(moni.ativas) : "—"} sub={moni ? n(moni.proprias) + " da Angela e da Âncora" : ""} grande />
            <Tile lbl="Empresas no Moni" val={moni ? n(moni.empresas) : "—"} sub="nossas e terceiras" grande />
          </div>
          <div className="pn-bloco">
            <div className="pn-bt">Contas com contrato na Omie</div>
            <div className="pn-medidor" role="img" aria-label={`${pVinc}% das contas ativas com contrato`}>
              <div className="pn-med-barra">
                <i style={{ width: pVinc + "%" }} />
              </div>
              <div className="pn-med-leg">
                <span>
                  <b>{pVinc}%</b> com contrato ({n(vinculadas)})
                </span>
                <span className="vermelho">{moni ? n(moni.semContrato) : "—"} sem contrato</span>
              </div>
            </div>
          </div>
          <div className="pn-tiles dois">
            <Tile lbl="Sem contrato" val={moni ? n(moni.semContrato) : "—"} sub="conta sem contrato na Omie" alerta={!!moni?.semContrato} href="/faturamento/contratos" />
            <Tile lbl="Novas sem contrato" val={moni ? n(moni.novasSemContrato) : "—"} sub="cadastradas nos últimos 30 dias" alerta={!!moni?.novasSemContrato} href="/faturamento/contratos" />
            <Tile lbl="Suspensas" val={moni ? n(moni.suspensas) : "—"} sub="no Moni" href="/monitoramento/contas" />
            <Tile lbl="Tickets do monitoramento" val={n((t.porSetor.find((s) => s.id === "supmon")?.n || 0) + (t.porSetor.find((s) => s.id === "procmon")?.n || 0))} sub="suporte e procedimentos" href="/tickets" />
          </div>
          <span className="pn-nota">
            {moni?.atualizado
              ? "Lista do Moni atualizada em " + new Date(moni.atualizado).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " · automático a cada 15 min."
              : "A lista do Moni ainda não foi sincronizada."}
          </span>
        </Setor>

        <Setor cor="com" titulo="Comercial" sub="orçamentos do mês" link="/comercial/orcamentos" lt="Orçamentos" icone={IC.grafico}>
          <div className="pn-tiles dois">
            <Tile lbl="Valor aprovado" val={brl(c.valorAprovado)} sub={c.mensalAprovado ? "+ " + brl(c.mensalAprovado) + "/mês em serviços" : "no mês"} grande />
            <Tile lbl="Conversão" val={conv + "%"} sub={c.aprovados + " de " + c.salvos + " orçamentos"} grande />
          </div>
          <div className="pn-bloco">
            <div className="pn-bt">Funil do mês</div>
            <div className="pn-funil">
              <div className="pn-f" style={{ width: "100%" }}>
                <span>Salvos</span>
                <b>{n(c.salvos)}</b>
              </div>
              <div className="pn-f" style={{ width: Math.max(38, c.salvos ? (c.enviados / maxC) * 100 : 0) + "%" }}>
                <span>Enviados</span>
                <b>{n(c.enviados)}</b>
              </div>
              <div className="pn-f ap" style={{ width: Math.max(30, c.salvos ? (c.aprovados / maxC) * 100 : 0) + "%" }}>
                <span>Aprovados</span>
                <b>{n(c.aprovados)}</b>
              </div>
            </div>
            <span className="pn-nota">{pEnv}% dos orçamentos salvos foram enviados ao cliente.</span>
          </div>
          <div className="pn-tiles dois">
            <Tile lbl="Levantados pelo técnico" val={n(d.levantamentos)} sub="aguardando o Comercial" alerta={d.levantamentos > 0} href="/comercial/orcamentos" />
            <Tile lbl="Tickets do Comercial" val={n(t.porSetor.find((s) => s.id === "com")?.n || 0)} sub="abertos agora" href="/tickets" />
          </div>
        </Setor>
      </div>

      <div className="pn-setores dois">
        <Setor cor="oper" titulo="Operações" sub="estoque e compras" link="/estoque" lt="Estoque" icone={IC.caixa}>
          <div className="pn-tiles quatro">
            <Tile lbl="Compras atrasadas" val={n(d.compras.atrasadas)} sub={d.compras.atrasadas ? "previsão vencida" : plural(d.compras.aguardando, "pedido aguardando", "pedidos aguardando")} alerta={!!d.compras.atrasadas} href="/operacoes/compras" />
            <Tile lbl="Itens a comprar" val={n(e.aComprar)} sub="nas OS em andamento" alerta={!!e.aComprar} href="/operacoes/compras" />
            <Tile lbl="OS para separar" val={n(e.paraSeparar)} sub="no estoque" />
            <Tile lbl="Conferências" val={n(e.confPend)} sub="aguardando o técnico" />
          </div>
          <span className="pn-nota">
            {n(e.comSaldo)} de {n(e.produtos)} produtos com saldo · {plural(e.comEquipes, "item", "itens")} com as equipes · {plural(e.docsPend, "retirada/devolução pendente", "retiradas/devoluções pendentes")}
          </span>
        </Setor>

        <Setor cor="tick" titulo="Central de tickets" sub={plural(totalSetor, "ticket aberto", "tickets abertos") + " por setor"} link="/tickets" lt="Tickets" icone={IC.ticket}>
          <div className="pn-barras">
            {t.porSetor.map((s) => (
              <Barra key={s.id} lbl={s.nome} val={s.n} max={maxS} txt={s.n} amarela />
            ))}
          </div>
          <div className="pn-tiles dois">
            <Tile lbl="1º atendimento" val={mins(t.primeiroMin)} sub="média da semana" />
            <Tile lbl="Viraram OS" val={t.mes ? Math.round((t.viraramOS / t.mes) * 100) + "%" : "—"} sub={t.mes ? t.viraramOS + " de " + t.mes + " tickets do mês" : "sem tickets no mês"} />
          </div>
        </Setor>
      </div>

      <span className="pn-nota" style={{ textAlign: "right" }}>
        Atualizado às {hm(d.gerado)} · atualiza sozinho a cada minuto
      </span>
    </div>
  );
}

/* ---------- peças do painel ---------- */
const IC = {
  ferramenta: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z",
  escudo: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM9 12l2 2 4-4",
  grafico: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  caixa: "M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10",
  ticket: "M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z",
};

function Hk({ lbl, val, sub, alerta, href }: { lbl: string; val: ReactNode; sub: ReactNode; alerta?: boolean; href: string }) {
  return (
    <a className={"pn-hk" + (alerta ? " alerta" : "")} href={href} data-link="">
      <span className="pn-hk-l">{lbl}</span>
      <span className="pn-hk-v">{val}</span>
      <span className="pn-hk-s">{sub}</span>
    </a>
  );
}

function Tile({ lbl, val, sub, alerta, grande, href }: { lbl: string; val: ReactNode; sub?: ReactNode; alerta?: boolean; grande?: boolean; href?: string }) {
  const corpo = (
    <>
      <span className="pn-t-l">{lbl}</span>
      <span className={"pn-t-v" + (grande ? " g" : "")}>{val}</span>
      {sub ? <span className="pn-t-s">{sub}</span> : null}
    </>
  );
  return href ? (
    <a className={"pn-tile" + (alerta ? " alerta" : "")} href={href} data-link="">
      {corpo}
    </a>
  ) : (
    <div className={"pn-tile" + (alerta ? " alerta" : "")}>{corpo}</div>
  );
}

function Setor({ cor, titulo, sub, link, lt, icone, children }: { cor: string; titulo: string; sub: string; link: string; lt: string; icone: string; children: ReactNode }) {
  return (
    <section className={"pn-setor s-" + cor}>
      <header className="pn-sh">
        <span className="pn-si" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={icone} />
          </svg>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2>{titulo}</h2>
          <span>{sub}</span>
        </div>
        <a href={link} data-link="">
          {lt} →
        </a>
      </header>
      <div className="pn-sc">{children}</div>
    </section>
  );
}

const CSS_PAINEL = `
.pn{display:flex;flex-direction:column;gap:18px}
.pn a{text-decoration:none;color:inherit}
.pn-hero{background:#141414;color:#fff;border-radius:18px;padding:20px 22px 22px;border-bottom:5px solid #FFD200;position:relative;overflow:hidden}
.pn-hero:before{content:"";position:absolute;right:-80px;top:-120px;width:340px;height:340px;border-radius:50%;background:radial-gradient(circle,#FFD20026,transparent 70%)}
.pn-hero-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;position:relative}
.pn-k{font:700 11.5px Inter,sans-serif;letter-spacing:.7px;text-transform:uppercase;color:#FFD200}
.pn-data{font:800 26px 'Barlow Semi Condensed',sans-serif;text-transform:uppercase;line-height:1.1;margin-top:2px}
.pn-att-badge{font:700 13px Inter,sans-serif;padding:8px 14px;border-radius:999px;background:#ffffff14;color:#d6d6cf}
.pn-att-badge.on{background:#B3261E;color:#fff}
.pn-hero-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-top:16px;position:relative}
.pn-hk{display:flex;flex-direction:column;gap:4px;background:#ffffff10;border-radius:14px;padding:14px 16px;box-shadow:inset 0 0 0 1px #ffffff14;transition:background .15s}
.pn-hk:hover{background:#ffffff1c}.pn-hk:focus-visible{outline:2px solid #FFD200;outline-offset:2px}
.pn-hk-l{font:600 11.5px Inter,sans-serif;letter-spacing:.5px;text-transform:uppercase;color:#bdbdb5}
.pn-hk-v{font:800 40px 'Barlow Semi Condensed',sans-serif;line-height:1;color:#FFD200;font-variant-numeric:tabular-nums}
.pn-hk-s{font:500 12px Inter,sans-serif;color:#d6d6cf}
.pn-hk.alerta{box-shadow:inset 0 0 0 2px #FF6B5E}.pn-hk.alerta .pn-hk-v{color:#FF8A7E}
.pn-atencao{background:#fff;border-radius:16px;padding:16px 18px;box-shadow:0 0 0 1px #0000000f;border-left:6px solid #B3261E}
.pn-h{margin:0 0 10px;font:800 18px 'Barlow Semi Condensed',sans-serif;text-transform:uppercase}
.pn-att-lista{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px}
.pn-att{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:10px;background:#F6F6F2;border-left:4px solid #1D3F6E}
.pn-att:hover{background:#FFFBEA}.pn-att b{font:600 13.5px Inter,sans-serif}.pn-att span{font:500 12px Inter,sans-serif;color:#4A4A4A}
.pn-att.c-red{border-left-color:#B3261E}.pn-att.c-yel{border-left-color:#E0A800}
.pn-mais{align-self:center;justify-self:start;font:700 13px Inter,sans-serif;color:#141414;background:#FFD200;border:0;border-radius:9px;min-height:40px;padding:0 16px;cursor:pointer}
.pn-mais:hover{background:#F2C500}.pn-mais:focus-visible,.pn-att-tipo:focus-visible{outline:2px solid #141414;outline-offset:2px}
.pn-menos{margin-top:10px;background:#fff;box-shadow:inset 0 0 0 1.5px #C9C9C2}.pn-menos:hover{background:#F6F6F2}
.pn-att-tipos{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}
.pn-att-tipo{font:600 12.5px Inter,sans-serif;min-height:34px;padding:0 12px;border-radius:17px;border:1.5px solid #D6D6CF;background:#fff;color:#141414;cursor:pointer}
.pn-att-tipo b{font-weight:800;margin-left:4px}
.pn-att-tipo[aria-pressed=true]{background:#141414;border-color:#141414;color:#FFD200}
.pn-setores{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:18px;align-items:start}
.pn-setor{background:#fff;border-radius:18px;box-shadow:0 0 0 1px #0000000f,0 6px 20px #0000000a;overflow:hidden;display:flex;flex-direction:column}
.pn-sh{display:flex;align-items:center;gap:12px;padding:14px 18px;color:#fff}
.pn-sh h2{margin:0;font:800 20px 'Barlow Semi Condensed',sans-serif;text-transform:uppercase;letter-spacing:.3px;line-height:1.05}
.pn-sh span{font:500 12px Inter,sans-serif;opacity:.85}
.pn-sh a{font:700 12.5px Inter,sans-serif;padding:7px 12px;border-radius:999px;background:#ffffff26;white-space:nowrap}
.pn-sh a:hover{background:#ffffff40}.pn-sh a:focus-visible{outline:2px solid #fff}
.pn-si{width:38px;height:38px;border-radius:11px;background:#ffffff26;display:flex;align-items:center;justify-content:center;flex:none}
.s-assist .pn-sh{background:#FFD200;color:#141414}.s-assist .pn-si,.s-assist .pn-sh a{background:#14141414}.s-assist .pn-sh a:hover{background:#14141426}
.s-monit .pn-sh{background:#1D3F6E}.s-com .pn-sh{background:#1E6B34}.s-oper .pn-sh{background:#6B4A12}.s-tick .pn-sh{background:#141414}
.s-assist{--cor:#141414;--tint:#FFF8D6}.s-monit{--cor:#1D3F6E;--tint:#E8EFF9}.s-com{--cor:#1E6B34;--tint:#E6F3E9}.s-oper{--cor:#6B4A12;--tint:#F7EEDD}.s-tick{--cor:#141414;--tint:#F1F1EC}
.pn-sc{padding:16px 18px 18px;display:flex;flex-direction:column;gap:16px}
.pn-bloco{display:flex;flex-direction:column;gap:8px}
.pn-bt{display:flex;justify-content:space-between;align-items:baseline;font:700 12px Inter,sans-serif;letter-spacing:.5px;text-transform:uppercase;color:#3D3D3D}
.pn-nota{font:500 12px Inter,sans-serif;color:#5A5A5A}
.pn-vazio{font:500 13px Inter,sans-serif;color:#5A5A5A}
.pn-fluxo{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.pn-etapa{display:flex;flex-direction:column;gap:4px;padding:9px 10px;border-radius:10px;background:#F6F6F2;min-width:0}
.pn-etapa b{font:800 26px 'Barlow Semi Condensed',sans-serif;line-height:1;color:#9a9a94}
.pn-etapa span{font:600 11px Inter,sans-serif;color:#4A4A4A;line-height:1.2}
.pn-etapa.tem{background:#FFF6CC}.pn-etapa.tem b{color:#141414}
.pn-etapa.parada{box-shadow:inset 0 0 0 2px #B3261E}
.pn-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.pn-tiles.dois{grid-template-columns:repeat(2,minmax(0,1fr))}
.pn-tiles.quatro{grid-template-columns:repeat(2,minmax(0,1fr))}
@media (min-width:1600px){.pn-tiles.quatro{grid-template-columns:repeat(4,minmax(0,1fr))}}
.pn-tile{display:flex;flex-direction:column;gap:3px;padding:12px 14px;border-radius:12px;background:var(--tint);border-left:4px solid var(--cor);min-width:0}
a.pn-tile:hover{filter:brightness(.97)}a.pn-tile:focus-visible{outline:2px solid #141414;outline-offset:2px}
.pn-t-l{font:700 11px Inter,sans-serif;letter-spacing:.4px;text-transform:uppercase;color:#3D3D3D}
.pn-t-v{font:800 26px 'Barlow Semi Condensed',sans-serif;line-height:1.05;color:#141414;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.pn-t-v.g{font-size:32px}
.pn-t-s{font:500 11.5px Inter,sans-serif;color:#4A4A4A}
.pn-tile.alerta{background:#FDECEA;border-left-color:#B3261E}.pn-tile.alerta .pn-t-v{color:#B3261E}
.pn-equipes{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px}
.pn-eq{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border-radius:10px;background:#F6F6F2}
.pn-eq-t{display:flex;justify-content:space-between;align-items:center;gap:6px}.pn-eq-t b{font:700 14px Inter,sans-serif}
.pn-eq-1{font:600 12.5px Inter,sans-serif}
.pn-barras{display:grid;grid-template-columns:minmax(110px,150px) minmax(0,1fr) auto;gap:9px 12px;align-items:center}
.pn-medidor{display:flex;flex-direction:column;gap:6px}
.pn-med-barra{height:16px;border-radius:999px;background:#FDE2E1;overflow:hidden}
.pn-med-barra i{display:block;height:100%;background:linear-gradient(90deg,#1D3F6E,#3C6FB0);border-radius:999px}
.pn-med-leg{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font:500 12.5px Inter,sans-serif;color:#3D3D3D}
.pn-med-leg b{font:800 18px 'Barlow Semi Condensed',sans-serif;color:#1D3F6E}
.pn-med-leg .vermelho{color:#B3261E;font-weight:700}
.pn-funil{display:flex;flex-direction:column;gap:6px;align-items:center}
.pn-f{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 14px;border-radius:10px;background:#E6F3E9;color:#1E5A2D;font:600 13px Inter,sans-serif;min-width:150px}
.pn-f b{font:800 22px 'Barlow Semi Condensed',sans-serif}
.pn-f.ap{background:#1E6B34;color:#fff}
.pn-setores.dois{grid-template-columns:repeat(auto-fit,minmax(420px,1fr))}
/* telas médias (2 colunas): Assistência ocupa a coluna da esquerda; Monitoramento e Comercial empilham à direita */
@media (min-width:1150px) and (max-width:1499px){.pn-setores:not(.dois){grid-template-columns:repeat(2,minmax(0,1fr))}.pn-setores:not(.dois) .s-assist{grid-row:span 2}}
@media (max-width:700px){.pn-setores,.pn-setores.dois{grid-template-columns:1fr}.pn-fluxo{grid-template-columns:repeat(2,minmax(0,1fr))}.pn-tiles{grid-template-columns:1fr 1fr}.pn-hk-v{font-size:32px}}
`;
