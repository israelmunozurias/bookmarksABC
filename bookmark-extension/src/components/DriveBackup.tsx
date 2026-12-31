import { useEffect, useState } from 'react';
import { Alert, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import BackupOutlined from '@mui/icons-material/BackupOutlined';
import {
  authorizeFolder, backupFilename, backupStatusKey, driveBackup, type BackupStatus,
} from '../utils/driveBackup';

export default function DriveBackup() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<BackupStatus>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    const changed = (updates: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && updates[backupStatusKey]) setStatus(updates[backupStatusKey].newValue);
    };
    chrome.storage.onChanged?.addListener(changed);
    void driveBackup('check').then(setStatus).catch(err => setError(String(err)));
    return () => chrome.storage.onChanged?.removeListener(changed);
  }, []);

  async function run(action: 'save' | 'replace' | 'restore' | 'disconnect' | 'check', change = false) {
    if (action === 'restore' && !window.confirm('¿Restaurar esta copia y reemplazar el catálogo y ajustes locales? Los favoritos de Chrome no se modificarán.')) return;
    if (action === 'replace' && !window.confirm('¿Reemplazar la copia de Drive con los datos locales actuales?')) return;
    setBusy(true);
    setSaved(false);
    setError('');
    try {
      const folder = action === 'save' ? await authorizeFolder(change || !status?.folder) : undefined;
      const result = await driveBackup(action, status?.version, folder);
      setStatus(result);
      if (!result.error && !result.conflict) {
        if (action === 'restore') window.location.reload();
        if (action === 'save' || action === 'replace') setSaved(true);
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setBusy(false);
    }
  }

  const warning = error || status?.error || status?.conflict;
  return (
    <>
      <ButtonBase className="nav-item" aria-label="Respaldar" onClick={() => {
        setOpen(true);
        if (status?.folder) void run('check');
      }}>
        <BackupOutlined />Respaldar
        {warning && <span className="nav-count" style={{ color: '#a23f14' }}>Revisar</span>}
      </ButtonBase>
      <Dialog open={open} maxWidth="sm" fullWidth onClose={busy ? undefined : () => setOpen(false)}>
        <DialogTitle>Respaldo en Google Drive</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <Typography variant="body2">Elige una carpeta privada sincronizada por Google Drive para ordenadores.
              La extensión guarda el catálogo, nombres, enlaces, metadatos y ajustes en {backupFilename}.
              Cada 5 minutos guarda los cambios y al abrir el gestor consulta la copia.</Typography>
            <Typography color="text.secondary" variant="body2">El archivo es legible por quienes tengan acceso a la carpeta.
              Drive se encarga de subirlo. Los favoritos de Chrome se sincronizan por separado.</Typography>
            {status?.folder && <div>
              <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>{status.folder} / {backupFilename}</Typography>
              {status.savedAt && <Typography variant="body2">Copia del {new Date(status.savedAt).toLocaleString('es-MX')}</Typography>}
              {!status.error && <Typography variant="body2">Última consulta · {new Date(status.checkedAt).toLocaleString('es-MX')}</Typography>}
            </div>}
            {(error || status?.error) && <Alert severity="error">{error || status?.error}</Alert>}
            {status?.conflict && <Alert severity="warning">Hay otra copia en la carpeta. El guardado automático está en pausa
              para que elijas cuál conservar.</Alert>}
            {saved && !warning && <Alert severity="success">Respaldo guardado en la carpeta seleccionada.</Alert>}
            {busy && <Typography role="status">Accediendo al respaldo…</Typography>}
            {status?.folder && <Stack direction="row" flexWrap="wrap">
              {status.version && <Button disabled={busy} onClick={() => void run('restore')}>Restaurar copia</Button>}
              <Button disabled={busy} onClick={() => void run('save', true)}>Cambiar carpeta</Button>
              <Button disabled={busy} onClick={() => void run('disconnect')}>Desconectar</Button>
            </Stack>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)} disabled={busy}>Cerrar</Button>
          {status?.conflict
            ? <Button variant="outlined" disabled={busy} onClick={() => void run('replace')}>Conservar datos locales</Button>
            : <Button variant="contained" disabled={busy} onClick={() => void run('save')}>
              {status?.folder ? 'Respaldar ahora' : 'Elegir carpeta y respaldar'}
            </Button>}
        </DialogActions>
      </Dialog>
    </>
  );
}
