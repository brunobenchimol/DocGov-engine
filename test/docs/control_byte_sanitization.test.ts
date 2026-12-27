import { describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sanitizeControlChars } from "../../src/utils/text.ts";
import { executeHeadlessOcr } from "../../src/core/ocr.ts";
import { fallbackExtractPagesFromBuffer } from "../../src/utils/pdf/stream_fallback.ts";
import { splitAuditViewIfNeeded } from "../../src/tools/inspect/audit_view_split.ts";
import { writeOrDeferMarkdownArtifact } from "../../src/tools/inspect/markdown_artifacts.ts";

const CTRL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

describe("Frente A1 — Sanitização de bytes de controle pós-OCR e artefatos Markdown", () => {
  it("1. sanitizeControlChars remove 0x00–0x08, 0x0B, 0x0C, 0x0E–0x1F e 0x7F preservando \\t, \\n e \\r", () => {
    const raw =
      "A\x00B\x01C\x07D\x08E\x0BF\x0CG\x0EH\x1FI\x7FJ\tK\nL\r\nM";
    const cleaned = sanitizeControlChars(raw);
    expect(cleaned).toBe("ABCDEFGHIJ\tK\nL\r\nM");
    expect(CTRL_RE.test(cleaned)).toBe(false);
  });

  it("2. executeHeadlessOcr ignora streams /Subtype /Image e sanitiza escapes octais/bytes de controle", async () => {
    const binaryImg = "\x00\x01\x02(IMG_GARBAGE\x00\x07) Tj\x1F\x7F";
    const textStream = "BT (Texto\\000Limpo\\007OK) Tj ET\n% OCR_PAGE_1: Cláusula\\000 1\x00\x0C válida";
    const pdfRaw =
      "%PDF-1.4\n" +
      "1 0 obj\n<< /Type /XObject /Subtype /Image /Filter /DCTDecode /Length 30 >>\nstream\n" +
      binaryImg +
      "\nendstream\nendobj\n" +
      "2 0 obj\n<< /Length 90 >>\nstream\n" +
      textStream +
      "\nendstream\nendobj\n%%EOF\n";

    const ocrMap = await executeHeadlessOcr(Buffer.from(pdfRaw, "latin1"), [1]);
    const lines = ocrMap.get(1) ?? [];
    expect(lines.length).toBeGreaterThan(0);
    const joined = lines.join("\n");
    expect(joined).toContain("TextoLimpoOK");
    expect(joined).not.toContain("IMG_GARBAGE");
    expect(CTRL_RE.test(joined)).toBe(false);
  });

  it("3. fallbackExtractPagesFromBuffer ignora streams /Image e sanitiza bytes de controle", () => {
    const imgStream = "BT \x00(BINARIO_IMAGEM) Tj ET";
    const goodStream = "BT (Edital\\000\\013\\014 Limpo \\b\\f 2026) Tj ET";
    const pdfRaw =
      "%PDF-1.4\n" +
      "1 0 obj\n<< /Subtype /Image /Length 26 >>\nstream\n" +
      imgStream +
      "\nendstream\nendobj\n" +
      "2 0 obj\n<< /Length 50 >>\nstream\n" +
      goodStream +
      "\nendstream\nendobj\n%%EOF\n";

    const pages = fallbackExtractPagesFromBuffer(Buffer.from(pdfRaw, "latin1"));
    const joined = pages.flat().join("\n");
    expect(joined).toContain("Edital Limpo 2026");
    expect(joined).not.toContain("BINARIO_IMAGEM");
    expect(CTRL_RE.test(joined)).toBe(false);
  });

  it("4. splitAuditViewIfNeeded e writeOrDeferMarkdownArtifact sanitizam conteudo_integral_*.md", () => {
    const dir = mkdtempSync(join(tmpdir(), "docgov_a1_ctrl_"));
    try {
      const auditViewPath = join(dir, "mapa_estrutural_teste.md");
      const dirtyBody =
        "# Mapa Estrutural\n\n---\n\n## Bloco 2: Conteúdo Integral\n" +
        ("Linha com \x00nulo e \x07bell e \x1Funit e \x7Fdel.\n".repeat(600));

      const split = splitAuditViewIfNeeded({
        auditViewPath,
        stem: "teste",
        auditMd: dirtyBody,
      });

      expect(split.split).toBe(true);
      expect(CTRL_RE.test(split.auditMd)).toBe(false);
      expect(CTRL_RE.test(split.fullContentMd || "")).toBe(false);

      const fullPath = split.fullContentPath!;
      writeOrDeferMarkdownArtifact(fullPath, split.fullContentMd! + "\x00\x0B\x7F", false);
      const written = readFileSync(fullPath, "utf8");
      expect(CTRL_RE.test(written)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
