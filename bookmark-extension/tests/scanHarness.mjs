import { setTimeout as delay } from 'node:timers/promises';

let instance = 0;

function event() {
  return {
    addListener(listener) { this.fire = listener; },
  };
}

// Exercise the compiled extension against an isolated bookmark tree, never a real profile.
export async function createScanner(children, fetch, storage = {}) {
  const stats = { reads: 0, writes: 0, trees: 0, requests: 0 };
  const alarms = new Map();
  const bookmarks = {
    onChanged: event(), onMoved: event(), onRemoved: event(), onCreated: event(),
    async getTree() {
      stats.trees++;
      return structuredClone([{ id: '0', title: '', children }]);
    },
    async get(ids) {
      return structuredClone(children.filter(node => ids.includes(node.id)));
    },
  };
  const runtime = { onMessage: event(), onStartup: event(), onInstalled: event() };
  globalThis.fetch = (...args) => {
    stats.requests++;
    return fetch(...args);
  };
  globalThis.chrome = {
    bookmarks,
    runtime,
    action: { onClicked: event() },
    alarms: {
      onAlarm: event(),
      async get(name) { return alarms.get(name); },
      async create(name, options) { alarms.set(name, options); },
      async clear(name) { return alarms.delete(name); },
    },
    storage: {
      local: {
        async get(keys) {
          stats.reads++;
          return structuredClone(Object.fromEntries([keys].flat().map(k => [k, storage[k]])));
        },
        async set(data) {
          stats.writes++;
          Object.assign(storage, structuredClone(data));
        },
      },
    },
  };
  await import(`../dist/background.js?test=${++instance}`);
  const message = (command, options) => new Promise(resolve => {
    runtime.onMessage.fire({ type: 'dead-url-scan/' + command, ...options }, {}, resolve);
  });
  const start = (bookmarkIds = children.map(node => node.id)) => message('start', {
    bookmarkIds, scope: { folderId: '0', searchQuery: '', domain: null },
  });
  const state = () => storage.dead_url_scan_state;
  const waitFor = async (condition = value => value?.status === 'complete') => {
    const deadline = Date.now() + 5000;
    while (!condition(state())) {
      if (state()?.error || Date.now() > deadline) {
        throw new Error(state()?.error || 'Tiempo agotado esperando el escaneo');
      }
      await delay(2);
    }
    return state();
  };
  return { start, message, state, waitFor, stats, alarms, bookmarks };
}

export function bookmark(id, url) {
  return { id: String(id), title: String(id), url, parentId: '0', dateAdded: Number(id) };
}
