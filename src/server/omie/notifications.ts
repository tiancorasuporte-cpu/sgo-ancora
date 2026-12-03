import "@tanstack/react-start/server-only";

import { getSetting } from "@/db/settings";
import {
  closeCompanionFiscalDueItems,
  countSuccessfulNotifyPhonesLastHour,
  DEFAULT_OVERDUE_NOTIFICATION_DAYS,
  getDueItemById,
  getDueItemsForNotification,
  getDueItemsForOverdueNotification,
  insertNotificationLog,
  markDueItemNotified,
  markDueItemOverdueNotified,
  updateDueItemStatus,
} from "@/db/due-items";
import type { DueItem } from "@/db/schema";
import type { NotificationKind } from "@/db/schema";
import { APP_NAME } from "@/lib/brand";
import { formatDisplayDate, listOmieApps } from "@/server/omie/client";
import { resolveDueItemPdfWithStatus, resolveDueItemXml } from "@/server/omie/documents";
import { clientDisplayName, clientPhones, getCliente } from "@/server/omie/clients";
import {
  preferPayableDocsPerTitle,
  verifyDueItemOpenLive,
} from "@/server/omie/receivable-live";
import { isOpenReceivableStatus } from "@/server/omie/status";
import {
  sendWhatsAppDocument,
  sendWhatsAppText,
  usesWabaTemplateForCobranca,
} from "@/server/whatsapp";
import { notifyCobrancaViaWabaTemplate } from "@/server/integgri-cobranca";

/** Pausa entre contatos no agendamento automático. */
const DEFAULT_SEND_DELAY_MS = 3_000;
/** Pausa entre contatos no envio manual em lote (UI). */
const DEFAULT_MANUAL_BATCH_DELAY_MS = 1_500;
/** 0 = sem limite horário prático. */
const DEFAULT_HOURLY_LIMIT = 0;
const DEFAULT_MAX_CONTACTS_PER_RUN = 50;
const HARD_MAX_HOURLY_LIMIT = 500;

let notifyInProgress = false;
let notifyStartedAt = 0;
const NOTIFY_LOCK_MAX_MS = 5 * 60_000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function acquireNotifyLock() {
  if (notifyInProgress) {
    const age = notifyStartedAt > 0 ? Date.now() - notifyStartedAt : NOTIFY_LOCK_MAX_MS + 1;
    // Lock sem timestamp (job abortado) ou muito antigo → libera.
    if (age > NOTIFY_LOCK_MAX_MS) {
      console.warn("[notify] lock antigo liberado após timeout", { age, notifyStartedAt });
      notifyInProgress = false;
      notifyStartedAt = 0;
    } else {
      return false;
    }
  }
  notifyInProgress = true;
  notifyStartedAt = Date.now();
  return true;
}

/** Libera lock preso (ex.: job em background abortado). */
export function forceReleaseNotifyLock() {
  notifyInProgress = false;
  notifyStartedAt = 0;
}

function releaseNotifyLock() {
  notifyInProgress = false;
  notifyStartedAt = 0;
}

function sendDelayMs() {
  const raw = process.env["NOTIFICATION_SEND_DELAY_MS"]?.trim();
  const parsed = raw ? Number(raw) : DEFAULT_SEND_DELAY_MS;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_SEND_DELAY_MS;
}

function manualBatchDelayMs() {
  const raw = process.env["NOTIFICATION_MANUAL_BATCH_DELAY_MS"]?.trim();
  const parsed = raw ? Number(raw) : DEFAULT_MANUAL_BATCH_DELAY_MS;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_MANUAL_BATCH_DELAY_MS;
}

function maxContactsPerRun() {
  const raw = process.env["NOTIFICATION_MAX_CONTACTS_PER_RUN"]?.trim();
  const parsed = raw ? Number(raw) : DEFAULT_MAX_CONTACTS_PER_RUN;
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_MAX_CONTACTS_PER_RUN;
  return Math.min(Math.floor(parsed), HARD_MAX_HOURLY_LIMIT);
}

async function hourlyLimit() {
  const fromSetting = (await getSetting("notification_hourly_limit"))?.trim();
  const fromEnv = process.env["NOTIFICATION_HOURLY_LIMIT"]?.trim();
  const raw = fromSetting || fromEnv || String(DEFAULT_HOURLY_LIMIT);
  const parsed = Number(raw);
  // 0 = sem limite horário
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_HOURLY_LIMIT;
  if (parsed === 0) return 0;
  return Math.min(Math.floor(parsed), HARD_MAX_HOURLY_LIMIT);
}

async function remainingHourlyQuota() {
  const limit = await hourlyLimit();
  const used = await countSuccessfulNotifyPhonesLastHour();
  if (limit === 0) {
    return { limit: 0, used, remaining: Number.MAX_SAFE_INTEGER };
  }
  return { limit, used, remaining: Math.max(0, limit - used) };
}

function phoneDigits(value: string) {
  return value.replace(/\D/g, "");
}

/** Telefone BR válido para WhatsApp: celular (11) ou fixo (10), com ou sem DDI 55. */
export function isLikelyWhatsAppMobile(value: string | null | undefined) {
  if (!value) return false;
  let digits = phoneDigits(value);
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }
  return digits.length === 10 || digits.length === 11;
}

export function toWhatsAppChatId(value: string | null | undefined) {
  if (!value) return null;
  let digits = phoneDigits(value);
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  if (digits.length < 12 || digits.length > 15) return null;
  return `${digits}@c.us`;
}

function formatCurrency(amount: number | null) {
  if (amount == null || Number.isNaN(amount)) return "—";
  return amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const TYPE_LABELS: Record<DueItem["itemType"], string> = {
  boleto: "Boleto",
  nfe: "NF-e",
  nfse: "NFS-e",
};

function typeLabel(type: DueItem["itemType"]) {
  return TYPE_LABELS[type] ?? "Documento";
}

export function buildDueReminderMessage(
  item: DueItem,
  dueDateLabel: string,
  options?: {
    testMode?: boolean;
    originalPhone?: string | null;
    manual?: boolean;
    kind?: NotificationKind;
    overdueDays?: number;
  },
) {
  const client = item.clientName?.trim() || "Cliente não identificado";
  const kind = options?.kind ?? "pre_due";
  const overdueDays = options?.overdueDays ?? DEFAULT_OVERDUE_NOTIFICATION_DAYS;

  const intro =
    options?.manual
      ? `Olá! Segue lembrete do documento com vencimento em *${dueDateLabel}*:`
      : options?.testMode
        ? kind === "overdue"
          ? `Este alerta de atraso seria enviado ao cliente *${client}*, mas está em modo teste.`
          : `Este alerta seria enviado ao cliente *${client}*, mas está em modo teste.`
        : kind === "overdue"
          ? `Olá! O documento abaixo venceu em *${dueDateLabel}* (*${overdueDays} dias atrás*) e ainda consta em aberto:`
          : `Olá! O documento abaixo vence amanhã (*${dueDateLabel}*):`;

  const title =
    options?.testMode
      ? "🧪 *[MODO TESTE]*"
      : kind === "overdue"
        ? "⚠️ *Lembrete de documento em atraso*"
        : "🔔 *Lembrete de vencimento*";

  const lines = [
    title,
    "",
    intro,
    "",
    `🏢 *Empresa:* ${item.omieAppName}`,
    `📄 *Tipo:* ${typeLabel(item.itemType)}`,
    item.documentNumber ? `🔢 *Documento:* ${item.documentNumber}` : null,
    `👤 *Cliente:* ${client}`,
    `📅 *Vencimento:* ${dueDateLabel}`,
    `💰 *Valor:* ${formatCurrency(item.amount)}`,
    options?.testMode && options.originalPhone
      ? `📱 *Telefone original:* ${options.originalPhone}`
      : null,
    "",
    `_Mensagem automática — ${APP_NAME}._`,
  ];
  return lines.filter(Boolean).join("\n");
}

export function buildGroupedDueReminderMessage(
  items: DueItem[],
  options?: {
    testMode?: boolean;
    originalPhone?: string | null;
    kind?: NotificationKind;
    overdueDays?: number;
  },
) {
  if (items.length === 1) {
    const item = items[0]!;
    return buildDueReminderMessage(item, formatDisplayDate(item.dueDate), options);
  }

  const kind = options?.kind ?? "pre_due";
  const overdueDays = options?.overdueDays ?? DEFAULT_OVERDUE_NOTIFICATION_DAYS;

  const lines = [
    options?.testMode ? "🧪 *[MODO TESTE]*" : kind === "overdue"
      ? "⚠️ *Lembretes de documentos em atraso*"
      : "🔔 *Lembretes de vencimento*",
    "",
    options?.testMode
      ? `Seriam enviados *${items.length}* alertas para este número, mas está em modo teste:`
      : kind === "overdue"
        ? `Olá! Os *${items.length}* documentos abaixo venceram há *${overdueDays} dias* e ainda constam em aberto:`
        : `Olá! Os *${items.length}* documentos abaixo vencem amanhã:`,
    "",
  ];

  items.forEach((item, index) => {
    lines.push(
      `*${index + 1}.* ${item.clientName?.trim() || "Cliente não identificado"} — ${typeLabel(item.itemType)}`,
      `   📅 ${formatDisplayDate(item.dueDate)} · 💰 ${formatCurrency(item.amount)}${item.documentNumber ? ` · 📄 ${item.documentNumber}` : ""}`,
      `   🏢 ${item.omieAppName}`,
      "",
    );
  });

  if (options?.testMode && options.originalPhone) {
    lines.push(`📱 *Telefone original:* ${options.originalPhone}`);
    lines.push("");
  }

  lines.push(`_Mensagem automática — ${APP_NAME}._`);
  return lines.join("\n");
}

async function enrichDueItem(item: DueItem): Promise<DueItem> {
  if (!item.clientCode) return item;

  const app = listOmieApps().find((entry) => entry.id === item.omieAppId);
  if (!app) return item;

  const client = await getCliente(app, item.clientCode);
  const name = clientDisplayName(client);
  const phones = clientPhones(client);
  // Contato da linha (editável em Vencimentos) manda; Omie só preenche se estiver vazio.
  const primaryPhone = item.clientPhone?.trim() || phones[0] || null;

  if (!name && !primaryPhone) return item;

  return {
    ...item,
    clientName: name ?? item.clientName,
    clientPhone: primaryPhone ?? item.clientPhone,
  };
}

async function resolveItemNotifyPhones(
  item: DueItem,
  options?: {
    /**
     * Envio manual (botão / lote na tela): usa só o telefone da coluna Contato.
     * Sem isso, o cadastro Omie com 2 celulares mandava a cobrança duas vezes.
     */
    preferRowPhone?: boolean;
  },
) {
  const testMode = (await getSetting("test_mode_enabled")) === "true";
  const testPhone = (await getSetting("test_notify_phone"))?.trim() ?? "";
  const fallbackPhone = (await getSetting("default_notify_phone"))?.trim() ?? "";
  const preferRowPhone = options?.preferRowPhone === true;

  let originalPhones: string[] = [];
  if (preferRowPhone && item.clientPhone) {
    originalPhones = [item.clientPhone];
  } else if (item.clientCode) {
    const app = listOmieApps().find((entry) => entry.id === item.omieAppId);
    if (app) {
      const client = await getCliente(app, item.clientCode);
      originalPhones = clientPhones(client);
    }
  }
  if (originalPhones.length === 0 && item.clientPhone) {
    originalPhones = [item.clientPhone];
  }
  if (originalPhones.length === 0 && fallbackPhone) {
    originalPhones = [fallbackPhone];
  }

  if (testMode && testPhone) {
    // Normaliza DDI 55 no número de teste (evita falha silenciosa na Integgri/Meta).
    const normalizedTest =
      toWhatsAppChatId(testPhone)?.replace(/@.*$/, "") ?? phoneDigits(testPhone);
    return {
      phones: [normalizedTest],
      testMode: true,
      originalPhones,
    };
  }

  const mobilePhones = originalPhones.filter((phone) => isLikelyWhatsAppMobile(phone));
  // Manual: no máximo 1 destino (o Contato da linha). Automático mantém todos os celulares Omie.
  const phones = preferRowPhone ? mobilePhones.slice(0, 1) : mobilePhones;
  return {
    phones,
    testMode: false,
    originalPhones,
  };
}

async function sendItemXml(chatId: string, item: DueItem, errors: string[]) {
  const app = listOmieApps().find((entry) => entry.id === item.omieAppId);
  if (!app) return;

  try {
    const document = await resolveDueItemXml(app, item);
    if (!document) {
      errors.push(
        `${item.clientName ?? "Sem cliente"}: XML da nota indisponível no Omie (envio seguiu sem o XML).`,
      );
      return;
    }
    const caption = [
      "XML da nota",
      item.clientName?.trim(),
      item.documentNumber ? `Doc. ${item.documentNumber}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    await sendWhatsAppDocument(chatId, document, caption);
  } catch (error) {
    const err = error instanceof Error ? error.message : "Falha ao enviar XML";
    errors.push(`${item.clientName ?? "Sem cliente"} (XML): ${err}`);
  }
}

async function sendItemPdf(
  chatId: string,
  item: DueItem,
  errors: string[],
  options?: { includeXml?: boolean },
) {
  const app = listOmieApps().find((entry) => entry.id === item.omieAppId);
  if (!app) return;

  const result = await resolveDueItemPdfWithStatus(app, item);
  const label = TYPE_LABELS[item.itemType] ?? "Documento";

  const caption = [
    item.clientName?.trim(),
    (result.documentNumber ?? item.documentNumber) ? `Doc. ${result.documentNumber ?? item.documentNumber}` : null,
    `Venc. ${formatDisplayDate(item.dueDate)}`,
  ]
    .filter(Boolean)
    .join(" · ");

  try {
    if (result.document) {
      await sendWhatsAppDocument(chatId, result.document, caption);
      if (options?.includeXml) await sendItemXml(chatId, item, errors);
      return;
    }
    if (result.link) {
      const lines = [`📎 *${label}*`, caption, "", result.link];
      if (result.barcode) lines.push("", `Linha digitável:\n${result.barcode}`);
      await sendWhatsAppText(chatId, lines.filter(Boolean).join("\n"));
      if (options?.includeXml) await sendItemXml(chatId, item, errors);
      return;
    }
    if (result.status) {
      errors.push(`${item.clientName ?? "Sem cliente"} (${label}): ${result.status}`);
    }
    if (options?.includeXml) await sendItemXml(chatId, item, errors);
  } catch (pdfError) {
    if (result.link) {
      try {
        await sendWhatsAppText(chatId, [`📎 *${label}*`, caption, "", result.link].join("\n"));
        if (options?.includeXml) await sendItemXml(chatId, item, errors);
        return;
      } catch {
        // fallthrough
      }
    }
    const pdfErr = pdfError instanceof Error ? pdfError.message : "Falha ao enviar PDF";
    errors.push(`${item.clientName ?? "Sem cliente"} (${label}): ${pdfErr}`);
    if (options?.includeXml) await sendItemXml(chatId, item, errors);
  }
}

async function sendItemToPhone(
  item: DueItem,
  chatId: string,
  message: string,
  errors: string[],
  options?: { allowPaid?: boolean; includeXml?: boolean },
) {
  if (usesWabaTemplateForCobranca()) {
    // Botão manual / envio avulso → templates envio_para_pagamento_*.
    await notifyCobrancaViaWabaTemplate(chatId, [item.id], {
      kind: "envio",
      allowPaid: options?.allowPaid === true,
    });
    // XML é arquivo avulso (fora do template). Tenta na sequência; se a janela não abrir, só avisa.
    if (options?.includeXml) await sendItemXml(chatId, item, errors);
    return;
  }
  await sendWhatsAppText(chatId, message);
  await sendItemPdf(chatId, item, errors, { includeXml: options?.includeXml });
}

type LiveGateMode = "strict" | "advise";

/** Grava status local quando Omie confirma pago/cancelado (companions fiscais também). */
async function persistClosedFromLive(item: DueItem) {
  const live = await verifyDueItemOpenLive(item);
  if (!live.ok || live.open) return;
  await updateDueItemStatus(item.id, live.closedAs);
  if (live.nCodTitulo) {
    await closeCompanionFiscalDueItems({
      omieAppId: item.omieAppId,
      omieCode: live.nCodTitulo,
      dueDate: item.dueDate,
      status: live.closedAs,
    });
  }
}

/**
 * Omie ao vivo.
 * - strict (automático): pago/API falha → bloqueia; grava status na hora
 * - advise (manual): pago/API falha → avisa e libera; NÃO grava aqui
 *   (grava só depois do WhatsApp ok, senão some da lista sem enviar)
 * - persist:false = só consulta
 */
async function assertDueItemOpenLive(
  item: DueItem,
  mode: LiveGateMode = "strict",
  options?: { persist?: boolean },
): Promise<{ ok: true; warning?: string } | { ok: false; error: string }> {
  // Manual nunca persiste no gate — evita sumir da tela antes/sem o envio.
  const persist = mode === "strict" && options?.persist !== false;
  const live = await verifyDueItemOpenLive(item);

  if (!live.ok) {
    if (mode === "advise") {
      return {
        ok: true,
        warning: `${item.clientName ?? "Sem cliente"} (#${item.id}): não deu para confirmar na Omie (${live.error}).`,
      };
    }
    return {
      ok: false,
      error: `${item.clientName ?? "Sem cliente"} (#${item.id}): não enviado — ${live.error}`,
    };
  }

  if (!live.open) {
    if (persist) {
      await updateDueItemStatus(item.id, live.closedAs);
      if (live.nCodTitulo) {
        await closeCompanionFiscalDueItems({
          omieAppId: item.omieAppId,
          omieCode: live.nCodTitulo,
          dueDate: item.dueDate,
          status: live.closedAs,
        });
      }
    }
    const label = live.status ?? live.closedAs;
    if (mode === "advise") {
      return {
        ok: true,
        warning: `${item.clientName ?? "Sem cliente"} · doc ${item.documentNumber ?? item.id}: Omie indica ${label} (já pago/fechado).`,
      };
    }
    return {
      ok: false,
      error: `${item.clientName ?? "Sem cliente"} (#${item.id}): Omie indica ${label} — cobrança automática bloqueada.`,
    };
  }

  if (!isOpenReceivableStatus(item.status) && mode === "strict") {
    return {
      ok: false,
      error: `${item.clientName ?? "Sem cliente"}: documento não está em aberto (${item.status ?? "sem status"})`,
    };
  }

  if (persist && live.status && live.status !== item.status) {
    await updateDueItemStatus(item.id, live.status);
  }
  return { ok: true };
}

/** Pré-checagem para UI manual: avisos de pago sem bloquear (não grava status). */
export async function previewDueItemsSend(dueItemIds: number[]) {
  const uniqueIds = [...new Set(dueItemIds.filter((id) => Number.isFinite(id) && id > 0))];
  const warnings: string[] = [];
  for (const id of uniqueIds) {
    const row = await getDueItemById(id);
    if (!row) {
      warnings.push(`Documento #${id} não encontrado.`);
      continue;
    }
    const gate = await assertDueItemOpenLive(row, "advise", { persist: false });
    if (gate.ok && gate.warning) warnings.push(gate.warning);
  }
  return { warnings };
}

export async function sendDueItemReminder(
  dueItemId: number,
  options?: { includeXml?: boolean },
) {
  const includeXml = options?.includeXml === true;
  const row = await getDueItemById(dueItemId);
  if (!row) {
    return { ok: false as const, error: "Documento não encontrado." };
  }

  // Manual: avisa se pago, mas não impede; não grava status antes do WhatsApp.
  const liveGate = await assertDueItemOpenLive(row, "advise", { persist: false });
  const warnings: string[] = [];
  if (!liveGate.ok) {
    return { ok: false as const, error: liveGate.error };
  }
  if (liveGate.warning) warnings.push(liveGate.warning);

  const quota = await remainingHourlyQuota();
  if (quota.remaining <= 0) {
    return {
      ok: false as const,
      error: `Limite horário atingido (${quota.used}/${quota.limit} contatos na última hora). Aguarde antes de enviar de novo.`,
    };
  }

  const item = await enrichDueItem(row);
  // Botão "Enviar WhatsApp" da linha: só o Contato editável, não todos os fones do Omie.
  const target = await resolveItemNotifyPhones(item, { preferRowPhone: true });

  if (target.phones.length === 0) {
    return { ok: false as const, error: "Telefone inválido ou ausente no cadastro Omie." };
  }

  const dueDateLabel = formatDisplayDate(item.dueDate);
  const message = buildDueReminderMessage(item, dueDateLabel, {
    testMode: target.testMode,
    originalPhone: target.originalPhones.join(", ") || null,
    manual: !target.testMode,
  });

  const errors: string[] = [];
  let sentPhones = 0;
  let remaining = quota.remaining;

  for (const phone of target.phones) {
    if (remaining <= 0) {
      errors.push(`Limite horário atingido após ${sentPhones} envio(s).`);
      break;
    }

    const chatId = toWhatsAppChatId(phone);
    if (!chatId) {
      errors.push(`Telefone inválido: ${phone}`);
      continue;
    }

    try {
      await sendItemToPhone(item, chatId, message, errors, { allowPaid: true, includeXml });
      await insertNotificationLog({
        dueItemId: item.id,
        phone,
        message,
        success: true,
        kind: "pre_due",
      });
      sentPhones += 1;
      remaining -= 1;
    } catch (error) {
      const err = error instanceof Error ? error.message : "Falha ao enviar";
      await insertNotificationLog({
        dueItemId: item.id,
        phone,
        message,
        success: false,
        error: err,
        kind: "pre_due",
      });
      errors.push(err);
    }
  }

  if (sentPhones === 0) {
    return { ok: false as const, error: errors.join(" | ") || "Falha ao enviar.", warnings };
  }

  if (!target.testMode) {
    await markDueItemNotified(item.id);
  }
  // Só agora alinha status local (pago some da lista depois do envio ok).
  await persistClosedFromLive(item);

  return {
    ok: true as const,
    sentPhones,
    testMode: target.testMode,
    errors: [...warnings, ...errors],
    warnings,
  };
}

type ReminderBatchResult = {
  sent: number;
  skipped: number;
  errors: string[];
};

type PendingGroup = {
  chatId: string;
  phone: string;
  testMode: boolean;
  originalPhones: string[];
  items: DueItem[];
};

async function sendReminderBatch(
  items: DueItem[],
  kind: NotificationKind,
  options: {
    testMode: boolean;
    delayMs: number;
    overdueDays?: number;
    contactBudget: number;
    /** Força template WABA (manual em lote usa envio_*). */
    wabaKind?: "lembrete" | "envio";
    /** Como marcar notificado; padrão segue o kind. */
    markAs?: NotificationKind;
    /** strict = automático (bloqueia pago); advise = manual (avisa e envia). */
    liveGate?: LiveGateMode;
    /** Manual: permite link/PDF mesmo se Omie disser pago. */
    allowPaid?: boolean;
    /** Manual: anexa XML da NF-e/NFS-e quando disponível. */
    includeXml?: boolean;
    /** Manual: só o telefone da coluna Contato (não dispara para todos do Omie). */
    preferRowPhone?: boolean;
  },
): Promise<ReminderBatchResult & { quotaUsed: number }> {
  const liveGateMode: LiveGateMode = options.liveGate ?? "strict";
  const allowPaid = options.allowPaid === true || liveGateMode === "advise";
  const includeXml = options.includeXml === true;
  const preferRowPhone = options.preferRowPhone === true;
  let quota = await remainingHourlyQuota();
  let sent = 0;
  let skipped = 0;
  const errors: string[] = [];
  const contactBudget = Math.max(0, Math.min(options.contactBudget, quota.remaining));

  if (contactBudget <= 0) {
    return {
      sent: 0,
      skipped: items.length,
      errors:
        quota.remaining <= 0
          ? [
              `Limite horário atingido (${quota.used}/${quota.limit} contatos na última hora). Os alertas restantes ficam para a próxima hora.`,
            ]
          : [
              "Limite deste lote atingido (anti-spam Meta). Os alertas restantes ficam para a próxima hora.",
            ],
      quotaUsed: 0,
    };
  }

  const groups = new Map<string, PendingGroup>();

  // Uma cobrança por parcela (boleto > NF) antes de checar Omie / telefone.
  const payableItems = preferPayableDocsPerTitle(items);
  skipped += Math.max(0, items.length - payableItems.length);

  // Resolve telefones + gate Omie ao vivo.
  // Manual (advise): não grava status no gate; automático (strict) grava/bloqueia.
  const prepared = await Promise.all(
    payableItems.map(async (rawItem) => {
      const gate = await assertDueItemOpenLive(rawItem, liveGateMode, {
        persist: liveGateMode === "strict",
      });
      if (!gate.ok) {
        return { ok: false as const, error: gate.error };
      }
      try {
        const item = await enrichDueItem(rawItem);
        const target = await resolveItemNotifyPhones(item, { preferRowPhone });
        if (target.phones.length === 0) {
          return {
            ok: false as const,
            error: `${item.clientName ?? "Sem cliente"}: telefone inválido ou ausente`,
          };
        }
        return { ok: true as const, item, target, warning: gate.warning };
      } catch (error) {
        return {
          ok: false as const,
          error: `${rawItem.clientName ?? "Sem cliente"}: ${
            error instanceof Error ? error.message : "Falha ao preparar envio"
          }`,
        };
      }
    }),
  );

  for (const entry of prepared) {
    if (!entry.ok) {
      skipped += 1;
      errors.push(entry.error);
      continue;
    }
    if (entry.warning) errors.push(entry.warning);
    const { item, target } = entry;
    for (const phone of target.phones) {
      const chatId = toWhatsAppChatId(phone);
      if (!chatId) {
        skipped += 1;
        errors.push(`${item.clientName ?? "Sem cliente"}: telefone inválido (${phone})`);
        continue;
      }

      // Em modo teste o destino é o mesmo número — agrupa pelo cliente original
      // para ainda disparar 1 template por cliente (com pausa), não um megabloco.
      const groupKey = target.testMode
        ? `test:${item.clientCode ?? target.originalPhones[0] ?? item.clientName ?? item.id}`
        : chatId;

      const existing = groups.get(groupKey);
      if (existing) {
        if (!existing.items.some((row) => row.id === item.id)) {
          existing.items.push(item);
        }
      } else {
        groups.set(groupKey, {
          chatId,
          phone,
          testMode: target.testMode,
          originalPhones: target.originalPhones,
          items: [item],
        });
      }
    }
  }

  let groupIndex = 0;
  let quotaUsed = 0;
  let contactsLeft = contactBudget;

  for (const group of groups.values()) {
    if (contactsLeft <= 0 || quota.remaining <= 0) {
      const pendingItems = [...groups.values()]
        .slice(groupIndex)
        .reduce((sum, entry) => sum + entry.items.length, 0);
      skipped += pendingItems;
      errors.push(
        quota.remaining <= 0
          ? `Limite horário atingido (${quota.used}/${quota.limit}). ${pendingItems} alerta(s) ficaram para a próxima hora.`
          : `Limite deste lote (anti-spam Meta). ${pendingItems} alerta(s) ficaram para a próxima hora.`,
      );
      break;
    }

    groupIndex += 1;
    const message = buildGroupedDueReminderMessage(group.items, {
      testMode: group.testMode,
      originalPhone: group.originalPhones.join(", ") || null,
      kind,
      overdueDays: options.overdueDays,
    });

    try {
      let wabaTemplates: string[] = [];
      let deliveredItems = group.items;
      if (usesWabaTemplateForCobranca()) {
        // Pré-vencimento (D-1) → lembrete_*; atraso/cobrança/manual → envio_*.
        // >3 docs no mesmo WhatsApp → vários templates (3+3, 3+2, …).
        const wabaKind =
          options.wabaKind ?? (kind === "pre_due" ? "lembrete" : "envio");
        const result = await notifyCobrancaViaWabaTemplate(
          group.chatId,
          group.items.map((item) => item.id),
          { kind: wabaKind, allowPaid },
        );
        wabaTemplates = result?.templates ?? [];
        const sentIdSet = new Set(result?.sentDueItemIds ?? []);
        deliveredItems = group.items.filter((item) => sentIdSet.has(item.id));
        const missed = group.items.filter((item) => !sentIdSet.has(item.id));
        const resolveErrors = (result?.resolveErrors ?? []).filter(Boolean);
        for (const item of missed) {
          skipped += 1;
          const detail =
            resolveErrors.find((msg) => msg.includes(`#${item.id}`) || msg.includes(String(item.id))) ??
            resolveErrors[0] ??
            "sem link/PDF na Omie ou falha ao montar o template";
          errors.push(
            `${item.clientName ?? "Sem cliente"} (#${item.id}): não entrou no template — ${detail}`,
          );
        }
        if ((result?.plannedMessages ?? 0) > (result?.messages ?? 0)) {
          errors.push(
            `${group.items[0]?.clientName ?? "Cliente"}: parte dos templates falhou (${result?.messages ?? 0}/${result?.plannedMessages ?? 0}).`,
          );
        }
      } else {
        await sendWhatsAppText(group.chatId, message);
        for (const item of group.items) {
          await sendItemPdf(group.chatId, item, errors, { includeXml });
          if (options.delayMs > 0) await sleep(options.delayMs);
        }
      }
      if (includeXml && usesWabaTemplateForCobranca()) {
        for (const item of deliveredItems) {
          await sendItemXml(group.chatId, item, errors);
          if (options.delayMs > 0) await sleep(options.delayMs);
        }
      }

      const markAs = options.markAs ?? kind;
      for (const item of deliveredItems) {
        if (!group.testMode) {
          if (markAs === "overdue") {
            await markDueItemOverdueNotified(item.id);
          } else {
            await markDueItemNotified(item.id);
          }
        }
        await insertNotificationLog({
          dueItemId: item.id,
          phone: group.phone,
          message: usesWabaTemplateForCobranca()
            ? `WABA ${wabaTemplates.join(", ") || "template"} (nome + links)`
            : message,
          success: true,
          kind: markAs,
        });
        // Manual: fecha local só depois do WhatsApp ok (não some sem enviar).
        if (liveGateMode === "advise") {
          await persistClosedFromLive(item);
        }
      }
      sent += deliveredItems.length;
      if (deliveredItems.length > 0) {
        quota = { ...quota, used: quota.used + 1, remaining: Math.max(0, quota.remaining - 1) };
        quotaUsed += 1;
        contactsLeft -= 1;
      }

      if (options.delayMs > 0 && groupIndex < groups.size && contactsLeft > 0 && quota.remaining > 0) {
        await sleep(options.delayMs);
      }
    } catch (error) {
      const err = error instanceof Error ? error.message : "Falha ao enviar";
      const markAs = options.markAs ?? kind;
      for (const item of group.items) {
        await insertNotificationLog({
          dueItemId: item.id,
          phone: group.phone,
          message,
          success: false,
          error: err,
          kind: markAs,
        });
        errors.push(`${item.clientName ?? "Sem cliente"}: ${err}`);
      }
      // Pausa curta em erro (não dobra — travava o lote)
      if (options.delayMs > 0) await sleep(options.delayMs);
    }
  }

  return { sent, skipped, errors, quotaUsed };
}

/** Envio manual em lote (Vencimentos): agrupa por WhatsApp e usa templates envio_*. */
export async function sendSelectedDueItems(
  dueItemIds: number[],
  options?: { includeXml?: boolean },
) {
  if (!acquireNotifyLock()) {
    return {
      ok: false as const,
      error: "Envio já em andamento. Aguarde a conclusão do lote anterior.",
    };
  }

  try {
    const uniqueIds = [...new Set(dueItemIds.filter((id) => Number.isFinite(id) && id > 0))];
    if (!uniqueIds.length) {
      return { ok: false as const, error: "Selecione ao menos um documento." };
    }

    const quota = await remainingHourlyQuota();
    if (quota.remaining <= 0) {
      return {
        ok: false as const,
        error: `Limite horário atingido (${quota.used}/${quota.limit} contatos na última hora). Aguarde antes de enviar de novo.`,
      };
    }

    const rows = await Promise.all(uniqueIds.map((id) => getDueItemById(id)));
    const items = rows.filter((row): row is DueItem => Boolean(row));
    if (!items.length) {
      return { ok: false as const, error: "Nenhum documento válido encontrado." };
    }

    const testMode = (await getSetting("test_mode_enabled")) === "true";
    const contactBudget = Math.min(maxContactsPerRun(), quota.remaining, uniqueIds.length);

    // Manual: avisa se pago, mas não bloqueia. Só o Contato da linha.
    const result = await sendReminderBatch(items, "overdue", {
      testMode,
      delayMs: manualBatchDelayMs(),
      contactBudget,
      wabaKind: "envio",
      markAs: "pre_due",
      liveGate: "advise",
      allowPaid: true,
      includeXml: options?.includeXml === true,
      preferRowPhone: true,
    });

    if (result.sent === 0) {
      return {
        ok: false as const,
        error: result.errors.join(" | ") || "Nenhum envio concluído.",
        sent: 0,
        skipped: result.skipped,
        errors: result.errors,
        testMode,
      };
    }

    return {
      ok: true as const,
      sent: result.sent,
      skipped: result.skipped,
      errors: result.errors,
      testMode,
      contacts: result.quotaUsed,
    };
  } finally {
    releaseNotifyLock();
  }
}

export async function sendDueReminders(targetDate = new Date()) {
  if (!acquireNotifyLock()) {
    return {
      ok: true as const,
      sent: 0,
      skipped: 0,
      errors: ["Envio já em andamento. Aguarde a conclusão do lote anterior."],
      testMode: false,
    };
  }

  try {
    // Default seguro: desligado se a setting não existir (alinhar seed do scheduler).
    const enabled = (await getSetting("notifications_enabled")) ?? "false";
    if (enabled !== "true") {
      return { ok: true as const, sent: 0, skipped: 0, errors: [] as string[], testMode: false };
    }

    const testMode = (await getSetting("test_mode_enabled")) === "true";
    const delayMs = sendDelayMs();
    const overdueDays = DEFAULT_OVERDUE_NOTIFICATION_DAYS;
    const runBudget = maxContactsPerRun();

    const tomorrow = new Date(targetDate);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const targetIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;

    const preDueItems = await getDueItemsForNotification(targetIso);
    const overdueItems = await getDueItemsForOverdueNotification(overdueDays, targetDate);

    // Pré-vencimento primeiro; atraso só com sobra do lote (evita rajada após downtime).
    const preDue = await sendReminderBatch(preDueItems, "pre_due", {
      testMode,
      delayMs,
      contactBudget: runBudget,
      liveGate: "strict",
    });
    const overdueBudget = Math.max(0, runBudget - preDue.quotaUsed);
    const overdue = await sendReminderBatch(overdueItems, "overdue", {
      testMode,
      delayMs,
      overdueDays,
      contactBudget: overdueBudget,
      liveGate: "strict",
    });

    return {
      ok: true as const,
      sent: preDue.sent + overdue.sent,
      skipped: preDue.skipped + overdue.skipped,
      errors: [...preDue.errors, ...overdue.errors],
      testMode,
      preDueSent: preDue.sent,
      overdueSent: overdue.sent,
    };
  } finally {
    releaseNotifyLock();
  }
}
