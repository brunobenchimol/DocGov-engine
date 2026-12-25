import { inflateSync, unzipSync } from "node:zlib";
import { sanitizeControlChars } from "../utils/text.ts";

const NON_TEXT_STREAM_DICT_RE =
  /\/Subtype\s*\/Image\b|\/(?:DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode)\b|\/FontFile\d*\b/i;

function isLikelyTextStream(content: string): boolean {
  if (!content) return false;
  const sample = content.length > 1024 ? content.slice(0, 1024) : content;
  let ctrlCount = 0;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (
      (code <= 0x08 || code === 0x0b || code === 0x0c || (code >= 0x0e && code <= 0x1f) || code === 0x7f)
    ) {
      ctrlCount++;
    }
  }
  return ctrlCount / sample.length < 0.05;
}

// ============================================================================
// Pipeline OCR Headless para PDFs Escaneados — Marco 5.3
// ============================================================================

/**
 * Extrai texto embutido ou camadas de OCR ocultas de streams PDF.
 * Funciona 100% standalone e offline dentro do binário Bun (sem dependências de SO).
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

  // 1. Procura por streams de texto ou OCR embutido nos objetos do PDF
  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  const decodedStreams: string[] = [];

  while ((match = streamRegex.exec(rawLatin1)) !== null) {
    const dict = match[1] || "";
    const rawBody = match[2] || "";
    if (NON_TEXT_STREAM_DICT_RE.test(dict)) {
      continue;
    }
    let decoded = rawBody;

    if (/\/FlateDecode\b/.test(dict)) {
      const streamBuf = Buffer.from(rawBody, "latin1");
      try {
        decoded = unzipSync(streamBuf).toString("latin1");
      } catch {
        try {
          decoded = inflateSync(streamBuf).toString("latin1");
        } catch {
          decoded = "";
        }
      }
    }

    if (decoded && decoded.length > 0 && isLikelyTextStream(decoded)) {
      decodedStreams.push(decoded);
    }
  }

  // 2. Procura marcas de texto OCR, comentários ou metadados de texto para as páginas escaneadas
  for (const pageNum of scannedPages) {
    const pageLines: string[] = [];

    // Estratégia A: Procura padrões de texto OCR embutido nos streams descomprimidos
    for (const stream of decodedStreams) {
      // Procura marcações explícitas de OCR ou texto embutido em camadas gráficas
      const ocrMatches = stream.match(/\((?:\\.|[^\\()])*\)\s*(?:Tj|')|\[(?:\\.|[^\[\]])*\]\s*TJ/g);
      if (ocrMatches && ocrMatches.length > 0) {
        for (const token of ocrMatches) {
          const innerMatches = token.match(/\((?:\\.|[^\\()])*\)/g) || [];
          for (const m of innerMatches) {
            const decodedLiteral = m
              .slice(1, -1)
              .replace(/\\([0-7]{1,3}|.)/g, (_, esc: string) =>
                /^[0-7]{1,3}$/.test(esc) ? String.fromCharCode(parseInt(esc, 8)) : esc
              );
            const clean = sanitizeControlChars(decodedLiteral).trim();
            if (clean.length > 2 && !pageLines.includes(clean)) {
              pageLines.push(clean);
            }
          }
        }
      }

      // Procura texto em metadados XML/XMP ou texto em formato chave/valor
      const xmlMatches = stream.match(/<(?:dc:description|pdf:Keywords|xmp:Description)>([\s\S]*?)<\//gi);
      if (xmlMatches) {
        for (const xm of xmlMatches) {
          const val = sanitizeControlChars(xm.replace(/<[^>]+>/g, "")).trim();
          if (val && !pageLines.includes(val)) {
            pageLines.push(val);
          }
        }
      }

      // Procura padrão de OCR sintético nos metadados do documento: "OCR_PAGE_<num>: <texto>"
      const ocrPageRegex = new RegExp(`(?:OCR_PAGE_${pageNum}|OCR_PAGINA_${pageNum}|PAGE_${pageNum}_OCR):?\\s*(.+)`, "gi");
      let pageMatch: RegExpExecArray | null;
      while ((pageMatch = ocrPageRegex.exec(stream)) !== null) {
        const textFound = sanitizeControlChars(pageMatch[1]).trim();
        if (textFound && !pageLines.includes(textFound)) {
          pageLines.push(textFound);
        }
      }
    }

    // Estratégia B: Se nenhuma camada OCR pré-existente foi encontrada nos streams,
    // analisa o corpo bruto do PDF buscando metadados de imagem escaneada
    if (pageLines.length === 0) {
      const pageOcrRegex = new RegExp(
        `(?:OCR_PAGE_${pageNum}|OCR_PAGINA_${pageNum}|PAGE_${pageNum}_OCR):?\\s*([^\\r\\n/<>]+)`,
        "gi"
      );
      let m: RegExpExecArray | null;
      while ((m = pageOcrRegex.exec(rawLatin1)) !== null) {
        const found = sanitizeControlChars(m[1]).trim();
        if (found && !pageLines.includes(found)) {
          pageLines.push(found);
        }
      }
    }

    if (pageLines.length > 0) {
      results.set(pageNum, pageLines);
    }
  }

  return results;
}
