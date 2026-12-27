// ============================================================================
// Helpers de Artefatos Markdown & Envelope Híbrido de inspect_doc (Lei 2 Bimodal)
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import { writeFileSafeSync } from "../../utils/fs_safe_io.ts";
import { formatCompactMcpPath } from "../../utils/json.ts";
import {
  buildHybridMcpEnvelope,
  buildSummaryMcpEnvelope,
  type BuiltMcpEnvelope,
  type CompanionWriteItem,
} from "../../utils/mcp_hybrid_output.ts";
import type {
  DocxInspectionResult,
  InspectDocSyntheticResult,
  InspectResult,
} from "../../types/index.ts";
import { formatInspectDocSyntheticResult } from "./document_pipelines.ts";
import { toShortDocPath } from "../../utils/paths.ts";
import { sanitizeControlChars } from "../../utils/text.ts";

const TRANSIENT_AUDIT_MD = Symbol("docgov_transient_audit_md");
const TRANSIENT_DOSSIE_MD = Symbol("docgov_transient_dossie_md");
const TRANSIENT_FULL_CONTENT_MD = Symbol("docgov_transient_full_content_md");

export function attachTransientInspectMarkdown(
  target: DocxInspectionResult,
  auditMd?: string,
  dossieMd?: string,
  fullContentMd?: string
): void {
  if (auditMd !== undefined) {
    Object.defineProperty(target, TRANSIENT_AUDIT_MD, {
      value: auditMd,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
  if (dossieMd !== undefined) {
    Object.defineProperty(target, TRANSIENT_DOSSIE_MD, {
      value: dossieMd,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
  if (fullContentMd !== undefined) {
    Object.defineProperty(target, TRANSIENT_FULL_CONTENT_MD, {
      value: fullContentMd,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
}

export function readTransientInspectMarkdown(target: InspectResult): {
  auditMd?: string;
  dossieMd?: string;
  fullContentMd?: string;
} {
  return {
    auditMd: (target as any)?.[TRANSIENT_AUDIT_MD],
    dossieMd: (target as any)?.[TRANSIENT_DOSSIE_MD],
    fullContentMd: (target as any)?.[TRANSIENT_FULL_CONTENT_MD],
  };
}

export function writeOrDeferMarkdownArtifact(
  filePath: string,
  content: string,
  deferWrite?: boolean
): void {
  if (!deferWrite) {
    writeFileSafeSync(filePath, sanitizeControlChars(content));
  }
}

export async function buildInspectHybridEnvelope(args: {
  filePath: string;
  outputPath?: string;
  inspection: InspectResult;
  deferWrite?: boolean;
}): Promise<BuiltMcpEnvelope<InspectDocSyntheticResult>> {
  const synthetic = formatInspectDocSyntheticResult(
    args.filePath,
    args.outputPath,
    args.inspection
  );

  const auditPath = args.inspection.structural_map_path;
  const transient = readTransientInspectMarkdown(args.inspection);
  let auditMd = transient.auditMd;
  if (auditMd === undefined && auditPath && existsSync(auditPath)) {
    auditMd = readFileSync(auditPath, "utf8");
  }

  if (!auditPath || auditMd === undefined) {
    return buildSummaryMcpEnvelope(synthetic);
  }

  const companionWrites: CompanionWriteItem[] = [];
  const syncCompanionWrites: CompanionWriteItem[] = [];
  if (args.inspection.dossie_hotspots_path) {
    let dossieMd = transient.dossieMd;
    if (dossieMd === undefined && existsSync(args.inspection.dossie_hotspots_path)) {
      dossieMd = readFileSync(args.inspection.dossie_hotspots_path, "utf8");
    }
    if (dossieMd !== undefined) {
      companionWrites.push({
        filePath: args.inspection.dossie_hotspots_path,
        content: sanitizeControlChars(dossieMd),
      });
    }
  }
  // Zero race condition (Adendo A3): offload conteudo_integral_<stem>.md é sempre síncrono
  if (args.inspection.full_content_path) {
    let fullContentMd = transient.fullContentMd;
    if (fullContentMd === undefined && existsSync(args.inspection.full_content_path)) {
      fullContentMd = readFileSync(args.inspection.full_content_path, "utf8");
    }
    if (fullContentMd !== undefined) {
      syncCompanionWrites.push({
        filePath: args.inspection.full_content_path,
        content: sanitizeControlChars(fullContentMd),
      });
    }
  }

  const displayArtifactPath =
    synthetic.structural_map_path || formatCompactMcpPath(auditPath);

  return await buildHybridMcpEnvelope({
    basePayload: synthetic,
    artifactPath: auditPath,
    displayArtifactPath,
    markdownContent: sanitizeControlChars(auditMd),
    writeMode: "write_behind",
    deferWrite: args.deferWrite !== false,
    companionWrites,
    syncCompanionWrites,
    compactForPointer: (payload, targetBytes) => {
      const sizeOf = () => Buffer.byteLength(JSON.stringify(payload), "utf8");
      while (
        Array.isArray(payload.toc_summary) &&
        payload.toc_summary.length > 0 &&
        sizeOf() > targetBytes
      ) {
        payload.toc_summary.pop();
      }
      if (Array.isArray(payload.toc_summary) && payload.toc_summary.length === 0) {
        delete payload.toc_summary;
      }
      if (sizeOf() > targetBytes && payload.docxPath && payload.filePath) {
        delete payload.docxPath;
      }
      if (sizeOf() > targetBytes) {
        payload.filePath = toShortDocPath(payload.filePath);
        if (payload.outputPath) payload.outputPath = toShortDocPath(payload.outputPath);
        if (payload.structural_map_path) {
          payload.structural_map_path = toShortDocPath(payload.structural_map_path);
        }
        if (payload.dossie_hotspots_path) {
          payload.dossie_hotspots_path = toShortDocPath(payload.dossie_hotspots_path);
        }
      }
      if (sizeOf() > targetBytes && payload.dossie_hotspots_path) {
        delete payload.dossie_hotspots_path;
      }
      if (sizeOf() > targetBytes && payload.outputPath) {
        delete payload.outputPath;
      }
    },
  });
}
