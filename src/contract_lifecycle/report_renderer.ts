// ============================================================================
// Renderizador Markdown/JSON + Envelope Bimodal Lei 2 — src/contract_lifecycle/
// Zero compilação .docx hardcoded; forma é 100% via templates no domínio docs.
// ============================================================================

import { existsSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { VERSION } from "../constants/index.ts";
import { buildHybridMcpEnvelope } from "../utils/mcp_hybrid_output.ts";
import { formatCompactMcpPath } from "../utils/json.ts";
import { resolveWorkspacePath } from "../utils/paths.ts";
import {
  createIsolatedEphemeralDir,
  redirectInputsDirToSiblingState,
} from "../utils/ephemeral_scope.ts";
import type { ActIssuanceEvaluation } from "./act_issuance/types.ts";
import { formatCentsPtBr, formatQty, sanitizeArtifactStem } from "./money_and_cnpj.ts";
import type { ContractLifecycleRunOptions, ContractLifecycleSyntheticResult } from "./types.ts";

export function renderActIssuanceMarkdown(ev: ActIssuanceEvaluation): string {
  const lines: string[] = [
    `# Auditoria de Ciclo de Vida Contratual — \`act_issuance\` (\`v${VERSION}\`)`,
    "",
    `- **Contrato:** \`${ev.contract_number}\`${ev.act_id ? ` | **ACT ID:** \`${ev.act_id}\`` : ""}`,
    `- **Decisão:** \`${ev.decision}\` | **Status de Execução:** \`${ev.execution_status}\` | **Modo Declarativo:** \`${ev.declarative_mode}\``,
    `- **Data de Referência:** \`${ev.reference_date}\` | **Vigência Efetiva (c/ aditivos):** \`${ev.effective_end_date}\``,
    `- **Contratada:** \`${ev.contractor_cnpj_formatted}\` | **Beneficiário:** \`${ev.beneficiary_cnpj_formatted}\``,
    "",
    "> **Separação Substância × Forma:** Esta ferramenta valida exclusivamente a substância determinística. A compilação `.docx`/`.pdf` do ACT ocorre via `build_docx_template` + `fill_docx_template` (domínio `docs`).",
    "",
    "## 1. Resumo Quantitativo & Financeiro",
    "",
    `- **Teto Contratado Efetivo (valor):** ${ev.effective_contracted_value_cents !== undefined ? formatCentsPtBr(ev.effective_contracted_value_cents) : "N/I"}`,
    `- **Atestado Acumulado (valor):** ${ev.cumulative_attested_value_cents !== undefined ? formatCentsPtBr(ev.cumulative_attested_value_cents) : "N/I"}`,
    `- **Evidenciado (valor):** ${ev.evidenced_total_value_cents !== undefined ? formatCentsPtBr(ev.evidenced_total_value_cents) : "N/I (modo declarativo ou não informado)"}`,
    `- **Teto Contratado Efetivo (qtd):** ${ev.effective_contracted_quantity !== undefined ? formatQty(ev.effective_contracted_quantity) : "N/I"}`,
    `- **Atestado Acumulado (qtd):** ${ev.cumulative_attested_quantity !== undefined ? formatQty(ev.cumulative_attested_quantity) : "N/I"}`,
    `- **Evidenciado (qtd):** ${ev.evidenced_total_quantity !== undefined ? formatQty(ev.evidenced_total_quantity) : "N/I"}`,
    "",
    "## 2. Verificações Determinísticas (Regras 3.1–3.7)",
    "",
    "| Regra | Status | Severidade | Detalhe |",
    "| :---: | :---: | :---: | :--- |",
    ...ev.checks.map((c) => `| ${c.rule_id} | ${c.passed ? "OK" : "FALHA"} | \`${c.severity}\` | ${c.detail.replace(/\|/g, "/")} |`),
    "",
  ];

  if (ev.item_outcomes.length > 0) {
    lines.push(
      "## 3. Detalhamento Multi-Item",
      "",
      "| Item | Contratado (R$/Qtd) | Atestado Acum. | Evidenciado | Saldo | Alertas |",
      "| :--- | :--- | :--- | :--- | :--- | :--- |",
      ...ev.item_outcomes.map((it) => {
        const contr = `${it.contracted_value_cents !== undefined ? formatCentsPtBr(it.contracted_value_cents) : "-"} / ${it.contracted_quantity !== undefined ? formatQty(it.contracted_quantity) : "-"}`;
        const att = `${it.cumulative_attested_value_cents !== undefined ? formatCentsPtBr(it.cumulative_attested_value_cents) : "-"} / ${it.cumulative_attested_quantity !== undefined ? formatQty(it.cumulative_attested_quantity) : "-"}`;
        const evid = `${it.evidenced_value_cents !== undefined ? formatCentsPtBr(it.evidenced_value_cents) : "-"} / ${it.evidenced_quantity !== undefined ? formatQty(it.evidenced_quantity) : "-"}`;
        const rem = `${it.remaining_value_cents !== undefined ? formatCentsPtBr(it.remaining_value_cents) : "-"} / ${it.remaining_quantity !== undefined ? formatQty(it.remaining_quantity) : "-"}`;
        const flags = [it.balance_exceeded ? "SALDO_EXCEDIDO" : "", it.evidence_shortfall ? "LASTRO_INSUF" : ""].filter(Boolean).join(", ") || "OK";
        return `| \`${it.item_code}\` | ${contr} | ${att} | ${evid} | ${rem} | ${flags} |`;
      }),
      "",
    );
  }

  lines.push("## 4. Tags Emitidas", "");
  lines.push(`- **Bloqueantes (${ev.blocking_tags.length}):** ${ev.blocking_tags.length > 0 ? ev.blocking_tags.map((t) => `\`${t}\``).join(", ") : "nenhuma"}`);
  lines.push(`- **Alertas (${ev.warning_tags.length}):** ${ev.warning_tags.length > 0 ? ev.warning_tags.map((t) => `\`${t}\``).join(", ") : "nenhum"}`);
  lines.push("");

  if (ev.manual_check_items.length > 0) {
    lines.push("## 5. Itens de Verificação Manual (`manual_check_items`)", "");
    for (const m of ev.manual_check_items) {
      lines.push(`- **\`${m.code}\`:** ${m.item} _(${m.basis})_`);
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

function resolveOutputDirectory(options: ContractLifecycleRunOptions): string {
  let outDir: string;
  if (options.workspaceDir) {
    outDir = resolveWorkspacePath(options.workspaceDir);
  } else if (options.sourceFilePath) {
    outDir = redirectInputsDirToSiblingState(options.sourceFilePath) ?? dirname(options.sourceFilePath);
  } else {
    outDir = createIsolatedEphemeralDir("contract_lifecycle");
  }
  if (!existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true });
  }
  return outDir;
}

export async function persistAndBuildLifecycleEnvelope(
  ev: ActIssuanceEvaluation,
  options: ContractLifecycleRunOptions,
): Promise<{
  evaluation: ActIssuanceEvaluation;
  synthetic: ContractLifecycleSyntheticResult;
  envelopeJson: string;
}> {
  const outDir = resolveOutputDirectory(options);
  const rawStem = ev.act_id ?? (options.sourceFilePath ? basename(options.sourceFilePath) : "audit");
  const stem = sanitizeArtifactStem(rawStem);
  const mdPath = join(outDir, `contract_lifecycle_${stem}.md`);
  const jsonPath = join(outDir, `contract_lifecycle_${stem}.json`);

  const markdown = renderActIssuanceMarkdown(ev);
  const jsonContent = JSON.stringify(ev, null, 2) + "\n";

  const basePayload: Record<string, any> = {
    status: "success" as const,
    engine_version: VERSION,
    module: ev.module,
    decision: ev.decision,
    execution_status: ev.execution_status,
    declarative_mode: ev.declarative_mode,
    blocking_tags: [...ev.blocking_tags],
    warning_tags: [...ev.warning_tags],
    manual_check_items: [...ev.manual_check_items],
    json_artifact_path: formatCompactMcpPath(jsonPath),
    summary_metrics: {
      ...(ev.act_id ? { act_id: ev.act_id } : {}),
      contract_number: ev.contract_number,
      reference_date: ev.reference_date,
      contractor_cnpj: ev.contractor_cnpj_normalized,
      beneficiary_cnpj: ev.beneficiary_cnpj_normalized,
      same_root8_branch_notice: ev.same_root8_branch_notice,
      items_checked: ev.item_outcomes.length,
      evidence_count: ev.declarative_mode ? 0 : Math.max(ev.item_outcomes.filter((i) => i.evidenced_value_cents !== undefined || i.evidenced_quantity !== undefined).length, ev.evidenced_total_value_cents !== undefined || ev.evidenced_total_quantity !== undefined ? 1 : 0),
      checks_passed: ev.checks.filter((c) => c.passed).length,
      checks_total: ev.checks.length,
    },
    next_step_hint:
      ev.decision === "REJECTED"
        ? `Rejeitado (${ev.blocking_tags.length} bloqueio(s)). Corrija antes de preencher template DOCX.`
        : ev.decision === "APPROVED_WITH_WARNINGS"
          ? `Aprovado com alertas (${ev.warning_tags.length}). Revise manual_check_items antes de preencher template DOCX.`
          : "Aprovado. Pronto para preencher template DOCX via fill_docx_template (domínio docs).",
  };

  const envelope = await buildHybridMcpEnvelope({
    basePayload,
    artifactPath: mdPath,
    displayArtifactPath: formatCompactMcpPath(mdPath),
    markdownContent: markdown,
    writeMode: "write_behind",
    deferWrite: options.deferMarkdownWrite,
    syncCompanionWrites: [{ filePath: jsonPath, content: jsonContent }],
    compactForPointer: (synthetic, targetBytes) => {
      const sizeOf = () => Buffer.byteLength(JSON.stringify(synthetic), "utf8");
      if (sizeOf() > targetBytes) {
        delete synthetic.summary_metrics;
      }
      if (sizeOf() > targetBytes && Array.isArray(synthetic.manual_check_items) && synthetic.manual_check_items.length > 0) {
        synthetic.manual_check_items = synthetic.manual_check_items.map((m: { code: string }) => ({
          code: m.code,
          item: "ver_dossie",
          basis: "json_artifact_path",
        }));
      }
      if (sizeOf() > targetBytes && Array.isArray(synthetic.manual_check_items)) {
        synthetic.manual_check_items = [];
      }
      if (sizeOf() > targetBytes) {
        synthetic.json_artifact_path = basename(jsonPath);
      }
    },
  });

  return {
    evaluation: ev,
    synthetic: envelope.payload as unknown as ContractLifecycleSyntheticResult,
    envelopeJson: envelope.json,
  };
}
