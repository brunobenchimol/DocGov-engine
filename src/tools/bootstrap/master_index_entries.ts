// ============================================================================
// Montagem Consolidada de MasterIndexEntry[] (DOCX/XLSX/CSV/PDF/MD/TXT)
// docgov-engine v2.0.7 — src/tools/bootstrap/master_index_entries.ts
// ============================================================================

import { relative } from "node:path";
import { collectStateArtifactSizes } from "./bootstrap_metrics.ts";
import type { MasterIndexEntry } from "./master_index_renderer.ts";
import type { InspectCaseInputsOutput } from "./file_ingestion_worker.ts";

function toRel(caseDir: string, p?: string): string | undefined {
  return p ? relative(caseDir, p).replace(/\\/g, "/") : undefined;
}

export function buildMasterIndexEntries(
  resolvedCaseDir: string,
  inspected: InspectCaseInputsOutput
): MasterIndexEntry[] {
  const entries: MasterIndexEntry[] = [];

  for (const docx of inspected.inspectedDocx) {
    const activeCount = Object.values(
      docx.compactStructure.impugnation_zones || {}
    ).filter((arr) => Array.isArray(arr) && arr.length > 0).length;

    const lower = docx.fileName.toLowerCase();
    const isSpreadsheet =
      lower.endsWith(".xlsx") || lower.endsWith(".xls") || lower.endsWith(".csv");
    const docType = isSpreadsheet ? (lower.endsWith(".csv") ? "csv" : "xlsx") : "docx";
    const volumeSummary = isSpreadsheet
      ? `${docx.tablesCount} aba(s)/tabela(s), ${docx.paragraphsCount} linha(s) de dados`
      : `${docx.paragraphsCount} parágrafo(s), ${docx.tablesCount} tabela(s)`;

    entries.push({
      fileName: docx.fileName,
      type: docType,
      status: "inspected",
      sizeBytes: docx.size_bytes,
      volumeSummary,
      structureRelPath: toRel(resolvedCaseDir, docx.structurePath),
      structuralMapRelPath: toRel(resolvedCaseDir, docx.structural_map_path),
      dossieRelPath: toRel(resolvedCaseDir, docx.dossie_hotspots_path),
      fullContentRelPath: toRel(resolvedCaseDir, docx.full_content_path),
      stateArtifactSizes: collectStateArtifactSizes({
        structurePath: docx.structurePath,
        structuralMapPath: docx.structural_map_path,
        dossieHotspotsPath: docx.dossie_hotspots_path,
        fullContentPath: docx.full_content_path,
      }),
      activeZonesCount: activeCount,
      fullContentLineCount: docx.full_content_line_count,
      assetsExtractedCount: docx.assets_extracted_count,
      estTokens: docx.est_tokens,
      estTokensMidia: docx.est_tokens_midia,
      estTokensTotal: docx.est_tokens_total,
      forensicMeta: docx.forensic_meta ?? docx.compactStructure.forensic_meta,
      impugnationZones: docx.compactStructure.impugnation_zones || {},
      pageSignals: docx.compactStructure.page_signals || [],
    });
  }

  for (const pdf of inspected.inspectedPdf) {
    entries.push({
      fileName: pdf.fileName,
      type: "pdf",
      status: "inspected",
      sizeBytes: pdf.size_bytes,
      volumeSummary: `${pdf.pageCount} pág., ${pdf.lineCount}L`,
      pageCount: pdf.pageCount,
      structureRelPath: toRel(resolvedCaseDir, pdf.structurePath),
      structuralMapRelPath: toRel(resolvedCaseDir, pdf.structural_map_path),
      dossieRelPath: toRel(resolvedCaseDir, pdf.dossie_hotspots_path),
      fullContentRelPath: toRel(resolvedCaseDir, pdf.full_content_path),
      stateArtifactSizes: collectStateArtifactSizes({
        structurePath: pdf.structurePath,
        structuralMapPath: pdf.structural_map_path,
        dossieHotspotsPath: pdf.dossie_hotspots_path,
        fullContentPath: pdf.full_content_path,
      }),
      activeZonesCount: pdf.activeZonesCount,
      fullContentLineCount: pdf.full_content_line_count,
      estTokens: pdf.est_tokens,
      estTokensMidia: pdf.est_tokens_midia,
      estTokensTotal: pdf.est_tokens_total,
      ocrApplied: pdf.ocr_applied,
      ocrPages: pdf.ocr_pages,
      scannedPages: pdf.scanned_pages_detected,
      hybridScanPages: pdf.hybrid_scan_pages,
      assetsExtractedCount: pdf.assets_extracted_count,
      forensicMeta: pdf.forensic_meta,
      impugnationZones: pdf.impugnation_zones || {},
      pageSignals: pdf.page_signals || [],
    });
  }

  for (const txt of inspected.inspectedText) {
    const ext = txt.format === "markdown" ? "md" : "txt";
    entries.push({
      fileName: txt.fileName,
      type: ext,
      status: "inspected",
      sizeBytes: txt.size_bytes,
      volumeSummary: `${txt.lineCount}L`,
      structureRelPath: toRel(resolvedCaseDir, txt.structurePath),
      structuralMapRelPath: toRel(resolvedCaseDir, txt.structural_map_path),
      dossieRelPath: toRel(resolvedCaseDir, txt.dossie_hotspots_path),
      fullContentRelPath: toRel(resolvedCaseDir, txt.full_content_path),
      stateArtifactSizes: collectStateArtifactSizes({
        structurePath: txt.structurePath,
        structuralMapPath: txt.structural_map_path,
        dossieHotspotsPath: txt.dossie_hotspots_path,
        fullContentPath: txt.full_content_path,
      }),
      activeZonesCount: txt.activeZonesCount,
      fullContentLineCount: txt.full_content_line_count,
      estTokens: txt.est_tokens,
      forensicMeta: txt.forensic_meta,
      impugnationZones: txt.impugnation_zones || {},
      pageSignals: txt.page_signals || [],
    });
  }

  for (const failed of inspected.failedInspections) {
    entries.push({
      fileName: failed.fileName,
      type: failed.type,
      status: "error",
      sizeBytes: failed.size_bytes,
      errorMessage: failed.error,
      volumeSummary: "Falha na extração estrutural",
      activeZonesCount: 0,
      impugnationZones: {},
      pageSignals: [],
    });
  }

  for (const other of inspected.otherFiles) {
    const sizeKb = (other.size / 1024).toFixed(1);
    entries.push({
      fileName: other.fileName,
      type: other.extension,
      status: "attachment",
      sizeBytes: other.size_bytes ?? other.size,
      volumeSummary: `${sizeKb} KB (Anexo/Planilha)`,
      activeZonesCount: 0,
      impugnationZones: {},
      pageSignals: [],
    });
  }

  return entries;
}
