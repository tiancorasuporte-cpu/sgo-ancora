import { useEffect, useState } from "react";

import { apiDc } from "@/sgo/lib/dc";

type Nota = { id: string; autor: string; perfil: string; texto: string; quando: string; minha: boolean };

function dataHora(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** Notas internas da OS (técnicos e escritório). Não aparecem para o cliente nem em PDF/relatório. */
export function NotasInternasOs({ osId }: { osId?: string }) {
  const [notas, setNotas] = useState<Nota[] | null>(null);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    setNotas(null);
    setTexto("");
    setErro("");
    if (!osId) return;
    let vivo = true;
    apiDc("GET", "/api/os-notas?id=" + encodeURIComponent(osId))
      .then((r) => {
        if (!vivo) return;
        if (r.__status !== 200) {
          setErro(String(r.erro || "Não foi possível ler as notas internas."));
          return;
        }
        const lista = (r.notas as Nota[]) || [];
        setNotas(lista);
        if (lista.length) setAberto(true);
      })
      .catch(() => vivo && setErro("Não foi possível ler as notas internas."));
    return () => {
      vivo = false;
    };
  }, [osId]);

  if (!osId) return null;

  const mandar = (metodo: "POST" | "DELETE", corpo: Record<string, unknown>) => {
    setEnviando(true);
    setErro("");
    apiDc(metodo, "/api/os-notas", { osId, ...corpo })
      .then((r) => {
        if (r.__status !== 200) {
          setErro(String(r.erro || "Não foi possível salvar."));
          return;
        }
        setNotas((r.notas as Nota[]) || []);
        if (metodo === "POST") setTexto("");
      })
      .catch((e: Error) => setErro(e.message || "Não foi possível salvar."))
      .finally(() => setEnviando(false));
  };

  const qtd = notas?.length || 0;
  return (
    <div className="z4h" style={{ display: "grid", gap: 6, marginTop: 6 }}>
      <button
        type="button"
        className="btn-ghost"
        onClick={() => setAberto((v) => !v)}
        style={{ justifySelf: "start", fontWeight: 700 }}
        aria-expanded={aberto}
      >
        {"🔒 Notas internas" + (qtd ? ` (${qtd})` : "") + (aberto ? " ▲" : " ▼")}
      </button>
      {aberto ? (
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ fontSize: 12, opacity: 0.75 }}>
            Só a equipe vê. Não sai para o cliente, nem no PDF ou no relatório.
          </div>
          {notas === null && !erro ? <div>Carregando…</div> : null}
          {notas && !notas.length ? <div style={{ opacity: 0.75 }}>Nenhuma nota ainda.</div> : null}
          {(notas || []).map((n) => (
            <div
              key={n.id}
              style={{ borderLeft: "3px solid #f0b429", background: "rgba(240,180,41,0.08)", padding: "6px 10px", borderRadius: 6 }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, display: "flex", gap: 8, alignItems: "center" }}>
                <span>
                  {n.autor || "—"}
                  {n.perfil === "tecnico" ? " · técnico" : ""} · {dataHora(n.quando)}
                </span>
                {n.minha ? (
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={enviando}
                    style={{ marginLeft: "auto", fontSize: 11, padding: "0 6px" }}
                    onClick={() => mandar("DELETE", { id: n.id })}
                  >
                    Apagar
                  </button>
                ) : null}
              </div>
              <div style={{ whiteSpace: "pre-wrap", marginTop: 2 }}>{n.texto}</div>
            </div>
          ))}
          <textarea
            className="field"
            rows={3}
            maxLength={2000}
            placeholder="Ex.: senha do portão com o zelador; cabo do sensor da cozinha passa pelo forro"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          <button
            type="button"
            className="btn-dark"
            style={{ justifySelf: "start" }}
            disabled={enviando || !texto.trim()}
            onClick={() => mandar("POST", { texto: texto.trim() })}
          >
            {enviando ? "Salvando…" : "Adicionar nota interna"}
          </button>
        </div>
      ) : null}
      {erro ? <div style={{ color: "#c0392b" }}>{erro}</div> : null}
    </div>
  );
}
