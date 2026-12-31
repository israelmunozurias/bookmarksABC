import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './loadModule.mjs';
import { createScanner } from './scanHarness.mjs';

const { createArtistSync, artistAuditAlarm, artistRetryAlarm } = await loadModule('src/utils/artistSync.ts');

test('a burst during a running artist audit produces one follow-up, never a concurrent write', async () => {
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const sync = createArtistSync(async () => {
    calls++;
    if (calls === 1) await hold;
  });
  const run = sync();
  for (let i = 0; i < 50; i++) assert.equal(sync(), run);
  await Promise.resolve();
  assert.equal(calls, 1);
  sync();
  sync();
  await Promise.resolve();
  assert.equal(calls, 1);
  release();
  await run;
  assert.equal(calls, 2);
});

test('the compiled worker schedules an independent audit and listens for bookmark events without an open UI', async () => {
  const { alarms, stats, bookmarks, waitFor } = await createScanner([]);
  chrome.runtime.onStartup.fire();
  await waitFor(() => stats.trees === 1);
  assert.equal(alarms.get(artistAuditAlarm).periodInMinutes, 15);
  for (const event of [bookmarks.onCreated, bookmarks.onChanged, bookmarks.onMoved, bookmarks.onRemoved]) {
    const before = stats.trees;
    event.fire('site', {});
    await waitFor(() => stats.trees > before);
  }
  const before = stats.trees;
  chrome.alarms.onAlarm.fire({ name: artistAuditAlarm });
  await waitFor(() => stats.trees > before);
  assert.equal(stats.requests, 0);
});

test('opening the manager repairs a lost alarm and returns the real worker result even for a clean tree', async () => {
  const stored = {};
  const { alarms } = await createScanner([], undefined, stored);
  const request = () => new Promise(resolve => {
    assert.equal(chrome.runtime.onMessage.fire({ type: 'artists/audit' }, {}, resolve), true);
  });
  await chrome.alarms.clear(artistAuditAlarm);
  const result = await request();
  assert.ok(result.checkedAt);
  assert.equal(result.error, undefined);
  assert.deepEqual(stored.artist_audit_status, result);
  const alarm = alarms.get(artistAuditAlarm);
  assert.equal(alarm.periodInMinutes, 15);
  await request();
  assert.equal(alarms.get(artistAuditAlarm), alarm);
});

test('a transient tree failure is visible, retried and cleared after a successful background audit', async () => {
  const stored = {};
  const { bookmarks, alarms, waitFor } = await createScanner([], undefined, stored);
  const read = bookmarks.getTree;
  bookmarks.getTree = async () => { throw new Error('Lectura interrumpida'); };
  bookmarks.onCreated.fire('site', {});
  await waitFor(() => stored.artist_audit_status?.error);
  assert.equal(stored.artist_audit_status.error, 'Lectura interrumpida');
  assert.equal(alarms.get(artistRetryAlarm).delayInMinutes, 1);
  bookmarks.getTree = read;
  chrome.alarms.onAlarm.fire({ name: artistRetryAlarm });
  await waitFor(() => !stored.artist_audit_status.error);
  assert.equal(alarms.has(artistRetryAlarm), false);
  assert.ok(alarms.has(artistAuditAlarm));
});
