import { useState } from 'react';
import { Button, IconButton, MenuItem, TextField } from '@mui/material';
import AddRounded from '@mui/icons-material/AddRounded';
import ArrowUpwardRounded from '@mui/icons-material/ArrowUpwardRounded';
import ArrowDownwardRounded from '@mui/icons-material/ArrowDownwardRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlined from '@mui/icons-material/EditOutlined';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import { ArtistGrid } from './ArtistGrid';
import { CardFrame } from '../BookmarkCard';
import WebsitePreview from '../WebsitePreview';
import { normalizeText } from '../../utils/artistNames';
import { artistGroup, changeSettings, groupSettings, officialDomain, type ArtistCatalog, type ArtistGroup } from '../../utils/artists';
import type { ArtistSort, DirectoryFilters } from '../../utils/artistDirectory';

export interface CatalogControls {
  catalog: ArtistCatalog;
  saving: boolean;
  save: (change: () => ArtistCatalog | Promise<ArtistCatalog>) => Promise<boolean>;
}

export function OfficialDomains({ catalog, saving, save, counts, pageSize, group }: CatalogControls & {
  counts: Map<string, number>; pageSize: number; group: ArtistGroup;
}) {
  const { domains, domainOrder } = groupSettings(catalog, group);
  const [value, setValue] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const domain = officialDomain(value);
  const duplicate = domains.some(item => item === domain && item !== editing);

  function reset() {
    setValue('');
    setEditing(null);
  }

  async function update(next: string[], order: 'manual' | 'count' = 'manual') {
    if (await save(() => changeSettings(catalog, group, { domains: next, domainOrder: order }))) reset();
  }

  function move(index: number, offset: number) {
    const next = [...domains];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    void update(next);
  }

  return (
    <details className="artist-panel" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary><ExpandMoreRounded />Webs oficiales <span>{domains.length}</span></summary>
      <div className="artist-panel-body">
        <div className="artist-row domain-order">
          <strong>{domainOrder === 'manual' ? 'Orden manual' : 'Más favoritos primero'}</strong>
          {domainOrder === 'manual' && <Button size="small" disabled={saving || editing !== null}
            onClick={() => void update(domains, 'count')}>Volver al orden por cantidad</Button>}
        </div>
        <p>Se cuentan los favoritos de {group} y sus subcarpetas. La primera coincidencia define la web principal.
          {domainOrder === 'manual' && ' Los dominios nuevos se agregan al final.'}</p>
        <form className="artist-row" onSubmit={event => {
          event.preventDefault();
          if (!domain || duplicate) return;
          const next = [...domains];
          next[editing === null ? next.length : domains.indexOf(editing)] = domain;
          void update(next);
        }}>
          <TextField label="Dominio o URL" placeholder="ejemplo.com" size="small" value={value}
            onChange={event => setValue(event.target.value)} disabled={saving}
            error={!!value && (!domain || duplicate)}
            helperText={duplicate ? 'El dominio ya existe.' : value && !domain ? 'Escribe un dominio válido.' : ''} />
          <Button type="submit" variant="outlined" disabled={saving || !domain || duplicate}>
            {editing === null ? 'Agregar web' : 'Guardar web'}
          </Button>
          {editing !== null && <Button onClick={reset} disabled={saving}>Cancelar</Button>}
        </form>
        {expanded && domains.length > 0 && (
          <ArtistGrid title="Prioridad" items={domains} size={pageSize} render={(item, index) => {
            const url = `https://${item}/`;
            const count = counts.get(item) ?? 0;
            return (
              <CardFrame key={item} className="domain-card" media={<>
                <WebsitePreview title={item} url={url} />
                <span className="domain-rank">{index + 1}</span>
              </>}>
                <div className="bookmark-title">
                  <a className="ellipsis" href={url} target="_blank" rel="noopener noreferrer">{item}</a>
                </div>
                <div className="bookmark-meta">
                  <span className="domain-total">{count === 1 ? '1 favorito' : `${count} favoritos`}</span>
                  <IconButton size="small" aria-label={`Subir ${item}`} disabled={saving || editing !== null || !index}
                    onClick={() => move(index, -1)}><ArrowUpwardRounded /></IconButton>
                  <IconButton size="small" aria-label={`Bajar ${item}`} disabled={saving || editing !== null || index === domains.length - 1}
                    onClick={() => move(index, 1)}><ArrowDownwardRounded /></IconButton>
                  <IconButton size="small" aria-label={`Editar ${item}`} disabled={saving}
                    onClick={() => { setValue(item); setEditing(item); }}><EditOutlined /></IconButton>
                  <IconButton size="small" aria-label={`Quitar ${item}`} disabled={saving || editing !== null}
                    onClick={() => void update(domains.filter(other => other !== item))}><DeleteOutlineRounded /></IconButton>
                </div>
              </CardFrame>
            );
          }} />
        )}
      </div>
    </details>
  );
}

interface FilterProps extends CatalogControls {
  group: ArtistGroup;
  filters: DirectoryFilters;
  setFilters: (values: DirectoryFilters) => void;
  order: ArtistSort;
  setOrder: (value: ArtistSort) => void;
  filtered: boolean;
  clear: () => void;
}

export function ArtistFilters({ catalog, group, saving, save, filters, setFilters, order, setOrder, filtered, clear }: FilterProps) {
  const { fields } = groupSettings(catalog, group);
  const [field, setField] = useState<string | null>(null);
  const name = field?.trim() ?? '';
  const duplicate = fields.some(item => normalizeText(item) === normalizeText(name));
  const valid = /^\p{L}/u.test(name) && !duplicate && !(name in Object.prototype);
  const artists = Array.from(catalog.artists.values()).filter(item => item.sites.length && artistGroup(item) === group);
  return (
    <>
      <div className="artist-row artist-filters" role="group" aria-label="Filtros de artistas">
        <TextField select label="Ordenar por" className="artist-order" size="small" value={order}
          onChange={event => setOrder(event.target.value as ArtistSort)}>
          <MenuItem value="sites">Más webs primero</MenuItem>
          <MenuItem value="posts">Más posts primero</MenuItem>
          <MenuItem value="name">Nombre A–Z</MenuItem>
        </TextField>
        <TextField select label="Webs" size="small" value={filters.webs}
          onChange={event => setFilters({ ...filters, webs: event.target.value as DirectoryFilters['webs'] })}>
          <MenuItem value="all">Todas</MenuItem>
          <MenuItem value="one">Una web</MenuItem>
          <MenuItem value="many">Varias webs</MenuItem>
        </TextField>
        <TextField select label="Posts" size="small" value={filters.posts}
          onChange={event => setFilters({ ...filters, posts: event.target.value as DirectoryFilters['posts'] })}>
          <MenuItem value="all">Todos</MenuItem>
          <MenuItem value="with">Con posts</MenuItem>
          <MenuItem value="without">Sin posts</MenuItem>
        </TextField>
        {fields.map(key => {
          const values = new Set(artists.map(item => item.traits[key]).filter(Boolean));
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
      {field !== null && (
        <form className="artist-row" onSubmit={async event => {
          event.preventDefault();
          if (valid && await save(() => changeSettings(catalog, group, { fields: [...fields, name] }))) setField(null);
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
