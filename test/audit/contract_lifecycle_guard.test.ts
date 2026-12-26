import { describe, expect, it } from "bun:test";
import {
  applyBpsRounded,
  formatCentsPtBr,
  isValidIsoDate,
  parseAndValidateCnpj,
} from "../../src/contract_lifecycle/money_and_cnpj.ts";
import {
  assertContractLifecycleStrictSchema,
  detectContractLifecycleUnknownKeys,
  resolveLifecycleModule,
} from "../../src/contract_lifecycle/input_guard.ts";
import { EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET } from "../../src/contract_lifecycle/errors.ts";

describe("contract_lifecycle — Helpers CNPJ/Centavos/Datas & Guard Recursivo", () => {
  it("1. valida CNPJ Módulo 11 (matriz/filial mesma raiz 8 dígitos) e rejeita DV inválido ou repetido", () => {
    const matriz = parseAndValidateCnpj("11.222.333/0001-81");
    const filial = parseAndValidateCnpj("11222333000262");
    expect(matriz.valid).toBe(true);
    expect(filial.valid).toBe(true);
    expect(matriz.root8).toBe("11222333");
    expect(filial.root8).toBe("11222333");
    expect(matriz.formatted).toBe("11.222.333/0001-81");

    expect(parseAndValidateCnpj("11222333000180").valid).toBe(false);
    expect(parseAndValidateCnpj("00000000000000").valid).toBe(false);
    expect(parseAndValidateCnpj("123456").valid).toBe(false);
  });

  it("2. valida datas ISO reais, centavos inteiros e basis points (ADR-E09)", () => {
    expect(isValidIsoDate("2026-06-30")).toBe(true);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("30/06/2026")).toBe(false);

    expect(applyBpsRounded(10_000_000, 3_333)).toBe(3_333_000);
    expect(formatCentsPtBr(12_345_678)).toBe("R$ 123.456,78");
    expect(formatCentsPtBr(-500)).toBe("-R$ 5,00");
  });

  it("3. snippet canônico Exact Copy-Paste é 100% válido no guard estrito", () => {
    const parsed = JSON.parse(EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET);
    const validated = assertContractLifecycleStrictSchema(parsed);
    expect(validated.module).toBe("act_issuance");
    expect(parseAndValidateCnpj(validated.contract.contractor_cnpj).valid).toBe(true);
  });

  it("4. resolveLifecycleModule aplica fail-fast quando ausente, inválido ou divergente", () => {
    expect(() => resolveLifecycleModule(undefined, undefined)).toThrow("obrigatório");
    expect(() => resolveLifecycleModule("unknown_mod", undefined)).toThrow("inválido");
    expect(() => resolveLifecycleModule("act_issuance", "closure_trd")).toThrow("Divergência");
    expect(resolveLifecycleModule(undefined, "act_issuance")).toBe("act_issuance");
    expect(resolveLifecycleModule("act_issuance", "act_issuance")).toBe("act_issuance");
  });

  it("5. detectContractLifecycleUnknownKeys inspeciona todos os níveis recursivos incl. items[] e member_cap_*", () => {
    const base = JSON.parse(EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET);
    base.extra_root = 1;
    base.contract.bad_contract_key = true;
    base.contract.additives = [{ additive_id: "TA-1", typo_delta: 5 }];
    base.contract.consortium = {
      is_consortium: true,
      declared_members: [
        {
          cnpj: "11222333000181",
          share_bps: 5000,
          member_cap_value_cents: 5000000,
          member_cap_quantity: 50,
          bad_member: "x",
        },
      ],
    };
    base.act_request.items = [
      { item_code: "IT-1", contracted_quantity: 10, attested_quantity: 5, bad_item: 99 },
    ];
    base.act_request.evidence_items = [{ doc_type: "NF", doc_id: "NF-1", extra_ev: true }];

    const unknown = detectContractLifecycleUnknownKeys(base);
    expect(unknown).toEqual([
      "extra_root",
      "contract.bad_contract_key",
      "contract.additives[0].typo_delta",
      "contract.consortium.declared_members[0].bad_member",
      "act_request.items[0].bad_item",
      "act_request.evidence_items[0].extra_ev",
    ]);
    expect(() => assertContractLifecycleStrictSchema(base)).toThrow("unknown_keys");
  });

  it("6. rejeita share_bps > 10000 e centavos fracionários", () => {
    const base = JSON.parse(EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET);
    base.contract.contracted_value_cents = 100.5;
    expect(() => assertContractLifecycleStrictSchema(base)).toThrow("inteiro seguro");

    const base2 = JSON.parse(EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET);
    base2.contract.consortium = {
      is_consortium: true,
      declared_members: [{ cnpj: "11222333000181", share_bps: 10001 }],
    };
    expect(() => assertContractLifecycleStrictSchema(base2)).toThrow("0 e 10000");
  });
});
