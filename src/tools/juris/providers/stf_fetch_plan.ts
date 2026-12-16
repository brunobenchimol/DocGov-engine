// ============================================================================
// Planejamento de Busca ES, Normalização e Mapeamento de Hits do STF
// docgov-engine — providers/stf_fetch_plan.ts
// ============================================================================

import type { RawJurisSearchResult } from "../types.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { parseReliableYearValue } from "../precedent_triage_core.ts";

const STF_PERMALINK_BASE = "https://jurisprudencia.stf.jus.br/pages/search";

export type StfFetchBase = "sumulas" | "acordaos" | "decisoes";

export interface StfFetchPlan {
  bases: StfFetchBase[];
  should: any[];
  preferVinculante?: boolean;
  expectedSumulaNumero?: number;
}

export function matchesStfSumulaSpecies(
  src: any,
  wantVinculante: boolean,
  expectedNum?: number
): boolean {
  if (!src || typeof src !== "object") return false;
  const titulo = String(src.titulo || src.title || "").trim();
  const titleIsSv = /^s[úu]mula\s+vinculante\b/i.test(titulo);
  const hasBool = typeof src.is_vinculante === "boolean";
  const hitIsSv = hasBool ? src.is_vinculante === true : titleIsSv;

  if (wantVinculante) {
    if (!hitIsSv) return false;
    if (titulo && !titleIsSv && src.is_vinculante !== true) return false;
  } else {
    if (hitIsSv || titleIsSv) return false;
  }

  if (expectedNum !== undefined) {
    const rawNum = src.sumula_numero ?? titulo.match(/\b(\d+)\b/)?.[1];
    if (rawNum !== undefined && rawNum !== null) {
      const hitNum = Number(String(rawNum).replace(/\D/g, ""));
      if (Number.isFinite(hitNum) && hitNum !== expectedNum) return false;
    }
  }
  return true;
}

export function buildStfPermalink(id: string): string {
  return `${STF_PERMALINK_BASE}/${encodeURIComponent(id)}/false`;
}

export function buildStfFetchPlan(idOrRef: string): StfFetchPlan {
  const trimmed = idOrRef.trim();
  const strippedPrefix = trimmed
    .replace(/^STF[-_\s]+/i, "")
    .replace(/[-/\s]+STF$/i, "")
    .trim();

  if (/^seq[-_]?sumula[-_a-z0-9]+$/i.test(strippedPrefix)) {
    return {
      bases: ["sumulas"],
      should: [
        { term: { _id: strippedPrefix } },
        { term: { id: strippedPrefix } },
      ],
    };
  }

  if (/^(?:sjur|repercussao[-_]?geral|colac)[-_a-z0-9]+$/i.test(strippedPrefix)) {
    return {
      bases: ["acordaos", "decisoes"],
      should: [
        { term: { _id: strippedPrefix } },
        { term: { id: strippedPrefix } },
      ],
    };
  }

  const isSv = /\b(?:sv[-_\s]?\d+|s[úu]mula[-_\s]+vinculante)\b/i.test(strippedPrefix);
  const isSumula = isSv || /\bs[úu]mula\b/i.test(strippedPrefix) || /^sumula[-_]/i.test(strippedPrefix);
  const sumulaNumMatch = strippedPrefix.match(
    /(?:sv|s[úu]mula[-_\s]?(?:vinculante|stf)?)[-_:\s]*(?:n[º°o.]?\s*)?(\d+)/i
  );

  const idCandidates =
    strippedPrefix && strippedPrefix !== trimmed ? [strippedPrefix, trimmed] : [trimmed];
  const should: any[] = idCandidates.flatMap((cand) => [
    { term: { _id: cand } },
    { term: { id: cand } },
  ]);

  if (isSumula && sumulaNumMatch) {
    const num = Number(sumulaNumMatch[1]);
    if (Number.isFinite(num)) {
      should.push({ term: { sumula_numero: num } });
    }
    const tituloAlt = isSv
      ? `Súmula Vinculante ${sumulaNumMatch[1]}`
      : `Súmula ${sumulaNumMatch[1]}`;
    should.push({ match_phrase: { titulo: tituloAlt } });
    return {
      bases: ["sumulas"],
      should,
      preferVinculante: isSv,
      ...(Number.isFinite(num) ? { expectedSumulaNumero: num } : {}),
    };
  }

  const tituloNorm = strippedPrefix.replace(/[-_]+/g, " ").trim();
  if (tituloNorm && tituloNorm !== trimmed) {
    should.push({ match_phrase: { titulo: tituloNorm } });
  }
  should.push({ match_phrase: { titulo: trimmed } });

  if (isSumula) return { bases: ["sumulas", "acordaos"], should };
  if (/^decis(?:ao|oes)[-_]/i.test(strippedPrefix)) return { bases: ["decisoes", "acordaos"], should };
  return { bases: ["acordaos", "sumulas", "decisoes"], should };
}

export function mapStfHitToResult(hit: any): RawJurisSearchResult {
  const id = String(
    hit.id || hit.dg_unique || `STF-${hit.titulo || hit.sumula_numero || hit.numero || "ACORDAO"}`
  );
  const num = hit.sumula_numero ?? hit.processo_numero ?? hit.numero ?? "S/N";
  const dataStr = hit.julgamento_data || hit.publicacao_data || hit.dataSessao;
  const ano = parseReliableYearValue(dataStr) ?? parseReliableYearValue(hit.ano);
  const base = String(hit.base || "").toLowerCase();
  const col =
    hit.orgao_julgador ||
    hit.colegiado ||
    (base === "decisoes"
      ? "Decisão Monocrática"
      : base === "novo_informativo" || base === "informativos"
      ? "NAO_INFORMADO"
      : "Tribunal Pleno");

  const rawTese =
    hit.documental_tese_texto ||
    hit.sumula_texto ||
    hit.ementa_texto ||
    hit.tese ||
    hit.ementa ||
    "";
  const tese = typeof rawTese === "string" ? cleanHtmlAndNormalize(rawTese) : String(rawTese || "");
  const rawDisp = hit.decisao_texto || hit.acordao_ata || hit.dispositivo;

  const isSumulaHit =
    (hit.base || "") === "sumulas" ||
    Boolean(hit.sumula_texto) ||
    /^s[úu]mula/i.test(String(hit.titulo || ""));
  const isVinculanteHit = /vinculante/i.test(String(hit.titulo || hit.processo || id || ""));
  const defaultRelator = isSumulaHit
    ? isVinculanteHit
      ? "Tribunal Pleno (Súmula Vinculante)"
      : "Tribunal Pleno (Súmula)"
    : "Ministro Relator";

  return {
    id,
    court: "STF",
    colegiado: col,
    numero: String(num),
    ...(ano !== undefined ? { ano } : {}),
    processo: hit.titulo || hit.processo || `STF ${num}`,
    relator:
      hit.relator_acordao_nome ||
      hit.relator_processo_nome ||
      hit.relator ||
      defaultRelator,
    dataSessao: dataStr,
    entidade: hit.partes_lista_texto || hit.entidade || hit.partes || "NAO_INFORMADA",
    indexacao:
      hit.documental_indexacao_texto ||
      hit.documental_assunto_texto ||
      hit.indexacao,
    tese,
    dispositivo: typeof rawDisp === "string" ? cleanHtmlAndNormalize(rawDisp) : rawDisp,
    rawPayload: {
      ...hit,
      permalink: hit.permalink || buildStfPermalink(id),
    },
  };
}

export function buildStfNormalizedFetchPayload(
  item: any,
  idOrRef: string,
  queriedBase: string
): Record<string, any> {
  const mapped = mapStfHitToResult({ ...item, base: item.base || queriedBase });
  const rawInteiro = typeof item.inteiro_teor_texto === "string" ? item.inteiro_teor_texto.trim() : "";
  const isSumula = (item.base || queriedBase) === "sumulas" || Boolean(item.sumula_texto);

  let fullText = rawInteiro;
  if (!fullText) {
    if (isSumula) {
      fullText = [
        item.titulo ? `TÍTULO: ${cleanHtmlAndNormalize(String(item.titulo))}` : "",
        item.sumula_texto ? `ENUNCIADO: ${cleanHtmlAndNormalize(String(item.sumula_texto))}` : "",
        item.situacao_sumula ? `SITUAÇÃO: ${cleanHtmlAndNormalize(String(item.situacao_sumula))}` : "",
        item.processo_precedente_texto
          ? `PRECEDENTES: ${cleanHtmlAndNormalize(String(item.processo_precedente_texto))}`
          : "",
        item.documental_observacao_texto
          ? `OBSERVAÇÕES: ${cleanHtmlAndNormalize(String(item.documental_observacao_texto))}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    } else {
      fullText = [
        item.ementa_texto ? `EMENTA:\n${cleanHtmlAndNormalize(String(item.ementa_texto))}` : "",
        item.decisao_texto ? `DECISÃO:\n${cleanHtmlAndNormalize(String(item.decisao_texto))}` : "",
        item.documental_tese_texto
          ? `TESE FIXADA:\n${cleanHtmlAndNormalize(String(item.documental_tese_texto))}`
          : "",
        item.acordao_ata ? `ACÓRDÃO:\n${cleanHtmlAndNormalize(String(item.acordao_ata))}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    }
  }

  const situacao = String(item.situacao_sumula || "");
  const isInactive = /cancelad[ao]|superad[ao]|publica[çc][ãa]o\s+suspensa|revogad[ao]/i.test(situacao);

  const relatorioExtra = isSumula
    ? [
        item.situacao_sumula ? `Situação: ${cleanHtmlAndNormalize(String(item.situacao_sumula))}` : "",
        item.processo_precedente_texto
          ? `Precedentes: ${cleanHtmlAndNormalize(String(item.processo_precedente_texto))}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n")
    : !rawInteiro && item.ementa_texto
    ? cleanHtmlAndNormalize(String(item.ementa_texto))
    : undefined;
  const votoExtra = isSumula
    ? item.documental_observacao_texto
      ? cleanHtmlAndNormalize(String(item.documental_observacao_texto))
      : undefined
    : !rawInteiro && item.documental_tese_texto
    ? cleanHtmlAndNormalize(String(item.documental_tese_texto))
    : undefined;

  const isVinculante = /vinculante/i.test(String(item.titulo || mapped.processo || idOrRef));

  return {
    ...item,
    id: mapped.id || idOrRef,
    tribunal: "STF",
    ...(isSumula ? { especie: isVinculante ? "Súmula Vinculante" : "Súmula" } : {}),
    numero: mapped.numero,
    ...(mapped.ano !== undefined ? { ano: mapped.ano } : {}),
    colegiado: mapped.colegiado,
    processo: mapped.processo,
    relator: mapped.relator,
    dataSessao: mapped.dataSessao,
    entidade: mapped.entidade,
    indexacao: mapped.indexacao,
    ementa: cleanHtmlAndNormalize(String(item.ementa_texto || item.sumula_texto || mapped.tese || "")),
    tese: mapped.tese,
    dispositivo: cleanHtmlAndNormalize(
      String(item.decisao_texto || item.acordao_ata || mapped.dispositivo || "")
    ),
    ...(relatorioExtra ? { relatorio: relatorioExtra } : {}),
    ...(votoExtra ? { voto: votoExtra } : {}),
    inteiroTeorTexto: fullText,
    rawText: fullText,
    permalink: buildStfPermalink(mapped.id || idOrRef),
    ...(situacao ? { vigente: !isInactive, revogado: isInactive } : {}),
  };
}
