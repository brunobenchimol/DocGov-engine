// ============================================================================
// Fatiador Anatômico de Acórdãos e Trava Anti-Alucinação (docgov-engine v1.4.0)
// Decomposição nas 6 Macro-Partes / 10 Sub-Camadas com Topic-Aware Windowing
// ============================================================================

import type {
  AnatomicalLayers,
  ClientRegime,
  ClientSphere,
  SlicedDossierResult,
  TopicSectionSlice,
  JurisStance,
  JurisRegimeDetected,
} from "./types.ts";
import { hasProcurementContext, isStateItEntity } from "./statutory_bridge.ts";
import { classifyDecisionOutcome } from "./relevance_scorer.ts";
import {
  detectAguSpeciesFromHit,
  evaluateAguRelationalEfficacy,
} from "./agu_relational_evaluator.ts";
import {
  generateFullAnatomicalMarkdown,
  generateSlicedDossierMarkdown,
  truncateCleanBoundary,
} from "./anatomical_markdown.ts";

export { truncateCleanBoundary };

/**
 * Remove tags HTML, entidades HTML e quebras redundantes.
 */
export function cleanHtmlAndNormalize(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Validação estrita de autenticidade (Trava Anti-Alucinação de Jurisprudência).
 */
export function assertAuthenticAcordao(
  exists: boolean,
  acordaoIdOrUrl: string,
  court: string = "TCU"
): void {
  if (!exists) {
    throw new Error(
      `[ANTI_HALLUCINATION_BLOCK] O julgado '${acordaoIdOrUrl}' NÃO EXISTE na base oficial do ${court}. É terminantemente proibido citar acórdãos não verificados. Execute 'search_juris' para localizar precedentes reais e verificados.`
    );
  }
}

/**
 * Divide texto longo em blocos de tópicos identificados por cabeçalhos ou numerais romanos/decimais.
 */
export function splitIntoTopicSlices(text: string): TopicSectionSlice[] {
  if (!text) return [];
  const lines = text.split("\n");
  const slices: TopicSectionSlice[] = [];
  let currentTitle = "Visão Geral";
  let currentBuffer: string[] = [];

  const topicHeaderRegex = /^(?:\s*)(?:[IVXLCDM]{1,6}|[0-9]{1,2}(?:\.[0-9]{1,2})?)\s*[-–.]\s+(.+)$/i;

  for (const line of lines) {
    const trimmed = line.trim();
    const match = trimmed.match(topicHeaderRegex);
    if (match && trimmed.length < 120 && !trimmed.endsWith(",")) {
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

/**
 * Decompõe um acórdão nas 6 Macro-Partes e 10 Sub-Camadas Anatômicas.
 */
export function sliceAcordaoAnatomically(
  rawInput: any,
  options: {
    court?: string;
    topicFilter?: string;
    stance?: JurisStance;
    fullRelLink?: string;
    client_sphere?: ClientSphere;
    client_regime?: ClientRegime;
  } = {}
): SlicedDossierResult {
  const court = options.court || rawInput.tribunal || rawInput.court || "TCU";
  const obj = typeof rawInput === "object" && rawInput !== null ? rawInput : {};
  const rawText =
    typeof rawInput === "string"
      ? rawInput
      : typeof obj.rawText === "string"
      ? obj.rawText
      : typeof obj.inteiroTeorTexto === "string"
      ? obj.inteiroTeorTexto
      : typeof obj.inteiro_teor_texto === "string"
      ? obj.inteiro_teor_texto
      : typeof obj.conteudo === "string"
      ? obj.conteudo
      : typeof obj.texto === "string"
      ? obj.texto
      : "";

  // 1A. Metadados & Jurisdição
  const numeroMatch = rawText.match(/ACÓRDÃO\s+(?:Nº\s*)?(\d+)\/(\d{4})/i);
  const numero =
    obj.numero ||
    obj.numeroAcordao ||
    obj.NUMACORDAO ||
    (numeroMatch ? numeroMatch[1] : "S/N");
  const rawAnoCandidate =
    obj.ano ??
    obj.anoAcordao ??
    (obj.ANOACORDAO ? parseInt(String(obj.ANOACORDAO), 10) : undefined) ??
    (numeroMatch ? parseInt(numeroMatch[2], 10) : undefined);
  const ano =
    rawAnoCandidate !== undefined && Number.isFinite(Number(rawAnoCandidate))
      ? Number(rawAnoCandidate)
      : undefined;
  const colegiado =
    obj.colegiado ||
    obj.COLEGIADO ||
    rawText.match(/TCU\s*-\s*(Plenário|1ª Câmara|2ª Câmara)/i)?.[1] ||
    rawText.match(/\b(Advogado-Geral da União|CNLCA|CGU|CONUNI)\b/i)?.[1] ||
    rawText.match(/\b(\d+[ªa]\s*Turma|Tribunal\s+Pleno|Seção\s+Especializada)\b/i)?.[1] ||
    (court === "AGU" ? "Advogado-Geral da União" : "Plenário");
  const procClean = obj.PROC ? cleanHtmlAndNormalize(String(obj.PROC)) : undefined;
  const processo =
    obj.processo ||
    procClean ||
    rawText.match(/Processo\s*[:\s]*([0-9./-]+)/i)?.[1] ||
    "N/A";
  const relator =
    obj.relator ||
    obj.RELATOR ||
    obj.AUTORTESE ||
    rawText.match(/Relator\s*[:\s]*([^\n\r]+)/i)?.[1] ||
    rawText.match(/(?:Ministr[oa]|Relator[a]?)\s*[:\s]*([A-ZÁÉÍÓÚÂÊÔÃÕÇ\s]{4,40})/i)?.[1] ||
    "Ministro Relator";
  const dataSessao =
    obj.dataSessao ||
    obj.data ||
    obj.DATASESSAO ||
    obj.DATASESSAOFORMATADA ||
    rawText.match(/Data\s*da\s*Sessão\s*[:\s]*([^\n\r]+)/i)?.[1];

  // 1B. Perfil da Entidade & Regime Legal
  const rawEntidade = Array.isArray(obj.ENTIDADE)
    ? obj.ENTIDADE.join("; ")
    : obj.ENTIDADE;
  const entidade =
    obj.unidadeJurisdicionada ||
    obj.entidade ||
    rawEntidade ||
    rawText.match(/Unidade\s+Jurisdicionada\s*[:\s]*([^\n\r]+)/i)?.[1] ||
    "NAO_INFORMADA";
  const fullContent = `${rawText} ${obj.relatorio || obj.RELATORIO || ""} ${
    obj.voto || obj.VOTO || ""
  } ${obj.sumario || obj.SUMARIO || ""} ${
    obj.enunciado || obj.ENUNCIADO || ""
  }`;
  const isItEntity = isStateItEntity(entidade);
  const procurementCtx = hasProcurementContext(fullContent);
  const mentions13303 = /\b(13\.?303|rilc)\b/i.test(fullContent) || (isItEntity && procurementCtx);
  const regimeLegal: JurisRegimeDetected = mentions13303
    ? "LEI_13303_ESTATAIS"
    : /\b14\.?133\b/i.test(fullContent)
    ? "LEI_14133_ADM_DIRETA"
    : /^(TST|STJ|STF)$/i.test(court) && !procurementCtx
    ? "NAO_APLICAVEL"
    : "NAO_IDENTIFICADO";

  // 2A. Indexação / Tags
  let indexingTags: string[] = [];
  const rawIndexacao = obj.indexacao || obj.INDEXACAO;
  if (Array.isArray(rawIndexacao)) {
    indexingTags = rawIndexacao.map(String);
  } else if (typeof rawIndexacao === "string") {
    indexingTags = rawIndexacao.split(/[;.\n]+/).map((s: string) => s.trim()).filter((s: string) => s.length > 2);
  } else {
    const tagMatch = rawText.match(/^(?:[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9\s/,-]+\.\s*){2,}/m);
    if (tagMatch) {
      indexingTags = tagMatch[0].split(".").map((s) => s.trim()).filter((s) => s.length > 2);
    }
  }

  // 2B. Enunciado / Tese Fixada
  const enunciadoTese = cleanHtmlAndNormalize(
    obj.enunciado ||
      obj.ENUNCIADO ||
      obj.sumario ||
      obj.SUMARIO ||
      obj.tese ||
      obj.ementa ||
      obj.EMENTA ||
      obj.ASSUNTO ||
      rawText.match(/(?:E\s*M\s*E\s*N\s*T\s*A|EMENTA|SUMÁRIO)\s*[:\s]*([\s\S]*?)(?=R\s*E\s*L\s*A\s*T\s*Ó\s*R\s*I\s*O|RELATÓRIO|V\s*O\s*T\s*O|VOTO|A\s*C\s*Ó\s*R\s*D\s*Ã\s*O|ACÓRDÃO)/i)?.[1] ||
      "Tese jurídica fixada nos autos."
  );

  // 3. Relatório (3A, 3B, 3C)
  const relatorioRaw = cleanHtmlAndNormalize(
    obj.relatorio ||
      obj.RELATORIO ||
      obj.EXCERTO ||
      rawText.match(/(?:R\s*E\s*L\s*A\s*T\s*Ó\s*R\s*I\s*O|RELATÓRIO|Vistos,\s*relatados[\s\S]*?)([\s\S]*?)(?=V\s*O\s*T\s*O|VOTO|ACÓRDÃO|A\s*C\s*Ó\s*R\s*D\s*Ã\s*O|$)/i)?.[0] ||
      rawText.match(/RELATÓRIO[\s\S]*?(?=VOTO|ACÓRDÃO|$)/i)?.[0] ||
      ""
  );
  let factualControversy = "";
  let defenseArguments = "";
  let technicalUnitAnalysis = "";

  const alegaMatch = relatorioRaw.match(/(?:ALEGAÇÕES|HISTÓRICO|DOS FATOS|OBJETO DA REPRESENTAÇÃO)[\s\S]*?(?=MANIFESTAÇÃO|OITIVA|EXAME TÉCNICO|ANÁLISE|$)/i);
  factualControversy = alegaMatch ? alegaMatch[0].trim() : relatorioRaw.slice(0, 1500);

  const defesaMatch = relatorioRaw.match(/(?:MANIFESTAÇÃO D[OA]|OITIVA PRÉVIA|ESCLARECIMENTOS|JUSTIFICATIVAS)[\s\S]*?(?=EXAME TÉCNICO|ANÁLISE TÉCNICA|CONCLUSÃO|$)/i);
  defenseArguments = defesaMatch ? defesaMatch[0].trim() : "";

  const audTiMatch = relatorioRaw.match(/(?:EXAME TÉCNICO|ANÁLISE TÉCNICA|PARECER DA (?:AUDTI|SEFTI|SELOG|UNIDADE TÉCNICA))[\s\S]*?(?=CONCLUSÃO|PROPOSTA DE ENCAMINHAMENTO|$)/i);
  technicalUnitAnalysis =
    audTiMatch ? audTiMatch[0].trim() : (obj.UNIDADETECNICA ? `Unidade Técnica: ${cleanHtmlAndNormalize(obj.UNIDADETECNICA)}` : "");

  // 4A. Fundamentação / Ratio Decidendi
  const votoRaw = cleanHtmlAndNormalize(
    obj.voto ||
      obj.VOTO ||
      rawText.match(/(?:V\s*O\s*T\s*O|VOTO|FUNDAMENTAÇÃO|I\s*-\s*CONHECIMENTO)[\s\S]*?(?=ISTO\s+POSTO|ACORDAM|\n\s*(?:A\s*C\s*Ó\s*R\s*D\s*Ã\s*O|ACÓRDÃO)\s*(?:Nº|\n|:)|$)/i)?.[0] ||
      rawText.match(/VOTO[\s\S]*?(?=\n\s*(?:A\s*C\s*Ó\s*R\s*D\s*Ã\s*O|ACÓRDÃO)|$)/i)?.[0] ||
      ""
  );
  const ratioDecidendi = votoRaw;

  // 5A. Dispositivo / Moduladores
  const rawDispositivo = obj.dispositivo || obj.DISPOSITIVO || obj.conclusao || obj.CONCLUSAO || "";
  const acordaoRaw = cleanHtmlAndNormalize(
    obj.acordao ||
      obj.ACORDAO ||
      rawDispositivo ||
      rawText.match(/(?:ISTO\s+POSTO[\s\S]*?)?(?:ACORDAM[\s\S]*?|A\s*C\s*Ó\s*R\s*D\s*Ã\s*O[\s\S]*?|ACÓRDÃO[\s\S]*|D\s*E\s*C\s*I\s*S\s*Ã\s*O[\s\S]*)$/i)?.[0] ||
      rawText.match(/ACÓRDÃO[\s\S]*$/i)?.[0] ||
      ""
  );
  const operativeCommands: string[] = [];
  const itemMatches = acordaoRaw.match(/\b9\.\d+[\s\S]*?(?=\b9\.\d+|$)/g);
  if (itemMatches && itemMatches.length > 0) {
    for (const m of itemMatches) {
      operativeCommands.push(m.trim());
    }
  } else if (/ACORDAM/i.test(acordaoRaw)) {
    const acordamMatch = acordaoRaw.match(/ACORDAM[\s\S]*?(?=(?:Bras[íi]lia|Firmado|\n\s*Ministr[oa]|$))/i);
    operativeCommands.push(acordamMatch ? acordamMatch[0].trim() : acordaoRaw.slice(0, 800));
  } else if (rawDispositivo) {
    operativeCommands.push(cleanHtmlAndNormalize(rawDispositivo));
  } else if (acordaoRaw.length > 0) {
    operativeCommands.push(acordaoRaw.slice(0, 800));
  } else {
    operativeCommands.push(enunciadoTese.slice(0, 800));
  }
  const outcomeSummary = classifyDecisionOutcome(acordaoRaw, enunciadoTese, court);

  // 6A. Quórum de Fecho & Eficácia Relacional (AGU) + Vigência
  const isAgu = court === "AGU" || /AGU/i.test(court);
  const isUnanime = /\b(unânime|unanimidade)\b/i.test(acordaoRaw);
  const aguFailSafeNote =
    "Eficácia condicionada à esfera federal e ao regime de direito público (não presumida)";

  const rawRevogado = obj.revogado;
  const rawVigente = obj.VIGENTE ?? obj.vigente;
  const isRevokedFlag =
    rawRevogado === true ||
    rawRevogado === "1" ||
    rawVigente === false ||
    String(rawVigente).toLowerCase() === "false";
  const hasVigenciaMeta = rawRevogado !== undefined || rawVigente !== undefined;
  if (hasVigenciaMeta) {
    const vigenciaTag = isRevokedFlag ? "VIGÊNCIA: REVOGADA/NÃO VIGENTE" : "VIGÊNCIA: VIGENTE";
    if (!indexingTags.some((t) => t.toUpperCase().includes("VIGÊNCIA:"))) {
      indexingTags.push(vigenciaTag);
    }
  }

  let closingQuorum: AnatomicalLayers["layer_6A_closing_quorum"];
  if (isAgu) {
    const species = detectAguSpeciesFromHit({
      id: obj.id ? String(obj.id) : undefined,
      numero: String(numero),
      colegiado,
      indexacao: indexingTags.join("; "),
      rawPayload: obj,
    });
    const rel = evaluateAguRelationalEfficacy(
      species,
      options.client_sphere,
      options.client_regime
    );
    const isOmittedProfile =
      rel.client_sphere === "NAO_INFORMADA" || rel.client_regime === "NAO_INFORMADO";
    const quorumText = isOmittedProfile ? aguFailSafeNote : rel.justificativa;
    const votosBase = isOmittedProfile
      ? rel.justificativa
      : rel.is_binding
      ? `Eficácia vinculante ativa (${rel.eficacia_label})`
      : rel.downgraded
      ? `Downgrade automático para ${rel.eficacia_label}`
      : `Orientação consultiva (${rel.eficacia_label})`;
    const vigenciaSuffix = hasVigenciaMeta
      ? isRevokedFlag
        ? " | Status: REVOGADO/NÃO VIGENTE"
        : " | Status: VIGENTE"
      : "";
    closingQuorum = {
      quorum: quorumText,
      votos: `${votosBase}${vigenciaSuffix}`,
      data: dataSessao || (ano !== undefined ? String(ano) : undefined),
      client_sphere: rel.client_sphere,
      client_regime: rel.client_regime,
      eficacia_relacional: rel.eficacia_label,
      justificativa_relacional: rel.justificativa,
    };
  } else {
    const quorum = obj.QUORUM
      ? cleanHtmlAndNormalize(obj.QUORUM)
      : isUnanime
      ? "Unânime"
      : "NAO_INFORMADO";
    const baseVotos = isUnanime
      ? "Votação unânime dos membros do colegiado"
      : "NAO_INFORMADO";
    const vigenciaSuffix = hasVigenciaMeta
      ? isRevokedFlag
        ? " | Vigência: NÃO VIGENTE/REVOGADA"
        : " | Vigência: VIGENTE"
      : "";
    closingQuorum = {
      quorum,
      votos: hasVigenciaMeta ? `${baseVotos}${vigenciaSuffix}` : baseVotos,
      data: dataSessao || (ano !== undefined ? String(ano) : undefined),
    };
  }

  const layers: AnatomicalLayers = {
    layer_1A_metadata: {
      tribunal: court,
      colegiado,
      numero: String(numero),
      ...(ano !== undefined ? { ano } : {}),
      processo,
      relator,
      dataSessao,
    },
    layer_1B_entity_regime: {
      entidade,
      regimeLegal,
      isStateItEntity: isItEntity,
    },
    layer_2A_indexing_tags: indexingTags,
    layer_2B_enunciado_tese: enunciadoTese,
    layer_3A_factual_controversy: factualControversy,
    layer_3B_defense_arguments: defenseArguments,
    layer_3C_technical_unit_analysis: technicalUnitAnalysis,
    layer_4A_ratio_decidendi: ratioDecidendi,
    layer_5A_operative_commands: operativeCommands,
    outcome_summary: outcomeSummary,
    layer_6A_closing_quorum: closingQuorum,
  };

  // Topic-Aware Windowing (Estágio 2 vs Estágio 3)
  const allTopicSlices = [
    ...splitIntoTopicSlices(relatorioRaw),
    ...splitIntoTopicSlices(votoRaw),
  ];

  const filterTerms = options.topicFilter
    ? options.topicFilter.toLowerCase().split(/[|,\s]+/).filter((t) => t.length > 2)
    : [];

  const matchedSections: TopicSectionSlice[] = [];
  if (filterTerms.length > 0) {
    for (const slice of allTopicSlices) {
      const lower = slice.rawText.toLowerCase();
      if (filterTerms.some((term) => lower.includes(term))) {
        matchedSections.push(slice);
      }
    }
  }

  // Gera Markdown de Estágio 2 (Dossiê Fatiado)
  const anoPart = ano !== undefined ? `-${ano}` : "";
  const canonicalId = `ACORDAO-${court}-${numero}${anoPart}-${colegiado.toUpperCase().replace(/\s+/g, "_")}`;
  const dossieMarkdown = generateSlicedDossierMarkdown(
    canonicalId,
    layers,
    matchedSections,
    options.topicFilter,
    options.fullRelLink
  );

  // Gera Markdown de Estágio 3 (Inteiro Teor Estruturado)
  const fullMarkdown = generateFullAnatomicalMarkdown(canonicalId, layers, relatorioRaw, votoRaw, acordaoRaw);

  return {
    layers,
    topicsMatched: matchedSections.length,
    matchedSections,
    dossieMarkdown,
    fullMarkdown,
  };
}
