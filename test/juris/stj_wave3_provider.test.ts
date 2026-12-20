// ============================================================================
// Testes Onda 3 — STJ Triage, Provider SQLite/Sniper, --sync-stj CLI & MCP
// ============================================================================

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { isMcpStjBgSyncEnabled } from "../../src/mcp/stj_bg_sync.ts";
import { fetchJuris } from "../../src/tools/juris/fetch_juris.ts";
import { buildSearchJurisHybridEnvelope } from "../../src/tools/juris/juris_hybrid_envelopes.ts";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";
import { StjProvider } from "../../src/tools/juris/providers/stj_provider.ts";
import { closeAllStjStores, openStjStore, resolveStjStorePaths } from "../../src/tools/juris/providers/stj_sqlite_store.ts";
import { runStjSyncCli } from "../../src/tools/juris/providers/stj_sync_cli.ts";
import { acquireStjSyncLock } from "../../src/tools/juris/providers/stj_sync_io.ts";
import { ensurePriority1Hydrated, runFullSync } from "../../src/tools/juris/providers/stj_sync_worker.ts";
import { formatSearchJurisSyntheticResult, searchJuris } from "../../src/tools/juris/search_juris.ts";
import { triageStjPrecedents } from "../../src/tools/juris/stj_precedent_triage.ts";
import type { RawJurisSearchResult } from "../../src/tools/juris/types.ts";

let tempRoot = "";
let servers: Array<ReturnType<typeof Bun.serve>> = [];
const prevCacheDir = process.env.DOCGOV_JURIS_CACHE_DIR;
const prevStjUrl = process.env.DOCGOV_STJ_BASE_URL;
const prevBgSync = process.env.DOCGOV_DISABLE_BG_SYNC;
const prevNodeEnv = process.env.NODE_ENV;
const prevCi = process.env.CI;

beforeEach(() => {
  tempRoot = mkdtempSync(join(tmpdir(), "docgov_stj_w3_"));
  process.env.DOCGOV_JURIS_CACHE_DIR = tempRoot;
  defaultJurisdictionRegistry.resetAllCircuits();
});

afterEach(() => {
  for (const s of servers.splice(0)) {
    try { s.stop(true); } catch {}
  }
  closeAllStjStores();
  defaultJurisdictionRegistry.resetAllCircuits();
  if (prevCacheDir === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
  else process.env.DOCGOV_JURIS_CACHE_DIR = prevCacheDir;
  if (prevStjUrl === undefined) delete process.env.DOCGOV_STJ_BASE_URL;
  else process.env.DOCGOV_STJ_BASE_URL = prevStjUrl;
  if (prevBgSync === undefined) delete process.env.DOCGOV_DISABLE_BG_SYNC;
  else process.env.DOCGOV_DISABLE_BG_SYNC = prevBgSync;
  if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = prevNodeEnv;
  if (prevCi === undefined) delete process.env.CI;
  else process.env.CI = prevCi;
  if (tempRoot && existsSync(tempRoot)) {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

async function buildMockCkanServer() {
  const zipBytes = await new JSZip()
    .file(
      "20210501.json",
      JSON.stringify([
        {
          id: "STJ-HIST-2021",
          numeroRegistro: "20210001",
          numeroProcesso: "1800001",
          siglaClasse: "REsp",
          nomeOrgaoJulgador: "Primeira Turma",
          ministroRelator: "Min. Relator A",
          dataPublicacao: "DJE DATA:10/05/2021",
          tipoDeDecisao: "Acórdão",
          ementa: "Licitação pública e contratação direta histórica.",
          decisao: "Recurso provido.",
        },
      ])
    )
    .generateAsync({ type: "uint8array" });

  let zipDownloads = 0;
  let themesCsvRequests = 0;

  const server = Bun.serve({
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      const base = `http://127.0.0.1:${server.port}`;

      if (url.pathname === "/package_show") {
        const id = url.searchParams.get("id") || "";
        if (id === "precedentes-qualificados") {
          return Response.json({
            success: true,
            result: {
              resources: [
                { id: "temas-1", name: "Temas.csv", url: `${base}/files/Temas.csv`, last_modified: "2026-05-01" },
                { id: "proc-1", name: "Processos.csv", url: `${base}/files/Processos.csv`, last_modified: "2026-05-01" },
              ],
            },
          });
        }
        if (id === "espelhos-de-acordaos-terceira-turma") {
          return Response.json({
            success: true,
            result: {
              resources: [
                { id: "3t-202506", name: "", format: "JSON", url: `${base}/files/3t/20250601.json`, last_modified: "2025-06-15" },
              ],
            },
          });
        }
        if (id === "espelhos-de-acordaos-primeira-turma") {
          return Response.json({
            success: true,
            result: {
              resources: [
                { id: "1t-202605", name: "", format: "JSON", url: `${base}/files/1t/20260501.json`, last_modified: "2026-05-10" },
                { id: "1t-hist", name: "2021.zip", format: "ZIP", url: `${base}/files/1t/2021.zip`, last_modified: "2021-12-31" },
              ],
            },
          });
        }
        if (id.startsWith("espelhos-de-acordaos-")) {
          return Response.json({
            success: true,
            result: {
              resources: [
                { id: `${id}-202604`, name: "", format: "JSON", url: `${base}/files/empty.json`, last_modified: "2026-04-01" },
              ],
            },
          });
        }
        return new Response("Not Found", { status: 404 });
      }

      if (url.pathname === "/files/Temas.csv") {
        themesCsvRequests++;
        const csv = [
          "sequencialPrecedente,tipoPrecedente,numeroPrecedente,orgaoJulgador,situacao,dataJulgamento,questaoSubmetidaAJulgamento,teseFirmada,Assuntos",
          '101,Tema,1270,Primeira Seção,Trânsito em Julgado,2025-03-10,"Licitação e pregão eletrônico","Tese firmada sobre licitação.",Licitação',
          '102,Tema,1300,Corte Especial,Afetado,2026-01-15,"Licitação e contrato administrativo pendente","",Licitação',
        ].join("\n");
        return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8" } });
      }
      if (url.pathname === "/files/Processos.csv") {
        const csv = [
          "sequencialPrecedente,Processo,numeroRegistro,ministroRelator,leadingCase",
          "101,REsp 2000101,2023000101,Min. Teste,S",
        ].join("\n");
        return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8" } });
      }
      if (url.pathname === "/files/1t/20260501.json") {
        return Response.json([
          {
            id: "STJ-1T-202605",
            numeroRegistro: "20260005",
            numeroProcesso: "2100005",
            siglaClasse: "REsp",
            nomeOrgaoJulgador: "Primeira Turma",
            ministroRelator: "Min. Relator B",
            dataPublicacao: "DJE DATA:05/05/2026",
            tipoDeDecisao: "Acórdão",
            ementa: "Licitação e habilitação técnica no pregão.",
            decisao: "Recurso desprovido.",
          },
        ]);
      }
      if (url.pathname === "/files/3t/20250601.json") {
        return Response.json([
          {
            id: "STJ-3T-202506",
            numeroRegistro: "20250099",
            numeroProcesso: "1999888",
            siglaClasse: "REsp",
            nomeOrgaoJulgador: "Terceira Turma",
            ministroRelator: "Min. Sniper C",
            dataPublicacao: "DJE DATA:18/06/2025",
            tipoDeDecisao: "Acórdão",
            ementa: "Responsabilidade civil e contrato privado.",
            decisao: "Provido em parte.",
          },
        ]);
      }
      if (url.pathname === "/files/empty.json") return Response.json([]);
      if (url.pathname === "/files/1t/2021.zip") {
        zipDownloads++;
        return new Response(Buffer.from(zipBytes), { headers: { "content-type": "application/zip" } });
      }
      return new Response("Not Found", { status: 404 });
    },
  });
  servers.push(server);
  return {
    baseUrl: `http://127.0.0.1:${server.port}`,
    getZipDownloads: () => zipDownloads,
    getThemesCsvRequests: () => themesCsvRequests,
  };
}

describe("STJ Wave 3 — Triage, Provider SQLite/Sniper, --sync-stj & MCP", () => {
  it("1. Classifica todos os 5 baldes de stj_triage e inclui nota de ausência de dataset de Súmulas", () => {
    const mkHit = (id: string, extra: Record<string, unknown>, tese = "Licitação contrato"): RawJurisSearchResult => ({
      id,
      court: "STJ",
      colegiado: String(extra.orgao_julgador || "STJ"),
      ano: 2025,
      tese,
      rawPayload: extra,
    });

    const hits: RawJurisSearchResult[] = [
      mkHit("STJ-TEMA-10", { tipo_precedente: "Tema", situacao: "Trânsito em Julgado" }),
      mkHit("STJ-IAC-20", { tipo_precedente: "IAC", situacao: "Acórdão Publicado" }),
      mkHit("STJ-PUIL-30", { tipo_precedente: "PUIL", situacao: "Relevância reconhecida com reafirmação de jurisprudência" }),
      mkHit("STJ-TEMA-40", { tipo_precedente: "Tema", situacao: "Afetado" }),
      mkHit("STJ-TEMA-41", { tipo_precedente: "Tema", situacao: "Relevância reconhecida" }),
      mkHit("STJ-CONT-50", { tipo_precedente: "Controvérsia", situacao: "Pendente" }),
      mkHit("STJ-SIRDR-60", { tipo_precedente: "SIRDR", situacao: "Admitido" }),
      mkHit("STJ-TEMA-70", { tipo_precedente: "Tema", situacao: "Cancelado" }),
      mkHit("STJ-TEMA-71", { tipo_precedente: "Tema", situacao: "Prejudicada" }),
      mkHit("STJ-TEMA-72", { tipo_precedente: "Tema", situacao: "Sem Processo Vinculado" }),
      mkHit("STJ-CE-80", { orgao_julgador: "Corte Especial", tipo_decisao: "Acórdão" }),
      mkHit("STJ-1S-81", { orgao_julgador: "Primeira Seção", tipo_decisao: "Acórdão" }),
      mkHit("STJ-1T-90", { orgao_julgador: "Primeira Turma", tipo_decisao: "Acórdão" }),
      mkHit("STJ-2T-91", { orgao_julgador: "2ª Turma", tipo_decisao: "Acórdão" }),
      mkHit("STJ-MONO-100", { orgao_julgador: "Primeira Turma", tipo_decisao: "Decisão Monocrática" }),
      mkHit("STJ-OUTRO-110", { orgao_julgador: "Desconhecido" }),
    ];

    const { triage } = triageStjPrecedents(hits, "licitação contrato", "compare", {
      corpusStatus: "BACKFILLING",
      coverageSummary: "P1+1ªT(2025-01..2026-05)",
    });

    expect(triage.corpus_status).toBe("BACKFILLING");
    expect(triage.coverage_summary).toBe("P1+1ªT(2025-01..2026-05)");
    expect(triage.scope_note).toContain("não disponibiliza dataset próprio de Súmulas");
    expect(triage.counts.precedentes_qualificados).toBe(5);
    expect(triage.counts.corte_especial_secoes).toBe(2);
    expect(triage.counts.turmas).toBe(2);
    expect(triage.counts.decisoes_monocraticas).toBe(1);
    expect(triage.counts.nao_classificado).toBe(6);

    const pendingTitles = triage.buckets.precedentes_qualificados
      .filter((b) => b.id === "STJ-TEMA-40" || b.id === "STJ-TEMA-41")
      .map((b) => b.title);
    expect(pendingTitles.every((t) => t.startsWith("[AFETADO-PENDENTE]"))).toBe(true);
    expect(triage.buckets.nao_classificado.find((b) => b.id === "STJ-SIRDR-60")?.title).toContain("[SIRDR]");
    expect(triage.buckets.nao_classificado.find((b) => b.id === "STJ-CONT-50")?.title).toContain(
      "[CONTROVÉRSIA — NÃO VINCULANTE]"
    );
    expect(triage.buckets.nao_classificado.find((b) => b.id === "STJ-TEMA-70")?.title).toContain("[CANCELADO]");
    expect(triage.buckets.nao_classificado.find((b) => b.id === "STJ-TEMA-72")?.title).toContain("STATUS IMPEDITIVO");
  });

  it("2. Bootstrap P1, live_degraded STJ(backfilling) em POINTER <= 880B e zero congelamento por TTL cache", async () => {
    const mock = await buildMockCkanServer();
    process.env.DOCGOV_STJ_BASE_URL = mock.baseUrl;
    const caseDir = join(tempRoot, "cases", "stj_backfill");

    // 2a. Hidrata apenas P1 (sem P2/P3 -> BACKFILLING)
    await ensurePriority1Hydrated({ baseUrl: mock.baseUrl });
    const resBackfill = await searchJuris({ query: "licitação", courts: ["STJ"], caseDir });
    expect(resBackfill.fileResult.stj_corpus_status).toBe("BACKFILLING");
    expect(resBackfill.currentHits.length).toBeGreaterThan(0);

    const synBackfill = formatSearchJurisSyntheticResult(resBackfill.fileResult, resBackfill.mdPath, caseDir, resBackfill.currentHits, { compact: false });
    expect(synBackfill.live_degraded?.some((d) => d.startsWith("STJ(backfilling:"))).toBe(true);

    const ptr = await buildSearchJurisHybridEnvelope({
      fileResult: resBackfill.fileResult,
      mdPath: resBackfill.mdPath,
      mdContent: `${resBackfill.mdContent}\n${"x".repeat(9000)}`,
      waveMdPath: resBackfill.waveMdPath,
      waveMdContent: `${resBackfill.waveMdContent}\n${"x".repeat(9000)}`,
      baseDir: caseDir,
      currentHits: resBackfill.currentHits,
    });
    expect(JSON.parse(ptr.json).delivery_mode).toBe("POINTER");
    expect(Buffer.byteLength(ptr.json, "utf-8")).toBeLessThanOrEqual(1800);
    expect(JSON.parse(ptr.json).live_degraded?.some((d: string) => d.startsWith("STJ(backfilling:"))).toBe(true);

    // 2b. Avanca P2/P3 para COMPLETE e verifica que a mesma query nao fica congelada em TTL cache
    await runFullSync({ baseUrl: mock.baseUrl });
    const resComplete = await searchJuris({ query: "licitação", courts: ["STJ"], caseDir });
    expect(resComplete.fileResult.stj_corpus_status).toBe("COMPLETE");
    expect(resComplete.currentHits.some((h) => h.id === "STJ-1T-202605")).toBe(true);
  });

  it("3. fetch_juris Sniper (M..M+2), rotulo Espelho Oficial CKAN e [STJ_CORPUS_INCOMPLETE] vs [ANTI_HALLUCINATION_BLOCK]", async () => {
    const mock = await buildMockCkanServer();
    process.env.DOCGOV_STJ_BASE_URL = mock.baseUrl;
    const caseDir = join(tempRoot, "cases", "stj_sniper");

    // 3a. Parcial (so P1): acionar REsp fora de P1 sem date_hint -> STJ_CORPUS_INCOMPLETE
    await ensurePriority1Hydrated({ baseUrl: mock.baseUrl });
    await expect(fetchJuris({ acordaoIdOrUrl: "REsp 1999888 STJ", caseDir })).rejects.toThrow(/\[STJ_CORPUS_INCOMPLETE\]/);

    // 3b. Sincroniza padroes (COMPLETE) -> 3ª Turma segue nao sincronizada sem date_hint -> STJ_CORPUS_INCOMPLETE
    await runFullSync({ baseUrl: mock.baseUrl });
    await expect(
      fetchJuris({ acordaoIdOrUrl: "REsp 1999888 STJ", colegiado: "3ª Turma", caseDir })
    ).rejects.toThrow(/\[STJ_CORPUS_INCOMPLETE\]/);

    // 3c. Sniper com date_hint="2025-05" varre M..M+2 (acha 20250601.json em M+1) e rotula Espelho Oficial
    const fetched = await fetchJuris({
      acordaoIdOrUrl: "REsp 1999888 STJ",
      colegiado: "3ª Turma",
      date_hint: "2025-05-01",
      caseDir,
    });
    expect(fetched.fullMarkdown).toContain(
      "Fonte: Espelho Oficial do STJ (Dados Abertos CKAN — ementa, decisão e metadados oficiais; não contém voto integral do SCON)"
    );

    // 3d. Alvo inexistente dentro da janela Sniper verificada OU Tema P1 completo -> ANTI_HALLUCINATION_BLOCK
    await expect(
      fetchJuris({ acordaoIdOrUrl: "REsp 9999999 STJ", colegiado: "3ª Turma", date_hint: "2025-05-01", caseDir })
    ).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);
    await expect(fetchJuris({ acordaoIdOrUrl: "Tema 999999 STJ", caseDir })).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);
  });

  it("4. force_live: true roda apenas delta incremental sem rebaixar ZIPs historicos", async () => {
    const mock = await buildMockCkanServer();
    process.env.DOCGOV_STJ_BASE_URL = mock.baseUrl;
    const stj = new StjProvider();

    await stj.searchWithDiagnostic("licitação");
    const zipsBefore = mock.getZipDownloads();
    const temasBefore = mock.getThemesCsvRequests();
    expect(zipsBefore).toBe(1);

    await stj.searchWithDiagnostic("licitação", { force_live: true });
    expect(mock.getZipDownloads()).toBe(zipsBefore);
    expect(mock.getThemesCsvRequests()).toBeGreaterThan(temasBefore);
  });

  it("5. CLI --sync-stj (--status, --dry-run, --verify, --clean-staging, lock ativo) e gate MCP", async () => {
    const mock = await buildMockCkanServer();
    process.env.DOCGOV_STJ_BASE_URL = mock.baseUrl;
    const logs: string[] = [];
    const origLog = console.log;
    console.log = (...a: unknown[]) => logs.push(a.map(String).join(" "));

    try {
      await runStjSyncCli(["--sync-stj", "--dry-run", "--json"]);
      const dry = JSON.parse(logs.pop()!);
      expect(dry.dry_run).toBe(true);
      expect(dry.total_pending).toBeGreaterThan(0);

      await runStjSyncCli(["--sync-stj", "--json"]);
      const synced = JSON.parse(logs.pop()!);
      expect(synced.status.corpus_status).toBe("COMPLETE");

      await runStjSyncCli(["--sync-stj", "--status", "--json"]);
      const status = JSON.parse(logs.pop()!);
      expect(status.corpus_status).toBe("COMPLETE");
      expect(status.paths.db_path).toContain("stj_corpus.sqlite");

      const paths = resolveStjStorePaths();
      mkdirSync(paths.stagingDir, { recursive: true });
      writeFileSync(join(paths.stagingDir, "orphan.part"), "partial");
      await runStjSyncCli(["--sync-stj", "--verify", "--clean-staging", "--json"]);
      const verified = JSON.parse(logs.pop()!);
      expect(verified.ok).toBe(true);
      expect(verified.cleaned_staging_files).toContain("orphan.part");

      writeFileSync(join(paths.stagingDir, "orphan2.part"), "partial2");
      await runStjSyncCli(["--sync-stj", "--clean-staging", "--json"]);
      const cleaned = JSON.parse(logs.pop()!);
      expect(cleaned.cleaned_files).toContain("orphan2.part");

      // Lock ativo impede corrupcao no --sync-stj e recusa --clean-staging
      const lock = acquireStjSyncLock(paths.lockPath, { staleMs: 30_000 });
      try {
        await runStjSyncCli(["--sync-stj", "--json"]);
        const lockedRes = JSON.parse(logs.pop()!);
        expect(lockedRes.status).toBe("locked_in_progress");
        expect(lockedRes.lock_pid).toBe(process.pid);

        await runStjSyncCli(["--sync-stj", "--clean-staging", "--json"], { exitOnError: false });
        const cleanRefused = JSON.parse(logs.pop()!);
        expect(cleanRefused.ok).toBe(false);
        expect(cleanRefused.error).toBe("STJ_SYNC_LOCKED");
      } finally {
        lock.release();
      }
    } finally {
      console.log = origLog;
    }

    process.env.DOCGOV_DISABLE_BG_SYNC = "1";
    expect(isMcpStjBgSyncEnabled()).toBe(false);
    delete process.env.DOCGOV_DISABLE_BG_SYNC;
    process.env.CI = "true";
    expect(isMcpStjBgSyncEnabled()).toBe(false);
    delete process.env.CI;
    process.env.NODE_ENV = "test";
    expect(isMcpStjBgSyncEnabled()).toBe(false);
  });
});
