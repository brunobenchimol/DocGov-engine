// ============================================================================
// Avaliador Determinístico — Módulo act_issuance (Regras 3.1 a 3.7, v2.0.4)
// Sem compilação .docx hardcoded; 100% substância determinística em centavos inteiros.
// ============================================================================

import type {
  ContractLifecycleDecision,
  ContractLifecycleRuleCheck,
  ExecutionStatus,
  ManualCheckItem,
} from "../types.ts";
import {
  formatCentsPtBr,
  formatQty,
  getTodayUtcIsoDate,
  roundQtyScaled,
} from "../money_and_cnpj.ts";
import { evaluateSubjectAndConsortiumRules } from "./subject_and_consortium_rules.ts";
import type {
  ActIssuanceEvaluation,
  ActIssuanceInput,
  ActItemAuditOutcome,
} from "./types.ts";

export const ACT_ISSUANCE_TAGS = {
  UNEXECUTED_BALANCE_BLOCK: "[ACT_ISSUANCE_UNEXECUTED_BALANCE_BLOCK]",
  TERM_OR_CHRONOLOGY_BLOCK: "[ACT_ISSUANCE_TERM_OR_CHRONOLOGY_BLOCK]",
  FUTURE_DATE_BLOCK: "[ACT_ISSUANCE_FUTURE_DATE_BLOCK]",
  INVALID_CNPJ_CHECK_DIGIT_BLOCK: "[ACT_ISSUANCE_INVALID_CNPJ_CHECK_DIGIT_BLOCK]",
  CNPJ_MISMATCH_BLOCK: "[ACT_ISSUANCE_CNPJ_MISMATCH_BLOCK]",
  CONSORTIUM_NON_MEMBER_BLOCK: "[ACT_ISSUANCE_CONSORTIUM_NON_MEMBER_BLOCK]",
  CONSORTIUM_QUOTA_EXCEEDED_BLOCK: "[ACT_ISSUANCE_CONSORTIUM_QUOTA_EXCEEDED_BLOCK]",
  EVIDENCE_SHORTFALL_BLOCK: "[ACT_ISSUANCE_EVIDENCE_SHORTFALL_BLOCK]",
  BRANCH_ESTABLISHMENT_NOTICE: "[ACT_ISSUANCE_BRANCH_ESTABLISHMENT_NOTICE]",
  EXECUTION_STATUS_MISMATCH_WARNING: "[ACT_ISSUANCE_EXECUTION_STATUS_MISMATCH_WARNING]",
  DECLARATIVE_NO_EVIDENCE_WARNING: "[ACT_ISSUANCE_DECLARATIVE_NO_EVIDENCE_WARNING]",
  CONSORTIUM_MEMBERS_UNVERIFIED_WARNING: "[ACT_ISSUANCE_CONSORTIUM_MEMBERS_UNVERIFIED_WARNING]",
} as const;

const CONCLUDED_TEXT_RE =
  /\b(conclu[ií]d[oa]|encerrad[oa]|finalizad[oa]|executado integralmente|objeto cumprido)\b/i;
const PARTIAL_TEXT_RE =
  /\b(parcial|em andamento|em execu[cç][aã]o|vigente|em curso)\b/i;

function pushUnique(list: string[], tag: string): void {
  if (!list.includes(tag)) list.push(tag);
}

function sumDefinedInts(values: Array<number | undefined>): number | undefined {
  let found = false;
  let total = 0;
  for (const v of values) {
    if (v !== undefined) {
      found = true;
      total += v;
    }
  }
  return found ? total : undefined;
}

function sumDefinedQty(values: Array<number | undefined>): number | undefined {
  let found = false;
  let scaled = 0;
  for (const v of values) {
    if (v !== undefined) {
      found = true;
      scaled += roundQtyScaled(v);
    }
  }
  return found ? scaled / 1_000_000 : undefined;
}

function addManualCheck(items: ManualCheckItem[], code: string, item: string, basis: string): void {
  if (!items.some((m) => m.code === code)) {
    items.push({ code, item, basis });
  }
}

export function evaluateActIssuance(input: ActIssuanceInput): ActIssuanceEvaluation {
  const { contract, act_request: req } = input;
  const referenceDate = input.reference_date ?? getTodayUtcIsoDate();
  const blockingTags: string[] = [];
  const warningTags: string[] = [];
  const manualChecks: ManualCheckItem[] = [];
  const checks: ContractLifecycleRuleCheck[] = [];
  const items = req.items ?? [];
  const additives = contract.additives ?? [];
  const evidenceItems = req.evidence_items ?? [];

  let effectiveEndDate = contract.end_date;
  let addValueDelta = 0;
  let addQtyScaledDelta = 0;
  for (const add of additives) {
    if (add.new_end_date && add.new_end_date > effectiveEndDate) effectiveEndDate = add.new_end_date;
    if (add.delta_value_cents !== undefined) addValueDelta += add.delta_value_cents;
    if (add.delta_quantity !== undefined) addQtyScaledDelta += roundQtyScaled(add.delta_quantity);
  }
  const effectiveContractedValueCents =
    contract.contracted_value_cents !== undefined
      ? contract.contracted_value_cents + addValueDelta
      : undefined;
  const effectiveContractedQuantity =
    contract.contracted_quantity !== undefined
      ? (roundQtyScaled(contract.contracted_quantity) + addQtyScaledDelta) / 1_000_000
      : undefined;

  const currentAttestedValue = req.attested_value_cents ?? sumDefinedInts(items.map((it) => it.attested_value_cents));
  const itemsPrevValue = sumDefinedInts(items.map((it) => it.previously_attested_value_cents));
  const prevAttestedValue = req.cumulative_previously_attested_cents ?? itemsPrevValue ?? 0;
  const cumulativeAttestedValueCents =
    currentAttestedValue !== undefined || req.cumulative_previously_attested_cents !== undefined || itemsPrevValue !== undefined
      ? (currentAttestedValue ?? 0) + prevAttestedValue
      : undefined;

  const currentAttestedQty = req.attested_quantity ?? sumDefinedQty(items.map((it) => it.attested_quantity));
  const itemsPrevQty = sumDefinedQty(items.map((it) => it.previously_attested_quantity));
  const prevAttestedQty = req.cumulative_previously_attested_quantity ?? itemsPrevQty ?? 0;
  const cumulativeAttestedQuantity =
    currentAttestedQty !== undefined || req.cumulative_previously_attested_quantity !== undefined || itemsPrevQty !== undefined
      ? (roundQtyScaled(currentAttestedQty ?? 0) + roundQtyScaled(prevAttestedQty)) / 1_000_000
      : undefined;

  const hasGlobalEvidence = evidenceItems.length > 0;
  const hasItemEvidence = items.some((it) => it.evidenced_value_cents !== undefined || it.evidenced_quantity !== undefined);
  const declarativeMode = !hasGlobalEvidence && !hasItemEvidence;
  const evidencedTotalValueCents = hasGlobalEvidence
    ? sumDefinedInts(evidenceItems.map((e) => e.value_cents))
    : sumDefinedInts(items.map((it) => it.evidenced_value_cents));
  const evidencedTotalQuantity = hasGlobalEvidence
    ? sumDefinedQty(evidenceItems.map((e) => e.quantity))
    : sumDefinedQty(items.map((it) => it.evidenced_quantity));

  // Regra 3.1 — Teto Executado <= Contratado (+ aditivos), global e multi-item
  const r31Issues: string[] = [];
  if (
    effectiveContractedValueCents !== undefined &&
    cumulativeAttestedValueCents !== undefined &&
    cumulativeAttestedValueCents > effectiveContractedValueCents
  ) {
    r31Issues.push(`Global valor: atestado acumulado ${formatCentsPtBr(cumulativeAttestedValueCents)} > teto ${formatCentsPtBr(effectiveContractedValueCents)}`);
  }
  if (
    effectiveContractedQuantity !== undefined &&
    cumulativeAttestedQuantity !== undefined &&
    roundQtyScaled(cumulativeAttestedQuantity) > roundQtyScaled(effectiveContractedQuantity)
  ) {
    r31Issues.push(`Global qtd: atestado acumulado ${formatQty(cumulativeAttestedQuantity)} > teto ${formatQty(effectiveContractedQuantity)}`);
  }

  const itemOutcomes: ActItemAuditOutcome[] = [];
  const r35Issues: string[] = [];
  for (const it of items) {
    const cumVal =
      it.attested_value_cents !== undefined || it.previously_attested_value_cents !== undefined
        ? (it.attested_value_cents ?? 0) + (it.previously_attested_value_cents ?? 0)
        : undefined;
    const cumQty =
      it.attested_quantity !== undefined || it.previously_attested_quantity !== undefined
        ? (roundQtyScaled(it.attested_quantity ?? 0) + roundQtyScaled(it.previously_attested_quantity ?? 0)) / 1_000_000
        : undefined;

    let itemBalanceExceeded = false;
    if (it.contracted_value_cents !== undefined && cumVal !== undefined && cumVal > it.contracted_value_cents) {
      itemBalanceExceeded = true;
      r31Issues.push(`Item ${it.item_code} valor: ${formatCentsPtBr(cumVal)} > ${formatCentsPtBr(it.contracted_value_cents)}`);
    }
    if (it.contracted_quantity !== undefined && cumQty !== undefined && roundQtyScaled(cumQty) > roundQtyScaled(it.contracted_quantity)) {
      itemBalanceExceeded = true;
      r31Issues.push(`Item ${it.item_code} qtd: ${formatQty(cumQty)} > ${formatQty(it.contracted_quantity)}`);
    }

    let itemEvidenceShortfall = false;
    if (!declarativeMode && it.evidenced_value_cents !== undefined && it.attested_value_cents !== undefined && it.attested_value_cents > it.evidenced_value_cents) {
      itemEvidenceShortfall = true;
      r35Issues.push(`Item ${it.item_code} valor: atestado ${formatCentsPtBr(it.attested_value_cents)} > evidenciado ${formatCentsPtBr(it.evidenced_value_cents)}`);
    }
    if (!declarativeMode && it.evidenced_quantity !== undefined && it.attested_quantity !== undefined && roundQtyScaled(it.attested_quantity) > roundQtyScaled(it.evidenced_quantity)) {
      itemEvidenceShortfall = true;
      r35Issues.push(`Item ${it.item_code} qtd: atestado ${formatQty(it.attested_quantity)} > evidenciado ${formatQty(it.evidenced_quantity)}`);
    }

    itemOutcomes.push({
      item_code: it.item_code,
      description: it.description,
      unit_label: it.unit_label,
      contracted_value_cents: it.contracted_value_cents,
      cumulative_attested_value_cents: cumVal,
      remaining_value_cents: it.contracted_value_cents !== undefined && cumVal !== undefined ? it.contracted_value_cents - cumVal : undefined,
      evidenced_value_cents: it.evidenced_value_cents,
      contracted_quantity: it.contracted_quantity,
      cumulative_attested_quantity: cumQty,
      remaining_quantity: it.contracted_quantity !== undefined && cumQty !== undefined ? (roundQtyScaled(it.contracted_quantity) - roundQtyScaled(cumQty)) / 1_000_000 : undefined,
      evidenced_quantity: it.evidenced_quantity,
      balance_exceeded: itemBalanceExceeded,
      evidence_shortfall: itemEvidenceShortfall,
    });
  }

  if (r31Issues.length > 0) {
    pushUnique(blockingTags, ACT_ISSUANCE_TAGS.UNEXECUTED_BALANCE_BLOCK);
    checks.push({ rule_id: "3.1", passed: false, severity: "BLOCKING", detail: r31Issues.join("; ") });
  } else {
    checks.push({ rule_id: "3.1", passed: true, severity: "OK", detail: "Saldo atestado acumulado dentro do teto contratado (+ aditivos) global e por item." });
  }

  // Regra 3.2 — Vigência & Cronologia (sem data futura)
  const r32TermIssues: string[] = [];
  if (effectiveEndDate < contract.start_date) r32TermIssues.push(`Vigência invertida (${contract.start_date} > ${effectiveEndDate})`);
  if (req.attested_start_date > req.attested_end_date) r32TermIssues.push(`Período atestado invertido (${req.attested_start_date} > ${req.attested_end_date})`);
  if (req.attested_start_date < contract.start_date) r32TermIssues.push(`Início atestado (${req.attested_start_date}) anterior ao início (${contract.start_date})`);
  if (req.attested_end_date > effectiveEndDate) r32TermIssues.push(`Fim atestado (${req.attested_end_date}) posterior à vigência efetiva (${effectiveEndDate})`);
  const r32FutureIssues = req.attested_start_date > referenceDate || req.attested_end_date > referenceDate
    ? [`Período atestado possui data futura face à referência (${referenceDate})`]
    : [];
  if (r32TermIssues.length > 0) pushUnique(blockingTags, ACT_ISSUANCE_TAGS.TERM_OR_CHRONOLOGY_BLOCK);
  if (r32FutureIssues.length > 0) pushUnique(blockingTags, ACT_ISSUANCE_TAGS.FUTURE_DATE_BLOCK);
  const r32All = [...r32TermIssues, ...r32FutureIssues];
  checks.push({
    rule_id: "3.2",
    passed: r32All.length === 0,
    severity: r32All.length > 0 ? "BLOCKING" : "OK",
    detail: r32All.length > 0 ? r32All.join("; ") : `Período atestado (${req.attested_start_date} a ${req.attested_end_date}) contido na vigência efetiva (${contract.start_date} a ${effectiveEndDate}) e <= ${referenceDate}.`,
  });

  // Regras 3.3 & 3.4 — CNPJ Módulo 11, Matriz × Filial & Consórcio
  const subject = evaluateSubjectAndConsortiumRules({
    input,
    tags: ACT_ISSUANCE_TAGS,
    effectiveContractedValueCents,
    effectiveContractedQuantity,
    cumulativeAttestedValueCents,
    cumulativeAttestedQuantity,
    blockingTags,
    warningTags,
    manualChecks,
    checks,
  });

  // Regras 3.5 & 3.7 — Lastro de Evidências (global + multi-item) ou Modo Declarativo
  if (declarativeMode) {
    pushUnique(warningTags, ACT_ISSUANCE_TAGS.DECLARATIVE_NO_EVIDENCE_WARNING);
    addManualCheck(manualChecks, "EVIDENCE_DOCS_CHECK", "Conferir OS, medições, NFs ou TRD que comprovem o quantitativo/valor atestado.", "Regra 3.7 — Modo declarativo sem evidências anexas");
    addManualCheck(manualChecks, "UNDISCLOSED_ADDITIVES_CHECK", "Verificar existência de termos aditivos ou apostilamentos não declarados no JSON.", "Art. 124 Lei 14.133/2021");
    addManualCheck(manualChecks, "EXECUTION_PERIOD_CHECK", "Confirmar datas efetivas de início/fim e eventuais suspensões ou paralisações.", "Art. 88, §§ 3º–4º Lei 14.133/2021");
    addManualCheck(manualChecks, "BENEFICIARY_REGULARITY_CHECK", "Validar identidade, assinatura do gestor/fiscal e eventual subcontratação vedada.", "Art. 122 Lei 14.133/2021");
    checks.push({ rule_id: "3.5", passed: true, severity: "OK", detail: "Sem evidências anexadas — avaliação delegada ao modo declarativo (regra 3.7)." });
    checks.push({ rule_id: "3.7", passed: true, severity: "WARNING", detail: "Modo declarativo ativo: zero bloqueio por ausência de OS/NFs; emitida lista manual_check_items." });
  } else {
    if (hasGlobalEvidence && evidencedTotalValueCents !== undefined && currentAttestedValue !== undefined && currentAttestedValue > evidencedTotalValueCents) {
      r35Issues.unshift(`Global valor: atestado ${formatCentsPtBr(currentAttestedValue)} > evidenciado ${formatCentsPtBr(evidencedTotalValueCents)}`);
    }
    if (hasGlobalEvidence && evidencedTotalQuantity !== undefined && currentAttestedQty !== undefined && roundQtyScaled(currentAttestedQty) > roundQtyScaled(evidencedTotalQuantity)) {
      r35Issues.unshift(`Global qtd: atestado ${formatQty(currentAttestedQty)} > evidenciado ${formatQty(evidencedTotalQuantity)}`);
    }
    if (r35Issues.length > 0) {
      pushUnique(blockingTags, ACT_ISSUANCE_TAGS.EVIDENCE_SHORTFALL_BLOCK);
      checks.push({ rule_id: "3.5", passed: false, severity: "BLOCKING", detail: r35Issues.join("; ") });
    } else {
      checks.push({ rule_id: "3.5", passed: true, severity: "OK", detail: "Lastro de evidências compatível (Atestado <= Evidenciado) global e por item." });
    }
    checks.push({ rule_id: "3.7", passed: true, severity: "OK", detail: "Modo evidenciado (OS/medições/NFs ou evidências por item fornecidas)." });
  }

  // Regra 3.6 — execution_status pela vigência + alerta de divergência declarada/textual
  const executionStatus: ExecutionStatus = referenceDate <= effectiveEndDate ? "PARTIAL_IN_PROGRESS" : "CONCLUDED";
  const mismatchReasons: string[] = [];
  if (req.declared_execution_status && req.declared_execution_status !== executionStatus) {
    mismatchReasons.push(`declared_execution_status (${req.declared_execution_status}) diverge do derivado pela vigência (${executionStatus})`);
  }
  if (req.declared_execution_text) {
    if (executionStatus === "PARTIAL_IN_PROGRESS" && CONCLUDED_TEXT_RE.test(req.declared_execution_text)) {
      mismatchReasons.push("texto declarado indica conclusão/encerramento, mas a vigência efetiva segue ativa");
    }
    if (executionStatus === "CONCLUDED" && PARTIAL_TEXT_RE.test(req.declared_execution_text)) {
      mismatchReasons.push("texto declarado indica execução parcial/em andamento, mas a vigência efetiva já encerrou");
    }
  }
  if (mismatchReasons.length > 0) pushUnique(warningTags, ACT_ISSUANCE_TAGS.EXECUTION_STATUS_MISMATCH_WARNING);
  checks.push({
    rule_id: "3.6",
    passed: true,
    severity: mismatchReasons.length > 0 ? "WARNING" : "OK",
    detail: mismatchReasons.length > 0
      ? `execution_status=${executionStatus}; ${mismatchReasons.join("; ")}.`
      : `execution_status=${executionStatus} consistente com vigência efetiva até ${effectiveEndDate} (ref. ${referenceDate}).`,
  });

  const decision: ContractLifecycleDecision =
    blockingTags.length > 0 ? "REJECTED" : warningTags.length > 0 ? "APPROVED_WITH_WARNINGS" : "APPROVED";

  return {
    module: "act_issuance",
    decision,
    execution_status: executionStatus,
    declarative_mode: declarativeMode,
    same_root8_branch_notice: subject.sameRoot8BranchNotice,
    reference_date: referenceDate,
    contract_number: contract.contract_number,
    act_id: req.act_id,
    contractor_cnpj_normalized: subject.contractorCnpj.normalized,
    contractor_cnpj_formatted: subject.contractorCnpj.formatted,
    beneficiary_cnpj_normalized: subject.beneficiaryCnpj.normalized,
    beneficiary_cnpj_formatted: subject.beneficiaryCnpj.formatted,
    effective_end_date: effectiveEndDate,
    effective_contracted_value_cents: effectiveContractedValueCents,
    effective_contracted_quantity: effectiveContractedQuantity,
    cumulative_attested_value_cents: cumulativeAttestedValueCents,
    cumulative_attested_quantity: cumulativeAttestedQuantity,
    evidenced_total_value_cents: evidencedTotalValueCents,
    evidenced_total_quantity: evidencedTotalQuantity,
    blocking_tags: blockingTags,
    warning_tags: warningTags,
    manual_check_items: manualChecks,
    checks,
    item_outcomes: itemOutcomes,
  };
}
