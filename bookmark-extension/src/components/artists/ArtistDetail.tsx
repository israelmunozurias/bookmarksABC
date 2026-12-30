import { useMemo, useState } from 'react';
import { Alert, Button, Dialog, DialogContent, DialogTitle, IconButton, TextField } from '@mui/material';
import CloseRounded from '@mui/icons-material/CloseRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import {
  artistGroup, artistId, findArtistPosts, groupInfo, groupSettings, officialSites, updateArtist, type Artist,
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
  const { source, controls: { catalog, saving, save }, failure: error, select } = cards.directory;
  const group = artistGroup(artist);
  const { fields, domains } = groupSettings(catalog, group);
  const sites = useMemo(() => officialSites(artist, source.profiles, domains), [artist, source.profiles, domains]);
  const [name, setName] = useState(artist.name);
  const [traits, setTraits] = useState(artist.traits);
  const [savedProfile, setSavedProfile] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const primary = sites[0];
  const posts = useMemo(() => sortByDate(artist.posts.map(ref => source.other.get(ref.id)!), 'date-desc'),
    [artist.posts, source.other]);
  const changed = name.trim() !== artist.name ||
    fields.some(key => (traits[key] || '').trim() !== (artist.traits[key] || ''));

  async function saveProfile() {
    const values = Object.fromEntries(fields.map(key => [key, (traits[key] || '').trim()]));
    if (!values.Sexo) values.Sexo = groupInfo[group].sex;
    const updated = { ...artist, name: name.trim(), traits: values };
    if (await save(() => updateArtist(catalog, updated))) {
      setTraits(values);
      setName(updated.name);
      setSavedProfile(true);
      select(artistId(updated.name, group));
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
              {fields.map(key => (
                <TextField key={key} label={key} size="small" value={traits[key] || ''} disabled={saving}
                  type={key === 'Años' ? 'number' : 'text'} inputProps={key === 'Años' ? { min: 0, step: 1 } : undefined}
                  onChange={event => setTraits({ ...traits, [key]: event.target.value })} />
              ))}
            </div>
            <Button type="submit" variant="outlined" disabled={saving || !changed}>
              {savedProfile && !changed ? 'Cambios guardados' : 'Guardar cambios'}
            </Button>
          </form>
        </div>
        {sites.length > 1 && <ArtistGrid title="Otras webs oficiales" items={sites.slice(1)} size={pageSize} render={site => (
          <BookmarkCard key={site.id} bookmark={site} cards={cards} />
        )} />}
        <div className="artist-row artist-search">
          <Button variant="contained" startIcon={<SearchRounded />} onClick={search}
            disabled={saving || artistId(name, group) !== artist.id}>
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
