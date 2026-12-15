// ============================================================================
// Conector Oficial do Superior Tribunal de Justiça (STJ Provider — Onda 3)
// docgov-engine v1.7.14 — SQLite WAL/FTS5 + Bootstrap P1 + Sniper + Triagem
// ============================================================================

import type {
  CourtDiagnostic,
  RawJurisFetchResult,
  RawJurisSearchResult,
  SearchJurisOptions,
  StjCorpusStatus,
  StjTriageResult,
} from "../types.ts";
import { StjCorpusIncompleteError } from "../triage_types.ts";
import { triageStjPrecedents, type StjTriageMode } from "../stj_precedent_triage.ts";
import {
  BaseJurisdictionProvider,
  type LiveFetchContext,
  type LiveSearchContext,
} from "./base_provider.ts";
import {
  buildStjCoverageSummary,
  buildStjFetchPayload,
  mapStjCorpusHitToResult,
  mapStjMockHitToResult,
} from "./stj_provider_mapper.ts";
import { ALL_STJ_ORGAO_SLUGS } from "./stj_sqlite_schema.ts";
import { openStjStore, type StjSqliteStore } from "./stj_sqlite_store.ts";
import {
  DEFAULT_STJ_CKAN_BASE_URL,
  ensurePriority1Hydrated,
  fetchSniperMonth,
  resolveOrgaoPackageSlug,
  runFullSync,
  syncIncrementalDelta,
} from "./stj_sync_worker.ts";

export { buildStjCoverageSummary };

const P1_CHECKPOINT_KEY = "phase:p1:precedentes-qualificados";
const P1_REVALIDATION_TTL_MS = 86_400_000;
const STJ_PRECEDENTE_REF_RE = /\b(?:Tema|IAC|PUIL)\s*[-:#]?\s*\d+/i;
const STJ_PROCESS_CLASS_NUM_RE =
  /\b(?:EREsp|AREsp|REsp|RMS|AgInt|AgRg|EDcl|RHC|HC|MS|CC)\b\s*[-_:\s#]*(?:n[oº°.]?\s*)?(\d{1,3}(?:\.\d{3})+|\d+)\b/gi;
const STJ_NUMERIC_ID_RE = /^STJ[-_](\d+)$/i;
const STJ_SENTINEL_DIGITS_RE = /^9{5,}$/;

export function isEligibleForSecondaryPendingIncomplete(idOrRef: string): boolean {
  const clean = String(idOrRef || "").trim();
  if (!clean || STJ_PRECEDENTE_REF_RE.test(clean)) return false;

  const classMatches = Array.from(clean.matchAll(STJ_PROCESS_CLASS_NUM_RE));
  if (classMatches.length > 0) {
    const digits = classMatches[classMatches.length - 1]![1]!.replace(/\./g, "");
    return digits.length >= 1 && digits.length <= 8 && !STJ_SENTINEL_DIGITS_RE.test(digits);
  }

  const numMatch = clean.match(STJ_NUMERIC_ID_RE);
  if (numMatch) {
    const digits = numMatch[1]!;
    return digits.length >= 5 && digits.length <= 8 && !STJ_SENTINEL_DIGITS_RE.test(digits);
  }

  return false;
}

function isStjOrgaoComplete(store: StjSqliteStore, slug: string): boolean {
  return (
    store.getCheckpoint(`phase:p2:${slug}`)?.status === "DONE" &&
    store.getCheckpoint(`phase:p3:${slug}`)?.status === "DONE"
  );
}

export class StjProvider extends BaseJurisdictionProvider {
  public readonly courtId = "STJ";
  public readonly tier = "FEDERAL" as const;
  public readonly defaultFederal = true;
  public readonly envOverrideKey = "DOCGOV_STJ_BASE_URL";
  protected override readonly mockEnvKeys = ["DOCGOV_JURIS_STJ_URL"];
  protected override readonly baseUrlEnvKeys = ["DOCGOV_STJ_BASE_URL"];
  protected override readonly mockFetchStyle = "path" as const;
  protected override readonly notFoundStyle = "null" as const;
  protected override readonly defaultLiveTimeoutMs = 15_000;
  protected override readonly defaultFetchTimeoutMs = 15_000;

  public readonly liveSmokeQuery = "licitação";
  public readonly idPatterns = [
    /\bSTJ\b/i,
    /^STJ[-_]\d+$/i,
    /\b(?:REsp|AREsp|RMS|AgInt|AgRg|EREsp|QO)\s*\d+/i,
    /\bSUMULA[-_]?STJ[-_]?\d+\b/i,
    /\bSTJ[-_](?:TEMA|IAC|PUIL)[-_]\d+/i,
  ];

  protected getDefaultBaseUrl(): string {
    return DEFAULT_STJ_CKAN_BASE_URL;
  }

  private isCkanMockMode(): boolean {
    return Boolean(process.env.DOCGOV_STJ_BASE_URL?.trim());
  }

  protected override isCircuitOpen(): boolean {
    if (this.isCkanMockMode()) return false;
    return super.isCircuitOpen();
  }

  protected override openCircuit(): void {
    if (this.isCkanMockMode()) return;
    super.openCircuit();
  }

  private isP1MissingOrExpired(store: StjSqliteStore): boolean {
    const p1 = store.getCheckpoint(P1_CHECKPOINT_KEY);
    if (!p1 || p1.status !== "DONE") return true;
    const ts = Date.parse(p1.updated_at);
    return !Number.isFinite(ts) || Date.now() - ts >= P1_REVALIDATION_TTL_MS;
  }

  private async ensureCorpusReady(
    store: StjSqliteStore,
    options: { forceLive: boolean; timeoutMs: number }
  ): Promise<void> {
    const baseUrl = this.getBaseUrl();
    const timeoutMs = Math.max(options.timeoutMs, 15_000);

    if (options.forceLive) {
      await syncIncrementalDelta({ baseUrl, timeoutMs });
      return;
    }

    if (this.isCkanMockMode()) {
      const summary = store.getStatusSummary();
      if (summary.corpus_status === "UNINITIALIZED" || this.isP1MissingOrExpired(store)) {
        await runFullSync({ baseUrl, timeoutMs });
      }
      return;
    }

    const p1 = store.getCheckpoint(P1_CHECKPOINT_KEY);
    if (!p1 || p1.status !== "DONE") {
      await ensurePriority1Hydrated({ baseUrl, timeoutMs });
    }
  }

  public override async searchWithDiagnostic(
    query: string,
    options?: Partial<SearchJurisOptions>
  ): Promise<{
    hits: RawJurisSearchResult[];
    diagnostic: CourtDiagnostic;
    stj_triage?: StjTriageResult;
    stj_corpus_status?: StjCorpusStatus;
  }> {
    const mode: StjTriageMode =
      options?.triage_mode === "raw" || options?.triage_mode === "compare"
        ? options.triage_mode
        : "triaged";

    if (this.isMockMode()) {
      const legacy = await super.searchWithDiagnostic(query, options);
      if (mode === "raw") return legacy;
      const { keptHits, triage } = triageStjPrecedents(legacy.hits, query, mode);
      return {
        hits: keptHits,
        diagnostic: { ...legacy.diagnostic, hits: keptHits.length },
        stj_triage: triage,
      };
    }

    const limit = Math.min(options?.limit || 10, 20);
    const forceLive = options?.force_live === true;
    const startMs = Date.now();
    const store = openStjStore();

    if (!forceLive && this.isCircuitOpen()) {
      const summary = store.getStatusSummary();
      return {
        hits: [],
        diagnostic: {
          court: this.courtId,
          status: "error",
          hits: 0,
          latency_ms: Math.max(0, Date.now() - startMs),
          error: "circuit_open",
          source_mode: "LIVE_FAILED",
          live_error: "circuit_open",
        },
        stj_corpus_status: summary.corpus_status,
      };
    }

    try {
      const timeoutMs = forceLive ? this.forceLiveTimeoutMs : this.defaultLiveTimeoutMs;
      await this.ensureCorpusReady(store, { forceLive, timeoutMs });
      this.resetCircuit();

      const summary = store.getStatusSummary();
      const coverageSummary = buildStjCoverageSummary(summary);
      const requestedColegiado = options?.colegiado?.trim() || undefined;

      if (requestedColegiado && !store.hasColegiadoCoverage(requestedColegiado)) {
        const slug = resolveOrgaoPackageSlug(requestedColegiado);
        const coverageWarning = `STJ(colegiado_nao_sincronizado:${requestedColegiado}; use fetch_juris Modo Sniper ou --sync-stj --orgao ${slug})`;
        const scopeNoteSuffix = `Colegiado '${requestedColegiado}' não consta na cobertura local (${coverageSummary}). Use fetch_juris em Modo Sniper (colegiado + date_hint) ou sincronize com --sync-stj --orgao ${slug}.`;
        const diagnostic = {
          court: this.courtId,
          status: "ok" as const,
          hits: 0,
          latency_ms: Math.max(0, Date.now() - startMs),
          error: null,
          source_mode: "LIVE" as const,
          live_error: null,
          coverage_warning: coverageWarning,
        };
        if (mode === "raw") {
          return { hits: [], diagnostic, stj_corpus_status: summary.corpus_status };
        }
        const { triage } = triageStjPrecedents([], query, mode, {
          corpusStatus: summary.corpus_status,
          coverageSummary,
          scopeNoteSuffix,
        });
        return {
          hits: [],
          diagnostic,
          stj_triage: triage,
          stj_corpus_status: summary.corpus_status,
        };
      }

      const rawHits = store
        .searchCorpus(query, limit, { colegiado: requestedColegiado })
        .map((h) => ({
          ...mapStjCorpusHitToResult(h),
          origin: "LIVE" as const,
        }));

      if (mode === "raw") {
        return {
          hits: rawHits,
          diagnostic: {
            court: this.courtId,
            status: "ok",
            hits: rawHits.length,
            latency_ms: Math.max(0, Date.now() - startMs),
            error: null,
            source_mode: "LIVE",
            live_error: null,
          },
          stj_corpus_status: summary.corpus_status,
        };
      }

      const { keptHits, triage } = triageStjPrecedents(rawHits, query, mode, {
        corpusStatus: summary.corpus_status,
        coverageSummary,
      });

      return {
        hits: keptHits,
        diagnostic: {
          court: this.courtId,
          status: "ok",
          hits: keptHits.length,
          latency_ms: Math.max(0, Date.now() - startMs),
          error: null,
          source_mode: "LIVE",
          live_error: null,
        },
        stj_triage: triage,
        stj_corpus_status: summary.corpus_status,
      };
    } catch (err: any) {
      const liveError = err?.message || String(err);
      if (!options?.deferCircuitBreaker) {
        this.openCircuit();
      }
      const summary = store.getStatusSummary();
      return {
        hits: [],
        diagnostic: {
          court: this.courtId,
          status: "error",
          hits: 0,
          latency_ms: Math.max(0, Date.now() - startMs),
          error: liveError,
          source_mode: "LIVE_FAILED",
          live_error: liveError,
        },
        stj_corpus_status: summary.corpus_status,
      };
    }
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveSearchContext
  ): Promise<RawJurisSearchResult[]> {
    const store = openStjStore();
    await this.ensureCorpusReady(store, {
      forceLive: ctx.options?.force_live === true,
      timeoutMs: ctx.timeoutMs,
    });
    const colegiado = ctx.options?.colegiado?.trim() || undefined;
    if (colegiado && !store.hasColegiadoCoverage(colegiado)) return [];
    return store.searchCorpus(query, limit, { colegiado }).map((h) => mapStjCorpusHitToResult(h));
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const store = openStjStore();
    await this.ensureCorpusReady(store, {
      forceLive: ctx.forceLive,
      timeoutMs: ctx.timeoutMs,
    });

    let hit = store.findByIdentifier(idOrRef);
    let sniperVerified = false;

    if (!hit && ctx.options?.colegiado && ctx.options?.date_hint) {
      try {
        const sniperRes = await fetchSniperMonth(ctx.options.colegiado, ctx.options.date_hint, {
          baseUrl: this.getBaseUrl(),
          timeoutMs: Math.max(ctx.timeoutMs, 15_000),
        });
        sniperVerified = (sniperRes.sniper_months_checked?.length || 0) > 0;
        hit = store.findByIdentifier(idOrRef);
      } catch (err: any) {
        if (this.isCkanMockMode() && /\bHTTP\s*404\b/i.test(String(err?.message || ""))) {
          return null;
        }
        throw err;
      }
    }

    if (hit) {
      return {
        id: hit.id || idOrRef,
        court: "STJ",
        exists: true,
        source: "LIVE",
        rawTextOrJson: buildStjFetchPayload(hit),
      };
    }

    const summary = store.getStatusSummary();
    const isPrecedenteRef = STJ_PRECEDENTE_REF_RE.test(idOrRef);
    const p1Done = store.getCheckpoint(P1_CHECKPOINT_KEY)?.status === "DONE";

    if (isPrecedenteRef && p1Done) return null;

    if (ctx.options?.colegiado) {
      const slug = resolveOrgaoPackageSlug(ctx.options.colegiado);
      if (isStjOrgaoComplete(store, slug) || sniperVerified) return null;
      const statusLabel =
        summary.corpus_status === "COMPLETE"
          ? "corpus padrão COMPLETE; órgão secundário PENDING"
          : summary.corpus_status;
      throw new StjCorpusIncompleteError(
        `[STJ_CORPUS_INCOMPLETE] O colegiado '${ctx.options.colegiado}' (${slug}) não está integralmente sincronizado no corpus local (${statusLabel}). Informe 'colegiado' e 'date_hint' (Modo Sniper) para consultar os espelhos mensais ou execute 'docgov-engine --sync-stj --orgao ${slug}'.`,
        { corpusStatus: summary.corpus_status }
      );
    }

    if (summary.corpus_status === "COMPLETE") {
      const pendingOrgaos = ALL_STJ_ORGAO_SLUGS.filter((slug) => !isStjOrgaoComplete(store, slug));
      if (pendingOrgaos.length > 0 && isEligibleForSecondaryPendingIncomplete(idOrRef)) {
        const pendingLabels = pendingOrgaos
          .map((s) => s.replace(/^espelhos-de-acordaos-/, ""))
          .join(", ");
        throw new StjCorpusIncompleteError(
          `[STJ_CORPUS_INCOMPLETE] Julgado '${idOrRef}' não encontrado nos órgãos sincronizados do STJ; órgãos secundários pendentes (${pendingOrgaos.length}): ${pendingLabels}. Informe 'colegiado' e 'date_hint' (Modo Sniper) ou execute 'docgov-engine --sync-stj --orgao all'.`,
          { corpusStatus: summary.corpus_status }
        );
      }
      return null;
    }

    const cov = buildStjCoverageSummary(summary);
    throw new StjCorpusIncompleteError(
      `[STJ_CORPUS_INCOMPLETE] Corpus local do STJ em '${summary.corpus_status}' (cobertura: ${cov}) sem localização do julgado '${idOrRef}'. Informe 'colegiado' e 'date_hint' (Modo Sniper) ou execute 'docgov-engine --sync-stj'.`,
      { corpusStatus: summary.corpus_status }
    );
  }

  protected mapMockHitToResult(raw: any): RawJurisSearchResult {
    return mapStjMockHitToResult(raw);
  }
}
