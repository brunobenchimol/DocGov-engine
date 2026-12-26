// ============================================================================
// Testes Determinísticos Spoke E1 (v1.7.15 Core P0) — Roteamento, STF, TCU & Triagem
// Cobertura: REG-01..REG-05 (FIX-01..FIX-05)
// ============================================================================

import { afterAll, afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getMcpToolsDefinition } from "../../src/mcp/tools_definition.ts";
import {
  MCP_ALL_TOOLS_LIST_MAX_CHARS,
  MCP_DOMAIN_TOOLS_LIST_MAX_CHARS,
} from "../../src/config/mcp_limits.ts";
import { detectCourtFromRef, fetchJuris } from "../../src/tools/juris/fetch_juris.ts";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";
import { searchJuris } from "../../src/tools/juris/search_juris.ts";
import {
  DEFAULT_STJ_PUBLIC_ORGANS,
  closeAllStjStores,
  openStjStore,
} from "../../src/tools/juris/providers/stj_sqlite_store.ts";
import {
  formatStjPublicId,
  mapStjCorpusHitToResult,
} from "../../src/tools/juris/providers/stj_provider_mapper.ts";
import { stripHtmlTags } from "../../src/tools/juris/providers/tcu_provider.ts";

const tempDirs: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];
const savedEnv = {
  STF: process.env.DOCGOV_STF_BASE_URL,
  TCU: process.env.DOCGOV_TCU_BASE_URL,
  STJ: process.env.DOCGOV_STJ_BASE_URL,
  CACHE: process.env.DOCGOV_JURIS_CACHE_DIR,
  DISABLE_BG: process.env.DOCGOV_DISABLE_BG_SYNC,
  JURIS_STJ: process.env.DOCGOV_JURIS_STJ_URL,
  JURIS_BASE: process.env.DOCGOV_JURIS_BASE_URL,
};

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

beforeEach(() => {
  closeAllStjStores();
  defaultJurisdictionRegistry.resetAllCircuits();
  process.env.DOCGOV_DISABLE_BG_SYNC = "1";
  delete process.env.DOCGOV_JURIS_STJ_URL;
  delete process.env.DOCGOV_JURIS_BASE_URL;
});

afterEach(() => {
  while (servers.length > 0) {
    servers.pop()!.stop(true);
  }
  closeAllStjStores();
  defaultJurisdictionRegistry.resetAllCircuits();
  for (const [k, v] of [
    ["DOCGOV_STF_BASE_URL", savedEnv.STF],
    ["DOCGOV_TCU_BASE_URL", savedEnv.TCU],
    ["DOCGOV_STJ_BASE_URL", savedEnv.STJ],
    ["DOCGOV_JURIS_CACHE_DIR", savedEnv.CACHE],
    ["DOCGOV_DISABLE_BG_SYNC", savedEnv.DISABLE_BG],
    ["DOCGOV_JURIS_STJ_URL", savedEnv.JURIS_STJ],
    ["DOCGOV_JURIS_BASE_URL", savedEnv.JURIS_BASE],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

afterAll(() => {
  closeAllStjStores();
  for (const dir of tempDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe("Spoke E1 — FIX-01: Roteador estrito, court param, STJ-<id> e zero fallback TCU", () => {
  it("REG-01a: detectCourtFromRef roteia STF, STJ e TCU explícitos e retorna null em ambíguos", () => {
    for (const ref of [
      "seq-sumula746",
      "seq-sumula746 STF",
      "STF-seq-sumula746",
      "repercussao-geral123",
      "colac456",
      "SV 10",
      "SV-10",
      "Súmula Vinculante 10",
      "Súmula 10 STF",
      "Súmula 10/STF",
      "Súmula 10-STF",
    ]) {
      expect(detectCourtFromRef(ref)).toBe("STF");
    }

    for (const ref of [
      "STJ-000584364",
      "STJ-TEMA-1397",
      "REsp 1800001",
      "AREsp 2020001",
      "RMS 65432",
      "AgInt 112233",
      "EREsp 998877",
      "QO 1096",
    ]) {
      expect(detectCourtFromRef(ref)).toBe("STJ");
    }

    for (const ref of [
      "SUMULA-TCU-247",
      "Súmula 247 TCU",
      "Súmula 247/TCU",
      "Acórdão 1272/2026-TCU-Plenário",
    ]) {
      expect(detectCourtFromRef(ref)).toBe("TCU");
    }

    for (const ref of ["000584364", "234298", "seq-sumula", "sumula-473", "desconhecido"]) {
      expect(detectCourtFromRef(ref)).toBeNull();
    }
  });

  it("REG-01b: MCP expõe parâmetro court em fetch_juris respeitando tetos ADR-E02 (juris <= 4.500 / all <= 30.000 chars)", () => {
    const tools = getMcpToolsDefinition();
    const fetchDef = tools.find((t) => t.name === "fetch_juris");
    expect(fetchDef).toBeDefined();
    const courtProp = (fetchDef!.inputSchema.properties as Record<string, any>).court;
    expect(courtProp).toBeDefined();
    expect(courtProp.type).toBe("string");
    expect(courtProp.description.length).toBeGreaterThan(10);
    const jurisDefs = tools.filter((t) => t.name === "search_juris" || t.name === "fetch_juris");
    expect(JSON.stringify(jurisDefs).length).toBeLessThanOrEqual(MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.juris);
    expect(JSON.stringify(tools).length).toBeLessThanOrEqual(MCP_ALL_TOOLS_LIST_MAX_CHARS);
  });

  it("REG-01c: número puro sem court falha com [JURIS_ID_COURT_UNRESOLVED] sem chamar TCU; com court='STJ' resolve no SQLite e emite STJ-<id>", async () => {
    const cacheDir = makeTempDir("docgov_e1_stj_cache_");
    process.env.DOCGOV_JURIS_CACHE_DIR = cacheDir;

    let tcuHits = 0;
    let stjCkanHits = 0;
    const tcuMock = Bun.serve({
      port: 0,
      fetch() {
        tcuHits++;
        return Response.json({ documentos: [] });
      },
    });
    const stjMock = Bun.serve({
      port: 0,
      fetch() {
        stjCkanHits++;
        return Response.json({ success: false, result: { resources: [] } }, { status: 404 });
      },
    });
    servers.push(tcuMock);
    process.env.DOCGOV_TCU_BASE_URL = `http://127.0.0.1:${tcuMock.port}`;
    process.env.DOCGOV_STJ_BASE_URL = `http://127.0.0.1:${stjMock.port}`;
    process.env.DOCGOV_DISABLE_BG_SYNC = "1";

    try {
      const caseDir = join(makeTempDir("docgov_e1_stj_case_"), "cases", "reg01");
      await expect(fetchJuris({ acordaoIdOrUrl: "000584364", caseDir })).rejects.toThrow(
        /\[JURIS_ID_COURT_UNRESOLVED\]/
      );
      expect(tcuHits).toBe(0);

      // Popular SQLite STJ com espelho numérico puro "000584364"
      const store = openStjStore();
      store.upsertAcordaosBatch([
        {
          id: "000584364",
          dataset: "primeira-turma",
          numero_registro: "2024/0058436-4",
          numero_processo: "1999123",
          sigla_classe: "REsp",
          orgao_julgador: "Primeira Turma",
          relator: "Ministro Relator Alpha",
          data_publicacao_iso: "2025-04-10",
          data_publicacao_raw: "10/04/2025",
          tipo_decisao: "ACÓRDÃO",
          ementa: "ADMINISTRATIVO. LICITAÇÃO. ESPELHO NUMERICO STJ 000584364.",
          decisao: "Vistos, relatados e discutidos, negou-se provimento.",
          tese_juridica: "",
          tema: "",
          referencias_legislativas: "",
          notas: "",
          informacoes_complementares: "",
        },
      ]);
      store.upsertCheckpoint({
        resource_key: "phase:p1:precedentes-qualificados",
        dataset: "precedentes-qualificados",
        resource_id: "p1",
        status: "DONE",
        row_count: 1,
      });
      for (const slug of DEFAULT_STJ_PUBLIC_ORGANS) {
        store.upsertCheckpoint({ resource_key: `phase:p2:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
        store.upsertCheckpoint({ resource_key: `phase:p3:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
      }

      // Emissão STJ-<id> idempotente no search_juris
      expect(formatStjPublicId("000584364")).toBe("STJ-000584364");
      expect(formatStjPublicId("STJ-000584364")).toBe("STJ-000584364");
      const stjSearch = await searchJuris({
        query: "ESPELHO NUMERICO STJ 000584364",
        courts: ["STJ"],
        caseDir,
      });
      expect(stjSearch.currentHits.some((h) => h.id === "STJ-000584364")).toBe(true);

      // Fetch com court explícito resolve número puro no STJ
      const fetched = await fetchJuris({
        acordaoIdOrUrl: "000584364",
        court: "stj",
        caseDir,
      });
      expect(fetched.court).toBe("STJ");
      expect(fetched.slicedResult.dossieMarkdown).toContain("ESPELHO NUMERICO STJ 000584364");
      expect(tcuHits).toBe(0);
      expect(stjCkanHits).toBe(0);
    } finally {
      stjMock.stop(true);
      closeAllStjStores();
    }
  });
});

describe("Spoke E1 — FIX-02: Separação estrita STF Súmula Vinculante vs. Súmula comum", () => {
  it("REG-02: SV 10 vs Súmula 10, SV 599 inexistente bloqueada, size>=5 sem filtro ES booleano e IDs seq-sumula/repercussao-geral/colac", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov_e1_stf_cache_");
    const observedBodies: any[] = [];

    const stfMock = Bun.serve({
      port: 0,
      async fetch(req) {
        const body = (await req.json()) as any;
        observedBodies.push(body);
        const rawStr = JSON.stringify(body?.query || {});
        const base = body?.query?.bool?.filter?.[0]?.term?.base;

        if (base === "sumulas" && rawStr.includes("seq-sumula746")) {
          return Response.json({
            result: {
              hits: {
                hits: [
                  {
                    _source: {
                      id: "seq-sumula746",
                      base: "sumulas",
                      is_vinculante: false,
                      sumula_numero: 746,
                      titulo: "Súmula 746",
                      sumula_texto: "Enunciado oficial da Súmula 746 do STF.",
                    },
                  },
                ],
              },
            },
          });
        }

        if (base === "sumulas" && rawStr.includes("10")) {
          return Response.json({
            result: {
              hits: {
                hits: [
                  {
                    _source: {
                      id: "seq-sumula10",
                      base: "sumulas",
                      is_vinculante: false,
                      sumula_numero: 10,
                      titulo: "Súmula 10",
                      sumula_texto: "Enunciado da Súmula COMUM 10 do STF.",
                    },
                  },
                  {
                    _source: {
                      id: "seq-sumulavinculante10",
                      base: "sumulas",
                      is_vinculante: true,
                      sumula_numero: 10,
                      titulo: "Súmula vinculante 10",
                      sumula_texto: "Viola a cláusula de reserva de plenário a decisão de órgão fracionário.",
                    },
                  },
                ],
              },
            },
          });
        }

        if (base === "sumulas" && rawStr.includes("599")) {
          // Simula ES onde só existe Súmula comum 599 (inclusive omitindo is_vinculante)
          return Response.json({
            result: {
              hits: {
                hits: [
                  {
                    _source: {
                      id: "seq-sumula599",
                      base: "sumulas",
                      sumula_numero: 599,
                      titulo: "Súmula 599",
                      sumula_texto: "Enunciado da Súmula comum 599 (sem campo is_vinculante).",
                    },
                  },
                ],
              },
            },
          });
        }

        if (base === "acordaos" && (rawStr.includes("repercussao-geral123") || rawStr.includes("colac456"))) {
          const id = rawStr.includes("colac456") ? "colac456" : "repercussao-geral123";
          return Response.json({
            result: {
              hits: {
                hits: [
                  {
                    _source: {
                      id,
                      base: "acordaos",
                      titulo: `RE ${id}`,
                      ementa_texto: `Ementa oficial de ${id}.`,
                      decisao_texto: "O Tribunal, por unanimidade, conheceu do recurso.",
                    },
                  },
                ],
              },
            },
          });
        }

        return Response.json({ result: { hits: { hits: [] } } });
      },
    });
    servers.push(stfMock);
    process.env.DOCGOV_STF_BASE_URL = `http://127.0.0.1:${stfMock.port}/api/search/search`;
    const caseDir = join(makeTempDir("docgov_e1_stf_case_"), "cases", "reg02");

    const sv10 = await fetchJuris({ acordaoIdOrUrl: "SV 10", caseDir, force_live: true });
    expect(sv10.slicedResult.dossieMarkdown).toContain("reserva de plenário");

    const s10 = await fetchJuris({ acordaoIdOrUrl: "Súmula 10 STF", caseDir, force_live: true });
    expect(s10.slicedResult.dossieMarkdown).toContain("Súmula COMUM 10");

    // Súmula comum 599 sem campo is_vinculante deve continuar funcionando
    const s599 = await fetchJuris({ acordaoIdOrUrl: "Súmula 599 STF", caseDir, force_live: true });
    expect(s599.slicedResult.dossieMarkdown).toContain("Súmula comum 599");

    // Súmula Vinculante 599 inexistente DEVE disparar [ANTI_HALLUCINATION_BLOCK]
    await expect(
      fetchJuris({ acordaoIdOrUrl: "Súmula Vinculante 599 STF", caseDir, force_live: true })
    ).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);

    // Blindagem 1: size >= 5 (10) e nenhum term is_vinculante direto no filter ES
    const sumulaQueries = observedBodies.filter((b) => b?.query?.bool?.filter?.[0]?.term?.base === "sumulas");
    expect(sumulaQueries.length).toBeGreaterThanOrEqual(4);
    expect(sumulaQueries.every((b) => b.size >= 5)).toBe(true);
    expect(sumulaQueries.every((b) => !JSON.stringify(b.query.bool.filter).includes("is_vinculante"))).toBe(true);

    // IDs com sufixo STF / repercussao-geral / colac
    const seq746 = await fetchJuris({ acordaoIdOrUrl: "seq-sumula746 STF", caseDir, force_live: true });
    expect(seq746.slicedResult.dossieMarkdown).toContain("Súmula 746");
    const rg = await fetchJuris({ acordaoIdOrUrl: "repercussao-geral123", caseDir, force_live: true });
    expect(rg.slicedResult.dossieMarkdown).toContain("repercussao-geral123");
    const colac = await fetchJuris({ acordaoIdOrUrl: "colac456", caseDir, force_live: true });
    expect(colac.slicedResult.dossieMarkdown).toContain("colac456");
  });
});

describe("Spoke E1 — FIX-03: SUMULA-TCU-<N> + sanitização HTML antes da deduplicação", () => {
  it("REG-03: stripHtmlTags elimina <em> de ID/indexacao/tese no search_juris e fetch_juris resolve SUMULA-TCU-247 e zeros à esquerda", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov_e1_tcu_cache_");
    const sumulaDocs = [
      {
        KEY: "SUMULA-EJURIS-247",
        NUMERO: "<em>247</em>",
        TITULO: "Súmula <em>247</em>",
        CABECALHO: "É obrigatória a admissão da <em>adjudicação</em> por item e não por preço global.",
        EXCERTO: "Precedente: Acórdão 123/2004-TCU-Plenário.",
        INDEXACAO: "<em>Licitação</em> / Parcelamento",
        COLEGIADO: "<em>Plenário</em>",
        VIGENTE: "true",
        DATASESSAO: "10/11/2004",
      },
      {
        KEY: "SUMULA-EJURIS-099",
        NUMERO: "<em>0099</em>",
        TITULO: "Súmula <em>99</em>",
        CABECALHO: "Enunciado histórico revogado da Súmula 99.",
        VIGENTE: "false",
        DATASESSAO: "05/05/1976",
      },
    ];

    const tcuMock = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname.endsWith("/sumula/documento")) {
          return Response.json({ documentos: sumulaDocs });
        }
        return Response.json({ documentos: [] });
      },
    });
    servers.push(tcuMock);
    process.env.DOCGOV_TCU_BASE_URL = `http://127.0.0.1:${tcuMock.port}`;

    expect(stripHtmlTags("<em>247</em> &amp; <b>TCU</b>")).toBe("247 & TCU");

    const caseDir = join(makeTempDir("docgov_e1_tcu_case_"), "cases", "reg03");
    const searchRes = await searchJuris({
      query: "adjudicação por item 247",
      courts: ["TCU"],
      caseDir,
      force_live: true,
    });
    const s247Hit = searchRes.currentHits.find((h) => h.id === "SUMULA-TCU-247");
    expect(s247Hit).toBeDefined();
    expect(JSON.stringify(s247Hit)).not.toContain("<em>");
    expect(s247Hit!.numero).toBe("247");
    expect(s247Hit!.indexacao).toContain("Licitação");

    const fetched247 = await fetchJuris({
      acordaoIdOrUrl: "SUMULA-TCU-247",
      caseDir,
      force_live: true,
    });
    expect(fetched247.court).toBe("TCU");
    expect(fetched247.slicedResult.dossieMarkdown).toContain("adjudicação por item");
    expect(fetched247.slicedResult.dossieMarkdown).toContain("Acórdão 123/2004-TCU-Plenário");
    expect(fetched247.slicedResult.dossieMarkdown).not.toContain("<em>");

    const fetched099 = await fetchJuris({
      acordaoIdOrUrl: "SUMULA-TCU-099",
      caseDir,
      force_live: true,
    });
    expect(fetched099.slicedResult.dossieMarkdown).toContain("REVOGADA");
  });
});
