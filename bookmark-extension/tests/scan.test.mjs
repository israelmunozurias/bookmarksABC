import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { bookmark, createScanner } from './scanHarness.mjs';

const response = (status, body = null) => new Response(body, { status });
const items = (...paths) => paths.map((path, i) => bookmark(i, 'https://site.test/' + path));

test('filters, nested Caídos and shared URLs preserve the original IDs and fragments', async () => {
  const nodes = [
    ...items('page#a', 'page#b', 'page?q=1', 'page?q=2', 'outside'),
    bookmark(5, 'chrome://settings/'), bookmark(6, 'malformed'),
    { title: ' CAIDOS ', id: '7', children: [
      { title: 'Nested', id: '8', children: [bookmark(9, 'https://dead.test/')] },
    ] },
  ];
  const calls = [];
  const scanner = await createScanner(nodes, async (url, init) => {
    calls.push([url, init.credentials]);
    return response(url.endsWith('page') ? 410 : 200);
  });
  const started = await scanner.start(['0', '1', '2', '2', '3', '5', '6', '9', '10']);
  assert.equal(started.total, 4);
  const result = await scanner.waitFor();
  assert.deepEqual(calls, [
    ['https://site.test/page', 'omit'],
    ['https://site.test/page?q=1', 'omit'],
    ['https://site.test/page?q=2', 'omit'],
  ]);
  assert.deepEqual(Object.keys(result.results), ['0', '1']);
  assert.equal(result.results[1].url, nodes[1].url);
  assert.equal(result.nextIndex, 4);
  assert.equal(scanner.stats.trees, 1);
  assert.equal(scanner.alarms.has('dead-url-scan'), false);
});

test('HTTP errors, network failures, HTML signals and access restrictions remain distinct', async () => {
  const pages = [
    [404], [410], [200, '<title>Page not found</title>'],
    [200, '<div class="error"><b>Página no encontrada</b></div>'],
    [200, '<script><h1>Not found</h1></script><!-- <title>Not found</title> -->'],
    [200, '<title>Welcome</title><p>Not found</p>'],
    [401], [403], [429], [500], [503], [0], [405], [200, '<h2>Video has been removed</h2>'],
    [200, '<div class="error"></div><p>Not available</p>'],
  ];
  const scanner = await createScanner(items(...pages.keys()), async (url, { method }) => {
    const [status, body] = pages[Number(new URL(url).pathname.slice(1))];
    if (!status) throw new Error('Offline');
    if (method === 'HEAD') return response(404);
    return response(status, body);
  });
  await scanner.start();
  const state = await scanner.waitFor();
  assert.deepEqual(Object.keys(state.results), ['0', '1', '2', '3', '12', '13']);
  assert.deepEqual(state.unverifiedBookmarkIds.sort(), ['6', '7', '8', '9', '10', '11'].sort());
  assert.equal(scanner.stats.requests, pages.length + 1);
});

test('a slow request cannot block the next 30 bookmarks, and concurrency stays bounded', async () => {
  const nodes = Array.from({ length: 180 }, (_, id) =>
    bookmark(id, `https://site${Math.floor(id / 30)}.test/${id}`));
  const active = new Map();
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  let pending = 0;
  let peak = 0;
  let peakAtOrigin = 0;
  const scanner = await createScanner(nodes, async url => {
    const { origin, pathname } = new URL(url);
    const count = (active.get(origin) ?? 0) + 1;
    active.set(origin, count);
    peakAtOrigin = Math.max(peakAtOrigin, count);
    peak = Math.max(peak, ++pending);
    if (pathname === '/0') await delayed;
    await delay(1);
    active.set(origin, active.get(origin) - 1);
    pending--;
    return response(200);
  });
  await scanner.start();
  await scanner.waitFor(() => scanner.stats.requests === nodes.length);
  release();
  const state = await scanner.waitFor();
  assert.equal(new Set(state.checkedBookmarkIds).size, nodes.length);
  assert.equal(peak, 20);
  assert.ok(peakAtOrigin <= 6);
  assert.equal(scanner.stats.writes, 2);
});

test('stop aborts outstanding requests, resume skips out-of-order completions, reset clears state', async () => {
  const calls = [];
  let slow = true;
  const scanner = await createScanner(items('slow', 'fast'), async (url, { signal }) => {
    calls.push(url);
    if (slow && url.endsWith('slow')) await delay(3000, undefined, { signal });
    return response(404);
  });
  await scanner.start();
  await scanner.waitFor(state => state.nextIndex === 1);
  assert.equal((await scanner.message('reset')).ok, false);
  assert.equal((await scanner.message('dismiss', { bookmarkId: '1' })).ok, true);
  assert.equal(scanner.state().status, 'running');
  assert.deepEqual(scanner.state().results, {});
  await scanner.message('stop');
  assert.equal(scanner.state().status, 'stopped');
  assert.deepEqual(scanner.state().checkedBookmarkIds, ['1']);
  assert.equal(scanner.alarms.has('dead-url-scan'), false);
  slow = false;
  await scanner.start();
  const result = await scanner.waitFor();
  assert.equal(calls.length, 3);
  assert.deepEqual(Object.keys(result.results), ['0']);
  assert.equal((await scanner.message('reset')).ok, true);
  assert.deepEqual(scanner.state().checkedBookmarkIds, []);
  assert.deepEqual(scanner.state().results, {});
});

test('recovery uses completed IDs and remains compatible with older cursor-only scans', async () => {
  for (const checkedBookmarkIds of [['1'], undefined]) {
    const storage = { dead_url_scan_state: {
      status: 'running', scope: { folderId: '0', searchQuery: '', domain: null },
      bookmarkIds: ['0', '1', '2'], nextIndex: 1, checkedBookmarkIds,
      results: {}, dismissedBookmarkIds: ['2'], error: null,
    } };
    const scanner = await createScanner(items('x', 'y', 'z'), async () => response(404), storage);
    chrome.alarms.onAlarm.fire({ name: 'dead-url-scan' });
    const result = await scanner.waitFor();
    assert.deepEqual(Object.keys(result.results), [checkedBookmarkIds ? '0' : '1']);
    assert.equal(result.nextIndex, 3);
    assert.equal(scanner.stats.requests, 1);
  }
});

test('moving a pending folder to Caídos cancels its checks and rebuilds the queue', async () => {
  const children = items('slow');
  const tree = [{ title: 'Folder', id: '10', children }];
  const scanner = await createScanner(tree, async (_, { signal }) => {
    await delay(3000, undefined, { signal });
    return response(404);
  });
  await scanner.start(['0']);
  tree[0].title = 'Caídos';
  scanner.bookmarks.onChanged.fire('10', { title: 'Caídos' });
  const result = await scanner.waitFor();
  assert.equal(result.nextIndex, 0);
  assert.deepEqual(result.results, {});
  assert.equal(scanner.stats.requests, 1);
});

test('a timed-out request remains unverified with no second network attempt', async t => {
  const original = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) =>
    original(fn, ms === 5000 ? 20 : ms, ...args));
  const scanner = await createScanner(items('timeout'), async (_, { signal }) => {
    await delay(3000, undefined, { signal });
    return response(200);
  });
  await scanner.start();
  const result = await scanner.waitFor();
  assert.deepEqual(result.unverifiedBookmarkIds, ['0']);
  assert.equal(scanner.stats.requests, 1);
});

test('limits HTML downloads and skips the body of a media file', async () => {
  let cancelled = false;
  let mediaRead = false;
  const scanner = await createScanner(items('page', 'video'), async url => {
    if (url.endsWith('video')) {
      return {
        status: 200, ok: true, headers: new Headers({ 'Content-Type': 'video/mp4' }),
        get body() { mediaRead = true; },
      };
    }
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('<h1>Not found</h1>' + 'x'.repeat(300000)));
      },
      cancel() { cancelled = true; },
    });
    return response(200, stream);
  });
  await scanner.start();
  const state = await scanner.waitFor();
  assert.deepEqual(Object.keys(state.results), ['0']);
  assert.equal(cancelled, true);
  assert.equal(mediaRead, false);
});

test('simultaneous dismissals cannot overwrite each other', async () => {
  const scanner = await createScanner(items('one', 'two', 'three'), async () => response(404));
  await scanner.start();
  await scanner.waitFor();
  await Promise.all(['0', '1'].map(bookmarkId => scanner.message('dismiss', { bookmarkId })));
  assert.deepEqual(Object.keys(scanner.state().results), ['2']);
  assert.deepEqual(scanner.state().dismissedBookmarkIds, ['0', '1']);
});

test('scan results preserve library artist, content and origin filters', async () => {
  const scanner = await createScanner(items('a', 'b'), async () => response(200));
  const scope = { folderId: '0', searchQuery: '', domain: null, filters: {
    association: 'with', artistQuery: 'Ana', contentType: 'Video', favoriteType: 'manual',
  } };
  const result = await scanner.message('start', { bookmarkIds: ['1'], scope });
  assert.deepEqual(result.scope, scope);
  const completed = await scanner.waitFor();
  assert.deepEqual(completed.scope, scope);
  assert.deepEqual(completed.bookmarkIds, ['1']);
});

test('the scanner accepts each artist group filter and returns the selected scope', async () => {
  for (const association of ['women', 'men', 'both']) {
    const scanner = await createScanner(items('mixed'), async () => response(200));
    const scope = { folderId: '0', searchQuery: '', domain: null, filters: {
      association, artistQuery: '', contentType: '', favoriteType: '',
    } };
    const started = await scanner.message('start', { bookmarkIds: ['0'], scope });
    assert.deepEqual(started.scope, scope);
    assert.deepEqual((await scanner.waitFor()).scope, scope);
  }
});
