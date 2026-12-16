// ============================================================================
// Núcleo Puro de Triagem e Compactação de Precedentes (0 I/O — v1.7.6)
// docgov-engine — src/tools/juris/precedent_triage_core.ts
// ============================================================================

import { basename } from "node:path";
import type { RawJurisSearchResult, SearchJurisSyntheticResult } from "./types.ts";
import type { TriageBucketItem } from "./triage_types.ts";
import { truncateCleanWithEllipsis } from "./anatomical_metadata_helpers.ts";

export type { TriageBucketItem };

export function isStjCorpusDegradedEntry(entry: string): boolean {
  return /^STJ\((?:backfilling|uninitialized|colegiado_nao_sincronizado):/i.test(
    String(entry || "").trim()
  );
}

export function isSearchBlockedDegradedEntry(entry: string): boolean {
  return /^[A-Z0-9_-]+\(search_blocked_recaptcha(?::|\))/i.test(String(entry || "").trim());
}

export function isRealFailureDegradedEntry(entry: string): boolean {
  const s = String(entry || "").trim();
  if (/ttl_cache/i.test(s)) return false;
  return /\((?:live_failed|circuit_open)(?:[:)]|$)/i.test(s);
}

export function compactLiveDegradedEntries(entries: string[]): string[] {
  const realFailures: string[] = [];
  const stjNotices: string[] = [];
  const cacheFallbacks: string[] = [];

  for (const raw of entries) {
    const s = String(raw || "").trim();
    if (!s) continue;
    if (isStjCorpusDegradedEntry(s) || isSearchBlockedDegradedEntry(s)) {
      stjNotices.push(s);
      continue;
    }
    const courtMatch = s.match(/^([A-Z0-9_-]+)\(/i);
    const c = courtMatch ? courtMatch[1].toUpperCase() : "JURIS";
    if (isRealFailureDegradedEntry(s)) {
      const kind = /circuit_open/i.test(s) ? "circuit_open" : "live_failed";
      realFailures.push(`${c}(${kind})`);
    } else if (/ttl_cache/i.test(s)) {
      cacheFallbacks.push(`${c}(ttl_cache)`);
    } else {
      realFailures.push(s.length > 32 ? `${s.slice(0, 29)}...` : s);
    }
  }

  return Array.from(new Set([...realFailures, ...stjNotices, ...cacheFallbacks]));
}

export const DEFAULT_STOPWORDS_PT_LEGAL = new Set([
  "com", "sem", "para", "por", "dos", "das", "que", "uma", "uns", "nao", "sobre", "entre",
  "pela", "pelo", "pelas", "pelos", "como", "mais", "menos", "seja", "sao", "foi", "sera",
  "tribunal", "superior", "trabalho", "tst", "acordao", "decisao", "processo", "recurso",
  "lei", "art", "artigo", "publica", "publico", "administracao", "ente", "entes",
]);

export function asCleanText(val: unknown): string {
  if (typeof val === "string") return val.replace(/\s+/g, " ").trim();
  if (Array.isArray(val)) {
    return val.map((item) => asCleanText(item)).filter((s) => s.length > 0).join("; ");
  }
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  return "";
}

export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function tokenizeNormalized(
  text: string,
  stopwords: Set<string> = DEFAULT_STOPWORDS_PT_LEGAL
): string[] {
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const tok of normalizeText(text).match(/[a-z0-9]{3,}/g) || []) {
    if (stopwords.has(tok) || seen.has(tok)) continue;
    seen.add(tok);
    tokens.push(tok);
  }
  return tokens;
}

export function parseReliableYearValue(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isInteger(raw)) {
    return raw >= 1940 && raw <= 2099 ? raw : undefined;
  }
  if (typeof raw === "boolean" || raw == null) return undefined;
  const trimmed = Array.isArray(raw)
    ? asCleanText(raw)
    : typeof raw === "string"
    ? raw.trim()
    : "";
  if (!trimmed) return undefined;
  const isoMatch = trimmed.match(/^((?:19|20)\d{2})(?:-\d{2}-\d{2}|$)/);
  if (isoMatch) return parseInt(isoMatch[1], 10);
  const brMatch = trimmed.match(/^\d{2}\/\d{2}\/((?:19|20)\d{2})(?:\s|$)/);
  return brMatch ? parseInt(brMatch[1], 10) : undefined;
}

export function extractReliableYear(
  hit: RawJurisSearchResult,
  extraDateFields: string[] = []
): number | undefined {
  const raw = hit.rawPayload || {};
  const candidates: unknown[] = [
    hit.dataSessao,
    raw.dtaJulgamento,
    raw.dtaPublicacao,
    raw.dataJulgamento,
    raw.dataPublicacao,
    ...extraDateFields.map((f) => raw[f]),
  ];
  for (const cand of candidates) {
    const parsed = parseReliableYearValue(cand);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

export function extractAssuntosText(raw: any): string {
  const arr = raw?.assuntos;
  if (!Array.isArray(arr)) return asCleanText(arr);
  return arr
    .map((a: any) =>
      typeof a === "string"
        ? a
        : asCleanText(a?.descricao || a?.desAssunto || a?.nome || a?.titulo)
    )
    .filter(Boolean)
    .join(" ");
}

export function tokenMatches(
  queryToken: string,
  hitTokens: string[],
  lexicalEquivalences: Record<string, string[]> = {}
): boolean {
  if (hitTokens.includes(queryToken)) return true;
  const eqs = lexicalEquivalences[queryToken];
  if (eqs && eqs.some((eq) => hitTokens.includes(eq))) return true;
  if (queryToken.length < 5) return false;
  const stem = queryToken.slice(0, 5);
  return hitTokens.some(
    (ht) => ht.startsWith(stem) || (ht.length >= 5 && queryToken.startsWith(ht.slice(0, 5)))
  );
}

export interface PertinenceFilterConfig {
  stopwords?: Set<string>;
  lexicalEquivalences?: Record<string, string[]>;
  hasBypass?: (query: string) => boolean;
  isExactMatch?: (hit: RawJurisSearchResult, query: string) => boolean;
  buildHaystack?: (hit: RawJurisSearchResult) => string;
}

function defaultBuildHaystack(hit: RawJurisSearchResult): string {
  const raw = hit.rawPayload || {};
  return [
    hit.id,
    hit.processo,
    hit.indexacao,
    hit.tese,
    hit.dispositivo,
    raw.titulo,
    raw.txtEmentaHighlight,
    extractAssuntosText(raw),
  ]
    .map((s) => asCleanText(s))
    .filter((s) => s.length > 0)
    .join(" ");
}

export function filterHitsByPertinence(
  hits: RawJurisSearchResult[],
  query: string,
  config: PertinenceFilterConfig = {}
): { kept: RawJurisSearchResult[]; filteredOut: RawJurisSearchResult[]; bypassApplied: boolean } {
  if (hits.length === 0) return { kept: [], filteredOut: [], bypassApplied: false };
  if (config.hasBypass?.(query)) return { kept: hits, filteredOut: [], bypassApplied: true };

  const stopwords = config.stopwords ?? DEFAULT_STOPWORDS_PT_LEGAL;
  const queryTokens = tokenizeNormalized(query, stopwords);
  if (queryTokens.length === 0) return { kept: hits, filteredOut: [], bypassApplied: true };

  const lexicalEq = config.lexicalEquivalences ?? {};
  const haystackFn = config.buildHaystack ?? defaultBuildHaystack;
  const kept: RawJurisSearchResult[] = [];
  const filteredOut: RawJurisSearchResult[] = [];

  for (const hit of hits) {
    if (config.isExactMatch?.(hit, query)) {
      kept.push(hit);
      continue;
    }
    const hitTokens = tokenizeNormalized(haystackFn(hit), stopwords);
    let matched = 0;
    let strongMatch = false;
    for (const qt of queryTokens) {
      if (tokenMatches(qt, hitTokens, lexicalEq)) {
        matched++;
        if (qt.length >= 8) strongMatch = true;
      }
    }
    const ratio = matched / queryTokens.length;
    const isRelevant =
      queryTokens.length <= 2 ? matched >= 1 : matched >= 2 || ratio >= 0.4 || strongMatch;
    if (isRelevant) kept.push(hit);
    else filteredOut.push(hit);
  }
  return { kept, filteredOut, bypassApplied: false };
}

const GENERIC_PORTAL_INDEXACAO_RE =
  /^(?:TCM-PA\s*;\s*(?:NOTICIA_PORTAL|LEGISLACAO-E-ATOS\b.*)|NOT[ÍI]CIA\s+PORTAL\b.*|PORTAL\s+TCE-PA)$/i;

export function buildShortTitle(hit: RawJurisSearchResult, maxLen: number = 90): string {
  const hitId = asCleanText(hit.id);
  const idx = asCleanText(hit.indexacao);
  const tese = asCleanText(hit.tese);
  const source =
    (idx && !GENERIC_PORTAL_INDEXACAO_RE.test(idx) ? idx : "") ||
    tese ||
    idx ||
    asCleanText(hit.processo) ||
    hitId;
  if (!source) return hitId;
  return trimTitle(source, maxLen);
}

export function pushUniqueIds(
  target: string[],
  seen: Set<string>,
  ids: string[],
  skip?: Set<string>
): void {
  for (const id of ids) {
    const norm = id.toUpperCase();
    if (!seen.has(norm) && !skip?.has(norm)) {
      seen.add(norm);
      target.push(id);
    }
  }
}

export function trimTitle(title: string, maxLen: number): string {
  if (title.length <= maxLen) return title;
  if (maxLen >= 20) return truncateCleanWithEllipsis(title, maxLen);
  return maxLen <= 3 ? title.slice(0, maxLen) : `${title.slice(0, maxLen - 3)}...`;
}

export function limitBucketsGeneric<K extends string>(
  order: readonly K[],
  source: Record<K, TriageBucketItem[]>,
  caps: Record<K, number>,
  titleMaxLen: number
): Record<K, TriageBucketItem[]> {
  const out = {} as Record<K, TriageBucketItem[]>;
  for (const key of order) {
    out[key] = source[key].slice(0, caps[key]).map((it) => ({
      ...it,
      title: trimTitle(it.title, titleMaxLen),
    }));
  }
  return out;
}

export function limitBucketsByPriorityGeneric<K extends string>(
  order: readonly K[],
  source: Record<K, TriageBucketItem[]>,
  maxTotal: number,
  titleMaxLen: number
): Record<K, TriageBucketItem[]> {
  const out = {} as Record<K, TriageBucketItem[]>;
  for (const key of order) out[key] = [];
  let remaining = maxTotal;
  for (const key of order) {
    if (remaining <= 0) break;
    const take = Math.min(source[key].length, remaining);
    out[key] = source[key].slice(0, take).map((it) => ({
      ...it,
      title: trimTitle(it.title, titleMaxLen),
    }));
    remaining -= take;
  }
  return out;
}

export function jsonUtf8Bytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf-8");
}

export function compactBridgeLabel(label: string, maxLen: number): string {
  const clean = String(label || "").trim();
  if (clean.length <= maxLen) return clean;
  const colonIdx = clean.indexOf(":");
  if (colonIdx > 0 && colonIdx <= maxLen) {
    return clean.slice(0, colonIdx).trim();
  }
  return maxLen <= 3 ? clean.slice(0, maxLen) : `${clean.slice(0, maxLen - 3)}...`;
}

export function slimTopHitsInPlace(
  payload: SearchJurisSyntheticResult,
  maxItems: number,
  maxTeseLen: number
): void {
  if (!Array.isArray(payload.top_hits) || payload.top_hits.length === 0) return;
  payload.top_hits = payload.top_hits.slice(0, maxItems).map((hit) => {
    const slim: SearchJurisSyntheticResult["top_hits"][number] = {
      id: hit.id,
      court: hit.court,
      score: hit.score,
      relevance_score: hit.relevance_score,
      ...(hit.stance_alignment ? { stance_alignment: hit.stance_alignment } : {}),
      outcome: hit.outcome,
    };
    if (maxTeseLen > 0 && hit.tese_short) {
      slim.tese_short = trimTitle(hit.tese_short, maxTeseLen);
    }
    return slim;
  });
}

export const SEARCH_JURIS_POINTER_HINT = "Chamar read_file em artifact_path.";

function isPointerEnvelope(payload: SearchJurisSyntheticResult): boolean {
  return (payload as any).delivery_mode === "POINTER";
}

export function compactPayloadOverheadStage(
  payload: SearchJurisSyntheticResult,
  relMd: string,
  courtTag: string,
  level: 1 | 2 | 3
): void {
  const isPointer = isPointerEnvelope(payload);

  if (level === 1) {
    payload.next_step_hint = isPointer
      ? SEARCH_JURIS_POINTER_HINT
      : relMd.length > 44
        ? "Ver results_md"
        : `Consulte ${relMd}`;
    slimTopHitsInPlace(payload, 2, 36);
    if (payload.statutory_bridge_applied.length > 2) {
      payload.statutory_bridge_applied = payload.statutory_bridge_applied.slice(0, 2);
    }
    return;
  }

  if (level === 2) {
    payload.next_step_hint = isPointer ? SEARCH_JURIS_POINTER_HINT : "Ver results_md";
    slimTopHitsInPlace(payload, 2, 0);
    if (payload.statutory_bridge_applied.length > 1) {
      payload.statutory_bridge_applied = payload.statutory_bridge_applied.slice(0, 1);
    }
    if (payload.live_degraded?.length) {
      payload.live_degraded = compactLiveDegradedEntries(payload.live_degraded);
    }
    if (payload.jurisdiction_routing.fallback_notice) {
      payload.jurisdiction_routing.fallback_notice = payload.jurisdiction_routing.unimplemented_uf_requested
        ? `UF '${payload.jurisdiction_routing.unimplemented_uf_requested}' -> fallback.`
        : "Fallback.";
    }
    return;
  }

  if (isPointer) {
    payload.next_step_hint = SEARCH_JURIS_POINTER_HINT;
    delete (payload as any).results_md;
  } else {
    payload.next_step_hint = "Ver results_md";
    payload.results_md = basename(payload.results_md || relMd);
  }
  const routingAny = payload.jurisdiction_routing as any;
  delete routingAny.supported_ufs;
  if (routingAny.unimplemented_uf_requested == null) {
    delete routingAny.unimplemented_uf_requested;
  }
  if (routingAny.fallback_notice == null) {
    delete routingAny.fallback_notice;
  }
  slimTopHitsInPlace(payload, 1, 0);
  if (payload.statutory_bridge_applied.length > 0) {
    payload.statutory_bridge_applied = [
      compactBridgeLabel(payload.statutory_bridge_applied[0], 28),
    ];
  }
}

export function trimOptionalFieldsBeforeDrop(
  payload: SearchJurisSyntheticResult,
  maxBytes: number = 880
): void {
  if (isPointerEnvelope(payload)) {
    payload.next_step_hint = SEARCH_JURIS_POINTER_HINT;
    delete (payload as any).results_md;
  } else {
    payload.next_step_hint = "md";
    payload.results_md = "md";
  }
  delete (payload as any).total_accumulated;
  if (payload.statutory_bridge_applied.length > 0) {
    payload.statutory_bridge_applied = [
      compactBridgeLabel(payload.statutory_bridge_applied[0], 12),
    ];
  }
  if (payload.top_hits[0]) {
    const h = payload.top_hits[0] as any;
    delete h.tese_short;
    delete h.score;
  }
  // Em caminhos longos (ex.: Windows %TEMP%), libera ~56B de metadados redundantes antes de descartar *_triage
  if (jsonUtf8Bytes(payload) > maxBytes) delete (payload as any).queries_executed;
  if (jsonUtf8Bytes(payload) > maxBytes) delete (payload as any).stance;
  if (jsonUtf8Bytes(payload) > maxBytes) delete (payload as any).regime;
  if (jsonUtf8Bytes(payload) > maxBytes && payload.adverse_hits_count === 0) {
    delete (payload as any).adverse_hits_count;
  }
}
