// ============================================================================
// I/O Seguro de Sincronizacao STJ: Lock wx, Anti-WAF, Range e JSZip Streaming
// docgov-engine — providers/stj_sync_io.ts
// ============================================================================

import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import JSZip from "jszip";
import { normalizeAcordaoItem, sanitizeStagingFilename, type StjAcordaoRecord } from "./stj_ckan_parsers.ts";
import type { StjSqliteStore } from "./stj_sqlite_store.ts";
import { PORTAL_USER_AGENT } from "../../../config/user_agents.ts";
import { notifyJurisHttpObserver } from "./http_observer.ts";

const DEFAULT_LOCK_STALE_MS = 30_000;
const DEFAULT_HEARTBEAT_MS = 10_000;
const DEFAULT_USER_AGENT = PORTAL_USER_AGENT;

export interface StjLockPayload {
  pid: number;
  started_at: string;
  heartbeat_at: string;
}

export interface StjLockHandle {
  lockPath: string;
  payload: StjLockPayload;
  release: () => void;
}

export interface StjHttpFetchOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    // Apenas ESRCH indica processo inexistente; EPERM significa processo vivo sem permissao de sinal.
    return err?.code !== "ESRCH";
  }
}

function combineSignals(timeoutMs: number, external?: AbortSignal): AbortSignal {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!external) return timeoutSig;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([external, timeoutSig]);
  }
  return external;
}

/**
 * Blindagem #8: rejeita respostas HTML/WAF mesmo quando retornadas com HTTP 200 ou 206.
 */
export function assertNotWafHtml(
  contentType: string | null | undefined,
  bytes: Uint8Array,
  url: string
): void {
  const ct = (contentType || "").toLowerCase();
  if (ct.includes("text/html") || ct.includes("application/xhtml+xml")) {
    throw new Error(`[WAF_HTML_BLOCK] Content-Type HTML inesperado (${ct}) em '${url}'.`);
  }
  const probeLen = Math.min(bytes.length, 2048);
  if (probeLen === 0) return;
  const headText = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, probeLen));
  const lower = headText.trimStart().toLowerCase();
  if (
    lower.startsWith("<!doctype") ||
    lower.startsWith("<html") ||
    lower.includes("request rejected") ||
    lower.includes("requested url was rejected")
  ) {
    throw new Error(`[WAF_HTML_BLOCK] Payload HTML/WAF detectado em '${url}'.`);
  }
}

export function assertZipMagicHeader(bytes: Uint8Array, label: string): void {
  if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error(`[INVALID_ZIP_MAGIC] Cabecalho PK ausente em '${label}'.`);
  }
}

function readZipHeaderBytes(filePath: string): Uint8Array {
  const fd = openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(4);
    const bytesRead = readSync(fd, buf, 0, 4, 0);
    return new Uint8Array(buf.subarray(0, bytesRead));
  } finally {
    closeSync(fd);
  }
}

function isLockStale(lockPath: string, staleMs: number): boolean {
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf-8")) as Partial<StjLockPayload>;
    if (typeof parsed.pid !== "number" || !isProcessAlive(parsed.pid)) return true;
    const hb = typeof parsed.heartbeat_at === "string" ? Date.parse(parsed.heartbeat_at) : 0;
    if (!Number.isFinite(hb) || hb <= 0) return true;
    return Date.now() - hb > staleMs;
  } catch {
    return true;
  }
}

export function acquireStjSyncLock(
  lockPath: string,
  options: { staleMs?: number; heartbeatMs?: number } = {}
): StjLockHandle {
  const staleMs = options.staleMs ?? DEFAULT_LOCK_STALE_MS;
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  mkdirSync(dirname(lockPath), { recursive: true });

  const nowIso = new Date().toISOString();
  const payload: StjLockPayload = { pid: process.pid, started_at: nowIso, heartbeat_at: nowIso };

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(lockPath, "wx");
      try {
        writeSync(fd, JSON.stringify(payload));
      } finally {
        closeSync(fd);
      }
      const timer = setInterval(() => {
        try {
          if (!existsSync(lockPath)) return;
          const current = JSON.parse(readFileSync(lockPath, "utf-8")) as Partial<StjLockPayload>;
          if (current.pid === payload.pid && current.started_at === payload.started_at) {
            payload.heartbeat_at = new Date().toISOString();
            writeFileSync(lockPath, JSON.stringify(payload), "utf-8");
          }
        } catch {}
      }, heartbeatMs);
      timer.unref();

      return {
        lockPath,
        payload,
        release: () => {
          clearInterval(timer);
          try {
            if (!existsSync(lockPath)) return;
            const current = JSON.parse(readFileSync(lockPath, "utf-8")) as Partial<StjLockPayload>;
            if (current.pid === payload.pid && current.started_at === payload.started_at) {
              unlinkSync(lockPath);
            }
          } catch {}
        },
      };
    } catch (err: any) {
      if (err?.code !== "EEXIST") throw err;
      if (isLockStale(lockPath, staleMs)) {
        try { unlinkSync(lockPath); } catch {}
        continue;
      }
      const lockErr: any = new Error(`Sincronizacao STJ bloqueada por lock ativo em '${lockPath}'.`);
      lockErr.code = "STJ_SYNC_LOCKED";
      throw lockErr;
    }
  }

  const lockErr: any = new Error(`Nao foi possivel adquirir lock exclusivo em '${lockPath}'.`);
  lockErr.code = "STJ_SYNC_LOCKED";
  throw lockErr;
}

export async function fetchCkanBytes(url: string, options: StjHttpFetchOptions = {}): Promise<Uint8Array> {
  const startedAt = Date.now();
  const resp = await fetch(url, {
    method: "GET",
    headers: { "User-Agent": DEFAULT_USER_AGENT, ...(options.headers || {}) },
    signal: combineSignals(options.timeoutMs ?? 20_000, options.signal),
    // @ts-ignore
    tls: { rejectUnauthorized: false },
  });
  if (!resp.ok) {
    notifyJurisHttpObserver({
      url, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
      requestBytes: 0, responseBytes: 0, contentType: resp.headers.get("content-type") || undefined,
      transport: "direct_fetch", ok: false, error: `HTTP ${resp.status}`,
    });
    throw new Error(`HTTP ${resp.status} ao baixar '${url}'.`);
  }
  const bytes = new Uint8Array(await resp.arrayBuffer());
  notifyJurisHttpObserver({
    url, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
    requestBytes: 0, responseBytes: bytes.byteLength, contentType: resp.headers.get("content-type") || undefined,
    transport: "direct_fetch", ok: true, error: null,
  }, bytes);
  assertNotWafHtml(resp.headers.get("content-type"), bytes, url);
  return bytes;
}

export async function fetchCkanJson<T = any>(url: string, options: StjHttpFetchOptions = {}): Promise<T> {
  const bytes = await fetchCkanBytes(url, options);
  const text = new TextDecoder("utf-8").decode(bytes);
  return JSON.parse(text) as T;
}

export async function downloadZipWithRangeResume(
  url: string,
  stagingDir: string,
  rawZipName: string,
  options: StjHttpFetchOptions = {}
): Promise<{ zipPath: string; safeName: string; resumedFromBytes: number; status: number }> {
  mkdirSync(stagingDir, { recursive: true });
  const safeName = sanitizeStagingFilename(rawZipName, "archive.zip");
  const finalPath = join(stagingDir, safeName);
  const partPath = join(stagingDir, `${safeName}.part`);

  if (existsSync(finalPath) && statSync(finalPath).size >= 4) {
    const hdr = readZipHeaderBytes(finalPath);
    if (hdr[0] === 0x50 && hdr[1] === 0x4b) {
      return { zipPath: finalPath, safeName, resumedFromBytes: statSync(finalPath).size, status: 200 };
    }
    try { unlinkSync(finalPath); } catch {}
  }

  let lastStatus = 200;
  let resumedFrom = 0;

  for (let attempt = 0; attempt < 2; attempt++) {
    const existingSize = existsSync(partPath) ? statSync(partPath).size : 0;
    const headers: Record<string, string> = { "User-Agent": DEFAULT_USER_AGENT, ...(options.headers || {}) };
    if (existingSize > 0) {
      headers.Range = `bytes=${existingSize}-`;
    }

    const startedAt = Date.now();
    const resp = await fetch(url, {
      method: "GET",
      headers,
      signal: combineSignals(options.timeoutMs ?? 60_000, options.signal),
      // @ts-ignore
      tls: { rejectUnauthorized: false },
    });
    lastStatus = resp.status;

    if (resp.status === 416) {
      if (existsSync(partPath)) unlinkSync(partPath);
      resumedFrom = 0;
      continue;
    }
    if (!resp.ok) {
      notifyJurisHttpObserver({
        url, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
        requestBytes: 0, responseBytes: 0, contentType: resp.headers.get("content-type") || undefined,
        transport: "direct_fetch", ok: false, error: `HTTP ${resp.status}`,
      });
      throw new Error(`HTTP ${resp.status} ao baixar ZIP '${url}'.`);
    }

    const chunk = new Uint8Array(await resp.arrayBuffer());
    notifyJurisHttpObserver({
      url, method: "GET", status: resp.status, latencyMs: Date.now() - startedAt,
      requestBytes: 0, responseBytes: chunk.byteLength, contentType: resp.headers.get("content-type") || undefined,
      transport: "direct_fetch", ok: true, error: null,
    });
    assertNotWafHtml(resp.headers.get("content-type"), chunk, url);

    if (resp.status === 206 && existingSize > 0) {
      resumedFrom = existingSize;
      appendFileSync(partPath, chunk);
    } else {
      resumedFrom = 0;
      assertZipMagicHeader(chunk, url);
      writeFileSync(partPath, chunk);
    }
    break;
  }

  const hdr = readZipHeaderBytes(partPath);
  assertZipMagicHeader(hdr, partPath);
  if (existsSync(finalPath)) {
    try { unlinkSync(finalPath); } catch {}
  }
  renameSync(partPath, finalPath);
  return { zipPath: finalPath, safeName, resumedFromBytes: resumedFrom, status: lastStatus };
}

export async function ingestZipEntries(params: {
  store: StjSqliteStore;
  zipPath: string;
  safeZipName: string;
  dataset: string;
  resourceId: string;
  lastModified?: string;
  signal?: AbortSignal;
}): Promise<{ entriesProcessed: number; rowsUpserted: number }> {
  const { store, zipPath, safeZipName, dataset, resourceId, lastModified, signal } = params;
  const zipBytes = readFileSync(zipPath);
  assertZipMagicHeader(zipBytes, zipPath);

  const zip = await JSZip.loadAsync(zipBytes, { checkCRC32: false });
  const jsonEntries = Object.keys(zip.files)
    .filter((name) => !zip.files[name].dir && /\.json$/i.test(name) && !name.startsWith("__MACOSX/"))
    .sort();

  let entriesProcessed = 0;
  let rowsUpserted = 0;

  for (const entryName of jsonEntries) {
    if (signal?.aborted) throw new Error("Sincronizacao STJ abortada.");
    const cpKey = `zip_entry:${resourceId}:${entryName}`;
    if (store.getCheckpoint(cpKey)?.status === "DONE") {
      continue;
    }

    let rawText: string | null = await zip.files[entryName].async("string");
    const parsed = JSON.parse(rawText);
    rawText = null;

    const items: any[] = Array.isArray(parsed) ? parsed : [];
    const records: StjAcordaoRecord[] = [];
    for (const item of items) {
      const norm = normalizeAcordaoItem(item, dataset);
      if (norm) records.push(norm);
    }

    store.upsertAcordaosBatch(records, {
      resource_key: cpKey,
      dataset,
      resource_id: resourceId,
      entry_name: entryName,
      last_modified: lastModified ?? null,
      status: "DONE",
      row_count: records.length,
    });

    entriesProcessed++;
    rowsUpserted += records.length;
    await Bun.sleep(0);
  }

  store.upsertCheckpoint({
    resource_key: `zip_res:${resourceId}`,
    dataset,
    resource_id: resourceId,
    entry_name: safeZipName,
    last_modified: lastModified ?? null,
    status: "DONE",
    row_count: rowsUpserted,
  });
  store.upsertCheckpoint({
    resource_key: `zip_done_file:${safeZipName}`,
    dataset,
    resource_id: resourceId,
    entry_name: safeZipName,
    last_modified: lastModified ?? null,
    status: "DONE",
    row_count: rowsUpserted,
  });

  if (existsSync(zipPath)) {
    try { unlinkSync(zipPath); } catch {}
  }
  return { entriesProcessed, rowsUpserted };
}
