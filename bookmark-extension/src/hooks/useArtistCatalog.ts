import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppSelector } from '../store/hooks';
import type { Bookmark } from '../types/bookmark';
import { readCatalog, writeCatalog } from '../utils/artistDatabase';
import {
  artistGroups, artistSources, catalogForWrite, emptyCatalog, indexArtists, linkSearchPosts, type ArtistCatalog,
} from '../utils/artists';

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function linkedArtist() {
  const prefix = '#artista/';
  if (!location.hash.startsWith(prefix)) return null;
  try {
    return decodeURIComponent(location.hash.slice(prefix.length)) || null;
  } catch {
    return null;
  }
}

export function useArtistCatalog() {
  const { bookmarks, folders, rootFolderId, loading, error } = useAppSelector(state => state.bookmarks);
  const [selected, setSelected] = useState(linkedArtist);
  const [saved, setSaved] = useState<ArtistCatalog | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const [version, setVersion] = useState(0);
  const source = useMemo(() => artistSources(bookmarks, folders, rootFolderId), [bookmarks, folders, rootFolderId]);
  const index = useMemo(() => indexArtists(saved ?? emptyCatalog(), source), [saved, source]);
  const { catalog } = index;
  const available = artistGroups.some(group => source.groups[group].folder);
  const artist = selected ? catalog.artists.get(selected) : null;
  const active = artist?.sites.length ? artist : null;

  useEffect(() => {
    const follow = () => setSelected(linkedArtist());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  const select = useCallback((id: string | null) => {
    if (linkedArtist()) {
      history.replaceState(null, '', location.pathname + location.search + (id ? '#artista/' + encodeURIComponent(id) : ''));
    }
    setSelected(id);
  }, []);

  useEffect(() => {
    let mounted = true;
    setFailure('');
    readCatalog().then(data => {
      if (mounted) setSaved(previous => previous && previous.revision > data.revision ? previous : data);
    }).catch(err => { if (mounted) setFailure(message(err)); });
    return () => { mounted = false; };
  }, [version]);

  const save = useCallback(async (change: () => ArtistCatalog | Promise<ArtistCatalog>) => {
    if (!saved || saving) return false;
    setSaving(true);
    setFailure('');
    try {
      const next = await change();
      if (next === catalog) return true;
      const updated = await writeCatalog(saved, catalogForWrite(saved, catalog, next));
      setSaved(updated);
      if (selected && !updated.artists.get(selected)?.sites.length) select(null);
      return true;
    } catch (err) {
      setFailure(message(err));
      return false;
    } finally {
      setSaving(false);
    }
  }, [saved, catalog, saving, selected, select]);

  return useMemo(() => ({
    index, source, active, select, failure, dismissError: () => setFailure(''), ready: !!saved,
    reload: () => setVersion(value => value + 1), controls: { catalog, saving, save },
    available, canMatch: !!saved && !saving && !failure && !loading && !error && available,
    reportError: setFailure,
  }), [index, source, active, select, failure, saved, catalog, saving, save, available, loading, error]);
}

// Discover associations before applying filters that depend on them. The
// directory index supplies the visible links, also when no search is active.
export function useLinkSearchPosts(directory: ReturnType<typeof useArtistCatalog>, results?: Bookmark[]) {
  const { canMatch, controls: { catalog, save }, source, index, reportError } = directory;
  const last = useRef<{ items: Bookmark[]; revision: number }>();
  useEffect(() => {
    if (!results?.length || !canMatch ||
        (last.current?.items === results && last.current.revision === catalog.revision)) return;
    const controller = new AbortController();
    linkSearchPosts(results, catalog, source, controller.signal, index.owners).then(async result => {
      if (!result || controller.signal.aborted) return;
      const changed = result.catalog !== catalog;
      if (changed && !await save(() => result.catalog)) return;
      last.current = { items: results, revision: catalog.revision + Number(changed) };
    }).catch(err => { if (!controller.signal.aborted) reportError(message(err)); });
    return () => controller.abort();
  }, [results, canMatch, catalog, source, index, save, reportError]);
}
