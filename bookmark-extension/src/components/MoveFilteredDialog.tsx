import { useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import DriveFileMove from '@mui/icons-material/DriveFileMove';
import { useAppDispatch } from '../store/hooks';
import { moveBookmarksToDeadFolder, setCurrentPage } from '../store/bookmarkSlice';

interface Props {
  ids: string[];
  close: () => void;
  report: (message: string) => void;
}

export function MoveFilteredDialog({ ids, close, report }: Props) {
  const dispatch = useAppDispatch();
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function move() {
    setMoving(true);
    setError(null);
    try {
      const { failedIds, movedBookmarks } = await dispatch(moveBookmarksToDeadFolder(ids)).unwrap();
      if (!movedBookmarks.length) {
        setError('No se pudieron mover los favoritos seleccionados.');
        return;
      }
      dispatch(setCurrentPage(1));
      report(`Se movieron ${movedBookmarks.length} favoritos a Caídos.` +
        (failedIds.length ? ` No se pudieron mover ${failedIds.length}.` : ''));
      close();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setMoving(false);
    }
  }

  return (
    <Dialog open onClose={moving ? undefined : close} maxWidth="xs" fullWidth>
      <DialogTitle>Mover favoritos a Caídos</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Typography>
          Se moverán {ids.length} favoritos a la carpeta Caídos. Se incluyen todas las páginas
          que coinciden con los filtros actuales.
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Podrás moverlos de nuevo a otra carpeta.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={moving}>Cancelar</Button>
        <Button color="warning" variant="contained" onClick={move} disabled={moving || !ids.length}
          startIcon={moving ? <CircularProgress size={16} color="inherit" /> : <DriveFileMove />}>
          {moving ? 'Moviendo…' : `Mover ${ids.length}`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
