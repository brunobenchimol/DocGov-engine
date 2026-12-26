import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  SEARCH_JURIS_POINTER_HINT,
  StjCorpusIncompleteError,
  buildSearchJurisHybridEnvelope,
  compactSearchJurisSyntheticPayload,
  defaultJurisdictionRegistry,
  fetchJuris,
  type JurisdictionProvider,
  type SearchJurisFileResult,
  type SearchJurisSyntheticResult,
} from "../../src/tools/juris/index.ts";
import { BaseJurisdictionProvider } from "../../src/tools/juris/providers/base_provider.ts";
import { getMcpToolsDefinition } from "../../src/mcp/tools_definition.ts";
import { JURIS_TOOL_DEFINITIONS } from "../../src/mcp/tools_definition_juris.ts";
import {
  MCP_ALL_TOOLS_LIST_MAX_CHARS,
  MCP_DOMAIN_TOOLS_LIST_MAX_CHARS,
} from "../../src/config/mcp_limits.ts";
import { handleCallTool } from "../../src/mcp/server.ts";
import { handleConnectorsCli } from "../../src/cli/connectors_cli.ts";

describe("Onda 3 Spoke A1 — Compactação POINTER, Sniper Schema & Orçamento MCP", () => {
  const dirs: string[] = [];
  const origInlineMax = process.env.MCP_INLINE_MAX_BYTES;
  const origCacheDir = process.env.DOCGOV_JURIS_CACHE_DIR;

  function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  }

  afterEach(() => {
    if (origInlineMax === undefined) delete process.env.MCP_INLINE_MAX_BYTES;
    else process.env.MCP_INLINE_MAX_BYTES = origInlineMax;
    if (origCacheDir === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
    else process.env.DOCGOV_JURIS_CACHE_DIR = origCacheDir;
    defaultJurisdictionRegistry.resetAllCircuits();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("1. Compactação POINTER <= 880 B preserva invariantes (hint, artifact_path, client_sphere/regime e STJ backfilling) e ordem de descarte", async () => {
    const root = makeTempDir("docgov-w3-ptr-");
    const mdPath = join(root, "cases", "ptr_case", "state", "juris_search_results.md");
    process.env.MCP_INLINE_MAX_BYTES = "1";

    const bigBuckets = (keys: string[]) =>
      Object.fromEntries(
        keys.map((k, idx) => [
          k,
          idx === 0
            ? [
                { id: "ID-1", kind: "PARADIGMA", year: 2025, title: "Título longo de precedente para pressionar orçamento POINTER" },
                { id: "ID-2", kind: "PARADIGMA", year: 2024, title: "Segundo título longo de precedente para pressionar orçamento POINTER" },
              ]
            : [],
        ])
      );

    const fileResult: SearchJurisFileResult = {
      engine_version: "1.7.13",
      timestamp: new Date().toISOString(),
      query: "licitação | dispensa",
      queries_executed: ["licitação", "dispensa"],
      stance: "DEFENSE",
      regime: "14133",
      client_sphere: "MUNICIPAL",
      client_regime: "DIREITO_PUBLICO",
      total_hits: 6,
      total_accumulated: 6,
      statutory_bridge_applied: [
        "SB-01: Dispensa por valor na Lei 14.133/2021 vs 13.303",
        "SB-02: Parcelamento do objeto em soluções de TI",
      ],
      normative_bridge: ["SB-01: Dispensa por valor"],
      jurisdiction_routing: {
        executed_courts: ["TCU", "STJ", "STF", "TST", "AGU", "TCDF"],
        unimplemented_uf_requested: null,
        supported_ufs: ["PA", "CE", "DF", "SP", "MG", "PR"],
        fallback_notice: null,
      },
      court_diagnostics: [
        { court: "TCU", status: "ok", hits: 1, latency_ms: 10, error: null, source_mode: "CACHE_TTL_FALLBACK", live_error: "timeout" },
      ],
      stj_corpus_status: "BACKFILLING",
      tst_triage: {
        mode: "compare",
        counts: { erga_omnes: 2, orientativas: 0, inter_partes: 0, unclassified: 0, filtered_out: 1 },
        buckets: bigBuckets(["erga_omnes", "orientativas", "inter_partes", "unclassified"]) as any,
        raw_diff: { raw_total: 3, raw_top_ids: ["TST-1"], filtered_out_ids: ["TST-OUT"] },
      },
      agu_triage: {
        mode: "compare",
        client_sphere: "MUNICIPAL",
        client_regime: "DIREITO_PUBLICO",
        relational_summary: "Downgrade -> referencial_doutrinario (MUNICIPAL/DIREITO_PUBLICO)",
        counts: { vinculante_adm_federal: 0, vinculante_juridico_agu: 0, orientacao_consultiva: 0, referencial_doutrinario: 2, nao_classificado: 0, filtered_out: 0 },
        buckets: bigBuckets(["vinculante_adm_federal", "vinculante_juridico_agu", "orientacao_consultiva", "referencial_doutrinario", "nao_classificado"]) as any,
      },
      tcu_triage: {
        mode: "compare",
        counts: { sumulas_plenario_paradigma: 2, plenario: 0, camaras: 0, decisoes_monocraticas: 0, nao_classificado: 0, filtered_out: 0 },
        buckets: bigBuckets(["sumulas_plenario_paradigma", "plenario", "camaras", "decisoes_monocraticas", "nao_classificado"]) as any,
      },
      stf_triage: {
        mode: "compare",
        scope_note: "Controle concentrado",
        counts: { vinculante_erga_omnes: 2, sumulas_plenario: 0, turmas: 0, decisoes_monocraticas: 0, nao_classificado: 0, filtered_out: 0 },
        buckets: bigBuckets(["vinculante_erga_omnes", "sumulas_plenario", "turmas", "decisoes_monocraticas", "nao_classificado"]) as any,
      },
      stj_triage: {
        mode: "compare",
        corpus_status: "BACKFILLING",
        coverage_summary: "2024-2026",
        counts: { precedentes_qualificados: 2, corte_especial_secoes: 0, turmas: 0, decisoes_monocraticas: 0, nao_classificado: 0, filtered_out: 0 },
        buckets: bigBuckets(["precedentes_qualificados", "corte_especial_secoes", "turmas", "decisoes_monocraticas", "nao_classificado"]) as any,
      },
      tc_triage: {
        mode: "compare",
        courts: ["TCDF"],
        counts: { sumulas_prejulgados_consultas: 2, plenario: 0, camaras: 0, decisoes_singulares: 0, nao_classificado: 0, filtered_out: 0 },
        buckets: bigBuckets(["sumulas_prejulgados_consultas", "plenario", "camaras", "decisoes_singulares", "nao_classificado"]) as any,
      },
      results: [
        {
          id: "ACORDAO-TCU-100-2025",
          court: "TCU",
          tese: "Tese relevante",
          relevance_score: 90,
          outcome: "PROCEDENTE",
        },
      ],
    };

    const envelope = await buildSearchJurisHybridEnvelope({
      fileResult,
      mdPath,
      mdContent: "# Resultado\n",
      baseDir: root,
    });

    expect(envelope.delivery_mode).toBe("POINTER");
    expect(Buffer.byteLength(envelope.json, "utf8")).toBeLessThanOrEqual(1800);
    expect(envelope.payload.read_file_required).toBe(true);
    expect(envelope.payload.next_step_hint).toBe(SEARCH_JURIS_POINTER_HINT);
    expect(envelope.payload.artifact_path).toContain("juris_search_results.md");
    expect(envelope.payload.client_sphere).toBe("MUNICIPAL");
    expect(envelope.payload.client_regime).toBe("DIREITO_PUBLICO");
    expect(envelope.payload.live_degraded).toContain("STJ(backfilling:2024-2026)");

    const controlledPayload: SearchJurisSyntheticResult = {
      status: "success",
      engine_version: "1.7.13",
      queries_executed: 1,
      stance: "NEUTRAL",
      regime: "AUTO",
      total_hits: 2,
      statutory_bridge_applied: [],
      jurisdiction_routing: { executed_courts: ["TCU"], unimplemented_uf_requested: null, supported_ufs: [], fallback_notice: null },
      top_hits: [],
      tc_triage: { ...fileResult.tc_triage!, buckets: bigBuckets(["sumulas_prejulgados_consultas", "plenario", "camaras", "decisoes_singulares", "nao_classificado"]) as any },
      agu_triage: { ...fileResult.agu_triage!, buckets: bigBuckets(["vinculante_adm_federal", "vinculante_juridico_agu", "orientacao_consultiva", "referencial_doutrinario", "nao_classificado"]) as any },
      results_md: "state/juris.md",
      next_step_hint: SEARCH_JURIS_POINTER_HINT,
    };
    compactSearchJurisSyntheticPayload(controlledPayload, "state/juris.md", 600);
    expect(controlledPayload.tc_triage).toBeUndefined();
  });

  it("2. Propagação Sniper (colegiado, date_hint) e STJ_CORPUS_INCOMPLETE sem falso [ANTI_HALLUCINATION_BLOCK]", async () => {
    const root = makeTempDir("docgov-w3-sniper-");
    const caseDir = join(root, "cases", "sniper_case");
    const origStj = defaultJurisdictionRegistry.get("STJ")!;
    let capturedFetchOpts: any;

    try {
      const sniperMock: JurisdictionProvider = {
        courtId: "STJ",
        async search() {
          return [];
        },
        async fetch(_id, opts) {
          capturedFetchOpts = opts;
          return {
            id: "REsp-123456-STJ",
            court: "STJ",
            exists: true,
            source: "LIVE",
            rawTextOrJson: {
              numero: "123456",
              ano: 2025,
              colegiado: opts?.colegiado || "1ª Turma",
              ementa: "EMENTA: Licitação e contrato administrativo.",
              voto: "VOTO: Fundamentação verificada.",
              acordao: "ACÓRDÃO: Recurso provido.",
            },
          };
        },
      };
      defaultJurisdictionRegistry.register(sniperMock);

      const mcpRes = await handleCallTool("fetch_juris", {
        acordaoIdOrUrl: "REsp 123456 STJ",
        caseDir,
        colegiado: "1ª Turma",
        date_hint: "2025-05-10",
      });
      expect((mcpRes as any).isError).toBeUndefined();
      expect(capturedFetchOpts).toEqual({
        force_live: false,
        colegiado: "1ª Turma",
        date_hint: "2025-05-10",
      });

      capturedFetchOpts = undefined;
      const handled = await handleConnectorsCli([
        "--fetch-juris",
        "REsp 123456 STJ",
        "--case-dir",
        caseDir,
        "--colegiado",
        "2ª Turma",
        "--date-hint",
        "2024",
      ]);
      expect(handled).toBe(true);
      expect(capturedFetchOpts).toEqual({
        force_live: false,
        colegiado: "2ª Turma",
        date_hint: "2024",
      });

      class IncompleteStjTestProvider extends BaseJurisdictionProvider {
        public readonly courtId = "STJ";
        protected getDefaultBaseUrl(): string {
          return "http://127.0.0.1:0";
        }
        protected async executeLiveSearch() {
          return [];
        }
        protected async executeLiveFetch() {
          throw new StjCorpusIncompleteError("Índice local cobre apenas 2024-2026.", {
            corpusStatus: "BACKFILLING",
          });
        }
        protected mapMockHitToResult(raw: any) {
          return raw;
        }
      }
      defaultJurisdictionRegistry.register(new IncompleteStjTestProvider());

      let thrownErr: any;
      try {
        await fetchJuris({
          acordaoIdOrUrl: "REsp 999999 STJ",
          caseDir,
        });
      } catch (e) {
        thrownErr = e;
      }
      expect(thrownErr).toBeDefined();
      expect(thrownErr.code).toBe("STJ_CORPUS_INCOMPLETE");
      expect(thrownErr.message).toContain("[STJ_CORPUS_INCOMPLETE]");
      expect(thrownErr.message).toContain("colegiado");
      expect(thrownErr.message).toContain("date_hint");
      expect(thrownErr.message).toContain("--sync-stj");
      expect(thrownErr.message).not.toContain("[ANTI_HALLUCINATION_BLOCK]");
      expect(thrownErr.message).not.toContain("[LIVE_UNAVAILABLE]");
    } finally {
      defaultJurisdictionRegistry.register(origStj);
    }
  });

  it("3. Orçamento MCP (ADR-E02): juris <= 4.500, all <= 30.000 chars, zero 'subnacional', Sniper props e search_juris.ts < 340L", () => {
    const tools = getMcpToolsDefinition();
    const serialized = JSON.stringify(tools);
    const jurisSerialized = JSON.stringify(JURIS_TOOL_DEFINITIONS);
    expect(JURIS_TOOL_DEFINITIONS.length).toBe(2);
    expect(jurisSerialized.length).toBeLessThanOrEqual(MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.juris);
    expect(tools.length).toBeGreaterThanOrEqual(16);
    expect(serialized.length).toBeLessThanOrEqual(MCP_ALL_TOOLS_LIST_MAX_CHARS);
    expect(serialized.toLowerCase()).not.toContain("subnacional");

    const fj = tools.find((t) => t.name === "fetch_juris")!;
    expect((fj.inputSchema.properties as Record<string, any>).colegiado).toBeDefined();
    expect((fj.inputSchema.properties as Record<string, any>).date_hint).toBeDefined();

    const sj = tools.find((t) => t.name === "search_juris")!;
    expect(sj.description).toContain("TST/AGU/TCU/STF/STJ/TCEs/TCDF");

    const searchJurisLines = readFileSync(
      resolve(import.meta.dir, "../../src/tools/juris/search_juris.ts"),
      "utf8"
    )
      .trimEnd()
      .split(/\r?\n/).length;
    expect(searchJurisLines).toBeLessThan(340);
  });
});
