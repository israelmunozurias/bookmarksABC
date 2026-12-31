import { useState } from 'react';
import { Button, TextField } from '@mui/material';
import { artistId, assignProfile, type Artist, type ArtistGroup, type BookmarkRef } from '../../utils/artists';
import type { CatalogControls } from './ArtistSettings';

interface SiteProps extends CatalogControls {
  group: ArtistGroup;
  site: BookmarkRef;
  artist?: Artist;
  main?: boolean;
}

export function ProfileActions({ group, site, artist, main, catalog, save, saving, saveArtist }: SiteProps) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const key = artistId(value, group);
  const existing = catalog.artists.get(key);
  const wholeProfile = artist?.sites.every(item => item.url === site.url);
  const assignLabel = existing ? `Asignar a ${existing.name}` : 'Crear artista';
  const renameLabel = existing ? 'Unir fichas' : 'Guardar nombre';

  return (
    <div className="profile-link">
      <div className="artist-row">
        {artist && <strong>{main ? 'Principal' : 'Secundaria'}</strong>}
        <Button size="small" disabled={saving} onClick={() => setEditing(!editing)}>
          {editing ? 'Cancelar' : artist ? 'Reasignar' : 'Asignar nombre'}
        </Button>
      </div>
      {editing && (
        <form className="artist-row" onSubmit={async event => {
          event.preventDefault();
          if (!key || key === artist?.id) return;
          const ok = artist && wholeProfile
            ? await saveArtist({ ...artist, name: value.trim() })
            : await save(() => assignProfile(catalog, site, value, artist, group));
          if (ok) setEditing(false);
        }}>
          <TextField size="small" label="Nombre del artista" value={value} autoFocus disabled={saving}
            onChange={event => setValue(event.target.value)} helperText={wholeProfile && key && key !== artist?.id
              ? 'Es la única web. Se conservarán los posts y se buscarán más coincidencias.' : site.title} />
          <Button variant="outlined" type="submit" disabled={saving || !key || key === artist?.id}>
            {wholeProfile ? renameLabel : assignLabel}
          </Button>
        </form>
      )}
    </div>
  );
}
