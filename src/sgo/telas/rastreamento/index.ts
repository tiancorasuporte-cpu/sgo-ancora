/** Tela "rastreamento" do SGO (isolada): rastreadores da Full Track ligados aos contratos da Omie e às contas do Moni. */
import type { DefTela } from "@/sgo/components/TelaIsolada";

import logica from "./logica.js?raw";
import marcacao from "./marcacao.html?raw";
import meta from "./meta.json";
import estilo from "./estilo.css?raw";

export const tela: DefTela = { id: "rastreamento", endereco: "/telas/rastreamento", marcacao, estilo, logica, meta };
