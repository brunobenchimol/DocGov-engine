// ============================================================================
// Parser Puro — TCE-MG (TCJuris Detalhes + Detecção Honesta reCAPTCHA v2)
// docgov-engine v1.7.16 — src/tools/juris/providers/tce_mg_parser.ts
// ============================================================================

import type { RawJurisSearchResult } from "../types.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { decodeHtmlEntities } from "../html_entities.ts";

export interface TceMgParsedDetails {
  procNum: string;
  relator?: string;
  natureza?: string;
  colegiado: string;
  dataSessao?: string;
  ano?: number;
  ementa: string;
  decisao: string;
  bodyText: string;
  arquivoRef?: string;
  fonteOficialUrl: string;
}

export function extractTceMgProcId(ref: string): string | null {
  const s = String(ref || "").trim();
  if (!s) return null;
  const fromUrl = s.match(/\/Home\/Detalhes\/(\d{4,9})(?:[/?#]|$)/i);
  if (fromUrl) return fromUrl[1];
  const prefixed = s.match(
    /^(?:TCE[-_]?MG[-_]?(?:PROC|PROCESSO|CONSULTA|ACORDAO|DELIBERACAO)?[-_]?|CONSULTA[-_]?TCE[-_]?MG[-_]?|PROCESSO[-_]?TCE[-_]?MG[-_]?)(\d{4,9})$/i
  );
  if (prefixed) return prefixed[1];
  return null;
}

export function isTceMgRecaptchaOrBlocked(status: number, html: string): boolean {
  // Não mascarar falhas reais de rede/transporte ou 5xx como reCAPTCHA
  if (status === 0 || status >= 500) return false;
  const body = String(html || "");
  if (/\/Home\/Detalhes\/\d{4,9}/i.test(body)) return false;

  if (/VerificarCaptchaPreenchido|g-recaptcha|recaptcha|h-captcha|\bcaptcha\b/i.test(body)) {
    return true;
  }
  if ((status === 200 || status === 403) && /Ocorreu um erro/i.test(body)) {
    return true;
  }
  return false;
}

function normalizeBrDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  const iso = raw.match(/(?:^|[^\d])(\d{4})-(\d{1,2})-(\d{1,2})(?=$|[^\d])/);
  if (iso) return `${iso[1]}-${iso[2]!.padStart(2, "0")}-${iso[3]!.padStart(2, "0")}`;
  const br = raw.match(/(?:^|[^\d])(\d{1,2})\/(\d{1,2})\/(\d{4})(?=$|[^\d])/);
  if (br) return `${br[3]}-${br[2]!.padStart(2, "0")}-${br[1]!.padStart(2, "0")}`;
  return undefined;
}

export interface TceMgPdfStructuredFields {
  unidadeJurisdicionada?: string;
  colegiado?: string;
  dataSessao?: string;
  ano?: number;
  ementa?: string;
  dispositivo?: string;
  quorum?: string;
}

export function isTceMgPlaceholderEmenta(ementa?: string): boolean {
  return /\bTCJURIS\s*-\s*EMENTA\s+SEM\s+FORMATA[ÇC][ÃA]O\b/i.test(ementa || "");
}

export function stripTceMgPlaceholderFromBody(bodyText: string): string {
  return String(bodyText || "")
    .replace(/(?:^|\n)\s*EMENTA\s*:\s*\n*\s*TCJURIS\s*-\s*EMENTA\s+SEM\s+FORMATA[ÇC][ÃA]O\b[^\n]*/gi, "")
    .replace(/\bTCJURIS\s*-\s*EMENTA\s+SEM\s+FORMATA[ÇC][ÃA]O\b/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractTceMgPdfStructuredFields(pdfText: string): TceMgPdfStructuredFields {
  const text = String(pdfText || "").replace(/\r\n/g, "\n").trim();
  if (!text) return {};

  const procMatch = text.match(/Proced[êe]ncia\s*:\s*([^\n\r]+)/i);
  const unidadeJurisdicionada = procMatch
    ? cleanHtmlAndNormalize(
        procMatch[1]!
          .replace(/\s*(?:\|\s*)?(?:Relator|Data|Sess[ãa]o|Natureza|Processo)\s*:[\s\S]*$/i, "")
          .replace(/^[\s|:]+|[\s|]+$/g, "")
      ) || undefined
    : undefined;

  const sessaoMatch = text.match(
    /(TRIBUNAL\s+PLENO|(?:\d+[ªa]|PRIMEIRA|SEGUNDA)\s+C[ÂA]MARA)\s*[–—-]\s*(\d{1,2}\/\d{1,2}\/\d{4})/i
  );
  const colegiado = sessaoMatch ? detectTceMgColegiado(sessaoMatch[1], "", "") : undefined;
  const dataSessao = sessaoMatch ? normalizeBrDate(sessaoMatch[2]) : undefined;
  const ano = dataSessao ? parseInt(dataSessao.slice(0, 4), 10) : undefined;

  let ementa: string | undefined;
  const afterSessao = sessaoMatch
    ? text.slice((sessaoMatch.index ?? 0) + sessaoMatch[0].length)
    : text;
  const ementaBodyMatch = afterSessao.match(
    /(?:^\s*(?:EMENTA\s*:?\s*)?)([\s\S]{20,}?)(?=\n\s*(?:PARECER|AC[ÓO]RD[ÃA]O|Vistos,\s*relatados)\b)/i
  );
  if (ementaBodyMatch) {
    const cleaned = cleanHtmlAndNormalize(ementaBodyMatch[1]!);
    if (cleaned.length >= 20 && !isTceMgPlaceholderEmenta(cleaned)) {
      ementa = cleaned;
    }
  }

  const dispMatch = text.match(
    /\b((?:PARECER|AC[ÓO]RD[ÃA]O|Vistos,\s*relatados)\b[\s\S]{15,}?)(?=\bVotaram\b|$)/i
  );
  const dispositivo = dispMatch ? cleanHtmlAndNormalize(dispMatch[1]!) : undefined;

  const quorumMatch = text.match(
    /\b((?:Votaram,\s*nos\s+termos\s+acima|APROVADO\s+O\s+VOTO\s+DO\s+RELATOR|(?:[ÀA]\s+)?unanimidade|por\s+maioria)[^\n\r]*)/i
  );
  const quorum = quorumMatch
    ? cleanHtmlAndNormalize(quorumMatch[1]!).replace(/[,;:\s]+$/, "")
    : undefined;

  return {
    ...(unidadeJurisdicionada ? { unidadeJurisdicionada } : {}),
    ...(colegiado ? { colegiado } : {}),
    ...(dataSessao ? { dataSessao } : {}),
    ...(ano !== undefined && Number.isFinite(ano) ? { ano } : {}),
    ...(ementa ? { ementa } : {}),
    ...(dispositivo ? { dispositivo } : {}),
    ...(quorum ? { quorum } : {}),
  };
}

function extractInputValueById(html: string, idName: string): string | undefined {
  const tagRe = new RegExp(`<input\\b[^>]*\\bid=["']${idName}["'][^>]*>`, "i");
  const tagMatch = html.match(tagRe);
  if (!tagMatch) return undefined;
  const valMatch = tagMatch[0].match(/\bvalue=["']([^"']*)["']/i);
  if (!valMatch) return undefined;
  const cleaned = cleanHtmlAndNormalize(decodeHtmlEntities(valMatch[1]));
  return cleaned || undefined;
}

function normalizeDigits(raw: string): string {
  return raw.replace(/\D+/g, "").replace(/^0+(?=\d)/, "");
}

function detectTceMgColegiado(rawOrgao?: string, natureza?: string, text?: string): string {
  const scope = `${rawOrgao || ""} ${natureza || ""} ${(text || "").slice(0, 1400)}`.toUpperCase();
  if (/(?:1[ªA]|PRIMEIRA)\s*C[ÂA]MARA/.test(scope)) return "1ª Câmara";
  if (/(?:2[ªA]|SEGUNDA)\s*C[ÂA]MARA/.test(scope)) return "2ª Câmara";
  if (/TRIBUNAL\s+PLENO|\bPLENO\b|\bPLEN[ÁA]RIO\b/.test(scope)) return "Tribunal Pleno";
  if (/DECIS[ÃA]O\s+SINGULAR|MONOCR[ÁA]TIC[AO]|DESPACHO\b/.test(scope)) return "Decisão Singular";
  if (/\bCONSULTA\b|\bS[ÚU]MULA\b/.test(scope)) return "Tribunal Pleno";
  return "Tribunal Pleno";
}

function extractLabeledBlock(html: string, fieldId: string, labelPattern: RegExp): string {
  const textareaRe = new RegExp(
    `<textarea\\b[^>]*\\b(?:id|name)=["']${fieldId}["'][^>]*>([\\s\\S]*?)<\\/textarea>`,
    "i"
  );
  const ta = html.match(textareaRe);
  if (ta) {
    const cleaned = cleanHtmlAndNormalize(ta[1]);
    if (cleaned) return cleaned;
  }

  const divRe = new RegExp(
    `<(?:div|p|section)\\b[^>]*\\b(?:id|class)=["'][^"']*${fieldId}[^"']*["'][^>]*>([\\s\\S]*?)<\\/(?:div|p|section)>`,
    "i"
  );
  const dv = html.match(divRe);
  if (dv) {
    const cleaned = cleanHtmlAndNormalize(dv[1]);
    if (cleaned) return cleaned;
  }

  const lbl = html.match(labelPattern);
  if (lbl) {
    const cleaned = cleanHtmlAndNormalize(lbl[1]);
    if (cleaned) return cleaned;
  }
  return "";
}

function extractArquivoRef(html: string): string | undefined {
  const baixarDirect = html.match(/\/Home\/BaixarArquivoArq\?arquivo=([^"'&\s<>]+)/i);
  if (baixarDirect) {
    try {
      return decodeURIComponent(decodeHtmlEntities(baixarDirect[1]).trim());
    } catch {
      return decodeHtmlEntities(baixarDirect[1]).trim();
    }
  }

  const dataArq = html.match(/\bdata-arquivos=["']([^"']+)["']/i);
  if (dataArq) {
    const raw = decodeHtmlEntities(dataArq[1]).trim();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const first = parsed[0];
          if (typeof first === "string" && first.trim()) return first.trim();
          if (first && typeof first === "object") {
            const candidate = first.arquivo || first.Arquivo || first.nome || first.path || first.id;
            if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
          }
        }
      } catch {
        const token = raw.split(/[;,|]/).map((s) => s.trim()).find(Boolean);
        if (token) return token;
      }
    }
  }

  const fnCall = html.match(/RetornaInteiroTeorHtmlPdf\s*\(\s*['"]([^'"]+)['"]/i);
  if (fnCall && fnCall[1].trim()) {
    return decodeHtmlEntities(fnCall[1]).trim();
  }
  return undefined;
}

export function parseTceMgSearchHtml(html: string, limit: number): RawJurisSearchResult[] {
  const results: RawJurisSearchResult[] = [];
  const seen = new Set<string>();
  const flat = html.replace(/\r\n|\r|\n/g, " ");
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let m: RegExpExecArray | null;

  while ((m = rowRegex.exec(flat)) !== null && results.length < limit) {
    const tr = m[1];
    const idMatch = tr.match(/\/Home\/Detalhes\/(\d{4,9})/i);
    if (!idMatch) continue;
    const procId = idMatch[1];
    const canonicalId = `TCE-MG-${procId}`;
    if (seen.has(canonicalId)) continue;
    seen.add(canonicalId);

    const text = cleanHtmlAndNormalize(tr);
    const dataSessao = normalizeBrDate(text);
    const ano = dataSessao ? parseInt(dataSessao.slice(0, 4), 10) : undefined;
    const colegiado = detectTceMgColegiado(undefined, undefined, text);
    const isConsulta = /\bCONSULTA\b/i.test(text);

    results.push({
      id: canonicalId,
      court: "TCE-MG",
      colegiado,
      numero: procId,
      ...(ano !== undefined ? { ano } : {}),
      processo: procId,
      ...(dataSessao ? { dataSessao } : {}),
      relator: "Conselheiro Relator",
      entidade: "NAO_INFORMADA",
      indexacao: isConsulta ? "CONSULTA TCE-MG" : "JURISPRUDÊNCIA TCE-MG",
      tese: text.slice(0, 400),
      dispositivo: text.slice(0, 220),
      rawPayload: {
        especie: isConsulta ? "Consulta" : "Acórdão",
        title: text.slice(0, 220),
        procId,
      },
    });
  }
  return results;
}

export function parseTceMgDetalhesHtml(
  html: string,
  expectedProcId: string,
  fonteOficialUrl: string
): TceMgParsedDetails | null {
  const rawProc = extractInputValueById(html, "Processo");
  if (!rawProc) return null;

  const expectedDigits = normalizeDigits(expectedProcId);
  const actualDigits = normalizeDigits(rawProc);
  if (!actualDigits || actualDigits !== expectedDigits) return null;

  const relator = extractInputValueById(html, "Relator");
  const natureza = extractInputValueById(html, "Natureza");
  const orgaoRaw =
    extractInputValueById(html, "OrgaoDeliberativo") ||
    extractInputValueById(html, "Colegiado") ||
    extractInputValueById(html, "Sessao");
  const dataRaw =
    extractInputValueById(html, "DataSessao") ||
    extractInputValueById(html, "DataPublicacao") ||
    html.match(/Data(?:\s+da\s+Sess[ãa]o)?:\s*<\/[^>]+>\s*<[^>]+>([\s\S]*?)<\//i)?.[1];

  const ementa = extractLabeledBlock(
    html,
    "Ementa",
    /Ementa\s*:?\s*<\/(?:label|h[1-6]|strong|dt|th)>\s*<(?:div|p|dd|td)[^>]*>([\s\S]*?)<\/(?:div|p|dd|td)>/i
  );
  const decisao = extractLabeledBlock(
    html,
    "Decisao",
    /Decis[ãa]o\s*:?\s*<\/(?:label|h[1-6]|strong|dt|th)>\s*<(?:div|p|dd|td)[^>]*>([\s\S]*?)<\/(?:div|p|dd|td)>/i
  );

  const cleanAll = cleanHtmlAndNormalize(html);
  const dataSessao =
    normalizeBrDate(dataRaw) ||
    normalizeBrDate(cleanAll.match(/Data\s*(?:da\s*Sess[ãa]o)?\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1]);
  const ano = dataSessao ? parseInt(dataSessao.slice(0, 4), 10) : undefined;
  const colegiado = detectTceMgColegiado(orgaoRaw, natureza, `${ementa} ${decisao} ${cleanAll}`);
  const arquivoRef = extractArquivoRef(html);

  const structuredParts = [
    `Processo TCE-MG nº ${rawProc}`,
    natureza ? `Natureza: ${natureza}` : "",
    relator ? `Relator: ${relator}` : "",
    colegiado ? `Órgão Deliberativo: ${colegiado}` : "",
    dataSessao ? `Data da Sessão: ${dataSessao}` : "",
    ementa ? `EMENTA:\n${ementa}` : "",
    decisao ? `DECISÃO:\n${decisao}` : "",
  ].filter(Boolean);

  const bodyText =
    ementa || decisao
      ? structuredParts.join("\n\n")
      : [structuredParts.join("\n"), cleanAll].filter(Boolean).join("\n\n");

  return {
    procNum: actualDigits,
    ...(relator ? { relator } : {}),
    ...(natureza ? { natureza } : {}),
    colegiado,
    ...(dataSessao ? { dataSessao } : {}),
    ...(ano !== undefined ? { ano } : {}),
    ementa: ementa || bodyText.slice(0, 600),
    decisao: decisao || ementa || bodyText.slice(0, 400),
    bodyText,
    ...(arquivoRef ? { arquivoRef } : {}),
    fonteOficialUrl,
  };
}
