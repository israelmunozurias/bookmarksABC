import { setTimeout as delay } from 'node:timers/promises';
import { strict as assert } from 'node:assert';
import { bookmark, createScanner } from './scanHarness.mjs';

const urls = Array.from({ length: 300 }, (_, i) => `https://site${i % 24}.test/${i}`);
const items = [...urls, ...urls.slice(0, 60)].map((url, i) => bookmark(i, url));
const scanner = await createScanner(items, async (url, { signal }) => {
  const id = Number(new URL(url).pathname.slice(1));
  await delay(id % 30 === 0 ? 100 : 8, undefined, { signal });
  return new Response(null, { status: id % 7 === 0 ? 404 : 200 });
});
const start = performance.now();
assert.equal((await scanner.start()).ok, true);
const result = await scanner.waitFor();
assert.equal(result.nextIndex, items.length);
assert.deepEqual(Object.keys(result.results), items.filter(item =>
  Number(new URL(item.url).pathname.slice(1)) % 7 === 0).map(item => item.id));
console.log({
  bookmarks: result.nextIndex, dead: Object.keys(result.results).length,
  ms: Math.round(performance.now() - start), ...scanner.stats,
});
