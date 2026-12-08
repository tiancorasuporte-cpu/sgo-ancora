import { getDb, type DueItem, type DueItemType, type NotificationKind } from "./schema";
import { CLOSED_STATUS_SQL_LIST, OPEN_STATUS_SQL_LIST } from "@/server/omie/status";

type DueItemRow = {
  id: number;
  omie_app_id: string;
  omie_app_name: string;
  item_type: string;
  omie_code: number | null;
  integration_code: string | null;
  document_number: string | null;
  client_code: number | null;
  client_name: string | null;
  client_phone: string | null;
  due_date: string;
  issue_date: string | null;
  amount: string | null;
  status: string | null;
  notified_at: string | null;
  overdue_notified_at: string | null;
  synced_at: string;
};

function toIsoDate(value: unknown) {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  if (text.includes("T")) return text.slice(0, 10);
  return text;
}

function toIsoDateTime(value: unknown) {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  const text = String(value).trim();
  if (!text) return "";
  const normalized = text.includes("T") ? text : text.replace(" ", "T");
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  return text;
}

function toDueItem(row: DueItemRow): DueItem {
  return {
    id: row.id,
    omieAppId: row.omie_app_id,
    omieAppName: row.omie_app_name,
    itemType: row.item_type as DueItemType,
    omieCode: row.omie_code == null ? null : Number(row.omie_code),
    integrationCode: row.integration_code,
    documentNumber: row.document_number,
    clientCode: row.client_code == null ? null : Number(row.client_code),
    clientName: row.client_name,
    clientPhone: row.client_phone,
    dueDate: toIsoDate(row.due_date),
    issueDate: row.issue_date ? toIsoDate(row.issue_date) : null,
    amount: row.amount == null ? null : Number(row.amount),
    status: row.status,
    notifiedAt: row.notified_at ? toIsoDate(row.notified_at) : null,
    overdueNotifiedAt: row.overdue_notified_at ? toIsoDate(row.overdue_notified_at) : null,
    syncedAt: toIsoDate(row.synced_at),
  };
}

export async function updateDueItemsClientPhone(input: {
  omieAppId: string;
  clientCode: number;
  clientPhone: string;
}) {
  const db = await getDb();
  const phone = input.clientPhone.replace(/\D/g, "");
  await db`
    update due_items
    set client_phone = ${phone}
    where omie_app_id = ${input.omieAppId}
      and client_code = ${input.clientCode}
  `;
}

/** Telefone já gravado para o cliente neste app (evita ConsultarCliente no sync). */
export async function findStoredClientPhone(omieAppId: string, clientCode: number) {
  const db = await getDb();
  const [row] = await db<{ client_phone: string | null }[]>`
    select client_phone
    from due_items
    where omie_app_id = ${omieAppId}
      and client_code = ${clientCode}
      and nullif(trim(client_phone), '') is not null
    order by synced_at desc
    limit 1
  `;
  const phone = String(row?.client_phone ?? "").replace(/\D/g, "");
  return phone.length >= 10 ? phone : null;
}

export async function upsertDueItem(input: {
  omieAppId: string;
  omieAppName: string;
  itemType: DueItemType;
  omieCode: number | null;
  integrationCode: string | null;
  documentNumber: string | null;
  clientCode: number | null;
  clientName: string | null;
  clientPhone: string | null;
  dueDate: string;
  issueDate?: string | null;
  amount: number | null;
  status: string | null;
}) {
  const db = await getDb();
  const issueDate = input.issueDate?.trim() || null;
  await db`
    insert into due_items (
      omie_app_id, omie_app_name, item_type, omie_code, integration_code,
      document_number, client_code, client_name, client_phone, due_date, issue_date, amount, status, synced_at
    ) values (
      ${input.omieAppId}, ${input.omieAppName}, ${input.itemType}, ${input.omieCode},
      ${input.integrationCode}, ${input.documentNumber}, ${input.clientCode}, ${input.clientName},
      ${input.clientPhone}, ${input.dueDate}, ${issueDate}, ${input.amount}, ${input.status}, now()
    )
    on conflict (omie_app_id, item_type, omie_code, due_date) do update set
      omie_app_name = excluded.omie_app_name,
      integration_code = excluded.integration_code,
      document_number = excluded.document_number,
      client_code = coalesce(excluded.client_code, due_items.client_code),
      client_name = coalesce(nullif(trim(excluded.client_name), ''), due_items.client_name),
      client_phone = coalesce(nullif(trim(excluded.client_phone), ''), due_items.client_phone),
      issue_date = coalesce(excluded.issue_date, due_items.issue_date),
      amount = excluded.amount,
      status = excluded.status,
      synced_at = now()
  `;
}


export async function listDueItems(filters?: {
  currentMonthOnly?: boolean;
  from?: string;
  to?: string;
  itemType?: DueItemType;
  omieAppId?: string;
  openOnly?: boolean;
  /** Só quitados/cancelados (aba Recebidos). Ignora openOnly. */
  closedOnly?: boolean;
}) {
  const db = await getDb();
  const currentMonthOnly = filters?.currentMonthOnly !== false;
  const closedOnly = filters?.closedOnly === true;
  const openOnly = !closedOnly && filters?.openOnly !== false;
  const statusFilter = closedOnly
    ? db`and upper(trim(coalesce(status, ''))) in ${db(CLOSED_STATUS_SQL_LIST)}`
    : openOnly
      ? db`and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}`
      : db``;

  const rows = closedOnly
    ? await db<DueItemRow[]>`
        select *
        from due_items
        where upper(trim(coalesce(status, ''))) in ${db(CLOSED_STATUS_SQL_LIST)}
          and (
            (
              due_date >= current_date - interval '90 days'
              and due_date <= current_date + interval '120 days'
            )
            or synced_at >= now() - interval '45 days'
          )
        order by synced_at desc nulls last, due_date desc, client_name asc
      `
    : currentMonthOnly
      ? await db<DueItemRow[]>`
          select *
          from due_items
          where due_date >= date_trunc('month', current_date)::date
            and due_date <= (date_trunc('month', current_date) + interval '1 month' - interval '1 day')::date
            ${statusFilter}
          order by due_date asc, client_name asc
        `
      : await db<DueItemRow[]>`
          select *
          from due_items
          where due_date >= current_date - interval '90 days'
            and due_date <= current_date + interval '120 days'
            ${statusFilter}
          order by due_date asc, client_name asc
        `;

  return rows
    .map(toDueItem)
    .filter((item) => {
      if (filters?.from && item.dueDate < filters.from) return false;
      if (filters?.to && item.dueDate > filters.to) return false;
      if (filters?.itemType && item.itemType !== filters.itemType) return false;
      if (filters?.omieAppId && item.omieAppId !== filters.omieAppId) return false;
      return true;
    });
}

export async function getDueItemById(id: number) {
  const db = await getDb();
  const rows = await db<DueItemRow[]>`
    select *
    from due_items
    where id = ${id}
    limit 1
  `;
  const row = rows[0];
  return row ? toDueItem(row) : null;
}

export const DEFAULT_OVERDUE_NOTIFICATION_DAYS = 10;

export async function getDueItemsForNotification(targetDate: string) {
  const db = await getDb();
  const rows = await db<DueItemRow[]>`
    select *
    from due_items
    where due_date = ${targetDate}::date
      and notified_at is null
      and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      and not exists (
        select 1
        from notification_log nl
        where nl.due_item_id = due_items.id
          and nl.success = true
          and coalesce(nl.kind, 'pre_due') = 'pre_due'
          and nl.sent_at >= current_date
      )
    order by omie_app_name, client_name
  `;
  return rows.map(toDueItem);
}

export async function getDueItemsForOverdueNotification(
  overdueDays = DEFAULT_OVERDUE_NOTIFICATION_DAYS,
  referenceDate = new Date(),
) {
  const db = await getDb();
  const target = new Date(referenceDate);
  target.setDate(target.getDate() - overdueDays);
  const targetIso = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}-${String(target.getDate()).padStart(2, "0")}`;

  const rows = await db<DueItemRow[]>`
    select *
    from due_items
    where due_date = ${targetIso}::date
      and overdue_notified_at is null
      and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      and not exists (
        select 1
        from notification_log nl
        where nl.due_item_id = due_items.id
          and nl.success = true
          and nl.kind = 'overdue'
      )
    order by omie_app_name, client_name
  `;
  return rows.map(toDueItem);
}

export async function markDueItemNotified(id: number) {
  const db = await getDb();
  await db`update due_items set notified_at = now() where id = ${id}`;
}

export async function markDueItemOverdueNotified(id: number) {
  const db = await getDb();
  await db`update due_items set overdue_notified_at = now() where id = ${id}`;
}

/** Atualiza status local (ex.: após checagem Omie ao vivo). */
export async function updateDueItemStatus(id: number, status: string) {
  const db = await getDb();
  const cleaned = status.trim().slice(0, 80);
  if (!cleaned) return;
  await db`
    update due_items
    set status = ${cleaned}, synced_at = now()
    where id = ${id}
  `;
}

/**
 * Fecha todos os due_items da mesma parcela (boleto + NF) quando o título foi quitado.
 */
export async function closeCompanionFiscalDueItems(input: {
  omieAppId: string;
  omieCode: number;
  dueDate: string;
  status?: string;
}) {
  const db = await getDb();
  const status = (input.status?.trim() || "RECEBIDO").slice(0, 80);
  const due = input.dueDate.slice(0, 10);
  if (!input.omieCode || !due) return 0;
  const rows = await db<{ id: number }[]>`
    update due_items
    set status = ${status}, synced_at = now()
    where omie_app_id = ${input.omieAppId}
      and omie_code = ${input.omieCode}
      and due_date = ${due}::date
      and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
    returning id
  `;
  return rows.length;
}

/** Após boletos marcados RECEBIDO, fecha companions fiscais abertos do mesmo título. */
export async function closeFiscalCompanionsOfPaidBoletos() {
  const db = await getDb();
  const rows = await db<{ id: number }[]>`
    update due_items f
    set status = 'RECEBIDO', synced_at = now()
    where f.item_type in ('nfe', 'nfse')
      and f.omie_code is not null
      and upper(trim(coalesce(f.status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      and exists (
        select 1
        from due_items b
        where b.item_type = 'boleto'
          and b.omie_app_id = f.omie_app_id
          and b.omie_code = f.omie_code
          and b.due_date = f.due_date
          and upper(trim(coalesce(b.status, ''))) not in ${db(OPEN_STATUS_SQL_LIST)}
          and upper(trim(coalesce(b.status, ''))) <> ''
      )
    returning f.id
  `;
  return rows.length;
}

/**
 * Fecha NF-e/NFS-e abertas cujo título (omie_code) não está mais na lista Omie de
 * contas a receber em aberto — mesmo critério dos boletos stale.
 * Só atua quando existe boleto do mesmo código (evita fechar NF pura sem título).
 */
export async function closeStaleFiscalCompanions(input: {
  omieAppId: string;
  from: string;
  to: string;
  openOmieCodes: number[];
}) {
  const db = await getDb();
  const codes = input.openOmieCodes.filter((code) => Number.isFinite(code) && code > 0);

  if (codes.length === 0) {
    const rows = await db<{ id: number }[]>`
      update due_items f
      set status = 'RECEBIDO', synced_at = now()
      where f.omie_app_id = ${input.omieAppId}
        and f.due_date between ${input.from}::date and ${input.to}::date
        and f.item_type in ('nfe', 'nfse')
        and f.omie_code is not null
        and upper(trim(coalesce(f.status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
        and exists (
          select 1 from due_items b
          where b.item_type = 'boleto'
            and b.omie_app_id = f.omie_app_id
            and b.omie_code = f.omie_code
            and b.due_date = f.due_date
        )
      returning f.id
    `;
    return rows.length;
  }

  const rows = await db<{ id: number }[]>`
    update due_items f
    set status = 'RECEBIDO', synced_at = now()
    where f.omie_app_id = ${input.omieAppId}
      and f.due_date between ${input.from}::date and ${input.to}::date
      and f.item_type in ('nfe', 'nfse')
      and f.omie_code is not null
      and upper(trim(coalesce(f.status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      and not (f.omie_code = any(${codes}))
      and exists (
        select 1 from due_items b
        where b.item_type = 'boleto'
          and b.omie_app_id = f.omie_app_id
          and b.omie_code = f.omie_code
          and b.due_date = f.due_date
      )
    returning f.id
  `;
  return rows.length;
}

/** Marca como RECEBIDO itens que sumiram da lista de títulos em aberto do Omie. */
export async function markStaleOpenDueItems(input: {
  omieAppId: string;
  from: string;
  to: string;
  openOmieCodes: number[];
}) {
  const db = await getDb();
  const codes = input.openOmieCodes.filter((code) => Number.isFinite(code) && code > 0);
  let closedBoletos = 0;
  if (codes.length === 0) {
    const rows = await db<{ count: number }[]>`
      update due_items
      set status = 'RECEBIDO', synced_at = now()
      where omie_app_id = ${input.omieAppId}
        and due_date between ${input.from}::date and ${input.to}::date
        and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
        and item_type = 'boleto'
      returning 1
    `;
    closedBoletos = rows.length;
  } else {
    const rows = await db<{ count: number }[]>`
      update due_items
      set status = 'RECEBIDO', synced_at = now()
      where omie_app_id = ${input.omieAppId}
        and due_date between ${input.from}::date and ${input.to}::date
        and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
        and item_type = 'boleto'
        and (omie_code is null or not (omie_code = any(${codes})))
      returning 1
    `;
    closedBoletos = rows.length;
  }

  const closedFiscal = await closeStaleFiscalCompanions(input);
  const closedCompanions = await closeFiscalCompanionsOfPaidBoletos();
  return closedBoletos + closedFiscal + closedCompanions;
}

/** Status de título pago (cancelado fica de fora: não se reabre). */
const PAID_STATUS_SQL_LIST = ["RECEBIDO", "BAIXADO", "LIQUIDADO", "PAGO"] as const;

/** Boletos gravados como pagos nos últimos dias — para reconferir na Omie (fechamento indevido). */
export async function listRecentlyPaidBoletos(days = 7, limit = 1000) {
  const db = await getDb();
  const safeDays = Math.max(1, Math.min(90, Math.floor(days)));
  const lim = Math.max(1, Math.min(5000, Math.floor(limit)));
  const rows = await db<DueItemRow[]>`
    select *
    from due_items
    where item_type = 'boleto'
      and omie_code is not null
      and upper(trim(coalesce(status, ''))) in ${db(PAID_STATUS_SQL_LIST)}
      and synced_at >= now() - (${safeDays}::int * interval '1 day')
    order by synced_at desc, id desc
    limit ${lim}
  `;
  return rows.map(toDueItem);
}

/**
 * Reabre boleto + notas da mesma parcela que estavam como pagos, quando a Omie
 * confirma que o título segue em aberto.
 */
export async function reopenDueItemsOfTitle(input: {
  omieAppId: string;
  omieCode: number;
  dueDate: string;
  status: string;
}) {
  const db = await getDb();
  const status = input.status.trim().toUpperCase().slice(0, 80);
  const due = input.dueDate.slice(0, 10);
  if (!input.omieCode || !due || !status) return 0;
  const rows = await db<{ id: number }[]>`
    update due_items
    set status = ${status}, synced_at = now()
    where omie_app_id = ${input.omieAppId}
      and omie_code = ${input.omieCode}
      and due_date = ${due}::date
      and upper(trim(coalesce(status, ''))) in ${db(PAID_STATUS_SQL_LIST)}
    returning id
  `;
  return rows.length;
}

/** IDs em aberto (boletos primeiro) para reconciliação ao vivo na Omie. */
export async function listOpenBoletosForLiveReconcile(limit = 80) {
  const db = await getDb();
  const lim = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows = await db`
    select *
    from due_items
    where item_type = 'boleto'
      and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      and omie_code is not null
      and due_date <= (current_date + 7)
    order by
      case when due_date < current_date then 0 else 1 end,
      due_date asc,
      id asc
    limit ${lim}
  `;
  return (rows as DueItemRow[]).map(toDueItem);
}

/**
 * Fecha só NF-e/NFS-e canceladas/denegadas.
 * Não fecha status vazio nem "F" (na Omie fiscal = faturada/autorizada, ainda cobrável).
 * Também não fecha se o boleto companheiro da mesma parcela ainda está em aberto.
 */
export async function closeNonOpenInvoiceDueItems() {
  const db = await getDb();
  const rows = await db<{ count: number }[]>`
    update due_items f
    set status = 'CANCELADO', synced_at = now()
    where f.item_type in ('nfe', 'nfse')
      and upper(trim(coalesce(f.status, ''))) in ('C', 'D', 'DENEGADA', 'DENEGADO')
      and not exists (
        select 1
        from due_items b
        where b.item_type = 'boleto'
          and b.omie_app_id = f.omie_app_id
          and b.omie_code is not null
          and f.omie_code is not null
          and b.omie_code = f.omie_code
          and b.due_date = f.due_date
          and upper(trim(coalesce(b.status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      )
    returning 1
  `;
  return rows.length;
}

/** Nome do boleto da mesma parcela — usado para alinhar companion fiscal na busca. */
export async function findBoletoCompanionClientName(
  omieAppId: string,
  omieCode: number,
  dueDate: string,
) {
  const db = await getDb();
  const due = dueDate.slice(0, 10);
  if (!omieAppId || !omieCode || !due) return null;
  const rows = await db<{ client_name: string | null }[]>`
    select client_name
    from due_items
    where omie_app_id = ${omieAppId}
      and item_type = 'boleto'
      and omie_code = ${omieCode}
      and due_date = ${due}::date
      and client_name is not null
      and trim(client_name) <> ''
    order by id desc
    limit 1
  `;
  return rows[0]?.client_name?.trim() || null;
}

/** Copia nome/telefone do boleto para NF-e/NFS-e da mesma parcela quando divergem. */
export async function alignFiscalCompanionClientNames() {
  const db = await getDb();
  const rows = await db<{ count: number }[]>`
    update due_items f
    set
      client_name = b.client_name,
      client_code = coalesce(b.client_code, f.client_code),
      client_phone = coalesce(nullif(trim(b.client_phone), ''), f.client_phone),
      synced_at = now()
    from due_items b
    where f.item_type in ('nfe', 'nfse')
      and b.item_type = 'boleto'
      and b.omie_app_id = f.omie_app_id
      and b.omie_code is not null
      and f.omie_code is not null
      and b.omie_code = f.omie_code
      and b.due_date = f.due_date
      and b.client_name is not null
      and trim(b.client_name) <> ''
      and f.client_name is distinct from b.client_name
    returning 1
  `;
  return rows.length;
}

/** Reabre NF-e/NFS-e marcadas RECEBIDO cujo boleto da mesma parcela ainda está em aberto. */
export async function reopenFiscalCompanionsOfOpenBoletos() {
  const db = await getDb();
  const rows = await db<{ count: number }[]>`
    update due_items f
    set
      status = coalesce(nullif(trim(b.status), ''), 'A VENCER'),
      synced_at = now()
    from due_items b
    where f.item_type in ('nfe', 'nfse')
      and b.item_type = 'boleto'
      and b.omie_app_id = f.omie_app_id
      and b.omie_code is not null
      and f.omie_code is not null
      and b.omie_code = f.omie_code
      and b.due_date = f.due_date
      and upper(trim(coalesce(f.status, ''))) in ${db(PAID_STATUS_SQL_LIST)}
      and upper(trim(coalesce(b.status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
    returning 1
  `;
  return rows.length;
}

/**
 * Remove NFS-e fantasmas: mesma parcela/título (ou mesmo nº+cliente+venc.) que já tem NF-e.
 * Surgiam quando o título de produto vinha com nCodOS e o companion virava NFS-e.
 */
export async function purgeGhostNfseDueItems() {
  const db = await getDb();
  const rows = await db<{ id: number }[]>`
    delete from due_items d
    where d.item_type = 'nfse'
      and exists (
        select 1
        from due_items n
        where n.item_type = 'nfe'
          and n.omie_app_id = d.omie_app_id
          and (
            (
              n.omie_code is not null
              and d.omie_code is not null
              and n.omie_code = d.omie_code
              and n.due_date = d.due_date
            )
            or (
              n.document_number is not null
              and d.document_number is not null
              and nullif(ltrim(n.document_number, '0'), '') is not null
              and nullif(ltrim(n.document_number, '0'), '') = nullif(ltrim(d.document_number, '0'), '')
              and n.client_name is not distinct from d.client_name
              and n.due_date = d.due_date
            )
          )
      )
    returning d.id
  `;
  return rows.length;
}

export async function insertNotificationLog(input: {
  dueItemId: number;
  phone: string;
  message: string;
  success: boolean;
  error?: string | null;
  kind?: NotificationKind;
}) {
  const db = await getDb();
  await db`
    insert into notification_log (due_item_id, phone, message, success, error, kind)
    values (${input.dueItemId}, ${input.phone}, ${input.message}, ${input.success}, ${input.error ?? null}, ${input.kind ?? "pre_due"})
  `;
}

/** Contatos distintos com envio bem-sucedido na última hora (anti-spam). */
export async function countSuccessfulNotifyPhonesLastHour() {
  const db = await getDb();
  const rows = await db<{ total: number }[]>`
    select count(distinct phone)::int as total
    from notification_log
    where success = true
      and sent_at >= now() - interval '1 hour'
  `;
  return rows[0]?.total ?? 0;
}

export type NotificationLogEntry = {
  id: number;
  dueItemId: number;
  phone: string;
  message: string;
  success: boolean;
  error: string | null;
  sentAt: string;
  kind: NotificationKind;
  clientName: string | null;
  omieAppName: string | null;
  documentNumber: string | null;
  dueDate: string | null;
  itemType: DueItemType | null;
};

type NotificationLogRow = {
  id: number;
  due_item_id: number;
  phone: string;
  message: string;
  success: boolean;
  error: string | null;
  sent_at: string;
  kind: string | null;
  client_name: string | null;
  omie_app_name: string | null;
  document_number: string | null;
  due_date: string | null;
  item_type: string | null;
};

function toNotificationLogEntry(row: NotificationLogRow): NotificationLogEntry {
  return {
    id: row.id,
    dueItemId: row.due_item_id,
    phone: row.phone,
    message: row.message,
    success: row.success,
    error: row.error,
    sentAt: toIsoDateTime(row.sent_at),
    kind: row.kind === "overdue" ? "overdue" : "pre_due",
    clientName: row.client_name,
    omieAppName: row.omie_app_name,
    documentNumber: row.document_number,
    dueDate: row.due_date ? toIsoDate(row.due_date) : null,
    itemType: (row.item_type as DueItemType | null) ?? null,
  };
}

export type NotificationLogFilters = {
  page?: number;
  pageSize?: number;
  client?: string | null;
  appId?: string | null;
  itemType?: DueItemType | "all" | null;
  kind?: NotificationKind | "all" | null;
  status?: "all" | "ok" | "fail" | null;
  sentFrom?: string | null;
  sentTo?: string | null;
  phone?: string | null;
};

export async function listNotificationLogsPaginated(filters: NotificationLogFilters = {}) {
  const db = await getDb();
  const pageSize = Math.max(1, Math.min(100, filters.pageSize ?? 15));
  const safePage = Math.max(1, filters.page ?? 1);
  const offset = (safePage - 1) * pageSize;

  const client = filters.client?.trim() || null;
  const clientLike = client ? `%${client}%` : null;
  const appId = filters.appId?.trim() || null;
  const itemType =
    filters.itemType && filters.itemType !== "all" ? filters.itemType : null;
  const kind = filters.kind && filters.kind !== "all" ? filters.kind : null;
  const status = filters.status && filters.status !== "all" ? filters.status : null;
  const sentFrom = filters.sentFrom?.trim() || null;
  const sentTo = filters.sentTo?.trim() || null;
  const phoneDigits = filters.phone?.replace(/\D/g, "") || null;
  const phoneLike = phoneDigits ? `%${phoneDigits}%` : null;

  const whereSql = db`
    from notification_log nl
    join due_items di on di.id = nl.due_item_id
    where (${clientLike}::text is null or coalesce(di.client_name, '') ilike ${clientLike})
      and (${appId}::text is null or di.omie_app_id = ${appId})
      and (${itemType}::text is null or di.item_type = ${itemType})
      and (${kind}::text is null or coalesce(nl.kind, 'pre_due') = ${kind})
      and (
        ${status}::text is null
        or (${status} = 'ok' and nl.success = true)
        or (${status} = 'fail' and nl.success = false)
      )
      and (${sentFrom}::date is null or nl.sent_at::date >= ${sentFrom}::date)
      and (${sentTo}::date is null or nl.sent_at::date <= ${sentTo}::date)
      and (${phoneLike}::text is null or regexp_replace(nl.phone, '\\D', '', 'g') like ${phoneLike})
  `;

  const countRows = await db<{ total: number }[]>`
    select count(*)::int as total
    ${whereSql}
  `;
  const totalItems = countRows[0]?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  const rows = await db<NotificationLogRow[]>`
    select
      nl.id,
      nl.due_item_id,
      nl.phone,
      nl.message,
      nl.success,
      nl.error,
      nl.sent_at,
      nl.kind,
      di.client_name,
      di.omie_app_name,
      di.document_number,
      di.due_date,
      di.item_type
    ${whereSql}
    order by nl.sent_at desc
    limit ${pageSize} offset ${offset}
  `;

  return {
    items: rows.map(toNotificationLogEntry),
    page: Math.min(safePage, totalPages),
    pageSize,
    totalItems,
    totalPages,
  };
}

export async function getDashboardStats() {
  const db = await getDb();
  const rows = await db<
    {
      due_today: number;
      due_tomorrow: number;
      due_week: number;
      pending_notifications: number;
      pending_overdue_notifications: number;
      total_open: number;
    }[]
  >`
    select
      count(*) filter (
        where due_date = current_date
          and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      )::int as due_today,
      count(*) filter (
        where due_date = current_date + 1
          and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      )::int as due_tomorrow,
      count(*) filter (
        where due_date between current_date and current_date + 7
          and due_date <= (date_trunc('month', current_date) + interval '1 month' - interval '1 day')::date
          and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      )::int as due_week,
      count(*) filter (
        where due_date = current_date + 1
          and notified_at is null
          and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      )::int as pending_notifications,
      count(*) filter (
        where due_date = current_date - interval '10 days'
          and overdue_notified_at is null
          and upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
      )::int as pending_overdue_notifications,
      count(*) filter (
        where upper(trim(coalesce(status, ''))) in ${db(OPEN_STATUS_SQL_LIST)}
          and due_date >= date_trunc('month', current_date)::date
          and due_date <= (date_trunc('month', current_date) + interval '1 month' - interval '1 day')::date
      )::int as total_open
    from due_items
  `;
  return (
    rows[0] ?? {
      due_today: 0,
      due_tomorrow: 0,
      due_week: 0,
      pending_notifications: 0,
      pending_overdue_notifications: 0,
      total_open: 0,
    }
  );
}

export async function startSyncLog(omieAppId: string | null) {
  const db = await getDb();
  const rows = await db<{ id: number }[]>`
    insert into sync_log (omie_app_id) values (${omieAppId})
    returning id
  `;
  return rows[0]!.id;
}

export async function finishSyncLog(id: number, itemsFound: number, error?: string | null) {
  const db = await getDb();
  await db`
    update sync_log
    set finished_at = now(), items_found = ${itemsFound}, error = ${error ?? null}
    where id = ${id}
  `;
}

/** Fecha sync_log órfãos (processo morto / hang) antes de um novo ciclo. */
export async function abandonStaleOpenSyncLogs(reason = "abandonado: sync interrompido/órfão") {
  const db = await getDb();
  const rows = await db<{ id: number }[]>`
    update sync_log
    set finished_at = now(),
        error = coalesce(nullif(error, ''), ${reason})
    where finished_at is null
    returning id
  `;
  return rows.length;
}

export async function getLastSyncLogs(limit = 10) {
  const db = await getDb();
  return db<
    {
      id: number;
      omie_app_id: string | null;
      started_at: string;
      finished_at: string | null;
      items_found: number;
      error: string | null;
    }[]
  >`
    select id, omie_app_id, started_at, finished_at, items_found, error
    from sync_log
    order by started_at desc
    limit ${limit}
  `;
}
