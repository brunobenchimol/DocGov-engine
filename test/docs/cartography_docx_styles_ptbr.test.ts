import { afterAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { inspectDocx } from "../../src/tools/inspect.ts";
import { createSuiteTempDir } from "../helpers/fixtures.ts";

describe("v2.0.7 — Cartografia DOCX: word/styles.xml (PT-BR Ttulo1, basedOn, outlineLvl) e <w:numPr>", () => {
  const { tempDir, cleanup } = createSuiteTempDir("cartography_docx_styles_ptbr");

  afterAll(() => {
    cleanup();
  });

  async function buildPtBrStyledDocx(filePath: string): Promise<void> {
    const zip = new JSZip();
    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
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
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdNum" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
</Relationships>`
    );
    // Simula Word PT-BR: styleId="Ttulo1" sem acento, herança basedOn e outlineLvl=9 (body text)
    zip.file(
      "word/styles.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Ttulo1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="SubSecaoCustom">
    <w:name w:val="Subsecao Custom"/>
    <w:basedOn w:val="Ttulo1"/>
    <w:pPr><w:outlineLvl w:val="1"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="CorpoHerdadoNaoTitulo">
    <w:name w:val="Corpo Herdado"/>
    <w:basedOn w:val="Ttulo1"/>
    <w:pPr><w:outlineLvl w:val="9"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Header">
    <w:name w:val="header"/>
  </w:style>
</w:styles>`
    );
    zip.file(
      "word/numbering.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="1">
    <w:multiLevelType w:val="multilevel"/>
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2)"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`
    );
    zip.file(
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr><w:r><w:t>CABEÇALHO DE PÁGINA DO ÓRGÃO</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Ttulo1"/></w:pPr><w:r><w:t>1. Do Objeto da Contratação</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="SubSecaoCustom"/></w:pPr><w:r><w:t>Escopo Detalhado</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="CorpoHerdadoNaoTitulo"/></w:pPr><w:r><w:t>Parágrafo comum herdando base mas com outlineLvl 9.</w:t></w:r></w:p>
    <w:p><w:pPr><w:outlineLvl w:val="2"/></w:pPr><w:r><w:t>Subtítulo Direto por outlineLvl</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>a) cumprir integralmente as normas aplicáveis;</w:t></w:r></w:p>
    <w:p><w:r><w:t>i. apresentar declaração assinada em anexo;</w:t></w:r></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>OBJETO</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>DESCRIÇÃO</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>ANUAL R$</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Serviço técnico</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>R$ 100.000,00</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`
    );
    writeFileSync(filePath, await zip.generateAsync({ type: "nodebuffer" }));
  }

  test("reconhece Ttulo1, basedOn e outlineLvl direto; ignora Header, outlineLvl=9, numPr lista, alíneas e tabela", async () => {
    const docxPath = resolve(tempDir, "ptbr_styles.docx");
    const outJson = resolve(tempDir, "estrutura_ptbr_styles.json");
    await buildPtBrStyledDocx(docxPath);

    const res = await inspectDocx(docxPath, outJson);
    const titles = (res.outline_headings || []).map((h) => h.title);

    expect(titles).toContain("1. Do Objeto da Contratação");
    expect(titles).toContain("Escopo Detalhado");
    expect(titles).toContain("Subtítulo Direto por outlineLvl");

    // Falsos positivos eliminados
    expect(titles).not.toContain("CABEÇALHO DE PÁGINA DO ÓRGÃO");
    expect(titles).not.toContain("Parágrafo comum herdando base mas com outlineLvl 9.");
    expect(titles.some((t) => t.includes("cumprir integralmente"))).toBe(false);
    expect(titles.some((t) => t.startsWith("i."))).toBe(false);
    expect(titles.some((t) => t.includes(" | "))).toBe(false);

    // Verifica metadados de estilo nos parágrafos
    const p1 = res.paragraphs.find((p) => p.text.includes("1. Do Objeto da Contratação"));
    expect(p1?.isHeadingStyle).toBe(true);
    expect(p1?.outlineLevel).toBe(0);
    const p2 = res.paragraphs.find((p) => p.text === "Escopo Detalhado");
    expect(p2?.isHeadingStyle).toBe(true);
    expect(p2?.outlineLevel).toBe(1);
    const p3 = res.paragraphs.find((p) => p.text.includes("outlineLvl 9"));
    expect(p3?.isHeadingStyle).toBeUndefined();
    const p4 = res.paragraphs.find((p) => p.text === "Subtítulo Direto por outlineLvl");
    expect(p4?.isHeadingStyle).toBe(true);
    expect(p4?.outlineLevel).toBe(2);
  });
});
