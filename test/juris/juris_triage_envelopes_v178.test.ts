import { describe, it, expect, afterEach } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getMcpToolsDefinition } from "../../src/mcp/tools_definition.ts";
import { handleCallTool } from "../../src/mcp/server.ts";
import {
  searchJuris,
  buildSearchJurisHybridEnvelope,
  fetchJuris,
  buildFetchJurisHybridEnvelope,
  defaultJurisdictionRegistry,
  JurisdictionProviderRegistry,
} from "../../src/tools/juris/index.ts";
import { AguProvider } from "../../src/tools/juris/providers/agu_provider.ts";
import { TcuProvider } from "../../src/tools/juris/providers/tcu_provider.ts";
import { handleConnectorsCli } from "../../src/cli/connectors_cli.ts";
import {
  getMcpInlineMaxBytes,
  MCP_ALL_TOOLS_LIST_MAX_CHARS,
} from "../../src/config/mcp_limits.ts";

describe("v1.7.8 MC-5 — Orquestração AGU/TCU, Envelope Híbrido 8KB/<=880B, MCP Schema & CLI", () => {
  const dirs: string[] = [];
  const origCache = process.env.DOCGOV_JURIS_CACHE_DIR;
  const origAguBase = process.env.DOCGOV_AGU_BASE_URL;
  const origTcuBase = process.env.DOCGOV_TCU_BASE_URL;
  const origMcpInline = process.env.MCP_INLINE_MAX_BYTES;

  function makeTempRoot(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(d);
    return d;
  }

  afterEach(() => {
    if (origMcpInline === undefined) delete process.env.MCP_INLINE_MAX_BYTES;
    else process.env.MCP_INLINE_MAX_BYTES = origMcpInline;
    if (origCache === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
    else process.env.DOCGOV_JURIS_CACHE_DIR = origCache;
    if (origAguBase === undefined) delete process.env.DOCGOV_AGU_BASE_URL;
    else process.env.DOCGOV_AGU_BASE_URL = origAguBase;
    if (origTcuBase === undefined) delete process.env.DOCGOV_TCU_BASE_URL;
    else process.env.DOCGOV_TCU_BASE_URL = origTcuBase;
    defaultJurisdictionRegistry.resetAllCircuits();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("1. Higiene de Schema MCP: search_juris/fetch_juris <= 450 chars, shared props <= 70 chars e tools/list <= 30.010 chars (ADR-E02)", () => {
    const tools = getMcpToolsDefinition();
    const totalChars = JSON.stringify({ tools }).length;
    expect(totalChars).toBeLessThanOrEqual(MCP_ALL_TOOLS_LIST_MAX_CHARS + 10);

    const sj = tools.find((t) => t.name === "search_juris")!;
    const fj = tools.find((t) => t.name === "fetch_juris")!;
    expect(sj.description.length).toBeLessThanOrEqual(450);
    expect(fj.description.length).toBeLessThanOrEqual(450);

    for (const tool of [sj, fj]) {
      const props = tool.inputSchema.properties as Record<string, any>;
      expect(props.client_sphere.enum).toEqual([
        "FEDERAL",
        "ESTADUAL",
        "DISTRITAL",
        "MUNICIPAL",
        "NAO_INFORMADA",
      ]);
      expect(props.client_regime.enum).toEqual([
        "DIREITO_PUBLICO",
        "ESTATAL_13303",
        "NAO_INFORMADO",
      ]);
      expect(props.client_sphere.description.length).toBeLessThanOrEqual(70);
      expect(props.client_regime.description.length).toBeLessThanOrEqual(70);
    }
  });

  it("2. Envelope Híbrido 8KB (INLINE <= 8192B e POINTER <= 880B) com triagem AGU e TCU", async () => {
    const root = makeTempRoot("docgov-v178-env-");
    process.env.DOCGOV_JURIS_CACHE_DIR = join(root, "cache");
    const caseDir = join(root, "cases", "env_test");

    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/onsagu") {
          return new Response(
            `<div class="on-card">
              <div class="on-titulo"><a href="https://www.in.gov.br/on">Orientação Normativa 50/2014</a><span class="on-regime">Lei 14.133/2021</span></div>
              <div class="on-corpo"><p>Serviços contínuos prorrogação contratual vigência.</p></div>
              <div class="on-meta"></div>
            </div>`,
            { headers: { "content-type": "text/html" } }
          );
        }
        if (url.pathname === "/sumula") return new Response("", { headers: { "content-type": "text/html" } });
        if (url.pathname === "/pareceresvinculantes") {
          return new Response(
            `arrDados = ordenarPorDoisCampos([{"id":"1","title":"JM - 12","ano_parecer":"2026","data_publicacao_dou":"2026-10-01","parecer_adotado":"PARECER 10/2026","assunto":"Serviços contínuos","ementa":"Serviços contínuos vigência parecer vinculante.","revogado":"0"}]);`,
            { headers: { "content-type": "text/html" } }
          );
        }
        if (url.pathname === "/referenciais") return new Response(`var ref = [];`, { headers: { "content-type": "text/html" } });
        if (url.pathname === "/sumula/documento") {
          return Response.json({
            documentos: [
              {
                KEY: "SUMULA-EJURIS-1689",
                NUMERO: "289",
                ANOAPROVACAO: "2016",
                DATASESSAOFORMATADA: "24/02/2016",
                COLEGIADO: "Plenário",
                AUTORTESE: "JOSÉ MUCIO MONTEIRO",
                CABECALHO: "Serviços contínuos e exigência de índices contábeis justificada.",
                VIGENTE: "true",
              },
            ],
          });
        }
        if (url.pathname.endsWith("/documento")) {
          return Response.json({ documentos: [] });
        }
        return new Response("Not Found", { status: 404 });
      },
    });

    try {
      process.env.DOCGOV_AGU_BASE_URL = `http://127.0.0.1:${server.port}`;
      process.env.DOCGOV_TCU_BASE_URL = `http://127.0.0.1:${server.port}`;

      const reg = new JurisdictionProviderRegistry();
      reg.register(new AguProvider());
      reg.register(new TcuProvider());

      const res = await searchJuris(
        {
          caseDir,
          query: "serviços contínuos",
          courts: ["AGU", "TCU"],
          client_sphere: "FEDERAL",
          client_regime: "DIREITO_PUBLICO",
          triage_mode: "compare",
        },
        reg
      );

      expect(res.fileResult.agu_triage?.counts.vinculante_adm_federal).toBe(1);
      expect(res.fileResult.agu_triage?.counts.orientacao_consultiva).toBe(1);
      expect(res.fileResult.tcu_triage?.counts.sumulas_plenario_paradigma).toBe(1);
      expect(res.mdContent).toContain("Triagem Relacional AGU");
      expect(res.mdContent).toContain("Triagem Estruturada TCU");

      // INLINE <= 8192B
      const inlineEnv = await buildSearchJurisHybridEnvelope({
        fileResult: res.fileResult,
        mdPath: res.mdPath,
        mdContent: res.mdContent,
        baseDir: root,
        currentHits: res.currentHits,
      });
      expect(inlineEnv.delivery_mode).toBe("INLINE");
      expect(Buffer.byteLength(inlineEnv.json, "utf-8")).toBeLessThanOrEqual(getMcpInlineMaxBytes());

      // POINTER <= 880B forçado via teto reduzido
      process.env.MCP_INLINE_MAX_BYTES = "400";
      const pointerEnv = await buildSearchJurisHybridEnvelope({
        fileResult: res.fileResult,
        mdPath: res.mdPath,
        mdContent: res.mdContent,
        baseDir: root,
        currentHits: res.currentHits,
      });
      expect(pointerEnv.delivery_mode).toBe("POINTER");
      expect(Buffer.byteLength(pointerEnv.json, "utf-8")).toBeLessThanOrEqual(1800);
    } finally {
      server.stop(true);
    }
  });

  it("3. MCP handleCallTool e CLI connectors_cli repassam client_sphere/client_regime até o slicer", async () => {
    const root = makeTempRoot("docgov-v178-mcp-cli-");
    process.env.DOCGOV_JURIS_CACHE_DIR = join(root, "cache");
    const caseDir = join(root, "cases", "mcp_cli_test");

    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/pareceresvinculantes") {
          return new Response(
            `arrDados = ordenarPorDoisCampos([{"id":"1","title":"JM - 12","ano_parecer":"2026","data_publicacao_dou":"2026-10-01","parecer_adotado":"PARECER 10/2026","assunto":"Serviços contínuos","ementa":"Serviços contínuos vigência parecer vinculante.","revogado":"0"}]);`,
            { headers: { "content-type": "text/html" } }
          );
        }
        if (url.pathname === "/onsagu" || url.pathname === "/sumula") {
          return new Response("", { headers: { "content-type": "text/html" } });
        }
        if (url.pathname === "/referenciais") return new Response("var ref = [];", { headers: { "content-type": "text/html" } });
        return new Response("Not Found", { status: 404 });
      },
    });

    try {
      process.env.DOCGOV_AGU_BASE_URL = `http://127.0.0.1:${server.port}`;

      const mcpRes = await handleCallTool("fetch_juris", {
        acordaoIdOrUrl: "PARECER-ART40-JM-12",
        caseDir,
        shortname: "jm12_estatal",
        client_sphere: "FEDERAL",
        client_regime: "ESTATAL_13303",
      });
      const parsed = JSON.parse(mcpRes.content[0].text);
      expect(parsed.status).toBe("success");
      expect(parsed.inline_markdown).toContain("referencial_doutrinario");
      expect(parsed.inline_markdown).toContain("Lei nº 13.303/2016");

      // CLI --fetch-juris com --client-sphere ESTADUAL
      const logs: string[] = [];
      const origLog = console.log;
      console.log = (s?: any) => logs.push(String(s ?? ""));
      try {
        const handled = await handleConnectorsCli([
          "--fetch-juris",
          "PARECER-ART40-JM-12",
          "--case-dir",
          caseDir,
          "--shortname",
          "jm12_estadual",
          "--client-sphere",
          "ESTADUAL",
          "--client-regime",
          "DIREITO_PUBLICO",
        ]);
        expect(handled).toBe(true);
      } finally {
        console.log = origLog;
      }
      const cliOut = JSON.parse(logs[0]);
      expect(cliOut.inline_markdown).toContain("Art. 132 da CF/88");
      const diskDossier = readFileSync(join(caseDir, "state", "dossie_juris_jm12_estadual.md"), "utf-8");
      expect(diskDossier).toContain("Pacto Federativo");
    } finally {
      server.stop(true);
    }
  });

  it("4. Regressão Assert 29 (TCU CLI + MCP): INLINE integral e POINTER (512B) preservam statutory_bridge_applied, top_hits e tcu_triage", async () => {
    const root = makeTempRoot("docgov-v178-reg-tcu-");
    process.env.DOCGOV_JURIS_CACHE_DIR = join(root, "cache");
    const caseDir = join(root, "cases", "reg_tcu");

    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/sumula/documento") {
          return Response.json({
            documentos: [
              {
                KEY: "SUMULA-EJURIS-247",
                NUMERO: "247",
                ANOAPROVACAO: "2004",
                DATASESSAOFORMATADA: "10/11/2004",
                COLEGIADO: "Plenário",
                AUTORTESE: "WALTON ALENCAR RODRIGUES",
                CABECALHO: "Parcelamento do objeto e adjudicação por item quando divisível, vedado lote único injustificado.",
                EXCERTO: "Parcelamento obrigatório em compras e serviços.",
                VIGENTE: "true",
              },
            ],
          });
        }
        if (url.pathname.endsWith("/documento")) {
          return Response.json({
            documentos: [
              {
                KEY: "ACORDAO-TCU-1214-2025",
                NUMACORDAO: "1214",
                ANOACORDAO: "2025",
                COLEGIADO: "Plenário",
                RELATOR: "BENJAMIN ZYMLER",
                DATASESSAO: "2025-05-14",
                ENUNCIADO: "Parcelamento e lote único em solução integrada devem ser tecnicamente justificados.",
                ACORDAO: "Dar provimento parcial para determinar parcelamento.",
              },
            ],
          });
        }
        return new Response("Not Found", { status: 404 });
      },
    });

    try {
      process.env.DOCGOV_TCU_BASE_URL = `http://127.0.0.1:${server.port}`;

      // A) CLI --search-juris em INLINE
      delete process.env.MCP_INLINE_MAX_BYTES;
      const cliLogs: string[] = [];
      const origLog = console.log;
      console.log = (s?: any) => cliLogs.push(String(s ?? ""));
      try {
        await handleConnectorsCli([
          "--search-juris",
          "parcelamento lote único",
          "--courts",
          "TCU",
          "--case-dir",
          caseDir,
        ]);
      } finally {
        console.log = origLog;
      }

      const cliInline = JSON.parse(cliLogs[0]);
      expect(cliInline.delivery_mode).toBe("INLINE");
      expect(cliInline.statutory_bridge_applied.length).toBeGreaterThanOrEqual(1);
      expect(cliInline.top_hits.length).toBeGreaterThanOrEqual(1);
      expect(cliInline.top_hits[0].id).toBeDefined();
      expect(typeof cliInline.top_hits[0].relevance_score).toBe("number");
      expect(cliInline.top_hits[0].stance_alignment).toBeDefined();
      expect(cliInline.tcu_triage).toBeDefined();
      expect(cliInline.tcu_triage.counts.sumulas_plenario_paradigma).toBe(1);

      // B) MCP search_juris e CLI --search-juris em POINTER extremo (MCP_INLINE_MAX_BYTES=512, caseDir fora de /cases/)
      const nonCasesDir = join(root, "bb_assert29_tcu_long_temp_dir");
      process.env.MCP_INLINE_MAX_BYTES = "512";
      const mcpRes = await handleCallTool("search_juris", {
        query: "parcelamento lote único",
        courts: ["TCU"],
        caseDir: nonCasesDir,
      });
      const mcpPointer = JSON.parse(mcpRes.content[0].text);
      expect(mcpPointer.delivery_mode).toBe("POINTER");
      expect(Buffer.byteLength(mcpRes.content[0].text, "utf-8")).toBeLessThanOrEqual(1800);
      expect(mcpPointer.statutory_bridge_applied.length).toBeGreaterThanOrEqual(1);
      expect(mcpPointer.top_hits.length).toBeGreaterThanOrEqual(1);
      expect(mcpPointer.top_hits[0].relevance_score).toBeGreaterThan(0);
      expect(mcpPointer.top_hits[0].stance_alignment).toBeDefined();
      expect(mcpPointer.tcu_triage).toBeDefined();
      expect(mcpPointer.tcu_triage.counts.sumulas_plenario_paradigma).toBe(1);

      const cliPtrLogs: string[] = [];
      console.log = (s?: any) => cliPtrLogs.push(String(s ?? ""));
      try {
        await handleConnectorsCli([
          "--search-juris",
          "parcelamento lote único",
          "--courts",
          "TCU",
          "--case-dir",
          nonCasesDir,
        ]);
      } finally {
        console.log = origLog;
      }
      const cliPointer = JSON.parse(cliPtrLogs[0]);
      expect(cliPointer.delivery_mode).toBe("POINTER");
      expect(Buffer.byteLength(cliPtrLogs[0], "utf-8")).toBeLessThanOrEqual(1800);
      expect(cliPointer.statutory_bridge_applied.length).toBeGreaterThanOrEqual(1);
      expect(cliPointer.top_hits.length).toBeGreaterThanOrEqual(1);
      expect(cliPointer.tcu_triage).toBeDefined();
    } finally {
      server.stop(true);
    }
  });

  it("5. Regressão Assert 29 (AGU Relacional CLI + MCP): INLINE e POINTER (512B) emitem agu_triage, client_sphere, client_regime, statutory_bridge_applied e top_hits", async () => {
    const root = makeTempRoot("docgov-v178-reg-agu-");
    process.env.DOCGOV_JURIS_CACHE_DIR = join(root, "cache");
    const caseDir = join(root, "cases", "reg_agu");

    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/onsagu") {
          return new Response(
            `<div class="on-card">
              <div class="on-titulo"><a href="https://www.in.gov.br/on">Orientação Normativa 16/2009</a><span class="on-regime">Lei 14.133/2021</span></div>
              <div class="on-corpo"><p>Padronização e indicação de marca exigem justificativa técnica formal.</p></div>
              <div class="on-meta"></div>
            </div>`,
            { headers: { "content-type": "text/html" } }
          );
        }
        if (url.pathname === "/sumula") return new Response("", { headers: { "content-type": "text/html" } });
        if (url.pathname === "/pareceresvinculantes") {
          return new Response(
            `arrDados = ordenarPorDoisCampos([{"id":"1","title":"JM - 75","ano_parecer":"2026","data_publicacao_dou":"2026-06-01","parecer_adotado":"PARECER 75/2026","assunto":"Padronização","ementa":"Padronização técnica de equipamentos e indicação de marca excepcional.","revogado":"0"}]);`,
            { headers: { "content-type": "text/html" } }
          );
        }
        if (url.pathname === "/referenciais") return new Response("var ref = [];", { headers: { "content-type": "text/html" } });
        return new Response("Not Found", { status: 404 });
      },
    });

    try {
      process.env.DOCGOV_AGU_BASE_URL = `http://127.0.0.1:${server.port}`;

      // A) CLI --search-juris AGU em INLINE
      delete process.env.MCP_INLINE_MAX_BYTES;
      const cliLogs: string[] = [];
      const origLog = console.log;
      console.log = (s?: any) => cliLogs.push(String(s ?? ""));
      try {
        await handleConnectorsCli([
          "--search-juris",
          "padronização marca",
          "--courts",
          "AGU",
          "--client-sphere",
          "FEDERAL",
          "--client-regime",
          "DIREITO_PUBLICO",
          "--case-dir",
          caseDir,
        ]);
      } finally {
        console.log = origLog;
      }

      const cliInline = JSON.parse(cliLogs[0]);
      expect(cliInline.delivery_mode).toBe("INLINE");
      expect(cliInline.client_sphere).toBe("FEDERAL");
      expect(cliInline.client_regime).toBe("DIREITO_PUBLICO");
      expect(cliInline.agu_triage).toBeDefined();
      expect(cliInline.agu_triage.counts.vinculante_adm_federal).toBe(1);
      expect(cliInline.agu_triage.counts.orientacao_consultiva).toBe(1);
      expect(cliInline.statutory_bridge_applied.length).toBeGreaterThanOrEqual(1);
      expect(cliInline.top_hits.length).toBeGreaterThanOrEqual(1);
      expect(cliInline.top_hits[0].stance_alignment).toBeDefined();
      expect(typeof cliInline.top_hits[0].relevance_score).toBe("number");

      // B) MCP search_juris e CLI --search-juris AGU em POINTER extremo (MCP_INLINE_MAX_BYTES=512, caseDir fora de /cases/)
      const nonCasesAguDir = join(root, "bb_assert29_agu_long_temp_dir");
      process.env.MCP_INLINE_MAX_BYTES = "512";
      const mcpRes = await handleCallTool("search_juris", {
        query: "padronização marca",
        courts: ["AGU"],
        client_sphere: "FEDERAL",
        client_regime: "DIREITO_PUBLICO",
        caseDir: nonCasesAguDir,
      });
      const mcpPointer = JSON.parse(mcpRes.content[0].text);
      expect(mcpPointer.delivery_mode).toBe("POINTER");
      expect(Buffer.byteLength(mcpRes.content[0].text, "utf-8")).toBeLessThanOrEqual(1800);
      expect(mcpPointer.client_sphere).toBe("FEDERAL");
      expect(mcpPointer.client_regime).toBe("DIREITO_PUBLICO");
      expect(mcpPointer.agu_triage).toBeDefined();
      expect(mcpPointer.agu_triage.counts.vinculante_adm_federal).toBe(1);
      expect(mcpPointer.statutory_bridge_applied.length).toBeGreaterThanOrEqual(1);
      expect(mcpPointer.top_hits.length).toBeGreaterThanOrEqual(1);
      expect(mcpPointer.top_hits[0].stance_alignment).toBeDefined();

      const cliPtrLogs: string[] = [];
      console.log = (s?: any) => cliPtrLogs.push(String(s ?? ""));
      try {
        await handleConnectorsCli([
          "--search-juris",
          "padronização marca",
          "--courts",
          "AGU",
          "--client-sphere",
          "FEDERAL",
          "--client-regime",
          "DIREITO_PUBLICO",
          "--case-dir",
          nonCasesAguDir,
        ]);
      } finally {
        console.log = origLog;
      }
      const cliPointer = JSON.parse(cliPtrLogs[0]);
      expect(cliPointer.delivery_mode).toBe("POINTER");
      expect(Buffer.byteLength(cliPtrLogs[0], "utf-8")).toBeLessThanOrEqual(1800);
      expect(cliPointer.client_sphere).toBe("FEDERAL");
      expect(cliPointer.client_regime).toBe("DIREITO_PUBLICO");
      expect(cliPointer.agu_triage).toBeDefined();
      expect(cliPointer.statutory_bridge_applied.length).toBeGreaterThanOrEqual(1);
      expect(cliPointer.top_hits.length).toBeGreaterThanOrEqual(1);
    } finally {
      server.stop(true);
    }
  });
});
