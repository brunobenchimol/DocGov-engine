import { buildSpecHeaderSection } from "./spec/header.ts";
import { buildSpecDocxToolsSection } from "./spec/docx.ts";
import { buildSpecPncpToolsSection } from "./spec/pncp.ts";
import { buildSpecJurisToolsSection } from "./spec/juris.ts";
import { buildSpecAuditGen5Section } from "./spec/audit_gen5.ts";
import { buildSpecAuditGen6Section } from "./spec/audit_gen6.ts";
import { buildSpecAuditLifecycleSection } from "./spec/audit_lifecycle.ts";

// ============================================================================
// Especificação Técnica Integral em Markdown (--dump-spec v1.1.1)
// ============================================================================

export function buildSpecRegistryCacheSection(): string {
  return `---

## 3. Cache Global, Rastreabilidade Temporal e Sanity Check (core/registry/templates/)
- Os templates homologados são armazenados em \`core/registry/templates/<template_id>.json\` com \`created_at\`, \`updated_at\`, \`engine_version\` e \`slots_count\`.
- Ao atualizar um template já existente no disco, o \`created_at\` original é preservado e \`updated_at\` é renovado.
- Caches legados sem \`created_at\` ou \`updated_at\` são aceitos sem erro e sem usar \`mtime\` do disco, reportando \`"NÃO DISPONÍVEL"\`, \`age_days: null\` e \`cache_date_status: "UNKNOWN"\` para informar ao usuário no Gate 1.
- O método \`loadAllRegistryTemplates\` executa normalização automática em cada entrada e descarta silenciosamente manifestos corrompidos com 0 regras.`;
}

export function generateEngineSpecMarkdown(): string {
  return [
    buildSpecHeaderSection(),
    "## 2. Ferramentas MCP Nativas (17 Tools)",
    "",
    buildSpecDocxToolsSection(),
    buildSpecPncpToolsSection(),
    buildSpecJurisToolsSection(),
    buildSpecAuditGen5Section(),
    buildSpecAuditGen6Section(),
    buildSpecAuditLifecycleSection(),
    buildSpecRegistryCacheSection(),
  ].join("\n").trim();
}
