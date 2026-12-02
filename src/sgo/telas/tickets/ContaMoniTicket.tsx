/**
 * Ticket novo: "Cliente monitorado" + escolha da conta do Moni.
 *
 * - Ao escolher o cliente na busca (ou digitar o nome igual ao do Moni), procura as contas dele
 *   (dono definido, CPF/CNPJ ou nome). Se achar, liga o checkbox sozinho.
 * - Uma conta: já fica escolhida. Mais de uma: pergunta qual (nome da conta e endereço).
 * - Desligar o checkbox abre ticket normal, sem conta.
 * O valor vai para o ticket por `onMoni`: null (não monitorado), { pendente: true } ou a conta escolhida.
 */
import { useEffect, useRef, useState } from "react";

export type ContaMoni = {
  empresa: number;
  empresaNome: string;
  codigo: number;
  conta: string;
  particao: string | null;
  nome: string;
  endereco: string | null;
  bairro: string | null;
  cidade: string | null;
  enderecoCompleto: string;
};
type Valor = ContaMoni | { pendente: true } | null;

function buscar(url: string): Promise<ContaMoni[]> {
  return fetch(url, { credentials: "same-origin", headers: { "x-sgo": "1" } })
    .then((r) => r.json().catch(() => ({})).then((d) => (r.ok ? ((d.itens as ContaMoni[]) ?? []) : [])))
    .catch(() => []);
}
function soConta(c: ContaMoni): ContaMoni {
  const { empresa, empresaNome, codigo, conta, particao, nome, endereco, bairro, cidade, enderecoCompleto } = c;
  return { empresa, empresaNome, codigo, conta, particao, nome, endereco, bairro, cidade, enderecoCompleto };
}
const mesma = (a: ContaMoni | null | undefined, b: ContaMoni) => !!a && a.empresa === b.empresa && a.codigo === b.codigo;

export function ContaMoniTicket({
  cli,
  moni,
  onMoni,
  radioName = "nt-moni-conta",
  variante = "ticket",
}: {
  cli?: string;
  moni?: Valor;
  onMoni?: (v: Valor) => void;
  /** Nome do grupo de radios (evitar conflito se houver mais de um bloco na tela). */
  radioName?: string;
  /** Na OS: busca já aberta, sem depender do checkbox. */
  variante?: "ticket" | "os";
}) {
  const modoOs = variante === "os";
  const [on, setOn] = useState(modoOs ? true : !!moni);
  const [contas, setContas] = useState<ContaMoni[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [q, setQ] = useState("");
  const [achadas, setAchadas] = useState<ContaMoni[]>([]);
  const desligadoPara = useRef<string>("");
  const ultimaBusca = useRef<string>("");
  const escolhida = moni && !("pendente" in moni) ? (moni as ContaMoni) : null;

  useEffect(() => {
    if (modoOs) setOn(true);
    else setOn(!!moni);
  }, [moni, modoOs]);

  // Na OS: ao abrir, já procura contas pelo nome do cliente (só lista; não salva sozinho).
  useEffect(() => {
    if (!modoOs) return;
    const nome = String(cli || "").trim();
    if (nome.length < 3) return;
    let vivo = true;
    setCarregando(true);
    buscar(`/api/moni-ficha/do-cliente?nome=${encodeURIComponent(nome)}`)
      .then((l) => {
        if (!vivo) return;
        ultimaBusca.current = nome.toUpperCase();
        setContas(l);
      })
      .finally(() => {
        if (vivo) setCarregando(false);
      });
    return () => {
      vivo = false;
    };
  }, [modoOs, cli]);

  function aplicar(lista: ContaMoni[], ligar: boolean) {
    setContas(lista);
    if (!ligar) return;
    setOn(true);
    if (lista.length === 1) onMoni?.(soConta(lista[0]!));
    else if (!escolhida || !lista.some((c) => mesma(escolhida, c))) onMoni?.({ pendente: true });
  }

  // Cliente escolhido na busca de cadastros (Omie / clientes do SGO).
  useEffect(() => {
    function aoEscolher(e: Event) {
      const alvo = e.target as HTMLElement | null;
      if (!alvo || alvo.id !== "nt-cli") return;
      const item = ((e as CustomEvent).detail?.item ?? {}) as { id?: number | string; documento?: string; fantasia?: string; razao?: string };
      const nome = String(item.fantasia || item.razao || "");
      ultimaBusca.current = nome.trim().toUpperCase();
      setCarregando(true);
      buscar(`/api/moni-ficha/do-cliente?parceiro=${encodeURIComponent(String(item.id ?? ""))}&doc=${encodeURIComponent(item.documento || "")}&nome=${encodeURIComponent(nome)}`)
        .then((l) => {
          if (l.length) aplicar(l, desligadoPara.current !== nome.trim().toUpperCase());
          else {
            setContas([]);
            if (escolhida) onMoni?.({ pendente: true });
          }
        })
        .finally(() => setCarregando(false));
    }
    document.addEventListener("sgo-busca", aoEscolher, true);
    return () => document.removeEventListener("sgo-busca", aoEscolher, true);
    // Listener de documento: só precisa ligar/desligar uma vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Nome digitado à mão (sem escolher na lista): procura conta com o mesmo nome no Moni.
  useEffect(() => {
    const nome = String(cli || "").trim();
    if (nome.length < 4 || nome.toUpperCase() === ultimaBusca.current) return;
    const id = setTimeout(() => {
      if (nome.toUpperCase() === ultimaBusca.current) return;
      ultimaBusca.current = nome.toUpperCase();
      buscar(`/api/moni-ficha/do-cliente?nome=${encodeURIComponent(nome)}`).then((l) => {
        if (l.length) aplicar(l, desligadoPara.current !== nome.toUpperCase());
      });
    }, 700);
    return () => clearTimeout(id);
  }, [cli]);

  // Busca livre de conta (quando o cliente não está ligado a nenhuma conta).
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) {
      setAchadas([]);
      return;
    }
    const id = setTimeout(() => buscar(`/api/moni-ficha/buscar?q=${encodeURIComponent(t)}`).then(setAchadas), 300);
    return () => clearTimeout(id);
  }, [q]);

  function alternar(v: boolean) {
    setOn(v);
    if (!v) {
      desligadoPara.current = String(cli || "").trim().toUpperCase();
      onMoni?.(null);
      return;
    }
    desligadoPara.current = "";
    if (contas.length === 1) onMoni?.(soConta(contas[0]!));
    else onMoni?.({ pendente: true });
  }

  const lista = [
    ...(escolhida && !contas.some((c) => mesma(c, escolhida)) && !achadas.some((c) => mesma(c, escolhida))
      ? [escolhida]
      : []),
    ...contas,
    ...achadas.filter((a) => !contas.some((c) => mesma(c, a))),
  ];
  const cartao = (c: ContaMoni) => {
    const sel = mesma(escolhida, c);
    return (
      <label
        key={c.empresa + ":" + c.codigo}
        style={{
          display: "flex",
          gap: 10,
          alignItems: "flex-start",
          padding: "9px 11px",
          borderRadius: 10,
          cursor: "pointer",
          background: sel ? "#FFF6CC" : "#fff",
          boxShadow: sel ? "inset 0 0 0 2px #141414" : "inset 0 0 0 1px #D6D6CF",
        }}
      >
        <input
          type="radio"
          name={radioName}
          checked={sel}
          onChange={() => onMoni?.(soConta(c))}
          style={{ width: 18, height: 18, marginTop: 2, accentColor: "#141414", flex: "none" }}
          aria-label={`Conta ${c.conta} · ${c.nome}`}
        />
        <span style={{ minWidth: 0 }}>
          <span style={{ fontWeight: 700 }}>
            {c.conta}
            {c.particao && c.particao !== "01" ? ` / ${c.particao}` : ""} · {c.nome}
          </span>
          <span style={{ display: "block", fontSize: 12.5, color: "#3D3D3D" }}>{c.enderecoCompleto || "Sem endereço no Moni"}</span>
          <span style={{ display: "block", fontSize: 11.5, color: "#5A5A5A" }}>{c.empresaNome}</span>
        </span>
      </label>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, color: "#141414" }}>
      {modoOs ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 700, fontSize: 14 }}>
            {escolhida ? `Vinculada: ${escolhida.conta}${escolhida.particao && escolhida.particao !== "01" ? ` / ${escolhida.particao}` : ""} · ${escolhida.nome}` : "Nenhuma conta vinculada"}
          </span>
          {escolhida ? (
            <button
              type="button"
              className="btn-ghost sm"
              onClick={() => {
                desligadoPara.current = String(cli || "").trim().toUpperCase();
                onMoni?.(null);
              }}
            >
              Desvincular
            </button>
          ) : null}
        </div>
      ) : (
        <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer", fontWeight: 600, fontSize: 14 }}>
          <input type="checkbox" id="nt-monit" checked={on} onChange={(e) => alternar(e.target.checked)} style={{ width: 20, height: 20, accentColor: "#141414" }} />
          Cliente monitorado
          {carregando ? <span style={{ fontWeight: 400, fontSize: 12.5, color: "#5A5A5A" }}>procurando contas…</span> : null}
        </label>
      )}
      {on ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: modoOs ? 0 : 12, borderRadius: 12, background: modoOs ? "transparent" : "#F6F6F2" }}>
          <span className="flabel" style={{ color: "#5A5A5A" }}>
            {carregando
              ? "Procurando contas no Moni…"
              : contas.length > 1
                ? `Este cliente tem ${contas.length} contas no Moni. Escolha a conta:`
                : contas.length === 1
                  ? "Conta do Moni"
                  : "Busque a conta pelo código ou nome no Moni:"}
          </span>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 260, overflow: "auto" }}>{lista.map(cartao)}</div>
          <input
            className="field"
            type="search"
            placeholder="Buscar conta pelo código ou nome no Moni"
            aria-label="Buscar conta no Moni"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ background: "#fff", color: "#141414" }}
          />
          {!escolhida && !modoOs ? (
            <span style={{ fontSize: 12.5, color: "#8E1B1B", fontWeight: 600 }}>Escolha a conta ou desmarque “Cliente monitorado” para abrir um ticket normal.</span>
          ) : null}
          {!escolhida && modoOs ? (
            <span style={{ fontSize: 12.5, color: "#5A5A5A" }}>Escolha uma conta na lista ou busque pelo código/nome.</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Bloco "Conta monitorada" mostrado no ticket aberto e na OS. */
export function ContaMoniResumo({ moni }: { moni?: ContaMoni | null }) {
  if (!moni || !moni.conta) return null;
  return (
    <div style={{ marginTop: 6, padding: "8px 11px", borderRadius: 10, background: "#FFF6CC", boxShadow: "inset 0 0 0 1px #E8D27A", fontSize: 13, lineHeight: 1.4, color: "#141414" }}>
      <span style={{ fontWeight: 700, color: "#141414" }}>
        Conta monitorada {moni.conta}
        {moni.particao && moni.particao !== "01" ? ` / ${moni.particao}` : ""} · {moni.nome}
      </span>
      <span style={{ display: "block", color: "#141414" }}>{moni.enderecoCompleto || [moni.endereco, moni.bairro, moni.cidade].filter(Boolean).join(" · ") || "Sem endereço no Moni"}</span>
      <span style={{ display: "block", fontSize: 12, color: "#3D3D3D" }}>{moni.empresaNome}</span>
    </div>
  );
}
