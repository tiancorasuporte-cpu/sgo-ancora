import { createFileRoute } from "@tanstack/react-router";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { exigirLogin } from "@/sgo/lib/guarda";
import { tela } from "@/sgo/telas/contas-moni";

/** SGO Âncora — Faturamento · Contratos / Monitoramento (contas do Moni × contratos Omie). */
export const Route = createFileRoute("/faturamento/contratos")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: () => <TelaIsolada def={tela} />,
});
