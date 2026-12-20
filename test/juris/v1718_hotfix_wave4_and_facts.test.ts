// ============================================================================
// Regressões Onda 4 & Sinais Factuais Puros (v1.7.18 · P0.1–P2.6)
// docgov-engine — test/juris/v1718_hotfix_wave4_and_facts.test.ts
// ============================================================================

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  buildFetchJurisHybridEnvelope,
  buildSearchJurisHybridEnvelope,
  fetchJuris,
  searchJuris,
} from "../../src/tools/juris/index.ts";
import { TcePrProvider } from "../../src/tools/juris/providers/tce_pr_provider.ts";
import { TcmPaProvider } from "../../src/tools/juris/providers/tcm_pa_provider.ts";
import { writeJurisTtlCache } from "../../src/tools/juris/providers/juris_ttl_cache.ts";
import { sliceAcordaoAnatomically } from "../../src/tools/juris/anatomical_slicer.ts";
import { scoreJurisItem } from "../../src/tools/juris/relevance_scorer.ts";

async function makePdfBytes(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  lines.forEach((line, idx) => {
    page.drawText(line, { x: 40, y: 780 - idx * 16, size: 10, font });
  });
  return doc.save();
}

describe("Hotfix v1.7.18 — Onda 4 P0/P1/P2 & Sinais Factuais Puros", () => {
  const dirs: string[] = [];
  const servers: Array<ReturnType<typeof Bun.serve>> = [];
  const envKeys = [
    "DOCGOV_DISABLE_BG_SYNC",
    "DOCGOV_JURIS_CACHE_DIR",
    "DOCGOV_TCE_PR_BASE_URL",
    "DOCGOV_TCE_SP_BASE_URL",
    "DOCGOV_TCE_SP_PDF_TIMEOUT_MS",
    "DOCGOV_TCM_PA_BASE_URL",
    "DOCGOV_TCE_MG_BASE_URL",
    "DOCGOV_STF_BASE_URL",
  ] as const;
  let prevEnv: Record<string, string | undefined> = {};

  function makeDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(d);
    return d;
  }

  function startServer(fn: (req: Request) => Response | Promise<Response>) {
    const s = Bun.serve({ port: 0, fetch: fn });
    servers.push(s);
    return s;
  }

  beforeEach(() => {
    prevEnv = {};
    for (const k of envKeys) prevEnv[k] = process.env[k];
    process.env.DOCGOV_DISABLE_BG_SYNC = "1";
    process.env.DOCGOV_JURIS_CACHE_DIR = makeDir("docgov-v1718-cache-");
  });

  afterEach(() => {
    while (servers.length > 0) {
      try {
        servers.pop()!.stop(true);
      } catch {}
    }
    for (const k of envKeys) {
      if (prevEnv[k] === undefined) delete process.env[k];
      else process.env[k] = prevEnv[k];
    }
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it("P0.1 TCE-PR: #divRelator real, zero colisao 3282/2026<->1722/2026, fallback cache contaminado e corte limpo", async () => {
    const htmlVis3282 = `<html><head><title>Detalhes do Acórdão - 3282/2026 - Tribunal Pleno - TCE-PR</title></head><body>
      <div class="page-header"><h2><a href="/Pesquisa/PesquisaAcordaos">Voltar</a> Detalhes do Acórdão - 3282/2026 - Tribunal Pleno</h2></div>
      <div class="well"><div class="col-xs-6 title_ft">Acórdão</div><div class="col-xs-6">3282/2026</div>
      <div class="col-xs-6 title_ft">Processo</div><div class="col-xs-6">472821/2026</div>
      <div class="col-xs-6 title_ft">Data da Sessão</div><div class="col-xs-6">30/11/2026</div>
      <div class="col-xs-6 title_ft" id="divRelator">Relator</div><div class="col-xs-9">AUGUSTINHO ZUCCHI</div></div>
      <a href="#" class="modalShow" data-content="Embargos de Declaração. Acórdão nº 1722/26 – Tribunal Pleno.">Copiar Ementa</a>
      <textarea id="dsResumo">Embargos de Declaração. Denúncia nº 753617/23. Acórdão nº 1722/26 – Tribunal Pleno. O superveniente encerramento do termo contratual não altera a ratio essendi da decisão embargada, tendo em vista as possíveis repercussões derivadas da execução do ajuste em ORGAO_CONTRATANTE.</textarea>
    </body></html>`;
    const htmlVis1722 = `<html><head><title>Detalhes do Acórdão - 1722/2026 - Tribunal Pleno - TCE-PR</title></head><body>
      <div class="page-header"><h2>Detalhes do Acórdão - 1722/2026 - Tribunal Pleno</h2></div>
      <div class="well"><div class="col-xs-6 title_ft">Acórdão</div><div class="col-xs-6">1722/2026</div>
      <div class="col-xs-6 title_ft">Processo</div><div class="col-xs-6">753617/2023</div>
      <div class="col-xs-6 title_ft">Data da Sessão</div><div class="col-xs-6">06/07/2026</div>
      <div class="col-xs-6 title_ft" id="divRelator">Relator</div><div class="col-xs-9">AUGUSTINHO ZUCCHI</div></div>
      <textarea id="dsResumo">Denúncia. MUNICIPIO_GENERICO. Contratação de assessoria jurídica sem singularidade. Procedência parcial.</textarea>
    </body></html>`;

    let buscarCalls = 0;
    const server = startServer(async (req) => {
      const url = new URL(req.url);
      if (url.pathname === "/Pesquisa/PesquisaAcordaos/Buscar") {
        buscarCalls++;
        const body = await req.text();
        if (body.includes("NUMERO_ATO=3282")) {
          return new Response(`<div class="conteudo-acordao"><span class="blue-info"><a id="detalhesAcordao_214824" href="/Pesquisa/Visualizar/3282/214824">Acórdão: 3282/2026 | Tribunal Pleno | Processo: 472821/2026 | Data da Sessão: 30/11/2026</a></span></div>`);
        }
        return new Response(`<div class="conteudo-acordao"><span class="blue-info"><a id="detalhesAcordao_202416" href="/Pesquisa/Visualizar/1722/202416">Acórdão: 1722/2026 | Tribunal Pleno | Processo: 753617/2023 | Data da Sessão: 06/07/2026</a></span></div>`);
      }
      if (url.pathname === "/Pesquisa/Visualizar/3282/214824") return new Response(htmlVis3282);
      if (url.pathname === "/Pesquisa/Visualizar/1722/202416") return new Response(htmlVis1722);
      return new Response("Not Found", { status: 404 });
    });
    process.env.DOCGOV_TCE_PR_BASE_URL = `http://127.0.0.1:${server.port}`;

    const caseDir = join(makeDir("docgov-v1718-pr-"), "cases", "pr");
    const f3282 = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ACORDAO-3282-2026" });
    expect(f3282.canonicalId).toBe("ACORDAO-TCE-PR-3282-2026-TRIBUNAL_PLENO");
    expect(f3282.slicedResult.layers.layer_1A_metadata.relator).toBe("AUGUSTINHO ZUCCHI");
    expect(f3282.slicedResult.layers.layer_1A_metadata.processo).toBe("472821/2026");
    expect(f3282.slicedResult.layers.layer_5A_operative_commands[0]).not.toMatch(/tendo e$/);

    // Simula entrada contaminada antiga em cache TTL index apontando 1722-2026 para 3282/214824 -> descarta cache e usa POST Buscar
    await writeJurisTtlCache("TCE-PR", "index", "vis:TCE-PR-ACORDAO-1722-2026", {
      visualizarPath: "/Pesquisa/Visualizar/3282/214824",
      numero: "1722",
      ano: 2026,
    });
    const beforeBuscar = buscarCalls;
    const f1722 = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ACORDAO-1722-2026" });
    expect(buscarCalls).toBeGreaterThan(beforeBuscar);
    expect(f1722.canonicalId).toBe("ACORDAO-TCE-PR-1722-2026-TRIBUNAL_PLENO");
    expect(f1722.slicedResult.layers.layer_1A_metadata.processo).toBe("753617/2023");
    expect(new TcePrProvider().courtId).toBe("TCE-PR");
  });

  it("P0.2 TCE-SP: exibe acordao via PDF oficial sem Download/Despacho na Camada 5 e fallback limpo", async () => {
    const pdfBytes = await makePdfBytes([
      "A C O R D A O TC-000030.989.20-6",
      "Assunto: REPRESENTACAO CONTRA EDITAL DE ILUMINAMENTO PUBLICO DO MUNICIPIO DE AMPARO.",
      "EMENTA: EXAME PREVIO DE EDITAL. PREGÃO. QUALIFICACAO TECNICA. PROCEDENCIA.",
      "Vistos, relatados e discutidos os autos.",
      "ACORDA o E. Plenario do Tribunal de Contas em sessao de 19 de fevereiro de 2020, pelo voto do Conselheiro Dimas Ramalho, Relator, decidir pela procedencia da representacao. V.U.",
      "Publique-se.",
    ]);
    let failPdf = false;
    const server = startServer((req) => {
      const url = new URL(req.url);
      if (url.pathname === "/jurisprudencia/exibir") {
        return new Response(`<html><body>
          <div class="navbar-form"><form><input type="submit" value="Pesquisa Rápida"/></form></div>
          <table class="table">
            <tr><td class="huge">Nº Processo:</td><td class="small">30/989/20</td><td class="huge">Autuação:</td><td class="small">06/01/2020</td></tr>
            <tr><td class="huge">Parte 2:</td><td class="small">MUNICIPIO_GENERICO</td><td class="huge">Exercício:</td><td class="small">2020</td></tr>
            <tr><td class="huge">Objeto:</td><td class="small">Representação sobre sistema de iluminamento público do mun</td></tr>
            <tr><td class="huge">Relator:</td><td class="small">WAGNER DE CAMPOS ROSARIO</td></tr>
          </table>
          <table class="table"><thead><tr><th>Download Arquivo</th><th>Data de Publicação</th><th>Tipo de Documento</th></tr></thead>
          <tbody>
            <tr><td><a href="http://127.0.0.1:${server.port}/arqs_juri/pdf/759571.pdf">Download</a></td><td>22/02/2020</td><td>Acórdão</td></tr>
            <tr><td><a href="http://127.0.0.1:${server.port}/arqs_juri/pdf/753348.pdf">Download</a></td><td>08/01/2020</td><td>Despacho</td></tr>
          </tbody></table></body></html>`);
      }
      if (url.pathname === "/arqs_juri/pdf/759571.pdf") {
        if (failPdf) return new Response("Err", { status: 500 });
        return new Response(pdfBytes, { headers: { "Content-Type": "application/pdf" } });
      }
      return new Response("Not Found", { status: 404 });
    });
    process.env.DOCGOV_TCE_SP_BASE_URL = `http://127.0.0.1:${server.port}`;

    const caseDir = join(makeDir("docgov-v1718-sp-"), "cases", "sp");
    const fPdf = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-SP-TC-30-989-20", shortname: "sp_pdf" });
    expect(fPdf.slicedResult.layers.layer_1A_metadata.colegiado).toBe("Tribunal Pleno");
    expect(fPdf.slicedResult.layers.layer_1A_metadata.dataSessao).toBe("2020-02-19");
    expect(fPdf.slicedResult.layers.layer_2B_enunciado_tese).toContain("EXAME PREVIO DE EDITAL");
    const l5 = fPdf.slicedResult.layers.layer_5A_operative_commands.join(" ");
    expect(l5).not.toContain("Download");
    expect(l5).not.toContain("Despacho");
    expect(l5).toContain("ACORDA");

    // Fallback limpo quando PDF falhar (cache isolado)
    process.env.DOCGOV_JURIS_CACHE_DIR = makeDir("docgov-v1718-sp-fb-");
    failPdf = true;
    const fFallback = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-SP-TC-30-989-20", shortname: "sp_fb" });
    expect(fFallback.slicedResult.layers.layer_1A_metadata.dataSessao).toBe("2020-02-22");
    expect(fFallback.slicedResult.layers.layer_5A_operative_commands.join(" ")).not.toContain("Download");
  });

  it("P0.3 & P2.6 TCM-PA: legislacao-e-atos em sumulas_prejulgados_consultas, titulo real WP, aviso parcial e NOTICIA_PORTAL neutro", async () => {
    let failAtos = false;
    const server = startServer((req) => {
      const url = new URL(req.url);
      if (url.pathname === "/wp-json/wp/v2/legislacao-e-atos") {
        if (failAtos) return new Response("Timeout", { status: 504 });
        const term = (url.searchParams.get("search") || "").toLowerCase();
        if (term === "resolução") {
          return Response.json([
            { id: 26332, date: "2025-07-31T13:00:00", title: { rendered: "Resolução Administrativa nº 11/2025/TCMPA" }, excerpt: { rendered: "Aprova resolução." } },
            { id: 26340, date: "2025-08-01T10:00:00", title: { rendered: "Ato Oficial nº 02/2025 sobre resolução administrativa" }, excerpt: { rendered: "Norma." } },
          ]);
        }
        return Response.json([]);
      }
      if (url.pathname === "/wp-json/wp/v2/posts") {
        return Response.json([
          {
            id: 37607,
            date: "2026-06-01T10:00:00",
            link: "https://www.tcmpa.tc.br/noticias/suspende-licitacao/",
            title: { rendered: "TCMPA suspende licitação de R$ 4,8 milhões em MUNICIPIO_GENERICO" },
            excerpt: { rendered: "Medida cautelar determina suspender licitação e anular edital." },
          },
        ]);
      }
      return Response.json([]);
    });
    process.env.DOCGOV_TCM_PA_BASE_URL = `http://127.0.0.1:${server.port}`;

    const prov = new TcmPaProvider();
    const direct = await prov.searchWithDiagnostic("resolução | licitação", { limit: 10 });
    expect(direct.tc_triage?.counts.sumulas_prejulgados_consultas).toBe(2);
    expect(direct.tc_triage?.counts.camaras).toBe(0);
    expect(direct.tc_triage?.counts.nao_classificado).toBe(1);
    expect(direct.tc_triage?.buckets.nao_classificado[0]?.title).toContain("TCMPA suspende licitação");
    expect(direct.tc_triage?.buckets.nao_classificado[0]?.title).not.toBe("TCM-PA; NOTICIA_PORTAL");

    // Blindagem 4: NOTICIA_PORTAL nunca infla adverse_hits_count nem recebe outcome decisório
    const caseDir = join(makeDir("docgov-v1718-tcmpa-"), "cases", "tcmpa");
    const sRes = await searchJuris({ caseDir, query: "resolução | licitação", courts: ["TCM-PA"], stance: "DEFENSE", limit: 10 });
    const newsHit = sRes.currentHits.find((h) => h.id === "TCM-PA-WP-37607")!;
    expect(newsHit.outcome).toBe("NOTICIA_PORTAL");
    expect(newsHit.stance_alignment).toBe("NEUTRAL");
    expect(sRes.fileResult.adverse_hits_count).toBe(0);

    // Blindagem 3: falha de legislacao-e-atos com posts respondendo emite coverage_warning
    failAtos = true;
    const degraded = await prov.searchWithDiagnostic("resolução", { limit: 10 });
    expect(degraded.diagnostic.coverage_warning).toContain("TCM-PA(legislacao_e_atos_degradado:");
  });

  it("P1.4, P1.5 & P2.6: STF SV 10, sinais factuais puros em POINTER, TCE-MG cosméticos e truncamento limpo", async () => {
    // 1. STF SV 10 relator & Camada 6 sem duplicação NAO_INFORMADO
    const svSliced = sliceAcordaoAnatomically(
      {
        tribunal: "STF",
        base: "sumulas",
        numero: "10",
        ano: 2008,
        colegiado: "Tribunal Pleno",
        processo: "Súmula vinculante 10",
        relator: "Ministro Relator",
        dataSessao: "2008-06-18",
        sumula_texto: "Viola a cláusula de reserva de plenário...",
        vigente: true,
        revogado: false,
      },
      { court: "STF", fullRelLink: "juris_sv10/inteiro_teor_anatomico.md" }
    );
    expect(svSliced.layers.layer_1A_metadata.relator).toBe("Tribunal Pleno (Súmula Vinculante)");
    expect(svSliced.dossieMarkdown).toContain("- **Quórum:** NAO_INFORMADO (Vigência: VIGENTE)");
    expect(svSliced.dossieMarkdown).not.toContain("NAO_INFORMADO (NAO_INFORMADO");

    // 2. P1.5 fetch_juris POINTER <= 1024B com truncated_layers, decision_year e age_years
    const longVoto = "Fundamentação longa ".repeat(400);
    const prLong = sliceAcordaoAnatomically(
      {
        tribunal: "TCE-PR",
        colegiado: "Tribunal Pleno",
        numero: "3282",
        ano: 2020,
        processo: "472821/2020",
        relator: "AUGUSTINHO ZUCCHI",
        dataSessao: "2020-11-30",
        enunciado: "Ementa objetiva.",
        voto: longVoto,
        dispositivo: "ACORDAM julgar procedente a representação em ORGAO_CONTRATANTE com palavras finais extensas ".repeat(12),
      },
      { court: "TCE-PR", fullRelLink: "juris_pr/inteiro_teor_anatomico.md" }
    );
    expect(prLong.truncatedLayers).toBe(true);
    expect(prLong.layers.layer_5A_operative_commands[0]?.length).toBeLessThanOrEqual(800);
    expect(prLong.layers.layer_5A_operative_commands[0]).not.toMatch(/\bextens$/);

    const tmpFetch = makeDir("docgov-v1718-fetch-ptr-");
    const fetchEnv = await buildFetchJurisHybridEnvelope({
      result: {
        slicedResult: prLong,
        dossiePath: join(tmpFetch, "state", "dossie_juris_tce_pr_3282_2020.md"),
        fullPath: join(tmpFetch, "state", "juris_pr", "inteiro_teor_anatomico.md"),
        court: "TCE-PR",
        canonicalId: "ACORDAO-TCE-PR-3282-2020-TRIBUNAL_PLENO",
        source: "LIVE",
        dossieMarkdown: `${prLong.dossieMarkdown}\n${"Detalhe complementar ".repeat(300)}`,
        fullMarkdown: prLong.fullMarkdown,
      },
      baseDir: tmpFetch,
    });
    expect(fetchEnv.delivery_mode).toBe("POINTER");
    expect(Buffer.byteLength(fetchEnv.json, "utf8")).toBeLessThanOrEqual(1024);
    const parsedFetch = JSON.parse(fetchEnv.json);
    expect(parsedFetch.truncated_layers).toBe(true);
    expect(parsedFetch.decision_year).toBe(2020);
    expect(parsedFetch.age_years).toBe(new Date().getUTCFullYear() - 2020);

    // 3. P1.5 search_juris POINTER <= 880B preserva adverse_hits_count > 0 e rotula bridge
    const advScore = scoreJurisItem(
      {
        court: "TCU",
        tese: "Pregão eletrônico restritivo.",
        dispositivo: "Determinar a anulação do certame por irregularidade.",
        ano: 2024,
      },
      "pregão",
      { stance: "DEFENSE", regime: "14133" }
    );
    expect(advScore.stance_alignment).toBe("ADVERSE_DISTINGUISHING_REQUIRED");

    const tmpSearch = makeDir("docgov-v1718-search-ptr-");
    const mdLong = `${"# Resultado longo\n".repeat(600)}`;
    const searchEnv = await buildSearchJurisHybridEnvelope({
      fileResult: {
        engine_version: "1.7.18",
        timestamp: "2026-12-16T00:00:00.000Z",
        query: "registro de preços",
        queries_executed: ["registro de preços"],
        stance: "DEFENSE",
        regime: "14133",
        total_hits: 2,
        total_accumulated: 2,
        adverse_hits_count: 2,
        statutory_bridge_applied: ["SB-01: SRP Lei 14.133"],
        normative_bridge: ["SB-01: SRP Lei 14.133"],
        jurisdiction_routing: {
          executed_courts: ["TCU"],
          unimplemented_uf_requested: null,
          supported_ufs: ["CE", "DF", "PA", "SP", "MG", "PR"],
          fallback_notice: null,
        },
        results: [
          {
            id: "TCU-1",
            court: "TCU",
            relevance_score: 90,
            outcome: "PROCEDENTE / DETERMINACAO",
            stance_alignment: "ADVERSE_DISTINGUISHING_REQUIRED",
            tese_short: "Determinar anulação de pregão",
          },
          {
            id: "TCU-2",
            court: "TCU",
            relevance_score: 85,
            outcome: "PROCEDENTE / DETERMINACAO",
            stance_alignment: "ADVERSE_DISTINGUISHING_REQUIRED",
            tese_short: "Suspensão cautelar do certame",
          },
        ],
      },
      mdPath: join(tmpSearch, "state", "juris_search_results.md"),
      mdContent: mdLong,
      baseDir: tmpSearch,
    });
    expect(searchEnv.delivery_mode).toBe("POINTER");
    expect(Buffer.byteLength(searchEnv.json, "utf8")).toBeLessThanOrEqual(1800);
    const parsedSearch = JSON.parse(searchEnv.json);
    expect(parsedSearch.adverse_hits_count).toBe(2);
    expect(parsedSearch.artifact_path).toBe("state/juris_search_results.md");
    const { generateJurisSearchMarkdown } = await import("../../src/tools/juris/juris_search_renderer.ts");
    const renderedMd = generateJurisSearchMarkdown({
      engine_version: "1.7.18",
      timestamp: "2026-12-16T00:00:00.000Z",
      query: "registro de preços",
      queries_executed: ["registro de preços"],
      stance: "DEFENSE",
      regime: "14133",
      total_hits: 1,
      total_accumulated: 1,
      adverse_hits_count: 1,
      statutory_bridge_applied: ["SB-01: SRP Lei 14.133"],
      normative_bridge: ["SB-01: SRP Lei 14.133"],
      jurisdiction_routing: { executed_courts: ["TCU"], unimplemented_uf_requested: null, supported_ufs: [], fallback_notice: null },
      results: [{ id: "TCU-1", court: "TCU", relevance_score: 90, outcome: "PROCEDENTE / DETERMINACAO", tese_short: "Determinar anulação de pregão com justificativa longa para corte limpo em fronteira" }],
    }, false);
    expect(renderedMd).toContain("Expansão Lexical de Busca (Statutory Bridge — não constitui precedente verificado nem tese aplicável)");

    // 4. P2.6 TCE-MG: pipe em unidadeJurisdicionada, vírgula em quorum e sem placeholder residual na Camada 4
    const mgPdf = await makePdfBytes([
      "Procedência: | Prefeitura Municipal de MUNICIPIO_GENERICO | Relator: Cons. A",
      "TRIBUNAL PLENO - 10/09/2025",
      "EMENTA:",
      "Ementa real extraída do PDF sobre licitação municipal.",
      "ACÓRDÃO",
      "Vistos, relatados e discutidos. Julgar regular com ressalvas.",
      "Votaram, nos termos acima,",
    ]);
    const mgServer = startServer((req) => {
      const u = new URL(req.url);
      if (u.pathname.includes("/Home/Detalhes/")) {
        return new Response(`<html><body>
          <input id="Processo" value="1119769" />
          <textarea id="Ementa">TCJURIS - EMENTA SEM FORMATAÇÃO</textarea>
          <a href="/Home/BaixarArquivoArq?arquivo=99">Baixar</a>
        </body></html>`);
      }
      if (u.pathname.includes("/Home/BaixarArquivoArq")) {
        return new Response(mgPdf, { headers: { "Content-Type": "application/pdf" } });
      }
      return new Response("Not Found", { status: 404 });
    });
    process.env.DOCGOV_TCE_MG_BASE_URL = `http://127.0.0.1:${mgServer.port}`;
    const mgCase = join(makeDir("docgov-v1718-mg-"), "cases", "mg");
    const fMg = await fetchJuris({ caseDir: mgCase, acordaoIdOrUrl: "TCE-MG-1119769" });
    expect(fMg.slicedResult.layers.layer_1B_entity_regime.entidade).toBe("Prefeitura Municipal de MUNICIPIO_GENERICO");
    expect(fMg.slicedResult.layers.layer_6A_closing_quorum.quorum).toBe("Votaram, nos termos acima");
    expect(fMg.slicedResult.layers.layer_4A_ratio_decidendi).not.toContain("TCJURIS - EMENTA SEM FORMATAÇÃO");
    expect(readFileSync(fMg.dossiePath, "utf8")).toContain("Votaram, nos termos acima (");
  });
});
