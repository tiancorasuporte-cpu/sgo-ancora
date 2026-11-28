/** Tela "contas-moni" do SGO (isolada): contas monitoradas do Moni × contratos Omie. */
import type { DefTela } from "@/sgo/components/TelaIsolada";

import logica from "./logica.js?raw";
import marcacao from "./marcacao.html?raw";
import meta from "./meta.json";
import estilo from "./estilo.css?raw";

export const tela: DefTela = { id: "contas-moni", endereco: "/telas/contas-moni", marcacao, estilo, logica, meta };
