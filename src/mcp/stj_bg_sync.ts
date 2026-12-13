// ============================================================================
// Ciclo de Vida de Sincronizacao STJ em Background no Servidor MCP
// docgov-engine v1.7.14 — src/mcp/stj_bg_sync.ts
// ============================================================================

import { closeAllStjStores } from "../tools/juris/providers/stj_sqlite_store.ts";
import { runFullSync } from "../tools/juris/providers/stj_sync_worker.ts";
import { flushPendingWrites } from "../utils/fs_safe_io.ts";

export function isMcpStjBgSyncEnabled(): boolean {
  return (
    !process.env.DOCGOV_STJ_BASE_URL?.trim() &&
    process.env.DOCGOV_DISABLE_BG_SYNC !== "1" &&
    process.env.CI !== "true" &&
    process.env.NODE_ENV !== "test"
  );
}

export function attachMcpBgSyncLifecycle(server: { oninitialized?: () => void }) {
  const abortController = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let tornDown = false;

  server.oninitialized = () => {
    if (tornDown || !isMcpStjBgSyncEnabled()) return;
    timer = setTimeout(() => {
      timer = null;
      if (tornDown || abortController.signal.aborted) return;
      void runFullSync({ signal: abortController.signal }).catch(() => {});
    }, 1500);
    timer.unref?.();
  };

  return (exitAfterFlush: boolean) => {
    if (!tornDown) {
      tornDown = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      abortController.abort();
      closeAllStjStores();
    }
    const p = flushPendingWrites();
    if (exitAfterFlush) void p.finally(() => process.exit(0));
  };
}
