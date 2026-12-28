import type {
  PdfExtractionResult,
  BodyParagraphInfo,
  TableInfo,
  DocxTocMap,
  OutlineHeadingItem,
  PageSignalItem,
  ImpugnationZoneId,
  ImpugnationZoneHit,
  ImpugnationZonesMap,
  DocumentCartography,
} from "../types/index.ts";
import {
  type IndexedLineEntry,
  ALL_IMPUGNATION_ZONE_IDS,
  ZONE_DEFINITIONS,
  BUDGET_SIGNALS,
  TECH_SPEC_SIGNALS,
  normalizeText,
  matchesKeywordRule,
  formatSnippet90,
} from "./cartography_rules.ts";

import {
  detectOutlineHeadingsLayered,
  isHeadingCandidate,
} from "./cartography_headings.ts";

export { type IndexedLineEntry, ALL_IMPUGNATION_ZONE_IDS } from "./cartography_rules.ts";
export { isHeadingCandidate } from "./cartography_headings.ts";
export * from "./cartography_markdown.ts";

export function detectOutlineHeadings(
  entries: IndexedLineEntry[]
): OutlineHeadingItem[] {
  return detectOutlineHeadingsLayered({ entries });
}

export function detectPageSignals(
  entries: IndexedLineEntry[]
): PageSignalItem[] {
  // Agrupa por página (em PDF) ou em blocos lógicos (em DOCX)
  const groups = new Map<
    string,
    { page?: number; items: IndexedLineEntry[] }
  >();

  for (const entry of entries) {
    const key =
      entry.page !== undefined
        ? `PAG_${String(entry.page).padStart(3, "0")}`
        : entry.coord.startsWith("[T")
        ? entry.coord.split(".")[0] + "]"
        : "CORPO_DOCX";
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(entry);
    } else {
      groups.set(key, { page: entry.page, items: [entry] });
    }
  }

  const signals: PageSignalItem[] = [];

  for (const [, group] of groups.entries()) {
    let budgetScore = 0;
    let techScore = 0;
    const budgetStrongSet = new Set<string>();
    const budgetDistinctSet = new Set<string>();
    const techStrongSet = new Set<string>();
    const techDistinctSet = new Set<string>();
    const matchedBudgetSet = new Set<string>();
    const matchedTechSet = new Set<string>();
    let firstMatchedCoord: string | null = null;
    let lastMatchedCoord: string | null = null;

    for (const item of group.items) {
      const norm = normalizeText(item.text);
      let lineMatched = false;

      for (const rule of BUDGET_SIGNALS) {
        if (matchesKeywordRule(norm, rule)) {
          budgetScore++;
          budgetDistinctSet.add(rule.label);
          if (rule.strength === "strong") budgetStrongSet.add(rule.label);
          matchedBudgetSet.add(rule.label);
          lineMatched = true;
        }
      }

      for (const rule of TECH_SPEC_SIGNALS) {
        if (matchesKeywordRule(norm, rule)) {
          techScore++;
          techDistinctSet.add(rule.label);
          if (rule.strength === "strong") techStrongSet.add(rule.label);
          matchedTechSet.add(rule.label);
          lineMatched = true;
        }
      }

      if (lineMatched) {
        if (!firstMatchedCoord) firstMatchedCoord = item.coord;
        lastMatchedCoord = item.coord;
      }
    }

    // Ajuste #4: exige strongDistinct >= 1 em cada eixo qualificado (elimina ruído de Item/Quantidade/garantia de isolados)
    const budgetQualifies =
      budgetStrongSet.size >= 2 ||
      (budgetStrongSet.size >= 1 && budgetScore >= 2 && budgetDistinctSet.size >= 2) ||
      (budgetStrongSet.size >= 1 && budgetScore >= 3);
    const techQualifies =
      techStrongSet.size >= 2 ||
      (techStrongSet.size >= 1 && techScore >= 2 && techDistinctSet.size >= 2) ||
      (techStrongSet.size >= 1 && techScore >= 3);

    if (budgetQualifies || techQualifies) {
      const startCoord = firstMatchedCoord || group.items[0].coord;
      const endCoord =
        lastMatchedCoord || group.items[group.items.length - 1].coord;
      const coord_range =
        startCoord === endCoord ? startCoord : `${startCoord}..${endCoord}`;

      let signal_type: PageSignalItem["signal_type"] = "MISTO";
      const matchedSet = new Set<string>();
      if (budgetQualifies && !techQualifies) {
        signal_type = "ORCAMENTO_ITENS";
        for (const t of matchedBudgetSet) matchedSet.add(t);
      } else if (!budgetQualifies && techQualifies) {
        signal_type = "ESPECIFICACAO_TECNICA";
        for (const t of matchedTechSet) matchedSet.add(t);
      } else {
        for (const t of matchedBudgetSet) matchedSet.add(t);
        for (const t of matchedTechSet) matchedSet.add(t);
      }

      signals.push({
        ...(group.page !== undefined ? { page: group.page } : {}),
        coord_range,
        signal_type,
        budget_score: budgetScore,
        tech_spec_score: techScore,
        matched_terms: Array.from(matchedSet),
      });
    }
  }

  return signals;
}

export function detectImpugnationZones(
  entries: IndexedLineEntry[],
  headings: OutlineHeadingItem[]
): ImpugnationZonesMap {
  const zones: ImpugnationZonesMap = {
    Z1_AGRUPAMENTO_CONSORCIO_SUBCONTRATACAO: [],
    Z2_QUALIFICACAO_TECNICA_ATESTADOS: [],
    Z3_QUALIFICACAO_ECONOMICA_GARANTIAS: [],
    Z4_VISTORIA_VISITA_TECNICA: [],
    Z5_AMOSTRA_POC_HOMOLOGACAO: [],
    Z6_VINCULO_FABRICANTE_SOLIDARIEDADE: [],
    Z7_DIRECIONAMENTO_OCULTO_DATASHEET_TRAP: [],
    Z8_PRAZOS_ENTREGA_SLA_GARANTIA: [],
    Z9_EQUIPE_CERTIFICACOES_SEDE: [],
    Z10_PRECOS_EXEQUIBILIDADE_PLANILHA: [],
    Z11_PAGAMENTO_REAJUSTE_IMR_SANCOES: [],
    Z12_MAPA_CRUZADO_MULTIPECA: [],
    Z13_MARCA_EXPLICITA_PADRONIZACAO_NICHO: [],
    Z14_METRICA_UNIDADE_MEDIDA_E_LICENCIAMENTO: [],
  };

  const headingByCoord = new Map<string, string>();
  for (const h of headings) {
    headingByCoord.set(h.coord, h.title);
  }

  let currentSection = "";

  // Rastreia ocorrências por zona em diferentes regiões/seções para Z12_MAPA_CRUZADO_MULTIPECA
  const zoneRegions = new Map<
    Exclude<ImpugnationZoneId, "Z12_MAPA_CRUZADO_MULTIPECA">,
    Array<{
      coord: string;
      section: string;
      page?: number;
      lineIdx: number;
      keyword: string;
      snippet: string;
    }>
  >();

  entries.forEach((entry, idx) => {
    const matchedHeading = headingByCoord.get(entry.coord);
    if (matchedHeading && matchedHeading.trim().length >= 3) {
      currentSection = matchedHeading.trim();
    }

    const norm = normalizeText(entry.text);
    const snippet = formatSnippet90(entry.text);

    for (const zDef of ZONE_DEFINITIONS) {
      const matchedKeywords: string[] = [];
      for (const kw of zDef.keywords) {
        if (matchesKeywordRule(norm, kw)) {
          matchedKeywords.push(kw.label);
        }
      }

      if (matchedKeywords.length > 0) {
        const primaryKeyword = matchedKeywords.join(", ");
        zones[zDef.id].push({
          coord: entry.coord,
          keyword: primaryKeyword,
          snippet,
          section: currentSection,
        });

        const list = zoneRegions.get(zDef.id) || [];
        list.push({
          coord: entry.coord,
          section: currentSection,
          page: entry.page,
          lineIdx: idx,
          keyword: primaryKeyword,
          snippet,
        });
        zoneRegions.set(zDef.id, list);
      }
    }
  });

  // Popula Z12_MAPA_CRUZADO_MULTIPECA quando o mesmo tema/zona aparece em seções/peças ou páginas distintas
  for (const zDef of ZONE_DEFINITIONS) {
    const occs = zoneRegions.get(zDef.id);
    if (!occs || occs.length < 2) continue;

    const first = occs[0];
    // Procura ocorrência posterior em outra seção estrutural, outra página ou distante (>= 3 linhas)
    const distant = occs.find(
      (o) =>
        o.coord !== first.coord &&
        ((Boolean(o.section) && Boolean(first.section) && o.section !== first.section) ||
          (o.page !== undefined && first.page !== undefined && o.page !== first.page) ||
          Math.abs(o.lineIdx - first.lineIdx) >= 3)
    );

    if (distant) {
      const firstLabel = first.section ? ` (${first.section})` : "";
      const distantLabel = distant.section ? ` (${distant.section})` : "";
      const crossSnippet = formatSnippet90(
        `${zDef.shortTheme} em ${first.coord}${firstLabel} e ${distant.coord}${distantLabel}`
      );
      const crossSection =
        first.section && distant.section
          ? `${first.section} -> ${distant.section}`
          : first.section || distant.section || "";
      zones.Z12_MAPA_CRUZADO_MULTIPECA.push({
        coord: `${first.coord} <-> ${distant.coord}`,
        keyword: zDef.shortTheme,
        snippet: crossSnippet,
        section: crossSection,
      });
    }
  }

  return zones;
}

export function buildPdfCartography(
  extraction: PdfExtractionResult
): DocumentCartography {
  const entries: IndexedLineEntry[] = extraction.lines.map((l) => ({
    coord: l.bracket_coord,
    text: l.text,
    page: l.page,
    line: l.line,
  }));

  const outline_headings = detectOutlineHeadingsLayered({
    entries,
    pdfOutline: extraction.pdf_outline,
    structTreeHeadings: extraction.struct_tree_headings,
    lineTypographyMeta: extraction.line_typography_meta,
    bodyFontSize: extraction.body_font_size,
    pageCount: extraction.pageCount,
  });
  const page_signals = detectPageSignals(entries);
  const impugnation_zones = detectImpugnationZones(entries, outline_headings);

  return {
    outline_headings,
    page_signals,
    impugnation_zones,
  };
}

export function buildDocxCartography(
  paragraphs: BodyParagraphInfo[],
  tables: TableInfo[],
  _tocMap?: DocxTocMap
): DocumentCartography {
  const entries: IndexedLineEntry[] = [];

  for (const p of paragraphs) {
    const txt = p.text.trim();
    if (!txt) continue;
    const coord = `[P${p.index}]`;
    const isMdPart = (p as { part?: string }).part === "text";
    const isExplicitStyle = Boolean(p.isHeadingStyle || p.outlineLevel !== undefined);
    // Itens de lista numerada (<w:numPr>) sem estilo de título não viram heading explícito
    const isListOnly = Boolean(p.numbering && !isExplicitStyle);
    entries.push({
      coord,
      text: txt,
      isExplicitHeading: isExplicitStyle,
      ...(p.outlineLevel !== undefined ? { headingLevel: p.outlineLevel + 1 } : {}),
      ...(isExplicitStyle ? { headingSource: isMdPart ? "markdown" : "docx_style" } : {}),
      ...(isListOnly && p.numbering && p.numbering.level >= 1 ? { isListItem: true } : {}),
    });
  }

  for (const tbl of tables) {
    for (const row of tbl.rows) {
      const nonEmpty = row.cells.filter((c) => c.text.trim() !== "");
      if (nonEmpty.length === 0) continue;
      const joined = nonEmpty
        .map((c) => c.text.trim().replace(/\r?\n/g, " "))
        .join(" | ");
      entries.push({
        coord: `[T${tbl.index}.R${row.rowIndex}]`,
        text: joined,
        isTableRow: true,
      });
    }
  }

  const outline_headings = detectOutlineHeadingsLayered({ entries });
  const page_signals = detectPageSignals(entries);
  const impugnation_zones = detectImpugnationZones(entries, outline_headings);

  return {
    outline_headings,
    page_signals,
    impugnation_zones,
  };
}
