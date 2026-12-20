import { describe, test, expect, afterAll } from "bun:test";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import {
  processDocument,
  inspectDocx,
  buildDocxTemplate,
} from "../../src/index.ts";
import {
  createSampleRawDocx,
  createSuiteTempDir,
} from "../helpers/fixtures.ts";

describe("Testes Unitários: fill_docx_template (Listas Multinível Híbridas e Conversão Markdown -> <w:tbl>)", () => {
  const { tempDir, cleanup } = createSuiteTempDir("fill_template_multilevel");

  afterAll(() => {
    cleanup();
  });

  test("Motor Híbrido v0.7.0: Fora de tabela (<w:body>) deve criar word/numbering.xml (9 níveis + startOverride do capítulo pai + limpeza do prefixo literal) e dentro de tabela (<w:tc>) deve aplicar Hanging Indent com <w:r><w:tab/></w:r>, sincronizando inspect_docx e visao_auditoria", async () => {
    const hybridFolder = resolve(tempDir, "hybrid_list_v070_case");
    const inputsDir = resolve(hybridFolder, "inputs");
    const stateDir = resolve(hybridFolder, "state");
    const outputDir = resolve(hybridFolder, "output");
    mkdirSync(inputsDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true });
    mkdirSync(outputDir, { recursive: true });

    const rawDocx = resolve(inputsDir, "modelo_tr_orgao_contratante.docx");
    const templateDocx = resolve(stateDir, "template_tr.docx");
    const manifestFile = resolve(stateDir, "slots_manifest.json");
    const stateFile = resolve(stateDir, "estado_caso.json");
    const finalDocx = resolve(outputDir, "TR_ORGAO_CONTRATANTE.docx");

    const zip = new JSZip();
    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>`
    );
    zip.file(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
    );
    zip.file(
      "word/_rels/document.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
</Relationships>`
    );
    zip.file(
      "word/numbering.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`
    );
    zip.file(
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:rPr><w:b/></w:rPr><w:t>4. REQUISITOS DA CONTRATAÇÃO (ORGAO_CONTRATANTE)</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="BodyText"/></w:pPr>
      <w:r><w:t>Placeholder de subitens do capítulo 4 no texto corrido.</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Obrigações Específicas (MUNICIPIO_GENERICO)</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Placeholder de subitens dentro de célula de tabela.</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`
    );
    writeFileSync(rawDocx, await zip.generateAsync({ type: "nodebuffer" }));

    writeFileSync(
      manifestFile,
      JSON.stringify(
        {
          slots: [
            { coord: "P1", tag: "{{tr.requisitos_cap4}}" },
            { coord: "T0.R0.C1", tag: "{{tr.obrigacoes_tabela}}" },
          ],
        },
        null,
        2
      ),
      "utf-8"
    );
    await buildDocxTemplate(rawDocx, manifestFile, templateDocx);

    const stateData = {
      tr: {
        requisitos_cap4: [
          "**4.1. Sustentabilidade Ambiental:** A contratada deverá observar diretrizes federais.",
          "**4.1.1. Logística Reversa:** Descarte ambientalmente adequado de insumos.",
          "**4.1.2. Eficiência Energética:** Equipamentos com selo de baixo consumo.",
          "**4.2. Subcontratação:** Não será admitida a subcontratação do objeto principal.",
        ].join("\n"),
        obrigacoes_tabela: [
          "**1.1. Prazo de Entrega:** Até 15 dias úteis na sede do ORGAO_A.",
          "**1.1.1. Local de Recebimento:** Almoxarifado Central do ORGAO_B.",
          "  a) Conferência provisória no ato da entrega;",
          "  - Termo de recebimento definitivo em 5 dias.",
        ].join("\n"),
      },
    };
    writeFileSync(stateFile, JSON.stringify(stateData, null, 2), "utf-8");

    const fillRes = await processDocument(templateDocx, stateFile, finalDocx);
    expect(fillRes.success).toBe(true);
    expect(existsSync(finalDocx)).toBe(true);

    const outZip = await JSZip.loadAsync(readFileSync(finalDocx));
    const ctXml = await outZip.file("[Content_Types].xml")!.async("string");
    const relsXml = await outZip
      .file("word/_rels/document.xml.rels")!
      .async("string");
    const numXml = await outZip.file("word/numbering.xml")!.async("string");
    const docXml = await outZip.file("word/document.xml")!.async("string");

    expect(ctXml).toContain('PartName="/word/numbering.xml"');
    expect(ctXml).toContain(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"
    );
    expect(relsXml).toContain(
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering"
    );
    expect(relsXml).toContain('Target="numbering.xml"');

    expect(numXml).toContain('w:abstractNumId="1"');
    expect(numXml).toContain('w:numId="1"');

    // ENG-14b: multi_decimal fora de tabela grava o número literal reancorado no <w:t> com <w:tab/> e sem <w:numPr> órfão
    expect(docXml).toContain("4.1.1.");
    expect(docXml).toContain("4.1.2.");
    expect(docXml).toContain("Sustentabilidade Ambiental:");
    expect(docXml).toContain("Logística Reversa:");
    expect(docXml).not.toContain('<w:numPr>');

    expect(docXml).toContain("4.1.1.");
    expect(docXml).toContain("<w:tab/>");
    expect(docXml).toContain('<w:tab w:val="left" w:pos="720"/>');
    expect(docXml).toContain('w:hanging="480"');

    const finalInsp = await inspectDocx(finalDocx);
    expect(finalInsp.paragraphs[0].text).toBe(
      "4. REQUISITOS DA CONTRATAÇÃO (ORGAO_CONTRATANTE)"
    );
    expect(finalInsp.paragraphs[1].text).toBe(
      "4.1. Sustentabilidade Ambiental: A contratada deverá observar diretrizes federais."
    );
    expect(finalInsp.paragraphs[2].text).toBe(
      "4.1.1. Logística Reversa: Descarte ambientalmente adequado de insumos."
    );
    expect(finalInsp.paragraphs[3].text).toBe(
      "4.1.2. Eficiência Energética: Equipamentos com selo de baixo consumo."
    );
    expect(finalInsp.paragraphs[4].text).toBe(
      "4.2. Subcontratação: Não será admitida a subcontratação do objeto principal."
    );

    const tableCellText = finalInsp.tables[0].rows[0].cells[1].text;
    expect(tableCellText).toContain(
      "4.1. Prazo de Entrega: Até 15 dias úteis na sede do ORGAO_A."
    );
    expect(tableCellText).toContain(
      "4.1.1. Local de Recebimento: Almoxarifado Central do ORGAO_B."
    );
    expect(tableCellText).toContain(
      "a) Conferência provisória no ato da entrega;"
    );
    expect(tableCellText).toContain(
      "- Termo de recebimento definitivo em 5 dias."
    );

    const auditMd = readFileSync(fillRes.visao_auditoria_path!, "utf-8");
    expect(auditMd).toContain(
      "4.1. Sustentabilidade Ambiental: A contratada deverá observar diretrizes federais."
    );
    expect(auditMd).toContain(
      "4.1.1. Logística Reversa: Descarte ambientalmente adequado de insumos."
    );
    expect(auditMd).toContain(
      "4.1.2. Eficiência Energética: Equipamentos com selo de baixo consumo."
    );
    expect(auditMd).toContain(
      "4.2. Subcontratação: Não será admitida a subcontratação do objeto principal."
    );
    expect(auditMd).toContain(
      "4.1. Prazo de Entrega: Até 15 dias úteis"
    );
  });

  test("ENG-06: fill_docx_template deve converter tabelas Markdown (| Col1 | Col2 |) em elementos <w:tbl> reais do OpenXML com <w:tblGrid>, bordas CBD5E1, cabeçalho F1F5F9 e alinhamentos", async () => {
    const rawDocx = resolve(tempDir, "eng06_raw.docx");
    const tplDocx = resolve(tempDir, "eng06_tpl.docx");
    const manifestJson = resolve(tempDir, "eng06_manifest.json");
    const stateJson = resolve(tempDir, "eng06_state.json");
    const outDocx = resolve(tempDir, "eng06_final.docx");

    await createSampleRawDocx(rawDocx);

    writeFileSync(
      manifestJson,
      JSON.stringify(
        {
          replace_paragraphs: [
            { start_p: 3, end_p: 4, tag: "{{estudo.catalogo_uns}}" },
          ],
          replace_table_cells: [
            { table_index: 0, row_index: 0, cell_index: 1, tag: "{{metadados.tabela_interna}}" },
          ],
        },
        null,
        2
      ),
      "utf-8"
    );

    const buildRes = await buildDocxTemplate(rawDocx, manifestJson, tplDocx);
    expect(buildRes.success).toBe(true);

    const markdownWithTable = [
      "Abaixo apresenta-se a Tabela de Conversão de Catálogo:",
      "| Código SKU | Descrição do Item | Métrica | Fator UNS |",
      "| :--- | :--- | :---: | ---: |",
      "| SKU-001 | **Subscrição Enterprise** Nível 1 | Anual | 1,50 |",
      "| SKU-002 | Suporte Técnico Especializado | Mensal | 2,75 |",
      "Observação final após a tabela convertida.",
    ].join("\n");

    const nestedMarkdownTable = [
      "| Perfil | UST |",
      "| :--- | ---: |",
      "| Arquiteto | 120 |",
    ].join("\n");

    writeFileSync(
      stateJson,
      JSON.stringify(
        {
          estudo: {
            catalogo_uns: markdownWithTable,
          },
          metadados: {
            tabela_interna: nestedMarkdownTable,
          },
        },
        null,
        2
      ),
      "utf-8"
    );

    const fillRes = await processDocument(tplDocx, stateJson, outDocx, {
      autoInspect: false,
    });
    expect(fillRes.success).toBe(true);

    const zip = await JSZip.loadAsync(readFileSync(outDocx));
    const docXmlStr = await zip.file("word/document.xml")!.async("string");

    // 1. Não deve restar nenhuma linha separadora de tabela Markdown crua (| :--- |)
    expect(docXmlStr).not.toContain(":---");
    expect(docXmlStr).not.toContain("---:");
    expect(docXmlStr).not.toContain(":---:");

    // 2. Deve conter elementos <w:tblGrid>, bordas CBD5E1 e sombreado F1F5F9 no cabeçalho
    expect(docXmlStr).toContain("w:color=\"CBD5E1\"");
    expect(docXmlStr).toContain("w:fill=\"F1F5F9\"");
    expect(docXmlStr).toContain("<w:tblHeader/>");
    expect(docXmlStr).toContain("w:val=\"center\"");
    expect(docXmlStr).toContain("w:val=\"right\"");

    // 3. Conformidade ECMA-376: toda célula <w:tc> que recebeu tabela aninhada termina obrigatoriamente com <w:p>
    expect(docXmlStr).not.toContain("</w:tbl></w:tc>");

    // 4. Inspeção do documento gerado deve enxergar a nova tabela no <w:body> (eram 2 tabelas no modelo, agora são 3!)
    const finalInsp = await inspectDocx(outDocx);
    expect(finalInsp.tables.length).toBe(3);

    const convertedTbl = finalInsp.tables.find(
      (t) => t.rows.length === 3 && t.rows[0].cells[0]?.text.includes("Código SKU")
    );
    expect(convertedTbl).toBeDefined();
    expect(convertedTbl!.rows[1].cells[0].text).toBe("SKU-001");
    expect(convertedTbl!.rows[1].cells[1].text).toBe("Subscrição Enterprise Nível 1");
    expect(convertedTbl!.rows[1].cells[3].text).toBe("1,50");
    expect(convertedTbl!.rows[2].cells[0].text).toBe("SKU-002");
  });
});
