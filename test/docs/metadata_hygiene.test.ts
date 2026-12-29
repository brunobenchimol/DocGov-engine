import { describe, expect, test, afterAll } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import JSZip from "jszip";
import { processDocument, formatFillDocxTemplateSyntheticResult } from "../../src/tools/fill_template.ts";
import {
  generateAuditDocx,
  formatGenerateAuditDocxSyntheticResult,
  compileAttackChallengeDocx,
  compileDefenseCounterReasoningDocx,
} from "../../src/tools/audit.ts";
import { generateTechnicalNoteDocx, formatTechnicalNoteSyntheticResult } from "../../src/tools/technical_note.ts";
import { extractDocxForensicMetaFromBuffer } from "../../src/utils/pdf/docx_forensic_meta.ts";
import { detectCrossDocumentForensicCollisions } from "../../src/utils/pdf/forensic_cross_audit.ts";
import {
  assertDocxMetadataHygiene,
  parseCliMetadataHygieneFlags,
  resolveWorkspaceTotalTimeMinutes,
} from "../../src/utils/openxml/metadata_hygiene_contract.ts";
import { evaluateBiddingProposals } from "../../src/bidding/evaluate_bidding_proposals.ts";
import { handleCallTool } from "../../src/mcp/server.ts";

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const BIN_SCRIPT = resolve(import.meta.dir, "..", "..", "src", "bin.ts");
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const d of tempDirs) {
    try { rmSync(d, { recursive: true, force: true }); } catch {}
  }
});

async function buildDirtyDonorTemplate(opts?: {
  includeComments?: boolean;
  includePeople?: boolean;
  includeCustom?: boolean;
}): Promise<Buffer> {
  const zip = new JSZip();
  const ov = [
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
    '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>',
    opts?.includeCustom ? '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>' : "",
    opts?.includeComments ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/><Override PartName="/word/commentsExtended.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml"/>' : "",
    opts?.includePeople ? '<Override PartName="/word/people.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.people+xml"/>' : "",
  ].join("");
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${ov}</Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>${opts?.includeCustom ? '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>' : ""}</Relationships>`);
  const dr = [
    '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>',
    opts?.includeComments ? '<Relationship Id="rIdComments" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/><Relationship Id="rIdCommentsExt" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/>' : "",
    opts?.includePeople ? '<Relationship Id="rIdPeople" Type="http://schemas.microsoft.com/office/2011/relationships/people" Target="people.xml"/>' : "",
  ].join("");
  zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${dr}</Relationships>`);
  zip.file("docProps/core.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Minuta Base</dc:title><dc:creator>Autor Doador Secreto</dc:creator><cp:lastModifiedBy>Editor Anterior</cp:lastModifiedBy><cp:keywords>vazamento</cp:keywords><cp:revision>42</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">2020-01-01T10:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2025-05-01T10:00:00Z</dcterms:modified></cp:coreProperties>`);
  zip.file("docProps/app.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Canva</Application><Company>Consultoria Externa Ltda</Company><Manager>Gerente X</Manager><Template>Timbrado_Doador.dotx</Template><TotalTime>9999</TotalTime></Properties>`);
  if (opts?.includeCustom) {
    zip.file("docProps/custom.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="DMS_ID"><vt:lpwstr xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">SECRET-999</vt:lpwstr></property></Properties>`);
  }
  zip.file("word/settings.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="${W_NS}"><w:zoom w:percent="100"/><w:rsids><w:rsidRoot w:val="00AF1234"/><w:rsid w:val="00AF1234"/><w:rsid w:val="00AA0001"/><w:rsid w:val="00AA0002"/><w:rsid w:val="00AA0003"/></w:rsids></w:settings>`);
  zip.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W_NS}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`);
  const cm = opts?.includeComments
    ? `<w:commentRangeStart w:id="4"/><w:r w:rsidR="00AA0001"><w:t>Texto com comentario</w:t></w:r><w:commentRangeEnd w:id="4"/><w:r><w:commentReference w:id="4"/></w:r>`
    : `<w:r w:rsidR="00AA0001"><w:t>Texto base</w:t></w:r>`;
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}"><w:body><w:p w:rsidR="00AA0001" w:rsidP="00AA0002">${cm}</w:p><w:p w:rsidR="00AA0003"><w:r><w:t>{{objeto}}</w:t></w:r></w:p><w:p w:rsidR="00AA0004"><w:r><w:t>Clausula final de referencia.</w:t></w:r></w:p></w:body></w:document>`);
  if (opts?.includeComments) {
    zip.file("word/comments.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="${W_NS}"><w:comment w:id="4" w:author="Pessoa Doadora" w:initials="PD" w:date="2025-01-01T00:00:00Z"><w:p w:rsidR="00AA0005"><w:r><w:t>Observacao antiga do doador</w:t></w:r></w:p></w:comment></w:comments>`);
    zip.file("word/commentsExtended.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w15:commentsEx xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"/>`);
  }
  if (opts?.includePeople) {
    zip.file("word/people.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w15:people xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"><w15:person w15:author="Pessoa Doadora"/></w15:people>`);
  }
  return zip.generateAsync({ type: "nodebuffer" });
}

describe("v2.0.3 — Higienizador / Anonimizador de Metadados OpenXML (.docx)", () => {
  test("1. Retrocompatibilidade total: metadata_hygiene omitido preserva legado e SUMMARY", async () => {
    const dir = makeTempDir("docgov-hygiene-legacy-");
    const tplPath = join(dir, "tpl.docx");
    const stPath = join(dir, "state.json");
    const outPath = join(dir, "cases", "legacy", "output", "out.docx");
    writeFileSync(tplPath, await buildDirtyDonorTemplate());
    writeFileSync(stPath, JSON.stringify({ objeto: "Objeto legado" }));

    const res = await processDocument(tplPath, stPath, outPath, { autoInspect: false });
    expect(res.metadata_hygiene_profile).toBeUndefined();
    expect(res.metadata_hygiene_total_time_minutes).toBeUndefined();
    const synthetic = formatFillDocxTemplateSyntheticResult(res, dir);
    expect(synthetic.metadata_hygiene_profile).toBeUndefined();
    expect(synthetic.metadata_hygiene_total_time_minutes).toBeUndefined();

    const meta = await extractDocxForensicMetaFromBuffer(readFileSync(outPath));
    expect(meta.author).toBe("Autor Doador Secreto");
    expect(meta.rsid_root).toBe("00AF1234");
  });

  test("2. Perfil clean remove autoria, Company, Template, Application, custom.xml e w:rsid* doador", async () => {
    const dir = makeTempDir("docgov-hygiene-clean-");
    const tplPath = join(dir, "tpl.docx");
    const stPath = join(dir, "state.json");
    const outPath = join(dir, "cases", "caso_clean", "output", "limpo.docx");
    writeFileSync(tplPath, await buildDirtyDonorTemplate({ includeCustom: true }));
    writeFileSync(stPath, JSON.stringify({ objeto: "Objeto limpo" }));

    const res = await processDocument(tplPath, stPath, outPath, {
      autoInspect: false,
      metadataHygiene: { profile: "clean", total_time_minutes: 0 },
    });
    expect(res.metadata_hygiene_profile).toBe("clean");
    expect(res.metadata_hygiene_total_time_minutes).toBe(0);
    const synthetic = formatFillDocxTemplateSyntheticResult(res, dir);
    expect(synthetic.metadata_hygiene_profile).toBe("clean");
    expect(synthetic.metadata_hygiene_total_time_minutes).toBe(0);
    expect(Buffer.byteLength(JSON.stringify(synthetic), "utf-8")).toBeLessThan(1024);

    const buf = readFileSync(outPath);
    const meta = await extractDocxForensicMetaFromBuffer(buf);
    expect(meta.title).toBeNull();
    expect(meta.author).toBeNull();
    expect(meta.last_modified_by).toBeNull();
    expect(meta.company).toBeNull();
    expect(meta.creator_tool).toBeNull();
    expect(meta.template).toBeNull();
    expect(meta.revision_count).toBe(1);
    expect(meta.editing_software_traces).toEqual([]);
    expect(meta.rsid_root).toMatch(/^[0-9A-F]{8}$/);
    expect(meta.rsid_root).not.toBe("00AF1234");
    expect(meta.rsid_root).not.toBe("00000000");
    expect(meta.rsid_unique_count).toBeUndefined();

    const zip = await JSZip.loadAsync(buf);
    expect(zip.file("docProps/custom.xml")).toBeNull();
    const coreXml = await zip.file("docProps/core.xml")!.async("string");
    expect(coreXml).not.toContain("<dc:title");
    expect(coreXml).not.toContain("<dc:subject");
    expect(coreXml).not.toContain("<dc:description");
    expect(coreXml).not.toContain("<cp:keywords");
    const appXml = await zip.file("docProps/app.xml")!.async("string");
    expect(appXml).toContain("<TotalTime>0</TotalTime>");
    expect(appXml).not.toContain("Microsoft Office Word");
    expect(appXml).not.toContain("Canva");
  });

  test("3. Prova cruzada anti-conluio: 2 .docx do mesmo doador não disparam RSID clone collision", async () => {
    const dir = makeTempDir("docgov-hygiene-cross-");
    const tplPath = join(dir, "doador.docx");
    const stPath = join(dir, "state.json");
    const outA = join(dir, "cases", "cross", "output", "proposta_a.docx");
    const outB = join(dir, "cases", "cross", "output", "proposta_b.docx");
    writeFileSync(tplPath, await buildDirtyDonorTemplate());
    writeFileSync(stPath, JSON.stringify({ objeto: "Proposta independente" }));

    await processDocument(tplPath, stPath, outA, { autoInspect: false, metadataHygiene: { profile: "clean" } });
    await processDocument(tplPath, stPath, outB, { autoInspect: false, metadataHygiene: { profile: "clean" } });

    const metaA = await extractDocxForensicMetaFromBuffer(readFileSync(outA));
    const metaB = await extractDocxForensicMetaFromBuffer(readFileSync(outB));
    expect(metaA.rsid_root).not.toBe(metaB.rsid_root);
    expect(detectCrossDocumentForensicCollisions([
      { fileName: "proposta_a.docx", forensicMeta: metaA },
      { fileName: "proposta_b.docx", forensicMeta: metaB },
    ])).toEqual([]);

    const evalRes = await evaluateBiddingProposals(
      {
        process_id: "PROC-HYGIENE-NO-CLONE",
        competing_proposals_meta: [
          { bidder_name: "EMPRESA_A", proposal_pdf_path: outA },
          { bidder_name: "EMPRESA_B", proposal_pdf_path: outB },
        ],
      },
      { outputDir: dir, compilationMode: "NONE" }
    );
    expect(evalRes.dossier.blocking_tags).not.toContain("[FORENSIC_DOCX_RSID_CLONE_COLLUSION_BLOCK]");
  });

  test("4. Perfil institutional aplica creator/company e mantém created/modified coerentes com TotalTime", async () => {
    const dir = makeTempDir("docgov-hygiene-inst-");
    const tplPath = join(dir, "tpl.docx");
    const stPath = join(dir, "state.json");
    const outPath = join(dir, "cases", "inst", "output", "oficial.docx");
    writeFileSync(tplPath, await buildDirtyDonorTemplate());
    writeFileSync(stPath, JSON.stringify({ objeto: "Ato institucional" }));

    await processDocument(tplPath, stPath, outPath, {
      autoInspect: false,
      metadataHygiene: { profile: "institutional", creator: "Equipe de Planejamento", company: "ORGAO_CONTRATANTE", total_time_minutes: 42 },
    });

    const instBuf = readFileSync(outPath);
    const meta = await extractDocxForensicMetaFromBuffer(instBuf);
    expect(meta.title).toBeNull();
    expect(meta.author).toBe("Equipe de Planejamento");
    expect(meta.last_modified_by).toBe("Equipe de Planejamento");
    expect(meta.company).toBe("ORGAO_CONTRATANTE");
    expect(meta.creator_tool).toBeNull();
    expect(meta.template).toBeNull();
    expect(Math.round((Date.parse(meta.mod_date_iso!) - Date.parse(meta.creation_date_iso!)) / 60_000)).toBe(42);
    const instCoreXml = await (await JSZip.loadAsync(instBuf)).file("docProps/core.xml")!.async("string");
    expect(instCoreXml).not.toContain("<dc:title");
    expect(instCoreXml).not.toContain("<dc:subject");
    expect(instCoreXml).not.toContain("<dc:description");
    expect(instCoreXml).not.toContain("<cp:keywords");
  });

  test("5. TotalTime automático varre APENAS state/ (incluindo state/context.json) e output/, ignorando context.json na raiz, com clamp [1, 480]", () => {
    const root = makeTempDir("docgov-hygiene-time-");
    const caseDir = join(root, "cases", "caso_tempo");
    const [inputsDir, templatesDir, stateDir, outputDir] = ["inputs", "templates", "state", "output"].map((s) => join(caseDir, s));
    for (const d of [inputsDir, templatesDir, stateDir, outputDir]) mkdirSync(d, { recursive: true });

    const nowMs = Date.UTC(2026, 11, 26, 15, 0, 0);
    const oldDonor = new Date(nowMs - 10 * 24 * 60 * 60_000);
    const inputFile = join(inputsDir, "edital_antigo.pdf");
    const tplFile = join(templatesDir, "tpl_antigo.docx");
    const rootContextFile = join(caseDir, "context.json");
    const stateContextFile = join(stateDir, "context.json");
    const stateFile = join(stateDir, "estado_caso.json");
    const outFile = join(outputDir, "minuta.docx");
    writeFileSync(inputFile, "x");
    writeFileSync(tplFile, "x");
    writeFileSync(rootContextFile, "{}");
    writeFileSync(stateFile, "{}");
    utimesSync(inputFile, oldDonor, oldDonor);
    utimesSync(tplFile, oldDonor, oldDonor);
    utimesSync(rootContextFile, new Date(nowMs - 300 * 60_000), new Date(nowMs - 300 * 60_000));
    utimesSync(stateFile, new Date(nowMs - 90 * 60_000), new Date(nowMs - 90 * 60_000));

    // Zero fallback legado: context.json na raiz (300 min) é ignorado
    expect(resolveWorkspaceTotalTimeMinutes(outFile, nowMs)).toBe(90);
    // state/context.json (200 min) é considerado automaticamente
    writeFileSync(stateContextFile, "{}");
    utimesSync(stateContextFile, new Date(nowMs - 200 * 60_000), new Date(nowMs - 200 * 60_000));
    expect(resolveWorkspaceTotalTimeMinutes(outFile, nowMs)).toBe(200);
    utimesSync(stateFile, new Date(nowMs - 1000 * 60_000), new Date(nowMs - 1000 * 60_000));
    expect(resolveWorkspaceTotalTimeMinutes(outFile, nowMs)).toBe(480);
    expect(resolveWorkspaceTotalTimeMinutes(join(root, "solto.docx"), nowMs)).toBe(1);
  });

  test("6. Política de comentários: keep (sem DocGov/DG), anonymize (Revisor/RV) e strip (fail-fast + expurgo)", async () => {
    const dir = makeTempDir("docgov-hygiene-comments-");
    const tplPath = join(dir, "tpl_comments.docx");
    const stPath = join(dir, "state_comments.json");
    writeFileSync(tplPath, await buildDirtyDonorTemplate({ includeComments: true, includePeople: true }));
    writeFileSync(stPath, JSON.stringify({
      objeto: "Clausula nova auditada.",
      _comments: [{ anchor_text: "Clausula nova", text: "Comentario residual do JSON." }],
    }));

    const outKeep = join(dir, "cases", "c", "output", "keep.docx");
    await processDocument(tplPath, stPath, outKeep, {
      autoInspect: false,
      comments: [{ anchor_text: "Clausula final", text: "Revisao tecnica." }],
      metadataHygiene: { profile: "clean", comments_policy: "keep" },
    });
    const keepXml = await (await JSZip.loadAsync(readFileSync(outKeep))).file("word/comments.xml")!.async("string");
    expect(keepXml).toContain('w:author="Revisor"');
    expect(keepXml).toContain('w:initials="RV"');
    expect(keepXml).not.toContain('w:author="DocGov"');
    expect(keepXml).not.toContain('w:initials="DG"');

    const outAnon = join(dir, "cases", "c", "output", "anon.docx");
    await processDocument(tplPath, stPath, outAnon, {
      autoInspect: false,
      comments: [{ anchor_text: "Clausula final", author: "Bruno Secreto", text: "Manter texto." }],
      metadataHygiene: { profile: "clean", comments_policy: "anonymize" },
    });
    const anonZip = await JSZip.loadAsync(readFileSync(outAnon));
    expect(anonZip.file("word/people.xml")).toBeNull();
    const anonXml = await anonZip.file("word/comments.xml")!.async("string");
    expect(anonXml).toContain("Observacao antiga do doador");
    expect(anonXml).toContain("Manter texto.");
    expect(anonXml).not.toContain("Pessoa Doadora");
    expect(anonXml).not.toContain("Bruno Secreto");
    expect(anonXml).toContain('w:author="Revisor"');
    expect(anonXml).toContain('w:initials="RV"');

    await expect(processDocument(tplPath, stPath, join(dir, "cases", "c", "output", "conflict.docx"), {
      autoInspect: false,
      comments: [{ anchor_text: "Clausula final", text: "Conflito!" }],
      metadataHygiene: { profile: "clean", comments_policy: "strip" },
    })).rejects.toThrow(/Conflito em fill_docx_template/);

    const outStrip = join(dir, "cases", "c", "output", "strip.docx");
    const stripRes = await processDocument(tplPath, stPath, outStrip, {
      autoInspect: false,
      metadataHygiene: { profile: "clean", comments_policy: "strip" },
    });
    expect(stripRes.comments_count).toBeUndefined();
    const stripZip = await JSZip.loadAsync(readFileSync(outStrip));
    expect(stripZip.file("word/comments.xml")).toBeNull();
    expect(stripZip.file("word/commentsExtended.xml")).toBeNull();
    expect(stripZip.file("word/people.xml")).toBeNull();
    const stripDocXml = await stripZip.file("word/document.xml")!.async("string");
    expect(stripDocXml).not.toContain("commentRangeStart");
    expect(stripDocXml).not.toContain("commentRangeEnd");
    expect(stripDocXml).not.toContain("commentReference");
    expect(await stripZip.file("word/_rels/document.xml.rels")!.async("string")).not.toContain("comments");
  });

  test("7. Validação fail-fast de unknown_keys, contradições e comments_policy fora de fill_docx_template", async () => {
    expect(() => assertDocxMetadataHygiene({ profile: "clean", totalTime: 5 }, { allowCommentsPolicy: true })).toThrow(/unknown_keys/);
    expect(() => assertDocxMetadataHygiene({ profile: "clean", creator: "Fulano" }, { allowCommentsPolicy: true })).toThrow(/creator/);
    expect(() => assertDocxMetadataHygiene({ profile: "institutional" }, { allowCommentsPolicy: true })).toThrow(/creator/);
    expect(() => assertDocxMetadataHygiene({ profile: "clean", total_time_minutes: -1 }, { allowCommentsPolicy: true })).toThrow(/total_time_minutes/);
    expect(() => assertDocxMetadataHygiene({ profile: "clean", total_time_minutes: 525_601 }, { allowCommentsPolicy: true })).toThrow(/total_time_minutes/);
    expect(() => assertDocxMetadataHygiene({ profile: "clean", comments_policy: "strip" }, { allowCommentsPolicy: false })).toThrow(/unknown_keys/);
    expect(() => parseCliMetadataHygieneFlags(["--hygiene-profile", "clean", "--hygiene-total-time", "abc"], { allowCommentsPolicy: true })).toThrow(/inteiro/);

    const mcpErr = await handleCallTool("generate_audit_docx", {
      auditJsonPath: "inexistente.json",
      outputPath: "cases/x/output/p.docx",
      metadata_hygiene: { profile: "clean", comments_policy: "strip" },
    }, ["docs"]);
    expect((mcpErr as any).isError).toBe(true);
    expect((mcpErr as any).content[0].text).toContain("unknown_keys");
  });

  test("8. Compiladores from-scratch (audit, technical_note, tactical_compiler) + smoke CLI --hygiene-*", async () => {
    const dir = makeTempDir("docgov-hygiene-scratch-");
    const caseOut = join(dir, "cases", "scratch", "output");
    mkdirSync(caseOut, { recursive: true });

    const auditJson = join(dir, "audit.json");
    writeFileSync(auditJson, JSON.stringify({ processo_id: "PROC-001", resumo_executivo: "Resumo ok.", apontamentos: [] }));
    const auditOut = join(caseOut, "parecer.docx");
    const auditRes = await generateAuditDocx(auditJson, auditOut, {
      metadataHygiene: { profile: "institutional", creator: "Auditor", company: "ORGAO_A", total_time_minutes: 12 },
    });
    expect(formatGenerateAuditDocxSyntheticResult(auditRes, dir).metadata_hygiene_profile).toBe("institutional");

    const noteOut = join(caseOut, "nota.docx");
    const noteRes = await generateTechnicalNoteDocx({
      processo_id: "PROC-001",
      orgao_entidade: "ORGAO_A",
      artefato_auditado: "TR",
      resumo_executivo: "Evolucao.",
      quadro_evolucao: [{ id: "EVO-01", secao_titulo: "Prazo", tipo_alteracao: "MODIFICACAO", justificativa_tecnica: "Ajuste", fundamentacao_juridica: "Lei 14.133/2021" }],
    }, noteOut, { metadataHygiene: { profile: "clean", total_time_minutes: 7 } });
    expect(formatTechnicalNoteSyntheticResult(noteRes, dir).metadata_hygiene_total_time_minutes).toBe(7);

    const atkOut = join(caseOut, "impugnacao.docx");
    const atkRes = await compileAttackChallengeDocx({ certame_id: "PE-01", orgao_promotor: "ORGAO_A", clausulas_impugnadas: [] }, atkOut, { metadataHygiene: { profile: "clean", total_time_minutes: 5 } });
    const defOut = join(caseOut, "contrarrazoes.docx");
    await compileDefenseCounterReasoningDocx({ processo_id: "PROC-01", orgao_entidade: "ORGAO_A", apontamentos_respondidos: [] }, defOut, { metadataHygiene: { profile: "clean", total_time_minutes: 5 } });
    expect(atkRes.metadata_hygiene_profile).toBe("clean");

    for (const f of [auditOut, noteOut, atkOut, defOut]) {
      const zip = await JSZip.loadAsync(readFileSync(f));
      const coreXml = await zip.file("docProps/core.xml")!.async("string");
      expect(coreXml).not.toContain("<dc:title");
      expect(zip.file("docProps/app.xml")).not.toBeNull();
      expect(zip.file("word/settings.xml")).not.toBeNull();
      const docRels = await zip.file("word/_rels/document.xml.rels")!.async("string");
      expect(docRels).toContain("styles.xml");
      expect(docRels).toContain("settings.xml");
    }

    const tplPath = join(dir, "cli_tpl.docx");
    const stPath = join(dir, "cli_state.json");
    const cliOut = join(caseOut, "cli_clean.docx");
    writeFileSync(tplPath, await buildDirtyDonorTemplate({ includeComments: true }));
    writeFileSync(stPath, JSON.stringify({ objeto: "Via CLI" }));
    const cli = spawnSync(process.execPath, ["run", BIN_SCRIPT, "--inject", "--template", tplPath, "--state", stPath, "--out", cliOut, "--no-auto-inspect", "--hygiene-profile", "clean", "--hygiene-total-time", "25", "--hygiene-comments", "strip"], { encoding: "utf8" });
    expect(cli.status).toBe(0);
    const parsed = JSON.parse(cli.stdout.trim());
    expect(parsed.metadata_hygiene_profile).toBe("clean");
    expect(parsed.metadata_hygiene_total_time_minutes).toBe(25);
    expect(existsSync(cliOut)).toBe(true);
    expect((await JSZip.loadAsync(readFileSync(cliOut))).file("word/comments.xml")).toBeNull();
  });
});
