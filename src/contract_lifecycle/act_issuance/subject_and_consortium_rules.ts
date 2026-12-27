// ============================================================================
// Regras 3.3 & 3.4 — Identidade Subjetiva, CNPJ Módulo 11, Matriz × Filial & Consórcio
// Acórdãos TCU 3.056/2008-P, 1.277/2015-P e 652/2022-P | Art. 67, § 10 Lei 14.133/2021
// ============================================================================

import type { ContractLifecycleRuleCheck, ManualCheckItem } from "../types.ts";
import {
  applyBpsRounded,
  formatCentsPtBr,
  formatQty,
  parseAndValidateCnpj,
  roundQtyScaled,
  type CnpjValidationResult,
} from "../money_and_cnpj.ts";
import type { ActConsortiumMember, ActIssuanceInput } from "./types.ts";

export interface SubjectRuleTags {
  INVALID_CNPJ_CHECK_DIGIT_BLOCK: string;
  CNPJ_MISMATCH_BLOCK: string;
  CONSORTIUM_NON_MEMBER_BLOCK: string;
  CONSORTIUM_QUOTA_EXCEEDED_BLOCK: string;
  CONSORTIUM_MEMBERS_UNVERIFIED_WARNING: string;
  BRANCH_ESTABLISHMENT_NOTICE: string;
}

export interface SubjectEvaluationContext {
  input: ActIssuanceInput;
  tags: SubjectRuleTags;
  effectiveContractedValueCents?: number;
  effectiveContractedQuantity?: number;
  cumulativeAttestedValueCents?: number;
  cumulativeAttestedQuantity?: number;
  blockingTags: string[];
  warningTags: string[];
  manualChecks: ManualCheckItem[];
  checks: ContractLifecycleRuleCheck[];
}

export interface SubjectEvaluationOutcome {
  contractorCnpj: CnpjValidationResult;
  beneficiaryCnpj: CnpjValidationResult;
  sameRoot8BranchNotice: boolean;
}

function pushUnique(list: string[], tag: string): void {
  if (!list.includes(tag)) list.push(tag);
}

function addManualCheck(items: ManualCheckItem[], code: string, item: string, basis: string): void {
  if (!items.some((m) => m.code === code)) {
    items.push({ code, item, basis });
  }
}

function matchesSuccession(
  succession: ActIssuanceInput["contract"]["declared_succession"],
  contractorNorm: string,
  contractorRoot8: string,
  beneficiaryNorm: string,
  beneficiaryRoot8: string,
): boolean {
  if (!succession?.declared || !succession.predecessor_cnpj || !succession.successor_cnpj) {
    return false;
  }
  const pred = parseAndValidateCnpj(succession.predecessor_cnpj);
  const succ = parseAndValidateCnpj(succession.successor_cnpj);
  if (!pred.valid || !succ.valid) return false;
  const predMatches = pred.normalized === contractorNorm || pred.root8 === contractorRoot8;
  const succMatches = succ.normalized === beneficiaryNorm || succ.root8 === beneficiaryRoot8;
  return predMatches && succMatches;
}

export function evaluateSubjectAndConsortiumRules(
  ctx: SubjectEvaluationContext,
): SubjectEvaluationOutcome {
  const { contract, act_request: req } = ctx.input;
  const contractorCnpj = parseAndValidateCnpj(contract.contractor_cnpj);
  const beneficiaryCnpj = parseAndValidateCnpj(req.beneficiary_cnpj);
  const cnpjDvIssues: string[] = [];

  if (!contractorCnpj.valid) cnpjDvIssues.push(`Contratada: ${contractorCnpj.reason}`);
  if (!beneficiaryCnpj.valid) cnpjDvIssues.push(`Beneficiário: ${beneficiaryCnpj.reason}`);

  const parsedMembers: Array<{ member: ActConsortiumMember; parsed: CnpjValidationResult }> = [];
  for (const m of contract.consortium?.declared_members ?? []) {
    const pm = parseAndValidateCnpj(m.cnpj);
    if (!pm.valid) cnpjDvIssues.push(`Consorciada (${m.cnpj}): ${pm.reason}`);
    parsedMembers.push({ member: m, parsed: pm });
  }

  if (
    contract.declared_succession?.predecessor_cnpj &&
    !parseAndValidateCnpj(contract.declared_succession.predecessor_cnpj).valid
  ) {
    cnpjDvIssues.push("Sucessão predecessora: CNPJ inválido");
  }
  if (
    contract.declared_succession?.successor_cnpj &&
    !parseAndValidateCnpj(contract.declared_succession.successor_cnpj).valid
  ) {
    cnpjDvIssues.push("Sucessão sucessora: CNPJ inválido");
  }
  if (cnpjDvIssues.length > 0) {
    pushUnique(ctx.blockingTags, ctx.tags.INVALID_CNPJ_CHECK_DIGIT_BLOCK);
  }

  let sameRoot8BranchNotice = false;
  const isConsortium = contract.consortium?.is_consortium === true;

  // Regra 3.3 — CNPJ DV & Matriz × Filial (Acórdãos TCU 3.056/2008-P, 1.277/2015-P, 652/2022-P)
  if (!isConsortium && contractorCnpj.valid && beneficiaryCnpj.valid) {
    if (beneficiaryCnpj.normalized === contractorCnpj.normalized) {
      ctx.checks.push({
        rule_id: "3.3",
        passed: cnpjDvIssues.length === 0,
        severity: cnpjDvIssues.length > 0 ? "BLOCKING" : "OK",
        detail: `CNPJ contratado e beneficiário idênticos (${contractorCnpj.formatted}).`,
      });
    } else if (beneficiaryCnpj.root8 === contractorCnpj.root8) {
      sameRoot8BranchNotice = true;
      pushUnique(ctx.warningTags, ctx.tags.BRANCH_ESTABLISHMENT_NOTICE);
      addManualCheck(
        ctx.manualChecks,
        "BRANCH_BILLING_ESTABLISHMENT",
        `Confirmar que o estabelecimento beneficiário ${beneficiaryCnpj.formatted} (mesma raiz ${beneficiaryCnpj.root8} de ${contractorCnpj.formatted}) é o estabelecimento faturador/executor do contrato.`,
        "Acórdãos TCU 3.056/2008-P, 1.277/2015-P e 652/2022-P",
      );
      ctx.checks.push({
        rule_id: "3.3",
        passed: cnpjDvIssues.length === 0,
        severity: cnpjDvIssues.length > 0 ? "BLOCKING" : "WARNING",
        detail: `Mesma raiz de 8 dígitos (${beneficiaryCnpj.root8}) com estabelecimento distinto (Matriz × Filial); não bloqueado, aviso emitido.`,
      });
    } else if (
      matchesSuccession(
        contract.declared_succession,
        contractorCnpj.normalized,
        contractorCnpj.root8,
        beneficiaryCnpj.normalized,
        beneficiaryCnpj.root8,
      )
    ) {
      addManualCheck(
        ctx.manualChecks,
        "SUCCESSION_INSTRUMENT_CHECK",
        `Conferir instrumento societário/apostilamento de sucessão declarado (${contract.declared_succession?.instrument_ref ?? "sem referência"}).`,
        "Continuidade subjetiva contratual",
      );
      ctx.checks.push({
        rule_id: "3.3",
        passed: cnpjDvIssues.length === 0,
        severity: cnpjDvIssues.length > 0 ? "BLOCKING" : "OK",
        detail: "Raiz distinta coberta por sucessão empresarial declarada compatível.",
      });
    } else {
      pushUnique(ctx.blockingTags, ctx.tags.CNPJ_MISMATCH_BLOCK);
      ctx.checks.push({
        rule_id: "3.3",
        passed: false,
        severity: "BLOCKING",
        detail: `Raiz CNPJ distinta (${beneficiaryCnpj.root8} !== ${contractorCnpj.root8}) sem consórcio válido nem sucessão declarada compatível.`,
      });
    }
  } else {
    ctx.checks.push({
      rule_id: "3.3",
      passed: cnpjDvIssues.length === 0,
      severity: cnpjDvIssues.length > 0 ? "BLOCKING" : "OK",
      detail:
        cnpjDvIssues.length > 0
          ? cnpjDvIssues.join("; ")
          : "CNPJs validados via Módulo 11 (vínculo subjetivo verificado pela regra 3.4 — Consórcio).",
    });
  }

  // Regra 3.4 — Consórcio (Art. 67, § 10 Lei 14.133/2021) + member_cap_value_cents/quantity
  if (isConsortium && beneficiaryCnpj.valid) {
    if (parsedMembers.length === 0) {
      // Regra 3.4a — Termo de Constituição não anexado (declared_members vazio/omitido):
      // NÃO bloqueia; emite WARNING + manual_check_items para conferência antes da assinatura.
      pushUnique(ctx.warningTags, ctx.tags.CONSORTIUM_MEMBERS_UNVERIFIED_WARNING);
      addManualCheck(
        ctx.manualChecks,
        "CONSORTIUM_CONSTITUTION_TERM_CHECK",
        "Conferir o Termo de Constituição do Consórcio, os percentuais de participação (share_bps) e a repartição de escopo/limites entre as consorciadas antes da assinatura do ACT.",
        "Art. 67, § 10 Lei 14.133/2021",
      );
      ctx.checks.push({
        rule_id: "3.4",
        passed: true,
        severity: "WARNING",
        detail:
          "Consórcio declarado sem lista de consorciadas (declared_members vazio/omitido); não bloqueado, conferência manual do Termo de Constituição exigida antes da assinatura.",
      });
    } else {
      const exactMatch = parsedMembers.find(
        (pm) => pm.parsed.valid && pm.parsed.normalized === beneficiaryCnpj.normalized,
      );
      const branchMatch = !exactMatch
        ? parsedMembers.find((pm) => pm.parsed.valid && pm.parsed.root8 === beneficiaryCnpj.root8)
        : undefined;
      const successionMatch =
        !exactMatch && !branchMatch
          ? parsedMembers.find(
              (pm) =>
                pm.parsed.valid &&
                matchesSuccession(
                  contract.declared_succession,
                  pm.parsed.normalized,
                  pm.parsed.root8,
                  beneficiaryCnpj.normalized,
                  beneficiaryCnpj.root8,
                ),
            )
          : undefined;
      const matched = exactMatch ?? branchMatch ?? successionMatch;

      if (!matched) {
        pushUnique(ctx.blockingTags, ctx.tags.CONSORTIUM_NON_MEMBER_BLOCK);
        ctx.checks.push({
          rule_id: "3.4",
          passed: false,
          severity: "BLOCKING",
          detail: `Beneficiário ${beneficiaryCnpj.formatted} não consta na lista de consorciadas declaradas.`,
        });
      } else {
        if (branchMatch) {
          sameRoot8BranchNotice = true;
          pushUnique(ctx.warningTags, ctx.tags.BRANCH_ESTABLISHMENT_NOTICE);
          addManualCheck(
            ctx.manualChecks,
            "BRANCH_BILLING_ESTABLISHMENT",
            `Confirmar que a filial ${beneficiaryCnpj.formatted} (mesma raiz ${beneficiaryCnpj.root8} da consorciada ${branchMatch.parsed.formatted}) é o estabelecimento faturador/executor.`,
            "Acórdãos TCU 3.056/2008-P, 1.277/2015-P e 652/2022-P",
          );
        }
        if (successionMatch) {
          addManualCheck(
            ctx.manualChecks,
            "SUCCESSION_INSTRUMENT_CHECK",
            `Conferir instrumento societário de sucessão da consorciada ${successionMatch.parsed.formatted}.`,
            "Art. 67, § 10 Lei 14.133/2021",
          );
        }

        const quotaIssues: string[] = [];
        const m = matched.member;
        if (
          m.share_bps !== undefined &&
          ctx.effectiveContractedValueCents !== undefined &&
          ctx.cumulativeAttestedValueCents !== undefined
        ) {
          const capVal = applyBpsRounded(ctx.effectiveContractedValueCents, m.share_bps);
          if (ctx.cumulativeAttestedValueCents > capVal) {
            quotaIssues.push(
              `Valor ${formatCentsPtBr(ctx.cumulativeAttestedValueCents)} > cota ${m.share_bps} bps (${formatCentsPtBr(capVal)})`,
            );
          }
        }
        if (
          m.share_bps !== undefined &&
          ctx.effectiveContractedQuantity !== undefined &&
          ctx.cumulativeAttestedQuantity !== undefined
        ) {
          const capQty = applyBpsRounded(roundQtyScaled(ctx.effectiveContractedQuantity), m.share_bps) / 1_000_000;
          if (roundQtyScaled(ctx.cumulativeAttestedQuantity) > roundQtyScaled(capQty)) {
            quotaIssues.push(
              `Qtd ${formatQty(ctx.cumulativeAttestedQuantity)} > cota ${m.share_bps} bps (${formatQty(capQty)})`,
            );
          }
        }
        if (
          m.member_cap_value_cents !== undefined &&
          ctx.cumulativeAttestedValueCents !== undefined &&
          ctx.cumulativeAttestedValueCents > m.member_cap_value_cents
        ) {
          quotaIssues.push(
            `Valor ${formatCentsPtBr(ctx.cumulativeAttestedValueCents)} > member_cap_value_cents (${formatCentsPtBr(m.member_cap_value_cents)})`,
          );
        }
        if (
          m.member_cap_quantity !== undefined &&
          ctx.cumulativeAttestedQuantity !== undefined &&
          roundQtyScaled(ctx.cumulativeAttestedQuantity) > roundQtyScaled(m.member_cap_quantity)
        ) {
          quotaIssues.push(
            `Qtd ${formatQty(ctx.cumulativeAttestedQuantity)} > member_cap_quantity (${formatQty(m.member_cap_quantity)})`,
          );
        }

        if (quotaIssues.length > 0) {
          pushUnique(ctx.blockingTags, ctx.tags.CONSORTIUM_QUOTA_EXCEEDED_BLOCK);
          ctx.checks.push({
            rule_id: "3.4",
            passed: false,
            severity: "BLOCKING",
            detail: quotaIssues.join("; "),
          });
        } else {
          ctx.checks.push({
            rule_id: "3.4",
            passed: true,
            severity: branchMatch ? "WARNING" : "OK",
            detail: `Consorciada verificada (${matched.parsed.formatted}) dentro da cota/escopo declarado.`,
          });
        }
      }
    }
  } else {
    ctx.checks.push({
      rule_id: "3.4",
      passed: true,
      severity: "OK",
      detail: "Contrato não estruturado em consórcio (N/A).",
    });
  }

  return { contractorCnpj, beneficiaryCnpj, sameRoot8BranchNotice };
}
