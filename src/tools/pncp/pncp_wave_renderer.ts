// ============================================================================
// Renderização de Ondas e Acumulado PNCP (docgov-engine v2.0)
// Cap determinístico de objeto (<= 280 chars) + pncp_search_wave_NN.md (INLINE)
// ============================================================================

import type { PncpSearchCandidate } from "../../types/index.ts";

export const PNCP_OBJETO_MAX_CHARS = 280;

function sanitizeMarkdownText(raw: string): string {
  return (raw || "").replace(/\r?\n/g, " ").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
}

export function capPncpObjeto(
  raw: string | undefined,
  maxChars: number = PNCP_OBJETO_MAX_CHARS
): string {
  const clean = sanitizeMarkdownText(raw || "Não informado");
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, Math.max(0, maxChars - 3));
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > Math.floor(maxChars * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}...`;
}

function formatCandidateRow(c: PncpSearchCandidate): string {
  const orgaoUf = `${c.orgao_nome}${c.uf ? ` (${c.uf})` : ""}`;
  const valorStr =
    c.valor_global !== null && c.valor_global !== undefined
      ? `R$ ${Number(c.valor_global).toLocaleString("pt-BR", {
          minimumFractionDigits: 2,
        })}`
      : "—";
  const dataPub = c.data_publicacao ? c.data_publicacao.slice(0, 10) : "—";
  const safeObjeto = capPncpObjeto(c.objeto, PNCP_OBJETO_MAX_CHARS);
  const displayObjeto =
    c.titulo && c.titulo !== c.objeto
      ? `**${capPncpObjeto(c.titulo, 120)}**<br>${safeObjeto}`
      : safeObjeto;
  return `| \`${c.pncp_id}\` | ${orgaoUf} | ${c.modalidade} | ${valorStr} | ${dataPub} | ${displayObjeto} |`;
}

export function renderPncpAccumulatedMarkdown(params: {
  rawQueries: string[];
  consolidated: PncpSearchCandidate[];
}): string {
  const { rawQueries, consolidated } = params;
  let md = `# Resultados da Busca PNCP — Painel de Oportunidades & Referências\n\n`;
  md += `> Consolidação de editais e contratações públicas para pesquisa de mercado e benchmarking técnico (IN SEGES/ME nº 65/2021).\n`;
  md += `> Consultas executadas: \`${rawQueries.join(" | ")}\` | Total acumulado no caso: **${consolidated.length}** referências.\n\n`;
  md += `| ID Canônico PNCP | Órgão / UF | Modalidade | Valor Estimado | Publicação | Objeto (até 280 chars) |\n`;
  md += `| :--- | :--- | :---: | :---: | :---: | :--- |\n`;
  for (const c of consolidated) {
    md += `${formatCandidateRow(c)}\n`;
  }
  md += `\n---\n*Para baixar os arquivos e anexos de qualquer referência acima, utilize a ferramenta \`fetch_pncp\` informando o \`pncp_id\` desejado.*\n`;
  return md;
}

export function renderPncpWaveMarkdown(params: {
  rawQueries: string[];
  waveNumber: number;
  currentCandidates: PncpSearchCandidate[];
  newCandidatesCount: number;
  totalAccumulated: number;
  companionMdName: string;
}): string {
  const {
    rawQueries,
    waveNumber,
    currentCandidates,
    newCandidatesCount,
    totalAccumulated,
    companionMdName,
  } = params;
  const waveTag = String(waveNumber).padStart(2, "0");

  let md = `# 🔍 Busca PNCP — Onda ${waveTag}\n\n`;
  md += `> **Consultas:** \`${rawQueries.join(" | ")}\`\n`;
  md += `> **Candidatos na Onda:** ${currentCandidates.length} (**+${newCandidatesCount}** novo(s)) | **Total Acumulado:** ${totalAccumulated} | **Histórico:** [${companionMdName}](${companionMdName})\n\n`;

  if (currentCandidates.length === 0) {
    md += `_Nenhum candidato retornado nesta onda. Consulte [${companionMdName}](${companionMdName}) para o acervo acumulado._\n`;
    return md;
  }

  md += `| ID Canônico PNCP | Órgão / UF | Modalidade | Valor Estimado | Publicação | Objeto (até 280 chars) |\n`;
  md += `| :--- | :--- | :---: | :---: | :---: | :--- |\n`;
  for (const c of currentCandidates.slice(0, 15)) {
    md += `${formatCandidateRow(c)}\n`;
  }
  if (currentCandidates.length > 15) {
    md += `\n_Exibindo 15 de ${currentCandidates.length} candidatos desta onda; acumulado completo em [${companionMdName}](${companionMdName})._\n`;
  }
  return md.trimEnd() + "\n";
}
