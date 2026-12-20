// ============================================================================
// Tipos e Modelos do Domínio de Jurisprudência (docgov-engine v1.4.0)
// ============================================================================

import type { McpDeliveryEnvelopeFields } from "../../types/index.ts";
import type { TstTriageMode, TstTriageResult } from "./tst_precedent_triage.ts";
import type { AguTriageResult } from "./agu_precedent_triage.ts";
import type { TcuTriageResult } from "./tcu_precedent_triage.ts";
import type {
  StfTriageResult,
  StjCorpusStatus,
  StjTriageResult,
  TcTriageResult,
} from "./triage_types.ts";
export * from "./triage_types.ts";
export type {
  TstTriageMode,
  TstPrecedentBucket,
  TstTriageItem,
  TstTriageCounts,
  TstTriageBuckets,
  TstRawDiff,
  TstTriageResult,
} from "./tst_precedent_triage.ts";
export type {
  AguTriageMode,
  AguPrecedentBucket,
  AguDocumentSpecies,
  AguRelationalEfficacy,
  AguTriageItem,
  AguTriageCounts,
  AguTriageBuckets,
  AguRawDiff,
  AguTriageResult,
} from "./agu_precedent_triage.ts";
export type {
  TcuTriageMode,
  TcuPrecedentBucket,
  TcuTriageItem,
  TcuTriageCounts,
  TcuTriageBuckets,
  TcuRawDiff,
  TcuTriageResult,
} from "./tcu_precedent_triage.ts";

export type ClientSphere =
  | "FEDERAL"
  | "ESTADUAL"
  | "DISTRITAL"
  | "MUNICIPAL"
  | "NAO_INFORMADA";

export type ClientRegime = "DIREITO_PUBLICO" | "ESTATAL_13303" | "NAO_INFORMADO";

export type JurisStance = "DEFENSE" | "ATTACK" | "BOTH" | "NEUTRAL";
export type JurisLegalRegime = "13303" | "14133" | "BOTH" | "AUTO";
export type JurisRegimeDetected =
  | "LEI_13303_ESTATAIS"
  | "LEI_14133_ADM_DIRETA"
  | "NAO_APLICAVEL"
  | "NAO_IDENTIFICADO";
export type JurisdictionSphere = "STATE" | "MUNICIPAL" | "ALL";
export type StanceAlignment = "FAVORABLE" | "ADVERSE_DISTINGUISHING_REQUIRED" | "NEUTRAL";

export interface JurisdictionRoutingInfo {
  executed_courts: string[];
  unimplemented_uf_requested: string | null;
  supported_ufs: string[];
  fallback_notice: string | null;
}

export type JurisOrigin = "LIVE";
export type JurisSourceMode =
  | "LIVE"
  | "CACHE_TTL_FALLBACK"
  | "CIRCUIT_OPEN_FALLBACK"
  | "LIVE_FAILED";

export interface CourtDiagnostic {
  court: string;
  status: "ok" | "error";
  hits: number;
  latency_ms: number;
  error: string | null;
  source_mode?: JurisSourceMode;
  live_error?: string | null;
  coverage_warning?: string | null;
  cache_hit?: boolean;
  fetched_at?: string;
}

export interface StatutoryBridgeMapping {
  id: string;
  topic: string;
  art13303: string;
  art14133: string;
  sumulasTcu: string[];
  keywords: string[];
  distinguishingNote: string;
}

export interface JurisSearchResultItem {
  id: string;
  court: string;
  colegiado?: string;
  numero?: string;
  ano?: number;
  processo?: string;
  relator?: string;
  dataSessao?: string;
  entidade?: string;
  regimeLegal?: JurisRegimeDetected;
  indexacao?: string;
  tese?: string;
  tese_short?: string;
  dispositivo?: string;
  outcome?: string;
  stance_alignment?: StanceAlignment;
  relevance_score: number; // 0..100
  score?: number; // alias para relevance_score
  origin?: JurisOrigin;
  statutory_bridge_refs?: string[];
  matched_queries?: string[];
}

export interface SearchJurisOptions {
  caseDir?: string;
  query?: string;
  queries?: string; // alias para query
  courts?: string[];
  uf?: string;
  sphere?: JurisdictionSphere;
  stance?: JurisStance;
  regime?: JurisLegalRegime;
  colegiado?: string;
  anoMin?: number;
  limit?: number;
  force_live?: boolean;
  triage_mode?: TstTriageMode;
  client_sphere?: ClientSphere;
  client_regime?: ClientRegime;
  /** Flag interna usada por searchJuris para consolidar circuit breaker por rodada. */
  deferCircuitBreaker?: boolean;
}

export interface JurisQueryHistoryEntry {
  timestamp: string;
  query: string;
  courts: string[];
  stance: JurisStance;
  regime: JurisLegalRegime;
  client_sphere?: ClientSphere;
  client_regime?: ClientRegime;
  new_hits: number;
  tst_triage?: TstTriageResult;
  agu_triage?: AguTriageResult;
  tcu_triage?: TcuTriageResult;
  stf_triage?: StfTriageResult;
  stj_triage?: StjTriageResult;
  tc_triage?: TcTriageResult;
  stj_corpus_status?: StjCorpusStatus;
}

export interface SearchJurisSyntheticResult extends McpDeliveryEnvelopeFields {
  status: "success";
  engine_version: string;
  queries_executed: number;
  stance: JurisStance;
  regime: JurisLegalRegime;
  client_sphere?: ClientSphere;
  client_regime?: ClientRegime;
  total_hits: number;
  total_accumulated?: number;
  adverse_hits_count?: number;
  wave_number?: number;
  companion_results_path?: string;
  statutory_bridge_applied: string[];
  jurisdiction_routing: JurisdictionRoutingInfo;
  live_degraded?: string[];
  top_hits: Array<{
    id: string;
    court: string;
    score: number;
    relevance_score: number;
    stance_alignment?: JurisStanceAlignment;
    outcome: string;
    tese_short?: string;
  }>;
  tst_triage?: TstTriageResult;
  agu_triage?: AguTriageResult;
  tcu_triage?: TcuTriageResult;
  stf_triage?: StfTriageResult;
  stj_triage?: StjTriageResult;
  tc_triage?: TcTriageResult;
  stj_corpus_status?: StjCorpusStatus;
  results_md: string;
  next_step_hint: string;
}

export interface SearchJurisFileResult {
  engine_version: string;
  timestamp: string;
  query: string;
  queries_executed: string[];
  queries_history?: JurisQueryHistoryEntry[];
  stance: JurisStance;
  regime: JurisLegalRegime;
  client_sphere?: ClientSphere;
  client_regime?: ClientRegime;
  total_hits: number;
  total_accumulated?: number;
  adverse_hits_count?: number;
  wave_number?: number;
  wave_md_path?: string;
  statutory_bridge_applied: string[];
  normative_bridge: string[]; // alias obrigatório para statutory_bridge_applied (.NET Gen4)
  jurisdiction_routing: JurisdictionRoutingInfo;
  court_diagnostics?: CourtDiagnostic[];
  tst_triage?: TstTriageResult;
  agu_triage?: AguTriageResult;
  tcu_triage?: TcuTriageResult;
  stf_triage?: StfTriageResult;
  stj_triage?: StjTriageResult;
  tc_triage?: TcTriageResult;
  stj_corpus_status?: StjCorpusStatus;
  results: JurisSearchResultItem[];
}

// ============================================================================
// Fatiamento Anatômico em 6 Macro-Partes / 10 Sub-Camadas
// ============================================================================

export interface Layer1A_Metadata {
  tribunal: string;
  colegiado: string;
  numero: string;
  ano?: number;
  processo?: string;
  relator?: string;
  dataSessao?: string;
}

export interface Layer1B_EntityRegime {
  entidade?: string;
  regimeLegal: JurisRegimeDetected;
  isStateItEntity: boolean;
}

export interface Layer6A_ClosingQuorum {
  quorum: string;
  votos?: string;
  data?: string;
  client_sphere?: ClientSphere;
  client_regime?: ClientRegime;
  eficacia_relacional?: string;
  justificativa_relacional?: string;
}

export interface AnatomicalLayers {
  layer_1A_metadata: Layer1A_Metadata;
  layer_1B_entity_regime: Layer1B_EntityRegime;
  layer_2A_indexing_tags: string[];
  layer_2B_enunciado_tese: string;
  layer_3A_factual_controversy: string;
  layer_3B_defense_arguments: string;
  layer_3C_technical_unit_analysis: string;
  layer_4A_ratio_decidendi: string;
  layer_5A_operative_commands: string[];
  outcome_summary: string;
  layer_6A_closing_quorum: Layer6A_ClosingQuorum;
}

export interface TopicSectionSlice {
  title: string;
  rawText: string;
}

export interface AnatomicalSectionIndexEntry {
  label: string;
  startLine: number;
  endLine: number;
}

export interface SlicedDossierResult {
  layers: AnatomicalLayers;
  topicsMatched: number;
  matchedSections: TopicSectionSlice[];
  truncatedLayers?: boolean;
  sectionIndex?: AnatomicalSectionIndexEntry[];
  dossieMarkdown: string;
  fullMarkdown: string;
}

export interface FetchJurisOptions {
  caseDir?: string;
  acordaoIdOrUrl?: string;
  id?: string; // alias para acordaoIdOrUrl
  court?: string;
  shortname?: string;
  topicFilter?: string;
  stance?: JurisStance;
  colegiado?: string;
  date_hint?: string;
  force_live?: boolean;
  deferMarkdownWrite?: boolean;
  client_sphere?: ClientSphere;
  client_regime?: ClientRegime;
}

export interface FetchJurisSyntheticResult extends McpDeliveryEnvelopeFields {
  status: "success";
  engine_version: string;
  verified_authentic: true;
  source: JurisOrigin;
  canonical_id: string;
  court: string;
  colegiado: string;
  relator: string;
  regime_detected: JurisRegimeDetected;
  outcome: string;
  layers_extracted: string[];
  topics_matched: number;
  truncated_layers?: boolean;
  decision_year?: number | null;
  age_years?: number | null;
  section_index_summary?: string;
  dossie_sliced_md: string;
  inteiro_teor_full_md: string;
  next_step_hint: string;
}

// ============================================================================
// Provedor de Jurisprudência (Adapter Pattern)
// ============================================================================

export interface RawJurisSearchResult {
  id: string;
  court: string;
  colegiado?: string;
  numero?: string;
  ano?: number;
  processo?: string;
  relator?: string;
  dataSessao?: string;
  entidade?: string;
  indexacao?: string;
  tese?: string;
  dispositivo?: string;
  origin?: JurisOrigin;
  rawPayload?: any;
}

export interface RawJurisFetchResult {
  id: string;
  court: string;
  exists: boolean;
  source?: JurisOrigin;
  cache_hit?: boolean;
  fetched_at?: string;
  rawTextOrJson: any;
}

export type JurisdictionTier = "FEDERAL" | "STATE" | "MUNICIPAL";

export interface FetchProviderOptions {
  force_live?: boolean;
  colegiado?: string;
  date_hint?: string;
}

export interface JurisdictionProvider {
  readonly courtId: string;
  readonly tier?: JurisdictionTier;
  readonly uf?: string;
  readonly handlesMunicipalSphere?: boolean;
  readonly defaultFederal?: boolean;
  readonly envOverrideKey?: string;
  readonly liveSmokeQuery?: string;
  readonly idPatterns?: RegExp[];
  search(query: string, options?: Partial<SearchJurisOptions>): Promise<RawJurisSearchResult[]>;
  searchWithDiagnostic?(query: string, options?: Partial<SearchJurisOptions>): Promise<{
    hits: RawJurisSearchResult[];
    diagnostic: CourtDiagnostic;
    tst_triage?: TstTriageResult;
    agu_triage?: AguTriageResult;
    tcu_triage?: TcuTriageResult;
    stf_triage?: StfTriageResult;
    stj_triage?: StjTriageResult;
    tc_triage?: TcTriageResult;
    stj_corpus_status?: StjCorpusStatus;
  }>;
  fetch(idOrRef: string, options?: FetchProviderOptions): Promise<RawJurisFetchResult | null>;
  resetCircuit?(): void;
  recordRoundSuccess?(): void;
  recordRoundFailure?(subQueryCount?: number): void;
}
