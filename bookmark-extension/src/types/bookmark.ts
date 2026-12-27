/** A bookmark item from Chrome */
export interface Bookmark {
  id: string;
  title: string;
  url: string;
  folderId: string;
  folderPath: string;
  folderName: string;
  dateAdded: string;
  isViewed: boolean;
  faviconUrl: string;
  categories: string[];
  favoriteType: 'manual' | 'auto';
  isDead: boolean;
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
  children: FolderNode[];
  bookmarkCount: number;
}

/** Category for bookmarks */
export interface Category {
  id: string;
  name: string;
  color: string;
  usageCount: number;
}

export type ViewMode = 'grid' | 'list';

export type SortOption = 'date' | 'title' | 'url' | 'category';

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