import { Bookmark, Category } from '../types/bookmark';
import {
  DEFAULT_THUMBNAIL_RULES,
  isThumbnailRule,
  validateThumbnailRule,
} from './media/thumbnailRuleUtils';
import type { ThumbnailRule } from './media/thumbnailRuleUtils';

const STORAGE_KEY_BOOKMARKS = 'bookmarks_data';
const STORAGE_KEY_CATEGORIES = 'categories_data';
const STORAGE_KEY_THUMBNAIL_RULES = 'thumbnail_rules';
const STORAGE_KEY_THUMBNAIL_RULES_VERSION = 'thumbnail_rules_version';
const THUMBNAIL_RULES_VERSION = 8;

export const saveBookmarks = async (bookmarks: Bookmark[]): Promise<void> => {
  await chrome.storage.local.set({ [STORAGE_KEY_BOOKMARKS]: bookmarks });
};

export const loadBookmarks = async (): Promise<Bookmark[]> => {
  const result = await chrome.storage.local.get(STORAGE_KEY_BOOKMARKS);
  return (result[STORAGE_KEY_BOOKMARKS] as Bookmark[] | undefined) ?? [];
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
