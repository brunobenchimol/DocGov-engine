// ============================================================================
// Conector Oficial do Supremo Tribunal Federal (STF Provider — Onda 3)
// docgov-engine v1.7.14 — Live-First + Multi-Base (Súmulas + Acórdãos) + Triagem
// ============================================================================

import type {
  CourtDiagnostic,
  RawJurisFetchResult,
  RawJurisSearchResult,
  SearchJurisOptions,
  StfTriageResult,
} from "../types.ts";
import {
  BaseJurisdictionProvider,
  type LiveFetchContext,
  type LiveSearchContext,
} from "./base_provider.ts";
import { sanitizeQueryForCourt, type JurisHttpResponse } from "./http_client.ts";
import { triageStfPrecedents, type StfTriageMode } from "../stf_precedent_triage.ts";
import {
  buildStfFetchPlan,
  buildStfNormalizedFetchPayload,
  buildStfPermalink,
  mapStfHitToResult,
  matchesStfSumulaSpecies,
  type StfFetchBase,
} from "./stf_fetch_plan.ts";

export { buildStfPermalink };

export const STF_SEARCH_FIELDS = [
  "ementa_texto^4",
  "documental_tese_texto^5",
  "documental_tese_tema_texto^5",
  "sumula_texto^5",
  "documental_indexacao_texto^2",
] as const;

function isWafOrHtmlResponse(res: JurisHttpResponse): boolean {
  const ct = (res.contentType || "").toLowerCase();
  if (ct.includes("text/html")) return true;
  const trimmed = (res.text || "").trimStart().slice(0, 256).toLowerCase();
  if (
    trimmed.startsWith("<!doctype") ||
    trimmed.startsWith("<html") ||
    trimmed.includes("request rejected")
  ) {
    return true;
  }
  return res.ok && (res.data === null || typeof res.data !== "object");
}

function assertValidStfJsonResponse(res: JurisHttpResponse, contextLabel: string): void {
  if (isWafOrHtmlResponse(res)) {
    throw new Error(`${contextLabel}: resposta HTML/WAF ou JSON inválido (status ${res.status})`);
  }
  if (!res.ok) {
    throw new Error(`${contextLabel}: ${res.error || `HTTP ${res.status || 0}`}`);
  }
}

export class StfProvider extends BaseJurisdictionProvider {
  public readonly courtId = "STF";
  public readonly tier = "FEDERAL" as const;
  public readonly defaultFederal = true;
  public readonly envOverrideKey = "DOCGOV_STF_BASE_URL";
  protected override readonly mockEnvKeys = ["DOCGOV_JURIS_STF_URL"];
  protected override readonly baseUrlEnvKeys = ["DOCGOV_STF_BASE_URL"];
  protected override readonly mockFetchStyle = "path" as const;
  protected override readonly notFoundStyle = "null" as const;
  protected override readonly defaultLiveTimeoutMs = 5500;
  protected override readonly defaultFetchTimeoutMs = 7500;

  public readonly liveSmokeQuery = "licitação contrato administrativo";
  public readonly idPatterns = [
    /\bSTF\b/i,
    /\bRE\s*\d+/i,
    /\bADI\s*\d+/i,
    /\b(?:ADC|ADPF|ADO)\s*\d+/i,
    /\b(?:SV[-_\s]?\d+|S[ÚU]MULA[-_\s]+VINCULANTE[-_\s]+(?:N[º°O.]?\s*)?\d+)\b/i,
    /\bSUMULA[-_]STF[-_]?\d+\b/i,
    /\bS[ÚU]MULA\s+(?:N[º°O.]?\s*)?\d+\s*[-/\s]\s*STF\b/i,
    /\bSTF[-_]TEMA[-_]\d+\b/i,
    /^(?:STF[-_\s]+)?seq[-_]?sumula[-_a-z0-9]+(?:[-/\s]+STF)?$/i,
    /^STF[-_]sumula[-_](?:vinculante[-_])?\d+$/i,
    /^(?:STF[-_\s]+)?sjur[-_a-z0-9]+(?:[-/\s]+STF)?$/i,
    /\bsjur\d+\b/i,
    /\brepercussao[-_]?geral\d+\b/i,
    /\bcolac\d+\b/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://jurisprudencia.stf.jus.br/api/search/search";
  }

  private getSearchEndpoint(baseUrl: string): string {
    if (baseUrl.endsWith("/search/search")) return baseUrl;
    if (baseUrl.endsWith("/search")) return `${baseUrl}/search`;
    return `${baseUrl}/api/search/search`;
  }

  public override async searchWithDiagnostic(
    query: string,
    options?: Partial<SearchJurisOptions>
  ): Promise<{
    hits: RawJurisSearchResult[];
    diagnostic: CourtDiagnostic;
    stf_triage?: StfTriageResult;
  }> {
    const mode: StfTriageMode =
      options?.triage_mode === "raw" || options?.triage_mode === "compare"
        ? options.triage_mode
        : "triaged";
    const legacy = await super.searchWithDiagnostic(query, options);
    if (mode === "raw") return legacy;

    const { keptHits, triage } = triageStfPrecedents(legacy.hits, query, mode);
    return {
      hits: keptHits,
      diagnostic: { ...legacy.diagnostic, hits: keptHits.length },
      stf_triage: triage,
    };
  }

  private async queryBase(
    endpoint: string,
    base: "sumulas" | "acordaos",
    queryTerm: string,
    size: number,
    timeoutMs: number
  ): Promise<JurisHttpResponse> {
    const bodyPayload = {
      query: {
        bool: {
          must: [
            {
              query_string: {
                query: queryTerm,
                fields: [...STF_SEARCH_FIELDS],
              },
            },
          ],
          filter: [{ term: { base } }],
        },
      },
      _source: {
        excludes: ["inteiro_teor_texto", "documental_observacao_html"],
      },
      size,
    };
    return this.executeHttp(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(bodyPayload),
      timeoutMs,
    });
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveSearchContext
  ): Promise<RawJurisSearchResult[]> {
    const endpoint = this.getSearchEndpoint(this.getBaseUrl());
    const { cleanQuery } = sanitizeQueryForCourt(query);
    const queryTerm = cleanQuery || query;

    const [resSumulas, resAcordaos] = await Promise.all([
      this.queryBase(endpoint, "sumulas", queryTerm, limit, ctx.timeoutMs),
      this.queryBase(endpoint, "acordaos", queryTerm, limit, ctx.timeoutMs),
    ]);

    const sumulasWaf = isWafOrHtmlResponse(resSumulas);
    const acordaosWaf = isWafOrHtmlResponse(resAcordaos);
    if (sumulasWaf || acordaosWaf) {
      throw new Error("STF WAF/HTML 200 OK ou resposta JSON inválida");
    }
    if (!resSumulas.ok && !resAcordaos.ok) {
      this.assertHttpOk(resAcordaos, "STF search");
    }

    const sumulaHits = (resSumulas.ok ? resSumulas.data?.result?.hits?.hits || [] : []).map(
      (h: any) => mapStfHitToResult({ ...(h._source || h), base: (h._source || h).base || "sumulas" })
    );
    const acordaoHits = (resAcordaos.ok ? resAcordaos.data?.result?.hits?.hits || [] : []).map(
      (h: any) => mapStfHitToResult({ ...(h._source || h), base: (h._source || h).base || "acordaos" })
    );

    return this.mergeSearchBases(sumulaHits, acordaoHits, limit);
  }

  private mergeSearchBases(
    sumulaHits: RawJurisSearchResult[],
    acordaoHits: RawJurisSearchResult[],
    limit: number
  ): RawJurisSearchResult[] {
    const seen = new Set<string>();
    const merged: RawJurisSearchResult[] = [];
    const sumulaCap = acordaoHits.length > 0 ? Math.max(2, Math.ceil(limit / 2)) : limit;

    const pushHit = (hit: RawJurisSearchResult) => {
      const key = hit.id.toUpperCase();
      if (seen.has(key) || merged.length >= limit) return;
      seen.add(key);
      merged.push(hit);
    };

    for (const h of sumulaHits.slice(0, sumulaCap)) pushHit(h);
    for (const h of acordaoHits) pushHit(h);
    for (const h of sumulaHits.slice(sumulaCap)) pushHit(h);
    return merged;
  }

  private async fetchInBase(
    endpoint: string,
    base: StfFetchBase,
    should: any[],
    timeoutMs: number,
    size = 5
  ): Promise<any[]> {
    const bodyPayload = {
      query: {
        bool: {
          should,
          minimum_should_match: 1,
          filter: [{ term: { base } }],
        },
      },
      size,
    };
    const res = await this.executeHttp(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(bodyPayload),
      timeoutMs,
    });
    if (res.status === 404) return [];
    assertValidStfJsonResponse(res, `STF fetch (${base})`);
    return Array.isArray(res.data?.result?.hits?.hits) ? res.data.result.hits.hits : [];
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const endpoint = this.getSearchEndpoint(this.getBaseUrl());
    const plan = buildStfFetchPlan(idOrRef);

    const fetchSize = plan.preferVinculante !== undefined ? 10 : 5;
    for (const base of plan.bases) {
      const rawHits = await this.fetchInBase(endpoint, base, plan.should, ctx.timeoutMs, fetchSize);
      if (rawHits.length === 0) continue;

      const selectedHit =
        plan.preferVinculante !== undefined
          ? rawHits.find((h: any) =>
              matchesStfSumulaSpecies(
                h._source || h,
                plan.preferVinculante!,
                plan.expectedSumulaNumero
              )
            )
          : rawHits[0];
      if (!selectedHit) continue;
      const item = selectedHit._source || selectedHit;
      const normalized = buildStfNormalizedFetchPayload(item, idOrRef, base);

      return {
        id: normalized.id || idOrRef,
        court: "STF",
        exists: true,
        source: "LIVE",
        rawTextOrJson: normalized,
      };
    }

    return null;
  }

  protected mapMockHitToResult(raw: any): RawJurisSearchResult {
    return mapStfHitToResult(raw);
  }
}
