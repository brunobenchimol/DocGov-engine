// ============================================================================
// Envelopes Híbridos Bimodais de Jurisprudência (search_juris e fetch_juris)
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { MCP_POINTER_HINT } from "../../config/mcp_limits.ts";
import { formatCompactMcpPath } from "../../utils/json.ts";
import {
  buildHybridMcpEnvelope,
  type BuiltMcpEnvelope,
} from "../../utils/mcp_hybrid_output.ts";
import { formatSearchJurisSyntheticResult } from "./search_juris.ts";
import { formatFetchJurisSyntheticResult } from "./fetch_juris.ts";
import {
  compactBridgeLabel,
  compactPayloadOverheadStage,
  jsonUtf8Bytes,
} from "./precedent_triage_core.ts";
import { compactTstTriageToBudget } from "./tst_precedent_triage.ts";
import { compactAguTriageToBudget } from "./agu_precedent_triage.ts";
import { compactTcuTriageToBudget } from "./tcu_precedent_triage.ts";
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
  baseDir?: string;
  currentHits?: JurisSearchResultItem[];
}): Promise<BuiltMcpEnvelope<SearchJurisSyntheticResult>> {
  const baseDir = args.baseDir ?? process.cwd();
  const synthetic = formatSearchJurisSyntheticResult(
    args.fileResult,
    args.mdPath,
    baseDir,
    args.currentHits,
    { compact: false }
  );
  const mdContent =
    args.mdContent ??
    (existsSync(args.mdPath) ? readFileSync(args.mdPath, "utf8") : "");
  const relMd = synthetic.results_md || formatCompactMcpPath(args.mdPath, baseDir);

  return await buildHybridMcpEnvelope({
    basePayload: synthetic,
    artifactPath: args.mdPath,
    displayArtifactPath: relMd,
    markdownContent: mdContent,
    writeMode: "sync",
    compactForPointer: (payload, targetBytes) => {
      const fits = () => jsonUtf8Bytes(payload) <= targetBytes;
      if (fits()) return;

      const courtTag = payload.jurisdiction_routing.executed_courts[0] || "JURIS";
      if (payload.tst_triage || payload.agu_triage || payload.tcu_triage) {
        if (payload.tst_triage) compactTstTriageToBudget(payload, relMd, targetBytes);
        if (payload.agu_triage) compactAguTriageToBudget(payload, relMd, targetBytes);
        if (payload.tcu_triage) compactTcuTriageToBudget(payload, relMd, targetBytes);
        if (fits()) return;

        // Multi-corte em POINTER <= 880B: prioriza preservar client_sphere/regime, bridges e top_hits
        if (payload.agu_triage && payload.tcu_triage) {
          delete payload.tcu_triage;
          compactAguTriageToBudget(payload, relMd, targetBytes);
          if (fits()) return;
        }
        if (payload.tcu_triage && payload.tst_triage) {
          delete payload.tcu_triage;
          compactTstTriageToBudget(payload, relMd, targetBytes);
          if (fits()) return;
        }
        if (!fits() && payload.tcu_triage) delete payload.tcu_triage;
        if (!fits() && payload.agu_triage) delete payload.agu_triage;
        if (!fits() && payload.tst_triage) delete payload.tst_triage;
        if (fits()) return;
      }

      compactPayloadOverheadStage(payload, relMd, courtTag, 1);
      if (fits()) return;

      compactPayloadOverheadStage(payload, relMd, courtTag, 2);
      if (fits()) return;

      compactPayloadOverheadStage(payload, relMd, courtTag, 3);
      if (fits()) return;

      if (payload.statutory_bridge_applied.length > 0) {
        payload.statutory_bridge_applied = [compactBridgeLabel(payload.statutory_bridge_applied[0], 16)];
      }
      payload.next_step_hint = "Ver md";
      if (fits()) return;

      payload.results_md = basename(args.mdPath);
      if (fits()) return;

      payload.top_hits = [];
      if (fits()) return;
      payload.statutory_bridge_applied = [];
    },
  });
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
  const synthetic = formatFetchJurisSyntheticResult(args.result, baseDir);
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

  return await buildHybridMcpEnvelope({
    basePayload: synthetic,
    artifactPath: args.result.dossiePath,
    displayArtifactPath: synthetic.dossie_sliced_md,
    markdownContent: dossieMd,
    writeMode: "write_behind",
    deferWrite: args.deferWrite !== false,
    companionWrites: [{ filePath: args.result.fullPath, content: fullMd }],
    compactForPointer: (payload, targetBytes) => {
      const byteSize = () => Buffer.byteLength(JSON.stringify(payload), "utf8");
      if (byteSize() > targetBytes) {
        payload.relator = payload.relator.slice(0, 24);
        payload.colegiado = payload.colegiado.slice(0, 24);
        payload.outcome = payload.outcome.slice(0, 24);
      }
      if (byteSize() > targetBytes) {
        payload.layers_extracted = ["1A-6A"];
      }
      if (byteSize() > targetBytes) {
        payload.dossie_sliced_md = basename(args.result.dossiePath);
        payload.inteiro_teor_full_md = basename(args.result.fullPath);
      }
    },
  });
}
