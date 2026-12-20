// ============================================================================
// Provedor Jurisdicional — TCE-SP (Tribunal de Contas do Estado de São Paulo)
// docgov-engine v1.7.16 — Live-First HTML + Súmulas PDF (unpdf) + tc_triage
// ============================================================================

import type {
  CourtDiagnostic,
  RawJurisFetchResult,
  RawJurisSearchResult,
  SearchJurisOptions,
  TcTriageResult,
} from "../types.ts";
import { PORTAL_USER_AGENT } from "../../../config/user_agents.ts";
import { notifyJurisHttpObserver, sanitizeQueryForCourt } from "./http_client.ts";
import { BaseJurisdictionProvider, type LiveFetchContext } from "./base_provider.ts";
import { normalizeTceSpId } from "./tce_sp_catalog.ts";
import {
  buildTceSpSumulaPdfUrl,
  extractTceSpProcNumber,
  extractTceSpSumulaNumber,
  parseTceSpAcordaoPdfFields,
  parseTceSpProcessDetailsHtml,
  parseTceSpSearchHtml,
  type TceSpIndexEntry,
} from "./tce_sp_parser.ts";
import { truncateCleanBoundary } from "../anatomical_markdown.ts";
import { readJurisTtlCache, writeJurisTtlCache } from "./juris_ttl_cache.ts";
import { triageTcPrecedents, type TcTriageMode } from "../tc_precedent_triage.ts";
import { extractPdfPages, isPdfBuffer } from "../../../utils/pdf.ts";

const DEFAULT_TCE_SP_PDF_BUDGET_MS = 9_000;

function resolvePdfBudgetMs(ctxTimeoutMs: number): number {
  const envRaw = Number(process.env.DOCGOV_TCE_SP_PDF_TIMEOUT_MS);
  const configured = Number.isFinite(envRaw) && envRaw > 0 ? envRaw : DEFAULT_TCE_SP_PDF_BUDGET_MS;
  return Math.max(500, Math.min(configured, Math.max(ctxTimeoutMs - 300, 500)));
}

function isAllowedTceSpUrl(candidateUrl: string, baseUrl: string): boolean {
  try {
    const parsed = new URL(candidateUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const baseHost = new URL(baseUrl).hostname.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    return host === baseHost || host === "tce.sp.gov.br" || host.endsWith(".tce.sp.gov.br");
  } catch {
    return false;
  }
}

type PdfFetchOutcome =
  | { kind: "ok"; text: string }
  | { kind: "not_found" }
  | { kind: "http_error"; reason: string }
  | { kind: "extract_failed"; reason: string };

async function downloadAndExtractSumulaPdf(
  pdfUrl: string,
  budgetMs: number,
  opts?: { allowOctetStream?: boolean }
): Promise<PdfFetchOutcome> {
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
      // @ts-ignore — Bun TLS option for legacy gov certificates
      tls: { rejectUnauthorized: false },
    });
  } catch (err: any) {
    return { kind: "http_error", reason: err?.message || String(err) };
  }

  if (resp.status === 404 || resp.status === 410) {
    return { kind: "not_found" };
  }
  if (resp.status >= 500) {
    return { kind: "http_error", reason: `HTTP ${resp.status}` };
  }
  if (resp.status !== 200) {
    return { kind: "not_found" };
  }

  const contentType = (resp.headers.get("content-type") || "").toLowerCase();
  const buf = Buffer.from(await resp.arrayBuffer());
  notifyJurisHttpObserver({
    url: pdfUrl, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
    requestBytes: 0, responseBytes: buf.length, contentType: contentType || undefined,
    transport: "direct_fetch", ok: resp.ok, error: null,
  });
  const validContentType = opts?.allowOctetStream
    ? !contentType.includes("text/html")
    : contentType.includes("application/pdf");
  if (!validContentType || !isPdfBuffer(buf)) {
    return { kind: "not_found" };
  }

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
    if (!extracted) {
      return { kind: "extract_failed", reason: `timeout de extração PDF (${remainingMs}ms)` };
    }
    const text = extracted.pages
      .map((p) => p.lines.map((l) => l.text).join("\n"))
      .filter((s) => s.length > 0)
      .join("\n\n")
      .trim();
    if (!text) {
      return { kind: "extract_failed", reason: "PDF sem texto extraível" };
    }
    return { kind: "ok", text };
  } catch (err: any) {
    return { kind: "extract_failed", reason: err?.message || String(err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class TceSpProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TCE-SP";
  public readonly tier = "STATE" as const;
  public readonly uf = "SP";
  public readonly defaultFederal = false;
  public readonly envOverrideKey = "DOCGOV_JURIS_TCESP_URL";
  protected readonly mockEnvKeys = ["DOCGOV_JURIS_TCESP_URL"];
  protected readonly baseUrlEnvKeys = ["DOCGOV_TCE_SP_BASE_URL"];
  protected readonly mockFetchStyle = "query" as const;
  protected readonly notFoundStyle = "exists_false" as const;
  protected override readonly defaultLiveTimeoutMs = 6_000;
  protected override readonly defaultFetchTimeoutMs = 7_000;
  protected override readonly searchTimeoutMs = 15_000;
  protected override readonly fetchTimeoutMs = 15_000;
  public readonly liveSmokeQuery = "súmula 30 licitação | qualificação técnica";

  public readonly idPatterns = [
    /\b(?:SUMULA[-_]TCESP|TCE[-_]?SP[-_]SUMULA|SUMULA[-_]TCE[-_]?SP)[-_]\d{1,3}\b/i,
    /\bS[UÚ]MULA[-_]?\s*(?:N[Oº°]\.?\s*)?\d{1,3}\s*(?:DO\s*)?(?:TCE[-_]?SP|TCESP)\b/i,
    /\b(?:TCE[-_]?SP|TCESP)[-_](?:ACORDAO|PROC|TC|DELIBERACAO)[-_][\w/.-]+\b/i,
    /\bTC[-_]\d{4,7}[./_-]\d{3}[./_-]\d{2}(?:-\d+)?\b/i,
    /\bTCE[-_]?SP\b/i,
    /\bTCESP\b/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://www.tce.sp.gov.br";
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

  private async fetchSearchDocTypes(
    baseUrl: string,
    queryTerm: string,
    tipoDocs: number[],
    limit: number,
    timeoutMs: number
  ): Promise<{ hits: RawJurisSearchResult[]; indexEntries: TceSpIndexEntry[] }> {
    const tipoParams = tipoDocs.map((d) => `tipoDocumento=${d}`).join("&");
    const url = `${baseUrl}/jurisprudencia/pesquisar?acao=Executa&txtTdPalvs=${encodeURIComponent(queryTerm)}&${tipoParams}&_tipoDocumento=1`;
    const res = await this.executeHttp(url, { timeoutMs });
    if (!res.ok) {
      throw new Error(`TCE-SP HTTP ${res.status}: ${res.error || "Falha na consulta"}`);
    }
    if (!res.text) return { hits: [], indexEntries: [] };
    if (!res.text.includes("Foram encontrados") && !/borda-superior/i.test(res.text)) {
      return { hits: [], indexEntries: [] };
    }
    return parseTceSpSearchHtml(res.text, baseUrl, limit);
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveFetchContext
  ): Promise<RawJurisSearchResult[]> {
    const { cleanQuery, shortQuery } = sanitizeQueryForCourt(query);
    const queryTerm = shortQuery || cleanQuery || query;
    const baseUrl = this.getBaseUrl().replace(/\/+$/, "");

    // Consulta paralela excluindo Boletim (tipoDocumento=0): Acórdãos/Sentenças (3,7) + Súmulas (1000)
    const [acordaosRes, sumulasRes] = await Promise.allSettled([
      this.fetchSearchDocTypes(baseUrl, queryTerm, [3, 7], limit, ctx.timeoutMs),
      this.fetchSearchDocTypes(baseUrl, queryTerm, [1000], limit, ctx.timeoutMs),
    ]);

    if (acordaosRes.status === "rejected" && sumulasRes.status === "rejected") {
      throw acordaosRes.reason;
    }

    const acParsed = acordaosRes.status === "fulfilled" ? acordaosRes.value : { hits: [], indexEntries: [] };
    const sumParsed = sumulasRes.status === "fulfilled" ? sumulasRes.value : { hits: [], indexEntries: [] };

    const mergedHits: RawJurisSearchResult[] = [];
    const seenHitIds = new Set<string>();
    const pushUnique = (h: RawJurisSearchResult) => {
      if (mergedHits.length >= limit || seenHitIds.has(h.id)) return;
      seenHitIds.add(h.id);
      mergedHits.push(h);
    };

    const sumulaReserve = acParsed.hits.length > 0 && sumParsed.hits.length > 0 ? Math.min(2, limit) : limit;
    for (const s of sumParsed.hits.slice(0, sumulaReserve)) pushUnique(s);
    for (const a of acParsed.hits) pushUnique(a);
    for (const s of sumParsed.hits.slice(sumulaReserve)) pushUnique(s);

    const seenIndexIds = new Set<string>();
    for (const entry of [...sumParsed.indexEntries, ...acParsed.indexEntries]) {
      if (seenIndexIds.has(entry.id)) continue;
      seenIndexIds.add(entry.id);
      await writeJurisTtlCache(this.courtId, "index", entry.id, entry);
    }
    return mergedHits;
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const baseUrl = this.getBaseUrl().replace(/\/+$/, "");

    // Ramo 1: Súmula TCE-SP (PDF oficial extraído via unpdf com budget de timeout)
    const sumulaNum = extractTceSpSumulaNumber(idOrRef);
    if (sumulaNum) {
      const canonicalId = `SUMULA-TCESP-${sumulaNum}`;
      const cached = readJurisTtlCache<TceSpIndexEntry>(this.courtId, "index", canonicalId);
      const cachedPayload = cached?.payload;
      const pdfUrl =
        cachedPayload?.pdfUrl && isAllowedTceSpUrl(cachedPayload.pdfUrl, baseUrl)
          ? cachedPayload.pdfUrl
          : buildTceSpSumulaPdfUrl(baseUrl, sumulaNum);

      const budgetMs = resolvePdfBudgetMs(ctx.timeoutMs);
      const outcome = await downloadAndExtractSumulaPdf(pdfUrl, budgetMs);

      if (outcome.kind === "not_found") return null;
      if (outcome.kind === "http_error") {
        throw new Error(`TCE-SP Súmula ${sumulaNum} PDF indisponível: ${outcome.reason}`);
      }
      if (outcome.kind === "extract_failed") {
        if (cachedPayload?.trecho || cachedPayload?.title) {
          const fallbackBody = [
            `Súmula nº ${sumulaNum} do TCE-SP`,
            `[DEGRADED_PDF_EXTRACTION: ${outcome.reason}; exibindo metadados/trecho oficial em cache TTL 24h]`,
            cachedPayload.trecho || cachedPayload.title || "",
          ]
            .filter(Boolean)
            .join("\n\n");
          return {
            id: canonicalId,
            court: "TCE-SP",
            exists: true,
            rawTextOrJson: {
              tribunal: "TCE-SP",
              colegiado: "Tribunal Pleno",
              especie: "Súmula",
              numero: sumulaNum,
              relator: "Tribunal Pleno (Súmula)",
              entidade: "NAO_INFORMADA",
              indexacao: ["SÚMULA", "TCE-SP"],
              enunciado: cachedPayload.trecho || cachedPayload.title || `Súmula nº ${sumulaNum} do TCE-SP`,
              tese: cachedPayload.trecho || cachedPayload.title || `Súmula nº ${sumulaNum} do TCE-SP`,
              fonteOficialUrl: pdfUrl,
              pdfExtracted: false,
              pdfExtractionDegraded: true,
              inteiroTeorTexto: fallbackBody,
              rawText: fallbackBody,
            },
            source: "LIVE",
          };
        }
        throw new Error(
          `TCE-SP Súmula ${sumulaNum} PDF falhou na extração unpdf sem cache prévio: ${outcome.reason}`
        );
      }

      return {
        id: canonicalId,
        court: "TCE-SP",
        exists: true,
        rawTextOrJson: {
          tribunal: "TCE-SP",
          colegiado: "Tribunal Pleno",
          especie: "Súmula",
          numero: sumulaNum,
          relator: "Tribunal Pleno (Súmula)",
          entidade: "NAO_INFORMADA",
          indexacao: ["SÚMULA", "TCE-SP"],
          enunciado: truncateCleanBoundary(outcome.text, 800).text,
          tese: truncateCleanBoundary(outcome.text, 600).text,
          fonteOficialUrl: pdfUrl,
          pdfExtracted: true,
          inteiroTeorTexto: outcome.text,
          rawText: outcome.text,
        },
        source: "LIVE",
      };
    }

    // Ramo 2: Acórdão / Processo via /jurisprudencia/exibir?proc={proc}&offset=0 + PDF oficial arqs_juri/pdf/
    const procNum = extractTceSpProcNumber(idOrRef);
    if (!procNum) return null;

    const canonicalProcId = `TCE-SP-TC-${procNum.replace(/\//g, "-")}`;
    const cachedIndex = readJurisTtlCache<TceSpIndexEntry>(this.courtId, "index", canonicalProcId);
    const url = `${baseUrl}/jurisprudencia/exibir?proc=${encodeURIComponent(procNum)}&offset=0`;
    const res = await this.executeHttp(url, { timeoutMs: ctx.timeoutMs });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`TCE-SP HTTP ${res.status}: ${res.error || "Falha no fetch"}`);
    }
    if (!res.text || !res.text.includes(procNum)) return null;

    const details = parseTceSpProcessDetailsHtml(res.text, procNum, url);
    if (cachedIndex?.payload) {
      if (!details.dataSessao && cachedIndex.payload.dataSessao) {
        details.dataSessao = cachedIndex.payload.dataSessao;
      }
      if (cachedIndex.payload.colegiado && details.colegiado === "Tribunal Pleno") {
        details.colegiado = cachedIndex.payload.colegiado;
      }
    }

    const pdfUrl = typeof details.pdfUrl === "string" ? details.pdfUrl : cachedIndex?.payload?.pdfUrl;
    if (pdfUrl && isAllowedTceSpUrl(pdfUrl, baseUrl)) {
      const pdfOutcome = await downloadAndExtractSumulaPdf(pdfUrl, resolvePdfBudgetMs(ctx.timeoutMs), {
        allowOctetStream: true,
      });
      if (pdfOutcome.kind === "ok") {
        const pdfFields = parseTceSpAcordaoPdfFields(pdfOutcome.text);
        if (pdfFields.colegiado) details.colegiado = pdfFields.colegiado;
        if (pdfFields.especie) details.especie = pdfFields.especie;
        if (pdfFields.dataSessao) details.dataSessao = pdfFields.dataSessao;
        if (pdfFields.ano !== undefined) details.ano = pdfFields.ano;
        if (!details.relator && pdfFields.relator) details.relator = pdfFields.relator;
        const bestEmenta = pdfFields.ementa || pdfFields.assunto;
        if (bestEmenta) {
          details.enunciado = bestEmenta;
          details.tese = bestEmenta;
        }
        if (pdfFields.dispositivo) {
          details.dispositivo = pdfFields.dispositivo;
          details.acordao = pdfFields.dispositivo;
        }
        if (pdfFields.quorum) details.quorum = pdfFields.quorum;
        details.voto = pdfOutcome.text;
        details.inteiroTeorTexto = pdfOutcome.text;
        details.rawText = pdfOutcome.text;
        details.pdfExtracted = true;
      }
    }

    return {
      id: canonicalProcId,
      court: "TCE-SP",
      exists: true,
      rawTextOrJson: details,
      source: "LIVE",
    };
  }

  protected mapMockHitToResult(hit: any): RawJurisSearchResult {
    const rawId = hit.id || hit.identificador || `TCE-SP-${hit.numero || "0"}`;
    const normalizedId = normalizeTceSpId(rawId);
    const isSumula = normalizedId.startsWith("SUMULA-");
    return {
      id: normalizedId,
      court: "TCE-SP",
      colegiado: hit.colegiado || "Tribunal Pleno",
      numero: hit.numero || hit.processo || normalizedId,
      ano: hit.ano,
      processo: hit.processo || hit.numero,
      relator: hit.relator || "Conselheiro Relator",
      dataSessao: hit.dataSessao || hit.data_sessao,
      entidade: hit.entidade || "ORGAO_CONTRATANTE",
      indexacao:
        hit.indexacao || (isSumula ? "SÚMULA TCE-SP" : "JURISPRUDÊNCIA TCE-SP"),
      tese: hit.tese || hit.enunciado || hit.ementa || "",
      dispositivo: hit.dispositivo || hit.outcome_summary || "",
      rawPayload: hit,
    };
  }
}
