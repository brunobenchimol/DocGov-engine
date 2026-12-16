# 🗺️ ROADMAP OFICIAL — `docgov-engine` (v1.7.18)

> **Memória Histórica:** Marcos concluídos de `v1.0.0` a `v1.7.16` foram consolidados em [`docs/ROADMAP_ARCHIVE.md`](docs/ROADMAP_ARCHIVE.md) e no [`CHANGELOG.md`](CHANGELOG.md).
> **Propósito & Natureza Standalone:** Fonte da verdade sobre o planejamento ativo do motor (`16` tools MCP mantidas até o fechamento da Gen 7), operável de forma autônoma via CLI ou MCP.
> **Política de Versionamento (Lockstep `DocGov` ↔ `docgov-engine`) & *Buffered Releases*:** A partir da `v1.7.x`, adotamos janelas de amortecimento para absorver *smoke tests* e estabilização pós-entrega (`v1.7.15` pós-Onda 3, `v1.7.17`/`v1.7.18` pós-Onda 4, `v1.7.20` pós-Pregoeiro), mantendo o ciclo corrente pequeno e regressões zeradas.

---

### 📊 Matriz de Gerações Pareadas (Lockstep DocGov ↔ docgov-engine)

| Geração | Versão Pareada | Foco Funcional Estratégico no Motor | Status |
| :--- | :--- | :--- | :--- |
| **Gerações 1–7.16** | `v1.0.x`–`v1.7.16` | Núcleo OpenXML/PDF/XLSX, Gen5 (Contratos/ARP/PAS), Gen6/6.5 (TIC, Direta, DEMO, Obras), Gen7.0 (Forense), Lei 2 Bimodal, Guard Duplo, `--dump-spec-dir` e Ondas 3–4 JURIS (`12/12` cortes Live-First) — ver [`docs/ROADMAP_ARCHIVE.md`](docs/ROADMAP_ARCHIVE.md) | `[CONCLUÍDO]` |
| **Geração 7.17** | `v1.7.17` | Buffer de Estabilização Onda 4 JURIS (`TCE-PR`, `TCE-SP`, `TCE-PA`, `TCE-MG`, `TCM-PA`, `TCU`, `STJ` + `canonical_id`/`Relator`) & Faxina Documental (`ROADMAP`/`README`) | `[CONCLUÍDO]` |
| **Geração 7.18** | `v1.7.18` | Hotfix Final Onda 4 JURIS (`P0.1`–`P2.6`: `TCE-PR`, `TCE-SP` acórdão PDF, `TCM-PA`, `STF`, `TCE-MG`) & Sinais Factuais Puros (`truncated_layers`, `decision_year`, `age_years`, `adverse_hits_count`) | `[CONCLUÍDO]` |
| **Geração 7.19** | `v1.7.19` *(buffer `v1.7.20` \| `Assert 38`)* | Fechamento Gen 7 (`16` tools MCP) — Travas Legais Binárias do Pregoeiro (Sessão & Habilitação) na Rota E: Art. 14/38, ME/EPP `R$ 4,8M` (Art. 4º §§ 1º–2º / LC 123), Balanço Art. 69 (`BigInt` + ECD/Junta), Subcontratação Art. 122 & `audit_coverage` em `state/` | `[PLANEJADO]` |
| **Geração 7.21** | `v1.7.21` *(`Assert 39`)* | Fechamento Gen 7 (`16` tools MCP) — Governança & Auditoria de Prova de Conceito (`PoC`) Dual-Mode: Edital (Órgão + Inteligência Competitiva/Defesa) & Fase Externa (`Roteiro_e_Laudo_Pericial_PoC.docx/.pdf`, travas TCU `POC_ALL_BIDDERS_BURDEN_BLOCK` e `POC_SUBJECTIVE_CRITERIA_BLOCK`) | `[PLANEJADO]` |
| **Geração 7.22 — Fecho `1.7.x`** | `v1.7.22` | Otimização de `cases/*/state/*.md` e visões Markdown dos conectores (`search_juris`, `fetch_juris`, `search_pncp`, `fetch_pncp` e auditoria) para redução de consumo de tokens via `read_file` | `[PLANEJADO]` |
| **Geração 8.0** | `v1.8.0` *(hotfix `1.8.1`–`1.8.2` \| `Assert 40`)* | Ciclo Contratual & **17ª Tool MCP** (`docgov_audit_contract_lifecycle`): Emissor Oficial de ACT (Art. 88, §§ 3º–4º), Livro-Razão PCA Cross-Caso (Art. 12, VII), Regime `SICX` (Art. 75, § 7º) & Encerramento/TRD | `[PLANEJADO]` |
| **Geração 8.3** | `v1.8.3` *(hotfix `1.8.4`–`1.8.5` \| `Assert 41`)* | Expansão da **17ª Tool MCP** — Mutabilidade Contratual Documental: Repactuação DEMO (Art. 135), Fato do Príncipe Tributário Objetivo (Art. 134) & Revisão/Reequilíbrio Híbrido (Art. 124, II, "d" / Art. 81, VI Lei 13.303) | `[PLANEJADO]` |
| **Geração 8.6** | `v1.8.6` *(hotfix `1.8.7`–`1.8.9` \| `Assert 42`)* | Reajuste em Sentido Estrito + Abertura Open-Data & **18ª Tool MCP** (`fetch_official_economic_indices`): Kernel Open-Data + `BACEN SGS/Olinda` & `IBGE SIDRA` (`IPCA`, `INPC`, `ICTI`, `IST`, `INCC`) plugados no motor `BigInt` | `[PLANEJADO]` |
| **Geração 9.0** | `v1.9.0` *(hotfix `1.9.1`–`1.9.2` \| `Assert 43`)* | Expansão Open Data & **19ª Tool MCP** (`fetch_supplier_integrity`): Certidão Consolidada TCU (*zero-key*) + APIs CGU (`CEIS`/`CNEP`/`CEPIM`) opcionais | `[PLANEJADO]` |
| **Geração 9.3** | `v1.9.3` *(hotfix `1.9.4`–`1.9.5` \| `Assert 44`)* | Expansão Open Data & **20ª Tool MCP** (`fetch_cnpj_profile`): Cascata resiliente `BrasilAPI -> MinhaReceita -> ReceitaWS` (QSA, abertura, endereço, CNAE, porte, situação cadastral) | `[PLANEJADO]` |
| **Geração 9.6** | `v1.9.6` *(hotfix `1.9.7`–`1.9.9` \| `Assert 45`)* | Expansão Open Data & **21ª Tool MCP** (`search_comprasgov_prices`): Catálogo `CATMAT/CATSER` flexível + Preços Homologados 12m (Compras.gov.br / PNCP + histórico multi-certame) | `[PLANEJADO]` |
| **Geração 10.0** | `v1.10.0` *(hotfix `1.10.1`–`1.10.2` \| `Assert 46`)* | Pilar Antifraude Dedicado (`ALERT-ONLY`) & **22ª Tool MCP** (`docgov_audit_antifraud_and_integrity`): Radar Antifraude v1 (`ATTENTION_SIGNAL`: Grafo QSA/contato, Art. 160 sucessora, alinhamento de propostas, "coelho", fusão Gen7.0 & `audit_coverage`) | `[PLANEJADO]` |
| **Geração 10.3** | `v1.10.3` *(hotfix `1.10.4+` \| `Assert 47`)* | Expansão da **22ª Tool MCP** — Radar Antifraude v2 (`ALERT-ONLY` — Auditoria / Controle Interno): grafo expandido opcional, sinais contábeis avançados, *screening* multi-certame (CADE/OCDE) & relatório `.docx/.pdf` | `[PLANEJADO]` |
| **Geração 11+** | `v1.11.x+` *(23ª Tool+ \| `Assert 48+`)* | Verticais Setoriais Profundas — iniciando por **Cloud FinOps & Licenciamento Enterprise de TIC** (`USN`, reservas plurianuais vs. sob demanda, travas *upfront*, *True-Up* e *egress fees*) | `[PLANEJADO]` |
| **Major** | `v2.0.0` | Breaking Changes Reais em contratos públicos ou arquitetura de ferramentas MCP | `[RESERVADO]` |

---

## 🔌 TRILHA CONTÍNUA DE CONECTORES JURISPRUDENCIAIS SOB DEMANDA (On-Demand Track — Patch `+0.0.1`)

> **Protocolo Operacional:** Homologação incremental seguindo o playbook em [`docs/JURIS_CONNECTOR_PLAYBOOK.md`](docs/JURIS_CONNECTOR_PLAYBOOK.md) (Live-First + Cache TTL 24h + Triagem Nativa).

| Nível / Onda | Tribunais / Cortes | Cobertura e Estratégia | Status |
| :--- | :--- | :--- | :--- |
| **1. Base Homologada (12/12)** | **Federais:** `TCU`, `STJ`, `STF`, `TST`, `AGU/CGU`<br>**Estaduais / DF:** `TCE-PA`, `TCE-CE`, `TCDF`, `TCE-SP`, `TCE-MG`, `TCE-PR`<br>**Municipal:** `TCM-PA` | Arquitetura Live-First + Cache TTL 24h + Triagem Nativa em 6 blocos (`tst_triage`, `agu_triage`, `tcu_triage`, `stf_triage`, `stj_triage`, `tc_triage`), coexistência por `sphere` (`STATE`/`MUNICIPAL`/`ALL`) e roteamento plug-and-play. | `[x] HOMOLOGADO` |
| **2. Tribunais Municipais (1/5)** | `[x] TCM-PA`<br>`[ ] TCM-SP`, `[ ] TCM-RIO`, `[ ] TCM-BA`, `[ ] TCM-GO` | **Alta Prioridade:** Coexistência por `sphere` e higiene anti-colisão com TCEs homônimos. | `[ ] PRIORIDADE 1` |
| **3. Grandes Cortes Estaduais (6 TCEs)** | `[ ] TCE-RJ`, `[ ] TCE-RS`, `[ ] TCE-PE`, `[ ] TCE-BA`, `[ ] TCE-SC`, `[ ] TCE-AM` | **Alta Prioridade:** Busca Live-First, extração estruturada e triagem nativa para os maiores tribunais estaduais restantes. | `[ ] PRIORIDADE 2` |
| **4. Demais 15 TCEs Estaduais** | `GO`, `ES`, `MT`, `MS`, `MA`, `RN`, `PB`, `AL`, `SE`, `PI`, `RO`, `AC`, `AP`, `RR`, `TO` | **Graceful Fallback Ativo:** Acionamento automático da camada federal com aviso amigável; homologáveis sob demanda via patch `+0.0.1`. | `[ ] SOB DEMANDA` |
| **5. Justiça Federal (`TRF-1` e `TRF-2..6`)** | `[ ] TRF-1` (Prioridade Complementar) · `[ ] TRF-2` a `TRF-6` (Sob Demanda) | **Opt-In (`defaultFederal: false`):** Acionamento explícito ou citação direta para contencioso federal de licitações e contratos. | `[ ] PRIORIDADE 3` |

---

## 🛠️ MARCOS PLANEJADOS (DETALHAMENTO)

### MARCO 10.2 — `v1.7.19` (Geração 7.19 — Travas Legais Binárias do Pregoeiro em Sessão & Habilitação — 16 Tools MCP Mantidas) *(Buffer pós-Pregoeiro: `v1.7.20` | `Assert 38`)*
- [ ] **10.2.1. Integração Determinística à Rota E (`docgov_evaluate_bidding_proposals` e `docgov_audit_direct_contracting`):**
  - **Impedimentos Objetivos (Art. 14 Lei 14.133/2021 & Art. 38 Lei 13.303/2016):** Sanção vigente no CNPJ ou sócio majoritário, autoria de projeto (básico/executivo/TR) e vínculo funcional impeditivo.
  - **Travas Aritméticas ME/EPP (Art. 4º, §§ 1º–2º Lei 14.133/2021 & LC 123/2006):** Bloqueio quando valor estimado do lote ou soma de contratos declarados no ano-calendário exceder `R$ 4.800.000,00`.
  - **Consistência do Balanço Patrimonial (Art. 69 Lei 14.133/2021):** Equação fundamental em `BigInt` (`Ativo == Passivo + Patrimônio Líquido`) e autenticação documental (`ECD` ou Junta Comercial sem falso positivo tributário).
  - **Subcontratação Ilícita (Art. 122) & `audit_coverage` em `state/`:** Bloqueio sobre parcela principal habilitatória, impedimento do subcontratado (Art. 122, § 3º) e relatório em disco preservando MCP `< 900B`.

### MARCO 10.3 — `v1.7.21` (Geração 7.21 — Governança & Auditoria de Prova de Conceito `PoC` Dual-Mode — 16 Tools MCP Mantidas) *(`Assert 39`)*
- [ ] **10.3.1. `PoC` Dual-Mode (Análise de Edital + Fase Externa):** Visão do Órgão e Inteligência Competitiva/Defesa no edital; seleção exclusiva do 1º colocado provisório na fase externa com `Roteiro_e_Laudo_Pericial_PoC.docx/.pdf`; travas TCU `[POC_ALL_BIDDERS_BURDEN_BLOCK]` e `[POC_SUBJECTIVE_CRITERIA_BLOCK]`.

### MARCO 10.4 — `v1.7.22` (Geração 7.22 — Fecho `1.7.x`: Otimização de `cases/*/state/*.md` & Visões Markdown *(reavaliável pós-uso real)*)
- [ ] **10.4.1.** Enxugamento estrutural dos artefatos em `cases/*/state/*.md` (visões de `search_juris`, `fetch_juris`, `search_pncp`, `fetch_pncp` e auditoria) para reduzir tokens em leituras `read_file` sem perda de rastreabilidade.

### SÉRIE `v1.8.x` (GERAÇÃO 8 — Ciclo Contratual Completo & Ponte Open-Data, desacoplada de fraude)
- [ ] **11.1 (`v1.8.0` | `1.8.1`–`1.8.2` | `Assert 40`) — 17ª Tool `docgov_audit_contract_lifecycle`:** Emissor Oficial de ACT (Art. 88 §§ 3º–4º, `[ACT_ISSUANCE_UNEXECUTED_BALANCE_BLOCK]`), Livro-Razão PCA Cross-Caso (Art. 12, VII), Regime `SICX` (Art. 75, § 7º, `[SICX_COMPLEX_OR_CUSTOM_OBJECT_MISUSE_BLOCK]`) e Encerramento/TRD.
- [ ] **11.2 (`v1.8.3` | `1.8.4`–`1.8.5` | `Assert 41`) — Mutabilidade Contratual Documental:** Repactuação DEMO (`BigInt`, Art. 135), Fato do Príncipe Tributário Objetivo (`ISS`/`PIS`/`COFINS`/`CPRB`, Art. 134) e Revisão/Reequilíbrio Híbrido (mérito cognitivo Tier 2 Pro; travas objetivas de Matriz de Riscos, delta de `NF-e` e vedação de majoração oportunista de margem no motor).
- [ ] **11.3 (`v1.8.6` | `1.8.7`–`1.8.9` | `Assert 42`) — Reajuste & 18ª Tool `fetch_official_economic_indices`:** `Shared Open-Data Kernel` (`src/tools/open_data/`), coleta ao vivo `BACEN SGS/Olinda` & `IBGE SIDRA` (`IPCA`, `INPC`, `ICTI`, `IST`, `INCC`) com cache TTL e números-índice plugados no motor `BigInt` de Reajuste (interregno 12 meses).

### SÉRIE `v1.9.x` (GERAÇÃO 9 — Expansão Open Data & Conectores Governamentais)
> **Padrão:** Live API Primary + Cache Dual (`state/open_data/`), suíte hermética offline e validação real `test:live --connector=<ID>`. Credencial CGU não-bloqueante (`[INTEGRITY_PARTIAL_COVERAGE_NO_CGU_KEY_WARNING]`). Sem scraping de certidões ou Diários Oficiais.
- [ ] **12.1 (`v1.9.0` | `1.9.1`–`1.9.2` | `Assert 43`) — 19ª Tool `fetch_supplier_integrity` (`--check-integrity`):** Certidão Consolidada TCU (*zero-key*) + APIs CGU opcionais (`CEIS`/`CNEP`/`CEPIM`).
- [ ] **12.2 (`v1.9.3` | `1.9.4`–`1.9.5` | `Assert 44`) — 20ª Tool `fetch_cnpj_profile` (`--fetch-cnpj`):** Cascata `BrasilAPI -> MinhaReceita -> ReceitaWS` (QSA, abertura, endereço/CEP, CNAE, porte, situação cadastral).
- [ ] **12.3 (`v1.9.6` | `1.9.7`–`1.9.9` | `Assert 45`) — 21ª Tool `search_comprasgov_prices` (`--search-comprasgov`):** Catálogo `CATMAT/CATSER` flexível (`WARNING`, Top-3 PDM/CATMAT/CATSER) + série histórica 12m integrada à cesta `IN SEGES 65/2021`.

### SÉRIE `v1.10.x` (GERAÇÃO 10 — Pilar Antifraude Dedicado `ALERT-ONLY`)
> **Diretriz:** Zero `REJECTED` automático; exclusivamente `ATTENTION_SIGNAL` para diligência humana/cognitiva.
- [ ] **13.1 (`v1.10.0` | `1.10.1`–`1.10.2` | `Assert 46`) — 22ª Tool `docgov_audit_antifraud_and_integrity` (`audit-antifraud`):** Grafo QSA/contato, Art. 160 sucessora (`TCU/CEIS/CNEP`), padrões de propostas, "coelho", fusão Gen7.0 e `audit_coverage`.
- [ ] **13.2 (`v1.10.3` | `1.10.4+` | `Assert 47`) — Radar Antifraude v2 (Auditoria/Controle Interno):** Grafo expandido opcional, sinais contábeis avançados, *screening* multi-certame (CADE/OCDE) e `Relatorio_Sinais_Integridade_e_Antifraude.docx/.pdf`.

### SÉRIE `v1.11.x+` (GERAÇÃO 11+ — Verticais Setoriais Profundas)
- [ ] **14.1 (`v1.11.x+` | 23ª Tool+ | `Assert 48+`):** Vertical inicial **Cloud FinOps & Licenciamento Enterprise de TIC** (`USN`, reservas plurianuais vs. sob demanda, travas *upfront*, *True-Up* e *egress fees*).

---

## 🎯 VISÃO DE LONGO PRAZO / `v2.0.0`: Major Release Condicional (Breaking Changes Reais)
- Reservado estritamente para **Breaking Changes** reais na API pública ou no protocolo MCP, mantendo até lá evolução incremental aditiva na série `v1.x`.

## 🛡️ Estatuto de Governança para Agentes IA
Todo desenvolvimento rege-se estritamente pelas **9 Leis Invioláveis de Engenharia** consolidadas em [`AGENTS.md`](AGENTS.md).
