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
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { parseReliableYearValue } from "../precedent_triage_core.ts";
import {
  triageTcuPrecedents,
  type TcuTriageMode,
  type TcuTriageResult,
} from "../tcu_precedent_triage.ts";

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
    /\bSUMULA-EJURIS-\d+\b/i,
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
      const hit = this.mapTcuDocToResult(doc);
      combinedMap.set(hit.id, hit);
    }
    for (const doc of docsJuris) {
      const hit = this.mapTcuDocToResult(doc);
      if (!combinedMap.has(hit.id)) {
        combinedMap.set(hit.id, hit);
      }
    }
    for (const doc of docsAcordao) {
      const hit = this.mapTcuDocToResult(doc);
      if (!combinedMap.has(hit.id)) {
        combinedMap.set(hit.id, hit);
      }
    }

    return Array.from(combinedMap.values()).slice(0, limit);
  }

  private parseSumulaRef(idOrRef: string): { isSumula: boolean; key?: string; numero?: string } {
    const clean = idOrRef.trim();
    if (/^SUMULA-EJURIS-/i.test(clean)) {
      return { isSumula: true, key: clean.toUpperCase() };
    }
    const m = clean.match(
      /(?:SUMULA[-_\s]?TCU[-_\s]?|S[ÚU]MULA\s+(?:TCU\s+)?(?:N[º°]?\s*)?)0*(\d{1,4})\b/i
    );
    if (m) {
      return { isSumula: true, numero: String(parseInt(m[1], 10)) };
    }
    return { isSumula: false };
  }

  private enrichSumulaFetchDoc(doc: any): any {
    const cab = cleanHtmlAndNormalize(doc.CABECALHO || doc.ENUNCIADO || doc.enunciado || "");
    const excerto = cleanHtmlAndNormalize(doc.EXCERTO || "");
    const vigenteFlag = doc.VIGENTE !== undefined ? String(doc.VIGENTE).toLowerCase() !== "false" : true;
    return {
      ...doc,
      tribunal: "TCU",
      colegiado: doc.COLEGIADO || doc.colegiado || "Plenário",
      numero: String(doc.NUMERO || doc.numero || "S/N"),
      ano: parseReliableYearValue(doc.ANOAPROVACAO ?? doc.DATASESSAOFORMATADA ?? doc.DATASESSAO),
      relator: doc.RELATOR || doc.AUTORTESE || doc.relator || "Ministro Relator",
      dataSessao: doc.DATASESSAO || doc.DATASESSAOFORMATADA || doc.dataSessao,
      enunciado: cab || cleanHtmlAndNormalize(doc.TITULO || ""),
      voto: excerto,
      dispositivo: `${cab}${vigenteFlag ? "" : " [SÚMULA NÃO VIGENTE/REVOGADA]"}`,
      VIGENTE: vigenteFlag ? "true" : "false",
    };
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const baseUrl = this.getBaseUrl();
    const parsed = parseCanonicalAcordaoRef(idOrRef);
    const sumulaRef = this.parseSumulaRef(idOrRef);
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
        if (docs && docs.length > 0) exactDoc = this.enrichSumulaFetchDoc(docs[0]);
      } else if (sumulaRef.numero) {
        const docs = await queryTcu(
          `${baseUrl}/sumula/documento?termo=${encodeURIComponent(sumulaRef.numero)}&inicio=0&quantidade=10`
        );
        if (docs && docs.length > 0) {
          const match = docs.find(
            (d: any) =>
              String(d.NUMERO || d.numero || "").replace(/^0+/, "").trim() === sumulaRef.numero
          );
          if (match) exactDoc = this.enrichSumulaFetchDoc(match);
        }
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
            String(d.NUMACORDAO || "").trim() === parsed.numero &&
            String(d.ANOACORDAO || "").trim() === String(parsed.ano)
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

    return {
      id: idOrRef,
      court: "TCU",
      exists: true,
      source: "LIVE",
      rawTextOrJson: exactDoc,
    };
  }

  protected mapMockHitToResult(raw: any): RawJurisSearchResult {
    return this.mapTcuDocToResult(raw);
  }

  private mapTcuDocToResult(doc: any): RawJurisSearchResult {
    const isSumula =
      Boolean(doc.CABECALHO !== undefined && !doc.NUMACORDAO) ||
      /^SUMULA-/i.test(String(doc.KEY || "")) ||
      /^S[ÚU]MULA\s+(?:TCU\s+)?\d+/i.test(String(doc.TITULO || ""));

    if (isSumula) {
      const numStr = String(doc.NUMERO || doc.numero || "").trim();
      const numNorm = numStr ? String(parseInt(numStr, 10) || numStr) : "SN";
      const id =
        numNorm !== "SN"
          ? `SUMULA-TCU-${numNorm.padStart(3, "0")}`
          : doc.KEY || doc.id || "SUMULA-TCU-SN";
      const col = doc.COLEGIADO || doc.colegiado || "Plenário";
      const dataSessao = doc.DATASESSAO || doc.DATASESSAOFORMATADA || doc.dataSessao || doc.data;
      const ano = parseReliableYearValue(doc.ANOAPROVACAO ?? dataSessao ?? doc.ano);
      const enunciadoClean = cleanHtmlAndNormalize(
        doc.CABECALHO || doc.ENUNCIADO || doc.enunciado || doc.tese || doc.TITULO || ""
      );
      const excertoClean = cleanHtmlAndNormalize(doc.EXCERTO || "");
      const vigenteVal =
        doc.VIGENTE !== undefined
          ? String(doc.VIGENTE).toLowerCase() !== "false"
          : doc.vigente !== false;
      const indexacao = [
        doc.INDEXACAO || doc.indexacao,
        cleanHtmlAndNormalize([doc.AREA, doc.TEMA, doc.SUBTEMA].filter(Boolean).join(" / ")),
        vigenteVal ? "VIGENTE" : "NAO_VIGENTE",
      ]
        .filter(Boolean)
        .join(" / ");

      return {
        id,
        court: "TCU",
        colegiado: col,
        numero: numNorm,
        ...(ano !== undefined ? { ano } : {}),
        relator: doc.RELATOR || doc.AUTORTESE || doc.relator,
        ...(dataSessao ? { dataSessao } : {}),
        entidade: "NAO_INFORMADA",
        indexacao,
        tese: enunciadoClean,
        dispositivo: `${enunciadoClean}${vigenteVal ? "" : " [SÚMULA NÃO VIGENTE/REVOGADA]"}${
          excertoClean ? `\n${excertoClean}` : ""
        }`,
        rawPayload: doc,
      };
    }

    const num = doc.NUMACORDAO || doc.numeroAcordao || doc.numero;
    const rawAno = doc.ANOACORDAO ?? doc.anoAcordao ?? doc.ano;
    const parsedAno =
      rawAno !== undefined && rawAno !== null && rawAno !== ""
        ? Number(rawAno)
        : undefined;
    const ano = parsedAno !== undefined && Number.isFinite(parsedAno) ? parsedAno : undefined;
    const col = doc.COLEGIADO || doc.colegiado || "Plenário";
    const id =
      num && ano !== undefined && num !== "S/N"
        ? `Acórdão ${num}/${ano}-TCU-${col}`
        : doc.KEY ||
          doc.id ||
          `ACORDAO-TCU-${num || "SN"}${ano !== undefined ? `-${ano}` : ""}-${String(col)
            .toUpperCase()
            .replace(/\s+/g, "_")}`;

    const procRaw = doc.PROC || doc.processo || "";
    const procClean = procRaw.replace(/<[^>]+>/g, "").trim() || undefined;

    const rawEntidade = Array.isArray(doc.ENTIDADE)
      ? doc.ENTIDADE.join("; ")
      : doc.ENTIDADE || doc.unidadeJurisdicionada || doc.entidade;

    const tese =
      doc.ENUNCIADO ||
      doc.enunciado ||
      doc.SUMARIO ||
      doc.sumario ||
      doc.tese ||
      doc.ASSUNTO;

    const indexacao =
      doc.INDEXACAO ||
      doc.indexacao ||
      [doc.AREA, doc.TEMA, doc.SUBTEMA].filter(Boolean).join(" / ");

    return {
      id,
      court: "TCU",
      colegiado: col,
      numero: num !== undefined && num !== null ? String(num) : undefined,
      ...(ano !== undefined ? { ano } : {}),
      processo: procClean,
      relator: doc.RELATOR || doc.relator || doc.AUTORTESE,
      dataSessao: doc.DATASESSAO || doc.dataSessao || doc.DATASESSAOFORMATADA || doc.data,
      entidade: rawEntidade || "NAO_INFORMADA",
      indexacao,
      tese: typeof tese === "string" ? cleanHtmlAndNormalize(tese) : tese,
      dispositivo: doc.ACORDAO || doc.acordao || doc.dispositivo,
      rawPayload: doc,
    };
  }
}
