import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import {
  formatGenerateAuditDocxSyntheticResult,
  generateAuditDocx,
  generateAuditDocxFromMarkdown,
  validateGenerateAuditInputExclusivity,
} from "../../src/tools/audit.ts";
import { handleCallTool } from "../../src/mcp/server.ts";
import { createSuiteTempDir } from "../helpers/fixtures.ts";

const SAMPLE_MD = `# 1. Síntese Executiva

Texto com **negrito**, *itálico*, \`codigo\` e ==[yellow]destaque==.

- [BLOQUEANTE] Exigência restritiva sem justificativa técnica.
- [ALERTA] Prazo de vigência incompatível com o ETP.
- [RECOMENDAÇÃO] Incluir memória de cálculo detalhada.
- [CONFORME] Previsão de garantia nos limites legais.
  1. Subitem detalhado 1.
  2. Subitem detalhado 2.

> "Cláusula literal transcrita dos autos para conferência objetiva."

| Item | Severidade | Base Legal |
| :--- | :---: | ---: |
| 1 | [BLOQUEANTE] | Lei 14.133/2021 |
| 2 | [CONFORME] | Art. 18 |

---

\`\`\`
amostra_tecnica = 42
\`\`\`
`;

describe("v2.0.10 — generate_audit_docx MD -> DOCX (AUDIT_REPORT & COMPETITIVE_INTEL)", () => {
  const { tempDir, cleanup } = createSuiteTempDir("audit_md_to_docx");
  const caseDir = resolve(tempDir, "cases", "caso_md_audit");
  const stateDir = resolve(caseDir, "state");
  const outputDir = resolve(caseDir, "output");
  mkdirSync(stateDir, { recursive: true });
  mkdirSync(outputDir, { recursive: true });

  const mdPath = resolve(stateDir, "parecer.md");
  writeFileSync(mdPath, SAMPLE_MD, "utf-8");

  afterAll(() => {
    cleanup();
  });

  test("1. Validador de exclusividade mútua falha rápido para ambos, nenhum, enum inválido ou flags MD em JSON", () => {
    expect(() =>
      validateGenerateAuditInputExclusivity({ auditJsonPath: "a.json", markdownPath: "b.md" })
    ).toThrow(/mutuamente exclusivos/);
    expect(() => validateGenerateAuditInputExclusivity({})).toThrow(/exatamente UM/);
    expect(() =>
      validateGenerateAuditInputExclusivity({
        markdownPath: "b.md",
        documentType: "INVALID_TYPE",
      })
    ).toThrow(/documentType inválido/);
    expect(() =>
      validateGenerateAuditInputExclusivity({
        markdownPath: "b.md",
        documentType: "COMPETITIVE_INTEL",
        perspective: "ataque",
      })
    ).toThrow(/perspective inválida/);
    expect(() =>
      validateGenerateAuditInputExclusivity({
        auditJsonPath: "a.json",
        perspective: "ATAQUE",
      })
    ).toThrow(/exclusivos do modo 'markdownPath'/);
  });

  test("2. Compila AUDIT_REPORT via MD com capa própria, <w:tbl>, badges, SUMMARY < 1024 B e zero <dc:title>", async () => {
    const outPath = resolve(outputDir, "Auditoria_MD.docx");
    const res = await generateAuditDocxFromMarkdown(mdPath, outPath, {
      documentType: "AUDIT_REPORT",
      processoId: "001/2026",
      title: "Auditoria Cega — ORGAO_CONTRATANTE",
    });

    expect(res.success).toBe(true);
    expect(res.document_type).toBe("AUDIT_REPORT");
    expect(existsSync(outPath)).toBe(true);

    const synthetic = formatGenerateAuditDocxSyntheticResult(res, caseDir);
    expect(synthetic.delivery_mode).toBe("SUMMARY");
    expect(synthetic.read_file_required).toBe(false);
    expect(synthetic.next_step_hint).toContain("Ciclo de auditoria concluído");
    expect(Buffer.byteLength(JSON.stringify(synthetic, null, 2), "utf-8")).toBeLessThan(1024);

    const zip = await JSZip.loadAsync(readFileSync(outPath));
    const docXml = await zip.file("word/document.xml")!.async("string");
    const coreXml = await zip.file("docProps/core.xml")!.async("string");

    // Capa própria + página 2 + cabeçalho/rodapé com PAGE/NUMPAGES
    expect(docXml).toContain("AUDITORIA CEGA DE CONFORMIDADE LEGAL");
    expect(docXml).toContain("Auditoria Cega — ORGAO_CONTRATANTE");
    expect(docXml).toContain("Processo: 001/2026");
    expect(docXml).toContain("<w:titlePg/>");
    expect(docXml).toContain('<w:br w:type="page"/>');
    expect(docXml).toContain("<w:tbl");
    expect(docXml).toContain("FEE2E2"); // BLOQUEANTE
    expect(docXml).toContain("FEF3C7"); // ALERTA
    expect(docXml).toContain("DBEAFE"); // RECOMENDAÇÃO
    expect(docXml).toContain("DCFCE7"); // CONFORME
    expect(docXml).toContain("F8FAFC"); // Blockquote
    expect(zip.file("word/header1.xml")).not.toBeNull();
    expect(zip.file("word/footer1.xml")).not.toBeNull();

    // Blindagem: sem <dc:title> nem <dc:subject> mesmo sem metadata_hygiene
    expect(coreXml).not.toContain("<dc:title");
    expect(coreXml).not.toContain("<dc:subject");
  });

  test("3. Compila COMPETITIVE_INTEL (ATAQUE e DEFESA) com capas distintas e exporta PDF exclusivo", async () => {
    const atkPath = resolve(outputDir, "Intel_Ataque.docx");
    const atkRes = await generateAuditDocxFromMarkdown(mdPath, atkPath, {
      documentType: "COMPETITIVE_INTEL",
      perspective: "ATAQUE",
      processoId: "002/2026",
      metadataHygiene: { profile: "clean", total_time_minutes: 15 },
    });
    expect(atkRes.document_type).toBe("COMPETITIVE_INTEL");
    expect(atkRes.metadata_hygiene_profile).toBe("clean");
    const atkZip = await JSZip.loadAsync(readFileSync(atkPath));
    const atkXml = await atkZip.file("word/document.xml")!.async("string");
    expect(atkXml).toContain("PARECER TÉCNICO DE INTELIGÊNCIA COMPETITIVA");
    expect(atkXml).toContain("MODO: ATAQUE");
    expect(atkXml).toContain("7F1D1D");
    const atkCore = await atkZip.file("docProps/core.xml")!.async("string");
    expect(atkCore).not.toContain("<dc:title");

    const defPdfPath = resolve(outputDir, "Intel_Defesa.pdf");
    const defRes = await generateAuditDocxFromMarkdown(mdPath, defPdfPath, {
      documentType: "COMPETITIVE_INTEL",
      perspective: "DEFESA",
      outputFormat: "pdf",
    });
    expect(defRes.pdf_path).toBe(defPdfPath);
    expect(existsSync(defPdfPath)).toBe(true);
    expect(readFileSync(defPdfPath).subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const synthetic = formatGenerateAuditDocxSyntheticResult(defRes, caseDir);
    expect(synthetic.document_type).toBe("COMPETITIVE_INTEL");
    expect(synthetic.next_step_hint).toContain("inteligência competitiva");
    expect(Buffer.byteLength(JSON.stringify(synthetic), "utf-8")).toBeLessThan(1024);
  });

  test("4. MCP rejeita comments_policy e ambos markdownPath/auditJsonPath; aceita MD direto e preserva JSON legado zero <w:tbl>", async () => {
    const outMc = resolve(outputDir, "MCP_MD.docx");
    const bothRes = (await handleCallTool("generate_audit_docx", {
      auditJsonPath: resolve(stateDir, "auditoria.json"),
      markdownPath: mdPath,
      outputPath: outMc,
    }, ["docs"])) as any;
    expect(bothRes.isError).toBe(true);
    expect(bothRes.content[0].text).toContain("mutuamente exclusivos");

    const badHygiene = (await handleCallTool("generate_audit_docx", {
      markdownPath: mdPath,
      outputPath: outMc,
      metadata_hygiene: { profile: "clean", comments_policy: "strip" },
    }, ["docs"])) as any;
    expect(badHygiene.isError).toBe(true);
    expect(badHygiene.content[0].text).toContain("unknown_keys");

    const okRes = (await handleCallTool("generate_audit_docx", {
      markdownPath: mdPath,
      outputPath: outMc,
      documentType: "COMPETITIVE_INTEL",
      perspective: "DEFESA",
    }, ["docs"])) as any;
    expect(okRes.isError).toBeUndefined();
    const payload = JSON.parse(okRes.content[0].text);
    expect(payload.delivery_mode).toBe("SUMMARY");
    expect(payload.document_type).toBe("COMPETITIVE_INTEL");
    expect(Buffer.byteLength(okRes.content[0].text, "utf-8")).toBeLessThan(1024);

    // Retrocompatibilidade JSON legado -> zero <w:tbl>
    const jsonPath = resolve(stateDir, "auditoria_legado.json");
    writeFileSync(
      jsonPath,
      JSON.stringify({
        processo_id: "003/2026",
        resumo_executivo: "Resumo sintético de validação retrocompatível.",
        apontamentos: [],
      }),
      "utf-8"
    );
    const jsonOut = resolve(outputDir, "Auditoria_Legado.docx");
    await generateAuditDocx(jsonPath, jsonOut);
    const legacyZip = await JSZip.loadAsync(readFileSync(jsonOut));
    const legacyXml = await legacyZip.file("word/document.xml")!.async("string");
    expect(legacyXml).not.toContain("<w:tbl");
  });

  test("5. CLI --generate-audit-docx --markdown funciona e falha rápido com --audit-json simultâneo", () => {
    const cliOut = resolve(outputDir, "CLI_MD.docx");
    const ok = spawnSync(
      process.execPath,
      [
        "run",
        resolve(process.cwd(), "src/bin.ts"),
        "--generate-audit-docx",
        "--markdown",
        mdPath,
        "--document-type",
        "COMPETITIVE_INTEL",
        "--perspective",
        "ATAQUE",
        "--processo-id",
        "004/2026",
        "--out",
        cliOut,
      ],
      { encoding: "utf-8" }
    );
    expect(ok.status).toBe(0);
    const parsed = JSON.parse(ok.stdout.trim());
    expect(parsed.delivery_mode).toBe("SUMMARY");
    expect(parsed.document_type).toBe("COMPETITIVE_INTEL");
    expect(existsSync(cliOut)).toBe(true);

    const fail = spawnSync(
      process.execPath,
      [
        "run",
        resolve(process.cwd(), "src/bin.ts"),
        "--generate-audit-docx",
        "--audit-json",
        resolve(stateDir, "x.json"),
        "--markdown",
        mdPath,
        "--out",
        cliOut,
      ],
      { encoding: "utf-8" }
    );
    expect(fail.status).toBe(1);
    expect(fail.stderr).toContain("mutuamente exclusivos");
  });
});
