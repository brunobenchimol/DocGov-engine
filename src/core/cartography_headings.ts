// ============================================================================
// Hierarquia Estrutural Agnóstica em 3 Camadas & Filtro Léxico Purificado
// docgov-engine v2.0.8 — src/core/cartography_headings.ts
// ============================================================================

import type {
  OutlineHeadingItem,
  OutlineHeadingSource,
  PdfLineTypographyMeta,
  PdfOutlineEntry,
  PdfStructTreeHeading,
} from "../types/index.ts";
import { type IndexedLineEntry, normalizeText } from "./cartography_rules.ts";
import {
  BODY_VERB_OR_CLAUSE_RE,
  NUMERIC_UNIT_BLOCK_RE,
  buildAnnexListCoordsToExclude,
  cleanLine,
  countWords,
  evaluateUniversalPdfHeadingHygiene,
  firstAlphaIsLower,
  isAllCapsText,
  isMacroStructuralHeadingTitle,
  looksLikeBodySentence,
  normalizeHeaderKey,
  tryRecombineSplitHeadingNumber,
} from "./cartography_heading_filters.ts";

export { evaluateUniversalPdfHeadingHygiene, isMacroStructuralHeadingTitle };

const PRIORITY: Record<OutlineHeadingSource, number> = {
  outline: 4,
  docx_style: 4,
  markdown: 4,
  struct_tree: 3,
  typography: 2,
  lexical: 1,
};

const STRONG_STRUCTURAL_PREFIX_RE =
  /^(?:EDITAL|PREAMBULO|CLAUSULA|SECAO|CAPITULO|TITULO|ANEXO|APENDICE|ADENDO|TERMO DE REFERENCIA|ESTUDO TECNICO PRELIMINAR|PROJETO BASICO|PLANILHA|MINUTA DE CONTRATO|MINUTA DO CONTRATO|ATA DE REGISTRO|TERMO ADITIVO|ADITIVO|PARECER|NOTA TECNICA|DESPACHO|RELATORIO|DISPOSICOES GERAIS|DISPOSICOES FINAIS)\b/;

const SECONDARY_STRUCTURAL_PREFIX_RE =
  /^(?:ESPECIFICACOES TECNICAS|ESPECIFICACAO TECNICA|HABILITACAO|DA HABILITACAO|QUALIFICACAO|DA QUALIFICACAO|OBJETO|DO OBJETO|OBRIGACOES|DAS OBRIGACOES|SANCOES|DAS SANCOES|VIGENCIA|PAGAMENTO|FISCALIZACAO|JUSTIFICATIVA)\b/;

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
  const excludedAnnexCoords = buildAnnexListCoordsToExclude(entries);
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
      if (matched && excludedAnnexCoords.has(matched.coord)) continue;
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
      if (!matched || excludedAnnexCoords.has(matched.coord)) continue;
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
    if (excludedAnnexCoords.has(entry.coord)) continue;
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

    const recombined = tryRecombineSplitHeadingNumber(entries[i - 1], entry, excludedAnnexCoords);
    if (recombined) {
      const typoMetaCurr = entry.line !== undefined ? lineTypographyMeta?.[entry.line] : undefined;
      const recombSource: OutlineHeadingSource =
        typoMetaCurr && bodyFontSize && typoMetaCurr.fontSize >= bodyFontSize * 1.15
          ? "typography"
          : "lexical";
      candidates.push({
        coord: recombined.coord,
        title: recombined.combined,
        ...(recombined.page !== undefined ? { page: recombined.page } : {}),
        ...(recombined.line !== undefined ? { line: recombined.line } : {}),
        source: recombSource,
        orderIdx: i - 1,
        normTitle: normalizeText(recombined.combined),
        priority: PRIORITY[recombSource],
      });
      continue;
    }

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
