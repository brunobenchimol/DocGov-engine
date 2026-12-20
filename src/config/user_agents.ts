// ============================================================================
// Perfis Centralizados de User-Agent HTTP (Sem Exposição de Versão do Motor)
// ============================================================================

/**
 * Perfil compatível com navegador moderno para consultas a portais públicos
 * externos (JURIS, PNCP e endpoints governamentais), sem identificar motor ou versão.
 */
export const PORTAL_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/**
 * Identificador mínimo exigido pela API do GitHub (sem exposição de versão).
 */
export const GITHUB_API_USER_AGENT = "docgov-engine";
