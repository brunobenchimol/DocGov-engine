import { describe, expect, test } from "bun:test";
import { ALL_IMPUGNATION_ZONE_IDS } from "../../src/core/cartography.ts";
import {
  generateCaseMasterIndexWithOffload,
  type MasterIndexEntry,
} from "../../src/tools/bootstrap/master_index_renderer.ts";
import {
  MASTER_INDEX_MAX_BYTES,
  compactSequentialPageSignals,
  formatArchiveSavedList,
} from "../../src/tools/bootstrap/master_index_sections.ts";

describe("Onda A3 — Vetor 5: indice_mestre_caso.md <= 16 KB, matriz_zonas_caso.md e faixas PAG", () => {
  test("1. formatArchiveSavedList limita a 5 nomes + +N", () => {
    const files = Array.from({ length: 8 }, (_, i) => ({
      originalName: `arq_${i + 1}.pdf`,
      savedAs: `arq_${i + 1}.pdf`,
      type: "pdf" as const,
      size: 1024,
    }));
    const text = formatArchiveSavedList(files);
    expect(text).toContain("`arq_1.pdf`");
    expect(text).toContain("`arq_5.pdf`");
    expect(text).not.toContain("`arq_6.pdf`");
    expect(text).toEndWith("+3");
  });

  test("2. compactSequentialPageSignals agrupa páginas contíguas em PAG_004–PAG_011", () => {
    const signals = [
      { page: 2, coord_range: "[PAG_002]", signal_type: "MISTO", matched_terms: ["item"] },
      ...Array.from({ length: 8 }, (_, i) => ({
        page: 4 + i,
        coord_range: `[PAG_${String(4 + i).padStart(3, "0")}]`,
        signal_type: "ORCAMENTO_ITENS",
        matched_terms: ["valor unitário", "quantidade"],
      })),
    ];
    const lines = compactSequentialPageSignals(signals);
    expect(lines.length).toBe(2);
    expect(lines[0]).toContain("PAG_002");
    expect(lines[1]).toContain("PAG_004–PAG_011");
  });

  test("3. Seção 2 gera tabela compacta de 14 linhas, offload <= 40 hits ausente e > 40 hits cria matriz_zonas_caso.md", () => {
    const makeEntry = (hitsPerZone: number): MasterIndexEntry => {
      const zones: MasterIndexEntry["impugnationZones"] = {};
      for (const z of ALL_IMPUGNATION_ZONE_IDS) {
        zones[z] = Array.from({ length: hitsPerZone }, (_, idx) => ({
          coord: `[PAG_${String(idx + 1).padStart(3, "0")} | L0001]`,
          keyword: "termo_chave",
          snippet: `Trecho longo de ocorrência número ${idx + 1} na zona ${z} para testar compactação.`,
        }));
      }
      return {
        fileName: "Edital_Completo.pdf",
        type: "pdf",
        volumeSummary: "120 págs",
        activeZonesCount: ALL_IMPUGNATION_ZONE_IDS.length,
        impugnationZones: zones,
        pageSignals: Array.from({ length: 8 }, (_, i) => ({
          page: 4 + i,
          coord_range: `[PAG_${String(4 + i).padStart(3, "0")}]`,
          signal_type: "ORCAMENTO_ITENS",
          matched_terms: ["planilha", "preço"],
        })),
      };
    };

    // Caso <= 40 hits: 14 zonas * 2 hits = 28 hits (sem offload)
    const small = generateCaseMasterIndexWithOffload("cases/caso_pequeno", [makeEntry(2)]);
    expect(small.totalZoneHits).toBe(28);
    expect(small.matrixOffloadMarkdown).toBeUndefined();
    expect(Buffer.byteLength(small.markdown, "utf8")).toBeLessThanOrEqual(MASTER_INDEX_MAX_BYTES);
    expect(small.markdown).toContain("| Zona | Hits | Documentos | Âncoras Inline (máx. 2) |");
    expect(small.markdown).toContain("PAG_004–PAG_011");

    // Caso > 40 hits: 14 zonas * 5 hits = 70 hits (com offload matriz_zonas_caso.md)
    const big = generateCaseMasterIndexWithOffload("cases/caso_grande", [makeEntry(5)]);
    expect(big.totalZoneHits).toBe(70);
    expect(big.matrixOffloadMarkdown).toBeDefined();
    expect(big.markdown).toContain("matriz_zonas_caso.md");
    expect(Buffer.byteLength(big.markdown, "utf8")).toBeLessThanOrEqual(MASTER_INDEX_MAX_BYTES);

    // Exatamente 14 linhas de dados na tabela Z1..Z14
    const zoneRows = big.markdown
      .split("\n")
      .filter((l) => /^\| `Z\d+_/.test(l));
    expect(zoneRows.length).toBe(14);
  });
});
