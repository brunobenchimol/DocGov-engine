import { describe, expect, it } from "bun:test";
import { detectOutlineHeadingsLayered } from "../../src/core/cartography_headings.ts";
import { detectImpugnationZones } from "../../src/core/cartography.ts";
import { buildZoneMatrixSections } from "../../src/tools/bootstrap/master_index_sections.ts";
import type { IndexedLineEntry } from "../../src/core/cartography_rules.ts";

describe("v2.0.8 Regressão Bug C — Sumário Pontilhado, Lista de Anexos, Número Quebrado e Zero Rótulo Fantasma", () => {
  it("1. Rejeita sumário dot-leader, exclui bloco contíguo ANEXO I..VII e recombina 3./4. quebrados com ':' opcional", () => {
    const entries: IndexedLineEntry[] = [
      { coord: "[PAG_001 | L0001]", page: 1, line: 1, text: "SUMÁRIO" },
      { coord: "[PAG_001 | L0002]", page: 1, line: 2, text: "1. INTRODUÇÃO ........ 4" },
      { coord: "[PAG_001 | L0003]", page: 1, line: 3, text: "2. DO OBJETO . . . . . 7" },
      { coord: "[PAG_001 | L0004]", page: 1, line: 4, text: "ANEXO I - TERMO DE REFERÊNCIA" },
      { coord: "[PAG_001 | L0005]", page: 1, line: 5, text: "ANEXO II - PLANILHA DE PREÇOS" },
      { coord: "[PAG_001 | L0006]", page: 1, line: 6, text: "ANEXO III - MODELO DE PROPOSTA" },
      { coord: "[PAG_001 | L0007]", page: 1, line: 7, text: "ANEXO IV - MINUTA DE CONTRATO" },
      { coord: "[PAG_001 | L0008]", page: 1, line: 8, text: "ANEXO V - DECLARAÇÕES" },
      { coord: "[PAG_001 | L0009]", page: 1, line: 9, text: "ANEXO VI - ACORDO DE NÍVEL" },
      { coord: "[PAG_001 | L0010]", page: 1, line: 10, text: "ANEXO VII - TERMO DE SIGILO" },
      {
        coord: "[PAG_001 | L0011]",
        page: 1,
        line: 11,
        text: "A licitação adotará julgamento por lote único para o ORGAO_CONTRATANTE.",
      },
      { coord: "[PAG_002 | L0012]", page: 2, line: 12, text: "3." },
      { coord: "[PAG_002 | L0013]", page: 2, line: 13, text: "DO ÓRGÃO:" },
      { coord: "[PAG_002 | L0014]", page: 2, line: 14, text: "4." },
      { coord: "[PAG_002 | L0015]", page: 2, line: 15, text: "DO OBJETO E DO PREÇO MAXIMO:" },
      {
        coord: "[PAG_002 | L0016]",
        page: 2,
        line: 16,
        text: "Veda-se a participação de empresas em consórcio na presente contratação.",
      },
    ];

    const headings = detectOutlineHeadingsLayered({ entries, pageCount: 2 });
    const titles = headings.map((h) => h.title);

    // Zero sumário pontilhado
    expect(titles.some((t) => /INTRODUÇÃO\s*\.{3,}|OBJETO\s*(?:\.\s*){3,}/i.test(t))).toBe(false);
    // Zero ANEXO I..VII vindo da lista contígua de capa
    expect(titles.some((t) => /^ANEXO\s+[IVX]+/i.test(t))).toBe(false);
    // Números isolados recombinados preservando ":" final
    expect(titles).toContain("3. DO ÓRGÃO:");
    expect(titles).toContain("4. DO OBJETO E DO PREÇO MAXIMO:");

    const zones = detectImpugnationZones(entries, headings);
    const z1Hits = zones.Z1_AGRUPAMENTO_CONSORCIO_SUBCONTRATACAO;
    expect(z1Hits.length).toBeGreaterThanOrEqual(2);
    // Hit da pág. 1 antes do 1º título real: sem rótulo fantasma [ANEXO VII] nem INICIO_DOCUMENTO
    expect(z1Hits[0].section).toBe("");
    // Hit da pág. 2 já sob seção real recombinada
    expect(z1Hits[1].section).toBe("4. DO OBJETO E DO PREÇO MAXIMO:");

    // matriz_zonas_caso.md: omite [RÓTULO] quando vazio (replica > 40 hits para acionar offload)
    const manyEntries = Array.from({ length: 45 }, (_, idx) => ({
      fileName: `doc_${idx}.pdf`,
      impugnationZones: zones,
    }));
    const { offloadMarkdown } = buildZoneMatrixSections(manyEntries as any);
    expect(offloadMarkdown).toBeDefined();
    expect(offloadMarkdown).not.toContain("[ANEXO VII]");
    expect(offloadMarkdown).not.toContain("[INICIO_DOCUMENTO]");
    expect(offloadMarkdown).toContain("`[PAG_001 | L0011]`");
    expect(offloadMarkdown).toContain("[4. DO OBJETO E DO PREÇO MAXIMO:]");
  });
});
