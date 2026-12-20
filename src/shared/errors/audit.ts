// ============================================================================
// Erros Canônicos do Domínio audit (Exact Copy-Paste Error)
// ============================================================================

export const EXACT_COPY_PASTE_AUDIT_REPORT_SNIPPET = `{
  "processo_id": "08000.001234/2026-00",
  "orgao_entidade": "ORGAO_CONTRATANTE",
  "artefato_auditado": "Estudo Técnico Preliminar (ETP)",
  "regime_juridico": "Lei Federal nº 14.133/2021",
  "status_global": "APROVADO_COM_RESSALVAS",
  "contagem": {
    "bloqueantes": 0,
    "alertas": 2,
    "conformes": 8
  },
  "resumo_executivo": "A auditoria técnica identificou 2 alertas preventivos e 0 apontamentos bloqueantes...",
  "apontamentos": [
    {
      "id": "AUD-01",
      "severidade": "ALERTA",
      "titulo_apontamento": "Necessidade de refinamento da estimativa de quantidades",
      "base_legal": "Art. 18, § 1º, IV da Lei nº 14.133/2021",
      "trechos_documento": [
        {
          "rotulo": "Item 4.1 da Minuta",
          "texto": "Texto literal transcrito entre aspas...",
          "origem": "minuta_etp.docx"
        }
      ],
      "risco_controle_externo": "Risco de sobrepreço ou dimensionamento inadequado da contratação.",
      "redacao_saneadora_sugerida": "Incluir memória de cálculo detalhada com base no histórico de consumo."
    }
  ]
}`;

export function createAuditReportContractError(reason: string): string {
  return [
    `Erro de validação no relatório de auditoria JSON: ${reason}`,
    `NÃO faça leituras exploratórias no repositório. Reescreva imediatamente o arquivo utilizando estritamente o contrato abaixo:`,
    EXACT_COPY_PASTE_AUDIT_REPORT_SNIPPET,
  ].join("\n");
}

export const EXACT_COPY_PASTE_RISK_MATRIX_SNIPPET = `{
  "document_type": "RISK_MATRIX",
  "processo_id": "08000.001234/2026-00",
  "orgao_entidade": "ORGAO_CONTRATANTE",
  "artefato_auditado": "Termo de Referência (TR)",
  "regime_juridico": "Lei Federal nº 14.133/2021",
  "resumo_executivo": "Matriz de Riscos elaborada conforme Art. 18, X e Art. 22 da Lei nº 14.133/2021...",
  "matriz_riscos": [
    {
      "id": "RISCO-01",
      "evento_risco": "Atraso no fornecimento dos bens devido a entraves de importação",
      "fase": "Execução Contratual",
      "probabilidade": "Média",
      "impacto": "Alto",
      "nivel_risco": "ALTO",
      "alocacao": "CONTRATADA",
      "acoes_preventivas": "Exigência de comprovação de canal logístico estabelecido e cronograma de importação",
      "acoes_contingencia": "Aplicação de penalidades contratuais e convocação do remanescente",
      "responsavel": "Fiscal Técnico do Contrato"
    }
  ]
}`;

export function createRiskMatrixContractError(reason: string): string {
  return [
    `Erro de validação na Matriz de Riscos JSON: ${reason}`,
    `NÃO faça leituras exploratórias no repositório. Reescreva imediatamente o arquivo utilizando estritamente o contrato abaixo:`,
    EXACT_COPY_PASTE_RISK_MATRIX_SNIPPET,
  ].join("\n");
}

export const EXACT_COPY_PASTE_COMPLIANCE_CHECKLIST_SNIPPET = `{
  "document_type": "COMPLIANCE_CHECKLIST",
  "processo_id": "08000.001234/2026-00",
  "orgao_entidade": "ORGAO_CONTRATANTE",
  "artefato_auditado": "Edital de Pregão Eletrônico",
  "regime_juridico": "Lei Federal nº 14.133/2021",
  "resumo_executivo": "Avaliação de conformidade normativa preventiva com enunciados do TCU e AGU...",
  "checklist_conformidade": [
    {
      "id": "CHK-01",
      "item_criterio": "Previsão expressa de critérios objetivos de habilitação técnica e econômico-financeira",
      "status": "CONFORME",
      "fundamentacao_legal": "Art. 67 e 69 da Lei nº 14.133/2021; Súmula TCU nº 263",
      "evidencia": "[PAG_004 | L0035] Cláusula 8.2 da minuta do edital",
      "recomendacao": "Manter a redação atual que assegura ampla competitividade."
    }
  ]
}`;

export function createComplianceChecklistContractError(reason: string): string {
  return [
    `Erro de validação no Checklist de Conformidade JSON: ${reason}`,
    `NÃO faça leituras exploratórias no repositório. Reescreva imediatamente o arquivo utilizando estritamente o contrato abaixo:`,
    EXACT_COPY_PASTE_COMPLIANCE_CHECKLIST_SNIPPET,
  ].join("\n");
}

export const EXACT_COPY_PASTE_ENGINEERING_WORKS_SNIPPET = `{
  "workspace_dir": "cases/meu_caso/state",
  "case_id": "PROC-OBRAS-2026-001",
  "contract_regime": "LEI_14133",
  "work_typology": "CONSTRUCAO_EDIFICIOS",
  "execution_regime": "CONTRATACAO_SEMI_INTEGRADA",
  "estimated_budget_cents": 1000000000,
  "offered_proposal_cents": 820000000,
  "additional_guarantee_offered": true,
  "bdi_evaluation": {
    "central_admin_bps": 400,
    "insurance_and_guarantee_bps": 80,
    "risk_bps": 100,
    "financial_expenses_bps": 100,
    "profit_bps": 600,
    "pis_bps": 65,
    "cofins_bps": 300,
    "iss_bps": 200,
    "cprb_bps": 270,
    "declared_bdi_bps": 2359,
    "includes_admin_local_in_bdi": false,
    "includes_irpj_or_csll": false,
    "has_relevant_equipment_supply": true,
    "differentiated_equipment_bdi_bps": 1402,
    "admin_local_proportional_to_physical_progress": true
  },
  "tax_desoneracao_cprb": {
    "reference_year": 2026,
    "sinapi_sicro_table_regime": "DESONERADO",
    "bdi_includes_cprb": true,
    "applied_cprb_bps": 270,
    "payroll_inss_bps": 1000
  },
  "curva_abc_items": [
    {
      "item_id": "SINAPI-92775",
      "description": "Concreto Estrutural FCK 30MPa",
      "reference_source": "SINAPI",
      "quantity": 1000,
      "sinapi_sicro_median_unit_cents": 45000,
      "offered_unit_cents": 44500
    }
  ],
  "schedule_and_risk": {
    "front_loading_detected": false,
    "schedule_stages": [
      {
        "stage_number": 1,
        "reference_physical_cumulative_bps": 2000,
        "financial_disbursement_cumulative_bps": 2000
      }
    ],
    "has_risk_allocation_matrix": true,
    "attempts_design_error_addendum_without_legal_exception": false
  }
}`;

export function createEngineeringWorksContractError(reason: string): Error {
  return new Error(
    `Erro de validação em docgov_audit_engineering_works: ${reason}\n` +
      `NÃO faça leituras exploratórias no repositório. Reescreva imediatamente o arquivo utilizando estritamente o contrato abaixo:\n` +
      EXACT_COPY_PASTE_ENGINEERING_WORKS_SNIPPET
  );
}
