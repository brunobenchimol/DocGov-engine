// ============================================================================
// Hierarquia Estrutural Agnóstica em 3 Camadas & Filtro Léxico Purificado
// docgov-engine v2.0.7 — src/core/cartography_headings.ts
// ============================================================================

import type {
  OutlineHeadingItem,
  OutlineHeadingSource,
  PdfLineTypographyMeta,
  PdfOutlineEntry,
  PdfStructTreeHeading,
} from "../types/index.ts";
import { type IndexedLineEntry, normalizeText } from "./cartography_rules.ts";

const PRIORITY: Record<OutlineHeadingSource, number> = {
  outline: 4,
  docx_style: 4,
  markdown: 4,
  struct_tree: 3,
  typography: 2,
  lexical: 1,
};

// Preposições, artigos e conjunções que denunciam linha quebrada no meio da frase
const DANGLING_TRAILING_STOPWORD_RE =
  /\b(?:de|da|do|dos|das|a|o|os|as|à|em|no|na|nos|nas|para|com|por|que|e|ou|se|ao|aos|pelo|pela|entre|sobre|sob)$/i;

// Verbos e locuções típicas de corpo de cláusula (nunca título em mixed case)
const BODY_VERB_OR_CLAUSE_RE =
  /\b(?:devera|deverao|podera|poderao|sera|serao|serao observadas|exige-se|fica\s+vedad|a\s+contratada|o\s+contratante|o\s+licitante|no\s+prazo\s+de|nos\s+termos\s+d|a\s+contar\s+d|em\s+caso\s+de|mediante\s+apresentacao|tem\s+por\s+objeto|a\s+plataforma\s+deve|o\s+atraso\s+superior|o\s+presente\s+contrato|fazem\s+parte\s+integrante|a\s+devolucao\s+da|o\s+prazo\s+de\s+vigencia|este\s+contrato|as\s+partes)\b/i;

const NUMERIC_UNIT_BLOCK_RE =
  /^\d{1,2}\s+(?:DIAS|MESES|HORAS|ANOS|REAIS|UNIDADES)\b/;

const FORMULA_OR_EQUATION_RE =
  /[=<>].*[+\-*/x×]|^[A-Z]\s*=\s*\(/;

const DEEP_NUMBERING_RE = /^(\d{1,2}(?:\.\d{1,2}){2,})\.?\s+/;

const MACRO_PREFIX_NORM_RE =
  /^(?:EDITAL|CLAUSULA|CAPITULO|SECAO|ANEXO|ADENDO|APENDICE|TERMO DE REFERENCIA|ESTUDO TECNICO PRELIMINAR|MINUTA|ATA DE REGISTRO|PLANILHA)\b/;

const MACRO_COMMA_LOWER_PROSE_RE =
  /^(?:EDITAL|CL[ÁA]USULA|CAP[IÍ]TULO|SE[ÇC][ÃA]O|ANEXO|ADENDO|AP[EÊ]NDICE|TERMO DE REFER[EÊ]NCIA|ESTUDO T[EÉ]CNICO PRELIMINAR|MINUTA(?:\s+D[EO]\s+CONTRATO)?|ATA DE REGISTRO|PLANILHA)\s*,\s+[a-zà-öø-ÿ]/;

const STRONG_STRUCTURAL_PREFIX_RE =
  /^(?:EDITAL|PREAMBULO|CLAUSULA|SECAO|CAPITULO|TITULO|ANEXO|APENDICE|ADENDO|TERMO DE REFERENCIA|ESTUDO TECNICO PRELIMINAR|PROJETO BASICO|PLANILHA|MINUTA DE CONTRATO|MINUTA DO CONTRATO|ATA DE REGISTRO|TERMO ADITIVO|ADITIVO|PARECER|NOTA TECNICA|DESPACHO|RELATORIO|DISPOSICOES GERAIS|DISPOSICOES FINAIS)\b/;

const SECONDARY_STRUCTURAL_PREFIX_RE =
  /^(?:ESPECIFICACOES TECNICAS|ESPECIFICACAO TECNICA|HABILITACAO|DA HABILITACAO|QUALIFICACAO|DA QUALIFICACAO|OBJETO|DO OBJETO|OBRIGACOES|DAS OBRIGACOES|SANCOES|DAS SANCOES|VIGENCIA|PAGAMENTO|FISCALIZACAO|JUSTIFICATIVA)\b/;

const cleanLine = (raw: string): string => (raw || "").replace(/\s+/g, " ").trim();
const isAllCapsText = (text: string): boolean => /[A-ZÀ-ÖØ-Þ]/.test(text) && text === text.toUpperCase();
const countWords = (text: string): number => text.split(/\s+/).filter(Boolean).length;
const isLowercaseListPrefix = (text: string): boolean => /^(?:[a-z]|[ivxlcdm]+)\s*[\.\-\)]\s+/.test(text);

function firstAlphaIsLower(text: string): boolean {
  const m = text.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/);
  return Boolean(m && m[0] === m[0].toLowerCase() && m[0] !== m[0].toUpperCase());
}

function isMacroCommaContinuation(trimmed: string): boolean {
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

function looksLikeBodySentence(trimmed: string, nextLineOnSamePage?: string): boolean {
  if (BODY_VERB_OR_CLAUSE_RE.test(normalizeText(trimmed))) return true;
  if (DANGLING_TRAILING_STOPWORD_RE.test(trimmed)) return true;
  if (nextLineOnSamePage) {
    const nextTrim = cleanLine(nextLineOnSamePage);
    if (nextTrim && /^[a-zà-öø-ÿ]/.test(nextTrim)) return true;
  }
  return false;
}

function normalizeHeaderKey(text: string): string {
  return normalizeText(cleanLine(text)).replace(/\b\d+\b/g, "#").replace(/\s+/g, " ").trim();
}

/**
 * Higiene universal aplicada sobre TODAS as camadas de PDF
 * (`outline`, `struct_tree`, `typography` e `lexical`).
 * Retorna `{ ok, isDeepAllCaps }` para rebaixar profundidade >= 3 ALL CAPS à prioridade secundária.
 */
export function evaluateUniversalPdfHeadingHygiene(
  rawText: string
): { ok: boolean; isDeepAllCaps: boolean } {
  const trimmed = cleanLine(rawText);
  if (!trimmed || trimmed.length < 3 || trimmed.length > 140) return { ok: false, isDeepAllCaps: false };
  if (trimmed.includes(" | ")) return { ok: false, isDeepAllCaps: false };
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
  const isMacro = isMacroStructuralHeadingTitle(trimmed);
  if (isMacro) {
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
 * Avalia se uma linha de texto cru é candidata na Camada 3 (Fallback Léxico),
 * após higiene universal e caixa original pré-normalizeText().
 */
export function isLexicalHeadingCandidate(
  text: string,
  nextLineOnSamePage?: string
): boolean {
  const trimmed = cleanLine(text);
  const hygiene = evaluateUniversalPdfHeadingHygiene(trimmed);
  if (!hygiene.ok) return false;
  if (hygiene.isDeepAllCaps) return true;

  const isAllCaps = isAllCapsText(trimmed);
  const norm = normalizeText(trimmed);

  // Capítulos ALL CAPS numerados sem ponto (ex.: "7 JULGAMENTO", "10 HABILITAÇÃO")
  if (isAllCaps && !/[.,;]$/.test(trimmed)) {
    const noDotMatch = trimmed.match(/^(\d{1,2})\s+([A-ZÀ-ÖØ-Þ]{2,}.*)$/);
    if (noDotMatch) {
      const letters = (trimmed.match(/[A-ZÀ-ÖØ-Þ]/g) || []).length;
      if (letters >= 3 && !NUMERIC_UNIT_BLOCK_RE.test(norm)) return true;
    }
  }

  // Numeração com delimitador explícito (decimal ou romano ESTRITAMENTE maiúsculo)
  const decimalDelimMatch = trimmed.match(
    /^(\d{1,2}(?:\.\d{1,2}){0,2})(?:\.\s+|\s*[-–—]\s+)([A-ZÀ-ÖØ-Þ].*)$/
  );
  const decimalSubNoDotMatch = trimmed.match(/^(\d{1,2}\.\d{1,2})\s+([A-ZÀ-ÖØ-Þ].*)$/);
  const romanMatch = trimmed.match(
    /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\s*[\.\-–—\)]\s+([A-ZÀ-ÖØ-Þ].*)$/
  );

  if (decimalDelimMatch || decimalSubNoDotMatch || romanMatch) {
    if (isAllCaps && !/\.$/.test(trimmed) && !BODY_VERB_OR_CLAUSE_RE.test(norm)) return true;
    const prefix = decimalDelimMatch?.[1] || decimalSubNoDotMatch?.[1] || "";
    const depth = prefix ? prefix.split(".").length : 1;
    return (
      depth <= 2 &&
      trimmed.length <= 80 &&
      !/[\.:]$/.test(trimmed) &&
      countWords(trimmed) <= 9 &&
      !looksLikeBodySentence(trimmed, nextLineOnSamePage)
    );
  }

  if (firstAlphaIsLower(trimmed)) return false;

  if (STRONG_STRUCTURAL_PREFIX_RE.test(norm) && trimmed.length <= 120 && !/\.$/.test(trimmed)) {
    if (isAllCaps || !BODY_VERB_OR_CLAUSE_RE.test(norm)) return true;
  }

  if (SECONDARY_STRUCTURAL_PREFIX_RE.test(norm)) {
    if (isAllCaps && trimmed.length <= 100 && !/\.$/.test(trimmed)) return true;
    if (
      trimmed.length <= 70 &&
      !/[\.:]$/.test(trimmed) &&
      countWords(trimmed) <= 9 &&
      !looksLikeBodySentence(trimmed, nextLineOnSamePage)
    ) {
      return true;
    }
  }

  return false;
}

export function isHeadingCandidate(
  text: string,
  isExplicitHeading: boolean = false,
  isTableRow: boolean = false,
  nextLineOnSamePage?: string
): boolean {
  if (isTableRow) return false;
  const trimmed = cleanLine(text);
  if (!trimmed || trimmed.length > 140) return false;
  if (isExplicitHeading) return true;
  return isLexicalHeadingCandidate(trimmed, nextLineOnSamePage);
}

function buildRunningHeaderBlacklist(
  entries: IndexedLineEntry[],
  pageCount?: number
): Set<string> {
  const blacklist = new Set<string>();
  const resolvedPageCount =
    pageCount ?? new Set(entries.map((e) => e.page).filter((p): p is number => p !== undefined)).size;
  if (resolvedPageCount < 3) return blacklist;

  const threshold = Math.max(3, Math.ceil(resolvedPageCount * 0.4));
  const pagesByKey = new Map<string, Set<number>>();
  for (const e of entries) {
    if (e.page === undefined || e.isTableRow) continue;
    const key = normalizeHeaderKey(e.text);
    if (!key || key.length < 4) continue;
    const set = pagesByKey.get(key) ?? new Set<number>();
    set.add(e.page);
    pagesByKey.set(key, set);
  }
  for (const [key, pages] of pagesByKey.entries()) {
    if (pages.size >= threshold) blacklist.add(key);
  }
  return blacklist;
}

function isTypographyHeadingCandidate(
  trimmed: string,
  meta: PdfLineTypographyMeta | undefined,
  bodyFontSize: number | undefined,
  nextLineOnSamePage?: string
): { ok: boolean; isDeepAllCaps: boolean } {
  if (!meta || bodyFontSize === undefined || bodyFontSize <= 0) {
    return { ok: false, isDeepAllCaps: false };
  }
  const hygiene = evaluateUniversalPdfHeadingHygiene(trimmed);
  if (!hygiene.ok) return { ok: false, isDeepAllCaps: false };

  // Títulos reais com fonte destacada acima da mediana do corpo
  if (meta.fontSize >= bodyFontSize * 1.15 && meta.fontSize - bodyFontSize >= 1.2) {
    return { ok: true, isDeepAllCaps: hygiene.isDeepAllCaps };
  }

  // Negrito no mesmo tamanho do corpo: régua estrita (<= 85 chars, sem [.,;:], verbo ou continuação minúscula)
  if (
    meta.isBold === true &&
    meta.fontSize >= bodyFontSize - 0.1 &&
    trimmed.length <= 85 &&
    !/[.,;:]$/.test(trimmed) &&
    !looksLikeBodySentence(trimmed, nextLineOnSamePage)
  ) {
    return { ok: true, isDeepAllCaps: hygiene.isDeepAllCaps };
  }

  return { ok: false, isDeepAllCaps: false };
}

function findMatchingEntryOnPage(
  entriesByPage: Map<number, IndexedLineEntry[]>,
  page: number,
  targetTitle: string
): IndexedLineEntry | undefined {
  const list = entriesByPage.get(page);
  if (!list || list.length === 0) return undefined;
  const normTarget = normalizeText(cleanLine(targetTitle));
  if (!normTarget) return list[0];

  const exact = list.find((e) => normalizeText(cleanLine(e.text)) === normTarget);
  if (exact) return exact;

  const contains = list.find((e) => {
    const nt = normalizeText(cleanLine(e.text));
    return nt.length > 0 && (nt.includes(normTarget) || (nt.length >= 6 && normTarget.includes(nt)));
  });
  return contains ?? list[0];
}

export interface LayeredHeadingsInput {
  entries: IndexedLineEntry[];
  pdfOutline?: PdfOutlineEntry[];
  structTreeHeadings?: PdfStructTreeHeading[];
  lineTypographyMeta?: Record<number, PdfLineTypographyMeta>;
  bodyFontSize?: number;
  pageCount?: number;
}

/**
 * Mescla ADITIVA das camadas 1–3 com higiene universal em TODAS as camadas PDF
 * e deduplicação por prioridade: outline > struct_tree > typography > lexical.
 */
export function detectOutlineHeadingsLayered(
  input: LayeredHeadingsInput
): OutlineHeadingItem[] {
  const { entries, pdfOutline, structTreeHeadings, lineTypographyMeta, bodyFontSize, pageCount } = input;

  const runningHeaders = buildRunningHeaderBlacklist(entries, pageCount);
  const entriesByPage = new Map<number, IndexedLineEntry[]>();
  for (const e of entries) {
    if (e.page !== undefined) {
      const list = entriesByPage.get(e.page) ?? [];
      list.push(e);
      entriesByPage.set(e.page, list);
    }
  }

  interface Candidate extends OutlineHeadingItem {
    orderIdx: number;
    normTitle: string;
    priority: number;
  }
  const candidates: Candidate[] = [];
  let syntheticOrder = 0;

  // Camada 1 (PDF Bookmarks/Outline) — sujeita à higiene universal
  if (pdfOutline && pdfOutline.length > 0) {
    for (const bm of pdfOutline) {
      if (bm.targetPageNumber === null) continue;
      const title = cleanLine(bm.title);
      const hygiene = evaluateUniversalPdfHeadingHygiene(title);
      if (!hygiene.ok) continue;
      const matched = findMatchingEntryOnPage(entriesByPage, bm.targetPageNumber, title);
      const coord = matched ? matched.coord : `[PAG_${String(bm.targetPageNumber).padStart(3, "0")} | L0000]`;
      candidates.push({
        coord,
        title,
        page: bm.targetPageNumber,
        ...(matched?.line !== undefined ? { line: matched.line } : {}),
        level: hygiene.isDeepAllCaps ? Math.max(3, bm.level) : bm.level,
        source: "outline",
        orderIdx: matched ? entries.indexOf(matched) : syntheticOrder++ * 0.001,
        normTitle: normalizeText(title),
        priority: hygiene.isDeepAllCaps ? 0.5 : PRIORITY.outline,
      });
    }
  }

  // Camada 2a (StructTree H1..H6) — sujeita à higiene universal
  if (structTreeHeadings && structTreeHeadings.length > 0) {
    for (const sh of structTreeHeadings) {
      const title = cleanLine(sh.text);
      const hygiene = evaluateUniversalPdfHeadingHygiene(title);
      if (!hygiene.ok) continue;
      const matched = findMatchingEntryOnPage(entriesByPage, sh.page, title);
      if (!matched) continue;
      candidates.push({
        coord: matched.coord,
        title,
        page: sh.page,
        ...(matched.line !== undefined ? { line: matched.line } : {}),
        level: hygiene.isDeepAllCaps ? Math.max(3, sh.level) : sh.level,
        source: "struct_tree",
        orderIdx: entries.indexOf(matched),
        normTitle: normalizeText(title),
        priority: hygiene.isDeepAllCaps ? 0.5 : PRIORITY.struct_tree,
      });
    }
  }

  // Camada 1 (DOCX/MD explícitos) + Camada 2b (PDF typography) + Camada 3 (lexical purificado)
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.isTableRow) continue;
    if (entry.isListItem && !entry.isExplicitHeading) continue;
    const trimmed = cleanLine(entry.text);
    if (!trimmed) continue;

    const nextEntry = entries[i + 1];
    const nextLineSamePage =
      nextEntry && nextEntry.page === entry.page && !nextEntry.isTableRow ? nextEntry.text : undefined;

    if (entry.isExplicitHeading) {
      const source: OutlineHeadingSource = entry.headingSource ?? "docx_style";
      candidates.push({
        coord: entry.coord,
        title: trimmed,
        ...(entry.page !== undefined ? { page: entry.page } : {}),
        ...(entry.line !== undefined ? { line: entry.line } : {}),
        ...(entry.headingLevel !== undefined ? { level: entry.headingLevel } : {}),
        source,
        orderIdx: i,
        normTitle: normalizeText(trimmed),
        priority: PRIORITY[source],
      });
      continue;
    }

    if (runningHeaders.has(normalizeHeaderKey(trimmed))) continue;

    const typoMeta = entry.line !== undefined ? lineTypographyMeta?.[entry.line] : undefined;
    const typoRes = isTypographyHeadingCandidate(trimmed, typoMeta, bodyFontSize, nextLineSamePage);
    if (typoRes.ok) {
      candidates.push({
        coord: entry.coord,
        title: trimmed,
        ...(entry.page !== undefined ? { page: entry.page } : {}),
        ...(entry.line !== undefined ? { line: entry.line } : {}),
        source: "typography",
        orderIdx: i,
        normTitle: normalizeText(trimmed),
        priority: typoRes.isDeepAllCaps ? 0.5 : PRIORITY.typography,
      });
      continue;
    }

    if (isLexicalHeadingCandidate(trimmed, nextLineSamePage)) {
      const hygiene = evaluateUniversalPdfHeadingHygiene(trimmed);
      candidates.push({
        coord: entry.coord,
        title: trimmed,
        ...(entry.page !== undefined ? { page: entry.page } : {}),
        ...(entry.line !== undefined ? { line: entry.line } : {}),
        source: "lexical",
        orderIdx: i,
        normTitle: normalizeText(trimmed),
        priority: hygiene.isDeepAllCaps ? 0.5 : PRIORITY.lexical,
      });
    }
  }

  const bestByCoord = new Map<string, Candidate>();
  for (const cand of candidates) {
    const existing = bestByCoord.get(cand.coord);
    if (!existing || cand.priority > existing.priority) bestByCoord.set(cand.coord, cand);
  }

  const dedupedByPageTitle = new Map<string, Candidate>();
  for (const cand of bestByCoord.values()) {
    const key = `${cand.page ?? "DOC"}::${cand.normTitle}`;
    const existing = dedupedByPageTitle.get(key);
    if (!existing || cand.priority > existing.priority) dedupedByPageTitle.set(key, cand);
  }

  const sorted = Array.from(dedupedByPageTitle.values()).sort((a, b) => a.orderIdx - b.orderIdx);

  const finalOut: OutlineHeadingItem[] = [];
  for (const c of sorted) {
    const prev = finalOut[finalOut.length - 1];
    if (
      prev &&
      c.source !== "outline" &&
      prev.source !== "outline" &&
      normalizeText(prev.title) === c.normTitle &&
      prev.page !== undefined &&
      c.page !== undefined &&
      Math.abs(c.page - prev.page) <= 1
    ) {
      continue;
    }
    finalOut.push({
      coord: c.coord,
      title: c.title,
      ...(c.page !== undefined ? { page: c.page } : {}),
      ...(c.line !== undefined ? { line: c.line } : {}),
      ...(c.level !== undefined ? { level: c.level } : {}),
      ...(c.source ? { source: c.source } : {}),
    });
  }

  return finalOut;
}
