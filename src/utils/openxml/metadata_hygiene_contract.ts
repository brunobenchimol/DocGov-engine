// ============================================================================
// Contrato Estrito de Higiene / Anonimização de Metadados OpenXML (.docx)
// Domínio: core (ADR-E02 — compartilhável por docs e audit sem cross-edges)
// Zero aliases silenciosos; validação fail-fast com unknown_keys (Lei 3).
// ============================================================================

import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { isValidDocGovCaseScope } from "../paths.ts";

export type MetadataHygieneProfile = "clean" | "institutional";
export type MetadataCommentsPolicy = "keep" | "anonymize" | "strip";

export interface DocxMetadataHygieneOptions {
  profile: MetadataHygieneProfile;
  creator?: string;
  company?: string;
  total_time_minutes?: number;
  comments_policy?: MetadataCommentsPolicy;
}

export interface ValidateHygieneOptions {
  allowCommentsPolicy: boolean;
  context?: string;
}

export const METADATA_HYGIENE_EXPLICIT_MAX_MINUTES = 525_600; // 1 ano
export const METADATA_HYGIENE_AUTO_MIN_MINUTES = 1;
export const METADATA_HYGIENE_AUTO_MAX_MINUTES = 480; // 8 horas

const MIN_VALID_TIMESTAMP_MS = Date.UTC(2020, 0, 1);

const ALLOWED_KEYS_WITH_COMMENTS = new Set([
  "profile",
  "creator",
  "company",
  "total_time_minutes",
  "comments_policy",
]);

const ALLOWED_KEYS_WITHOUT_COMMENTS = new Set([
  "profile",
  "creator",
  "company",
  "total_time_minutes",
]);

const VALID_PROFILES = new Set<string>(["clean", "institutional"]);
const VALID_COMMENTS_POLICIES = new Set<string>(["keep", "anonymize", "strip"]);

function formatError(context: string, reason: string): string {
  const snippet = JSON.stringify(
    {
      profile: "clean",
      total_time_minutes: 15,
      comments_policy: "strip",
    },
    null,
    2
  );
  return [
    `Contrato inválido em ${context} (${reason}). Zero alias silencioso (Lei 3).`,
    `Reescreva 'metadata_hygiene' seguindo estritamente o schema canônico (em profile="institutional", informe 'creator' e opcionalmente 'company'; omita 'comments_policy' fora de fill_docx_template):`,
    snippet,
  ].join("\n");
}

export function assertDocxMetadataHygiene(
  raw: unknown,
  opts: ValidateHygieneOptions
): DocxMetadataHygieneOptions | undefined {
  if (raw === undefined) return undefined;

  const ctx = opts.context ?? "metadata_hygiene";
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(formatError(ctx, "deve ser um objeto JSON plano"));
  }

  const rec = raw as Record<string, unknown>;
  const allowed = opts.allowCommentsPolicy
    ? ALLOWED_KEYS_WITH_COMMENTS
    : ALLOWED_KEYS_WITHOUT_COMMENTS;

  const unknownKeys = Object.keys(rec).filter((k) => !allowed.has(k));
  if (unknownKeys.length > 0) {
    throw new Error(
      formatError(ctx, `unknown_keys: [${unknownKeys.join(", ")}]`)
    );
  }

  const profile = rec.profile;
  if (typeof profile !== "string" || !VALID_PROFILES.has(profile)) {
    throw new Error(
      formatError(ctx, "campo obrigatório 'profile' deve ser 'clean' ou 'institutional'")
    );
  }

  let creator: string | undefined;
  let company: string | undefined;

  if (profile === "clean") {
    if (rec.creator !== undefined) {
      throw new Error(
        formatError(ctx, "'creator' não é permitido com profile='clean' (use profile='institutional')")
      );
    }
    if (rec.company !== undefined) {
      throw new Error(
        formatError(ctx, "'company' não é permitido com profile='clean' (use profile='institutional')")
      );
    }
  } else {
    if (typeof rec.creator !== "string" || !rec.creator.trim()) {
      throw new Error(
        formatError(ctx, "profile='institutional' exige 'creator' string não-vazia")
      );
    }
    creator = rec.creator.trim();

    if (rec.company !== undefined) {
      if (typeof rec.company !== "string" || !rec.company.trim()) {
        throw new Error(
          formatError(ctx, "'company' deve ser string não-vazia quando informado")
        );
      }
      company = rec.company.trim();
    }
  }

  let totalTimeMinutes: number | undefined;
  if (rec.total_time_minutes !== undefined) {
    const val = rec.total_time_minutes;
    if (
      typeof val !== "number" ||
      !Number.isFinite(val) ||
      !Number.isInteger(val) ||
      val < 0 ||
      val > METADATA_HYGIENE_EXPLICIT_MAX_MINUTES
    ) {
      throw new Error(
        formatError(
          ctx,
          `'total_time_minutes' deve ser inteiro entre 0 e ${METADATA_HYGIENE_EXPLICIT_MAX_MINUTES}`
        )
      );
    }
    totalTimeMinutes = val;
  }

  let commentsPolicy: MetadataCommentsPolicy | undefined;
  if (opts.allowCommentsPolicy && rec.comments_policy !== undefined) {
    const cp = rec.comments_policy;
    if (typeof cp !== "string" || !VALID_COMMENTS_POLICIES.has(cp)) {
      throw new Error(
        formatError(ctx, "'comments_policy' deve ser 'keep', 'anonymize' ou 'strip'")
      );
    }
    commentsPolicy = cp as MetadataCommentsPolicy;
  }

  return {
    profile: profile as MetadataHygieneProfile,
    ...(creator !== undefined ? { creator } : {}),
    ...(company !== undefined ? { company } : {}),
    ...(totalTimeMinutes !== undefined ? { total_time_minutes: totalTimeMinutes } : {}),
    ...(commentsPolicy !== undefined ? { comments_policy: commentsPolicy } : {}),
  };
}

export function assertCommentsPolicyNoConflict(
  hygiene: DocxMetadataHygieneOptions | undefined,
  explicitComments: unknown[] | undefined
): void {
  if (!hygiene || hygiene.comments_policy !== "strip") return;
  if (Array.isArray(explicitComments) && explicitComments.length > 0) {
    throw new Error(
      "Conflito em fill_docx_template: 'metadata_hygiene.comments_policy=\"strip\"' não pode ser combinado com 'comments' explícito não-vazio na mesma chamada. Remova 'comments' para expurgo integral ou altere 'comments_policy' para 'keep' ou 'anonymize'."
    );
  }
}

export function parseCliMetadataHygieneFlags(
  args: string[],
  opts: ValidateHygieneOptions
): DocxMetadataHygieneOptions | undefined {
  const readFlag = (flag: string): { present: boolean; value?: string } => {
    const idx = args.indexOf(flag);
    if (idx === -1) return { present: false };
    const next = args[idx + 1];
    if (next === undefined || next.startsWith("--")) {
      throw new Error(`Flag '${flag}' exige um valor.`);
    }
    return { present: true, value: next };
  };

  const profileFlag = readFlag("--hygiene-profile");
  const creatorFlag = readFlag("--hygiene-creator");
  const companyFlag = readFlag("--hygiene-company");
  const totalTimeFlag = readFlag("--hygiene-total-time");
  const commentsFlag = readFlag("--hygiene-comments");

  const anyPresent =
    profileFlag.present ||
    creatorFlag.present ||
    companyFlag.present ||
    totalTimeFlag.present ||
    commentsFlag.present;
  if (!anyPresent) return undefined;

  const raw: Record<string, unknown> = {};
  if (profileFlag.present) raw.profile = profileFlag.value;
  if (creatorFlag.present) raw.creator = creatorFlag.value;
  if (companyFlag.present) raw.company = companyFlag.value;
  if (commentsFlag.present) raw.comments_policy = commentsFlag.value;
  if (totalTimeFlag.present) {
    if (!/^-?\d+$/.test(totalTimeFlag.value!.trim())) {
      throw new Error(
        `Flag '--hygiene-total-time' deve ser um número inteiro (recebido: '${totalTimeFlag.value}').`
      );
    }
    raw.total_time_minutes = Number.parseInt(totalTimeFlag.value!.trim(), 10);
  }

  return assertDocxMetadataHygiene(raw, opts);
}

function findCaseRootForTotalTime(outputPath: string): string | null {
  const resolved = resolve(outputPath);
  if (!isValidDocGovCaseScope(resolved)) return null;

  let cursor = dirname(resolved);
  for (let depth = 0; depth < 6; depth++) {
    const parent = dirname(cursor);
    if (basename(parent).toLowerCase() === "cases" && existsSync(cursor)) {
      return cursor;
    }
    if (parent === cursor) break;
    cursor = parent;
  }

  return null;
}

function collectValidFileTimestamps(
  filePath: string,
  nowMs: number,
  out: number[]
): void {
  try {
    const st = statSync(filePath);
    if (!st.isFile()) return;
    const mtime = st.mtimeMs;
    if (Number.isFinite(mtime) && mtime >= MIN_VALID_TIMESTAMP_MS && mtime <= nowMs) {
      out.push(mtime);
    }
    const birth = st.birthtimeMs;
    if (
      Number.isFinite(birth) &&
      birth >= MIN_VALID_TIMESTAMP_MS &&
      birth <= mtime &&
      birth <= nowMs
    ) {
      out.push(birth);
    }
  } catch {
    // Ignora arquivos inacessíveis
  }
}

/**
 * Deriva TotalTime (em minutos) a partir exclusivamente de `state/`, `output/` e `context.json`
 * dentro de `cases/<slug>/` (NÃO varre `inputs/` nem `templates/`).
 * Clamp determinístico: [1, 480]. Fallback fora de caso ou sem arquivos: 1 minuto.
 */
export function resolveWorkspaceTotalTimeMinutes(
  outputPath: string | undefined,
  nowMs: number = Date.now()
): number {
  if (!outputPath) return METADATA_HYGIENE_AUTO_MIN_MINUTES;
  const caseRoot = findCaseRootForTotalTime(outputPath);
  if (!caseRoot) return METADATA_HYGIENE_AUTO_MIN_MINUTES;

  const targetResolved = resolve(outputPath);
  const timestamps: number[] = [];

  const contextJson = join(caseRoot, "context.json");
  if (existsSync(contextJson)) {
    collectValidFileTimestamps(contextJson, nowMs, timestamps);
  }

  for (const subDir of ["state", "output"]) {
    const dirPath = join(caseRoot, subDir);
    if (!existsSync(dirPath)) continue;
    try {
      for (const entry of readdirSync(dirPath)) {
        const full = resolve(dirPath, entry);
        if (full === targetResolved) continue;
        collectValidFileTimestamps(full, nowMs, timestamps);
      }
    } catch {
      // Ignora diretório ilegível
    }
  }

  if (timestamps.length === 0) {
    return METADATA_HYGIENE_AUTO_MIN_MINUTES;
  }

  const earliest = Math.min(...timestamps);
  const deltaMinutes = Math.round((nowMs - earliest) / 60_000);
  if (deltaMinutes <= METADATA_HYGIENE_AUTO_MIN_MINUTES) {
    return METADATA_HYGIENE_AUTO_MIN_MINUTES;
  }
  return Math.min(METADATA_HYGIENE_AUTO_MAX_MINUTES, deltaMinutes);
}

export function deriveAuthorInitials(author: string): string {
  const letters = author
    .trim()
    .split(/\s+/)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (letters || "RV").slice(0, 4);
}
