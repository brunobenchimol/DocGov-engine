import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import {
  buildDocxTemplate,
  inspectDocx,
  processDocument,
} from "../../src/index.ts";
import { scanTableColumnCountMismatches } from "../../src/tools/inspect/table_column_scanner.ts";
import { createSuiteTempDir } from "../helpers/fixtures.ts";

async function buildDocxFromBodyXml(
  outputPath: string,
  bodyInnerXml: string
): Promise<void> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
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
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyInnerXml}</w:body>
</w:document>`
  );
  writeFileSync(outputPath, await zip.generateAsync({ type: "nodebuffer" }));
}

function makeCellsXml(values: string[]): string {
  return values
    .map((v) => `<w:tc><w:p><w:r><w:t>${v}</w:t></w:r></w:p></w:tc>`)
    .join("");
}

describe("Scanner TABLE_COLUMN_COUNT_MISMATCH (v2.0.5)", () => {
  const { tempDir, cleanup } = createSuiteTempDir("table_column_scanner");

  afterAll(() => {
    cleanup();
  });

  test("1. detecta achatamento horizontal 6 -> 11/26 causado por FOR/END-FOR na mesma <w:tr> (CRITICAL + banner)", async () => {
    const tplPath = resolve(tempDir, "flat_for_tpl.docx");
    const state2 = resolve(tempDir, "state_2.json");
    const out2 = resolve(tempDir, "out_2.docx");
    const state5 = resolve(tempDir, "state_5.json");
    const out5 = resolve(tempDir, "out_5.docx");

    // Aviso: anti-padrão intencional de campo (FOR em C0 e END-FOR em C5 na mesma <w:tr>)
    const tableXml = `
      <w:tbl>
        <w:tr>${makeCellsXml(["Item", "Desc", "Qtd", "Unit", "Total", "Obs"])}</w:tr>
        <w:tr>${makeCellsXml([
          "{{FOR it IN itens}}{{$it.item}}",
          "{{$it.desc}}",
          "{{$it.qtd}}",
          "{{$it.unit}}",
          "{{$it.total}}",
          "{{$it.obs}}{{END-FOR it}}",
        ])}</w:tr>
      </w:tbl>`;
    await buildDocxFromBodyXml(tplPath, tableXml);

    const makeItems = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        item: String(i + 1),
        desc: `Item ${i + 1}`,
        qtd: "1",
        unit: "100",
        total: "100",
        obs: "ORGAO_A",
      }));

    writeFileSync(state2, JSON.stringify({ itens: makeItems(2) }), "utf-8");
    writeFileSync(state5, JSON.stringify({ itens: makeItems(5) }), "utf-8");

    await processDocument(tplPath, state2, out2, { autoInspect: false });
    await processDocument(tplPath, state5, out5, { autoInspect: false });

    const insp2 = await inspectDocx(out2, resolve(tempDir, "inspecao_2.json"));
    const insp5 = await inspectDocx(out5, resolve(tempDir, "inspecao_5.json"));

    const alert2 = insp2.post_compile_alerts?.find(
      (a) => a.code === "TABLE_COLUMN_COUNT_MISMATCH"
    );
    expect(alert2).toBeDefined();
    expect(alert2!.severity).toBe("CRITICAL");
    expect(alert2!.coords).toContain("T0.R1");
    expect(alert2!.message).toContain("11 col. lógicas");
    expect(alert2!.message).toContain("6 em R0");

    const auditMd2 = readFileSync(insp2.structural_map_path!, "utf-8");
    expect(auditMd2).toContain("⚠️ ALERTAS DE INTEGRIDADE PÓS-COMPILAÇÃO");
    expect(auditMd2).toContain("TABLE_COLUMN_COUNT_MISMATCH");

    const alert5 = insp5.post_compile_alerts?.find(
      (a) => a.code === "TABLE_COLUMN_COUNT_MISMATCH"
    );
    expect(alert5).toBeDefined();
    expect(alert5!.severity).toBe("CRITICAL");
    expect(alert5!.message).toContain("26 col. lógicas");
  });

  test("2. zero falso positivo em formulário válido de 19 colunas com gridSpan, vMerge e gridBefore/gridAfter", async () => {
    const valid19Path = resolve(tempDir, "form_19_cols.docx");
    const r0 = `<w:tr><w:tc><w:tcPr><w:gridSpan w:val="19"/></w:tcPr><w:p><w:r><w:t>FORMULÁRIO 19 COLUNAS - ORGAO_A</w:t></w:r></w:p></w:tc></w:tr>`;
    const r1 = `<w:tr>
      <w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:gridSpan w:val="5"/></w:tcPr><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:gridSpan w:val="4"/></w:tcPr><w:p><w:r><w:t>C</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:gridSpan w:val="8"/></w:tcPr><w:p><w:r><w:t>D</w:t></w:r></w:p></w:tc>
    </w:tr>`;
    const r2 = `<w:tr>${Array.from({ length: 19 }, (_, idx) =>
      idx === 0
        ? `<w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>G1</w:t></w:r></w:p></w:tc>`
        : `<w:tc><w:p><w:r><w:t>C${idx}</w:t></w:r></w:p></w:tc>`
    ).join("")}</w:tr>`;
    const r3 = `<w:tr>${Array.from({ length: 19 }, (_, idx) =>
      idx === 0
        ? `<w:tc><w:tcPr><w:vMerge w:val="continue"/></w:tcPr><w:p><w:r><w:t></w:t></w:r></w:p></w:tc>`
        : `<w:tc><w:p><w:r><w:t>D${idx}</w:t></w:r></w:p></w:tc>`
    ).join("")}</w:tr>`;
    const r4 = `<w:tr><w:trPr><w:gridBefore w:val="2"/><w:gridAfter w:val="1"/></w:trPr>${makeCellsXml(
      Array.from({ length: 16 }, (_, idx) => `E${idx}`)
    )}</w:tr>`;
    // Divisória legada de 1 célula física sem gridSpan (política conservadora silencia)
    const r5 = `<w:tr><w:tc><w:p><w:r><w:t>SEÇÃO INTERMEDIÁRIA LEGADA</w:t></w:r></w:p></w:tc></w:tr>`;

    await buildDocxFromBodyXml(
      valid19Path,
      `<w:tbl>${r0}${r1}${r2}${r3}${r4}${r5}</w:tbl>`
    );

    const insp = await inspectDocx(valid19Path, resolve(tempDir, "form_19.json"));
    const mismatches = (insp.post_compile_alerts || []).filter(
      (a) => a.code === "TABLE_COLUMN_COUNT_MISMATCH"
    );
    expect(mismatches).toEqual([]);
  });

  test("3. zero falso positivo em template cru gerado por build_docx_template (loop_table_rows)", async () => {
    const rawPath = resolve(tempDir, "raw_tpl.docx");
    const manifestPath = resolve(tempDir, "manifest_tpl.json");
    const tplPath = resolve(tempDir, "built_tpl.docx");

    await buildDocxFromBodyXml(
      rawPath,
      `<w:tbl>
        <w:tr>${makeCellsXml(["Col1", "Col2", "Col3", "Col4"])}</w:tr>
        <w:tr>${makeCellsXml(["v1", "v2", "v3", "v4"])}</w:tr>
      </w:tbl>`
    );
    writeFileSync(
      manifestPath,
      JSON.stringify({
        loop_table_rows: [
          {
            table_index: 0,
            header_row_index: 0,
            template_row_index: 1,
            for_open_tag: "{{FOR r IN linhas}}",
            for_close_tag: "{{END-FOR r}}",
            cell_tags: ["{{$r.a}}", "{{$r.b}}", "{{$r.c}}", "{{$r.d}}"],
          },
        ],
      }),
      "utf-8"
    );

    await buildDocxTemplate(rawPath, manifestPath, tplPath);
    const insp = await inspectDocx(tplPath, resolve(tempDir, "built_tpl.json"));
    const mismatches = (insp.post_compile_alerts || []).filter(
      (a) => a.code === "TABLE_COLUMN_COUNT_MISMATCH"
    );
    expect(mismatches).toEqual([]);
  });

  test("4. política conservadora: truncamento 6 -> 4 (rowPhysical > 1) gera HIGH; banner R0 1-col promove R1", () => {
    const truncatedAlerts = scanTableColumnCountMismatches([
      {
        index: 0,
        rows: [
          {
            rowIndex: 0,
            cells: Array.from({ length: 6 }, (_, i) => ({
              cellIndex: i,
              text: `H${i}`,
            })),
          },
          {
            rowIndex: 1,
            cells: Array.from({ length: 4 }, (_, i) => ({
              cellIndex: i,
              text: `D${i}`,
            })),
          },
        ],
      },
    ]);
    expect(truncatedAlerts.length).toBe(1);
    expect(truncatedAlerts[0].severity).toBe("HIGH");
    expect(truncatedAlerts[0].coords).toEqual(["T0.R1"]);

    const bannerOk = scanTableColumnCountMismatches([
      {
        index: 1,
        rows: [
          { rowIndex: 0, cells: [{ cellIndex: 0, text: "BANNER SEM GRIDSPAN" }] },
          {
            rowIndex: 1,
            cells: Array.from({ length: 6 }, (_, i) => ({
              cellIndex: i,
              text: `H${i}`,
            })),
          },
          {
            rowIndex: 2,
            cells: Array.from({ length: 6 }, (_, i) => ({
              cellIndex: i,
              text: `V${i}`,
            })),
          },
        ],
      },
    ]);
    expect(bannerOk).toEqual([]);

    const bannerWithOverflow = scanTableColumnCountMismatches([
      {
        index: 2,
        rows: [
          { rowIndex: 0, cells: [{ cellIndex: 0, text: "BANNER SEM GRIDSPAN" }] },
          {
            rowIndex: 1,
            cells: Array.from({ length: 6 }, (_, i) => ({
              cellIndex: i,
              text: `H${i}`,
            })),
          },
          {
            rowIndex: 2,
            cells: Array.from({ length: 11 }, (_, i) => ({
              cellIndex: i,
              text: `V${i}`,
            })),
          },
        ],
      },
    ]);
    expect(bannerWithOverflow.length).toBe(1);
    expect(bannerWithOverflow[0].severity).toBe("CRITICAL");
    expect(bannerWithOverflow[0].message).toContain("6 em R1");
  });
});
