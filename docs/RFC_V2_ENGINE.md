# RFC: Clean Cut Arquitetural `v2.0.0` — `docgov-engine`

> **Status Atual:** Histórico / Implementado em `v2.0.0`–`v2.0.1` — os contratos vivos e invariantes vigentes estão em [`docs/adr/README.md`](adr/README.md) (`ADR-E01..E15`).
> **Status:** Aprovada para Execução (`Clean Cut Big Bang` pós-`v1.7.18`)  
> **Linha de Base (Rollback):** `v1.7.18` (`main @ 9ee84d5`, tagueada e preservada intacta em lockstep com `DocGov`)  
> **Escopo:** Partição MCP em 4 domínios em binário único (`--domain=<slug>`), higiene determinística anti-`45,2 KB`, testes seletivos em CI, `bun run juris:probe` e inventário formal de *breaking changes*.

---

## 1. Decisão de Corte (`v1.7.18` -> `v2.0.0` Clean Cut Big Bang)

### 1.1 Estratégia de Versionamento e Realocação de Escopo
- **Salto Direto para `v2.0.0`:** Não haverá release `v1.8.0` intermediária. A `v1.7.18` (`main @ 9ee84d5`) permanece tagueada e intacta como ponto limpo de regressão e *rollback* em lockstep com `DocGov`.
- **Absorção da `v1.7.22`:** A antiga frente de Otimização Markdown (`v1.7.22`) é absorvida integralmente pela entrega de higiene determinística da `v2.0.0`.
- **Realocação pós-`v2.0.0` (alinhada em `v2.0.6`):** Após `v2.0.4` (`Assert 38` — ACT em `src/contract_lifecycle/`), `v2.0.5` (Hotfix Pós-Smoke ACT) e `v2.0.6` (Refactor Puro de Higiene Documental — `mapa_estrutural_*.md`), seguem `v2.0.7` (Fan-Out `ingestor_extractor`), `v2.0.8+` (antigo Ciclo 3 — Pregoeiro `Assert 39` e `PoC` `Assert 40`), `v2.1.0` (Lifecycle pós-contratação consolidado, `Assert 41`), `v2.1.1` (Índices Econômicos, `Assert 42`) e `v2.2.x` (Open Data & expansão `market`, `Asserts 43–45`), conforme `ROADMAP.md`.

### 1.2 Evidências Empíricas Motivadoras (Auditoria `v1.7.18`)
1. **Saturação Crítica de `tools/list` MCP:** O catálogo unificado das `16` tools consome **`24.315 / 24.350` chars**, deixando apenas **`35` chars** de folga — bloqueando qualquer evolução segura de schemas (especialmente em `market` e `audit`).
2. **Bloat em Artefatos `state/*.md` (`37–45,2 KB`):** Emissões superdimensionadas em `dossie_juris`, `inteiro_teor_anatomico`, `juris_search_results`, `visao_auditoria` e `indice_mestre_caso` forçam modo `POINTER`, múltiplas chamadas `read_file` e degradação de contexto.
3. **Custo de Inspeção Ad-Hoc:** Registro de **`5,12M` AUC** em `ps:inline_script` na sessão `4c411fc2` durante depuração de conectores, evidenciando a necessidade de sondagem determinística (`bun run juris:probe`) e testes seletivos por domínio.

---

## 2. Arquitetura de 4 Domínios em 1 Binário Único (`--domain=<slug>`)

### 2.1 Particionamento das `16` Tools e Distribuição de Chars

| Domínio (`slug`) | Qtd | Chars `tools/list` | Tools MCP Registradas | Observação de Capacidade |
| :--- | :---: | :---: | :--- | :--- |
| **`docs`** | `6` | **`5.730`** | `bootstrap_case`, `inspect_doc`, `build_docx_template`, `fill_docx_template`, `generate_audit_docx`, `generate_technical_note_docx` | Ciclo documental, inspeção e emissão `.docx`/`.pdf` |
| **`market`** | `2` | **`1.550`** | `fetch_pncp`, `search_pncp` | Folga **`> 20k` chars** para futura expansão `CATMAT/CATSER` (`v2.1.x+`) |
| **`juris`** | `2` | **`3.701`** | `search_juris`, `fetch_juris` | Busca e anatomia jurisprudencial Live-First |
| **`audit`** | `6` | **`13.317`** | `docgov_audit_contract_execution`, `docgov_govern_arp`, `docgov_evaluate_bidding_proposals`, `docgov_audit_direct_contracting`, `docgov_audit_demo_regime`, `docgov_audit_engineering_works` | Concentra **54,8%** do orçamento total de schemas |
| **Total (`all`)** | **`16`** | **`24.298`** *(envelope `24.315 / 24.350`)* | Catálogo completo | Default quando `--domain` é omitida |

### 2.2 Empacotamento (Alternativa A Aprovada)
- **1 Único Binário por Sistema Operacional:**
  - Linux: `docgov-engine-linux-x64` (~`108,7 MB`)
  - Windows: `docgov-engine-win-x64.exe` (~`114,4 MB`)
- **Preservação da Cadeia de Distribuição:** Mantém **`1` único `SHA256SUMS.txt`**, mantendo `install.sh`, `install.ps1` e `updater.ts` intactos e evitando a explosão de **`~893 MB`** por release que ocorreria com `N` binários Bun independentes por domínio.

### 2.3 Contrato de CLI & Servidores MCP (`mcp_config.json`)
- **Flag de Domínio em `src/index.ts`:** `--domain=all|docs|market|juris|audit` (aceitando valores em CSV, ex.: `--domain=docs,audit`).
  - Quando omitida na linha de comando, o default é **`--domain=all`** com `serverInfo.name = "docgov_engine"`.
- **Topologia de Servidores no `DocGov`:** Os 4 servidores padrão apontam para o **mesmo executável**, variando apenas a flag `--domain`:
  - `docgov_engine_docs` (`--mcp --domain=docs`) -> `serverInfo.name = "docgov_engine_docs"`
  - `docgov_engine_market` (`--mcp --domain=market`) -> `serverInfo.name = "docgov_engine_market"`
  - `docgov_engine_juris` (`--mcp --domain=juris`) -> `serverInfo.name = "docgov_engine_juris"`
  - `docgov_engine_audit` (`--mcp --domain=audit`) -> `serverInfo.name = "docgov_engine_audit"`
- **Isolamento em Runtime:**
  - Carregamento via **lazy `import()` por domínio**, evitando instanciar módulos e dependências fora do escopo selecionado.
  - `attachMcpBgSyncLifecycle` (STJ SQLite/CKAN) é ativado **exclusivamente** quando `juris` ou `all` estiver ativo.

### 2.4 Corte dos 4 Acoplamentos Cruzados

| # | Origem Atual | Ação de Desacoplamento | Efeito Arquitetural |
| :---: | :--- | :--- | :--- |
| **1** | `src/tools/juris/tactical_compiler.ts` | Mover para `src/tools/audit/` | Desacopla `docs` (e `audit`) do domínio `juris` |
| **2** | `src/contracts/errors.ts` | Extrair para `src/shared/errors/` | Centraliza erros canônicos sem acoplamento entre domínios |
| **3** | `cleanHumanText` (`finding_formatters_and_cards.ts:28`) | Mover para `src/utils/text.ts` | Remove dependência cruzada sobre formatadores de `audit` |
| **4** | `toShortDocPath` (`tools/inspect.ts`) + `src/types/` | Mover para `src/utils/paths.ts` + quebrar ciclo em `src/types/` | Elimina ciclo de importação entre `docs` e utilitários compartilhados |

---

## 3. Higiene Determinística Anti-`45,2 KB` (5 Vetores + 3 Bugs Ocultos)

### 3.1 Os 5 Vetores de Enxugamento em `state/`

1. **`dossie_juris_*.md <= 10 KB` (alvo `<= 7,2 KB` -> `INLINE`):**
   - Caps determinísticos em `anatomical_markdown.ts` e `anatomical_extractors.ts`:
     - `1B <= 300` chars com `stripAmicusCuriaeBlocks`;
     - `2A <= 12` tags / `400` chars;
     - `2B <= 1800` chars;
     - `3/4`: `1200 + 2000` chars ou no máximo `3` fatias (`3600` chars) quando `topicFilter` estiver ativo;
     - `5A <= 1800` chars / máximo `8` itens `9.x`;
     - `6A <= 350` chars.
   - Inclusão de mini-índice de linhas do inteiro teor diretamente no cabeçalho do dossiê.

2. **`inteiro_teor_anatomico.md` (Índice Single-Pass):**
   - Inserir `## 📑 Índice Anatômico de Seções` com intervalos `Lstart–Lend` calculados em **1 única passada** (*single-pass*), permitindo leitura cirúrgica por faixa de linhas sem carregar o inteiro teor completo.

3. **Emissão por Onda/Delta em Buscas (`juris_search_wave_NN.md` e `pncp_search_wave_NN.md`, `2–6 KB` -> `INLINE`):**
   - Manter `*_search_results.{json,md}` atualizados em segundo plano (preservando deduplicação integral entre ondas).
   - Apontar `artifactPath` e `markdownContent` do envelope MCP para o artefato da onda/delta (`O(W²)` -> `O(W)` em bytes emitidos por sessão).
   - Aplicar cap de `objeto` (`280` chars) nas listagens do PNCP.

4. **`visao_auditoria_<stem>.md <= 18 KB` + `conteudo_integral_<stem>.md`:**
   - Acima de `18 KB`, executar *split* automático movendo o corpo bruto para `conteudo_integral_<stem>.md` (com índice de linhas no próprio arquivo integral).
   - Garantir `dossie_hotspots_*.md <= 18 KB`.

5. **`indice_mestre_caso.md <= 16 KB`:**
   - Seção 2 (`Matriz Cruzada Z1..Z14`): converter para **tabela compacta de 14 linhas** (+ máximo `2` âncoras inline, ou offload para `matriz_zonas_caso.md` se `> 40` hits).
   - Seção 3.2: agrupar páginas sequenciais em faixas contíguas (`PAG_004–PAG_011`).
   - Archives: limitar exibição a `5` nomes + `+N`.

### 3.2 Os 3 Bugs Ocultos Mapeados na Auditoria
1. **Offset `-2` do `sourceBanner` (`fetch_juris.ts:150-155`):** O banner de origem desloca em `-2` linhas os ponteiros de seção no `inteiro_teor_anatomico.md`; será corrigido no cálculo single-pass do `Índice Anatômico de Seções`.
2. **Concatenação de Arrays em `audit_view_formatter.ts:351`:** Campos `string[]` são serializados com vírgula direta em MD/TXT (`Array.prototype.toString()` implícito), prejudicando legibilidade e parsers; será substituído por formatação explícita por item/separador.
3. **Vazamento de Blocos + Re-emissão Cumulativa & Poda Não-Priorizada:** Acúmulo de blocos *amicus curiae* em `1B` (corrigido por `stripAmicusCuriaeBlocks`), re-emissão `O(W²)` de `*_search_results.md` a cada onda (resolvida pelo modelo de ondas/delta) e necessidade de ordem explícita de poda em `compactForPointer <= 880 B` na transição para `INLINE`.

---

## 4. Testes Seletivos, CI & `bun run juris:probe`

### 4.1 Manifesto de Domínios e Reorganização de `test/`
- Introdução de **`scripts/domain_manifest.ts`** mapeando arquivos-fonte, suítes de teste e smoke tests por domínio.
- Reorganização de `test/` em **5 subpastas** (`108` suítes distribuídas por domínio):
  - `test/docs/` (`38` arquivos)
  - `test/market/` (`2` arquivos)
  - `test/juris/` (`34` arquivos)
  - `test/audit/` (`14` arquivos)
  - `test/core/` (`20` arquivos)

### 4.2 Scripts Seletivos & Pipeline de CI
- Novos comandos por domínio:
  - `test:domain:*` (`docs|market|juris|audit|core`)
  - `smoke:domain:*`
  - `check:lines --domain=*`
  - `release:verify --domain=*`
- **`ci.yml`:** Em Pull Requests, execução filtrada por *path* do domínio alterado (incluindo `core` quando compartilhado); em **`push main`** e **`release.yml` (`v*`)**, execução **100% integral** de todas as suítes e *guards*.

### 4.3 Contrato de `scripts/juris_probe.ts` (`bun run juris:probe`)
- **Invocação CLI:**
  `bun run juris:probe --court <X> [--query <q>] [--id <id>] [--limit <n>] [--raw-dom] [--raw-max-bytes <n>] [--json]`
- **Mecanismo de Coleta:** Instrumentação via `httpObserver` em `http_client.ts` (capturando latência, status e payloads por camada sem acoplamento ao transporte).
- **Orçamento e Efeitos Colaterais:**
  - Saída condensada **`<= 2 KB`** contendo `bytes_by_layer` e `section_index`;
  - **Zero escrita** no repositório (substitui scripts ad-hoc como `ps:inline_script`).

---

## 5. Inventário de Breaking Changes & Preservação de Contratos (`v1.7.18` -> `v2.0.0`)

### 5.1 Contratos Preservados (Invariantes)
- Nomes exatos das **`16` tools MCP** (zero renomeação de tools existentes);
- Distribuição binária com **`SHA256SUMS.txt` (2 ativos)**, `install.sh`, `install.ps1` e `updater.ts`;
- `normative_bridge`, variáveis de ambiente `DOCGOV_JURIS_*` e `blocking_tags`;
- Contratos de entrada/saída dos **6 auditores Gen5/Gen6**;
- Preservação dos **~60 re-exports públicos de `src/index.ts`** para compatibilidade programática.

### 5.2 Breaking Changes Puros da `v2.0.0`
1. **Topologia MCP em 4 Servidores (`EngineSynchronizer.cs` no `DocGov`):** Substituição do registro único por `docgov_engine_docs`, `docgov_engine_market`, `docgov_engine_juris` e `docgov_engine_audit` (mantendo fallback CLI `--domain=all` quando omitida).
2. **Limpeza de Legado e Duplicações de Schema:** Remoção do alias legado `inspect_docx` e de chaves duplicadas `camelCase`/`snake_case` nos schemas Gen6 (redução de **`~1,5k` chars** no domínio `audit`).
3. **Introspecção `--dump-spec-dir`:** Adaptada para refletir a partição e metadados por domínio.
4. **Novos Paths e Tetos em `state/`:**
   - Emissão primária de ondas em `juris_search_wave_NN.md` e `pncp_search_wave_NN.md`;
   - Offload de corpo extenso para `conteudo_integral_<stem>.md` (e `matriz_zonas_caso.md` acima de `40` hits);
   - Novos tetos rígidos: `dossie_juris_*.md <= 10 KB`, `indice_mestre_caso.md <= 16 KB`, `visao_auditoria_<stem>.md <= 18 KB`, `dossie_hotspots_*.md <= 18 KB`.
5. **Mudança de Entrega Bimodal (`POINTER` -> `INLINE`) & Ordem de Poda:**
   - Artefatos que antes estouravam `8 KB` passam a retornar `delivery_mode: "INLINE"` (`read_file_required: false`);
   - Definição de prioridade explícita de poda em `compactForPointer <= 880 B` caso um payload ainda precise degradar para `POINTER`.
6. **Documentação de Arquitetura:** Atualização obrigatória de `docs/ARCHITECTURE_AND_MODULES.md` refletindo os 4 domínios, `src/shared/errors/`, `src/utils/{text,paths}.ts` e `test/{docs,market,juris,audit,core}/`.
