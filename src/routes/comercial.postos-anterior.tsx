import { createFileRoute } from "@tanstack/react-router";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { exigirLogin } from "@/sgo/lib/guarda";
import { tela } from "@/sgo/telas/postos";

/** SGO Âncora — Comercial · Orçamento de postos, tela anterior (guardada para consulta e volta). */
export const Route = createFileRoute("/comercial/postos-anterior")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: () => <TelaIsolada def={tela} />,
});
