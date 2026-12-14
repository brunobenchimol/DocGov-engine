// ============================================================================
// Testes Determinísticos Spoke E1 (v1.7.15 Core P0) — Slicer, Regime & TCE-CE
// Cobertura: REG-06 (FIX-06) & REG-07 (FIX-08)
// ============================================================================

import { describe, expect, it } from "bun:test";
import {
  sliceAcordaoAnatomically,
  splitIntoTopicSlices,
} from "../../src/tools/juris/anatomical_slicer.ts";
import {
  sanitizeStfInteiroTeor,
  stripAmicusCuriaeBlocks,
} from "../../src/tools/juris/anatomical_extractors.ts";
import { isStateItEntity } from "../../src/tools/juris/statutory_bridge.ts";
import { classifyTcHit, triageTcPrecedents } from "../../src/tools/juris/tc_precedent_triage.ts";
import type { RawJurisSearchResult } from "../../src/tools/juris/types.ts";

describe("Spoke E1 — FIX-06: Hardening anatomical_slicer (Camadas 3, 4, 5, 6 e headings)", () => {
  it("REG-06a (ADI 6890 STF): pré-sanitiza PDF/assinaturas digitais e isola R E L A T Ó R I O / V O T O ignorando folha de rosto", () => {
    const adi6890Text = [
      "Supremo Tribunal Federal",
      "Inteiro Teor do Acórdão - Página 1 de 12",
      "ADI 6890 / DF",
      "Vistos, relatados e discutidos estes autos, acordam os Ministros em sessão plenária.",
      "Consulta de relatório/voto no portal oficial.",
      "EMENTA: Ação direta de inconstitucionalidade. Contratação pública e transparência.",
      "\f",
      "Supremo Tribunal Federal",
      "Inteiro Teor do Acórdão - Página 2 de 12",
      "R E L A T Ó R I O",
      "O Senhor Ministro Relator: Trata-se de ADI 6890 proposta para discutir a Lei 14.133/2021.",
      "Documento assinado digitalmente conforme MP n° 2.200-2/2001 de 24/08/2001, que institui a Infraestrutura de Chaves Públicas Brasileira - ICP-Brasil. O documento pode ser acessado no endereço eletrônico http://www.stf.jus.br/portal/autenticacao/ sob o número 123456.",
      "\f",
      "Supremo Tribunal Federal",
      "Inteiro Teor do Acórdão - Página 3 de 12",
      "V O T O",
      "O Senhor Ministro Relator: No mérito, julgo parcialmente procedente a ação direta.",
      "EXTRATO DE ATA",
      "Decisão: O Tribunal, por unanimidade, julgou parcialmente procedente o pedido.",
    ].join("\n");

    const sanitized = sanitizeStfInteiroTeor(adi6890Text);
    expect(sanitized).not.toContain("\f");
    expect(sanitized).not.toContain("MP n° 2.200-2/2001");
    expect(sanitized).not.toContain("Inteiro Teor do Acórdão - Página");

    const sliced = sliceAcordaoAnatomically(
      {
        tribunal: "STF",
        numero: "6890",
        ano: 2024,
        colegiado: "Tribunal Pleno",
        rawText: adi6890Text,
      },
      { court: "STF" }
    );

    expect(sliced.layers.layer_3A_factual_controversy).toContain("Trata-se de ADI 6890");
    expect(sliced.layers.layer_3A_factual_controversy).not.toContain("Vistos, relatados");
    expect(sliced.layers.layer_3A_factual_controversy).not.toContain("MP n° 2.200-2/2001");
    expect(sliced.layers.layer_4A_ratio_decidendi).toContain("julgo parcialmente procedente");
    expect(sliced.layers.layer_4A_ratio_decidendi).not.toContain("relatório/voto");
    expect(sliced.layers.layer_6A_closing_quorum.quorum).toBe("Unânime");
  });

  it("REG-06b (ADI 5841 MC STF): detecta quórum por maioria e ministros vencidos na Camada 6", () => {
    const sliced = sliceAcordaoAnatomically(
      {
        tribunal: "STF",
        numero: "5841",
        ano: 2023,
        colegiado: "Tribunal Pleno",
        decisao_texto:
          "O Tribunal, por maioria de votos, referendou a medida cautelar, vencidos os Ministros Alfa e Beta.",
        rawText: "EMENTA: ADI 5841 MC.\nV O T O\nPelo referendo da cautelar.",
      },
      { court: "STF" }
    );

    expect(sliced.layers.layer_6A_closing_quorum.quorum).toBe("Maioria");
    expect(sliced.layers.layer_6A_closing_quorum.votos).toContain("vencidos");
    expect(sliced.layers.layer_6A_closing_quorum.quorum).not.toBe("NAO_INFORMADO");
  });

  it("REG-06c (AGU 011/2024 — Blindagem 2): Camada 5 preserva 'Decreto nº 9.507/2018' íntegro e eficácia relacional intacta", () => {
    const sliced = sliceAcordaoAnatomically(
      {
        tribunal: "AGU",
        id: "PARECER-AGU-011-2024",
        numero: "011",
        ano: 2024,
        colegiado: "CNLCA",
        enunciado: "Terceirização de serviços continuados na Administração Direta.",
        dispositivo:
          "Conclui-se pela aplicabilidade do Decreto nº 9.507/2018 e da Lei nº 14.133/2021, observado o item 9.2 das diretrizes operacionais.",
      },
      {
        court: "AGU",
        client_sphere: "FEDERAL",
        client_regime: "DIREITO_PUBLICO",
      }
    );

    expect(sliced.layers.layer_5A_operative_commands.length).toBe(1);
    expect(sliced.layers.layer_5A_operative_commands[0]).toContain("Decreto nº 9.507/2018");
    expect(sliced.layers.layer_5A_operative_commands[0]).toContain("item 9.2 das diretrizes");
    expect(sliced.layers.layer_6A_closing_quorum.eficacia_relacional).toBeDefined();
    expect(sliced.layers.layer_1B_entity_regime.regimeLegal).toBe("LEI_14133_ADM_DIRETA");
  });

  it("REG-06d (TCU 1272/2026): quebra 9.x ancorada sem cortar datas/normas/referências inline e ### 📌 restritos a headings curtos <= 80 chars", () => {
    const tcuAcordao = [
      "ACORDAM os Ministros do Tribunal de Contas da União, reunidos em Sessão do Plenário, em:",
      "9.1. conhecer da representação sobre o certame publicado em 6.9.2024;",
      "9.2. determinar ao ORGAO_CONTRATANTE o cumprimento do Decreto nº 9.507/2018, da Lei 9.188/2017, do art. 9.1 e do inc. 9.2, observando ainda o subitem 9.2 e o item 9.2 desta deliberação;",
      "9.3. arquivar os presentes autos.",
    ].join("\n");

    const tcuVoto = [
      "1. Do Parcelamento do Objeto",
      "A regra do parcelamento impõe adjudicação por item quando tecnicamente viável.",
      "2. Trata-se de longa frase completa descrevendo fatos do pregão eletrônico e que jamais deve virar título de tópico no dossiê anatômico do motor.",
      "Continuação do parágrafo sobre parcelamento e competitividade.",
      "3. Conclusão Técnica",
      "Diante do exposto, acolho a proposta da unidade técnica sobre parcelamento.",
    ].join("\n");

    const sliced = sliceAcordaoAnatomically(
      {
        tribunal: "TCU",
        NUMACORDAO: "1272",
        ANOACORDAO: "2026",
        COLEGIADO: "Plenário",
        ENTIDADE: "ORGAO_CONTRATANTE",
        VOTO: tcuVoto,
        ACORDAO: tcuAcordao,
      },
      { court: "TCU", topicFilter: "parcelamento" }
    );

    const cmds = sliced.layers.layer_5A_operative_commands;
    expect(cmds.length).toBe(3);
    expect(cmds[0]).toContain("9.1.");
    expect(cmds[0]).toContain("6.9.2024");
    expect(cmds[1]).toContain("9.2.");
    expect(cmds[1]).toContain("Decreto nº 9.507/2018");
    expect(cmds[1]).toContain("Lei 9.188/2017");
    expect(cmds[1]).toContain("item 9.2 desta deliberação");
    expect(cmds[2]).toContain("9.3.");
    expect(sliced.dossieMarkdown).not.toContain("- 9.2024");
    expect(sliced.dossieMarkdown).not.toContain("- 9.188/2017");
    expect(sliced.dossieMarkdown).not.toContain("- 9.507/2018");
    expect(sliced.dossieMarkdown).not.toContain("- 9.2 desta deliberação");

    const topicSlices = splitIntoTopicSlices(tcuVoto);
    const titles = topicSlices.map((s) => s.title);
    expect(titles).toContain("1. Do Parcelamento do Objeto");
    expect(titles).toContain("3. Conclusão Técnica");
    expect(titles.some((t) => t.startsWith("2. Trata-se"))).toBe(false);
    expect(titles.every((t) => t.length <= 80)).toBe(true);
  });

  it("REG-06e (TCE-CE 5743/2026 & TCDF 1859/2023): Dispositivo TCE-CE ancorado em ACORDAM sem RELATOR: e Quórum com nominatas", () => {
    const tceCeText = [
      "RELATOR: CONSELHEIRO ALFA",
      "PROCESSO Nº 05743/2026",
      "RELATÓRIO",
      "Trata-se de representação sobre licitação municipal.",
      "VOTO",
      "Acolho o parecer técnico.",
      "ACORDAM os Conselheiros do Tribunal Pleno, à unanimidade, em julgar procedente a representação.",
      "Votaram os Conselheiros Alfa, Beta e Gama.",
    ].join("\n");

    const tceSliced = sliceAcordaoAnatomically(
      {
        tribunal: "TCE-CE",
        numero: "5743",
        ano: 2026,
        dispositivo: "RELATOR: CONSELHEIRO ALFA\nPROCESSO Nº 05743/2026",
        rawText: tceCeText,
      },
      { court: "TCE-CE" }
    );

    expect(tceSliced.layers.layer_5A_operative_commands[0]).toMatch(/^ACORDAM\b/i);
    expect(tceSliced.layers.layer_5A_operative_commands[0]).not.toContain("RELATOR:");
    expect(tceSliced.layers.layer_6A_closing_quorum.quorum).toBe("Unânime");
    expect(tceSliced.layers.layer_6A_closing_quorum.votos).toContain("Votaram os Conselheiros");

    const tcdfSliced = sliceAcordaoAnatomically(
      {
        tribunal: "TCDF",
        numero: "1859",
        ano: 2023,
        dataSessao: "2023-05-10",
        rawText:
          "DECISÃO Nº 1859/2023\nO Tribunal decidiu aprovar o edital.\nParticiparam da votação: Conselheiros Delta, Épsilon e Zeta.",
      },
      { court: "TCDF" }
    );

    expect(tcdfSliced.layers.layer_6A_closing_quorum.quorum).not.toBe("NAO_INFORMADO");
    expect(tcdfSliced.layers.layer_6A_closing_quorum.votos).toContain("Participaram da votação:");
  });
});

describe("Spoke E1 — FIX-08: Precisão de regime_detected, isStateItEntity() e TCE-CE 2026", () => {
  it("REG-07a (RE 1298647 STF): exclui blocos AM. CURIAE. da inferência de LEI_13303_ESTATAIS", () => {
    const partes = [
      "RECTE.(S): ORGAO_CONTRATANTE",
      "RECDO.(A/S): PARTE_RECORRIDA",
      "AM. CURIAE.: SERPRO - SERVIÇO FEDERAL DE PROCESSAMENTO DE DADOS",
      "ADV.(A/S): ADVOGADO_GENERICO",
      "AM. CURIAE.: PETROBRAS - PETRÓLEO BRASILEIRO S.A. (Lei 13.303/2016)",
      "AM. CURIAE.: CAIXA ECONÔMICA FEDERAL",
    ].join("\n");

    const stripped = stripAmicusCuriaeBlocks(partes);
    expect(stripped).toContain("ORGAO_CONTRATANTE");
    expect(stripped).not.toContain("SERPRO");
    expect(stripped).not.toContain("PETROBRAS");
    expect(stripped).not.toContain("CAIXA");

    const sliced = sliceAcordaoAnatomically(
      {
        tribunal: "STF",
        numero: "1298647",
        ano: 2025,
        entidade: partes,
        rawText: [
          partes,
          "EMENTA: Recurso extraordinário. Responsabilidade subsidiária na terceirização. Art. 121 da Lei 14.133/2021.",
          "V O T O",
          "Fixa-se tese sobre fiscalização contratual sob a Lei 14.133/2021.",
        ].join("\n"),
      },
      { court: "STF" }
    );

    expect(sliced.layers.layer_1B_entity_regime.isStateItEntity).toBe(false);
    expect(sliced.layers.layer_1B_entity_regime.regimeLegal).toBe("LEI_14133_ADM_DIRETA");
    expect(sliced.layers.layer_1B_entity_regime.regimeLegal).not.toBe("LEI_13303_ESTATAIS");
  });

  it("REG-07b: isStateItEntity() reconhece exclusivamente estatais de TIC e rejeita Caixa/Petrobras/BNDES/Estados", () => {
    expect(isStateItEntity("PRODEPA")).toBe(true);
    expect(isStateItEntity("SERPRO")).toBe(true);
    expect(isStateItEntity("DATAPREV")).toBe(true);
    expect(isStateItEntity("BBTS")).toBe(true);
    expect(isStateItEntity("PRODESP")).toBe(true);

    expect(isStateItEntity("CAIXA ECONÔMICA FEDERAL")).toBe(false);
    expect(isStateItEntity("Caixa Economica Federal")).toBe(false);
    expect(isStateItEntity("PETROBRAS")).toBe(false);
    expect(isStateItEntity("Petróleo Brasileiro S.A. - Petrobras")).toBe(false);
    expect(isStateItEntity("BNDES")).toBe(false);
    expect(isStateItEntity("ORGAO_A")).toBe(false);
    expect(isStateItEntity("MUNICIPIO_GENERICO")).toBe(false);
  });

  it("REG-07c (TCE-CE 4949/2026): promove colegiado genérico 'ACÓRDÃO' ou vazio via Tribunal Pleno / Pleno Virtual / Câmaras no conteudo", () => {
    const padding = "Relatório detalhado sobre licitação e contratação pública. ".repeat(20); // > 1100 chars
    const hits: RawJurisSearchResult[] = [
      {
        id: "TCE-CE-Acórdão-4949-2026",
        court: "TCE-CE",
        colegiado: "ACÓRDÃO",
        ano: 2026,
        tese: "Licitação pública — decisão em Pleno Virtual.",
        rawPayload: {
          nmtipodocumento: "ACÓRDÃO",
          conteudo: `${padding}\nSessão Ordinária do Pleno Virtual.\nACORDAM os Conselheiros do Tribunal Pleno em conhecer.`,
        },
      },
      {
        id: "TCE-CE-Acórdão-4950-2026",
        court: "TCE-CE",
        colegiado: "",
        ano: 2026,
        tese: "Licitação pública — julgamento na 2ª Câmara.",
        rawPayload: {
          nmtipodocumento: "ACÓRDÃO",
          conteudo: `${padding}\nSessão da 2ª Câmara.\nACORDAM os Conselheiros da 2ª Câmara em aprovar.`,
        },
      },
    ];

    expect(classifyTcHit(hits[0]!, "TCE-CE").bucket).toBe("plenario");
    expect(classifyTcHit(hits[1]!, "TCE-CE").bucket).toBe("camaras");

    const { triage } = triageTcPrecedents(hits, "licitação pública", "compare", "TCE-CE");
    expect(triage.counts.plenario).toBe(1);
    expect(triage.counts.camaras).toBe(1);
    expect(triage.counts.nao_classificado).toBe(0);
  });
});
