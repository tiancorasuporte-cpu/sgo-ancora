/** Tela "postos-orcamento": orçamento de postos em 3 passos. As partes são unidas num só código para a tela isolada. */
import type { DefTela } from "@/sgo/components/TelaIsolada";

import calculo from "./calculo.js?raw";
import documentos from "./documentos.js?raw";
import estilo from "./estilo.css?raw";
import logica from "./logica.js?raw";
import marcacao from "./marcacao.html?raw";
import meta from "./meta.json";

const juntar = [calculo.replace(/^export (?=(const|function) )/gm, ""), documentos, logica].join(
  "\n;\n",
);

export const tela: DefTela = {
  id: "postos-orcamento",
  endereco: "/comercial/postos",
  marcacao,
  estilo,
  logica: juntar,
  meta,
};
