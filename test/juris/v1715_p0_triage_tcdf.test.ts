// ============================================================================
// Testes Determinísticos Spoke E1 (v1.7.15 Core P0) — Triagem STJ Espelhos & TCDF
// Cobertura: REG-04 (FIX-04) & REG-05 (FIX-05)
// ============================================================================

import { afterAll, afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RawJurisSearchResult } from "../../src/tools/juris/types.ts";
import { classifyStjHit, triageStjPrecedents } from "../../src/tools/juris/stj_precedent_triage.ts";
import {
  normalizeTcdfDate,
  serializeTcdfIndexacao,
} from "../../src/tools/juris/providers/tcdf_provider.ts";
import { searchJuris } from "../../src/tools/juris/search_juris.ts";
import { closeAllStjStores } from "../../src/tools/juris/providers/stj_sqlite_store.ts";

const tempDirs: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];
const savedEnv = {
  TCDF: process.env.DOCGOV_TCDF_BASE_URL,
  CACHE: process.env.DOCGOV_JURIS_CACHE_DIR,
};

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (servers.length > 0) {
    servers.pop()!.stop(true);
  }
  closeAllStjStores();
  if (savedEnv.TCDF === undefined) delete process.env.DOCGOV_TCDF_BASE_URL;
  else process.env.DOCGOV_TCDF_BASE_URL = savedEnv.TCDF;
  if (savedEnv.CACHE === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
  else process.env.DOCGOV_JURIS_CACHE_DIR = savedEnv.CACHE;
});

afterAll(() => {
  closeAllStjStores();
  for (const dir of tempDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe("Spoke E1 — FIX-04: Promoção real em stj_triage (espelhos + contrato jurídico v1.7.14)", () => {
  const mkMirror = (
    id: string,
    rawPayload: Record<string, unknown>,
    overrides: Partial<RawJurisSearchResult> = {}
  ): RawJurisSearchResult => ({
    id,
    court: "STJ",
    colegiado: String(rawPayload.orgao_julgador || "Primeira Seção"),
    ano: 2025,
    processo: overrides.processo || `${rawPayload.sigla_classe || "REsp"} 2000001`,
    indexacao: overrides.indexacao || String(rawPayload.tema || ""),
    tese: overrides.tese || String(rawPayload.ementa || "Licitação contrato administrativo"),
    dispositivo: overrides.dispositivo || String(rawPayload.decisao || ""),
    rawPayload: { kind: "ACORDAO", ...rawPayload },
  });

  it("REG-04a: promove Tema 1397 [AFETADO-PENDENTE], IAC, PUIL e Repetitivo julgado em espelhos; mantém fora Controvérsia 818, Tema 1096 [CANCELADO], SIRDR e REsp comum", () => {
    const hits: RawJurisSearchResult[] = [
      // 1. Espelho ProAfR do Tema 1397 -> precedentes_qualificados com [AFETADO-PENDENTE]
      mkMirror("STJ-000139700", {
        sigla_classe: "ProAfR no REsp",
        orgao_julgador: "Primeira Seção",
        tema: "Tema 1397",
        ementa: "PROPOSTA DE AFETAÇÃO NO RECURSO ESPECIAL. LICITAÇÃO E CONTRATO ADMINISTRATIVO. TEMA 1397.",
        decisao: "A Primeira Seção afetou o processo ao rito dos recursos repetitivos.",
      }),
      // 2. Espelho QO que cancela o Tema 1096 -> nao_classificado com [CANCELADO]
      mkMirror("STJ-000109600", {
        sigla_classe: "QO no REsp",
        orgao_julgador: "Primeira Seção",
        tema: "Tema 1096",
        ementa: "QUESTÃO DE ORDEM NO RECURSO ESPECIAL. CANCELAMENTO DO TEMA 1096. LICITAÇÃO.",
        decisao: "A Seção decidiu cancelar o Tema 1096 (desafetado).",
      }),
      // 3. Espelho Controvérsia 818 -> nao_classificado com [CONTROVÉRSIA — NÃO VINCULANTE]
      mkMirror("STJ-000818000", {
        sigla_classe: "REsp",
        orgao_julgador: "Corte Especial",
        tema: "Controvérsia 818",
        ementa: "ADMINISTRATIVO. LICITAÇÃO. CONTROVÉRSIA 818 EM ANÁLISE PRELIMINAR.",
      }),
      // 4. Espelho SIRDR -> nao_classificado com [SIRDR]
      mkMirror("STJ-000090001", {
        sigla_classe: "SIRDR",
        orgao_julgador: "Primeira Seção",
        ementa: "SUSPENSÃO EM INCIDENTE DE RESOLUÇÃO DE DEMANDAS REPETITIVAS. LICITAÇÃO.",
      }),
      // 5. Espelho Repetitivo julgado -> precedentes_qualificados sem prefixo pendente
      mkMirror("STJ-000110000", {
        sigla_classe: "REsp",
        orgao_julgador: "Primeira Seção",
        tema: "Tema 1100",
        ementa: "RECURSO ESPECIAL REPETITIVO. LICITAÇÃO. FIXADA A SEGUINTE TESE.",
        tese_juridica: "Tese firmada sobre licitação pública.",
      }),
      // 6. Espelho IAC julgado -> precedentes_qualificados
      mkMirror("STJ-000020001", {
        sigla_classe: "IAC",
        orgao_julgador: "Corte Especial",
        ementa: "INCIDENTE DE ASSUNÇÃO DE COMPETÊNCIA. LICITAÇÃO E CONTRATO.",
      }, { processo: "IAC 15" }),
      // 7. Espelho PUIL julgado -> precedentes_qualificados
      mkMirror("STJ-000030001", {
        sigla_classe: "PUIL",
        orgao_julgador: "Primeira Seção",
        ementa: "PEDIDO DE UNIFORMIZAÇÃO DE INTERPRETAÇÃO DE LEI. LICITAÇÃO.",
      }, { processo: "PUIL 3200" }),
      // 8. P1 com tipo_precedente="Repetitivo" -> precedentes_qualificados
      {
        id: "STJ-Repetitivo-1205",
        court: "STJ",
        colegiado: "Primeira Seção",
        ano: 2024,
        processo: "Repetitivo 1205",
        tese: "Licitação pública — tese firmada no rito repetitivo.",
        rawPayload: {
          kind: "PRECEDENTE",
          tipo_precedente: "Repetitivo",
          situacao: "Trânsito em Julgado",
          orgao_julgador: "Primeira Seção",
        },
      },
      // 9. Acórdão comum de Turma que apenas cita um tema de passagem -> permanece em turmas
      mkMirror("STJ-000777777", {
        sigla_classe: "REsp",
        orgao_julgador: "Segunda Turma",
        tema: "",
        ementa: "ADMINISTRATIVO. LICITAÇÃO. Aplica-se por analogia o entendimento firmado no Tema 123 do STJ.",
      }),
    ];

    const { triage } = triageStjPrecedents(hits, "licitação", "compare");

    expect(triage.counts.precedentes_qualificados).toBe(5);
    expect(triage.counts.turmas).toBe(1);
    expect(triage.counts.nao_classificado).toBe(3);

    const tema1397 = triage.buckets.precedentes_qualificados.find((b) => b.id === "STJ-000139700");
    expect(tema1397).toBeDefined();
    expect(tema1397!.title.startsWith("[AFETADO-PENDENTE]")).toBe(true);

    const tema1100 = triage.buckets.precedentes_qualificados.find((b) => b.id === "STJ-000110000");
    expect(tema1100).toBeDefined();
    expect(tema1100!.title).not.toContain("[AFETADO-PENDENTE]");

    const tema1096 = triage.buckets.nao_classificado.find((b) => b.id === "STJ-000109600");
    expect(tema1096).toBeDefined();
    expect(tema1096!.title.startsWith("[CANCELADO]")).toBe(true);

    const cont818 = triage.buckets.nao_classificado.find((b) => b.id === "STJ-000818000");
    expect(cont818).toBeDefined();
    expect(cont818!.title.startsWith("[CONTROVÉRSIA — NÃO VINCULANTE]")).toBe(true);

    const sirdr = triage.buckets.nao_classificado.find((b) => b.id === "STJ-000090001");
    expect(sirdr).toBeDefined();
    expect(sirdr!.title.startsWith("[SIRDR]")).toBe(true);

    const ordinary = triage.buckets.turmas.find((b) => b.id === "STJ-000777777");
    expect(ordinary).toBeDefined();

    // Classificação direta de P1 Desafetado -> [CANCELADO]
    const desafetado = classifyStjHit({
      id: "STJ-TEMA-999",
      court: "STJ",
      colegiado: "Primeira Seção",
      rawPayload: { tipo_precedente: "Tema", situacao: "Desafetado" },
    });
    expect(desafetado.bucket).toBe("nao_classificado");
    expect(desafetado.marker).toBe("[CANCELADO]");
  });
});

describe("Spoke E1 — FIX-05: TCDF indexacao sem [object Object] e datas YYYY-MM-DD", () => {
  it("REG-05a: serializeTcdfIndexacao e normalizeTcdfDate tratam objetos, deduplicação, ISO e epoch UTC-safe", () => {
    expect(
      serializeTcdfIndexacao([
        { assuntocompleto: "Licitação - Pregão Eletrônico" },
        { descritor: "Registro de Preços" },
        { descricao: "licitação - pregão eletrônico" }, // duplicata case-insensitive
        { nome: "Orçamento Estimativo" },
        { desconhecido: 123 }, // ignorado sem virar [object Object]
        "",
      ])
    ).toBe("Licitação - Pregão Eletrônico | Registro de Preços | Orçamento Estimativo");

    expect(serializeTcdfIndexacao([], "Decisão Plenária")).toBe("Decisão Plenária");
    expect(serializeTcdfIndexacao([{ semCampo: true }], "Acórdão")).toBe("Acórdão");

    // Blindagem 3: ISO com horários extremos + epoch ms via UTC ISO slice
    expect(normalizeTcdfDate("2023-05-10T03:00:00.000Z")).toBe("2023-05-10");
    expect(normalizeTcdfDate("2023-05-10T18:00:00.000Z")).toBe("2023-05-10");
    expect(normalizeTcdfDate("10/05/2023")).toBe("2023-05-10");
    expect(normalizeTcdfDate(Date.UTC(2023, 4, 10, 23, 59, 0))).toBe("2023-05-10");
    expect(normalizeTcdfDate("")).toBeUndefined();
  });

  it("REG-05b: search_juris contra mock TCDF emite indexacao limpa e dataSessao /^\d{4}-\d{2}-\d{2}$/", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov_e1_tcdf_cache_");
    const tcdfMock = Bun.serve({
      port: 0,
      fetch() {
        return Response.json({
          data: {
            hits: {
              hits: [
                {
                  _source: {
                    documento_numero: "1859",
                    documento_ano: 2023,
                    sessao_tipo: "Plenário",
                    sessao_data: "2023-05-10T03:00:00.000Z",
                    processo_numero_completo: "00600-00001859/2023-01",
                    processo_relator: "Conselheiro Relator Delta",
                    jurisprudencia_assunto: [
                      { assuntocompleto: "Licitação / Parcelamento" },
                      { descritor: "Pregão Eletrônico" },
                      { nome: "Licitação / Parcelamento" },
                    ],
                    jurisprudencia_ementa: "Pregão eletrônico e parcelamento do objeto.",
                    jurisprudencia_decisao: "O Tribunal, por unanimidade, decidiu aprovar.",
                  },
                },
              ],
            },
          },
        });
      },
    });
    servers.push(tcdfMock);
    process.env.DOCGOV_TCDF_BASE_URL = `http://127.0.0.1:${tcdfMock.port}/jurisprudencia/`;

    const caseDir = join(makeTempDir("docgov_e1_tcdf_case_"), "cases", "reg05");
    const res = await searchJuris({
      query: "pregão eletrônico parcelamento",
      courts: ["TCDF"],
      caseDir,
      force_live: true,
    });
    expect(res.currentHits.length).toBe(1);
    const hit = res.currentHits[0]!;
    expect(hit.indexacao).toBe("Licitação / Parcelamento | Pregão Eletrônico");
    expect(hit.indexacao).not.toContain("[object Object]");
    expect(hit.dataSessao).toBe("2023-05-10");
    expect(hit.dataSessao).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
