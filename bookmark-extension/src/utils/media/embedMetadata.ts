import { fetchVideoPageMetadata, type VideoPageMetadata } from './pageMetadataUtils';
import { readFrameMetadata } from './frameMetadata';

interface Frame {
  frameId: number;
  parentFrameId: number;
  url: string;
  errorOccurred: boolean;
}

const cache = new Map<string, VideoPageMetadata>();
const CACHE_LIMIT = 100;
const normalizePath = (path: string) => path.replace(/\/+$/, '');

export function findPlayerFrameIds(frames: Frame[], url: URL) {
  const children = new Map<number, number[]>();
  const pending: number[] = [];
  const path = normalizePath(url.pathname);
  for (const frame of frames) {
    const siblings = children.get(frame.parentFrameId) ?? [];
    siblings.push(frame.frameId);
    children.set(frame.parentFrameId, siblings);
    try {
      const candidate = new URL(frame.url);
      if (candidate.origin === url.origin && normalizePath(candidate.pathname) === path) {
        pending.push(frame.frameId);
      }
    } catch {
      // A frame may still be navigating.
    }
  }
  const selected = new Set<number>();
  while (pending.length) {
    const id = pending.pop()!;
    if (selected.has(id)) continue;
    selected.add(id);
    for (const child of children.get(id) ?? []) pending.push(child);
  }
  return frames.filter(frame => selected.has(frame.frameId) && !frame.errorOccurred)
    .map(frame => frame.frameId);
}

export async function loadEmbedMetadata(source: string, requestPermission: boolean) {
  const url = new URL(source);
  const cached = cache.get(url.href);
  if (cached) return cached;
  if (typeof chrome === 'undefined' || !chrome.runtime?.id || !chrome.permissions?.request) {
    throw new Error('Abre el gestor desde la extensión instalada en Chrome.');
  }
  const permissions = {
    permissions: ['webNavigation'], origins: ['https://*/*', 'http://*/*'],
  };
  const granted = requestPermission
    ? await chrome.permissions.request(permissions)
    : await chrome.permissions.contains(permissions);
  if (!granted) return null;

  const tab = await chrome.tabs.getCurrent();
  if (typeof tab?.id !== 'number') throw new Error('No se pudo identificar la pestaña del gestor.');
  const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
  const frameIds = findPlayerFrameIds(frames ?? [], url);
  const results = frameIds.length ? await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds },
    func: readFrameMetadata,
  }) : [];
  const metadata = results.find(entry => entry.result)?.result ?? await fetchVideoPageMetadata(url.href);
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(url.href, metadata);
  return metadata;
}
