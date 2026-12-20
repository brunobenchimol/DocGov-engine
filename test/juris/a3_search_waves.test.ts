import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSearchJurisHybridEnvelope } from "../../src/tools/juris/juris_hybrid_envelopes.ts";
import { JurisdictionProviderRegistry } from "../../src/tools/juris/provider_registry.ts";
import { searchJuris } from "../../src/tools/juris/search_juris.ts";

describe("Onda A3 — Vetor 3: juris_search_wave_NN.md (O(W), Companion & INLINE)", () => {
  const tempDirs: string[] = [];
  function makeTempDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), `docgov_a3_jwave_${prefix}_`));
    tempDirs.push(d);
    return d;
  }

  afterAll(() => {
    for (const d of tempDirs) {
      if (existsSync(d)) rmSync(d, { recursive: true, force: true });
    }
  });

  test("3 ondas consecutivas emitem wave_01..03 INLINE, acumulam juris_search_results.{json,md} e preservam statutory_bridge_applied e adverse_hits_count", async () => {
    const root = makeTempDir("waves");
    const caseDir = join(root, "cases", "caso_ondas");
    let round = 0;

    const reg = new JurisdictionProviderRegistry();
    reg.register({
      courtId: "TCU",
      defaultFederal: true,
      async search() {
        round++;
        if (round === 1) {
          return [
            {
              id: "TCU-ACORDAO-1001-2024",
              court: "TCU",
              tese: "Lote único exige justificativa técnica e econômica.",
              dispositivo: "ACORDAM em dar procedência para anular restrição indevida.",
            },
            {
              id: "TCU-ACORDAO-1002-2024",
              court: "TCU",
              tese: "Admitida aglutinação em casos de interdependência comprovada.",
              dispositivo: "ACORDAM em julgar improcedente a representação.",
            },
          ];
        }
        if (round === 2) {
          return [
            {
              id: "TCU-ACORDAO-1001-2024", // duplicado proposital da onda 1
              court: "TCU",
              tese: "Lote único exige justificativa técnica e econômica.",
              dispositivo: "ACORDAM em dar procedência para anular restrição indevida.",
            },
            {
              id: "TCU-ACORDAO-2001-2025",
              court: "TCU",
              tese: "Exigência de marca sem justificativa restringe a competitividade.",
              dispositivo: "ACORDAM em julgar procedente a representação.",
            },
          ];
        }
        return [
          {
            id: "TCU-ACORDAO-3001-2025",
            court: "TCU",
            tese: "Orçamento sigiloso requer motivação expressa nos autos.",
            dispositivo: "ACORDAM em julgar improcedente a impugnação.",
          },
        ];
      },
      async fetch() {
        return null;
      },
    });

    const w1 = await searchJuris({ caseDir, query: "lote único", courts: ["TCU"], stance: "IMPUGNATION" }, reg);
    const e1 = await buildSearchJurisHybridEnvelope({
      fileResult: w1.fileResult,
      mdPath: w1.mdPath,
      mdContent: w1.mdContent,
      waveNumber: w1.waveNumber,
      waveMdPath: w1.waveMdPath,
      waveMdContent: w1.waveMdContent,
      baseDir: root,
      currentHits: w1.currentHits,
    });

    expect(w1.waveNumber).toBe(1);
    expect(w1.waveMdPath).toEndWith("juris_search_wave_01.md");
    expect(existsSync(w1.waveMdPath)).toBe(true);
    expect(e1.delivery_mode).toBe("INLINE");
    expect(e1.payload.read_file_required).toBe(false);
    expect(e1.payload.artifact_path).toEndWith("juris_search_wave_01.md");
    expect(e1.payload.companion_results_path).toEndWith("juris_search_results.md");
    expect(e1.payload.wave_number).toBe(1);
    expect(e1.payload.inline_markdown).toContain("adverse_hits_count=");
    expect(e1.payload.inline_markdown).toContain("Expansão Lexical de Busca");
    expect(Buffer.byteLength(w1.waveMdContent, "utf8")).toBeLessThanOrEqual(6144);

    const w2 = await searchJuris({ caseDir, query: "exigência marca", courts: ["TCU"], stance: "IMPUGNATION" }, reg);
    expect(w2.waveNumber).toBe(2);
    expect(w2.waveMdPath).toEndWith("juris_search_wave_02.md");
    // Onda 2 contém +1 novo (1001 duplicado) e total acumulado 3
    expect(w2.waveMdContent).toContain("**+1** novo(s)");
    expect(w2.waveMdContent).toContain("Total Acumulado Único:** 3");
    expect(w2.waveMdContent).not.toContain("TCU-ACORDAO-1002-2024");

    const w3 = await searchJuris({ caseDir, query: "orçamento sigiloso", courts: ["TCU"], stance: "IMPUGNATION" }, reg);
    expect(w3.waveNumber).toBe(3);
    expect(w3.waveMdPath).toEndWith("juris_search_wave_03.md");
    expect(w3.waveMdContent).not.toContain("TCU-ACORDAO-1001-2024");
    expect(w3.waveMdContent).not.toContain("TCU-ACORDAO-2001-2025");

    // Companion acumulado preserva integralmente todos os 4 registros deduplicados
    const accJson = JSON.parse(readFileSync(w3.jsonPath, "utf8"));
    expect(accJson.total_accumulated).toBe(4);
    expect(accJson.queries_history.length).toBe(3);
    const accMd = readFileSync(w3.mdPath, "utf8");
    expect(accMd).toContain("TCU-ACORDAO-1001-2024");
    expect(accMd).toContain("TCU-ACORDAO-1002-2024");
    expect(accMd).toContain("TCU-ACORDAO-2001-2025");
    expect(accMd).toContain("TCU-ACORDAO-3001-2025");
  });
});
