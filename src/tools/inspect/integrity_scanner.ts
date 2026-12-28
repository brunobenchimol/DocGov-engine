import type {
  DocxInspectionResult,
  PostCompileIntegrityAlert,
} from "../../types/index.ts";
import { detectTableSubtablesAndCheckboxes } from "./document_pipelines.ts";
import { scanTableColumnCountMismatches } from "./table_column_scanner.ts";
import { scanDonorContaminationAlerts } from "./integrity_donor_rules.ts";

export interface IntegrityScanOptions {
  /**
   * Regras heurísticas de doador e checkboxes em branco (HIGH) só executam em
   * pós-compilação (`fill_docx_template` / testes explícitos), nunca em insumos brutos.
   */
  isPostCompile?: boolean;
}

// ============================================================================
// Scanner de Integridade Pós-Compilação e Anti-Contaminação (ENG-08, 13, 15)
// ============================================================================

export function scanPostCompileIntegrityAlerts(
  inspection: DocxInspectionResult,
  options?: IntegrityScanOptions
): PostCompileIntegrityAlert[] {
  const isPostCompile = options?.isPostCompile === true;
  const alerts: PostCompileIntegrityAlert[] = [];

  // 1. Detecção de "Item não aplicável" / workarounds de linhas excedentes não removidas (ENG-07 / ENG-08)
  const workaroundRegex =
    /\b(?:item\s+n[ãa]o\s+aplic[áa]vel|n[ãa]o\s+aplic[áa]vel\s+ao\s+escopo|item\s+suprimido|linha\s+n[ãa]o\s+utilizada)\b/i;

  for (const tbl of inspection.tables || []) {
    const affectedRows: number[] = [];
    const affectedCoords: string[] = [];
    for (const r of tbl.rows) {
      const physicalCells = r.cells.filter((c) => !c.isSpanPlaceholder);
      for (const c of physicalCells) {
        if (c.rowSpan === "continue") continue;
        if (workaroundRegex.test(c.text)) {
          affectedRows.push(r.rowIndex);
          affectedCoords.push(
            `T${tbl.index}.R${r.rowIndex}.C${c.physicalCellIndex ?? c.cellIndex}`
          );
          break;
        }
      }
    }
    if (affectedRows.length > 0) {
      const minRow = Math.min(...affectedRows);
      const maxRow = Math.max(...affectedRows);
      alerts.push({
        code: "UNREMOVED_ITEM_WORKAROUND",
        severity: "CRITICAL",
        coords: affectedCoords.slice(0, 8),
        message: `Detectadas ${affectedRows.length} linha(s) de tabela preenchidas com workaround textual ("Item não aplicável") em T${tbl.index}.R${minRow}..R${maxRow} em vez de exclusão física da linha.`,
        remediation_hint: `Adicione "remove_table_rows": [{ "table_index": ${tbl.index}, "from_row": ${minRow}, "to_row": ${maxRow} }] no slots_manifest.json e regere o template com build_docx_template.`,
      });
    }
  }

  // 2. Detecção de tabelas Markdown residuais não convertidas (| :--- |)
  const rawMdCoords: string[] = [];
  const rawMdSeparatorRegex = /\|\s*:?-{3,}:?\s*\|/;
  for (const p of inspection.paragraphs || []) {
    if (rawMdSeparatorRegex.test(p.text)) rawMdCoords.push(`P${p.index}`);
  }
  for (const tbl of inspection.tables || []) {
    for (const r of tbl.rows) {
      for (const c of r.cells.filter((cell) => !cell.isSpanPlaceholder && cell.rowSpan !== "continue")) {
        if (rawMdSeparatorRegex.test(c.text)) {
          rawMdCoords.push(`T${tbl.index}.R${r.rowIndex}.C${c.physicalCellIndex ?? c.cellIndex}`);
        }
      }
    }
  }
  if (rawMdCoords.length > 0) {
    alerts.push({
      code: "RAW_MARKDOWN_TABLE",
      severity: "CRITICAL",
      coords: rawMdCoords.slice(0, 8),
      message: `Detectada sintaxe de tabela Markdown crua ('| :--- |') não convertida em OpenXML <w:tbl> nas coordenadas: ${rawMdCoords.slice(0, 5).join(", ")}.`,
      remediation_hint: `Garanta que a tabela Markdown possua linha de cabeçalho e linha separadora '| :--- | :--- |' contíguas e reprocesse via fill_docx_template.`,
    });
  }

  // 3. Detecção de Checkboxes Contraditórios (☒ Sim e ☒ Não marcados juntos, ou ambos ☐ em documento compilado)
  const allDocText = [
    ...(inspection.paragraphs || []).map((p) => p.text),
    ...(inspection.tables || []).flatMap((t) =>
      t.rows.flatMap((r) => r.cells.filter((c) => !c.isSpanPlaceholder).map((c) => c.text))
    ),
  ].join("\n");
  const hasUncompiledTags = /\{\{[A-Z0-9_]+\}\}/.test(allDocText);

  const checkboxes =
    inspection.detected_checkboxes ??
    detectTableSubtablesAndCheckboxes(inspection.tables || []).checkboxes;

  for (const group of checkboxes) {
    const simOpt = group.options.find((o) => /^sim$/i.test(o.label));
    const naoOpt = group.options.find((o) => /^n[ãa]o$/i.test(o.label));
    if (simOpt && naoOpt) {
      const coords = Array.from(new Set([simOpt.coord, naoOpt.coord]));
      if (simOpt.checked && naoOpt.checked) {
        alerts.push({
          code: "CONTRADICTORY_CHECKBOXES",
          severity: "CRITICAL",
          coords,
          message: `Checkboxes contraditórios marcados simultaneamente (☒ Sim e ☒ Não) para '${group.prompt}' (${simOpt.coord} e ${naoOpt.coord}).`,
          remediation_hint: `Mapeie ambas as coordenadas físicas (${simOpt.coord} e ${naoOpt.coord}) no slots_manifest.json e desmarque a opção incorreta com '☐'.`,
        });
      } else if (isPostCompile && !simOpt.checked && !naoOpt.checked && !hasUncompiledTags) {
        alerts.push({
          code: "CONTRADICTORY_CHECKBOXES",
          severity: "HIGH",
          coords,
          message: `Grupo de checkboxes (☐ Sim / ☐ Não) sem nenhuma opção assinalada para '${group.prompt}' (${simOpt.coord} e ${naoOpt.coord}).`,
          remediation_hint: `Assinale '☒ Sim' ou '☒ Não' na coordenada física correspondente (${simOpt.coord} ou ${naoOpt.coord}).`,
        });
      }
    }
  }

  // 4 & 5. Contaminação de doador de hardware (exclusivamente em pós-compilação)
  if (isPostCompile) {
    alerts.push(...scanDonorContaminationAlerts(inspection, allDocText));
  }

  // 6. Detecção de Linhas de Total Geral Zeradas ou Indefinidas (ENG-13: UNCALCULATED_TOTAL_ROW)
  for (const tbl of inspection.tables || []) {
    let hasItemWithCalculatedTotal = false;
    let hasItemWithUnitaryOnly = false;
    let hasNonZeroItems = false;
    let totalRowCoord: string | undefined;

    for (const r of tbl.rows) {
      const rowText = r.cells
        .filter((c) => !c.isSpanPlaceholder && c.rowSpan !== "continue")
        .map((c) => c.text.trim())
        .join(" ");

      const isTotalRow = /\b(?:TOTAL\s+GERAL|VALOR\s+TOTAL(?:\s+GERAL)?|TOTAL\s+GLOBAL)\b/i.test(
        rowText
      );

      if (isTotalRow) {
        const isZeroOrUndefined =
          /R\$\s*0(?:,00)?\b|\b0,00\b|\[A\s+DEFINIR\]|\bA\s+DEFINIR\b/i.test(
            rowText
          );
        if (isZeroOrUndefined) {
          totalRowCoord = `T${tbl.index}.R${r.rowIndex}`;
        }
      } else {
        const nonZeroMoney = Array.from(
          rowText.matchAll(/R\$\s*([1-9]\d*(?:[.,]\d{2})?)/gi)
        );
        const hasZeroMoney = /R\$\s*0(?:,00)?\b|\b0,00\b/i.test(rowText);

        if (nonZeroMoney.length >= 2) {
          hasItemWithCalculatedTotal = true;
          hasNonZeroItems = true;
        } else if (nonZeroMoney.length === 1) {
          hasNonZeroItems = true;
          if (hasZeroMoney) {
            hasItemWithUnitaryOnly = true;
          } else {
            hasItemWithCalculatedTotal = true;
          }
        } else if (
          /R\$\s*[1-9]\d*(?:[.,]\d{2})?|\b(?:UNS|UST|Subscri[çc][ãa]o)\b/i.test(
            rowText
          )
        ) {
          hasNonZeroItems = true;
        }
      }
    }

    const shouldTriggerUncalculatedTotal =
      totalRowCoord !== undefined &&
      (hasItemWithCalculatedTotal ||
        (!hasItemWithUnitaryOnly && hasNonZeroItems));

    if (shouldTriggerUncalculatedTotal && totalRowCoord) {
      alerts.push({
        code: "UNCALCULATED_TOTAL_ROW",
        severity: "HIGH",
        coords: [totalRowCoord],
        message: `Linha de total ${totalRowCoord} está zerada ou indefinida (R$ 0,00 / [A DEFINIR]), divergindo do somatório dos itens da tabela.`,
        remediation_hint: `Calcule o somatório total dos itens no estado_caso.json ou slots_manifest.json para que a linha de Total Geral reflita o valor real da contratação.`,
      });
    }
  }

  // 7. Detecção de Anomalia de Reset de Numeração Multinível (ENG-15 e ENG-16: MULTILEVEL_NUMBERING_RESET)
  const resetCoords: string[] = [];
  const mismatchCoords: string[] = [];
  const duplicateCoords: string[] = [];
  let currentActiveSectionNum: number | null = null;
  let lastSectionHeadingPrefix: string | null = null;
  let seenClauseNumbersInSection = new Set<string>();

  for (const p of inspection.paragraphs || []) {
    const text = p.text.trim();
    if (!text) continue;

    const sectionMatch = text.match(
      /^(\d+(?:\.\d+)*)(?:\.|\s*[-–—:]|\s+)\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9\s\-_/–—,.:;()'"ºª§]{2,})/
    );
    if (sectionMatch) {
      const fullSecPrefix = sectionMatch[1];
      const secNum = parseInt(fullSecPrefix.split(".")[0], 10);
      const title = sectionMatch[2].trim();
      if (
        title === title.toUpperCase() ||
        /^(?:JUSTIFICATIVA|MOTIVA[ÇC][ÃA]O|OBJETO|ESPECIFICA|CRIT[EÉ]RIO|MODELO|GEST[AÃ]O|OBRIGA|RECEBIMENTO|PAGAMENTO|SAN[CÇ]|DISPOSI|GLOSS|ESTIMATIVA|VALOR|EQUIPE|VISTORIA|AMOSTRA|MATRIZ|SLA|N[IÍ]VEL|VIG[EÊ]NCIA|FISCALIZA|INFRAESTRUTURA|REQUISITO)/i.test(
          title
        )
      ) {
        if (lastSectionHeadingPrefix === fullSecPrefix) {
          duplicateCoords.push(`P${p.index} (Seção ${fullSecPrefix} duplicada)`);
        }
        currentActiveSectionNum = secNum;
        lastSectionHeadingPrefix = fullSecPrefix;
        seenClauseNumbersInSection = new Set<string>();
        continue;
      }
    }

    if (currentActiveSectionNum !== null) {
      const clauseMatch = text.match(/^\s*(?:\*\*)?(\d+(?:\.\d+)+)[\.\-\)\s]/);
      if (clauseMatch) {
        const clauseNum = clauseMatch[1];
        const clauseRoot = parseInt(clauseNum.split(".")[0], 10);

        if (currentActiveSectionNum >= 2 && clauseRoot === 1) {
          resetCoords.push(`P${p.index}`);
        } else if (clauseRoot !== currentActiveSectionNum && clauseRoot !== 1) {
          mismatchCoords.push(
            `P${p.index} (${clauseNum} sob Seção ${currentActiveSectionNum})`
          );
        }

        if (seenClauseNumbersInSection.has(clauseNum)) {
          duplicateCoords.push(
            `P${p.index} (${clauseNum} duplicado na Seção ${currentActiveSectionNum})`
          );
        } else {
          seenClauseNumbersInSection.add(clauseNum);
        }
      }
    }
  }

  if (resetCoords.length > 0) {
    alerts.push({
      code: "MULTILEVEL_NUMBERING_RESET",
      severity: "HIGH",
      coords: resetCoords.slice(0, 8),
      message: `Detectada anomalia de numeração multinível: parágrafo(s) iniciando em '1.1.' sob seção de nível superior >= 2 nas coordenadas: ${resetCoords
        .slice(0, 6)
        .join(", ")}.`,
      remediation_hint: `Reancorar numeração relativa com o prefixo da seção ativa ou aplicar hanging indent literal.`,
    });
  }

  if (mismatchCoords.length > 0) {
    alerts.push({
      code: "SECTION_PREFIX_MISMATCH",
      severity: "HIGH",
      coords: mismatchCoords.slice(0, 8),
      message: `Detectada invasão de prefixo de outra seção: subcláusula(s) com numeração externa nas coordenadas: ${mismatchCoords
        .slice(0, 6)
        .join(", ")}.`,
      remediation_hint: `Verifique se o contador de seções foi corrompido ou se o template deve herdar <w:numPr> da árvore do documento.`,
    });
  }

  if (duplicateCoords.length > 0) {
    alerts.push({
      code: "DUPLICATE_CLAUSE_NUMBER",
      severity: "HIGH",
      coords: duplicateCoords.slice(0, 8),
      message: `Detectada numeração de cláusula duplicada na mesma seção nas coordenadas: ${duplicateCoords
        .slice(0, 6)
        .join(", ")}.`,
      remediation_hint: `Harmonizar contadores sequenciais de cláusulas para evitar repetição de numeração na mesma seção.`,
    });
  }

  // 8. Detecção de Tabelas de SLA Duplicadas e Divergentes (ENG-15: DUPLICATE_CONFLICTING_SLA_TABLES)
  interface SlaTableInfo {
    tableIndex: number;
    severity1Text: string;
    hours: number;
  }
  const detectedSlaTables: SlaTableInfo[] = [];

  for (const tbl of inspection.tables || []) {
    let isSlaTable = false;
    let foundSev1Text: string | null = null;
    let foundSev1Hours: number | null = null;

    for (const r of tbl.rows) {
      const rowText = r.cells
        .filter((c) => !c.isSpanPlaceholder && c.rowSpan !== "continue")
        .map((c) => c.text.trim())
        .join(" ");

      if (/\b(?:severidade|sla|tempo\s+de\s+(?:resposta|solu[çc][ãa]o|atendimento)|chamado(?:s)?)\b/i.test(rowText)) {
        isSlaTable = true;
      }

      if (/\b(?:severidade\s*1|cr[ií]tic[ao]|urgente|n[ií]vel\s*1)\b/i.test(rowText)) {
        const timeMatch = rowText.match(/\b(\d+)\s*(?:horas?|h\b|minutos?|min\b)/i);
        if (timeMatch && !foundSev1Text) {
          foundSev1Text = timeMatch[0];
          const val = parseInt(timeMatch[1], 10);
          foundSev1Hours = /min/i.test(timeMatch[0]) ? val / 60 : val;
        }
      }
    }

    if (isSlaTable && foundSev1Text && foundSev1Hours !== null) {
      detectedSlaTables.push({ tableIndex: tbl.index, severity1Text: foundSev1Text, hours: foundSev1Hours });
    }
  }

  if (detectedSlaTables.length >= 2) {
    for (let i = 0; i < detectedSlaTables.length - 1; i++) {
      for (let j = i + 1; j < detectedSlaTables.length; j++) {
        const t1 = detectedSlaTables[i];
        const t2 = detectedSlaTables[j];
        if (Math.abs(t1.hours - t2.hours) >= 0.5) {
          alerts.push({
            code: "DUPLICATE_CONFLICTING_SLA_TABLES",
            severity: "HIGH",
            coords: [`T${t1.tableIndex}`, `T${t2.tableIndex}`],
            message: `Detectadas tabelas distintas de SLA de Atendimento com prazos divergentes para Severidade 1 (T${t1.tableIndex}: '${t1.severity1Text}' vs T${t2.tableIndex}: '${t2.severity1Text}').`,
            remediation_hint: `Verificar se há tabela residual de SLA herdada do modelo doador e remover linhas divergentes com remove_table_rows ou harmonizar prazos.`,
          });
          break;
        }
      }
    }
  }

  alerts.push(...scanTableColumnCountMismatches(inspection.tables || []));

  return alerts;
}
