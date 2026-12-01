/**
 * SGO Âncora — gera o PDF de um orçamento sem abrir a tela de Orçamentos.
 *
 * Uma tela (ex.: CRM) dispara na janela o evento "sgo:pdf-orcamento" com { id, pedido }.
 * Aqui a tela de Orçamentos é montada escondida no endereço /orcamento/ver/<id>?anexo=<pedido>;
 * ela gera o mesmo PDF do "Baixar PDF" e responde com "sgo:pdf-orcamento-pronto"
 * ({ pedido, blob, nome } ou { pedido, erro }). Depois disso a tela escondida é desmontada.
 */
import { useEffect, useMemo, useState } from "react";

import { TelaIsolada } from "@/sgo/components/TelaIsolada";
import { tela } from "@/sgo/telas/orcamentos";

type Pedido = { id: string; pedido: string };

export function GeradorPdfOrcamento() {
  const [atual, setAtual] = useState<Pedido | null>(null);

  useEffect(() => {
    const pedir = (e: Event) => {
      const d = (e as CustomEvent<Pedido>).detail;
      if (d?.id && d?.pedido) setAtual({ id: String(d.id), pedido: String(d.pedido) });
    };
    const pronto = (e: Event) => {
      const p = (e as CustomEvent<{ pedido?: string }>).detail?.pedido;
      setAtual((a) => (a && a.pedido === p ? null : a));
    };
    window.addEventListener("sgo:pdf-orcamento", pedir);
    window.addEventListener("sgo:pdf-orcamento-pronto", pronto);
    return () => {
      window.removeEventListener("sgo:pdf-orcamento", pedir);
      window.removeEventListener("sgo:pdf-orcamento-pronto", pronto);
    };
  }, []);

  // se a tela escondida não responder, libera quem pediu
  useEffect(() => {
    if (!atual) return;
    const t = window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent("sgo:pdf-orcamento-pronto", {
          detail: { pedido: atual.pedido, erro: "tempo esgotado ao gerar o PDF" },
        }),
      );
    }, 30000);
    return () => window.clearTimeout(t);
  }, [atual]);

  const def = useMemo(
    () => (atual ? { ...tela, endereco: "/orcamento/ver/" + encodeURIComponent(atual.id) } : null),
    [atual],
  );
  if (!atual || !def) return null;
  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        left: -10000,
        top: 0,
        width: 900,
        height: 10,
        overflow: "hidden",
        visibility: "hidden",
      }}
    >
      <TelaIsolada
        key={atual.pedido}
        def={def}
        busca={"?anexo=" + encodeURIComponent(atual.pedido)}
      />
    </div>
  );
}
