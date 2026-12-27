// ============================================================================
// 9ª Ferramenta MCP: search_juris (CLI --search-juris)
// Busca Multi-Query Sob Demanda em APIs Oficiais de Controle Externo
// ============================================================================

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../../constants/index.ts";
import { DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES } from "../../config/mcp_limits.ts";
import { createJurisSearchContractError } from "../../shared/errors/juris.ts";
import { resolveEphemeralTargetDir } from "../../utils/ephemeral_scope.ts";
import { formatCompactMcpPath } from "../../utils/json.ts";
import {
  defaultJurisdictionRegistry,
  JurisdictionProviderRegistry,
} from "./provider_registry.ts";
import { expandQueryWithStatutoryBridge } from "./statutory_bridge.ts";
import { dedupeAndScoreJurisHits } from "./relevance_scorer.ts";
import { truncateCleanWithEllipsis } from "./anatomical_metadata_helpers.ts";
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
  createProviderRoundAccumulator,
  finalizeProviderRoundDiagnostic,
  persistAccumulatedJurisSearch,
  recordSubQueryDiagnostic,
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
    const acc = createProviderRoundAccumulator();
    const localHits: Array<{ raw: any; matchedQuery: string }> = [];
    const localTriages: Array<Parameters<typeof collectProviderTriage>[1]> = [];
    const providerSearchOpts = {
      ...buildProviderSearchOptions(
        prov.courtId,
        {
          limit,
          colegiado: options.colegiado,
          force_live: options.force_live,
          triage_mode: options.triage_mode,
        },
        resolvedClientSphere,
        resolvedClientRegime
      ),
      deferCircuitBreaker: true,
    };

    try {
      for (const q of rawQueries) {
        if (prov.searchWithDiagnostic) {
          const res = await prov.searchWithDiagnostic(q, providerSearchOpts);
          for (const h of res.hits) localHits.push({ raw: h, matchedQuery: q });
          localTriages.push(res);
          recordSubQueryDiagnostic(acc, res.diagnostic, res.hits.length);
        } else {
          const hits = await prov.search(q, {
            limit,
            colegiado: options.colegiado,
            force_live: options.force_live,
          });
          for (const h of hits) localHits.push({ raw: h, matchedQuery: q });
          acc.hitsCount += hits.length;
          acc.subLiveOk += 1;
        }
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      acc.subFailed += 1;
      if (!acc.firstError) acc.firstError = msg;
      if (!acc.firstLiveError) acc.firstLiveError = msg;
    }

    const { diagnostic, roundOutcome } = finalizeProviderRoundDiagnostic(
      prov.courtId,
      acc,
      Date.now() - provStart
    );
    if (roundOutcome === "success") {
      prov.recordRoundSuccess?.();
    } else if (roundOutcome === "live_failure") {
      prov.recordRoundFailure?.(rawQueries.length);
    }

    return { localHits, localTriages, diagnostic };
  });

  // Drena resultados na ordem determinística de selectedProviders (elimina race de chegada HTTP)
  const taskResults = await Promise.all(providerTasks);
  for (const r of taskResults) {
    rawHits.push(...r.localHits);
    for (const res of r.localTriages) collectProviderTriage(triageCollector, res);
    courtDiagnostics.push(r.diagnostic);
  }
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
    waveNumber: persisted.waveNumber,
    waveMdPath: persisted.waveMdPath,
    waveMdContent: persisted.waveMdContent,
  };
}

/**
 * Formata o retorno sintético MCP.
 * Quando `options.compact !== false` (chamada legada direta), aplica margem segura POINTER <= 1800B (Lei 2).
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
    tese_short: truncateCleanWithEllipsis(h.tese_short || h.tese || "", 110),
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

  const adverseHitsCount =
    typeof fileResult.adverse_hits_count === "number"
      ? fileResult.adverse_hits_count
      : (fileResult.results || roundSource).filter(
          (r) => r.stance_alignment === "ADVERSE_DISTINGUISHING_REQUIRED"
        ).length;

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
    adverse_hits_count: adverseHitsCount,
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

  compactSearchJurisSyntheticPayload(payload, relMd, DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES);
  return payload;
}
