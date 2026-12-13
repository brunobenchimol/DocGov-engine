// ============================================================================
// CLI de Sincronizacao, Diagnostico e Integridade do Corpus STJ (--sync-stj)
// docgov-engine v1.7.14 — providers/stj_sync_cli.ts
// ============================================================================

import { existsSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import {
  selectEspelhosResources,
  selectPrecedentesResources,
  type CkanResourceMeta,
} from "./stj_ckan_parsers.ts";
import {
  closeAllStjStores,
  DEFAULT_STJ_PUBLIC_ORGANS,
  openStjStore,
  type StjSqliteStore,
  type StjStoreStatusSummary,
} from "./stj_sqlite_store.ts";
import { fetchCkanJson } from "./stj_sync_io.ts";
import {
  ALL_STJ_ORGAO_SLUGS,
  DEFAULT_STJ_CKAN_BASE_URL,
  resolveOrgaoPackageSlug,
  runFullSync,
} from "./stj_sync_worker.ts";

function getFlagValue(args: string[], flag: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === flag && args[i + 1] && !args[i + 1]!.startsWith("--")) {
      return args[i + 1];
    }
    if (a.startsWith(`${flag}=`)) {
      return a.slice(flag.length + 1);
    }
  }
  return undefined;
}

function resolveTargetOrgaos(rawOrgao?: string): string[] {
  if (!rawOrgao || !rawOrgao.trim()) return [...DEFAULT_STJ_PUBLIC_ORGANS];
  const norm = rawOrgao.trim().toLowerCase();
  if (norm === "all" || norm === "todos") return [...ALL_STJ_ORGAO_SLUGS];
  return rawOrgao
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(resolveOrgaoPackageSlug);
}

function getBaseUrl(): string {
  return (process.env.DOCGOV_STJ_BASE_URL?.trim() || DEFAULT_STJ_CKAN_BASE_URL).replace(/\/+$/, "");
}

function buildStatusReport(store: StjSqliteStore, orgaoArg?: string) {
  const targetOrgaos = orgaoArg ? resolveTargetOrgaos(orgaoArg) : [...DEFAULT_STJ_PUBLIC_ORGANS];
  const summary: StjStoreStatusSummary = store.getStatusSummary(targetOrgaos);
  const p1 = store.getCheckpoint("phase:p1:precedentes-qualificados");

  const organsTable = (orgaoArg ? targetOrgaos : [...ALL_STJ_ORGAO_SLUGS]).map((slug) => {
    const p2 = store.getCheckpoint(`phase:p2:${slug}`);
    const p3 = store.getCheckpoint(`phase:p3:${slug}`);
    return {
      slug,
      default_public: (DEFAULT_STJ_PUBLIC_ORGANS as readonly string[]).includes(slug),
      p2_status: p2?.status || "PENDING",
      p2_updated_at: p2?.updated_at || null,
      p3_status: p3?.status || "PENDING",
      p3_updated_at: p3?.updated_at || null,
    };
  });

  const timestamps = [
    p1?.updated_at,
    ...organsTable.flatMap((o) => [o.p2_updated_at, o.p3_updated_at]),
  ].filter((t): t is string => Boolean(t));
  timestamps.sort((a, b) => Date.parse(b) - Date.parse(a));

  const pending: string[] = [];
  if (p1?.status !== "DONE") pending.push("phase:p1:precedentes-qualificados");
  for (const slug of targetOrgaos) {
    const row = organsTable.find((o) => o.slug === slug);
    if (!row || row.p2_status !== "DONE") pending.push(`phase:p2:${slug}`);
    if (!row || row.p3_status !== "DONE") pending.push(`phase:p3:${slug}`);
  }

  return {
    corpus_status: summary.corpus_status,
    paths: {
      db_path: store.paths.dbPath,
      wal_path: store.paths.walPath,
      shm_path: store.paths.shmPath,
      lock_path: store.paths.lockPath,
      staging_dir: store.paths.stagingDir,
    },
    sizes_bytes: {
      db_bytes: summary.db_bytes,
      wal_bytes: summary.wal_bytes,
      staging_bytes: summary.staging_bytes,
    },
    counts: {
      precedentes: summary.precedentes_count,
      acordaos: summary.acordaos_count,
      checkpoints_done: summary.checkpoints_done,
      checkpoints_total: summary.checkpoints_total,
    },
    coverage: {
      min_data_publicacao_iso: summary.min_data_publicacao_iso,
      max_data_publicacao_iso: summary.max_data_publicacao_iso,
      orgaos_presentes: summary.orgaos,
    },
    lock: {
      active: summary.lock_active,
      pid: summary.lock_pid,
      heartbeat_at: summary.lock_heartbeat_at,
      stale: summary.lock_stale,
    },
    last_ckan_check: timestamps[0] || null,
    p1: {
      status: p1?.status || "PENDING",
      row_count: p1?.row_count || 0,
      updated_at: p1?.updated_at || null,
    },
    organs: organsTable,
    pending,
  };
}

function formatStatusText(r: ReturnType<typeof buildStatusReport>): string {
  const lines = [
    `STJ Corpus Status: ${r.corpus_status}`,
    `DB: ${r.paths.db_path} (${r.sizes_bytes.db_bytes} B | WAL: ${r.sizes_bytes.wal_bytes} B | staging: ${r.sizes_bytes.staging_bytes} B)`,
    `Registros: precedentes=${r.counts.precedentes}, acordaos=${r.counts.acordaos}, checkpoints=${r.counts.checkpoints_done}/${r.counts.checkpoints_total}`,
    `Cobertura datas: ${r.coverage.min_data_publicacao_iso || "N/A"} .. ${r.coverage.max_data_publicacao_iso || "N/A"}`,
    `Lock: ${r.lock.active ? `ATIVO (pid=${r.lock.pid}, heartbeat=${r.lock.heartbeat_at}, stale=${r.lock.stale})` : "livre"}`,
    `Ultima checagem CKAN: ${r.last_ckan_check || "nunca"}`,
    `P1 (precedentes-qualificados): ${r.p1.status} (${r.p1.row_count} regs)`,
    "Orgaos:",
    ...r.organs.map((o) => `  - ${o.slug}: P2=${o.p2_status} | P3=${o.p3_status}`),
    `Pendencias (${r.pending.length}): ${r.pending.length > 0 ? r.pending.join(", ") : "nenhuma"}`,
  ];
  return lines.join("\n");
}

async function runDryRun(store: StjSqliteStore, targetOrgaos: string[], asJson: boolean): Promise<void> {
  const baseUrl = getBaseUrl();
  const fetchPkg = async (slug: string): Promise<CkanResourceMeta[]> => {
    const url = `${baseUrl}/package_show?id=${encodeURIComponent(slug)}`;
    const data = await fetchCkanJson<{ result?: { resources?: CkanResourceMeta[] } }>(url, { timeoutMs: 15_000 });
    return Array.isArray(data?.result?.resources) ? data.result.resources : [];
  };

  const p1Resources = await fetchPkg("precedentes-qualificados");
  const { temas, processos } = selectPrecedentesResources(p1Resources);
  const p1Cp = store.getCheckpoint(`p1:${temas.id}:${processos.id}`);
  const p1ExpectedMod = `${temas.last_modified || ""}|${processos.last_modified || ""}`;
  const p1Pending = !p1Cp || p1Cp.status !== "DONE" || (p1Cp.last_modified || "") !== p1ExpectedMod;

  const organsDelta: Array<{
    slug: string;
    monthly_pending: Array<{ id: string; dateStamp?: string; last_modified?: string }>;
    zips_pending: Array<{ id: string; name?: string; last_modified?: string }>;
  }> = [];

  for (const slug of targetOrgaos) {
    const raw = await fetchPkg(slug);
    const { monthly, historicalZips } = selectEspelhosResources(raw);
    const monthlyPending = monthly
      .filter((sel) => {
        const prev = store.getCheckpoint(`res:${sel.resource.id}`);
        return !prev || prev.status !== "DONE" || (prev.last_modified || "") !== (sel.resource.last_modified || "");
      })
      .map((sel) => ({ id: sel.resource.id, dateStamp: sel.dateStamp, last_modified: sel.resource.last_modified }));
    const zipsPending = historicalZips
      .filter((sel) => {
        const prev = store.getCheckpoint(`zip_res:${sel.resource.id}`);
        return !prev || prev.status !== "DONE" || (prev.last_modified || "") !== (sel.resource.last_modified || "");
      })
      .map((sel) => ({ id: sel.resource.id, name: sel.resource.name, last_modified: sel.resource.last_modified }));
    organsDelta.push({ slug, monthly_pending: monthlyPending, zips_pending: zipsPending });
  }

  const totalPending =
    (p1Pending ? 1 : 0) +
    organsDelta.reduce((acc, o) => acc + o.monthly_pending.length + o.zips_pending.length, 0);

  const report = { dry_run: true, base_url: baseUrl, p1_pending: p1Pending, organs: organsDelta, total_pending: totalPending };
  if (asJson) {
    console.log(JSON.stringify(report));
  } else {
    console.log(`STJ Dry-Run (${baseUrl}): ${totalPending} recurso(s) pendente(s) | P1=${p1Pending ? "PENDENTE" : "EM DIA"}`);
    for (const o of organsDelta) {
      console.log(`  - ${o.slug}: mensais=${o.monthly_pending.length}, zips=${o.zips_pending.length}`);
    }
  }
}

function cleanStagingStandalone(store: StjSqliteStore): { cleaned_files: string[] } {
  const cleaned: string[] = [];
  if (existsSync(store.paths.stagingDir)) {
    for (const name of readdirSync(store.paths.stagingDir)) {
      try {
        unlinkSync(join(store.paths.stagingDir, name));
        cleaned.push(name);
      } catch {}
    }
  }
  return { cleaned_files: cleaned };
}

export async function runStjSyncCli(
  args: string[],
  options: { exitOnError?: boolean } = {}
): Promise<boolean> {
  if (!args.includes("--sync-stj")) return false;

  const asJson = args.includes("--json");
  const isStatus = args.includes("--status");
  const isDryRun = args.includes("--dry-run");
  const isVerify = args.includes("--verify");
  const cleanStaging = args.includes("--clean-staging");
  const orgaoArg = getFlagValue(args, "--orgao");
  const targetOrgaos = resolveTargetOrgaos(orgaoArg);
  let exitCode = 0;

  try {
    const store = openStjStore();

    if (isStatus) {
      const report = buildStatusReport(store, orgaoArg);
      console.log(asJson ? JSON.stringify(report) : formatStatusText(report));
      return true;
    }

    if (isVerify || cleanStaging) {
      const summary = store.getStatusSummary(targetOrgaos);
      if (cleanStaging && summary.lock_active && !summary.lock_stale) {
        const msg = `Recusado --clean-staging: lock ativo em execucao (pid=${summary.lock_pid}, heartbeat=${summary.lock_heartbeat_at}).`;
        if (asJson) {
          console.log(JSON.stringify({ ok: false, error: "STJ_SYNC_LOCKED", message: msg, lock_pid: summary.lock_pid }));
        } else {
          console.error(msg);
        }
        exitCode = 1;
        return true;
      }

      if (isVerify) {
        const report = store.verifyIntegrity({ cleanOrphanStaging: cleanStaging });
        console.log(
          asJson
            ? JSON.stringify(report)
            : `STJ Verify: ok=${report.ok} quick_check=${report.quick_check} prec_fts=${report.precedentes_fts_ok} acord_fts=${report.acordaos_fts_ok} orfaos=${report.orphan_staging_files.length} limpos=${report.cleaned_staging_files.length}`
        );
        if (!report.ok) exitCode = 1;
        return true;
      }

      const res = cleanStagingStandalone(store);
      console.log(
        asJson
          ? JSON.stringify({ ok: true, ...res })
          : `Staging STJ limpo: ${res.cleaned_files.length} arquivo(s) removido(s).`
      );
      return true;
    }

    if (isDryRun) {
      await runDryRun(store, targetOrgaos, asJson);
      return true;
    }

    const summaryBefore = store.getStatusSummary(targetOrgaos);
    if (summaryBefore.lock_active && !summaryBefore.lock_stale) {
      const info = {
        status: "locked_in_progress",
        lock_pid: summaryBefore.lock_pid,
        lock_heartbeat_at: summaryBefore.lock_heartbeat_at,
        corpus_status: summaryBefore.corpus_status,
        precedentes_count: summaryBefore.precedentes_count,
        acordaos_count: summaryBefore.acordaos_count,
      };
      console.log(
        asJson
          ? JSON.stringify(info)
          : `Sincronizacao STJ ja ativa em outro processo (PID=${info.lock_pid}, heartbeat=${info.lock_heartbeat_at}). Progresso atual: ${info.corpus_status} | precedentes=${info.precedentes_count}, acordaos=${info.acordaos_count}.`
      );
      return true;
    }

    try {
      const res = await runFullSync({
        orgaos: targetOrgaos,
        onProgress: asJson
          ? undefined
          : (ev) => console.log(`[STJ ${ev.phase}] ${ev.dataset}: ${ev.message}`),
      });
      console.log(
        asJson
          ? JSON.stringify(res)
          : `STJ Sync concluido: ${res.status.corpus_status} | precedentes=${res.status.precedentes_count} (+${res.precedentes_upserted}), acordaos=${res.status.acordaos_count} (+${res.acordaos_upserted})`
      );
    } catch (err: any) {
      if (err?.code === "STJ_SYNC_LOCKED") {
        const s = store.getStatusSummary(targetOrgaos);
        console.log(
          asJson
            ? JSON.stringify({ status: "locked_in_progress", lock_pid: s.lock_pid, corpus_status: s.corpus_status })
            : `Sincronizacao STJ ja ativa em outro processo (PID=${s.lock_pid}). Estado: ${s.corpus_status}.`
        );
        return true;
      }
      throw err;
    }
  } finally {
    closeAllStjStores();
    if (exitCode !== 0 && options.exitOnError !== false) {
      process.exit(exitCode);
    }
  }

  return true;
}
