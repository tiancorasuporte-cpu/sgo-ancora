import { createFileRoute } from "@tanstack/react-router";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { exigirLogin } from "@/sgo/lib/guarda";
import { tela } from "@/sgo/telas/rastreamento";

/** SGO Âncora — Monitoramento · Rastreamento (rastreadores da Full Track × contratos Omie × contas do Moni). */
export const Route = createFileRoute("/monitoramento/rastreamento")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: () => <TelaIsolada def={tela} />,
});
