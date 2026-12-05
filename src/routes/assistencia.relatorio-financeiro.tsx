import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { exigirLogin } from "@/sgo/lib/guarda";
import { tela } from "@/sgo/telas/relatorios-os";

/** SGO Âncora — Assistência Técnica · Relatório financeiro. Cada aba (?aba=analise|omie|prev) tem a sua permissão em Usuários. */
export const Route = createFileRoute("/assistencia/relatorio-financeiro")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: RelatorioFinanceiro,
});

function RelatorioFinanceiro() {
  // acompanha a troca de aba pelo menu lateral (mesma rota, só muda o ?aba=)
  const busca = useRouterState({ select: (st) => st.location.searchStr });
  const aba = new URLSearchParams(busca || "").get("aba") || "";
  const ok = /^(analise|omie|prev)$/.test(aba) ? aba : "";
  // a tela é montada uma vez com a aba do endereço; depois a troca de aba vai por evento (sem recarregar a tela)
  const [inicial] = useState(() => "?modo=fin" + (ok ? "&aba=" + ok : ""));
  useEffect(() => {
    if (ok) window.dispatchEvent(new CustomEvent("sgo:relfin-aba", { detail: ok }));
  }, [ok]);
  return <TelaIsolada def={tela} busca={inicial} />;
}
