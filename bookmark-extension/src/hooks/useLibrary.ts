import { useMemo } from 'react';
import { sameLibraryFilters, type Bookmark, type FolderNode, type LibraryFilters, type SortOption } from '../types/bookmark';
import type { DeadUrlScanState } from '../types/deadUrlScan';
import type { ArtistGroup } from '../utils/artists';
import { getFolderAndDescendantIds, getFolderMenuItemsFromFolders } from '../utils/bookmarkUtils';
import {
  checkedInScope, filterBookmarks, filterByArtists, getScanCandidates, indexDetected, indexFolder, sortLibrary,
  type OfficialSites, type PostOwners,
} from '../utils/library';

interface LibraryOptions {
  bookmarks: Bookmark[];
  folders: FolderNode[];
  currentFolderId: string;
  searchQuery: string;
  selectedDomain: string | null;
  filters: LibraryFilters;
  owners: PostOwners;
  profiles: Map<string, Bookmark>;
  profileGroups: Map<string, ArtistGroup>;
  artistFolderIds: ReadonlySet<string>;
  official: OfficialSites;
  showUnavailableOnly: boolean;
  sortOption: SortOption;
  scan: DeadUrlScanState;
  currentPage: number;
  pageSize: number;
}

export function useLibrary({
  bookmarks, folders, currentFolderId, searchQuery, selectedDomain,
  showUnavailableOnly, sortOption, scan, currentPage, pageSize, filters, owners, profiles, official, profileGroups,
  artistFolderIds,
}: LibraryOptions) {
  const folderIds = useMemo(() => getFolderAndDescendantIds(folders, currentFolderId),
    [folders, currentFolderId]);
  // All recursive Library results use the same scope, including searches
  // triggered by a filter alone. Browsing a folder directly still works.
  const hasFilters = Boolean(selectedDomain || !sameLibraryFilters(filters) || sortOption === 'artists-desc');
  const atTreeRoot = folders[0]?.id === currentFolderId && folders[0]?.parentId === null;
  const scopeFor = (query: string) => (query.trim() || hasFilters || atTreeRoot) ? 'search' : 'browse';
  const scope = scopeFor(searchQuery);
  const folder = useMemo(() => indexFolder(bookmarks, folderIds, currentFolderId, artistFolderIds, scope),
    [bookmarks, folderIds, currentFolderId, artistFolderIds, scope]);
  const children = useMemo(() => folders.filter(item => item.parentId === currentFolderId &&
    (!atTreeRoot || !artistFolderIds.has(item.id))), [folders, currentFolderId, atTreeRoot, artistFolderIds]);
  const allBookmarkCount = useMemo(() => bookmarks.reduce((count, item) =>
    count + Number(!artistFolderIds.has(item.folderId)), 0), [bookmarks, artistFolderIds]);
  const folderMenuItems = useMemo(() => getFolderMenuItemsFromFolders(folders), [folders]);
  const folderNamesById = useMemo(() => new Map(folders.map(item => [item.id, item.title])), [folders]);
  const results = useMemo(() => filterBookmarks(folder.all, searchQuery, selectedDomain, filters, profiles),
    [folder, searchQuery, selectedDomain, filters, profiles]);
  const matching = useMemo(() => filterByArtists(results, filters, owners, official, profileGroups),
    [results, filters, owners, official, profileGroups]);
  const candidates = useMemo(() => getScanCandidates(matching), [matching]);
  const deadCandidates = useMemo(() => getScanCandidates(bookmarks.filter(item => item.isDead)),
    [bookmarks]);
  const deadChecked = useMemo(() => checkedInScope(scan, deadCandidates), [scan, deadCandidates]);
  function scanCandidatesFor(query: string) {
    if (query === searchQuery) return candidates;
    // A scan can start while the first or last keystroke is still debouncing.
    const next = scopeFor(query);
    const source = next === scope ? folder : indexFolder(bookmarks, folderIds, currentFolderId, artistFolderIds, next);
    const items = filterBookmarks(source.all, query, selectedDomain, filters, profiles);
    return getScanCandidates(filterByArtists(items, filters, owners, official, profileGroups));
  }
  const checked = useMemo(() => checkedInScope(scan, candidates), [scan, candidates]);
  const detected = useMemo(() => indexDetected(folder.byId, scan.results), [folder, scan.results]);
  const domains = useMemo(() => showUnavailableOnly
    ? folder.domains.filter(item => detected.byDomain.has(item.domain))
      .sort((a, b) => (detected.byDomain.get(b.domain) ?? 0) - (detected.byDomain.get(a.domain) ?? 0) ||
        a.domain.localeCompare(b.domain, 'es'))
    : folder.domains, [folder, detected, showUnavailableOnly]);

  // Folder browsing shows direct children. Search, scans and domain filters
  // include nested folders. Only re-sort when the collection or order changes.
  const filtered = !!searchQuery.trim() || hasFilters || showUnavailableOnly;
  const source = filtered || atTreeRoot ? matching : folder.direct;
  const sorted = useMemo(() => sortLibrary(source, sortOption, owners, official), [source, sortOption, owners, official]);
  const items = useMemo(() => showUnavailableOnly
    ? sorted.filter(item => detected.ids.has(item.id)) : sorted,
    [sorted, showUnavailableOnly, detected]);
  const unavailableCount = useMemo(() => {
    if (showUnavailableOnly) return items.length;
    if (matching === folder.all || !detected.ids.size) return detected.ids.size;
    return matching.reduce((n, item) => n + Number(detected.ids.has(item.id)), 0);
  }, [items, showUnavailableOnly, matching, folder, detected]);
  const totalPages = Math.ceil(items.length / pageSize);
  const page = Math.min(currentPage, Math.max(1, totalPages));
  const pageItems = useMemo(() => items.slice((page - 1) * pageSize, page * pageSize),
    [items, page, pageSize]);

  return {
    folderMenuItems, folderNamesById, subFolders: filtered ? [] : children, filtered, allBookmarkCount,
    results, candidates, scanCandidatesFor, checked, domains, detectedByDomain: detected.byDomain,
    excludedFolder: scope === 'search' && artistFolderIds.has(currentFolderId), deadCandidates, deadChecked,
    unavailableCount, items, pageItems, page, totalPages,
  };
}
