import { useState } from 'react';
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  List, ListItemButton, ListItemText, TextField,
} from '@mui/material';
import FolderOutlined from '@mui/icons-material/FolderOutlined';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  addCategoryToBookmark, deleteBookmark, moveBookmark, updateBookmark,
} from '../store/bookmarkSlice';
import type { Bookmark } from '../types/bookmark';

export type DialogKind = 'edit' | 'move' | 'category' | 'type' | 'delete';
const titles = {
  edit: 'Editar favorito', move: 'Mover a carpeta', category: 'Agregar categoría',
  type: 'Agregar tipo', delete: 'Eliminar favorito',
};

interface Props {
  kind: DialogKind;
  bookmark: Bookmark;
  folderMenuItems: { id: string; title: string; level: number }[];
  bookmarkTypes: string[];
  onAddBookmarkType: (type: string) => Promise<void>;
  close: () => void;
}

export function BookmarkDialog({ kind, bookmark, folderMenuItems, bookmarkTypes, onAddBookmarkType, close }: Props) {
  const dispatch = useAppDispatch();
  const categories = useAppSelector(state => state.bookmarks.categories);
  const [value, setValue] = useState(kind === 'edit' ? bookmark.title : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const available = kind === 'category' ? categories.filter(cat => !bookmark.categories.includes(cat.name))
    .sort((a, b) => b.usageCount - a.usageCount) : [];
  const isList = kind === 'category' || kind === 'move';

  async function save(selection = '') {
    if (saving || (isList && !selection)) return;
    setSaving(true);
    setError(null);
    try {
      switch (kind) {
        case 'move':
          await dispatch(moveBookmark({ bookmarkId: bookmark.id, folderId: selection })).unwrap();
          break;
        case 'category':
          await dispatch(addCategoryToBookmark({ bookmarkId: bookmark.id, category: selection })).unwrap();
          break;
        case 'edit':
          await dispatch(updateBookmark({ ...bookmark, title: value })).unwrap();
          break;
        case 'delete':
          await dispatch(deleteBookmark(bookmark.id)).unwrap();
          break;
        case 'type': {
          const contentType = value.trim();
          if (!contentType) throw new Error('Escribe el nombre del tipo.');
          if (bookmarkTypes.some(type => type.toLocaleLowerCase() === contentType.toLocaleLowerCase())) {
            throw new Error('Ese tipo ya existe.');
          }
          await onAddBookmarkType(contentType);
          await dispatch(updateBookmark({ ...bookmark, contentType })).unwrap();
          break;
        }
      }
      close();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
      setSaving(false);
    }
  }

  return (
    <Dialog open maxWidth="xs" fullWidth onClose={saving ? undefined : close}>
      <DialogTitle>{titles[kind]}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
        {kind === 'delete' && <p style={{ overflowWrap: 'anywhere' }}>¿Eliminar «{bookmark.title}» de tus favoritos de Chrome?</p>}
        {(kind === 'edit' || kind === 'type') && (
          <TextField size="small" autoFocus fullWidth margin="dense" label={kind === 'edit' ? 'Título' : 'Nombre del tipo'}
            value={value} onChange={event => setValue(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !saving) void save(); }} />
        )}
        {kind === 'edit' && <TextField size="small" fullWidth margin="normal" label="URL" value={bookmark.url}
          InputProps={{ readOnly: true }} />}
        {kind === 'category' && (
          <List disablePadding>
            {available.map(category => (
              <ListItemButton key={category.id} disabled={saving} onClick={() => void save(category.name)}>
                <span className="category-dot" style={{ background: category.color }} />
                <ListItemText primary={category.name} />
              </ListItemButton>
            ))}
            {!available.length && <ListItemText primary="Ya agregaste todas las categorías." />}
          </List>
        )}
        {kind === 'move' && (
          <List disablePadding>
            {folderMenuItems.map(folder => (
              <ListItemButton key={folder.id} disabled={saving || folder.id === bookmark.folderId}
                onClick={() => void save(folder.id)} sx={{ pl: 1 + Math.min(7, folder.level) * 2, gap: 1 }}>
                <FolderOutlined fontSize="small" color="primary" />
                <ListItemText primary={folder.title + (folder.id === bookmark.folderId ? ' (actual)' : '')} />
              </ListItemButton>
            ))}
          </List>
        )}
      </DialogContent>
      <DialogActions>
        <Button disabled={saving} onClick={close}>Cancelar</Button>
        {!isList && <Button variant="contained" color={kind === 'delete' ? 'error' : 'primary'}
          disabled={saving} onClick={() => void save()}>{kind === 'delete' ? 'Eliminar' : 'Guardar'}</Button>}
      </DialogActions>
    </Dialog>
  );
}
