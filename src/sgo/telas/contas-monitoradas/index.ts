/** Tela "contas-monitoradas" do SGO (isolada): lista das contas do Moni e ficha técnica de cada uma. */
import type { DefTela } from "@/sgo/components/TelaIsolada";

import logica from "./logica.js?raw";
import marcacao from "./marcacao.html?raw";
import meta from "./meta.json";
import estilo from "./estilo.css?raw";

export const tela: DefTela = { id: "contas-monitoradas", endereco: "/telas/contas-monitoradas", marcacao, estilo, logica, meta };
