/**
 * Ticket novo: "Abrir como retrabalho / garantia".
 *
 * Só aparece para quem tem a flag "Abre OS de retrabalho/garantia" (Usuários) ou é Administrador.
 * Ao marcar, escolhe o tipo (Retrabalho: mão de obra, 6 meses · Garantia: equipamento, 1 ano)
 * e a OS finalizada do cliente que deu problema. A OS aberta a partir do ticket já nasce vinculada.
 * O valor vai para o ticket por `onVinc`: null (ticket normal) ou { tipo, origem..., pendente? }.
 */
import { useEffect, useState } from "react";

export type VincTk = {
  tipo: "ret" | "gar";
  origemId: string;
  origemNum: string;
  origemFin: string | null;
  origemTec: string;
  origemEquipe: string;
  origemServico: string;
  origemTipo: string;
  sub: string | null;
  diasDesde: number | null;
  prazoDias: number;
  dentroPrazo: boolean;
  foraOk?: boolean;
  pendente?: boolean;
};
type OsFin = { id: string; num: string; cliente: string; servico: string; tecnico: string; tipo: string; sub: string; quando: number; finDate?: string; executou?: string };

const NOME = { ret: "Retrabalho", gar: "Garantia" } as const;
const PRAZO = { ret: 180, gar: 365 } as const;
const PRAZO_TXT = { ret: "6 meses (mão de obra)", gar: "1 ano (equipamento)" } as const;
const TIPO_OS: Record<string, string> = { pedido: "Instalação", manut: "Manutenção", monit: "Monitoramento", prev: "Preventiva", visita: "Visita técnica", ret: "Retrabalho", gar: "Garantia" };

function isoHoje() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function fimDe(o: OsFin) {
  if (o.finDate && /^\d{4}-\d{2}-\d{2}$/.test(o.finDate)) return o.finDate;
  if (!o.quando) return "";
  const d = new Date(o.quando);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function dias(de: string) {
  if (!de) return null;
  const [a, m, d] = de.split("-").map(Number);
  const [a2, m2, d2] = isoHoje().split("-").map(Number);
  return Math.round((Date.UTC(a2!, m2! - 1, d2!) - Date.UTC(a!, m! - 1, d!)) / 864e5);
}
const br = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

function montar(tipo: "ret" | "gar", o: OsFin, foraOk: boolean): VincTk {
  const fim = fimDe(o);
  const dd = dias(fim);
  const dentro = dd == null || dd <= PRAZO[tipo];
  return {
    tipo,
    origemId: o.id,
    origemNum: o.num,
    origemFin: fim || null,
    origemTec: o.executou || o.tecnico || "",
    origemEquipe: o.tecnico || "",
    origemServico: o.servico || "",
    origemTipo: (TIPO_OS[o.tipo] || o.tipo || "") + (o.sub ? " · " + o.sub : ""),
    sub: o.sub || null,
    diasDesde: dd,
    prazoDias: PRAZO[tipo],
    dentroPrazo: dentro,
    foraOk: !dentro && foraOk,
    pendente: !dentro && !foraOk,
  };
}

export function VincTicket({ cli, vinc, onVinc, pode }: { cli?: string; vinc?: VincTk | null; onVinc?: (v: VincTk | { pendente: true; tipo: "ret" | "gar" } | null) => void; pode?: boolean }) {
  const [on, setOn] = useState(!!vinc);
  const [tipo, setTipo] = useState<"ret" | "gar">(vinc?.tipo || "ret");
  const [lista, setLista] = useState<OsFin[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [foraOk, setForaOk] = useState(false);
  const nome = String(cli || "").trim();

  useEffect(() => {
    if (!on || nome.length < 3) {
      setLista([]);
      return;
    }
    let vivo = true;
    const id = setTimeout(() => {
      setCarregando(true);
      setErro("");
      fetch("/api/os/historico?q=" + encodeURIComponent(nome), { credentials: "same-origin", headers: { "x-sgo": "1" } })
        .then((r) => r.json().then((d) => (r.ok ? ((d.itens as OsFin[]) ?? []) : Promise.reject(new Error(d.erro || "Falha ao buscar as OS")))))
        .then((l) => vivo && setLista(l.filter((o) => o.tipo !== "ret" && o.tipo !== "gar").slice(0, 30)))
        .catch((e: Error) => vivo && (setLista([]), setErro(e.message)))
        .finally(() => vivo && setCarregando(false));
    }, 350);
    return () => {
      vivo = false;
      clearTimeout(id);
    };
  }, [on, nome]);

  if (!pode) return null;
  const escolhida = vinc && vinc.origemId ? vinc : null;

  function escolher(o: OsFin, t = tipo, fo = foraOk) {
    onVinc?.(montar(t, o, fo));
  }
  function trocarTipo(t: "ret" | "gar") {
    setTipo(t);
    const o = escolhida && lista.find((x) => x.id === escolhida.origemId);
    if (o) escolher(o, t);
    else onVinc?.({ pendente: true, tipo: t });
  }

  return (
    <div className="tk-vinc">
      <label className="tk-vinc-chk">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
            onVinc?.(e.target.checked ? { pendente: true, tipo } : null);
          }}
        />
        <span>
          <b>Abrir como retrabalho / garantia</b>
          <small>O problema é de uma OS já finalizada. A OS deste ticket nasce vinculada a ela, sem cobrança se confirmado no fechamento.</small>
        </span>
      </label>
      {on ? (
        <div className="tk-vinc-corpo">
          <div className="tk-vinc-tipos" role="radiogroup" aria-label="Tipo">
            {(["ret", "gar"] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={tipo === t} className={"tk-vinc-tipo" + (tipo === t ? " on" : "")} onClick={() => trocarTipo(t)}>
                <b>{NOME[t]}</b>
                <small>{t === "ret" ? "Falha nossa no serviço · 6 meses" : "Defeito do equipamento · 1 ano"}</small>
              </button>
            ))}
          </div>
          <span className="flabel">OS finalizada que deu problema</span>
          {nome.length < 3 ? <div className="tk-vinc-msg">Escolha o cliente acima para ver as OS finalizadas dele.</div> : null}
          {carregando ? <div className="tk-vinc-msg" role="status">Buscando as OS finalizadas…</div> : null}
          {erro ? <div className="tk-vinc-msg tk-vinc-err" role="alert">{erro}</div> : null}
          {!carregando && !erro && nome.length >= 3 && !lista.length ? <div className="tk-vinc-msg">Nenhuma OS finalizada encontrada para “{nome}”.</div> : null}
          {lista.length ? (
            <div className="tk-vinc-lista">
              {lista.map((o) => {
                const fim = fimDe(o);
                const dd = dias(fim);
                const dentro = dd == null || dd <= PRAZO[tipo];
                const sel = escolhida?.origemId === o.id;
                return (
                  <label key={o.id} className={"tk-vinc-os" + (sel ? " on" : "")}>
                    <input type="radio" name="tk-vinc-os" checked={sel} onChange={() => escolher(o)} />
                    <span>
                      <b>
                        OS {o.num} · {(TIPO_OS[o.tipo] || o.tipo) + (o.sub ? " · " + o.sub : "")}
                      </b>
                      <small>
                        {o.servico ? o.servico + " · " : ""}
                        {fim ? "finalizada em " + br(fim) + " (há " + dd + (dd === 1 ? " dia" : " dias") + ")" : "data de finalização não registrada"}
                        {o.executou || o.tecnico ? " · " + (o.executou || o.tecnico) : ""}
                      </small>
                      <small className={dentro ? "tk-vinc-ok" : "tk-vinc-fora"}>{dentro ? "Dentro do prazo de " + PRAZO_TXT[tipo] : "Fora do prazo de " + PRAZO_TXT[tipo]}</small>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : null}
          {escolhida && !escolhida.dentroPrazo ? (
            <label className="tk-vinc-chk tk-vinc-forachk">
              <input
                type="checkbox"
                checked={foraOk}
                onChange={(e) => {
                  setForaOk(e.target.checked);
                  const o = lista.find((x) => x.id === escolhida.origemId);
                  if (o) escolher(o, tipo, e.target.checked);
                }}
              />
              <span>Abrir mesmo fora do prazo (no fechamento a Assistência decide se cobra)</span>
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Aviso no ticket aberto: de qual OS é o retrabalho / garantia. */
export function VincResumo({ vinc }: { vinc?: VincTk | null }) {
  if (!vinc || !vinc.origemNum) return null;
  return (
    <div className="tk-vinc-res">
      <b>
        {NOME[vinc.tipo]} da OS {vinc.origemNum}
      </b>
      <span>
        {[vinc.origemTipo, vinc.origemFin ? "finalizada em " + br(vinc.origemFin) : "", vinc.origemTec ? "executada por " + vinc.origemTec : "", vinc.dentroPrazo ? "dentro do prazo" : "fora do prazo"].filter(Boolean).join(" · ")}
      </span>
    </div>
  );
}
