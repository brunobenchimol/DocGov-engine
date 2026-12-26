// ============================================================================
// Guard Estrito & Recursivo unknown_keys — src/contract_lifecycle/input_guard.ts
// Fail-fast Lei 3: exige module explícito e rejeita chaves não reconhecidas em qualquer nível.
// ============================================================================

import type { ActIssuanceInput } from "./act_issuance/types.ts";
import { createContractLifecycleContractError } from "./errors.ts";
import { isValidIsoDate } from "./money_and_cnpj.ts";
import {
  CONTRACT_LIFECYCLE_MODULES,
  type ContractLifecycleModule,
} from "./types.ts";

export const LIFECYCLE_ROOT_ALLOWED_KEYS = [
  "module",
  "case_id",
  "reference_date",
  "contract",
  "act_request",
] as const;

const ROOT_ALLOWED_SET = new Set<string>(LIFECYCLE_ROOT_ALLOWED_KEYS);

const CONTRACT_ALLOWED_KEYS = new Set([
  "contract_number",
  "contract_regime",
  "contractor_cnpj",
  "contractor_legal_name",
  "start_date",
  "end_date",
  "contracted_value_cents",
  "contracted_quantity",
  "unit_label",
  "additives",
  "consortium",
  "declared_succession",
]);

const ADDITIVE_ALLOWED_KEYS = new Set([
  "additive_id",
  "signed_date",
  "new_end_date",
  "delta_value_cents",
  "delta_quantity",
]);

const CONSORTIUM_ALLOWED_KEYS = new Set(["is_consortium", "declared_members"]);

const CONSORTIUM_MEMBER_ALLOWED_KEYS = new Set([
  "cnpj",
  "share_bps",
  "member_cap_value_cents",
  "member_cap_quantity",
  "scope_description",
]);

const SUCCESSION_ALLOWED_KEYS = new Set([
  "declared",
  "predecessor_cnpj",
  "successor_cnpj",
  "instrument_ref",
]);

const ACT_REQUEST_ALLOWED_KEYS = new Set([
  "act_id",
  "beneficiary_cnpj",
  "beneficiary_legal_name",
  "attested_start_date",
  "attested_end_date",
  "attested_value_cents",
  "attested_quantity",
  "cumulative_previously_attested_cents",
  "cumulative_previously_attested_quantity",
  "declared_execution_status",
  "declared_execution_text",
  "items",
  "evidence_items",
]);

const ACT_ITEM_ALLOWED_KEYS = new Set([
  "item_code",
  "description",
  "unit_label",
  "contracted_quantity",
  "contracted_value_cents",
  "attested_quantity",
  "attested_value_cents",
  "previously_attested_quantity",
  "previously_attested_value_cents",
  "evidenced_quantity",
  "evidenced_value_cents",
]);

const EVIDENCE_ITEM_ALLOWED_KEYS = new Set([
  "doc_type",
  "doc_id",
  "issue_date",
  "value_cents",
  "quantity",
]);

const ALLOWED_MODULES = new Set<string>(CONTRACT_LIFECYCLE_MODULES);
const ALLOWED_REGIMES = new Set(["LEI_14133", "LEI_13303"]);
const ALLOWED_EXEC_STATUS = new Set(["PARTIAL_IN_PROGRESS", "CONCLUDED"]);
const ALLOWED_EVIDENCE_TYPES = new Set(["OS", "MEDICAO", "NF", "TRD", "OUTRO"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function collectObjectUnknownKeys(
  obj: unknown,
  allowed: ReadonlySet<string>,
  prefix: string,
  out: string[],
): void {
  if (!isPlainObject(obj)) return;
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      out.push(prefix ? `${prefix}.${key}` : key);
    }
  }
}

export function detectContractLifecycleUnknownKeys(raw: unknown): string[] {
  const unknown: string[] = [];
  if (!isPlainObject(raw)) return unknown;

  collectObjectUnknownKeys(raw, ROOT_ALLOWED_SET, "", unknown);

  if (isPlainObject(raw.contract)) {
    const c = raw.contract;
    collectObjectUnknownKeys(c, CONTRACT_ALLOWED_KEYS, "contract", unknown);
    if (Array.isArray(c.additives)) {
      c.additives.forEach((add, idx) =>
        collectObjectUnknownKeys(add, ADDITIVE_ALLOWED_KEYS, `contract.additives[${idx}]`, unknown),
      );
    }
    if (isPlainObject(c.consortium)) {
      collectObjectUnknownKeys(c.consortium, CONSORTIUM_ALLOWED_KEYS, "contract.consortium", unknown);
      if (Array.isArray(c.consortium.declared_members)) {
        c.consortium.declared_members.forEach((m, idx) =>
          collectObjectUnknownKeys(
            m,
            CONSORTIUM_MEMBER_ALLOWED_KEYS,
            `contract.consortium.declared_members[${idx}]`,
            unknown,
          ),
        );
      }
    }
    if (isPlainObject(c.declared_succession)) {
      collectObjectUnknownKeys(
        c.declared_succession,
        SUCCESSION_ALLOWED_KEYS,
        "contract.declared_succession",
        unknown,
      );
    }
  }

  if (isPlainObject(raw.act_request)) {
    const a = raw.act_request;
    collectObjectUnknownKeys(a, ACT_REQUEST_ALLOWED_KEYS, "act_request", unknown);
    if (Array.isArray(a.items)) {
      a.items.forEach((item, idx) =>
        collectObjectUnknownKeys(item, ACT_ITEM_ALLOWED_KEYS, `act_request.items[${idx}]`, unknown),
      );
    }
    if (Array.isArray(a.evidence_items)) {
      a.evidence_items.forEach((ev, idx) =>
        collectObjectUnknownKeys(
          ev,
          EVIDENCE_ITEM_ALLOWED_KEYS,
          `act_request.evidence_items[${idx}]`,
          unknown,
        ),
      );
    }
  }

  return unknown;
}

export function resolveLifecycleModule(
  rawModule: unknown,
  argModule?: unknown,
): ContractLifecycleModule {
  const jsonMod = typeof rawModule === "string" && rawModule.trim() ? rawModule.trim() : undefined;
  const overrideMod =
    typeof argModule === "string" && argModule.trim() ? argModule.trim() : undefined;

  if (rawModule !== undefined && jsonMod === undefined) {
    throw createContractLifecycleContractError("Campo 'module' no JSON deve ser string não vazia.");
  }
  if (argModule !== undefined && overrideMod === undefined) {
    throw createContractLifecycleContractError("Parâmetro 'module' deve ser string não vazia.");
  }
  if (!jsonMod && !overrideMod) {
    throw createContractLifecycleContractError(
      `Campo 'module' obrigatório (fail-fast). Informe um de: [${CONTRACT_LIFECYCLE_MODULES.join(", ")}] no argumento MCP/CLI ou no JSON.`,
    );
  }
  if (jsonMod && overrideMod && jsonMod !== overrideMod) {
    throw createContractLifecycleContractError(
      `Divergência de módulo: parâmetro '${overrideMod}' !== JSON '${jsonMod}'.`,
    );
  }
  const chosen = overrideMod ?? jsonMod!;
  if (!ALLOWED_MODULES.has(chosen)) {
    throw createContractLifecycleContractError(
      `Módulo '${chosen}' inválido. Valores aceitos nesta versão: [${CONTRACT_LIFECYCLE_MODULES.join(", ")}].`,
    );
  }
  return chosen as ContractLifecycleModule;
}

function requireNonEmptyString(val: unknown, field: string): string {
  if (typeof val !== "string" || !val.trim()) {
    throw createContractLifecycleContractError(`Campo obrigatório '${field}' ausente ou inválido.`);
  }
  return val.trim();
}

function requireIsoDate(val: unknown, field: string): string {
  const s = requireNonEmptyString(val, field);
  if (!isValidIsoDate(s)) {
    throw createContractLifecycleContractError(`Data inválida em '${field}': '${s}' (use YYYY-MM-DD real).`);
  }
  return s;
}

function optionalIsoDate(val: unknown, field: string): void {
  if (val === undefined) return;
  requireIsoDate(val, field);
}

function optionalInt(val: unknown, field: string, allowNegative = false): void {
  if (val === undefined) return;
  if (typeof val !== "number" || !Number.isInteger(val) || !Number.isSafeInteger(val)) {
    throw createContractLifecycleContractError(`Campo '${field}' deve ser inteiro seguro (centavos/bps).`);
  }
  if (!allowNegative && val < 0) {
    throw createContractLifecycleContractError(`Campo '${field}' não pode ser negativo.`);
  }
}

function optionalNumber(val: unknown, field: string, allowNegative = false): void {
  if (val === undefined) return;
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw createContractLifecycleContractError(`Campo '${field}' deve ser numérico finito.`);
  }
  if (!allowNegative && val < 0) {
    throw createContractLifecycleContractError(`Campo '${field}' não pode ser negativo.`);
  }
}

function validateContractSection(c: Record<string, unknown>): void {
  requireNonEmptyString(c.contract_number, "contract.contract_number");
  requireNonEmptyString(c.contractor_cnpj, "contract.contractor_cnpj");
  requireIsoDate(c.start_date, "contract.start_date");
  requireIsoDate(c.end_date, "contract.end_date");
  if (c.contract_regime !== undefined && !ALLOWED_REGIMES.has(String(c.contract_regime))) {
    throw createContractLifecycleContractError("contract.contract_regime deve ser LEI_14133 ou LEI_13303.");
  }
  optionalInt(c.contracted_value_cents, "contract.contracted_value_cents");
  optionalNumber(c.contracted_quantity, "contract.contracted_quantity");

  if (c.additives !== undefined) {
    if (!Array.isArray(c.additives)) {
      throw createContractLifecycleContractError("contract.additives deve ser array.");
    }
    c.additives.forEach((add, idx) => {
      if (!isPlainObject(add)) {
        throw createContractLifecycleContractError(`contract.additives[${idx}] deve ser objeto.`);
      }
      requireNonEmptyString(add.additive_id, `contract.additives[${idx}].additive_id`);
      optionalIsoDate(add.signed_date, `contract.additives[${idx}].signed_date`);
      optionalIsoDate(add.new_end_date, `contract.additives[${idx}].new_end_date`);
      optionalInt(add.delta_value_cents, `contract.additives[${idx}].delta_value_cents`, true);
      optionalNumber(add.delta_quantity, `contract.additives[${idx}].delta_quantity`, true);
    });
  }

  if (c.consortium !== undefined) {
    if (!isPlainObject(c.consortium) || typeof c.consortium.is_consortium !== "boolean") {
      throw createContractLifecycleContractError("contract.consortium.is_consortium deve ser boolean.");
    }
    if (c.consortium.declared_members !== undefined) {
      if (!Array.isArray(c.consortium.declared_members)) {
        throw createContractLifecycleContractError("contract.consortium.declared_members deve ser array.");
      }
      c.consortium.declared_members.forEach((m, idx) => {
        if (!isPlainObject(m)) {
          throw createContractLifecycleContractError(`contract.consortium.declared_members[${idx}] deve ser objeto.`);
        }
        requireNonEmptyString(m.cnpj, `contract.consortium.declared_members[${idx}].cnpj`);
        optionalInt(m.share_bps, `contract.consortium.declared_members[${idx}].share_bps`);
        if (typeof m.share_bps === "number" && m.share_bps > 10_000) {
          throw createContractLifecycleContractError(
            `contract.consortium.declared_members[${idx}].share_bps deve estar entre 0 e 10000.`,
          );
        }
        optionalInt(m.member_cap_value_cents, `contract.consortium.declared_members[${idx}].member_cap_value_cents`);
        optionalNumber(m.member_cap_quantity, `contract.consortium.declared_members[${idx}].member_cap_quantity`);
      });
    }
  }

  if (c.declared_succession !== undefined) {
    if (!isPlainObject(c.declared_succession) || typeof c.declared_succession.declared !== "boolean") {
      throw createContractLifecycleContractError("contract.declared_succession.declared deve ser boolean.");
    }
  }
}

function validateActRequestSection(a: Record<string, unknown>): void {
  requireNonEmptyString(a.beneficiary_cnpj, "act_request.beneficiary_cnpj");
  requireIsoDate(a.attested_start_date, "act_request.attested_start_date");
  requireIsoDate(a.attested_end_date, "act_request.attested_end_date");
  optionalInt(a.attested_value_cents, "act_request.attested_value_cents");
  optionalNumber(a.attested_quantity, "act_request.attested_quantity");
  optionalInt(a.cumulative_previously_attested_cents, "act_request.cumulative_previously_attested_cents");
  optionalNumber(a.cumulative_previously_attested_quantity, "act_request.cumulative_previously_attested_quantity");
  if (
    a.declared_execution_status !== undefined &&
    !ALLOWED_EXEC_STATUS.has(String(a.declared_execution_status))
  ) {
    throw createContractLifecycleContractError(
      "act_request.declared_execution_status deve ser PARTIAL_IN_PROGRESS ou CONCLUDED.",
    );
  }

  if (a.items !== undefined) {
    if (!Array.isArray(a.items)) {
      throw createContractLifecycleContractError("act_request.items deve ser array.");
    }
    a.items.forEach((it, idx) => {
      if (!isPlainObject(it)) {
        throw createContractLifecycleContractError(`act_request.items[${idx}] deve ser objeto.`);
      }
      requireNonEmptyString(it.item_code, `act_request.items[${idx}].item_code`);
      optionalNumber(it.contracted_quantity, `act_request.items[${idx}].contracted_quantity`);
      optionalInt(it.contracted_value_cents, `act_request.items[${idx}].contracted_value_cents`);
      optionalNumber(it.attested_quantity, `act_request.items[${idx}].attested_quantity`);
      optionalInt(it.attested_value_cents, `act_request.items[${idx}].attested_value_cents`);
      optionalNumber(it.previously_attested_quantity, `act_request.items[${idx}].previously_attested_quantity`);
      optionalInt(it.previously_attested_value_cents, `act_request.items[${idx}].previously_attested_value_cents`);
      optionalNumber(it.evidenced_quantity, `act_request.items[${idx}].evidenced_quantity`);
      optionalInt(it.evidenced_value_cents, `act_request.items[${idx}].evidenced_value_cents`);
    });
  }

  if (a.evidence_items !== undefined) {
    if (!Array.isArray(a.evidence_items)) {
      throw createContractLifecycleContractError("act_request.evidence_items deve ser array.");
    }
    a.evidence_items.forEach((ev, idx) => {
      if (!isPlainObject(ev)) {
        throw createContractLifecycleContractError(`act_request.evidence_items[${idx}] deve ser objeto.`);
      }
      const docType = requireNonEmptyString(ev.doc_type, `act_request.evidence_items[${idx}].doc_type`);
      if (!ALLOWED_EVIDENCE_TYPES.has(docType)) {
        throw createContractLifecycleContractError(
          `act_request.evidence_items[${idx}].doc_type inválido: '${docType}'.`,
        );
      }
      requireNonEmptyString(ev.doc_id, `act_request.evidence_items[${idx}].doc_id`);
      optionalIsoDate(ev.issue_date, `act_request.evidence_items[${idx}].issue_date`);
      optionalInt(ev.value_cents, `act_request.evidence_items[${idx}].value_cents`);
      optionalNumber(ev.quantity, `act_request.evidence_items[${idx}].quantity`);
    });
  }
}

export function assertContractLifecycleStrictSchema(
  raw: unknown,
  argModule?: unknown,
): ActIssuanceInput {
  if (!isPlainObject(raw)) {
    throw createContractLifecycleContractError("Payload deve ser um objeto JSON.");
  }
  const unknownKeys = detectContractLifecycleUnknownKeys(raw);
  if (unknownKeys.length > 0) {
    throw createContractLifecycleContractError(
      "Chaves desconhecidas ou fora do schema detectadas (unknown_keys).",
      unknownKeys,
    );
  }
  const resolvedModule = resolveLifecycleModule(raw.module, argModule);
  optionalIsoDate(raw.reference_date, "reference_date");

  if (!isPlainObject(raw.contract)) {
    throw createContractLifecycleContractError("Objeto obrigatório 'contract' ausente.");
  }
  if (!isPlainObject(raw.act_request)) {
    throw createContractLifecycleContractError("Objeto obrigatório 'act_request' ausente.");
  }

  validateContractSection(raw.contract);
  validateActRequestSection(raw.act_request);

  return {
    ...(raw as unknown as ActIssuanceInput),
    module: resolvedModule,
  };
}
