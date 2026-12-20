import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSearchPncpHybridEnvelope } from "../../src/tools/pncp/pncp_hybrid_envelopes.ts";
import { PNCP_OBJETO_MAX_CHARS, capPncpObjeto } from "../../src/tools/pncp/pncp_wave_renderer.ts";
import { searchPncpContracts } from "../../src/tools/pncp/search_contracts.ts";

describe("Onda A3 — Vetor 3 (market): pncp_search_wave_NN.md e cap objeto <= 280 chars", () => {
  const tempDirs: string[] = [];
  function makeTempDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), `docgov_a3_pwave_${prefix}_`));
    tempDirs.push(d);
    return d;
  }

  afterAll(() => {
    for (const d of tempDirs) {
      if (existsSync(d)) rmSync(d, { recursive: true, force: true });
    }
  });

  test("capPncpObjeto trunca determinísticamente em <= 280 chars", () => {
    const longObj = "Aquisição de equipamentos de rede com garantia estendida e suporte técnico 24x7. ".repeat(10);
    const capped = capPncpObjeto(longObj);
    expect(capped.length).toBeLessThanOrEqual(PNCP_OBJETO_MAX_CHARS);
    expect(capped.endsWith("...")).toBe(true);
  });

  test("2 ondas consecutivas emitem wave_01 e wave_02 INLINE e preservam pncp_search_results.{json,md} acumulado", async () => {
    const root = makeTempDir("waves");
    const caseDir = join(root, "cases", "caso_pncp");
    const longObj = "Contratação de plataforma integrada de gestão documental e assinatura eletrônica com disponibilidade mínima de 99,9%. ".repeat(6);
    let call = 0;

    const server = Bun.serve({
      port: 0,
      fetch() {
        call++;
        if (call === 1) {
          return Response.json({
            items: [
              {
                orgao_cnpj: "00000000000191",
                ano: 2025,
                numero_sequencial: 10,
                orgao_nome: "ORGAO_A",
                uf: "DF",
                title: "PE 10/2025",
                description: longObj,
                modalidade_licitacao_nome: "Pregão Eletrônico",
                valor_global: 120000,
                data_publicacao_pncp: "2025-02-10T10:00:00",
              },
            ],
          });
        }
        return Response.json({
          items: [
            {
              orgao_cnpj: "00000000000191",
              ano: 2025,
              numero_sequencial: 10, // duplicado
              orgao_nome: "ORGAO_A",
              uf: "DF",
              title: "PE 10/2025",
              description: longObj,
              modalidade_licitacao_nome: "Pregão Eletrônico",
              valor_global: 120000,
              data_publicacao_pncp: "2025-02-10T10:00:00",
            },
            {
              orgao_cnpj: "00000000000272",
              ano: 2025,
              numero_sequencial: 20,
              orgao_nome: "ORGAO_B",
              uf: "SP",
              title: "PE 20/2025",
              description: "Licença corporativa de banco de dados relacional.",
              modalidade_licitacao_nome: "Pregão Eletrônico",
              valor_global: 250000,
              data_publicacao_pncp: "2025-03-01T10:00:00",
            },
          ],
        });
      },
    });

    try {
      const baseUrl = `http://127.0.0.1:${server.port}`;
      const w1 = await searchPncpContracts(caseDir, "gestão documental", { baseUrl });
      const e1 = await buildSearchPncpHybridEnvelope(w1);

      expect(w1.waveNumber).toBe(1);
      expect(w1.waveMdPath).toEndWith("pncp_search_wave_01.md");
      expect(existsSync(w1.waveMdPath!)).toBe(true);
      expect(e1.delivery_mode).toBe("INLINE");
      expect(e1.payload.artifact_path).toEndWith("pncp_search_wave_01.md");
      expect(e1.payload.companion_results_path).toEndWith("pncp_search_results.md");
      expect(e1.payload.wave_number).toBe(1);
      expect(e1.payload.inline_markdown).toContain("...");
      expect(e1.payload.inline_markdown!.length).toBeLessThan(2048);

      const w2 = await searchPncpContracts(caseDir, "banco de dados", { baseUrl });
      expect(w2.waveNumber).toBe(2);
      expect(w2.waveMdPath).toEndWith("pncp_search_wave_02.md");

      const wave2Md = readFileSync(w2.waveMdPath!, "utf8");
      expect(wave2Md).toContain("**+1** novo(s)");
      expect(wave2Md).toContain("Total Acumulado:** 2");

      const accJson = JSON.parse(readFileSync(w2.resultsJsonPath, "utf8"));
      expect(accJson.wave_number).toBe(2);
      expect(accJson.total_candidates).toBe(2);
      const accMd = readFileSync(w2.resultsMdPath, "utf8");
      expect(accMd).toContain("00000000000191/2025/10");
      expect(accMd).toContain("00000000000272/2025/20");
    } finally {
      server.stop(true);
    }
  });
});
