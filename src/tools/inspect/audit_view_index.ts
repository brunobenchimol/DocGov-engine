// ============================================================================
// Índice Panorâmico Adaptativo (100% Páginas) e Coordenadas Exatas MD:L
// docgov-engine v2.0.7 — src/tools/inspect/audit_view_index.ts
// ============================================================================

import { sanitizeControlChars } from "../../utils/text.ts";
import { isMacroStructuralHeadingTitle } from "../../core/cartography_headings.ts";

export interface FullContentIndexEntry {
  label: string;
  startLine: number;
  endLine: number;
  pageNumber?: number;
}

export interface IndexedFullContentOutput {
  content: string;
  sectionIndex: FullContentIndexEntry[];
  coordToMdLine: Map<string, number>;
  pageToStartLine: Map<number, number>;
}

const BLOCO2_WRAPPER_RE =
  /^## Bloco 2:\s*(?:Conteúdo Integral Paginado|Conteúdo Integral Estruturado|Leitura Sequencial Integral)\b/i;

function normalizeLf(raw: string): string {
  return sanitizeControlChars((raw || "").replace(/\r\n?/g, "\n"));
}

function parsePageNumber(label: string): number | undefined {
  const m = label.match(/^P[aá]gina\s+(\d+)$/i);
  if (!m) return undefined;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) && n >= 1 ? n : undefined;
}

function shortPageCode(entry: FullContentIndexEntry, useLongPrefix: boolean): string {
  if (entry.pageNumber !== undefined) {
    const pad = String(entry.pageNumber).padStart(3, "0");
    return useLongPrefix ? `PAG_${pad}` : `P${pad}`;
  }
  const clean = entry.label.replace(/\s+/g, " ").trim();
  return clean.length <= 16 ? clean : clean.slice(0, 15) + "…";
}

/**
 * Constrói conteudo_integral_<stem>.md em passagem única (sem slice(0, 60)),
 * excluindo o wrapper "## Bloco 2: ..." da contagem e preservando offset_zero.
 * Também retorna coordToMdLine e pageToStartLine com linhas físicas 1-based exatas.
 */
export function buildIndexedFullContent(
  title: string,
  bodyRaw: string
): IndexedFullContentOutput {
  const bodyLines = normalizeLf(bodyRaw).trimEnd().split("\n");
  const rawHeadings: Array<{ label: string; startIdx: number }> = [];

  for (let i = 0; i < bodyLines.length; i++) {
    const line = bodyLines[i];
    if (BLOCO2_WRAPPER_RE.test(line)) {
      // Wrapper estrutural não consome slot no índice panorâmico
      continue;
    }
    const m = line.match(/^(#{2,3})\s+(.+?)\s*$/);
    if (m) {
      rawHeadings.push({ label: m[2].replace(/\s+/g, " ").trim(), startIdx: i });
    }
  }

  const sectionRanges: Array<{ label: string; bodyStart: number; bodyEnd: number }> = [];
  if (rawHeadings.length === 0) {
    sectionRanges.push({
      label: "Corpo Integral",
      bodyStart: 0,
      bodyEnd: Math.max(0, bodyLines.length - 1),
    });
  } else {
    for (let i = 0; i < rawHeadings.length; i++) {
      const start = rawHeadings[i].startIdx;
      const end =
        i + 1 < rawHeadings.length
          ? Math.max(start, rawHeadings[i + 1].startIdx - 1)
          : Math.max(start, bodyLines.length - 1);
      sectionRanges.push({ label: rawHeadings[i].label, bodyStart: start, bodyEnd: end });
    }
  }

  const titleLines = [`# ${title}`, ""];
  const indexHeaderCount = 1 + sectionRanges.length + 1;
  const lineOffset = titleLines.length + indexHeaderCount;

  const sectionIndex: FullContentIndexEntry[] = sectionRanges.map((r) => {
    const pageNumber = parsePageNumber(r.label);
    return {
      label: r.label,
      startLine: lineOffset + r.bodyStart + 1,
      endLine: lineOffset + r.bodyEnd + 1,
      ...(pageNumber !== undefined ? { pageNumber } : {}),
    };
  });

  const coordToMdLine = new Map<string, number>();
  const pageToStartLine = new Map<number, number>();
  for (const s of sectionIndex) {
    if (s.pageNumber !== undefined && !pageToStartLine.has(s.pageNumber)) {
      pageToStartLine.set(s.pageNumber, s.startLine);
    }
  }

  for (let i = 0; i < bodyLines.length; i++) {
    const mdLine = lineOffset + i + 1;
    const line = bodyLines[i];
    const pdfCoord = line.match(/\[(PAG_\d+\s*\|\s*L\d+)\]/);
    if (pdfCoord) {
      const key = `[${pdfCoord[1]}]`;
      if (!coordToMdLine.has(key)) coordToMdLine.set(key, mdLine);
      continue;
    }
    const docxCoord = line.match(/(?:^|\s|\[)(?:\*\*)?\[(P\d+|T\d+\.R\d+)\]/);
    if (docxCoord) {
      const key = `[${docxCoord[1]}]`;
      if (!coordToMdLine.has(key)) coordToMdLine.set(key, mdLine);
    }
  }

  const indexLines = [
    "## 📑 Índice de Linhas (Conteúdo Integral)",
    ...sectionIndex.map((e) => `- **${e.label}:** L${e.startLine}–L${e.endLine}`),
    "",
  ];

  const content =
    [...titleLines, ...indexLines, ...bodyLines].join("\n").trimEnd() + "\n";
  return { content, sectionIndex, coordToMdLine, pageToStartLine };
}

/**
 * Anota os marcos do Bloco 1.1 (`outline_headings`) com a linha física exata
 * `MD:L<n>` dentro de `conteudo_integral_<stem>.md` quando houver split.
 */
export function annotateOutlineHeadingsWithMdLines(
  headPart: string,
  coordToMdLine: Map<string, number>,
  pageToStartLine: Map<number, number>
): string {
  const lines = headPart.split("\n");
  let insideBlock11 = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^###\s+1\.1\./.test(line)) {
      insideBlock11 = true;
      continue;
    }
    if (insideBlock11 && /^#{2,3}\s+/.test(line)) {
      insideBlock11 = false;
      continue;
    }
    if (!insideBlock11) continue;

    const m = line.match(/^- \*\*(\[[^\]]+\])\*\*\s*(.*)$/);
    if (!m) continue;
    const coord = m[1];
    const rest = m[2];
    if (rest.startsWith("(`MD:L")) continue;

    let mdLine = coordToMdLine.get(coord);
    if (mdLine === undefined) {
      const pm = coord.match(/^\[PAG_(\d+)\s*\|/);
      if (pm) {
        mdLine = pageToStartLine.get(Number.parseInt(pm[1], 10));
      }
    }
    if (mdLine !== undefined) {
      lines[i] = `- **${coord}** (\`MD:L${mdLine}\`) ${rest}`.trimEnd();
    }
  }

  return lines.join("\n");
}

function renderModeA(sectionIndex: FullContentIndexEntry[]): string {
  return sectionIndex
    .map((e) => `- **${e.label}:** L${e.startLine}–L${e.endLine}`)
    .join("\n");
}

function renderModeGrid(
  sectionIndex: FullContentIndexEntry[],
  perLine: number,
  useLongPrefix: boolean
): string {
  const out: string[] = [];
  for (let i = 0; i < sectionIndex.length; i += perLine) {
    const slice = sectionIndex.slice(i, i + perLine);
    const cells = slice.map(
      (e) => `\`${shortPageCode(e, useLongPrefix)}:L${e.startLine}–${e.endLine}\``
    );
    out.push(`- ${cells.join(" · ")}`);
  }
  return out.join("\n");
}

function renderModeBuckets(
  sectionIndex: FullContentIndexEntry[],
  bucketCount: number
): string {
  const n = sectionIndex.length;
  const count = Math.max(1, Math.min(bucketCount, n));
  const out: string[] = [];
  for (let b = 0; b < count; b++) {
    const startIdx = Math.floor((b * n) / count);
    const endIdx = Math.max(startIdx, Math.floor(((b + 1) * n) / count) - 1);
    const first = sectionIndex[startIdx];
    const last = sectionIndex[endIdx];
    const rangeLabel =
      startIdx === endIdx
        ? shortPageCode(first, true)
        : `${shortPageCode(first, true)}–${shortPageCode(last, true)}`;
    out.push(`- **${rangeLabel}:** L${first.startLine}–L${last.endLine}`);
  }
  return out.join("\n");
}

/**
 * Seleciona o modo panorâmico mais detalhado que caiba em `idxBudget` cobrindo 100% de 1..N.
 */
export function buildPanoramicIndexText(
  sectionIndex: FullContentIndexEntry[],
  idxBudget: number,
  preferCompactGrid: boolean = false
): string {
  if (sectionIndex.length === 0) return "";
  const fits = (s: string) => Buffer.byteLength(s, "utf8") <= idxBudget;

  if (!preferCompactGrid) {
    const modeA = renderModeA(sectionIndex);
    if (fits(modeA)) return modeA;
  }

  const modeBPag = renderModeGrid(sectionIndex, 3, true);
  if (fits(modeBPag)) return modeBPag;

  const modeBP = renderModeGrid(sectionIndex, 4, false);
  if (fits(modeBP)) return modeBP;

  // Modo C: maior número de buckets uniformes cobrindo 1..N (nunca amputa o fim)
  let lo = 1;
  let hi = sectionIndex.length;
  let best = renderModeBuckets(sectionIndex, 1);
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = renderModeBuckets(sectionIndex, mid);
    if (fits(candidate)) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export function estimateModeBBytes(sectionIndex: FullContentIndexEntry[]): number {
  return Buffer.byteLength(renderModeGrid(sectionIndex, 4, false), "utf8");
}

function isProtectedForensicHeading(line: string): boolean {
  return (
    /^##\s+🔍\s*Resumo Forense de Metadados/i.test(line) ||
    /^##\s+⚠️\s*ALERTAS DE INTEGRIDADE PÓS-COMPILAÇÃO/i.test(line) ||
    /^##\s+.*ALERTA CR[ÍI]TICO/i.test(line)
  );
}

/**
 * Compacta o Bloco 1 para caber em `headBudget` NUNCA truncando
 * Resumo Forense de Metadados nem ALERTAS DE INTEGRIDADE PÓS-COMPILAÇÃO (Ajuste #5).
 */
export function compactHeadPartForBudget(
  headPart: string,
  headBudget: number,
  fullFileName: string,
  fallbackCap: (raw: string, budget: number, note: string) => string
): string {
  if (Buffer.byteLength(headPart, "utf8") <= headBudget) return headPart;

  // Divide em seções por cabeçalhos ## ou ### preservando ordem
  const rawLines = headPart.split("\n");
  interface SectionChunk {
    header: string;
    lines: string[];
    protected: boolean;
    kind: "preamble" | "forensic" | "b11" | "b12" | "other";
  }
  const chunks: SectionChunk[] = [];
  let current: SectionChunk = { header: "", lines: [], protected: true, kind: "preamble" };

  for (const line of rawLines) {
    if (/^#{2,3}\s+/.test(line)) {
      chunks.push(current);
      const isProt = isProtectedForensicHeading(line);
      const kind: SectionChunk["kind"] = isProt
        ? "forensic"
        : /^###\s+1\.1\./.test(line)
        ? "b11"
        : /^###\s+1\.2\./.test(line)
        ? "b12"
        : "other";
      current = { header: line, lines: [line], protected: isProt, kind };
    } else {
      current.lines.push(line);
    }
  }
  chunks.push(current);

  const renderAll = () => chunks.map((c) => c.lines.join("\n")).join("\n");
  const fits = () => Buffer.byteLength(renderAll(), "utf8") <= headBudget;

  // Passo 1: compacta termos de 1.2
  for (const c of chunks) {
    if (c.kind !== "b12" || fits()) continue;
    c.lines = c.lines.map((l) => {
      if (!l.startsWith("- **")) return l;
      const idx = l.indexOf("— Termos: ");
      if (idx === -1) return l;
      const terms = l.slice(idx + 10).split(", ");
      return terms.length > 3
        ? `${l.slice(0, idx + 10)}${terms.slice(0, 3).join(", ")} +${terms.length - 3}`
        : l;
    });
  }
  if (fits()) return renderAll();

  // Passo 2: trunca apenas TÍTULOS acima de 110 chars preservando prefixo [coord] (MD:L)
  for (const c of chunks) {
    if (c.kind !== "b11" || fits()) continue;
    c.lines = c.lines.map((l) => {
      const m = l.match(/^(- \*\*\[[^\]]+\]\*\*(?: \(`MD:L\d+`\))? )(.+)$/);
      if (!m) return l;
      const title = m[2];
      return title.length > 110 ? `${m[1]}${title.slice(0, 107).trimEnd()}…` : l;
    });
  }
  if (fits()) return renderAll();

  // Passo 3: amostragem estratificada por prioridade (Tier 1 macro/ALL CAPS intocável + busca binária Tier 2)
  const extractHeadingTitle = (line: string): string => {
    const m = line.match(/^- \*\*\[[^\]]+\]\*\*(?: \(`MD:L\d+`\))? (.+)$/);
    return m ? m[1].trim() : line;
  };
  const isTier1Line = (line: string): boolean => {
    const title = extractHeadingTitle(line);
    if (isMacroStructuralHeadingTitle(title)) return true;
    const isTopLevelNumberedAllCaps =
      /^\d{1,2}\.?\s+[A-ZÀ-ÖØ-Þ]/.test(title) &&
      /[A-ZÀ-ÖØ-Þ]/.test(title) &&
      title === title.toUpperCase();
    return isTopLevelNumberedAllCaps;
  };
  const sampleDistributed = <T>(arr: T[], count: number): T[] => {
    if (count <= 0) return [];
    if (count >= arr.length) return arr.slice();
    const out: T[] = [];
    const used = new Set<number>();
    for (let k = 0; k < count; k++) {
      const idx = Math.floor((k * (arr.length - 1)) / Math.max(1, count - 1));
      if (!used.has(idx)) {
        used.add(idx);
        out.push(arr[idx]);
      }
    }
    return out;
  };

  for (const c of chunks) {
    if (c.kind !== "b11") continue;
    const items = c.lines
      .slice(1)
      .filter((l) => l.startsWith("- **"))
      .map((line, idx) => ({ line, idx, tier1: isTier1Line(line) }));
    const tier1 = items.filter((it) => it.tier1);
    const tier2 = items.filter((it) => !it.tier1);

    const applyPicked = (selected: typeof items, totalCount: number) => {
      const ordered = selected.slice().sort((a, b) => a.idx - b.idx);
      const omitted = totalCount - ordered.length;
      c.lines = [
        c.header,
        ...ordered.map((x) => x.line),
        ...(omitted > 0 ? [`- *(+${omitted} marcos adicionais em \`${fullFileName}\`)*`] : []),
        "",
      ];
    };

    // Primeiro tenta manter 100% de Tier 1 + maior quantidade possível de Tier 2 distribuído
    applyPicked(tier1, items.length);
    if (fits()) {
      let lo = 0;
      let hi = tier2.length;
      let bestK = 0;
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        applyPicked([...tier1, ...sampleDistributed(tier2, mid)], items.length);
        if (fits()) {
          bestK = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      applyPicked([...tier1, ...sampleDistributed(tier2, bestK)], items.length);
    } else {
      // Caso extremo: nem todos os Tier 1 cabem -> amostra distribuída somente nos Tier 1
      let lo = 1;
      let hi = tier1.length;
      let bestK = 1;
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        applyPicked(sampleDistributed(tier1, mid), items.length);
        if (fits()) {
          bestK = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      applyPicked(sampleDistributed(tier1, bestK), items.length);
    }
  }
  if (fits()) return renderAll();

  // Passo 4: resume seções não-protegidas ("other" / "b12") sem tocar nas protegidas
  for (const c of chunks) {
    if (c.protected || c.kind === "b11" || fits()) continue;
    c.lines = [c.header, `- *(Seção compactada; íntegra em [${fullFileName}](${fullFileName}).)*`, ""];
  }
  if (fits()) return renderAll();

  // Último recurso absoluto (apenas se até cabeçalhos protegidos superarem headBudget)
  return fallbackCap(
    renderAll(),
    headBudget,
    `\n\n> *[Bloco 1 compactado; íntegra em [${fullFileName}](${fullFileName}).]*`
  );
}

export function extractBloco2OriginalHeading(bodyPart: string): string {
  const firstLine = bodyPart.split("\n")[0]?.trim() || "";
  if (BLOCO2_WRAPPER_RE.test(firstLine)) {
    return firstLine;
  }
  return "## Bloco 2: Conteúdo Integral Paginado";
}

export function estimateModeABytes(sectionIndex: FullContentIndexEntry[]): number {
  return Buffer.byteLength(renderModeA(sectionIndex), "utf8");
}
