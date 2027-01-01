import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { fetchTreeAndBookmarks } from '../store/bookmarkSlice';
import { useArtistAudit } from './useArtistAudit';
import { CatalogConflict, catalogUpdates, readCatalog, writeCatalog } from '../utils/artistDatabase';
import { loadBookmarks } from '../utils/chromeStorage';
import { loadBookmarkSnapshot } from '../utils/bookmarkSnapshot';
import {
  artistGroup, artistGroups, artistId, artistSources, catalogForWrite, createArtistsFromReviewedProfiles,
  clearArtistCatalog, editArtist, emptyCatalog, indexArtists, refreshArtistDetails,
  rejectArtist, type Artist, type ArtistCatalog,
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
  const dispatch = useAppDispatch();
  const { bookmarks, folders, rootFolderId, loading, error } = useAppSelector(state => state.bookmarks);
  const [selected, setSelected] = useState(linkedArtist);
  const [saved, setSaved] = useState<ArtistCatalog | null>(null);
  const [saving, setSaving] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [failure, setFailure] = useState('');
  const [version, setVersion] = useState(0);
  const { status: audit, running: auditing, run: runAudit } = useArtistAudit(version);
  const source = useMemo(() => artistSources(bookmarks, folders, rootFolderId), [bookmarks, folders, rootFolderId]);
  const index = useMemo(() => indexArtists(saved ?? emptyCatalog(), source), [saved, source]);
  const { catalog } = index;
  const registering = false;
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
  const reload = useCallback(() => setVersion(value => value + 1), []);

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

  const processReviewed = useCallback(() => save(() => createArtistsFromReviewedProfiles(index)), [index, save]);

  const searchPosts = useCallback(async (artist?: Artist) => {
    if (artist) return save(() => refreshArtistDetails(index, artist).then(result => result.catalog));
    setAssigning(true);
    try {
      const auditResult = await runAudit();
      if (auditResult.error) return false;
      await dispatch(fetchTreeAndBookmarks({ silent: true })).unwrap();
      await loadBookmarks();
      const snapshot = await loadBookmarkSnapshot();
      const latest = await readCatalog();
      const freshSource = artistSources(snapshot.bookmarks, snapshot.folders, snapshot.rootId);
      const freshIndex = indexArtists(latest, freshSource);
      const result = await refreshArtistDetails(freshIndex);
      const next = result.catalog === freshIndex.catalog
        ? latest
        : await writeCatalog(latest, catalogForWrite(latest, freshIndex.catalog, result.catalog));
      setSaved(next);
      const profiles = result.totals.artists === 1 ? '1 ficha' : `${result.totals.artists} fichas`;
      const sites = result.totals.sites === 1 ? '1 web oficial' : `${result.totals.sites} webs oficiales`;
      const videos = result.totals.videoLinks === 1 ? '1 vínculo a video' : `${result.totals.videoLinks} vínculos a videos`;
      notify(`Búsqueda terminada · ${profiles} · ${sites} · ${videos}`);
      return true;
    } catch (err) {
      setFailure(message(err));
      return false;
    } finally {
      setAssigning(false);
    }
  }, [dispatch, index, notify, runAudit, save]);

  const resetArtists = useCallback(async () => {
    if (!saved || saving || !window.confirm(
      '¿Limpiar todas las fichas de artistas, webs, posts y revisiones? Las prioridades y reglas se conservarán.',
    )) return false;
    return save(() => clearArtistCatalog(catalog));
  }, [catalog, save, saved, saving]);

  return useMemo(() => ({
    index, source, active, select, failure, audit, auditing, dismissError: () => setFailure(''), ready: !!saved,
    reload, controls: { catalog, saving: saving || registering, save, saveArtist, reject, processReviewed, searchPosts, resetArtists, assigning },
    available, canMatch: !!saved && !!audit && !saving && !registering && !failure && !loading && !error && available,
    reportError: setFailure,
  }), [index, source, active, select, failure, audit, auditing, saved, catalog, saving, registering, reload, save, saveArtist,
    reject, processReviewed, searchPosts, resetArtists, assigning, available, loading, error]);
}
