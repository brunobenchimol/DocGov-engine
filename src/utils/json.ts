import { readFileSync, existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { writeFileSafeSync } from "./fs_safe_io.ts";
import { DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES } from "../config/mcp_limits.ts";

// ============================================================================
// Utilitários Resilientes de JSON (safeReadJsonFile, unflattenDotKeys)
// ============================================================================

export function sanitizeJsonString(raw: string): {
  sanitized: string;
  changed: boolean;
} {
  let text = raw;
  let changed = false;

  // 1. Remover BOM UTF-8 se presente
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
    changed = true;
  }

  // 2. Scanner de 1 passagem via state machine
  const chars: string[] = [];
  let inString = false;
  let escape = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inString) {
      if (escape) {
        chars.push(ch);
        escape = false;
      } else if (ch === "\\") {
        chars.push(ch);
        escape = true;
      } else if (ch === '"') {
        chars.push(ch);
        inString = false;
      } else if (ch === "\r") {
        // Quebra literal não escapada em string JSON
        if (i + 1 < text.length && text[i + 1] === "\n") {
          i++; // consome \n
        }
        chars.push("\\n");
        changed = true;
      } else if (ch === "\n") {
        chars.push("\\n");
        changed = true;
      } else {
        chars.push(ch);
      }
    } else {
      // Fora de string
      if (ch === '"') {
        inString = true;
        chars.push(ch);
      } else if (ch === ",") {
        // Olhar à frente para o próximo token não-espaço
        let j = i + 1;
        while (j < text.length && /\s/.test(text[j])) {
          j++;
        }
        if (j < text.length && (text[j] === "}" || text[j] === "]")) {
          // Trailing comma detectada: descarta a vírgula
          changed = true;
        } else {
          chars.push(ch);
        }
      } else {
        chars.push(ch);
      }
    }
  }

  return {
    sanitized: chars.join(""),
    changed,
  };
}

export function formatJsonErrorWithSnippet(
  filePath: string,
  raw: string,
  err: Error
): string {
  const msg = err.message || "";
  let targetLine = 1;
  let targetCol = 1;

  // Tentar encontrar "line X" e "column Y" na mensagem
  const lineMatch = msg.match(/(?:at line|line)\s*(\d+)/i);
  const colMatch = msg.match(/(?:column|col)\s*(\d+)/i);

  if (lineMatch) {
    targetLine = parseInt(lineMatch[1], 10);
    if (colMatch) {
      targetCol = parseInt(colMatch[1], 10);
    }
  } else {
    // Tentar encontrar "position X"
    const posMatch = msg.match(/(?:at position|position)\s*(\d+)/i);
    if (posMatch) {
      const pos = parseInt(posMatch[1], 10);
      const textUpToPos = raw.slice(0, Math.min(pos, raw.length));
      const lines = textUpToPos.split(/\r?\n/);
      targetLine = lines.length;
      targetCol = lines[lines.length - 1].length + 1;
    } else {
      const allLines = raw.split(/\r?\n/);
      targetLine = allLines.length;
      targetCol = allLines[allLines.length - 1].length;
    }
  }

  const allLines = raw.split(/\r?\n/);
  const startLine = Math.max(1, targetLine - 2);
  const endLine = Math.min(allLines.length, targetLine + 2);

  const snippetLines: string[] = [];
  for (let l = startLine; l <= endLine; l++) {
    const lineContent = allLines[l - 1] ?? "";
    if (l === targetLine) {
      snippetLines.push(`[Linha ${l}]: ${lineContent} <-- ERRO AQUI`);
    } else {
      snippetLines.push(`[Linha ${l}]: ${lineContent}`);
    }
  }

  return (
    `ERRO DE SINTAXE JSON em ${filePath} na Linha ${targetLine}, Coluna ${targetCol}. Trecho com erro:\n` +
    snippetLines.join("\n") +
    `\nCorrija diretamente esta linha usando replace_file_content.`
  );
}

export function safeReadJsonFile<T = any>(filePath: string): T {
  const resolved = resolve(filePath);
  if (!existsSync(resolved)) {
    throw new Error(`Arquivo JSON não encontrado: ${resolved}`);
  }

  const raw = readFileSync(resolved, "utf-8");

  // 1. Tentar parse padrão
  try {
    return JSON.parse(raw) as T;
  } catch (initialErr: any) {
    // 2. Tentar auto-saneamento
    const { sanitized, changed } = sanitizeJsonString(raw);
    if (changed) {
      try {
        const parsed = JSON.parse(sanitized) as T;
        // Se reparou com sucesso, regravar arquivo limpo no disco
        try {
          writeFileSafeSync(resolved, sanitized);
        } catch {
          // Ignora se for read-only
        }
        return parsed;
      } catch {
        // Falha persistiu, segue para o diagnóstico cirúrgico
      }
    }

    // 3. Falha irrecuperável: emitir diagnóstico cirúrgico
    const formattedError = formatJsonErrorWithSnippet(
      resolved,
      raw,
      initialErr
    );
    throw new Error(formattedError);
  }
}

export function unflattenDotKeys(obj: any): any {
  if (!obj || typeof obj !== "object") {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => unflattenDotKeys(item));
  }

  const result: Record<string, any> = {};

  // 1. Processar primeiro as chaves canônicas normais (sem ponto nem colchetes)
  for (const [key, value] of Object.entries(obj)) {
    if (!key.includes(".") && !/\[\d+\]/.test(key)) {
      result[key] =
        typeof value === "object" && value !== null
          ? unflattenDotKeys(value)
          : value;
    }
  }

  // 2. Processar chaves planas com notação de ponto ou colchetes (ex.: "itens.0.qtd" ou "itens[0].qtd")
  for (const [key, value] of Object.entries(obj)) {
    if (key.includes(".") || /\[\d+\]/.test(key)) {
      const processedValue =
        typeof value === "object" && value !== null
          ? unflattenDotKeys(value)
          : value;

      // Normaliza "itens[0].qtd" para "itens.0.qtd"
      const normalizedKey = key.replace(/\[(\d+)\]/g, ".$1");
      const parts = normalizedKey.split(".").filter((p) => p.length > 0);

      let current: any = result;
      for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i];
        const nextPart = parts[i + 1];
        const nextIsNumeric = /^\d+$/.test(nextPart);

        if (
          current[part] === undefined ||
          current[part] === null ||
          typeof current[part] !== "object"
        ) {
          current[part] = nextIsNumeric ? [] : {};
        }
        current = current[part];
      }

      const lastPart = parts[parts.length - 1];
      if (
        typeof processedValue === "object" &&
        processedValue !== null &&
        !Array.isArray(processedValue) &&
        typeof current[lastPart] === "object" &&
        current[lastPart] !== null &&
        !Array.isArray(current[lastPart])
      ) {
        current[lastPart] = { ...current[lastPart], ...processedValue };
      } else {
        current[lastPart] = processedValue;
      }
      result[key] = processedValue;
    }
  }

  return result;
}

export const unflattenDotNotation = unflattenDotKeys;

// ============================================================================
// Helpers Compartilhados de Envelope Compacto MCP (Lei 2 — POINTER <= 1800B / SUMMARY < 1024B)
// ============================================================================

export function formatCompactMcpPath(
  targetPath: string,
  baseDir: string = process.cwd()
): string {
  if (!targetPath) return targetPath;
  const isWin = process.platform === "win32";
  const isForeignWinAbs = !isWin && /^[a-zA-Z]:[\\/]/.test(targetPath);
  const resolvedTarget = (
    isForeignWinAbs ? targetPath : resolve(targetPath)
  ).replace(/\\/g, "/");

  if (!isForeignWinAbs) {
    const resolvedBase = resolve(baseDir).replace(/\\/g, "/").replace(/\/+$/, "");
    const targetCmp = isWin ? resolvedTarget.toLowerCase() : resolvedTarget;
    const baseCmp = isWin ? resolvedBase.toLowerCase() : resolvedBase;

    if (targetCmp === baseCmp) {
      return ".";
    }
    if (targetCmp.startsWith(`${baseCmp}/`)) {
      const rel = relative(resolvedBase, resolvedTarget).replace(/\\/g, "/");
      if (rel && !rel.startsWith("..") && rel.length < resolvedTarget.length) {
        return rel;
      }
    }
  }

  const casesIdx = resolvedTarget.search(/\/cases\//i);
  if (casesIdx !== -1) {
    return resolvedTarget.slice(casesIdx + 1);
  }

  // Caminhos fora de baseDir (ex.: %TEMP%/docgov_ephemeral_inspect/...) devem
  // retornar caminho absoluto normalizado com '/', nunca '../../../../'
  return resolvedTarget;
}

export function toCompactWorkspacePath(absPath: string): string {
  return formatCompactMcpPath(absPath);
}

export function serializeCompactSyntheticResult(
  obj: unknown,
  _prettyMaxBytes: number = 850
): string {
  return JSON.stringify(obj);
}

export function fitBlockingTagsToBudget(
  payload: { blocking_tags: string[] },
  maxBytes: number = DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES
): void {
  const minSizeOf = () => Buffer.byteLength(JSON.stringify(payload), "utf-8");
  if (minSizeOf() <= maxBytes || payload.blocking_tags.length <= 1) return;

  const fullTags = [...payload.blocking_tags];
  let keepCount = fullTags.length - 1;
  while (keepCount >= 1) {
    const omitted = fullTags.length - keepCount;
    payload.blocking_tags = [
      ...fullTags.slice(0, keepCount),
      `[+${omitted}_TAGS_NO_DOSSIE]`,
    ];
    if (minSizeOf() <= maxBytes) return;
    keepCount--;
  }
  payload.blocking_tags = [`[+${fullTags.length}_TAGS_NO_DOSSIE]`];
}

