/**
 * SGO Âncora — Cadastros › Colaboradores.
 *
 * O banco de colaboradores do SGO vem do Omie: quem tem a tag Funcionário ou Freelancer em
 * qualquer uma das 3 empresas. O pessoal cadastra lá, põe a tag e aqui é só sincronizar.
 * Servidor: GET /api/postos-servico/colaboradores; sincronização: /api/cadastros/sync-omie.
 */
import { useEffect, useMemo, useState } from "react";

import { apiDc } from "@/sgo/lib/dc";

type Colab = {
  id: number;
  nome: string;
  vinculo: string;
  empresas: string[];
  documento: string;
  cidade: string;
  telefone: string;
  ativo: boolean;
  ativoOmie: boolean;
  emAtividade: boolean;
  funcaoPrincipal: number | null;
  funcoesSec: number[];
  obs: string;
  contatos: Contato[];
  alteradoPor: string;
  alteradoEm: string;
  postos: string[];
};
type Contato = { nome: string; relacao: string; telefone: string; telefone2: string; obs: string };
const CONTATO_VAZIO: Contato = { nome: "", relacao: "", telefone: "", telefone2: "", obs: "" };
type Dados = { itens: Colab[]; funcoes: { id: number; nome: string; hora?: string }[]; podeEditar: boolean; sincronizadoEm: number | null; podeSincronizar: boolean };

function norm(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
function cpf(d: string) {
  return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : d;
}
function fone(d: string) {
  const x = d.replace(/\D/g, "");
  if (x.length === 11) return "(" + x.slice(0, 2) + ") " + x.slice(2, 7) + "-" + x.slice(7);
  if (x.length === 10) return "(" + x.slice(0, 2) + ") " + x.slice(2, 6) + "-" + x.slice(6);
  return d;
}

export function Colaboradores() {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [q, setQ] = useState("");
  const [vinculo, setVinculo] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [situacao, setSituacao] = useState("ativos");
  const [atividade, setAtividade] = useState("");
  const [pag, setPag] = useState(1);
  const [porPag, setPorPag] = useState(20);
  const [ficha, setFicha] = useState<Colab | null>(null);
  const nomeFuncao = (id: number | null) => d?.funcoes.find((f) => f.id === id)?.nome || (id ? "função #" + id : "");
  const [sync, setSync] = useState<{ pct: number; etapa: string } | null>(null);

  async function carregar() {
    const r = await apiDc("GET", "/api/postos-servico/colaboradores");
    if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível abrir os colaboradores."));
    setD(r as unknown as Dados);
  }
  useEffect(() => {
    void carregar().catch((e: Error) => setErro(e.message));
  }, []);

  async function sincronizar() {
    setErro("");
    setAviso("");
    setSync({ pct: 0, etapa: "Iniciando" });
    const timer = window.setInterval(() => {
      void apiDc("GET", "/api/cadastros/sync-omie/progresso?tipo=clientes").then((p) => {
        if (p.__status === 200 && p.ativo) setSync({ pct: Number(p.pct) || 0, etapa: String(p.etapa || "") });
      });
    }, 1500);
    try {
      const r = await apiDc("POST", "/api/cadastros/sync-omie", { tipo: "clientes" });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível sincronizar com o Omie."));
      const erros = (r.erros as string[] | undefined) || [];
      await carregar();
      setAviso("Sincronizado com o Omie." + (erros.length ? " Avisos: " + erros.join(" · ") : ""));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível sincronizar com o Omie.");
    } finally {
      window.clearInterval(timer);
      setSync(null);
    }
  }

  const empresas = useMemo(
    () => [...new Set((d?.itens || []).flatMap((c) => c.empresas.map((e) => e.replace(/ \(inativo\)$/, ""))))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [d],
  );
  const lista = useMemo(() => {
    const t = norm(q.trim());
    const dig = q.replace(/\D/g, "");
    return (d?.itens || []).filter(
      (c) =>
        (situacao === "todos" || (situacao === "ativos" ? c.ativoOmie : !c.ativoOmie)) &&
        (!atividade || (atividade === "sim" ? c.emAtividade : !c.emAtividade)) &&
        (!vinculo || c.vinculo.includes(vinculo)) &&
        (!empresa || c.empresas.some((e) => e.startsWith(empresa))) &&
        (!t || norm(c.nome).includes(t) || norm(c.cidade).includes(t) || (dig.length >= 3 && (c.documento.includes(dig) || c.telefone.includes(dig)))),
    );
  }, [d, q, vinculo, empresa, situacao, atividade]);

  const ativos = (d?.itens || []).filter((c) => c.ativoOmie);
  const emAtiv = (d?.itens || []).filter((c) => c.emAtividade && c.ativoOmie);
  const totalPags = Math.max(1, Math.ceil(lista.length / porPag));
  const pagAtual = Math.min(pag, totalPags);
  const ini = (pagAtual - 1) * porPag;
  const pagItens = lista.slice(ini, ini + porPag);

  useEffect(() => {
    setPag(1);
  }, [q, vinculo, empresa, situacao, atividade, porPag]);

  async function excel() {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(
      lista.map((c) => ({
        Nome: c.nome,
        CPF: cpf(c.documento),
        Vínculo: c.vinculo,
        Empresas: c.empresas.join(", "),
        Telefone: fone(c.telefone),
        Cidade: c.cidade,
        Situação: c.ativoOmie ? "Ativo" : "Inativo",
        "Em atividade": c.emAtividade ? "sim" : "não",
        "Função principal": nomeFuncao(c.funcaoPrincipal),
        "Funções secundárias": c.funcoesSec.map(nomeFuncao).join(", "),
        "Postos de serviço": c.postos.join(" | "),
        ...Object.fromEntries(
          [0, 1, 2].map((i) => {
            const k = c.contatos?.[i];
            return [`${i + 1}º contato`, k ? [k.nome, k.relacao && "(" + k.relacao + ")", [k.telefone, k.telefone2].filter(Boolean).join(" / ")].filter(Boolean).join(" ") : ""];
          }),
        ),
      })),
    );
    ws["!cols"] = [{ wch: 38 }, { wch: 16 }, { wch: 22 }, { wch: 28 }, { wch: 18 }, { wch: 22 }, { wch: 10 }, { wch: 60 }, { wch: 40 }, { wch: 40 }, { wch: 40 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Colaboradores");
    XLSX.writeFile(wb, "Colaboradores.xlsx");
  }

  return (
    <div className="tela-os ck-pagina ps-pagina">
      <header className="ck-topo">
        <div>
          <div className="ck-kicker">Cadastros</div>
          <h1>Colaboradores</h1>
          <p>
            Funcionários e freelancers das 3 empresas, direto do Omie. Para incluir alguém, cadastre no Omie com a tag <b>Funcionário</b> ou <b>Freelancer</b> e
            sincronize aqui. Clique no nome para marcar quem está <b>em atividade</b> e as funções que exerce: só quem está em atividade entra nas escalas dos postos.
          </p>
        </div>
      </header>
      {erro ? (
        <div className="os-erro" role="alert">
          {erro}{" "}
          <button type="button" className="ps-link" onClick={() => setErro("")}>Fechar</button>
        </div>
      ) : null}
      {aviso ? <div className="ps-ok" role="status">{aviso}</div> : null}

      <div className="ps-barra">
        <div className="ps-campo">
          <label className="flabel" htmlFor="cl-q">Buscar</label>
          <input id="cl-q" className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, CPF, telefone ou cidade" />
        </div>
        <div className="ps-campo ps-campo-curto">
          <label className="flabel" htmlFor="cl-vin">Vínculo</label>
          <select id="cl-vin" className="field" value={vinculo} onChange={(e) => setVinculo(e.target.value)}>
            <option value="">Todos</option>
            <option value="Funcionário">Funcionário</option>
            <option value="Freelancer">Freelancer</option>
          </select>
        </div>
        <div className="ps-campo ps-campo-curto">
          <label className="flabel" htmlFor="cl-emp">Empresa</label>
          <select id="cl-emp" className="field" value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
            <option value="">Todas</option>
            {empresas.map((e) => (
              <option key={e} value={e}>{e}</option>
            ))}
          </select>
        </div>
        <div className="ps-campo ps-campo-curto">
          <label className="flabel" htmlFor="cl-atv">Em atividade</label>
          <select id="cl-atv" className="field" value={atividade} onChange={(e) => setAtividade(e.target.value)}>
            <option value="">Todos</option>
            <option value="sim">Em atividade</option>
            <option value="nao">Fora de atividade</option>
          </select>
        </div>
        <div className="ps-campo ps-campo-curto">
          <label className="flabel" htmlFor="cl-sit">Situação no Omie</label>
          <select id="cl-sit" className="field" value={situacao} onChange={(e) => setSituacao(e.target.value)}>
            <option value="ativos">Ativos</option>
            <option value="inativos">Inativos</option>
            <option value="todos">Todos</option>
          </select>
        </div>
        <div className="ps-acoes">
          <button type="button" className="btn-ghost" disabled={!lista.length} onClick={() => void excel().catch((e: Error) => setErro("Não foi possível gerar o Excel: " + e.message))}>
            Exportar Excel
          </button>
          {d?.podeSincronizar ? (
            <button type="button" className="btn-dark" disabled={!!sync} onClick={() => void sincronizar()}>
              {sync ? "Sincronizando… " + sync.pct + "%" : "Sincronizar com o Omie"}
            </button>
          ) : null}
        </div>
      </div>
      {sync ? <p className="os-mute" role="status">{sync.etapa}. Pode levar alguns minutos (traz todos os cadastros das 3 empresas).</p> : null}

      {!d ? (
        !erro ? <p className="os-mute">Carregando…</p> : null
      ) : (
        <>
          <div className="ps-kpis">
            <div className="ps-kpi ps-kpi-dark"><span>Em atividade</span><b>{emAtiv.length}</b><small>disponíveis para as escalas</small></div>
            <div className="ps-kpi"><span>Cadastros ativos no Omie</span><b>{ativos.length}</b><small>{ativos.filter((c) => c.vinculo.includes("Funcionário")).length} funcionários · {ativos.filter((c) => c.vinculo.includes("Freelancer")).length} freelancers</small></div>
            <div className="ps-kpi"><span>Em postos de serviço</span><b>{ativos.filter((c) => c.postos.length).length}</b><small>em alguma equipe de posto</small></div>
            <div className={"ps-kpi" + (emAtiv.some((c) => !c.funcaoPrincipal) ? " ps-kpi-late" : "")}><span>Sem função principal</span><b>{emAtiv.filter((c) => !c.funcaoPrincipal).length}</b><small>em atividade sem função</small></div>
          </div>

          <section className="ck-card">
            <div className="ps-head">
              <h2>{lista.length === 1 ? "1 colaborador" : lista.length + " colaboradores"}</h2>
              <span className="os-mute">
                {d.sincronizadoEm ? "Última sincronização com o Omie: " + new Date(d.sincronizadoEm).toLocaleString("pt-BR") : "Ainda não sincronizado com o Omie."}
              </span>
            </div>
            {!d.itens.length ? (
              <p className="os-mute">
                Nenhum colaborador ainda. Clique em <b>Sincronizar com o Omie</b> para trazer quem tem a tag Funcionário ou Freelancer nas 3 empresas.
              </p>
            ) : !lista.length ? (
              <p className="os-mute">Ninguém com esses filtros.</p>
            ) : (
              <div className="ps-tabela" role="table" aria-label="Colaboradores">
                <div className="ps-tr ps-th ps-tr-col" role="row">
                  <span role="columnheader">Nome</span>
                  <span role="columnheader">Atividade · funções</span>
                  <span role="columnheader">Vínculo · empresa</span>
                  <span role="columnheader">Telefone</span>
                  <span role="columnheader">Cidade</span>
                  <span role="columnheader">Postos de serviço</span>
                </div>
                {pagItens.map((c) => (
                  <div key={c.id} className={"ps-tr ps-tr-col" + (c.ativo ? "" : " ps-inativo")} role="row">
                    <span role="cell">
                      <button type="button" className="ps-nome-link" onClick={() => setFicha(c)}>{c.nome}</button>
                      {!c.ativoOmie ? <span className="chip chip-warn">inativo no Omie</span> : null}
                      {c.documento ? <span className="os-mute ps-bloco">CPF {cpf(c.documento)}</span> : null}
                    </span>
                    <span role="cell">
                      {c.emAtividade ? <span className="chip chip-ok">em atividade</span> : <span className="os-mute">fora de atividade</span>}
                      {c.funcaoPrincipal ? <span className="ps-bloco"><b>{nomeFuncao(c.funcaoPrincipal)}</b></span> : null}
                      {c.funcoesSec.length ? <span className="os-mute ps-bloco">também: {c.funcoesSec.map(nomeFuncao).join(", ")}</span> : null}
                    </span>
                    <span role="cell">
                      {c.vinculo || "—"}
                      <span className="os-mute ps-bloco">{c.empresas.join(", ")}</span>
                    </span>
                    <span role="cell">{c.telefone ? fone(c.telefone) : <span className="os-mute">—</span>}</span>
                    <span role="cell">{c.cidade || <span className="os-mute">—</span>}</span>
                    <span role="cell">
                      {c.postos.length ? c.postos.map((p) => <span key={p} className="ps-bloco">{p}</span>) : <span className="os-mute">—</span>}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {lista.length > 0 ? (
              <div className="ps-paginacao">
                <span className="os-mute">
                  Mostrando <b>{ini + 1}–{Math.min(ini + porPag, lista.length)}</b> de <b>{lista.length}</b>
                </span>
                <div className="ps-pag-controles">
                  <label className="ps-pag-pp">
                    <span>Por página</span>
                    <select
                      className="field"
                      value={porPag}
                      aria-label="Itens por página"
                      onChange={(e) => setPorPag(Number(e.target.value) || 20)}
                    >
                      {[10, 20, 50, 100].map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  <div className="ps-pag-nav">
                    <button
                      type="button"
                      className="btn-ghost ps-pag-btn"
                      disabled={pagAtual <= 1}
                      onClick={() => {
                        setPag((p) => Math.max(1, p - 1));
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                    >
                      ← Anterior
                    </button>
                    <span className="ps-pag-ind">
                      Página <b>{pagAtual}</b> de <b>{totalPags}</b>
                    </span>
                    <button
                      type="button"
                      className="btn-ghost ps-pag-btn"
                      disabled={pagAtual >= totalPags}
                      onClick={() => {
                        setPag((p) => Math.min(totalPags, p + 1));
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                    >
                      Próxima →
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
          {ficha ? (
            <Ficha
              colab={ficha}
              funcoes={d.funcoes}
              podeEditar={d.podeEditar}
              onFechar={() => setFicha(null)}
              onSalvo={(msg) => {
                setFicha(null);
                setAviso(msg);
                void carregar().catch((e: Error) => setErro(e.message));
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

/** Ficha do colaborador: em atividade, função principal e funções secundárias. */
function Ficha(props: {
  colab: Colab;
  funcoes: { id: number; nome: string; hora?: string }[];
  podeEditar: boolean;
  onFechar: () => void;
  onSalvo: (msg: string) => void;
}) {
  const c = props.colab;
  const [emAtividade, setEmAtividade] = useState(c.emAtividade);
  const [principal, setPrincipal] = useState<number | null>(c.funcaoPrincipal);
  const [sec, setSec] = useState<number[]>(c.funcoesSec);
  const [obs, setObs] = useState(c.obs);
  const [aba, setAba] = useState<"atividade" | "contatos">("atividade");
  const [contatos, setContatos] = useState<Contato[]>(() => [0, 1, 2].map((i) => ({ ...CONTATO_VAZIO, ...(c.contatos?.[i] || {}) })));
  const [erro, setErro] = useState("");
  const mudaContato = (i: number, campo: keyof Contato, v: string) =>
    setContatos((xs) => xs.map((x, j) => (j === i ? { ...x, [campo]: v } : x)));
  const [salvando, setSalvando] = useState(false);
  const ed = props.podeEditar;

  async function salvar() {
    if (emAtividade && !principal) {
      setAba("atividade");
      return setErro("Escolha a função principal.");
    }
    for (const [i, k] of contatos.entries()) {
      const algo = Object.values(k).some((v) => v.trim());
      if (algo && !k.nome.trim()) { setAba("contatos"); return setErro(`Informe o nome do ${i + 1}º contato.`); }
      if (algo && !k.telefone.trim() && !k.telefone2.trim()) { setAba("contatos"); return setErro(`Informe o telefone do ${i + 1}º contato.`); }
    }
    setSalvando(true);
    setErro("");
    try {
      const r = await apiDc("PUT", "/api/postos-servico/colaboradores/" + c.id, { emAtividade, funcaoPrincipal: principal, funcoesSec: sec, obs, contatos });
      if (r.__status !== 200) throw new Error(String(r.erro || "Não foi possível salvar."));
      props.onSalvo(c.nome + (emAtividade ? " em atividade." : " fora de atividade."));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="hist-modal" role="presentation" onClick={props.onFechar}>
      <div className="hist-janela ps-janela" role="dialog" aria-modal="true" aria-labelledby="cl-tt" onClick={(e) => e.stopPropagation()}>
        <header className="hist-topo">
          <div>
            <h2 id="cl-tt">{c.nome}</h2>
            <p>{[c.vinculo, c.empresas.join(", ")].filter(Boolean).join(" · ")}</p>
          </div>
          <button type="button" className="x-btn" aria-label="Fechar" onClick={props.onFechar}>×</button>
        </header>
        <div className="hist-corpo">
          <div className="ps-fatos">
            <span><small>CPF</small><b>{c.documento ? cpf(c.documento) : "—"}</b></span>
            <span><small>Telefone</small><b>{c.telefone ? fone(c.telefone) : "—"}</b></span>
            <span><small>Cidade</small><b>{c.cidade || "—"}</b></span>
            <span><small>No Omie</small><b>{c.ativoOmie ? "ativo" : "inativo"}</b></span>
          </div>
          {!c.ativoOmie ? <p className="os-mute">Inativo no Omie em todas as empresas: mesmo marcado em atividade, não aparece nas escalas até ser reativado lá.</p> : null}
          <div className="ps-seg" role="tablist" aria-label="Ficha do colaborador">
            <button type="button" role="tab" aria-selected={aba === "atividade"} className={aba === "atividade" ? "on" : ""} onClick={() => setAba("atividade")}>Atividade e funções</button>
            <button type="button" role="tab" aria-selected={aba === "contatos"} className={aba === "contatos" ? "on" : ""} onClick={() => setAba("contatos")}>
              Contatos{contatos.filter((k) => k.nome.trim()).length ? ` (${contatos.filter((k) => k.nome.trim()).length})` : ""}
            </button>
          </div>
          {aba === "contatos" ? (
            <>
              <p className="os-mute">Pessoas para avisar ou procurar quando precisar (ex.: emergência, falta sem aviso). Fica só no SGO, não vai para o Omie.</p>
              {contatos.map((k, i) => (
                <fieldset key={i} className="ps-contato">
                  <legend>{i + 1}º contato</legend>
                  <div className="ps-contato-grade">
                    <div className="ps-campo">
                      <label className="flabel" htmlFor={`cl-cn${i}`}>Nome</label>
                      <input id={`cl-cn${i}`} className="field" maxLength={120} disabled={!ed} value={k.nome} onChange={(e) => mudaContato(i, "nome", e.target.value)} />
                    </div>
                    <div className="ps-campo">
                      <label className="flabel" htmlFor={`cl-cr${i}`}>Parentesco / relação</label>
                      <input id={`cl-cr${i}`} className="field" maxLength={60} disabled={!ed} value={k.relacao} onChange={(e) => mudaContato(i, "relacao", e.target.value)} placeholder="Ex.: esposa, mãe, vizinho" />
                    </div>
                    <div className="ps-campo">
                      <label className="flabel" htmlFor={`cl-ct${i}`}>Telefone</label>
                      <input id={`cl-ct${i}`} className="field" inputMode="tel" maxLength={30} disabled={!ed} value={k.telefone} onChange={(e) => mudaContato(i, "telefone", e.target.value)} placeholder="(00) 00000-0000" />
                    </div>
                    <div className="ps-campo">
                      <label className="flabel" htmlFor={`cl-cu${i}`}>Outro telefone</label>
                      <input id={`cl-cu${i}`} className="field" inputMode="tel" maxLength={30} disabled={!ed} value={k.telefone2} onChange={(e) => mudaContato(i, "telefone2", e.target.value)} />
                    </div>
                    <div className="ps-campo ps-contato-obs">
                      <label className="flabel" htmlFor={`cl-co${i}`}>Observação</label>
                      <input id={`cl-co${i}`} className="field" maxLength={300} disabled={!ed} value={k.obs} onChange={(e) => mudaContato(i, "obs", e.target.value)} placeholder="Ex.: ligar só depois das 18h" />
                    </div>
                  </div>
                  {ed && Object.values(k).some((v) => v) ? (
                    <button type="button" className="btn-ghost ps-contato-limpar" onClick={() => setContatos((xs) => xs.map((x, j) => (j === i ? { ...CONTATO_VAZIO } : x)))}>Limpar</button>
                  ) : null}
                </fieldset>
              ))}
            </>
          ) : (
          <>
          <label className="ps-check ps-check-grande">
            <input type="checkbox" checked={emAtividade} disabled={!ed} onChange={(e) => setEmAtividade(e.target.checked)} /> Funcionário em atividade
          </label>
          <p className="os-mute">Em atividade = trabalha nos nossos postos de serviço hoje. Só quem está em atividade aparece para montar equipes e registrar trocas.</p>
          <div className="ps-campo">
            <label className="flabel" htmlFor="cl-fp">Função principal</label>
            <select
              id="cl-fp"
              className="field"
              disabled={!ed}
              value={principal ?? ""}
              onChange={(e) => {
                const v = Number(e.target.value) || null;
                setPrincipal(v);
                setSec((x) => x.filter((y) => y !== v));
              }}
            >
              <option value="">— escolha —</option>
              {props.funcoes.map((f) => (
                <option key={f.id} value={f.id}>{f.nome}{f.hora ? " (" + f.hora + ")" : ""}</option>
              ))}
            </select>
          </div>
          <div className="ps-campo">
            <span className="flabel">Funções secundárias (também pode exercer)</span>
            <div className="ps-checks">
              {props.funcoes.filter((f) => f.id !== principal).map((f) => (
                <label key={f.id} className="ps-check">
                  <input
                    type="checkbox"
                    disabled={!ed}
                    checked={sec.includes(f.id)}
                    onChange={(e) => setSec((x) => (e.target.checked ? [...x, f.id] : x.filter((y) => y !== f.id)))}
                  />{" "}
                  {f.nome}{f.hora ? " (" + f.hora + ")" : ""}
                </label>
              ))}
            </div>
            {!props.funcoes.length ? (
              <span className="os-mute">
                Nenhuma função cadastrada. Cadastre em <a href="/postos-servico/postos">Postos de Serviço › Postos e funções</a>.
              </span>
            ) : null}
          </div>
          <div className="ps-campo">
            <label className="flabel" htmlFor="cl-obs">Observação</label>
            <input id="cl-obs" className="field" maxLength={1000} disabled={!ed} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: só cobre no período noturno" />
          </div>
          {c.postos.length ? (
            <div className="ps-campo">
              <span className="flabel">Postos de serviço</span>
              {c.postos.map((p) => <span key={p} className="ps-bloco">{p}</span>)}
            </div>
          ) : null}
          </>
          )}
          {c.alteradoPor ? <p className="os-mute">Última alteração: {c.alteradoPor}{c.alteradoEm ? " · " + c.alteradoEm : ""}</p> : null}
          {erro ? <div className="os-erro" role="alert">{erro}</div> : null}
        </div>
        <footer className="ps-pe">
          <button type="button" className="btn-ghost" onClick={props.onFechar}>{ed ? "Cancelar" : "Fechar"}</button>
          {ed ? (
            <button type="button" className="btn-dark" disabled={salvando} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar"}</button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
