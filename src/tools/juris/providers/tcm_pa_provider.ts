// ============================================================================
// Conector Oficial do Tribunal de Contas dos Municípios do Pará (TCM-PA — Onda 4)
// docgov-engine — providers/tcm_pa_provider.ts (WP Live-First: legislacao-e-atos + posts)
// ============================================================================

import type {
  CourtDiagnostic,
  RawJurisFetchResult,
  RawJurisSearchResult,
  SearchJurisOptions,
  TcTriageResult,
} from "../types.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { truncateCleanBoundary } from "../anatomical_markdown.ts";
import { triageTcPrecedents, type TcTriageMode } from "../tc_precedent_triage.ts";
import {
  BaseJurisdictionProvider,
  type LiveFetchContext,
  type LiveSearchContext,
} from "./base_provider.ts";
import { sanitizeQueryForCourt } from "./http_client.ts";
import { normalizeTcmPaId } from "./tcm_pa_catalog.ts";

type TcmPaWpEndpoint = "legislacao-e-atos" | "posts";

interface TcmPaActLookup {
  species: "ACORDAO" | "RESOLUCAO" | "IN" | "CONSULTA" | "SUMULA";
  numero: string;
  ano?: string;
  canonicalId: string;
}

const WP_FIELDS = "id,date,link,title,excerpt,content,type";

function normalizeIsoDate(raw?: unknown): string | undefined {
  if (!raw) return undefined;
  const m = String(raw).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : undefined;
}

function normalizeNumDigits(raw: string): string {
  const stripped = raw.replace(/\./g, "").replace(/^0+(?=\d)/, "");
  return stripped || "0";
}

function detectAtoIndexTag(title: string): string {
  if (/\bS[ÚU]MULA\b/i.test(title)) return "SUMULA";
  if (/\bPREJULGADO\b/i.test(title)) return "PREJULGADO";
  if (/\bRESOLU[ÇC][ÃA]O\b/i.test(title)) return "RESOLUCAO";
  if (/INSTRU[ÇC][ÃA]O\s+NORMATIVA|\bIN\s*(?:N[º°.]?\s*)?\d+/i.test(title)) return "INSTRUCAO_NORMATIVA";
  if (/\bCONSULTA\b/i.test(title)) return "CONSULTA";
  if (/\bAC[ÓO]RD[ÃA]O\b/i.test(title)) return "ACORDAO";
  return "ATO_OFICIAL";
}

function resolveEspecieLabel(tagOrSpecies: string): string {
  const u = tagOrSpecies.toUpperCase();
  if (u === "RESOLUCAO") return "Resolução";
  if (u === "ACORDAO") return "Acórdão";
  if (u === "IN" || u === "INSTRUCAO_NORMATIVA") return "Instrução Normativa";
  if (u === "CONSULTA") return "Consulta";
  if (u === "SUMULA") return "Súmula";
  if (u === "PREJULGADO") return "Prejulgado";
  return "Ato Oficial";
}

function extractActIdentity(
  title: string,
  wpId: string | number,
  fallbackAno?: number,
  actLookup?: TcmPaActLookup
): { especie: string; numero: string; ano?: number } {
  const tag = actLookup?.species || detectAtoIndexTag(title);
  const especie = resolveEspecieLabel(tag);
  if (actLookup) {
    const parsedAno = actLookup.ano ? parseInt(actLookup.ano, 10) : fallbackAno;
    return {
      especie,
      numero: normalizeNumDigits(actLookup.numero),
      ...(parsedAno !== undefined && Number.isFinite(parsedAno) ? { ano: parsedAno } : {}),
    };
  }
  const pairMatch = title.match(
    /(?:Resolu[çc][ãa]o|Ac[óo]rd[aã]o|Instru[çc][ãa]o\s+Normativa|IN|Consulta|S[úu]mula|Prejulgado)\s*(?:n[º°.]?\s*)?(\d{1,3}(?:\.\d{3})+|\d{1,8})\s*[/-]\s*(\d{2,4})/i
  );
  if (pairMatch) {
    const rawAno = pairMatch[2]!.length === 2 ? `20${pairMatch[2]}` : pairMatch[2]!;
    const parsedAno = parseInt(rawAno, 10);
    return {
      especie,
      numero: normalizeNumDigits(pairMatch[1]!),
      ...(Number.isFinite(parsedAno) ? { ano: parsedAno } : {}),
    };
  }
  const singleMatch = title.match(
    /(?:Resolu[çc][ãa]o|Ac[óo]rd[aã]o|Instru[çc][ãa]o\s+Normativa|IN|Consulta|S[úu]mula|Prejulgado)\s*(?:n[º°.]?\s*)?(\d{1,3}(?:\.\d{3})+|\d{1,8})/i
  );
  const yearMatch = title.match(/\bde\s+(\d{4})\b/i);
  const derivedAno = yearMatch ? parseInt(yearMatch[1]!, 10) : fallbackAno;
  return {
    especie,
    numero: singleMatch ? normalizeNumDigits(singleMatch[1]!) : String(wpId),
    ...(derivedAno !== undefined && Number.isFinite(derivedAno) ? { ano: derivedAno } : {}),
  };
}

function parseNamedActLookup(normalizedId: string): TcmPaActLookup | null {
  const ac = normalizedId.match(/^TCM-PA-ACORDAO-(\d+)(?:-(\d{4}))?$/i);
  if (ac) return { species: "ACORDAO", numero: ac[1]!, ano: ac[2], canonicalId: normalizedId };
  const res = normalizedId.match(/^TCM-PA-RESOLUCAO-(\d+)(?:-(\d{4}))?$/i);
  if (res) return { species: "RESOLUCAO", numero: res[1]!, ano: res[2], canonicalId: normalizedId };
  const ins = normalizedId.match(/^TCM-PA-IN-(\d+)(?:-(\d{4}))?$/i);
  if (ins) return { species: "IN", numero: ins[1]!, ano: ins[2], canonicalId: normalizedId };
  const cons = normalizedId.match(/^TCM-PA-CONSULTA-(\d+)(?:-(\d{4}))?$/i);
  if (cons) return { species: "CONSULTA", numero: cons[1]!, ano: cons[2], canonicalId: normalizedId };
  const sum = normalizedId.match(/^TCM-PA-SUMULA-(\d+)$/i);
  if (sum) return { species: "SUMULA", numero: sum[1]!, canonicalId: normalizedId };
  return null;
}

function buildActSearchTerm(lookup: TcmPaActLookup): string {
  const labelMap: Record<TcmPaActLookup["species"], string> = {
    ACORDAO: "Acórdão",
    RESOLUCAO: "Resolução",
    IN: "Instrução Normativa",
    CONSULTA: "Consulta",
    SUMULA: "Súmula",
  };
  return lookup.ano ? `${labelMap[lookup.species]} ${lookup.numero}/${lookup.ano}` : `${labelMap[lookup.species]} ${lookup.numero}`;
}

function matchesActStrictlyInTitle(decodedTitle: string, lookup: TcmPaActLookup): boolean {
  if (!decodedTitle) return false;
  const speciesReMap: Record<TcmPaActLookup["species"], RegExp> = {
    ACORDAO: /\bAC[ÓO]RD[ÃA]O\b/i,
    RESOLUCAO: /\bRESOLU[ÇC][ÃA]O\b/i,
    IN: /INSTRU[ÇC][ÃA]O\s+NORMATIVA|\bIN\b/i,
    CONSULTA: /\bCONSULTA\b/i,
    SUMULA: /\bS[ÚU]MULA\b/i,
  };
  if (!speciesReMap[lookup.species].test(decodedTitle)) return false;

  const targetNum = normalizeNumDigits(lookup.numero);
  if (lookup.ano) {
    const pairRe = /\b(\d{1,3}(?:\.\d{3})+|\d{1,8})\s*[/-]\s*(\d{2,4})\b/g;
    for (const m of decodedTitle.matchAll(pairRe)) {
      const candNum = normalizeNumDigits(m[1]!);
      const candAno = m[2]!.length === 2 ? `20${m[2]}` : m[2]!;
      if (candNum === targetNum && candAno === lookup.ano) return true;
    }
    // Aceita formato "Resolução nº 16.995, de ... de 2023" quando ambos número e ano estão no título
    const numTokens = Array.from(decodedTitle.matchAll(/\b(\d{1,3}(?:\.\d{3})+|\d{1,8})\b/g)).map((m) =>
      normalizeNumDigits(m[1]!)
    );
    const hasYear = new RegExp(`\\b${lookup.ano}\\b`).test(decodedTitle);
    return numTokens.includes(targetNum) && hasYear;
  }

  const numTokens = Array.from(decodedTitle.matchAll(/\b(\d{1,3}(?:\.\d{3})+|\d{1,8})\b/g)).map((m) =>
    normalizeNumDigits(m[1]!)
  );
  return numTokens.includes(targetNum);
}

export class TcmPaProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TCM-PA";
  public readonly tier = "MUNICIPAL" as const;
  public readonly uf = "PA";
  public readonly defaultFederal = false;
  public readonly envOverrideKey = "DOCGOV_JURIS_TCM_PA_URL";
  protected override readonly mockEnvKeys = [
    "DOCGOV_JURIS_TCM_PA_URL",
    "DOCGOV_JURIS_TCMPA_URL",
  ];
  protected override readonly baseUrlEnvKeys = ["DOCGOV_TCM_PA_BASE_URL"];
  protected override readonly mockFetchStyle = "query" as const;
  protected override readonly notFoundStyle = "exists_false" as const;
  protected override readonly defaultLiveTimeoutMs = 8500;
  protected override readonly searchTimeoutMs = 10_000;
  protected override readonly defaultFetchTimeoutMs = 6500;
  private lastPartialWarning: string | null = null;

  public readonly liveSmokeQuery = "resolução | licitação";

  public readonly idPatterns = [
    /\b(?:TCM[-_]?PA|TCMPA)[-_](?:ACORDAO|AC|ATO|RESOLUCAO|IN|CONSULTA|SUMULA|DECISAO|PROC|WP)[-_][\w/.-]+\b/i,
    /\b(?:ACORDAO|RESOLUCAO|IN|CONSULTA|SUMULA)[-_]?(?:TCM[-_]?PA|TCMPA)[-_][\w/.-]+\b/i,
    /\b(?:AC[OÓ]RD[AÃ]O|RESOLU[CÇ][AÃ]O|INSTRU[CÇ][AÃ]O\s+NORMATIVA|CONSULTA|S[UÚ]MULA)[-_ ]*(?:N[Oº°.]?\s*)?[\d.]+(?:\/\d{2,4})?\s*[- ]*(?:DO\s*)?(?:TCM[-_]?PA|TCMPA)(?:[-_ ]*PLENO)?\b/i,
    /\bTCM[-_]?PA[-_]\d{1,7}\b/i,
    /\bTCM[-_]?PA\b/i,
    /\bTCMPA\b/i,
  ];

  protected getDefaultBaseUrl(): string {
    return "https://www.tcmpa.tc.br";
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
    this.lastPartialWarning = null;
    const legacy = await super.searchWithDiagnostic(query, options);
    const partialWarning = this.lastPartialWarning;
    this.lastPartialWarning = null;
    const diagnosticWithWarn: CourtDiagnostic =
      partialWarning && !legacy.diagnostic.coverage_warning
        ? { ...legacy.diagnostic, coverage_warning: partialWarning }
        : legacy.diagnostic;
    if (mode === "raw") {
      return { hits: legacy.hits, diagnostic: diagnosticWithWarn };
    }

    const { keptHits, triage } = triageTcPrecedents(legacy.hits, query, mode, "TCM-PA");
    return {
      hits: keptHits,
      diagnostic: { ...diagnosticWithWarn, hits: keptHits.length },
      tc_triage: triage,
    };
  }

  private async queryWpEndpoint(
    endpoint: TcmPaWpEndpoint,
    term: string,
    limit: number,
    timeoutMs: number
  ): Promise<any[]> {
    const url = `${this.getBaseUrl()}/wp-json/wp/v2/${endpoint}?search=${encodeURIComponent(
      term
    )}&per_page=${limit}&_fields=${WP_FIELDS}`;
    const res = await this.executeHttp(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      timeoutMs,
    });
    this.assertHttpOk(res, `TCM-PA ${endpoint}`);
    return Array.isArray(res.data) ? res.data : [];
  }

  private async fetchWpById(
    endpoint: TcmPaWpEndpoint,
    wpId: string,
    timeoutMs: number
  ): Promise<any | null> {
    const url = `${this.getBaseUrl()}/wp-json/wp/v2/${endpoint}/${wpId}?_fields=${WP_FIELDS}`;
    const res = await this.executeHttp(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      timeoutMs,
    });
    if (res.status === 404) return null;
    this.assertHttpOk(res, `TCM-PA ${endpoint}/${wpId}`);
    return res.data && res.data.id ? res.data : null;
  }

  private mapWpItemToSearchResult(item: any, wpType: TcmPaWpEndpoint): RawJurisSearchResult {
    const title = cleanHtmlAndNormalize(item.title?.rendered || "");
    const excerpt = cleanHtmlAndNormalize(item.excerpt?.rendered || item.content?.rendered || "");
    const dataSessao = normalizeIsoDate(item.date);
    const rawAno = dataSessao ? Number(dataSessao.slice(0, 4)) : undefined;
    const ano = rawAno !== undefined && Number.isFinite(rawAno) ? rawAno : undefined;
    const isAto = wpType === "legislacao-e-atos";
    const id = isAto ? `TCM-PA-ATO-${item.id}` : `TCM-PA-WP-${item.id}`;
    const atoTag = isAto ? detectAtoIndexTag(title) : "NOTICIA_PORTAL";
    const identity = isAto ? extractActIdentity(title, item.id, ano) : { especie: "Notícia", numero: String(item.id), ano };

    return {
      id,
      court: "TCM-PA",
      colegiado: isAto ? "Tribunal Pleno" : "NAO_INFORMADO",
      numero: identity.numero,
      ...(identity.ano !== undefined ? { ano: identity.ano } : {}),
      processo: `WP-${item.id}`,
      relator: isAto ? "Tribunal Pleno" : "NAO_INFORMADO",
      ...(dataSessao ? { dataSessao } : {}),
      entidade: "NAO_INFORMADA",
      indexacao: isAto ? `TCM-PA; LEGISLACAO-E-ATOS; ${atoTag}` : "TCM-PA; NOTICIA_PORTAL",
      tese: title || truncateCleanBoundary(excerpt, 260).text,
      dispositivo: truncateCleanBoundary(excerpt, 260).text || title,
      rawPayload: {
        ...item,
        wp_type: wpType,
        title,
      },
    };
  }

  private buildFetchResult(
    item: any,
    wpType: TcmPaWpEndpoint,
    canonicalId: string,
    actLookup?: TcmPaActLookup
  ): RawJurisFetchResult {
    const title = cleanHtmlAndNormalize(item.title?.rendered || canonicalId);
    const content = cleanHtmlAndNormalize(item.content?.rendered || item.excerpt?.rendered || title);
    const dataSessao = normalizeIsoDate(item.date);
    const rawAno = dataSessao ? Number(dataSessao.slice(0, 4)) : undefined;
    const ano = rawAno !== undefined && Number.isFinite(rawAno) ? rawAno : undefined;
    const isAto = wpType === "legislacao-e-atos";
    const identity =
      isAto || actLookup
        ? extractActIdentity(title, item.id, ano, actLookup)
        : { especie: "Notícia", numero: String(item.id), ano };

    return {
      id: canonicalId,
      court: "TCM-PA",
      exists: true,
      source: "LIVE",
      rawTextOrJson: {
        tribunal: "TCM-PA",
        colegiado: isAto ? "Tribunal Pleno" : "NAO_INFORMADO",
        especie: identity.especie,
        numero: identity.numero,
        ...(identity.ano !== undefined ? { ano: identity.ano } : {}),
        processo: `WP-${item.id}`,
        relator: isAto ? "Tribunal Pleno" : "NAO_INFORMADO",
        ...(dataSessao ? { dataSessao } : {}),
        entidade: "NAO_INFORMADA",
        indexacao: isAto
          ? ["TCM-PA", "LEGISLACAO-E-ATOS", detectAtoIndexTag(title)]
          : ["TCM-PA", "NOTICIA_PORTAL"],
        enunciado: title,
        tese: title,
        dispositivo: truncateCleanBoundary(content, 400).text,
        fonteOficialUrl: item.link || `${this.getBaseUrl()}/`,
        inteiroTeorTexto: content && content !== title ? `${title}\n\n${content}` : title,
      },
    };
  }

  protected async executeLiveSearch(
    query: string,
    limit: number,
    ctx: LiveSearchContext
  ): Promise<RawJurisSearchResult[]> {
    this.lastPartialWarning = null;
    const subQueries = query.includes("|")
      ? query.split("|").map((s) => s.trim()).filter(Boolean).slice(0, 3)
      : [query];
    const atosTimeout = Math.min(8_500, Math.max(ctx.timeoutMs - 300, 3_000));
    const postsTimeout = Math.min(6_500, Math.max(ctx.timeoutMs - 300, 2_500));

    const terms = subQueries.map((q) => {
      const { cleanQuery, shortQuery } = sanitizeQueryForCourt(q);
      return (shortQuery || cleanQuery || q).slice(0, 80);
    });

    const atosTasks = terms.map((term) =>
      this.queryWpEndpoint("legislacao-e-atos", term, limit, atosTimeout)
    );
    const postsTasks = terms.map((term) =>
      this.queryWpEndpoint("posts", term, limit, postsTimeout)
    );
    const [atosSettled, postsSettled] = await Promise.all([
      Promise.allSettled(atosTasks),
      Promise.allSettled(postsTasks),
    ]);

    const atosOk = atosSettled.filter((r): r is PromiseFulfilledResult<any[]> => r.status === "fulfilled");
    const postsOk = postsSettled.filter((r): r is PromiseFulfilledResult<any[]> => r.status === "fulfilled");
    const atosFailed = atosSettled.filter((r): r is PromiseRejectedResult => r.status === "rejected");

    if (atosOk.length === 0 && postsOk.length === 0) {
      const firstErr = atosFailed[0]?.reason ?? postsSettled.find((r): r is PromiseRejectedResult => r.status === "rejected")?.reason;
      throw firstErr instanceof Error ? firstErr : new Error(String(firstErr));
    }

    if (atosOk.length === 0 && atosFailed.length > 0 && postsOk.length > 0) {
      const reason = atosFailed[0]?.reason instanceof Error ? atosFailed[0].reason.message : String(atosFailed[0]?.reason || "timeout");
      this.lastPartialWarning = `TCM-PA(legislacao_e_atos_degradado:${reason.slice(0, 40)})`;
    }

    const combined: RawJurisSearchResult[] = [];
    const seen = new Set<string>();
    const pushDeduped = (items: any[], wpType: TcmPaWpEndpoint) => {
      for (const item of items) {
        if (!item || item.id === undefined || item.id === null) continue;
        const dedupeKey = `${this.courtId}-${item.id}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        combined.push(this.mapWpItemToSearchResult(item, wpType));
      }
    };

    for (const r of atosOk) pushDeduped(r.value, "legislacao-e-atos");
    for (const r of postsOk) pushDeduped(r.value, "posts");

    return combined.slice(0, limit);
  }

  protected async executeLiveFetch(
    idOrRef: string,
    ctx: LiveFetchContext
  ): Promise<RawJurisFetchResult | null> {
    const normalized = normalizeTcmPaId(idOrRef);

    const atoIdMatch = normalized.match(/^TCM-PA-ATO-(\d+)$/i);
    if (atoIdMatch) {
      const item = await this.fetchWpById("legislacao-e-atos", atoIdMatch[1]!, ctx.timeoutMs);
      return item ? this.buildFetchResult(item, "legislacao-e-atos", `TCM-PA-ATO-${item.id}`) : null;
    }

    const wpIdMatch = normalized.match(/^TCM-PA-(?:WP|DECISAO)-(\d+)(?:-(\d{4}))?$/i);
    if (wpIdMatch) {
      const item = await this.fetchWpById("posts", wpIdMatch[1]!, ctx.timeoutMs);
      return item ? this.buildFetchResult(item, "posts", `TCM-PA-WP-${item.id}`) : null;
    }

    const actLookup = parseNamedActLookup(normalized);
    if (!actLookup) return null;

    const searchTerm = buildActSearchTerm(actLookup);
    const [atosRes, postsRes] = await Promise.allSettled([
      this.queryWpEndpoint("legislacao-e-atos", searchTerm, 10, ctx.timeoutMs),
      this.queryWpEndpoint("posts", searchTerm, 10, ctx.timeoutMs),
    ]);
    if (atosRes.status === "rejected" && postsRes.status === "rejected") {
      throw atosRes.reason instanceof Error ? atosRes.reason : new Error(String(atosRes.reason));
    }

    // Prioriza legislacao-e-atos sobre posts e exige match estrito de espécie + número/ano no title.rendered
    if (atosRes.status === "fulfilled") {
      const hitAto = atosRes.value.find((item) =>
        matchesActStrictlyInTitle(cleanHtmlAndNormalize(item?.title?.rendered || ""), actLookup)
      );
      if (hitAto) return this.buildFetchResult(hitAto, "legislacao-e-atos", actLookup.canonicalId, actLookup);
    }

    if (postsRes.status === "fulfilled") {
      const hitPost = postsRes.value.find((item) =>
        matchesActStrictlyInTitle(cleanHtmlAndNormalize(item?.title?.rendered || ""), actLookup)
      );
      if (hitPost) return this.buildFetchResult(hitPost, "posts", actLookup.canonicalId, actLookup);
    }

    return null;
  }

  protected mapMockHitToResult(hit: any): RawJurisSearchResult {
    const rawAno = hit.ano !== undefined && hit.ano !== null ? Number(hit.ano) : undefined;
    const ano = rawAno !== undefined && Number.isFinite(rawAno) ? rawAno : undefined;
    return {
      id: hit.id || `TCM-PA-${hit.numero || "DECISAO"}`,
      court: "TCM-PA",
      colegiado: hit.colegiado || "Tribunal Pleno",
      numero: hit.numero ? String(hit.numero) : undefined,
      ...(ano !== undefined ? { ano } : {}),
      processo: hit.processo,
      relator: hit.relator || "Conselheiro Relator",
      dataSessao: hit.dataSessao || hit.data,
      entidade: hit.entidade || "NAO_INFORMADA",
      indexacao: Array.isArray(hit.indexacao) ? hit.indexacao.join("; ") : hit.indexacao,
      tese: hit.tese || hit.enunciado || hit.sumario,
      dispositivo: hit.dispositivo,
      rawPayload: hit,
    };
  }
}
