import type { Bookmark, BookmarkMetadata, FolderNode } from "../types/bookmark";
import { isDeadFolder } from "../types/deadUrlScan";
import { getAllBookmarksRecursive, getAllFolders } from "./bookmarkUtils";
import { loadBookmarks } from "./chromeStorage";

const mergeStoredMetadata = (
  bookmarks: Bookmark[],
  storedBookmarks: BookmarkMetadata[],
  deadFolderIds: Set<string>,
): Bookmark[] => {
  const storedById = new Map(
    storedBookmarks.map((bookmark) => [bookmark.id, bookmark]),
  );
  for (const bookmark of bookmarks) {
    const stored = storedById.get(bookmark.id);
    if (stored) {
      bookmark.isViewed = stored.isViewed ?? bookmark.isViewed;
      bookmark.categories = stored.categories ?? bookmark.categories;
      bookmark.favoriteType = stored.favoriteType ?? bookmark.favoriteType;
      bookmark.contentType = stored.contentType ?? bookmark.contentType;
      if (stored.notArtist) bookmark.notArtist = true;
      bookmark.rating = stored.rating ?? bookmark.rating;
    }
    bookmark.isDead = deadFolderIds.has(bookmark.folderId);
  }
  return bookmarks;
};

// getAllFolders returns parents before their children.
export const getDeadFolderIds = (folders: FolderNode[]) => {
  const ids = new Set<string>();
  for (const folder of folders) {
    if (isDeadFolder(folder.title) || (folder.parentId && ids.has(folder.parentId))) {
      ids.add(folder.id);
    }
  }
  return ids;
};

// Both the service worker and the manager must respect the same folder tree,
// metadata exclusions and saved categories when matching profile names.
export async function loadBookmarkSnapshot() {
  const [tree, stored] = await Promise.all([chrome.bookmarks.getTree(), loadBookmarks()]);
  const folders = getAllFolders(tree);
  const bookmarks = mergeStoredMetadata(getAllBookmarksRecursive(tree), stored, getDeadFolderIds(folders));
  return { folders, bookmarks, rootId: tree[0]?.children?.[0]?.id || "" };
}
