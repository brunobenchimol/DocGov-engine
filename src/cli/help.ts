// ============================================================================
// Texto Canônico de Ajuda da CLI (--help / -h)
// ============================================================================

import { VERSION } from "../constants/index.ts";

export function printCliHelp(): void {
  console.log(`
DocGov Engine v${VERSION} — CLI & MCP Server

Uso:
  docgov-engine                                   Inicia como servidor MCP via stdio (padrão)
  docgov-engine --mcp [--domain=<all|docs|market|juris|audit>]  Inicia MCP stdio (aceita CSV ex.: docs,audit)
  docgov-engine --dump-spec [caminho.md]          Exporta a especificação técnica integral do motor em Markdown
  docgov-engine --dump-spec-dir <diretorio>       Exporta especificação modular Read-on-Trigger (skill_spec.md + specs/*.md)
  docgov-engine --bootstrap-case --case-dir <dir> [--uploads-dir <dir>] [--rename-map <json>] [--wait] [--no-radar] [--radar-only]
  docgov-engine --inspect <arq.docx|.pdf> [--diff <base.docx|.pdf>] [--out <mapa.json>] [--compact] [--no-radar]
  docgov-engine --build-template --source <bruto.docx> --manifest <slots_manifest.json> --out <template.docx> [--save-to-registry] [--template-id <id>]
  docgov-engine --inject --template <template.docx> --state <estado.json> --out <saida.docx> [--format <docx|pdf|both>] [--no-auto-inspect] [--hygiene-profile <clean|institutional>] [--hygiene-creator <nome>] [--hygiene-company <orgao>] [--hygiene-total-time <min>] [--hygiene-comments <keep|anonymize|strip>]
  docgov-engine --generate-audit-docx (--audit-json <auditoria.json> | --markdown <parecer.md>) --out <parecer.docx> [--document-type <AUDIT_REPORT|COMPETITIVE_INTEL>] [--processo-id <id>] [--perspective <ATAQUE|DEFESA>] [--title <titulo>] [--format <docx|pdf|both>] [--hygiene-profile <clean|institutional>] [--hygiene-creator <nome>] [--hygiene-company <orgao>] [--hygiene-total-time <min>]
  docgov-engine --diff-report --old <base.docx|.pdf> --new <revisado.docx|.pdf> --out <nota.docx> [--format <docx|pdf|both>] [--data <evolucao.json>] [--hygiene-profile <clean|institutional>] [--hygiene-creator <nome>] [--hygiene-company <orgao>] [--hygiene-total-time <min>]
  docgov-engine --generate-technical-note --note-json <nota.json> --out <nota.docx> [--format <docx|pdf|both>] [--hygiene-profile <clean|institutional>] [--hygiene-creator <nome>] [--hygiene-company <orgao>] [--hygiene-total-time <min>]
  docgov-engine --fetch-pncp --case-dir <dir> --pncp <id_ou_url> [--shortname <nome>]
  docgov-engine --search-pncp --case-dir <dir> --query <termos> [--status <todas|recebendo_proposta|encerradas>] [--uf <UF>] [--modalidade <termo>] [--limit <1..20>]
  docgov-engine --search-juris [--case-dir <dir>] --query <termos> [--courts <TCU,AGU...>] [--uf <UF>] [--sphere <STATE|MUNICIPAL|ALL>] [--colegiado <nome>] [--stance <NEUTRAL|DEFENSE|ATTACK|BOTH>] [--triage-mode <triaged|raw|compare>] [--client-sphere <FEDERAL|ESTADUAL|DISTRITAL|MUNICIPAL|NAO_INFORMADA>] [--client-regime <DIREITO_PUBLICO|ESTATAL_13303|NAO_INFORMADO>] [--limit <n>] [--force-live]
  docgov-engine --fetch-juris [--case-dir <dir>] --id <acordao> [--court <tribunal>] [--shortname <nome>] [--topic <filtro>] [--colegiado <nome>] [--date-hint <YYYY|YYYY-MM-DD>] [--stance <NEUTRAL|DEFENSE|ATTACK|BOTH>] [--client-sphere <...>] [--client-regime <...>] [--force-live]
  docgov-engine --sync-stj [--status] [--dry-run] [--verify] [--clean-staging] [--orgao <slug|all>] [--json]
  docgov-engine audit-contract --contract-json <dados.json> [--workspace-dir <dir>] [--mode <NONE|PAS_NOTIFICATION|SANCTION_DOSIMETRY_OPINION|DOSIMETRY_OPINION|BOTH>] [--format <docx|pdf|both>]
  docgov-engine govern-arp --arp-json <arp.json> [--workspace-dir <dir>] [--mode <ARP_ADHESION_GRANT_NOTE|ARP_ADVANTAGE_STUDY|NONE>] [--format <docx|pdf|both>]
  docgov-engine evaluate-proposals --bidding-json <proposta.json> [--workspace-dir <dir>] [--stance <DEFENSE|ATTACK>] [--mode <PROPOSAL_JUDGMENT_OPINION|ACT_DILIGENCE_LETTER|JUDGMENT_OPINION|ACT_DILIGENCE_REPORT|BOTH|APPEAL_REASONS|APPEAL_COUNTER_REASONS|PREGOEIRO_DECISION|APPEALS_BUNDLE|ALL|NONE>] [--format <docx|pdf|both>]
  docgov-engine audit-direct-contracting --direct-json <direta.json> [--workspace-dir <dir>] [--mode <DIRECT_CONTRACTING_OPINION|NONE>] [--format <docx|pdf|both>]
  docgov-engine audit-demo-regime --input <path_or_json> [--workspace-dir <dir>] [--format <docx|pdf|both>]
  docgov-engine audit-engineering-works --input <path_or_json> [--workspace-dir <dir>] [--format <docx|pdf|both>]
  docgov-engine audit-contract-lifecycle --input <lifecycle.json> --workspace-dir <dir> [--module <act_issuance>]
  docgov-engine --check-update                    Verifica se há nova versão disponível no GitHub
  docgov-engine -u, --update                      Atualiza o binário para a versão mais recente (se houver)
  docgov-engine --force-update                    Força o download e reinstalação da última release
  docgov-engine -v, --version                     Exibe a versão do software
  docgov-engine -h, --help                        Exibe esta mensagem de ajuda
`);
}
