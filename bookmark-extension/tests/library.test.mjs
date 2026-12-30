import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'vite';

// Run the actual TypeScript modules on the project's existing Node 18 + Vite toolchain.
async function loadModule(entry) {
  const bundle = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, lib: { entry, formats: ['es'] } },
  });
  const { code } = (bundle[0] ?? bundle).output[0];
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}

const { indexFolder, indexDetected, filterBookmarks, getScanCandidates, sortByDate, checkedInScope } =
  await loadModule('src/utils/library.ts');
const { findPlayerFrameIds } = await loadModule('src/utils/media/embedMetadata.ts');
const { getThumbnailData } = await loadModule('src/utils/media/thumbnailRuleUtils.ts');
const { requestScan } = await loadModule('src/utils/scanClient.ts');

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
