import { afterAll, afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  buildSearchJurisHybridEnvelope,
  defaultJurisdictionRegistry,
  fetchJuris,
  searchJuris,
} from "../../src/tools/juris/index.ts";

async function makeRealPdfBytes(text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(text, { x: 40, y: 780, size: 12, font });
  return doc.save();
}

describe("Onda 4 (v1.7.16) — TCE-SP, TCE-PA e TCE-MG Live-First + tc_triage", () => {
  const dirs: string[] = [];
  const servers: Array<ReturnType<typeof Bun.serve>> = [];
  const envKeys = [
    "DOCGOV_DISABLE_BG_SYNC",
    "DOCGOV_JURIS_CACHE_DIR",
    "DOCGOV_JURIS_TCESP_URL",
    "DOCGOV_TCE_SP_BASE_URL",
    "DOCGOV_TCE_SP_PDF_TIMEOUT_MS",
    "DOCGOV_JURIS_TCE_PA_URL",
    "DOCGOV_TCE_PA_BASE_URL",
    "DOCGOV_TCE_PA_PDF_TIMEOUT_MS",
    "DOCGOV_JURIS_TCEMG_URL",
    "DOCGOV_TCE_MG_BASE_URL",
    "DOCGOV_TCE_MG_ARQ_TIMEOUT_MS",
    "MCP_INLINE_MAX_BYTES",
  ] as const;
  let prevEnv: Record<string, string | undefined> = {};

  function makeTempDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(d);
    return d;
  }

  function startServer(fetchHandler: (req: Request) => Response | Promise<Response>) {
    const s = Bun.serve({ port: 0, fetch: fetchHandler });
    servers.push(s);
    return s;
  }

  function cleanup() {
    for (const s of servers.splice(0)) s.stop(true);
    for (const k of envKeys) {
      if (prevEnv[k] === undefined) delete process.env[k];
      else process.env[k] = prevEnv[k];
    }
    defaultJurisdictionRegistry.resetAllCircuits();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  }

  beforeEach(() => {
    prevEnv = {};
    for (const k of envKeys) prevEnv[k] = process.env[k];
    process.env.DOCGOV_DISABLE_BG_SYNC = "1";
    process.env.DOCGOV_JURIS_CACHE_DIR = makeTempDir("docgov-v1716-cache-");
    delete process.env.DOCGOV_JURIS_TCESP_URL;
    delete process.env.DOCGOV_JURIS_TCE_PA_URL;
    delete process.env.DOCGOV_JURIS_TCEMG_URL;
    defaultJurisdictionRegistry.resetAllCircuits();
  });

  afterEach(cleanup);
  afterAll(cleanup);

  it("1. TCE-SP: search Súmula .pdf (exibir?proc= vazio) + acórdãos, tc_triage, fetch PDF unpdf, 404 anti-alucinação e exibir", async () => {
    const sumula30Pdf = await makeRealPdfBytes(
      "SUMULA 30 TCE-SP: Em procedimento licitatorio para contratacao de servicos de engenharia, exige-se qualificacao tecnica pertinente."
    );
    let requestedPdfPath = "";
    const server = startServer((req) => {
      const u = new URL(req.url);
      if (u.pathname === "/jurisprudencia/pesquisar") {
        return new Response(
          `<html><body><p>Foram encontrados 4 registros.</p><table>
            <tr class="borda-superior">
              <td class="small "><a href='/sites/default/files/sumulas/S%C3%9AMULA%20N%C2%BA%2030.pdf' target="_blank">Súmula</a></td>
              <td class="small "><a href="exibir?proc=&offset=0"></a></td>
              <td></td><td></td><td></td><td></td><td></td><td></td>
            </tr>
            <tr><td colspan="8"><ul class="trechos-documento"><li>SÚMULA Nº 30 - Em procedimento licitatório exige-se qualificação técnica pertinente.</li></ul></td></tr>
            <tr class="borda-superior">
              <td class="small "><a href="exibir?proc=1023/026/17&offset=0">Acórdão</a></td>
              <td class="small "><a href="exibir?proc=1023/026/17&offset=0">1023/026/17</a></td>
              <td>15/05/2024</td><td>ORGAO_A</td><td>ORGAO_B</td><td>Licitação</td><td>Pregão Eletrônico</td><td>2024</td>
            </tr>
            <tr><td colspan="8"><ul class="trechos-documento"><li>Tribunal Pleno: qualificação técnica em licitação de obras públicas.</li></ul></td></tr>
            <tr class="borda-superior">
              <td class="small "><a href="exibir?proc=2044/009/23&offset=0">Acórdão</a></td>
              <td class="small "><a href="exibir?proc=2044/009/23&offset=0">2044/009/23</a></td>
              <td>20/08/2024</td><td>ORGAO_A</td><td>ORGAO_B</td><td>Licitação</td><td>Dispensa</td><td>2024</td>
            </tr>
            <tr><td colspan="8"><ul class="trechos-documento"><li>1ª Câmara: qualificação técnica e habilitação em pregão.</li></ul></td></tr>
          </table></body></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      if (u.pathname.includes("sumulas/") && u.pathname.includes("30.pdf")) {
        requestedPdfPath = u.pathname;
        return new Response(sumula30Pdf, {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        });
      }
      if (u.pathname.includes("sumulas/") && u.pathname.includes("999.pdf")) {
        return new Response("<html>404 Not Found</html>", { status: 404, headers: { "Content-Type": "text/html" } });
      }
      if (u.pathname === "/jurisprudencia/exibir" && u.searchParams.get("proc") === "1023/026/17") {
        return new Response(
          `<html><body><table>
            <tr><td>Relator:</td><td>Conselheiro Relator Generico</td></tr>
            <tr><td>Órgão Julgador:</td><td>Tribunal Pleno</td></tr>
            <tr><td>Data da Sessão:</td><td>15/05/2024</td></tr>
            <tr><td>Matéria:</td><td>Licitação</td></tr>
            <tr><td>Exercício:</td><td>2024</td></tr>
            <tr><td>Objeto:</td><td>Pregão Eletrônico — qualificação técnica</td></tr>
          </table><p>Processo 1023/026/17: VOTO e ACÓRDÃO do Tribunal Pleno confirmando exigência técnica proporcional no ORGAO_CONTRATANTE.</p></body></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    process.env.DOCGOV_TCE_SP_BASE_URL = `http://127.0.0.1:${server.port}`;
    const caseDir = join(makeTempDir("docgov-sp-case-"), "cases", "tce_sp");

    const sRes = await searchJuris({
      caseDir,
      query: "qualificação técnica licitação",
      courts: ["TCE-SP"],
      limit: 5,
    });
    const ids = sRes.fileResult.results.map((r) => r.id);
    expect(ids).toContain("SUMULA-TCESP-30");
    expect(ids).toContain("TCE-SP-TC-1023-026-17");
    expect(ids).toContain("TCE-SP-TC-2044-009-23");
    expect(sRes.fileResult.tc_triage?.counts.sumulas_prejulgados_consultas).toBe(1);
    expect(sRes.fileResult.tc_triage?.counts.plenario).toBe(1);
    expect(sRes.fileResult.tc_triage?.counts.camaras).toBe(1);

    const fSum = await fetchJuris({ caseDir, acordaoIdOrUrl: "SUMULA-TCESP-30" });
    expect(fSum.court).toBe("TCE-SP");
    expect(fSum.canonicalId).toContain("TCE-SP-30");
    expect(requestedPdfPath).toContain("30.pdf");
    expect(fSum.fullMarkdown).toContain("SUMULA 30 TCE-SP");

    await expect(fetchJuris({ caseDir, acordaoIdOrUrl: "SUMULA-TCESP-999" })).rejects.toThrow(
      /\[ANTI_HALLUCINATION_BLOCK\]/
    );

    const fProc = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-SP-TC-1023-026-17" });
    expect(fProc.court).toBe("TCE-SP");
    expect(fProc.slicedResult.layers.layer_1A_metadata.colegiado).toContain("Tribunal Pleno");
    expect(fProc.slicedResult.layers.layer_1A_metadata.relator).toContain("Conselheiro Relator Generico");
    expect(fProc.slicedResult.layers.layer_1A_metadata.dataSessao).toBe("2024-05-15");
    expect(fProc.fullMarkdown).toContain("1023/026/17");
  });

  it("2. TCE-PA: com_finder (.result__item), data YYYY-MM-DD, notícias em nao_classificado, fetch HTML/PDF, guarda de host e /TSPD/", async () => {
    const resolucaoPdf = await makeRealPdfBytes(
      "RESOLUCAO 19794/2025 TCE-PA: Diretrizes de governanca em licitacoes e contratos do ORGAO_CONTRATANTE."
    );
    let blockWithTspd = false;
    const server = startServer((req) => {
      const u = new URL(req.url);
      if (u.pathname === "/pesquisa") {
        if (blockWithTspd) {
          return new Response(
            `<html><head><script src="/TSPD/08a1b2c3"></script></head><body>Please enable JavaScript to view the page content.</body></html>`,
            { headers: { "Content-Type": "text/html" } }
          );
        }
        return new Response(
          `<html><head><script src="/TSPD/telemetry.js"></script></head><body>
            <ul id="search-result-list">
              <li class="result__item">
                <p class="result__title"><a href="/comunicacao/noticias/10400-sessao-licitacao?highlight=WyJsaWNpdGFjYW8iXQ==" class="result__title-link"><span class="result__title-text">Sessão Plenária debate licitação e contratos</span></a></p>
                <p class="result__description"><time class="result__date" datetime="2026-12-14T16:11:29-03:00">14 Dezembro 2026</time> Notícia institucional sobre licitação e gestão.</p>
              </li>
              <li class="result__item">
                <p class="result__title"><a href="/normas/resolucao-19794-2025.pdf?highlight=WyJyZXNvbHVjYW8iXQ==" class="result__title-link"><span class="result__title-text">Resolução nº 19.794/2025 — Licitações e Contratos</span></a></p>
                <p class="result__description"><time class="result__date" datetime="2025-11-20T09:00:00-03:00">20 Novembro 2025</time> Tribunal Pleno fixa regras de licitação.</p>
              </li>
              <li class="result__item">
                <p class="result__title"><a href="/jurisprudencia/acordao-60123-2024" class="result__title-link"><span class="result__title-text">Acórdão nº 60.123/2024 — Pregão e Licitação</span></a></p>
                <p class="result__description"><time class="result__date" datetime="2024-08-10T10:30:00-03:00">10 Agosto 2024</time> Decisão colegiada em licitação pública.</p>
              </li>
            </ul>
          </body></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      if (u.pathname === "/normas/resolucao-19794-2025.pdf") {
        return new Response(resolucaoPdf, { status: 200, headers: { "Content-Type": "application/pdf" } });
      }
      if (u.pathname === "/jurisprudencia/acordao-60123-2024") {
        return new Response(
          `<html><body><article><h1>Acórdão nº 60.123/2024</h1><time datetime="2024-08-10T10:30:00-03:00">10/08/2024</time><p>EMENTA: Licitação e pregão eletrônico no ORGAO_CONTRATANTE. VOTO: Regularidade com ressalvas e recomendação de planejamento prévio nas contratações públicas.</p></article></body></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    process.env.DOCGOV_TCE_PA_BASE_URL = `http://127.0.0.1:${server.port}`;
    const caseDir = join(makeTempDir("docgov-pa-case-"), "cases", "tce_pa");

    const sRes = await searchJuris({ caseDir, query: "licitação", courts: ["TCE-PA"], limit: 5 });
    expect(sRes.fileResult.court_diagnostics?.[0]?.status).toBe("ok");
    expect(sRes.fileResult.results.map((r) => r.id)).toContain("TCE-PA-RESOLUCAO-19794-2025");
    expect(sRes.fileResult.results.map((r) => r.id)).toContain("TCE-PA-ACORDAO-60123-2024");
    const resItem = sRes.fileResult.results.find((r) => r.id === "TCE-PA-RESOLUCAO-19794-2025");
    expect(resItem?.dataSessao).toBe("2025-11-20");
    // Notícia /comunicacao/noticias/ rebaixada para nao_classificado; Resolução + Acórdão promovidos
    expect(sRes.fileResult.tc_triage?.counts.nao_classificado).toBe(1);
    expect(sRes.fileResult.tc_triage?.counts.sumulas_prejulgados_consultas).toBe(1);
    expect(sRes.fileResult.tc_triage?.counts.plenario).toBe(1);

    const fPdf = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PA-RESOLUCAO-19794-2025" });
    expect(fPdf.fullMarkdown).toContain("RESOLUCAO 19794/2025 TCE-PA");

    const fHtml = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PA-ACORDAO-60123-2024" });
    expect(fHtml.fullMarkdown).toContain("Regularidade com ressalvas");

    // Guarda de host rejeita URL externa fora de tcepa.tc.br / baseUrl
    await expect(
      fetchJuris({ caseDir, acordaoIdOrUrl: "https://evil.example.org/fake.pdf", court: "TCE-PA" })
    ).rejects.toThrow(/\[ANTI_HALLUCINATION_BLOCK\]/);

    // Bloqueio F5 Shape (/TSPD/ sem conteúdo) -> degradação honesta LIVE_FAILED / [LIVE_UNAVAILABLE]
    blockWithTspd = true;
    const prov = defaultJurisdictionRegistry.get("TCE-PA")!;
    const deg = await prov.searchWithDiagnostic!("licitação", { force_live: true });
    expect(deg.diagnostic.status).toBe("error");
    expect(deg.diagnostic.source_mode).toBe("LIVE_FAILED");
    expect(deg.diagnostic.live_error).toContain("/TSPD/");
  });

  it("3. TCE-MG: reCAPTCHA não-fatal em live_degraded + POINTER <= 880B sem circuit_open, 503 isolado e fetch Detalhes + BaixarArquivoArq/fallback", async () => {
    const arqPdf = await makeRealPdfBytes(
      "INTEIRO TEOR TCE-MG 1119769: Consulta respondida pelo Tribunal Pleno sobre adesao a ata de registro de precos."
    );
    let buscaMode: "recaptcha" | "503" = "recaptcha";
    let arqMode: "pdf" | "slow" = "pdf";

    const server = startServer(async (req) => {
      const u = new URL(req.url);
      if (u.pathname === "/Home/Busca") {
        if (buscaMode === "503") return new Response("Service Unavailable", { status: 503 });
        return new Response(
          `<html><body><form><div class="g-recaptcha"></div><script>function VerificarCaptchaPreenchido(){}</script><p>Ocorreu um erro na validação do captcha.</p></form></body></html>`,
          { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      if (u.pathname === "/Home/Detalhes/1119769") {
        return new Response(
          `<html><body>
            <input id="Processo" value="1119769" />
            <input id="Relator" value="Conselheiro Relator MG" />
            <input id="Natureza" value="CONSULTA" />
            <input id="OrgaoDeliberativo" value="Tribunal Pleno" />
            <input id="DataSessao" value="18/09/2024" />
            <textarea id="Ementa">CONSULTA. LICITAÇÃO. ADESÃO A ATA DE REGISTRO DE PREÇOS NO ORGAO_CONTRATANTE.</textarea>
            <div id="Decisao">Vistos, relatados e discutidos estes autos, decide o Tribunal Pleno responder afirmativamente à consulta.</div>
            <button data-arquivos='["arq_1119769.pdf"]' onclick="RetornaInteiroTeorHtmlPdf('arq_1119769.pdf')">PDF</button>
          </body></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      if (u.pathname === "/Home/Detalhes/9999999") {
        return new Response(`<html><body><input id="Processo" value="" /><p>Processo não localizado.</p></body></html>`, {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
      }
      if (u.pathname === "/Home/BaixarArquivoArq") {
        if (arqMode === "slow") {
          await new Promise((r) => setTimeout(r, 900));
          return new Response("Timeout", { status: 504 });
        }
        return new Response(arqPdf, { status: 200, headers: { "Content-Type": "application/pdf" } });
      }
      return new Response("Not Found", { status: 404 });
    });

    process.env.DOCGOV_TCE_MG_BASE_URL = `http://127.0.0.1:${server.port}`;
    const caseDir = join(makeTempDir("docgov-mg-case-"), "cases", "tce_mg");

    // 3a. Search bloqueado por reCAPTCHA -> aviso não-fatal em live_degraded + scope_note SEM circuit_open
    const sRes = await searchJuris({ caseDir, query: "adesão ata registro preços", courts: ["TCE-MG"], limit: 3 });
    expect(sRes.fileResult.total_hits).toBe(0);
    expect(sRes.fileResult.court_diagnostics?.[0]?.status).toBe("ok");
    expect(sRes.fileResult.court_diagnostics?.[0]?.coverage_warning).toContain("search_blocked_recaptcha");
    expect(sRes.fileResult.tc_triage?.scope_note).toContain("reCAPTCHA");

    // 3b. Aviso não-fatal aparece em live_degraded e sobrevive à compactação extrema POINTER <= 880 B
    process.env.MCP_INLINE_MAX_BYTES = "1";
    const envPtr = await buildSearchJurisHybridEnvelope({
      fileResult: sRes.fileResult,
      mdPath: sRes.mdPath,
      mdContent: sRes.mdContent,
      baseDir: caseDir,
    });
    expect(envPtr.delivery_mode).toBe("POINTER");
    expect(Buffer.byteLength(envPtr.json, "utf8")).toBeLessThanOrEqual(1800);
    expect(envPtr.payload.live_degraded?.some((e) => e.includes("TCE-MG(search_blocked_recaptcha"))).toBe(true);
    expect(envPtr.payload.live_degraded?.some((e) => e.includes("circuit_open"))).toBe(false);

    // 3c. Imediatamente após search com reCAPTCHA -> fetch_juris("TCE-MG-1119769") opera em LIVE + BaixarArquivoArq PDF
    const f1 = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-MG-1119769" });
    expect(f1.court).toBe("TCE-MG");
    expect(f1.canonicalId).toContain("TCE-MG-1119769");
    expect(f1.slicedResult.layers.layer_1A_metadata.relator).toContain("Conselheiro Relator MG");
    expect(f1.fullMarkdown).toContain("INTEIRO TEOR TCE-MG 1119769");

    // 3d. 503 real no /Home/Busca abre apenas circuito de search (NÃO mascara como reCAPTCHA e NÃO bloqueia fetch)
    buscaMode = "503";
    const s503 = await searchJuris({ caseDir, query: "dispensa | pregão", courts: ["TCE-MG"], limit: 3, force_live: true });
    expect(s503.fileResult.court_diagnostics?.[0]?.status).toBe("error");
    expect(s503.fileResult.court_diagnostics?.[0]?.coverage_warning).toBeUndefined();

    // 3e. Fallback limpo para ficha Detalhes quando BaixarArquivoArq excede sub-budget (e circuito de fetch segue aberto=false)
    arqMode = "slow";
    process.env.DOCGOV_TCE_MG_ARQ_TIMEOUT_MS = "300";
    const fFallback = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-MG-1119769", force_live: true });
    expect(fFallback.canonicalId).toContain("TCE-MG-1119769");
    expect(fFallback.fullMarkdown).toContain("ADESÃO A ATA DE REGISTRO DE PREÇOS");

    // 3f. Processo inexistente (HTML sem <input id="Processo"> válido) -> [ANTI_HALLUCINATION_BLOCK]
    await expect(fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-MG-9999999", force_live: true })).rejects.toThrow(
      /\[ANTI_HALLUCINATION_BLOCK\]/
    );
  });
});
