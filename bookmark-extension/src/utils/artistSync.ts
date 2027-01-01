import { CatalogConflict, readCatalog, writeCatalog } from './artistDatabase';
import { artistSources, catalogForWrite, indexArtists, reconcileArtistPosts, reconcileArtistProfiles } from './artists';
import { loadBookmarkSnapshot } from './bookmarkSnapshot';
import { artistAuditKey, type ArtistAuditStatus } from '../types/artistAudit';

export const artistAuditAlarm = 'artist-profile-audit';
export const artistRetryAlarm = 'artist-profile-retry';
const periodInMinutes = 15;

async function reconcileBookmarks() {
  const { bookmarks, folders, rootId } = await loadBookmarkSnapshot();
  const source = artistSources(bookmarks, folders, rootId);
  if (!source.profiles.size) return;
  const saved = await readCatalog();
  const index = indexArtists(saved, source);
  const profiles = reconcileArtistProfiles(index);
  const next = await reconcileArtistPosts(profiles, source);
  if (next !== index.catalog) {
    await writeCatalog(saved, catalogForWrite(saved, index.catalog, next));
  }
}

// Recreate a missing alarm without postponing the next check on every event.
export async function ensureArtistAlarm() {
  const alarm = await chrome.alarms.get(artistAuditAlarm);
  if (alarm?.periodInMinutes !== periodInMinutes) {
    await chrome.alarms.create(artistAuditAlarm, { periodInMinutes });
  }
}

export async function auditArtists(): Promise<ArtistAuditStatus> {
  let status: ArtistAuditStatus;
  try {
    await ensureArtistAlarm();
    for (let attempt = 0; ; attempt++) {
      try {
        await reconcileBookmarks();
        break;
      } catch (error) {
        // A simultaneous edit has priority. Re-read its revision and the tree.
        if (!(error instanceof CatalogConflict) || attempt >= 2) throw error;
      }
    }
    await chrome.alarms.clear(artistRetryAlarm);
    status = { checkedAt: Date.now() };
  } catch (error) {
    status = { checkedAt: Date.now(), error: error instanceof Error ? error.message : String(error) };
    await chrome.alarms.create(artistRetryAlarm, { delayInMinutes: 1 });
  }
  await chrome.storage.local.set({ [artistAuditKey]: status });
  return status;
}

// Start work in the event's own turn. A second event during the audit needs
// a fresh snapshot, but multiple callers can await the same final result.
export function createArtistSync<T>(audit: () => Promise<T>) {
  let running: Promise<T> | undefined;
  let dirty = false;
  return function schedule() {
    dirty = true;
    return running ??= Promise.resolve().then(async () => {
      try {
        let result: T;
        do {
          dirty = false;
          result = await audit();
        } while (dirty);
        return result;
      } finally {
        running = undefined;
      }
    });
  };
}
