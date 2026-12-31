import { useMemo, useState } from 'react';
import { Alert, Button, Dialog, DialogContent, DialogTitle, IconButton, TextField } from '@mui/material';
import CloseRounded from '@mui/icons-material/CloseRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import DriveFileMoveOutlined from '@mui/icons-material/DriveFileMoveOutlined';
import { useAppDispatch } from '../../store/hooks';
import { moveBookmark } from '../../store/bookmarkSlice';
import { pendingDestination } from '../../utils/pendingFolder';
import {
  artistGroup, artistId, findArtistPosts, groupInfo, groupSettings, officialSites, setArtistPrimary, updateArtist, type Artist,
} from '../../utils/artists';
import { sortByDate } from '../../utils/library';
import BookmarkCard, { type CardOptions } from '../BookmarkCard';
import { ArtistGrid } from './ArtistGrid';
import '../../theme/artists.css';

interface DetailProps {
  artist: Artist;
  cards: CardOptions;
  pageSize: number;
}

export default function ArtistDetail({ artist, cards, pageSize }: DetailProps) {
  const dispatch = useAppDispatch();
  const [moving, setMoving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const { source, controls: { catalog, saving, save, saveArtist }, failure: error, select } = cards.directory;
  const group = artistGroup(artist, source.profileGroups);
  const fields = groupSettings(catalog, group).fields.filter(key => key !== 'Sexo');
  const { domains } = catalog;
  const sites = useMemo(() => officialSites(artist, source.profiles, domains), [artist, source.profiles, domains]);
  const [name, setName] = useState(artist.name);
  const [traits, setTraits] = useState(artist.traits);
  const [savedProfile, setSavedProfile] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const primary = sites[0];
  const nextId = artistId(name, group);
  const merge = nextId !== artist.id && catalog.artists.has(nextId);
  const posts = useMemo(() => sortByDate(artist.posts.map(ref => source.other.get(ref.id)!), 'date-desc'),
    [artist.posts, source.other]);
  const changed = name.trim() !== artist.name ||
    fields.some(key => (traits[key] || '').trim() !== (artist.traits[key] || ''));

  async function moveToPending(site: typeof primary) {
    setMoving(true);
    setNotice(null);
    try {
      const folder = await pendingDestination(site);
      await dispatch(moveBookmark({ bookmarkId: site.id, folderId: folder.id })).unwrap();
      setNotice({ ok: true, text: `Se movió ${site.title} a Barra de favoritos/pending 2.` });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setMoving(false);
    }
  }

  async function saveProfile() {
    const values = { ...artist.traits };
    for (const key of fields) values[key] = (traits[key] || '').trim();
    const updated = { ...artist, name: name.trim(), traits: values };
    if (await saveArtist(updated)) {
      setTraits(values);
      setName(updated.name);
      setSavedProfile(true);
    }
  }

  async function search() {
    setSearching(true);
    setSearched(await save(async () => {
      const posts = await findArtistPosts(artist, source);
      return updateArtist(catalog, { ...artist, posts });
    }));
    setSearching(false);
  }

  return (
    <Dialog open fullWidth maxWidth="lg" aria-labelledby="artist-title" onClose={saving ? undefined : () => select(null)}>
      <DialogTitle id="artist-title" className="artist-row">
        {artist.name}
        <IconButton aria-label="Cerrar detalle" disabled={saving} onClick={() => select(null)}><CloseRounded /></IconButton>
      </DialogTitle>
      <DialogContent dividers className="library artist-detail">
        {error && <Alert severity="error">{error}</Alert>}
        <div className="artist-profile">
          <BookmarkCard key={primary.id} bookmark={primary} cards={cards} />
          <form onSubmit={event => { event.preventDefault(); void saveProfile(); }}>
            <h2>Características</h2>
            <div className="artist-inputs">
              <TextField label="Nombre" size="small" value={name} required disabled={saving}
                onChange={event => setName(event.target.value)} />
              <TextField label="Sexo" size="small" value={groupInfo[group].sex} InputProps={{ readOnly: true }}
                helperText={`Según la carpeta ${group}`} />
              {fields.map(key => (
                <TextField key={key} label={key} size="small" value={traits[key] || ''} disabled={saving}
                  type={key === 'Años' ? 'number' : 'text'} inputProps={key === 'Años' ? { min: 0, step: 1 } : undefined}
                  onChange={event => setTraits({ ...traits, [key]: event.target.value })} />
              ))}
            </div>
            {name.trim() !== artist.name && <Alert severity={merge ? 'warning' : 'info'} sx={{ mb: 2 }}>
              {merge && 'Se unirán las fichas. En caso de conflicto se conservarán los datos de la ficha de destino. '}
              Se buscarán más webs y posts con el nuevo nombre.
            </Alert>}
            <Button type="submit" variant="outlined" disabled={saving || !changed || !nextId}>
              {merge ? 'Unir fichas' : savedProfile && !changed ? 'Cambios guardados' : 'Guardar cambios'}
            </Button>
          </form>
        </div>
        {notice && <Alert severity={notice.ok ? 'success' : 'error'} onClose={() => setNotice(null)}>{notice.text}</Alert>}
        {sites.length > 1 && <ArtistGrid title="Otras webs oficiales" items={sites.slice(1)} size={pageSize} render={site => (
          <BookmarkCard key={site.id} bookmark={site} cards={cards}>
            <Button size="small" variant="outlined" disabled={saving || moving} sx={{ mt: 1 }}
              title={`Usar esta web solo para ${artist.name}`}
              onClick={() => void save(() => setArtistPrimary(catalog, artist.id, site.url))}>
              Hacer principal
            </Button>
            <Button size="small" disabled={saving || moving} startIcon={<DriveFileMoveOutlined />}
              title="Mover este favorito a Barra de favoritos/pending 2"
              onClick={() => void moveToPending(site)}>Mover a pending 2</Button>
          </BookmarkCard>
        )} />}
        <div className="artist-row artist-search">
          <Button variant="contained" startIcon={<SearchRounded />} onClick={search}
            disabled={saving || nextId !== artist.id}>
            {searching ? 'Buscando…' : 'Buscar posts'}
          </Button>
          <span role="status">{searched && !searching ? 'Búsqueda terminada. Se guardaron los resultados.'
            : 'Busca el nombre en títulos, URL y categorías de los favoritos que no sean perfiles.'}</span>
        </div>
        <ArtistGrid title="Posts relacionados" size={pageSize} items={posts}
          render={item => <BookmarkCard key={item.id} bookmark={item} cards={cards} />}>
          <p>{searched ? 'No se encontraron favoritos con este nombre.' : 'Todavía no hay posts guardados.'}</p>
        </ArtistGrid>
      </DialogContent>
    </Dialog>
  );
}
