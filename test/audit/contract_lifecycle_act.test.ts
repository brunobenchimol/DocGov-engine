import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ACT_ISSUANCE_TAGS,
  auditContractLifecycle,
  evaluateActIssuance,
  type ActIssuanceInput,
} from "../../src/contract_lifecycle/index.ts";

const MATRIZ = "11222333000181";
const FILIAL = "11222333000262";
const OUTRA_EMPRESA = "11444777000161";

function baseInput(): ActIssuanceInput {
  return {
    module: "act_issuance",
    case_id: "CASO-ACT-TEST",
    reference_date: "2026-06-30",
    contract: {
      contract_number: "CT-100/2025",
      contract_regime: "LEI_14133",
      contractor_cnpj: MATRIZ,
      contractor_legal_name: "ORGAO_A",
      start_date: "2025-01-01",
      end_date: "2026-12-31",
      contracted_value_cents: 10_000_000,
      contracted_quantity: 100,
      unit_label: "UN",
    },
    act_request: {
      act_id: "act_base",
      beneficiary_cnpj: MATRIZ,
      attested_start_date: "2025-02-01",
      attested_end_date: "2025-12-31",
      attested_value_cents: 4_000_000,
      attested_quantity: 40,
      evidence_items: [{ doc_type: "NF", doc_id: "NF-1", value_cents: 4_000_000, quantity: 40 }],
    },
  };
}

describe("contract_lifecycle — act_issuance (Regras 3.1–3.7, Ajustes TCU & Lei 2 Bimodal)", () => {
  const tempDirs: string[] = [];
  const origInline = process.env.MCP_INLINE_MAX_BYTES;

  function makeCaseStateDir(): string {
    const root = mkdtempSync(join(tmpdir(), "docgov_cases_"));
    tempDirs.push(root);
    const dir = join(root, "cases", "caso_act", "state");
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  afterEach(() => {
    if (origInline === undefined) delete process.env.MCP_INLINE_MAX_BYTES;
    else process.env.MCP_INLINE_MAX_BYTES = origInline;
    for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("aprova caso limpo evidenciado com execution_status PARTIAL_IN_PROGRESS pela vigência", () => {
    const ev = evaluateActIssuance(baseInput());
    expect(ev.decision).toBe("APPROVED");
    expect(ev.execution_status).toBe("PARTIAL_IN_PROGRESS");
    expect(ev.declarative_mode).toBe(false);
    expect(ev.blocking_tags).toEqual([]);
    expect(ev.warning_tags).toEqual([]);
  });

  it("3.1 bloqueia excesso global e multi-item (+ aditivos e acumulado)", () => {
    const inp = baseInput();
    inp.contract.additives = [{ additive_id: "TA-1", delta_value_cents: 2_000_000, delta_quantity: 20 }];
    inp.act_request.cumulative_previously_attested_cents = 9_000_000;
    inp.act_request.items = [
      {
        item_code: "IT-01",
        contracted_quantity: 10,
        attested_quantity: 8,
        previously_attested_quantity: 5,
      },
    ];
    const ev = evaluateActIssuance(inp);
    expect(ev.decision).toBe("REJECTED");
    expect(ev.blocking_tags).toContain(ACT_ISSUANCE_TAGS.UNEXECUTED_BALANCE_BLOCK);
    expect(ev.item_outcomes[0]?.balance_exceeded).toBe(true);
    const r31 = ev.checks.find((c) => c.rule_id === "3.1")!;
    expect(r31.detail).toContain("Global valor");
    expect(r31.detail).toContain("Item IT-01 qtd");
  });

  it("3.2 bloqueia período fora da vigência e data futura", () => {
    const inp = baseInput();
    inp.act_request.attested_end_date = "2027-02-01";
    const ev = evaluateActIssuance(inp);
    expect(ev.decision).toBe("REJECTED");
    expect(ev.blocking_tags).toContain(ACT_ISSUANCE_TAGS.TERM_OR_CHRONOLOGY_BLOCK);
    expect(ev.blocking_tags).toContain(ACT_ISSUANCE_TAGS.FUTURE_DATE_BLOCK);
  });

  it("3.3a/b: DV inválido bloqueia; raiz distinta bloqueia; Matriz × Filial (mesma raiz 8) NUNCA bloqueia", () => {
    const badDv = baseInput();
    badDv.act_request.beneficiary_cnpj = "11222333000180";
    expect(evaluateActIssuance(badDv).blocking_tags).toContain(ACT_ISSUANCE_TAGS.INVALID_CNPJ_CHECK_DIGIT_BLOCK);

    const diffRoot = baseInput();
    diffRoot.act_request.beneficiary_cnpj = OUTRA_EMPRESA;
    const evDiff = evaluateActIssuance(diffRoot);
    expect(evDiff.decision).toBe("REJECTED");
    expect(evDiff.blocking_tags).toContain(ACT_ISSUANCE_TAGS.CNPJ_MISMATCH_BLOCK);

    const branch = baseInput();
    branch.act_request.beneficiary_cnpj = FILIAL;
    const evBranch = evaluateActIssuance(branch);
    expect(evBranch.decision).toBe("APPROVED_WITH_WARNINGS");
    expect(evBranch.same_root8_branch_notice).toBe(true);
    expect(evBranch.blocking_tags).toEqual([]);
    expect(evBranch.warning_tags).toContain(ACT_ISSUANCE_TAGS.BRANCH_ESTABLISHMENT_NOTICE);
    expect(evBranch.manual_check_items.some((m) => m.code === "BRANCH_BILLING_ESTABLISHMENT")).toBe(true);
  });

  it("3.3b aceita sucessão empresarial declarada compatível sem bloquear", () => {
    const inp = baseInput();
    inp.act_request.beneficiary_cnpj = OUTRA_EMPRESA;
    inp.contract.declared_succession = {
      declared: true,
      predecessor_cnpj: MATRIZ,
      successor_cnpj: OUTRA_EMPRESA,
      instrument_ref: "TA-SUC-01/2026",
    };
    const ev = evaluateActIssuance(inp);
    expect(ev.decision).toBe("APPROVED");
    expect(ev.manual_check_items.some((m) => m.code === "SUCCESSION_INSTRUMENT_CHECK")).toBe(true);
  });

  it("3.4 valida consorciada, Matriz×Filial de consorciada, share_bps e member_cap_value_cents/quantity", () => {
    const nonMember = baseInput();
    nonMember.contract.consortium = {
      is_consortium: true,
      declared_members: [{ cnpj: MATRIZ, share_bps: 5000 }],
    };
    nonMember.act_request.beneficiary_cnpj = OUTRA_EMPRESA;
    expect(evaluateActIssuance(nonMember).blocking_tags).toContain(ACT_ISSUANCE_TAGS.CONSORTIUM_NON_MEMBER_BLOCK);

    const branchCons = baseInput();
    branchCons.contract.consortium = {
      is_consortium: true,
      declared_members: [
        {
          cnpj: MATRIZ,
          share_bps: 5000,
          member_cap_value_cents: 6_000_000,
          member_cap_quantity: 50,
        },
      ],
    };
    branchCons.act_request.beneficiary_cnpj = FILIAL;
    const evBranchCons = evaluateActIssuance(branchCons);
    expect(evBranchCons.decision).toBe("APPROVED_WITH_WARNINGS");
    expect(evBranchCons.warning_tags).toContain(ACT_ISSUANCE_TAGS.BRANCH_ESTABLISHMENT_NOTICE);

    const overCap = baseInput();
    overCap.contract.consortium = {
      is_consortium: true,
      declared_members: [
        { cnpj: MATRIZ, share_bps: 8000, member_cap_value_cents: 3_000_000, member_cap_quantity: 30 },
      ],
    };
    const evOver = evaluateActIssuance(overCap);
    expect(evOver.decision).toBe("REJECTED");
    expect(evOver.blocking_tags).toContain(ACT_ISSUANCE_TAGS.CONSORTIUM_QUOTA_EXCEEDED_BLOCK);
  });

  it("3.4a não bloqueia consórcio sem declared_members (vazio ou omitido) e emite WARNING + manual_check_items", () => {
    const emptyMembers = baseInput();
    emptyMembers.contract.consortium = {
      is_consortium: true,
      declared_members: [],
    };
    emptyMembers.act_request.beneficiary_cnpj = OUTRA_EMPRESA;
    const evEmpty = evaluateActIssuance(emptyMembers);
    expect(evEmpty.decision).toBe("APPROVED_WITH_WARNINGS");
    expect(evEmpty.blocking_tags).toEqual([]);
    expect(evEmpty.warning_tags).toContain(ACT_ISSUANCE_TAGS.CONSORTIUM_MEMBERS_UNVERIFIED_WARNING);
    expect(evEmpty.warning_tags).not.toContain(ACT_ISSUANCE_TAGS.CONSORTIUM_NON_MEMBER_BLOCK);
    expect(evEmpty.manual_check_items.some((m) => m.code === "CONSORTIUM_CONSTITUTION_TERM_CHECK")).toBe(true);
    expect(evEmpty.checks.find((c) => c.rule_id === "3.4")?.severity).toBe("WARNING");

    const omittedMembers = baseInput();
    omittedMembers.contract.consortium = { is_consortium: true };
    omittedMembers.act_request.beneficiary_cnpj = OUTRA_EMPRESA;
    const evOmitted = evaluateActIssuance(omittedMembers);
    expect(evOmitted.decision).toBe("APPROVED_WITH_WARNINGS");
    expect(evOmitted.blocking_tags).toEqual([]);
    expect(evOmitted.warning_tags).toContain(ACT_ISSUANCE_TAGS.CONSORTIUM_MEMBERS_UNVERIFIED_WARNING);
    expect(evOmitted.manual_check_items.some((m) => m.code === "CONSORTIUM_CONSTITUTION_TERM_CHECK")).toBe(true);

    const badDvEmptyMembers = baseInput();
    badDvEmptyMembers.contract.consortium = { is_consortium: true, declared_members: [] };
    badDvEmptyMembers.act_request.beneficiary_cnpj = "11444777000160";
    const evBadDv = evaluateActIssuance(badDvEmptyMembers);
    expect(evBadDv.decision).toBe("REJECTED");
    expect(evBadDv.blocking_tags).toContain(ACT_ISSUANCE_TAGS.INVALID_CNPJ_CHECK_DIGIT_BLOCK);
  });

  it("3.5 bloqueia déficit de evidências global e por item", () => {
    const inp = baseInput();
    inp.act_request.evidence_items = [{ doc_type: "OS", doc_id: "OS-1", value_cents: 2_000_000, quantity: 40 }];
    inp.act_request.items = [
      {
        item_code: "IT-A",
        contracted_quantity: 50,
        attested_quantity: 20,
        evidenced_quantity: 10,
      },
    ];
    const ev = evaluateActIssuance(inp);
    expect(ev.decision).toBe("REJECTED");
    expect(ev.blocking_tags).toContain(ACT_ISSUANCE_TAGS.EVIDENCE_SHORTFALL_BLOCK);
    expect(ev.item_outcomes[0]?.evidence_shortfall).toBe(true);
  });

  it("3.6 calcula CONCLUDED após vigência e alerta divergência de status/texto", () => {
    const inp = baseInput();
    inp.reference_date = "2027-01-15";
    inp.act_request.declared_execution_status = "PARTIAL_IN_PROGRESS";
    inp.act_request.declared_execution_text = "Serviço em andamento conforme cronograma.";
    const ev = evaluateActIssuance(inp);
    expect(ev.execution_status).toBe("CONCLUDED");
    expect(ev.decision).toBe("APPROVED_WITH_WARNINGS");
    expect(ev.warning_tags).toContain(ACT_ISSUANCE_TAGS.EXECUTION_STATUS_MISMATCH_WARNING);
  });

  it("3.7 modo declarativo (sem evidências) nunca bloqueia e gera APPROVED_WITH_WARNINGS + manual_check_items", () => {
    const inp = baseInput();
    inp.act_request.evidence_items = [];
    const ev = evaluateActIssuance(inp);
    expect(ev.declarative_mode).toBe(true);
    expect(ev.decision).toBe("APPROVED_WITH_WARNINGS");
    expect(ev.blocking_tags).toEqual([]);
    expect(ev.warning_tags).toContain(ACT_ISSUANCE_TAGS.DECLARATIVE_NO_EVIDENCE_WARNING);
    expect(ev.manual_check_items.length).toBeGreaterThanOrEqual(4);
  });

  it("suporta lote act_01..act_03 sem colisão em state/ e respeita Lei 2 INLINE e POINTER", async () => {
    const stateDir = makeCaseStateDir();
    for (const id of ["act_01", "act_02", "act_03"]) {
      const inp = baseInput();
      inp.act_request.act_id = id;
      const jsonIn = join(stateDir, `${id}.json`);
      writeFileSync(jsonIn, JSON.stringify(inp), "utf8");
      const res = await auditContractLifecycle(jsonIn, { workspaceDir: stateDir, deferMarkdownWrite: false });
      expect(res.synthetic.status).toBe("success");
      expect(res.synthetic.delivery_mode).toBe("INLINE");
      expect(res.synthetic.read_file_required).toBe(false);
      expect(existsSync(join(stateDir, `contract_lifecycle_${id}.md`))).toBe(true);
      expect(existsSync(join(stateDir, `contract_lifecycle_${id}.json`))).toBe(true);
    }

    // Força POINTER
    process.env.MCP_INLINE_MAX_BYTES = "500";
    const ptrInp = baseInput();
    ptrInp.act_request.act_id = "act_ptr";
    ptrInp.act_request.evidence_items = [];
    const ptrRes = await auditContractLifecycle(ptrInp, { workspaceDir: stateDir, deferMarkdownWrite: true });
    expect(ptrRes.synthetic.delivery_mode).toBe("POINTER");
    expect(ptrRes.synthetic.read_file_required).toBe(true);
    expect(Buffer.byteLength(ptrRes.envelopeJson, "utf8")).toBeLessThanOrEqual(2048);
    expect(existsSync(join(stateDir, "contract_lifecycle_act_ptr.md"))).toBe(true);
    const saved = JSON.parse(readFileSync(join(stateDir, "contract_lifecycle_act_ptr.json"), "utf8"));
    expect(saved.decision).toBe("APPROVED_WITH_WARNINGS");
  });
});
