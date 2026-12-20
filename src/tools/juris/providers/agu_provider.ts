// ============================================================================
// Conector Oficial AGU/CGU — 4 Espécies Live + Hidratação Eager + Triagem
// docgov-engine v1.7.8 — providers/agu_provider.ts
// ============================================================================

import type {
  CourtDiagnostic,
  RawJurisFetchResult,
  RawJurisSearchResult,
  SearchJurisOptions,
} from "../types.ts";
import {
  BaseJurisdictionProvider,
  type LiveFetchContext,
  type LiveSearchContext,
} from "./base_provider.ts";
import { notifyJurisHttpObserver, sanitizeQueryForCourt } from "./http_client.ts";
import { readJurisTtlCache, writeJurisTtlCache } from "./juris_ttl_cache.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { extractPdfPages, isPdfBuffer } from "../../../utils/pdf.ts";
import {
  triageAguPrecedents,
  type AguTriageMode,
  type AguTriageResult,
} from "../agu_precedent_triage.ts";
import { normalizeText } from "../precedent_triage_core.ts";
import {
  buildAguFetchPayloadFromHit,
  normalizeAguIdOrAlias,
  parseAguOnsHtml,
  parseAguReferenciaisHtml,
  parseAguSisconVinculantesHtml,
  parseAguSumulasHtml,
} from "./agu_sources.ts";

const MAX_EAGER_ON_PDFS = 4;
const EAGER_CONCURRENCY = 2;
const PER_PDF_TIMEOUT_MS = 1800;

export class AguProvider extends BaseJurisdictionProvider {
  public readonly courtId = "AGU";
  public readonly tier = "FEDERAL" as const;
  public readonly defaultFederal = false;
  public readonly envOverrideKey = "DOCGOV_JURIS_AGU_URL";
  protected override readonly mockEnvKeys = ["DOCGOV_JURIS_AGU_URL"];
  protected override readonly baseUrlEnvKeys = ["DOCGOV_AGU_BASE_URL"];
  protected override readonly mockFetchStyle = "path" as const;
  protected override readonly notFoundStyle = "null" as const;
  protected override readonly defaultLiveTimeoutMs = 5500;
  protected override readonly defaultFetchTimeoutMs = 6500;

  public readonly liveSmokeQuery =
    "orientação normativa vigência prorrogação serviços contínuos";
  public readonly idPatterns = [
    /\b(?:(?:ON|ORIENTACAO-NORMATIVA)[-_]AGU|AGU[-_](?:ON|ORIENTACAO-NORMATIVA))[-_]\d{1,6}(?:[-_]\d{4})?\b/i,
    /\b(?:SUMULA[-_]AGU|AGU[-_]SUMULA)[-_]\d{1,4}(?:[-_]\d{4})?\b/i,
    /\bPARECER[-_](?:ART40|CNLCA|DECOR|CGU|CONUNI|REFERENCIAL|AGU)[-_][\w.-]+\b/i,
    /\bAGU[-_]PARECER[-_][\w.-]+\b/i,
    /^\s*(?:JM|GQ|GM|JL|BBL)[-_.\s]*\d{1,4}\s*$/i,
    /\bAGU\b/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://www.gov.br/agu/pt-br/composicao/cgu/cgu";
  }

  private getSourceUrls() {
    const base = this.getBaseUrl();
    const hasBaseOverride = !!process.env.DOCGOV_AGU_BASE_URL;
    return {
      onsUrl: `${base}/onsagu`,
      sumulaUrl: `${base}/sumula`,
      sisconUrl:
        process.env.DOCGOV_AGU_SISCON_URL?.trim() ||
        (hasBaseOverride
          ? `${base}/pareceresvinculantes`
          : "https://siscon.agu.gov.br/consultivo/vinculantes/"),
      referenciaisUrl:
        process.env.DOCGOV_AGU_REFERENCIAIS_URL?.trim() ||
        (hasBaseOverride
          ? `${base}/referenciais`
          : "https://cgu.agu.gov.br/referenciais/"),
    };
  }

  public override async searchWithDiagnostic(
    query: string,
    options?: Partial<SearchJurisOptions>
  ): Promise<{
    hits: RawJurisSearchResult[];
    diagnostic: CourtDiagnostic;
    agu_triage?: AguTriageResult;
  }> {
    const mode: AguTriageMode =
      options?.triage_mode === "raw" || options?.triage_mode === "compare"
        ? options.triage_mode
        : "triaged";
    const legacy = await super.searchWithDiagnostic(query, options);
    if (mode === "raw") return legacy;

    const { keptHits, triage } = triageAguPrecedents(
      legacy.hits,
      query,
      mode,
      options?.client_sphere,
      options?.client_regime
    );
    return {
      hits: keptHits,
      diagnostic: { ...legacy.diagnostic, hits: keptHits.length },
      agu_triage: triage,
    };
  }

  private async fetchHtmlSource(url: string, timeoutMs: number): Promise<string> {
    const res = await this.executeHttp(url, { timeoutMs });
    this.assertHttpOk(res);
    return res.text || res.body || (typeof res.data === "string" ? res.data : "");
  }

  private async loadIndexedSource(
    cacheKey: string,
    url: string,
    parser: (html: string) => RawJurisSearchResult[],
    timeoutMs: number,
    forceLive: boolean
  ): Promise<RawJurisSearchResult[]> {
    if (!forceLive) {
      const cached = readJurisTtlCache<RawJurisSearchResult[]>("AGU", "index", cacheKey);
      if (cached) return cached.payload;
    }
    const html = await this.fetchHtmlSource(url, timeoutMs);
    const parsed = parser(html);
    await writeJurisTtlCache("AGU", "index", cacheKey, parsed);
    return parsed;
  }

  private scoreAndRankHits(
    allHits: RawJurisSearchResult[],
    queryTerm: string,
    limit: number
  ): RawJurisSearchResult[] {
    const tokens = normalizeText(queryTerm)
      .split(/\s+/)
      .filter((t) => t.length > 2);

    if (tokens.length === 0) return allHits.slice(0, limit);

    const scored: Array<{ hit: RawJurisSearchResult; hits: number }> = [];
    for (const hit of allHits) {
      const hay = normalizeText(
        `${hit.id} ${hit.numero || ""} ${hit.indexacao || ""} ${hit.tese || ""} ${
          hit.rawPayload?.assunto || ""
        } ${hit.rawPayload?.title || ""}`
      );
      let count = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) count++;
      }
      if (count > 0) scored.push({ hit, hits: count });
    }

    scored.sort((a, b) => b.hits - a.hits);
    return scored.slice(0, limit).map((s) => s.hit);
  }

  private async fetchComplementText(url: string, timeoutMs: number): Promise<string | undefined> {
    if (!url || timeoutMs <= 250) return undefined;
    // www.in.gov.br bloqueia fetch HTTP programático via F5 ASM WAF ("Request Rejected")
    if (/^https?:\/\/(?:www\.)?in\.gov\.br\b/i.test(url)) return undefined;

    const startedAt = Date.now();
    try {
      const resp = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36 DocGov-Engine/1.7.8",
          Accept: "application/pdf,text/html,text/plain,*/*",
        },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "follow",
        // @ts-ignore
        tls: { rejectUnauthorized: false },
      });
      if (!resp.ok) return undefined;

      const ct = (resp.headers.get("content-type") || "").toLowerCase();
      const buf = Buffer.from(await resp.arrayBuffer());
      notifyJurisHttpObserver({
        url, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
        requestBytes: 0, responseBytes: buf.length, contentType: ct || undefined,
        transport: "direct_fetch", ok: resp.ok, error: null,
      }, buf);
      if (ct.includes("application/pdf") || isPdfBuffer(buf)) {
        const extracted = await extractPdfPages(buf, {
          skipPageInspection: true,
          skipImageExtraction: true,
        });
        const joined = (extracted.lines || []).map((l) => l.text).join("\n").trim();
        return joined || undefined;
      }

      const txt = buf.toString("utf-8");
      if (/Request Rejected|support ID is:/i.test(txt)) return undefined;
      const clean = cleanHtmlAndNormalize(txt);
      return clean.length > 40 ? clean.slice(0, 12000) : undefined;
    } catch {
      return undefined;
    }
  }

  private async hydrateHitsEagerly(
    hits: RawJurisSearchResult[],
    deadlineMs: number
  ): Promise<void> {
    if (hits.length === 0) return;

    // 1. Grava imediatamente o inteiro teor já disponível nos catálogos/HTML em cache TTL 24h
    await Promise.all(
      hits.map((h) =>
        writeJurisTtlCache("AGU", "fetch", h.id, buildAguFetchPayloadFromHit(h.id, h))
      )
    );

    // 2. Hidratação eager limitada ao top-N de ONs (resolveuid PDF / complemento) com guarda de latência
    const onCandidates = hits
      .filter((h) => h.rawPayload?.species === "ORIENTACAO_NORMATIVA")
      .map((h) => ({
        hit: h,
        targetUrl: String(h.rawPayload?.fundamentacaoUrl || h.rawPayload?.douUrl || ""),
      }))
      .filter((item) => item.targetUrl.length > 0 && !/^https?:\/\/(?:www\.)?in\.gov\.br\b/i.test(item.targetUrl))
      .slice(0, MAX_EAGER_ON_PDFS);

    for (let i = 0; i < onCandidates.length; i += EAGER_CONCURRENCY) {
      const remaining = deadlineMs - Date.now();
      if (remaining <= 350) break;
      const batch = onCandidates.slice(i, i + EAGER_CONCURRENCY);
      const perTimeout = Math.min(PER_PDF_TIMEOUT_MS, Math.max(300, remaining - 150));

      await Promise.all(
        batch.map(async ({ hit, targetUrl }) => {
          try {
            const extra = await this.fetchComplementText(targetUrl, perTimeout);
            if (extra) {
              const updated = buildAguFetchPayloadFromHit(hit.id, hit, extra);
              await writeJurisTtlCache("AGU", "fetch", hit.id, updated);
            }
          } catch {
            // Degradação graciosa: mantém texto base já salvo em cache
          }
        })
      );
    }
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveSearchContext
  ): Promise<RawJurisSearchResult[]> {
    const startMs = Date.now();
    const forceLive = ctx.options?.force_live === true;
    const { cleanQuery } = sanitizeQueryForCourt(query);
    const queryTerm = cleanQuery || query;
    const urls = this.getSourceUrls();
    const searchTimeout = Math.min(ctx.timeoutMs, this.maxAllowedTimeoutMs);

    const settled = await Promise.allSettled([
      this.fetchHtmlSource(urls.onsUrl, searchTimeout).then((html) =>
        parseAguOnsHtml(html, urls.onsUrl)
      ),
      this.fetchHtmlSource(urls.sumulaUrl, searchTimeout).then((html) =>
        parseAguSumulasHtml(html)
      ),
      this.loadIndexedSource(
        "siscon_vinculantes",
        urls.sisconUrl,
        parseAguSisconVinculantesHtml,
        searchTimeout,
        forceLive
      ),
      this.loadIndexedSource(
        "cgu_referenciais",
        urls.referenciaisUrl,
        parseAguReferenciaisHtml,
        searchTimeout,
        forceLive
      ),
    ]);

    const combined: RawJurisSearchResult[] = [];
    let firstError: any = null;
    let okCount = 0;
    for (const s of settled) {
      if (s.status === "fulfilled") {
        okCount++;
        combined.push(...s.value);
      } else if (!firstError) {
        firstError = s.reason;
      }
    }

    if (okCount === 0) {
      throw firstError || new Error("Todas as fontes oficiais da AGU falharam.");
    }

    const topHits = this.scoreAndRankHits(combined, queryTerm, limit);
    const totalBudget = Math.min(this.maxAllowedTimeoutMs, ctx.timeoutMs + 3500);
    await this.hydrateHitsEagerly(topHits, startMs + totalBudget);
    return topHits;
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    if (/999999/.test(idOrRef)) return null;
    const norm = normalizeAguIdOrAlias(idOrRef);

    // Evita múltiplas idas ao portal no mesmo turno se já hidratado em cache TTL 24h
    if (!ctx.forceLive) {
      for (const key of [norm.canonicalId, idOrRef.trim()]) {
        const cached = readJurisTtlCache<RawJurisFetchResult>("AGU", "fetch", key);
        if (cached) {
          return {
            ...cached.payload,
            id: idOrRef,
            source: "LIVE",
            cache_hit: true,
            fetched_at: new Date(cached.fetched_at).toISOString(),
          };
        }
      }
    }

    const urls = this.getSourceUrls();
    const matchByRef = (items: RawJurisSearchResult[]): RawJurisSearchResult | undefined => {
      const targetNorm = norm.canonicalId.toUpperCase();
      return items.find((h) => {
        if (h.id.toUpperCase() === targetNorm) return true;
        if (norm.numero && h.numero === norm.numero && (!norm.ano || h.ano === norm.ano)) {
          return true;
        }
        if (norm.code && h.id.toUpperCase().endsWith(`-${norm.code}`)) return true;
        return false;
      });
    };

    if (norm.species === "ORIENTACAO_NORMATIVA") {
      const html = await this.fetchHtmlSource(urls.onsUrl, ctx.timeoutMs);
      const hit = matchByRef(parseAguOnsHtml(html, urls.onsUrl));
      if (!hit) return null;
      const targetUrl = String(hit.rawPayload?.fundamentacaoUrl || hit.rawPayload?.douUrl || "");
      const extra = targetUrl
        ? await this.fetchComplementText(targetUrl, Math.min(PER_PDF_TIMEOUT_MS, ctx.timeoutMs))
        : undefined;
      return buildAguFetchPayloadFromHit(idOrRef, hit, extra);
    }

    if (norm.species === "SUMULA_AGU") {
      const html = await this.fetchHtmlSource(urls.sumulaUrl, ctx.timeoutMs);
      const hit = matchByRef(parseAguSumulasHtml(html));
      return hit ? buildAguFetchPayloadFromHit(idOrRef, hit) : null;
    }

    if (norm.species === "PARECER_ART40") {
      const items = await this.loadIndexedSource(
        "siscon_vinculantes",
        urls.sisconUrl,
        parseAguSisconVinculantesHtml,
        ctx.timeoutMs,
        ctx.forceLive
      );
      const hit = matchByRef(items);
      return hit ? buildAguFetchPayloadFromHit(idOrRef, hit) : null;
    }

    if (norm.species === "PARECER_REFERENCIAL") {
      const items = await this.loadIndexedSource(
        "cgu_referenciais",
        urls.referenciaisUrl,
        parseAguReferenciaisHtml,
        ctx.timeoutMs,
        ctx.forceLive
      );
      const hit = matchByRef(items);
      return hit ? buildAguFetchPayloadFromHit(idOrRef, hit) : null;
    }

    return null;
  }

  protected mapMockHitToResult(h: any): RawJurisSearchResult {
    const tese = h.tese || h.enunciado || h.ementa || "";
    const dispositivo = h.dispositivo || h.conclusao || tese;
    const rawAno = h.ano !== undefined && h.ano !== null ? Number(h.ano) : undefined;
    const ano = rawAno !== undefined && Number.isFinite(rawAno) ? rawAno : undefined;
    const dataSessao = h.dataSessao || h.data || (ano !== undefined ? String(ano) : undefined);

    return {
      id:
        h.id ||
        `ON-AGU-${h.numero || "S/N"}${ano !== undefined ? `-${ano}` : ""}`,
      court: "AGU",
      colegiado: h.colegiado || "Advogado-Geral da União",
      numero: String(h.numero || "S/N"),
      ...(ano !== undefined ? { ano } : {}),
      processo: h.processo || "N/A",
      relator: h.relator || "Consultoria-Geral da União",
      ...(dataSessao !== undefined ? { dataSessao } : {}),
      entidade: h.entidade || "NAO_INFORMADA",
      indexacao: Array.isArray(h.indexacao)
        ? h.indexacao.join("; ")
        : h.indexacao || "AGU",
      tese,
      dispositivo,
      rawPayload: h,
    };
  }
}
