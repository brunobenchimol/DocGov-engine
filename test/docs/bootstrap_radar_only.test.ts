import { describe, expect, it, afterAll } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { bootstrapCase } from "../../src/tools/bootstrap.ts";
import { createSampleRawDocx } from "../helpers/fixtures.ts";
import { handleCallTool } from "../../src/index.ts";
import { runCli } from "../../src/cli/index.ts";

const tempRoots: string[] = [];
function makeCaseDir(slug: string): string {
  const root = mkdtempSync(join(tmpdir(), "docgov-radar-only-"));
  tempRoots.push(root);
  return join(root, "cases", slug);
}

afterAll(() => {
  for (const r of tempRoots) {
    try {
      rmSync(r, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe("P1-1 — bootstrap_case radarOnly: true & source_size_bytes", () => {
  it("falha rápido em combinações contraditórias e sem state/estrutura_*.json", async () => {
    const emptyCase = makeCaseDir("caso_vazio");
    await expect(bootstrapCase(emptyCase, undefined, { radarOnly: true })).rejects.toThrow(
      /estrutura_\*\.json/
    );
    expect(existsSync(join(emptyCase, "inputs"))).toBe(false);

    await expect(
      bootstrapCase(emptyCase, undefined, { radarOnly: true, includeRadar: false })
    ).rejects.toThrow(/incompatível/i);

    await expect(
      bootstrapCase(emptyCase, "/tmp/qualquer_upload", { radarOnly: true })
    ).rejects.toThrow(/uploadsDir/i);
  });

  it("persiste source_size_bytes nos 4 formatos e re-hidrata radar/índice sem reabrir inputs/", async () => {
    const caseDir = makeCaseDir("caso_4_formatos");
    const inputsDir = join(caseDir, "inputs");
    const stateDir = join(caseDir, "state");
    mkdirSync(inputsDir, { recursive: true });

    await createSampleRawDocx(join(inputsDir, "tr.docx"));
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 842]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    page.drawText("1. EDITAL DE LICITACAO - PRAZO DE IMPUGNACAO", { x: 40, y: 780, size: 12, font });
    page.drawText("Da habilitacao: exigencia de atestado tecnico, visita tecnica obrigatoria e garantia contratual.", { x: 40, y: 755, size: 10, font });
    const pdfBuf = await pdfDoc.save();
    const csvContent = "Item;Descricao;Quantidade;Valor_Unitario\n1;Servico TIC;10;1500,00\n2;Licenca;5;2000,00\n";
    const mdContent = [
      "# Termo de Referência",
      "",
      "## 1. Objeto e Prazos",
      "O objeto trata de sustentação de sistemas com exigência de atestado de capacidade técnica e multa.",
      "",
      "## 2. Qualificação Econômico-Financeira",
      "Exige-se patrimônio líquido mínimo de 10% e garantia de proposta.",
    ].join("\n");

    writeFileSync(join(inputsDir, "edital.pdf"), pdfBuf);
    writeFileSync(join(inputsDir, "planilha.csv"), csvContent, "utf-8");
    writeFileSync(join(inputsDir, "anexo.md"), mdContent, "utf-8");

    // 1. Bootstrap completo sem radar para validar persistência de source_size_bytes
    await bootstrapCase(caseDir, undefined, { includeRadar: false });
    for (const [stem, src] of [
      ["edital", "edital.pdf"],
      ["tr", "tr.docx"],
      ["planilha", "planilha.csv"],
      ["anexo", "anexo.md"],
    ] as const) {
      const jsonPath = join(stateDir, `estrutura_${stem}.json`);
      const json = JSON.parse(readFileSync(jsonPath, "utf-8"));
      expect(json.source_size_bytes).toBe(statSync(join(inputsDir, src)).size);
      expect(existsSync(join(stateDir, `radar_hotspots_${stem}.md`))).toBe(false);
    }

    // 2. Remove inputs/ completamente para provar que radarOnly não reabre os arquivos originais
    rmSync(inputsDir, { recursive: true, force: true });

    // 3. Adiciona metadados Tile-512 e OCR em estrutura_edital.json para provar preservação na Tabela 1
    const editalJsonPath = join(stateDir, "estrutura_edital.json");
    const editalJson = JSON.parse(readFileSync(editalJsonPath, "utf-8"));
    editalJson.ocr_applied = true;
    editalJson.ocr_pages = [1];
    editalJson.extracted_images_manifest = [
      {
        page: 1,
        asset_index: 1,
        asset_id: "pag_001_img_01",
        page_class: "EMBEDDED_VISUAL_ASSET",
        coverage_pct: 40,
        width: 512,
        height: 512,
        sha256: "abc123",
      },
    ];
    writeFileSync(editalJsonPath, JSON.stringify(editalJson, null, 2), "utf-8");

    // 4. Adiciona um radar_zonas_caso.md zumbi (como <= 40 hits, deve ser removido)
    const staleZonesPath = join(stateDir, "radar_zonas_caso.md");
    writeFileSync(staleZonesPath, "# zumbi antigo\n", "utf-8");

    // 5. Executa radarOnly via MCP (valida wiring em domain_loaders.ts)
    const res = await handleCallTool("bootstrap_case", {
      caseDir,
      radarOnly: true,
    });
    expect(res.isError).toBeUndefined();
    const payload = JSON.parse(res.content[0].text);
    expect(payload.status).toBe("success");

    for (const stem of ["edital", "tr", "planilha", "anexo"]) {
      const radarPath = join(stateDir, `radar_hotspots_${stem}.md`);
      expect(existsSync(radarPath)).toBe(true);
      expect(statSync(radarPath).size).toBeGreaterThan(50);
    }

    const indexPath = join(stateDir, "indice_mestre_caso.md");
    expect(existsSync(indexPath)).toBe(true);
    const indexMd = readFileSync(indexPath, "utf-8");
    expect(Buffer.byteLength(indexMd, "utf-8")).toBeLessThanOrEqual(16_384);
    expect(indexMd).toContain("estrutura_<stem>.json");
    expect(indexMd).toContain("mapa_estrutural_<stem>.md");
    expect(indexMd).toContain("radar_hotspots_<stem>.md");
    expect(indexMd).toContain("radar_zonas_caso.md");
    expect(indexMd).toContain("assets");
    expect(indexMd).toContain("OCR");
    expect(indexMd).toContain("txt+");
    expect(indexMd).toContain("TOTAL CONSOLIDADO");
    expect(indexMd).toContain(String(editalJson.source_size_bytes));
    expect(existsSync(staleZonesPath)).toBe(false);
  }, 30000);

  it("re-emite radar_zonas_caso.md quando > 40 hits e suporta fallback legado sem source_size_bytes via CLI --radar-only", async () => {
    const caseDir = makeCaseDir("caso_legacy_zonas");
    const inputsDir = join(caseDir, "inputs");
    const stateDir = join(caseDir, "state");
    mkdirSync(inputsDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true });

    const srcFile = join(inputsDir, "grande.md");
    writeFileSync(srcFile, "# Documento legado\n", "utf-8");
    const expectedSize = statSync(srcFile).size;

    // Monta estrutura_*.json legado sem source_size_bytes e com > 40 hits (45 hits em Z1)
    const z1Hits = Array.from({ length: 45 }, (_, i) => ({
      page: 1,
      coord: `P${i}`,
      excerpt: `Cláusula restritiva ${i} com atestado obrigatório.`,
      matched_terms: ["atestado"],
    }));
    const legacyJson = {
      doc_type: "markdown",
      format: "markdown",
      page_count: 1,
      line_count: 45,
      cartography: {
        outline_headings: [{ level: 1, coord: "P0", title: "1. Objeto" }],
        page_signals: [],
        impugnation_zones: { Z2_QUALIFICACAO_TECNICA_ATESTADOS: z1Hits },
      },
      headers: [],
      footers: [],
      paragraphs: z1Hits.map((h, i) => ({
        part: "text",
        index: i,
        paragraphIndex: i,
        style: null,
        text: h.excerpt,
      })),
      tables: [],
      toc_map: { sections: [{ coord: "P0", title: "1. Objeto" }], form_fields: [], tables: [] },
    };
    writeFileSync(join(stateDir, "estrutura_grande.json"), JSON.stringify(legacyJson, null, 2), "utf-8");
    writeFileSync(join(stateDir, "mapa_estrutural_grande.md"), "# Mapa\n" + "linha\n".repeat(45), "utf-8");

    const origLog = console.log;
    let output = "";
    console.log = (...args: any[]) => {
      output += args.join(" ");
    };
    try {
      await runCli(["--bootstrap-case", "--case-dir", caseDir, "--radar-only"]);
    } finally {
      console.log = origLog;
    }

    const parsed = JSON.parse(output);
    expect(parsed.status).toBe("success");
    expect(existsSync(join(stateDir, "radar_hotspots_grande.md"))).toBe(true);
    expect(existsSync(join(stateDir, "radar_zonas_caso.md"))).toBe(true);
    const indexMd = readFileSync(join(stateDir, "indice_mestre_caso.md"), "utf-8");
    expect(indexMd).toContain(String(expectedSize));
    expect(Buffer.byteLength(indexMd, "utf-8")).toBeLessThanOrEqual(16_384);

    // Cleanup helper test of unlinkSync usage
    unlinkSync(join(stateDir, "radar_zonas_caso.md"));
    expect(existsSync(join(stateDir, "radar_zonas_caso.md"))).toBe(false);
  }, 30000);
});
