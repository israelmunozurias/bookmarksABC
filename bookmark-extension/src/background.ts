import { getAllBookmarkNodes } from './utils/bookmarkUtils';
import { checkUrlAvailability, runWithConcurrency } from './utils/urlAvailability';
import type { UrlAvailabilityMethod } from './utils/urlAvailability';
import {
  DEAD_URL_SCAN_ALARM_NAME,
  DEAD_URL_SCAN_PROTOCOL_VERSION,
  createEmptyDeadUrlScanState,
  DEAD_URL_SCAN_STORAGE_KEY,
} from './types/deadUrlScan';
import type { DeadUrlScanScope, DeadUrlScanState } from './types/deadUrlScan';

const BATCH_SIZE = 12;
const SCAN_CONCURRENCY = 6;
const SCAN_RECOVERY_DELAY_MS = 30_000;
const SCAN_METHOD_PREFERENCES_KEY = 'dead_url_scan_method_preferences';

let stopRequested = false;
let currentBatch: Promise<void> | null = null;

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

const readScanMethodPreferences = async (): Promise<
  Map<string, UrlAvailabilityMethod>
> => {
  const stored = await chrome.storage.local.get(SCAN_METHOD_PREFERENCES_KEY);
  const value: unknown = stored[SCAN_METHOD_PREFERENCES_KEY];
  const preferences = new Map<string, UrlAvailabilityMethod>();
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return preferences;
  }
  for (const [origin, method] of Object.entries(value)) {
    if (method === 'HEAD') preferences.set(origin, method);
  }
  return preferences;
};

const getDeadFolderContainerIds = (
  tree: chrome.bookmarks.BookmarkTreeNode[],
): Set<string> => {
  const folderIds = new Set<string>();
  const stack = tree.map((node) => ({ node, insideDeadFolder: false }));
  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry || entry.node.url) continue;
    const title = entry.node.title
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase();
    const insideDeadFolder = entry.insideDeadFolder || title === 'caidos';
    if (insideDeadFolder) folderIds.add(entry.node.id);
    for (const child of entry.node.children ?? []) {
      stack.push({ node: child, insideDeadFolder });
    }
  }
  return folderIds;
};

const getBookmarkQueue = async (bookmarkIds: string[]): Promise<string[]> => {
  const tree = await chrome.bookmarks.getTree();
  const deadFolderIds = getDeadFolderContainerIds(tree);
  const requestedIds = new Set(bookmarkIds);
  return getAllBookmarkNodes(tree)
    .filter((bookmark) => requestedIds.has(bookmark.id))
    .filter((bookmark) => !deadFolderIds.has(bookmark.parentId ?? ''))
    .filter((bookmark) => {
      try {
        const url = new URL(bookmark.url ?? '');
        return url.protocol === 'http:' || url.protocol === 'https:';
      } catch {
        return false;
      }
    })
    .sort((a, b) => (a.dateAdded ?? 0) - (b.dateAdded ?? 0))
    .map((bookmark) => bookmark.id);
};

const saveScanError = async (error: unknown): Promise<void> => {
  const state = await readScanState();
  await saveScanState({
    ...state,
    status: 'stopped',
    error: error instanceof Error ? error.message : 'Falló el escaneo en segundo plano.',
  });
  await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
};

const runScanBatch = async (
  methodPreferences: Map<string, UrlAvailabilityMethod>,
): Promise<void> => {
  const state = await readScanState();
  if (state.status !== 'running') return;
  await chrome.alarms.create(DEAD_URL_SCAN_ALARM_NAME, {
    when: Date.now() + SCAN_RECOVERY_DELAY_MS,
  });

  const batchIds = state.bookmarkIds.slice(
    state.nextIndex,
    state.nextIndex + BATCH_SIZE,
  );
  const tree = await chrome.bookmarks.getTree();
  const deadFolderIds = getDeadFolderContainerIds(tree);
  const dismissedBookmarkIds = new Set(state.dismissedBookmarkIds ?? []);
  const batchBookmarks = batchIds.length > 0
    ? await chrome.bookmarks.get(batchIds)
    : [];
  const candidates: { id: string; url: string }[] = [];
  for (const bookmark of batchBookmarks) {
    if (
      bookmark.url &&
      !deadFolderIds.has(bookmark.parentId ?? '') &&
      !dismissedBookmarkIds.has(bookmark.id)
    ) {
      candidates.push({ id: bookmark.id, url: bookmark.url });
    }
  }

  const batchResults = new Map<
    string,
    DeadUrlScanState['results'][string] | null
  >();
  await runWithConcurrency(candidates, SCAN_CONCURRENCY, async (bookmark) => {
    const origin = new URL(bookmark.url).origin;
    const check = await checkUrlAvailability(
      bookmark.url,
      methodPreferences.get(origin) ?? 'GET',
    );
    if (check.method === 'HEAD') {
      methodPreferences.set(origin, 'HEAD');
    } else if (check.method === 'GET') {
      methodPreferences.delete(origin);
    }
    const availability = check.availability;
    if (availability === 'unavailable') {
      batchResults.set(bookmark.id, {
        url: bookmark.url,
        checkedAt: new Date().toISOString(),
      });
    } else if (availability === 'available') {
      batchResults.set(bookmark.id, null);
    }
  });
  await chrome.storage.local.set({
    [SCAN_METHOD_PREFERENCES_KEY]: Object.fromEntries(methodPreferences),
  });

  const latestState = await readScanState();
  const dismissedIds = new Set(latestState.dismissedBookmarkIds ?? []);
  const results = { ...latestState.results };
  for (const [bookmarkId, result] of batchResults) {
    if (result === null || dismissedIds.has(bookmarkId)) {
      delete results[bookmarkId];
    } else {
      results[bookmarkId] = result;
    }
  }

  const nextIndex = Math.min(
    state.nextIndex + batchIds.length,
    latestState.bookmarkIds.length,
  );
  const status = stopRequested
    ? 'stopped'
    : nextIndex >= latestState.bookmarkIds.length
      ? 'complete'
      : 'running';
  const checkedBookmarkIds = new Set(latestState.checkedBookmarkIds ?? []);
  for (const bookmarkId of batchIds) checkedBookmarkIds.add(bookmarkId);
  await saveScanState({
    ...latestState,
    status,
    nextIndex,
    checkedBookmarkIds: Array.from(checkedBookmarkIds),
    results,
    error: null,
  });

  if (status === 'running') {
    await chrome.alarms.create(DEAD_URL_SCAN_ALARM_NAME, {
      when: Date.now() + SCAN_RECOVERY_DELAY_MS,
    });
  } else {
    await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
  }
};

const processScanQueue = async (): Promise<void> => {
  if (currentBatch) return currentBatch;
  currentBatch = (async () => {
    const methodPreferences = await readScanMethodPreferences();
    let state = await readScanState();
    while (state.status === 'running' && !stopRequested) {
      await runScanBatch(methodPreferences);
      state = await readScanState();
    }
  })()
    .catch(async (error: unknown) => {
      await saveScanError(error);
    })
    .finally(() => {
      currentBatch = null;
    });
  return currentBatch;
};

const startScan = async (
  bookmarkIds: string[],
  scope: DeadUrlScanScope,
): Promise<{ scope: DeadUrlScanScope; total: number }> => {
  let state = await readScanState();
  if (state.status === 'running') {
    stopRequested = true;
    await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
    if (currentBatch) await currentBatch;
    state = await readScanState();
    if (state.status === 'running') {
      state = { ...state, status: 'stopped' };
      await saveScanState(state);
    }
  }
  if (state.status === 'complete') {
    throw new Error('Reinicia la búsqueda antes de iniciar otro escaneo.');
  }

  const checkedBookmarkIds = new Set(
    state.checkedBookmarkIds ?? state.bookmarkIds.slice(0, state.nextIndex),
  );
  const currentQueue = await getBookmarkQueue(bookmarkIds);
  const alreadyCheckedInScope = currentQueue.filter((bookmarkId) =>
    checkedBookmarkIds.has(bookmarkId),
  );
  const nextBookmarkIds = [
    ...alreadyCheckedInScope,
    ...currentQueue.filter((bookmarkId) => !checkedBookmarkIds.has(bookmarkId)),
  ];
  const nextIndex = alreadyCheckedInScope.length;
  stopRequested = false;
  const nextState: DeadUrlScanState = {
    ...state,
    status: nextIndex >= nextBookmarkIds.length ? 'complete' : 'running',
    bookmarkIds: nextBookmarkIds,
    nextIndex,
    checkedBookmarkIds: Array.from(checkedBookmarkIds),
    scope,
    error: null,
  };
  await saveScanState(nextState);
  if (nextState.status === 'running') void processScanQueue();
  return { scope, total: nextState.bookmarkIds.length };
};

const stopScan = async (): Promise<void> => {
  stopRequested = true;
  await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
  if (currentBatch) {
    await currentBatch;
    return;
  }
  const state = await readScanState();
  if (state.status === 'running') {
    await saveScanState({ ...state, status: 'stopped' });
  }
};

const pauseScanAtBrowserStartup = async (): Promise<void> => {
  stopRequested = true;
  await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
  const state = await readScanState();
  if (state.status === 'running') {
    await saveScanState({ ...state, status: 'stopped' });
  }
};

const dismissBookmark = async (bookmarkId: string): Promise<void> => {
  if (currentBatch) await currentBatch;
  const state = await readScanState();
  const results = { ...state.results };
  delete results[bookmarkId];
  const dismissedBookmarkIds = new Set(state.dismissedBookmarkIds ?? []);
  dismissedBookmarkIds.add(bookmarkId);
  await saveScanState({
    ...state,
    results,
    dismissedBookmarkIds: Array.from(dismissedBookmarkIds),
  });
};

chrome.runtime.onInstalled.addListener((details) => {
  void readScanState()
    .then(async (state) => {
      if (
        !state.bookmarkIds.length &&
        !(state.checkedBookmarkIds?.length) &&
        !state.scope &&
        !Object.keys(state.results).length
      ) {
        await saveScanState(createEmptyDeadUrlScanState());
      }
    })
    .catch((error: unknown) => console.error('No se pudo inicializar el escaneo:', error));

  if (details.reason === 'install') {
    void chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
  }
});

chrome.runtime.onStartup.addListener(() => {
  void pauseScanAtBrowserStartup().catch((error: unknown) =>
    console.error('No se pudo detener el escaneo al iniciar Chrome:', error),
  );
});

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === DEAD_URL_SCAN_ALARM_NAME) {
    void processScanQueue();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const command = message as {
    type?: string;
    bookmarkId?: string;
    bookmarkIds?: unknown;
    scope?: unknown;
  };
  if (command.type === 'dead-url-scan/handshake') {
    sendResponse({ ok: true, protocolVersion: DEAD_URL_SCAN_PROTOCOL_VERSION });
    return false;
  }
  if (command.type === 'dead-url-scan/dismiss') {
    if (!command.bookmarkId) {
      sendResponse({ ok: false, error: 'Falta el identificador del favorito.' });
      return false;
    }
    void dismissBookmark(command.bookmarkId)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : 'No se pudo ocultar el favorito detectado.',
        }),
      );
    return true;
  }
  let operation: Promise<void | { scope: DeadUrlScanScope; total: number }>;
  if (command.type === 'dead-url-scan/start') {
    if (
      !Array.isArray(command.bookmarkIds) ||
      !command.bookmarkIds.every((bookmarkId) => typeof bookmarkId === 'string')
    ) {
      sendResponse({ ok: false, error: 'La lista de favoritos para escanear no es válida.' });
      return false;
    }
    if (
      typeof command.scope !== 'object' ||
      command.scope === null ||
      !('folderId' in command.scope) ||
      typeof command.scope.folderId !== 'string' ||
      !('searchQuery' in command.scope) ||
      typeof command.scope.searchQuery !== 'string' ||
      !('domain' in command.scope) ||
      (typeof command.scope.domain !== 'string' && command.scope.domain !== null)
    ) {
      sendResponse({ ok: false, error: 'El filtro del escaneo no es válido.' });
      return false;
    }
    operation = startScan(command.bookmarkIds, {
      folderId: command.scope.folderId,
      searchQuery: command.scope.searchQuery,
      domain: command.scope.domain,
    });
  } else if (command.type === 'dead-url-scan/stop') {
    operation = stopScan();
  } else {
    return false;
  }

  void operation
    .then((result) => {
      if (command.type === 'dead-url-scan/start') {
        if (!result || !('scope' in result)) {
          throw new Error('El proceso de fondo no devolvió la confirmación del escaneo.');
        }
        sendResponse({
          ok: true,
          scope: result.scope,
          total: result.total,
        });
        return;
      }
      sendResponse({ ok: true });
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'No se pudo actualizar el escaneo.';
      void saveScanError(error).finally(() => sendResponse({ ok: false, error: message }));
    });
  return true;
});
