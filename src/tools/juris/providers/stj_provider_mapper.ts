// ============================================================================
// Mapeadores e Formatacao de Espelhos/Cobertura STJ (Spoke A3b)
// docgov-engine v1.7.14 — providers/stj_provider_mapper.ts
// ============================================================================

import type { RawJurisSearchResult } from "../types.ts";
import { parseReliableYearValue } from "../precedent_triage_core.ts";
import { formatStjPublicId } from "./stj_sqlite_queries.ts";
import type { StjCorpusSearchHit, StjStoreStatusSummary } from "./stj_sqlite_store.ts";

export { formatStjPublicId };

export const STJ_ESPELHO_HEADER =
  "Fonte: Espelho Oficial do STJ (Dados Abertos CKAN — ementa, decisão e metadados oficiais; não contém voto integral do SCON)";

const STJ_VOTO_UNAVAILABLE_NOTE =
  "Voto integral não disponibilizado no espelho de Dados Abertos CKAN do STJ (apenas ementa, decisão e metadados oficiais).";

function abbreviateOrgao(orgao: string): string {
  const norm = orgao.trim().toLowerCase();
  if (norm.includes("corte especial")) return "CE";
  if (norm.includes("primeira seção") || norm.includes("1ª seção")) return "1ªS";
  if (norm.includes("segunda seção") || norm.includes("2ª seção")) return "2ªS";
  if (norm.includes("terceira seção") || norm.includes("3ª seção")) return "3ªS";
  if (norm.includes("primeira turma") || norm.includes("1ª turma")) return "1ªT";
  if (norm.includes("segunda turma") || norm.includes("2ª turma")) return "2ªT";
  if (norm.includes("terceira turma") || norm.includes("3ª turma")) return "3ªT";
  if (norm.includes("quarta turma") || norm.includes("4ª turma")) return "4ªT";
  if (norm.includes("quinta turma") || norm.includes("5ª turma")) return "5ªT";
  if (norm.includes("sexta turma") || norm.includes("6ª turma")) return "6ªT";
  return orgao.slice(0, 12);
}

export function buildStjCoverageSummary(summary: StjStoreStatusSummary): string {
  const parts: string[] = [];
  if (summary.precedentes_count > 0) parts.push("P1");
  if (summary.orgaos.length > 0) {
    parts.push(Array.from(new Set(summary.orgaos.map(abbreviateOrgao))).join(","));
  }
  const minD = summary.min_data_publicacao_iso?.slice(0, 7);
  const maxD = summary.max_data_publicacao_iso?.slice(0, 7);
  const datePart = minD && maxD ? `(${minD}..${maxD})` : minD || maxD ? `(${minD || maxD})` : "";
  return `${parts.length > 0 ? parts.join("+") : "vazio"}${datePart}`;
}

export function mapStjMockHitToResult(raw: any): RawJurisSearchResult {
  const id = raw.id
    ? formatStjPublicId(String(raw.id))
    : `STJ-${raw.siglaClasse || "RESP"}-${raw.numeroProcesso || "SN"}${
        raw.numeroRegistro ? `-${raw.numeroRegistro}` : ""
      }`;
  const dataDec = raw.dataDecisao || raw.dataPublicacao || "";
  const ano = parseReliableYearValue(dataDec) ?? parseReliableYearValue(raw.ano);
  return {
    id,
    court: "STJ",
    colegiado: raw.nomeOrgaoJulgador || raw.colegiado || "Primeira Seção",
    numero: String(raw.numeroProcesso || "S/N"),
    ...(ano !== undefined ? { ano } : {}),
    processo: `${raw.siglaClasse || "Processo"} ${raw.numeroProcesso || ""}`.trim(),
    relator: raw.ministroRelator || raw.relator || "Ministro Relator",
    dataSessao: dataDec || undefined,
    entidade: raw.entidade || "NAO_INFORMADA",
    indexacao: raw.tema || raw.termosAuxiliares,
    tese: raw.teseJuridica || raw.ementa || "",
    dispositivo: raw.decisao || raw.dispositivo,
    rawPayload: raw,
  };
}

export function mapStjCorpusHitToResult(hit: StjCorpusSearchHit): RawJurisSearchResult {
  const r = hit.record;
  if (hit.kind === "PRECEDENTE") {
    const dataStr = String(r.data_julgamento || r.data_publicacao || r.data_afetacao || "");
    const ano =
      parseReliableYearValue(r.data_julgamento) ??
      parseReliableYearValue(r.data_publicacao) ??
      parseReliableYearValue(r.data_afetacao);
    return {
      id: hit.id,
      court: "STJ",
      colegiado: hit.orgao_julgador || "STJ",
      numero: String(r.numero_precedente || r.sequencial_precedente || "S/N"),
      ...(ano !== undefined ? { ano } : {}),
      processo: `${r.tipo_precedente || "Tema"} ${r.numero_precedente || r.sequencial_precedente || ""}`.trim(),
      relator: "Ministro Relator",
      ...(dataStr ? { dataSessao: dataStr } : {}),
      entidade: "NAO_INFORMADA",
      indexacao: [r.assuntos, r.situacao].filter(Boolean).join(" | "),
      tese: String(r.tese_firmada || r.questao_submetida || ""),
      dispositivo: String(r.situacao || ""),
      rawPayload: { ...r, kind: "PRECEDENTE" },
    };
  }

  const ano = parseReliableYearValue(hit.data_publicacao_iso);
  const publicId = formatStjPublicId(hit.id);
  return {
    id: publicId,
    court: "STJ",
    colegiado: hit.orgao_julgador || "STJ",
    numero: String(r.numero_processo || r.numero_registro || "S/N"),
    ...(ano !== undefined ? { ano } : {}),
    processo: `${r.sigla_classe || "Acordao"} ${r.numero_processo || publicId}`.trim(),
    relator: String(r.relator || "Ministro Relator"),
    ...(hit.data_publicacao_iso ? { dataSessao: hit.data_publicacao_iso } : {}),
    entidade: "NAO_INFORMADA",
    indexacao: [r.tema, r.referencias_legislativas].filter(Boolean).join("; "),
    tese: String(r.tese_juridica || r.ementa || ""),
    dispositivo: String(r.decisao || ""),
    rawPayload: { ...r, kind: "ACORDAO" },
  };
}

export function buildStjFetchPayload(hit: StjCorpusSearchHit): Record<string, any> {
  const r = hit.record;
  if (hit.kind === "PRECEDENTE") {
    const numero = String(r.numero_precedente || r.sequencial_precedente || hit.id);
    const ano =
      parseReliableYearValue(r.data_julgamento) ??
      parseReliableYearValue(r.data_publicacao) ??
      parseReliableYearValue(r.data_afetacao);
    const colegiado = hit.orgao_julgador || "STJ";
    const processo = `${r.tipo_precedente || "Tema"} ${numero}`.trim();
    const ementa = String(r.questao_submetida || "");
    const tese = String(r.tese_firmada || r.questao_submetida || "");
    const dispositivo = `Situação: ${r.situacao || "N/A"}${r.tese_firmada ? ` — Tese: ${r.tese_firmada}` : ""}`;
    const metaHeader = `${STJ_ESPELHO_HEADER}\n\nPRECEDENTE QUALIFICADO: ${processo} | Órgão Julgador: ${colegiado} | Situação: ${r.situacao || "N/A"}`;
    const rawText = [
      metaHeader,
      r.data_julgamento || r.data_afetacao
        ? `DATAS: Afetação ${r.data_afetacao || "N/A"} | Julgamento ${r.data_julgamento || "N/A"} | Publicação ${r.data_publicacao || "N/A"}`
        : "",
      ementa ? `QUESTÃO SUBMETIDA:\n${ementa}` : "",
      r.tese_firmada ? `TESE FIRMADA:\n${r.tese_firmada}` : "",
      r.referencia_legislativa ? `REFERÊNCIAS LEGISLATIVAS:\n${r.referencia_legislativa}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    return {
      ...r,
      id: hit.id,
      tribunal: "STJ",
      numero,
      ...(ano !== undefined ? { ano } : {}),
      colegiado,
      processo,
      relator: "Ministro Relator",
      dataSessao: String(r.data_julgamento || r.data_publicacao || r.data_afetacao || ""),
      entidade: "NAO_INFORMADA",
      indexacao: [r.assuntos, r.situacao].filter(Boolean).join("; "),
      ementa,
      tese,
      dispositivo,
      relatorio: metaHeader,
      voto: STJ_VOTO_UNAVAILABLE_NOTE,
      inteiroTeorTexto: rawText,
      rawText,
    };
  }

  const numero = String(r.numero_processo || r.numero_registro || hit.id);
  const ano = parseReliableYearValue(hit.data_publicacao_iso);
  const colegiado = hit.orgao_julgador || "STJ";
  const processo = `${r.sigla_classe || ""} ${r.numero_processo || ""}`.trim() || hit.id;
  const relator = String(r.relator || "Ministro Relator");
  const dataSessao = hit.data_publicacao_iso || String(r.data_publicacao_raw || "");
  const ementa = String(r.ementa || "");
  const tese = String(r.tese_juridica || ementa);
  const dispositivo = String(r.decisao || "");
  const metaHeader = `${STJ_ESPELHO_HEADER}\n\nIDENTIFICAÇÃO: ${processo} (Registro: ${r.numero_registro || "N/A"}) | Órgão Julgador: ${colegiado} | Relator: ${relator} | Publicação: ${dataSessao || "N/A"}`;
  const rawText = [
    metaHeader,
    ementa ? `EMENTA:\n${ementa}` : "",
    dispositivo ? `DECISÃO:\n${dispositivo}` : "",
    r.tese_juridica ? `TESE JURÍDICA:\n${r.tese_juridica}` : "",
    r.referencias_legislativas ? `REFERÊNCIAS LEGISLATIVAS:\n${r.referencias_legislativas}` : "",
    r.notas ? `NOTAS:\n${r.notas}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    ...r,
    id: hit.id,
    tribunal: "STJ",
    numero,
    ...(ano !== undefined ? { ano } : {}),
    colegiado,
    processo,
    relator,
    ...(dataSessao ? { dataSessao } : {}),
    entidade: "NAO_INFORMADA",
    indexacao: [r.tema, r.referencias_legislativas].filter(Boolean).join("; "),
    ementa,
    tese,
    dispositivo,
    relatorio: metaHeader,
    voto: STJ_VOTO_UNAVAILABLE_NOTE,
    inteiroTeorTexto: rawText,
    rawText,
  };
}
