import { describe, expect, test } from "bun:test";
import { buildPdfCartography } from "../../src/core/cartography.ts";
import { isLexicalHeadingCandidate } from "../../src/core/cartography_headings.ts";
import type { PdfExtractionResult, PdfLineItem } from "../../src/types/index.ts";

function makePdf(
  pagesText: string[][],
  extra?: Partial<PdfExtractionResult>
): PdfExtractionResult {
  const pages = [];
  const lines: PdfLineItem[] = [];
  let lineNo = 0;
  for (let p = 0; p < pagesText.length; p++) {
    const pageNumber = p + 1;
    const pLines: PdfLineItem[] = [];
    for (const txt of pagesText[p]) {
      lineNo++;
      const coord = `PAG_${String(pageNumber).padStart(3, "0")} | L${String(lineNo).padStart(4, "0")}`;
      const item: PdfLineItem = {
        page: pageNumber,
        line: lineNo,
        coord,
        bracket_coord: `[${coord}]`,
        text: txt,
      };
      pLines.push(item);
      lines.push(item);
    }
    pages.push({ pageNumber, lines: pLines });
  }
  return {
    pageCount: pages.length,
    lineCount: lines.length,
    pages,
    lines,
    ...extra,
  };
}

describe("v2.0.7 — Cartografia PDF em 3 Camadas Aditivas e Filtro Léxico Purificado", () => {
  test("1. Camada 1 (outline) mescla aditivamente com Camadas 2/3 sem desligá-las", () => {
    const pdf = makePdf(
      [
        ["EDITAL DE PREGÃO ELETRÔNICO Nº 01/2026", "Texto comum do edital."],
        ["7 JULGAMENTO", "Critério de menor preço global."],
        ["Seção Sem Bookmark", "Detalhamento técnico relevante."],
      ],
      {
        pdf_outline: [
          { title: "EDITAL DE PREGÃO ELETRÔNICO Nº 01/2026", level: 1, targetPageNumber: 1 },
        ],
        body_font_size: 10,
        line_typography_meta: {
          1: { fontSize: 16, isBold: true },
          2: { fontSize: 10 },
          3: { fontSize: 12, isBold: true },
          4: { fontSize: 10 },
          5: { fontSize: 13.5 },
          6: { fontSize: 10 },
        },
      }
    );

    const cart = buildPdfCartography(pdf);
    const byTitle = new Map(cart.outline_headings.map((h) => [h.title, h]));

    expect(byTitle.get("EDITAL DE PREGÃO ELETRÔNICO Nº 01/2026")?.source).toBe("outline");
    expect(byTitle.get("7 JULGAMENTO")?.source).toBe("typography");
    expect(byTitle.get("Seção Sem Bookmark")?.source).toBe("typography");
  });

  test("2. PDF sem bookmarks detecta headings via fontSize acima da mediana e descarta running headers repetidos", () => {
    const pdf = makePdf(
      [
        ["ORGAO_CONTRATANTE - MINUTA PADRÃO", "Introdução", "Corpo regular página 1"],
        ["ORGAO_CONTRATANTE - MINUTA PADRÃO", "Seção de Prazos", "Corpo regular página 2"],
        ["ORGAO_CONTRATANTE - MINUTA PADRÃO", "Disposições de Vigência", "Corpo regular página 3"],
      ],
      {
        body_font_size: 10,
        line_typography_meta: {
          1: { fontSize: 10 },
          2: { fontSize: 14 },
          3: { fontSize: 10 },
          4: { fontSize: 10 },
          5: { fontSize: 14 },
          6: { fontSize: 10 },
          7: { fontSize: 10 },
          8: { fontSize: 14 },
          9: { fontSize: 10 },
        },
      }
    );

    const cart = buildPdfCartography(pdf);
    const titles = cart.outline_headings.map((h) => h.title);

    expect(titles).toContain("Introdução");
    expect(titles).toContain("Seção de Prazos");
    expect(titles).toContain("Disposições de Vigência");
    expect(titles).not.toContain("ORGAO_CONTRATANTE - MINUTA PADRÃO");
  });

  test("3. Camada 3 (fallback léxico) rejeita alíneas, datas, prosa quebrada e tabelas; aceita capítulos ALL CAPS sem ponto", () => {
    // Rejeições obrigatórias
    expect(isLexicalHeadingCandidate("i. o contratado deverá executar o serviço")).toBe(false);
    expect(isLexicalHeadingCandidate("ii. apresentação de certidão negativa")).toBe(false);
    expect(isLexicalHeadingCandidate("iv. declaração de inexistência de fatos")).toBe(false);
    expect(isLexicalHeadingCandidate("a) cumprir os prazos estabelecidos")).toBe(false);
    expect(isLexicalHeadingCandidate("b) manter preposto no local")).toBe(false);
    expect(isLexicalHeadingCandidate("15 de dezembro de 2026")).toBe(false);
    expect(isLexicalHeadingCandidate("10 dias úteis")).toBe(false);
    expect(isLexicalHeadingCandidate("10 DIAS")).toBe(false);
    expect(isLexicalHeadingCandidate("12 MESES")).toBe(false);
    expect(isLexicalHeadingCandidate("18.4.2. A contratada deverá manter sigilo absoluto sobre os dados.")).toBe(false);
    expect(isLexicalHeadingCandidate("1.1. O presente contrato tem por objeto")).toBe(false);
    expect(isLexicalHeadingCandidate("1.2. Do fornecimento de")).toBe(false);
    expect(isLexicalHeadingCandidate("1.3. Requisitos Técnicos", "exigidos para o item principal")).toBe(false);
    expect(isLexicalHeadingCandidate("6.1. A entrega ocorrerá no endereço indicado no termo de referência")).toBe(false);
    expect(isLexicalHeadingCandidate("habilitação exigidos no edital")).toBe(false);
    expect(isLexicalHeadingCandidate("obrigações; ou")).toBe(false);
    expect(isLexicalHeadingCandidate("OBJETO | DESCRIÇÃO | ANUAL R$")).toBe(false);

    // Aceitações obrigatórias (Ajuste #2 e macro-estrutura agnóstica)
    expect(isLexicalHeadingCandidate("7 JULGAMENTO")).toBe(true);
    expect(isLexicalHeadingCandidate("10 HABILITAÇÃO")).toBe(true);
    expect(isLexicalHeadingCandidate("11 RECURSOS")).toBe(true);
    expect(isLexicalHeadingCandidate("12 ADJUDICAÇÃO")).toBe(true);
    expect(isLexicalHeadingCandidate("ANEXO I - TERMO DE REFERÊNCIA")).toBe(true);
    expect(isLexicalHeadingCandidate("CLÁUSULA 2 - DA HABILITAÇÃO E QUALIFICAÇÃO TÉCNICA")).toBe(true);
    expect(isLexicalHeadingCandidate("MINUTA DE CONTRATO")).toBe(true);
    expect(isLexicalHeadingCandidate("ADENDO TÉCNICO Nº 01")).toBe(true);
    expect(isLexicalHeadingCandidate("ATA DE REGISTRO DE PREÇOS")).toBe(true);
    expect(isLexicalHeadingCandidate("1. Do Objeto")).toBe(true);
  });

  test("4. Higiene universal rejeita ruído mesmo quando vindo de outline, struct_tree ou typography (isBold)", () => {
    const noisyLines = [
      "EDITAL",
      "b) Localizar;",
      "ii. Resgate;",
      "A = (E/T) x100 ,",
      "11.4.22 A plataforma deve garantir disponibilidade contínua.",
      "seguintes adendos:",
      "Termo de Referência, pelo prazo de 12 meses.",
      "OBJETO | DESCRIÇÃO | ANUAL R$",
      "10 HABILITAÇÃO",
      "ANEXO I - TERMO DE REFERÊNCIA",
      "CLÁUSULA 1ª",
      "MINUTA DE CONTRATO",
    ];
    const pdf = makePdf(
      [noisyLines],
      {
        pdf_outline: noisyLines.map((t) => ({ title: t, level: 1, targetPageNumber: 1 })),
        struct_tree_headings: noisyLines.map((t) => ({ page: 1, level: 1, text: t })),
        body_font_size: 10,
        line_typography_meta: Object.fromEntries(
          noisyLines.map((_, idx) => [idx + 1, { fontSize: 12.5, isBold: true }])
        ),
      }
    );

    const cart = buildPdfCartography(pdf);
    const titles = cart.outline_headings.map((h) => h.title);

    // 100% dos macro-títulos sobrevivem
    expect(titles).toContain("EDITAL");
    expect(titles).toContain("10 HABILITAÇÃO");
    expect(titles).toContain("ANEXO I - TERMO DE REFERÊNCIA");
    expect(titles).toContain("CLÁUSULA 1ª");
    expect(titles).toContain("MINUTA DE CONTRATO");

    // 0 ruídos vazam de outline / struct_tree / typography
    expect(titles).not.toContain("b) Localizar;");
    expect(titles).not.toContain("ii. Resgate;");
    expect(titles).not.toContain("A = (E/T) x100 ,");
    expect(titles.some((t) => t.startsWith("11.4.22"))).toBe(false);
    expect(titles).not.toContain("seguintes adendos:");
    expect(titles).not.toContain("Termo de Referência, pelo prazo de 12 meses.");
    expect(titles.some((t) => t.includes(" | "))).toBe(false);
    expect(titles.length).toBe(5);
  });
});
