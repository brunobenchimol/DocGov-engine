// ============================================================================
// Hook Observador HTTP Opcional para Diagnóstico (`juris:probe`)
// docgov-engine — providers/http_observer.ts
// ============================================================================

export interface JurisHttpObservation {
  url: string;
  method: string;
  status: number;
  latencyMs: number;
  requestBytes: number;
  responseBytes: number;
  contentType?: string;
  transport: "fetch" | "legacy_http1" | "direct_fetch";
  ok: boolean;
  error: string | null;
  rawBody?: string;
}

export interface JurisHttpObserverOptions {
  captureBody?: boolean;
  maxBodyBytes?: number;
}

export type JurisHttpObserver = (event: JurisHttpObservation) => void;

export interface JurisHttpObserverSnapshot {
  observer: JurisHttpObserver | null;
  options: JurisHttpObserverOptions;
}

let activeHttpObserver: JurisHttpObserver | null = null;
let activeHttpObserverOptions: JurisHttpObserverOptions = {};

export function sliceUtf8Safe(input: string, maxBytes: number): string {
  if (maxBytes <= 0 || !input) return "";
  const buf = Buffer.from(input, "utf8");
  if (buf.length <= maxBytes) return input;
  let end = maxBytes;
  while (end > 0 && (buf[end]! & 0xc0) === 0x80) end--;
  return buf.subarray(0, end).toString("utf8");
}

function isBinaryContentType(contentType?: string): boolean {
  if (!contentType) return false;
  return /application\/(?:pdf|zip|octet-stream)|image\/|audio\/|video\//i.test(contentType);
}

/**
 * Registra (ou remove) o observador HTTP opcional para diagnóstico (`juris:probe`).
 * Retorna snapshot anterior para restauração segura em bloco `finally`.
 */
export function setJurisHttpObserver(
  observer: JurisHttpObserver | null,
  options: JurisHttpObserverOptions = {}
): JurisHttpObserverSnapshot {
  const prev: JurisHttpObserverSnapshot = {
    observer: activeHttpObserver,
    options: { ...activeHttpObserverOptions },
  };
  activeHttpObserver = observer;
  activeHttpObserverOptions = observer ? { ...options } : {};
  return prev;
}

/**
 * Restaura um snapshot devolvido por `setJurisHttpObserver`.
 */
export function restoreJurisHttpObserver(snapshot: JurisHttpObserverSnapshot): void {
  activeHttpObserver = snapshot.observer;
  activeHttpObserverOptions = { ...snapshot.options };
}

/**
 * Emite telemetria HTTP opcional para o observador ativo (no-op quando desativado).
 * Nunca lança exceção nem acopla o transporte ao CLI de diagnóstico.
 */
export function notifyJurisHttpObserver(
  event: Omit<JurisHttpObservation, "rawBody">,
  rawBodySource?: string | Uint8Array | null
): void {
  if (!activeHttpObserver) return;
  try {
    let rawBody: string | undefined;
    if (
      activeHttpObserverOptions.captureBody &&
      rawBodySource !== undefined &&
      rawBodySource !== null &&
      !isBinaryContentType(event.contentType)
    ) {
      const maxBytes = Math.max(0, activeHttpObserverOptions.maxBodyBytes ?? 1024);
      const asString =
        typeof rawBodySource === "string"
          ? rawBodySource
          : Buffer.from(rawBodySource).toString("utf8");
      rawBody = sliceUtf8Safe(asString, maxBytes);
    }
    activeHttpObserver(rawBody !== undefined ? { ...event, rawBody } : { ...event });
  } catch {
    // Observer nunca interfere no transporte HTTP
  }
}
