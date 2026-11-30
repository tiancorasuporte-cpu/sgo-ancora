import { createFileRoute } from "@tanstack/react-router";

import { exigirLogin } from "@/sgo/lib/guarda";
import estilo from "@/sgo/telas/os/estilo.css?url";
import { Preventiva } from "@/sgo/telas/preventiva/Preventiva";
import estiloPrev from "@/sgo/telas/preventiva/estilo.css?url";

/** SGO Âncora — Assistência Técnica · Manutenção preventiva. */
export const Route = createFileRoute("/assistencia/preventiva")({
  beforeLoad: exigirLogin,
  ssr: false,
  head: () => ({
    links: [
      { rel: "stylesheet", href: estilo },
      { rel: "stylesheet", href: estiloPrev },
    ],
  }),
  component: Preventiva,
});
