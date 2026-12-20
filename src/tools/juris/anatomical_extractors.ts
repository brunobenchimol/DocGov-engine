// ============================================================================
// Extratores Anatômicos Modulares (Camadas 3–6, Sanitização STF & AM. CURIAE.)
// docgov-engine — src/tools/juris/anatomical_extractors.ts (Spoke E1 / FIX-06 & FIX-08)
// ============================================================================

import type { TopicSectionSlice } from "./types.ts";
import { truncateCleanBoundary } from "./anatomical_markdown.ts";

/**
 * Remove rodapés repetitivos de assinatura digital, form-feeds e cabeçalhos
 * repetidos de página de PDFs/OCR do STF antes do fatiamento anatômico.
 */
export function sanitizeStfInteiroTeor(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\f+/g, "\n")
    .replace(
      /Documento\s+assinado\s+digitalmente\s+conforme\s+MP\s+n[º°o.]?\s*2\.200-2\/2001[\s\S]{0,450}?(?:c[óo]digo\s+[A-Za-z0-9-]+|autenticacao[^\n]*|ICP-Brasil\.?)[^\n]*/gi,
      ""
    )
    .replace(
      /^[ \t]*Documento\s+assinado\s+digitalmente\s+conforme\s+MP\s+n[º°o.]?\s*2\.200-2\/2001[^\n]*$/gim,
      ""
    )
    .replace(
      /^[ \t]*O\s+documento\s+pode\s+ser\s+acessado\s+no\s+endere[çc]o\s+eletr[ôo]nico[^\n]*$/gim,
      ""
    )
    .replace(
      /^[ \t]*Supremo\s+Tribunal\s+Federal[^\n]*Inteiro\s+Teor\s+do\s+Ac[óo]rd[ãa]o\s*[-–—]?\s*P[áa]gina\s+\d+\s+de\s+\d+[ \t]*$/gim,
      ""
    )
    .replace(
      /^[ \t]*Inteiro\s+Teor\s+do\s+Ac[óo]rd[ãa]o\s*[-–—]?\s*P[áa]gina\s+\d+\s+de\s+\d+[ \t]*$/gim,
      ""
    )
    .replace(/^[ \t]*Supremo\s+Tribunal\s+Federal[ \t]*$/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Remove blocos de AM. CURIAE. (e seus respectivos advogados/procuradores)
 * para evitar herança indevida de LEI_13303_ESTATAIS no STF.
 */
export function stripAmicusCuriaeBlocks(text: string): string {
  if (!text) return "";
  const lines = text.split(/\r?\n/);
  const keptLines: string[] = [];
  let skippingAmicus = false;

  const isPartyHeader =
    /^[ \t]*(?:REQTE|REQDO|RECTE|RECDO|AGTE|AGDO|EMBTE|EMBDO|IMPTE|IMPDO|INTDO|COATOR|RELATOR|EMENTA|AC[ÓO]RD[ÃA]O|R\s*E\s*L\s*A\s*T\s*[ÓO]\s*R\s*I\s*O|V\s*O\s*T\s*O)\b/i;
  const isAmicusStart = /^[ \t]*AM\.\s*CURIAE\.?/i;
  const isSubRep = /^[ \t]*(?:ADV\.|PROC\.)\s*\(?A\/S\)?/i;

  for (const line of lines) {
    if (isAmicusStart.test(line)) {
      skippingAmicus = true;
      continue;
    }
    if (skippingAmicus) {
      if (isSubRep.test(line)) continue;
      if (line.trim() === "" || isPartyHeader.test(line)) {
        skippingAmicus = false;
      } else {
        continue;
      }
    }
    // Também remove segmentos inline separados por ";" (ex.: "RECTE.: X; AM. CURIAE.: Y; INTDO.: Z")
    const cleanedInline = line
      .replace(
        /(?:;\s*|\b)AM\.\s*CURIAE\.?[^;\n]*(?:;\s*(?:ADV\.|PROC\.)[^;\n]*)*/gi,
        ""
      )
      .replace(/^[ \t]*;[ \t]*/, "")
      .trimEnd();
    if (cleanedInline.trim().length > 0 || line.trim() === "") {
      keptLines.push(cleanedInline);
    }
  }
  return keptLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Divide texto em tópicos apenas quando a linha for um cabeçalho nominal curto
 * (<= 80 chars, sem pontuação de frase completa).
 */
export function splitIntoTopicSlicesSafe(text: string): TopicSectionSlice[] {
  if (!text) return [];
  const lines = text.split("\n");
  const slices: TopicSectionSlice[] = [];
  let currentTitle = "Visão Geral";
  let currentBuffer: string[] = [];

  const topicHeaderRegex = /^(?:[IVXLCDM]{1,6}|[0-9]{1,2}(?:\.[0-9]{1,2})?)\s*[-–.]\s+(.+)$/i;

  for (const line of lines) {
    const trimmed = line.trim();
    const match = trimmed.match(topicHeaderRegex);
    const body = match ? match[1].trim() : "";
    const isShortNominalHeading =
      Boolean(match) &&
      trimmed.length <= 80 &&
      body.length >= 2 &&
      !/[.,;!?]$/.test(trimmed) &&
      !/;\s/.test(body) &&
      !/\.\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(body);

    if (isShortNominalHeading) {
      if (currentBuffer.length > 0) {
        slices.push({
          title: currentTitle,
          rawText: currentBuffer.join("\n").trim(),
        });
        currentBuffer = [];
      }
      currentTitle = trimmed;
    } else {
      currentBuffer.push(line);
    }
  }

  if (currentBuffer.length > 0) {
    slices.push({
      title: currentTitle,
      rawText: currentBuffer.join("\n").trim(),
    });
  }

  return slices;
}

const RELATORIO_START_RE =
  /(?:^|\n)[ \t]*(?:R[ \t]*E[ \t]*L[ \t]*A[ \t]*T[ \t]*[ÓO][ \t]*R[ \t]*I[ \t]*O|RELAT[ÓO]RIO)[ \t]*(?::[ \t]*(?![/\\])|(?=\n|$))/gim;

const VOTO_START_RE =
  /(?:^|\n)[ \t]*(?:V[ \t]*O[ \t]*T[ \t]*O(?:[ \t]*[-–][ \t]*(?:VISTA|VOGAL|CONDUTOR))?|FUNDAMENTA[ÇC][ÃA]O|I[ \t]*[-–][ \t]*CONHECIMENTO)[ \t]*(?::[ \t]*(?![/\\])|(?=\n|$))/gim;

const RELATORIO_END_RE =
  /(?:^|\n)[ \t]*(?:V[ \t]*O[ \t]*T[ \t]*O(?:[ \t]*[-–][ \t]*(?:VISTA|VOGAL|CONDUTOR))?[ \t]*(?::|\n|$)|A[ \t]*C[ \t]*[ÓO][ \t]*R[ \t]*D[ \t]*[ÃA][ \t]*O[ \t]*(?:Nº|:|\n|$)|AC[ÓO]RD[ÃA]O[ \t]*(?:Nº|:|\n|$)|EXTRATO[ \t]+DE[ \t]+ATA\b)/im;

const VOTO_END_RE =
  /(?:^|\n)[ \t]*(?:ISTO[ \t]+POSTO\b|ACORDAM\b|DECIDE\b|EXTRATO[ \t]+DE[ \t]+ATA\b|(?:A[ \t]*C[ \t]*[ÓO][ \t]*R[ \t]*D[ \t]*[ÃA][ \t]*O|AC[ÓO]RD[ÃA]O)[ \t]*(?:Nº|:|\n|$))/im;

/**
 * Extrai Camada 3 (Relatório) exigindo cabeçalho isolado em início de linha
 * e ignorando folha de rosto ("Vistos, relatados...", "Inteiro Teor do", "relatório/").
 */
export function extractRelatorioFromText(rawText: string): string {
  if (!rawText) return "";
  RELATORIO_START_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = RELATORIO_START_RE.exec(rawText)) !== null) {
    const startIdx = m.index + (m[0].startsWith("\n") ? 1 : 0);
    const afterHeader = rawText.slice(m.index + m[0].length);
    if (/^[ \t]*\//.test(afterHeader)) continue;
    const endMatch = afterHeader.match(RELATORIO_END_RE);
    const body = endMatch ? afterHeader.slice(0, endMatch.index) : afterHeader;
    return rawText.slice(startIdx, m.index + m[0].length + body.length).trim();
  }
  return "";
}

/**
 * Extrai Camada 4 (Voto / Ratio Decidendi) exigindo cabeçalho isolado em início de linha.
 */
export function extractVotoFromText(rawText: string): string {
  if (!rawText) return "";
  VOTO_START_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = VOTO_START_RE.exec(rawText)) !== null) {
    const startIdx = m.index + (m[0].startsWith("\n") ? 1 : 0);
    const afterHeader = rawText.slice(m.index + m[0].length);
    if (/^[ \t]*\//.test(afterHeader)) continue;
    const endMatch = afterHeader.match(VOTO_END_RE);
    const body = endMatch ? afterHeader.slice(0, endMatch.index) : afterHeader;
    return rawText.slice(startIdx, m.index + m[0].length + body.length).trim();
  }
  return "";
}

const TCU_INLINE_REF_PREFIX_RE =
  /(?:(?:sub)?itens?|(?:sub)?item|decreto(?:\s+n[º°o.]?)?|lei(?:\s+n[º°o.]?)?|art\.?|artigo|inc\.?|inciso|al[íi]nea|par[áa]grafo|§)\s*$/i;

/**
 * Divide comandos 9.x exclusivamente no TCU com ancoragem estrita e proteção contra
 * datas (6.9.2024), normas (Decreto 9.507/2018, Lei 9.188/2017) e referências inline.
 */
export function splitTcuOperativeItems(acordaoRaw: string): string[] {
  if (!acordaoRaw) return [];
  const re = /(?:(?:^|\n)[ \t]*|[.;:][ \t]+)(9\.\d{1,2}(?:\.\d{1,2})*\.?)(?=[ \t]+)/g;
  const starts: number[] = [];
  let m: RegExpExecArray | null;

  while ((m = re.exec(acordaoRaw)) !== null) {
    const code = m[1];
    const codeStart = m.index + m[0].length - code.length;
    const lineStart = acordaoRaw.lastIndexOf("\n", codeStart - 1) + 1;
    const beforeSameLine = acordaoRaw.slice(lineStart, codeStart);
    const afterCode = acordaoRaw.slice(codeStart + code.length, codeStart + code.length + 40);

    if (TCU_INLINE_REF_PREFIX_RE.test(beforeSameLine)) continue;
    if (/^\s*\/\d{4}/.test(afterCode)) continue;
    if (/^\s+(?:desta\s+delibera[çc][aã]o|do\s+ac[óo]rd[ãa]o|deste\s+ac[óo]rd[ãa]o)\b/i.test(afterCode)) {
      continue;
    }
    starts.push(codeStart);
  }

  if (starts.length === 0) return [];
  const out: string[] = [];
  for (let i = 0; i < starts.length; i++) {
    const seg = acordaoRaw
      .slice(starts[i], i + 1 < starts.length ? starts[i + 1] : acordaoRaw.length)
      .replace(/[ \t]*[;][ \t]*$/, "")
      .trim();
    if (seg) out.push(seg);
  }
  return out;
}

/**
 * Extrai Camada 5 (Dispositivo) respeitando especificidades de TCU, TCE-CE e demais cortes.
 */
export function extractOperativeCommands(params: {
  court: string;
  acordaoRaw: string;
  rawDispositivo: string;
  rawText: string;
  enunciadoTese: string;
  normalize: (s: string) => string;
  isSumula?: boolean;
}): string[] {
  const { court, acordaoRaw, rawDispositivo, rawText, enunciadoTese, normalize, isSumula } = params;
  const courtUpper = court.toUpperCase();

  if (courtUpper === "TCU") {
    const tcuItems = splitTcuOperativeItems(acordaoRaw);
    if (tcuItems.length > 0) return tcuItems;
  }

  if (courtUpper === "TCE-CE") {
    const src = acordaoRaw || rawText;
    const tceMatch = src.match(/(?:^|\n)[ \t]*((?:ACORDAM|DECIDE|RESOLVE)\b[\s\S]*)/i);
    if (tceMatch) {
      const cleaned = normalize(
        tceMatch[1].replace(/\n[ \t]*(?:Fortaleza|Sala\s+das\s+Sess[õo]es|Publique-se)[\s\S]*$/i, "")
      );
      if (cleaned) return [cleaned];
    }
  }

  if (/ACORDAM/i.test(acordaoRaw)) {
    const acordamMatch = acordaoRaw.match(
      /ACORDAM[\s\S]*?(?=(?:Bras[íi]lia|Firmado|\n\s*Ministr[oa]|$))/i
    );
    return [truncateCleanBoundary(acordamMatch ? acordamMatch[0].trim() : acordaoRaw, 800).text];
  }
  if (rawDispositivo) {
    return [normalize(rawDispositivo)];
  }
  if (acordaoRaw.length > 0) {
    return [truncateCleanBoundary(acordaoRaw, 800).text];
  }
  if (isSumula) {
    return ["Enunciado normativo consolidado na Camada 2B."];
  }
  return [truncateCleanBoundary(enunciadoTese, 800).text];
}

export const DOSSIER_MAX_OPERATIVE_ITEMS = 8;
export const DOSSIER_MAX_OPERATIVE_CHARS = 1800;
export const DOSSIER_MAX_QUORUM_CHARS = 350;

/**
 * Aplica cap determinístico em itens da Camada 5A (máx. 8 itens 9.x e <= 1800 chars).
 */
export function capOperativeCommandsForDossier(
  items: string[],
  maxItems: number = DOSSIER_MAX_OPERATIVE_ITEMS,
  maxChars: number = DOSSIER_MAX_OPERATIVE_CHARS
): { items: string[]; truncated: boolean; shownChars: number; totalChars: number } {
  const clean = items.map((s) => (s || "").trim()).filter(Boolean);
  const totalChars = clean.reduce((acc, s) => acc + s.length, 0);
  const selected: string[] = [];
  let usedChars = 0;
  let truncated = clean.length > maxItems;

  for (let i = 0; i < Math.min(clean.length, maxItems); i++) {
    const item = clean[i];
    const remaining = maxChars - usedChars;
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    if (item.length <= remaining) {
      selected.push(item);
      usedChars += item.length;
    } else if (selected.length === 0 || remaining >= 80) {
      const cut = truncateCleanBoundary(item, remaining);
      if (cut.text) {
        selected.push(cut.text);
        usedChars += cut.text.length;
      }
      truncated = true;
      break;
    } else {
      truncated = true;
      break;
    }
  }

  return { items: selected, truncated, shownChars: usedChars, totalChars };
}

/**
 * Aplica cap determinístico na Camada 6A (Quórum & Fecho <= 350 chars).
 */
export function capClosingQuorumText(
  raw: string,
  maxChars: number = DOSSIER_MAX_QUORUM_CHARS
): string {
  const cut = truncateCleanBoundary(raw || "", maxChars);
  return cut.text;
}

/**
 * Extrai Camada 6 (Quórum & Votação) para cortes não-AGU detectando maioria/vencidos,
 * unanimidade e nominatas antes de cair em NAO_INFORMADO.
 */
export function extractClosingQuorumNonAgu(params: {
  obj: Record<string, any>;
  acordaoRaw: string;
  rawText: string;
  normalize: (s: string) => string;
}): { quorum: string; baseVotos: string } {
  const { obj, acordaoRaw, rawText, normalize } = params;
  const explicitQuorum = obj.QUORUM || obj.quorum;
  const ataTail = rawText.length > 2500 ? rawText.slice(-2500) : rawText;
  const corpus = normalize(
    [
      explicitQuorum || "",
      obj.decisao_texto || "",
      obj.acordao_ata || "",
      acordaoRaw || "",
      ataTail,
    ]
      .filter(Boolean)
      .join("\n")
  );

  const nominataMatch = corpus.match(
    /((?:Participaram\s+da\s+vota[çc][ãa]o\s*:|Votaram\s+os\s+(?:Conselheiros|Ministros|Desembargadores)[^:\n]*:?)\s*[^\n]{3,350})/i
  );
  const nominata = nominataMatch ? nominataMatch[1].trim() : "";

  const isMaioria =
    /(?:^|[^A-Za-zÀ-ÿ])(?:por\s+maioria|maioria\s+de\s+votos|vencid[oa]s?)(?:$|[^A-Za-zÀ-ÿ])/i.test(
      corpus
    );
  const isUnanime =
    /(?:^|[^A-Za-zÀ-ÿ])(?:por\s+unanimidade|[àa]\s+unanimidade|un[âa]nime)(?:$|[^A-Za-zÀ-ÿ])/i.test(
      corpus
    );

  if (explicitQuorum) {
    const qClean = normalize(String(explicitQuorum));
    const baseVotos = nominata
      ? capClosingQuorumText(nominata)
      : isMaioria
      ? "Votação por maioria do colegiado"
      : isUnanime
      ? "Votação unânime dos membros do colegiado"
      : "NAO_INFORMADO";
    return { quorum: capClosingQuorumText(qClean), baseVotos };
  }

  if (isMaioria) {
    const vencidoMatch = corpus.match(/(vencid[oa]s?[^.\n;]{0,220})/i);
    const parts = [
      "Decisão por maioria",
      vencidoMatch ? vencidoMatch[1].trim() : "",
      nominata,
    ].filter(Boolean);
    return { quorum: "Maioria", baseVotos: capClosingQuorumText(parts.join(" | ")) };
  }

  if (isUnanime) {
    return {
      quorum: "Unânime",
      baseVotos: nominata ? capClosingQuorumText(nominata) : "Votação unânime dos membros do colegiado",
    };
  }

  if (nominata) {
    return {
      quorum: "Colegiado (votação nominal registrada)",
      baseVotos: capClosingQuorumText(nominata),
    };
  }

  return { quorum: "NAO_INFORMADO", baseVotos: "NAO_INFORMADO" };
}
