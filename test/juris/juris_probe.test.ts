import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  executeJurisHttpRequest,
  notifyJurisHttpObserver,
  restoreJurisHttpObserver,
  setJurisHttpObserver,
  sliceUtf8Safe,
  type JurisHttpObservation,
} from "../../src/tools/juris/providers/http_client.ts";
import {
  PROBE_DEFAULT_MAX_OUTPUT_BYTES,
  formatProbeOutput,
  parseJurisProbeArgs,
  runJurisProbe,
} from "../../scripts/juris_probe.ts";

describe("httpObserver & scripts/juris_probe.ts (Onda A1)", () => {
  test("1. httpObserver é no-op quando null, captura telemetria e não quebra transporte em erro", async () => {
    // No-op com observer null
    const snapNull = setJurisHttpObserver(null);
    expect(() =>
      notifyJurisHttpObserver({
        url: "http://example.local",
        method: "GET",
        status: 200,
        latencyMs: 5,
        requestBytes: 0,
        responseBytes: 12,
        transport: "fetch",
        ok: true,
        error: null,
      })
    ).not.toThrow();
    restoreJurisHttpObserver(snapNull);

    const server = Bun.serve({
      port: 0,
      fetch() {
        return new Response(JSON.stringify({ ok: true, texto: "acórdão teste" }), {
          headers: { "content-type": "application/json; charset=utf-8" },
        });
      },
    });
    const events: JurisHttpObservation[] = [];
    const prev = setJurisHttpObserver((ev) => {
      events.push(ev);
    });
    try {
      const resp = await executeJurisHttpRequest(`http://127.0.0.1:${server.port}/ping`, {
        retries: 0,
      });
      expect(resp.ok).toBe(true);
      expect(events.length).toBe(1);
      expect(events[0]!.method).toBe("GET");
      expect(events[0]!.status).toBe(200);
      expect(events[0]!.transport).toBe("fetch");
      expect(events[0]!.responseBytes).toBeGreaterThan(10);
      expect(events[0]!.rawBody).toBeUndefined(); // captureBody=false por padrão

      // Observer que lança exceção jamais quebra transporte
      setJurisHttpObserver(() => {
        throw new Error("observer boom");
      });
      const resp2 = await executeJurisHttpRequest(`http://127.0.0.1:${server.port}/ping`, {
        retries: 0,
      });
      expect(resp2.ok).toBe(true);
    } finally {
      restoreJurisHttpObserver(prev);
      server.stop(true);
    }
  });

  test("2. sliceUtf8Safe respeita limite sem quebrar code points UTF-8", () => {
    const sample = "acórdão jurisprudência órgãos públicos";
    const sliced = sliceUtf8Safe(sample, 10);
    expect(Buffer.byteLength(sliced, "utf8")).toBeLessThanOrEqual(10);
    expect(sliced).not.toContain("\uFFFD");
  });

  test("3. juris:probe em modo --query e --raw-dom com mock local (<= 2 KB e zero resíduos)", async () => {
    const rawHtml =
      "<html><body><h1>Jurisprudência</h1><p>" + "x".repeat(900) + "</p></body></html>";
    const server = Bun.serve({
      port: 0,
      fetch() {
        return new Response(rawHtml, {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
    });
    const prevEnv = process.env.DOCGOV_JURIS_TCU_URL;
    const prevBase = process.env.DOCGOV_JURIS_BASE_URL;
    process.env.DOCGOV_JURIS_TCU_URL = `http://127.0.0.1:${server.port}`;
    const beforeTmp = new Set(
      readdirSync(tmpdir()).filter((n) => n.startsWith("docgov_juris_probe_"))
    );

    try {
      const opts = parseJurisProbeArgs([
        "--court",
        "TCU",
        "--query",
        "dispensa licitacao",
        "--limit",
        "2",
        "--json",
      ]);
      const report = await runJurisProbe(opts);
      const outJson = formatProbeOutput(report, { json: true, rawDom: false });
      const outText = formatProbeOutput(report, { json: false, rawDom: false });

      expect(Buffer.byteLength(outJson, "utf8")).toBeLessThanOrEqual(PROBE_DEFAULT_MAX_OUTPUT_BYTES);
      expect(Buffer.byteLength(outText, "utf8")).toBeLessThanOrEqual(PROBE_DEFAULT_MAX_OUTPUT_BYTES);
      expect(report.bytes_by_layer).toHaveProperty("http_raw");
      expect(report.section_index.length).toBeGreaterThanOrEqual(1);
      expect(report.http.requests).toBeGreaterThanOrEqual(1);

      // Modo --raw-dom com corte explícito via --raw-max-bytes
      const rawOpts = parseJurisProbeArgs([
        "--court=TCU",
        "--query=dispensa",
        "--raw-dom",
        "--raw-max-bytes=120",
        "--json",
      ]);
      const rawReport = await runJurisProbe(rawOpts);
      expect(rawReport.raw_dom_excerpt).toBeDefined();
      expect(Buffer.byteLength(rawReport.raw_dom_excerpt!, "utf8")).toBeLessThanOrEqual(120);
      expect(rawReport.raw_dom_truncated).toBe(true);
      expect((rawReport.raw_dom_omitted_bytes ?? 0)).toBeGreaterThan(0);

      // Zero diretório efêmero deixado em tmpdir
      const afterTmp = readdirSync(tmpdir()).filter(
        (n) => n.startsWith("docgov_juris_probe_") && !beforeTmp.has(n)
      );
      expect(afterTmp).toEqual([]);
    } finally {
      if (prevEnv === undefined) delete process.env.DOCGOV_JURIS_TCU_URL;
      else process.env.DOCGOV_JURIS_TCU_URL = prevEnv;
      if (prevBase === undefined) delete process.env.DOCGOV_JURIS_BASE_URL;
      else process.env.DOCGOV_JURIS_BASE_URL = prevBase;
      server.stop(true);
    }
  });

  test("4. parseJurisProbeArgs falha explicitamente sem --court ou sem --query/--id", () => {
    expect(() => parseJurisProbeArgs(["--query", "teste"])).toThrow();
    expect(() => parseJurisProbeArgs(["--court", "TCU"])).toThrow();
    expect(resolve(import.meta.dir, "..", "..", "scripts", "juris_probe.ts")).toBeTruthy();
  });
});
