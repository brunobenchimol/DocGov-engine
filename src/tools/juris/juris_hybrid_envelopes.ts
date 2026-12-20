// ============================================================================
// Envelopes Híbridos Bimodais de Jurisprudência (search_juris e fetch_juris)
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import {
  DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES,
  getMcpInlineMaxBytes,
} from "../../config/mcp_limits.ts";
import { formatCompactMcpPath } from "../../utils/json.ts";
import {
  buildHybridMcpEnvelope,
  type BuiltMcpEnvelope,
} from "../../utils/mcp_hybrid_output.ts";
import { formatSearchJurisSyntheticResult } from "./search_juris.ts";
import { formatFetchJurisSyntheticResult } from "./fetch_juris.ts";
import { compactSearchJurisSyntheticPayload } from "./juris_triage_dispatcher.ts";
import type {
  FetchJurisSyntheticResult,
  JurisOrigin,
  JurisSearchResultItem,
  SearchJurisFileResult,
  SearchJurisSyntheticResult,
  SlicedDossierResult,
} from "./types.ts";

export async function buildSearchJurisHybridEnvelope(args: {
  fileResult: SearchJurisFileResult;
  mdPath: string;
  mdContent?: string;
  waveNumber?: number;
  waveMdPath?: string;
  waveMdContent?: string;
  baseDir?: string;
  currentHits?: JurisSearchResultItem[];
}): Promise<BuiltMcpEnvelope<SearchJurisSyntheticResult>> {
  const baseDir = args.baseDir ?? process.cwd();
  const resolvedWavePath = args.waveMdPath ?? args.fileResult.wave_md_path;
  const resolvedWaveNumber = args.waveNumber ?? args.fileResult.wave_number;
  const primaryMdPath = resolvedWavePath || args.mdPath;
  const synthetic = formatSearchJurisSyntheticResult(
    args.fileResult,
    args.mdPath,
    baseDir,
    args.currentHits,
    { compact: false }
  );
  const relCompanionMd =
    synthetic.results_md || formatCompactMcpPath(args.mdPath, baseDir);
  const relPrimaryMd = resolvedWavePath
    ? formatCompactMcpPath(resolvedWavePath, baseDir)
    : relCompanionMd;

  if (resolvedWavePath) {
    synthetic.companion_results_path = relCompanionMd;
    if (typeof resolvedWaveNumber === "number") {
      synthetic.wave_number = resolvedWaveNumber;
    }
  }

  const mdContent =
    (resolvedWavePath ? args.waveMdContent : args.mdContent) ??
    (existsSync(primaryMdPath) ? readFileSync(primaryMdPath, "utf8") : args.mdContent ?? "");

  const envelope = await buildHybridMcpEnvelope({
    basePayload: synthetic,
    artifactPath: primaryMdPath,
    displayArtifactPath: relPrimaryMd,
    markdownContent: mdContent,
    writeMode: "sync",
    pointerSafeMarginBytes: DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES,
    compactForPointer: (payload, targetBytes) => {
      compactSearchJurisSyntheticPayload(payload, relPrimaryMd, targetBytes);
    },
  });

  // Gate defensivo P1.7: JSON final INLINE nunca pode exceder MCP_INLINE_MAX_BYTES (8192 B)
  if (
    envelope.delivery_mode === "INLINE" &&
    Buffer.byteLength(envelope.json, "utf8") > getMcpInlineMaxBytes()
  ) {
    return await buildHybridMcpEnvelope({
      basePayload: synthetic,
      artifactPath: primaryMdPath,
      displayArtifactPath: relPrimaryMd,
      markdownContent: mdContent,
      writeMode: "sync",
      forcePointer: true,
      pointerSafeMarginBytes: DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES,
      compactForPointer: (payload, targetBytes) => {
        compactSearchJurisSyntheticPayload(payload, relPrimaryMd, targetBytes);
      },
    });
  }
  return envelope;
}

export async function buildFetchJurisHybridEnvelope(args: {
  result: {
    slicedResult: SlicedDossierResult;
    dossiePath: string;
    fullPath: string;
    court: string;
    canonicalId: string;
    source?: JurisOrigin;
    dossieMarkdown?: string;
    fullMarkdown?: string;
  };
  baseDir?: string;
  deferWrite?: boolean;
}): Promise<BuiltMcpEnvelope<FetchJurisSyntheticResult>> {
  const baseDir = args.baseDir ?? process.cwd();
  const synthetic = formatFetchJurisSyntheticResult(args.result, baseDir, {
    compact: false,
  });
  const dossieMd =
    args.result.dossieMarkdown ??
    (existsSync(args.result.dossiePath)
      ? readFileSync(args.result.dossiePath, "utf8")
      : args.result.slicedResult.dossieMarkdown);
  const fullMd =
    args.result.fullMarkdown ??
    (existsSync(args.result.fullPath)
      ? readFileSync(args.result.fullPath, "utf8")
      : args.result.slicedResult.fullMarkdown);

  const compactFetchForPointer = (
    payload: FetchJurisSyntheticResult,
    targetBytes: number
  ) => {
    const byteSize = () => Buffer.byteLength(JSON.stringify(payload), "utf8");
    // Tier 3 (podável primeiro): metadados cosméticos/longos
    if (byteSize() > targetBytes) {
      payload.relator = payload.relator.slice(0, 24);
      payload.colegiado = payload.colegiado.slice(0, 24);
    }
    if (byteSize() > targetBytes) {
      payload.layers_extracted = ["1A-6A"];
    }
    if (byteSize() > targetBytes && typeof payload.outcome === "string" && payload.outcome.includes("/")) {
      // Nunca truncar palavra no meio: se composto ("A / B"), preservar o 1º enum completo
      payload.outcome = payload.outcome.split("/")[0].trim();
    }
    // Tier 2 (compactável): section_index_summary
    if (byteSize() > targetBytes && payload.section_index_summary) {
      const parts = payload.section_index_summary.split("|");
      payload.section_index_summary = parts.slice(0, 4).join("|");
    }
    if (byteSize() > targetBytes && payload.section_index_summary) {
      delete payload.section_index_summary;
    }
    // Encurta caminhos preservando nomes antes de descartar campos secundários
    if (byteSize() > targetBytes) {
      payload.dossie_sliced_md = basename(args.result.dossiePath);
      payload.inteiro_teor_full_md = basename(args.result.fullPath);
    }
    if (byteSize() > targetBytes) {
      delete (payload as any).inteiro_teor_full_md;
    }
  };

  const envelope = await buildHybridMcpEnvelope({
    basePayload: synthetic,
    artifactPath: args.result.dossiePath,
    displayArtifactPath: synthetic.dossie_sliced_md,
    markdownContent: dossieMd,
    writeMode: "write_behind",
    deferWrite: args.deferWrite !== false,
    pointerSafeMarginBytes: DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES,
    companionWrites: [{ filePath: args.result.fullPath, content: fullMd }],
    compactForPointer: compactFetchForPointer,
  });

  if (
    envelope.delivery_mode === "INLINE" &&
    Buffer.byteLength(envelope.json, "utf8") > getMcpInlineMaxBytes()
  ) {
    return await buildHybridMcpEnvelope({
      basePayload: synthetic,
      artifactPath: args.result.dossiePath,
      displayArtifactPath: synthetic.dossie_sliced_md,
      markdownContent: dossieMd,
      writeMode: "write_behind",
      deferWrite: false,
      forcePointer: true,
      pointerSafeMarginBytes: DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES,
      companionWrites: [{ filePath: args.result.fullPath, content: fullMd }],
      compactForPointer: compactFetchForPointer,
    });
  }
  return envelope;
}
