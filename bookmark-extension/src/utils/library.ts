import { defaultLibraryFilters, type Bookmark, type LibraryFilters, type SortOption } from '../types/bookmark';
import { normalizeText } from './artistNames';
import { artistGroup, type Artist, type ArtistGroup } from './artists';
import type { DeadUrlScanState } from '../types/deadUrlScan';

export function indexFolder(
  bookmarks: Bookmark[], folderIds: Set<string>, currentId: string,
  artistFolderIds?: ReadonlySet<string>, scope: 'browse' | 'search' = 'search',
) {
  const byId = new Map<string, Bookmark>();
  const direct: Bookmark[] = [];
  const counts = new Map<string, number>();
  for (const item of bookmarks) {
    if (!folderIds.has(item.folderId)) continue;
    const artistFolder = artistFolderIds?.has(item.folderId);
    if (artistFolder && scope === 'search') continue;
    byId.set(item.id, item);
    if (item.folderId === currentId) direct.push(item);
    // Domain chips always launch a search, even when displayed while browsing.
    if (!artistFolder && item.domain) counts.set(item.domain, (counts.get(item.domain) ?? 0) + 1);
  }
  const domains = Array.from(counts, ([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count);
  return { byId, direct, domains, all: Array.from(byId.values()) };
}

export function bookmarkType(item: Bookmark, profiles?: ReadonlyMap<string, Bookmark>) {
  return profiles?.has(item.id) ? 'Art' : item.contentType || 'Sin tipo';
}

export function filterBookmarks(
  items: Bookmark[], query: string, domain: string | null, filters = defaultLibraryFilters,
  profiles?: ReadonlyMap<string, Bookmark>,
) {
  const text = query.trim().toLocaleLowerCase();
  if (!text && !domain && !filters.contentType && !filters.favoriteType) return items;
  const includesText = (value: string) => value.toLocaleLowerCase().includes(text);
  return items.filter(item =>
    (!domain || item.domain === domain) &&
    (!filters.contentType || filters.contentType === bookmarkType(item, profiles)) &&
    (!filters.favoriteType || filters.favoriteType === item.favoriteType) &&
    (!text || includesText(item.title) || includesText(item.url) || item.categories.some(includesText)),
  );
}

type ArtistLink = Pick<Artist, 'id' | 'name'> & Partial<Pick<Artist, 'sites'>>;
export type PostOwners = ReadonlyMap<string, ArtistLink[]>;
export type OfficialSites = ReadonlyMap<string, { artist: ArtistLink }>;

export function filterByArtists(
  items: Bookmark[], filters: LibraryFilters, owners: PostOwners, official?: OfficialSites,
  profileGroups?: ReadonlyMap<string, ArtistGroup>,
) {
  const query = normalizeText(filters.artistQuery);
  const { association } = filters;
  if (!query && association === 'all') return items;
  const group = association === 'women' ? 'art' : association === 'men' ? 'artH' : null;
  const groupOf = (artist: ArtistLink) => artistGroup(artist, profileGroups);
  const matches = (artist: ArtistLink) => !query || normalizeText(artist.name).includes(query);
  return items.filter(item => {
    const profile = official?.get(item.id);
    const artists = profile ? [profile.artist] : owners.get(item.url);
    if (association === 'without') return !artists?.length && !query;
    if (!artists?.length) return !!group && !query && profileGroups?.get(item.id) === group;
    if (group) return artists.some(artist => groupOf(artist) === group && matches(artist));
    if (association === 'both' && !(artists.some(artist => groupOf(artist) === 'art') &&
        artists.some(artist => groupOf(artist) === 'artH'))) return false;
    return !query || artists.some(matches);
  });
}

export function sortLibrary(items: Bookmark[], order: SortOption, owners: PostOwners, official?: OfficialSites) {
  if (order !== 'artists-desc') return sortByDate(items, order);
  const count = (item: Bookmark) => official?.has(item.id) ? 1 : owners.get(item.url)?.length ?? 0;
  return [...items].sort((a, b) => count(b) - count(a) || b.dateAdded.localeCompare(a.dateAdded));
}

export const getScanCandidates = (items: Bookmark[]) =>
  items.filter(item => !item.isDead && item.httpOrigin);

export function sortByDate(items: Bookmark[], order: Exclude<SortOption, 'artists-desc'>) {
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
