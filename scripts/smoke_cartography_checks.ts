// ============================================================================
// Checks Determinísticos de Cartografia Multi-Órgão (6A–6E) para smoke:real
// scripts/smoke_cartography_checks.ts
// ============================================================================

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inspectDocx } from "../src/tools/inspect.ts";
import { bootstrapCase } from "../src/tools/bootstrap.ts";
import { VISUAL_AUDIT_MAX_BYTES } from "../src/tools/inspect/audit_view_split.ts";
import { MASTER_INDEX_MAX_BYTES } from "../src/tools/bootstrap/master_index_sections.ts";

export type CartoCheckStatus = "PASS" | "FAIL" | "FALSE_POSITIVE" | "NEEDS_URL_REFRESH";
export interface CartoCheckOutcome {
  name: string;
  status: CartoCheckStatus;
  detail: string;
}

function findHeadingNoise(titles: string[]): string[] {
  return titles.filter((t) => {
    if (t.includes(" | ")) return true;
    if (/^(?:[a-z]|[ivxlcdm]+)\s*[\.\-\)]\s+/.test(t)) return true;
    if (/^\d{1,2}\s+(?:de|da|do|dias|meses|horas|anos|reais|unidades)\b/i.test(t)) return true;
    return false;
  });
}

function verifyMdLineOffsets(auditMd: string, fullContentMd: string): { total: number; bad: number } {
  const fullLines = fullContentMd.replace(/\r\n?/g, "\n").split("\n");
  const matches = Array.from(
    auditMd.matchAll(/^- \*\*(\[PAG_\d+ \| L\d+\])\*\* \(`MD:L(\d+)`\)/gm)
  );
  let bad = 0;
  for (const m of matches) {
    const coord = m[1];
    const mdLine = Number.parseInt(m[2], 10);
    const actualLine = fullLines[mdLine - 1] || "";
    const pageMatch = coord.match(/^\[PAG_(\d+)/);
    const pageLabel = pageMatch ? `Página ${pageMatch[1]}` : "";
    if (!actualLine.includes(coord) && !(pageLabel && actualLine.includes(pageLabel))) {
      bad++;
    }
  }
  return { total: matches.length, bad };
}

export async function runCartographySmokeChecks(params: {
  tmpRoot: string;
  slots: Record<string, any>;
  ensureSlotBuffer: (slotName: string, slot: any) => Promise<{ ok: boolean; buf: Buffer; reason?: string }>;
}): Promise<CartoCheckOutcome[]> {
  const { tmpRoot, slots, ensureSlotBuffer } = params;
  const outcomes: CartoCheckOutcome[] = [];
  const cartoDir = join(tmpRoot, "cartography");
  mkdirSync(cartoDir, { recursive: true });

  // 6A: Modelos DOCX PT-BR reais (AGU)
  const dA = await ensureSlotBuffer("ooxml_docx_agu_a", slots.ooxml_docx_agu_a);
  const dB = await ensureSlotBuffer("ooxml_docx_agu_b", slots.ooxml_docx_agu_b);
  if (!dA.ok || !dB.ok) {
    outcomes.push({ name: "6A. Cartografia DOCX PT-BR (AGU)", status: "NEEDS_URL_REFRESH", detail: dA.reason || dB.reason || "Indisponível" });
  } else {
    const pA = join(cartoDir, "agu_a.docx");
    const pB = join(cartoDir, "agu_b.docx");
    writeFileSync(pA, dA.buf);
    writeFileSync(pB, dB.buf);
    const rA = await inspectDocx(pA, join(cartoDir, "est_a.json"));
    const rB = await inspectDocx(pB, join(cartoDir, "est_b.json"));
    const titlesA = (rA.outline_headings || []).map((h) => h.title);
    const titlesB = (rB.outline_headings || []).map((h) => h.title);
    const noiseA = findHeadingNoise(titlesA);
    const noiseB = findHeadingNoise(titlesB);
    const ok = titlesA.length > 0 && titlesB.length > 0 && noiseA.length === 0 && noiseB.length === 0;
    outcomes.push({
      name: "6A. Cartografia DOCX PT-BR AGU (Ttulo1/styles.xml sem ruído)",
      status: ok ? "PASS" : "FAIL",
      detail: `headingsA=${titlesA.length} (noise=${noiseA.length}), headingsB=${titlesB.length} (noise=${noiseB.length})`,
    });
  }

  // 6B: PDFs PNCP existentes (<= 18 KB + zero ruído)
  const s1 = await ensureSlotBuffer("pades_single_icp", slots.pades_single_icp);
  const s2 = await ensureSlotBuffer("pades_cosigned_or_ltv", slots.pades_cosigned_or_ltv);
  if (!s1.ok || !s2.ok) {
    outcomes.push({ name: "6B. Cartografia PDFs PNCP Base", status: "NEEDS_URL_REFRESH", detail: s1.reason || s2.reason || "Indisponível" });
  } else {
    const f1 = join(cartoDir, "pades_1.pdf");
    const f2 = join(cartoDir, "pades_2.pdf");
    writeFileSync(f1, s1.buf);
    writeFileSync(f2, s2.buf);
    const i1 = await inspectDocx(f1, join(cartoDir, "est_p1.json"), true);
    const i2 = await inspectDocx(f2, join(cartoDir, "est_p2.json"), true);
    const m1 = readFileSync(i1.structural_map_path!, "utf-8");
    const m2 = readFileSync(i2.structural_map_path!, "utf-8");
    const n1 = findHeadingNoise((i1.outline_headings || []).map((h) => h.title));
    const n2 = findHeadingNoise((i2.outline_headings || []).map((h) => h.title));
    const ok =
      Buffer.byteLength(m1, "utf8") <= VISUAL_AUDIT_MAX_BYTES &&
      Buffer.byteLength(m2, "utf8") <= VISUAL_AUDIT_MAX_BYTES &&
      n1.length === 0 &&
      n2.length === 0;
    outcomes.push({
      name: "6B. Cartografia PDFs PNCP Base (<= 18 KB, sem ruído)",
      status: ok ? "PASS" : "FAIL",
      detail: `p1=${Buffer.byteLength(m1, "utf8")}B (noise=${n1.length}), p2=${Buffer.byteLength(m2, "utf8")}B (noise=${n2.length})`,
    });
  }

  // 6C: Edital/TR longo PNCP (>= 15 págs, split + panorâmico + offset_zero MD:L)
  const edLong = slots.pncp_long_edital_tr
    ? await ensureSlotBuffer("pncp_long_edital_tr", slots.pncp_long_edital_tr)
    : { ok: false, buf: Buffer.alloc(0), reason: "Slot pncp_long_edital_tr ausente no manifesto." };
  if (!edLong.ok) {
    outcomes.push({ name: "6C. Edital/TR Longo PNCP (Panorâmico + MD:L)", status: "NEEDS_URL_REFRESH", detail: edLong.reason || "Indisponível" });
  } else {
    const fLong = join(cartoDir, "edital_longo.pdf");
    writeFileSync(fLong, edLong.buf);
    const rLong = await inspectDocx(fLong, join(cartoDir, "est_long.json"), true);
    const auditMd = readFileSync(rLong.structural_map_path!, "utf-8");
    const auditBytes = Buffer.byteLength(auditMd, "utf8");
    const pageCount = rLong.page_count ?? 0;
    const lastPad = String(pageCount).padStart(3, "0");
    const hasFirst = /(?:PAG_001|P001|Página 001)/.test(auditMd);
    const hasLast = new RegExp(`(?:PAG_${lastPad}|P${lastPad}|Página ${lastPad})`).test(auditMd);
    const splitOk = Boolean(rLong.full_content_path && existsSync(rLong.full_content_path));
    const offsetCheck = splitOk
      ? verifyMdLineOffsets(auditMd, readFileSync(rLong.full_content_path!, "utf-8"))
      : { total: 0, bad: 0 };
    const noise = findHeadingNoise((rLong.outline_headings || []).map((h) => h.title));
    const ok =
      auditBytes <= VISUAL_AUDIT_MAX_BYTES &&
      hasFirst &&
      hasLast &&
      offsetCheck.bad === 0 &&
      noise.length === 0;
    outcomes.push({
      name: "6C. Edital/TR Longo PNCP (Panorâmico até última pág. + MD:L offset_zero)",
      status: ok ? "PASS" : "FAIL",
      detail: `pages=${pageCount}, map=${auditBytes}B, split=${splitOk}, first=${hasFirst}, last=${hasLast}, mdL=${offsetCheck.total} (bad=${offsetCheck.bad}), noise=${noise.length}`,
    });
  }

  // 6D: ARP ou Contrato PNCP (>= 5 págs, agnóstico)
  const arpDoc = slots.pncp_arp_or_contract
    ? await ensureSlotBuffer("pncp_arp_or_contract", slots.pncp_arp_or_contract)
    : { ok: false, buf: Buffer.alloc(0), reason: "Slot pncp_arp_or_contract ausente no manifesto." };
  if (!arpDoc.ok) {
    outcomes.push({ name: "6D. ARP/Contrato PNCP (Cartografia Agnóstica)", status: "NEEDS_URL_REFRESH", detail: arpDoc.reason || "Indisponível" });
  } else {
    const fArp = join(cartoDir, "arp_ou_contrato.pdf");
    writeFileSync(fArp, arpDoc.buf);
    const rArp = await inspectDocx(fArp, join(cartoDir, "est_arp.json"), true);
    const auditMd = readFileSync(rArp.structural_map_path!, "utf-8");
    const noise = findHeadingNoise((rArp.outline_headings || []).map((h) => h.title));
    const ok = Buffer.byteLength(auditMd, "utf8") <= VISUAL_AUDIT_MAX_BYTES && noise.length === 0;
    outcomes.push({
      name: "6D. ARP/Contrato PNCP (<= 18 KB, sem ruído léxico/tabular)",
      status: ok ? "PASS" : "FAIL",
      detail: `pages=${rArp.page_count}, headings=${rArp.outline_headings?.length || 0}, signals=${rArp.page_signals?.length || 0}, noise=${noise.length}`,
    });
  }

  // 6E: Bootstrap multi-órgão com .md de controle
  const multiDir = join(tmpRoot, "cases", "smoke_multi_org_v207");
  mkdirSync(join(multiDir, "inputs"), { recursive: true });
  if (dA.ok) writeFileSync(join(multiDir, "inputs", "agu_a.docx"), dA.buf);
  if (s1.ok) writeFileSync(join(multiDir, "inputs", "pncp_1.pdf"), s1.buf);
  if (arpDoc.ok) writeFileSync(join(multiDir, "inputs", "arp_contrato.pdf"), arpDoc.buf);
  writeFileSync(
    join(multiDir, "inputs", "nota_controle.md"),
    "# Nota Técnica de Controle\n\n## 1. Escopo\nDocumento markdown de controle multi-órgão.\n",
    "utf-8"
  );
  const boot = await bootstrapCase(multiDir);
  const masterMd = readFileSync(boot.indice_mestre_path!, "utf-8");
  const ok6E =
    Buffer.byteLength(masterMd, "utf8") <= MASTER_INDEX_MAX_BYTES &&
    masterMd.includes("**TOTAL CONSOLIDADO**") &&
    masterMd.includes("tok") &&
    (boot.inspectedText?.length ?? 0) === 1;
  outcomes.push({
    name: "6E. Bootstrap Multi-Órgão (.md + telemetria §1 <= 16 KB)",
    status: ok6E ? "PASS" : "FAIL",
    detail: `index=${Buffer.byteLength(masterMd, "utf8")}B, inspectedText=${boot.inspectedText?.length ?? 0}`,
  });

  return outcomes;
}
