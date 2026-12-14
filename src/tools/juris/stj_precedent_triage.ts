// ============================================================================
// Triagem Nativa de Precedentes — STJ (0 I/O — docgov-engine v1.7.14)
// src/tools/juris/stj_precedent_triage.ts
// ============================================================================

import type {
  RawJurisSearchResult,
  StjCorpusStatus,
  StjPrecedentBucket,
  StjTriageBuckets,
  StjTriageCounts,
  StjTriageResult,
  TriageBucketItem,
} from "./types.ts";
import {
  asCleanText,
  extractReliableYear,
  filterHitsByPertinence,
  normalizeText,
} from "./precedent_triage_core.ts";

export type StjTriageMode = "triaged" | "raw" | "compare";

export interface StjTriageMetadata {
  corpusStatus?: StjCorpusStatus;
  coverageSummary?: string;
  scopeNoteSuffix?: string;
}

const STJ_LEXICAL_EQUIVALENCES: Record<string, string[]> = {
  licitacao: ["pregao", "certame", "edital", "contratacao", "concorrencia"],
  terceirizacao: ["subsidiaria", "trabalhista", "inadimplemento", "fiscalizacao"],
  repetitivo: ["tema", "tese", "afetado", "qualificado", "precedente"],
  orcamento: ["sigiloso", "estimativa", "referencial", "preco"],
  contrato: ["aditivo", "reequilibrio", "rescisao", "sancao"],
};

export const STJ_SCOPE_NOTE =
  "Hierarquia STJ: Precedentes Qualificados (Tema/IAC/PUIL) > Corte Especial/Seções > Turmas > Monocráticas. Nota: o portal de Dados Abertos do STJ não disponibiliza dataset próprio de Súmulas.";

const PENDING_SITUACAO_RE =
  /\b(afetad[ao]|em\s+julgamento|pendente|em\s+afetacao|proposta\s+de\s+afetacao|proafr|admitid[ao]|relevancia\s+reconhecida|sobrestad[ao]|possivel\s+revisao\s+de\s+tese|sem\s+julgamento\s+de\s+merito)\b/i;

const CANCELLED_STATUS_RE =
  /\b(cancelad[ao]|desafetad[ao]|prejudicad[ao]|cancelamento\s+d[eo]\s+tema|desafetacao\s+d[eo]\s+tema|(?:cancelar|desafetar|cancela|desafeta)\s+(?:o\s+)?tema)\b/i;

const OTHER_BLOCKING_SITUACAO_RE = /\bsem\s+processo\s+vinculado\b/i;

const MIRROR_REPETITIVO_META_RE =
  /\b(julgamento\s+submetido\s+ao\s+rito\s+dos\s+recursos\s+repetitivos|recurso\s+especial\s+repetitivo|tema\s+repetitivo\s*(?:n[º°o.]?\s*)?\d+|proposta\s+de\s+afetacao)\b/i;

const MIRROR_REPETITIVO_HEAD_RE =
  /\b(proposta\s+de\s+afetacao|recurso\s+especial\s+repetitivo|afetacao\s+do\s+tema|tema\s+repetitivo\s*(?:n[º°o.]?\s*)?\d+|questao\s+de\s+ordem[\s\S]{0,80}\btema\s*(?:repetitivo\s*)?\d+|(?:cancelamento|desafetacao)\s+d[eo]\s+tema\s*(?:repetitivo\s*)?\d+)\b/i;

const MIRROR_PENDING_RE =
  /\b(proposta\s+de\s+afetacao|acordao\s+de\s+afetacao|afetacao\s+do\s+recurso\s+especial|afetado\s+ao\s+rito|pendente\s+de\s+julgamento|sem\s+julgamento\s+de\s+merito)\b/i;

const MIRROR_JUDGED_MERIT_RE =
  /\b(tese\s+firmada|fixada\s+a\s+seguinte\s+tese|transito\s+em\s+julgado|merito\s+julgado)\b/i;

function detectQualifiedKind(ctx: {
  tipoPrecNorm: string;
  idNorm: string;
  procNorm: string;
  siglaNorm: string;
  temaNorm: string;
  mirrorMetaNorm: string;
  ementaHeadNorm: string;
}): "TEMA" | "IAC" | "PUIL" | null {
  const { tipoPrecNorm, idNorm, procNorm, siglaNorm, temaNorm, mirrorMetaNorm, ementaHeadNorm } = ctx;
  if (
    /\bpuil\b/i.test(tipoPrecNorm) ||
    /^stj-puil-/i.test(idNorm) ||
    /\bpuil\s*[-:#]?\s*\d+/i.test(procNorm) ||
    /^puil\b/i.test(siglaNorm) ||
    /\bpedido\s+de\s+uniformizacao\s+de\s+interpretacao\s+de\s+lei\b/i.test(ementaHeadNorm)
  ) {
    return "PUIL";
  }
  if (
    /\biac\b/i.test(tipoPrecNorm) ||
    /^stj-iac-/i.test(idNorm) ||
    /\biac\s*[-:#]?\s*\d+/i.test(procNorm) ||
    /^iac\b/i.test(siglaNorm) ||
    /\biac\s*(?:n[º°o.]?\s*)?\d+/i.test(temaNorm) ||
    /\bincidente\s+de\s+assuncao\s+de\s+competencia\b/i.test(ementaHeadNorm)
  ) {
    return "IAC";
  }
  if (
    /\b(tema|repetitiv[ao]|recurso\s+repetitivo|prr|irr)\b/i.test(tipoPrecNorm) ||
    /^stj-tema-/i.test(idNorm) ||
    /\btema\s*[-:#]?\s*\d+/i.test(procNorm) ||
    /\bproafr\b/i.test(siglaNorm) ||
    /\bproafr\b/i.test(procNorm) ||
    /\btema\s*(?:repetitivo\s*)?(?:n[º°o.]?\s*)?\d+/i.test(temaNorm) ||
    /^\d{1,5}$/.test(temaNorm) ||
    MIRROR_REPETITIVO_META_RE.test(mirrorMetaNorm) ||
    MIRROR_REPETITIVO_HEAD_RE.test(ementaHeadNorm)
  ) {
    return "TEMA";
  }
  return null;
}

function classifySecaoOrCorte(orgaoNorm: string): string | null {
  if (/\bcorte\s+especial\b/i.test(orgaoNorm)) return "CORTE_ESPECIAL";
  if (/\b(?:primeira|1[ªa]?)\s+secao\b/i.test(orgaoNorm)) return "1A_SECAO";
  if (/\b(?:segunda|2[ªa]?)\s+secao\b/i.test(orgaoNorm)) return "2A_SECAO";
  if (/\b(?:terceira|3[ªa]?)\s+secao\b/i.test(orgaoNorm)) return "3A_SECAO";
  return null;
}

function classifyTurma(orgaoNorm: string): string | null {
  if (/\b(?:primeira|1[ªa]?)\s+turma\b/i.test(orgaoNorm)) return "1A_TURMA";
  if (/\b(?:segunda|2[ªa]?)\s+turma\b/i.test(orgaoNorm)) return "2A_TURMA";
  if (/\b(?:terceira|3[ªa]?)\s+turma\b/i.test(orgaoNorm)) return "3A_TURMA";
  if (/\b(?:quarta|4[ªa]?)\s+turma\b/i.test(orgaoNorm)) return "4A_TURMA";
  if (/\b(?:quinta|5[ªa]?)\s+turma\b/i.test(orgaoNorm)) return "5A_TURMA";
  if (/\b(?:sexta|6[ªa]?)\s+turma\b/i.test(orgaoNorm)) return "6A_TURMA";
  return null;
}

export function classifyStjHit(hit: RawJurisSearchResult): {
  bucket: StjPrecedentBucket;
  kind: string;
  marker?: string;
} {
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  const tipoPrecedente = asCleanText(raw.tipo_precedente || raw.tipoPrecedente);
  const situacao = asCleanText(raw.situacao);
  const tipoDecisao = asCleanText(raw.tipo_decisao || raw.tipoDeDecisao || raw.tipoDecisao);
  const orgaoJulgador = asCleanText(
    raw.orgao_julgador || raw.nomeOrgaoJulgador || (hit.colegiado !== "NAO_INFORMADO" ? hit.colegiado : "")
  );

  const tipoPrecNorm = normalizeText(tipoPrecedente);
  const situacaoNorm = normalizeText(situacao);
  const tipoDecNorm = normalizeText(tipoDecisao);
  const orgaoNorm = normalizeText(orgaoJulgador);
  const idNorm = normalizeText(asCleanText(hit.id));
  const procNorm = normalizeText(asCleanText(hit.processo));
  const siglaNorm = normalizeText(asCleanText(raw.sigla_classe || raw.siglaClasse));
  const temaNorm = normalizeText(asCleanText(raw.tema));
  const notasNorm = normalizeText(asCleanText(raw.notas));
  const infoCompNorm = normalizeText(asCleanText(raw.informacoes_complementares || raw.informacoesComplementares));
  const idxNorm = normalizeText(asCleanText(hit.indexacao));
  const ementaHeadNorm = normalizeText(asCleanText(raw.ementa || hit.tese).slice(0, 600));
  const decisaoNorm = normalizeText(asCleanText(raw.decisao || hit.dispositivo));
  const mirrorMetaNorm = [temaNorm, notasNorm, infoCompNorm, idxNorm].filter(Boolean).join(" ");
  const mirrorSignalNorm = [siglaNorm, procNorm, mirrorMetaNorm, ementaHeadNorm, decisaoNorm]
    .filter(Boolean)
    .join(" ");

  // Balde 5 explícito: SIRDR e Controvérsia (sempre fora do balde vinculante)
  if (
    tipoPrecNorm.includes("sirdr") ||
    /\bsirdr\b/i.test(idNorm) ||
    /\bsirdr\b/i.test(procNorm) ||
    /\bsirdr\b/i.test(siglaNorm) ||
    /\bsirdr\b/i.test(temaNorm)
  ) {
    return { bucket: "nao_classificado", kind: "SIRDR", marker: "[SIRDR]" };
  }
  if (
    tipoPrecNorm.includes("controversia") ||
    /\bcontroversia\b/i.test(idNorm) ||
    /\bcontroversia\b/i.test(procNorm) ||
    /\bcontroversia\b/i.test(temaNorm) ||
    /\bcontroversia\s*(?:n[º°o.]?\s*)?\d+/i.test(mirrorSignalNorm)
  ) {
    return {
      bucket: "nao_classificado",
      kind: "CONTROVERSIA",
      marker: "[CONTROVÉRSIA — NÃO VINCULANTE]",
    };
  }

  // Balde 1: Precedentes Qualificados (Tema Repetitivo, IAC, PUIL) — P1 e Espelhos
  const precKind = detectQualifiedKind({
    tipoPrecNorm,
    idNorm,
    procNorm,
    siglaNorm,
    temaNorm,
    mirrorMetaNorm,
    ementaHeadNorm,
  });
  if (precKind) {
    const mirrorStatusText = [notasNorm, infoCompNorm, ementaHeadNorm, decisaoNorm].filter(Boolean).join(" ");
    if (
      (situacaoNorm && CANCELLED_STATUS_RE.test(situacaoNorm)) ||
      (!situacaoNorm && CANCELLED_STATUS_RE.test(mirrorStatusText))
    ) {
      return {
        bucket: "nao_classificado",
        kind: `${precKind}_CANCELADO`,
        marker: "[CANCELADO]",
      };
    }
    if (situacaoNorm && OTHER_BLOCKING_SITUACAO_RE.test(situacaoNorm)) {
      return {
        bucket: "nao_classificado",
        kind: `${precKind}_IMPEDITIVO`,
        marker: `[STATUS IMPEDITIVO: ${situacao}]`,
      };
    }
    const isReafirmacao = situacaoNorm.includes("reafirmacao");
    const isPendingP1 = Boolean(situacaoNorm && !isReafirmacao && PENDING_SITUACAO_RE.test(situacaoNorm));
    const isPendingMirror =
      !situacaoNorm &&
      (/\bproafr\b/i.test(siglaNorm) ||
        /\bproafr\b/i.test(procNorm) ||
        (MIRROR_PENDING_RE.test(mirrorSignalNorm) && !MIRROR_JUDGED_MERIT_RE.test(mirrorSignalNorm)));
    if (isPendingP1 || isPendingMirror) {
      return {
        bucket: "precedentes_qualificados",
        kind: `${precKind}_PENDENTE`,
        marker: "[AFETADO-PENDENTE]",
      };
    }
    return { bucket: "precedentes_qualificados", kind: precKind };
  }

  // Balde 4 antes de colegiados quando tipoDeDecisao indicar monocrática/terminativa
  const isMono =
    /\b(monocratic[ao]|terminativ[ao]|decisao\s+singular)\b/i.test(tipoDecNorm) ||
    /\bmonocratic[ao]\b/i.test(orgaoNorm);
  if (isMono) {
    return { bucket: "decisoes_monocraticas", kind: "MONOCRATICA" };
  }

  // Balde 2: Corte Especial & Seções
  const secaoKind = classifySecaoOrCorte(orgaoNorm);
  if (secaoKind) {
    return { bucket: "corte_especial_secoes", kind: secaoKind };
  }

  // Balde 3: Turmas (1ª a 6ª)
  const turmaKind = classifyTurma(orgaoNorm);
  if (turmaKind) {
    return { bucket: "turmas", kind: turmaKind };
  }

  return { bucket: "nao_classificado", kind: "UNCLASSIFIED" };
}

function hasStjBypass(query: string): boolean {
  return (
    /\b(?:tema|iac|puil|sirdr)\s*(?:stj\s*)?(?:n[º°o]\s*)?\d+/i.test(query) ||
    /\b(?:resp|aresp|rms|agint|agrg|edcl|eresp|cc|rcl)\s*[-:#]?\s*\d+/i.test(query) ||
    /\bs[úu]mula\s*(?:stj\s*)?(?:n[º°o]\s*)?\d+/i.test(query) ||
    /\bstj[-_][a-z0-9-]+/i.test(query)
  );
}

function isStjExactMatch(hit: RawJurisSearchResult, query: string): boolean {
  const normQuery = normalizeText(query);
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  const candidates = [
    asCleanText(hit.id),
    asCleanText(raw.id),
    asCleanText(hit.numero),
    asCleanText(raw.numero_precedente),
    asCleanText(raw.numero_processo),
    asCleanText(raw.numero_registro),
    asCleanText(raw.tema),
  ];
  return candidates.some((c) => c.length >= 2 && normQuery.includes(normalizeText(c)));
}

function buildStjHaystack(hit: RawJurisSearchResult): string {
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  return [
    hit.id,
    hit.processo,
    hit.colegiado,
    hit.indexacao,
    hit.tese,
    hit.dispositivo,
    raw.tipo_precedente,
    raw.situacao,
    raw.orgao_julgador,
    raw.questao_submetida,
    raw.tese_firmada,
    raw.ementa,
    raw.decisao,
    raw.tese_juridica,
    raw.tema,
    raw.assuntos,
    raw.informacoes_complementares,
  ]
    .map((v) => asCleanText(v))
    .filter((s) => s.length > 0)
    .join(" ");
}

function emptyStjBuckets(): StjTriageBuckets {
  return {
    precedentes_qualificados: [],
    corte_especial_secoes: [],
    turmas: [],
    decisoes_monocraticas: [],
    nao_classificado: [],
  };
}

function buildStjCounts(buckets: StjTriageBuckets, filteredOutCount: number): StjTriageCounts {
  return {
    precedentes_qualificados: buckets.precedentes_qualificados.length,
    corte_especial_secoes: buckets.corte_especial_secoes.length,
    turmas: buckets.turmas.length,
    decisoes_monocraticas: buckets.decisoes_monocraticas.length,
    nao_classificado: buckets.nao_classificado.length,
    filtered_out: filteredOutCount,
  };
}

function buildStjItemTitle(hit: RawJurisSearchResult, marker?: string): string {
  const maxLen = marker ? Math.max(24, 90 - marker.length - 1) : 90;
  const processo = asCleanText(hit.processo);
  const ementa = asCleanText(hit.tese);
  const rawIndexacao = asCleanText(hit.indexacao);
  const safeIndexacao = rawIndexacao && !/^LEG:FED\b/i.test(rawIndexacao) ? rawIndexacao : "";

  let raw = "";
  if (processo && ementa) {
    raw = ementa.toLowerCase().startsWith(processo.toLowerCase())
      ? ementa
      : `${processo}: ${ementa}`;
  } else if (ementa) {
    raw = ementa;
  } else if (processo && safeIndexacao) {
    raw = `${processo}: ${safeIndexacao}`;
  } else {
    raw = safeIndexacao || processo || asCleanText(hit.id);
  }

  const short = raw.length > maxLen ? `${raw.slice(0, maxLen - 3)}...` : raw;
  return marker ? `${marker} ${short}` : short;
}

export function triageStjPrecedents(
  hits: RawJurisSearchResult[],
  query: string,
  mode: "triaged" | "compare",
  meta: StjTriageMetadata = {}
): { keptHits: RawJurisSearchResult[]; triage: StjTriageResult } {
  const { kept, filteredOut } = filterHitsByPertinence(hits, query, {
    lexicalEquivalences: STJ_LEXICAL_EQUIVALENCES,
    hasBypass: hasStjBypass,
    isExactMatch: isStjExactMatch,
    buildHaystack: buildStjHaystack,
  });

  const buckets = emptyStjBuckets();
  for (const hit of kept) {
    const { bucket, kind, marker } = classifyStjHit(hit);
    const year =
      hit.ano ??
      extractReliableYear(hit, ["data_publicacao_iso", "data_julgamento", "data_publicacao"]);
    const item: TriageBucketItem = {
      id: asCleanText(hit.id),
      kind,
      ...(year !== undefined ? { year } : {}),
      title: buildStjItemTitle(hit, marker),
    };
    buckets[bucket].push(item);
  }

  const triage: StjTriageResult = {
    mode,
    ...(meta.corpusStatus ? { corpus_status: meta.corpusStatus } : {}),
    ...(meta.coverageSummary ? { coverage_summary: meta.coverageSummary } : {}),
    scope_note: meta.scopeNoteSuffix
      ? `${STJ_SCOPE_NOTE} ${meta.scopeNoteSuffix}`
      : STJ_SCOPE_NOTE,
    counts: buildStjCounts(buckets, filteredOut.length),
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
