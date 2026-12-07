import { useEffect, useState } from "react";

type Conta = {
  id: number;
  nome: string;
  email: string;
  telefone: string;
  tipo: string;
  cliente: string;
  documento: string;
  endereco: string;
  criado: string;
  ativo: boolean;
};

function quando(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function ContasPortal() {
  const [q, setQ] = useState("");
  const [contas, setContas] = useState<Conta[]>([]);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [aberta, setAberta] = useState<number | null>(null);
  const [senha, setSenha] = useState("");
  const [senha2, setSenha2] = useState("");
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState("");

  const carregar = (busca: string) => {
    const qs = busca.trim() ? "?q=" + encodeURIComponent(busca.trim()) : "";
    return fetch("/api/portal/contas" + qs, { credentials: "same-origin", headers: { "x-sgo": "1" } })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then((r) => {
        if (!r.ok) throw new Error(String(r.d?.erro || "Não foi possível carregar as contas."));
        setContas((r.d?.contas as Conta[]) || []);
        setErro("");
      })
      .catch((e: Error) => setErro(e.message || "Não foi possível carregar as contas."));
  };

  useEffect(() => {
    const t = setTimeout(() => {
      setCarregando(true);
      void carregar(q).finally(() => setCarregando(false));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const salvar = async (id: number) => {
    setErro("");
    setOk("");
    if (senha.length < 8) {
      setErro("A senha nova precisa ter pelo menos 8 caracteres.");
      return;
    }
    if (senha !== senha2) {
      setErro("As duas senhas não são iguais.");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/portal/contas/" + id + "/senha", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-sgo": "1" },
        body: JSON.stringify({ senha }),
      });
      const d = (await r.json().catch(() => ({}))) as { erro?: string };
      if (!r.ok) throw new Error(d.erro || "Não foi possível trocar a senha.");
      setSenha("");
      setSenha2("");
      setAberta(null);
      setOk("Senha alterada. A pessoa entra no portal com a senha nova.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível trocar a senha.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tk-contas" aria-label="Contas do portal de chamados">
      <div className="tk-contas-topo">
        <div>
          <h2>Contas do portal</h2>
          <p>E-mails criados em /chamado. A senha nova vale no próximo acesso e encerra a sessão atual da pessoa.</p>
        </div>
        <label>
          <span>Buscar</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="E-mail, nome ou cliente" />
        </label>
      </div>
      {erro ? <p className="tk-contas-erro">{erro}</p> : null}
      {ok ? <p className="tk-contas-ok">{ok}</p> : null}
      {carregando ? <p className="tk-contas-vazio">Carregando…</p> : null}
      {!carregando && !contas.length ? <p className="tk-contas-vazio">Nenhuma conta encontrada.</p> : null}
      <div className="tk-contas-lista">
        {contas.map((c) => (
          <article key={c.id} className="tk-contas-item">
            <div>
              <b>{c.email}</b>
              <span>
                {c.nome}
                {c.telefone ? " · " + c.telefone : ""}
                {c.criado ? " · " + quando(c.criado) : ""}
                {c.ativo ? "" : " · inativa"}
              </span>
              <span>
                {c.cliente}
                {c.documento ? " · " + c.documento : ""}
              </span>
            </div>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setErro("");
                setOk("");
                setSenha("");
                setSenha2("");
                setAberta(aberta === c.id ? null : c.id);
              }}
            >
              {aberta === c.id ? "Cancelar" : "Trocar senha"}
            </button>
            {aberta === c.id ? (
              <form
                className="tk-contas-senha"
                onSubmit={(e) => {
                  e.preventDefault();
                  void salvar(c.id);
                }}
              >
                <label>
                  <span>Senha nova</span>
                  <input type="password" value={senha} autoComplete="new-password" onChange={(e) => setSenha(e.target.value)} required minLength={8} />
                </label>
                <label>
                  <span>Repetir senha</span>
                  <input type="password" value={senha2} autoComplete="new-password" onChange={(e) => setSenha2(e.target.value)} required minLength={8} />
                </label>
                <button type="submit" className="btn-adv" disabled={busy}>
                  {busy ? "Salvando…" : "Salvar senha"}
                </button>
              </form>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
