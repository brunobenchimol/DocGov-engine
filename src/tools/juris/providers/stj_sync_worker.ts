// ============================================================================
// Sync Worker Retomavel do Corpus STJ via CKAN (Spoke A3a)
// docgov-engine — providers/stj_sync_worker.ts
// ============================================================================

import {
  decodeCsvBuffer,
  normalizeAcordaoItem,
  normalizePrecedentesFromCsv,
  parseCsvRfc4180,
  selectEspelhosResources,
  selectPrecedentesResources,
  type CkanResourceMeta,
  type SelectedEspelhoResource,
  type StjAcordaoRecord,
} from "./stj_ckan_parsers.ts";
import {
  DEFAULT_STJ_PUBLIC_ORGANS,
  openStjStore,
  type StjSqliteStore,
  type StjStoreStatusSummary,
} from "./stj_sqlite_store.ts";
import {
  acquireStjSyncLock,
  downloadZipWithRangeResume,
  fetchCkanBytes,
  fetchCkanJson,
  ingestZipEntries,
} from "./stj_sync_io.ts";

export const DEFAULT_STJ_CKAN_BASE_URL = "https://dadosabertos.web.stj.jus.br/api/3/action";
const DEFAULT_REVALIDATION_TTL_MS = 86_400_000; // 24h

export interface StjSyncProgressEvent {
  phase: "P1" | "P2" | "P3" | "DELTA" | "SNIPER";
  dataset: string;
  resourceId?: string;
  message: string;
  rowsProcessed?: number;
}

export interface StjSyncOptions {
  baseUrl?: string;
  cacheRootDir?: string;
  orgaos?: string[];
  signal?: AbortSignal;
  forceRefresh?: boolean;
  skipP3?: boolean;
  revalidationTtlMs?: number;
  timeoutMs?: number;
  lockStaleMs?: number;
  heartbeatMs?: number;
  onProgress?: (event: StjSyncProgressEvent) => void;
}

export interface StjSyncRunResult {
  status: StjStoreStatusSummary;
  precedentes_upserted: number;
  acordaos_upserted: number;
  resources_processed: number;
  sniper_months_checked?: string[];
}

const inFlightP1Promises = new Map<string, Promise<number>>();

export const ALL_STJ_ORGAO_SLUGS = [
  "espelhos-de-acordaos-corte-especial",
  "espelhos-de-acordaos-primeira-secao",
  "espelhos-de-acordaos-segunda-secao",
  "espelhos-de-acordaos-terceira-secao",
  "espelhos-de-acordaos-primeira-turma",
  "espelhos-de-acordaos-segunda-turma",
  "espelhos-de-acordaos-terceira-turma",
  "espelhos-de-acordaos-quarta-turma",
  "espelhos-de-acordaos-quinta-turma",
  "espelhos-de-acordaos-sexta-turma",
] as const;

const ORGAO_ALIASES: Record<string, string> = {
  "1a-turma": "espelhos-de-acordaos-primeira-turma",
  "1a turma": "espelhos-de-acordaos-primeira-turma",
  "primeira-turma": "espelhos-de-acordaos-primeira-turma",
  "primeira turma": "espelhos-de-acordaos-primeira-turma",
  "2a-turma": "espelhos-de-acordaos-segunda-turma",
  "2a turma": "espelhos-de-acordaos-segunda-turma",
  "segunda-turma": "espelhos-de-acordaos-segunda-turma",
  "segunda turma": "espelhos-de-acordaos-segunda-turma",
  "3a-turma": "espelhos-de-acordaos-terceira-turma",
  "3a turma": "espelhos-de-acordaos-terceira-turma",
  "terceira-turma": "espelhos-de-acordaos-terceira-turma",
  "terceira turma": "espelhos-de-acordaos-terceira-turma",
  "4a-turma": "espelhos-de-acordaos-quarta-turma",
  "4a turma": "espelhos-de-acordaos-quarta-turma",
  "quarta-turma": "espelhos-de-acordaos-quarta-turma",
  "quarta turma": "espelhos-de-acordaos-quarta-turma",
  "5a-turma": "espelhos-de-acordaos-quinta-turma",
  "5a turma": "espelhos-de-acordaos-quinta-turma",
  "quinta-turma": "espelhos-de-acordaos-quinta-turma",
  "quinta turma": "espelhos-de-acordaos-quinta-turma",
  "6a-turma": "espelhos-de-acordaos-sexta-turma",
  "6a turma": "espelhos-de-acordaos-sexta-turma",
  "sexta-turma": "espelhos-de-acordaos-sexta-turma",
  "sexta turma": "espelhos-de-acordaos-sexta-turma",
  "1a-secao": "espelhos-de-acordaos-primeira-secao",
  "1a secao": "espelhos-de-acordaos-primeira-secao",
  "primeira-secao": "espelhos-de-acordaos-primeira-secao",
  "primeira secao": "espelhos-de-acordaos-primeira-secao",
  "2a-secao": "espelhos-de-acordaos-segunda-secao",
  "2a secao": "espelhos-de-acordaos-segunda-secao",
  "segunda-secao": "espelhos-de-acordaos-segunda-secao",
  "segunda secao": "espelhos-de-acordaos-segunda-secao",
  "3a-secao": "espelhos-de-acordaos-terceira-secao",
  "3a secao": "espelhos-de-acordaos-terceira-secao",
  "terceira-secao": "espelhos-de-acordaos-terceira-secao",
  "terceira secao": "espelhos-de-acordaos-terceira-secao",
  "corte-especial": "espelhos-de-acordaos-corte-especial",
  "corte especial": "espelhos-de-acordaos-corte-especial",
};

export function resolveOrgaoPackageSlug(input: string): string {
  const norm = (input || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ª°]/g, "a");
  if (!norm) return "espelhos-de-acordaos-primeira-secao";
  if (norm.startsWith("espelhos-de-acordaos-")) return norm;
  if (ORGAO_ALIASES[norm]) return ORGAO_ALIASES[norm];
  return `espelhos-de-acordaos-${norm.replace(/\s+/g, "-")}`;
}

function getBaseUrl(options?: StjSyncOptions): string {
  return (
    options?.baseUrl?.trim() ||
    process.env.DOCGOV_STJ_BASE_URL?.trim() ||
    DEFAULT_STJ_CKAN_BASE_URL
  ).replace(/\/+$/, "");
}

function isFreshDone(store: StjSqliteStore, key: string, ttlMs: number): boolean {
  const cp = store.getCheckpoint(key);
  if (!cp || cp.status !== "DONE") return false;
  const ts = Date.parse(cp.updated_at);
  return Number.isFinite(ts) && Date.now() - ts < ttlMs;
}

async function fetchPackageResources(
  baseUrl: string,
  packageSlug: string,
  options?: StjSyncOptions
): Promise<CkanResourceMeta[]> {
  const url = `${baseUrl}/package_show?id=${encodeURIComponent(packageSlug)}`;
  const data = await fetchCkanJson<{ success?: boolean; result?: { resources?: CkanResourceMeta[] } }>(url, {
    timeoutMs: options?.timeoutMs ?? 15_000,
    signal: options?.signal,
  });
  const resources = data?.result?.resources;
  if (!Array.isArray(resources)) {
    throw new Error(`CKAN package_show invalido para '${packageSlug}'.`);
  }
  return resources;
}

async function hydratePrecedentesInternal(store: StjSqliteStore, options?: StjSyncOptions): Promise<number> {
  const ttlMs = options?.revalidationTtlMs ?? DEFAULT_REVALIDATION_TTL_MS;
  if (!options?.forceRefresh && isFreshDone(store, "phase:p1:precedentes-qualificados", ttlMs)) {
    return 0;
  }

  const baseUrl = getBaseUrl(options);
  const resources = await fetchPackageResources(baseUrl, "precedentes-qualificados", options);
  const { temas, processos } = selectPrecedentesResources(resources);

  const cpKey = `p1:${temas.id}:${processos.id}`;
  const prev = store.getCheckpoint(cpKey);
  if (
    !options?.forceRefresh &&
    prev?.status === "DONE" &&
    prev.last_modified === `${temas.last_modified || ""}|${processos.last_modified || ""}`
  ) {
    store.upsertCheckpoint({
      resource_key: "phase:p1:precedentes-qualificados",
      dataset: "precedentes-qualificados",
      resource_id: temas.id,
      status: "DONE",
      row_count: prev.row_count,
    });
    return 0;
  }

  options?.onProgress?.({ phase: "P1", dataset: "precedentes-qualificados", message: "Baixando Temas.csv e Processos.csv" });
  const [temasBytes, procBytes] = await Promise.all([
    fetchCkanBytes(temas.url!, { timeoutMs: options?.timeoutMs ?? 30_000, signal: options?.signal }),
    fetchCkanBytes(processos.url!, { timeoutMs: options?.timeoutMs ?? 30_000, signal: options?.signal }),
  ]);

  const temasRows = parseCsvRfc4180(decodeCsvBuffer(temasBytes));
  const procRows = parseCsvRfc4180(decodeCsvBuffer(procBytes));
  const records = normalizePrecedentesFromCsv(temasRows, procRows);

  store.upsertPrecedentesBatch(records, {
    resource_key: cpKey,
    dataset: "precedentes-qualificados",
    resource_id: temas.id,
    last_modified: `${temas.last_modified || ""}|${processos.last_modified || ""}`,
    status: "DONE",
    row_count: records.length,
  });
  store.upsertCheckpoint({
    resource_key: "phase:p1:precedentes-qualificados",
    dataset: "precedentes-qualificados",
    resource_id: temas.id,
    status: "DONE",
    row_count: records.length,
  });
  return records.length;
}

export async function ensurePriority1Hydrated(options?: StjSyncOptions): Promise<number> {
  const store = openStjStore(options?.cacheRootDir);
  const key = store.paths.dbPath;
  const inFlight = inFlightP1Promises.get(key);
  if (inFlight) return inFlight;

  const task = hydratePrecedentesInternal(store, options).finally(() => {
    if (inFlightP1Promises.get(key) === task) {
      inFlightP1Promises.delete(key);
    }
  });
  inFlightP1Promises.set(key, task);
  return task;
}

async function ingestMonthlyResource(
  store: StjSqliteStore,
  dataset: string,
  sel: SelectedEspelhoResource,
  options?: StjSyncOptions
): Promise<number> {
  if (options?.signal?.aborted) throw new Error("Sincronizacao STJ abortada.");
  const res = sel.resource;
  const cpKey = `res:${res.id}`;
  const prev = store.getCheckpoint(cpKey);
  if (!options?.forceRefresh && prev?.status === "DONE" && (prev.last_modified || "") === (res.last_modified || "")) {
    return 0;
  }

  const payload = await fetchCkanJson<any>(res.url!, {
    timeoutMs: options?.timeoutMs ?? 30_000,
    signal: options?.signal,
  });
  const items: any[] = Array.isArray(payload) ? payload : [];
  const records: StjAcordaoRecord[] = [];
  for (const item of items) {
    const norm = normalizeAcordaoItem(item, dataset);
    if (norm) records.push(norm);
  }

  store.upsertAcordaosBatch(records, {
    resource_key: cpKey,
    dataset,
    resource_id: res.id,
    entry_name: sel.dateStamp || res.name || "",
    last_modified: res.last_modified ?? null,
    status: "DONE",
    row_count: records.length,
  });
  await Bun.sleep(0);
  return records.length;
}

export async function runFullSync(options: StjSyncOptions = {}): Promise<StjSyncRunResult> {
  const store = openStjStore(options.cacheRootDir);
  const lock = acquireStjSyncLock(store.paths.lockPath, {
    staleMs: options.lockStaleMs,
    heartbeatMs: options.heartbeatMs,
  });

  try {
    const targetOrgaos = (options.orgaos?.length ? options.orgaos : [...DEFAULT_STJ_PUBLIC_ORGANS]).map(resolveOrgaoPackageSlug);
    store.upsertCheckpoint({
      resource_key: "meta:target_orgaos",
      dataset: "meta",
      resource_id: "target_orgaos",
      entry_name: JSON.stringify(targetOrgaos),
      status: "DONE",
      row_count: targetOrgaos.length,
    });

    const baseUrl = getBaseUrl(options);
    const ttlMs = options.revalidationTtlMs ?? DEFAULT_REVALIDATION_TTL_MS;
    let precCount = await hydratePrecedentesInternal(store, options);
    let acCount = 0;
    let resCount = precCount > 0 ? 1 : 0;

    const packageCache = new Map<string, ReturnType<typeof selectEspelhosResources>>();
    const getOrgaoResources = async (slug: string) => {
      const cached = packageCache.get(slug);
      if (cached) return cached;
      const raw = await fetchPackageResources(baseUrl, slug, options);
      const selected = selectEspelhosResources(raw);
      packageCache.set(slug, selected);
      return selected;
    };

    // P2: mensais 2026 -> 2022 na ordem fixa
    for (const slug of targetOrgaos) {
      if (!options.forceRefresh && isFreshDone(store, `phase:p2:${slug}`, ttlMs)) continue;
      const { monthly } = await getOrgaoResources(slug);
      for (const sel of monthly) {
        const rows = await ingestMonthlyResource(store, slug, sel, options);
        if (rows > 0) { acCount += rows; resCount++; }
      }
      store.upsertCheckpoint({ resource_key: `phase:p2:${slug}`, dataset: slug, resource_id: `p2:${slug}`, status: "DONE", row_count: monthly.length });
    }

    // P3: historicos .zip pre-2022
    if (!options.skipP3) {
      for (const slug of targetOrgaos) {
        if (!options.forceRefresh && isFreshDone(store, `phase:p3:${slug}`, ttlMs)) continue;
        const { historicalZips } = await getOrgaoResources(slug);
        for (const sel of historicalZips) {
          const res = sel.resource;
          const zipCp = store.getCheckpoint(`zip_res:${res.id}`);
          if (!options.forceRefresh && zipCp?.status === "DONE" && (zipCp.last_modified || "") === (res.last_modified || "")) {
            continue;
          }
          const rawName = res.name || res.url!.split("/").pop() || `${res.id}.zip`;
          const dl = await downloadZipWithRangeResume(res.url!, store.paths.stagingDir, rawName, {
            timeoutMs: options.timeoutMs ?? 60_000,
            signal: options.signal,
          });
          const resZip = await ingestZipEntries({
            store,
            zipPath: dl.zipPath,
            safeZipName: dl.safeName,
            dataset: slug,
            resourceId: res.id,
            lastModified: res.last_modified,
            signal: options.signal,
          });
          acCount += resZip.rowsUpserted;
          resCount += resZip.entriesProcessed;
        }
        store.upsertCheckpoint({ resource_key: `phase:p3:${slug}`, dataset: slug, resource_id: `p3:${slug}`, status: "DONE", row_count: historicalZips.length });
      }
    }

    return {
      status: store.getStatusSummary(targetOrgaos),
      precedentes_upserted: precCount,
      acordaos_upserted: acCount,
      resources_processed: resCount,
    };
  } finally {
    lock.release();
  }
}

export async function syncIncrementalDelta(options: StjSyncOptions = {}): Promise<StjSyncRunResult> {
  const store = openStjStore(options.cacheRootDir);
  const lock = acquireStjSyncLock(store.paths.lockPath, { staleMs: options.lockStaleMs, heartbeatMs: options.heartbeatMs });
  try {
    const targetOrgaos = (options.orgaos?.length ? options.orgaos : [...DEFAULT_STJ_PUBLIC_ORGANS]).map(resolveOrgaoPackageSlug);
    const baseUrl = getBaseUrl(options);
    const precCount = await hydratePrecedentesInternal(store, { ...options, forceRefresh: true });
    let acCount = 0;
    let resCount = precCount > 0 ? 1 : 0;

    for (const slug of targetOrgaos) {
      const { monthly } = selectEspelhosResources(await fetchPackageResources(baseUrl, slug, options));
      const latestChanged = monthly.find((sel) => {
        const prev = store.getCheckpoint(`res:${sel.resource.id}`);
        return !prev || prev.status !== "DONE" || (prev.last_modified || "") !== (sel.resource.last_modified || "");
      });
      if (latestChanged) {
        const rows = await ingestMonthlyResource(store, slug, latestChanged, { ...options, forceRefresh: true });
        acCount += rows;
        resCount++;
      }
    }

    return {
      status: store.getStatusSummary(targetOrgaos),
      precedentes_upserted: precCount,
      acordaos_upserted: acCount,
      resources_processed: resCount,
    };
  } finally {
    lock.release();
  }
}

function buildSniperMonthWindow(dateHint: string): string[] {
  const raw = (dateHint || "").trim();
  let year = 0;
  let month = 1;
  const isoMatch = raw.match(/(\d{4})[-/](\d{1,2})/);
  const brMatch = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  const yearOnly = raw.match(/\b(19\d{2}|20\d{2})\b/);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Math.max(1, Math.min(12, Number(isoMatch[2])));
  } else if (brMatch) {
    year = Number(brMatch[3]);
    month = Math.max(1, Math.min(12, Number(brMatch[2])));
  } else if (yearOnly) {
    year = Number(yearOnly[1]);
  } else {
    throw new Error(`date_hint invalido para Modo Sniper: '${dateHint}'.`);
  }

  const keys: string[] = [];
  for (let offset = 0; offset < 3; offset++) {
    const totalMonths = year * 12 + (month - 1) + offset;
    const y = Math.floor(totalMonths / 12);
    const m = (totalMonths % 12) + 1;
    keys.push(`${y}${String(m).padStart(2, "0")}`);
  }
  return keys;
}

export async function fetchSniperMonth(
  orgaoSlug: string,
  dateHint: string,
  options: StjSyncOptions = {}
): Promise<StjSyncRunResult> {
  const store = openStjStore(options.cacheRootDir);
  const slug = resolveOrgaoPackageSlug(orgaoSlug);
  const baseUrl = getBaseUrl(options);
  const monthWindow = buildSniperMonthWindow(dateHint);
  const { monthly } = selectEspelhosResources(await fetchPackageResources(baseUrl, slug, options));

  let acCount = 0;
  let resCount = 0;
  const checked: string[] = [];

  for (const monthKey of monthWindow) {
    const matches = monthly.filter((m) => m.monthKey === monthKey);
    if (matches.length === 0) continue;
    checked.push(monthKey);
    for (const sel of matches) {
      const rows = await ingestMonthlyResource(store, slug, sel, options);
      acCount += rows;
      resCount++;
    }
  }

  return {
    status: store.getStatusSummary(),
    precedentes_upserted: 0,
    acordaos_upserted: acCount,
    resources_processed: resCount,
    sniper_months_checked: checked,
  };
}
