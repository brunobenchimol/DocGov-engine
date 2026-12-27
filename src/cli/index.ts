import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname, basename } from "node:path";
import { VERSION } from "../constants/index.ts";
import {
  bootstrapCase,
  formatBootstrapCaseSyntheticResult,
  buildBootstrapCaseHybridEnvelope,
} from "../tools/bootstrap.ts";
import {
  inspectDoc,
  inspectDocx,
  formatInspectDocSyntheticResult,
  formatInspectDocxSyntheticResult,
  buildInspectHybridEnvelope,
} from "../tools/inspect.ts";
import {
  buildDocxTemplate,
  formatBuildDocxTemplateSyntheticResult,
} from "../tools/build_template.ts";
import {
  generateAuditDocx,
  formatGenerateAuditDocxSyntheticResult,
  compileDefenseCounterReasoningDocx,
  compileAttackChallengeDocx,
} from "../tools/audit.ts";
import {
  processDocument,
  formatFillDocxTemplateSyntheticResult,
} from "../tools/fill_template.ts";
import { buildSummaryMcpEnvelope } from "../utils/mcp_hybrid_output.ts";
import {
  generateTechnicalNoteDocx,
  formatTechnicalNoteSyntheticResult,
  createTechnicalNoteDataFromDiff,
} from "../tools/technical_note.ts";
import { handleConnectorsCli, handleMaintenanceCli } from "./connectors_cli.ts";
import { handleContractsCli } from "./contracts_cli.ts";
import { parseIncludeRadarFlag } from "./docs_cli_flags.ts";
import { printCliHelp } from "./help.ts";
import { computeStructuralDiff } from "../core/structural_diff.ts";
import { safeReadJsonFile } from "../utils/json.ts";
import { parseCliMetadataHygieneFlags } from "../utils/openxml/metadata_hygiene_contract.ts";
import type { TechnicalNoteData } from "../types/index.ts";

// ============================================================================
// Modo CLI (Linha de Comando)
// ============================================================================

export async function runCli(args: string[]) {
  if (args.includes("--version") || args.includes("-v")) {
    console.log(`docgov-engine v${VERSION}`);
    return;
  }

  // 0b) Modos de Manutenção e Atualização (--dump-spec, --dump-spec-dir, --internal-bg-copy, --update)
  if (await handleMaintenanceCli(args)) {
    return;
  }

  if (args.includes("--help") || args.includes("-h")) {
    printCliHelp();
    return;
  }

  // 0d) Modos Gen5 de Fiscalização Contratual e Governança de ARP (audit-contract, govern-arp)
  if (await handleContractsCli(args)) {
    return;
  }

  // 0b) Modo --bootstrap-case
  if (args.includes("--bootstrap-case")) {
    const caseDirIdx = args.indexOf("--case-dir");
    const uploadsDirIdx = args.indexOf("--uploads-dir");
    const renameMapIdx = args.indexOf("--rename-map");
    const bootstrapIdx = args.indexOf("--bootstrap-case");
    const wait = args.includes("--wait");

    let caseDir: string | undefined;
    if (caseDirIdx !== -1 && args[caseDirIdx + 1]) {
      caseDir = args[caseDirIdx + 1];
    } else if (
      args[bootstrapIdx + 1] &&
      !args[bootstrapIdx + 1].startsWith("--")
    ) {
      caseDir = args[bootstrapIdx + 1];
    }

    const uploadsDir =
      uploadsDirIdx !== -1 ? args[uploadsDirIdx + 1] : undefined;

    let fileRenameMap: Record<string, string> | undefined;
    if (renameMapIdx !== -1 && args[renameMapIdx + 1]) {
      try {
        fileRenameMap = JSON.parse(args[renameMapIdx + 1]);
      } catch {
        console.error(
          "Aviso: Falha ao interpretar --rename-map como JSON válido."
        );
      }
    }

    if (!caseDir) {
      console.error(
        "Erro: Informe o diretório do caso usando --case-dir <dir>."
      );
      process.exit(1);
    }

    try {
      const res = await bootstrapCase(caseDir, uploadsDir, {
        waitBackground: wait,
        detachedCli: !wait,
        fileRenameMap,
        includeRadar: parseIncludeRadarFlag(args),
      });
      const envelope = await buildBootstrapCaseHybridEnvelope(res, caseDir);
      console.log(envelope.json);
    } catch (err: any) {
      console.error(`Erro: ${err.message}`);
      process.exit(1);
    }
    return;
  }

  // 0d) Conectores Externos (PNCP e Jurisprudência v1.4.0)
  if (await handleConnectorsCli(args)) {
    return;
  }

  // 1) Modo --inspect ou --file
  if (args.includes("--inspect") || args.includes("--file")) {
    const inspectIdx = args.indexOf("--inspect");
    const fileIdx = args.indexOf("--file");
    const docxIdx = args.indexOf("--docx");
    const sourceIdx = args.indexOf("--source");
    const outIdx = args.indexOf("--out");
    const compact = args.includes("--compact");

    let filePath: string | undefined;
    if (fileIdx !== -1 && args[fileIdx + 1] && !args[fileIdx + 1].startsWith("--")) {
      filePath = args[fileIdx + 1];
    } else if (docxIdx !== -1 && args[docxIdx + 1] && !args[docxIdx + 1].startsWith("--")) {
      filePath = args[docxIdx + 1];
    } else if (sourceIdx !== -1 && args[sourceIdx + 1] && !args[sourceIdx + 1].startsWith("--")) {
      filePath = args[sourceIdx + 1];
    } else if (inspectIdx !== -1 && args[inspectIdx + 1] && !args[inspectIdx + 1].startsWith("--")) {
      filePath = args[inspectIdx + 1];
    }

    const outPath = outIdx !== -1 ? args[outIdx + 1] : undefined;

    const diffIdx = args.indexOf("--diff");
    let compareWithPath: string | undefined;
    if (diffIdx !== -1 && args[diffIdx + 1] && !args[diffIdx + 1].startsWith("--")) {
      compareWithPath = args[diffIdx + 1];
    }

    if (!filePath) {
      console.error("Erro: Informe o caminho do arquivo (.docx ou .pdf) após --inspect ou --file.");
      process.exit(1);
    }

    try {
      const emitBimodal = Boolean(outPath || compact);
      const res = await inspectDoc(filePath, outPath, compact, {
        compareWithPath,
        deferMarkdownWrite: emitBimodal,
        includeRadar: parseIncludeRadarFlag(args),
      });
      if (emitBimodal) {
        const envelope = await buildInspectHybridEnvelope({
          filePath,
          outputPath: outPath ? resolve(outPath) : undefined,
          inspection: res,
          deferWrite: true,
        });
        console.log(envelope.json);
      } else {
        console.log(JSON.stringify(res));
      }
    } catch (err: any) {
      console.error(`Erro: ${err.message}`);
      process.exit(1);
    }
    return;
  }

  // 2) Modo --build-template
  if (args.includes("--build-template")) {
    const sourceIdx = args.indexOf("--source");
    const manifestIdx = args.indexOf("--manifest");
    const outIdx = args.indexOf("--out");

    if (sourceIdx === -1 || manifestIdx === -1 || outIdx === -1) {
      console.error(
        "Erro: Parâmetros obrigatórios para --build-template: --source, --manifest e --out."
      );
      process.exit(1);
    }

    const saveToRegistry = args.includes("--save-to-registry");
    const templateIdIdx = args.indexOf("--template-id");
    const templateId =
      templateIdIdx !== -1 ? args[templateIdIdx + 1] : undefined;

    try {
      const res = await buildDocxTemplate(
        args[sourceIdx + 1],
        args[manifestIdx + 1],
        args[outIdx + 1],
        { saveToRegistry, templateId }
      );
      const synthetic = formatBuildDocxTemplateSyntheticResult(args[outIdx + 1], res);
      console.log(buildSummaryMcpEnvelope(synthetic).json);
    } catch (err: any) {
      console.error(`Erro: ${err.message}`);
      process.exit(1);
    }
    return;
  }

  // 2b) Modo --generate-audit / --generate-audit-docx
  if (
    args.includes("--generate-audit-docx") ||
    args.includes("--generate-audit")
  ) {
    const auditJsonIdx = args.indexOf("--audit-json");
    const stateIdx = args.indexOf("--state");
    const outIdx = args.indexOf("--out");
    const flagIdx = args.includes("--generate-audit-docx")
      ? args.indexOf("--generate-audit-docx")
      : args.indexOf("--generate-audit");

    let auditJsonPath: string | undefined;
    if (auditJsonIdx !== -1 && args[auditJsonIdx + 1]) {
      auditJsonPath = args[auditJsonIdx + 1];
    } else if (stateIdx !== -1 && args[stateIdx + 1]) {
      auditJsonPath = args[stateIdx + 1];
    } else if (
      flagIdx !== -1 &&
      args[flagIdx + 1] &&
      !args[flagIdx + 1].startsWith("--")
    ) {
      auditJsonPath = args[flagIdx + 1];
    }

    const outPath = outIdx !== -1 ? args[outIdx + 1] : undefined;

    if (!auditJsonPath || !outPath) {
      console.error(
        "Erro: Parâmetros obrigatórios para --generate-audit-docx: --audit-json e --out."
      );
      process.exit(1);
    }

    const formatIdx =
      args.indexOf("--format") !== -1
        ? args.indexOf("--format")
        : args.indexOf("-f");
    const explicitFormat =
      formatIdx !== -1 && ["docx", "pdf", "both"].includes(args[formatIdx + 1])
        ? (args[formatIdx + 1] as "docx" | "pdf" | "both")
        : undefined;
    const outputFormat =
      explicitFormat || (outPath.toLowerCase().endsWith(".pdf") ? "pdf" : undefined);

    try {
      const metadataHygiene = parseCliMetadataHygieneFlags(args, {
        allowCommentsPolicy: false,
        context: "generate_audit_docx.metadata_hygiene",
      });
      const rawAudit = safeReadJsonFile(resolve(auditJsonPath));
      if (rawAudit?.document_type === "BID_CHALLENGE_REPRESENTATION") {
        const res = await compileAttackChallengeDocx(rawAudit, outPath, { outputFormat, metadataHygiene });
        console.log(
          buildSummaryMcpEnvelope({
            status: "success",
            engine_version: VERSION,
            document_type: "BID_CHALLENGE_REPRESENTATION",
            outputPath: res.outputPath,
            ...(res.pdf_path ? { pdf_path: res.pdf_path } : {}),
            ...(res.metadata_hygiene_profile ? { metadata_hygiene_profile: res.metadata_hygiene_profile } : {}),
            ...(res.metadata_hygiene_total_time_minutes !== undefined ? { metadata_hygiene_total_time_minutes: res.metadata_hygiene_total_time_minutes } : {}),
            message: res.message,
            next_step_hint: "Peca de impugnacao compilada em output/.",
          }).json
        );
        return;
      }
      const res = await generateAuditDocx(auditJsonPath, outPath, {
        outputFormat,
        metadataHygiene,
      });
      console.log(buildSummaryMcpEnvelope(formatGenerateAuditDocxSyntheticResult(res)).json);
    } catch (err: any) {
      console.error(`Erro: ${err.message}`);
      process.exit(1);
    }
    return;
  }

  // 2c) Modo --diff-report
  if (args.includes("--diff-report")) {
    const oldIdx = args.indexOf("--old");
    const newIdx = args.indexOf("--new");
    const outIdx = args.indexOf("--out");
    const dataIdx = args.indexOf("--data");
    const flagIdx = args.indexOf("--diff-report");

    let oldPath: string | undefined = oldIdx !== -1 ? args[oldIdx + 1] : undefined;
    let newPath: string | undefined = newIdx !== -1 ? args[newIdx + 1] : undefined;
    let outPath: string | undefined = outIdx !== -1 ? args[outIdx + 1] : undefined;
    let dataPath: string | undefined = dataIdx !== -1 ? args[dataIdx + 1] : undefined;

    // Argumentos posicionais: --diff-report <old> <new> <out>
    if (!oldPath && args[flagIdx + 1] && !args[flagIdx + 1].startsWith("--")) {
      oldPath = args[flagIdx + 1];
      if (args[flagIdx + 2] && !args[flagIdx + 2].startsWith("--")) {
        newPath = args[flagIdx + 2];
        if (args[flagIdx + 3] && !args[flagIdx + 3].startsWith("--")) {
          outPath = args[flagIdx + 3];
        }
      }
    }

    if (!oldPath || !newPath || !outPath) {
      console.error(
        "Erro: Parâmetros obrigatórios para --diff-report: --old <base>, --new <revisado> e --out <nota.docx>."
      );
      process.exit(1);
    }

    const formatIdx =
      args.indexOf("--format") !== -1
        ? args.indexOf("--format")
        : args.indexOf("-f");
    const explicitFormat =
      formatIdx !== -1 && ["docx", "pdf", "both"].includes(args[formatIdx + 1])
        ? (args[formatIdx + 1] as "docx" | "pdf" | "both")
        : undefined;
    const outputFormat =
      explicitFormat || (outPath.toLowerCase().endsWith(".pdf") ? "pdf" : undefined);

    try {
      const resolvedOld = resolve(oldPath);
      const resolvedNew = resolve(newPath);

      const oldInspection = await inspectDoc(resolvedOld, undefined, true);
      const newInspection = await inspectDoc(resolvedNew, undefined, true);
      const diff = computeStructuralDiff(oldInspection, newInspection, resolvedOld, resolvedNew);

      let noteData: TechnicalNoteData;

      if (dataPath) {
        const resolvedData = resolve(dataPath);
        const raw = safeReadJsonFile(resolvedData);
        noteData = createTechnicalNoteDataFromDiff(diff, resolvedOld, resolvedNew, raw);
      } else {
        noteData = createTechnicalNoteDataFromDiff(diff, resolvedOld, resolvedNew);
      }

      const metadataHygiene = parseCliMetadataHygieneFlags(args, {
        allowCommentsPolicy: false,
        context: "generate_technical_note_docx.metadata_hygiene",
      });
      const res = await generateTechnicalNoteDocx(noteData, outPath, {
        outputFormat,
        metadataHygiene,
      });
      console.log(buildSummaryMcpEnvelope(formatTechnicalNoteSyntheticResult(res)).json);
    } catch (err: any) {
      console.error(`Erro: ${err.message}`);
      process.exit(1);
    }
    return;
  }

  // 2d) Modo --generate-technical-note
  if (args.includes("--generate-technical-note")) {
    const noteJsonIdx = args.indexOf("--note-json");
    const stateIdx = args.indexOf("--state");
    const outIdx = args.indexOf("--out");
    const flagIdx = args.indexOf("--generate-technical-note");

    let noteJsonPath: string | undefined;
    if (noteJsonIdx !== -1 && args[noteJsonIdx + 1]) {
      noteJsonPath = args[noteJsonIdx + 1];
    } else if (stateIdx !== -1 && args[stateIdx + 1]) {
      noteJsonPath = args[stateIdx + 1];
    } else if (
      flagIdx !== -1 &&
      args[flagIdx + 1] &&
      !args[flagIdx + 1].startsWith("--")
    ) {
      noteJsonPath = args[flagIdx + 1];
    }

    const outPath = outIdx !== -1 ? args[outIdx + 1] : undefined;

    if (!noteJsonPath || !outPath) {
      console.error(
        "Erro: Parâmetros obrigatórios para --generate-technical-note: --note-json <nota.json> e --out <nota.docx>."
      );
      process.exit(1);
    }

    const formatIdx =
      args.indexOf("--format") !== -1
        ? args.indexOf("--format")
        : args.indexOf("-f");
    const explicitFormat =
      formatIdx !== -1 && ["docx", "pdf", "both"].includes(args[formatIdx + 1])
        ? (args[formatIdx + 1] as "docx" | "pdf" | "both")
        : undefined;
    const outputFormat =
      explicitFormat || (outPath.toLowerCase().endsWith(".pdf") ? "pdf" : undefined);

    try {
      const metadataHygiene = parseCliMetadataHygieneFlags(args, {
        allowCommentsPolicy: false,
        context: "generate_technical_note_docx.metadata_hygiene",
      });
      const rawNote = safeReadJsonFile(resolve(noteJsonPath));
      if (rawNote?.document_type === "LEGAL_COUNTER_REASONING") {
        const res = await compileDefenseCounterReasoningDocx(rawNote, outPath, { outputFormat, metadataHygiene });
        console.log(
          buildSummaryMcpEnvelope({
            status: "success",
            engine_version: VERSION,
            document_type: "LEGAL_COUNTER_REASONING",
            outputPath: res.outputPath,
            ...(res.pdf_path ? { pdf_path: res.pdf_path } : {}),
            ...(res.metadata_hygiene_profile ? { metadata_hygiene_profile: res.metadata_hygiene_profile } : {}),
            ...(res.metadata_hygiene_total_time_minutes !== undefined ? { metadata_hygiene_total_time_minutes: res.metadata_hygiene_total_time_minutes } : {}),
            message: res.message,
            next_step_hint: "Contrarrazoes compiladas em output/.",
          }).json
        );
        return;
      }
      const res = await generateTechnicalNoteDocx(noteJsonPath, outPath, {
        outputFormat,
        metadataHygiene,
      });
      console.log(buildSummaryMcpEnvelope(formatTechnicalNoteSyntheticResult(res)).json);
    } catch (err: any) {
      console.error(`Erro: ${err.message}`);
      process.exit(1);
    }
    return;
  }

  // 3) Modo --inject / --template
  const templateIdx = args.indexOf("--template");
  const stateIdx = args.indexOf("--state");
  const outIdx = args.indexOf("--out");
  const noAutoInspect = args.includes("--no-auto-inspect");

  if (templateIdx === -1 || stateIdx === -1 || outIdx === -1) {
    console.error(
      "Erro: Parâmetros obrigatórios ausentes: --template, --state e --out."
    );
    process.exit(1);
  }

  const formatIdx =
    args.indexOf("--format") !== -1
      ? args.indexOf("--format")
      : args.indexOf("-f");
  const explicitFormat =
    formatIdx !== -1 && ["docx", "pdf", "both"].includes(args[formatIdx + 1])
      ? (args[formatIdx + 1] as "docx" | "pdf" | "both")
      : undefined;
  const outPath = args[outIdx + 1];
  const outputFormat =
    explicitFormat || (outPath?.toLowerCase().endsWith(".pdf") ? "pdf" : undefined);

  try {
    const metadataHygiene = parseCliMetadataHygieneFlags(args, {
      allowCommentsPolicy: true,
      context: "fill_docx_template.metadata_hygiene",
    });
    const res = await processDocument(
      args[templateIdx + 1],
      args[stateIdx + 1],
      args[outIdx + 1],
      { autoInspect: !noAutoInspect, outputFormat, metadataHygiene }
    );
    console.log(buildSummaryMcpEnvelope(formatFillDocxTemplateSyntheticResult(res)).json);
  } catch (err: any) {
    console.error(`Erro: ${err.message}`);
    process.exit(1);
  }
}

