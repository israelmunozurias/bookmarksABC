export interface DeadUrlScanResult {
  url: string;
  checkedAt: string;
}

export interface DeadUrlScanScope {
  folderId: string;
  searchQuery: string;
  domain: string | null;
}

export interface DeadUrlScanState {
  status: 'stopped' | 'running' | 'complete';
  bookmarkIds: string[];
  nextIndex: number;
  checkedBookmarkIds?: string[];
  results: Record<string, DeadUrlScanResult>;
  scope?: DeadUrlScanScope;
  dismissedBookmarkIds?: string[];
  error: string | null;
}

export const DEAD_URL_SCAN_STORAGE_KEY = 'dead_url_scan_state';
export const DEAD_URL_SCAN_ALARM_NAME = 'dead-url-scan';
export const DEAD_URL_SCAN_PROTOCOL_VERSION = 1;

export const createEmptyDeadUrlScanState = (): DeadUrlScanState => ({
  status: 'stopped',
  bookmarkIds: [],
  nextIndex: 0,
  checkedBookmarkIds: [],
  results: {},
  dismissedBookmarkIds: [],
  error: null,
});
