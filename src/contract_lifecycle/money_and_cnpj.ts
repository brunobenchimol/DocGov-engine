// ============================================================================
// Helpers Puros — Centavos Inteiros (ADR-E09), Datas ISO & CNPJ Módulo 11
// Isolados no domínio audit (zero cross-domain runtime edges).
// ============================================================================

const CNPJ_WEIGHTS_DV1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const CNPJ_WEIGHTS_DV2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface CnpjValidationResult {
  valid: boolean;
  normalized: string;
  root8: string;
  formatted: string;
  reason?: string;
}

export function normalizeDigits(raw: string): string {
  return String(raw ?? "").replace(/\D/g, "");
}

export function formatCnpj(digits14: string): string {
  if (digits14.length !== 14) return digits14;
  return `${digits14.slice(0, 2)}.${digits14.slice(2, 5)}.${digits14.slice(5, 8)}/${digits14.slice(8, 12)}-${digits14.slice(12, 14)}`;
}

export function computeCnpjCheckDigits(base12: string): [number, number] {
  let sum1 = 0;
  for (let i = 0; i < 12; i++) {
    sum1 += Number(base12[i]) * CNPJ_WEIGHTS_DV1[i];
  }
  const rem1 = sum1 % 11;
  const dv1 = rem1 < 2 ? 0 : 11 - rem1;

  const base13 = `${base12}${dv1}`;
  let sum2 = 0;
  for (let i = 0; i < 13; i++) {
    sum2 += Number(base13[i]) * CNPJ_WEIGHTS_DV2[i];
  }
  const rem2 = sum2 % 11;
  const dv2 = rem2 < 2 ? 0 : 11 - rem2;

  return [dv1, dv2];
}

export function parseAndValidateCnpj(raw: string): CnpjValidationResult {
  const normalized = normalizeDigits(raw);
  if (normalized.length !== 14) {
    return {
      valid: false,
      normalized,
      root8: normalized.slice(0, 8),
      formatted: raw,
      reason: `CNPJ deve possuir exatamente 14 dígitos (recebidos: ${normalized.length})`,
    };
  }
  if (/^(\d)\1{13}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      root8: normalized.slice(0, 8),
      formatted: formatCnpj(normalized),
      reason: "CNPJ com todos os dígitos idênticos é inválido",
    };
  }
  const [dv1, dv2] = computeCnpjCheckDigits(normalized.slice(0, 12));
  const actualDv1 = Number(normalized[12]);
  const actualDv2 = Number(normalized[13]);
  if (dv1 !== actualDv1 || dv2 !== actualDv2) {
    return {
      valid: false,
      normalized,
      root8: normalized.slice(0, 8),
      formatted: formatCnpj(normalized),
      reason: `Dígitos verificadores Módulo 11 inválidos (esperado ${dv1}${dv2}, informado ${actualDv1}${actualDv2})`,
    };
  }
  return {
    valid: true,
    normalized,
    root8: normalized.slice(0, 8),
    formatted: formatCnpj(normalized),
  };
}

export function isValidIsoDate(raw: string): boolean {
  const match = ISO_DATE_RE.exec(raw);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function getTodayUtcIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function applyBpsRounded(total: number, bps: number): number {
  return Math.round((total * bps) / 10_000);
}

export function formatCentsPtBr(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const reais = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const reaisFormatted = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}R$ ${reaisFormatted},${frac}`;
}

export function formatQty(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(4).replace(/\.?0+$/, "");
}

export function roundQtyScaled(value: number): number {
  // Comparação exata em escala 1e-6 para evitar ruído binário IEEE 754 em quantidades fracionárias.
  return Math.round(value * 1_000_000);
}

export function sanitizeArtifactStem(raw: string): string {
  const cleaned = raw
    .normalize("NFC")
    .replace(/\.[a-z0-9]{1,8}$/i, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  return cleaned || "audit";
}
