import { isDeadFolder } from '../types/deadUrlScan';
import { checkUrlAvailability } from './urlAvailability';
import type { UrlAvailability } from './urlAvailability';

const MAX_REQUESTS = 20;
const MAX_PER_ORIGIN = 6;

interface Candidate {
  id: string;
  url: string;
  dateAdded: number;
  origin: string;
  requestUrl: string;
}

export function buildScanQueue(
  tree: chrome.bookmarks.BookmarkTreeNode[],
  bookmarkIds: string[],
): Candidate[] {
  const requested = new Set(bookmarkIds);
  const stack = [...tree];
  const queue: Candidate[] = [];
  while (stack.length) {
    const node = stack.pop()!;
    if (!node.url) {
      if (node.children && !isDeadFolder(node.title)) {
        for (let i = node.children.length - 1; i >= 0; i--) {
          stack.push(node.children[i]);
        }
      }
      continue;
    }
    if (!requested.has(node.id)) continue;
    try {
      const parsed = new URL(node.url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      parsed.hash = ''; // Fragments don't travel over HTTP. Keep the original URL per ID.
      queue.push({
        id: node.id, url: node.url, dateAdded: node.dateAdded ?? 0,
        requestUrl: parsed.href, origin: parsed.origin,
      });
    } catch {
      // Ignore malformed bookmarks without interrupting the scan.
    }
  }
  return queue.sort((a, b) => a.dateAdded - b.dateAdded);
}

interface OriginQueue {
  groups: Candidate[][];
  next: number;
  active: number;
}

export async function scanQueue(
  pending: Candidate[],
  signal: AbortSignal,
  record: (items: Candidate[], result: UrlAvailability) => void,
) {
  const byUrl = new Map<string, Candidate[]>();
  const byOrigin = new Map<string, OriginQueue>();
  for (const item of pending) {
    const duplicates = byUrl.get(item.requestUrl);
    if (duplicates) {
      duplicates.push(item);
      continue;
    }
    const group = [item];
    byUrl.set(item.requestUrl, group);
    let origin = byOrigin.get(item.origin);
    if (!origin) {
      origin = { groups: [], next: 0, active: 0 };
      byOrigin.set(item.origin, origin);
    }
    origin.groups.push(group);
  }

  // Rotate eligible origins. A saturated origin rejoins when a slot opens.
  const ready = Array.from(byOrigin.values());
  let cursor = 0;
  async function worker() {
    while (!signal.aborted && cursor < ready.length) {
      const origin = ready[cursor++];
      const group = origin.groups[origin.next++];
      origin.active++;
      if (origin.next < origin.groups.length && origin.active < MAX_PER_ORIGIN) {
        ready.push(origin);
      }
      const result = await checkUrlAvailability(group[0].requestUrl, signal);
      if (signal.aborted) return;
      record(group, result);
      if (origin.active === MAX_PER_ORIGIN && origin.next < origin.groups.length) {
        ready.push(origin);
      }
      origin.active--;
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_REQUESTS, byUrl.size) }, worker));
}
