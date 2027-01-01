import { useState } from 'react';
import { Alert, Button, Chip, CircularProgress, TextField } from '@mui/material';
import AddRounded from '@mui/icons-material/AddRounded';
import type { useArtistCatalog } from '../../hooks/useArtistCatalog';
import { defaultNameCleanupRules } from '../../utils/artists';
import '../../theme/artists.css';

function ruleKey(value: string) {
  return value.trim().toLocaleLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');
}

export default function ArtistNameRulesView({ directory }: {
  directory: ReturnType<typeof useArtistCatalog>;
}) {
  const { ready, failure, controls: { catalog, save, saving } } = directory;
  const [input, setInput] = useState('');
  if (!ready) return failure ? <Alert severity="error">{failure}</Alert>
    : <div className="empty-state"><CircularProgress aria-label="Cargando reglas de nombres" /></div>;
  const rules = catalog.nameCleanupRules ?? [...defaultNameCleanupRules];
  const phrase = input.trim();
  const duplicate = !!phrase && rules.some(rule => ruleKey(rule) === ruleKey(phrase));
  const valid = !!phrase && /\p{L}|\p{N}/u.test(phrase) && !duplicate;

  return (
    <section className="artist-name-rules">
      <div className="library-heading"><h1>Reglas de nombres</h1></div>
      <p>Al entrar en Artistas se quitan estos fragmentos de los nombres de mujeres y hombres.
        Si el nombre resultante ya existe, se unen las fichas. Los títulos originales de los favoritos se conservan.</p>
      {failure && <Alert severity="error" sx={{ mb: 2 }}>{failure}</Alert>}
      <form className="artist-row" onSubmit={async event => {
        event.preventDefault();
        if (valid && await save(() => ({ ...catalog, nameCleanupRules: [...rules, phrase] }))) setInput('');
      }}>
        <TextField size="small" label="Fragmento que se quitará" value={input} disabled={saving}
          onChange={event => setInput(event.target.value)} error={duplicate}
          helperText={duplicate ? 'Este fragmento ya está en la lista.' : 'Se busca como texto literal, sin distinguir mayúsculas.'} />
        <Button type="submit" variant="outlined" startIcon={<AddRounded />} disabled={saving || !valid}>
          Agregar regla
        </Button>
      </form>
      <div className="artist-row" aria-label="Reglas de limpieza de nombres">
        {rules.map(rule => <Chip key={ruleKey(rule)} label={rule} disabled={saving}
          onDelete={() => void save(() => ({ ...catalog,
            nameCleanupRules: rules.filter(item => item !== rule),
          }))} />)}
      </div>
      {!rules.length && <p>No hay reglas de limpieza. Agrega un fragmento para comenzar.</p>}
    </section>
  );
}
