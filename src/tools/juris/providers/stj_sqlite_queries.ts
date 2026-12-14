// ============================================================================
// Consultas, Busca FTS5, Status e Integridade do Corpus STJ (Spoke A3a)
// docgov-engine — providers/stj_sqlite_queries.ts
// ============================================================================

import type { Database } from "bun:sqlite";
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { StjCorpusStatus } from "../triage_types.ts";
import { buildRelaxedFts5Query, buildSafeFts5Query } from "./stj_ckan_parsers.ts";
import {
  DEFAULT_STJ_PUBLIC_ORGANS,
  type CkanCheckpointRow,
  type StjCorpusSearchHit,
  type StjIntegrityReport,
  type StjStorePaths,
  type StjStoreStatusSummary,
} from "./stj_sqlite_schema.ts";

function safeFileSize(filePath: string): number {
  try {
    return existsSync(filePath) ? statSync(filePath).size : 0;
  } catch {
    return 0;
  }
}

export function formatStjPublicId(rawId: string): string {
  const clean = String(rawId || "").trim();
  if (!clean) return clean;
  return /^STJ[-_]/i.test(clean) ? clean : `STJ-${clean}`;
}

export function mapPrecedenteHit(p: Record<string, any>, rank: number): StjCorpusSearchHit {
  return {
    kind: "PRECEDENTE",
    id: `STJ-${p.tipo_precedente || "TEMA"}-${p.numero_precedente || p.sequencial_precedente}`,
    rank,
    orgao_julgador: String(p.orgao_julgador || ""),
    data_publicacao_iso: p.data_publicacao ? String(p.data_publicacao) : null,
    titulo: `${p.tipo_precedente || "Tema"} ${p.numero_precedente || p.sequencial_precedente} (${p.situacao || ""})`.trim(),
    ementa_ou_tese: String(p.tese_firmada || p.questao_submetida || ""),
    record: p,
  };
}

export function mapAcordaoHit(a: Record<string, any>, rank: number): StjCorpusSearchHit {
  return {
    kind: "ACORDAO",
    id: formatStjPublicId(String(a.id)),
    rank,
    orgao_julgador: String(a.orgao_julgador || ""),
    data_publicacao_iso: a.data_publicacao_iso ? String(a.data_publicacao_iso) : null,
    titulo: `${a.sigla_classe || "Acordao"} ${a.numero_processo || a.id}`.trim(),
    ementa_ou_tese: String(a.tese_juridica || a.ementa || ""),
    record: a,
  };
}

const STJ_COLEGIADO_CANONICAL_MAP: Record<string, string> = {
  "1a turma": "primeira-turma",
  "1 turma": "primeira-turma",
  "t1": "primeira-turma",
  "primeira turma": "primeira-turma",
  "2a turma": "segunda-turma",
  "2 turma": "segunda-turma",
  "t2": "segunda-turma",
  "segunda turma": "segunda-turma",
  "3a turma": "terceira-turma",
  "3 turma": "terceira-turma",
  "t3": "terceira-turma",
  "terceira turma": "terceira-turma",
  "4a turma": "quarta-turma",
  "4 turma": "quarta-turma",
  "t4": "quarta-turma",
  "quarta turma": "quarta-turma",
  "5a turma": "quinta-turma",
  "5 turma": "quinta-turma",
  "t5": "quinta-turma",
  "quinta turma": "quinta-turma",
  "6a turma": "sexta-turma",
  "6 turma": "sexta-turma",
  "t6": "sexta-turma",
  "sexta turma": "sexta-turma",
  "1a secao": "primeira-secao",
  "1 secao": "primeira-secao",
  "s1": "primeira-secao",
  "primeira secao": "primeira-secao",
  "2a secao": "segunda-secao",
  "2 secao": "segunda-secao",
  "s2": "segunda-secao",
  "segunda secao": "segunda-secao",
  "3a secao": "terceira-secao",
  "3 secao": "terceira-secao",
  "s3": "terceira-secao",
  "terceira secao": "terceira-secao",
  "corte especial": "corte-especial",
  "ce": "corte-especial",
};

export function normalizeStjColegiadoSlug(input: string): string {
  const norm = String(input || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ªº°]/g, "a")
    .replace(/^espelhos[-_\s]+de[-_\s]+acordaos[-_\s]+/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!norm) return "";
  return STJ_COLEGIADO_CANONICAL_MAP[norm] || norm.replace(/\s+/g, "-");
}

export function matchesStjColegiado(
  orgaoJulgador: string | undefined,
  dataset: string | undefined,
  requestedColegiado: string
): boolean {
  const target = normalizeStjColegiadoSlug(requestedColegiado);
  if (!target) return true;
  const normOrgao = normalizeStjColegiadoSlug(orgaoJulgador || "");
  if (normOrgao && (normOrgao === target || normOrgao.includes(target) || target.includes(normOrgao))) {
    return true;
  }
  const normDs = normalizeStjColegiadoSlug(dataset || "");
  return !!normDs && (normDs === target || normDs.includes(target));
}

export function hasStjColegiadoCoverage(db: Database, requestedColegiado: string): boolean {
  const target = normalizeStjColegiadoSlug(requestedColegiado);
  if (!target) return true;

  const orgaoRows = db
    .query(
      `SELECT DISTINCT orgao_julgador, dataset FROM stj_acordaos WHERE orgao_julgador != '' OR dataset != ''
       UNION
       SELECT DISTINCT orgao_julgador, '' AS dataset FROM stj_precedentes WHERE orgao_julgador != ''`
    )
    .all() as Array<{ orgao_julgador?: string; dataset?: string }>;

  if (orgaoRows.some((r) => matchesStjColegiado(r.orgao_julgador, r.dataset, target))) {
    return true;
  }

  const cpRows = db
    .query("SELECT resource_key, dataset FROM ckan_checkpoints WHERE status = 'DONE'")
    .all() as Array<{ resource_key?: string; dataset?: string }>;
  return cpRows.some((r) => matchesStjColegiado(undefined, r.dataset || r.resource_key, target));
}

function executeCorpusFtsOnce(
  db: Database,
  ftsQuery: string,
  cap: number,
  colegiado?: string
): StjCorpusSearchHit[] {
  const fetchLimit = colegiado ? Math.max(cap * 6, 120) : cap;
  const precRows = db
    .query(
      `SELECT p.*, bm25(stj_precedentes_fts) AS rank FROM stj_precedentes_fts f
       JOIN stj_precedentes p ON p.rowid = f.rowid WHERE stj_precedentes_fts MATCH ? ORDER BY rank LIMIT ?`
    )
    .all(ftsQuery, fetchLimit) as Array<Record<string, any>>;

  const acordRows = db
    .query(
      `SELECT a.*, bm25(stj_acordaos_fts) AS rank FROM stj_acordaos_fts f
       JOIN stj_acordaos a ON a.rowid = f.rowid WHERE stj_acordaos_fts MATCH ? ORDER BY rank LIMIT ?`
    )
    .all(ftsQuery, fetchLimit) as Array<Record<string, any>>;

  const filteredPrec = colegiado
    ? precRows.filter((p) => matchesStjColegiado(p.orgao_julgador, undefined, colegiado))
    : precRows;
  const filteredAcord = colegiado
    ? acordRows.filter((a) => matchesStjColegiado(a.orgao_julgador, a.dataset, colegiado))
    : acordRows;

  return [
    ...filteredPrec.map((p) => mapPrecedenteHit(p, Number(p.rank || 0))),
    ...filteredAcord.map((a) => mapAcordaoHit(a, Number(a.rank || 0))),
  ]
    .sort((a, b) => a.rank - b.rank)
    .slice(0, cap);
}

export function queryCorpusFts(
  db: Database,
  query: string,
  limit = 20,
  colegiado?: string
): StjCorpusSearchHit[] {
  const ftsQuery = buildSafeFts5Query(query);
  if (!ftsQuery) return [];
  const cap = Math.max(1, Math.min(200, limit));
  const cleanColegiado = colegiado?.trim() || undefined;

  const strictHits = executeCorpusFtsOnce(db, ftsQuery, cap, cleanColegiado);
  if (strictHits.length > 0) return strictHits;

  const relaxedQuery = buildRelaxedFts5Query(query);
  if (!relaxedQuery || relaxedQuery === ftsQuery) return [];
  return executeCorpusFtsOnce(db, relaxedQuery, cap, cleanColegiado);
}

export function queryByIdentifier(db: Database, ref: string): StjCorpusSearchHit | null {
  const raw = (ref || "").trim();
  if (!raw) return null;

  const temaMatch = raw.match(/\b(Tema|IAC|PUIL)\s*[-:#]?\s*(\d+)\b/i);
  if (temaMatch) {
    const [, kindRaw, num] = temaMatch;
    const prec =
      (db
        .query(
          `SELECT * FROM stj_precedentes WHERE numero_precedente = ? AND (tipo_precedente = '' OR UPPER(tipo_precedente) = UPPER(?) OR ? = 'TEMA') LIMIT 1`
        )
        .get(num, kindRaw, kindRaw.toUpperCase()) as Record<string, any> | null) ||
      (db.query("SELECT * FROM stj_precedentes WHERE numero_precedente = ? LIMIT 1").get(num) as Record<string, any> | null);
    if (prec) return mapPrecedenteHit(prec, 0);
  }

  const stjNumericMatch = raw.match(/^STJ[-_](\d+)$/i);
  if (stjNumericMatch) {
    const numId = stjNumericMatch[1]!;
    const byNumericId =
      (db
        .query("SELECT * FROM stj_acordaos WHERE id = ? OR numero_registro = ? OR numero_processo = ? LIMIT 1")
        .get(raw, raw, raw) as Record<string, any> | null) ||
      (db
        .query(
          "SELECT * FROM stj_acordaos WHERE id = ? OR numero_registro = ? OR REPLACE(REPLACE(REPLACE(numero_registro, '.', ''), '-', ''), '/', '') = ? LIMIT 1"
        )
        .get(numId, numId, numId) as Record<string, any> | null);
    return byNumericId ? mapAcordaoHit(byNumericId, 0) : null;
  }

  const strippedStj = raw.replace(/^STJ[-_]/i, "").trim();
  const digitsOnly = raw.replace(/\D/g, "");
  const classMatch = raw.match(/\b(REsp|AREsp|RMS|MS|AgInt|AgRg|EDcl|EREsp|CC|Rcl|HC|QO)\b/i);
  const acordao =
    (db
      .query("SELECT * FROM stj_acordaos WHERE id = ? OR numero_registro = ? OR numero_processo = ? LIMIT 1")
      .get(raw, raw, raw) as Record<string, any> | null) ||
    (strippedStj && strippedStj !== raw
      ? (db
          .query("SELECT * FROM stj_acordaos WHERE id = ? OR numero_registro = ? OR numero_processo = ? LIMIT 1")
          .get(strippedStj, strippedStj, strippedStj) as Record<string, any> | null)
      : null) ||
    (/^\d+$/.test(raw)
      ? (db
          .query(
            "SELECT * FROM stj_acordaos WHERE id = ? OR id = ? OR numero_registro = ? OR REPLACE(REPLACE(REPLACE(numero_registro, '.', ''), '-', ''), '/', '') = ? LIMIT 1"
          )
          .get(`STJ-${raw}`, raw, raw, raw) as Record<string, any> | null)
      : null) ||
    (digitsOnly.length >= 4
      ? (db
          .query(
            `SELECT * FROM stj_acordaos WHERE (REPLACE(REPLACE(numero_processo, '.', ''), '-', '') = ? OR numero_registro = ?) ${
              classMatch ? "AND UPPER(sigla_classe) LIKE ?" : ""
            } LIMIT 1`
          )
          .get(...(classMatch ? [digitsOnly, digitsOnly, `%${classMatch[1].toUpperCase()}%`] : [digitsOnly, digitsOnly])) as Record<string, any> | null)
      : null);

  if (acordao) return mapAcordaoHit(acordao, 0);

  if (digitsOnly.length >= 4) {
    const precByProc = db
      .query("SELECT * FROM stj_precedentes WHERE processos_json LIKE ? LIMIT 1")
      .get(`%${digitsOnly}%`) as Record<string, any> | null;
    if (precByProc) return mapPrecedenteHit(precByProc, 0);
  }
  return null;
}

export function queryStatusSummary(
  db: Database,
  paths: StjStorePaths,
  getCheckpoint: (key: string) => CkanCheckpointRow | null,
  targetOrgaos?: string[]
): StjStoreStatusSummary {
  const precCount = Number((db.query("SELECT COUNT(*) AS c FROM stj_precedentes").get() as any)?.c || 0);
  const acCount = Number((db.query("SELECT COUNT(*) AS c FROM stj_acordaos").get() as any)?.c || 0);
  const cpTotal = Number((db.query("SELECT COUNT(*) AS c FROM ckan_checkpoints").get() as any)?.c || 0);
  const cpDone = Number((db.query("SELECT COUNT(*) AS c FROM ckan_checkpoints WHERE status = 'DONE'").get() as any)?.c || 0);
  const dateRange = db
    .query("SELECT MIN(data_publicacao_iso) AS min_d, MAX(data_publicacao_iso) AS max_d FROM stj_acordaos WHERE data_publicacao_iso IS NOT NULL")
    .get() as { min_d?: string | null; max_d?: string | null } | null;
  const orgaoRows = db
    .query("SELECT DISTINCT orgao_julgador FROM stj_acordaos WHERE orgao_julgador != '' ORDER BY orgao_julgador")
    .all() as Array<{ orgao_julgador: string }>;

  let configured = targetOrgaos && targetOrgaos.length > 0 ? targetOrgaos : undefined;
  if (!configured) {
    const metaRow = getCheckpoint("meta:target_orgaos");
    if (metaRow?.entry_name) {
      try {
        const parsed = JSON.parse(metaRow.entry_name);
        if (Array.isArray(parsed) && parsed.length > 0) configured = parsed;
      } catch {}
    }
  }
  const organsToVerify = configured || [...DEFAULT_STJ_PUBLIC_ORGANS];

  let corpusStatus: StjCorpusStatus;
  if (precCount === 0 && acCount === 0 && cpDone === 0) {
    corpusStatus = "UNINITIALIZED";
  } else {
    const p1Done = getCheckpoint("phase:p1:precedentes-qualificados")?.status === "DONE";
    const allOrgaosComplete = organsToVerify.every(
      (slug) =>
        getCheckpoint(`phase:p2:${slug}`)?.status === "DONE" &&
        getCheckpoint(`phase:p3:${slug}`)?.status === "DONE"
    );
    corpusStatus = p1Done && allOrgaosComplete ? "COMPLETE" : "BACKFILLING";
  }

  let stagingBytes = 0;
  if (existsSync(paths.stagingDir)) {
    for (const f of readdirSync(paths.stagingDir)) stagingBytes += safeFileSize(join(paths.stagingDir, f));
  }

  let lockActive = false;
  let lockPid: number | null = null;
  let lockHeartbeat: string | null = null;
  let lockStale = false;
  if (existsSync(paths.lockPath)) {
    lockActive = true;
    try {
      const parsed = JSON.parse(readFileSync(paths.lockPath, "utf-8"));
      lockPid = typeof parsed.pid === "number" ? parsed.pid : null;
      lockHeartbeat = typeof parsed.heartbeat_at === "string" ? parsed.heartbeat_at : null;
      const hbMs = lockHeartbeat ? Date.parse(lockHeartbeat) : 0;
      lockStale = !hbMs || Date.now() - hbMs > 30_000;
    } catch {
      lockStale = true;
    }
  }

  return {
    corpus_status: corpusStatus,
    db_path: paths.dbPath,
    precedentes_count: precCount,
    acordaos_count: acCount,
    checkpoints_done: cpDone,
    checkpoints_total: cpTotal,
    min_data_publicacao_iso: dateRange?.min_d ?? null,
    max_data_publicacao_iso: dateRange?.max_d ?? null,
    orgaos: orgaoRows.map((r) => r.orgao_julgador),
    db_bytes: safeFileSize(paths.dbPath),
    wal_bytes: safeFileSize(paths.walPath),
    staging_bytes: stagingBytes,
    lock_active: lockActive,
    lock_pid: lockPid,
    lock_heartbeat_at: lockHeartbeat,
    lock_stale: lockStale,
  };
}

export function runStoreIntegrityCheck(
  db: Database,
  paths: StjStorePaths,
  getCheckpoint: (key: string) => CkanCheckpointRow | null,
  options: { cleanOrphanStaging?: boolean } = {}
): StjIntegrityReport {
  let quickCheck = "error";
  let precOk = false;
  let acordOk = false;
  const orphans: string[] = [];
  const cleaned: string[] = [];
  let errMsg: string | undefined;

  try {
    const qc = db.query("PRAGMA quick_check").get() as Record<string, string> | null;
    quickCheck = qc ? String(Object.values(qc)[0]) : "unknown";
    db.exec("INSERT INTO stj_precedentes_fts(stj_precedentes_fts) VALUES('integrity-check');");
    precOk = true;
    db.exec("INSERT INTO stj_acordaos_fts(stj_acordaos_fts) VALUES('integrity-check');");
    acordOk = true;
  } catch (e: any) {
    errMsg = e?.message || String(e);
  }

  if (existsSync(paths.stagingDir)) {
    const lockExists = existsSync(paths.lockPath);
    for (const file of readdirSync(paths.stagingDir)) {
      const full = join(paths.stagingDir, file);
      const isDoneZip = !file.endsWith(".part") && getCheckpoint(`zip_done_file:${file}`)?.status === "DONE";
      if (isDoneZip || !lockExists) {
        orphans.push(file);
        if (options.cleanOrphanStaging) {
          try {
            unlinkSync(full);
            cleaned.push(file);
          } catch {}
        }
      }
    }
  }

  return {
    ok: quickCheck === "ok" && precOk && acordOk,
    quick_check: quickCheck,
    precedentes_fts_ok: precOk,
    acordaos_fts_ok: acordOk,
    orphan_staging_files: orphans,
    cleaned_staging_files: cleaned,
    ...(errMsg ? { error: errMsg } : {}),
  };
}
