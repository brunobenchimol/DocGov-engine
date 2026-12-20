import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DOSSIER_CAP_1B_CHARS,
  DOSSIER_CAP_2A_CHARS,
  DOSSIER_CAP_2A_MAX_TAGS,
  DOSSIER_CAP_2B_CHARS,
  DOSSIER_CAP_3_CHARS,
  DOSSIER_CAP_4_CHARS,
  DOSSIER_CAP_5A_CHARS,
  DOSSIER_CAP_5A_MAX_ITEMS,
  DOSSIER_CAP_6A_CHARS,
  DOSSIER_CAP_TOPIC_MAX_SLICES,
  DOSSIER_MAX_BYTES,
  generateFullAnatomicalWithIndex,
} from "../../src/tools/juris/anatomical_markdown.ts";
import { sliceAcordaoAnatomically } from "../../src/tools/juris/anatomical_slicer.ts";
import { DOSSIER_TRUNCATION_MARKER } from "../../src/tools/juris/anatomical_metadata_helpers.ts";
import { writeFileSafeSync } from "../../src/utils/fs_safe_io.ts";
import { fetchJuris } from "../../src/tools/juris/fetch_juris.ts";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";

describe("Onda A3 — Dossiê Anatômico (Caps 1B..6A, Hard-Cap 10 KB, Bug #1 offset=0 & Bug #3a amicus)", () => {
  const tempDirs: string[] = [];
  function makeTempDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), `docgov_a3_anat_${prefix}_`));
    tempDirs.push(d);
    return d;
  }

  afterAll(() => {
    for (const d of tempDirs) {
      if (existsSync(d)) rmSync(d, { recursive: true, force: true });
    }
  });

  function buildHeavyTcuAcordao() {
    const longPara = (tag: string, reps: number) =>
      `${tag}: Fundamentação técnica detalhada com acentuação jurídica e referência normativa. `.repeat(reps);
    const nineItems = Array.from(
      { length: 12 },
      (_, i) => `9.${i + 1}. Determinar providência administrativa completa número ${i + 1} com prazo de 30 dias úteis e comprovação documental nos autos.`
    ).join("\n");

    return {
      NUMEROACORDAO: "1234",
      ANOACORDAO: 2024,
      COLEGIADO: "Plenário",
      PROCESSO: "TC 012.345/2024-0",
      RELATOR: "Min. Relator Exemplo",
      DATASESSAOFORMATADA: "15/05/2024",
      ENTIDADE: "ORGAO_CONTRATANTE " + "Secretaria Especial de Infraestrutura e Tecnologia da Informação ".repeat(10),
      INDEXACAO: Array.from({ length: 20 }, (_, i) => `TAG_INDEXACAO_JURIDICA_${i + 1}_LICITACAO`),
      ENUNCIADO: longPara("TESE_PRINCIPAL", 45),
      RELATORIO: `1. Histórico\n${longPara("REL_A", 50)}\n2. Instrução Técnica\n${longPara("REL_B", 50)}\n3. Licitação e Preços\n${longPara("LICITACAO_PRECOS_ITEM", 50)}\n4. Habilitação e Licitação\n${longPara("LICITACAO_HABILITACAO", 50)}\n5. Contrato e Licitação\n${longPara("LICITACAO_CONTRATO", 50)}`,
      VOTO: `1. Análise de Mérito\n${longPara("VOTO_LICITACAO_MERITO", 60)}\n2. Conclusão e Licitação\n${longPara("VOTO_LICITACAO_CONCLUSAO", 60)}`,
      ACORDAO: `ACORDAM os Ministros do TCU em:\n${nineItems}`,
      QUORUM: "Ministros presentes: " + "Ministro Nome Completo Exemplo, ".repeat(18),
    };
  }

  test("1. Caps por camada (1B..6A) e hard-cap UTF-8 <= 10240 B (sem e com topicFilter)", () => {
    const heavy = buildHeavyTcuAcordao();

    // Sem topicFilter
    const sliced = sliceAcordaoAnatomically(heavy, {
      court: "TCU",
      fullRelLink: "juris_tcu_1234_2024/inteiro_teor_anatomico.md",
      sourceBanner: "> **Fonte de Autenticação:** `LIVE`\n\n",
    });

    const bytes = Buffer.byteLength(sliced.dossieMarkdown, "utf8");
    expect(bytes).toBeLessThanOrEqual(DOSSIER_MAX_BYTES);
    expect(sliced.truncatedLayers).toBe(true);
    expect(sliced.dossieMarkdown).toContain(DOSSIER_TRUNCATION_MARKER);
    expect(sliced.dossieMarkdown).toContain("Índice do Inteiro Teor (linhas):");

    // 1B <= 300 chars
    const entLine = sliced.dossieMarkdown.match(/- \*\*Unidade Jurisdicionada:\*\* (.+)/)?.[1] ?? "";
    expect(entLine.length).toBeLessThanOrEqual(DOSSIER_CAP_1B_CHARS);

    // 2A <= 12 tags / 400 chars (+ marcador [+N tags])
    const idxLine = sliced.dossieMarkdown.match(/\*\*Indexação:\*\* `([^`]+)`/)?.[1] ?? "";
    expect(idxLine).toContain("[+");
    const tagsPart = idxLine.replace(/\s*•\s*\[\+\d+ tags\]$/, "");
    expect(tagsPart.length).toBeLessThanOrEqual(DOSSIER_CAP_2A_CHARS);
    expect(tagsPart.split(" • ").length).toBeLessThanOrEqual(DOSSIER_CAP_2A_MAX_TAGS);

    // 2B <= 1800 chars (bloco de citação)
    const ementaBlock = sliced.dossieMarkdown.match(/## 2\. Ementa & Tese Fixada[\s\S]*?(?=\n## 3)/)?.[0] ?? "";
    const quotedLen = ementaBlock
      .split("\n")
      .filter((l) => l.startsWith("> ") && !l.startsWith("> *[Trecho"))
      .map((l) => l.slice(2))
      .join("\n").length;
    expect(quotedLen).toBeLessThanOrEqual(DOSSIER_CAP_2B_CHARS);

    // 5A <= 8 itens 9.x e <= 1800 chars
    const sec5 = sliced.dossieMarkdown.match(/## 5\. Dispositivo[\s\S]*?(?=\n## 6)/)?.[0] ?? "";
    const bulletItems = sec5.split("\n").filter((l) => l.startsWith("- "));
    expect(bulletItems.length).toBeLessThanOrEqual(DOSSIER_CAP_5A_MAX_ITEMS);
    expect(bulletItems.join("").length).toBeLessThanOrEqual(DOSSIER_CAP_5A_CHARS + 32);

    // 6A <= 350 chars
    const qLine = sliced.dossieMarkdown.match(/- \*\*Quórum:\*\* (.+)/)?.[1] ?? "";
    expect(qLine.length).toBeLessThanOrEqual(DOSSIER_CAP_6A_CHARS + 10);

    // Com topicFilter (max 3 fatias e <= 10 KB UTF-8)
    const slicedTopic = sliceAcordaoAnatomically(heavy, {
      court: "TCU",
      topicFilter: "licitacao",
      fullRelLink: "juris_tcu_1234_2024/inteiro_teor_anatomico.md",
      sourceBanner: "> **Fonte de Autenticação:** `LIVE` *(cache TTL 24h, coletado em 2026-12-20T12:00:00Z)*\n\n",
    });
    expect(slicedTopic.topicsMatched).toBeLessThanOrEqual(DOSSIER_CAP_TOPIC_MAX_SLICES);
    expect(Buffer.byteLength(slicedTopic.dossieMarkdown, "utf8")).toBeLessThanOrEqual(DOSSIER_MAX_BYTES);
    expect(slicedTopic.truncatedLayers).toBe(true);
    expect(slicedTopic.dossieMarkdown).toContain("Índice do Inteiro Teor (linhas):");

    // Constantes expostas mantêm metas de design
    expect(DOSSIER_CAP_3_CHARS).toBe(1200);
    expect(DOSSIER_CAP_4_CHARS).toBe(2000);
  });

  test("2. Bug #3a: stripAmicusCuriaeBlocks é aplicado efetivamente ao display da camada 1B no STF", () => {
    const stfDoc = {
      id: "ADI 9999",
      colegiado: "Tribunal Pleno",
      processo: "ADI 9999/DF",
      relator: "Min. Relator STF",
      entidade: "REQTE: ORGAO_A; AM. CURIAE.: INSTITUTO_PETRO_EXEMPLO_SA; INTDO: ORGAO_B",
      ementa: "EMENTA: Controle abstrato de constitucionalidade. Lei 14.133/2021.",
      relatorio: "Relatório breve.",
      voto: "Voto breve.",
      acordao: "Decisão: improcedente.",
    };
    const res = sliceAcordaoAnatomically(stfDoc, { court: "STF" });
    expect(res.layers.layer_1B_entity_regime.entidade).not.toMatch(/AM\.\s*CURIAE/i);
    expect(res.dossieMarkdown).not.toMatch(/AM\.\s*CURIAE/i);
  });

  test("3. Bug #1: Índice Anatômico single-pass aponta com offset === 0 no arquivo gravado (LIVE e cache TTL)", async () => {
    const dir = makeTempDir("offset");
    const fakeDoc = buildHeavyTcuAcordao();

    // Testa diretamente generateFullAnatomicalWithIndex com sourceBanner de 2 linhas
    const bannerLive = "> **Fonte de Autenticação:** `LIVE`\n\n";
    const bannerCache = "> **Fonte de Autenticação:** `LIVE` *(cache TTL 24h, coletado em 2026-12-20T12:00:00Z)*\n\n";

    for (const banner of [bannerLive, bannerCache]) {
      const sliced = sliceAcordaoAnatomically(fakeDoc, { court: "TCU", sourceBanner: banner });
      expect(sliced.sectionIndex).toBeDefined();
      const fullPath = join(dir, "inteiro_teor_anatomico.md");
      writeFileSafeSync(fullPath, sliced.fullMarkdown);
      const diskLines = readFileSync(fullPath, "utf8").split("\n");

      expect(diskLines[0]).toBe(banner.trim());
      expect(sliced.fullMarkdown).toContain("## 📑 Índice Anatômico de Seções");

      for (const entry of sliced.sectionIndex!) {
        const headerAtStartLine = diskLines[entry.startLine - 1];
        expect(headerAtStartLine).toBe(`## ${entry.label}`);
        expect(entry.endLine).toBeGreaterThanOrEqual(entry.startLine);
        expect(diskLines[entry.endLine - 1]).toBeDefined();
      }
    }

    // Smoke de generateFullAnatomicalWithIndex sem banner também deve ter offset === 0
    const slicedNoBanner = sliceAcordaoAnatomically(fakeDoc, { court: "TCU" });
    const noBanner = generateFullAnatomicalWithIndex(
      "TCU Acórdão 1234/2024",
      slicedNoBanner.layers,
      "Texto relatorio",
      "Texto voto",
      "Texto acordao"
    );
    const linesNoBanner = noBanner.fullMarkdown.split("\n");
    for (const entry of noBanner.sectionIndex) {
      expect(linesNoBanner[entry.startLine - 1]).toBe(`## ${entry.label}`);
    }

    // Testa fluxo completo de fetchJuris com provider stub isolado (sem rede externa)
    const originalTcu = defaultJurisdictionRegistry.get("TCU");
    try {
      defaultJurisdictionRegistry.register({
        courtId: "TCU",
        async search() { return []; },
        async fetch() {
          return {
            id: "1234/2024",
            court: "TCU",
            exists: true,
            source: "LIVE",
            cache_hit: true,
            fetched_at: "2026-12-20T12:00:00Z",
            rawTextOrJson: fakeDoc,
          };
        },
      });
      const fetchRes = await fetchJuris({
        caseDir: join(dir, "cases", "caso_idx"),
        court: "TCU",
        acordaoIdOrUrl: "1234/2024",
      });
      const persistedFullLines = readFileSync(fetchRes.fullPath, "utf8").split("\n");
      for (const entry of fetchRes.slicedResult.sectionIndex!) {
        expect(persistedFullLines[entry.startLine - 1]).toBe(`## ${entry.label}`);
      }
      expect(Buffer.byteLength(readFileSync(fetchRes.dossiePath, "utf8"), "utf8")).toBeLessThanOrEqual(
        DOSSIER_MAX_BYTES
      );
    } finally {
      if (originalTcu) defaultJurisdictionRegistry.register(originalTcu);
    }
  });
});
