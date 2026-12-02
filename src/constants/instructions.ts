import { INSTRUCTIONS_CORE_SECTION } from "./instructions_core.ts";
import { INSTRUCTIONS_RESILIENCE_SECTION } from "./instructions_resilience.ts";

// ============================================================================
// Autodescoberta MCP (Self-Discovery): Instruções Nativas
// ============================================================================

export const DOCX_ENGINE_INSTRUCTIONS = [
  INSTRUCTIONS_CORE_SECTION,
  INSTRUCTIONS_RESILIENCE_SECTION,
].join("\n").trim();
