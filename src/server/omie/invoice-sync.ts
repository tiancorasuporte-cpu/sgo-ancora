import "@tanstack/react-start/server-only";

import {
  upsertDueItem,
  markStaleOpenDueItems,
  findStoredClientPhone,
  findBoletoCompanionClientName,
} from "@/db/due-items";
import type { DueItemType } from "@/db/schema";
import {
  formatOmieDate,
  omieCall,
  omiePaginate,
  parseAmount,
  parseOmieDate,
  type OmieAppConfig,
} from "@/server/omie/client";
import {
  clientDisplayName,
  getCliente,
  pickClientCodeFromRecord,
  pickClientNameFromRecord,
  pickClientPhoneFromRecord,
  resolveStoredClientPhone,
} from "@/server/omie/clients";
import {
  isClosedReceivableStatus,
  isOpenFiscalDocumentStatus,
  isOpenReceivableStatus,
} from "@/server/omie/status";

function pickDueDate(item: Record<string, unknown>) {
  return (
    parseOmieDate(String(item["dDtVenc"] ?? "")) ??
    parseOmieDate(String(item["data_vencimento"] ?? "")) ??
    parseOmieDate(String(item["dDtVencimento"] ?? "")) ??
    parseOmieDate(String(item["dDtVencParcela"] ?? ""))
  );
}

function pickIssueDate(...sources: Array<Record<string, unknown> | null | undefined>) {
  for (const item of sources) {
    if (!item) continue;
    const nestedSources = [
      item,
      (item["Emissao"] ?? item["emissao"]) as Record<string, unknown> | undefined,
      (item["cabecTitulo"] ?? item["Cabecalho"] ?? item["cabecalho"]) as
        | Record<string, unknown>
        | undefined,
      (item["detalhes"] ?? item["Detalhes"]) as Record<string, unknown> | undefined,
    ];
    for (const src of nestedSources) {
      if (!src) continue;
      const candidates = [
        src["dDtEmis"],
        src["dDtEmissao"],
        src["data_emissao"],
        src["dEmi"],
        src["cDataEmissao"],
        src["data_registro"],
        src["dDtRegistro"],
      ];
      for (const value of candidates) {
        const parsed = parseOmieDate(String(value ?? ""));
        if (parsed) return parsed;
      }
    }
  }
  return null;
}

function isDueDateInWindow(dueDate: string, from: Date, to: Date) {
  const fromIso = parseOmieDate(formatOmieDate(from));
  const toIso = parseOmieDate(formatOmieDate(to));
  if (!fromIso || !toIso) return true;
  return dueDate >= fromIso && dueDate <= toIso;
}

function documentoTipo(detalhes: Record<string, unknown>) {
  return String(
    detalhes["cTipo"] ??
      detalhes["codigo_tipo_documento"] ??
      detalhes["cCodTipoDocumento"] ??
      "",
  )
    .trim()
    .toUpperCase();
}

export function isBoletoMovement(detalhes: Record<string, unknown>) {
  const tipo = documentoTipo(detalhes);
  const boleto = String(
    detalhes["cNumBoleto"] ??
      (detalhes["boleto"] as Record<string, unknown> | undefined)?.["cNumBoleto"] ??
      "",
  ).trim();
  const boletoGerado =
    String((detalhes["boleto"] as Record<string, unknown> | undefined)?.["cGerado"] ?? "")
      .trim()
      .toUpperCase() === "S";
  // Omie usa codigo_tipo_documento=BOL mesmo quando o boleto bancário ainda não foi gerado.
  return tipo === "BOL" || boletoGerado || Boolean(boleto);
}

export function formatReceivableDocumentNumber(
  detalhes: Record<string, unknown>,
  itemType?: DueItemType | null,
) {
  const boleto = String(
    detalhes["cNumBoleto"] ??
      (detalhes["boleto"] as Record<string, unknown> | undefined)?.["cNumBoleto"] ??
      "",
  ).trim();
  const fiscal = String(
    detalhes["cNumDocFiscal"] ?? detalhes["numero_documento_fiscal"] ?? "",
  ).trim();
  const fallback = String(
    detalhes["cNumTitulo"] ?? detalhes["numero_documento"] ?? "",
  ).trim();

  if (itemType === "boleto") return boleto || fiscal || fallback || null;
  if (itemType === "nfe" || itemType === "nfse") return fiscal || fallback || boleto || null;
  return fiscal || boleto || fallback || null;
}

/** Quando o título é boleto mas tem NF/NFS-e ligada, classifica o tipo da nota. */
export function companionFiscalType(detalhes: Record<string, unknown>): "nfe" | "nfse" | null {
  const chave = String(detalhes["cChaveNFe"] ?? detalhes["chave_nfe"] ?? "").replace(/\D/g, "");
  const nIdNfe = Number(detalhes["nIdNfe"] ?? detalhes["nCodNF"] ?? 0) || null;
  const nCodNFSe = Number(detalhes["nCodNFSe"] ?? 0) || null;
  const nCodOS = Number(detalhes["nCodOS"] ?? detalhes["codigo_os"] ?? 0) || null;
  const numDoc = String(detalhes["numero_documento"] ?? "").toUpperCase();
  const origem = String(detalhes["id_origem"] ?? detalhes["cOrigem"] ?? "").toUpperCase();

  // Exige vínculo resolvível no Omie (id/chave/OS). Só "número fiscal" gera NF-e fantasma sem PDF.
  // NF-e explícita vence nCodOS residual — título de produto às vezes traz OS e virava NFS-e fantasma
  // (ex.: SERGIO DURIGAN 00006450: NF-e ok + NFS-e "não encontrada para a OS").
  if (nIdNfe || chave.length >= 40 || /NFE|DANFE/i.test(numDoc) || origem.includes("NFE")) {
    return "nfe";
  }
  if (nCodNFSe || nCodOS || /RPS|NFS/i.test(numDoc) || origem.includes("NFSE") || origem.includes("OS")) {
    return "nfse";
  }
  return null;
}

export function classifyReceivableType(detalhes: Record<string, unknown>): DueItemType | null {
  if (isBoletoMovement(detalhes)) return "boleto";

  const tipo = documentoTipo(detalhes);
  const origem = String(detalhes["cOrigem"] ?? detalhes["cGrupo"] ?? detalhes["id_origem"] ?? "").toUpperCase();
  const chave = String(detalhes["cChaveNFe"] ?? detalhes["chave_nfe"] ?? "").replace(/\D/g, "");
  const nIdNfe = Number(detalhes["nIdNfe"] ?? detalhes["nCodNF"] ?? 0) || null;
  const nCodNFSe = Number(detalhes["nCodNFSe"] ?? 0) || null;
  const nCodOS = Number(detalhes["nCodOS"] ?? detalhes["codigo_os"] ?? 0) || null;
  const docFiscal = String(
    detalhes["cNumDocFiscal"] ?? detalhes["numero_documento_fiscal"] ?? "",
  ).trim();
  const doc = String(detalhes["numero_documento"] ?? "").trim();

  // NF-e explícita antes de nCodOS — OS residual em título de produto gerava NFS-e fantasma.
  if (
    tipo.includes("NFE") ||
    tipo === "NF" ||
    nIdNfe ||
    chave.length >= 40 ||
    /nf-?e|danfe/i.test(doc) ||
    origem.includes("NFE")
  ) {
    return "nfe";
  }
  if (
    tipo.includes("NFS") ||
    nCodNFSe ||
    nCodOS ||
    origem.includes("NFSE") ||
    /nfs-?e|rps/i.test(doc) ||
    /nfs-?e/i.test(docFiscal)
  ) {
    return "nfse";
  }

  return null;
}

function decodeOmieText(value: string | null | undefined) {
  return String(value ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function nfeIntegrationCode(nIdNfe: number | null, nCodTitulo: number | null, chaveNfe?: string | null) {
  // Inclui o título para não colapsar parcelas da mesma NF numa linha só.
  if (nIdNfe && nCodTitulo) return `nfe:${nIdNfe}:titulo:${nCodTitulo}`;
  if (nIdNfe) return `nfe:${nIdNfe}`;
  const chave = chaveNfe?.replace(/\D/g, "") ?? "";
  if (chave.length >= 40 && nCodTitulo) return `chave:${chave}:titulo:${nCodTitulo}`;
  if (chave.length >= 40) return `chave:${chave}`;
  if (nCodTitulo) return `titulo:${nCodTitulo}`;
  return null;
}

function nfseIntegrationCode(
  nCodNFSe: number | null,
  nCodTitulo: number | null = null,
  nCodOS: number | null = null,
) {
  // Nunca gravar nfse:<nCodOS>: o PDF resolve nfse: como nIdNf e quebra o download.
  if (nCodNFSe && nCodNFSe !== nCodOS && nCodNFSe !== nCodTitulo) {
    return nCodTitulo ? `nfse:${nCodNFSe}:titulo:${nCodTitulo}` : `nfse:${nCodNFSe}`;
  }
  // Guarda a OS no integration_code para não depender de ConsultarContaReceber no envio
  // (Omie costuma responder REDUNDANT e a nota sumia do template).
  if (nCodOS && nCodTitulo) return `os:${nCodOS}:titulo:${nCodTitulo}`;
  if (nCodOS) return `os:${nCodOS}`;
  if (nCodTitulo) return `titulo:${nCodTitulo}`;
  return null;
}

export async function saveReceivableDueItem(
  app: OmieAppConfig,
  input: {
    itemType: DueItemType;
    detalhes: Record<string, unknown>;
    omieCode: number | null;
    integrationCode: string | null;
    documentNumber: string | null;
    clientCode: number | null;
    clientName: string | null;
    dueDate: string;
    issueDate?: string | null;
    amount: number | null;
    status: string | null;
  },
  window?: { from: Date; to: Date },
) {
  if (!input.dueDate) return false;
  if (window && !isDueDateInWindow(input.dueDate, window.from, window.to)) return false;

  let status = String(input.status ?? "").trim() || null;
  if (input.itemType === "nfe" || input.itemType === "nfse") {
    // NFS-e Omie usa "F"=Faturada (aberta). Não aplicar a regra financeira de "F"=quitado.
    if (!isOpenFiscalDocumentStatus(status)) return false;
    // Omie fiscal: F/N/A/vazio = documento autorizado ainda cobrável — grava status de cobrança.
    const fiscal = status?.toUpperCase() ?? "";
    if (!fiscal || fiscal === "F" || fiscal === "FATURADA" || fiscal === "AUTORIZADA" || fiscal === "N" || fiscal === "A") {
      status = "A VENCER";
    }
  } else {
    if (isClosedReceivableStatus(status)) return false;
  }

  // Evita ConsultarCliente quando o título já traz nome/telefone, ou quando
  // o telefone já está em due_items (maior ganho de tempo no sync manual).
  const phoneFromRecord = pickClientPhoneFromRecord(input.detalhes);
  const nameFromInput =
    input.clientName?.trim() || pickClientNameFromRecord(input.detalhes) || null;
  let clientPhone = phoneFromRecord;
  let clientName = nameFromInput;
  let client: Awaited<ReturnType<typeof getCliente>> | undefined;

  if ((!clientPhone || !clientName) && input.clientCode) {
    if (!clientPhone) {
      clientPhone = await findStoredClientPhone(app.id, input.clientCode);
    }
    if (!clientPhone || !clientName) {
      client = await getCliente(app, input.clientCode);
      clientName = clientName || clientDisplayName(client);
      clientPhone = clientPhone || resolveStoredClientPhone(client, input.detalhes);
    }
  }

  const issueDate = input.issueDate ?? pickIssueDate(input.detalhes);

  // Companion fiscal às vezes vem com razão social da NF diferente do título/boleto
  // (ex.: CRAJ vs Guarda Mirim) — mantém o nome do boleto para a busca em Vencimentos.
  if ((input.itemType === "nfe" || input.itemType === "nfse") && input.omieCode) {
    const boletoName = await findBoletoCompanionClientName(app.id, input.omieCode, input.dueDate);
    if (boletoName) clientName = boletoName;
  }

  await upsertDueItem({
    omieAppId: app.id,
    omieAppName: app.name,
    itemType: input.itemType,
    omieCode: input.omieCode,
    integrationCode: input.integrationCode,
    documentNumber: input.documentNumber,
    clientCode: input.clientCode,
    clientName,
    clientPhone,
    dueDate: input.dueDate,
    issueDate,
    amount: input.amount,
    status,
  });

  return true;
}

export async function saveDueItemFromMovement(
  app: OmieAppConfig,
  detalhes: Record<string, unknown>,
  window?: { from: Date; to: Date },
) {
  const itemType = classifyReceivableType(detalhes);
  if (!itemType) return false;

  const dueDate = pickDueDate(detalhes);
  if (!dueDate) return false;

  const nCodTitulo = Number(detalhes["nCodTitulo"] ?? detalhes["codigo_lancamento_omie"] ?? 0) || null;
  const nIdNfe = Number(detalhes["nIdNfe"] ?? detalhes["nCodNF"] ?? 0) || null;
  const nCodNFSe = Number(detalhes["nCodNFSe"] ?? 0) || null;
  const nCodOS = Number(detalhes["nCodOS"] ?? detalhes["codigo_os"] ?? 0) || null;
  const chaveNfe = String(detalhes["chave_nfe"] ?? detalhes["cChaveNFe"] ?? "").trim() || null;
  const clientCode = pickClientCodeFromRecord(detalhes);
  const clientName = pickClientNameFromRecord(detalhes);
  const amount = parseAmount(detalhes["nValorTitulo"] ?? detalhes["valor_documento"]);
  const status = String(detalhes["cStatus"] ?? detalhes["status_titulo"] ?? "") || null;

  // Unique key usa o título sempre que existir — evita colisão nIdNF/nCodOS ↔ outro lançamento.
  const omieCode =
    itemType === "boleto"
      ? nCodTitulo
      : nCodTitulo ?? (itemType === "nfse" ? nCodNFSe ?? nCodOS : nIdNfe);

  const savedPrimary = await saveReceivableDueItem(
    app,
    {
      itemType,
      detalhes,
      omieCode,
      integrationCode:
        itemType === "nfe"
          ? nfeIntegrationCode(nIdNfe, nCodTitulo, chaveNfe)
          : itemType === "nfse"
            ? nfseIntegrationCode(nCodNFSe, nCodTitulo, nCodOS)
            : String(detalhes["cCodIntTitulo"] ?? detalhes["codigo_lancamento_integracao"] ?? "") ||
              (nCodTitulo ? `titulo:${nCodTitulo}` : null),
      documentNumber: formatReceivableDocumentNumber(detalhes, itemType),
      clientCode,
      clientName,
      dueDate,
      amount,
      status,
    },
    window,
  );

  // Boleto com nota ligada → grava também a NF-e/NFS-e (envio conjunto na cobrança).
  let savedCompanion = false;
  if (itemType === "boleto") {
    const fiscalType = companionFiscalType(detalhes);
    if (fiscalType) {
      // Sempre preferir nCodTitulo no omie_code: nIdNF/nCodOS convivem no mesmo
      // espaço numérico do Omie e colidem no unique (app, tipo, omie_code, due_date),
      // sobrescrevendo o cliente de outro título.
      const fiscalOmieCode = nCodTitulo ?? (fiscalType === "nfse" ? nCodOS ?? nCodNFSe : nIdNfe);
      // Preferir titulo: para o PDF resolver nCodOS/NF via ConsultarContaReceber.
      const fiscalIntegration =
        fiscalType === "nfse"
          ? nCodTitulo
            ? `titulo:${nCodTitulo}`
            : nfseIntegrationCode(nCodNFSe, null, nCodOS)
          : nfeIntegrationCode(nIdNfe, nCodTitulo, chaveNfe);
      savedCompanion = await saveReceivableDueItem(
        app,
        {
          itemType: fiscalType,
          detalhes,
          omieCode: fiscalOmieCode,
          integrationCode: fiscalIntegration,
          documentNumber: formatReceivableDocumentNumber(detalhes, fiscalType),
          clientCode,
          clientName,
          dueDate,
          amount,
          status,
        },
        window,
      );
    }
  }

  return savedPrimary || savedCompanion;
}

async function syncNfeInvoices(
  app: OmieAppConfig,
  from: Date,
  to: Date,
  enforceDueWindow = true,
  dueWindow?: { from: Date; to: Date },
) {
  const fromStr = formatOmieDate(from);
  const toStr = formatOmieDate(to);
  const fromIso = parseOmieDate(fromStr) ?? fromStr;
  const toIso = parseOmieDate(toStr) ?? toStr;
  const saveWindow = enforceDueWindow ? dueWindow ?? { from, to } : undefined;

  // ListarNF da Omie ignora filtrar_por_data_* — ordenamos por emissão DESC e
  // paramos quando a data cair antes da janela (senão varre o histórico inteiro).
  const items: Record<string, unknown>[] = [];
  let page = 1;
  let totalPages = 1;
  const maxPages = 80;
  let reachedOlderThanWindow = false;

  while (page <= totalPages && page <= maxPages && !reachedOlderThanWindow) {
    const response = await omieCall<{
      pagina?: number;
      total_de_paginas?: number;
      nfCadastro?: Record<string, unknown>[];
    }>(app, "/produtos/nfconsultar/", "ListarNF", {
      pagina: page,
      registros_por_pagina: 100,
      filtrar_por_data_de: fromStr,
      filtrar_por_data_ate: toStr,
      ordenar_por: "DATA_EMISSAO",
      ordem_decrescente: "S",
    });

    const batch = response.nfCadastro ?? [];
    totalPages = Math.max(1, response.total_de_paginas ?? 1);

    for (const raw of batch) {
      const cadastro = raw as Record<string, unknown>;
      const ide = (cadastro["ide"] ?? {}) as Record<string, unknown>;
      const compl = (cadastro["compl"] ?? {}) as Record<string, unknown>;
      const issueDate = pickIssueDate(ide, cadastro, compl);
      if (!issueDate) continue;
      if (issueDate > toIso) continue;
      if (issueDate < fromIso) {
        reachedOlderThanWindow = true;
        break;
      }
      items.push(cadastro);
    }

    page += 1;
  }

  let count = 0;
  for (const raw of items) {
    const cadastro = raw as Record<string, unknown>;
    const ide = (cadastro["ide"] ?? {}) as Record<string, unknown>;
    const compl = (cadastro["compl"] ?? {}) as Record<string, unknown>;
    const dest = (cadastro["nfDestInt"] ?? cadastro["dest"] ?? {}) as Record<string, unknown>;
    const total = (cadastro["total"] ?? {}) as Record<string, unknown>;
    const icms = (total["ICMSTot"] ?? {}) as Record<string, unknown>;

    // Omie ListarNF coloca o id interno em compl.nIdNF (não em ide).
    const nIdNfe =
      Number(
        compl["nIdNF"] ??
          compl["nIdNfe"] ??
          ide["nCodNF"] ??
          ide["nIdNF"] ??
          ide["nIdNfe"] ??
          cadastro["nCodNF"] ??
          0,
      ) || null;
    const chaveNfe =
      String(
        compl["cChaveNFe"] ??
          ide["cChaveNFe"] ??
          ide["chave_nfe"] ??
          cadastro["cChaveNFe"] ??
          cadastro["chave_nfe"] ??
          "",
      ).replace(/\D/g, "") || null;
    const documentNumber = String(ide["nNF"] ?? ide["cNumNF"] ?? "").trim() || null;
    const clientCode = Number(dest["nCodCli"] ?? dest["nCodCliente"] ?? dest["nCodigoCliente"] ?? 0) || null;
    const clientName = decodeOmieText(String(dest["cRazao"] ?? dest["cNome"] ?? "")) || null;
    const defaultAmount = parseAmount(icms["vNF"] ?? total["vNF"]);
    const tpAmb = String(ide["tpAmb"] ?? "").trim();
    const denegada = String(ide["cDeneg"] ?? "").trim().toUpperCase() === "S";
    const cancelada = Boolean(String(ide["dCan"] ?? "").trim());
    // Homologação / NF sem número / denegada: não entram na cobrança (geram "sem vínculo" no PDF).
    if (tpAmb === "2" || denegada || cancelada || !documentNumber) {
      continue;
    }

    const titulos = (cadastro["titulos"] ?? []) as Record<string, unknown>[];
    const nfeIssueDate = pickIssueDate(ide, cadastro, compl);

    if (titulos.length > 0) {
      for (const titulo of titulos) {
        const dueDate = pickDueDate(titulo);
        if (!dueDate) continue;
        const nCodTitulo = Number(titulo["nCodTitulo"] ?? 0) || null;
        const detalhesTitulo = {
          ...titulo,
          nIdNfe,
          nCodCliente: clientCode,
          chave_nfe: chaveNfe,
          cChaveNFe: chaveNfe,
        };
        // NF com parcela em boleto → registra como boleto (cobrança/PDF).
        const itemType = isBoletoMovement(detalhesTitulo) ? ("boleto" as const) : ("nfe" as const);
        const saved = await saveReceivableDueItem(
          app,
          {
            itemType,
            detalhes: detalhesTitulo,
            // Preferir título no unique key — nIdNF colide com códigos de outros lançamentos.
            omieCode: nCodTitulo ?? nIdNfe,
            integrationCode:
              itemType === "boleto"
                ? String(titulo["cCodIntTitulo"] ?? "") || (nCodTitulo ? `titulo:${nCodTitulo}` : null)
                : nfeIntegrationCode(nIdNfe, nCodTitulo, chaveNfe),
            documentNumber:
              itemType === "boleto"
                ? String(titulo["cNumBoleto"] ?? documentNumber ?? "").trim() || documentNumber
                : documentNumber,
            clientCode,
            clientName,
            dueDate,
            issueDate: pickIssueDate(titulo) ?? nfeIssueDate,
            amount: parseAmount(titulo["nValor"] ?? titulo["nValorTitulo"]) ?? defaultAmount,
            status: String(titulo["cStatus"] ?? "") || null,
          },
          saveWindow,
        );
        if (saved) count += 1;
      }
      continue;
    }

    const dueDate =
      pickDueDate(ide) ??
      parseOmieDate(String(ide["dDtVenc"] ?? ide["dEmi"] ?? ide["dDtEmissao"] ?? ""));
    if (!dueDate) continue;

    const saved = await saveReceivableDueItem(
      app,
      {
        itemType: "nfe",
        detalhes: cadastro,
        omieCode: nIdNfe,
        integrationCode: nfeIntegrationCode(nIdNfe, null, chaveNfe),
        documentNumber,
        clientCode,
        clientName,
        dueDate,
        issueDate: nfeIssueDate,
        amount: defaultAmount,
        status: String(ide["cStatus"] ?? "") || null,
      },
      saveWindow,
    );
    if (saved) count += 1;
  }

  return count;
}

async function syncNfseInvoices(
  app: OmieAppConfig,
  from: Date,
  to: Date,
  enforceDueWindow = true,
  dueWindow?: { from: Date; to: Date },
) {
  const fromStr = formatOmieDate(from);
  const toStr = formatOmieDate(to);
  const saveWindow = enforceDueWindow ? dueWindow ?? { from, to } : undefined;

  const items = await omiePaginate<{
    nPagina?: number;
    nTotPaginas?: number;
    nfseEncontradas?: Record<string, unknown>[];
  }>(
    app,
    "/servicos/nfse/",
    "ListarNFSEs",
    (page) => ({
      nPagina: page,
      nRegPorPagina: 100,
      dEmiInicial: fromStr,
      dEmiFinal: toStr,
    }),
    (response) => ({
      page: response.nPagina ?? 1,
      totalPages: response.nTotPaginas ?? 1,
      items: response.nfseEncontradas ?? [],
    }),
  );

  let count = 0;
  for (const raw of items) {
    const entry = raw as Record<string, unknown>;
    const cab = (entry["Cabecalho"] ?? entry["cabecalho"] ?? {}) as Record<string, unknown>;
    const emissao = (entry["Emissao"] ?? entry["emissao"] ?? {}) as Record<string, unknown>;
    const valores = (entry["Valores"] ?? entry["valores"] ?? {}) as Record<string, unknown>;
    const os = (entry["OrdemServico"] ?? entry["ordemServico"] ?? {}) as Record<string, unknown>;

    // ListarNFSEs usa Cabecalho.nCodNF (não nCodNFSe).
    const nCodNFSe =
      Number(
        cab["nCodNFSe"] ??
          cab["nCodigoNFSe"] ??
          cab["nCodNF"] ??
          entry["nCodNFSe"] ??
          entry["nCodNF"] ??
          0,
      ) || null;
    if (!nCodNFSe) continue;

    const documentNumber =
      String(cab["nNumeroNFSe"] ?? cab["cNumeroNFSe"] ?? cab["nNumeroNF"] ?? "").trim() || String(nCodNFSe);
    const clientCode =
      Number(
        cab["nCodigoCliente"] ??
          cab["nCodCliente"] ??
          cab["nCodCli"] ??
          os["nCodigoCliente"] ??
          0,
      ) || null;

    const dueDate =
      pickDueDate(cab) ??
      parseOmieDate(String(cab["dDtVenc"] ?? emissao["cDataEmissao"] ?? cab["dDtEmissao"] ?? ""));
    if (!dueDate) continue;
    const issueDate = pickIssueDate(cab, emissao, entry);

    const saved = await saveReceivableDueItem(
      app,
      {
        itemType: "nfse",
        detalhes: entry,
        omieCode: nCodNFSe,
        integrationCode: nfseIntegrationCode(nCodNFSe),
        documentNumber,
        clientCode,
        clientName:
          String(cab["cRazaoDestinatario"] ?? cab["cRazaoSocial"] ?? cab["cNome"] ?? "").trim() || null,
        dueDate,
        issueDate,
        amount: parseAmount(
          cab["nValorNFSe"] ?? valores["nValorLiquido"] ?? valores["nValorTotalServicos"],
        ),
        status: String(cab["cStatusNFSe"] ?? cab["cStatus"] ?? "").trim() || null,
      },
      saveWindow,
    );
    if (saved) count += 1;
  }

  return count;
}

export async function syncInvoiceDocuments(
  app: OmieAppConfig,
  from: Date,
  to: Date,
  options?: {
    enforceDueWindow?: boolean;
    /** Janela de vencimento ao gravar (pode ser maior que a janela de emissão). */
    dueFrom?: Date;
    dueTo?: Date;
  },
) {
  let nfe = 0;
  let nfse = 0;
  const errors: string[] = [];
  const enforceDueWindow = options?.enforceDueWindow !== false;
  const dueWindow =
    options?.dueFrom && options?.dueTo
      ? { from: options.dueFrom, to: options.dueTo }
      : undefined;

  try {
    nfe = await syncNfeInvoices(app, from, to, enforceDueWindow, dueWindow);
  } catch (error) {
    errors.push(`nfe: ${error instanceof Error ? error.message : "erro"}`);
  }

  try {
    nfse = await syncNfseInvoices(app, from, to, enforceDueWindow, dueWindow);
  } catch (error) {
    errors.push(`nfse: ${error instanceof Error ? error.message : "erro"}`);
  }

  return { nfe, nfse, errors };
}
