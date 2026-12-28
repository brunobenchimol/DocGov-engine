import { VERSION } from "../../constants/index.ts";
import { formatAssetAnchorLine, formatCompactForensicMetaMarkdown } from "../../utils/pdf/forensic_cross_audit.ts";
import {
  buildDocxCartography,
  renderStructuralCartographyBlock,
  type DocumentCartography,
} from "../../core/cartography.ts";
import { formatBudgetAuditMarkdownBlock } from "../../core/budget_auditor.ts";
import type {
  BodyParagraphInfo,
  TableInfo,
  DocxTocMap,
  DocxInspectionResult,
  ExtractedPdfImageAsset,
  PdfExtractionResult,
} from "../../types/index.ts";
import { scanPostCompileIntegrityAlerts } from "./integrity_scanner.ts";
import { detectTableSubtablesAndCheckboxes } from "./subtable_checkbox_detector.ts";
import { toShortDocPath } from "../../utils/paths.ts";

export {
  buildTocMap,
  compactInspectionResult,
} from "./toc_and_compactor.ts";
export function generatePdfLinearAuditViewMarkdown(
  docName: string,
  extraction: PdfExtractionResult,
  cartography: DocumentCartography,
  extractedImagesManifest?: Array<Omit<ExtractedPdfImageAsset, "png_data">>
): string {
  const lines: string[] = [];
  lines.push(`# Mapa Estrutural: ${docName}`);
  lines.push(
    `> Espelho estrutural paginado gerado por docgov-engine v${VERSION} (${extraction.pageCount} página(s), ${extraction.lineCount} linha(s)).`
  );
  if (
    extraction.scanned_pages_detected &&
    extraction.scanned_pages_detected.length > 0
  ) {
    if (extraction.ocr_applied && extraction.ocr_pages && extraction.ocr_pages.length > 0) {
      lines.push(
        `> 🔍 **PIPELINE OCR HEADLESS APLICADO (Marco 5.3):** Texto recuperado com sucesso nas página(s) escaneada(s): ${extraction.ocr_pages.join(
          ", "
        )}.`
      );
    } else {
      lines.push(
        `> ⚠️ **ALERTA CRÍTICO: DETECTADA(S) PÁGINA(S) ESCANEADA(S) COMO IMAGEM — SEM CAMADA DE TEXTO EXTRAÍVEL:** Página(s) ${extraction.scanned_pages_detected.join(
          ", "
        )}.`
      );
    }
  }
  lines.push("");

  lines.push(...formatCompactForensicMetaMarkdown(extraction.forensic_meta));
  lines.push(...renderStructuralCartographyBlock(cartography));

  lines.push("## Bloco 2: Conteúdo Integral Paginado");
  lines.push("");

  const headingCoords = new Set(
    cartography.outline_headings.map((h) => h.coord)
  );
  const scannedSet = new Set(extraction.scanned_pages_detected || []);
  const assetsByPage = new Map<number, Array<Omit<ExtractedPdfImageAsset, "png_data">>>();
  for (const asset of extractedImagesManifest || []) {
    const list = assetsByPage.get(asset.page) || [];
    list.push(asset);
    assetsByPage.set(asset.page, list);
  }

  for (const page of extraction.pages) {
    lines.push(
      `### Página ${String(page.pageNumber).padStart(3, "0")}`
    );
    if (scannedSet.has(page.pageNumber)) {
      lines.push(
        "- **[ALERTA CRÍTICO: PÁGINA ESCANEADA COMO IMAGEM — SEM CAMADA DE TEXTO EXTRAÍVEL]**"
      );
    }
    const pageAssets = assetsByPage.get(page.pageNumber) || [];
    for (const asset of pageAssets) {
      lines.push(`- ${formatAssetAnchorLine(asset)}`);
    }
    if (page.lines.length === 0) {
      if (!scannedSet.has(page.pageNumber)) {
        lines.push("- *(Página sem texto extraível)*");
      }
    } else {
      for (const l of page.lines) {
        if (headingCoords.has(l.bracket_coord)) {
          lines.push(`- **${l.bracket_coord}** ${l.text}`);
        } else {
          lines.push(`- ${l.bracket_coord} ${l.text}`);
        }
      }
    }
    lines.push("");
  }

  return lines.join("\n").trim() + "\n";
}

export function generateLinearAuditViewMarkdown(
  docName: string,
  inspection: DocxInspectionResult
): string {
  const lines: string[] = [];
  lines.push(`# Mapa Estrutural: ${docName.normalize("NFC")}`);
  lines.push(
    `> Espelho estrutural gerado por docgov-docx v${VERSION} para leitura integral em turno único.`
  );
  if (
    (inspection.comments_count ?? 0) > 0 ||
    (inspection.comments_unmatched && inspection.comments_unmatched.length > 0)
  ) {
    const countPart = `Comentários nativos (word/comments.xml): ${inspection.comments_count ?? 0}`;
    const unmatchedList = inspection.comments_unmatched ?? [];
    const unmatchedPart =
      unmatchedList.length > 0
        ? ` | Não ancorados (${unmatchedList.length}): ${unmatchedList.map((u) => `"${u}"`).join("; ")}`
        : "";
    lines.push(`> 💬 **${countPart}${unmatchedPart}**`);
  }
  lines.push("");

  lines.push(...formatCompactForensicMetaMarkdown(inspection.forensic_meta));

  const postCompileAlerts =
    inspection.post_compile_alerts ??
    scanPostCompileIntegrityAlerts(inspection);

  if (postCompileAlerts.length > 0) {
    lines.push(
      "## ⚠️ ALERTAS DE INTEGRIDADE PÓS-COMPILAÇÃO (AÇÃO OBRIGATÓRIA DO AUDITOR)"
    );
    lines.push(
      "> O scanner determinístico de integridade detectou anomalias estruturais ou contaminação de vocabulário de minuta doadora que exigem correção imediata:"
    );
    lines.push("");
    for (const alert of postCompileAlerts) {
      lines.push(
        `- **[${alert.severity} | \`${alert.code}\`]** ${alert.message}`
      );
      if (alert.coords.length > 0) {
        lines.push(
          `  - **Coordenadas Afetadas:** ${alert.coords
            .map((c) => `\`${c}\``)
            .join(", ")}`
        );
      }
      lines.push(`  - **Ação Corretiva:** ${alert.remediation_hint}`);
    }
    lines.push("");
  }

  const cartography: DocumentCartography =
    inspection.outline_headings &&
    inspection.page_signals &&
    inspection.impugnation_zones
      ? {
          outline_headings: inspection.outline_headings,
          page_signals: inspection.page_signals,
          impugnation_zones: inspection.impugnation_zones,
        }
      : buildDocxCartography(
          inspection.paragraphs || [],
          inspection.tables || [],
          inspection.toc_map
        );

  lines.push(...renderStructuralCartographyBlock(cartography));

  if (
    inspection.extracted_images_manifest &&
    inspection.extracted_images_manifest.length > 0
  ) {
    lines.push("### Mídia Embarcada Extraída (`word/media/*`)");
    for (const asset of inspection.extracted_images_manifest.slice(0, 20)) {
      const pRef = asset.saved_path ? ` \`${asset.saved_path}\`` : "";
      lines.push(`- **[${asset.asset_id}]** ${asset.width}x${asset.height}${pRef}`);
    }
    if (typeof inspection.skipped_decorative_images_count === "number" && inspection.skipped_decorative_images_count > 0) {
      lines.push(`- *(Ícones/fundos decorativos filtrados: ${inspection.skipped_decorative_images_count})*`);
    }
    lines.push("");
  }

  if (inspection.template_match) {
    const tm = inspection.template_match;
    lines.push("### Diagnóstico de Cache de Template (template_match)");
    lines.push(
      `- **Status:** \`${tm.status}\` (${Math.round(
        tm.similarity * 100
      )}% de similaridade)`
    );
    if (tm.template_id) {
      lines.push(`- **Template Base:** \`${tm.template_id}\``);
    }
    if (tm.adapted_manifest_path) {
      lines.push(
        `- **Manifesto Adaptado:** \`${toShortDocPath(tm.adapted_manifest_path)}\``
      );
    }
    if (tm.shift_summary) {
      lines.push(`- **Reancoragem:** ${tm.shift_summary}`);
    }
    lines.push(`- **Mensagem:** ${tm.message || "Template processado."}`);
    lines.push("");
  }

  if (
    inspection.toc_map?.form_fields &&
    inspection.toc_map.form_fields.length > 0
  ) {
    lines.push(
      "### Campos de Formulário e Coordenadas Físicas Sugeridas (toc_map.form_fields)"
    );
    for (const ff of inspection.toc_map.form_fields) {
      const target = ff.suggested_target_slot
        ? ` -> Coordenada alvo física: \`${ff.suggested_target_slot}\``
        : "";
      lines.push(`- [\`${ff.coord}\`] ${ff.title}${target}`);
    }
    lines.push("");
  }

  const detectedSubtables =
    inspection.detected_subtables ??
    detectTableSubtablesAndCheckboxes(inspection.tables || []).subtables;
  const detectedCheckboxes =
    inspection.detected_checkboxes ??
    detectTableSubtablesAndCheckboxes(inspection.tables || []).checkboxes;

  if (detectedSubtables.length > 0 || detectedCheckboxes.length > 0) {
    lines.push("### Subtabelas de Itens e Checkboxes Detectados");
    for (const sub of detectedSubtables) {
      const hdrStr =
        sub.header_row !== undefined ? ` (Cabeçalho: R${sub.header_row})` : "";
      lines.push(
        `- **[Subtabela \`T${sub.table_index}\` | \`R${sub.start_row}..R${sub.end_row}\`]** ${sub.label}${hdrStr} — **${sub.item_count} itens numerados**.`
      );
      lines.push(
        `  - 💡 *Poda de Linhas Excedentes:* Se a contratação possuir menos de ${sub.item_count} itens, **NUNCA** preencha as linhas restantes com "Item não aplicável". Remova as linhas excedentes no \`slots_manifest.json\` usando: \`"remove_table_rows": [{ "table_index": ${sub.table_index}, "from_row": <primeira_linha_excedente>, "to_row": ${sub.end_row} }]\`.`
      );
    }
    for (const cb of detectedCheckboxes) {
      const optsSummary = cb.options
        .map(
          (o) =>
            `${o.checked ? "☒" : "☐"} ${o.label} (\`${o.coord}\`)`
        )
        .join(" | ");
      lines.push(
        `- **[Checkboxes \`T${cb.table_index}\`]** ${cb.prompt} -> ${optsSummary}`
      );
    }
    lines.push("");
  }

  lines.push("## Bloco 2: Conteúdo Integral Estruturado");
  lines.push("");

  const hasHf =
    (inspection.headers && inspection.headers.length > 0) ||
    (inspection.footers && inspection.footers.length > 0);
  if (hasHf) {
    lines.push("## Cabeçalhos e Rodapés");
    if (inspection.headers) {
      for (const h of inspection.headers) {
        if (h.text.trim()) {
          lines.push(`- [H${h.paragraphIndex}] ${h.text.trim()}`);
        }
      }
    }
    if (inspection.footers) {
      for (const f of inspection.footers) {
        if (f.text.trim()) {
          lines.push(`- [F${f.paragraphIndex}] ${f.text.trim()}`);
        }
      }
    }
    lines.push("");
  }

  if (inspection.paragraphs && inspection.paragraphs.length > 0) {
    lines.push("## Parágrafos e Seções");
    for (const p of inspection.paragraphs) {
      const txt = p.text.trim();
      if (!txt) continue;
      const isHeading = inspection.toc_map?.sections.some(
        (s) => s.coord === `P${p.index}`
      );
      if (isHeading) {
        lines.push(`- **[P${p.index}]** ${txt}`);
      } else {
        lines.push(`- [P${p.index}] ${txt}`);
      }
    }
    lines.push("");
  }

  if (inspection.tables && inspection.tables.length > 0) {
    lines.push("## Tabelas");
    for (const tbl of inspection.tables) {
      let maxCols = 0;
      for (const r of tbl.rows) {
        if (r.cells.length > maxCols) maxCols = r.cells.length;
      }
      lines.push(
        `### Tabela [T${tbl.index}] (${tbl.rows.length} linhas x ${maxCols} colunas)`
      );

      const renderNestedTables = (
        parentCoord: string,
        nestedTables: NonNullable<typeof tbl.rows[number]["cells"][number]["nestedTables"]>,
        depth: number
      ) => {
        const indent = "  ".repeat(depth);
        for (const nt of nestedTables) {
          lines.push(
            `${indent}- [${parentCoord} > NestedTbl#${nt.index}] (${nt.rows.length} linhas)`
          );
          for (const nr of nt.rows) {
            const nPhys = nr.cells.filter((nc) => !nc.isSpanPlaceholder);
            const nHasContent = nPhys.some(
              (nc) => nc.text.trim() !== "" || (nc.nestedTables?.length ?? 0) > 0
            );
            if (!nHasContent) continue;
            const nParts = nPhys.map((nc) => {
              const ncIdx = nc.physicalCellIndex ?? nc.cellIndex;
              const txt = nc.text.trim().replace(/\r?\n/g, " ") || "[vazio]";
              return `[${parentCoord} > NestedTbl#${nt.index}.R${nr.rowIndex}.C${ncIdx}] ${txt}`;
            });
            lines.push(`${indent}  - ${nParts.join(" | ")}`);
            for (const nc of nPhys) {
              if (nc.nestedTables && nc.nestedTables.length > 0) {
                const ncIdx = nc.physicalCellIndex ?? nc.cellIndex;
                renderNestedTables(
                  `${parentCoord} > NestedTbl#${nt.index}.R${nr.rowIndex}.C${ncIdx}`,
                  nc.nestedTables,
                  depth + 2
                );
              }
            }
          }
        }
      };

      for (const r of tbl.rows) {
        const physicalCells = r.cells.filter((c) => !c.isSpanPlaceholder);
        const nonEmptyCells = physicalCells.filter(
          (c) => c.text.trim() !== "" || (c.nestedTables?.length ?? 0) > 0
        );
        if (nonEmptyCells.length === 0) continue;

        if (physicalCells.length === 2) {
          const c0 = physicalCells[0];
          const c1 = physicalCells[1];
          const t0 = c0.text.trim().replace(/\r?\n/g, " ");
          const t1 = c1.text.trim().replace(/\r?\n/g, " ");
          const span0 =
            c0.colSpan && c0.colSpan > 1 ? ` (span=${c0.colSpan})` : "";
          const span1 =
            c1.colSpan && c1.colSpan > 1 ? ` (span=${c1.colSpan})` : "";
          const vm0 = c0.rowSpan === "continue" ? " [vMerge]" : "";
          const vm1 = c1.rowSpan === "continue" ? " [vMerge]" : "";
          const idx0 = c0.physicalCellIndex ?? c0.cellIndex;
          const idx1 = c1.physicalCellIndex ?? c1.cellIndex;
          lines.push(
            `- [T${tbl.index}.R${r.rowIndex}.C${idx0}] ${t0}${span0}${vm0} -> [T${tbl.index}.R${r.rowIndex}.C${idx1}] ${t1 || "[vazio]"}${span1}${vm1}`
          );
        } else {
          const rowParts = physicalCells.map((c) => {
            const spanStr =
              c.colSpan && c.colSpan > 1 ? ` (span=${c.colSpan})` : "";
            const vmStr = c.rowSpan === "continue" ? " [vMerge]" : "";
            const txt = c.text.trim().replace(/\r?\n/g, " ") || "[vazio]";
            const cIdx = c.physicalCellIndex ?? c.cellIndex;
            return `[T${tbl.index}.R${r.rowIndex}.C${cIdx}] ${txt}${spanStr}${vmStr}`;
          });
          lines.push(`- [T${tbl.index}.R${r.rowIndex}] ${rowParts.join(" | ")}`);
        }

        for (const c of physicalCells) {
          if (c.nestedTables && c.nestedTables.length > 0) {
            const cIdx = c.physicalCellIndex ?? c.cellIndex;
            renderNestedTables(`T${tbl.index}.R${r.rowIndex}.C${cIdx}`, c.nestedTables, 1);
          }
        }
      }
      lines.push("");
    }
  }

  return lines.join("\n").trim() + "\n";
}

export function generateTextLinearAuditViewMarkdown(
  fileName: string,
  paragraphs: BodyParagraphInfo[],
  cartography: DocumentCartography,
  isMarkdown: boolean
): string {
  let md = `# Mapa Estrutural — ${fileName}\n\n`;
  md += `> ℹ️ **AVISO DE INGESTÃO:** Documento de ${
    isMarkdown ? "Markdown (.md)" : "Texto Puro (.txt)"
  } inspecionado com sucesso. Para máxima fidelidade visual, metadados OpenXML e parametrização de templates, recomenda-se que as minutas originais em formato binário (.docx / .pdf) estejam presentes na pasta .user_uploaded ou inputs/.\n\n`;
  md += renderStructuralCartographyBlock(cartography).join("\n");
  md += "\n\n---\n\n## Bloco 2: Leitura Sequencial Integral\n\n";

  for (const p of paragraphs) {
    if (!p.text) continue;
    md += `[P${p.index}] ${p.text}\n\n`;
  }

  return md;
}
