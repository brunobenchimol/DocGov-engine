// ============================================================================
// Artefato Dedicado do Radar Z1..Z14 & Hotspots para DOCX (Lei 9 <= 500L)
// Fecha o gap onde .docx não gerava state/dossie_hotspots_<stem>.md (v2.0.6)
// ============================================================================

import { generateHotspotsDossierMarkdown } from "../../core/cartography.ts";
import { formatBudgetAuditMarkdownBlock } from "../../core/budget_auditor.ts";
import type {
  BodyParagraphInfo,
  BudgetAuditReport,
  DocumentCartography,
  PdfExtractionResult,
  PdfLineItem,
  TableInfo,
} from "../../types/index.ts";
import {
  HOTSPOTS_DOSSIER_MAX_BYTES,
  capMarkdownArtifactToBytes,
} from "./audit_view_split.ts";
import { writeOrDeferMarkdownArtifact } from "./markdown_artifacts.ts";

export function buildDocxSyntheticExtraction(
  paragraphs: BodyParagraphInfo[],
  tables: TableInfo[]
): PdfExtractionResult {
  const lines: PdfLineItem[] = [];
  let lineCounter = 0;

  for (const p of paragraphs) {
    const txt = p.text.trim();
    if (!txt) continue;
    lineCounter += 1;
    lines.push({
      page: 1,
      line: lineCounter,
      coord: `P${p.index}`,
      bracket_coord: `[P${p.index}]`,
      text: txt,
    });
  }

  for (const tbl of tables) {
    for (const row of tbl.rows) {
      const nonEmpty = row.cells.filter((c) => c.text.trim() !== "");
      if (nonEmpty.length === 0) continue;
      const joined = nonEmpty
        .map((c) => c.text.trim().replace(/\r?\n/g, " "))
        .join(" | ");
      lineCounter += 1;
      lines.push({
        page: 1,
        line: lineCounter,
        coord: `T${tbl.index}.R${row.rowIndex}`,
        bracket_coord: `[T${tbl.index}.R${row.rowIndex}]`,
        text: joined,
      });
    }
  }

  return {
    pageCount: 1,
    lineCount: lines.length,
    pages: [{ pageNumber: 1, lines }],
    lines,
  };
}

export function emitDocxHotspotsDossier(params: {
  docName: string;
  dossieHotspotsPath: string;
  paragraphs: BodyParagraphInfo[];
  tables: TableInfo[];
  cartography: DocumentCartography;
  budgetAudit?: BudgetAuditReport;
  deferMarkdownWrite?: boolean;
}): string {
  const extraction = buildDocxSyntheticExtraction(params.paragraphs, params.tables);
  const budgetBlock = params.budgetAudit?.has_budget_table
    ? "\n\n" + formatBudgetAuditMarkdownBlock(params.budgetAudit)
    : "";
  const budgetBytes = budgetBlock ? Buffer.byteLength(budgetBlock, "utf8") : 0;
  let dossieMd = generateHotspotsDossierMarkdown(
    params.docName,
    extraction,
    params.cartography,
    undefined,
    { maxBytes: Math.max(4096, HOTSPOTS_DOSSIER_MAX_BYTES - budgetBytes - 16) }
  );
  if (budgetBlock) {
    dossieMd += budgetBlock;
  }
  dossieMd = capMarkdownArtifactToBytes(dossieMd, HOTSPOTS_DOSSIER_MAX_BYTES);
  writeOrDeferMarkdownArtifact(
    params.dossieHotspotsPath,
    dossieMd,
    params.deferMarkdownWrite
  );
  return dossieMd;
}
