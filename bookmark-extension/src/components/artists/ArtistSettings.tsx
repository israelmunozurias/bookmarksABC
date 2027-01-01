import { useMemo, useState } from 'react';
import { Alert, Button, Chip, IconButton, InputAdornment, MenuItem, TextField } from '@mui/material';
import AddRounded from '@mui/icons-material/AddRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import ArrowUpwardRounded from '@mui/icons-material/ArrowUpwardRounded';
import ArrowDownwardRounded from '@mui/icons-material/ArrowDownwardRounded';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import { ArtistGrid } from './ArtistGrid';
import { CardFrame } from '../BookmarkCard';
import WebsitePreview from '../WebsitePreview';
import { normalizeText } from '../../utils/artistNames';
import {
  artistGroups, changeSettings, filterOfficialDomains, groupInfo, groupSettings, officialDomain, primaryDomainLimit,
  demoteDomain, movePrimaryDomain, primaryDomainCount, promoteDomain, type ArtistGroup, type ArtistScope,
} from '../../utils/artists';
import type { useArtistCatalog } from '../../hooks/useArtistCatalog';
import type { ArtistSort, DirectoryFilters, directoryRows } from '../../utils/artistDirectory';

export type CatalogControls = ReturnType<typeof useArtistCatalog>['controls'];

interface ScopedControls extends CatalogControls {
  groups: readonly ArtistGroup[];
}

export function ExcludedNames({ catalog, groups, saving, save }: ScopedControls) {
  const excluded = groups.map(group => ({ group, names: groupSettings(catalog, group).excludedNames ?? [] }));
  const count = excluded.reduce((total, entry) => total + entry.names.length, 0);
  if (!count) return null;

  return (
    <details className="artist-panel">
      <summary><ExpandMoreRounded />Nombres descartados <span>{count}</span></summary>
      <div className="artist-panel-body">
        <p>Estos nombres se omiten al formar artistas en su carpeta. Quita un nombre para volver a permitirlo.
          Las webs ya asignadas conservarán su ficha.</p>
        {excluded.map(({ group, names }) => names.length > 0 && (
          <div key={group} className="artist-row">
            <strong>{group}</strong>
            {names.map(name => (
              <Chip key={name} label={name} disabled={saving} title={`Volver a permitir ${name} en ${group}`}
                onDelete={() => void save(() => changeSettings(catalog, group, {
                  excludedNames: names.filter(other => other !== name),
                }))} />
            ))}
          </div>
        ))}
      </div>
    </details>
  );
}

export function OfficialDomains({ catalog, saving, save, counts, pageSize }: CatalogControls & {
  counts: Map<string, number>; pageSize: number;
}) {
  const { domains } = catalog;
  const [query, setQuery] = useState('');
  const [value, setValue] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [full, setFull] = useState(false);
  const selected = primaryDomainCount(catalog);
  const domain = officialDomain(value);
  const duplicate = !!domain && domains.includes(domain);
  const visible = useMemo(() => filterOfficialDomains(domains, query, selected), [domains, query, selected]);

  return (
    <details className="artist-panel" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary><ExpandMoreRounded />Webs oficiales <span>{domains.length}</span></summary>
      <div className="artist-panel-body">
        <p>{selected} de {primaryDomainLimit} webs principales. Las flechas cambian su prioridad para mujeres y hombres.
          Las demás se ordenan por cantidad de favoritos en art y artH.</p>
        <div className="domain-tools">
          <TextField type="search" label="Filtrar por nombre" size="small" value={query}
            onChange={event => setQuery(event.target.value)}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded /></InputAdornment> }} />
          <form className="artist-row" onSubmit={async event => {
            event.preventDefault();
            if (!domain || duplicate) return;
            if (await save(() => ({ ...catalog, domains: [...domains, domain] }))) setValue('');
          }}>
            <TextField label="Dominio o URL" placeholder="ejemplo.com" size="small" value={value}
              onChange={event => setValue(event.target.value)} disabled={saving}
              error={!!value && (!domain || duplicate)}
              helperText={duplicate ? 'El dominio ya existe.' : value && !domain ? 'Escribe un dominio válido.' : ''} />
            <Button type="submit" variant="outlined" disabled={saving || !domain || duplicate}>
              Agregar web
            </Button>
          </form>
        </div>
        {full && selected === primaryDomainLimit && (
          <Alert severity="warning" onClose={() => setFull(false)} sx={{ mt: 2 }}
            ref={node => node?.scrollIntoView({ block: 'center' })}>
            Ya hay 10 webs principales. Usa «Dejar de ser principal» en una de ellas para liberar un lugar.
            <Button size="small" onClick={() => { setQuery(''); setFull(false); }}>Ver principales</Button>
          </Alert>
        )}
        {expanded && domains.length > 0 && (
          <ArtistGrid key={JSON.stringify([query, domains[0], full])} title="Prioridad" items={visible} size={pageSize}
            render={({ domain: item, rank, principal }) => {
              const url = `https://${item}/`;
              const count = counts.get(item) ?? 0;
              return (
                <CardFrame key={item} className="domain-card" media={<WebsitePreview title={item} url={url} />}>
                  <div className="bookmark-title">
                    <span className="domain-rank">{rank}</span>
                    <a className="ellipsis" href={url} target="_blank" rel="noopener noreferrer">{item}</a>
                    <span className="domain-total">{count === 1 ? '1 favorito' : `${count} favoritos`}</span>
                  </div>
                  <div className="bookmark-meta">
                    {principal ? <>
                      <Chip size="small" label="Principal" color="success" variant="outlined" />
                      <IconButton size="small" aria-label={`Subir ${item}`} disabled={saving || rank === 1}
                        onClick={() => void save(() => movePrimaryDomain(catalog, item, -1))}><ArrowUpwardRounded /></IconButton>
                      <IconButton size="small" aria-label={`Bajar ${item}`} disabled={saving || rank === selected}
                        onClick={() => void save(() => movePrimaryDomain(catalog, item, 1))}><ArrowDownwardRounded /></IconButton>
                      <Button size="small" fullWidth disabled={saving} onClick={() => {
                        setFull(false);
                        void save(() => demoteDomain(catalog, item, counts));
                      }}>Dejar de ser principal</Button>
                    </> :
                      <Button size="small" variant="outlined" disabled={saving} onClick={() => {
                        if (selected === primaryDomainLimit) {
                          setFull(true);
                          return;
                        }
                        void save(() => promoteDomain(catalog, item, counts));
                      }}>Hacer principal</Button>}
                  </div>
                </CardFrame>
              );
            }}>
            <p role="status">No hay webs con ese nombre. <Button size="small" onClick={() => setQuery('')}>Limpiar filtro</Button></p>
          </ArtistGrid>
        )}
      </div>
    </details>
  );
}

interface FilterProps extends ScopedControls {
  scope: ArtistScope;
  setScope: (scope: ArtistScope) => void;
  rows: ReturnType<typeof directoryRows>;
  filters: DirectoryFilters;
  setFilters: (values: DirectoryFilters) => void;
  order: ArtistSort;
  setOrder: (value: ArtistSort) => void;
  filtered: boolean;
  clear: () => void;
}

export function ArtistFilters({
  catalog, groups, rows, saving, save, scope, setScope, filters, setFilters, order, setOrder, filtered, clear,
}: FilterProps) {
  const fields = Array.from(new Set(groups.flatMap(group => groupSettings(catalog, group).fields)));
  const [field, setField] = useState<string | null>(null);
  const [exclusionInput, setExclusionInput] = useState('');
  const exclusions = catalog.directoryExclusions ?? [];
  const exclusion = exclusionInput.trim();
  const excludedAlready = !!exclusion && exclusions.some(value => normalizeText(value) === normalizeText(exclusion));
  const validExclusion = !!normalizeText(exclusion) && !excludedAlready;
  const name = field?.trim() ?? '';
  const duplicate = fields.some(item => normalizeText(item) === normalizeText(name));
  const valid = /^\p{L}/u.test(name) && !duplicate && !(name in Object.prototype);
  return (
    <>
      <div className="artist-row artist-filters" role="group" aria-label="Filtros de artistas">
        <TextField select label="Ordenar por" className="artist-order" size="small" value={order}
          onChange={event => setOrder(event.target.value as ArtistSort)}>
          <MenuItem value="sites">Más webs primero</MenuItem>
          <MenuItem value="sites-asc">Menos webs primero</MenuItem>
          <MenuItem value="posts">Más videos primero</MenuItem>
          <MenuItem value="posts-asc">Menos videos primero</MenuItem>
          <MenuItem value="name">Nombre A–Z</MenuItem>
        </TextField>
        <TextField select label="Sexo" className="artist-sex" size="small" value={scope} disabled={saving}
          onChange={event => setScope(event.target.value as ArtistScope)}>
          {artistGroups.map(group => <MenuItem key={group} value={group}>{groupInfo[group].sex}</MenuItem>)}
          <MenuItem value="all">Todos</MenuItem>
        </TextField>
        <TextField label="Nombre del artista" className="artist-name-filter" size="small"
          value={filters.name ?? ''} onChange={event => setFilters({ ...filters, name: event.target.value })}
          inputProps={{ 'aria-label': 'Filtrar solo por nombre del artista' }} />
        {fields.filter(key => key !== 'Sexo').map(key => {
          const values = new Set(rows.map(({ artist }) => artist.traits[key]).filter(Boolean));
          if (filters.traits[key]) values.add(filters.traits[key]);
          return (
            <TextField key={key} select label={key} size="small" value={filters.traits[key] || ''}
              onChange={event => setFilters({ ...filters, traits: { ...filters.traits, [key]: event.target.value } })}>
              <MenuItem value="">Todos</MenuItem>
              {Array.from(values).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
                .map(item => <MenuItem value={item} key={item}>{item}</MenuItem>)}
            </TextField>
          );
        })}
        {field === null && <Button startIcon={<AddRounded />} onClick={() => setField('')}>Agregar característica</Button>}
        {filtered && <Button onClick={clear}>Limpiar filtros</Button>}
      </div>
      <div className="artist-exclusions">
        <form className="artist-row" onSubmit={async event => {
          event.preventDefault();
          if (validExclusion && await save(() => ({ ...catalog, directoryExclusions: [...exclusions, exclusion] }))) {
            setExclusionInput('');
          }
        }}>
          <TextField label="Excluir favoritos que contengan" size="small" value={exclusionInput}
            onChange={event => setExclusionInput(event.target.value)} disabled={saving}
            error={excludedAlready} helperText={excludedAlready ? 'Esa cadena ya está en la lista.'
              : 'Busca en el nombre del artista, títulos, URL y categorías de sus favoritos oficiales.'} />
          <Button type="submit" variant="outlined" disabled={saving || !validExclusion}>Agregar exclusión</Button>
        </form>
        {exclusions.length > 0 && <div className="artist-row" aria-label="Cadenas excluidas">
          {exclusions.map(value => <Chip key={value} label={value} disabled={saving}
            title={`Dejar de excluir ${value}`} onDelete={() => void save(() => ({
              ...catalog, directoryExclusions: exclusions.filter(other => other !== value),
            }))} />)}
        </div>}
      </div>
      {field !== null && (
        <form className="artist-row" onSubmit={async event => {
          event.preventDefault();
          if (valid && await save(() => groups.reduce((next, group) => changeSettings(next, group, {
            fields: [...groupSettings(next, group).fields, name],
          }), catalog))) setField(null);
        }}>
          <TextField label="Nueva característica" size="small" value={field} autoFocus disabled={saving}
            onChange={event => setField(event.target.value)} error={!!field && !valid}
            helperText={duplicate ? 'Ya existe esta característica.' : field && !valid ? 'Escribe un nombre que empiece con una letra.' : ''} />
          <Button type="submit" variant="outlined" disabled={!valid || saving}>Agregar</Button>
          <Button disabled={saving} onClick={() => setField(null)}>Cancelar</Button>
        </form>
      )}
    </>
  );
}
