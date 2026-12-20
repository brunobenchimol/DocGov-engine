// ============================================================================
// Provedor Jurisdicional — TCE-PA (Tribunal de Contas do Estado do Pará)
// docgov-engine v1.7.16 — Live-First Joomla com_finder + PDF unpdf + tc_triage
// ============================================================================

import type {
  CourtDiagnostic,
  RawJurisFetchResult,
  RawJurisSearchResult,
  SearchJurisOptions,
  TcTriageResult,
} from "../types.ts";
import { PORTAL_USER_AGENT } from "../../../config/user_agents.ts";
import {
  executeLegacyHttp1Request,
  notifyJurisHttpObserver,
  sanitizeQueryForCourt,
  type JurisHttpResponse,
} from "./http_client.ts";
import { BaseJurisdictionProvider, type LiveFetchContext } from "./base_provider.ts";
import { readJurisTtlCache, writeJurisTtlCache } from "./juris_ttl_cache.ts";
import { triageTcPrecedents, type TcTriageMode } from "../tc_precedent_triage.ts";
import { extractPdfPages, isPdfBuffer } from "../../../utils/pdf.ts";
import {
  isAllowedTcePaUrl,
  isTcePaF5ShapeBlocked,
  isTcePaNewsUrl,
  matchesStructuredTcePaTitle,
  parseTcePaArticleHtml,
  parseTcePaComFinderHtml,
  parseTcePaStructuredId,
  type TcePaIndexEntry,
} from "./tce_pa_parser.ts";

const DEFAULT_TCE_PA_PDF_BUDGET_MS = 8_000;

function resolveTcePaPdfBudgetMs(ctxTimeoutMs: number): number {
  const envRaw = Number(process.env.DOCGOV_TCE_PA_PDF_TIMEOUT_MS);
  const configured = Number.isFinite(envRaw) && envRaw > 0 ? envRaw : DEFAULT_TCE_PA_PDF_BUDGET_MS;
  return Math.max(500, Math.min(configured, Math.max(ctxTimeoutMs - 300, 500)));
}

type TcePaPdfResult =
  | { kind: "ok"; text: string }
  | { kind: "not_found" }
  | { kind: "failed"; reason: string };

async function extractTcePaPdfFromUrl(
  pdfUrl: string,
  budgetMs: number
): Promise<TcePaPdfResult> {
  const startedAt = Date.now();
  let resp: Response;
  try {
    resp = await fetch(pdfUrl, {
      method: "GET",
      signal: AbortSignal.timeout(budgetMs),
      headers: {
        "User-Agent": PORTAL_USER_AGENT,
        Accept: "application/pdf,*/*",
      },
      // @ts-ignore — Bun TLS option
      tls: { rejectUnauthorized: false },
    });
  } catch (err: any) {
    return { kind: "failed", reason: err?.message || String(err) };
  }

  if (resp.status === 404 || resp.status === 410) return { kind: "not_found" };
  if (resp.status >= 500) return { kind: "failed", reason: `HTTP ${resp.status}` };
  if (!resp.ok) return { kind: "not_found" };

  const buf = Buffer.from(await resp.arrayBuffer());
  notifyJurisHttpObserver({
    url: pdfUrl, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
    requestBytes: 0, responseBytes: buf.length, contentType: resp.headers.get("content-type") || undefined,
    transport: "direct_fetch", ok: resp.ok, error: resp.ok ? null : `HTTP ${resp.status}`,
  });
  if (!isPdfBuffer(buf)) return { kind: "not_found" };

  const remainingMs = Math.max(250, budgetMs - (Date.now() - startedAt));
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
    if (!extracted) return { kind: "failed", reason: `timeout PDF (${remainingMs}ms)` };
    const text = extracted.pages
      .map((p) => p.lines.map((l) => l.text).join("\n"))
      .filter((s) => s.length > 0)
      .join("\n\n")
      .trim();
    return text ? { kind: "ok", text } : { kind: "failed", reason: "PDF sem texto extraível" };
  } catch (err: any) {
    return { kind: "failed", reason: err?.message || String(err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class TcePaProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TCE-PA";
  public readonly tier = "STATE" as const;
  public readonly uf = "PA";
  public readonly defaultFederal = false;
  public readonly envOverrideKey = "DOCGOV_TCE_PA_BASE_URL";
  protected readonly mockEnvKeys = ["DOCGOV_JURIS_TCE_PA_URL"];
  protected readonly baseUrlEnvKeys = ["DOCGOV_TCE_PA_BASE_URL"];
  protected readonly mockFetchStyle = "path" as const;
  protected readonly notFoundStyle = "null" as const;
  protected override readonly defaultLiveTimeoutMs = 6_000;
  protected override readonly defaultFetchTimeoutMs = 7_000;
  protected override readonly searchTimeoutMs = 9_000;
  protected override readonly fetchTimeoutMs = 12_000;
  public readonly liveSmokeQuery = "resolução licitação | acórdão pregão";

  public readonly idPatterns = [
    /\bTCE[-_\s]?PA[-_\s]+(?:DOC|ACORDAO|RESOLUCAO|SUMULA|PREJULGADO|CONSULTA|ATO)[-_.\s]+[\w.-]+\b/i,
    /(?:https?:\/\/)?(?:www\.)?tcepa\.tc\.br\/\S*/i,
    /\bTCE[-_\s]?PA\b/i,
    /\bTCEPA\b/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://www.tcepa.tc.br";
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
    const legacy = await super.searchWithDiagnostic(query, options);
    if (mode === "raw") return legacy;
    const { keptHits, triage } = triageTcPrecedents(legacy.hits, query, mode, this.courtId);
    return {
      hits: keptHits,
      diagnostic: { ...legacy.diagnostic, hits: keptHits.length },
      tc_triage: triage,
    };
  }

  private async fetchWithLegacyFallback(url: string, timeoutMs: number): Promise<JurisHttpResponse> {
    const res = await this.executeHttp(url, { timeoutMs });
    if (res.status === 0 && url.startsWith("https://")) {
      return executeLegacyHttp1Request(url, { timeoutMs });
    }
    return res;
  }

  private async queryComFinder(
    queryTerm: string,
    limit: number,
    timeoutMs: number
  ): Promise<{ hits: RawJurisSearchResult[]; indexEntries: TcePaIndexEntry[] }> {
    const baseUrl = this.getBaseUrl().replace(/\/+$/, "");
    const searchUrl = `${baseUrl}/pesquisa?q=${encodeURIComponent(queryTerm)}`;
    const res = await this.fetchWithLegacyFallback(searchUrl, timeoutMs);

    if (!res.ok) {
      throw new Error(`TCE-PA HTTP ${res.status}: ${res.error || "Falha no com_finder"}`);
    }
    const html = res.text || res.body || "";
    if (isTcePaF5ShapeBlocked(html, "search")) {
      throw new Error("TCE-PA bloqueio F5 Shape (/TSPD/) sem conteúdo na busca");
    }

    const parsed = parseTcePaComFinderHtml(html, baseUrl, limit);
    for (const entry of parsed.indexEntries) {
      await writeJurisTtlCache(this.courtId, "index", entry.id, entry);
    }
    return parsed;
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveFetchContext
  ): Promise<RawJurisSearchResult[]> {
    const { cleanQuery, shortQuery } = sanitizeQueryForCourt(query);
    const queryTerm = (shortQuery || cleanQuery || query).slice(0, 80);
    const parsed = await this.queryComFinder(queryTerm, limit, ctx.timeoutMs);
    return parsed.hits;
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const baseUrl = this.getBaseUrl().replace(/\/+$/, "");
    const trimmed = String(idOrRef || "").trim();
    if (!trimmed) return null;

    let targetUrl = "";
    let meta: TcePaIndexEntry | undefined;
    let resolvedId = trimmed;

    if (/^https?:\/\//i.test(trimmed)) {
      if (!isAllowedTcePaUrl(trimmed, baseUrl)) return null;
      targetUrl = trimmed;
    } else {
      const normalizedKey = trimmed.toUpperCase();
      const cached = readJurisTtlCache<TcePaIndexEntry>(this.courtId, "index", normalizedKey);
      const cachedPayload = cached?.payload;
      if (cachedPayload?.url && isAllowedTcePaUrl(cachedPayload.url, baseUrl)) {
        targetUrl = cachedPayload.url;
        meta = cachedPayload;
        resolvedId = cachedPayload.id;
      } else {
        const structured = parseTcePaStructuredId(trimmed);
        const searchTerm = structured
          ? `${structured.especie === "ATO" ? "Ato Normativo" : structured.especie} ${structured.numero}${structured.ano ? `/${structured.ano}` : ""}`
          : trimmed.replace(/^TCE-PA-DOC-/i, "").replace(/[-_]+/g, " ");
        const { indexEntries } = await this.queryComFinder(searchTerm, 12, ctx.timeoutMs);

        let matched: TcePaIndexEntry | undefined;
        if (structured) {
          matched = indexEntries.find(
            (e) => !e.isNews && !isTcePaNewsUrl(e.url) && matchesStructuredTcePaTitle(e.title, structured)
          );
        } else {
          matched = indexEntries.find((e) => e.id.toUpperCase() === normalizedKey);
        }
        if (!matched || !isAllowedTcePaUrl(matched.url, baseUrl)) return null;
        targetUrl = matched.url;
        meta = matched;
        resolvedId = matched.id;
      }
    }

    const pdfBudgetMs = resolveTcePaPdfBudgetMs(ctx.timeoutMs);
    if (/\.pdf(?:$|\?)/i.test(targetUrl)) {
      const pdfRes = await extractTcePaPdfFromUrl(targetUrl, pdfBudgetMs);
      if (pdfRes.kind === "not_found") return null;
      if (pdfRes.kind === "failed") {
        throw new Error(`TCE-PA PDF indisponível (${pdfRes.reason})`);
      }
      return {
        id: resolvedId,
        court: "TCE-PA",
        exists: true,
        rawTextOrJson: {
          tribunal: "TCE-PA",
          colegiado: "Tribunal Pleno",
          especie: meta?.especie || "Documento PDF",
          numero: meta?.numero || resolvedId,
          relator: "NAO_INFORMADO",
          ...(meta?.ano ? { ano: meta.ano } : {}),
          ...(meta?.date ? { dataSessao: meta.date } : {}),
          entidade: "NAO_INFORMADA",
          indexacao: [meta?.especie || "DOCUMENTO", "TCE-PA"],
          enunciado: meta?.title ? `${meta.title}\n\n${pdfRes.text.slice(0, 600)}` : pdfRes.text.slice(0, 800),
          tese: pdfRes.text.slice(0, 600),
          voto: pdfRes.text,
          fonteOficialUrl: targetUrl,
          pdfExtracted: true,
          inteiroTeorTexto: pdfRes.text,
          rawText: pdfRes.text,
        },
        source: "LIVE",
      };
    }

    const res = await this.fetchWithLegacyFallback(targetUrl, ctx.timeoutMs);
    if (res.status === 404 || res.status === 410) return null;
    if (!res.ok) {
      throw new Error(`TCE-PA HTTP ${res.status}: ${res.error || "Falha no fetch"}`);
    }

    const html = res.text || res.body || "";
    if (isTcePaF5ShapeBlocked(html, "fetch")) {
      throw new Error("TCE-PA bloqueio F5 Shape (/TSPD/) sem conteúdo no documento");
    }

    const article = parseTcePaArticleHtml(html, targetUrl, baseUrl);
    let finalText = article.bodyText;
    let pdfExtracted = false;

    if (article.embeddedPdfUrl && finalText.length < 500) {
      const embeddedPdf = await extractTcePaPdfFromUrl(article.embeddedPdfUrl, pdfBudgetMs);
      if (embeddedPdf.kind === "ok") {
        finalText = [article.bodyText, embeddedPdf.text].filter(Boolean).join("\n\n");
        pdfExtracted = true;
      }
    }

    if (!pdfExtracted && finalText.length < 80) return null;

    const title = article.title || meta?.title || resolvedId;
    const dataSessao = article.date || meta?.date;
    const ano = meta?.ano ?? (dataSessao ? parseInt(dataSessao.slice(0, 4), 10) : undefined);

    return {
      id: resolvedId,
      court: "TCE-PA",
      exists: true,
      rawTextOrJson: {
        tribunal: "TCE-PA",
        colegiado: meta?.isNews ? "NAO_INFORMADO" : "Tribunal Pleno",
        especie: meta?.especie || "Documento",
        numero: meta?.numero || resolvedId,
        relator: "NAO_INFORMADO",
        ...(ano !== undefined ? { ano } : {}),
        ...(dataSessao ? { dataSessao } : {}),
        entidade: "NAO_INFORMADA",
        indexacao: [meta?.especie || "PORTAL", "TCE-PA"],
        enunciado: title,
        tese: finalText.slice(0, 600),
        voto: finalText,
        fonteOficialUrl: targetUrl,
        ...(article.embeddedPdfUrl ? { pdfUrl: article.embeddedPdfUrl } : {}),
        pdfExtracted,
        inteiroTeorTexto: finalText,
        rawText: finalText,
      },
      source: "LIVE",
    };
  }

  protected mapMockHitToResult(hit: any): RawJurisSearchResult {
    return {
      id: hit.id || hit.identificador || `TCE-PA-${hit.numero || "0"}`,
      court: "TCE-PA",
      colegiado: hit.colegiado || "Tribunal Pleno",
      numero: hit.numero || hit.processo || hit.id,
      ano: hit.ano,
      processo: hit.processo || hit.url || hit.numero,
      relator: hit.relator || "TCE-PA",
      dataSessao: hit.dataSessao || hit.data_sessao,
      entidade: hit.entidade || "NAO_INFORMADA",
      indexacao: hit.indexacao || "TCE-PA",
      tese: hit.tese || hit.enunciado || hit.ementa || "",
      dispositivo: hit.dispositivo || hit.outcome_summary || "",
      rawPayload: hit,
    };
  }
}
