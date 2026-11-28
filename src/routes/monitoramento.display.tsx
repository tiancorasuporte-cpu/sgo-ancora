import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { exigirLogin } from "@/sgo/lib/guarda";

/**
 * SGO Âncora — Monitoramento · Display do painel.
 * Permissão própria: quem tem só esta abre os displays (Monitoramento, Recepção…) em tela cheia, mas não edita os recados.
 */
export const Route = createFileRoute("/monitoramento/display")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: DisplayDoPainel,
});

type Disp = { id: number; nome: string; transmitindo: boolean; qtdNoAr: number };

function DisplayDoPainel() {
  const [lista, setLista] = useState<Disp[] | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    fetch("/api/painel-info/displays", { credentials: "same-origin", headers: { "x-sgo": "1" } })
      .then((r) => r.json().then((d) => (r.ok ? setLista(d.itens as Disp[]) : setErro(String(d.erro || "Erro " + r.status)))))
      .catch(() => setErro("Não consegui carregar os displays."));
  }, []);

  return (
    <main style={{ padding: "28px", display: "flex", justifyContent: "center" }}>
      <section style={{ maxWidth: 720, width: "100%", display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ background: "#141414", color: "#fff", borderRadius: 18, padding: "26px 28px", borderBottom: "5px solid #FFD200" }}>
          <div style={{ font: "700 12px Inter, sans-serif", letterSpacing: ".6px", textTransform: "uppercase", color: "#FFD200" }}>Monitoramento</div>
          <h1 style={{ margin: "4px 0 8px", font: "800 34px 'Barlow Semi Condensed', sans-serif", textTransform: "uppercase" }}>Display do painel</h1>
          <p style={{ margin: 0, color: "#d6d6cf", lineHeight: 1.5 }}>
            Escolha o display deste computador. Ele abre numa janela nova: aperte <b>F</b> ou clique em <b>Tela cheia</b> e deixe aberto. Os recados passam
            sozinhos e se atualizam quando a líder dá o play.
          </p>
        </div>
        {erro ? <div role="alert" style={{ padding: 14, borderRadius: 12, background: "#FDE2E1", color: "#8E1B1B", fontWeight: 600 }}>{erro}</div> : null}
        {!lista && !erro ? <div style={{ padding: 20, color: "#4A4A4A" }}>Carregando…</div> : null}
        {lista?.map((d) => (
          <div
            key={d.id}
            style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", background: "#fff", borderRadius: 14, padding: "16px 18px", boxShadow: "0 0 0 1px #0000000f" }}
          >
            <div style={{ flex: "1 1 240px" }}>
              <div style={{ font: "800 22px 'Barlow Semi Condensed', sans-serif", textTransform: "uppercase" }}>{d.nome}</div>
              <div style={{ fontSize: 13, color: "#4A4A4A", marginTop: 2 }}>
                {d.transmitindo ? `Transmitindo · ${d.qtdNoAr} ${d.qtdNoAr === 1 ? "recado" : "recados"} no ar` : "Parado · mostra a tela de espera"}
              </div>
            </div>
            {/* link comum de nova aba: a aba atual fica onde está */}
            <a
              href={"/painel-display?d=" + d.id}
              target="_blank"
              rel="noopener"
              style={{ font: "700 16px Inter, sans-serif", minHeight: 50, padding: "0 22px", borderRadius: 12, background: "#FFD200", color: "#141414", textDecoration: "none", display: "inline-flex", alignItems: "center" }}
            >
              Abrir display {d.nome}
            </a>
          </div>
        ))}
      </section>
    </main>
  );
}
