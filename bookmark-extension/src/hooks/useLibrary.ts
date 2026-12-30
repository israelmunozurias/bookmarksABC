import { useMemo } from 'react';
import type { Bookmark, FolderNode, SortOption } from '../types/bookmark';
import type { DeadUrlScanState } from '../types/deadUrlScan';
import { getFolderAndDescendantIds, getFolderMenuItemsFromFolders } from '../utils/bookmarkUtils';
import {
  checkedInScope, filterBookmarks, getScanCandidates, indexDetected, indexFolder, sortByDate,
} from '../utils/library';

interface LibraryOptions {
  bookmarks: Bookmark[];
  folders: FolderNode[];
  currentFolderId: string;
  searchQuery: string;
  selectedDomain: string | null;
  showUnavailableOnly: boolean;
  sortOption: SortOption;
  scan: DeadUrlScanState;
  currentPage: number;
  pageSize: number;
}

export function useLibrary({
  bookmarks, folders, currentFolderId, searchQuery, selectedDomain,
  showUnavailableOnly, sortOption, scan, currentPage, pageSize,
}: LibraryOptions) {
  const folderIds = useMemo(() => getFolderAndDescendantIds(folders, currentFolderId),
    [folders, currentFolderId]);
  const folder = useMemo(() => indexFolder(bookmarks, folderIds, currentFolderId),
    [bookmarks, folderIds, currentFolderId]);
  const children = useMemo(() => folders.filter(item => item.parentId === currentFolderId),
    [folders, currentFolderId]);
  const folderMenuItems = useMemo(() => getFolderMenuItemsFromFolders(folders), [folders]);
  const folderNamesById = useMemo(() => new Map(folders.map(item => [item.id, item.title])), [folders]);
  const matching = useMemo(() => filterBookmarks(folder.all, searchQuery, selectedDomain),
    [folder, searchQuery, selectedDomain]);
  const candidates = useMemo(() => getScanCandidates(matching), [matching]);
  const checked = useMemo(() => checkedInScope(scan, candidates), [scan, candidates]);
  const detected = useMemo(() => indexDetected(folder.byId, scan.results), [folder, scan.results]);
  const domains = useMemo(() => showUnavailableOnly
    ? folder.domains.filter(item => detected.byDomain.has(item.domain))
    : folder.domains, [folder, detected, showUnavailableOnly]);

  // Folder browsing shows direct children. Search, scans and domain filters
  // include nested folders. Only re-sort when the collection or order changes.
  const filtered = Boolean(searchQuery.trim() || selectedDomain || showUnavailableOnly);
  const atTreeRoot = folders[0]?.id === currentFolderId && folders[0]?.parentId === null;
  const source = filtered || atTreeRoot ? matching : folder.direct;
  const sorted = useMemo(() => sortByDate(source, sortOption), [source, sortOption]);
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
    folderMenuItems, folderNamesById, subFolders: filtered ? [] : children, filtered,
    all: folder.all, candidates, checked, domains, detectedByDomain: detected.byDomain,
    unavailableCount, items, pageItems, page, totalPages,
  };
}
