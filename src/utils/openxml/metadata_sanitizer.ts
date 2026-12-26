// ============================================================================
// Higienizador / Anonimizador de Metadados OpenXML (.docx)
// Domínio: core (ADR-E02 — zero cross-domain edges; equivalente ao Inspect Document)
// NÃO falsifica assinaturas (Application/Template ficam vazios, nunca MS Word).
// ============================================================================

import { randomBytes } from "node:crypto";
import JSZip from "jszip";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import {
  sanitizeXmlString,
  getAllElements,
  getDirectChildElements,
} from "../xml/dom_and_tags.ts";
import {
  assertDocxMetadataHygiene,
  deriveAuthorInitials,
  resolveWorkspaceTotalTimeMinutes,
  type DocxMetadataHygieneOptions,
  type MetadataCommentsPolicy,
  type MetadataHygieneProfile,
} from "./metadata_hygiene_contract.ts";
import {
  APP_CONTENT_TYPE,
  APP_REL_TYPE,
  CORE_CONTENT_TYPE,
  CORE_REL_TYPE,
  CUSTOM_REL_TYPE,
  REL_NS,
  SETTINGS_CONTENT_TYPE,
  SETTINGS_REL_TYPE,
  STORY_PART_RE,
  STYLES_REL_TYPE,
  W_NS,
  anonymizeDocxCommentsInZip,
  ensureOverride,
  ensureRelationship,
  escapeXmlText,
  removeOverridesByPartNames,
  removeRelationshipsMatching,
  stripDocxCommentsFromBuffer,
  stripDocxCommentsFromZip,
  stripRsidAttributesInDom,
} from "./metadata_xml_parts.ts";

export { stripDocxCommentsFromBuffer, stripDocxCommentsFromZip, anonymizeDocxCommentsInZip };

export interface SanitizeDocxMetadataContext {
  outputPath?: string;
  nowMs?: number;
  skipStripComments?: boolean;
  allowCommentsPolicy?: boolean;
}

export interface SanitizeDocxMetadataResult {
  buffer: Buffer;
  profile: MetadataHygieneProfile;
  total_time_minutes: number;
  rsid_root: string;
  comments_policy: MetadataCommentsPolicy;
  comments_stripped: boolean;
}

export function generateUniqueRsidHex8(): string {
  while (true) {
    const hex = randomBytes(4).toString("hex").toUpperCase();
    if (hex !== "00000000") return hex;
  }
}

function extractExistingCoreTitle(coreXml: string | null): string | null {
  if (!coreXml) return null;
  const match = coreXml.match(
    /<(?:[A-Za-z0-9_]+:)?title(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?title>/i
  );
  if (!match) return null;
  const cleaned = match[1].replace(/<[^>]+>/g, "").trim();
  return cleaned.length > 0 ? cleaned : null;
}

function buildCorePropertiesXml(params: {
  title: string | null;
  creator: string;
  lastModifiedBy: string;
  createdIso: string;
  modifiedIso: string;
}): string {
  const titleLine = params.title !== null ? `\n  <dc:title>${params.title}</dc:title>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${titleLine}
  <dc:creator>${escapeXmlText(params.creator)}</dc:creator>
  <cp:lastModifiedBy>${escapeXmlText(params.lastModifiedBy)}</cp:lastModifiedBy>
  <cp:revision>1</cp:revision>
  <dcterms:created xsi:type="dcterms:W3CDTF">${params.createdIso}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${params.modifiedIso}</dcterms:modified>
</cp:coreProperties>`;
}

function buildAppPropertiesXml(params: {
  company: string;
  totalTimeMinutes: number;
}): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application></Application>
  <Company>${escapeXmlText(params.company)}</Company>
  <Manager></Manager>
  <Template></Template>
  <TotalTime>${params.totalTimeMinutes}</TotalTime>
</Properties>`;
}

async function updateSettingsXmlWithNewRsid(
  zip: JSZip,
  newRsidRoot: string,
  parser: DOMParser,
  serializer: XMLSerializer
): Promise<void> {
  const settingsFile = zip.file("word/settings.xml");
  if (!settingsFile) {
    zip.file(
      "word/settings.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="${W_NS}">
  <w:rsids>
    <w:rsidRoot w:val="${newRsidRoot}"/>
    <w:rsid w:val="${newRsidRoot}"/>
  </w:rsids>
</w:settings>`
    );
    return;
  }

  const settingsDoc = parser.parseFromString(
    sanitizeXmlString(await settingsFile.async("string")),
    "application/xml"
  );
  const root = getAllElements(settingsDoc, "w:settings")[0] ?? settingsDoc.documentElement;
  if (!root) return;

  for (const oldRsids of getDirectChildElements(root, "w:rsids")) {
    root.removeChild(oldRsids);
  }
  const rsidsEl = settingsDoc.createElement("w:rsids");
  const rsidRootEl = settingsDoc.createElement("w:rsidRoot");
  rsidRootEl.setAttribute("w:val", newRsidRoot);
  const rsidEl = settingsDoc.createElement("w:rsid");
  rsidEl.setAttribute("w:val", newRsidRoot);
  rsidsEl.appendChild(rsidRootEl);
  rsidsEl.appendChild(rsidEl);
  root.appendChild(rsidsEl);

  zip.file("word/settings.xml", serializer.serializeToString(settingsDoc));
}

async function ensurePackagePartsAndRelationships(
  zip: JSZip,
  parser: DOMParser,
  serializer: XMLSerializer
): Promise<void> {
  const ctFile = zip.file("[Content_Types].xml");
  if (ctFile) {
    const ctDoc = parser.parseFromString(sanitizeXmlString(await ctFile.async("string")), "application/xml");
    removeOverridesByPartNames(ctDoc, new Set(["/docprops/custom.xml"]));
    ensureOverride(ctDoc, "/docProps/core.xml", CORE_CONTENT_TYPE);
    ensureOverride(ctDoc, "/docProps/app.xml", APP_CONTENT_TYPE);
    ensureOverride(ctDoc, "/word/settings.xml", SETTINGS_CONTENT_TYPE);
    zip.file("[Content_Types].xml", serializer.serializeToString(ctDoc));
  }

  const rootRelsPath = "_rels/.rels";
  const rootRelsFile = zip.file(rootRelsPath);
  const rootRelsXml = rootRelsFile
    ? sanitizeXmlString(await rootRelsFile.async("string"))
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL_NS}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const rootRelsDoc = parser.parseFromString(rootRelsXml, "application/xml");
  removeRelationshipsMatching(
    rootRelsDoc,
    (type, target) =>
      type === CUSTOM_REL_TYPE.toLowerCase() ||
      target === "docprops/custom.xml" ||
      target === "/docprops/custom.xml"
  );
  ensureRelationship(rootRelsDoc, CORE_REL_TYPE, "docProps/core.xml", "rIdCore");
  ensureRelationship(rootRelsDoc, APP_REL_TYPE, "docProps/app.xml", "rIdApp");
  zip.file(rootRelsPath, serializer.serializeToString(rootRelsDoc));

  const docRelsPath = "word/_rels/document.xml.rels";
  const docRelsFile = zip.file(docRelsPath);
  const docRelsXml = docRelsFile
    ? sanitizeXmlString(await docRelsFile.async("string"))
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL_NS}"></Relationships>`;
  const docRelsDoc = parser.parseFromString(docRelsXml, "application/xml");
  if (!docRelsFile && zip.file("word/styles.xml")) {
    ensureRelationship(docRelsDoc, STYLES_REL_TYPE, "styles.xml", "rIdStyles");
  }
  ensureRelationship(docRelsDoc, SETTINGS_REL_TYPE, "settings.xml", "rIdSettings");
  zip.file(docRelsPath, serializer.serializeToString(docRelsDoc));
}

export async function sanitizeDocxMetadataBuffer(
  rawBuffer: Buffer,
  options: DocxMetadataHygieneOptions,
  ctx: SanitizeDocxMetadataContext = {}
): Promise<SanitizeDocxMetadataResult> {
  const validated = assertDocxMetadataHygiene(options, {
    allowCommentsPolicy: ctx.allowCommentsPolicy ?? true,
    context: "metadata_hygiene",
  })!;

  const nowMs = ctx.nowMs ?? Date.now();
  const totalTimeMinutes =
    validated.total_time_minutes !== undefined
      ? validated.total_time_minutes
      : resolveWorkspaceTotalTimeMinutes(ctx.outputPath, nowMs);
  const modifiedIso = new Date(nowMs).toISOString();
  const createdIso = new Date(nowMs - totalTimeMinutes * 60_000).toISOString();

  const commentsPolicy: MetadataCommentsPolicy = validated.comments_policy ?? "keep";
  const isClean = validated.profile === "clean";
  const creator = isClean ? "" : validated.creator!;
  const company = isClean ? "" : (validated.company ?? "");
  const newRsidRoot = generateUniqueRsidHex8();

  const zip = await JSZip.loadAsync(rawBuffer);
  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  for (const key of Object.keys(zip.files)) {
    if (key.toLowerCase() === "docprops/custom.xml") {
      zip.remove(key);
    }
  }

  let commentsStripped = false;
  if (commentsPolicy === "strip" && !ctx.skipStripComments) {
    commentsStripped = await stripDocxCommentsFromZip(zip);
  } else if (commentsPolicy === "anonymize") {
    const anonAuthor = isClean ? "Revisor" : creator;
    const anonInitials = isClean ? "RV" : deriveAuthorInitials(creator);
    await anonymizeDocxCommentsInZip(zip, anonAuthor, anonInitials);
  }

  const existingCoreFile = zip.file("docProps/core.xml");
  const existingCoreXml = existingCoreFile ? await existingCoreFile.async("string") : null;
  const preservedTitle = extractExistingCoreTitle(existingCoreXml);

  zip.file(
    "docProps/core.xml",
    buildCorePropertiesXml({
      title: preservedTitle,
      creator,
      lastModifiedBy: creator,
      createdIso,
      modifiedIso,
    })
  );
  zip.file(
    "docProps/app.xml",
    buildAppPropertiesXml({
      company,
      totalTimeMinutes,
    })
  );

  await updateSettingsXmlWithNewRsid(zip, newRsidRoot, parser, serializer);

  for (const key of Object.keys(zip.files)) {
    if (!STORY_PART_RE.test(key)) continue;
    const partFile = zip.file(key);
    if (!partFile) continue;
    const doc = parser.parseFromString(sanitizeXmlString(await partFile.async("string")), "application/xml");
    if (stripRsidAttributesInDom(doc)) {
      zip.file(key, serializer.serializeToString(doc));
    }
  }

  await ensurePackagePartsAndRelationships(zip, parser, serializer);

  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return {
    buffer,
    profile: validated.profile,
    total_time_minutes: totalTimeMinutes,
    rsid_root: newRsidRoot,
    comments_policy: commentsPolicy,
    comments_stripped: commentsStripped,
  };
}
