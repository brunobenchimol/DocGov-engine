import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { writeFileSafeSync } from "../../utils/fs_safe_io.ts";
import type {
  BackgroundCopyFileItem,
  SalvaguardaStatus,
} from "../../types/index.ts";

export function getFileSizeBytes(filePath?: string): number | undefined {
  if (!filePath) return undefined;
  try {
    if (!existsSync(filePath)) return undefined;
    return statSync(filePath).size;
  } catch {
    return undefined;
  }
}

export interface StateArtifactSizeMap {
  structureSizeBytes?: number;
  structuralMapSizeBytes?: number;
  dossieHotspotsSizeBytes?: number;
  fullContentSizeBytes?: number;
}

export function collectStateArtifactSizes(paths: {
  structurePath?: string;
  structuralMapPath?: string;
  dossieHotspotsPath?: string;
  fullContentPath?: string;
}): StateArtifactSizeMap {
  return {
    structureSizeBytes: getFileSizeBytes(paths.structurePath),
    structuralMapSizeBytes: getFileSizeBytes(paths.structuralMapPath),
    dossieHotspotsSizeBytes: getFileSizeBytes(paths.dossieHotspotsPath),
    fullContentSizeBytes: getFileSizeBytes(paths.fullContentPath),
  };
}

export function formatBytesCompact(sizeBytes?: number): string {
  if (typeof sizeBytes !== "number" || !Number.isFinite(sizeBytes) || sizeBytes < 0) {
    return "-";
  }
  return `${sizeBytes} B`;
}

export function countLinesUtf8(text: string): number {
  if (!text) return 0;
  const normalized = text.replace(/\r\n?/g, "\n").trimEnd();
  if (!normalized) return 0;
  return normalized.split("\n").length;
}

export function estimateTokensFromBytes(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.ceil(bytes / 3.0);
}

// Fórmula determinística Tile-512 (sem short-edge shrink; teto de aresta longa 1568 px)
export const VISION_TILE_SIZE_PX = 512;
export const VISION_MAX_LONG_EDGE_PX = 1568;
export const VISION_BASE_TOKENS = 85;
export const VISION_TOKENS_PER_TILE = 170;
// Fallback conservador (3x2 = 6 tiles, equivalente a diagrama 1280x720) quando width/height <= 0 ou ilegíveis
export const VISION_FALLBACK_TOKENS_UNKNOWN_DIMS =
  VISION_BASE_TOKENS + VISION_TOKENS_PER_TILE * 6;

export function estimateImageVisionTokens(width?: number, height?: number): number {
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return VISION_FALLBACK_TOKENS_UNKNOWN_DIMS;
  }
  const maxDim = Math.max(width, height);
  const scale = maxDim > VISION_MAX_LONG_EDGE_PX ? VISION_MAX_LONG_EDGE_PX / maxDim : 1;
  const scaledW = Math.max(1, Math.round(width * scale));
  const scaledH = Math.max(1, Math.round(height * scale));
  const tilesX = Math.ceil(scaledW / VISION_TILE_SIZE_PX);
  const tilesY = Math.ceil(scaledH / VISION_TILE_SIZE_PX);
  return VISION_BASE_TOKENS + VISION_TOKENS_PER_TILE * tilesX * tilesY;
}

export function estimateMediaTokensFromManifest(
  manifest?: ReadonlyArray<{ width: number; height: number }>
): number {
  if (!manifest || manifest.length === 0) return 0;
  let total = 0;
  for (const asset of manifest) {
    total += estimateImageVisionTokens(asset?.width, asset?.height);
  }
  return total;
}

export interface VolumeTelemetry {
  full_content_line_count?: number;
  full_content_ref_bytes?: number;
  est_tokens?: number;
}

/**
 * Calcula linhas exatas e est_tokens (bytes / 3.0) do arquivo de referência integral
 * (`conteudo_integral_*.md` se houve split, senão `mapa_estrutural_*.md`),
 * priorizando o texto já em memória (zero I/O redundante).
 */
export function resolveDocumentVolumeTelemetry(params: {
  transientFullContentMd?: string;
  transientAuditMd?: string;
  fullContentPath?: string;
  structuralMapPath?: string;
}): VolumeTelemetry {
  let refText: string | undefined;
  if (params.fullContentPath) {
    if (params.transientFullContentMd !== undefined) {
      refText = params.transientFullContentMd;
    } else if (existsSync(params.fullContentPath)) {
      try {
        refText = readFileSync(params.fullContentPath, "utf8");
      } catch {
        refText = undefined;
      }
    }
  }
  if (refText === undefined && params.structuralMapPath) {
    if (params.transientAuditMd !== undefined) {
      refText = params.transientAuditMd;
    } else if (existsSync(params.structuralMapPath)) {
      try {
        refText = readFileSync(params.structuralMapPath, "utf8");
      } catch {
        refText = undefined;
      }
    }
  }
  if (refText === undefined) return {};
  const bytes = Buffer.byteLength(refText, "utf8");
  return {
    full_content_line_count: countLinesUtf8(refText),
    full_content_ref_bytes: bytes,
    est_tokens: estimateTokensFromBytes(bytes),
  };
}

export function writeSalvaguardaStatusSnapshot(params: {
  stateDir: string;
  items: BackgroundCopyFileItem[];
  completed: string[];
  failed: Array<{ file: string; error: string }>;
  startedAt: string;
  status: SalvaguardaStatus["status"];
}): void {
  const statusFilePath = resolve(params.stateDir, "salvaguarda_status.json");
  try {
    const data: SalvaguardaStatus = {
      status: params.status,
      totalFiles: params.items.length,
      pendingFiles: params.items
        .map((i) => i.target)
        .filter(
          (f) =>
            !params.completed.includes(f) &&
            !params.failed.some((x) => x.file === f)
        ),
      completedFiles: [...params.completed],
      failedFiles: [...params.failed],
      startedAt: params.startedAt,
      updatedAt: new Date().toISOString(),
    };
    writeFileSafeSync(statusFilePath, JSON.stringify(data, null, 2));
  } catch {
    // Ignora erro de gravação de status para não interromper I/O
  }
}
