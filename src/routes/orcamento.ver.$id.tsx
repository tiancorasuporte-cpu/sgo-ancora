import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { exigirLogin } from "@/sgo/lib/guarda";
import { tela } from "@/sgo/telas/orcamentos";

/**
 * SGO Âncora — Orçamento só para ver/imprimir (/orcamento/ver/<id>).
 * Aberto pelo botão "Ver" do CRM e da OS. A tela de Orçamentos roda num endereço
 * virtual; aqui ele vira /orcamento/ver/<id>, que ela reconhece e abre só o documento.
 */
export const Route = createFileRoute("/orcamento/ver/$id")({
  beforeLoad: exigirLogin,
  ssr: false,
  component: VerOrcamento,
});

function VerOrcamento() {
  const { id } = Route.useParams();
  const def = useMemo(
    () => ({ ...tela, endereco: "/orcamento/ver/" + encodeURIComponent(id) }),
    [id],
  );
  return <TelaIsolada def={def} busca="" />;
}
