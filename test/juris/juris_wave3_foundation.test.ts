import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  JurisdictionProviderRegistry,
  TRIAGE_ENABLED_COURTS,
  defaultJurisdictionRegistry,
  searchJuris,
  type JurisdictionProvider,
} from "../../src/tools/juris/index.ts";

describe("Onda 3 Spoke A1 — Fundação JURIS, Split Dispatcher & DF Municipal", () => {
  const dirs: string[] = [];
  const origCacheDir = process.env.DOCGOV_JURIS_CACHE_DIR;

  function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  }

  afterEach(() => {
    if (origCacheDir === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
    else process.env.DOCGOV_JURIS_CACHE_DIR = origCacheDir;
    defaultJurisdictionRegistry.resetAllCircuits();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("1. Roteamento DF Municipal: sphere STATE, MUNICIPAL e ALL seleciona TCDF quando handlesMunicipalSphere=true", () => {
    const reg = new JurisdictionProviderRegistry();
    const mockTcdf: JurisdictionProvider = {
      courtId: "TCDF",
      tier: "STATE",
      uf: "DF",
      handlesMunicipalSphere: true,
      async search() {
        return [];
      },
      async fetch() {
        return null;
      },
    };
    reg.register(mockTcdf);

    expect(reg.getProviderByUf("DF", "STATE")?.courtId).toBe("TCDF");
    expect(reg.getProviderByUf("DF", "MUNICIPAL")?.courtId).toBe("TCDF");
    expect(reg.getProvidersByUf("DF", "MUNICIPAL").map((p) => p.courtId)).toEqual(["TCDF"]);
    expect(reg.getProvidersByUf("DF", "ALL").map((p) => p.courtId)).toEqual(["TCDF"]);

    for (const sphere of ["STATE", "MUNICIPAL", "ALL"] as const) {
      const routed = reg.resolveRouting(undefined, "DF", "licitação", sphere);
      expect(routed.routingInfo.executed_courts).toEqual(["TCU", "STJ", "STF", "TCDF"]);
      expect(routed.routingInfo.unimplemented_uf_requested).toBeNull();
      expect(routed.routingInfo.fallback_notice).toBeNull();
    }

    // Preserva TCM-PA para UF=PA com sphere=MUNICIPAL e fallback para UF sem conector
    expect(reg.getProviderByUf("PA", "MUNICIPAL")?.courtId).toBe("TCM-PA");
    const rjMunicipal = reg.resolveRouting(undefined, "RJ", "licitação", "MUNICIPAL");
    expect(rjMunicipal.routingInfo.unimplemented_uf_requested).toBe("RJ");
    expect(rjMunicipal.routingInfo.fallback_notice).toContain("Graceful Fallback");
  });

  it("2. Despacho triage_mode para as 12 cortes e merge multi-query de STF/STJ/TC com stj_corpus_status", async () => {
    const root = makeTempDir("docgov-w3-dispatch-");
    const caseDir = join(root, "cases", "w3_dispatch");
    const reg = new JurisdictionProviderRegistry();
    const receivedTriageModes = new Map<string, string[]>();

    for (const courtId of TRIAGE_ENABLED_COURTS) {
      const mockProv: JurisdictionProvider = {
        courtId,
        async search() {
          return [];
        },
        async searchWithDiagnostic(query, opts) {
          const prev = receivedTriageModes.get(courtId) || [];
          receivedTriageModes.set(courtId, [...prev, String(opts?.triage_mode || "NONE")]);
          const qTag = query.includes("q1") ? "Q1" : "Q2";
          return {
            hits: [
              {
                id: `${courtId}-HIT-${qTag}`,
                court: courtId,
                tese: `Tese ${courtId} ${qTag} sobre contratação.`,
                ano: 2025,
              },
            ],
            diagnostic: {
              court: courtId,
              status: "ok",
              hits: 1,
              latency_ms: 5,
              error: null,
              source_mode: "LIVE",
            },
            ...(courtId === "STF"
              ? {
                  stf_triage: {
                    mode: "compare" as const,
                    scope_note: "Controle concentrado + RG",
                    counts: {
                      vinculante_erga_omnes: 1,
                      sumulas_plenario: 0,
                      turmas: 0,
                      decisoes_monocraticas: 0,
                      nao_classificado: 0,
                      filtered_out: 0,
                    },
                    buckets: {
                      vinculante_erga_omnes: [{ id: `STF-${qTag}`, kind: "ADI", year: 2025, title: `STF ${qTag}` }],
                      sumulas_plenario: [],
                      turmas: [],
                      decisoes_monocraticas: [],
                      nao_classificado: [],
                    },
                    raw_diff: { raw_total: 1, raw_top_ids: [`STF-${qTag}`], filtered_out_ids: [] },
                  },
                }
              : {}),
            ...(courtId === "STJ"
              ? {
                  stj_corpus_status: "BACKFILLING" as const,
                  stj_triage: {
                    mode: "compare" as const,
                    corpus_status: "BACKFILLING" as const,
                    coverage_summary: "2024-2026",
                    counts: {
                      precedentes_qualificados: 1,
                      corte_especial_secoes: 0,
                      turmas: 0,
                      decisoes_monocraticas: 0,
                      nao_classificado: 0,
                      filtered_out: 0,
                    },
                    buckets: {
                      precedentes_qualificados: [{ id: `STJ-${qTag}`, kind: "TEMA", year: 2025, title: `STJ ${qTag}` }],
                      corte_especial_secoes: [],
                      turmas: [],
                      decisoes_monocraticas: [],
                      nao_classificado: [],
                    },
                    raw_diff: { raw_total: 1, raw_top_ids: [`STJ-${qTag}`], filtered_out_ids: [] },
                  },
                }
              : {}),
            ...(["TCE-CE", "TCDF", "TCE-PA", "TCM-PA", "TCE-SP", "TCE-MG", "TCE-PR"].includes(courtId)
              ? {
                  tc_triage: {
                    mode: "compare" as const,
                    courts: [courtId],
                    scope_note: "Controle externo estadual/distrital",
                    counts: {
                      sumulas_prejulgados_consultas: 0,
                      plenario: 1,
                      camaras: 0,
                      decisoes_singulares: 0,
                      nao_classificado: 0,
                      filtered_out: 0,
                    },
                    buckets: {
                      sumulas_prejulgados_consultas: [],
                      plenario: [{ id: `${courtId}-${qTag}`, kind: "PLENARIO", year: 2025, title: `${courtId} ${qTag}` }],
                      camaras: [],
                      decisoes_singulares: [],
                      nao_classificado: [],
                    },
                    raw_diff: { raw_total: 1, raw_top_ids: [`${courtId}-${qTag}`], filtered_out_ids: [] },
                  },
                }
              : {}),
          };
        },
        async fetch() {
          return null;
        },
      };
      reg.register(mockProv);
    }

    expect([...TRIAGE_ENABLED_COURTS]).toEqual([
      "TST",
      "AGU",
      "TCU",
      "STF",
      "STJ",
      "TCE-CE",
      "TCDF",
      "TCE-PA",
      "TCM-PA",
      "TCE-SP",
      "TCE-MG",
      "TCE-PR",
    ]);

    const res = await searchJuris(
      {
        caseDir,
        query: "q1 contratacao | q2 licitacao",
        courts: [...TRIAGE_ENABLED_COURTS],
        triage_mode: "compare",
      },
      reg
    );

    for (const court of TRIAGE_ENABLED_COURTS) {
      expect(receivedTriageModes.get(court)).toEqual(["compare", "compare"]);
    }
    expect(res.fileResult.stf_triage?.counts.vinculante_erga_omnes).toBe(2);
    expect(res.fileResult.stj_triage?.counts.precedentes_qualificados).toBe(2);
    expect(res.fileResult.stj_corpus_status).toBe("BACKFILLING");
    expect(res.fileResult.tc_triage?.counts.plenario).toBe(14);
    expect(res.fileResult.tc_triage?.courts).toEqual([
      "TCE-CE",
      "TCDF",
      "TCE-PA",
      "TCM-PA",
      "TCE-SP",
      "TCE-MG",
      "TCE-PR",
    ]);
    expect(res.mdContent).toContain("STJ(backfilling:2024-2026)");
  });
});
