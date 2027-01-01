import { useEffect, useState } from 'react';
import { artistAuditCommand, artistAuditKey, type ArtistAuditStatus } from '../types/artistAudit';

const unavailable = 'Chrome no confirmó la revisión automática. Recarga la extensión en chrome://extensions y vuelve a abrir el gestor.';

export function useArtistAudit(version: number) {
  const [status, setStatus] = useState<ArtistAuditStatus | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      setStatus({ checkedAt: Date.now(), error: unavailable });
      setRunning(false);
      return;
    }
    let active = true;
    setRunning(true);
    const update = (next: ArtistAuditStatus) => {
      if (active) setStatus(previous => previous && previous.checkedAt > next.checkedAt ? previous : next);
    };
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      const report = changes[artistAuditKey]?.newValue;
      if (area === 'local' && report) update(report);
    };
    chrome.storage.onChanged.addListener(changed);
    // Ask the actual worker for a fresh audit. An old timestamp in storage
    // cannot tell us whether the installed worker is reachable.
    chrome.runtime.sendMessage({ type: artistAuditCommand }).then(report => {
      if (typeof report?.checkedAt === 'number') update(report);
      else update({ checkedAt: Date.now(), error: unavailable });
    }).catch(() => update({ checkedAt: Date.now(), error: unavailable }))
      .finally(() => { if (active) setRunning(false); });
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, [version]);

  return { status, running };
}
