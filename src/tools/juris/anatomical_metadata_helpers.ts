// ============================================================================
// Helpers de Metadados Anatômicos, Súmula STF, Sinais Factuais & Notícia Portal
// docgov-engine — src/tools/juris/anatomical_metadata_helpers.ts
// ============================================================================

import { truncateCleanBoundary } from "./anatomical_markdown.ts";

export const DOSSIER_TRUNCATION_MARKER = "[Trecho truncado em fronteira limpa:";

export function isPortalNewsRecord(item: Record<string, any> | null | undefined): boolean {
  if (!item || typeof item !== "object") return false;
  const raw =
    item.rawPayload && typeof item.rawPayload === "object"
      ? (item.rawPayload as Record<string, any>)
      : item;
  const wpType = String(raw.wp_type || raw.type || raw.kind || "").toLowerCase();
  if (raw.is_news === true || item.is_news === true) return true;
  if (wpType === "posts" || wpType === "post" || wpType === "noticia") return true;
  const idText = String(item.id || "").toUpperCase();
  if (/^TCM-PA-WP-\d+/.test(idText)) return true;
  const idxRaw = item.indexacao ?? item.INDEXACAO;
  const idxText = Array.isArray(idxRaw) ? idxRaw.map(String).join(" ") : String(idxRaw || "");
  if (/NOT[ÍI]CIA[_ ]PORTAL|NOT[ÍI]CIA\s+PORTAL/i.test(idxText)) return true;
  const especieText = String(item.especie || raw.especie || "").trim();
  if (/^Not[íi]cia$/i.test(especieText)) return true;
  return false;
}

export function resolveRelatorAndSumulaFlag(params: {
  court: string;
  obj: Record<string, any>;
  rawText: string;
}): { relator: string; isSumulaDoc: boolean } {
  const { court, obj, rawText } = params;
  const isStateOrMuniTc = /^(?:TCE|TCM|TCDF)\b/i.test(String(court));
  const isSumulaDoc =
    /s[úu]mula/i.test(String(obj.especie || obj.tipo || "")) ||
    String(obj.base || "").toLowerCase() === "sumulas" ||
    Boolean(obj.sumula_texto);
  const isVinculante = /vinculante/i.test(
    String(obj.especie || obj.tipo || obj.processo || obj.titulo || obj.id || "")
  );

  const explicitCandidates = [obj.relator, obj.RELATOR, obj.AUTORTESE].map((v) =>
    v !== undefined && v !== null ? String(v).trim() : ""
  );
  const filteredExplicit = explicitCandidates.find((c) => {
    if (!c) return false;
    if (/^relator(?:a)?\s*:?$/i.test(c)) return false;
    if (isSumulaDoc && /^ministro\s+relator$/i.test(c)) return false;
    return true;
  });

  const textRelator =
    rawText.match(/\bRelator(?:a)?\s*:\s*([^\n\r]+)/i)?.[1]?.trim() ||
    rawText.match(/\b(?:Ministr[oa]|Relator(?:a)?)\s*:\s*([A-ZÁÉÍÓÚÂÊÔÃÕÇ][^\n\r]{3,60})/i)?.[1]?.trim();
  const safeTextRelator =
    textRelator && !/^relator(?:a)?\s*:?$/i.test(textRelator) ? textRelator : undefined;

  const fallbackRelator = isSumulaDoc
    ? isVinculante
      ? "Tribunal Pleno (Súmula Vinculante)"
      : "Tribunal Pleno (Súmula)"
    : isStateOrMuniTc
    ? "NAO_INFORMADO"
    : "Ministro Relator";

  return {
    relator: filteredExplicit || safeTextRelator || fallbackRelator,
    isSumulaDoc,
  };
}

export function computeDecisionYearAndAge(
  ano?: number,
  dataSessao?: string
): { decision_year: number | null; age_years: number | null } {
  let decisionYear: number | null = null;
  if (typeof ano === "number" && Number.isInteger(ano) && ano >= 1900 && ano <= 2100) {
    decisionYear = ano;
  } else if (typeof dataSessao === "string") {
    const m = dataSessao.trim().match(/\b(19\d{2}|20\d{2})\b/);
    if (m) {
      const parsed = Number(m[1]);
      if (Number.isInteger(parsed) && parsed >= 1900 && parsed <= 2100) {
        decisionYear = parsed;
      }
    }
  }
  const currentYear = new Date().getUTCFullYear();
  const ageYears =
    decisionYear !== null ? Math.max(0, currentYear - decisionYear) : null;
  return { decision_year: decisionYear, age_years: ageYears };
}

export function truncateCleanWithEllipsis(raw: string, maxLen: number): string {
  const clean = (raw || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen || maxLen <= 0) return clean;
  if (maxLen <= 3) return clean.slice(0, maxLen);
  const res = truncateCleanBoundary(clean, maxLen - 3);
  return res.text.length > 0 ? `${res.text}...` : `${clean.slice(0, maxLen - 3)}...`;
}

export function buildCanonicalJurisId(params: {
  court: string;
  numero: string | number;
  ano?: number;
  colegiado: string;
  especie?: string;
}): string {
  const court = String(params.court || "TCU").trim();
  const courtUpper = court.toUpperCase();
  const numStr = String(params.numero || "S/N").trim();
  const colPart = String(params.colegiado || "Plenário")
    .toUpperCase()
    .replace(/\s+/g, "_");
  const anoPart = params.ano !== undefined ? `-${params.ano}` : "";
  const effectiveAno = params.ano !== undefined && numStr.endsWith(`-${params.ano}`) ? "" : anoPart;
  const especieUpper = String(params.especie || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();

  if (courtUpper === "TCE-SP" && /SUMULA/.test(especieUpper)) {
    const cleanNum = numStr.replace(/^(?:SUMULA[-_]?TCE[-_]?SP[-_]?|SUMULA[-_]?TCESP[-_]?)/i, "");
    return `SUMULA-TCE-SP-${cleanNum}`;
  }

  if (courtUpper === "TCM-PA" && /RESOLUCAO/.test(especieUpper)) {
    const cleanNum = numStr.replace(/^(?:RESOLUCAO[-_]?TCM[-_]?PA[-_]?)/i, "");
    return `RESOLUCAO-TCM-PA-${cleanNum}${effectiveAno}-${colPart}`;
  }

  if (courtUpper === "TCE-PA") {
    const numUpper = numStr.toUpperCase();
    if (/^(?:ACORDAO|RESOLUCAO|SUMULA|DOC)[-_]TCE[-_]?PA[-_]/i.test(numUpper)) {
      return `${numStr}${effectiveAno}-${colPart}`;
    }
    if (/^TCE[-_]?PA[-_](?:DOC|ACORDAO|RESOLUCAO|SUMULA|PREJULGADO|CONSULTA|ATO)[-_]/i.test(numUpper)) {
      return `${numStr}${effectiveAno}-${colPart}`;
    }
    if (/RESOLUCAO/.test(especieUpper)) {
      return `RESOLUCAO-TCE-PA-${numStr}${effectiveAno}-${colPart}`;
    }
    if (/SUMULA/.test(especieUpper)) {
      return `SUMULA-TCE-PA-${numStr}`;
    }
  }

  return `ACORDAO-${court}-${numStr}${anoPart}-${colPart}`;
}

