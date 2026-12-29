import { getAllBookmarkNodes } from './utils/bookmarkUtils';
import { checkUrlAvailability, runWithConcurrency } from './utils/urlAvailability';
import {
  createEmptyDeadUrlScanState,
  DEAD_URL_SCAN_STORAGE_KEY,
} from './types/deadUrlScan';
import type { DeadUrlScanState } from './types/deadUrlScan';

const SCAN_ALARM_NAME = 'dead-url-scan';
const BATCH_SIZE = 8;
const SCAN_CONCURRENCY = 4;
const NEXT_BATCH_DELAY_MS = 30_000;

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

const getBookmarkQueue = async (): Promise<string[]> => {
  const tree = await chrome.bookmarks.getTree();
  const deadFolderIds = getDeadFolderContainerIds(tree);
  return getAllBookmarkNodes(tree)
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
  await chrome.alarms.clear(SCAN_ALARM_NAME);
};

const runScanBatch = async (): Promise<void> => {
  const state = await readScanState();
  if (state.status !== 'running') return;
  await chrome.alarms.create(SCAN_ALARM_NAME, {
    when: Date.now() + NEXT_BATCH_DELAY_MS,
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
    const availability = await checkUrlAvailability(bookmark.url);
    if (availability === 'unavailable') {
      batchResults.set(bookmark.id, {
        url: bookmark.url,
        checkedAt: new Date().toISOString(),
      });
    } else if (availability === 'available') {
      batchResults.set(bookmark.id, null);
    }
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
  await saveScanState({
    ...latestState,
    status,
    nextIndex,
    results,
    error: null,
  });

  if (status === 'running') {
    await chrome.alarms.create(SCAN_ALARM_NAME, {
      when: Date.now() + NEXT_BATCH_DELAY_MS,
    });
  } else {
    await chrome.alarms.clear(SCAN_ALARM_NAME);
  }
};

const processNextBatch = async (): Promise<void> => {
  if (currentBatch) return currentBatch;
  currentBatch = runScanBatch()
    .catch(async (error: unknown) => {
      await saveScanError(error);
    })
    .finally(() => {
      currentBatch = null;
    });
  return currentBatch;
};

const startScan = async (): Promise<void> => {
  let state = await readScanState();
  if (state.status === 'running') return;
  if (state.status === 'complete' || state.bookmarkIds.length === 0) {
    state = {
      ...state,
      status: 'stopped',
      bookmarkIds: await getBookmarkQueue(),
      nextIndex: 0,
      dismissedBookmarkIds: [],
      error: null,
    };
  }

  stopRequested = false;
  await saveScanState({ ...state, status: 'running', error: null });
  await processNextBatch();
};

const stopScan = async (): Promise<void> => {
  stopRequested = true;
  await chrome.alarms.clear(SCAN_ALARM_NAME);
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
  await chrome.alarms.clear(SCAN_ALARM_NAME);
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
      if (!state.bookmarkIds.length && !Object.keys(state.results).length) {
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
  if (alarm.name === SCAN_ALARM_NAME) {
    void processNextBatch();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const command = message as { type?: string; bookmarkId?: string };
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
  if (command.type !== 'dead-url-scan/start' && command.type !== 'dead-url-scan/stop') {
    return false;
  }

  const operation = command.type === 'dead-url-scan/start' ? startScan : stopScan;
  void operation()
    .then(() => sendResponse({ ok: true }))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'No se pudo actualizar el escaneo.';
      void saveScanError(error).finally(() => sendResponse({ ok: false, error: message }));
    });
  return true;
});
