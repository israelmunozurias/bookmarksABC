import type { Bookmark, FolderNode } from '../types/bookmark';
import { getFolderAndDescendantIds } from './bookmarkUtils';
import { artistKey, extractArtistName, normalizeText, postMatcher } from './artistNames';

export type BookmarkRef = Pick<Bookmark, 'id' | 'url' | 'title'>;
export type ArtistPost = BookmarkRef & { manual?: boolean };

export const artistGroups = ['art', 'artH'] as const;
export type ArtistGroup = typeof artistGroups[number];
export const groupInfo = {
  art: { folderId: '62150', sex: 'Mujer', label: 'Mujeres' },
  artH: { folderId: '66795', sex: 'Hombre', label: 'Hombres' },
};

// Old artist IDs only contain letters and digits. Keep their links intact and
// reserve a separate namespace for names that also appear in artH.
export function artistId(name: string, group: ArtistGroup) {
  const key = artistKey(name);
  return key && group === 'artH' ? 'h:' + key : key;
}

export function artistGroup({ id }: Pick<Artist, 'id'>): ArtistGroup {
  return id.startsWith('h:') ? 'artH' : 'art';
}

export interface Artist {
  id: string;
  name: string;
  traits: Record<string, string>;
  sites: BookmarkRef[];
  posts: ArtistPost[];
}

interface ArtistSettings {
  domains: string[];
  domainOrder?: 'count' | 'manual';
  fields: string[];
  review: BookmarkRef[];
}

export interface ArtistCatalog extends ArtistSettings {
  revision: number;
  artists: Map<string, Artist>;
  men?: ArtistSettings;
}

function defaultSettings(): ArtistSettings {
  return { domains: [], domainOrder: 'count', fields: ['Sexo', 'Piel', 'Años'], review: [] };
}

export function emptyCatalog(): ArtistCatalog {
  return { revision: 0, ...defaultSettings(), artists: new Map() };
}

export function groupSettings(catalog: ArtistCatalog, group: ArtistGroup): ArtistSettings {
  return group === 'art' ? catalog : catalog.men ?? defaultSettings();
}

export function changeSettings(catalog: ArtistCatalog, group: ArtistGroup, changes: Partial<ArtistSettings>): ArtistCatalog {
  return group === 'art' ? { ...catalog, ...changes }
    : { ...catalog, men: { ...groupSettings(catalog, group), ...changes } };
}

export function artistSources(bookmarks: Bookmark[], folders: FolderNode[], barId: string) {
  function findGroup(group: ArtistGroup) {
    const folder = folders.find(item => item.id === groupInfo[group].folderId) ??
      folders.find(item => item.parentId === barId && item.title.trim().toLowerCase() === group.toLowerCase());
    const ids = folder ? getFolderAndDescendantIds(folders, folder.id) : new Set<string>();
    return { folder, ids, profiles: new Map<string, Bookmark>(), domainCounts: new Map<string, number>() };
  }
  const groups = { art: findGroup('art'), artH: findGroup('artH') };
  const profiles = new Map<string, Bookmark>();
  const profileGroups = new Map<string, ArtistGroup>();
  const profileUrls = new Set<string>();
  const other = new Map<string, Bookmark>();
  const byUrl = new Map<string, Bookmark>();
  for (const item of bookmarks) {
    if (!item.httpOrigin || !item.domain || item.isDead) continue;
    const group = groups.artH.ids.has(item.folderId) ? 'artH' : groups.art.ids.has(item.folderId) ? 'art' : null;
    if (group && !item.notArtist) {
      const { domainCounts } = groups[group];
      groups[group].profiles.set(item.id, item);
      profileGroups.set(item.id, group);
      profiles.set(item.id, item);
      profileUrls.add(item.url);
      // Domain rules also cover subdomains. Counting uses the existing Chrome
      // metadata and never runs name extraction on pending bookmarks.
      let domain = item.domain;
      while (domain) {
        domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
        const dot = domain.indexOf('.');
        if (dot < 0) break;
        domain = domain.slice(dot + 1);
      }
    } else {
      other.set(item.id, item);
      if (!byUrl.has(item.url)) byUrl.set(item.url, item);
    }
  }
  return { groups, profiles, profileGroups, profileUrls, other, byUrl };
}

export type ArtistSources = ReturnType<typeof artistSources>;

function orderDomains(domains: string[], order: ArtistCatalog['domainOrder'], counts: Map<string, number>) {
  if (order === 'manual') return domains;
  return [...domains].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
}

// Older catalogs only stored the list. Keep the order if it differs from
// the order of first appearance used by the original batch processor.
function previousOrder(domains: string[], profiles: Map<string, Bookmark>, pending: Map<string, Bookmark>) {
  const original = new Set<string>();
  for (const item of profiles.values()) {
    if (!pending.has(item.id)) original.add(item.domain!);
  }
  return original.size === domains.length && [...original].every((host, i) => host === domains[i])
    ? 'count' : 'manual';
}

function reference({ id, title, url }: BookmarkRef): BookmarkRef {
  return { id, title, url };
}

// Chrome remains the source of truth. An edited profile goes back into the queue.
// Keep the original references for unchanged rows to avoid rewriting the database.
function currentRefs(refs: BookmarkRef[], source: Map<string, Bookmark>) {
  const current = refs.filter(ref => {
    const bookmark = source.get(ref.id);
    return bookmark?.url === ref.url && bookmark.title === ref.title;
  });
  return current.length === refs.length ? refs : current;
}

// Posts belong to a URL. Keep a manual assignment across title edits and
// fall back to another live bookmark if one copy of the URL was deleted.
function currentPosts(posts: ArtistPost[], source: ArtistSources) {
  const live: ArtistPost[] = [];
  for (const post of posts) {
    if (source.profileUrls.has(post.url)) continue;
    const original = source.other.get(post.id);
    const item = original?.url === post.url ? original : source.byUrl.get(post.url);
    if (item) live.push(item.id === post.id && item.title === post.title
      ? post : { ...post, ...reference(item) });
  }
  return live.length === posts.length && live.every((item, i) => item === posts[i]) ? posts : live;
}

export function canAssignPost(item: Bookmark, source: ArtistSources) {
  return source.other.get(item.id)?.url === item.url && !source.profileUrls.has(item.url);
}

function ownersByUrl(artists: Iterable<Artist>) {
  const owners = new Map<string, Artist[]>();
  for (const artist of artists) {
    if (!artist.sites.length) continue;
    for (const { url } of artist.posts) {
      const list = owners.get(url) ?? [];
      list.push(artist);
      owners.set(url, list);
    }
  }
  for (const list of owners.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return owners;
}

export function indexArtists(saved: ArtistCatalog, source: ArtistSources) {
  const artists = new Map<string, Artist>();
  const official = new Map<string, { artist: Artist; main: boolean }>();
  let catalog = { ...saved, artists };

  function indexGroup(group: ArtistGroup) {
    const { profiles, domainCounts } = source.groups[group];
    const settings = groupSettings(saved, group);
    const pending = new Map(profiles);
    const review = currentRefs(settings.review, profiles);
    const seenDomains = new Set<string>();
    const namesByUrl = new Map<string, string>();
    function processed(site: BookmarkRef) {
      pending.delete(site.id);
      seenDomains.add(profiles.get(site.id)!.domain!);
    }
    review.forEach(processed);
    for (const artist of saved.artists.values()) {
      if (artistGroup(artist) !== group) continue;
      const sites = currentRefs(artist.sites, profiles);
      const posts = currentPosts(artist.posts, source);
      // Fill the missing default in older records without replacing custom values.
      const traits = artist.traits.Sexo?.trim() ? artist.traits : { ...artist.traits, Sexo: groupInfo[group].sex };
      for (const site of sites) {
        processed(site);
        namesByUrl.set(site.url, artist.name);
      }
      artists.set(artist.id, sites === artist.sites && posts === artist.posts && traits === artist.traits
        ? artist : { ...artist, sites, posts, traits });
    }
    const domainOrder = settings.domainOrder ?? previousOrder(settings.domains, profiles, pending);
    const domains = orderDomains(settings.domains, domainOrder, domainCounts);
    catalog = changeSettings(catalog, group, { review, domainOrder, domains });
    return { pending: Array.from(pending.values()), seenDomains, namesByUrl, domainCounts };
  }

  const groups = { art: indexGroup('art'), artH: indexGroup('artH') };
  const reviewIds = new Set([...catalog.review, ...groupSettings(catalog, 'artH').review].map(site => site.id));
  for (const artist of artists.values()) {
    if (!artist.sites.length) continue;
    const { domains } = groupSettings(catalog, artistGroup(artist));
    const primary = officialSites(artist, source.profiles, domains)[0];
    for (const site of artist.sites) official.set(site.id, { artist, main: site.url === primary.url });
  }
  return { catalog, owners: ownersByUrl(artists.values()), official, reviewIds, groups };
}

// The index only contains live references. Persist the edits, not the effects
// of a temporarily unavailable folder or the defaults shown on legacy cards.
export function catalogForWrite(saved: ArtistCatalog, indexed: ArtistCatalog, next: ArtistCatalog): ArtistCatalog {
  const artists = new Map(next.artists);
  for (const [id, artist] of saved.artists) {
    if (indexed.artists.get(id) === next.artists.get(id)) artists.set(id, artist);
  }
  const settingsChanged = next.domains !== indexed.domains || next.domainOrder !== indexed.domainOrder ||
    next.fields !== indexed.fields || next.review !== indexed.review;
  const { fields, domains, domainOrder, review } = settingsChanged ? next : saved;
  const men = indexed.men === next.men ? saved.men : next.men;
  return { revision: saved.revision, artists, fields, domains, domainOrder, review, men };
}

export function officialDomain(input: string) {
  try {
    const value = input.trim();
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    const domain = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
    if (!url.username && !url.password && domain.includes('.') &&
        domain.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(part))) return domain;
  } catch {
    // The form reports invalid input without changing the order.
  }
  return null;
}

function priority(domain: string, domains: string[]) {
  const rank = domains.findIndex(item => domain === item || domain.endsWith('.' + item));
  return rank < 0 ? domains.length : rank;
}

// The first live site is the parent, all other links belong to that same artist.
// Deriving the order prevents conflicting primary flags after a priority change.
export function officialSites(artist: Artist, profiles: Map<string, Bookmark>, domains: string[]) {
  const unique = new Map<string, Bookmark>();
  for (const site of artist.sites) {
    const item = profiles.get(site.id);
    if (item && !unique.has(item.url)) unique.set(item.url, item);
  }
  return Array.from(unique.values()).sort((a, b) => priority(a.domain!, domains) - priority(b.domain!, domains));
}

function assign(artists: Map<string, Artist>, sites: BookmarkRef[], name: string, group: ArtistGroup) {
  const id = artistId(name, group);
  const artist = artists.get(id) ?? { id, name, sites: [], traits: { Sexo: groupInfo[group].sex }, posts: [] };
  artists.set(id, { ...artist, sites: [...artist.sites, ...sites] });
}

export function formArtists(index: ReturnType<typeof indexArtists>, limit: number, group: ArtistGroup = 'art') {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('NumArt debe ser un entero positivo.');
  const { catalog } = index;
  const { pending, seenDomains, domainCounts, namesByUrl } = index.groups[group];
  const settings = groupSettings(catalog, group);
  const artists = new Map(catalog.artists);
  const review = [...settings.review];
  const domains = [...settings.domains];
  const batch = pending.slice(0, limit);
  const batchNames = new Map<string, string>();
  for (const item of batch) {
    const domain = item.domain!;
    if (!seenDomains.has(domain) && priority(domain, domains) === domains.length) domains.push(domain);
    const name = namesByUrl.get(item.url) ?? batchNames.get(item.url) ?? extractArtistName(item);
    if (name) {
      assign(artists, [reference(item)], name, group);
      batchNames.set(item.url, name);
    } else review.push(reference(item));
  }
  // An unresolved bookmark can have a duplicate with a useful title in a later batch.
  const remaining: BookmarkRef[] = [];
  let unresolved = 0;
  for (const [i, site] of review.entries()) {
    const name = batchNames.get(site.url);
    if (name) assign(artists, [site], name, group);
    else {
      remaining.push(site);
      if (i >= settings.review.length) unresolved++;
    }
  }
  return {
    catalog: changeSettings({ ...catalog, artists }, group, {
      domains: orderDomains(domains, settings.domainOrder, domainCounts), review: remaining,
    }),
    processed: batch.length, created: artists.size - catalog.artists.size,
    unresolved,
  };
}

export function assignProfile(
  catalog: ArtistCatalog, site: BookmarkRef, name: string, from?: Artist, group: ArtistGroup = 'art',
) {
  if (from) group = artistGroup(from);
  const { review } = groupSettings(catalog, group);
  const id = artistId(name, group);
  if (!id) throw new Error('Escribe un nombre para el artista.');
  const artists = new Map(catalog.artists);
  const matching = (from?.sites ?? review).filter(item => item.url === site.url);
  if (from) {
    const sites = from.sites.filter(item => item.url !== site.url);
    if (!sites.length && !artists.has(id)) {
      return updateArtist(catalog, { ...from, name: name.trim() });
    }
    artists.set(from.id, { ...from, sites });
  }
  assign(artists, matching, name.trim(), group);
  return changeSettings({ ...catalog, artists }, group, { review: review.filter(item => item.url !== site.url) });
}

export function updateArtist(catalog: ArtistCatalog, artist: Artist) {
  const id = artistId(artist.name, artistGroup(artist));
  if (!id) throw new Error('Escribe un nombre para el artista.');
  if (id !== artist.id && catalog.artists.has(id)) {
    throw new Error('Ese artista ya existe. Reasigna sus webs desde el listado de webs oficiales.');
  }
  const artists = new Map(catalog.artists);
  artists.delete(artist.id);
  artists.set(id, { ...artist, id });
  return { ...catalog, artists };
}

export function matchesArtist(artist: Artist, query: string, filters: Record<string, string>) {
  const text = normalizeText(query);
  return (!query || (!!text && normalizeText(artist.name).includes(text)) ||
    artist.sites.some(site => site.url.toLowerCase().includes(query.toLowerCase()))) &&
    Object.entries(filters).every(([key, value]) => !value || artist.traits[key] === value);
}

export async function findArtistPosts(artist: Artist, source: ArtistSources) {
  const matches = postMatcher([artist]);
  const posts = currentPosts(artist.posts, source).filter(post => post.manual);
  const urls = new Set(posts.map(post => post.url));
  let visited = 0;
  for (const item of source.other.values()) {
    if (++visited % 500 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    if (!source.profileUrls.has(item.url) && !urls.has(item.url) && matches(item).size) {
      posts.push(reference(item));
      urls.add(item.url);
    }
  }
  return posts;
}

export function addPostArtists(
  catalog: ArtistCatalog, source: ArtistSources, item: Bookmark, selected: Iterable<string>,
) {
  if (!canAssignPost(item, source)) throw new Error('El favorito ya no está disponible como post.');
  const artists = new Map(catalog.artists);
  let changed = false;
  for (const id of selected) {
    const artist = artists.get(id);
    if (!artist?.sites.length) throw new Error('El artista ya no está disponible.');
    if (artist.posts.some(post => post.url === item.url)) continue;
    artists.set(id, { ...artist, posts: [...artist.posts, { ...reference(item), manual: true }] });
    changed = true;
  }
  return changed ? { ...catalog, artists } : catalog;
}

// Search results can mention several artists. Preserve previously linked posts
// outside this search and add each new URL once per artist.
export async function linkSearchPosts(
  items: Bookmark[], catalog: ArtistCatalog, source: ArtistSources, signal: AbortSignal,
  known = ownersByUrl(catalog.artists.values()),
) {
  if (signal.aborted) return null;
  const active = Array.from(catalog.artists.values()).filter(artist => artist.sites.length);
  const links = new Map<string, Artist[]>();
  if (!active.length) return { links, catalog };

  let match: ReturnType<typeof postMatcher<Artist>> | undefined;
  const discovered = new Map<string, Set<Artist>>();
  const additions = new Map<Artist, BookmarkRef[]>();

  for (let i = 0; i < items.length; i++) {
    if (i && i % 300 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    if (signal.aborted) return null;
    const item = items[i];
    if (!canAssignPost(item, source)) continue;
    if (known.has(item.url)) continue;
    match ??= postMatcher(active);
    const owners = discovered.get(item.url) ?? new Set<Artist>();
    for (const artist of match(item)) {
      if (owners.has(artist)) continue;
      owners.add(artist);
      const posts = additions.get(artist) ?? [];
      posts.push(reference(item));
      additions.set(artist, posts);
    }
    if (owners.size) discovered.set(item.url, owners);
  }

  // Duplicate bookmarks may carry different captions. Show the same owners
  // for every occurrence, including those earlier in the result list.
  for (const item of items) {
    if (!canAssignPost(item, source)) continue;
    const existing = known.get(item.url);
    const owners = discovered.get(item.url);
    if (existing) links.set(item.id, existing);
    else if (owners) links.set(item.id, [...owners].sort((a, b) => a.name.localeCompare(b.name, 'es')));
  }

  if (!additions.size) return { links, catalog };
  const artists = new Map(catalog.artists);
  for (const [artist, posts] of additions) {
    artists.set(artist.id, { ...artist, posts: [...artist.posts, ...posts] });
  }
  return { links, catalog: { ...catalog, artists } };
}
