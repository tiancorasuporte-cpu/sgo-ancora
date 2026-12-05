import "@tanstack/react-start/server-only";

import { getSetting, setSetting } from "@/db/settings";
import { sendDueReminders } from "@/server/omie/notifications";
import { syncAllOmieApps } from "@/server/omie/sync";

let schedulerStarted = false;

const SCHEDULER_KEY = "__omie_scheduler_started__";

function isSchedulerStarted() {
  return schedulerStarted || Boolean((globalThis as Record<string, unknown>)[SCHEDULER_KEY]);
}

function markSchedulerStarted() {
  schedulerStarted = true;
  (globalThis as Record<string, unknown>)[SCHEDULER_KEY] = true;
}

let notifyInProgress = false;

async function runNotificationsOnce() {
  if (notifyInProgress) return;
  notifyInProgress = true;
  try {
    // Banco fresco na janela D-1/atraso; o gate Omie ao vivo ainda bloqueia pagos.
    // Usa o mesmo lock do sync manual — senão o botão fica em 0% e a Omie recebe 2 syncs juntos.
    try {
      const daysBack = 12;
      const daysAhead = 2;
      console.info("[sync-notify] start", { daysBack, daysAhead });
      await runExclusiveSync(daysBack, daysAhead, undefined, { mode: "quick" });
      lastSyncAt = Date.now();
      console.info("[sync-notify] done");
    } catch (error) {
      console.warn("[scheduler] sync pré-alerta falhou; seguindo com gate Omie ao vivo", error);
    }
    await sendDueReminders();
  } finally {
    notifyInProgress = false;
  }
}
// Evita sync full logo no boot/deploy (travava o botão em "Aguardando… 1%").
let lastSyncAt = Date.now();
let lastNotifySlot = "";

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

function currentHourMinute() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function currentHourSlot() {
  const now = new Date();
  return `${todayKey()}-${String(now.getHours()).padStart(2, "0")}`;
}

let lastDocCleanupDay = "";

/** Uma vez por dia (e na primeira volta depois de ligar): apaga cópias de PDF de cobrança que não servem mais. */
async function cleanupDocStoreDaily() {
  const day = todayKey();
  if (lastDocCleanupDay === day) return;
  lastDocCleanupDay = day;
  try {
    const { cleanupStoredPdfs } = await import("@/server/doc-store");
    const summary = await cleanupStoredPdfs();
    console.info("[doc-store] limpeza", {
      apagados: summary.removed,
      mantidos: summary.kept,
      liberadoMb: Number((summary.freedBytes / 1048576).toFixed(1)),
      ocupadoMb: Number((summary.keptBytes / 1048576).toFixed(1)),
      motivos: summary.reasons,
    });
  } catch (error) {
    console.warn("[doc-store] limpeza falhou; tenta de novo amanhã", error);
  }
}

async function tick() {
  const { isDatabaseConfigured } = await import("@/db/client");
  if (!isDatabaseConfigured()) return;

  void cleanupDocStoreDaily();

  if (process.env["WAHA_BOT_IN_DEV"] !== "true") {
    try {
      const { stopWahaEventsSocket } = await import("@/server/waha-events");
      const { stopWahaWebhookHttpServer } = await import("@/server/waha-webhook-http");
      stopWahaEventsSocket();
      stopWahaWebhookHttpServer();
    } catch {
      // ignore
    }
  }

  try {
    const now = Date.now();
    if (now - lastSyncAt > 6 * 60 * 60 * 1000) {
      // Mesmo modo quick da UI — full com movimentos é pesado demais no agendador.
      await runExclusiveSync(90, 120, undefined, { mode: "quick" });
    }

    const notifyTime = (await getSetting("notification_time")) ?? "09:00";
    const slot = currentHourSlot();
    // Depois do horário configurado, tenta a cada hora (respeita limite horário / remanescentes).
    if (currentHourMinute() >= notifyTime && lastNotifySlot !== slot) {
      lastNotifySlot = slot;
      await runNotificationsOnce();
    }
  } catch (error) {
    console.error("[scheduler]", error);
  }
}

export function startScheduler() {
  // SGO: lista do Moni a cada 15 min e contratos Omie à meia-noite (idempotente: liga uma vez por processo).
  void import("@/sgo/server/moni-agenda").then((m) => m.iniciarAgendaMoni()).catch((e) => console.warn("[scheduler] agenda Moni", e));
  // SGO: no começo do mês abre as OS de manutenção preventiva do mês (confere uma vez por dia).
  void import("@/sgo/server/preventivas").then((m) => m.iniciarAgendaPreventivas()).catch((e) => console.warn("[scheduler] preventivas", e));
  // SGO: situação na Omie (paga, vencida, a vencer...) das OS enviadas — uma vez por dia.
  void import("@/sgo/server/os-receber").then((m) => m.iniciarAgendaReceberOs()).catch((e) => console.warn("[scheduler] os-receber", e));
  // SGO: tickets recorrentes (diária/semanal/mensal) — confere uma vez por dia.
  void import("@/sgo/server/ticket-recorrencias")
    .then((m) => m.iniciarAgendaTicketRecorrencias())
    .catch((e) => console.warn("[scheduler] ticket-recorrencias", e));
  if (isSchedulerStarted()) {
    void ensureWahaWebhook();
    return;
  }
  markSchedulerStarted();

  void tick();
  void ensureWahaWebhook();
  setInterval(() => {
    void tick();
  }, 60_000);
}

async function ensureWahaWebhook() {
  // Bot inbound roda via `npm run bot:listen` — derruba conexões legadas do dev.
  if (process.env["WAHA_BOT_IN_DEV"] !== "true") {
    try {
      const { stopWahaEventsSocket } = await import("@/server/waha-events");
      const { stopWahaWebhookHttpServer } = await import("@/server/waha-webhook-http");
      stopWahaEventsSocket();
      stopWahaWebhookHttpServer();
    } catch {
      // ignore
    }
    return;
  }

  try {
    const { getSetting } = await import("@/db/settings");
    const { isWahaConfigured, registerWahaInboundWebhook } = await import("@/server/waha");
    const { startWahaWebhookHttpServer } = await import("@/server/waha-webhook-http");
    const { startWahaEventsSocket } = await import("@/server/waha-events");
    if (!isWahaConfigured()) return;

    const botEnabled = (await getSetting("whatsapp_bot_enabled")) !== "false";
    if (!botEnabled) return;

    void startWahaEventsSocket();
    startWahaWebhookHttpServer();

    if (process.env["WAHA_BOT_REGISTER_WEBHOOK"] !== "true") {
      console.info("[waha-bot] WebSocket ativo no dev (webhook WAHA desligado).");
      return;
    }

    const publicUrl =
      (await getSetting("public_app_url"))?.trim() ||
      process.env["PUBLIC_APP_URL"]?.trim() ||
      "";
    if (!publicUrl) return;

    const result = await registerWahaInboundWebhook(publicUrl);
    if (!result.ok) {
      console.warn("[waha-bot]", result.error);
      return;
    }
    console.info("[waha-bot] Webhook registrado:", result.webhookUrl);
  } catch (error) {
    console.warn("[waha-bot] Falha ao registrar webhook:", error);
  }
}

type ManualSyncResult = Awaited<ReturnType<typeof syncAllOmieApps>>;

type ManualSyncJob = {
  status: "idle" | "running" | "done";
  startedAt: number | null;
  finishedAt: number | null;
  result: ManualSyncResult | null;
  error: string | null;
  percent: number;
  label: string;
};

type DueSyncProg = {
  ativo: boolean;
  percent: number;
  label: string;
};

/** Progresso ao vivo (mesmo padrão do sync de produtos em sgo-cadastros-sync). */
const DUE_PROG = ((globalThis as Record<string, unknown>)["__sgoDueSyncProg"] ??= {
  ativo: false,
  percent: 0,
  label: "",
}) as DueSyncProg;

let manualSyncJob: ManualSyncJob = {
  status: "idle",
  startedAt: null,
  finishedAt: null,
  result: null,
  error: null,
  percent: 0,
  label: "",
};

/** Mutex síncrono (evita corrida do Promise chain no boot). */
let syncBusy = false;
const syncWaitQueue: Array<() => void> = [];

function snapshotManualSyncJob() {
  return {
    status: manualSyncJob.status,
    startedAt: manualSyncJob.startedAt,
    finishedAt: manualSyncJob.finishedAt,
    result: manualSyncJob.result,
    error: manualSyncJob.error,
    percent: manualSyncJob.percent,
    label: manualSyncJob.label,
  };
}

function publishDueProgress(percent: number, label: string) {
  DUE_PROG.ativo = true;
  DUE_PROG.percent = Math.max(0, Math.min(99, percent));
  DUE_PROG.label = label;
  if (manualSyncJob.status === "running") {
    manualSyncJob.percent = DUE_PROG.percent;
    manualSyncJob.label = label;
  }
}

async function withDueSyncLock<T>(fn: () => Promise<T>): Promise<T> {
  if (syncBusy) {
    await new Promise<void>((resolve) => {
      syncWaitQueue.push(resolve);
    });
  }
  syncBusy = true;
  DUE_PROG.ativo = true;
  try {
    return await fn();
  } finally {
    syncBusy = false;
    DUE_PROG.ativo = syncWaitQueue.length > 0;
    const next = syncWaitQueue.shift();
    next?.();
  }
}

function runExclusiveSync(
  daysBack = 90,
  daysAhead = 120,
  onProgress?: Parameters<typeof syncAllOmieApps>[2],
  options?: Parameters<typeof syncAllOmieApps>[3],
) {
  return withDueSyncLock(async () => {
    lastSyncAt = Date.now();
    const { abandonStaleOpenSyncLogs } = await import("@/db/due-items");
    const abandoned = await abandonStaleOpenSyncLogs();
    if (abandoned > 0) console.warn("[sync] fechou sync_log órfãos:", abandoned);
    return syncAllOmieApps(
      daysBack,
      daysAhead,
      (progress) => {
        publishDueProgress(progress.percent, progress.label);
        onProgress?.(progress);
      },
      options,
    );
  });
}

/** Sync síncrono (scheduler / admin). Preferir `startManualSyncBackground` na UI. */
export async function runManualSync() {
  return runExclusiveSync(90, 120, undefined, { mode: "quick" });
}

/**
 * Dispara o sync Omie sem segurar a conexão HTTP.
 * Padrão parecido com produtos: progresso global ao vivo + fila com mutex.
 * Modo quick na UI (pula movimentos, notas recentes).
 */
export function startManualSyncBackground() {
  if (manualSyncJob.status === "running") {
    return {
      ok: true as const,
      started: false as const,
      alreadyRunning: true as const,
      ...snapshotManualSyncJob(),
    };
  }

  const queued = syncBusy;
  manualSyncJob = {
    status: "running",
    startedAt: Date.now(),
    finishedAt: null,
    result: null,
    error: null,
    percent: queued ? Math.max(2, DUE_PROG.percent) : 2,
    label: queued
      ? DUE_PROG.label || "Na fila — acompanhando sync em andamento..."
      : "Iniciando sincronização rápida...",
  };

  void (async () => {
    try {
      const result = await runExclusiveSync(90, 120, undefined, { mode: "quick" });
      const avisos = (result.results ?? []).flatMap((item) =>
        !item.ok
          ? [item.error || item.appId]
          : "errors" in item && item.errors.length
            ? item.errors
            : [],
      );
      manualSyncJob = {
        status: "done",
        startedAt: manualSyncJob.startedAt,
        finishedAt: Date.now(),
        result,
        error: null,
        percent: 100,
        label: avisos.length
          ? `Concluído com avisos (${avisos.length})`
          : "Sincronização concluída",
      };
      DUE_PROG.ativo = false;
      DUE_PROG.percent = 100;
      DUE_PROG.label = manualSyncJob.label;
      console.info("[sync] manual background done", { avisos: avisos.length, mode: "quick" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha na sincronização";
      manualSyncJob = {
        status: "done",
        startedAt: manualSyncJob.startedAt,
        finishedAt: Date.now(),
        result: null,
        error: message,
        percent: manualSyncJob.percent,
        label: message,
      };
      DUE_PROG.ativo = false;
      DUE_PROG.label = message;
      console.error("[sync] manual background failed", error);
    }
  })();

  return {
    ok: true as const,
    started: true as const,
    alreadyRunning: false as const,
    ...snapshotManualSyncJob(),
  };
}

export function getManualSyncStatus() {
  return snapshotManualSyncJob();
}

export async function runManualNotifications() {
  lastNotifySlot = currentHourSlot();
  return sendDueReminders();
}

export async function ensureDefaultSettings() {
  const { isDatabaseConfigured } = await import("@/db/client");
  if (!isDatabaseConfigured()) return;

  const defaults: Record<string, string> = {
    // Desligado por padrão: já existe outro sistema enviando no horário das 09:00.
    notifications_enabled: "false",
    notification_time: "09:00",
    default_notify_phone: "",
    test_mode_enabled: "true",
    test_notify_phone: "",
    notification_hourly_limit: "12",
    whatsapp_bot_enabled: "true",
  };

  for (const [key, value] of Object.entries(defaults)) {
    const current = await getSetting(key);
    if (current == null) await setSetting(key, value);
  }

  const envTestPhone = process.env["TEST_NOTIFY_PHONE"]?.trim();
  if (envTestPhone) {
    const current = await getSetting("test_notify_phone");
    if (!current) await setSetting("test_notify_phone", envTestPhone);
  }
}
