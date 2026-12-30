import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Typography,
} from '@mui/material';
import Language from '@mui/icons-material/Language';
import OpenInNew from '@mui/icons-material/OpenInNew';
import { fetchVideoPageMetadata } from '../utils/media/pageMetadataUtils';

interface WebsitePreviewProps {
  url: string;
  title: string;
  faviconUrl?: string;
  onOpen?: () => void;
}

interface PreviewState {
  status: 'loading' | 'permission-required' | 'ready' | 'error';
  pageTitle: string | null;
  imageUrl: string | null;
  error: string | null;
}

const ALL_HTTP_ORIGINS = ['https://*/*', 'http://*/*'];

const initialState: PreviewState = {
  status: 'loading',
  pageTitle: null,
  imageUrl: null,
  error: null,
};

const WebsitePreview: React.FC<WebsitePreviewProps> = ({ url, title, faviconUrl, onOpen }) => {
  const [preview, setPreview] = useState<PreviewState>(initialState);

  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [permissionVersion, setPermissionVersion] = useState(0);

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
    } catch (error) {
      setPreview({
        ...initialState,
        status: 'error',
        error: error instanceof Error ? error.message : 'No se pudo cargar la vista previa.',
      });
    }
  };

  return (
    <Box
      ref={container}
      sx={{
        position: 'relative',
        width: '100%',
        aspectRatio: '12 / 7',
        overflow: 'hidden',
        borderRadius: 1,
        backgroundColor: '#f1f2f6',
      }}
    >
      {preview.imageUrl ? (
        <Box
          component="a"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onOpen}
          aria-label={`Abrir ${preview.pageTitle || title} en una pestaña nueva`}
          sx={{ display: 'block', width: '100%', height: '100%', cursor: 'pointer' }}
        >
          <Box
            component="img"
            src={preview.imageUrl}
            alt={preview.pageTitle || title}
            onError={() => setPreview((current) => ({ ...current, imageUrl: null }))}
            sx={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover' }}
          />
        </Box>
      ) : (
        <Box
          sx={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1,
            p: 2,
            textAlign: 'center',
            color: 'text.secondary',
          }}
        >
          {faviconUrl ? (
            <Box component="img" src={faviconUrl} alt="" sx={{ width: 28, height: 28, objectFit: 'contain' }} />
          ) : (
            <Language />
          )}
          <Typography variant="body2" sx={{ fontWeight: 700, color: 'text.primary' }}>
            {preview.pageTitle || title}
          </Typography>
          {preview.status === 'loading' && <CircularProgress size={18} />}
          {preview.status === 'permission-required' && (
            <Button size="small" variant="outlined" startIcon={<OpenInNew />} onClick={() => void handleAuthorize()}>
              Permitir vistas previas en todos los sitios
            </Button>
          )}
          {preview.status === 'error' && (
            <Alert severity="info" sx={{ py: 0 }}>
              {preview.error || 'El sitio no comparte una imagen de vista previa.'}
            </Alert>
          )}
          {preview.status === 'ready' && !preview.imageUrl && (
            <Typography variant="caption">
              No se encontró una imagen de vista previa en la página.
            </Typography>
          )}
        </Box>
      )}
    </Box>
  );
};

export default WebsitePreview;
