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

export function stripHtmlTags(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLeadingZeros(num: string): string {
  return num.trim().replace(/^0+(?=\d)/, "");
}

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
    const m =
      clean.match(
        /(?:SUMULA[-_\s]?TCU[-_\s]?|S[ÚU]MULA\s+(?:TCU\s+)?(?:N[º°O.]?\s*)?)0*(\d{1,4})\b/i
      ) ||
      clean.match(/S[ÚU]MULA\s+(?:N[º°O.]?\s*)?0*(\d{1,4})\s*[-/\s]*TCU\b/i);
    if (m) {
      return { isSumula: true, numero: normalizeLeadingZeros(m[1]) };
    }
    return { isSumula: false };
  }

  private enrichSumulaFetchDoc(doc: any): any {
    const cab = cleanHtmlAndNormalize(doc.CABECALHO || doc.ENUNCIADO || doc.enunciado || "");
    const excerto = cleanHtmlAndNormalize(doc.EXCERTO || "");
    const paradigma = stripHtmlTags(doc.ACORDAO || doc.PARADIGMA || doc.PRECEDENTES || doc.REFERENCIA || "");
    const vigenteFlag = doc.VIGENTE !== undefined ? String(doc.VIGENTE).toLowerCase() !== "false" : true;
    const numeroClean = normalizeLeadingZeros(stripHtmlTags(doc.NUMERO || doc.numero || "")) || "S/N";
    const votoParts = [excerto, paradigma && !excerto.includes(paradigma) ? `Acórdão Paradigma: ${paradigma}` : ""]
      .filter(Boolean)
      .join("\n\n");
    const cleanIndexacao = [
      stripHtmlTags(doc.INDEXACAO || doc.indexacao || ""),
      stripHtmlTags([doc.AREA, doc.TEMA, doc.SUBTEMA].filter(Boolean).join(" / ")),
    ]
      .filter(Boolean)
      .join(" / ");
    return {
      ...doc,
      tribunal: "TCU",
      colegiado: stripHtmlTags(doc.COLEGIADO || doc.colegiado || "") || "Plenário",
      numero: numeroClean,
      ano: parseReliableYearValue(
        doc.ANOAPROVACAO ?? stripHtmlTags(doc.DATASESSAOFORMATADA || doc.DATASESSAO || "")
      ),
      relator: stripHtmlTags(doc.RELATOR || doc.AUTORTESE || doc.relator || "") || "Ministro Relator",
      dataSessao: stripHtmlTags(doc.DATASESSAO || doc.DATASESSAOFORMATADA || doc.dataSessao || "") || undefined,
      INDEXACAO: cleanIndexacao || undefined,
      indexacao: cleanIndexacao || undefined,
      TITULO: stripHtmlTags(doc.TITULO || "") || undefined,
      CABECALHO: cab || undefined,
      EXCERTO: excerto || undefined,
      enunciado: cab || stripHtmlTags(doc.TITULO || ""),
      voto: votoParts,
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
        if (match) exactDoc = this.enrichSumulaFetchDoc(match);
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
    const keyClean = stripHtmlTags(doc.KEY || doc.id || "");
    const tituloClean = stripHtmlTags(doc.TITULO || doc.title || "");
    const isSumula =
      Boolean(doc.CABECALHO !== undefined && !doc.NUMACORDAO) ||
      /^SUMULA-/i.test(keyClean) ||
      /^S[ÚU]MULA\s+(?:TCU\s+)?\d+/i.test(tituloClean);

    if (isSumula) {
      const numStr = stripHtmlTags(doc.NUMERO || doc.numero || "");
      const numNorm = numStr ? normalizeLeadingZeros(numStr) : "SN";
      const id =
        numNorm !== "SN"
          ? `SUMULA-TCU-${numNorm.padStart(3, "0")}`
          : keyClean || "SUMULA-TCU-SN";
      const col = stripHtmlTags(doc.COLEGIADO || doc.colegiado || "") || "Plenário";
      const dataSessao =
        stripHtmlTags(doc.DATASESSAO || doc.DATASESSAOFORMATADA || doc.dataSessao || doc.data || "") ||
        undefined;
      const ano = parseReliableYearValue(doc.ANOAPROVACAO ?? dataSessao ?? doc.ano);
      const enunciadoClean = cleanHtmlAndNormalize(
        doc.CABECALHO || doc.ENUNCIADO || doc.enunciado || doc.tese || tituloClean || ""
      );
      const excertoClean = cleanHtmlAndNormalize(doc.EXCERTO || "");
      const vigenteVal =
        doc.VIGENTE !== undefined
          ? String(doc.VIGENTE).toLowerCase() !== "false"
          : doc.vigente !== false;
      const indexacao = [
        stripHtmlTags(doc.INDEXACAO || doc.indexacao || ""),
        stripHtmlTags([doc.AREA, doc.TEMA, doc.SUBTEMA].filter(Boolean).join(" / ")),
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
        relator: stripHtmlTags(doc.RELATOR || doc.AUTORTESE || doc.relator || "") || undefined,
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

    const num = stripHtmlTags(doc.NUMACORDAO || doc.numeroAcordao || doc.numero || "");
    const rawAno = stripHtmlTags(doc.ANOACORDAO ?? doc.anoAcordao ?? doc.ano ?? "");
    const parsedAno = rawAno !== "" ? Number(rawAno) : undefined;
    const ano = parsedAno !== undefined && Number.isFinite(parsedAno) ? parsedAno : undefined;
    const col = stripHtmlTags(doc.COLEGIADO || doc.colegiado || "") || "Plenário";
    const id =
      num && ano !== undefined && num !== "S/N"
        ? `Acórdão ${num}/${ano}-TCU-${col}`
        : keyClean ||
          `ACORDAO-TCU-${num || "SN"}${ano !== undefined ? `-${ano}` : ""}-${String(col)
            .toUpperCase()
            .replace(/\s+/g, "_")}`;

    const procClean = stripHtmlTags(doc.PROC || doc.processo || "") || undefined;
    const rawEntidade = Array.isArray(doc.ENTIDADE)
      ? doc.ENTIDADE.map((e: unknown) => stripHtmlTags(e)).filter(Boolean).join("; ")
      : stripHtmlTags(doc.ENTIDADE || doc.unidadeJurisdicionada || doc.entidade || "");

    const tese =
      doc.ENUNCIADO ||
      doc.enunciado ||
      doc.SUMARIO ||
      doc.sumario ||
      doc.tese ||
      doc.ASSUNTO;

    const indexacao =
      stripHtmlTags(doc.INDEXACAO || doc.indexacao || "") ||
      stripHtmlTags([doc.AREA, doc.TEMA, doc.SUBTEMA].filter(Boolean).join(" / "));

    const rawDisp = doc.ACORDAO || doc.acordao || doc.dispositivo;
    return {
      id,
      court: "TCU",
      colegiado: col,
      numero: num || undefined,
      ...(ano !== undefined ? { ano } : {}),
      processo: procClean,
      relator: stripHtmlTags(doc.RELATOR || doc.relator || doc.AUTORTESE || "") || undefined,
      dataSessao:
        stripHtmlTags(doc.DATASESSAO || doc.dataSessao || doc.DATASESSAOFORMATADA || doc.data || "") ||
        undefined,
      entidade: rawEntidade || "NAO_INFORMADA",
      indexacao,
      tese: typeof tese === "string" ? cleanHtmlAndNormalize(tese) : tese,
      dispositivo: typeof rawDisp === "string" ? cleanHtmlAndNormalize(rawDisp) : rawDisp,
      rawPayload: doc,
    };
  }
}
