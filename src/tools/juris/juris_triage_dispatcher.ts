// ============================================================================
// Dispatcher Centralizado de Triagens Onda 3 & Compactação Bimodal (v1.7.14)
// src/tools/juris/juris_triage_dispatcher.ts
// ============================================================================

import { DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES } from "../../config/mcp_limits.ts";
import {
  SEARCH_JURIS_POINTER_HINT, compactBridgeLabel, compactLiveDegradedEntries,
  compactPayloadOverheadStage, isRealFailureDegradedEntry, isSearchBlockedDegradedEntry, isStjCorpusDegradedEntry,
  jsonUtf8Bytes, limitBucketsByPriorityGeneric, pushUniqueIds, trimOptionalFieldsBeforeDrop,
  type TriageBucketItem,
} from "./precedent_triage_core.ts";
import { compactTstTriageToBudget, mergeTstTriageResults } from "./tst_precedent_triage.ts";
import { compactAguTriageToBudget, mergeAguTriageResults } from "./agu_precedent_triage.ts";
import { compactTcuTriageToBudget, mergeTcuTriageResults } from "./tcu_precedent_triage.ts";
import type {
  AguTriageResult, ClientRegime, ClientSphere, SearchJurisFileResult,
  SearchJurisOptions, SearchJurisSyntheticResult, StfPrecedentBucket, StfTriageResult,
  StjCorpusStatus, StjPrecedentBucket, StjTriageResult, TcPrecedentBucket,
  TcTriageResult, TcuTriageResult, TriageRawDiff, TstTriageResult,
} from "./types.ts";

export const TRIAGE_ENABLED_COURTS = [
  "TST", "AGU", "TCU", "STF", "STJ",
  "TCE-CE", "TCDF", "TCE-PA", "TCM-PA", "TCE-SP", "TCE-MG", "TCE-PR",
] as const;
const TRIAGE_ENABLED_SET = new Set<string>(TRIAGE_ENABLED_COURTS);

export const STF_BUCKET_ORDER: readonly StfPrecedentBucket[] = [
  "vinculante_erga_omnes", "sumulas_plenario", "turmas", "decisoes_monocraticas", "nao_classificado",
];
export const STJ_BUCKET_ORDER: readonly StjPrecedentBucket[] = [
  "precedentes_qualificados", "corte_especial_secoes", "turmas", "decisoes_monocraticas", "nao_classificado",
];
export const TC_BUCKET_ORDER: readonly TcPrecedentBucket[] = [
  "sumulas_prejulgados_consultas", "plenario", "camaras", "decisoes_singulares", "nao_classificado",
];
export const TRIAGE_DROP_ORDER = [
  "tc_triage", "tcu_triage", "stj_triage", "stf_triage", "tst_triage", "agu_triage",
] as const;

export type TriagePayloadKey = (typeof TRIAGE_DROP_ORDER)[number];

export interface TriageCollector {
  tstParts: TstTriageResult[];
  aguParts: AguTriageResult[];
  tcuParts: TcuTriageResult[];
  stfParts: StfTriageResult[];
  stjParts: StjTriageResult[];
  tcParts: TcTriageResult[];
  stjCorpusStatus?: StjCorpusStatus;
}

export interface MergedTriagesBundle {
  tst_triage?: TstTriageResult;
  agu_triage?: AguTriageResult;
  tcu_triage?: TcuTriageResult;
  stf_triage?: StfTriageResult;
  stj_triage?: StjTriageResult;
  tc_triage?: TcTriageResult;
  stj_corpus_status?: StjCorpusStatus;
}

export function isTriageEnabledCourt(courtId: string): boolean {
  return TRIAGE_ENABLED_SET.has(courtId.trim().toUpperCase());
}

export function buildProviderSearchOptions(
  courtId: string,
  options: Pick<SearchJurisOptions, "limit" | "colegiado" | "force_live" | "triage_mode">,
  resolvedClientSphere?: ClientSphere,
  resolvedClientRegime?: ClientRegime
): Partial<SearchJurisOptions> {
  const upperCourt = courtId.trim().toUpperCase();
  const isAgu = upperCourt === "AGU";
  return {
    limit: options.limit,
    colegiado: options.colegiado,
    force_live: options.force_live,
    ...(isTriageEnabledCourt(upperCourt) && options.triage_mode ? { triage_mode: options.triage_mode } : {}),
    ...(isAgu && resolvedClientSphere ? { client_sphere: resolvedClientSphere } : {}),
    ...(isAgu && resolvedClientRegime ? { client_regime: resolvedClientRegime } : {}),
  };
}

export function createTriageCollector(): TriageCollector {
  return { tstParts: [], aguParts: [], tcuParts: [], stfParts: [], stjParts: [], tcParts: [] };
}

function mergeCorpusStatus(
  current: StjCorpusStatus | undefined,
  incoming: StjCorpusStatus | undefined
): StjCorpusStatus | undefined {
  if (!incoming) return current;
  if (!current) return incoming;
  if (current === "UNINITIALIZED" || incoming === "UNINITIALIZED") return "UNINITIALIZED";
  if (current === "BACKFILLING" || incoming === "BACKFILLING") return "BACKFILLING";
  return "COMPLETE";
}

export function collectProviderTriage(
  collector: TriageCollector,
  res: {
    tst_triage?: TstTriageResult;
    agu_triage?: AguTriageResult;
    tcu_triage?: TcuTriageResult;
    stf_triage?: StfTriageResult;
    stj_triage?: StjTriageResult;
    tc_triage?: TcTriageResult;
    stj_corpus_status?: StjCorpusStatus;
  }
): void {
  if (res.tst_triage) collector.tstParts.push(res.tst_triage);
  if (res.agu_triage) collector.aguParts.push(res.agu_triage);
  if (res.tcu_triage) collector.tcuParts.push(res.tcu_triage);
  if (res.stf_triage) collector.stfParts.push(res.stf_triage);
  if (res.stj_triage) collector.stjParts.push(res.stj_triage);
  if (res.tc_triage) collector.tcParts.push(res.tc_triage);
  collector.stjCorpusStatus = mergeCorpusStatus(
    collector.stjCorpusStatus,
    res.stj_corpus_status ?? res.stj_triage?.corpus_status
  );
}

interface GenericTriageShape<K extends string> {
  mode: "triaged" | "compare";
  counts: Record<K, number> & { filtered_out: number };
  buckets: Record<K, TriageBucketItem[]>;
  raw_diff?: TriageRawDiff;
  scope_note?: string;
}

function emptyGenericBuckets<K extends string>(order: readonly K[]): Record<K, TriageBucketItem[]> {
  const buckets = {} as Record<K, TriageBucketItem[]>;
  for (const k of order) buckets[k] = [];
  return buckets;
}

function mergeGenericTriageResults<K extends string, T extends GenericTriageShape<K>>(
  results: T[],
  order: readonly K[]
): T {
  const first = results[0];
  const mode = results.some((r) => r.mode === "compare") ? "compare" : first.mode;
  const keptIds = new Set<string>();
  const buckets = emptyGenericBuckets(order);

  for (const res of results) {
    for (const bKey of order) {
      for (const item of res.buckets[bKey] || []) {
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
      : results.reduce((acc, r) => acc + (r.counts.filtered_out || 0), 0);

  const counts = { filtered_out: filteredOutCount } as Record<K, number> & { filtered_out: number };
  let keptTotal = 0;
  for (const k of order) {
    counts[k] = buckets[k].length;
    keptTotal += buckets[k].length;
  }

  const scopeNotes = Array.from(new Set(results.map((r) => r.scope_note).filter(Boolean)));
  return {
    ...first,
    mode,
    counts,
    buckets,
    ...(scopeNotes.length > 0 ? { scope_note: scopeNotes.join(" | ") } : {}),
    ...(mode === "compare"
      ? { raw_diff: { raw_total: keptTotal + filteredOutIds.length, raw_top_ids: rawTopIds.slice(0, 5), filtered_out_ids: filteredOutIds } }
      : {}),
  };
}

function mergeTcResults(results: TcTriageResult[]): TcTriageResult {
  const merged = mergeGenericTriageResults(results, TC_BUCKET_ORDER);
  const courts = Array.from(
    new Set(results.flatMap((r) => r.courts || []).filter((c) => typeof c === "string" && c.trim().length > 0))
  );
  return { ...merged, ...(courts.length > 0 ? { courts } : {}) };
}

function mergeStjResults(results: StjTriageResult[]): StjTriageResult {
  const merged = mergeGenericTriageResults(results, STJ_BUCKET_ORDER);
  let corpusStatus: StjCorpusStatus | undefined;
  for (const r of results) corpusStatus = mergeCorpusStatus(corpusStatus, r.corpus_status);
  const coverageSummary = results.find((r) => r.coverage_summary)?.coverage_summary;
  return {
    ...merged,
    ...(corpusStatus ? { corpus_status: corpusStatus } : {}),
    ...(coverageSummary ? { coverage_summary: coverageSummary } : {}),
  };
}

export function finalizeTriageResults(collector: TriageCollector): MergedTriagesBundle {
  const out: MergedTriagesBundle = {};
  if (collector.tstParts.length === 1) out.tst_triage = collector.tstParts[0];
  else if (collector.tstParts.length > 1) out.tst_triage = mergeTstTriageResults(collector.tstParts, collector.tstParts[0].mode);
  if (collector.aguParts.length === 1) out.agu_triage = collector.aguParts[0];
  else if (collector.aguParts.length > 1) out.agu_triage = mergeAguTriageResults(collector.aguParts, collector.aguParts[0].mode);
  if (collector.tcuParts.length === 1) out.tcu_triage = collector.tcuParts[0];
  else if (collector.tcuParts.length > 1) out.tcu_triage = mergeTcuTriageResults(collector.tcuParts, collector.tcuParts[0].mode);
  if (collector.stfParts.length === 1) out.stf_triage = collector.stfParts[0];
  else if (collector.stfParts.length > 1) out.stf_triage = mergeGenericTriageResults(collector.stfParts, STF_BUCKET_ORDER);
  if (collector.stjParts.length === 1) out.stj_triage = collector.stjParts[0];
  else if (collector.stjParts.length > 1) out.stj_triage = mergeStjResults(collector.stjParts);
  if (collector.tcParts.length === 1) out.tc_triage = collector.tcParts[0];
  else if (collector.tcParts.length > 1) out.tc_triage = mergeTcResults(collector.tcParts);
  if (collector.stjCorpusStatus) out.stj_corpus_status = collector.stjCorpusStatus;
  return out;
}

export function cloneTriageSnapshot(fileResult: SearchJurisFileResult): MergedTriagesBundle {
  return {
    ...(fileResult.tst_triage ? { tst_triage: structuredClone(fileResult.tst_triage) } : {}),
    ...(fileResult.agu_triage ? { agu_triage: structuredClone(fileResult.agu_triage) } : {}),
    ...(fileResult.tcu_triage ? { tcu_triage: structuredClone(fileResult.tcu_triage) } : {}),
    ...(fileResult.stf_triage ? { stf_triage: structuredClone(fileResult.stf_triage) } : {}),
    ...(fileResult.stj_triage ? { stj_triage: structuredClone(fileResult.stj_triage) } : {}),
    ...(fileResult.tc_triage ? { tc_triage: structuredClone(fileResult.tc_triage) } : {}),
    ...(fileResult.stj_corpus_status ? { stj_corpus_status: fileResult.stj_corpus_status } : {}),
  };
}

const BUCKET_ORDERS_BY_KEY: Record<TriagePayloadKey, readonly string[]> = {
  tc_triage: TC_BUCKET_ORDER,
  tcu_triage: ["sumulas_plenario_paradigma", "plenario", "camaras", "decisoes_monocraticas", "nao_classificado"],
  stj_triage: STJ_BUCKET_ORDER,
  stf_triage: STF_BUCKET_ORDER,
  tst_triage: ["erga_omnes", "orientativas", "inter_partes", "unclassified"],
  agu_triage: [
    "vinculante_adm_federal", "vinculante_juridico_agu", "orientacao_consultiva",
    "referencial_doutrinario", "nao_classificado",
  ],
};

function getPresentTriageKeys(payload: SearchJurisSyntheticResult): TriagePayloadKey[] {
  return TRIAGE_DROP_ORDER.filter((key) => Boolean(payload[key]));
}

function slimTriageBlock(
  block: any,
  order: readonly string[],
  maxItems: number,
  titleMaxLen: number,
  keepRawDiff: boolean
): void {
  if (!block || typeof block !== "object") return;
  if (block.buckets) {
    block.buckets =
      maxItems <= 0
        ? emptyGenericBuckets(order)
        : limitBucketsByPriorityGeneric(order, block.buckets, maxItems, titleMaxLen);
  }
  if (!keepRawDiff) delete block.raw_diff;
  else if (block.raw_diff) {
    block.raw_diff = {
      raw_total: block.raw_diff.raw_total,
      raw_top_ids: (block.raw_diff.raw_top_ids || []).slice(0, 1),
      filtered_out_ids: (block.raw_diff.filtered_out_ids || []).slice(0, 1),
    };
  }
}

function preservePointerInvariants(payload: SearchJurisSyntheticResult): void {
  if ((payload as any).delivery_mode === "POINTER") {
    payload.next_step_hint = SEARCH_JURIS_POINTER_HINT;
    delete (payload as any).results_md;
  }
}

function compactSingleGenericBlock(
  payload: SearchJurisSyntheticResult,
  key: "stf_triage" | "stj_triage" | "tc_triage",
  courtTag: string,
  relMd: string,
  maxBytes: number
): void {
  const order = BUCKET_ORDERS_BY_KEY[key];
  const fits = () => jsonUtf8Bytes(payload) <= maxBytes;
  const block = () => payload[key] as any;
  if (!block() || fits()) return;

  slimTriageBlock(block(), order, 3, 24, true);
  compactPayloadOverheadStage(payload, relMd, courtTag, 1);
  if (fits()) return;

  compactPayloadOverheadStage(payload, relMd, courtTag, 2);
  slimTriageBlock(block(), order, 2, 16, true);
  if (fits()) return;

  compactPayloadOverheadStage(payload, relMd, courtTag, 3);
  slimTriageBlock(block(), order, 1, 12, true);
  if (fits()) return;

  slimTriageBlock(block(), order, 0, 0, false);
  delete block().scope_note;
  delete block().coverage_summary;
  if (fits()) return;

  delete block().buckets;
  if (payload.statutory_bridge_applied.length > 0) {
    payload.statutory_bridge_applied = [compactBridgeLabel(payload.statutory_bridge_applied[0], 16)];
  }
  if (fits()) return;

  trimOptionalFieldsBeforeDrop(payload);
  if (fits()) return;

  delete payload[key];
  if (fits()) return;

  payload.top_hits = [];
  if (fits()) return;
  payload.statutory_bridge_applied = [];
}

/**
 * Compacta payloads sintéticos (INLINE fallback / POINTER <= 1800B / CLI compacto)
 * aplicando ordem determinística de descarte multi-bloco e preservando invariantes.
 */
export function compactSearchJurisSyntheticPayload(
  payload: SearchJurisSyntheticResult,
  relMd: string,
  maxBytes: number = DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES
): void {
  preservePointerInvariants(payload);
  const fits = () => jsonUtf8Bytes(payload) <= maxBytes;
  if (fits()) return;

  const courtTag = payload.jurisdiction_routing.executed_courts[0] || "JURIS";
  const presentKeys = getPresentTriageKeys(payload);

  if (presentKeys.length === 1) {
    const onlyKey = presentKeys[0];
    if (onlyKey === "tst_triage") compactTstTriageToBudget(payload, relMd, maxBytes);
    else if (onlyKey === "agu_triage") compactAguTriageToBudget(payload, relMd, maxBytes);
    else if (onlyKey === "tcu_triage") compactTcuTriageToBudget(payload, relMd, maxBytes);
    else compactSingleGenericBlock(payload, onlyKey, courtTag, relMd, maxBytes);
    preservePointerInvariants(payload);
    return;
  }

  if (presentKeys.length > 1) {
    for (const key of presentKeys) slimTriageBlock(payload[key], BUCKET_ORDERS_BY_KEY[key], 2, 22, true);
    compactPayloadOverheadStage(payload, relMd, courtTag, 1);
    if (fits()) { preservePointerInvariants(payload); return; }

    compactPayloadOverheadStage(payload, relMd, courtTag, 2);
    for (const key of presentKeys) slimTriageBlock(payload[key], BUCKET_ORDERS_BY_KEY[key], 1, 14, true);
    if (payload.agu_triage?.relational_summary) {
      payload.agu_triage.relational_summary = payload.agu_triage.relational_summary.slice(0, 32);
    }
    if (fits()) { preservePointerInvariants(payload); return; }

    compactPayloadOverheadStage(payload, relMd, courtTag, 3);
    for (const key of presentKeys) {
      const b = payload[key] as any;
      if (!b) continue;
      slimTriageBlock(b, BUCKET_ORDERS_BY_KEY[key], 0, 0, false);
      delete b.scope_note;
      delete b.coverage_summary;
    }
    if (fits()) { preservePointerInvariants(payload); return; }

    // Ordem determinística: tc_triage -> tcu_triage -> stj_triage -> stf_triage -> tst_triage -> agu_triage
    for (const key of TRIAGE_DROP_ORDER) {
      if (fits()) break;
      if (payload[key] && getPresentTriageKeys(payload).length > 1) delete payload[key];
    }
    if (fits()) { preservePointerInvariants(payload); return; }

    const lastKey = getPresentTriageKeys(payload)[0];
    if (lastKey) {
      const lastBlock = payload[lastKey] as any;
      delete lastBlock.buckets;
      delete lastBlock.raw_diff;
      delete lastBlock.relational_summary;
      if (payload.client_sphere) delete lastBlock.client_sphere;
      if (payload.client_regime) delete lastBlock.client_regime;
      trimOptionalFieldsBeforeDrop(payload, maxBytes);
      if (!fits()) delete payload[lastKey];
    }
  } else {
    compactPayloadOverheadStage(payload, relMd, courtTag, 1);
    if (fits()) { preservePointerInvariants(payload); return; }
    compactPayloadOverheadStage(payload, relMd, courtTag, 2);
    if (fits()) { preservePointerInvariants(payload); return; }
    compactPayloadOverheadStage(payload, relMd, courtTag, 3);
    if (fits()) { preservePointerInvariants(payload); return; }
  }

  if (payload.statutory_bridge_applied.length > 0) {
    payload.statutory_bridge_applied = [compactBridgeLabel(payload.statutory_bridge_applied[0], 16)];
  }
  preservePointerInvariants(payload);
  if (fits()) return;

  payload.statutory_bridge_applied = [];
  if (fits()) return;
  payload.top_hits = [];
  if (fits()) return;

  trimOptionalFieldsBeforeDrop(payload, maxBytes);
  preservePointerInvariants(payload);
  if (fits()) return;

  if (payload.live_degraded?.length) {
    const compacted = compactLiveDegradedEntries(payload.live_degraded);
    const highPriority = compacted.filter(
      (e) =>
        isStjCorpusDegradedEntry(e) ||
        isSearchBlockedDegradedEntry(e) ||
        isRealFailureDegradedEntry(e)
    );
    if (highPriority.length > 0) {
      payload.live_degraded = highPriority;
      if (fits()) return;
      const nonFatalPreserved = highPriority.filter(
        (e) => isStjCorpusDegradedEntry(e) || isSearchBlockedDegradedEntry(e)
      );
      payload.live_degraded = nonFatalPreserved.length > 0 ? nonFatalPreserved : [highPriority[0]];
      if (fits()) return;
      payload.live_degraded = payload.live_degraded.map((e) =>
        isSearchBlockedDegradedEntry(e) ? `${e.split("(")[0]}(search_blocked_recaptcha)` : e
      );
    } else {
      delete payload.live_degraded;
    }
  }
}
