// ============================================================================
// 9ª Ferramenta MCP: search_juris (CLI --search-juris)
// Busca Multi-Query Sob Demanda em APIs Oficiais de Controle Externo
// ============================================================================

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../../constants/index.ts";
import { createJurisSearchContractError } from "../../contracts/errors.ts";
import { resolveEphemeralTargetDir } from "../../utils/ephemeral_scope.ts";
import { formatCompactMcpPath } from "../../utils/json.ts";
import {
  defaultJurisdictionRegistry,
  JurisdictionProviderRegistry,
} from "./provider_registry.ts";
import { expandQueryWithStatutoryBridge } from "./statutory_bridge.ts";
import { dedupeAndScoreJurisHits } from "./relevance_scorer.ts";
import {
  normalizeClientRegime,
  normalizeClientSphere,
} from "./agu_precedent_triage.ts";
import {
  buildProviderSearchOptions,
  cloneTriageSnapshot,
  collectProviderTriage,
  compactSearchJurisSyntheticPayload,
  createTriageCollector,
  finalizeTriageResults,
} from "./juris_triage_dispatcher.ts";
import {
  buildLiveDegradedNotices,
  persistAccumulatedJurisSearch,
} from "./juris_search_store.ts";
import type {
  SearchJurisOptions,
  SearchJurisSyntheticResult,
  SearchJurisFileResult,
  JurisSearchResultItem,
  JurisSourceMode,
} from "./types.ts";

export async function searchJuris(
  options: SearchJurisOptions,
  registry: JurisdictionProviderRegistry = defaultJurisdictionRegistry
): Promise<{
  fileResult: SearchJurisFileResult;
  currentHits: JurisSearchResultItem[];
  jsonPath: string;
  mdPath: string;
  mdContent: string;
}> {
  const qStr = options?.query || (options as any)?.queries;
  if (!options || !qStr || typeof qStr !== "string") {
    throw createJurisSearchContractError("Parâmetro 'query' ausente ou inválido.");
  }

  const rawQueries = qStr
    .split("|")
    .map((q: string) => q.trim())
    .filter((q: string) => q.length > 0);

  if (rawQueries.length === 0) {
    throw createJurisSearchContractError("Query de busca vazia.");
  }

  const stance = options.stance || "NEUTRAL";
  const regime = options.regime || "AUTO";
  const limit = options.limit || 10;
  const resolvedClientSphere = options.client_sphere
    ? normalizeClientSphere(options.client_sphere)
    : undefined;
  const resolvedClientRegime = options.client_regime
    ? normalizeClientRegime(options.client_regime)
    : undefined;

  // 1. Roteamento Jurisdicional e Graceful Fallback
  const { selectedProviders, routingInfo } = (registry || defaultJurisdictionRegistry).resolveRouting(
    options.courts,
    options.uf,
    qStr,
    options.sphere
  );

  // 2. Expansão via Statutory Bridge
  const allBridgeDescriptions = new Set<string>();
  for (const q of rawQueries) {
    const bridge = expandQueryWithStatutoryBridge(q, regime);
    for (const desc of bridge.appliedBridgeDescriptions) {
      allBridgeDescriptions.add(desc);
    }
  }
  const appliedBridges = Array.from(allBridgeDescriptions);

  // 3. Execução paralela por provedor com telemetria determinística (court_diagnostics)
  const courtDiagnostics: import("./types.ts").CourtDiagnostic[] = [];
  const rawHits: Array<{ raw: any; matchedQuery: string }> = [];
  const triageCollector = createTriageCollector();

  const providerTasks = selectedProviders.map(async (prov) => {
    const provStart = Date.now();
    let provHitsCount = 0;
    let provError: string | null = null;
    let provLiveError: string | null = null;
    let provSourceMode: JurisSourceMode | undefined;
    let provCacheHit = false;
    let provFetchedAt: string | undefined;
    let provStatus: "ok" | "error" = "ok";
    const providerSearchOpts = buildProviderSearchOptions(
      prov.courtId,
      {
        limit,
        colegiado: options.colegiado,
        force_live: options.force_live,
        triage_mode: options.triage_mode,
      },
      resolvedClientSphere,
      resolvedClientRegime
    );

    try {
      for (const q of rawQueries) {
        if (prov.searchWithDiagnostic) {
          const res = await prov.searchWithDiagnostic(q, providerSearchOpts);
          for (const h of res.hits) {
            rawHits.push({ raw: h, matchedQuery: q });
          }
          provHitsCount += res.hits.length;
          collectProviderTriage(triageCollector, res);
          if (res.diagnostic.status === "error") {
            provStatus = "error";
            if (!provError) provError = res.diagnostic.error;
          }
          if (res.diagnostic.live_error && !provLiveError) {
            provLiveError = res.diagnostic.live_error;
          }
          if (res.diagnostic.cache_hit) {
            provCacheHit = true;
            if (!provFetchedAt && res.diagnostic.fetched_at) {
              provFetchedAt = res.diagnostic.fetched_at;
            }
          }
          if (res.diagnostic.source_mode) {
            if (
              !provSourceMode ||
              res.diagnostic.source_mode === "CACHE_TTL_FALLBACK" ||
              res.diagnostic.source_mode === "CIRCUIT_OPEN_FALLBACK" ||
              res.diagnostic.source_mode === "LIVE_FAILED"
            ) {
              provSourceMode = res.diagnostic.source_mode;
            }
          }
        } else {
          const hits = await prov.search(q, {
            limit,
            colegiado: options.colegiado,
            force_live: options.force_live,
          });
          for (const h of hits) {
            rawHits.push({ raw: h, matchedQuery: q });
          }
          provHitsCount += hits.length;
          provSourceMode = provSourceMode || "LIVE";
        }
      }
    } catch (err: any) {
      provStatus = "error";
      provError = err?.message || String(err);
      provLiveError = provError;
      provSourceMode = "LIVE_FAILED";
    }

    const latency = Date.now() - provStart;
    if (provError && provHitsCount === 0) {
      provStatus = "error";
    }

    courtDiagnostics.push({
      court: prov.courtId,
      status: provStatus,
      hits: provHitsCount,
      latency_ms: latency,
      error: provError,
      source_mode: provSourceMode,
      live_error: provLiveError,
      ...(provCacheHit ? { cache_hit: true, ...(provFetchedAt ? { fetched_at: provFetchedAt } : {}) } : {}),
    });
  });

  await Promise.all(providerTasks);
  const mergedTriages = finalizeTriageResults(triageCollector);

  // 4. Desduplicação da Rodada Atual e Cálculo Determinístico do Score (0..100)
  const currentHits = dedupeAndScoreJurisHits(rawHits, rawQueries.join(" "), {
    stance,
    regime,
  });

  // 5. Determinação de Destino no Disco (com Whitelist ENG-10 e Preservação Efêmera Nomeada)
  const { targetDir, isEphemeral } = resolveEphemeralTargetDir({
    caseDir: options.caseDir,
    prefix: "juris_search",
    appendStateIfCase: true,
    appendStateIfNamedEphemeral: false,
  });

  if (!existsSync(targetDir)) {
    mkdirSync(targetDir, { recursive: true });
  }

  const persisted = await persistAccumulatedJurisSearch({
    targetDir,
    isEphemeral,
    currentHits,
    currentRound: {
      engine_version: VERSION,
      timestamp: new Date().toISOString(),
      query: qStr,
      queries_executed: rawQueries,
      stance,
      regime,
      ...(resolvedClientSphere ? { client_sphere: resolvedClientSphere } : {}),
      ...(resolvedClientRegime ? { client_regime: resolvedClientRegime } : {}),
      total_hits: currentHits.length,
      statutory_bridge_applied: appliedBridges,
      normative_bridge: appliedBridges,
      jurisdiction_routing: routingInfo,
      court_diagnostics: courtDiagnostics,
      ...mergedTriages,
      results: currentHits,
    },
  });

  return {
    fileResult: persisted.fileResult,
    currentHits,
    jsonPath: persisted.jsonPath,
    mdPath: persisted.mdPath,
    mdContent: persisted.mdContent,
  };
}

/**
 * Formata o retorno sintético MCP.
 * Quando `options.compact !== false` (chamada legada direta), aplica teto < 900 bytes (Lei 2).
 * Em chamadas bimodais (`compact: false`), devolve payload integral para decisão INLINE/POINTER.
 */
export function formatSearchJurisSyntheticResult(
  fileResult: SearchJurisFileResult,
  mdPath: string,
  baseDir: string = process.cwd(),
  currentHits?: JurisSearchResultItem[],
  options: { compact?: boolean } = {}
): SearchJurisSyntheticResult {
  const compact = options.compact !== false;
  const relMd = formatCompactMcpPath(mdPath, baseDir);
  const roundSource = currentHits ?? fileResult.results;

  const topHits = roundSource.slice(0, 3).map((h) => ({
    id: h.id,
    court: h.court,
    score: h.relevance_score,
    relevance_score: h.relevance_score,
    stance_alignment: h.stance_alignment || "NEUTRAL",
    outcome: h.outcome || "DECISAO",
    tese_short: (h.tese_short || h.tese || "").slice(0, 110),
  }));

  const liveDegraded = buildLiveDegradedNotices(
    fileResult.court_diagnostics,
    fileResult.stj_corpus_status,
    fileResult.stj_triage?.coverage_summary
  );
  const resolvedClientSphere =
    fileResult.client_sphere ?? fileResult.agu_triage?.client_sphere;
  const resolvedClientRegime =
    fileResult.client_regime ?? fileResult.agu_triage?.client_regime;

  const payload: SearchJurisSyntheticResult = {
    status: "success",
    engine_version: VERSION,
    queries_executed: fileResult.queries_executed.length,
    stance: fileResult.stance,
    regime: fileResult.regime,
    ...(resolvedClientSphere ? { client_sphere: resolvedClientSphere } : {}),
    ...(resolvedClientRegime ? { client_regime: resolvedClientRegime } : {}),
    total_hits: fileResult.total_hits,
    total_accumulated: fileResult.total_accumulated ?? fileResult.results.length,
    statutory_bridge_applied: compact
      ? fileResult.statutory_bridge_applied.slice(0, 2)
      : [...fileResult.statutory_bridge_applied],
    jurisdiction_routing: structuredClone(fileResult.jurisdiction_routing),
    ...(liveDegraded.length > 0 ? { live_degraded: liveDegraded } : {}),
    top_hits: topHits,
    ...cloneTriageSnapshot(fileResult),
    results_md: relMd,
    next_step_hint: `Consulte ${relMd} e execute 'fetch_juris' nos leading cases escolhidos.`,
  };

  if (!compact) {
    return payload;
  }

  compactSearchJurisSyntheticPayload(payload, relMd, 880);
  return payload;
}
