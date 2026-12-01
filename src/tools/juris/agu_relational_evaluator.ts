// ============================================================================
// Avaliador Relacional Puro da Eficácia AGU (0 I/O — docgov-engine v1.7.8)
// src/tools/juris/agu_relational_evaluator.ts
// ============================================================================

import type { ClientRegime, ClientSphere, RawJurisSearchResult } from "./types.ts";
import { asCleanText } from "./precedent_triage_core.ts";

export type AguPrecedentBucket =
  | "vinculante_adm_federal"
  | "vinculante_juridico_agu"
  | "orientacao_consultiva"
  | "referencial_doutrinario"
  | "nao_classificado";

export type AguDocumentSpecies =
  | "PARECER_ART40"
  | "SUMULA_AGU"
  | "ORIENTACAO_NORMATIVA"
  | "PARECER_REFERENCIAL"
  | "NAO_IDENTIFICADO";

export interface AguRelationalEfficacy {
  client_sphere: ClientSphere;
  client_regime: ClientRegime;
  species: AguDocumentSpecies;
  native_bucket: AguPrecedentBucket;
  effective_bucket: AguPrecedentBucket;
  is_binding: boolean;
  downgraded: boolean;
  eficacia_label: string;
  justificativa: string;
}

export function normalizeClientSphere(raw?: string): ClientSphere {
  const up = (raw || "").trim().toUpperCase();
  if (
    up === "FEDERAL" ||
    up === "ESTADUAL" ||
    up === "DISTRITAL" ||
    up === "MUNICIPAL" ||
    up === "NAO_INFORMADA"
  ) {
    return up;
  }
  return "NAO_INFORMADA";
}

export function normalizeClientRegime(raw?: string): ClientRegime {
  const up = (raw || "").trim().toUpperCase();
  if (up === "DIREITO_PUBLICO" || up === "ESTATAL_13303" || up === "NAO_INFORMADO") {
    return up;
  }
  return "NAO_INFORMADO";
}

export function detectAguSpeciesFromHit(hit: Partial<RawJurisSearchResult>): AguDocumentSpecies {
  const raw = (hit.rawPayload || {}) as Record<string, unknown>;
  const explicit = asCleanText(raw.species || raw.especie).toUpperCase();
  if (
    explicit === "PARECER_ART40" ||
    explicit === "SUMULA_AGU" ||
    explicit === "ORIENTACAO_NORMATIVA" ||
    explicit === "PARECER_REFERENCIAL"
  ) {
    return explicit;
  }

  const combined = [
    hit.id,
    hit.numero,
    hit.colegiado,
    hit.indexacao,
    raw.title,
    raw.parecer,
    raw.parecer_adotado,
    raw.tipo,
  ]
    .map((v) => asCleanText(v))
    .filter(Boolean)
    .join(" ");

  if (
    /\bPARECER[-_\s]?ART[-_\s]?40\b/i.test(combined) ||
    /\b(?:JM|GQ|GM|JL|BBL|AM|LA|LS)[-_.\s]+\d{1,4}\b/i.test(combined) ||
    /ART\.?\s*4[01]\b[\s\S]{0,40}LC\s*(?:N[º°]?\s*)?73/i.test(combined)
  ) {
    return "PARECER_ART40";
  }
  if (/(?:SUMULA[-_\s]?AGU|AGU[-_\s]?SUMULA|S[ÚU]MULA\s+(?:DA\s+)?AGU)/i.test(combined)) {
    return "SUMULA_AGU";
  }
  if (
    /(?:ON[-_\s]?AGU|ORIENTA[ÇC][ÃA]O[-_\s]?NORMATIVA|ORIENTACAO[-_\s]?NORMATIVA)/i.test(combined)
  ) {
    return "ORIENTACAO_NORMATIVA";
  }
  if (
    /(?:PARECER[-_\s]?(?:REFERENCIAL|CNLCA)|AGU[-_\s]?PARECER|MANIFESTA[ÇC][ÃA]O\s+JUR[ÍI]DICA\s+REFERENCIAL|\bMJR\b|\bCNLCA\b|\bCONAQ\b|\bDECOR\b)/i.test(
      combined
    )
  ) {
    return "PARECER_REFERENCIAL";
  }
  return "NAO_IDENTIFICADO";
}

export function evaluateAguRelationalEfficacy(
  species: AguDocumentSpecies,
  rawSphere?: ClientSphere | string,
  rawRegime?: ClientRegime | string
): AguRelationalEfficacy {
  const client_sphere = normalizeClientSphere(rawSphere);
  const client_regime = normalizeClientRegime(rawRegime);

  const native_bucket: AguPrecedentBucket =
    species === "PARECER_ART40"
      ? "vinculante_adm_federal"
      : species === "SUMULA_AGU"
      ? "vinculante_juridico_agu"
      : species === "ORIENTACAO_NORMATIVA" || species === "PARECER_REFERENCIAL"
      ? "orientacao_consultiva"
      : "nao_classificado";

  const isFederalPublicLaw =
    client_sphere === "FEDERAL" && client_regime === "DIREITO_PUBLICO";

  if (isFederalPublicLaw) {
    if (species === "PARECER_ART40") {
      return {
        client_sphere,
        client_regime,
        species,
        native_bucket,
        effective_bucket: "vinculante_adm_federal",
        is_binding: true,
        downgraded: false,
        eficacia_label: "vinculante_adm_federal",
        justificativa:
          "Eficácia vinculante à Administração Pública Federal direta, autárquica e fundacional (Art. 40 e Art. 41 da LC nº 73/1993 — Parecer aprovado pelo Presidente da República).",
      };
    }
    if (species === "SUMULA_AGU") {
      return {
        client_sphere,
        client_regime,
        species,
        native_bucket,
        effective_bucket: "vinculante_juridico_agu",
        is_binding: true,
        downgraded: false,
        eficacia_label: "vinculante_juridico_agu",
        justificativa:
          "Eficácia vinculante aos órgãos jurídicos da Advocacia-Geral da União e entidades vinculadas (Art. 43 da LC nº 73/1993).",
      };
    }
    if (species === "ORIENTACAO_NORMATIVA" || species === "PARECER_REFERENCIAL") {
      return {
        client_sphere,
        client_regime,
        species,
        native_bucket,
        effective_bucket: "orientacao_consultiva",
        is_binding: false,
        downgraded: false,
        eficacia_label: "orientacao_consultiva",
        justificativa:
          species === "ORIENTACAO_NORMATIVA"
            ? "Orientação consultiva uniformizada aplicável à Administração Pública Federal sob regime de direito público."
            : "Manifestação jurídica referencial consultiva aplicável à Administração Pública Federal sob regime de direito público (ON AGU nº 55/2014).",
      };
    }
    return {
      client_sphere,
      client_regime,
      species,
      native_bucket: "nao_classificado",
      effective_bucket: "nao_classificado",
      is_binding: false,
      downgraded: false,
      eficacia_label: "nao_classificado",
      justificativa:
        "Espécie AGU não identificada automaticamente; enquadramento como não classificado para revisão técnica.",
    };
  }

  let justificativa: string;
  if (client_sphere === "FEDERAL" && client_regime === "ESTATAL_13303") {
    justificativa =
      "Downgrade automático para referencial_doutrinario: empresa estatal sob regime próprio da Lei nº 13.303/2016 (RILC) e Art. 173 da CF/88, sem vinculação automática a manifestações da AGU voltadas à Administração direta.";
  } else if (
    client_sphere === "ESTADUAL" ||
    client_sphere === "DISTRITAL" ||
    client_sphere === "MUNICIPAL"
  ) {
    justificativa =
      "Downgrade automático para referencial_doutrinario: respeito ao Pacto Federativo e à competência privativa das procuradorias próprias (PGE/PGDF/PGM — Art. 132 da CF/88).";
  } else {
    justificativa =
      "Downgrade automático para referencial_doutrinario (fail-safe de não presunção): esfera ou regime jurídico do cliente não informados; eficácia vinculante ou orientativa não presumida.";
  }

  const effective_bucket: AguPrecedentBucket =
    species === "NAO_IDENTIFICADO" ? "nao_classificado" : "referencial_doutrinario";

  return {
    client_sphere,
    client_regime,
    species,
    native_bucket,
    effective_bucket,
    is_binding: false,
    downgraded: species !== "NAO_IDENTIFICADO",
    eficacia_label: effective_bucket,
    justificativa,
  };
}
