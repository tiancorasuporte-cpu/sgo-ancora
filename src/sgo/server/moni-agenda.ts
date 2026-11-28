/**
 * SGO Âncora — atualizações automáticas do Moni e dos contratos Omie.
 *
 * - Lista de contas do Moni: a cada 15 minutos (só leitura no Moni).
 * - Contratos da Omie: uma vez por dia, à meia-noite (horário de Brasília). Se o servidor estava
 *   desligado à meia-noite, roda na primeira verificação até as 6h; depois disso espera a próxima noite.
 *
 * Roda dentro do agendador do sistema (verificação a cada minuto). A "reserva" no banco garante que
 * só um processo execute cada atualização, mesmo com mais de um servidor ou reinício.
 * Para desligar (ex.: máquina de testes): MONI_SYNC_AUTO=false no .env.
 */
import "@tanstack/react-start/server-only";

import { sgoSql } from "./d1";

const CHAVE = "__sgo_moni_agenda__";
const MINUTOS_MONI = 15;

type Estado = { timer: ReturnType<typeof setInterval> | null; rodando: { moni: boolean; omie: boolean } };

function estado(): Estado {
  const g = globalThis as Record<string, unknown>;
  if (!g[CHAVE]) g[CHAVE] = { timer: null, rodando: { moni: false, omie: false } } satisfies Estado;
  return g[CHAVE] as Estado;
}

/** Reserva a execução no banco; devolve true se este processo deve rodar agora. */
async function reservar(chave: "moni" | "omie"): Promise<boolean> {
  const sql = sgoSql();
  await sql`insert into sgo.moni_agenda (chave) values (${chave}) on conflict do nothing`;
  const venceu =
    chave === "moni"
      ? sql`(ultimo_em is null or ultimo_em <= now() - make_interval(mins => ${MINUTOS_MONI - 1}))`
      : sql`((ultimo_em is null or (ultimo_em at time zone 'America/Sao_Paulo')::date < (now() at time zone 'America/Sao_Paulo')::date)
             and extract(hour from now() at time zone 'America/Sao_Paulo') < 6)`;
  const r = await sql`
    update sgo.moni_agenda set reservado_em = now()
    where chave = ${chave} and ${venceu}
      and (reservado_em is null or reservado_em < now() - interval '30 minutes')
    returning chave`;
  return r.length > 0;
}

async function rodar(chave: "moni" | "omie") {
  const st = estado();
  if (st.rodando[chave]) return;
  st.rodando[chave] = true;
  try {
    if (!(await reservar(chave))) return;
    const m = await import("./moni-contas");
    const t0 = Date.now();
    if (chave === "moni") {
      const r = await m.sincronizarMoni("automático");
      console.info(`[sgo] Moni atualizado (automático): ${r.contas} contas em ${Date.now() - t0} ms`);
    } else {
      const r = await m.sincronizarContratosOmie("automático (meia-noite)", true);
      console.info(`[sgo] Contratos Omie atualizados (automático): ${r.total} em ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  } catch (e) {
    console.warn(`[sgo] atualização automática ${chave} falhou:`, e instanceof Error ? e.message : e);
  } finally {
    st.rodando[chave] = false;
  }
}

export async function verificarAgendaMoni() {
  if (process.env["MONI_SYNC_AUTO"] === "false") return;
  try {
    const { garantirInstalacao } = await import("./instalar");
    await garantirInstalacao();
  } catch {
    return;
  }
  const { getMoniConfig } = await import("@/server/moni/client");
  if (getMoniConfig()) void rodar("moni");
  void rodar("omie");
}

/** Liga a verificação a cada minuto (uma vez por processo). */
export function iniciarAgendaMoni() {
  const st = estado();
  if (st.timer) return;
  st.timer = setInterval(() => void verificarAgendaMoni(), 60_000);
  setTimeout(() => void verificarAgendaMoni(), 15_000);
}
