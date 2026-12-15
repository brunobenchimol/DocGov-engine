// ============================================================================
// Testes Determinísticos Spoke E1 (MC-2 & MC-3): TCE-PR & TCM-PA Live-First
// docgov-engine — test/juris/v1716_tce_pr_tcm_pa.test.ts
// ============================================================================

import { afterAll, afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanHtmlAndNormalize } from "../../src/tools/juris/anatomical_slicer.ts";
import { detectCourtFromRef, fetchJuris } from "../../src/tools/juris/fetch_juris.ts";
import { decodeHtmlEntities } from "../../src/tools/juris/html_entities.ts";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";
import { TcePrProvider } from "../../src/tools/juris/providers/tce_pr_provider.ts";
import { parseTcePrVisualizarHtml } from "../../src/tools/juris/providers/tce_pr_parser.ts";
import { searchJuris } from "../../src/tools/juris/search_juris.ts";

let tempDirs: string[] = [];
let servers: Array<ReturnType<typeof Bun.serve>> = [];
const prevEnv = {
  cacheDir: process.env.DOCGOV_JURIS_CACHE_DIR,
  disableBg: process.env.DOCGOV_DISABLE_BG_SYNC,
  tcePrBase: process.env.DOCGOV_TCE_PR_BASE_URL,
  tcePrMock: process.env.DOCGOV_JURIS_TCE_PR_URL,
  tcmPaBase: process.env.DOCGOV_TCM_PA_BASE_URL,
  tcmPaMock: process.env.DOCGOV_JURIS_TCM_PA_URL,
};

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function cleanup(): void {
  for (const s of servers.splice(0)) {
    try { s.stop(true); } catch {}
  }
  defaultJurisdictionRegistry.resetAllCircuits();
  const restore = (k: keyof typeof prevEnv, envName: string) => {
    if (prevEnv[k] === undefined) delete process.env[envName];
    else process.env[envName] = prevEnv[k];
  };
  restore("cacheDir", "DOCGOV_JURIS_CACHE_DIR");
  restore("disableBg", "DOCGOV_DISABLE_BG_SYNC");
  restore("tcePrBase", "DOCGOV_TCE_PR_BASE_URL");
  restore("tcePrMock", "DOCGOV_JURIS_TCE_PR_URL");
  restore("tcmPaBase", "DOCGOV_TCM_PA_BASE_URL");
  restore("tcmPaMock", "DOCGOV_JURIS_TCM_PA_URL");
  for (const d of tempDirs.splice(0)) {
    if (existsSync(d)) rmSync(d, { recursive: true, force: true });
  }
}

const SAMPLE_VIAJURIS_SEARCH_HTML = `
<div class="conteudo-acordao">
  <span class="blue-info">
    <a id="detalhesAcordao_98101" href="/Pesquisa/Visualizar/prejulgado/98101">
      Prejulgado nº 25 - Tribunal Pleno - Processo: 451230/23 - Data da Sessão: 14/08/2024
    </a>
  </span>
  <a class="modalShow" data-content="&lt;p&gt;Prejulgado 25. Licita&ccedil;&atilde;o &amp;amp; qualifica&ccedil;&atilde;o econ&ocirc;mico-financeira com limite &amp;lt; 10% e &amp;gt; 1%. Rel. Cons. Auditor Substituto.&lt;/p&gt;">Ver ementa</a>
</div>
<div class="conteudo-acordao">
  <span class="blue-info">
    <a href="/Pesquisa/Visualizar/acordao/98202" id="detalhesAcordao_98202">
      Acórdão nº 1450/2025 - Primeira Câmara - Processo: 778899/24 - Data da Sessão: 05/03/2025
    </a>
  </span>
  <a class="modalShow" data-content="EMENTA: Licita&#231;&#227;o &#8211; parcelamento do objeto em ORGAO_CONTRATANTE. Rel. Conselheiro Relator A.">Ver ementa</a>
</div>
<div class="conteudo-acordao">
  <span class="blue-info">
    <a id="detalhesAcordao_98303" href="/Pesquisa/Visualizar/acordao/98303">
      Acórdão nº 1520/2025 - 2ª Câmara - Processo: 889900/24 - Data da Sessão: 19/03/2025
    </a>
  </span>
  <a class="modalShow" data-content="EMENTA: Preg&atilde;o eletr&ocirc;nico e licita&ccedil;&atilde;o para servi&ccedil;os cont&iacute;nuos. Rel. Conselheiro Relator B.">Ver ementa</a>
</div>`;

const SAMPLE_VISUALIZAR_HTML = `
<html><head><title>ViaJuris - Acórdão nº 1450/2025</title></head><body>
<div class="ficha-tecnica">
  <h1>Acórdão nº 1450/2025 - Primeira Câmara</h1>
  <p>Processo: 778899/24 | Data da Sessão: 05/03/2025 | Relator: Conselheiro Relator A</p>
  <p>Quórum: Unanimidade dos membros da 1ª Câmara presentes à sessão.</p>
</div>
<div class="decisao">
  <p>Ementa: Licita&ccedil;&atilde;o &#8211; parcelamento do objeto obrigat&oacute;rio quando tecnicamente vi&aacute;vel em ORGAO_CONTRATANTE.</p>
  <p>RELATÓRIO</p>
  <p>Trata-se de representação acerca de edital de pregão eletrônico sem justificativa para lote único.</p>
  <p>VOTO</p>
  <p>A regra legal impõe o parcelamento do objeto licitado quando não houver prejuízo à economia de escala.</p>
  <p>ACORDAM os membros da 1ª Câmara, por unanimidade, em julgar procedente a representação.</p>
</div></body></html>`;

describe("Spoke E1 — HTML Entities & TCE-PR Live-First (MC-2)", () => {
  beforeEach(() => {
    cleanup();
    process.env.DOCGOV_DISABLE_BG_SYNC = "1";
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-e1-mc2-");
    delete process.env.DOCGOV_JURIS_TCE_PR_URL;
    delete process.env.DOCGOV_JURIS_TCM_PA_URL;
  });

  afterEach(cleanup);
  afterAll(cleanup);

  it("1. cleanHtmlAndNormalize remove tags ANTES de decodificar entidades, preservando < e > literais e placeholders", () => {
    const html = "<p>Faixa &lt; 100 e &gt; 10 com placeholder &lt;valor_max&gt; &#8211; licita&ccedil;&atilde;o &hellip;</p>";
    const cleaned = cleanHtmlAndNormalize(html);
    expect(cleaned).toBe("Faixa < 100 e > 10 com placeholder <valor_max> – licitação …");
    expect(decodeHtmlEntities("&#x2013; &#8217; &aacute; &Ccedil;")).toBe("– ’ á Ç");
  });

  it("2. TCE-PR: timeout dedicado (>=20s search, 10s fetch), zero colisão idPatterns e parse ViaJuris + tc_triage", async () => {
    const prov = new TcePrProvider();
    const cfg = prov.getTimeoutConfig();
    expect(cfg.searchTimeoutMs).toBeGreaterThanOrEqual(20_000);
    expect(cfg.fetchTimeoutMs).toBe(10_000);
    expect(cfg.maxTimeoutMs).toBeGreaterThanOrEqual(20_000);

    // Zero colisão: Consulta sem menção ao TCE-PR não pode ser roubada pelo TcePrProvider
    expect(prov.idPatterns.some((r) => r.test("CONSULTA 123456"))).toBe(false);
    expect(detectCourtFromRef("TCE-PR-ATO-98202")).toBe("TCE-PR");
    expect(detectCourtFromRef("https://viajuris.tce.pr.gov.br/Pesquisa/Visualizar/acordao/98202")).toBe("TCE-PR");

    const buscarCalls: string[] = [];
    const visCalls: string[] = [];
    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/Pesquisa/PesquisaAcordaos/Buscar" && req.method === "POST") {
          const body = await req.text();
          buscarCalls.push(body);
          if (body.includes("NUMERO_ATO=999999")) return new Response("<div>Sem resultados</div>", { status: 200 });
          return new Response(SAMPLE_VIAJURIS_SEARCH_HTML, {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }
        if (url.pathname === "/Pesquisa/Visualizar/acordao/98202") {
          visCalls.push(url.pathname);
          return new Response(SAMPLE_VISUALIZAR_HTML, {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }
        if (url.pathname === "/Pesquisa/Visualizar/prejulgado/98101") {
          visCalls.push(url.pathname);
          return new Response(
            `<html><head><title>Prejulgado nº 25</title></head><body><h1>Prejulgado nº 25 - Tribunal Pleno</h1><p>Processo: 451230/23 | Data da Sessão: 14/08/2024 | Relator: Cons. Auditor</p><p>Ementa: Prejulgado 25 sobre qualificação econômico-financeira em licitação.</p><p>ACORDAM os membros do Tribunal Pleno aprovar o prejulgado.</p></body></html>`,
            { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        }
        if (url.pathname === "/Pesquisa/Visualizar/acordao/404200") {
          return new Response("<html><head><title>ViaJuris</title></head><body><p>Ato não encontrado.</p></body></html>", {
            status: 200,
          });
        }
        return new Response("Not Found", { status: 404 });
      },
    });
    servers.push(server);
    process.env.DOCGOV_TCE_PR_BASE_URL = `http://127.0.0.1:${server.port}`;

    const caseDir = join(makeTempDir("docgov-e1-pr-case-"), "cases", "pr_live");
    const sRes = await searchJuris({ caseDir, query: "licitação", courts: ["TCE-PR"], limit: 5 });

    const hits = sRes.fileResult.results;
    expect(hits.length).toBe(3);
    const ids = hits.map((h) => h.id);
    expect(ids).toContain("TCE-PR-PREJULGADO-25");
    expect(ids).toContain("TCE-PR-ACORDAO-1450-2025");
    expect(ids).toContain("TCE-PR-ACORDAO-1520-2025");

    const prej = hits.find((h) => h.id === "TCE-PR-PREJULGADO-25")!;
    expect(prej.dataSessao).toBe("2024-08-14");
    expect(prej.tese).toContain("Licitação & qualificação econômico-financeira com limite < 10% e > 1%");

    const ac1 = hits.find((h) => h.id === "TCE-PR-ACORDAO-1450-2025")!;
    expect(ac1.colegiado).toBe("1ª Câmara");
    expect(ac1.dataSessao).toBe("2025-03-05");
    expect(ac1.relator).toContain("Conselheiro Relator A");

    // tc_triage integrado: 1 Prejulgado + 2 Câmaras
    expect(sRes.fileResult.tc_triage?.counts.sumulas_prejulgados_consultas).toBe(1);
    expect(sRes.fileResult.tc_triage?.counts.camaras).toBe(2);
    expect(sRes.fileResult.tc_triage?.scope_note).toContain("TCE-PR:");

    // Fetch por TCE-PR-ACORDAO-1450-2025 aproveita índice TTL -> vai direto a GET Visualizar sem novo POST Buscar
    const buscarBefore = buscarCalls.length;
    const fCached = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ACORDAO-1450-2025" });
    expect(buscarCalls.length).toBe(buscarBefore);
    expect(visCalls).toContain("/Pesquisa/Visualizar/acordao/98202");
    expect(fCached.fullMarkdown).toContain("parcelamento do objeto");
    expect(fCached.fullMarkdown).toContain("Unanimidade");

    // Fetch direto por TCE-PR-ATO-98202 e por URL Visualizar
    const fAto = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ATO-98202" });
    expect(fAto.court).toBe("TCE-PR");
    const fUrl = await fetchJuris({
      caseDir,
      acordaoIdOrUrl: `http://127.0.0.1:${server.port}/Pesquisa/Visualizar/prejulgado/98101`,
      court: "TCE-PR",
    });
    expect(fUrl.fullMarkdown).toContain("Prejulgado 25");

    // Cache miss -> POST Buscar com timeout dedicado >= 20s + GET Visualizar com 10s
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-e1-pr-cold-");
    const observedTimeouts: Array<{ path: string; timeoutMs: number }> = [];
    class SpyTcePrProvider extends TcePrProvider {
      protected override async executeHttp(url: string, options: any = {}) {
        observedTimeouts.push({ path: new URL(url).pathname, timeoutMs: Number(options.timeoutMs || 0) });
        return super.executeHttp(url, options);
      }
    }
    const spyProv = new SpyTcePrProvider();
    const fColdPrej = await spyProv.fetch("TCE-PR-PREJULGADO-25");
    expect(fColdPrej?.exists).toBe(true);
    expect(observedTimeouts.find((o) => o.path.endsWith("/Buscar"))?.timeoutMs).toBeGreaterThanOrEqual(20_000);
    expect(observedTimeouts.find((o) => o.path.includes("/Visualizar/"))?.timeoutMs).toBe(10_000);

    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-e1-pr-cold2-");
    const fCold = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ACORDAO-1450-2025" });
    expect(buscarCalls.some((b) => b.includes("NUMERO_ATO=1450") && b.includes("ANO_ATO=2025"))).toBe(true);
    expect(fCold.fullMarkdown).toContain("Conselheiro Relator A");

    // Anti-falso-positivo: HTTP 200 genérico/vazio ou erro shell do ViaJuris -> [ANTI_HALLUCINATION_BLOCK]
    expect(parseTcePrVisualizarHtml("<html><body><div>Menu Portal TCE-PR</div></body></html>", {}, "http://x")).toBeNull();
    await expect(
      fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ATO-404200" })
    ).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);
    await expect(
      fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ACORDAO-999999-2025" })
    ).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);
  });

  it("3. TCM-PA Live-First (MC-3): legislacao-e-atos + posts, zero HTML escapado, anti-inflação, Câmara Municipal -> camaras=0 e fetch estrito", async () => {
    const wpPaths: string[] = [];
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        wpPaths.push(`${url.pathname}${url.search}`);
        if (url.pathname === "/wp-json/wp/v2/legislacao-e-atos") {
          const search = (url.searchParams.get("search") || "").toLowerCase();
          if (search.includes("88888")) return Response.json([]);
          return Response.json([
            {
              id: 7001,
              date: "2023-11-20T14:15:00",
              link: "https://www.tcmpa.tc.br/legislacao-e-atos/resolucao-16995-2023/",
              title: { rendered: "Resolu&ccedil;&atilde;o n&#186; 16.995/2023 &#8211; Licita&ccedil;&atilde;o &amp; Preg&atilde;o" },
              excerpt: { rendered: "<p>Disp&otilde;e sobre contrata&ccedil;&atilde;o e licita&ccedil;&atilde;o em MUNICIPIO_GENERICO &hellip;</p>" },
              content: { rendered: "<p>Resolu&ccedil;&atilde;o normativa aprovada pelo Tribunal Pleno sobre licita&ccedil;&atilde;o.</p>" },
            },
            {
              id: 7002,
              date: "2025-02-10T09:00:00",
              link: "https://www.tcmpa.tc.br/legislacao-e-atos/acordao-45821-2025/",
              title: { rendered: "Ac&oacute;rd&atilde;o n&#186; 45.821/2025 &#8211; Contas de licita&ccedil;&atilde;o da C&acirc;mara Municipal de MUNICIPIO_GENERICO" },
              excerpt: { rendered: "<p>Julgamento pelo Pleno acerca de licita&ccedil;&atilde;o da C&acirc;mara Municipal.</p>" },
              content: { rendered: "<p>ACORDAM os Conselheiros do Tribunal Pleno em julgar regulares com ressalva as contas da C&acirc;mara Municipal.</p>" },
            },
          ]);
        }
        if (url.pathname === "/wp-json/wp/v2/posts") {
          const search = (url.searchParams.get("search") || "").toLowerCase();
          if (search.includes("88888")) {
            return Response.json([
              {
                id: 9010,
                date: "2024-06-01T10:00:00",
                link: "https://www.tcmpa.tc.br/noticias/seminario-sobre-compras/",
                title: { rendered: "Semin&aacute;rio institucional sobre compras p&uacute;blicas" },
                excerpt: { rendered: "<p>Evento de capacita&ccedil;&atilde;o.</p>" },
                content: { rendered: "<p>Durante a palestra foi mencionada a Resolu&ccedil;&atilde;o 88.888/2024 em debate.</p>" },
              },
            ]);
          }
          return Response.json([
            {
              // Mesmo id 7001 para validar deduplicação priorizando legislacao-e-atos
              id: 7001,
              date: "2023-11-20T14:15:00",
              link: "https://www.tcmpa.tc.br/noticias/resolucao-16995/",
              title: { rendered: "Not&iacute;cia sobre Resolu&ccedil;&atilde;o 16.995/2023" },
              excerpt: { rendered: "<p>Cobertura jornal&iacute;stica de licita&ccedil;&atilde;o.</p>" },
              content: { rendered: "<p>Texto de not&iacute;cia.</p>" },
            },
            {
              id: 8002,
              date: "2025-04-05T11:30:00",
              link: "https://www.tcmpa.tc.br/noticias/oficina-licitacao/",
              title: { rendered: "TCM-PA promove oficina sobre licita&ccedil;&atilde;o &#8217;25" },
              excerpt: { rendered: "<p>Not&iacute;cia institucional sobre licita&ccedil;&atilde;o em ORGAO_A &hellip;</p>" },
              content: { rendered: "<p>Pleno divulga agenda de capacita&ccedil;&atilde;o em licita&ccedil;&atilde;o.</p>" },
            },
          ]);
        }
        if (url.pathname === "/wp-json/wp/v2/legislacao-e-atos/7001") {
          return Response.json({
            id: 7001,
            date: "2023-11-20T14:15:00",
            link: "https://www.tcmpa.tc.br/legislacao-e-atos/resolucao-16995-2023/",
            title: { rendered: "Resolu&ccedil;&atilde;o n&#186; 16.995/2023 &#8211; Licita&ccedil;&atilde;o" },
            content: { rendered: "<p>Art. 1&#186; Disciplina procedimentos de licita&ccedil;&atilde;o municipal.</p>" },
          });
        }
        if (url.pathname === "/wp-json/wp/v2/posts/8002") {
          return Response.json({
            id: 8002,
            date: "2025-04-05T11:30:00",
            link: "https://www.tcmpa.tc.br/noticias/oficina-licitacao/",
            title: { rendered: "TCM-PA promove oficina sobre licita&ccedil;&atilde;o" },
            content: { rendered: "<p>Conte&uacute;do completo da not&iacute;cia institucional.</p>" },
          });
        }
        return new Response("Not Found", { status: 404 });
      },
    });
    servers.push(server);
    process.env.DOCGOV_TCM_PA_BASE_URL = `http://127.0.0.1:${server.port}`;

    const caseDir = join(makeTempDir("docgov-e1-tcmpa-case-"), "cases", "tcmpa_live");
    const sRes = await searchJuris({ caseDir, query: "licitação", courts: ["TCM-PA"], limit: 5 });

    // Consulta paralela nos 2 endpoints WP e deduplicação por TCM-PA-7001 (priorizando ATO sobre WP)
    expect(wpPaths.some((p) => p.startsWith("/wp-json/wp/v2/legislacao-e-atos?"))).toBe(true);
    expect(wpPaths.some((p) => p.startsWith("/wp-json/wp/v2/posts?"))).toBe(true);
    const ids = sRes.fileResult.results.map((h) => h.id);
    expect(ids).toEqual(["TCM-PA-ATO-7001", "TCM-PA-ATO-7002", "TCM-PA-WP-8002"]);

    // Zero HTML escapado e datas ISO YYYY-MM-DD
    const ato1 = sRes.fileResult.results.find((h) => h.id === "TCM-PA-ATO-7001")!;
    expect(ato1.dataSessao).toBe("2023-11-20");
    expect(ato1.tese).toBe("Resolução nº 16.995/2023 – Licitação & Pregão");
    expect(ato1.tese).not.toMatch(/&[a-z]+;|&#\d+;/i);

    const wpNews = sRes.fileResult.results.find((h) => h.id === "TCM-PA-WP-8002")!;
    expect(wpNews.dataSessao).toBe("2025-04-05");
    expect(wpNews.tese).toContain("licitação ’25");
    expect(wpNews.dispositivo).toContain("…");

    // tc_triage: Resolução -> sumulas_prejulgados_consultas; Acórdão "Câmara Municipal" -> plenario; Notícia -> nao_classificado; camaras === 0
    const tri = sRes.fileResult.tc_triage!;
    expect(tri.counts.sumulas_prejulgados_consultas).toBe(1);
    expect(tri.counts.plenario).toBe(1);
    expect(tri.counts.camaras).toBe(0);
    expect(tri.counts.nao_classificado).toBe(1);
    expect(tri.buckets.plenario.map((b) => b.id)).toContain("TCM-PA-ATO-7002");
    expect(tri.buckets.nao_classificado.map((b) => b.id)).toContain("TCM-PA-WP-8002");
    expect(tri.scope_note).toContain("TCM-PA:");

    // Fetch direto por TCM-PA-ATO-{id}, TCM-PA-WP-{id} e por ato nomeado TCM-PA-RESOLUCAO-16995-2023
    expect(detectCourtFromRef("TCM-PA-ATO-7001")).toBe("TCM-PA");
    const fAto = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCM-PA-ATO-7001" });
    expect(fAto.fullMarkdown).toContain("Art. 1º Disciplina procedimentos de licitação municipal.");

    const fWp = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCM-PA-WP-8002" });
    expect(fWp.fullMarkdown).toContain("Conteúdo completo da notícia institucional.");

    const fRes = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCM-PA-RESOLUCAO-16995-2023" });
    expect(fRes.fullMarkdown).toContain("Resolução normativa aprovada pelo Tribunal Pleno");

    // Anti-falso-positivo: notícia que apenas cita Resolução 88.888/2024 no corpo (fora do title.rendered) -> [ANTI_HALLUCINATION_BLOCK]
    await expect(
      fetchJuris({ caseDir, acordaoIdOrUrl: "TCM-PA-RESOLUCAO-88888-2024" })
    ).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);

    // 404 em ato inexistente -> [ANTI_HALLUCINATION_BLOCK]
    await expect(
      fetchJuris({ caseDir, acordaoIdOrUrl: "TCM-PA-ATO-999999" })
    ).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);
  });
});
