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
import { getMcpInlineMaxBytes } from "../../src/config/mcp_limits.ts";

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

  it("1. Higiene de Schema MCP: search_juris/fetch_juris <= 450 chars, shared props <= 70 chars e tools/list <= 26.500 chars", () => {
    const tools = getMcpToolsDefinition();
    const totalChars = JSON.stringify({ tools }).length;
    expect(totalChars).toBeLessThanOrEqual(26500);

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
      expect(Buffer.byteLength(pointerEnv.json, "utf-8")).toBeLessThanOrEqual(880);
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
});
