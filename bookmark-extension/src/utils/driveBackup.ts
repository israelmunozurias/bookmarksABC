import { backupLocation, readCatalog, writeCatalog, type BackupLocation } from './artistDatabase';
import { primaryDomainLimit, type Artist, type ArtistCatalog, type BookmarkRef } from './artists';
import { backupDefaults, readBackupMetadata } from './chromeStorage';
import { isThumbnailRule, validateThumbnailRule } from './media/thumbnailRuleUtils';

export const backupAlarm = 'bookmark-abc-drive-backup';
export const backupStatusKey = 'drive_backup_status';
export const backupFilename = 'BookmarkABC.json';
export interface BackupStatus {
  folder?: string;
  checkedAt: number;
  savedAt?: number;
  version?: string;
  conflict?: boolean;
  error?: string;
}
type Action = 'check' | 'save' | 'automatic' | 'restore' | 'replace' | 'disconnect';
type Directory = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};
type Data = { catalog: Omit<ArtistCatalog, 'artists'> & { artists: Artist[] }; metadata: typeof backupDefaults };
interface BackupFile {
  format: 'BookmarkABC';
  version: 1;
  savedAt: number;
  data: Data;
}

function strings(items: unknown): items is string[] {
  return Array.isArray(items) && items.every(item => typeof item === 'string');
}
function refs(items: BookmarkRef[]) {
  return Array.isArray(items) && items.every(item => item && typeof item.id === 'string' &&
    typeof item.title === 'string' && typeof item.url === 'string' && /^https?:\/\//i.test(item.url) &&
    !!new URL(item.url).hostname);
}

function validateData({ catalog, metadata }: Data) {
  const validDomains = (domains: string[]) => strings(domains) &&
    domains.every(domain => !!domain && new URL('https://' + domain).hostname === domain);
  const validSettings = (settings: Pick<ArtistCatalog, 'fields' | 'review' | 'excludedNames'>) =>
    strings(settings.fields) && refs(settings.review) && strings(settings.excludedNames ?? []);
  return Number.isSafeInteger(catalog.revision) && catalog.revision >= 0 &&
    validDomains(catalog.domains) && ['count', 'primary', 'manual', undefined].includes(catalog.domainOrder) &&
    (catalog.primaryCount === undefined || (Number.isInteger(catalog.primaryCount) &&
      catalog.primaryCount >= 0 && catalog.primaryCount <= primaryDomainLimit)) &&
    validSettings(catalog) && strings(catalog.directoryExclusions ?? []) &&
    strings(catalog.nameCleanupRules ?? []) &&
    (!catalog.men || (validSettings(catalog.men) && validDomains(catalog.men.domains ?? []))) &&
    Array.isArray(catalog.artists) && catalog.artists.every(a => typeof a.id === 'string' &&
      typeof a.name === 'string' && refs(a.sites) && refs(a.posts) && a.traits &&
      Object.values(a.traits).every(value => typeof value === 'string')) &&
    new Set(catalog.artists.map(a => a.id)).size === catalog.artists.length &&
    Object.keys(metadata).every(k => Object.prototype.hasOwnProperty.call(backupDefaults, k)) &&
    Array.isArray(metadata.bookmarks_data) && metadata.bookmarks_data.every(b => typeof b.id === 'string' &&
      strings(b.categories ?? [])) &&
    Array.isArray(metadata.categories_data) && metadata.categories_data.every(c =>
      typeof c.id === 'string' && typeof c.name === 'string' && typeof c.color === 'string') &&
    strings(metadata.bookmark_types) && Number.isInteger(metadata.thumbnail_rules_version) &&
    Array.isArray(metadata.thumbnail_rules) && metadata.thumbnail_rules.every(r => isThumbnailRule(r) && !validateThumbnailRule(r));
}

export function parseBackup(text: string): BackupFile {
  try {
    const file: BackupFile = JSON.parse(text);
    if (file.format === 'BookmarkABC' && file.version === 1 &&
        Number.isFinite(file.savedAt) && validateData(file.data)) return file;
  } catch {
    // A partial sync or another application may have created this file.
  }
  throw new Error('El archivo BookmarkABC.json está dañado o tiene un formato incompatible. Se conservó sin cambios.');
}

export function backupData(catalog: ArtistCatalog, metadata: Data['metadata']): Data {
  return { catalog: { ...catalog, artists: Array.from(catalog.artists.values()) }, metadata };
}

async function readCopy(folder: FileSystemDirectoryHandle) {
  let handle: FileSystemFileHandle;
  try {
    handle = await folder.getFileHandle(backupFilename);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') return;
    throw err;
  }
  const text = await (await handle.getFile()).text();
  return { file: parseBackup(text), version: await fingerprint(text) };
}

async function fingerprint(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

async function restoreData(data: Data) {
  const [current, previous] = await Promise.all([readCatalog(), readBackupMetadata()]);
  const { artists, ...settings } = data.catalog;
  const next = { ...settings, artists: new Map(artists.map(a => [a.id, a])) };
  await chrome.storage.local.set(data.metadata);
  try {
    await writeCatalog(current, next);
  } catch (err) {
    await chrome.storage.local.set(previous);
    throw err;
  }
}

// Drive for desktop synchronizes this file. Keep the previous file until the
// write is closed and never silently overwrite a changed or unfamiliar copy.
export async function syncCopy(location: BackupLocation, action: Action, expected?: string): Promise<BackupStatus> {
  const { folder } = location;
  const base = { folder: folder.name, checkedAt: Date.now() };
  if (await (folder as Directory).queryPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new Error('Chrome necesita acceso a la carpeta. Pulsa «Respaldar ahora» para autorizarlo.');
  }
  const copy = await readCopy(folder);
  const status = { ...base, savedAt: copy?.file.savedAt, version: copy?.version };
  if ((action === 'restore' || action === 'replace') && (!copy || expected !== copy.version)) {
    throw new Error('El archivo cambió desde la última consulta. Vuelve a abrir el respaldo.');
  }
  if (action === 'restore' && copy) {
    await restoreData(copy.file.data);
    await backupLocation({ folder, lastFile: copy.version });
    return status;
  }
  if (copy && action !== 'replace' && copy.version !== location.lastFile) return { ...status, conflict: true };
  if (action === 'check') return status;

  const [catalog, metadata] = await Promise.all([readCatalog(), readBackupMetadata()]);
  const data = backupData(catalog, metadata);
  if (!validateData(data)) throw new Error('Los datos locales no superaron la validación. Se conservó el respaldo existente.');
  if (copy && action !== 'replace') {
    if (copy.file.data.catalog.artists.length && !catalog.artists.size) return { ...status, conflict: true };
    if (action === 'automatic' && JSON.stringify(copy.file.data) === JSON.stringify(data)) return status;
  }
  const file: BackupFile = { format: 'BookmarkABC', version: 1, savedAt: Date.now(), data };
  const text = JSON.stringify(file);
  const version = await fingerprint(text);
  if ((await readCopy(folder))?.version !== copy?.version) {
    throw new Error('El respaldo cambió durante el guardado. Se conservó la otra copia.');
  }
  const handle = await folder.getFileHandle(backupFilename, { create: true });
  const stream = await handle.createWritable();
  try {
    await stream.write(text);
    await stream.close();
  } catch (err) {
    await stream.abort().catch(() => {});
    throw err;
  }
  await backupLocation({ folder, lastFile: version });
  return { ...base, savedAt: file.savedAt, version };
}

export async function driveBackup(action: Action, expected?: string, selected?: FileSystemDirectoryHandle) {
  return navigator.locks.request(backupAlarm, async () => {
    if (selected) await backupLocation({ folder: selected });
    if (action === 'disconnect') await backupLocation(null);
    const location = await backupLocation();
    let status: BackupStatus = { checkedAt: Date.now() };
    if (location) {
      if ((await chrome.alarms.get(backupAlarm))?.periodInMinutes !== 5) {
        await chrome.alarms.create(backupAlarm, { periodInMinutes: 5 });
      }
      try {
        status = await syncCopy(location, action, expected);
      } catch (err) {
        status = { ...status, folder: location.folder.name, error: err instanceof Error ? err.message : String(err) };
      }
    } else {
      await chrome.alarms.clear(backupAlarm);
      if (action === 'check') return status;
    }
    await chrome.storage.local.set({ [backupStatusKey]: status });
    return status;
  });
}

export async function authorizeFolder(change: boolean) {
  if (change) {
    const picker = window as Window & {
      showDirectoryPicker?(options: { id: string; mode: 'readwrite' }): Promise<Directory>;
    };
    if (!picker.showDirectoryPicker) throw new Error('Abre la extensión en Chrome para elegir una carpeta de Drive.');
    return picker.showDirectoryPicker({ id: 'bookmark-abc-drive', mode: 'readwrite' });
  }
  const location = await backupLocation();
  if (!location || await (location.folder as Directory).requestPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new Error('No se autorizó la carpeta de Drive.');
  }
}
