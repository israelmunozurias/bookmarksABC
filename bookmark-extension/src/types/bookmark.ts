/** A bookmark item from Chrome */
export interface Bookmark {
  id: string;
  title: string;
  url: string;
  folderId: string;
  folderName: string;
  dateAdded: string;
  isViewed: boolean;
  faviconUrl: string;
  domain: string | null;
  httpOrigin: string | null;
  categories: string[];
  favoriteType: "manual" | "auto";
  isDead: boolean;
  contentType: string;
  notArtist?: boolean;
  rating: number;
}

export interface BookmarkMetadata {
  id: string;
  isViewed?: boolean;
  categories?: string[];
  favoriteType?: "manual" | "auto";
  contentType?: string;
  notArtist?: boolean;
  rating?: number;
}

/** A folder node in the bookmark tree */
export interface BookmarkFolder {
  id: string;
  title: string;
  parentId: string | null;
  childCount: number;
  bookmarkCount: number;
}

/** Folder tree for navigation */
export interface FolderNode {
  id: string;
  title: string;
  parentId: string | null;
  bookmarkCount: number;
}

/** Category for bookmarks */
export interface Category {
  id: string;
  name: string;
  color: string;
  usageCount: number;
}

export type ViewMode = "grid" | "list";

export type SortOption = "date-desc" | "date-asc" | "artists-desc";

export const artistAssociations = ['all', 'with', 'without', 'women', 'men', 'both'] as const;

export interface LibraryFilters {
  association: typeof artistAssociations[number];
  artistQuery: string;
  contentType: string;
  favoriteType: '' | Bookmark['favoriteType'];
}

export const defaultLibraryFilters: LibraryFilters = {
  association: 'all', artistQuery: '', contentType: '', favoriteType: '',
};

export function sameLibraryFilters(a = defaultLibraryFilters, b = defaultLibraryFilters) {
  return a.association === b.association && a.artistQuery === b.artistQuery &&
    a.contentType === b.contentType && a.favoriteType === b.favoriteType;
}

export function isLibraryFilters(value: unknown): value is LibraryFilters {
  if (!value || typeof value !== 'object') return false;
  const fields = value as Partial<LibraryFilters>;
  return fields.association !== undefined && artistAssociations.includes(fields.association) &&
    typeof fields.artistQuery === 'string' && typeof fields.contentType === 'string' &&
    (fields.favoriteType === '' || fields.favoriteType === 'auto' || fields.favoriteType === 'manual');
}

/** Current folder being viewed */
export interface CurrentFolder {
  id: string;
  title: string;
  path: string[];
}

/** Paginated result */
export interface PaginatedBookmarks {
  bookmarks: Bookmark[];
  totalItems: number;
  currentPage: number;
  totalPages: number;
  pageSize: number;
}

/** Bookmarks with folder info for navigation */
export interface FolderTreeData {
  folders: FolderNode[];
  currentFolderId: string;
  breadcrumbs: FolderNode[];
}
