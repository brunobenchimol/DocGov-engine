import { describe, it, expect } from "bun:test";
import {
  evaluateAguRelationalEfficacy,
  triageAguPrecedents,
  mergeAguTriageResults,
  compactAguTriageToBudget,
  detectAguSpeciesFromHit,
} from "../../src/tools/juris/agu_precedent_triage.ts";
import {
  classifyTcuHit,
  triageTcuPrecedents,
  mergeTcuTriageResults,
  compactTcuTriageToBudget,
} from "../../src/tools/juris/tcu_precedent_triage.ts";
import type { RawJurisSearchResult, SearchJurisSyntheticResult } from "../../src/tools/juris/types.ts";

describe("v1.7.8 MC-1 — Avaliação Relacional AGU & Triagem Nativa 5 Baldes (AGU & TCU)", () => {
  it("1. Matriz Relacional AGU: apenas FEDERAL + DIREITO_PUBLICO ativa eficácia vinculante/orientativa nativa", () => {
    const art40Fed = evaluateAguRelationalEfficacy("PARECER_ART40", "FEDERAL", "DIREITO_PUBLICO");
    expect(art40Fed.effective_bucket).toBe("vinculante_adm_federal");
    expect(art40Fed.is_binding).toBe(true);
    expect(art40Fed.downgraded).toBe(false);

    const sumFed = evaluateAguRelationalEfficacy("SUMULA_AGU", "FEDERAL", "DIREITO_PUBLICO");
    expect(sumFed.effective_bucket).toBe("vinculante_juridico_agu");
    expect(sumFed.is_binding).toBe(true);
    expect(sumFed.downgraded).toBe(false);

    const onFed = evaluateAguRelationalEfficacy("ORIENTACAO_NORMATIVA", "FEDERAL", "DIREITO_PUBLICO");
    expect(onFed.effective_bucket).toBe("orientacao_consultiva");
    expect(onFed.is_binding).toBe(false);
    expect(onFed.downgraded).toBe(false);

    const refFed = evaluateAguRelationalEfficacy("PARECER_REFERENCIAL", "FEDERAL", "DIREITO_PUBLICO");
    expect(refFed.effective_bucket).toBe("orientacao_consultiva");
    expect(refFed.downgraded).toBe(false);
  });

  it("2. Matriz Relacional AGU: downgrade automático para referencial_doutrinario em ESTATAL_13303, subnacionais (Art. 132 CF/88) e omitidos", () => {
    const estFed = evaluateAguRelationalEfficacy("PARECER_ART40", "FEDERAL", "ESTATAL_13303");
    expect(estFed.effective_bucket).toBe("referencial_doutrinario");
    expect(estFed.is_binding).toBe(false);
    expect(estFed.downgraded).toBe(true);
    expect(estFed.justificativa).toContain("Lei nº 13.303/2016");
    expect(estFed.justificativa).toContain("Art. 173 da CF/88");

    for (const sph of ["ESTADUAL", "DISTRITAL", "MUNICIPAL"] as const) {
      const sub = evaluateAguRelationalEfficacy("SUMULA_AGU", sph, "DIREITO_PUBLICO");
      expect(sub.effective_bucket).toBe("referencial_doutrinario");
      expect(sub.is_binding).toBe(false);
      expect(sub.downgraded).toBe(true);
      expect(sub.justificativa).toContain("Pacto Federativo");
      expect(sub.justificativa).toContain("Art. 132 da CF/88");
      expect(sub.justificativa).toMatch(/PGE\/PGDF\/PGM/);
    }

    const omitted = evaluateAguRelationalEfficacy("ORIENTACAO_NORMATIVA");
    expect(omitted.client_sphere).toBe("NAO_INFORMADA");
    expect(omitted.client_regime).toBe("NAO_INFORMADO");
    expect(omitted.effective_bucket).toBe("referencial_doutrinario");
    expect(omitted.downgraded).toBe(true);
    expect(omitted.justificativa.toLowerCase()).toContain("fail-safe");
    expect(omitted.justificativa.toLowerCase()).toContain("não presumida");
  });

  it("3. triageAguPrecedents classifica os 5 baldes nativos, propaga flag revogado e filtra ruído", () => {
    const hits: RawJurisSearchResult[] = [
      {
        id: "PARECER-ART40-JM-12",
        court: "AGU",
        ano: 2026,
        tese: "Vigência e prorrogação de serviços contínuos.",
        rawPayload: { species: "PARECER_ART40", title: "JM - 12", revogado: "0" },
      },
      {
        id: "SUMULA-AGU-072",
        court: "AGU",
        tese: "Serviços contínuos e prorrogação excepcional.",
        rawPayload: { species: "SUMULA_AGU", revogado: true },
      },
      {
        id: "ON-AGU-050-2014",
        court: "AGU",
        ano: 2014,
        tese: "Os acréscimos e supressões em serviços contínuos observam o limite legal.",
        rawPayload: { species: "ORIENTACAO_NORMATIVA" },
      },
      {
        id: "PARECER-REFERENCIAL-00008-2026",
        court: "AGU",
        ano: 2026,
        tese: "Referencial sobre serviços contínuos de TIC.",
        rawPayload: { species: "PARECER_REFERENCIAL" },
      },
      {
        id: "AGU-DOC-GENERICO-99",
        court: "AGU",
        tese: "Nota administrativa sobre serviços contínuos sem espécie definida.",
      },
      {
        id: "ON-AGU-999-2010",
        court: "AGU",
        tese: "Reajuste de benefício previdenciário rural.",
      },
    ];

    expect(detectAguSpeciesFromHit({ id: "PARECER-CNLCA-002-2023", court: "AGU" })).toBe("PARECER_REFERENCIAL");

    const fedRes = triageAguPrecedents(hits, "serviços contínuos", "compare", "FEDERAL", "DIREITO_PUBLICO");
    expect(fedRes.triage.counts.vinculante_adm_federal).toBe(1);
    expect(fedRes.triage.counts.vinculante_juridico_agu).toBe(1);
    expect(fedRes.triage.counts.orientacao_consultiva).toBe(2);
    expect(fedRes.triage.counts.nao_classificado).toBe(1);
    expect(fedRes.triage.counts.filtered_out).toBe(1);
    expect(fedRes.triage.buckets.vinculante_juridico_agu[0]?.kind).toBe("SUMULA_REVOGADO");
    expect(fedRes.triage.raw_diff?.filtered_out_ids).toEqual(["ON-AGU-999-2010"]);

    const subRes = triageAguPrecedents(hits, "serviços contínuos", "triaged", "ESTADUAL", "DIREITO_PUBLICO");
    expect(subRes.triage.counts.vinculante_adm_federal).toBe(0);
    expect(subRes.triage.counts.vinculante_juridico_agu).toBe(0);
    expect(subRes.triage.counts.orientacao_consultiva).toBe(0);
    expect(subRes.triage.counts.referencial_doutrinario).toBe(4);
    expect(subRes.triage.counts.nao_classificado).toBe(1);

    const merged = mergeAguTriageResults([fedRes.triage, fedRes.triage], "compare");
    expect(merged.counts.vinculante_adm_federal).toBe(1);
    expect(merged.raw_diff?.raw_total).toBe(6);
  });

  it("4. triageTcuPrecedents classifica os 5 baldes nativos de Corte de Contas e preserva VIGENTE", () => {
    const tcuHits: RawJurisSearchResult[] = [
      {
        id: "SUMULA-TCU-289",
        court: "TCU",
        colegiado: "Plenário",
        ano: 2016,
        tese: "Licitação e exigência de índices contábeis justificada.",
        rawPayload: { KEY: "SUMULA-EJURIS-1689", NUMERO: "289", VIGENTE: "true", CABECALHO: "Índices contábeis." },
      },
      {
        id: "SUMULA-TCU-101",
        court: "TCU",
        colegiado: "Plenário",
        tese: "Súmula antiga sobre licitação revogada.",
        rawPayload: { KEY: "SUMULA-EJURIS-101", NUMERO: "101", VIGENTE: "false", CABECALHO: "Antiga." },
      },
      {
        id: "Acórdão 1234/2024-TCU-Plenário",
        court: "TCU",
        colegiado: "Plenário",
        ano: 2024,
        tese: "Licitação e orçamento sigiloso motivado.",
      },
      {
        id: "Acórdão 5026/2023-TCU-2ª Câmara",
        court: "TCU",
        colegiado: "2ª Câmara",
        ano: 2023,
        tese: "Qualificação econômico-financeira em licitação.",
      },
      {
        id: "DESPACHO-TCU-900-2024",
        court: "TCU",
        colegiado: "Decisão Monocrática",
        ano: 2024,
        tese: "Cautelar monocrática em licitação.",
      },
      {
        id: "TCU-REG-SEM-COL",
        court: "TCU",
        tese: "Registro sobre licitação sem colegiado.",
      },
      {
        id: "Acórdão 99/2022-TCU-Plenário",
        court: "TCU",
        colegiado: "Plenário",
        tese: "Aposentadoria por invalidez de servidor.",
      },
    ];

    expect(classifyTcuHit(tcuHits[0]).bucket).toBe("sumulas_plenario_paradigma");
    expect(classifyTcuHit(tcuHits[0]).kind).toBe("SUMULA");
    expect(classifyTcuHit(tcuHits[1]).kind).toBe("SUMULA_NAO_VIGENTE");

    const res = triageTcuPrecedents(tcuHits, "licitação", "compare");
    expect(res.triage.counts.sumulas_plenario_paradigma).toBe(2);
    expect(res.triage.counts.plenario).toBe(1);
    expect(res.triage.counts.camaras).toBe(1);
    expect(res.triage.counts.decisoes_monocraticas).toBe(1);
    expect(res.triage.counts.nao_classificado).toBe(1);
    expect(res.triage.counts.filtered_out).toBe(1);
    expect(res.triage.buckets.camaras[0]?.kind).toBe("2A_CAMARA");

    const merged = mergeTcuTriageResults([res.triage], "compare");
    expect(merged.counts.sumulas_plenario_paradigma).toBe(2);
  });

  it("5. compactAguTriageToBudget e compactTcuTriageToBudget mantêm envelope POINTER <= 880B sob estresse", () => {
    const longHits = Array.from({ length: 12 }, (_, i) => ({
      id: `PARECER-ART40-JM-${100 + i}`,
      court: "AGU",
      ano: 2026,
      tese: `Tese muito longa sobre contratação de serviços contínuos e licitação número ${i} `.repeat(3),
      rawPayload: { species: "PARECER_ART40" },
    }));
    const { triage: aguTriage } = triageAguPrecedents(longHits, "serviços contínuos", "compare", "FEDERAL", "DIREITO_PUBLICO");
    const aguPayload: SearchJurisSyntheticResult = {
      status: "success",
      engine_version: "1.7.8",
      queries_executed: 2,
      stance: "NEUTRAL",
      regime: "AUTO",
      total_hits: 12,
      total_accumulated: 12,
      statutory_bridge_applied: ["SB-01: Vigência de serviços contínuos", "SB-02: Outro eixo muito extenso"],
      jurisdiction_routing: {
        executed_courts: ["AGU"],
        unimplemented_uf_requested: null,
        supported_ufs: ["PA", "CE", "DF", "SP", "MG", "PR"],
        fallback_notice: null,
      },
      live_degraded: ["AGU(timeout->ttl_cache; retry com force_live=true)"],
      top_hits: [],
      agu_triage: aguTriage,
      results_md: "cases/caso_extenso/state/juris_search_results.md",
      next_step_hint: "Consulte o arquivo completo.",
    };
    compactAguTriageToBudget(aguPayload, aguPayload.results_md, 880);
    expect(Buffer.byteLength(JSON.stringify(aguPayload), "utf-8")).toBeLessThanOrEqual(880);

    const tcuHits = Array.from({ length: 12 }, (_, i) => ({
      id: `SUMULA-TCU-${200 + i}`,
      court: "TCU",
      colegiado: "Plenário",
      tese: `Licitação e contratação pública com texto extenso número ${i} `.repeat(3),
      rawPayload: { KEY: `SUMULA-EJURIS-${i}`, NUMERO: String(200 + i), VIGENTE: "true", CABECALHO: "Teste" },
    }));
    const { triage: tcuTriage } = triageTcuPrecedents(tcuHits, "licitação", "compare");
    const tcuPayload: SearchJurisSyntheticResult = {
      ...aguPayload,
      jurisdiction_routing: { ...aguPayload.jurisdiction_routing, executed_courts: ["TCU"] },
      live_degraded: ["TCU(timeout->ttl_cache; retry com force_live=true)"],
      agu_triage: undefined,
      tcu_triage: tcuTriage,
    };
    compactTcuTriageToBudget(tcuPayload, tcuPayload.results_md, 880);
    expect(Buffer.byteLength(JSON.stringify(tcuPayload), "utf-8")).toBeLessThanOrEqual(880);
  });
});
