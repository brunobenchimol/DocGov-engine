// ============================================================================
// Testes Determinísticos Spoke E1 (MC-1): Residual STJ + tc_triage Onda 4
// docgov-engine — test/juris/v1716_stj_pending_and_triage.test.ts
// ============================================================================

import { afterAll, afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchJuris } from "../../src/tools/juris/fetch_juris.ts";
import { TRIAGE_ENABLED_COURTS } from "../../src/tools/juris/juris_triage_dispatcher.ts";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";
import {
  BaseJurisdictionProvider,
  type LiveFetchContext,
  type LiveSearchContext,
} from "../../src/tools/juris/providers/base_provider.ts";
import { isEligibleForSecondaryPendingIncomplete } from "../../src/tools/juris/providers/stj_provider.ts";
import { ALL_STJ_ORGAO_SLUGS, DEFAULT_STJ_PUBLIC_ORGANS } from "../../src/tools/juris/providers/stj_sqlite_schema.ts";
import { closeAllStjStores, openStjStore } from "../../src/tools/juris/providers/stj_sqlite_store.ts";
import { ALL_STJ_ORGAO_SLUGS as WORKER_ORGAO_SLUGS } from "../../src/tools/juris/providers/stj_sync_worker.ts";
import { buildTcScopeNote, classifyTcHit, triageTcPrecedents } from "../../src/tools/juris/tc_precedent_triage.ts";
import type { RawJurisFetchResult, RawJurisSearchResult } from "../../src/tools/juris/types.ts";

let tempDirs: string[] = [];
const prevEnv = {
  cacheDir: process.env.DOCGOV_JURIS_CACHE_DIR,
  disableBg: process.env.DOCGOV_DISABLE_BG_SYNC,
};

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function cleanup(): void {
  closeAllStjStores();
  defaultJurisdictionRegistry.resetAllCircuits();
  if (prevEnv.cacheDir === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
  else process.env.DOCGOV_JURIS_CACHE_DIR = prevEnv.cacheDir;
  if (prevEnv.disableBg === undefined) delete process.env.DOCGOV_DISABLE_BG_SYNC;
  else process.env.DOCGOV_DISABLE_BG_SYNC = prevEnv.disableBg;
  for (const d of tempDirs.splice(0)) {
    if (existsSync(d)) rmSync(d, { recursive: true, force: true });
  }
}

function seedStjStore(completedOrgaos: readonly string[]): void {
  const store = openStjStore();
  store.upsertCheckpoint({
    resource_key: "phase:p1:precedentes-qualificados",
    dataset: "precedentes-qualificados",
    resource_id: "p1",
    status: "DONE",
    row_count: 1,
  });
  for (const slug of completedOrgaos) {
    store.upsertCheckpoint({ resource_key: `phase:p2:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
    store.upsertCheckpoint({ resource_key: `phase:p3:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
  }
}

class CustomTimeoutProvider extends BaseJurisdictionProvider {
  public readonly courtId = "TEST-TIMEOUT";
  public readonly tier = "STATE" as const;
  public readonly defaultFederal = false;
  protected override readonly searchTimeoutMs = 22_000;
  protected override readonly fetchTimeoutMs = 10_000;
  public lastSearchTimeout = 0;
  public lastFetchTimeout = 0;

  protected getDefaultBaseUrl(): string {
    return "http://127.0.0.1:1";
  }
  protected async executeLiveSearch(_q: string, _l: number, ctx: LiveSearchContext): Promise<RawJurisSearchResult[]> {
    this.lastSearchTimeout = ctx.timeoutMs;
    return [];
  }
  protected async executeLiveFetch(_id: string, ctx: LiveFetchContext): Promise<RawJurisFetchResult | null> {
    this.lastFetchTimeout = ctx.timeoutMs;
    return null;
  }
  protected mapMockHitToResult(raw: any): RawJurisSearchResult {
    return raw;
  }
}

describe("Spoke E1 (MC-1) — Residual STJ, tc_triage Onda 4 e Timeout por Provider", () => {
  beforeEach(() => {
    cleanup();
    process.env.DOCGOV_DISABLE_BG_SYNC = "1";
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-e1-mc1-");
  });

  afterEach(cleanup);
  afterAll(cleanup);

  it("1. ALL_STJ_ORGAO_SLUGS exportado no schema e re-exportado no worker sem ciclo + guarda de elegibilidade", () => {
    expect([...WORKER_ORGAO_SLUGS]).toEqual([...ALL_STJ_ORGAO_SLUGS]);
    expect(ALL_STJ_ORGAO_SLUGS.length).toBe(10);

    expect(isEligibleForSecondaryPendingIncomplete("STJ-REsp-2268728")).toBe(true);
    expect(isEligibleForSecondaryPendingIncomplete("REsp 2.268.728/SP")).toBe(true);
    expect(isEligibleForSecondaryPendingIncomplete("AgInt no AREsp 1987654")).toBe(true);
    expect(isEligibleForSecondaryPendingIncomplete("STJ-234298")).toBe(true);

    expect(isEligibleForSecondaryPendingIncomplete("STJ-TEMA-999999")).toBe(false);
    expect(isEligibleForSecondaryPendingIncomplete("STJ-IAC-12")).toBe(false);
    expect(isEligibleForSecondaryPendingIncomplete("STJ-PUIL-5")).toBe(false);
    expect(isEligibleForSecondaryPendingIncomplete("STJ-999999")).toBe(false);
    expect(isEligibleForSecondaryPendingIncomplete("STJ-REsp-999999999")).toBe(false);
    expect(isEligibleForSecondaryPendingIncomplete("STJ-REsp-999999")).toBe(false);
    expect(isEligibleForSecondaryPendingIncomplete("inexistente")).toBe(false);
  });

  it("2. STJ: corpus COMPLETE com órgãos secundários PENDING dispara [STJ_CORPUS_INCOMPLETE] para REsp válido e [ANTI_HALLUCINATION_BLOCK] para sentinelas/P1/colegiado DONE", async () => {
    const caseDir = join(makeTempDir("docgov-e1-stj-case-"), "cases", "stj_pending");
    seedStjStore(DEFAULT_STJ_PUBLIC_ORGANS);

    // 2a. Sem colegiado + REsp elegível + quarta-turma PENDING -> [STJ_CORPUS_INCOMPLETE]
    let errMsg = "";
    try {
      await fetchJuris({ acordaoIdOrUrl: "STJ-REsp-2268728", caseDir });
    } catch (err: any) {
      errMsg = String(err?.message || "");
    }
    expect(errMsg).toContain("[STJ_CORPUS_INCOMPLETE]");
    expect(errMsg).toContain("quarta-turma");
    expect(errMsg).toContain("colegiado");
    expect(errMsg).toContain("date_hint");
    expect(errMsg).toContain("--sync-stj --orgao all");

    // 2b. Com colegiado em pendingOrgaos (4ª Turma) e sem date_hint -> [STJ_CORPUS_INCOMPLETE]
    await expect(
      fetchJuris({ acordaoIdOrUrl: "STJ-REsp-2268728", colegiado: "4ª Turma", caseDir })
    ).rejects.toThrow(/\[STJ_CORPUS_INCOMPLETE\][\s\S]*quarta-turma/i);

    // 2c. Com colegiado já DONE (1ª Turma) -> [ANTI_HALLUCINATION_BLOCK]
    await expect(
      fetchJuris({ acordaoIdOrUrl: "STJ-REsp-2268728", colegiado: "1ª Turma", caseDir })
    ).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);

    // 2d. P1 (Tema/IAC/PUIL) e IDs sentinela/fictícios -> [ANTI_HALLUCINATION_BLOCK]
    for (const ref of ["STJ-TEMA-999999", "STJ-999999", "STJ-REsp-999999999"]) {
      await expect(fetchJuris({ acordaoIdOrUrl: ref, caseDir })).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);
    }

    // 2e. Todos os 10 órgãos DONE -> mesmo STJ-REsp-2268728 retorna [ANTI_HALLUCINATION_BLOCK]
    seedStjStore(ALL_STJ_ORGAO_SLUGS);
    await expect(fetchJuris({ acordaoIdOrUrl: "STJ-REsp-2268728", caseDir })).rejects.toThrow(
      /\[ANTI_HALLUCINATION_BLOCK\]/
    );
  });

  it("3. BaseJurisdictionProvider respeita searchTimeoutMs/fetchTimeoutMs dedicados inclusive sob force_live", async () => {
    const prov = new CustomTimeoutProvider();
    expect(prov.getTimeoutConfig()).toEqual({
      searchTimeoutMs: 22_000,
      fetchTimeoutMs: 10_000,
      maxTimeoutMs: 22_000,
    });

    await prov.searchWithDiagnostic("licitação", { limit: 3 });
    expect(prov.lastSearchTimeout).toBe(22_000);

    await prov.searchWithDiagnostic("licitação", { limit: 3, force_live: true });
    expect(prov.lastSearchTimeout).toBe(22_000);

    await prov.fetch("ID-1");
    expect(prov.lastFetchTimeout).toBe(10_000);

    await prov.fetch("ID-1", { force_live: true });
    expect(prov.lastFetchTimeout).toBe(10_000);
  });

  it("4. tc_triage Onda 4: 5 cortes habilitadas, scope_note territorial, anti-inflação e TCM-PA camaras=0", () => {
    for (const court of ["TCE-PA", "TCM-PA", "TCE-SP", "TCE-MG", "TCE-PR"] as const) {
      expect((TRIAGE_ENABLED_COURTS as readonly string[]).includes(court)).toBe(true);
      const note = buildTcScopeNote(court);
      expect(note).toContain(`${court}:`);
      expect(note.toLowerCase()).toContain("persuasivo");
    }

    // TCE-PR: Prejulgado, Pleno, 1ª Câmara, 2ª Câmara, Decisão Singular
    const prRes = triageTcPrecedents(
      [
        {
          id: "TCE-PR-PREJULGADO-25",
          court: "TCE-PR",
          colegiado: "Tribunal Pleno",
          ano: 2024,
          tese: "Prejulgado 25 sobre qualificação técnica em licitação.",
          rawPayload: { especie: "Prejulgado" },
        },
        {
          id: "TCE-PR-ACORDAO-1200-2025",
          court: "TCE-PR",
          colegiado: "1ª Câmara",
          ano: 2025,
          tese: "Acórdão sobre licitação e parcelamento do objeto.",
        },
        {
          id: "TCE-PR-ACORDAO-1201-2025",
          court: "TCE-PR",
          colegiado: "Tribunal Pleno",
          ano: 2025,
          tese: "Acórdão do Pleno sobre contratação em licitação.",
        },
        {
          id: "TCE-PR-ATO-9901",
          court: "TCE-PR",
          colegiado: "Decisão Monocrática",
          ano: 2025,
          tese: "Decisão singular liminar em licitação.",
        },
      ],
      "licitação",
      "triaged",
      "TCE-PR"
    );
    expect(prRes.triage.counts.sumulas_prejulgados_consultas).toBe(1);
    expect(prRes.triage.counts.camaras).toBe(1);
    expect(prRes.triage.counts.plenario).toBe(1);
    expect(prRes.triage.counts.decisoes_singulares).toBe(1);

    // TCM-PA: legislacao-e-atos -> sumulas_prejulgados_consultas; posts (notícia) -> nao_classificado; camaras = 0
    const tcmPaRes = triageTcPrecedents(
      [
        {
          id: "TCM-PA-ATO-501",
          court: "TCM-PA",
          colegiado: "Tribunal Pleno",
          ano: 2025,
          indexacao: "TCM-PA; LEGISLACAO-E-ATOS; RESOLUCAO",
          tese: "Resolução nº 16.995/2025 sobre licitação e pregão eletrônico.",
          rawPayload: { wp_type: "legislacao-e-atos" },
        },
        {
          id: "TCM-PA-WP-802",
          court: "TCM-PA",
          colegiado: "Tribunal Pleno",
          ano: 2025,
          indexacao: "TCM-PA; NOTICIA_PORTAL",
          tese: "Pleno realiza seminário sobre licitação em MUNICIPIO_GENERICO.",
          rawPayload: { wp_type: "posts", link: "https://www.tcmpa.tc.br/noticias/seminario-licitacao/" },
        },
        {
          id: "TCM-PA-ACORDAO-45821-2025",
          court: "TCM-PA",
          colegiado: "Tribunal Pleno",
          ano: 2025,
          tese: "Acórdão sobre contas de licitação da Câmara Municipal de MUNICIPIO_GENERICO.",
        },
      ],
      "licitação",
      "triaged",
      "TCM-PA"
    );
    expect(tcmPaRes.triage.counts.sumulas_prejulgados_consultas).toBe(1);
    expect(tcmPaRes.triage.counts.nao_classificado).toBe(1);
    expect(tcmPaRes.triage.counts.plenario).toBe(1);
    expect(tcmPaRes.triage.counts.camaras).toBe(0);

    // TCE-PA: anti-inflação para /comunicacao/noticias/, /noticias/ e /ascom/ em raw.url e hit.url
    const tcePaNews1 = classifyTcHit(
      {
        id: "TCE-PA-ITEM-1",
        court: "TCE-PA",
        colegiado: "Plenário",
        tese: "Plenário debate licitação em seminário.",
        rawPayload: { url: "https://www.tcepa.tc.br/COMUNICACAO/NOTICIAS/seminario-licitacao" },
      },
      "TCE-PA"
    );
    expect(tcePaNews1.bucket).toBe("nao_classificado");

    const tcePaNews2 = classifyTcHit(
      {
        id: "TCE-PA-ITEM-2",
        court: "TCE-PA",
        colegiado: "Plenário",
        tese: "Nota institucional da ASCOM sobre licitação.",
        url: "https://www.tcepa.tc.br/ascom/nota-licitacao",
      } as RawJurisSearchResult,
      "TCE-PA"
    );
    expect(tcePaNews2.bucket).toBe("nao_classificado");

    const tcePaSumula = classifyTcHit(
      {
        id: "TCE-PA-SUMULA-14",
        court: "TCE-PA",
        colegiado: "Tribunal Pleno",
        tese: "Súmula 14 sobre dispensa de licitação.",
      },
      "TCE-PA"
    );
    expect(tcePaSumula.bucket).toBe("sumulas_prejulgados_consultas");

    // TCE-SP e TCE-MG: Súmula/Consulta, Câmara e Pleno
    expect(
      classifyTcHit(
        { id: "SUMULA-TCESP-24", court: "TCE-SP", colegiado: "Tribunal Pleno", tese: "Súmula 24 licitação." },
        "TCE-SP"
      ).bucket
    ).toBe("sumulas_prejulgados_consultas");
    expect(
      classifyTcHit(
        { id: "TCE-SP-PROC-10-2025", court: "TCE-SP", colegiado: "2ª Câmara", tese: "Licitação regular." },
        "TCE-SP"
      ).bucket
    ).toBe("camaras");
    expect(
      classifyTcHit(
        { id: "TCE-MG-CONSULTA-1102", court: "TCE-MG", colegiado: "Tribunal Pleno", tese: "Consulta 1102 sobre licitação." },
        "TCE-MG"
      ).bucket
    ).toBe("sumulas_prejulgados_consultas");
    expect(
      classifyTcHit(
        { id: "TCE-MG-ACORDAO-50-2025", court: "TCE-MG", colegiado: "1ª Câmara", tese: "Contratação em licitação." },
        "TCE-MG"
      ).bucket
    ).toBe("camaras");
  });
});
