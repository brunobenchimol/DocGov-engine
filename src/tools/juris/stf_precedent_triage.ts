// ============================================================================
// Triagem Nativa de Precedentes — STF (0 I/O — docgov-engine v1.7.14)
// src/tools/juris/stf_precedent_triage.ts
// ============================================================================

import type {
  RawJurisSearchResult,
  StfPrecedentBucket,
  StfTriageBuckets,
  StfTriageCounts,
  StfTriageResult,
  TriageBucketItem,
} from "./types.ts";
import {
  asCleanText,
  buildShortTitle,
  extractReliableYear,
  filterHitsByPertinence,
  normalizeText,
} from "./precedent_triage_core.ts";

export type StfTriageMode = "triaged" | "raw" | "compare";

const CONCENTRATED_CONTROL_SIGLAS = new Set(["ADI", "ADC", "ADPF", "ADO"]);

const STF_LEXICAL_EQUIVALENCES: Record<string, string[]> = {
  licitacao: ["pregao", "certame", "edital", "contratacao", "concorrencia"],
  terceirizacao: ["subsidiaria", "trabalhista", "inadimplemento", "fiscalizacao", "culpa"],
  sumula: ["vinculante", "enunciado", "verbete"],
  repercussao: ["tema", "tese", "merito"],
  orcamento: ["sigiloso", "estimativa", "referencial", "preco"],
};

const INACTIVE_SUMULA_MARKER = "[SÚMULA CANCELADA/SUPERADA/SUSPENSA]";

const STF_SCOPE_NOTE =
  "Hierarquia STF: Súmula Vinculante, Controle Concentrado (ADI/ADC/ADPF/ADO) e RG de mérito possuem eficácia erga omnes/vinculante; Súmulas comuns e Plenário orientam; Turmas e Monocráticas têm eficácia inter partes.";

function isInactiveSumulaSituacao(situacao: string): boolean {
  return /cancelad[ao]|superad[ao]|publica[çc][ãa]o\s+suspensa|revogad[ao]/i.test(situacao);
}

function isActiveSumulaSituacao(situacao: string): boolean {
  return /^(?:aprovada|alterada)$/i.test(situacao.trim());
}

export function classifyStfHit(hit: RawJurisSearchResult): {
  bucket: StfPrecedentBucket;
  kind: string;
  inactiveMarker?: string;
} {
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  const base = asCleanText(raw.base).toLowerCase();
  const situacao = asCleanText(raw.situacao_sumula);
  const isVinculante =
    raw.is_vinculante === true || String(raw.is_vinculante).toLowerCase() === "true";
  const classeSigla = asCleanText(
    raw.processo_classe_processual_unificada_classe_sigla || raw.classe_sigla
  ).toUpperCase();
  const orgaoJulgador = asCleanText(
    raw.orgao_julgador || (hit.colegiado !== "NAO_INFORMADO" ? hit.colegiado : "")
  );
  const titulo = asCleanText(raw.titulo || hit.processo);
  const isMono =
    raw.is_decisao_monocratica === true ||
    String(raw.is_decisao_monocratica).toLowerCase() === "true" ||
    /monocr[áa]tic[ao]/i.test(orgaoJulgador);
  const isInformativo =
    base === "novo_informativo" ||
    base === "informativos" ||
    /informativo/i.test(base);
  const isSumulaDoc =
    base === "sumulas" ||
    raw.sumula_numero !== undefined ||
    /\bs[úu]mula\b/i.test(titulo) ||
    /^(?:sv|sumula)[-_]/i.test(hit.id);

  // Checar inatividade ANTES dos baldes vinculantes/plenário
  if (isSumulaDoc && situacao && isInactiveSumulaSituacao(situacao)) {
    return {
      bucket: "nao_classificado",
      kind: isVinculante ? "SV_INATIVA" : "SUMULA_INATIVA",
      inactiveMarker: INACTIVE_SUMULA_MARKER,
    };
  }

  // Balde 1: vinculante_erga_omnes
  if (base === "sumulas" && isVinculante && isActiveSumulaSituacao(situacao)) {
    return { bucket: "vinculante_erga_omnes", kind: "SUMULA_VINCULANTE" };
  }
  if (
    !isInformativo &&
    base !== "decisoes" &&
    !isMono &&
    CONCENTRATED_CONTROL_SIGLAS.has(classeSigla)
  ) {
    return { bucket: "vinculante_erga_omnes", kind: `CONTROLE_CONCENTRADO_${classeSigla}` };
  }
  if (
    !isInformativo &&
    base !== "decisoes" &&
    !isMono &&
    raw.is_repercussao_geral !== false &&
    raw.is_repercussao_geral_merito === true &&
    raw.is_repercussao_geral_admissibilidade !== true
  ) {
    return { bucket: "vinculante_erga_omnes", kind: "REPERCUSSAO_GERAL_MERITO" };
  }

  // Balde 2: sumulas_plenario
  if (base === "sumulas" && !isVinculante && isActiveSumulaSituacao(situacao)) {
    return { bucket: "sumulas_plenario", kind: "SUMULA_STF" };
  }
  if (
    !isInformativo &&
    base !== "decisoes" &&
    !isMono &&
    /(?:tribunal\s*pleno|^plen[áa]rio$)/i.test(orgaoJulgador)
  ) {
    const isAdmissRg = raw.is_repercussao_geral_admissibilidade === true;
    return {
      bucket: "sumulas_plenario",
      kind: isAdmissRg ? "PLENARIO_RG_ADMISSIBILIDADE" : "PLENARIO",
    };
  }

  // Balde 3: turmas
  if (!isInformativo && base !== "decisoes" && !isMono) {
    if (/(?:primeira|1[ªa])\s*turma/i.test(orgaoJulgador)) {
      return { bucket: "turmas", kind: "1A_TURMA" };
    }
    if (/(?:segunda|2[ªa])\s*turma/i.test(orgaoJulgador)) {
      return { bucket: "turmas", kind: "2A_TURMA" };
    }
    if (/(?:terceira|3[ªa])\s*turma/i.test(orgaoJulgador)) {
      return { bucket: "turmas", kind: "3A_TURMA" };
    }
  }

  // Balde 4: decisoes_monocraticas (estritamente base === "decisoes" ou monocrática; NUNCA informativos)
  if (!isInformativo && (base === "decisoes" || isMono)) {
    return { bucket: "decisoes_monocraticas", kind: "MONOCRATICA" };
  }

  // Balde 5: nao_classificado (informativos sem colegiado claro e demais casos)
  if (isInformativo) {
    if (/(?:tribunal\s*pleno|^plen[áa]rio$)/i.test(orgaoJulgador)) {
      return { bucket: "sumulas_plenario", kind: "INFORMATIVO_PLENARIO" };
    }
    if (/(?:primeira|segunda|terceira|1[ªa]|2[ªa]|3[ªa])\s*turma/i.test(orgaoJulgador)) {
      return { bucket: "turmas", kind: "INFORMATIVO_TURMA" };
    }
    return { bucket: "nao_classificado", kind: "INFORMATIVO" };
  }

  return { bucket: "nao_classificado", kind: "UNCLASSIFIED" };
}

function hasStfBypass(query: string): boolean {
  return (
    /\bs[úu]mula\s*(?:vinculante\s*)?(?:stf\s*)?(?:n[º°o]\s*)?\d+/i.test(query) ||
    /\bsv[-_\s]?\d+\b/i.test(query) ||
    /\b(?:ADI|ADC|ADPF|ADO|RE|ARE|AI|MS|HC|Rcl)[-_\s]*\d+/i.test(query) ||
    /\btema\s*(?:stf\s*)?(?:n[º°o]\s*)?\d+/i.test(query) ||
    /\bsjur\d+\b/i.test(query)
  );
}

function isStfExactMatch(hit: RawJurisSearchResult, query: string): boolean {
  const normQuery = normalizeText(query);
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  const candidates = [
    asCleanText(hit.id),
    asCleanText(raw.titulo),
    asCleanText(raw.sumula_numero),
    asCleanText(raw.processo_numero),
    asCleanText(raw.documental_tese_tema_texto),
  ];
  return candidates.some((c) => c.length >= 2 && normQuery.includes(normalizeText(c)));
}

function buildStfHaystack(hit: RawJurisSearchResult): string {
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  return [
    hit.id,
    hit.processo,
    hit.indexacao,
    hit.tese,
    hit.dispositivo,
    raw.titulo,
    raw.ementa_texto,
    raw.sumula_texto,
    raw.documental_tese_texto,
    raw.documental_tese_tema_texto,
    raw.documental_indexacao_texto,
    raw.documental_assunto_texto,
  ]
    .map((v) => asCleanText(v))
    .filter((s) => s.length > 0)
    .join(" ");
}

function emptyStfBuckets(): StfTriageBuckets {
  return {
    vinculante_erga_omnes: [],
    sumulas_plenario: [],
    turmas: [],
    decisoes_monocraticas: [],
    nao_classificado: [],
  };
}

function buildStfCounts(buckets: StfTriageBuckets, filteredOutCount: number): StfTriageCounts {
  return {
    vinculante_erga_omnes: buckets.vinculante_erga_omnes.length,
    sumulas_plenario: buckets.sumulas_plenario.length,
    turmas: buckets.turmas.length,
    decisoes_monocraticas: buckets.decisoes_monocraticas.length,
    nao_classificado: buckets.nao_classificado.length,
    filtered_out: filteredOutCount,
  };
}

function buildStfItemTitle(hit: RawJurisSearchResult, inactiveMarker?: string): string {
  const short = buildShortTitle(hit, inactiveMarker ? 60 : 90);
  return inactiveMarker ? `${inactiveMarker} ${short}` : short;
}

export function triageStfPrecedents(
  hits: RawJurisSearchResult[],
  query: string,
  mode: "triaged" | "compare"
): { keptHits: RawJurisSearchResult[]; triage: StfTriageResult } {
  const { kept, filteredOut } = filterHitsByPertinence(hits, query, {
    lexicalEquivalences: STF_LEXICAL_EQUIVALENCES,
    hasBypass: hasStfBypass,
    isExactMatch: isStfExactMatch,
    buildHaystack: buildStfHaystack,
  });

  const buckets = emptyStfBuckets();
  for (const hit of kept) {
    const { bucket, kind, inactiveMarker } = classifyStfHit(hit);
    const year = hit.ano ?? extractReliableYear(hit, ["julgamento_data", "publicacao_data"]);
    const item: TriageBucketItem = {
      id: asCleanText(hit.id),
      kind,
      ...(year !== undefined ? { year } : {}),
      title: buildStfItemTitle(hit, inactiveMarker),
    };
    buckets[bucket].push(item);
  }

  const triage: StfTriageResult = {
    mode,
    scope_note: STF_SCOPE_NOTE,
    counts: buildStfCounts(buckets, filteredOut.length),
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
