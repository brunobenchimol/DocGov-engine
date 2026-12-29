// ============================================================================
// Compactação e Offload do Índice Mestre (docgov-engine v2.0 — <= 16 KB)
// src/tools/bootstrap/master_index_sections.ts
// ============================================================================

import {
  ALL_IMPUGNATION_ZONE_IDS,
  compactSequentialPageSignals,
} from "../../core/cartography.ts";
export { compactSequentialPageSignals };
import type { UnpackedArchiveSummary } from "../../types/index.ts";
import type { MasterIndexEntry } from "./master_index_renderer.ts";

export const MASTER_INDEX_MAX_BYTES = 16 * 1024; // 16384 B
export const MATRIX_OFFLOAD_HIT_THRESHOLD = 40;
export const ARCHIVE_MAX_VISIBLE_NAMES = 5;
export const MATRIX_MAX_INLINE_ANCHORS = 2;

function sanitizeCell(raw: string): string {
  return (raw || "").replace(/\r?\n/g, " ").replace(/\s+/g, " ").replace(/\|/g, "/").trim();
}

export function formatArchiveSavedList(
  files: UnpackedArchiveSummary["files"],
  maxVisible: number = ARCHIVE_MAX_VISIBLE_NAMES
): string {
  if (!files || files.length === 0) return "-";
  const shown = files.slice(0, maxVisible).map((f) => `\`${f.savedAs}\``).join(", ");
  const extra = files.length - Math.min(files.length, maxVisible);
  return extra > 0 ? `${shown} +${extra}` : shown;
}

export function renderUnpackedArchivesSection(
  unpackedArchives: UnpackedArchiveSummary[]
): string[] {
  const lines: string[] = [
    "### 📦 Pacotes Compactados Descompactados Automaticamente",
    "",
    "| Pacote Original | Formato | Arquivos Extraídos | Arquivos Ingeridos em `inputs/` |",
    "| :--- | :---: | :---: | :--- |",
  ];
  for (const archive of unpackedArchives) {
    lines.push(
      `| **${archive.archiveName}** | \`.${archive.archiveType}\` | ${archive.extractedCount} | ${formatArchiveSavedList(archive.files)} |`
    );
  }
  lines.push("");
  return lines;
}

export function buildZoneMatrixSections(entries: MasterIndexEntry[]): {
  compactLines: string[];
  totalZoneHits: number;
  offloadMarkdown?: string;
} {
  let totalZoneHits = 0;
  const rows: string[] = [];
  const fullLines: string[] = [];

  for (const zoneId of ALL_IMPUGNATION_ZONE_IDS) {
    const docsWithZone = entries.filter(
      (e) => e.impugnationZones[zoneId] && e.impugnationZones[zoneId].length > 0
    );

    if (docsWithZone.length === 0) {
      rows.push(`| \`${zoneId}\` | 0 | — | — |`);
      continue;
    }

    const zoneHitsCount = docsWithZone.reduce(
      (acc, d) => acc + d.impugnationZones[zoneId].length,
      0
    );
    totalZoneHits += zoneHitsCount;

    const docNames = docsWithZone.map((d) => sanitizeCell(d.fileName));
    const docsLabel =
      docNames.length <= 3
        ? docNames.join(", ")
        : `${docNames.slice(0, 3).join(", ")} +${docNames.length - 3}`;

    const anchors: string[] = [];
    for (const d of docsWithZone) {
      for (const hit of d.impugnationZones[zoneId]) {
        if (anchors.length >= MATRIX_MAX_INLINE_ANCHORS) break;
        const snip = sanitizeCell(hit.snippet).slice(0, 48);
        anchors.push(`${sanitizeCell(d.fileName)} \`${hit.coord}\`: ${snip}`);
      }
      if (anchors.length >= MATRIX_MAX_INLINE_ANCHORS) break;
    }

    rows.push(
      `| \`${zoneId}\` | ${zoneHitsCount} | ${docsLabel} | ${anchors.join("; ")} |`
    );

    fullLines.push(`### ${zoneId} (${zoneHitsCount} ocorrência(s) em ${docsWithZone.length} documento(s))`);
    for (const d of docsWithZone) {
      const hits = d.impugnationZones[zoneId];
      fullLines.push(`- **${d.fileName}** (${hits.length} ocorrência(s)):`);
      for (const hit of hits) {
        const cleanSec = (hit.section || "").trim();
        const sec = cleanSec && cleanSec !== "INICIO_DOCUMENTO" ? ` [${cleanSec}]` : "";
        fullLines.push(`  - \`${hit.coord}\` [${hit.keyword}]${sec}: "${hit.snippet}"`);
      }
    }
    fullLines.push("");
  }

  const shouldOffload = totalZoneHits > MATRIX_OFFLOAD_HIT_THRESHOLD;
  const compactLines: string[] = [
    "## 2. Matriz Cruzada das 14 Zonas de Impugnação (Z1 a Z14)",
    "",
  ];
  if (shouldOffload) {
    compactLines.push(
      `> 📦 **Offload Automático (${totalZoneHits} hits > ${MATRIX_OFFLOAD_HIT_THRESHOLD}):** detalhamento integral em [matriz_zonas_caso.md](matriz_zonas_caso.md).`
    );
    compactLines.push("");
  }
  compactLines.push("| Zona | Hits | Documentos | Âncoras Inline (máx. 2) |");
  compactLines.push("| :--- | :---: | :--- | :--- |");
  compactLines.push(...rows);
  compactLines.push("");

  const offloadMarkdown = shouldOffload
    ? [
        "# 🧭 Matriz Expandida de Zonas de Impugnação (Z1 a Z14)",
        "",
        `> Total de ocorrências mapeadas: **${totalZoneHits}** (gerado por exceder ${MATRIX_OFFLOAD_HIT_THRESHOLD} hits inline no \`indice_mestre_caso.md\`).`,
        "",
        ...fullLines,
      ]
        .join("\n")
        .trim() + "\n"
    : undefined;

  return { compactLines, totalZoneHits, offloadMarkdown };
}

export function enforceMasterIndexByteCap(
  markdown: string,
  maxBytes: number = MASTER_INDEX_MAX_BYTES
): string {
  const normalized = (markdown || "").replace(/\r\n?/g, "\n");
  if (Buffer.byteLength(normalized, "utf8") <= maxBytes) {
    return normalized;
  }
  const footer =
    "\n\n> *[Índice truncado no teto de 16 KB; consulte `matriz_zonas_caso.md` e os `mapa_estrutural_*.md` individuais.]*\n";
  const budget = Math.max(0, maxBytes - Buffer.byteLength(footer, "utf8"));
  const lines = normalized.split("\n");
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    const lb = Buffer.byteLength(line, "utf8") + (kept.length > 0 ? 1 : 0);
    if (used + lb > budget) break;
    kept.push(line);
    used += lb;
  }
  return `${kept.join("\n").trimEnd()}${footer}`;
}

export function formatMasterIndexVolumeCell(entry: MasterIndexEntry): string {
  if (entry.status !== "inspected") return entry.volumeSummary;
  const textTokens =
    typeof entry.estTokens === "number" && Number.isFinite(entry.estTokens) && entry.estTokens > 0
      ? entry.estTokens
      : 0;
  const mediaTokens =
    typeof entry.estTokensMidia === "number" &&
    Number.isFinite(entry.estTokensMidia) &&
    entry.estTokensMidia > 0
      ? entry.estTokensMidia
      : 0;
  const totalTokens =
    typeof entry.estTokensTotal === "number" &&
    Number.isFinite(entry.estTokensTotal) &&
    entry.estTokensTotal > 0
      ? entry.estTokensTotal
      : textTokens + mediaTokens;
  const extras: string[] = [];
  if (typeof entry.fullContentLineCount === "number" && entry.fullContentLineCount > 0) {
    let tokPart = "";
    if (mediaTokens > 0) {
      tokPart = `, ~${totalTokens} tok (${textTokens} txt+${mediaTokens} img)`;
    } else if (totalTokens > 0) {
      tokPart = `, ~${totalTokens} tok`;
    }
    extras.push(`MD: ${entry.fullContentLineCount}L${tokPart}`);
  } else if (mediaTokens > 0) {
    extras.push(`~${totalTokens} tok (${textTokens} txt+${mediaTokens} img)`);
  }
  const base = extras.length > 0 ? `${entry.volumeSummary} (${extras.join("; ")})` : entry.volumeSummary;
  const badges: string[] = [];
  if (typeof entry.assetsExtractedCount === "number" && entry.assetsExtractedCount > 0) {
    badges.push(`${entry.assetsExtractedCount} assets`);
  }
  if (entry.ocrApplied || (entry.ocrPages && entry.ocrPages.length > 0)) {
    const cnt = entry.ocrPages?.length ?? 0;
    badges.push(cnt > 0 ? `OCR: ${cnt} pág.` : "OCR");
  }
  return badges.length > 0 ? `${base} · ${badges.join(" · ")}` : base;
}

export function buildMasterIndexTotalsRow(entries: MasterIndexEntry[]): string {
  let totalBytes = 0;
  let totalPages = 0;
  let totalMdLines = 0;
  let totalTextTokens = 0;
  let totalMediaTokens = 0;
  let totalTokens = 0;
  let totalAssets = 0;
  let totalOcrPages = 0;

  for (const e of entries) {
    if (typeof e.sizeBytes === "number" && Number.isFinite(e.sizeBytes)) totalBytes += e.sizeBytes;
    if (typeof e.pageCount === "number") totalPages += e.pageCount;
    if (typeof e.fullContentLineCount === "number") totalMdLines += e.fullContentLineCount;
    const textTok =
      typeof e.estTokens === "number" && Number.isFinite(e.estTokens) && e.estTokens > 0
        ? e.estTokens
        : 0;
    const mediaTok =
      typeof e.estTokensMidia === "number" &&
      Number.isFinite(e.estTokensMidia) &&
      e.estTokensMidia > 0
        ? e.estTokensMidia
        : 0;
    const docTotal =
      typeof e.estTokensTotal === "number" &&
      Number.isFinite(e.estTokensTotal) &&
      e.estTokensTotal > 0
        ? e.estTokensTotal
        : textTok + mediaTok;
    totalTextTokens += textTok;
    totalMediaTokens += mediaTok;
    totalTokens += docTotal;
    if (typeof e.assetsExtractedCount === "number") totalAssets += e.assetsExtractedCount;
    if (e.ocrPages && e.ocrPages.length > 0) totalOcrPages += e.ocrPages.length;
  }

  const parts: string[] = [];
  if (totalPages > 0) parts.push(`${totalPages} pág.`);
  if (totalMdLines > 0) parts.push(`${totalMdLines}L MD`);
  if (totalMediaTokens > 0) {
    parts.push(`~${totalTokens} tok (${totalTextTokens} txt+${totalMediaTokens} img)`);
  } else if (totalTokens > 0) {
    parts.push(`~${totalTokens} tok`);
  }
  if (totalAssets > 0) parts.push(`${totalAssets} assets`);
  if (totalOcrPages > 0) parts.push(`${totalOcrPages} OCR pág.`);

  const summary = parts.length > 0 ? parts.join(" · ") : "-";
  return `| **TOTAL CONSOLIDADO** | ${entries.length} arq. | ${totalBytes} B | ${summary} | - | - | - | - | - |`;
}
