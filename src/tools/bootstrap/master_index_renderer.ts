import { relative, basename } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { renderForensicInventorySectionMarkdown } from "../../utils/pdf/forensic_cross_audit.ts";
import { VERSION } from "../../constants/index.ts";
import {
  buildMasterIndexTotalsRow,
  buildZoneMatrixSections,
  compactSequentialPageSignals,
  enforceMasterIndexByteCap,
  formatMasterIndexVolumeCell,
  renderUnpackedArchivesSection,
} from "./master_index_sections.ts";
import {
  formatBytesCompact,
  type StateArtifactSizeMap,
} from "./bootstrap_metrics.ts";
import { DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES } from "../../config/mcp_limits.ts";
import {
  buildHybridMcpEnvelope,
  buildSummaryMcpEnvelope,
  type BuiltMcpEnvelope,
} from "../../utils/mcp_hybrid_output.ts";
import type {
  BootstrapCaseResult,
  BootstrapCaseSyntheticResult,
  DocumentForensicMeta,
  UnpackedArchiveSummary,
} from "../../types/index.ts";
export interface MasterIndexEntry {
  fileName: string;
  type: string;
  status?: "inspected" | "error" | "attachment";
  sizeBytes?: number;
  errorMessage?: string;
  volumeSummary: string;
  structureRelPath?: string;
  structuralMapRelPath?: string;
  dossieRelPath?: string;
  fullContentRelPath?: string;
  stateArtifactSizes?: StateArtifactSizeMap;
  activeZonesCount: number;
  pageCount?: number;
  fullContentLineCount?: number;
  estTokens?: number;
  estTokensMidia?: number;
  estTokensTotal?: number;
  ocrApplied?: boolean;
  ocrPages?: number[];
  scannedPages?: number[];
  hybridScanPages?: number[];
  assetsExtractedCount?: number;
  forensicMeta?: DocumentForensicMeta;
  impugnationZones: Record<
    string,
    Array<{ coord: string; keyword: string; snippet: string; section?: string }>
  >;
  pageSignals: Array<{
    page?: number;
    coord_range: string;
    signal_type: string;
    matched_terms: string[];
  }>;
}

export function generateCaseMasterIndexWithOffload(
  caseDir: string,
  entries: MasterIndexEntry[],
  unpackedArchives?: UnpackedArchiveSummary[],
  options?: { includeRadar?: boolean }
): {
  markdown: string;
  totalZoneHits: number;
  matrixOffloadMarkdown?: string;
} {
  const includeRadar = options?.includeRadar !== false;
  const caseName = basename(caseDir);
  const lines: string[] = [];
  const sortedEntries = entries.slice().sort((a, b) => a.fileName.localeCompare(b.fileName));

  lines.push(`# 🗺️ Índice Mestre Cartográfico do Processo: ${caseName}`);
  lines.push(
    `> Documento consolidado gerado por docgov-engine v${VERSION} (${sortedEntries.length} arquivo(s) mapeado(s)).`
  );
  lines.push(
    includeRadar
      ? `> Consolidação do inventário probatório e mapa cruzado das 14 Zonas de Impugnação (Z1 a Z14) entre todos os documentos de inputs/.`
      : `> Consolidação do inventário estrutural e probatório dos documentos de inputs/ (Radar Z1..Z14 omitido por includeRadar: false).`
  );
  lines.push("");
  lines.push(`> **Guia dos artefatos em \`state/\`:**`);
  lines.push(`> - \`estrutura_<stem>.json\`: árvore JSON estruturada (parágrafos, tabelas, âncoras, metadados forenses).`);
  lines.push(`> - \`mapa_estrutural_<stem>.md\`: espelho linear em Markdown com índice panorâmico e marcos \`MD:L<n>\` (teto \`18 KB\`).`);
  lines.push(`> - \`conteudo_integral_<stem>.md\`: texto integral gerado em *split* quando \`mapa_estrutural\` excede \`18 KB\`.`);
  lines.push(`> - \`dossie_hotspots_<stem>.md\`: recortes \`Z1..Z14\` com janelas \`±12L\` (omitido se \`--no-radar\`); \`matriz_zonas_caso.md\`: *offload* da Tabela 2 quando \`> 40\` hits.`);
  lines.push("");

  // 1. Inventário Geral do Caso
  lines.push("## 1. Inventário de Documentos do Processo");
  lines.push("");
  lines.push(
    "| Arquivo | Tipo | Tamanho (`size_bytes`) | Volume | Estrutura JSON | Mapa Estrutural | Dossiê de Hotspots | Conteúdo Integral | Zonas Ativas |"
  );
  lines.push(
    "| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :---: |"
  );

  for (const entry of sortedEntries) {
    const scannedBadge =
      entry.scannedPages && entry.scannedPages.length > 0
        ? ` <br>⚠️ **Escaneado (Pág ${entry.scannedPages.join(", ")})**`
        : "";
    const sSizes = entry.stateArtifactSizes;
    const fmtArtifact = (rel?: string, sz?: number) =>
      rel ? `\`${rel}\`${sz !== undefined ? ` (${sz} B)` : ""}` : "-";

    let structCol = "-";
    let activeZonesCol = includeRadar ? `**${entry.activeZonesCount} / 14**` : "-";

    if (entry.status === "error") {
      structCol = `⚠️ **Falha de leitura:** ${entry.errorMessage || "Erro na extração"}`;
      activeZonesCol = "⚠️ Falha";
    } else if (entry.status === "attachment") {
      structCol = `📊 *Anexo de dados (não inspecionado)*`;
      activeZonesCol = "-";
    } else if (entry.structureRelPath) {
      structCol = fmtArtifact(entry.structureRelPath, sSizes?.structureSizeBytes);
    }

    const auditLink = fmtArtifact(entry.structuralMapRelPath, sSizes?.structuralMapSizeBytes);
    const dossieLink = includeRadar
      ? fmtArtifact(entry.dossieRelPath, sSizes?.dossieHotspotsSizeBytes)
      : "-";
    const fullLink = fmtArtifact(entry.fullContentRelPath, sSizes?.fullContentSizeBytes);
    const sizeCell = formatBytesCompact(entry.sizeBytes);

    const volumeCell = formatMasterIndexVolumeCell(entry);
    lines.push(
      `| **${entry.fileName}**${scannedBadge} | \`.${entry.type}\` | ${sizeCell} | ${volumeCell} | ${structCol} | ${auditLink} | ${dossieLink} | ${fullLink} | ${activeZonesCol} |`
    );
  }
  lines.push(buildMasterIndexTotalsRow(sortedEntries));
  lines.push("");

  lines.push(
    ...renderForensicInventorySectionMarkdown(
      sortedEntries.map((e) => ({
        fileName: e.fileName,
        forensicMeta: e.forensicMeta,
        assetsExtractedCount: e.assetsExtractedCount,
        hybridScanPages: e.hybridScanPages,
      }))
    )
  );

  if (unpackedArchives && unpackedArchives.length > 0) {
    lines.push(...renderUnpackedArchivesSection(unpackedArchives));
  }

  // 2. Matriz Cruzada das 14 Zonas de Impugnação (omitida quando includeRadar: false; offload se > 40 hits)
  const matrix = includeRadar
    ? buildZoneMatrixSections(entries)
    : { compactLines: [] as string[], totalZoneHits: 0, offloadMarkdown: undefined };
  if (includeRadar) {
    lines.push(...matrix.compactLines);
  }

  // 3. Alertas Globais e Sinais de Alta Densidade
  lines.push(
    "## 3. Alertas Globais e Sinais de Alta Densidade Técnica/Orçamentária"
  );
  lines.push("");

  // 3.1 Páginas Escaneadas
  const docsWithScanned = entries.filter(
    (e) => e.scannedPages && e.scannedPages.length > 0
  );
  lines.push("### 3.1. Alerta de Páginas Escaneadas (Scanned PDF Trap)");
  if (docsWithScanned.length === 0) {
    lines.push(
      "- *(Nenhuma página escaneada detectada no processo — 100% dos documentos possuem camada de texto pesquisável)*"
    );
  } else {
    for (const d of docsWithScanned) {
      lines.push(
        `- ⚠️ **${d.fileName}**: Página(s) **${d.scannedPages!.join(
          ", "
        )}** escaneada(s) como imagem sem camada de texto.`
      );
    }
  }
  lines.push("");

  // 3.2 Sinais de Alta Densidade (faixas contíguas PAG_xxx–PAG_yyy)
  const docsWithSignals = entries.filter((e) => e.pageSignals.length > 0);
  lines.push(
    "### 3.2. Sinais de Alta Densidade (Planilhas de Itens / Especificações Técnicas)"
  );
  if (docsWithSignals.length === 0) {
    lines.push(
      "- *(Sem sinais de alta densidade orçamentária ou técnica identificados)*"
    );
  } else {
    for (const d of docsWithSignals) {
      lines.push(`- **${d.fileName}**:`);
      lines.push(...compactSequentialPageSignals(d.pageSignals));
    }
  }
  lines.push("");

  const markdown = enforceMasterIndexByteCap(lines.join("\n").trim() + "\n");
  return {
    markdown,
    totalZoneHits: matrix.totalZoneHits,
    matrixOffloadMarkdown: matrix.offloadMarkdown,
  };
}

export function generateCaseMasterIndexMarkdown(
  caseDir: string,
  entries: MasterIndexEntry[],
  unpackedArchives?: UnpackedArchiveSummary[],
  options?: { includeRadar?: boolean }
): string {
  return generateCaseMasterIndexWithOffload(caseDir, entries, unpackedArchives, options).markdown;
}

export function formatBootstrapCaseSyntheticResult(
  res: BootstrapCaseResult,
  userCaseDir?: string
): BootstrapCaseSyntheticResult {
  const hasIngested = !!(res.ingestedFiles && res.ingestedFiles.length > 0);
  const docxLimit = res.ingestedFiles && res.ingestedFiles.length > 2 ? 0 : 1;
  const hasPdfInspected = !!(res.inspectedPdf && res.inspectedPdf.length > 0);
  const pdfLimit = hasIngested ? 0 : 1;
  const hasTextInspected = !!(res.inspectedText && res.inspectedText.length > 0);
  const textLimit = hasIngested ? 0 : 1;
  const relMasterIndex = res.indice_mestre_path
    ? relative(res.caseDir, res.indice_mestre_path).replace(/\\/g, "/")
    : undefined;
  const relMatrixOffload = res.matrix_offload_path
    ? relative(res.caseDir, res.matrix_offload_path).replace(/\\/g, "/")
    : undefined;

  const buildResult = (
    ingestedCount: number,
    includeStructureOnAllIngested: boolean,
    docxSlice: number,
    pdfSlice: number,
    textSlice: number = textLimit
  ): BootstrapCaseSyntheticResult => ({
    status: "success",
    engine_version: VERSION,
    caseDir: userCaseDir ? userCaseDir.replace(/\\/g, "/") : res.caseDir,
    ...(relMasterIndex ? { master_index_path: relMasterIndex } : {}),
    ...(res.indice_mestre_size_bytes !== undefined
      ? { indice_mestre_size_bytes: res.indice_mestre_size_bytes }
      : {}),
    ...(relMatrixOffload ? { matrix_offload_path: relMatrixOffload } : {}),
    ...(res.matrix_offload_size_bytes !== undefined
      ? { matrix_offload_size_bytes: res.matrix_offload_size_bytes }
      : {}),
    ...(res.unpacked_archives && res.unpacked_archives.length > 0
      ? {
          unpacked_archives_count: res.unpacked_archives.length,
          extracted_files_count: res.unpacked_archives.reduce(
            (sum, a) => sum + a.extractedCount,
            0
          ),
        }
      : {}),
    ...(hasIngested && ingestedCount > 0
      ? {
          ingested_files: res.ingestedFiles!
            .slice(0, ingestedCount)
            .map((item, idx) => ({
              original: item.original_name,
              saved_as: item.saved_as,
              type: item.detected_type,
              ...(item.size_bytes !== undefined ? { size_bytes: item.size_bytes } : {}),
              ...(item.structure_json &&
              (includeStructureOnAllIngested || idx < 2)
                ? { structure: item.structure_json }
                : {}),
            })),
        }
      : {}),
    docx_inspected: res.inspectedDocx.slice(0, docxSlice).map((item) => {
      const relPath = relative(res.caseDir, item.structurePath).replace(
        /\\/g,
        "/"
      );
      return {
        filename: item.fileName,
        structure_json: relPath,
        ...(item.structural_map_path
          ? {
              structural_map_path: relative(res.caseDir, item.structural_map_path).replace(
                /\\/g,
                "/"
              ),
            }
          : {}),
        tables_count: item.tablesCount,
        paragraphs_count: item.paragraphsCount,
        ...(item.template_match && item.template_match.status !== "NEW"
          ? {
              template_match: {
                status: item.template_match.status,
                ...(item.template_match.template_id
                  ? { template_id: item.template_match.template_id }
                  : {}),
              },
            }
          : {}),
      };
    }),
    ...(hasPdfInspected && pdfSlice > 0
      ? {
          pdf_inspected: res.inspectedPdf!.slice(0, pdfSlice).map((item) => ({
            filename: item.fileName,
            structure_json: relative(res.caseDir, item.structurePath).replace(
              /\\/g,
              "/"
            ),
            ...(item.structural_map_path
              ? {
                  structural_map_path: relative(res.caseDir, item.structural_map_path).replace(
                    /\\/g,
                    "/"
                  ),
                }
              : {}),
            page_count: item.pageCount,
            line_count: item.lineCount,
          })),
        }
      : {}),
    ...(hasTextInspected && textSlice > 0
      ? {
          text_inspected: res.inspectedText!.slice(0, textSlice).map((item) => ({
            filename: item.fileName,
            structure_json: relative(res.caseDir, item.structurePath).replace(/\\/g, "/"),
            ...(item.structural_map_path
              ? { structural_map_path: relative(res.caseDir, item.structural_map_path).replace(/\\/g, "/") }
              : {}),
            line_count: item.lineCount,
          })),
        }
      : {}),
    background_copy: {
      status: res.backgroundCopy.status,
      message:
        res.backgroundCopy.status === "idle"
          ? "Sem pendências."
          : res.backgroundCopy.status === "started"
          ? "Salvaguarda ativa em 2º plano."
          : res.backgroundCopy.status === "partial_error"
          ? "Salvaguarda com falha parcial."
          : "Salvaguarda concluída.",
    },
    ...(res.failed_inspections && res.failed_inspections.length > 0
      ? { inspection_errors_count: res.failed_inspections.length }
      : {}),
    next_step_hint:
      res.failed_inspections && res.failed_inspections.length > 0
        ? `Estrutura pronta com ${res.failed_inspections.length} ressalva(s). Elabore slots_manifest.json e chame build_docx_template.`
        : "Estrutura pronta. Elabore slots_manifest.json e chame build_docx_template.",
  });

  // Lei 2 Bimodal (v2.0.2): aposenta cortes legados 920/990/1015 B.
  // Preserva todos os ingested_files dentro da margem segura POINTER (1.800 B).
  const totalIngested = res.ingestedFiles?.length ?? 0;
  let result = buildResult(totalIngested, true, docxLimit, pdfLimit, textLimit);
  if (Buffer.byteLength(JSON.stringify(result), "utf-8") > DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES) {
    result = buildResult(totalIngested, false, 0, 0, 0);
  }

  return result;
}

export async function buildBootstrapCaseHybridEnvelope(
  res: BootstrapCaseResult,
  userCaseDir?: string
): Promise<BuiltMcpEnvelope<BootstrapCaseSyntheticResult>> {
  const synthetic = formatBootstrapCaseSyntheticResult(res, userCaseDir);
  const masterMd: string | undefined =
    (res as any).indice_mestre_markdown ??
    (res.indice_mestre_path && existsSync(res.indice_mestre_path)
      ? readFileSync(res.indice_mestre_path, "utf8")
      : undefined);

  if (!res.indice_mestre_path || masterMd === undefined) {
    return buildSummaryMcpEnvelope(synthetic);
  }

  const relMaster =
    synthetic.master_index_path ||
    relative(res.caseDir, res.indice_mestre_path).replace(/\\/g, "/");

  return await buildHybridMcpEnvelope({
    basePayload: synthetic,
    artifactPath: res.indice_mestre_path,
    displayArtifactPath: relMaster,
    markdownContent: masterMd,
    writeMode: "sync",
    compactForPointer: (payload, targetBytes) => {
      const sizeOf = () => Buffer.byteLength(JSON.stringify(payload), "utf8");
      if (sizeOf() > targetBytes && Array.isArray(payload.docx_inspected) && payload.docx_inspected.length > 0) {
        payload.docx_inspected = [];
      }
      if (sizeOf() > targetBytes && payload.pdf_inspected) {
        delete payload.pdf_inspected;
      }
      if (sizeOf() > targetBytes && payload.text_inspected) {
        delete payload.text_inspected;
      }
      if (sizeOf() > targetBytes && Array.isArray(payload.ingested_files)) {
        payload.ingested_files = payload.ingested_files.map((item) => {
          const copy = { ...item };
          delete copy.structure;
          return copy;
        });
      }
      while (
        Array.isArray(payload.ingested_files) &&
        payload.ingested_files.length > 1 &&
        sizeOf() > targetBytes
      ) {
        payload.ingested_files.pop();
      }
      if (sizeOf() > targetBytes && Array.isArray(payload.ingested_files)) {
        delete payload.ingested_files;
      }
      if (sizeOf() > targetBytes && payload.background_copy) {
        payload.background_copy = {
          status: payload.background_copy.status,
          message: payload.background_copy.status === "idle" ? "OK" : "Ativo",
        };
      }
    },
  });
}
