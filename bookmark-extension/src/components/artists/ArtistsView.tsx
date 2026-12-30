import { useMemo, useState } from 'react';
import { Alert, Button, CircularProgress, LinearProgress, TextField } from '@mui/material';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import PeopleOutlineRounded from '@mui/icons-material/PeopleOutlineRounded';
import PersonAddAltRounded from '@mui/icons-material/PersonAddAltRounded';
import { useAppSelector } from '../../store/hooks';
import { formArtists, groupInfo, groupSettings, type ArtistGroup } from '../../utils/artists';
import { directoryRows, emptyFilters, filterDirectory, type ArtistSort } from '../../utils/artistDirectory';
import { DomainFilters } from '../LibraryToolbar';
import BookmarkCard, { type CardOptions } from '../BookmarkCard';
import { ArtistGrid } from './ArtistGrid';
import { ArtistFilters, OfficialDomains } from './ArtistSettings';
import '../../theme/artists.css';

interface Props {
  cards: CardOptions;
  group: ArtistGroup;
  query: string;
  clearQuery: () => void;
}

export default function ArtistsView({ cards, group, query, clearQuery }: Props) {
  const { loading, error, pageSize } = useAppSelector(state => state.bookmarks);
  const { index, source, controls, failure, dismissError, ready, active } = cards.directory;
  const { catalog, saving, save } = controls;
  const { pending, domainCounts } = index.groups[group];
  const { profiles, folder } = source.groups[group];
  const { review } = groupSettings(catalog, group);
  const { label, folderId } = groupInfo[group];
  const [reviewOpen, setReviewOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [limit, setLimit] = useState('10');
  const [filters, setFilters] = useState(emptyFilters);
  const [order, setOrder] = useState<ArtistSort>('sites');
  const rows = useMemo(() => directoryRows(catalog, profiles, group), [catalog, profiles, group]);
  const { items, domains } = useMemo(() => filterDirectory(rows, query, filters, order),
    [rows, query, filters, order]);
  const filtered = !!query.trim() || !!filters.domain || filters.webs !== 'all' ||
    filters.posts !== 'all' || Object.values(filters.traits).some(Boolean);
  const valid = Number.isSafeInteger(Number(limit)) && Number(limit) > 0;
  const done = profiles.size - pending.length;

  async function processBatch() {
    if (!pending.length || !valid || saving) return;
    const batch = formArtists(index, Number(limit), group);
    if (await save(() => batch.catalog)) {
      const processed = batch.processed === 1 ? '1 favorito procesado' : `${batch.processed} favoritos procesados`;
      const created = batch.created === 1 ? '1 artista nuevo' : `${batch.created} artistas nuevos`;
      setNotice(`${processed} · ${created} · ${batch.unresolved} por revisar`);
    }
  }

  if (error || (!ready && failure)) return <Alert severity="error">{error || failure}</Alert>;
  if (!ready || loading) return <div className="empty-state"><CircularProgress aria-label="Cargando artistas" /></div>;

  if (!folder) return (
    <>
      <div className="library-heading"><h1>Artistas · {label}</h1></div>
      <Alert severity="warning">No se encontró la carpeta {folderId} ni Barra de favoritos/{group}. Verifica la carpeta y actualiza los favoritos.</Alert>
    </>
  );

  return (
    <>
      <div className="library-heading">
        <h1>Artistas · {label}</h1>
        <span className="artist-source">Carpeta · {folder.title} · {profiles.size === 1 ? '1 favorito' : `${profiles.size} favoritos`}</span>
      </div>
      <OfficialDomains {...controls} group={group} counts={domainCounts} pageSize={pageSize} />
      <form className="scan-panel" onSubmit={event => { event.preventDefault(); void processBatch(); }}>
        <div className="scan-detail" role="status">
          <strong>{done} de {profiles.size} {profiles.size === 1 ? 'procesado' : 'procesados'}</strong>
          <span>{pending.length ? `${pending.length} pendiente${pending.length === 1 ? '' : 's'}`
            : profiles.size ? 'Al día' : 'Sin webs en esta carpeta'}</span>
        </div>
        <div className="scan-actions">
          <TextField size="small" label="NumArt" type="number" value={limit} disabled={saving}
            inputProps={{ min: 1, step: 1 }} onChange={event => setLimit(event.target.value)}
            sx={{ width: 108 }} error={!valid} helperText={!valid ? 'Entero positivo' : ''} />
          <Button variant="contained" type="submit" startIcon={<PersonAddAltRounded />}
            disabled={saving || !valid || !pending.length}>Formar artistas</Button>
        </div>
        <LinearProgress variant="determinate" aria-label="Progreso de formación" value={profiles.size ? done * 100 / profiles.size : 0} />
      </form>
      {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}
      {failure && !active && <Alert severity="error" onClose={dismissError}>{failure}</Alert>}
      {review.length > 0 && (
        <details className="artist-panel" onToggle={event => setReviewOpen(event.currentTarget.open)}>
          <summary><ExpandMoreRounded />Nombres por revisar <span>{review.length}</span></summary>
          {reviewOpen && <div className="artist-panel-body">
            <ArtistGrid title="Perfiles" size={pageSize} items={review} render={site => (
              <BookmarkCard key={site.id} bookmark={profiles.get(site.id)!} cards={cards} />
            )} />
          </div>}
        </details>
      )}
      <ArtistFilters {...controls} group={group} filters={filters} setFilters={setFilters} filtered={filtered}
        order={order} setOrder={setOrder} clear={() => { clearQuery(); setFilters(emptyFilters); }} />
      <DomainFilters domains={domains} selected={filters.domain} label="Filtrar artistas por dominio"
        select={domain => setFilters({ ...filters, domain })} />
      <ArtistGrid key={JSON.stringify([filters, query, order])} title="Listado de artistas" size={pageSize} items={items}
        render={row => <BookmarkCard key={row.artist.id} bookmark={row.sites[0]} cards={cards} summary={row} />}>
        <div className="empty-state">
          <PeopleOutlineRounded />
          <strong>{filtered ? 'No hay artistas con estos filtros' : 'Aún no hay artistas'}</strong>
          {!!pending.length && !filtered && <span>Elige cuántos favoritos procesar y pulsa «Formar artistas».</span>}
        </div>
      </ArtistGrid>
    </>
  );
}
