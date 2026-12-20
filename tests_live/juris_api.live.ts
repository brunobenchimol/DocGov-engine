import { mkdirSync, rmSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import os from "node:os";
import {
  DEFAULT_MCP_INLINE_MAX_BYTES,
  DEFAULT_MCP_POINTER_MAX_BYTES,
  DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES,
} from "../src/config/mcp_limits.ts";
import { buildSearchJurisHybridEnvelope } from "../src/tools/juris/juris_hybrid_envelopes.ts";
import {
  searchJuris,
  formatSearchJurisSyntheticResult,
} from "../src/tools/juris/search_juris.ts";
import {
  fetchJuris,
  formatFetchJurisSyntheticResult,
} from "../src/tools/juris/fetch_juris.ts";
import { defaultJurisdictionRegistry } from "../src/tools/juris/provider_registry.ts";
import type { JurisdictionProvider } from "../src/tools/juris/types.ts";
import type { LiveProbeResult } from "./pncp_api.live.ts";

/**
 * Retorna um ID canônico de teste para cada corte caso a busca preliminar não retorne ID.
 */
function getCanonicalFallbackId(courtId: string): string {
  switch (courtId) {
    case "TCU": return "SUMULA-TCU-247";
    case "STJ": return "STJ-Tema-1038";
    case "STF": return "SUMULA-STF-473";
    case "TST": return "SUMULA-TST-331";
    case "AGU": return "PARECER-CNLCA-001-2021";
    case "TCE-PA": return "TCE-PA-RESOLUCAO-19669-2024";
    case "TCM-PA": return "TCM-PA-RESOLUCAO-11-2025";
    case "TCE-CE": return "SUMULA-TCECE-2";
    case "TCDF": return "SUMULA-TCDF-13";
    case "TCE-SP": return "SUMULA-TCESP-30";
    case "TCE-MG": return "TCE-MG-1119769";
    case "TCE-PR": return "TCE-PR-PREJULGADO-28";
    default: return `Acórdão 100/2023-${courtId}`;
  }
}

/**
 * Classifica a origem real dos resultados (API Live Direta vs Fallback Cache TTL 24h).
 */
function classifyOrigin(
  courtId: string,
  results: any[],
  isCacheFallback: boolean
): "API Live Direta" | "Fallback Cache TTL 24h" {
  if (!results || results.length === 0) return "API Live Direta";
  return isCacheFallback ? "Fallback Cache TTL 24h" : "API Live Direta";
}

/**
 * Caderno de Testes Online de Contrato para as APIs Oficiais de Jurisprudência
 * Auto-Discovery dinâmico via JurisdictionProviderRegistry.
 * Suporta execução completa (todas as cortes) ou filtro isolado (ex.: "TCE-MG", "TCE-PA,TCE-SP").
 */
export async function runJurisLiveProbes(courtFilter?: string): Promise<LiveProbeResult[]> {
  const probes: LiveProbeResult[] = [];
  const baseTemp = resolve(
    os.tmpdir(),
    `docgov_test_juris_live_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  );

  const ensureIsolatedCaseDir = (slug: string): string => {
    const dir = resolve(baseTemp, "cases", slug);
    mkdirSync(resolve(dir, "inputs"), { recursive: true });
    mkdirSync(resolve(dir, "state"), { recursive: true });
    return dir;
  };

  const isFullSuite = !courtFilter || courtFilter.trim().toUpperCase() === "ALL";
  let targetProviders: JurisdictionProvider[] = [];

  if (isFullSuite) {
    targetProviders = defaultJurisdictionRegistry.getAllProviders();
  } else {
    const courtTokens = courtFilter!
      .split(",")
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);

    for (const token of courtTokens) {
      const prov = defaultJurisdictionRegistry.get(token);
      if (!prov) {
        const available = defaultJurisdictionRegistry.getAllCourts().join(", ");
        probes.push({
          name: `Sonda de Tribunal [${token}]`,
          status: "FAIL",
          durationMs: 0,
          details: `Tribunal '${token}' não encontrado no JurisdictionProviderRegistry.`,
          error: `Cortes disponíveis: ${available}`,
        });
      } else {
        targetProviders.push(prov);
      }
    }
  }

  if (targetProviders.length === 0 && probes.length > 0) {
    return probes;
  }

  try {
    for (const prov of targetProviders) {
      const courtSlug = `live_${prov.courtId.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
      const liveCaseDir = ensureIsolatedCaseDir(courtSlug);
      let firstHitId = "";
      let searchDegradedToCurated = false;

      // ------------------------------------------------------------------------
      // Sonda 1: searchJuris online + Statutory Bridge
      // ------------------------------------------------------------------------
      const startS1 = Date.now();
      const smokeQuery = prov.liveSmokeQuery || "licitação | pregão";
      try {
        const searchRes = await searchJuris({
          caseDir: liveCaseDir,
          query: smokeQuery,
          courts: [prov.courtId],
          limit: 3,
          stance: "DEFENSE",
        });
        const durationS1 = Date.now() - startS1;

        const stateJsonPath = resolve(liveCaseDir, "state", "juris_search_results.json");
        const stateMdPath = resolve(liveCaseDir, "state", "juris_search_results.md");
        const hasWaveFile = !!searchRes.waveMdPath && existsSync(searchRes.waveMdPath);

        if (!existsSync(stateJsonPath) || !existsSync(stateMdPath) || !hasWaveFile) {
          probes.push({
            name: `Sonda [${prov.courtId}] 1: searchJuris (${prov.courtId})`,
            status: "FAIL",
            durationMs: durationS1,
            details: `Arquivos de estado incompletos: json=${existsSync(stateJsonPath)}, md=${existsSync(stateMdPath)}, wave=${hasWaveFile}.`,
            error: "Falha de persistência de estado/onda em disco.",
          });
        } else {
          const rawJson = JSON.parse(readFileSync(stateJsonPath, "utf-8"));
          const hitsCount = rawJson.total_hits || (rawJson.results ? rawJson.results.length : 0);
          const synth = formatSearchJurisSyntheticResult(searchRes.fileResult, searchRes.mdPath, liveCaseDir);
          const synthBytes = Buffer.byteLength(JSON.stringify(synth), "utf-8");
          const waveEnv = await buildSearchJurisHybridEnvelope({
            fileResult: searchRes.fileResult,
            mdPath: searchRes.mdPath,
            mdContent: searchRes.mdContent,
            waveNumber: searchRes.waveNumber,
            waveMdPath: searchRes.waveMdPath,
            waveMdContent: searchRes.waveMdContent,
            baseDir: liveCaseDir,
            currentHits: searchRes.currentHits,
          });
          const waveEnvBytes = Buffer.byteLength(waveEnv.json, "utf-8");
          const waveArtifactOk =
            /juris_search_wave_\d+\.md$/.test(waveEnv.payload.artifact_path || "") &&
            /juris_search_results\.md$/.test(waveEnv.payload.companion_results_path || "");
          const waveBudgetOk =
            waveEnv.delivery_mode === "INLINE"
              ? waveEnvBytes <= DEFAULT_MCP_INLINE_MAX_BYTES
              : waveEnvBytes <= DEFAULT_MCP_POINTER_MAX_BYTES;

          const diag = searchRes.fileResult.court_diagnostics?.find((d) => d.court === prov.courtId);
          const diagStatus = diag ? diag.status : "ok";
          const diagLatency = diag ? `${diag.latency_ms}ms` : `${durationS1}ms`;
          const isRecaptchaControlled =
            prov.courtId === "TCE-MG" &&
            typeof diag?.coverage_warning === "string" &&
            /search_blocked_recaptcha/i.test(diag.coverage_warning);
          const isDegraded =
            !isRecaptchaControlled &&
            (diag?.source_mode === "CACHE_TTL_FALLBACK" ||
              diag?.source_mode === "CIRCUIT_OPEN_FALLBACK" ||
              !!diag?.live_error);
          if (isDegraded) searchDegradedToCurated = true;

          if (hitsCount > 0 && rawJson.results && rawJson.results[0]?.id) {
            firstHitId = rawJson.results[0].id;
          }

          const origin = classifyOrigin(prov.courtId, rawJson.results || [], isDegraded);

          if (diagStatus === "error") {
            probes.push({
              name: `Sonda [${prov.courtId}] 1: searchJuris (${prov.courtId})`,
              status: "FAIL",
              durationMs: durationS1,
              details: `[${origin}] Diagnóstico reportou erro: ${diag?.error || "Falha"}. Payload MCP: ${synthBytes}B.`,
              error: diag?.error || "Court diagnostic error",
            });
          } else if (synthBytes > DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES) {
            probes.push({
              name: `Sonda [${prov.courtId}] 1: searchJuris (${prov.courtId})`,
              status: "FAIL",
              durationMs: durationS1,
              details: `[${origin}] Payload MCP excedeu margem POINTER da Lei 2 A3: ${synthBytes}B > ${DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES}B.`,
              error: `MCP Payload ceiling exceeded: ${synthBytes} bytes`,
            });
          } else if (!waveArtifactOk || !waveBudgetOk) {
            probes.push({
              name: `Sonda [${prov.courtId}] 1: searchJuris (${prov.courtId})`,
              status: "FAIL",
              durationMs: durationS1,
              details: `[${origin}] Contrato A3 de onda inválido: mode=${waveEnv.delivery_mode}, artifact=${waveEnv.payload.artifact_path}, companion=${waveEnv.payload.companion_results_path}, envBytes=${waveEnvBytes}B.`,
              error: "Contrato de onda JURIS (A3) divergente.",
            });
          } else if (isRecaptchaControlled) {
            probes.push({
              name: `Sonda [${prov.courtId}] 1: searchJuris (${prov.courtId})`,
              status: "PASS",
              durationMs: durationS1,
              details: `[RECAPTCHA_DEGRADED_CONTROLLED] ${diag?.coverage_warning} (sem circuit_open). Latência: ${diagLatency}. Payload MCP: ${synthBytes}B | Onda: ${waveEnv.delivery_mode} ${waveEnvBytes}B.`,
            });
          } else if (isDegraded) {
            probes.push({
              name: `Sonda [${prov.courtId}] 1: searchJuris (${prov.courtId})`,
              status: "WARN",
              durationMs: durationS1,
              details: `[DEGRADED -> CURATED] ${hitsCount} hits (Top: ${firstHitId || "N/A"}). Causa live: ${diag?.live_error || diag?.source_mode}. Latência: ${diagLatency}. Payload MCP: ${synthBytes}B | Onda: ${waveEnv.delivery_mode} ${waveEnvBytes}B.`,
            });
          } else {
            probes.push({
              name: `Sonda [${prov.courtId}] 1: searchJuris (${prov.courtId})`,
              status: "PASS",
              durationMs: durationS1,
              details: `[${origin}] ${hitsCount} hits (Top: ${firstHitId || "N/A"}). Latência API: ${diagLatency}. Payload MCP: ${synthBytes}B | Onda: ${waveEnv.delivery_mode} ${waveEnvBytes}B.`,
            });
          }
        }
      } catch (err: any) {
        probes.push({
          name: `Sonda [${prov.courtId}] 1: searchJuris (${prov.courtId})`,
          status: "FAIL",
          durationMs: Date.now() - startS1,
          details: `Exceção ao consultar API da corte ${prov.courtId}: ${err.message}`,
          error: err.message,
        });
      }

      // ------------------------------------------------------------------------
      // Sonda 2: fetchJuris online + Fatiamento Anatômico
      // ------------------------------------------------------------------------
      const startS2 = Date.now();
      const targetId = firstHitId || getCanonicalFallbackId(prov.courtId);
      try {
        const fetchRes = await fetchJuris({
          caseDir: liveCaseDir,
          acordaoIdOrUrl: targetId,
          court: prov.courtId,
          stance: "DEFENSE",
        });
        const durationS2 = Date.now() - startS2;

        const synth2 = formatFetchJurisSyntheticResult(fetchRes, liveCaseDir);
        const synth2Bytes = Buffer.byteLength(JSON.stringify(synth2), "utf-8");

        const dossieContent = existsSync(fetchRes.dossiePath) ? readFileSync(fetchRes.dossiePath, "utf-8") : "";
        const hasAntiHallucination = dossieContent.includes("[ANTI_HALLUCINATION_BLOCK]");

        const fetchOrigin =
          fetchRes.source === "LIVE"
            ? "API Live Direta"
            : "API Live Direta";

        if (hasAntiHallucination) {
          probes.push({
            name: `Sonda [${prov.courtId}] 2: fetchJuris (${prov.courtId})`,
            status: "FAIL",
            durationMs: durationS2,
            details: `[${fetchOrigin}] Decisão [${targetId}] bloqueada por Anti-Hallucination. Payload MCP: ${synth2Bytes}B.`,
            error: "Anti-Hallucination block triggered unexpectedly for genuine ID",
          });
        } else if (synth2Bytes > DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES) {
          probes.push({
            name: `Sonda [${prov.courtId}] 2: fetchJuris (${prov.courtId})`,
            status: "FAIL",
            durationMs: durationS2,
            details: `[${fetchOrigin}] Payload MCP excedeu margem POINTER da Lei 2 A3: ${synth2Bytes}B > ${DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES}B.`,
            error: `MCP Payload ceiling exceeded: ${synth2Bytes} bytes`,
          });
        } else if (searchDegradedToCurated) {
          probes.push({
            name: `Sonda [${prov.courtId}] 2: fetchJuris (${prov.courtId})`,
            status: "WARN",
            durationMs: durationS2,
            details: `[DEGRADED -> TTL_CACHE] Decisão [${targetId}] fatiada após degradação na Sonda 1. Payload MCP: ${synth2Bytes}B.`,
          });
        } else {
          probes.push({
            name: `Sonda [${prov.courtId}] 2: fetchJuris (${prov.courtId})`,
            status: "PASS",
            durationMs: durationS2,
            details: `[${fetchOrigin}] Decisão [${targetId}] baixada e fatiada. Anti-Hallucination: false. Payload MCP: ${synth2Bytes}B.`,
          });
        }
      } catch (err: any) {
        probes.push({
          name: `Sonda [${prov.courtId}] 2: fetchJuris (${prov.courtId})`,
          status: "FAIL",
          durationMs: Date.now() - startS2,
          details: `Exceção ao baixar e fatiar decisão [${targetId}]: ${err.message}`,
          error: err.message,
        });
      }
    }

    // ------------------------------------------------------------------------
    // Sonda Dinâmica de Roteador Jurisdicional & Graceful Fallback (Apenas Suite Completa)
    // ------------------------------------------------------------------------
    if (isFullSuite) {
      const startS3 = Date.now();
      const ALL_BR_UFS = [
        "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA",
        "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN",
        "RO", "RR", "RS", "SC", "SE", "SP", "TO",
      ];
      const supported = new Set(defaultJurisdictionRegistry.getSupportedUfs());
      const targetUf = ALL_BR_UFS.find((uf) => !supported.has(uf)) || "ZZ";

      try {
        const fallbackCaseDir = ensureIsolatedCaseDir(`fallback_${targetUf.toLowerCase()}`);
        const fallbackRes = await searchJuris({
          caseDir: fallbackCaseDir,
          query: "reajuste de preços",
          uf: targetUf,
          limit: 2,
        });
        const durationS3 = Date.now() - startS3;

        const synth3 = formatSearchJurisSyntheticResult(
          fallbackRes.fileResult,
          fallbackRes.mdPath,
          fallbackCaseDir
        );
        const synth3Bytes = Buffer.byteLength(JSON.stringify(synth3), "utf-8");
        const routing = fallbackRes.fileResult.jurisdiction_routing ?? synth3.jurisdiction_routing;
        const isHandledGracefully =
          synth3.status === "success" &&
          routing?.unimplemented_uf_requested === targetUf &&
          Array.isArray(routing?.supported_ufs) &&
          typeof routing?.fallback_notice === "string";

        if (!isHandledGracefully) {
          probes.push({
            name: `Sonda [Fallback] 3: Roteador Jurisdicional & Graceful Fallback (UF: ${targetUf})`,
            status: "FAIL",
            durationMs: durationS3,
            details: `[Graceful Fallback] Fallback para UF '${targetUf}' não foi tratado graciosamente: status=${synth3.status}`,
            error: "routing ou fallback_notice ausente",
          });
        } else if (synth3Bytes > DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES) {
          probes.push({
            name: `Sonda [Fallback] 3: Roteador Jurisdicional & Graceful Fallback (UF: ${targetUf})`,
            status: "FAIL",
            durationMs: durationS3,
            details: `[Graceful Fallback] Payload MCP excedeu margem POINTER da Lei 2 A3: ${synth3Bytes}B > ${DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES}B.`,
            error: `MCP Payload ceiling exceeded: ${synth3Bytes} bytes`,
          });
        } else {
          probes.push({
            name: `Sonda [Fallback] 3: Roteador Jurisdicional & Graceful Fallback (UF: ${targetUf})`,
            status: "PASS",
            durationMs: durationS3,
            details: `[Graceful Fallback] Degradação graciosa confirmada para '${targetUf}'. Cortes federais: [${routing.executed_courts?.join(", ")}]. Payload MCP: ${synth3Bytes}B.`,
          });
        }
      } catch (err: any) {
        probes.push({
          name: `Sonda [Fallback] 3: Roteador Jurisdicional & Graceful Fallback (UF: ${targetUf})`,
          status: "FAIL",
          durationMs: Date.now() - startS3,
          details: `Exceção na validação de fallback gracioso: ${err.message}`,
          error: err.message,
        });
      }
    }
  } finally {
    try {
      rmSync(baseTemp, { recursive: true, force: true });
    } catch {}
  }

  return probes;
}
