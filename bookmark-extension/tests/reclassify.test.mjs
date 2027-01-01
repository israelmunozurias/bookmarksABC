import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './loadModule.mjs';

const { default: reducer, fetchTreeAndBookmarks, reclassifyArtistSites, updateBookmark, bookmarkRemoved, deleteBookmark } =
  await loadModule('src/store/bookmarkSlice.ts');

test('reclassification survives Chrome reload and other edits without excluding artist profiles', async t => {
  const previous = globalThis.chrome;
  t.after(() => { globalThis.chrome = previous; });
  const sites = ['a', 'b'].map(id => ({ id, title: id, parentId: '62150', url: 'https://profile.test/' + id }));
  const folder = { id: '62150', parentId: '1', title: 'art', children: sites };
  const tree = [{ id: '0', children: [{ id: '1', parentId: '0', title: 'Barra de favoritos', children: [folder] }] }];
  let data = { bookmarks_data: [{ id: 'a', rating: 3, categories: ['Cine'] }] };
  let writes = 0;
  globalThis.chrome = {
    bookmarks: { getTree: async () => structuredClone(tree) },
    storage: { local: {
      get: async () => structuredClone(data),
      set: async values => { data = structuredClone(values); writes++; },
    } },
  };
  let slice;
  const dispatch = action => { slice = reducer(slice, action); };
  const run = thunk => thunk(dispatch, () => ({ bookmarks: slice })).unwrap();
  await run(fetchTreeAndBookmarks());
  await assert.rejects(run(reclassifyArtistSites({ sites, contentType: 'Art' })));
  await assert.rejects(run(reclassifyArtistSites({ sites: [...sites, { id: 'missing', url: 'https://missing.test' }], contentType: 'Video' })));
  assert.equal(writes, 0);
  await run(reclassifyArtistSites({ sites, contentType: 'Video' }));
  assert.equal(writes, 1);
  await run(fetchTreeAndBookmarks());
  assert.ok(slice.bookmarks.every(item => item.contentType === 'Video' && !('notArtist' in item) && item.folderId === '62150'));
  assert.equal(slice.bookmarks[0].rating, 3);
  assert.deepEqual(slice.bookmarks[0].categories, ['Cine']);
  await run(updateBookmark({ ...slice.bookmarks[0], rating: 4 }));
  await run(updateBookmark({ ...slice.bookmarks[1], contentType: 'Art' }));
  await run(fetchTreeAndBookmarks());
  assert.ok(!('notArtist' in slice.bookmarks[0]));
  assert.equal(slice.bookmarks[0].rating, 4);
  assert.ok(!('notArtist' in slice.bookmarks[1]));
  assert.equal(slice.bookmarks[1].contentType, 'Art');
});

test('Chrome and the manager can report the same deletion without decrementing folder counts twice', async t => {
  const previous = globalThis.chrome;
  t.after(() => { globalThis.chrome = previous; });
  const sites = ['a', 'b'].map(id => ({ id, title: 'Ana', parentId: '62150', url: 'https://test.com/' + id }));
  const folder = { id: '62150', parentId: '1', title: 'art', children: sites };
  const tree = [{ id: '0', children: [{ id: '1', parentId: '0', title: 'Barra', children: [folder] }] }];
  let slice;
  const dispatch = action => { slice = reducer(slice, action); };
  const run = thunk => thunk(dispatch, () => ({ bookmarks: slice })).unwrap();
  let data = { bookmarks_data: [{ id: 'a', rating: 2 }, { id: 'b', rating: 3 }] };
  globalThis.chrome = {
    bookmarks: {
      getTree: async () => structuredClone(tree),
      remove: async id => { dispatch(bookmarkRemoved(id)); },
    },
    storage: { local: { get: async () => structuredClone(data), set: async values => { data = values; } } },
  };
  await run(fetchTreeAndBookmarks());
  await run(deleteBookmark('a'));
  assert.deepEqual(slice.bookmarks.map(item => item.id), ['b']);
  assert.ok(slice.folders.every(item => item.bookmarkCount === 1));
  assert.deepEqual(data.bookmarks_data, [{ id: 'b', rating: 3 }]);
  dispatch(bookmarkRemoved('b'));
  assert.equal(slice.bookmarks.length, 0);
  assert.ok(slice.folders.every(item => item.bookmarkCount === 0));
});
