// ============================================================================
// Interfaces de Templates, Updater, Bootstrap e Envelopes Sintéticos
// ============================================================================

import type {
  DocumentForensicMeta,
  UnpackedArchiveSummary,
  McpDeliveryEnvelopeFields,
} from "./shared_types.ts";
import type {
  DocxMetadataHygieneOptions,
  MetadataHygieneProfile,
} from "../utils/openxml/metadata_hygiene_contract.ts";
import type {
  DocxInspectionResult,
  TemplateMatchResult,
} from "./document_and_inspection.ts";

export interface BuildDocxTemplateBreakdown {
  replace_paragraphs: number;
  loop_paragraphs: number;
  replace_table_cells: number;
  loop_table_rows: number;
  remove_table_rows?: number;
  replace_inline: number;
}

export interface BuildDocxTemplateResult {
  success: boolean;
  message: string;
  registryPath?: string;
  applied_slots_count: number;
  breakdown: BuildDocxTemplateBreakdown;
}

export interface BuildDocxTemplateOptions {
  saveToRegistry?: boolean;
  templateId?: string;
  registryDir?: string;
}

export interface SelfUpdateOptions {
  checkOnly?: boolean;
  force?: boolean;
  targetPath?: string;
  token?: string;
  skipChecksumVerification?: boolean;
}

export interface ReleaseInfo {
  tag: string;
  version: string;
  downloadUrl: string;
  apiUrl?: string;
  assetName: string;
  sha256sumsDownloadUrl?: string;
  sha256sumsApiUrl?: string;
  token?: string;
}

export interface Sha256VerificationResult {
  valid: boolean;
  expectedHash?: string;
  actualHash: string;
  assetFoundInManifest: boolean;
  message?: string;
}

export interface SelfUpdateResult {
  updated: boolean;
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string;
  targetPath: string;
  message: string;
}

export interface BackgroundCopyInfo {
  status: "started" | "idle" | "completed" | "partial_error";
  totalFiles: number;
  files: string[];
  message: string;
}

export interface SalvaguardaStatus {
  status: "in_progress" | "completed" | "partial_error";
  totalFiles: number;
  pendingFiles: string[];
  completedFiles: string[];
  failedFiles: Array<{ file: string; error: string }>;
  startedAt: string;
  updatedAt?: string;
}

export interface BackgroundCopyFileItem {
  source: string;
  target: string;
}

export type BackgroundCopyInput = string[] | BackgroundCopyFileItem[];

export interface IngestedFileSummary {
  original_name: string;
  saved_as: string;
  detected_type: string;
  structure_json?: string;
  size_bytes?: number;
}

export interface IngestedFileSyntheticItem {
  original: string;
  saved_as: string;
  type: string;
  structure?: string;
  size_bytes?: number;
}

export interface BootstrapCaseOptions {
  fileRenameMap?: Record<string, string>;
  waitBackground?: boolean;
  detachedCli?: boolean;
  includeRadar?: boolean;
  radarOnly?: boolean;
}

export interface BootstrapCaseInspectedDocx {
  fileName: string;
  docxPath: string;
  structurePath: string;
  size_bytes?: number;
  tablesCount: number;
  paragraphsCount: number;
  compactStructure: DocxInspectionResult;
  forensic_meta?: DocumentForensicMeta;
  template_match?: TemplateMatchResult;
  structural_map_path?: string;
  radar_hotspots_path?: string;
  full_content_path?: string;
  full_content_line_count?: number;
  full_content_ref_bytes?: number;
  assets_extracted_count?: number;
  est_tokens?: number;
  est_tokens_midia?: number;
  est_tokens_total?: number;
}

export interface BootstrapCaseInspectedPdf {
  fileName: string;
  pdfPath: string;
  structurePath: string;
  size_bytes?: number;
  structural_map_path?: string;
  radar_hotspots_path?: string;
  full_content_path?: string;
  full_content_line_count?: number;
  full_content_ref_bytes?: number;
  est_tokens?: number;
  est_tokens_midia?: number;
  est_tokens_total?: number;
  ocr_applied?: boolean;
  ocr_pages?: number[];
  scanned_pages_detected?: number[];
  hybrid_scan_pages?: number[];
  assets_extracted_count?: number;
  forensic_meta?: DocumentForensicMeta;
  impugnation_zones?: DocxInspectionResult["impugnation_zones"];
  page_signals?: DocxInspectionResult["page_signals"];
  pageCount: number;
  lineCount: number;
  outlineHeadingsCount: number;
  activeZonesCount: number;
}

export interface BootstrapCaseInspectedText {
  fileName: string;
  filePath: string;
  structurePath: string;
  size_bytes?: number;
  format: "markdown" | "plain_text";
  lineCount: number;
  outlineHeadingsCount: number;
  activeZonesCount: number;
  structural_map_path?: string;
  radar_hotspots_path?: string;
  full_content_path?: string;
  full_content_line_count?: number;
  full_content_ref_bytes?: number;
  est_tokens?: number;
  forensic_meta?: DocumentForensicMeta;
  impugnation_zones?: DocxInspectionResult["impugnation_zones"];
  page_signals?: DocxInspectionResult["page_signals"];
}

export interface BootstrapCaseResult {
  status: "success";
  caseDir: string;
  copiedFiles: string[];
  backgroundFiles: string[];
  backgroundCopy: BackgroundCopyInfo;
  inspectedDocx: BootstrapCaseInspectedDocx[];
  inspectedPdf?: BootstrapCaseInspectedPdf[];
  inspectedText?: BootstrapCaseInspectedText[];
  ingestedFiles?: IngestedFileSummary[];
  unpacked_archives?: UnpackedArchiveSummary[];
  failed_inspections?: Array<{
    fileName: string;
    type: string;
    error: string;
    size_bytes?: number;
  }>;
  other_files?: Array<{
    fileName: string;
    extension: string;
    size: number;
    size_bytes?: number;
  }>;
  indice_mestre_path?: string;
  indice_mestre_size_bytes?: number;
  matrix_offload_path?: string;
  matrix_offload_size_bytes?: number;
}

export interface BootstrapCaseSyntheticDocx {
  filename: string;
  structure_json: string;
  tables_count: number;
  paragraphs_count: number;
  template_match?: {
    status: "EXACT" | "MODIFIED" | "NEW";
    template_id?: string;
    similarity?: number;
  };
  structural_map_path?: string;
}

export interface BootstrapCaseSyntheticResult extends McpDeliveryEnvelopeFields {
  status: "success";
  engine_version: string;
  caseDir: string;
  master_index_path?: string;
  indice_mestre_size_bytes?: number;
  matrix_offload_path?: string;
  matrix_offload_size_bytes?: number;
  unpacked_archives_count?: number;
  extracted_files_count?: number;
  ingested_files?: IngestedFileSyntheticItem[];
  docx_inspected: BootstrapCaseSyntheticDocx[];
  pdf_inspected?: Array<{
    filename: string;
    structure_json: string;
    structural_map_path?: string;
    page_count: number;
    line_count: number;
  }>;
  text_inspected?: Array<{
    filename: string;
    structure_json: string;
    structural_map_path?: string;
    line_count: number;
  }>;
  background_copy: {
    status: "active" | "started" | "idle" | "completed" | "partial_error";
    message: string;
  };
  inspection_errors_count?: number;
  next_step_hint: string;
}

export interface InspectDocSyntheticResult extends McpDeliveryEnvelopeFields {
  status: "success";
  engine_version: string;
  filePath: string;
  docxPath?: string;
  outputPath?: string;
  doc_type?: "docx" | "pdf" | "xlsx" | "csv" | "spreadsheet" | "markdown" | "text";
  format?: string;
  page_count?: number;
  line_count?: number;
  tables: number;
  rows: number;
  paragraphs: number;
  template_match?: TemplateMatchResult;
  structural_map_path?: string;
  full_content_path?: string;
  radar_hotspots_path?: string;
  scanned_pages?: number[];
  hybrid_scan_pages_count?: number;
  assets_extracted_count?: number;
  ocr_applied?: boolean;
  toc_summary?: Array<{
    coord: string;
    title: string;
    target?: string;
  }>;
  budget_audit?: {
    tables_checked: number;
    items_checked: number;
    math_errors: number;
    rounding_warnings: number;
    divergence?: string;
  };
  diff_summary?: {
    added: number;
    removed: number;
    modified: number;
    report?: string;
  };
  next_step_hint: string;
}

export type InspectDocxSyntheticResult = InspectDocSyntheticResult;

export interface BuildDocxTemplateSyntheticResult extends McpDeliveryEnvelopeFields {
  status: "success";
  engine_version: string;
  outputPath: string;
  applied_slots_count: number;
  breakdown: BuildDocxTemplateBreakdown;
  registryPath?: string;
  message: string;
  next_step_hint: string;
}

export interface DocxCommentInput {
  slot_key?: string;
  anchor_text: string;
  author?: string;
  initials?: string;
  text: string;
}

export interface ProcessDocumentOptions {
  autoInspect?: boolean;
  stateDir?: string;
  inspectionOutputPath?: string;
  outputFormat?: "docx" | "pdf" | "both";
  pdfTimeoutMs?: number;
  highlightPlaceholders?: boolean;
  comments?: DocxCommentInput[];
  metadataHygiene?: DocxMetadataHygieneOptions;
}

export interface ProcessDocumentResult {
  success: boolean;
  message: string;
  outputPath: string;
  pdf_path?: string;
  docx_size_bytes?: number;
  pdf_size_bytes?: number;
  tier_used?: string;
  inspection_path?: string;
  structural_map_path?: string;
  comments_count?: number;
  comments_unmatched?: string[];
  metadata_hygiene_profile?: MetadataHygieneProfile;
  metadata_hygiene_total_time_minutes?: number;
  next_step_hint: string;
}

export interface FillDocxTemplateSyntheticResult extends McpDeliveryEnvelopeFields {
  status: "success";
  engine_version: string;
  outputPath: string;
  pdf_path?: string;
  docx_size_bytes?: number;
  pdf_size_bytes?: number;
  inspection_path?: string;
  structural_map_path?: string;
  comments_count?: number;
  comments_unmatched?: string[];
  metadata_hygiene_profile?: MetadataHygieneProfile;
  metadata_hygiene_total_time_minutes?: number;
  message: string;
  next_step_hint: string;
}
