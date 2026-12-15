# 📜 Arquivo Histórico do Roadmap — `docgov-engine` (`v1.0.0` a `v1.7.16`)

> **Propósito:** Preserva o registro histórico detalhado das gerações e marcos **concluídos** de `v1.0.0` até `v1.7.16`, mantendo o [`ROADMAP.md`](../ROADMAP.md) enxuto para consulta ativa. Para o registro completo por versão, consulte também o [`CHANGELOG.md`](../CHANGELOG.md).

---

## 📊 Matriz Histórica de Gerações Concluídas (`v1.1.x`–`v1.7.16`)

| Geração | Versão Pareada | Foco Funcional Consolidado no Motor | Status |
| :--- | :--- | :--- | :--- |
| **Geração 1** | `v1.1.x` | Auditoria Matemática de Planilhas (`Z10`/`Z12`), Diff Estrutural e Resiliência Multi-Arquivo | `[CONCLUÍDO]` |
| **Geração 2** | `v1.2.x` | Segurança Supply-Chain, Ingestão de `.xlsx`/`.csv`, Tabelas Multi-Página e OCR Headless | `[CONCLUÍDO]` |
| **Geração 3** | `v1.3.x` | Diff Semântico Granular, Evolução de Cláusulas e Nota Técnica Comparativa Padronizada | `[CONCLUÍDO]` |
| **Geração 4** | `v1.4.x` | Motor Determinístico Sob Demanda de Pesquisa, Validação e Fatiamento Anatômico de Jurisprudência (11 Cortes até `v1.4.6`) | `[CONCLUÍDO]` |
| **Geração 5** | `v1.5.0` | Fiscalização Contratual, Aditivos 25%/50%, Atas de Registro de Preços (ARP), Batimento Tripartite/Quadripartite e Reajustes | `[CONCLUÍDO]` |
| **Geração 5.5** | `v1.5.5` | Processo Administrativo Sancionador (PAS), Glosa por ANS/IMR vs. Multa, Garantias e Cesta de Preços (`CV <= 25%`) | `[CONCLUÍDO]` |
| **Geração 5.6** | `v1.5.6` | Adequação Federativa do PAS (Estadual/Municipal/Estatal) e Calibragem Jurisprudencial da Dosimetria (LINDB Art. 22) | `[CONCLUÍDO]` |
| **Geração 6** | `v1.6.0` / `v1.6.4` | Seleção do Fornecedor 360º em TIC & Contratação Direta (`unpdf@2.1+`, Perícia Dual, Conluio, Inexequibilidade `75%/85%`, Fase Recursal Art. 165) | `[CONCLUÍDO]` |
| **Geração 6.5** | `v1.6.5` / `v1.6.6` / `v1.6.7` | Regime DEMO (`docgov_audit_demo_regime`) & Obras e Serviços de Engenharia (`docgov_audit_engineering_works`) | `[CONCLUÍDO]` |
| **Geração 7.0** | `v1.7.0` / `v1.7.1` / `v1.7.2` | Perícia `PKCS#7/PAdES` & `/ByteRange`, NF-e 44 Dígitos, `w:rsid`, `.xlsx`, `smoke:real`, Triagem TST e Lei 9 | `[CONCLUÍDO]` |
| **Geração 7.3–7.5** | `v1.7.3`–`v1.7.5` | Acumulação JURIS com lock, Neutralidade Estrita, `ENG-10` + `fs_safe_io.ts` e Lei 2 Bimodal (`INLINE`/`POINTER`/`SUMMARY`) | `[CONCLUÍDO]` |
| **Geração 7.6–7.8** | `v1.7.6`–`v1.7.8` | Corte Limpo Global JURIS (TTL 24h), Auto-Highlight + `word/comments.xml`, Poda `tools/list`, AGU Relacional & TCU Súmulas | `[CONCLUÍDO]` |
| **Geração 7.9–7.13** | `v1.7.9`–`v1.7.13` | Guard Duplo (`<= 500L \| <= 43 KB`), Fatiamento Modular, `--dump-spec-dir`, Fix `POINTER` Hint e Higiene Handshake MCP | `[CONCLUÍDO]` |
| **Geração 7.14–7.16** | `v1.7.14`–`v1.7.16` | Trilha B Ondas 3 & 4 (`12/12` Cortes Live-First + 6 Blocos de Triagem Nativa, STJ SQLite/FTS5, Buffer `v1.7.15`) | `[CONCLUÍDO]` |

---

## ✅ STATUS BASE CONSOLIDADO E HOMOLOGADO (`v1.0.0` a `v1.5.6`)

- [x] **`v1.0.0` (Clean Cut Standalone):** Arquitetura desacoplada, MCP stdio, cartografia por coordenadas, Radar Z1..Z14 e compilação OpenXML.
- [x] **Marco 4 — `v1.1.0`:** Auditoria aritmética de planilhas em centavos (`Z10`/`Z12`), `ROUNDING_WARNING` vs. `MATH_ERROR` e diff estrutural baseado no `toc_map`.
- [x] **Marco 5 — `v1.2.0`:** Auto-updater seguro com SHA-256, engenharia tabular multi-página, ingestão `.xlsx`/`.csv` e OCR headless.
- [x] **Marco 6 — `v1.3.0` a `v1.3.11`:** Diff semântico token-level, Nota Técnica Comparativa, guardrails `ENG-10`, PNCP (`fetch_pncp`/`search_pncp`), tabelas `<w:tbl>` e Lei 9 ($\le 500$ linhas).
- [x] **Marco 7 — `v1.4.0` a `v1.4.6`:** Motor de jurisprudência (`search_juris`/`fetch_juris`), `Statutory Bridge`, ranking `0..100`, fatiamento anatômico em 10 camadas e homologação de 11 Cortes Oficiais.
- [x] **Marco 8 — `v1.5.0`:** Fiscalização contratual (`docgov_audit_contract_execution`), limites 25%/50%, batimento quadripartite e governança de ARP (`docgov_govern_arp`).
- [x] **Marco 8.5 — `v1.5.5`:** PAS com dosimetria graduada, segregação ANS/IMR vs. multa, Seguro-Garantia e cesta de preços IN SEGES 65/2021 (`CV <= 25%`).
- [x] **Marco 8.6 — `v1.5.6`:** Adequação Federativa do PAS (TCU/TCDF/TCE/TCM, Lei 13.303/2016) e calibragem jurisprudencial (LINDB Art. 22).

---

## ✅ MARCO 9 & 9.5 — `v1.6.0` / `v1.6.7` (Geração 6 & 6.5 — CONCLUÍDO)

- [x] **9.1–9.6 (`v1.6.0`–`v1.6.4`):** Seleção do Fornecedor 360º em TIC (`UST`/`HST`/`PF`/`SQUADs`), Súmulas TCU 262/263/269, Perícia de ACT em 7 vetores, Contratação Direta (`Inexigibilidade`/`Dispensa`/Oportunidade Estatal), Ponte Multimodal `unpdf@2.1+`, Perícia Forense Dual `PDF/DOCX`, Conluio, Inexequibilidade `< 75%` / Garantia Adicional `75%..85%`, Jogo de Planilha e Fase Recursal Art. 165.
- [x] **9.5.1–9.5.2 (`v1.6.5`–`v1.6.7`):** Regime DEMO (Módulos 1–6 em centavos, Anexo VI-B, Dec. 12.174/2024, Conta Vinculada vs. Fato Gerador via `docgov_audit_demo_regime`) e Obras de Engenharia (BDI Acórdão TCU 2.622/2013, Súmulas 253/254, CPRB Lei 14.973/2024, Curva ABC `SINAPI`/`SICRO`, *Front-Loading* via `docgov_audit_engineering_works`).

---

## ✅ SÉRIE `v1.7.0`–`v1.7.16` (Geração 7: Marcos 10.1 a 10.1D — CONCLUÍDO)

- [x] **Marco 10.1 (`v1.7.0` / `v1.7.1` / `v1.7.2`):** Perícia `ASN.1/DER/BER` `PKCS#7/PAdES` + `/ByteRange`, Validador NF-e 44 dígitos, clones `w:rsid`, `forensic_meta` `.xlsx`, `smoke:real`, `BaseJurisdictionProvider` e Triagem A/B TST (4 baldes).
- [x] **Marco 10.1B (`v1.7.3` / `v1.7.4`):** Acumulação com lockfile (`juris_search_store.ts`), neutralidade estrita (`NEUTRAL`/`AUTO`), cache TTL TST, migração do inteiro teor para `state/`, `fs_safe_io.ts`, blindagem `ENG-10` e escopos efêmeros (`ephemeral_scope.ts`).
- [x] **Marco 10.1C (`v1.7.5`):** Lei 2 Bimodal (`INLINE <= 8192 B` / `POINTER <= 1024 B` / `SUMMARY <= 1024 B`), *write-behind* com `flushPendingWrites()` e paridade CLI/MCP.
- [x] **Marco 10.1D.0–10.1D.1 (`v1.7.6`–`v1.7.8`):** Corte Limpo Global JURIS (`juris_ttl_cache.ts`), expurgo de catálogos congelados, Auto-Highlight + `word/comments.xml`, poda `tools/list`, AGU Relacional (`client_sphere`/`client_regime`, 4 espécies live) e TCU `/sumula/documento` live (5 baldes).
- [x] **Marco 10.1D.2–10.1D.3C (`v1.7.9`–`v1.7.13`):** Fatiamento modular de `src/mcp/spec/` e `src/constants/`, Guard Duplo (`<= 500L | <= 43 KB`, allowlist zerada), `--dump-spec-dir` (7 arquivos), fix `SEARCH_JURIS_POINTER_HINT` e poda `DOCX_ENGINE_INSTRUCTIONS` (`<= 4 KB`).
- [x] **Marco 10.1D.4–10.1D.5 (`v1.7.14`–`v1.7.16`):** Ondas 3 & 4 JURIS (`12/12` cortes Live-First + 6 blocos de triagem nativa): `STF` multi-base ES, `TCE-CE`, `TCDF` (+ PDF `e-TCDF` + roteamento distrital cumulativo), `STJ` SQLite/FTS5 + CKAN + Modo Sniper, Buffer `v1.7.15` (`--court`, `[JURIS_ID_COURT_UNRESOLVED]`, `juris_search_renderer.ts`), e Onda 4 (`TCE-PR`, `TCM-PA`, `TCE-SP`, `TCE-PA`, `TCE-MG`).
