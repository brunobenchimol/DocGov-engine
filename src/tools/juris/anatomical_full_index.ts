// ============================================================================
// Geração Single-Pass do Inteiro Teor Anatômico com Índice de Linhas (offset=0)
// docgov-engine v2.0 — src/tools/juris/anatomical_full_index.ts
// ============================================================================

import type { AnatomicalLayers, AnatomicalSectionIndexEntry } from "./types.ts";

export function formatSectionIndexSummary(
  sectionIndex?: AnatomicalSectionIndexEntry[]
): string | undefined {
  if (!sectionIndex || sectionIndex.length === 0) return undefined;
  return sectionIndex
    .map((e) => `${e.label.split(".")[0].trim()}:L${e.startLine}-${e.endLine}`)
    .join("|");
}

export function generateFullAnatomicalWithIndex(
  canonicalId: string,
  layers: AnatomicalLayers,
  relatorio: string,
  voto: string,
  acordao: string,
  sourceBanner?: string
): { fullMarkdown: string; sectionIndex: AnatomicalSectionIndexEntry[] } {
  const l1a = layers.layer_1A_metadata;
  const l1b = layers.layer_1B_entity_regime;
  const entidadeDisplay =
    l1b.entidade && l1b.entidade !== "NAO_INFORMADA" ? l1b.entidade : "N/A";

  const sections: Array<{ label: string; lines: string[] }> = [
    {
      label: "1. Identificação Processual e Metadados",
      lines: [
        "## 1. Identificação Processual e Metadados",
        `- **Tribunal:** ${l1a.tribunal}`,
        `- **Colegiado:** ${l1a.colegiado}`,
        `- **Acórdão:** ${l1a.ano !== undefined ? `${l1a.numero}/${l1a.ano}` : l1a.numero}`,
        `- **Processo:** ${l1a.processo}`,
        `- **Relator:** ${l1a.relator}`,
        `- **Entidade:** ${entidadeDisplay}`,
        `- **Regime Legal Identificado:** ${l1b.regimeLegal}`,
      ],
    },
    {
      label: "2. Ementa e Tese Jurídica",
      lines: [
        "## 2. Ementa e Tese Jurídica",
        ...(layers.layer_2B_enunciado_tese || "").replace(/\r\n?/g, "\n").split("\n"),
      ],
    },
    {
      label: "3. Relatório",
      lines: [
        "## 3. Relatório",
        "",
        ...(relatorio || "(Relatório não disponível no registro)")
          .replace(/\r\n?/g, "\n")
          .split("\n"),
      ],
    },
    {
      label: "4. Voto / Fundamentação",
      lines: [
        "## 4. Voto / Fundamentação",
        "",
        ...(voto || "(Voto não disponível no registro)")
          .replace(/\r\n?/g, "\n")
          .split("\n"),
      ],
    },
    {
      label: "5. Acórdão / Dispositivo",
      lines: [
        "## 5. Acórdão / Dispositivo",
        "",
        ...(acordao || "(Dispositivo não disponível no registro)")
          .replace(/\r\n?/g, "\n")
          .split("\n"),
      ],
    },
    {
      label: "6. Fecho e Quórum",
      lines: [
        "## 6. Fecho e Quórum",
        `- **Quórum:** ${layers.layer_6A_closing_quorum.quorum}`,
        ...(layers.layer_6A_closing_quorum.eficacia_relacional
          ? [
              `- **Eficácia Relacional (AGU):** \`${layers.layer_6A_closing_quorum.eficacia_relacional}\` (${layers.layer_6A_closing_quorum.justificativa_relacional || ""})`,
            ]
          : []),
        `- **Data da Sessão:** ${l1a.dataSessao || "N/A"}`,
      ],
    },
  ];

  // Passada única: constrói corpo e registra intervalos relativos [bodyStart, bodyEnd]
  const bodyLines: string[] = [];
  const rawRanges: Array<{ label: string; bodyStart: number; bodyEnd: number }> = [];
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const bodyStart = bodyLines.length;
    bodyLines.push(...sec.lines);
    const bodyEnd = bodyLines.length - 1;
    rawRanges.push({ label: sec.label, bodyStart, bodyEnd });
    if (i < sections.length - 1) bodyLines.push("");
  }

  // Cabeçalho determinístico (sourceBanner + título + ## 📑 Índice Anatômico de Seções)
  const bannerNormalized = sourceBanner ? sourceBanner.replace(/\r\n?/g, "\n") : "";
  const bannerLines = bannerNormalized ? bannerNormalized.split("\n").slice(0, -1) : [];
  const titleLines = [`# Inteiro Teor Estruturado — ${canonicalId}`, ""];
  const indexHeaderCount = rawRanges.length + 2; // heading + N itens + linha em branco
  const lineOffset = bannerLines.length + titleLines.length + indexHeaderCount;

  const sectionIndex: AnatomicalSectionIndexEntry[] = rawRanges.map((r) => ({
    label: r.label,
    startLine: lineOffset + r.bodyStart + 1,
    endLine: lineOffset + r.bodyEnd + 1,
  }));

  const indexLines = [
    "## 📑 Índice Anatômico de Seções",
    ...sectionIndex.map((e) => `- **${e.label}:** L${e.startLine}–L${e.endLine}`),
    "",
  ];

  const fullMarkdown =
    [...bannerLines, ...titleLines, ...indexLines, ...bodyLines].join("\n").trimEnd() + "\n";

  return { fullMarkdown, sectionIndex };
}

export function generateFullAnatomicalMarkdown(
  canonicalId: string,
  layers: AnatomicalLayers,
  relatorio: string,
  voto: string,
  acordao: string
): string {
  return generateFullAnatomicalWithIndex(
    canonicalId,
    layers,
    relatorio,
    voto,
    acordao
  ).fullMarkdown;
}
