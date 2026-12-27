import { describe, expect, test } from "bun:test";
import {
  buildPdfCartography,
  compactSequentialPageSignals,
  detectPageSignals,
} from "../../src/core/cartography.ts";
import { generateCaseMasterIndexMarkdown } from "../../src/tools/bootstrap/master_index_renderer.ts";
import type { PdfExtractionResult } from "../../src/types/index.ts";

describe("v2.0.7 — Saneamento §3.2 (Densidade/Coocorrência Forte + Compactação en-dash)", () => {
  test("1. Termos fracos isolados (Item, Quantidade, Lote, garantia de) ou 1 único R$ NÃO disparam sinal", () => {
    const noiseOnly = detectPageSignals([
      { coord: "[PAG_001 | L0001]", page: 1, line: 1, text: "Item 1 - Quantidade por Lote conforme edital." },
      { coord: "[PAG_002 | L0002]", page: 2, line: 2, text: "Prazo de garantia de 12 meses contra defeitos." },
      { coord: "[PAG_003 | L0003]", page: 3, line: 3, text: "Multa mínima de R$ 500,00 por atraso." },
      { coord: "[PAG_004 | L0004]", page: 4, line: 4, text: "Item, Quantidade e Lote repetidos sem valor." },
      { coord: "[PAG_004 | L0005]", page: 4, line: 5, text: "Mais um Item de Lote na Quantidade pedida." },
    ]);
    expect(noiseOnly.length).toBe(0);
  });

  test("2. Coocorrência forte dispara ORCAMENTO_ITENS e compacta páginas contíguas em PAG_004–PAG_011", () => {
    const pages = Array.from({ length: 12 }, (_, idx) => {
      const p = idx + 1;
      if (p >= 4 && p <= 11) {
        return {
          pageNumber: p,
          lines: [
            {
              page: p,
              line: p * 10,
              coord: `PAG_${String(p).padStart(3, "0")} | L${String(p * 10).padStart(4, "0")}`,
              bracket_coord: `[PAG_${String(p).padStart(3, "0")} | L${String(p * 10).padStart(4, "0")}]`,
              text: "Quantidade: 10 | Valor Total: R$ 50.000,00",
            },
          ],
        };
      }
      return {
        pageNumber: p,
        lines: [
          {
            page: p,
            line: p * 10,
            coord: `PAG_${String(p).padStart(3, "0")} | L${String(p * 10).padStart(4, "0")}`,
            bracket_coord: `[PAG_${String(p).padStart(3, "0")} | L${String(p * 10).padStart(4, "0")}]`,
            text: "Item e Quantidade sem valores.",
          },
        ],
      };
    });

    const extraction: PdfExtractionResult = {
      pageCount: 12,
      lineCount: 12,
      pages,
      lines: pages.flatMap((p) => p.lines),
    };
    const cart = buildPdfCartography(extraction);
    expect(cart.page_signals.length).toBe(8);
    expect(cart.page_signals.every((s) => s.signal_type === "ORCAMENTO_ITENS")).toBe(true);

    const compact = compactSequentialPageSignals(cart.page_signals);
    expect(compact.length).toBe(1);
    expect(compact[0]).toContain("PAG_004–PAG_011");

    const masterMd = generateCaseMasterIndexMarkdown("/tmp/caso_sinal", [
      {
        fileName: "planilha.pdf",
        type: "pdf",
        status: "inspected",
        sizeBytes: 10240,
        volumeSummary: "12 pág., 12L",
        activeZonesCount: 0,
        impugnationZones: {},
        pageSignals: cart.page_signals,
      },
    ]);
    expect(masterMd).toContain("PAG_004–PAG_011");
  });

  test("3. 1 termo forte + 2 fracos (strongDistinct=1, totalHits=3) também qualifica", () => {
    const signals = detectPageSignals([
      { coord: "[PAG_001 | L0001]", page: 1, line: 1, text: "Item 1 - Quantidade: 5 - Valor: R$ 1.200,00" },
    ]);
    expect(signals.length).toBe(1);
    expect(signals[0].signal_type).toBe("ORCAMENTO_ITENS");
  });
});
