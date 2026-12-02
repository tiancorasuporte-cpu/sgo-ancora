/**
 * Ticket novo: endereço e telefone do atendimento (cliente NÃO monitorado).
 *
 * - Ao escolher o cliente na busca, preenche com o endereço e o primeiro telefone do cadastro (Omie).
 * - Quem abre pode alterar: vale só para este ticket e para a OS aberta a partir dele.
 *   Nada é gravado de volta no cadastro nem na Omie.
 * - Cliente monitorado não mostra estes campos (o endereço vem da conta do Moni).
 */
import { useEffect, useRef } from "react";

export type DadosEnd = { end?: string; tel?: string; cidCli?: string };

type ItemBusca = { endereco?: string; bairro?: string; cidade?: string; uf?: string; telefone?: string };

/** "MONTE ALTO (SP)" / "Monte Alto - SP" → "MONTE ALTO" */
function soCidade(c?: string) {
  return String(c || "").replace(/\s*(\([A-Za-z]{2}\)|-\s*[A-Za-z]{2})\s*$/, "").trim();
}
function montarEndereco(i: ItemBusca) {
  const c = soCidade(i.cidade);
  const cid = c ? c + (i.uf ? "/" + i.uf : "") : "";
  return [i.endereco, i.bairro, cid].map((x) => String(x || "").trim()).filter(Boolean).join(" · ");
}
function primeiroTel(t?: string) {
  return String(t || "").split(/\s*[\/;|]\s*|\s*,\s*(?=\(?\d)/)[0]!.trim();
}

export function EnderecoTicket({
  mostrar,
  end,
  tel,
  onDados,
}: {
  mostrar: boolean;
  end?: string;
  tel?: string;
  onDados?: (d: DadosEnd) => void;
}) {
  const cb = useRef(onDados);
  cb.current = onDados;

  // Cliente escolhido na busca de cadastros: traz endereço e telefone (pode alterar depois).
  useEffect(() => {
    function aoEscolher(e: Event) {
      const alvo = e.target as HTMLElement | null;
      if (!alvo || alvo.id !== "nt-cli") return;
      const item = ((e as CustomEvent).detail?.item ?? {}) as ItemBusca;
      cb.current?.({ end: montarEndereco(item), tel: primeiroTel(item.telefone), cidCli: soCidade(item.cidade) });
    }
    document.addEventListener("sgo-busca", aoEscolher, true);
    return () => document.removeEventListener("sgo-busca", aoEscolher, true);
  }, []);

  if (!mostrar) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 200px", gap: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <label className="flabel" htmlFor="nt-end">
          Endereço do atendimento
        </label>
        <input
          id="nt-end"
          className="field"
          type="text"
          placeholder="Rua, número · bairro · cidade"
          value={end || ""}
          onChange={(e) => onDados?.({ end: e.target.value })}
        />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <label className="flabel" htmlFor="nt-tel">
          Telefone para contato
        </label>
        <input
          id="nt-tel"
          className="field"
          type="tel"
          placeholder="(00) 00000-0000"
          value={tel || ""}
          onChange={(e) => onDados?.({ tel: e.target.value })}
        />
      </div>
      <span style={{ gridColumn: "1 / -1", fontSize: 12.5, color: "#5A5A5A", marginTop: -4 }}>
        Vem do cadastro do cliente. Pode alterar: vale só para este ticket e para a OS dele, sem mudar o cadastro nem a Omie.
      </span>
    </div>
  );
}

/** Endereço e telefone mostrados no ticket aberto (cliente não monitorado). */
export function EnderecoResumo({ end, tel }: { end?: string; tel?: string }) {
  if (!end && !tel) return null;
  return (
    <div style={{ marginTop: 6, padding: "8px 11px", borderRadius: 10, background: "#F6F6F2", boxShadow: "inset 0 0 0 1px #E2E2DC", fontSize: 13, lineHeight: 1.45, color: "#141414" }}>
      {end ? (
        <span style={{ display: "block" }}>
          <b>Endereço:</b> {end}
        </span>
      ) : null}
      {tel ? (
        <span style={{ display: "block" }}>
          <b>Telefone:</b> {tel}
        </span>
      ) : null}
    </div>
  );
}
