import React, { useState, useMemo } from 'react';
import {
  Card,
  CardContent,
  Box,
  Typography,
  IconButton,
  Tooltip,
  Chip,
  Button,
  useTheme,
  alpha,
  FormControl,
  Select,
  MenuItem,
  SelectChangeEvent,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  List,
  ListItemButton,
  ListItemText,
} from '@mui/material';
import Visibility from '@mui/icons-material/Visibility';
import Edit from '@mui/icons-material/Edit';
import Delete from '@mui/icons-material/Delete';
import ErrorOutline from '@mui/icons-material/ErrorOutline';
import FolderOpen from '@mui/icons-material/FolderOpen';
import AddIcon from '@mui/icons-material/Add';
import Close from '@mui/icons-material/Close';
import Star from '@mui/icons-material/Star';
import StarBorder from '@mui/icons-material/StarBorder';
import { Bookmark } from '../types/bookmark';
import {
  getSortedCategories,
} from '../utils/bookmarkUtils';
import {
  getThumbnailData,
  isDirectVideo,
} from '../utils/media/thumbnailRuleUtils';
import { fetchVideoPageMetadata } from '../utils/media/pageMetadataUtils';
import type { VideoPageMetadata } from '../utils/media/pageMetadataUtils';
import type { ThumbnailRule } from '../utils/media/thumbnailRuleUtils';

import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  addCategoryToBookmark,
  removeCategoryFromBookmark,
  deleteBookmark,
  moveToDeadFolder,
  updateBookmark,
  moveBookmark,
} from '../store/bookmarkSlice';
import WebsitePreview from './WebsitePreview';

interface BookmarkCardProps {
  bookmark: Bookmark;
  thumbnailRules: ThumbnailRule[];
  iframeDomains: string[];
  folderMenuItems: { id: string; title: string; level: number }[];
  bookmarkFolderName: string;
  bookmarkTypes: string[];
  onAddBookmarkType: (type: string) => Promise<void>;
  onDismissDetected?: (id: string) => void;
}

interface VideoMetadata {
  url: string;
  duration: number;
  width: number;
  height: number;
  unavailable?: boolean;
}

interface ExternalEmbedMetadata {
  url: string;
  status: 'loading' | 'loaded' | 'error' | 'permission-required';
  metadata: VideoPageMetadata | null;
  error: string | null;
}

const embedMetadataCache = new Map<string, VideoPageMetadata>();
const EMBED_METADATA_CACHE_LIMIT = 100;

const formatVideoDuration = (duration: number): string => {
  if (!Number.isFinite(duration) || duration < 0) return '';
  const totalSeconds = Math.floor(duration);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const twoDigits = (value: number) => value.toString().padStart(2, '0');

  return hours > 0
    ? `${twoDigits(hours)}:${twoDigits(minutes)}:${twoDigits(seconds)}`
    : `${twoDigits(minutes)}:${twoDigits(seconds)}`;
};

const URL_DISPLAY_LIMIT = 60;
const TITLE_DISPLAY_LIMIT = 40;
const ADD_BOOKMARK_TYPE_OPTION = '__add_bookmark_type__';

const BookmarkCard: React.FC<BookmarkCardProps> = ({
  bookmark,
  thumbnailRules,
  iframeDomains,
  folderMenuItems,
  bookmarkFolderName,
  bookmarkTypes,
  onAddBookmarkType,
  onDismissDetected,
}) => {
  const theme = useTheme();
  const dispatch = useAppDispatch();
  const categories = useAppSelector((state) => state.bookmarks.categories);


  const [showCategoryDialog, setShowCategoryDialog] = useState(false);
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showTypeDialog, setShowTypeDialog] = useState(false);
  const [newBookmarkType, setNewBookmarkType] = useState('');
  const [bookmarkTypeError, setBookmarkTypeError] = useState<string | null>(null);
  const [titleExpanded, setTitleExpanded] = useState(false);
  const [urlExpanded, setUrlExpanded] = useState(false);
  const [editTitle, setEditTitle] = useState(bookmark.title);
  const thumbData = useMemo(
    () => getThumbnailData(bookmark.url, thumbnailRules, iframeDomains),
    [bookmark.url, thumbnailRules, iframeDomains],
  );
  const videoMetadataKey = thumbData.embedUrl ?? '';
  const directVideo = Boolean(thumbData.embedUrl && isDirectVideo(thumbData.embedUrl));
  const [videoMetadata, setVideoMetadata] = useState<VideoMetadata | null>(null);
  const currentVideoMetadata =
    videoMetadata?.url === videoMetadataKey ? videoMetadata : null;
  const [externalEmbedMetadata, setExternalEmbedMetadata] =
    useState<ExternalEmbedMetadata | null>(null);
  const currentExternalEmbedMetadata =
    externalEmbedMetadata?.url === videoMetadataKey
      ? externalEmbedMetadata
      : null;

  const handleToggleViewed = () => {
    // Solo marcar como visto, no hacer toggle
    if (!bookmark.isViewed) {
      dispatch(updateBookmark({ ...bookmark, isViewed: true }));
    }
  };

  const handleDelete = () => {
    dispatch(deleteBookmark(bookmark.id));
  };

  const handleMoveToDead = () => {
    dispatch(moveToDeadFolder(bookmark.id));
  };

  const handleFetchEmbedMetadata = async (requestPermission = false) => {
    if (!thumbData.embedUrl) return;

    const url = new URL(thumbData.embedUrl);
    const cachedMetadata = embedMetadataCache.get(url.href);
    if (cachedMetadata) {
      setExternalEmbedMetadata({
        url: url.href,
        status: 'loaded',
        metadata: cachedMetadata,
        error: null,
      });
      return;
    }

    setExternalEmbedMetadata({
      url: url.href,
      status: 'loading',
      metadata: null,
      error: null,
    });

    try {
      if (
        typeof chrome === 'undefined' ||
        !chrome.runtime?.id ||
        !chrome.permissions?.request
      ) {
        throw new Error('Abre el gestor desde la extensión instalada en Chrome');
      }

      const requestedPermissions = {
        permissions: ['webNavigation'],
        origins: ['https://*/*', 'http://*/*'],
      };
      const permissionGranted = requestPermission
        ? await chrome.permissions.request(requestedPermissions)
        : await chrome.permissions.contains(requestedPermissions);
      if (!permissionGranted) {
        setExternalEmbedMetadata({
          url: url.href,
          status: 'permission-required',
          metadata: null,
          error: null,
        });
        return;
      }

      const tab = await chrome.tabs.getCurrent();
      if (typeof tab?.id !== 'number') {
        throw new Error('No se pudo identificar la pestaña del gestor');
      }

      const normalizePath = (path: string) => path.replace(/\/+$/, '');
      const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
      const embedFrames = (frames ?? [])
        .filter((frame) => {
          try {
            const frameUrl = new URL(frame.url);
            return (
              frameUrl.origin === url.origin &&
              normalizePath(frameUrl.pathname) === normalizePath(url.pathname)
            );
          } catch {
            return false;
          }
        });
      const targetFrameIds = new Set(embedFrames.map((frame) => frame.frameId));
      let foundChildFrame = true;
      while (foundChildFrame) {
        foundChildFrame = false;
        for (const frame of frames ?? []) {
          if (
            targetFrameIds.has(frame.parentFrameId) &&
            !targetFrameIds.has(frame.frameId)
          ) {
            targetFrameIds.add(frame.frameId);
            foundChildFrame = true;
          }
        }
      }
      const frameIds = (frames ?? [])
        .filter((frame) => targetFrameIds.has(frame.frameId) && !frame.errorOccurred)
        .map((frame) => frame.frameId);

      const frameResults = frameIds.length
        ? await chrome.scripting.executeScript({
            target: { tabId: tab.id, frameIds },
            func: async () => {
              const parseDuration = (value: unknown): number | null => {
                if (typeof value === 'number') {
                  return Number.isFinite(value) && value > 0 ? value : null;
                }
                if (typeof value !== 'string') return null;
                const numeric = Number(value);
                if (Number.isFinite(numeric) && numeric > 0) return numeric;
                const iso = value.match(
                  /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i,
                );
                if (!iso) return null;
                return (
                  Number(iso[1] || 0) * 3600 +
                  Number(iso[2] || 0) * 60 +
                  Number(iso[3] || 0)
                );
              };

              const parseDimension = (value: unknown): number | null => {
                const parsed = Number.parseInt(String(value ?? ''), 10);
                return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
              };

              const readMetadata = () => {
                const video = Array.from(document.querySelectorAll('video')).find(
                  (element) => element.readyState >= 1,
                );
                const readMeta = (property: string) =>
                  document.querySelector<HTMLMetaElement>(
                    `meta[property="${property}"], meta[name="${property}"], meta[itemprop="${property}"]`,
                  )?.content ?? null;

                const videoObjects: Record<string, unknown>[] = [];
                const collectVideoObjects = (value: unknown) => {
                  const pending = [value];
                  while (pending.length > 0) {
                    const current = pending.pop();
                    if (Array.isArray(current)) {
                      for (let index = current.length - 1; index >= 0; index -= 1) {
                        pending.push(current[index]);
                      }
                      continue;
                    }
                    if (!current || typeof current !== 'object') continue;

                    const record = current as Record<string, unknown>;
                    const type = record['@type'];
                    if (
                      (typeof type === 'string' &&
                        type.toLowerCase() === 'videoobject') ||
                      (Array.isArray(type) &&
                        type.some(
                          (item) =>
                            typeof item === 'string' &&
                            item.toLowerCase() === 'videoobject',
                        ))
                    ) {
                      videoObjects.push(record);
                    }
                    const values = Object.values(record);
                    for (let index = values.length - 1; index >= 0; index -= 1) {
                      pending.push(values[index]);
                    }
                  }
                };

                document
                  .querySelectorAll('script[type="application/ld+json"]')
                  .forEach((script) => {
                    try {
                      collectVideoObjects(JSON.parse(script.textContent || ''));
                    } catch {
                      // Ignore malformed structured-data blocks.
                    }
                  });
                const structured = videoObjects[0];
                const structuredThumbnail = structured?.thumbnailUrl;
                const thumbnailUrl =
                  typeof structuredThumbnail === 'string'
                    ? structuredThumbnail
                    : Array.isArray(structuredThumbnail) &&
                        typeof structuredThumbnail[0] === 'string'
                      ? structuredThumbnail[0]
                      : null;
                const duration =
                  video && Number.isFinite(video.duration) && video.duration > 0
                    ? video.duration
                    : parseDuration(
                        readMeta('video:duration') ??
                          readMeta('og:video:duration') ??
                          structured?.duration ??
                          structured?.contentDuration,
                      );
                const width =
                  video?.videoWidth ||
                  parseDimension(
                    readMeta('og:video:width') ?? structured?.width,
                  );
                const height =
                  video?.videoHeight ||
                  parseDimension(
                    readMeta('og:video:height') ?? structured?.height,
                  );
                const rawThumbnail =
                  readMeta('og:image') ??
                  thumbnailUrl ??
                  (typeof structured?.thumbnailUrl === 'object' &&
                  structured.thumbnailUrl !== null &&
                  'url' in structured.thumbnailUrl
                    ? String(structured.thumbnailUrl.url)
                    : null);

                if (duration === null && width === null && height === null) {
                  return null;
                }

                return {
                  title:
                    readMeta('og:title') ??
                    (typeof structured?.name === 'string'
                      ? structured.name
                      : document.title || null),
                  duration,
                  thumbnail: rawThumbnail
                    ? new URL(rawThumbnail, location.href).href
                    : null,
                  width,
                  height,
                };
              };

              const deadline = Date.now() + 5000;
              let metadata = readMetadata();
              while (!metadata && Date.now() < deadline) {
                await new Promise<void>((resolve) =>
                  window.setTimeout(resolve, 250),
                );
                metadata = readMetadata();
              }
              return metadata;
            },
          })
        : [];

      const frameMetadata = frameResults
        .map(({ result }) => result)
        .find(
          (metadata) =>
            metadata &&
            (metadata.duration !== null ||
              metadata.width !== null ||
              metadata.height !== null),
        );
      const metadata = frameMetadata ?? await fetchVideoPageMetadata(url.href);
      if (embedMetadataCache.size >= EMBED_METADATA_CACHE_LIMIT) {
        const oldestKey = embedMetadataCache.keys().next().value;
        if (oldestKey) embedMetadataCache.delete(oldestKey);
      }
      embedMetadataCache.set(url.href, metadata);
      setExternalEmbedMetadata({
        url: url.href,
        status: 'loaded',
        metadata,
        error: null,
      });
    } catch (error) {
      setExternalEmbedMetadata({
        url: url.href,
        status: 'error',
        metadata: null,
        error: error instanceof Error ? error.message : 'Error desconocido',
      });
    }
  };

  const handleAddCategory = (categoryName: string) => {
    dispatch(addCategoryToBookmark({ bookmarkId: bookmark.id, category: categoryName }));
  };

  const handleRemoveCategory = (categoryName: string) => {
    dispatch(removeCategoryFromBookmark({ bookmarkId: bookmark.id, category: categoryName }));
  };

  const handleSaveEdit = () => {
    const updatedBookmark: Bookmark = {
      ...bookmark,
      title: editTitle,
    };
    dispatch(updateBookmark(updatedBookmark));
    setShowEditDialog(false);
  };

  const handleContentTypeChange = (event: SelectChangeEvent<string>) => {
    const contentType = event.target.value;
    if (contentType === ADD_BOOKMARK_TYPE_OPTION) {
      setBookmarkTypeError(null);
      setShowTypeDialog(true);
      return;
    }
    dispatch(updateBookmark({ ...bookmark, contentType }));
  };

  const handleAddBookmarkType = async () => {
    const contentType = newBookmarkType.trim();
    if (!contentType) {
      setBookmarkTypeError('Escribe un tipo antes de guardarlo.');
      return;
    }
    if (
      bookmarkTypes.some(
        (type) => type.toLocaleLowerCase() === contentType.toLocaleLowerCase(),
      )
    ) {
      setBookmarkTypeError('Ese tipo ya existe.');
      return;
    }

    try {
      await onAddBookmarkType(contentType);
      dispatch(updateBookmark({ ...bookmark, contentType }));
      setNewBookmarkType('');
      setShowTypeDialog(false);
    } catch (error) {
      setBookmarkTypeError(
        error instanceof Error ? error.message : 'No se pudo guardar el tipo.',
      );
    }
  };

  const handleRatingChange = (rating: number) => {
    dispatch(
      updateBookmark({
        ...bookmark,
        rating: bookmark.rating === rating ? 0 : rating,
      }),
    );
  };

  const availableCategories = showCategoryDialog
    ? getSortedCategories(categories, bookmark.categories).filter(
        (cat) => !bookmark.categories.includes(cat.name),
      )
    : [];

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return 'Fecha desconocida';
    return date.toLocaleDateString('es-ES', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  return (
    <>
      <Card
        sx={{
          position: 'relative',
          overflow: 'visible',
          opacity: bookmark.isDead ? 0.6 : 1,
          border: bookmark.isDead ? '1px solid #ef4444' : '1px solid #e8e8ef',
          borderRadius: 3,
          transition: 'transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease',
          '&:hover': {
            transform: 'translateY(-3px)',
            borderColor: alpha(theme.palette.primary.main, 0.28),
            boxShadow: '0 14px 34px rgba(24,24,27,0.10)',
          },
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
            minWidth: 0,
            overflow: 'hidden',
            px: 1,
            pt: 1.25,
            pb: 0.5,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 32, flex: '1 1 76px', overflow: 'hidden' }}>
            <Tooltip title={`Cambiar carpeta: ${bookmarkFolderName}`}>
              <Button
                size="small"
                startIcon={
                  <Box sx={{ position: 'relative', display: 'flex', width: 18, height: 18 }}>
                    <FolderOpen sx={{ fontSize: 18 }} />
                    {bookmark.isViewed && (
                      <Visibility
                        sx={{
                          position: 'absolute',
                          right: -5,
                          bottom: -3,
                          fontSize: 10,
                          color: '#4caf50',
                          backgroundColor: 'background.paper',
                          borderRadius: '50%',
                        }}
                      />
                    )}
                  </Box>
                }
                onClick={() => setShowMoveDialog(true)}
                aria-label={`Cambiar la carpeta de ${bookmark.title}. Carpeta actual: ${bookmarkFolderName}`}
                sx={{
                  justifyContent: 'flex-start',
                  minWidth: 0,
                  maxWidth: '100%',
                  px: 0.5,
                  textTransform: 'none',
                  fontSize: '0.8rem',
                  '& .MuiButton-startIcon': { mr: 0.5, flexShrink: 0 },
                }}
              >
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {bookmarkFolderName}
                </Box>
              </Button>
            </Tooltip>
          </Box>

          <Tooltip title="Cambiar tipo">
            <FormControl
              variant="standard"
              size="small"
              sx={{ flex: '0 1 92px', minWidth: 44, maxWidth: 108 }}
            >
              <Select
                value={bookmark.contentType || 'Sin tipo'}
                onChange={handleContentTypeChange}
                inputProps={{ 'aria-label': `Tipo de ${bookmark.title}` }}
                renderValue={(value) => (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                    <Typography
                      component="span"
                      sx={{ fontSize: '0.8rem', lineHeight: 1, fontWeight: 700 }}
                    >
                      T
                    </Typography>
                    <Box
                      component="span"
                      sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {value}
                    </Box>
                  </Box>
                )}
                sx={{
                  maxWidth: '100%',
                  borderRadius: 1,
                  fontSize: '0.75rem',
                  textTransform: 'none',
                  '&:hover': { backgroundColor: alpha(theme.palette.primary.main, 0.04) },
                  '&:before, &:after': { display: 'none' },
                  '& .MuiSelect-icon': { width: 18, right: 0 },
                  '& .MuiSelect-select': {
                    display: 'flex',
                    alignItems: 'center',
                    minWidth: 0,
                    py: 0.5,
                    pl: 0.5,
                    pr: '18px !important',
                  },
                }}
              >
                {bookmarkTypes.map((type) => (
                  <MenuItem key={type} value={type}>{type}</MenuItem>
                ))}
                <MenuItem value={ADD_BOOKMARK_TYPE_OPTION}>
                  <AddIcon fontSize="small" sx={{ mr: 1 }} />
                  Agregar tipo...
                </MenuItem>
              </Select>
            </FormControl>
          </Tooltip>

          <Box
            role="radiogroup"
            aria-label={`Calificación de ${bookmark.title}, ${bookmark.rating} de 4 estrellas`}
            sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}
          >
            {[1, 2, 3, 4].map((rating) => (
              <Tooltip key={rating} title={`${rating} de 4 estrellas`}>
                <IconButton
                  size="small"
                  aria-label={`Calificar ${rating} de 4 estrellas`}
                  aria-pressed={bookmark.rating === rating}
                  onClick={() => handleRatingChange(rating)}
                  sx={{ width: 19, height: 26, p: 0 }}
                >
                  {bookmark.rating >= rating ? (
                    <Star sx={{ fontSize: 17, color: '#f5b400' }} />
                  ) : (
                    <StarBorder sx={{ fontSize: 17, color: 'text.disabled' }} />
                  )}
                </IconButton>
              </Tooltip>
            ))}
          </Box>

          <Typography
            variant="caption"
            color="text.secondary"
            noWrap
            title={formatDate(bookmark.dateAdded)}
            sx={{ flexShrink: 0, fontSize: '0.72rem' }}
          >
            {formatDate(bookmark.dateAdded)}
          </Typography>

          <Tooltip title={bookmark.url}>
            <Box
              sx={{
                width: 24,
                height: 24,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {bookmark.faviconUrl ? (
                <img
                  src={bookmark.faviconUrl}
                  alt="favicon"
                  width={18}
                  height={18}
                  style={{ borderRadius: 2 }}
                  onError={(event) => {
                    (event.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              ) : (
                <FolderOpen sx={{ fontSize: 16, color: theme.palette.text.disabled }} />
              )}
            </Box>
          </Tooltip>
        </Box>

        <CardContent sx={{ pt: 1, px: 2, pb: 2 }}>
          {/* Title */}
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5, mb: 1 }}>
            <Typography
              variant="subtitle1"
              sx={{
                fontWeight: 600,
                lineHeight: 1.3,
                flex: 1,
                minWidth: 0,
                whiteSpace: titleExpanded ? 'normal' : 'nowrap',
                overflow: titleExpanded ? 'visible' : 'hidden',
                textOverflow: titleExpanded ? 'clip' : 'ellipsis',
                overflowWrap: titleExpanded ? 'anywhere' : 'normal',
              }}
              title={bookmark.title}
            >
              {bookmark.title}
            </Typography>
            {bookmark.title.length > TITLE_DISPLAY_LIMIT && (
              <Button
                size="small"
                aria-label={titleExpanded ? 'Ocultar título completo' : 'Mostrar título completo'}
                onClick={() => setTitleExpanded((expanded) => !expanded)}
                sx={{ minWidth: 28, p: 0, lineHeight: 1.2, flexShrink: 0 }}
              >
                {titleExpanded ? 'menos' : '...'}
              </Button>
            )}
            {onDismissDetected && (
              <Button
                size="small"
                startIcon={<Close />}
                onClick={() => onDismissDetected(bookmark.id)}
                sx={{ flexShrink: 0, minWidth: 'auto', px: 0.75 }}
              >
                Ocultar
              </Button>
            )}
          </Box>

          {/* URL with expand/collapse - clic abre en nueva pestaña */}
          <Box sx={{ mb: 1.5 }}>
            <Tooltip title="Clic para abrir en nueva pestaña">
              <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
                <Typography
                  variant="caption"
                  color="primary"
                  onClick={() => {
                    chrome.tabs.create({ url: bookmark.url });
                    if (!bookmark.isViewed) {
                      handleToggleViewed();
                    }
                  }}
                  sx={{
                    cursor: 'pointer',
                    wordBreak: 'break-all',
                    flex: 1,
                    minWidth: 0,
                    '&:hover': {
                      textDecoration: 'underline',
                    },
                  }}
                >
                  {urlExpanded || bookmark.url.length <= URL_DISPLAY_LIMIT
                    ? bookmark.url
                    : bookmark.url.slice(0, URL_DISPLAY_LIMIT)}
                </Typography>
                {bookmark.url.length > URL_DISPLAY_LIMIT && (
                  <Button
                    size="small"
                    aria-label={urlExpanded ? 'Ocultar URL completa' : 'Mostrar URL completa'}
                    onClick={() => setUrlExpanded((expanded) => !expanded)}
                    sx={{ minWidth: 28, p: 0, lineHeight: 1.2, flexShrink: 0 }}
                  >
                    {urlExpanded ? 'menos' : '...'}
                  </Button>
                )}
              </Box>
            </Tooltip>
          </Box>

          {/* Miniatura o Embed */}
          {thumbData.type === 'embed' && thumbData.embedUrl && (
            <Box sx={{ mb: 1.5 }}>
              <Box
                sx={{
                  position: 'relative',
                  width: '100%',
                  paddingBottom: '56.25%',
                  borderRadius: 1,
                  overflow: 'hidden',
                  backgroundColor: '#000',
                }}
              >
                {directVideo ? (
                  <video
                    preload="metadata"
                    src={thumbData.embedUrl}
                    controls
                    onLoadedMetadata={(event) => {
                      const video = event.currentTarget;
                      setVideoMetadata({
                        url: videoMetadataKey,
                        duration: video.duration,
                        width: video.videoWidth,
                        height: video.videoHeight,
                      });
                    }}
                    onError={() => {
                      setVideoMetadata({
                        url: videoMetadataKey,
                        duration: 0,
                        width: 0,
                        height: 0,
                        unavailable: true,
                      });
                    }}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: '100%',
                    }}
                  />
                ) : thumbData.iframeAllowed ? (
                  <iframe
                    loading="lazy"
                    src={thumbData.embedUrl}
                    onLoad={() => {
                      void handleFetchEmbedMetadata();
                    }}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: '100%',
                      border: 'none',
                    }}
                    allowFullScreen
                    allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  />
                ) : (
                  <WebsitePreview
                    url={bookmark.url}
                    title={bookmark.title}
                    faviconUrl={bookmark.faviconUrl}
                    onOpen={handleToggleViewed}
                  />
                )}
              </Box>
              <Box sx={{ mt: 0.5 }}>
                {directVideo ? (
                  <Typography variant="caption" color="text.secondary">
                    {currentVideoMetadata
                      ? currentVideoMetadata.unavailable
                        ? 'No se pudieron leer los metadatos de este video'
                        : [
                            formatVideoDuration(currentVideoMetadata.duration),
                            currentVideoMetadata.width > 0 && currentVideoMetadata.height > 0
                              ? `${currentVideoMetadata.width}x${currentVideoMetadata.height} (${currentVideoMetadata.height}p)`
                              : '',
                          ].filter(Boolean).join(' · ') || 'Metadatos no disponibles'
                      : 'Los metadatos se cargarán al reproducir'}
                  </Typography>
                ) : currentExternalEmbedMetadata?.status === 'loading' ? (
                  <Typography variant="caption" color="text.secondary">
                    Leyendo duración y calidad...
                  </Typography>
                ) : currentExternalEmbedMetadata?.status === 'permission-required' ? (
                  <Button
                    size="small"
                    onClick={() => handleFetchEmbedMetadata(true)}
                  >
                    Autorizar acceso para obtener datos
                  </Button>
                ) : currentExternalEmbedMetadata?.status === 'error' ? (
                  <Box>
                    <Typography variant="caption" color="error" display="block">
                      {currentExternalEmbedMetadata.error}
                    </Typography>
                    <Button
                      size="small"
                      onClick={() => handleFetchEmbedMetadata(true)}
                    >
                      Reintentar
                    </Button>
                  </Box>
                ) : currentExternalEmbedMetadata?.metadata ? (
                  <Typography variant="caption" color="text.secondary">
                    {[
                      currentExternalEmbedMetadata.metadata.duration !== null
                        ? formatVideoDuration(currentExternalEmbedMetadata.metadata.duration)
                        : '',
                      currentExternalEmbedMetadata.metadata.width !== null &&
                      currentExternalEmbedMetadata.metadata.height !== null
                        ? `${currentExternalEmbedMetadata.metadata.width}x${currentExternalEmbedMetadata.metadata.height} (${currentExternalEmbedMetadata.metadata.height}p)`
                        : '',
                    ].filter(Boolean).join(' · ') || 'El embed no publica duración ni calidad'}
                  </Typography>
                ) : (
                  <Typography variant="caption" color="text.secondary">
                    Esperando a que cargue el reproductor...
                  </Typography>
                )}
              </Box>
            </Box>
          )}
          {/* Imagen thumbnail (ej: pornmedium) */}
          {thumbData.type === 'image' && thumbData.imageUrl && (
            <Box sx={{ mb: 1.5 }}>
              <Box
                component="a"
                href={bookmark.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleToggleViewed}
                sx={{
                  position: 'relative',
                  width: '100%',
                  paddingBottom: '56.25%',
                  borderRadius: 1,
                  overflow: 'hidden',
                  cursor: 'pointer',
                  display: 'block',
                  textDecoration: 'none',
                  backgroundColor: '#000',
                  '&:hover .img-overlay': { opacity: 1 },
                }}
              >
                <img
                  loading="lazy"
                  src={thumbData.imageUrl}
                  alt={bookmark.title}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    objectPosition: 'center center',
                  }}
                  onError={(e) => {
                    (e.target as HTMLImageElement).parentElement!.style.display = 'none';
                  }}
                />
                <Box
                  className="img-overlay"
                  sx={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: 'rgba(0,0,0,0.3)',
                    opacity: 0,
                    transition: 'opacity 0.2s ease',
                  }}
                >
                  <Typography sx={{ color: 'white', fontSize: 12, fontWeight: 600 }}>
                    Clic para abrir
                  </Typography>
                </Box>
              </Box>
            </Box>
          )}
          {thumbData.type === 'page' && (
            <Box sx={{ mb: 1.5 }}>
              <WebsitePreview
                url={bookmark.url}
                title={bookmark.title}
                faviconUrl={bookmark.faviconUrl}
                onOpen={handleToggleViewed}
              />
            </Box>
          )}
          {/* Fila: Tipo + Categorías + Agregar */}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, alignItems: 'center', mb: 1 }}>
            <Chip
              label={bookmark.favoriteType === 'auto' ? '⚡ Auto' : '✋ Manual'}
              size="small"
              sx={{
                fontSize: '0.65rem',
                height: 22,
                backgroundColor: bookmark.favoriteType === 'auto'
                  ? alpha(theme.palette.info.main, 0.1)
                  : alpha(theme.palette.success.main, 0.1),
                color: bookmark.favoriteType === 'auto'
                  ? theme.palette.info.main
                  : theme.palette.success.main,
                border: `1px solid ${
                  bookmark.favoriteType === 'auto'
                    ? theme.palette.info.main
                    : theme.palette.success.main
                }`,
              }}
            />
            {bookmark.categories.map((cat) => {
              const category = categories.find((c) => c.name === cat);
              return (
                <Chip
                  key={cat}
                  label={cat}
                  size="small"
                  onDelete={() => handleRemoveCategory(cat)}
                  sx={{
                    backgroundColor: category?.color || theme.palette.grey[300],
                    color: 'white',
                    fontWeight: 500,
                    fontSize: '0.65rem',
                    height: 22,
                    '&:hover': {
                      backgroundColor: alpha(category?.color || theme.palette.grey[300], 0.8),
                    },
                  }}
                />
              );
            })}
            <Tooltip title="Agregar categoría">
              <Chip
                icon={<AddIcon />}
                label="+"
                size="small"
                variant="outlined"
                onClick={() => setShowCategoryDialog(true)}
                sx={{
                  fontSize: '0.65rem',
                  height: 22,
                  '&:hover': {
                    backgroundColor: alpha(theme.palette.primary.main, 0.1),
                  },
                }}
              />
            </Tooltip>
          </Box>

          {/* Action buttons */}
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            <Button
              size="small"
              startIcon={<Edit />}
              onClick={() => setShowEditDialog(true)}
              sx={{ fontSize: '0.7rem', px: 1, py: 0.5 }}
              variant="outlined"
            >
              Editar
            </Button>
            <Button
              size="small"
              startIcon={<Delete />}
              onClick={handleDelete}
              sx={{ fontSize: '0.7rem', px: 1, py: 0.5 }}
              variant="outlined"
              color="error"
            >
              Eliminar
            </Button>
            <Button
              size="small"
              startIcon={<ErrorOutline />}
              onClick={handleMoveToDead}
              disabled={bookmark.isDead}
              sx={{
                fontSize: '0.7rem',
                px: 1,
                py: 0.5,
                color: '#f44336',
                borderColor: '#f44336',
                '&:hover': {
                  borderColor: '#d32f2f',
                  backgroundColor: 'rgba(244, 67, 54, 0.1)',
                },
              }}
              variant="outlined"
            >
              Caído
            </Button>
          </Box>
        </CardContent>
      </Card>

      {/* Category Dialog */}
      <Dialog
        open={showCategoryDialog}
        onClose={() => setShowCategoryDialog(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="h6">Agregar Categoría</Typography>
            <IconButton onClick={() => setShowCategoryDialog(false)} size="small">
              <Close />
            </IconButton>
          </Box>
        </DialogTitle>
        <DialogContent>
          <List>
            {availableCategories.map((category) => (
              <ListItemButton
                key={category.id}
                onClick={() => {
                  handleAddCategory(category.name);
                  setShowCategoryDialog(false);
                }}
                sx={{ borderRadius: 1, mb: 0.5 }}
              >
                <Box
                  sx={{
                    width: 12,
                    height: 12,
                    borderRadius: '50%',
                    backgroundColor: category.color,
                    mr: 1.5,
                  }}
                />
                <ListItemText primary={category.name} />
              </ListItemButton>
            ))}
            {availableCategories.length === 0 && (
              <Typography color="text.secondary" align="center" sx={{ py: 2 }}>
                Todas las categorías ya han sido agregadas
              </Typography>
            )}
          </List>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showTypeDialog}
        onClose={() => setShowTypeDialog(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Agregar tipo</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            margin="dense"
            label="Nombre del tipo"
            value={newBookmarkType}
            onChange={(event) => {
              setNewBookmarkType(event.target.value);
              setBookmarkTypeError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleAddBookmarkType();
              }
            }}
            error={Boolean(bookmarkTypeError)}
            helperText={bookmarkTypeError}
          />
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setShowTypeDialog(false);
              setNewBookmarkType('');
              setBookmarkTypeError(null);
            }}
          >
            Cancelar
          </Button>
          <Button variant="contained" onClick={() => void handleAddBookmarkType()}>
            Guardar
          </Button>
        </DialogActions>
      </Dialog>

      {/* Move Dialog */}
      <Dialog
        open={showMoveDialog}
        onClose={() => setShowMoveDialog(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="h6">Mover a carpeta</Typography>
            <IconButton onClick={() => setShowMoveDialog(false)} size="small">
              <Close />
            </IconButton>
          </Box>
        </DialogTitle>
        <DialogContent>
          <List disablePadding>
            {showMoveDialog && folderMenuItems.map((folder) => (
              <ListItemButton
                key={folder.id}
                disabled={folder.id === bookmark.folderId}
                onClick={() => {
                  dispatch(moveBookmark({ bookmarkId: bookmark.id, folderId: folder.id }));
                  setShowMoveDialog(false);
                }}
                sx={{ borderRadius: 1, pl: 2 + folder.level * 2 }}
              >
                <FolderOpen sx={{ mr: 1.5, fontSize: 18, color: theme.palette.primary.main }} />
                <ListItemText
                  primary={
                    folder.id === bookmark.folderId
                      ? `${folder.title} (actual)`
                      : folder.title
                  }
                />
              </ListItemButton>
            ))}
          </List>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowMoveDialog(false)}>Cerrar</Button>
        </DialogActions>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog
        open={showEditDialog}
        onClose={() => setShowEditDialog(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="h6">Editar Favorito</Typography>
            <IconButton onClick={() => setShowEditDialog(false)} size="small">
              <Close />
            </IconButton>
          </Box>
        </DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            <TextField
              label="Título"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              fullWidth
              variant="outlined"
              size="small"
            />
            <TextField
              label="URL"
              value={bookmark.url}
              fullWidth
              variant="outlined"
              size="small"
              InputProps={{ readOnly: true }}
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowEditDialog(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleSaveEdit}>
            Guardar
          </Button>
        </DialogActions>
      </Dialog>

    </>
  );
};

export default React.memo(BookmarkCard);
