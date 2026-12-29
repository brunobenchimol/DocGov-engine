import { VERSION } from "./meta.ts";

// ============================================================================
// Autodescoberta MCP (Self-Discovery): Instruções Enxutas de Handshake (<= 4 KB)
// ============================================================================

export const DOCX_ENGINE_INSTRUCTIONS = `Motor MCP standalone determinístico **docgov-engine v${VERSION}** para engenharia documental (.docx, .pdf, .xlsx, .csv, .md, .txt), pesquisa PNCP/Jurisprudência e auditorias técnico-jurídicas do ecossistema DocGov.

### Contratos Fundamentais
- **Lei 2 Bimodal (CLI/MCP):** \`INLINE <= 8192 B\` entrega \`inline_markdown\` integral (\`read_file_required: false\`); \`POINTER <= 2048 B\` (margem \`<= 1800 B\`) persiste em disco antes de responder (\`read_file_required: true\`, ler \`artifact_path\`); compiladores binários retornam \`SUMMARY < 1024 B\`.
- **Escopo & I/O Seguro (ENG-10):** toda escrita e compilação restringe-se a \`cases/<slug>/\` (entradas em \`inputs/\`, artefatos e auditorias em \`state/\` ou \`outputs/\`, com bloqueio anti-traversal/symlink).
- **Exact Copy-Paste Error:** nunca ignore falhas de schema (\`applied_slots_count === 0\` nunca retorna sucesso); siga estritamente o snippet retornado.

### Índice das 17 Ferramentas MCP
1. **bootstrap_case** — Inicializa \`cases/<slug>/\`, extrai arquivos compactados, normaliza mídia (\`media_*\`, \`fileRenameMap\`) e pré-inspeciona entradas.
2. **inspect_doc** — Extrai cartografia (\`toc_map\`), radar de zonas, perícia forense, diff e gera \`inspecao_<doc>.json\` e \`mapa_estrutural_<doc>.md\`.
3. **build_docx_template** — Converte \`.docx\` em template com placeholders via \`slots_manifest.json\` e cache global.
4. **fill_docx_template** — Injeta JSON (com suporte a \`unflatten\` e \`safeReadJsonFile\`), listas multinível (\`1.1, 1.1.1\`), tabelas Markdown, comentários e PDF.
5. **generate_audit_docx** — Compila JSON legado ou MD direto (\`AUDIT_REPORT\`/\`COMPETITIVE_INTEL\`) em DOCX/PDF.
6. **generate_technical_note_docx** — Compila Nota Técnica comparativa (Antes vs. Depois) em DOCX/PDF.
7. **fetch_pncp** — Baixa contratação pública do PNCP e seus anexos para o caso.
8. **search_pncp** — Busca textual multi-query de contratações no PNCP.
9. **search_juris** — Pesquisa jurisprudência Live-First + Cache TTL 24h / SQLite FTS5 (\`STJ\`) com triagem nativa (\`AGU\`, \`TCU\`, \`TST\`, \`STF\`, \`STJ\`, \`TCEs/TCDF\`).
10. **fetch_juris** — Recupera inteiro teor anatômico (ou Modo Sniper \`colegiado\`/\`date_hint\`) de precedente jurisprudencial em \`state/\`.
11. **docgov_audit_contract_execution** — Audita aditivos 25%/50%, batimento quadripartite, reajuste, PAS e cesta de preços.
12. **docgov_govern_arp** — Governa saldos e limites 50%/200% de Atas de Registro de Preços (ARP).
13. **docgov_evaluate_bidding_proposals** — Avalia propostas TIC, inexequibilidade, habilitação, ACT forense e fase recursal.
14. **docgov_audit_direct_contracting** — Audita dispensa por valor, inexigibilidade e oportunidade de negócio estatal.
15. **docgov_audit_demo_regime** — Audita planilhas DEMO (Módulos 1–6), Conta Vinculada/Fato Gerador e repactuação.
16. **docgov_audit_engineering_works** — Audita BDI (Acórdão 2.622/2013), Curva ABC SINAPI/SICRO, CPRB e cronograma de obras.
17. **docgov_audit_contract_lifecycle** — Valida substância de ACT (regras 3.1–3.7, multi-item, consórcio, Matriz × Filial e modo declarativo) sem compilar DOCX.

### Sintaxe Essencial de Templates & Documentação Completa
- Tags suportadas: \`{{campo}}\`, \`{{FOR item IN lista}}...{{END-FOR item}}\`, \`{{IF cond}}...{{END-IF}}\`; listas hierárquicas \`1.1, 1.1.1\` preservam numeração nativa OpenXML.
- Para fluxos completos, schemas e regras detalhadas, consulte o prompt MCP \`docx_workflow_guide\` ou exporte a especificação modular via CLI \`--dump-spec-dir <dir>\` (\`--dump-spec\` para arquivo único).`.trim();

