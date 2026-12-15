// ============================================================================
// Parser Puro — TCE-SP (HTML Pesquisar Súmulas/Acórdãos + Exibir Processo)
// docgov-engine v1.7.16 — src/tools/juris/providers/tce_sp_parser.ts
// ============================================================================

import type { RawJurisSearchResult } from "../types.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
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
  if (/TRIBUNAL\s+PLENO|\bPLENO\b|\bPLEN[ÁA]RIO\b/.test(combined)) {
    return { colegiado: "Tribunal Pleno", especie: docType.trim() || "Acórdão" };
  }
  if (/\bDESPACHO\b|DECIS[ÃA]O\s+SINGULAR|MONOCR[ÁA]TIC[AO]/.test(combined)) {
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
        tese: summary.slice(0, 420),
        dispositivo: summary.slice(0, 220),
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
        tese: teseText.slice(0, 420),
        dispositivo: (trecho || objeto).slice(0, 220),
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
  const docRaw = extractField(/(?:Documento|Tipo|Esp[ée]cie):\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const orgaoRaw = extractField(/(?:[ÓO]rg[ãa]o(?:\s+Julgador)?|Colegiado|Sess[ãa]o):\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
  const dataRaw = extractField(/(?:Data(?:\s+da\s+Sess[ãa]o|\s+de\s+Publica[çc][ãa]o|\s+de\s+Autua[çc][ãa]o)?|Sess[ãa]o\s+de):\s*<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>/i);

  const realText = cleanHtmlAndNormalize(html);
  const parsedAno = exercicioRaw ? parseInt(exercicioRaw, 10) : NaN;
  const ano = Number.isFinite(parsedAno) ? parsedAno : undefined;
  const dataSessao =
    normalizeBrDateToIso(dataRaw) ||
    normalizeBrDateToIso(realText.match(/(?:Sess[ãa]o\s+de|Julgado\s+em|Data:\s*)(\d{2}\/\d{2}\/\d{4})/i)?.[1]);
  const { colegiado, especie } = detectTceSpColegiado(
    [docRaw, orgaoRaw].filter(Boolean).join(" "),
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
    entidade: "NAO_INFORMADA",
    indexacao: [especie, materia, "TCE-SP"].filter(Boolean),
    tese: objeto || realText.slice(0, 500),
    fonteOficialUrl,
    inteiroTeorTexto: realText,
    rawText: realText,
  };
}
