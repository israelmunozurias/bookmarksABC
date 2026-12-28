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
  folderPath: "",
  folderName,
  dateAdded: toIsoDate(node.dateAdded),
  isViewed: false,
  faviconUrl: getFaviconUrl(node.url || ""),
  categories: [],
  favoriteType: detectFavoriteType(node.url || ""),
  isDead: false,
});

/** Count bookmarks (leaf nodes) inside a folder recursively */
const countBookmarksInNode = (
  node: chrome.bookmarks.BookmarkTreeNode,
): number => {
  let count = 0;
  if (node.url) return 1;
  if (node.children) {
    for (const child of node.children) {
      count += countBookmarksInNode(child);
    }
  }
  return count;
};

/** Get all folder nodes at root level for navigation sidebar */
export const getAllFolders = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
): FolderNode[] => {
  const result: FolderNode[] = [];

  const traverse = (
    nodeList: chrome.bookmarks.BookmarkTreeNode[],
    parentPath: string,
  ) => {
    for (const node of nodeList) {
      if (!node.url && node.children) {
        const path = parentPath
          ? `${parentPath} / ${node.title}`
          : node.title || "";
        result.push({
          id: node.id,
          title: node.title || "Sin nombre",
          parentId: node.parentId || null,
          children: [],
          bookmarkCount: countBookmarksInNode(node),
        });
        if (node.children) {
          traverse(node.children, path);
        }
      }
    }
  };

  traverse(nodes, "");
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

/** Obtener TODOS los bookmarks del árbol de forma recursiva */
export const getAllBookmarksRecursive = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
): Bookmark[] => {
  const bookmarks: Bookmark[] = [];
  for (const node of nodes) {
    if (node.url) {
      bookmarks.push(toBookmark(node));
    }
    if (node.children) {
      bookmarks.push(...getAllBookmarksRecursive(node.children));
    }
  }
  return bookmarks;
};

/** Build breadcrumbs from a folder ID */
export const buildBreadcrumbs = (
  folderId: string,
  allNodes: chrome.bookmarks.BookmarkTreeNode[],
): chrome.bookmarks.BookmarkTreeNode[] => {
  const breadcrumbs: chrome.bookmarks.BookmarkTreeNode[] = [];

  const findPath = (
    nodes: chrome.bookmarks.BookmarkTreeNode[],
    targetId: string,
    path: chrome.bookmarks.BookmarkTreeNode[],
  ): boolean => {
    for (const node of nodes) {
      const currentPath = [...path, node];
      if (node.id === targetId) {
        breadcrumbs.push(...currentPath);
        return true;
      }
      if (node.children && findPath(node.children, targetId, currentPath)) {
        return true;
      }
    }
    return false;
  };

  findPath(allNodes, folderId, []);
  return breadcrumbs;
};

/** Get a single node by ID */
export const getNodeById = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
  targetId: string,
): chrome.bookmarks.BookmarkTreeNode | null => {
  for (const node of nodes) {
    if (node.id === targetId) return node;
    if (node.children) {
      const found = getNodeById(node.children, targetId);
      if (found) return found;
    }
  }
  return null;
};

export const getBookmarkIdsInSubtree = (
  node: chrome.bookmarks.BookmarkTreeNode,
): Set<string> => {
  const ids = new Set<string>();
  const collect = (current: chrome.bookmarks.BookmarkTreeNode) => {
    if (current.url) {
      ids.add(current.id);
      return;
    }
    current.children?.forEach(collect);
  };
  collect(node);
  return ids;
};

export const getFolderMenuItems = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
): { id: string; title: string; level: number }[] => {
  const items: { id: string; title: string; level: number }[] = [];
  const traverse = (
    currentNodes: chrome.bookmarks.BookmarkTreeNode[],
    level: number,
  ) => {
    currentNodes.forEach((node) => {
      if (node.url) return;
      items.push({
        id: node.id,
        title: node.title || "Sin nombre",
        level,
      });
      if (node.children) traverse(node.children, level + 1);
    });
  };
  traverse(nodes, 0);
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
