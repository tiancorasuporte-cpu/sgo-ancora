/**
 * Reabre boletos gravados como pagos que a Omie ainda mostra em aberto.
 *
 * Contexto: a checagem ao vivo lia o erro "Consumo redundante" da Omie como pagamento e
 * gravava RECEBIDO logo após o envio manual; o link /d/* passava a dizer "já foi pago".
 *
 *   bun scripts/reabrir-titulos-abertos-na-omie.ts              # só lista
 *   bun scripts/reabrir-titulos-abertos-na-omie.ts --aplicar    # reabre boleto + notas
 *   opções: --dias=7 (janela pelo último status gravado)  --limite=1000
 */
import { reloadEnvFromFile } from "../src/db/client";
import { reopenWronglyClosedDueItems } from "../src/server/omie/receivable-live";

reloadEnvFromFile();

function numberArg(name: string, fallback: number) {
  const raw = process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];
  const parsed = raw ? Number(raw) : fallback;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const apply = process.argv.includes("--aplicar");
const days = numberArg("dias", 7);
const limit = numberArg("limite", 1000);

console.log(
  `${apply ? "APLICANDO" : "Simulação (nada é gravado)"} — boletos dados como pagos nos últimos ${days} dia(s)`,
);

const result = await reopenWronglyClosedDueItems({
  days,
  limit,
  apply,
  onProgress: (done, total) => {
    if (done % 25 === 0 || done === total) console.log(`  conferidos na Omie: ${done}/${total}`);
  },
});

console.log("");
for (const row of result.wronglyClosed) {
  console.log(
    `- #${row.id} ${row.omieAppName} · ${row.clientName ?? "sem cliente"} · doc ${row.documentNumber ?? "?"} · venc ${row.dueDate} · banco ${row.localStatus} → Omie ${row.liveStatus}`,
  );
}
for (const row of result.unconfirmed.slice(0, 20)) {
  console.log(`? #${row.id} não confirmado: ${row.error}`);
}
if (result.unconfirmed.length > 20) console.log(`? ... e mais ${result.unconfirmed.length - 20} não confirmados`);

console.log("");
console.log(`Conferidos: ${result.checked}`);
console.log(`Pagos de verdade (mantidos): ${result.confirmedPaid}`);
console.log(`Em aberto na Omie (fechados indevidamente): ${result.wronglyClosed.length}`);
console.log(`Não confirmados (mantidos): ${result.unconfirmed.length}`);
console.log(
  apply
    ? `Linhas reabertas (boleto + notas): ${result.reopenedRows}`
    : "Nada foi gravado. Rode com --aplicar para reabrir.",
);
process.exit(0);
