// ============================================================================
// Conector Oficial TCE-CE (Tribunal de Contas do Estado do Ceará — Onda 3)
// docgov-engine v1.7.14 — Live-First + Paginação searchAfterSort + Triagem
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
  sanitizeQueryForCourt,
  type JurisHttpResponse,
} from "./http_client.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { parseReliableYearValue } from "../precedent_triage_core.ts";
import { triageTcPrecedents, type TcTriageMode } from "../tc_precedent_triage.ts";

function isTceCeWafOrHtml(res: JurisHttpResponse): boolean {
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

function parseRelatorFromConteudo(conteudo?: string): string | undefined {
  if (!conteudo) return undefined;
  const m = conteudo.match(
    /(?:CONSELHEIR[OA]\s+)?RELATOR[A]?\s*[:\-]\s*([^\n\r;|]{4,70})/i
  );
  return m?.[1]?.trim();
}

function inferColegiadoFromTceCe(hit: any): string {
  const nmTipo = String(hit.nmtipodocumento || "").toUpperCase();
  const dsEspecie = String(hit.dsespecie || "").toUpperCase();
  const conteudoFull = String(hit.conteudo || "");
  const header = conteudoFull.slice(0, 3000).toUpperCase();
  const acordamSnippet = (conteudoFull.match(/(?:ACORDAM|DECIDE)[\s\S]{0,400}/i)?.[0] || "").toUpperCase();
  const setor = String(hit.nmsetor || "").toUpperCase();
  const combined = `${nmTipo} ${dsEspecie} ${header} ${acordamSnippet} ${setor}`;

  if (/(?:1[ªa]|PRIMEIRA)\s*C[ÂA]MARA/.test(combined)) return "1ª Câmara";
  if (/(?:2[ªa]|SEGUNDA)\s*C[ÂA]MARA/.test(combined)) return "2ª Câmara";
  if (/DECIS[ÃA]O\s+SINGULAR|DESPACHO\s+SINGULAR|MONOCR[ÁA]TIC/.test(combined)) {
    return "Decisão Singular";
  }
  if (/TRIBUNAL\s+PLENO|PLENO\s+VIRTUAL|\bPLENO\b|\bPLEN[ÁA]RIO\b/.test(combined)) return "Pleno";
  if (/CONSULTA/.test(combined)) return "Pleno";
  return nmTipo ? cleanHtmlAndNormalize(nmTipo) : "Pleno";
}

function extractTceCeDispositivo(conteudoClean: string, fallback: string): string {
  if (conteudoClean) {
    const m = conteudoClean.match(/(?:^|\n)[ \t]*((?:ACORDAM|DECIDE|RESOLVE)\b[\s\S]*)/i);
    if (m && m[1]) {
      return m[1].trim().slice(0, 1500);
    }
  }
  return fallback;
}

export class TceCeProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TCE-CE";
  public readonly tier = "STATE" as const;
  public readonly uf = "CE";
  public readonly envOverrideKey = "DOCGOV_TCE_CE_BASE_URL";
  protected override readonly mockEnvKeys = ["DOCGOV_JURIS_TCE_CE_URL"];
  protected override readonly baseUrlEnvKeys = ["DOCGOV_TCE_CE_BASE_URL"];
  protected override readonly mockFetchStyle = "path" as const;
  protected override readonly notFoundStyle = "null" as const;
  protected override readonly defaultLiveTimeoutMs = 5500;
  protected override readonly defaultFetchTimeoutMs = 7000;

  public readonly liveSmokeQuery = "licitação software";
  public readonly idPatterns = [
    /\bTCE[-_\s]?CE\b/i,
    /\bSUMULA[-_]?TCECE[-_]?\d+\b/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://contexto-api.tce.ce.gov.br";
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

    const { keptHits, triage } = triageTcPrecedents(legacy.hits, query, mode, "TCE-CE");
    return {
      hits: keptHits,
      diagnostic: { ...legacy.diagnostic, hits: keptHits.length },
      tc_triage: triage,
    };
  }

  private async postBuscarJurisprudencia(
    filtros: any[],
    searchAfterSort: unknown,
    timeoutMs: number
  ): Promise<any[]> {
    const url = `${this.getBaseUrl()}/documentos/buscar-jurisprudencia`;
    const body = {
      filtros,
      searchAfterSort: searchAfterSort ?? null,
      buscaPalavraExata: false,
      buscaPesquisaExata: false,
      sort: "desc",
    };

    const res = await this.executeHttp(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      timeoutMs,
    });

    if (isTceCeWafOrHtml(res)) {
      throw new Error(`TCE-CE WAF/HTML 200 OK ou JSON inválido (status ${res.status})`);
    }
    this.assertHttpOk(res, "TCE-CE search");
    return Array.isArray(res.data?.data?.lista) ? res.data.data.lista : [];
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveSearchContext
  ): Promise<RawJurisSearchResult[]> {
    const { cleanQuery } = sanitizeQueryForCourt(query);
    const cleanQ = cleanQuery || query;
    const filtros = [{ query_string: { query: cleanQ } }];

    const page1 = await this.postBuscarJurisprudencia(filtros, null, ctx.timeoutMs);
    const collected = [...page1];

    if (limit > 10 && collected.length < limit && page1.length > 0) {
      const lastHit = page1[page1.length - 1];
      if (lastHit && lastHit.sort !== undefined && lastHit.sort !== null) {
        const page2 = await this.postBuscarJurisprudencia(filtros, lastHit.sort, ctx.timeoutMs);
        const seen = new Set(collected.map((h) => String(h.iddocumento ?? h.nrdocumento ?? "")));
        for (const item of page2) {
          const key = String(item.iddocumento ?? item.nrdocumento ?? "");
          if (key && seen.has(key)) continue;
          if (key) seen.add(key);
          collected.push(item);
        }
      }
    }

    return collected.slice(0, limit).map((hit: any) => this.mapTceCeHit(hit));
  }

  private buildDeterministicFetchFiltros(idOrRef: string): {
    filtros: any[];
    numero?: string;
    ano?: number;
    idDoc?: string;
  } {
    const trimmed = idOrRef.trim();
    const idMatch = trimmed.match(/^TCE[-_]?CE[-_]ID[-_](\d+)$/i) || trimmed.match(/^(\d{5,})$/);
    if (idMatch) {
      return {
        filtros: [{ term: { iddocumento: Number(idMatch[1]) } }],
        idDoc: idMatch[1],
      };
    }

    const parsed = parseCanonicalAcordaoRef(trimmed);
    if (parsed.numero && parsed.ano) {
      return {
        filtros: [
          { term: { nrdocumento: parsed.numero } },
          { term: { nranodocumento: parsed.ano } },
        ],
        numero: parsed.numero,
        ano: parsed.ano,
      };
    }

    const { cleanQuery } = sanitizeQueryForCourt(trimmed);
    return {
      filtros: [{ query_string: { query: cleanQuery || trimmed } }],
      numero: parsed.numero,
      ano: parsed.ano,
    };
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const spec = this.buildDeterministicFetchFiltros(idOrRef);
    const lista = await this.postBuscarJurisprudencia(spec.filtros, null, ctx.timeoutMs);
    if (lista.length === 0) return null;

    let hit = lista[0];
    if (spec.idDoc) {
      const exactId = lista.find((h: any) => String(h.iddocumento) === spec.idDoc);
      if (!exactId) return null;
      hit = exactId;
    } else if (spec.numero) {
      const exact = lista.find(
        (h: any) =>
          String(h.nrdocumento) === spec.numero &&
          (spec.ano === undefined || Number(h.nranodocumento) === spec.ano)
      );
      if (!exact) return null;
      hit = exact;
    }

    const mapped = this.mapTceCeHit(hit);
    const conteudoFull = cleanHtmlAndNormalize(String(hit.conteudo || mapped.tese || ""));
    const ementaText = cleanHtmlAndNormalize(
      String(hit.tesauro_ementa_documento || hit.dssumula || mapped.tese || "")
    );

    const dispositivoFromBody = extractTceCeDispositivo(conteudoFull, "");
    return {
      id: mapped.id || idOrRef,
      court: "TCE-CE",
      exists: true,
      source: "LIVE",
      rawTextOrJson: {
        ...hit,
        id: mapped.id || idOrRef,
        tribunal: "TCE-CE",
        numero: mapped.numero,
        ...(mapped.ano !== undefined ? { ano: mapped.ano } : {}),
        colegiado: mapped.colegiado,
        processo: mapped.processo,
        relator: mapped.relator,
        dataSessao: mapped.dataSessao,
        entidade: mapped.entidade,
        indexacao: mapped.indexacao,
        ementa: ementaText,
        tese: ementaText || mapped.tese,
        dispositivo: dispositivoFromBody || undefined,
        inteiroTeorTexto: conteudoFull,
        rawText: conteudoFull,
      },
    };
  }

  protected mapMockHitToResult(hit: any): RawJurisSearchResult {
    const ano = parseReliableYearValue(hit.ano ?? hit.dataSessao ?? hit.data);
    return {
      id: hit.id || `TCE-CE-${hit.numero || "SN"}${ano !== undefined ? `-${ano}` : ""}`,
      court: "TCE-CE",
      colegiado: hit.colegiado || "Pleno",
      numero: String(hit.numero || "S/N"),
      ...(ano !== undefined ? { ano } : {}),
      processo: hit.processo,
      relator: hit.relator || "Conselheiro Relator",
      dataSessao: hit.dataSessao || hit.data,
      entidade: hit.entidade || hit.jurisdicionado || "NAO_INFORMADA",
      indexacao: hit.indexacao,
      tese: hit.tese || hit.ementa,
      dispositivo: hit.dispositivo,
      rawPayload: hit,
    };
  }

  private mapTceCeHit(hit: any): RawJurisSearchResult {
    const numero = String(hit.nrdocumento || hit.iddocumento || "S/N");
    const dataSessao = hit.dtsessao || hit.dtfinalizado;
    const ano =
      parseReliableYearValue(hit.nranodocumento) ??
      parseReliableYearValue(dataSessao);
    const tipoLabel = cleanHtmlAndNormalize(String(hit.nmtipodocumento || "Acórdão")) || "Acórdão";
    const id = `TCE-CE-${tipoLabel.replace(/\s+/g, "_")}-${numero}${ano !== undefined ? `-${ano}` : ""}`;
    const conteudoClean = cleanHtmlAndNormalize(String(hit.conteudo || ""));
    const teseRaw =
      hit.tesauro_ementa_documento ||
      hit.dssumula ||
      (conteudoClean ? conteudoClean.slice(0, 350) : "");
    const tese = cleanHtmlAndNormalize(String(teseRaw || ""));
    const dispositivo = extractTceCeDispositivo(conteudoClean, tese);
    const relator =
      cleanHtmlAndNormalize(String(hit.nmmembrorelator || "")) ||
      cleanHtmlAndNormalize(String(hit.nmsetor || "")) ||
      parseRelatorFromConteudo(conteudoClean) ||
      "Conselheiro Relator";

    return {
      id,
      court: "TCE-CE",
      colegiado: inferColegiadoFromTceCe(hit),
      numero,
      ...(ano !== undefined ? { ano } : {}),
      processo: hit.nrprocesso || (hit.idprocesso ? String(hit.idprocesso) : undefined),
      relator,
      dataSessao,
      entidade: hit.dsentidade || "NAO_INFORMADA",
      indexacao:
        [hit.nmtipodocumento, hit.dsespecie, hit.dsdocumento]
          .map((x) => (x ? String(x).trim() : ""))
          .filter(Boolean)
          .join(" | ") || undefined,
      tese,
      dispositivo,
      rawPayload: hit,
    };
  }
}
