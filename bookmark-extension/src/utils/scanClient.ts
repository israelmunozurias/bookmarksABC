import { sameLibraryFilters, type Bookmark } from '../types/bookmark';
import { DEAD_URL_SCAN_PROTOCOL_VERSION, type DeadUrlScanScope } from '../types/deadUrlScan';

type ScanCommand =
  | { type: 'dead-url-scan/handshake' }
  | { type: 'dead-url-scan/stop' | 'dead-url-scan/reset' }
  | { type: 'dead-url-scan/dismiss'; bookmarkId: string }
  | { type: 'dead-url-scan/start'; bookmarkIds: string[]; scope: DeadUrlScanScope };

interface ScanResponse {
  ok: boolean;
  error?: string;
  total?: number;
  scope?: DeadUrlScanScope;
  protocolVersion?: number;
}

export async function sendScanCommand(command: ScanCommand) {
  const response: ScanResponse | undefined = await chrome.runtime.sendMessage(command);
  if (!response?.ok) throw new Error(response?.error ?? 'El escáner no confirmó la operación.');
  return response;
}

export async function requestScan(candidates: Bookmark[], scope: DeadUrlScanScope) {
  if (!candidates.length) throw new Error('No hay favoritos para comprobar en este filtro.');
  if (!chrome.permissions?.request) throw new Error('Abre la extensión instalada en Chrome.');
  const origins = new Set<string>();
  for (const bookmark of candidates) {
    if (bookmark.httpOrigin) origins.add(`${bookmark.httpOrigin}/*`);
  }
  if (!(await chrome.permissions.request({ origins: Array.from(origins) }))) {
    throw new Error('Se necesita permiso para comprobar estos sitios.');
  }

  const handshake = await sendScanCommand({ type: 'dead-url-scan/handshake' });
  if (handshake.protocolVersion !== DEAD_URL_SCAN_PROTOCOL_VERSION) {
    throw new Error('Recarga la extensión en chrome://extensions para actualizar el escáner.');
  }
  const { scope: actual, total } = await sendScanCommand({
    type: 'dead-url-scan/start', scope, bookmarkIds: candidates.map(item => item.id),
  });
  if (actual?.folderId !== scope.folderId || actual.searchQuery !== scope.searchQuery ||
      actual.domain !== scope.domain || !sameLibraryFilters(actual.filters, scope.filters) || typeof total !== 'number' ||
      !Number.isInteger(total) || total < 0 || total > candidates.length) {
    await sendScanCommand({ type: 'dead-url-scan/stop' });
    throw new Error('Se detuvo el escaneo porque los filtros confirmados no coinciden.');
  }
}

export const getBackgroundScanErrorMessage = (error: unknown): string => {
  const message =
    error instanceof Error
      ? error.message
      : 'No se pudo actualizar el escaneo en segundo plano.';
  if (/could not establish connection|receiving end does not exist/i.test(message)) {
    return 'Chrome no encontró el proceso de fondo. En chrome://extensions recarga la extensión cargada desde bookmark-extension/dist.';
  }
  return message;
};
