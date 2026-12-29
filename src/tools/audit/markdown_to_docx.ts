// ============================================================================
// Orquestrador de Compilação Direta MD -> DOCX/PDF em generate_audit_docx
// docgov-engine v2.0.10 — src/tools/audit/markdown_to_docx.ts
// Exclusividade mútua fail-fast (auditJsonPath vs. markdownPath) e higiene OpenXML.
// ============================================================================

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  assertDocxMetadataHygiene,
  type DocxMetadataHygieneOptions,
  type MetadataHygieneProfile,
} from "../../utils/openxml/metadata_hygiene_contract.ts";
import { sanitizeDocxMetadataBuffer } from "../../utils/openxml/metadata_sanitizer.ts";
import {
  assertDocGovCaseScope,
  isValidDocGovCaseScope,
} from "../../utils/paths.ts";
import {
  convertDocxToPdf,
  measureOutputArtifactSizes,
  resolveOutputPaths,
  safeUnlink,
} from "../../utils/pdf_exporter.ts";
import {
  buildAuditMarkdownDocxBuffer,
  type AuditMarkdownDocumentType,
  type AuditMarkdownPerspective,
} from "./markdown_to_docx_xml.ts";

export type { AuditMarkdownDocumentType, AuditMarkdownPerspective };

export interface GenerateAuditMarkdownOptions {
  documentType?: AuditMarkdownDocumentType;
  processoId?: string;
  perspective?: AuditMarkdownPerspective;
  title?: string;
  outputFormat?: "docx" | "pdf" | "both";
  pdfTimeoutMs?: number;
  metadataHygiene?: DocxMetadataHygieneOptions;
}

export interface ValidateGenerateAuditInputParams {
  auditJsonPath?: string;
  markdownPath?: string;
  documentType?: string;
  perspective?: string;
  title?: string;
  processoId?: string;
}

export type ValidatedGenerateAuditInput =
  | { mode: "json"; auditJsonPath: string }
  | {
      mode: "markdown";
      markdownPath: string;
      documentType: AuditMarkdownDocumentType;
      perspective?: AuditMarkdownPerspective;
      processoId?: string;
      title?: string;
    };

const VALID_MD_DOC_TYPES = new Set<string>(["AUDIT_REPORT", "COMPETITIVE_INTEL"]);
const VALID_PERSPECTIVES = new Set<string>(["ATAQUE", "DEFESA"]);

export function validateGenerateAuditInputExclusivity(
  params: ValidateGenerateAuditInputParams
): ValidatedGenerateAuditInput {
  const hasJson =
    typeof params.auditJsonPath === "string" && params.auditJsonPath.trim().length > 0;
  const hasMd =
    typeof params.markdownPath === "string" && params.markdownPath.trim().length > 0;

  if (hasJson && hasMd) {
    throw new Error(
      "Erro de contrato em generate_audit_docx: informe apenas UM de 'auditJsonPath' ou 'markdownPath' (parâmetros mutuamente exclusivos)."
    );
  }
  if (!hasJson && !hasMd) {
    throw new Error(
      "Erro de contrato em generate_audit_docx: informe exatamente UM de 'auditJsonPath' ou 'markdownPath'."
    );
  }

  if (hasJson) {
    if (
      params.documentType !== undefined ||
      params.perspective !== undefined ||
      params.title !== undefined ||
      params.processoId !== undefined
    ) {
      throw new Error(
        "Erro de contrato em generate_audit_docx: 'documentType', 'processoId', 'perspective' e 'title' são exclusivos do modo 'markdownPath'."
      );
    }
    return { mode: "json", auditJsonPath: params.auditJsonPath!.trim() };
  }

  const docType = params.documentType ?? "AUDIT_REPORT";
  if (!VALID_MD_DOC_TYPES.has(docType)) {
    throw new Error(
      `Erro de contrato em generate_audit_docx: documentType inválido '${docType}' no modo Markdown. Valores permitidos: 'AUDIT_REPORT' | 'COMPETITIVE_INTEL'.`
    );
  }

  if (params.perspective !== undefined && !VALID_PERSPECTIVES.has(params.perspective)) {
    throw new Error(
      `Erro de contrato em generate_audit_docx: perspective inválida '${params.perspective}'. Valores permitidos: 'ATAQUE' | 'DEFESA'.`
    );
  }

  return {
    mode: "markdown",
    markdownPath: params.markdownPath!.trim(),
    documentType: docType as AuditMarkdownDocumentType,
    ...(params.perspective ? { perspective: params.perspective as AuditMarkdownPerspective } : {}),
    ...(params.processoId !== undefined ? { processoId: params.processoId } : {}),
    ...(params.title !== undefined ? { title: params.title } : {}),
  };
}

export async function generateAuditDocxFromMarkdown(
  markdownPath: string,
  outputPath: string,
  options?: GenerateAuditMarkdownOptions
): Promise<{
  success: boolean;
  outputPath: string;
  pdf_path?: string;
  docx_size_bytes?: number;
  pdf_size_bytes?: number;
  document_type: AuditMarkdownDocumentType;
  metadata_hygiene_profile?: MetadataHygieneProfile;
  metadata_hygiene_total_time_minutes?: number;
  message: string;
}> {
  const resolvedMd = resolve(markdownPath);
  const resolvedOutput = resolve(outputPath);

  const hygiene = assertDocxMetadataHygiene(options?.metadataHygiene, {
    allowCommentsPolicy: false,
    context: "generate_audit_docx.metadata_hygiene",
  });

  if (!isValidDocGovCaseScope(resolvedOutput)) {
    assertDocGovCaseScope(resolvedOutput, "generate_audit_docx");
  }

  const outputFormat = options?.outputFormat || "docx";
  if (!["docx", "pdf", "both"].includes(outputFormat)) {
    throw new Error(
      `Formato de saída inválido: '${outputFormat}'. Formatos suportados: 'docx', 'pdf' ou 'both'.`
    );
  }

  const documentType = options?.documentType ?? "AUDIT_REPORT";
  if (!VALID_MD_DOC_TYPES.has(documentType)) {
    throw new Error(
      `documentType inválido '${documentType}' no modo Markdown. Valores permitidos: 'AUDIT_REPORT' | 'COMPETITIVE_INTEL'.`
    );
  }
  if (options?.perspective !== undefined && !VALID_PERSPECTIVES.has(options.perspective)) {
    throw new Error(
      `perspective inválida '${options.perspective}'. Valores permitidos: 'ATAQUE' | 'DEFESA'.`
    );
  }

  if (!existsSync(resolvedMd)) {
    throw new Error(`Arquivo Markdown não encontrado: ${resolvedMd}`);
  }

  const markdown = readFileSync(resolvedMd, "utf-8").normalize("NFC");
  if (!markdown.trim()) {
    throw new Error(`Arquivo Markdown vazio: ${resolvedMd}`);
  }

  const rawBuffer = await buildAuditMarkdownDocxBuffer(markdown, {
    documentType,
    processoId: options?.processoId,
    perspective: options?.perspective,
    title: options?.title,
  });

  const sanitized = hygiene
    ? await sanitizeDocxMetadataBuffer(rawBuffer, hygiene, {
        outputPath: resolvedOutput,
        allowCommentsPolicy: false,
      })
    : undefined;
  const finalBuffer = sanitized ? sanitized.buffer : rawBuffer;

  const outPaths = resolveOutputPaths(resolvedOutput, outputFormat);
  const outDir = dirname(outPaths.primaryOutputPath);
  if (!existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true });
  }

  let pdfPath: string | undefined;
  try {
    writeFileSync(outPaths.docxPath, finalBuffer);

    if (outputFormat === "pdf" || outputFormat === "both") {
      const pdfRes = await convertDocxToPdf(outPaths.docxPath, outPaths.pdfPath, {
        timeoutMs: options?.pdfTimeoutMs,
      });
      pdfPath = pdfRes.pdfPath;
    }
  } finally {
    if (outPaths.isExclusivePdf && outPaths.tempDocxPath) {
      await safeUnlink(outPaths.tempDocxPath);
    }
  }
  const artifactSizes = measureOutputArtifactSizes(outPaths, pdfPath);

  const label =
    documentType === "COMPETITIVE_INTEL"
      ? "Parecer de Inteligência Competitiva"
      : "Relatório de Auditoria";
  const finalMessage =
    outputFormat === "pdf" && pdfPath
      ? `${label} (.pdf) gerado via Markdown em: ${pdfPath}`
      : outputFormat === "both" && pdfPath
        ? `${label} (.docx e .pdf) gerados via Markdown.`
        : `${label} (.docx) gerado via Markdown.`;

  return {
    success: true,
    outputPath: outPaths.primaryOutputPath,
    document_type: documentType,
    ...(pdfPath ? { pdf_path: pdfPath } : {}),
    ...artifactSizes,
    ...(sanitized
      ? {
          metadata_hygiene_profile: sanitized.profile,
          metadata_hygiene_total_time_minutes: sanitized.total_time_minutes,
        }
      : {}),
    message: finalMessage,
  };
}
