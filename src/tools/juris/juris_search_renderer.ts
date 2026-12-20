// ============================================================================
// Renderização Markdown de search_juris (docgov-engine — juris_search_results.md)
// ============================================================================

import type {
  AguTriageResult,
  JurisSearchResultItem,
  SearchJurisFileResult,
  StfTriageResult,
  StjTriageResult,
  TcTriageResult,
  TcuTriageResult,
  TstTriageResult,
} from "./types.ts";
import { buildLiveDegradedNotices } from "./juris_search_store.ts";
import { truncateCleanWithEllipsis } from "./anatomical_metadata_helpers.ts";

function sanitizeCell(value: string): string {
  return value.replace(/\s+/g, " ").replace(/\|/g, "/").trim();
}

function formatConsolidatedMetaCell(item: JurisSearchResultItem): string {
  const processo = item.processo ? sanitizeCell(item.processo) : "";
  const relator = item.relator ? sanitizeCell(item.relator) : "";
  const data = item.dataSessao
    ? sanitizeCell(item.dataSessao)
    : item.ano
      ? String(item.ano)
      : "";
  const parts = [processo, relator, data].filter(Boolean);
  if (parts.length === 0) return "—";
  const joined = parts.join(" · ");
  return joined.length > 72 ? `${joined.slice(0, 69)}...` : joined;
}

export function generateJurisSearchMarkdown(
  res: SearchJurisFileResult,
  isEphemeral: boolean
): string {
  let md = `# ⚖️ Resultado da Pesquisa de Jurisprudência — docgov-engine v${res.engine_version}\n\n`;
  md += `> **Query Atual:** \`${res.query}\` | **Stance:** \`${res.stance}\` | **Regime:** \`${res.regime}\`\n`;
  md += `> **Precedentes na Rodada:** ${res.total_hits} | **Total Acumulado Único:** ${res.total_accumulated} | **Cortes:** \`${res.jurisdiction_routing.executed_courts.join(", ")}\`\n`;

  const degradedNotices = buildLiveDegradedNotices(
    res.court_diagnostics,
    res.stj_corpus_status,
    res.stj_triage?.coverage_summary
  );
  if (degradedNotices.length > 0) {
    md += `> ⚠️ **Aviso de Cache TTL / Degradação Live:** \`${degradedNotices.join(" | ")}\`\n`;
  }
  if (res.jurisdiction_routing.fallback_notice) {
    md += `> ⚠️ **Aviso de Graceful Fallback:** ${res.jurisdiction_routing.fallback_notice}\n`;
  }
  if (isEphemeral) {
    md += `> ℹ️ **Modo Pesquisa Livre (Standalone):** Arquivo gravado isoladamente em diretório efêmero temporário.\n`;
  }
  md += "\n";

  if (res.queries_history && res.queries_history.length > 1) {
    md += `## 🗂️ Histórico de Buscas Acumuladas (${res.queries_history.length} rodadas)\n\n`;
    for (const h of res.queries_history) {
      md += `- \`${h.timestamp}\` | \`${h.query}\` (\`${h.courts.join(",")}\`, novos hits: **${h.new_hits}**)\n`;
    }
    md += "\n";
  }

  if (res.statutory_bridge_applied.length > 0) {
    md += `## 🌉 Expansão Lexical de Busca (Statutory Bridge — não constitui precedente verificado nem tese aplicável)\n`;
    for (const b of res.statutory_bridge_applied) {
      md += `- ${b}\n`;
    }
    md += "\n";
  }

  if (res.court_diagnostics && res.court_diagnostics.length > 0) {
    md += `## 📡 Telemetria e Diagnóstico dos Conectores (Rodada Atual)\n\n`;
    md += `| Corte | Status | Modo / Origem | Precedentes | Latência | Detalhe / Diagnóstico |\n`;
    md += `| :---: | :---: | :---: | :---: | :---: | :--- |\n`;
    for (const d of res.court_diagnostics) {
      const statusIcon = d.status === "ok" ? "✅ OK" : "⚠️ FALHA";
      const modeLabel = d.cache_hit ? `${d.source_mode || "LIVE"} (CACHE_24H)` : d.source_mode || "LIVE";
      const rawDetail =
        d.error || d.live_error || d.coverage_warning || "Conexão e parser operacionais";
      const detail = rawDetail.replace(/\|/g, "/");
      md += `| \`${d.court}\` | ${statusIcon} | \`${modeLabel}\` | ${d.hits} | ${d.latency_ms}ms | ${detail} |\n`;
    }
    md += "\n";
  }

  if (res.tst_triage) {
    md += renderTstTriageMarkdownSection(res.tst_triage);
  }
  if (res.agu_triage) {
    md += renderAguTriageMarkdownSection(res.agu_triage);
  }
  if (res.tcu_triage) {
    md += renderTcuTriageMarkdownSection(res.tcu_triage);
  }
  if (res.stf_triage) {
    md += renderStfTriageMarkdownSection(res.stf_triage);
  }
  if (res.stj_triage) {
    md += renderStjTriageMarkdownSection(res.stj_triage);
  }
  if (res.tc_triage) {
    md += renderTcTriageMarkdownSection(res.tc_triage);
  }

  md += `## 🏆 Precedentes Consolidados (${res.results.length})\n\n`;
  md += `| Score | Corte | Origem | Identificador | Processo / Relator / Data | Desfecho / Comando | Tese Fixada / Ementa |\n`;
  md += `| :---: | :---: | :---: | :--- | :--- | :--- | :--- |\n`;

  for (const item of res.results) {
    const metaCol = formatConsolidatedMetaCell(item);
    const teseMini = truncateCleanWithEllipsis(item.tese_short || item.tese || "", 140).replace(/\|/g, "/");
    const adverseNotice =
      item.stance_alignment === "ADVERSE_DISTINGUISHING_REQUIRED"
        ? " ⚠️ `[ADVERSO — EXIGE DISTINGUISHING]`"
        : "";
    const outcomeCol = `\`${item.outcome || "DECISAO"}\`${adverseNotice}`;
    const originCol = `\`${item.origin || "LIVE"}\``;
    md += `| **${item.relevance_score} pts** | \`${item.court}\` | ${originCol} | **${item.id}** | ${metaCol} | ${outcomeCol} | ${teseMini} |\n`;
  }

  md += `\n---\n*Para fatiar e validar o inteiro teor de qualquer precedente acima, acione \`fetch_juris\` informando o identificador.*`;
  return md;
}

function renderTstTriageMarkdownSection(triage: TstTriageResult): string {
  const c = triage.counts;
  let md = `## ⚖️ Triagem Estruturada TST (4 Baldes — modo \`${triage.mode}\`)\n\n`;
  md += `> **Contagens:** \`erga_omnes=${c.erga_omnes}\` | \`orientativas=${c.orientativas}\` | \`inter_partes=${c.inter_partes}\` | \`unclassified=${c.unclassified}\` | \`filtered_out=${c.filtered_out}\`\n\n`;
  const bucketLabels: Array<[keyof TstTriageResult["buckets"], string]> = [
    ["erga_omnes", "Erga Omnes (SV, RG, IRR, IAC)"],
    ["orientativas", "Orientativas (Súmulas, OJs, SBDI/SDC/Pleno)"],
    ["inter_partes", "Inter Partes (Turmas, Monocráticas, ArgInc)"],
    ["unclassified", "Não Classificados (Fallback Defensivo)"],
  ];
  for (const [key, label] of bucketLabels) {
    const items = triage.buckets[key];
    if (items.length === 0) continue;
    md += `### ${label} (${items.length})\n`;
    for (const it of items) {
      md += `- **${it.id}** [\`${it.kind}\`${it.year ? `, ${it.year}` : ""}]: ${it.title}\n`;
    }
    md += "\n";
  }
  if (triage.raw_diff) {
    md += `### Diff Modo Compare (\`raw_total=${triage.raw_diff.raw_total}\`)\n`;
    md += `- **raw_top_ids:** ${triage.raw_diff.raw_top_ids.join(", ") || "nenhum"}\n`;
    md += `- **filtered_out_ids:** ${triage.raw_diff.filtered_out_ids.join(", ") || "nenhum"}\n\n`;
  }
  return md;
}

function renderGenericBucketsMd<K extends string>(
  title: string,
  countsLine: string,
  labels: Array<[K, string]>,
  buckets: Record<K, Array<{ id: string; court?: string; kind: string; year?: number; title: string }>>,
  rawDiff?: { raw_total: number; raw_top_ids: string[]; filtered_out_ids: string[] }
): string {
  let md = `## ${title}\n\n${countsLine}\n\n`;
  for (const [key, label] of labels) {
    const items = buckets[key] || [];
    if (items.length === 0) continue;
    md += `### ${label} (${items.length})\n`;
    for (const it of items) {
      const courtTag = it.court ? `${it.court} · ` : "";
      md += `- **${it.id}** [\`${courtTag}${it.kind}\`${it.year ? `, ${it.year}` : ""}]: ${it.title}\n`;
    }
    md += "\n";
  }
  if (rawDiff) {
    md += `### Diff Modo Compare (\`raw_total=${rawDiff.raw_total}\`)\n`;
    md += `- **raw_top_ids:** ${rawDiff.raw_top_ids.join(", ") || "nenhum"}\n`;
    md += `- **filtered_out_ids:** ${rawDiff.filtered_out_ids.join(", ") || "nenhum"}\n\n`;
  }
  return md;
}

function renderAguTriageMarkdownSection(triage: AguTriageResult): string {
  const c = triage.counts;
  return renderGenericBucketsMd(
    `⚖️ Triagem Relacional AGU (5 Baldes — modo \`${triage.mode}\`)`,
    `> **Perfil Cliente:** \`${triage.client_sphere}\` / \`${triage.client_regime}\` — ${triage.relational_summary}\n> **Contagens:** \`vinculante_adm_federal=${c.vinculante_adm_federal}\` | \`vinculante_juridico_agu=${c.vinculante_juridico_agu}\` | \`orientacao_consultiva=${c.orientacao_consultiva}\` | \`referencial_doutrinario=${c.referencial_doutrinario}\` | \`nao_classificado=${c.nao_classificado}\` | \`filtered_out=${c.filtered_out}\``,
    [
      ["vinculante_adm_federal", "Vinculante Adm. Federal (Pareceres Art. 40 LC 73/93)"],
      ["vinculante_juridico_agu", "Vinculante Jurídico AGU (Súmulas AGU)"],
      ["orientacao_consultiva", "Orientação Consultiva (ONs e Pareceres Referenciais)"],
      ["referencial_doutrinario", "Referencial Doutrinário (Downgrade Automático)"],
      ["nao_classificado", "Não Classificados (Fallback Defensivo)"],
    ],
    triage.buckets,
    triage.raw_diff
  );
}

function renderTcuTriageMarkdownSection(triage: TcuTriageResult): string {
  const c = triage.counts;
  return renderGenericBucketsMd(
    `⚖️ Triagem Estruturada TCU (5 Baldes — modo \`${triage.mode}\`)`,
    `> **Contagens:** \`sumulas_plenario_paradigma=${c.sumulas_plenario_paradigma}\` | \`plenario=${c.plenario}\` | \`camaras=${c.camaras}\` | \`decisoes_monocraticas=${c.decisoes_monocraticas}\` | \`nao_classificado=${c.nao_classificado}\` | \`filtered_out=${c.filtered_out}\``,
    [
      ["sumulas_plenario_paradigma", "Súmulas & Paradigmas do Plenário"],
      ["plenario", "Acórdãos do Plenário"],
      ["camaras", "Acórdãos das Câmaras (1ª e 2ª Câmaras)"],
      ["decisoes_monocraticas", "Decisões Monocráticas / Despachos"],
      ["nao_classificado", "Não Classificados (Fallback Defensivo)"],
    ],
    triage.buckets,
    triage.raw_diff
  );
}

function renderStfTriageMarkdownSection(triage: StfTriageResult): string {
  const c = triage.counts;
  const scopeLine = triage.scope_note ? `\n> **Escopo:** ${triage.scope_note}` : "";
  return renderGenericBucketsMd(
    `⚖️ Triagem Estruturada STF (5 Baldes — modo \`${triage.mode}\`)`,
    `> **Contagens:** \`vinculante_erga_omnes=${c.vinculante_erga_omnes}\` | \`sumulas_plenario=${c.sumulas_plenario}\` | \`turmas=${c.turmas}\` | \`decisoes_monocraticas=${c.decisoes_monocraticas}\` | \`nao_classificado=${c.nao_classificado}\` | \`filtered_out=${c.filtered_out}\`${scopeLine}`,
    [
      ["vinculante_erga_omnes", "Vinculante Erga Omnes (SV, ADI/ADC/ADPF, RG)"],
      ["sumulas_plenario", "Súmulas & Plenário"],
      ["turmas", "Turmas"],
      ["decisoes_monocraticas", "Decisões Monocráticas"],
      ["nao_classificado", "Não Classificados"],
    ],
    triage.buckets,
    triage.raw_diff
  );
}

function renderStjTriageMarkdownSection(triage: StjTriageResult): string {
  const c = triage.counts;
  const corpusMeta = triage.corpus_status ? ` | **Corpus:** \`${triage.corpus_status}\`` : "";
  const covMeta = triage.coverage_summary ? ` | **Cobertura:** \`${triage.coverage_summary}\`` : "";
  const scopeLine = triage.scope_note ? `\n> **Escopo:** ${triage.scope_note}` : "";
  return renderGenericBucketsMd(
    `⚖️ Triagem Estruturada STJ (5 Baldes — modo \`${triage.mode}\`)`,
    `> **Contagens:** \`precedentes_qualificados=${c.precedentes_qualificados}\` | \`corte_especial_secoes=${c.corte_especial_secoes}\` | \`turmas=${c.turmas}\` | \`decisoes_monocraticas=${c.decisoes_monocraticas}\` | \`nao_classificado=${c.nao_classificado}\` | \`filtered_out=${c.filtered_out}\`${corpusMeta}${covMeta}${scopeLine}`,
    [
      ["precedentes_qualificados", "Precedentes Qualificados (Repetitivos/IAC)"],
      ["corte_especial_secoes", "Corte Especial, Seções & Súmulas"],
      ["turmas", "Turmas"],
      ["decisoes_monocraticas", "Decisões Monocráticas"],
      ["nao_classificado", "Não Classificados"],
    ],
    triage.buckets,
    triage.raw_diff
  );
}

function renderTcTriageMarkdownSection(triage: TcTriageResult): string {
  const c = triage.counts;
  const courtsMeta = triage.courts?.length ? ` (${triage.courts.join(", ")})` : "";
  const scopeLine = triage.scope_note ? `\n> **Escopo Territorial:** ${triage.scope_note}` : "";
  return renderGenericBucketsMd(
    `⚖️ Triagem Estruturada Cortes de Contas${courtsMeta} (5 Baldes — modo \`${triage.mode}\`)`,
    `> **Contagens:** \`sumulas_prejulgados_consultas=${c.sumulas_prejulgados_consultas}\` | \`plenario=${c.plenario}\` | \`camaras=${c.camaras}\` | \`decisoes_singulares=${c.decisoes_singulares}\` | \`nao_classificado=${c.nao_classificado}\` | \`filtered_out=${c.filtered_out}\`${scopeLine}`,
    [
      ["sumulas_prejulgados_consultas", "Súmulas, Prejulgados & Consultas"],
      ["plenario", "Plenário"],
      ["camaras", "Câmaras"],
      ["decisoes_singulares", "Decisões Singulares / Monocráticas"],
      ["nao_classificado", "Não Classificados"],
    ],
    triage.buckets,
    triage.raw_diff
  );
}

/**
 * Renderiza o delta compacto da onda atual (`juris_search_wave_NN.md`, alvo 2–6 KB -> INLINE).
 * Preserva explicitamente avisos de expansão lexical (`statutory_bridge_applied`) e `adverse_hits_count`.
 */
export function generateJurisSearchWaveMarkdown(params: {
  res: SearchJurisFileResult;
  currentHits: JurisSearchResultItem[];
  waveNumber: number;
  newHitsCount: number;
  isEphemeral: boolean;
  companionMdName: string;
}): string {
  const { res, currentHits, waveNumber, newHitsCount, isEphemeral, companionMdName } = params;
  const waveTag = String(waveNumber).padStart(2, "0");
  const roundAdverse = currentHits.filter(
    (r) => r.stance_alignment === "ADVERSE_DISTINGUISHING_REQUIRED"
  ).length;
  const accAdverse = res.adverse_hits_count ?? roundAdverse;

  let md = `# ⚖️ Jurisprudência — Onda ${waveTag} (\`${res.query}\`)\n\n`;
  md += `> **Stance:** \`${res.stance}\` | **Regime:** \`${res.regime}\` | **Cortes:** \`${res.jurisdiction_routing.executed_courts.join(", ")}\`\n`;
  md += `> **Hits na Onda:** ${currentHits.length} (**+${newHitsCount}** novo(s)) | **Total Acumulado Único:** ${res.total_accumulated ?? res.results.length} | **Histórico:** [${companionMdName}](${companionMdName})\n`;
  md += `> **Sinais Factuais:** \`adverse_hits_count=${accAdverse}\` (rodada: ${roundAdverse})\n`;

  const degradedNotices = buildLiveDegradedNotices(
    res.court_diagnostics,
    res.stj_corpus_status,
    res.stj_triage?.coverage_summary
  );
  if (degradedNotices.length > 0) {
    md += `> ⚠️ **Aviso de Cache TTL / Degradação Live:** \`${degradedNotices.join(" | ")}\`\n`;
  }
  if (res.jurisdiction_routing.fallback_notice) {
    md += `> ⚠️ **Aviso de Graceful Fallback:** ${res.jurisdiction_routing.fallback_notice}\n`;
  }
  if (isEphemeral) {
    md += `> ℹ️ **Modo Pesquisa Livre (Standalone):** Diretório efêmero temporário.\n`;
  }
  md += "\n";

  if (res.statutory_bridge_applied.length > 0) {
    md += `## 🌉 Expansão Lexical de Busca (Statutory Bridge — não constitui precedente verificado nem tese aplicável)\n`;
    for (const b of res.statutory_bridge_applied) {
      md += `- ${b}\n`;
    }
    md += "\n";
  }

  md += `## 📋 Precedentes da Onda ${waveTag} (${currentHits.length})\n\n`;
  if (currentHits.length === 0) {
    md += `_Nenhum precedente novo retornado nesta onda. Consulte [${companionMdName}](${companionMdName}) para o acervo acumulado._\n`;
  } else {
    md += `| ID | Corte | Score | Alinhamento | Desfecho | Ementa Curta |\n`;
    md += `| :--- | :---: | :---: | :---: | :---: | :--- |\n`;
    for (const item of currentHits.slice(0, 15)) {
      const shortTese = sanitizeCell(
        truncateCleanWithEllipsis(item.tese_short || item.tese || "—", 160)
      );
      md += `| \`${item.id}\` | \`${item.court}\` | ${item.relevance_score} | \`${item.stance_alignment || "NEUTRAL"}\` | \`${item.outcome || "DECISAO"}\` | ${shortTese} |\n`;
    }
    if (currentHits.length > 15) {
      md += `\n_Exibindo 15 de ${currentHits.length} precedentes desta onda; íntegra acumulada em [${companionMdName}](${companionMdName})._\n`;
    }
  }

  return md.trimEnd() + "\n";
}
