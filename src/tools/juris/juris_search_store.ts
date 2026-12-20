// ============================================================================
// Persistência Concorrente, Lock e Acumulação de search_juris (docgov-engine)
// ============================================================================

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { withDirectoryLock, writeFileSafeSync } from "../../utils/fs_safe_io.ts";
import type {
  CourtDiagnostic,
  JurisQueryHistoryEntry,
  JurisSearchResultItem,
  JurisSourceMode,
  SearchJurisFileResult,
  StjCorpusStatus,
} from "./types.ts";
import {
  generateJurisSearchMarkdown,
  generateJurisSearchWaveMarkdown,
} from "./juris_search_renderer.ts";

export { writeFileSafeSync as writeFileAtomicSync };

function mergeUniqueStrings(a: string[], b: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of [...a, ...b]) {
    const trimmed = String(s || "").trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function makeJurisDedupeKey(item: Pick<JurisSearchResultItem, "court" | "id">): string {
  return `${item.court}-${item.id}`.toUpperCase();
}

export async function persistAccumulatedJurisSearch(params: {
  targetDir: string;
  isEphemeral: boolean;
  currentRound: Omit<SearchJurisFileResult, "total_accumulated" | "queries_history">;
  currentHits: JurisSearchResultItem[];
}): Promise<{
  fileResult: SearchJurisFileResult;
  jsonPath: string;
  mdPath: string;
  mdContent: string;
  waveNumber: number;
  waveMdPath: string;
  waveMdContent: string;
}> {
  const { targetDir, isEphemeral, currentRound, currentHits } = params;

  return withDirectoryLock(targetDir, "juris_search", async () => {
    const jsonPath = join(targetDir, "juris_search_results.json");
    const mdPath = join(targetDir, "juris_search_results.md");

      let prevResults: JurisSearchResultItem[] = [];
      let prevQueriesExecuted: string[] = [];
      let prevHistory: JurisQueryHistoryEntry[] = [];

      if (existsSync(jsonPath)) {
        try {
          const parsed = JSON.parse(readFileSync(jsonPath, "utf-8"));
          if (Array.isArray(parsed?.results)) prevResults = parsed.results;
          if (Array.isArray(parsed?.queries_executed)) {
            prevQueriesExecuted = parsed.queries_executed;
          }
          if (Array.isArray(parsed?.queries_history)) {
            prevHistory = parsed.queries_history;
          }
        } catch {
          // Se JSON anterior estiver corrompido, reinicia acumulação limpa
        }
      }

      const mergedMap = new Map<string, JurisSearchResultItem>();
      const prevKeys = new Set<string>();

      for (const prev of prevResults) {
        if (!prev || !prev.id || !prev.court) continue;
        const key = makeJurisDedupeKey(prev);
        prevKeys.add(key);
        const existingQueries = Array.isArray(prev.matched_queries)
          ? prev.matched_queries
          : [];
        mergedMap.set(key, {
          ...prev,
          matched_queries: mergeUniqueStrings(existingQueries, []),
        });
      }

      let newHitsCount = 0;
      for (const curr of currentHits) {
        if (!curr || !curr.id || !curr.court) continue;
        const key = makeJurisDedupeKey(curr);
        const currQueries = Array.isArray(curr.matched_queries)
          ? curr.matched_queries
          : currentRound.queries_executed;

        if (!prevKeys.has(key) && !mergedMap.has(key)) {
          newHitsCount++;
        }

        const existing = mergedMap.get(key);
        if (!existing) {
          mergedMap.set(key, {
            ...curr,
            matched_queries: mergeUniqueStrings(currQueries, []),
          });
        } else {
          const combinedQueries = mergeUniqueStrings(
            existing.matched_queries || [],
            currQueries
          );
          const winner =
            curr.relevance_score >= existing.relevance_score ? curr : existing;
          mergedMap.set(key, {
            ...winner,
            matched_queries: combinedQueries,
          });
        }
      }

      const consolidatedResults = Array.from(mergedMap.values()).sort(
        (a, b) => b.relevance_score - a.relevance_score
      );

      const accumulatedQueries = mergeUniqueStrings(
        prevQueriesExecuted,
        currentRound.queries_executed
      );

      const historyEntry: JurisQueryHistoryEntry = {
        timestamp: currentRound.timestamp,
        query: currentRound.query,
        courts: currentRound.jurisdiction_routing.executed_courts,
        stance: currentRound.stance,
        regime: currentRound.regime,
        ...(currentRound.client_sphere ? { client_sphere: currentRound.client_sphere } : {}),
        ...(currentRound.client_regime ? { client_regime: currentRound.client_regime } : {}),
        new_hits: newHitsCount,
        ...(currentRound.tst_triage ? { tst_triage: currentRound.tst_triage } : {}),
        ...(currentRound.agu_triage ? { agu_triage: currentRound.agu_triage } : {}),
        ...(currentRound.tcu_triage ? { tcu_triage: currentRound.tcu_triage } : {}),
        ...(currentRound.stf_triage ? { stf_triage: currentRound.stf_triage } : {}),
        ...(currentRound.stj_triage ? { stj_triage: currentRound.stj_triage } : {}),
        ...(currentRound.tc_triage ? { tc_triage: currentRound.tc_triage } : {}),
        ...(currentRound.stj_corpus_status ? { stj_corpus_status: currentRound.stj_corpus_status } : {}),
      };

      const queriesHistory = [...prevHistory, historyEntry];

      let maxExistingWave = 0;
      try {
        for (const f of readdirSync(targetDir)) {
          const m = f.match(/^juris_search_wave_(\d+)\.md$/);
          if (m) {
            const n = parseInt(m[1], 10);
            if (n > maxExistingWave) maxExistingWave = n;
          }
        }
      } catch {
        // diretório pode ainda não listar ondas
      }
      const waveNumber = Math.max(prevHistory.length, maxExistingWave) + 1;
      const waveFileName = `juris_search_wave_${String(waveNumber).padStart(2, "0")}.md`;
      const waveMdPath = join(targetDir, waveFileName);

      const adverseHitsCount = consolidatedResults.filter(
        (r) => r.stance_alignment === "ADVERSE_DISTINGUISHING_REQUIRED"
      ).length;

      const fileResult: SearchJurisFileResult = {
        engine_version: currentRound.engine_version,
        timestamp: currentRound.timestamp,
        query: currentRound.query,
        queries_executed: accumulatedQueries,
        queries_history: queriesHistory,
        stance: currentRound.stance,
        regime: currentRound.regime,
        ...(currentRound.client_sphere ? { client_sphere: currentRound.client_sphere } : {}),
        ...(currentRound.client_regime ? { client_regime: currentRound.client_regime } : {}),
        total_hits: currentHits.length,
        total_accumulated: consolidatedResults.length,
        adverse_hits_count: adverseHitsCount,
        wave_number: waveNumber,
        wave_md_path: waveMdPath,
        statutory_bridge_applied: currentRound.statutory_bridge_applied,
        normative_bridge: currentRound.normative_bridge,
        jurisdiction_routing: currentRound.jurisdiction_routing,
        court_diagnostics: currentRound.court_diagnostics,
        ...(currentRound.tst_triage ? { tst_triage: currentRound.tst_triage } : {}),
        ...(currentRound.agu_triage ? { agu_triage: currentRound.agu_triage } : {}),
        ...(currentRound.tcu_triage ? { tcu_triage: currentRound.tcu_triage } : {}),
        ...(currentRound.stf_triage ? { stf_triage: currentRound.stf_triage } : {}),
        ...(currentRound.stj_triage ? { stj_triage: currentRound.stj_triage } : {}),
        ...(currentRound.tc_triage ? { tc_triage: currentRound.tc_triage } : {}),
        ...(currentRound.stj_corpus_status ? { stj_corpus_status: currentRound.stj_corpus_status } : {}),
        results: consolidatedResults,
      };

      // Companion acumulado (deduplicação + histórico integral) + artefato delta da onda atual (gravação síncrona)
      writeFileSafeSync(jsonPath, JSON.stringify(fileResult, null, 2));
      const mdContent = generateJurisSearchMarkdown(fileResult, isEphemeral);
      writeFileSafeSync(mdPath, mdContent);

      const waveMdContent = generateJurisSearchWaveMarkdown({
        res: fileResult,
        currentHits,
        waveNumber,
        newHitsCount,
        isEphemeral,
        companionMdName: basename(mdPath),
      });
      writeFileSafeSync(waveMdPath, waveMdContent);

      return { fileResult, jsonPath, mdPath, mdContent, waveNumber, waveMdPath, waveMdContent };
  });
}

export interface ProviderRoundAccumulator {
  subLiveOk: number;
  subCacheFallback: number;
  subCircuitFallback: number;
  subFailed: number;
  hitsCount: number;
  firstError: string | null;
  firstLiveError: string | null;
  coverageWarning: string | null;
  cacheHit: boolean;
  fetchedAt?: string;
}

export function createProviderRoundAccumulator(): ProviderRoundAccumulator {
  return {
    subLiveOk: 0,
    subCacheFallback: 0,
    subCircuitFallback: 0,
    subFailed: 0,
    hitsCount: 0,
    firstError: null,
    firstLiveError: null,
    coverageWarning: null,
    cacheHit: false,
  };
}

export function recordSubQueryDiagnostic(
  acc: ProviderRoundAccumulator,
  diag: CourtDiagnostic,
  hitsLen: number
): void {
  acc.hitsCount += hitsLen;
  if (diag.coverage_warning && !acc.coverageWarning) {
    acc.coverageWarning = diag.coverage_warning;
  }
  if (diag.cache_hit) {
    acc.cacheHit = true;
    if (!acc.fetchedAt && diag.fetched_at) acc.fetchedAt = diag.fetched_at;
  }
  if (diag.live_error && !acc.firstLiveError) acc.firstLiveError = diag.live_error;
  if (diag.error && !acc.firstError) acc.firstError = diag.error;

  const mode = diag.source_mode;
  if (diag.status === "error" || mode === "LIVE_FAILED") {
    acc.subFailed += 1;
  } else if (mode === "CIRCUIT_OPEN_FALLBACK") {
    acc.subCircuitFallback += 1;
  } else if (mode === "CACHE_TTL_FALLBACK") {
    acc.subCacheFallback += 1;
  } else {
    acc.subLiveOk += 1;
  }
}

export function finalizeProviderRoundDiagnostic(
  courtId: string,
  acc: ProviderRoundAccumulator,
  latencyMs: number
): {
  diagnostic: CourtDiagnostic;
  roundOutcome: "success" | "live_failure" | "circuit_cached";
} {
  let status: "ok" | "error" = "ok";
  let sourceMode: JurisSourceMode = "LIVE";
  let error: string | null = null;
  let liveError: string | null = acc.firstLiveError;
  let roundOutcome: "success" | "live_failure" | "circuit_cached" = "success";

  if (acc.subLiveOk > 0) {
    status = "ok";
    sourceMode = "LIVE";
    error = null;
    liveError = null;
    roundOutcome = "success";
  } else if (acc.subCacheFallback > 0) {
    status = "ok";
    sourceMode = "CACHE_TTL_FALLBACK";
    error = null;
    roundOutcome = "live_failure";
  } else if (acc.subCircuitFallback > 0 && acc.subFailed === 0) {
    status = "ok";
    sourceMode = "CIRCUIT_OPEN_FALLBACK";
    error = null;
    roundOutcome = "circuit_cached";
  } else if (acc.subCircuitFallback > 0) {
    status = "ok";
    sourceMode = "CIRCUIT_OPEN_FALLBACK";
    error = null;
    roundOutcome = "live_failure";
  } else if (acc.subFailed > 0) {
    status = "error";
    sourceMode = "LIVE_FAILED";
    error = acc.firstError || acc.firstLiveError || "live_failed";
    liveError = acc.firstLiveError || error;
    const onlyCircuitOpen =
      acc.firstError === "circuit_open" && acc.firstLiveError === "circuit_open";
    roundOutcome = onlyCircuitOpen ? "circuit_cached" : "live_failure";
  }

  return {
    diagnostic: {
      court: courtId,
      status,
      hits: acc.hitsCount,
      latency_ms: latencyMs,
      error,
      source_mode: sourceMode,
      live_error: liveError,
      ...(acc.coverageWarning ? { coverage_warning: acc.coverageWarning } : {}),
      ...(acc.cacheHit ? { cache_hit: true, ...(acc.fetchedAt ? { fetched_at: acc.fetchedAt } : {}) } : {}),
    },
    roundOutcome,
  };
}

export function buildLiveDegradedNotices(
  diagnostics?: CourtDiagnostic[],
  stjCorpusStatus?: StjCorpusStatus,
  stjCoverageSummary?: string
): string[] {
  const realFailures: string[] = [];
  const stjNotices: string[] = [];
  const cacheNotices: string[] = [];

  if (diagnostics && diagnostics.length > 0) {
    for (const d of diagnostics) {
      const mode = d.source_mode;
      if (mode === "LIVE_FAILED" || d.status === "error") {
        const rawErr = (d.live_error || d.error || "err").trim();
        if (rawErr === "circuit_open") {
          realFailures.push(`${d.court}(circuit_open)`);
        } else {
          realFailures.push(`${d.court}(live_failed:${rawErr.slice(0, 22)})`);
        }
      } else if (mode === "CIRCUIT_OPEN_FALLBACK") {
        cacheNotices.push(`${d.court}(circuit_open->ttl_cache; retry com force_live=true)`);
      } else if (mode === "CACHE_TTL_FALLBACK") {
        const reason = /timeout|timed out/i.test(d.live_error || "")
          ? "timeout"
          : d.live_error
          ? d.live_error.slice(0, 18).replace(/\s+/g, " ")
          : "fallback";
        cacheNotices.push(`${d.court}(${reason}->ttl_cache; retry com force_live=true)`);
      }
      if (d.coverage_warning) {
        stjNotices.push(d.coverage_warning);
      }
    }
  }

  if (stjCorpusStatus && stjCorpusStatus !== "COMPLETE") {
    const tag =
      stjCorpusStatus === "BACKFILLING"
        ? `STJ(backfilling:${stjCoverageSummary || "corpus_parcial"})`
        : `STJ(uninitialized:${stjCoverageSummary || "execute_--sync-stj"})`;
    if (!stjNotices.some((n) => n.toUpperCase().startsWith(tag.slice(0, 10).toUpperCase()))) {
      stjNotices.push(tag);
    }
  }

  return mergeUniqueStrings([...realFailures, ...stjNotices], cacheNotices);
}
