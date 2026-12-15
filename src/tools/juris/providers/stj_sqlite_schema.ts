// ============================================================================
// Schema SQLite WAL / FTS5, Tipos e Resolucao de Caminhos STJ (Spoke A3a)
// docgov-engine — providers/stj_sqlite_schema.ts
// ============================================================================

import os from "node:os";
import { join, resolve } from "node:path";
import type { StjCorpusStatus } from "../triage_types.ts";

export const DEFAULT_STJ_PUBLIC_ORGANS = [
  "espelhos-de-acordaos-primeira-turma",
  "espelhos-de-acordaos-segunda-turma",
  "espelhos-de-acordaos-primeira-secao",
  "espelhos-de-acordaos-corte-especial",
] as const;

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

export interface StjStorePaths {
  rootDir: string;
  stjDir: string;
  dbPath: string;
  walPath: string;
  shmPath: string;
  lockPath: string;
  stagingDir: string;
}

export interface CkanCheckpointInput {
  resource_key: string;
  dataset: string;
  resource_id: string;
  entry_name?: string;
  last_modified?: string | null;
  status: "PENDING" | "IN_PROGRESS" | "DONE" | "ERROR";
  row_count: number;
}

export interface CkanCheckpointRow extends CkanCheckpointInput {
  entry_name: string;
  updated_at: string;
}

export interface StjCorpusSearchHit {
  kind: "PRECEDENTE" | "ACORDAO";
  id: string;
  rank: number;
  orgao_julgador: string;
  data_publicacao_iso: string | null;
  titulo: string;
  ementa_ou_tese: string;
  record: Record<string, unknown>;
}

export interface StjStoreStatusSummary {
  corpus_status: StjCorpusStatus;
  db_path: string;
  precedentes_count: number;
  acordaos_count: number;
  checkpoints_done: number;
  checkpoints_total: number;
  min_data_publicacao_iso: string | null;
  max_data_publicacao_iso: string | null;
  orgaos: string[];
  db_bytes: number;
  wal_bytes: number;
  staging_bytes: number;
  lock_active: boolean;
  lock_pid: number | null;
  lock_heartbeat_at: string | null;
  lock_stale: boolean;
}

export interface StjIntegrityReport {
  ok: boolean;
  quick_check: string;
  precedentes_fts_ok: boolean;
  acordaos_fts_ok: boolean;
  orphan_staging_files: string[];
  cleaned_staging_files: string[];
  error?: string;
}

export function resolveStjStorePaths(overrideCacheRoot?: string): StjStorePaths {
  const customRoot = overrideCacheRoot?.trim() || process.env.DOCGOV_JURIS_CACHE_DIR?.trim();
  let rootDir: string;

  if (customRoot) {
    rootDir = resolve(customRoot);
  } else if (process.platform === "win32") {
    const localApp = process.env.LOCALAPPDATA?.trim() || join(os.homedir(), "AppData", "Local");
    rootDir = join(localApp, "docgov-engine", "juris_cache");
  } else {
    const xdgCache = process.env.XDG_CACHE_HOME?.trim() || join(os.homedir(), ".cache");
    rootDir = join(xdgCache, "docgov-engine", "juris_cache");
  }

  const stjDir = join(rootDir, "stj");
  return {
    rootDir,
    stjDir,
    dbPath: join(stjDir, "stj_corpus.sqlite"),
    walPath: join(stjDir, "stj_corpus.sqlite-wal"),
    shmPath: join(stjDir, "stj_corpus.sqlite-shm"),
    lockPath: join(stjDir, "stj_sync.lock"),
    stagingDir: join(stjDir, "staging"),
  };
}

const PREC_FTS_COLS =
  "tipo_precedente, numero_precedente, orgao_julgador, situacao, questao_submetida, tese_firmada, assuntos, referencia_legislativa, informacoes_complementares, processos_json";
const PREC_NEW_COLS =
  "new.tipo_precedente, new.numero_precedente, new.orgao_julgador, new.situacao, new.questao_submetida, new.tese_firmada, new.assuntos, new.referencia_legislativa, new.informacoes_complementares, new.processos_json";
const PREC_OLD_COLS =
  "old.tipo_precedente, old.numero_precedente, old.orgao_julgador, old.situacao, old.questao_submetida, old.tese_firmada, old.assuntos, old.referencia_legislativa, old.informacoes_complementares, old.processos_json";

const AC_FTS_COLS =
  "id, numero_registro, numero_processo, sigla_classe, orgao_julgador, relator, tipo_decisao, ementa, decisao, tese_juridica, tema, referencias_legislativas, notas, informacoes_complementares";
const AC_NEW_COLS =
  "new.id, new.numero_registro, new.numero_processo, new.sigla_classe, new.orgao_julgador, new.relator, new.tipo_decisao, new.ementa, new.decisao, new.tese_juridica, new.tema, new.referencias_legislativas, new.notas, new.informacoes_complementares";
const AC_OLD_COLS =
  "old.id, old.numero_registro, old.numero_processo, old.sigla_classe, old.orgao_julgador, old.relator, old.tipo_decisao, old.ementa, old.decisao, old.tese_juridica, old.tema, old.referencias_legislativas, old.notas, old.informacoes_complementares";

export const STJ_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS ckan_checkpoints (
  resource_key TEXT PRIMARY KEY,
  dataset TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  entry_name TEXT NOT NULL DEFAULT '',
  last_modified TEXT,
  status TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stj_precedentes (
  rowid INTEGER PRIMARY KEY,
  sequencial_precedente TEXT NOT NULL UNIQUE,
  tipo_precedente TEXT,
  numero_precedente TEXT,
  orgao_julgador TEXT,
  situacao TEXT,
  data_afetacao TEXT,
  data_julgamento TEXT,
  data_publicacao TEXT,
  questao_submetida TEXT,
  tese_firmada TEXT,
  informacoes_complementares TEXT,
  anotacoes_nugepnac TEXT,
  delimitacao_julgado TEXT,
  referencia_legislativa TEXT,
  referencia_sumular TEXT,
  sumula_originada TEXT,
  assuntos TEXT,
  numero_repercussao_geral_stf TEXT,
  processos_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS stj_acordaos (
  rowid INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  dataset TEXT NOT NULL,
  numero_registro TEXT,
  numero_processo TEXT,
  sigla_classe TEXT,
  orgao_julgador TEXT,
  relator TEXT,
  data_publicacao_iso TEXT,
  data_publicacao_raw TEXT,
  tipo_decisao TEXT,
  ementa TEXT,
  decisao TEXT,
  tese_juridica TEXT,
  tema TEXT,
  referencias_legislativas TEXT,
  notas TEXT,
  informacoes_complementares TEXT
);

CREATE INDEX IF NOT EXISTS idx_stj_acordaos_reg ON stj_acordaos(numero_registro);
CREATE INDEX IF NOT EXISTS idx_stj_acordaos_proc ON stj_acordaos(numero_processo);
CREATE INDEX IF NOT EXISTS idx_stj_acordaos_pub ON stj_acordaos(data_publicacao_iso);
CREATE INDEX IF NOT EXISTS idx_stj_acordaos_ds ON stj_acordaos(dataset);
CREATE INDEX IF NOT EXISTS idx_stj_prec_num ON stj_precedentes(numero_precedente);

CREATE VIRTUAL TABLE IF NOT EXISTS stj_precedentes_fts USING fts5(
  ${PREC_FTS_COLS},
  content='stj_precedentes', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE IF NOT EXISTS stj_acordaos_fts USING fts5(
  ${AC_FTS_COLS},
  content='stj_acordaos', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS stj_precedentes_ai AFTER INSERT ON stj_precedentes BEGIN
  INSERT INTO stj_precedentes_fts(rowid, ${PREC_FTS_COLS}) VALUES (new.rowid, ${PREC_NEW_COLS});
END;
CREATE TRIGGER IF NOT EXISTS stj_precedentes_ad AFTER DELETE ON stj_precedentes BEGIN
  INSERT INTO stj_precedentes_fts(stj_precedentes_fts, rowid, ${PREC_FTS_COLS}) VALUES ('delete', old.rowid, ${PREC_OLD_COLS});
END;
CREATE TRIGGER IF NOT EXISTS stj_precedentes_au AFTER UPDATE ON stj_precedentes BEGIN
  INSERT INTO stj_precedentes_fts(stj_precedentes_fts, rowid, ${PREC_FTS_COLS}) VALUES ('delete', old.rowid, ${PREC_OLD_COLS});
  INSERT INTO stj_precedentes_fts(rowid, ${PREC_FTS_COLS}) VALUES (new.rowid, ${PREC_NEW_COLS});
END;

CREATE TRIGGER IF NOT EXISTS stj_acordaos_ai AFTER INSERT ON stj_acordaos BEGIN
  INSERT INTO stj_acordaos_fts(rowid, ${AC_FTS_COLS}) VALUES (new.rowid, ${AC_NEW_COLS});
END;
CREATE TRIGGER IF NOT EXISTS stj_acordaos_ad AFTER DELETE ON stj_acordaos BEGIN
  INSERT INTO stj_acordaos_fts(stj_acordaos_fts, rowid, ${AC_FTS_COLS}) VALUES ('delete', old.rowid, ${AC_OLD_COLS});
END;
CREATE TRIGGER IF NOT EXISTS stj_acordaos_au AFTER UPDATE ON stj_acordaos BEGIN
  INSERT INTO stj_acordaos_fts(stj_acordaos_fts, rowid, ${AC_FTS_COLS}) VALUES ('delete', old.rowid, ${AC_OLD_COLS});
  INSERT INTO stj_acordaos_fts(rowid, ${AC_FTS_COLS}) VALUES (new.rowid, ${AC_NEW_COLS});
END;
`;
