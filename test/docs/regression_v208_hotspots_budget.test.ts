import { describe, expect, it } from "bun:test";
import { generateHotspotsDossierMarkdown } from "../../src/core/cartography_markdown.ts";
import { ALL_IMPUGNATION_ZONE_IDS } from "../../src/core/cartography_rules.ts";
import { HOTSPOTS_DOSSIER_MAX_BYTES } from "../../src/tools/inspect/audit_view_split.ts";
import type {
  DocumentCartography,
  ImpugnationZoneId,
  PdfExtractionResult,
  PdfLineItem,
} from "../../src/types/index.ts";

describe("v2.0.8 Regressão Bug D — Orçamento Balanceado de dossie_hotspots_*.md (<= 18 KB)", () => {
  it("PDF 95 págs. com > 110 headings e 12 zonas ativas: sem duplicar Blocos 1.1/1.2, preserva todas as zonas e Bloco 2 (±12L)", () => {
    const lines: PdfLineItem[] = [];
    const pages: PdfExtractionResult["pages"] = [];
    let globalLine = 0;

    for (let p = 1; p <= 95; p++) {
      const pLines: PdfLineItem[] = [];
      for (let k = 1; k <= 6; k++) {
        globalLine++;
        const coord = `PAG_${String(p).padStart(3, "0")} | L${String(globalLine).padStart(4, "0")}`;
        const item: PdfLineItem = {
          page: p,
          line: globalLine,
          coord,
          bracket_coord: `[${coord}]`,
          text: `Texto tecnico padrao do ORGAO_CONTRATANTE pagina ${p} linha ${k} para compor contexto realista.`,
        };
        pLines.push(item);
        lines.push(item);
      }
      pages.push({ pageNumber: p, lines: pLines });
    }

    const outline_headings = Array.from({ length: 120 }, (_, i) => ({
      coord: `[PAG_${String((i % 95) + 1).padStart(3, "0")} | L${String(i * 4 + 1).padStart(4, "0")}]`,
      title: `SEÇÃO ESTRUTURAL LONGA ${i + 1} — DISPOSIÇÕES DETALHADAS DO INSTRUMENTO CONVOCATÓRIO`,
      page: (i % 95) + 1,
      line: i * 4 + 1,
      source: "lexical" as const,
    }));

    const activeZones: ImpugnationZoneId[] = ALL_IMPUGNATION_ZONE_IDS.slice(0, 12);
    const impugnation_zones = {} as DocumentCartography["impugnation_zones"];
    for (const z of ALL_IMPUGNATION_ZONE_IDS) impugnation_zones[z] = [];

    // Z1 tenta monopolizar com 80 hits
    for (let i = 0; i < 80; i++) {
      const ln = lines[i * 5];
      impugnation_zones.Z1_AGRUPAMENTO_CONSORCIO_SUBCONTRATACAO.push({
        coord: ln.bracket_coord,
        keyword: "lote único",
        snippet: `Exigencia de agrupamento em lote unico sem justificativa tecnica no item ${i + 1}.`,
        section: "OBJETO",
      });
    }
    // Z2..Z12 têm 3 hits cada em páginas distintas
    for (let zi = 1; zi < activeZones.length; zi++) {
      const zId = activeZones[zi];
      for (let h = 0; h < 3; h++) {
        const ln = lines[Math.min(lines.length - 1, zi * 30 + h * 15)];
        impugnation_zones[zId].push({
          coord: ln.bracket_coord,
          keyword: `kw_${zi}_${h}`,
          snippet: `Evidencia objetiva da zona ${zId} ocorrencia ${h + 1} no edital generico.`,
          section: `SECAO_${zi}`,
        });
      }
    }

    const extraction: PdfExtractionResult = {
      pageCount: 95,
      lineCount: lines.length,
      pages,
      lines,
    };
    const cartography: DocumentCartography = {
      outline_headings,
      page_signals: Array.from({ length: 40 }, (_, i) => ({
        page: i + 1,
        coord_range: `PAG_${String(i + 1).padStart(3, "0")}`,
        signal_type: "PLANILHA_ORCAMENTARIA",
        matched_terms: ["valor", "unitario", "total"],
      })),
      impugnation_zones,
    };

    const md = generateHotspotsDossierMarkdown("edital_grande.pdf", extraction, cartography);
    const bytes = Buffer.byteLength(md, "utf8");

    expect(bytes).toBeLessThanOrEqual(HOTSPOTS_DOSSIER_MAX_BYTES);
    // Não duplica integralmente Blocos 1.1 e 1.2
    expect(md).not.toContain("### 1.1. Esqueleto de Títulos");
    expect(md).not.toContain("### 1.2. Densidade Técnica");
    expect(md).toContain("mapa_estrutural_edital_grande.md");

    // Cabeçalhos obrigatórios e Bloco 2 preservado
    expect(md).toContain("# Dossiê Executivo de Hotspots: edital_grande.pdf");
    expect(md).toContain("### 1.3. Radar Léxico das 14 Zonas de Impugnação");
    expect(md).toContain("## Bloco 2: Janelas Expandidas dos Hotspots (±12 Linhas de Contexto)");
    expect(md).toContain("### Hotspot ");
    expect(md).toContain("*(ALVO:");

    // Todas as 12 zonas ativas presentes no dossiê (Z1 não monopolizou)
    for (const zId of activeZones) {
      expect(md).toContain(`- **${zId}**`);
    }
  });
});
