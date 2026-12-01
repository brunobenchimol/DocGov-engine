// ============================================================================
// Triagem Nativa de Cortes de Contas — TCU (0 I/O — docgov-engine v1.7.8)
// src/tools/juris/tcu_precedent_triage.ts
// ============================================================================

import type { RawJurisSearchResult, SearchJurisSyntheticResult } from "./types.ts";
import {
  asCleanText,
  buildShortTitle,
  extractReliableYear,
  filterHitsByPertinence,
  limitBucketsByPriorityGeneric,
  limitBucketsGeneric,
  normalizeText,
  pushUniqueIds,
  type TriageBucketItem,
} from "./precedent_triage_core.ts";

export type TcuTriageMode = "triaged" | "raw" | "compare";

export type TcuPrecedentBucket =
  | "sumulas_plenario_paradigma"
  | "plenario"
  | "camaras"
  | "decisoes_monocraticas"
  | "nao_classificado";

export type TcuTriageItem = TriageBucketItem;

export interface TcuTriageCounts {
  sumulas_plenario_paradigma: number;
  plenario: number;
  camaras: number;
  decisoes_monocraticas: number;
  nao_classificado: number;
  filtered_out: number;
}

export interface TcuTriageBuckets {
  sumulas_plenario_paradigma: TcuTriageItem[];
  plenario: TcuTriageItem[];
  camaras: TcuTriageItem[];
  decisoes_monocraticas: TcuTriageItem[];
  nao_classificado: TcuTriageItem[];
}

export interface TcuRawDiff {
  raw_total: number;
  raw_top_ids: string[];
  filtered_out_ids: string[];
}

export interface TcuTriageResult {
  mode: "triaged" | "compare";
  counts: TcuTriageCounts;
  buckets: TcuTriageBuckets;
  raw_diff?: TcuRawDiff;
}

const TCU_BUCKET_ORDER: TcuPrecedentBucket[] = [
  "sumulas_plenario_paradigma",
  "plenario",
  "camaras",
  "decisoes_monocraticas",
  "nao_classificado",
];

const TCU_LEXICAL_EQUIVALENCES: Record<string, string[]> = {
  orcamento: ["sigiloso", "estimativa", "referencial", "preco"],
  sigiloso: ["reservado", "sigilo", "estimado"],
  lote: ["parcelamento", "adjudicacao", "global", "item"],
  parcelamento: ["divisibilidade", "lote", "fracionamento"],
  sumula: ["enunciado", "verbete", "paradigma"],
  licitacao: ["pregao", "certame", "edital", "contratacao"],
};

export function classifyTcuHit(hit: RawJurisSearchResult): {
  bucket: TcuPrecedentBucket;
  kind: string;
} {
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  const idText = asCleanText(hit.id);
  const keyText = asCleanText(raw.KEY || raw.key);
  const tipoText = asCleanText(raw.TIPO || raw.tipo || raw.TITULO || raw.titulo);
  const colText = asCleanText(hit.colegiado || raw.COLEGIADO);
  const combined = `${idText} ${keyText} ${tipoText} ${colText}`.trim();

  const isSumula =
    /\bSUMULA[-_\s]?TCU[-_\s]?\d+/i.test(idText) ||
    /^SUMULA-/i.test(keyText) ||
    /\bS[ÚU]MULA\s+(?:TCU\s+)?(?:N[º°]?\s*)?\d+/i.test(tipoText) ||
    (raw.CABECALHO !== undefined && raw.NUMERO !== undefined && !raw.NUMACORDAO);

  if (isSumula) {
    const vigenteRaw = raw.VIGENTE ?? raw.vigente;
    const isRevogada = vigenteRaw === false || String(vigenteRaw).toLowerCase() === "false";
    return {
      bucket: "sumulas_plenario_paradigma",
      kind: isRevogada ? "SUMULA_NAO_VIGENTE" : "SUMULA",
    };
  }

  if (/MONOCR[ÁA]TIC[AO]|DESPACHO|PRESID[ÊE]NCIA/i.test(combined)) {
    return { bucket: "decisoes_monocraticas", kind: "MONOCRATICA" };
  }

  if (/PLEN[ÁA]RIO/i.test(colText) || /TCU[-_\s]+PLEN[ÁA]RIO/i.test(idText)) {
    return { bucket: "plenario", kind: "PLENARIO" };
  }

  if (/(?:1[ªa]|PRIMEIRA)\s*C[ÂA]MARA/i.test(combined)) {
    return { bucket: "camaras", kind: "1A_CAMARA" };
  }
  if (/(?:2[ªa]|SEGUNDA)\s*C[ÂA]MARA/i.test(combined)) {
    return { bucket: "camaras", kind: "2A_CAMARA" };
  }
  if (/C[ÂA]MARA/i.test(combined)) {
    return { bucket: "camaras", kind: "CAMARA" };
  }

  return { bucket: "nao_classificado", kind: "UNCLASSIFIED" };
}

function hasTcuBypass(query: string): boolean {
  return (
    /\bs[úu]mula\s*(?:tcu\s*)?(?:n[º°o]\s*)?\d+/i.test(query) ||
    /\bac[óo]rd[ãa]o\s*(?:n[º°o]\s*)?\d+\s*\/\s*\d{4}/i.test(query) ||
    /\b\d{1,6}\/\d{4}\b/.test(query) ||
    /\b(?:SUMULA-TCU-\d+|ACORDAO-COMPLETO-\d+|JURISPRUDENCIA-SELECIONADA-\d+)\b/i.test(query)
  );
}

function isTcuExactMatch(hit: RawJurisSearchResult, query: string): boolean {
  const normQuery = normalizeText(query);
  const hitId = asCleanText(hit.id);
  if (hitId && normQuery.includes(normalizeText(hitId))) return true;
  const num = asCleanText(hit.numero);
  const ano = hit.ano ? String(hit.ano) : "";
  if (num && ano && normQuery.includes(`${num}/${ano}`)) return true;
  return false;
}

function emptyBuckets(): TcuTriageBuckets {
  return {
    sumulas_plenario_paradigma: [],
    plenario: [],
    camaras: [],
    decisoes_monocraticas: [],
    nao_classificado: [],
  };
}

function buildCounts(buckets: TcuTriageBuckets, filteredOutCount: number): TcuTriageCounts {
  return {
    sumulas_plenario_paradigma: buckets.sumulas_plenario_paradigma.length,
    plenario: buckets.plenario.length,
    camaras: buckets.camaras.length,
    decisoes_monocraticas: buckets.decisoes_monocraticas.length,
    nao_classificado: buckets.nao_classificado.length,
    filtered_out: filteredOutCount,
  };
}

export function triageTcuPrecedents(
  hits: RawJurisSearchResult[],
  query: string,
  mode: "triaged" | "compare"
): { keptHits: RawJurisSearchResult[]; triage: TcuTriageResult } {
  const { kept, filteredOut } = filterHitsByPertinence(hits, query, {
    lexicalEquivalences: TCU_LEXICAL_EQUIVALENCES,
    hasBypass: hasTcuBypass,
    isExactMatch: isTcuExactMatch,
  });

  const buckets = emptyBuckets();
  for (const hit of kept) {
    const { bucket, kind } = classifyTcuHit(hit);
    const year = hit.ano ?? extractReliableYear(hit, ["DATASESSAOFORMATADA", "ANOAPROVACAO"]);
    buckets[bucket].push({
      id: asCleanText(hit.id),
      kind,
      ...(year !== undefined ? { year } : {}),
      title: buildShortTitle(hit, 90),
    });
  }

  const triage: TcuTriageResult = {
    mode,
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

export function mergeTcuTriageResults(
  results: TcuTriageResult[],
  mode: "triaged" | "compare"
): TcuTriageResult {
  const keptIds = new Set<string>();
  const buckets = emptyBuckets();
  for (const res of results) {
    for (const bKey of TCU_BUCKET_ORDER) {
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
    counts.sumulas_plenario_paradigma +
    counts.plenario +
    counts.camaras +
    counts.decisoes_monocraticas +
    counts.nao_classificado;

  return {
    mode,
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

export function compactTcuTriageToBudget(
  payload: SearchJurisSyntheticResult,
  relMd: string,
  maxBytes: number = 880
): void {
  if (!payload.tcu_triage) return;
  const fullBuckets = payload.tcu_triage.buckets;
  const fullRawDiff = payload.tcu_triage.raw_diff;
  const isCompare = payload.tcu_triage.mode === "compare";
  const hasFiltered = payload.tcu_triage.counts.filtered_out > 0;
  const byteSize = () => Buffer.byteLength(JSON.stringify(payload), "utf-8");

  payload.top_hits = [];
  payload.statutory_bridge_applied = payload.statutory_bridge_applied.slice(0, 1);
  payload.tcu_triage.buckets = limitBucketsGeneric(
    TCU_BUCKET_ORDER,
    fullBuckets,
    {
      sumulas_plenario_paradigma: 2,
      plenario: 2,
      camaras: 1,
      decisoes_monocraticas: 1,
      nao_classificado: 1,
    },
    32
  );
  if (fullRawDiff) {
    payload.tcu_triage.raw_diff = {
      raw_total: fullRawDiff.raw_total,
      raw_top_ids: fullRawDiff.raw_top_ids.slice(0, 2),
      filtered_out_ids: fullRawDiff.filtered_out_ids.slice(0, 2),
    };
  }
  if (byteSize() <= maxBytes) return;

  payload.statutory_bridge_applied = [];
  if (payload.live_degraded?.length) payload.live_degraded = ["TCU(ttl_cache)"];
  payload.next_step_hint = relMd.length > 44 ? "Ver results_md" : `Consulte ${relMd}`;
  payload.tcu_triage.buckets = limitBucketsByPriorityGeneric(TCU_BUCKET_ORDER, fullBuckets, 2, 18);
  if (byteSize() <= maxBytes) return;

  payload.tcu_triage.buckets = limitBucketsByPriorityGeneric(TCU_BUCKET_ORDER, fullBuckets, 1, 14);
  if (fullRawDiff && payload.tcu_triage.raw_diff) {
    payload.tcu_triage.raw_diff = {
      raw_total: fullRawDiff.raw_total,
      raw_top_ids: [],
      filtered_out_ids: isCompare && hasFiltered ? fullRawDiff.filtered_out_ids.slice(0, 1) : [],
    };
  }
  if (byteSize() <= maxBytes) return;

  payload.next_step_hint = "Ver results_md";
  payload.tcu_triage.buckets = emptyBuckets();
  if (fullRawDiff && payload.tcu_triage.raw_diff) {
    payload.tcu_triage.raw_diff = { raw_total: fullRawDiff.raw_total, raw_top_ids: [], filtered_out_ids: [] };
  }
  if (byteSize() <= maxBytes) return;

  delete payload.tcu_triage.raw_diff;
  if (payload.live_degraded?.length) payload.live_degraded = ["TCU(ttl)"];
  if (payload.jurisdiction_routing.fallback_notice) {
    payload.jurisdiction_routing.fallback_notice = "Fallback.";
  }
  if (byteSize() <= maxBytes) return;

  delete payload.tcu_triage;
}
