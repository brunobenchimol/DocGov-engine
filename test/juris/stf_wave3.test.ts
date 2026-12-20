import { describe, it, expect, afterEach } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";
import { StfProvider, STF_SEARCH_FIELDS } from "../../src/tools/juris/providers/stf_provider.ts";
import { assertAuthenticAcordao } from "../../src/tools/juris/anatomical_slicer.ts";
import { fetchJuris, searchJuris } from "../../src/tools/juris/index.ts";

describe("STF Onda 3 — Live-First Multi-Base, Anti-14.133, Triagem 5 Baldes e Fetch Rico", () => {
  const dirs: string[] = [];
  const origStf = process.env.DOCGOV_STF_BASE_URL;
  const origCache = process.env.DOCGOV_JURIS_CACHE_DIR;

  function makeTempDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(d);
    return d;
  }

  afterEach(() => {
    if (origStf === undefined) delete process.env.DOCGOV_STF_BASE_URL;
    else process.env.DOCGOV_STF_BASE_URL = origStf;
    if (origCache === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
    else process.env.DOCGOV_JURIS_CACHE_DIR = origCache;
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    defaultJurisdictionRegistry.resetAllCircuits();
  });

  it("Busca multi-base paralela, anti-falso-match 14.133 e permalink estável", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-stf-w3-search-");
    const capturedBodies: any[] = [];

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const body = await req.json();
        capturedBodies.push(body);
        const base = body?.query?.bool?.filter?.[0]?.term?.base;
        if (base === "sumulas") {
          return Response.json({
            result: {
              hits: {
                hits: [
                  {
                    _source: {
                      id: "sv-13",
                      base: "sumulas",
                      is_vinculante: true,
                      situacao_sumula: "Aprovada",
                      sumula_numero: 13,
                      titulo: "Súmula Vinculante 13",
                      sumula_texto: "Vedação ao nepotismo na contratação pública direta.",
                    },
                  },
                ],
              },
            },
          });
        }
        return Response.json({
          result: {
            hits: {
              hits: [
                {
                  _source: {
                    id: "sjur508123",
                    base: "acordaos",
                    titulo: "ADI 2238",
                    processo_classe_processual_unificada_classe_sigla: "ADI",
                    orgao_julgador: "Tribunal Pleno",
                    julgamento_data: "2020-06-24",
                    ementa_texto: "Lei 14.133 e contratação administrativa direta.",
                  },
                },
              ],
            },
          },
        });
      },
    });

    try {
      process.env.DOCGOV_STF_BASE_URL = `http://127.0.0.1:${server.port}`;
      const stf = new StfProvider();
      const res = await stf.searchWithDiagnostic("14.133 contratação direta", { limit: 6 });

      expect(capturedBodies.length).toBe(2);
      const bases = capturedBodies.map((b) => b?.query?.bool?.filter?.[0]?.term?.base).sort();
      expect(bases).toEqual(["acordaos", "sumulas"]);

      for (const body of capturedBodies) {
        const qs = body?.query?.bool?.must?.[0]?.query_string;
        expect(qs?.fields).toEqual([...STF_SEARCH_FIELDS]);
        expect(qs?.fields).not.toContain("titulo");
        expect(qs?.fields).not.toContain("inteiro_teor_texto");
        expect(body?._source?.excludes).toEqual(["inteiro_teor_texto", "documental_observacao_html"]);
      }

      expect(res.hits.length).toBe(2);
      expect(res.hits[0]?.rawPayload?.permalink).toBe(
        "https://jurisprudencia.stf.jus.br/pages/search/sv-13/false"
      );
      expect(res.hits[1]?.rawPayload?.permalink).toBe(
        "https://jurisprudencia.stf.jus.br/pages/search/sjur508123/false"
      );
    } finally {
      server.stop(true);
    }
  });

  it("Triagem stf_triage: 5 baldes, SV inativa marcada, RG mérito vs admissibilidade e sem informativos em monocráticas", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-stf-w3-triage-");
    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const body = await req.json();
        const base = body?.query?.bool?.filter?.[0]?.term?.base;
        if (base === "sumulas") {
          return Response.json({
            result: {
              hits: {
                hits: [
                  {
                    _source: {
                      id: "sv-10",
                      base: "sumulas",
                      is_vinculante: true,
                      situacao_sumula: "Aprovada",
                      sumula_texto: "Licitação e reserva de plenário em contrato administrativo.",
                    },
                  },
                  {
                    _source: {
                      id: "sumula-473",
                      base: "sumulas",
                      is_vinculante: false,
                      situacao_sumula: "Alterada",
                      sumula_texto: "Licitação e anulação de contrato administrativo ilegal.",
                    },
                  },
                  {
                    _source: {
                      id: "sv-99",
                      base: "sumulas",
                      is_vinculante: true,
                      situacao_sumula: "Cancelada",
                      sumula_texto: "Licitação e contrato administrativo cancelado.",
                    },
                  },
                  {
                    _source: {
                      id: "sumula-88",
                      base: "sumulas",
                      is_vinculante: false,
                      situacao_sumula: "Superada",
                      sumula_texto: "Licitação e contrato administrativo superado.",
                    },
                  },
                  {
                    _source: {
                      id: "sumula-77",
                      base: "sumulas",
                      is_vinculante: false,
                      situacao_sumula: "Publicação suspensa",
                      sumula_texto: "Licitação e contrato administrativo suspenso.",
                    },
                  },
                ],
              },
            },
          });
        }
        return Response.json({
          result: {
            hits: {
              hits: [
                {
                  _source: {
                    id: "sjur-adi-1",
                    base: "acordaos",
                    processo_classe_processual_unificada_classe_sigla: "ADI",
                    orgao_julgador: "Tribunal Pleno",
                    ementa_texto: "Licitação e controle concentrado em contrato administrativo.",
                  },
                },
                {
                  _source: {
                    id: "sjur-rg-merito",
                    base: "acordaos",
                    orgao_julgador: "Tribunal Pleno",
                    is_repercussao_geral: true,
                    is_repercussao_geral_merito: true,
                    is_repercussao_geral_admissibilidade: false,
                    documental_tese_texto: "Tema 1118 licitação e contrato administrativo.",
                  },
                },
                {
                  _source: {
                    id: "sjur-rg-admiss",
                    base: "acordaos",
                    orgao_julgador: "Tribunal Pleno",
                    is_repercussao_geral: true,
                    is_repercussao_geral_merito: false,
                    is_repercussao_geral_admissibilidade: true,
                    ementa_texto: "Admissibilidade RG sobre licitação e contrato administrativo.",
                  },
                },
                {
                  _source: {
                    id: "sjur-turma-1",
                    base: "acordaos",
                    orgao_julgador: "Primeira Turma",
                    ementa_texto: "Licitação e contrato administrativo na Primeira Turma.",
                  },
                },
                {
                  _source: {
                    id: "sjur-mono-1",
                    base: "decisoes",
                    orgao_julgador: "Decisão Monocrática",
                    ementa_texto: "Licitação e contrato administrativo monocrático.",
                  },
                },
                {
                  _source: {
                    id: "info-1120",
                    base: "novo_informativo",
                    ementa_texto: "Informativo sobre licitação e contrato administrativo.",
                  },
                },
                {
                  _source: {
                    id: "sjur-ruido",
                    base: "acordaos",
                    orgao_julgador: "Segunda Turma",
                    ementa_texto: "Crime ambiental e fauna silvestre sem relação temática.",
                  },
                },
              ],
            },
          },
        });
      },
    });

    try {
      process.env.DOCGOV_STF_BASE_URL = `http://127.0.0.1:${server.port}`;
      const stf = new StfProvider();
      const res = await stf.searchWithDiagnostic("licitação contrato administrativo", {
        limit: 20,
        triage_mode: "compare",
      });

      const t = res.stf_triage!;
      expect(t.mode).toBe("compare");
      expect(t.counts.vinculante_erga_omnes).toBe(3); // sv-10, sjur-adi-1, sjur-rg-merito
      expect(t.counts.sumulas_plenario).toBe(2); // sumula-473, sjur-rg-admiss
      expect(t.counts.turmas).toBe(1); // sjur-turma-1
      expect(t.counts.decisoes_monocraticas).toBe(1); // sjur-mono-1
      expect(t.counts.nao_classificado).toBe(4); // sv-99, sumula-88, sumula-77, info-1120
      expect(t.counts.filtered_out).toBe(1); // sjur-ruido
      expect(t.raw_diff?.filtered_out_ids).toEqual(["sjur-ruido"]);

      const naoClassIds = t.buckets.nao_classificado.map((i) => i.id);
      expect(naoClassIds).toContain("info-1120");
      for (const inactiveId of ["sv-99", "sumula-88", "sumula-77"]) {
        const found = t.buckets.nao_classificado.find((i) => i.id === inactiveId);
        expect(found?.title).toContain("[SÚMULA CANCELADA/SUPERADA/SUSPENSA]");
      }
      expect(t.buckets.decisoes_monocraticas.map((i) => i.id)).toEqual(["sjur-mono-1"]);
    } finally {
      server.stop(true);
    }
  });

  it("Fetch STF: inteiro_teor_texto sem excludes vs Súmula estruturada na base sumulas, sem redir e 404 anti-alucinação", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-stf-w3-fetch-");
    const caseDir = join(makeTempDir("docgov-stf-w3-case-"), "cases", "stf_fetch");
    const calls: Array<{ url: string; body: any }> = [];

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const body = await req.json();
        calls.push({ url: req.url, body });
        const base = body?.query?.bool?.filter?.[0]?.term?.base;
        const shouldStr = JSON.stringify(body?.query?.bool?.should || []);

        if (shouldStr.includes("999999")) {
          return Response.json({ result: { hits: { hits: [] } } });
        }
        if (base === "sumulas" && shouldStr.includes("473")) {
          return Response.json({
            result: {
              hits: {
                hits: [
                  {
                    _source: {
                      id: "sumula-473",
                      base: "sumulas",
                      is_vinculante: false,
                      sumula_numero: 473,
                      titulo: "Súmula 473",
                      situacao_sumula: "Aprovada",
                      sumula_texto: "A administração pode anular seus próprios atos quando eivados de vícios.",
                      processo_precedente_texto: "RMS 16.583",
                      documental_observacao_texto: "Autotutela administrativa.",
                    },
                  },
                ],
              },
            },
          });
        }
        return Response.json({
          result: {
            hits: {
              hits: [
                {
                  _source: {
                    id: "sjur508123",
                    base: "acordaos",
                    titulo: "ADI 2238",
                    processo_numero: "2238",
                    orgao_julgador: "Tribunal Pleno",
                    relator_acordao_nome: "Min. Alexandre de Moraes",
                    julgamento_data: "2020-06-24",
                    ementa_texto: "Controle concentrado.",
                    inteiro_teor_texto:
                      "RELATÓRIO\nTrata-se de ADI 2238.\nVOTO\nPela procedência parcial.\nACÓRDÃO\nDecisão do Plenário.",
                  },
                },
              ],
            },
          },
        });
      },
    });

    try {
      process.env.DOCGOV_STF_BASE_URL = `http://127.0.0.1:${server.port}`;
      const acordao = await fetchJuris({ caseDir, acordaoIdOrUrl: "sjur508123", court: "STF" });
      expect(acordao.court).toBe("STF");
      expect(acordao.fullMarkdown).toContain("Trata-se de ADI 2238");
      expect(acordao.slicedResult.layers.layer_1A_metadata.relator).toBe("Min. Alexandre de Moraes");

      const sumula = await fetchJuris({ caseDir, acordaoIdOrUrl: "SUMULA-STF-473", court: "STF" });
      expect(sumula.fullMarkdown).toContain("anular seus próprios atos");
      expect(sumula.fullMarkdown).toContain("RMS 16.583");
      expect(sumula.fullMarkdown).toContain("Autotutela administrativa");

      // Nenhuma chamada incluiu _source.excludes nem redir.stf.jus.br
      for (const c of calls) {
        expect(c.url).not.toContain("redir.stf.jus.br");
        expect(c.body?._source?.excludes).toBeUndefined();
      }
      const sumulaCall = calls.find((c) => JSON.stringify(c.body).includes("473"));
      expect(sumulaCall?.body?.query?.bool?.filter?.[0]?.term?.base).toBe("sumulas");

      const prov = defaultJurisdictionRegistry.get("STF")!;
      const missing = await prov.fetch("STF-999999");
      expect(missing).toBeNull();
      expect(() => assertAuthenticAcordao(false, "STF-999999", "STF")).toThrow(
        /\[ANTI_HALLUCINATION_BLOCK\]/
      );
    } finally {
      server.stop(true);
    }
  });

  it("Guarda anti-WAF HTML 200 OK e cache TTL 24h (CACHE_TTL_FALLBACK vs force_live LIVE_FAILED)", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-stf-w3-waf-");
    let mode: "ok" | "waf_html" = "ok";

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        if (mode === "waf_html") {
          return new Response("<html><body>Request Rejected</body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        const body = await req.json();
        const base = body?.query?.bool?.filter?.[0]?.term?.base;
        if (base === "sumulas") return Response.json({ result: { hits: { hits: [] } } });
        return Response.json({
          result: {
            hits: {
              hits: [
                {
                  _source: {
                    id: "sjur-cache-1",
                    base: "acordaos",
                    orgao_julgador: "Tribunal Pleno",
                    ementa_texto: "Pregão eletrônico e habilitação técnica.",
                  },
                },
              ],
            },
          },
        });
      },
    });

    try {
      process.env.DOCGOV_STF_BASE_URL = `http://127.0.0.1:${server.port}`;
      const stf = new StfProvider();
      const warm = await stf.searchWithDiagnostic("pregão eletrônico");
      expect(warm.diagnostic.source_mode).toBe("LIVE");
      expect(warm.hits.length).toBe(1);

      mode = "waf_html";
      const fallback = await stf.searchWithDiagnostic("pregão eletrônico");
      expect(fallback.diagnostic.source_mode).toBe("CACHE_TTL_FALLBACK");
      expect(fallback.diagnostic.cache_hit).toBe(true);
      expect(fallback.hits.length).toBe(1);

      const forced = await stf.searchWithDiagnostic("pregão eletrônico", { force_live: true });
      expect(forced.diagnostic.status).toBe("error");
      expect(forced.diagnostic.source_mode).toBe("LIVE_FAILED");
      expect(forced.hits).toEqual([]);
    } finally {
      server.stop(true);
    }
  });
});
