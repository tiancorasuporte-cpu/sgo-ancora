import { createFileRoute } from "@tanstack/react-router";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { exigirLogin } from "@/sgo/lib/guarda";
import { tela } from "@/sgo/telas/painel-info";

/** SGO Âncora — Monitoramento · Painel de informações (a líder monta os recados e dá o play). */
export const Route = createFileRoute("/monitoramento/painel")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: () => <TelaIsolada def={tela} />,
});
