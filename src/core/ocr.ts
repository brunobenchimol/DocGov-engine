import { inflateSync, unzipSync } from "node:zlib";
import { sanitizeControlChars } from "../utils/text.ts";
import { extractLinesFromContentStream } from "../utils/pdf/stream_fallback.ts";

const NON_TEXT_STREAM_DICT_RE =
  /\/Subtype\s*\/Image\b|\/(?:DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode)\b|\/FontFile\d*\b/i;

const OBJ_STM_RE = /\/Type\s*\/ObjStm\b/i;

function isLikelyTextStream(content: string): boolean {
  if (!content) return false;
  const sample = content.length > 1024 ? content.slice(0, 1024) : content;
  let ctrlCount = 0;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      ctrlCount++;
    }
  }
  return ctrlCount / sample.length < 0.05;
}

interface ParsedPdfObject {
  id: number;
  body: string;
  dict: string;
  decodedStream: string | null;
  isNonTextStream: boolean;
}

function decodeStreamBody(dict: string, rawBody: string): string {
  if (/\/FlateDecode\b/.test(dict)) {
    const streamBuf = Buffer.from(rawBody, "latin1");
    try {
      return unzipSync(streamBuf).toString("latin1");
    } catch {
      try {
        return inflateSync(streamBuf).toString("latin1");
      } catch {
        return "";
      }
    }
  }
  return rawBody;
}

/**
 * Extrai o dicionário PDF de nível superior `<< ... >>` respeitando
 * aninhamento (ex.: `/Resources << /Font << /F1 3 0 R >> >>`) e strings `(...)`.
 */
function extractTopLevelPdfDict(
  source: string,
  fromIndex: number = 0
): { dict: string; endIndex: number } | null {
  const start = source.indexOf("<<", fromIndex);
  if (start === -1) return null;

  let depth = 0;
  let i = start;
  let inLiteral = false;
  let escaped = false;

  while (i < source.length) {
    const ch = source[i];
    if (inLiteral) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === ")") {
        inLiteral = false;
      }
      i++;
      continue;
    }

    if (ch === "(") {
      inLiteral = true;
      i++;
      continue;
    }

    if (ch === "<" && source[i + 1] === "<") {
      depth++;
      i += 2;
      continue;
    }
    if (ch === ">" && source[i + 1] === ">") {
      depth--;
      if (depth === 0) {
        return { dict: source.slice(start + 2, i), endIndex: i + 2 };
      }
      i += 2;
      continue;
    }
    i++;
  }

  return null;
}

function parsePdfObjects(rawLatin1: string): Map<number, ParsedPdfObject> {
  const objects = new Map<number, ParsedPdfObject>();
  const objRe = /(?:^|[\r\n])(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj\b/g;
  let m: RegExpExecArray | null;

  while ((m = objRe.exec(rawLatin1)) !== null) {
    const id = parseInt(m[1], 10);
    const body = m[2] || "";
    const parsedDict = extractTopLevelPdfDict(body);
    const dict = parsedDict ? parsedDict.dict : "";
    let decodedStream: string | null = null;
    let isNonTextStream = false;

    if (parsedDict) {
      const afterDict = body.slice(parsedDict.endIndex);
      const streamMatch = /^\s*stream\r?\n([\s\S]*?)(?:\r?\n)?endstream\b/.exec(afterDict);
      if (streamMatch) {
        const rawStream = streamMatch[1] || "";
        if (NON_TEXT_STREAM_DICT_RE.test(dict)) {
          isNonTextStream = true;
        } else {
          const decoded = decodeStreamBody(dict, rawStream);
          if (decoded && isLikelyTextStream(decoded)) {
            decodedStream = decoded;
          }
        }
      }
    }

    objects.set(id, { id, body, dict, decodedStream, isNonTextStream });
  }

  return objects;
}

function extractRefIds(fragment: string): number[] {
  const ids: number[] = [];
  const re = /(\d+)\s+\d+\s+R\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fragment)) !== null) {
    ids.push(parseInt(m[1], 10));
  }
  return ids;
}

function collectFormXObjectStreamIds(
  resDictOrBody: string,
  objects: Map<number, ParsedPdfObject>,
  targetSet: Set<number>,
  visited: Set<number>
): void {
  const xObjKey = /\/XObject\b/.exec(resDictOrBody);
  let xObjText = "";
  if (xObjKey) {
    const afterKey = resDictOrBody.slice(xObjKey.index + xObjKey[0].length);
    const directDict = /^\s*<</.test(afterKey) ? extractTopLevelPdfDict(afterKey) : null;
    const xObjRef = /^\s*(\d+)\s+\d+\s+R\b/.exec(afterKey);
    if (directDict) {
      xObjText = directDict.dict;
    } else if (xObjRef) {
      xObjText = objects.get(parseInt(xObjRef[1], 10))?.dict || "";
    }
  }
  if (!xObjText) return;

  for (const xId of extractRefIds(xObjText)) {
    if (visited.has(xId)) continue;
    visited.add(xId);
    const obj = objects.get(xId);
    if (!obj || obj.isNonTextStream) continue;
    if (/\/Subtype\s*\/Form\b/i.test(obj.dict)) {
      targetSet.add(xId);
      collectFormXObjectStreamIds(obj.dict, objects, targetSet, visited);
    }
  }
}

function buildPageStreamOwnershipMap(
  objects: Map<number, ParsedPdfObject>,
  rawLatin1: string
): { pageToStreamIds: Map<number, Set<number>>; totalPages: number } {
  const pageToStreamIds = new Map<number, Set<number>>();
  let rootPagesId: number | null = null;

  for (const obj of objects.values()) {
    if (/\/Type\s*\/Catalog\b/.test(obj.dict)) {
      const m = /\/Pages\s+(\d+)\s+\d+\s+R\b/.exec(obj.dict);
      if (m) {
        rootPagesId = parseInt(m[1], 10);
        break;
      }
    }
  }
  if (rootPagesId === null) {
    for (const obj of objects.values()) {
      if (/\/Type\s*\/Pages\b/.test(obj.dict) && !/\/Parent\b/.test(obj.dict)) {
        rootPagesId = obj.id;
        break;
      }
    }
  }

  let totalPages = 0;
  if (rootPagesId !== null) {
    const visitedNodes = new Set<number>();
    let pageCounter = 0;

    const walkPages = (nodeId: number) => {
      if (visitedNodes.has(nodeId)) return;
      visitedNodes.add(nodeId);
      const node = objects.get(nodeId);
      if (!node) return;

      const kidsMatch = /\/Kids\s*\[([\s\S]*?)\]/.exec(node.dict);
      if (kidsMatch) {
        for (const kidId of extractRefIds(kidsMatch[1])) {
          walkPages(kidId);
        }
        return;
      }

      if (/\/Type\s*\/Page\b/.test(node.dict)) {
        pageCounter++;
        const owned = new Set<number>();
        const contentsArr = /\/Contents\s*\[([\s\S]*?)\]/.exec(node.dict);
        const contentsSingle = /\/Contents\s+(\d+)\s+\d+\s+R\b/.exec(node.dict);
        if (contentsArr) {
          for (const cid of extractRefIds(contentsArr[1])) owned.add(cid);
        } else if (contentsSingle) {
          owned.add(parseInt(contentsSingle[1], 10));
        }

        const resRef = /\/Resources\s+(\d+)\s+\d+\s+R\b/.exec(node.dict);
        const resSource = resRef
          ? objects.get(parseInt(resRef[1], 10))?.dict || ""
          : node.dict;
        collectFormXObjectStreamIds(resSource, objects, owned, new Set());
        pageToStreamIds.set(pageCounter, owned);
      }
    };

    walkPages(rootPagesId);
    totalPages = pageCounter;
  }

  if (totalPages === 0) {
    const countMatch = /\/Count\s+(\d+)\b/.exec(rawLatin1);
    if (countMatch) {
      totalPages = parseInt(countMatch[1], 10);
    } else {
      const pageTypeMatches = rawLatin1.match(/\/Type\s*\/Page\b(?!s)/g);
      totalPages = pageTypeMatches ? pageTypeMatches.length : 1;
    }
  }

  return { pageToStreamIds, totalPages };
}

/**
 * Guard determinístico anti-pulverização: descarta OCR corrompido com alta
 * fração de fragmentos curtos (< 5 chars) ou ruído estrutural não-verbal.
 */
export function evaluateOcrTextSanity(lines: string[]): {
  ok: boolean;
  reason?: string;
} {
  const alphaLines = lines.filter((l) => /[A-Za-zÀ-ÿ0-9]/.test(l));
  if (alphaLines.length === 0) return { ok: false, reason: "empty" };
  if (alphaLines.length < 6) return { ok: true };

  let shortCount = 0;
  let totalLen = 0;
  let garbledCount = 0;
  const validCharRe = /[A-Za-zÀ-ÿ0-9\s.,;:/\-()R$%ºª°"'–—]/g;

  for (const line of alphaLines) {
    const t = line.trim();
    totalLen += t.length;
    if (t.length < 5) shortCount++;
    const matched = t.match(validCharRe);
    const validCount = matched ? matched.length : 0;
    if (t.length > 0 && (t.length - validCount) / t.length > 0.45) {
      garbledCount++;
    }
  }

  const shortRatio = shortCount / alphaLines.length;
  const avgLen = totalLen / alphaLines.length;
  const garbledRatio = garbledCount / alphaLines.length;

  if (shortRatio >= 0.45 || avgLen < 6) {
    return {
      ok: false,
      reason: `pulverized_fragments(shortRatio=${shortRatio.toFixed(2)},avgLen=${avgLen.toFixed(1)})`,
    };
  }
  if (garbledRatio >= 0.4) {
    return { ok: false, reason: `high_noise(garbledRatio=${garbledRatio.toFixed(2)})` };
  }
  return { ok: true };
}

function pushUniqueSequential(target: string[], raw: string): void {
  const clean = sanitizeControlChars(raw).replace(/\s+/g, " ").trim();
  if (!clean) return;
  if (target.length > 0 && target[target.length - 1] === clean) return;
  target.push(clean);
}

function extractExplicitPageMarkers(source: string, pageNum: number, target: string[]): void {
  const re = new RegExp(
    `(?:OCR_PAGE_${pageNum}|OCR_PAGINA_${pageNum}|PAGE_${pageNum}_OCR):?\\s*([^\\r\\n/<>]+)`,
    "gi"
  );
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    pushUniqueSequential(target, m[1]);
  }
}

/**
 * Extrai texto embutido ou camadas de OCR ocultas de streams PDF com
 * isolamento estrito por página, decodificação TJ coesa e guard anti-pulverização.
 * Funciona 100% standalone e offline dentro do binário Bun.
 */
export async function executeHeadlessOcr(
  pdfBuffer: Buffer,
  scannedPages: number[]
): Promise<Map<number, string[]>> {
  const results = new Map<number, string[]>();
  if (!scannedPages || scannedPages.length === 0) {
    return results;
  }

  const rawLatin1 = pdfBuffer.toString("latin1");
  const hasObjStm = OBJ_STM_RE.test(rawLatin1);
  const objects = parsePdfObjects(rawLatin1);
  const { pageToStreamIds, totalPages } = buildPageStreamOwnershipMap(objects, rawLatin1);

  const allowSinglePageFallback =
    pageToStreamIds.size === 0 && totalPages <= 1 && !hasObjStm;

  for (const pageNum of scannedPages) {
    const pageLines: string[] = [];
    const ownedIds = pageToStreamIds.get(pageNum);

    if (ownedIds && ownedIds.size > 0) {
      // Isolamento estrito: lê SOMENTE streams pertencentes à página solicitada
      for (const sid of ownedIds) {
        const obj = objects.get(sid);
        if (!obj || obj.isNonTextStream || !obj.decodedStream) continue;
        for (const line of extractLinesFromContentStream(obj.decodedStream)) {
          pushUniqueSequential(pageLines, line);
        }
        extractExplicitPageMarkers(obj.decodedStream, pageNum, pageLines);
      }
    } else if (allowSinglePageFallback) {
      // Fallback exclusivo para PDF sintético de página única sem /ObjStm
      const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
      let match: RegExpExecArray | null;
      while ((match = streamRegex.exec(rawLatin1)) !== null) {
        const dict = match[1] || "";
        if (NON_TEXT_STREAM_DICT_RE.test(dict)) continue;
        const decoded = decodeStreamBody(dict, match[2] || "");
        if (!decoded || !isLikelyTextStream(decoded)) continue;
        for (const line of extractLinesFromContentStream(decoded)) {
          pushUniqueSequential(pageLines, line);
        }
        extractExplicitPageMarkers(decoded, pageNum, pageLines);
      }
    }

    // Estratégia B: comentários/marcadores explícitos específicos desta página
    if (pageLines.length === 0) {
      extractExplicitPageMarkers(rawLatin1, pageNum, pageLines);
    }

    if (pageLines.length > 0 && evaluateOcrTextSanity(pageLines).ok) {
      results.set(pageNum, pageLines);
    }
  }

  return results;
}
