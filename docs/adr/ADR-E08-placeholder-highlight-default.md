# ADR-E08 — Destaque Padrão de Placeholders (`highlightPlaceholders: true`)

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Placeholders residuais (`[A DEFINIR...]`, `[INSERIR...]`) ou trechos destacados (`==texto==`) passavam despercebidos em minutas finais enviadas à revisão jurídica ou publicação.
- **Decisão:** Ativar `highlightPlaceholders: true` por padrão em `fill_docx_template`, aplicando `<w:highlight w:val="..."/>` em estrita conformidade com `CT_RPr` (16 cores oficiais do Word, fallback `yellow`) e removendo backticks externos.
- **Invariante Protegida:** Campos pendentes de preenchimento ficam visualmente evidentes na revisão humana e validáveis em esquema OOXML.
- **Onde Vive (`src` + `test`):** `src/tools/openxml/`, `src/mcp/spec/docx.ts`, `test/docs/fill_template_inspect_and_pdf.test.ts`.
- **Critério de Revogação:** O chamador já pode desabilitar explicitamente por invocação (`highlightPlaceholders: false`); alterar o default exige deliberação explícita de governança.
