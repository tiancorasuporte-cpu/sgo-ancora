import { createFileRoute } from "@tanstack/react-router";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { exigirLogin } from "@/sgo/lib/guarda";
import { tela } from "@/sgo/telas/relatorios-os";

/** SGO Âncora — Assistência Técnica · Relatório financeiro de OS (só admin ou quem tem "Vê análise financeira da OS"). */
export const Route = createFileRoute("/assistencia/relatorio-financeiro")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: () => <TelaIsolada def={tela} busca="?modo=fin" />,
});
