import { createFileRoute } from "@tanstack/react-router";

import { exigirLogin } from "@/sgo/lib/guarda";
import estiloOs from "@/sgo/telas/os/estilo.css?url";
import estilo from "@/sgo/telas/postos-servico/estilo.css?url";
import { Colaboradores } from "@/sgo/telas/postos-servico/Colaboradores";

/** SGO Âncora — Cadastros › Colaboradores (funcionários e freelancers do Omie). */
export const Route = createFileRoute("/cadastros/colaboradores")({
  beforeLoad: exigirLogin,
  ssr: false,
  head: () => ({ links: [{ rel: "stylesheet", href: estiloOs }, { rel: "stylesheet", href: estilo }] }),
  component: Colaboradores,
});
