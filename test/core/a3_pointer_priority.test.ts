import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_MCP_INLINE_MAX_BYTES,
  DEFAULT_MCP_POINTER_MAX_BYTES,
  DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES,
} from "../../src/config/mcp_limits.ts";
import { flushPendingWrites } from "../../src/utils/fs_safe_io.ts";
import { buildHybridMcpEnvelope } from "../../src/utils/mcp_hybrid_output.ts";

describe("Onda A3 — Lei 2 Bimodal (POINTER 1800/2048 B, Tier 1/2/3 e syncCompanionWrites)", () => {
  const tempDirs: string[] = [];
  const origInline = process.env.MCP_INLINE_MAX_BYTES;
  const origPointer = process.env.MCP_POINTER_MAX_BYTES;

  function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), `docgov_a3_ptr_${prefix}_`));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    if (origInline === undefined) delete process.env.MCP_INLINE_MAX_BYTES;
    else process.env.MCP_INLINE_MAX_BYTES = origInline;
    if (origPointer === undefined) delete process.env.MCP_POINTER_MAX_BYTES;
    else process.env.MCP_POINTER_MAX_BYTES = origPointer;
  });

  afterAll(async () => {
    await flushPendingWrites();
    for (const d of tempDirs) {
      if (existsSync(d)) rmSync(d, { recursive: true, force: true });
    }
  });

  test("1. Constantes Lei 2 Bimodal: INLINE=8192 intacto, POINTER margem=1800 e teto=2048", () => {
    expect(DEFAULT_MCP_INLINE_MAX_BYTES).toBe(8192);
    expect(DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES).toBe(1800);
    expect(DEFAULT_MCP_POINTER_MAX_BYTES).toBe(2048);
  });

  test("2. POINTER preserva Tier 1 (intocável), compacta Tier 2 e poda Tier 3 sem [ALERTA_HOST_CAP]", async () => {
    process.env.MCP_INLINE_MAX_BYTES = "512";
    const dir = makeTempDir("tiers");
    const primaryPath = join(dir, "state", "dossie.md");

    const basePayload = {
      status: "NAO_CONFORME",
      decision: "IMPUGNAR_ITEM",
      full_content_path: "state/conteudo_integral_edital.md",
      adverse_hits_count: 3,
      truncated_layers: true,
      decision_year: 2024,
      age_years: 2,
      blocking_tags: Array.from(
        { length: 40 },
        (_, i) => `[TAG_CRITICA_DE_IMPUGNACAO_${i + 1}_EXTREMAMENTE_DETALHADA]`
      ),
      section_index_summary: Array.from({ length: 12 }, (_, i) => ({
        s: `SEC_${i + 1}`,
        l: `L${i * 20 + 1}-L${i * 20 + 20}`,
      })),
      cosmetic_counter: 99999,
      cosmetic_note: "x".repeat(400),
    };

    const res = await buildHybridMcpEnvelope({
      basePayload,
      artifactPath: primaryPath,
      displayArtifactPath: "state/dossie.md",
      markdownContent: "# Dossiê\n" + "Linha.\n".repeat(120),
      writeMode: "write_behind",
      compactForPointer: (payload, targetBytes) => {
        const size = () => Buffer.byteLength(JSON.stringify(payload), "utf8");
        // Tier 3 (podado primeiro)
        if (size() > targetBytes) {
          delete (payload as any).cosmetic_note;
          delete (payload as any).cosmetic_counter;
        }
        // Tier 2 (compactável)
        if (size() > targetBytes && Array.isArray((payload as any).section_index_summary)) {
          (payload as any).section_index_summary = (payload as any).section_index_summary
            .slice(0, 4)
            .map((e: { s: string; l: string }) => `${e.s}:${e.l}`)
            .join("|");
        }
      },
    });

    expect(res.delivery_mode).toBe("POINTER");
    expect(res.payload.read_file_required).toBe(true);
    expect(Buffer.byteLength(res.json, "utf8")).toBeLessThanOrEqual(
      DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES
    );
    expect(res.json).not.toContain("ALERTA_HOST_CAP");

    // Tier 1 intocável
    expect(res.payload.decision).toBe("IMPUGNAR_ITEM");
    expect(res.payload.artifact_path).toBe("state/dossie.md");
    expect(res.payload.full_content_path).toBe("state/conteudo_integral_edital.md");
    expect(res.payload.adverse_hits_count).toBe(3);
    expect(res.payload.truncated_layers).toBe(true);
    expect(res.payload.decision_year).toBe(2024);
    expect(res.payload.age_years).toBe(2);
    expect(
      res.payload.blocking_tags.some((t: string) => /^\[\+\d+_TAGS_NO_DOSSIE\]$/.test(t))
    ).toBe(true);

    // Tier 3 podado
    expect((res.payload as any).cosmetic_note).toBeUndefined();
    expect((res.payload as any).cosmetic_counter).toBeUndefined();

    // Tier 2 compactado
    expect(typeof (res.payload as any).section_index_summary).toBe("string");
  });

  test("3. syncCompanionWrites grava offload de forma síncrona mesmo em modo INLINE", async () => {
    const dir = makeTempDir("sync_companion");
    const primaryPath = join(dir, "state", "visao_auditoria_doc.md");
    const offloadPath = join(dir, "state", "conteudo_integral_doc.md");

    const res = await buildHybridMcpEnvelope({
      basePayload: {
        status: "success",
        full_content_path: "state/conteudo_integral_doc.md",
      },
      artifactPath: primaryPath,
      displayArtifactPath: "state/visao_auditoria_doc.md",
      markdownContent: "# Visão Compacta\nResumo.",
      writeMode: "write_behind",
      deferWrite: true,
      syncCompanionWrites: [
        { filePath: offloadPath, content: "# Conteúdo Integral\r\nLinha 1" },
      ],
    });

    expect(res.delivery_mode).toBe("INLINE");
    // Sem chamar flushPendingWrites(): offload já deve existir imediatamente em disco
    expect(existsSync(offloadPath)).toBe(true);
    expect(readFileSync(offloadPath, "utf8")).toBe("# Conteúdo Integral\nLinha 1");
  });
});
