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
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import { DomainCheck } from './DomainCheck';
import type { SortOption, ViewMode } from '../types/bookmark';

interface ToolbarProps {
  rules: boolean;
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
}

export function LibraryToolbar(props: ToolbarProps) {
  const input = useRef<HTMLInputElement>(null);
  const compact = useMediaQuery('(max-width: 1100px)');
  const { rules, searchText, setSearchText, running, checked, count } = props;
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

  const label = running ? 'Detener escaneo' : checked ? 'Reanudar escaneo' : 'Iniciar escaneo';
  return (
    <header className="app-bar" data-rules={rules}>
      <IconButton className="mobile-menu" aria-label="Abrir menú" onClick={props.onMenu}>
        <MenuRounded />
      </IconButton>
      {rules && <span className="section-name">Configuración</span>}
      <div className="library-tools" hidden={rules}>
        <TextField className="search" size="small" inputRef={input} value={searchText}
          onChange={event => setSearchText(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape') setSearchText(''); }}
          placeholder={compact ? 'Buscar favoritos' : 'Buscar por título, URL o categoría'}
          title="Buscar por título, URL o categoría"
          inputProps={{ 'aria-label': 'Buscar favoritos', 'aria-keyshortcuts': '/' }}
          InputProps={{
            startAdornment: <InputAdornment position="start"><SearchRounded /></InputAdornment>,
            endAdornment: searchText
              ? <IconButton aria-label="Limpiar búsqueda" size="small" onClick={() => setSearchText('')}>
                  <Close fontSize="small" />
                </IconButton>
              : <kbd>/</kbd>,
          }}
        />
        <div className="toolbar-actions">
          <Tooltip title="Actualizar favoritos">
            <IconButton size="small" aria-label="Actualizar favoritos"
              onClick={props.refresh} disabled={props.refreshing || props.loading}>
              {props.refreshing ? <CircularProgress size={18} /> : <RefreshRounded />}
            </IconButton>
          </Tooltip>
          <DomainCheck checking={props.checkingDomains}
            onChecking={props.setCheckingDomains} onError={props.setDomainError}
            disabled={running || props.loading || props.busy} />
          {!props.complete && (
            <Button variant="contained" color={running ? 'error' : 'primary'}
              startIcon={running ? <StopRounded /> : <RadarRounded />}
              onClick={props.onScan}
              disabled={props.busy || (!running && (props.checkingDomains || props.loading || !count))}
              title="Revisar enlaces en la carpeta y sus subcarpetas con los filtros actuales">
              {label}{!running && <span className="scan-count">{checked ? `${checked}/${count}` : count}</span>}
            </Button>
          )}
        </div>
      </div>
    </header>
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
        inputProps={{ 'aria-label': 'Ordenar por fecha' }}
        startAdornment={<SortRounded sx={{ fontSize: 17, mr: 0.75 }} />}>
        <MenuItem value="date-desc">Más recientes</MenuItem>
        <MenuItem value="date-asc">Más antiguos</MenuItem>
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

interface DomainProps {
  domains: { domain: string; count: number }[];
  detected: Map<string, number>;
  detectedOnly: boolean;
  selected: string | null;
  select: (domain: string | null) => void;
}

export function DomainFilters({ domains, detected, detectedOnly, selected, select }: DomainProps) {
  const [expanded, setExpanded] = useState(false);
  if (!domains.length && !selected) return null;
  const visible = expanded ? domains : domains.slice(0, 5);
  const showSelected = selected && !visible.some(item => item.domain === selected);
  return (
    <div className="domain-filters" role="group" aria-label="Filtrar por dominio">
      <button type="button" aria-pressed={!selected} onClick={() => select(null)}>Todos</button>
      {showSelected && (
        <button type="button" aria-pressed onClick={() => select(null)}>{selected}<Close /></button>
      )}
      {visible.map(({domain, count}) => (
        <button type="button" key={domain} aria-pressed={selected === domain}
          title={detectedOnly ? `${detected.get(domain)} caídos de ${count}` : domain}
          onClick={() => select(domain === selected ? null : domain)}>
          <span className="ellipsis">{domain}</span><span>{detectedOnly ? detected.get(domain) : count}</span>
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
