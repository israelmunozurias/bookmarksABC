import { Bookmark, Category } from '../types/bookmark';

const STORAGE_KEY_BOOKMARKS = 'bookmarks_data';
const STORAGE_KEY_CATEGORIES = 'categories_data';
const STORAGE_KEY_VIEWED = 'viewed_bookmarks';

export const saveBookmarks = async (bookmarks: Bookmark[]): Promise<void> => {
  try {
    await chrome.storage.local.set({ [STORAGE_KEY_BOOKMARKS]: bookmarks });
  } catch (error) {
    console.error('Error saving bookmarks to chrome.storage:', error);
  }
};

export const loadBookmarks = async (): Promise<Bookmark[]> => {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY_BOOKMARKS);
    return result[STORAGE_KEY_BOOKMARKS] || [];
  } catch (error) {
    console.error('Error loading bookmarks from chrome.storage:', error);
    return [];
  }
};

export const saveCategories = async (categories: Category[]): Promise<void> => {
  try {
    await chrome.storage.local.set({ [STORAGE_KEY_CATEGORIES]: categories });
  } catch (error) {
    console.error('Error saving categories to chrome.storage:', error);
  }
};

export const loadCategories = async (): Promise<Category[]> => {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY_CATEGORIES);
    return result[STORAGE_KEY_CATEGORIES] || [];
  }
  catch (error) {
    console.error('Error loading categories from chrome.storage:', error);
    return [];
  }
};

export const markAsViewed = async (bookmarkId: string): Promise<void> => {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY_VIEWED);
    const viewed: string[] = result[STORAGE_KEY_VIEWED] || [];
    if (!viewed.includes(bookmarkId)) {
      viewed.push(bookmarkId);
      await chrome.storage.local.set({ [STORAGE_KEY_VIEWED]: viewed });
    }
  } catch (error) {
    console.error('Error marking bookmark as viewed:', error);
  }
};

export const getViewedBookmarks = async (): Promise<string[]> => {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY_VIEWED);
    return result[STORAGE_KEY_VIEWED] || [];
  } catch (error) {
    console.error('Error getting viewed bookmarks:', error);
    return [];
  }
};

export const saveToIndexedDB = (key: string, data: any): Promise<void> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('BookmarkDB', 1);

    request.onerror = () => reject(request.error);

    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction([key], 'readwrite');
      const store = transaction.objectStore(key);
      const putRequest = store.put(data, key);

      putRequest.onsuccess = () => resolve();
      putRequest.onerror = () => reject(putRequest.error);
    };

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(key)) {
        db.createObjectStore(key);
      }
    };
  });
};

export const loadFromIndexedDB = (key: string): Promise<any> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('BookmarkDB', 1);

    request.onerror = () => reject(request.error);

    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction([key], 'readonly');
      const store = transaction.objectStore(key);
      const getRequest = store.get(key);

      getRequest.onsuccess = () => resolve(getRequest.result);
      getRequest.onerror = () => reject(getRequest.error);
    };

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(key)) {
        db.createObjectStore(key);
      }
    };
  });
};