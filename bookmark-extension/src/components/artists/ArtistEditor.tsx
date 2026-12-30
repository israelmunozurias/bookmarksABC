import { useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  MenuItem, TextField, Typography,
} from '@mui/material';
import { useAppDispatch } from '../../store/hooks';
import { reclassifyArtistSites } from '../../store/bookmarkSlice';
import type { Bookmark } from '../../types/bookmark';
import { artistGroup, artistId, updateArtist } from '../../utils/artists';
import type { CardOptions } from '../BookmarkCard';

export type ArtistAction =
  | { kind: 'rename'; id: string; site?: Bookmark }
  | { kind: 'exclude'; id?: string; site: Bookmark };

interface Props {
  action: ArtistAction;
  cards: CardOptions;
  close: () => void;
}

export function ArtistEditor({ action, cards, close }: Props) {
  const dispatch = useAppDispatch();
  const { directory, bookmarkTypes } = cards;
  const { controls: { catalog, saving, save }, failure } = directory;
  const { site } = action;
  const artist = action.id ? catalog.artists.get(action.id) : undefined;
  const [exclude, setExclude] = useState(action.kind === 'exclude');
  const [name, setName] = useState(artist?.name ?? '');
  const [allSites, setAllSites] = useState(!site);
  const types = bookmarkTypes.filter(type => type !== 'Art');
  const [contentType, setContentType] = useState(site && types.includes(site.contentType) ? site.contentType : 'Sin tipo');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const key = artist ? artistId(name, artistGroup(artist)) : '';
  const duplicate = key !== artist?.id && catalog.artists.has(key);
  const sites = allSites ? artist?.sites ?? [] : site ? [site] : [];
  const busy = saving || pending;
  const disabled = busy || (exclude ? !sites.length : !key || duplicate || name.trim() === artist?.name);

  async function submit() {
    if (disabled) return;
    if (!exclude) {
      if (artist && await save(() => updateArtist(catalog, { ...artist, name: name.trim() }))) close();
      return;
    }
    setPending(true);
    try {
      await dispatch(reclassifyArtistSites({ sites, contentType })).unwrap();
      if (artist && directory.active?.id === artist.id && sites.length === artist.sites.length) {
        directory.select(null);
      }
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPending(false);
    }
  }

  return (
    <Dialog open maxWidth="xs" fullWidth onClose={busy ? undefined : close} aria-labelledby="artist-editor-title">
      <DialogTitle id="artist-editor-title">{exclude ? 'No es un artista' : 'Editar nombre del artista'}</DialogTitle>
      <form onSubmit={event => { event.preventDefault(); void submit(); }}>
        <DialogContent dividers>
          {(error || failure) && <Alert severity="error" sx={{ mb: 2 }}>{error || failure}</Alert>}
          {exclude ? (
            <>
              <Typography sx={{ overflowWrap: 'anywhere', fontWeight: 600 }}>{artist?.name || site?.title}</Typography>
              {site && <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{site.url}</Typography>}
              {!site && artist && <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                {artist.sites.length === 1 ? artist.sites[0].url : `El cambio se aplicará a los ${artist.sites.length} favoritos de esta ficha.`}
              </Typography>}
              {site && artist && artist.sites.length > 1 && (
                <FormControlLabel control={<Checkbox checked={allSites} disabled={busy}
                  onChange={event => setAllSites(event.target.checked)} />}
                  label={`Aplicar a los ${artist.sites.length} favoritos de esta ficha`} />
              )}
              <TextField select fullWidth size="small" margin="normal" label="Nuevo tipo de favorito"
                value={contentType} disabled={busy} onChange={event => setContentType(event.target.value)}>
                {types.map(type => <MenuItem key={type} value={type}>{type}</MenuItem>)}
              </TextField>
              <Typography variant="body2" color="text.secondary">
                {artist && sites.length === artist.sites.length
                  ? 'La ficha dejará de aparecer y sus posts perderán el enlace a este artista. '
                  : 'Este favorito dejará de tratarse como perfil. '}
                {sites.length === 1 ? 'El favorito seguirá en su carpeta.' : 'Los favoritos seguirán en sus carpetas.'}
                {' '}Puedes volver a elegir Art en Biblioteca.
              </Typography>
            </>
          ) : (
            <>
              <TextField size="small" fullWidth margin="dense" label="Nombre del artista" value={name} autoFocus
                disabled={busy} onChange={event => setName(event.target.value)} error={duplicate}
                helperText={duplicate ? 'Ya existe un artista con ese nombre en este grupo.'
                  : 'El cambio se aplica a toda la ficha y a sus posts. Los títulos en Chrome se conservan.'} />
              <Button size="small" onClick={() => setExclude(true)} disabled={busy}>No es un artista</Button>
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={busy}>Cancelar</Button>
          <Button type="submit" variant="contained" disabled={disabled}>
            {exclude ? 'Cambiar tipo' : 'Guardar nombre'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
