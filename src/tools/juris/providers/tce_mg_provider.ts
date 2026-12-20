// ============================================================================
// Provedor Jurisdicional — TCE-MG (Tribunal de Contas do Estado de Minas Gerais)
// docgov-engine v1.7.16 — Detalhes Live + Degradação Honesta reCAPTCHA v2
// ============================================================================

import type {
  CourtDiagnostic,
  FetchProviderOptions,
  RawJurisFetchResult,
  RawJurisSearchResult,
  SearchJurisOptions,
  TcTriageResult,
} from "../types.ts";
import { PORTAL_USER_AGENT } from "../../../config/user_agents.ts";
import { notifyJurisHttpObserver, sanitizeQueryForCourt } from "./http_client.ts";
import { BaseJurisdictionProvider, type LiveFetchContext } from "./base_provider.ts";
import { readJurisTtlCache, writeJurisTtlCache } from "./juris_ttl_cache.ts";
import { triageTcPrecedents, type TcTriageMode } from "../tc_precedent_triage.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { extractPdfPages, isPdfBuffer } from "../../../utils/pdf.ts";
import {
  extractTceMgPdfStructuredFields,
  extractTceMgProcId,
  isTceMgPlaceholderEmenta,
  isTceMgRecaptchaOrBlocked,
  parseTceMgDetalhesHtml,
  parseTceMgSearchHtml,
  stripTceMgPlaceholderFromBody,
  type TceMgPdfStructuredFields,
} from "./tce_mg_parser.ts";

export const TCE_MG_RECAPTCHA_WARNING =
  "TCE-MG(search_blocked_recaptcha: use fetch_juris TCE-MG-<procId> ou consulta manual)";

const DEFAULT_TCE_MG_ARQ_BUDGET_MS = 5_500;

function resolveArqSubBudgetMs(remainingMs: number): number {
  const envRaw = Number(process.env.DOCGOV_TCE_MG_ARQ_TIMEOUT_MS);
  const configured = Number.isFinite(envRaw) && envRaw > 0 ? envRaw : DEFAULT_TCE_MG_ARQ_BUDGET_MS;
  return Math.max(250, Math.min(configured, Math.max(remainingMs, 250)));
}

async function tryDownloadArquivoInteiroTeor(
  baseUrl: string,
  arquivoRef: string,
  budgetMs: number
): Promise<{ text: string; isPdf: boolean } | null> {
  const startedAt = Date.now();
  const arqUrl = /^https?:\/\//i.test(arquivoRef)
    ? arquivoRef
    : `${baseUrl}/Home/BaixarArquivoArq?arquivo=${encodeURIComponent(arquivoRef)}`;

  try {
    const parsed = new URL(arqUrl);
    const baseHost = new URL(baseUrl).hostname.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    if (host !== baseHost && host !== "tcjuris.tce.mg.gov.br" && !host.endsWith(".tce.mg.gov.br")) {
      return null;
    }
  } catch {
    return null;
  }

  let resp: Response;
  try {
    resp = await fetch(arqUrl, {
      method: "GET",
      signal: AbortSignal.timeout(budgetMs),
      headers: {
        "User-Agent": PORTAL_USER_AGENT,
        Accept: "application/pdf,text/html,*/*",
      },
      // @ts-ignore — Bun TLS option
      tls: { rejectUnauthorized: false },
    });
  } catch {
    return null;
  }

  if (!resp.ok) return null;

  try {
    const buf = Buffer.from(await resp.arrayBuffer());
    notifyJurisHttpObserver({
      url: arqUrl, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
      requestBytes: 0, responseBytes: buf.length, contentType: resp.headers.get("content-type") || undefined,
      transport: "direct_fetch", ok: resp.ok, error: null,
    }, buf);
    if (isPdfBuffer(buf)) {
      const remainingMs = Math.max(200, budgetMs - (Date.now() - startedAt));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), remainingMs);
      });
      try {
        const extracted = await Promise.race([
          extractPdfPages(buf, {
            skipPageInspection: true,
            skipImageExtraction: true,
            skipForensicMeta: true,
          }),
          deadline,
        ]);
        if (!extracted) return null;
        const text = extracted.pages
          .map((p) => p.lines.map((l) => l.text).join("\n"))
          .filter((s) => s.length > 0)
          .join("\n\n")
          .trim();
        return text.length >= 40 ? { text, isPdf: true } : null;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    const htmlText = cleanHtmlAndNormalize(buf.toString("utf-8"));
    return htmlText.length >= 80 ? { text: htmlText, isPdf: false } : null;
  } catch {
    return null;
  }
}

export class TceMgProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TCE-MG";
  public readonly tier = "STATE" as const;
  public readonly uf = "MG";
  public readonly defaultFederal = false;
  public readonly envOverrideKey = "DOCGOV_JURIS_TCEMG_URL";
  protected readonly mockEnvKeys = ["DOCGOV_JURIS_TCEMG_URL"];
  protected readonly baseUrlEnvKeys = ["DOCGOV_TCE_MG_BASE_URL"];
  protected readonly mockFetchStyle = "query" as const;
  protected readonly notFoundStyle = "exists_false" as const;
  protected override readonly defaultLiveTimeoutMs = 4_500;
  protected override readonly defaultFetchTimeoutMs = 12_000;
  protected override readonly searchTimeoutMs = 8_000;
  protected override readonly fetchTimeoutMs = 15_000;
  public readonly liveSmokeQuery = "licitação parcelamento do objeto | consulta adesão ata";

  // Circuito próprio do fetch desacoplado do circuito de search (reCAPTCHA ou 503 no /Home/Busca nunca bloqueia /Home/Detalhes)
  private fetchCircuitOpenedUntil = 0;

  public readonly idPatterns = [
    /\b(?:SUMULA[-_]TCEMG|TCE[-_]?MG[-_]SUMULA|SUMULA[-_]TCE[-_]?MG)[-_]\d{1,3}\b/i,
    /\bS[UÚ]MULA[-_]?\s*(?:N[Oº°]\s*)?\d{1,3}\s*(?:DO\s*)?(?:TCE[-_]?MG|TCEMG)\b/i,
    /\bCONSULTA[-_]?(?:N[Oº°]\s*)?\d{5,7}\b/i,
    /\b(?:CONSULTA[-_]TCEMG|TCE[-_]?MG[-_]CONSULTA)[-_]\d{4,7}\b/i,
    /\b(?:TCE[-_]?MG|TCEMG)[-_](?:ACORDAO|PROC|PROCESSO|CONSULTA|DELIBERACAO|SUMULA)[-_][\w/-]+\b/i,
    /\b(?:TCE[-_]?MG|TCEMG)[-_]\d{4,9}\b/i,
    /tcjuris\.tce\.mg\.gov\.br\/Home\/Detalhes\/\d{4,9}/i,
    /\bTCE[-_]?MG\b/i,
    /\bTCEMG\b/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://tcjuris.tce.mg.gov.br";
  }

  public override resetCircuit(): void {
    super.resetCircuit();
    this.fetchCircuitOpenedUntil = 0;
  }

  private isFetchCircuitOpen(): boolean {
    if (this.isMockMode()) return false;
    return Date.now() < this.fetchCircuitOpenedUntil;
  }

  private openFetchCircuit(): void {
    if (this.isMockMode()) return;
    this.fetchCircuitOpenedUntil = Date.now() + this.circuitTtlMs;
  }

  public override async searchWithDiagnostic(
    query: string,
    options?: Partial<SearchJurisOptions>
  ): Promise<{
    hits: RawJurisSearchResult[];
    diagnostic: CourtDiagnostic;
    tc_triage?: TcTriageResult;
  }> {
    const mode: TcTriageMode =
      options?.triage_mode === "raw" || options?.triage_mode === "compare"
        ? options.triage_mode
        : "triaged";

    if (this.isMockMode()) {
      const legacy = await super.searchWithDiagnostic(query, options);
      if (mode === "raw") return legacy;
      const { keptHits, triage } = triageTcPrecedents(legacy.hits, query, mode, this.courtId);
      return {
        hits: keptHits,
        diagnostic: { ...legacy.diagnostic, hits: keptHits.length },
        tc_triage: triage,
      };
    }

    const startMs = Date.now();
    const limit = options?.limit ?? 10;
    const forceLive = options?.force_live === true;
    const cacheKey = `${query}|${limit}`;

    if (!forceLive && this.isCircuitOpen()) {
      const cached = this.readSearchTtlCacheWithFallback(query, limit);
      if (cached) {
        const hits = cached.payload.slice(0, limit).map((h) => ({ ...h, origin: "LIVE" as const }));
        const baseDiag = this.buildDiagnostic(
          "ok",
          hits.length,
          startMs,
          null,
          "CIRCUIT_OPEN_FALLBACK",
          "circuit_open",
          true,
          new Date(cached.fetched_at).toISOString()
        );
        if (mode === "raw") return { hits, diagnostic: baseDiag };
        const { keptHits, triage } = triageTcPrecedents(hits, query, mode, this.courtId);
        return { hits: keptHits, diagnostic: { ...baseDiag, hits: keptHits.length }, tc_triage: triage };
      }
      return {
        hits: [],
        diagnostic: this.buildDiagnostic("error", 0, startMs, "circuit_open", "LIVE_FAILED", "circuit_open"),
      };
    }

    const { searchTimeoutMs } = this.getTimeoutConfig();
    const timeoutMs = forceLive ? Math.max(this.forceLiveTimeoutMs, searchTimeoutMs) : searchTimeoutMs;
    const { cleanQuery, shortQuery } = sanitizeQueryForCourt(query);
    const queryTerm = shortQuery || cleanQuery || query;
    const baseUrl = this.getBaseUrl();
    const url = `${baseUrl}/Home/Busca`;

    const res = await this.executeHttp(url, {
      method: "POST",
      timeoutMs,
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
      body: `txtAssunto=${encodeURIComponent(queryTerm)}&page=1`,
    });

    // Degradação controlada não-fatal por reCAPTCHA v2 (ZERO bypass, SEM openCircuit)
    if (isTceMgRecaptchaOrBlocked(res.status, res.text || "")) {
      const diagnostic: CourtDiagnostic = {
        ...this.buildDiagnostic("ok", 0, startMs, null, "LIVE", null),
        coverage_warning: TCE_MG_RECAPTCHA_WARNING,
      };
      if (mode === "raw") {
        return { hits: [], diagnostic };
      }
      const { triage } = triageTcPrecedents([], query, mode, this.courtId);
      const recaptchaNote =
        `${triage.scope_note} Busca pública do TCJuris exige reCAPTCHA v2 (sem bypass); utilize fetch_juris("TCE-MG-<procId>") ou consulta manual.`;
      return {
        hits: [],
        diagnostic,
        tc_triage: { ...triage, scope_note: recaptchaNote },
      };
    }

    if (!res.ok) {
      const liveError = `TCE-MG HTTP ${res.status}: ${res.error || "Falha na consulta"}`;
      if (!options?.deferCircuitBreaker) {
        this.openCircuit();
      }
      if (!forceLive) {
        const cached = this.readSearchTtlCacheWithFallback(query, limit);
        if (cached) {
          const hits = cached.payload.slice(0, limit).map((h) => ({ ...h, origin: "LIVE" as const }));
          const diag = this.buildDiagnostic(
            "ok",
            hits.length,
            startMs,
            null,
            "CACHE_TTL_FALLBACK",
            liveError,
            true,
            new Date(cached.fetched_at).toISOString()
          );
          if (mode === "raw") return { hits, diagnostic: diag };
          const { keptHits, triage } = triageTcPrecedents(hits, query, mode, this.courtId);
          return { hits: keptHits, diagnostic: { ...diag, hits: keptHits.length }, tc_triage: triage };
        }
      }
      return {
        hits: [],
        diagnostic: this.buildDiagnostic("error", 0, startMs, liveError, "LIVE_FAILED", liveError),
      };
    }

    const parsedHits = parseTceMgSearchHtml(res.text || "", limit).map((item) => ({
      ...item,
      origin: "LIVE" as const,
    }));
    await writeJurisTtlCache(this.courtId, "search", cacheKey, parsedHits);
    const diag = this.buildDiagnostic("ok", parsedHits.length, startMs, null, "LIVE", null);
    if (mode === "raw") return { hits: parsedHits, diagnostic: diag };
    const { keptHits, triage } = triageTcPrecedents(parsedHits, query, mode, this.courtId);
    return { hits: keptHits, diagnostic: { ...diag, hits: keptHits.length }, tc_triage: triage };
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveFetchContext
  ): Promise<RawJurisSearchResult[]> {
    const { cleanQuery, shortQuery } = sanitizeQueryForCourt(query);
    const queryTerm = shortQuery || cleanQuery || query;
    const url = `${this.getBaseUrl()}/Home/Busca`;
    const res = await this.executeHttp(url, {
      method: "POST",
      timeoutMs: ctx.timeoutMs,
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
      body: `txtAssunto=${encodeURIComponent(queryTerm)}&page=1`,
    });
    if (isTceMgRecaptchaOrBlocked(res.status, res.text || "")) return [];
    if (!res.ok) throw new Error(`TCE-MG HTTP ${res.status}: ${res.error || "Falha na consulta"}`);
    return parseTceMgSearchHtml(res.text || "", limit);
  }

  public override async fetch(
    idOrRef: string,
    options?: FetchProviderOptions
  ): Promise<RawJurisFetchResult | null> {
    if (this.isMockMode()) {
      return super.fetch(idOrRef, options);
    }

    const forceLive = options?.force_live === true;
    if (!forceLive && this.isFetchCircuitOpen()) {
      const cached = readJurisTtlCache<RawJurisFetchResult>(this.courtId, "fetch", idOrRef);
      if (cached) {
        return {
          ...cached.payload,
          source: "LIVE",
          cache_hit: true,
          fetched_at: new Date(cached.fetched_at).toISOString(),
        };
      }
      throw new Error(
        `[LIVE_UNAVAILABLE] Circuito de fetch aberto e sem cache TTL 24h válido para '${idOrRef}' em ${this.courtId}`
      );
    }

    const { fetchTimeoutMs } = this.getTimeoutConfig();
    const timeoutMs = forceLive ? Math.max(this.forceLiveTimeoutMs, fetchTimeoutMs) : fetchTimeoutMs;
    try {
      const liveRes = await this.executeLiveFetch(idOrRef, { timeoutMs, forceLive, options });
      this.fetchCircuitOpenedUntil = 0;
      if (liveRes && liveRes.exists) {
        const normalized: RawJurisFetchResult = { ...liveRes, source: "LIVE" };
        await writeJurisTtlCache(this.courtId, "fetch", idOrRef, normalized);
        return normalized;
      }
      return { id: idOrRef, court: this.courtId, exists: false, rawTextOrJson: null, source: "LIVE" };
    } catch (err: any) {
      const liveError = err?.message || String(err);
      this.openFetchCircuit();
      if (!forceLive) {
        const cached = readJurisTtlCache<RawJurisFetchResult>(this.courtId, "fetch", idOrRef);
        if (cached) {
          return {
            ...cached.payload,
            source: "LIVE",
            cache_hit: true,
            fetched_at: new Date(cached.fetched_at).toISOString(),
          };
        }
      }
      throw new Error(
        `[LIVE_UNAVAILABLE] Falha ao consultar '${idOrRef}' em ${this.courtId}${
          forceLive ? " com force_live=true" : " sem cache TTL 24h válido"
        }: ${liveError}`
      );
    }
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const procId = extractTceMgProcId(idOrRef);
    if (!procId) return null;

    const startedAt = Date.now();
    const baseUrl = this.getBaseUrl();
    const detalhesUrl = `${baseUrl}/Home/Detalhes/${procId}`;
    const res = await this.executeHttp(detalhesUrl, { timeoutMs: ctx.timeoutMs });

    if (res.status === 404 || res.status === 410) return null;
    if (!res.ok) {
      throw new Error(`TCE-MG HTTP ${res.status}: ${res.error || "Falha no Detalhes"}`);
    }

    const details = parseTceMgDetalhesHtml(res.text || "", procId, detalhesUrl);
    if (!details) return null;

    let fullText = details.bodyText;
    let arquivoExtracted = false;
    let arquivoIsPdf = false;
    let pdfFields: TceMgPdfStructuredFields = {};
    const elapsed = Date.now() - startedAt;
    const remainingBudget = ctx.timeoutMs - elapsed - 400;

    if (details.arquivoRef && remainingBudget >= 300) {
      const subBudgetMs = resolveArqSubBudgetMs(remainingBudget);
      const arq = await tryDownloadArquivoInteiroTeor(baseUrl, details.arquivoRef, subBudgetMs);
      if (arq) {
        arquivoExtracted = true;
        arquivoIsPdf = arq.isPdf;
        if (isTceMgPlaceholderEmenta(details.ementa)) {
          pdfFields = extractTceMgPdfStructuredFields(arq.text);
        }
        const baseBody = pdfFields.ementa ? stripTceMgPlaceholderFromBody(details.bodyText) : details.bodyText;
        fullText = `${baseBody}\n\nINTEIRO TEOR (${arq.isPdf ? "PDF" : "HTML"}):\n${arq.text}`;
      }
    }

    const ementaFinal = pdfFields.ementa || details.ementa;
    const decisaoFinal = pdfFields.dispositivo || details.decisao;
    const dataFinal = pdfFields.dataSessao || details.dataSessao;
    const anoFinal = pdfFields.ano ?? details.ano;
    const colegiadoFinal = pdfFields.colegiado || details.colegiado;
    const entidadeFinal = pdfFields.unidadeJurisdicionada || "NAO_INFORMADA";

    return {
      id: `TCE-MG-${details.procNum}`,
      court: "TCE-MG",
      exists: true,
      rawTextOrJson: {
        tribunal: "TCE-MG",
        colegiado: colegiadoFinal,
        especie: details.natureza || "Processo",
        numero: details.procNum,
        ...(anoFinal !== undefined ? { ano: anoFinal } : {}),
        processo: details.procNum,
        ...(details.relator ? { relator: details.relator } : {}),
        ...(dataFinal ? { dataSessao: dataFinal } : {}),
        unidadeJurisdicionada: entidadeFinal,
        entidade: entidadeFinal,
        indexacao: [details.natureza || "PROCESSO", "TCE-MG"],
        enunciado: ementaFinal,
        tese: ementaFinal,
        voto: fullText,
        dispositivo: decisaoFinal,
        ...(pdfFields.quorum ? { quorum: pdfFields.quorum } : {}),
        fonteOficialUrl: detalhesUrl,
        arquivoExtracted,
        pdfExtracted: arquivoIsPdf,
        inteiroTeorTexto: fullText,
        rawText: fullText,
      },
      source: "LIVE",
    };
  }

  protected mapMockHitToResult(hit: any): RawJurisSearchResult {
    const rawId = hit.id || hit.identificador || `TCE-MG-${hit.numero || "0"}`;
    const isSumula = String(rawId).toUpperCase().includes("SUMULA");
    return {
      id: rawId,
      court: "TCE-MG",
      colegiado: hit.colegiado || "Tribunal Pleno",
      numero: hit.numero || hit.processo || rawId,
      ano: hit.ano,
      processo: hit.processo || hit.numero,
      relator: hit.relator || "Conselheiro Relator",
      dataSessao: hit.dataSessao || hit.data_sessao,
      entidade: hit.entidade || "ORGAO_CONTRATANTE",
      indexacao:
        hit.indexacao || (isSumula ? "SÚMULA TCE-MG" : "JURISPRUDÊNCIA TCE-MG"),
      tese: hit.tese || hit.enunciado || hit.ementa || "",
      dispositivo: hit.dispositivo || hit.outcome_summary || "",
      rawPayload: hit,
    };
  }
}
