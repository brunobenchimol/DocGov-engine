// ============================================================================
// Parser HTML Live-First do ViaJuris TCE-PR (Buscar + Visualizar)
// docgov-engine — src/tools/juris/providers/tce_pr_parser.ts
// ============================================================================

import type { RawJurisSearchResult } from "../types.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { truncateCleanBoundary } from "../anatomical_markdown.ts";
import { decodeHtmlEntities } from "../html_entities.ts";

export interface TcePrVisualizarCacheEntry {
  idAto?: string;
  visualizarPath: string;
  especie?: string;
  numero?: string;
  ano?: number;
  colegiado?: string;
  processo?: string;
  dataSessao?: string;
  relator?: string;
  ementa?: string;
}

export type TcePrFetchTarget =
  | { kind: "VISUALIZAR_URL"; visualizarPath: string; idAto?: string }
  | { kind: "ATO_ID"; idAto: string }
  | { kind: "ACORDAO"; numero: string; ano: string; canonicalId: string }
  | { kind: "PREJULGADO"; numero: string; canonicalId: string }
  | { kind: "SUMULA"; numero: string; canonicalId: string };

function expandYear(raw: string): string {
  return raw.length === 2 ? `20${raw}` : raw;
}

export function normalizeBrDateToIso(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = trimmed.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return undefined;
}

export function normalizeTcePrColegiado(raw: string): string {
  const clean = raw.replace(/C[âa]mara\s+(?:Municipal|de\s+Vereadores)/gi, "");
  if (/(?:1[ªa]|Primeira)\s*C[âa]mara/i.test(clean)) return "1ª Câmara";
  if (/(?:2[ªa]|Segunda)\s*C[âa]mara/i.test(clean)) return "2ª Câmara";
  if (/Decis[ãa]o\s+(?:Monocr[áa]tica|Singular)|Despacho\s+Singular/i.test(clean)) {
    return "Decisão Monocrática";
  }
  return "Tribunal Pleno";
}

function detectTcePrEspecie(text: string): "Prejulgado" | "Súmula" | "Consulta" | "Acórdão" {
  if (/\bPrejulgado\b/i.test(text)) return "Prejulgado";
  if (/\bS[úu]mula\b/i.test(text)) return "Súmula";
  if (/\bConsulta\b/i.test(text)) return "Consulta";
  return "Acórdão";
}

function extractRelator(text: string): string | undefined {
  const m = text.match(
    /(?:Relator(?:a)?\s*:|Rel\.)\s*((?:(?:Cons|Des|Min|Aud)\.\s*)?[^.,;\n\r()|]{3,90})/i
  );
  if (!m) return undefined;
  const cleaned = m[1]!
    .replace(/^(?:Relator(?:a)?\s*:|Rel\.)\s*/i, "")
    .replace(/\s*[,;]?\s*julgad[oa]\s+em[\s\S]*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length >= 3 ? cleaned : undefined;
}

function extractAttrValue(tagHtml: string, attrName: string): string | undefined {
  const dq = new RegExp(`\\b${attrName}\\s*=\\s*"([^"]*)"`, "i").exec(tagHtml);
  if (dq) return dq[1];
  const sq = new RegExp(`\\b${attrName}\\s*=\\s*'([^']*)'`, "i").exec(tagHtml);
  if (sq) return sq[1];
  return undefined;
}

function cleanModalDataContent(rawAttr: string): string {
  if (!rawAttr) return "";
  // Quando data-content carrega HTML escapado (&lt;p&gt;...&lt;/p&gt;), decodifica uma vez antes de limpar tags.
  if (/&lt;\s*\/?(?:p|br|div|span|strong|b|em|i|ul|li|h[1-6])\b/i.test(rawAttr)) {
    return cleanHtmlAndNormalize(decodeHtmlEntities(rawAttr));
  }
  return cleanHtmlAndNormalize(rawAttr);
}

export function parseTcePrFetchRef(idOrRef: string): TcePrFetchTarget | null {
  const clean = String(idOrRef || "").trim();
  if (!clean) return null;

  const urlMatch = clean.match(/(?:https?:\/\/[^/\s]+)?(\/Pesquisa\/Visualizar\/[^/?#\s]+\/(\d+))/i);
  if (urlMatch) {
    return { kind: "VISUALIZAR_URL", visualizarPath: urlMatch[1]!, idAto: urlMatch[2] };
  }

  const atoIdMatch = clean.match(/^TCE[-_]?PR[-_]ATO[-_](\d{1,10})$/i);
  if (atoIdMatch) {
    return { kind: "ATO_ID", idAto: atoIdMatch[1]! };
  }

  const prejMatch = clean.match(
    /^(?:(?:TCE[-_]?PR[-_])?PREJULGADO(?:[-_]?TCE[-_]?PR)?[-_\s]+(?:N[Oº°.]?\s*)?(\d{1,4})|PREJULGADO\s+(?:N[Oº°.]?\s*)?(\d{1,4})\s*(?:DO\s*)?(?:TCE[-_]?PR|TCEPR))$/i
  );
  if (prejMatch) {
    const numero = String(Number(prejMatch[1] || prejMatch[2]));
    return { kind: "PREJULGADO", numero, canonicalId: `TCE-PR-PREJULGADO-${numero}` };
  }

  const sumMatch = clean.match(
    /^(?:(?:TCE[-_]?PR[-_])?S[UÚ]MULA(?:[-_]?TCE[-_]?PR)?[-_\s]+(?:N[Oº°.]?\s*)?(\d{1,4})|S[UÚ]MULA\s+(?:N[Oº°.]?\s*)?(\d{1,4})\s*(?:DO\s*)?(?:TCE[-_]?PR|TCEPR))$/i
  );
  if (sumMatch) {
    const numero = String(Number(sumMatch[1] || sumMatch[2]));
    return { kind: "SUMULA", numero, canonicalId: `TCE-PR-SUMULA-${numero}` };
  }

  const acMatch = clean.match(
    /^(?:TCE[-_]?PR[-_]?)?(?:AC[OÓ]RD[AÃ]O|ATO)[-_ ]+(?:N[Oº°.]?\s*)?(\d{1,7})[-_/](\d{2,4})(?:\s*(?:TCE[-_]?PR|TCEPR))?$/i
  );
  if (acMatch) {
    const numero = acMatch[1]!;
    const ano = expandYear(acMatch[2]!);
    return { kind: "ACORDAO", numero, ano, canonicalId: `TCE-PR-ACORDAO-${numero}-${ano}` };
  }

  return null;
}

export function parseTcePrSearchHtml(
  html: string,
  baseUrl: string,
  limit: number
): RawJurisSearchResult[] {
  const results: RawJurisSearchResult[] = [];
  const blockRegex =
    /<div[^>]*class="[^"]*\bconteudo-acordao\b[^"]*"[\s\S]*?(?=<div[^>]*class="[^"]*\bconteudo-acordao\b|$)/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(html)) !== null && results.length < limit) {
    const blockHtml = match[0];
    const cleanBlock = cleanHtmlAndNormalize(blockHtml);

    // 1. span.blue-info > a#detalhesAcordao_{idAto}
    const anchorMatch = blockHtml.match(/<a\b[^>]*\bid=["']detalhesAcordao_(\d+)["'][^>]*>([\s\S]*?)<\/a>/i);
    const idAto = anchorMatch?.[1];
    const rawHref = anchorMatch ? extractAttrValue(anchorMatch[0], "href") : undefined;
    const visualizarPath =
      rawHref && rawHref.includes("/Pesquisa/Visualizar/")
        ? rawHref.replace(/^https?:\/\/[^/]+/i, "")
        : undefined;
    const visualizarUrl = visualizarPath ? `${baseUrl.replace(/\/+$/, "")}${visualizarPath}` : undefined;

    const blueSpanMatch = blockHtml.match(/<span[^>]*class="[^"]*\bblue-info\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const blueText = cleanHtmlAndNormalize(blueSpanMatch?.[1] || anchorMatch?.[2] || "");

    // 2. a.modalShow[data-content]
    const modalTag = blockHtml.match(/<a\b[^>]*class="[^"]*\bmodalShow\b[^"]*"[^>]*>/i)?.[0];
    const rawDataContent = modalTag ? extractAttrValue(modalTag, "data-content") : undefined;
    const modalText = rawDataContent ? cleanModalDataContent(rawDataContent) : "";

    const preEmentaBlock = cleanBlock.split(/\bEmenta\s*:/i)[0] || "";
    const headerPrimary = blueText || preEmentaBlock;
    const headerScope = `${blueText}\n${preEmentaBlock}`;
    const hasExplicitBlueKind = /\b(?:Prejulgado|S[úu]mula|Consulta|Ac[oó]rd[aã]o)\b/i.test(blueText);
    const especie = detectTcePrEspecie(hasExplicitBlueKind ? blueText : `${headerPrimary} ${modalText.slice(0, 120)}`);

    const acMatch =
      blueText.match(/Ac[oó]rd[aã]o\s*:?\s*(?:n[º°.]?\s*)?(\d{1,7})\/(\d{2,4})/i) ??
      preEmentaBlock.match(/Ac[oó]rd[aã]o\s*:?\s*(?:n[º°.]?\s*)?(\d{1,7})\/(\d{2,4})/i);
    const prejNumMatch =
      blueText.match(/Prejulgado\s*:?\s*(?:n[º°.]?\s*)?(\d{1,4})/i) ??
      (!hasExplicitBlueKind ? preEmentaBlock.match(/Prejulgado\s*:?\s*(?:n[º°.]?\s*)?(\d{1,4})/i) : null);
    const sumNumMatch =
      blueText.match(/S[úu]mula\s*:?\s*(?:n[º°.]?\s*)?(\d{1,4})/i) ??
      (!hasExplicitBlueKind ? preEmentaBlock.match(/S[úu]mula\s*:?\s*(?:n[º°.]?\s*)?(\d{1,4})/i) : null);

    const numAto = acMatch?.[1] ?? prejNumMatch?.[1] ?? sumNumMatch?.[1];
    const anoAto = acMatch ? Number(expandYear(acMatch[2]!)) : undefined;

    const procMatch = headerScope.match(/Processo(?:\s*n[º°.]?)?\s*:?\s*(\d{3,8}(?:[-/]\d{1,4})?)/i);
    const dataRaw =
      headerScope.match(/Data\s*(?:da\s*Sess[ãa]o|de\s*Publica[çc][ãa]o)?\s*:?\s*(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/i)?.[1] ??
      headerScope.match(/\b(\d{2}\/\d{2}\/\d{4})\b/)?.[1];
    const dataSessao = normalizeBrDateToIso(dataRaw);
    const derivedAno = anoAto ?? (dataSessao ? Number(dataSessao.slice(0, 4)) : undefined);

    const colegiado = normalizeTcePrColegiado(`${blueText} ${cleanBlock.slice(0, 500)}`);
    const relator = extractRelator(modalText) ?? extractRelator(cleanBlock) ?? "NAO_INFORMADO";

    const ementaFallback =
      cleanBlock.match(/Ementa:\s*([\s\S]*?)(?:Tema:|Processo:|Relator:|$)/i)?.[1]?.trim() ||
      cleanBlock.slice(0, 360);
    const ementa = modalText || ementaFallback;

    let id: string;
    if (especie === "Prejulgado" && prejNumMatch) {
      id = `TCE-PR-PREJULGADO-${Number(prejNumMatch[1])}`;
    } else if (especie === "Súmula" && sumNumMatch) {
      id = `TCE-PR-SUMULA-${Number(sumNumMatch[1])}`;
    } else if (acMatch && derivedAno !== undefined) {
      id = `TCE-PR-ACORDAO-${acMatch[1]}-${derivedAno}`;
    } else if (idAto) {
      id = `TCE-PR-ATO-${idAto}`;
    } else {
      id = `TCE-PR-ATO-${results.length + 1}`;
    }

    const indexTag =
      especie === "Prejulgado"
        ? "PREJULGADO"
        : especie === "Súmula"
        ? "SÚMULA"
        : especie === "Consulta"
        ? "CONSULTA"
        : colegiado.toUpperCase();

    results.push({
      id,
      court: "TCE-PR",
      colegiado,
      ...(numAto ? { numero: numAto } : {}),
      ...(derivedAno !== undefined && Number.isFinite(derivedAno) ? { ano: derivedAno } : {}),
      ...(procMatch ? { processo: procMatch[1] } : {}),
      relator,
      ...(dataSessao ? { dataSessao } : {}),
      entidade: "NAO_INFORMADA",
      indexacao: `JURISPRUDÊNCIA TCE-PR; ${indexTag}`,
      tese: ementa,
      dispositivo: truncateCleanBoundary(ementa, 320).text,
      rawPayload: {
        ...(idAto ? { idAto } : {}),
        ...(visualizarPath ? { visualizarPath } : {}),
        ...(visualizarUrl ? { visualizarUrl } : {}),
        especie,
        ...(blueText ? { blueInfo: blueText } : {}),
      },
    });
  }

  return results;
}

const VIAJURIS_ERROR_SHELL_RE =
  /p[áa]gina\s+n[ãa]o\s+encontrada|ato\s+n[ãa]o\s+encontrado|nenhum\s+registro\s+encontrado|erro\s+interno\s+do\s+servidor|error\s*404|acesso\s+negado/i;

export function parseTcePrVisualizarHtml(
  html: string,
  fallback: Partial<TcePrVisualizarCacheEntry>,
  visualizarUrl: string
): Record<string, unknown> | null {
  if (!html || !html.trim()) return null;

  const titleText = cleanHtmlAndNormalize(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  const htmlNoCopyBtn = html
    .replace(
      /<(?:button|a)\b[^>]*>(?:(?!(?:<\/?(?:button|a)\b))[\s\S])*?Copiar\s+Ementa(?:(?!(?:<\/?(?:button|a)\b))[\s\S])*?<\/(?:button|a)>/gi,
      " "
    )
    .replace(/\bCopiar\s+Ementa\b/gi, " ");
  const cleanFull = cleanHtmlAndNormalize(htmlNoCopyBtn);
  if (!cleanFull || cleanFull.length < 40) return null;
  if (VIAJURIS_ERROR_SHELL_RE.test(titleText) || (cleanFull.length < 400 && VIAJURIS_ERROR_SHELL_RE.test(cleanFull))) {
    return null;
  }

  const fichaPairs = new Map<string, string>();
  const fichaPairRe = /<div\b[^>]*class="[^"]*\btitle_ft\b[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<div\b[^>]*>([\s\S]*?)<\/div>/gi;
  let fichaMatch: RegExpExecArray | null;
  while ((fichaMatch = fichaPairRe.exec(htmlNoCopyBtn)) !== null) {
    const label = cleanHtmlAndNormalize(fichaMatch[1] || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[:\s]+/g, " ")
      .trim();
    const val = cleanHtmlAndNormalize(fichaMatch[2] || "");
    if (label && val && !fichaPairs.has(label)) {
      fichaPairs.set(label, val);
    }
  }

  const dsResumoRaw = html.match(/<textarea\b[^>]*\bid=["']dsResumo["'][^>]*>([\s\S]*?)<\/textarea>/i)?.[1];
  const dsTemaRaw = html.match(/<textarea\b[^>]*\bid=["']dsTema["'][^>]*>([\s\S]*?)<\/textarea>/i)?.[1];
  const dsResumo = dsResumoRaw ? cleanHtmlAndNormalize(decodeHtmlEntities(dsResumoRaw)) : "";
  const dsTema = dsTemaRaw ? cleanHtmlAndNormalize(decodeHtmlEntities(dsTemaRaw)) : "";

  const modalTagVis = html.match(/<a\b[^>]*class="[^"]*\bmodalShow\b[^"]*"[^>]*>/i)?.[0];
  const modalAttrVis = modalTagVis ? extractAttrValue(modalTagVis, "data-content") : undefined;
  const modalVisText = modalAttrVis ? cleanModalDataContent(modalAttrVis) : "";

  const pdfBtnTag = html.match(/<a\b[^>]*class="[^"]*\bbtnUrlPDF\b[^"]*"[^>]*>/i)?.[0];
  const rawPdfUrl = pdfBtnTag ? extractAttrValue(pdfBtnTag, "data-url") : undefined;
  let pdfUrl: string | undefined;
  if (rawPdfUrl && rawPdfUrl.trim()) {
    try {
      pdfUrl = new URL(decodeHtmlEntities(rawPdfUrl.trim()), visualizarUrl).toString();
    } catch {}
  }

  const isBareRelatorLabel = (val?: string) => !val || /^relator(?:a)?\s*:?$/i.test(val.trim());
  const divRelatorMatch = htmlNoCopyBtn.match(
    /<div\b[^>]*\bid=["']divRelator["'][^>]*>([\s\S]*?)<\/div>(?:\s*<div\b[^>]*>([\s\S]*?)<\/div>)?/i
  );
  const divRelatorInner = divRelatorMatch?.[1]
    ? cleanHtmlAndNormalize(divRelatorMatch[1])
        .replace(/^(?:Relator(?:a)?\s*:|Rel\.)\s*/i, "")
        .replace(/\s*[,;]?\s*julgad[oa]\s+em[\s\S]*$/i, "")
        .trim()
    : "";
  const divRelatorSibling = divRelatorMatch?.[2]
    ? cleanHtmlAndNormalize(divRelatorMatch[2])
        .replace(/^(?:Relator(?:a)?\s*:|Rel\.)\s*/i, "")
        .replace(/\s*[,;]?\s*julgad[oa]\s+em[\s\S]*$/i, "")
        .trim()
    : "";
  const fichaRelator = fichaPairs.get("relator");
  const divRelator = !isBareRelatorLabel(divRelatorInner)
    ? divRelatorInner
    : !isBareRelatorLabel(divRelatorSibling)
    ? divRelatorSibling
    : !isBareRelatorLabel(fichaRelator)
    ? fichaRelator?.trim()
    : undefined;

  const htmlWithoutDsResumo = htmlNoCopyBtn
    .replace(/<textarea\b[^>]*\bid=["']dsResumo["'][^>]*>[\s\S]*?<\/textarea>/gi, " ")
    .replace(/<a\b[^>]*class="[^"]*\bmodalShow\b[^"]*"[^>]*>/gi, " ");
  const cleanMetaScope = cleanHtmlAndNormalize(htmlWithoutDsResumo);

  const pageHeaderVis = cleanHtmlAndNormalize(
    htmlNoCopyBtn.match(/<div\b[^>]*class="[^"]*\bpage-header\b[^"]*"[^>]*>[\s\S]*?<\/div>/i)?.[0] ||
      htmlNoCopyBtn.match(/<h[12][^>]*>[\s\S]*?<\/h[12]>/i)?.[0] ||
      ""
  );
  const headerScopeVis = cleanHtmlAndNormalize(
    htmlNoCopyBtn.match(/<(?:h1|div\b[^>]*class="[^"]*ficha[^"]*"|span\b[^>]*class="[^"]*blue-info[^"]*")[^>]*>[\s\S]*?<\/(?:h1|div|span)>/i)?.[0] || ""
  );
  const fichaAcordao = fichaPairs.get("acordao");
  const fichaPrejulgado = fichaPairs.get("prejulgado");
  const fichaSumula = fichaPairs.get("sumula");
  const fichaProcesso = fichaPairs.get("processo");
  const fichaDataSessao = fichaPairs.get("data da sessao") || fichaPairs.get("data de publicacao");
  const fichaColegiado = fichaPairs.get("colegiado");

  const headText = [
    fichaAcordao ? `Acórdão: ${fichaAcordao}` : "",
    fichaPrejulgado ? `Prejulgado: ${fichaPrejulgado}` : "",
    fichaSumula ? `Súmula: ${fichaSumula}` : "",
    pageHeaderVis,
    titleText,
    headerScopeVis,
    cleanMetaScope.slice(0, 700),
  ]
    .filter(Boolean)
    .join("\n");

  const acMatch = headText.match(/Ac[oó]rd[aã]o\s*(?:[:\-–—]\s*)?(?:n[º°.]?\s*)?(\d{1,7})\/(\d{2,4})/i);
  const prejMatch = headText.match(/Prejulgado\s*(?:[:\-–—]\s*)?(?:n[º°.]?\s*)?(\d{1,4})/i);
  const sumMatch = headText.match(/S[úu]mula\s*(?:[:\-–—]\s*)?(?:n[º°.]?\s*)?(\d{1,4})/i);
  const procRaw =
    fichaProcesso?.match(/(\d{3,8}(?:[-/]\d{1,4})?)/)?.[1] ??
    cleanMetaScope.match(/Processo(?:\s*n[º°.]?)?\s*:?\s*(\d{3,8}(?:[-/]\d{1,4})?)/i)?.[1];
  const procMatch = procRaw ? [procRaw, procRaw] : null;
  const ementaMatch = cleanFull.match(/Ementa\s*:?\s*([\s\S]*?)(?=\b(?:Relat[óo]rio|Voto|Acordam|Decis[ãa]o|Vota[çc][ãa]o|Qu[óo]rum|Sess[ãa]o)\b|$)/i);

  const hasActHeading = Boolean(acMatch || prejMatch || sumMatch);
  const hasFichaSignals = Boolean(procMatch && /(?:Relator|Sess[ãa]o|C[âa]mara|Tribunal\s+Pleno)/i.test(cleanFull));
  const hasDecisionBody = /\b(?:EMENTA|ACORDAM|VISTOS|RELAT[ÓO]RIO|VOTO|PREJULGADO|S[ÚU]MULA)\b/i.test(cleanFull);
  const extractedEmenta = (dsResumo || modalVisText || ementaMatch?.[1]?.trim() || "").trim();

  // Anti-falso-positivo: exige ficha/número do ato ou ementa substancial com corpo decisório real
  if (!hasActHeading && !hasFichaSignals && !(extractedEmenta.length >= 25 && hasDecisionBody)) {
    return null;
  }
  if (extractedEmenta.length < 20 && !hasDecisionBody) {
    return null;
  }

  const especie = fallback.especie || detectTcePrEspecie(headText);
  const numero = acMatch?.[1] ?? prejMatch?.[1] ?? sumMatch?.[1] ?? fallback.numero;
  const dataRaw =
    fichaDataSessao?.match(/(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/)?.[1] ??
    cleanMetaScope.match(/Data\s*(?:da\s*Sess[ãa]o|de\s*Publica[çc][ãa]o)?\s*:?\s*(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/i)?.[1] ??
    cleanMetaScope.match(/\b(\d{2}\/\d{2}\/\d{4})\b/)?.[1];
  const dataSessao = normalizeBrDateToIso(dataRaw) ?? fallback.dataSessao;
  const ano =
    (acMatch ? Number(expandYear(acMatch[2]!)) : undefined) ??
    fallback.ano ??
    (dataSessao ? Number(dataSessao.slice(0, 4)) : undefined);
  const colegiado =
    (fichaColegiado ? normalizeTcePrColegiado(fichaColegiado) : undefined) ||
    normalizeTcePrColegiado(`${pageHeaderVis} ${cleanMetaScope.slice(0, 900)}`) ||
    fallback.colegiado ||
    "Tribunal Pleno";
  const relatorFallback = !isBareRelatorLabel(fallback.relator) ? fallback.relator : undefined;
  const relator =
    (divRelator && divRelator.length >= 3 && !isBareRelatorLabel(divRelator) ? divRelator : undefined) ??
    extractRelator(modalVisText) ??
    extractRelator(cleanMetaScope) ??
    extractRelator(cleanFull) ??
    relatorFallback ??
    "NAO_INFORMADO";
  const quorumMatch = cleanFull.match(/(?:Qu[óo]rum|Vota[çc][ãa]o|Presentes)\s*:\s*([^\n\r]{5,240})/i);
  const ementa = extractedEmenta || fallback.ementa || truncateCleanBoundary(cleanFull, 420).text;
  const dispMatch = cleanMetaScope.match(/(?:ACORDAM[\s\S]{10,900}|Dispositivo\s*:\s*[\s\S]{10,900})/i);
  const dispFallback = truncateCleanBoundary(ementa, 320).text;

  return {
    tribunal: "TCE-PR",
    especie,
    colegiado,
    ...(numero ? { numero } : {}),
    ...(ano !== undefined && Number.isFinite(ano) ? { ano } : {}),
    ...(procMatch?.[1] || fallback.processo ? { processo: procMatch?.[1] || fallback.processo } : {}),
    relator,
    ...(dataSessao ? { dataSessao } : {}),
    entidade: "NAO_INFORMADA",
    indexacao: [`JURISPRUDÊNCIA TCE-PR`, especie.toUpperCase(), colegiado.toUpperCase(), ...(dsTema ? [dsTema] : [])],
    enunciado: ementa,
    tese: ementa,
    ...(dsTema ? { tema: dsTema } : {}),
    ...(pdfUrl ? { pdfUrl } : {}),
    ...(dispMatch
      ? { dispositivo: truncateCleanBoundary(dispMatch[0].trim(), 800).text }
      : { dispositivo: dispFallback, _dispFromFallback: true }),
    ...(quorumMatch ? { quorum: quorumMatch[1]!.trim() } : {}),
    fonteOficialUrl: visualizarUrl,
    inteiroTeorTexto: cleanFull,
  };
}
