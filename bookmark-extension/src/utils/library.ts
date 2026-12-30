import type { Bookmark, SortOption } from '../types/bookmark';
import type { DeadUrlScanState } from '../types/deadUrlScan';

export function indexFolder(bookmarks: Bookmark[], folderIds: Set<string>, currentId: string) {
  const byId = new Map<string, Bookmark>();
  const direct: Bookmark[] = [];
  const counts = new Map<string, number>();
  for (const item of bookmarks) {
    if (!folderIds.has(item.folderId)) continue;
    byId.set(item.id, item);
    if (item.folderId === currentId) direct.push(item);
    if (item.domain) counts.set(item.domain, (counts.get(item.domain) ?? 0) + 1);
  }
  const domains = Array.from(counts, ([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count);
  return { byId, direct, domains, all: Array.from(byId.values()) };
}

export function filterBookmarks(items: Bookmark[], query: string, domain: string | null) {
  const text = query.trim().toLocaleLowerCase();
  if (!text && !domain) return items;
  const includesText = (value: string) => value.toLocaleLowerCase().includes(text);
  return items.filter(item =>
    (!domain || item.domain === domain) &&
    (!text || includesText(item.title) || includesText(item.url) || item.categories.some(includesText)),
  );
}

export const getScanCandidates = (items: Bookmark[]) =>
  items.filter(item => !item.isDead && item.httpOrigin);

export function sortByDate(items: Bookmark[], order: SortOption) {
  const direction = order === 'date-asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    if (a.dateAdded === b.dateAdded) return 0;
    return a.dateAdded < b.dateAdded ? -direction : direction;
  });
}

// A result belongs to the URL that was checked. An edited or moved bookmark
// must not be swept up by the bulk action on detected results.
export function indexDetected(
  byId: Map<string, Bookmark>,
  results: DeadUrlScanState['results'],
) {
  const ids = new Set<string>();
  const byDomain = new Map<string, number>();
  for (const [id, result] of Object.entries(results)) {
    const item = byId.get(id);
    if (!item || item.isDead || item.url !== result.url) continue;
    ids.add(id);
    if (item.domain) byDomain.set(item.domain, (byDomain.get(item.domain) ?? 0) + 1);
  }
  return { ids, byDomain };
}

export function checkedInScope(scan: DeadUrlScanState, candidates: Bookmark[]) {
  if (scan.status !== 'stopped') return 0;
  const checked = new Set(scan.checkedBookmarkIds ?? scan.bookmarkIds.slice(0, scan.nextIndex));
  if (!checked.size) return 0;
  return candidates.reduce((total, item) => total + Number(checked.has(item.id)), 0);
}
