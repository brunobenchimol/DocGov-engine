// ============================================================================
// Parsers CKAN, CSV RFC 4180 e Sanitizadores STJ (Spoke A3a)
// docgov-engine — providers/stj_ckan_parsers.ts
// ============================================================================

export interface CkanResourceMeta {
  id: string;
  name?: string;
  format?: string;
  url?: string;
  last_modified?: string;
  created?: string;
}

export interface SelectedPrecedentesResources {
  temas: CkanResourceMeta;
  processos: CkanResourceMeta;
}

export interface SelectedEspelhoResource {
  resource: CkanResourceMeta;
  kind: "MONTHLY_JSON" | "HISTORICAL_ZIP";
  dateStamp?: string; // YYYYMMDD
  monthKey?: string;  // YYYYMM
}

export interface StjPrecedenteProcessoRef {
  processo: string;
  numeroRegistro: string;
  ministroRelator: string;
  leadingCase: boolean;
  dataAfetacao: string;
  dataJulgamento: string;
  dataPublicacaoAcordao: string;
  tribunalOrigem: string;
  origemUF: string;
}

export interface StjPrecedenteRecord {
  sequencial_precedente: string;
  tipo_precedente: string;
  numero_precedente: string;
  orgao_julgador: string;
  situacao: string;
  data_afetacao: string;
  data_julgamento: string;
  data_publicacao: string;
  questao_submetida: string;
  tese_firmada: string;
  informacoes_complementares: string;
  anotacoes_nugepnac: string;
  delimitacao_julgado: string;
  referencia_legislativa: string;
  referencia_sumular: string;
  sumula_originada: string;
  assuntos: string;
  numero_repercussao_geral_stf: string;
  processos_json: string;
}

export interface StjAcordaoRecord {
  id: string;
  dataset: string;
  numero_registro: string;
  numero_processo: string;
  sigla_classe: string;
  orgao_julgador: string;
  relator: string;
  data_publicacao_iso: string | null;
  data_publicacao_raw: string;
  tipo_decisao: string;
  ementa: string;
  decisao: string;
  tese_juridica: string;
  tema: string;
  referencias_legislativas: string;
  notas: string;
  informacoes_complementares: string;
}

/**
 * Decodifica bytes CSV removendo BOM UTF-8 (EF BB BF) e caindo para ISO-8859-1
 * quando UTF-8 estrito falhar.
 */
export function decodeCsvBuffer(input: Uint8Array | ArrayBuffer | Buffer | string): string {
  if (typeof input === "string") {
    return input.startsWith("\uFEFF") ? input.slice(1) : input;
  }
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input);
  const sliced =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
      ? bytes.subarray(3)
      : bytes;

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(sliced);
  } catch {
    text = new TextDecoder("iso-8859-1").decode(sliced);
  }
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

/**
 * Parser CSV RFC 4180 por maquina de estados:
 * - Trata \n e \r\n embutidos dentro de campos entre aspas;
 * - Trata virgulas internas e aspas duplas escapadas ("" -> ");
 * - Remove BOM residual.
 */
export function parseCsvRowsRfc4180(rawText: string): string[][] {
  const text = rawText.startsWith("\uFEFF") ? rawText.slice(1) : rawText;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }

  if (inQuotes || field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

export function parseCsvRfc4180(
  input: Uint8Array | ArrayBuffer | Buffer | string
): Array<Record<string, string>> {
  const text = decodeCsvBuffer(input);
  const matrix = parseCsvRowsRfc4180(text);
  if (matrix.length < 2) return [];

  const headers = matrix[0].map((h) => h.trim());
  const records: Array<Record<string, string>> = [];

  for (let r = 1; r < matrix.length; r++) {
    const cols = matrix[r];
    if (cols.every((c) => c === "")) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = cols[c] ?? "";
    }
    records.push(obj);
  }
  return records;
}

/**
 * Converte dataPublicacao ("DJ DATA:01/10/1990 PG:10424" / "DJE DATA:06/05/2022")
 * para ISO YYYY-MM-DD.
 */
export function parseStjPublicationDate(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const match = raw.match(/DATA\s*:\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  if (!match) return null;
  const [, dd, mm, yyyy] = match;
  const day = Number(dd);
  const month = Number(mm);
  const year = Number(yyyy);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900) {
    return null;
  }
  return `${yyyy}-${mm}-${dd}`;
}

export function parseCompactIsoDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const compact = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!compact) return null;
  const [, yyyy, mm, dd] = compact;
  const m = Number(mm);
  const d = Number(dd);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${yyyy}-${mm}-${dd}`;
}

function parseTimestampMs(raw?: string): number {
  if (!raw) return 0;
  const ts = Date.parse(raw);
  return Number.isFinite(ts) ? ts : 0;
}

function isValidResource(res: CkanResourceMeta | null | undefined): res is CkanResourceMeta {
  return Boolean(res && typeof res.id === "string" && res.id.trim() && typeof res.url === "string" && res.url.trim());
}

/**
 * Seleciona a versao mais recente de Temas.csv e Processos.csv ordenando por last_modified DESC.
 */
export function selectPrecedentesResources(
  resources: CkanResourceMeta[]
): SelectedPrecedentesResources {
  const valid = (resources || []).filter(isValidResource);
  const pickLatest = (targetName: string): CkanResourceMeta | undefined => {
    const lowerTarget = targetName.toLowerCase();
    const candidates = valid
      .filter((r) => {
        const nameLower = (r.name || "").trim().toLowerCase();
        const urlLower = (r.url || "").trim().toLowerCase();
        if (nameLower.includes("dicionario") || urlLower.includes("dicionario")) return false;
        return nameLower === lowerTarget || urlLower.endsWith(`/${lowerTarget}`);
      })
      .sort((a, b) => {
        const diff = parseTimestampMs(b.last_modified) - parseTimestampMs(a.last_modified);
        if (diff !== 0) return diff;
        return parseTimestampMs(b.created) - parseTimestampMs(a.created);
      });
    return candidates[0];
  };

  const temas = pickLatest("temas.csv");
  const processos = pickLatest("processos.csv");
  if (!temas || !processos) {
    throw new Error(
      `Recursos Temas.csv (${Boolean(temas)}) ou Processos.csv (${Boolean(processos)}) ausentes em precedentes-qualificados.`
    );
  }
  return { temas, processos };
}

/**
 * Seleciona espelhos mensais (.json detectado via URL /(\d{8})\.json$/i, cobrindo name: "")
 * e historicos (.zip via URL ou format), descartando orfaos e dicionarios.
 */
export function selectEspelhosResources(resources: CkanResourceMeta[]): {
  monthly: SelectedEspelhoResource[];
  historicalZips: SelectedEspelhoResource[];
} {
  const monthly: SelectedEspelhoResource[] = [];
  const historicalZips: SelectedEspelhoResource[] = [];
  const seenIds = new Set<string>();

  for (const res of resources || []) {
    if (!isValidResource(res) || seenIds.has(res.id)) continue;
    seenIds.add(res.id);

    const url = res.url!.trim();
    const name = (res.name || "").trim();
    const format = (res.format || "").trim().toUpperCase();
    if (/dicionario/i.test(name) || /dicionario/i.test(url)) continue;

    const jsonUrlMatch = url.match(/\/(\d{8})\.json(?:$|\?)/i);
    const jsonNameMatch = !jsonUrlMatch ? name.match(/^(\d{8})\.json$/i) : null;
    const dateStamp = jsonUrlMatch?.[1] || jsonNameMatch?.[1];

    if (dateStamp) {
      monthly.push({ resource: res, kind: "MONTHLY_JSON", dateStamp, monthKey: dateStamp.slice(0, 6) });
      continue;
    }
    if (/\.zip(?:$|\?)/i.test(url) || format === "ZIP") {
      const zipStamp = url.match(/(\d{8})\.zip/i)?.[1] || name.match(/(\d{8})\.zip/i)?.[1];
      historicalZips.push({ resource: res, kind: "HISTORICAL_ZIP", dateStamp: zipStamp, monthKey: zipStamp?.slice(0, 6) });
    }
  }

  monthly.sort((a, b) => (b.dateStamp || "").localeCompare(a.dateStamp || ""));
  historicalZips.sort((a, b) => (b.dateStamp || "").localeCompare(a.dateStamp || ""));
  return { monthly, historicalZips };
}

export function normalizePrecedentesFromCsv(
  temasRows: Array<Record<string, string>>,
  processosRows: Array<Record<string, string>>
): StjPrecedenteRecord[] {
  const procsBySeq = new Map<string, StjPrecedenteProcessoRef[]>();

  for (const row of processosRows) {
    const seq = (row.sequencialPrecedente || "").trim();
    if (!seq) continue;
    const pubAcordao = (row.dataPbulicacaoAcordao || row.dataPublicacaoAcordao || "").trim();
    const entry: StjPrecedenteProcessoRef = {
      processo: (row.Processo || row.processo || "").trim(),
      numeroRegistro: (row.numeroRegistro || "").trim(),
      ministroRelator: (row.ministroRelator || "").trim(),
      leadingCase: /^(s|sim|true|1)$/i.test((row.leadingCase || "").trim()),
      dataAfetacao: (row.dataAfetacao || "").trim(),
      dataJulgamento: (row.dataJulgamento || "").trim(),
      dataPublicacaoAcordao: pubAcordao,
      tribunalOrigem: (row.siglaTribunalOrigem || row.tribunalOrigem || "").trim(),
      origemUF: (row.origemUF || "").trim(),
    };
    const list = procsBySeq.get(seq);
    if (list) list.push(entry);
    else procsBySeq.set(seq, [entry]);
  }

  const out: StjPrecedenteRecord[] = [];
  for (const row of temasRows) {
    const seq = (row.sequencialPrecedente || "").trim();
    if (!seq) continue;
    const processos = procsBySeq.get(seq) || [];
    out.push({
      sequencial_precedente: seq,
      tipo_precedente: (row.tipoPrecedente || "").trim(),
      numero_precedente: (row.numeroPrecedente || "").trim(),
      orgao_julgador: (row.orgaoJulgador || "").trim(),
      situacao: (row.situacao || "").trim(),
      data_afetacao: (row.dataPrimeiraAfetacao || "").trim(),
      data_julgamento: (row.dataJulgamento || "").trim(),
      data_publicacao: (row.dataPublicacaoAcordao || row.dataPbulicacaoAcordao || "").trim(),
      questao_submetida: (row.questaoSubmetidaAJulgamento || "").trim(),
      tese_firmada: (row.teseFirmada || "").trim(),
      informacoes_complementares: (row.informacoesComplementares || "").trim(),
      anotacoes_nugepnac: (row.anotacoesNUGEPNAC || "").trim(),
      delimitacao_julgado: (row.delimitacaoJulgado || "").trim(),
      referencia_legislativa: (row.referenciaLegislativa || "").trim(),
      referencia_sumular: (row.referenciaSumular || "").trim(),
      sumula_originada: (row.sumulaOriginada || "").trim(),
      assuntos: (row.Assuntos || row.assuntos || "").trim(),
      numero_repercussao_geral_stf: (row.numeroRepercussaoGeralSTF || "").trim(),
      processos_json: JSON.stringify(processos),
    });
  }
  return out;
}

function flattenTextField(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "string") return val.trim();
  if (Array.isArray(val)) return val.map((v) => flattenTextField(v)).filter(Boolean).join("; ");
  if (typeof val === "object") return JSON.stringify(val);
  return String(val).trim();
}

export function normalizeAcordaoItem(raw: any, dataset: string): StjAcordaoRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const numProc = flattenTextField(raw.numeroProcesso);
  const numReg = flattenTextField(raw.numeroRegistro);
  const sigla = flattenTextField(raw.siglaClasse);
  const id =
    flattenTextField(raw.id) ||
    (numReg ? `STJ-${sigla || "AC"}-${numReg}` : "") ||
    (numProc ? `STJ-${sigla || "AC"}-${numProc}` : "");
  if (!id) return null;

  const dataPubRaw = flattenTextField(raw.dataPublicacao);
  const dataPubIso =
    parseStjPublicationDate(dataPubRaw) ?? parseCompactIsoDate(raw.dataDecisao) ?? null;

  return {
    id,
    dataset,
    numero_registro: numReg,
    numero_processo: numProc,
    sigla_classe: sigla,
    orgao_julgador: flattenTextField(raw.nomeOrgaoJulgador || raw.orgaoJulgador),
    relator: flattenTextField(raw.ministroRelator || raw.relator),
    data_publicacao_iso: dataPubIso,
    data_publicacao_raw: dataPubRaw,
    tipo_decisao: flattenTextField(raw.tipoDeDecisao || raw.tipoDecisao),
    ementa: flattenTextField(raw.ementa),
    decisao: flattenTextField(raw.decisao),
    tese_juridica: flattenTextField(raw.teseJuridica),
    tema: flattenTextField(raw.tema),
    referencias_legislativas: flattenTextField(raw.referenciasLegislativas),
    notas: flattenTextField(raw.notas),
    informacoes_complementares: flattenTextField(raw.informacoesComplementares),
  };
}

/**
 * Sanitizador FTS5: tokeniza termos livres, escapa aspas internas (""),
 * encapsula cada literal entre aspas duplas para impedir crash por -, :, /,
 * aspas desbalanceadas ou operadores reservados AND/OR/NOT/NEAR.
 */
export function buildSafeFts5Query(rawQuery: string): string | null {
  if (typeof rawQuery !== "string") return null;
  const rawTokens = rawQuery.trim().split(/\s+/).filter(Boolean);
  const safeTokens: string[] = [];

  for (const token of rawTokens) {
    if (!/[\p{L}\p{N}]/u.test(token)) continue;
    const clean = token.replace(/^"+|"+$/g, "").replace(/"/g, '""');
    if (!clean || !/[\p{L}\p{N}]/u.test(clean)) continue;
    safeTokens.push(`"${clean}"`);
  }

  return safeTokens.length > 0 ? safeTokens.join(" ") : null;
}

const STJ_FTS_STOPWORDS = new Set([
  "a", "ao", "aos", "as", "com", "como", "da", "das", "de", "do", "dos", "e",
  "em", "entre", "foi", "na", "nas", "no", "nos", "o", "os", "ou", "para",
  "pela", "pelas", "pelo", "pelos", "por", "qual", "quais", "que", "sao", "se",
  "sem", "ser", "sob", "sobre", "um", "uma", "uns", "umas",
  "art", "artigo", "inciso", "paragrafo", "lei", "recurso", "especial",
  "acordao", "decisao", "processo", "jurisprudencia", "stj", "tribunal",
  "superior", "justica", "publico", "publica", "administracao",
]);

/**
 * FIX-11: Fallback controlado FTS5 quando uma query AND com >= 4 termos retorna 0 hits.
 * Remove stopwords PT e termos genéricos mantendo os termos substantivos em AND.
 */
export function buildRelaxedFts5Query(rawQuery: string): string | null {
  if (typeof rawQuery !== "string") return null;
  const rawTokens = rawQuery.trim().split(/\s+/).filter(Boolean);
  const validTokens: string[] = [];

  for (const token of rawTokens) {
    if (!/[\p{L}\p{N}]/u.test(token)) continue;
    const clean = token.replace(/^"+|"+$/g, "").replace(/"/g, '""');
    if (!clean || !/[\p{L}\p{N}]/u.test(clean)) continue;
    validTokens.push(clean);
  }

  if (validTokens.length < 4) return null;

  const substantive = validTokens.filter((t) => {
    const norm = t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    if (!norm) return false;
    if (/^\d+$/.test(norm)) return true;
    return norm.length >= 3 && !STJ_FTS_STOPWORDS.has(norm);
  });

  if (substantive.length < 2 || substantive.length === validTokens.length) return null;
  return substantive.map((t) => `"${t}"`).join(" ");
}

/**
 * Allowlist estrita para nomes de arquivo em staging/ contra path traversal.
 */
export function sanitizeStagingFilename(rawName: string, fallback = "resource.bin"): string {
  const normalized = (rawName || "").replace(/\\/g, "/");
  const lastSegment = normalized.split("/").filter(Boolean).pop() || "";
  const sanitized = lastSegment.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  if (!sanitized || sanitized === "." || sanitized === "..") {
    return fallback.replace(/[^a-zA-Z0-9._-]/g, "_") || "resource.bin";
  }
  return sanitized.slice(0, 180);
}
