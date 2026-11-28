/** Tela "painel-info" do SGO (isolada): Painel de informações (recados, imagens e vídeos do display). */
import type { DefTela } from "@/sgo/components/TelaIsolada";

import logica from "./logica.js?raw";
import marcacao from "./marcacao.html?raw";
import meta from "./meta.json";
import estilo from "./estilo.css?raw";

export const tela: DefTela = { id: "painel-info", endereco: "/telas/painel-info", marcacao, estilo, logica, meta };
