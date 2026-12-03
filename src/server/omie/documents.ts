import "@tanstack/react-start/server-only";

import type { DueItem } from "@/db/schema";
import { omieCall, type OmieAppConfig } from "@/server/omie/client";

export type DueItemDocument = {
  filename: string;
  mimetype: string;
  url?: string;
  base64?: string;
};

export type DocumentPdfResult = {
  document: DueItemDocument | null;
  status: string | null;
  link: string | null;
  barcode: string | null;
  documentNumber: string | null;
};

type BoletoOmieResponse = {
  cLinkBoleto?: string;
  cCodStatus?: string;
  cDesStatus?: string;
  cCodBarras?: string;
  cNumBoleto?: string;
};

function safeFilename(value: string) {
  return value.replace(/[^\w.-]+/g, "_").slice(0, 80) || "documento";
}

function parseIntegrationRef(integrationCode: string | null | undefined, prefix: string) {
  if (!integrationCode) return null;
  // Aceita "nfe:123", "nfe:123:titulo:456", "...:titulo:456", etc.
  const re = new RegExp(`(?:^|:)${prefix}:(\\d+)`);
  const match = integrationCode.match(re);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseChaveRef(integrationCode: string | null | undefined) {
  if (!integrationCode?.startsWith("chave:")) return null;
  // "chave:44DIGITS" ou "chave:44DIGITS:titulo:123" — não misturar dígitos do título.
  const rest = integrationCode.slice("chave:".length);
  const chavePart = rest.split(":")[0] ?? "";
  const chave = chavePart.replace(/\D/g, "");
  return chave.length >= 40 ? chave : null;
}

function parseDocumentNumber(value: string | null | undefined) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return null;
  const parsed = Number(digits);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

async function lookupTituloFinanceiro(app: OmieAppConfig, nCodTitulo: number) {
  try {
    const response = await omieCall<{
      titulosEncontrados?: Record<string, unknown>[];
    }>(app, "/financas/pesquisartitulos/", "PesquisarLancamentos", {
      nPagina: 1,
      nRegPorPagina: 1,
      nCodTitulo,
      cNatureza: "R",
    });
    const hit = response.titulosEncontrados?.[0];
    if (hit) return flattenTituloRecord(hit);
  } catch {
    // tenta consulta direta
  }

  try {
    const cr = await omieCall<Record<string, unknown>>(app, "/financas/contareceber/", "ConsultarContaReceber", {
      codigo_lancamento_omie: nCodTitulo,
    });
    return flattenTituloRecord(cr);
  } catch {
    return null;
  }
}

/** Unifica cabecTitulo/detalhes do PesquisarLancamentos com o formato plano do ConsultarContaReceber. */
function flattenTituloRecord(hit: Record<string, unknown>) {
  const cab = (
    (hit["cabecTitulo"] as Record<string, unknown> | undefined) ??
    (hit["Cabecalho"] as Record<string, unknown> | undefined) ??
    (hit["detalhes"] as Record<string, unknown> | undefined) ??
    {}
  ) as Record<string, unknown>;

  const merged: Record<string, unknown> = { ...hit, ...cab };

  const nCodOS = Number(cab["nCodOS"] ?? hit["nCodOS"] ?? hit["nCodigoOS"] ?? 0) || null;
  const nCodNF =
    Number(cab["nCodNF"] ?? cab["nCodNFSe"] ?? hit["nCodNF"] ?? hit["nCodNFSe"] ?? hit["nIdNfe"] ?? 0) || null;
  const chave = String(cab["cChaveNFe"] ?? hit["cChaveNFe"] ?? hit["chave_nfe"] ?? "").replace(/\D/g, "");
  const numeroFiscal =
    String(
      cab["cNumDocFiscal"] ??
        hit["cNumDocFiscal"] ??
        hit["numero_documento_fiscal"] ??
        hit["numero_documento"] ??
        "",
    ).trim() || null;

  if (nCodOS) merged["nCodOS"] = nCodOS;
  if (nCodNF) {
    merged["nCodNF"] = nCodNF;
    merged["nCodNFSe"] = nCodNF;
    merged["nIdNfe"] = nCodNF;
  }
  if (chave) {
    merged["cChaveNFe"] = chave;
    merged["chave_nfe"] = chave;
  }
  if (numeroFiscal) {
    merged["numero_documento_fiscal"] = numeroFiscal;
    merged["cNumDocFiscal"] = numeroFiscal;
  }

  return merged;
}

function normalizeDocDigits(value: unknown) {
  return String(value ?? "")
    .replace(/\D/g, "")
    .replace(/^0+/, "");
}

function documentNumberMatches(doc: Record<string, unknown>, numero?: string | null) {
  const want = normalizeDocDigits(numero);
  if (!want) return true;
  const got = normalizeDocDigits(doc.nNumero ?? doc.cNumero ?? doc.nDoc ?? doc.cNumNFSe ?? "");
  if (!got || got === "0") return false;
  return got === want || got.endsWith(want) || want.endsWith(got);
}

async function lookupFiscalDocument(
  app: OmieAppConfig,
  input: {
    modelo: "55" | "99";
    chave?: string | null;
    numero?: string | null;
    nIdOS?: number | null;
    nIdReceb?: number | null;
    nIdNF?: number | null;
  },
): Promise<{ nIdNF: number; cXml: string | null } | null> {
  const param: Record<string, unknown> = {
    nPagina: 1,
    nRegPorPagina: 20,
    cModelo: input.modelo,
  };

  if (input.chave) param.nChave = input.chave;
  if (input.nIdOS) param.nIdOS = input.nIdOS;
  if (input.nIdReceb) param.nIdReceb = input.nIdReceb;
  if (input.nIdNF) param.nIdNF = input.nIdNF;

  const numero = parseDocumentNumber(input.numero ?? null);
  if (!input.chave && !input.nIdOS && !input.nIdNF && numero) {
    param.nDocInicial = numero;
    param.nDocFinal = numero;
  }

  if (!param.nChave && !param.nIdOS && !param.nIdReceb && !param.nIdNF && param.nDocInicial == null) {
    return null;
  }

  try {
    const response = await omieCall<{
      documentosEncontrados?: Record<string, unknown>[];
    }>(app, "/contador/xml/", "ListarDocumentos", param);

    for (const doc of response.documentosEncontrados ?? []) {
      const nIdNF = Number(doc.nIdNF ?? 0) || null;
      if (!nIdNF) continue;

      if (input.nIdNF && nIdNF !== input.nIdNF) continue;

      if (input.nIdOS) {
        const docOs = Number(doc.nIdOS ?? 0) || null;
        if (docOs && docOs !== input.nIdOS) continue;
      }

      // Omie às vezes ignora nIdReceb e devolve a 1ª página genérica.
      if (input.nIdReceb) {
        const docReceb = Number(doc.nIdReceb ?? 0) || null;
        if (docReceb && docReceb !== input.nIdReceb) continue;
        if (!docReceb && !documentNumberMatches(doc, input.numero)) continue;
      }

      if (input.numero && !documentNumberMatches(doc, input.numero)) continue;
      if (!input.chave && !input.nIdOS && !input.nIdNF && !input.numero && Number(doc.nNumero ?? 0) === 0) {
        continue;
      }

      const cXml = typeof doc.cXml === "string" && doc.cXml.trim() ? doc.cXml.trim() : null;
      return { nIdNF, cXml };
    }
  } catch {
    // sem documento fiscal indexado
  }

  return null;
}

async function lookupFiscalDocumentId(
  app: OmieAppConfig,
  input: {
    modelo: "55" | "99";
    chave?: string | null;
    numero?: string | null;
    nIdOS?: number | null;
    nIdReceb?: number | null;
  },
) {
  const hit = await lookupFiscalDocument(app, input);
  return hit?.nIdNF ?? null;
}

function decodeOmieXmlPayload(raw: string) {
  let text = raw.replace(/^\uFEFF/, "").trim();
  if (!text) return null;
  // Omie às vezes devolve o XML com entidades HTML (&lt;?xml ...).
  if (/&lt;\??xml/i.test(text) || text.includes("&lt;") || text.includes("&gt;")) {
    text = text
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");
  }
  if (text.startsWith("<") || /^<\?xml/i.test(text)) return text;
  try {
    const decoded = Buffer.from(cleanBase64Payload(text), "base64")
      .toString("utf8")
      .replace(/^\uFEFF/, "")
      .trim();
    if (decoded.includes("&lt;")) {
      return decodeOmieXmlPayload(decoded);
    }
    if (decoded.startsWith("<") || /^<\?xml/i.test(decoded)) return decoded;
  } catch {
    return null;
  }
  return null;
}

function materializeXmlDocument(raw: string, label: string): DueItemDocument | null {
  const xmlText = decodeOmieXmlPayload(raw);
  if (!xmlText) return null;

  return {
    filename: `${safeFilename(label)}.xml`,
    mimetype: "application/xml",
    base64: Buffer.from(xmlText, "utf8").toString("base64"),
  };
}

function pickXmlFromOmieResponse(response: Record<string, unknown>) {
  for (const key of ["cXmlNfe", "cXmlNFSe", "cXml", "cXmlNFe", "xml"]) {
    const value = response[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

async function lookupNfseMetaFromOrdemServico(app: OmieAppConfig, nCodOS: number) {
  let nIdNf: number | null = null;
  let pdfUrl: string | null = null;
  let numero: string | null = null;

  try {
    const status = await omieCall<Record<string, unknown>>(app, "/servicos/os/", "StatusOS", { nCodOS });
    nIdNf =
      Number(status["nCodNF"] ?? status["nIdNf"] ?? status["nCodNFSe"] ?? status["nIdNF"] ?? 0) || null;

    const lista = status["ListaRpsNfse"] ?? status["listaRpsNfse"] ?? status["RpsNfse"];
    if (Array.isArray(lista)) {
      for (const entry of lista) {
        if (!entry || typeof entry !== "object") continue;
        const row = entry as Record<string, unknown>;
        if (!nIdNf) {
          nIdNf =
            Number(row["nCodNF"] ?? row["nIdNf"] ?? row["nCodNFSe"] ?? row["nIdNF"] ?? 0) || null;
        }
        const url = [row["cUrlNfse"], row["danfe"], row["cPdfNFSe"], row["cUrl"]]
          .map((value) => (typeof value === "string" ? value.trim() : ""))
          .find((value) => value.length > 0 && isHttpUrl(value));
        if (url && !pdfUrl) pdfUrl = url;
        const num = String(row["nNfse"] ?? row["cNumNFSe"] ?? "").replace(/\D/g, "");
        if (num && !numero) numero = String(Number(num) || num);
      }
    }
  } catch {
    // status indisponível
  }

  if (!nIdNf) {
    try {
      const os = await omieCall<Record<string, unknown>>(app, "/servicos/os/", "ConsultarOS", { nCodOS });
      const cab = (os["Cabecalho"] as Record<string, unknown> | undefined) ?? os;
      const info = (os["InformacoesAdicionais"] as Record<string, unknown> | undefined) ?? {};
      nIdNf =
        Number(
          cab["nCodNF"] ??
            cab["nCodNFSe"] ??
            info["nCodNF"] ??
            info["nCodNFSe"] ??
            os["nCodNF"] ??
            os["nCodNFSe"] ??
            0,
        ) || null;
    } catch {
      // OS indisponível
    }
  }

  return { nIdNf, pdfUrl, numero };
}

async function lookupNfseIdFromOrdemServico(app: OmieAppConfig, nCodOS: number) {
  const meta = await lookupNfseMetaFromOrdemServico(app, nCodOS);
  return meta.nIdNf;
}

async function resolveNfeLookup(
  app: OmieAppConfig,
  item: Pick<DueItem, "omieCode" | "integrationCode" | "documentNumber">,
) {
  const nfeFromCode = parseIntegrationRef(item.integrationCode, "nfe");
  if (nfeFromCode) {
    return { nIdNfe: nfeFromCode, chaveNfe: null as string | null, numeroNfe: item.documentNumber };
  }

  const chaveFromCode = parseChaveRef(item.integrationCode);
  const tituloId =
    parseIntegrationRef(item.integrationCode, "titulo") ?? item.omieCode ?? null;
  const titulo = tituloId ? await lookupTituloFinanceiro(app, tituloId) : null;

  const chaveRaw =
    chaveFromCode ??
    String(titulo?.["cChaveNFe"] ?? titulo?.["chave_nfe"] ?? "").replace(/\D/g, "");
  const chaveNfe = chaveRaw.length >= 40 ? chaveRaw : null;

  const numero =
    item.documentNumber ??
    (titulo?.["numero_documento_fiscal"] as string | undefined) ??
    (titulo?.["cNumDocFiscal"] as string | undefined) ??
    (titulo?.["numero_documento"] as string | undefined) ??
    null;

  const nCodNF = Number(titulo?.["nCodNF"] ?? titulo?.["nIdNfe"] ?? 0) || null;

  // nCodNF do título financeiro às vezes vem igual ao código do título — não serve como nIdNfe.
  let nIdNfe: number | null = nCodNF && nCodNF !== tituloId ? nCodNF : null;
  let cXml: string | null = null;
  if (chaveNfe) {
    const hit = await lookupFiscalDocument(app, { modelo: "55", chave: chaveNfe });
    if (hit?.nIdNF) nIdNfe = hit.nIdNF;
    cXml = hit?.cXml ?? null;
  }
  if (!nIdNfe && tituloId) {
    const hit = await lookupFiscalDocument(app, {
      modelo: "55",
      nIdReceb: tituloId,
      numero,
    });
    nIdNfe = hit?.nIdNF ?? null;
    cXml = cXml || hit?.cXml || null;
  }
  // Não buscar só por número: o mesmo nNF existe em clientes diferentes.

  return { nIdNfe, chaveNfe, numeroNfe: item.documentNumber, cXml };
}

async function resolveNfseLookup(
  app: OmieAppConfig,
  item: Pick<DueItem, "omieCode" | "integrationCode" | "documentNumber">,
) {
  // Sync antigo às vezes gravava nfse:<nCodOS> quando o título não trazia nCodNFSe.
  // Não confiar cegamente no prefixo: validar contra a OS/título.
  const nfseFromCode = parseIntegrationRef(item.integrationCode, "nfse");
  const osFromCode = parseIntegrationRef(item.integrationCode, "os");
  const tituloId =
    parseIntegrationRef(item.integrationCode, "titulo") ?? item.omieCode ?? null;
  const titulo = tituloId ? await lookupTituloFinanceiro(app, tituloId) : null;
  let nCodOS =
    osFromCode ||
    Number(titulo?.["nCodOS"] ?? titulo?.["nCodigoOS"] ?? 0) ||
    null;
  const nCodNF = Number(titulo?.["nCodNF"] ?? titulo?.["nCodNFSe"] ?? 0) || null;
  const numero =
    item.documentNumber ??
    (titulo?.["numero_documento_fiscal"] as string | undefined) ??
    (titulo?.["cNumDocFiscal"] as string | undefined) ??
    null;

  let nIdNf: number | null = nfseFromCode;
  // nfse: coincidindo com a OS ou com o título = ID errado (legado do sync).
  if (nIdNf && ((nCodOS && nIdNf === nCodOS) || (tituloId && nIdNf === tituloId))) {
    if (!nCodOS && nIdNf !== tituloId) nCodOS = nIdNf;
    nIdNf = null;
  }
  if (!nIdNf && nCodNF && nCodNF !== tituloId && nCodNF !== nCodOS) {
    nIdNf = nCodNF;
  }
  // Se o prefixo nfse: era na verdade a OS, usa como nCodOS.
  if (!nCodOS && nfseFromCode && !nIdNf) nCodOS = nfseFromCode;

  if (!nIdNf && nCodOS) {
    nIdNf = await lookupNfseIdFromOrdemServico(app, nCodOS);
  }
  if (!nIdNf && nCodOS) {
    nIdNf = await lookupFiscalDocumentId(app, { modelo: "99", nIdOS: nCodOS, numero });
  }
  // nIdReceb no contador/xml costuma ignorar o filtro — só usa com número da nota para validar.
  if (!nIdNf && tituloId && numero) {
    nIdNf = await lookupFiscalDocumentId(app, {
      modelo: "99",
      nIdReceb: tituloId,
      numero,
    });
  }
  // Não buscar só por número: NFS-e reutiliza numeração entre clientes.

  return { nIdNf, nCodOS };
}

function omieDocumentSoftError(response: Record<string, unknown>) {
  const status = typeof response["cDesStatus"] === "string" ? response["cDesStatus"].trim() : "";
  const code = String(response["cCodStatus"] ?? "").trim();
  if (/nenhum registro/i.test(status)) return status;
  if (code && code !== "0") return status || `Omie status ${code}`;
  return null;
}

function isHttpUrl(value: string) {
  return /^https?:\/\//i.test(value.trim());
}

function cleanBase64Payload(value: string) {
  const trimmed = value.trim();
  if (trimmed.includes(",") && /base64/i.test(trimmed.slice(0, 80))) {
    return trimmed.slice(trimmed.indexOf(",") + 1).replace(/\s+/g, "");
  }
  return trimmed.replace(/\s+/g, "");
}

function isPdfBuffer(buffer: Buffer) {
  return buffer.length >= 100 && buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46;
}

function decodePdfBase64(value: string) {
  try {
    const buffer = Buffer.from(cleanBase64Payload(value), "base64");
    return isPdfBuffer(buffer) ? buffer : null;
  } catch {
    return null;
  }
}

function pickLinkFromResponse(response: Record<string, unknown>) {
  return [
    response["cUrlDanfe"],
    response["cLinkDanfe"],
    response["cPdfDanfe"],
    response["cPdfNFSe"],
    response["cPdf"],
    response["cUrlNF"],
    response["cUrlNFSe"],
    response["cLinkNFSe"],
    response["cLinkPortal"],
    response["cUrl"],
    response["cLink"],
    response["cLinkAcesso"],
  ]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .find((value) => value.length > 0 && isHttpUrl(value));
}

function pickPdfFromOmieResponse(
  response: Record<string, unknown>,
  input: { documentNumber?: string | null; fallbackName: string },
) {
  const candidates = [
    response["cPdfDanfe"],
    response["cPdfNFSe"],
    response["cPdfOs"],
    response["cDanfe"],
    response["cPdf"],
    response["pdf"],
    response["cArquivo"],
  ]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter(Boolean);

  const link = pickLinkFromResponse(response) ?? candidates.find(isHttpUrl) ?? null;

  let base64: string | null = null;
  for (const candidate of candidates) {
    if (isHttpUrl(candidate)) continue;
    if (!decodePdfBase64(candidate)) continue;
    base64 = cleanBase64Payload(candidate);
    break;
  }

  if (!link && !base64) return null;

  const label = input.documentNumber?.trim() || input.fallbackName;
  return {
    filename: `${safeFilename(label)}.pdf`,
    mimetype: "application/pdf",
    ...(base64 ? { base64 } : {}),
    ...(link ? { url: link } : {}),
  } satisfies DueItemDocument;
}

/** Baixa/valida o PDF; evita enviar URL Omie incompleta ou HTML como se fosse PDF. */
export async function materializePdfDocument(document: DueItemDocument): Promise<DueItemDocument | null> {
  if (document.base64) {
    const buffer = decodePdfBase64(document.base64);
    if (!buffer) return null;
    return {
      filename: document.filename,
      mimetype: "application/pdf",
      base64: buffer.toString("base64"),
      ...(document.url ? { url: document.url } : {}),
    };
  }

  if (!document.url) return null;

  try {
    const response = await fetch(document.url, {
      redirect: "follow",
      headers: { Accept: "application/pdf,application/octet-stream,*/*" },
    });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!isPdfBuffer(buffer)) return null;
    return {
      filename: document.filename,
      mimetype: "application/pdf",
      base64: buffer.toString("base64"),
      url: document.url,
    };
  } catch {
    return null;
  }
}

function metaFromBoletoResponse(response: BoletoOmieResponse) {
  const link = response.cLinkBoleto?.trim() || null;
  const barcode = response.cCodBarras?.trim() || null;
  const documentNumber = response.cNumBoleto?.trim() || null;
  return { link, barcode, documentNumber };
}

async function fetchBoletoFromOmie(app: OmieAppConfig, omieCode: number, integrationCode?: string | null) {
  return omieCall<BoletoOmieResponse>(app, "/financas/contareceberboleto/", "ObterBoleto", {
    nCodTitulo: omieCode,
    cCodIntTitulo: integrationCode?.startsWith("titulo:") ? "" : integrationCode ?? "",
  });
}

async function fetchBoletoUrlFromOmie(app: OmieAppConfig, omieCode: number, integrationCode?: string | null) {
  try {
    const response = await omieCall<{ cLinkBoleto?: string }>(
      app,
      "/financas/pesquisartitulos/",
      "ObterURLBoleto",
      {
        nCodTitulo: omieCode,
        cCodIntTitulo: integrationCode?.startsWith("titulo:") ? "" : integrationCode ?? "",
      },
    );
    return response.cLinkBoleto?.trim() || null;
  } catch {
    return null;
  }
}

function documentFromBoletoResponse(
  response: BoletoOmieResponse,
  input: { omieCode: number; documentNumber?: string | null },
) {
  const link = response.cLinkBoleto?.trim();
  if (!link) return null;
  const label = input.documentNumber ?? response.cNumBoleto?.trim() ?? String(input.omieCode);
  return {
    filename: `${safeFilename(label)}.pdf`,
    mimetype: "application/pdf",
    url: link,
  } satisfies DueItemDocument;
}

/** Obtém PDF/link do boleto; tenta gerar no Omie se ainda não existir. */
export async function resolveBoletoPdfWithStatus(
  app: OmieAppConfig,
  input: { omieCode: number; integrationCode?: string | null; documentNumber?: string | null },
): Promise<DocumentPdfResult> {
  if (!input.omieCode) {
    return {
      document: null,
      status: "Título sem código Omie.",
      link: null,
      barcode: null,
      documentNumber: input.documentNumber ?? null,
    };
  }

  try {
    let response = await fetchBoletoFromOmie(app, input.omieCode, input.integrationCode);
    let meta = metaFromBoletoResponse(response);
    let document = documentFromBoletoResponse(response, input);

    if (document) {
      return {
        document,
        status: null,
        link: meta.link,
        barcode: meta.barcode,
        documentNumber: meta.documentNumber ?? input.documentNumber ?? null,
      };
    }

    const notGenerated =
      response.cCodStatus === "1998" || /nenhum boleto foi gerado/i.test(response.cDesStatus ?? "");

    if (notGenerated) {
      try {
        await omieCall(app, "/financas/contareceberboleto/", "GerarBoleto", {
          nCodTitulo: input.omieCode,
          cCodIntTitulo: input.integrationCode?.startsWith("titulo:") ? "" : input.integrationCode ?? "",
        });
        response = await fetchBoletoFromOmie(app, input.omieCode, input.integrationCode);
        meta = metaFromBoletoResponse(response);
        document = documentFromBoletoResponse(response, input);
        if (document) {
          return {
            document,
            status: null,
            link: meta.link,
            barcode: meta.barcode,
            documentNumber: meta.documentNumber ?? input.documentNumber ?? null,
          };
        }
      } catch {
        // Omie pode recusar (ex.: título vencido) — segue com status abaixo.
      }
    }

    let link = meta.link;
    if (!link) {
      link = await fetchBoletoUrlFromOmie(app, input.omieCode, input.integrationCode);
    }

    return {
      document: null,
      status: response.cDesStatus?.trim() || "PDF do boleto indisponível no Omie.",
      link,
      barcode: meta.barcode,
      documentNumber: meta.documentNumber ?? input.documentNumber ?? null,
    };
  } catch (error) {
    return {
      document: null,
      status: error instanceof Error ? error.message : "Falha ao consultar boleto no Omie.",
      link: null,
      barcode: null,
      documentNumber: input.documentNumber ?? null,
    };
  }
}

export async function resolveNfePdfWithStatus(
  app: OmieAppConfig,
  item: Pick<DueItem, "omieCode" | "integrationCode" | "documentNumber">,
): Promise<DocumentPdfResult> {
  const lookup = await resolveNfeLookup(app, item);
  if (!lookup.nIdNfe) {
    return {
      document: null,
      status: "NF-e sem vínculo com nota fiscal no Omie. Sincronize novamente ou verifique a chave da nota.",
      link: null,
      barcode: null,
      documentNumber: item.documentNumber,
    };
  }

  const nIdNfe = lookup.nIdNfe;
  // Preferir DANFE completa (ObterNfe); ObterDanfeSimp é só a versão simplificada.
  const pdfAttempts = [
    { endpoint: "/produtos/dfedocs/", call: "ObterNfe", param: { nIdNfe } },
    { endpoint: "/produtos/dfedocs/", call: "ObterDanfeSimp", param: { nIdNfe } },
  ] as const;

  for (const attempt of pdfAttempts) {
    try {
      const response = await omieCall<Record<string, unknown>>(app, attempt.endpoint, attempt.call, attempt.param);
      if (omieDocumentSoftError(response)) continue;
      const candidate = pickPdfFromOmieResponse(response, {
        documentNumber: item.documentNumber,
        fallbackName: `nfe-${nIdNfe}`,
      });
      const link = pickLinkFromResponse(response) ?? candidate?.url ?? null;
      const document = candidate ? await materializePdfDocument(candidate) : null;

      if (document?.base64) {
        return {
          document,
          status: null,
          link: link ?? document.url ?? null,
          barcode: null,
          documentNumber: item.documentNumber,
        };
      }
      // URL Omie inválida/incompleta: tenta próximo método em vez de anexar lixo.
    } catch {
      // tenta próximo método
    }
  }

  try {
    const response = await omieCall<Record<string, unknown>>(app, "/produtos/notafiscalutil/", "GetUrlDanfe", {
      nCodNF: nIdNfe,
      cCodNFInt: "",
    });
    const link = pickLinkFromResponse(response);
    if (link) {
      const document = await materializePdfDocument({
        filename: `${safeFilename(item.documentNumber?.trim() || `nfe-${nIdNfe}`)}.pdf`,
        mimetype: "application/pdf",
        url: link,
      });
      return {
        document,
        status: null,
        link,
        barcode: null,
        documentNumber: item.documentNumber,
      };
    }
  } catch {
    // link indisponível
  }

  return {
    document: null,
    status: "DANFE/PDF da NF-e indisponível no Omie.",
    link: null,
    barcode: null,
    documentNumber: item.documentNumber,
  };
}

export async function resolveNfsePdfWithStatus(
  app: OmieAppConfig,
  item: Pick<DueItem, "omieCode" | "integrationCode" | "documentNumber">,
): Promise<DocumentPdfResult> {
  const lookup = await resolveNfseLookup(app, item);
  const nCodOS = lookup.nCodOS;
  const osMeta = nCodOS ? await lookupNfseMetaFromOrdemServico(app, nCodOS) : null;
  // Preferir o nIdNf real; omie_code costuma ser o título e não serve em ObterNFSe.
  const nIdCandidates = [
    ...new Set(
      [lookup.nIdNf, osMeta?.nIdNf].filter(
        (value): value is number => value != null && Number.isFinite(value) && value > 0,
      ),
    ),
  ];

  const pdfAttempts: Array<{ endpoint: string; call: string; param: Record<string, unknown> }> = [];
  for (const nIdNf of nIdCandidates) {
    pdfAttempts.push(
      { endpoint: "/servicos/osdocs/", call: "ObterNFSe", param: { nIdNf } },
      { endpoint: "/servicos/osdocs/", call: "ObterViaUnica", param: { nIdNf } },
      { endpoint: "/servicos/osdocs/", call: "ObterDemonst", param: { nIdNf } },
    );
  }
  if (nCodOS) {
    pdfAttempts.push({ endpoint: "/servicos/osdocs/", call: "ObterOS", param: { nIdOs: nCodOS } });
  }

  if (pdfAttempts.length === 0) {
    return {
      document: null,
      status: "NFS-e sem vínculo com nota no Omie. Sincronize novamente.",
      link: null,
      barcode: null,
      documentNumber: item.documentNumber,
    };
  }

  let lastStatus: string | null = null;
  let fallbackLink: string | null = null;
  const primaryId = nIdCandidates[0] ?? nCodOS;

  for (const attempt of pdfAttempts) {
    try {
      const response = await omieCall<Record<string, unknown>>(app, attempt.endpoint, attempt.call, attempt.param);
      const soft = omieDocumentSoftError(response);
      if (soft) {
        lastStatus = soft;
        continue;
      }

      const attemptId = Number(attempt.param["nIdNf"] ?? attempt.param["nIdOs"] ?? primaryId ?? 0) || primaryId;
      const candidate = pickPdfFromOmieResponse(response, {
        documentNumber: item.documentNumber,
        fallbackName: `nfse-${attemptId}`,
      });
      // ObterOS usa cPdfOs
      const osPdf =
        typeof response["cPdfOs"] === "string" && response["cPdfOs"].trim()
          ? response["cPdfOs"].trim()
          : null;
      const enriched = candidate
        ? candidate
        : osPdf
          ? {
              filename: `${safeFilename(item.documentNumber?.trim() || `nfse-${attemptId}`)}.pdf`,
              mimetype: "application/pdf",
              ...(isHttpUrl(osPdf) ? { url: osPdf } : { base64: osPdf }),
            }
          : null;

      const link = pickLinkFromResponse(response) ?? enriched?.url ?? null;
      if (link) fallbackLink = link;

      // Link HTTP da Omie basta para /d/* (redirect). Evita baixar o PDF aqui e estourar timeout.
      if (link && isHttpUrl(link)) {
        return {
          document: {
            filename: `${safeFilename(item.documentNumber?.trim() || `nfse-${attemptId}`)}.pdf`,
            mimetype: "application/pdf",
            url: link,
          },
          status: null,
          link,
          barcode: null,
          documentNumber:
            (typeof response["cNumNFSe"] === "string" && response["cNumNFSe"].trim()) ||
            item.documentNumber,
        };
      }

      const document = enriched ? await materializePdfDocument(enriched) : null;
      if (document?.base64) {
        return {
          document,
          status: null,
          link: link ?? document.url ?? null,
          barcode: null,
          documentNumber:
            (typeof response["cNumNFSe"] === "string" && response["cNumNFSe"].trim()) ||
            item.documentNumber,
        };
      }

      if (typeof response["cDesStatus"] === "string" && response["cDesStatus"].trim()) {
        lastStatus = response["cDesStatus"].trim();
      }
    } catch (error) {
      lastStatus = error instanceof Error ? error.message : "Falha ao consultar NFS-e no Omie.";
    }
  }

  if (fallbackLink) {
    const document = await materializePdfDocument({
      filename: `${safeFilename(item.documentNumber?.trim() || `nfse-${primaryId}`)}.pdf`,
      mimetype: "application/pdf",
      url: fallbackLink,
    });
    return {
      document,
      status: document ? null : lastStatus ?? "Link da NFS-e disponível.",
      link: fallbackLink,
      barcode: null,
      documentNumber: item.documentNumber,
    };
  }

  // Último recurso: consulta pública / StatusOS (pode ser portal, não PDF binário).
  if (osMeta?.pdfUrl && isHttpUrl(osMeta.pdfUrl)) {
    return {
      document: {
        filename: `${safeFilename(item.documentNumber?.trim() || osMeta.numero || `nfse-${nCodOS}`)}.pdf`,
        mimetype: "application/pdf",
        url: osMeta.pdfUrl,
      },
      status: null,
      link: osMeta.pdfUrl,
      barcode: null,
      documentNumber: item.documentNumber ?? osMeta.numero,
    };
  }

  return {
    document: null,
    status:
      lastStatus && !/nenhum registro/i.test(lastStatus)
        ? lastStatus
        : nCodOS
          ? "NFS-e não encontrada para a ordem de serviço vinculada ao título."
          : "PDF/link da NFS-e indisponível no Omie.",
    link: null,
    barcode: null,
    documentNumber: item.documentNumber,
  };
}

export async function resolveDueItemPdfWithStatus(app: OmieAppConfig, item: DueItem): Promise<DocumentPdfResult> {
  if (item.itemType === "boleto") {
    return resolveBoletoPdfWithStatus(app, {
      omieCode: item.omieCode ?? 0,
      integrationCode: item.integrationCode,
      documentNumber: item.documentNumber,
    });
  }
  if (item.itemType === "nfe") {
    const nfeResult = await resolveNfePdfWithStatus(app, item);
    if (nfeResult.document?.base64 || (nfeResult.link && isHttpUrl(nfeResult.link))) {
      return nfeResult;
    }
    // Título de serviço (OS) às vezes entra como NF-e sem DANFE — o PDF real está na NFS-e/OS.
    const tituloId =
      parseIntegrationRef(item.integrationCode, "titulo") ?? item.omieCode ?? null;
    const titulo = tituloId ? await lookupTituloFinanceiro(app, tituloId) : null;
    const nCodOS = Number(titulo?.["nCodOS"] ?? titulo?.["nCodigoOS"] ?? 0) || null;
    const chave = String(titulo?.["cChaveNFe"] ?? titulo?.["chave_nfe"] ?? "").replace(/\D/g, "");
    const nfeFromCode = parseIntegrationRef(item.integrationCode, "nfe");
    if (nCodOS && !nfeFromCode && chave.length < 40) {
      const nfseResult = await resolveNfsePdfWithStatus(app, item);
      if (nfseResult.document?.base64 || (nfseResult.link && isHttpUrl(nfseResult.link))) {
        return nfseResult;
      }
    }
    return nfeResult;
  }
  if (item.itemType === "nfse") {
    return resolveNfsePdfWithStatus(app, item);
  }
  return {
    document: null,
    status: "Tipo de documento não suportado.",
    link: null,
    barcode: null,
    documentNumber: item.documentNumber,
  };
}

export async function resolveDueItemDocument(app: OmieAppConfig, item: DueItem) {
  const result = await resolveDueItemPdfWithStatus(app, item);
  return result.document;
}

export async function resolveBoletoPdfByOmieCode(
  app: OmieAppConfig,
  input: { omieCode: number; integrationCode?: string | null; documentNumber?: string | null },
) {
  const result = await resolveBoletoPdfWithStatus(app, input);
  return result.document;
}

async function resolveNfeXml(app: OmieAppConfig, item: DueItem): Promise<DueItemDocument | null> {
  const lookup = await resolveNfeLookup(app, item);
  const label = item.documentNumber?.trim() || (lookup.nIdNfe ? `nfe-${lookup.nIdNfe}` : "nfe");

  if (lookup.cXml) {
    const fromLookup = materializeXmlDocument(lookup.cXml, label);
    if (fromLookup) return fromLookup;
  }

  // IDs candidatos: nfe: explícito, id achado pela chave, ou nIdNfe do lookup
  // (desde que não seja o próprio código do título financeiro).
  const nfeFromCode = parseIntegrationRef(item.integrationCode, "nfe");
  const nIdCandidates = [
    ...new Set(
      [nfeFromCode, lookup.nIdNfe].filter(
        (value): value is number =>
          value != null && Number.isFinite(value) && value > 0 && value !== item.omieCode,
      ),
    ),
  ];

  for (const nIdNfe of nIdCandidates) {
    try {
      const response = await omieCall<Record<string, unknown>>(app, "/produtos/dfedocs/", "ObterNfe", {
        nIdNfe,
      });
      if (!omieDocumentSoftError(response)) {
        const xml = pickXmlFromOmieResponse(response);
        const doc = xml ? materializeXmlDocument(xml, label) : null;
        if (doc) return doc;
      }
    } catch {
      // tenta ListarDocumentos
    }

    const byId = await lookupFiscalDocument(app, { modelo: "55", nIdNF: nIdNfe });
    if (byId?.cXml) {
      const doc = materializeXmlDocument(byId.cXml, label);
      if (doc) return doc;
    }
  }

  if (lookup.chaveNfe) {
    const byChave = await lookupFiscalDocument(app, { modelo: "55", chave: lookup.chaveNfe });
    if (byChave?.cXml) {
      const doc = materializeXmlDocument(byChave.cXml, label);
      if (doc) return doc;
    }
    if (byChave?.nIdNF) {
      try {
        const response = await omieCall<Record<string, unknown>>(app, "/produtos/dfedocs/", "ObterNfe", {
          nIdNfe: byChave.nIdNF,
        });
        if (!omieDocumentSoftError(response)) {
          const xml = pickXmlFromOmieResponse(response);
          const doc = xml ? materializeXmlDocument(xml, label) : null;
          if (doc) return doc;
        }
      } catch {
        // sem XML
      }
    }
  }

  return null;
}

async function resolveNfseXml(app: OmieAppConfig, item: DueItem): Promise<DueItemDocument | null> {
  const lookup = await resolveNfseLookup(app, item);
  const label = item.documentNumber?.trim() || (lookup.nIdNf ? `nfse-${lookup.nIdNf}` : "nfse");
  const nIdCandidates = [
    ...new Set(
      [lookup.nIdNf, item.omieCode ?? null].filter(
        (value): value is number => value != null && Number.isFinite(value) && value > 0,
      ),
    ),
  ];

  for (const nIdNf of nIdCandidates) {
    try {
      const response = await omieCall<Record<string, unknown>>(app, "/servicos/osdocs/", "ObterNFSe", {
        nIdNf,
      });
      if (!omieDocumentSoftError(response)) {
        const xml = pickXmlFromOmieResponse(response);
        const doc = xml ? materializeXmlDocument(xml, label) : null;
        if (doc) return doc;
      }
    } catch {
      // tenta próximo
    }

    const byId = await lookupFiscalDocument(app, {
      modelo: "99",
      nIdNF: nIdNf,
      numero: item.documentNumber,
    });
    if (byId?.cXml) {
      const doc = materializeXmlDocument(byId.cXml, label);
      if (doc) return doc;
    }
  }

  if (lookup.nCodOS) {
    const byOs = await lookupFiscalDocument(app, {
      modelo: "99",
      nIdOS: lookup.nCodOS,
      numero: item.documentNumber,
    });
    if (byOs?.cXml) {
      const doc = materializeXmlDocument(byOs.cXml, label);
      if (doc) return doc;
    }
  }

  const tituloId = parseIntegrationRef(item.integrationCode, "titulo") ?? item.omieCode ?? null;
  if (tituloId && item.documentNumber) {
    const byReceb = await lookupFiscalDocument(app, {
      modelo: "99",
      nIdReceb: tituloId,
      numero: item.documentNumber,
    });
    if (byReceb?.cXml) {
      const doc = materializeXmlDocument(byReceb.cXml, label);
      if (doc) return doc;
    }
  }

  return null;
}

/** XML da NF-e/NFS-e (opcional no envio). Boleto tenta achar a nota ligada ao título. */
export async function resolveDueItemXml(app: OmieAppConfig, item: DueItem): Promise<DueItemDocument | null> {
  if (item.itemType === "nfe") {
    return (await resolveNfeXml(app, item)) ?? (await resolveNfseXml(app, item));
  }
  if (item.itemType === "nfse") {
    return (await resolveNfseXml(app, item)) ?? (await resolveNfeXml(app, item));
  }
  if (item.itemType === "boleto") {
    // Título de boleto pode ter companion fiscal — tenta NFS-e e NF-e.
    return (await resolveNfseXml(app, item)) ?? (await resolveNfeXml(app, item));
  }
  return null;
}
