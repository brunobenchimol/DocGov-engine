// ============================================================================
// Descoberta de 2 Slots PNCP Longos Multi-Órgão com Camada Textual Real (v2.0.7)
// scripts/discover_cartography_slots.ts
// ============================================================================

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractPdfPages } from "../src/utils/pdf.ts";

const TIMEOUT_MS = 15000;
const MAX_BYTES = 12 * 1024 * 1024;
const USER_AGENT = "docgov-engine (real-corpus-cartography-discovery)";
const sha256 = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const fmtDate = (d: Date): string => d.toISOString().slice(0, 10).replace(/-/g, "");
const isPdf = (b: Buffer): boolean =>
  b.length >= 5 && b.subarray(0, 5).toString("latin1") === "%PDF-";

function extractCnpjFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const m = url.match(/\/orgaos\/(\d{14})\//);
  return m?.[1];
}

async function fetchBuffer(url: string, accept = "*/*"): Promise<{ ok: boolean; buf: Buffer }> {
  try {
    const res = await fetch(url, {
      headers: { Accept: accept, "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "follow",
    });
    if (!res.ok) return { ok: false, buf: Buffer.alloc(0) };
    const ab = await res.arrayBuffer();
    if (ab.byteLength > MAX_BYTES) return { ok: false, buf: Buffer.alloc(0) };
    return { ok: true, buf: Buffer.from(ab) };
  } catch {
    return { ok: false, buf: Buffer.alloc(0) };
  }
}

async function fetchJson(url: string): Promise<any | null> {
  const res = await fetchBuffer(url, "application/json, */*");
  if (!res.ok) return null;
  try {
    return JSON.parse(res.buf.toString("utf-8"));
  } catch {
    return null;
  }
}

async function collectCandidateUrls(
  kind: "edital" | "arp_contract",
  excludedCnpjs: Set<string>
): Promise<Array<{ url: string; cnpj: string }>> {
  const out: Array<{ url: string; cnpj: string }> = [];
  const seenCnpj = new Set<string>(excludedCnpjs);
  const now = new Date();
  const d30 = new Date(now.getTime() - 30 * 86400_000);

  const listEndpoints =
    kind === "edital"
      ? [
          `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmtDate(d30)}&dataFinal=${fmtDate(now)}&codigoModalidadeContratacao=6&pagina=1&tamanhoPagina=50`,
          `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmtDate(d30)}&dataFinal=${fmtDate(now)}&codigoModalidadeContratacao=6&pagina=2&tamanhoPagina=50`,
        ]
      : [
          `https://pncp.gov.br/api/consulta/v1/atas?dataInicial=${fmtDate(d30)}&dataFinal=${fmtDate(now)}&pagina=1&tamanhoPagina=50`,
          `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${fmtDate(d30)}&dataFinal=${fmtDate(now)}&pagina=1&tamanhoPagina=50`,
        ];

  for (const ep of listEndpoints) {
    const data = await fetchJson(ep);
    const rows = Array.isArray(data?.data) ? data.data : [];
    for (const row of rows) {
      const cnpj = String(row?.orgaoEntidade?.cnpj || "").replace(/\D/g, "");
      if (!cnpj || cnpj.length !== 14 || seenCnpj.has(cnpj)) continue;
      let arqUrl: string;
      if (kind === "edital") {
        const ano = row?.anoCompra;
        const seq = row?.sequencialCompra;
        if (!ano || !seq) continue;
        arqUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${seq}/arquivos`;
      } else if (ep.includes("/atas")) {
        if (!row?.anoAta || !row?.sequencialAta) continue;
        arqUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/atas/${row.anoAta}/${row.sequencialAta}/arquivos`;
      } else {
        if (!row?.anoContrato || !row?.sequencialContrato) continue;
        arqUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/contratos/${row.anoContrato}/${row.sequencialContrato}/arquivos`;
      }
      const files = await fetchJson(arqUrl);
      if (!Array.isArray(files) || files.length === 0) continue;
      for (const f of files.slice(0, 3)) {
        const seqDoc = f?.sequencialDocumento ?? f?.id ?? 1;
        const fUrl =
          typeof f?.url === "string" && f.url.startsWith("http")
            ? f.url
            : `${arqUrl}/${seqDoc}`;
        if (!fUrl.toLowerCase().includes(".zip")) {
          out.push({ url: fUrl, cnpj });
          seenCnpj.add(cnpj);
          break;
        }
      }
      if (out.length >= 25) return out;
    }
  }
  return out;
}

async function discoverSingleSlot(params: {
  slotKey: "pncp_long_edital_tr" | "pncp_arp_or_contract";
  fileName: string;
  kind: "edital" | "arp_contract";
  minPages: number;
  cacheDir: string;
  excludedCnpjs: Set<string>;
}): Promise<Record<string, unknown> | null> {
  const candidates = await collectCandidateUrls(params.kind, params.excludedCnpjs);
  let tested = 0;
  for (const cand of candidates) {
    if (tested >= 20) break;
    const res = await fetchBuffer(cand.url, "application/pdf, */*");
    if (!res.ok || !isPdf(res.buf)) continue;
    tested++;
    try {
      const ext = await extractPdfPages(res.buf, {
        skipImageExtraction: true,
        skipForensicMeta: true,
      });
      const visibleChars = ext.lines.reduce((acc, l) => acc + l.text.trim().length, 0);
      const scannedCount = ext.scanned_pages_detected?.length ?? 0;
      const scannedRatio = ext.pageCount > 0 ? scannedCount / ext.pageCount : 1;
      if (ext.pageCount >= params.minPages && visibleChars >= 500 && scannedRatio <= 0.3) {
        const hash = sha256(res.buf);
        writeFileSync(join(params.cacheDir, params.fileName), res.buf);
        params.excludedCnpjs.add(cand.cnpj);
        console.log(
          `  ✅ ${params.slotKey}: ${ext.pageCount} págs., ${visibleChars} chars, CNPJ=${cand.cnpj}`
        );
        return {
          url: cand.url,
          file_name: params.fileName,
          sha256: hash,
          expected_magic: "%PDF-",
          org_cnpj: cand.cnpj,
          page_count: ext.pageCount,
          visible_chars: visibleChars,
        };
      }
    } catch {
      // Pula PDFs malformados ou protegidos
    }
  }
  return null;
}

export async function discoverCartographySlots(
  slots: Record<string, any>,
  cacheDir: string,
  forceRefresh: boolean
): Promise<void> {
  const needEdital = forceRefresh || !slots.pncp_long_edital_tr?.url;
  const needArp = forceRefresh || !slots.pncp_arp_or_contract?.url;
  if (!needEdital && !needArp) return;

  console.log("🔎 [4/4] Buscando 2 PDFs PNCP longos multi-órgão com camada textual real...");
  const excludedCnpjs = new Set<string>();
  for (const existing of [slots.pades_single_icp, slots.pades_cosigned_or_ltv]) {
    const cnpj = existing?.org_cnpj || extractCnpjFromUrl(existing?.url);
    if (cnpj) excludedCnpjs.add(cnpj);
  }
  if (!needEdital) {
    const cnpj = slots.pncp_long_edital_tr?.org_cnpj || extractCnpjFromUrl(slots.pncp_long_edital_tr?.url);
    if (cnpj) excludedCnpjs.add(cnpj);
  }
  if (!needArp) {
    const cnpj = slots.pncp_arp_or_contract?.org_cnpj || extractCnpjFromUrl(slots.pncp_arp_or_contract?.url);
    if (cnpj) excludedCnpjs.add(cnpj);
  }

  if (needEdital) {
    const found = await discoverSingleSlot({
      slotKey: "pncp_long_edital_tr",
      fileName: "pncp_long_edital_tr.pdf",
      kind: "edital",
      minPages: 15,
      cacheDir,
      excludedCnpjs,
    });
    if (found) slots.pncp_long_edital_tr = found;
  }

  if (needArp) {
    const found = await discoverSingleSlot({
      slotKey: "pncp_arp_or_contract",
      fileName: "pncp_arp_or_contract.pdf",
      kind: "arp_contract",
      minPages: 5,
      cacheDir,
      excludedCnpjs,
    });
    if (found) slots.pncp_arp_or_contract = found;
  }
}
