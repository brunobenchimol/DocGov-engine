// ============================================================================
// Tipos Estruturais de Triagem Onda 3 & Erro Tipado STJ (docgov-engine v1.7.14)
// src/tools/juris/triage_types.ts
// ============================================================================

import type { ClientSphere } from "./types.ts";

export type JurisTriageMode = "triaged" | "raw" | "compare";

export interface TriageBucketItem {
  id: string;
  court?: string;
  kind: string;
  year?: number;
  title: string;
}

export interface TriageRawDiff {
  raw_total: number;
  raw_top_ids: string[];
  filtered_out_ids: string[];
}

export type StjCorpusStatus = "COMPLETE" | "BACKFILLING" | "UNINITIALIZED";

// ----------------------------------------------------------------------------
// Triagem STF (5 Baldes)
// ----------------------------------------------------------------------------

export type StfPrecedentBucket =
  | "vinculante_erga_omnes"
  | "sumulas_plenario"
  | "turmas"
  | "decisoes_monocraticas"
  | "nao_classificado";

export interface StfTriageCounts {
  vinculante_erga_omnes: number;
  sumulas_plenario: number;
  turmas: number;
  decisoes_monocraticas: number;
  nao_classificado: number;
  filtered_out: number;
}

export interface StfTriageBuckets {
  vinculante_erga_omnes: TriageBucketItem[];
  sumulas_plenario: TriageBucketItem[];
  turmas: TriageBucketItem[];
  decisoes_monocraticas: TriageBucketItem[];
  nao_classificado: TriageBucketItem[];
}

export interface StfTriageResult {
  mode: "triaged" | "compare";
  scope_note?: string;
  counts: StfTriageCounts;
  buckets: StfTriageBuckets;
  raw_diff?: TriageRawDiff;
}

// ----------------------------------------------------------------------------
// Triagem STJ (5 Baldes)
// ----------------------------------------------------------------------------

export type StjPrecedentBucket =
  | "precedentes_qualificados"
  | "corte_especial_secoes"
  | "turmas"
  | "decisoes_monocraticas"
  | "nao_classificado";

export interface StjTriageCounts {
  precedentes_qualificados: number;
  corte_especial_secoes: number;
  turmas: number;
  decisoes_monocraticas: number;
  nao_classificado: number;
  filtered_out: number;
}

export interface StjTriageBuckets {
  precedentes_qualificados: TriageBucketItem[];
  corte_especial_secoes: TriageBucketItem[];
  turmas: TriageBucketItem[];
  decisoes_monocraticas: TriageBucketItem[];
  nao_classificado: TriageBucketItem[];
}

export interface StjTriageResult {
  mode: "triaged" | "compare";
  corpus_status?: StjCorpusStatus;
  coverage_summary?: string;
  scope_note?: string;
  counts: StjTriageCounts;
  buckets: StjTriageBuckets;
  raw_diff?: TriageRawDiff;
}

// ----------------------------------------------------------------------------
// Triagem Cortes de Contas Estaduais/Distritais/Municipais — TCE-CE / TCDF
// ----------------------------------------------------------------------------

export type TcPrecedentBucket =
  | "sumulas_prejulgados_consultas"
  | "plenario"
  | "camaras"
  | "decisoes_singulares"
  | "nao_classificado";

export interface TcTriageCounts {
  sumulas_prejulgados_consultas: number;
  plenario: number;
  camaras: number;
  decisoes_singulares: number;
  nao_classificado: number;
  filtered_out: number;
}

export interface TcTriageBuckets {
  sumulas_prejulgados_consultas: TriageBucketItem[];
  plenario: TriageBucketItem[];
  camaras: TriageBucketItem[];
  decisoes_singulares: TriageBucketItem[];
  nao_classificado: TriageBucketItem[];
}

export interface TcTriageResult {
  mode: "triaged" | "compare";
  courts?: string[];
  scope_note?: string;
  counts: TcTriageCounts;
  buckets: TcTriageBuckets;
  raw_diff?: TriageRawDiff;
}

// ----------------------------------------------------------------------------
// Erro Tipado de Cobertura Incompleta do Corpus Local STJ
// ----------------------------------------------------------------------------

export const STJ_CORPUS_INCOMPLETE_CODE = "STJ_CORPUS_INCOMPLETE" as const;

export class StjCorpusIncompleteError extends Error {
  public readonly code = STJ_CORPUS_INCOMPLETE_CODE;
  public readonly court: string;
  public readonly corpusStatus?: StjCorpusStatus;

  constructor(
    message: string,
    options: { court?: string; corpusStatus?: StjCorpusStatus } = {}
  ) {
    super(message);
    this.name = "StjCorpusIncompleteError";
    this.court = options.court || "STJ";
    this.corpusStatus = options.corpusStatus;
  }
}

export function isStjCorpusIncompleteError(err: unknown): boolean {
  if (err instanceof StjCorpusIncompleteError) return true;
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === STJ_CORPUS_INCOMPLETE_CODE
  );
}

export function formatStjCorpusIncompleteError(
  err: unknown,
  ref?: string,
  court: string = "STJ"
): StjCorpusIncompleteError {
  const rawMsg =
    err instanceof Error ? err.message : typeof err === "string" ? err : String(err);
  const corpusStatus =
    typeof err === "object" && err !== null && "corpusStatus" in err
      ? ((err as { corpusStatus?: StjCorpusStatus }).corpusStatus ?? undefined)
      : undefined;

  const cleanBase = rawMsg.replace(/^\[STJ_CORPUS_INCOMPLETE\]\s*/i, "").trim();
  const targetLabel = ref ? ` para '${ref}'` : "";
  const hasSniperHint =
    /colegiado/i.test(cleanBase) && /date_hint/i.test(cleanBase) && /--sync-stj/i.test(cleanBase);

  const message = hasSniperHint
    ? `[STJ_CORPUS_INCOMPLETE] ${cleanBase}`
    : `[STJ_CORPUS_INCOMPLETE] Cobertura do corpus local ${court}${targetLabel} incompleta${
        cleanBase ? `: ${cleanBase}` : "."
      } Informe 'colegiado' e 'date_hint' (Modo Sniper) para busca direcionada ou execute 'docgov-engine --sync-stj' para sincronizar o corpus local.`;

  return new StjCorpusIncompleteError(message, { court, corpusStatus });
}
