// ============================================================================
// Parser Puro — TCE-PA (Joomla 4/5 com_finder + F5 Shape Guard + Artigos)
// docgov-engine v1.7.16 — src/tools/juris/providers/tce_pa_parser.ts
// ============================================================================

import { createHash } from "node:crypto";
import type { RawJurisSearchResult } from "../types.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { decodeHtmlEntities } from "../html_entities.ts";

export interface TcePaIndexEntry {
  id: string;
  url: string;
  title: string;
  date?: string;
  isNews: boolean;
  especie?: string;
  numero?: string;
  ano?: number;
  description?: string;
}

export interface TcePaParsedSearch {
  hits: RawJurisSearchResult[];
  indexEntries: TcePaIndexEntry[];
}

export interface TcePaStructuredId {
  especie: "ACORDAO" | "RESOLUCAO" | "SUMULA" | "PREJULGADO" | "CONSULTA" | "ATO";
  numero: string;
  ano?: string;
}

const NEWS_URL_RE = /\/(?:comunicacao\/noticias|noticias|ascom)\//i;

export function isTcePaNewsUrl(url: string): boolean {
  return NEWS_URL_RE.test(url);
}

export function isAllowedTcePaUrl(candidateUrl: string, baseUrl: string): boolean {
  try {
    const parsed = new URL(candidateUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    const baseHost = new URL(baseUrl).hostname.toLowerCase();
    return host === baseHost || host === "tcepa.tc.br" || host.endsWith(".tcepa.tc.br");
  } catch {
    return false;
  }
}

export function isTcePaF5ShapeBlocked(html: string, mode: "search" | "fetch"): boolean {
  const hasTspd =
    /\/TSPD\//i.test(html) ||
    /TSPD_101/i.test(html) ||
    /Please enable JavaScript to view the page content/i.test(html);
  if (!hasTspd) return false;

  if (mode === "search") {
    const hasSearchMarkup =
      /id=["']search-result-list["']/i.test(html) ||
      /class=["'][^"']*result__item/i.test(html) ||
      /com-finder/i.test(html) ||
      /Nenhum resultado encontrado/i.test(html);
    return !hasSearchMarkup;
  }

  const hasArticleMarkup =
    /<article\b/i.test(html) ||
    /com-content-article/i.test(html) ||
    /<main\b[^>]*>[\s\S]{180,}<\/main>/i.test(html);
  if (hasArticleMarkup) return false;
  const cleaned = cleanHtmlAndNormalize(html);
  return cleaned.length < 160;
}

export function normalizeTcePaDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  const iso = raw.match(/(?:^|[^\d])(\d{4})-(\d{2})-(\d{2})(?=$|[^\d])/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = raw.match(/(?:^|[^\d])(\d{2})\/(\d{2})\/(\d{4})(?=$|[^\d])/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const months: Record<string, string> = {
    janeiro: "01",
    fevereiro: "02",
    marco: "03",
    março: "03",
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
  const pt = raw
    .toLowerCase()
    .match(/\b(\d{1,2})\s+(?:de\s+)?(janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+(?:de\s+)?(\d{4})\b/i);
  if (pt) {
    const month = months[pt[2].toLowerCase()];
    if (month) return `${pt[3]}-${month}-${pt[1].padStart(2, "0")}`;
  }
  return undefined;
}

export function resolveTcePaResultUrl(rawHref: string, baseUrl: string): string {
  const decoded = decodeHtmlEntities(rawHref).trim();
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const u = new URL(decoded, base);
  u.searchParams.delete("highlight");
  return u.toString();
}

export function parseTcePaStructuredId(ref: string): TcePaStructuredId | null {
  const clean = String(ref || "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const m = clean.match(
    /^TCE[-_\s]?PA[-_\s]+(ACORDAO|RESOLUCAO|SUMULA|PREJULGADO|CONSULTA|ATO)[-_.\s]+(\d{1,7})(?:[-_/](\d{4}))?$/
  );
  if (!m) return null;
  return {
    especie: m[1] as TcePaStructuredId["especie"],
    numero: m[2].replace(/^0+(?=\d)/, ""),
    ...(m[3] ? { ano: m[3] } : {}),
  };
}

function detectOfficialActFromTitle(
  title: string,
  isNews: boolean
): {
  idPrefix?: TcePaStructuredId["especie"];
  especie?: string;
  numero?: string;
  ano?: number;
} {
  if (isNews) return {};
  const patterns: Array<{
    re: RegExp;
    idPrefix: TcePaStructuredId["especie"];
    especie: string;
  }> = [
    { re: /\bAC[ÓO]RD[ÃA]O\s*(?:N[º°O]\.?\s*)?([\d.]{1,8})(?:\s*\/\s*(\d{4}))?/i, idPrefix: "ACORDAO", especie: "Acórdão" },
    { re: /\bRESOLU[ÇC][ÃA]O\s*(?:N[º°O]\.?\s*)?([\d.]{1,8})(?:\s*\/\s*(\d{4}))?/i, idPrefix: "RESOLUCAO", especie: "Resolução" },
    { re: /\bS[ÚU]MULA\s*(?:N[º°O]\.?\s*)?([\d.]{1,4})(?:\s*\/\s*(\d{4}))?/i, idPrefix: "SUMULA", especie: "Súmula" },
    { re: /\bPREJULGADO\s*(?:N[º°O]\.?\s*)?([\d.]{1,5})(?:\s*\/\s*(\d{4}))?/i, idPrefix: "PREJULGADO", especie: "Prejulgado" },
    { re: /\bCONSULTA\s*(?:N[º°O]\.?\s*)?([\d.]{1,8})(?:\s*\/\s*(\d{4}))?/i, idPrefix: "CONSULTA", especie: "Consulta" },
    { re: /\bATO\s+NORMATIVO\s*(?:N[º°O]\.?\s*)?([\d.]{1,6})(?:\s*\/\s*(\d{4}))?/i, idPrefix: "ATO", especie: "Ato Normativo" },
  ];

  for (const p of patterns) {
    const m = title.match(p.re);
    if (!m) continue;
    const numero = m[1].replace(/\./g, "").replace(/^0+(?=\d)/, "");
    const ano = m[2] ? parseInt(m[2], 10) : undefined;
    return { idPrefix: p.idPrefix, especie: p.especie, numero, ...(ano ? { ano } : {}) };
  }
  return {};
}

function buildDeterministicDocSlug(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const segments = u.pathname
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    const lastSeg = segments[segments.length - 1] || u.searchParams.get("id") || "";
    const slug = lastSeg
      .replace(/\.pdf$/i, "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toUpperCase()
      .slice(0, 36);
    if (slug.length >= 4) return slug;
  } catch {}
  return createHash("sha256").update(urlStr).digest("hex").slice(0, 10).toUpperCase();
}

export function matchesStructuredTcePaTitle(title: string, target: TcePaStructuredId): boolean {
  const norm = title
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const especiePattern =
    target.especie === "ATO" ? /\bATO\s+NORMATIVO\b/ : new RegExp(`\\b${target.especie}\\b`);
  if (!especiePattern.test(norm)) return false;

  const digits = norm.replace(/\./g, "");
  const numRe = new RegExp(`\\b0*${target.numero}\\b`);
  if (!numRe.test(digits)) return false;
  if (target.ano && !new RegExp(`\\b${target.ano}\\b`).test(digits)) return false;
  return true;
}

function detectTcePaColegiado(text: string, especie?: string): string {
  const upper = text.toUpperCase();
  if (/(?:1[ªA]|PRIMEIRA)\s*C[ÂA]MARA/.test(upper)) return "1ª Câmara";
  if (/(?:2[ªA]|SEGUNDA)\s*C[ÂA]MARA/.test(upper)) return "2ª Câmara";
  if (/TRIBUNAL\s+PLENO|\bPLENO\b|\bPLEN[ÁA]RIO\b/.test(upper)) return "Tribunal Pleno";
  if (especie && /^(?:Súmula|Prejulgado|Consulta|Resolução|Ato Normativo)$/i.test(especie)) {
    return "Tribunal Pleno";
  }
  if (especie === "Acórdão") return "Tribunal Pleno";
  return "NAO_INFORMADO";
}

export function parseTcePaComFinderHtml(
  html: string,
  baseUrl: string,
  limit: number
): TcePaParsedSearch {
  const hits: RawJurisSearchResult[] = [];
  const indexEntries: TcePaIndexEntry[] = [];
  const seenIds = new Set<string>();

  const listMatch = html.match(/<ul\b[^>]*id=["']search-result-list["'][^>]*>([\s\S]*?)<\/ul>/i);
  const scope = listMatch ? listMatch[1] : html;
  const itemRe = /<li\b[^>]*class=["'][^"']*result__item[^"']*["'][^>]*>([\s\S]*?)<\/li>/gi;

  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(scope)) !== null && hits.length < limit) {
    const li = m[1];
    const linkMatch =
      li.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*result__title-link[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
      li.match(/<a\b[^>]*class=["'][^"']*result__title-link[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;

    let resolvedUrl: string;
    try {
      resolvedUrl = resolveTcePaResultUrl(linkMatch[1], baseUrl);
    } catch {
      continue;
    }

    const innerLink = linkMatch[2];
    const titleSpan = innerLink.match(/<span\b[^>]*class=["'][^"']*result__title-text[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const title = cleanHtmlAndNormalize(
      titleSpan ? titleSpan[1] : innerLink.replace(/<cite\b[\s\S]*?<\/cite>/gi, "")
    );
    if (!title) continue;

    const timeMatch = li.match(/<time\b[^>]*class=["'][^"']*result__date[^"']*["'][^>]*>([\s\S]*?)<\/time>/i);
    const datetimeAttr = timeMatch?.[0].match(/datetime=["']([^"']+)["']/i)?.[1];
    const date = normalizeTcePaDate(datetimeAttr || (timeMatch ? cleanHtmlAndNormalize(timeMatch[1]) : undefined));

    const descMatch = li.match(/<p\b[^>]*class=["'][^"']*result__description[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
    const description = descMatch
      ? cleanHtmlAndNormalize(descMatch[1].replace(/<time\b[\s\S]*?<\/time>/gi, " "))
      : "";

    const isNews = isTcePaNewsUrl(resolvedUrl);
    const act = detectOfficialActFromTitle(title, isNews);
    const id =
      act.idPrefix && act.numero
        ? `TCE-PA-${act.idPrefix}-${act.numero}${act.ano ? `-${act.ano}` : ""}`
        : `TCE-PA-DOC-${buildDeterministicDocSlug(resolvedUrl)}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const ano = act.ano ?? (date ? parseInt(date.slice(0, 4), 10) : undefined);
    const colegiado = isNews ? "NAO_INFORMADO" : detectTcePaColegiado(`${title} ${description}`, act.especie);
    const indexacao = isNews
      ? "NOTÍCIA PORTAL TCE-PA"
      : act.especie
        ? `${act.especie.toUpperCase()} TCE-PA`
        : "PORTAL TCE-PA";

    hits.push({
      id,
      court: "TCE-PA",
      colegiado,
      numero: act.numero || id,
      ...(ano !== undefined ? { ano } : {}),
      processo: resolvedUrl,
      ...(date ? { dataSessao: date } : {}),
      relator: "TCE-PA",
      entidade: "NAO_INFORMADA",
      indexacao,
      tese: `${title}${description ? ` — ${description}` : ""}`.slice(0, 420),
      dispositivo: (description || title).slice(0, 220),
      rawPayload: {
        title,
        url: resolvedUrl,
        fonteOficialUrl: resolvedUrl,
        is_news: isNews,
        kind: isNews ? "noticia" : act.especie ? act.especie.toLowerCase() : "documento",
        ...(act.especie ? { especie: act.especie } : {}),
        ...(date ? { dataSessao: date } : {}),
        description,
      },
    });
    indexEntries.push({
      id,
      url: resolvedUrl,
      title,
      ...(date ? { date } : {}),
      isNews,
      ...(act.especie ? { especie: act.especie } : {}),
      ...(act.numero ? { numero: act.numero } : {}),
      ...(ano !== undefined ? { ano } : {}),
      description,
    });
  }

  return { hits, indexEntries };
}

export function parseTcePaArticleHtml(
  html: string,
  targetUrl: string,
  baseUrl: string
): {
  title: string;
  bodyText: string;
  date?: string;
  embeddedPdfUrl?: string;
} {
  const titleMatch =
    html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? cleanHtmlAndNormalize(titleMatch[1]) : "";

  const articleMatch =
    html.match(/<div\b[^>]*class=["'][^"']*com-content-article__body[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const contentScope = articleMatch ? articleMatch[1] : html;

  const timeMatch = html.match(/<time\b[^>]*datetime=["']([^"']+)["'][^>]*>/i);
  const date = normalizeTcePaDate(timeMatch?.[1]);

  let embeddedPdfUrl: string | undefined;
  const pdfLinkRe = /href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pdfLinkRe.exec(contentScope)) !== null) {
    try {
      const candidate = new URL(decodeHtmlEntities(pm[1]).trim(), targetUrl).toString();
      if (isAllowedTcePaUrl(candidate, baseUrl)) {
        embeddedPdfUrl = candidate;
        break;
      }
    } catch {}
  }

  const bodyText = cleanHtmlAndNormalize(contentScope);
  return { title, bodyText, ...(date ? { date } : {}), ...(embeddedPdfUrl ? { embeddedPdfUrl } : {}) };
}
