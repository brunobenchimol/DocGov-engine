// ============================================================================
// Carregadores Dinâmicos (Lazy import()) por Domínio MCP
// REGRA ESTRITA (Refinamento #2): zero imports estáticos de módulos de domínio.
// ============================================================================

import { VERSION } from "../constants/index.ts";
import { safeReadJsonFile } from "../utils/json.ts";
import { resolveWorkspacePath } from "../utils/paths.ts";
import { buildSummaryMcpEnvelope } from "../utils/mcp_hybrid_output.ts";
import { assertDocxMetadataHygiene } from "../utils/openxml/metadata_hygiene_contract.ts";
import {
  normalizeMcpDomains,
  type McpDomainSlug,
} from "./domain_router.ts";

export interface McpToolTextResponse {
  content: Array<{ type: "text"; text: string }>;
}

const DOCS_TOOL_NAMES = new Set([
  "bootstrap_case",
  "inspect_doc",
  "build_docx_template",
  "fill_docx_template",
  "generate_audit_docx",
  "generate_technical_note_docx",
]);

const MARKET_TOOL_NAMES = new Set(["fetch_pncp", "search_pncp"]);

const JURIS_TOOL_NAMES = new Set(["search_juris", "fetch_juris"]);

const AUDIT_TOOL_NAMES = new Set([
  "docgov_audit_contract_execution",
  "audit_contract_execution",
  "docgov_govern_arp",
  "govern_arp",
  "docgov_evaluate_bidding_proposals",
  "evaluate_bidding_proposals",
  "docgov_audit_direct_contracting",
  "audit_direct_contracting",
  "docgov_audit_demo_regime",
  "audit_demo_regime",
  "docgov_audit_engineering_works",
  "audit_engineering_works",
  "docgov_audit_contract_lifecycle",
]);

function mcpTextResponse(text: string): McpToolTextResponse {
  return { content: [{ type: "text", text }] };
}

/**
 * Carrega sob demanda exclusivamente as definições puras dos domínios ativos,
 * em ordem determinística (docs, market, juris, audit).
 */
export async function loadDomainToolDefinitions(
  domains: readonly McpDomainSlug[]
): Promise<any[]> {
  const ordered = normalizeMcpDomains(domains);
  const tools: any[] = [];

  for (const domain of ordered) {
    if (domain === "docs") {
      const { DOCS_TOOL_DEFINITIONS } = await import("./tools_definition_docs.ts");
      tools.push(...DOCS_TOOL_DEFINITIONS);
    } else if (domain === "market") {
      const { PNCP_TOOL_DEFINITIONS } = await import("./tools_definition_pncp.ts");
      tools.push(...PNCP_TOOL_DEFINITIONS);
    } else if (domain === "juris") {
      const { JURIS_TOOL_DEFINITIONS } = await import("./tools_definition_juris.ts");
      tools.push(...JURIS_TOOL_DEFINITIONS);
    } else if (domain === "audit") {
      const { AUDIT_TOOL_DEFINITIONS } = await import("./tools_definition_audit.ts");
      tools.push(...AUDIT_TOOL_DEFINITIONS);
    }
  }

  return tools;
}

async function dispatchDocsTool(
  toolName: string,
  toolArgs: Record<string, any>
): Promise<McpToolTextResponse | null> {
  if (toolName === "bootstrap_case") {
    const {
      bootstrapCase,
      buildBootstrapCaseHybridEnvelope,
    } = await import("../tools/bootstrap.ts");
    const { caseDir, uploadsDir, fileRenameMap, includeRadar, radarOnly } = toolArgs as {
      caseDir: string;
      uploadsDir?: string;
      fileRenameMap?: Record<string, string>;
      includeRadar?: boolean; radarOnly?: boolean;
    };
    const resolvedCaseDir = resolveWorkspacePath(caseDir);
    const resolvedUploadsDir = uploadsDir ? resolveWorkspacePath(uploadsDir) : undefined;
    const res = await bootstrapCase(resolvedCaseDir, resolvedUploadsDir, {
      fileRenameMap, includeRadar, radarOnly,
    });
    const envelope = await buildBootstrapCaseHybridEnvelope(res, resolvedCaseDir);
    return mcpTextResponse(envelope.json);
  }

  if (toolName === "inspect_doc") {
    const { inspectDoc, buildInspectHybridEnvelope } = await import("../tools/inspect.ts");
    const rawPath = toolArgs.filePath || toolArgs.docxPath;
    if (!rawPath) {
      throw new Error("Parâmetro obrigatório 'filePath' não fornecido.");
    }
    const resolvedPath = resolveWorkspacePath(rawPath);
    const resolvedOutput = toolArgs.outputPath ? resolveWorkspacePath(toolArgs.outputPath) : undefined;
    const resolvedCompare = toolArgs.compareWithPath ? resolveWorkspacePath(toolArgs.compareWithPath) : undefined;
    const res = await inspectDoc(resolvedPath, resolvedOutput, toolArgs.compact ?? true, {
      compareWithPath: resolvedCompare,
      deferMarkdownWrite: true,
      includeRadar: toolArgs.includeRadar,
    });
    const envelope = await buildInspectHybridEnvelope({
      filePath: resolvedPath,
      outputPath: resolvedOutput,
      inspection: res,
      deferWrite: true,
    });
    return mcpTextResponse(envelope.json);
  }

  if (toolName === "build_docx_template") {
    const {
      buildDocxTemplate,
      formatBuildDocxTemplateSyntheticResult,
    } = await import("../tools/build_template.ts");
    const { sourcePath, manifestPath, outputPath, saveToRegistry, templateId } = toolArgs;
    const resolvedSource = resolveWorkspacePath(sourcePath);
    const resolvedManifest = resolveWorkspacePath(manifestPath);
    const resolvedOutput = resolveWorkspacePath(outputPath);
    const res = await buildDocxTemplate(resolvedSource, resolvedManifest, resolvedOutput, {
      saveToRegistry,
      templateId,
    });
    return mcpTextResponse(
      buildSummaryMcpEnvelope(formatBuildDocxTemplateSyntheticResult(resolvedOutput, res)).json
    );
  }

  if (toolName === "fill_docx_template") {
    const {
      processDocument,
      formatFillDocxTemplateSyntheticResult,
    } = await import("../tools/fill_template.ts");
    const {
      templatePath,
      statePath,
      outputPath,
      autoInspect,
      outputFormat,
      highlightPlaceholders,
      comments,
      metadata_hygiene,
    } = toolArgs;
    const result = await processDocument(
      resolveWorkspacePath(templatePath),
      resolveWorkspacePath(statePath),
      resolveWorkspacePath(outputPath),
      {
        autoInspect,
        outputFormat,
        highlightPlaceholders,
        comments,
        metadataHygiene: metadata_hygiene,
      }
    );
    return mcpTextResponse(
      buildSummaryMcpEnvelope(formatFillDocxTemplateSyntheticResult(result)).json
    );
  }

  if (toolName === "generate_audit_docx") {
    const {
      generateAuditDocx,
      generateAuditDocxFromMarkdown,
      validateGenerateAuditInputExclusivity,
      formatGenerateAuditDocxSyntheticResult,
      compileAttackChallengeDocx,
    } = await import("../tools/audit.ts");
    const {
      auditJsonPath,
      markdownPath,
      documentType,
      processoId,
      perspective,
      title,
      outputPath,
      outputFormat,
      metadata_hygiene,
    } = toolArgs;
    assertDocxMetadataHygiene(metadata_hygiene, {
      allowCommentsPolicy: false,
      context: "generate_audit_docx.metadata_hygiene",
    });
    const validated = validateGenerateAuditInputExclusivity({
      auditJsonPath,
      markdownPath,
      documentType,
      processoId,
      perspective,
      title,
    });
    const resolvedOutput = resolveWorkspacePath(outputPath);
    if (validated.mode === "markdown") {
      const resolvedMd = resolveWorkspacePath(validated.markdownPath);
      const mdRes = await generateAuditDocxFromMarkdown(resolvedMd, resolvedOutput, {
        documentType: validated.documentType,
        processoId: validated.processoId,
        perspective: validated.perspective,
        title: validated.title,
        outputFormat,
        metadataHygiene: metadata_hygiene,
      });
      return mcpTextResponse(
        buildSummaryMcpEnvelope(formatGenerateAuditDocxSyntheticResult(mdRes)).json
      );
    }
    const resolvedAuditJson = resolveWorkspacePath(validated.auditJsonPath);
    const rawData = safeReadJsonFile(resolvedAuditJson);
    if (rawData?.document_type === "BID_CHALLENGE_REPRESENTATION") {
      const res = await compileAttackChallengeDocx(rawData, resolvedOutput, {
        outputFormat,
        metadataHygiene: metadata_hygiene,
      });
      return mcpTextResponse(
        buildSummaryMcpEnvelope({
          status: "success",
          engine_version: VERSION,
          document_type: "BID_CHALLENGE_REPRESENTATION",
          outputPath: res.outputPath,
          ...(res.pdf_path ? { pdf_path: res.pdf_path } : {}),
          ...(res.metadata_hygiene_profile
            ? { metadata_hygiene_profile: res.metadata_hygiene_profile }
            : {}),
          ...(res.metadata_hygiene_total_time_minutes !== undefined
            ? { metadata_hygiene_total_time_minutes: res.metadata_hygiene_total_time_minutes }
            : {}),
          message: res.message,
          next_step_hint: "Peca de impugnacao compilada em output/.",
        }).json
      );
    }
    const result = await generateAuditDocx(resolvedAuditJson, resolvedOutput, {
      outputFormat,
      metadataHygiene: metadata_hygiene,
    });
    return mcpTextResponse(
      buildSummaryMcpEnvelope(formatGenerateAuditDocxSyntheticResult(result)).json
    );
  }

  if (toolName === "generate_technical_note_docx") {
    const {
      generateTechnicalNoteDocx,
      formatTechnicalNoteSyntheticResult,
      createTechnicalNoteDataFromDiff,
    } = await import("../tools/technical_note.ts");
    const { noteJsonPath, oldPath, newPath, outputPath, outputFormat, metadata_hygiene } = toolArgs;
    assertDocxMetadataHygiene(metadata_hygiene, {
      allowCommentsPolicy: false,
      context: "generate_technical_note_docx.metadata_hygiene",
    });
    if (!outputPath) {
      throw new Error(
        "Parâmetro obrigatório 'outputPath' não fornecido para generate_technical_note_docx."
      );
    }
    const resolvedOutput = resolveWorkspacePath(outputPath);
    let result;
    if (oldPath && newPath) {
      const { inspectDoc } = await import("../tools/inspect.ts");
      const { computeStructuralDiff } = await import("../core/structural_diff.ts");
      const resolvedOld = resolveWorkspacePath(oldPath);
      const resolvedNew = resolveWorkspacePath(newPath);
      const oldInspection = resolvedOld.toLowerCase().endsWith(".json")
        ? safeReadJsonFile(resolvedOld)
        : await inspectDoc(resolvedOld, undefined, true);
      const newInspection = resolvedNew.toLowerCase().endsWith(".json")
        ? safeReadJsonFile(resolvedNew)
        : await inspectDoc(resolvedNew, undefined, true);
      const diff = computeStructuralDiff(oldInspection, newInspection, resolvedOld, resolvedNew);
      const baseData = noteJsonPath ? safeReadJsonFile(resolveWorkspacePath(noteJsonPath)) : undefined;
      const noteData = createTechnicalNoteDataFromDiff(diff, resolvedOld, resolvedNew, baseData);
      result = await generateTechnicalNoteDocx(noteData, resolvedOutput, {
        outputFormat,
        metadataHygiene: metadata_hygiene,
      });
    } else if (noteJsonPath) {
      const rawNoteData = safeReadJsonFile(resolveWorkspacePath(noteJsonPath));
      if (rawNoteData?.document_type === "LEGAL_COUNTER_REASONING") {
        const { compileDefenseCounterReasoningDocx } = await import("../tools/audit.ts");
        const res = await compileDefenseCounterReasoningDocx(rawNoteData, resolvedOutput, {
          outputFormat,
          metadataHygiene: metadata_hygiene,
        });
        return mcpTextResponse(
          buildSummaryMcpEnvelope({
            status: "success",
            engine_version: VERSION,
            document_type: "LEGAL_COUNTER_REASONING",
            outputPath: res.outputPath,
            ...(res.pdf_path ? { pdf_path: res.pdf_path } : {}),
            ...(res.metadata_hygiene_profile
              ? { metadata_hygiene_profile: res.metadata_hygiene_profile }
              : {}),
            ...(res.metadata_hygiene_total_time_minutes !== undefined
              ? { metadata_hygiene_total_time_minutes: res.metadata_hygiene_total_time_minutes }
              : {}),
            message: res.message,
            next_step_hint: "Contrarrazoes compiladas em output/.",
          }).json
        );
      }
      result = await generateTechnicalNoteDocx(
        rawNoteData || resolveWorkspacePath(noteJsonPath),
        resolvedOutput,
        { outputFormat, metadataHygiene: metadata_hygiene }
      );
    } else {
      throw new Error(
        "Parâmetro obrigatório ausente: forneça 'noteJsonPath' OU o par 'oldPath' e 'newPath' para generate_technical_note_docx."
      );
    }
    return mcpTextResponse(
      buildSummaryMcpEnvelope(formatTechnicalNoteSyntheticResult(result)).json
    );
  }

  return null;
}

async function dispatchMarketTool(
  toolName: string,
  toolArgs: Record<string, any>,
  docsActive: boolean
): Promise<McpToolTextResponse | null> {
  if (toolName === "fetch_pncp") {
    const {
      fetchPncpContract,
      buildFetchPncpHybridEnvelope,
    } = await import("../tools/pncp.ts");
    const { caseDir, pncpIdOrUrl, shortname } = toolArgs;
    if (!caseDir) {
      throw new Error("Parâmetro obrigatório 'caseDir' não fornecido para fetch_pncp.");
    }
    if (!pncpIdOrUrl) {
      throw new Error("Parâmetro obrigatório 'pncpIdOrUrl' não fornecido para fetch_pncp.");
    }
    const resolvedCaseDir = resolveWorkspacePath(caseDir);
    const inspectDocument = docsActive
      ? (await import("../tools/inspect.ts")).inspectDoc
      : undefined;
    const result = await fetchPncpContract(resolvedCaseDir, pncpIdOrUrl, {
      shortname,
      inspectDocument,
    });
    const envelope = await buildFetchPncpHybridEnvelope(result);
    return mcpTextResponse(envelope.json);
  }

  if (toolName === "search_pncp") {
    const {
      searchPncpContracts,
      buildSearchPncpHybridEnvelope,
    } = await import("../tools/pncp.ts");
    const { caseDir, query, status, uf, modalidade, limit } = toolArgs;
    if (!caseDir) {
      throw new Error("Parâmetro obrigatório 'caseDir' não fornecido para search_pncp.");
    }
    if (!query) {
      throw new Error("Parâmetro obrigatório 'query' não fornecido para search_pncp.");
    }
    const resolvedCaseDir = resolveWorkspacePath(caseDir);
    const result = await searchPncpContracts(resolvedCaseDir, query, {
      status,
      uf,
      modalidade,
      limit,
    });
    const envelope = await buildSearchPncpHybridEnvelope(result);
    return mcpTextResponse(envelope.json);
  }

  return null;
}

async function dispatchJurisTool(
  toolName: string,
  toolArgs: Record<string, any>
): Promise<McpToolTextResponse | null> {
  if (toolName === "search_juris") {
    if (!toolArgs.query) {
      throw new Error("Parâmetro obrigatório 'query' não fornecido para search_juris.");
    }
    const {
      searchJuris,
      buildSearchJurisHybridEnvelope,
    } = await import("../tools/juris/index.ts");
    const res = await searchJuris({
      query: toolArgs.query,
      caseDir: toolArgs.caseDir,
      courts: toolArgs.courts,
      uf: toolArgs.uf,
      sphere: toolArgs.sphere,
      stance: toolArgs.stance,
      regime: toolArgs.regime,
      colegiado: toolArgs.colegiado,
      limit: toolArgs.limit,
      force_live: toolArgs.force_live === true,
      triage_mode: toolArgs.triage_mode,
      client_sphere: toolArgs.client_sphere,
      client_regime: toolArgs.client_regime,
    });
    const envelope = await buildSearchJurisHybridEnvelope({
      fileResult: res.fileResult,
      mdPath: res.mdPath,
      mdContent: res.mdContent,
      waveNumber: res.waveNumber,
      waveMdPath: res.waveMdPath,
      waveMdContent: res.waveMdContent,
      baseDir: process.cwd(),
      currentHits: res.currentHits,
    });
    return mcpTextResponse(envelope.json);
  }

  if (toolName === "fetch_juris") {
    if (!toolArgs.acordaoIdOrUrl) {
      throw new Error("Parâmetro obrigatório 'acordaoIdOrUrl' não fornecido para fetch_juris.");
    }
    const {
      fetchJuris,
      buildFetchJurisHybridEnvelope,
    } = await import("../tools/juris/index.ts");
    const res = await fetchJuris({
      acordaoIdOrUrl: toolArgs.acordaoIdOrUrl,
      ...(toolArgs.court ? { court: toolArgs.court } : {}),
      caseDir: toolArgs.caseDir,
      shortname: toolArgs.shortname,
      topicFilter: toolArgs.topicFilter,
      stance: toolArgs.stance,
      ...(toolArgs.colegiado ? { colegiado: toolArgs.colegiado } : {}),
      ...(toolArgs.date_hint ? { date_hint: toolArgs.date_hint } : {}),
      force_live: toolArgs.force_live === true,
      deferMarkdownWrite: true,
      client_sphere: toolArgs.client_sphere,
      client_regime: toolArgs.client_regime,
    });
    const envelope = await buildFetchJurisHybridEnvelope({
      result: res,
      deferWrite: true,
    });
    return mcpTextResponse(envelope.json);
  }

  return null;
}

/**
 * Roteia chamadas MCP carregando dinamicamente somente módulos do domínio ativo.
 */
export async function dispatchDomainToolCall(
  toolName: string,
  toolArgs: Record<string, any>,
  activeDomains: readonly McpDomainSlug[]
): Promise<McpToolTextResponse | null> {
  if (DOCS_TOOL_NAMES.has(toolName) && activeDomains.includes("docs")) {
    return dispatchDocsTool(toolName, toolArgs);
  }
  if (MARKET_TOOL_NAMES.has(toolName) && activeDomains.includes("market")) {
    return dispatchMarketTool(toolName, toolArgs, activeDomains.includes("docs"));
  }
  if (JURIS_TOOL_NAMES.has(toolName) && activeDomains.includes("juris")) {
    return dispatchJurisTool(toolName, toolArgs);
  }
  if (AUDIT_TOOL_NAMES.has(toolName) && activeDomains.includes("audit")) {
    const { dispatchModularTool } = await import("./tool_dispatchers.ts");
    return dispatchModularTool(toolName, toolArgs);
  }
  return null;
}
