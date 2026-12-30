import { existsSync, readdirSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { VERSION } from "../constants/index.ts";
import { writeFileSafeSync } from "../utils/fs_safe_io.ts";
import { buildSpecRegistryCacheSection } from "./spec.ts";
import { buildSpecAuditGen5Section } from "./spec/audit_gen5.ts";
import { buildSpecAuditGen6Section } from "./spec/audit_gen6.ts";
import { buildSpecAuditLifecycleSection } from "./spec/audit_lifecycle.ts";
import { buildSpecDocxToolsSection } from "./spec/docx.ts";
import {
  buildSpecCoreProtocolSection,
  buildSpecGlobalRulesSection,
} from "./spec/header.ts";
import { buildSpecJurisToolsSection } from "./spec/juris.ts";
import { buildSpecPncpToolsSection } from "./spec/pncp.ts";

import {
  CANONICAL_MCP_DOMAINS,
  DEFAULT_MCP_SERVER_NAME,
  isJurisBgSyncRequired,
  resolveServerInfoName,
  type McpDomainSlug,
} from "./domain_router.ts";
import {
  AUDIT_TOOL_DEFINITIONS,
  DOCS_TOOL_DEFINITIONS,
  JURIS_TOOL_DEFINITIONS,
  PNCP_TOOL_DEFINITIONS,
  getMcpToolsDefinition,
} from "./tools_definition.ts";

export const SPEC_DIR_ENTRY_FILE = "skill_spec.md";
export const SPEC_DIR_MANIFEST_FILE = "manifest.json";
export const SPEC_DIR_SUBFOLDER = "specs";
export const SPEC_DIR_CORE_PROTOCOL_FILE = "core_protocol.md";

export interface SpecDomainManifestEntry {
  server_name: string;
  args: string[];
  stj_bg_sync: boolean;
  tools_count: number;
  tools_list_chars: number;
  tools: string[];
  spec_modules: string[];
}

export interface SpecDomainManifest {
  schema_version: 2;
  engine_version: string;
  default_server_name: string;
  domain_order: McpDomainSlug[];
  total_tools: number;
  total_tools_list_chars: number;
  domains: Record<McpDomainSlug, SpecDomainManifestEntry>;
}

export interface SpecDomainRoute {
  fileName: string;
  title: string;
  triggerCondition: string;
  tools: ReadonlyArray<{ name: string; cliAlias: string }>;
  buildBody: () => string;
}

export interface SpecDirFileMetric {
  relativePath: string;
  absolutePath: string;
  lines: number;
  bytes: number;
  estTokens: number;
}

export interface SpecDirExportResult {
  targetDir: string;
  engineVersion: string;
  filesCount: number;
  removedObsoleteFiles: string[];
  files: SpecDirFileMetric[];
}

export const SPEC_DOMAIN_ROUTES: ReadonlyArray<SpecDomainRoute> = [
  {
    fileName: "docx.md",
    title: "Ingestão, Cartografia & Compilação DOCX/PDF",
    triggerCondition:
      "SE precisar ingerir/triar autos (`bootstrap_case`, `inspect_doc`), extrair/mapear templates (`build_docx_template`) ou compilar minutas, pareceres e notas técnicas em Word/PDF (`fill_docx_template`, `generate_audit_docx`, `generate_technical_note_docx`) -> ENTÃO LEIA",
    tools: [
      { name: "bootstrap_case", cliAlias: "--bootstrap-case" },
      { name: "inspect_doc", cliAlias: "--inspect" },
      { name: "build_docx_template", cliAlias: "--build-template" },
      { name: "fill_docx_template", cliAlias: "--inject" },
      { name: "generate_audit_docx", cliAlias: "--generate-audit-docx" },
      { name: "generate_technical_note_docx", cliAlias: "--generate-technical-note" },
    ],
    buildBody: buildSpecDocxToolsSection,
  },
  {
    fileName: "pncp.md",
    title: "Portal Nacional de Contratações Públicas (PNCP)",
    triggerCondition:
      "SE precisar pesquisar contratações/editais (`search_pncp`) ou baixar metadados e anexos de referência do PNCP (`fetch_pncp`) -> ENTÃO LEIA",
    tools: [
      { name: "fetch_pncp", cliAlias: "--fetch-pncp" },
      { name: "search_pncp", cliAlias: "--search-pncp" },
    ],
    buildBody: buildSpecPncpToolsSection,
  },
  {
    fileName: "juris.md",
    title: "Jurisprudência & Precedentes (12 Cortes)",
    triggerCondition:
      "SE precisar pesquisar precedentes/súmulas/ONs (`search_juris`) ou obter inteiro teor anatômico em TCU, STJ, STF, TST, AGU e TCEs (`fetch_juris`) -> ENTÃO LEIA",
    tools: [
      { name: "search_juris", cliAlias: "--search-juris" },
      { name: "fetch_juris", cliAlias: "--fetch-juris" },
    ],
    buildBody: buildSpecJurisToolsSection,
  },
  {
    fileName: "audit_gen5.md",
    title: "Gen5 — Fiscalização Contratual, PAS & ARP",
    triggerCondition:
      "SE precisar auditar aditivos (25%/50%), reajustes, PAS/LINDB, cesta de preços (`docgov_audit_contract_execution`) ou governança/carona de ARP (`docgov_govern_arp`) -> ENTÃO LEIA",
    tools: [
      { name: "docgov_audit_contract_execution", cliAlias: "audit-contract" },
      { name: "docgov_govern_arp", cliAlias: "govern-arp" },
    ],
    buildBody: buildSpecAuditGen5Section,
  },
  {
    fileName: "audit_gen6.md",
    title: "Gen6 — Fase Externa, Direta, DEMO & Obras",
    triggerCondition:
      "SE precisar auditar propostas, exequibilidade, NF-e/PAdES e recursos (`docgov_evaluate_bidding_proposals`), contratação direta (`docgov_audit_direct_contracting`), regime DEMO (`docgov_audit_demo_regime`) ou obras/BDI (`docgov_audit_engineering_works`) -> ENTÃO LEIA",
    tools: [
      { name: "docgov_evaluate_bidding_proposals", cliAlias: "evaluate-proposals" },
      { name: "docgov_audit_direct_contracting", cliAlias: "audit-direct-contracting" },
      { name: "docgov_audit_demo_regime", cliAlias: "audit-demo-regime" },
      { name: "docgov_audit_engineering_works", cliAlias: "audit-engineering-works" },
    ],
    buildBody: buildSpecAuditGen6Section,
  },
  {
    fileName: "audit_lifecycle.md",
    title: "Ciclo de Vida Contratual (ACT — Fundação v2.0.4)",
    triggerCondition:
      "SE precisar validar substância determinística de ACT (teto executado global/multi-item, vigência, CNPJ Módulo 11, Matriz × Filial, consórcio, lastro ou modo declarativo) antes de preencher template DOCX (`docgov_audit_contract_lifecycle`) -> ENTÃO LEIA",
    tools: [
      { name: "docgov_audit_contract_lifecycle", cliAlias: "audit-contract-lifecycle" },
    ],
    buildBody: buildSpecAuditLifecycleSection,
  },
];

export const CANONICAL_SPEC_MODULE_FILES: ReadonlySet<string> = new Set([
  SPEC_DIR_CORE_PROTOCOL_FILE,
  ...SPEC_DOMAIN_ROUTES.map((route) => route.fileName),
]);

function normalizeMarkdown(content: string): string {
  return content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trimEnd() + "\n";
}

const DOMAIN_TOOL_DEFS: Record<McpDomainSlug, any[]> = {
  docs: DOCS_TOOL_DEFINITIONS,
  market: PNCP_TOOL_DEFINITIONS,
  juris: JURIS_TOOL_DEFINITIONS,
  audit: AUDIT_TOOL_DEFINITIONS,
};

const DOMAIN_SPEC_MODULES: Record<McpDomainSlug, string[]> = {
  docs: ["specs/docx.md"],
  market: ["specs/pncp.md"],
  juris: ["specs/juris.md"],
  audit: ["specs/audit_gen5.md", "specs/audit_gen6.md", "specs/audit_lifecycle.md"],
};

export function buildSpecDomainManifest(): SpecDomainManifest {
  const allTools = getMcpToolsDefinition();
  const domains = {} as Record<McpDomainSlug, SpecDomainManifestEntry>;
  for (const slug of CANONICAL_MCP_DOMAINS) {
    const defs = DOMAIN_TOOL_DEFS[slug];
    domains[slug] = {
      server_name: resolveServerInfoName([slug]),
      args: ["--mcp", `--domain=${slug}`],
      stj_bg_sync: isJurisBgSyncRequired([slug]),
      tools_count: defs.length,
      tools_list_chars: JSON.stringify(defs).length,
      tools: defs.map((t) => t.name),
      spec_modules: [...DOMAIN_SPEC_MODULES[slug]],
    };
  }
  return {
    schema_version: 2,
    engine_version: VERSION,
    default_server_name: DEFAULT_MCP_SERVER_NAME,
    domain_order: [...CANONICAL_MCP_DOMAINS],
    total_tools: allTools.length,
    total_tools_list_chars: JSON.stringify(allTools).length,
    domains,
  };
}

function buildSkillSpecIndexMarkdown(manifest: SpecDomainManifest): string {
  const routingRows = [
    `| Regras transversais: Lei 2 Bimodal, domínios MCP, OpenXML (\`<w:numPr>\`, \`<w:tbl>\`, \`vMerge\`), PDF \`unpdf@^3.1.0\`, forense \`PAdES/NF-e\`, jurisprudência Live-First e índice \`docs/adr/ADR-E01..E17\` | SE precisar consultar diretrizes transversais de arquitetura, parsing, OpenXML, forense ou conectores além das Regras \`1..4\` -> ENTÃO LEIA | [specs/core_protocol.md](specs/core_protocol.md) |`,
    ...SPEC_DOMAIN_ROUTES.map(
      (route) =>
        `| ${route.title} | ${route.triggerCondition} | [specs/${route.fileName}](specs/${route.fileName}) |`,
    ),
  ];

  const toolRows: string[] = [];
  let index = 1;
  for (const route of SPEC_DOMAIN_ROUTES) {
    for (const tool of route.tools) {
      toolRows.push(
        `| ${index} | \`${tool.name}\` | \`${tool.cliAlias}\` | ${route.title} | [specs/${route.fileName}](specs/${route.fileName}) |`,
      );
      index += 1;
    }
  }

  const domainServerRows = CANONICAL_MCP_DOMAINS.map((slug) => {
    const serverName = resolveServerInfoName([slug]);
    const entry = manifest.domains[slug];
    return `| \`${serverName}\` | \`--mcp --domain=${slug}\` | ${entry.tools_count} | ${entry.tools_list_chars} | ${entry.stj_bg_sync ? "Sim" : "Não"} |`;
  });

  return normalizeMarkdown(
    [
      buildSpecGlobalRulesSection(),
      "",
      "---",
      "",
      "## 2. Roteamento Modular Read-on-Trigger & Índice das 17 Tools MCP",
      "",
      "> **REGRA DE RESOLUÇÃO DE CAMINHOS:** Os caminhos `specs/docx.md`, `specs/core_protocol.md`, etc. listados abaixo são relativos ao diretório onde este `skill_spec.md` está salvo — resolva o diretório-base deste arquivo antes de chamar `read_file` e nunca invoque uma tool MCP sem ler o módulo correspondente.",
      "",
      "### Perfis MCP por Domínio (`manifest.json`)",
      "",
      "| Servidor MCP | Flags | Tools | Chars `tools/list` | `stj_bg_sync` |",
      "| :--- | :--- | :---: | :---: | :---: |",
      ...domainServerRows,
      "",
      "### Tabela de Roteamento Read-on-Trigger",
      "",
      "| Domínio / Escopo | Gatilho Operacional (SE -> ENTÃO LEIA) | Módulo Alvo |",
      "| :--- | :--- | :--- |",
      ...routingRows,
      "",
      "### Índice Direto das 17 Tools MCP",
      "",
      "| # | Tool MCP | Alias CLI | Domínio | Especificação |",
      "| ---: | :--- | :--- | :--- | :--- |",
      ...toolRows,
      "",
      buildSpecRegistryCacheSection(),
    ].join("\n"),
  );
}

function buildCoreProtocolMarkdown(): string {
  const coreBody = buildSpecCoreProtocolSection()
    .replace(/\r\n?/g, "\n")
    .replace(/\n+---\s*$/, "")
    .trimEnd();

  return normalizeMarkdown(
    [
      `# Protocolo Transversal e Diretrizes Técnicas — docgov-engine (v${VERSION})`,
      "",
      `[← Voltar ao Índice Canônico](../${SPEC_DIR_ENTRY_FILE})`,
      "",
      "---",
      "",
      "## Diretrizes Técnicas e Protocolo Transversal",
      "",
      `> As diretrizes globais de comunicação MCP (Itens 1 a 4 — Lei 2 Bimodal, Lei 3 Exact Copy-Paste, Lei 5 Neutralidade Institucional e Lei 6 Cache Global) residem em [../${SPEC_DIR_ENTRY_FILE}](../${SPEC_DIR_ENTRY_FILE}).`,
      "",
      coreBody,
    ].join("\n"),
  );
}

function buildDomainModuleMarkdown(route: SpecDomainRoute): string {
  return normalizeMarkdown(
    [
      `# Especificação de Domínio — ${route.title} (docgov-engine v${VERSION})`,
      "",
      `[← Voltar ao Índice Canônico](../${SPEC_DIR_ENTRY_FILE}) · [Protocolo Transversal](${SPEC_DIR_CORE_PROTOCOL_FILE})`,
      "",
      "---",
      "",
      `## 2. Ferramentas MCP Nativas — ${route.title}`,
      "",
      route.buildBody().trimEnd(),
    ].join("\n"),
  );
}

export function buildModularSpecFiles(): Record<string, string> {
  const manifest = buildSpecDomainManifest();
  const files: Record<string, string> = {
    [SPEC_DIR_MANIFEST_FILE]: normalizeMarkdown(JSON.stringify(manifest, null, 2)),
    [SPEC_DIR_ENTRY_FILE]: buildSkillSpecIndexMarkdown(manifest),
    [`${SPEC_DIR_SUBFOLDER}/${SPEC_DIR_CORE_PROTOCOL_FILE}`]: buildCoreProtocolMarkdown(),
  };

  for (const route of SPEC_DOMAIN_ROUTES) {
    files[`${SPEC_DIR_SUBFOLDER}/${route.fileName}`] = buildDomainModuleMarkdown(route);
  }

  return files;
}

export function exportEngineSpecDir(targetDir: string): SpecDirExportResult {
  const resolvedRoot = resolve(targetDir);
  const specsDir = join(resolvedRoot, SPEC_DIR_SUBFOLDER);
  const removedObsoleteFiles: string[] = [];

  if (existsSync(specsDir)) {
    const entries = readdirSync(specsDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (
        entry.isFile() &&
        entry.name.endsWith(".md") &&
        !CANONICAL_SPEC_MODULE_FILES.has(entry.name)
      ) {
        const obsoletePath = join(specsDir, entry.name);
        unlinkSync(obsoletePath);
        removedObsoleteFiles.push(`${SPEC_DIR_SUBFOLDER}/${entry.name}`);
      }
    }
  }

  const fileMap = buildModularSpecFiles();
  const metrics: SpecDirFileMetric[] = [];

  for (const [relativePath, content] of Object.entries(fileMap)) {
    const absolutePath = resolve(resolvedRoot, relativePath);
    writeFileSafeSync(absolutePath, content);
    const bytes = Buffer.byteLength(content, "utf8");
    metrics.push({
      relativePath,
      absolutePath,
      lines: content.split("\n").length,
      bytes,
      estTokens: Math.ceil(bytes / 3.0),
    });
  }

  return {
    targetDir: resolvedRoot,
    engineVersion: VERSION,
    filesCount: metrics.length,
    removedObsoleteFiles,
    files: metrics,
  };
}
