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
  rating: number;
}

export interface BookmarkMetadata {
  id: string;
  isViewed?: boolean;
  categories?: string[];
  favoriteType?: "manual" | "auto";
  contentType?: string;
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

export type SortOption = "date-desc" | "date-asc";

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
