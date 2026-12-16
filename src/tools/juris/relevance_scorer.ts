// ============================================================================
// Motor de Ranking Determinístico de Jurisprudência (0..100 pts)
// ============================================================================

import type {
  JurisLegalRegime,
  JurisSearchResultItem,
  JurisStance,
  StanceAlignment,
} from "./types.ts";
import { findStatutoryBridgesForText, hasProcurementContext, isStateItEntity } from "./statutory_bridge.ts";
import { isPortalNewsRecord, truncateCleanWithEllipsis } from "./anatomical_metadata_helpers.ts";

const STOPWORDS = new Set([
  "de", "a", "o", "da", "do", "em", "para", "com", "por", "sobre", "uma", "um",
  "os", "as", "dos", "das", "na", "no", "nas", "nos", "ao", "aos", "à", "às",
  "que", "e", "ou", "se", "como", "mas", "pelo", "pela", "pelos", "pelas",
  "acórdão", "tcu", "plenário", "tribunal", "união", "contas", "processo",
]);

export interface ScoreBreakdown {
  lexical: number;
  stanceAlignment: number;
  legalRegime: number;
  quorum: number;
  recency: number;
  tacticalPenalty?: number;
  domainNoisePenalty?: number;
}

export interface ScoreResult {
  relevance_score: number;
  score: number; // alias
  breakdown: ScoreBreakdown;
  outcome: string;
  stance_alignment: StanceAlignment;
  statutoryBridgeRefs: string[];
}

/**
 * Tokeniza texto removendo pontuação e stopwords.
 */
export function tokenizeQuery(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

/**
 * Classifica o comando do dispositivo em outcome semântico, com precedência da camada 5A (dispositivo),
 * respeitando neutralidade judicial fora do contexto de licitações/controle externo.
 */
export function classifyDecisionOutcome(
  dispositivo?: string,
  tese?: string,
  court?: string,
  isPortalNews?: boolean
): string {
  if (isPortalNews) return "NOTICIA_PORTAL";
  const dispClean = (dispositivo || "").toLowerCase();
  const teseClean = (tese || "").toLowerCase();
  const combined = `${dispClean} ${teseClean}`.trim();

  if (/\b((?:deferir|conceder|adotar)\s+(?:a\s+)?medida\s+cautelar|cautelar\s+deferida|medida\s+cautelar\s+adotada|suspens[aã]o\s+cautelar)\b/i.test(dispClean || combined)) {
    return "CAUTELAR_DEFERIDA";
  }
  if (/\b((?:indeferir|negar|revogar)\s+(?:a\s+)?medida\s+cautelar|cautelar\s+indeferida|revogar\s+a\s+medida\s+cautelar)\b/i.test(dispClean || combined)) {
    return "CAUTELAR_INDEFERIDA";
  }

  const isAuditOrProcurement =
    /^(TCU|TCE-|TCM-|TCDF|AGU)/i.test(court || "") ||
    hasProcurementContext(combined) ||
    /\b(representa[çc][aã]o|dar\s+ci[êe]ncia|certame|edital|licita[çc][aã]o|[óo]rg[aã]o)\b/i.test(combined);

  if (!isAuditOrProcurement) {
    const target = dispClean.length > 0 ? dispClean : combined;
    if (/\bparcial(?:mente)?\s+provid[oa]\b|\bdar\s+provimento\s+parcial\b/i.test(target)) {
      return "PARCIALMENTE_PROVIDO";
    }
    if (/\b(?:neg(?:a|ar|ado|ou)|n[aã]o)\s+provimento|improvid[oa]|desprovid[oa]|n[aã]o\s+provid[oa]|rejeit(?:a|ar|ado)\s+(?:os\s+)?embargos\b/i.test(target)) {
      return "NAO_PROVIDO";
    }
    if (/\b(?:d[áa]|dar|dado|deu)\s+provimento|provid[oa]|conhecid[oa]\s+e\s+provid[oa]\b/i.test(target)) {
      return "PROVIDO";
    }
    if (/\bn[aã]o\s+conhecer|n[aã]o\s+conhecid[oa]\b/i.test(target)) {
      return "NAO_CONHECIDO";
    }
    if (/\b(improcedente|n[aã]o\s+procedente|excluir\s+(?:a\s+)?responsabilidade|afastar\s+(?:a\s+)?responsabilidade)\b/i.test(target)) {
      return "IMPROCEDENTE";
    }
    if (/\b(procedente|anular|condenar|manter\s+(?:a\s+)?responsabilidade)\b/i.test(target)) {
      return "PROCEDENTE";
    }
    return "DECISAO_ORDINARIA";
  }

  // Contexto de controle externo / licitações: precedência da Camada 5A (Dispositivo)
  if (dispClean.length > 0) {
    if (/\b(anular|anula[çc][aã]o|determinar|determina(?:-se)?|determina[çc][ãa]o|absten[çc][ãa]o|abster[- ]se|procedente|parcialmente\s+procedente|manter\s+(?:a\s+)?responsabilidade\s+subsidi[áa]ria|é\s+vedad[oa]|vedada?|vedação|não\s+se\s+aplica|nulidade|nulo)\b/i.test(dispClean)) {
      return "PROCEDENTE / DETERMINACAO";
    }
    if (/\b(improcedente|n[aã]o\s+procedente|arquivamento|regularidade|é\s+l[íi]cit[oa]|é\s+permitid[oa]|prescinde|não\s+está\s+adstrit[oa]|dispensa[- ]se|dispensada?|autorizada?|excluir\s+(?:a\s+)?responsabilidade\s+subsidi[áa]ria|afastar\s+(?:a\s+)?responsabilidade\s+subsidi[áa]ria)\b/i.test(dispClean)) {
      return "IMPROCEDENTE / MANUTENCAO_CERTAME";
    }
    if (/\b(dar\s+ci[êe]ncia|recomenda[çc][aã]o)\b/i.test(dispClean)) {
      return "CIENCIA / RECOMENDACAO";
    }
  }

  // Fallback para Ementa / Tese em contexto licitatório
  if (/\b(anular|anula[çc][aã]o|determinar|determina(?:-se)?|determina[çc][ãa]o|absten[çc][ãa]o|abster[- ]se|procedente|parcialmente\s+procedente|é\s+vedad[oa]|vedada?|vedação|não\s+se\s+aplica|nulidade|nulo)\b/i.test(combined)) {
    return "PROCEDENTE / DETERMINACAO";
  }
  if (/\b(improcedente|n[aã]o\s+procedente|arquivamento|regularidade|é\s+l[íi]cit[oa]|é\s+permitid[oa]|prescinde|não\s+está\s+adstrit[oa]|dispensa[- ]se|dispensada?|autorizada?)\b/i.test(combined)) {
    return "IMPROCEDENTE / MANUTENCAO_CERTAME";
  }
  if (/\b(dar\s+ci[êe]ncia|recomenda[çc][aã]o)\b/i.test(combined)) {
    return "CIENCIA / RECOMENDACAO";
  }
  return "DECISAO_ORDINARIA";
}

/**
 * Detecta se o julgado trata exclusivamente de Direito Tributário ou Penal puro sem correlação com licitações.
 */
export function isPureTaxOrCriminalNoise(
  indexacao?: string,
  tese?: string,
  dispositivo?: string
): boolean {
  const text = `${indexacao || ""} ${tese || ""} ${dispositivo || ""}`.toLowerCase();
  const hasTaxKeywords = /\b(icms|issqn|bitributa[çc][aã]o|fato\s+gerador\s+tribut[áa]rio|incid[êe]ncia\s+tribut[áa]ria|imposto\s+sobre\s+opera[çc][õo]es|imposto\s+sobre\s+servi[çc]os|cr[ée]dito\s+tribut[áa]rio|execu[çc][aã]o\s+fiscal)\b/i.test(text);
  if (!hasTaxKeywords) return false;

  const hasAdminKeywords = /\b(licita[çc][aã]o|licitat[óo]ri[oa]|edital|preg[aã]o|contrato[s]?\s+administrativo[s]?|13\.?303|14\.?133|8\.?666|terceiriza[çc][aã]o|s[úu]mula\s*331|tribunal\s+de\s+contas|certame|registro\s+de\s+pre[çc]os|bdi)\b/i.test(text);
  return !hasAdminKeywords;
}

/**
 * Calcula a pontuação determinística de 0 a 100 pontos para um item de jurisprudência.
 */
export function scoreJurisItem(
  item: Partial<JurisSearchResultItem>,
  query: string,
  options: {
    stance?: JurisStance;
    regime?: JurisLegalRegime;
  } = {}
): ScoreResult {
  const stance = options.stance || "NEUTRAL";
  const regime = options.regime || "AUTO";

  const searchableText = `${item.indexacao || ""} ${item.tese || ""} ${item.dispositivo || ""}`.toLowerCase();
  const queryTokens = tokenizeQuery(query);
  const isPortalNews = isPortalNewsRecord(item);
  const outcome = classifyDecisionOutcome(item.dispositivo, item.tese, item.court, isPortalNews);

  const isPureNeutralQuery =
    stance === "NEUTRAL" &&
    regime === "AUTO" &&
    !hasProcurementContext(query) &&
    !hasProcurementContext(searchableText);

  if (isPureNeutralQuery) {
    let lexicalScore = 0;
    if (queryTokens.length > 0) {
      let matchedCount = 0;
      for (const token of queryTokens) {
        if (searchableText.includes(token)) matchedCount++;
      }
      lexicalScore += Math.round((matchedCount / queryTokens.length) * 50);

      const normalizedQuery = query.toLowerCase().trim();
      if (normalizedQuery.length > 5 && searchableText.includes(normalizedQuery)) {
        lexicalScore += 15;
      } else {
        for (let i = 0; i < queryTokens.length - 1; i++) {
          if (searchableText.includes(`${queryTokens[i]} ${queryTokens[i + 1]}`)) {
            lexicalScore += 8;
            break;
          }
        }
      }
    }
    lexicalScore = Math.min(65, Math.max(0, lexicalScore));

    let quorumScore = 10;
    const colegiado = (item.colegiado || "").toLowerCase();
    if (
      colegiado.includes("plenário") ||
      colegiado.includes("pleno") ||
      colegiado.includes("corte especial") ||
      colegiado.includes("sbdi") ||
      colegiado.includes("sdc") ||
      colegiado.includes("advogado-geral") ||
      colegiado.includes("vinculante") ||
      (item.court && item.court.toUpperCase() === "AGU")
    ) {
      quorumScore = 20;
    } else if (colegiado.includes("câmara") || colegiado.includes("turma")) {
      quorumScore = 14;
    }

    let recencyScore = 6;
    const ano = item.ano || (item.dataSessao ? parseInt(item.dataSessao.slice(0, 4), 10) : 0);
    if (ano >= 2023) recencyScore = 15;
    else if (ano >= 2021) recencyScore = 12;
    else if (ano >= 2018) recencyScore = 9;
    else if (ano >= 2016) recencyScore = 6;
    else if (ano > 0) recencyScore = 4;

    const total = Math.min(100, Math.max(0, lexicalScore + quorumScore + recencyScore));
    return {
      relevance_score: total,
      score: total,
      breakdown: {
        lexical: lexicalScore,
        stanceAlignment: 0,
        legalRegime: 0,
        quorum: quorumScore,
        recency: recencyScore,
      },
      outcome,
      stance_alignment: "NEUTRAL",
      statutoryBridgeRefs: [],
    };
  }

  // 1. Aderência Léxica (0..35 pts)
  let lexicalScore = 0;
  if (queryTokens.length > 0) {
    let matchedCount = 0;
    for (const token of queryTokens) {
      if (searchableText.includes(token)) {
        matchedCount++;
      }
    }
    const ratio = matchedCount / queryTokens.length;
    lexicalScore += Math.round(ratio * 25);

    // Bônus de frase/bigrama exato (+10 pts)
    const normalizedQuery = query.toLowerCase().trim();
    if (normalizedQuery.length > 5 && searchableText.includes(normalizedQuery)) {
      lexicalScore += 10;
    } else {
      // Checa sub-frases de 2 palavras
      for (let i = 0; i < queryTokens.length - 1; i++) {
        const bigram = `${queryTokens[i]} ${queryTokens[i + 1]}`;
        if (searchableText.includes(bigram)) {
          lexicalScore += 5;
          break;
        }
      }
    }
  }
  lexicalScore = Math.min(35, Math.max(0, lexicalScore));

  // 2. Alinhamento Tático do Dispositivo com o stance (0..25 pts) com Precedência de Desfecho
  const dispText = (item.dispositivo || "").toLowerCase();

  const isPrimaryAdverseToDefense =
    outcome === "CAUTELAR_DEFERIDA" ||
    outcome === "PROCEDENTE / DETERMINACAO" ||
    /\b(determinar\s+a\s+anula[çc][aã]o|anular|suspens[aã]o\s+cautelar|abstenha-se\s+de\s+contratar|manter\s+(?:a\s+)?responsabilidade\s+subsidi[áa]ria)\b/i.test(dispText);

  const isPrimaryFavorableToDefense =
    !isPrimaryAdverseToDefense &&
    (outcome === "IMPROCEDENTE / MANUTENCAO_CERTAME" ||
      outcome === "CAUTELAR_INDEFERIDA" ||
      /\b(julgar\s+improcedente|manuten[çc][aã]o\s+do\s+certame|indeferir\s+a\s+medida\s+cautelar|excluir\s+(?:a\s+)?responsabilidade|afastar\s+(?:a\s+)?responsabilidade)\b/i.test(dispText));

  let stanceScore = 0;
  let tacticalPenalty = 0;
  let stanceAlignment: StanceAlignment = "NEUTRAL";

  if (outcome === "NOTICIA_PORTAL") {
    stanceScore = 8;
    tacticalPenalty = 0;
    stanceAlignment = "NEUTRAL";
  } else if (stance === "DEFENSE") {
    if (isPrimaryAdverseToDefense) {
      stanceScore = 0;
      tacticalPenalty = -15;
      stanceAlignment = "ADVERSE_DISTINGUISHING_REQUIRED";
    } else if (isPrimaryFavorableToDefense) {
      stanceScore = 25;
      stanceAlignment = "FAVORABLE";
    } else {
      const isDefenseFavorable = /\b(improcedente|n[aã]o\s+procedente|indeferir\s+a\s+medida\s+cautelar|regularidade|é\s+l[íi]cit[oa]|é\s+admiss[íi]vel|n[aã]o\s+configura\s+restri[çc][aã]o|justificadamente|negar\s+provimento)\b/i.test(
        searchableText
      );
      if (isDefenseFavorable) {
        stanceScore = 18;
        stanceAlignment = "FAVORABLE";
      } else {
        stanceScore = 8;
        stanceAlignment = "NEUTRAL";
      }
    }
  } else if (stance === "ATTACK") {
    if (isPrimaryAdverseToDefense) {
      stanceScore = 25;
      stanceAlignment = "FAVORABLE";
    } else if (isPrimaryFavorableToDefense) {
      stanceScore = 0;
      tacticalPenalty = -15;
      stanceAlignment = "ADVERSE_DISTINGUISHING_REQUIRED";
    } else {
      const isAttackFavorable = /\b(procedente|parcialmente\s+procedente|deferir\s+a\s+medida\s+cautelar|suspender|anular|determinar\s+a\s+anula[çc][aã]o|restringe\s+a\s+competitividade|irregularidade|dar\s+ci[êe]ncia|abstenha-se)\b/i.test(
        searchableText
      );
      if (isAttackFavorable) {
        stanceScore = 18;
        stanceAlignment = "FAVORABLE";
      } else {
        stanceScore = 8;
        stanceAlignment = "NEUTRAL";
      }
    }
  } else {
    // stance === "BOTH" | "NEUTRAL"
    stanceScore = stance === "NEUTRAL" ? 15 : isPrimaryFavorableToDefense || isPrimaryAdverseToDefense ? 20 : 10;
    stanceAlignment = "NEUTRAL";
  }

  // 3. Afinidade de Regime Jurídico (0..20 pts)
  let regimeScore = 0;
  const bridges = findStatutoryBridgesForText(searchableText);
  const bridgeRefs = bridges.map((b) => b.id);
  const hasStateEntity = isStateItEntity(item.entidade);
  const mentions13303 = /\b(13\.?303|rilc)\b/i.test(searchableText) || (hasStateEntity && (hasProcurementContext(searchableText) || regime === "13303"));
  const mentions14133 = /\b14\.?133\b/i.test(searchableText);

  if (regime === "13303") {
    if (mentions13303) regimeScore = 20;
    else if (bridgeRefs.length > 0) regimeScore = 14;
    else regimeScore = 6;
  } else if (regime === "14133") {
    if (mentions14133) regimeScore = 20;
    else if (bridgeRefs.length > 0) regimeScore = 14;
    else regimeScore = 6;
  } else {
    // regime === "BOTH" | "AUTO"
    if (mentions13303 || mentions14133 || bridgeRefs.length > 0) regimeScore = 18;
    else regimeScore = 10;
  }

  // 4. Peso do Colegiado e Quórum (0..10 pts)
  let quorumScore = 5;
  const colegiado = (item.colegiado || "").toLowerCase();
  if (
    colegiado.includes("plenário") ||
    colegiado.includes("corte especial") ||
    colegiado.includes("advogado-geral") ||
    colegiado.includes("vinculante") ||
    (item.court && item.court.toUpperCase() === "AGU")
  ) {
    quorumScore = 10;
  } else if (colegiado.includes("câmara") || colegiado.includes("turma")) {
    quorumScore = 7;
  }

  // 5. Contemporaneidade (0..10 pts)
  let recencyScore = 4;
  const ano = item.ano || (item.dataSessao ? parseInt(item.dataSessao.slice(0, 4), 10) : 0);
  if (ano >= 2023) recencyScore = 10;
  else if (ano >= 2021) recencyScore = 8;
  else if (ano >= 2018) recencyScore = 6;
  else if (ano >= 2016) recencyScore = 4;
  else if (ano > 0) recencyScore = 2;

  // 6. Penalidade Anti-Ruído Tributário / Penal (-25 pts)
  let domainNoisePenalty = 0;
  if (isPureTaxOrCriminalNoise(item.indexacao, item.tese, item.dispositivo)) {
    domainNoisePenalty = -25;
  }

  const rawSum = lexicalScore + stanceScore + regimeScore + quorumScore + recencyScore + tacticalPenalty + domainNoisePenalty;
  const total = Math.min(100, Math.max(0, rawSum));

  return {
    relevance_score: total,
    score: total,
    breakdown: {
      lexical: lexicalScore,
      stanceAlignment: stanceScore,
      legalRegime: regimeScore,
      quorum: quorumScore,
      recency: recencyScore,
      tacticalPenalty: tacticalPenalty !== 0 ? tacticalPenalty : undefined,
      domainNoisePenalty: domainNoisePenalty !== 0 ? domainNoisePenalty : undefined,
    },
    outcome,
    stance_alignment: stanceAlignment,
    statutoryBridgeRefs: bridgeRefs,
  };
}

export function dedupeAndScoreJurisHits(
  rawHits: Array<{ raw: any; matchedQuery: string }>,
  fallbackQuery: string,
  options: { stance: JurisStance; regime: JurisLegalRegime }
): JurisSearchResultItem[] {
  const hitMap = new Map<string, JurisSearchResultItem>();

  for (const { raw, matchedQuery } of rawHits) {
    if (!raw || !raw.id) continue;
    const dedupeKey = `${raw.court}-${raw.id}`.toUpperCase();
    const existing = hitMap.get(dedupeKey);

    if (!existing) {
      const scoring = scoreJurisItem(raw, matchedQuery || fallbackQuery, options);
      const teseClean = (raw.tese || "").replace(/\s+/g, " ").trim();
      const teseShort = truncateCleanWithEllipsis(teseClean, 180);

      hitMap.set(dedupeKey, {
        id: raw.id,
        court: raw.court,
        colegiado: raw.colegiado,
        numero: raw.numero,
        ano: raw.ano,
        processo: raw.processo,
        relator: raw.relator,
        dataSessao: raw.dataSessao,
        entidade: raw.entidade,
        indexacao: raw.indexacao,
        tese: teseClean,
        tese_short: teseShort,
        dispositivo: raw.dispositivo,
        outcome: scoring.outcome,
        stance_alignment: scoring.stance_alignment,
        relevance_score: scoring.relevance_score,
        score: scoring.score,
        origin: raw.origin || "LIVE",
        statutory_bridge_refs: scoring.statutoryBridgeRefs,
        matched_queries: [matchedQuery],
      });
    } else {
      const prevQueries = existing.matched_queries || [];
      if (matchedQuery && !prevQueries.includes(matchedQuery)) {
        existing.matched_queries = [...prevQueries, matchedQuery];
      }
      const rescoring = scoreJurisItem(raw, matchedQuery, options);
      if (rescoring.relevance_score > existing.relevance_score) {
        existing.relevance_score = rescoring.relevance_score;
        existing.score = rescoring.score;
        existing.outcome = rescoring.outcome;
        existing.stance_alignment = rescoring.stance_alignment;
      }
    }
  }

  return Array.from(hitMap.values()).sort((a, b) => b.relevance_score - a.relevance_score);
}
