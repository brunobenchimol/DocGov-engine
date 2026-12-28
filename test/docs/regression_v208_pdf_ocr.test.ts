import { describe, expect, it } from "bun:test";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { extractPdfPages } from "../../src/utils/pdf.ts";
import { createSyntheticPdfBuffer } from "../../src/utils/pdf/stream_fallback.ts";
import { isHollowBorderBackgroundRgba } from "../../src/utils/pdf/background_filter.ts";
import { evaluateOcrTextSanity, executeHeadlessOcr } from "../../src/core/ocr.ts";

function buildHollowBorderRgba(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  data.fill(255); // branco opaco
  // Borda decorativa fina de 4% nas extremidades
  const bx = Math.floor(width * 0.04);
  const by = Math.floor(height * 0.04);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < bx || x >= width - bx || y < by || y >= height - by) {
        const idx = (y * width + x) * 4;
        data[idx] = 20;
        data[idx + 1] = 40;
        data[idx + 2] = 90;
        data[idx + 3] = 255;
      }
    }
  }
  return data;
}

describe("v2.0.8 Regressão Bugs A & B — Papel Timbrado, RGBA Core, OCR Page-Scoped e TJ", () => {
  it("A1. isHollowBorderBackgroundRgba descarta moldura branca e preserva página com tinta escura no miolo", () => {
    const hollow = buildHollowBorderRgba(240, 320);
    expect(isHollowBorderBackgroundRgba(hollow, 240, 320)).toBe(true);

    // Adiciona pequena mancha de tinta preta (> 0.3%) no miolo central
    const withInk = new Uint8Array(hollow);
    for (let y = 120; y < 145; y++) {
      for (let x = 100; x < 140; x++) {
        const idx = (y * 240 + x) * 4;
        withInk[idx] = 10;
        withInk[idx + 1] = 10;
        withInk[idx + 2] = 10;
        withInk[idx + 3] = 255;
      }
    }
    expect(isHollowBorderBackgroundRgba(withInk, 240, 320)).toBe(false);
  });

  it("A2. PDF multi-página com moldura full-page branca repetida + página final esparsa (~150 chars) gera 0 scans e 0 assets", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    // Constrói PNG/RGB oco via deflate para pdf-lib? Usamos FlateDecode diretamente via context.flateStream
    const w = 220;
    const h = 300;
    const rgbRaw = new Uint8Array(w * h * 3);
    rgbRaw.fill(255);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x < 6 || x >= w - 6 || y < 6 || y >= h - 6) {
          const idx = (y * w + x) * 3;
          rgbRaw[idx] = 25;
          rgbRaw[idx + 1] = 55;
          rgbRaw[idx + 2] = 110;
        }
      }
    }
    const imgStream = doc.context.flateStream(rgbRaw, {
      Type: "XObject",
      Subtype: "Image",
      Width: w,
      Height: h,
      ColorSpace: "DeviceRGB",
      BitsPerComponent: 8,
    });
    const imgRef = doc.context.register(imgStream);

    const longBody =
      "Este paragrafo compoe uma pagina nativa completa do edital padrao do ORGAO_CONTRATANTE com densidade textual acima de quinhentos caracteres para exercitar o cenario real de papel timbrado repetido em multiplas paginas nativas do documento. ".repeat(3);
    const sparseLastPage =
      "Assinado eletronicamente por servidor responsavel do ORGAO_CONTRATANTE em 2026. Protocolo administrativo generico para encerramento formal do documento.";

    const pageTexts = [longBody, longBody, longBody, sparseLastPage];
    for (const txt of pageTexts) {
      const page = doc.addPage([595, 842]);
      const xObjs = doc.context.obj({ BgImg: imgRef });
      const resources = page.node.Resources();
      resources?.set(doc.context.obj("XObject") as any, xObjs);
      page.drawRectangle({ x: 0, y: 0, width: 1, height: 1, color: rgb(1, 1, 1) });
      // Desenha XObject full-page + texto nativo
      const lines = txt.match(/.{1,78}/g) || [txt];
      let y = 760;
      for (const ln of lines.slice(0, 12)) {
        page.drawText(ln, { x: 50, y, size: 10, font, color: rgb(0, 0, 0) });
        y -= 14;
      }
      page.node.set(
        doc.context.obj("Contents") as any,
        doc.context.register(
          doc.context.flateStream(
            `q 595 0 0 842 0 0 cm /BgImg Do Q\nBT /F1 10 Tf 50 760 Td (${lines.join(" ")}) Tj ET`
          )
        )
      );
    }

    const pdfBytes = Buffer.from(await doc.save());
    const extraction = await extractPdfPages(pdfBytes);

    expect(extraction.scanned_pages_detected).toEqual([]);
    expect(extraction.hybrid_scan_pages ?? []).toEqual([]);
    expect(extraction.extracted_images ?? []).toEqual([]);
    expect(extraction.ocr_applied ?? false).toBe(false);
  });

  it("B1. executeHeadlessOcr isola estritamente streams por página, concatena TJ e bloqueia vazamento cross-page", async () => {
    const pdfRaw = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 6 0 R >>
endobj
4 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 7 0 R >>
endobj
5 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 8 0 R >>
endobj
6 0 obj
<< /Length 70 >>
stream
BT (SEGREDO_DA_PAGINA_1_NATIVA) Tj ET
endstream
endobj
7 0 obj
<< /Length 90 >>
stream
BT [ (Pro) -10 (ces) 5 (so) -20 ( ) (Ad) -5 (mi) 0 (nis) 0 (tra) 0 (ti) 0 (vo) ] TJ ET
endstream
endobj
8 0 obj
<< /Length 20 >>
stream
q /Im1 Do Q
endstream
endobj
%%EOF`;

    const ocrMap = await executeHeadlessOcr(Buffer.from(pdfRaw, "latin1"), [2, 3]);
    const p2Lines = ocrMap.get(2) ?? [];
    const p3Lines = ocrMap.get(3) ?? [];

    expect(p2Lines.join(" ")).toContain("Processo Administrativo");
    expect(p2Lines.join(" ")).not.toContain("SEGREDO_DA_PAGINA_1_NATIVA");
    expect(p3Lines).toEqual([]);
  });

  it("B2. Guard anti-pulverização descarta texto fragmentado e PDF multi-página com /ObjStm não vaza", async () => {
    const pulverized = ["Pro", "ces", "so", "de", "Li", "ci", "ta", "cao", "2026", "OK"];
    expect(evaluateOcrTextSanity(pulverized).ok).toBe(false);

    const objStmPdf = `%PDF-1.5
1 0 obj
<< /Type /ObjStm /N 2 /First 10 /Length 60 >>
stream
BT (CONTEUDO_OUTRA_PAGINA_CONFIDENCIAL) Tj ET
endstream
endobj
2 0 obj
<< /Type /Pages /Count 5 >>
endobj
%%EOF`;
    const res = await executeHeadlessOcr(Buffer.from(objStmPdf, "latin1"), [3]);
    expect(res.has(3)).toBe(false);
  });

  it("A3. Gráficos embutidos (coverage ~0.60) com linhas finas coloridas RGB(120,170,220) e mesma dimensão W×H são preservados", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const w = 260;
    const h = 200;

    const makeThinLineChartRgb = (yLine: number, r: number, g: number, b: number) => {
      const buf = new Uint8Array(w * h * 3);
      buf.fill(255);
      // Linha fina horizontal de 2 px no miolo sobre fundo branco puro
      for (let x = 20; x < w - 20; x++) {
        for (let dy = 0; dy < 2; dy++) {
          const idx = ((yLine + dy) * w + x) * 3;
          buf[idx] = r;
          buf[idx + 1] = g;
          buf[idx + 2] = b;
        }
      }
      return buf;
    };

    // Verifica também diretamente a sensibilidade cromática de isHollowBorderBackgroundRgba
    const rgbaThin = new Uint8Array(w * h * 4);
    rgbaThin.fill(255);
    for (let x = 40; x < w - 40; x++) {
      for (let dy = 0; dy < 2; dy++) {
        const idx = ((100 + dy) * w + x) * 4;
        rgbaThin[idx] = 120;
        rgbaThin[idx + 1] = 170;
        rgbaThin[idx + 2] = 220;
        rgbaThin[idx + 3] = 255;
      }
    }
    expect(isHollowBorderBackgroundRgba(rgbaThin, w, h)).toBe(false);

    const chart1Ref = doc.context.register(
      doc.context.flateStream(makeThinLineChartRgb(90, 120, 170, 220), {
        Type: "XObject",
        Subtype: "Image",
        Width: w,
        Height: h,
        ColorSpace: "DeviceRGB",
        BitsPerComponent: 8,
      })
    );
    const chart2Ref = doc.context.register(
      doc.context.flateStream(makeThinLineChartRgb(120, 160, 160, 160), {
        Type: "XObject",
        Subtype: "Image",
        Width: w,
        Height: h,
        ColorSpace: "DeviceRGB",
        BitsPerComponent: 8,
      })
    );

    const refs = [chart1Ref, chart2Ref];
    for (let i = 0; i < refs.length; i++) {
      const page = doc.addPage([595, 842]);
      const res = page.node.Resources();
      res?.set(doc.context.obj("XObject") as any, doc.context.obj({ ChartImg: refs[i] }));
      // Texto curto + gráfico cobrindo ~60% (500 x 600 / 501000 ≈ 0.60)
      page.drawText(`Figura ${i + 1} - Serie temporal ARIMA para o ORGAO_CONTRATANTE.`, {
        x: 40,
        y: 800,
        size: 11,
        font,
        color: rgb(0, 0, 0),
      });
      page.node.set(
        doc.context.obj("Contents") as any,
        doc.context.register(
          doc.context.flateStream(
            `q 500 0 0 600 45 120 cm /ChartImg Do Q\nBT /F1 11 Tf 40 800 Td (Figura ${i + 1} - Serie temporal ARIMA para o ORGAO_CONTRATANTE.) Tj ET`
          )
        )
      );
    }

    const extraction = await extractPdfPages(Buffer.from(await doc.save()));
    expect(extraction.extracted_images?.length).toBe(2);
  });

  it("A4. Print de ofício de fundo claro (coverage >= 0.80) com linhas finas de tinta no miolo segue escaneado e extraído", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const w = 240;
    const h = 320;
    const printRgb = new Uint8Array(w * h * 3);
    printRgb.fill(250); // fundo claro
    // Simula poucas linhas finas de texto escuro/cinza (2 px altura) no miolo central
    for (const yLine of [110, 140, 170]) {
      for (let x = 50; x < 190; x++) {
        for (let dy = 0; dy < 2; dy++) {
          const idx = ((yLine + dy) * w + x) * 3;
          printRgb[idx] = 60;
          printRgb[idx + 1] = 60;
          printRgb[idx + 2] = 60;
        }
      }
    }
    const imgRef = doc.context.register(
      doc.context.flateStream(printRgb, {
        Type: "XObject",
        Subtype: "Image",
        Width: w,
        Height: h,
        ColorSpace: "DeviceRGB",
        BitsPerComponent: 8,
      })
    );

    const page = doc.addPage([595, 842]);
    page.node.Resources()?.set(doc.context.obj("XObject") as any, doc.context.obj({ PrintImg: imgRef }));
    page.drawText("Cabecalho nativo do ORGAO_CONTRATANTE.", {
      x: 40,
      y: 810,
      size: 10,
      font,
      color: rgb(0, 0, 0),
    });
    // Cobertura ~85% (>= 0.75)
    page.node.set(
      doc.context.obj("Contents") as any,
      doc.context.register(
        doc.context.flateStream(
          `q 550 0 0 770 22 25 cm /PrintImg Do Q\nBT /F1 10 Tf 40 810 Td (Cabecalho nativo do ORGAO_CONTRATANTE.) Tj ET`
        )
      )
    );

    const extraction = await extractPdfPages(Buffer.from(await doc.save()));
    expect(extraction.scanned_pages_detected).toContain(1);
    expect(extraction.hybrid_scan_pages).toContain(1);
    expect(extraction.extracted_images?.length).toBe(1);
  });

  it("B3. Assert 19.1: PDF 4 págs. plain-text com /Resources << /Font << ... >> >> (Pág. 2 vazia + Pág. 3 com 19 chars)", async () => {
    const buf = createSyntheticPdfBuffer([
      ["Clausula Primeira do Edital do ORGAO_CONTRATANTE com texto nativo completo e valido."],
      [],
      ["Scan Pg.3 - Rubrica"],
      ["Clausula Final de encerramento formal do documento do ORGAO_CONTRATANTE."],
    ]);

    const extraction = await extractPdfPages(buf);
    expect(extraction.scanned_pages_detected).toContain(2);
    expect(extraction.scanned_pages_detected).toContain(3);
    expect(extraction.ocr_applied).toBe(true);
    expect(extraction.ocr_pages).toContain(3);

    const p2 = extraction.pages.find((p) => p.pageNumber === 2);
    const p3 = extraction.pages.find((p) => p.pageNumber === 3);
    expect(p2?.lines.length ?? 0).toBe(0);
    expect(p2?.lines.map((l) => l.text).join(" ") ?? "").not.toContain("Clausula Primeira");
    expect(p2?.lines.map((l) => l.text).join(" ") ?? "").not.toContain("Clausula Final");
    expect(p3?.lines.map((l) => l.text).join(" ") ?? "").toContain("Scan Pg.3 - Rubrica");
    expect(extraction.ocr_pages).not.toContain(2);
  });
});
