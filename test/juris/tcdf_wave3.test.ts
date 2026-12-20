import { describe, it, expect, afterEach } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";
import { TcdfProvider } from "../../src/tools/juris/providers/tcdf_provider.ts";
import { assertAuthenticAcordao } from "../../src/tools/juris/anatomical_slicer.ts";
import { fetchJuris, searchJuris } from "../../src/tools/juris/index.ts";

async function buildTestPdfBytes(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  let y = 780;
  for (const line of lines) {
    page.drawText(line, { x: 48, y, size: 11, font });
    y -= 20;
  }
  return doc.save();
}

describe("TCDF Onda 3 — Municipal DF, unpdf (9s) + Fallback, Triagem e Anti-HTML", () => {
  const dirs: string[] = [];
  const origTcdf = process.env.DOCGOV_TCDF_BASE_URL;
  const origEdoc = process.env.DOCGOV_TCDF_EDOC_BASE_URL;
  const origPdfBudget = process.env.DOCGOV_TCDF_PDF_TIMEOUT_MS;
  const origTceCe = process.env.DOCGOV_TCE_CE_BASE_URL;
  const origCache = process.env.DOCGOV_JURIS_CACHE_DIR;

  function makeTempDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(d);
    return d;
  }

  afterEach(() => {
    if (origTcdf === undefined) delete process.env.DOCGOV_TCDF_BASE_URL;
    else process.env.DOCGOV_TCDF_BASE_URL = origTcdf;
    if (origEdoc === undefined) delete process.env.DOCGOV_TCDF_EDOC_BASE_URL;
    else process.env.DOCGOV_TCDF_EDOC_BASE_URL = origEdoc;
    if (origPdfBudget === undefined) delete process.env.DOCGOV_TCDF_PDF_TIMEOUT_MS;
    else process.env.DOCGOV_TCDF_PDF_TIMEOUT_MS = origPdfBudget;
    if (origTceCe === undefined) delete process.env.DOCGOV_TCE_CE_BASE_URL;
    else process.env.DOCGOV_TCE_CE_BASE_URL = origTceCe;
    if (origCache === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
    else process.env.DOCGOV_JURIS_CACHE_DIR = origCache;
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    defaultJurisdictionRegistry.resetAllCircuits();
  });

  it("handlesMunicipalSphere=true, roteamento DF MUNICIPAL/ALL e triagem tc_triage (camaras=0, nota DF)", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-tcdf-w3-triage-");
    const tcdfReg = defaultJurisdictionRegistry.get("TCDF");
    expect(tcdfReg?.handlesMunicipalSphere).toBe(true);

    const routeMun = defaultJurisdictionRegistry.resolveRouting(undefined, "DF", "licitação", "MUNICIPAL");
    expect(routeMun.routingInfo.executed_courts).toContain("TCDF");
    const routeAll = defaultJurisdictionRegistry.resolveRouting(undefined, "DF", "licitação", "ALL");
    expect(routeAll.routingInfo.executed_courts).toContain("TCDF");

    const server = Bun.serve({
      port: 0,
      fetch() {
        return Response.json({
          data: {
            hits: {
              hits: [
                {
                  _source: {
                    documento_numero: "4401",
                    documento_ano: 2025,
                    sessao_tipo: "ORDINÁRIA",
                    jurisprudencia_tipo_descricao: "Decisão",
                    jurisprudencia_ementa_voto_e_excerto: "Licitação e parcelamento de objeto no DF.",
                  },
                },
                {
                  _source: {
                    documento_numero: "4402",
                    documento_ano: 2025,
                    sessao_tipo: "EXTRAORDINÁRIA",
                    jurisprudencia_tipo_descricao: "Consulta",
                    jurisprudencia_excerto: "Consulta normativa sobre licitação de serviços contínuos.",
                  },
                },
                {
                  _source: {
                    documento_numero: "4403",
                    documento_ano: 2025,
                    sessao_tipo: "",
                    jurisprudencia_tipo_descricao: "Decisão Liminar",
                    jurisprudencia_excerto: "Decisão liminar monocrática sobre suspensão de licitação.",
                  },
                },
                {
                  _source: {
                    documento_numero: "4404",
                    documento_ano: 2025,
                    sessao_tipo: "",
                    jurisprudencia_tipo_descricao: "Despacho Singular",
                    jurisprudencia_excerto: "Despacho singular em licitação distrital.",
                  },
                },
                {
                  _source: {
                    documento_numero: "4405",
                    documento_ano: 2025,
                    sessao_tipo: "ORDINÁRIA",
                    jurisprudencia_tipo_descricao: "Decisão",
                    jurisprudencia_excerto: "Matéria previdenciária militar fora do tema.",
                  },
                },
              ],
            },
          },
        });
      },
    });

    try {
      process.env.DOCGOV_TCDF_BASE_URL = `http://127.0.0.1:${server.port}`;
      const prov = new TcdfProvider();
      const res = await prov.searchWithDiagnostic("licitação distrital", {
        limit: 10,
        triage_mode: "compare",
      });

      const t = res.tc_triage!;
      expect(t.courts).toEqual(["TCDF"]);
      expect(t.scope_note).toContain("Art. 32");
      expect(t.scope_note).toContain("Art. 75");
      expect(t.scope_note!.toLowerCase()).not.toContain("subnacional");
      expect(t.counts.sumulas_prejulgados_consultas).toBe(1);
      expect(t.counts.plenario).toBe(1);
      expect(t.counts.camaras).toBe(0);
      expect(t.counts.decisoes_singulares).toBe(2);
      expect(t.counts.filtered_out).toBe(1);
      expect(t.buckets.plenario[0]?.court).toBe("TCDF");
    } finally {
      server.stop(true);
    }
  });

  it("Fetch exato (documento_edoc e numero+ano) + download PDF oficial extraído com unpdf", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-tcdf-w3-pdf-");
    const caseDir = join(makeTempDir("docgov-tcdf-w3-case-"), "cases", "tcdf_pdf");
    const pdfBytes = await buildTestPdfBytes([
      "RELATORIO",
      "Processo de licitacao distrital analisado pelo TCDF.",
      "VOTO",
      "Acolhe-se a representacao tecnica integralmente.",
      "ACORDAO",
      "O Plenario decidiu pela procedencia.",
    ]);

    const capturedQueries: string[] = [];
    const apiServer = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        const q = url.searchParams.get("q") || "";
        capturedQueries.push(q);
        if (q.includes("999999")) {
          return Response.json({ data: { hits: { hits: [] } } });
        }
        return Response.json({
          data: {
            hits: {
              hits: [
                {
                  _source: {
                    documento_edoc: "ABCD1234EF",
                    documento_numero: "5120",
                    documento_ano: 2025,
                    iddocumentoetcdf: 887766,
                    sessao_tipo: "ORDINÁRIA",
                    processo_relator: "Conselheiro Ômega",
                    jurisprudencia_ementa_voto_e_excerto: "Excerto resumido de fallback.",
                  },
                },
              ],
            },
          },
        });
      },
    });

    const edocServer = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (
          url.searchParams.get("a") === "documento" &&
          url.searchParams.get("f") === "downloadPDF" &&
          url.searchParams.get("iddocumento") === "887766"
        ) {
          return new Response(pdfBytes, {
            status: 200,
            headers: { "Content-Type": "application/pdf" },
          });
        }
        return new Response("Not Found", { status: 404 });
      },
    });

    try {
      process.env.DOCGOV_TCDF_BASE_URL = `http://127.0.0.1:${apiServer.port}`;
      process.env.DOCGOV_TCDF_EDOC_BASE_URL = `http://127.0.0.1:${edocServer.port}`;

      const byNumAno = await fetchJuris({
        caseDir,
        acordaoIdOrUrl: "TCDF-Decisão-5120-2025",
        court: "TCDF",
      });
      expect(capturedQueries[0]).toBe("documento_numero:5120 AND documento_ano:2025");
      expect(byNumAno.fullMarkdown).toContain("Acolhe-se a representacao tecnica integralmente");

      const prov = new TcdfProvider();
      const byEdoc = await prov.fetch("TCDF-EDOC-ABCD1234EF");
      expect(capturedQueries[1]).toBe("documento_edoc:ABCD1234EF");
      expect(byEdoc?.rawTextOrJson?.pdfExtracted).toBe(true);

      const missing = await prov.fetch("TCDF-Decisão-999999-2025");
      expect(missing).toBeNull();
      expect(() => assertAuthenticAcordao(false, "TCDF-Decisão-999999-2025", "TCDF")).toThrow(
        /\[ANTI_HALLUCINATION_BLOCK\]/
      );
    } finally {
      apiServer.stop(true);
      edocServer.stop(true);
    }
  });

  it("Fallback imediato para jurisprudencia_ementa_voto_e_excerto em PDF inválido e timeout rápido (< 200ms)", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-tcdf-w3-fb-");
    let pdfMode: "invalid" | "slow" = "invalid";

    const apiServer = Bun.serve({
      port: 0,
      fetch() {
        return Response.json({
          data: {
            hits: {
              hits: [
                {
                  _source: {
                    documento_numero: "6001",
                    documento_ano: 2026,
                    iddocumentoetcdf: 990011,
                    sessao_tipo: "ORDINÁRIA",
                    jurisprudencia_ementa_voto_e_excerto:
                      "Texto excerto preservado pelo fallback determinístico TCDF.",
                  },
                },
              ],
            },
          },
        });
      },
    });

    const edocServer = Bun.serve({
      port: 0,
      async fetch() {
        if (pdfMode === "invalid") {
          return new Response("<html>Not a PDF</html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        await Bun.sleep(250);
        return new Response("late", { status: 200 });
      },
    });

    try {
      process.env.DOCGOV_TCDF_BASE_URL = `http://127.0.0.1:${apiServer.port}`;
      process.env.DOCGOV_TCDF_EDOC_BASE_URL = `http://127.0.0.1:${edocServer.port}`;
      process.env.DOCGOV_TCDF_PDF_TIMEOUT_MS = "80";

      const prov = new TcdfProvider();
      const resInvalid = await prov.fetch("TCDF-Decisão-6001-2026");
      expect(resInvalid?.exists).toBe(true);
      expect(resInvalid?.rawTextOrJson?.pdfExtracted).toBe(false);
      expect(resInvalid?.rawTextOrJson?.inteiroTeorTexto).toContain(
        "Texto excerto preservado pelo fallback determinístico TCDF"
      );

      pdfMode = "slow";
      const t0 = Date.now();
      const resSlow = await prov.fetch("TCDF-Decisão-6001-2026");
      const elapsed = Date.now() - t0;
      expect(elapsed).toBeLessThan(200);
      expect(resSlow?.exists).toBe(true);
      expect(resSlow?.rawTextOrJson?.pdfExtracted).toBe(false);
      expect(resSlow?.rawTextOrJson?.inteiroTeorTexto).toContain(
        "Texto excerto preservado pelo fallback determinístico TCDF"
      );
    } finally {
      apiServer.stop(true);
      edocServer.stop(true);
    }
  });

  it("Guarda anti-HTML 200 OK na API JSON, TTL 24h e merge scope_note multi-corte TCE-CE + TCDF", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-tcdf-w3-waf-");
    const caseDir = join(makeTempDir("docgov-tc-merge-case-"), "cases", "tc_merge");
    let htmlBlock = false;

    const tcdfServer = Bun.serve({
      port: 0,
      fetch() {
        if (htmlBlock) {
          return new Response("<!doctype html><html><body>Bloqueado</body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        return Response.json({
          data: {
            hits: {
              hits: [
                {
                  _source: {
                    documento_numero: "710",
                    documento_ano: 2026,
                    sessao_tipo: "ORDINÁRIA",
                    jurisprudencia_ementa: "Licitação pública e critério técnico no DF.",
                  },
                },
              ],
            },
          },
        });
      },
    });

    const tceCeServer = Bun.serve({
      port: 0,
      fetch() {
        return Response.json({
          data: {
            lista: [
              {
                iddocumento: 910,
                nrdocumento: "910",
                nranodocumento: 2026,
                nmtipodocumento: "ACÓRDÃO",
                dtfinalizado: "2026-04-10",
                conteudo: "PLENO\nLicitação pública e critério técnico estadual.",
              },
            ],
          },
        });
      },
    });

    try {
      process.env.DOCGOV_TCDF_BASE_URL = `http://127.0.0.1:${tcdfServer.port}`;
      process.env.DOCGOV_TCE_CE_BASE_URL = `http://127.0.0.1:${tceCeServer.port}`;

      const merged = await searchJuris({
        caseDir,
        query: "licitação critério técnico",
        courts: ["TCE-CE", "TCDF"],
        limit: 5,
      });
      expect(merged.fileResult.tc_triage?.courts).toEqual(["TCE-CE", "TCDF"]);
      expect(merged.fileResult.tc_triage?.scope_note).toContain("TCE-CE:");
      expect(merged.fileResult.tc_triage?.scope_note).toContain("Art. 32");

      const prov = new TcdfProvider();
      const live = await prov.searchWithDiagnostic("licitação técnica");
      expect(live.diagnostic.source_mode).toBe("LIVE");

      htmlBlock = true;
      const ttl = await prov.searchWithDiagnostic("licitação técnica");
      expect(ttl.diagnostic.source_mode).toBe("CACHE_TTL_FALLBACK");
      expect(ttl.diagnostic.cache_hit).toBe(true);

      const forced = await prov.searchWithDiagnostic("licitação técnica", { force_live: true });
      expect(forced.diagnostic.status).toBe("error");
      expect(forced.diagnostic.source_mode).toBe("LIVE_FAILED");
    } finally {
      tcdfServer.stop(true);
      tceCeServer.stop(true);
    }
  });
});
