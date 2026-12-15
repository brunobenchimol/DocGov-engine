// ============================================================================
// Conector Oficial do Tribunal de Contas da União (TCU Provider)
// docgov-engine v1.7.8 — Acórdãos + Súmulas Live (/sumula/documento) + Triagem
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
import {
  parseCanonicalAcordaoRef,
  sanitizeQueryForCourt,
} from "./http_client.ts";
import {
  triageTcuPrecedents,
  type TcuTriageMode,
  type TcuTriageResult,
} from "../tcu_precedent_triage.ts";
import {
  enrichSumulaFetchDoc,
  mapTcuDocToResult,
  normalizeLeadingZeros,
  normalizeTcuDate,
  parseSumulaRef,
  stripHtmlTags,
} from "./tcu_helpers.ts";

export { stripHtmlTags };

export class TcuProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TCU";
  public readonly tier = "FEDERAL" as const;
  public readonly defaultFederal = true;
  public readonly envOverrideKey = "DOCGOV_TCU_BASE_URL";
  protected override readonly mockEnvKeys = ["DOCGOV_JURIS_TCU_URL"];
  protected override readonly baseUrlEnvKeys = ["DOCGOV_TCU_BASE_URL"];
  protected override readonly mockFetchStyle = "path" as const;
  protected override readonly notFoundStyle = "null" as const;
  protected override readonly defaultLiveTimeoutMs = 5000;
  protected override readonly defaultFetchTimeoutMs = 7000;

  public readonly liveSmokeQuery = "orçamento sigiloso padronização";
  public readonly idPatterns = [
    /\bTCU\b/i,
    /\bAcórdão\s+\d+[/_-]\d+[-_\s]*TCU/i,
    /\bSUMULA[-_\s]?TCU[-_\s]?\d{1,4}\b/i,
    /\bS[ÚU]MULA\s+(?:N[º°O.]?\s*)?\d{1,4}\s*[-/\s]\s*TCU\b/i,
    /\bSUMULA-EJURIS-\d+\b/i,
    /^JURISPRUDENCIA-SELECIONADA-\d+/i,
    /^ACORDAO-COMPLETO-\d+/i,
    /pesquisa\.apps\.tcu\.gov\.br/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://pesquisa.apps.tcu.gov.br/rest/publico/base";
  }

  public override async searchWithDiagnostic(
    query: string,
    options?: Partial<SearchJurisOptions>
  ): Promise<{
    hits: RawJurisSearchResult[];
    diagnostic: CourtDiagnostic;
    tcu_triage?: TcuTriageResult;
  }> {
    const mode: TcuTriageMode =
      options?.triage_mode === "raw" || options?.triage_mode === "compare"
        ? options.triage_mode
        : "triaged";
    const legacy = await super.searchWithDiagnostic(query, options);
    if (mode === "raw") return legacy;

    const { keptHits, triage } = triageTcuPrecedents(legacy.hits, query, mode);
    return {
      hits: keptHits,
      diagnostic: { ...legacy.diagnostic, hits: keptHits.length },
      tcu_triage: triage,
    };
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveSearchContext
  ): Promise<RawJurisSearchResult[]> {
    const baseUrl = this.getBaseUrl();
    const { cleanQuery, shortQuery } = sanitizeQueryForCourt(query);
    const queryToUse = cleanQuery || query;

    const urlJurisSel = `${baseUrl}/jurisprudencia-selecionada/documento?termo=${encodeURIComponent(
      queryToUse
    )}&inicio=0&quantidade=${limit}`;
    const urlAcordaoComp = `${baseUrl}/acordao-completo/documento?termo=${encodeURIComponent(
      queryToUse
    )}&inicio=0&quantidade=${limit}`;
    const urlSumula = `${baseUrl}/sumula/documento?termo=${encodeURIComponent(
      queryToUse
    )}&inicio=0&quantidade=${limit}`;

    const [resJuris, resAcordao, resSumula] = await Promise.all([
      this.executeHttp(urlJurisSel, { timeoutMs: ctx.timeoutMs }),
      this.executeHttp(urlAcordaoComp, { timeoutMs: ctx.timeoutMs }),
      this.executeHttp(urlSumula, { timeoutMs: ctx.timeoutMs }),
    ]);

    if (!resJuris.ok && !resAcordao.ok && !resSumula.ok) {
      this.assertHttpOk(resAcordao);
    }

    const docsSumula: any[] =
      resSumula.ok && Array.isArray(resSumula.data?.documentos)
        ? resSumula.data.documentos
        : [];
    const docsJuris: any[] =
      resJuris.ok && Array.isArray(resJuris.data?.documentos)
        ? resJuris.data.documentos
        : [];
    let docsAcordao: any[] =
      resAcordao.ok && Array.isArray(resAcordao.data?.documentos)
        ? resAcordao.data.documentos
        : [];

    if (
      docsSumula.length === 0 &&
      docsJuris.length === 0 &&
      docsAcordao.length === 0 &&
      shortQuery &&
      shortQuery !== queryToUse
    ) {
      const urlShortAcordao = `${baseUrl}/acordao-completo/documento?termo=${encodeURIComponent(
        shortQuery
      )}&inicio=0&quantidade=${limit}`;
      const resShort = await this.executeHttp(urlShortAcordao, {
        timeoutMs: ctx.timeoutMs,
      });
      if (resShort.ok && Array.isArray(resShort.data?.documentos)) {
        docsAcordao = resShort.data.documentos;
      }
    }

    const combinedMap = new Map<string, RawJurisSearchResult>();
    for (const doc of docsSumula) {
      const hit = mapTcuDocToResult(doc);
      combinedMap.set(hit.id, hit);
    }
    for (const doc of docsJuris) {
      const hit = mapTcuDocToResult(doc);
      if (!combinedMap.has(hit.id)) {
        combinedMap.set(hit.id, hit);
      }
    }
    for (const doc of docsAcordao) {
      const hit = mapTcuDocToResult(doc);
      if (!combinedMap.has(hit.id)) {
        combinedMap.set(hit.id, hit);
      }
    }

    return Array.from(combinedMap.values()).slice(0, limit);
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const baseUrl = this.getBaseUrl();
    const parsed = parseCanonicalAcordaoRef(idOrRef);
    const sumulaRef = parseSumulaRef(idOrRef);
    const deadline = Date.now() + ctx.timeoutMs;
    let exactDoc: any = null;
    let lastTransientError: string | null = null;

    const remainingTimeout = (): number => {
      const left = deadline - Date.now();
      return left > 200 ? left : 0;
    };

    const queryTcu = async (url: string): Promise<any[] | null> => {
      const left = remainingTimeout();
      if (left <= 0) {
        throw new Error(lastTransientError || "TCU fetch timeout budget exceeded");
      }
      const res = await this.executeHttp(url, { timeoutMs: left });
      if (res.ok) {
        return Array.isArray(res.data?.documentos) ? res.data.documentos : [];
      }
      if (res.status === 404 || res.status === 400) return [];
      lastTransientError = res.error || `HTTP ${res.status || 0}`;
      return null;
    };

    if (sumulaRef.isSumula) {
      if (sumulaRef.key) {
        const docs = await queryTcu(
          `${baseUrl}/sumula/documento?filtro=KEY:${encodeURIComponent(sumulaRef.key)}`
        );
        if (docs && docs.length > 0) exactDoc = enrichSumulaFetchDoc(docs[0]);
      } else if (sumulaRef.numero) {
        const targetNum = normalizeLeadingZeros(sumulaRef.numero);
        const findMatch = (docs: any[] | null) =>
          docs?.find(
            (d: any) =>
              normalizeLeadingZeros(stripHtmlTags(d.NUMERO || d.numero || "")) === targetNum
          );
        let match = findMatch(
          await queryTcu(
            `${baseUrl}/sumula/documento?filtro=NUMERO:${encodeURIComponent(targetNum)}&inicio=0&quantidade=10`
          )
        );
        if (!match) {
          match = findMatch(
            await queryTcu(
              `${baseUrl}/sumula/documento?termo=${encodeURIComponent(targetNum)}&inicio=0&quantidade=20`
            )
          );
        }
        if (match) exactDoc = enrichSumulaFetchDoc(match);
      }
    }

    if (!exactDoc && idOrRef.toUpperCase().startsWith("JURISPRUDENCIA-SELECIONADA-")) {
      const docs = await queryTcu(
        `${baseUrl}/jurisprudencia-selecionada/documento?filtro=KEY:${encodeURIComponent(idOrRef)}`
      );
      if (docs && docs.length > 0) exactDoc = docs[0];
    } else if (!exactDoc && idOrRef.toUpperCase().startsWith("ACORDAO-COMPLETO-")) {
      const docs = await queryTcu(
        `${baseUrl}/acordao-completo/documento?filtro=KEY:${encodeURIComponent(idOrRef)}`
      );
      if (docs && docs.length > 0) exactDoc = docs[0];
    }

    if (!exactDoc && !sumulaRef.isSumula && parsed.numero && parsed.ano) {
      const docs = await queryTcu(
        `${baseUrl}/acordao-completo/documento?termo=${parsed.numero}/${parsed.ano}&quantidade=20`
      );
      if (docs && docs.length > 0) {
        const matches = docs.filter(
          (d: any) =>
            normalizeLeadingZeros(stripHtmlTags(d.NUMACORDAO || "")) ===
              normalizeLeadingZeros(parsed.numero!) &&
            stripHtmlTags(d.ANOACORDAO || "") === String(parsed.ano)
        );
        if (matches.length > 0) {
          exactDoc = parsed.colegiado
            ? matches.find((d: any) =>
                String(d.COLEGIADO || "")
                  .toLowerCase()
                  .includes(parsed.colegiado!.toLowerCase())
              ) || matches[0]
            : matches[0];
        }
      }
    }

    if (!exactDoc && !sumulaRef.isSumula && !lastTransientError) {
      const docsKeyAc = await queryTcu(
        `${baseUrl}/acordao-completo/documento?filtro=KEY:${encodeURIComponent(idOrRef)}`
      );
      if (docsKeyAc && docsKeyAc.length > 0) {
        exactDoc = docsKeyAc[0];
      } else {
        const docsKeyJur = await queryTcu(
          `${baseUrl}/jurisprudencia-selecionada/documento?filtro=KEY:${encodeURIComponent(idOrRef)}`
        );
        if (docsKeyJur && docsKeyJur.length > 0) exactDoc = docsKeyJur[0];
      }
    }

    if (!exactDoc && !sumulaRef.isSumula && !lastTransientError) {
      const docsFb = await queryTcu(
        `${baseUrl}/acordao-completo/documento?termo=${encodeURIComponent(idOrRef)}&quantidade=5`
      );
      if (docsFb && docsFb.length > 0) exactDoc = docsFb[0];
    }

    if (!exactDoc && lastTransientError) {
      throw new Error(lastTransientError);
    }

    if (!exactDoc) return null;

    const normalizedDate = normalizeTcuDate(
      exactDoc.dataSessao || exactDoc.DATASESSAO || exactDoc.DATASESSAOFORMATADA || exactDoc.data
    );
    const finalDoc = normalizedDate ? { ...exactDoc, dataSessao: normalizedDate } : exactDoc;

    return {
      id: idOrRef,
      court: "TCU",
      exists: true,
      source: "LIVE",
      rawTextOrJson: finalDoc,
    };
  }

  protected mapMockHitToResult(raw: any): RawJurisSearchResult {
    return mapTcuDocToResult(raw);
  }
}
