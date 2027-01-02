import { useMemo } from 'react';
import { Button, LinearProgress } from '@mui/material';
import RestartAltRounded from '@mui/icons-material/RestartAltRounded';
import DriveFileMoveOutlined from '@mui/icons-material/DriveFileMoveOutlined';
import type { DeadUrlScanState } from '../types/deadUrlScan';

interface Props {
  scan: DeadUrlScanState;
  disabled: boolean;
  detectedOnly: boolean;
  atScope: boolean;
  count: number;
  reset: () => void;
  toggle: () => void;
  returnToScope: () => void;
  move: () => void;
}

export function ScanPanel({ scan, disabled, detectedOnly, atScope, count, reset, toggle, returnToScope, move }: Props) {
  const detected = useMemo(() => Object.keys(scan.results).length, [scan.results]);
  const running = scan.status === 'running';
  const total = scan.bookmarkIds.length;
  const done = scan.nextIndex;
  const progress = total ? Math.min(100, 100 * done / total) : 0;
  if (!total && !detected && scan.status === 'stopped' && !detectedOnly) return null;
  const title = running ? 'Escaneando enlaces' :
    scan.status === 'complete' ? 'Escaneo completado' : total ? 'Escaneo en pausa' : 'Enlaces caídos';
  return (
    <section className="scan-panel" aria-label="Estado del escaneo">
      <div className="scan-detail">
        <strong>{title}</strong>
        {total > 0 && <span>{done} de {total} revisados</span>}
        <span title="Acumulado desde el último reinicio">
          {detected} caídos · {scan.unverifiedBookmarkIds?.length ?? 0} sin verificar
        </span>
      </div>
      <div className="scan-actions">
        {scan.scope && !atScope && <Button size="small" disabled={disabled} onClick={returnToScope}>Volver a resultados</Button>}
        {(detectedOnly || count > 0) && (
          <Button size="small" onClick={toggle}>{detectedOnly ? 'Quitar filtro' : `Ver caídos (${count})`}</Button>
        )}
        {detectedOnly && count > 0 && (
          <Button size="small" color="warning" startIcon={<DriveFileMoveOutlined />}
            disabled={disabled || running} onClick={move}>Mover seleccionados ({count})</Button>
        )}
        {!running && (total > 0 || detected > 0 || scan.status === 'complete') &&
          <Button size="small" startIcon={<RestartAltRounded />} onClick={reset} disabled={disabled}>Reiniciar búsqueda</Button>}
      </div>
      {running && <LinearProgress variant="determinate" value={progress} aria-label="Progreso del escaneo" />}
    </section>
  );
}
