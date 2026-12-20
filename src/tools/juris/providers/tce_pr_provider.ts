// ============================================================================
// Conector Oficial do Tribunal de Contas do Estado do Paraná (TCE-PR — Onda 4)
// docgov-engine — providers/tce_pr_provider.ts (ViaJuris Live-First + Visualizar)
// ============================================================================

import type {
  CourtDiagnostic,
  RawJurisFetchResult,
  RawJurisSearchResult,
  SearchJurisOptions,
  TcTriageResult,
} from "../types.ts";
import { PORTAL_USER_AGENT } from "../../../config/user_agents.ts";
import { extractPdfPages, isPdfBuffer } from "../../../utils/pdf.ts";
import { truncateCleanBoundary } from "../anatomical_markdown.ts";
import { triageTcPrecedents, type TcTriageMode } from "../tc_precedent_triage.ts";
import {
  BaseJurisdictionProvider,
  type LiveFetchContext,
  type LiveSearchContext,
} from "./base_provider.ts";
import { notifyJurisHttpObserver, sanitizeQueryForCourt } from "./http_client.ts";
import { readJurisTtlCache, writeJurisTtlCache } from "./juris_ttl_cache.ts";
import {
  parseTcePrFetchRef,
  parseTcePrSearchHtml,
  parseTcePrVisualizarHtml,
  type TcePrFetchTarget,
  type TcePrVisualizarCacheEntry,
} from "./tce_pr_parser.ts";

function doesParsedVisualizarMatchTarget(
  parsed: unknown,
  target: TcePrFetchTarget
): boolean {
  if (!parsed || typeof parsed !== "object") return false;
  const obj = parsed as Record<string, unknown>;
  const gotNum = obj.numero !== undefined ? String(obj.numero).trim() : "";
  const gotAno = obj.ano !== undefined ? String(obj.ano).trim() : "";
  if (target.kind === "ACORDAO") {
    return gotNum === target.numero && (!gotAno || gotAno === target.ano);
  }
  if (target.kind === "PREJULGADO" || target.kind === "SUMULA") {
    return Number(gotNum) === Number(target.numero);
  }
  return true;
}

const DEFAULT_TCE_PR_PDF_BUDGET_MS = 6_000;

function resolveTcePrPdfBudgetMs(ctxTimeoutMs: number): number {
  const envRaw = Number(process.env.DOCGOV_TCE_PR_PDF_TIMEOUT_MS);
  const configured = Number.isFinite(envRaw) && envRaw > 0 ? envRaw : DEFAULT_TCE_PR_PDF_BUDGET_MS;
  return Math.max(500, Math.min(configured, Math.max(ctxTimeoutMs - 300, 500)));
}

function isAllowedTcePrPdfUrl(candidateUrl: string, baseUrl: string): boolean {
  try {
    const parsed = new URL(candidateUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    const baseHost = new URL(baseUrl).hostname.toLowerCase();
    return host === baseHost || host === "tce.pr.gov.br" || host.endsWith(".tce.pr.gov.br");
  } catch {
    return false;
  }
}

async function tryExtractTcePrPdf(
  pdfUrl: string,
  baseUrl: string,
  budgetMs: number
): Promise<string | null> {
  if (!isAllowedTcePrPdfUrl(pdfUrl, baseUrl)) return null;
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
  } catch {
    return null;
  }
  if (!resp.ok) return null;
  const buf = Buffer.from(await resp.arrayBuffer());
  notifyJurisHttpObserver({
    url: pdfUrl, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
    requestBytes: 0, responseBytes: buf.length, contentType: resp.headers.get("content-type") || undefined,
    transport: "direct_fetch", ok: resp.ok, error: null,
  });
  if (!isPdfBuffer(buf)) return null;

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
    if (!extracted) return null;
    const text = extracted.pages
      .map((p) => p.lines.map((l) => l.text).join("\n"))
      .filter((s) => s.length > 0)
      .join("\n\n")
      .trim();
    return text.length >= 40 ? text : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class TcePrProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TCE-PR";
  public readonly tier = "STATE" as const;
  public readonly uf = "PR";
  public readonly defaultFederal = false;
  public readonly envOverrideKey = "DOCGOV_JURIS_TCE_PR_URL";
  protected override readonly mockEnvKeys = [
    "DOCGOV_JURIS_TCE_PR_URL",
    "DOCGOV_JURIS_TCEPR_URL",
  ];
  protected override readonly baseUrlEnvKeys = ["DOCGOV_TCE_PR_BASE_URL"];
  protected override readonly mockFetchStyle = "query" as const;
  protected override readonly notFoundStyle = "exists_false" as const;
  protected override readonly searchTimeoutMs = 22_000;
  protected override readonly fetchTimeoutMs = 10_000;

  public readonly liveSmokeQuery =
    "licitação parcelamento do objeto | prejulgado 25 qualificação econômico-financeira";

  public readonly idPatterns = [
    /viajuris\.tce\.pr\.gov\.br\/Pesquisa\/Visualizar\//i,
    /\b(?:PREJULGADO[-_]?TCEPR|TCE[-_]?PR[-_]PREJULGADO|PREJULGADO[-_]TCE[-_]?PR)[-_]\d{1,4}\b/i,
    /\bPREJULGADO[-_]?\s*(?:N[Oº°.]?\s*)?(\d{1,4})\s*(?:DO\s*)?(?:TCE[-_]?PR|TCEPR)\b/i,
    /\b(?:SUMULA[-_]?TCEPR|TCE[-_]?PR[-_]SUMULA|SUMULA[-_]TCE[-_]?PR)[-_]\d{1,4}\b/i,
    /\bS[UÚ]MULA[-_]?\s*(?:N[Oº°.]?\s*)?(\d{1,4})\s*(?:DO\s*)?(?:TCE[-_]?PR|TCEPR)\b/i,
    /\bCONSULTA[-_]?\s*(?:N[Oº°.]?\s*)?(\d{3,7})[-_/]?(\d{2,4})?\s*(?:DO\s*)?(?:TCE[-_]?PR|TCEPR)\b/i,
    /\b(?:TCE[-_]?PR|TCEPR)[-_](?:ACORDAO|ATO|PROC|PROCESSO|CONSULTA|PREJULGADO|SUMULA)[-_][\w/-]+\b/i,
    /\bTCE[-_]?PR[-_]\d{1,7}\b/i,
    /\bTCE[-_]?PR\b/i,
    /\bTCEPR\b/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://viajuris.tce.pr.gov.br";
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

    const { keptHits, triage } = triageTcPrecedents(legacy.hits, query, mode, "TCE-PR");
    return {
      hits: keptHits,
      diagnostic: { ...legacy.diagnostic, hits: keptHits.length },
      tc_triage: triage,
    };
  }

  private async postBuscar(params: URLSearchParams, timeoutMs: number): Promise<string> {
    const liveUrl = `${this.getBaseUrl()}/Pesquisa/PesquisaAcordaos/Buscar`;
    const res = await this.executeHttp(liveUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: params.toString(),
      timeoutMs,
    });
    if (res.status === 404) return "";
    this.assertHttpOk(res, "TCE-PR Buscar");
    return typeof res.text === "string" ? res.text : "";
  }

  private async cacheVisualizarEntries(hits: RawJurisSearchResult[]): Promise<void> {
    for (const h of hits) {
      const raw = (h.rawPayload || {}) as Record<string, unknown>;
      const visualizarPath = typeof raw.visualizarPath === "string" ? raw.visualizarPath : "";
      if (!visualizarPath) continue;
      const entry: TcePrVisualizarCacheEntry = {
        ...(typeof raw.idAto === "string" ? { idAto: raw.idAto } : {}),
        visualizarPath,
        ...(typeof raw.especie === "string" ? { especie: raw.especie } : {}),
        ...(h.numero ? { numero: h.numero } : {}),
        ...(h.ano !== undefined ? { ano: h.ano } : {}),
        ...(h.colegiado ? { colegiado: h.colegiado } : {}),
        ...(h.processo ? { processo: h.processo } : {}),
        ...(h.dataSessao ? { dataSessao: h.dataSessao } : {}),
        ...(h.relator ? { relator: h.relator } : {}),
        ...(h.tese ? { ementa: h.tese } : {}),
      };
      await writeJurisTtlCache(this.courtId, "index", `vis:${h.id.toUpperCase()}`, entry);
      if (entry.idAto) {
        await writeJurisTtlCache(this.courtId, "index", `vis:TCE-PR-ATO-${entry.idAto}`, entry);
      }
    }
  }

  private async fetchVisualizar(
    visualizarPath: string,
    canonicalId: string,
    fallback: Partial<TcePrVisualizarCacheEntry>,
    timeoutMs: number
  ): Promise<RawJurisFetchResult | null> {
    const cleanPath = visualizarPath.startsWith("/") ? visualizarPath : `/${visualizarPath}`;
    const url = `${this.getBaseUrl()}${cleanPath}`;
    const res = await this.executeHttp(url, {
      method: "GET",
      headers: { Accept: "text/html,application/xhtml+xml" },
      timeoutMs,
    });
    if (res.status === 404) return null;
    this.assertHttpOk(res, "TCE-PR Visualizar");

    const parsed = parseTcePrVisualizarHtml(typeof res.text === "string" ? res.text : "", fallback, url);
    if (!parsed) return null;

    const rawPdfUrl = typeof parsed.pdfUrl === "string" ? parsed.pdfUrl : undefined;
    const tema = typeof parsed.tema === "string" ? parsed.tema : undefined;
    if (rawPdfUrl) {
      const pdfText = await tryExtractTcePrPdf(
        rawPdfUrl,
        this.getBaseUrl(),
        resolveTcePrPdfBudgetMs(timeoutMs)
      );
      if (pdfText) {
        parsed.pdfExtracted = true;
        parsed.inteiroTeorTexto = pdfText;
        parsed.rawText = pdfText;
        if (!parsed.voto) parsed.voto = pdfText;
        if (parsed._dispFromFallback || parsed.dispositivo === String(parsed.tese || "").slice(0, 320)) {
          delete parsed.dispositivo;
        }
      } else if (tema && typeof parsed.enunciado === "string" && !parsed.enunciado.includes(tema)) {
        parsed.enunciado = `${parsed.enunciado}\n\nTema: ${tema}`;
      }
    } else if (tema && typeof parsed.enunciado === "string" && !parsed.enunciado.includes(tema)) {
      parsed.enunciado = `${parsed.enunciado}\n\nTema: ${tema}`;
    }
    delete parsed._dispFromFallback;

    return {
      id: canonicalId,
      court: "TCE-PR",
      exists: true,
      source: "LIVE",
      rawTextOrJson: parsed,
    };
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveSearchContext
  ): Promise<RawJurisSearchResult[]> {
    const { cleanQuery, shortQuery } = sanitizeQueryForCourt(query);
    const queryTerm = shortQuery || cleanQuery || query;

    const buildParams = (campo: "EMENTA" | "-1") => {
      const params = new URLSearchParams();
      params.set("TermoLivre", queryTerm);
      params.set("IdCampoPesquisa", campo);
      params.set("LinhasPorPagina", String(limit));
      params.set("PaginaAtual", "1");
      params.set("Ordenacao", "DATA_PUBLICACAO_DESC");
      return params;
    };

    let html = await this.postBuscar(buildParams("EMENTA"), ctx.timeoutMs);
    if (!html.includes("conteudo-acordao")) {
      html = await this.postBuscar(buildParams("-1"), ctx.timeoutMs);
    }
    if (!html.includes("conteudo-acordao")) return [];

    const parsed = parseTcePrSearchHtml(html, this.getBaseUrl(), limit);
    await this.cacheVisualizarEntries(parsed);
    return parsed;
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const target = parseTcePrFetchRef(idOrRef);
    if (!target) return null;

    if (target.kind === "VISUALIZAR_URL") {
      const canonicalId = target.idAto ? `TCE-PR-ATO-${target.idAto}` : idOrRef.trim();
      return this.fetchVisualizar(target.visualizarPath, canonicalId, { idAto: target.idAto }, ctx.timeoutMs);
    }

    if (target.kind === "ATO_ID") {
      const canonicalId = `TCE-PR-ATO-${target.idAto}`;
      const cached = readJurisTtlCache<TcePrVisualizarCacheEntry>(this.courtId, "index", `vis:${canonicalId}`);
      const path = cached?.payload.visualizarPath || `/Pesquisa/Visualizar/acordao/${target.idAto}`;
      return this.fetchVisualizar(path, canonicalId, cached?.payload || { idAto: target.idAto }, ctx.timeoutMs);
    }

    // Lookup em cache TTL 24h (index) antes de disparar POST Buscar
    const cached = readJurisTtlCache<TcePrVisualizarCacheEntry>(
      this.courtId,
      "index",
      `vis:${target.canonicalId.toUpperCase()}`
    );
    if (cached?.payload.visualizarPath) {
      const fromCacheVis = await this.fetchVisualizar(
        cached.payload.visualizarPath,
        target.canonicalId,
        cached.payload,
        ctx.timeoutMs
      );
      if (fromCacheVis && doesParsedVisualizarMatchTarget(fromCacheVis.rawTextOrJson, target)) {
        return fromCacheVis;
      }
    }

    // Cache miss -> POST Buscar com timeout dedicado >= 20s (searchTimeoutMs)
    const searchTimeout = Math.max(ctx.timeoutMs, this.searchTimeoutMs);
    const params = new URLSearchParams();
    if (target.kind === "ACORDAO") {
      params.set("NUMERO_ATO", target.numero);
      params.set("ANO_ATO", target.ano);
      params.set("LinhasPorPagina", "5");
    } else if (target.kind === "PREJULGADO") {
      params.set("TermoLivre", `Prejulgado ${target.numero}`);
      params.set("LinhasPorPagina", "10");
    } else {
      params.set("TermoLivre", `Súmula ${target.numero}`);
      params.set("LinhasPorPagina", "10");
    }
    params.set("PaginaAtual", "1");

    const html = await this.postBuscar(params, searchTimeout);
    if (!html.includes("conteudo-acordao")) return null;

    const candidates = parseTcePrSearchHtml(html, this.getBaseUrl(), 10);
    await this.cacheVisualizarEntries(candidates);

    const matched = candidates.find((c) => {
      if (target.kind === "ACORDAO") {
        return (
          c.numero === target.numero &&
          String(c.ano || "") === target.ano &&
          c.id.toUpperCase() === target.canonicalId.toUpperCase()
        );
      }
      return c.id.toUpperCase() === target.canonicalId.toUpperCase() && c.numero === target.numero;
    });
    if (!matched) return null;

    const raw = (matched.rawPayload || {}) as Record<string, unknown>;
    const visPath = typeof raw.visualizarPath === "string" ? raw.visualizarPath : undefined;
    if (visPath) {
      const fromVis = await this.fetchVisualizar(
        visPath,
        target.canonicalId,
        {
          idAto: typeof raw.idAto === "string" ? raw.idAto : undefined,
          especie: typeof raw.especie === "string" ? raw.especie : undefined,
          numero: matched.numero,
          ano: matched.ano,
          colegiado: matched.colegiado,
          processo: matched.processo,
          dataSessao: matched.dataSessao,
          relator: matched.relator,
          ementa: matched.tese,
        },
        ctx.timeoutMs
      );
      if (fromVis) {
        return doesParsedVisualizarMatchTarget(fromVis.rawTextOrJson, target) ? fromVis : null;
      }
    }

    if (!matched.tese || matched.tese.trim().length < 20) return null;
    return {
      id: target.canonicalId,
      court: "TCE-PR",
      exists: true,
      source: "LIVE",
      rawTextOrJson: {
        tribunal: "TCE-PR",
        colegiado: matched.colegiado || "Tribunal Pleno",
        ...(matched.numero ? { numero: matched.numero } : {}),
        ...(matched.ano !== undefined ? { ano: matched.ano } : {}),
        ...(matched.processo ? { processo: matched.processo } : {}),
        relator: matched.relator || "NAO_INFORMADO",
        ...(matched.dataSessao ? { dataSessao: matched.dataSessao } : {}),
        entidade: "NAO_INFORMADA",
        indexacao: [matched.indexacao || "JURISPRUDÊNCIA TCE-PR"],
        enunciado: matched.tese,
        tese: matched.tese,
        dispositivo: matched.dispositivo || truncateCleanBoundary(matched.tese, 320).text,
        ...(typeof raw.visualizarUrl === "string" ? { fonteOficialUrl: raw.visualizarUrl } : {}),
        inteiroTeorTexto: matched.tese,
      },
    };
  }

  protected mapMockHitToResult(hit: any): RawJurisSearchResult {
    const rawAno = hit.ano !== undefined && hit.ano !== null ? Number(hit.ano) : undefined;
    const ano = rawAno !== undefined && Number.isFinite(rawAno) ? rawAno : undefined;
    return {
      id: hit.id || `TCE-PR-${hit.numero || "DECISAO"}`,
      court: "TCE-PR",
      colegiado: hit.colegiado || "Tribunal Pleno",
      numero: hit.numero ? String(hit.numero) : undefined,
      ...(ano !== undefined ? { ano } : {}),
      processo: hit.processo,
      relator: hit.relator,
      dataSessao: hit.dataSessao,
      entidade: hit.entidade || "NAO_INFORMADA",
      indexacao: Array.isArray(hit.indexacao) ? hit.indexacao.join("; ") : hit.indexacao,
      tese: hit.tese || hit.enunciado || hit.sumario,
      dispositivo: hit.dispositivo,
      rawPayload: hit,
    };
  }
}
