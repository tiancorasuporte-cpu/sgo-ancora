import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";

import estilo from "@/sgo/telas/login/estilo.css?url";

/** SGO Âncora — tela de entrada. */
export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [{ title: "Entrar · SGO Âncora" }],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@600;700;800&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap",
      },
      { rel: "stylesheet", href: estilo },
    ],
  }),
  component: Login,
});

/** Duração da tela de entrada (logo + porcentagem) depois do login aceito. */
const CARGA_MS = 1500;

/** Vitrine do painel da marca: um módulo do sistema por vez. */
const OPS_MS = 3600;
const OPS_SLIDES = [
  { area: "Assistência", titulo: "Ordens de serviço", texto: "Abertura, histórico e checklists de cada atendimento." },
  { area: "Campo", titulo: "Agenda das equipes", texto: "Visitas e preventivas distribuídas por equipe." },
  { area: "Comercial", titulo: "Leads e orçamentos", texto: "CRM, tabela de preços e comissões." },
  { area: "Faturamento", titulo: "Contratos e cobrança", texto: "Vencimentos, notas fiscais e boletos." },
  { area: "Monitoramento", titulo: "Painel de contas", texto: "Contas monitoradas num só painel." },
  { area: "Operações", titulo: "Estoque e compras", texto: "Movimentações, frota e uniformes." },
  { area: "Atendimento", titulo: "Conversas e tickets", texto: "Mensagens, chamados e VoIP." },
] as const;

function Login() {
  const [login, setLogin] = useState("");
  const [senha, setSenha] = useState("");
  const [ver, setVer] = useState(false);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [passo, setPasso] = useState(0);
  /** Porcentagem da tela de entrada; null = ainda não logou. */
  const [carga, setCarga] = useState<number | null>(null);
  const cargaTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const t = setInterval(() => setPasso((p) => (p + 1) % OPS_SLIDES.length), OPS_MS);
    return () => clearInterval(t);
  }, []);

  useEffect(
    () => () => {
      if (cargaTimer.current) clearInterval(cargaTimer.current);
    },
    [],
  );

  /** Login aceito: mostra a logo com a porcentagem e só então abre o destino. */
  const abrirSistema = (destino: string) => {
    const dur = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 300 : CARGA_MS;
    const t0 = Date.now();
    setCarga(0);
    // setInterval (e não requestAnimationFrame) para não travar se a aba ficar em segundo plano.
    cargaTimer.current = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / dur);
      setCarga(Math.round((1 - (1 - p) * (1 - p)) * 100));
      if (p < 1) return;
      if (cargaTimer.current) clearInterval(cargaTimer.current);
      cargaTimer.current = null;
      setTimeout(() => location.replace(destino), 160);
    }, 30);
  };

  const entrar = (e: FormEvent) => {
    e.preventDefault();
    setErro("");
    const l = login.trim();
    if (!l || !senha) {
      setErro("Informe usuário e senha.");
      return;
    }
    setEnviando(true);
    fetch("/api/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-sgo": "1" },
      body: JSON.stringify({ login: l, senha }),
    })
      .then((r) => r.json().then((d: { erro?: string; destino?: string | null }) => ({ ok: r.ok, d })))
      .then((r) => {
        if (!r.ok) throw new Error(r.d.erro || "Não foi possível entrar.");
        if (r.d.destino) {
          abrirSistema(r.d.destino);
          return;
        }
        let volta = new URLSearchParams(location.search).get("volta") || "/painel";
        if (volta.charAt(0) !== "/" || volta.charAt(1) === "/") volta = "/painel";
        abrirSistema(volta);
      })
      .catch((err: Error) => {
        setErro(err.message === "Failed to fetch" ? "Sem conexão com o servidor. Tente de novo." : err.message);
        setEnviando(false);
      });
  };

  return (
    <div className="tela-login">
      <aside className="brand" aria-label="Âncora Segurança Patrimonial">
        <div className="brand-bg" aria-hidden="true">
          <span className="stripe stripe-a" />
          <span className="stripe stripe-b" />
          <span className="stripe stripe-c" />
          <span className="mesh" />
        </div>
        <div className="brand-inner">
          <img className="brand-logo" src="/img/logo-ancora.png?v=tracado" alt="Âncora Segurança Patrimonial" />
          <h1 className="brand-title">
            <span className="brand-product">SGO Âncora</span>
            <span className="brand-tag">Sistema de Gestão Operacional</span>
          </h1>
          <p className="brand-sub">Operação, assistência e cobrança num só lugar.</p>

          <div className="ops" aria-hidden="true" style={{ "--ops-ms": `${OPS_MS}ms` } as CSSProperties}>
            <div className="ops-top">
              <span className="ops-label">
                <span className="ops-live-dot" />
                No SGO
              </span>
              <span className="ops-count">
                <b>{String(passo + 1).padStart(2, "0")}</b> / {String(OPS_SLIDES.length).padStart(2, "0")}
              </span>
            </div>

            <div className="ops-slide" key={passo}>
              <span className="ops-tag">{OPS_SLIDES[passo].area}</span>
              <strong className="ops-title">{OPS_SLIDES[passo].titulo}</strong>
              <span className="ops-desc">{OPS_SLIDES[passo].texto}</span>
            </div>

            <div className="ops-bars">
              {OPS_SLIDES.map((s, i) => (
                <span key={s.area} className={"ops-bar" + (i < passo ? " done" : i === passo ? " on" : "")}>
                  <i />
                </span>
              ))}
            </div>
          </div>
        </div>
        <p className="brand-foot">Acesso restrito a colaboradores</p>
      </aside>

      <main className="panel">
        <div className="panel-inner">
          <header className="panel-head">
            <span className="panel-bar" aria-hidden="true" />
            <h2>Entrar</h2>
            <p className="panel-lead">Acesso ao SGO com seu usuário da Âncora.</p>
          </header>

          <form id="f" noValidate onSubmit={entrar}>
            <div className={"erro" + (erro ? " on" : "")} id="erro" role="alert">
              {erro}
            </div>

            <div className="login-field">
              <label htmlFor="login">Usuário</label>
              <input
                id="login"
                name="login"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                autoFocus
                placeholder="seu.login"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
              />
            </div>

            <div className="login-field">
              <label htmlFor="senha">Senha</label>
              <div className="campo">
                <input
                  id="senha"
                  name="senha"
                  type={ver ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  placeholder="••••••••"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                />
                <button
                  type="button"
                  className="ver"
                  id="ver"
                  aria-pressed={ver ? "true" : "false"}
                  aria-controls="senha"
                  onClick={() => setVer(!ver)}
                >
                  {ver ? "Ocultar" : "Mostrar"}
                </button>
              </div>
            </div>

            <button className="entrar" id="btn" type="submit" disabled={enviando}>
              {enviando ? "Entrando…" : "Entrar"}
            </button>

            <p className="ajuda">Esqueceu a senha? Fale com o administrador.</p>
          </form>
        </div>
      </main>

      {carga !== null && (
        <div className="carga" role="status" aria-live="polite" aria-label={`Abrindo o SGO, ${carga}%`}>
          <img className="carga-logo" src="/img/logo-ancora.png?v=tracado" alt="" />
          <p className="carga-pct">
            {carga}
            <small>%</small>
          </p>
          <div className="carga-barra" aria-hidden="true">
            <i style={{ width: `${carga}%` }} />
          </div>
          <p className="carga-txt">Abrindo o SGO</p>
        </div>
      )}
    </div>
  );
}
