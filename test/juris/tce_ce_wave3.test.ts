import { describe, it, expect, afterEach } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";
import { TceCeProvider } from "../../src/tools/juris/providers/tce_ce_provider.ts";
import { assertAuthenticAcordao } from "../../src/tools/juris/anatomical_slicer.ts";
import { fetchJuris } from "../../src/tools/juris/index.ts";

describe("TCE-CE Onda 3 — Paginação searchAfterSort, Nulos 2026, Triagem e Anti-WAF", () => {
  const dirs: string[] = [];
  const origTceCe = process.env.DOCGOV_TCE_CE_BASE_URL;
  const origCache = process.env.DOCGOV_JURIS_CACHE_DIR;

  function makeTempDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(d);
    return d;
  }

  afterEach(() => {
    if (origTceCe === undefined) delete process.env.DOCGOV_TCE_CE_BASE_URL;
    else process.env.DOCGOV_TCE_CE_BASE_URL = origTceCe;
    if (origCache === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
    else process.env.DOCGOV_JURIS_CACHE_DIR = origCache;
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    defaultJurisdictionRegistry.resetAllCircuits();
  });

  it("Endpoint exclusivo, paginação searchAfterSort com limit > 10 e fallbacks de nulos 2026", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-tcece-w3-page-");
    const capturedRequests: Array<{ path: string; body: any }> = [];

    const page1Hits = Array.from({ length: 10 }, (_, idx) => ({
      iddocumento: 1000 + idx,
      nrdocumento: String(100 + idx),
      nranodocumento: 2026,
      tpespeciecategoria: null,
      nmtipodocumento: "ACÓRDÃO",
      dsespecie: "REPRESENTAÇÃO",
      dtsessao: null,
      dtfinalizado: "2026-05-10",
      nmmembrorelator: null,
      nmsetor: idx === 0 ? "Gabinete Conselheiro Alfa" : null,
      conteudo: `TRIBUNAL PLENO\nRELATOR: Conselheiro Beta\nLicitação e software na contratação pública item ${idx}.`,
      sort: [1778371200000, 1000 + idx],
    }));

    const page2Hits = [
      {
        iddocumento: 2001,
        nrdocumento: "201",
        nranodocumento: null,
        tpespeciecategoria: null,
        nmtipodocumento: "ACÓRDÃO",
        dsespecie: "TOMADA DE CONTAS",
        dtsessao: null,
        dtfinalizado: "2026-06-15",
        nmmembrorelator: null,
        nmsetor: null,
        conteudo: "1ª CÂMARA\nRELATOR: Conselheiro Gama\nLicitação e software em contratação estadual.",
        sort: [1778284800000, 2001],
      },
      {
        iddocumento: 2002,
        nrdocumento: "202",
        nranodocumento: 2026,
        tpespeciecategoria: null,
        nmtipodocumento: "RESOLUÇÃO",
        dsespecie: "CONSULTA",
        dtsessao: "2026-07-01",
        nmmembrorelator: "Conselheiro Delta",
        conteudo: "PLENO\nConsulta sobre licitação de software público.",
        sort: [1778198400000, 2002],
      },
    ];

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        const body = await req.json();
        capturedRequests.push({ path: url.pathname, body });
        const lista = body?.searchAfterSort ? page2Hits : page1Hits;
        return Response.json({ data: { lista } });
      },
    });

    try {
      process.env.DOCGOV_TCE_CE_BASE_URL = `http://127.0.0.1:${server.port}`;
      const prov = new TceCeProvider();
      const res = await prov.searchWithDiagnostic("licitação software", {
        limit: 12,
        triage_mode: "compare",
      });

      expect(capturedRequests.length).toBe(2);
      expect(capturedRequests[0]?.path).toBe("/documentos/buscar-jurisprudencia");
      expect(capturedRequests[0]?.body?.searchAfterSort).toBeNull();
      expect(capturedRequests[1]?.body?.searchAfterSort).toEqual([1778371200000, 1009]);

      expect(res.hits.length).toBe(12);
      expect(res.hits[0]?.relator).toBe("Gabinete Conselheiro Alfa");
      expect(res.hits[1]?.relator).toBe("Conselheiro Beta");
      expect(res.hits[10]?.relator).toBe("Conselheiro Gama");
      expect(res.hits[10]?.ano).toBe(2026);
      expect(res.hits[10]?.colegiado).toBe("1ª Câmara");

      const t = res.tc_triage!;
      expect(t.courts).toEqual(["TCE-CE"]);
      expect(t.scope_note).toBeDefined();
      expect(t.scope_note!.toLowerCase()).not.toContain("subnacional");
      expect(t.counts.sumulas_prejulgados_consultas).toBe(1);
      expect(t.counts.plenario).toBe(10);
      expect(t.counts.camaras).toBe(1);
      expect(t.buckets.camaras[0]?.court).toBe("TCE-CE");
    } finally {
      server.stop(true);
    }
  });

  it("Fetch determinístico por filtros (iddocumento e nrdocumento+nranodocumento) + anatomical_slicer + 404", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-tcece-w3-fetch-");
    const caseDir = join(makeTempDir("docgov-tcece-w3-case-"), "cases", "tcece_fetch");
    const capturedFiltros: any[] = [];

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const body = await req.json();
        capturedFiltros.push(body?.filtros);
        const serialized = JSON.stringify(body?.filtros || []);
        if (serialized.includes("999999")) {
          return Response.json({ data: { lista: [] } });
        }
        return Response.json({
          data: {
            lista: [
              {
                iddocumento: 554433,
                nrdocumento: "321",
                nranodocumento: 2025,
                tpespeciecategoria: null,
                nmtipodocumento: "ACÓRDÃO",
                dsespecie: "REPRESENTAÇÃO",
                dtfinalizado: "2025-11-20",
                nmsetor: "Gabinete Conselheiro Épsilon",
                tesauro_ementa_documento: "Exigência de atestado proporcional.",
                conteudo:
                  "RELATÓRIO\nRepresentação sobre edital de pregão eletrônico.\nVOTO\nFundamentação favorável à proporcionalidade técnica.\nACÓRDÃO\nACORDAM os Conselheiros do Pleno em julgar procedente.",
              },
            ],
          },
        });
      },
    });

    try {
      process.env.DOCGOV_TCE_CE_BASE_URL = `http://127.0.0.1:${server.port}`;

      const byNumAno = await fetchJuris({
        caseDir,
        acordaoIdOrUrl: "TCE-CE-Acórdão-321-2025",
        court: "TCE-CE",
      });
      expect(capturedFiltros[0]).toEqual([
        { term: { nrdocumento: "321" } },
        { term: { nranodocumento: 2025 } },
      ]);
      expect(byNumAno.fullMarkdown).toContain("proporcionalidade técnica");
      expect(byNumAno.slicedResult.layers.layer_1A_metadata.relator).toBe("Gabinete Conselheiro Épsilon");

      const prov = new TceCeProvider();
      const byId = await prov.fetch("TCE-CE-ID-554433");
      expect(capturedFiltros[1]).toEqual([{ term: { iddocumento: 554433 } }]);
      expect(byId?.exists).toBe(true);

      const missing = await prov.fetch("TCE-CE-Acórdão-999999-2025");
      expect(missing).toBeNull();
      expect(() => assertAuthenticAcordao(false, "TCE-CE-Acórdão-999999-2025", "TCE-CE")).toThrow(
        /\[ANTI_HALLUCINATION_BLOCK\]/
      );
    } finally {
      server.stop(true);
    }
  });

  it("Guarda anti-WAF HTML 200 OK ('Request Rejected') e cache TTL 24h", async () => {
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-tcece-w3-waf-");
    let wafActive = false;

    const server = Bun.serve({
      port: 0,
      fetch() {
        if (wafActive) {
          return new Response("<html><title>Request Rejected</title><body>Request Rejected</body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        return Response.json({
          data: {
            lista: [
              {
                iddocumento: 7001,
                nrdocumento: "701",
                nranodocumento: 2026,
                nmtipodocumento: "ACÓRDÃO",
                dsespecie: "CONSULTA",
                dtfinalizado: "2026-03-01",
                conteudo: "PLENO\nConsulta sobre orçamento sigiloso.",
              },
            ],
          },
        });
      },
    });

    try {
      process.env.DOCGOV_TCE_CE_BASE_URL = `http://127.0.0.1:${server.port}`;
      const prov = new TceCeProvider();

      const live = await prov.searchWithDiagnostic("orçamento sigiloso");
      expect(live.diagnostic.source_mode).toBe("LIVE");
      expect(live.hits.length).toBe(1);

      wafActive = true;
      const ttl = await prov.searchWithDiagnostic("orçamento sigiloso");
      expect(ttl.diagnostic.source_mode).toBe("CACHE_TTL_FALLBACK");
      expect(ttl.diagnostic.cache_hit).toBe(true);

      const forced = await prov.searchWithDiagnostic("orçamento sigiloso", { force_live: true });
      expect(forced.diagnostic.status).toBe("error");
      expect(forced.diagnostic.source_mode).toBe("LIVE_FAILED");
      expect(forced.hits).toEqual([]);
    } finally {
      server.stop(true);
    }
  });
});
