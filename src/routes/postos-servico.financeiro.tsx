import { createFileRoute } from "@tanstack/react-router";

import { exigirLogin } from "@/sgo/lib/guarda";
import estilo from "@/sgo/telas/os/estilo.css?url";
import { PostosServico } from "@/sgo/telas/postos-servico/PostosServico";
import estiloPs from "@/sgo/telas/postos-servico/estilo.css?url";

/** SGO Âncora — Postos de Serviço · Análise financeira (custo por posto). */
export const Route = createFileRoute("/postos-servico/financeiro")({
  beforeLoad: exigirLogin,
  ssr: false,
  head: () => ({
    links: [
      { rel: "stylesheet", href: estilo },
      { rel: "stylesheet", href: estiloPs },
    ],
  }),
  component: () => <PostosServico aba="financeiro" />,
});
