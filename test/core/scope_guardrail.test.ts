import { describe, test, expect, afterAll, beforeAll } from "bun:test";
import { existsSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { resolve, dirname } from "node:path";
import os from "node:os";
import {
  isValidDocGovCaseScope,
  assertDocGovCaseScope,
  getEphemeralInspectDir,
} from "../../src/utils/paths.ts";
import { bootstrapCase } from "../../src/tools/bootstrap.ts";
import { buildDocxTemplate } from "../../src/tools/build_template.ts";
import { fillDocxTemplate } from "../../src/tools/fill_template.ts";
import { generateAuditDocx } from "../../src/tools/audit.ts";
import { generateTechnicalNoteDocx } from "../../src/tools/technical_note.ts";
import { fetchPncpContract, searchPncpContracts } from "../../src/tools/pncp.ts";
import { inspectDocx } from "../../src/tools/inspect.ts";
import { createSampleRawDocx } from "../helpers/fixtures.ts";

describe("Testes Unitários v1.3.8: Guardrail de Escopo DocGov e Isolamento Efêmero (%TEMP%) (ENG-10)", () => {
  const outsideDir = resolve(os.tmpdir(), "outside_scope_test_" + Date.now());
  const outsideDocx = resolve(outsideDir, "anexo_externo.docx");
  const outsideJson = resolve(outsideDir, "relatorio.json");
  const outsideOutput = resolve(outsideDir, "saida.docx");

  beforeAll(async () => {
    if (!existsSync(outsideDir)) {
      mkdirSync(outsideDir, { recursive: true });
    }
    await createSampleRawDocx(outsideDocx);
    writeFileSync(outsideJson, JSON.stringify({ processo_id: "001" }, null, 2), "utf-8");
  });

  afterAll(() => {
    if (existsSync(outsideDir)) {
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  // --------------------------------------------------------------------------
  // 1. Validador Canônico de Escopo (isValidDocGovCaseScope)
  // --------------------------------------------------------------------------
  test("1. isValidDocGovCaseScope: deve reconhecer caminhos legítimos do ecossistema DocGov", () => {
    expect(isValidDocGovCaseScope("cases/meu_caso")).toBe(true);
    expect(isValidDocGovCaseScope("C:/workspace/cases/caso_01/inputs/edital.pdf")).toBe(true);
    expect(isValidDocGovCaseScope("/app/cases/slug/state/estrutura.json")).toBe(true);
    expect(isValidDocGovCaseScope("cases\\caso_teste\\output\\doc.docx")).toBe(true);
    expect(isValidDocGovCaseScope("/work/eval/doc.docx")).toBe(true);
    expect(isValidDocGovCaseScope("/evals/test.docx")).toBe(true);
    expect(isValidDocGovCaseScope("templates/modelo.docx")).toBe(true);
    expect(isValidDocGovCaseScope("inputs/anexo.pdf")).toBe(true);
    expect(isValidDocGovCaseScope("state/estrutura.json")).toBe(true);
    expect(isValidDocGovCaseScope("output/final.docx")).toBe(true);
    expect(isValidDocGovCaseScope("/tmp/DocGov.EngineTests/sample.docx")).toBe(true);
    expect(isValidDocGovCaseScope("/tmp/docgov_test_xyz/doc.docx")).toBe(true);
    expect(isValidDocGovCaseScope("C:/tests/case_assert/doc.docx")).toBe(true);
  });

  test("2. isValidDocGovCaseScope: deve rejeitar pastas arbitrárias do SO fora de escopo", () => {
    expect(isValidDocGovCaseScope("C:/Users/bruno/Downloads/edital.pdf")).toBe(false);
    expect(isValidDocGovCaseScope("/tmp/outside_scope_test/anexo.docx")).toBe(false);
    expect(isValidDocGovCaseScope("C:/Users/arbitrary/document.docx")).toBe(false);
    expect(isValidDocGovCaseScope("/home/user/documentos/edital.pdf")).toBe(false);
    expect(isValidDocGovCaseScope(outsideDir)).toBe(false);
    expect(isValidDocGovCaseScope(outsideDocx)).toBe(false);
  });

  // --------------------------------------------------------------------------
  // 2. Bloqueio Fail-Fast nas 6 Ferramentas de Processo
  // --------------------------------------------------------------------------
  test("3. assertDocGovCaseScope: deve lançar erro exato com mensagem padronizada", () => {
    const expectedMsg = `Operação bloqueada fora de escopo DocGov: '${outsideDir}' não pertence a um diretório de caso 'cases/<slug>/'. Esta ferramenta é exclusiva para instrução processual dentro do ecossistema DocGov.`;
    expect(() => assertDocGovCaseScope(outsideDir, "bootstrap_case")).toThrow(expectedMsg);
  });

  test("4. bootstrap_case: deve ser bloqueado fora de escopo", async () => {
    await expect(bootstrapCase(outsideDir)).rejects.toThrow(
      "Operação bloqueada fora de escopo DocGov:"
    );
  });

  test("5. build_docx_template: deve ser bloqueado fora de escopo", async () => {
    await expect(
      buildDocxTemplate(outsideDocx, outsideJson, outsideOutput)
    ).rejects.toThrow("Operação bloqueada fora de escopo DocGov:");
  });

  test("6. fill_docx_template: deve ser bloqueado fora de escopo", async () => {
    await expect(
      fillDocxTemplate(outsideDocx, outsideJson, outsideOutput)
    ).rejects.toThrow("Operação bloqueada fora de escopo DocGov:");
  });

  test("7. generate_audit_docx: deve ser bloqueado fora de escopo", async () => {
    await expect(
      generateAuditDocx(outsideJson, outsideOutput)
    ).rejects.toThrow("Operação bloqueada fora de escopo DocGov:");
  });

  test("8. generate_technical_note_docx: deve ser bloqueado fora de escopo", async () => {
    await expect(
      generateTechnicalNoteDocx(outsideJson, outsideOutput)
    ).rejects.toThrow("Operação bloqueada fora de escopo DocGov:");
  });

  test("9. fetch_pncp: deve ser bloqueado fora de escopo", async () => {
    await expect(
      fetchPncpContract(outsideDir, "00394460000141-1-000015/2026")
    ).rejects.toThrow("Operação bloqueada fora de escopo DocGov:");
  });

  // --------------------------------------------------------------------------
  // 3. Exceções Autorizadas: Isolamento Efêmero em %TEMP% (inspect_doc e search_pncp)
  // --------------------------------------------------------------------------
  test("10. inspect_doc: deve redirecionar artefatos para subpasta efêmera isolada em %TEMP%/docgov_ephemeral_inspect/ sem poluir pasta externa", async () => {
    const ephemeralDir = getEphemeralInspectDir();
    expect(existsSync(ephemeralDir)).toBe(true);

    const result = await inspectDocx(outsideDocx);
    try {
      expect(result.doc_type).toBe("docx");
      expect(result.paragraphs.length).toBeGreaterThan(0);

      // Garante que não criou state/ ou arquivos markdown dentro da pasta outsideDir
      expect(existsSync(resolve(outsideDir, "state"))).toBe(false);
      expect(existsSync(resolve(outsideDir, "mapa_estrutural_anexo_externo.md"))).toBe(false);

      // Garante que os artefatos foram gravados em subpasta isolada dentro da pasta efêmera
      expect(result.structural_map_path).toBeDefined();
      expect(result.structural_map_path!.startsWith(ephemeralDir)).toBe(true);
      expect(dirname(result.structural_map_path!)).not.toBe(resolve(ephemeralDir));
      expect(existsSync(result.structural_map_path!)).toBe(true);
    } finally {
      if (result.structural_map_path) {
        const sessionDir = dirname(result.structural_map_path);
        if (sessionDir.startsWith(resolve(ephemeralDir)) && sessionDir !== resolve(ephemeralDir)) {
          rmSync(sessionDir, { recursive: true, force: true });
        }
      }
    }
  });

  test("11. search_pncp: deve acumular resultados em subpasta efêmera isolada de %TEMP%/docgov_ephemeral_inspect/ quando caseDir for fora de escopo", async () => {
    const server = Bun.serve({
      port: 0,
      fetch() {
        return new Response(
          JSON.stringify({
            items: [
              {
                orgao_cnpj: "00000000000100",
                ano: 2026,
                numero_sequencial: 15,
                orgao_nome: "ORGAO_CONTRATANTE",
                modalidade_licitacao_nome: "Pregão Eletrônico",
                title: "Serviços Técnicos Especializados de TIC",
                description: "Objeto simulado determinístico para validação de escopo efêmero.",
                valor_global: 100000.0,
                data_publicacao_pncp: "2026-03-01T08:00:00",
                uf: "DF",
              },
            ],
          }),
          { headers: { "Content-Type": "application/json" } }
        );
      },
    });

    const ephemeralDir = getEphemeralInspectDir();
    let result: Awaited<ReturnType<typeof searchPncpContracts>> | undefined;
    try {
      result = await searchPncpContracts(outsideDir, "tic", {
        limit: 1,
        baseUrl: `http://127.0.0.1:${server.port}`,
      });

      expect(result.status).toBe("success");
      // Garante que não criou state/ na pasta externa
      expect(existsSync(resolve(outsideDir, "state"))).toBe(false);
      // Garante que gravou em subpasta isolada de %TEMP%/docgov_ephemeral_inspect/
      expect(result.resultsMdPath.startsWith(resolve(ephemeralDir))).toBe(true);
      expect(dirname(result.resultsMdPath)).not.toBe(resolve(ephemeralDir));
      expect(existsSync(result.resultsMdPath)).toBe(true);
      expect(existsSync(result.resultsJsonPath)).toBe(true);
    } finally {
      server.stop(true);
      if (result?.resultsMdPath) {
        const sessionDir = dirname(result.resultsMdPath);
        if (sessionDir.startsWith(resolve(ephemeralDir)) && sessionDir !== resolve(ephemeralDir)) {
          rmSync(sessionDir, { recursive: true, force: true });
        }
      }
    }
  });
});
