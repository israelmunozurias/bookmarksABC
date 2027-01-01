import type { Bookmark, FolderNode } from '../types/bookmark';
import { getFolderAndDescendantIds } from './bookmarkUtils';
import { artistKey, artistNameFromTitle, extractArtistName, normalizeText, postMatcher } from './artistNames';

export type BookmarkRef = Pick<Bookmark, 'id' | 'url' | 'title'>;
export type ArtistPost = BookmarkRef & { manual?: boolean };

export const artistGroups = ['art', 'artH'] as const;
export type ArtistGroup = typeof artistGroups[number];
export type ArtistScope = ArtistGroup | 'all';
export const defaultNameCleanupRules = ["'s HD"] as const;

export function groupsInScope(scope: ArtistScope): readonly ArtistGroup[] {
  return scope === 'all' ? artistGroups : [scope];
}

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

export function artistGroup(
  { id, sites }: Pick<Artist, 'id'> & Partial<Pick<Artist, 'sites'>>,
  profileGroups?: ReadonlyMap<string, ArtistGroup>,
): ArtistGroup {
  // Indexed sites are live and all belong to the same folder tree. The ID
  // still identifies the saved group before indexing or if its folder is absent.
  const group = sites?.length ? profileGroups?.get(sites[0].id) : undefined;
  return group ?? (id.startsWith('h:') ? 'artH' : 'art');
}

export interface Artist {
  id: string;
  name: string;
  traits: Record<string, string>;
  sites: BookmarkRef[];
  primaryUrl?: string;
  posts: ArtistPost[];
}

interface OfficialDomains {
  domains: string[];
  // Older catalogs ranked the first ten automatically. Once the user makes
  // a choice, remember the actual size of the selected prefix, including zero.
  primaryCount?: number;
  // 'manual' is read only when migrating the previous arrow-based order.
  domainOrder?: 'count' | 'primary' | 'manual';
}

interface ArtistSettings {
  fields: string[];
  review: BookmarkRef[];
  excludedNames?: string[];
}

export interface ArtistCatalog extends ArtistSettings, OfficialDomains {
  revision: number;
  artists: Map<string, Artist>;
  directoryExclusions?: string[];
  nameCleanupRules?: string[];
  // Only older catalogs have a second domain list.
  men?: ArtistSettings & Partial<OfficialDomains>;
}

function defaultSettings(): ArtistSettings {
  return { fields: ['Sexo', 'Piel', 'Años'], review: [] };
}

export function emptyCatalog(): ArtistCatalog {
  return { revision: 0, domains: [], domainOrder: 'count', directoryExclusions: [],
    nameCleanupRules: [...defaultNameCleanupRules],
    ...defaultSettings(), artists: new Map() };
}

// Start a fresh artist registration while preserving priorities, rules and fields.
export function clearArtistCatalog(catalog: ArtistCatalog): ArtistCatalog {
  const men = catalog.men && {
    ...catalog.men,
    review: [],
  };
  return {
    ...catalog,
    artists: new Map(),
    review: [],
    men,
  };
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
    return { folder, ids, profiles: new Map<string, Bookmark>() };
  }
  const groups = { art: findGroup('art'), artH: findGroup('artH') };
  const artistFolderIds = new Set([...groups.art.ids, ...groups.artH.ids]);
  const domainCounts = new Map<string, number>();
  const profiles = new Map<string, Bookmark>();
  const profileGroups = new Map<string, ArtistGroup>();
  const profileUrls = new Set<string>();
  const other = new Map<string, Bookmark>();
  const byUrl = new Map<string, Bookmark>();
  for (const item of bookmarks) {
    if (!item.httpOrigin || !item.domain || item.isDead) continue;
    const group = groups.artH.ids.has(item.folderId) ? 'artH' : groups.art.ids.has(item.folderId) ? 'art' : null;
    if (group) {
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
  return { groups, artistFolderIds, profiles, profileGroups, profileUrls, other, byUrl, domainCounts };
}

export type ArtistSources = ReturnType<typeof artistSources>;

export const primaryDomainLimit = 10;

export function primaryDomainCount(catalog: OfficialDomains) {
  return Math.min(catalog.primaryCount ?? primaryDomainLimit, primaryDomainLimit, catalog.domains.length);
}

function orderDomains(
  domains: string[], order: ArtistCatalog['domainOrder'], counts: Map<string, number>,
  selected = primaryDomainLimit, lostHosts?: Set<string>,
) {
  const fixed = order === 'primary' ? selected : 0;
  const rest = domains.slice(fixed);
  const top = domains.slice(0, fixed).filter(domain => {
    // A domain that lost its last bookmark yields its place to the strongest
    // remaining one. Keep configured rules that never had any bookmarks.
    if (counts.has(domain) || !lostHosts?.size) return true;
    for (const host of lostHosts) {
      if (host === domain || host.endsWith('.' + domain)) {
        rest.push(domain);
        return false;
      }
    }
    return true;
  });
  rest.sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
  return [...top, ...rest];
}

export function promoteDomain(catalog: ArtistCatalog, domain: string, counts: Map<string, number>): ArtistCatalog {
  const count = primaryDomainCount(catalog);
  if (catalog.domains.indexOf(domain) < count) return catalog;
  if (count >= primaryDomainLimit) throw new Error('Ya hay 10 webs principales. Quita una de las principales antes de agregar otra.');
  const promoted = [domain, ...catalog.domains.filter(item => item !== domain)];
  return { ...catalog, domains: orderDomains(promoted, 'primary', counts, count + 1),
    domainOrder: 'primary', primaryCount: count + 1 };
}

export function demoteDomain(catalog: ArtistCatalog, domain: string, counts: Map<string, number>): ArtistCatalog {
  const count = primaryDomainCount(catalog);
  const index = catalog.domains.indexOf(domain);
  if (index < 0 || index >= count) return catalog;
  const domains = [...catalog.domains.filter(item => item !== domain), domain];
  return { ...catalog, domains: orderDomains(domains, 'primary', counts, count - 1),
    domainOrder: 'primary', primaryCount: count - 1 };
}

export function movePrimaryDomain(catalog: ArtistCatalog, domain: string, direction: -1 | 1): ArtistCatalog {
  const primaryCount = primaryDomainCount(catalog);
  const index = catalog.domains.indexOf(domain);
  const target = index + direction;
  if (index < 0 || index >= primaryCount || target < 0 || target >= primaryCount) return catalog;
  const domains = [...catalog.domains];
  [domains[index], domains[target]] = [domains[target], domains[index]];
  return { ...catalog, domains, domainOrder: 'primary', primaryCount };
}

export function filterOfficialDomains(domains: string[], query: string, primaryCount = primaryDomainLimit) {
  const filter = query.trim().toLowerCase();
  // Position and eligibility belong to the entire shared list, even on a filtered page.
  return domains.map((domain, index) => ({ domain, rank: index + 1, principal: index < primaryCount }))
    .filter(item => item.domain.includes(filter));
}

// Older catalogs only stored the list. Keep the order if it differs from
// the order of first appearance used by the original batch processor.
function previousOrder(domains: string[], profiles: Map<string, Bookmark>, pending: Map<string, Bookmark>) {
  const original = new Set<string>();
  for (const item of profiles.values()) {
    if (!pending.has(item.id)) original.add(item.domain!);
  }
  return original.size === domains.length && [...original].every((host, i) => host === domains[i])
    ? 'count' : 'primary';
}

function reference({ id, title, url }: BookmarkRef): BookmarkRef {
  return { id, title, url };
}

// Chrome remains the source of truth. An edited profile goes back into the queue.
// Keep the original references for unchanged rows to avoid rewriting the database.
function currentRefs(refs: BookmarkRef[], source: Map<string, Bookmark>, lostHosts?: Set<string>) {
  const current = refs.filter(ref => {
    const bookmark = source.get(ref.id);
    if (lostHosts && !bookmark) lostHosts.add(new URL(ref.url).hostname);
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
  const seenDomains = new Set<string>();
  const lostHosts = new Set<string>();
  let domainOrder = saved.domainOrder === 'manual' ? 'primary' : saved.domainOrder;

  function indexGroup(group: ArtistGroup) {
    const { profiles, folder } = source.groups[group];
    const missing = folder ? lostHosts : undefined;
    const settings = groupSettings(saved, group);
    const pending = new Map(profiles);
    const review = currentRefs(settings.review, profiles, missing);
    const namesByUrl = new Map<string, string>();
    function processed(site: BookmarkRef) {
      pending.delete(site.id);
      seenDomains.add(profiles.get(site.id)!.domain!);
    }
    review.forEach(processed);
    for (const artist of saved.artists.values()) {
      if (artistGroup(artist) !== group) continue;
      const sites = currentRefs(artist.sites, profiles, missing);
      const primaryUrl = artist.primaryUrl && sites.some(site => site.url === artist.primaryUrl)
        ? artist.primaryUrl : undefined;
      const posts = currentPosts(artist.posts, source);
      // Fill the missing default in older records without replacing custom values.
      const traits = artist.traits.Sexo?.trim() ? artist.traits : { ...artist.traits, Sexo: groupInfo[group].sex };
      for (const site of sites) {
        processed(site);
        namesByUrl.set(site.url, artist.name);
      }
      artists.set(artist.id, sites === artist.sites && posts === artist.posts && traits === artist.traits &&
        primaryUrl === artist.primaryUrl ? artist : { ...artist, sites, posts, traits, primaryUrl });
    }
    if (group === 'art') domainOrder ??= previousOrder(saved.domains, profiles, pending);
    return { pending: Array.from(pending.values()), namesByUrl, review };
  }

  const groups = { art: indexGroup('art'), artH: indexGroup('artH') };
  // Retain up to ten priorities from the old lists, then rank by live counts.
  const men = groupSettings(saved, 'artH');
  const legacy = saved.men?.domains ?? [];
  const preferMen = saved.men?.domainOrder === 'manual' && domainOrder !== 'primary';
  if (preferMen) domainOrder = 'primary';
  const shared = new Set(preferMen ? [...legacy, ...saved.domains] : [...saved.domains, ...legacy]);
  const domains = orderDomains([...shared], domainOrder, source.domainCounts, saved.primaryCount, lostHosts);
  const catalog: ArtistCatalog = {
    ...saved, artists, domains, domainOrder, review: groups.art.review,
    men: { fields: men.fields, review: groups.artH.review, excludedNames: men.excludedNames },
  };
  const reviewIds = new Set([...groups.art.review, ...groups.artH.review].map(site => site.id));
  for (const artist of artists.values()) {
    if (!artist.sites.length) continue;
    const primary = officialSites(artist, source.profiles, domains)[0];
    for (const site of artist.sites) official.set(site.id, { artist, main: site.id === primary.id });
  }
  return { catalog, owners: ownersByUrl(artists.values()), official, reviewIds, groups, source, seenDomains };
}

// The index only contains live references. Persist the edits, not the effects
// of a temporarily unavailable folder or the defaults shown on legacy cards.
export function catalogForWrite(saved: ArtistCatalog, indexed: ArtistCatalog, next: ArtistCatalog): ArtistCatalog {
  const artists = new Map(next.artists);
  // A moved or edited bookmark can have a new owner while its old reference
  // is hidden from the live index. Never restore that ID to its former owner.
  const assigned = new Set<string>();
  for (const [id, artist] of next.artists) {
    if (indexed.artists.get(id)?.sites !== artist.sites) {
      for (const site of artist.sites) assigned.add(site.id);
    }
  }
  for (const group of artistGroups) {
    const { review } = groupSettings(next, group);
    if (review !== groupSettings(indexed, group).review) {
      for (const site of review) assigned.add(site.id);
    }
  }
  function retained(refs: BookmarkRef[]) {
    return assigned.size && refs.some(site => assigned.has(site.id))
      ? refs.filter(site => !assigned.has(site.id)) : refs;
  }
  for (const [id, artist] of saved.artists) {
    if (indexed.artists.get(id) !== next.artists.get(id)) continue;
    const sites = retained(artist.sites);
    if (sites === artist.sites) artists.set(id, artist);
    else {
      const primaryUrl = sites.some(site => site.url === artist.primaryUrl) ? artist.primaryUrl : undefined;
      artists.set(id, { ...artist, sites, primaryUrl });
    }
  }
  const review = next.review === indexed.review ? retained(saved.review) : next.review;
  const men = next.men && { ...next.men, review: saved.men && next.men.review === indexed.men?.review
    ? retained(saved.men.review) : next.men.review };
  return { ...next, revision: saved.revision, artists, review, men };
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

// Store one URL per artist. If it is no longer live the shared ranking wins.
export function setArtistPrimary(catalog: ArtistCatalog, id: string, url: string) {
  const artist = catalog.artists.get(id);
  if (!artist?.sites.some(site => site.url === url)) throw new Error('La web ya no pertenece a este artista.');
  if (artist.primaryUrl === url) return catalog;
  const artists = new Map(catalog.artists);
  artists.set(id, { ...artist, primaryUrl: url });
  return { ...catalog, artists };
}

export function officialSites(artist: Artist, profiles: Map<string, Bookmark>, domains: string[]) {
  // Every favorite needs a place in the artist's profile, even when Chrome
  // contains two separate bookmarks for the same URL. Only the first is main.
  const sites = artist.sites.flatMap(site => {
    const item = profiles.get(site.id);
    return item ? [item] : [];
  });
  const rank = (item: Bookmark) => item.url === artist.primaryUrl ? -1 : priority(item.domain!, domains);
  return sites.sort((a, b) => rank(a) - rank(b));
}

function assign(artists: Map<string, Artist>, sites: BookmarkRef[], name: string, group: ArtistGroup) {
  const id = artistId(name, group);
  const artist = artists.get(id) ?? { id, name, sites: [], traits: { Sexo: groupInfo[group].sex }, posts: [] };
  artists.set(id, { ...artist, sites: [...artist.sites, ...sites] });
}

type ArtistIndex = ReturnType<typeof indexArtists>;

function includeDomains(index: ArtistIndex, items: Bookmark[]) {
  const domains = [...index.catalog.domains];
  for (const item of items) {
    const domain = item.domain!;
    if (!index.seenDomains.has(domain) && priority(domain, domains) === domains.length) domains.push(domain);
  }
  return orderDomains(domains, index.catalog.domainOrder, index.source.domainCounts, index.catalog.primaryCount);
}

export function formArtists(index: ArtistIndex, limit: number, scope: ArtistScope = 'art') {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('NumArt debe ser un entero positivo.');
  let { catalog } = index;
  let unresolved = 0;
  const processed: Bookmark[] = [];
  for (const group of groupsInScope(scope)) {
    const { pending, namesByUrl } = index.groups[group];
    const batch = pending.slice(0, limit - processed.length);
    if (!batch.length) continue;
    const resolve = profileResolver(catalog, group);
    const result = processProfiles(catalog, group, batch,
      item => namesByUrl.get(item.url) ?? resolve(item));
    catalog = result.catalog;
    unresolved += result.unresolved;
    for (const item of batch) processed.push(item);
  }
  return {
    catalog: { ...catalog, domains: includeDomains(index, processed) },
    processed: processed.length, created: catalog.artists.size - index.catalog.artists.size, unresolved,
  };
}

// The index checks every live profile ID, including copies of the same URL.
// Register unprocessed bookmarks first, then use the newly known names to
// revisit unresolved profiles. A clean audit must not cause another write.
export function reconcileArtistProfiles(index: ArtistIndex): ArtistCatalog {
  const total = artistGroups.reduce((sum, group) => sum + index.groups[group].pending.length, 0);
  let catalog = total ? formArtists(index, total, 'all').catalog : index.catalog;
  for (const group of artistGroups) {
    const { review } = groupSettings(catalog, group);
    if (!review.length) continue;
    const { namesByUrl } = index.groups[group];
    const profiles = index.source.groups[group].profiles;
    const missing = review.filter(site => !index.official.has(site.id)).map(site => profiles.get(site.id)!);
    const resolve = profileResolver(catalog, group);
    const result = processProfiles(changeSettings(catalog, group, { review: [] }), group, missing,
      item => namesByUrl.get(item.url) ?? resolve(item));
    if (result.unresolved < review.length) catalog = result.catalog;
  }
  return cleanArtistNames(catalog);
}

function nameCleanupPattern(fragment: string) {
  const text = fragment.trim();
  if (!text) return null;
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/['’]/g, "['’]").replace(/\s+/g, '\\s+');
  const before = /^[\p{L}\p{N}]/u.test(text) ? '(^|[^\\p{L}\\p{N}])' : '';
  const after = /[\p{L}\p{N}]$/u.test(text) ? '(?![\\p{L}\\p{N}])' : '';
  return new RegExp(before + escaped + after, 'giu');
}

// Every entry to Artists starts a profile audit. Apply the saved literal
// fragments there to both older records and newly registered favorites.
export function cleanArtistNames(catalog: ArtistCatalog): ArtistCatalog {
  let cleaned = catalog;
  const patterns = [...(catalog.nameCleanupRules ?? defaultNameCleanupRules)]
    .sort((a, b) => b.length - a.length).map(nameCleanupPattern).filter((item): item is RegExp => !!item);
  if (!patterns.length) return catalog;
  for (const artist of catalog.artists.values()) {
    let name = artist.name;
    for (const pattern of patterns) {
      name = name.replace(pattern, (_match, before) => typeof before === 'string' ? before : '');
    }
    name = name.replace(/\s+/g, ' ').replace(/^[\s\-–—|:]+|[\s\-–—|:]+$/gu, '').trim();
    if (name && name !== artist.name) cleaned = updateArtist(cleaned, { ...artist, name }, true);
  }
  return cleaned;
}

// The explicit recovery action assigns every reviewed favorite from its title.
// It does not run identity matching or inspect the destination website.
export function createArtistsFromReviewedProfiles(index: ArtistIndex): ArtistCatalog {
  let catalog = index.catalog;
  for (const group of artistGroups) {
    const review = index.groups[group].review;
    if (!review.length) continue;
    const artists = new Map(catalog.artists);
    for (const site of review) {
      const item = index.source.groups[group].profiles.get(site.id);
      if (item) assign(artists, [reference(item)], artistNameFromTitle(item.title, item.id), group);
    }
    catalog = changeSettings({ ...catalog, artists }, group, { review: [] });
  }
  return catalog;
}

function excludedKeys(catalog: ArtistCatalog, group: ArtistGroup) {
  return new Set(groupSettings(catalog, group).excludedNames?.map(artistKey));
}

// A profile needs one owner, unlike a post. Prefer the extracted identity
// over incidental mentions, and leave conflicting matches for review.
function profileResolver(catalog: ArtistCatalog, group: ArtistGroup) {
  const excluded = excludedKeys(catalog, group);
  const active = [...catalog.artists.values()].filter(a => a.sites.length && artistGroup(a) === group);
  const match = postMatcher(active);
  return (item: Bookmark) => {
    const name = extractArtistName(item, excluded);
    if (name && catalog.artists.has(artistId(name, group))) return name;
    const matches = match(item);
    if (!matches.size) return name;
    if (matches.size > 1) return null;
    const [known] = matches;
    // A first name alone should not absorb a more specific full name.
    const text = normalizeText(known.name);
    if (name && !text.includes(' ') && normalizeText(name).startsWith(text + ' ')) return name;
    return known.name;
  };
}

function processProfiles(
  catalog: ArtistCatalog, group: ArtistGroup, batch: Bookmark[], resolve: (item: Bookmark) => string | null,
) {
  const settings = groupSettings(catalog, group);
  const artists = new Map(catalog.artists);
  const review = [...settings.review];
  const batchNames = new Map<string, string>();
  const additions = new Map<string, BookmarkRef[]>();
  function add(name: string, site: BookmarkRef) {
    const sites = additions.get(name) ?? [];
    sites.push(site);
    additions.set(name, sites);
  }
  for (const item of batch) {
    const name = batchNames.get(item.url) ?? resolve(item);
    if (name) {
      add(name, reference(item));
      batchNames.set(item.url, name);
    } else review.push(reference(item));
  }
  // An unresolved bookmark can have a duplicate with a useful title in a later batch.
  const remaining: BookmarkRef[] = [];
  let unresolved = 0;
  for (const [i, site] of review.entries()) {
    const name = batchNames.get(site.url);
    if (name) add(name, site);
    else {
      remaining.push(site);
      if (i >= settings.review.length) unresolved++;
    }
  }
  for (const [name, sites] of additions) assign(artists, sites, name, group);
  return {
    catalog: changeSettings({ ...catalog, artists }, group, { review: remaining }),
    processed: batch.length, created: artists.size - catalog.artists.size,
    unresolved,
  };
}

function checkedArtistId(catalog: ArtistCatalog, group: ArtistGroup, name: string) {
  const id = artistId(name, group);
  if (!id) throw new Error('Escribe un nombre para el artista.');
  if (excludedKeys(catalog, group).has(artistKey(name))) {
    throw new Error('Este nombre está descartado. Puedes volver a permitirlo en «Nombres descartados».');
  }
  return id;
}

export function assignProfile(
  catalog: ArtistCatalog, site: BookmarkRef, name: string, from?: Artist, group: ArtistGroup = 'art',
) {
  if (from) group = artistGroup(from);
  const { review } = groupSettings(catalog, group);
  checkedArtistId(catalog, group, name);
  const artists = new Map(catalog.artists);
  const matching = (from?.sites ?? review).filter(item => item.url === site.url);
  if (from) {
    const sites = from.sites.filter(item => item.url !== site.url);
    if (!sites.length) {
      return updateArtist(catalog, { ...from, name: name.trim() });
    }
    artists.set(from.id, { ...from, sites, primaryUrl: from.primaryUrl === site.url ? undefined : from.primaryUrl });
  }
  assign(artists, matching, name.trim(), group);
  return changeSettings({ ...catalog, artists }, group, { review: review.filter(item => item.url !== site.url) });
}

export function updateArtist(catalog: ArtistCatalog, artist: Artist, allowExcluded = false) {
  const id = allowExcluded ? artistId(artist.name, artistGroup(artist))
    : checkedArtistId(catalog, artistGroup(artist), artist.name);
  const target = catalog.artists.get(id);
  if (target && id !== artist.id) {
    const traits = { ...artist.traits };
    for (const [key, value] of Object.entries(target.traits)) {
      if (value.trim()) traits[key] = value;
    }
    // Keep every Chrome ID for progress, but just one post per URL.
    const sites = new Map([...target.sites, ...artist.sites].map(site => [site.id, site]));
    const posts = new Map(target.posts.map(post => [post.url, post]));
    for (const post of artist.posts) {
      if (post.manual || !posts.has(post.url)) posts.set(post.url, post);
    }
    const primaryUrl = target.sites.some(site => site.url === target.primaryUrl) ? target.primaryUrl : artist.primaryUrl;
    artist = { ...artist, traits, primaryUrl, sites: [...sites.values()], posts: [...posts.values()] };
  }
  const artists = new Map(catalog.artists);
  artists.delete(artist.id);
  artists.set(id, { ...artist, id });
  return { ...catalog, artists };
}

// A correction is additive. Only unassigned profiles from this folder are
// eligible, while a post can belong to several artists from either folder.
export async function editArtist(index: ArtistIndex, artist: Artist) {
  const { catalog, source } = index;
  const next = updateArtist(catalog, artist);
  if (artist.name === catalog.artists.get(artist.id)?.name) return next;

  const group = artistGroup(artist);
  const updated = next.artists.get(artistId(artist.name, group))!;
  const { namesByUrl, pending, review } = index.groups[group];
  const resolve = profileResolver(next, group);
  const urls = new Set(updated.sites.map(site => site.url));
  const candidates = [...pending, ...review.map(site => source.profiles.get(site.id)!)];
  for (const [i, item] of candidates.entries()) {
    if (i && i % 500 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    if (namesByUrl.has(item.url) || urls.has(item.url)) continue;
    if (artistId(resolve(item) ?? '', group) === updated.id) urls.add(item.url);
  }
  const found = candidates.filter(item => urls.has(item.url));
  const posts = await findArtistPosts(updated, source, true);
  next.artists.set(updated.id, { ...updated, sites: [...updated.sites, ...found.map(reference)], posts });
  if (!found.length) return next;
  next.domains = includeDomains(index, found);
  return changeSettings(next, group, { review: review.filter(site => !urls.has(site.url)) });
}

export function matchesArtist(artist: Artist, query: string, filters: Record<string, string>) {
  const text = normalizeText(query);
  return (!query || (!!text && normalizeText(artist.name).includes(text)) ||
    artist.sites.some(site => site.url.toLowerCase().includes(query.toLowerCase()))) &&
    Object.entries(filters).every(([key, value]) => !value || artist.traits[key] === value);
}

// The detail dialog and the directory use the same search. Index all requested
// names together so a directory search only walks the Library once.
async function findPostsForArtists(artists: Artist[], source: ArtistSources, keepExisting = false) {
  const searches = artists.map(artist => {
    const posts = currentPosts(artist.posts, source).filter(post => keepExisting || post.manual);
    return { artist, name: artist.name, posts, urls: new Set(posts.map(post => post.url)) };
  });
  if (!searches.length) return searches;
  const matches = postMatcher(searches);
  let visited = 0;
  for (const item of source.other.values()) {
    if (++visited % 500 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    if (source.profileUrls.has(item.url)) continue;
    for (const { posts, urls } of matches(item)) {
      if (urls.has(item.url)) continue;
      posts.push(reference(item));
      urls.add(item.url);
    }
  }
  return searches;
}

export async function findArtistPosts(artist: Artist, source: ArtistSources, keepExisting = false) {
  const [result] = await findPostsForArtists([artist], source, keepExisting);
  return result.posts;
}

export async function refreshArtistDetails(index: ArtistIndex, selected?: Artist) {
  const { source } = index;
  const catalog = selected ? index.catalog : reconcileArtistProfiles(index);
  const active: Artist[] = [];
  const totals = { artists: 0, sites: 0, videoLinks: 0 };
  for (const artist of selected ? [selected] : catalog.artists.values()) {
    const sites = officialSites(artist, source.profiles, catalog.domains);
    if (!sites.length) continue;
    active.push(artist);
    totals.sites += sites.length;
  }
  totals.artists = active.length;
  let updated: Map<string, Artist> | undefined;
  for (const { artist, posts } of await findPostsForArtists(active, source)) {
    totals.videoLinks += posts.length;
    if (artist.posts.length === posts.length && posts.every((post, i) => {
      const previous = artist.posts[i];
      return previous.id === post.id && previous.url === post.url &&
        previous.title === post.title && previous.manual === post.manual;
    })) continue;
    updated ??= new Map(catalog.artists);
    updated.set(artist.id, { ...artist, posts });
  }
  return { catalog: updated ? { ...catalog, artists: updated } : catalog, totals };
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

// The rejected label is not a reason to change the type of any bookmark.
// Resolve its profiles first so new names can also match the released posts.
export async function rejectArtist(index: ArtistIndex, artist: Artist) {
  const { catalog, source } = index;
  const group = artistGroup(artist);
  const artists = new Map(catalog.artists);
  artists.delete(artist.id);
  const excludedNames = [...(groupSettings(catalog, group).excludedNames ?? []), artist.name];
  const next = changeSettings({ ...catalog, artists }, group, { excludedNames });
  const urls = new Set(artist.sites.map(site => site.url));
  const duplicates = index.groups[group].pending.filter(item => urls.has(item.url));
  const sites = [...artist.sites.map(site => source.profiles.get(site.id)!), ...duplicates];
  const batch = processProfiles(next, group, sites, profileResolver(next, group));
  if (!artist.posts.length) return { ...batch, linkedPosts: 0 };

  // Include all copies because their titles and categories can differ.
  const released = new Set(artist.posts.map(post => post.url));
  const posts: Bookmark[] = [];
  for (const item of source.other.values()) {
    if (released.has(item.url)) posts.push(item);
  }
  const { links, catalog: relinked } = (await discoverPosts(posts, batch.catalog, source, { recheck: true }))!;
  const linkedPosts = new Set(posts.filter(post => links.has(post.id)).map(post => post.url)).size;
  return { ...batch, catalog: relinked, linkedPosts };
}

// Ordinary Library searches skip known URLs. When a name is rejected we
// explicitly revisit them, retaining all other owners and their manual links.
export function linkSearchPosts(
  items: Bookmark[], catalog: ArtistCatalog, source: ArtistSources, signal: AbortSignal,
  known?: Map<string, Artist[]>,
) {
  return discoverPosts(items, catalog, source, { signal, known });
}

// Background audits cover the entire library, including URLs that already
// belong to another artist. New profiles can reveal another valid owner.
export async function reconcileArtistPosts(catalog: ArtistCatalog, source: ArtistSources) {
  const result = await discoverPosts([...source.other.values()], catalog, source, { recheck: true });
  return result!.catalog;
}

async function discoverPosts(
  items: Bookmark[], catalog: ArtistCatalog, source: ArtistSources,
  { signal, known = ownersByUrl(catalog.artists.values()), recheck = false }:
    { signal?: AbortSignal; known?: Map<string, Artist[]>; recheck?: boolean },
) {
  if (signal?.aborted) return null;
  const active = Array.from(catalog.artists.values()).filter(artist => artist.sites.length);
  const links = new Map<string, Artist[]>();
  if (!active.length) return { links, catalog };

  let match: ReturnType<typeof postMatcher<Artist>> | undefined;
  const discovered = new Map<string, Set<Artist>>();
  const additions = new Map<Artist, BookmarkRef[]>();

  for (let i = 0; i < items.length; i++) {
    if (i && i % 300 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    if (signal?.aborted) return null;
    const item = items[i];
    if (!canAssignPost(item, source)) continue;
    if (!recheck && known.has(item.url)) continue;
    match ??= postMatcher(active);
    const owners = discovered.get(item.url) ?? new Set(known.get(item.url));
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
    const owners = discovered.get(item.url);
    const existing = known.get(item.url);
    if (owners) links.set(item.id, [...owners].sort((a, b) => a.name.localeCompare(b.name, 'es')));
    else if (existing) links.set(item.id, existing);
  }

  if (!additions.size) return { links, catalog };
  const artists = new Map(catalog.artists);
  for (const [artist, posts] of additions) {
    artists.set(artist.id, { ...artist, posts: [...artist.posts, ...posts] });
  }
  return { links, catalog: { ...catalog, artists } };
}
