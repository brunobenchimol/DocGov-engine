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
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { parseReliableYearValue } from "../precedent_triage_core.ts";
import { triageStfPrecedents, type StfTriageMode } from "../stf_precedent_triage.ts";

export const STF_SEARCH_FIELDS = [
  "ementa_texto^4",
  "documental_tese_texto^5",
  "documental_tese_tema_texto^5",
  "sumula_texto^5",
  "documental_indexacao_texto^2",
] as const;

const STF_PERMALINK_BASE = "https://jurisprudencia.stf.jus.br/pages/search";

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

export function buildStfPermalink(id: string): string {
  return `${STF_PERMALINK_BASE}/${encodeURIComponent(id)}/false`;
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
    /\b(?:SV|SUMULA[-_]VINCULANTE|SUMULA[-_]STF)[-_]?\d+\b/i,
    /\bSTF[-_]TEMA[-_]\d+\b/i,
    /^(?:STF[-_])?seq[-_]?sumula[-_a-z0-9]+$/i,
    /^STF[-_]sumula[-_](?:vinculante[-_])?\d+$/i,
    /^(?:STF[-_])?sjur[-_a-z0-9]+$/i,
    /\bsjur\d+\b/i,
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
      (h: any) => this.mapStfHitToResult({ ...(h._source || h), base: (h._source || h).base || "sumulas" })
    );
    const acordaoHits = (resAcordaos.ok ? resAcordaos.data?.result?.hits?.hits || [] : []).map(
      (h: any) => this.mapStfHitToResult({ ...(h._source || h), base: (h._source || h).base || "acordaos" })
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

  private buildFetchPlan(idOrRef: string): {
    bases: Array<"sumulas" | "acordaos" | "decisoes">;
    should: any[];
    preferVinculante?: boolean;
  } {
    const trimmed = idOrRef.trim();
    const strippedPrefix = trimmed.replace(/^STF[-_]/i, "").trim();

    if (/^seq[-_]?sumula[-_a-z0-9]+$/i.test(strippedPrefix)) {
      return {
        bases: ["sumulas"],
        should: [
          { term: { _id: strippedPrefix } },
          { term: { id: strippedPrefix } },
        ],
      };
    }

    if (/^sjur[-_a-z0-9]+$/i.test(strippedPrefix)) {
      return {
        bases: ["acordaos", "decisoes"],
        should: [
          { term: { _id: strippedPrefix } },
          { term: { id: strippedPrefix } },
        ],
      };
    }

    const isSv = /\b(?:sv|sumula[-_\s]?vinculante)\b/i.test(strippedPrefix);
    const isSumula = isSv || /\bs[úu]mula\b/i.test(strippedPrefix) || /^sumula[-_]/i.test(strippedPrefix);
    const sumulaNumMatch = strippedPrefix.match(/(?:sv|s[úu]mula[-_\s]?(?:vinculante|stf)?)[-_:\s]*(\d+)/i);

    const idCandidates =
      strippedPrefix && strippedPrefix !== trimmed ? [strippedPrefix, trimmed] : [trimmed];
    const should: any[] = idCandidates.flatMap((cand) => [
      { term: { _id: cand } },
      { term: { id: cand } },
    ]);

    if (isSumula && sumulaNumMatch) {
      const num = Number(sumulaNumMatch[1]);
      if (Number.isFinite(num)) {
        should.push({ term: { sumula_numero: num } });
      }
      const tituloAlt = isSv
        ? `Súmula Vinculante ${sumulaNumMatch[1]}`
        : `Súmula ${sumulaNumMatch[1]}`;
      should.push({ match_phrase: { titulo: tituloAlt } });
      return { bases: ["sumulas"], should, preferVinculante: isSv };
    }

    const tituloNorm = strippedPrefix.replace(/[-_]+/g, " ").trim();
    if (tituloNorm && tituloNorm !== trimmed) {
      should.push({ match_phrase: { titulo: tituloNorm } });
    }
    should.push({ match_phrase: { titulo: trimmed } });

    if (isSumula) return { bases: ["sumulas", "acordaos"], should };
    if (/^decis(?:ao|oes)[-_]/i.test(strippedPrefix)) return { bases: ["decisoes", "acordaos"], should };
    return { bases: ["acordaos", "sumulas", "decisoes"], should };
  }

  private async fetchInBase(
    endpoint: string,
    base: "sumulas" | "acordaos" | "decisoes",
    should: any[],
    timeoutMs: number
  ): Promise<any[]> {
    const bodyPayload = {
      query: {
        bool: {
          should,
          minimum_should_match: 1,
          filter: [{ term: { base } }],
        },
      },
      size: 5,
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
    const plan = this.buildFetchPlan(idOrRef);

    for (const base of plan.bases) {
      const rawHits = await this.fetchInBase(endpoint, base, plan.should, ctx.timeoutMs);
      if (rawHits.length === 0) continue;

      const selectedHit =
        plan.preferVinculante !== undefined
          ? rawHits.find((h: any) => Boolean((h._source || h).is_vinculante) === plan.preferVinculante) ||
            rawHits[0]
          : rawHits[0];
      const item = selectedHit._source || selectedHit;
      const normalized = this.buildNormalizedFetchPayload(item, idOrRef, base);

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

  private buildNormalizedFetchPayload(
    item: any,
    idOrRef: string,
    queriedBase: string
  ): Record<string, any> {
    const mapped = this.mapStfHitToResult({ ...item, base: item.base || queriedBase });
    const rawInteiro = typeof item.inteiro_teor_texto === "string" ? item.inteiro_teor_texto.trim() : "";
    const isSumula = (item.base || queriedBase) === "sumulas" || Boolean(item.sumula_texto);

    let fullText = rawInteiro;
    if (!fullText) {
      if (isSumula) {
        const parts = [
          item.titulo ? `TÍTULO: ${cleanHtmlAndNormalize(String(item.titulo))}` : "",
          item.sumula_texto ? `ENUNCIADO: ${cleanHtmlAndNormalize(String(item.sumula_texto))}` : "",
          item.situacao_sumula ? `SITUAÇÃO: ${cleanHtmlAndNormalize(String(item.situacao_sumula))}` : "",
          item.processo_precedente_texto
            ? `PRECEDENTES: ${cleanHtmlAndNormalize(String(item.processo_precedente_texto))}`
            : "",
          item.documental_observacao_texto
            ? `OBSERVAÇÕES: ${cleanHtmlAndNormalize(String(item.documental_observacao_texto))}`
            : "",
        ].filter(Boolean);
        fullText = parts.join("\n\n");
      } else {
        const parts = [
          item.ementa_texto ? `EMENTA:\n${cleanHtmlAndNormalize(String(item.ementa_texto))}` : "",
          item.decisao_texto ? `DECISÃO:\n${cleanHtmlAndNormalize(String(item.decisao_texto))}` : "",
          item.documental_tese_texto
            ? `TESE FIXADA:\n${cleanHtmlAndNormalize(String(item.documental_tese_texto))}`
            : "",
          item.acordao_ata ? `ACÓRDÃO:\n${cleanHtmlAndNormalize(String(item.acordao_ata))}` : "",
        ].filter(Boolean);
        fullText = parts.join("\n\n");
      }
    }

    const situacao = String(item.situacao_sumula || "");
    const isInactive = /cancelad[ao]|superad[ao]|publica[çc][ãa]o\s+suspensa|revogad[ao]/i.test(
      situacao
    );

    const relatorioExtra = isSumula
      ? [
          item.situacao_sumula ? `Situação: ${cleanHtmlAndNormalize(String(item.situacao_sumula))}` : "",
          item.processo_precedente_texto
            ? `Precedentes: ${cleanHtmlAndNormalize(String(item.processo_precedente_texto))}`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n")
      : !rawInteiro && item.ementa_texto
      ? cleanHtmlAndNormalize(String(item.ementa_texto))
      : undefined;
    const votoExtra = isSumula
      ? item.documental_observacao_texto
        ? cleanHtmlAndNormalize(String(item.documental_observacao_texto))
        : undefined
      : !rawInteiro && item.documental_tese_texto
      ? cleanHtmlAndNormalize(String(item.documental_tese_texto))
      : undefined;

    return {
      ...item,
      id: mapped.id || idOrRef,
      tribunal: "STF",
      numero: mapped.numero,
      ...(mapped.ano !== undefined ? { ano: mapped.ano } : {}),
      colegiado: mapped.colegiado,
      processo: mapped.processo,
      relator: mapped.relator,
      dataSessao: mapped.dataSessao,
      entidade: mapped.entidade,
      indexacao: mapped.indexacao,
      ementa: cleanHtmlAndNormalize(String(item.ementa_texto || item.sumula_texto || mapped.tese || "")),
      tese: mapped.tese,
      dispositivo: cleanHtmlAndNormalize(
        String(item.decisao_texto || item.acordao_ata || mapped.dispositivo || "")
      ),
      ...(relatorioExtra ? { relatorio: relatorioExtra } : {}),
      ...(votoExtra ? { voto: votoExtra } : {}),
      inteiroTeorTexto: fullText,
      rawText: fullText,
      permalink: buildStfPermalink(mapped.id || idOrRef),
      ...(situacao ? { vigente: !isInactive, revogado: isInactive } : {}),
    };
  }

  protected mapMockHitToResult(raw: any): RawJurisSearchResult {
    return this.mapStfHitToResult(raw);
  }

  private mapStfHitToResult(hit: any): RawJurisSearchResult {
    const id = String(
      hit.id || hit.dg_unique || `STF-${hit.titulo || hit.sumula_numero || hit.numero || "ACORDAO"}`
    );
    const num = hit.sumula_numero ?? hit.processo_numero ?? hit.numero ?? "S/N";
    const dataStr = hit.julgamento_data || hit.publicacao_data || hit.dataSessao;
    const ano =
      parseReliableYearValue(dataStr) ??
      parseReliableYearValue(hit.ano);
    const base = String(hit.base || "").toLowerCase();
    const col =
      hit.orgao_julgador ||
      hit.colegiado ||
      (base === "decisoes"
        ? "Decisão Monocrática"
        : base === "novo_informativo" || base === "informativos"
        ? "NAO_INFORMADO"
        : "Tribunal Pleno");

    const rawTese =
      hit.documental_tese_texto ||
      hit.sumula_texto ||
      hit.ementa_texto ||
      hit.tese ||
      hit.ementa ||
      "";
    const tese = typeof rawTese === "string" ? cleanHtmlAndNormalize(rawTese) : String(rawTese || "");
    const rawDisp = hit.decisao_texto || hit.acordao_ata || hit.dispositivo;

    return {
      id,
      court: "STF",
      colegiado: col,
      numero: String(num),
      ...(ano !== undefined ? { ano } : {}),
      processo: hit.titulo || hit.processo || `STF ${num}`,
      relator:
        hit.relator_acordao_nome ||
        hit.relator_processo_nome ||
        hit.relator ||
        "Ministro Relator",
      dataSessao: dataStr,
      entidade: hit.partes_lista_texto || hit.entidade || hit.partes || "NAO_INFORMADA",
      indexacao:
        hit.documental_indexacao_texto ||
        hit.documental_assunto_texto ||
        hit.indexacao,
      tese,
      dispositivo: typeof rawDisp === "string" ? cleanHtmlAndNormalize(rawDisp) : rawDisp,
      rawPayload: {
        ...hit,
        permalink: hit.permalink || buildStfPermalink(id),
      },
    };
  }
}
