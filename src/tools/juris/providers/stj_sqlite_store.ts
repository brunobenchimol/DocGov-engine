// ============================================================================
// Store SQLite WAL + FTS5 do Corpus STJ (Spoke A3a)
// docgov-engine — providers/stj_sqlite_store.ts
// ============================================================================

import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, renameSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { StjAcordaoRecord, StjPrecedenteRecord } from "./stj_ckan_parsers.ts";
import {
  hasStjColegiadoCoverage,
  queryByIdentifier,
  queryCorpusFts,
  queryStatusSummary,
  runStoreIntegrityCheck,
} from "./stj_sqlite_queries.ts";
import {
  DEFAULT_STJ_PUBLIC_ORGANS,
  resolveStjStorePaths,
  STJ_SCHEMA_SQL,
  type CkanCheckpointInput,
  type CkanCheckpointRow,
  type StjCorpusSearchHit,
  type StjIntegrityReport,
  type StjStorePaths,
  type StjStoreStatusSummary,
} from "./stj_sqlite_schema.ts";

export {
  DEFAULT_STJ_PUBLIC_ORGANS,
  resolveStjStorePaths,
  type CkanCheckpointInput,
  type CkanCheckpointRow,
  type StjCorpusSearchHit,
  type StjIntegrityReport,
  type StjStorePaths,
  type StjStoreStatusSummary,
};

const openStores = new Map<string, StjSqliteStore>();

function pruneCorruptBackupsAndSidecars(paths: StjStorePaths): void {
  if (!existsSync(paths.stjDir)) return;
  for (const name of readdirSync(paths.stjDir)) {
    if (name.startsWith("stj_corpus.sqlite.corrupt.")) {
      try { unlinkSync(join(paths.stjDir, name)); } catch {}
    }
  }
  for (const sidecar of [paths.walPath, paths.shmPath]) {
    if (existsSync(sidecar)) {
      try { unlinkSync(sidecar); } catch {}
    }
  }
}

function initAndVerifyDb(paths: StjStorePaths): Database {
  const db = new Database(paths.dbPath, { create: true, readwrite: true });
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA user_version = 1;");
    db.exec(STJ_SCHEMA_SQL);
    const qc = db.query("PRAGMA quick_check").get() as Record<string, string> | null;
    const qcVal = qc ? Object.values(qc)[0] : "";
    if (qcVal !== "ok") {
      throw new Error(`PRAGMA quick_check falhou: ${qcVal}`);
    }
    db.exec("INSERT INTO stj_precedentes_fts(stj_precedentes_fts) VALUES('integrity-check');");
    db.exec("INSERT INTO stj_acordaos_fts(stj_acordaos_fts) VALUES('integrity-check');");
    return db;
  } catch (err) {
    try { db.close(false); } catch {}
    throw err;
  }
}

export class StjSqliteStore {
  public readonly paths: StjStorePaths;
  private db: Database;
  public recoveredFromCorruption = false;

  constructor(paths: StjStorePaths) {
    this.paths = paths;
    mkdirSync(paths.stjDir, { recursive: true });
    mkdirSync(paths.stagingDir, { recursive: true });
    try {
      this.db = initAndVerifyDb(paths);
    } catch {
      this.recoveredFromCorruption = true;
      pruneCorruptBackupsAndSidecars(paths);
      if (existsSync(paths.dbPath)) {
        try {
          renameSync(paths.dbPath, join(paths.stjDir, `stj_corpus.sqlite.corrupt.${Date.now()}`));
        } catch {
          try { unlinkSync(paths.dbPath); } catch {}
        }
      }
      this.db = initAndVerifyDb(paths);
    }
  }

  public getCheckpoint(resourceKey: string): CkanCheckpointRow | null {
    return (
      (this.db
        .query("SELECT * FROM ckan_checkpoints WHERE resource_key = ?")
        .get(resourceKey) as CkanCheckpointRow | null) || null
    );
  }

  public upsertCheckpoint(cp: CkanCheckpointInput): void {
    this.db
      .query(
        `INSERT INTO ckan_checkpoints (resource_key, dataset, resource_id, entry_name, last_modified, status, row_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(resource_key) DO UPDATE SET
           dataset=excluded.dataset, resource_id=excluded.resource_id, entry_name=excluded.entry_name,
           last_modified=excluded.last_modified, status=excluded.status, row_count=excluded.row_count, updated_at=excluded.updated_at`
      )
      .run(
        cp.resource_key,
        cp.dataset,
        cp.resource_id,
        cp.entry_name || "",
        cp.last_modified ?? null,
        cp.status,
        cp.row_count,
        new Date().toISOString()
      );
  }

  private runBatchInTx<T>(
    records: T[],
    batchSize: number,
    checkpoint: CkanCheckpointInput | undefined,
    writeRow: (row: T) => void
  ): number {
    const step = Math.max(1, Math.min(1000, batchSize));
    if (records.length === 0 && checkpoint) {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        this.upsertCheckpoint(checkpoint);
        this.db.exec("COMMIT");
      } catch (e) {
        this.db.exec("ROLLBACK");
        throw e;
      }
      return 0;
    }

    for (let i = 0; i < records.length; i += step) {
      const slice = records.slice(i, i + step);
      const isLast = i + step >= records.length;
      this.db.exec("BEGIN IMMEDIATE");
      try {
        for (const row of slice) writeRow(row);
        if (isLast && checkpoint) this.upsertCheckpoint(checkpoint);
        this.db.exec("COMMIT");
      } catch (e) {
        this.db.exec("ROLLBACK");
        throw e;
      }
    }
    return records.length;
  }

  public upsertPrecedentesBatch(records: StjPrecedenteRecord[], checkpoint?: CkanCheckpointInput, batchSize = 500): number {
    const stmt = this.db.prepare(
      `INSERT INTO stj_precedentes (
        sequencial_precedente, tipo_precedente, numero_precedente, orgao_julgador, situacao,
        data_afetacao, data_julgamento, data_publicacao, questao_submetida, tese_firmada,
        informacoes_complementares, anotacoes_nugepnac, delimitacao_julgado, referencia_legislativa,
        referencia_sumular, sumula_originada, assuntos, numero_repercussao_geral_stf, processos_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(sequencial_precedente) DO UPDATE SET
        tipo_precedente=excluded.tipo_precedente, numero_precedente=excluded.numero_precedente,
        orgao_julgador=excluded.orgao_julgador, situacao=excluded.situacao,
        data_afetacao=excluded.data_afetacao, data_julgamento=excluded.data_julgamento,
        data_publicacao=excluded.data_publicacao, questao_submetida=excluded.questao_submetida,
        tese_firmada=excluded.tese_firmada, informacoes_complementares=excluded.informacoes_complementares,
        anotacoes_nugepnac=excluded.anotacoes_nugepnac, delimitacao_julgado=excluded.delimitacao_julgado,
        referencia_legislativa=excluded.referencia_legislativa, referencia_sumular=excluded.referencia_sumular,
        sumula_originada=excluded.sumula_originada, assuntos=excluded.assuntos,
        numero_repercussao_geral_stf=excluded.numero_repercussao_geral_stf, processos_json=excluded.processos_json`
    );
    try {
      return this.runBatchInTx(records, batchSize, checkpoint, (r) => {
        stmt.run(
          r.sequencial_precedente, r.tipo_precedente, r.numero_precedente, r.orgao_julgador, r.situacao,
          r.data_afetacao, r.data_julgamento, r.data_publicacao, r.questao_submetida, r.tese_firmada,
          r.informacoes_complementares, r.anotacoes_nugepnac, r.delimitacao_julgado, r.referencia_legislativa,
          r.referencia_sumular, r.sumula_originada, r.assuntos, r.numero_repercussao_geral_stf, r.processos_json
        );
      });
    } finally {
      try { stmt.finalize(); } catch {}
    }
  }

  public upsertAcordaosBatch(records: StjAcordaoRecord[], checkpoint?: CkanCheckpointInput, batchSize = 500): number {
    const stmt = this.db.prepare(
      `INSERT INTO stj_acordaos (
        id, dataset, numero_registro, numero_processo, sigla_classe, orgao_julgador, relator,
        data_publicacao_iso, data_publicacao_raw, tipo_decisao, ementa, decisao,
        tese_juridica, tema, referencias_legislativas, notas, informacoes_complementares
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        dataset=excluded.dataset, numero_registro=excluded.numero_registro, numero_processo=excluded.numero_processo,
        sigla_classe=excluded.sigla_classe, orgao_julgador=excluded.orgao_julgador, relator=excluded.relator,
        data_publicacao_iso=excluded.data_publicacao_iso, data_publicacao_raw=excluded.data_publicacao_raw,
        tipo_decisao=excluded.tipo_decisao, ementa=excluded.ementa, decisao=excluded.decisao,
        tese_juridica=excluded.tese_juridica, tema=excluded.tema,
        referencias_legislativas=excluded.referencias_legislativas, notas=excluded.notas,
        informacoes_complementares=excluded.informacoes_complementares`
    );
    try {
      return this.runBatchInTx(records, batchSize, checkpoint, (r) => {
        stmt.run(
          r.id, r.dataset, r.numero_registro, r.numero_processo, r.sigla_classe, r.orgao_julgador, r.relator,
          r.data_publicacao_iso, r.data_publicacao_raw, r.tipo_decisao, r.ementa, r.decisao,
          r.tese_juridica, r.tema, r.referencias_legislativas, r.notas, r.informacoes_complementares
        );
      });
    } finally {
      try { stmt.finalize(); } catch {}
    }
  }

  public searchCorpus(
    query: string,
    limit = 20,
    options?: { colegiado?: string }
  ): StjCorpusSearchHit[] {
    return queryCorpusFts(this.db, query, limit, options?.colegiado);
  }

  public hasColegiadoCoverage(colegiado: string): boolean {
    return hasStjColegiadoCoverage(this.db, colegiado);
  }

  public findByIdentifier(ref: string): StjCorpusSearchHit | null {
    return queryByIdentifier(this.db, ref);
  }

  public getStatusSummary(targetOrgaos?: string[]): StjStoreStatusSummary {
    return queryStatusSummary(this.db, this.paths, (k) => this.getCheckpoint(k), targetOrgaos);
  }

  public verifyIntegrity(options: { cleanOrphanStaging?: boolean } = {}): StjIntegrityReport {
    return runStoreIntegrityCheck(this.db, this.paths, (k) => this.getCheckpoint(k), options);
  }

  public closeStore(): void {
    try { this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);"); } catch {}
    try { this.db.close(false); } catch {}
    openStores.delete(this.paths.dbPath);
  }
}

export function openStjStore(overrideCacheRoot?: string): StjSqliteStore {
  const paths = resolveStjStorePaths(overrideCacheRoot);
  const existing = openStores.get(paths.dbPath);
  if (existing) return existing;
  const store = new StjSqliteStore(paths);
  openStores.set(paths.dbPath, store);
  return store;
}

export function closeStjStore(overrideCacheRoot?: string): void {
  const paths = resolveStjStorePaths(overrideCacheRoot);
  openStores.get(paths.dbPath)?.closeStore();
}

export function closeAllStjStores(): void {
  for (const store of Array.from(openStores.values())) {
    store.closeStore();
  }
  openStores.clear();
}
