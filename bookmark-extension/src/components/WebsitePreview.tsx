import React, { useEffect, useRef, useState } from 'react';
import { Button, CircularProgress } from '@mui/material';
import Language from '@mui/icons-material/Language';
import ImageOutlined from '@mui/icons-material/ImageOutlined';
import { fetchVideoPageMetadata } from '../utils/media/pageMetadataUtils';

interface WebsitePreviewProps {
  url: string;
  title: string;
  faviconUrl?: string;
  onOpen?: () => void;
  onDetails?: () => void;
  actionLabel?: string;
}

interface PreviewState {
  status: 'loading' | 'permission-required' | 'ready' | 'error';
  pageTitle: string | null;
  imageUrl: string | null;
  error: string | null;
}

const ALL_HTTP_ORIGINS = ['https://*/*', 'http://*/*'];
const previewPermissions = new EventTarget();

const initialState: PreviewState = {
  status: 'loading',
  pageTitle: null,
  imageUrl: null,
  error: null,
};

const WebsitePreview: React.FC<WebsitePreviewProps> = ({ url, title, faviconUrl, onOpen, onDetails, actionLabel }) => {
  const [preview, setPreview] = useState<PreviewState>(initialState);

  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [permissionVersion, setPermissionVersion] = useState(0);
  const [iconFailed, setIconFailed] = useState(false);

  useEffect(() => {
    if (preview.status !== 'permission-required') return;
    const refresh = () => setPermissionVersion(version => version + 1);
    previewPermissions.addEventListener('granted', refresh);
    return () => previewPermissions.removeEventListener('granted', refresh);
  }, [preview.status]);

  useEffect(() => {
    const element = container.current;
    if (!element || visible) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: '300px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    const loadPreview = async () => {
      try {
        const origin = new URL(url).origin;
        const hasPermission = (
          typeof chrome !== 'undefined' &&
          await chrome.permissions?.contains({ origins: [`${origin}/*`] })
        );
        if (signal.aborted) return;
        if (!hasPermission) {
          setPreview({ ...initialState, status: 'permission-required' });
          return;
        }
        setPreview(initialState);
        const metadata = await fetchVideoPageMetadata(url, signal);
        if (!signal.aborted) {
          setPreview({
            status: 'ready',
            pageTitle: metadata.title,
            imageUrl: metadata.thumbnail,
            error: null,
          });
        }
      } catch (error) {
        if (!signal.aborted) {
          setPreview({
            ...initialState,
            status: 'error',
            error: error instanceof Error ? error.message : 'No se pudo cargar la vista previa.',
          });
        }
      }
    };
    void loadPreview();
    return () => controller.abort();
  }, [url, visible, permissionVersion]);

  const handleAuthorize = async () => {
    setPreview(initialState);
    try {
      if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
        throw new Error('Abre el gestor desde la extensión instalada en Chrome.');
      }
      const granted = await chrome.permissions.request({ origins: ALL_HTTP_ORIGINS });
      if (!granted) {
        setPreview({
          ...initialState,
          status: 'permission-required',
          error: 'Se necesita permiso para mostrar vistas previas de todos los sitios.',
        });
        return;
      }
      setPermissionVersion(version => version + 1);
      previewPermissions.dispatchEvent(new Event('granted'));
    } catch (error) {
      setPreview({
        ...initialState,
        status: 'error',
        error: error instanceof Error ? error.message : 'No se pudo cargar la vista previa.',
      });
    }
  };

  const host = new URL(url).hostname.replace(/^www\./, '');
  const tone = Array.from(host).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 5;
  function previewLink(content: React.ReactNode, className?: string) {
    return onDetails ? (
      <button className={className} onClick={onDetails} aria-label={actionLabel ?? `Ver detalle de ${title}`}>{content}</button>
    ) : (
      <a className={className} href={url} target="_blank" rel="noopener noreferrer" onClick={onOpen}
        aria-label={`Abrir ${title}`} title={preview.pageTitle || title}>{content}</a>
    );
  }
  return (
    <div ref={container} className={`media-frame website-preview tone-${tone}`}>
      {preview.imageUrl ? previewLink(
        <img src={preview.imageUrl} alt={preview.pageTitle || title}
          onError={() => setPreview(current => ({ ...current, imageUrl: null }))} />
      ) : (
        <div className="preview-fallback">
          {previewLink(faviconUrl && !iconFailed
            ? <img src={faviconUrl} width="30" height="30" alt="" onError={() => setIconFailed(true)} />
            : host.charAt(0).toUpperCase() || <Language />, 'site-symbol')}
          <strong className="ellipsis">{host}</strong>
          {preview.status === 'loading' && <CircularProgress size={15} />}
          {preview.status === 'permission-required' && (
            <Button size="small" onClick={handleAuthorize} startIcon={<ImageOutlined />}
              title="Permitir vistas previas en todos los sitios">
              Permitir vistas previas en todos los sitios
            </Button>
          )}
          {preview.error && <span className="ellipsis" title={preview.error}>{preview.error}</span>}
          {preview.status === 'ready' && <span>Sin imagen de vista previa</span>}
        </div>
      )}
    </div>
  );
};

export default WebsitePreview;
