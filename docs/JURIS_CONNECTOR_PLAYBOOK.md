# Playbook Operacional: Conectores Jurisdicionais (Trilha B & On-Demand Track)

Protocolo canônico para evoluir conectores existentes (Trilha B — Ondas 3 e 4) ou adicionar novos tribunais no `docgov-engine` sob a arquitetura **Live-First + Cache TTL 24h + Triagem Nativa** consolidada a partir da `v1.7.6`–`v1.7.12`.

---

## 1. Princípios Arquiteturais e Versionamento
- **Zero Catálogos Congelados:** Desde a `v1.7.6`, catálogos normativos estáticos e auto-triggers por palavras-chave foram extintos. Toda consulta opera em ciclo **Live-First -> Grava Cache TTL 24h (`juris_ttl_cache.ts`) -> `CACHE_TTL_FALLBACK` / `CIRCUIT_OPEN_FALLBACK` -> `LIVE_FAILED`**.
- **Triagem Nativa Estruturada:** Classificações hierárquicas por espécie/órgão julgador reutilizam helpers puros (0 I/O) em `src/tools/juris/precedent_triage_core.ts`, sem mutar queries do usuário nem fabricar precedentes.
- **Conformidade com `AGENTS.md`:** Lei 2 Bimodal (`INLINE <= 8192 B` / `POINTER <= 1024 B` com margem `<= 880 B` preservando `SEARCH_JURIS_POINTER_HINT = "Chamar read_file em artifact_path."`), Lei 5 (neutralidade institucional), Lei 8 (micro-commits atômicos) e Lei 9 (Guard Duplo `<= 500L | <= 43 KB`).

---

## 2. Fase 1: Planejamento e Sondagem Real (`/plan` — Zero Edições)

### 2.1. Leitura Seletiva Obrigatória
1. `src/tools/juris/providers/base_provider.ts` (`BaseJurisdictionProvider` — *Template Method*, timeout com `retries: 0`, Circuit Breaker 30s, ciclo TTL 24h e válvula `force_live`);
2. `src/tools/juris/providers/juris_ttl_cache.ts` e `src/tools/juris/precedent_triage_core.ts` (cache universal 24h via `fs_safe_io.ts` e núcleo puro de triagem);
3. `src/tools/juris/providers/tcu_provider.ts` e `src/tools/juris/providers/agu_provider.ts` (referências canônicas pós-`v1.7.8` de coleta live multi-espécie e triagem nativa);
4. `src/tools/juris/provider_registry.ts` e `src/tools/juris/types.ts` (`JurisSourceMode`, `CourtDiagnostic`, `SearchJurisOptions`);
5. `test/juris/state_courts.test.ts` (ou sub-arquivo modular `<= 500L` por domínio) e versão em `package.json` + `src/constants/meta.ts`.

### 2.2. Sondagem Real no Terminal
Inspecione via terminal (`curl -i -s -L --max-time 10 ...` ou fetch Bun) os endpoints oficiais da corte:
- Mapeie método (`GET`/`POST`), `Content-Type` (`application/json`, `text/html`, PDF), parâmetros de busca, paginação e URL de inteiro teor;
- Registre eventuais bloqueios de WAF, SSL ou rate-limit e documente o contrato de mock (`DOCGOV_JURIS_<CORTE>_URL`) e `liveSmokeQuery` real.

### 2.3. Coexistência Estadual vs. Municipal (`TCE-<UF>` vs. `TCM-<UF>`)
Para cortes municipais que compartilham a sigla da UF com o TCE estadual:
1. O provedor declara `tier: "MUNICIPAL"` e a sigla `uf` de 2 letras;
2. `uf: "<UF>"` sem `courts`/`sphere` mantém default `"STATE"` (`TCE-<UF>`) por retrocompatibilidade;
3. `sphere: "MUNICIPAL"` seleciona o `TCM-<UF>`, `sphere: "ALL"` executa fan-out controlado (`TCE` + `TCM`), e `courts: ["TCM-<UF>"]` ou `uf: "TCM-<UF>"` roteiam diretamente;
4. `supported_ufs` permanece deduplicado por sigla de 2 letras; `detectCourtFromRef` reconhece prefixos `TCM-<UF>`/`TCM<UF>` sem colidir com `TCE-<UF>` nem vazar para `getDefaultFederalProviders()`.

---

## 3. Fase 2: Execução em 4 Micro-Commits Atômicos

### MC-1 — Normalizador de IDs & Triagem Pura (quando aplicável)
- Quando a corte exigir normalização de referências ou triagem nativa em baldes, crie submódulos puros (`<= 500L`, 0 I/O) reutilizando `src/tools/juris/precedent_triage_core.ts` (ex.: normalização pura de IDs como em `tce_sp_catalog.ts` / `tcm_pa_catalog.ts`, sem repertório congelado).
- Commit: `feat(juris): add <corte> pure id normalizer and native triage`

### MC-2 — Provider `BaseJurisdictionProvider` & Registry
- Implemente `src/tools/juris/providers/<corte>_provider.ts` (`<= 500L`) estendendo `BaseJurisdictionProvider`:
  - Implemente `getDefaultBaseUrl()`, `executeLiveSearch(query, limit, ctx)` e `executeLiveFetch(idOrRef, ctx)`;
  - Configure `mockEnvKeys`, `baseUrlEnvKeys`, `mockFetchStyle`, `notFoundStyle`, `idPatterns` e `liveSmokeQuery`;
  - Respeite rigorosamente `JurisSourceMode` (`LIVE | CACHE_TTL_FALLBACK | CIRCUIT_OPEN_FALLBACK | LIVE_FAILED`) e a válvula `force_live` / `--force-live` (sem nunca inventar campos ou datas ausentes);
  - Registre ou atualize o provedor em `src/tools/juris/provider_registry.ts` e valide o teto `INLINE <= 8192 B` / `POINTER <= 880 B` (`SEARCH_JURIS_POINTER_HINT`).
- Commit: `feat(juris): implement <corte> live-first provider with ttl cache and triage`

### MC-3 — Testes Modulares, Sonda Live & Guard Duplo
- Atualize `tests_live/juris_api.live.ts` (`getCanonicalFallbackId("<CORTE>")` com um precedente oficial real verificado na fonte) para a Sonda 2 (`fetch_juris`);
- Adicione cobertura modular (`<= 500L` em `test/juris/`) validando:
  - Roteamento (`uf`, `courts`, `sphere`), normalização de IDs, triagem nativa e fatiamento anatômico em `state/juris_<shortname>/inteiro_teor_anatomico.md`;
  - **Resiliência & Anti-Alucinação:**
    - Busca live bem-sucedida popula cache TTL 24h (`LIVE`);
    - `HTTP 503` com cache TTL `< 24h` e `!force_live` → `CACHE_TTL_FALLBACK` (`cache_hit: true`, `live_degraded`);
    - `HTTP 503` sem cache válido ou com `force_live: true` → `LIVE_FAILED` explícito (`[LIVE_UNAVAILABLE]`);
    - `HTTP 404` / ID inexistente → `[ANTI_HALLUCINATION_BLOCK]` sem gravar artefato espúrio;
    - Envelope `INLINE <= 8192 B` e `POINTER <= 880 B` preservando `read_file` + `artifact_path`.
- Execute os testes do domínio e `bun run check:lines` (`FAIL=0 | WARN=0`).
- Commit: `test(juris): add <corte> live-first, ttl cache and pointer envelope coverage`

### MC-4 — Bump de Versão, Self-Discovery & Release CI
- Atualize a versão SemVer exclusivamente em `package.json` (`version`) e `src/constants/meta.ts` (`VERSION`);
- Sincronize `docs/especificacao_motor.md` (`bun run dump:spec`), valide a exportação modular (`--dump-spec-dir`), e atualize `CHANGELOG.md`, `ROADMAP.md`, `README.md`, `docs/ARCHITECTURE_AND_MODULES.md` e `docs/CAPABILITIES_EVOLUTION_HISTORY.md`;
- Execute `bun run test`, `bun run check:lines`, `bun run smoke:real` e `bun run test:live:juris -- --court=<ID>`;
- Commit (`docs(release): bump vX.Y.Z, sync specs and update changelog`), crie tag anotada `vX.Y.Z` e publique explicitamente (`git push origin main` e `git push origin refs/tags/vX.Y.Z`);
- Monitore a CI via `gh run watch` (sem upload manual) e audite obrigatoriamente título, corpo e assets com `gh release view vX.Y.Z`, ajustando metadados via `gh release edit vX.Y.Z --title "..." --notes-file ...` apenas se necessário (Lei 7).

---

## 4. Fila Estratégica — Trilha B (Ondas 3–4) & On-Demand Track

| Prioridade | Onda / Versão Alvo | Cortes | Estratégia & Status |
| :--- | :--- | :--- | :--- |
| **Base Padrão-Ouro** | **Trilha B · Etapas Concluídas (`v1.7.3` / `v1.7.6` / `v1.7.8`)** | `TST`, `AGU`, `TCU` | **Live-First + TTL 24h + Triagem Nativa concluídos** |
| **Onda 3 — Concluída (`v1.7.14`)** | **Trilha B · Onda 3 (`v1.7.14`)** | `STF`, `STJ`, `TCE-CE`, `TCDF` | **Concluído:** Live-First (`STF` multi-base ES, `TCE-CE`, `TCDF` + PDF `e-TCDF`), `STJ` SQLite/FTS5 + CKAN (`--sync-stj` + P1 + Sniper Mode) e triagem nativa (`stf_triage`, `stj_triage`, `tc_triage`) + `TCDF` cumulativo (`uf: "DF"`, `sphere: "MUNICIPAL"`) |
| **Seguinte — Onda 4** | **Trilha B · Onda 4 (`v1.7.15`)** | `TCE-PA`, `TCM-PA`, `TCE-SP`, `TCE-MG`, `TCE-PR` | **Planejado:** reescrita Live-First + triagem nativa |
| **On-Demand 1** | **Tribunais Municipais Restantes** | `TCM-SP`, `TCM-RIO`, `TCM-BA`, `TCM-GO` | **Sob Demanda** (`sphere: "MUNICIPAL"` + TTL 24h) |
| **On-Demand 2** | **Grandes TCEs & Demais 15 TCEs** | `TCE-RJ`, `TCE-RS`, `TCE-PE`, `TCE-BA`, `TCE-SC`, `TCE-AM` + demais 15 UFs | **Sob Demanda** (Graceful Fallback ativo na camada federal) |
