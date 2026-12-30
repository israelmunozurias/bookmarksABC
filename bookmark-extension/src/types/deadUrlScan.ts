import type { LibraryFilters } from './bookmark';

export interface DeadUrlScanResult {
  url: string;
  checkedAt: string;
}

export interface DeadUrlScanScope {
  folderId: string;
  searchQuery: string;
  domain: string | null;
  filters?: LibraryFilters;
}

export interface DeadUrlScanState {
  status: 'stopped' | 'running' | 'complete';
  bookmarkIds: string[];
  // Count within this scope. With concurrent checks, completed IDs need not be a prefix.
  nextIndex: number;
  checkedBookmarkIds?: string[];
  unverifiedBookmarkIds?: string[];
  results: Record<string, DeadUrlScanResult>;
  scope?: DeadUrlScanScope;
  dismissedBookmarkIds?: string[];
  error: string | null;
}

export const DEAD_URL_SCAN_STORAGE_KEY = 'dead_url_scan_state';
export const DEAD_URL_SCAN_ALARM_NAME = 'dead-url-scan';
export const DEAD_URL_SCAN_PROTOCOL_VERSION = 2;

export const isDeadFolder = (title: string) =>
  /^ca[ií]dos$/i.test(title.trim().normalize('NFC'));

export const createEmptyDeadUrlScanState = (): DeadUrlScanState => ({
  status: 'stopped',
  bookmarkIds: [],
  nextIndex: 0,
  checkedBookmarkIds: [],
  unverifiedBookmarkIds: [],
  results: {},
  dismissedBookmarkIds: [],
  error: null,
});
