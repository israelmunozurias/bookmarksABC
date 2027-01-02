import { useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import DriveFileMove from '@mui/icons-material/DriveFileMove';
import { useAppDispatch } from '../store/hooks';
import { moveBookmarksToFolder, setCurrentPage } from '../store/bookmarkSlice';

interface Props {
  ids: string[];
  close: () => void;
  report: (message: string) => void;
  folderMenuItems: { id: string; title: string; level: number }[];
}

export function MoveFilteredDialog({ ids, close, report, folderMenuItems }: Props) {
  const dispatch = useAppDispatch();
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [destination, setDestination] = useState('');

  async function move() {
    setMoving(true);
    setError(null);
    try {
      if (!destination) {
        setError('Elige una carpeta de destino.');
        return;
      }
      const { failedIds, movedBookmarks } = await dispatch(moveBookmarksToFolder({ bookmarkIds: ids, folderId: destination })).unwrap();
      if (!movedBookmarks.length) {
        setError('No se pudieron mover los favoritos seleccionados.');
        return;
      }
      dispatch(setCurrentPage(1));
      const folder = folderMenuItems.find(item => item.id === destination);
      report(`Se movieron ${movedBookmarks.length} favoritos a ${folder?.title ?? 'la carpeta seleccionada'}.` +
        (failedIds.length ? ` No se pudieron mover ${failedIds.length}.` : ''));
      close();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setMoving(false);
    }
  }

  return (
    <Dialog open onClose={moving ? undefined : close} maxWidth="sm" fullWidth>
      <DialogTitle>Mover favoritos a una carpeta</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Typography>
          Se moverán {ids.length} favoritos. Se incluyen todas las páginas que coinciden con los filtros actuales.
        </Typography>
        <Typography variant="subtitle2" sx={{ mt: 2, mb: 1 }}>Árbol completo de carpetas</Typography>
        <div role="listbox" aria-label="Carpeta de destino" style={{ maxHeight: 360, overflow: 'auto' }}>
          {folderMenuItems.map(folder => (
            <Button key={folder.id} fullWidth variant={destination === folder.id ? 'contained' : 'text'}
              color={destination === folder.id ? 'primary' : 'inherit'} disabled={moving}
              onClick={() => setDestination(folder.id)} sx={{ justifyContent: 'flex-start', pl: 1 + Math.min(7, folder.level) * 2 }}>
              {folder.title}
            </Button>
          ))}
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={moving}>Cancelar</Button>
        <Button color="primary" variant="contained" onClick={move} disabled={moving || !ids.length || !destination}
          startIcon={moving ? <CircularProgress size={16} color="inherit" /> : <DriveFileMove />}>
          {moving ? 'Moviendo…' : `Mover ${ids.length}`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
