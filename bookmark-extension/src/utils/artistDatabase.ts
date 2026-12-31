import { emptyCatalog, type Artist, type ArtistCatalog } from './artists';

type Settings = Omit<ArtistCatalog, 'artists'>;

export class CatalogConflict extends Error {}

// Reuse a channel per tab/worker so our own commits never trigger a reload.
let updates: BroadcastChannel | undefined;
export function catalogUpdates() {
  return updates ??= new BroadcastChannel('bookmark-abc-artists');
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bookmark-abc-artists', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('artists', { keyPath: 'id' });
      request.result.createObjectStore('settings');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

// The folder grant stays on this device. It is not part of the catalog export.
export interface BackupLocation {
  folder: FileSystemDirectoryHandle;
  lastFile?: string;
}

export async function backupLocation(next?: BackupLocation | null): Promise<BackupLocation | undefined> {
  const db = await openDatabase();
  try {
    return await new Promise<BackupLocation | undefined>((resolve, reject) => {
      const tx = db.transaction('settings', next === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('settings');
      if (next === null) store.delete('backupLocation');
      else if (next) store.put(next, 'backupLocation');
      const record = store.get('backupLocation');
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(record.result);
    });
  } finally {
    db.close();
  }
}

export async function readCatalog(): Promise<ArtistCatalog> {
  const db = await openDatabase();
  try {
    return await new Promise<ArtistCatalog>((resolve, reject) => {
      const tx = db.transaction(['artists', 'settings']);
      const records: IDBRequest<Artist[]> = tx.objectStore('artists').getAll();
      const settings: IDBRequest<Settings | undefined> = tx.objectStore('settings').get('catalog');
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve({
        ...(settings.result ?? emptyCatalog()),
        artists: new Map(records.result.map(artist => [artist.id, artist])),
      });
    });
  } finally {
    db.close();
  }
}

// Commit the progress and changed artists together, including when two manager tabs are open.
export async function writeCatalog(previous: ArtistCatalog, next: ArtistCatalog): Promise<ArtistCatalog> {
  const db = await openDatabase();
  try {
    return await new Promise<ArtistCatalog>((resolve, reject) => {
      const tx = db.transaction(['artists', 'settings'], 'readwrite');
      const artists = tx.objectStore('artists');
      const settings = tx.objectStore('settings');
      const current: IDBRequest<Settings | undefined> = settings.get('catalog');
      const revision = previous.revision + 1;
      tx.onabort = () => reject(tx.error ?? new CatalogConflict('Se actualizó el catálogo. Vuelve a intentar el cambio.'));
      tx.oncomplete = () => {
        resolve({ ...next, revision });
        catalogUpdates().postMessage(revision);
      };
      current.onsuccess = () => {
        if ((current.result?.revision ?? 0) !== previous.revision) {
          tx.abort();
          return;
        }
        for (const id of previous.artists.keys()) {
          if (!next.artists.has(id)) artists.delete(id);
        }
        for (const [id, artist] of next.artists) {
          if (previous.artists.get(id) !== artist) artists.put(artist);
        }
        const { artists: _artists, ...preferences } = next;
        settings.put({ ...preferences, revision }, 'catalog');
      };
    });
  } finally {
    db.close();
  }
}
