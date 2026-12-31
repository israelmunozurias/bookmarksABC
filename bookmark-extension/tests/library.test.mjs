import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './loadModule.mjs';

const { indexFolder, indexDetected, filterBookmarks, filterByArtists, sortLibrary, getScanCandidates, sortByDate, checkedInScope } =
  await loadModule('src/utils/library.ts');
const { artistSources } = await loadModule('src/utils/artists.ts');
const { findPlayerFrameIds } = await loadModule('src/utils/media/embedMetadata.ts');
const { getThumbnailData } = await loadModule('src/utils/media/thumbnailRuleUtils.ts');
const { requestScan } = await loadModule('src/utils/scanClient.ts');
const { pendingDestination } = await loadModule('src/utils/pendingFolder.ts');

test('pending 2 is only resolved on the bar, for live sites from either artist tree', async t => {
  const previous = globalThis.chrome;
  t.after(() => { globalThis.chrome = previous; });
  const women = { id: 'a', parentId: '1', title: 'art', children: [] };
  const men = { id: 'h', parentId: '1', title: 'artH', children: [] };
  const sub = { id: 'sub', parentId: 'h', title: 'pending 2', children: [] };
  men.children.push(sub);
  const ana = { id: '11', title: 'Ana', parentId: 'a', url: 'https://web.test/ana' };
  const leo = { id: '12', title: 'Leo', parentId: 'sub', url: 'https://web.test/leo' };
  women.children.push(ana);
  sub.children.push(leo);
  const bar = { id: '1', parentId: '0', title: 'Barra', children: [women, men] };
  let creates = 0;
  globalThis.chrome = { bookmarks: {
    getTree: async () => [{ id: '0', children: [bar] }],
    async create(input) {
      creates++;
      assert.deepEqual(input, { parentId: '1', title: 'pending 2' });
      const folder = { ...input, id: 'new', children: [] };
      bar.children.push(folder);
      return folder;
    },
  } };
  assert.equal((await pendingDestination(leo)).id, 'new');
  assert.equal((await pendingDestination(ana)).id, 'new');
  assert.equal(creates, 1);
  await assert.rejects(pendingDestination({ ...ana, url: 'https://web.test/changed' }), /cambió/);
  ana.parentId = 'new';
  await assert.rejects(pendingDestination(ana), /cambió/);
});

function bookmark(id, folderId, domain, extra = {}) {
  return {
    id, folderId, domain, url: `https://${domain}/${id}`, httpOrigin: `https://${domain}`,
    title: 'Guía ' + id, dateAdded: '2026-01-0' + id, categories: [], isDead: false, ...extra,
  };
}
const items = [
  bookmark('1', 'root', 'example.test'),
  bookmark('2', 'nested', 'example.test', { categories: ['Educación'] }),
  bookmark('3', 'nested', 'other.test', { isDead: true }),
  bookmark('4', 'outside', 'other.test'),
];
const folder = indexFolder(items, new Set(['root', 'nested']), 'root');

test('browsing, recursive search and scan scope use the same collection', () => {
  assert.deepEqual(folder.direct, [items[0]]);
  assert.equal(folder.all.length, 3);
  assert.deepEqual(folder.domains[0], { domain: 'example.test', count: 2 });
  assert.deepEqual(filterBookmarks(folder.all, ' EDUCACIÓN ', 'example.test'), [items[1]]);
  assert.deepEqual(filterBookmarks(folder.all, 'guía', 'other.test'), [items[2]]);
  assert.deepEqual(filterBookmarks(folder.all, '/2', null), [items[1]]);
  assert.deepEqual(getScanCandidates([...folder.all, { ...items[0], httpOrigin: null }]), items.slice(0, 2));
});

test('Library searches skip both artist trees by folder, including reclassified, pending and nested bookmarks', () => {
  const folders = [
    { id: 'root', title: 'Barra', parentId: null },
    { id: '62150', title: 'Renombrada', parentId: 'root' },
    { id: 'nested', title: 'Perfiles', parentId: '62150' },
    { id: 'men', title: ' artH ', parentId: 'root' },
    { id: 'deep', title: 'Más perfiles', parentId: 'men' },
    { id: 'other', title: 'Artículos', parentId: 'root' },
  ];
  const entries = [
    bookmark('1', '62150', 'women.test', { title: 'Ana' }),
    bookmark('2', 'nested', 'archive.test', { notArtist: true, categories: ['Ana'] }),
    bookmark('3', 'men', 'men.test', { title: 'Ana' }),
    bookmark('4', 'deep', 'men.test', { url: 'https://men.test/ana' }),
    bookmark('5', 'other', 'women.test', { title: 'Ana', contentType: 'Art', url: 'https://women.test/1' }),
    bookmark('6', 'root', 'blog.test', { categories: ['Ana'] }),
  ];
  const { artistFolderIds, profiles } = artistSources(entries, folders, 'root');
  const ids = new Set(folders.map(folder => folder.id));
  const search = indexFolder(entries, ids, 'root', artistFolderIds);
  assert.deepEqual(filterBookmarks(search.all, 'ana', null), entries.slice(4));
  assert.deepEqual(search.domains, [{ domain: 'women.test', count: 1 }, { domain: 'blog.test', count: 1 }]);
  assert.deepEqual(getScanCandidates(search.all), entries.slice(4));
  assert.equal(indexFolder(entries, new Set(['nested']), 'nested', artistFolderIds).all.length, 0);
  assert.deepEqual(indexFolder(entries, ids, 'nested', artistFolderIds, 'browse').direct, [entries[1]]);
  assert.deepEqual(indexFolder(entries, ids, 'root', artistFolderIds, 'browse').domains, search.domains);
  assert.deepEqual([...profiles.keys()], ['1', '3', '4']);
});

test('sorting preserves the source order and paused progress uses exact IDs', () => {
  assert.deepEqual(sortByDate(folder.all, 'date-desc').map(b => b.id), ['3', '2', '1']);
  assert.deepEqual(folder.all.map(b => b.id), ['1', '2', '3']);
  assert.equal(checkedInScope({
    status: 'stopped', bookmarkIds: ['1', '2'], nextIndex: 1, checkedBookmarkIds: ['2'],
  }, [items[0]]), 0);
});

test('edited, archived and out-of-scope URLs do not appear among detected results', () => {
  const results = Object.fromEntries(items.map(item => [item.id, { url: item.url }]));
  results['1'].url = 'https://example.test/old';
  const detected = indexDetected(folder.byId, results);
  assert.deepEqual([...detected.ids], ['2']);
  assert.deepEqual([...detected.byDomain], [['example.test', 1]]);
});

test('media lookup includes nested player frames regardless of order and skips failed frames', () => {
  const frames = [
    { frameId: 3, parentFrameId: 2, url: 'about:blank' },
    { frameId: 2, parentFrameId: 1, url: 'https://cdn.test/video' },
    { frameId: 1, parentFrameId: 0, url: 'https://media.test/player/42/' },
    { frameId: 4, parentFrameId: 1, url: 'about:blank', errorOccurred: true },
    { frameId: 5, parentFrameId: 0, url: 'https://media.test/player/43' },
  ];
  assert.deepEqual(findPlayerFrameIds(frames, new URL('https://media.test/player/42')), [3, 2, 1]);
});

test('thumbnail rules preserve automatic page, image, file and player previews', () => {
  const url = 'https://example.test/videos/123';
  const rule = { id: 'a', name: 'Test', domain: 'example.test', type: 'image', template: '{origin}/{id}.jpg' };
  assert.equal(getThumbnailData(url, []).type, 'page');
  assert.equal(getThumbnailData(url, [rule]).imageUrl, 'https://example.test/123.jpg');
  const player = getThumbnailData(url, [{ ...rule, type: 'embed', template: '{origin}/embed/{id}' }]);
  assert.equal(player.iframeAllowed, true);
  const video = getThumbnailData(url + '.mp4?source=site', []);
  assert.equal(video.type, 'embed');
  assert.equal(video.iframeAllowed, false);
  assert.equal(getThumbnailData('chrome://settings', []).type, 'none');
});

test('the UI requests each origin once and stops a scan with mismatched filters', async t => {
  const calls = [];
  let origins;
  const previous = globalThis.chrome;
  t.after(() => { globalThis.chrome = previous; });
  globalThis.chrome = {
    permissions: { request: async input => { origins = input.origins; return true; } },
    runtime: { sendMessage: async command => {
      calls.push(command.type);
      return { ok: true, protocolVersion: 2, scope: { folderId: 'wrong' }, total: 2 };
    } },
  };
  await assert.rejects(requestScan(items.slice(0, 2), {
    folderId: 'root', searchQuery: '', domain: null,
  }), /filtros/);
  assert.deepEqual(origins, ['https://example.test/*']);
  assert.deepEqual(calls, ['dead-url-scan/handshake', 'dead-url-scan/start', 'dead-url-scan/stop']);
});

test('artist and type filters combine before sorting by distinct artist count and descending date', () => {
  const posts = items.map((item, index) => ({
    ...item, contentType: index === 3 ? 'Art' : 'Video', favoriteType: index === 2 ? 'auto' : 'manual',
  }));
  const owners = new Map([
    [posts[0].url, [{ name: 'Ana López' }, { name: 'Leo Pérez' }]],
    [posts[1].url, [{ name: 'Leo Pérez' }]],
    [posts[3].url, [{ name: 'Carla' }]],
  ]);
  const filters = { association: 'with', artistQuery: ' LOPEZ ', contentType: 'Video', favoriteType: 'manual' };
  const initial = filterBookmarks(posts, 'guía', null, filters);
  assert.deepEqual(initial, posts.slice(0, 2));
  assert.deepEqual(filterByArtists(initial, filters, owners), [posts[0]]);
  assert.deepEqual(filterByArtists(posts, { ...filters, association: 'without', artistQuery: '' }, owners), [posts[2]]);
  assert.deepEqual(sortLibrary(posts, 'artists-desc', owners).map(b => b.id), ['1', '4', '2', '3']);
  assert.deepEqual(posts.map(b => b.id), ['1', '2', '3', '4']);
});

test('Art uses folder profiles before processing, combines with artist names and preserves explicit types elsewhere', () => {
  const entries = [
    bookmark('w', 'art', 'test.com', { contentType: 'Sin tipo' }),
    bookmark('m', 'artH', 'test.com', { contentType: 'Video' }),
    bookmark('p', 'elsewhere', 'test.com', { contentType: 'Art' }),
    bookmark('n', 'elsewhere', 'test.com', { contentType: 'Sin tipo' }),
  ];
  const profiles = new Map(entries.slice(0, 2).map(entry => [entry.id, entry]));
  const filters = { association: 'all', artistQuery: '', contentType: 'Art', favoriteType: '' };
  const art = filterBookmarks(entries, '', null, filters, profiles);
  assert.deepEqual(art, entries.slice(0, 3));
  assert.deepEqual(filterBookmarks(entries, '', null, { ...filters, contentType: 'Sin tipo' }, profiles), [entries[3]]);
  assert.equal(entries[1].contentType, 'Video');
  const official = new Map([['m', { artist: { name: 'Leo Pérez' } }]]);
  assert.deepEqual(filterByArtists(art, { ...filters, association: 'with', artistQuery: 'perez' }, new Map(), official), [entries[1]]);
  assert.equal(sortLibrary(art, 'artists-desc', new Map(), official)[0].id, 'm');
});

test('related artists use their live profile folders even with conflicting IDs and saved sex fields', () => {
  const woman = { id: 'h:ana', name: 'Ana', sites: [{ id: 'a' }], traits: { Sexo: 'Hombre' } };
  const man = { id: 'leo', name: 'Leo', sites: [{ id: 'l' }], traits: { Sexo: 'Mujer' } };
  const owners = new Map([[items[0].url, [woman]], [items[1].url, [man]], [items[2].url, [man, woman]]]);
  const folders = new Map([['a', 'art'], ['l', 'artH']]);
  const result = (association, artistQuery = '') =>
    filterByArtists(items, { association, artistQuery }, owners, undefined, folders).map(item => item.id);
  assert.deepEqual(result('women'), ['1', '3']);
  assert.deepEqual(result('men'), ['2', '3']);
  assert.deepEqual(result('both'), ['3']);
  assert.deepEqual(result('men', 'ana'), []);
  assert.deepEqual(result('women', 'leo'), []);
});

test('group filters include official and pending profiles, while Ambos requires a mixed post', () => {
  const ana = { id: 'ana', name: 'Ana' };
  const leo = { id: 'h:leoperez', name: 'Leo Pérez' };
  const posts = [...items, bookmark('5', 'art', 'profile.test'), bookmark('6', 'artH', 'profile.test')];
  const owners = new Map([
    [posts[0].url, [ana, { id: 'maria', name: 'María' }]],
    [posts[1].url, [leo]],
    [posts[2].url, [leo, ana]],
  ]);
  const official = new Map([['5', { artist: ana }]]);
  const groups = new Map([['5', 'art'], ['6', 'artH']]);
  const result = (association, artistQuery = '') =>
    filterByArtists(posts, { association, artistQuery }, owners, official, groups).map(item => item.id);
  assert.deepEqual(result('women'), ['1', '3', '5']);
  assert.deepEqual(result('men'), ['2', '3', '6']);
  assert.deepEqual(result('both'), ['3']);
  assert.deepEqual(result('women', 'leo'), []);
  assert.deepEqual(result('both', 'perez'), ['3']);
  assert.deepEqual(result('men', 'perez'), ['2', '3']);
  assert.deepEqual(result('with'), ['1', '2', '3', '5']);
  assert.deepEqual(result('without'), ['4', '6']);
});
