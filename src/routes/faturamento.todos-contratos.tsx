import { createFileRoute } from "@tanstack/react-router";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { exigirLogin } from "@/sgo/lib/guarda";
import { tela } from "@/sgo/telas/contas-moni";

/** SGO Âncora — Faturamento / Contratos · Todos os contratos da Omie (com ou sem conta do Moni). */
export const Route = createFileRoute("/faturamento/todos-contratos")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: () => <TelaIsolada def={tela} busca="?modo=todos" />,
});
