// ============================================================================
// Regras de Contaminação de Minuta Doadora — EXCLUSIVAMENTE Pós-Compilação
// docgov-engine v2.0.8 — src/tools/inspect/integrity_donor_rules.ts
// Zero strings hardcoded de casos/fornecedores legados (Lei 5 + Bug F)
// ============================================================================

import type {
  DocxInspectionResult,
  PostCompileIntegrityAlert,
} from "../../types/index.ts";

/**
 * Executa alertas heurísticos de contaminação de modelo doador.
 * DEVE ser chamado exclusivamente em contexto pós-compilação (`isPostCompile: true`),
 * jamais sobre insumos brutos de entrada (ETPs, TRs, editais, contratos).
 */
export function scanDonorContaminationAlerts(
  inspection: DocxInspectionResult,
  allDocText: string
): PostCompileIntegrityAlert[] {
  const alerts: PostCompileIntegrityAlert[] = [];

  const objectSegments: string[] = [];
  for (let i = 0; i < (inspection.paragraphs || []).length; i++) {
    const p = inspection.paragraphs[i];
    if (/objeto|descri[çc][ãa]o\s+da\s+solu[çc][ãa]o|especifica[çc][ãa]o\s+do\s+objeto/i.test(p.text)) {
      objectSegments.push(p.text);
      if (i + 1 < inspection.paragraphs.length) {
        objectSegments.push(inspection.paragraphs[i + 1].text);
      }
    }
  }
  if ((inspection.tables || []).length > 0) {
    const t0 = inspection.tables[0];
    for (const r of t0.rows.slice(0, 12)) {
      const rowTxt = r.cells
        .filter((c) => !c.isSpanPlaceholder && c.rowSpan !== "continue")
        .map((c) => c.text.trim())
        .join(" ");
      if (
        /1\.1\b|objeto|natureza|descri[çc][ãa]o|subscri[çc][ãa]o|licenciamento|software|equipamento|appliance|servidor/i.test(
          rowTxt
        )
      ) {
        objectSegments.push(rowTxt);
      }
    }
  }

  const objectCorpus =
    objectSegments.length > 0
      ? objectSegments.join(" ")
      : (inspection.paragraphs || [])
          .slice(0, 10)
          .map((p) => p.text)
          .join(" ");

  const hasSoftwareServiceObject =
    /\b(?:subscri[çc][ãa]o|subscri[çc][õo]es|licen[çc]a|licenciamento|software|saas|paas|treinamento|capacita[çc][ãa]o|suporte\s+t[ée]cnico|consultoria|ust|uns)\b/i.test(
      objectCorpus
    );
  const hasHardwareInObject =
    /\b(?:servidor(?:es)?\s+f[ií]sico|appliance(?:s)?|equipamento(?:s)?\s+de\s+inform[áa]tica|switch(?:es)?|storage\s+f[ií]sico|rack|chassi|blade|hci|hiperconverg[êe]n|fonte\s+redundante|gabinete)\b/i.test(
      objectCorpus
    );

  const isPureSoftwareServiceObject =
    hasSoftwareServiceObject && !hasHardwareInObject;

  const hardwareDonorTermsRegex =
    /\b(?:RoHS|merc[úu]rio|chumbo|c[áa]dmio|INMETRO|ANATEL|NVMe|DDR4|DDR5|SFP\+|Next\s+Business\s+Day|fonte\s+redundante|gabinete)\b/i;

  const contaminatedCoords: string[] = [];
  const matchedTerms = new Set<string>();

  const inspectSegment = (coord: string, text: string) => {
    if (!text || !isPureSoftwareServiceObject) return;
    const mHw = text.match(hardwareDonorTermsRegex);
    if (mHw) {
      contaminatedCoords.push(coord);
      matchedTerms.add(mHw[0]);
    }
  };

  for (const p of inspection.paragraphs || []) {
    inspectSegment(`P${p.index}`, p.text);
  }
  for (const tbl of inspection.tables || []) {
    for (const r of tbl.rows) {
      for (const c of r.cells.filter((cell) => !cell.isSpanPlaceholder)) {
        if (c.rowSpan === "continue") continue;
        inspectSegment(
          `T${tbl.index}.R${r.rowIndex}.C${c.physicalCellIndex ?? c.cellIndex}`,
          c.text
        );
      }
    }
  }

  const hasHardwareAffirmation =
    /possui\s+(?:equipamentos|bens\s+de\s+inform[áa]tica)\s*\(?hardware\)?|aquisi[çc][ãa]o\s+de\s+equipamentos\s*\(?hardware\)?/i.test(
      allDocText
    );
  const hasStrictIntangibleAffirmation =
    /natureza\s+estritamente\s+intang[ií]vel|exclusivamente\s+de\s+software\s+e\s+servi[çc]os\s+intang[ií]veis/i.test(
      allDocText
    );

  if (hasHardwareAffirmation && hasStrictIntangibleAffirmation) {
    matchedTerms.add(
      "Contradição interna: afirmação de 'hardware/equipamentos' coexistindo com 'natureza estritamente intangível'"
    );
  }

  if (
    contaminatedCoords.length > 0 ||
    (hasHardwareAffirmation && hasStrictIntangibleAffirmation)
  ) {
    alerts.push({
      code: "HARDWARE_DONOR_CONTAMINATION",
      severity: "CRITICAL",
      coords: contaminatedCoords.slice(0, 10),
      message: `Detectado vazamento de vocabulário de minuta doadora de Hardware em contratação de Software/Serviços (${Array.from(matchedTerms).slice(0, 6).join(", ")}) nas coordenadas: ${contaminatedCoords.slice(0, 6).join(", ") || "corpo do documento"}.`,
      remediation_hint: `Mapeie todas as células/parágrafos residuais listados acima no slots_manifest.json e substitua o texto herdado do modelo doador pelo conteúdo aderente ao objeto da contratação.`,
    });
  }

  // Contaminação parcial em linhas de itens (célula curta de unidade física em item intangível)
  const itemRowContaminatedCoords: string[] = [];
  const itemRowMatchedTerms = new Set<string>();
  const hardwareUnitRegex = /\b(?:servidor(?:es)?|GB|TB|Rack|chassi|blade|gabinete)\b/i;
  const softwareItemRegex = /\b(?:UNS|UST|Subscri[çc][ãa]o|Licen[çc]a|Software|SaaS|PaaS)\b/i;

  for (const tbl of inspection.tables || []) {
    for (const r of tbl.rows) {
      const physicalCells = r.cells.filter((c) => !c.isSpanPlaceholder && c.rowSpan !== "continue");
      if (physicalCells.length < 3) continue;
      if (!physicalCells.some((c) => softwareItemRegex.test(c.text))) continue;

      for (const c of physicalCells) {
        if (c.text.trim().length <= 25 && hardwareUnitRegex.test(c.text)) {
          const m = c.text.match(hardwareUnitRegex);
          if (m) {
            itemRowContaminatedCoords.push(
              `T${tbl.index}.R${r.rowIndex}.C${c.physicalCellIndex ?? c.cellIndex}`
            );
            itemRowMatchedTerms.add(m[0]);
          }
        }
      }
    }
  }

  if (itemRowContaminatedCoords.length > 0) {
    alerts.push({
      code: "PARTIAL_ITEM_ROW_CONTAMINATION",
      severity: "HIGH",
      coords: itemRowContaminatedCoords.slice(0, 10),
      message: `Detectada contaminação parcial em linha de item: células de unidade/métrica contêm resíduo de hardware (${Array.from(itemRowMatchedTerms).join(", ")}) em item de software/serviço nas coordenadas: ${itemRowContaminatedCoords.slice(0, 6).join(", ")}.`,
      remediation_hint: `Substitua a unidade de hardware do doador pela métrica de software contratada (ex.: UNS, UST, Subscrição, Mês) no slots_manifest.json.`,
    });
  }

  return alerts;
}
