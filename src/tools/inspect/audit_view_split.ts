// ============================================================================
// Split Automático de mapa_estrutural_<stem>.md (<= 18 KB) e Cap de Hotspots
// docgov-engine v2.0.7 — src/tools/inspect/audit_view_split.ts
// ============================================================================

import { dirname, join } from "node:path";
import { sanitizeControlChars } from "../../utils/text.ts";
import {
  annotateOutlineHeadingsWithMdLines,
  buildIndexedFullContent,
  buildPanoramicIndexText,
  compactHeadPartForBudget,
  estimateModeABytes,
  estimateModeBBytes,
  extractBloco2OriginalHeading,
  type FullContentIndexEntry,
} from "./audit_view_index.ts";

export { type FullContentIndexEntry };

export const VISUAL_AUDIT_MAX_BYTES = 18 * 1024; // 18432 B
export const HOTSPOTS_DOSSIER_MAX_BYTES = 18 * 1024; // 18432 B

export interface AuditViewSplitResult {
  auditMd: string;
  split: boolean;
  fullContentPath?: string;
  fullContentMd?: string;
  sectionIndex?: FullContentIndexEntry[];
}

function normalizeLf(raw: string): string {
  return sanitizeControlChars((raw || "").replace(/\r\n?/g, "\n"));
}

/**
 * Corta um artefato Markdown determinísticamente em fronteira de parágrafo/linha
 * garantindo `Buffer.byteLength(result, "utf8") <= maxBytes`.
 */
export function capMarkdownArtifactToBytes(
  rawMd: string,
  maxBytes: number = HOTSPOTS_DOSSIER_MAX_BYTES,
  truncationNote: string = "\n\n> *[Conteúdo adicional omitido para respeitar o teto de 18 KB; consulte o documento integral ou `conteudo_integral_<stem>.md`.]*\n"
): string {
  const normalized = normalizeLf(rawMd);
  if (Buffer.byteLength(normalized, "utf8") <= maxBytes) {
    return normalized;
  }

  const noteBytes = Buffer.byteLength(truncationNote, "utf8");
  const budget = Math.max(0, maxBytes - noteBytes);
  if (budget === 0) {
    return truncationNote.slice(0, maxBytes);
  }

  const lines = normalized.split("\n");
  const kept: string[] = [];
  let used = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineBytes = Buffer.byteLength(line, "utf8") + (kept.length > 0 ? 1 : 0);
    if (used + lineBytes > budget) break;
    kept.push(line);
    used += lineBytes;
  }

  let cut = kept.join("\n").trimEnd();
  if (cut.length === 0) {
    cut = Buffer.from(normalized, "utf8").subarray(0, budget).toString("utf8").replace(/\uFFFD$/, "");
  }

  const out = `${cut}${truncationNote}`;
  return Buffer.byteLength(out, "utf8") <= maxBytes
    ? out
    : Buffer.from(out, "utf8").subarray(0, maxBytes).toString("utf8").replace(/\uFFFD$/, "");
}

/**
 * Quando `mapa_estrutural_<stem>.md` exceder 18 KB, move o Bloco 2 verbatim para
 * `conteudo_integral_<stem>.md` (passagem única, offset_zero, sem slice(0, 60)),
 * anota `MD:L<n>` em Bloco 1.1 e particiona os 18 KB entre Bloco 1 (forense + marcos)
 * e Bloco 2 (índice panorâmico cobrindo 100% de PAG_001..PAG_NNN).
 */
export function splitAuditViewIfNeeded(params: {
  auditViewPath: string;
  stem: string;
  auditMd: string;
  maxBytes?: number;
}): AuditViewSplitResult {
  const maxBytes = params.maxBytes ?? VISUAL_AUDIT_MAX_BYTES;
  const normalized = normalizeLf(params.auditMd);
  if (Buffer.byteLength(normalized, "utf8") <= maxBytes) {
    return { auditMd: normalized, split: false };
  }

  const fullFileName = `conteudo_integral_${params.stem}.md`;
  const fullContentPath = join(dirname(params.auditViewPath), fullFileName);

  const bloco2Match = normalized.match(/\n(?:---\n+)?(## Bloco 2:[\s\S]*)$/);
  let headPart: string;
  let bodyPart: string;
  if (bloco2Match && bloco2Match.index !== undefined) {
    headPart = normalized.slice(0, bloco2Match.index).trimEnd();
    bodyPart = bloco2Match[1].trim();
  } else {
    const firstSectionIdx = normalized.indexOf("\n## ");
    if (firstSectionIdx > 0) {
      headPart = normalized.slice(0, firstSectionIdx).trimEnd();
      bodyPart = normalized.slice(firstSectionIdx + 1).trim();
    } else {
      headPart = `# Mapa Estrutural — ${params.stem}`;
      bodyPart = normalized.trim();
    }
  }

  const {
    content: fullContentMd,
    sectionIndex,
    coordToMdLine,
    pageToStartLine,
  } = buildIndexedFullContent(`Conteúdo Integral — ${params.stem}`, bodyPart);

  const annotatedHead = annotateOutlineHeadingsWithMdLines(
    headPart,
    coordToMdLine,
    pageToStartLine
  );

  const fullBytes = Buffer.byteLength(fullContentMd, "utf8");
  const fullLines = fullContentMd.trimEnd().split("\n").length;
  const fullKb = (fullBytes / 1024).toFixed(2);
  const bloco2Heading = extractBloco2OriginalHeading(bodyPart);

  // Preserva o cabeçalho original do Bloco 2 (Decisão #1) + ponteiro de offload
  const offloadFrame =
    `\n\n---\n\n${bloco2Heading}\n\n` +
    `> 📦 **Offload Integral:** corpo bruto movido para [${fullFileName}](${fullFileName}) (${fullLines} linhas, ${fullKb} KB) para manter \`mapa_estrutural\` <= 18 KB.\n` +
    `> Use \`read_file\` com \`StartLine\`/\`EndLine\` sobre \`${fullFileName}\` usando o índice panorâmico abaixo.\n\n` +
    `### Índice Panorâmico (${sectionIndex.length} seção(ões))\n`;

  const frameBytes = Buffer.byteLength(offloadFrame, "utf8") + 1; // +1 '\n' final
  const headBytes = Buffer.byteLength(annotatedHead, "utf8");
  const modeABytes = estimateModeABytes(sectionIndex);
  const modeBBytes = estimateModeBBytes(sectionIndex);
  const baseHeadCap = Math.floor(maxBytes * 0.58);
  const preferCompactGrid =
    sectionIndex.length > 80 && maxBytes - modeABytes - frameBytes < 10_000;
  const preferredIdxReserve = preferCompactGrid ? modeBBytes : modeABytes;
  const baseIdxCap = Math.max(200, maxBytes - baseHeadCap - frameBytes);

  let headBudget: number;
  if (headBytes <= baseHeadCap) {
    headBudget = headBytes;
  } else if (preferredIdxReserve <= baseIdxCap) {
    headBudget = Math.max(400, maxBytes - preferredIdxReserve - frameBytes);
  } else if (preferCompactGrid) {
    headBudget = Math.max(baseHeadCap, maxBytes - modeBBytes - frameBytes);
  } else {
    headBudget = baseHeadCap;
  }

  const finalHead = compactHeadPartForBudget(
    annotatedHead,
    headBudget,
    fullFileName,
    capMarkdownArtifactToBytes
  ).trimEnd();
  const actualHeadBytes = Buffer.byteLength(finalHead, "utf8");
  const remainingIdxBudget = Math.max(100, maxBytes - actualHeadBytes - frameBytes);
  const indexText = buildPanoramicIndexText(
    sectionIndex,
    remainingIdxBudget,
    preferCompactGrid
  );

  let compactAuditMd = `${finalHead}${offloadFrame}${indexText}\n`;
  if (Buffer.byteLength(compactAuditMd, "utf8") > maxBytes) {
    compactAuditMd = capMarkdownArtifactToBytes(
      compactAuditMd,
      maxBytes,
      `\n\n> *[Resumo truncado em 18 KB; íntegra em [${fullFileName}](${fullFileName}).]*\n`
    );
  }

  return {
    auditMd: compactAuditMd.trimEnd() + "\n",
    split: true,
    fullContentPath,
    fullContentMd,
    sectionIndex,
  };
}
