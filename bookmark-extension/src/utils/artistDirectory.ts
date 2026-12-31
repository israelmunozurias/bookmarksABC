import { artistGroup, matchesArtist, officialSites, type ArtistCatalog, type ArtistGroup, type ArtistScope } from './artists';
import type { Bookmark } from '../types/bookmark';

export interface DirectoryFilters {
  domain: string | null;
  traits: Record<string, string>;
}

export type ArtistSort = 'sites' | 'sites-asc' | 'posts' | 'posts-asc' | 'name';

export const emptyFilters: DirectoryFilters = { domain: null, traits: {} };

export function directoryRows(
  catalog: ArtistCatalog, profiles: Map<string, Bookmark>, scope: ArtistScope = 'all',
  profileGroups?: ReadonlyMap<string, ArtistGroup>,
) {
  return Array.from(catalog.artists.values()).filter(artist => artist.sites.length &&
    (scope === 'all' || artistGroup(artist, profileGroups) === scope)).map(artist => {
    const sites = officialSites(artist, profiles, catalog.domains);
    const domains = new Set(sites.map(site => site.domain!));
    return { artist, sites, domains };
  });
}

export function filterDirectory(
  rows: ReturnType<typeof directoryRows>, query: string, filters: DirectoryFilters, order: ArtistSort,
) {
  const counts = new Map<string, number>();
  const items = rows.filter(({ artist, domains }) => {
    if (!matchesArtist(artist, query.trim(), filters.traits)) return false;
    // Count distinct artists before applying the selected domain so the other
    // domain filters remain available, including secondary websites.
    for (const host of domains) counts.set(host, (counts.get(host) ?? 0) + 1);
    return !filters.domain || domains.has(filters.domain);
  });
  const bySites = order === 'sites' || order === 'sites-asc';
  const direction = order === 'sites-asc' || order === 'posts-asc' ? 1 : -1;
  items.sort((a, b) => {
    const difference = bySites ? a.sites.length - b.sites.length : a.artist.posts.length - b.artist.posts.length;
    if (order !== 'name' && difference) return direction * difference;
    return a.artist.name.localeCompare(b.artist.name, 'es');
  });
  const domains = Array.from(counts, ([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain, 'es'));
  return { items, domains };
}
