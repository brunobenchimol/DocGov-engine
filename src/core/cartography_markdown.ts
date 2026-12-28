import type {
  ImpugnationZoneId,
  DocumentCartography,
  ExtractedPdfImageAsset,
  PdfExtractionResult,
} from "../types/index.ts";
import { VERSION } from "../constants/index.ts";
import { formatAssetAnchorLine } from "../utils/pdf/forensic_cross_audit.ts";
import { ALL_IMPUGNATION_ZONE_IDS } from "./cartography_rules.ts";
import { buildBalancedRadarLines, byteLen } from "./cartography_hotspots_budget.ts";
export interface CompactPageSignalInput {
  page?: number;
  coord_range: string;
  signal_type: string;
  matched_terms: string[];
}

export function compactSequentialPageSignals(
  signals: CompactPageSignalInput[],
  maxTerms: number = 6,
  indent: string = "  "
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
      termsArr.length <= maxTerms
        ? termsArr.join(", ")
        : `${termsArr.slice(0, maxTerms).join(", ")} +${termsArr.length - maxTerms}`;
    out.push(`${indent}- **${label}** [${g.signalType}] — Termos: ${shownTerms}`);
  }

  for (const sig of unnumbered) {
    const shownTerms =
      sig.matched_terms.length <= maxTerms
        ? sig.matched_terms.join(", ")
        : `${sig.matched_terms.slice(0, maxTerms).join(", ")} +${sig.matched_terms.length - maxTerms}`;
    out.push(`${indent}- **${sig.coord_range}** [${sig.signal_type}] — Termos: ${shownTerms}`);
  }

  return out;
}

export function renderStructuralCartographyBlock(
  cartography: DocumentCartography
): string[] {
  const lines: string[] = [];

  lines.push("## Bloco 1: Mapa Cartográfico Estrutural");
  lines.push("");

  // 1.1 Esqueleto de Títulos e Fronteiras
  lines.push("### 1.1. Esqueleto de Títulos e Fronteiras (`outline_headings`)");
  if (cartography.outline_headings.length === 0) {
    lines.push("- *(Nenhum título estrutural destacado)*");
  } else {
    for (const h of cartography.outline_headings) {
      lines.push(`- **${h.coord}** ${h.title}`);
    }
  }
  lines.push("");

  // 1.2 Densidade Técnica e Tabelas de Itens
  lines.push("### 1.2. Densidade Técnica e Tabelas de Itens (`page_signals`)");
  if (cartography.page_signals.length === 0) {
    lines.push("- *(Sem sinais de alta densidade orçamentária/técnica)*");
  } else {
    lines.push(...compactSequentialPageSignals(cartography.page_signals, 6, ""));
  }
  lines.push("");

  return lines;
}

export function renderImpugnationRadarBlock(
  cartography: DocumentCartography
): string[] {
  const lines: string[] = [];

  // 1.3 Radar Léxico das 14 Zonas de Impugnação
  lines.push("### 1.3. Radar Léxico das 14 Zonas de Impugnação (`Z1` a `Z14`)");
  for (const zoneId of ALL_IMPUGNATION_ZONE_IDS) {
    const hits = cartography.impugnation_zones[zoneId] || [];
    if (hits.length === 0) {
      lines.push(`- **${zoneId}**: *(0 ocorrências)*`);
    } else {
      lines.push(`- **${zoneId}** (${hits.length} ocorrência(s)):`);
      for (const hit of hits) {
        lines.push(`  - \`${hit.coord}\` [${hit.keyword}]: "${hit.snippet}"`);
      }
    }
  }
  lines.push("");

  return lines;
}

export interface HotspotsDossierOptions {
  maxBytes?: number;
  structuralMapRef?: string;
}

const DEFAULT_HOTSPOTS_MAX_BYTES = 18 * 1024; // 18432 B

/**
 * Geração do Dossiê Executivo de Hotspots (state/dossie_hotspots_<stem>.md):
 * Sem duplicar Blocos 1.1/1.2 (aponta em 1 linha para mapa_estrutural_<stem>.md),
 * reserva >= 85% dos 18 KB às 14 Zonas (cota mínima + round-robin) e janelas ±12L.
 */
export function generateHotspotsDossierMarkdown(
  docName: string,
  extraction: PdfExtractionResult,
  cartography: DocumentCartography,
  extractedImagesManifest?: Array<Omit<ExtractedPdfImageAsset, "png_data">>,
  options?: HotspotsDossierOptions
): string {
  const maxBytes = options?.maxBytes ?? DEFAULT_HOTSPOTS_MAX_BYTES;
  const stem = docName.replace(/\.[^.]+$/, "");
  const mapRef = options?.structuralMapRef ?? `mapa_estrutural_${stem}.md`;

  const headerLines: string[] = [
    `# Dossiê Executivo de Hotspots: ${docName}`,
    `> Dossiê condensado gerado por docgov-engine v${VERSION} (${extraction.pageCount} página(s), ${extraction.lineCount} linha(s), teto 18 KB).`,
    `> Consolidação das 14 Zonas de Impugnação (Z1..Z14) e janelas de contexto (±12 linhas) para triagem em turno único.`,
    "",
    "## Bloco 1: Mapa Cartográfico Estrutural e Radar das 14 Zonas de Impugnação",
    `> *Esqueleto completo (\`outline_headings\`) e sinais de densidade (\`page_signals\`) em \`${mapRef}\` (omitidos aqui para reservar >= 85% dos 18 KB às 14 Zonas e às janelas ±12L).*`,
    "",
  ];

  const bloco2Header = "## Bloco 2: Janelas Expandidas dos Hotspots (±12 Linhas de Contexto)";
  const fixedBytes =
    byteLen(headerLines.join("\n")) +
    byteLen(`\n${bloco2Header}\n\n`) +
    120; // reserva margem para rodapé de truncamento se necessário
  const contentBudget = Math.max(2048, maxBytes - fixedBytes);

  const lineIndexByBracket = new Map<string, number>();
  extraction.lines.forEach((l, idx) => {
    lineIndexByBracket.set(l.bracket_coord, idx);
  });

  interface TargetTrigger {
    lineIdx: number;
    zoneId?: ImpugnationZoneId;
    keyword?: string;
    signalType?: string;
  }

  const triggersByLine = new Map<number, TargetTrigger[]>();
  const addTrigger = (lineIdx: number, trigger: TargetTrigger) => {
    const list = triggersByLine.get(lineIdx) || [];
    list.push(trigger);
    triggersByLine.set(lineIdx, list);
  };

  for (const zoneId of ALL_IMPUGNATION_ZONE_IDS) {
    const hits = cartography.impugnation_zones[zoneId] || [];
    for (const hit of hits) {
      const singleCoord =
        hit.coord.startsWith("[") && hit.coord.endsWith("]")
          ? hit.coord
          : `[${hit.coord}]`;
      if (lineIndexByBracket.has(singleCoord)) {
        const lIdx = lineIndexByBracket.get(singleCoord)!;
        addTrigger(lIdx, { lineIdx: lIdx, zoneId, keyword: hit.keyword });
      } else {
        const matches = hit.coord.match(/\[(?:PAG_\d+\s*\|\s*L\d+|P\d+|T\d+\.R\d+)\]/g);
        if (matches) {
          for (const m of matches) {
            if (lineIndexByBracket.has(m)) {
              const lIdx = lineIndexByBracket.get(m)!;
              addTrigger(lIdx, { lineIdx: lIdx, zoneId, keyword: hit.keyword });
            }
          }
        }
      }
    }
  }

  const triggerLineIndices = Array.from(triggersByLine.keys()).sort((a, b) => a - b);

  const assetsByPage = new Map<number, Array<Omit<ExtractedPdfImageAsset, "png_data">>>();
  for (const asset of extractedImagesManifest || []) {
    const list = assetsByPage.get(asset.page) || [];
    list.push(asset);
    assetsByPage.set(asset.page, list);
  }
  const emittedAssetPages = new Set<number>();

  // Reserva de anexos visuais fora do orçamento de texto se houver
  const totalAssetReserve =
    assetsByPage.size > 0
      ? byteLen(
          Array.from(assetsByPage.values())
            .flat()
            .map((a) => `- ${formatAssetAnchorLine(a)}`)
            .join("\n")
        ) + 80
      : 0;
  const usableBudget = Math.max(1536, contentBudget - totalAssetReserve);

  // Bloco 1.3: até 44% do orçamento útil; sobra reverte automaticamente ao Bloco 2
  const radarTargetBudget = Math.floor(usableBudget * 0.44);
  const radarLines = buildBalancedRadarLines(cartography, radarTargetBudget);
  const usedRadarBytes = byteLen(radarLines.join("\n"));
  const windowsBudget = Math.max(512, usableBudget - usedRadarBytes);

  const lines: string[] = [...headerLines, ...radarLines, bloco2Header, ""];

  if (triggerLineIndices.length === 0) {
    lines.push(
      "- *(Nenhum ponto de atenção ou zona de impugnação detectada nos parâmetros do radar)*"
    );
    if (assetsByPage.size > 0) {
      lines.push("");
      lines.push("### Anexos Visuais Extraídos (Assets Multimodais)");
      for (const pageNum of Array.from(assetsByPage.keys()).sort((a, b) => a - b)) {
        for (const asset of assetsByPage.get(pageNum) || []) {
          lines.push(`- ${formatAssetAnchorLine(asset)}`);
        }
      }
    }
    lines.push("");
    return lines.join("\n").trim() + "\n";
  }

  // Constrói intervalos ±12 linhas e funde sobreposições
  interface HotspotInterval {
    start: number;
    end: number;
    triggers: TargetTrigger[];
    origIdx: number;
    zoneSet: Set<string>;
  }

  const rawIntervals = triggerLineIndices.map((lIdx) => ({
    start: Math.max(0, lIdx - 12),
    end: Math.min(extraction.lines.length - 1, lIdx + 12),
    triggers: triggersByLine.get(lIdx) || [],
  }));

  const mergedIntervals: HotspotInterval[] = [];
  for (const curr of rawIntervals) {
    if (mergedIntervals.length === 0) {
      mergedIntervals.push({ ...curr, origIdx: 0, zoneSet: new Set() });
    } else {
      const last = mergedIntervals[mergedIntervals.length - 1];
      if (curr.start <= last.end + 1) {
        last.end = Math.max(last.end, curr.end);
        last.triggers.push(...curr.triggers);
      } else {
        mergedIntervals.push({
          ...curr,
          origIdx: mergedIntervals.length,
          zoneSet: new Set(),
        });
      }
    }
  }
  for (const block of mergedIntervals) {
    for (const t of block.triggers) {
      if (t.zoneId) block.zoneSet.add(t.zoneId);
    }
  }

  const renderBlock = (
    block: HotspotInterval,
    displayIdx: number,
    radiusOverride?: number
  ): { text: string; pages: number[] } => {
    let start = block.start;
    let end = block.end;
    if (radiusOverride !== undefined) {
      const firstTrig = Math.min(...block.triggers.map((t) => t.lineIdx));
      start = Math.max(block.start, firstTrig - radiusOverride);
      end = Math.min(block.end, firstTrig + radiusOverride);
    }
    const startCoord = extraction.lines[start].bracket_coord;
    const endCoord = extraction.lines[end].bracket_coord;
    const triggerLabels = new Set<string>();
    for (const t of block.triggers) {
      if (t.zoneId) triggerLabels.add(t.zoneId);
      if (t.signalType) triggerLabels.add(t.signalType);
    }
    const out: string[] = [
      `### Hotspot ${displayIdx}: ${startCoord} .. ${endCoord} [${Array.from(triggerLabels).join(", ")}]`,
      "",
    ];
    const pages = new Set<number>();
    for (let i = start; i <= end; i++) pages.add(extraction.lines[i].page);
    for (const pNum of Array.from(pages).sort((a, b) => a - b)) {
      const pAssets = assetsByPage.get(pNum);
      if (pAssets && pAssets.length > 0 && !emittedAssetPages.has(pNum)) {
        for (const asset of pAssets) out.push(`- ${formatAssetAnchorLine(asset)}`);
      }
    }
    for (let i = start; i <= end; i++) {
      const lineItem = extraction.lines[i];
      const triggersOnLine = triggersByLine.get(i);
      if (triggersOnLine && triggersOnLine.length > 0) {
        const markerNotes = triggersOnLine
          .map((t) => (t.zoneId ? `${t.zoneId} ("${t.keyword}")` : t.signalType))
          .join(" | ");
        out.push(`- **${lineItem.bracket_coord}** ${lineItem.text}   *(ALVO: ${markerNotes})*`);
      } else {
        out.push(`- ${lineItem.bracket_coord} ${lineItem.text}`);
      }
    }
    out.push("", "---", "");
    return { text: out.join("\n"), pages: Array.from(pages) };
  };

  // Tentativa 1: todos os blocos ±12L cabem no orçamento
  const fullRendered = mergedIntervals.map((b, idx) => renderBlock(b, idx + 1));
  const fullBlocksText = fullRendered.map((r) => r.text).join("\n");
  if (byteLen(fullBlocksText) <= windowsBudget) {
    for (const r of fullRendered) {
      for (const p of r.pages) {
        if (assetsByPage.has(p)) emittedAssetPages.add(p);
      }
      lines.push(r.text);
    }
  } else {
    // Tentativa 2: prioriza cobertura de zonas distintas antes de repetir blocos da mesma zona
    const coveredZones = new Set<string>();
    const chosen: HotspotInterval[] = [];
    const remaining = new Set<number>(mergedIntervals.map((_, i) => i));

    // Passo 1: primeiro bloco que cobre cada zona ainda não representada
    for (const zoneId of ALL_IMPUGNATION_ZONE_IDS) {
      if (coveredZones.has(zoneId)) continue;
      const idx = mergedIntervals.findIndex(
        (b, i) => remaining.has(i) && b.zoneSet.has(zoneId)
      );
      if (idx === -1) continue;
      chosen.push(mergedIntervals[idx]);
      remaining.delete(idx);
      for (const z of mergedIntervals[idx].zoneSet) coveredZones.add(z);
    }
    // Passo 2: demais blocos em ordem natural do documento
    for (let i = 0; i < mergedIntervals.length; i++) {
      if (remaining.has(i)) chosen.push(mergedIntervals[i]);
    }

    let usedWinBytes = 0;
    const acceptedTexts: Array<{ origIdx: number; text: string }> = [];
    for (const block of chosen) {
      const dispNum = block.origIdx + 1;
      let rendered = renderBlock(block, dispNum);
      if (usedWinBytes + byteLen(rendered.text) > windowsBudget) {
        rendered = renderBlock(block, dispNum, 4);
      }
      if (usedWinBytes + byteLen(rendered.text) > windowsBudget) {
        rendered = renderBlock(block, dispNum, 1);
      }
      if (usedWinBytes + byteLen(rendered.text) <= windowsBudget) {
        usedWinBytes += byteLen(rendered.text);
        for (const p of rendered.pages) {
          if (assetsByPage.has(p)) emittedAssetPages.add(p);
        }
        acceptedTexts.push({ origIdx: block.origIdx, text: rendered.text });
      }
    }

    acceptedTexts.sort((a, b) => a.origIdx - b.origIdx);
    for (const item of acceptedTexts) lines.push(item.text);

    const omittedBlocks = mergedIntervals.length - acceptedTexts.length;
    if (omittedBlocks > 0) {
      lines.push(
        `> *[${omittedBlocks} janela(s) adicional(is) omitida(s) para respeitar o teto de 18 KB; consulte \`${mapRef}\` ou \`matriz_zonas_caso.md\`.]*`
      );
      lines.push("");
    }
  }

  const remainingAssetPages = Array.from(assetsByPage.keys())
    .filter((p) => !emittedAssetPages.has(p))
    .sort((a, b) => a - b);
  if (remainingAssetPages.length > 0) {
    lines.push("### Anexos Visuais Adicionais (Páginas Escaneadas / Visuais)");
    for (const pNum of remainingAssetPages) {
      for (const asset of assetsByPage.get(pNum) || []) {
        lines.push(`- ${formatAssetAnchorLine(asset)}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n").trim() + "\n";
}
