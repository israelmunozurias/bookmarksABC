export interface FavoriteGroup {
  id: string;
  name: string;
  urls: string[];
}

export type FavoriteGroupKind = 'type' | 'category';

const STORAGE_KEYS: Record<FavoriteGroupKind, string> = {
  type: 'favoriteTypes',
  category: 'favoriteCategories'
};
const BOOKMARK_TYPE_ASSIGNMENTS_KEY = 'bookmarkFavoriteTypeAssignments';

export class FavoriteGroupService {
  static async getGroups(kind: FavoriteGroupKind): Promise<FavoriteGroup[]> {
    const key = STORAGE_KEYS[kind];
    const stored = await chrome.storage.local.get(key);
    const groups = stored[key];
    return Array.isArray(groups) ? groups as FavoriteGroup[] : [];
  }

  static async saveGroups(kind: FavoriteGroupKind, groups: FavoriteGroup[]): Promise<void> {
    await chrome.storage.local.set({ [STORAGE_KEYS[kind]]: groups });
  }

  static async getBookmarkTypeAssignments(): Promise<Record<string, string>> {
    const stored = await chrome.storage.local.get(BOOKMARK_TYPE_ASSIGNMENTS_KEY);
    const assignments = stored[BOOKMARK_TYPE_ASSIGNMENTS_KEY];
    return assignments && typeof assignments === 'object' && !Array.isArray(assignments)
      ? assignments as Record<string, string>
      : {};
  }

  static async saveBookmarkTypeAssignments(
    assignments: Record<string, string>,
  ): Promise<void> {
    await chrome.storage.local.set({
      [BOOKMARK_TYPE_ASSIGNMENTS_KEY]: assignments,
    });
  }
}
