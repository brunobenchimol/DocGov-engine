// ============================================================================
// Helper de Flags CLI para o domínio docs (--no-radar) — Lei 9 (<= 500L)
// Mantém src/cli/index.ts com folga segura abaixo de 500 linhas.
// ============================================================================

export function parseIncludeRadarFlag(args: readonly string[]): boolean | undefined {
  if (args.includes("--no-radar")) {
    return false;
  }
  return undefined;
}
