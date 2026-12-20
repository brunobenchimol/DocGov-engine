// ============================================================================
// Triagem Nativa 5 Baldes da AGU (0 I/O — docgov-engine v1.7.8)
// src/tools/juris/agu_precedent_triage.ts
// ============================================================================

import { DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES } from "../../config/mcp_limits.ts";
import type {
  ClientRegime,
  ClientSphere,
  RawJurisSearchResult,
  SearchJurisSyntheticResult,
} from "./types.ts";
import {
  asCleanText,
  buildShortTitle,
  compactBridgeLabel,
  compactPayloadOverheadStage,
  extractReliableYear,
  filterHitsByPertinence,
  jsonUtf8Bytes,
  limitBucketsByPriorityGeneric,
  limitBucketsGeneric,
  normalizeText,
  pushUniqueIds,
  trimOptionalFieldsBeforeDrop,
  type TriageBucketItem,
} from "./precedent_triage_core.ts";
import {
  detectAguSpeciesFromHit,
  evaluateAguRelationalEfficacy,
  normalizeClientRegime,
  normalizeClientSphere,
  type AguDocumentSpecies,
  type AguPrecedentBucket,
  type AguRelationalEfficacy,
} from "./agu_relational_evaluator.ts";

export {
  detectAguSpeciesFromHit,
  evaluateAguRelationalEfficacy,
  normalizeClientRegime,
  normalizeClientSphere,
  type AguDocumentSpecies,
  type AguPrecedentBucket,
  type AguRelationalEfficacy,
};

export type AguTriageMode = "triaged" | "raw" | "compare";
export type AguTriageItem = TriageBucketItem;

export interface AguTriageCounts {
  vinculante_adm_federal: number;
  vinculante_juridico_agu: number;
  orientacao_consultiva: number;
  referencial_doutrinario: number;
  nao_classificado: number;
  filtered_out: number;
}

export interface AguTriageBuckets {
  vinculante_adm_federal: AguTriageItem[];
  vinculante_juridico_agu: AguTriageItem[];
  orientacao_consultiva: AguTriageItem[];
  referencial_doutrinario: AguTriageItem[];
  nao_classificado: AguTriageItem[];
}

export interface AguRawDiff {
  raw_total: number;
  raw_top_ids: string[];
  filtered_out_ids: string[];
}

export interface AguTriageResult {
  mode: "triaged" | "compare";
  client_sphere: ClientSphere;
  client_regime: ClientRegime;
  relational_summary: string;
  counts: AguTriageCounts;
  buckets: AguTriageBuckets;
  raw_diff?: AguRawDiff;
}

const AGU_BUCKET_ORDER: AguPrecedentBucket[] = [
  "vinculante_adm_federal",
  "vinculante_juridico_agu",
  "orientacao_consultiva",
  "referencial_doutrinario",
  "nao_classificado",
];

const AGU_LEXICAL_EQUIVALENCES: Record<string, string[]> = {
  vigencia: ["prazo", "duracao", "prorrogacao"],
  prorrogacao: ["renovacao", "extensao", "continuidade"],
  continuo: ["continuado", "continuos", "continuados"],
  parecer: ["manifestacao", "opinativo", "consultivo"],
  referencial: ["mjr", "cnlca", "conaq", "padronizado"],
  vinculante: ["art40", "presidente", "lc73"],
};

function emptyBuckets(): AguTriageBuckets {
  return {
    vinculante_adm_federal: [],
    vinculante_juridico_agu: [],
    orientacao_consultiva: [],
    referencial_doutrinario: [],
    nao_classificado: [],
  };
}

function buildCounts(buckets: AguTriageBuckets, filteredOutCount: number): AguTriageCounts {
  return {
    vinculante_adm_federal: buckets.vinculante_adm_federal.length,
    vinculante_juridico_agu: buckets.vinculante_juridico_agu.length,
    orientacao_consultiva: buckets.orientacao_consultiva.length,
    referencial_doutrinario: buckets.referencial_doutrinario.length,
    nao_classificado: buckets.nao_classificado.length,
    filtered_out: filteredOutCount,
  };
}

function speciesToKindLabel(species: AguDocumentSpecies, revogado: boolean): string {
  const base =
    species === "PARECER_ART40"
      ? "ART40"
      : species === "SUMULA_AGU"
      ? "SUMULA"
      : species === "ORIENTACAO_NORMATIVA"
      ? "ON"
      : species === "PARECER_REFERENCIAL"
      ? "REFERENCIAL"
      : "UNCLASSIFIED";
  return revogado ? `${base}_REVOGADO` : base;
}

function hasAguNormativeBypass(query: string): boolean {
  return (
    /\b(?:on|orienta[çc][aã]o\s*normativa)\s*(?:agu\s*)?(?:n[º°o]\s*)?\d+/i.test(query) ||
    /\bs[úu]mula\s*(?:agu\s*)?(?:n[º°o]\s*)?\d+/i.test(query) ||
    /\b(?:jm|gq|gm|jl|bbl)[-\s]?\d+/i.test(query) ||
    /\bparecer\s*(?:referencial|vinculante|cnlca|n[º°o])?\s*\d+/i.test(query)
  );
}

function isAguExactMatch(hit: RawJurisSearchResult, query: string): boolean {
  const normQuery = normalizeText(query);
  const hitId = asCleanText(hit.id);
  if (hitId && normQuery.includes(normalizeText(hitId))) return true;
  const num = asCleanText(hit.numero);
  return num.length > 0 && new RegExp(`\\b0*${num.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(normQuery);
}

export function triageAguPrecedents(
  hits: RawJurisSearchResult[],
  query: string,
  mode: "triaged" | "compare",
  rawSphere?: ClientSphere,
  rawRegime?: ClientRegime
): { keptHits: RawJurisSearchResult[]; triage: AguTriageResult } {
  const client_sphere = normalizeClientSphere(rawSphere);
  const client_regime = normalizeClientRegime(rawRegime);
  const { kept, filteredOut } = filterHitsByPertinence(hits, query, {
    lexicalEquivalences: AGU_LEXICAL_EQUIVALENCES,
    hasBypass: hasAguNormativeBypass,
    isExactMatch: isAguExactMatch,
  });

  const buckets = emptyBuckets();
  for (const hit of kept) {
    const species = detectAguSpeciesFromHit(hit);
    const rel = evaluateAguRelationalEfficacy(species, client_sphere, client_regime);
    const revogado = hit.rawPayload?.revogado === true || hit.rawPayload?.revogado === "1";
    const year = hit.ano ?? extractReliableYear(hit, ["ano_parecer", "data_publicacao_dou", "data"]);
    buckets[rel.effective_bucket].push({
      id: asCleanText(hit.id),
      kind: speciesToKindLabel(species, revogado),
      ...(year !== undefined ? { year } : {}),
      title: buildShortTitle(hit, 90),
    });
  }

  const probeSample = evaluateAguRelationalEfficacy("PARECER_ART40", client_sphere, client_regime);
  const triage: AguTriageResult = {
    mode,
    client_sphere,
    client_regime,
    relational_summary: probeSample.downgraded
      ? `Downgrade -> referencial_doutrinario (${client_sphere}/${client_regime})`
      : `Nativa AGU ativa (${client_sphere}/${client_regime})`,
    counts: buildCounts(buckets, filteredOut.length),
    buckets,
    ...(mode === "compare"
      ? {
          raw_diff: {
            raw_total: hits.length,
            raw_top_ids: hits.slice(0, 5).map((h) => asCleanText(h.id)),
            filtered_out_ids: filteredOut.map((h) => asCleanText(h.id)),
          },
        }
      : {}),
  };
  return { keptHits: kept, triage };
}

export function mergeAguTriageResults(
  results: AguTriageResult[],
  mode: "triaged" | "compare"
): AguTriageResult {
  const first = results[0];
  const keptIds = new Set<string>();
  const buckets = emptyBuckets();
  for (const res of results) {
    for (const bKey of AGU_BUCKET_ORDER) {
      for (const item of res.buckets[bKey]) {
        const normId = item.id.toUpperCase();
        if (!keptIds.has(normId)) {
          keptIds.add(normId);
          buckets[bKey].push({ ...item });
        }
      }
    }
  }
  const rawTopIds: string[] = [];
  const rawTopSeen = new Set<string>();
  const filteredOutIds: string[] = [];
  const filteredSeen = new Set<string>();
  for (const res of results) {
    if (!res.raw_diff) continue;
    pushUniqueIds(rawTopIds, rawTopSeen, res.raw_diff.raw_top_ids);
    pushUniqueIds(filteredOutIds, filteredSeen, res.raw_diff.filtered_out_ids, keptIds);
  }
  const filteredOutCount =
    mode === "compare"
      ? filteredOutIds.length
      : results.reduce((acc, r) => acc + r.counts.filtered_out, 0);
  const counts = buildCounts(buckets, filteredOutCount);
  const keptTotal =
    counts.vinculante_adm_federal +
    counts.vinculante_juridico_agu +
    counts.orientacao_consultiva +
    counts.referencial_doutrinario +
    counts.nao_classificado;

  return {
    mode,
    client_sphere: first?.client_sphere || "NAO_INFORMADA",
    client_regime: first?.client_regime || "NAO_INFORMADO",
    relational_summary: first?.relational_summary || "",
    counts,
    buckets,
    ...(mode === "compare"
      ? {
          raw_diff: {
            raw_total: keptTotal + filteredOutIds.length,
            raw_top_ids: rawTopIds.slice(0, 5),
            filtered_out_ids: filteredOutIds,
          },
        }
      : {}),
  };
}

export function compactAguTriageToBudget(
  payload: SearchJurisSyntheticResult,
  relMd: string,
  maxBytes: number = DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES
): void {
  if (!payload.agu_triage) return;
  const fullBuckets = payload.agu_triage.buckets;
  const fullRawDiff = payload.agu_triage.raw_diff;
  const isCompare = payload.agu_triage.mode === "compare";
  const hasFiltered = payload.agu_triage.counts.filtered_out > 0;
  const fits = () => jsonUtf8Bytes(payload) <= maxBytes;
  if (fits()) return;

  payload.agu_triage.buckets = limitBucketsGeneric(
    AGU_BUCKET_ORDER,
    fullBuckets,
    { vinculante_adm_federal: 2, vinculante_juridico_agu: 2, orientacao_consultiva: 2, referencial_doutrinario: 1, nao_classificado: 1 },
    28
  );
  if (fullRawDiff) {
    payload.agu_triage.raw_diff = {
      raw_total: fullRawDiff.raw_total,
      raw_top_ids: fullRawDiff.raw_top_ids.slice(0, 2),
      filtered_out_ids: fullRawDiff.filtered_out_ids.slice(0, 2),
    };
  }
  compactPayloadOverheadStage(payload, relMd, "AGU", 1);
  if (fits()) return;

  compactPayloadOverheadStage(payload, relMd, "AGU", 2);
  payload.agu_triage.relational_summary = payload.agu_triage.relational_summary.slice(0, 32);
  payload.agu_triage.buckets = limitBucketsByPriorityGeneric(AGU_BUCKET_ORDER, fullBuckets, 2, 16);
  if (fits()) return;

  compactPayloadOverheadStage(payload, relMd, "AGU", 3);
  payload.agu_triage.buckets = limitBucketsByPriorityGeneric(AGU_BUCKET_ORDER, fullBuckets, 1, 12);
  if (fullRawDiff && payload.agu_triage.raw_diff) {
    payload.agu_triage.raw_diff = {
      raw_total: fullRawDiff.raw_total,
      raw_top_ids: [],
      filtered_out_ids: isCompare && hasFiltered ? fullRawDiff.filtered_out_ids.slice(0, 1) : [],
    };
  }
  if (fits()) return;

  delete (payload.agu_triage as any).relational_summary;
  if (payload.client_sphere) delete (payload.agu_triage as any).client_sphere;
  if (payload.client_regime) delete (payload.agu_triage as any).client_regime;
  delete payload.agu_triage.raw_diff;
  payload.agu_triage.buckets = emptyBuckets();
  if (fits()) return;

  delete (payload.agu_triage as any).buckets;
  if (payload.statutory_bridge_applied.length > 0) {
    payload.statutory_bridge_applied = [compactBridgeLabel(payload.statutory_bridge_applied[0], 16)];
  }
  if (fits()) return;

  trimOptionalFieldsBeforeDrop(payload, maxBytes);
  if (fits()) return;

  delete payload.agu_triage;
  if (fits()) return;

  payload.top_hits = [];
  if (fits()) return;
  payload.statutory_bridge_applied = [];
}
