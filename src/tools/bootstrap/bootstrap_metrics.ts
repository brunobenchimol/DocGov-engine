import { existsSync, statSync } from "node:fs";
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
