import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppSelector } from '../store/hooks';
import { useArtistAudit } from './useArtistAudit';
import type { Bookmark } from '../types/bookmark';
import { CatalogConflict, catalogUpdates, readCatalog, writeCatalog } from '../utils/artistDatabase';
import {
  artistGroup, artistGroups, artistId, artistSources, catalogForWrite, editArtist, emptyCatalog, indexArtists,
  linkSearchPosts, reconcileArtistProfiles, rejectArtist, type Artist, type ArtistCatalog,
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

export function useArtistCatalog(notify: (text: string) => void) {
  const { bookmarks, folders, rootFolderId, loading, treeRequest, error } = useAppSelector(state => state.bookmarks);
  const [selected, setSelected] = useState(linkedArtist);
  const [saved, setSaved] = useState<ArtistCatalog | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const [version, setVersion] = useState(0);
  const audit = useArtistAudit(version);
  const checked = !!audit;
  const source = useMemo(() => artistSources(bookmarks, folders, rootFolderId), [bookmarks, folders, rootFolderId]);
  const index = useMemo(() => indexArtists(saved ?? emptyCatalog(), source), [saved, source]);
  const { catalog } = index;
  const automatic = useMemo(() => saved && checked && !loading && !treeRequest && !error
    ? reconcileArtistProfiles(index) : catalog, [saved, checked, loading, treeRequest, error, index, catalog]);
  const registering = automatic !== catalog && !failure;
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
    const load = () => readCatalog().then(data => {
      if (mounted) setSaved(previous => previous && previous.revision >= data.revision ? previous : data);
    }).catch(err => { if (mounted) setFailure(message(err)); });
    const channel = catalogUpdates();
    channel.addEventListener('message', load);
    void load();
    return () => {
      mounted = false;
      channel.removeEventListener('message', load);
    };
  }, [version]);

  const save = useCallback(async (
    change: () => ArtistCatalog | Promise<ArtistCatalog>, replacement?: string, background = false,
  ) => {
    if (!saved || saving) return false;
    setSaving(true);
    setFailure('');
    try {
      const next = await change();
      if (next === catalog) return true;
      const updated = await writeCatalog(saved, catalogForWrite(saved, catalog, next));
      setSaved(previous => previous && previous.revision > updated.revision ? previous : updated);
      if (selected && !updated.artists.get(selected)?.sites.length) select(replacement ?? null);
      return true;
    } catch (err) {
      if (err instanceof CatalogConflict) {
        // Another tab or the worker may already have processed this snapshot.
        // Recompute automatic work against its commit instead of overwriting it.
        try {
          const latest = await readCatalog();
          setSaved(previous => previous && previous.revision >= latest.revision ? previous : latest);
        } catch (readError) {
          setFailure(message(readError));
          return false;
        }
        if (background) return false;
      }
      setFailure(message(err));
      return false;
    } finally {
      setSaving(false);
    }
  }, [saved, catalog, saving, selected, select]);

  // Cover existing catalogs as soon as the manager opens, including profiles
  // restored via metadata instead of a Chrome bookmark event.
  useEffect(() => {
    if (registering && !saving) void save(() => automatic, undefined, true);
  }, [registering, saving, automatic, save]);

  const saveArtist = useCallback(async (artist: Artist) => {
    const id = artistId(artist.name, artistGroup(artist));
    const merged = id !== artist.id && catalog.artists.has(id);
    const ok = await save(() => editArtist(index, artist), id);
    if (ok && artist.name !== catalog.artists.get(artist.id)?.name) {
      notify(`${merged ? 'Fichas unidas' : 'Nombre actualizado'}. Se buscaron webs y posts de ${artist.name}.`);
    }
    return ok;
  }, [catalog, index, save, notify]);

  const reject = useCallback(async (artist: Artist) => {
    let summary = '';
    const ok = await save(async () => {
      const result = await rejectArtist(index, artist);
      const review = result.unresolved === 1 ? '1 web por revisar' : `${result.unresolved} webs por revisar`;
      const linked = result.linkedPosts === 1 ? '1 post con artista' : `${result.linkedPosts} posts con artista`;
      summary = `Nombre descartado · ${review} · ${linked}`;
      return result.catalog;
    });
    if (ok) notify(summary);
    return ok;
  }, [index, save, notify]);

  return useMemo(() => ({
    index, source, active, select, failure, audit, dismissError: () => setFailure(''), ready: !!saved,
    reload: () => setVersion(value => value + 1), controls: { catalog, saving: saving || registering, save, saveArtist, reject },
    available, canMatch: !!saved && !!audit && !saving && !registering && !failure && !loading && !error && available,
    reportError: setFailure,
  }), [index, source, active, select, failure, audit, saved, catalog, saving, registering, save, saveArtist, reject, available, loading, error]);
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
