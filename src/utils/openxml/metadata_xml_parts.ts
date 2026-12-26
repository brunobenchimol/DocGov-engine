// ============================================================================
// Helpers OpenXML de Partes, Relacionamentos e Higiene de Comentários
// Domínio: core (ADR-E02 — zero cross-domain edges)
// ============================================================================

import JSZip from "jszip";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import {
  sanitizeXmlString,
  getAllElements,
  getDirectChildElements,
  isElementMatch,
} from "../xml/dom_and_tags.ts";

export const CONTENT_TYPES_NS = "http://schemas.openxmlformats.org/package/2006/content-types";
export const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
export const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

export const CORE_CONTENT_TYPE = "application/vnd.openxmlformats-package.core-properties+xml";
export const APP_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.extended-properties+xml";
export const SETTINGS_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml";
export const STYLES_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles";
export const SETTINGS_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings";
export const CORE_REL_TYPE = "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties";
export const APP_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties";
export const CUSTOM_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties";

export const STORY_PART_RE =
  /^(word\/document\.xml|word\/(header|footer)\d*\.xml|word\/footnotes\.xml|word\/endnotes\.xml|word\/comments\.xml)$/i;

const COMMENT_ZIP_PARTS = [
  "word/comments.xml",
  "word/commentsExtended.xml",
  "word/commentsIds.xml",
  "word/commentsExtensible.xml",
  "word/people.xml",
];

const COMMENT_PART_NAMES_LOWER = new Set(COMMENT_ZIP_PARTS.map((p) => `/${p.toLowerCase()}`));
const COMMENT_REL_TARGETS_LOWER = new Set([
  "comments.xml",
  "/word/comments.xml",
  "commentsextended.xml",
  "/word/commentsextended.xml",
  "commentsids.xml",
  "/word/commentsids.xml",
  "commentsextensible.xml",
  "/word/commentsextensible.xml",
  "people.xml",
  "/word/people.xml",
]);

const COMMENT_MARKER_TAGS = ["w:commentRangeStart", "w:commentRangeEnd", "w:commentReference"];

export function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function stripRsidAttributesInDom(root: Node): boolean {
  let modified = false;
  function walk(node: Node): void {
    if (node.nodeType === 1) {
      const el = node as Element;
      const toRemove: string[] = [];
      for (let i = 0; i < el.attributes.length; i++) {
        const attr = el.attributes[i];
        if (attr && /^(?:[A-Za-z0-9_]+:)?rsid/i.test(attr.name)) {
          toRemove.push(attr.name);
        }
      }
      for (const name of toRemove) {
        el.removeAttribute(name);
        modified = true;
      }
    }
    if (node.childNodes) {
      for (let i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i]);
      }
    }
  }
  walk(root);
  return modified;
}

function stripCommentMarkersInDom(doc: Document): boolean {
  let modified = false;
  for (const tag of COMMENT_MARKER_TAGS) {
    const matches = getAllElements(doc, tag);
    for (const el of matches) {
      const parent = el.parentNode;
      if (!parent) continue;
      parent.removeChild(el);
      modified = true;
      if (tag === "w:commentReference" && isElementMatch(parent, "w:r")) {
        const hasContent = Array.from(parent.childNodes).some(
          (child) => child.nodeType === 1 && !isElementMatch(child, "w:rPr")
        );
        if (!hasContent && parent.parentNode) {
          parent.parentNode.removeChild(parent);
        }
      }
    }
  }
  return modified;
}

function nextRelationshipId(existingRels: Element[], preferred?: string): string {
  const used = new Set(existingRels.map((r) => r.getAttribute("Id") || ""));
  if (preferred && !used.has(preferred)) return preferred;
  let maxId = 0;
  for (const id of used) {
    const m = id.match(/^rId(\d+)$/i);
    if (m) maxId = Math.max(maxId, Number.parseInt(m[1], 10));
  }
  return `rId${maxId + 1}`;
}

export function removeOverridesByPartNames(ctDoc: Document, partNamesLower: Set<string>): boolean {
  const root = getAllElements(ctDoc, "Types")[0] ?? ctDoc.documentElement;
  if (!root) return false;
  let modified = false;
  for (const ov of getDirectChildElements(root, "Override")) {
    const pn = (ov.getAttribute("PartName") || "").toLowerCase();
    if (partNamesLower.has(pn)) {
      root.removeChild(ov);
      modified = true;
    }
  }
  return modified;
}

export function ensureOverride(ctDoc: Document, partName: string, contentType: string): void {
  const root = getAllElements(ctDoc, "Types")[0] ?? ctDoc.documentElement;
  if (!root) return;
  const existing = getDirectChildElements(root, "Override").find(
    (ov) => (ov.getAttribute("PartName") || "").toLowerCase() === partName.toLowerCase()
  );
  if (existing) {
    existing.setAttribute("ContentType", contentType);
    return;
  }
  const ov = ctDoc.createElement("Override");
  ov.setAttribute("PartName", partName);
  ov.setAttribute("ContentType", contentType);
  root.appendChild(ov);
}

export function removeRelationshipsMatching(
  relsDoc: Document,
  predicate: (typeAttr: string, targetAttr: string) => boolean
): boolean {
  const root = getAllElements(relsDoc, "Relationships")[0] ?? relsDoc.documentElement;
  if (!root) return false;
  let modified = false;
  for (const rel of getDirectChildElements(root, "Relationship")) {
    const typeAttr = (rel.getAttribute("Type") || "").toLowerCase();
    const targetAttr = (rel.getAttribute("Target") || "").toLowerCase();
    if (predicate(typeAttr, targetAttr)) {
      root.removeChild(rel);
      modified = true;
    }
  }
  return modified;
}

export function ensureRelationship(
  relsDoc: Document,
  relType: string,
  target: string,
  preferredId?: string
): void {
  const root = getAllElements(relsDoc, "Relationships")[0] ?? relsDoc.documentElement;
  if (!root) return;
  const existingRels = getDirectChildElements(root, "Relationship");
  const found = existingRels.find(
    (rel) =>
      rel.getAttribute("Type") === relType ||
      (rel.getAttribute("Target") || "").toLowerCase() === target.toLowerCase()
  );
  if (found) {
    found.setAttribute("Type", relType);
    found.setAttribute("Target", target);
    return;
  }
  const rel = relsDoc.createElement("Relationship");
  rel.setAttribute("Id", nextRelationshipId(existingRels, preferredId));
  rel.setAttribute("Type", relType);
  rel.setAttribute("Target", target);
  root.appendChild(rel);
}

async function removePeoplePartAndRefs(
  zip: JSZip,
  parser: DOMParser,
  serializer: XMLSerializer
): Promise<boolean> {
  let removed = false;
  for (const key of Object.keys(zip.files)) {
    if (key.toLowerCase() === "word/people.xml") {
      zip.remove(key);
      removed = true;
    }
  }
  if (!removed) return false;

  const ctFile = zip.file("[Content_Types].xml");
  if (ctFile) {
    const ctDoc = parser.parseFromString(sanitizeXmlString(await ctFile.async("string")), "application/xml");
    if (removeOverridesByPartNames(ctDoc, new Set(["/word/people.xml"]))) {
      zip.file("[Content_Types].xml", serializer.serializeToString(ctDoc));
    }
  }
  const relsFile = zip.file("word/_rels/document.xml.rels");
  if (relsFile) {
    const relsDoc = parser.parseFromString(sanitizeXmlString(await relsFile.async("string")), "application/xml");
    if (
      removeRelationshipsMatching(
        relsDoc,
        (type, target) => type.includes("/people") || target === "people.xml" || target === "/word/people.xml"
      )
    ) {
      zip.file("word/_rels/document.xml.rels", serializer.serializeToString(relsDoc));
    }
  }
  return true;
}

export async function stripDocxCommentsFromZip(zip: JSZip): Promise<boolean> {
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  let modified = false;

  const targetsLower = new Set(COMMENT_ZIP_PARTS.map((p) => p.toLowerCase()));
  for (const key of Object.keys(zip.files)) {
    if (targetsLower.has(key.toLowerCase())) {
      zip.remove(key);
      modified = true;
    }
  }

  const ctFile = zip.file("[Content_Types].xml");
  if (ctFile) {
    const ctDoc = parser.parseFromString(sanitizeXmlString(await ctFile.async("string")), "application/xml");
    if (removeOverridesByPartNames(ctDoc, COMMENT_PART_NAMES_LOWER)) {
      zip.file("[Content_Types].xml", serializer.serializeToString(ctDoc));
      modified = true;
    }
  }

  const relsFile = zip.file("word/_rels/document.xml.rels");
  if (relsFile) {
    const relsDoc = parser.parseFromString(sanitizeXmlString(await relsFile.async("string")), "application/xml");
    if (
      removeRelationshipsMatching(
        relsDoc,
        (type, target) =>
          type.includes("/comments") ||
          type.includes("/people") ||
          COMMENT_REL_TARGETS_LOWER.has(target)
      )
    ) {
      zip.file("word/_rels/document.xml.rels", serializer.serializeToString(relsDoc));
      modified = true;
    }
  }

  for (const key of Object.keys(zip.files)) {
    if (!STORY_PART_RE.test(key) || key.toLowerCase() === "word/comments.xml") continue;
    const partFile = zip.file(key);
    if (!partFile) continue;
    const doc = parser.parseFromString(sanitizeXmlString(await partFile.async("string")), "application/xml");
    if (stripCommentMarkersInDom(doc)) {
      zip.file(key, serializer.serializeToString(doc));
      modified = true;
    }
  }

  return modified;
}

export async function stripDocxCommentsFromBuffer(rawBuffer: Buffer): Promise<{
  buffer: Buffer;
  stripped: boolean;
}> {
  const zip = await JSZip.loadAsync(rawBuffer);
  const stripped = await stripDocxCommentsFromZip(zip);
  if (!stripped) return { buffer: rawBuffer, stripped: false };
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return { buffer, stripped: true };
}

export async function anonymizeDocxCommentsInZip(
  zip: JSZip,
  author: string,
  initials: string
): Promise<boolean> {
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  let modified = await removePeoplePartAndRefs(zip, parser, serializer);

  const commentsFile = zip.file("word/comments.xml");
  if (!commentsFile) return modified;

  const commentsDoc = parser.parseFromString(
    sanitizeXmlString(await commentsFile.async("string")),
    "application/xml"
  );
  for (const el of getAllElements(commentsDoc, "w:comment")) {
    el.setAttribute("w:author", author);
    el.setAttribute("w:initials", initials);
    modified = true;
  }
  stripRsidAttributesInDom(commentsDoc);
  zip.file("word/comments.xml", serializer.serializeToString(commentsDoc));
  return true;
}
