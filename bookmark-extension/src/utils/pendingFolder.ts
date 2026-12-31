import { artistSources, type BookmarkRef } from './artists';
import { getAllBookmarkNodes, getAllFolders } from './bookmarkUtils';

// Resolve the direct child of the bookmarks bar, never a similarly named
// folder elsewhere. Recheck the source before acting on a potentially old card.
export async function pendingDestination(site: BookmarkRef) {
  const tree = await chrome.bookmarks.getTree();
  const bar = tree[0]?.children?.[0];
  if (!bar?.children) throw new Error('No se encontró la barra de favoritos.');
  const current = getAllBookmarkNodes(tree).find(item => item.id === site.id);
  const { artistFolderIds } = artistSources([], getAllFolders(tree), bar.id);
  if (!current?.parentId || current.url !== site.url || !artistFolderIds.has(current.parentId)) {
    throw new Error('Este favorito ya cambió de ubicación o de URL. Actualiza los favoritos.');
  }
  const folder = bar.children.find(item => !item.url && item.title.trim().toLowerCase() === 'pending 2');
  return folder ?? chrome.bookmarks.create({ parentId: bar.id, title: 'pending 2' });
}
