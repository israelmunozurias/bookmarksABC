import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Typography,
} from '@mui/material';
import { Language, OpenInNew } from '@mui/icons-material';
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

  useEffect(() => {
    let active = true;
    const loadPreview = async () => {
      try {
        const pageUrl = new URL(url);
        const originPermission = { origins: [`${pageUrl.origin}/*`] };
        const hasPermission =
          typeof chrome !== 'undefined' &&
          Boolean(chrome.permissions?.contains) &&
          await chrome.permissions.contains(originPermission);
        if (!active) return;
        if (!hasPermission) {
          setPreview({ ...initialState, status: 'permission-required' });
          return;
        }

        setPreview(initialState);
        const metadata = await fetchVideoPageMetadata(url);
        if (active) {
          setPreview({
            status: 'ready',
            pageTitle: metadata.title,
            imageUrl: metadata.thumbnail,
            error: null,
          });
        }
      } catch (error) {
        if (active) {
          setPreview({
            status: 'error',
            pageTitle: null,
            imageUrl: null,
            error: error instanceof Error ? error.message : 'No se pudo cargar la vista previa.',
          });
        }
      }
    };

    void loadPreview();
    return () => {
      active = false;
    };
  }, [url]);

  const handleAuthorize = async () => {
    setPreview(initialState);
    try {
      if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
        throw new Error('Abre el gestor desde la extensión instalada en Chrome.');
      }
      const granted = await chrome.permissions.request({
        origins: ALL_HTTP_ORIGINS,
      });
      if (!granted) {
        setPreview({
          status: 'permission-required',
          pageTitle: null,
          imageUrl: null,
          error: 'Se necesita permiso para mostrar vistas previas de todos los sitios.',
        });
        return;
      }

      const metadata = await fetchVideoPageMetadata(url);
      setPreview({
        status: 'ready',
        pageTitle: metadata.title,
        imageUrl: metadata.thumbnail,
        error: null,
      });
    } catch (error) {
      setPreview({
        status: 'error',
        pageTitle: null,
        imageUrl: null,
        error: error instanceof Error ? error.message : 'No se pudo cargar la vista previa.',
      });
    }
  };

  return (
    <Box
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
