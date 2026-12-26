// ============================================================================
// Erros Canônicos & Snippet Exact Copy-Paste (Lei 3) — src/contract_lifecycle/
// Neutralidade institucional absoluta (Lei 5): ORGAO_CONTRATANTE / CNPJs fictícios válidos
// ============================================================================

export const EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET = `{
  "module": "act_issuance",
  "case_id": "CASO-EXEMPLO-001",
  "reference_date": "2026-06-30",
  "contract": {
    "contract_number": "CT-001/2025",
    "contract_regime": "LEI_14133",
    "contractor_cnpj": "11222333000181",
    "contractor_legal_name": "ORGAO_A",
    "start_date": "2025-01-01",
    "end_date": "2026-12-31",
    "contracted_value_cents": 10000000,
    "contracted_quantity": 100,
    "unit_label": "UN",
    "additives": [],
    "consortium": { "is_consortium": false, "declared_members": [] }
  },
  "act_request": {
    "act_id": "act_01",
    "beneficiary_cnpj": "11222333000181",
    "attested_start_date": "2025-01-01",
    "attested_end_date": "2025-12-31",
    "attested_value_cents": 5000000,
    "attested_quantity": 50,
    "evidence_items": []
  }
}`;

export function createContractLifecycleContractError(
  reason: string,
  unknownKeys?: string[],
): Error {
  const unknownBlock =
    unknownKeys && unknownKeys.length > 0
      ? `\nunknown_keys: [${unknownKeys.join(", ")}]`
      : "";
  return new Error(
    `Erro de contrato em docgov_audit_contract_lifecycle (Lei 3 — Zero Silent No-Op): ${reason}${unknownBlock}\n` +
      `Exemplo de payload JSON canônico (act_issuance):\n${EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET}`,
  );
}
