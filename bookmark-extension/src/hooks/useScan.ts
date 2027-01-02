import { useCallback, useEffect, useState } from 'react';
import type { Bookmark } from '../types/bookmark';
import {
  DEAD_URL_SCAN_STORAGE_KEY, createEmptyDeadUrlScanState,
  type DeadUrlScanScope, type DeadUrlScanState,
} from '../types/deadUrlScan';
import { getBackgroundScanErrorMessage, requestScan, sendScanCommand } from '../utils/scanClient';

export function useScan() {
  const storageKey = DEAD_URL_SCAN_STORAGE_KEY;
  const [scan, setScan] = useState(createEmptyDeadUrlScanState);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    let active = true;
    let receivedChange = false;
    const syncScanState = async () => {
      const stored = await chrome.storage.local.get(storageKey);
      if (active && !receivedChange) {
        setScan(
          (stored[storageKey] as DeadUrlScanState | undefined) ??
            createEmptyDeadUrlScanState(),
        );
      }
    };
    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string,
    ) => {
      if (areaName !== 'local' || !changes[storageKey]) return;
      receivedChange = true;
      const next = (changes[storageKey].newValue as DeadUrlScanState | undefined)
        ?? createEmptyDeadUrlScanState();
      // Storage clones the results even on progress-only updates. Preserve
      // their identity so React can reuse filtered lists and domain counts.
      setScan(previous => {
        const ids = Object.keys(next.results);
        if (ids.length !== Object.keys(previous.results).length ||
          ids.some(id => next.results[id].checkedAt !== previous.results[id]?.checkedAt ||
            next.results[id].url !== previous.results[id]?.url)) return next;
        return { ...next, results: previous.results };
      });
    };

    void syncScanState().catch((loadError: unknown) => {
      if (active) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : 'No se pudo cargar el estado del escaneo.',
        );
      }
    });
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [storageKey]);

  const dismiss = useCallback(async (bookmarkId: string) => {
    try {
      await sendScanCommand({ type: 'dead-url-scan/dismiss', bookmarkId });
      setError(null);
    } catch (error) {
      setError(getBackgroundScanErrorMessage(error));
    }
  }, []);

  async function run(operation: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await operation();
      return true;
    } catch (error) {
      setError(getBackgroundScanErrorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    scan, busy, error: error || scan.error, setError, dismiss,
    start: (items: Bookmark[], scope: DeadUrlScanScope) => run(() => requestScan(items, scope)),
    stop: () => run(() => sendScanCommand({ type: 'dead-url-scan/stop' })),
    stopAndReset: () => run(async () => {
      await sendScanCommand({ type: 'dead-url-scan/stop' });
      await sendScanCommand({ type: 'dead-url-scan/reset' });
    }),
    reset: () => run(() => sendScanCommand({ type: 'dead-url-scan/reset' })),
  };
}
