import { useMemo, useState } from 'react';
import { Alert, CircularProgress } from '@mui/material';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import PeopleOutlineRounded from '@mui/icons-material/PeopleOutlineRounded';
import { useAppSelector } from '../../store/hooks';
import { artistGroups, groupInfo, groupsInScope, type ArtistScope } from '../../utils/artists';
import { directoryRows, emptyFilters, filterDirectory, type ArtistSort } from '../../utils/artistDirectory';
import { DomainFilters } from '../LibraryToolbar';
import BookmarkCard, { type CardOptions } from '../BookmarkCard';
import { ArtistGrid } from './ArtistGrid';
import { ArtistFilters, ExcludedNames, OfficialDomains } from './ArtistSettings';
import '../../theme/artists.css';

interface Props {
  cards: CardOptions;
  query: string;
  clearQuery: () => void;
}

export default function ArtistsView({ cards, query, clearQuery }: Props) {
  const { loading, error, pageSize } = useAppSelector(state => state.bookmarks);
  const { index, source, controls, failure, audit, dismissError, ready, active } = cards.directory;
  const { catalog } = controls;
  const [scope, setScope] = useState<ArtistScope>('art');
  const groups = useMemo(() => groupsInScope(scope), [scope]);
  const profiles = scope === 'all' ? source.profiles : source.groups[scope].profiles;
  const pending = artistGroups.reduce((sum, group) => sum + index.groups[group].pending.length, 0);
  const review = useMemo(() => artistGroups.flatMap(group => index.groups[group].review), [index]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [filters, setFilters] = useState(emptyFilters);
  const [order, setOrder] = useState<ArtistSort>('sites');
  const rows = useMemo(() => directoryRows(catalog, source.profiles, scope, source.profileGroups), [catalog, source, scope]);
  const { items, domains } = useMemo(() => filterDirectory(rows, query, filters, order),
    [rows, query, filters, order]);
  const filtered = !!query.trim() || !!filters.domain || Object.values(filters.traits).some(Boolean);

  function changeScope(next: ArtistScope) {
    setScope(next);
    setFilters(emptyFilters);
  }

  if (error || (!ready && failure)) return <Alert severity="error">{error || failure}</Alert>;
  if (!ready || loading) return <div className="empty-state"><CircularProgress aria-label="Cargando artistas" /></div>;

  return (
    <>
      <div className="library-heading">
        <h1>Artistas</h1>
        <span className="artist-source">{groups.map(group => source.groups[group].folder?.title || group).join(' y ')}
          {' · '}{profiles.size === 1 ? '1 favorito' : `${profiles.size} favoritos`}</span>
      </div>
      <div className="artist-source" role="status">
        {!audit ? 'Comprobando el registro automático…' : audit.error ? 'Revisión automática interrumpida'
          : `Última revisión automática · ${new Date(audit.checkedAt).toLocaleString('es-MX')}`}
        {' · '}{pending === 1 ? '1 favorito sin procesar' : `${pending} favoritos sin procesar`} en art y artH
      </div>
      {audit?.error && <Alert severity="warning">{audit.error}</Alert>}
      {groups.map(group => !source.groups[group].folder && (
        <Alert key={group} severity="warning">No se encontró la carpeta {groupInfo[group].folderId} ni Barra de favoritos/{group}.
          Verifica la carpeta y actualiza los favoritos.</Alert>
      ))}
      <OfficialDomains {...controls} counts={source.domainCounts} pageSize={pageSize} />
      <ExcludedNames {...controls} groups={groups} />
      {failure && !active && <Alert severity="error" onClose={dismissError}>{failure}</Alert>}
      {review.length > 0 && (
        <details className="artist-panel" onToggle={event => setReviewOpen(event.currentTarget.open)}>
          <summary><ExpandMoreRounded />Perfiles revisados sin asignar <span>{review.length}</span></summary>
          {reviewOpen && <div className="artist-panel-body">
            <p>El nombre falta, está descartado o coincide con varias fichas. Se volverán a revisar automáticamente.
              Puedes usar «Asignar nombre» para vincular el perfil.</p>
            <ArtistGrid title="Perfiles de art y artH" size={pageSize} items={review} render={site => (
              <BookmarkCard key={site.id} bookmark={source.profiles.get(site.id)!} cards={cards} />
            )} />
          </div>}
        </details>
      )}
      <ArtistFilters key={scope} {...controls} groups={groups} rows={rows} scope={scope} setScope={changeScope}
        filters={filters} setFilters={setFilters} filtered={filtered}
        order={order} setOrder={setOrder} clear={() => { clearQuery(); setFilters(emptyFilters); }} />
      <DomainFilters domains={domains} selected={filters.domain} label="Filtrar artistas por dominio"
        select={domain => setFilters({ ...filters, domain })} />
      <ArtistGrid key={JSON.stringify([scope, filters, query, order])} title="Listado de artistas" size={pageSize} items={items}
        render={row => <BookmarkCard key={row.artist.id} bookmark={row.sites[0]} cards={cards} summary={row} />}>
        <div className="empty-state">
          <PeopleOutlineRounded />
          <strong>{filtered ? 'No hay artistas con estos filtros' : 'Aún no hay artistas'}</strong>
        </div>
      </ArtistGrid>
    </>
  );
}
