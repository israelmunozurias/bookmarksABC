import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_THUMBNAIL_RULES } from '../utils/media/thumbnailRuleUtils';
import type { ThumbnailRule } from '../utils/media/thumbnailRuleUtils';
import {
  DEFAULT_BOOKMARK_TYPES,
  loadBookmarkTypes,
  loadThumbnailRules,
  saveBookmarkTypes,
  saveThumbnailRules,
} from '../utils/chromeStorage';

export function useBookmarkPreferences() {
  const [thumbnailRules, setThumbnailRules] = useState<ThumbnailRule[]>(
    () => DEFAULT_THUMBNAIL_RULES.map((rule) => ({ ...rule })),
  );
  const [thumbnailRulesError, setThumbnailRulesError] = useState<string | null>(null);
  const [bookmarkTypes, setBookmarkTypes] = useState<string[]>(DEFAULT_BOOKMARK_TYPES);
  const [bookmarkTypesError, setBookmarkTypesError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    let active = true;
    loadThumbnailRules()
      .then((rules) => {
        if (active) setThumbnailRules(rules);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setThumbnailRulesError(
            loadError instanceof Error ? loadError.message : 'No se pudieron cargar las reglas.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    let active = true;
    loadBookmarkTypes()
      .then((types) => {
        if (active) setBookmarkTypes(types);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setBookmarkTypesError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar los tipos de favoritos.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);


  const handleSaveThumbnailRules = async (rules: ThumbnailRule[]) => {
    await saveThumbnailRules(rules);
    setThumbnailRules(rules);
    setThumbnailRulesError(null);
  };


  const handleAddBookmarkType = useCallback(async (type: string) => {
    const savedTypes = await saveBookmarkTypes([...bookmarkTypes, type]);
    setBookmarkTypes(savedTypes);
    setBookmarkTypesError(null);
  }, [bookmarkTypes]);


  return {
    thumbnailRules, thumbnailRulesError, bookmarkTypes, bookmarkTypesError,
    saveRules: handleSaveThumbnailRules, addType: handleAddBookmarkType,
  };
}
