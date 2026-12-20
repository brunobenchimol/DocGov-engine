// ============================================================================
// Conector Oficial TCDF (Tribunal de Contas do Distrito Federal — Onda 3)
// docgov-engine v1.7.14 — Live-First + Municipal DF + unpdf (9s) + Triagem
// ============================================================================

import type {
  CourtDiagnostic,
  RawJurisFetchResult,
  RawJurisSearchResult,
  SearchJurisOptions,
  TcTriageResult,
} from "../types.ts";
import {
  BaseJurisdictionProvider,
  type LiveFetchContext,
  type LiveSearchContext,
} from "./base_provider.ts";
import {
  parseCanonicalAcordaoRef,
  notifyJurisHttpObserver,
  sanitizeQueryForCourt,
  type JurisHttpResponse,
} from "./http_client.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { parseReliableYearValue } from "../precedent_triage_core.ts";
import { triageTcPrecedents, type TcTriageMode } from "../tc_precedent_triage.ts";
import { extractPdfPages, isPdfBuffer } from "../../../utils/pdf.ts";

const DEFAULT_TCDF_EDOC_BASE_URL = "https://etcdf.tc.df.gov.br";
const DEFAULT_TCDF_PDF_BUDGET_MS = 9000;
const TCDF_JSON_LOOKUP_TIMEOUT_MS = 4000;

function isTcdfWafOrHtml(res: JurisHttpResponse): boolean {
  const ct = (res.contentType || "").toLowerCase();
  if (ct.includes("text/html")) return true;
  const head = (res.text || "").trimStart().slice(0, 300).toLowerCase();
  if (
    head.startsWith("<!doctype") ||
    head.startsWith("<html") ||
    head.includes("request rejected")
  ) {
    return true;
  }
  return res.ok && (res.data === null || typeof res.data !== "object");
}

function getTcdfPdfBudgetMs(): number {
  const raw = process.env.DOCGOV_TCDF_PDF_TIMEOUT_MS;
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return DEFAULT_TCDF_PDF_BUDGET_MS;
}

function getTcdfEdocBaseUrl(): string {
  return (process.env.DOCGOV_TCDF_EDOC_BASE_URL || DEFAULT_TCDF_EDOC_BASE_URL).replace(/\/+$/, "");
}

export class TcdfProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TCDF";
  public readonly tier = "STATE" as const;
  public readonly uf = "DF";
  public override readonly handlesMunicipalSphere = true;
  public readonly envOverrideKey = "DOCGOV_TCDF_BASE_URL";
  protected override readonly mockEnvKeys = ["DOCGOV_JURIS_TCDF_URL"];
  protected override readonly baseUrlEnvKeys = ["DOCGOV_TCDF_BASE_URL"];
  protected override readonly mockFetchStyle = "path" as const;
  protected override readonly notFoundStyle = "null" as const;
  protected override readonly defaultLiveTimeoutMs = 5500;
  protected override readonly defaultFetchTimeoutMs = 14000;
  protected override readonly maxAllowedTimeoutMs = 14000;

  public readonly liveSmokeQuery = "licitação";
  public readonly idPatterns = [
    /\bTCDF\b/i,
    /\bSUMULA[-_]?TCDF[-_]?\d+\b/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://api-busca-publica.tc.df.gov.br";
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

    const { keptHits, triage } = triageTcPrecedents(legacy.hits, query, mode, "TCDF");
    return {
      hits: keptHits,
      diagnostic: { ...legacy.diagnostic, hits: keptHits.length },
      tc_triage: triage,
    };
  }

  private async queryTcdfEndpoint(
    q: string,
    maxPerPage: number,
    timeoutMs: number
  ): Promise<any[]> {
    const baseUrl = this.getBaseUrl();
    const url = `${baseUrl}/jurisprudencia/?q=${encodeURIComponent(q)}&from=0&maxPerPage=${maxPerPage}`;
    const res = await this.executeHttp(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      timeoutMs,
    });

    if (isTcdfWafOrHtml(res)) {
      throw new Error(`TCDF WAF/HTML 200 OK ou JSON inválido (status ${res.status})`);
    }
    this.assertHttpOk(res, "TCDF search");

    const json = res.data;
    if (Array.isArray(json?.data?.hits?.hits)) return json.data.hits.hits;
    if (Array.isArray(json?.data?.data?.hits?.hits)) return json.data.data.hits.hits;
    return [];
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveSearchContext
  ): Promise<RawJurisSearchResult[]> {
    const { cleanQuery } = sanitizeQueryForCourt(query);
    const cleanQ = cleanQuery || query;
    const hitsArray = await this.queryTcdfEndpoint(cleanQ, limit, ctx.timeoutMs);
    return hitsArray.slice(0, limit).map((h: any) => this.mapTcdfSource(h._source || h));
  }

  private buildExactFetchQuery(idOrRef: string): {
    q: string;
    numero?: string;
    ano?: number;
    edoc?: string;
  } {
    const trimmed = idOrRef.trim();
    const explicitEdoc = trimmed.match(/^(?:TCDF[-_]?EDOC[-_]|documento_edoc:)([A-Za-z0-9]{6,64})$/i);
    if (explicitEdoc) {
      return { q: `documento_edoc:${explicitEdoc[1]}`, edoc: explicitEdoc[1] };
    }
    if (/^[0-9A-Fa-f]{8,64}$/.test(trimmed) && !/^\d+$/.test(trimmed)) {
      return { q: `documento_edoc:${trimmed}`, edoc: trimmed };
    }

    const parsed = parseCanonicalAcordaoRef(trimmed);
    if (parsed.numero && parsed.ano) {
      return {
        q: `documento_numero:${parsed.numero} AND documento_ano:${parsed.ano}`,
        numero: parsed.numero,
        ano: parsed.ano,
      };
    }

    const { cleanQuery } = sanitizeQueryForCourt(trimmed);
    return {
      q: cleanQuery || trimmed,
      numero: parsed.numero,
      ano: parsed.ano,
    };
  }

  private async tryExtractOfficialPdfText(idDocumentoEtcdf: unknown): Promise<string | undefined> {
    if (idDocumentoEtcdf === undefined || idDocumentoEtcdf === null || String(idDocumentoEtcdf).trim() === "") {
      return undefined;
    }

    const budgetMs = getTcdfPdfBudgetMs();
    const pdfUrl = `${getTcdfEdocBaseUrl()}/?a=documento&f=downloadPDF&iddocumento=${encodeURIComponent(
      String(idDocumentoEtcdf).trim()
    )}`;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadlinePromise = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), budgetMs);
    });

    const workPromise = (async (): Promise<string | undefined> => {
      const startedAt = Date.now();
      try {
        const resp = await fetch(pdfUrl, {
          method: "GET",
          signal: AbortSignal.timeout(budgetMs),
          // @ts-ignore
          tls: { rejectUnauthorized: false },
        });
        if (!resp.ok) return undefined;

        const buf = Buffer.from(await resp.arrayBuffer());
        notifyJurisHttpObserver({
          url: pdfUrl, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
          requestBytes: 0, responseBytes: buf.length, contentType: resp.headers.get("content-type") || undefined,
          transport: "direct_fetch", ok: resp.ok, error: null,
        });
        if (!isPdfBuffer(buf)) return undefined;

        const extracted = await extractPdfPages(buf, {
          skipPageInspection: true,
          skipImageExtraction: true,
          skipForensicMeta: true,
        });
        const text = extracted.pages
          .map((p) => p.lines.map((l) => l.text).join("\n"))
          .filter((s) => s.length > 0)
          .join("\n\n")
          .trim();
        return text.length > 0 ? text : undefined;
      } catch {
        return undefined;
      }
    })();

    try {
      return await Promise.race([workPromise, deadlinePromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const spec = this.buildExactFetchQuery(idOrRef);
    const jsonTimeout = Math.min(ctx.timeoutMs, TCDF_JSON_LOOKUP_TIMEOUT_MS);
    const hitsArray = await this.queryTcdfEndpoint(spec.q, 5, jsonTimeout);
    if (hitsArray.length === 0) return null;

    const sources = hitsArray.map((h: any) => h._source || h);
    let src = sources[0];

    if (spec.edoc) {
      const exactEdoc = sources.find(
        (s: any) => String(s.documento_edoc || "").toUpperCase() === spec.edoc!.toUpperCase()
      );
      if (!exactEdoc) return null;
      src = exactEdoc;
    } else if (spec.numero) {
      const exactNum = sources.find(
        (s: any) =>
          String(s.documento_numero) === spec.numero &&
          (spec.ano === undefined || Number(s.documento_ano) === spec.ano)
      );
      if (!exactNum) return null;
      src = exactNum;
    }

    const mapped = this.mapTcdfSource(src);
    const fallbackText = cleanHtmlAndNormalize(
      String(
        src.jurisprudencia_ementa_voto_e_excerto ||
          src.jurisprudencia_excerto ||
          src.jurisprudencia_ementa ||
          mapped.tese ||
          ""
      )
    );
    const pdfText = await this.tryExtractOfficialPdfText(src.iddocumentoetcdf);
    const fullText = pdfText || fallbackText;
    const ementaText = cleanHtmlAndNormalize(
      String(src.jurisprudencia_ementa || src.jurisprudencia_excerto || mapped.tese || "")
    );

    return {
      id: mapped.id || idOrRef,
      court: "TCDF",
      exists: true,
      source: "LIVE",
      rawTextOrJson: {
        ...src,
        id: mapped.id || idOrRef,
        tribunal: "TCDF",
        numero: mapped.numero,
        ...(mapped.ano !== undefined ? { ano: mapped.ano } : {}),
        colegiado: mapped.colegiado,
        processo: mapped.processo,
        relator: mapped.relator,
        dataSessao: mapped.dataSessao,
        entidade: mapped.entidade,
        indexacao: mapped.indexacao,
        ementa: ementaText,
        tese: mapped.tese || ementaText,
        dispositivo: cleanHtmlAndNormalize(String(src.jurisprudencia_decisao || mapped.dispositivo || "")),
        inteiroTeorTexto: fullText,
        rawText: fullText,
        pdfExtracted: Boolean(pdfText),
      },
    };
  }

  protected mapMockHitToResult(hit: any): RawJurisSearchResult {
    const dataSessao = normalizeTcdfDate(hit.dataSessao ?? hit.data);
    const ano = parseReliableYearValue(hit.ano ?? dataSessao ?? hit.dataSessao ?? hit.data);
    return {
      id: hit.id || `TCDF-${hit.numero || "SN"}${ano !== undefined ? `-${ano}` : ""}`,
      court: "TCDF",
      colegiado: hit.colegiado || "Plenário",
      numero: String(hit.numero || "S/N"),
      ...(ano !== undefined ? { ano } : {}),
      processo: hit.processo,
      relator: hit.relator || "Conselheiro Relator",
      ...(dataSessao ? { dataSessao } : {}),
      entidade: hit.entidade || hit.orgao || "NAO_INFORMADA",
      indexacao: serializeTcdfIndexacao(hit.indexacao),
      tese: hit.tese || hit.ementa,
      dispositivo: hit.dispositivo,
      rawPayload: hit,
    };
  }

  private mapTcdfSource(src: any): RawJurisSearchResult {
    const numero = String(src.documento_numero || "S/N");
    const dataSessao = normalizeTcdfDate(src.sessao_data);
    const ano =
      parseReliableYearValue(src.documento_ano) ??
      parseReliableYearValue(dataSessao ?? src.sessao_data);
    const id = `TCDF-Decisão-${numero}${ano !== undefined ? `-${ano}` : ""}`;
    const rawTese =
      src.jurisprudencia_ementa ||
      src.jurisprudencia_ementa_voto_e_excerto ||
      src.jurisprudencia_excerto ||
      src.jurisprudencia_ementa_voto ||
      "";
    const tese = cleanHtmlAndNormalize(String(rawTese || ""));
    const dispositivo = cleanHtmlAndNormalize(String(src.jurisprudencia_decisao || tese));

    return {
      id,
      court: "TCDF",
      colegiado: src.sessao_tipo || "Plenário",
      numero,
      ...(ano !== undefined ? { ano } : {}),
      processo: src.processo_numero_completo || src.processo_numero,
      relator: src.processo_relator || "Conselheiro Relator",
      ...(dataSessao ? { dataSessao } : {}),
      entidade: src.orgao || src.entidade || "NAO_INFORMADA",
      indexacao: serializeTcdfIndexacao(src.jurisprudencia_assunto, src.jurisprudencia_tipo_descricao),
      tese,
      dispositivo,
      rawPayload: src,
    };
  }
}

export function serializeTcdfIndexacao(
  rawAssunto: unknown,
  fallbackTipo?: unknown
): string | undefined {
  const extractOne = (entry: unknown): string => {
    if (entry === null || entry === undefined) return "";
    if (typeof entry === "string" || typeof entry === "number") {
      return cleanHtmlAndNormalize(String(entry));
    }
    if (typeof entry === "object") {
      const obj = entry as Record<string, unknown>;
      const candidate =
        obj.assuntocompleto ??
        obj.assuntoCompleto ??
        obj.descritor ??
        obj.descricao ??
        obj.nome;
      if (typeof candidate === "string" || typeof candidate === "number") {
        return cleanHtmlAndNormalize(String(candidate));
      }
      return "";
    }
    return "";
  };

  const items = Array.isArray(rawAssunto) ? rawAssunto : [rawAssunto];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const text = extractOne(item);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  if (out.length > 0) return out.join(" | ");
  const fb = extractOne(fallbackTipo);
  return fb || undefined;
}

export function normalizeTcdfDate(raw: unknown): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const ms = raw > 1e11 ? raw : raw > 1e8 ? raw * 1000 : NaN;
    if (!Number.isFinite(ms)) return undefined;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : undefined;
  }
  const s = String(raw).trim();
  if (!s) return undefined;
  const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})(?:T|$|\s)/);
  if (isoMatch) return isoMatch[1];
  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s|$)/);
  if (brMatch) return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  if (/^\d{10,13}$/.test(s)) {
    const num = Number(s);
    const ms = s.length >= 13 ? num : num * 1000;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : undefined;
  }
  return undefined;
}
