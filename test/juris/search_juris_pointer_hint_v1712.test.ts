import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleConnectorsCli } from "../../src/cli/connectors_cli.ts";
import { handleCallTool } from "../../src/mcp/server.ts";

const tempDirs: string[] = [];
const savedEnv: Record<string, string | undefined> = {
  DOCGOV_JURIS_CACHE_DIR: process.env.DOCGOV_JURIS_CACHE_DIR,
  DOCGOV_AGU_BASE_URL: process.env.DOCGOV_AGU_BASE_URL,
  DOCGOV_TCU_BASE_URL: process.env.DOCGOV_TCU_BASE_URL,
  DOCGOV_TST_BASE_URL: process.env.DOCGOV_TST_BASE_URL,
  MCP_INLINE_MAX_BYTES: process.env.MCP_INLINE_MAX_BYTES,
};

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  while (tempDirs.length > 0) {
    try {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    } catch {
      // ignora erro de cleanup em temp
    }
  }
});

function startMockJurisServer() {
  return Bun.serve({
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/onsagu") {
        return new Response(
          `<div class="on-card"><div class="on-titulo"><a href="https://www.in.gov.br/on">Orientação Normativa 16/2009</a><span class="on-regime">Lei 14.133/2021</span></div><div class="on-corpo"><p>Padronização e indicação de marca exigem justificativa técnica formal.</p></div><div class="on-meta"></div></div>`,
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
      if (url.pathname === "/sumula/documento") {
        return Response.json({
          documentos: [{
            KEY: "SUMULA-EJURIS-247",
            NUMERO: "247",
            ANOAPROVACAO: "2004",
            DATASESSAOFORMATADA: "10/11/2004",
            COLEGIADO: "Plenário",
            AUTORTESE: "WALTON ALENCAR RODRIGUES",
            CABECALHO: "Parcelamento do objeto e adjudicação por item quando divisível, vedado lote único injustificado.",
            EXCERTO: "Parcelamento obrigatório em compras e serviços.",
            VIGENTE: "true",
          }],
        });
      }
      if (url.pathname.endsWith("/documento")) {
        return Response.json({
          documentos: [{
            KEY: "ACORDAO-TCU-1214-2025",
            NUMACORDAO: "1214",
            ANOACORDAO: "2025",
            COLEGIADO: "Plenário",
            RELATOR: "BENJAMIN ZYMLER",
            DATASESSAO: "2025-05-14",
            ENUNCIADO: "Parcelamento e lote único em solução integrada devem ser tecnicamente justificados.",
            ACORDAO: "Dar provimento parcial para determinar parcelamento.",
          }],
        });
      }
      if (url.pathname.startsWith("/rest/pesquisa-textual")) {
        return Response.json({
          registros: [
            {
              registro: {
                id: "00000000000000000000000000000331",
                numFormatado: "Súmula nº 331 do TST",
                orgaoJudicante: { descricao: "Tribunal Pleno" },
                dtaJulgamento: "2011-05-31",
                ementa: "Terceirização serviços contínuos responsabilidade subsidiária administração pública culpa in vigilando.",
              },
            },
            {
              registro: {
                id: "00000000000000000000000000000100",
                numFormatado: "RR - 0000100-10.2024.5.02.0001",
                orgaoJudicante: { descricao: "3ª Turma" },
                dtaJulgamento: "2024-08-20",
                ementa: "Terceirização serviços contínuos e responsabilidade subsidiária do ente público.",
              },
            },
          ],
        });
      }
      return new Response("Not Found", { status: 404 });
    },
  });
}

async function runCliInProcess(args: string[]): Promise<string> {
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (s?: any) => logs.push(String(s ?? ""));
  try {
    await handleConnectorsCli(args);
  } finally {
    console.log = origLog;
  }
  return logs[0] ?? "";
}

function assertPointerEnvelope(rawJson: string, expectedBaseDir?: string): any {
  expect(Buffer.byteLength(rawJson, "utf-8")).toBeLessThanOrEqual(880);
  const parsed = JSON.parse(rawJson);
  expect(parsed.delivery_mode).toBe("POINTER");
  expect(parsed.read_file_required).toBe(true);
  expect(typeof parsed.artifact_path).toBe("string");
  expect(parsed.artifact_path.length).toBeGreaterThan(0);
  expect(typeof parsed.next_step_hint).toBe("string");
  expect(parsed.next_step_hint).toContain("read_file");
  expect(parsed.next_step_hint).toContain("artifact_path");
  expect(parsed.next_step_hint).not.toBe("Ver results_md");
  expect(parsed.next_step_hint).not.toBe("Ver md");
  expect(parsed.next_step_hint).not.toBe("md");
  if (expectedBaseDir) {
    const resolved = parsed.artifact_path.startsWith("/") || /^[A-Za-z]:/.test(parsed.artifact_path)
      ? parsed.artifact_path
      : join(expectedBaseDir, parsed.artifact_path);
    expect(existsSync(resolved)).toBe(true);
  }
  return parsed;
}

function assertInlineEnvelope(rawJson: string, triageKey: "agu_triage" | "tcu_triage" | "tst_triage"): any {
  expect(Buffer.byteLength(rawJson, "utf-8")).toBeLessThanOrEqual(8192);
  const parsed = JSON.parse(rawJson);
  expect(parsed.delivery_mode).toBe("INLINE");
  expect(parsed.read_file_required).toBe(false);
  expect(typeof parsed.inline_markdown).toBe("string");
  expect(parsed.inline_markdown.length).toBeGreaterThan(0);
  expect(parsed.statutory_bridge_applied.length).toBeGreaterThanOrEqual(1);
  expect(parsed.top_hits.length).toBeGreaterThanOrEqual(1);
  expect(parsed[triageKey]).toBeDefined();
  return parsed;
}

describe("v1.7.12 — Gate E2E stdout: search_juris POINTER next_step_hint & INLINE", () => {
  it("1. MCP e CLI (AGU, TCU e TST): INLINE preserva campos integrais e POINTER (512B/1024B) preserva read_file + artifact_path <= 880B", async () => {
    const root = makeTempDir("docgov-v1712-hint-");
    process.env.DOCGOV_JURIS_CACHE_DIR = join(root, "cache");
    const server = startMockJurisServer();
    try {
      const baseUrl = `http://127.0.0.1:${server.port}`;
      process.env.DOCGOV_AGU_BASE_URL = baseUrl;
      process.env.DOCGOV_TCU_BASE_URL = baseUrl;
      process.env.DOCGOV_TST_BASE_URL = baseUrl;

      const cases: Array<{ court: "AGU" | "TCU" | "TST"; triageKey: "agu_triage" | "tcu_triage" | "tst_triage"; query: string; extraArgs: string[]; extraMcp: Record<string, any> }> = [
        { court: "AGU", triageKey: "agu_triage", query: "padronização marca", extraArgs: ["--client-sphere", "FEDERAL", "--client-regime", "DIREITO_PUBLICO"], extraMcp: { client_sphere: "FEDERAL", client_regime: "DIREITO_PUBLICO" } },
        { court: "TCU", triageKey: "tcu_triage", query: "parcelamento lote único", extraArgs: [], extraMcp: {} },
        { court: "TST", triageKey: "tst_triage", query: "terceirização serviços contínuos responsabilidade subsidiária", extraArgs: [], extraMcp: {} },
      ];

      for (const item of cases) {
        delete process.env.MCP_INLINE_MAX_BYTES;
        const inlineCaseDir = join(root, "cases", `inline_${item.court.toLowerCase()}`);
        const cliInlineRaw = await runCliInProcess(["--search-juris", item.query, "--courts", item.court, "--triage-mode", "compare", "--case-dir", inlineCaseDir, ...item.extraArgs]);
        const cliInline = assertInlineEnvelope(cliInlineRaw, item.triageKey);
        const mcpInlineRes = await handleCallTool("search_juris", { query: item.query, courts: [item.court], triage_mode: "compare", caseDir: inlineCaseDir, ...item.extraMcp });
        const mcpInline = assertInlineEnvelope(mcpInlineRes.content[0].text, item.triageKey);
        if (item.court === "AGU") {
          expect(cliInline.client_sphere).toBe("FEDERAL");
          expect(cliInline.client_regime).toBe("DIREITO_PUBLICO");
          expect(mcpInline.client_sphere).toBe("FEDERAL");
          expect(mcpInline.client_regime).toBe("DIREITO_PUBLICO");
        }
        for (const maxBytes of ["512", "1024"]) {
          process.env.MCP_INLINE_MAX_BYTES = maxBytes;
          const ptrCaseDir = join(root, `extremo_${item.court.toLowerCase()}_${maxBytes}_diretorio_extenso`);
          const mcpPtrRes = await handleCallTool("search_juris", { query: item.query, courts: [item.court], triage_mode: "compare", caseDir: ptrCaseDir, ...item.extraMcp });
          assertPointerEnvelope(mcpPtrRes.content[0].text);
          const cliPtrRaw = await runCliInProcess(["--search-juris", item.query, "--courts", item.court, "--triage-mode", "compare", "--case-dir", ptrCaseDir, ...item.extraArgs]);
          assertPointerEnvelope(cliPtrRaw);
        }
      }
    } finally {
      server.stop(true);
    }
  });

  it("2. E2E subprocesso CLI stdout real: POINTER (512B/2048B) com AGU/TCU/TST emite JSON <= 880B com read_file e artifact_path", async () => {
    const root = makeTempDir("docgov-v1712-spawn-");
    const server = startMockJurisServer();
    try {
      const baseUrl = `http://127.0.0.1:${server.port}`;
      for (const maxBytes of ["512", "2048"]) {
        const caseDir = join(root, "cases", `e2e_stdout_${maxBytes}_pointer_long_scope`);
        const proc = Bun.spawn(
          ["bun", "run", "src/index.ts", "--search-juris", "terceirização serviços contínuos responsabilidade subsidiária", "--courts", "AGU", "TCU", "TST", "--triage-mode", "compare", "--client-sphere", "FEDERAL", "--client-regime", "DIREITO_PUBLICO", "--case-dir", caseDir],
          {
            env: { ...process.env, DOCGOV_JURIS_CACHE_DIR: join(root, "cache"), DOCGOV_AGU_BASE_URL: baseUrl, DOCGOV_TCU_BASE_URL: baseUrl, DOCGOV_TST_BASE_URL: baseUrl, MCP_INLINE_MAX_BYTES: maxBytes },
            stdout: "pipe",
            stderr: "pipe",
          }
        );
        const [exitCode, stdoutText] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);
        expect(exitCode).toBe(0);
        const stdoutLine = stdoutText.trim().split(/\r?\n/).pop() || "";
        assertPointerEnvelope(stdoutLine, root);
      }
    } finally {
      server.stop(true);
    }
  });
});
