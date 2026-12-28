import React, { Suspense, useEffect, useState, useMemo } from 'react';
import {
  Box,
  Typography,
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
  const [activeTab, setActiveTab] = useState(0);
  const [thumbnailRules, setThumbnailRules] = useState<ThumbnailRule[]>(
    DEFAULT_THUMBNAIL_RULES.map((rule) => ({ ...rule })),
  );
  const [thumbnailRulesError, setThumbnailRulesError] = useState<string | null>(null);
  const hasActiveFilter = searchQuery.trim().length > 0 || selectedDomain !== null;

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

      return matchesSearch && matchesDomain;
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
  }, [bookmarks, currentFolderId, folderBookmarks, hasActiveFilter, searchQuery, sortOption, selectedDomain]);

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

          <IconButton size="small" onClick={(e) => setFolderMenuAnchor(e.currentTarget)} sx={{ ml: 'auto' }}>
            <Folder />
          </IconButton>

        </Box>
      </Paper>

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
                    {hasActiveFilter
                      ? 'No se encontraron favoritos con esos filtros'
                      : 'Esta carpeta está vacía'}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    {hasActiveFilter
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