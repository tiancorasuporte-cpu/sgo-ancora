import { useEffect, useMemo, useState } from "react";

import { apiDc } from "@/sgo/lib/dc";

type TipoItem = "check" | "foto" | "numero" | "texto" | "escolha";
type Item = {
  id: string;
  rotulo: string;
  obrigatorio: boolean;
  tipo?: TipoItem;
  secao?: string;
  dica?: string;
  so?: "monitorado";
  fotoSeNao?: boolean;
  fotoMin?: number;
  min?: number | string;
  max?: number | string;
  unidade?: string;
  opcoes?: string[] | string;
};
type Sub = { id: string; nome: string; ativo: boolean };
type Problema = { id: string; nome: string; ativo: boolean; subs: Sub[] };
type Modelo = { id: string; nome: string; ativo: boolean; subproblemaIds: string[]; itens: Item[] };

const TIPOS: { v: TipoItem; label: string }[] = [
  { v: "check", label: "Sim / Não / Não se aplica" },
  { v: "foto", label: "Foto obrigatória" },
  { v: "numero", label: "Número (com faixa)" },
  { v: "texto", label: "Texto curto" },
  { v: "escolha", label: "Escolha de uma lista" },
];

const novoItem = (secao?: string): Item => ({
  id: "i" + Math.random().toString(36).slice(2, 8),
  rotulo: "",
  obrigatorio: true,
  tipo: "check",
  secao: secao || "",
});

const vazio = (): Modelo => ({
  id: "",
  nome: "",
  ativo: true,
  subproblemaIds: [],
  itens: [novoItem()],
});

/** Opções de cada tipo de item (seção, dica, foto mínima, faixa, lista, condição). */
function OpcoesItem({ it, mudar }: { it: Item; mudar: (p: Partial<Item>) => void }) {
  const tipo = it.tipo || "check";
  const opcoesTexto = Array.isArray(it.opcoes) ? it.opcoes.join(", ") : it.opcoes || "";
  return (
    <div className="ck-opcoes">
      <label className="os-mute">
        Seção
        <input
          className="field"
          value={it.secao || ""}
          placeholder="Ex.: Chegada, Instalação, Testes, Saída"
          onChange={(e) => mudar({ secao: e.target.value })}
        />
      </label>
      <label className="os-mute">
        Dica para o técnico
        <input
          className="field"
          value={it.dica || ""}
          placeholder="Opcional"
          onChange={(e) => mudar({ dica: e.target.value })}
        />
      </label>
      {tipo === "foto" ? (
        <label className="os-mute">
          Fotos no mínimo
          <input
            className="field"
            type="number"
            min={1}
            max={20}
            value={it.fotoMin || 1}
            onChange={(e) => mudar({ fotoMin: Math.max(1, parseInt(e.target.value, 10) || 1) })}
          />
        </label>
      ) : null}
      {tipo === "numero" ? (
        <>
          <label className="os-mute">
            Mínimo
            <input
              className="field"
              inputMode="decimal"
              value={it.min ?? ""}
              placeholder="Sem mínimo"
              onChange={(e) => mudar({ min: e.target.value })}
            />
          </label>
          <label className="os-mute">
            Máximo
            <input
              className="field"
              inputMode="decimal"
              value={it.max ?? ""}
              placeholder="Sem máximo"
              onChange={(e) => mudar({ max: e.target.value })}
            />
          </label>
          <label className="os-mute">
            Unidade
            <input
              className="field"
              value={it.unidade || ""}
              placeholder="V, kV, dias…"
              onChange={(e) => mudar({ unidade: e.target.value })}
            />
          </label>
        </>
      ) : null}
      {tipo === "escolha" ? (
        <label className="os-mute ck-largo">
          Opções (separadas por vírgula)
          <input
            className="field"
            value={opcoesTexto}
            placeholder="Ex.: Equipamento com defeito, Cabo, Energia, Configuração"
            onChange={(e) => mudar({ opcoes: e.target.value })}
          />
        </label>
      ) : null}
      {tipo === "check" ? (
        <label className="chk">
          <input
            type="checkbox"
            checked={!!it.fotoSeNao}
            onChange={(e) => mudar({ fotoSeNao: e.target.checked })}
          />
          Se marcar “Não”, exige foto e motivo
        </label>
      ) : null}
      <label className="chk">
        <input
          type="checkbox"
          checked={it.so === "monitorado"}
          onChange={(e) => mudar({ so: e.target.checked ? "monitorado" : undefined })}
        />
        Só aparece se o cliente for monitorado
      </label>
    </div>
  );
}

export function ChecklistConfig() {
  const [problemas, setProblemas] = useState<Problema[]>([]);
  const [checklists, setChecklists] = useState<Modelo[]>([]);
  const [nomeProblema, setNomeProblema] = useState("");
  const [nomeSub, setNomeSub] = useState("");
  const [problemaId, setProblemaId] = useState("");
  const [editProblema, setEditProblema] = useState<string | null>(null);
  const [editSub, setEditSub] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [form, setForm] = useState<Modelo>(vazio);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);

  function aplicar(r: { problemas?: Problema[]; checklists?: Modelo[] }) {
    setProblemas(r.problemas || []);
    setChecklists(r.checklists || []);
  }

  useEffect(() => {
    apiDc("GET", "/api/checklists")
      .then((r) => {
        if (r.__status === 200) aplicar(r as { problemas?: Problema[]; checklists?: Modelo[] });
        else setErro(String(r.erro || "Não foi possível carregar."));
      })
      .catch(() => setErro("Não foi possível carregar."));
  }, []);

  const atual = problemas.find((p) => p.id === problemaId) || problemas[0];
  const subs = useMemo(
    () =>
      problemas.flatMap((p) => p.subs.map((s) => ({ ...s, problema: p.nome, problemaId: p.id }))),
    [problemas],
  );
  const achados = subs.filter((s) => {
    const q = busca.trim().toLowerCase();
    if (!q) return true;
    return (s.problema + " " + s.nome).toLowerCase().includes(q);
  });

  async function enviar(corpo: Record<string, unknown>) {
    setOcupado(true);
    setErro("");
    setMsg("");
    try {
      const r = await apiDc("POST", "/api/checklists", corpo);
      if (r.__status !== 200) {
        setErro(String(r.erro || "Não foi possível salvar."));
        return false;
      }
      aplicar(r as { problemas?: Problema[]; checklists?: Modelo[] });
      setMsg("Salvo.");
      return true;
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
      return false;
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="tela-os ck-pagina">
      <header className="ck-topo">
        <div>
          <div className="ck-kicker">Assistência técnica</div>
          <h1>Checklists</h1>
          <p>
            Crie o problema, os subproblemas e o checklist vinculado. Na OS, cada checklist pede uma
            observação.
          </p>
        </div>
        <a className="btn-ghost" href="/assistencia/os">
          Voltar ao quadro
        </a>
      </header>
      {erro ? <div className="os-erro">{erro}</div> : null}
      {msg ? <div className="ck-ok">{msg}</div> : null}
      <div className="ck-grade">
        <section className="ck-card">
          <h2>Problemas</h2>
          <p className="os-mute">O checklist se vincula ao subproblema, não ao problema.</p>
          <div className="ck-linha">
            <input
              className="field"
              value={nomeProblema}
              placeholder="Nome do problema"
              onChange={(e) => setNomeProblema(e.target.value)}
            />
            <button
              type="button"
              className="btn-dark"
              disabled={ocupado}
              onClick={() => {
                const nome = nomeProblema.trim();
                if (!nome) return;
                void enviar({ acao: "problema", id: editProblema || undefined, nome }).then(
                  (ok) => {
                    if (!ok) return;
                    setNomeProblema("");
                    setEditProblema(null);
                  },
                );
              }}
            >
              {editProblema ? "Salvar" : "Adicionar"}
            </button>
          </div>
          {problemas.map((p) => (
            <div key={p.id} className={atual?.id === p.id ? "ck-item ck-item-on" : "ck-item"}>
              <button type="button" className="ck-nome" onClick={() => setProblemaId(p.id)}>
                <strong>{p.nome}</strong>
                <span className="os-mute">
                  {p.ativo ? "Ativo" : "Inativo"} · {p.subs.length} subproblema(s)
                </span>
              </button>
              <button
                type="button"
                className="btn-ghost os-mini"
                onClick={() => {
                  setEditProblema(p.id);
                  setNomeProblema(p.nome);
                }}
              >
                Editar
              </button>
              <button
                type="button"
                className="btn-ghost os-mini"
                disabled={ocupado}
                onClick={() =>
                  void enviar({ acao: "ativo", tipo: "problema", id: p.id, ativo: !p.ativo })
                }
              >
                {p.ativo ? "Desativar" : "Ativar"}
              </button>
            </div>
          ))}
          {atual ? (
            <div className="ck-subs">
              <h3>Subproblemas de {atual.nome}</h3>
              <div className="ck-linha">
                <input
                  className="field"
                  value={nomeSub}
                  placeholder="Ex.: manutenção de cerca"
                  onChange={(e) => setNomeSub(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-dark"
                  disabled={ocupado}
                  onClick={() => {
                    const nome = nomeSub.trim();
                    if (!nome) return;
                    void enviar({
                      acao: "subproblema",
                      id: editSub || undefined,
                      problemaId: atual.id,
                      nome,
                    }).then((ok) => {
                      if (!ok) return;
                      setNomeSub("");
                      setEditSub(null);
                    });
                  }}
                >
                  {editSub ? "Salvar" : "Adicionar"}
                </button>
              </div>
              {atual.subs.length === 0 ? (
                <p className="os-mute">Nenhum subproblema ainda.</p>
              ) : null}
              {atual.subs.map((s) => (
                <div key={s.id} className="ck-item">
                  <div className="ck-nome">
                    <strong>{s.nome}</strong>
                    <span className="os-mute">{s.ativo ? "Ativo" : "Inativo"}</span>
                  </div>
                  <button
                    type="button"
                    className="btn-ghost os-mini"
                    onClick={() => {
                      setEditSub(s.id);
                      setNomeSub(s.nome);
                      setProblemaId(atual.id);
                    }}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className="btn-ghost os-mini"
                    disabled={ocupado}
                    onClick={() =>
                      void enviar({ acao: "ativo", tipo: "problema", id: s.id, ativo: !s.ativo })
                    }
                  >
                    {s.ativo ? "Desativar" : "Ativar"}
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <section className="ck-card">
          <div className="os-head">
            <h2>Checklists</h2>
            <button type="button" className="btn-ghost" onClick={() => setForm(vazio())}>
              Novo
            </button>
          </div>
          <p className="os-mute">
            Cada item pode ser Sim/Não, foto obrigatória, número com faixa, texto ou escolha. O
            técnico preenche no aplicativo e só faz o check-out com os obrigatórios prontos. A
            observação geral é preenchida em cada checklist.
          </p>
          <label className="os-mute">
            Nome do checklist
            <input
              className="field"
              value={form.nome}
              placeholder="Nome do checklist"
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
            />
          </label>
          <label className="os-mute">
            Subproblemas vinculados
            <input
              className="field"
              value={busca}
              placeholder="Buscar subproblema para vincular…"
              onChange={(e) => setBusca(e.target.value)}
            />
          </label>
          <div className="ck-vinc">
            {form.subproblemaIds.map((id) => {
              const s = subs.find((x) => x.id === id);
              return (
                <button
                  key={id}
                  type="button"
                  className="chip chip-ok"
                  onClick={() =>
                    setForm({
                      ...form,
                      subproblemaIds: form.subproblemaIds.filter((x) => x !== id),
                    })
                  }
                >
                  {(s ? s.problema + " · " + s.nome : id) + " ×"}
                </button>
              );
            })}
          </div>
          <div className="ck-busca">
            {achados
              .filter((s) => !form.subproblemaIds.includes(s.id))
              .slice(0, 8)
              .map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="btn-ghost"
                  onClick={() =>
                    setForm({ ...form, subproblemaIds: [...form.subproblemaIds, s.id] })
                  }
                >
                  {s.problema} · {s.nome}
                </button>
              ))}
          </div>
          <div className="os-mute">Itens</div>
          {form.itens.map((it, i) => {
            const mudar = (p: Partial<Item>) =>
              setForm({ ...form, itens: form.itens.map((x, n) => (n === i ? { ...x, ...p } : x)) });
            const mover = (d: number) => {
              const j = i + d;
              if (j < 0 || j >= form.itens.length) return;
              const lista = form.itens.slice();
              [lista[i], lista[j]] = [lista[j]!, lista[i]!];
              setForm({ ...form, itens: lista });
            };
            return (
              <div key={it.id} className="ck-item-ed">
                <div className="ck-linha">
                  <input
                    className="field ck-rot"
                    value={it.rotulo}
                    placeholder={"Item " + (i + 1)}
                    aria-label={"Texto do item " + (i + 1)}
                    onChange={(e) => mudar({ rotulo: e.target.value })}
                  />
                  <select
                    className="field ck-tipo"
                    value={it.tipo || "check"}
                    aria-label={"Tipo do item " + (i + 1)}
                    onChange={(e) => mudar({ tipo: e.target.value as TipoItem })}
                  >
                    {TIPOS.map((t) => (
                      <option key={t.v} value={t.v}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <label className="chk">
                    <input
                      type="checkbox"
                      checked={it.obrigatorio}
                      onChange={(e) => mudar({ obrigatorio: e.target.checked })}
                    />
                    Obrigatório
                  </label>
                  <button
                    type="button"
                    className="btn-ghost os-mini"
                    aria-label="Subir item"
                    disabled={i === 0}
                    onClick={() => mover(-1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn-ghost os-mini"
                    aria-label="Descer item"
                    disabled={i === form.itens.length - 1}
                    onClick={() => mover(1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn-ghost os-mini"
                    aria-label="Remover item"
                    onClick={() =>
                      setForm({ ...form, itens: form.itens.filter((_, n) => n !== i) })
                    }
                  >
                    ×
                  </button>
                </div>
                <OpcoesItem it={it} mudar={mudar} />
              </div>
            );
          })}
          <div className="ck-linha">
            <button
              type="button"
              className="btn-ghost"
              onClick={() =>
                setForm({
                  ...form,
                  itens: [...form.itens, novoItem(form.itens[form.itens.length - 1]?.secao)],
                })
              }
            >
              + Item
            </button>
            <button
              type="button"
              className="btn-dark"
              disabled={ocupado}
              onClick={() =>
                void enviar({
                  acao: "checklist",
                  id: form.id || undefined,
                  nome: form.nome,
                  subproblemaIds: form.subproblemaIds,
                  itens: form.itens,
                }).then((ok) => {
                  if (ok) setForm(vazio());
                })
              }
            >
              Salvar checklist
            </button>
          </div>
          <div className="ck-lista">
            {checklists.map((c) => (
              <button
                key={c.id}
                type="button"
                className="ck-item"
                onClick={() => setForm({ ...c, itens: c.itens.map((it) => ({ ...it })) })}
              >
                <div className="ck-nome">
                  <strong>{c.nome}</strong>
                  <span className="os-mute">
                    {c.ativo ? "Ativo" : "Inativo"} · {c.itens.length} item(ns) ·{" "}
                    {c.subproblemaIds.length} vínculo(s)
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
