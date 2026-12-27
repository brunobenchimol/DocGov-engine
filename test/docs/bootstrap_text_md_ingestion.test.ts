import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { bootstrapCase } from "../../src/tools/bootstrap.ts";
import { formatBootstrapCaseSyntheticResult } from "../../src/tools/bootstrap/master_index_renderer.ts";
import { DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES } from "../../src/config/mcp_limits.ts";
import { createSampleRawDocx, createSuiteTempDir } from "../helpers/fixtures.ts";

describe("v2.0.7 — Ingestão de .md e .txt no bootstrap_case", () => {
  const { tempDir, cleanup } = createSuiteTempDir("bootstrap_text_md_ingestion");

  afterAll(() => {
    cleanup();
  });

  test("inspeciona .md e .txt em inspectedText sem alterar inspectedDocx nem other_files", async () => {
    const caseDir = resolve(tempDir, "caso_text_md");
    const inputsDir = resolve(caseDir, "inputs");
    mkdirSync(inputsDir, { recursive: true });

    await createSampleRawDocx(resolve(inputsDir, "minuta.docx"));
    writeFileSync(resolve(inputsDir, "planilha.xlsx"), Buffer.from("não é zip válido"));
    writeFileSync(
      resolve(inputsDir, "estudo.md"),
      "# ESTUDO TÉCNICO PRELIMINAR\n\n## 1. Da Necessidade\nContratação de serviços.\n",
      "utf-8"
    );
    writeFileSync(
      resolve(inputsDir, "parecer.txt"),
      "TERMO DE REFERÊNCIA\nCLÁUSULA 1 - DO OBJETO\nObjeto genérico de ORGAO_CONTRATANTE.\n",
      "utf-8"
    );

    const res = await bootstrapCase(caseDir);

    // Zero quebra em inspectedDocx e other_files
    expect(res.inspectedDocx.length).toBe(1);
    expect(res.inspectedDocx[0].fileName).toBe("minuta.docx");
    expect(res.other_files?.length).toBe(1);
    expect(res.other_files?.[0].fileName).toBe("planilha.xlsx");

    // .md e .txt ingeridos exclusivamente em inspectedText
    expect(res.inspectedText).toBeDefined();
    expect(res.inspectedText!.length).toBe(2);
    const mdItem = res.inspectedText!.find((t) => t.fileName === "estudo.md");
    const txtItem = res.inspectedText!.find((t) => t.fileName === "parecer.txt");
    expect(mdItem?.format).toBe("markdown");
    expect(existsSync(mdItem!.structural_map_path!)).toBe(true);
    expect(txtItem?.format).toBe("plain_text");
    expect(existsSync(txtItem!.structural_map_path!)).toBe(true);

    // Índice mestre e teto bimodal Lei 2
    const masterMd = readFileSync(res.indice_mestre_path!, "utf-8");
    expect(masterMd).toContain("estudo.md");
    expect(masterMd).toContain("parecer.txt");
    expect(masterMd).toContain("mapa_estrutural_estudo.md");

    const synthetic = formatBootstrapCaseSyntheticResult(res, "cases/caso_text_md");
    expect(synthetic.text_inspected?.length).toBe(1);
    expect(Buffer.byteLength(JSON.stringify(synthetic), "utf-8")).toBeLessThanOrEqual(
      DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES
    );
  });
});
