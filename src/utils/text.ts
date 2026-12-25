// ============================================================================
// Utilitários de Normalização e Humanização de Texto (Compartilhado)
// ============================================================================

export const VULNERABILITY_ENUM_LABELS: Record<string, string> = {
  V1_SINGULARIDADE:
    "Singularidade de Mercado / Especificação Proprietária",
  V2_EQUIVALENCIA: "Salvaguarda de Equivalência Técnica",
  V3_METRICA_HIPERESPECIFICA: "Métricas e Parâmetros de Desempenho",
  V4_HABILITACAO_ART67: "Critérios de Habilitação Técnica (Art. 67)",
  V5_FALSA_PLURALIDADE:
    "Levantamento de Mercado e Parcelamento do Objeto",
  V6_RESIDUO_TRANSPOSICAO:
    "Consistência Institucional do Órgão Destino",
};

export const CONTROL_CHARS_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

/**
 * Remove bytes de controle não imprimíveis (0x00–0x08, 0x0B, 0x0C, 0x0E–0x1F, 0x7F),
 * preservando tabulação (\t), quebra de linha (\n) e retorno de carro (\r).
 */
export function sanitizeControlChars(input: string): string {
  if (!input) return "";
  return input.replace(CONTROL_CHARS_REGEX, "");
}

export function cleanHumanText(input: unknown): string {
  if (input === null || input === undefined) return "";
  let text = String(input);

  // 1. Remove todas as crases Markdown literais (`)
  text = text.replace(/`/g, "");

  // 2. Remove coordenadas técnicas de máquina ([T0:R30:C1], [T0:R30], [P034], etc.)
  text = text.replace(
    /\[\s*(?:T\d+\s*:\s*R\d+(?:\s*:\s*C\d+)?|P\d+)\s*\]\s*[-–—:]?\s*/gi,
    ""
  );
  text = text.replace(
    /\(\s*(?:T\d+\s*:\s*R\d+(?:\s*:\s*C\d+)?|P\d+)\s*\)\s*/gi,
    ""
  );

  // 3. Converte códigos de enum conhecidos (V1..V6) em títulos humanos legíveis
  for (const [code, humanLabel] of Object.entries(VULNERABILITY_ENUM_LABELS)) {
    const regex = new RegExp(`\\b${code}\\b\\s*[-–—:]?\\s*`, "gi");
    text = text.replace(regex, (match, offset, fullStr) => {
      const rest = fullStr.slice(offset + match.length).trim();
      return rest.length > 0 ? `${humanLabel} — ` : humanLabel;
    });
  }

  // Converte eventuais outros códigos V<num>_<CODIGO_MAIUSCULO> remanescentes
  text = text.replace(/\bV\d+_[A-Z0-9_]+\b/g, (code) => {
    const mapped = VULNERABILITY_ENUM_LABELS[code.toUpperCase()];
    if (mapped) return mapped;
    return code
      .replace(/^V\d+_/i, "")
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
  });

  // 4. Simplifica caminhos de diretórios mantendo apenas o nome do arquivo
  text = text.replace(
    /(?:[A-Za-z]:[\\/]|(?:\.{0,2}[\\/])?(?:[\w.-]+[\\/])+)([\w.-]+\.(?:docx|json|pdf|md|txt|xlsx))\b/gi,
    "$1"
  );

  // 5. Normaliza espaços múltiplos na mesma linha preservando quebras \n
  text = text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
    .join("\n")
    .trim();

  return text;
}
