// ============================================================================
// Compactação e Offload do Índice Mestre (docgov-engine v2.0 — <= 16 KB)
// src/tools/bootstrap/master_index_sections.ts
// ============================================================================

import { ALL_IMPUGNATION_ZONE_IDS } from "../../core/cartography.ts";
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
        const sec = hit.section ? ` [${hit.section}]` : "";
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

export function compactSequentialPageSignals(
  signals: MasterIndexEntry["pageSignals"]
): string[] {
  if (!signals || signals.length === 0) return [];
  const numbered = signals
    .filter((s) => typeof s.page === "number")
    .slice()
    .sort((a, b) => a.page! - b.page! || a.signal_type.localeCompare(b.signal_type));
  const unnumbered = signals.filter((s) => typeof s.page !== "number");

  const out: string[] = [];
  interface RangeGroup {
    startPage: number;
    endPage: number;
    signalType: string;
    terms: Set<string>;
  }
  const groups: RangeGroup[] = [];

  for (const sig of numbered) {
    const p = sig.page!;
    const last = groups[groups.length - 1];
    if (last && last.signalType === sig.signal_type && p <= last.endPage + 1) {
      last.endPage = Math.max(last.endPage, p);
      for (const t of sig.matched_terms) last.terms.add(t);
    } else {
      groups.push({
        startPage: p,
        endPage: p,
        signalType: sig.signal_type,
        terms: new Set(sig.matched_terms),
      });
    }
  }

  for (const g of groups) {
    const pStart = `PAG_${String(g.startPage).padStart(3, "0")}`;
    const pEnd = `PAG_${String(g.endPage).padStart(3, "0")}`;
    const label = g.startPage === g.endPage ? pStart : `${pStart}–${pEnd}`;
    const termsArr = Array.from(g.terms);
    const shownTerms =
      termsArr.length <= 6
        ? termsArr.join(", ")
        : `${termsArr.slice(0, 6).join(", ")} +${termsArr.length - 6}`;
    out.push(`  - **${label}** [${g.signalType}] — Termos: ${shownTerms}`);
  }

  for (const sig of unnumbered) {
    const shownTerms =
      sig.matched_terms.length <= 6
        ? sig.matched_terms.join(", ")
        : `${sig.matched_terms.slice(0, 6).join(", ")} +${sig.matched_terms.length - 6}`;
    out.push(`  - **${sig.coord_range}** [${sig.signal_type}] — Termos: ${shownTerms}`);
  }

  return out;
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
    "\n\n> *[Índice truncado no teto de 16 KB; consulte `matriz_zonas_caso.md` e os `visao_auditoria_*.md` individuais.]*\n";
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
