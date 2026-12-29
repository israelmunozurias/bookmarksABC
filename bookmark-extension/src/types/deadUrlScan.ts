export interface DeadUrlScanResult {
  url: string;
  checkedAt: string;
}

export interface DeadUrlScanState {
  status: 'stopped' | 'running' | 'complete';
  bookmarkIds: string[];
  nextIndex: number;
  results: Record<string, DeadUrlScanResult>;
  dismissedBookmarkIds?: string[];
  error: string | null;
}

export const DEAD_URL_SCAN_STORAGE_KEY = 'dead_url_scan_state';

export const createEmptyDeadUrlScanState = (): DeadUrlScanState => ({
  status: 'stopped',
  bookmarkIds: [],
  nextIndex: 0,
  results: {},
  dismissedBookmarkIds: [],
  error: null,
});
