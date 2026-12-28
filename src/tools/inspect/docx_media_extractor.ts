// ============================================================================
// Extração Filtrada de Mídia Embarcada word/media/* em DOCX (Bug E — v2.0.8)
// Zero dependência externa: lê dimensões binárias PNG/JPEG/GIF/BMP diretamente
// ============================================================================

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import type JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";
import type { ExtractedPdfImageAsset } from "../../types/index.ts";
import { MAX_EXTRACTED_IMAGES_PER_DOC } from "../../utils/pdf/image_extractor.ts";
import { resolveAssetsDirForDoc } from "../../utils/pdf/forensic_cross_audit.ts";

export interface DocxMediaExtractionResult {
  extracted_images_manifest: Array<Omit<ExtractedPdfImageAsset, "png_data">>;
  skipped_decorative_images_count: number;
}

const MIN_IMG_DIM = 120;
const MIN_IMG_AREA = 20_000;
const MIN_IMG_BYTES = 2_048;

function normalizeMediaTarget(rawTarget: string): string | null {
  const clean = (rawTarget || "").trim().replace(/\\/g, "/");
  if (!clean || /^https?:\/\//i.test(clean)) return null;
  const idx = clean.toLowerCase().indexOf("media/");
  if (idx === -1) return null;
  return `word/${clean.slice(idx).replace(/^\/+/, "")}`;
}

function readImageDimensions(buf: Buffer): { width: number; height: number } {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 10 && buf.subarray(0, 3).toString("ascii") === "GIF") {
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  if (buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return { width: Math.abs(buf.readInt32LE(18)), height: Math.abs(buf.readInt32LE(22)) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0xd9) {
        i += 2;
        continue;
      }
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + segLen;
    }
  }
  return { width: 0, height: 0 };
}

function parseRelationships(xmlStr: string): Map<string, string> {
  const map = new Map<string, string>();
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlStr, "application/xml");
  const rels = doc.getElementsByTagName("Relationship");
  for (let i = 0; i < rels.length; i++) {
    const el = rels[i];
    const id = el.getAttribute("Id") || "";
    const target = el.getAttribute("Target") || "";
    const norm = normalizeMediaTarget(target);
    if (id && norm) map.set(id, norm);
  }
  return map;
}

function collectBackgroundRelIds(docXml: string): Set<string> {
  const bgIds = new Set<string>();
  const bgBlockRe = /<(?:w|v):background\b[\s\S]*?(?:\/>|<\/(?:w|v):background>)/gi;
  let m: RegExpExecArray | null;
  while ((m = bgBlockRe.exec(docXml)) !== null) {
    const ridRe = /r:(?:id|embed)="([^"]+)"/gi;
    let rm: RegExpExecArray | null;
    while ((rm = ridRe.exec(m[0])) !== null) {
      bgIds.add(rm[1]);
    }
  }
  return bgIds;
}

export async function extractAndMaterializeDocxMedia(params: {
  zip: JSZip;
  outDir: string;
  baseStem: string;
  inScope?: boolean;
  skipOutputWrite?: boolean;
}): Promise<DocxMediaExtractionResult> {
  const { zip, outDir, baseStem, inScope, skipOutputWrite } = params;
  const docRelsFile = zip.file("word/_rels/document.xml.rels");
  if (!docRelsFile) {
    return { extracted_images_manifest: [], skipped_decorative_images_count: 0 };
  }

  let docRels: Map<string, string>;
  try {
    docRels = parseRelationships(await docRelsFile.async("string"));
  } catch {
    return { extracted_images_manifest: [], skipped_decorative_images_count: 0 };
  }
  if (docRels.size === 0) {
    return { extracted_images_manifest: [], skipped_decorative_images_count: 0 };
  }

  // Coleta imagens de header/footer para ignorar exclusivas de cabeçalho/rodapé
  const headerFooterTargets = new Set<string>();
  for (const name of Object.keys(zip.files)) {
    if (/^word\/_rels\/(?:header|footer)\d*\.xml\.rels$/i.test(name)) {
      try {
        const hfRels = parseRelationships(await zip.file(name)!.async("string"));
        for (const t of hfRels.values()) headerFooterTargets.add(t.toLowerCase());
      } catch {
        // Ignora rel malformado
      }
    }
  }

  // Ignora rIds referenciados em <w:background> / <v:background>
  const bgTargets = new Set<string>();
  const docXmlFile = zip.file("word/document.xml");
  if (docXmlFile) {
    try {
      const bgIds = collectBackgroundRelIds(await docXmlFile.async("string"));
      for (const id of bgIds) {
        const t = docRels.get(id);
        if (t) bgTargets.add(t.toLowerCase());
      }
    } catch {
      // Ignora erro de parse
    }
  }

  const manifest: Array<Omit<ExtractedPdfImageAsset, "png_data">> = [];
  const seenSha = new Set<string>();
  const bodyTargets = Array.from(new Set(docRels.values()));
  let skippedDecorative = 0;

  const targetDirInfo = skipOutputWrite
    ? null
    : resolveAssetsDirForDoc({ outDir, inScope, baseStem });

  for (const target of bodyTargets) {
    const lowerTarget = target.toLowerCase();
    if (bgTargets.has(lowerTarget)) {
      skippedDecorative++;
      continue;
    }
    if (headerFooterTargets.has(lowerTarget)) {
      skippedDecorative++;
      continue;
    }

    const entry = zip.file(target) ?? zip.file(Object.keys(zip.files).find((k) => k.toLowerCase() === lowerTarget) || "");
    if (!entry) continue;

    let buf: Buffer;
    try {
      buf = await entry.async("nodebuffer");
    } catch {
      continue;
    }

    const { width, height } = readImageDimensions(buf);
    const isTooSmallByBytes = buf.length < MIN_IMG_BYTES;
    const isTooSmallByDim =
      width > 0 && height > 0 && (width < MIN_IMG_DIM || height < MIN_IMG_DIM || width * height < MIN_IMG_AREA);

    if (isTooSmallByBytes || isTooSmallByDim) {
      skippedDecorative++;
      continue;
    }

    const sha256 = createHash("sha256").update(buf).digest("hex");
    if (seenSha.has(sha256)) continue;
    seenSha.add(sha256);

    if (manifest.length >= MAX_EXTRACTED_IMAGES_PER_DOC) break;

    const assetIdx = manifest.length + 1;
    const ext = (extname(target) || ".png").toLowerCase();
    const fileName = `img_${String(assetIdx).padStart(2, "0")}${ext}`;
    let savedPath: string | undefined;

    if (targetDirInfo) {
      if (!existsSync(targetDirInfo.assetsDir)) {
        mkdirSync(targetDirInfo.assetsDir, { recursive: true });
      }
      const absPath = join(targetDirInfo.assetsDir, fileName);
      writeFileSync(absPath, buf);
      savedPath = targetDirInfo.useRelativePath
        ? relative(targetDirInfo.caseOrOutRoot, absPath).replace(/\\/g, "/")
        : absPath;
    }

    manifest.push({
      page: 1,
      asset_index: assetIdx,
      asset_id: `ASSET_IMG_${String(assetIdx).padStart(2, "0")}`,
      page_class: "EMBEDDED_VISUAL_ASSET",
      coverage_pct: 0,
      width,
      height,
      sha256,
      ...(savedPath ? { saved_path: savedPath } : {}),
    });
  }

  return {
    extracted_images_manifest: manifest,
    skipped_decorative_images_count: skippedDecorative,
  };
}
