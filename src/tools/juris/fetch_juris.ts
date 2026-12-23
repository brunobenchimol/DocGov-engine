// ============================================================================
// 10ª Ferramenta MCP: fetch_juris (CLI --fetch-juris)
// Verificador Anti-Alucinação e Fatiador Anatômico de Acórdãos
// ============================================================================

import { mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../../constants/index.ts";
import { DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES } from "../../config/mcp_limits.ts";
import { writeFileSafeSync } from "../../utils/fs_safe_io.ts";
import {
  createJurisCourtUnresolvedError,
  createJurisFetchContractError,
} from "../../shared/errors/juris.ts";
import { resolveEphemeralTargetDir } from "../../utils/ephemeral_scope.ts";
import { formatCompactMcpPath } from "../../utils/json.ts";
import { defaultJurisdictionRegistry } from "./provider_registry.ts";
import {
  assertAuthenticAcordao,
  buildCanonicalJurisId,
  sliceAcordaoAnatomically,
} from "./anatomical_slicer.ts";
import {
  computeDecisionYearAndAge,
  DOSSIER_TRUNCATION_MARKER,
} from "./anatomical_metadata_helpers.ts";
import { formatSectionIndexSummary } from "./anatomical_markdown.ts";
import {
  formatStjCorpusIncompleteError,
  isStjCorpusIncompleteError,
} from "./triage_types.ts";
import type {
  FetchJurisOptions,
  FetchJurisSyntheticResult,
  FetchProviderOptions,
  JurisOrigin,
  RawJurisFetchResult,
  SlicedDossierResult,
} from "./types.ts";

/**
 * Detecta a corte a partir do identificador ou URL do acórdão via registro dinâmico.
 */
export function detectCourtFromRef(ref: string): string | null {
  return defaultJurisdictionRegistry.detectCourtFromRef(ref);
}

export async function fetchJuris(
  options: FetchJurisOptions
): Promise<{
  slicedResult: SlicedDossierResult;
  dossiePath: string;
  fullPath: string;
  court: string;
  canonicalId: string;
  source: JurisOrigin;
  dossieMarkdown: string;
  fullMarkdown: string;
}> {
  const ref = options?.acordaoIdOrUrl || (options as any)?.id;
  if (!options || !ref || typeof ref !== "string") {
    throw createJurisFetchContractError("Parâmetro 'acordaoIdOrUrl' ausente ou inválido.");
  }

  const requestedCourt = options.court?.trim();
  const detectedCourt = requestedCourt || detectCourtFromRef(ref);
  if (!detectedCourt) {
    throw createJurisCourtUnresolvedError(ref);
  }
  const provider = defaultJurisdictionRegistry.get(detectedCourt);

  if (!provider) {
    throw createJurisFetchContractError(`Tribunal '${detectedCourt}' não suportado.`);
  }
  const court = provider.courtId;

  // 1. Busca na fonte oficial (ou Mock Server)
  const fetchOptions: FetchProviderOptions = {
    force_live: options.force_live,
    ...(options.colegiado ? { colegiado: options.colegiado } : {}),
    ...(options.date_hint ? { date_hint: options.date_hint } : {}),
  };
  let rawFetch: RawJurisFetchResult | null;
  try {
    rawFetch = await provider.fetch(ref, fetchOptions);
  } catch (err: unknown) {
    if (isStjCorpusIncompleteError(err)) {
      throw formatStjCorpusIncompleteError(err, ref, court);
    }
    throw err;
  }

  // 2. Trava Anti-Alucinação Estrita (Lei 3)
  const isAuthentic = !!rawFetch && rawFetch.exists && !!rawFetch.rawTextOrJson;
  assertAuthenticAcordao(isAuthentic, ref, court);
  const source: JurisOrigin = rawFetch?.source || "LIVE";

  // 3. Fatiamento Anatômico (6 Macro-Partes / 10 Sub-Camadas) com migração p/ state/
  const prelimSlice = sliceAcordaoAnatomically(rawFetch!.rawTextOrJson, {
    court,
    topicFilter: options.topicFilter,
    stance: options.stance,
    client_sphere: options.client_sphere,
    client_regime: options.client_regime,
  });

  const l1a = prelimSlice.layers.layer_1A_metadata;
  const rawObj =
    typeof rawFetch!.rawTextOrJson === "object" && rawFetch!.rawTextOrJson !== null
      ? (rawFetch!.rawTextOrJson as Record<string, unknown>)
      : {};
  const canonicalId = buildCanonicalJurisId({
    court,
    numero: l1a.numero,
    ano: l1a.ano,
    colegiado: l1a.colegiado,
    especie: typeof rawObj.especie === "string" ? rawObj.especie : typeof rawObj.tipo === "string" ? rawObj.tipo : undefined,
  });

  const cleanShortname = (
    options.shortname ||
    `${court.toLowerCase()}_${l1a.numero}${l1a.ano !== undefined ? `_${l1a.ano}` : ""}`
  ).replace(/[^a-zA-Z0-9_-]/g, "_");

  const sourceBanner = rawFetch?.cache_hit
    ? `> **Fonte de Autenticação:** \`LIVE\` *(cache TTL 24h${rawFetch.fetched_at ? `, coletado em ${rawFetch.fetched_at}` : ""})*\n\n`
    : `> **Fonte de Autenticação:** \`LIVE\`\n\n`;

  const fullRelLink = `juris_${cleanShortname}/inteiro_teor_anatomico.md`;
  const slicedResult = sliceAcordaoAnatomically(rawFetch!.rawTextOrJson, {
    court,
    topicFilter: options.topicFilter,
    stance: options.stance,
    fullRelLink,
    sourceBanner,
    client_sphere: options.client_sphere,
    client_regime: options.client_regime,
  });

  // 4. Determinação de Destinos em Disco (Estágio 2 e Estágio 3 integralmente em state/)
  const { targetDir: baseCaseDir } = resolveEphemeralTargetDir({
    caseDir: options.caseDir,
    prefix: "juris_fetch",
    appendStateIfCase: false,
    appendStateIfNamedEphemeral: false,
  });

  const stateDir = join(baseCaseDir, "state");
  const stateJurisDir = join(stateDir, `juris_${cleanShortname}`);

  if (!existsSync(stateDir)) mkdirSync(stateDir, { recursive: true });
  if (!existsSync(stateJurisDir)) mkdirSync(stateJurisDir, { recursive: true });

  const dossiePath = join(stateDir, `dossie_juris_${cleanShortname}.md`);
  const fullPath = join(stateJurisDir, "inteiro_teor_anatomico.md");

  const dossieMarkdown = slicedResult.dossieMarkdown;
  const fullMarkdown = slicedResult.fullMarkdown;

  if (!options.deferMarkdownWrite) {
    writeFileSafeSync(dossiePath, dossieMarkdown);
    writeFileSafeSync(fullPath, fullMarkdown);
  }

  return {
    slicedResult,
    dossiePath,
    fullPath,
    court,
    canonicalId,
    source,
    dossieMarkdown,
    fullMarkdown,
  };
}

/**
 * Formata o retorno compacto MCP (Lei 2 — base para INLINE/POINTER <= 1800B).
 */
export function formatFetchJurisSyntheticResult(
  result: {
    slicedResult: SlicedDossierResult;
    dossiePath: string;
    fullPath: string;
    court: string;
    canonicalId: string;
    source?: JurisOrigin;
  },
  baseDir: string = process.cwd(),
  options?: { compact?: boolean }
): FetchJurisSyntheticResult {
  const relDossie = formatCompactMcpPath(result.dossiePath, baseDir);
  const relFull = formatCompactMcpPath(result.fullPath, baseDir);
  const l = result.slicedResult.layers;
  const source: JurisOrigin = result.source || "LIVE";
  const truncatedLayers =
    result.slicedResult.truncatedLayers ??
    result.slicedResult.dossieMarkdown.includes(DOSSIER_TRUNCATION_MARKER);
  const { decision_year, age_years } = computeDecisionYearAndAge(
    l.layer_1A_metadata.ano,
    l.layer_1A_metadata.dataSessao
  );

  const sectionIndexSummary = formatSectionIndexSummary(
    result.slicedResult.sectionIndex
  );
  const payload: FetchJurisSyntheticResult = {
    status: "success",
    engine_version: VERSION,
    verified_authentic: true,
    source,
    canonical_id: result.canonicalId,
    court: result.court,
    colegiado: l.layer_1A_metadata.colegiado,
    relator: l.layer_1A_metadata.relator || "NAO_INFORMADO",
    regime_detected: l.layer_1B_entity_regime.regimeLegal,
    outcome: l.outcome_summary,
    layers_extracted: ["1A", "1B", "2A", "2B", "3A", "3B", "3C", "4A", "5A", "6A"],
    topics_matched: result.slicedResult.topicsMatched,
    truncated_layers: truncatedLayers,
    decision_year,
    age_years,
    ...(sectionIndexSummary ? { section_index_summary: sectionIndexSummary } : {}),
    dossie_sliced_md: relDossie,
    inteiro_teor_full_md: relFull,
    next_step_hint: `Consulte ${relDossie} para citação e ${relFull} para leitura integral.`,
  };

  if (options?.compact === false) {
    return payload;
  }

  // Garante teto preventivo POINTER (Lei 2 Bimodal) sem truncar enums de outcome no meio da palavra
  if (Buffer.byteLength(JSON.stringify(payload), "utf-8") >= DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES) {
    payload.next_step_hint = `Consulte ${relDossie}`;
  }

  if (Buffer.byteLength(JSON.stringify(payload), "utf-8") >= DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES) {
    payload.relator = payload.relator.slice(0, 28);
    payload.colegiado = payload.colegiado.slice(0, 28);
    payload.layers_extracted = ["1A-6A"];
  }

  return payload;
}
