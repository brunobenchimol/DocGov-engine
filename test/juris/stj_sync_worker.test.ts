// ============================================================================
// Testes Unitarios — Lock wx, Anti-WAF, HTTP Range, ZIP Resume & Worker (Spoke A3a)
// ============================================================================

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import {
  closeAllStjStores,
  openStjStore,
  resolveStjStorePaths,
} from "../../src/tools/juris/providers/stj_sqlite_store.ts";
import {
  acquireStjSyncLock,
  assertNotWafHtml,
  downloadZipWithRangeResume,
  ingestZipEntries,
} from "../../src/tools/juris/providers/stj_sync_io.ts";
import {
  ensurePriority1Hydrated,
  fetchSniperMonth,
  runFullSync,
  syncIncrementalDelta,
} from "../../src/tools/juris/providers/stj_sync_worker.ts";

let tempRoot = "";
let servers: Array<ReturnType<typeof Bun.serve>> = [];
const prevCacheDir = process.env.DOCGOV_JURIS_CACHE_DIR;

beforeEach(() => {
  tempRoot = mkdtempSync(join(tmpdir(), "docgov_stj_worker_test_"));
  process.env.DOCGOV_JURIS_CACHE_DIR = tempRoot;
});

afterEach(() => {
  for (const s of servers) {
    try { s.stop(true); } catch {}
  }
  servers = [];
  closeAllStjStores();
  if (prevCacheDir === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
  else process.env.DOCGOV_JURIS_CACHE_DIR = prevCacheDir;
  if (tempRoot && existsSync(tempRoot)) {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

async function buildSampleZipBytes(entries: Record<string, unknown[]>): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(entries)) {
    zip.file(name, JSON.stringify(data));
  }
  return zip.generateAsync({ type: "uint8array" });
}

describe("STJ Sync Lock & Anti-WAF Guard", () => {
  it("enforces exclusive wx lock and recovers stale lock (dead PID or expired heartbeat)", () => {
    const paths = resolveStjStorePaths();
    const lock1 = acquireStjSyncLock(paths.lockPath, { staleMs: 5_000 });
    expect(() => acquireStjSyncLock(paths.lockPath, { staleMs: 5_000 })).toThrow(/STJ_SYNC_LOCKED|bloqueada/);
    lock1.release();
    expect(existsSync(paths.lockPath)).toBe(false);

    // Simula lock orfao de PID inexistente (ESRCH)
    mkdirSync(paths.stjDir, { recursive: true });
    writeFileSync(
      paths.lockPath,
      JSON.stringify({ pid: 99999999, started_at: "2020-01-01T00:00:00Z", heartbeat_at: new Date().toISOString() })
    );
    const lock2 = acquireStjSyncLock(paths.lockPath, { staleMs: 60_000 });
    expect(lock2.payload.pid).toBe(process.pid);
    lock2.release();

    // Simula lock com PID vivo mas heartbeat expirado
    writeFileSync(
      paths.lockPath,
      JSON.stringify({ pid: process.pid, started_at: "2020-01-01T00:00:00Z", heartbeat_at: "2020-01-01T00:00:00Z" })
    );
    const lock3 = acquireStjSyncLock(paths.lockPath, { staleMs: 1_000 });
    expect(lock3.payload.pid).toBe(process.pid);
    lock3.release();
  });

  it("rejects HTML/WAF 200 OK and 206 Partial Content responses and invalid ZIP magic headers", async () => {
    expect(() =>
      assertNotWafHtml("text/html; charset=utf-8", Buffer.from('[{"id":"1"}]'), "https://ex/a.json")
    ).toThrow(/WAF_HTML_BLOCK/);
    expect(() =>
      assertNotWafHtml("application/octet-stream", Buffer.from("<html><body>Request Rejected</body></html>"), "https://ex/a.zip")
    ).toThrow(/WAF_HTML_BLOCK/);

    const wafServer = Bun.serve({
      port: 0,
      fetch(req) {
        const range = req.headers.get("range");
        if (range) {
          return new Response("<!DOCTYPE html><html>Request Rejected</html>", {
            status: 206,
            headers: { "Content-Type": "application/octet-stream" },
          });
        }
        return new Response("<html><title>WAF</title>Request Rejected</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
      },
    });
    servers.push(wafServer);

    const paths = resolveStjStorePaths();
    await expect(
      runFullSync({ baseUrl: `http://127.0.0.1:${wafServer.port}`, orgaos: ["primeira-turma"] })
    ).rejects.toThrow(/WAF_HTML_BLOCK/);

    // Forca .part existente para testar WAF HTML dentro de 206 Partial Content
    mkdirSync(paths.stagingDir, { recursive: true });
    writeFileSync(join(paths.stagingDir, "hist.zip.part"), new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
    await expect(
      downloadZipWithRangeResume(`http://127.0.0.1:${wafServer.port}/hist.zip`, paths.stagingDir, "hist.zip")
    ).rejects.toThrow(/WAF_HTML_BLOCK/);
  });
});

describe("STJ HTTP Range Resume, Partial ZIP & Worker Lifecycle", () => {
  it("resumes ZIP downloads across 206, 200 and 416 and resumes partial ZIP ingestion before cleanup", async () => {
    const zipBytes = await buildSampleZipBytes({
      "202101.json": [{ id: "ZIP-1", numeroProcesso: "100", siglaClasse: "REsp", nomeOrgaoJulgador: "Primeira Turma", dataPublicacao: "DJE DATA:10/01/2021", ementa: "Acordao zip 1" }],
      "202102.json": [{ id: "ZIP-2", numeroProcesso: "200", siglaClasse: "REsp", nomeOrgaoJulgador: "Primeira Turma", dataPublicacao: "DJE DATA:10/02/2021", ementa: "Acordao zip 2" }],
    });

    let mode: "206" | "200" | "416" = "206";
    const srv = Bun.serve({
      port: 0,
      fetch(req) {
        const range = req.headers.get("range");
        if (range && mode === "416") {
          mode = "200";
          return new Response("Range Not Satisfiable", { status: 416 });
        }
        if (range && mode === "206") {
          const start = Number(range.replace("bytes=", "").replace("-", ""));
          return new Response(zipBytes.subarray(start), {
            status: 206,
            headers: { "Content-Type": "application/zip", "Content-Range": `bytes ${start}-${zipBytes.length - 1}/${zipBytes.length}` },
          });
        }
        return new Response(zipBytes, { status: 200, headers: { "Content-Type": "application/zip" } });
      },
    });
    servers.push(srv);

    const paths = resolveStjStorePaths();
    mkdirSync(paths.stagingDir, { recursive: true });

    // 1) 206 Partial Content
    writeFileSync(join(paths.stagingDir, "a.zip.part"), zipBytes.subarray(0, 20));
    const res206 = await downloadZipWithRangeResume(`http://127.0.0.1:${srv.port}/a.zip`, paths.stagingDir, "a.zip");
    expect(res206.status).toBe(206);
    expect(res206.resumedFromBytes).toBe(20);
    expect(readFileSync(res206.zipPath)).toEqual(Buffer.from(zipBytes));

    // 2) 200 OK (sobrescreve .part corrompido do byte 0)
    mode = "200";
    writeFileSync(join(paths.stagingDir, "b.zip.part"), Buffer.from("CORRUPT_PREFIX"));
    const res200 = await downloadZipWithRangeResume(`http://127.0.0.1:${srv.port}/b.zip`, paths.stagingDir, "b.zip");
    expect(res200.status).toBe(200);
    expect(res200.resumedFromBytes).toBe(0);

    // 3) 416 Range Not Satisfiable (remove .part e recomeca)
    mode = "416";
    writeFileSync(join(paths.stagingDir, "c.zip.part"), new Uint8Array(zipBytes.length + 50));
    const res416 = await downloadZipWithRangeResume(`http://127.0.0.1:${srv.port}/c.zip`, paths.stagingDir, "c.zip");
    expect(res416.status).toBe(200);

    // Retomada parcial de ZIP: pre-marca 202101.json como DONE -> processa somente 202102.json e remove .zip ao concluir
    const store = openStjStore();
    store.upsertCheckpoint({
      resource_key: "zip_entry:zip-id:202101.json",
      dataset: "espelhos-de-acordaos-primeira-turma",
      resource_id: "zip-id",
      entry_name: "202101.json",
      status: "DONE",
      row_count: 1,
    });
    const zipStats = await ingestZipEntries({
      store,
      zipPath: res206.zipPath,
      safeZipName: res206.safeName,
      dataset: "espelhos-de-acordaos-primeira-turma",
      resourceId: "zip-id",
    });
    expect(zipStats.entriesProcessed).toBe(1);
    expect(zipStats.rowsUpserted).toBe(1);
    expect(existsSync(res206.zipPath)).toBe(false);
    expect(store.findByIdentifier("ZIP-2")).not.toBeNull();
    expect(store.findByIdentifier("ZIP-1")).toBeNull();
  });

  it("executes UNINITIALIZED -> BACKFILLING -> COMPLETE lifecycle, deduplicates P1, delta and sniper M..M+2", async () => {
    const zipBytes = await buildSampleZipBytes({
      "202105.json": [{ id: "HIST-1", numeroProcesso: "555001", siglaClasse: "REsp", nomeOrgaoJulgador: "Primeira Turma", dataPublicacao: "DJ DATA:01/10/1990 PG:10424", ementa: "Historico antigo" }],
    });
    let p1Hits = 0;
    let zipHits = 0;
    let monthLastMod = "2026-06-30";
    let baseUrl = "";

    const ckanServer = Bun.serve({
      port: 0,
      fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === "/package_show") {
          const pkg = u.searchParams.get("id");
          if (pkg === "precedentes-qualificados") {
            p1Hits++;
            return Response.json({
              success: true,
              result: {
                resources: [
                  { id: "temas-1", name: "Temas.csv", format: "CSV", last_modified: "2026-12-13T10:00:00", url: `${baseUrl}/temas.csv` },
                  { id: "procs-1", name: "Processos.csv", format: "CSV", last_modified: "2026-12-13T10:00:00", url: `${baseUrl}/processos.csv` },
                ],
              },
            });
          }
          if (pkg === "espelhos-de-acordaos-primeira-turma") {
            return Response.json({
              success: true,
              result: {
                resources: [
                  { id: "m-202604", name: "", format: "JSON", last_modified: "2026-04-30", url: `${baseUrl}/20260430.json` },
                  { id: "m-202606", name: "20260630.json", format: "JSON", last_modified: monthLastMod, url: `${baseUrl}/20260630.json` },
                  { id: "z-2022", name: "20220508.zip", format: "ZIP", last_modified: "2022-05-08", url: `${baseUrl}/20220508.zip` },
                ],
              },
            });
          }
        }
        if (u.pathname === "/temas.csv") {
          return new Response(
            "sequencialPrecedente,tipoPrecedente,numeroPrecedente,orgaoJulgador,situacao,questaoSubmetidaAJulgamento,teseFirmada\n" +
              '700,Tema,1300,Primeira Seção,Afetado,"Questao sobre dispensa","Tese pendente"\n'
          );
        }
        if (u.pathname === "/processos.csv") {
          return new Response(
            "sequencialPrecedente,Processo,numeroRegistro,leadingCase,dataPbulicacaoAcordao\n" +
              "700,REsp 2200100,202500112233,S,2026-05-10\n"
          );
        }
        if (u.pathname === "/20260430.json") {
          return Response.json([
            { id: "AC-ABR", numeroProcesso: "3001", siglaClasse: "REsp", nomeOrgaoJulgador: "Primeira Turma", dataPublicacao: "DJE DATA:20/04/2026", ementa: "Acordao abril" },
          ]);
        }
        if (u.pathname === "/20260630.json") {
          return Response.json([
            { id: "AC-JUN", numeroProcesso: "3002", siglaClasse: "REsp", nomeOrgaoJulgador: "Primeira Turma", dataPublicacao: "DJE DATA:15/06/2026", ementa: "Sniper junho publicado dois meses depois" },
          ]);
        }
        if (u.pathname === "/20220508.zip") {
          zipHits++;
          return new Response(zipBytes, { status: 200, headers: { "Content-Type": "application/zip" } });
        }
        return new Response("Not Found", { status: 404 });
      },
    });
    servers.push(ckanServer);
    baseUrl = `http://127.0.0.1:${ckanServer.port}`;

    const store = openStjStore();
    expect(store.getStatusSummary(["espelhos-de-acordaos-primeira-turma"]).corpus_status).toBe("UNINITIALIZED");

    // P1 deduplicado em paralelo -> BACKFILLING
    const [c1, c2] = await Promise.all([
      ensurePriority1Hydrated({ baseUrl }),
      ensurePriority1Hydrated({ baseUrl }),
    ]);
    expect(c1).toBe(1);
    expect(c2).toBe(1);
    expect(p1Hits).toBe(1);
    expect(store.getStatusSummary(["espelhos-de-acordaos-primeira-turma"]).corpus_status).toBe("BACKFILLING");

    // Sniper de abril/2026 busca M(202604), M+1(202605), M+2(202606)
    const sniper = await fetchSniperMonth("1ª Turma", "2026-04-02", { baseUrl });
    expect(sniper.sniper_months_checked).toEqual(["202604", "202606"]);
    expect(sniper.acordaos_upserted).toBe(2);
    expect(store.getStatusSummary(["espelhos-de-acordaos-primeira-turma"]).corpus_status).toBe("BACKFILLING");

    // FullSync com skipP3 -> ainda BACKFILLING; FullSync completo -> COMPLETE
    const partial = await runFullSync({ baseUrl, orgaos: ["primeira-turma"], skipP3: true });
    expect(partial.status.corpus_status).toBe("BACKFILLING");
    expect(zipHits).toBe(0);

    const full = await runFullSync({ baseUrl, orgaos: ["primeira-turma"] });
    expect(full.status.corpus_status).toBe("COMPLETE");
    expect(full.status.precedentes_count).toBe(1);
    expect(full.status.acordaos_count).toBe(3);
    expect(zipHits).toBe(1);

    // Delta incremental revalida P1 + mes alterado sem rebaixar .zip
    monthLastMod = "2026-07-01";
    const delta = await syncIncrementalDelta({ baseUrl, orgaos: ["primeira-turma"] });
    expect(delta.status.corpus_status).toBe("COMPLETE");
    expect(delta.acordaos_upserted).toBe(1);
    expect(zipHits).toBe(1);
  });
});
