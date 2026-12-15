// ============================================================================
// Regressões Determinísticas Onda 4 (v1.7.17 · MC-2): P0.1–P0.4, P1.5–P1.7, P2.8
// docgov-engine — test/juris/v1717_wave4_hardening.test.ts
// ============================================================================

import { afterAll, afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { defaultJurisdictionRegistry, fetchJuris, searchJuris } from "../../src/tools/juris/index.ts";
import { TceSpProvider } from "../../src/tools/juris/providers/tce_sp_provider.ts";
import { ALL_STJ_ORGAO_SLUGS, DEFAULT_STJ_PUBLIC_ORGANS } from "../../src/tools/juris/providers/stj_sqlite_schema.ts";
import { closeAllStjStores, openStjStore } from "../../src/tools/juris/providers/stj_sqlite_store.ts";

async function makePdfBytes(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  lines.forEach((line, idx) => {
    page.drawText(line, { x: 40, y: 780 - idx * 18, size: 11, font });
  });
  return doc.save();
}

describe("Onda 4 Buffer (v1.7.17 · MC-2) — Regressões P0.1–P0.4, P1.5–P1.7 e P2.8", () => {
  const dirs: string[] = [];
  const servers: Array<ReturnType<typeof Bun.serve>> = [];
  const envKeys = [
    "DOCGOV_DISABLE_BG_SYNC",
    "DOCGOV_JURIS_CACHE_DIR",
    "DOCGOV_TCE_PR_BASE_URL",
    "DOCGOV_JURIS_TCE_PR_URL",
    "DOCGOV_TCE_PR_PDF_TIMEOUT_MS",
    "DOCGOV_TCE_SP_BASE_URL",
    "DOCGOV_JURIS_TCESP_URL",
    "DOCGOV_TCE_PA_BASE_URL",
    "DOCGOV_JURIS_TCE_PA_URL",
    "DOCGOV_TCE_MG_BASE_URL",
    "DOCGOV_JURIS_TCEMG_URL",
    "DOCGOV_TCM_PA_BASE_URL",
    "DOCGOV_JURIS_TCM_PA_URL",
    "DOCGOV_TCU_BASE_URL",
    "DOCGOV_JURIS_TCU_URL",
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

  function cleanup(): void {
    for (const s of servers.splice(0)) {
      try { s.stop(true); } catch {}
    }
    closeAllStjStores();
    defaultJurisdictionRegistry.resetAllCircuits();
    for (const k of envKeys) {
      if (prevEnv[k] === undefined) delete process.env[k];
      else process.env[k] = prevEnv[k];
    }
    for (const d of dirs.splice(0)) {
      if (existsSync(d)) rmSync(d, { recursive: true, force: true });
    }
  }

  beforeEach(() => {
    prevEnv = {};
    for (const k of envKeys) prevEnv[k] = process.env[k];
    process.env.DOCGOV_DISABLE_BG_SYNC = "1";
    process.env.DOCGOV_JURIS_CACHE_DIR = makeDir("docgov-v1717-cache-");
    for (const k of envKeys) {
      if (k.startsWith("DOCGOV_JURIS_") && k !== "DOCGOV_JURIS_CACHE_DIR") delete process.env[k];
    }
    defaultJurisdictionRegistry.resetAllCircuits();
  });

  afterEach(cleanup);
  afterAll(cleanup);

  it("P0.1+P0.2 TCE-PR: header com ':', Relator sem DETC, Visualizar dsResumo/dsTema/PDF, busca estrita e full-text triage", async () => {
    const pdfBytes = await makePdfBytes([
      "ACORDAO 1722/2026 TRIBUNAL PLENO",
      "Processo 554433/25. Relator: Cons. Relator Pr.",
      "ACORDAM os membros do Tribunal Pleno julgar regular o edital de ORGAO_CONTRATANTE.",
    ]);
    let failPdf = false;
    let forceDivergentBuscar = false;

    const server = startServer(async (req) => {
      const u = new URL(req.url);
      if (u.pathname === "/Pesquisa/PesquisaAcordaos/Buscar" && req.method === "POST") {
        const body = new URLSearchParams(await req.text());
        if (forceDivergentBuscar) {
          return new Response(
            `<div class="conteudo-acordao"><span class="blue-info"><a id="detalhesAcordao_777" href="/Pesquisa/Visualizar/acordao/777">Acórdão: 9999/2026 - Tribunal Pleno</a></span><a class="modalShow" data-content="Ementa divergente"></a></div>`
          );
        }
        if (body.get("TermoLivre")?.includes("termo_pdf_apenas") && body.get("IdCampoPesquisa") === "EMENTA") {
          return new Response("<div>Sem resultados na ementa</div>");
        }
        return new Response(
          `<div class="conteudo-acordao">
            <span class="blue-info"><a id="detalhesAcordao_5010" href="/Pesquisa/Visualizar/acordao/5010">Acórdão: 1722/2026 - Tribunal Pleno - Processo: 554433/25 - Data da Sessão: 10/03/2026</a></span>
            <a class="modalShow" data-content="Ementa sobre pregão e qualificação, aplicando o Prejulgado nº 6 e o Acórdão nº 99/2020. Rel. Cons. Relator Pr, julgado em 10/03/2026 DETC)">Ver</a>
          </div>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      if (u.pathname === "/Pesquisa/Visualizar/acordao/5010") {
        return new Response(
          `<html><body>
            <h1>Acórdão: 1722/2026 - Tribunal Pleno</h1>
            <div id="divRelator">Relator: Cons. Relator Pr</div>
            <p>Processo: 554433/25 | Data da Sessão: 10/03/2026</p>
            <button>Copiar Ementa</button>
            <textarea id="dsResumo">Exigência de atestado compatível com o objeto licitado em ORGAO_CONTRATANTE.</textarea>
            <textarea id="dsTema">Licitações e Contratos — Qualificação Técnica</textarea>
            <a class="btnUrlPDF" data-url="/arquivos/1722_2026.pdf">PDF</a>
          </body></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      if (u.pathname === "/arquivos/1722_2026.pdf") {
        if (failPdf) return new Response("Erro PDF", { status: 500 });
        return new Response(pdfBytes, { headers: { "Content-Type": "application/pdf" } });
      }
      return new Response("Not Found", { status: 404 });
    });

    process.env.DOCGOV_TCE_PR_BASE_URL = `http://127.0.0.1:${server.port}`;
    const caseDir = join(makeDir("docgov-pr-1717-"), "cases", "pr");

    const s1 = await searchJuris({ caseDir, query: "termo_pdf_apenas", courts: ["TCE-PR"], limit: 5 });
    expect(s1.fileResult.results[0]?.id).toBe("TCE-PR-ACORDAO-1722-2026");
    expect(s1.fileResult.results[0]?.relator).toBe("Cons. Relator Pr");
    expect(s1.fileResult.tc_triage?.counts.filtered_out).toBe(0);
    expect(s1.fileResult.tc_triage?.counts.plenario).toBe(1);

    const fPdf = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ACORDAO-1722-2026" });
    expect(fPdf.slicedResult.layers.layer_1A_metadata.relator).toBe("Cons. Relator Pr");
    expect(fPdf.fullMarkdown).toContain("ACORDAM os membros do Tribunal Pleno");
    expect(fPdf.fullMarkdown).not.toContain("Copiar Ementa");

    failPdf = true;
    const fFb = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ACORDAO-1722-2026", force_live: true });
    expect(fFb.dossieMarkdown).toContain("Qualificação Técnica");
    expect(fFb.dossieMarkdown).not.toContain("Copiar Ementa");

    process.env.DOCGOV_JURIS_CACHE_DIR = makeDir("docgov-pr-cold-");
    forceDivergentBuscar = true;
    await expect(fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-PR-ACORDAO-1722-2026" })).rejects.toThrow(
      /\[ANTI_HALLUCINATION_BLOCK\]/
    );
  });

  it("P0.3+P1.6 TCE-SP: tipoDocumento exclui Boletim, retorna TC + Súmula, cache TTL payload e Súmula sem Ministro/repetição", async () => {
    expect(new TceSpProvider().getTimeoutConfig().searchTimeoutMs).toBeGreaterThanOrEqual(14_000);
    const sumPdf = await makePdfBytes([
      "SUMULA N 30 DO TCE-SP: Em procedimento licitatorio nao se admite exigencia desproporcional.",
    ]);
    let failSumPdf = false;
    const seenUrls: string[] = [];

    const server = startServer((req) => {
      const u = new URL(req.url);
      if (u.pathname === "/jurisprudencia/pesquisar") {
        seenUrls.push(u.search);
        const tipos = u.searchParams.getAll("tipoDocumento");
        if (tipos.includes("1000")) {
          return new Response(
            `<p>Foram encontrados 1 registros.</p><table>
              <tr class="borda-superior"><td class="small"><a href="/sites/default/files/sumulas/SUMULA%2030.pdf">Súmula</a></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
              <tr><td colspan="8"><ul class="trechos-documento"><li>SÚMULA Nº 30 - Em procedimento licitatório para pregão, exige-se qualificação técnica pertinente.</li></ul></td></tr>
            </table>`,
            { headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        }
        return new Response(
          `<p>Foram encontrados 2 registros.</p><table>
            <tr class="borda-superior"><td class="small">Boletim de Jurisprudência</td><td><a href="exibir?proc=9999/999/99&offset=0">Boletim</a></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
            <tr class="borda-superior"><td class="small"><a href="exibir?proc=8718/989/22&offset=0">Acórdão</a></td><td><a href="exibir?proc=8718/989/22&offset=0">8718/989/22</a></td><td>12/04/2024</td><td>ORGAO_A</td><td>ORGAO_B</td><td>Licitação</td><td>Pregão</td><td>2024</td></tr>
            <tr><td colspan="8"><ul class="trechos-documento"><li>Tribunal Pleno: qualificação técnica em pregão eletrônico.</li></ul></td></tr>
          </table>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      if (u.pathname.includes("SUMULA") && u.pathname.includes("30.pdf")) {
        if (failSumPdf) {
          return new Response("%PDF-1.4\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Root 99 0 R >>\nstartxref\n9999\n%%EOF", {
            status: 200,
            headers: { "Content-Type": "application/pdf" },
          });
        }
        return new Response(sumPdf, { headers: { "Content-Type": "application/pdf" } });
      }
      return new Response("Not Found", { status: 404 });
    });

    process.env.DOCGOV_TCE_SP_BASE_URL = `http://127.0.0.1:${server.port}`;
    const caseDir = join(makeDir("docgov-sp-1717-"), "cases", "sp");

    const sRes = await searchJuris({ caseDir, query: "pregão qualificação técnica", courts: ["TCE-SP"], limit: 5 });
    expect(seenUrls.some((q) => q.includes("tipoDocumento=3") && q.includes("tipoDocumento=7"))).toBe(true);
    expect(seenUrls.some((q) => q.includes("tipoDocumento=1000"))).toBe(true);
    const ids = sRes.fileResult.results.map((r) => r.id);
    expect(ids).toContain("SUMULA-TCESP-30");
    expect(ids).toContain("TCE-SP-TC-8718-989-22");
    expect(ids).not.toContain("TCE-SP-TC-9999-999-99");

    const fSum = await fetchJuris({ caseDir, acordaoIdOrUrl: "SUMULA-TCESP-30" });
    expect(fSum.canonicalId).toBe("SUMULA-TCE-SP-30");
    expect(fSum.slicedResult.layers.layer_1A_metadata.relator).toBe("Tribunal Pleno (Súmula)");
    expect(fSum.slicedResult.layers.layer_4A_ratio_decidendi).toBe("");
    expect(fSum.slicedResult.layers.layer_5A_operative_commands).toEqual(["Enunciado normativo consolidado na Camada 2B."]);

    // Cache TTL 24h fallback lê payload.trecho quando extração PDF falha
    failSumPdf = true;
    const fDegraded = await fetchJuris({ caseDir, acordaoIdOrUrl: "SUMULA-TCESP-30", force_live: true });
    expect(fDegraded.dossieMarkdown).toContain("qualificação técnica pertinente");
  });

  it("P0.4 TCE-PA: cache TTL .payload sem rebusca, relator sem falso match em 'administrativas' e canonical_id sem duplicação", async () => {
    let pesquisaCalls = 0;
    const server = startServer((req) => {
      const u = new URL(req.url);
      if (u.pathname === "/pesquisa") {
        pesquisaCalls++;
        return new Response(
          `<ul id="search-result-list"><li class="result__item">
            <p class="result__title"><a href="/normas/portaria-normativa-10" class="result__title-link"><span class="result__title-text">Portaria Normativa 10/2025 — Licitações</span></a></p>
            <p class="result__description"><time class="result__date" datetime="2025-05-10">10/05/2025</time> Diretrizes sobre licitação pública.</p>
          </li></ul>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      if (u.pathname === "/normas/portaria-normativa-10") {
        return new Response(
          `<article><h1>Portaria Normativa 10/2025</h1><p>Dispõe sobre medidas administrativas e gestão de licitações públicas no âmbito do ORGAO_CONTRATANTE com controle interno.</p></article>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    process.env.DOCGOV_TCE_PA_BASE_URL = `http://127.0.0.1:${server.port}`;
    const caseDir = join(makeDir("docgov-pa-1717-"), "cases", "pa");
    const sRes = await searchJuris({ caseDir, query: "licitação", courts: ["TCE-PA"], limit: 5 });
    const docId = sRes.fileResult.results[0]!.id;
    expect(docId.startsWith("TCE-PA-DOC-")).toBe(true);

    const callsBeforeFetch = pesquisaCalls;
    const fRes = await fetchJuris({ caseDir, acordaoIdOrUrl: docId });
    expect(pesquisaCalls).toBe(callsBeforeFetch);
    expect(fRes.slicedResult.layers.layer_1A_metadata.relator).toBe("NAO_INFORMADO");
    expect(fRes.canonicalId).not.toContain("TCE-PA-TCE-PA");
    expect(fRes.canonicalId.startsWith("TCE-PA-DOC-")).toBe(true);
  });

  it("P1.5 TCE-MG: promove Procedência, data, Ementa, Dispositivo e Quórum do PDF quando HTML traz placeholder", async () => {
    const mgPdf = await makePdfBytes([
      "Procedencia: ORGAO_CONTRATANTE",
      "TRIBUNAL PLENO - 5/3/2025",
      "Ementa sobre exigencia de atestado em pregao eletronico para servicos continuos.",
      "PARECER previo pela regularidade com ressalva das contas examinadas.",
      "Votaram, nos termos acima, os Conselheiros presentes por unanimidade.",
    ]);
    const server = startServer((req) => {
      const u = new URL(req.url);
      if (u.pathname === "/Home/Detalhes/1122334") {
        return new Response(
          `<input id="Processo" value="1122334" /><input id="Relator" value="Conselheiro MG" />
           <input id="Natureza" value="Representação" /><label>Ementa:</label><div>TCJURIS - EMENTA SEM FORMATAÇÃO</div>
           <a href="/Home/BaixarArquivoArq?arquivo=doc1122334.pdf">Inteiro Teor</a>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      if (u.pathname === "/Home/BaixarArquivoArq") {
        return new Response(mgPdf, { headers: { "Content-Type": "application/pdf" } });
      }
      return new Response("Not Found", { status: 404 });
    });

    process.env.DOCGOV_TCE_MG_BASE_URL = `http://127.0.0.1:${server.port}`;
    const caseDir = join(makeDir("docgov-mg-1717-"), "cases", "mg");
    const fMg = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCE-MG-1122334" });
    expect(fMg.slicedResult.layers.layer_1A_metadata.dataSessao).toBe("2025-03-05");
    expect(fMg.slicedResult.layers.layer_1B_entity_regime.entidade).toBe("ORGAO_CONTRATANTE");
    expect(fMg.slicedResult.layers.layer_2B_enunciado_tese).toContain("exigencia de atestado");
    expect(fMg.slicedResult.layers.layer_2B_enunciado_tese).not.toContain("SEM FORMATAÇÃO");
    expect(fMg.slicedResult.layers.layer_5A_operative_commands.join(" ")).toContain("PARECER");
    expect(fMg.slicedResult.layers.layer_6A_closing_quorum.quorum.toLowerCase()).toContain("unanimidade");
  });

  it("P1.7 TCM-PA: extrai numero/ano reais de RESOLUCAO-11-2025 mantendo WP-26332 em processo", async () => {
    const server = startServer((req) => {
      const u = new URL(req.url);
      if (u.pathname === "/wp-json/wp/v2/legislacao-e-atos") {
        return Response.json([
          {
            id: 26332,
            date: "2025-06-15T10:00:00",
            link: "https://www.tcmpa.tc.br/legislacao-e-atos/resolucao-11-2025/",
            title: { rendered: "Resolu&ccedil;&atilde;o n&#186; 11/2025 &#8211; Governan&ccedil;a em Licita&ccedil;&otilde;es" },
            content: { rendered: "<p>Dispõe sobre procedimentos de pregão eletrônico municipal.</p>" },
          },
        ]);
      }
      if (u.pathname === "/wp-json/wp/v2/posts") return Response.json([]);
      return new Response("Not Found", { status: 404 });
    });

    process.env.DOCGOV_TCM_PA_BASE_URL = `http://127.0.0.1:${server.port}`;
    const caseDir = join(makeDir("docgov-tcmpa-1717-"), "cases", "tcmpa");
    const sRes = await searchJuris({ caseDir, query: "licitações", courts: ["TCM-PA"], limit: 5 });
    expect(sRes.fileResult.results[0]?.numero).toBe("11");
    expect(sRes.fileResult.results[0]?.ano).toBe(2025);
    expect(sRes.fileResult.results[0]?.processo).toBe("WP-26332");

    const fRes = await fetchJuris({ caseDir, acordaoIdOrUrl: "TCM-PA-RESOLUCAO-11-2025" });
    expect(fRes.slicedResult.layers.layer_1A_metadata.numero).toBe("11");
    expect(fRes.slicedResult.layers.layer_1A_metadata.ano).toBe(2025);
    expect(fRes.slicedResult.layers.layer_1A_metadata.processo).toBe("WP-26332");
    expect(fRes.canonicalId).toBe("RESOLUCAO-TCM-PA-11-2025-TRIBUNAL_PLENO");
  });

  it("P2.8 TCU + STJ: DATASESSAO normalizada para YYYY-MM-DD e mensagem STJ com corpus padrão COMPLETE", async () => {
    const server = startServer((req) => {
      const u = new URL(req.url);
      if (u.pathname === "/acordao-completo/documento") {
        return Response.json({
          documentos: [{
            KEY: "ACORDAO-COMPLETO-999111",
            NUMACORDAO: "1500",
            ANOACORDAO: "2025",
            COLEGIADO: "Plenário",
            RELATOR: "Ministro TCU",
            DATASESSAO: "05/03/2025",
            ENUNCIADO: "Orçamento sigiloso em licitação.",
            ACORDAO: "ACORDAM os Ministros do TCU.",
          }],
        });
      }
      return Response.json({ documentos: [] });
    });
    process.env.DOCGOV_TCU_BASE_URL = `http://127.0.0.1:${server.port}`;
    const caseDir = join(makeDir("docgov-tcu-1717-"), "cases", "tcu");
    const sTcu = await searchJuris({ caseDir, query: "orçamento sigiloso", courts: ["TCU"], limit: 3 });
    expect(sTcu.fileResult.results[0]?.dataSessao).toBe("2025-03-05");
    const fTcu = await fetchJuris({ caseDir, acordaoIdOrUrl: "Acórdão 1500/2025-TCU-Plenário" });
    expect(fTcu.slicedResult.layers.layer_1A_metadata.dataSessao).toBe("2025-03-05");

    // STJ corpus padrão COMPLETE + 4ª Turma PENDING
    const store = openStjStore();
    store.upsertCheckpoint({ resource_key: "phase:p1:precedentes-qualificados", dataset: "precedentes-qualificados", resource_id: "p1", status: "DONE", row_count: 1 });
    for (const slug of DEFAULT_STJ_PUBLIC_ORGANS) {
      store.upsertCheckpoint({ resource_key: `phase:p2:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
      store.upsertCheckpoint({ resource_key: `phase:p3:${slug}`, dataset: slug, resource_id: slug, status: "DONE", row_count: 1 });
    }
    expect(ALL_STJ_ORGAO_SLUGS.length).toBe(10);
    await expect(
      fetchJuris({ caseDir, acordaoIdOrUrl: "STJ-REsp-2268728", colegiado: "4ª Turma" })
    ).rejects.toThrow(/corpus padrão COMPLETE; órgão secundário PENDING/);
  });
});
