import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Breadcrumbs, Button, CircularProgress, Snackbar } from '@mui/material';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import BookmarksOutlined from '@mui/icons-material/BookmarksOutlined';
import BookmarkCard from './BookmarkCard';
import FolderCard from './FolderCard';
import BookmarkPagination from './BookmarkPagination';
import LibrarySidebar, { type LibrarySection } from './LibrarySidebar';
import { BookmarkFilters, DomainFilters, LibraryActions, LibraryToolbar, ViewControls } from './LibraryToolbar';
import { MoveFilteredDialog } from './MoveFilteredDialog';
import { ScanPanel } from './ScanPanel';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  bookmarkRemoved, fetchTreeAndBookmarks, fetchCategories, navigateToFolder,
  setSearchQuery, setCurrentPage, setPageSize,
} from '../store/bookmarkSlice';
import { useBookmarkPreferences } from '../hooks/useBookmarkPreferences';
import { useArtistCatalog } from '../hooks/useArtistCatalog';
import { useLibrary } from '../hooks/useLibrary';
import { useScan } from '../hooks/useScan';
import { defaultLibraryFilters, sameLibraryFilters, type Bookmark, type ViewMode, type SortOption } from '../types/bookmark';
import { isDeadFolder } from '../types/deadUrlScan';

const ThumbnailRulesView = lazy(() => import('./ThumbnailRulesView'));
const ArtistNameRulesView = lazy(() => import('./artists/ArtistNameRulesView'));
const ArtistsView = lazy(() => import('./artists/ArtistsView'));
const ArtistDetail = lazy(() => import('./artists/ArtistDetail'));
const ArtistPicker = lazy(() => import('./artists/ArtistPicker'));

export default function BookmarkView() {
  const dispatch = useAppDispatch();
  const {
    bookmarks, folders, breadcrumbs, loading, error, searchQuery, currentFolderId,
    currentPage, pageSize, rootFolderId,
  } = useAppSelector(state => state.bookmarks);
  const preferences = useBookmarkPreferences();
  const scanner = useScan();
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [sortOption, setSortOption] = useState<SortOption>('date-desc');
  const [searchText, setSearchText] = useState(searchQuery);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState('');
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const [filters, setFilters] = useState(defaultLibraryFilters);
  const [assignTo, setAssignTo] = useState<Bookmark | null>(null);
  const [section, setSection] = useState<LibrarySection>('library');
  const [artistSearch, setArtistSearch] = useState('');
  const showUnavailableOnly = section === 'detected';
  const scan = scanner.scan;
  const artists = section === 'artists';
  const [checkingDomains, setCheckingDomains] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [moveIds, setMoveIds] = useState<string[] | null>(null);

  const directory = useArtistCatalog(setNotice);
  const { owners, official } = directory.index;
  const { profiles, profileGroups, artistFolderIds } = directory.source;
  const library = useLibrary({
    bookmarks, folders, currentFolderId, searchQuery, selectedDomain, showUnavailableOnly,
    sortOption, scan, currentPage, pageSize, filters, owners, profiles, official, profileGroups, artistFolderIds,
  });
  const cards = useMemo(() => ({
    directory, onAddArtist: setAssignTo,
    thumbnailRules: preferences.thumbnailRules, bookmarkTypes: preferences.bookmarkTypes,
    folderMenuItems: library.folderMenuItems, onAddBookmarkType: preferences.addType,
    folderNames: library.folderNamesById,
  }), [directory, preferences.thumbnailRules, preferences.bookmarkTypes, preferences.addType,
    library.folderMenuItems, library.folderNamesById]);
  const atScope = Boolean(showUnavailableOnly && scan.scope &&
    scan.scope.folderId === currentFolderId && scan.scope.domain === selectedDomain &&
    scan.scope.searchQuery.trim() === searchText.trim() && sameLibraryFilters(scan.scope.filters, filters));

  useEffect(() => {
    if (searchText === searchQuery) return;
    const timer = window.setTimeout(() => dispatch(setSearchQuery(searchText)), 160);
    return () => window.clearTimeout(timer);
  }, [dispatch, searchQuery, searchText]);

  useEffect(() => {
    void dispatch(fetchTreeAndBookmarks());
    void dispatch(fetchCategories());
    if (typeof chrome === 'undefined' || !chrome.bookmarks) return;
    const events = chrome.bookmarks;
    let refreshTimer: number | undefined;
    const refreshTree = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void dispatch(fetchTreeAndBookmarks({ silent: true })), 60);
    };
    const removed = (id: string, { node }: chrome.bookmarks.BookmarkRemoveInfo) => {
      if (node.url) dispatch(bookmarkRemoved(id));
      else refreshTree();
    };
    events.onCreated?.addListener(refreshTree);
    events.onChanged?.addListener(refreshTree);
    events.onMoved?.addListener(refreshTree);
    events.onImportEnded?.addListener(refreshTree);
    events.onRemoved?.addListener(removed);
    return () => {
      window.clearTimeout(refreshTimer);
      events.onCreated?.removeListener(refreshTree);
      events.onChanged?.removeListener(refreshTree);
      events.onMoved?.removeListener(refreshTree);
      events.onImportEnded?.removeListener(refreshTree);
      events.onRemoved?.removeListener(removed);
    };
  }, [dispatch]);

  useEffect(() => {
    if (library.page !== currentPage) dispatch(setCurrentPage(library.page));
  }, [currentPage, dispatch, library.page]);

  const changePage = useCallback((page: number) => { dispatch(setCurrentPage(page)); }, [dispatch]);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const navigate = useCallback((id: string) => {
    setDrawerOpen(false);
    setSection('library');
    setSelectedDomain(null);
    setFilters(defaultLibraryFilters);
    setSearchText('');
    if (artistFolderIds.has(id)) setSortOption(previous => previous === 'artists-desc' ? 'date-desc' : previous);
    void dispatch(navigateToFolder(id));
  }, [dispatch, artistFolderIds]);

  const selectSection = useCallback((section: LibrarySection) => {
    setSection(section);
    if (section === 'artists') {
      setArtistSearch('');
      directory.reload();
    }
    setDrawerOpen(false);
    if (section === 'library' || section === 'detected') changePage(1);
  }, [changePage, directory.reload]);

  async function refresh() {
    setRefreshing(true);
    try {
      await Promise.all([
        dispatch(fetchTreeAndBookmarks()).unwrap(), dispatch(fetchCategories()).unwrap(),
      ]);
      directory.reload();
      setNotice('Favoritos actualizados');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setRefreshing(false);
    }
  }

  async function toggleScan() {
    if (scan.status === 'running') return scanner.stop();
    if (showUnavailableOnly) {
      if (searchText !== searchQuery) dispatch(setSearchQuery(searchText));
      const deadFolder = folders.find(folder => isDeadFolder(folder.title));
      const started = await scanner.start(library.deadCandidates, {
        folderId: deadFolder?.id ?? currentFolderId,
        searchQuery: '',
        domain: null,
        filters: defaultLibraryFilters,
      });
      if (started) selectSection('detected');
      return;
    }
    if (searchText !== searchQuery) dispatch(setSearchQuery(searchText));
    const candidates = library.scanCandidatesFor(searchText);
    const started = await scanner.start(candidates, {
      folderId: currentFolderId, searchQuery: searchText, domain: selectedDomain, filters,
    });
    if (started) selectSection('detected');
  }

  async function returnToScope() {
    const scope = scan.scope;
    if (!scope) return;
    try {
      if (scope.folderId !== currentFolderId) await dispatch(navigateToFolder(scope.folderId)).unwrap();
      setSearchText(scope.searchQuery);
      dispatch(setSearchQuery(scope.searchQuery));
      setSelectedDomain(scope.domain);
      setFilters(scope.filters ?? defaultLibraryFilters);
      selectSection('detected');
      scanner.setError(null);
    } catch (error) {
      scanner.setError(error instanceof Error ? error.message : String(error));
    }
  }

  const pagination = {
    page: library.page, pageSize, totalItems: library.items.length, totalPages: library.totalPages,
    onPageChange: changePage,
  };
  const title = library.folderNamesById.get(currentFolderId) || 'Mis favoritos';
  const hasResults = library.items.length > 0;
  const hasFolders = library.subFolders.length > 0;
  const running = scan.status === 'running';
  const paused = scan.status === 'stopped' && scan.bookmarkIds.length > 0;
  const showScanResults = running || paused || scan.status === 'complete';

  async function pauseScan() {
    await scanner.stop();
  }

  async function continueScan() {
    const queuedIds = new Set(scan.bookmarkIds);
    const candidates = bookmarks.filter(bookmark => queuedIds.has(bookmark.id));
    const deadFolder = folders.find(folder => isDeadFolder(folder.title));
    const scope = scan.scope ?? {
      folderId: showUnavailableOnly ? deadFolder?.id ?? currentFolderId : currentFolderId,
      searchQuery: showUnavailableOnly ? '' : searchText,
      domain: showUnavailableOnly ? null : selectedDomain,
      filters: showUnavailableOnly ? defaultLibraryFilters : filters,
    };
    if (await scanner.start(candidates, scope)) selectSection('detected');
  }

  async function stopScan() {
    await scanner.stopAndReset();
  }
  return (
    <div className="app-shell">
      <LibrarySidebar open={drawerOpen} onClose={closeDrawer} section={section} allBookmarkCount={library.allBookmarkCount}
        detectedCount={showScanResults ? library.unavailableCount : 0}
        onSection={selectSection}
        onNavigate={navigate} />
      <div className="workspace">
        <LibraryToolbar rules={section === 'rules' || section === 'nameRules'} artists={artists} onMenu={() => setDrawerOpen(true)}
          searchText={artists ? artistSearch : searchText} setSearchText={artists ? setArtistSearch : setSearchText}
          refreshing={refreshing} refresh={refresh} loading={loading}
          checkingDomains={checkingDomains} setCheckingDomains={setCheckingDomains} setDomainError={setDomainError}
          onScan={toggleScan} busy={scanner.busy} running={running} complete={scan.status === 'complete'}
          count={library.candidates.length} checked={library.checked} />
        <main className="library">
          {artists ? (
            <Suspense fallback={<CircularProgress aria-label="Cargando artistas" />}>
              <ArtistsView cards={cards} query={artistSearch} clearQuery={() => setArtistSearch('')} />
            </Suspense>
          ) : section === 'rules' ? (
            <Suspense fallback={<CircularProgress aria-label="Cargando reglas" />}>
              <ThumbnailRulesView rules={preferences.thumbnailRules} onSaveRules={preferences.saveRules}
                storageError={preferences.thumbnailRulesError} />
            </Suspense>
          ) : section === 'nameRules' ? (
            <Suspense fallback={<CircularProgress aria-label="Cargando reglas de nombres" />}>
              <ArtistNameRulesView directory={directory} />
            </Suspense>
          ) : (
            <>
              <Breadcrumbs className="folder-path" maxItems={4} separator={<ChevronRightRounded />} aria-label="Ruta de carpetas">
                <button onClick={() => rootFolderId && navigate(rootFolderId)}>Biblioteca</button>
                {breadcrumbs.slice(0, -1).map(crumb => (
                  <button key={crumb.id} onClick={() => navigate(crumb.id)}>{crumb.title}</button>
                ))}
                <span aria-current="page">{title}</span>
              </Breadcrumbs>
              <div className="library-heading">
                <h1>{showUnavailableOnly ? 'Enlaces caídos' : title}</h1>
                <div className={showUnavailableOnly ? 'heading-actions detected-heading-actions' : 'heading-actions'}>
                  {showUnavailableOnly && (
                    <div className="detected-scan-controls">
                      <LibraryActions refreshing={refreshing} refresh={refresh} loading={loading}
                        checkingDomains={checkingDomains} setCheckingDomains={setCheckingDomains} setDomainError={setDomainError}
                        onScan={toggleScan} busy={scanner.busy} running={running}
                        paused={paused} onPause={pauseScan} onContinue={continueScan} onStop={stopScan}
                        detected={showUnavailableOnly}
                        complete={scan.status === 'complete'}
                        count={library.deadCandidates.length} checked={library.deadChecked} />
                      <ScanPanel scan={scan} disabled={loading || checkingDomains || scanner.busy || !!moveIds}
                        detectedOnly={showUnavailableOnly} atScope={atScope}
                        count={library.unavailableCount}
                        reset={async () => { if (await scanner.reset()) selectSection('library'); }}
                        toggle={() => selectSection('library')}
                        returnToScope={returnToScope}
                        move={() => setMoveIds(library.items.map(item => item.id))} />
                    </div>
                  )}
                  {!showUnavailableOnly && (
                    <LibraryActions refreshing={refreshing} refresh={refresh} loading={loading}
                      checkingDomains={checkingDomains} setCheckingDomains={setCheckingDomains} setDomainError={setDomainError}
                      onScan={toggleScan} busy={scanner.busy} running={running}
                      paused={paused} onPause={pauseScan} onContinue={continueScan} onStop={stopScan}
                      detected={false} complete={scan.status === 'complete'}
                      count={library.candidates.length} checked={library.checked} />
                  )}
                  <ViewControls view={viewMode} sort={sortOption} size={pageSize}
                    onView={setViewMode} onSort={value => { setSortOption(value); changePage(1); }}
                    onSize={size => dispatch(setPageSize(size))} />
                </div>
              </div>
              <BookmarkFilters filters={filters} types={preferences.bookmarkTypes}
                change={value => { setFilters(value); changePage(1); }}
                refresh={refresh} refreshing={refreshing} loading={loading} />
              <DomainFilters domains={showUnavailableOnly && !showScanResults ? [] : library.domains}
                selected={selectedDomain} detected={library.detectedByDomain}
                detectedOnly={showUnavailableOnly} select={domain => { setSelectedDomain(domain); changePage(1); }} />

              {domainError && <Alert severity="error" onClose={() => setDomainError(null)}>{domainError}</Alert>}
              {scanner.error && <Alert severity="error">{scanner.error}</Alert>}
              {preferences.bookmarkTypesError && <Alert severity="error">{preferences.bookmarkTypesError}</Alert>}
              {directory.failure && !directory.active && (
                <Alert severity="error" onClose={directory.dismissError}>{directory.failure}</Alert>
              )}
              {error && <Alert severity="error">{error}</Alert>}
              {loading && <div className="empty-state"><CircularProgress aria-label="Cargando favoritos" /></div>}

              {!loading && !error && hasFolders && (
                <section>
                  <h2>Carpetas <span>{library.subFolders.length}</span></h2>
                  <div className="folder-grid">
                    {library.subFolders.map(folder =>
                      <FolderCard key={folder.id} folder={folder} onNavigate={navigate} />)}
                  </div>
                </section>
              )}

              {!loading && !error && (!showUnavailableOnly || showScanResults) && (hasResults || !hasFolders) && (
                <section>
                  <div className="results-heading">
                    <h2>{library.filtered ? 'Resultados' : 'Favoritos'} <span>{library.items.length}</span></h2>
                    <BookmarkPagination {...pagination} placement="top" />
                  </div>
                  {hasResults ? (
                    <div className={viewMode === 'list' ? 'bookmark-list' : 'bookmark-grid'}>
                      {library.pageItems.map(bookmark => (
                        <BookmarkCard key={bookmark.id} bookmark={bookmark} cards={cards}
                          onDismissDetected={showUnavailableOnly ? scanner.dismiss : undefined} />
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <BookmarksOutlined />
                      <strong>{library.excludedFolder ? 'Las búsquedas de Biblioteca omiten art, artH y sus subcarpetas.'
                        : showUnavailableOnly
                        ? running ? 'Buscando enlaces caídos…' : 'Sin enlaces caídos en este filtro'
                        : library.filtered ? 'No hay coincidencias' : 'Esta carpeta está vacía'}</strong>
                      {library.filtered && <Button onClick={() => {
                        if (sortOption === 'artists-desc') setSortOption('date-desc');
                        navigate(currentFolderId);
                      }}>Quitar filtros</Button>}
                    </div>
                  )}
                  <BookmarkPagination {...pagination} placement="bottom" />
                </section>
              )}
            </>
          )}
        </main>
      </div>
      {directory.active && (
        <Suspense fallback={<CircularProgress aria-label="Cargando ficha" />}>
          <ArtistDetail key={directory.active.id} artist={directory.active} cards={cards} pageSize={pageSize} />
        </Suspense>
      )}
      {assignTo && (
        <Suspense fallback={<CircularProgress aria-label="Cargando artistas" />}>
          <ArtistPicker cards={cards} post={assignTo} pageSize={pageSize} close={() => setAssignTo(null)} />
        </Suspense>
      )}
      {moveIds && <MoveFilteredDialog ids={moveIds} close={() => setMoveIds(null)} report={setNotice}
        folderMenuItems={library.folderMenuItems} />}
      <Snackbar open={!!notice} autoHideDuration={3500} onClose={() => setNotice('')} message={notice}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </div>
  );
}
