import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";

import estilo from "@/sgo/telas/portal/estilo.css?url";

export const Route = createFileRoute("/chamado")({
  ssr: false,
  head: () => ({
    meta: [{ title: "Chamado de TI · Âncora Segurança" }],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@700;800&family=IBM+Plex+Sans:wght@400;500;600;700;800&display=swap",
      },
      { rel: "stylesheet", href: estilo },
    ],
  }),
  component: PortalTi,
});

type Cliente = { chave: string; nome: string; razao: string; documento: string; endereco: string | null };
type Conta = { nome: string; email: string; telefone: string; documento: string; tipo: string; cliente: string; endereco: string };
type Anexo = { name: string; mime: string; data: string; url: string; imagem: boolean };
type Ticket = {
  num: string;
  status: string;
  statusNome: string;
  assunto: string;
  preview: string;
  prio: string;
  criado: string;
  nComentarios: number;
  nAnexos: number;
};
type Evento = { quando: string; quem: string; titulo: string; texto: string; anexos: Array<Omit<Anexo, "data">> };
type Detalhe = Ticket & { desc: string; eventos: Evento[] };

const FILTROS = [
  { id: "abertos", nome: "Abertos" },
  { id: "aguardando", nome: "Aguardando" },
  { id: "andamento", nome: "Em atendimento" },
  { id: "resolvidos", nome: "Resolvidos" },
  { id: "todos", nome: "Todos" },
] as const;

async function api(path: string, body?: unknown) {
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: r.ok, status: r.status, d };
}

function soDigitos(v: string) {
  return v.replace(/\D/g, "").slice(0, 14);
}

function quando(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function blobBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || "").split(",")[1] || "");
    fr.onerror = () => reject(new Error("arquivo"));
    fr.readAsDataURL(blob);
  });
}

function comprimirImagem(file: File) {
  return new Promise<Blob>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 1400;
      const esc = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * esc));
      const h = Math.max(1, Math.round(img.height * esc));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("imagem"));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      c.toBlob(
        (b) => {
          URL.revokeObjectURL(url);
          if (b) resolve(b);
          else reject(new Error("imagem"));
        },
        "image/jpeg",
        0.72,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("imagem"));
    };
    img.src = url;
  });
}

async function arquivoParaAnexo(file: File): Promise<Anexo> {
  if (file.type.startsWith("image/")) {
    const blob = await comprimirImagem(file);
    const data = await blobBase64(blob);
    const name = file.name.replace(/\.\w+$/, "") + ".jpg";
    return { name, mime: "image/jpeg", data, url: "data:image/jpeg;base64," + data, imagem: true };
  }
  if (file.type === "application/pdf") {
    if (file.size > 500000) throw new Error("Cada PDF pode ter até 500 KB.");
    const data = await blobBase64(file);
    return { name: file.name, mime: file.type, data, url: "data:application/pdf;base64," + data, imagem: false };
  }
  throw new Error("Envie imagem ou PDF.");
}

function mascara(v: string) {
  const d = soDigitos(v);
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, "$1.$2")
      .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
      .replace(/\.(\d{3})(\d)/, ".$1-$2");
  }
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

function PortalTi() {
  const [aba, setAba] = useState<"entrar" | "criar">("criar");
  const [conta, setConta] = useState<Conta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [busy, setBusy] = useState(false);

  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [telefone, setTelefone] = useState("");
  const [senha, setSenha] = useState("");
  const [doc, setDoc] = useState("");
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [chave, setChave] = useState("");
  const [buscando, setBuscando] = useState(false);

  const [painel, setPainel] = useState<"novo" | "lista">("lista");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [filtro, setFiltro] = useState("abertos");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [paginas, setPaginas] = useState(1);
  const [total, setTotal] = useState(0);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [comentario, setComentario] = useState("");
  const [assunto, setAssunto] = useState("");
  const [descricao, setDescricao] = useState("");
  const [prio, setPrio] = useState("Normal");
  const [anexosNovo, setAnexosNovo] = useState<Anexo[]>([]);
  const [anexosCom, setAnexosCom] = useState<Anexo[]>([]);
  const [aberto, setAberto] = useState("");

  useEffect(() => {
    api("/api/portal/eu").then((r) => {
      if (r.ok && r.d["conta"]) setConta(r.d["conta"] as Conta);
      setCarregando(false);
    });
  }, []);

  const carregarLista = (p = pagina, f = filtro, q = busca) => {
    const qs = new URLSearchParams({ filtro: f, q, pagina: String(p), porPagina: "8" });
    return api("/api/portal/tickets?" + qs.toString()).then((r) => {
      if (!r.ok) return;
      setTickets((r.d["tickets"] as Ticket[]) || []);
      setTotal(Number(r.d["total"]) || 0);
      setPaginas(Number(r.d["paginas"]) || 1);
      setPagina(Number(r.d["pagina"]) || 1);
    });
  };

  useEffect(() => {
    if (!conta) return;
    void carregarLista(1, filtro, busca);
    // busca é aplicada no botão e no debounce abaixo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conta, filtro]);

  useEffect(() => {
    if (!conta) return;
    const t = setTimeout(() => void carregarLista(1, filtro, busca), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca]);

  const buscar = async (valor: string) => {
    const digits = soDigitos(valor);
    setClientes([]);
    setChave("");
    if (digits.length !== 11 && digits.length !== 14) return;
    setBuscando(true);
    setErro("");
    const r = await api("/api/portal/buscar", { documento: digits });
    setBuscando(false);
    if (!r.ok && r.d["erro"]) {
      setErro(String(r.d["erro"]));
      return;
    }
    if (!r.d["encontrado"]) {
      setErro(String(r.d["erro"] || "Cadastro não encontrado."));
      return;
    }
    const lista = (r.d["clientes"] as Cliente[]) || [];
    setClientes(lista);
    if (lista.length === 1) setChave(lista[0]!.chave);
  };

  const cadastrar = async (e: FormEvent) => {
    e.preventDefault();
    setErro("");
    setBusy(true);
    const r = await api("/api/portal/cadastrar", {
      nome,
      email,
      senha,
      telefone,
      documento: soDigitos(doc),
      chave,
    });
    setBusy(false);
    if (!r.ok) {
      setErro(String(r.d["erro"] || "Não foi possível criar a conta."));
      return;
    }
    setConta(r.d["conta"] as Conta);
    setSenha("");
  };

  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    setErro("");
    setBusy(true);
    const r = await api("/api/portal/entrar", { email, senha });
    setBusy(false);
    if (!r.ok) {
      setErro(String(r.d["erro"] || "E-mail ou senha incorretos."));
      return;
    }
    setConta(r.d["conta"] as Conta);
    setSenha("");
  };

  const sair = async () => {
    await api("/api/portal/sair", {});
    setConta(null);
    setTickets([]);
    setAba("entrar");
  };

  const escolherArquivos = async (files: FileList | null, atual: Anexo[], set: (a: Anexo[]) => void) => {
    setErro("");
    const lista = [...(files || [])].slice(0, 4 - atual.length);
    try {
      const novos = await Promise.all(lista.map(arquivoParaAnexo));
      set([...atual, ...novos].slice(0, 4));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível ler o anexo.");
    }
  };

  const abrir = async (e: FormEvent) => {
    e.preventDefault();
    setErro("");
    setAberto("");
    setBusy(true);
    const r = await api("/api/portal/tickets", {
      assunto,
      descricao,
      prio,
      anexos: anexosNovo.map(({ name, mime, data }) => ({ name, mime, data })),
    });
    setBusy(false);
    if (!r.ok) {
      setErro(String(r.d["erro"] || "Não foi possível abrir o chamado."));
      return;
    }
    const tk = r.d["ticket"] as { num?: string };
    setAberto(String(tk?.num || "Chamado"));
    setAssunto("");
    setDescricao("");
    setPrio("Normal");
    setAnexosNovo([]);
    setFiltro("abertos");
    setPainel("lista");
    void carregarLista(1, "abertos", busca);
  };

  const ver = async (num: string) => {
    setErro("");
    setComentario("");
    setAnexosCom([]);
    const r = await api("/api/portal/tickets/" + encodeURIComponent(num));
    if (!r.ok) {
      setErro(String(r.d["erro"] || "Não foi possível abrir o chamado."));
      return;
    }
    setDetalhe(r.d["ticket"] as Detalhe);
    setPainel("lista");
  };

  const comentar = async (e: FormEvent) => {
    e.preventDefault();
    if (!detalhe) return;
    setErro("");
    setBusy(true);
    const r = await api("/api/portal/tickets/" + encodeURIComponent(detalhe.num) + "/comentarios", {
      texto: comentario,
      anexos: anexosCom.map(({ name, mime, data }) => ({ name, mime, data })),
    });
    setBusy(false);
    if (!r.ok) {
      setErro(String(r.d["erro"] || "Não foi possível enviar o comentário."));
      return;
    }
    setComentario("");
    setAnexosCom([]);
    setDetalhe({ ...detalhe, eventos: (r.d["eventos"] as Evento[]) || detalhe.eventos });
    void carregarLista();
  };

  return (
    <div className="portal-ti">
      <header className="portal-top">
        <img src="/img/logo-ancora.png" alt="" />
        <div className="marca">
          <b>Âncora Segurança</b>
          <span>Chamado para o setor de TI</span>
        </div>
        {conta ? (
          <button type="button" className="portal-sair" onClick={sair}>
            Sair
          </button>
        ) : null}
      </header>
      <main className="portal-main">
        {carregando ? <p>Carregando…</p> : null}

        {!carregando && !conta ? (
          <>
            <div className="portal-hero">
              <h1>Abra um chamado de TI</h1>
              <p>
                Crie sua conta com o CPF ou CNPJ cadastrado na Âncora. O cliente fica gravado em cada chamado que você abrir.
              </p>
            </div>
            <form className="portal-card" onSubmit={aba === "criar" ? cadastrar : entrar}>
              <div className="portal-tabs" role="tablist">
                <button type="button" className={aba === "criar" ? "on" : ""} onClick={() => { setAba("criar"); setErro(""); }}>
                  Criar conta
                </button>
                <button type="button" className={aba === "entrar" ? "on" : ""} onClick={() => { setAba("entrar"); setErro(""); }}>
                  Já tenho conta
                </button>
              </div>

              {aba === "criar" ? (
                <div className="portal-grid">
                  <label className="portal-field">
                    <span>Seu nome</span>
                    <input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" required />
                  </label>
                  <label className="portal-field">
                    <span>E-mail</span>
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
                  </label>
                  <label className="portal-field">
                    <span>Telefone</span>
                    <input value={telefone} onChange={(e) => setTelefone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="(00) 00000-0000" />
                  </label>
                  <label className="portal-field">
                    <span>Senha</span>
                    <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" minLength={8} required />
                  </label>
                  <div className="portal-row">
                    <label className="portal-field">
                      <span>CPF ou CNPJ do cliente</span>
                      <input
                        value={doc}
                        onChange={(e) => {
                          const m = mascara(e.target.value);
                          setDoc(m);
                          setErro("");
                        }}
                        onBlur={() => void buscar(doc)}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="000.000.000-00 ou 00.000.000/0000-00"
                        required
                      />
                    </label>
                    <button type="button" className="portal-btn sec" disabled={buscando} onClick={() => void buscar(doc)}>
                      {buscando ? "Buscando…" : "Buscar"}
                    </button>
                  </div>
                  {clientes.length > 1 ? (
                    <div className="portal-opcoes">
                      {clientes.map((c) => (
                        <button
                          type="button"
                          key={c.chave}
                          className={"portal-opcao" + (chave === c.chave ? " on" : "")}
                          onClick={() => setChave(c.chave)}
                        >
                          <b>{c.nome}</b>
                          <span>
                            {c.documento}
                            {c.endereco ? " · " + c.endereco : ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {clientes.length === 1 ? (
                    <div className="portal-cliente">
                      <small>Cliente encontrado</small>
                      <b>{clientes[0]!.nome}</b>
                      <span>
                        {clientes[0]!.documento}
                        {clientes[0]!.endereco ? " · " + clientes[0]!.endereco : ""}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="portal-grid">
                  <label className="portal-field">
                    <span>E-mail</span>
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
                  </label>
                  <label className="portal-field">
                    <span>Senha</span>
                    <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" required />
                  </label>
                </div>
              )}

              {erro ? <p className="portal-erro">{erro}</p> : null}
              <div style={{ marginTop: 14 }}>
                <button className="portal-btn" type="submit" disabled={busy || (aba === "criar" && !chave)}>
                  {busy ? "Enviando…" : aba === "criar" ? "Criar conta e continuar" : "Entrar"}
                </button>
              </div>
            </form>
          </>
        ) : null}

        {!carregando && conta ? (
          <>
            <div className="portal-hero">
              <h1>Olá, {conta.nome.split(" ")[0]}</h1>
              <p>Acompanhe os chamados abertos, comente e envie anexos. O cliente abaixo fica gravado em cada um.</p>
            </div>
            <div className="portal-cliente">
              <small>{conta.tipo === "cnpj" ? "Empresa" : "Cliente"}</small>
              <b>{conta.cliente}</b>
              <span>
                {conta.documento}
                {conta.endereco ? " · " + conta.endereco : ""}
              </span>
            </div>
            <div className="portal-tabs" role="tablist">
              <button type="button" className={painel === "lista" ? "on" : ""} onClick={() => { setPainel("lista"); setErro(""); }}>
                Meus chamados
              </button>
              <button type="button" className={painel === "novo" ? "on" : ""} onClick={() => { setPainel("novo"); setDetalhe(null); setErro(""); setAberto(""); }}>
                Novo chamado
              </button>
            </div>
            {aberto && painel === "lista" ? <p className="portal-ok">Chamado {aberto} aberto para a TI. Já está na fila.</p> : null}

            {painel === "novo" ? (
              <form className="portal-card portal-grid" onSubmit={abrir}>
                <label className="portal-field">
                  <span>Assunto</span>
                  <input value={assunto} onChange={(e) => setAssunto(e.target.value)} placeholder="Ex.: internet caiu na recepção" required />
                </label>
                <label className="portal-field">
                  <span>O que está acontecendo</span>
                  <textarea value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Conte desde quando, o que você já tentou e quem está sendo afetado." required />
                </label>
                <label className="portal-field">
                  <span>Prioridade</span>
                  <select value={prio} onChange={(e) => setPrio(e.target.value)}>
                    <option>Baixa</option>
                    <option>Normal</option>
                    <option>Alta</option>
                    <option>Urgente</option>
                  </select>
                </label>
                <CampoAnexos
                  id="anexos-novo"
                  itens={anexosNovo}
                  onAdd={(files) => void escolherArquivos(files, anexosNovo, setAnexosNovo)}
                  onRemove={(i) => setAnexosNovo(anexosNovo.filter((_, n) => n !== i))}
                />
                {erro ? <p className="portal-erro">{erro}</p> : null}
                {aberto ? <p className="portal-ok">Chamado {aberto} aberto para a TI. Já está na fila.</p> : null}
                <button className="portal-btn" type="submit" disabled={busy}>
                  {busy ? "Abrindo…" : "Abrir chamado"}
                </button>
              </form>
            ) : (
              <div className={detalhe ? "portal-split" : ""}>
                <section className="portal-card">
                  <div className="portal-filtros" role="tablist" aria-label="Filtro dos chamados">
                    {FILTROS.map((f) => (
                      <button key={f.id} type="button" className={filtro === f.id ? "on" : ""} onClick={() => { setFiltro(f.id); setDetalhe(null); }}>
                        {f.nome}
                      </button>
                    ))}
                  </div>
                  <label className="portal-field">
                    <span>Buscar</span>
                    <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Número, assunto ou texto" />
                  </label>
                  {tickets.length ? (
                    <div className="portal-lista">
                      {tickets.map((t) => (
                        <button key={t.num} type="button" className={"portal-item" + (detalhe?.num === t.num ? " on" : "")} onClick={() => void ver(t.num)}>
                          <div className="topo">
                            <span className="num">{t.num}</span>
                            <span className={"portal-pill " + t.status}>{t.statusNome}</span>
                          </div>
                          <b>{t.assunto}</b>
                          <span className="meta">
                            {quando(t.criado)} · {t.prio}
                            {t.nComentarios ? " · " + t.nComentarios + (t.nComentarios === 1 ? " mensagem" : " mensagens") : ""}
                            {t.nAnexos ? " · " + t.nAnexos + (t.nAnexos === 1 ? " anexo" : " anexos") : ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="portal-vazio">{filtro === "abertos" ? "Nenhum chamado aberto." : "Nenhum chamado nesse filtro."}</p>
                  )}
                  <div className="portal-pag">
                    <button type="button" className="portal-btn sec" disabled={pagina <= 1} onClick={() => void carregarLista(pagina - 1)}>
                      Anterior
                    </button>
                    <span>
                      {total ? pagina + " de " + paginas : "0"}
                      {total ? " · " + total : ""}
                    </span>
                    <button type="button" className="portal-btn sec" disabled={pagina >= paginas} onClick={() => void carregarLista(pagina + 1)}>
                      Próxima
                    </button>
                  </div>
                </section>

                {detalhe ? (
                  <section className="portal-card portal-detalhe">
                    <div className="topo">
                      <b>{detalhe.num}</b>
                      <span className={"portal-pill " + detalhe.status}>{detalhe.statusNome}</span>
                    </div>
                    <h2>{detalhe.assunto}</h2>
                    <p className="portal-desc">{detalhe.desc}</p>
                    <div className="portal-thread">
                      {detalhe.eventos.map((ev, i) => (
                        <article key={ev.quando + i} className="portal-ev">
                          <div className="topo">
                            <b>{ev.titulo}</b>
                            <span>{quando(ev.quando)}</span>
                          </div>
                          <span className="meta">{ev.quem}</span>
                          {ev.texto ? <p>{ev.texto}</p> : null}
                          {ev.anexos.length ? <Galeria anexos={ev.anexos} /> : null}
                        </article>
                      ))}
                    </div>
                    <form className="portal-grid" onSubmit={comentar}>
                      <label className="portal-field">
                        <span>Comentário</span>
                        <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Escreva uma atualização para a TI" />
                      </label>
                      <CampoAnexos
                        id="anexos-com"
                        itens={anexosCom}
                        onAdd={(files) => void escolherArquivos(files, anexosCom, setAnexosCom)}
                        onRemove={(i) => setAnexosCom(anexosCom.filter((_, n) => n !== i))}
                      />
                      {erro ? <p className="portal-erro">{erro}</p> : null}
                      <button className="portal-btn" type="submit" disabled={busy || (comentario.trim().length < 2 && !anexosCom.length)}>
                        {busy ? "Enviando…" : "Enviar comentário"}
                      </button>
                    </form>
                  </section>
                ) : null}
              </div>
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}

function CampoAnexos({
  id,
  itens,
  onAdd,
  onRemove,
}: {
  id: string;
  itens: Anexo[];
  onAdd: (files: FileList | null) => void;
  onRemove: (i: number) => void;
}) {
  return (
    <div className="portal-field">
      <span>Anexos</span>
      <label className="portal-file" htmlFor={id}>
        Imagem ou PDF, até 4
        <input id={id} type="file" accept="image/*,.pdf" multiple onChange={(e) => { onAdd(e.target.files); e.target.value = ""; }} />
      </label>
      {itens.length ? <Galeria anexos={itens} onRemove={onRemove} /> : null}
    </div>
  );
}

function Galeria({ anexos, onRemove }: { anexos: Array<Omit<Anexo, "data"> & { data?: string }>; onRemove?: (i: number) => void }) {
  return (
    <div className="portal-galeria">
      {anexos.map((a, i) =>
        a.imagem ? (
          <figure key={a.name + i}>
            <a href={a.url} target="_blank" rel="noreferrer">
              <img src={a.url} alt={a.name} />
            </a>
            {onRemove ? (
              <button type="button" onClick={() => onRemove(i)} aria-label={"Remover " + a.name}>
                ×
              </button>
            ) : null}
          </figure>
        ) : (
          <a key={a.name + i} className="portal-pdf" href={a.url} download={a.name}>
            {a.name}
            {onRemove ? (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onRemove(i);
                }}
                aria-label={"Remover " + a.name}
              >
                ×
              </button>
            ) : null}
          </a>
        ),
      )}
    </div>
  );
}
