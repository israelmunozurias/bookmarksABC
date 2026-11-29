import type { BookmarkFolder, BookmarkItem } from '../types/bookmark.types';
import { ThumbnailService } from './ThumbnailService';

type ChromeNode = chrome.bookmarks.BookmarkTreeNode;

export class BookmarkService {
  static async getTree(): Promise<BookmarkFolder[]> {
    const tree = await chrome.bookmarks.getTree();
    return (tree[0]?.children ?? [])
      .filter(node => !node.url)
      .map(node => this.mapFolder(node, node.title));
  }

  private static mapFolder(node: ChromeNode, parentName: string): BookmarkFolder {
    const children = node.children ?? [];
    const folder: BookmarkFolder = {
      id: node.id,
      title: node.title || 'Carpeta sin nombre',
      bookmarks: [],
      children: []
    };

    for (const child of children) {
      if (child.url) {
        folder.bookmarks.push(this.mapBookmark(child, folder.title));
      } else {
        folder.children.push(this.mapFolder(child, folder.title || parentName));
      }
    }
    return folder;
  }

  private static mapBookmark(node: ChromeNode, folderName: string): BookmarkItem {
    const url = node.url ?? '';
    const video = this.isVideoUrl(url);
    return {
      id: node.id,
      title: node.title || url,
      url,
      dateAdded: node.dateAdded,
      parentId: node.parentId,
      folderName,
      type: video ? 'video' : 'page',
      favicon: ThumbnailService.getFavicon(url),
      thumbnail: ThumbnailService.getFavicon(url)
    };
  }

  private static isVideoUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      return /(^|\.)youtu\.be$|(^|\.)youtube\.com$|(^|\.)vimeo\.com$|(^|\.)dailymotion\.com$/i.test(parsed.hostname)
        || /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(parsed.pathname + parsed.search);
    } catch {
      return false;
    }
  }

  static async getAll(): Promise<BookmarkItem[]> {
    const tree = await chrome.bookmarks.getTree();
    const result: BookmarkItem[] = [];

    const visit = (node: ChromeNode, folderName: string): void => {
      if (node.url) {
        result.push(this.mapBookmark(node, folderName));
        return;
      }
      const nextFolder = node.title || folderName;
      node.children?.forEach(child => visit(child, nextFolder));
    };

    tree.forEach(root => visit(root, 'Favoritos'));
    return result;
  }

  static async getFolderContents(folderId: string): Promise<BookmarkItem[]> {
    const nodes = await chrome.bookmarks.getSubTree(folderId);
    const root = nodes[0];
    if (!root) return [];

    const result: BookmarkItem[] = [];
    const visit = (node: ChromeNode, folderName: string): void => {
      if (node.url) {
        result.push(this.mapBookmark(node, folderName));
        return;
      }
      const next = node.title || folderName;
      node.children?.forEach(child => visit(child, next));
    };

    root.children?.forEach(child => visit(child, root.title || 'Carpeta'));
    return result;
  }

  static async update(id: string, title: string, url: string): Promise<void> {
    await chrome.bookmarks.update(id, { title, url });
  }

  static async remove(id: string): Promise<void> {
    await chrome.bookmarks.remove(id);
  }

  static async move(id: string, parentId: string): Promise<void> {
    await chrome.bookmarks.move(id, { parentId });
  }

  static async getFolderTargets(): Promise<Array<{ id: string; title: string }>> {
    const tree = await chrome.bookmarks.getTree();
    const result: Array<{ id: string; title: string }> = [];
    const visit = (node: ChromeNode, path: string): void => {
      if (!node.url) {
        const nextPath = node.title ? (path ? `${path} / ${node.title}` : node.title) : path;
        if (node.id !== '0') result.push({ id: node.id, title: nextPath || 'Carpeta' });
        node.children?.forEach(child => visit(child, nextPath));
      }
    };
    tree.forEach(node => visit(node, ''));
    return result;
  }
}
