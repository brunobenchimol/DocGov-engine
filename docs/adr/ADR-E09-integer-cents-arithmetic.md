# ADR-E09 — Aritmética em Centavos Inteiros (`number` + `Math.round`)

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Cálculos monetários em ponto flutuante IEEE 754 introduzem erros de arredondamento em auditorias orçamentárias, DEMO e engenharia; referências documentais antigas mencionavam incorretamente `BigInt`, que não é usado pelo runtime.
- **Decisão:** Representar valores monetários em **centavos inteiros** e percentuais em ***basis points*** usando exclusivamente `number` + `Math.round`, garantindo precisão exata na faixa segura `Number.MAX_SAFE_INTEGER` e serialização JSON nativa sem wrappers.
- **Invariante Protegida:** Classificação determinística `MATH_ERROR` (`> 2` centavos) vs. `ROUNDING_WARNING` (`<= 2` centavos) e zero perda de precisão em somatórios e BDI.
- **Onde Vive (`src` + `test`):** `src/core/budget_auditor.ts`, `src/demo_costs/`, `src/engineering/`, `test/docs/budget_auditor.test.ts`, `test/audit/demo_regime.test.ts`, `test/audit/engineering_works.test.ts`.
- **Critério de Revogação:** Apenas caso surja necessidade comprovada de valores acima de `R$ 90 trilhões` (`Number.MAX_SAFE_INTEGER / 100`), com migração explícita e camada de serialização dedicada.
