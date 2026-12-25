import { describe, expect, test, afterAll } from "bun:test";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import {
  bootstrapCase,
  formatBootstrapCaseSyntheticResult,
  buildBootstrapCaseHybridEnvelope,
} from "../../src/index.ts";
import { createSampleRawDocx, createSuiteTempDir } from "../helpers/fixtures.ts";

describe("Frente A2 — bootstrap_case v2.0.2 (size_bytes, fim do falso active e Lei 2 Bimodal)", () => {
  const { tempDir, cleanup } = createSuiteTempDir("a2_bootstrap_v202");
  afterAll(() => cleanup());

  test("1. ZIP extraído não gera falso backgroundCopy started/active e expõe size_bytes + indice_mestre_size_bytes", async () => {
    const uploadsDir = resolve(tempDir, "uploads_zip");
    const caseDir = resolve(tempDir, "case_zip");
    mkdirSync(uploadsDir, { recursive: true });

    const docxPath = resolve(tempDir, "tmp_doc.docx");
    await createSampleRawDocx(docxPath);
    const docxBuf = readFileSync(docxPath);

    const zip = new JSZip();
    zip.file("edital.docx", docxBuf);
    zip.file("anexo.txt", "Conteúdo de anexo textual probatório.");
    const zipBuf = await zip.generateAsync({ type: "nodebuffer" });
    writeFileSync(resolve(uploadsDir, "pacote.zip"), zipBuf);

    const res = await bootstrapCase(caseDir, uploadsDir);
    expect(res.backgroundCopy.status).toBe("idle");
    expect(res.backgroundFiles).toEqual([]);
    expect(res.indice_mestre_path).toBeDefined();
    expect(res.indice_mestre_size_bytes).toBe(statSync(res.indice_mestre_path!).size);
    expect(res.indice_mestre_size_bytes!).toBeLessThanOrEqual(16_384);

    const md = readFileSync(res.indice_mestre_path!, "utf8");
    expect(md).toContain("Tamanho (`size_bytes`)");
    expect(md).toContain(`${docxBuf.length} B`);
    expect(md).toContain("estrutura_edital.json");

    const synthetic = formatBootstrapCaseSyntheticResult(res, "cases/case_zip");
    expect(synthetic.background_copy.status).toBe("idle");
    expect(synthetic.indice_mestre_size_bytes).toBe(res.indice_mestre_size_bytes);

    const env = await buildBootstrapCaseHybridEnvelope(res, "cases/case_zip");
    const parsed = JSON.parse(env.json);
    expect(parsed.indice_mestre_size_bytes).toBe(res.indice_mestre_size_bytes);
  });

  test("2. 7 arquivos ingeridos não sofrem corte legado 7 -> 2 dentro do orçamento bimodal Lei 2", () => {
    const ingested = Array.from({ length: 7 }, (_, i) => ({
      original_name: `doc_${i + 1}.pdf`,
      saved_as: `doc_${i + 1}.pdf`,
      detected_type: "PDF",
      size_bytes: 1000 + i * 100,
      structure_json: `state/estrutura_doc_${i + 1}.json`,
    }));

    const synthetic = formatBootstrapCaseSyntheticResult(
      {
        status: "success",
        caseDir: "cases/sete_docs",
        copiedFiles: ingested.map((f) => f.saved_as),
        backgroundFiles: [],
        backgroundCopy: {
          status: "completed",
          totalFiles: 7,
          files: [],
          message: "Concluído",
        },
        inspectedDocx: [],
        ingestedFiles: ingested,
        indice_mestre_path: "cases/sete_docs/state/indice_mestre_caso.md",
        indice_mestre_size_bytes: 4321,
      },
      "cases/sete_docs"
    );

    expect(synthetic.ingested_files?.length).toBe(7);
    expect(synthetic.indice_mestre_size_bytes).toBe(4321);
    expect(synthetic.background_copy.status).toBe("completed");
    expect(Buffer.byteLength(JSON.stringify(synthetic), "utf8")).toBeLessThanOrEqual(1800);
  });

  test("3. fluxo MCP (!detachedCli) conclui cópia de uploads sem reescritas N+1 e retorna completed", async () => {
    const uploadsDir = resolve(tempDir, "uploads_bg");
    const caseDir = resolve(tempDir, "case_bg");
    mkdirSync(uploadsDir, { recursive: true });
    writeFileSync(resolve(uploadsDir, "a.txt"), "AAA");
    writeFileSync(resolve(uploadsDir, "b.txt"), "BBB");

    const res = await bootstrapCase(caseDir, uploadsDir);
    expect(res.backgroundCopy.status).toBe("completed");
    const statusPath = resolve(caseDir, "state", "salvaguarda_status.json");
    expect(existsSync(statusPath)).toBe(true);
    const saved = JSON.parse(readFileSync(statusPath, "utf8"));
    expect(saved.status).toBe("completed");
    expect(saved.completedFiles.sort()).toEqual(["a.txt", "b.txt"]);
  });
});
