import { describe, it, expect, afterEach } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { AguProvider } from "../../src/tools/juris/providers/agu_provider.ts";
import {
  extractBalancedJsonArray,
  normalizeAguIdOrAlias,
  parseAguOnsHtml,
  parseAguReferenciaisHtml,
  parseAguSisconVinculantesHtml,
  parseAguSumulasHtml,
} from "../../src/tools/juris/providers/agu_sources.ts";
import { buildJurisCacheFilePath } from "../../src/tools/juris/providers/juris_ttl_cache.ts";

async function makeMinimalPdfBytes(text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(text, { x: 40, y: 700, size: 12, font });
  return await doc.save();
}

describe("v1.7.8 MC-3 — AguProvider 4 Espécies Live, Cache Índice 24h & Hidratação Eager", () => {
  const dirs: string[] = [];
  const origCache = process.env.DOCGOV_JURIS_CACHE_DIR;
  const origAguBase = process.env.DOCGOV_AGU_BASE_URL;
  const origAguMock = process.env.DOCGOV_JURIS_AGU_URL;

  function makeTempCache(): string {
    const d = mkdtempSync(join(tmpdir(), "docgov-agu-live-"));
    dirs.push(d);
    process.env.DOCGOV_JURIS_CACHE_DIR = d;
    return d;
  }

  afterEach(() => {
    if (origCache === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
    else process.env.DOCGOV_JURIS_CACHE_DIR = origCache;
    if (origAguBase === undefined) delete process.env.DOCGOV_AGU_BASE_URL;
    else process.env.DOCGOV_AGU_BASE_URL = origAguBase;
    if (origAguMock === undefined) delete process.env.DOCGOV_JURIS_AGU_URL;
    else process.env.DOCGOV_JURIS_AGU_URL = origAguMock;
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("1. Normalização de IDs/aliases e extractBalancedJsonArray sem regex gulosa", () => {
    expect(normalizeAguIdOrAlias("ON AGU 50/2014").canonicalId).toBe("ON-AGU-050-2014");
    expect(normalizeAguIdOrAlias("ORIENTACAO-NORMATIVA-AGU-1").canonicalId).toBe("ON-AGU-001");
    expect(normalizeAguIdOrAlias("Súmula AGU nº 72").canonicalId).toBe("SUMULA-AGU-072");
    expect(normalizeAguIdOrAlias("JM - 12").canonicalId).toBe("PARECER-ART40-JM-12");
    expect(normalizeAguIdOrAlias("PARECER-ART40-GQ-145").species).toBe("PARECER_ART40");
    expect(normalizeAguIdOrAlias("PARECER-CNLCA-002-2023").species).toBe("PARECER_REFERENCIAL");

    const scriptHtml = `
      <script>
        var x = 1;
        arrDados = ordenarPorDoisCampos([{"id":"1","title":"JM - 12","ementa":"Texto com [colchetes] e \\"aspas\\" internas.","revogado":"0"}]);
        var trailing = [1, 2, 3];
      </script>
    `;
    const parsed = extractBalancedJsonArray(scriptHtml, /ordenarPorDoisCampos\s*\(/i);
    expect(parsed.length).toBe(1);
    expect(parsed[0].title).toBe("JM - 12");
    expect(parsed[0].ementa).toContain("[colchetes]");
  });

  it("2. Parsers HTML/JSON das 4 espécies AGU preservam revogado, referências e metadados reais", () => {
    const ons = parseAguOnsHtml(
      `<div class="on-card">
        <div class="on-titulo"><a href="https://www.in.gov.br/web/dou/-/on-1">Orientação Normativa 1/2009</a><span class="on-regime">Lei 14.133/2021</span></div>
        <div class="on-corpo"><p>A vigência de serviços contínuos não se adstringe ao exercício.</p></div>
        <div class="on-meta"><a href="resolveuid/abc123">Fundamentação</a></div>
      </div>`,
      "https://www.gov.br/agu/pt-br/composicao/cgu/cgu/onsagu"
    );
    expect(ons[0].id).toBe("ON-AGU-001-2009");
    expect(ons[0].rawPayload.fundamentacaoUrl).toBe(
      "https://www.gov.br/agu/pt-br/composicao/cgu/cgu/resolveuid/abc123"
    );

    const sumulas = parseAguSumulasHtml(`
      <p class="dou-paragraph"><strong>SÚMULA Nº 1, DE 27 DE JUNHO DE 1997</strong></p>
      <p class="dou-paragraph">Publicada no DOU, Seção 1, 30/06/1997</p>
      <p class="dou-paragraph">"Texto da súmula vigente."</p>
      <p class="dou-paragraph">REFERÊNCIAS: Decreto-lei 2.335.</p>
      <p class="dou-paragraph"><strong>SÚMULA Nº 2, DE 27 DE AGOSTO DE 1997</strong></p>
      <p class="dou-paragraph">(*) Revogada pelo Ato de 19 de julho de 2004.</p>
    `);
    expect(sumulas.length).toBe(2);
    expect(sumulas[0].id).toBe("SUMULA-AGU-001");
    expect(sumulas[0].rawPayload.revogado).toBe(false);
    expect(sumulas[1].id).toBe("SUMULA-AGU-002");
    expect(sumulas[1].rawPayload.revogado).toBe(true);

    const siscon = parseAguSisconVinculantesHtml(
      `arrDados = ordenarPorDoisCampos([{"id":"256","title":"JM - 12","ano_parecer":"2026","data_publicacao_dou":"2026-10-01","parecer_adotado":"PARECER 10/2026","assunto":"SERVIÇOS CONTÍNUOS","ementa":"Ementa Art 40.","orgao_autor":"CONSUNIAO","nome_agu":"AGU","nup":"00688.001/2026","revogado":"1"}]);`
    );
    expect(siscon[0].id).toBe("PARECER-ART40-JM-12");
    expect(siscon[0].rawPayload.revogado).toBe(true);

    const refs = parseAguReferenciaisHtml(
      `var dados = [{"id_referenciais":"1622","orgao":"AQUISIÇÕES","numero":"8","ano":"2026","parecer":"PARECER REFERENCIAL 008/2026","data":"2026-11-30","assunto":"TIC","observacao":"Ementa MJR serviços contínuos TIC."}];`
    );
    expect(refs[0].id).toBe("PARECER-REFERENCIAL-AQUISICOES-008-2026");
    expect(refs[0].tese).toContain("serviços contínuos TIC");
  });

  it("3. Live search 4 espécies + cache índice 24h (SISCON/Referenciais) + hidratação eager PDF (top-N + timeout gracioso) + fetch zero-roundtrip", async () => {
    const cacheDir = makeTempCache();
    const pdfBytes = await makeMinimalPdfBytes("FUNDAMENTACAO ON 50 SERVICOS CONTINUOS AGU");
    const counts = { ons: 0, sumula: 0, siscon: 0, ref: 0, pdfOk: 0, pdfSlow: 0 };

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/onsagu") {
          counts.ons++;
          const cards = [1, 2, 3, 4, 5, 6].map((n) => `
            <div class="on-card">
              <div class="on-titulo"><a href="https://www.in.gov.br/dou/${n}">Orientação Normativa ${n}/2024</a><span class="on-regime">Lei 14.133/2021</span></div>
              <div class="on-corpo"><p>Serviços contínuos prorrogação vigência item ${n}.</p></div>
              <div class="on-meta"><a href="${n === 2 ? "/pdf/slow" : `/pdf/on-${n}`}">Fundamentação</a></div>
            </div>
          `).join("\n");
          return new Response(cards, { headers: { "content-type": "text/html" } });
        }
        if (url.pathname === "/sumula") {
          counts.sumula++;
          return new Response(`
            <p class="dou-paragraph"><strong>SÚMULA Nº 72, DE 10 DE MAIO DE 2024</strong></p>
            <p class="dou-paragraph">Publicada no DOU, 11/05/2024</p>
            <p class="dou-paragraph">"Serviços contínuos e prorrogação excepcional no regime público."</p>
            <p class="dou-paragraph">REFERÊNCIAS: Lei 14.133/2021.</p>
          `, { headers: { "content-type": "text/html" } });
        }
        if (url.pathname === "/pareceresvinculantes") {
          counts.siscon++;
          return new Response(
            `<script>arrDados = ordenarPorDoisCampos([{"id":"10","title":"JM - 12","ano_parecer":"2026","data_publicacao_dou":"2026-05-01","parecer_adotado":"PARECER 12/2026","assunto":"Serviços contínuos","ementa":"Serviços contínuos vigência prorrogação parecer vinculante.","orgao_autor":"CONSUNIAO","revogado":"0"}]);</script>`,
            { headers: { "content-type": "text/html" } }
          );
        }
        if (url.pathname === "/referenciais") {
          counts.ref++;
          return new Response(
            `<script>var ref = [{"id_referenciais":"99","orgao":"AQUISIÇÕES","numero":"8","ano":"2026","parecer":"PARECER REFERENCIAL 008/2026","data":"2026-06-01","assunto":"Serviços contínuos","observacao":"MJR sobre serviços contínuos e prorrogação."}];</script>`,
            { headers: { "content-type": "text/html" } }
          );
        }
        if (url.pathname === "/pdf/slow") {
          counts.pdfSlow++;
          await Bun.sleep(2400);
          return new Response("late", { status: 200 });
        }
        if (url.pathname.startsWith("/pdf/on-")) {
          counts.pdfOk++;
          return new Response(pdfBytes, { headers: { "content-type": "application/pdf" } });
        }
        return new Response("Not Found", { status: 404 });
      },
    });

    try {
      process.env.DOCGOV_AGU_BASE_URL = `http://127.0.0.1:${server.port}`;
      const agu = new AguProvider();

      // 1a busca: preenche cache de índice (SISCON/Referenciais) e hidrata eager ONs (capped a 4, degradando slow PDF!)
      const r1 = await agu.searchWithDiagnostic("serviços contínuos prorrogação vigência", {
        limit: 10,
        client_sphere: "FEDERAL",
        client_regime: "DIREITO_PUBLICO",
      });
      expect(r1.diagnostic.status).toBe("ok");
      expect(r1.hits.length).toBeGreaterThanOrEqual(4);
      expect(r1.agu_triage).toBeDefined();
      expect(r1.agu_triage!.counts.vinculante_adm_federal).toBe(1);
      expect(r1.agu_triage!.counts.vinculante_juridico_agu).toBe(1);
      expect(r1.agu_triage!.counts.orientacao_consultiva).toBeGreaterThanOrEqual(2);
      expect(counts.siscon).toBe(1);
      expect(counts.ref).toBe(1);
      // Top-N cap de PDFs ON <= 4
      expect(counts.pdfOk + counts.pdfSlow).toBeLessThanOrEqual(4);

      // fetch_juris no mesmo turno para ON hidratada com PDF: zero ida ao portal!
      const onsBeforeFetch = counts.ons;
      const onFetched = await agu.fetch("ON-AGU-001-2024");
      expect(onFetched?.exists).toBe(true);
      expect(onFetched?.cache_hit).toBe(true);
      expect(counts.ons).toBe(onsBeforeFetch);
      expect(onFetched?.rawTextOrJson?.inteiroTeorTexto).toContain("FUNDAMENTACAO ON 50 SERVICOS CONTINUOS AGU");

      // fetch de ON cujo PDF expirou: degradou graciosamente e manteve texto base em cache
      const slowFetched = await agu.fetch("ON-AGU-002-2024");
      expect(slowFetched?.exists).toBe(true);
      expect(slowFetched?.rawTextOrJson?.enunciado).toContain("Serviços contínuos prorrogação");

      // 2a busca sem force_live reutiliza cache de índice (SISCON/Referenciais não são baixados de novo)
      await agu.searchWithDiagnostic("parecer vinculante serviços contínuos", { limit: 5 });
      expect(counts.siscon).toBe(1);
      expect(counts.ref).toBe(1);

      // force_live=true fura cache de índice e cache fetch
      await agu.searchWithDiagnostic("serviços contínuos", { limit: 3, force_live: true });
      expect(counts.siscon).toBe(2);
      expect(counts.ref).toBe(2);

      expect(buildJurisCacheFilePath("AGU", "index", "siscon_vinculantes").startsWith(join(cacheDir, "agu"))).toBe(true);
    } finally {
      server.stop(true);
    }
  }, 10000);
});
