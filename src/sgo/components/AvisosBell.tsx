/**
 * Sino de avisos na faixa preta: quem abriu o ticket vê quando alguém assume,
 * comenta ou resolve. Os avisos vêm da timeline dos tickets (sem tabela nova).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";

import type { SgoEu } from "@/sgo/lib/api";

type Aviso = {
  id: string;
  ticketId: string;
  num: string;
  tipo: string;
  titulo: string;
  texto: string;
  quando: number;
  lido: boolean;
};

const TIPOS = new Set(["assumiu", "coment", "resolver", "reabriu", "os", "fwd"]);
const LABELS: Record<string, string> = {
  assumiu: "Ticket assumido",
  coment: "Novo comentário",
  resolver: "Ticket resolvido",
  reabriu: "Ticket reaberto",
  os: "OS aberta a partir do ticket",
  fwd: "Ticket encaminhado",
};

function chaveVisto(login: string) {
  return "sgo.avisos.visto." + login;
}
function lerVistos(login: string): Set<string> {
  try {
    const raw = localStorage.getItem(chaveVisto(login));
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}
function gravarVistos(login: string, ids: Set<string>) {
  try {
    localStorage.setItem(chaveVisto(login), JSON.stringify([...ids].slice(-400)));
  } catch {
    /* sem localStorage */
  }
}

function ehMeuTicket(dados: Record<string, unknown>, eu: SgoEu) {
  const porLogin = String(dados.porLogin || "");
  if (porLogin && porLogin === eu.login) return true;
  const por = String(dados.por || "");
  const nome = String(eu.nome || "").trim();
  return !!nome && por.indexOf(nome) === 0;
}

function tsEvento(t: unknown) {
  const n = Date.parse(String(t || ""));
  return Number.isFinite(n) ? n : 0;
}

async function carregarAvisos(eu: SgoEu): Promise<Aviso[]> {
  const r = await fetch("/api/tickets", { credentials: "same-origin", headers: { "x-sgo": "1" } });
  if (r.status === 401) return [];
  const d = (await r.json().catch(() => ({}))) as { docs?: { id: string; dados: Record<string, unknown> }[] };
  if (!r.ok || !Array.isArray(d.docs)) return [];
  const vistos = lerVistos(eu.login);
  const out: Aviso[] = [];
  for (const doc of d.docs) {
    const dados = doc.dados || {};
    if (!ehMeuTicket(dados, eu)) continue;
    const tl = Array.isArray(dados.tl) ? (dados.tl as Record<string, unknown>[]) : [];
    const num = String(dados.num || doc.id);
    for (let i = 0; i < tl.length; i++) {
      const ev = tl[i]!;
      const tipo = String(ev.tipo || "");
      if (!TIPOS.has(tipo)) continue;
      const quem = String(ev.quem || "");
      // Ação do próprio autor não gera aviso para ele.
      if (quem && quem.indexOf(String(eu.nome || "")) === 0) continue;
      const id = doc.id + ":" + i + ":" + tipo + ":" + String(ev.t || "");
      out.push({
        id,
        ticketId: doc.id,
        num,
        tipo,
        titulo: LABELS[tipo] || String(ev.titulo || tipo),
        texto: String(ev.texto || ev.titulo || "").slice(0, 140),
        quando: tsEvento(ev.t),
        lido: vistos.has(id),
      });
    }
  }
  out.sort((a, b) => b.quando - a.quando);
  return out.slice(0, 40);
}

function fmtQuando(ms: number) {
  if (!ms) return "";
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return dd + "/" + mm + " " + hh + ":" + mi;
}

export function AvisosBell({ eu }: { eu: SgoEu | null }) {
  const nav = useNavigate();
  const [aberta, setAberta] = useState(false);
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const box = useRef<HTMLDivElement>(null);

  const atualizar = useCallback(() => {
    if (!eu?.login) return;
    carregarAvisos(eu)
      .then(setAvisos)
      .catch(() => undefined);
  }, [eu]);

  useEffect(() => {
    atualizar();
    const t = setInterval(atualizar, 30_000);
    const onAlt = () => atualizar();
    const onVis = () => {
      if (!document.hidden) atualizar();
    };
    window.addEventListener("sgo:alterou", onAlt);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      window.removeEventListener("sgo:alterou", onAlt);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [atualizar]);

  useEffect(() => {
    if (!aberta) return;
    function fora(e: MouseEvent) {
      if (box.current && !box.current.contains(e.target as Node)) setAberta(false);
    }
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberta]);

  const naoLidos = useMemo(() => avisos.filter((a) => !a.lido).length, [avisos]);

  function marcarLidos(ids?: string[]) {
    if (!eu?.login) return;
    const vistos = lerVistos(eu.login);
    for (const a of avisos) {
      if (!ids || ids.includes(a.id)) vistos.add(a.id);
    }
    gravarVistos(eu.login, vistos);
    setAvisos((lista) => lista.map((a) => (!ids || ids.includes(a.id) ? { ...a, lido: true } : a)));
  }

  function abrirTicket(a: Aviso) {
    marcarLidos([a.id]);
    setAberta(false);
    try {
      sessionStorage.setItem("sgo.tickets.sel", a.ticketId);
    } catch {
      /* ignore */
    }
    void nav({ to: "/tickets" });
    window.dispatchEvent(new CustomEvent("sgo:abrir-ticket", { detail: { id: a.ticketId } }));
  }

  if (!eu) return null;

  return (
    <div className="avisos" ref={box}>
      <button
        type="button"
        className="avisos-btn"
        aria-haspopup="menu"
        aria-expanded={aberta ? "true" : "false"}
        aria-label={naoLidos ? `${naoLidos} avisos de ticket` : "Avisos de ticket"}
        onClick={() => {
          setAberta((v) => !v);
          if (!aberta) atualizar();
        }}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10 21a2 2 0 0 0 4 0" />
        </svg>
        {naoLidos > 0 ? <span className="avisos-badge">{naoLidos > 9 ? "9+" : naoLidos}</span> : null}
      </button>
      {aberta ? (
        <div className="avisos-menu" role="menu">
          <div className="avisos-topo">
            <strong>Avisos dos seus tickets</strong>
            {naoLidos > 0 ? (
              <button type="button" className="avisos-limpo" onClick={() => marcarLidos()}>
                Marcar todos como lidos
              </button>
            ) : null}
          </div>
          {avisos.length === 0 ? (
            <p className="avisos-vazio">Nenhum aviso por enquanto.</p>
          ) : (
            <ul className="avisos-lista">
              {avisos.map((a) => (
                <li key={a.id}>
                  <button type="button" role="menuitem" className={"avisos-item" + (a.lido ? "" : " avisos-novo")} onClick={() => abrirTicket(a)}>
                    <span className="avisos-item-tit">
                      {a.num} · {a.titulo}
                    </span>
                    {a.texto ? <span className="avisos-item-txt">{a.texto}</span> : null}
                    <span className="avisos-item-quando">{fmtQuando(a.quando)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
