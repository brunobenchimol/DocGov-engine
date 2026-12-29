import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  DEFAULT_MCP_SUMMARY_MAX_BYTES,
  DEFAULT_MCP_SUMMARY_SAFE_MARGIN_BYTES,
  getMcpSummaryMaxBytes,
} from "../../src/config/mcp_limits.ts";
import {
  formatFillDocxTemplateSyntheticResult,
  processDocument,
} from "../../src/tools/fill_template.ts";
import {
  formatGenerateAuditDocxSyntheticResult,
  generateAuditDocx,
} from "../../src/tools/audit.ts";
import { generateAuditDocxFromMarkdown } from "../../src/tools/audit/markdown_to_docx.ts";
import {
  formatTechnicalNoteSyntheticResult,
  generateTechnicalNoteDocx,
} from "../../src/tools/technical_note.ts";
import { createSampleRawDocx, createSuiteTempDir } from "../helpers/fixtures.ts";

describe("v2.0.11 — Telemetria docx_size_bytes / pdf_size_bytes em SUMMARY < 1024 B (zero campos fantasma)", () => {
  const { tempDir, cleanup } = createSuiteTempDir("summary_sizes");

  afterAll(() => {
    cleanup();
  });

  test("1. Constantes SUMMARY centralizadas em mcp_limits.ts", () => {
    expect(DEFAULT_MCP_SUMMARY_MAX_BYTES).toBe(1024);
    expect(DEFAULT_MCP_SUMMARY_SAFE_MARGIN_BYTES).toBe(960);
    expect(getMcpSummaryMaxBytes()).toBe(1024);
  });

  test("2. fill_docx_template emite apenas tamanhos dos arquivos existentes (docx / pdf / both)", async () => {
    const caseDir = join(tempDir, "cases", "caso_fill_sizes");
    const [inDir, stDir, outDir] = ["inputs", "state", "output"].map((s) => join(caseDir, s));
    for (const d of [inDir, stDir, outDir]) mkdirSync(d, { recursive: true });

    const tplPath = join(inDir, "tpl.docx");
    await createSampleRawDocx(tplPath);
    const statePath = join(stDir, "estado_caso.json");
    writeFileSync(statePath, JSON.stringify({ objeto: "Objeto de teste" }), "utf8");

    const rDocx = await processDocument(tplPath, statePath, join(outDir, "m_docx.docx"), {
      outputFormat: "docx",
      autoInspect: false,
    });
    const sDocx = formatFillDocxTemplateSyntheticResult(rDocx, caseDir);
    expect(sDocx.docx_size_bytes).toBe(statSync(join(outDir, "m_docx.docx")).size);
    expect(sDocx.pdf_size_bytes).toBeUndefined();
    expect("pdf_size_bytes" in sDocx).toBe(false);
    expect(Buffer.byteLength(JSON.stringify(sDocx), "utf8")).toBeLessThan(1024);

    const rPdf = await processDocument(tplPath, statePath, join(outDir, "m_pdf.docx"), {
      outputFormat: "pdf",
      autoInspect: false,
    });
    const sPdf = formatFillDocxTemplateSyntheticResult(rPdf, caseDir);
    expect(sPdf.pdf_size_bytes).toBe(statSync(join(outDir, "m_pdf.pdf")).size);
    expect(sPdf.docx_size_bytes).toBeUndefined();
    expect("docx_size_bytes" in sPdf).toBe(false);
    expect(Buffer.byteLength(JSON.stringify(sPdf), "utf8")).toBeLessThan(1024);

    const rBoth = await processDocument(tplPath, statePath, join(outDir, "m_both.docx"), {
      outputFormat: "both",
      autoInspect: false,
    });
    const sBoth = formatFillDocxTemplateSyntheticResult(rBoth, caseDir);
    expect(sBoth.docx_size_bytes).toBe(statSync(join(outDir, "m_both.docx")).size);
    expect(sBoth.pdf_size_bytes).toBe(statSync(join(outDir, "m_both.pdf")).size);
    expect(Buffer.byteLength(JSON.stringify(sBoth), "utf8")).toBeLessThan(1024);
  }, 30000);

  test("3. generate_audit_docx (JSON e MD) e generate_technical_note_docx emitem apenas arquivos existentes", async () => {
    const caseDir = join(tempDir, "cases", "caso_audit_tn_sizes");
    const [stDir, outDir] = ["state", "output"].map((s) => join(caseDir, s));
    for (const d of [stDir, outDir]) mkdirSync(d, { recursive: true });

    const auditJsonPath = join(stDir, "relatorio_auditoria.json");
    writeFileSync(
      auditJsonPath,
      JSON.stringify({
        processo_id: "PROC-SIZES-01",
        resumo_executivo: "Síntese de conformidade.",
        apontamentos: [],
      }),
      "utf8"
    );

    const aPdf = await generateAuditDocx(auditJsonPath, join(outDir, "aud_pdf.docx"), {
      outputFormat: "pdf",
    });
    const saPdf = formatGenerateAuditDocxSyntheticResult(aPdf, caseDir);
    expect(saPdf.pdf_size_bytes).toBe(statSync(join(outDir, "aud_pdf.pdf")).size);
    expect("docx_size_bytes" in saPdf).toBe(false);
    expect(Buffer.byteLength(JSON.stringify(saPdf), "utf8")).toBeLessThan(1024);

    const mdPath = join(stDir, "parecer.md");
    writeFileSync(mdPath, "# Parecer Técnico\n\nTexto estruturado para compilação.\n", "utf8");
    const mdBoth = await generateAuditDocxFromMarkdown(mdPath, join(outDir, "aud_md.docx"), {
      outputFormat: "both",
      documentType: "COMPETITIVE_INTEL",
    });
    const sMdBoth = formatGenerateAuditDocxSyntheticResult(mdBoth, caseDir);
    expect(sMdBoth.docx_size_bytes).toBe(statSync(join(outDir, "aud_md.docx")).size);
    expect(sMdBoth.pdf_size_bytes).toBe(statSync(join(outDir, "aud_md.pdf")).size);
    expect(Buffer.byteLength(JSON.stringify(sMdBoth), "utf8")).toBeLessThan(1024);

    const tnBoth = await generateTechnicalNoteDocx(
      {
        document_type: "TECHNICAL_NOTE",
        processo_id: "PROC-TN-SIZES",
        orgao_entidade: "ORGAO_CONTRATANTE",
        artefato_auditado: "Termo de Referência",
        versao_anterior: "Minuta v1.0",
        versao_nova: "Minuta v2.0",
        regime_juridico: "Lei Federal nº 14.133/2021",
        resumo_executivo: "Comparativo sintético.",
        quadro_evolucao: [
          {
            id: "EVO-01",
            secao_titulo: "1.1 — Prazo de entrega",
            tipo_alteracao: "MODIFICACAO",
            redacao_anterior: "Prazo anterior de 10 dias.",
            redacao_nova: "Prazo revisado de 15 dias.",
            justificativa_tecnica: "Adequação operacional.",
            fundamentacao_juridica: "Princípio da razoabilidade.",
          },
        ],
      },
      join(outDir, "nt_both.docx"),
      { outputFormat: "both" }
    );
    const sTnBoth = formatTechnicalNoteSyntheticResult(tnBoth, caseDir);
    expect(sTnBoth.docx_size_bytes).toBe(statSync(join(outDir, "nt_both.docx")).size);
    expect(sTnBoth.pdf_size_bytes).toBe(statSync(join(outDir, "nt_both.pdf")).size);
    expect(Buffer.byteLength(JSON.stringify(sTnBoth), "utf8")).toBeLessThan(1024);

    const tnPdf = await generateTechnicalNoteDocx(
      {
        document_type: "TECHNICAL_NOTE",
        processo_id: "PROC-TN-PDF",
        orgao_entidade: "ORGAO_CONTRATANTE",
        artefato_auditado: "Termo de Referência",
        versao_anterior: "Minuta v1.0",
        versao_nova: "Minuta v2.0",
        regime_juridico: "Lei Federal nº 14.133/2021",
        resumo_executivo: "Comparativo PDF exclusivo.",
        quadro_evolucao: [
          {
            id: "EVO-01",
            secao_titulo: "1.1 — Cláusula incluída",
            tipo_alteracao: "INCLUSAO",
            redacao_anterior: "",
            redacao_nova: "Cláusula incluída.",
            justificativa_tecnica: "Conformidade.",
            fundamentacao_juridica: "Lei 14.133/2021.",
          },
        ],
      },
      join(outDir, "nt_pdf.docx"),
      { outputFormat: "pdf" }
    );
    const sTnPdf = formatTechnicalNoteSyntheticResult(tnPdf, caseDir);
    expect(sTnPdf.pdf_size_bytes).toBe(statSync(join(outDir, "nt_pdf.pdf")).size);
    expect("docx_size_bytes" in sTnPdf).toBe(false);
    expect(Buffer.byteLength(JSON.stringify(sTnPdf), "utf8")).toBeLessThan(1024);
  }, 30000);

  test("4. Pior cenário (paths longos + hygiene + 20 comments_unmatched) compacta mantendo SUMMARY < 1024 B e tamanhos intactos", () => {
    const base = resolve(tempDir, "nested_long_dir_one", "nested_long_dir_two");
    const relOut = "cases/pregao_eletronico_tic_001_2026/output/ETP_Minuta_Consolidada_v2.docx";
    const relPdf = "cases/pregao_eletronico_tic_001_2026/output/ETP_Minuta_Consolidada_v2.pdf";
    const relInsp = "cases/pregao_eletronico_tic_001_2026/state/inspecao_ETP_Minuta_Consolidada_v2.json";
    const relVis = "cases/pregao_eletronico_tic_001_2026/state/mapa_estrutural_ETP_Minuta_Consolidada_v2.md";

    const fillSummary = formatFillDocxTemplateSyntheticResult(
      {
        success: true,
        outputPath: join(base, relOut),
        pdf_path: join(base, relPdf),
        inspection_path: join(base, relInsp),
        structural_map_path: join(base, relVis),
        docx_size_bytes: 1234567,
        pdf_size_bytes: 2345678,
        comments_count: 20,
        comments_unmatched: Array.from(
          { length: 20 },
          (_, i) => `ANCHOR_LONGA_INEXISTENTE_${i}_ABCDEFGHIJKLMNOP`
        ),
        metadata_hygiene_profile: "institutional",
        metadata_hygiene_total_time_minutes: 480,
        message: "Documentos (.docx e .pdf) gerados com sucesso em caminhos longos.",
        next_step_hint: "hint longo",
      },
      base
    );
    expect(Buffer.byteLength(JSON.stringify(fillSummary), "utf8")).toBeLessThan(1024);
    expect(fillSummary.docx_size_bytes).toBe(1234567);
    expect(fillSummary.pdf_size_bytes).toBe(2345678);

    const longAbsBase = resolve("/tmp/unrelated_root");
    const fillAbs = formatFillDocxTemplateSyntheticResult(
      {
        success: true,
        outputPath: "C:/orgao_generico/pasta_muito_longa_1/pasta_muito_longa_2/cases/pregao_eletronico_tic_001_2026/output/ETP_Minuta_Consolidada_v2.docx",
        pdf_path: "C:/orgao_generico/pasta_muito_longa_1/pasta_muito_longa_2/cases/pregao_eletronico_tic_001_2026/output/ETP_Minuta_Consolidada_v2.pdf",
        inspection_path: "C:/orgao_generico/pasta_muito_longa_1/pasta_muito_longa_2/cases/pregao_eletronico_tic_001_2026/state/inspecao_ETP_Minuta_Consolidada_v2.json",
        structural_map_path: "C:/orgao_generico/pasta_muito_longa_1/pasta_muito_longa_2/cases/pregao_eletronico_tic_001_2026/state/mapa_estrutural_ETP_Minuta_Consolidada_v2.md",
        docx_size_bytes: 1234567,
        pdf_size_bytes: 2345678,
        comments_count: 20,
        comments_unmatched: Array.from({ length: 20 }, (_, i) => `ANCHOR_${i}_XXXXXXXXXXXXXX`),
        metadata_hygiene_profile: "institutional",
        metadata_hygiene_total_time_minutes: 480,
        message: "Mensagem longa.",
        next_step_hint: "hint",
      },
      longAbsBase
    );
    expect(Buffer.byteLength(JSON.stringify(fillAbs), "utf8")).toBeLessThan(1024);
    expect(fillAbs.docx_size_bytes).toBe(1234567);
    expect(fillAbs.pdf_size_bytes).toBe(2345678);

    const audAbs = formatGenerateAuditDocxSyntheticResult(
      {
        outputPath: "C:/orgao_generico/pasta_muito_longa_1/pasta_muito_longa_2/cases/pregao_eletronico_tic_001_2026/output/Relatorio_Auditoria_ETP_Final.docx",
        pdf_path: "C:/orgao_generico/pasta_muito_longa_1/pasta_muito_longa_2/cases/pregao_eletronico_tic_001_2026/output/Relatorio_Auditoria_ETP_Final.pdf",
        docx_size_bytes: 1234567,
        pdf_size_bytes: 2345678,
        metadata_hygiene_profile: "institutional",
        metadata_hygiene_total_time_minutes: 480,
        message: "Mensagem longa.",
      },
      longAbsBase
    );
    expect(Buffer.byteLength(JSON.stringify(audAbs), "utf8")).toBeLessThan(1024);
    expect(audAbs.docx_size_bytes).toBe(1234567);
    expect(audAbs.pdf_size_bytes).toBe(2345678);

    const tnAbs = formatTechnicalNoteSyntheticResult(
      {
        outputPath: "C:/orgao_generico/pasta_muito_longa_1/pasta_muito_longa_2/cases/pregao_eletronico_tic_001_2026/output/Nota_Tecnica_Comparativa_v2.docx",
        pdf_path: "C:/orgao_generico/pasta_muito_longa_1/pasta_muito_longa_2/cases/pregao_eletronico_tic_001_2026/output/Nota_Tecnica_Comparativa_v2.pdf",
        docx_size_bytes: 1234567,
        pdf_size_bytes: 2345678,
        total_changes: 148,
        metadata_hygiene_profile: "institutional",
        metadata_hygiene_total_time_minutes: 480,
        message: "Mensagem longa.",
      },
      longAbsBase
    );
    expect(Buffer.byteLength(JSON.stringify(tnAbs), "utf8")).toBeLessThan(1024);
    expect(tnAbs.docx_size_bytes).toBe(1234567);
    expect(tnAbs.pdf_size_bytes).toBe(2345678);
  });
});
