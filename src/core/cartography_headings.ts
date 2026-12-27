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

// Preposições, artigos e conjunções que denunciam linha quebrada no meio da frase (Ajuste #3b)
const DANGLING_TRAILING_STOPWORD_RE =
  /\b(?:de|da|do|dos|das|a|o|os|as|à|em|no|na|nos|nas|para|com|por|que|e|ou|se|ao|aos|pelo|pela|entre|sobre|sob)$/i;

// Verbos e locuções típicas de corpo de cláusula (não de título)
const BODY_VERB_OR_CLAUSE_RE =
  /\b(?:devera|deverao|podera|poderao|sera|serao|exige-se|fica\s+vedad|a\s+contratada|o\s+contratante|o\s+licitante|no\s+prazo\s+de|nos\s+termos\s+d|a\s+contar\s+d|em\s+caso\s+de|mediante\s+apresentacao|tem\s+por\s+objeto)\b/i;

// Unidades de medida/tempo comuns que nunca formam capítulo numerado sem ponto (Ajuste #2)
const NUMERIC_UNIT_BLOCK_RE =
  /^\d{1,2}\s+(?:DIAS|MESES|HORAS|ANOS|REAIS|UNIDADES)\b/;

// Prefixos estruturais fortes (independentes de tipo documental)
const STRONG_STRUCTURAL_PREFIX_RE =
  /^(?:EDITAL|PREAMBULO|CLAUSULA|SECAO|CAPITULO|TITULO|ANEXO|APENDICE|ADENDO|TERMO DE REFERENCIA|ESTUDO TECNICO PRELIMINAR|PROJETO BASICO|PLANILHA|MINUTA DE CONTRATO|MINUTA DO CONTRATO|ATA DE REGISTRO|TERMO ADITIVO|ADITIVO|PARECER|NOTA TECNICA|DESPACHO|RELATORIO|DISPOSICOES GERAIS|DISPOSICOES FINAIS)\b/;

// Prefixos secundários (exigem ALL CAPS ou forma curta de título sem verbo de corpo)
const SECONDARY_STRUCTURAL_PREFIX_RE =
  /^(?:ESPECIFICACOES TECNICAS|ESPECIFICACAO TECNICA|HABILITACAO|DA HABILITACAO|QUALIFICACAO|DA QUALIFICACAO|OBJETO|DO OBJETO|OBRIGACOES|DAS OBRIGACOES|SANCOES|DAS SANCOES|VIGENCIA|PAGAMENTO|FISCALIZACAO|JUSTIFICATIVA)\b/;

function cleanLine(raw: string): string {
  return (raw || "").replace(/\s+/g, " ").trim();
}

function isAllCapsText(text: string): boolean {
  return /[A-ZÀ-ÖØ-Þ]/.test(text) && text === text.toUpperCase();
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function firstAlphaIsLower(text: string): boolean {
  const m = text.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/);
  if (!m) return false;
  const ch = m[0];
  return ch === ch.toLowerCase() && ch !== ch.toUpperCase();
}

function isLowercaseListPrefix(text: string): boolean {
  // Rejeita alíneas minúsculas e letras isoladas (i., ii., iv., a), b)) em caixa ORIGINAL
  return /^(?:[a-z]|[ivxlcdm]+)\s*[\.\-\)]\s+/.test(text);
}

function looksLikeBodySentence(trimmed: string, nextLineOnSamePage?: string): boolean {
  const norm = normalizeText(trimmed);
  if (BODY_VERB_OR_CLAUSE_RE.test(norm)) return true;
  if (DANGLING_TRAILING_STOPWORD_RE.test(trimmed)) return true;
  if (nextLineOnSamePage) {
    const nextTrim = cleanLine(nextLineOnSamePage);
    if (nextTrim && /^[a-zà-öø-ÿ]/.test(nextTrim)) return true;
  }
  return false;
}

function normalizeHeaderKey(text: string): string {
  return normalizeText(cleanLine(text))
    .replace(/\b\d+\b/g, "#")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Avalia se uma linha de texto cru é candidata a heading na Camada 3 (Fallback Léxico),
 * avaliando caixa original ANTES de normalizeText().toUpperCase().
 */
export function isLexicalHeadingCandidate(
  text: string,
  nextLineOnSamePage?: string
): boolean {
  const trimmed = cleanLine(text);
  if (!trimmed || trimmed.length < 3 || trimmed.length > 140) return false;
  if (trimmed.includes(" | ")) return false;
  if (/[;,]$/.test(trimmed)) return false;
  if (isLowercaseListPrefix(trimmed)) return false;
  if (/^[a-zà-öø-ÿ]/.test(trimmed)) return false;

  const isAllCaps = isAllCapsText(trimmed);
  const norm = normalizeText(trimmed);

  // Ajuste #2: capítulos ALL CAPS numerados sem ponto (ex.: "7 JULGAMENTO", "10 HABILITAÇÃO")
  if (isAllCaps && !/[.,;]$/.test(trimmed)) {
    const noDotMatch = trimmed.match(/^(\d{1,2})\s+([A-ZÀ-ÖØ-Þ]{2,}.*)$/);
    if (noDotMatch) {
      const letters = (trimmed.match(/[A-ZÀ-ÖØ-Þ]/g) || []).length;
      if (letters >= 3 && !NUMERIC_UNIT_BLOCK_RE.test(norm)) {
        return true;
      }
    }
  }

  // Numeração com delimitador explícito (decimal hierárquico ou romano ESTRITAMENTE maiúsculo)
  const decimalDelimMatch = trimmed.match(
    /^(\d{1,2}(?:\.\d{1,2}){0,2})(?:\.\s+|\s*[-–—]\s+)([A-ZÀ-ÖØ-Þ].*)$/
  );
  const decimalSubNoDotMatch = trimmed.match(
    /^(\d{1,2}\.\d{1,2})\s+([A-ZÀ-ÖØ-Þ].*)$/
  );
  const romanMatch = trimmed.match(
    /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\s*[\.\-–—\)]\s+([A-ZÀ-ÖØ-Þ].*)$/
  );

  if (decimalDelimMatch || decimalSubNoDotMatch || romanMatch) {
    if (isAllCaps && !/\.$/.test(trimmed) && !BODY_VERB_OR_CLAUSE_RE.test(norm)) {
      return true;
    }
    const prefix = decimalDelimMatch?.[1] || decimalSubNoDotMatch?.[1] || "";
    const depth = prefix ? prefix.split(".").length : 1;
    // Ajuste #3: anti-prosa quebrada para depth <= 2 mixed case
    if (
      depth <= 2 &&
      trimmed.length <= 80 &&
      !/[\.:]$/.test(trimmed) &&
      countWords(trimmed) <= 9 &&
      !looksLikeBodySentence(trimmed, nextLineOnSamePage)
    ) {
      return true;
    }
    return false;
  }

  // Prefixos estruturais agnósticos (somente se 1ª letra original for maiúscula)
  if (firstAlphaIsLower(trimmed)) return false;

  if (STRONG_STRUCTURAL_PREFIX_RE.test(norm)) {
    if (trimmed.length <= 120 && !/\.$/.test(trimmed)) {
      if (isAllCaps || !BODY_VERB_OR_CLAUSE_RE.test(norm)) {
        return true;
      }
    }
  }

  if (SECONDARY_STRUCTURAL_PREFIX_RE.test(norm)) {
    if (isAllCaps && trimmed.length <= 100 && !/\.$/.test(trimmed)) {
      return true;
    }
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
    pageCount ??
    new Set(entries.map((e) => e.page).filter((p): p is number => p !== undefined)).size;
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
): boolean {
  if (!meta || bodyFontSize === undefined || bodyFontSize <= 0) return false;
  if (trimmed.length < 3 || trimmed.length > 140) return false;
  if (trimmed.includes(" | ")) return false;
  if (/[;,]$/.test(trimmed)) return false;
  if (isLowercaseListPrefix(trimmed)) return false;
  if (/^[a-zà-öø-ÿ]/.test(trimmed)) return false;

  const isLargerFont =
    meta.fontSize >= bodyFontSize * 1.15 && meta.fontSize - bodyFontSize >= 1.2;
  if (isLargerFont) {
    if (/\.$/.test(trimmed) && (trimmed.length > 95 || countWords(trimmed) > 14)) {
      return false;
    }
    return true;
  }

  if (
    meta.isBold === true &&
    meta.fontSize >= bodyFontSize - 0.1 &&
    trimmed.length <= 100 &&
    !/[.;,]$/.test(trimmed) &&
    countWords(trimmed) <= 12 &&
    !looksLikeBodySentence(trimmed, nextLineOnSamePage)
  ) {
    return true;
  }

  return false;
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
 * Mescla ADITIVA das camadas 1–3 com deduplicação por prioridade:
 * outline > struct_tree > typography > lexical (Ajuste #1).
 * Em DOCX/MD preserva docx_style/markdown com prioridade equivalente a outline.
 */
export function detectOutlineHeadingsLayered(
  input: LayeredHeadingsInput
): OutlineHeadingItem[] {
  const {
    entries,
    pdfOutline,
    structTreeHeadings,
    lineTypographyMeta,
    bodyFontSize,
    pageCount,
  } = input;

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

  // Camada 1 (PDF Bookmarks/Outline) — nunca desliga Camadas 2 e 3
  if (pdfOutline && pdfOutline.length > 0) {
    for (const bm of pdfOutline) {
      const page = bm.targetPageNumber;
      if (page === null) continue;
      const matched = findMatchingEntryOnPage(entriesByPage, page, bm.title);
      const coord = matched
        ? matched.coord
        : `[PAG_${String(page).padStart(3, "0")} | L0000]`;
      const title = cleanLine(bm.title);
      candidates.push({
        coord,
        title,
        page,
        ...(matched?.line !== undefined ? { line: matched.line } : {}),
        level: bm.level,
        source: "outline",
        orderIdx: matched ? entries.indexOf(matched) : syntheticOrder++ * 0.001,
        normTitle: normalizeText(title),
        priority: PRIORITY.outline,
      });
    }
  }

  // Camada 2a (StructTree H1..H6) — aditiva
  if (structTreeHeadings && structTreeHeadings.length > 0) {
    for (const sh of structTreeHeadings) {
      const matched = findMatchingEntryOnPage(entriesByPage, sh.page, sh.text);
      if (!matched) continue;
      const title = cleanLine(sh.text);
      candidates.push({
        coord: matched.coord,
        title,
        page: sh.page,
        ...(matched.line !== undefined ? { line: matched.line } : {}),
        level: sh.level,
        source: "struct_tree",
        orderIdx: entries.indexOf(matched),
        normTitle: normalizeText(title),
        priority: PRIORITY.struct_tree,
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
      nextEntry && nextEntry.page === entry.page && !nextEntry.isTableRow
        ? nextEntry.text
        : undefined;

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

    const headerKey = normalizeHeaderKey(trimmed);
    if (runningHeaders.has(headerKey)) continue;

    const typoMeta =
      entry.line !== undefined ? lineTypographyMeta?.[entry.line] : undefined;
    if (isTypographyHeadingCandidate(trimmed, typoMeta, bodyFontSize, nextLineSamePage)) {
      candidates.push({
        coord: entry.coord,
        title: trimmed,
        ...(entry.page !== undefined ? { page: entry.page } : {}),
        ...(entry.line !== undefined ? { line: entry.line } : {}),
        source: "typography",
        orderIdx: i,
        normTitle: normalizeText(trimmed),
        priority: PRIORITY.typography,
      });
      continue;
    }

    if (isLexicalHeadingCandidate(trimmed, nextLineSamePage)) {
      candidates.push({
        coord: entry.coord,
        title: trimmed,
        ...(entry.page !== undefined ? { page: entry.page } : {}),
        ...(entry.line !== undefined ? { line: entry.line } : {}),
        source: "lexical",
        orderIdx: i,
        normTitle: normalizeText(trimmed),
        priority: PRIORITY.lexical,
      });
    }
  }

  // Deduplicação por prioridade (por coord e por título na mesma página)
  const bestByCoord = new Map<string, Candidate>();
  for (const cand of candidates) {
    const existing = bestByCoord.get(cand.coord);
    if (!existing || cand.priority > existing.priority) {
      bestByCoord.set(cand.coord, cand);
    }
  }

  const dedupedByPageTitle = new Map<string, Candidate>();
  for (const cand of bestByCoord.values()) {
    const key = `${cand.page ?? "DOC"}::${cand.normTitle}`;
    const existing = dedupedByPageTitle.get(key);
    if (!existing || cand.priority > existing.priority) {
      dedupedByPageTitle.set(key, cand);
    }
  }

  const sorted = Array.from(dedupedByPageTitle.values()).sort(
    (a, b) => a.orderIdx - b.orderIdx
  );

  // Deduplica cabeçalhos idênticos em páginas adjacentes (exceto outline nativo)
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
