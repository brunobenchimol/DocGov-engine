// ============================================================================
// Split Automático de visao_auditoria_<stem>.md (<= 18 KB) e Cap de Hotspots
// docgov-engine v2.0 — src/tools/inspect/audit_view_split.ts
// ============================================================================

import { dirname, join } from "node:path";
import { sanitizeControlChars } from "../../utils/text.ts";

export const VISUAL_AUDIT_MAX_BYTES = 18 * 1024; // 18432 B
export const HOTSPOTS_DOSSIER_MAX_BYTES = 18 * 1024; // 18432 B

export interface FullContentIndexEntry {
  label: string;
  startLine: number;
  endLine: number;
}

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

function buildIndexedFullContent(
  title: string,
  bodyRaw: string
): { content: string; sectionIndex: FullContentIndexEntry[] } {
  const bodyLines = normalizeLf(bodyRaw).trimEnd().split("\n");
  const rawHeadings: Array<{ label: string; startIdx: number }> = [];

  for (let i = 0; i < bodyLines.length; i++) {
    const m = bodyLines[i].match(/^(#{2,3})\s+(.+?)\s*$/);
    if (m) {
      rawHeadings.push({ label: m[2].replace(/\s+/g, " ").trim(), startIdx: i });
    }
  }

  const sectionRanges: Array<{ label: string; bodyStart: number; bodyEnd: number }> = [];
  if (rawHeadings.length === 0) {
    sectionRanges.push({
      label: "Corpo Integral",
      bodyStart: 0,
      bodyEnd: Math.max(0, bodyLines.length - 1),
    });
  } else {
    for (let i = 0; i < rawHeadings.length; i++) {
      const start = rawHeadings[i].startIdx;
      const end =
        i + 1 < rawHeadings.length
          ? Math.max(start, rawHeadings[i + 1].startIdx - 1)
          : Math.max(start, bodyLines.length - 1);
      sectionRanges.push({ label: rawHeadings[i].label, bodyStart: start, bodyEnd: end });
    }
  }

  // Índice limitado a 60 entradas para manter o topo compacto; passado em 1 única varredura
  const shownRanges = sectionRanges.slice(0, 60);
  const omittedCount = sectionRanges.length - shownRanges.length;

  const titleLines = [`# ${title}`, ""];
  const indexHeaderCount = 1 + shownRanges.length + (omittedCount > 0 ? 1 : 0) + 1;
  const lineOffset = titleLines.length + indexHeaderCount;

  const sectionIndex: FullContentIndexEntry[] = shownRanges.map((r) => ({
    label: r.label,
    startLine: lineOffset + r.bodyStart + 1,
    endLine: lineOffset + r.bodyEnd + 1,
  }));

  const indexLines = [
    "## 📑 Índice de Linhas (Conteúdo Integral)",
    ...sectionIndex.map((e) => `- **${e.label}:** L${e.startLine}–L${e.endLine}`),
    ...(omittedCount > 0 ? [`- *(+${omittedCount} subseções adicionais no corpo)*`] : []),
    "",
  ];

  const content =
    [...titleLines, ...indexLines, ...bodyLines].join("\n").trimEnd() + "\n";
  return { content, sectionIndex };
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

  // Encontra corte em fronteira limpa <= budget (UTF-8 seguro)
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
 * Quando `visao_auditoria_<stem>.md` exceder 18 KB, move o Bloco 2 verbatim para
 * `conteudo_integral_<stem>.md` (com índice de linhas single-pass, offset=0)
 * e retorna a visão compacta <= 18 KB com link/índice para o arquivo integral.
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

  // Localiza início do Bloco 2 verbatim; se ausente, move corpo após o primeiro separador `---` ou título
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
      headPart = `# Visão Linear de Auditoria — ${params.stem}`;
      bodyPart = normalized.trim();
    }
  }

  const { content: fullContentMd, sectionIndex } = buildIndexedFullContent(
    `Conteúdo Integral — ${params.stem}`,
    bodyPart
  );
  const fullBytes = Buffer.byteLength(fullContentMd, "utf8");
  const fullLines = fullContentMd.trimEnd().split("\n").length;
  const fullKb = (fullBytes / 1024).toFixed(2);

  const previewIndex = sectionIndex.slice(0, 20);
  const moreIdx = sectionIndex.length - previewIndex.length;

  let offloadBlock = `\n\n---\n\n## Bloco 2: Offload Integral\n\n`;
  offloadBlock += `> 📦 **Corpo bruto movido para:** [${fullFileName}](${fullFileName}) (${fullLines} linhas, ${fullKb} KB) para manter \`visao_auditoria\` <= 18 KB.\n`;
  offloadBlock += `> Use \`read_file\` com \`StartLine\`/\`EndLine\` sobre \`${fullFileName}\` usando o índice abaixo.\n\n`;
  offloadBlock += `### Índice Rápido de Seções\n`;
  for (const e of previewIndex) {
    offloadBlock += `- **${e.label}:** L${e.startLine}–L${e.endLine}\n`;
  }
  if (moreIdx > 0) {
    offloadBlock += `- *(+${moreIdx} seções adicionais listadas em \`${fullFileName}\`)*\n`;
  }

  let compactAuditMd = `${headPart}${offloadBlock}`;
  if (Buffer.byteLength(compactAuditMd, "utf8") > maxBytes) {
    const reserve = Buffer.byteLength(offloadBlock, "utf8");
    if (reserve < maxBytes - 200) {
      const cappedHead = capMarkdownArtifactToBytes(
        headPart,
        maxBytes - reserve,
        `\n\n> *[Bloco 1 compactado; íntegra em [${fullFileName}](${fullFileName}).]*`
      );
      compactAuditMd = `${cappedHead}${offloadBlock}`;
    } else {
      compactAuditMd = capMarkdownArtifactToBytes(
        compactAuditMd,
        maxBytes,
        `\n\n> *[Resumo truncado em 18 KB; íntegra em [${fullFileName}](${fullFileName}).]*\n`
      );
    }
  }

  return {
    auditMd: compactAuditMd.trimEnd() + "\n",
    split: true,
    fullContentPath,
    fullContentMd,
    sectionIndex,
  };
}
