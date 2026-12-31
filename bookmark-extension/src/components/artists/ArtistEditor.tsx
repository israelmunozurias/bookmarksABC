import { useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  MenuItem, TextField, Typography,
} from '@mui/material';
import { useAppDispatch } from '../../store/hooks';
import { reclassifyArtistSites } from '../../store/bookmarkSlice';
import type { Bookmark } from '../../types/bookmark';
import { artistGroup, artistId, groupInfo } from '../../utils/artists';
import type { CardOptions } from '../BookmarkCard';

export type ArtistAction =
  | { kind: 'rename' | 'reject'; id: string }
  | { kind: 'reclassify'; id?: string; site: Bookmark };

interface Props {
  action: ArtistAction;
  cards: CardOptions;
  close: () => void;
}

const labels = {
  reclassify: { title: 'Cambiar tipo de favorito', submit: 'Cambiar tipo' },
  reject: { title: 'No es un artista', submit: 'Descartar y revisar' },
  rename: { title: 'Editar nombre del artista', submit: 'Guardar nombre' },
};

export function ArtistEditor({ action, cards, close }: Props) {
  const dispatch = useAppDispatch();
  const { directory, bookmarkTypes } = cards;
  const { controls: { catalog, saving, saveArtist, reject }, failure } = directory;
  const site = action.kind === 'reclassify' ? action.site : undefined;
  const artist = action.id ? catalog.artists.get(action.id) : undefined;
  const [discard, setDiscard] = useState(action.kind === 'reject');
  const [name, setName] = useState(artist?.name ?? '');
  const [allSites, setAllSites] = useState(false);
  const types = bookmarkTypes.filter(type => type !== 'Art');
  const [contentType, setContentType] = useState(site && types.includes(site.contentType) ? site.contentType : 'Sin tipo');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const group = artist && artistGroup(artist, directory.source.profileGroups);
  const key = group ? artistId(name, group) : '';
  const duplicate = key !== artist?.id && catalog.artists.has(key);
  const sites = allSites ? artist?.sites ?? [] : site ? [site] : [];
  const busy = saving || pending;
  const disabled = busy || (site ? !sites.length : !artist || (!discard && (!key || name.trim() === artist.name)));
  const mode = discard ? 'reject' : action.kind;
  const submitLabel = mode === 'rename' && duplicate ? 'Unir fichas' : labels[mode].submit;

  async function submit() {
    if (disabled) return;
    if (!site) {
      if (!artist) return;
      const ok = discard ? await reject(artist) : await saveArtist({ ...artist, name: name.trim() });
      if (ok) close();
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
      <DialogTitle id="artist-editor-title">{labels[mode].title}</DialogTitle>
      <form onSubmit={event => { event.preventDefault(); void submit(); }}>
        <DialogContent dividers>
          {(error || failure) && <Alert severity="error" sx={{ mb: 2 }}>{error || failure}</Alert>}
          {site ? (
            <>
              <Typography sx={{ overflowWrap: 'anywhere', fontWeight: 600 }}>{artist?.name || site.title}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{site.url}</Typography>
              {artist && artist.sites.length > 1 && (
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
          ) : discard && artist ? (
            <>
              <Typography sx={{ overflowWrap: 'anywhere', fontWeight: 600 }}>
                {artist.name} · {group && groupInfo[group].label}
              </Typography>
              <Typography variant="body2" sx={{ my: 1 }}>
                Se quitará la ficha y se descartará este nombre para formar artistas en este grupo.
                Se buscarán otros nombres en sus webs y se volverán a comparar sus posts con artistas de ambos grupos.
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Las webs sin coincidencia quedarán en «Perfiles revisados sin asignar». Los favoritos seguirán en sus carpetas.
              </Typography>
            </>
          ) : (
            <>
              <TextField size="small" fullWidth margin="dense" label="Nombre del artista" value={name} autoFocus
                disabled={busy} onChange={event => setName(event.target.value)}
                helperText="Se conservarán los enlaces y se buscarán más webs y posts con el nuevo nombre." />
              {duplicate && <Alert severity="warning" sx={{ my: 1 }}>
                Se unirán las fichas. En caso de conflicto se conservarán los datos de la ficha de destino.
              </Alert>}
              <Button size="small" onClick={() => setDiscard(true)} disabled={busy}>No es un artista</Button>
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={busy}>Cancelar</Button>
          <Button type="submit" variant="contained" disabled={disabled}>
            {busy ? 'Guardando…' : submitLabel}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
