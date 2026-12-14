// ============================================================================
// Triagem Nativa Unificada — Cortes de Contas (TCEs/TCDF/TCMs — 0 I/O)
// docgov-engine v1.7.14 — src/tools/juris/tc_precedent_triage.ts
// ============================================================================

import type {
  RawJurisSearchResult,
  TcPrecedentBucket,
  TcTriageBuckets,
  TcTriageCounts,
  TcTriageResult,
  TriageBucketItem,
} from "./types.ts";
import {
  asCleanText,
  buildShortTitle,
  extractReliableYear,
  filterHitsByPertinence,
  normalizeText,
} from "./precedent_triage_core.ts";

export type TcTriageMode = "triaged" | "raw" | "compare";

const TC_LEXICAL_EQUIVALENCES: Record<string, string[]> = {
  licitacao: ["pregao", "certame", "edital", "contratacao", "dispensa", "inexigibilidade"],
  orcamento: ["sigiloso", "estimativa", "referencial", "preco", "planilha"],
  consulta: ["prejulgado", "normativo", "orientacao", "sumula"],
  terceirizacao: ["contrato", "fiscalizacao", "repactuacao", "mao"],
  lote: ["parcelamento", "adjudicacao", "fracionamento"],
};

export function buildTcScopeNote(courtId: string): string {
  const upper = courtId.trim().toUpperCase();
  if (upper === "TCDF") {
    return "TCDF: Corte Distrital com competência cumulativa estadual e municipal no DF (Art. 32 §1º e Art. 75 CF); persuasivo fora do DF.";
  }
  return `${upper}: Tribunal de Contas estadual/municipal com força normativa/orientativa restrita à respectiva jurisdição; persuasivo fora dela.`;
}

function classifyTceCeHit(hit: RawJurisSearchResult): { bucket: TcPrecedentBucket; kind: string } {
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  // Ignorar tpespeciecategoria (sempre nulo em 2026)
  const nmTipo = asCleanText(raw.nmtipodocumento).toUpperCase();
  const dsEspecie = asCleanText(raw.dsespecie).toUpperCase();
  const col = asCleanText(hit.colegiado).toUpperCase();
  const isGenericCol = !col || col === "ACÓRDÃO" || col === "ACORDAO" || col === "NAO_INFORMADO";
  const rawConteudo = String(raw.conteudo || "");
  const headerWindow = isGenericCol ? rawConteudo.slice(0, 3500) : rawConteudo.slice(0, 1200);
  const acordamSnippet = rawConteudo.match(/(?:ACORDAM|DECIDE)[\s\S]{0,400}/i)?.[0] || "";
  const header = asCleanText(`${headerWindow} ${acordamSnippet}`).toUpperCase();
  const idx = asCleanText(hit.indexacao).toUpperCase();
  const idText = asCleanText(hit.id).toUpperCase();
  const combined = `${nmTipo} ${dsEspecie} ${header} ${col} ${idx} ${idText}`;

  if (/\bS[ÚU]MULA\b/.test(combined)) {
    return { bucket: "sumulas_prejulgados_consultas", kind: "SUMULA" };
  }
  if (/\bPREJULGADO\b/.test(combined)) {
    return { bucket: "sumulas_prejulgados_consultas", kind: "PREJULGADO" };
  }
  if (
    /\bCONSULTA\b/.test(dsEspecie) ||
    /\bCONSULTA\b/.test(nmTipo) ||
    /\bCONSULTA\b/.test(idx) ||
    /RESOLU[ÇC][ÃA]O\b[\s\S]{0,80}\bCONSULTA\b/.test(combined) ||
    /PROCESSO\s+DE\s+CONSULTA|RESPOSTA\s+[ÀA]\s+CONSULTA/.test(header)
  ) {
    return { bucket: "sumulas_prejulgados_consultas", kind: "CONSULTA" };
  }

  if (/DECIS[ÃA]O\s+SINGULAR|DESPACHO\s+SINGULAR|MONOCR[ÁA]TIC[AO]/.test(`${nmTipo} ${dsEspecie} ${header} ${col}`)) {
    return { bucket: "decisoes_singulares", kind: "DECISAO_SINGULAR" };
  }

  const orgaoText = `${header} ${col}`;
  if (/(?:1[ªa]|PRIMEIRA)\s*C[ÂA]MARA/.test(orgaoText)) {
    return { bucket: "camaras", kind: "1A_CAMARA" };
  }
  if (/(?:2[ªa]|SEGUNDA)\s*C[ÂA]MARA/.test(orgaoText)) {
    return { bucket: "camaras", kind: "2A_CAMARA" };
  }
  if (/C[ÂA]MARA/.test(orgaoText)) {
    return { bucket: "camaras", kind: "CAMARA" };
  }

  if (/TRIBUNAL\s+PLENO|PLENO\s+VIRTUAL|\bPLENO\b|\bPLEN[ÁA]RIO\b/.test(`${orgaoText} ${nmTipo}`)) {
    return { bucket: "plenario", kind: "PLENARIO" };
  }

  return { bucket: "nao_classificado", kind: "UNCLASSIFIED" };
}

function classifyTcdfHit(hit: RawJurisSearchResult): { bucket: TcPrecedentBucket; kind: string } {
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  const sessaoTipo = asCleanText(raw.sessao_tipo).toUpperCase();
  const tipoDesc = asCleanText(raw.jurisprudencia_tipo_descricao || raw.documento_tipo).toUpperCase();
  const col = asCleanText(hit.colegiado).toUpperCase();
  const idx = asCleanText(hit.indexacao).toUpperCase();
  const idText = asCleanText(hit.id).toUpperCase();
  const header = asCleanText(
    String(
      raw.jurisprudencia_excerto ||
        raw.jurisprudencia_ementa_voto_e_excerto ||
        raw.jurisprudencia_ementa ||
        hit.tese ||
        ""
    ).slice(0, 600)
  ).toUpperCase();

  const metaScope = `${tipoDesc} ${idx} ${idText}`;
  if (/\bS[ÚU]MULA\b/.test(metaScope)) {
    return { bucket: "sumulas_prejulgados_consultas", kind: "SUMULA" };
  }
  if (/\bPREJULGADO\b/.test(metaScope)) {
    return { bucket: "sumulas_prejulgados_consultas", kind: "PREJULGADO" };
  }
  if (
    /\bCONSULTA\b/.test(tipoDesc) ||
    /\bCONSULTA\b/.test(idx) ||
    /\bCONSULTA\b/.test(idText) ||
    /DECIS[ÃA]O\s+NORMATIVA|RESPOSTA\s+[ÀA]\s+CONSULTA|EM\s+SEDE\s+DE\s+CONSULTA/.test(header)
  ) {
    return { bucket: "sumulas_prejulgados_consultas", kind: "CONSULTA_NORMATIVA" };
  }

  const isPlenarioSessao = /\b(?:ORDIN[ÁA]RIA|EXTRAORDIN[ÁA]RIA|ADMINISTRATIVA)\b/.test(sessaoTipo);
  const isExplicitMonocraticFlag =
    raw.monocratica === true ||
    raw.is_monocratica === true ||
    /DESPACHO\s+SINGULAR|DECIS[ÃA]O\s+SINGULAR|MONOCR[ÁA]TIC[AO]/.test(`${tipoDesc} ${col} ${header}`);
  const isLiminarMonocratica =
    /DECIS[ÃA]O\s+LIMINAR/.test(`${tipoDesc} ${col}`) &&
    !isPlenarioSessao &&
    !/REFERENDAD[AO]\s+PEL[AO]\s+PLEN[ÁA]RIO/.test(header);

  // TCDF não possui Câmaras (camaras = 0)
  if (isExplicitMonocraticFlag || isLiminarMonocratica) {
    return { bucket: "decisoes_singulares", kind: "DECISAO_SINGULAR" };
  }

  if (isPlenarioSessao || /PLEN[ÁA]RIO|\bPLENO\b/.test(`${col} ${header}`)) {
    return { bucket: "plenario", kind: "PLENARIO" };
  }

  return { bucket: "nao_classificado", kind: "UNCLASSIFIED" };
}

export function classifyTcHit(
  hit: RawJurisSearchResult,
  courtId?: string
): { bucket: TcPrecedentBucket; kind: string } {
  const court = (courtId || hit.court || "").trim().toUpperCase();
  if (court === "TCDF") return classifyTcdfHit(hit);
  return classifyTceCeHit(hit);
}

function hasTcBypass(query: string): boolean {
  return (
    /\bs[úu]mula\s*(?:tce[-_\s]?ce|tcdf|tcm[-_\s]?[a-z]{2})?\s*(?:n[º°o]\s*)?\d+/i.test(query) ||
    /\b(?:ac[óo]rd[ãa]o|decis[ãa]o|resolu[çc][ãa]o)\s*(?:n[º°o]\s*)?\d+\s*\/\s*\d{4}/i.test(query) ||
    /\b\d{1,6}\/\d{4}\b/.test(query) ||
    /\b(?:TCE-CE|TCDF)[-_]/i.test(query)
  );
}

function isTcExactMatch(hit: RawJurisSearchResult, query: string): boolean {
  const normQuery = normalizeText(query);
  const hitId = asCleanText(hit.id);
  if (hitId && normQuery.includes(normalizeText(hitId))) return true;
  const num = asCleanText(hit.numero);
  const ano = hit.ano ? String(hit.ano) : "";
  if (num && ano && normQuery.includes(`${num}/${ano}`)) return true;
  return false;
}

function buildTcHaystack(hit: RawJurisSearchResult): string {
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  return [
    hit.id,
    hit.processo,
    hit.indexacao,
    hit.tese,
    hit.dispositivo,
    raw.dsdocumento,
    raw.tesauro_ementa_documento,
    raw.dssumula,
    raw.conteudo,
    raw.jurisprudencia_ementa,
    raw.jurisprudencia_excerto,
    raw.jurisprudencia_ementa_voto_e_excerto,
    raw.jurisprudencia_assunto,
  ]
    .map((v) => asCleanText(v))
    .filter((s) => s.length > 0)
    .join(" ");
}

function emptyTcBuckets(): TcTriageBuckets {
  return {
    sumulas_prejulgados_consultas: [],
    plenario: [],
    camaras: [],
    decisoes_singulares: [],
    nao_classificado: [],
  };
}

function buildTcCounts(buckets: TcTriageBuckets, filteredOutCount: number): TcTriageCounts {
  return {
    sumulas_prejulgados_consultas: buckets.sumulas_prejulgados_consultas.length,
    plenario: buckets.plenario.length,
    camaras: buckets.camaras.length,
    decisoes_singulares: buckets.decisoes_singulares.length,
    nao_classificado: buckets.nao_classificado.length,
    filtered_out: filteredOutCount,
  };
}

export function triageTcPrecedents(
  hits: RawJurisSearchResult[],
  query: string,
  mode: "triaged" | "compare",
  courtId: string
): { keptHits: RawJurisSearchResult[]; triage: TcTriageResult } {
  const upperCourt = courtId.trim().toUpperCase();
  const { kept, filteredOut } = filterHitsByPertinence(hits, query, {
    lexicalEquivalences: TC_LEXICAL_EQUIVALENCES,
    hasBypass: hasTcBypass,
    isExactMatch: isTcExactMatch,
    buildHaystack: buildTcHaystack,
  });

  const buckets = emptyTcBuckets();
  for (const hit of kept) {
    const { bucket, kind } = classifyTcHit(hit, upperCourt);
    const year = hit.ano ?? extractReliableYear(hit, ["dtsessao", "dtfinalizado", "sessao_data"]);
    const item: TriageBucketItem = {
      id: asCleanText(hit.id),
      court: upperCourt,
      kind,
      ...(year !== undefined ? { year } : {}),
      title: buildShortTitle(hit, 90),
    };
    buckets[bucket].push(item);
  }

  const triage: TcTriageResult = {
    mode,
    courts: [upperCourt],
    scope_note: buildTcScopeNote(upperCourt),
    counts: buildTcCounts(buckets, filteredOut.length),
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
