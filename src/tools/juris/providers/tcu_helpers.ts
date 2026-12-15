// ============================================================================
// Helpers Puros do Provedor TCU (Normalização de Datas, HTML e Mapeamento)
// docgov-engine — src/tools/juris/providers/tcu_helpers.ts
// ============================================================================

import type { RawJurisSearchResult } from "../types.ts";
import { cleanHtmlAndNormalize } from "../anatomical_slicer.ts";
import { parseReliableYearValue } from "../precedent_triage_core.ts";

export function stripHtmlTags(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeLeadingZeros(num: string): string {
  return num.trim().replace(/^0+(?=\d)/, "");
}

export function normalizeTcuDate(raw: unknown): string | undefined {
  const cleaned = stripHtmlTags(raw);
  if (!cleaned) return undefined;
  const iso = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (br) {
    return `${br[3]}-${br[2]!.padStart(2, "0")}-${br[1]!.padStart(2, "0")}`;
  }
  return cleaned;
}

export function parseSumulaRef(
  idOrRef: string
): { isSumula: boolean; key?: string; numero?: string } {
  const clean = idOrRef.trim();
  if (/^SUMULA-EJURIS-/i.test(clean)) {
    return { isSumula: true, key: clean.toUpperCase() };
  }
  const m =
    clean.match(
      /(?:SUMULA[-_\s]?TCU[-_\s]?|S[ÚU]MULA\s+(?:TCU\s+)?(?:N[º°O.]?\s*)?)0*(\d{1,4})\b/i
    ) ||
    clean.match(/S[ÚU]MULA\s+(?:N[º°O.]?\s*)?0*(\d{1,4})\s*[-/\s]*TCU\b/i);
  if (m) {
    return { isSumula: true, numero: normalizeLeadingZeros(m[1]!) };
  }
  return { isSumula: false };
}

export function enrichSumulaFetchDoc(doc: any): any {
  const cab = cleanHtmlAndNormalize(doc.CABECALHO || doc.ENUNCIADO || doc.enunciado || "");
  const excerto = cleanHtmlAndNormalize(doc.EXCERTO || "");
  const paradigma = stripHtmlTags(
    doc.ACORDAO || doc.PARADIGMA || doc.PRECEDENTES || doc.REFERENCIA || ""
  );
  const vigenteFlag =
    doc.VIGENTE !== undefined ? String(doc.VIGENTE).toLowerCase() !== "false" : true;
  const numeroClean = normalizeLeadingZeros(stripHtmlTags(doc.NUMERO || doc.numero || "")) || "S/N";
  const votoParts = [
    excerto,
    paradigma && !excerto.includes(paradigma) ? `Acórdão Paradigma: ${paradigma}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const cleanIndexacao = [
    stripHtmlTags(doc.INDEXACAO || doc.indexacao || ""),
    stripHtmlTags([doc.AREA, doc.TEMA, doc.SUBTEMA].filter(Boolean).join(" / ")),
  ]
    .filter(Boolean)
    .join(" / ");
  const dataSessao = normalizeTcuDate(
    doc.DATASESSAO || doc.DATASESSAOFORMATADA || doc.dataSessao
  );
  return {
    ...doc,
    tribunal: "TCU",
    colegiado: stripHtmlTags(doc.COLEGIADO || doc.colegiado || "") || "Plenário",
    numero: numeroClean,
    ano: parseReliableYearValue(
      doc.ANOAPROVACAO ?? stripHtmlTags(doc.DATASESSAOFORMATADA || doc.DATASESSAO || "")
    ),
    relator: stripHtmlTags(doc.RELATOR || doc.AUTORTESE || doc.relator || "") || "Ministro Relator",
    ...(dataSessao ? { dataSessao } : {}),
    INDEXACAO: cleanIndexacao || undefined,
    indexacao: cleanIndexacao || undefined,
    TITULO: stripHtmlTags(doc.TITULO || "") || undefined,
    CABECALHO: cab || undefined,
    EXCERTO: excerto || undefined,
    enunciado: cab || stripHtmlTags(doc.TITULO || ""),
    voto: votoParts,
    dispositivo: `${cab}${vigenteFlag ? "" : " [SÚMULA NÃO VIGENTE/REVOGADA]"}`,
    VIGENTE: vigenteFlag ? "true" : "false",
  };
}

export function mapTcuDocToResult(doc: any): RawJurisSearchResult {
  const keyClean = stripHtmlTags(doc.KEY || doc.id || "");
  const tituloClean = stripHtmlTags(doc.TITULO || doc.title || "");
  const isSumula =
    Boolean(doc.CABECALHO !== undefined && !doc.NUMACORDAO) ||
    /^SUMULA-/i.test(keyClean) ||
    /^S[ÚU]MULA\s+(?:TCU\s+)?\d+/i.test(tituloClean);

  if (isSumula) {
    const numStr = stripHtmlTags(doc.NUMERO || doc.numero || "");
    const numNorm = numStr ? normalizeLeadingZeros(numStr) : "SN";
    const id =
      numNorm !== "SN"
        ? `SUMULA-TCU-${numNorm.padStart(3, "0")}`
        : keyClean || "SUMULA-TCU-SN";
    const col = stripHtmlTags(doc.COLEGIADO || doc.colegiado || "") || "Plenário";
    const dataSessao = normalizeTcuDate(
      doc.DATASESSAO || doc.DATASESSAOFORMATADA || doc.dataSessao || doc.data
    );
    const ano = parseReliableYearValue(doc.ANOAPROVACAO ?? dataSessao ?? doc.ano);
    const enunciadoClean = cleanHtmlAndNormalize(
      doc.CABECALHO || doc.ENUNCIADO || doc.enunciado || doc.tese || tituloClean || ""
    );
    const excertoClean = cleanHtmlAndNormalize(doc.EXCERTO || "");
    const vigenteVal =
      doc.VIGENTE !== undefined
        ? String(doc.VIGENTE).toLowerCase() !== "false"
        : doc.vigente !== false;
    const indexacao = [
      stripHtmlTags(doc.INDEXACAO || doc.indexacao || ""),
      stripHtmlTags([doc.AREA, doc.TEMA, doc.SUBTEMA].filter(Boolean).join(" / ")),
      vigenteVal ? "VIGENTE" : "NAO_VIGENTE",
    ]
      .filter(Boolean)
      .join(" / ");

    return {
      id,
      court: "TCU",
      colegiado: col,
      numero: numNorm,
      ...(ano !== undefined ? { ano } : {}),
      relator: stripHtmlTags(doc.RELATOR || doc.AUTORTESE || doc.relator || "") || undefined,
      ...(dataSessao ? { dataSessao } : {}),
      entidade: "NAO_INFORMADA",
      indexacao,
      tese: enunciadoClean,
      dispositivo: `${enunciadoClean}${vigenteVal ? "" : " [SÚMULA NÃO VIGENTE/REVOGADA]"}${
        excertoClean ? `\n${excertoClean}` : ""
      }`,
      rawPayload: doc,
    };
  }

  const num = stripHtmlTags(doc.NUMACORDAO || doc.numeroAcordao || doc.numero || "");
  const rawAno = stripHtmlTags(doc.ANOACORDAO ?? doc.anoAcordao ?? doc.ano ?? "");
  const parsedAno = rawAno !== "" ? Number(rawAno) : undefined;
  const ano = parsedAno !== undefined && Number.isFinite(parsedAno) ? parsedAno : undefined;
  const col = stripHtmlTags(doc.COLEGIADO || doc.colegiado || "") || "Plenário";
  const id =
    num && ano !== undefined && num !== "S/N"
      ? `Acórdão ${num}/${ano}-TCU-${col}`
      : keyClean ||
        `ACORDAO-TCU-${num || "SN"}${ano !== undefined ? `-${ano}` : ""}-${String(col)
          .toUpperCase()
          .replace(/\s+/g, "_")}`;

  const procClean = stripHtmlTags(doc.PROC || doc.processo || "") || undefined;
  const rawEntidade = Array.isArray(doc.ENTIDADE)
    ? doc.ENTIDADE.map((e: unknown) => stripHtmlTags(e)).filter(Boolean).join("; ")
    : stripHtmlTags(doc.ENTIDADE || doc.unidadeJurisdicionada || doc.entidade || "");

  const tese =
    doc.ENUNCIADO ||
    doc.enunciado ||
    doc.SUMARIO ||
    doc.sumario ||
    doc.tese ||
    doc.ASSUNTO;

  const indexacao =
    stripHtmlTags(doc.INDEXACAO || doc.indexacao || "") ||
    stripHtmlTags([doc.AREA, doc.TEMA, doc.SUBTEMA].filter(Boolean).join(" / "));

  const rawDisp = doc.ACORDAO || doc.acordao || doc.dispositivo;
  return {
    id,
    court: "TCU",
    colegiado: col,
    numero: num || undefined,
    ...(ano !== undefined ? { ano } : {}),
    processo: procClean,
    relator: stripHtmlTags(doc.RELATOR || doc.relator || doc.AUTORTESE || "") || undefined,
    dataSessao: normalizeTcuDate(
      doc.DATASESSAO || doc.dataSessao || doc.DATASESSAOFORMATADA || doc.data
    ),
    entidade: rawEntidade || "NAO_INFORMADA",
    indexacao,
    tese: typeof tese === "string" ? cleanHtmlAndNormalize(tese) : tese,
    dispositivo: typeof rawDisp === "string" ? cleanHtmlAndNormalize(rawDisp) : rawDisp,
    rawPayload: doc,
  };
}
