// ============================================================================
// Helper de Flags CLI para o domínio docs (--no-radar, --generate-audit-docx)
// Mantém src/cli/index.ts com folga segura abaixo de 500 linhas (Lei 9).
// ============================================================================

import { resolve } from "node:path";
import { VERSION } from "../constants/index.ts";
import {
  compileAttackChallengeDocx,
  formatGenerateAuditDocxSyntheticResult,
  generateAuditDocx,
  generateAuditDocxFromMarkdown,
  validateGenerateAuditInputExclusivity,
} from "../tools/audit.ts";
import { safeReadJsonFile } from "../utils/json.ts";
import { buildSummaryMcpEnvelope } from "../utils/mcp_hybrid_output.ts";
import { parseCliMetadataHygieneFlags } from "../utils/openxml/metadata_hygiene_contract.ts";

export function parseIncludeRadarFlag(args: readonly string[]): boolean | undefined {
  if (args.includes("--no-radar")) {
    return false;
  }
  return undefined;
}

export function parseRadarOnlyFlag(args: readonly string[]): boolean | undefined {
  if (args.includes("--radar-only")) {
    return true;
  }
  return undefined;
}

function readFlagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || !args[idx + 1] || args[idx + 1].startsWith("--")) {
    return undefined;
  }
  return args[idx + 1];
}

export async function runGenerateAuditDocxCli(args: readonly string[]): Promise<void> {
  const auditJsonFlag = readFlagValue(args, "--audit-json");
  const stateFlag = readFlagValue(args, "--state");
  const markdownPath = readFlagValue(args, "--markdown");
  const documentType = readFlagValue(args, "--document-type");
  const processoId = readFlagValue(args, "--processo-id");
  const perspective = readFlagValue(args, "--perspective");
  const title = readFlagValue(args, "--title");
  const outPath = readFlagValue(args, "--out");
  const flagIdx = args.includes("--generate-audit-docx")
    ? args.indexOf("--generate-audit-docx")
    : args.indexOf("--generate-audit");

  let auditJsonPath: string | undefined = auditJsonFlag ?? stateFlag;
  if (
    !auditJsonPath &&
    !markdownPath &&
    flagIdx !== -1 &&
    args[flagIdx + 1] &&
    !args[flagIdx + 1].startsWith("--")
  ) {
    auditJsonPath = args[flagIdx + 1];
  }

  if (!outPath) {
    console.error(
      "Erro: Parâmetro obrigatório ausente para --generate-audit-docx: --out (junto de --audit-json ou --markdown)."
    );
    process.exit(1);
  }

  const formatIdx =
    args.indexOf("--format") !== -1 ? args.indexOf("--format") : args.indexOf("-f");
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
    const validated = validateGenerateAuditInputExclusivity({
      auditJsonPath,
      markdownPath,
      documentType,
      processoId,
      perspective,
      title,
    });

    if (validated.mode === "markdown") {
      const res = await generateAuditDocxFromMarkdown(validated.markdownPath, outPath, {
        documentType: validated.documentType,
        processoId: validated.processoId,
        perspective: validated.perspective,
        title: validated.title,
        outputFormat,
        metadataHygiene,
      });
      console.log(buildSummaryMcpEnvelope(formatGenerateAuditDocxSyntheticResult(res)).json);
      return;
    }

    const rawAudit = safeReadJsonFile(resolve(validated.auditJsonPath));
    if (rawAudit?.document_type === "BID_CHALLENGE_REPRESENTATION") {
      const res = await compileAttackChallengeDocx(rawAudit, outPath, {
        outputFormat,
        metadataHygiene,
      });
      console.log(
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
      return;
    }

    const res = await generateAuditDocx(validated.auditJsonPath, outPath, {
      outputFormat,
      metadataHygiene,
    });
    console.log(buildSummaryMcpEnvelope(formatGenerateAuditDocxSyntheticResult(res)).json);
  } catch (err: any) {
    console.error(`Erro: ${err.message}`);
    process.exit(1);
  }
}
