// ============================================================================
// Parser Puro — TCE-SP (HTML Pesquisar Súmulas/Acórdãos + Exibir Processo)
// docgov-engine v1.7.16 — src/tools/juris/providers/tce_sp_parser.ts
// ============================================================================

import type { RawJurisSearchResult } from "../types.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { truncateCleanBoundary } from "../anatomical_markdown.ts";
import { decodeHtmlEntities } from "../html_entities.ts";

export interface TceSpIndexEntry {
  id: string;
  kind: "sumula" | "proc";
  pdfUrl?: string;
  procNum?: string;
  exibirUrl?: string;
  title?: string;
  trecho?: string;
  colegiado?: string;
  dataSessao?: string;
  materia?: string;
  objeto?: string;
}

export interface TceSpParsedSearch {
  hits: RawJurisSearchResult[];
  indexEntries: TceSpIndexEntry[];
}

export function extractTceSpSumulaNumber(ref: string): string | null {
  const s = String(ref || "").trim();
  if (!s) return null;
  if (/\b(?:TCU|STF|STJ|TST|AGU|TCDF|TCE[-_]?CE|TCE[-_]?MG|TCE[-_]?PA|TCE[-_]?PR|TCM[-_]?PA)\b/i.test(s)) {
    return null;
  }
  const m1 = s.match(/^(?:SUMULA[-_]TCESP|TCE[-_]?SP[-_]SUMULA|SUMULA[-_]TCE[-_]?SP)[-_](\d{1,3})$/i);
  if (m1) return String(Number(m1[1]));
  const m2 = s.match(
    /\bS[UÚ]MULA[-_]?\s*(?:N[Oº°]\.?\s*)?(\d{1,3})\s*(?:DO\s*)?(?:TCE[-_]?SP|TCESP)\b/i
  );
  if (m2) return String(Number(m2[1]));
  const m3 = s.match(/\/sumulas\/[^/?#]*S(?:%C3%9A|[UÚ])MULA[^/?#\d]*(\d{1,3})\.pdf/i);
  if (m3) return String(Number(m3[1]));
  return null;
}

export function extractTceSpProcNumber(ref: string): string | null {
  const s = String(ref || "").trim();
  if (!s) return null;
  const fromQuery = s.match(/exibir\?[^#\s]*\bproc=(\d{1,7}\/\d{3}\/\d{2})/i);
  if (fromQuery) return fromQuery[1];
  const m3 = s.match(/(?:^|[^\d])(\d{1,7})\s*[./_-]\s*(\d{3})\s*[./_-]\s*(\d{2})(?:-\d+)?(?=$|[^\d])/);
  if (m3) return `${m3[1]}/${m3[2]}/${m3[3]}`;
  return null;
}

export function buildTceSpSumulaPdfUrl(baseUrl: string, num: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return `${cleanBase}/sites/default/files/sumulas/S%C3%9AMULA%20N%C2%BA%20${encodeURIComponent(num)}.pdf`;
}

const PT_MONTHS: Record<string, string> = {
  janeiro: "01",
  fevereiro: "02",
  marco: "03",
  abril: "04",
  maio: "05",
  junho: "06",
  julho: "07",
  agosto: "08",
  setembro: "09",
  outubro: "10",
  novembro: "11",
  dezembro: "12",
};

export function parsePortugueseFullDateToIso(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = raw.match(
    /(?:em\s+sess[ãa]o\s+de|s[ãa]o\s+paulo\s*,?\s*|julgado\s+em\s*)?(\d{1,2})[º°]?\s+de\s+([A-Za-zÀ-ÿ]+)\s+de\s+(\d{4})/i
  );
  if (!m) return undefined;
  const monthKey = m[2]!
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const mm = PT_MONTHS[monthKey];
  if (!mm) return undefined;
  const dd = m[1]!.padStart(2, "0");
  return `${m[3]}-${mm}-${dd}`;
}

export function normalizeBrDateToIso(raw?: string): string | undefined {
  if (!raw) return undefined;
  const iso = raw.match(/(?:^|[^\d])(\d{4})-(\d{2})-(\d{2})(?=$|[^\d])/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = raw.match(/(?:^|[^\d])(\d{2})\/(\d{2})\/(\d{4})(?=$|[^\d])/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return undefined;
}

export function detectTceSpColegiado(docType: string, text: string): {
  colegiado: string;
  especie: string;
} {
  const combined = `${docType} ${text.slice(0, 1400)}`.toUpperCase();
  if (/\bDESPACHO\b|DECIS[ÃA]O\s+SINGULAR|MONOCR[ÁA]TIC[AO]|SENTEN[ÇC]A\b/.test(docType.toUpperCase())) {
    return { colegiado: "Decisão Singular", especie: docType.trim() || "Despacho" };
  }
  if (/(?:1[ªA]|PRIMEIRA)\s*C[ÂA]MARA/.test(combined)) {
    return { colegiado: "1ª Câmara", especie: docType.trim() || "Acórdão" };
  }
  if (/(?:2[ªA]|SEGUNDA)\s*C[ÂA]MARA/.test(combined)) {
    return { colegiado: "2ª Câmara", especie: docType.trim() || "Acórdão" };
  }
  if (/TRIBUNAL\s+PLENO|\bPLEN[ÁA]RIO\b|\bPLENO\b/.test(combined)) {
    return { colegiado: "Tribunal Pleno", especie: docType.trim() || "Acórdão" };
  }
  if (/DECIS[ÃA]O\s+SINGULAR|MONOCR[ÁA]TIC[AO]/.test(combined)) {
    return { colegiado: "Decisão Singular", especie: docType.trim() || "Despacho" };
  }
  return { colegiado: "Tribunal Pleno", especie: docType.trim() || "Acórdão" };
}

function resolveUrlSafe(href: string, baseUrl: string): string {
  const decoded = decodeHtmlEntities(href).trim();
  try {
    return new URL(decoded, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`).toString();
  } catch {
    return decoded;
  }
}

function extractTdCells(trHtml: string): string[] {
  const cells: string[] = [];
  const tdRe = /<td\b[^>]*>([\s\S]*?)(?=<td\b|<\/tr>|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = tdRe.exec(trHtml)) !== null) {
    cells.push(m[1].replace(/<\/td>\s*$/i, ""));
  }
  return cells;
}

export function parseTceSpSearchHtml(
  html: string,
  baseUrl: string,
  limit: number
): TceSpParsedSearch {
  const hits: RawJurisSearchResult[] = [];
  const indexEntries: TceSpIndexEntry[] = [];
  const seenIds = new Set<string>();
  const flat = html.replace(/\r\n|\r|\n/g, " ");

  const rowStarts: number[] = [];
  const rowStartRe = /<tr\b[^>]*class=["'][^"']*borda-superior[^"']*["'][^>]*>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = rowStartRe.exec(flat)) !== null) {
    rowStarts.push(rm.index);
  }

  for (let i = 0; i < rowStarts.length && hits.length < limit; i++) {
    const start = rowStarts[i];
    const end = i + 1 < rowStarts.length ? rowStarts[i + 1] : flat.length;
    const block = flat.slice(start, end);
    const trEndIdx = block.search(/<\/tr>/i);
    const mainRow = trEndIdx >= 0 ? block.slice(0, trEndIdx + 5) : block;
    const tail = trEndIdx >= 0 ? block.slice(trEndIdx + 5) : "";

    const trechoMatch = tail.match(/<ul\b[^>]*class=["'][^"']*trechos-documento[^"']*["'][^>]*>[\s\S]*?<li\b[^>]*>([\s\S]*?)<\/li>/i);
    const trecho = trechoMatch ? cleanHtmlAndNormalize(trechoMatch[1]) : "";

    const sumulaHrefMatch = mainRow.match(
      /href=["']([^"']*\/sites\/default\/files\/sumulas\/[^"']+\.pdf)["']/i
    );
    const procHrefMatch = mainRow.match(/href=["']([^"']*exibir\?proc=(\d{1,7}\/\d{3}\/\d{2})[^"']*)["']/i);

    if (sumulaHrefMatch) {
      const pdfUrl = resolveUrlSafe(sumulaHrefMatch[1], baseUrl);
      let decodedUrl = pdfUrl;
      try {
        decodedUrl = decodeURIComponent(pdfUrl);
      } catch {}
      const numMatch =
        decodedUrl.match(/S[UÚ]MULA[^0-9]*(\d{1,3})\.pdf/i) ||
        trecho.match(/S[UÚ]MULA\s*(?:N[º°O]\.?\s*)?(\d{1,3})\b/i);
      if (!numMatch) continue;
      const num = String(Number(numMatch[1]));
      const id = `SUMULA-TCESP-${num}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const title = `Súmula nº ${num} do TCE-SP`;
      const summary = trecho || title;
      hits.push({
        id,
        court: "TCE-SP",
        colegiado: "Tribunal Pleno",
        numero: num,
        relator: "Tribunal Pleno",
        entidade: "NAO_INFORMADA",
        indexacao: "SÚMULA TCE-SP",
        tese: truncateCleanBoundary(summary, 420).text,
        dispositivo: truncateCleanBoundary(summary, 220).text,
        rawPayload: {
          especie: "Súmula",
          tipo: "SUMULA",
          title,
          pdfUrl,
          fonteOficialUrl: pdfUrl,
          trecho: summary,
        },
      });
      indexEntries.push({
        id,
        kind: "sumula",
        pdfUrl,
        title,
        trecho: summary,
        colegiado: "Tribunal Pleno",
      });
      continue;
    }

    if (procHrefMatch) {
      const procNum = procHrefMatch[2].trim();
      const exibirUrl = resolveUrlSafe(procHrefMatch[1], `${baseUrl.replace(/\/+$/, "")}/jurisprudencia/`);
      const id = `TCE-SP-TC-${procNum.replace(/\//g, "-")}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const cells = extractTdCells(mainRow).map((c) => cleanHtmlAndNormalize(c));
      const docType = cells[0] || "Acórdão";
      if (/\bBoletim\b/i.test(docType)) continue;
      const dataSessao = normalizeBrDateToIso(cells[2]);
      const materia = cells[5] || "";
      const objeto = cells[6] || "";
      const exercicioNum = cells[7] ? parseInt(cells[7], 10) : NaN;
      const ano = Number.isFinite(exercicioNum)
        ? exercicioNum
        : dataSessao
          ? parseInt(dataSessao.slice(0, 4), 10)
          : undefined;
      const { colegiado, especie } = detectTceSpColegiado(docType, trecho || objeto);
      const teseText = trecho || [objeto, materia].filter(Boolean).join(" — ") || `Processo ${procNum}`;

      hits.push({
        id,
        court: "TCE-SP",
        colegiado,
        numero: procNum,
        ...(ano !== undefined ? { ano } : {}),
        processo: procNum,
        ...(dataSessao ? { dataSessao } : {}),
        relator: "Conselheiro Relator",
        entidade: "NAO_INFORMADA",
        indexacao: [especie.toUpperCase(), materia, "TCE-SP"].filter(Boolean).join(" | "),
        tese: truncateCleanBoundary(teseText, 420).text,
        dispositivo: truncateCleanBoundary(trecho || objeto, 220).text,
        rawPayload: {
          especie,
          tipo: especie.toUpperCase(),
          procNum,
          exibirUrl,
          fonteOficialUrl: exibirUrl,
          ...(dataSessao ? { dataSessao } : {}),
          ...(materia ? { materia } : {}),
          ...(objeto ? { objeto } : {}),
          trecho,
        },
      });
      indexEntries.push({
        id,
        kind: "proc",
        procNum,
        exibirUrl,
        colegiado,
        ...(dataSessao ? { dataSessao } : {}),
        ...(materia ? { materia } : {}),
        ...(objeto ? { objeto } : {}),
        trecho,
      });
    }
  }

  return { hits, indexEntries };
}

export interface TceSpAcordaoPdfFields {
  colegiado?: string;
  especie?: string;
  dataSessao?: string;
  ano?: number;
  relator?: string;
  ementa?: string;
  assunto?: string;
  dispositivo?: string;
  quorum?: string;
}

export function parseTceSpAcordaoPdfFields(pdfText: string): TceSpAcordaoPdfFields {
  const cleaned = String(pdfText || "")
    .replace(/\r\n/g, "\n")
    .replace(/\|/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!cleaned) return {};

  const { colegiado, especie } = detectTceSpColegiado("Acórdão", cleaned);

  const sessaoMatch = cleaned.match(/em\s+sess[ãa]o\s+de\s+(\d{1,2}[º°]?\s+de\s+[A-Za-zÀ-ÿ]+\s+de\s+\d{4})/i);
  const spDateMatch = cleaned.match(/S[ãa]o\s+Paulo,\s*(\d{1,2}[º°]?\s+de\s+[A-Za-zÀ-ÿ]+\s+de\s+\d{4})/i);
  const dataSessao =
    parsePortugueseFullDateToIso(sessaoMatch?.[1]) ||
    parsePortugueseFullDateToIso(spDateMatch?.[1]) ||
    normalizeBrDateToIso(cleaned.match(/(\d{2}\/\d{2}\/\d{4})/)?.[1]);
  const ano = dataSessao ? Number(dataSessao.slice(0, 4)) : undefined;

  const relVotoMatch = cleaned.match(
    /pelo\s+voto\s+d[oa]\s+(?:Conselheir[oa]|Auditor(?:a)?)\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ\s]{3,60}?)\s*,\s*Relator/i
  );
  const relator = relVotoMatch?.[1]?.replace(/\s+/g, " ").trim();

  const assuntoMatch = cleaned.match(
    /\bAssunto\s*:\s*([\s\S]*?)(?=\n\s*(?:Procurador(?:a)?|Advogad[oa]|EMENTA\s*:|Vistos,\s*relatados))/i
  );
  const assunto = assuntoMatch ? cleanHtmlAndNormalize(assuntoMatch[1]!) : undefined;

  const ementaMatch = cleaned.match(
    /\bEMENTA\s*:\s*([\s\S]*?)(?=\n\s*(?:Vistos,\s*relatados|ACORD[AO]|Publique-se|GABINETE\s+DO\s+CONSELHEIRO|(?:\n\d+\s*\n)))/i
  );
  const ementa = ementaMatch
    ? cleanHtmlAndNormalize(ementaMatch[1]!.replace(/\n\s*\d+\s*$/gm, ""))
    : undefined;

  const acordaMatch = cleaned.match(
    /\b(ACORD[AO]M?\s+[\s\S]*?)(?=\n\s*(?:Publique-se|S[ãa]o\s+Paulo,|$))/i
  );
  const dispositivo = acordaMatch ? cleanHtmlAndNormalize(acordaMatch[1]!) : undefined;

  let quorum: string | undefined;
  if (/\bV\.U\.|\b(?:[àa]\s+)?unanimidade\b/i.test(cleaned)) {
    quorum = "Unânime";
  } else if (/por\s+maioria/i.test(cleaned)) {
    quorum = "Maioria";
  }

  return {
    colegiado,
    especie,
    ...(dataSessao ? { dataSessao } : {}),
    ...(ano !== undefined && Number.isFinite(ano) ? { ano } : {}),
    ...(relator ? { relator } : {}),
    ...(ementa ? { ementa } : {}),
    ...(assunto ? { assunto } : {}),
    ...(dispositivo ? { dispositivo } : {}),
    ...(quorum ? { quorum } : {}),
  };
}

export function parseTceSpProcessDetailsHtml(
  html: string,
  procNum: string,
  fonteOficialUrl: string
): Record<string, unknown> {
  const flat = html.replace(/\r\n|\r|\n/g, " ");
  const extractField = (labelRe: RegExp): string | undefined => {
    const m = flat.match(labelRe);
    const cleaned = m ? cleanHtmlAndNormalize(m[1]) : "";
    return cleaned || undefined;
  };

  const relator = extractField(/Relator:\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const materia = extractField(/Mat[ée]ria:\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const exercicioRaw = extractField(/Exerc[íi]cio:\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const objeto = extractField(/Objeto:\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const parte1 = extractField(/Parte\s*1:\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const parte2 = extractField(/Parte\s*2:\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const autuacaoRaw = extractField(/Autua[çc][ãa]o:\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const docRaw = extractField(/(?:Documento|Tipo|Esp[ée]cie):\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const orgaoRaw = extractField(/(?:[ÓO]rg[ãa]o(?:\s+Julgador)?|Colegiado|Sess[ãa]o):\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const dataRaw = extractField(/(?:Data(?:\s+da\s+Sess[ãa]o|\s+de\s+Publica[çc][ãa]o|\s+de\s+Autua[çc][ãa]o)?|Sess[ãa]o\s+de):\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);

  // Extrai links oficiais de PDF da tabela de documentos antes de sanitizar o HTML
  const pdfDocs: Array<{ pdfUrl: string; pubDate?: string; docType: string }> = [];
  const docRowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowM: RegExpExecArray | null;
  while ((rowM = docRowRe.exec(flat)) !== null) {
    const rowHtml = rowM[1] || "";
    const hrefMatch = rowHtml.match(/<a\b[^>]*href=["']([^"']*arqs_juri\/pdf\/[^"']+\.pdf[^"']*|[^"']+\.pdf[^"']*)["'][^>]*>/i);
    if (!hrefMatch) continue;
    const cells = extractTdCells(rowHtml).map((c) => cleanHtmlAndNormalize(c));
    const pubDate = normalizeBrDateToIso(cells[1] || rowHtml);
    const docType = cells[2] || "Acórdão";
    pdfDocs.push({
      pdfUrl: resolveUrlSafe(hrefMatch[1]!, fonteOficialUrl),
      ...(pubDate ? { pubDate } : {}),
      docType,
    });
  }
  const acordaoPdf = pdfDocs.find((d) => /ac[oó]rd[aã]o/i.test(d.docType)) || pdfDocs[0];
  const votoPdf = pdfDocs.find((d) => /relat[oó]rio|voto/i.test(d.docType));

  // Remove chrome, formulários e tabela de botões Download para evitar vazamento na Camada 5
  const htmlSanitized = html
    .replace(/<div\b[^>]*class=["'][^"']*navbar-form[^"']*["'][^>]*>[\s\S]*?<form\b[\s\S]*?<\/form>\s*<\/div>/gi, " ")
    .replace(/<form\b[\s\S]*?<\/form>/gi, " ")
    .replace(/<div\b[^>]*class=["'][^"']*alert-warning[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, " ")
    .replace(/<table\b[^>]*>[\s\S]*?Download\s+Arquivo[\s\S]*?<\/table>/gi, " ");
  const realText = cleanHtmlAndNormalize(htmlSanitized);
  const cleanBodyText = realText || [
    `Processo: ${procNum}`,
    autuacaoRaw ? `Autuação: ${autuacaoRaw}` : "",
    parte1 ? `Parte 1: ${parte1}` : "",
    parte2 ? `Parte 2: ${parte2}` : "",
    materia ? `Matéria: ${materia}` : "",
    exercicioRaw ? `Exercício: ${exercicioRaw}` : "",
    objeto ? `Objeto: ${objeto}` : "",
    relator ? `Relator: ${relator}` : "",
    acordaoPdf?.pubDate ? `Publicação (${acordaoPdf.docType}): ${acordaoPdf.pubDate}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const parsedAno = exercicioRaw ? parseInt(exercicioRaw, 10) : NaN;
  const ano = Number.isFinite(parsedAno) ? parsedAno : undefined;
  const dataSessao =
    normalizeBrDateToIso(dataRaw) ||
    parsePortugueseFullDateToIso(realText) ||
    normalizeBrDateToIso(realText.match(/(?:Sess[ãa]o\s+de|Julgado\s+em|Data:\s*)(\d{2}\/\d{2}\/\d{4})/i)?.[1]) ||
    acordaoPdf?.pubDate;
  const { colegiado, especie } = detectTceSpColegiado(
    [docRaw, orgaoRaw, acordaoPdf?.docType].filter(Boolean).join(" "),
    realText
  );

  return {
    tribunal: "TCE-SP",
    colegiado,
    especie,
    numero: procNum,
    ...(ano !== undefined ? { ano } : {}),
    processo: procNum,
    ...(relator ? { relator } : {}),
    ...(dataSessao ? { dataSessao } : {}),
    entidade: parte2 || "NAO_INFORMADA",
    indexacao: [especie, materia, "TCE-SP"].filter(Boolean),
    tese: objeto || truncateCleanBoundary(cleanBodyText, 500).text,
    ...(acordaoPdf?.pdfUrl ? { pdfUrl: acordaoPdf.pdfUrl } : {}),
    ...(votoPdf?.pdfUrl ? { votoPdfUrl: votoPdf.pdfUrl } : {}),
    ...(acordaoPdf?.pubDate ? { pubDate: acordaoPdf.pubDate } : {}),
    fonteOficialUrl,
    inteiroTeorTexto: cleanBodyText,
    rawText: cleanBodyText,
  };
}
