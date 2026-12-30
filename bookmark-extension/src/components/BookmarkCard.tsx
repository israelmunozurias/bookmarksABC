import { memo, useCallback, useState } from 'react';
import {
  Alert, Button, Chip, IconButton, ListItemIcon, Menu, MenuItem, Rating, Select, Tooltip,
} from '@mui/material';
import EditOutlined from '@mui/icons-material/EditOutlined';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import LinkOffRounded from '@mui/icons-material/LinkOffRounded';
import FolderOpenRounded from '@mui/icons-material/FolderOpenRounded';
import AddRounded from '@mui/icons-material/AddRounded';
import CloseRounded from '@mui/icons-material/CloseRounded';
import MoreHorizRounded from '@mui/icons-material/MoreHorizRounded';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { removeCategoryFromBookmark, moveToDeadFolder, updateBookmark } from '../store/bookmarkSlice';
import type { Bookmark } from '../types/bookmark';
import type { ThumbnailRule } from '../utils/media/thumbnailRuleUtils';
import { BookmarkDialog, type DialogKind } from './BookmarkDialog';
import BookmarkMedia from './BookmarkMedia';

interface BookmarkCardProps {
  bookmark: Bookmark;
  thumbnailRules: ThumbnailRule[];
  folderMenuItems: { id: string; title: string; level: number }[];
  bookmarkFolderName: string;
  bookmarkTypes: string[];
  onAddBookmarkType: (type: string) => Promise<void>;
  onDismissDetected?: (id: string) => void;
}

const formatDate = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric', month: 'short', year: 'numeric',
});
const ADD_TYPE = '__add_bookmark_type__';

function BookmarkCard({
  bookmark, thumbnailRules, folderMenuItems, bookmarkFolderName, bookmarkTypes,
  onAddBookmarkType, onDismissDetected,
}: BookmarkCardProps) {
  const dispatch = useAppDispatch();
  const categories = useAppSelector(state => state.bookmarks.categories);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { title, url, id, rating, isDead, isViewed } = bookmark;
  const date = Date.parse(bookmark.dateAdded);
  const reportError = useCallback((error: unknown) =>
    setError(error instanceof Error ? error.message : String(error)), []);
  const markViewed = useCallback(() => {
    if (!bookmark.isViewed) {
      void dispatch(updateBookmark({ ...bookmark, isViewed: true })).unwrap().catch(reportError);
    }
  }, [bookmark, dispatch, reportError]);

  function update(changes: Partial<Bookmark>) {
    void dispatch(updateBookmark({ ...bookmark, ...changes })).unwrap().catch(reportError);
  }

  function openBookmark() {
    void chrome.tabs.create({ url }).then(markViewed).catch(reportError);
  }

  function choose(action: DialogKind | 'dead') {
    setMenu(null);
    if (action === 'dead') void dispatch(moveToDeadFolder(id)).unwrap().catch(reportError);
    else setDialog(action);
  }

  return (
    <article className="bookmark-card" data-dead={isDead || Boolean(onDismissDetected)}>
      <div className="bookmark-media">
        <BookmarkMedia url={url} title={title} faviconUrl={bookmark.faviconUrl}
          rules={thumbnailRules} onOpen={markViewed} />
      </div>
      <div className="bookmark-body">
        <div className="bookmark-title">
          <button className={expanded ? 'expanded' : 'ellipsis'} onClick={openBookmark} title={title}>
            {title}
          </button>
          {onDismissDetected && (
            <Button size="small" startIcon={<CloseRounded />} onClick={() => onDismissDetected(id)}>Ocultar</Button>
          )}
          <IconButton size="small" aria-label={`Opciones de ${title}`} aria-haspopup="menu" aria-expanded={!!menu}
            onClick={event => setMenu(event.currentTarget)}><MoreHorizRounded /></IconButton>
        </div>
        <div className="bookmark-url">
          {bookmark.faviconUrl && <img src={bookmark.faviconUrl} width="15" height="15" loading="lazy" alt=""
            onError={event => { event.currentTarget.hidden = true; }} />}
          <button className={expanded ? 'expanded' : 'ellipsis'} onClick={openBookmark} title={url}>{url}</button>
          <IconButton aria-label={expanded ? 'Contraer detalles' : 'Ver título y URL completos'}
            size="small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <ExpandMoreRounded sx={{ transform: expanded ? 'rotate(180deg)' : undefined }} />
          </IconButton>
        </div>
        <div className="bookmark-tags">
          <Select variant="standard" disableUnderline value={bookmark.contentType || 'Sin tipo'}
            inputProps={{ 'aria-label': `Tipo de ${title}` }}
            onChange={event => event.target.value === ADD_TYPE
              ? setDialog('type') : update({ contentType: event.target.value })}>
            {bookmarkTypes.map(type => <MenuItem value={type} key={type}>{type}</MenuItem>)}
            <MenuItem value={ADD_TYPE}><AddRounded fontSize="small" />Agregar tipo</MenuItem>
          </Select>
          <span className="tag-source">{bookmark.favoriteType === 'auto' ? 'Auto' : 'Manual'}</span>
          {bookmark.categories.map(name => {
            const color = categories.find(item => item.name === name)?.color;
            return (
              <Chip key={name} size="small" label={name} style={{ borderLeft: '3px solid ' + (color || '#abb3c6') }}
                onDelete={() => void dispatch(removeCategoryFromBookmark({ bookmarkId: id, category: name }))
                  .unwrap().catch(reportError)} />
            );
          })}
          <Tooltip title="Agregar categoría">
            <IconButton size="small" aria-label="Agregar categoría" onClick={() => setDialog('category')}>
              <AddRounded />
            </IconButton>
          </Tooltip>
        </div>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        <div className="bookmark-meta">
          <button className="folder-link" onClick={() => setDialog('move')} title={`Mover de ${bookmarkFolderName}`}>
            <FolderOpenRounded /><span className="ellipsis">{bookmarkFolderName}</span>
          </button>
          {isViewed && <VisibilityOutlined titleAccess="Visto" color="success" />}
          <time>{Number.isFinite(date) ? formatDate.format(date) : 'Sin fecha'}</time>
          <Rating name={`rating-${id}`} size="small" max={4} value={rating}
            getLabelText={n => `${n} de 4 estrellas para ${title}`}
            onChange={(_, value) => update({ rating: value ?? 0 })} />
        </div>
      </div>
      {menu && (
        <Menu open anchorEl={menu} onClose={() => setMenu(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          <MenuItem onClick={() => choose('edit')}><ListItemIcon><EditOutlined /></ListItemIcon>Editar título</MenuItem>
          <MenuItem onClick={() => choose('move')}><ListItemIcon><FolderOpenRounded /></ListItemIcon>Mover a carpeta</MenuItem>
          <MenuItem onClick={() => choose('dead')} disabled={isDead}><ListItemIcon><LinkOffRounded /></ListItemIcon>Mover a Caídos</MenuItem>
          <MenuItem onClick={() => choose('delete')} sx={{ color: 'error.main' }}>
            <ListItemIcon><DeleteOutlineRounded color="error" /></ListItemIcon>Eliminar
          </MenuItem>
        </Menu>
      )}
      {dialog && <BookmarkDialog kind={dialog} bookmark={bookmark} folderMenuItems={folderMenuItems}
        bookmarkTypes={bookmarkTypes} onAddBookmarkType={onAddBookmarkType} close={() => setDialog(null)} />}
    </article>
  );
}

export default memo(BookmarkCard);
