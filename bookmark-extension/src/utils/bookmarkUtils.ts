import { Bookmark, Category, FolderNode } from "../types/bookmark";
import { getDomain } from "tldts";

const AUTO_TYPE_RULES: { pattern: RegExp; type: "manual" | "auto" }[] = [
  { pattern: /youtube\.com/i, type: "auto" },
  { pattern: /github\.com/i, type: "auto" },
  { pattern: /stackoverflow\.com/i, type: "auto" },
  { pattern: /docs\./i, type: "auto" },
  { pattern: /medium\.com/i, type: "auto" },
  { pattern: /dev\.to/i, type: "auto" },
  { pattern: /npmjs\.com/i, type: "auto" },
  { pattern: /reactjs\.org/i, type: "auto" },
];

export const detectFavoriteType = (url: string): "manual" | "auto" => {
  for (const rule of AUTO_TYPE_RULES) {
    if (rule.pattern.test(url)) return "auto";
  }
  return "manual";
};

export const truncateUrl = (url: string, maxLength: number = 60): string => {
  if (url.length <= maxLength) return url;
  return url.substring(0, maxLength) + "...";
};

export const getFaviconUrl = (url: string): string => {
  try {
    const urlObj = new URL(url);
    return `https://www.google.com/s2/favicons?domain=${urlObj.hostname}&sz=32`;
  } catch {
    return "";
  }
};

export const getBookmarkDomain = (url: string): string | null => {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return null;
  }
};

export const getBaseDomain = (url: string): string | null => {
  try {
    const hostname = new URL(url).hostname;
    return getDomain(hostname, { allowPrivateDomains: true }) ??
      hostname.replace(/^www\./i, "");
  } catch {
    return null;
  }
};

const toIsoDate = (dateAdded: number | undefined): string => {
  if (!dateAdded) return "";
  const milliseconds = dateAdded > 1e12 ? dateAdded : dateAdded * 1000;
  const date = new Date(milliseconds);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
};

const toBookmark = (
  node: chrome.bookmarks.BookmarkTreeNode,
  folderName = "",
): Bookmark => ({
  id: node.id,
  title: node.title || "Sin título",
  url: node.url || "",
  folderId: node.parentId || "",
  folderName,
  dateAdded: toIsoDate(node.dateAdded),
  isViewed: false,
  faviconUrl: getFaviconUrl(node.url || ""),
  categories: [],
  favoriteType: detectFavoriteType(node.url || ""),
  isDead: false,
  contentType: "Sin tipo",
  rating: 0,
});

const pushInReverse = <T>(stack: T[], items: readonly T[] | undefined): void => {
  if (!items) return;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    stack.push(items[index]);
  }
};

const getBookmarkCounts = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
): Map<string, number> => {
  const counts = new Map<string, number>();
  const stack: { node: chrome.bookmarks.BookmarkTreeNode; expanded: boolean }[] = [];
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    stack.push({ node: nodes[index], expanded: false });
  }

  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry) continue;
    const { node, expanded } = entry;
    if (node.url) {
      continue;
    } else if (expanded) {
      counts.set(
        node.id,
        (node.children ?? []).reduce(
          (total, child) =>
            total + (child.url ? 1 : (counts.get(child.id) ?? 0)),
          0,
        ),
      );
    } else {
      stack.push({ node, expanded: true });
      if (node.children) {
        for (let index = node.children.length - 1; index >= 0; index -= 1) {
          stack.push({ node: node.children[index], expanded: false });
        }
      }
    }
  }
  return counts;
};

/** Get all folder nodes at root level for navigation sidebar */
export const getAllFolders = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
): FolderNode[] => {
  const result: FolderNode[] = [];
  const bookmarkCounts = getBookmarkCounts(nodes);
  const stack: chrome.bookmarks.BookmarkTreeNode[] = [];
  pushInReverse(stack, nodes);
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    if (!node.url && node.children) {
      result.push({
        id: node.id,
        title: node.title || "Sin nombre",
        parentId: node.parentId || null,
        bookmarkCount: bookmarkCounts.get(node.id) ?? 0,
      });
      pushInReverse(stack, node.children);
    }
  }
  return result;
};

/** Get bookmarks from a specific folder only (NOT recursive) */
export const getBookmarksFromFolder = (
  node: chrome.bookmarks.BookmarkTreeNode,
): Bookmark[] => {
  const bookmarks: Bookmark[] = [];
  if (!node.children) return bookmarks;

  for (const child of node.children) {
    if (child.url) {
      bookmarks.push(toBookmark(child, node.title || ""));
    }
  }

  return bookmarks;
};

export const getAllBookmarkNodes = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
): chrome.bookmarks.BookmarkTreeNode[] => {
  const bookmarks: chrome.bookmarks.BookmarkTreeNode[] = [];
  const stack: chrome.bookmarks.BookmarkTreeNode[] = [];
  pushInReverse(stack, nodes);
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    if (node.url) bookmarks.push(node);
    if (node.children) pushInReverse(stack, node.children);
  }
  return bookmarks;
};

/** Obtener todos los bookmarks del árbol sin depender de la profundidad de carpetas. */
export const getAllBookmarksRecursive = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
): Bookmark[] => {
  const bookmarks: Bookmark[] = [];
  const stack: chrome.bookmarks.BookmarkTreeNode[] = [];
  pushInReverse(stack, nodes);
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    if (node.url) {
      bookmarks.push(toBookmark(node));
    }
    if (node.children) {
      pushInReverse(stack, node.children);
    }
  }
  return bookmarks;
};

/** Build breadcrumbs from a folder ID */
export const buildBreadcrumbs = (
  folderId: string,
  allNodes: chrome.bookmarks.BookmarkTreeNode[],
): chrome.bookmarks.BookmarkTreeNode[] => {
  const nodesById = new Map<string, chrome.bookmarks.BookmarkTreeNode>();
  const stack: chrome.bookmarks.BookmarkTreeNode[] = [];
  pushInReverse(stack, allNodes);
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    nodesById.set(node.id, node);
    if (node.children) {
      pushInReverse(stack, node.children);
    }
  }

  const breadcrumbs: chrome.bookmarks.BookmarkTreeNode[] = [];
  const seen = new Set<string>();
  let node = nodesById.get(folderId);
  while (node && !seen.has(node.id)) {
    breadcrumbs.push(node);
    seen.add(node.id);
    node = node.parentId ? nodesById.get(node.parentId) : undefined;
  }
  return breadcrumbs.reverse();
};

/** Get a single node by ID */
export const getNodeById = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
  targetId: string,
): chrome.bookmarks.BookmarkTreeNode | null => {
  const stack: chrome.bookmarks.BookmarkTreeNode[] = [];
  pushInReverse(stack, nodes);
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    if (node.id === targetId) return node;
    if (node.children) {
      pushInReverse(stack, node.children);
    }
  }
  return null;
};

export const getBookmarkIdsInSubtree = (
  node: chrome.bookmarks.BookmarkTreeNode,
): Set<string> => {
  const ids = new Set<string>();
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    if (current.url) {
      ids.add(current.id);
      continue;
    }
    if (current.children) {
      for (const child of current.children) {
        stack.push(child);
      }
    }
  }
  return ids;
};

export const getFolderAndDescendantIds = (
  folders: FolderNode[],
  folderId: string,
): Set<string> => {
  const childrenByParent = new Map<string, string[]>();
  for (const folder of folders) {
    if (!folder.parentId) continue;
    const children = childrenByParent.get(folder.parentId) ?? [];
    children.push(folder.id);
    childrenByParent.set(folder.parentId, children);
  }

  const ids = new Set<string>();
  const stack = [folderId];
  while (stack.length > 0) {
    const currentId = stack.pop();
    if (!currentId || ids.has(currentId)) continue;
    ids.add(currentId);
    for (const childId of childrenByParent.get(currentId) ?? []) {
      stack.push(childId);
    }
  }
  return ids;
};

export const buildFolderBreadcrumbs = (
  folderId: string,
  folders: FolderNode[],
): FolderNode[] => {
  const foldersById = new Map(folders.map((folder) => [folder.id, folder]));
  const breadcrumbs: FolderNode[] = [];
  const seen = new Set<string>();
  let folder = foldersById.get(folderId);
  while (folder && !seen.has(folder.id)) {
    breadcrumbs.push(folder);
    seen.add(folder.id);
    folder = folder.parentId ? foldersById.get(folder.parentId) : undefined;
  }
  return breadcrumbs.reverse();
};

export const getFolderMenuItemsFromFolders = (
  folders: FolderNode[],
): { id: string; title: string; level: number }[] => {
  const depthById = new Map<string, number>();
  return folders.map((folder) => {
    const parentDepth = folder.parentId
      ? depthById.get(folder.parentId)
      : undefined;
    const level = parentDepth === undefined ? 0 : parentDepth + 1;
    depthById.set(folder.id, level);
    return { id: folder.id, title: folder.title, level };
  });
};

export const getFolderMenuItems = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
): { id: string; title: string; level: number }[] => {
  const items: { id: string; title: string; level: number }[] = [];
  const stack: { node: chrome.bookmarks.BookmarkTreeNode; level: number }[] = [];
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    stack.push({ node: nodes[index], level: 0 });
  }
  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry) continue;
    const { node, level } = entry;
    if (node.url) continue;
    items.push({
      id: node.id,
      title: node.title || "Sin nombre",
      level,
    });
    if (node.children) {
      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        stack.push({ node: node.children[index], level: level + 1 });
      }
    }
  }
  return items;
};

export const getSortedCategories = (
  categories: Category[],
  bookmarkCategories: string[],
): Category[] => {
  return [...categories].sort((a, b) => {
    const aUsed = bookmarkCategories.includes(a.name) ? 1 : 0;
    const bUsed = bookmarkCategories.includes(b.name) ? 1 : 0;
    if (bUsed !== aUsed) return bUsed - aUsed;
    return b.usageCount - a.usageCount;
  });
};
