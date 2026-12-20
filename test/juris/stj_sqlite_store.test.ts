// ============================================================================
// Testes Unitarios — Parsers CKAN STJ & SQLite WAL/FTS5 Store (Spoke A3a)
// ============================================================================

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildSafeFts5Query,
  decodeCsvBuffer,
  normalizePrecedentesFromCsv,
  parseCsvRfc4180,
  parseStjPublicationDate,
  sanitizeStagingFilename,
  selectEspelhosResources,
  selectPrecedentesResources,
} from "../../src/tools/juris/providers/stj_ckan_parsers.ts";
import {
  closeAllStjStores,
  closeStjStore,
  openStjStore,
  resolveStjStorePaths,
} from "../../src/tools/juris/providers/stj_sqlite_store.ts";

let tempRoot = "";
const prevCacheDir = process.env.DOCGOV_JURIS_CACHE_DIR;

beforeEach(() => {
  tempRoot = mkdtempSync(join(tmpdir(), "docgov_stj_store_test_"));
  process.env.DOCGOV_JURIS_CACHE_DIR = tempRoot;
});

afterEach(() => {
  closeAllStjStores();
  if (prevCacheDir === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
  else process.env.DOCGOV_JURIS_CACHE_DIR = prevCacheDir;
  if (tempRoot && existsSync(tempRoot)) {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

describe("STJ CKAN Parsers & Sanitizers", () => {
  it("parses RFC 4180 CSV with BOM, embedded newlines, escaped quotes, ISO-8859-1 fallback and dataPbulicacaoAcordao", () => {
    const csvUtf8 =
      "\uFEFFsequencialPrecedente,tipoPrecedente,numeroPrecedente,questaoSubmetidaAJulgamento,teseFirmada,orgaoJulgador,situacao\r\n" +
      '4350,Tema,1270,"Linha 1\n""Linha 2"", com virgula","Tese com ""aspas""",Primeira Seção,Trânsito em Julgado\r\n';
    const temas = parseCsvRfc4180(Buffer.from(csvUtf8, "utf-8"));
    expect(temas).toHaveLength(1);
    expect(temas[0].questaoSubmetidaAJulgamento).toBe('Linha 1\n"Linha 2", com virgula');
    expect(temas[0].teseFirmada).toBe('Tese com "aspas"');

    // ISO-8859-1 fallback ("Seção" em Latin-1 = 0xE7 0xE3)
    const latinBytes = Buffer.from("col1,col2\n1,Se\xE7\xE3o\n", "latin1");
    expect(decodeCsvBuffer(latinBytes)).toContain("Seção");

    const procCsv =
      "sequencialPrecedente,Processo,numeroRegistro,ministroRelator,leadingCase,dataPbulicacaoAcordao,siglaTribunalOrigem,origemUF\n" +
      "4350,REsp 2101592,202303633000,MINISTRO TESTE,S,2026-10-23,ORGAO_A,SP\n";
    const procs = parseCsvRfc4180(procCsv);
    const joined = normalizePrecedentesFromCsv(temas, procs);
    expect(joined).toHaveLength(1);
    const parsedProcs = JSON.parse(joined[0].processos_json);
    expect(parsedProcs).toHaveLength(1);
    expect(parsedProcs[0].dataPublicacaoAcordao).toBe("2026-10-23");
    expect(parsedProcs[0].leadingCase).toBe(true);
  });

  it("extracts ISO dates from dataPublicacao and selects CKAN resources safely", () => {
    expect(parseStjPublicationDate("DJ DATA:01/10/1990 PG:10424")).toBe("1990-10-01");
    expect(parseStjPublicationDate("DJE DATA:06/05/2022")).toBe("2022-05-06");
    expect(parseStjPublicationDate("DJEN       DATA:03/11/2026")).toBe("2026-11-03");
    expect(parseStjPublicationDate("sem data")).toBeNull();

    const p1 = selectPrecedentesResources([
      { id: "d1", name: "dicionario-temas.csv", url: "https://ex/dicionario-temas.csv", last_modified: "2026-12-01" },
      { id: "t-old", name: "Temas.csv", url: "https://ex/old/temas.csv", last_modified: "2026-11-01T10:00:00" },
      { id: "t-new", name: "Temas.csv", url: "https://ex/new/temas.csv", last_modified: "2026-12-13T10:00:00" },
      { id: "p-old", name: "Processos.csv", url: "https://ex/old/processos.csv", last_modified: "2026-11-01T10:00:00" },
      { id: "p-new", name: "Processos.csv", url: "https://ex/new/processos.csv", last_modified: "2026-12-13T10:00:00" },
      { id: "orphan", name: "Temas.csv", url: "   ", last_modified: "2027-01-01T00:00:00" },
    ]);
    expect(p1.temas.id).toBe("t-new");
    expect(p1.processos.id).toBe("p-new");

    const esp = selectEspelhosResources([
      { id: "orphan", name: "20261231.json", url: "" },
      { id: "m-empty-name", name: "", format: "JSON", url: "https://ex/download/20261130.json" },
      { id: "m-older", name: "20260131.json", format: "JSON", url: "https://ex/download/20260131.json" },
      { id: "hist-zip", name: "20220507.zip", format: "ZIP", url: "https://ex/download/20220508.zip" },
    ]);
    expect(esp.monthly.map((m) => m.resource.id)).toEqual(["m-empty-name", "m-older"]);
    expect(esp.monthly[0].monthKey).toBe("202611");
    expect(esp.historicalZips.map((z) => z.resource.id)).toEqual(["hist-zip"]);
  });

  it("sanitizes FTS5 queries against operators/punctuation and sanitizes staging filenames", () => {
    expect(buildSafeFts5Query('14.133/2021 TCE-CE Art: 75 "inexigibilidade NOT')).toBe(
      '"14.133/2021" "TCE-CE" "Art:" "75" "inexigibilidade" "NOT"'
    );
    expect(buildSafeFts5Query('foo"bar AND OR NEAR')).toBe('"foo""bar" "AND" "OR" "NEAR"');
    expect(buildSafeFts5Query('--- ::: """ /   ')).toBeNull();
    expect(sanitizeStagingFilename("../../etc/passwd?x=1")).toBe("passwd_x_1");
    expect(sanitizeStagingFilename("..")).toBe("resource.bin");
  });
});

describe("STJ SQLite WAL/FTS5 Store", () => {
  it("isolates all artifacts under DOCGOV_JURIS_CACHE_DIR, supports repeated upserts, FTS5 search and integrity-check", () => {
    const paths = resolveStjStorePaths();
    expect(paths.dbPath.startsWith(tempRoot)).toBe(true);
    expect(paths.lockPath.startsWith(tempRoot)).toBe(true);
    expect(paths.stagingDir.startsWith(tempRoot)).toBe(true);

    const store = openStjStore();
    expect(store.getStatusSummary().corpus_status).toBe("UNINITIALIZED");

    store.upsertPrecedentesBatch(
      [
        {
          sequencial_precedente: "1001",
          tipo_precedente: "Tema",
          numero_precedente: "1075",
          orgao_julgador: "Primeira Seção",
          situacao: "Trânsito em Julgado",
          data_afetacao: "2020-01-01",
          data_julgamento: "2021-05-01",
          data_publicacao: "2021-06-01",
          questao_submetida: "Contratação emergencial e Lei 14.133/2021 TCE-CE Art: 75",
          tese_firmada: "Licitação dispensável exige demonstração de urgência.",
          informacoes_complementares: "",
          anotacoes_nugepnac: "",
          delimitacao_julgado: "",
          referencia_legislativa: "Lei 14.133/2021",
          referencia_sumular: "",
          sumula_originada: "",
          assuntos: "Administrativo",
          numero_repercussao_geral_stf: "",
          processos_json: JSON.stringify([{ processo: "REsp 1800001", numeroRegistro: "201900011122" }]),
        },
      ],
      { resource_key: "phase:p1:precedentes-qualificados", dataset: "precedentes-qualificados", resource_id: "p1", status: "DONE", row_count: 1 }
    );

    // Somente P1 concluido -> NUNCA COMPLETE, deve ser BACKFILLING
    expect(store.getStatusSummary().corpus_status).toBe("BACKFILLING");

    const baseAcordao = {
      id: "STJ-RESP-1800001",
      dataset: "espelhos-de-acordaos-primeira-turma",
      numero_registro: "201900011122",
      numero_processo: "1800001",
      sigla_classe: "REsp",
      orgao_julgador: "Primeira Turma",
      relator: "Ministro Teste",
      data_publicacao_iso: "2024-03-15",
      data_publicacao_raw: "DJE DATA:15/03/2024",
      tipo_decisao: "Acórdão",
      ementa: "Direito Administrativo. Inexigibilidade de licitação na Lei 14.133/2021.",
      decisao: "Provido",
      tese_juridica: "TCE-CE Art: 75 NOT aplicavel.",
      tema: "Tema 1075",
      referencias_legislativas: "Art. 75",
      notas: "",
      informacoes_complementares: "",
    };

    store.upsertAcordaosBatch([baseAcordao]);
    store.upsertAcordaosBatch([{ ...baseAcordao, ementa: `${baseAcordao.ementa} Revisao 2.` }]);

    // Consulta com acentos ausentes + operadores perigosos nao pode quebrar FTS5
    const hits = store.searchCorpus("14.133/2021 TCE-CE Art: 75 \"inexigibilidade NOT", 10);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(store.searchCorpus("licitacao revisao", 10).length).toBe(1);
    expect(store.findByIdentifier("Tema 1075")?.kind).toBe("PRECEDENTE");
    expect(store.findByIdentifier("REsp 1.800.001")?.kind).toBe("ACORDAO");

    const integ = store.verifyIntegrity();
    expect(integ.ok).toBe(true);
    expect(integ.quick_check).toBe("ok");
    expect(integ.precedentes_fts_ok).toBe(true);
    expect(integ.acordaos_fts_ok).toBe(true);

    closeStjStore();
  });

  it("auto-recovers corrupt database into .corrupt.<ts> (keeping at most 1 backup) and cleans sidecars", () => {
    const paths = resolveStjStorePaths();
    const s1 = openStjStore();
    s1.closeStore();

    // Cria backup corrupto antigo + arquivo principal corrompido + sidecar -wal invalido
    writeFileSync(join(paths.stjDir, "stj_corpus.sqlite.corrupt.1000"), "old-corrupt");
    writeFileSync(paths.dbPath, "NOT A VALID SQLITE DATABASE HEADER");
    writeFileSync(paths.walPath, "GARBAGE_WAL");

    const recovered = openStjStore();
    expect(recovered.recoveredFromCorruption).toBe(true);
    const corruptBackups = readdirSync(paths.stjDir).filter((f) => f.startsWith("stj_corpus.sqlite.corrupt."));
    expect(corruptBackups).toHaveLength(1);
    expect(corruptBackups[0]).not.toBe("stj_corpus.sqlite.corrupt.1000");

    const integ = recovered.verifyIntegrity();
    expect(integ.ok).toBe(true);
    recovered.closeStore();
  });
});
