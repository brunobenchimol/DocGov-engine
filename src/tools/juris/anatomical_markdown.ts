// ============================================================================
// Renderização Markdown e Corte Limpo do Dossiê Anatômico (docgov-engine v2.0)
// Caps determinísticos anti-45,2 KB + Índice Anatômico Single-Pass (offset=0)
// ============================================================================

import type {
  AnatomicalLayers,
  AnatomicalSectionIndexEntry,
  TopicSectionSlice,
} from "./types.ts";
import {
  formatSectionIndexSummary,
  generateFullAnatomicalMarkdown,
  generateFullAnatomicalWithIndex,
} from "./anatomical_full_index.ts";

export {
  formatSectionIndexSummary,
  generateFullAnatomicalMarkdown,
  generateFullAnatomicalWithIndex,
};

export const DOSSIER_MAX_BYTES = 10 * 1024; // 10240 B hard-cap UTF-8 (alvo <= 7,2 KB -> INLINE)
export const DOSSIER_CAP_1B_CHARS = 300;
export const DOSSIER_CAP_2A_MAX_TAGS = 12;
export const DOSSIER_CAP_2A_CHARS = 400;
export const DOSSIER_CAP_2B_CHARS = 1800;
export const DOSSIER_CAP_3_CHARS = 1200;
export const DOSSIER_CAP_4_CHARS = 2000;
export const DOSSIER_CAP_TOPIC_MAX_SLICES = 3;
export const DOSSIER_CAP_TOPIC_TOTAL_CHARS = 3600;
export const DOSSIER_CAP_5A_MAX_ITEMS = 8;
export const DOSSIER_CAP_5A_CHARS = 1800;
export const DOSSIER_CAP_6A_CHARS = 350;

export interface CleanTruncationResult {
  text: string;
  truncated: boolean;
  shownChars: number;
  totalChars: number;
}

/**
 * Recua o limite de corte para uma fronteira limpa (parágrafo, sentença, quebra
 * de linha ou espaço), evitando partir palavras ou frases ao meio.
 */
export function truncateCleanBoundary(
  raw: string,
  maxChars: number
): CleanTruncationResult {
  const text = (raw || "").trim();
  const totalChars = text.length;
  if (totalChars <= maxChars || maxChars <= 0) {
    return { text, truncated: false, shownChars: totalChars, totalChars };
  }

  const minFloor = Math.floor(maxChars * 0.5);
  const slice = text.slice(0, maxChars + 1);

  const paraBreak = slice.lastIndexOf("\n\n");
  if (paraBreak >= minFloor) {
    const cut = text.slice(0, paraBreak).trimEnd();
    return { text: cut, truncated: true, shownChars: cut.length, totalChars };
  }

  let bestSentenceEnd = -1;
  const sentenceRe = /[.;?!](?=\s|$)/g;
  let m: RegExpExecArray | null;
  while ((m = sentenceRe.exec(slice)) !== null) {
    if (m.index + 1 <= maxChars && m.index + 1 >= minFloor) {
      bestSentenceEnd = m.index + 1;
    }
  }
  if (bestSentenceEnd > 0) {
    const cut = text.slice(0, bestSentenceEnd).trimEnd();
    return { text: cut, truncated: true, shownChars: cut.length, totalChars };
  }

  const lineBreak = slice.lastIndexOf("\n");
  if (lineBreak >= minFloor) {
    const cut = text.slice(0, lineBreak).trimEnd();
    return { text: cut, truncated: true, shownChars: cut.length, totalChars };
  }

  const wordSpace = slice.lastIndexOf(" ");
  const cutIdx = wordSpace > 0 ? wordSpace : maxChars;
  const cut = text.slice(0, cutIdx).trimEnd();
  return { text: cut, truncated: true, shownChars: cut.length, totalChars };
}

function formatTruncationNotice(
  res: CleanTruncationResult,
  fullRelLink?: string
): string {
  const linkPart = fullRelLink
    ? ` Leia a íntegra em [Inteiro Teor Anatômico](${fullRelLink}).`
    : "";
  return `\n\n> *[Trecho truncado em fronteira limpa: exibindo ${res.shownChars} de ${res.totalChars} caracteres.${linkPart}]*`;
}

function capIndexingTags(tags: string[]): string {
  if (tags.length === 0) return "";
  const kept: string[] = [];
  let used = 0;
  for (let i = 0; i < Math.min(tags.length, DOSSIER_CAP_2A_MAX_TAGS); i++) {
    const t = tags[i].trim();
    if (!t) continue;
    const sep = kept.length > 0 ? 3 : 0; // " • "
    if (used + sep + t.length > DOSSIER_CAP_2A_CHARS && kept.length > 0) break;
    const fitted =
      kept.length === 0 && t.length > DOSSIER_CAP_2A_CHARS
        ? truncateCleanBoundary(t, DOSSIER_CAP_2A_CHARS).text
        : t;
    kept.push(fitted);
    used += sep + fitted.length;
  }
  const omitted = tags.length - kept.length;
  const suffix = omitted > 0 ? ` • [+${omitted} tags]` : "";
  return `${kept.join(" • ")}${suffix}`;
}

function capOperativeItems(
  commands: string[],
  maxItems: number,
  maxChars: number
): { items: string[]; truncated: boolean; shownChars: number; totalChars: number } {
  const clean = commands.map((c) => (c || "").trim()).filter(Boolean);
  const totalChars = clean.reduce((acc, s) => acc + s.length, 0);
  const items: string[] = [];
  let shownChars = 0;
  let truncated = clean.length > maxItems;

  for (let i = 0; i < Math.min(clean.length, maxItems); i++) {
    const item = clean[i];
    const remaining = maxChars - shownChars;
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    if (item.length <= remaining) {
      items.push(item);
      shownChars += item.length;
    } else if (items.length === 0 || remaining >= 60) {
      const cut = truncateCleanBoundary(item, remaining);
      if (cut.text) {
        items.push(cut.text);
        shownChars += cut.text.length;
      }
      truncated = true;
      break;
    } else {
      truncated = true;
      break;
    }
  }
  return { items, truncated, shownChars, totalChars };
}

function renderDossierBody(params: {
  canonicalId: string;
  layers: AnatomicalLayers;
  matchedSlices: TopicSectionSlice[];
  topicFilter?: string;
  fullRelLink?: string;
  sectionIndex?: AnatomicalSectionIndexEntry[];
  sourceBanner?: string;
  cap3: number;
  cap4: number;
  capTopicTotal: number;
  cap5Items: number;
  cap5Chars: number;
  cap2b: number;
}): string {
  const {
    canonicalId,
    layers,
    matchedSlices,
    topicFilter,
    fullRelLink,
    sectionIndex,
    sourceBanner,
    cap3,
    cap4,
    capTopicTotal,
    cap5Items,
    cap5Chars,
    cap2b,
  } = params;
  const l1a = layers.layer_1A_metadata;
  const l1b = layers.layer_1B_entity_regime;
  const rawEntidade =
    l1b.entidade && l1b.entidade !== "NAO_INFORMADA" ? l1b.entidade : "N/A";
  const entidadeDisplay = truncateCleanBoundary(rawEntidade, DOSSIER_CAP_1B_CHARS).text;

  let md = sourceBanner ? sourceBanner.replace(/\r\n?/g, "\n") : "";
  md += `# 🏛️ Dossiê Anatômico de Jurisprudência — ${canonicalId}\n\n`;
  md += `> **Classificação Tática:** \`${layers.outcome_summary}\` | **Regime:** \`${l1b.regimeLegal}\` ${l1b.isStateItEntity ? "(Estatal de TI)" : ""}\n`;
  md += `> **Filtro de Tópico Aplicado:** \`${topicFilter || "Nenhum (Visão Geral de Alta Densidade)"}\`\n`;
  if (fullRelLink) {
    md += `> **Inteiro Teor Completo:** [Inteiro Teor Anatômico](${fullRelLink})\n`;
  }
  const indexSummary = formatSectionIndexSummary(sectionIndex);
  if (indexSummary) {
    md += `> **Índice do Inteiro Teor (linhas):** \`${indexSummary}\`\n`;
  }
  md += "\n";

  md += `## 1. Cabeçalho & Perfil da Jurisdição\n`;
  md += `- **Tribunal / Colegiado:** ${l1a.tribunal} — ${l1a.colegiado}\n`;
  md += `- **Número / Ano:** ${l1a.ano !== undefined ? `${l1a.numero}/${l1a.ano}` : l1a.numero}\n`;
  md += `- **Processo:** ${l1a.processo || "N/A"}\n`;
  md += `- **Relator:** ${l1a.relator || "N/A"}\n`;
  md += `- **Unidade Jurisdicionada:** ${entidadeDisplay}\n`;
  md += `- **Data da Sessão:** ${l1a.dataSessao || "N/A"}\n\n`;

  md += `## 2. Ementa & Tese Fixada\n`;
  if (layers.layer_2A_indexing_tags.length > 0) {
    md += `**Indexação:** \`${capIndexingTags(layers.layer_2A_indexing_tags)}\`\n\n`;
  }
  const cut2b = truncateCleanBoundary(layers.layer_2B_enunciado_tese, cap2b);
  md += `> ${cut2b.text.replace(/\n/g, "\n> ")}`;
  if (cut2b.truncated) md += formatTruncationNotice(cut2b, fullRelLink);
  md += "\n\n";

  const limitedSlices = matchedSlices.slice(0, DOSSIER_CAP_TOPIC_MAX_SLICES);
  if (limitedSlices.length > 0) {
    md += `## 3 & 4. Janelas Anatômicas Fatiadas por Tópico (Alta Densidade)\n`;
    let remaining = capTopicTotal;
    const perSliceMax = Math.max(
      120,
      Math.floor(capTopicTotal / limitedSlices.length)
    );
    let anyTrunc = matchedSlices.length > limitedSlices.length;
    const totalSliceChars = limitedSlices.reduce((a, s) => a + s.rawText.length, 0);
    let shownSliceChars = 0;

    for (const slice of limitedSlices) {
      if (remaining <= 0) {
        anyTrunc = true;
        break;
      }
      const budget = Math.min(perSliceMax, remaining);
      md += `### 📌 ${slice.title}\n\n`;
      const cut = truncateCleanBoundary(slice.rawText, budget);
      md += `${cut.text}`;
      shownSliceChars += cut.shownChars;
      remaining -= cut.shownChars;
      if (cut.truncated) {
        anyTrunc = true;
        md += formatTruncationNotice(cut, fullRelLink);
      }
      md += `\n\n`;
    }
    if (anyTrunc && matchedSlices.length > limitedSlices.length) {
      md += formatTruncationNotice(
        {
          text: "",
          truncated: true,
          shownChars: shownSliceChars,
          totalChars: totalSliceChars,
        },
        fullRelLink
      );
      md += `\n\n`;
    }
  } else {
    md += `## 3. Relatório & Análise Técnica\n`;
    const techText =
      layers.layer_3C_technical_unit_analysis || layers.layer_3A_factual_controversy;
    if (techText) {
      if (layers.layer_3C_technical_unit_analysis) {
        md += `### 🔬 Análise da Unidade Técnica Especializada\n\n`;
      }
      const cutTech = truncateCleanBoundary(techText, cap3);
      md += `${cutTech.text}`;
      if (cutTech.truncated) md += formatTruncationNotice(cutTech, fullRelLink);
      md += `\n\n`;
    } else {
      md += `_Relatório não destacado separadamente no registro._\n\n`;
    }

    md += `## 4. Fundamentação & Ratio Decidendi\n`;
    if (layers.layer_4A_ratio_decidendi) {
      const cutRatio = truncateCleanBoundary(layers.layer_4A_ratio_decidendi, cap4);
      md += `${cutRatio.text}`;
      if (cutRatio.truncated) md += formatTruncationNotice(cutRatio, fullRelLink);
      md += `\n\n`;
    } else {
      md += `_Fundamentação disponível na íntegra do julgado._\n\n`;
    }
  }

  md += `## 5. Dispositivo & Comando Decisório (Síntese Executiva)\n`;
  const opCap = capOperativeItems(
    layers.layer_5A_operative_commands,
    cap5Items,
    cap5Chars
  );
  for (const cmd of opCap.items) {
    md += `- ${cmd}\n`;
  }
  if (opCap.truncated) {
    md += formatTruncationNotice(
      {
        text: "",
        truncated: true,
        shownChars: opCap.shownChars,
        totalChars: opCap.totalChars,
      },
      fullRelLink
    );
    md += "\n";
  }
  md += `\n`;

  md += `## 6. Quórum & Fecho\n`;
  const q6 = truncateCleanBoundary(layers.layer_6A_closing_quorum.quorum, DOSSIER_CAP_6A_CHARS).text;
  const v6Raw = layers.layer_6A_closing_quorum.votos || "";
  if (q6 === "NAO_INFORMADO" && v6Raw.startsWith("NAO_INFORMADO")) {
    const extra6 = truncateCleanBoundary(
      v6Raw.replace(/^NAO_INFORMADO\s*(?:\|\s*)?/, "").trim(),
      DOSSIER_CAP_6A_CHARS
    ).text;
    md += extra6 ? `- **Quórum:** NAO_INFORMADO (${extra6})\n` : `- **Quórum:** NAO_INFORMADO\n`;
  } else {
    const room = Math.max(0, DOSSIER_CAP_6A_CHARS - q6.length);
    const v6 = room > 20 ? truncateCleanBoundary(v6Raw, room).text : "";
    md += v6 ? `- **Quórum:** ${q6} (${v6})\n` : `- **Quórum:** ${q6}\n`;
  }
  if (layers.layer_6A_closing_quorum.eficacia_relacional) {
    md += `- **Eficácia Relacional (AGU):** \`${layers.layer_6A_closing_quorum.eficacia_relacional}\` (Esfera: \`${layers.layer_6A_closing_quorum.client_sphere || "NAO_INFORMADA"}\` | Regime: \`${layers.layer_6A_closing_quorum.client_regime || "NAO_INFORMADO"}\`)\n`;
    if (layers.layer_6A_closing_quorum.justificativa_relacional) {
      const just = truncateCleanBoundary(
        layers.layer_6A_closing_quorum.justificativa_relacional,
        DOSSIER_CAP_6A_CHARS
      ).text;
      md += `- **Fundamento Relacional:** ${just}\n`;
    }
  }
  md += `- **Data:** ${layers.layer_6A_closing_quorum.data || l1a.dataSessao || "N/A"}\n`;

  if (fullRelLink) {
    md += `\n---\n*Íntegra estruturada do julgado disponível em [${fullRelLink}](${fullRelLink}).*\n`;
  }

  return md.trim() + "\n";
}

export function generateSlicedDossierMarkdown(
  canonicalId: string,
  layers: AnatomicalLayers,
  matchedSlices: TopicSectionSlice[],
  topicFilter?: string,
  fullRelLink?: string,
  sectionIndex?: AnatomicalSectionIndexEntry[],
  sourceBanner?: string
): string {
  const limits = {
    cap3: DOSSIER_CAP_3_CHARS,
    cap4: DOSSIER_CAP_4_CHARS,
    capTopicTotal: DOSSIER_CAP_TOPIC_TOTAL_CHARS,
    cap5Items: DOSSIER_CAP_5A_MAX_ITEMS,
    cap5Chars: DOSSIER_CAP_5A_CHARS,
    cap2b: DOSSIER_CAP_2B_CHARS,
  };

  let md = renderDossierBody({
    canonicalId,
    layers,
    matchedSlices,
    topicFilter,
    fullRelLink,
    sectionIndex,
    sourceBanner,
    ...limits,
  });

  // Guarda final determinística UTF-8 <= 10240 B (preservando mini-índice e sinais factuais)
  for (let step = 0; step < 8 && Buffer.byteLength(md, "utf8") > DOSSIER_MAX_BYTES; step++) {
    const excess = Buffer.byteLength(md, "utf8") - DOSSIER_MAX_BYTES;
    const shrink = Math.max(250, Math.ceil(excess * 0.9));
    if (limits.capTopicTotal > 400 && matchedSlices.length > 0) {
      limits.capTopicTotal = Math.max(300, limits.capTopicTotal - shrink);
    } else if (limits.cap4 > 300) {
      limits.cap4 = Math.max(250, limits.cap4 - Math.ceil(shrink * 0.6));
      limits.cap3 = Math.max(200, limits.cap3 - Math.ceil(shrink * 0.4));
    } else if (limits.cap5Chars > 250) {
      limits.cap5Chars = Math.max(200, limits.cap5Chars - shrink);
      limits.cap5Items = Math.max(2, limits.cap5Items - 2);
    } else if (limits.cap2b > 400) {
      limits.cap2b = Math.max(300, limits.cap2b - shrink);
    } else {
      break;
    }
    md = renderDossierBody({
      canonicalId,
      layers,
      matchedSlices,
      topicFilter,
      fullRelLink,
      sectionIndex,
      sourceBanner,
      ...limits,
    });
  }

  return md;
}
