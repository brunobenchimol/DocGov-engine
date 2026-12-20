import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateTextLinearAuditViewMarkdown } from "../../src/tools/inspect/audit_view_formatter.ts";
import {
  HOTSPOTS_DOSSIER_MAX_BYTES,
  VISUAL_AUDIT_MAX_BYTES,
  capMarkdownArtifactToBytes,
  splitAuditViewIfNeeded,
} from "../../src/tools/inspect/audit_view_split.ts";
import { inspectTextOrMarkdownDocument } from "../../src/tools/inspect/text_markdown_pipeline.ts";
import { buildInspectHybridEnvelope } from "../../src/tools/inspect/markdown_artifacts.ts";
import { buildDocxCartography } from "../../src/core/cartography.ts";
import { flushPendingWrites } from "../../src/utils/fs_safe_io.ts";

describe("Onda A3 — Vetor 4: Bug #2 (audit_view_formatter:350), Split 18 KB e Hotspots <= 18 KB", () => {
  const tempDirs: string[] = [];
  function makeTempDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), `docgov_a3_av_${prefix}_`));
    tempDirs.push(d);
    return d;
  }

  afterAll(async () => {
    await flushPendingWrites();
    for (const d of tempDirs) {
      if (existsSync(d)) rmSync(d, { recursive: true, force: true });
    }
  });

  test("1. Bug #2: generateTextLinearAuditViewMarkdown não concatena string[] com vírgulas implícitas", () => {
    const paragraphs = [
      { index: 0, style: "Heading1", text: "1. Do Objeto e Lote Único" },
      { index: 1, style: null, text: "Exige-se vedação ao consórcio e subcontratação parcial." },
      { index: 2, style: "Heading1", text: "2. Da Planilha de Preços" },
      { index: 3, style: null, text: "Valor estimado R$ 150.000,00 com BDI de 22%." },
    ];
    const cartography = buildDocxCartography(paragraphs, []);
    const md = generateTextLinearAuditViewMarkdown("minuta.md", paragraphs, cartography, true);

    // Linhas da cartografia devem ser separadas por \n e jamais por ",## " ou ",- "
    expect(md).not.toContain(",## ");
    expect(md).not.toContain(",- ");
    expect(md).not.toContain(",### ");
    expect(md).toContain("\n## ");
  });

  test("2. splitAuditViewIfNeeded não cria conteudo_integral quando <= 18 KB e faz split com índice offset=0 quando > 18 KB", () => {
    const small = splitAuditViewIfNeeded({
      auditViewPath: "state/visao_auditoria_pequeno.md",
      stem: "pequeno",
      auditMd: "# Visão\n\n## Bloco 2: Leitura Sequencial Integral\n\n[P0] Curto.\n",
    });
    expect(small.split).toBe(false);
    expect(small.fullContentPath).toBeUndefined();

    const dir = makeTempDir("split");
    const auditViewPath = join(dir, "visao_auditoria_grande.md");
    const bigSections = Array.from(
      { length: 25 },
      (_, i) =>
        `### Página ${String(i + 1).padStart(3, "0")}\n\n` +
        `Linha técnica pericial de edital de licitação com cláusula de habilitação e orçamento detalhado (${i + 1}). `.repeat(12)
    ).join("\n\n");
    const rawAuditMd = `# Visão Linear de Auditoria: grande.pdf\n\n## Bloco 1: Cartografia\n\n- **Total de páginas:** 25\n\n---\n\n## Bloco 2: Conteúdo Integral Paginado\n\n${bigSections}\n`;

    const res = splitAuditViewIfNeeded({ auditViewPath, stem: "grande", auditMd: rawAuditMd });
    expect(res.split).toBe(true);
    expect(Buffer.byteLength(res.auditMd, "utf8")).toBeLessThanOrEqual(VISUAL_AUDIT_MAX_BYTES);
    expect(res.auditMd).toContain("conteudo_integral_grande.md");
    expect(res.fullContentPath).toBe(join(dir, "conteudo_integral_grande.md"));
    expect(res.fullContentMd).toContain("## 📑 Índice de Linhas (Conteúdo Integral)");

    // Prova offset === 0 no índice do conteudo_integral_<stem>.md
    const fullLines = res.fullContentMd!.split("\n");
    for (const entry of res.sectionIndex!) {
      const lineAt = fullLines[entry.startLine - 1];
      expect(lineAt).toMatch(/^#{2,3}\s+/);
      expect(lineAt).toContain(entry.label);
    }
  });

  test("3. capMarkdownArtifactToBytes garante dossie_hotspots_*.md <= 18 KB UTF-8", () => {
    const huge = "# Dossiê de Hotspots\n\n" + "### Bloco\nLinha de contexto com acentuação e análise jurídica.\n".repeat(700);
    const capped = capMarkdownArtifactToBytes(huge, HOTSPOTS_DOSSIER_MAX_BYTES);
    expect(Buffer.byteLength(capped, "utf8")).toBeLessThanOrEqual(HOTSPOTS_DOSSIER_MAX_BYTES);
    expect(capped).toContain("18 KB");
  });

  test("4. Pipeline MD/TXT grava conteudo_integral_<stem>.md de forma síncrona antes do retorno do envelope", async () => {
    const dir = makeTempDir("sync_pipeline");
    const caseDir = join(dir, "cases", "caso_txt");
    mkdirSync(join(caseDir, "inputs"), { recursive: true });
    mkdirSync(join(caseDir, "state"), { recursive: true });

    const bigTxt = Array.from(
      { length: 40 },
      (_, i) => `Cláusula ${i + 1}: Exigência detalhada de comprovação técnica e econômica em pregão eletrônico para contratação de serviços de TIC com SLA de 99,9% e penalidades proporcionais. `.repeat(5)
    ).join("\n\n");
    const mdFile = join(caseDir, "inputs", "edital_grande.md");
    writeFileSync(mdFile, bigTxt, "utf8");

    const insp = await inspectTextOrMarkdownDocument(
      mdFile,
      Buffer.from(bigTxt, "utf8"),
      join(caseDir, "state", "estrutura_edital_grande.json"),
      true,
      true,
      { deferMarkdownWrite: true }
    );

    expect(insp.full_content_path).toBeDefined();
    expect(existsSync(insp.full_content_path!)).toBe(true);

    const env = await buildInspectHybridEnvelope({
      filePath: mdFile,
      outputPath: join(caseDir, "state", "estrutura_edital_grande.json"),
      inspection: insp,
      deferWrite: true,
    });
    expect(env.payload.full_content_path).toContain("conteudo_integral_edital_grande.md");
    expect(Buffer.byteLength(readFileSync(insp.full_content_path!, "utf8"), "utf8")).toBeGreaterThan(
      VISUAL_AUDIT_MAX_BYTES
    );
  });
});
