// ============================================================================
// Pipeline de Inspeção para Texto Puro e Markdown (.md / .txt)
// Extraído de non_docx_pipeline.ts para manter folga segura <= 500L (Lei 9)
// ============================================================================

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import {
  buildDocxCartography,
  generateHotspotsDossierMarkdown,
} from "../../core/cartography.ts";
import { resolveInspectOutputDir } from "../../utils/ephemeral_scope.ts";
import { isInsideDocGovCaseDir } from "../../utils/paths.ts";
import type {
  BodyParagraphInfo,
  DocxInspectionResult,
  PdfExtractionResult,
  PdfLineItem,
} from "../../types/index.ts";
import {
  buildTocMap,
  generateTextLinearAuditViewMarkdown,
} from "./audit_view_formatter.ts";
import {
  attachTransientInspectMarkdown,
  writeOrDeferMarkdownArtifact,
} from "./markdown_artifacts.ts";
import {
  HOTSPOTS_DOSSIER_MAX_BYTES,
  capMarkdownArtifactToBytes,
  splitAuditViewIfNeeded,
} from "./audit_view_split.ts";

export async function inspectTextOrMarkdownDocument(
  resolvedDocx: string,
  buffer: Buffer,
  outputPath?: string,
  compact: boolean = false,
  inScope?: boolean,
  options: {
    compareWithPath?: string;
    skipAuditArtifacts?: boolean;
    skipOutputWrite?: boolean;
    deferMarkdownWrite?: boolean;
    resolvedOutDir?: string;
    resolvedTargetOutputPath?: string;
    includeRadar?: boolean;
  } = {}
): Promise<DocxInspectionResult> {
  const isMd =
    resolvedDocx.toLowerCase().endsWith(".md") ||
    resolvedDocx.toLowerCase().endsWith(".markdown");
  const textContent = buffer.toString("utf-8");
  const rawLines = textContent.split(/\r?\n/);

  const paragraphs: BodyParagraphInfo[] = rawLines.map((line, idx) => {
    const trimmed = line.trim();
    let style: string | null = null;
    let text = trimmed;
    let outlineLevel: number | undefined;
    let isHeadingStyle = false;

    const mdHeadingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (mdHeadingMatch) {
      const level = mdHeadingMatch[1].length;
      style = `Heading ${level}`;
      text = mdHeadingMatch[2].trim();
      outlineLevel = level - 1;
      isHeadingStyle = true;
    }

    return {
      part: "text",
      index: idx,
      paragraphIndex: idx,
      style,
      text,
      ...(outlineLevel !== undefined ? { outlineLevel } : {}),
      ...(isHeadingStyle ? { isHeadingStyle: true } : {}),
    };
  });

  const toc_map = buildTocMap(paragraphs, []);
  const cartography = buildDocxCartography(paragraphs, [], toc_map);
  const baseStem = outputPath
    ? basename(resolve(outputPath), ".json").replace(
        /^(?:estrutura_|inspecao_)/,
        ""
      )
    : basename(resolvedDocx).replace(/\.(?:md|markdown|txt|text|log)$/i, "");

  const effectiveInScope = isInsideDocGovCaseDir(resolvedDocx);
  const scopeOut = options.skipOutputWrite
    ? { outDir: dirname(resolvedDocx), targetOutputPath: undefined }
    : options.resolvedOutDir
    ? {
        outDir: options.resolvedOutDir,
        targetOutputPath: options.resolvedTargetOutputPath,
      }
    : resolveInspectOutputDir({
        resolvedSource: resolvedDocx,
        outputPath,
        inScope: Boolean(inScope) && effectiveInScope,
        baseStem,
        prefix: "inspect",
      });
  const outDir = scopeOut.outDir;
  const targetOutputPath = scopeOut.targetOutputPath;

  if (!options.skipOutputWrite && !existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true });
  }

  const emitRadar = options.includeRadar !== false;
  const auditViewPath = resolve(outDir, `mapa_estrutural_${baseStem}.md`);
  const dossieHotspotsPath = resolve(outDir, `dossie_hotspots_${baseStem}.md`);

  let transientTextAuditMd: string | undefined;
  let transientTextDossieMd: string | undefined;
  let transientTextFullContentPath: string | undefined;
  let transientTextFullContentMd: string | undefined;
  if (!options.skipAuditArtifacts) {
    const rawAuditMd = generateTextLinearAuditViewMarkdown(
      basename(resolvedDocx),
      paragraphs,
      cartography,
      isMd
    );
    const splitRes = splitAuditViewIfNeeded({
      auditViewPath,
      stem: baseStem,
      auditMd: rawAuditMd,
    });
    writeOrDeferMarkdownArtifact(
      auditViewPath,
      splitRes.auditMd,
      options.deferMarkdownWrite
    );
    transientTextAuditMd = splitRes.auditMd;
    if (splitRes.split && splitRes.fullContentPath && splitRes.fullContentMd !== undefined) {
      writeOrDeferMarkdownArtifact(splitRes.fullContentPath, splitRes.fullContentMd, false);
      transientTextFullContentPath = splitRes.fullContentPath;
      transientTextFullContentMd = splitRes.fullContentMd;
    }
  }

  const textLines: PdfLineItem[] = paragraphs.map((p) => ({
    page: Math.floor(p.index / 45) + 1,
    line: p.index + 1,
    coord: `P${p.index}`,
    bracket_coord: `[P${p.index}]`,
    text: p.text,
  }));

  const pageCount = Math.max(1, Math.ceil(paragraphs.length / 45));
  const fakeExtraction: PdfExtractionResult = {
    pageCount,
    lineCount: paragraphs.length,
    pages: [],
    lines: textLines,
  };

  if (!options.skipAuditArtifacts && emitRadar) {
    const dossieMd = capMarkdownArtifactToBytes(
      generateHotspotsDossierMarkdown(
        basename(resolvedDocx),
        fakeExtraction,
        cartography,
        undefined,
        {
          maxBytes: HOTSPOTS_DOSSIER_MAX_BYTES,
          structuralMapRef: `mapa_estrutural_${baseStem}.md`,
        }
      ),
      HOTSPOTS_DOSSIER_MAX_BYTES
    );
    writeOrDeferMarkdownArtifact(
      dossieHotspotsPath,
      dossieMd,
      options.deferMarkdownWrite
    );
    transientTextDossieMd = dossieMd;
  }

  const textResult: DocxInspectionResult = {
    doc_type: isMd ? "markdown" : "text",
    format: isMd ? "markdown" : "plain_text",
    page_count: fakeExtraction.pageCount,
    line_count: paragraphs.length,
    ...(options.skipAuditArtifacts
      ? {}
      : {
          structural_map_path: auditViewPath,
          ...(transientTextFullContentPath
            ? { full_content_path: transientTextFullContentPath }
            : {}),
          ...(emitRadar ? { dossie_hotspots_path: dossieHotspotsPath } : {}),
        }),
    cartography,
    headers: [],
    footers: [],
    paragraphs: compact ? paragraphs.filter((p) => p.text.length > 0) : paragraphs,
    tables: [],
    toc_map,
  };

  if (transientTextAuditMd !== undefined || transientTextDossieMd !== undefined) {
    attachTransientInspectMarkdown(
      textResult,
      transientTextAuditMd,
      transientTextDossieMd,
      transientTextFullContentMd
    );
  }
  if (targetOutputPath) {
    writeFileSync(targetOutputPath, JSON.stringify(textResult, null, 2), "utf-8");
  }

  return textResult;
}
