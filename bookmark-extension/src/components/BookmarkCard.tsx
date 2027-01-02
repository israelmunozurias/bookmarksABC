import { memo, useCallback, useId, useState, type ReactNode } from 'react';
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
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import PersonAddAltRounded from '@mui/icons-material/PersonAddAltRounded';
import PersonOffOutlined from '@mui/icons-material/PersonOffOutlined';
import LabelOutlined from '@mui/icons-material/LabelOutlined';
import DriveFileMoveOutlined from '@mui/icons-material/DriveFileMoveOutlined';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { moveBookmark, removeCategoryFromBookmark, moveToDeadFolder, updateBookmark } from '../store/bookmarkSlice';
import type { Bookmark } from '../types/bookmark';
import type { useArtistCatalog } from '../hooks/useArtistCatalog';
import { artistGroup, artistGroups, canAssignPost, groupInfo, type Artist, type ArtistGroup } from '../utils/artists';
import { bookmarkType } from '../utils/library';
import { pendingDestination } from '../utils/pendingFolder';
import type { ThumbnailRule } from '../utils/media/thumbnailRuleUtils';
import { BookmarkDialog, type DialogKind } from './BookmarkDialog';
import BookmarkMedia from './BookmarkMedia';
import { ProfileActions } from './artists/ProfileActions';
import { ArtistEditor, type ArtistAction } from './artists/ArtistEditor';

export interface CardOptions {
  thumbnailRules: ThumbnailRule[];
  folderMenuItems: { id: string; title: string; level: number }[];
  folderNames: Map<string, string>;
  bookmarkTypes: string[];
  onAddBookmarkType: (type: string) => Promise<void>;
  directory: ReturnType<typeof useArtistCatalog>;
  onAddArtist: (item: Bookmark) => void;
}

interface BookmarkCardProps {
  bookmark: Bookmark;
  cards: CardOptions;
  summary?: { artist: Artist; sites: Bookmark[] };
  showMoveToPending?: boolean;
  children?: ReactNode;
  onPick?: () => void;
  onDismissDetected?: (id: string) => void;
}

interface FrameProps {
  media: ReactNode;
  children: ReactNode;
  className?: string;
  dead?: boolean;
}

export function CardFrame({ media, children, className = '', dead }: FrameProps) {
  return (
    <article className={`bookmark-card ${className}`} data-dead={dead}>
      <div className="bookmark-media">{media}</div>
      <div className="bookmark-body">{children}</div>
    </article>
  );
}

function ArtistLinks({ artists, profileGroups, edit }: {
  artists: Artist[]; profileGroups: ReadonlyMap<string, ArtistGroup>; edit?: (item: Artist) => void;
}) {
  return artistGroups.map(group => {
    const related = artists.filter(artist => artistGroup(artist, profileGroups) === group);
    return related.length ? (
      <div key={group} className="bookmark-artist-row">
        <span>{groupInfo[group].label}</span>
        {related.map(item => (
          <div className="bookmark-artist-link" key={item.id}>
            <a href={`#artista/${encodeURIComponent(item.id)}`} aria-haspopup="dialog"
              title={`Ver ficha de ${item.name}`}>{item.name}</a>
            {edit && <Tooltip title="Editar nombre del artista">
              <IconButton size="small" aria-label={`Editar nombre de ${item.name}`} aria-haspopup="dialog"
                onClick={() => edit(item)}><EditOutlined /></IconButton>
            </Tooltip>}
          </div>
        ))}
      </div>
    ) : null;
  });
}

const formatDate = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric', month: 'short', year: 'numeric',
});
const ADD_TYPE = '__add_bookmark_type__';

function BookmarkCard({ bookmark, cards, onDismissDetected, summary, showMoveToPending, children, onPick }: BookmarkCardProps) {
  const { directory, thumbnailRules, folderMenuItems, bookmarkTypes, onAddBookmarkType } = cards;
  const { index, source, controls, select } = directory;
  const bookmarkFolderName = cards.folderNames.get(bookmark.folderId) || bookmark.folderName || 'Sin carpeta';
  const group = source.profileGroups.get(bookmark.id);
  const official = index.official.get(bookmark.id);
  const artist = summary?.artist;
  const profile = artist ?? official?.artist;
  const picking = !!onPick;
  const showDetail = onPick ?? (profile && profile.id !== directory.active?.id ? () => select(profile.id) : undefined);
  const relatedArtists = !group ? index.owners.get(bookmark.url)
    : official && !summary && !directory.active ? [official.artist] : undefined;
  const onAddArtist = directory.ready && directory.available && canAssignPost(bookmark, source)
    ? cards.onAddArtist : undefined;
  const dispatch = useAppDispatch();
  const ratingId = useId();
  const categories = useAppSelector(state => state.bookmarks.categories);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [artistAction, setArtistAction] = useState<ArtistAction | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [movingToPending, setMovingToPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { url, id, rating, isDead, isViewed } = bookmark;
  const title = artist?.name ?? bookmark.title;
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

  function renameArtist(item: Artist) {
    setMenu(null);
    setArtistAction({ kind: 'rename', id: item.id });
  }

  async function moveToPending() {
    setMovingToPending(true);
    setError(null);
    try {
      const folder = await pendingDestination(bookmark);
      await dispatch(moveBookmark({ bookmarkId: bookmark.id, folderId: folder.id })).unwrap();
    } catch (err) {
      reportError(err);
    } finally {
      setMovingToPending(false);
    }
  }

  return (
    <CardFrame className={group ? 'artist-card' : ''} dead={isDead || Boolean(onDismissDetected)} media={
      <BookmarkMedia url={url} title={title} faviconUrl={bookmark.faviconUrl}
        rules={thumbnailRules} onOpen={markViewed} imageOnly={!!group} onDetails={showDetail}
        actionLabel={picking ? `Seleccionar a ${title}` : undefined} />
    }>
      <div className="bookmark-title">
        <button className={expanded ? 'expanded' : 'ellipsis'} onClick={showDetail ?? openBookmark} title={title}>
          {title}
        </button>
        {onDismissDetected && (
          <Button size="small" startIcon={<CloseRounded />} onClick={() => onDismissDetected(id)}>Ocultar</Button>
        )}
        {!picking && artist && (
          <IconButton size="small" aria-label={`Abrir ficha de ${title}`} onClick={showDetail}>
            <ChevronRightRounded />
          </IconButton>
        )}
        {!picking && (
          <IconButton size="small" aria-label={`Opciones de ${title}`} aria-haspopup="menu" aria-expanded={!!menu}
            onClick={event => setMenu(event.currentTarget)}><MoreHorizRounded /></IconButton>
        )}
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
      {(!!relatedArtists?.length || onAddArtist) && (
        <div className="bookmark-artists">
          {!!relatedArtists?.length && <ArtistLinks artists={relatedArtists} profileGroups={source.profileGroups}
            edit={directory.active ? undefined : renameArtist} />}
          {onAddArtist && (
            <Button size="small" startIcon={<PersonAddAltRounded />} aria-haspopup="dialog"
              onClick={() => onAddArtist(bookmark)}>Agregar artista</Button>
          )}
        </div>
      )}
      <div className="bookmark-tags">
        {group ? (
          <>
            <span className="tag-source artist-type">{bookmarkType(bookmark, source.profiles)}</span>
            <span className="tag-source">{groupInfo[group].sex}</span>
          </>
        ) : (
          <Select variant="standard" disableUnderline value={bookmarkType(bookmark, source.profiles)}
            inputProps={{ 'aria-label': `Tipo de ${title}` }}
            onChange={event => event.target.value === ADD_TYPE
              ? setDialog('type') : update({ contentType: event.target.value })}>
            {bookmarkTypes.map(type => <MenuItem value={type} key={type}>{type}</MenuItem>)}
            <MenuItem value={ADD_TYPE}><AddRounded fontSize="small" />Agregar tipo</MenuItem>
          </Select>
        )}
        <span className="tag-source">{summary
          ? (summary.sites.length === 1 ? '1 Oficial' : `${summary.sites.length} Oficiales`)
          : bookmark.favoriteType === 'auto' ? 'Auto' : 'Manual'}</span>
        {artist && <span className="tag-source">{summary
          ? (artist.posts.length === 1 ? '1 Video' : `${artist.posts.length} Videos`)
          : (artist.posts.length === 1 ? '1 post' : `${artist.posts.length} posts`)}</span>}
        {!picking && bookmark.categories.map(name => {
          const color = categories.find(item => item.name === name)?.color;
          return (
            <Chip key={name} size="small" label={name} style={{ borderLeft: '3px solid ' + (color || '#abb3c6') }}
              onDelete={() => void dispatch(removeCategoryFromBookmark({ bookmarkId: id, category: name }))
                .unwrap().catch(reportError)} />
          );
        })}
        {!picking && <Tooltip title="Agregar categoría">
          <IconButton size="small" aria-label="Agregar categoría" onClick={() => setDialog('category')}>
            <AddRounded />
          </IconButton>
        </Tooltip>}
      </div>
      {summary && !picking && <Button size="small" variant="outlined" startIcon={<DriveFileMoveOutlined />}
        sx={{ alignSelf: 'flex-start', mb: 1 }} disabled={movingToPending || controls.saving}
        onClick={() => void moveToPending()}>
        {movingToPending ? 'Moviendo…' : 'Mover principal a pending 2'}
      </Button>}
      {showMoveToPending && !picking && <Button size="small" variant="outlined" startIcon={<DriveFileMoveOutlined />}
        sx={{ alignSelf: 'flex-start', mb: 1 }} disabled={movingToPending || controls.saving}
        title="Mover este favorito a Barra de favoritos/pending 2"
        onClick={() => void moveToPending()}>
        {movingToPending ? 'Moviendo…' : 'Mover a pending 2'}
      </Button>}
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {!picking && <div className="bookmark-meta">
        <button className="folder-link" onClick={() => setDialog('move')} title={`Mover de ${bookmarkFolderName}`}>
          <FolderOpenRounded /><span className="ellipsis">{bookmarkFolderName}</span>
        </button>
        {isViewed && <VisibilityOutlined titleAccess="Visto" color="success" />}
        <time>{Number.isFinite(date) ? formatDate.format(date) : 'Sin fecha'}</time>
        <Rating name={`rating-${id}-${ratingId}`} size="small" max={4} value={rating}
          getLabelText={n => `${n} de 4 estrellas para ${title}`}
          onChange={(_, value) => update({ rating: value ?? 0 })} />
      </div>}
      {group && !summary && (official || index.reviewIds.has(id)) && (
        <ProfileActions {...controls} group={group} site={bookmark} {...official} />
      )}
      {children}
      {menu && (
        <Menu open anchorEl={menu} onClose={() => setMenu(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          {profile && !directory.active && <MenuItem onClick={() => renameArtist(profile)}>
            <ListItemIcon><EditOutlined /></ListItemIcon>Editar nombre del artista
          </MenuItem>}
          {profile && <MenuItem disabled={controls.saving} onClick={() => {
            setMenu(null);
            setArtistAction({ kind: 'reject', id: profile.id });
          }}>
            <ListItemIcon><PersonOffOutlined /></ListItemIcon>No es un artista
          </MenuItem>}
          {group && <MenuItem disabled={!directory.ready || controls.saving} onClick={() => {
            setMenu(null);
            setArtistAction({ kind: 'reclassify', id: profile?.id, site: bookmark });
          }}>
            <ListItemIcon><LabelOutlined /></ListItemIcon>Cambiar tipo de favorito
          </MenuItem>}
          {!summary && <MenuItem onClick={() => choose('edit')}><ListItemIcon><EditOutlined /></ListItemIcon>Editar título</MenuItem>}
          {!summary && <MenuItem onClick={() => choose('move')}><ListItemIcon><FolderOpenRounded /></ListItemIcon>Mover a carpeta</MenuItem>}
          {!summary && <MenuItem onClick={() => choose('dead')} disabled={isDead}><ListItemIcon><LinkOffRounded /></ListItemIcon>Mover a Caídos</MenuItem>}
          {!summary && <MenuItem onClick={() => choose('delete')} sx={{ color: 'error.main' }}>
            <ListItemIcon><DeleteOutlineRounded color="error" /></ListItemIcon>Eliminar
          </MenuItem>}
        </Menu>
      )}
      {dialog && <BookmarkDialog kind={dialog} bookmark={bookmark} folderMenuItems={folderMenuItems}
        bookmarkTypes={bookmarkTypes} onAddBookmarkType={onAddBookmarkType} close={() => setDialog(null)} />}
      {artistAction && <ArtistEditor action={artistAction} cards={cards} close={() => setArtistAction(null)} />}
    </CardFrame>
  );
}

export default memo(BookmarkCard);
