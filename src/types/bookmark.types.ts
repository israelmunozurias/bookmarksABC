export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  dateAdded?: number;
  parentId?: string;
  folderName: string;
  type: 'video' | 'page';
  favoriteTypeId?: string;
  favoriteType?: string;
  favicon: string;
  thumbnail: string;
}

export interface BookmarkFolder {
  id: string;
  title: string;
  children: BookmarkFolder[];
  bookmarks: BookmarkItem[];
}

export type SortField = 'dateAdded' | 'title' | 'url' | 'domain' | 'folder' | 'type';
export type SortDirection = 'asc' | 'desc';
export type SearchMode = 'AND' | 'OR';
