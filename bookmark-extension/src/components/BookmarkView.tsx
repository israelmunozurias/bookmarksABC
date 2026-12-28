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
  Pagination,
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
} from '@mui/icons-material';
import BookmarkCard from './BookmarkCard';
import FolderCard from './FolderCard';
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
import { DEFAULT_THUMBNAIL_RULES } from '../utils/thumbnailUtils';
import type { ThumbnailRule } from '../utils/thumbnailUtils';
import {
  loadThumbnailRules,
  saveThumbnailRules,
} from '../utils/chromeStorage';
import {
  checkDomainAvailability,
  checkUrlAvailability,
} from '../utils/urlAvailability';
import {
  getBaseDomain,
  getBookmarkDomain,
  getBookmarkIdsInSubtree,
  getFolderMenuItems,
  getNodeById,
} from '../utils/bookmarkUtils';

const ThumbnailRulesView = React.lazy(() => import('./ThumbnailRulesView'));

interface SubFolder {
  id: string;
  title: string;
}

interface DomainCheckResult {
  domain: string;
  url: string;
}

const BookmarkView: React.FC = () => {
  const dispatch = useAppDispatch();
  const {
    bookmarks,
    breadcrumbs,
    loading,
    error,
    searchQuery,
    currentFolderId,
    currentPage,
    pageSize,
    rawTree,
  } = useAppSelector((state) => state.bookmarks);

  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [sortOption, setSortOption] = useState<SortOption>('date-desc');
  const [refreshing, setRefreshing] = useState(false);
  const [showRefreshSnackbar, setShowRefreshSnackbar] = useState(false);
  const [folderMenuAnchor, setFolderMenuAnchor] = useState<null | HTMLElement>(null);
  const [showAllDomains, setShowAllDomains] = useState(false);
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const [showUnavailableOnly, setShowUnavailableOnly] = useState(false);
  const [unavailableBookmarkIds, setUnavailableBookmarkIds] = useState<Set<string>>(
    () => new Set(),
  );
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
    dispatch(fetchTreeAndBookmarks());
    dispatch(fetchCategories());
  }, [dispatch]);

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
    setUnavailableBookmarkIds(new Set());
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

  const handlePageChange = (_: React.ChangeEvent<unknown>, page: number) => {
    dispatch(setCurrentPage(page));
  };

  const handlePageSizeChange = (e: SelectChangeEvent) => {
    dispatch(setPageSize(Number(e.target.value)));
  };

  // Obtener subcarpetas de la carpeta actual
  const currentSubFolders = useMemo((): SubFolder[] => {
    const node = getNodeById(rawTree, currentFolderId);
    if (!node || !node.children) return [];
    return node.children
      .filter((child) => !child.url)
      .map((child) => ({
        id: child.id,
        title: child.title || 'Sin nombre',
      }));
  }, [rawTree, currentFolderId]);

  // Obtener TODOS los bookmarks de la carpeta actual + subcarpetas anidadas
  const folderBookmarks = useMemo((): Bookmark[] => {
    const node = getNodeById(rawTree, currentFolderId);
    if (!node) return [];
    const bookmarkIds = getBookmarkIdsInSubtree(node);
    return bookmarks.filter((bm) => bookmarkIds.has(bm.id));
  }, [rawTree, currentFolderId, bookmarks]);
  const unavailableCount = folderBookmarks.filter(
    (bookmark) => bookmark.isDead || unavailableBookmarkIds.has(bookmark.id),
  ).length;

  // Filter and sort bookmarks
  const filteredBookmarks = useMemo(() => {
    const source = hasActiveFilter
      ? folderBookmarks
      : bookmarks.filter((bookmark) => bookmark.folderId === currentFolderId);
    const normalizedQuery = searchQuery.trim().toLocaleLowerCase();
    const filtered = source.filter((bookmark) => {
      const matchesSearch = !normalizedQuery ||
        bookmark.title.toLocaleLowerCase().includes(normalizedQuery) ||
        bookmark.url.toLocaleLowerCase().includes(normalizedQuery) ||
        bookmark.categories.some((cat) =>
          cat.toLocaleLowerCase().includes(normalizedQuery)
        );

      // Filtrar por dominio seleccionado
      let matchesDomain = true;
      if (selectedDomain) {
        matchesDomain = getBookmarkDomain(bookmark.url) === selectedDomain;
      }

      const matchesUnavailable =
        !showUnavailableOnly ||
        bookmark.isDead ||
        unavailableBookmarkIds.has(bookmark.id);

      return matchesSearch && matchesDomain && matchesUnavailable;
    });

    filtered.sort((a, b) => {
      switch (sortOption) {
        case 'date-desc':
          return new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime();
        case 'date-asc':
          return new Date(a.dateAdded).getTime() - new Date(b.dateAdded).getTime();
        default:
          return 0;
      }
    });

    return filtered;
  }, [
    bookmarks,
    currentFolderId,
    folderBookmarks,
    hasActiveFilter,
    searchQuery,
    sortOption,
    selectedDomain,
    showUnavailableOnly,
    unavailableBookmarkIds,
  ]);

  const visibleSubFolders = hasActiveFilter ? [] : currentSubFolders;

  // Pagination
  const totalPages = Math.ceil(filteredBookmarks.length / pageSize);
  const paginatedBookmarks = filteredBookmarks.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Build folder menu items from raw tree
  const folderMenuItems = useMemo(() => {
    return getFolderMenuItems(rawTree);
  }, [rawTree]);

  // Ir a la barra de favoritos (raíz)
  const goToRoot = () => {
    const barId = rawTree[0]?.children?.[0]?.id;
    if (barId) dispatch(navigateToFolder(barId));
  };

  // Calcular dominios de la carpeta actual + anidadas
  const topDomains = useMemo(() => {
    const domainCount = new Map<string, number>();
    for (const bm of folderBookmarks) {
      const domain = getBookmarkDomain(bm.url);
      if (domain) domainCount.set(domain, (domainCount.get(domain) || 0) + 1);
    }
    return Array.from(domainCount.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([domain, count]) => ({ domain, count }));
  }, [folderBookmarks]);

  const visibleDomains = showAllDomains ? topDomains : topDomains.slice(0, 10);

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

    const unavailableIds = new Set(
      folderBookmarks.filter((bookmark) => bookmark.isDead).map((bookmark) => bookmark.id),
    );
    const origins = new Set<string>();
    const urlsToCheck: Bookmark[] = [];
    let unverifiedCount = 0;

    for (const bookmark of folderBookmarks) {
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

      let nextIndex = 0;
      let completed = 0;
      const checkWorker = async () => {
        while (nextIndex < urlsToCheck.length) {
          const bookmark = urlsToCheck[nextIndex++];
          const availability = await checkUrlAvailability(bookmark.url);
          if (availability === 'unavailable') unavailableIds.add(bookmark.id);
          if (availability === 'unknown') unverifiedCount += 1;
          completed += 1;
          if (runId === checkRunId.current) {
            setCheckProgress({ completed, total: urlsToCheck.length });
          }
        }
      };

      await Promise.all(
        Array.from(
          { length: Math.min(4, urlsToCheck.length) },
          () => checkWorker(),
        ),
      );
      if (runId !== checkRunId.current) return;

      setUnavailableBookmarkIds(unavailableIds);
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

      let nextIndex = 0;
      let completed = 0;
      const inactive: DomainCheckResult[] = [];
      const unverified: DomainCheckResult[] = [];
      const checkWorker = async () => {
        while (nextIndex < domains.length) {
          const domain = domains[nextIndex++];
          const availability = await checkDomainAvailability(domain.url);
          if (availability === 'unavailable') inactive.push(domain);
          if (availability === 'unknown') unverified.push(domain);
          completed += 1;
          setDomainCheckProgress({ completed, total: domains.length });
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(4, domains.length) }, () => checkWorker()),
      );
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
          value={searchQuery}
          onChange={(e) => dispatch(setSearchQuery(e.target.value))}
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
            disabled={checkingUrls || checkingDomains || loading}
            sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
          >
            {checkingUrls
              ? `Comprobando ${checkProgress.completed}/${checkProgress.total}`
              : showUnavailableOnly
                ? `Ver todos (${unavailableCount} caídas)`
                : unavailableCount > 0
                  ? `URLs caídas (${unavailableCount})`
                  : 'URLs caídas'}
          </Button>

          <Button
            size="small"
            variant="outlined"
            startIcon={checkingDomains ? <CircularProgress size={16} /> : <Language />}
            onClick={() => void handleCheckDomains()}
            disabled={checkingUrls || checkingDomains || loading}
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

      {/* ═══════ BARRA DE DOMINIOS TOP ═══════ */}
      {topDomains.length > 0 && (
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
              Dominios con más favoritos ({topDomains.length})
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
            {visibleDomains.map(({ domain, count }) => (
              <Chip
                key={domain}
                label={`${domain} (${count})`}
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
            {topDomains.length > 10 && (
              <Chip
                icon={showAllDomains ? <ExpandLess /> : <ExpandMore />}
                label={showAllDomains ? 'Ver menos' : `Ver todos (${topDomains.length})`}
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
                    iframeDomains={[]}
                  />
                </Grid>
              ))
            )}
          </Grid>

          {/* Pagination */}
          {totalPages > 1 && (
            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
              <Pagination
                count={totalPages}
                page={currentPage}
                onChange={handlePageChange}
                color="primary"
                showFirstButton
                showLastButton
              />
            </Box>
          )}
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