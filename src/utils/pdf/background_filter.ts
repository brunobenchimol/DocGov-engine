import { createHash } from "node:crypto";
import { extractImages, getResolvedPDFJS } from "unpdf";
import type { PdfPageClass, PdfPageInspectionDetail } from "../../types/index.ts";

export interface RgbaCoreStats {
  samples: number;
  nearWhiteOrTransparentRatio: number;
  darkPixelRatio: number;
  luminanceStdDev: number;
  isHollowBackground: boolean;
}

export interface BackgroundFilterOutput {
  excludedKeys: Set<string>;
  excludedSignatures: Set<string>;
  excludedSha256s: Set<string>;
  discardedPerPage: Map<number, { count: number; coverage: number; keys: Set<string> }>;
  skippedBackgroundCount: number;
  hollowBackgroundPages: Set<number>;
}

const FULL_PAGE_COVERAGE_THRESHOLD = 0.55;
const MAX_BORN_DIGITAL_SAMPLE_PAGES = 3;

function hashRgba(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function makeImageSig(width: number, height: number, data: Uint8Array): string {
  return `${width}x${height}:${hashRgba(data)}`;
}

/**
 * Avalia fisicamente o miolo central (15%–85% em X e Y) de uma imagem RGBA.
 * Retorna verdadeiro apenas para fundos/molduras praticamente brancos/uniformes
 * sem tinta escura relevante no centro (zero heurística semântica).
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

  const stepX = Math.max(1, Math.floor(coreW / 64));
  const stepY = Math.max(1, Math.floor(coreH / 64));

  let samples = 0;
  let nearWhiteOrTransparent = 0;
  let darkPixels = 0;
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
        if (lum >= 245) nearWhiteOrTransparent++;
        if (lum < 180) darkPixels++;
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

  const isHollowBackground =
    nearWhiteOrTransparentRatio >= 0.985 &&
    darkPixelRatio <= 0.003 &&
    luminanceStdDev <= 25;

  return {
    samples,
    nearWhiteOrTransparentRatio,
    darkPixelRatio,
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

interface KeyStat {
  pages: Set<number>;
  bornDigitalPages: Set<number>;
  maxCoverage: number;
}

/**
 * Fase 1: conta chaves XObject em TODAS as páginas (inclusive BORN_DIGITAL)
 * usando page.getOperatorList() sem decodificar pixels RGBA.
 */
async function collectDocumentImageKeyStats(
  pdfProxy: any,
  initialClasses: Map<number, PdfPageClass>
): Promise<{
  keyStats: Map<string, KeyStat>;
  pageCoverageByKey: Map<number, Map<string, number>>;
  pageAreaByPage: Map<number, number>;
}> {
  const keyStats = new Map<string, KeyStat>();
  const pageCoverageByKey = new Map<number, Map<string, number>>();
  const pageAreaByPage = new Map<number, number>();

  let OPS: any;
  try {
    const resolved = await getResolvedPDFJS();
    OPS = resolved?.OPS;
  } catch {
    return { keyStats, pageCoverageByKey, pageAreaByPage };
  }
  if (!OPS) return { keyStats, pageCoverageByKey, pageAreaByPage };

  const numPages = pdfProxy.numPages || 0;
  for (let p = 1; p <= numPages; p++) {
    let page: any;
    let opList: any;
    try {
      page = await pdfProxy.getPage(p);
      opList = await page.getOperatorList();
    } catch {
      continue;
    }

    const view = Array.isArray(page?.view) && page.view.length === 4 ? page.view : [0, 0, 595, 842];
    const pageArea = Math.max(1, Math.abs(view[2] - view[0]) * Math.abs(view[3] - view[1]));
    pageAreaByPage.set(p, pageArea);

    const fnArray: number[] = opList?.fnArray || [];
    const argsArray: any[] = opList?.argsArray || [];
    let ctm: Mat6 = [1, 0, 0, 1, 0, 0];
    const stack: Mat6[] = [];
    const pageCov = new Map<string, number>();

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
        pageCov.set(rawKey, Math.max(pageCov.get(rawKey) || 0, cov));

        let st = keyStats.get(rawKey);
        if (!st) {
          st = { pages: new Set(), bornDigitalPages: new Set(), maxCoverage: 0 };
          keyStats.set(rawKey, st);
        }
        st.pages.add(p);
        if (initialClasses.get(p) === "BORN_DIGITAL") {
          st.bornDigitalPages.add(p);
        }
        if (cov > st.maxCoverage) st.maxCoverage = cov;
      }
    }

    if (pageCov.size > 0) {
      pageCoverageByKey.set(p, pageCov);
    }
  }

  return { keyStats, pageCoverageByKey, pageAreaByPage };
}

/**
 * Executa o filtro físico completo (chaves XObject globais + assinatura RGBA
 * em amostra BORN_DIGITAL + miolo oco 15%–85%) ANTES de PNG/OCR.
 */
export async function detectRepeatedAndHollowBackgrounds(params: {
  pdfProxy: any | null;
  details: PdfPageInspectionDetail[];
}): Promise<BackgroundFilterOutput> {
  const { pdfProxy, details } = params;
  const out: BackgroundFilterOutput = {
    excludedKeys: new Set(),
    excludedSignatures: new Set(),
    excludedSha256s: new Set(),
    discardedPerPage: new Map(),
    skippedBackgroundCount: 0,
    hollowBackgroundPages: new Set(),
  };
  if (!pdfProxy || details.length === 0) return out;

  const hasAnyImage = details.some((d) => d.image_count >= 1);
  if (!hasAnyImage) return out;

  const initialClasses = new Map<number, PdfPageClass>();
  for (const d of details) initialClasses.set(d.page, d.page_class);

  // Fase 1: contagem global de XObjects em TODAS as páginas
  const { keyStats, pageCoverageByKey, pageAreaByPage } =
    await collectDocumentImageKeyStats(pdfProxy, initialClasses);

  for (const [key, st] of keyStats.entries()) {
    const repeatedInBornDigital =
      st.bornDigitalPages.size >= 2 && st.maxCoverage >= FULL_PAGE_COVERAGE_THRESHOLD;
    const repeatedAcrossManyPages = st.pages.size >= 3;
    if (repeatedInBornDigital || repeatedAcrossManyPages) {
      out.excludedKeys.add(key);
    }
  }

  for (const [pageNum, covMap] of pageCoverageByKey.entries()) {
    for (const [key, cov] of covMap.entries()) {
      if (!out.excludedKeys.has(key)) continue;
      let rec = out.discardedPerPage.get(pageNum);
      if (!rec) {
        rec = { count: 0, coverage: 0, keys: new Set() };
        out.discardedPerPage.set(pageNum, rec);
      }
      if (!rec.keys.has(key)) {
        rec.keys.add(key);
        rec.count++;
        rec.coverage = Math.min(1, rec.coverage + cov);
        out.skippedBackgroundCount++;
      }
    }
  }

  // Determinar candidatas remanescentes a scan/híbrida
  const remainingCandidates = details.filter((d) => {
    if (d.page_class !== "HYBRID_HEADER_SCAN_TRAP" && d.page_class !== "FULL_PAGE_SCAN") {
      return false;
    }
    const disc = out.discardedPerPage.get(d.page);
    const remCount = Math.max(0, d.image_count - (disc?.count ?? 0));
    const remCov = remCount === 0 ? 0 : Math.max(0, d.image_coverage - (disc?.coverage ?? 0));
    return remCount >= 1 && remCov >= FULL_PAGE_COVERAGE_THRESHOLD;
  });

  if (remainingCandidates.length === 0) return out;

  // Fase 2a: assinatura (width, height, sha256) em amostra de 2–3 páginas BORN_DIGITAL
  // (cobre PDFs do Word onde PDF.js gera keys img_p{N}_* distintas por página)
  const bornDigitalWithImages = details
    .filter((d) => d.page_class === "BORN_DIGITAL" && d.image_count >= 1)
    .slice(0, MAX_BORN_DIGITAL_SAMPLE_PAGES);

  for (const bd of bornDigitalWithImages) {
    const pageArea = pageAreaByPage.get(bd.page) ?? 595 * 842;
    let imgs: Array<{ data: Uint8Array; width: number; height: number; key: string | null; bounds: any }> = [];
    try {
      imgs = await extractImages(pdfProxy, bd.page, { format: "rgba" });
    } catch {
      continue;
    }
    for (const img of imgs) {
      if (!img?.data || img.data.length === 0) continue;
      const cov = computeBoundsCoverage(img.bounds, pageArea);
      if (cov >= 0.50) {
        out.excludedSignatures.add(makeImageSig(img.width, img.height, img.data));
      }
    }
  }

  // Fase 2b: inspeção física RGBA do miolo (15%–85%) apenas nas candidatas remanescentes
  for (const cand of remainingCandidates) {
    const pageArea = pageAreaByPage.get(cand.page) ?? 595 * 842;
    let imgs: Array<{ data: Uint8Array; width: number; height: number; key: string | null; bounds: any }> = [];
    try {
      imgs = await extractImages(pdfProxy, cand.page, { format: "rgba" });
    } catch {
      continue;
    }

    let rec = out.discardedPerPage.get(cand.page);
    for (const img of imgs) {
      if (!img?.data || img.data.length === 0) continue;
      if (img.key && out.excludedKeys.has(img.key)) continue;

      const cov = computeBoundsCoverage(img.bounds, pageArea);
      if (cov < FULL_PAGE_COVERAGE_THRESHOLD && cand.image_coverage < FULL_PAGE_COVERAGE_THRESHOLD) {
        continue;
      }

      const sig = makeImageSig(img.width, img.height, img.data);
      const matchesBornDigitalBg = out.excludedSignatures.has(sig);
      const isHollow =
        !matchesBornDigitalBg &&
        isHollowBorderBackgroundRgba(img.data, img.width, img.height);

      if (matchesBornDigitalBg || isHollow) {
        if (!rec) {
          rec = { count: 0, coverage: 0, keys: new Set() };
          out.discardedPerPage.set(cand.page, rec);
        }
        const trackKey = img.key ?? sig;
        if (!rec.keys.has(trackKey)) {
          rec.keys.add(trackKey);
          rec.count++;
          rec.coverage = Math.min(1, rec.coverage + (cov > 0 ? cov : cand.image_coverage));
          out.skippedBackgroundCount++;
          if (isHollow) out.hollowBackgroundPages.add(cand.page);
          out.excludedSha256s.add(sig.split(":")[1]);
        }
        if (img.key) out.excludedKeys.add(img.key);
        out.excludedSignatures.add(sig);
      }
    }
  }

  return out;
}
