'use strict';

// Fakes of the browser APIs the FSB vault's service worker code uses, for
// tests in Node.
//
// createFakeIndexedDb() behaves as IndexedDB does where the vault relies on
// it, unlike the simpler fake in tests/lattice-session-replay.test.js:
//   - events fire as separate tasks, never inside the call that made the
//     request;
//   - a transaction accepts requests only while it is active (in the task
//     that made it and in its requests' callbacks), and commits by itself
//     once no request is left; a request made later throws
//     TransactionInactiveError, which catches code that awaits something
//     else halfway through a transaction;
//   - writes stay staged until the commit and are thrown away when the
//     transaction aborts, whether abort() was called, a request failed or
//     the commit failed;
//   - values are stored and read as structured clones.
// Faults can be queued with failNext(op, name): op is 'open', 'get', 'put',
// 'delete' or 'commit', name the DOMException name ('QuotaExceededError').
// versionChange(name) fires versionchange on every open connection to a
// database, as another context asking to upgrade or delete it would;
// openCount() says how many connections were opened.
//
// createFakeChrome() gives chrome.storage.session and .local (promise
// style), chrome.runtime.sendMessage (recorded in runtime.sent; it rejects
// as Chrome does when no page listens) and chrome.alarms (create, clear,
// get, onAlarm, with fire(name) to run the listeners).

function domError(name, message) {
  const error = new Error(message || name);
  error.name = name;
  return error;
}

function nextTask(fn) {
  setImmediate(fn);
}

function createFakeIndexedDb() {
  const databases = new Map();
  const faults = [];
  const log = [];
  let opened = 0;

  function takeFault(op) {
    const index = faults.findIndex((fault) => fault.op === op);
    if (index < 0) return null;
    const [fault] = faults.splice(index, 1);
    return domError(fault.name, fault.message || 'Injected ' + fault.name + ' on ' + op);
  }

  function makeTransaction(state, storeNames, mode, options) {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    for (const name of names) {
      if (!state.stores.has(name)) throw domError('NotFoundError', 'No object store ' + name);
    }
    const staged = new Map(); // storeName -> Map(key -> value | DELETED)
    const DELETED = Symbol('deleted');
    const entry = { mode, durability: (options && options.durability) || 'default', ops: [], outcome: 'pending' };
    log.push(entry);
    let active = true;
    let finished = false;
    let pending = 0;

    const tx = {
      mode,
      error: null,
      oncomplete: null,
      onerror: null,
      onabort: null,
      objectStore(name) {
        if (names.indexOf(name) < 0) throw domError('NotFoundError', 'Store not in this transaction: ' + name);
        return objectStore(name);
      },
      abort() {
        if (finished) throw domError('InvalidStateError', 'The transaction has finished');
        finish('abort', null);
      },
    };

    function stagedFor(name) {
      if (!staged.has(name)) staged.set(name, new Map());
      return staged.get(name);
    }

    function readValue(name, key) {
      const overlay = stagedFor(name);
      if (overlay.has(key)) {
        const value = overlay.get(key);
        return value === DELETED ? undefined : structuredClone(value);
      }
      const value = state.stores.get(name).records.get(key);
      return value === undefined ? undefined : structuredClone(value);
    }

    function finish(outcome, error) {
      if (finished) return;
      finished = true;
      active = false;
      entry.outcome = outcome;
      if (outcome === 'complete') {
        for (const [name, overlay] of staged) {
          const records = state.stores.get(name).records;
          for (const [key, value] of overlay) {
            if (value === DELETED) records.delete(key);
            else records.set(key, value);
          }
        }
        nextTask(() => tx.oncomplete && tx.oncomplete({ target: tx }));
        return;
      }
      staged.clear();
      tx.error = error;
      nextTask(() => tx.onabort && tx.onabort({ target: tx }));
    }

    function maybeCommit() {
      nextTask(() => {
        if (finished || pending > 0) return;
        if (mode === 'readwrite') {
          const fault = takeFault('commit');
          if (fault) {
            finish('abort', fault);
            return;
          }
        }
        finish('complete', null);
      });
    }

    function request(op, run) {
      if (finished || !active) throw domError('TransactionInactiveError', 'The transaction is not active');
      if (mode !== 'readwrite' && op !== 'get') throw domError('ReadOnlyError', 'The transaction is read-only');
      const req = { result: undefined, error: null, onsuccess: null, onerror: null, transaction: tx };
      pending += 1;
      nextTask(() => {
        pending -= 1;
        if (finished) return;
        const fault = takeFault(op);
        active = true;
        try {
          if (fault) {
            req.error = fault;
            if (req.onerror) req.onerror({ target: req });
            if (tx.onerror) tx.onerror({ target: req });
            finish('abort', fault);
            return;
          }
          req.result = run();
          entry.ops.push(op);
          if (req.onsuccess) req.onsuccess({ target: req });
        } finally {
          active = false;
        }
        maybeCommit();
      });
      return req;
    }

    function objectStore(name) {
      const keyPath = state.stores.get(name).keyPath;
      return {
        name,
        keyPath,
        get(key) {
          return request('get', () => readValue(name, key));
        },
        put(value) {
          const copy = structuredClone(value);
          const key = keyPath ? copy[keyPath] : undefined;
          if (key === undefined) throw domError('DataError', 'The value has no key');
          return request('put', () => {
            stagedFor(name).set(key, copy);
            return key;
          });
        },
        delete(key) {
          return request('delete', () => {
            stagedFor(name).set(key, DELETED);
            return undefined;
          });
        },
      };
    }

    // The task that made the transaction ends after its microtasks run.
    nextTask(() => {
      active = false;
      maybeCommit();
    });
    return tx;
  }

  function connectionFor(name, state, upgrading) {
    const connection = {
      name,
      version: state.version,
      onversionchange: null,
      onclose: null,
      closed: false,
      objectStoreNames: {
        contains(storeName) {
          return state.stores.has(storeName);
        },
      },
      createObjectStore(storeName, options) {
        if (!upgrading.value) throw domError('InvalidStateError', 'Stores are made only during an upgrade');
        if (state.stores.has(storeName)) throw domError('ConstraintError', 'Store exists: ' + storeName);
        state.stores.set(storeName, { keyPath: options && options.keyPath, records: new Map() });
        return {};
      },
      transaction(storeNames, mode, options) {
        if (connection.closed) throw domError('InvalidStateError', 'The connection is closed');
        return makeTransaction(state, storeNames, mode || 'readonly', options);
      },
      close() {
        connection.closed = true;
        state.connections.delete(connection);
      },
    };
    return connection;
  }

  function open(name, version) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
    nextTask(() => {
      const fault = takeFault('open');
      if (fault) {
        req.error = fault;
        if (req.onerror) req.onerror({ target: req });
        return;
      }
      const wanted = version === undefined ? 1 : version;
      let state = databases.get(name);
      const oldVersion = state ? state.version : 0;
      if (!state) {
        state = { version: 0, stores: new Map(), connections: new Set() };
        databases.set(name, state);
      }
      if (wanted < state.version) {
        req.error = domError('VersionError', 'Requested version is lower');
        if (req.onerror) req.onerror({ target: req });
        return;
      }
      const upgrading = { value: wanted > state.version };
      if (upgrading.value) state.version = wanted;
      const connection = connectionFor(name, state, upgrading);
      state.connections.add(connection);
      req.result = connection;
      if (upgrading.value && req.onupgradeneeded) {
        req.onupgradeneeded({ target: req, oldVersion, newVersion: wanted });
      }
      upgrading.value = false;
      opened += 1;
      if (req.onsuccess) req.onsuccess({ target: req });
    });
    return req;
  }

  function storeOf(dbName, storeName) {
    const state = databases.get(dbName);
    const store = state && state.stores.get(storeName);
    if (!store) throw new Error('No store ' + dbName + '/' + storeName);
    return store;
  }

  return {
    open,
    databases,
    log,
    failNext(op, name, message) {
      faults.push({ op, name: name || 'UnknownError', message });
    },
    pendingFaults() {
      return faults.length;
    },
    openCount() {
      return opened;
    },
    // Returns how many connections were told.
    versionChange(dbName) {
      const state = databases.get(dbName);
      const connections = state ? Array.from(state.connections) : [];
      for (const connection of connections) {
        if (connection.onversionchange) connection.onversionchange({ target: connection, oldVersion: state.version, newVersion: state.version + 1 });
      }
      return connections.length;
    },
    // Whether any connection to the database is still open.
    hasOpenConnection(dbName) {
      const state = databases.get(dbName);
      return !!state && Array.from(state.connections).some((connection) => !connection.closed);
    },
    // A structured clone of a stored record, or undefined.
    read(dbName, storeName, key) {
      const value = storeOf(dbName, storeName).records.get(key);
      return value === undefined ? undefined : structuredClone(value);
    },
    // Replaces a stored record directly, as damage on disk would.
    write(dbName, storeName, value) {
      const store = storeOf(dbName, storeName);
      store.records.set(value[store.keyPath], structuredClone(value));
    },
    keys(dbName, storeName) {
      return Array.from(storeOf(dbName, storeName).records.keys()).sort();
    },
    storeInfo(dbName, storeName) {
      const store = storeOf(dbName, storeName);
      return { keyPath: store.keyPath, version: databases.get(dbName).version };
    },
  };
}

function createStorageArea(initial) {
  const data = new Map(Object.entries(initial || {}).map(([key, value]) => [key, structuredClone(value)]));
  function keysOf(query) {
    if (query === undefined || query === null) return Array.from(data.keys());
    if (typeof query === 'string') return [query];
    if (Array.isArray(query)) return query;
    return Object.keys(query);
  }
  return {
    data,
    async get(query) {
      const out = {};
      if (query && typeof query === 'object' && !Array.isArray(query)) Object.assign(out, structuredClone(query));
      for (const key of keysOf(query)) {
        if (data.has(key)) out[key] = structuredClone(data.get(key));
      }
      return out;
    },
    async set(items) {
      for (const [key, value] of Object.entries(items || {})) data.set(key, structuredClone(value));
    },
    async remove(query) {
      for (const key of keysOf(query)) data.delete(key);
    },
    async clear() {
      data.clear();
    },
    snapshot() {
      return Object.fromEntries(Array.from(data.entries()).map(([key, value]) => [key, structuredClone(value)]));
    },
  };
}

function createFakeChrome(options) {
  const opts = options || {};
  const sent = [];
  const alarmListeners = [];
  const alarms = new Map();
  const alarmLog = [];
  return {
    storage: {
      session: createStorageArea(opts.session),
      local: createStorageArea(opts.local),
    },
    runtime: {
      id: 'fsb-vault-test-extension',
      sent,
      sendMessage(message) {
        sent.push(structuredClone(message));
        return Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));
      },
    },
    alarms: {
      log: alarmLog,
      listeners: alarmListeners,
      async create(name, info) {
        alarmLog.push({ op: 'create', name, info: structuredClone(info) });
        alarms.set(name, { name, info: structuredClone(info) });
      },
      async clear(name) {
        alarmLog.push({ op: 'clear', name });
        return alarms.delete(name);
      },
      async get(name) {
        return alarms.get(name);
      },
      has(name) {
        return alarms.has(name);
      },
      onAlarm: {
        addListener(listener) {
          alarmListeners.push(listener);
        },
      },
      // Fires an alarm as Chrome does: it is gone, then the listeners run.
      async fire(name) {
        alarms.delete(name);
        return Promise.all(alarmListeners.map((listener) => listener({ name, scheduledTime: Date.now() })));
      },
    },
  };
}

module.exports = {
  createFakeChrome,
  createFakeIndexedDb,
  createStorageArea,
};
