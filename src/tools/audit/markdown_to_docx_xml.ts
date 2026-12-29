// ============================================================================
// Renderizador OpenXML Nativo MD -> DOCX (AUDIT_REPORT / COMPETITIVE_INTEL)
// docgov-engine v2.0.10 — src/tools/audit/markdown_to_docx_xml.ts
// Reutiliza markdown_table_converter.ts (<w:tbl>) e rich_text_highlight.ts.
// ============================================================================

import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import JSZip from "jszip";
import { sanitizeXmlString } from "../../utils/xml/dom_and_tags.ts";
import {
  buildOpenXmlTableFromMarkdown,
  segmentLinesWithMarkdownTables,
} from "../openxml/markdown_table_converter.ts";
import { normalizeWordHighlightColor } from "../openxml/rich_text_highlight.ts";
import { escapeXml } from "./finding_formatters_and_cards.ts";

export type AuditMarkdownDocumentType = "AUDIT_REPORT" | "COMPETITIVE_INTEL";
export type AuditMarkdownPerspective = "ATAQUE" | "DEFESA";

export interface AuditMarkdownCoverSpec {
  documentType: AuditMarkdownDocumentType;
  processoId?: string;
  perspective?: AuditMarkdownPerspective;
  title?: string;
}

interface BadgeStyle {
  label: string;
  color: string;
  fill: string;
}

const BADGE_STYLE_MAP: Record<string, BadgeStyle> = {
  BLOQUEANTE: { label: "BLOQUEANTE", color: "991B1B", fill: "FEE2E2" },
  ALERTA: { label: "ALERTA", color: "92400E", fill: "FEF3C7" },
  "RECOMENDAÇÃO": { label: "RECOMENDAÇÃO", color: "1E40AF", fill: "DBEAFE" },
  RECOMENDACAO: { label: "RECOMENDAÇÃO", color: "1E40AF", fill: "DBEAFE" },
  CONFORME: { label: "CONFORME", color: "166534", fill: "DCFCE7" },
};

const INLINE_TOKEN_RE =
  /(\*\*\[(?:BLOQUEANTE|ALERTA|RECOMENDA[CÇ][AÃ]O|CONFORME)\]\*\*|\[(?:BLOQUEANTE|ALERTA|RECOMENDA[CÇ][AÃ]O|CONFORME)\]|\*\*(?:BLOQUEANTE|ALERTA|RECOMENDA[CÇ][AÃ]O|CONFORME)\*\*|==(?:\[([A-Za-z]+)\])?([\s\S]+?)==|\*\*([^\n*]+?)\*\*|`([^`\n]+)`|\*([^\n*]+?)\*)/g;

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

function resolveTheme(spec: AuditMarkdownCoverSpec): {
  accentHex: string;
  bannerLabel: string;
  badgeText: string;
  defaultTitle: string;
  headerLabel: string;
} {
  if (spec.documentType === "COMPETITIVE_INTEL") {
    const accentHex =
      spec.perspective === "ATAQUE"
        ? "7F1D1D"
        : spec.perspective === "DEFESA"
          ? "14532D"
          : "1B365D";
    const badgeText =
      spec.perspective === "ATAQUE"
        ? "MODO: ATAQUE"
        : spec.perspective === "DEFESA"
          ? "MODO: DEFESA"
          : "ATAQUE / DEFESA";
    return {
      accentHex,
      bannerLabel: "PARECER TÉCNICO DE INTELIGÊNCIA COMPETITIVA",
      badgeText,
      defaultTitle: "Parecer Técnico de Inteligência Competitiva",
      headerLabel: "Inteligência Competitiva",
    };
  }
  return {
    accentHex: "1B365D",
    bannerLabel: "AUDITORIA CEGA DE CONFORMIDADE LEGAL",
    badgeText: "CONFORMIDADE LEGAL",
    defaultTitle: "Parecer Técnico de Auditoria de Conformidade Legal",
    headerLabel: "Auditoria Cega de Conformidade Legal",
  };
}

function xmlRun(
  text: string,
  opts?: {
    bold?: boolean;
    italic?: boolean;
    color?: string;
    sizeHalfPt?: number;
    font?: string;
    highlight?: string;
    fill?: string;
  }
): string {
  const font = opts?.font ?? "Arial";
  const sz = opts?.sizeHalfPt ?? 22;
  // Ordem estrita CT_RPr: rFonts, b, bCs, i, iCs, color, sz, szCs, highlight, shd
  const parts: string[] = [
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>`,
  ];
  if (opts?.bold) parts.push("<w:b/><w:bCs/>");
  if (opts?.italic) parts.push("<w:i/><w:iCs/>");
  if (opts?.color) parts.push(`<w:color w:val="${opts.color}"/>`);
  parts.push(`<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`);
  if (opts?.highlight) parts.push(`<w:highlight w:val="${opts.highlight}"/>`);
  if (opts?.fill) {
    parts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${opts.fill}"/>`);
  }
  return `<w:r><w:rPr>${parts.join("")}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function renderInlineMarkdownRuns(
  rawText: string,
  baseOpts?: { color?: string; italic?: boolean; bold?: boolean; sizeHalfPt?: number }
): string {
  if (!rawText) return "";
  const out: string[] = [];
  let lastIndex = 0;
  INLINE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = INLINE_TOKEN_RE.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      out.push(xmlRun(rawText.slice(lastIndex, match.index), baseOpts));
    }
    const full = match[0];
    const cleanBadgeKey = full
      .replace(/^\*\*|\*\*$/g, "")
      .replace(/^\[|\]$/g, "")
      .toUpperCase();
    const badge = BADGE_STYLE_MAP[cleanBadgeKey];

    if (badge) {
      out.push(
        xmlRun(` ${badge.label} `, {
          bold: true,
          color: badge.color,
          fill: badge.fill,
          sizeHalfPt: Math.max(16, (baseOpts?.sizeHalfPt ?? 22) - 2),
        })
      );
    } else if (match[3] !== undefined) {
      const hlColor = normalizeWordHighlightColor(match[2]);
      out.push(
        xmlRun(match[3], {
          ...baseOpts,
          highlight: hlColor,
        })
      );
    } else if (match[4] !== undefined) {
      out.push(xmlRun(match[4], { ...baseOpts, bold: true }));
    } else if (match[5] !== undefined) {
      out.push(
        xmlRun(match[5], {
          font: "Consolas",
          color: "0F172A",
          fill: "F1F5F9",
          sizeHalfPt: Math.max(16, (baseOpts?.sizeHalfPt ?? 22) - 2),
        })
      );
    } else if (match[6] !== undefined) {
      out.push(xmlRun(match[6], { ...baseOpts, italic: true }));
    } else {
      out.push(xmlRun(full, baseOpts));
    }
    lastIndex = match.index + full.length;
  }

  if (lastIndex < rawText.length) {
    out.push(xmlRun(rawText.slice(lastIndex), baseOpts));
  }
  return out.join("");
}

function renderCoverPageXml(spec: AuditMarkdownCoverSpec): string {
  const theme = resolveTheme(spec);
  const coverTitle = spec.title?.trim() || theme.defaultTitle;
  const parts: string[] = [];

  // Banner superior colorido
  parts.push(
    `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="${theme.accentHex}"/>` +
      `<w:spacing w:before="0" w:after="480"/><w:jc w:val="center"/>` +
      `<w:pBdr><w:top w:val="single" w:sz="24" w:space="12" w:color="${theme.accentHex}"/>` +
      `<w:bottom w:val="single" w:sz="24" w:space="12" w:color="${theme.accentHex}"/></w:pBdr></w:pPr>` +
      `${xmlRun(theme.bannerLabel, { bold: true, color: "FFFFFF", sizeHalfPt: 22 })}</w:p>`
  );

  // Espaço vertical editorial
  parts.push(`<w:p><w:pPr><w:spacing w:before="1440" w:after="240"/></w:pPr></w:p>`);

  // Selo de classificação / perspectiva
  parts.push(
    `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="280"/></w:pPr>` +
      `${xmlRun(` ${theme.badgeText} `, { bold: true, color: theme.accentHex, fill: "F1F5F9", sizeHalfPt: 20 })}</w:p>`
  );

  // Título principal da capa
  parts.push(
    `<w:p><w:pPr><w:pStyle w:val="Title"/><w:jc w:val="center"/><w:spacing w:after="360"/></w:pPr>` +
      `${xmlRun(coverTitle, { bold: true, color: theme.accentHex, sizeHalfPt: 36 })}</w:p>`
  );

  // Linha divisória de destaque
  parts.push(
    `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="12" w:space="6" w:color="${theme.accentHex}"/></w:pBdr>` +
      `<w:ind w:left="1440" w:right="1440"/><w:spacing w:after="480"/></w:pPr></w:p>`
  );

  if (spec.processoId?.trim()) {
    parts.push(
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="200"/></w:pPr>` +
        `${xmlRun(`Processo: ${spec.processoId.trim()}`, { bold: true, color: "334155", sizeHalfPt: 24 })}</w:p>`
    );
  }

  // Classificação técnica neutra no rodapé da capa
  parts.push(
    `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="2160" w:after="120"/></w:pPr>` +
      `${xmlRun("Documento Técnico — Layout Editorial A4 Vertical", { color: "64748B", sizeHalfPt: 18 })}</w:p>`
  );

  // Quebra de página para iniciar o corpo na Página 2
  parts.push(`<w:p><w:r><w:br w:type="page"/></w:r></w:p>`);
  return parts.join("");
}

function renderMarkdownTableXml(tableLines: string[]): string {
  const doc = new DOMParser().parseFromString(
    `<w:root xmlns:w="${W_NS}"><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:root>`,
    "application/xml"
  );
  const normalRPr = doc.getElementsByTagName("w:rPr").item(0);
  const tblEl = buildOpenXmlTableFromMarkdown(doc, tableLines, normalRPr, {
    highlightPlaceholders: false,
  });
  return new XMLSerializer().serializeToString(tblEl);
}

function renderBodyXml(markdown: string, accentHex: string): string {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const segments = segmentLinesWithMarkdownTables(normalized.split("\n"));
  const blocks: string[] = [];

  let i = 0;
  while (i < segments.length) {
    const seg = segments[i];
    if (seg.type === "table") {
      blocks.push(renderMarkdownTableXml(seg.lines));
      blocks.push(`<w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>`);
      i++;
      continue;
    }

    const line = seg.line;
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Bloco de código fenced (```)
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < segments.length) {
        const cur = segments[i];
        if (cur.type === "line" && cur.line.trim().startsWith("```")) {
          i++;
          break;
        }
        if (cur.type === "line") codeLines.push(cur.line);
        else codeLines.push(...cur.lines);
        i++;
      }
      for (const cl of codeLines) {
        blocks.push(
          `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>` +
            `<w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="94A3B8"/></w:pBdr>` +
            `<w:ind w:left="360" w:right="240"/><w:spacing w:before="20" w:after="20"/></w:pPr>` +
            `${xmlRun(cl, { font: "Consolas", color: "0F172A", sizeHalfPt: 18 })}</w:p>`
        );
      }
      continue;
    }

    // Citações literais agrupadas (> ...)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < segments.length && segments[i].type === "line") {
        const l = (segments[i] as { type: "line"; line: string }).line.trim();
        if (!/^>\s?/.test(l)) break;
        quoteLines.push(l.replace(/^>\s?/, ""));
        i++;
      }
      for (const ql of quoteLines) {
        if (!ql.trim()) continue;
        blocks.push(
          `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/>` +
            `<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="${accentHex}"/></w:pBdr>` +
            `<w:ind w:left="480" w:right="240"/><w:spacing w:before="40" w:after="80"/><w:jc w:val="both"/></w:pPr>` +
            `${renderInlineMarkdownRuns(ql, { italic: true, color: "1E293B", sizeHalfPt: 20 })}</w:p>`
        );
      }
      continue;
    }

    // Divisor horizontal
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(
        `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr>` +
          `<w:spacing w:before="120" w:after="160"/></w:pPr></w:p>`
      );
      i++;
      continue;
    }

    // Títulos Markdown (#..####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const sizeMap = [28, 24, 22, 21];
      const bdr =
        level <= 2
          ? `<w:pBdr><w:bottom w:val="single" w:sz="${level === 1 ? 8 : 4}" w:space="4" w:color="${accentHex}"/></w:pBdr>`
          : "";
      blocks.push(
        `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/><w:keepNext/>${bdr}` +
          `<w:spacing w:before="${level === 1 ? 280 : 200}" w:after="100"/></w:pPr>` +
          `${renderInlineMarkdownRuns(text, { bold: true, color: accentHex, sizeHalfPt: sizeMap[level - 1] })}</w:p>`
      );
      i++;
      continue;
    }

    // Listas não ordenadas e ordenadas (com hanging indent sem numPr órfão)
    const leadingSpaces = line.match(/^(\s*)/)?.[1].length ?? 0;
    const indentLevel = Math.min(4, Math.floor(leadingSpaces / 2));
    const listMatch = trimmed.match(/^((?:[-*•]|\d+(?:\.\d+)*\.?|[a-zA-Z]\))\s+)(.+)$/);
    if (listMatch) {
      const rawMarker = listMatch[1].trim();
      const marker = /^[-*]$/.test(rawMarker) ? "•" : rawMarker;
      const content = listMatch[2];
      const leftDxa = 480 + indentLevel * 320;
      const hangingDxa = marker === "•" ? 220 : Math.min(480, Math.max(280, marker.length * 100));
      blocks.push(
        `<w:p><w:pPr><w:ind w:left="${leftDxa}" w:hanging="${hangingDxa}"/>` +
          `<w:spacing w:after="80"/><w:jc w:val="both"/></w:pPr>` +
          `${xmlRun(`${marker} `, { bold: true, color: accentHex, sizeHalfPt: 21 })}` +
          `${renderInlineMarkdownRuns(content, { sizeHalfPt: 21 })}</w:p>`
      );
      i++;
      continue;
    }

    // Parágrafo padrão
    blocks.push(
      `<w:p><w:pPr><w:jc w:val="both"/><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr>` +
        `${renderInlineMarkdownRuns(trimmed, { sizeHalfPt: 21 })}</w:p>`
    );
    i++;
  }

  return blocks.join("");
}

function buildStylesXml(accentHex: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:jc w:val="both"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:pPr><w:jc w:val="center"/></w:pPr>
    <w:rPr><w:b/><w:bCs/><w:color w:val="${accentHex}"/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="${accentHex}"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="${accentHex}"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="${accentHex}"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="${accentHex}"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:style>
</w:styles>`;
}

function buildCoreXmlWithoutTitle(): string {
  // Blindagem v2.0.10: nasce sem <dc:title>, <dc:subject>, <dc:description> e <cp:keywords>
  const nowIso = new Date().toISOString();
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:creator></dc:creator>
  <cp:lastModifiedBy></cp:lastModifiedBy>
  <cp:revision>1</cp:revision>
  <dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>
</cp:coreProperties>`;
}

function buildHeaderXml(headerText: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="${W_NS}">
  <w:p>
    <w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="4" w:color="CBD5E1"/></w:pBdr><w:jc w:val="right"/></w:pPr>
    ${xmlRun(headerText, { color: "64748B", sizeHalfPt: 16 })}
  </w:p>
</w:hdr>`;
}

function buildFooterXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="${W_NS}">
  <w:p>
    <w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="CBD5E1"/></w:pBdr><w:jc w:val="right"/></w:pPr>
    ${xmlRun("Página ", { color: "64748B", sizeHalfPt: 16 })}
    <w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>
    ${xmlRun(" de ", { color: "64748B", sizeHalfPt: 16 })}
    <w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>
  </w:p>
</w:ftr>`;
}

export async function buildAuditMarkdownDocxBuffer(
  markdown: string,
  spec: AuditMarkdownCoverSpec
): Promise<Buffer> {
  const theme = resolveTheme(spec);
  const shortHeader = spec.processoId?.trim()
    ? `${theme.headerLabel} | Processo ${spec.processoId.trim()}`
    : theme.headerLabel;

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="${W_NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:body>` +
    renderCoverPageXml(spec) +
    renderBodyXml(markdown, theme.accentHex) +
    `<w:sectPr>` +
    `<w:headerReference w:type="default" r:id="rIdHeader"/>` +
    `<w:footerReference w:type="default" r:id="rIdFooter"/>` +
    `<w:pgSz w:w="11906" w:h="16838"/>` +
    `<w:pgMar w:top="1418" w:right="1134" w:bottom="1134" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/>` +
    `<w:titlePg/>` +
    `</w:sectPr></w:body></w:document>`;

  const parsedDoc = new DOMParser().parseFromString(
    sanitizeXmlString(documentXml),
    "application/xml"
  );

  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rIdCore" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
  <Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
</Relationships>`
  );
  zip.file("docProps/core.xml", buildCoreXmlWithoutTitle());
  zip.file("word/styles.xml", buildStylesXml(theme.accentHex));
  zip.file("word/header1.xml", buildHeaderXml(shortHeader));
  zip.file("word/footer1.xml", buildFooterXml());
  zip.file("word/document.xml", new XMLSerializer().serializeToString(parsedDoc));

  return await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
