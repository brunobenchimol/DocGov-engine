// ============================================================================
// Filtros Estruturais Universais de Headings (Lei 9 — Alívio cartography_headings)
// docgov-engine v2.0.8 — src/core/cartography_heading_filters.ts
// ============================================================================

import { type IndexedLineEntry, normalizeText } from "./cartography_rules.ts";

// Preposições, artigos e conjunções que denunciam linha quebrada no meio da frase
export const DANGLING_TRAILING_STOPWORD_RE =
  /\b(?:de|da|do|dos|das|a|o|os|as|à|em|no|na|nos|nas|para|com|por|que|e|ou|se|ao|aos|pelo|pela|entre|sobre|sob)$/i;

// Verbos e locuções típicas de corpo de cláusula (nunca título em mixed case)
export const BODY_VERB_OR_CLAUSE_RE =
  /\b(?:devera|deverao|podera|poderao|sera|serao|serao observadas|exige-se|fica\s+vedad|a\s+contratada|o\s+contratante|o\s+licitante|no\s+prazo\s+de|nos\s+termos\s+d|a\s+contar\s+d|em\s+caso\s+de|mediante\s+apresentacao|tem\s+por\s+objeto|a\s+plataforma\s+deve|o\s+atraso\s+superior|o\s+presente\s+contrato|fazem\s+parte\s+integrante|a\s+devolucao\s+da|o\s+prazo\s+de\s+vigencia|este\s+contrato|as\s+partes)\b/i;

export const NUMERIC_UNIT_BLOCK_RE =
  /^\d{1,2}\s+(?:DIAS|MESES|HORAS|ANOS|REAIS|UNIDADES)\b/;

export const FORMULA_OR_EQUATION_RE =
  /[=<>].*[+\-*/x×]|^[A-Z]\s*=\s*\(/;

export const DEEP_NUMBERING_RE = /^(\d{1,2}(?:\.\d{1,2}){2,})\.?\s+/;

// Sumário com dot-leader (incluindo pontos espaçados ". . . . 12" ou reticências "… 12")
export const TOC_DOT_LEADER_RE = /(?:(?:\.\s*){3,}|…+)\s*\d{1,4}\s*$/;

const ANNEX_ITEM_START_RE = /^\s*ANEXO\s+(?:[IVXLCDM]+|\d+)\b/i;
const ISOLATED_SECTION_NUM_RE = /^\s*(\d{1,2})\.\s*$/;

const MACRO_PREFIX_NORM_RE =
  /^(?:EDITAL|CLAUSULA|CAPITULO|SECAO|ANEXO|ADENDO|APENDICE|TERMO DE REFERENCIA|ESTUDO TECNICO PRELIMINAR|MINUTA|ATA DE REGISTRO|PLANILHA)\b/;

const MACRO_COMMA_LOWER_PROSE_RE =
  /^(?:EDITAL|CL[ÁA]USULA|CAP[IÍ]TULO|SE[ÇC][ÃA]O|ANEXO|ADENDO|AP[EÊ]NDICE|TERMO DE REFER[EÊ]NCIA|ESTUDO T[EÉ]CNICO PRELIMINAR|MINUTA(?:\s+D[EO]\s+CONTRATO)?|ATA DE REGISTRO|PLANILHA)\s*,\s+[a-zà-öø-ÿ]/;

export const cleanLine = (raw: string): string => (raw || "").replace(/\s+/g, " ").trim();
export const isAllCapsText = (text: string): boolean =>
  /[A-ZÀ-ÖØ-Þ]/.test(text) && text === text.toUpperCase();
export const countWords = (text: string): number => text.split(/\s+/).filter(Boolean).length;
export const isLowercaseListPrefix = (text: string): boolean =>
  /^(?:[a-z]|[ivxlcdm]+)\s*[\.\-\)]\s+/.test(text);

export function firstAlphaIsLower(text: string): boolean {
  const m = text.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/);
  return Boolean(m && m[0] === m[0].toLowerCase() && m[0] !== m[0].toUpperCase());
}

export function isMacroCommaContinuation(trimmed: string): boolean {
  const m = trimmed.match(
    /^(?:edital|cl[áa]usula|cap[ií]tulo|se[çc][ãa]o|anexo|adendo|ap[eê]ndice|termo de refer[eê]ncia|estudo t[eé]cnico preliminar|minuta(?:\s+d[eo]\s+contrato)?|ata de registro|planilha)\s*,\s+(\S)/i
  );
  if (m && /^[a-zà-öø-ÿ]/.test(m[1])) return true;
  return MACRO_COMMA_LOWER_PROSE_RE.test(trimmed);
}

export function isMacroStructuralHeadingTitle(raw: string): boolean {
  const trimmed = cleanLine(raw);
  if (!trimmed || firstAlphaIsLower(trimmed) || isMacroCommaContinuation(trimmed)) return false;
  return MACRO_PREFIX_NORM_RE.test(normalizeText(trimmed));
}

export function looksLikeBodySentence(trimmed: string, nextLineOnSamePage?: string): boolean {
  if (BODY_VERB_OR_CLAUSE_RE.test(normalizeText(trimmed))) return true;
  if (DANGLING_TRAILING_STOPWORD_RE.test(trimmed)) return true;
  if (nextLineOnSamePage) {
    const nextTrim = cleanLine(nextLineOnSamePage);
    if (nextTrim && /^[a-zà-öø-ÿ]/.test(nextTrim)) return true;
  }
  return false;
}

export function normalizeHeaderKey(text: string): string {
  return normalizeText(cleanLine(text)).replace(/\b\d+\b/g, "#").replace(/\s+/g, " ").trim();
}

/**
 * Higiene universal aplicada sobre TODAS as camadas de PDF
 * (`outline`, `struct_tree`, `typography` e `lexical`).
 * Rejeita também linhas de sumário com dot-leader (incluindo pontos espaçados).
 */
export function evaluateUniversalPdfHeadingHygiene(
  rawText: string
): { ok: boolean; isDeepAllCaps: boolean } {
  const trimmed = cleanLine(rawText);
  if (!trimmed || trimmed.length < 3 || trimmed.length > 140) return { ok: false, isDeepAllCaps: false };
  if (trimmed.includes(" | ")) return { ok: false, isDeepAllCaps: false };
  if (TOC_DOT_LEADER_RE.test(trimmed)) return { ok: false, isDeepAllCaps: false };
  if (/^[a-zà-öø-ÿ]/.test(trimmed)) return { ok: false, isDeepAllCaps: false };
  if (isLowercaseListPrefix(trimmed)) return { ok: false, isDeepAllCaps: false };
  if (/[,;]$/.test(trimmed)) return { ok: false, isDeepAllCaps: false };
  if (FORMULA_OR_EQUATION_RE.test(trimmed)) return { ok: false, isDeepAllCaps: false };
  if (isMacroCommaContinuation(trimmed)) return { ok: false, isDeepAllCaps: false };

  const isAllCaps = isAllCapsText(trimmed);
  const norm = normalizeText(trimmed);

  // Profundidade >= 3 (ex.: 11.1.1., 11.4.22, 20.21.4.3.8)
  if (DEEP_NUMBERING_RE.test(trimmed)) {
    if (isAllCaps && trimmed.length <= 80 && !/[.:]$/.test(trimmed) && !BODY_VERB_OR_CLAUSE_RE.test(norm)) {
      return { ok: true, isDeepAllCaps: true };
    }
    return { ok: false, isDeepAllCaps: false };
  }

  // Exceção macro-estrutural (não continuação de frase)
  if (isMacroStructuralHeadingTitle(trimmed)) {
    if (countWords(trimmed) <= 12 && !BODY_VERB_OR_CLAUSE_RE.test(norm)) {
      if (!/[.:]$/.test(trimmed) || isAllCaps || /^CL[ÁA]USULA\s+\d+[ªºa°]?\.?$/i.test(trimmed)) {
        return { ok: true, isDeepAllCaps: false };
      }
    }
    return { ok: false, isDeepAllCaps: false };
  }

  // Frases de corpo corrido em mixed case (mesmo em outline / struct_tree / typography)
  if (!isAllCaps) {
    if (/[.:]$/.test(trimmed)) return { ok: false, isDeepAllCaps: false };
    if (countWords(trimmed) > 12) return { ok: false, isDeepAllCaps: false };
    if (BODY_VERB_OR_CLAUSE_RE.test(norm)) return { ok: false, isDeepAllCaps: false };
  }

  return { ok: true, isDeepAllCaps: false };
}

/**
 * Detecta blocos contíguos (>= 3 linhas `ANEXO ...` consecutivas na mesma página
 * sem conteúdo substantivo entre elas) e devolve suas coordenadas para exclusão
 * como divisores de seção ativa (listas de capa/fechamento).
 */
export function buildAnnexListCoordsToExclude(entries: IndexedLineEntry[]): Set<string> {
  const excluded = new Set<string>();
  const byPage = new Map<string, IndexedLineEntry[]>();

  for (const e of entries) {
    if (e.isTableRow) continue;
    const pk = e.page !== undefined ? String(e.page) : "DOC";
    let list = byPage.get(pk);
    if (!list) {
      list = [];
      byPage.set(pk, list);
    }
    list.push(e);
  }

  for (const pageEntries of byPage.values()) {
    let run: IndexedLineEntry[] = [];
    let gapSinceLastAnnex = 0;

    const flush = () => {
      if (run.length >= 3) {
        for (const item of run) excluded.add(item.coord);
      }
      run = [];
      gapSinceLastAnnex = 0;
    };

    for (const entry of pageEntries) {
      const t = cleanLine(entry.text);
      if (!t) continue;
      if (ANNEX_ITEM_START_RE.test(t) && !BODY_VERB_OR_CLAUSE_RE.test(normalizeText(t))) {
        run.push(entry);
        gapSinceLastAnnex = 0;
      } else if (run.length > 0 && t.length <= 70 && !/[.;]$/.test(t) && gapSinceLastAnnex < 1) {
        // Permite no máximo 1 linha curta de continuação do mesmo título do anexo
        gapSinceLastAnnex++;
      } else {
        flush();
      }
    }
    flush();
  }

  return excluded;
}

/**
 * Recombina número isolado na linha anterior (`^\d{1,2}\.$`) com linha ALL CAPS
 * estrutural imediatamente seguinte na mesma página.
 * Permite dois pontos `:` final opcional (ex.: "3." + "DO ÓRGÃO:"), vedando ".", ",", ";".
 */
export function tryRecombineSplitHeadingNumber(
  prevEntry: IndexedLineEntry | undefined,
  currEntry: IndexedLineEntry,
  excludedCoords: Set<string>
): { combined: string; coord: string; page?: number; line?: number } | null {
  if (!prevEntry) return null;
  if (prevEntry.isTableRow || currEntry.isTableRow) return null;
  if (prevEntry.isListItem || currEntry.isListItem) return null;
  if (excludedCoords.has(prevEntry.coord) || excludedCoords.has(currEntry.coord)) return null;
  if (prevEntry.page !== currEntry.page) return null;

  const prevTrim = cleanLine(prevEntry.text);
  const numMatch = prevTrim.match(ISOLATED_SECTION_NUM_RE);
  if (!numMatch) return null;

  const currTrim = cleanLine(currEntry.text);
  if (!currTrim || currTrim.length < 3 || currTrim.length > 100) return null;
  if (/[.,;]$/.test(currTrim)) return null;
  if (TOC_DOT_LEADER_RE.test(currTrim)) return null;
  if (!isAllCapsText(currTrim)) return null;
  if (BODY_VERB_OR_CLAUSE_RE.test(normalizeText(currTrim))) return null;

  const withoutTrailingColon = currTrim.replace(/:$/, "").trim();
  if (!withoutTrailingColon || !/[A-ZÀ-ÖØ-Þ]{2,}/.test(withoutTrailingColon)) return null;

  return {
    combined: `${numMatch[1]}. ${currTrim}`,
    coord: prevEntry.coord,
    page: prevEntry.page,
    line: prevEntry.line,
  };
}
