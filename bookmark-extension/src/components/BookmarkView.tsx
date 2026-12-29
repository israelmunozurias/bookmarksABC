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
  Visibility,
  PlayArrow,
  Stop,
  DriveFileMove,
} from '@mui/icons-material';
import BookmarkCard from './BookmarkCard';
import FolderCard from './FolderCard';
import BookmarkPagination from './BookmarkPagination';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  fetchTreeAndBookmarks,
  fetchCategories,
  navigateToFolder,
  moveBookmarksToDeadFolder,
  setSearchQuery,
  setCurrentPage,
  setPageSize,
} from '../store/bookmarkSlice';
import { ViewMode, SortOption, Bookmark } from '../types/bookmark';
import {
  DEAD_URL_SCAN_ALARM_NAME,
  DEAD_URL_SCAN_PROTOCOL_VERSION,
  createEmptyDeadUrlScanState,
  DEAD_URL_SCAN_STORAGE_KEY,
} from '../types/deadUrlScan';
import type { DeadUrlScanState } from '../types/deadUrlScan';
import { DEFAULT_THUMBNAIL_RULES } from '../utils/media/thumbnailRuleUtils';
import type { ThumbnailRule } from '../utils/media/thumbnailRuleUtils';
import {
  DEFAULT_BOOKMARK_TYPES,
  loadBookmarkTypes,
  loadThumbnailRules,
  saveBookmarkTypes,
  saveThumbnailRules,
} from '../utils/chromeStorage';
import {
  checkDomainAvailability,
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

const matchesBookmarkFilters = (
  bookmark: Bookmark,
  normalizedQuery: string,
  selectedDomain: string | null,
): boolean => {
  const matchesSearch =
    !normalizedQuery ||
    bookmark.title.toLocaleLowerCase().includes(normalizedQuery) ||
    bookmark.url.toLocaleLowerCase().includes(normalizedQuery) ||
    bookmark.categories.some((category) =>
      category.toLocaleLowerCase().includes(normalizedQuery),
    );
  return matchesSearch &&
    (!selectedDomain || getBookmarkDomain(bookmark.url) === selectedDomain);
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
  const [showDetectedOnly, setShowDetectedOnly] = useState(false);
  const [deadUrlScan, setDeadUrlScan] = useState<DeadUrlScanState>(
    createEmptyDeadUrlScanState,
  );
  const [backgroundScanUiError, setBackgroundScanUiError] = useState<string | null>(null);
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
  const [bookmarkTypes, setBookmarkTypes] = useState<string[]>(DEFAULT_BOOKMARK_TYPES);
  const [bookmarkTypesError, setBookmarkTypesError] = useState<string | null>(null);
  const [showMoveFilteredDialog, setShowMoveFilteredDialog] = useState(false);
  const [filteredMoveIds, setFilteredMoveIds] = useState<string[]>([]);
  const [movingFiltered, setMovingFiltered] = useState(false);
  const [filteredMoveMessage, setFilteredMoveMessage] = useState<string | null>(null);
  const [filteredMoveSeverity, setFilteredMoveSeverity] = useState<'error' | 'warning'>('error');
  const returningToScanScope = useRef(false);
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

  useEffect(() => {
    if (returningToScanScope.current) {
      returningToScanScope.current = false;
      return;
    }
    setSelectedDomain(null);
    setShowUnavailableOnly(false);
    setShowDetectedOnly(false);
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
    return folderBookmarks.filter((bookmark) =>
      matchesBookmarkFilters(bookmark, normalizedQuery, selectedDomain),
    );
  }, [folderBookmarks, searchQuery, selectedDomain]);

  const scanScopeBookmarks = useMemo(() => {
    const normalizedQuery = searchText.trim().toLocaleLowerCase();
    return folderBookmarks.filter((bookmark) =>
      matchesBookmarkFilters(bookmark, normalizedQuery, selectedDomain),
    );
  }, [folderBookmarks, searchText, selectedDomain]);

  const scannableScopeBookmarks = useMemo(
    () =>
      scanScopeBookmarks.filter((bookmark) => {
        if (bookmark.isDead) return false;
        try {
          const url = new URL(bookmark.url);
          return url.protocol === 'http:' || url.protocol === 'https:';
        } catch {
          return false;
        }
      }),
    [scanScopeBookmarks],
  );
  const checkedScanBookmarkIds = useMemo(
    () =>
      new Set(
        deadUrlScan.checkedBookmarkIds ??
          deadUrlScan.bookmarkIds.slice(0, deadUrlScan.nextIndex),
      ),
    [deadUrlScan.bookmarkIds, deadUrlScan.checkedBookmarkIds, deadUrlScan.nextIndex],
  );
  const checkedScanScopeCount = scannableScopeBookmarks.filter((bookmark) =>
    checkedScanBookmarkIds.has(bookmark.id),
  ).length;

  const detectedUnavailableBookmarkIds = useMemo(
    () => new Set(Object.keys(deadUrlScan.results)),
    [deadUrlScan.results],
  );

  const unavailableCount = matchingFolderBookmarks.filter(
    (bookmark) =>
      !bookmark.isDead && detectedUnavailableBookmarkIds.has(bookmark.id),
  ).length;
  const scanScope = deadUrlScan.scope;
  const isAtScanScope = Boolean(
    scanScope &&
      scanScope.folderId === currentFolderId &&
      scanScope.searchQuery.trim() === searchText.trim() &&
      scanScope.domain === selectedDomain &&
      showUnavailableOnly,
  );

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

  const displayedDomains = showDetectedOnly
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

  const handleToggleDetectedFilter = () => {
    const shouldShowDetected = !showUnavailableOnly;
    setShowUnavailableOnly(shouldShowDetected);
    setShowDetectedOnly(shouldShowDetected);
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
      if (!hasStoredResult) return;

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
      if (deadUrlScan.status === 'complete') {
        throw new Error('Reinicia la búsqueda antes de iniciar otro escaneo.');
      }

      if (searchText !== searchQuery) {
        dispatch(setSearchQuery(searchText));
      }

      if (!chrome.permissions?.request) {
        throw new Error('Abre el gestor desde la extensión instalada en Chrome.');
      }
      let workerProtocolVersion: number | undefined;
      try {
        const handshake = await chrome.runtime.sendMessage({
          type: 'dead-url-scan/handshake',
        }) as { protocolVersion?: number };
        workerProtocolVersion = handshake?.protocolVersion;
      } catch {
        workerProtocolVersion = undefined;
      }
      if (workerProtocolVersion !== DEAD_URL_SCAN_PROTOCOL_VERSION) {
        throw new Error(
          'El servicio de fondo cargado no es compatible con los filtros del escaneo. Recarga la extensión desde chrome://extensions.',
        );
      }

      const origins = new Set<string>();
      for (const bookmark of scannableScopeBookmarks) {
        try {
          const url = new URL(bookmark.url);
          origins.add(`${url.origin}/*`);
        } catch {
          continue;
        }
      }
      if (
        origins.size > 0 &&
        !(await chrome.permissions.request({ origins: Array.from(origins) }))
      ) {
        throw new Error('No se concedieron permisos para comprobar los favoritos filtrados.');
      }

      const previousFilterState = showUnavailableOnly;
      setShowUnavailableOnly(true);
      setShowDetectedOnly(true);
      dispatch(setCurrentPage(1));
      try {
        const response = await chrome.runtime.sendMessage({
          type: 'dead-url-scan/start',
          bookmarkIds: scannableScopeBookmarks.map((bookmark) => bookmark.id),
          scope: {
            folderId: currentFolderId,
            searchQuery: searchText,
            domain: selectedDomain,
          },
        }) as {
          ok?: boolean;
          error?: string;
          scope?: { folderId?: string; searchQuery?: string; domain?: string | null };
          total?: number;
        };
        if (!response?.ok) {
          throw new Error(response?.error ?? 'No se pudo iniciar el escaneo.');
        }
        const scopeConfirmed =
          response.scope?.folderId === currentFolderId &&
          response.scope.searchQuery === searchText &&
          response.scope.domain === selectedDomain &&
          Number.isInteger(response.total) &&
          (response.total ?? -1) >= 0 &&
          (response.total ?? Number.POSITIVE_INFINITY) <= scannableScopeBookmarks.length;
        if (!scopeConfirmed) {
          try {
            await chrome.runtime.sendMessage({
              type: 'dead-url-scan/stop',
            });
          } catch {
            await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
          }
          const confirmationDetails = response.scope
            ? `ámbito recibido: carpeta=${response.scope.folderId}, texto coincidente=${response.scope.searchQuery === searchText}, dominio coincidente=${response.scope.domain === selectedDomain}, total=${response.total ?? 'sin dato'}`
            : 'el worker no devolvió el ámbito solicitado';
          throw new Error(
            `El proceso de fondo no confirmó los filtros del escaneo (${confirmationDetails}).`,
          );
        }
      } catch (startError) {
        setShowUnavailableOnly(previousFilterState);
        setShowDetectedOnly(previousFilterState);
        throw startError;
      }
    } catch (scanError) {
      setBackgroundScanUiError(getBackgroundScanErrorMessage(scanError));
    }
  };

  const handleResetBackgroundScan = async () => {
    setBackgroundScanUiError(null);
    try {
      if (deadUrlScan.status === 'running') {
        throw new Error('Detén el escaneo antes de reiniciar la búsqueda.');
      }
      await chrome.alarms.clear(DEAD_URL_SCAN_ALARM_NAME);
      const emptyState = createEmptyDeadUrlScanState();
      await chrome.storage.local.set({
        [DEAD_URL_SCAN_STORAGE_KEY]: emptyState,
      });
      setDeadUrlScan(emptyState);
      setShowUnavailableOnly(false);
      setShowDetectedOnly(false);
      dispatch(setCurrentPage(1));
    } catch (resetError) {
      setBackgroundScanUiError(getBackgroundScanErrorMessage(resetError));
    }
  };

  const handleReturnToScanScope = async () => {
    const scope = deadUrlScan.scope;
    if (!scope) return;
    try {
      if (scope.folderId !== currentFolderId) {
        returningToScanScope.current = true;
        await dispatch(navigateToFolder(scope.folderId)).unwrap();
      }
      setSearchText(scope.searchQuery);
      dispatch(setSearchQuery(scope.searchQuery));
      setSelectedDomain(scope.domain);
      setShowUnavailableOnly(true);
      setShowDetectedOnly(true);
      setBackgroundScanUiError(null);
      dispatch(setCurrentPage(1));
    } catch (returnError: unknown) {
      returningToScanScope.current = false;
      setBackgroundScanUiError(
        returnError instanceof Error
          ? returnError.message
          : typeof returnError === 'string'
            ? returnError
            : 'No se pudo volver al filtro del escaneo.',
      );
    }
  };

  const handleCheckDomains = async () => {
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

  const handleOpenMoveFilteredDialog = () => {
    setFilteredMoveIds(filteredBookmarks.map((bookmark) => bookmark.id));
    setFilteredMoveMessage(null);
    setShowMoveFilteredDialog(true);
  };

  const handleMoveFilteredBookmarks = async () => {
    setMovingFiltered(true);
    setFilteredMoveMessage(null);
    try {
      const result = await dispatch(moveBookmarksToDeadFolder(filteredMoveIds)).unwrap();
      setShowMoveFilteredDialog(false);
      setFilteredMoveIds([]);
      dispatch(setCurrentPage(1));
      if (result.failedIds.length > 0 && result.movedBookmarks.length > 0) {
        setFilteredMoveSeverity('warning');
        setFilteredMoveMessage(
          `Se movieron ${result.movedBookmarks.length} favoritos a Caídos; ${result.failedIds.length} no se pudieron mover.`,
        );
      } else if (result.failedIds.length > 0) {
        setFilteredMoveSeverity('error');
        setFilteredMoveMessage('No se pudieron mover los favoritos seleccionados a Caídos.');
      }
    } catch (moveError: unknown) {
      setFilteredMoveSeverity('error');
      setFilteredMoveMessage(
        moveError instanceof Error
          ? moveError.message
          : typeof moveError === 'string'
            ? moveError
            : 'No se pudieron mover los favoritos filtrados a Caídos.',
      );
    } finally {
      setMovingFiltered(false);
    }
  };

  const handleAddBookmarkType = async (type: string) => {
    const savedTypes = await saveBookmarkTypes([...bookmarkTypes, type]);
    setBookmarkTypes(savedTypes);
    setBookmarkTypesError(null);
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

          {showUnavailableOnly && filteredBookmarks.length > 0 && (
            <Button
              size="small"
              variant="outlined"
              color="warning"
              startIcon={<DriveFileMove />}
              onClick={handleOpenMoveFilteredDialog}
              disabled={
                checkingDomains ||
                deadUrlScan.status === 'running' ||
                loading ||
                movingFiltered
              }
              title="Mueve todos los favoritos filtrados a la carpeta Caídos, respetando la búsqueda y el dominio seleccionados"
              sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
            >
              Mover a Caídos ({filteredBookmarks.length})
            </Button>
          )}

          <Button
            size="small"
            variant={deadUrlScan.status === 'running' ? 'contained' : 'outlined'}
            color={deadUrlScan.status === 'running' ? 'error' : 'primary'}
            startIcon={deadUrlScan.status === 'running' ? <Stop /> : <PlayArrow />}
            onClick={() => void handleToggleBackgroundScan()}
            disabled={
              checkingDomains ||
              loading ||
              (deadUrlScan.status !== 'running' &&
                (deadUrlScan.status === 'complete' ||
                  scannableScopeBookmarks.length === 0))
            }
            title="Inicia manualmente el escaneo de la carpeta actual y sus subcarpetas, respetando la búsqueda y el dominio"
            sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
          >
            {deadUrlScan.status === 'running'
              ? `Detener escaneo (${deadUrlScan.nextIndex}/${deadUrlScan.bookmarkIds.length})`
              : deadUrlScan.status === 'complete'
                ? `Escaneo completado (${unavailableCount})`
                : checkedScanScopeCount > 0
                  ? `Reanudar escaneo (${checkedScanScopeCount}/${scannableScopeBookmarks.length})`
                  : `Iniciar escaneo (${scannableScopeBookmarks.length})`}
          </Button>

          {scanScope && !isAtScanScope && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<Visibility />}
              onClick={() => void handleReturnToScanScope()}
              disabled={loading}
              title="Regresa a la carpeta y los filtros usados en el escaneo"
              sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
            >
              Volver a resultados del escaneo
            </Button>
          )}

          {(unavailableCount > 0 || showUnavailableOnly) && (
            <Button
              size="small"
              variant={showUnavailableOnly ? 'contained' : 'outlined'}
              startIcon={<Visibility />}
              onClick={handleToggleDetectedFilter}
              disabled={loading}
              title="Muestra u oculta los favoritos detectados por el escaneo"
              sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
            >
              {showUnavailableOnly
                ? `Quitar filtro de caídas (${unavailableCount})`
                : `Ver detectadas (${unavailableCount})`}
            </Button>
          )}

          {(deadUrlScan.status === 'complete' ||
            deadUrlScan.bookmarkIds.length > 0 ||
            Object.keys(deadUrlScan.results).length > 0) && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<Refresh />}
              onClick={() => void handleResetBackgroundScan()}
              disabled={checkingDomains || loading || deadUrlScan.status === 'running'}
              title="Borra el cursor y los resultados guardados para permitir una nueva búsqueda"
              sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
            >
              Reiniciar búsqueda
            </Button>
          )}

          <Button
            size="small"
            variant="outlined"
            startIcon={checkingDomains ? <CircularProgress size={16} /> : <Language />}
            onClick={() => void handleCheckDomains()}
            disabled={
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
                  showDetectedOnly
                    ? `${domain} (${count}-${detectedCount})`
                    : `${domain} (${count})`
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
      {bookmarkTypesError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {bookmarkTypesError}
        </Alert>
      )}
      {filteredMoveMessage && !showMoveFilteredDialog && (
        <Alert severity={filteredMoveSeverity} sx={{ mb: 2 }}>
          {filteredMoveMessage}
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
                      ? deadUrlScan.status === 'running'
                        ? 'El escaneo sigue en curso; aún no se detectan URLs caídas'
                        : 'No se encontraron URLs caídas en este filtro'
                      : hasActiveFilter
                        ? 'No se encontraron favoritos con esos filtros'
                        : 'Esta carpeta está vacía'}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    {showUnavailableOnly
                      ? deadUrlScan.status === 'running'
                        ? 'Los resultados aparecerán aquí conforme avance la búsqueda.'
                        : 'El escaneo no encontró favoritos caídos entre los resultados filtrados.'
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
                    bookmarkTypes={bookmarkTypes}
                    onAddBookmarkType={handleAddBookmarkType}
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

      <Dialog
        open={showMoveFilteredDialog}
        onClose={() => {
          if (!movingFiltered) setShowMoveFilteredDialog(false);
        }}
        maxWidth="xs"
        fullWidth
        aria-labelledby="move-filtered-bookmarks-title"
      >
        <DialogTitle id="move-filtered-bookmarks-title">
          Mover favoritos a Caídos
        </DialogTitle>
        <DialogContent dividers>
          {filteredMoveMessage && (
            <Alert severity={filteredMoveSeverity} sx={{ mb: 2 }}>
              {filteredMoveMessage}
            </Alert>
          )}
          <Typography>
            Se moverán {filteredMoveIds.length} favoritos a la carpeta Caídos. Se incluyen todas
            las páginas y se respeta la búsqueda de texto, el dominio y la carpeta actual.
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Los favoritos no se eliminarán y podrás moverlos de nuevo a otra carpeta.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setShowMoveFilteredDialog(false);
              setFilteredMoveIds([]);
              setFilteredMoveMessage(null);
            }}
            disabled={movingFiltered}
          >
            Cancelar
          </Button>
          <Button
            color="warning"
            variant="contained"
            startIcon={
              movingFiltered
                ? <CircularProgress size={16} color="inherit" />
                : <DriveFileMove />
            }
            onClick={() => void handleMoveFilteredBookmarks()}
            disabled={movingFiltered || filteredMoveIds.length === 0}
          >
            {movingFiltered ? 'Moviendo...' : `Mover ${filteredMoveIds.length}`}
          </Button>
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