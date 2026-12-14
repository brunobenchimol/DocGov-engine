// ============================================================================
// Testes Determinísticos de Usabilidade de IDs em fetch_juris (STF & STJ)
// docgov-engine — Spoke M1 (aditivo, retrocompatível, anti-colisão & anti-alucinação)
// ============================================================================

import { afterAll, afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchJuris, detectCourtFromRef } from "../../src/tools/juris/fetch_juris.ts";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";
import {
  DEFAULT_STJ_PUBLIC_ORGANS,
  closeAllStjStores,
  openStjStore,
} from "../../src/tools/juris/providers/stj_sqlite_store.ts";

let tempDirs: string[] = [];
let servers: Array<ReturnType<typeof Bun.serve>> = [];
const prevEnv = {
  cacheDir: process.env.DOCGOV_JURIS_CACHE_DIR,
  stfUrl: process.env.DOCGOV_STF_BASE_URL,
  stjUrl: process.env.DOCGOV_STJ_BASE_URL,
  tcuUrl: process.env.DOCGOV_TCU_BASE_URL,
};

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function cleanupResources(): void {
  for (const s of servers.splice(0)) {
    try { s.stop(true); } catch {}
  }
  closeAllStjStores();
  defaultJurisdictionRegistry.resetAllCircuits();
  if (prevEnv.cacheDir === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
  else process.env.DOCGOV_JURIS_CACHE_DIR = prevEnv.cacheDir;
  if (prevEnv.stfUrl === undefined) delete process.env.DOCGOV_STF_BASE_URL;
  else process.env.DOCGOV_STF_BASE_URL = prevEnv.stfUrl;
  if (prevEnv.stjUrl === undefined) delete process.env.DOCGOV_STJ_BASE_URL;
  else process.env.DOCGOV_STJ_BASE_URL = prevEnv.stjUrl;
  if (prevEnv.tcuUrl === undefined) delete process.env.DOCGOV_TCU_BASE_URL;
  else process.env.DOCGOV_TCU_BASE_URL = prevEnv.tcuUrl;
  for (const d of tempDirs.splice(0)) {
    if (existsSync(d)) rmSync(d, { recursive: true, force: true });
  }
}

beforeEach(() => {
  process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov_m1_ids_");
  defaultJurisdictionRegistry.resetAllCircuits();
});

afterEach(cleanupResources);
afterAll(cleanupResources);

describe("fetch_juris Spoke M1 — Usabilidade de IDs STF & STJ", () => {
  it("STF: detecta e resolve seq-sumula*, STF-seq-sumula*, sjur*, STF-sjur*, STF-sumula-* e sumula-* (com court: STF) removendo prefixo STF- no ES", async () => {
    const capturedQueries: Array<{ base: string; should: any[] }> = [];

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const body = await req.json();
        const base = String(body?.query?.bool?.filter?.[0]?.term?.base || "");
        const should = Array.isArray(body?.query?.bool?.should) ? body.query.bool.should : [];
        capturedQueries.push({ base, should });

        const hasTerm = (field: string, val: unknown) =>
          should.some((c: any) => c?.term?.[field] === val);
        const hasMatchPhrase = (val: string) =>
          should.some((c: any) => c?.match_phrase?.titulo === val);

        if (base === "sumulas" && hasTerm("_id", "seq-sumula7")) {
          return Response.json({
            result: {
              hits: {
                hits: [{
                  _source: {
                    id: "seq-sumula7",
                    base: "sumulas",
                    is_vinculante: false,
                    sumula_numero: 473,
                    titulo: "Súmula 473",
                    situacao_sumula: "Aprovada",
                    sumula_texto: "Administração pode anular seus próprios atos.",
                  },
                }],
              },
            },
          });
        }
        if (base === "sumulas" && (hasTerm("_id", "sumula-473") || hasTerm("sumula_numero", 473))) {
          return Response.json({
            result: {
              hits: {
                hits: [{
                  _source: {
                    id: "sumula-473",
                    base: "sumulas",
                    is_vinculante: false,
                    sumula_numero: 473,
                    titulo: "Súmula 473",
                    situacao_sumula: "Aprovada",
                    sumula_texto: "Autotutela administrativa por sumula-473.",
                  },
                }],
              },
            },
          });
        }
        if (base === "sumulas" && hasTerm("sumula_numero", 13)) {
          return Response.json({
            result: {
              hits: {
                hits: [{
                  _source: {
                    id: "sv-13",
                    base: "sumulas",
                    is_vinculante: true,
                    sumula_numero: 13,
                    titulo: "Súmula Vinculante 13",
                    situacao_sumula: "Aprovada",
                    sumula_texto: "Vedação ao nepotismo.",
                  },
                }],
              },
            },
          });
        }
        if (base === "acordaos" && hasTerm("_id", "sjur508123")) {
          return Response.json({
            result: {
              hits: {
                hits: [{
                  _source: {
                    id: "sjur508123",
                    base: "acordaos",
                    titulo: "ADI 2238",
                    processo_numero: "2238",
                    orgao_julgador: "Tribunal Pleno",
                    julgamento_data: "2020-06-24",
                    ementa_texto: "Controle concentrado via sjur508123.",
                    inteiro_teor_texto: "RELATÓRIO\nADI 2238.\nVOTO\nProcedência.\nACÓRDÃO\nPlenário.",
                  },
                }],
              },
            },
          });
        }
        if (base === "decisoes" && hasTerm("_id", "sjur-mono-99")) {
          return Response.json({
            result: {
              hits: {
                hits: [{
                  _source: {
                    id: "sjur-mono-99",
                    base: "decisoes",
                    titulo: "RE 999111",
                    processo_numero: "999111",
                    orgao_julgador: "Decisão Monocrática",
                    julgamento_data: "2025-02-01",
                    ementa_texto: "Decisão monocrática em decisoes.",
                    decisao_texto: "Negado seguimento.",
                  },
                }],
              },
            },
          });
        }
        if (base === "acordaos" && hasMatchPhrase("RE 842844")) {
          return Response.json({
            result: {
              hits: {
                hits: [{
                  _source: {
                    id: "sjur-re-842844",
                    base: "acordaos",
                    titulo: "RE 842844",
                    processo_numero: "842844",
                    orgao_julgador: "Tribunal Pleno",
                    julgamento_data: "2021-03-15",
                    ementa_texto: "Repercussão geral preservada.",
                    inteiro_teor_texto: "RELATÓRIO\nRE 842844.\nVOTO\nProvido.\nACÓRDÃO\nPleno.",
                  },
                }],
              },
            },
          });
        }
        return Response.json({ result: { hits: { hits: [] } } });
      },
    });
    servers.push(server);
    process.env.DOCGOV_STF_BASE_URL = `http://127.0.0.1:${server.port}`;

    const caseDir = join(makeTempDir("docgov_m1_stf_case_"), "cases", "stf_ids");

    expect(detectCourtFromRef("seq-sumula7")).toBe("STF");
    expect(detectCourtFromRef("STF-seq-sumula7")).toBe("STF");
    expect(detectCourtFromRef("sjur508123")).toBe("STF");
    expect(detectCourtFromRef("STF-sjur508123")).toBe("STF");
    expect(detectCourtFromRef("STF-sumula-473")).toBe("STF");
    expect(detectCourtFromRef("seq-sumula")).not.toBe("STF");
    expect(detectCourtFromRef("sumula-473")).not.toBe("STF");

    const rSeqRaw = await fetchJuris({ acordaoIdOrUrl: "seq-sumula7", caseDir });
    expect(rSeqRaw.court).toBe("STF");
    expect(rSeqRaw.fullMarkdown).toContain("anular seus próprios atos");

    capturedQueries.length = 0;
    const rSeqPref = await fetchJuris({ acordaoIdOrUrl: "STF-seq-sumula7", caseDir });
    expect(rSeqPref.court).toBe("STF");
    expect(rSeqPref.fullMarkdown).toContain("anular seus próprios atos");
    expect(capturedQueries.map((q) => q.base)).toEqual(["sumulas"]);
    expect(JSON.stringify(capturedQueries[0]?.should)).toContain('"seq-sumula7"');
    expect(JSON.stringify(capturedQueries[0]?.should)).not.toContain('"STF-seq-sumula7"');

    capturedQueries.length = 0;
    const rSjurPref = await fetchJuris({ acordaoIdOrUrl: "STF-sjur508123", caseDir });
    expect(rSjurPref.court).toBe("STF");
    expect(rSjurPref.fullMarkdown).toContain("ADI 2238");
    expect(capturedQueries[0]?.base).toBe("acordaos");
    expect(JSON.stringify(capturedQueries[0]?.should)).toContain('"sjur508123"');
    expect(JSON.stringify(capturedQueries[0]?.should)).not.toContain('"STF-sjur508123"');

    const rSjurDec = await fetchJuris({ acordaoIdOrUrl: "sjur-mono-99", caseDir });
    expect(rSjurDec.court).toBe("STF");
    expect(rSjurDec.fullMarkdown).toContain("Negado seguimento");

    const rSumPref = await fetchJuris({ acordaoIdOrUrl: "STF-sumula-473", caseDir });
    expect(rSumPref.court).toBe("STF");
    expect(rSumPref.fullMarkdown).toContain("sumula-473");

    const rSumExplicit = await fetchJuris({ acordaoIdOrUrl: "sumula-473", court: "STF", caseDir });
    expect(rSumExplicit.court).toBe("STF");
    expect(rSumExplicit.fullMarkdown).toContain("sumula-473");

    const rRe = await fetchJuris({ acordaoIdOrUrl: "STF-RE-842844", caseDir });
    expect(rRe.fullMarkdown).toContain("Repercussão geral preservada");
    const rSv = await fetchJuris({ acordaoIdOrUrl: "STF-SV-13", caseDir });
    expect(rSv.fullMarkdown).toContain("Vedação ao nepotismo");

    await expect(fetchJuris({ acordaoIdOrUrl: "STF-seq-sumula999999", caseDir })).rejects.toThrow(
      /\[ANTI_HALLUCINATION_BLOCK\]/
    );
    await expect(fetchJuris({ acordaoIdOrUrl: "STF-sjur999999", caseDir })).rejects.toThrow(
      /\[ANTI_HALLUCINATION_BLOCK\]/
    );
    await expect(fetchJuris({ acordaoIdOrUrl: "STF-sumula-999999", caseDir })).rejects.toThrow(
      /\[ANTI_HALLUCINATION_BLOCK\]/
    );
  });

  it("STJ: detecta e resolve STJ-<id_numerico> por id e numero_registro, preserva canônicos e distingue INCOMPLETE vs ANTI_HALLUCINATION_BLOCK", async () => {
    const store = openStjStore();
    store.upsertPrecedentesBatch([
      {
        sequencial_precedente: "1009",
        tipo_precedente: "Tema",
        numero_precedente: "1009",
        orgao_julgador: "Primeira Seção",
        situacao: "Trânsito em Julgado",
        data_afetacao: "2019-01-01",
        data_julgamento: "2020-01-01",
        data_publicacao: "2020-02-01",
        questao_submetida: "Devolução de valores.",
        tese_firmada: "Tese do Tema 1009 preservada.",
        informacoes_complementares: "",
        anotacoes_nugepnac: "",
        delimitacao_julgado: "",
        referencia_legislativa: "",
        referencia_sumular: "",
        sumula_originada: "",
        assuntos: "Administrativo",
        numero_repercussao_geral_stf: "",
        processos_json: "[]",
      },
      {
        sequencial_precedente: "1038",
        tipo_precedente: "Tema",
        numero_precedente: "1038",
        orgao_julgador: "Corte Especial",
        situacao: "Trânsito em Julgado",
        data_afetacao: "2019-06-01",
        data_julgamento: "2021-01-01",
        data_publicacao: "2021-02-01",
        questao_submetida: "Questão Tema 1038.",
        tese_firmada: "Tese do Tema 1038 preservada.",
        informacoes_complementares: "",
        anotacoes_nugepnac: "",
        delimitacao_julgado: "",
        referencia_legislativa: "",
        referencia_sumular: "",
        sumula_originada: "",
        assuntos: "Administrativo",
        numero_repercussao_geral_stf: "",
        processos_json: "[]",
      },
    ]);
    store.upsertCheckpoint({
      resource_key: "phase:p1:precedentes-qualificados",
      dataset: "precedentes-qualificados",
      resource_id: "p1",
      status: "DONE",
      row_count: 2,
    });
    store.upsertAcordaosBatch([
      {
        id: "234298",
        dataset: "espelhos-de-acordaos-primeira-turma",
        numero_registro: "202000112233",
        numero_processo: "1900298",
        sigla_classe: "REsp",
        orgao_julgador: "Primeira Turma",
        relator: "Min. Teste A",
        data_publicacao_iso: "2024-04-10",
        data_publicacao_raw: "DJE DATA:10/04/2024",
        tipo_decisao: "Acórdão",
        ementa: "Ementa resolvida via id numérico 234298.",
        decisao: "Recurso provido.",
        tese_juridica: "",
        tema: "",
        referencias_legislativas: "",
        jurisprudencia_citada: "",
        notas: "",
        palavras_destaque: "",
        raw_json: "{}",
      },
      {
        id: "STJ-AC-REG-555111",
        dataset: "espelhos-de-acordaos-segunda-turma",
        numero_registro: "555111",
        numero_processo: "447814",
        sigla_classe: "REsp",
        orgao_julgador: "Segunda Turma",
        relator: "Min. Teste B",
        data_publicacao_iso: "2023-08-20",
        data_publicacao_raw: "DJE DATA:20/08/2023",
        tipo_decisao: "Acórdão",
        ementa: "Ementa resolvida via numero_registro e REsp 447814.",
        decisao: "Recurso desprovido.",
        tese_juridica: "",
        tema: "",
        referencias_legislativas: "",
        jurisprudencia_citada: "",
        notas: "",
        palavras_destaque: "",
        raw_json: "{}",
      },
    ]);

    const caseDir = join(makeTempDir("docgov_m1_stj_case_"), "cases", "stj_ids");
    expect(detectCourtFromRef("STJ-234298")).toBe("STJ");

    const byId = await fetchJuris({ acordaoIdOrUrl: "STJ-234298", caseDir });
    expect(byId.court).toBe("STJ");
    expect(byId.fullMarkdown).toContain("id numérico 234298");

    const byNumReg = await fetchJuris({ acordaoIdOrUrl: "STJ-555111", caseDir });
    expect(byNumReg.court).toBe("STJ");
    expect(byNumReg.fullMarkdown).toContain("numero_registro");

    const canonResp = await fetchJuris({ acordaoIdOrUrl: "STJ-REsp-447814", caseDir });
    expect(canonResp.fullMarkdown).toContain("REsp 447814");

    const canonTemaUpper = await fetchJuris({ acordaoIdOrUrl: "STJ-TEMA-1009", caseDir });
    expect(canonTemaUpper.fullMarkdown).toContain("Tema 1009 preservada");

    const canonTemaMixed = await fetchJuris({ acordaoIdOrUrl: "STJ-Tema-1038", caseDir });
    expect(canonTemaMixed.fullMarkdown).toContain("Tema 1038 preservada");

    await expect(fetchJuris({ acordaoIdOrUrl: "STJ-999999", caseDir })).rejects.toThrow(
      /\[STJ_CORPUS_INCOMPLETE\]/
    );

    for (const slug of DEFAULT_STJ_PUBLIC_ORGANS) {
      store.upsertCheckpoint({ resource_key: `phase:p2:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
      store.upsertCheckpoint({ resource_key: `phase:p3:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
    }
    await expect(fetchJuris({ acordaoIdOrUrl: "STJ-999999", caseDir })).rejects.toThrow(
      /\[ANTI_HALLUCINATION_BLOCK\]/
    );
  });

  it("Anti-colisão e anti-alucinação: números puros sem prefixo não adivinham STF/STJ, falham com JURIS_ID_COURT_UNRESOLVED sem court e disparam ANTI_HALLUCINATION_BLOCK com court explícito", async () => {
    let tcuRequests = 0;
    const tcuMock = Bun.serve({
      port: 0,
      fetch() {
        tcuRequests++;
        return Response.json({ documentos: [] });
      },
    });
    servers.push(tcuMock);
    process.env.DOCGOV_TCU_BASE_URL = `http://127.0.0.1:${tcuMock.port}`;

    expect(detectCourtFromRef("234298")).toBeNull();
    expect(detectCourtFromRef("999999")).toBeNull();

    const caseDir = join(makeTempDir("docgov_m1_anti_case_"), "cases", "anti_halluc");
    for (const badId of ["999999", "fake", "inexistente"]) {
      await expect(fetchJuris({ acordaoIdOrUrl: badId, caseDir })).rejects.toThrow(
        /\[JURIS_ID_COURT_UNRESOLVED\]/
      );
    }
    expect(tcuRequests).toBe(0);

    for (const badId of ["999999", "fake", "inexistente"]) {
      await expect(fetchJuris({ acordaoIdOrUrl: badId, court: "TCU", caseDir })).rejects.toThrow(
        /\[ANTI_HALLUCINATION_BLOCK\]/
      );
    }
    expect(tcuRequests).toBeGreaterThan(0);
  });
});
