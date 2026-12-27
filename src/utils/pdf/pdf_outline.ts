// ============================================================================
// Extração de Outline Nativo, Metadados Tipográficos (fontSize/bold) e StructTree
// docgov-engine v2.0.7 — src/utils/pdf/pdf_outline.ts
// ============================================================================

import { extractOutline } from "unpdf";
import { sanitizeControlChars } from "../text.ts";
import type {
  PdfLineTypographyMeta,
  PdfOutlineEntry,
  PdfStructTreeHeading,
} from "../../types/index.ts";

export interface RawPdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontName?: string;
}

export interface ReconstructedLineWithMeta {
  text: string;
  fontSize: number;
  charCount: number;
  fontNames: string[];
  isBold?: boolean;
}

function flattenOutlineItems(
  items: Array<any>,
  level: number,
  out: PdfOutlineEntry[]
): void {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    const title = sanitizeControlChars(String(item?.title ?? ""))
      .replace(/\s+/g, " ")
      .trim();
    const rawPage = item?.targetPageNumber;
    const targetPageNumber =
      typeof rawPage === "number" && Number.isInteger(rawPage) && rawPage >= 1
        ? rawPage
        : null;
    if (title) {
      out.push({ title, level, targetPageNumber });
    }
    if (Array.isArray(item?.items) && item.items.length > 0) {
      flattenOutlineItems(item.items, Math.min(6, level + 1), out);
    }
  }
}

/**
 * Camada 1: extrai bookmarks/outline nativos do PDF em 1 única chamada fora do loop.
 * Fail-soft: retorna [] em caso de erro ou ausência de outline.
 */
export async function extractPdfOutlineSafe(
  pdfProxy: any | null
): Promise<PdfOutlineEntry[]> {
  if (!pdfProxy) return [];
  try {
    const rawOutline = await extractOutline(pdfProxy);
    const out: PdfOutlineEntry[] = [];
    flattenOutlineItems(rawOutline as Array<any>, 1, out);
    return out;
  } catch {
    return [];
  }
}

/**
 * Reconstrói linhas por eixo Y e preserva fontSize dominante (ponderado por chars)
 * e fontNames por linha, sem alterar a lógica de agrupamento/colunas.
 */
export function reconstructLinesWithMetaFromTextItems(
  items: Array<any>,
  yTolerance: number = 2.5,
  colGapThreshold: number = 18
): ReconstructedLineWithMeta[] {
  const validItems: RawPdfTextItem[] = [];

  for (const raw of items || []) {
    if (typeof raw?.str !== "string" || raw.str.length === 0) continue;

    const x =
      Array.isArray(raw.transform) && typeof raw.transform[4] === "number"
        ? raw.transform[4]
        : 0;
    const y =
      Array.isArray(raw.transform) && typeof raw.transform[5] === "number"
        ? raw.transform[5]
        : 0;
    const fontSize =
      typeof raw.height === "number" && raw.height > 0
        ? raw.height
        : (Array.isArray(raw.transform) && Math.abs(raw.transform[0])) || 10;
    const width =
      typeof raw.width === "number" && raw.width > 0
        ? raw.width
        : raw.str.length * fontSize * 0.55;
    const height =
      typeof raw.height === "number" && raw.height > 0 ? raw.height : fontSize;
    const fontName =
      typeof raw.fontName === "string" && raw.fontName.length > 0
        ? raw.fontName
        : undefined;

    validItems.push({ str: raw.str, x, y, width, height, fontSize, fontName });
  }

  if (validItems.length === 0) return [];

  validItems.sort((a, b) => {
    if (Math.abs(b.y - a.y) > yTolerance) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  interface LineCluster {
    anchorY: number;
    avgY: number;
    items: RawPdfTextItem[];
  }

  const clusters: LineCluster[] = [];

  for (const it of validItems) {
    let matchedCluster: LineCluster | null = null;
    for (const c of clusters) {
      if (Math.abs(c.anchorY - it.y) <= yTolerance) {
        matchedCluster = c;
        break;
      }
    }

    if (matchedCluster) {
      matchedCluster.items.push(it);
      const n = matchedCluster.items.length;
      matchedCluster.avgY = (matchedCluster.avgY * (n - 1) + it.y) / n;
    } else {
      clusters.push({ anchorY: it.y, avgY: it.y, items: [it] });
    }
  }

  clusters.sort((a, b) => b.avgY - a.avgY);

  const lines: ReconstructedLineWithMeta[] = [];

  for (const cluster of clusters) {
    cluster.items.sort((a, b) => a.x - b.x);

    let lineText = "";
    let prevItem: RawPdfTextItem | null = null;
    const fontWeights = new Map<number, number>();
    const fontNamesSet = new Set<string>();

    for (const item of cluster.items) {
      const itemStr = item.str;
      if (!itemStr && itemStr !== "") continue;

      if (
        prevItem &&
        Math.abs(item.x - prevItem.x) <= 1.0 &&
        Math.abs(item.y - prevItem.y) <= 1.0 &&
        itemStr.trim() === prevItem.str.trim()
      ) {
        continue;
      }

      const trimmedLen = itemStr.trim().length;
      if (trimmedLen > 0) {
        const roundedFs = Math.round(item.fontSize * 10) / 10;
        fontWeights.set(roundedFs, (fontWeights.get(roundedFs) ?? 0) + trimmedLen);
        if (item.fontName) fontNamesSet.add(item.fontName);
      }

      if (!prevItem) {
        lineText = itemStr;
      } else {
        const estimatedPrevWidth = Math.max(
          1,
          prevItem.str.length * prevItem.fontSize * 0.55
        );
        const effectivePrevWidth =
          prevItem.width > 0
            ? Math.min(prevItem.width, estimatedPrevWidth)
            : estimatedPrevWidth;

        const prevEnd = prevItem.x + effectivePrevWidth;
        const gap = item.x - prevEnd;
        const deltaX = item.x - prevItem.x;

        const prevTrimmed = lineText.trim();
        const currTrimmed = itemStr.trim();

        const isShortToken = prevItem.str.trim().length <= 4;
        const isColumnGutter =
          (gap >= colGapThreshold || (isShortToken && deltaX >= 35)) &&
          prevTrimmed.length > 0 &&
          currTrimmed.length > 0;

        if (isColumnGutter) {
          if (prevTrimmed.endsWith("|") || currTrimmed.startsWith("|")) {
            lineText += (lineText.endsWith(" ") ? "" : " ") + currTrimmed;
          } else {
            lineText += " | " + currTrimmed;
          }
        } else if (
          lineText &&
          !lineText.endsWith(" ") &&
          !itemStr.startsWith(" ") &&
          !/^[,\.;:\?!\)\]]/.test(currTrimmed) &&
          gap > 1.0
        ) {
          lineText += " " + itemStr;
        } else {
          lineText += itemStr;
        }
      }

      prevItem = item;
    }

    const cleaned = sanitizeControlChars(lineText).replace(/\s+/g, " ").trim();
    if (cleaned) {
      let dominantFs = 10;
      let maxWeight = -1;
      for (const [fs, w] of fontWeights.entries()) {
        if (w > maxWeight || (w === maxWeight && fs > dominantFs)) {
          maxWeight = w;
          dominantFs = fs;
        }
      }
      lines.push({
        text: cleaned,
        fontSize: dominantFs,
        charCount: cleaned.length,
        fontNames: Array.from(fontNamesSet),
      });
    }
  }

  return lines;
}

/**
 * Mediana ponderada por quantidade de caracteres de fontSize no documento inteiro.
 */
export function computeWeightedMedianFontSize(
  pagesMeta: ReconstructedLineWithMeta[][]
): number | undefined {
  const buckets = new Map<number, number>();
  let totalWeight = 0;

  for (const page of pagesMeta) {
    for (const line of page) {
      if (!Number.isFinite(line.fontSize) || line.fontSize <= 0) continue;
      if (line.charCount <= 0) continue;
      const fs = Math.round(line.fontSize * 10) / 10;
      buckets.set(fs, (buckets.get(fs) ?? 0) + line.charCount);
      totalWeight += line.charCount;
    }
  }

  if (totalWeight === 0) return undefined;
  const sorted = Array.from(buckets.entries()).sort((a, b) => a[0] - b[0]);
  const half = totalWeight / 2;
  let acc = 0;
  for (const [fs, weight] of sorted) {
    acc += weight;
    if (acc >= half) return fs;
  }
  return sorted[sorted.length - 1]?.[0];
}

/**
 * Lookup oportunista e fail-soft em page.commonObjs (já populado por inspectPages)
 * para inferir isBold sem disparar nova chamada a getOperatorList().
 */
export function enrichLineMetaWithCommonObjs(
  page: any | null,
  pageLineMeta: ReconstructedLineWithMeta[]
): void {
  if (!page?.commonObjs || pageLineMeta.length === 0) return;
  try {
    const cache = new Map<string, boolean>();
    for (const line of pageLineMeta) {
      if (line.fontNames.length === 0) continue;
      let anyBold = false;
      for (const fn of line.fontNames) {
        if (cache.has(fn)) {
          if (cache.get(fn)) anyBold = true;
          continue;
        }
        let isFontBold = false;
        try {
          if (page.commonObjs.has?.(fn)) {
            const fontObj = page.commonObjs.get(fn);
            isFontBold = Boolean(fontObj?.bold || fontObj?.black);
          }
        } catch {
          isFontBold = false;
        }
        cache.set(fn, isFontBold);
        if (isFontBold) anyBold = true;
      }
      if (anyBold) {
        line.isBold = true;
      }
    }
  } catch {
    // Fail-soft: commonObjs indisponível ou parcialmente populado
  }
}

function collectStructHeadingMcids(
  node: any,
  out: Array<{ level: number; mcids: Set<string> }>
): void {
  if (!node || typeof node !== "object") return;
  const role = typeof node.role === "string" ? node.role : "";
  const match = role.match(/^H([1-6])?$/i);
  if (match && Array.isArray(node.children)) {
    const level = match[1] ? Number(match[1]) : 1;
    const mcids = new Set<string>();
    const gather = (child: any) => {
      if (!child || typeof child !== "object") return;
      if (child.type === "content" && typeof child.id === "string") {
        mcids.add(child.id);
      } else if (Array.isArray(child.children)) {
        for (const sub of child.children) gather(sub);
      }
    };
    gather(node);
    if (mcids.size > 0) {
      out.push({ level, mcids });
    }
    return;
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectStructHeadingMcids(child, out);
    }
  }
}

/**
 * Sonda opportunística de page.getStructTree() (acionada somente quando outline < 3).
 * Retorna { supported, headings } — se supported === false, desabilitar nas próximas páginas.
 */
export async function tryExtractStructTreeHeadings(
  page: any | null,
  pageNumber: number
): Promise<{ supported: boolean; headings: PdfStructTreeHeading[] }> {
  if (!page || typeof page.getStructTree !== "function") {
    return { supported: false, headings: [] };
  }
  try {
    const tree = await page.getStructTree();
    if (!tree) {
      return { supported: false, headings: [] };
    }
    const headingNodes: Array<{ level: number; mcids: Set<string> }> = [];
    collectStructHeadingMcids(tree, headingNodes);
    if (headingNodes.length === 0) {
      return { supported: true, headings: [] };
    }
    const marked = await page.getTextContent({ includeMarkedContent: true });
    const mcidTexts = new Map<string, string[]>();
    const stack: string[] = [];
    for (const item of marked?.items || []) {
      if (item?.type === "beginMarkedContent" || item?.type === "beginMarkedContentProps") {
        stack.push(typeof item.id === "string" ? item.id : "");
      } else if (item?.type === "endMarkedContent") {
        stack.pop();
      } else if (typeof item?.str === "string" && stack.length > 0) {
        const currentId = stack[stack.length - 1];
        if (currentId) {
          const arr = mcidTexts.get(currentId) ?? [];
          arr.push(item.str);
          mcidTexts.set(currentId, arr);
        }
      }
    }
    const headings: PdfStructTreeHeading[] = [];
    for (const hn of headingNodes) {
      const parts: string[] = [];
      for (const id of hn.mcids) {
        const segs = mcidTexts.get(id);
        if (segs) parts.push(...segs);
      }
      const text = sanitizeControlChars(parts.join(" ")).replace(/\s+/g, " ").trim();
      if (text && text.length >= 3 && text.length <= 140 && !text.includes(" | ")) {
        headings.push({ page: pageNumber, level: hn.level, text });
      }
    }
    return { supported: true, headings };
  } catch {
    return { supported: false, headings: [] };
  }
}

export function buildTypographyMetaMap(
  pages: Array<{ lines: Array<{ line: number }> }>,
  pagesMeta: ReconstructedLineWithMeta[][]
): Record<number, PdfLineTypographyMeta> | undefined {
  const map: Record<number, PdfLineTypographyMeta> = {};
  let hasEntries = false;
  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const pageLines = pages[pIdx]?.lines || [];
    const metaLines = pagesMeta[pIdx] || [];
    for (let lIdx = 0; lIdx < metaLines.length; lIdx++) {
      const lineItem = pageLines[lIdx];
      const meta = metaLines[lIdx];
      if (!lineItem || !meta) continue;
      map[lineItem.line] = meta.isBold
        ? { fontSize: meta.fontSize, isBold: true }
        : { fontSize: meta.fontSize };
      hasEntries = true;
    }
  }
  return hasEntries ? map : undefined;
}
