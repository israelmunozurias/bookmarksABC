import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './loadModule.mjs';

const {
  artistSources, catalogForWrite, createArtistsFromReviewedProfiles, emptyCatalog, formArtists,
  groupInfo, groupsInScope, indexArtists, officialDomain, officialSites, cleanArtistNames,
  refreshArtistDetails, reconcileArtistProfiles, reconcileArtistPosts,
  assignProfile, updateArtist, matchesArtist, findArtistPosts, linkSearchPosts, addPostArtists,
  editArtist, rejectArtist, groupSettings, changeSettings, setArtistPrimary, filterOfficialDomains, promoteDomain,
  demoteDomain, movePrimaryDomain, primaryDomainCount,
} = await loadModule('src/utils/artists.ts');
const { directoryRows, emptyFilters, filterDirectory } = await loadModule('src/utils/artistDirectory.ts');
const { artistKey, extractArtistName } = await loadModule('src/utils/artistNames.ts');

const folders = [
  { id: 'bar', parentId: 'root', title: 'Barra de favoritos' },
  { id: 'art', parentId: 'bar', title: ' Art ' },
  { id: 'sub', parentId: 'art', title: 'Subcarpeta' },
  { id: 'another', parentId: 'other', title: 'art' },
];
function bookmark(id, title, url, folderId = 'art') {
  const { origin, hostname } = new URL(url);
  return { id, title, url, folderId, httpOrigin: origin, domain: hostname, categories: [] };
}

const profiles = [
  bookmark('a', 'Ana López (@ana) • Fotos', 'https://red.test/ana'),
  bookmark('b', 'ANA LOPEZ - Página oficial', 'https://web.test/artists/ana-lopez', 'sub'),
  bookmark('c', 'Leo Pérez | Perfil', 'https://red.test/leop'),
];
const source = artistSources(profiles, folders, 'bar');

test('background reconciliation links all posts, including already owned URLs and later artists', async () => {
  const post = bookmark('p', 'Ana López y Leo Pérez', 'https://blog.test/interview', 'bar');
  const duplicate = { ...post, id: 'copy', title: 'Entrevista de Ana López y Leo Pérez' };
  const items = [...profiles, post, duplicate];
  const all = artistSources(items, folders, 'bar');
  const first = formArtists(indexArtists(emptyCatalog(), all), 1).catalog;
  const manuallyLinked = addPostArtists(first, all, post, ['analopez']);
  const expanded = formArtists(indexArtists(manuallyLinked, all), 2).catalog;
  const linked = await reconcileArtistPosts(expanded, all);
  assert.deepEqual(indexArtists(linked, all).owners.get(post.url).map(artist => artist.id), ['analopez', 'leoperez']);
  assert.equal(linked.artists.get('analopez').posts[0].manual, true);
  assert.equal(linked.artists.get('leoperez').posts.length, 1);
  assert.equal(await reconcileArtistPosts(linked, all), linked);
  const another = bookmark('new', 'Leo Pérez', 'https://blog.test/new', 'bar');
  const refreshed = artistSources([...items, another], folders, 'bar');
  const next = await reconcileArtistPosts(indexArtists(linked, refreshed).catalog, refreshed);
  assert.equal(next.artists.get('leoperez').posts.length, 2);
});

test('finds the exact folder by ID before the path, including descendants and excluding other art folders', () => {
  const other = bookmark('d', 'Iris', 'https://ejemplo.test/iris', 'another');
  const all = [...profiles, other, { ...other, id: 'e', folderId: 'art', httpOrigin: null }];
  assert.deepEqual([...artistSources(all, folders, 'bar').profiles.keys()], ['a', 'b', 'c']);
  const exact = artistSources(all, [...folders, { id: '62150', parentId: 'bar', title: 'art' }], 'bar');
  assert.equal(exact.groups.art.folder.id, '62150');
  assert.equal(exact.profiles.size, 0);
  assert.equal(artistSources(all, folders, 'missing').profiles.size, 0);
});

test('extracts display names and profile slugs and avoids making a person out of a generic title', () => {
  const name = (title, path) => extractArtistName({ title, url: 'https://red.test/' + path });
  assert.equal(name('Ana López (@ana) • Fotos', 'ana'), 'Ana López');
  assert.equal(name('Red | Ana López', 'profiles/123'), 'Ana López');
  assert.equal(name("Ana López's photos | Red", 'profiles/123'), 'Ana López');
  assert.equal(name('Ana López en concierto | Red', 'artists/ana-lopez'), 'Ana López');
  assert.equal(name('https://red.test/artist/ana_lopez', 'artist/ana_lopez'), 'Ana Lopez');
  assert.equal(name('Red | Sitio oficial', ''), 'Red');
  assert.equal(name('Fotos de María del Río - Red', 'perfil/maria-del-rio'), 'María del Río');
  assert.equal(name('Sin título', 'models/zo%C3%AB_silva-1/'), 'Zoë Silva');
  assert.equal(name('Sin título', 'profile/1234'), null);
  assert.equal(name('Home', ''), null);
  assert.equal(artistKey('Zoë Silva'), artistKey('ZOE_SILVA'));
});

test('NumArt bounds each attempt and processed IDs survive reopening and reordering', () => {
  const items = Array.from({ length: 23 }, (_, i) => bookmark(String(i), 'Persona ' + i, 'https://red.test/' + i));
  const original = artistSources(items, folders, 'bar');
  const index = indexArtists(emptyCatalog(), original);
  for (const invalid of [0, -1, NaN, Infinity, 1.2]) assert.throws(() => formArtists(index, invalid), /NumArt/);
  const first = formArtists(index, 10);
  assert.equal(first.processed, 10);
  assert.equal(first.created, 10);
  assert.equal(index.catalog.artists.size, 0);
  const reopened = indexArtists(structuredClone(first.catalog), artistSources([...items].reverse(), folders, 'bar'));
  assert.equal(reopened.groups.art.pending.length, 13);
  const next = formArtists(reopened, 2);
  assert.equal(next.processed, 2);
  assert.equal(next.catalog.artists.size, 12);
  const last = formArtists(indexArtists(next.catalog, original), 50);
  assert.equal(last.processed, 11);
  assert.equal(formArtists(indexArtists(last.catalog, original), 10).processed, 0);
});

test('groups across batches and keeps every favorite under one artist', () => {
  const first = formArtists(indexArtists(emptyCatalog(), source), 1);
  const next = formArtists(indexArtists(first.catalog, source), 2);
  const catalog = next.catalog;
  assert.equal(next.created, 1);
  assert.equal(catalog.artists.size, 2);
  assert.deepEqual(catalog.domains, ['red.test', 'web.test']);
  const artist = catalog.artists.get('analopez');
  assert.equal(artist.name, 'Ana López');
  assert.deepEqual(officialSites(artist, source.profiles, catalog.domains).map(x => x.id), ['a', 'b']);
  assert.deepEqual(officialSites(artist, source.profiles, ['web.test']).map(x => x.id), ['b', 'a']);
  const expanded = artistSources([...profiles, { ...profiles[0], id: 'dup' }], folders, 'bar');
  const more = formArtists(indexArtists({ ...catalog, domains: ['web.test'] }, expanded), 1);
  assert.deepEqual(more.catalog.domains, ['web.test']);
  assert.deepEqual(officialSites(more.catalog.artists.get('analopez'), expanded.profiles, []).map(site => site.id),
    ['a', 'b', 'dup']);
  const listed = directoryRows(more.catalog, expanded.profiles).filter(row => row.artist.id === 'analopez');
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0].sites.map(site => site.id), ['b', 'a', 'dup']);
  const official = indexArtists(more.catalog, expanded).official;
  assert.equal(['a', 'b', 'dup'].filter(id => official.get(id).main).length, 1);
  assert.equal(indexArtists(more.catalog, expanded).groups.art.pending.length, 0);
});

test('a removed or edited site no longer wins priority and changed profiles are eligible again', () => {
  const { catalog } = formArtists(indexArtists(emptyCatalog(), source), 10);
  const changed = artistSources([{ ...profiles[0], title: 'Otra persona' }, profiles[1]], folders, 'bar');
  const index = indexArtists(catalog, changed);
  assert.deepEqual(index.groups.art.pending.map(item => item.id), ['a']);
  assert.equal(index.catalog.artists.get('analopez').sites[0].id, 'b');
  const updated = formArtists(index, 1);
  assert.ok(updated.catalog.artists.has('otrapersona'));
  assert.equal(indexArtists(updated.catalog, changed).groups.art.pending.length, 0);
});

test('manual assignment resolves an unknown name once, independently of batch progress', () => {
  const unknown = bookmark('x', 'Sin título', 'https://red.test/profile/123');
  const other = artistSources([unknown, ...profiles], folders, 'bar');
  const first = formArtists(indexArtists(emptyCatalog(), other), 1);
  assert.equal(first.unresolved, 1);
  const second = formArtists(indexArtists(first.catalog, other), 1);
  const manual = assignProfile(second.catalog, second.catalog.review[0], 'Ana Lopez');
  assert.equal(manual.review.length, 0);
  assert.equal(manual.artists.get('analopez').sites.length, 2);
  assert.equal(indexArtists(manual, other).groups.art.pending.length, 2);
});

test('manual characteristics, custom fields, combined filters and corrections are independent of the bookmark', () => {
  const { catalog } = formArtists(indexArtists(emptyCatalog(), source), 10);
  assert.deepEqual(catalog.fields, ['Sexo', 'Piel', 'Años']);
  const before = catalog.artists.get('analopez');
  const after = updateArtist(catalog, { ...before, name: 'Ana Vega', traits: { Años: '30', Técnica: 'Óleo' } });
  const artist = after.artists.get('anavega');
  assert.ok(matchesArtist(artist, 'ana', { Años: '30', Técnica: 'Óleo' }));
  assert.ok(matchesArtist(artist, 'web.test', { Años: '' }));
  assert.ok(!matchesArtist(artist, '', { Años: '31', Técnica: 'Óleo' }));
  assert.equal(after.artists.has('analopez'), false);
  assert.equal(profiles[0].title, 'Ana López (@ana) • Fotos');
});

test('posts are searched on demand outside art by full name, slug or category, excluding stale and unrelated URLs', async () => {
  const posts = [
    bookmark('1', 'Entrevista con Ana Lopez', 'https://blog.test/post/1', 'bar'),
    bookmark('2', 'Entrevista', 'https://blog.test/ana-l%C3%B3pez-fotos', 'bar'),
    { ...bookmark('3', 'Retrato', 'https://blog.test/post/3', 'bar'), categories: ['Ana López'] },
    bookmark('4', 'Mariana López', 'https://blog.test/otro', 'bar'),
    bookmark('5', 'Ana López', profiles[0].url, 'bar'),
    { ...bookmark('6', 'Ana López', 'https://blog.test/post/6', 'bar'), isDead: true },
    bookmark('7', 'Post', 'https://blog.test/?name=analopez', 'bar'),
  ];
  const all = artistSources([...profiles, ...posts], folders, 'bar');
  const { catalog } = formArtists(indexArtists(emptyCatalog(), all), 10);
  const artist = catalog.artists.get('analopez');
  assert.deepEqual(artist.posts, []);
  const results = await findArtistPosts(artist, all);
  assert.deepEqual(results.map(item => item.id), ['1', '2', '3', '7']);
  const saved = updateArtist(catalog, { ...artist, posts: results });
  const refreshed = artistSources([...profiles, posts[0], { ...posts[1], url: 'https://other.test/' }], folders, 'bar');
  assert.deepEqual(indexArtists(saved, refreshed).catalog.artists.get(artist.id).posts.map(item => item.id), ['1']);
});

test('normalizes URL input and refuses invalid domains', () => {
  assert.equal(officialDomain(' WWW.Web.Test '), 'web.test');
  assert.equal(officialDomain('https://www.Web.test/path?a=1'), 'web.test');
  assert.equal(officialDomain('dos palabras'), null);
  assert.equal(officialDomain('https://name@web.test/'), null);
});

test('duplicate URLs stay with a manual correction, including when the title differs in a later batch', () => {
  const duplicate = { ...profiles[0], id: 'd', title: 'Otro nombre' };
  const expanded = artistSources([...profiles, duplicate], folders, 'bar');
  const initial = formArtists(indexArtists(emptyCatalog(), expanded), 4).catalog;
  const first = initial.artists.get('analopez');
  assert.equal(first.sites.length, 3);
  const corrected = assignProfile(initial, profiles[0], 'Leo Pérez', first);
  assert.equal(corrected.artists.get('analopez').sites.length, 1);
  assert.equal(corrected.artists.get('leoperez').sites.length, 3);
  const newer = artistSources([...profiles, duplicate, { ...duplicate, id: 'e' }], folders, 'bar');
  const next = formArtists(indexArtists(corrected, newer), 1);
  assert.equal(next.catalog.artists.get('leoperez').sites.length, 4);
  assert.equal(next.catalog.artists.size, 2);
  assert.equal(indexArtists(next.catalog, newer).groups.art.pending.length, 0);
});

test('a later duplicate with a useful title resolves previous entries without a name', () => {
  const unknown = bookmark('x', 'Sin título', 'https://red.test/profile/123');
  const other = artistSources([unknown, { ...unknown, id: 'y', title: 'Ana López' }], folders, 'bar');
  const first = formArtists(indexArtists(emptyCatalog(), other), 1);
  assert.equal(first.unresolved, 1);
  const { catalog } = formArtists(indexArtists(first.catalog, other), 1);
  assert.equal(catalog.review.length, 0);
  assert.equal(catalog.artists.get('analopez').sites.length, 2);
});

test('explicit review recovery creates artists from saved titles without identity matching', () => {
  const sites = [
    bookmark('one', 'Red | Ana Vega', 'https://red.test/profile/123'),
    bookmark('two', 'Ana Vega - Fotos', 'https://web.test/profile/456'),
    bookmark('three', 'Sin título', 'https://web.test/profile/789'),
    bookmark('four', 'Ana Vega', 'https://red.test/profile/999', 'men'),
  ];
  const all = artistSources(sites, [...folders, { id: 'men', parentId: 'bar', title: 'artH' }], 'bar');
  const refs = sites.map(({ id, title, url }) => ({ id, title, url }));
  const saved = { ...emptyCatalog(), review: refs.slice(0, 3), excludedNames: ['Ana Vega'],
    men: { fields: ['Sexo'], review: [refs[3]] } };
  const index = indexArtists(saved, all);
  const result = createArtistsFromReviewedProfiles(index);
  assert.deepEqual(result.artists.get('anavega').sites.map(site => site.id), ['one', 'two']);
  assert.equal(result.artists.get('sintitulothree').sites[0].id, 'three');
  assert.equal(result.artists.get('h:anavega').sites[0].id, 'four');
  assert.deepEqual(result.review, []);
  assert.deepEqual(result.men.review, []);
  assert.equal(result.excludedNames[0], 'Ana Vega');
  const reopened = indexArtists(structuredClone(catalogForWrite(saved, index.catalog, result)), all);
  assert.equal(reopened.reviewIds.size, 0);
  assert.equal(reopened.groups.art.pending.length + reopened.groups.artH.pending.length, 0);
});

test('official web priority counts art bookmarks and preserves legacy priorities on migration', () => {
  const items = [profiles[1], profiles[0], profiles[2],
    bookmark('d', 'Ada', 'https://cdn.red.test/ada'),
    bookmark('e', 'Nora', 'https://third.test/nora'),
    bookmark('p', 'Ana López', 'https://web.test/post', 'bar')];
  const all = artistSources(items, folders, 'bar');
  assert.equal(all.domainCounts.get('red.test'), 3);
  assert.equal(all.domainCounts.get('web.test'), 1);
  const { catalog, processed } = formArtists(indexArtists(emptyCatalog(), all), 2);
  assert.equal(processed, 2);
  assert.deepEqual(catalog.domains, ['red.test', 'web.test']);
  const custom = { ...catalog, domainOrder: 'manual', domains: ['web.test', 'red.test'] };
  const later = formArtists(indexArtists(structuredClone(custom), all), 3).catalog;
  assert.deepEqual(later.domains, ['web.test', 'red.test', 'third.test']);
  const artist = later.artists.get('analopez');
  assert.equal(officialSites(artist, all.profiles, later.domains)[0].id, 'b');
  const automatic = indexArtists({ ...later, domainOrder: 'count' }, all).catalog;
  assert.equal(automatic.domains[0], 'red.test');
  assert.equal(officialSites(artist, all.profiles, automatic.domains)[0].id, 'a');
  const more = artistSources([...items, ...[1, 2, 3, 4].map(i =>
    bookmark('new' + i, 'Extra ' + i, 'https://third.test/' + i))], folders, 'bar');
  assert.equal(indexArtists(automatic, more).catalog.domains[0], 'third.test');
  assert.deepEqual(indexArtists(later, more).catalog.domains, later.domains);
});

test('older catalogs retain custom order but switch untouched lists to descending counts', () => {
  const all = artistSources([profiles[1], profiles[0], profiles[2]], folders, 'bar');
  const { catalog } = formArtists(indexArtists(emptyCatalog(), all), 3);
  const legacy = { ...catalog, domains: ['web.test', 'red.test'] };
  delete legacy.domainOrder;
  const untouched = indexArtists(legacy, all).catalog;
  assert.equal(untouched.domainOrder, 'count');
  assert.deepEqual(untouched.domains, ['red.test', 'web.test']);
  const moved = indexArtists({ ...legacy, domains: ['red.test', 'web.test'] }, all).catalog;
  assert.equal(moved.domainOrder, 'primary');
  assert.deepEqual(moved.domains, ['red.test', 'web.test']);
});

test('directory filters include secondary sites, count each artist once per domain and sort by distinct websites or posts', () => {
  const all = artistSources([...profiles,
    { ...bookmark('d', 'Ana López', 'https://web.test/another'), categories: ['Colección VIP'] },
    { ...profiles[1], id: 'duplicate' },
    bookmark('e', 'Abel', 'https://third.test/abel'),
  ], folders, 'bar');
  const { catalog } = formArtists(indexArtists(emptyCatalog(), all), 10);
  const updated = updateArtist(catalog, { ...catalog.artists.get('leoperez'), traits: { Técnica: 'Óleo' },
    posts: [bookmark('p', 'Leo Pérez', 'https://blog.test/leo', 'bar')] });
  const rows = directoryRows(updated, all.profiles);
  const listed = filterDirectory(rows, '', emptyFilters, 'sites');
  assert.deepEqual(listed.domains, [
    { domain: 'red.test', count: 2 }, { domain: 'third.test', count: 1 }, { domain: 'web.test', count: 1 },
  ]);
  assert.equal(listed.items[0].artist.id, 'analopez');
  assert.equal(listed.items[0].sites.length, 4);
  assert.equal(filterDirectory(rows, '', emptyFilters, 'posts').items[0].artist.id, 'leoperez');
  assert.equal(filterDirectory(rows, '', emptyFilters, 'name').items[0].artist.id, 'abel');
  const secondary = filterDirectory(rows, '', { ...emptyFilters, domain: 'web.test' }, 'sites');
  assert.deepEqual(secondary.items.map(item => item.artist.id), ['analopez']);
  assert.deepEqual(filterDirectory(rows, '', { ...emptyFilters, name: 'ANA LOPEZ' }, 'name')
    .items.map(item => item.artist.id), ['analopez']);
  assert.deepEqual(filterDirectory(rows, '', { ...emptyFilters, name: 'web.test' }, 'name').items, []);
  assert.deepEqual(filterDirectory(rows, '', emptyFilters, 'name', ['ANA', 'PÉREZ'])
    .items.map(item => item.artist.id), ['abel']);
  assert.deepEqual(filterDirectory(rows, '', emptyFilters, 'name', ['web.test'])
    .items.map(item => item.artist.id), ['abel', 'leoperez']);
  assert.deepEqual(filterDirectory(rows, '', emptyFilters, 'name', ['Página oficial'])
    .items.map(item => item.artist.id), ['abel', 'leoperez']);
  assert.deepEqual(filterDirectory(rows, '', emptyFilters, 'name', ['Coleccion VIP'])
    .items.map(item => item.artist.id), ['abel', 'leoperez']);
  const combined = { domain: 'red.test', traits: { Técnica: 'Óleo' } };
  assert.deepEqual(filterDirectory(rows, 'pérez', combined, 'sites').items.map(item => item.artist.id), ['leoperez']);
});

test('library searches link multiple known artists per result, skip profiles and merge without duplicate posts', async () => {
  const results = [
    bookmark('1', 'Entrevista a Ana López y Leo Pérez', 'https://blog.test/1', 'bar'),
    bookmark('2', 'Mariana López', 'https://blog.test/2', 'bar'),
    bookmark('3', 'Viaje', 'https://blog.test/ana-l%C3%B3pez/3', 'bar'),
    { ...bookmark('4', 'Serie', 'https://blog.test/4', 'bar'), categories: ['Leo Pérez'] },
    bookmark('5', 'Nueva obra', 'https://blog.test/?artist=analopez', 'bar'),
    bookmark('6', 'Ana López', profiles[0].url, 'bar'),
    { ...bookmark('7', 'Ana López', 'https://blog.test/7', 'bar'), isDead: true },
    bookmark('8', 'Ana López', 'https://blog.test/1', 'bar'),
  ];
  const all = artistSources([...profiles, ...results], folders, 'bar');
  const original = formArtists(indexArtists(emptyCatalog(), all), 10).catalog;
  const { signal } = new AbortController();
  const first = await linkSearchPosts([results[0]], original, all, signal);
  assert.deepEqual(first.links.get('1').map(item => item.id), ['analopez', 'leoperez']);
  assert.equal(original.artists.get('analopez').posts.length, 0);
  const next = await linkSearchPosts([...profiles, ...results], first.catalog, all, signal);
  assert.deepEqual([...next.links.keys()], ['1', '3', '4', '5', '8']);
  assert.deepEqual(next.catalog.artists.get('analopez').posts.map(item => item.id), ['1', '3', '5']);
  assert.deepEqual(next.catalog.artists.get('leoperez').posts.map(item => item.id), ['1', '4']);
  const again = await linkSearchPosts(results, next.catalog, all, signal);
  assert.equal(again.catalog, next.catalog);
  assert.equal(await linkSearchPosts(results, original, all, AbortSignal.abort()), null);
});

test('an interrupted search leaves the catalog intact and a complete search covers every page', async () => {
  const results = Array.from({ length: 650 }, (_, i) =>
    bookmark('p' + i, i % 2 ? 'Ana López' : 'Leo Pérez', 'https://posts.test/p/' + i, 'bar'));
  const all = artistSources([...profiles, ...results], folders, 'bar');
  const { catalog } = formArtists(indexArtists(emptyCatalog(), all), 10);
  const controller = new AbortController();
  const interrupted = linkSearchPosts(results, catalog, all, controller.signal);
  controller.abort();
  assert.equal(await interrupted, null);
  assert.equal(catalog.artists.get('analopez').posts.length, 0);
  const full = await linkSearchPosts(results, catalog, all, new AbortController().signal);
  assert.equal(full.links.size, 650);
  assert.equal(full.links.get('p649')[0].id, 'analopez');
  assert.equal(full.catalog.artists.get('leoperez').posts.length, 325);
  assert.equal(full.catalog.artists.get('analopez').posts.length, 325);
});

test('a post saved from an artist detail is never analyzed again by a library filter', async () => {
  const item = bookmark('p', 'Ana López y Leo Pérez', 'https://blog.test/p', 'bar');
  const all = artistSources([...profiles, item], folders, 'bar');
  const { catalog } = formArtists(indexArtists(emptyCatalog(), all), 10);
  const ana = catalog.artists.get('analopez');
  const posts = await findArtistPosts(ana, all);
  const saved = structuredClone(updateArtist(catalog, { ...ana, posts }));
  const index = indexArtists(saved, all);
  assert.deepEqual(index.owners.get(item.url).map(a => a.id), ['analopez']);
  const alreadyKnown = { ...item, get title() { throw new Error('a known post was analyzed again'); } };
  const found = await linkSearchPosts([alreadyKnown], index.catalog, all, new AbortController().signal, index.owners);
  assert.equal(found.catalog, index.catalog);
  assert.deepEqual(found.links.get('p').map(a => a.id), ['analopez']);
});

test('manual associations survive filtering, direct searches, title edits and deleting a duplicate URL', async () => {
  const item = bookmark('p', 'Una entrevista', 'https://blog.test/p', 'bar');
  const duplicate = { ...item, id: 'copy' };
  const all = artistSources([...profiles, item, duplicate], folders, 'bar');
  const { catalog } = formArtists(indexArtists(emptyCatalog(), all), 10);
  const linked = addPostArtists(catalog, all, item, ['analopez', 'leoperez', 'leoperez']);
  assert.equal(addPostArtists(linked, all, duplicate, ['leoperez']), linked);
  assert.equal(linked.artists.get('leoperez').posts.length, 1);
  assert.deepEqual(await findArtistPosts(linked.artists.get('leoperez'), all), [
    { id: 'p', url: item.url, title: item.title, manual: true },
  ]);
  const refreshed = artistSources([...profiles, { ...duplicate, title: 'Entrevista en vivo' }], folders, 'bar');
  const index = indexArtists(structuredClone(linked), refreshed);
  assert.equal(index.owners.get(item.url).length, 2);
  assert.equal(index.catalog.artists.get('leoperez').posts[0].id, 'copy');
  assert.equal(index.catalog.artists.get('leoperez').posts[0].manual, true);
  assert.throws(() => addPostArtists(catalog, all, profiles[0], ['leoperez']), /post/);
  assert.throws(() => addPostArtists(catalog, all, item, ['missing']), /artista/);
  assert.equal(catalog.artists.get('leoperez').posts.length, 0);
});

const bothFolders = [
  ...folders,
  { id: 'men', parentId: 'bar', title: ' artH ' },
  { id: 'nested', parentId: 'men', title: 'Otros perfiles' },
];
const men = [
  bookmark('m1', 'Leo Pérez', 'https://web.test/leo', 'men'),
  bookmark('m2', 'Leo Perez', 'https://other.test/leo', 'nested'),
  bookmark('m3', 'Tomás Reyes', 'https://other.test/tomas', 'men'),
];

function syncProfiles(items, saved = emptyCatalog()) {
  const source = artistSources(items, bothFolders, 'bar');
  const index = indexArtists(saved, source);
  const next = reconcileArtistProfiles(index);
  return next === index.catalog ? saved : catalogForWrite(saved, index.catalog, next);
}

test('directory search loads official sites and gives the same results as searching each detail', async () => {
  const reviewed = { ...bookmark('r', 'Sin título', 'https://other.test/profile/123', 'nested'),
    categories: ['Leo Pérez'] };
  const video = bookmark('v', 'Ana López y Leo Pérez', 'https://videos.test/duo', 'bar');
  const initial = [profiles[0], reviewed, video];
  const saved = addPostArtists(syncProfiles(initial), artistSources(initial, bothFolders, 'bar'), video, ['analopez']);
  const items = [...initial, profiles[1], men[0], { ...video, id: 'copy' },
    bookmark('v2', 'Ana López y Leo Pérez', 'https://videos.test/encore', 'bar')];
  const source = artistSources(items, bothFolders, 'bar');
  const index = indexArtists(saved, source);
  const { catalog, totals } = await refreshArtistDetails(index);
  assert.deepEqual(totals, { artists: 2, sites: 4, videoLinks: 4 });
  const reopened = indexArtists(structuredClone(catalogForWrite(saved, index.catalog, catalog)), source);
  assert.equal(reopened.official.get('r').artist.id, 'h:leoperez');
  assert.equal(reopened.official.get('b').artist.id, 'analopez');
  assert.equal(reopened.catalog.artists.get('analopez').posts[0].manual, true);
  assert.equal(reopened.owners.get(video.url).length, 2);
  const repeated = await refreshArtistDetails(reopened);
  assert.deepEqual(repeated.totals, totals);
  assert.equal(repeated.catalog, reopened.catalog);

  // The video titles no longer mention either artist. Only Ana's manual link
  // should survive a fresh search, unlike the additive background audit.
  const edited = items.map(item => item.folderId === 'bar' ? { ...item, title: 'Entrevista' } : item);
  const changedSource = artistSources(edited, bothFolders, 'bar');
  const changed = indexArtists(reopened.catalog, changedSource);
  const bulk = await refreshArtistDetails(changed);
  assert.deepEqual(bulk.totals, { artists: 2, sites: 4, videoLinks: 1 });
  for (const artist of changed.catalog.artists.values()) {
    const single = await refreshArtistDetails(changed, artist);
    const result = bulk.catalog.artists.get(artist.id);
    assert.deepEqual(result.posts, await findArtistPosts(artist, changedSource));
    assert.deepEqual(result, single.catalog.artists.get(artist.id));
    assert.deepEqual(result.sites, artist.sites);
  }
  const stored = catalogForWrite(reopened.catalog, changed.catalog, bulk.catalog);
  const refreshed = indexArtists(structuredClone(stored), changedSource);
  assert.deepEqual(refreshed.owners.get(video.url).map(a => a.id), ['analopez']);
  assert.equal(refreshed.catalog.artists.get('analopez').posts[0].manual, true);
  assert.equal(refreshed.owners.size, 1);
});

test('entering Artists removes the possessive HD suffix and merges existing profiles', () => {
  const items = [
    bookmark('old', "Sofie Reyez's HD", 'https://one.test/sofie'),
    bookmark('base', 'Sofie Reyez', 'https://two.test/sofie'),
    bookmark('man', 'Leo Vega’s HD', 'https://three.test/leo', 'men'),
    bookmark('post', 'Entrevista', 'https://blog.test/interview', 'bar'),
  ];
  const source = artistSources(items, bothFolders, 'bar');
  const formed = formArtists(indexArtists(emptyCatalog(), source), 4, 'all').catalog;
  const linked = { ...addPostArtists(formed, source, items[3], ['sofiereyezshd']),
    excludedNames: ['Sofie Reyez'] };
  const index = indexArtists(linked, source);
  const result = reconcileArtistProfiles(index);
  assert.equal(result.artists.has('sofiereyezshd'), false);
  assert.deepEqual(result.artists.get('sofiereyez').sites.map(site => site.id).sort(), ['base', 'old']);
  assert.equal(result.artists.get('sofiereyez').posts[0].id, 'post');
  assert.equal(result.artists.get('h:leovega').name, 'Leo Vega');
  assert.deepEqual(result.excludedNames, ['Sofie Reyez']);
  assert.equal(cleanArtistNames(result), result);
  const reopened = indexArtists(structuredClone(catalogForWrite(linked, index.catalog, result)), source);
  assert.equal(reopened.catalog.artists.get('sofiereyez').sites.length, 2);
  assert.equal(reopened.catalog.artists.has('sofiereyezshd'), false);
});

test('saved name rules remove literal fragments and an empty list disables cleanup', () => {
  const catalog = emptyCatalog();
  catalog.nameCleanupRules = ['Official', 'HD'];
  const ref = (id, title) => ({ id, title, url: `https://web.test/${id}` });
  catalog.artists.set('anavegaofficial', {
    id: 'anavegaofficial', name: 'Ana Official Vega', traits: {}, sites: [ref('one', 'Ana')], posts: [],
  });
  catalog.artists.set('anavega', {
    id: 'anavega', name: 'Ana Vega', traits: {}, sites: [ref('two', 'Ana')], posts: [],
  });
  catalog.artists.set('h:leohd', {
    id: 'h:leohd', name: 'Leo-HD', traits: {}, sites: [ref('three', 'Leo')], posts: [],
  });
  const cleaned = cleanArtistNames(catalog);
  assert.deepEqual(cleaned.artists.get('anavega').sites.map(site => site.id).sort(), ['one', 'two']);
  assert.equal(cleaned.artists.get('h:leo').name, 'Leo');
  assert.equal(cleanArtistNames({ ...catalog, nameCleanupRules: [] }).artists.size, 3);
  const legacy = { ...emptyCatalog(), artists: new Map([['sofiereyezshd', {
    id: 'sofiereyezshd', name: "Sofie Reyez's HD", traits: {}, sites: [ref('four', 'Sofie')], posts: [],
  }]]) };
  delete legacy.nameCleanupRules;
  assert.equal(cleanArtistNames(legacy).artists.get('sofiereyez').name, 'Sofie Reyez');
});

test('the audit recovers legacy reviews with explicit name parameters and numeric profile paths', () => {
  const a = bookmark('param', 'Sin título', 'https://demo.test/?username=rita_luz');
  const b = bookmark('path', 'Sin título', 'https://demo.test/artist/412/luis-lara', 'nested');
  const c = bookmark('id', 'Sin título', 'https://demo.test/profile/123?utm_source=other');
  const d = bookmark('blocked', 'Sin título', 'https://demo.test/?artist=Portal');
  const e = bookmark('conflict', 'Sin título', 'https://demo.test/?artist=Ana&model=Luz');
  const items = [a, b, c, d, e];
  const saved = { ...emptyCatalog(), review: [a, c, d, e], excludedNames: ['Portal'],
    men: { fields: ['Sexo'], review: [b] } };
  const source = artistSources(items, bothFolders, 'bar');
  const index = indexArtists(saved, source);
  assert.equal(index.groups.art.pending.length + index.groups.artH.pending.length, 0);
  assert.equal(index.reviewIds.size, 5);
  const next = syncProfiles(items, saved);
  assert.equal(next.artists.get('ritaluz').name, 'Rita Luz');
  assert.equal(next.artists.get('h:luislara').name, 'Luis Lara');
  assert.deepEqual(next.review.map(site => site.id), ['id', 'blocked', 'conflict']);
  assert.deepEqual(next.men.review, []);
  assert.equal(syncProfiles(items, next), next);
});

test('automatic registration covers both trees, ignores exclusions and has no manual batch limit', () => {
  const more = Array.from({ length: 60 }, (_, i) =>
    bookmark('dup' + i, 'Ana López', 'https://third.test/profile/' + i, 'sub'));
  const items = [...profiles, ...men, ...more,
    { ...men[0], id: 'dead', isDead: true }, { ...profiles[0], id: 'excluded', notArtist: true },
    { ...profiles[1], id: 'outside', folderId: 'bar' }];
  const saved = syncProfiles(items);
  const index = indexArtists(saved, artistSources(items, bothFolders, 'bar'));
  assert.equal(index.official.size, items.length - 3);
  assert.equal(index.official.get('m2').artist.id, 'h:leoperez');
  assert.equal(index.official.get('c').artist.id, 'leoperez');
  assert.equal(index.official.get('dup59').artist.id, 'analopez');
  assert.ok(saved.domains.includes('third.test'));
  for (const artist of saved.artists.values()) {
    assert.equal(artist.sites.filter(site => index.official.get(site.id).main).length, 1);
  }
  assert.equal(syncProfiles(items, saved), saved);
});

test('the audit recovers missed profiles and only unresolved names need manual assignment', () => {
  const unknown = bookmark('x', 'Sin título', 'https://new.test/profile/123', 'nested');
  const hiddenName = { ...bookmark('y', 'Sin título', 'https://new.test/profile/987', 'nested'), categories: ['Leo Pérez'] };
  const first = syncProfiles([unknown, hiddenName]);
  assert.deepEqual(first.men.review.map(ref => ref.id), ['x', 'y']);
  const items = [unknown, hiddenName, ...profiles, ...men];
  const repaired = syncProfiles(items, first);
  assert.deepEqual(repaired.men.review.map(ref => ref.id), ['x']);
  assert.equal(repaired.artists.get('h:leoperez').sites.length, 3);
  assert.equal(syncProfiles(items, repaired), repaired);
  const assigned = assignProfile(repaired, unknown, 'Tomás Reyes', undefined, 'artH');
  const withCopy = [...items, { ...unknown, id: 'copy', title: 'Otro nombre' }];
  const latest = syncProfiles(withCopy, assigned);
  assert.equal(latest.artists.has('h:otronombre'), false);
  assert.equal(latest.artists.get('h:tomasreyes').sites.length, 3);
  assert.deepEqual(latest.men.review, []);
  assert.equal(syncProfiles(withCopy, latest), latest);
});

test('a moved or edited profile has just one stored assignment, including moves from the review list', () => {
  const original = bookmark('changing', 'Ana López', 'https://new.test/profile/123');
  const first = syncProfiles([...profiles, original, ...men]);
  const chosen = setArtistPrimary(first, 'analopez', original.url);
  const moved = { ...original, folderId: 'nested', title: 'Leo Pérez' };
  const second = syncProfiles([...profiles, moved, ...men], chosen);
  const owners = saved => [...saved.artists.values()].filter(a => a.sites.some(s => s.id === original.id)).map(a => a.id);
  assert.deepEqual(owners(second), ['h:leoperez']);
  assert.equal(second.artists.get('analopez').primaryUrl, undefined);
  const unknown = { ...moved, title: 'Sin título' };
  const third = syncProfiles([...profiles, unknown, ...men], second);
  assert.deepEqual(owners(third), []);
  assert.deepEqual(third.men.review.map(s => s.id), ['changing']);
  const fourth = syncProfiles([...profiles, original, ...men], third);
  assert.deepEqual(owners(fourth), ['analopez']);
  assert.deepEqual(fourth.men.review, []);
});

test('the audit respects discarded names, secondary websites, chosen primary URLs and ambiguous matches', () => {
  const first = syncProfiles(profiles);
  const saved = changeSettings(setArtistPrimary(first, 'analopez', profiles[1].url), 'art', { excludedNames: ['Portal'] });
  const items = [...profiles, bookmark('new', 'Ana López', 'https://new.test/ana'),
    bookmark('ambiguous', 'Ana López y Leo Pérez', 'https://red.test/profile/123'),
    bookmark('excluded', 'Pórtal', 'https://red.test/portal')];
  const result = syncProfiles(items, saved);
  assert.equal(result.artists.get('analopez').primaryUrl, profiles[1].url);
  assert.equal(result.artists.get('analopez').sites.length, 3);
  assert.deepEqual(result.review.map(row => row.id), ['ambiguous', 'excluded']);
  assert.equal(result.artists.size, 2);
  assert.equal(syncProfiles(items, result), result);
});

test('the combined directory keeps names distinct and filters by profile folder despite legacy sex values', () => {
  const all = artistSources([...profiles, ...men], bothFolders, 'bar');
  const first = formArtists(indexArtists(emptyCatalog(), all), 4, 'all');
  assert.deepEqual(groupsInScope('all').map(group => groupInfo[group].sex), ['Mujer', 'Hombre']);
  assert.equal(first.processed, 4);
  assert.equal(first.created, 3);
  assert.equal(first.unresolved, 0);
  const partial = indexArtists(first.catalog, all);
  assert.equal(partial.groups.art.pending.length, 0);
  assert.equal(partial.groups.artH.pending.length, 2);
  const second = formArtists(partial, 10, 'all');
  assert.equal(second.processed, 2);
  assert.equal(second.created, 1);
  assert.deepEqual(new Set(second.catalog.domains), new Set(['web.test', 'red.test', 'other.test']));
  second.catalog.artists.get('leoperez').traits.Sexo = 'Hombre';
  second.catalog.artists.get('h:leoperez').traits.Sexo = 'Mujer';
  const { catalog } = indexArtists(structuredClone(second.catalog), all);
  const rows = scope => directoryRows(catalog, all.profiles, scope, all.profileGroups);
  const find = scope => filterDirectory(rows(scope), 'Leo Pérez', emptyFilters, 'sites');
  assert.equal(rows('all').length, 4);
  assert.deepEqual(find('art').items.map(row => row.artist.id), ['leoperez']);
  assert.deepEqual(find('artH').items.map(row => row.artist.id), ['h:leoperez']);
  assert.deepEqual(find('all').items.map(row => row.artist.id), ['h:leoperez', 'leoperez']);
  assert.deepEqual(find('art').domains, [{ domain: 'red.test', count: 1 }]);
  assert.equal(find('artH').domains.length, 2);
});

test('one combined batch keeps duplicate profile URLs and unresolved names within each folder', () => {
  const pending = bookmark('q', 'Sin título', 'https://red.test/profile/432');
  const named = { ...pending, folderId: 'nested', id: 'z', title: 'Tomás Reyes' };
  const bad = bookmark('bad', 'Sin título', 'https://red.test/profile/789', 'men');
  const all = artistSources([pending, named, bad], bothFolders, 'bar');
  const batch = formArtists(indexArtists(emptyCatalog(), all), 3, 'all');
  assert.equal(batch.processed, 3);
  assert.equal(batch.unresolved, 2);
  assert.equal(batch.created, 1);
  assert.deepEqual(batch.catalog.review.map(site => site.id), ['q']);
  assert.deepEqual(batch.catalog.men.review.map(site => site.id), ['bad']);
  assert.deepEqual(batch.catalog.artists.get('h:tomasreyes').sites.map(site => site.id), ['z']);
});

test('artH resolves by exact ID before the bar path, including children even without art', () => {
  const exactFolder = { id: '66795', title: 'Renombrada', parentId: 'bar' };
  const child = { id: 'child', title: 'Perfiles', parentId: exactFolder.id };
  const profile = { ...men[0], id: 'right', folderId: child.id };
  const all = artistSources([...men, profile], [...bothFolders, exactFolder, child], 'bar');
  assert.equal(all.groups.artH.folder.id, '66795');
  assert.deepEqual([...all.profiles.keys()], ['right']);
  const onlyMen = artistSources(men, bothFolders.filter(folder => folder.id !== 'art'), 'bar');
  assert.equal(onlyMen.groups.art.folder, undefined);
  assert.equal(onlyMen.groups.artH.profiles.size, 3);
  const { catalog } = formArtists(indexArtists(emptyCatalog(), onlyMen), 10, 'artH');
  assert.equal(catalog.artists.get('h:leoperez').traits.Sexo, 'Hombre');
  assert.equal(catalog.artists.size, 2);
});

test('artH batches share official priorities while keeping same names, progress and corrections separate', () => {
  const all = artistSources([...men, ...profiles], bothFolders, 'bar');
  const women = formArtists(indexArtists(emptyCatalog(), all), 3).catalog;
  const original = women.artists.get('leoperez');
  assert.equal(original.traits.Sexo, 'Mujer');
  const legacy = { ...women, domains: ['web.test', 'red.test'], domainOrder: 'manual' };
  delete legacy.men;
  legacy.artists.get('analopez').traits = { Piel: 'Manual' };
  legacy.artists.get('leoperez').traits = { Sexo: 'Personalizado', Años: '30' };
  const before = indexArtists(legacy, all);
  assert.equal(before.catalog.artists.get('analopez').traits.Sexo, 'Mujer');
  assert.equal(before.catalog.artists.get('analopez').traits.Piel, 'Manual');
  assert.equal(before.catalog.artists.get('leoperez').traits.Sexo, 'Personalizado');
  assert.deepEqual(before.groups.art.pending, []);
  assert.equal(before.groups.artH.pending.length, 3);
  const first = formArtists(before, 1, 'artH');
  assert.equal(first.created, 1);
  assert.equal(first.catalog.artists.get('leoperez'), original);
  assert.deepEqual(first.catalog.domains, legacy.domains);
  const second = formArtists(indexArtists(structuredClone(first.catalog), all), 10, 'artH');
  assert.equal(second.processed, 2);
  const index = indexArtists(second.catalog, all);
  assert.deepEqual(index.catalog.domains, ['web.test', 'red.test', 'other.test']);
  assert.equal(index.catalog.men.domains, undefined);
  assert.equal(index.official.get('m2').main, false);
  assert.equal(index.official.get('m1').main, true);
  assert.equal(index.official.get('b').main, true);
  assert.equal(index.catalog.artists.get('leoperez').sites.length, 1);
  assert.equal(index.catalog.artists.get('h:leoperez').sites.length, 2);
  assert.equal(directoryRows(index.catalog, all.profiles, 'art').length, 2);
  assert.equal(directoryRows(index.catalog, all.profiles, 'artH').length, 2);
  const renamed = updateArtist(index.catalog, { ...index.catalog.artists.get('h:leoperez'), name: 'Leo Díaz' });
  assert.ok(renamed.artists.has('h:leodiaz'));
  assert.ok(renamed.artists.has('leoperez'));
});

test('unresolved names, duplicate URLs and manual profile assignments are scoped by folder', () => {
  const pending = bookmark('q', 'Sin título', 'https://red.test/profile/432');
  const same = { ...pending, folderId: 'men', id: 'z' };
  const all = artistSources([pending, same], bothFolders, 'bar');
  const first = formArtists(indexArtists(emptyCatalog(), all), 10).catalog;
  const second = formArtists(indexArtists(first, all), 10, 'artH').catalog;
  const assigned = assignProfile(second, same, 'Alex', undefined, 'artH');
  assert.equal(assigned.artists.get('h:alex').traits.Sexo, 'Hombre');
  assert.deepEqual(assigned.review.map(item => item.id), ['q']);
  assert.deepEqual(assigned.men.review, []);
  const next = assignProfile(assigned, pending, 'Alex');
  assert.equal(next.artists.size, 2);
  assert.equal(next.artists.get('alex').traits.Sexo, 'Mujer');
});

test('mixed posts support discovery, manual links and saved searches outside both artist trees', async () => {
  const post = bookmark('p', 'Ana López y Leo Pérez', 'https://blog.test/live', 'bar');
  const duplicate = { ...men[0], id: 'external-copy', folderId: 'bar' };
  const items = [...profiles.slice(0, 2), ...men, post, duplicate];
  const all = artistSources(items, bothFolders, 'bar');
  const women = formArtists(indexArtists(emptyCatalog(), all), 10).catalog;
  const both = formArtists(indexArtists(women, all), 10, 'artH').catalog;
  const leo = both.artists.get('h:leoperez');
  assert.deepEqual((await findArtistPosts(leo, all)).map(item => item.id), ['p']);
  const found = await linkSearchPosts(items, both, all, new AbortController().signal);
  assert.deepEqual([...found.links.keys()], ['p']);
  assert.deepEqual(found.links.get('p').map(artist => artist.id), ['analopez', 'h:leoperez']);
  const manual = addPostArtists(both, all, post, ['analopez']);
  const skip = await linkSearchPosts(items, manual, all, new AbortController().signal);
  assert.equal(skip.catalog, manual);
  const linked = addPostArtists(manual, all, post, ['h:leoperez']);
  assert.equal(indexArtists(structuredClone(linked), all).owners.get(post.url).length, 2);
  assert.throws(() => addPostArtists(both, all, men[0], ['analopez']), /post/);
});

test('saving a men-only batch leaves the older catalog intact even when the women folder is unavailable', () => {
  const legacy = formArtists(indexArtists(emptyCatalog(), source), 10).catalog;
  delete legacy.men;
  delete legacy.artists.get('analopez').traits.Sexo;
  legacy.artists.get('analopez').traits.Piel = 'Manual';
  legacy.domainOrder = 'manual';
  legacy.domains = ['web.test', 'red.test'];
  const onlyMen = artistSources(men, bothFolders.filter(folder => folder.id !== 'art'), 'bar');
  const partial = indexArtists(legacy, onlyMen);
  const batch = formArtists(partial, 2, 'artH');
  const saved = catalogForWrite(legacy, partial.catalog, batch.catalog);
  assert.equal(saved.artists.get('analopez'), legacy.artists.get('analopez'));
  assert.deepEqual(saved.domains, [...legacy.domains, 'other.test']);
  assert.equal(saved.review, legacy.review);
  assert.equal(saved.men.domains, undefined);
  const all = artistSources([...profiles, ...men], bothFolders, 'bar');
  const restored = indexArtists(structuredClone(saved), all);
  assert.equal(restored.groups.art.pending.length, 0);
  assert.equal(restored.groups.artH.pending.length, 1);
  assert.equal(restored.catalog.artists.get('analopez').traits.Sexo, 'Mujer');
  assert.equal(restored.catalog.artists.get('analopez').traits.Piel, 'Manual');
  assert.equal(restored.official.get('b').main, true);
});

test('renaming either group preserves sites, traits, manual links and the original Chrome titles', () => {
  const post = bookmark('p', 'Entrevista', 'https://posts.test/1', 'bar');
  const all = artistSources([...profiles, ...men, post], bothFolders, 'bar');
  const first = formArtists(indexArtists(emptyCatalog(), all), 10).catalog;
  const both = formArtists(indexArtists(first, all), 10, 'artH').catalog;
  const saved = addPostArtists(both, all, post, ['analopez', 'h:leoperez']);
  const indexed = indexArtists(saved, all);
  const ana = indexed.catalog.artists.get('analopez');
  const merged = updateArtist(indexed.catalog, { ...ana, name: 'Leo Pérez' });
  assert.equal(merged.artists.get('leoperez').sites.length, 3);
  assert.equal(merged.artists.get('h:leoperez'), indexed.catalog.artists.get('h:leoperez'));
  const renamed = updateArtist(indexed.catalog, { ...ana, name: 'Ana Vega' });
  const leo = renamed.artists.get('h:leoperez');
  const next = updateArtist(renamed, { ...leo, name: 'Leo Díaz' });
  const stored = catalogForWrite(saved, indexed.catalog, next);
  const reopened = indexArtists(structuredClone(stored), all);
  assert.deepEqual(reopened.owners.get(post.url).map(artist => artist.id), ['anavega', 'h:leodiaz']);
  assert.equal(reopened.catalog.artists.has(leo.id), false);
  assert.equal(reopened.catalog.artists.has(ana.id), false);
  assert.equal(reopened.official.get('m2').artist.name, 'Leo Díaz');
  assert.deepEqual(reopened.catalog.artists.get('anavega').sites, ana.sites);
  assert.deepEqual(reopened.catalog.artists.get('h:leodiaz').traits, leo.traits);
  assert.equal(reopened.catalog.artists.get('anavega').posts[0].manual, true);
  assert.equal(profiles[0].title, 'Ana López (@ana) • Fotos');
});

test('reclassified favorites leave the queues, promote the next site and hide artists with no sites', () => {
  const post = bookmark('p', 'Entrevista', 'https://posts.test/1', 'bar');
  const pending = bookmark('new', 'Otro', 'https://red.test/new');
  const unknown = bookmark('x', 'Sin título', 'https://page.test/profile/123');
  const items = [...profiles, unknown, pending, post];
  const all = artistSources(items, folders, 'bar');
  const initial = formArtists(indexArtists(emptyCatalog(), all), 4).catalog;
  const saved = addPostArtists(initial, all, post, ['analopez', 'leoperez']);
  const change = ids => artistSources(items.map(item => ids.includes(item.id)
    ? { ...item, contentType: 'Video', notArtist: true } : item), folders, 'bar');
  const source = change(['a', 'x', 'new']);
  const index = indexArtists(saved, source);
  assert.equal(index.official.has('a'), false);
  assert.equal(index.official.get('b').main, true);
  assert.equal(index.groups.art.pending.length, 0);
  assert.equal(index.catalog.review.length, 0);
  assert.equal(source.domainCounts.get('red.test'), 1);
  assert.equal(source.other.get('a').contentType, 'Video');
  assert.equal(formArtists(index, 10).processed, 0);
  const excluded = indexArtists(saved, change(['a', 'b']));
  assert.deepEqual(excluded.owners.get(post.url).map(artist => artist.id), ['leoperez']);
  assert.equal(indexArtists(saved, all).official.get('a').main, true);
});

test('migrates both official lists once, combines counts and applies changes in both directories and Library', () => {
  const extra = bookmark('extra', 'Nora', 'https://cdn.web.test/nora', 'nested');
  const all = artistSources([...profiles, ...men, extra], bothFolders, 'bar');
  const first = formArtists(indexArtists(emptyCatalog(), all), 10).catalog;
  const saved = formArtists(indexArtists(first, all), 10, 'artH').catalog;
  assert.equal(all.domainCounts.get('web.test'), 3);
  assert.equal(saved.domains[0], 'web.test');
  const legacy = {
    ...saved, domains: ['red.test', 'web.test'], domainOrder: 'count',
    men: { ...saved.men, domains: ['other.test', 'web.test'], domainOrder: 'manual' },
  };
  const index = indexArtists(legacy, all);
  assert.deepEqual(index.catalog.domains, ['other.test', 'web.test', 'red.test']);
  assert.equal(index.catalog.domainOrder, 'primary');
  assert.equal(index.official.get('m2').main, true);
  assert.equal(index.official.get('b').main, true);
  const bothManual = indexArtists({ ...legacy, domainOrder: 'manual' }, all);
  assert.deepEqual(bothManual.catalog.domains, ['red.test', 'web.test', 'other.test']);
  const changed = catalogForWrite(legacy, index.catalog, { ...index.catalog, domains: ['red.test', 'web.test'] });
  assert.equal(changed.men.domains, undefined);
  const reopened = indexArtists(structuredClone(changed), all);
  assert.deepEqual(reopened.catalog.domains, ['red.test', 'web.test']);
  assert.equal(reopened.official.get('a').main, true);
  assert.equal(reopened.official.get('m1').main, true);
  for (const row of directoryRows(reopened.catalog, all.profiles)) {
    assert.equal(reopened.official.get(row.sites[0].id).main, true);
  }
  const later = artistSources([...all.profiles.values(), bookmark('more', 'Otros', 'https://other.test/new')], bothFolders, 'bar');
  assert.deepEqual(formArtists(indexArtists(changed, later), 1).catalog.domains, changed.domains);
});

for (const group of ['art', 'artH']) {
  const folder = group === 'art' ? 'art' : 'men';
  const otherFolder = group === 'art' ? 'men' : 'art';
  const otherGroup = group === 'art' ? 'artH' : 'art';
  const prefix = group === 'art' ? '' : 'h:';
  const otherId = group === 'art' ? 'h:' : '';

  test(group + ' rejects a label, recovers profiles and rechecks even shared posts and duplicate URLs', async () => {
    const sites = [
      bookmark('a', 'Pórtal | Ana Vega', 'https://list.test/profile/123', folder),
      bookmark('b', 'Portal — Luz Mar', 'https://list.test/profile/456', folder),
      bookmark('c', 'PORTAL', 'https://list.test/portal', folder),
      bookmark('d', 'Portal', 'https://list.test/profile/sol-luna', folder),
      bookmark('ana', 'Ana Vega', 'https://other.test/ana', folder),
      bookmark('leo', 'Leo Pérez', 'https://other.test/leo', otherFolder),
      bookmark('same', 'Portal', 'https://other.test/portal', otherFolder),
    ];
    const shared = bookmark('shared', 'Entrevista con Ana Vega', 'https://blog.test/1', 'bar');
    const copy = { ...shared, id: 'copy', title: 'Luz Mar y Leo Pérez' };
    const post = bookmark('post', 'Retrato', 'https://blog.test/sol-luna', 'bar');
    const unmatched = bookmark('unknown', 'Sin datos', 'https://blog.test/3', 'bar');
    const untouched = bookmark('untouched', 'Ana Vega', 'https://blog.test/4', 'bar');
    const items = [...sites, shared, copy, post, unmatched, untouched];
    const all = artistSources(items, bothFolders, 'bar');
    const one = formArtists(indexArtists(emptyCatalog(), all), 10, group).catalog;
    let saved = formArtists(indexArtists(one, all), 10, otherGroup).catalog;
    const id = prefix + 'portal';
    assert.equal(saved.artists.get(id).sites.length, 4);
    saved = addPostArtists(saved, all, shared, [id, otherId + 'leoperez']);
    saved = addPostArtists(saved, all, post, [id]);
    saved = addPostArtists(saved, all, unmatched, [id]);
    const index = indexArtists(saved, all);
    const result = await rejectArtist(index, index.catalog.artists.get(id));
    assert.equal(result.linkedPosts, 2);
    assert.equal(result.unresolved, 1);
    assert.equal(saved.artists.get(id).sites.length, 4);
    const written = catalogForWrite(saved, index.catalog, result.catalog);
    const reopened = indexArtists(structuredClone(written), all);
    const { catalog, official, owners } = reopened;
    assert.ok(!catalog.artists.has(id));
    assert.ok(catalog.artists.has(otherId + 'portal'));
    assert.equal(official.get('a').artist.id, prefix + 'anavega');
    assert.equal(official.get('a').artist.sites.length, 2);
    assert.equal(official.get('b').artist.id, prefix + 'luzmar');
    assert.equal(official.get('d').artist.id, prefix + 'solluna');
    assert.deepEqual([...reopened.reviewIds], ['c']);
    assert.equal(reopened.groups[group].pending.length, 0);
    assert.deepEqual(owners.get(shared.url).map(a => a.name), ['Ana Vega', 'Leo Pérez', 'Luz Mar']);
    assert.equal(catalog.artists.get(otherId + 'leoperez').posts[0].manual, true);
    assert.equal(catalog.artists.get(otherId + 'leoperez').posts.length, 1);
    assert.equal(owners.get(post.url)[0].id, prefix + 'solluna');
    assert.equal(owners.has(unmatched.url), false);
    assert.equal(owners.has(untouched.url), false);
    assert.deepEqual(groupSettings(catalog, group).excludedNames, ['Pórtal']);
    assert.throws(() => assignProfile(catalog, sites[2], 'Por_tal', undefined, group), /descartado/);
    const later = artistSources([...items,
      bookmark('new', 'Por_tal | Vera Sol', 'https://new.test/profile/123', folder),
      bookmark('bad', 'PÓRTAL', 'https://new.test/por-tal', folder),
    ], bothFolders, 'bar');
    const batch = formArtists(indexArtists(written, later), 10, group);
    assert.equal(batch.created, 1);
    assert.ok(batch.catalog.artists.has(prefix + 'verasol'));
    assert.equal(batch.catalog.artists.has(id), false);
    assert.deepEqual(groupSettings(batch.catalog, group).review.map(x => x.id), ['c', 'bad']);
    const restored = changeSettings(catalog, group, { excludedNames: [] });
    assert.ok(assignProfile(restored, sites[2], 'Portal', undefined, group).artists.has(id));
  });

  test(group + ' rename merges once, fills traits and searches unassigned profiles and all live posts', async () => {
    const sites = [
      bookmark('old', 'Nombre anterior', 'https://red.test/ant', folder),
      bookmark('target', 'Ana Vega', 'https://red.test/ana', folder),
      bookmark('review', 'Sin título', 'https://red.test/profile/123?user=anavega', folder),
      bookmark('pending', 'Perfil de Ana Vega', 'https://new.test/1', folder),
      bookmark('dupe', 'Otro texto', 'https://new.test/1', folder),
      bookmark('other', 'Mariana Vega', 'https://new.test/2', folder),
      bookmark('same', 'Ana Vega', 'https://red.test/ana', otherFolder),
      bookmark('outside', 'Ana Vega', 'https://new.test/outside', otherFolder),
    ];
    const shared = bookmark('shared', 'Sin nombre', 'https://blog.test/1', 'bar');
    const oldPost = bookmark('previous', 'Nombre anterior', 'https://blog.test/2', 'bar');
    const discovered = { ...bookmark('new', 'Obra', 'https://blog.test/3', 'bar'), categories: ['Ana Vega'] };
    const duplicate = { ...discovered, id: 'copy' };
    const unavailable = { ...discovered, id: 'dead', url: 'https://blog.test/4', isDead: true };
    const items = [...sites, shared, oldPost, discovered, duplicate, unavailable];
    const all = artistSources(items, bothFolders, 'bar');
    const one = formArtists(indexArtists(emptyCatalog(), all), 3, group).catalog;
    const saved = formArtists(indexArtists(one, all), 1, otherGroup).catalog;
    const oldId = prefix + 'nombreanterior';
    const id = prefix + 'anavega';
    const target = saved.artists.get(id);
    target.traits = { ...target.traits, Piel: 'Destino', Años: '' };
    target.posts = [shared];
    const old = saved.artists.get(oldId);
    old.posts = [oldPost, { ...shared, manual: true }];
    const linked = addPostArtists(saved, all, discovered, [otherId + 'anavega']);
    const index = indexArtists(linked, all);
    const edit = { ...old, traits: { ...old.traits, Piel: 'Origen', Años: '30' } };
    const traitsOnly = await editArtist(index, edit);
    assert.equal(traitsOnly.artists.get(oldId).sites.length, 1);
    assert.equal(traitsOnly.artists.get(oldId).posts.length, 2);
    const merged = await editArtist(index, { ...edit, name: 'Ána Vega' });
    const stored = catalogForWrite(linked, index.catalog, merged);
    const reopened = indexArtists(structuredClone(stored), all);
    assert.equal(reopened.catalog.artists.has(oldId), false);
    assert.equal(reopened.catalog.artists.size, 2);
    const updated = reopened.catalog.artists.get(id);
    assert.equal(updated.name, 'Ána Vega');
    assert.equal(updated.traits.Piel, 'Destino');
    assert.equal(updated.traits.Años, '30');
    assert.deepEqual(updated.sites.map(s => s.id).sort(), ['dupe', 'old', 'pending', 'review', 'target']);
    assert.equal(officialSites(updated, all.profiles, stored.domains).length, 5);
    assert.deepEqual(reopened.groups[group].pending.map(s => s.id), ['other']);
    assert.deepEqual(reopened.groups[otherGroup].pending.map(s => s.id), ['outside']);
    assert.equal(reopened.reviewIds.size, 0);
    assert.ok(stored.domains.includes('new.test'));
    assert.equal(updated.posts.length, 3);
    assert.equal(updated.posts.find(p => p.url === shared.url).manual, true);
    assert.equal(reopened.owners.get(discovered.url).length, 2);
    assert.equal(reopened.owners.get(oldPost.url)[0].id, id);
    assert.equal(reopened.owners.has(unavailable.url), false);
    assert.equal(reopened.official.get('old').artist.id, id);
    assert.equal(reopened.official.get('same').artist.id, otherId + 'anavega');
    assert.equal(sites[0].title, 'Nombre anterior');
    assert.ok(index.catalog.artists.has(oldId));
  });
}

test('a rejected name leaves ambiguous profiles for review and can transfer a post to the opposite group', async () => {
  const sites = [
    bookmark('label', 'Listado | Ana Vega y Eva Mar', 'https://red.test/profile/1'),
    bookmark('second', 'Listado | Ana Ruiz', 'https://red.test/profile/2'),
    bookmark('ana', 'Ana', 'https://red.test/ana'),
    bookmark('vega', 'Ana Vega', 'https://red.test/ana-vega'),
    bookmark('eva', 'Eva Mar', 'https://red.test/eva-mar'),
    men[0],
  ];
  const post = bookmark('post', 'Listado', 'https://blog.test/1', 'bar');
  const all = artistSources([...sites, post], bothFolders, 'bar');
  const women = formArtists(indexArtists(emptyCatalog(), all), 10).catalog;
  const both = formArtists(indexArtists(women, all), 10, 'artH').catalog;
  const linked = await linkSearchPosts([post], both, all, new AbortController().signal);
  const changed = artistSources([...sites, { ...post, title: 'Listado con Leo Pérez' }], bothFolders, 'bar');
  const index = indexArtists(linked.catalog, changed);
  const result = await rejectArtist(index, index.catalog.artists.get('listado'));
  const after = indexArtists(result.catalog, changed);
  assert.equal(after.reviewIds.has('label'), true);
  assert.equal(after.official.get('second').artist.id, 'anaruiz');
  assert.deepEqual(after.owners.get(post.url).map(a => a.id), ['h:leoperez']);
});

test('a spelling correction searches again without taking manually assigned websites or other pending names', async () => {
  const post = bookmark('p', 'Ana López', 'https://blog.test/ana', 'bar');
  const known = bookmark('manual', 'Ana López', 'https://web.test/profile/1');
  const unrelated = bookmark('other', 'Leo Pérez | Ana López', 'https://web.test/profile/2');
  const all = artistSources([profiles[0], profiles[2], known, profiles[1], unrelated, post], folders, 'bar');
  const saved = formArtists(indexArtists(emptyCatalog(), all), 3).catalog;
  const corrected = assignProfile(saved, known, 'Leo Pérez', saved.artists.get('analopez'));
  const index = indexArtists(corrected, all);
  const renamed = await editArtist(index, { ...index.catalog.artists.get('analopez'), name: 'ANA LOPEZ' });
  const after = indexArtists(renamed, all);
  assert.equal(after.official.get('manual').artist.id, 'leoperez');
  assert.equal(after.official.get('b').artist.id, 'analopez');
  assert.deepEqual(after.groups.art.pending.map(item => item.id), ['other']);
  assert.deepEqual(after.owners.get(post.url).map(a => a.id), ['analopez']);
});

test('official priorities require a free slot, reorder only selected rows and keep global ranks when filtered', () => {
  const domains = Array.from({ length: 25 }, (_, i) => 'web' + (i + 1) + '.test');
  const items = domains.flatMap((domain, index) => Array.from({ length: 25 - index }, (_, n) =>
    bookmark(index + '-' + n, 'Artista', 'https://' + domain + '/' + n, n % 2 ? 'art' : 'men')));
  const all = artistSources(items, bothFolders, 'bar');
  const catalog = indexArtists({ ...emptyCatalog(), domains: [...domains].reverse() }, all).catalog;
  assert.deepEqual(catalog.domains, domains);
  const rows = filterOfficialDomains(catalog.domains, '');
  assert.equal(rows.filter(row => row.principal).length, 10);
  assert.equal(rows[9].principal, true);
  assert.equal(rows[10].principal, false);
  assert.deepEqual(filterOfficialDomains(domains, ' WEB21. '), [{ domain: domains[20], rank: 21, principal: false }]);
  assert.deepEqual(filterOfficialDomains(domains, 'missing'), []);
  assert.equal(promoteDomain(catalog, domains[9], all.domainCounts), catalog);
  assert.equal(promoteDomain(catalog, 'unknown.test', all.domainCounts), catalog);
  assert.throws(() => promoteDomain(catalog, domains[20], all.domainCounts), /10 webs principales/);
  assert.equal(movePrimaryDomain(catalog, domains[0], -1), catalog);
  assert.equal(movePrimaryDomain(catalog, domains[9], 1), catalog);
  assert.equal(movePrimaryDomain(catalog, domains[10], -1), catalog);
  const swapped = movePrimaryDomain(catalog, domains[3], -1);
  assert.deepEqual(swapped.domains.slice(2, 4), [domains[3], domains[2]]);
  const restored = movePrimaryDomain(swapped, domains[3], 1);
  assert.deepEqual(restored.domains, domains);
  const freed = indexArtists(demoteDomain(restored, domains[9], all.domainCounts), all).catalog;
  assert.equal(primaryDomainCount(freed), 9);
  assert.equal(filterOfficialDomains(freed.domains, 'web10', primaryDomainCount(freed))[0].principal, false);
  const promoted = promoteDomain(freed, domains[20], all.domainCounts);
  assert.deepEqual(promoted.domains.slice(0, 10), [domains[20], ...domains.slice(0, 9)]);
  assert.deepEqual(promoted.domains.slice(10), domains.slice(9).filter(d => d !== domains[20]));
  assert.deepEqual(filterOfficialDomains(promoted.domains, 'web21'), [{ domain: domains[20], rank: 1, principal: true }]);
  assert.equal(filterOfficialDomains(promoted.domains, 'web10')[0].principal, false);
  assert.deepEqual(catalog.domains, domains);
  const extra = Array.from({ length: 35 }, (_, i) =>
    bookmark('new-' + i, 'Otra', 'https://web25.test/new/' + i, 'men'));
  const changed = artistSources([...items, ...extra], bothFolders, 'bar');
  const reopened = indexArtists(structuredClone(promoted), changed).catalog;
  assert.deepEqual(reopened.domains.slice(0, 10), promoted.domains.slice(0, 10));
  assert.equal(reopened.domains[10], domains[24]);
  const twice = promoteDomain(demoteDomain(reopened, domains[8], changed.domainCounts), domains[10], changed.domainCounts);
  assert.equal(twice.domains[0], domains[10]);
  assert.equal(twice.domains[1], domains[20]);
  assert.equal(twice.domains[10], domains[24]);
  assert.equal(twice.domains[11], domains[8]);
  assert.equal(new Set(twice.domains).size, 25);
});

test('removing all shared priorities leaves zero selected across automatic registrations and reloads', () => {
  const catalog = formArtists(indexArtists(emptyCatalog(), source), 3).catalog;
  const freed = catalog.domains.reduce((next, domain) => demoteDomain(next, domain, source.domainCounts), catalog);
  const items = [...profiles, bookmark('new', 'Luz', 'https://another.test/luz')];
  const updated = syncProfiles(items, freed);
  assert.equal(primaryDomainCount(updated), 0);
  assert.equal(updated.domains[0], 'red.test');
  const promoted = promoteDomain(updated, 'another.test', source.domainCounts);
  assert.equal(primaryDomainCount(promoted), 1);
  assert.equal(promoted.domains[0], 'another.test');
});

test('a legacy manual list keeps only ten priorities and sorts all other existing and new domains by count', () => {
  const firstTen = Array.from({ length: 10 }, (_, i) => 'fixed' + i + '.test');
  const legacy = { ...emptyCatalog(), domains: [...firstTen, 'zero.test', 'web.test', 'red.test'], domainOrder: 'manual' };
  const all = artistSources([...profiles, ...[1, 2, 3].map(i =>
    bookmark('new' + i, 'Alex', 'https://new.test/' + i, 'men'))], bothFolders, 'bar');
  const index = indexArtists(legacy, all);
  assert.deepEqual(index.catalog.domains, [...firstTen, 'red.test', 'web.test', 'zero.test']);
  const formed = formArtists(index, 3, 'artH').catalog;
  assert.deepEqual(formed.domains, [...firstTen, 'new.test', 'red.test', 'web.test', 'zero.test']);
  assert.equal(formed.domainOrder, 'primary');
});

for (const [group, folder, id, otherId] of [['art', 'art', 'alex', 'h:alex'], ['artH', 'men', 'h:alex', 'alex']]) {
  test(group + ' only one personal URL wins over the shared order, including on duplicate bookmarks and after reload', () => {
    const other = group === 'artH' ? 'art' : 'men';
    const primary = bookmark('one', 'Alex', 'https://red.test/main', folder);
    const secondary = bookmark('two', 'Alex', 'https://web.test/other', folder);
    const copy = { ...secondary, id: 'copy' };
    const third = bookmark('three', 'Alex', 'https://web.test/third', folder);
    const others = [
      bookmark('other1', 'Alex', 'https://red.test/other', other),
      bookmark('other2', 'Alex', 'https://web.test/other2', other),
    ];
    const items = [primary, secondary, third, copy, ...others];
    const all = artistSources(items, bothFolders, 'bar');
    const first = formArtists(indexArtists(emptyCatalog(), all), 10).catalog;
    const both = formArtists(indexArtists(first, all), 10, 'artH').catalog;
    const saved = { ...both, domains: ['red.test', 'web.test'], domainOrder: 'primary' };
    const initial = indexArtists(saved, all);
    assert.equal(initial.official.get('one').main, true);
    assert.throws(() => setArtistPrimary(initial.catalog, id, others[1].url), /pertenece/);
    const custom = setArtistPrimary(initial.catalog, id, secondary.url);
    assert.equal(custom.domains, initial.catalog.domains);
    assert.equal(custom.artists.get(otherId), initial.catalog.artists.get(otherId));
    assert.equal(initial.catalog.artists.get(id).primaryUrl, undefined);
    assert.equal(setArtistPrimary(custom, id, secondary.url), custom);
    const stored = catalogForWrite(saved, initial.catalog, custom);
    const reopened = indexArtists(structuredClone(stored), all);
    const mains = index => [...index.official.entries()].filter(([, value]) => value.main && value.artist.id === id)
      .map(([key]) => key);
    assert.deepEqual(mains(reopened), ['two']);
    assert.equal(reopened.official.get('other1').main, true);
    const rows = directoryRows(reopened.catalog, all.profiles);
    assert.equal(rows.find(row => row.artist.id === id).sites[0].id, 'two');
    assert.equal(rows.find(row => row.artist.id === otherId).sites[0].id, 'other1');
    const changed = setArtistPrimary(reopened.catalog, id, third.url);
    const reordered = indexArtists({ ...changed, domains: ['web.test', 'red.test'] }, all);
    assert.deepEqual(mains(reordered), ['three']);
    assert.equal(reordered.official.get('other2').main, true);
    const without = (...ids) => artistSources(items.filter(item => !ids.includes(item.id)), bothFolders, 'bar');
    assert.deepEqual(mains(indexArtists(stored, without('two'))), ['copy']);
    assert.deepEqual(mains(indexArtists(stored, without('two', 'copy'))), ['one']);
    const reassigned = assignProfile(stored, secondary, 'Ariel', stored.artists.get(id), group);
    assert.equal(reassigned.artists.get(id).primaryUrl, undefined);
    assert.deepEqual(mains(indexArtists(reassigned, all)), ['one']);
  });
}

test('a personal URL survives a rename, while a merge prefers the existing destination choice', async () => {
  const extra = bookmark('extra', 'Leo Pérez', 'https://web.test/leop');
  const all = artistSources([...profiles, extra], folders, 'bar');
  const initial = formArtists(indexArtists(emptyCatalog(), all), 10).catalog;
  const ana = setArtistPrimary(initial, 'analopez', profiles[1].url);
  const index = indexArtists(ana, all);
  const renamed = await editArtist(index, { ...ana.artists.get('analopez'), name: 'Ana Vega' });
  assert.equal(renamed.artists.get('anavega').primaryUrl, profiles[1].url);
  const both = setArtistPrimary(renamed, 'leoperez', extra.url);
  const merged = await editArtist(indexArtists(both, all), { ...both.artists.get('anavega'), name: 'Leo Pérez' });
  assert.equal(merged.artists.get('leoperez').primaryUrl, extra.url);
  const result = indexArtists(merged, all);
  assert.equal(result.official.get('extra').main, true);
  assert.equal([...result.official.values()].filter(site => site.main).length, 1);
});

test('ascending directory orders count distinct sites, include zero posts and break ties by name', () => {
  const entries = [
    bookmark('1', 'Zoe', 'https://one.test/z'),
    bookmark('2', 'Ana', 'https://one.test/a'),
    bookmark('3', 'Ana', 'https://two.test/a'),
    bookmark('4', 'Bea', 'https://one.test/b'),
    bookmark('5', 'Bea', 'https://one.test/b'),
    bookmark('6', 'Ana', 'https://three.test/a'),
    bookmark('7', 'Leo', 'https://one.test/l', 'men'),
    bookmark('8', 'Leo', 'https://two.test/l', 'men'),
    bookmark('9', 'Tom', 'https://one.test/t', 'men'),
  ];
  const one = bookmark('p', 'Uno', 'https://blog.test/1', 'bar');
  const two = bookmark('q', 'Dos', 'https://blog.test/2', 'bar');
  const source = artistSources([...entries, one, two], bothFolders, 'bar');
  const women = formArtists(indexArtists(emptyCatalog(), source), 10).catalog;
  const both = formArtists(indexArtists(women, source), 10, 'artH').catalog;
  const linked = addPostArtists(addPostArtists(both, source, one, ['zoe', 'ana', 'h:tom']), source, two, ['zoe']);
  const sorted = (group, order, filters = emptyFilters) => {
    const rows = directoryRows(linked, source.profiles, group);
    return filterDirectory(rows, '', filters, order).items.map(row => row.artist.name);
  };
  assert.deepEqual(sorted('art', 'sites-asc'), ['Bea', 'Zoe', 'Ana']);
  assert.deepEqual(sorted('art', 'sites'), ['Ana', 'Bea', 'Zoe']);
  assert.deepEqual(sorted('art', 'posts-asc'), ['Bea', 'Ana', 'Zoe']);
  assert.deepEqual(sorted('art', 'posts-asc', { ...emptyFilters, domain: 'two.test' }), ['Ana']);
  assert.deepEqual(sorted('art', 'posts'), ['Zoe', 'Ana', 'Bea']);
  assert.deepEqual(sorted('artH', 'sites-asc'), ['Tom', 'Leo']);
  assert.deepEqual(sorted('artH', 'posts-asc'), ['Leo', 'Tom']);
});

test('deletion promotes the best remaining URL and replaces depleted shared priorities by live weight', () => {
  const top = Array.from({ length: 10 }, (_, i) => 'web' + i + '.test');
  const profiles = top.map((host, i) => bookmark('a' + i, 'Ana', 'https://' + host + '/ana'));
  const copy = bookmark('m', 'Leo', 'https://sub.web0.test/leo', 'men');
  const others = [
    bookmark('b', 'Ana', 'https://small.test/ana'),
    bookmark('c', 'Ana', 'https://large.test/ana'),
    bookmark('d', 'Leo', 'https://large.test/leo', 'men'),
    bookmark('e', 'Ema', 'https://large.test/ema'),
  ];
  const items = [...profiles, copy, ...others];
  const all = artistSources(items, bothFolders, 'bar');
  const women = formArtists(indexArtists(emptyCatalog(), all), 100).catalog;
  const both = formArtists(indexArtists(women, all), 100, 'artH').catalog;
  const catalog = { ...both, domains: [...top, 'small.test', 'large.test'], domainOrder: 'primary' };
  const chosen = setArtistPrimary(catalog, 'ana', profiles[3].url);
  function afterDeletion(saved, ids) {
    return indexArtists(structuredClone(saved), artistSources(items.filter(item => !ids.includes(item.id)), bothFolders, 'bar'));
  }
  const secondaryRemoved = afterDeletion(chosen, ['a0']);
  assert.equal(secondaryRemoved.official.get('a3').main, true);
  assert.deepEqual(secondaryRemoved.catalog.domains.slice(0, 10), top);
  const first = afterDeletion(chosen, ['a3']);
  assert.equal(first.official.has('a3'), false);
  assert.equal(first.catalog.artists.get('ana').primaryUrl, undefined);
  assert.equal(first.official.get('a0').main, true);
  assert.deepEqual(first.catalog.domains.slice(0, 10), [...top.filter(host => host !== 'web3.test'), 'large.test']);
  assert.equal(first.catalog.domains.at(-1), 'web3.test');
  const second = afterDeletion(chosen, ['a3', 'a0', 'm']);
  assert.equal(second.official.get('a1').main, true);
  assert.equal(second.official.get('d').main, true);
  assert.deepEqual(second.catalog.domains.slice(8, 10), ['large.test', 'small.test']);
  const last = afterDeletion(chosen, profiles.map(item => item.id));
  const ana = directoryRows(last.catalog, last.source.profiles).find(row => row.artist.id === 'ana');
  assert.equal(ana.sites[0].id, 'c');
  assert.equal(last.official.get('c').main, true);
  assert.equal(last.official.get('b').main, false);
  const none = afterDeletion(chosen, [...profiles.map(item => item.id), 'b', 'c']);
  assert.equal(directoryRows(none.catalog, none.source.profiles).some(row => row.artist.id === 'ana'), false);
});
