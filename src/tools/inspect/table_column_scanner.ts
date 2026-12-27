import type {
  PostCompileIntegrityAlert,
  TableInfo,
  TableRowInfo,
} from "../../types/index.ts";

// ============================================================================
// Scanner Pós-Compilação: Divergência de Contagem de Colunas (TABLE_COLUMN_COUNT_MISMATCH)
// Compara largura lógica (sum(colSpan) + gridBefore + gridAfter) contra o cabeçalho.
// Política conservadora anti-falso-positivo (v2.0.5):
// - rowLogical > baselineLogical -> CRITICAL (achatamento horizontal, ex.: 6 -> 11/26)
// - rowLogical < baselineLogical && rowPhysical > 1 -> HIGH (truncamento, ex.: 6 -> 4)
// - Divisórias legadas de 1 célula física sem gridSpan são silenciadas.
// - Linhas puras de comando docx-templates ({{FOR}}/{{END-FOR}}/{{IF}}/{{END-IF}}) são ignoradas.
// ============================================================================

const PURE_TEMPLATE_DIRECTIVE_RE =
  /^\{\{\s*(?:FOR\b[\s\S]*?|END-FOR(?:\s+\S+)?|IF\b[\s\S]*?|END-IF)\s*\}\}$/i;

function getRowColumnCounts(row: TableRowInfo): {
  physical: number;
  logical: number;
} {
  const physicalCells = row.cells.filter((c) => !c.isSpanPlaceholder);
  const sumColSpan = physicalCells.reduce(
    (acc, c) => acc + (c.colSpan && c.colSpan > 1 ? c.colSpan : 1),
    0
  );
  const gridOffset = (row.gridBefore ?? 0) + (row.gridAfter ?? 0);
  return {
    physical: physicalCells.length,
    logical: sumColSpan + gridOffset,
  };
}

function isPureTemplateCommandRow(row: TableRowInfo): boolean {
  const physicalCells = row.cells.filter((c) => !c.isSpanPlaceholder);
  if (physicalCells.length !== 1) return false;
  return PURE_TEMPLATE_DIRECTIVE_RE.test(physicalCells[0].text.trim());
}

export function scanTableColumnCountMismatches(
  tables: TableInfo[]
): PostCompileIntegrityAlert[] {
  const alerts: PostCompileIntegrityAlert[] = [];

  for (const tbl of tables || []) {
    const candidateRows = (tbl.rows || []).filter(
      (r) => !isPureTemplateCommandRow(r)
    );
    if (candidateRows.length < 2) continue;

    // Se R0 tiver apenas 1 coluna lógica (banner sem gridSpan), promove a primeira
    // linha subsequente com >= 2 colunas lógicas como referência de cabeçalho.
    let refPos = 0;
    let refCounts = getRowColumnCounts(candidateRows[0]);
    if (refCounts.logical < 2) {
      refPos = candidateRows.findIndex((r) => getRowColumnCounts(r).logical >= 2);
      if (refPos === -1) continue;
      refCounts = getRowColumnCounts(candidateRows[refPos]);
    }

    const headerRow = candidateRows[refPos];
    const baselineLogical = refCounts.logical;
    const mismatchCoords: string[] = [];
    const mismatchSamples: string[] = [];
    let hasOverflow = false;

    for (let i = refPos + 1; i < candidateRows.length; i++) {
      const row = candidateRows[i];
      const { physical: rowPhysical, logical: rowLogical } =
        getRowColumnCounts(row);

      const isOverflow = rowLogical > baselineLogical;
      const isTruncated = rowLogical < baselineLogical && rowPhysical > 1;
      if (!isOverflow && !isTruncated) continue;

      if (isOverflow) hasOverflow = true;
      const coord = `T${tbl.index}.R${row.rowIndex}`;
      mismatchCoords.push(coord);
      if (mismatchSamples.length < 4) {
        mismatchSamples.push(
          `${coord}: ${rowLogical} col. lógicas (${rowPhysical} físicas) vs. ${baselineLogical} em R${headerRow.rowIndex}`
        );
      }
    }

    if (mismatchCoords.length > 0) {
      alerts.push({
        code: "TABLE_COLUMN_COUNT_MISMATCH",
        severity: hasOverflow ? "CRITICAL" : "HIGH",
        coords: mismatchCoords.slice(0, 8),
        message: `Tabela T${tbl.index} apresenta ${mismatchCoords.length} linha(s) com contagem de colunas lógicas divergente de R${headerRow.rowIndex} (${baselineLogical} col.): ${mismatchSamples.join("; ")}.`,
        remediation_hint:
          "Para loops de tabela em fill_docx_template/build_docx_template, isole {{FOR item IN lista}} e {{END-FOR item}} em linhas <w:tr> dedicadas (antes e depois da linha-molde) — nunca na mesma <w:tr> — ou utilize 'loop_table_rows' no slots_manifest.json.",
      });
    }
  }

  return alerts;
}
