import React, { useState } from 'react';
import {
  Card,
  CardContent,
  Box,
  Typography,
  IconButton,
  Tooltip,
  Chip,
  Button,
  Snackbar,
  useTheme,
  alpha,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  List,
  ListItemButton,
  ListItemText,
} from '@mui/material';
import {
  Visibility,
  VisibilityOff,
  ContentCopy,
  Edit,
  DriveFileMove,
  Delete,
  ErrorOutline,
  FolderOpen,
  Add as AddIcon,
  Close,
} from '@mui/icons-material';
import { Bookmark } from '../types/bookmark';
import { truncateUrl, getSortedCategories } from '../utils/bookmarkUtils';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  toggleViewed,
  addCategoryToBookmark,
  removeCategoryFromBookmark,
  deleteBookmark,
  moveToDeadFolder,
  updateBookmark,
} from '../store/bookmarkSlice';

interface BookmarkCardProps {
  bookmark: Bookmark;
}

const BookmarkCard: React.FC<BookmarkCardProps> = ({ bookmark }) => {
  const theme = useTheme();
  const dispatch = useAppDispatch();
  const { categories } = useAppSelector((state) => state.bookmarks);

  const [urlExpanded, setUrlExpanded] = useState(false);
  const [showSnackbar, setShowSnackbar] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState('');
  const [showCategoryDialog, setShowCategoryDialog] = useState(false);
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [editTitle, setEditTitle] = useState(bookmark.title);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(bookmark.url);
      setSnackbarMessage('URL copiada al portapapeles');
      setShowSnackbar(true);
    } catch {
      setSnackbarMessage('Error al copiar URL');
      setShowSnackbar(true);
    }
  };

  const handleToggleViewed = () => {
    dispatch(toggleViewed(bookmark.id));
  };

  const handleDelete = () => {
    if (window.confirm(`¿Eliminar "${bookmark.title}"?`)) {
      dispatch(deleteBookmark(bookmark.id));
    }
  };

  const handleMoveToDead = () => {
    if (window.confirm(`¿Mover "${bookmark.title}" a la carpeta "Caído"?`)) {
      dispatch(moveToDeadFolder(bookmark.id));
    }
  };

  const handleAddCategory = (categoryName: string) => {
    dispatch(addCategoryToBookmark({ bookmarkId: bookmark.id, category: categoryName }));
  };

  const handleRemoveCategory = (categoryName: string) => {
    dispatch(removeCategoryFromBookmark({ bookmarkId: bookmark.id, category: categoryName }));
  };

  const handleSaveEdit = () => {
    const updatedBookmark: Bookmark = {
      ...bookmark,
      title: editTitle,
    };
    dispatch(updateBookmark(updatedBookmark));
    setShowEditDialog(false);
  };

  const sortedCategories = getSortedCategories(categories, bookmark.categories);
  const availableCategories = sortedCategories.filter(
    (cat) => !bookmark.categories.includes(cat.name)
  );

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('es-ES', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <>
      <Card
        sx={{
          position: 'relative',
          overflow: 'visible',
          opacity: bookmark.isDead ? 0.6 : 1,
          border: bookmark.isDead ? '2px solid #f44336' : 'none',
          transition: 'all 0.3s ease',
        }}
      >
        {/* Eye icon - viewed indicator */}
        <Tooltip title={bookmark.isViewed ? 'Ya visto' : 'No visto'}>
          <Box
            sx={{
              position: 'absolute',
              top: 8,
              left: 8,
              cursor: 'pointer',
              zIndex: 1,
            }}
            onClick={handleToggleViewed}
          >
            {bookmark.isViewed ? (
              <Visibility
                sx={{
                  fontSize: 20,
                  color: '#4caf50',
                }}
              />
            ) : (
              <VisibilityOff
                sx={{
                  fontSize: 20,
                  color: theme.palette.text.disabled,
                }}
              />
            )}
          </Box>
        </Tooltip>

        {/* Favicon - top right */}
        <Tooltip title={bookmark.url}>
          <Box
            sx={{
              position: 'absolute',
              top: 8,
              right: 8,
              width: 24,
              height: 24,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {bookmark.faviconUrl ? (
              <img
                src={bookmark.faviconUrl}
                alt="favicon"
                width={16}
                height={16}
                style={{ borderRadius: 2 }}
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            ) : (
              <FolderOpen sx={{ fontSize: 16, color: theme.palette.text.disabled }} />
            )}
          </Box>
        </Tooltip>

        <CardContent sx={{ pt: 4, px: 2, pb: 2 }}>
          {/* Title */}
          <Typography
            variant="subtitle1"
            sx={{
              fontWeight: 600,
              mb: 1,
              lineHeight: 1.3,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
            title={bookmark.title}
          >
            {bookmark.title}
          </Typography>

          {/* URL with expand/collapse */}
          <Box sx={{ mb: 1.5 }}>
            <Tooltip title={urlExpanded ? 'Clic para contraer' : 'Clic para expandir'}>
              <Typography
                variant="caption"
                color="primary"
                onClick={() => setUrlExpanded(!urlExpanded)}
                sx={{
                  cursor: 'pointer',
                  wordBreak: 'break-all',
                  display: 'block',
                  '&:hover': {
                    textDecoration: 'underline',
                  },
                }}
              >
                {urlExpanded ? bookmark.url : truncateUrl(bookmark.url)}
              </Typography>
            </Tooltip>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Tooltip title="Copiar URL">
                <IconButton size="small" onClick={handleCopyUrl} sx={{ p: 0.3 }}>
                  <ContentCopy sx={{ fontSize: 14 }} />
                </IconButton>
              </Tooltip>
              <Typography variant="caption" color="text.secondary">
                Copiar
              </Typography>
            </Box>
          </Box>

          {/* Folder path */}
          <Box sx={{ mb: 1.5 }}>
            <Tooltip title={bookmark.folderName || 'Barra de favoritos'}>
              <Chip
                icon={<FolderOpen />}
                label={bookmark.folderName || 'Barra de favoritos'}
                size="small"
                variant="outlined"
                sx={{
                  maxWidth: '100%',
                  '& .MuiChip-label': {
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  },
                }}
              />
            </Tooltip>
          </Box>

          {/* Date */}
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
            📅 {formatDate(bookmark.dateAdded)}
          </Typography>

          {/* Favorite type */}
          <Chip
            label={bookmark.favoriteType === 'auto' ? '⚡ Automático' : '✋ Manual'}
            size="small"
            sx={{
              mb: 1.5,
              backgroundColor: bookmark.favoriteType === 'auto'
                ? alpha(theme.palette.info.main, 0.1)
                : alpha(theme.palette.success.main, 0.1),
              color: bookmark.favoriteType === 'auto'
                ? theme.palette.info.main
                : theme.palette.success.main,
              border: `1px solid ${
                bookmark.favoriteType === 'auto'
                  ? theme.palette.info.main
                  : theme.palette.success.main
              }`,
            }}
          />

          {/* Categories */}
          <Box sx={{ mb: 2 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
              {bookmark.categories.map((cat) => {
                const category = categories.find((c) => c.name === cat);
                return (
                  <Chip
                    key={cat}
                    label={cat}
                    size="small"
                    onDelete={() => handleRemoveCategory(cat)}
                    sx={{
                      backgroundColor: category?.color || theme.palette.grey[300],
                      color: 'white',
                      fontWeight: 500,
                      fontSize: '0.7rem',
                      '&:hover': {
                        backgroundColor: alpha(category?.color || theme.palette.grey[300], 0.8),
                      },
                    }}
                  />
                );
              })}
              <Tooltip title="Agregar categoría">
                <Chip
                  icon={<AddIcon />}
                  label="Agregar"
                  size="small"
                  variant="outlined"
                  onClick={() => setShowCategoryDialog(true)}
                  sx={{
                    fontSize: '0.7rem',
                    '&:hover': {
                      backgroundColor: alpha(theme.palette.primary.main, 0.1),
                    },
                  }}
                />
              </Tooltip>
            </Box>
          </Box>

          {/* Action buttons */}
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            <Button
              size="small"
              startIcon={<Edit />}
              onClick={() => setShowEditDialog(true)}
              sx={{ fontSize: '0.7rem', px: 1, py: 0.5 }}
              variant="outlined"
            >
              Editar
            </Button>
            <Button
              size="small"
              startIcon={<DriveFileMove />}
              onClick={() => setShowMoveDialog(true)}
              sx={{ fontSize: '0.7rem', px: 1, py: 0.5 }}
              variant="outlined"
            >
              Mover
            </Button>
            <Button
              size="small"
              startIcon={<Delete />}
              onClick={handleDelete}
              sx={{ fontSize: '0.7rem', px: 1, py: 0.5 }}
              variant="outlined"
              color="error"
            >
              Eliminar
            </Button>
            <Button
              size="small"
              startIcon={<ErrorOutline />}
              onClick={handleMoveToDead}
              disabled={bookmark.isDead}
              sx={{
                fontSize: '0.7rem',
                px: 1,
                py: 0.5,
                color: '#f44336',
                borderColor: '#f44336',
                '&:hover': {
                  borderColor: '#d32f2f',
                  backgroundColor: 'rgba(244, 67, 54, 0.1)',
                },
              }}
              variant="outlined"
            >
              Caído
            </Button>
          </Box>
        </CardContent>
      </Card>

      {/* Category Dialog */}
      <Dialog
        open={showCategoryDialog}
        onClose={() => setShowCategoryDialog(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="h6">Agregar Categoría</Typography>
            <IconButton onClick={() => setShowCategoryDialog(false)} size="small">
              <Close />
            </IconButton>
          </Box>
        </DialogTitle>
        <DialogContent>
          <List>
            {availableCategories.map((category) => (
              <ListItemButton
                key={category.id}
                onClick={() => {
                  handleAddCategory(category.name);
                  setShowCategoryDialog(false);
                }}
                sx={{ borderRadius: 1, mb: 0.5 }}
              >
                <Box
                  sx={{
                    width: 12,
                    height: 12,
                    borderRadius: '50%',
                    backgroundColor: category.color,
                    mr: 1.5,
                  }}
                />
                <ListItemText primary={category.name} />
              </ListItemButton>
            ))}
            {availableCategories.length === 0 && (
              <Typography color="text.secondary" align="center" sx={{ py: 2 }}>
                Todas las categorías ya han sido agregadas
              </Typography>
            )}
          </List>
        </DialogContent>
      </Dialog>

      {/* Move Dialog */}
      <Dialog
        open={showMoveDialog}
        onClose={() => setShowMoveDialog(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="h6">Mover a carpeta</Typography>
            <IconButton onClick={() => setShowMoveDialog(false)} size="small">
              <Close />
            </IconButton>
          </Box>
        </DialogTitle>
        <DialogContent>
          <Typography color="text.secondary" sx={{ py: 2 }}>
            Funcionalidad de mover a otra carpeta de bookmarks de Chrome.
            Esta acción moverá el favorito a la carpeta seleccionada en Chrome.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowMoveDialog(false)}>Cerrar</Button>
        </DialogActions>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog
        open={showEditDialog}
        onClose={() => setShowEditDialog(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="h6">Editar Favorito</Typography>
            <IconButton onClick={() => setShowEditDialog(false)} size="small">
              <Close />
            </IconButton>
          </Box>
        </DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            <TextField
              label="Título"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              fullWidth
              variant="outlined"
              size="small"
            />
            <TextField
              label="URL"
              value={bookmark.url}
              fullWidth
              variant="outlined"
              size="small"
              InputProps={{ readOnly: true }}
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowEditDialog(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleSaveEdit}>
            Guardar
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar */}
      <Snackbar
        open={showSnackbar}
        autoHideDuration={2000}
        onClose={() => setShowSnackbar(false)}
        message={snackbarMessage}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </>
  );
};

export default BookmarkCard;