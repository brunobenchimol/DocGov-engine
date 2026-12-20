// ============================================================================
// Testes Determinísticos Spoke E2 (v1.7.15 P1/P2)
// Cobertura: FIX-07, P1.7/REG-08, FIX-09, FIX-10 e FIX-11
// ============================================================================

import { afterAll, afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DEFAULT_MCP_POINTER_MAX_BYTES } from "../../src/config/mcp_limits.ts";
import { getEphemeralRootDir, resolveDeterministicEphemeralSlug, resolveEphemeralTargetDir } from "../../src/utils/ephemeral_scope.ts";
import { buildFetchJurisHybridEnvelope, buildSearchJurisHybridEnvelope } from "../../src/tools/juris/juris_hybrid_envelopes.ts";
import { buildLiveDegradedNotices } from "../../src/tools/juris/juris_search_store.ts";
import { SEARCH_JURIS_POINTER_HINT, compactLiveDegradedEntries } from "../../src/tools/juris/precedent_triage_core.ts";
import { compactSearchJurisSyntheticPayload } from "../../src/tools/juris/juris_triage_dispatcher.ts";
import { JurisdictionProviderRegistry, defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";
import { BaseJurisdictionProvider } from "../../src/tools/juris/providers/base_provider.ts";
import { filterStfSumulasByLexicalFloor } from "../../src/tools/juris/providers/stf_provider.ts";
import { DEFAULT_STJ_PUBLIC_ORGANS, closeAllStjStores, openStjStore } from "../../src/tools/juris/providers/stj_sqlite_store.ts";
import { searchJuris } from "../../src/tools/juris/search_juris.ts";
import { triageStjPrecedents } from "../../src/tools/juris/stj_precedent_triage.ts";
import type { JurisdictionProvider, RawJurisFetchResult, RawJurisSearchResult, SearchJurisSyntheticResult } from "../../src/tools/juris/types.ts";

const tempDirs: string[] = [];
const ephemeralCleanupDirs: string[] = [];
const savedEnv = {
  CACHE: process.env.DOCGOV_JURIS_CACHE_DIR,
  STJ: process.env.DOCGOV_STJ_BASE_URL,
  STF: process.env.DOCGOV_STF_BASE_URL,
  DISABLE_BG: process.env.DOCGOV_DISABLE_BG_SYNC,
  INLINE_MAX: process.env.MCP_INLINE_MAX_BYTES,
};

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function seedStjAcordaos(items: Array<{ id: string; dataset: string; orgao: string; proc: string; relator: string; ementa: string; refs?: string }>) {
  const store = openStjStore();
  store.upsertAcordaosBatch(
    items.map((it) => ({
      id: it.id, dataset: it.dataset, numero_registro: `2025/${it.id}`, numero_processo: it.proc,
      sigla_classe: "REsp", orgao_julgador: it.orgao, relator: it.relator,
      data_publicacao_iso: "2025-06-15", data_publicacao_raw: "15/06/2025", tipo_decisao: "ACÓRDÃO",
      ementa: it.ementa, decisao: "Provido.", tese_juridica: "", tema: "",
      referencias_legislativas: it.refs || "", notas: "", informacoes_complementares: "",
    }))
  );
  store.upsertCheckpoint({ resource_key: "phase:p1:precedentes-qualificados", dataset: "precedentes-qualificados", resource_id: "p1", status: "DONE", row_count: 1 });
  for (const slug of DEFAULT_STJ_PUBLIC_ORGANS) {
    store.upsertCheckpoint({ resource_key: `phase:p2:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
    store.upsertCheckpoint({ resource_key: `phase:p3:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
  }
}

class StubMultiQueryProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TCU";
  public readonly tier = "FEDERAL" as const;
  public calls: string[] = [];
  public failFor: (q: string) => boolean = () => false;
  protected getDefaultBaseUrl(): string { return "http://127.0.0.1:9"; }
  protected async executeLiveSearch(query: string): Promise<RawJurisSearchResult[]> {
    this.calls.push(query);
    if (this.failFor(query)) throw new Error(`HTTP 503 for ${query}`);
    return [{
      id: `ACORDAO-TCU-${this.calls.length}-2026-PLENARIO`, court: "TCU", colegiado: "Plenário",
      processo: "TC 001.234/2026-0", relator: "Ministro Relator Alfa", dataSessao: "2026-05-12",
      tese: `Tese verificada para ${query} em licitação pública.`, dispositivo: "ACORDAM julgar procedente com determinação.",
    }];
  }
  protected async executeLiveFetch(): Promise<RawJurisFetchResult | null> { return null; }
  protected mapMockHitToResult(raw: any): RawJurisSearchResult { return raw; }
}

beforeEach(() => {
  closeAllStjStores();
  defaultJurisdictionRegistry.resetAllCircuits();
  process.env.DOCGOV_DISABLE_BG_SYNC = "1";
});

afterEach(() => {
  closeAllStjStores();
  defaultJurisdictionRegistry.resetAllCircuits();
  for (const [k, v] of [
    ["DOCGOV_JURIS_CACHE_DIR", savedEnv.CACHE], ["DOCGOV_STJ_BASE_URL", savedEnv.STJ],
    ["DOCGOV_STF_BASE_URL", savedEnv.STF], ["DOCGOV_DISABLE_BG_SYNC", savedEnv.DISABLE_BG],
    ["MCP_INLINE_MAX_BYTES", savedEnv.INLINE_MAX],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

afterAll(() => {
  closeAllStjStores();
  for (const dir of [...tempDirs, ...ephemeralCleanupDirs]) {
    try { if (existsSync(dir)) rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

describe("Spoke E2 — FIX-07: Paridade live_degraded & Circuit Breaker Granular", () => {
  it("prioriza falhas reais e STJ(backfilling) sobre ttl_cache na geração e compactação", () => {
    const notices = buildLiveDegradedNotices(
      [
        { court: "AGU", status: "ok", hits: 2, latency_ms: 10, error: null, source_mode: "CACHE_TTL_FALLBACK", live_error: "timeout", cache_hit: true },
        { court: "TCU", status: "error", hits: 0, latency_ms: 12, error: "HTTP 503", source_mode: "LIVE_FAILED", live_error: "HTTP 503" },
      ],
      "BACKFILLING",
      "P1+1ªT"
    );
    expect(notices[0]).toBe("TCU(live_failed:HTTP 503)");
    expect(notices[1]).toBe("STJ(backfilling:P1+1ªT)");
    expect(notices[2]).toContain("AGU(timeout->ttl_cache");
    expect(compactLiveDegradedEntries(notices)).toEqual(["TCU(live_failed)", "STJ(backfilling:P1+1ªT)", "AGU(ttl_cache)"]);
  });

  it("em multi-query '|', falha parcial não abre circuito; falha total abre e tenta TTL cache antes de 0 hits", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov_e2_cb_cache_");
    const caseDir = join(makeTempDir("docgov_e2_cb_case_"), "cases", "cb_test");
    const prov = new StubMultiQueryProvider();
    const reg = new JurisdictionProviderRegistry();
    reg.register(prov);

    const warm = await searchJuris({ query: "pregao eletronico", courts: ["TCU"], caseDir }, reg);
    expect(warm.currentHits.length).toBe(1);

    // Falha parcial: q2 executa LIVE e circuito segue fechado
    prov.calls = [];
    prov.failFor = (q) => q.includes("inexigibilidade");
    const partial = await searchJuris({ query: "inexigibilidade | pregao eletronico", courts: ["TCU"], caseDir }, reg);
    expect(prov.calls).toEqual(["inexigibilidade", "pregao eletronico"]);
    expect(partial.fileResult.court_diagnostics?.[0]?.status).toBe("ok");
    expect(partial.fileResult.court_diagnostics?.[0]?.source_mode).toBe("LIVE");
    expect(buildLiveDegradedNotices(partial.fileResult.court_diagnostics)).toEqual([]);

    // Falha total: abre circuito; próxima rodada recupera via TTL cache antes de 0 hits
    prov.calls = [];
    prov.failFor = () => true;
    const allFail = await searchJuris({ query: "termo_sem_cache_1 | termo_sem_cache_2", courts: ["TCU"], caseDir }, reg);
    expect(allFail.fileResult.court_diagnostics?.[0]?.status).toBe("error");
    expect(allFail.fileResult.court_diagnostics?.[0]?.source_mode).toBe("LIVE_FAILED");

    prov.calls = [];
    const fromCache = await searchJuris({ query: "pregao eletronico", courts: ["TCU"], caseDir }, reg);
    expect(prov.calls).toEqual([]);
    expect(fromCache.currentHits.length).toBe(1);
    expect(fromCache.fileResult.court_diagnostics?.[0]?.source_mode).toBe("CIRCUIT_OPEN_FALLBACK");
  });
});

describe("Spoke E2 — P1.7 / REG-08: Gate INLINE <= 8192 B & Integridade de outcome em POINTER", () => {
  it("promove search_juris e fetch_juris para POINTER quando JSON final ultrapassa 8192 B e nunca trunca outcome", async () => {
    const dir = makeTempDir("docgov_e2_p17_");
    const mdPath = join(dir, "juris_search_results.md");
    const hugeMd = "# Resultado\n" + "Linha longa de jurisprudência sobre licitação.\n".repeat(250);

    const searchEnv = await buildSearchJurisHybridEnvelope({
      fileResult: {
        engine_version: "1.7.15", timestamp: new Date().toISOString(), query: "parcelamento lote unico",
        queries_executed: ["parcelamento lote unico"], stance: "NEUTRAL", regime: "AUTO",
        total_hits: 1, total_accumulated: 1,
        statutory_bridge_applied: ["SB-01: Lei 14.133/2021 Art. 40 vs Lei 13.303/2016 Art. 32 (Parcelamento)"],
        normative_bridge: [],
        jurisdiction_routing: { executed_courts: ["STJ", "TCU"], unimplemented_uf_requested: null, supported_ufs: ["DF"], fallback_notice: null },
        stj_corpus_status: "BACKFILLING",
        stj_triage: {
          mode: "triaged", corpus_status: "BACKFILLING", coverage_summary: "P1+1ªT",
          counts: { precedentes_qualificados: 1, corte_especial_secoes: 0, turmas: 0, decisoes_monocraticas: 0, nao_classificado: 0, filtered_out: 0 },
          buckets: { precedentes_qualificados: [{ id: "STJ-1", kind: "TEMA", title: "Tema 1000" }], corte_especial_secoes: [], turmas: [], decisoes_monocraticas: [], nao_classificado: [] },
        },
        results: [],
      },
      mdPath, mdContent: hugeMd,
      currentHits: [{
        id: "ACORDAO-TCU-2000-2025-PLENARIO", court: "TCU", relevance_score: 92, score: 92,
        outcome: "PROCEDENTE / DETERMINACAO", tese_short: "Texto muito longo de tese que deve ser omitido antes de outcome.",
      }],
    });

    expect(searchEnv.delivery_mode).toBe("POINTER");
    expect(Buffer.byteLength(searchEnv.json, "utf8")).toBeLessThanOrEqual(1800);
    expect(searchEnv.payload.next_step_hint).toBe(SEARCH_JURIS_POINTER_HINT);
    expect(searchEnv.payload.live_degraded?.some((n) => n.startsWith("STJ(backfilling:"))).toBe(true);
    for (const h of searchEnv.payload.top_hits) {
      expect(h.outcome).not.toBe("PROCEDE");
      expect(h.outcome).not.toBe("PROCEDENTE / DETERMINACA");
    }

    const stressed = {
      status: "success", engine_version: "1.7.15", delivery_mode: "POINTER", read_file_required: true,
      artifact_path: "cases/caso_longo_estresse/state/juris_search_results.md", artifact_size_kb: 12.5, artifact_lines: 200,
      queries_executed: 1, stance: "NEUTRAL", regime: "AUTO", total_hits: 1, total_accumulated: 1,
      statutory_bridge_applied: ["SB-01: Muito longo para forçar compactação agressiva de ponte normativa"],
      jurisdiction_routing: { executed_courts: ["STJ"], unimplemented_uf_requested: null, supported_ufs: ["CE", "DF", "PA", "SP", "MG", "PR"], fallback_notice: null },
      live_degraded: ["STJ(backfilling:P1+1ªT)"],
      top_hits: [{ id: "ACORDAO-TCU-999-2025", court: "TCU", score: 90, relevance_score: 90, outcome: "PROCEDENTE / DETERMINACAO", tese_short: "Tese extensa que cai antes de outcome." }],
      results_md: "cases/caso_longo_estresse/state/juris_search_results.md", next_step_hint: "LER_DISCO",
    } as unknown as SearchJurisSyntheticResult;
    compactSearchJurisSyntheticPayload(stressed, "state/juris_search_results.md", 880);
    expect(Buffer.byteLength(JSON.stringify(stressed), "utf8")).toBeLessThanOrEqual(880);
    expect(stressed.next_step_hint).toBe(SEARCH_JURIS_POINTER_HINT);
    if (stressed.top_hits[0]) expect(stressed.top_hits[0].outcome).toBe("PROCEDENTE / DETERMINACAO");

    // Regressão Windows %TEMP% longo: preserva agu_triage + outcome íntegro em <= 880 B
    const winAguStressed = {
      status: "success", engine_version: "1.7.15", delivery_mode: "POINTER", read_file_required: true,
      artifact_path: "C:/Users/runneradmin/AppData/Local/Temp/docgov_ephemeral_inspect/juris_search_1797271890000_abcd/juris_search_results.md",
      artifact_size_kb: 2.1, artifact_lines: 42, queries_executed: 1, stance: "NEUTRAL", regime: "AUTO",
      client_sphere: "FEDERAL", client_regime: "DIREITO_PUBLICO", total_hits: 2, total_accumulated: 2,
      statutory_bridge_applied: ["SB-04: Lei 14.133 Art. 41 vs Lei 13.303 Art. 47 (Padronizacao e Marca)"],
      jurisdiction_routing: { executed_courts: ["AGU"], unimplemented_uf_requested: null, supported_ufs: ["CE", "DF", "PA"], fallback_notice: null },
      top_hits: [{ id: "PARECER-AGU-JM-75-2026", court: "AGU", score: 88, relevance_score: 88, stance_alignment: "NEUTRAL", outcome: "PROCEDENTE / DETERMINACAO", tese_short: "Padronizacao tecnica." }],
      agu_triage: { mode: "triaged", client_sphere: "FEDERAL", client_regime: "DIREITO_PUBLICO", relational_summary: "Eficacia vinculante federal.", counts: { vinculante_adm_federal: 1, vinculante_juridico_agu: 0, orientacao_consultiva: 1, referencial_doutrinario: 0, nao_classificado: 0, filtered_out: 0 }, buckets: { vinculante_adm_federal: [{ id: "PARECER-AGU-JM-75-2026", kind: "PARECER_ART40", title: "Parecer 75/2026" }], vinculante_juridico_agu: [], orientacao_consultiva: [], referencial_doutrinario: [], nao_classificado: [] } },
      results_md: "C:/Users/runneradmin/AppData/Local/Temp/docgov_ephemeral_inspect/juris_search_1797271890000_abcd/juris_search_results.md",
      next_step_hint: "LER_DISCO",
    } as unknown as SearchJurisSyntheticResult;
    compactSearchJurisSyntheticPayload(winAguStressed, winAguStressed.results_md, 880);
    expect(Buffer.byteLength(JSON.stringify(winAguStressed), "utf8")).toBeLessThanOrEqual(880);
    expect(winAguStressed.agu_triage).toBeDefined();
    expect(winAguStressed.agu_triage?.counts.vinculante_adm_federal).toBe(1);
    expect(winAguStressed.statutory_bridge_applied.length).toBeGreaterThanOrEqual(1);
    expect(winAguStressed.top_hits[0]?.outcome).toBe("PROCEDENTE / DETERMINACAO");

    const fetchEnv = await buildFetchJurisHybridEnvelope({
      result: {
        dossiePath: join(dir, "state", "dossie_juris_tcu_2000_2025.md"),
        fullPath: join(dir, "state", "juris_tcu_2000_2025", "inteiro_teor_anatomico.md"),
        court: "TCU", canonicalId: "ACORDAO-TCU-2000-2025-PLENARIO", dossieMarkdown: hugeMd, fullMarkdown: hugeMd,
        slicedResult: {
          dossieMarkdown: hugeMd, fullMarkdown: hugeMd, topicsMatched: 3, matchedSections: [],
          layers: {
            layer_1A_metadata: { tribunal: "TCU", colegiado: "Plenário Extraordinário do Tribunal", numero: "2000", ano: 2025, relator: "Ministro Relator Com Nome Muito Longo Para Testar Compactacao" },
            layer_1B_entity_regime: { regimeLegal: "LEI_14133_ADM_DIRETA", isStateItEntity: false },
            outcome_summary: "PROCEDENTE / DETERMINACAO",
          } as any,
        },
      },
      deferWrite: false,
    });
    expect(fetchEnv.delivery_mode).toBe("POINTER");
    expect(Buffer.byteLength(fetchEnv.json, "utf8")).toBeLessThanOrEqual(
      DEFAULT_MCP_POINTER_MAX_BYTES
    );
    expect(fetchEnv.payload.outcome).not.toBe("PROCEDENTE / DETERMINACA");
    expect(["PROCEDENTE / DETERMINACAO", "PROCEDENTE"]).toContain(fetchEnv.payload.outcome);
  });
});

describe("Spoke E2 — FIX-09: Densidade Markdown, Títulos STJ sem LEG:FED e scope_note", () => {
  it("renderiza coluna Processo / Relator / Data, > **Escopo:** no STJ e evita LEG:FED no title", async () => {
    const { triage } = triageStjPrecedents(
      [{
        id: "STJ-000999001", court: "STJ", colegiado: "Primeira Turma", ano: 2025, processo: "REsp 1987654",
        indexacao: "LEG:FED LEI:014133 ANO:2021 ART:00075",
        tese: "ADMINISTRATIVO. LICITAÇÃO. CONTRATAÇÃO DIRETA REGULAR.",
        rawPayload: { kind: "ACORDAO", orgao_julgador: "Primeira Turma" },
      }],
      "licitação contratação direta", "triaged",
      { corpusStatus: "COMPLETE", coverageSummary: "P1+1ªT(2025-01..2025-12)" }
    );
    const title = triage.buckets.turmas[0]?.title || "";
    expect(title).toStartWith("REsp 1987654:");
    expect(title).not.toContain("LEG:FED");

    const caseDir = join(makeTempDir("docgov_e2_md_"), "cases", "fix09");
    const prov = new StubMultiQueryProvider();
    const reg = new JurisdictionProviderRegistry();
    reg.register(prov);
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov_e2_md_cache_");
    const res = await searchJuris({ query: "licitacao", courts: ["TCU"], caseDir }, reg);
    expect(res.mdContent).toContain("| Processo / Relator / Data |");
    expect(res.mdContent).toContain("TC 001.234/2026-0 · Ministro Relator Alfa · 2026-05-12");

    const stjMock = Bun.serve({ port: 0, fetch: () => Response.json({ success: false }, { status: 404 }) });
    process.env.DOCGOV_STJ_BASE_URL = `http://127.0.0.1:${stjMock.port}`;
    try {
      seedStjAcordaos([{
        id: "000999001", dataset: "espelhos-de-acordaos-primeira-turma", orgao: "Primeira Turma",
        proc: "1987654", relator: "Ministro Relator Beta",
        ementa: "ADMINISTRATIVO. LICITAÇÃO. PARCELAMENTO TÉCNICO REGULAR.",
        refs: "LEG:FED LEI:014133 ANO:2021 ART:00040",
      }]);
      const stjRes = await searchJuris({ query: "parcelamento tecnico", courts: ["STJ"], caseDir });
      expect(stjRes.mdContent).toContain("> **Escopo:** Hierarquia STJ:");
      expect(stjRes.mdContent).not.toContain("LEG:FED");
    } finally {
      stjMock.stop(true);
    }
  });
});

describe("Spoke E2 — FIX-10: caseDir Efêmero Determinístico em Modo 0 Paralelo", () => {
  it("acumula 2 chamadas paralelas com mesmo slug em %TEMP%/docgov_ephemeral_inspect/<slug>/ e bloqueia traversal", async () => {
    expect(resolveDeterministicEphemeralSlug("../evil")).toBeNull();
    expect(resolveDeterministicEphemeralSlug("a/b")).toBeNull();
    expect(resolveDeterministicEphemeralSlug("---")).toBeNull();
    expect(resolveDeterministicEphemeralSlug(".")).toBeNull();

    const slug = `e2_parallel_slug_${Date.now()}`;
    const expectedDir = resolve(join(getEphemeralRootDir(), slug));
    ephemeralCleanupDirs.push(expectedDir);

    const makeReg = (id: string) => {
      const reg = new JurisdictionProviderRegistry();
      const prov: JurisdictionProvider = {
        courtId: "TCU",
        async search() { return [{ id, court: "TCU", colegiado: "Plenário", ano: 2026, tese: `Licitação ${id}` }]; },
        async fetch() { return null; },
      };
      reg.register(prov);
      return reg;
    };

    const [resA, resB] = await Promise.all([
      searchJuris({ query: "licitacao alpha", courts: ["TCU"], caseDir: slug }, makeReg("ACORDAO-TCU-10-2026")),
      searchJuris({ query: "licitacao beta", courts: ["TCU"], caseDir: slug }, makeReg("ACORDAO-TCU-20-2026")),
    ]);

    expect(resolve(dirname(resA.jsonPath))).toBe(expectedDir);
    expect(resolve(dirname(resB.jsonPath))).toBe(expectedDir);
    const persisted = JSON.parse(readFileSync(resA.jsonPath, "utf8"));
    expect(persisted.results.map((r: any) => r.id).sort()).toEqual(["ACORDAO-TCU-10-2026", "ACORDAO-TCU-20-2026"]);
    expect(persisted.queries_history.length).toBe(2);

    const anon = await searchJuris({ query: "licitacao anon", courts: ["TCU"] }, makeReg("ACORDAO-TCU-30-2026"));
    ephemeralCleanupDirs.push(dirname(anon.jsonPath));
    expect(dirname(anon.jsonPath)).not.toBe(expectedDir);
    expect(dirname(anon.jsonPath)).toMatch(/juris_search_\d+_[0-9a-f]{4}$/);

    // Regressão CI (/work/): slug simples com cwd contendo /work/ deve ir para %TEMP%/docgov_ephemeral_inspect/<slug>
    const workCwd = join(makeTempDir("docgov_e2_work_"), "work", "DocGov-engine");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(workCwd, { recursive: true });
    const prevCwd = process.cwd();
    try {
      process.chdir(workCwd);
      const fromWork = resolveEphemeralTargetDir({ caseDir: slug, prefix: "juris_search" });
      expect(fromWork.isEphemeral).toBe(true);
      expect(resolve(fromWork.targetDir)).toBe(expectedDir);
    } finally {
      process.chdir(prevCwd);
    }
  });
});

describe("Spoke E2 — FIX-11: Precedência courts vs uf, Filtro colegiado STJ & Calibragem", () => {
  it("aplica precedência estrita de courts sobre uf preservando auto-roteamento DF/MUNICIPAL sem courts", () => {
    const explicit = defaultJurisdictionRegistry.resolveRouting(["STF", "STJ"], "DF");
    expect(explicit.routingInfo.executed_courts).toEqual(["STF", "STJ"]);
    expect(explicit.routingInfo.fallback_notice).toBeNull();

    const autoDfMun = defaultJurisdictionRegistry.resolveRouting(undefined, "DF", "licitação", "MUNICIPAL");
    expect(autoDfMun.routingInfo.executed_courts).toContain("TCDF");
  });

  it("filtra colegiado real no STJ, avisa Sniper para Terceira Turma ausente e aplica fallback FTS5 >= 4 termos", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov_e2_stj_col_");
    const caseDir = join(makeTempDir("docgov_e2_stj_case_"), "cases", "fix11");
    const stjMock = Bun.serve({ port: 0, fetch: () => Response.json({ success: false }, { status: 404 }) });
    process.env.DOCGOV_STJ_BASE_URL = `http://127.0.0.1:${stjMock.port}`;

    try {
      seedStjAcordaos([
        { id: "000101001", dataset: "espelhos-de-acordaos-primeira-turma", orgao: "Primeira Turma", proc: "1100101", relator: "Ministro Um", ementa: "SISTEMA REGISTRO PRECOS ADESAO CARONA COMPROVACAO VANTAJOSIDADE." },
        { id: "000202002", dataset: "espelhos-de-acordaos-segunda-turma", orgao: "Segunda Turma", proc: "2200202", relator: "Ministro Dois", ementa: "SISTEMA REGISTRO PRECOS ADESAO CARONA SEGUNDA TURMA." },
      ]);

      const r1 = await searchJuris({ query: "registro precos adesao", courts: ["STJ"], colegiado: "Primeira Turma", caseDir });
      expect(r1.currentHits.map((h) => h.id)).toEqual(["STJ-000101001"]);

      const r3 = await searchJuris({ query: "registro precos adesao", courts: ["STJ"], colegiado: "Terceira Turma", caseDir });
      expect(r3.currentHits.length).toBe(0);
      expect(r3.fileResult.court_diagnostics?.[0]?.status).toBe("ok");
      const notices = buildLiveDegradedNotices(r3.fileResult.court_diagnostics);
      expect(notices.some((n) => n.includes("colegiado_nao_sincronizado:Terceira Turma"))).toBe(true);
      expect(r3.fileResult.stj_triage?.scope_note).toContain("Modo Sniper");

      const rFallback = await searchJuris({ query: "recurso especial sobre adesao carona vantajosidade no stj", courts: ["STJ"], caseDir });
      expect(rFallback.currentHits.some((h) => h.id === "STJ-000101001")).toBe(true);
    } finally {
      stjMock.stop(true);
    }
  });

  it("aplica piso mínimo de aderência lexical em sumulas do STF preservando siglas 3+ chars", () => {
    const sumulas: RawJurisSearchResult[] = [
      { id: "STF-SUM-1", court: "STF", tese: "Incidência de ISS sobre serviços bancários e licenciamento." },
      { id: "STF-SUM-2", court: "STF", tese: "Contratação direta por inexigibilidade exige comprovação de notória especialização." },
      { id: "STF-SUM-3", court: "STF", tese: "Direta aplicação de penalidade tributária em mercadoria apreendida." },
    ];
    expect(filterStfSumulasByLexicalFloor(sumulas, "contratação direta inexigibilidade notória especialização").map((h) => h.id)).toEqual(["STF-SUM-2"]);
    expect(filterStfSumulasByLexicalFloor(sumulas, "ISS bancários").map((h) => h.id)).toEqual(["STF-SUM-1"]);
  });
});
