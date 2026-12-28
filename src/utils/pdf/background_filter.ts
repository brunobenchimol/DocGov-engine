import { createHash } from "node:crypto";
import { extractImages, getResolvedPDFJS } from "unpdf";
import type { PdfPageClass, PdfPageInspectionDetail } from "../../types/index.ts";

export interface RgbaCoreStats {
  samples: number;
  nearWhiteOrTransparentRatio: number;
  darkPixelRatio: number;
  contentPixelRatio: number;
  luminanceStdDev: number;
  isHollowBackground: boolean;
}

export interface BackgroundFilterOutput {
  excludedSha256s: Set<string>;
  discardedPerPage: Map<number, { count: number; coverage: number; ids: Set<string> }>;
  skippedBackgroundCount: number;
  hollowBackgroundPages: Set<number>;
}

/**
 * Apenas imagens verdadeiramente full-page (>= 75% da área da página)
 * são elegíveis aos filtros físicos de papel timbrado / moldura vazia.
 * Gráficos e figuras embutidas (< 75%) nunca são suprimidos aqui.
 */
export const FULL_PAGE_COVERAGE_THRESHOLD = 0.75;
const MAX_BORN_DIGITAL_SAMPLE_PAGES = 3;
const CORE_SAMPLE_GRID = 128;

export function hashRgbaPixels(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * Avalia fisicamente o miolo central (15%–85% em X e Y) de uma imagem RGBA full-page.
 * - Grade densa (128x128) para não pular linhas finas de 1–2 px (gráficos/prints).
 * - Pixel de conteúdo: a >= 16 E (Y < 235 OU croma max-min > 18).
 * - Só marca como moldura/papel timbrado oco se contentPixelRatio <= 0.0015 (0,15%)
 *   E luminanceStdDev <= 8.
 */
export function inspectRgbaCoreStats(
  data: Uint8Array,
  width: number,
  height: number
): RgbaCoreStats {
  const empty: RgbaCoreStats = {
    samples: 0,
    nearWhiteOrTransparentRatio: 0,
    darkPixelRatio: 1,
    contentPixelRatio: 1,
    luminanceStdDev: 255,
    isHollowBackground: false,
  };
  if (!data || width < 20 || height < 20 || data.length < width * height * 4) {
    return empty;
  }

  const x0 = Math.floor(width * 0.15);
  const x1 = Math.ceil(width * 0.85);
  const y0 = Math.floor(height * 0.15);
  const y1 = Math.ceil(height * 0.85);
  const coreW = x1 - x0;
  const coreH = y1 - y0;
  if (coreW <= 0 || coreH <= 0) return empty;

  const stepX = Math.max(1, Math.floor(coreW / CORE_SAMPLE_GRID));
  const stepY = Math.max(1, Math.floor(coreH / CORE_SAMPLE_GRID));

  let samples = 0;
  let nearWhiteOrTransparent = 0;
  let darkPixels = 0;
  let contentPixels = 0;
  let sumY = 0;
  let sumY2 = 0;

  for (let y = y0; y < y1; y += stepY) {
    const rowOffset = y * width * 4;
    for (let x = x0; x < x1; x += stepX) {
      const idx = rowOffset + x * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      samples++;
      let lum = 255;
      if (a < 16) {
        nearWhiteOrTransparent++;
      } else {
        lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        if (lum >= 245 && chroma <= 18) nearWhiteOrTransparent++;
        if (lum < 180) darkPixels++;
        if (lum < 235 || chroma > 18) contentPixels++;
      }
      sumY += lum;
      sumY2 += lum * lum;
    }
  }

  if (samples === 0) return empty;
  const meanY = sumY / samples;
  const variance = Math.max(0, sumY2 / samples - meanY * meanY);
  const luminanceStdDev = Math.sqrt(variance);
  const nearWhiteOrTransparentRatio = nearWhiteOrTransparent / samples;
  const darkPixelRatio = darkPixels / samples;
  const contentPixelRatio = contentPixels / samples;

  const isHollowBackground =
    contentPixelRatio <= 0.0015 && luminanceStdDev <= 8;

  return {
    samples,
    nearWhiteOrTransparentRatio,
    darkPixelRatio,
    contentPixelRatio,
    luminanceStdDev,
    isHollowBackground,
  };
}

export function isHollowBorderBackgroundRgba(
  data: Uint8Array,
  width: number,
  height: number
): boolean {
  return inspectRgbaCoreStats(data, width, height).isHollowBackground;
}

type Mat6 = [number, number, number, number, number, number];

function mulMat(m1: Mat6, m2: Mat6): Mat6 {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function estimateUnitSquareCoverage(ctm: Mat6, pageArea: number): number {
  if (pageArea <= 0) return 0;
  const xs = [ctm[4], ctm[0] + ctm[4], ctm[2] + ctm[4], ctm[0] + ctm[2] + ctm[4]];
  const ys = [ctm[5], ctm[1] + ctm[5], ctm[3] + ctm[5], ctm[1] + ctm[3] + ctm[5]];
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  return Math.min(1, Math.max(0, (w * h) / pageArea));
}

function computeBoundsCoverage(
  bounds: { width: number; height: number } | undefined,
  pageArea: number
): number {
  if (!bounds || pageArea <= 0) return 0;
  return Math.min(1, Math.max(0, (Math.abs(bounds.width) * Math.abs(bounds.height)) / pageArea));
}

/**
 * Fase 1 (rápida): identifica páginas com XObject full-page (coverage >= 0.75)
 * via getOperatorList(), SEM descartar nada por chave ou dimensão isolada.
 */
async function collectFullPageCandidatePages(
  pdfProxy: any,
  details: PdfPageInspectionDetail[]
): Promise<{ candidatePages: Set<number>; pageAreaByPage: Map<number, number> }> {
  const candidatePages = new Set<number>();
  const pageAreaByPage = new Map<number, number>();
  const keyPages = new Map<string, Set<number>>();

  let OPS: any;
  try {
    const resolved = await getResolvedPDFJS();
    OPS = resolved?.OPS;
  } catch {
    return { candidatePages, pageAreaByPage };
  }
  if (!OPS) return { candidatePages, pageAreaByPage };

  for (const d of details) {
    let page: any;
    let opList: any;
    try {
      page = await pdfProxy.getPage(d.page);
      opList = await page.getOperatorList();
    } catch {
      continue;
    }

    const view = Array.isArray(page?.view) && page.view.length === 4 ? page.view : [0, 0, 595, 842];
    const pageArea = Math.max(1, Math.abs(view[2] - view[0]) * Math.abs(view[3] - view[1]));
    pageAreaByPage.set(d.page, pageArea);

    const fnArray: number[] = opList?.fnArray || [];
    const argsArray: any[] = opList?.argsArray || [];
    let ctm: Mat6 = [1, 0, 0, 1, 0, 0];
    const stack: Mat6[] = [];

    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i];
      const args = argsArray[i];
      if (fn === OPS.save) {
        stack.push([...ctm] as Mat6);
      } else if (fn === OPS.restore) {
        const prev = stack.pop();
        if (prev) ctm = prev;
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = mulMat(ctm, [args[0], args[1], args[2], args[3], args[4], args[5]]);
      } else if (fn === OPS.paintImageXObject || fn === OPS.paintImageMaskXObject) {
        const rawKey = fn === OPS.paintImageXObject ? args?.[0] : args?.[0]?.data;
        if (typeof rawKey !== "string" || !rawKey) continue;
        const cov = estimateUnitSquareCoverage(ctm, pageArea);
        if (cov >= FULL_PAGE_COVERAGE_THRESHOLD) {
          let set = keyPages.get(rawKey);
          if (!set) {
            set = new Set();
            keyPages.set(rawKey, set);
          }
          set.add(d.page);
        }
      }
    }
  }

  for (const pages of keyPages.values()) {
    if (pages.size >= 2) {
      for (const p of pages) candidatePages.add(p);
    }
  }

  return { candidatePages, pageAreaByPage };
}

/**
 * Filtro físico estrito de papel timbrado full-page (coverage >= 0.75):
 * 1. Confirma igualdade EXATA de conteúdo (`sha256` RGBA) em >= 2 páginas
 *    BORN_DIGITAL (ou >= 3 páginas quaisquer), nunca por key/W×H isolado.
 * 2. Para candidatas remanescentes FULL_PAGE_SCAN / HYBRID_HEADER_SCAN_TRAP
 *    com coverage >= 0.75, aplica isHollowBorderBackgroundRgba endurecido.
 * 3. Nunca atua sobre EMBEDDED_VISUAL_ASSET nem imagens com coverage < 0.75.
 */
export async function detectRepeatedAndHollowBackgrounds(params: {
  pdfProxy: any | null;
  details: PdfPageInspectionDetail[];
}): Promise<BackgroundFilterOutput> {
  const { pdfProxy, details } = params;
  const out: BackgroundFilterOutput = {
    excludedSha256s: new Set(),
    discardedPerPage: new Map(),
    skippedBackgroundCount: 0,
    hollowBackgroundPages: new Set(),
  };
  if (!pdfProxy || details.length === 0) return out;

  const hasFullPageImage = details.some(
    (d) => d.image_count >= 1 && d.image_coverage >= FULL_PAGE_COVERAGE_THRESHOLD
  );
  if (!hasFullPageImage) return out;

  const classByPage = new Map<number, PdfPageClass>();
  for (const d of details) classByPage.set(d.page, d.page_class);

  const { candidatePages, pageAreaByPage } = await collectFullPageCandidatePages(pdfProxy, details);

  // Páginas a inspecionar via RGBA: candidatas a scan/híbrida >= 75%,
  // páginas com key full-page repetida e até 3 páginas BORN_DIGITAL com imagem >= 75%
  const pagesToInspect = new Set<number>();
  for (const p of candidatePages) pagesToInspect.add(p);
  for (const d of details) {
    if (
      d.image_count >= 1 &&
      d.image_coverage >= FULL_PAGE_COVERAGE_THRESHOLD &&
      (d.page_class === "HYBRID_HEADER_SCAN_TRAP" || d.page_class === "FULL_PAGE_SCAN")
    ) {
      pagesToInspect.add(d.page);
    }
  }
  const bornDigitalSamples = details
    .filter(
      (d) =>
        d.page_class === "BORN_DIGITAL" &&
        d.image_count >= 1 &&
        d.image_coverage >= FULL_PAGE_COVERAGE_THRESHOLD
    )
    .slice(0, MAX_BORN_DIGITAL_SAMPLE_PAGES);
  for (const bd of bornDigitalSamples) pagesToInspect.add(bd.page);

  if (pagesToInspect.size === 0) return out;

  interface FullPageRgbaRecord {
    page: number;
    sha256: string;
    coverage: number;
    isHollow: boolean;
  }

  const fullPageRecords: FullPageRgbaRecord[] = [];
  const pagesBySha = new Map<string, Set<number>>();
  const bornDigitalPagesBySha = new Map<string, Set<number>>();

  for (const pageNum of Array.from(pagesToInspect).sort((a, b) => a - b)) {
    const detail = details.find((d) => d.page === pageNum);
    if (!detail) continue;
    const pageArea = pageAreaByPage.get(pageNum) ?? 595 * 842;

    let imgs: Array<{ data: Uint8Array; width: number; height: number; bounds: any }> = [];
    try {
      imgs = await extractImages(pdfProxy, pageNum, { format: "rgba" });
    } catch {
      continue;
    }

    const pageClass = classByPage.get(pageNum);
    for (const img of imgs) {
      if (!img?.data || img.data.length === 0) continue;
      const cov = computeBoundsCoverage(img.bounds, pageArea);
      if (cov < FULL_PAGE_COVERAGE_THRESHOLD) continue;

      const sha256 = hashRgbaPixels(img.data);
      let pSet = pagesBySha.get(sha256);
      if (!pSet) {
        pSet = new Set();
        pagesBySha.set(sha256, pSet);
      }
      pSet.add(pageNum);

      if (pageClass === "BORN_DIGITAL") {
        let bdSet = bornDigitalPagesBySha.get(sha256);
        if (!bdSet) {
          bdSet = new Set();
          bornDigitalPagesBySha.set(sha256, bdSet);
        }
        bdSet.add(pageNum);
      }

      const eligibleHollow =
        pageClass === "HYBRID_HEADER_SCAN_TRAP" || pageClass === "FULL_PAGE_SCAN";
      const isHollow = eligibleHollow
        ? isHollowBorderBackgroundRgba(img.data, img.width, img.height)
        : false;

      fullPageRecords.push({ page: pageNum, sha256, coverage: cov, isHollow });
    }
  }

  for (const [sha, pSet] of pagesBySha.entries()) {
    const bdCount = bornDigitalPagesBySha.get(sha)?.size ?? 0;
    if (bdCount >= 2 || pSet.size >= 3) {
      out.excludedSha256s.add(sha);
    }
  }

  for (const rec of fullPageRecords) {
    const isRepeatedBg = out.excludedSha256s.has(rec.sha256);
    if (!isRepeatedBg && !rec.isHollow) continue;

    if (rec.isHollow) {
      out.hollowBackgroundPages.add(rec.page);
      out.excludedSha256s.add(rec.sha256);
    }

    let pageDisc = out.discardedPerPage.get(rec.page);
    if (!pageDisc) {
      pageDisc = { count: 0, coverage: 0, ids: new Set() };
      out.discardedPerPage.set(rec.page, pageDisc);
    }
    if (!pageDisc.ids.has(rec.sha256)) {
      pageDisc.ids.add(rec.sha256);
      pageDisc.count++;
      pageDisc.coverage = Math.min(1, pageDisc.coverage + rec.coverage);
      out.skippedBackgroundCount++;
    }
  }

  return out;
}
