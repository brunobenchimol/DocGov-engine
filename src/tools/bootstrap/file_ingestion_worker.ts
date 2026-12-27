import { readFileSync, existsSync, readdirSync, renameSync, statSync } from "node:fs";
import { resolve, relative, extname } from "node:path";
import JSZip from "jszip";
import { isPdfBuffer } from "../../utils/pdf.ts";
import { inspectDocx, compactInspectionResult } from "../inspect.ts";
import { readTransientInspectMarkdown } from "../inspect/markdown_artifacts.ts";
import { getFileSizeBytes, resolveDocumentVolumeTelemetry } from "./bootstrap_metrics.ts";
import type {
  IngestedFileSummary,
  BootstrapCaseResult,
  BootstrapCaseInspectedPdf,
  BootstrapCaseInspectedText,
} from "../../types/index.ts";

export interface InspectCaseInputsParams {
  resolvedCaseDir: string;
  inputsDir: string;
  stateDir: string;
  backgroundFiles: string[];
  ingestedFiles: IngestedFileSummary[];
  includeRadar?: boolean;
}

export interface InspectCaseInputsOutput {
  inspectedDocx: BootstrapCaseResult["inspectedDocx"];
  inspectedPdf: BootstrapCaseInspectedPdf[];
  inspectedText: BootstrapCaseInspectedText[];
  failedInspections: Array<{
    fileName: string;
    type: string;
    error: string;
    size_bytes?: number;
  }>;
  otherFiles: Array<{
    fileName: string;
    extension: string;
    size: number;
    size_bytes?: number;
  }>;
}

export async function inspectCaseInputsDirectory(
  params: InspectCaseInputsParams
): Promise<InspectCaseInputsOutput> {
  const { resolvedCaseDir, inputsDir, stateDir, backgroundFiles, ingestedFiles, includeRadar } = params;
  // 3. Normaliza nomes NFD -> NFC em inputs/ e inspeciona todos os arquivos .docx e .pdf (v1.1.1 / ENG-09)
  const rawInputEntries = readdirSync(inputsDir, { withFileTypes: true }).sort(
    (a, b) => a.name.localeCompare(b.name)
  );
  for (const entry of rawInputEntries) {
    if (!entry.isFile() || entry.name.startsWith("~$")) continue;
    const nfcName = entry.name.normalize("NFC");
    if (entry.name !== nfcName) {
      const oldPath = resolve(inputsDir, entry.name);
      const newPath = resolve(inputsDir, nfcName);
      try {
        if (!existsSync(newPath)) {
          renameSync(oldPath, newPath);
        }
      } catch {
        // Sistemas APFS/HFS+ que tratam NFD/NFC como mesmo inode mantêm o arquivo acessível
      }
    }
  }

  const inputEntries = readdirSync(inputsDir, { withFileTypes: true }).sort(
    (a, b) => a.name.localeCompare(b.name)
  );
  const inspectedDocx: BootstrapCaseResult["inspectedDocx"] = [];
  const inspectedPdf: BootstrapCaseInspectedPdf[] = [];
  const inspectedText: BootstrapCaseInspectedText[] = [];
  const failedInspections: InspectCaseInputsOutput["failedInspections"] = [];
  const otherFiles: InspectCaseInputsOutput["otherFiles"] = [];

  for (const entry of inputEntries) {
    if (!entry.isFile() || entry.name.startsWith("~$")) continue;
    const normalizedEntryName = entry.name.normalize("NFC");
    const entryFullPath = resolve(inputsDir, entry.name);
    const entrySizeBytes = getFileSizeBytes(entryFullPath);

    if (normalizedEntryName.toLowerCase().endsWith(".docx")) {
      try {
        const docxPath = entryFullPath;
        const base = normalizedEntryName.replace(/\.docx$/i, "").normalize("NFC");
        const structurePath = resolve(stateDir, `estrutura_${base}.json`);
        const full = await inspectDocx(docxPath, structurePath, false, { includeRadar });
        const compact = compactInspectionResult(full);
        const transient = readTransientInspectMarkdown(full);
        const telemetry = resolveDocumentVolumeTelemetry({
          transientFullContentMd: transient.fullContentMd,
          transientAuditMd: transient.auditMd,
          fullContentPath: full.full_content_path,
          structuralMapPath: compact.structural_map_path,
        });
        inspectedDocx.push({
          fileName: normalizedEntryName,
          docxPath,
          structurePath,
          ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
          tablesCount: compact.tables.length,
          paragraphsCount: compact.paragraphs.length,
          compactStructure: compact,
          ...(compact.forensic_meta ? { forensic_meta: compact.forensic_meta } : {}),
          ...(compact.template_match ? { template_match: compact.template_match } : {}),
          ...(compact.structural_map_path ? { structural_map_path: compact.structural_map_path } : {}),
          ...(full.dossie_hotspots_path ? { dossie_hotspots_path: full.dossie_hotspots_path } : {}),
          ...(full.full_content_path ? { full_content_path: full.full_content_path } : {}),
          ...telemetry,
        });

        const relStructure = relative(resolvedCaseDir, structurePath).replace(
          /\\/g,
          "/"
        );
        const match = ingestedFiles.find(
          (f) => f.saved_as.normalize("NFC") === normalizedEntryName
        );
        if (match) {
          match.structure_json = relStructure;
          if (entrySizeBytes !== undefined) match.size_bytes = entrySizeBytes;
        }
      } catch (err: any) {
        failedInspections.push({
          fileName: normalizedEntryName,
          type: "docx",
          error: err?.message || "Falha desconhecida na extração de DOCX",
          ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
        });
      }
    } else if (normalizedEntryName.toLowerCase().endsWith(".pdf")) {
      try {
        const pdfPath = entryFullPath;
        const buf = readFileSync(pdfPath);
        if (isPdfBuffer(buf)) {
          const base = normalizedEntryName.replace(/\.pdf$/i, "").normalize("NFC");
          const structurePath = resolve(stateDir, `estrutura_${base}.json`);
          const full = await inspectDocx(pdfPath, structurePath, true, { includeRadar });
          const transient = readTransientInspectMarkdown(full);
          const telemetry = resolveDocumentVolumeTelemetry({
            transientFullContentMd: transient.fullContentMd,
            transientAuditMd: transient.auditMd,
            fullContentPath: full.full_content_path,
            structuralMapPath: full.structural_map_path,
          });
          const activeZonesCount = Object.values(
            full.impugnation_zones || {}
          ).filter((arr) => Array.isArray(arr) && arr.length > 0).length;

          inspectedPdf.push({
            fileName: normalizedEntryName,
            pdfPath,
            structurePath,
            ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
            ...(full.structural_map_path ? { structural_map_path: full.structural_map_path } : {}),
            ...(full.dossie_hotspots_path
              ? { dossie_hotspots_path: full.dossie_hotspots_path }
              : {}),
            ...(full.full_content_path ? { full_content_path: full.full_content_path } : {}),
            ...telemetry,
            ...(full.ocr_applied ? { ocr_applied: true } : {}),
            ...(full.ocr_pages && full.ocr_pages.length > 0 ? { ocr_pages: full.ocr_pages } : {}),
            ...(full.scanned_pages_detected &&
            full.scanned_pages_detected.length > 0
              ? { scanned_pages_detected: full.scanned_pages_detected }
              : {}),
            ...(full.hybrid_scan_pages && full.hybrid_scan_pages.length > 0
              ? { hybrid_scan_pages: full.hybrid_scan_pages }
              : {}),
            ...(full.extracted_images_manifest &&
            full.extracted_images_manifest.length > 0
              ? {
                  assets_extracted_count: full.extracted_images_manifest.length,
                }
              : {}),
            ...(full.forensic_meta ? { forensic_meta: full.forensic_meta } : {}),
            ...(full.impugnation_zones ? { impugnation_zones: full.impugnation_zones } : {}),
            ...(full.page_signals ? { page_signals: full.page_signals } : {}),
            pageCount: full.page_count ?? 0,
            lineCount: full.line_count ?? 0,
            outlineHeadingsCount: full.outline_headings?.length ?? 0,
            activeZonesCount,
          });

          const relStructure = relative(resolvedCaseDir, structurePath).replace(
            /\\/g,
            "/"
          );
          const match = ingestedFiles.find(
            (f) => f.saved_as.normalize("NFC") === normalizedEntryName
          );
          if (match) {
            match.structure_json = relStructure;
            if (entrySizeBytes !== undefined) match.size_bytes = entrySizeBytes;
          }
        } else if (!backgroundFiles.includes(normalizedEntryName) && !backgroundFiles.includes(entry.name)) {
          failedInspections.push({
            fileName: normalizedEntryName,
            type: "pdf",
            error: "Arquivo não contém assinatura válida (%PDF-)",
            ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
          });
        }
      } catch (err: any) {
        failedInspections.push({
          fileName: normalizedEntryName,
          type: "pdf",
          error: err?.message || "Falha desconhecida na extração de PDF",
          ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
        });
      }
    } else if (
      normalizedEntryName.toLowerCase().endsWith(".xlsx") ||
      normalizedEntryName.toLowerCase().endsWith(".xls") ||
      normalizedEntryName.toLowerCase().endsWith(".csv")
    ) {
      const sheetPath = resolve(inputsDir, entry.name);
      let isValidSheet = false;
      if (normalizedEntryName.toLowerCase().endsWith(".csv")) {
        try {
          const content = readFileSync(sheetPath, "utf-8");
          isValidSheet = content.includes(";") || content.includes(",");
        } catch {
          isValidSheet = false;
        }
      } else if (/\.(md|markdown|txt|text)$/i.test(normalizedEntryName)) {
      try {
        const ext = extname(normalizedEntryName);
        const base = normalizedEntryName.slice(0, -ext.length).normalize("NFC");
        const structurePath = resolve(stateDir, `estrutura_${base}.json`);
        const full = await inspectDocx(entryFullPath, structurePath, false, { includeRadar });
        const transient = readTransientInspectMarkdown(full);
        const telemetry = resolveDocumentVolumeTelemetry({
          transientFullContentMd: transient.fullContentMd,
          transientAuditMd: transient.auditMd,
          fullContentPath: full.full_content_path,
          structuralMapPath: full.structural_map_path,
        });
        const activeZonesCount = Object.values(
          full.impugnation_zones || {}
        ).filter((arr) => Array.isArray(arr) && arr.length > 0).length;
        const isMd = /\.(md|markdown)$/i.test(normalizedEntryName);
        inspectedText.push({
          fileName: normalizedEntryName,
          filePath: entryFullPath,
          structurePath,
          ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
          format: isMd ? "markdown" : "plain_text",
          lineCount: full.line_count ?? full.paragraphs.length,
          outlineHeadingsCount: full.outline_headings?.length ?? 0,
          activeZonesCount,
          ...(full.structural_map_path ? { structural_map_path: full.structural_map_path } : {}),
          ...(full.dossie_hotspots_path ? { dossie_hotspots_path: full.dossie_hotspots_path } : {}),
          ...(full.full_content_path ? { full_content_path: full.full_content_path } : {}),
          ...telemetry,
          ...(full.forensic_meta ? { forensic_meta: full.forensic_meta } : {}),
          ...(full.impugnation_zones ? { impugnation_zones: full.impugnation_zones } : {}),
          ...(full.page_signals ? { page_signals: full.page_signals } : {}),
        });
        const relStructure = relative(resolvedCaseDir, structurePath).replace(/\\/g, "/");
        const match = ingestedFiles.find(
          (f) => f.saved_as.normalize("NFC") === normalizedEntryName
        );
        if (match) {
          match.structure_json = relStructure;
          if (entrySizeBytes !== undefined) match.size_bytes = entrySizeBytes;
        }
      } catch (err: any) {
        failedInspections.push({
          fileName: normalizedEntryName,
          type: extname(normalizedEntryName).toLowerCase().replace(/^\./, "") || "txt",
          error: err?.message || "Falha na inspeção de texto/markdown",
          ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
        });
      }
    } else {
        try {
          const buf = readFileSync(sheetPath);
          if (buf.length > 30 && buf[0] === 0x50 && buf[1] === 0x4b) {
            const zip = await JSZip.loadAsync(buf);
            isValidSheet = Boolean(
              zip.file("xl/workbook.xml") ||
              Object.keys(zip.files).some((k) => k.startsWith("xl/"))
            );
          }
        } catch {
          isValidSheet = false;
        }
      }

      if (isValidSheet) {
        try {
          const ext = extname(normalizedEntryName);
          const base = normalizedEntryName.slice(0, -ext.length).normalize("NFC");
          const structurePath = resolve(stateDir, `estrutura_${base}.json`);
          const full = await inspectDocx(sheetPath, structurePath, false, { includeRadar });
          const compact = compactInspectionResult(full);
          const transient = readTransientInspectMarkdown(full);
          const telemetry = resolveDocumentVolumeTelemetry({
            transientFullContentMd: transient.fullContentMd,
            transientAuditMd: transient.auditMd,
            fullContentPath: full.full_content_path,
            structuralMapPath: compact.structural_map_path,
          });
          inspectedDocx.push({
            fileName: normalizedEntryName,
            docxPath: sheetPath,
            structurePath,
            ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
            tablesCount: compact.tables.length,
            paragraphsCount: full.line_count ?? 0,
            compactStructure: compact,
            ...(full.forensic_meta ? { forensic_meta: full.forensic_meta } : {}),
            ...(compact.structural_map_path ? { structural_map_path: compact.structural_map_path } : {}),
            ...(full.dossie_hotspots_path ? { dossie_hotspots_path: full.dossie_hotspots_path } : {}),
            ...(full.full_content_path ? { full_content_path: full.full_content_path } : {}),
            ...telemetry,
          });

          const relStructure = relative(resolvedCaseDir, structurePath).replace(
            /\\/g,
            "/"
          );
          const match = ingestedFiles.find(
            (f) => f.saved_as.normalize("NFC") === normalizedEntryName
          );
          if (match) {
            match.structure_json = relStructure;
            if (entrySizeBytes !== undefined) match.size_bytes = entrySizeBytes;
          }
        } catch (err: any) {
          failedInspections.push({
            fileName: normalizedEntryName,
            type: extname(normalizedEntryName).toLowerCase().replace(/^\./, ""),
            error: err?.message || "Falha na inspeção de planilha",
            ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
          });
        }
      } else if (/\.(md|markdown|txt|text)$/i.test(normalizedEntryName)) {
      try {
        const ext = extname(normalizedEntryName);
        const base = normalizedEntryName.slice(0, -ext.length).normalize("NFC");
        const structurePath = resolve(stateDir, `estrutura_${base}.json`);
        const full = await inspectDocx(entryFullPath, structurePath, false, { includeRadar });
        const transient = readTransientInspectMarkdown(full);
        const telemetry = resolveDocumentVolumeTelemetry({
          transientFullContentMd: transient.fullContentMd,
          transientAuditMd: transient.auditMd,
          fullContentPath: full.full_content_path,
          structuralMapPath: full.structural_map_path,
        });
        const activeZonesCount = Object.values(
          full.impugnation_zones || {}
        ).filter((arr) => Array.isArray(arr) && arr.length > 0).length;
        const isMd = /\.(md|markdown)$/i.test(normalizedEntryName);
        inspectedText.push({
          fileName: normalizedEntryName,
          filePath: entryFullPath,
          structurePath,
          ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
          format: isMd ? "markdown" : "plain_text",
          lineCount: full.line_count ?? full.paragraphs.length,
          outlineHeadingsCount: full.outline_headings?.length ?? 0,
          activeZonesCount,
          ...(full.structural_map_path ? { structural_map_path: full.structural_map_path } : {}),
          ...(full.dossie_hotspots_path ? { dossie_hotspots_path: full.dossie_hotspots_path } : {}),
          ...(full.full_content_path ? { full_content_path: full.full_content_path } : {}),
          ...telemetry,
          ...(full.forensic_meta ? { forensic_meta: full.forensic_meta } : {}),
          ...(full.impugnation_zones ? { impugnation_zones: full.impugnation_zones } : {}),
          ...(full.page_signals ? { page_signals: full.page_signals } : {}),
        });
        const relStructure = relative(resolvedCaseDir, structurePath).replace(/\\/g, "/");
        const match = ingestedFiles.find(
          (f) => f.saved_as.normalize("NFC") === normalizedEntryName
        );
        if (match) {
          match.structure_json = relStructure;
          if (entrySizeBytes !== undefined) match.size_bytes = entrySizeBytes;
        }
      } catch (err: any) {
        failedInspections.push({
          fileName: normalizedEntryName,
          type: extname(normalizedEntryName).toLowerCase().replace(/^\./, "") || "txt",
          error: err?.message || "Falha na inspeção de texto/markdown",
          ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
        });
      }
    } else {
        try {
          const stats = statSync(sheetPath);
          otherFiles.push({
            fileName: entry.name,
            extension: extname(entry.name).toLowerCase().replace(/^\./, "") || "anexo",
            size: stats.size,
            size_bytes: stats.size,
          });
        } catch {
          // Ignora falha de stat
        }
      }
    } else if (/\.(md|markdown|txt|text)$/i.test(normalizedEntryName)) {
      try {
        const ext = extname(normalizedEntryName);
        const base = normalizedEntryName.slice(0, -ext.length).normalize("NFC");
        const structurePath = resolve(stateDir, `estrutura_${base}.json`);
        const full = await inspectDocx(entryFullPath, structurePath, false, { includeRadar });
        const transient = readTransientInspectMarkdown(full);
        const telemetry = resolveDocumentVolumeTelemetry({
          transientFullContentMd: transient.fullContentMd,
          transientAuditMd: transient.auditMd,
          fullContentPath: full.full_content_path,
          structuralMapPath: full.structural_map_path,
        });
        const activeZonesCount = Object.values(
          full.impugnation_zones || {}
        ).filter((arr) => Array.isArray(arr) && arr.length > 0).length;
        const isMd = /\.(md|markdown)$/i.test(normalizedEntryName);
        inspectedText.push({
          fileName: normalizedEntryName,
          filePath: entryFullPath,
          structurePath,
          ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
          format: isMd ? "markdown" : "plain_text",
          lineCount: full.line_count ?? full.paragraphs.length,
          outlineHeadingsCount: full.outline_headings?.length ?? 0,
          activeZonesCount,
          ...(full.structural_map_path ? { structural_map_path: full.structural_map_path } : {}),
          ...(full.dossie_hotspots_path ? { dossie_hotspots_path: full.dossie_hotspots_path } : {}),
          ...(full.full_content_path ? { full_content_path: full.full_content_path } : {}),
          ...telemetry,
          ...(full.forensic_meta ? { forensic_meta: full.forensic_meta } : {}),
          ...(full.impugnation_zones ? { impugnation_zones: full.impugnation_zones } : {}),
          ...(full.page_signals ? { page_signals: full.page_signals } : {}),
        });
        const relStructure = relative(resolvedCaseDir, structurePath).replace(/\\/g, "/");
        const match = ingestedFiles.find(
          (f) => f.saved_as.normalize("NFC") === normalizedEntryName
        );
        if (match) {
          match.structure_json = relStructure;
          if (entrySizeBytes !== undefined) match.size_bytes = entrySizeBytes;
        }
      } catch (err: any) {
        failedInspections.push({
          fileName: normalizedEntryName,
          type: extname(normalizedEntryName).toLowerCase().replace(/^\./, "") || "txt",
          error: err?.message || "Falha na inspeção de texto/markdown",
          ...(entrySizeBytes !== undefined ? { size_bytes: entrySizeBytes } : {}),
        });
      }
    } else {
      // Outros formatos (textos, imagens, metadados)
      try {
        const otherPath = resolve(inputsDir, entry.name);
        const stats = statSync(otherPath);
        otherFiles.push({
          fileName: entry.name,
          extension: extname(entry.name).toLowerCase().replace(/^\./, "") || "anexo",
          size: stats.size,
          size_bytes: stats.size,
        });
      } catch {
        // Ignora falha de stat
      }
    }
  }


  return { inspectedDocx, inspectedPdf, inspectedText, failedInspections, otherFiles };
}
