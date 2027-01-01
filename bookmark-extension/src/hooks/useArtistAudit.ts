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
    const update = (next: ArtistAuditStatus) => {
      if (active) setStatus(previous => previous && previous.checkedAt > next.checkedAt ? previous : next);
    };
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      const report = changes[artistAuditKey]?.newValue;
      if (area === 'local' && report) update(report);
    };
    chrome.storage.onChanged.addListener(changed);
    void chrome.storage.local.get(artistAuditKey).then(result => {
      const report = result[artistAuditKey];
      if (report && typeof report.checkedAt === 'number') update(report);
    });
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, [version]);

  const run = async () => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      const report = { checkedAt: Date.now(), error: unavailable };
      setStatus(report);
      return report;
    }
    setRunning(true);
    try {
      const report = await chrome.runtime.sendMessage({ type: artistAuditCommand });
      const next = typeof report?.checkedAt === 'number'
        ? report as ArtistAuditStatus
        : { checkedAt: Date.now(), error: unavailable };
      setStatus(previous => previous && previous.checkedAt > next.checkedAt ? previous : next);
      return next;
    } catch {
      const report = { checkedAt: Date.now(), error: unavailable };
      setStatus(report);
      return report;
    } finally {
      setRunning(false);
    }
  };

  return { status, running, run };
}
