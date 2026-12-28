import { Bookmark, Category } from '../types/bookmark';

const STORAGE_KEY_BOOKMARKS = 'bookmarks_data';
const STORAGE_KEY_CATEGORIES = 'categories_data';

export const saveBookmarks = async (bookmarks: Bookmark[]): Promise<void> => {
  await chrome.storage.local.set({ [STORAGE_KEY_BOOKMARKS]: bookmarks });
};

export const loadBookmarks = async (): Promise<Bookmark[]> => {
  const result = await chrome.storage.local.get(STORAGE_KEY_BOOKMARKS);
  return (result[STORAGE_KEY_BOOKMARKS] as Bookmark[] | undefined) ?? [];
};

export const saveCategories = async (categories: Category[]): Promise<void> => {
  await chrome.storage.local.set({ [STORAGE_KEY_CATEGORIES]: categories });
};

export const loadCategories = async (): Promise<Category[]> => {
  const result = await chrome.storage.local.get(STORAGE_KEY_CATEGORIES);
  return (result[STORAGE_KEY_CATEGORIES] as Category[] | undefined) ?? [];
};
