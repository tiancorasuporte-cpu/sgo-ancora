import { createFileRoute } from "@tanstack/react-router";

import { exigirLogin } from "@/sgo/lib/guarda";
import { OsFinalizadas } from "@/sgo/telas/os/OsFinalizadas";
import estilo from "@/sgo/telas/os/estilo.css?url";

export const Route = createFileRoute("/assistencia/finalizadas")({
  beforeLoad: exigirLogin,
  ssr: false,
  head: () => ({ links: [{ rel: "stylesheet", href: estilo }] }),
  component: OsFinalizadas,
});
