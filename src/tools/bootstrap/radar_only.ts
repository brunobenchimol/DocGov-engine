// ============================================================================
// Hidratação Cirúrgica `radarOnly: true` (P1-1)
// Regenera radar_hotspots_<stem>.md, radar_zonas_caso.md e indice_mestre_caso.md
// exclusivamente a partir de state/estrutura_*.json (sem reabrir inputs/ nem unpdf/OCR/PNG).
// ============================================================================

import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { formatBudgetAuditMarkdownBlock } from "../../core/budget_auditor.ts";
import { generateHotspotsDossierMarkdown } from "../../core/cartography_markdown.ts";
import {
  generateSpreadsheetHotspotsDossierMarkdown,
  type SpreadsheetExtractionResult,
} from "../../parsers/spreadsheet.ts";
import { writeFileSafeSync } from "../../utils/fs_safe_io.ts";
import {
  HOTSPOTS_DOSSIER_MAX_BYTES,
  capMarkdownArtifactToBytes,
} from "../inspect/audit_view_split.ts";
import { emitDocxHotspotsDossier } from "../inspect/docx_radar_artifact.ts";
import {
  estimateMediaTokensFromManifest,
  getFileSizeBytes,
  resolveDocumentVolumeTelemetry,
} from "./bootstrap_metrics.ts";
import type { InspectCaseInputsOutput } from "./file_ingestion_worker.ts";
import { buildMasterIndexEntries } from "./master_index_entries.ts";
import { generateCaseMasterIndexWithOffload } from "./master_index_renderer.ts";
import type {
  BootstrapCaseInspectedPdf,
  BootstrapCaseInspectedText,
  BootstrapCaseOptions,
  BootstrapCaseResult,
  DocxInspectionResult,
  ImpugnationZonesMap,
  OutlineHeadingItem,
  PageSignalItem,
  PdfExtractionResult,
  PdfLineItem,
} from "../../types/index.ts";

interface CartographyPayload {
  outline_headings: OutlineHeadingItem[];
  page_signals: PageSignalItem[];
  impugnation_zones: ImpugnationZonesMap;
}

const PDF_LINE_PREFIX_RE = /^\[PAG_(\d+)\s*\|\s*L(\d+)\]\s*(.*)$/;

function resolveStateSibling(
  stateDir: string,
  storedPath: string | undefined,
  fallbackFileName: string
): string | undefined {
  const sibling = resolve(stateDir, fallbackFileName);
  if (existsSync(sibling)) return sibling;
  if (storedPath && existsSync(storedPath)) return storedPath;
  return undefined;
}

function resolveDocFileName(
  stem: string,
  docType: string,
  inputsNames: string[]
): string {
  const normStem = stem.normalize("NFC");
  const matched = inputsNames.find((name) => {
    const ext = extname(name);
    return name.slice(0, -ext.length).normalize("NFC") === normStem;
  });
  if (matched) return matched;
  if (docType === "markdown") return `${normStem}.md`;
  if (docType === "text") return `${normStem}.txt`;
  return `${normStem}.${docType}`;
}

function extractCartography(json: DocxInspectionResult, nested: boolean): CartographyPayload {
  const src = nested ? json.cartography : json;
  return {
    outline_headings: Array.isArray(src?.outline_headings) ? src.outline_headings : [],
    page_signals: Array.isArray(src?.page_signals) ? src.page_signals : [],
    impugnation_zones: src?.impugnation_zones ?? {},
  };
}

function countActiveZones(zones: ImpugnationZonesMap): number {
  return Object.values(zones).filter((arr) => Array.isArray(arr) && arr.length > 0).length;
}

function writePdfHotspots(
  docName: string,
  stem: string,
  json: DocxInspectionResult,
  cartography: CartographyPayload,
  radarPath: string
): void {
  const lines: PdfLineItem[] = (json.paragraphs || []).map((p, idx) => {
    const m = PDF_LINE_PREFIX_RE.exec(p.text || "");
    const page = m ? Number(m[1]) : 1;
    const line = m ? Number(m[2]) : idx + 1;
    const text = m ? m[3] : p.text || "";
    const coord = `PAG_${String(page).padStart(3, "0")} | L${String(line).padStart(4, "0")}`;
    return { page, line, coord, bracket_coord: `[${coord}]`, text };
  });
  const extraction: PdfExtractionResult = {
    pageCount: json.page_count ?? Math.max(1, ...lines.map((l) => l.page)),
    lineCount: json.line_count ?? lines.length,
    pages: [],
    lines,
  };
  const budgetBlock = json.budget_audit?.has_budget_table
    ? `\n\n${formatBudgetAuditMarkdownBlock(json.budget_audit)}`
    : "";
  const budgetBytes = budgetBlock ? Buffer.byteLength(budgetBlock, "utf8") : 0;
  let md = generateHotspotsDossierMarkdown(
    docName,
    extraction,
    cartography,
    json.extracted_images_manifest,
    {
      maxBytes: Math.max(4096, HOTSPOTS_DOSSIER_MAX_BYTES - budgetBytes - 16),
      structuralMapRef: `mapa_estrutural_${stem}.md`,
    }
  );
  if (budgetBlock) md += budgetBlock;
  writeFileSafeSync(radarPath, capMarkdownArtifactToBytes(md, HOTSPOTS_DOSSIER_MAX_BYTES));
}

function writeSpreadsheetHotspots(
  docName: string,
  docType: "xlsx" | "csv",
  json: DocxInspectionResult,
  radarPath: string
): void {
  const tables = Array.isArray(json.tables) ? json.tables : [];
  const sections = json.toc_map?.sections ?? [];
  const extraction: SpreadsheetExtractionResult = {
    format: json.format === "csv" || docType === "csv" ? "csv" : "xlsx",
    tables,
    totalRows: json.line_count ?? tables.reduce((acc, t) => acc + t.rows.length, 0),
    sheets: tables.map((table, index) => ({
      index,
      name: sections[index]?.title || `Aba_${index + 1}`,
      table,
    })),
  };
  let md = generateSpreadsheetHotspotsDossierMarkdown(docName, extraction);
  if (json.budget_audit?.has_budget_table) {
    md += `\n\n${formatBudgetAuditMarkdownBlock(json.budget_audit)}`;
  }
  writeFileSafeSync(radarPath, capMarkdownArtifactToBytes(md, HOTSPOTS_DOSSIER_MAX_BYTES));
}

function writeTextHotspots(
  docName: string,
  stem: string,
  json: DocxInspectionResult,
  cartography: CartographyPayload,
  radarPath: string
): void {
  const paragraphs = Array.isArray(json.paragraphs) ? json.paragraphs : [];
  const lines: PdfLineItem[] = paragraphs.map((p) => ({
    page: Math.floor(p.index / 45) + 1,
    line: p.index + 1,
    coord: `P${p.index}`,
    bracket_coord: `[P${p.index}]`,
    text: p.text,
  }));
  const extraction: PdfExtractionResult = {
    pageCount: json.page_count ?? Math.max(1, Math.ceil(paragraphs.length / 45)),
    lineCount: json.line_count ?? paragraphs.length,
    pages: [],
    lines,
  };
  const md = generateHotspotsDossierMarkdown(docName, extraction, cartography, undefined, {
    maxBytes: HOTSPOTS_DOSSIER_MAX_BYTES,
    structuralMapRef: `mapa_estrutural_${stem}.md`,
  });
  writeFileSafeSync(radarPath, capMarkdownArtifactToBytes(md, HOTSPOTS_DOSSIER_MAX_BYTES));
}

export function runBootstrapRadarOnly(
  resolvedCaseDir: string,
  uploadsDir: string | undefined,
  options: BootstrapCaseOptions
): BootstrapCaseResult {
  if (options.includeRadar === false) {
    throw new Error(
      "Combinação inválida: 'radarOnly: true' (--radar-only) é incompatível com 'includeRadar: false' (--no-radar)."
    );
  }
  if (uploadsDir && uploadsDir.trim().length > 0) {
    throw new Error(
      "Combinação inválida: 'radarOnly: true' (--radar-only) não aceita 'uploadsDir'. Execute bootstrap_case completo para ingerir novos arquivos."
    );
  }

  const stateDir = resolve(resolvedCaseDir, "state");
  const inputsDir = resolve(resolvedCaseDir, "inputs");
  if (!existsSync(stateDir)) {
    throw new Error(
      `Nenhum state/estrutura_*.json encontrado em '${stateDir}'. Execute bootstrap_case completo antes de usar radarOnly: true (--radar-only).`
    );
  }

  const structureFiles = readdirSync(stateDir)
    .filter((name) => /^estrutura_.*\.json$/i.test(name))
    .sort((a, b) => a.localeCompare(b));
  if (structureFiles.length === 0) {
    throw new Error(
      `Nenhum state/estrutura_*.json encontrado em '${stateDir}'. Execute bootstrap_case completo antes de usar radarOnly: true (--radar-only).`
    );
  }

  const inputsNames = existsSync(inputsDir)
    ? readdirSync(inputsDir, { withFileTypes: true })
        .filter((d) => d.isFile() && !d.name.startsWith("~$"))
        .map((d) => d.name.normalize("NFC"))
    : [];

  const inspectedDocx: BootstrapCaseResult["inspectedDocx"] = [];
  const inspectedPdf: BootstrapCaseInspectedPdf[] = [];
  const inspectedText: BootstrapCaseInspectedText[] = [];

  for (const fileName of structureFiles) {
    const structurePath = resolve(stateDir, fileName);
    let json: DocxInspectionResult;
    try {
      json = JSON.parse(readFileSync(structurePath, "utf-8")) as DocxInspectionResult;
    } catch (err: any) {
      throw new Error(
        `Falha ao ler '${fileName}' em modo radarOnly: ${err?.message || "JSON inválido"}.`
      );
    }

    const stem = fileName.replace(/^estrutura_/i, "").replace(/\.json$/i, "").normalize("NFC");
    const docType = String(json.doc_type || "docx").toLowerCase();
    const docName = resolveDocFileName(stem, docType, inputsNames);
    const sourcePath = resolve(inputsDir, docName);
    const sourceSizeBytes =
      typeof json.source_size_bytes === "number"
        ? json.source_size_bytes
        : getFileSizeBytes(sourcePath);

    const structuralMapPath = resolveStateSibling(
      stateDir,
      json.structural_map_path,
      `mapa_estrutural_${stem}.md`
    );
    const fullContentPath = resolveStateSibling(
      stateDir,
      json.full_content_path,
      `conteudo_integral_${stem}.md`
    );
    const radarPath = resolve(stateDir, `radar_hotspots_${stem}.md`);
    const telemetry = resolveDocumentVolumeTelemetry({ fullContentPath, structuralMapPath });

    if (docType === "pdf") {
      const cartography = extractCartography(json, false);
      writePdfHotspots(docName, stem, json, cartography, radarPath);
      const estTokensMidia = estimateMediaTokensFromManifest(json.extracted_images_manifest);
      const estTokensTotal = (telemetry.est_tokens ?? 0) + estTokensMidia;
      inspectedPdf.push({
        fileName: docName,
        pdfPath: sourcePath,
        structurePath,
        ...(sourceSizeBytes !== undefined ? { size_bytes: sourceSizeBytes } : {}),
        ...(structuralMapPath ? { structural_map_path: structuralMapPath } : {}),
        radar_hotspots_path: radarPath,
        ...(fullContentPath ? { full_content_path: fullContentPath } : {}),
        ...telemetry,
        ...(estTokensMidia > 0 ? { est_tokens_midia: estTokensMidia } : {}),
        ...(telemetry.est_tokens !== undefined || estTokensMidia > 0 ? { est_tokens_total: estTokensTotal } : {}),
        ...(json.ocr_applied ? { ocr_applied: true } : {}),
        ...(json.ocr_pages?.length ? { ocr_pages: json.ocr_pages } : {}),
        ...(json.scanned_pages_detected?.length ? { scanned_pages_detected: json.scanned_pages_detected } : {}),
        ...(json.hybrid_scan_pages?.length ? { hybrid_scan_pages: json.hybrid_scan_pages } : {}),
        ...(json.extracted_images_manifest?.length ? { assets_extracted_count: json.extracted_images_manifest.length } : {}),
        ...(json.forensic_meta ? { forensic_meta: json.forensic_meta } : {}),
        impugnation_zones: cartography.impugnation_zones,
        page_signals: cartography.page_signals,
        pageCount: json.page_count ?? 0,
        lineCount: json.line_count ?? (json.paragraphs?.length ?? 0),
        outlineHeadingsCount: cartography.outline_headings.length,
        activeZonesCount: countActiveZones(cartography.impugnation_zones),
      });
    } else if (docType === "docx") {
      const cartography = extractCartography(json, false);
      emitDocxHotspotsDossier({
        docName,
        dossieHotspotsPath: radarPath,
        paragraphs: json.paragraphs || [],
        tables: json.tables || [],
        cartography,
        budgetAudit: json.budget_audit,
        deferMarkdownWrite: false,
      });
      const estTokensMidia = estimateMediaTokensFromManifest(json.extracted_images_manifest);
      const estTokensTotal = (telemetry.est_tokens ?? 0) + estTokensMidia;
      inspectedDocx.push({
        fileName: docName,
        docxPath: sourcePath,
        structurePath,
        ...(sourceSizeBytes !== undefined ? { size_bytes: sourceSizeBytes } : {}),
        tablesCount: (json.tables || []).length,
        paragraphsCount: (json.paragraphs || []).length,
        compactStructure: {
          ...json,
          ...(structuralMapPath ? { structural_map_path: structuralMapPath } : {}),
          impugnation_zones: cartography.impugnation_zones,
          page_signals: cartography.page_signals,
          outline_headings: cartography.outline_headings,
        },
        ...(json.forensic_meta ? { forensic_meta: json.forensic_meta } : {}),
        ...(json.template_match ? { template_match: json.template_match } : {}),
        ...(structuralMapPath ? { structural_map_path: structuralMapPath } : {}),
        radar_hotspots_path: radarPath,
        ...(fullContentPath ? { full_content_path: fullContentPath } : {}),
        ...(json.extracted_images_manifest?.length ? { assets_extracted_count: json.extracted_images_manifest.length } : {}),
        ...telemetry,
        ...(estTokensMidia > 0 ? { est_tokens_midia: estTokensMidia } : {}),
        ...(telemetry.est_tokens !== undefined || estTokensMidia > 0 ? { est_tokens_total: estTokensTotal } : {}),
      });
    } else if (docType === "xlsx" || docType === "csv" || docType === "spreadsheet") {
      const sheetType: "xlsx" | "csv" = json.format === "csv" || docType === "csv" ? "csv" : "xlsx";
      writeSpreadsheetHotspots(docName, sheetType, json, radarPath);
      inspectedDocx.push({
        fileName: docName,
        docxPath: sourcePath,
        structurePath,
        ...(sourceSizeBytes !== undefined ? { size_bytes: sourceSizeBytes } : {}),
        tablesCount: (json.tables || []).length,
        paragraphsCount: json.line_count ?? 0,
        compactStructure: {
          ...json,
          ...(structuralMapPath ? { structural_map_path: structuralMapPath } : {}),
        },
        ...(json.forensic_meta ? { forensic_meta: json.forensic_meta } : {}),
        ...(structuralMapPath ? { structural_map_path: structuralMapPath } : {}),
        radar_hotspots_path: radarPath,
        ...(fullContentPath ? { full_content_path: fullContentPath } : {}),
        ...telemetry,
      });
    } else if (docType === "markdown" || docType === "text") {
      const cartography = extractCartography(json, true);
      writeTextHotspots(docName, stem, json, cartography, radarPath);
      inspectedText.push({
        fileName: docName,
        filePath: sourcePath,
        structurePath,
        ...(sourceSizeBytes !== undefined ? { size_bytes: sourceSizeBytes } : {}),
        format: docType === "markdown" ? "markdown" : "plain_text",
        lineCount: json.line_count ?? (json.paragraphs?.length ?? 0),
        outlineHeadingsCount: cartography.outline_headings.length,
        activeZonesCount: countActiveZones(cartography.impugnation_zones),
        ...(structuralMapPath ? { structural_map_path: structuralMapPath } : {}),
        radar_hotspots_path: radarPath,
        ...(fullContentPath ? { full_content_path: fullContentPath } : {}),
        ...telemetry,
        ...(json.forensic_meta ? { forensic_meta: json.forensic_meta } : {}),
        impugnation_zones: cartography.impugnation_zones,
        page_signals: cartography.page_signals,
      });
    } else {
      throw new Error(
        `Formato '${docType}' não suportado em modo radarOnly (arquivo: '${basename(structurePath)}').`
      );
    }
  }

  const inspectedOutput: InspectCaseInputsOutput = {
    inspectedDocx,
    inspectedPdf,
    inspectedText,
    failedInspections: [],
    otherFiles: [],
  };
  const masterIndexEntries = buildMasterIndexEntries(resolvedCaseDir, inspectedOutput).sort((a, b) =>
    a.fileName.localeCompare(b.fileName)
  );
  const built = generateCaseMasterIndexWithOffload(
    resolvedCaseDir,
    masterIndexEntries,
    undefined,
    { includeRadar: true }
  );
  const masterIndexPath = resolve(stateDir, "indice_mestre_caso.md");
  writeFileSafeSync(masterIndexPath, built.markdown);
  const masterIndexSizeBytes = getFileSizeBytes(masterIndexPath);

  const zonesPath = resolve(stateDir, "radar_zonas_caso.md");
  let matrixOffloadPath: string | undefined;
  let matrixOffloadSizeBytes: number | undefined;
  if (built.matrixOffloadMarkdown !== undefined) {
    writeFileSafeSync(zonesPath, built.matrixOffloadMarkdown);
    matrixOffloadPath = zonesPath;
    matrixOffloadSizeBytes = getFileSizeBytes(zonesPath);
  } else if (existsSync(zonesPath)) {
    rmSync(zonesPath, { force: true });
  }

  const result: BootstrapCaseResult = {
    status: "success",
    caseDir: resolvedCaseDir,
    copiedFiles: [],
    backgroundFiles: [],
    backgroundCopy: { status: "completed", pending_files: 0, total_files: 0 },
    inspectedDocx,
    inspectedPdf,
    ...(inspectedText.length > 0 ? { inspectedText } : {}),
    ingestedFiles: [],
    indice_mestre_path: masterIndexPath,
    ...(masterIndexSizeBytes !== undefined ? { indice_mestre_size_bytes: masterIndexSizeBytes } : {}),
    ...(matrixOffloadPath ? { matrix_offload_path: matrixOffloadPath } : {}),
    ...(matrixOffloadSizeBytes !== undefined ? { matrix_offload_size_bytes: matrixOffloadSizeBytes } : {}),
  };
  Object.defineProperty(result, "indice_mestre_markdown", {
    value: built.markdown,
    enumerable: false,
    configurable: true,
  });
  return result;
}
