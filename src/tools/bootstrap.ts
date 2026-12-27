import {
  readFileSync,
  existsSync,
  mkdirSync,
  copyFileSync,
  readdirSync,
} from "node:fs";
import { resolve, relative, extname, join } from "node:path";
import { spawn } from "node:child_process";
import {
  detectFileExtensionFromBuffer,
  resolveTargetFileName,
} from "../utils/naming.ts";
import { isPdfBuffer } from "../utils/pdf.ts";
import { detectFileType } from "../utils/archives.ts";
import { resolveSelfBinaryPath } from "../core/updater.ts";
import { assertDocGovCaseScope } from "../utils/paths.ts";
import { writeFileSafeSync } from "../utils/fs_safe_io.ts";
import type {
  BackgroundCopyFileItem,
  BackgroundCopyInfo,
  IngestedFileSummary,
  BootstrapCaseOptions,
  BootstrapCaseResult,
  UnpackedArchiveSummary,
} from "../types/index.ts";
import {
  activeBackgroundCopies,
  unpackAndIngestArchive,
  executeBackgroundCopyTask,
  organizeRootFilesAndUnpackInputs,
} from "./bootstrap/archive_and_bg_copy.ts";
import { inspectCaseInputsDirectory } from "./bootstrap/file_ingestion_worker.ts";
import {
  type MasterIndexEntry,
  generateCaseMasterIndexMarkdown,
  generateCaseMasterIndexWithOffload,
} from "./bootstrap/master_index_renderer.ts";
import {
  collectStateArtifactSizes,
  getFileSizeBytes,
} from "./bootstrap/bootstrap_metrics.ts";

export {
  activeBackgroundCopies,
  executeBackgroundCopyTask,
  waitForBackgroundCopy,
} from "./bootstrap/archive_and_bg_copy.ts";
export {
  type MasterIndexEntry,
  generateCaseMasterIndexMarkdown,
  generateCaseMasterIndexWithOffload,
  formatBootstrapCaseSyntheticResult,
  buildBootstrapCaseHybridEnvelope,
} from "./bootstrap/master_index_renderer.ts";
export async function bootstrapCase(
  caseDir: string,
  uploadsDir?: string,
  options: BootstrapCaseOptions = {}
): Promise<BootstrapCaseResult> {
  const resolvedCaseDir = resolve(caseDir);
  assertDocGovCaseScope(resolvedCaseDir, "bootstrap_case");

  const isGitRepoRoot = existsSync(join(resolvedCaseDir, ".git"));
  const hasSourceCodeMarkers =
    existsSync(join(resolvedCaseDir, "core", "skills")) ||
    (existsSync(join(resolvedCaseDir, "src", "index.ts")) &&
      existsSync(join(resolvedCaseDir, "package.json")));

  if (isGitRepoRoot || hasSourceCodeMarkers) {
    throw new Error(
      `Tentativa de inicializar caso na raiz de repositório de desenvolvimento abortada por segurança: '${resolvedCaseDir}' contém marcadores de código-fonte/repositório Git (.git, core/skills). O 'caseDir' deve apontar para uma pasta de caso específica (ex.: 'cases/<nome_do_caso>').`
    );
  }
  const inputsDir = resolve(resolvedCaseDir, "inputs");
  const stateDir = resolve(resolvedCaseDir, "state");
  const templatesDir = resolve(resolvedCaseDir, "templates");
  const outputDir = resolve(resolvedCaseDir, "output");

  mkdirSync(inputsDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  mkdirSync(templatesDir, { recursive: true });
  mkdirSync(outputDir, { recursive: true });

  const copiedFiles: string[] = [];
  const backgroundFiles: string[] = [];
  const ingestedFiles: IngestedFileSummary[] = [];
  const unpackedArchives: UnpackedArchiveSummary[] = [];
  const bgItems: BackgroundCopyFileItem[] = [];
  let inProcessCopyStatus: "completed" | "partial_error" | undefined;
  const bgCopyWasCompleted = () => inProcessCopyStatus !== undefined;
  const bgCopyWasPartialError = () => inProcessCopyStatus === "partial_error";

  const NON_ARCHIVE_EXTENSIONS = new Set([
    ".docx",
    ".pdf",
    ".xlsx",
    ".xls",
    ".csv",
    ".txt",
    ".odt",
    ".rtf",
    ".doc",
    ".md",
  ]);

  const resolvedUploadsDir =
    uploadsDir && existsSync(uploadsDir) ? resolve(uploadsDir) : null;
  const uploadsIsSameAsCase = resolvedUploadsDir === resolvedCaseDir;

  if (resolvedUploadsDir && !uploadsIsSameAsCase) {
    const entries = readdirSync(resolvedUploadsDir, {
      withFileTypes: true,
    }).sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.isFile() && !entry.name.startsWith("~$")) {
        const srcPath = resolve(resolvedUploadsDir, entry.name);
        const buf = readFileSync(srcPath);

        const isCandidateArchive = !NON_ARCHIVE_EXTENSIONS.has(
          extname(entry.name).toLowerCase()
        );
        if (isCandidateArchive) {
          const fileType = await detectFileType(buf, entry.name);
          if (fileType.type === "unsupported_archive") {
            throw new Error(
              `Formato compactado proprietário (.7z/.rar) detectado em '${entry.name}'. Este formato não é suportado nativamente. Utilize arquivos padrão .zip, .tar ou .tar.gz para extração automática.`
            );
          }
          if (fileType.isArchive) {
            await unpackAndIngestArchive(
              entry.name,
              buf,
              fileType.type as "zip" | "tar" | "tar.gz",
              inputsDir,
              options,
              copiedFiles,
              backgroundFiles,
              ingestedFiles,
              unpackedArchives
            );
            continue;
          }
        }

        const resolved = await resolveTargetFileName(
          entry.name,
          buf,
          options.fileRenameMap
        );

        let finalTarget = resolved.targetFileName;
        let counter = 1;
        const usedNames = new Set([
          ...copiedFiles,
          ...bgItems.map((b) => b.target),
        ]);
        while (usedNames.has(finalTarget)) {
          const ext = extname(finalTarget);
          const stem = ext ? finalTarget.slice(0, -ext.length) : finalTarget;
          finalTarget = `${stem}_${counter}${ext}`;
          counter++;
        }

        const isDocx =
          finalTarget.toLowerCase().endsWith(".docx") ||
          detectFileExtensionFromBuffer(buf) === ".docx";

        if (isDocx) {
          const destPath = resolve(inputsDir, finalTarget);
          copyFileSync(srcPath, destPath);
          copiedFiles.push(finalTarget);
          ingestedFiles.push({
            original_name: entry.name,
            saved_as: finalTarget,
            detected_type: resolved.detectedType,
          });
        } else {
          bgItems.push({
            source: entry.name,
            target: finalTarget,
          });
          backgroundFiles.push(finalTarget);
          ingestedFiles.push({
            original_name: entry.name,
            saved_as: finalTarget,
            detected_type: resolved.detectedType,
          });
        }
      }
    }

    // 2. Cópia de PDFs e anexos (detachedCli preserva cópia em 2º plano; fluxo MCP copia 1 única vez sem reescritas N+1)
    let inProcessCopyStatus: "completed" | "partial_error" | undefined;
    if (bgItems.length > 0) {
      if (options.detachedCli) {
        // Pré-cópia de PDFs válidos para inspeção imediata no fluxo detachedCli
        for (const item of bgItems) {
          const src = resolve(resolvedUploadsDir, item.source);
          const dest = resolve(inputsDir, item.target);
          try {
            if (existsSync(src) && !existsSync(dest)) {
              const buf = readFileSync(src);
              if (isPdfBuffer(buf)) copyFileSync(src, dest);
            }
          } catch {
            // Segue fluxo normal da salvaguarda
          }
        }
        try {
          const binPath = resolveSelfBinaryPath();
          const child = spawn(
            binPath,
            ["--internal-bg-copy", "--source", resolvedUploadsDir, "--dest", inputsDir, "--state", stateDir, "--files", JSON.stringify(bgItems)],
            { detached: true, stdio: "ignore", windowsHide: true }
          );
          child.unref();
        } catch {
          const bgPromise = executeBackgroundCopyTask(resolvedUploadsDir, inputsDir, stateDir, bgItems, { singleStatusWrite: true }).then((r) => {
            inProcessCopyStatus = r.status;
          }).finally(() => {
            activeBackgroundCopies.delete(resolvedCaseDir);
          });
          activeBackgroundCopies.set(resolvedCaseDir, bgPromise);
          await bgPromise;
        }
      } else {
        const bgPromise = executeBackgroundCopyTask(resolvedUploadsDir, inputsDir, stateDir, bgItems, { singleStatusWrite: true }).then((r) => {
          inProcessCopyStatus = r.status;
        }).finally(() => {
          activeBackgroundCopies.delete(resolvedCaseDir);
        });
        activeBackgroundCopies.set(resolvedCaseDir, bgPromise);
        await bgPromise;
      }
    }
  }

  await organizeRootFilesAndUnpackInputs({
    resolvedCaseDir,
    inputsDir,
    options,
    NON_ARCHIVE_EXTENSIONS,
    copiedFiles,
    backgroundFiles,
    ingestedFiles,
    unpackedArchives,
  });

  const { inspectedDocx, inspectedPdf, failedInspections, otherFiles } =
    await inspectCaseInputsDirectory({
      resolvedCaseDir,
      inputsDir,
      stateDir,
      backgroundFiles,
      ingestedFiles,
      includeRadar: options.includeRadar,
    });

  const resolvedBgStatus: BackgroundCopyInfo["status"] =
    backgroundFiles.length === 0
      ? "idle"
      : options.detachedCli && !bgCopyWasCompleted()
      ? "started"
      : bgCopyWasPartialError()
      ? "partial_error"
      : "completed";
  const bgCopyInfo: BackgroundCopyInfo = {
    status: resolvedBgStatus,
    totalFiles: backgroundFiles.length,
    files: backgroundFiles,
    message:
      resolvedBgStatus === "idle"
        ? "Nenhum arquivo pesado pendente de cópia em segundo plano."
        : resolvedBgStatus === "started"
        ? `Salvaguarda de ${backgroundFiles.length} arquivo(s) volumoso(s) (.pdf e anexos) iniciada em segundo plano para inputs/. Acompanhe em state/salvaguarda_status.json.`
        : resolvedBgStatus === "partial_error"
        ? `Salvaguarda concluída com falha parcial em state/salvaguarda_status.json.`
        : `Salvaguarda de ${backgroundFiles.length} arquivo(s) concluída em state/salvaguarda_status.json.`,
  };

  // 4. Consolidação do Índice Cartográfico Unificado do Caso (state/indice_mestre_caso.md v0.9.0 / v1.1.1)
  const masterIndexEntries: MasterIndexEntry[] = [];

  for (const docx of inspectedDocx) {
    const relStructure = relative(resolvedCaseDir, docx.structurePath).replace(
      /\\/g,
      "/"
    );
    const relAudit = docx.structural_map_path
      ? relative(resolvedCaseDir, docx.structural_map_path).replace(/\\/g, "/")
      : undefined;
    const activeCount = Object.values(
      docx.compactStructure.impugnation_zones || {}
    ).filter((arr) => Array.isArray(arr) && arr.length > 0).length;

    const isSpreadsheet =
      docx.fileName.toLowerCase().endsWith(".xlsx") ||
      docx.fileName.toLowerCase().endsWith(".xls") ||
      docx.fileName.toLowerCase().endsWith(".csv");
    const docType = isSpreadsheet
      ? (docx.fileName.toLowerCase().endsWith(".csv") ? "csv" : "xlsx")
      : "docx";
    const volumeSummary = isSpreadsheet
      ? `${docx.tablesCount} aba(s)/tabela(s), ${docx.paragraphsCount} linha(s) de dados`
      : `${docx.paragraphsCount} parágrafo(s), ${docx.tablesCount} tabela(s)`;

    const relDossie = docx.dossie_hotspots_path
      ? relative(resolvedCaseDir, docx.dossie_hotspots_path).replace(/\\/g, "/")
      : undefined;
    const relFullContent = docx.full_content_path
      ? relative(resolvedCaseDir, docx.full_content_path).replace(/\\/g, "/")
      : undefined;
    const stateSizes = collectStateArtifactSizes({
      structurePath: docx.structurePath,
      structuralMapPath: docx.structural_map_path,
      dossieHotspotsPath: docx.dossie_hotspots_path,
      fullContentPath: docx.full_content_path,
    });
    masterIndexEntries.push({
      fileName: docx.fileName,
      type: docType,
      status: "inspected",
      sizeBytes: docx.size_bytes,
      volumeSummary,
      structureRelPath: relStructure,
      structuralMapRelPath: relAudit,
      dossieRelPath: relDossie,
      fullContentRelPath: relFullContent,
      stateArtifactSizes: stateSizes,
      activeZonesCount: activeCount,
      forensicMeta: docx.forensic_meta ?? docx.compactStructure.forensic_meta,
      impugnationZones: docx.compactStructure.impugnation_zones || {},
      pageSignals: docx.compactStructure.page_signals || [],
    });
  }

  for (const pdf of inspectedPdf) {
    const relStructure = relative(resolvedCaseDir, pdf.structurePath).replace(/\\/g, "/");
    const relAudit = pdf.structural_map_path
      ? relative(resolvedCaseDir, pdf.structural_map_path).replace(/\\/g, "/")
      : undefined;
    const relDossie = pdf.dossie_hotspots_path
      ? relative(resolvedCaseDir, pdf.dossie_hotspots_path).replace(/\\/g, "/")
      : undefined;
    const relFullContent = pdf.full_content_path
      ? relative(resolvedCaseDir, pdf.full_content_path).replace(/\\/g, "/")
      : undefined;
    const stateSizes = collectStateArtifactSizes({
      structurePath: pdf.structurePath,
      structuralMapPath: pdf.structural_map_path,
      dossieHotspotsPath: pdf.dossie_hotspots_path,
      fullContentPath: pdf.full_content_path,
    });

    masterIndexEntries.push({
      fileName: pdf.fileName,
      type: "pdf",
      status: "inspected",
      sizeBytes: pdf.size_bytes,
      volumeSummary: `${pdf.pageCount} página(s), ${pdf.lineCount} linha(s)`,
      structureRelPath: relStructure,
      structuralMapRelPath: relAudit,
      dossieRelPath: relDossie,
      fullContentRelPath: relFullContent,
      stateArtifactSizes: stateSizes,
      activeZonesCount: pdf.activeZonesCount,
      scannedPages: pdf.scanned_pages_detected,
      hybridScanPages: pdf.hybrid_scan_pages,
      assetsExtractedCount: pdf.assets_extracted_count,
      forensicMeta: pdf.forensic_meta,
      impugnationZones: pdf.impugnation_zones || {},
      pageSignals: pdf.page_signals || [],
    });
  }

  for (const failed of failedInspections) {
    masterIndexEntries.push({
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

  for (const other of otherFiles) {
    const sizeKb = (other.size / 1024).toFixed(1);
    masterIndexEntries.push({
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

  let masterIndexPath: string | undefined;
  let masterIndexSizeBytes: number | undefined;
  let masterIndexMarkdown: string | undefined;
  let matrixOffloadPath: string | undefined;
  let matrixOffloadSizeBytes: number | undefined;
  if (masterIndexEntries.length > 0 || unpackedArchives.length > 0) {
    masterIndexPath = resolve(stateDir, "indice_mestre_caso.md");
    const built = generateCaseMasterIndexWithOffload(
      resolvedCaseDir,
      masterIndexEntries,
      unpackedArchives,
      { includeRadar: options.includeRadar }
    );
    masterIndexMarkdown = built.markdown;
    writeFileSafeSync(masterIndexPath, masterIndexMarkdown);
    masterIndexSizeBytes = getFileSizeBytes(masterIndexPath);
    if (built.matrixOffloadMarkdown !== undefined) {
      matrixOffloadPath = resolve(stateDir, "matriz_zonas_caso.md");
      writeFileSafeSync(matrixOffloadPath, built.matrixOffloadMarkdown);
      matrixOffloadSizeBytes = getFileSizeBytes(matrixOffloadPath);
    }
  }

  const bootstrapRes: BootstrapCaseResult = {
    status: "success",
    caseDir: resolvedCaseDir,
    copiedFiles,
    backgroundFiles,
    backgroundCopy: bgCopyInfo,
    inspectedDocx,
    inspectedPdf,
    ingestedFiles,
    ...(unpackedArchives.length > 0 ? { unpacked_archives: unpackedArchives } : {}),
    ...(failedInspections.length > 0 ? { failed_inspections: failedInspections } : {}),
    ...(otherFiles.length > 0 ? { other_files: otherFiles } : {}),
    ...(masterIndexPath ? { indice_mestre_path: masterIndexPath } : {}),
    ...(masterIndexSizeBytes !== undefined ? { indice_mestre_size_bytes: masterIndexSizeBytes } : {}),
    ...(matrixOffloadPath ? { matrix_offload_path: matrixOffloadPath } : {}),
    ...(matrixOffloadSizeBytes !== undefined ? { matrix_offload_size_bytes: matrixOffloadSizeBytes } : {}),
  };
  if (masterIndexMarkdown !== undefined) {
    Object.defineProperty(bootstrapRes, "indice_mestre_markdown", {
      value: masterIndexMarkdown,
      enumerable: false,
      configurable: true,
    });
  }
  return bootstrapRes;
}
