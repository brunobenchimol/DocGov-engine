// ============================================================================
// Parsers Puros & Normalização de IDs das 4 Espécies AGU (docgov-engine v1.7.8)
// src/tools/juris/providers/agu_sources.ts (0 I/O, sem regex gulosa)
// ============================================================================

import type { RawJurisFetchResult, RawJurisSearchResult } from "../types.ts";
import type { AguDocumentSpecies } from "../agu_relational_evaluator.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";

export interface NormalizedAguRef {
  raw: string;
  canonicalId: string;
  species: AguDocumentSpecies;
  numero?: string;
  ano?: number;
  code?: string;
}

/**
 * Extrai um array JSON embutido em script HTML via indexOf + balanceamento de colchetes
 * (evita regex gulosa sobre payloads de 1,8 MB - 4,5 MB como SISCON e Referenciais).
 */
export function extractBalancedJsonArray(source: string, anchor: RegExp): any[] {
  if (!source) return [];
  const match = anchor.exec(source);
  if (!match) return [];
  const openIdx = source.indexOf("[", match.index);
  if (openIdx === -1) return [];

  let depth = 0;
  let inString = false;
  let escaped = false;
  let closeIdx = -1;

  for (let i = openIdx; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "[") {
      depth++;
    } else if (ch === "]") {
      depth--;
      if (depth === 0) {
        closeIdx = i;
        break;
      }
    }
  }

  if (closeIdx === -1) return [];
  try {
    const parsed = JSON.parse(source.slice(openIdx, closeIdx + 1));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function normalizeAguIdOrAlias(rawRef: string): NormalizedAguRef {
  const clean = (rawRef || "").trim();
  const upper = clean
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();

  // 1. Orientação Normativa AGU
  const onMatch = upper.match(
    /(?:ON|ORIENTACAO[-_\s]?NORMATIVA)[-_/\s]*(?:AGU[-_/\s]*)?(?:N[Oº°]?[-_.\s]*)?0*(\d+)(?:[-_/](\d{4}))?|AGU[-_/\s]*(?:ON|ORIENTACAO[-_\s]?NORMATIVA)[-_/\s]*(?:N[Oº°]?[-_.\s]*)?0*(\d+)(?:[-_/](\d{4}))?/i
  );
  if (onMatch) {
    const num = String(parseInt(onMatch[1] || onMatch[3], 10));
    const anoRaw = onMatch[2] || onMatch[4];
    const ano = anoRaw ? parseInt(anoRaw, 10) : undefined;
    return {
      raw: clean,
      canonicalId: `ON-AGU-${num.padStart(3, "0")}${ano !== undefined ? `-${ano}` : ""}`,
      species: "ORIENTACAO_NORMATIVA",
      numero: num,
      ano,
    };
  }

  // 2. Súmula AGU
  const sumMatch = upper.match(
    /SUMULA[-_/\s]*(?:(?:DA|DE)[-_/\s]*)?(?:AGU[-_/\s]*)?(?:N[Oº°]?[-_.\s]*)?0*(\d+)(?:[-_/](\d{4}))?|AGU[-_/\s]*SUMULA[-_/\s]*(?:N[Oº°]?[-_.\s]*)?0*(\d+)(?:[-_/](\d{4}))?/i
  );
  if (sumMatch) {
    const num = String(parseInt(sumMatch[1] || sumMatch[3], 10));
    const anoRaw = sumMatch[2] || sumMatch[4];
    const ano = anoRaw ? parseInt(anoRaw, 10) : undefined;
    return {
      raw: clean,
      canonicalId: `SUMULA-AGU-${num.padStart(3, "0")}`,
      species: "SUMULA_AGU",
      numero: num,
      ano,
    };
  }

  // 3. Parecer Vinculante Art. 40 (ex: PARECER-ART40-JM-12, JM - 12, GQ-145)
  const art40Prefix = upper.match(/(?:PARECER[-_\s]?ART[-_\s]?40|AGU[-_\s]?PARECER[-_\s]?ART[-_\s]?40)[-_/\s]+([A-Z0-9-]+)$/i);
  const art40Short = upper.match(/^\s*(JM|GQ|GM|JL|BBL|AM|LA|LS)[-_.\s]*0*(\d{1,4})\s*$/i);
  if (art40Prefix || art40Short) {
    const code = art40Prefix
      ? art40Prefix[1].replace(/\s+/g, "-").replace(/-+/g, "-")
      : `${art40Short![1]}-${art40Short![2].padStart(2, "0")}`;
    return {
      raw: clean,
      canonicalId: `PARECER-ART40-${code}`,
      species: "PARECER_ART40",
      code,
    };
  }

  // 4. Parecer Referencial / CNLCA / AGU-PARECER
  const refMatch = upper.match(
    /(?:PARECER[-_\s]?(?:REFERENCIAL|CNLCA)|AGU[-_\s]?PARECER)[-_/\s]+([A-Z0-9._-]+)$/i
  );
  if (refMatch) {
    const suffix = refMatch[1].replace(/[._\s]+/g, "-");
    const canonicalPrefix = upper.includes("CNLCA") ? "PARECER-CNLCA" : "PARECER-REFERENCIAL";
    return {
      raw: clean,
      canonicalId: upper.startsWith("AGU-PARECER-") ? upper : `${canonicalPrefix}-${suffix}`,
      species: "PARECER_REFERENCIAL",
      code: suffix,
    };
  }

  return {
    raw: clean,
    canonicalId: upper,
    species: "NAO_IDENTIFICADO",
  };
}

function resolveMaybeRelativeUrl(href: string, originOrPageUrl: string): string | undefined {
  const trimmed = (href || "").trim();
  if (!trimmed) return undefined;
  try {
    return new URL(trimmed, originOrPageUrl).toString();
  } catch {
    return trimmed;
  }
}

export function parseAguOnsHtml(html: string, pageUrl: string): RawJurisSearchResult[] {
  if (!html) return [];
  const results: RawJurisSearchResult[] = [];
  const cards = [...html.matchAll(/<div class="on-card"[^>]*>([\s\S]*?)<div class="on-meta">([\s\S]*?)<\/div>/gi)];
  const fallbackCards =
    cards.length > 0
      ? cards
      : [...html.matchAll(/<div class="on-card"[^>]*>([\s\S]*?)<div class="on-meta">/gi)];

  for (const match of fallbackCards) {
    const cardHtml = match[1] || "";
    const metaHtml = match[2] || "";
    const titMatch = cardHtml.match(
      /<div class="on-titulo">[\s\S]*?<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<span class="on-regime">([\s\S]*?)<\/span>)?/i
    );
    const corpoMatch = cardHtml.match(/<div class="on-corpo">([\s\S]*?)<\/div>/i);
    if (!titMatch || !corpoMatch) continue;

    const title = cleanHtmlAndNormalize(titMatch[2]);
    const regime = titMatch[3] ? cleanHtmlAndNormalize(titMatch[3]) : "NAO_IDENTIFICADO";
    const corpo = cleanHtmlAndNormalize(corpoMatch[1]);
    const numMatch = title.match(/(\d+)(?:\/(\d{4}))?/);
    const numero = numMatch ? String(parseInt(numMatch[1], 10)) : "S/N";
    const ano = numMatch && numMatch[2] ? parseInt(numMatch[2], 10) : undefined;
    const canonicalId =
      ano !== undefined
        ? `ON-AGU-${numero.padStart(3, "0")}-${ano}`
        : `ON-AGU-${numero.padStart(3, "0")}`;
    const metaHref = metaHtml.match(/href="([^"]+)"/i)?.[1];
    const fundamentacaoUrl = metaHref ? resolveMaybeRelativeUrl(metaHref, pageUrl) : undefined;
    const revogado = /\brevogad[ao]\b/i.test(`${title} ${corpo}`);

    results.push({
      id: canonicalId,
      court: "AGU",
      colegiado: "Advogado-Geral da União",
      numero,
      ...(ano !== undefined ? { ano, dataSessao: String(ano) } : {}),
      relator: "Consultoria-Geral da União",
      entidade: "NAO_INFORMADA",
      indexacao: ["ORIENTAÇÃO NORMATIVA", "AGU", regime, revogado ? "REVOGADA" : "VIGENTE"].join("; "),
      tese: corpo,
      dispositivo: corpo,
      rawPayload: {
        species: "ORIENTACAO_NORMATIVA" as AguDocumentSpecies,
        title,
        regime,
        corpo,
        douUrl: titMatch[1],
        fundamentacaoUrl,
        revogado,
      },
    });
  }
  return results;
}

export function parseAguSumulasHtml(html: string): RawJurisSearchResult[] {
  if (!html) return [];
  const results: RawJurisSearchResult[] = [];
  const headerRe = /S[ÚU]MULA\s+N[º°]?\s*(\d+)\s*,\s*DE\s+([^\n<]+)/gi;
  const paragraphs = [...html.matchAll(/<p[^>]*class="[^"]*dou-paragraph[^"]*"[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => cleanHtmlAndNormalize(m[1]))
    .filter(Boolean);

  const blocks: string[][] = [];
  let current: string[] = [];
  for (const p of paragraphs) {
    headerRe.lastIndex = 0;
    if (/^S[ÚU]MULA\s+N[º°]?\s*\d+\b/i.test(p)) {
      if (current.length > 0) blocks.push(current);
      current = [p];
    } else if (current.length > 0) {
      current.push(p);
    }
  }
  if (current.length > 0) blocks.push(current);

  const seen = new Set<string>();
  for (const block of blocks) {
    const header = block[0] || "";
    const m = header.match(/S[ÚU]MULA\s+N[º°]?\s*0*(\d+)(?:[^\d]+((?:19|20)\d{2}))?/i);
    if (!m) continue;
    const numero = String(parseInt(m[1], 10));
    const canonicalId = `SUMULA-AGU-${numero.padStart(3, "0")}`;
    if (seen.has(canonicalId)) continue;
    seen.add(canonicalId);

    const ano = m[2] ? parseInt(m[2], 10) : undefined;
    const rest = block.slice(1);
    const revogado = rest.some((l) => /\(\*\)\s*revogad[ao]|\brevogada\s+pel[ao]\b/i.test(l));
    const douLine = rest.find((l) => /^Publicada no DOU/i.test(l)) || "";
    const refsIdx = rest.findIndex((l) => /^REFER[ÊE]NCIAS\s*:/i.test(l));
    const refsText = refsIdx >= 0 ? rest.slice(refsIdx).join("\n") : "";
    const bodyLines = (refsIdx >= 0 ? rest.slice(0, refsIdx) : rest).filter((l) => l !== douLine);
    const enunciado = bodyLines.join(" ").trim() || header;

    results.push({
      id: canonicalId,
      court: "AGU",
      colegiado: "Advogado-Geral da União",
      numero,
      ...(ano !== undefined ? { ano, dataSessao: String(ano) } : {}),
      relator: "Advogado-Geral da União",
      entidade: "NAO_INFORMADA",
      indexacao: ["SÚMULA AGU", revogado ? "REVOGADA" : "VIGENTE"].join("; "),
      tese: enunciado,
      dispositivo: enunciado,
      rawPayload: {
        species: "SUMULA_AGU" as AguDocumentSpecies,
        title: header,
        publicacaoDou: douLine,
        referencias: refsText,
        enunciado,
        revogado,
      },
    });
  }
  return results;
}

export function parseAguSisconVinculantesHtml(html: string): RawJurisSearchResult[] {
  const arr = extractBalancedJsonArray(html, /ordenarPorDoisCampos\s*\(/i);
  const results: RawJurisSearchResult[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const rawTitle = cleanHtmlAndNormalize(String(item.title || item.id || ""));
    const code = rawTitle.replace(/\s+/g, "").replace(/[^A-Za-z0-9-]/g, "-").replace(/-+/g, "-");
    const canonicalId = `PARECER-ART40-${code || String(item.id || "SN")}`;
    const anoRaw = item.ano_parecer ? parseInt(String(item.ano_parecer), 10) : undefined;
    const ano = anoRaw && Number.isFinite(anoRaw) ? anoRaw : undefined;
    const assunto = cleanHtmlAndNormalize(String(item.assunto || ""));
    const ementa = cleanHtmlAndNormalize(String(item.ementa || ""));
    const revogado = item.revogado === "1" || item.revogado === 1 || item.revogado === true;
    const parecerAdotado = cleanHtmlAndNormalize(String(item.parecer_adotado || ""));

    results.push({
      id: canonicalId,
      court: "AGU",
      colegiado: cleanHtmlAndNormalize(String(item.orgao_autor || "Advogado-Geral da União")),
      numero: rawTitle || String(item.id || "S/N"),
      ...(ano !== undefined ? { ano } : {}),
      processo: item.nup ? String(item.nup) : undefined,
      relator: cleanHtmlAndNormalize(String(item.nome_agu || "Consultoria-Geral da União")),
      dataSessao: item.data_publicacao_dou ? String(item.data_publicacao_dou) : undefined,
      entidade: "NAO_INFORMADA",
      indexacao: ["PARECER VINCULANTE ART. 40", assunto, revogado ? "REVOGADO" : "VIGENTE"]
        .filter(Boolean)
        .join("; "),
      tese: ementa || assunto || parecerAdotado,
      dispositivo: ementa || parecerAdotado,
      rawPayload: {
        ...item,
        species: "PARECER_ART40" as AguDocumentSpecies,
        revogado,
      },
    });
  }
  return results;
}

export function parseAguReferenciaisHtml(html: string): RawJurisSearchResult[] {
  let arr = extractBalancedJsonArray(html, /"id_referenciais"\s*:/i);
  if (arr.length === 0) {
    arr = extractBalancedJsonArray(html, /var\s+\w+\s*=\s*\[/i);
  } else {
    // Recua até o '[' que inicia o array contendo "id_referenciais"
    const firstKey = html.indexOf('"id_referenciais"');
    const arrOpen = html.lastIndexOf("[", firstKey);
    if (arrOpen > 0) {
      arr = extractBalancedJsonArray(html.slice(Math.max(0, arrOpen - 20)), /\[/);
    }
  }

  const results: RawJurisSearchResult[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const num = String(item.numero || item.id_referenciais || "SN").trim();
    const anoRaw = item.ano ? parseInt(String(item.ano), 10) : undefined;
    const ano = anoRaw && Number.isFinite(anoRaw) ? anoRaw : undefined;
    const orgSlug = cleanHtmlAndNormalize(String(item.orgao || "CGU"))
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toUpperCase();
    const parecerName = cleanHtmlAndNormalize(String(item.parecer || ""));
    const isCnlca = /\bCNLCA\b/i.test(parecerName);
    const canonicalId = `${isCnlca ? "PARECER-CNLCA" : "PARECER-REFERENCIAL"}-${orgSlug}-${num.padStart(3, "0")}${ano !== undefined ? `-${ano}` : ""}`;
    const assunto = cleanHtmlAndNormalize(String(item.assunto || ""));
    const observacao = cleanHtmlAndNormalize(String(item.observacao || ""));

    results.push({
      id: canonicalId,
      court: "AGU",
      colegiado: cleanHtmlAndNormalize(String(item.orgao || "Consultoria-Geral da União")),
      numero: num,
      ...(ano !== undefined ? { ano } : {}),
      processo: item.nup ? String(item.nup) : undefined,
      relator: cleanHtmlAndNormalize(String(item.orgao || "CGU/AGU")),
      dataSessao: item.data ? String(item.data) : undefined,
      entidade: "NAO_INFORMADA",
      indexacao: ["PARECER REFERENCIAL", item.orgao, isCnlca ? "CNLCA" : "MJR", "VIGENTE"]
        .filter(Boolean)
        .join("; "),
      tese: observacao || assunto || parecerName,
      dispositivo: observacao || assunto || parecerName,
      rawPayload: {
        ...item,
        species: "PARECER_REFERENCIAL" as AguDocumentSpecies,
        revogado: false,
      },
    });
  }
  return results;
}

export function buildAguFetchPayloadFromHit(
  requestedId: string,
  hit: RawJurisSearchResult,
  extraFundamentacaoText?: string
): RawJurisFetchResult {
  const raw = (hit.rawPayload || {}) as Record<string, any>;
  const species = (raw.species as AguDocumentSpecies) || "NAO_IDENTIFICADO";
  const revogado = raw.revogado === true || raw.revogado === "1";
  const parts = [
    raw.title || raw.parecer || hit.id,
    hit.tese,
    raw.publicacaoDou ? `Publicação: ${raw.publicacaoDou}` : "",
    raw.despacho_cgu ? `Despacho: ${raw.despacho_cgu}` : "",
    raw.referencias ? String(raw.referencias) : "",
    extraFundamentacaoText ? `\n--- Fundamentação / Texto Complementar ---\n${extraFundamentacaoText}` : "",
  ]
    .filter((s) => typeof s === "string" && s.trim().length > 0)
    .join("\n\n");

  const fullContent = `${hit.tese || ""} ${raw.regime || ""} ${parts}`;
  const regimeLegal = /\b13\.?303\b/i.test(fullContent)
    ? "LEI_13303_ESTATAIS"
    : /\b14\.?133\b/i.test(fullContent)
    ? "LEI_14133_ADM_DIRETA"
    : "NAO_IDENTIFICADO";

  return {
    id: requestedId,
    court: "AGU",
    exists: true,
    source: "LIVE",
    rawTextOrJson: {
      id: hit.id,
      court: "AGU",
      species,
      numero: hit.numero || "S/N",
      ...(hit.ano !== undefined ? { ano: hit.ano } : {}),
      ...(hit.dataSessao ? { dataSessao: hit.dataSessao } : {}),
      ...(hit.processo ? { processo: hit.processo } : {}),
      colegiado: hit.colegiado || "Advogado-Geral da União",
      relator: hit.relator || "Consultoria-Geral da União",
      entidade: "NAO_INFORMADA",
      regimeLegal,
      revogado,
      indexacao: hit.indexacao ? hit.indexacao.split(/\s*;\s*/).filter(Boolean) : ["AGU"],
      enunciado: hit.tese || "",
      tese: hit.tese || "",
      relatorio: raw.assunto || raw.publicacaoDou || "",
      voto: extraFundamentacaoText || raw.referencias || raw.despacho_cgu || "",
      dispositivo: hit.dispositivo || hit.tese || "",
      inteiroTeorTexto: parts,
    },
  };
}
