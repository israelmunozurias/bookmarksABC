import { buildScanQueue, scanQueue } from "./utils/scanQueue";
import { artistAuditAlarm, artistRetryAlarm, auditArtists, createArtistSync, ensureArtistAlarm } from "./utils/artistSync";
import { artistAuditCommand } from "./types/artistAudit";
import { backupAlarm, backupStatusKey, driveBackup } from "./utils/driveBackup";
import { isLibraryFilters } from "./types/bookmark";
import {
  DEAD_URL_SCAN_ALARM_NAME,
  DEAD_URL_SCAN_PROTOCOL_VERSION,
  createEmptyDeadUrlScanState,
  DEAD_URL_SCAN_STORAGE_KEY,
} from "./types/deadUrlScan";
import type { DeadUrlScanScope, DeadUrlScanState } from "./types/deadUrlScan";

const PROGRESS_INTERVAL_MS = 750;

// Serialize control messages from multiple tabs, never the network requests.
let commands = Promise.resolve();
function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const next = commands.then(operation);
  commands = next.then(() => {}, () => {});
  return next;
}

let activeScan: {
  stop: () => Promise<void>;
  dismiss: (id: string) => Promise<void>;
  invalidate: () => void;
} | null = null;

const readScanState = async (): Promise<DeadUrlScanState> => {
  const stored = await chrome.storage.local.get(DEAD_URL_SCAN_STORAGE_KEY);
  return (
    (stored[DEAD_URL_SCAN_STORAGE_KEY] as DeadUrlScanState | undefined) ??
    createEmptyDeadUrlScanState()
  );
};

const saveScanState = async (state: DeadUrlScanState): Promise<void> => {
  await chrome.storage.local.set({ [DEAD_URL_SCAN_STORAGE_KEY]: state });
};

function dismiss(state: DeadUrlScanState, id: string) {
  if (!state.results[id]) return;
  delete state.results[id];
  (state.dismissedBookmarkIds ??= []).push(id);
}

const checkedIds = (state: DeadUrlScanState) =>
  new Set(state.checkedBookmarkIds ?? state.bookmarkIds.slice(0, state.nextIndex));

async function prepareQueue(state: DeadUrlScanState, ids: string[]) {
  const queue = buildScanQueue(await chrome.bookmarks.getTree(), ids);
  const checked = checkedIds(state);
  const dismissed = new Set(state.dismissedBookmarkIds);
  state.bookmarkIds = queue.map(item => item.id);
  const pending = queue.filter(item => {
    if (dismissed.has(item.id)) checked.add(item.id);
    return !checked.has(item.id);
  });
  state.checkedBookmarkIds = Array.from(checked);
  state.nextIndex = queue.length - pending.length;
  return pending;
}

function launchScan(state: DeadUrlScanState, pending: ReturnType<typeof buildScanQueue>) {
  let controller = new AbortController();
  let stopping = false;
  let stale = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writes = Promise.resolve();
  let writeError: unknown;

  // The service worker is the sole writer. Each checkpoint includes every
  // completed ID, even when an older, slower request is still outstanding.
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    writes = writes.then(() => saveScanState(state));
    return writes;
  };

  const run = async () => {
    try {
      do {
        if (stale) {
          // Coalesce bookmark events from bulk moves. Rebuild only pending work.
          await new Promise(resolve => setTimeout(resolve, 100));
          if (stopping) break;
          stale = false;
          controller = new AbortController();
          pending = await prepareQueue(state, state.bookmarkIds);
        }
        await scanQueue(pending, controller.signal, (items, result) => {
          const checkedAt = new Date().toISOString();
          for (const { id, url } of items) {
            if (result === "unavailable") state.results[id] = { url, checkedAt };
            else delete state.results[id];
            if (result === "unknown") (state.unverifiedBookmarkIds ??= []).push(id);
            state.checkedBookmarkIds!.push(id);
            state.nextIndex++;
          }
          if (timer === undefined) {
            timer = setTimeout(() => {
              void flush().catch(error => {
                writeError = error;
                controller.abort();
              });
            }, PROGRESS_INTERVAL_MS);
          }
        });
        if (writeError) throw writeError;
      } while (stale && !stopping);
      state.status = stopping ? "stopped" : "complete";
      await flush();
    } catch (error) {
      clearTimeout(timer);
      controller.abort();
      // If a checkpoint exceeded quota, preserve the last recoverable cursor.
      await writes.catch(() => {});
      const saved = await readScanState();
      saved.status = "stopped";
      saved.error = error instanceof Error ? error.message : "Falló el escaneo.";
      await saveScanState(saved);
    } finally {
      activeScan = null;
      await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
    }
  };

  const done = run();
  activeScan = {
    async stop() {
      stopping = true;
      controller.abort();
      await done;
    },
    async dismiss(id) {
      dismiss(state, id);
      await flush();
    },
    invalidate() {
      stale = true;
      controller.abort();
    },
  };
}

async function startScan(bookmarkIds: string[], scope: DeadUrlScanScope) {
  await activeScan?.stop();
  let state = await readScanState();
  // Starting a new scan after completion is a fresh run.
  // Paused scans still resume from their completed IDs.
  if (state.status === "complete") state = createEmptyDeadUrlScanState();
  const pending = await prepareQueue(state, bookmarkIds);
  state.scope = scope;
  state.error = null;
  state.status = pending.length ? "running" : "complete";
  if (pending.length) {
    await chrome.alarms.create(DEAD_URL_SCAN_ALARM_NAME, { periodInMinutes: 0.5 });
  }
  await saveScanState(state);
  if (pending.length) launchScan(state, pending);
  return { scope, total: state.bookmarkIds.length };
}

async function stopScan() {
  if (activeScan) return activeScan.stop();
  const state = await readScanState();
  if (state.status === "running") {
    await saveScanState({ ...state, status: "stopped" });
  }
  await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
}

async function resetScan() {
  if (activeScan || (await readScanState()).status === "running") {
    throw new Error("Detén el escaneo antes de reiniciar la búsqueda.");
  }
  await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
  await saveScanState(createEmptyDeadUrlScanState());
}

async function dismissBookmark(id: string) {
  if (activeScan) return activeScan.dismiss(id);
  const state = await readScanState();
  dismiss(state, id);
  await saveScanState(state);
}

async function recoverScan() {
  if (activeScan) return;
  const state = await readScanState();
  if (state.status === "running" && state.scope) {
    await startScan(state.bookmarkIds, state.scope);
    return;
  }
  await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
}

const checkArtists = createArtistSync(auditArtists);
function reportArtistError(error: unknown) {
  console.error("No se pudo completar el registro de artistas", error);
}
function syncArtists() {
  void checkArtists().catch(reportArtistError);
}
function bookmarksChanged() {
  activeScan?.invalidate();
  syncArtists();
}
chrome.bookmarks.onCreated.addListener(syncArtists);
chrome.bookmarks.onRemoved.addListener(bookmarksChanged);
chrome.bookmarks.onMoved.addListener(bookmarksChanged);
chrome.bookmarks.onChanged.addListener(bookmarksChanged);
chrome.bookmarks.onImportEnded?.addListener(syncArtists);

// The worker can wake up without an install or startup event.
void ensureArtistAlarm().catch(reportArtistError);

async function checkDrive() {
  const stored = await chrome.storage.local.get(backupStatusKey);
  if (stored[backupStatusKey]?.folder) await driveBackup('check');
}

function reportBackupError(error: unknown) {
  console.error('No se pudo verificar el respaldo de Google Drive', error);
}

chrome.runtime.onInstalled.addListener((details) => {
  void checkDrive().catch(reportBackupError);
  syncArtists();
  if (details.reason === "install") {
    void chrome.tabs.create({ url: chrome.runtime.getURL("index.html") });
  } else {
    void enqueue(recoverScan);
  }
});

chrome.runtime.onStartup.addListener(() => {
  void checkDrive().catch(reportBackupError);
  syncArtists();
  void enqueue(stopScan).catch((error: unknown) =>
    console.error("No se pudo detener el escaneo al iniciar Chrome:", error),
  );
});

chrome.action.onClicked.addListener(() => {
  void checkDrive().catch(reportBackupError);
  void chrome.tabs.create({ url: chrome.runtime.getURL("index.html") });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === backupAlarm) void driveBackup('automatic').catch(reportBackupError);
  if (alarm.name === artistAuditAlarm || alarm.name === artistRetryAlarm) syncArtists();
  if (alarm.name === DEAD_URL_SCAN_ALARM_NAME && !activeScan) {
    void enqueue(recoverScan);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const command = message as {
    type?: string;
    bookmarkId?: string;
    bookmarkIds?: unknown;
    scope?: unknown;
  };
  if (command.type === artistAuditCommand) {
    void checkArtists().then(sendResponse, error => sendResponse({
      checkedAt: Date.now(), error: error instanceof Error ? error.message : String(error),
    }));
    return true;
  }
  if (command.type === "dead-url-scan/handshake") {
    sendResponse({ ok: true, protocolVersion: DEAD_URL_SCAN_PROTOCOL_VERSION });
    return false;
  }
  let operation: Promise<void | { scope: DeadUrlScanScope; total: number }>;
  if (command.type === "dead-url-scan/dismiss") {
    const id = command.bookmarkId;
    if (typeof id !== "string" || !id) {
      sendResponse({ ok: false, error: "Falta el identificador del favorito." });
      return false;
    }
    operation = enqueue(() => dismissBookmark(id));
  } else if (command.type === "dead-url-scan/reset") {
    operation = enqueue(resetScan);
  } else if (command.type === "dead-url-scan/start") {
    if (
      !Array.isArray(command.bookmarkIds) ||
      !command.bookmarkIds.every((bookmarkId) => typeof bookmarkId === "string")
    ) {
      sendResponse({
        ok: false,
        error: "La lista de favoritos para escanear no es válida.",
      });
      return false;
    }
    if (
      typeof command.scope !== "object" ||
      command.scope === null ||
      !("folderId" in command.scope) ||
      typeof command.scope.folderId !== "string" ||
      !("searchQuery" in command.scope) ||
      typeof command.scope.searchQuery !== "string" ||
      !("domain" in command.scope) ||
      (typeof command.scope.domain !== "string" &&
        command.scope.domain !== null)
    ) {
      sendResponse({ ok: false, error: "El filtro del escaneo no es válido." });
      return false;
    }
    const { bookmarkIds } = command;
    const filter: DeadUrlScanScope = {
      folderId: command.scope.folderId,
      searchQuery: command.scope.searchQuery,
      domain: command.scope.domain,
    };
    if ("filters" in command.scope) {
      if (!isLibraryFilters(command.scope.filters)) {
        sendResponse({ ok: false, error: "Los filtros de favoritos no son válidos." });
        return false;
      }
      filter.filters = command.scope.filters;
    }
    operation = enqueue(() => startScan(bookmarkIds, filter));
  } else if (command.type === "dead-url-scan/stop") {
    operation = enqueue(stopScan);
  } else {
    return false;
  }

  void operation
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error: unknown) => sendResponse({
      ok: false,
      error: error instanceof Error ? error.message : "No se pudo actualizar el escaneo.",
    }));
  return true;
});
