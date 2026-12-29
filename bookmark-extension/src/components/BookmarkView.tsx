import React, { Suspense, useEffect, useState, useMemo, useRef } from 'react';
import {
  Box,
  Typography,
  Button,
  TextField,
  InputAdornment,
  ToggleButtonGroup,
  ToggleButton,
  Grid,
  CircularProgress,
  Alert,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Fab,
  Snackbar,
  Paper,
  IconButton,
  SelectChangeEvent,
  Menu,
  ListItemIcon,
  ListItemText,
  Chip,
  Tabs,
  Tab,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
} from '@mui/material';
import {
  Search,
  GridView,
  ViewList,
  Sort,
  Refresh,
  Folder,
  FolderOpen,
  Home,
  ChevronRight,
  ExpandMore,
  ExpandLess,
  Language,
  LinkOff,
  Visibility,
  PlayArrow,
  Stop,
} from '@mui/icons-material';
import BookmarkCard from './BookmarkCard';
import FolderCard from './FolderCard';
import BookmarkPagination from './BookmarkPagination';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  fetchTreeAndBookmarks,
  fetchCategories,
  navigateToFolder,
  setSearchQuery,
  setCurrentPage,
  setPageSize,
} from '../store/bookmarkSlice';
import { ViewMode, SortOption, Bookmark } from '../types/bookmark';
import {
  createEmptyDeadUrlScanState,
  DEAD_URL_SCAN_STORAGE_KEY,
} from '../types/deadUrlScan';
import type { DeadUrlScanState } from '../types/deadUrlScan';
import { DEFAULT_THUMBNAIL_RULES } from '../utils/media/thumbnailRuleUtils';
import type { ThumbnailRule } from '../utils/media/thumbnailRuleUtils';
import {
  loadThumbnailRules,
  saveThumbnailRules,
} from '../utils/chromeStorage';
import {
  checkDomainAvailability,
  checkUrlAvailability,
  runWithConcurrency,
} from '../utils/urlAvailability';
import {
  getBaseDomain,
  getBookmarkDomain,
  getFolderAndDescendantIds,
  getFolderMenuItemsFromFolders,
} from '../utils/bookmarkUtils';

const ThumbnailRulesView = React.lazy(() => import('./ThumbnailRulesView'));
const NO_IFRAME_DOMAINS: string[] = [];

interface SubFolder {
  id: string;
  title: string;
}

interface DomainCheckResult {
  domain: string;
  url: string;
}

const getBackgroundScanErrorMessage = (error: unknown): string => {
  const message =
    error instanceof Error
      ? error.message
      : 'No se pudo actualizar el escaneo en segundo plano.';
  if (/could not establish connection|receiving end does not exist/i.test(message)) {
    return 'Chrome no encontró el proceso de fondo. En chrome://extensions recarga la extensión cargada desde bookmark-extension/dist.';
  }
  return message;
};

const BookmarkView: React.FC = () => {
  const dispatch = useAppDispatch();
  const {
    bookmarks,
    folders,
    breadcrumbs,
    loading,
    error,
    searchQuery,
    currentFolderId,
    currentPage,
    pageSize,
    rootFolderId,
  } = useAppSelector((state) => state.bookmarks);

  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [sortOption, setSortOption] = useState<SortOption>('date-desc');
  const [searchText, setSearchText] = useState(searchQuery);
  const [refreshing, setRefreshing] = useState(false);
  const [showRefreshSnackbar, setShowRefreshSnackbar] = useState(false);
  const [folderMenuAnchor, setFolderMenuAnchor] = useState<null | HTMLElement>(null);
  const [showAllDomains, setShowAllDomains] = useState(false);
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const [showUnavailableOnly, setShowUnavailableOnly] = useState(false);
  const [unavailableBookmarkIds, setUnavailableBookmarkIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [deadUrlScan, setDeadUrlScan] = useState<DeadUrlScanState>(
    createEmptyDeadUrlScanState,
  );
  const [backgroundScanUiError, setBackgroundScanUiError] = useState<string | null>(null);
  const [unverifiedUrlCount, setUnverifiedUrlCount] = useState(0);
  const [checkingUrls, setCheckingUrls] = useState(false);
  const [checkProgress, setCheckProgress] = useState({ completed: 0, total: 0 });
  const [urlCheckError, setUrlCheckError] = useState<string | null>(null);
  const checkRunId = useRef(0);
  const [checkingDomains, setCheckingDomains] = useState(false);
  const [domainCheckProgress, setDomainCheckProgress] = useState({ completed: 0, total: 0 });
  const [showDomainCheckResults, setShowDomainCheckResults] = useState(false);
  const [inactiveDomains, setInactiveDomains] = useState<DomainCheckResult[]>([]);
  const [unverifiedDomains, setUnverifiedDomains] = useState<DomainCheckResult[]>([]);
  const [domainCheckError, setDomainCheckError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState(0);
  const [thumbnailRules, setThumbnailRules] = useState<ThumbnailRule[]>(
    DEFAULT_THUMBNAIL_RULES.map((rule) => ({ ...rule })),
  );
  const [thumbnailRulesError, setThumbnailRulesError] = useState<string | null>(null);
  const hasActiveFilter =
    searchQuery.trim().length > 0 ||
    selectedDomain !== null ||
    showUnavailableOnly;

  useEffect(() => {
    setSearchText(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    if (searchText === searchQuery) return;
    const timeoutId = window.setTimeout(
      () => dispatch(setSearchQuery(searchText)),
      160,
    );
    return () => window.clearTimeout(timeoutId);
  }, [dispatch, searchQuery, searchText]);

  useEffect(() => {
    dispatch(fetchTreeAndBookmarks());
    dispatch(fetchCategories());
  }, [dispatch]);

  useEffect(() => {
    let active = true;
    const syncScanState = async () => {
      const stored = await chrome.storage.local.get(DEAD_URL_SCAN_STORAGE_KEY);
      if (active) {
        setDeadUrlScan(
          (stored[DEAD_URL_SCAN_STORAGE_KEY] as DeadUrlScanState | undefined) ??
            createEmptyDeadUrlScanState(),
        );
      }
    };
    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string,
    ) => {
      if (areaName !== 'local' || !changes[DEAD_URL_SCAN_STORAGE_KEY]) return;
      setDeadUrlScan(
        (changes[DEAD_URL_SCAN_STORAGE_KEY].newValue as DeadUrlScanState | undefined) ??
          createEmptyDeadUrlScanState(),
      );
    };

    void syncScanState().catch((loadError: unknown) => {
      if (active) {
        setBackgroundScanUiError(
          loadError instanceof Error
            ? loadError.message
            : 'No se pudo cargar el estado del escaneo.',
        );
      }
    });
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  useEffect(() => {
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
    setSelectedDomain(null);
    setShowUnavailableOnly(false);
    setUnverifiedUrlCount(0);
    setCheckingUrls(false);
    setCheckProgress({ completed: 0, total: 0 });
    setUrlCheckError(null);
    checkRunId.current += 1;
  }, [currentFolderId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      dispatch(fetchTreeAndBookmarks()),
      dispatch(fetchCategories()),
    ]);
    setRefreshing(false);
    setShowRefreshSnackbar(true);
  };

  const handleSortChange = (e: SelectChangeEvent) => {
    setSortOption(e.target.value as SortOption);
  };

  const handlePageSizeChange = (e: SelectChangeEvent) => {
    dispatch(setPageSize(Number(e.target.value)));
  };

  // Obtener subcarpetas de la carpeta actual
  const currentSubFolders = useMemo((): SubFolder[] => {
    return folders
      .filter((folder) => folder.parentId === currentFolderId)
      .map(({ id, title }) => ({ id, title }));
  }, [folders, currentFolderId]);

  // Obtener TODOS los bookmarks de la carpeta actual + subcarpetas anidadas
  const folderBookmarks = useMemo((): Bookmark[] => {
    const folderIds = getFolderAndDescendantIds(folders, currentFolderId);
    return bookmarks.filter((bookmark) => folderIds.has(bookmark.folderId));
  }, [folders, currentFolderId, bookmarks]);

  const matchingFolderBookmarks = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLocaleLowerCase();
    return folderBookmarks.filter((bookmark) => {
      const matchesSearch = !normalizedQuery ||
        bookmark.title.toLocaleLowerCase().includes(normalizedQuery) ||
        bookmark.url.toLocaleLowerCase().includes(normalizedQuery) ||
        bookmark.categories.some((category) =>
          category.toLocaleLowerCase().includes(normalizedQuery),
        );
      const matchesDomain =
        !selectedDomain || getBookmarkDomain(bookmark.url) === selectedDomain;
      return matchesSearch && matchesDomain;
    });
  }, [folderBookmarks, searchQuery, selectedDomain]);

  const detectedUnavailableBookmarkIds = useMemo(
    () =>
      new Set([
        ...unavailableBookmarkIds,
        ...Object.keys(deadUrlScan.results),
      ]),
    [deadUrlScan.results, unavailableBookmarkIds],
  );

  const unavailableCount = matchingFolderBookmarks.filter(
    (bookmark) =>
      !bookmark.isDead && detectedUnavailableBookmarkIds.has(bookmark.id),
  ).length;

  // Filter and sort bookmarks
  const filteredBookmarks = useMemo(() => {
    const source = hasActiveFilter
      ? matchingFolderBookmarks
      : bookmarks.filter((bookmark) => bookmark.folderId === currentFolderId);
    const filtered = source.filter((bookmark) => {
      const matchesUnavailable =
        !showUnavailableOnly ||
        (!bookmark.isDead && detectedUnavailableBookmarkIds.has(bookmark.id));
      return matchesUnavailable;
    });

    filtered.sort((a, b) => {
      if (sortOption === 'date-desc') {
        return a.dateAdded === b.dateAdded
          ? 0
          : a.dateAdded < b.dateAdded
            ? 1
            : -1;
      }
      return a.dateAdded === b.dateAdded
        ? 0
        : a.dateAdded < b.dateAdded
          ? -1
          : 1;
    });

    return filtered;
  }, [
    bookmarks,
    currentFolderId,
    matchingFolderBookmarks,
    hasActiveFilter,
    sortOption,
    showUnavailableOnly,
    detectedUnavailableBookmarkIds,
  ]);

  const visibleSubFolders = hasActiveFilter ? [] : currentSubFolders;

  // Pagination
  const totalPages = Math.ceil(filteredBookmarks.length / pageSize);
  useEffect(() => {
    const safeTotalPages = Math.max(1, totalPages);
    if (currentPage > safeTotalPages) {
      dispatch(setCurrentPage(safeTotalPages));
    }
  }, [currentPage, dispatch, totalPages]);

  const paginatedBookmarks = filteredBookmarks.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Build folder menu items from raw tree
  const folderMenuItems = useMemo(() => {
    return getFolderMenuItemsFromFolders(folders);
  }, [folders]);
  const folderNamesById = useMemo(
    () => new Map(folders.map((folder) => [folder.id, folder.title])),
    [folders],
  );

  // Ir a la barra de favoritos (raíz)
  const goToRoot = () => {
    if (rootFolderId) dispatch(navigateToFolder(rootFolderId));
  };

  // Calcular dominios de la carpeta actual + anidadas
  const topDomains = useMemo(() => {
    const domainCount = new Map<
      string,
      { count: number; detectedCount: number }
    >();
    for (const bm of folderBookmarks) {
      const domain = getBookmarkDomain(bm.url);
      if (!domain) continue;
      const current = domainCount.get(domain) ?? { count: 0, detectedCount: 0 };
      current.count += 1;
      if (!bm.isDead && detectedUnavailableBookmarkIds.has(bm.id)) {
        current.detectedCount += 1;
      }
      domainCount.set(domain, current);
    }
    return Array.from(domainCount.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .map(([domain, counts]) => ({ domain, ...counts }));
  }, [detectedUnavailableBookmarkIds, folderBookmarks]);

  const displayedDomains = showUnavailableOnly
    ? topDomains.filter(({ detectedCount }) => detectedCount > 0)
    : topDomains;
  const visibleDomains = showAllDomains
    ? displayedDomains
    : displayedDomains.slice(0, 10);

  const handleDomainClick = (domain: string) => {
    dispatch(setCurrentPage(1));
    if (selectedDomain === domain) {
      setSelectedDomain(null);
    } else {
      setSelectedDomain(domain);
    }
  };

  const handleUnavailableFilterClick = async () => {
    if (showUnavailableOnly) {
      setShowUnavailableOnly(false);
      dispatch(setCurrentPage(1));
      return;
    }

    const runId = ++checkRunId.current;
    setCheckingUrls(true);
    setShowUnavailableOnly(false);
    setUrlCheckError(null);
    setUnverifiedUrlCount(0);

    const unavailableIds = new Set(detectedUnavailableBookmarkIds);
    const origins = new Set<string>();
    const urlsToCheck: Bookmark[] = [];
    let unverifiedCount = 0;

    for (const bookmark of matchingFolderBookmarks) {
      if (bookmark.isDead) continue;
      try {
        const url = new URL(bookmark.url);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          unverifiedCount += 1;
          continue;
        }
        origins.add(`${url.origin}/*`);
        urlsToCheck.push(bookmark);
      } catch {
        unavailableIds.add(bookmark.id);
      }
    }

    setCheckProgress({ completed: 0, total: urlsToCheck.length });
    setUnavailableBookmarkIds(new Set(unavailableIds));
    setShowUnavailableOnly(true);
    dispatch(setCurrentPage(1));

    try {
      if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
        throw new Error('Abre el gestor desde la extensión instalada en Chrome.');
      }
      const requestedOrigins = Array.from(origins);
      if (
        requestedOrigins.length > 0 &&
        !(await chrome.permissions.request({ origins: requestedOrigins }))
      ) {
        throw new Error('No se concedieron permisos para comprobar los dominios de esta carpeta.');
      }
      if (runId !== checkRunId.current) return;

      let completed = 0;
      await runWithConcurrency(urlsToCheck, 4, async (bookmark) => {
        const availability = await checkUrlAvailability(bookmark.url);
        if (availability === 'unavailable') unavailableIds.add(bookmark.id);
        if (availability === 'available') unavailableIds.delete(bookmark.id);
        if (availability === 'unknown') unverifiedCount += 1;
        completed += 1;
        if (runId === checkRunId.current) {
          setCheckProgress({ completed, total: urlsToCheck.length });
        }
      });
      if (runId !== checkRunId.current) return;

      setUnavailableBookmarkIds(new Set(unavailableIds));
      setUnverifiedUrlCount(unverifiedCount);
      setShowUnavailableOnly(true);
      dispatch(setCurrentPage(1));
    } catch (checkError) {
      if (runId === checkRunId.current) {
        setUrlCheckError(
          checkError instanceof Error
            ? checkError.message
            : 'No se pudieron comprobar las URL de esta carpeta.',
        );
      }
    } finally {
      if (runId === checkRunId.current) setCheckingUrls(false);
    }
  };

  const handleShowFoundUnavailable = () => {
    setShowUnavailableOnly(true);
    setUrlCheckError(null);
    dispatch(setCurrentPage(1));
  };

  const handleDismissDetectedBookmark = async (bookmarkId: string) => {
    let workerFailureMessage: string | null = null;
    try {
      const stored = await chrome.storage.local.get(DEAD_URL_SCAN_STORAGE_KEY);
      const currentState =
        (stored[DEAD_URL_SCAN_STORAGE_KEY] as DeadUrlScanState | undefined) ??
        deadUrlScan;
      const hasStoredResult = Boolean(currentState.results[bookmarkId]);
      if (!hasStoredResult && !unavailableBookmarkIds.has(bookmarkId)) return;

      if (hasStoredResult && currentState.status === 'running') {
        let workerUpdatedState = false;
        try {
          const response = await chrome.runtime.sendMessage({
            type: 'dead-url-scan/dismiss',
            bookmarkId,
          }) as { ok?: boolean; error?: string };
          workerUpdatedState = response?.ok === true;
        } catch (workerError: unknown) {
          workerUpdatedState = false;
          workerFailureMessage =
            workerError instanceof Error ? workerError.message : 'Falló la comunicación con el proceso de fondo.';
        }

        if (workerUpdatedState) {
          const updated = await chrome.storage.local.get(DEAD_URL_SCAN_STORAGE_KEY);
          setDeadUrlScan(
            (updated[DEAD_URL_SCAN_STORAGE_KEY] as DeadUrlScanState | undefined) ??
              createEmptyDeadUrlScanState(),
          );
        } else {
          const latest = await chrome.storage.local.get(DEAD_URL_SCAN_STORAGE_KEY);
          const latestState =
            (latest[DEAD_URL_SCAN_STORAGE_KEY] as DeadUrlScanState | undefined) ??
            currentState;
          const results = { ...latestState.results };
          delete results[bookmarkId];
          const dismissedBookmarkIds = new Set(
            latestState.dismissedBookmarkIds ?? [],
          );
          dismissedBookmarkIds.add(bookmarkId);
          const updatedState = {
            ...latestState,
            results,
            dismissedBookmarkIds: Array.from(dismissedBookmarkIds),
          };
          await chrome.storage.local.set({
            [DEAD_URL_SCAN_STORAGE_KEY]: updatedState,
          });
          setDeadUrlScan(updatedState);
        }
      } else if (hasStoredResult) {
        const results = { ...currentState.results };
        delete results[bookmarkId];
        const dismissedBookmarkIds = new Set(currentState.dismissedBookmarkIds ?? []);
        dismissedBookmarkIds.add(bookmarkId);
        const updatedState = {
          ...currentState,
          results,
          dismissedBookmarkIds: Array.from(dismissedBookmarkIds),
        };
        await chrome.storage.local.set({
          [DEAD_URL_SCAN_STORAGE_KEY]: updatedState,
        });
        setDeadUrlScan(updatedState);
      }
      setUnavailableBookmarkIds((currentIds) => {
        const nextIds = new Set(currentIds);
        nextIds.delete(bookmarkId);
        return nextIds;
      });
      setBackgroundScanUiError(null);
    } catch (dismissError) {
      const persistenceError =
        dismissError instanceof Error
          ? dismissError.message
          : 'No se pudo quitar el favorito de las URLs caídas detectadas.';
      setBackgroundScanUiError(
        workerFailureMessage
          ? `${persistenceError} (proceso de fondo: ${workerFailureMessage})`
          : persistenceError,
      );
    }
  };

  const handleToggleBackgroundScan = async () => {
    setBackgroundScanUiError(null);
    const isRunning = deadUrlScan.status === 'running';
    try {
      if (isRunning) {
        const response = await chrome.runtime.sendMessage({
          type: 'dead-url-scan/stop',
        }) as { ok?: boolean; error?: string };
        if (!response?.ok) {
          throw new Error(response?.error ?? 'No se pudo detener el escaneo.');
        }
        return;
      }

      if (!chrome.permissions?.request) {
        throw new Error('Abre el gestor desde la extensión instalada en Chrome.');
      }
      const origins = new Set<string>();
      for (const bookmark of bookmarks) {
        if (bookmark.isDead) continue;
        try {
          const url = new URL(bookmark.url);
          if (url.protocol === 'http:' || url.protocol === 'https:') {
            origins.add(`${url.origin}/*`);
          }
        } catch {
          continue;
        }
      }
      if (
        origins.size > 0 &&
        !(await chrome.permissions.request({ origins: Array.from(origins) }))
      ) {
        throw new Error('No se concedieron permisos para comprobar los dominios guardados.');
      }

      const response = await chrome.runtime.sendMessage({
        type: 'dead-url-scan/start',
      }) as { ok?: boolean; error?: string };
      if (!response?.ok) {
        throw new Error(response?.error ?? 'No se pudo iniciar el escaneo.');
      }
    } catch (scanError) {
      setBackgroundScanUiError(getBackgroundScanErrorMessage(scanError));
    }
  };

  const handleCheckDomains = async () => {
    if (showUnavailableOnly) {
      setShowUnavailableOnly(false);
      dispatch(setCurrentPage(1));
    }
    setCheckingDomains(true);
    setShowDomainCheckResults(false);
    setInactiveDomains([]);
    setUnverifiedDomains([]);
    setDomainCheckError(null);

    const uniqueDomains = new Map<string, DomainCheckResult>();
    for (const bookmark of bookmarks) {
      const domain = getBaseDomain(bookmark.url);
      if (!domain) continue;
      try {
        const parsedUrl = new URL(bookmark.url);
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') continue;
        const currentDomain = uniqueDomains.get(domain);
        if (!currentDomain || parsedUrl.protocol === 'https:') {
          uniqueDomains.set(domain, {
            domain,
            url: `${parsedUrl.protocol}//${domain}/`,
          });
        }
      } catch {
        continue;
      }
    }

    const domains = Array.from(uniqueDomains.values());
    setDomainCheckProgress({ completed: 0, total: domains.length });

    try {
      if (domains.length > 0) {
        if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
          throw new Error('Abre el gestor desde la extensión instalada en Chrome.');
        }

        const origins = domains.map(({ url }) => `${new URL(url).origin}/*`);
        const granted = await chrome.permissions.request({ origins });
        if (!granted) {
          throw new Error('No se concedieron permisos para comprobar los dominios.');
        }
      }

      let completed = 0;
      const inactive: DomainCheckResult[] = [];
      const unverified: DomainCheckResult[] = [];
      await runWithConcurrency(domains, 4, async (domain) => {
        const availability = await checkDomainAvailability(domain.url);
        if (availability === 'unavailable') inactive.push(domain);
        if (availability === 'unknown') unverified.push(domain);
        completed += 1;
        setDomainCheckProgress({ completed, total: domains.length });
      });
      setInactiveDomains(inactive);
      setUnverifiedDomains(unverified);
      setShowDomainCheckResults(true);
    } catch (checkError) {
      setDomainCheckError(
        checkError instanceof Error
          ? checkError.message
          : 'No se pudieron comprobar los dominios.',
      );
    } finally {
      setCheckingDomains(false);
    }
  };

  const handleSaveThumbnailRules = async (rules: ThumbnailRule[]) => {
    await saveThumbnailRules(rules);
    setThumbnailRules(rules);
    setThumbnailRulesError(null);
  };

  return (
    <Box sx={{ px: { xs: 1.5, sm: 3 }, py: { xs: 2, sm: 3 }, minHeight: '100vh' }}>
      <Tabs
        value={activeTab}
        onChange={(_, value: number) => setActiveTab(value)}
        aria-label="Secciones de Bookmark Manager ABC"
        sx={{
          mb: 3,
          minHeight: 44,
          borderBottom: '1px solid #e8e8ef',
          '& .MuiTab-root': { minHeight: 44, textTransform: 'none', fontWeight: 700 },
        }}
      >
        <Tab label="Bookmark Manager ABC" />
        <Tab label="ABC de miniaturas" />
      </Tabs>
      {activeTab === 1 ? (
      <Suspense fallback={<Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>}>
        <ThumbnailRulesView
          rules={thumbnailRules}
          onSaveRules={handleSaveThumbnailRules}
          storageError={thumbnailRulesError}
        />
      </Suspense>
      ) : (
      <>
      {/* Header */}
      <Box sx={{ mb: 2.5, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2 }}>
        <Box>
          <Typography variant="overline" sx={{ color: 'primary.main', fontWeight: 800, letterSpacing: '0.12em' }}>
            Biblioteca
          </Typography>
          <Typography variant="h4" sx={{ fontWeight: 800, color: 'text.primary', letterSpacing: '-0.04em', lineHeight: 1.1 }}>
            Bookmark Manager ABC
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.8 }}>
            {filteredBookmarks.length} favoritos en esta carpeta
          </Typography>
        </Box>
        <Fab
          size="medium"
          color="primary"
          onClick={handleRefresh}
          disabled={refreshing}
          sx={{ boxShadow: '0 8px 24px rgba(91,91,214,0.28)' }}
        >
          {refreshing ? <CircularProgress size={20} color="inherit" /> : <Refresh />}
        </Fab>
      </Box>

      {/* Toolbar / Filtros */}
      <Paper
        elevation={1}
        sx={{
          p: 1.5,
          mb: 1.5,
          borderRadius: 3,
          border: '1px solid #e8e8ef',
          boxShadow: '0 6px 24px rgba(24,24,27,0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: 1.25,
        }}
      >
        {/* Search */}
        <TextField
          fullWidth
          placeholder="Buscar por título, URL o categoría..."
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Search />
              </InputAdornment>
            ),
          }}
          size="small"
          variant="outlined"
          sx={{
            '& .MuiOutlinedInput-root': {
              borderRadius: 2.5,
              backgroundColor: '#fafafa',
              '& fieldset': { borderColor: '#ededf2' },
              '&:hover fieldset': { borderColor: '#d9d9e6' },
              '&.Mui-focused fieldset': { borderColor: 'primary.main', borderWidth: 1 },
            },
          }}
        />

        {/* View controls */}
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
          <ToggleButtonGroup
            value={viewMode}
            exclusive
            onChange={(_, value) => value && setViewMode(value)}
            size="small"
          >
            <ToggleButton value="grid">
              <GridView />
            </ToggleButton>
            <ToggleButton value="list">
              <ViewList />
            </ToggleButton>
          </ToggleButtonGroup>

          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel>Fecha</InputLabel>
            <Select
              value={sortOption}
              onChange={handleSortChange}
              startAdornment={
                <InputAdornment position="start">
                  <Sort />
                </InputAdornment>
              }
            >
              <MenuItem value="date-desc">⬇ Más reciente</MenuItem>
              <MenuItem value="date-asc">⬆ Más antiguo</MenuItem>
            </Select>
          </FormControl>

          <FormControl size="small" sx={{ minWidth: 100 }}>
            <InputLabel>Por página</InputLabel>
            <Select value={pageSize.toString()} onChange={handlePageSizeChange}>
              <MenuItem value={10}>10</MenuItem>
              <MenuItem value={20}>20</MenuItem>
              <MenuItem value={50}>50</MenuItem>
              <MenuItem value={100}>100</MenuItem>
            </Select>
          </FormControl>

          <Button
            size="small"
            variant={showUnavailableOnly ? 'contained' : 'outlined'}
            startIcon={checkingUrls ? <CircularProgress size={16} /> : <LinkOff />}
            onClick={() => void handleUnavailableFilterClick()}
            disabled={
              checkingUrls ||
              checkingDomains ||
              loading ||
              deadUrlScan.status === 'running'
            }
            title="Comprueba los favoritos de la carpeta actual y de todas sus subcarpetas"
            aria-label={
              showUnavailableOnly
                ? 'Quitar filtro de URLs caídas de esta carpeta y sus subcarpetas'
                : 'Comprobar y filtrar URLs caídas de esta carpeta y sus subcarpetas'
            }
            sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
          >
            {checkingUrls
              ? `Comprobando ${checkProgress.completed}/${checkProgress.total}`
              : showUnavailableOnly
                ? `Quitar filtro (${unavailableCount} caídas)`
                : unavailableCount > 0
                  ? `Filtrar URLs caídas (${unavailableCount})`
                  : 'Filtrar URLs caídas'}
          </Button>

          <Button
            size="small"
            variant={showUnavailableOnly ? 'contained' : 'outlined'}
            startIcon={<Visibility />}
            onClick={handleShowFoundUnavailable}
            disabled={
              checkingUrls ||
              checkingDomains ||
              loading ||
              unavailableCount === 0
            }
            title="Muestra las URLs caídas ya detectadas, sin volver a comprobarlas"
            aria-label={`Mostrar ${unavailableCount} URLs caídas ya detectadas en esta carpeta y sus subcarpetas`}
            sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
          >
            Ver detectadas ({unavailableCount})
          </Button>

          <Button
            size="small"
            variant={deadUrlScan.status === 'running' ? 'contained' : 'outlined'}
            color={deadUrlScan.status === 'running' ? 'error' : 'primary'}
            startIcon={deadUrlScan.status === 'running' ? <Stop /> : <PlayArrow />}
            onClick={() => void handleToggleBackgroundScan()}
            disabled={checkingUrls || checkingDomains || loading}
            title="Escanea favoritos en segundo plano desde los más antiguos. El escaneo no se inicia automáticamente."
            sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
          >
            {deadUrlScan.status === 'running'
              ? `Detener escaneo (${deadUrlScan.nextIndex}/${deadUrlScan.bookmarkIds.length})`
              : deadUrlScan.status === 'complete'
                ? `Volver a escanear (${Object.keys(deadUrlScan.results).length})`
                : deadUrlScan.nextIndex > 0
                  ? `Reanudar escaneo (${deadUrlScan.nextIndex}/${deadUrlScan.bookmarkIds.length})`
                  : 'Iniciar escaneo en segundo plano'}
          </Button>

          <Button
            size="small"
            variant="outlined"
            startIcon={checkingDomains ? <CircularProgress size={16} /> : <Language />}
            onClick={() => void handleCheckDomains()}
            disabled={
              checkingUrls ||
              checkingDomains ||
              loading ||
              deadUrlScan.status === 'running'
            }
            title="Consulta una vez la raíz de cada dominio base entre todos los favoritos"
            sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
          >
            {checkingDomains
              ? `Comprobando dominios base ${domainCheckProgress.completed}/${domainCheckProgress.total}`
              : 'Comprobar dominios base'}
          </Button>

          <IconButton size="small" onClick={(e) => setFolderMenuAnchor(e.currentTarget)} sx={{ ml: 'auto' }}>
            <Folder />
          </IconButton>

        </Box>
      </Paper>
      {urlCheckError && <Alert severity="error" sx={{ mb: 2 }}>{urlCheckError}</Alert>}
      {showUnavailableOnly && unverifiedUrlCount > 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          No se pudo determinar el estado del servidor para {unverifiedUrlCount} favorito(s).
        </Alert>
      )}
      {domainCheckError && <Alert severity="error" sx={{ mb: 2 }}>{domainCheckError}</Alert>}
      {(backgroundScanUiError || deadUrlScan.error) && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {backgroundScanUiError || deadUrlScan.error}
        </Alert>
      )}
      {deadUrlScan.status !== 'stopped' && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {deadUrlScan.status === 'running'
            ? `Escaneo en segundo plano: ${deadUrlScan.nextIndex} de ${deadUrlScan.bookmarkIds.length} favoritos revisados.`
            : `Escaneo terminado: ${deadUrlScan.nextIndex} de ${deadUrlScan.bookmarkIds.length} favoritos revisados; ${Object.keys(deadUrlScan.results).length} caídos detectados.`}
        </Alert>
      )}

      {/* ═══════ BARRA DE DOMINIOS TOP ═══════ */}
      {displayedDomains.length > 0 && (
        <Paper
          elevation={0}
          sx={{
            p: 1.5,
            mb: 2,
            backgroundColor: '#fff',
            border: '1px solid #e8e8ef',
            borderRadius: 3,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1 }}>
            <Language sx={{ fontSize: 16, color: '#1a237e' }} />
            <Typography variant="caption" sx={{ fontWeight: 700, color: '#1a237e' }}>
              Dominios con más favoritos ({displayedDomains.length})
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
            {visibleDomains.map(({ domain, count, detectedCount }) => (
              <Chip
                key={domain}
                label={
                  showUnavailableOnly
                    ? `${domain} (${detectedCount} caídas)`
                    : `${domain} (${count} favoritos · ${detectedCount} caídas detectadas)`
                }
                size="small"
                onClick={() => handleDomainClick(domain)}
                sx={{
                  fontSize: '0.7rem',
                  height: 24,
                  backgroundColor: selectedDomain === domain ? '#1a237e' : '#e8eaf6',
                  color: selectedDomain === domain ? 'white' : '#283593',
                  cursor: 'pointer',
                  fontWeight: selectedDomain === domain ? 700 : 400,
                  '&:hover': {
                    backgroundColor: selectedDomain === domain ? '#283593' : '#c5cae9',
                  },
                }}
              />
            ))}
            {displayedDomains.length > 10 && (
              <Chip
                icon={showAllDomains ? <ExpandLess /> : <ExpandMore />}
                label={showAllDomains ? 'Ver menos' : `Ver todos (${displayedDomains.length})`}
                size="small"
                onClick={() => setShowAllDomains(!showAllDomains)}
                sx={{
                  fontSize: '0.7rem',
                  height: 24,
                  fontWeight: 600,
                  backgroundColor: '#3f51b5',
                  color: 'white',
                  '& .MuiChip-icon': { color: 'white' },
                  '&:hover': { backgroundColor: '#283593' },
                }}
              />
            )}
          </Box>
        </Paper>
      )}

      {/* ═══════ RUTA COMPLETA - DEBAJO DE LOS FILTROS ═══════ */}
      {/* Clic navega directamente a la carpeta */}
      <Paper
        elevation={0}
        sx={{
          p: 1.5,
          mb: 3,
          backgroundColor: 'rgba(255,255,255,0.78)',
          border: '1px solid #e8e8ef',
          borderRadius: 3,
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 0.5,
        }}
      >
        {/* Ícono raíz */}
        <IconButton size="small" onClick={goToRoot} sx={{ p: 0.3, mr: 0.5 }}>
          <Home sx={{ fontSize: 18, color: '#283593' }} />
        </IconButton>

        {/* Path segments */}
        {breadcrumbs.map((crumb, index) => (
          <React.Fragment key={crumb.id}>
            <ChevronRight sx={{ fontSize: 16, color: '#9fa8da' }} />
            {
              index === breadcrumbs.length - 1 ? (
                <Chip
                  icon={<FolderOpen />}
                  label={crumb.title}
                  size="small"
                  sx={{
                    fontWeight: 700,
                    backgroundColor: '#3f51b5',
                    color: 'white',
                    '& .MuiChip-icon': { color: 'white' },
                  }}
                />
              ) : (
                <Chip
                  icon={<Folder />}
                  label={crumb.title}
                  size="small"
                  onClick={() => dispatch(navigateToFolder(crumb.id))}
                  sx={{
                    cursor: 'pointer',
                    backgroundColor: 'transparent',
                    color: '#283593',
                    fontWeight: 500,
                    '& .MuiChip-icon': { color: '#5c6bc0' },
                    '&:hover': {
                      backgroundColor: '#c5cae9',
                    },
                  }}
                />
              )
            }
          </React.Fragment>
        ))}
      </Paper>

      {/* Menú general de carpetas (botón carpeta en filtros) */}
      <Menu
        anchorEl={folderMenuAnchor}
        open={Boolean(folderMenuAnchor)}
        onClose={() => setFolderMenuAnchor(null)}
      >
        {folderMenuItems.map((item) => (
          <MenuItem
            key={item.id}
            onClick={() => {
              dispatch(navigateToFolder(item.id));
              setFolderMenuAnchor(null);
            }}
            sx={{ pl: 2 + item.level * 2 }}
          >
            <ListItemIcon>
              <Folder fontSize="small" />
            </ListItemIcon>
            <ListItemText>{item.title}</ListItemText>
            {item.id === currentFolderId && (
              <Chip label="Actual" size="small" color="primary" />
            )}
          </MenuItem>
        ))}
      </Menu>

      {/* Loading */}
      {loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress />
        </Box>
      )}

      {/* Error */}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {/* Bookmarks grid/list */}
      {!loading && !error && (
        <>
          <BookmarkPagination
            page={currentPage}
            pageSize={pageSize}
            totalItems={filteredBookmarks.length}
            totalPages={totalPages}
            onPageChange={(page) => dispatch(setCurrentPage(page))}
            placement="top"
          />
          <Grid container spacing={2}>
            {/* Carpetas primero */}
            {visibleSubFolders.map((folder) => (
              <Grid item xs={12} sm={viewMode === 'grid' ? 6 : 12} md={viewMode === 'grid' ? 4 : 12} lg={viewMode === 'grid' ? 3 : 12} key={folder.id}>
                <FolderCard
                  folderId={folder.id}
                  folderName={folder.title}
                  onNavigate={(id) => dispatch(navigateToFolder(id))}
                />
              </Grid>
            ))}

            {/* Luego los bookmarks */}
            {paginatedBookmarks.length === 0 && visibleSubFolders.length === 0 ? (
              <Grid item xs={12}>
                <Box sx={{ textAlign: 'center', py: 4 }}>
                  <Typography variant="h6" color="text.secondary">
                    {showUnavailableOnly
                      ? 'No se encontraron URLs caídas en esta carpeta'
                      : hasActiveFilter
                        ? 'No se encontraron favoritos con esos filtros'
                        : 'Esta carpeta está vacía'}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    {showUnavailableOnly
                      ? 'Se revisaron los favoritos de esta carpeta y sus subcarpetas'
                      : hasActiveFilter
                        ? 'Prueba otros términos o quita el filtro de dominio'
                        : 'Los marcadores de Chrome aparecerán aquí'}
                  </Typography>
                </Box>
              </Grid>
            ) : (
              paginatedBookmarks.map((bookmark) => (
                <Grid item xs={12} sm={viewMode === 'grid' ? 6 : 12} md={viewMode === 'grid' ? 4 : 12} lg={viewMode === 'grid' ? 3 : 12} key={bookmark.id}>
                  <BookmarkCard
                    bookmark={bookmark}
                    thumbnailRules={thumbnailRules}
                    iframeDomains={NO_IFRAME_DOMAINS}
                    folderMenuItems={folderMenuItems}
                    bookmarkFolderName={
                      folderNamesById.get(bookmark.folderId) ||
                      bookmark.folderName ||
                      'Sin carpeta'
                    }
                    onDismissDetected={
                      showUnavailableOnly &&
                      !bookmark.isDead &&
                      detectedUnavailableBookmarkIds.has(bookmark.id)
                        ? () => void handleDismissDetectedBookmark(bookmark.id)
                        : undefined
                    }
                  />
                </Grid>
              ))
            )}
          </Grid>

          <BookmarkPagination
            page={currentPage}
            pageSize={pageSize}
            totalItems={filteredBookmarks.length}
            totalPages={totalPages}
            onPageChange={(page) => dispatch(setCurrentPage(page))}
            placement="bottom"
          />
        </>
      )}

      <Dialog
        open={showDomainCheckResults}
        onClose={() => setShowDomainCheckResults(false)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="domain-check-results-title"
      >
        <DialogTitle id="domain-check-results-title">Dominios base caídos</DialogTitle>
        <DialogContent dividers>
          {domainCheckProgress.total === 0 ? (
            <Typography>No hay dominios para comprobar.</Typography>
          ) : inactiveDomains.length > 0 ? (
            <>
              <Typography variant="body2" sx={{ mb: 1 }}>
                Dominios que no respondieron:
              </Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {inactiveDomains.map(({ domain, url }) => (
                  <Box component="li" key={domain}>
                    <Typography
                      component="a"
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      sx={{ color: 'primary.main', textDecoration: 'underline' }}
                    >
                      {domain}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </>
          ) : unverifiedDomains.length > 0 ? (
            <Typography>
              No se pudo confirmar que haya dominios caídos. {unverifiedDomains.length} dominio(s)
              no permitieron verificar su estado.
            </Typography>
          ) : (
            <Typography>No se encontraron dominios caídos.</Typography>
          )}
          {inactiveDomains.length > 0 && unverifiedDomains.length > 0 && (
            <Typography variant="body2" sx={{ mt: 1 }}>
              No se pudo verificar el estado de {unverifiedDomains.length} dominio(s).
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowDomainCheckResults(false)}>Cerrar</Button>
        </DialogActions>
      </Dialog>

      {/* Refresh snackbar */}
      <Snackbar
        open={showRefreshSnackbar}
        autoHideDuration={2000}
        onClose={() => setShowRefreshSnackbar(false)}
        message="Marcadores actualizados"
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
      </>
      )}
    </Box>
  );
};

export default BookmarkView;