// Local task receipts and their lookup indexes share a transaction. Network and
// chrome.storage operations run outside it so IndexedDB can commit promptly.
(() => {
  const IDLE = 30 * 60_000;
  const LOST = 60 * 60_000;
  const WEEK = 7 * 86400_000;
  const LEGACY_KEY = 'fsbTaskAccountingV1';

  function result(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function transaction(db, names, operation) {
    const tx = db.transaction(names, 'readwrite');
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('Task accounting transaction aborted'));
    });
    try {
      const work = Promise.resolve().then(() => operation(tx)).catch(error => {
        try { tx.abort(); } catch (_) { /* already aborted by IndexedDB */ }
        throw error;
      });
      const [value] = await Promise.all([work, done]);
      return value;
    } catch (error) {
      await done.catch(() => {});
      throw error;
    }
  }

  // How long an unfinished task may go without a sign of life. A delegated one
  // waits for the count its client sends at the end. An autopilot run closes its
  // own (finishAutopilot), and none is silent for an hour, so by then the run is
  // gone: the browser closed, or the worker died.
  const quietFor = (task) => (task.client === 'Autopilot' ? LOST : task.explicit ? WEEK : IDLE);

  function maintenanceTime(task) {
    if (task.compact) return undefined;
    if (task.finished != null) return task.finished + WEEK;
    let nextLease = Infinity;
    for (const call of Object.values(task.calls || {})) {
      if (call.open) nextLease = Math.min(nextLease, call.until);
    }
    return Number.isFinite(nextLease) ? nextLease : task.last + quietFor(task);
  }

  function savedRecord(task) {
    return {
      ...task,
      activeScope: task.finished == null ? task.scope : undefined,
      replayKeys: Object.keys(task.calls || {}).map(call => [task.scope, call]),
      aliasKeys: Object.keys(task.aliases || {}),
      queued: task.pending ? 1 : undefined,
      maintenanceAt: maintenanceTime(task)
    };
  }

  function create(storage, factory) {
    let connection;
    let migrated = false;

    function open() {
      if (!connection) {
        const request = factory.open('fsb-task-accounting', 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore('meta');
          const tasks = db.createObjectStore('tasks', { keyPath: 'id' });
          for (const name of ['scope', 'activeScope', 'queued', 'maintenanceAt']) tasks.createIndex(name, name);
          for (const name of ['included', 'aliasKeys', 'replayKeys']) tasks.createIndex(name, name, { multiEntry: true });
        };
        connection = result(request).then(db => {
          db.onversionchange = () => { db.close(); connection = null; migrated = false; };
          return db;
        }, error => { connection = null; throw error; });
      }
      return connection;
    }

    async function migrate(db) {
      if (migrated) return;
      const copied = await result(db.transaction('meta').objectStore('meta').get('copied'));
      if (!copied) {
        const legacy = (await storage.get(LEGACY_KEY))[LEGACY_KEY] || {};
        await transaction(db, ['tasks', 'meta'], async tx => {
          const meta = tx.objectStore('meta');
          if (await result(meta.get('copied'))) return;
          for (const task of Object.values(legacy)) {
            if (task.finalUsage) {
              task.inclusiveUsage = task.finalUsage;
              delete task.finalUsage;
            }
            // V1 Autopilot measurements with raw provider responses were
            // already inclusive. Other measured receipts may be exclusive.
            if (task.client === 'Autopilot' && task.report?.source === 'measured' &&
                Object.keys(task.responses || {}).length) {
              task.inclusiveUsage = { tokens: task.report.tokens, cached: task.report.cached };
            }
            tx.objectStore('tasks').put(savedRecord({ ...task, revision: task.report ? 1 : 0 }));
          }
          meta.put(true, 'copied');
        });
      }
      // A worker restart between commit and removal retries only the removal.
      await storage.remove(LEGACY_KEY);
      migrated = true;
    }

    return {
      async run(operation) {
        const db = await open();
        await migrate(db);
        return transaction(db, ['tasks'], tx => {
          const store = tx.objectStore('tasks');
          return operation({
            due: at => result(store.index('maintenanceAt').getAll(IDBKeyRange.upperBound(at))),
            get: id => result(store.get(id)),
            find: (index, key) => result(store.index(index).get(key)),
            list: (index, key, limit) => result(store.index(index).getAll(key, limit)),
            put: task => result(store.put(savedRecord(task))),
            remove: id => result(store.delete(id))
          });
        });
      },
      async clear() {
        const db = await open();
        await transaction(db, ['tasks', 'meta'], async tx => {
          tx.objectStore('tasks').clear();
          // An interrupted erasure must never re-import a legacy copy.
          tx.objectStore('meta').put(true, 'copied');
        });
        migrated = false;
        await storage.remove(LEGACY_KEY);
        migrated = true;
      }
    };
  }
  globalThis.FsbTaskAccountingStore = { create, quietFor, WEEK };
  if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.FsbTaskAccountingStore;
})();
