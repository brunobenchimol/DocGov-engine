// ============================================================================
// Probe Diagnóstico de Conectores Jurisdicionais (`bun run juris:probe`)
// Saída condensada <= 2 KB (bytes_by_layer + section_index + httpObserver).
// Zero escrita no repositório (cache e caseDir 100% em os.tmpdir() com limpeza).
// ============================================================================

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultJurisdictionRegistry } from "../src/tools/juris/provider_registry.ts";
import { searchJuris } from "../src/tools/juris/search_juris.ts";
import { fetchJuris } from "../src/tools/juris/fetch_juris.ts";
import { sliceAcordaoAnatomically } from "../src/tools/juris/anatomical_slicer.ts";
import {
  restoreJurisHttpObserver,
  setJurisHttpObserver,
  sliceUtf8Safe,
  type JurisHttpObservation,
} from "../src/tools/juris/providers/http_observer.ts";

export const PROBE_DEFAULT_MAX_OUTPUT_BYTES = 2048;

export interface JurisProbeCliOptions {
  court: string;
  query?: string;
  id?: string;
  limit: number;
  rawDom: boolean;
  rawMaxBytes: number;
  json: boolean;
}

export interface CompactHttpEvent {
  m: string;
  s: number;
  ms: number;
  b: number;
  t: JurisHttpObservation["transport"];
  u: string;
  err?: string;
}

export interface ProbeSectionEntry {
  sec: string;
  b: number;
  trunc?: boolean;
}

export interface JurisProbeReport {
  court: string;
  mode: "query" | "id";
  target: string;
  elapsed_ms: number;
  http: {
    requests: number;
    total_bytes: number;
    events: CompactHttpEvent[];
  };
  bytes_by_layer: Record<string, number>;
  section_index: ProbeSectionEntry[];
  truncated: boolean;
  error?: string;
  raw_dom_excerpt?: string;
  raw_dom_truncated?: boolean;
  raw_dom_omitted_bytes?: number;
}

export function parseJurisProbeArgs(argv: readonly string[]): JurisProbeCliOptions {
  let court = "";
  let query: string | undefined;
  let id: string | undefined;
  let limit = 3;
  let rawDom = false;
  let rawMaxBytes = 1024;
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--court" && i + 1 < argv.length) court = argv[++i]!.trim();
    else if (a.startsWith("--court=")) court = a.slice("--court=".length).trim();
    else if (a === "--query" && i + 1 < argv.length) query = argv[++i]!;
    else if (a.startsWith("--query=")) query = a.slice("--query=".length);
    else if (a === "--id" && i + 1 < argv.length) id = argv[++i]!;
    else if (a.startsWith("--id=")) id = a.slice("--id=".length);
    else if (a === "--limit" && i + 1 < argv.length) limit = Math.max(1, Number(argv[++i]!) || 3);
    else if (a.startsWith("--limit=")) limit = Math.max(1, Number(a.slice("--limit=".length)) || 3);
    else if (a === "--raw-dom") rawDom = true;
    else if (a === "--raw-max-bytes" && i + 1 < argv.length) rawMaxBytes = Math.max(64, Number(argv[++i]!) || 1024);
    else if (a.startsWith("--raw-max-bytes=")) rawMaxBytes = Math.max(64, Number(a.slice("--raw-max-bytes=".length)) || 1024);
    else if (a === "--json") json = true;
  }

  if (!court) {
    const valid = defaultJurisdictionRegistry.getAllCourts().join(", ");
    throw new Error(`Parâmetro obrigatório --court ausente. Cortes válidas: ${valid}`);
  }
  if (!query && !id) {
    throw new Error("Informe --query <texto> ou --id <identificador>.");
  }
  return { court: court.toUpperCase(), query, id, limit, rawDom, rawMaxBytes, json };
}

function shortUrl(raw: string): string {
  try {
    const u = new URL(raw);
    const full = `${u.origin}${u.pathname}${u.search ? "?..." : ""}`;
    return full.length > 72 ? `${full.slice(0, 69)}...` : full;
  } catch {
    return raw.length > 72 ? `${raw.slice(0, 69)}...` : raw;
  }
}

function byteLen(s: string): number {
  return Buffer.byteLength(s, "utf8");
}

export function formatProbeOutput(
  report: JurisProbeReport,
  opts: { json: boolean; rawDom: boolean; maxBytes?: number }
): string {
  const maxBytes = opts.maxBytes ?? PROBE_DEFAULT_MAX_OUTPUT_BYTES;
  const clone: JurisProbeReport = {
    ...report,
    http: { ...report.http, events: [...report.http.events] },
    section_index: [...report.section_index],
  };

  if (opts.json) {
    let serialized = JSON.stringify(clone);
    if (!opts.rawDom) {
      while (byteLen(serialized) > maxBytes && clone.http.events.length > 1) {
        clone.http.events.pop();
        clone.truncated = true;
        serialized = JSON.stringify(clone);
      }
      while (byteLen(serialized) > maxBytes && clone.section_index.length > 1) {
        clone.section_index.pop();
        clone.truncated = true;
        serialized = JSON.stringify(clone);
      }
      if (byteLen(serialized) > maxBytes && clone.error) {
        clone.error = sliceUtf8Safe(clone.error, 120);
        clone.truncated = true;
        serialized = JSON.stringify(clone);
      }
    }
    return serialized;
  }

  const lines: string[] = [
    `[juris:probe] court=${clone.court} mode=${clone.mode} target="${sliceUtf8Safe(clone.target, 60)}" elapsed=${clone.elapsed_ms}ms`,
    `http: req=${clone.http.requests} total_bytes=${clone.http.total_bytes}`,
  ];
  for (const ev of clone.http.events) {
    lines.push(`  - ${ev.m} ${ev.s} ${ev.ms}ms ${ev.b}B [${ev.t}] ${ev.u}${ev.err ? ` err=${sliceUtf8Safe(ev.err, 48)}` : ""}`);
  }
  lines.push(`bytes_by_layer: ${JSON.stringify(clone.bytes_by_layer)}`);
  lines.push(`section_index: ${JSON.stringify(clone.section_index)}`);
  if (clone.error) lines.push(`error: ${sliceUtf8Safe(clone.error, 160)}`);
  if (opts.rawDom && clone.raw_dom_excerpt !== undefined) {
    const marker = clone.raw_dom_truncated
      ? ` [TRUNCATED +${clone.raw_dom_omitted_bytes ?? 0}B]`
      : "";
    lines.push(`raw_dom${marker}: ${clone.raw_dom_excerpt}`);
    return lines.join("\n");
  }

  let out = lines.join("\n");
  if (byteLen(out) > maxBytes) {
    out = `${sliceUtf8Safe(out, maxBytes - 16)}\n[+TRUNCATED]`;
  }
  return out;
}

export async function runJurisProbe(opts: JurisProbeCliOptions): Promise<JurisProbeReport> {
  const provider = defaultJurisdictionRegistry.get(opts.court);
  if (!provider) {
    throw new Error(
      `Corte não registrada: "${opts.court}". Cortes válidas: ${defaultJurisdictionRegistry.getAllCourts().join(", ")}`
    );
  }

  const tmpRoot = mkdtempSync(join(tmpdir(), "docgov_juris_probe_"));
  const caseDir = join(tmpRoot, "case");
  const prevCacheDir = process.env.DOCGOV_JURIS_CACHE_DIR;
  process.env.DOCGOV_JURIS_CACHE_DIR = join(tmpRoot, "cache");

  const observations: JurisHttpObservation[] = [];
  let lastRawBody = "";
  let lastRawResponseBytes = 0;

  const prevObserver = setJurisHttpObserver(
    (ev) => {
      observations.push(ev);
      if (opts.rawDom && ev.rawBody !== undefined) {
        lastRawBody = ev.rawBody;
        lastRawResponseBytes = ev.responseBytes;
      }
    },
    { captureBody: opts.rawDom, maxBodyBytes: opts.rawMaxBytes }
  );

  const startedAt = Date.now();
  const mode: "query" | "id" = opts.id ? "id" : "query";
  const target = opts.id ?? opts.query!;
  const bytesByLayer: Record<string, number> = {};
  const sectionIndex: ProbeSectionEntry[] = [];
  let probeError: string | undefined;

  try {
    if (mode === "query") {
      const res = await searchJuris(
        { query: opts.query!, courts: [provider.courtId], limit: opts.limit, caseDir, forceLive: true },
        defaultJurisdictionRegistry
      );
      const hits = res.currentHits ?? res.fileResult?.results ?? [];
      bytesByLayer.normalized_results = byteLen(JSON.stringify(hits));
      if (res.mdContent) bytesByLayer.rendered_md = byteLen(res.mdContent);
      if (res.fileResult?.court_diagnostics) {
        bytesByLayer.diagnostics = byteLen(JSON.stringify(res.fileResult.court_diagnostics));
      }
      for (const item of hits.slice(0, 6)) {
        sectionIndex.push({
          sec: String(item.id || item.court || "hit").slice(0, 28),
          b: byteLen(JSON.stringify(item)),
        });
      }
      if (hits.length === 0) {
        sectionIndex.push({ sec: "hits", b: 0 });
      }
    } else {
      const fetched = await fetchJuris({
        acordaoIdOrUrl: opts.id!,
        court: provider.courtId,
        caseDir,
        force_live: true,
        deferMarkdownWrite: true,
      });
      const rawText = String(fetched.rawTextOrJson ?? "");
      bytesByLayer.provider_raw = byteLen(rawText);
      const sliced = sliceAcordaoAnatomically(
        {
          id: fetched.id,
          court: fetched.court,
          exists: fetched.exists,
          source: fetched.source,
          rawTextOrJson: fetched.rawTextOrJson,
        } as any,
        {}
      );
      bytesByLayer.dossier_md = byteLen(sliced.dossieMarkdown || "");
      bytesByLayer.full_anatomical_md = byteLen(sliced.fullMarkdown || "");
      const truncSet = new Set(sliced.truncatedLayers || []);
      for (const [k, v] of Object.entries((sliced as any).layers ?? {})) {
        if (typeof v === "string") {
          sectionIndex.push({ sec: k, b: byteLen(v), ...(truncSet.has(k) ? { trunc: true } : {}) });
        }
      }
      if (sectionIndex.length === 0) {
        sectionIndex.push({ sec: "dossier", b: bytesByLayer.dossier_md });
      }
    }
  } catch (err: any) {
    probeError = err?.message || String(err);
  } finally {
    restoreJurisHttpObserver(prevObserver);
    if (prevCacheDir === undefined) delete process.env.DOCGOV_JURIS_CACHE_DIR;
    else process.env.DOCGOV_JURIS_CACHE_DIR = prevCacheDir;
    rmSync(tmpRoot, { recursive: true, force: true });
  }

  const totalHttpBytes = observations.reduce((acc, ev) => acc + (ev.responseBytes || 0), 0);
  bytesByLayer.http_raw = totalHttpBytes;

  const events: CompactHttpEvent[] = observations.map((ev) => ({
    m: ev.method,
    s: ev.status,
    ms: ev.latencyMs,
    b: ev.responseBytes,
    t: ev.transport,
    u: shortUrl(ev.url),
    ...(ev.error ? { err: sliceUtf8Safe(ev.error, 40) } : {}),
  }));

  const report: JurisProbeReport = {
    court: provider.courtId,
    mode,
    target: sliceUtf8Safe(target, 80),
    elapsed_ms: Date.now() - startedAt,
    http: {
      requests: observations.length,
      total_bytes: totalHttpBytes,
      events,
    },
    bytes_by_layer: bytesByLayer,
    section_index: sectionIndex,
    truncated: false,
    ...(probeError ? { error: probeError } : {}),
  };

  if (opts.rawDom) {
    const excerpt = sliceUtf8Safe(lastRawBody, opts.rawMaxBytes);
    const omitted = Math.max(0, lastRawResponseBytes - byteLen(excerpt));
    report.raw_dom_excerpt = excerpt;
    report.raw_dom_truncated = omitted > 0;
    report.raw_dom_omitted_bytes = omitted;
  }

  return report;
}

async function main(): Promise<void> {
  try {
    const opts = parseJurisProbeArgs(process.argv.slice(2));
    const report = await runJurisProbe(opts);
    console.log(formatProbeOutput(report, { json: opts.json, rawDom: opts.rawDom }));
    process.exit(report.error ? 1 : 0);
  } catch (err: any) {
    console.error(`[juris:probe] ${err?.message || String(err)}`);
    process.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
