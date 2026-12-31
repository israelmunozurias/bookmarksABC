import { useMemo, useState } from 'react';
import {
  Alert, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, TextField,
} from '@mui/material';
import SearchRounded from '@mui/icons-material/SearchRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import AddRounded from '@mui/icons-material/AddRounded';
import type { Bookmark } from '../../types/bookmark';
import { addPostArtists, artistGroup, artistGroups, groupInfo } from '../../utils/artists';
import { directoryRows, emptyFilters, filterDirectory } from '../../utils/artistDirectory';
import BookmarkCard, { type CardOptions } from '../BookmarkCard';
import { ArtistGrid } from './ArtistGrid';
import '../../theme/artists.css';

interface Props {
  post: Bookmark;
  cards: CardOptions;
  pageSize: number;
  close: () => void;
}

export default function ArtistPicker({ post, cards, pageSize, close }: Props) {
  const { source, controls: { catalog, saving, save }, failure: error, index } = cards.directory;
  const assigned = index.owners.get(post.url);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(new Set<string>());
  const rows = useMemo(() => directoryRows(catalog, source.profiles), [catalog, source]);
  const { items } = useMemo(() => filterDirectory(rows, query, emptyFilters, 'name'), [rows, query]);
  const existing = new Set(assigned?.map(artist => artist.id));

  function toggle(id: string) {
    if (saving || existing.has(id)) return;
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function confirm() {
    if (selected.size && await save(() => addPostArtists(catalog, source, post, selected))) close();
  }

  return (
    <Dialog open maxWidth="lg" fullWidth aria-labelledby="picker-title" onClose={saving ? undefined : close}>
      <DialogTitle id="picker-title">
        Agregar artistas
        <span className="picker-post ellipsis" title={post.title}>{post.title}</span>
      </DialogTitle>
      <DialogContent dividers className="library artist-detail artist-picker">
        {error && <Alert severity="error">{error}</Alert>}
        <TextField type="search" size="small" fullWidth autoFocus label="Buscar artista" placeholder="Nombre o URL"
          value={query} onChange={event => setQuery(event.target.value)}
          InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded /></InputAdornment> }} />
        {!!selected.size && <div className="artist-row picker-selected" aria-label="Selección">
          {[...selected].map(id => {
            const artist = catalog.artists.get(id)!;
            return <Chip key={id} label={artist.name + ' · ' + groupInfo[artistGroup(artist, source.profileGroups)].sex} color="primary"
              disabled={saving} onDelete={() => toggle(id)} />;
          })}
        </div>}
        {artistGroups.map(group => {
          const matches = items.filter(row => artistGroup(row.artist, source.profileGroups) === group);
          if (!matches.length) return null;
          return (
            <ArtistGrid key={group + query} title={groupInfo[group].label} items={matches} size={pageSize} render={row => {
              const { id } = row.artist;
              const added = existing.has(id);
              const checked = selected.has(id);
              const choose = () => toggle(id);
              return (
                <BookmarkCard key={id} bookmark={row.sites[0]} cards={cards} summary={row} onPick={choose}>
                  <Button variant={checked ? 'contained' : 'outlined'} aria-pressed={added || checked}
                    disabled={added || saving} startIcon={checked || added ? <CheckRounded /> : <AddRounded />}
                    onClick={choose}>
                    {added ? 'Ya asociado' : checked ? 'Seleccionado' : 'Seleccionar'}
                  </Button>
                </BookmarkCard>
              );
            }} />
          );
        })}
        {!items.length && <p>{rows.length ? 'No hay artistas con ese nombre o URL.' : 'Agrega perfiles en las carpetas art o artH para que aparezcan aquí.'}</p>}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={saving}>Cancelar</Button>
        <Button variant="contained" disabled={saving || !selected.size} onClick={confirm}>
          Agregar ({selected.size})
        </Button>
      </DialogActions>
    </Dialog>
  );
}
