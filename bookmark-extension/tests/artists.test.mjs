import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './loadModule.mjs';

const {
  artistSources, catalogForWrite, emptyCatalog, formArtists, indexArtists, officialDomain, officialSites,
  assignProfile, updateArtist, matchesArtist, findArtistPosts, linkSearchPosts, addPostArtists,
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

test('groups across batches, ranks by domain and suppresses duplicate URLs without repeating a batch', () => {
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
  assert.equal(officialSites(more.catalog.artists.get('analopez'), expanded.profiles, []).length, 2);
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

test('official web priority counts art bookmarks, respects manual edits and can return to automatic order', () => {
  const items = [profiles[1], profiles[0], profiles[2],
    bookmark('d', 'Ada', 'https://cdn.red.test/ada'),
    bookmark('e', 'Nora', 'https://third.test/nora'),
    bookmark('p', 'Ana López', 'https://web.test/post', 'bar')];
  const all = artistSources(items, folders, 'bar');
  assert.equal(all.groups.art.domainCounts.get('red.test'), 3);
  assert.equal(all.groups.art.domainCounts.get('web.test'), 1);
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
  assert.equal(moved.domainOrder, 'manual');
  assert.deepEqual(moved.domains, ['red.test', 'web.test']);
});

test('directory filters include secondary sites, count each artist once per domain and sort by distinct websites or posts', () => {
  const all = artistSources([...profiles,
    bookmark('d', 'Ana López', 'https://web.test/another'),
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
  assert.equal(listed.items[0].sites.length, 3);
  assert.equal(filterDirectory(rows, '', emptyFilters, 'posts').items[0].artist.id, 'leoperez');
  assert.equal(filterDirectory(rows, '', emptyFilters, 'name').items[0].artist.id, 'abel');
  const secondary = filterDirectory(rows, '', { ...emptyFilters, domain: 'web.test', webs: 'many', posts: 'without' }, 'sites');
  assert.deepEqual(secondary.items.map(item => item.artist.id), ['analopez']);
  const combined = { domain: 'red.test', webs: 'one', posts: 'with', traits: { Técnica: 'Óleo' } };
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

test('same names stay separate and artH batches never change art progress, corrections or official priorities', () => {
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
  assert.deepEqual(index.catalog.domains, legacy.domains);
  assert.deepEqual(index.catalog.men.domains, ['other.test', 'web.test']);
  assert.equal(index.official.get('m2').main, true);
  assert.equal(index.official.get('m1').main, false);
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
  assert.equal(saved.domains, legacy.domains);
  assert.equal(saved.review, legacy.review);
  assert.deepEqual(saved.men.domains, ['other.test', 'web.test']);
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
  assert.throws(() => updateArtist(indexed.catalog, { ...ana, name: 'Leo Pérez' }), /ya existe/);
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
  assert.equal(source.groups.art.domainCounts.get('red.test'), 1);
  assert.equal(source.other.get('a').contentType, 'Video');
  assert.equal(formArtists(index, 10).processed, 0);
  const excluded = indexArtists(saved, change(['a', 'b']));
  assert.deepEqual(excluded.owners.get(post.url).map(artist => artist.id), ['leoperez']);
  assert.equal(indexArtists(saved, all).official.get('a').main, true);
});
