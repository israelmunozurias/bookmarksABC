import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { test } from 'node:test';
import { loadModule } from './loadModule.mjs';

const { backupData, parseBackup, syncCopy, backupFilename } = await loadModule('src/utils/driveBackup.ts');
const { emptyCatalog } = await loadModule('src/utils/artists.ts');
const { backupDefaults } = await loadModule('src/utils/chromeStorage.ts');
globalThis.crypto ??= webcrypto;

function sample() {
  const catalog = emptyCatalog();
  const site = { id: '1', title: 'Ana', url: 'https://web.test/ana' };
  catalog.artists.set('ana', {
    id: 'ana', name: 'Ana', traits: { Sexo: 'Mujer' }, sites: [site], primaryUrl: site.url,
    posts: [{ id: 'p', title: 'Ana', url: 'https://post.test/1', manual: true }],
  });
  catalog.domains = ['web.test'];
  catalog.primaryCount = 0;
  catalog.directoryExclusions = ['HD', 'portal'];
  catalog.nameCleanupRules = ["'s HD", 'Official'];
  catalog.men = { fields: ['Sexo'], review: [], excludedNames: ['Portal'] };
  const metadata = { ...backupDefaults, bookmarks_data: [{ id: '1', categories: ['Foto'], rating: 4 }] };
  return { format: 'BookmarkABC', version: 1, savedAt: Date.now(), data: backupData(catalog, metadata) };
}

test('Drive JSON preserves links, domain vacancies, settings, metadata and both artist groups', () => {
  const file = sample();
  assert.deepEqual(parseBackup(JSON.stringify(file)), file);
  const old = sample();
  delete old.data.catalog.directoryExclusions;
  delete old.data.catalog.nameCleanupRules;
  assert.deepEqual(parseBackup(JSON.stringify(old)), old);
  assert.throws(() => parseBackup('{unfinished'), /incompatible/);
  assert.throws(() => parseBackup(JSON.stringify({ ...file, version: 100 })), /incompatible/);
  file.data.catalog.artists[0].sites[0].url = 'invalid';
  assert.throws(() => parseBackup(JSON.stringify(file)), /incompatible/);
  const changed = sample();
  changed.data.metadata.other_setting = true;
  assert.throws(() => parseBackup(JSON.stringify(changed)), /incompatible/);
});

test('startup reads without writing, unfamiliar changes pause backups and stale confirmations cannot overwrite a file', async () => {
  let text = JSON.stringify(sample());
  const folder = {
    name: 'Drive',
    async queryPermission() { return 'granted'; },
    async getFileHandle(name, options) {
      assert.equal(name, backupFilename);
      assert.equal(options, undefined);
      return { getFile: async () => ({ text: async () => text }) };
    },
  };
  const first = await syncCopy({ folder }, 'check');
  assert.ok(first.conflict);
  const location = { folder, lastFile: first.version };
  const next = await syncCopy(location, 'check');
  assert.equal(next.version, first.version);
  assert.ok(!next.conflict);
  text = JSON.stringify({ ...sample(), savedAt: 1 });
  const changed = await syncCopy(location, 'automatic');
  assert.ok(changed.conflict);
  await assert.rejects(syncCopy(location, 'restore', first.version), /cambió/);
  await assert.rejects(syncCopy(location, 'replace', first.version), /cambió/);
  text = 'bad';
  await assert.rejects(syncCopy(location, 'automatic'), /incompatible/);
  folder.queryPermission = async () => 'prompt';
  await assert.rejects(syncCopy(location, 'automatic'), /autorizarlo/);
});
