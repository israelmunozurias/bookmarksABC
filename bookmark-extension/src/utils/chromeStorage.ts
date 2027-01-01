import { BookmarkMetadata, Category } from '../types/bookmark';
import {
  DEFAULT_THUMBNAIL_RULES,
  isThumbnailRule,
  validateThumbnailRule,
} from './media/thumbnailRuleUtils';
import type { ThumbnailRule } from './media/thumbnailRuleUtils';

const STORAGE_KEY_BOOKMARKS = 'bookmarks_data';
const STORAGE_KEY_CATEGORIES = 'categories_data';
const STORAGE_KEY_BOOKMARK_TYPES = 'bookmark_types';
const STORAGE_KEY_THUMBNAIL_RULES = 'thumbnail_rules';
const STORAGE_KEY_THUMBNAIL_RULES_VERSION = 'thumbnail_rules_version';
const THUMBNAIL_RULES_VERSION = 8;

// Allowlist durable user data. Do not export scan queues, alarms or permissions.
export const backupDefaults = {
  [STORAGE_KEY_BOOKMARKS]: [] as BookmarkMetadata[],
  [STORAGE_KEY_CATEGORIES]: [] as Category[],
  [STORAGE_KEY_BOOKMARK_TYPES]: [] as string[],
  [STORAGE_KEY_THUMBNAIL_RULES]: DEFAULT_THUMBNAIL_RULES,
  [STORAGE_KEY_THUMBNAIL_RULES_VERSION]: THUMBNAIL_RULES_VERSION,
};

export async function readBackupMetadata() {
  return await chrome.storage.local.get(backupDefaults) as typeof backupDefaults;
}

export const DEFAULT_BOOKMARK_TYPES = [
  'Sin tipo',
  'Video',
  'Art',
  'Pagina',
  'Busqueda',
];

export const saveBookmarks = async (bookmarks: BookmarkMetadata[]): Promise<void> => {
  await chrome.storage.local.set({ [STORAGE_KEY_BOOKMARKS]: bookmarks });
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export const loadBookmarks = async (): Promise<BookmarkMetadata[]> => {
  const result = await chrome.storage.local.get(STORAGE_KEY_BOOKMARKS);
  const stored: unknown = result[STORAGE_KEY_BOOKMARKS];
  if (!Array.isArray(stored)) return [];

  let hasLegacyFields = false;
  const bookmarks: BookmarkMetadata[] = [];
  for (const item of stored) {
    if (!isRecord(item) || typeof item.id !== 'string') continue;
    if (
      'title' in item ||
      'url' in item ||
      'folderId' in item ||
      'folderName' in item ||
      'dateAdded' in item ||
      'faviconUrl' in item ||
      'folderPath' in item ||
      'isDead' in item
    ) {
      hasLegacyFields = true;
    }
    // Remove the retired exclusion flag from older metadata records.
    if ('notArtist' in item) hasLegacyFields = true;

    const metadata: BookmarkMetadata = { id: item.id };
    if (typeof item.isViewed === 'boolean') metadata.isViewed = item.isViewed;
    if (Array.isArray(item.categories)) {
      metadata.categories = item.categories.filter(
        (category): category is string => typeof category === 'string',
      );
    }
    if (item.favoriteType === 'manual' || item.favoriteType === 'auto') {
      metadata.favoriteType = item.favoriteType;
    }
    if (typeof item.contentType === 'string') metadata.contentType = item.contentType;
    if (
      typeof item.rating === 'number' &&
      Number.isInteger(item.rating) &&
      item.rating >= 0 &&
      item.rating <= 4
    ) {
      metadata.rating = item.rating;
    }
    bookmarks.push(metadata);
  }

  if (hasLegacyFields) {
    await saveBookmarks(bookmarks);
  }
  return bookmarks;
};

export const loadBookmarkTypes = async (): Promise<string[]> => {
  const result = await chrome.storage.local.get(STORAGE_KEY_BOOKMARK_TYPES);
  const stored: unknown = result[STORAGE_KEY_BOOKMARK_TYPES];
  const customTypes = Array.isArray(stored)
    ? stored.filter((type): type is string => typeof type === 'string')
    : [];
  return [
    ...DEFAULT_BOOKMARK_TYPES,
    ...customTypes
      .map((type) => type.trim())
      .filter(
        (type) =>
          type.length > 0 &&
          !DEFAULT_BOOKMARK_TYPES.some(
            (defaultType) => defaultType.toLocaleLowerCase() === type.toLocaleLowerCase(),
          ),
      ),
  ].filter((type, index, types) =>
    types.findIndex((candidate) => candidate.toLocaleLowerCase() === type.toLocaleLowerCase()) === index,
  );
};

export const saveBookmarkTypes = async (types: string[]): Promise<string[]> => {
  const normalizedTypes = [
    ...DEFAULT_BOOKMARK_TYPES,
    ...types.map((type) => type.trim()).filter(Boolean),
  ].filter((type, index, allTypes) =>
    allTypes.findIndex((candidate) => candidate.toLocaleLowerCase() === type.toLocaleLowerCase()) === index,
  );
  await chrome.storage.local.set({
    [STORAGE_KEY_BOOKMARK_TYPES]: normalizedTypes,
  });
  return normalizedTypes;
};

export const saveCategories = async (categories: Category[]): Promise<void> => {
  await chrome.storage.local.set({ [STORAGE_KEY_CATEGORIES]: categories });
};

export const loadCategories = async (): Promise<Category[]> => {
  const result = await chrome.storage.local.get(STORAGE_KEY_CATEGORIES);
  return (result[STORAGE_KEY_CATEGORIES] as Category[] | undefined) ?? [];
};

export const saveThumbnailRules = async (rules: ThumbnailRule[]): Promise<void> => {
  for (const rule of rules) {
    if (!isThumbnailRule(rule)) {
      throw new Error('No se pudo guardar una regla de miniatura con formato inválido.');
    }
    const validationError = validateThumbnailRule(rule);
    if (validationError) throw new Error(validationError);
  }
  await chrome.storage.local.set({
    [STORAGE_KEY_THUMBNAIL_RULES]: rules,
    [STORAGE_KEY_THUMBNAIL_RULES_VERSION]: THUMBNAIL_RULES_VERSION,
  });
};

export const loadThumbnailRules = async (): Promise<ThumbnailRule[]> => {
  const result = await chrome.storage.local.get([
    STORAGE_KEY_THUMBNAIL_RULES,
    STORAGE_KEY_THUMBNAIL_RULES_VERSION,
  ]);
  const storedRules: unknown = result[STORAGE_KEY_THUMBNAIL_RULES];
  if (storedRules === undefined) {
    const defaultRules = DEFAULT_THUMBNAIL_RULES.map((rule) => ({ ...rule }));
    await chrome.storage.local.set({
      [STORAGE_KEY_THUMBNAIL_RULES]: defaultRules,
      [STORAGE_KEY_THUMBNAIL_RULES_VERSION]: THUMBNAIL_RULES_VERSION,
    });
    return defaultRules;
  }
  if (!Array.isArray(storedRules) || !storedRules.every(isThumbnailRule)) {
    throw new Error('Las reglas de miniatura guardadas tienen un formato inválido.');
  }
  for (const rule of storedRules) {
    const validationError = validateThumbnailRule(rule);
    if (validationError) {
      throw new Error(`Una regla de miniatura guardada no es válida: ${validationError}`);
    }
  }
  const storedVersion = result[STORAGE_KEY_THUMBNAIL_RULES_VERSION];
  if (typeof storedVersion !== 'number' || storedVersion < THUMBNAIL_RULES_VERSION) {
    let updatedRules = storedRules.filter((rule) => {
      const domain = rule.domain.toLowerCase().replace(/^www\./, '');
      return (
        domain !== 'playvids.com' &&
        !domain.endsWith('.playvids.com')
      );
    });
    for (const rule of DEFAULT_THUMBNAIL_RULES.filter((item) => item.domain === 'pornpics.com')) {
      if (!updatedRules.some((storedRule) => storedRule.template === rule.template)) {
        updatedRules.push({ ...rule });
      }
    }
    await chrome.storage.local.set({
      [STORAGE_KEY_THUMBNAIL_RULES]: updatedRules,
      [STORAGE_KEY_THUMBNAIL_RULES_VERSION]: THUMBNAIL_RULES_VERSION,
    });
    return updatedRules;
  }
  return storedRules;
};
