import { createFileRoute } from "@tanstack/react-router";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { exigirLogin } from "@/sgo/lib/guarda";
import { tela } from "@/sgo/telas/contas-monitoradas";

/** SGO Âncora — Monitoramento · Contas monitoradas (lista do Moni e ficha técnica da conta). */
export const Route = createFileRoute("/monitoramento/contas")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: () => <TelaIsolada def={tela} />,
});
