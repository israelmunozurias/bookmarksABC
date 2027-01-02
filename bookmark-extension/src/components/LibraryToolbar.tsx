import { useEffect, useRef, useState } from 'react';
import {
  Button, CircularProgress, IconButton, InputAdornment, MenuItem, Select, TextField,
  ToggleButton, ToggleButtonGroup, Tooltip, useMediaQuery,
} from '@mui/material';
import Close from '@mui/icons-material/Close';
import SearchRounded from '@mui/icons-material/SearchRounded';
import GridViewRounded from '@mui/icons-material/GridViewRounded';
import ViewListOutlined from '@mui/icons-material/ViewListOutlined';
import MenuRounded from '@mui/icons-material/MenuRounded';
import SortRounded from '@mui/icons-material/SortRounded';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import RadarRounded from '@mui/icons-material/RadarRounded';
import StopRounded from '@mui/icons-material/StopRounded';
import PauseRounded from '@mui/icons-material/PauseRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import { DomainCheck } from './DomainCheck';
import { defaultLibraryFilters, sameLibraryFilters, type LibraryFilters, type SortOption, type ViewMode } from '../types/bookmark';

interface ToolbarProps {
  rules: boolean;
  artists: boolean;
  detected?: boolean;
  onMenu: () => void;
  searchText: string;
  setSearchText: (value: string) => void;
  refresh: () => void;
  refreshing: boolean;
  loading: boolean;
  checkingDomains: boolean;
  setCheckingDomains: (value: boolean) => void;
  setDomainError: (error: string | null) => void;
  onScan: () => void;
  running: boolean;
  complete: boolean;
  busy: boolean;
  count: number;
  checked: number;
  paused?: boolean;
  onPause?: () => void;
  onContinue?: () => void;
  onStop?: () => void;
}

export function LibraryToolbar(props: ToolbarProps) {
  const input = useRef<HTMLInputElement>(null);
  const compact = useMediaQuery('(max-width: 1100px)');
  const { rules, searchText, setSearchText } = props;
  const searchLabel = props.artists ? 'Buscar por artista o URL' : 'Buscar por título, URL o categoría';
  useEffect(() => {
    if (rules) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey ||
          document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]') ||
          (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable]'))) return;
      event.preventDefault();
      input.current?.focus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rules]);

  return (
    <header className="app-bar" data-rules={rules} data-artists={props.artists}>
      <IconButton className="mobile-menu" aria-label="Abrir menú" onClick={props.onMenu}>
        <MenuRounded />
      </IconButton>
      <div className="library-tools">
        <TextField className="search" size="small" inputRef={input} value={searchText}
          onChange={event => setSearchText(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape') setSearchText(''); }}
          placeholder={compact && !props.artists ? 'Buscar favoritos' : searchLabel}
          title={searchLabel}
          inputProps={{ 'aria-label': props.artists ? 'Buscar artistas' : 'Buscar favoritos', 'aria-keyshortcuts': '/' }}
          InputProps={{
            startAdornment: <InputAdornment position="start"><SearchRounded /></InputAdornment>,
            endAdornment: searchText
              ? <IconButton aria-label="Limpiar búsqueda" size="small" onClick={() => setSearchText('')}>
                  <Close fontSize="small" />
                </IconButton>
              : <kbd>/</kbd>,
          }}
        />
      </div>
    </header>
  );
}

export function LibraryActions(props: Pick<ToolbarProps, 'refresh' | 'refreshing' | 'loading' | 'checkingDomains' |
  'setCheckingDomains' | 'setDomainError' | 'onScan' | 'running' | 'complete' | 'busy' | 'count' | 'checked' | 'detected' |
  'paused' | 'onPause' | 'onContinue' | 'onStop'>) {
  const label = props.detected ? 'Escanear caídos'
    : props.complete ? 'Escanear de nuevo'
    : props.checked ? 'Reanudar escaneo'
    : 'Iniciar escaneo';
  return (
    <div className="view-actions" aria-label="Acciones de la vista">
      <DomainCheck checking={props.checkingDomains} onChecking={props.setCheckingDomains}
        onError={props.setDomainError} disabled={props.running || props.loading || props.busy} />
      {props.running ? (
        <>
          <Button variant="outlined" startIcon={<PauseRounded />} onClick={props.onPause} disabled={props.busy || !props.onPause}>
            Pausar
          </Button>
          <Button variant="contained" color="error" startIcon={<StopRounded />} onClick={props.onStop} disabled={props.busy || !props.onStop}>
            Parar escaneo
          </Button>
        </>
      ) : props.paused ? (
        <>
          <Button variant="contained" startIcon={<PlayArrowRounded />} onClick={props.onContinue} disabled={props.busy || props.loading || props.checkingDomains || !props.onContinue}>
            Continuar
          </Button>
          <Button variant="outlined" color="error" startIcon={<StopRounded />} onClick={props.onStop} disabled={props.busy || !props.onStop}>
            Parar escaneo
          </Button>
        </>
      ) : (
        <Button variant="contained" color="primary"
          startIcon={<RadarRounded />} onClick={props.onScan}
          disabled={props.busy || props.checkingDomains || props.loading || (!props.detected && !props.count)}
          title="Revisar enlaces con los filtros actuales">
          {label}<span className="scan-count">{props.checked ? `${props.checked}/${props.count}` : props.count}</span>
        </Button>
      )}
    </div>
  );
}

interface ViewControlsProps {
  view: ViewMode;
  sort: SortOption;
  size: number;
  onView: (mode: ViewMode) => void;
  onSort: (order: SortOption) => void;
  onSize: (size: number) => void;
}

export function ViewControls({ view, sort, size, onView, onSort, onSize }: ViewControlsProps) {
  return (
    <div className="view-controls">
      <Select size="small" value={sort} onChange={e => onSort(e.target.value as SortOption)}
        inputProps={{ 'aria-label': 'Ordenar favoritos' }}
        startAdornment={<SortRounded sx={{ fontSize: 17, mr: 0.75 }} />}>
        <MenuItem value="date-desc">Más recientes</MenuItem>
        <MenuItem value="date-asc">Más antiguos</MenuItem>
        <MenuItem value="artists-desc">Más artistas</MenuItem>
      </Select>
      <Select size="small" value={size} onChange={e => onSize(Number(e.target.value))}
        inputProps={{ 'aria-label': 'Favoritos por página' }}>
        {[10, 20, 50, 100].map(count => <MenuItem value={count} key={count}>{count} por página</MenuItem>)}
      </Select>
      <ToggleButtonGroup value={view} exclusive onChange={(_, next) => next && onView(next)}
        size="small" aria-label="Presentación">
        <ToggleButton value="grid" aria-label="Cuadrícula"><GridViewRounded /></ToggleButton>
        <ToggleButton value="list" aria-label="Lista"><ViewListOutlined /></ToggleButton>
      </ToggleButtonGroup>
    </div>
  );
}

interface FilterProps {
  filters: LibraryFilters;
  types: string[];
  change: (filters: LibraryFilters) => void;
  refresh: () => void;
  refreshing: boolean;
  loading: boolean;
}

export function BookmarkFilters({ filters, types, change, refresh, refreshing, loading }: FilterProps) {
  return (
    <div className="bookmark-filters" role="group" aria-label="Filtros de favoritos">
      <TextField select label="Artistas" size="small" value={filters.association}
        onChange={event => change({
          ...filters, association: event.target.value as LibraryFilters['association'],
          artistQuery: event.target.value === 'without' ? '' : filters.artistQuery,
        })}>
        <MenuItem value="all">Todos</MenuItem>
        <MenuItem value="with">Con artista</MenuItem>
        <MenuItem value="without">Sin artista</MenuItem>
        <MenuItem value="women">Mujeres</MenuItem>
        <MenuItem value="men">Hombres</MenuItem>
        <MenuItem value="both">Ambos</MenuItem>
      </TextField>
      <TextField type="search" className="artist-query" size="small" label="Buscar artista"
        value={filters.artistQuery} onChange={event => change({
          ...filters, artistQuery: event.target.value,
          association: filters.association === 'without' ? 'all' : filters.association,
        })} InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded /></InputAdornment> }} />
      <TextField select label="Tipo de favorito" size="small" value={filters.contentType}
        InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}
        onChange={event => change({ ...filters, contentType: event.target.value })}>
        <MenuItem value="">Todos</MenuItem>
        {types.map(type => <MenuItem key={type} value={type}>{type}</MenuItem>)}
      </TextField>
      <TextField select label="Origen" size="small" value={filters.favoriteType}
        InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}
        onChange={event => change({ ...filters, favoriteType: event.target.value as LibraryFilters['favoriteType'] })}>
        <MenuItem value="">Todos</MenuItem>
        <MenuItem value="manual">Manual</MenuItem>
        <MenuItem value="auto">Auto</MenuItem>
      </TextField>
      <Tooltip title="Actualizar favoritos">
        <IconButton className="refresh-filter" size="small" aria-label="Actualizar favoritos" onClick={refresh}
          disabled={refreshing || loading}>
          {refreshing ? <CircularProgress size={18} /> : <RefreshRounded />}
        </IconButton>
      </Tooltip>
      {!sameLibraryFilters(filters) && <Button onClick={() => change(defaultLibraryFilters)}>Limpiar filtros</Button>}
    </div>
  );
}

interface DomainProps {
  domains: { domain: string; count: number }[];
  detected?: Map<string, number>;
  detectedOnly?: boolean;
  label?: string;
  selected: string | null;
  select: (domain: string | null) => void;
}

export function DomainFilters({ domains, detected, detectedOnly, selected, select, label }: DomainProps) {
  const [expanded, setExpanded] = useState(false);
  if (!domains.length && !selected) return null;
  const visible = expanded ? domains : domains.slice(0, 5);
  const showSelected = selected && !visible.some(item => item.domain === selected);
  return (
    <div className="domain-filters" role="group" aria-label={label ?? 'Filtrar por dominio'}>
      <button type="button" aria-pressed={!selected} onClick={() => select(null)}>Todos</button>
      {showSelected && (
        <button type="button" aria-pressed onClick={() => select(null)}>{selected}<Close /></button>
      )}
      {visible.map(({domain, count}) => (
        <button type="button" key={domain} aria-pressed={selected === domain}
          title={detectedOnly ? `${detected?.get(domain)} caídos de ${count}` : domain}
          onClick={() => select(domain === selected ? null : domain)}>
          <span className="ellipsis">{domain}</span><span>{detectedOnly ? detected?.get(domain) : count}</span>
        </button>
      ))}
      {domains.length > 5 && (
        <button type="button" className="more-domains" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Ver menos' : `+${domains.length - 5} más`}<ExpandMoreRounded />
        </button>
      )}
    </div>
  );
}
