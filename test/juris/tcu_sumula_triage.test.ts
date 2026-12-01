import { describe, it, expect, afterEach } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TcuProvider } from "../../src/tools/juris/providers/tcu_provider.ts";
import { defaultJurisdictionRegistry } from "../../src/tools/juris/provider_registry.ts";

describe("v1.7.8 MC-4 — TcuProvider Súmulas Live (/sumula/documento), Acórdãos & Triagem 5 Baldes", () => {
  const dirs: string[] = [];
  const origCache = process.env.DOCGOV_JURIS_CACHE_DIR;
  const origTcuBase = process.env.DOCGOV_TCU_BASE_URL;

  function makeTempCache(): string {
    const d = mkdtempSync(join(tmpdir(), "docgov-tcu-sumula-"));
    dirs.push(d);
    process.env.DOCGOV_JURIS_CACHE_DIR = d;
    return d;
  }

  afterEach(() => {
    if (origCache === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
    else process.env.DOCGOV_JURIS_CACHE_DIR = origCache;
    if (origTcuBase === undefined) delete process.env.DOCGOV_TCU_BASE_URL;
    else process.env.DOCGOV_TCU_BASE_URL = origTcuBase;
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("1. detectCourtFromRef reconhece SUMULA-TCU-NNN e SUMULA-EJURIS", () => {
    expect(defaultJurisdictionRegistry.detectCourtFromRef("SUMULA-TCU-289")).toBe("TCU");
    expect(defaultJurisdictionRegistry.detectCourtFromRef("SUMULA-TCU-072")).toBe("TCU");
    expect(defaultJurisdictionRegistry.detectCourtFromRef("SUMULA-EJURIS-1689")).toBe("TCU");
  });

  it("2. Busca paralela (/sumula/documento + /acordao-completo + /jurisprudencia-selecionada) preserva COLEGIADO, DATASESSAO, RELATOR, ENUNCIADO, VIGENTE e classifica 5 baldes", async () => {
    makeTempCache();
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/sumula/documento") {
          return Response.json({
            documentos: [
              {
                KEY: "SUMULA-EJURIS-1689",
                TITULO: "SÚMULA TCU 289: ",
                NUMERO: "289",
                ANOAPROVACAO: "2016",
                DATASESSAOFORMATADA: "24/02/2016",
                COLEGIADO: "Plenário",
                AUTORTESE: "JOSÉ MUCIO MONTEIRO",
                CABECALHO: "A exigência de índices contábeis em licitação deve ser justificada.",
                EXCERTO: "<p><b>Fundamento Legal:</b> Lei 8.666/1993.</p>",
                AREA: "<em>Licitação</em>",
                INDEXACAO: "Exigência, Justificativa, Súmula",
                VIGENTE: "true",
              },
              {
                KEY: "SUMULA-EJURIS-101",
                TITULO: "SÚMULA TCU 101: ",
                NUMERO: "101",
                ANOAPROVACAO: "1994",
                DATASESSAOFORMATADA: "10/05/1994",
                COLEGIADO: "Plenário",
                AUTORTESE: "MINISTRO ANTIGO",
                CABECALHO: "Enunciado antigo de licitação revogado.",
                VIGENTE: "false",
              },
            ],
          });
        }
        if (url.pathname === "/jurisprudencia-selecionada/documento") {
          return Response.json({
            documentos: [
              {
                KEY: "JURISPRUDENCIA-SELECIONADA-500",
                NUMACORDAO: "1234",
                ANOACORDAO: "2024",
                COLEGIADO: "Plenário",
                AUTORTESE: "MINISTRO PLENARIO",
                DATASESSAOFORMATADA: "15/05/2024",
                ENUNCIADO: "Orçamento sigiloso em licitação de TI.",
              },
            ],
          });
        }
        if (url.pathname === "/acordao-completo/documento") {
          return Response.json({
            documentos: [
              {
                KEY: "ACORDAO-COMPLETO-900",
                NUMACORDAO: "5026",
                ANOACORDAO: "2023",
                COLEGIADO: "2ª Câmara",
                RELATOR: "MINISTRO CAMARA",
                DATASESSAO: "12/09/2023",
                SUMARIO: "Licitação e exigência técnica na 2ª Câmara.",
              },
              {
                KEY: "ACORDAO-COMPLETO-999",
                NUMACORDAO: "777",
                ANOACORDAO: "2022",
                COLEGIADO: "Plenário",
                SUMARIO: "Pensão civil previdenciária de dependente.",
              },
            ],
          });
        }
        return new Response("Not Found", { status: 404 });
      },
    });

    try {
      process.env.DOCGOV_TCU_BASE_URL = `http://127.0.0.1:${server.port}`;
      const tcu = new TcuProvider();

      const res = await tcu.searchWithDiagnostic("licitação", {
        limit: 10,
        triage_mode: "compare",
      });
      expect(res.diagnostic.status).toBe("ok");
      expect(res.tcu_triage).toBeDefined();
      expect(res.tcu_triage!.counts.sumulas_plenario_paradigma).toBe(2);
      expect(res.tcu_triage!.counts.plenario).toBe(1);
      expect(res.tcu_triage!.counts.camaras).toBe(1);
      expect(res.tcu_triage!.counts.filtered_out).toBe(1);
      expect(res.tcu_triage!.raw_diff?.filtered_out_ids).toEqual(["Acórdão 777/2022-TCU-Plenário"]);

      const sum289 = res.hits.find((h) => h.id === "SUMULA-TCU-289");
      expect(sum289).toBeDefined();
      expect(sum289?.colegiado).toBe("Plenário");
      expect(sum289?.dataSessao).toBe("24/02/2016");
      expect(sum289?.relator).toBe("JOSÉ MUCIO MONTEIRO");
      expect(sum289?.tese).toContain("índices contábeis");
      expect(sum289?.indexacao).toContain("VIGENTE");

      const sum101 = res.hits.find((h) => h.id === "SUMULA-TCU-101");
      expect(sum101?.dispositivo).toContain("NÃO VIGENTE");
      expect(res.tcu_triage!.buckets.sumulas_plenario_paradigma.find((x) => x.id === "SUMULA-TCU-101")?.kind).toBe("SUMULA_NAO_VIGENTE");

      // Fetch direto de SUMULA-TCU-289 e SUMULA-EJURIS-1689
      const f1 = await tcu.fetch("SUMULA-TCU-289");
      expect(f1?.exists).toBe(true);
      expect(f1?.rawTextOrJson?.enunciado).toContain("índices contábeis");
      expect(f1?.rawTextOrJson?.voto).toContain("Lei 8.666/1993");
      expect(f1?.rawTextOrJson?.VIGENTE).toBe("true");

      const fMissing = await tcu.fetch("SUMULA-TCU-9999");
      expect(fMissing).toBeNull();
    } finally {
      server.stop(true);
    }
  });
});
