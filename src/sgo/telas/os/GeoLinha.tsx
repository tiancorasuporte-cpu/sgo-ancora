import { useEffect, useState } from "react";

import { apiDc } from "@/sgo/lib/dc";

type Tec = { id: string | number; km: number | null; regiao?: string; ha?: string };

type Tel = { numero: string; rotulo?: string; texto?: string };

type Info = {
  resumo: string;
  telefone: string;
  telefones: Tel[];
  contato: string;
  ticketPor: string;
  email: string;
  endereco: string;
};

function soDigitos(v: string) {
  return String(v || "").replace(/\D+/g, "");
}

function waLink(digitos: string) {
  let d = digitos;
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length <= 11) d = `55${d}`;
  return `https://wa.me/${d}`;
}

export function GeoLinha({ osId }: { osId?: string }) {
  const [info, setInfo] = useState<Info | null>(null);

  useEffect(() => {
    if (!osId) return;
    let vivo = true;
    apiDc("GET", "/api/geo/os?id=" + encodeURIComponent(osId))
      .then((r) => {
        if (!vivo || r.__status !== 200) return;
        const w = window as unknown as {
          SGO?: { equipes?: { tecnicos?: Array<Record<string, unknown>> }; geoOs?: { id: string; resumo: string } };
        };
        const lista = w.SGO?.equipes?.tecnicos || [];
        const por = new Map(((r.tecnicos as Tec[]) || []).map((t) => [String(t.id), t]));
        for (const e of lista) {
          const g = por.get(String(e.id));
          e.km = g && g.km != null ? g.km : null;
          e.regiao = g?.regiao || "";
          e.ha = g?.ha || "";
        }
        const resumo = String(r.resumo || "");
        if (w.SGO) w.SGO.geoOs = { id: osId, resumo };
        const telefones = Array.isArray(r.telefones) ? (r.telefones as Tel[]) : [];
        const telefone = String(r.telefone || "").trim();
        setInfo({
          resumo,
          telefone,
          telefones:
            telefones.length > 0
              ? telefones
              : telefone
                ? [{ numero: soDigitos(telefone), texto: telefone, rotulo: "Telefone" }]
                : [],
          contato: String(r.contato || "").trim(),
          ticketPor: String(r.ticketPor || "").trim(),
          email: String(r.email || "").trim(),
          endereco: String(r.endereco || "").trim(),
        });
        window.dispatchEvent(new Event("sgo:pintar"));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [osId]);

  if (!info) return null;
  const temContato = !!(info.telefones.length || info.contato || info.ticketPor || info.email || info.endereco);
  return (
    <div className="z4h" style={{ display: "grid", gap: 6 }}>
      {info.resumo ? <div>{info.resumo}</div> : null}
      {temContato ? (
        <div style={{ display: "grid", gap: 2 }}>
          {info.endereco ? <div>Endereço: {info.endereco}</div> : null}
          {info.ticketPor ? <div>Aberto por: {info.ticketPor}</div> : null}
          {info.contato ? <div>Contato: {info.contato}</div> : null}
          {info.telefones.length ? (
            info.telefones.map((t) => {
              const tel = soDigitos(t.numero || t.texto || "");
              const label = t.rotulo || "Telefone";
              const texto = t.texto || t.numero || tel;
              return (
                <div key={`${label}-${tel}`}>
                  {label}:{" "}
                  {tel.length >= 10 ? (
                    <a href={`tel:${tel}`} style={{ color: "inherit", fontWeight: 700 }}>
                      {texto}
                    </a>
                  ) : (
                    texto
                  )}
                  {tel.length >= 10 ? (
                    <>
                      {" · "}
                      <a href={waLink(tel)} target="_blank" rel="noreferrer" style={{ color: "inherit", fontWeight: 700 }}>
                        WhatsApp
                      </a>
                    </>
                  ) : null}
                </div>
              );
            })
          ) : (
            <div>Telefone: não cadastrado no cliente</div>
          )}
          {info.email ? (
            <div>
              E-mail:{" "}
              <a href={`mailto:${info.email}`} style={{ color: "inherit", fontWeight: 700 }}>
                {info.email}
              </a>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
