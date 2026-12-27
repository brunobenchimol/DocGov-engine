import { afterAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { processDocument } from "../../src/tools/fill_template.ts";
import { extractDocxForensicMetaFromBuffer } from "../../src/utils/pdf/docx_forensic_meta.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const d of tempDirs) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {}
  }
});

async function buildMinimalActTemplate(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/></Relationships>`,
  );
  zip.file(
    "docProps/core.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Doador</dc:creator></cp:coreProperties>`,
  );
  zip.file(
    "docProps/app.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Editor Base</Application><TotalTime>99</TotalTime></Properties>`,
  );
  zip.file(
    "word/styles.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`,
  );
  zip.file(
    "word/settings.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:rsids><w:rsidRoot w:val="AABBCCDD"/><w:rsid w:val="AABBCCDD"/></w:rsids></w:settings>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>ATESTADO {{act_id}} — CONTRATO {{contract_number}} — BENEFICIARIO {{beneficiary_name}}</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

describe("fill_docx_template — Operação em Lote ACT (Sem estado_caso.json)", () => {
  test("reutiliza 1 template compilado para state/act_01..act_03.json com outputPath e metadata_hygiene independentes", async () => {
    const root = makeTempDir("docgov_batch_act_");
    const caseDir = join(root, "cases", "caso_lote_act");
    const templatesDir = join(caseDir, "templates");
    const stateDir = join(caseDir, "state");
    const outputDir = join(caseDir, "output");
    mkdirSync(templatesDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true });
    mkdirSync(outputDir, { recursive: true });

    const templatePath = join(templatesDir, "act_template.docx");
    const templateBuf = await buildMinimalActTemplate();
    writeFileSync(templatePath, templateBuf);
    const initialSha = createHash("sha256").update(templateBuf).digest("hex");

    const rsidRoots: string[] = [];
    const batch = [
      { id: "act_01", contract: "CT-01/2025", beneficiary: "ORGAO_A", totalTime: 12 },
      { id: "act_02", contract: "CT-02/2025", beneficiary: "ORGAO_B", totalTime: 24 },
      { id: "act_03", contract: "CT-03/2025", beneficiary: "MUNICIPIO_GENERICO", totalTime: 36 },
    ];

    for (const item of batch) {
      const jsonPath = join(stateDir, `${item.id}.json`);
      const outPath = join(outputDir, `${item.id}.docx`);
      writeFileSync(
        jsonPath,
        JSON.stringify({
          act_id: item.id,
          contract_number: item.contract,
          beneficiary_name: item.beneficiary,
        }),
        "utf8",
      );

      const res = await processDocument(templatePath, jsonPath, outPath, {
        autoInspect: true,
        outputFormat: "docx",
        metadataHygiene: {
          profile: "clean",
          total_time_minutes: item.totalTime,
        },
      });
      expect(res.outputPath).toBe(outPath);
      expect(existsSync(outPath)).toBe(true);
      expect(existsSync(join(stateDir, `inspecao_${item.id}.json`))).toBe(true);
      expect(existsSync(join(stateDir, `mapa_estrutural_${item.id}.md`))).toBe(true);

      const compiledBuf = readFileSync(outPath);
      const compiledZip = await JSZip.loadAsync(compiledBuf);
      const docXml = await compiledZip.file("word/document.xml")!.async("string");
      expect(docXml).toContain(item.id);
      expect(docXml).toContain(item.contract);
      expect(docXml).toContain(item.beneficiary);

      const appXml = await compiledZip.file("docProps/app.xml")!.async("string");
      expect(appXml).toContain(`<TotalTime>${item.totalTime}</TotalTime>`);

      const meta = await extractDocxForensicMetaFromBuffer(compiledBuf);
      expect(meta.rsid_root).toBeTruthy();
      expect(meta.rsid_root).not.toBe("AABBCCDD");
      rsidRoots.push(meta.rsid_root!);
    }

    // Template original permanece 100% imutável
    const finalSha = createHash("sha256").update(readFileSync(templatePath)).digest("hex");
    expect(finalSha).toBe(initialSha);

    // Zero acoplamento ou criação de state/estado_caso.json
    expect(existsSync(join(stateDir, "estado_caso.json"))).toBe(false);

    // Cada saída recebeu w:rsidRoot único (sem falso positivo de clone entre atos do lote)
    expect(new Set(rsidRoots).size).toBe(3);
  }, 30_000);
});
