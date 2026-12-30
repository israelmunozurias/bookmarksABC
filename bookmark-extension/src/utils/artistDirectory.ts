import { artistGroup, groupSettings, matchesArtist, officialSites, type ArtistCatalog, type ArtistGroup } from './artists';
import type { Bookmark } from '../types/bookmark';

export interface DirectoryFilters {
  domain: string | null;
  webs: 'all' | 'one' | 'many';
  posts: 'all' | 'with' | 'without';
  traits: Record<string, string>;
}

export type ArtistSort = 'sites' | 'posts' | 'name';

export const emptyFilters: DirectoryFilters = { domain: null, webs: 'all', posts: 'all', traits: {} };

export function directoryRows(catalog: ArtistCatalog, profiles: Map<string, Bookmark>, group?: ArtistGroup) {
  return Array.from(catalog.artists.values()).filter(artist => artist.sites.length &&
    (!group || artistGroup(artist) === group)).map(artist => {
    const sites = officialSites(artist, profiles, groupSettings(catalog, artistGroup(artist)).domains);
    const domains = new Set(sites.map(site => site.domain!));
    return { artist, sites, domains };
  });
}

export function filterDirectory(
  rows: ReturnType<typeof directoryRows>, query: string, filters: DirectoryFilters, order: ArtistSort,
) {
  const counts = new Map<string, number>();
  const items = rows.filter(({ artist, sites, domains }) => {
    if (filters.webs === 'one' && sites.length !== 1) return false;
    if (filters.webs === 'many' && sites.length < 2) return false;
    if (filters.posts === 'with' && !artist.posts.length) return false;
    if (filters.posts === 'without' && artist.posts.length) return false;
    if (!matchesArtist(artist, query.trim(), filters.traits)) return false;
    // Count distinct artists before applying the selected domain so the other
    // domain filters remain available, including secondary websites.
    for (const host of domains) counts.set(host, (counts.get(host) ?? 0) + 1);
    return !filters.domain || domains.has(filters.domain);
  });
  items.sort((a, b) => {
    const difference = order === 'sites' ? b.sites.length - a.sites.length :
      order === 'posts' ? b.artist.posts.length - a.artist.posts.length : 0;
    return difference || a.artist.name.localeCompare(b.artist.name, 'es');
  });
  const domains = Array.from(counts, ([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain, 'es'));
  return { items, domains };
}
