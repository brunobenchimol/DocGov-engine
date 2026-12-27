import { describe, expect, test } from "bun:test";
import {
  VISUAL_AUDIT_MAX_BYTES,
  splitAuditViewIfNeeded,
} from "../../src/tools/inspect/audit_view_split.ts";

describe("v2.0.7 — Split Panorâmico 273+ Páginas (<= 18.432 B), MD:L e Proteção Forense", () => {
  test("cobre 100% de PAG_001..PAG_273, preserva offset_zero em MD:L e mantém Blocos Forenses intactos", () => {
    const totalPages = 273;
    const outlineLines: string[] = [];
    const bodyPages: string[] = [];
    let globalLine = 0;

    for (let p = 1; p <= totalPages; p++) {
      const pPad = String(p).padStart(3, "0");
      const pageLines: string[] = [];
      for (let k = 1; k <= 3; k++) {
        globalLine++;
        const coord = `[PAG_${pPad} | L${String(globalLine).padStart(4, "0")}]`;
        if (k === 1 && (p === 1 || p === 137 || p === 273 || p % 5 === 0)) {
          outlineLines.push(`- **${coord}** CAPÍTULO ${p} - SEÇÃO ESTRUTURAL DO EDITAL`);
        }
        pageLines.push(`- ${coord} Texto técnico pericial da página ${p} linha ${k} para ORGAO_CONTRATANTE.`);
      }
      bodyPages.push(`### Página ${pPad}\n${pageLines.join("\n")}`);
    }

    const rawAuditMd = [
      "# Mapa Estrutural: edital_273p.pdf",
      "> Total de páginas: 273",
      "",
      "## 🔍 Resumo Forense de Metadados (`forensic_meta`)",
      "- **Software Criador:** LibreOffice",
      "- **Anomalias:** Nenhuma",
      "",
      "## ⚠️ ALERTAS DE INTEGRIDADE PÓS-COMPILAÇÃO",
      "- Nenhum alerta crítico pendente.",
      "",
      "## Bloco 1: Mapa Cartográfico Estrutural",
      "",
      "### 1.1. Esqueleto de Títulos e Fronteiras (`outline_headings`)",
      ...outlineLines,
      "",
      "### 1.2. Densidade Técnica e Tabelas de Itens (`page_signals`)",
      "- **PAG_004–PAG_011** [ORCAMENTO_ITENS] — Termos: R$, Valor Unitário, Valor Total",
      "",
      "---",
      "",
      "## Bloco 2: Conteúdo Integral Paginado",
      "",
      ...bodyPages,
      "",
    ].join("\n");

    const res = splitAuditViewIfNeeded({
      auditViewPath: "state/mapa_estrutural_edital_273p.md",
      stem: "edital_273p",
      auditMd: rawAuditMd,
    });

    expect(res.split).toBe(true);
    expect(Buffer.byteLength(res.auditMd, "utf8")).toBeLessThanOrEqual(VISUAL_AUDIT_MAX_BYTES);

    // Cabeçalhos obrigatórios preservados e sem Bloco 1.3
    expect(res.auditMd).toContain("## Bloco 1: Mapa Cartográfico Estrutural");
    expect(res.auditMd).toContain("## Bloco 2: Conteúdo Integral Paginado");
    expect(res.auditMd).not.toContain("### 1.3. Radar Léxico das 14 Zonas de Impugnação");
    expect(res.fullContentMd).toContain("## 📑 Índice de Linhas (Conteúdo Integral)");

    // Ajuste #5: seções forenses nunca truncadas
    expect(res.auditMd).toContain("## 🔍 Resumo Forense de Metadados (`forensic_meta`)");
    expect(res.auditMd).toContain("## ⚠️ ALERTAS DE INTEGRIDADE PÓS-COMPILAÇÃO");

    // Sem slice(0, 60) e sem wrapper "## Bloco 2: Conteúdo Integral Paginado" no índice
    expect(res.sectionIndex!.length).toBe(273);
    expect(res.sectionIndex![0].label).toBe("Página 001");
    expect(res.sectionIndex![272].label).toBe("Página 273");

    // Cobertura panorâmica até a última página no mapa_estrutural
    expect(res.auditMd).toMatch(/(?:PAG_001|P001)/);
    expect(res.auditMd).toMatch(/(?:PAG_137|P137)/);
    expect(res.auditMd).toMatch(/(?:PAG_273|P273)/);

    // Prova offset_zero em conteudo_integral para início, meio e última página
    const fullLines = res.fullContentMd!.split("\n");
    for (const idx of [0, 136, 272]) {
      const entry = res.sectionIndex![idx];
      const lineAt = fullLines[entry.startLine - 1];
      expect(lineAt).toMatch(/^#{2,3}\s+/);
      expect(lineAt).toContain(entry.label);
    }

    // Prova offset_zero das anotações MD:L<n> no Bloco 1.1 (início, meio e fim)
    const mdLineMatches = Array.from(
      res.auditMd.matchAll(/^- \*\*(\[PAG_\d+ \| L\d+\])\*\* \(`MD:L(\d+)`\)/gm)
    );
    expect(mdLineMatches.length).toBeGreaterThanOrEqual(3);
    for (const m of mdLineMatches) {
      const coord = m[1];
      const mdLine = Number.parseInt(m[2], 10);
      expect(fullLines[mdLine - 1]).toContain(coord);
    }
  });

  test("prioridade estratificada preserva 100% dos macro-títulos Tier 1, reordena cronologicamente e não desperdiça > 3 KB", () => {
    const totalPages = 273;
    const outlineLines: string[] = [];
    const bodyPages: string[] = [];
    let globalLine = 0;

    const macroByPage = new Map<number, string>([
      [1, "EDITAL DE PREGÃO ELETRÔNICO Nº 01/2026"],
      [50, "10 HABILITAÇÃO"],
      [110, "CLÁUSULA 1ª"],
      [200, "ANEXO I - TERMO DE REFERÊNCIA"],
      [273, "MINUTA DE CONTRATO"],
    ]);

    for (let p = 1; p <= totalPages; p++) {
      const pPad = String(p).padStart(3, "0");
      globalLine++;
      const coord = `[PAG_${pPad} | L${String(globalLine).padStart(4, "0")}]`;
      const macro = macroByPage.get(p);
      if (macro) {
        outlineLines.push(`- **${coord}** ${macro}`);
      } else {
        outlineLines.push(`- **${coord}** ${p}.1. Submódulo Operacional Detalhado Número ${p}`);
      }
      bodyPages.push(`### Página ${pPad}\n- ${coord} Conteúdo integral da página ${p}.`);
    }

    const rawAuditMd = [
      "# Mapa Estrutural: macro_273p.pdf",
      "> Total de páginas: 273",
      "",
      "## 🔍 Resumo Forense de Metadados (`forensic_meta`)",
      "- **Software Criador:** Word",
      "",
      "## Bloco 1: Mapa Cartográfico Estrutural",
      "",
      "### 1.1. Esqueleto de Títulos e Fronteiras (`outline_headings`)",
      ...outlineLines,
      "",
      "### 1.2. Densidade Técnica e Tabelas de Itens (`page_signals`)",
      "- *(Sem sinais)*",
      "",
      "---",
      "",
      "## Bloco 2: Conteúdo Integral Paginado",
      "",
      ...bodyPages,
      "",
    ].join("\n");

    const res = splitAuditViewIfNeeded({
      auditViewPath: "state/mapa_estrutural_macro_273p.md",
      stem: "macro_273p",
      auditMd: rawAuditMd,
    });

    const bytes = Buffer.byteLength(res.auditMd, "utf8");
    expect(bytes).toBeLessThanOrEqual(VISUAL_AUDIT_MAX_BYTES);
    // Não desperdiça > 3 KB quando houve truncamento
    expect(VISUAL_AUDIT_MAX_BYTES - bytes).toBeLessThanOrEqual(3072);

    // 100% dos Tier 1 sobrevivem e em ordem cronológica
    let lastPos = -1;
    for (const macro of macroByPage.values()) {
      const pos = res.auditMd.indexOf(macro);
      expect(pos).toBeGreaterThan(lastPos);
      lastPos = pos;
    }

    // Cobertura panorâmica até a última página (Modo B 4/linha)
    expect(res.auditMd).toMatch(/(?:PAG_001|P001)/);
    expect(res.auditMd).toMatch(/(?:PAG_273|P273)/);
  });
});
