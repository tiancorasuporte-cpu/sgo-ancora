/**
 * OS de serviço mensal (conectar monitoramento) e OS de instalação ligadas.
 * - Mostra a OS irmã com atalho para abrir.
 * - Na OS de monitoramento: os serviços mensais, valor/mês, prazo, início e a Empresa da mensalidade
 *   (obrigatória para finalizar). Finalizada: pendência de criar o contrato na Omie.
 */
type ItemMensal = { codigo?: string; descricao: string; qtd?: number; preco?: number; total?: number; obs?: string };
type Mensal = { itens?: ItemMensal[]; total?: number; prazo_meses?: number | null; inicio?: string };
type Irma = { id: string; num: string; papel: "instalacao" | "mensal" };
type Open = {
  id?: string;
  stage?: number;
  mensal?: Mensal | null;
  /** O que foi orçado, quando o conectado no fechamento ficou diferente */
  mensalOrc?: Mensal | null;
  comodato?: { ativo?: boolean; mensalidade?: number; meses?: number } | null;
  fech?: {
    mensalAjuste?: { motivo?: string; aprovadoPor?: string } | null;
    comodatoAjuste?: { mensalidade?: number; mensalidadeOrc?: number; acrescimo?: number; motivo?: string; aprovadoPor?: string } | null;
  } | null;
  irma?: Irma | null;
  omieEmpresaMensal?: string | null;
  conexao?: { moniEmpresa?: number; moniEmpresaNome?: string; conta?: string; contaNome?: string | null } | null;
  definirEmpresaMensal?: (emp: string) => void;
  abrirOsId?: (id: string) => void;
};

const EMPRESAS: [string, string][] = [
  ["angela", "Angela"],
  ["ancora", "Âncora"],
  ["belfer", "Belfer"],
];
const brl = (v?: number) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function OsMensal({ os }: { os?: Open }) {
  if (!os) return null;
  const m = os.mensal && os.mensal.itens && os.mensal.itens.length ? os.mensal : null;
  const irma = os.irma && os.irma.id ? os.irma : null;
  const com = os.comodato && os.comodato.ativo ? os.comodato : null;
  const cAj = os.fech?.comodatoAjuste || null;
  const mOrc = os.mensalOrc && m && Math.abs((Number(os.mensalOrc.total) || 0) - (Number(m.total) || 0)) > 0.009 ? os.mensalOrc : null;
  const mAj = os.fech?.mensalAjuste || null;
  if (!m && !irma && !com) return null;
  const emp = os.omieEmpresaMensal || "";
  const nomeEmp = EMPRESAS.find((e) => e[0] === emp)?.[1] || "";
  const finalizada = Number(os.stage) >= 7;
  const podeEditar = typeof os.definirEmpresaMensal === "function" && !finalizada;

  return (
    <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 8, color: "#141414" }}>
      {irma ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "7px 11px", borderRadius: 10, background: "#E3ECF7", fontSize: 13 }}>
          <span>
            {irma.papel === "mensal" ? "Serviço mensal separado na " : "Instalação deste orçamento na "}
            <b>OS {irma.num}</b>
            {irma.papel === "mensal" ? " (conectar monitoramento)" : ""}
          </span>
          {typeof os.abrirOsId === "function" ? (
            <button
              type="button"
              onClick={() => os.abrirOsId?.(irma.id)}
              style={{ font: "600 12.5px Inter,sans-serif", padding: "4px 10px", borderRadius: 7, border: "1.5px solid #1D3F6E", background: "#fff", color: "#1D3F6E", cursor: "pointer" }}
            >
              Abrir OS {irma.num}
            </button>
          ) : null}
        </div>
      ) : null}

      {com ? (
        <div style={{ padding: "8px 12px", borderRadius: 10, background: "#fff", boxShadow: "inset 0 0 0 1.5px #D14E2B", fontSize: 13 }}>
          <b style={{ color: "#A33A1D" }}>Comodato Angela</b> · {brl(cAj ? cAj.mensalidade : com.mensalidade)}/mês
          {com.meses ? " · " + com.meses + " meses" : ""}
          {cAj ? (
            <div style={{ marginTop: 4 }}>
              Recalculado no fechamento: orçado {brl(cAj.mensalidadeOrc)} → <b>{brl(cAj.mensalidade)}/mês</b> (+{brl(cAj.acrescimo)} em equipamentos)
              {cAj.motivo ? " · " + cAj.motivo : ""}
              {cAj.aprovadoPor ? " · aprovado por " + cAj.aprovadoPor : ""}
            </div>
          ) : null}
        </div>
      ) : null}

      {m ? (
        <div style={{ padding: "10px 12px", borderRadius: 10, background: "#fff", boxShadow: "inset 0 0 0 1.5px #1D3F6E", fontSize: 13, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
            <b style={{ font: "800 15px 'Barlow Semi Condensed',sans-serif", textTransform: "uppercase", color: "#1D3F6E" }}>Serviço mensal</b>
            <span>
              <b>{brl(m.total)}/mês</b>
              {m.prazo_meses ? " · contrato de " + m.prazo_meses + " meses" : ""}
              {m.inicio ? " · início: " + m.inicio : ""}
            </span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {(m.itens || []).map((s, i) => (
              <span key={i}>
                {Number(s.qtd) > 1 ? Math.round(Number(s.qtd)) + "x " : ""}
                {s.descricao}
                {s.total != null ? " · " + brl(s.total) : ""}
                {s.obs ? " · " + s.obs : ""}
              </span>
            ))}
          </div>
          {mOrc ? (
            <div style={{ padding: "6px 9px", borderRadius: 8, background: "#FFF1D6", color: "#7A4A00" }}>
              <b>Conectado diferente do orçado:</b> orçado {brl(mOrc.total)}/mês ({(mOrc.itens || []).map((s) => (Number(s.qtd) > 1 ? Math.round(Number(s.qtd)) + "x " : "") + s.descricao).join(", ")}) → conectado <b>{brl(m.total)}/mês</b>
              {mAj?.motivo ? " · " + mAj.motivo : ""}
              {mAj?.aprovadoPor ? " · aprovado por " + mAj.aprovadoPor : ""}
            </div>
          ) : null}
          <label style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontWeight: 600 }}>
            Empresa da mensalidade
            {podeEditar ? (
              <select
                value={emp}
                onChange={(e) => e.target.value && os.definirEmpresaMensal?.(e.target.value)}
                style={{ font: "500 13px Inter,sans-serif", padding: "5px 8px", borderRadius: 7, border: emp ? "1px solid #BDBDB5" : "2px solid #B3261E" }}
              >
                <option value="">Escolha…</option>
                {EMPRESAS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            ) : (
              <b>{nomeEmp || "não escolhida"}</b>
            )}
            {!emp && !finalizada ? <span style={{ fontWeight: 500, color: "#B3261E" }}>obrigatória para finalizar</span> : null}
          </label>
          {finalizada ? (
            <div style={{ padding: "8px 10px", borderRadius: 8, background: "#FFF6CC", boxShadow: "inset 0 0 0 1px #E8D27A" }}>
              {os.conexao && os.conexao.conta ? (
                <div style={{ marginBottom: 4 }}>
                  <b>Conectada:</b> conta {os.conexao.conta} · {os.conexao.moniEmpresaNome || "Moni"}
                  {os.conexao.contaNome ? " · " + os.conexao.contaNome : ""}
                </div>
              ) : null}
              <b>Pendência: criar o contrato na Omie</b>
              {nomeEmp ? " em " + nomeEmp : ""} · {brl(m.total)}/mês{m.prazo_meses ? " · " + m.prazo_meses + " meses" : ""}
              {m.inicio ? " · início " + m.inicio : ""}. A conta aparece como contrato pendente em Faturamento › Contratos / Monitoramento; vincule lá quando o contrato existir.
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
