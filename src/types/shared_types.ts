// ============================================================================
// Tipos Compartilhados Base (Camada L0 — DAG sem imports internos)
// ============================================================================

export type ImpugnationZoneId =
  | "Z1_AGRUPAMENTO_CONSORCIO_SUBCONTRATACAO"
  | "Z2_QUALIFICACAO_TECNICA_ATESTADOS"
  | "Z3_QUALIFICACAO_ECONOMICA_GARANTIAS"
  | "Z4_VISTORIA_VISITA_TECNICA"
  | "Z5_AMOSTRA_POC_HOMOLOGACAO"
  | "Z6_VINCULO_FABRICANTE_SOLIDARIEDADE"
  | "Z7_DIRECIONAMENTO_OCULTO_DATASHEET_TRAP"
  | "Z8_PRAZOS_ENTREGA_SLA_GARANTIA"
  | "Z9_EQUIPE_CERTIFICACOES_SEDE"
  | "Z10_PRECOS_EXEQUIBILIDADE_PLANILHA"
  | "Z11_PAGAMENTO_REAJUSTE_IMR_SANCOES"
  | "Z12_MAPA_CRUZADO_MULTIPECA"
  | "Z13_MARCA_EXPLICITA_PADRONIZACAO_NICHO"
  | "Z14_METRICA_UNIDADE_MEDIDA_E_LICENCIAMENTO";

export interface PdfPadesSignatureDetail {
  signature_index: number;
  byte_range?: [number, number, number, number];
  covers_eof: boolean;
  post_signature_bytes: number;
  post_signature_classification:
    | "NONE"
    | "BENIGN_CO_SIGNATURE_OR_TIMESTAMP"
    | "SUSPECT_INCREMENTAL_TAMPERING";
  digest_algorithm?: string;
  message_digest_hex?: string;
  computed_byte_range_hash_hex?: string;
  digest_verified?: boolean;
  subject_cn: string | null;
  issuer_cn: string | null;
  subject_dn: string | null;
  issuer_dn: string | null;
  icp_brasil_cpf: string | null;
  icp_brasil_cnpj: string | null;
  not_before_iso: string | null;
  not_after_iso: string | null;
  is_self_signed: boolean;
  is_trusted_icp_chain: boolean;
  anomalies: string[];
}

export interface DocumentForensicMeta {
  source_format: "pdf" | "docx" | "xlsx";
  title: string | null;
  author: string | null;
  last_modified_by: string | null;
  creator_tool: string | null;
  producer: string | null;
  company: string | null;
  template: string | null;
  revision_count: number | null;
  creation_date_iso: string | null;
  mod_date_iso: string | null;
  has_digital_signature: boolean;
  signature_date_iso: string | null;
  editing_software_traces: string[];
  forensic_anomalies: string[];
  links_detected_count?: number;
  pades_signatures?: PdfPadesSignatureDetail[];
  rsid_root?: string | null;
  rsid_sample?: string[];
  rsid_unique_count?: number;
}

export interface UnpackedArchiveSummary {
  archiveName: string;
  archiveType: "zip" | "tar" | "tar.gz";
  extractedCount: number;
  files: Array<{
    originalEntryName: string;
    savedAs: string;
    size: number;
  }>;
}

export type McpDeliveryMode = "INLINE" | "POINTER" | "SUMMARY";

export interface McpDeliveryEnvelopeFields {
  delivery_mode?: McpDeliveryMode;
  read_file_required?: boolean;
  artifact_path?: string;
  artifact_size_kb?: number;
  artifact_lines?: number;
  inline_markdown?: string;
  next_step_hint?: string;
}

export interface ReplaceParagraphRule {
  start_p: number;
  end_p: number;
  tag: string;
}

export interface LoopParagraphsRule {
  start_p: number;
  end_p: number;
  for_open_tag: string;
  for_close_tag: string;
  item_tag: string;
}

export interface ReplaceTableCellRule {
  table_index: number;
  row_index: number;
  cell_index: number;
  tag: string;
}

export interface LoopTableRowsRule {
  table_index: number;
  header_row_index: number;
  template_row_index: number;
  remove_from_row?: number;
  remove_to_row?: number;
  for_open_tag: string;
  for_close_tag: string;
  cell_tags: string[];
}

export interface ReplaceInlineRule {
  find: string;
  replace: string;
}

export interface RemoveTableRowsRule {
  table_index: number;
  from_row: number;
  to_row: number;
}

export interface CompactSlotRule {
  coord?: string;
  tag?: string;
  table_index?: number;
  row_index?: number;
  cell_index?: number;
  col_index?: number;
  column_index?: number;
  table?: number;
  row?: number;
  col?: number;
  start_p?: number;
  end_p?: number;
  paragraph_index?: number;
  p_index?: number;
  for_open_tag?: string;
  for_close_tag?: string;
  item_tag?: string;
  cell_tags?: string[];
  from_row?: number;
  to_row?: number;
  start_row?: number;
  end_row?: number;
  remove_from_row?: number;
  remove_to_row?: number;
  header_row_index?: number;
  template_row_index?: number;
  find?: string;
  replace?: string;
  [key: string]: any;
}

export interface SlotsManifest {
  slots?: CompactSlotRule[];
  replace_paragraphs?: ReplaceParagraphRule[];
  loop_paragraphs?: LoopParagraphsRule[];
  replace_table_cells?: ReplaceTableCellRule[];
  loop_table_rows?: LoopTableRowsRule[];
  remove_table_rows?: RemoveTableRowsRule[];
  replace_inline?: ReplaceInlineRule[];
  [key: string]: any;
}
