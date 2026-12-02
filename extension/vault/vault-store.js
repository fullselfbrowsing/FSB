/**
 * Where the FSB vault keeps its encrypted data: the extension's own
 * IndexedDB database 'fsb-vault' (version 1), object store 'records',
 * keyed by id. Web pages and content scripts cannot open it; the service
 * worker is the only part of FSB that does.
 *
 * Records:
 *   { id: 'vault', format: 1, createdAt, updatedAt, kdbxSavedAt, rev,
 *     pinLength,
 *     kdf: { name: 'argon2id', memKiB, iterations, parallelism, version,
 *            salt },
 *     wrap: { iv, ct },
 *     kdbx: ArrayBuffer,
 *     previous: [{ rev, kdbx, savedAt }, ...] }
 *       The vault's KDBX file, encrypted with the vault key, and that key
 *       wrapped with the PIN (salt, iv and ct in base64). previous holds
 *       the two generations of the file before this one, newest first, so
 *       a file that no longer opens can fall back to the one before.
 *       updatedAt is the last write of any kind (a new PIN wrap included);
 *       kdbxSavedAt and savedAt are when each file was saved.
 *   { id: 'head', rev }
 *       The vault record's rev, written in the same transaction as every
 *       change to it, so a caller can tell whether its open copy is still
 *       the stored one without reading the files (readRev).
 *   { id: 'throttle', failures, lockedUntil }
 *       Wrong PINs in a row, and when the next try is allowed (ms).
 *   { id: 'legacyThrottle', failures, lockedUntil }
 *       The same for tries of the PIN of FSB 0.9.95's vault alone, which
 *       a correct PIN of this vault does not clear (see vault-service.js).
 *   { id: 'meta', lastExportAt, changesSinceExport, autoEnabled,
 *     idleLockMinutes, restored, legacySettledAt, legacyPinKeptAt,
 *     agentDeniedGroups, pendingExport }
 *       Bookkeeping that holds no secret: when the vault was last exported,
 *       how many saves since, an export the Vault page has not saved yet
 *       (pendingExport: null, or { at, changes, id }, changes being the
 *       count of saves since the last export that the file holds, and id
 *       the export's own, 32 lowercase hex characters; see
 *       vault-service.js), which settings the first saves already
 *       turned on, the idle lock (0 is off), restored, when FSB's earlier
 *       vault last settled for this vault (see vault-service.js), when
 *       the vault was made with the earlier vault's own PIN (0 once the
 *       PIN has changed), so the Vault page can suggest a new one, and the
 *       groups agents may not use (their UUIDs as 32 lowercase hex
 *       characters; see vault-service.js).
 *       restored is null, or { rev, savedAt, detectedAt, acknowledgedAt,
 *       replacedAt } when the newest file did not open and an earlier one
 *       was used: the notice is kept until the person has seen it, and a
 *       seen one (acknowledgedAt set) until the next new file is stored,
 *       which drops the file that did not open. A new file stored while the
 *       notice is unseen sets replacedAt: the file the notice is about is
 *       no longer the newest, so a fallback found after that is a new
 *       loss, even when it lands on the same earlier file.
 *
 * Every write is one readwrite transaction, so a save lands whole or not
 * at all, and resolves only once the transaction completes. Writes to the
 * vault record compare and swap on rev: a write made against a revision
 * that is no longer the stored one is refused with vault_conflict.
 *
 * Two backends share one interface, transact(mode, ids, body): body gets
 * the current records named by ids and returns { puts, deletes, result },
 * or throws to change nothing. createIndexedDbBackend is the real one;
 * createMemoryBackend keeps copies in memory, for tests.
 *
 * Loads as a classic script, where it sets self.FsbVaultStore, and under
 * Node's require.
 */
(function initFsbVaultStore(root) {
  'use strict';

  const DB_NAME = 'fsb-vault';
  const DB_VERSION = 1;
  const STORE_NAME = 'records';
  const IDS = Object.freeze({ VAULT: 'vault', HEAD: 'head', THROTTLE: 'throttle', LEGACY_THROTTLE: 'legacyThrottle', META: 'meta' });
  const FORMAT = 1;
  const MAX_PREVIOUS = 2;

  // What a reset keeps: settings, not anything about the vault it removes.
  const META_PREFERENCES = Object.freeze(['idleLockMinutes']);

  // The most group ids agentDeniedGroups keeps; more are dropped.
  const MAX_AGENT_DENIED_GROUPS = 10000;

  // ---- Errors -------------------------------------------------------------

  // Recognised by FsbKdbxEngine.isVaultError: name FsbVaultError and a code.
  function vaultError(code, message, extra) {
    const error = new Error(message);
    error.name = 'FsbVaultError';
    error.code = code;
    if (extra) Object.assign(error, extra);
    return error;
  }

  function isVaultError(error) {
    return !!error && error.name === 'FsbVaultError' && typeof error.code === 'string';
  }

  function unavailable(cause) {
    const name = cause && cause.name;
    if (name === 'QuotaExceededError') {
      return vaultError('vault_storage_error', 'There is not enough disk space to save the vault', { reason: 'quota' });
    }
    const detail = cause && cause.message ? ': ' + cause.message : '';
    return vaultError('vault_storage_error', 'The vault storage could not be used' + detail, { reason: 'unavailable' });
  }

  function conflict() {
    return vaultError('vault_conflict', 'The vault changed while this was being saved; try again');
  }

  // ---- Values -------------------------------------------------------------

  function isBytes(value) {
    return !!value && typeof value === 'object'
      && (Object.prototype.toString.call(value) === '[object ArrayBuffer]' || ArrayBuffer.isView(value));
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value) && !isBytes(value);
  }

  function copyBuffer(value) {
    const view = ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : new Uint8Array(value);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    return copy.buffer;
  }

  // A deep copy of plain data, as IndexedDB's structured clone makes one.
  function clone(value) {
    if (value === undefined || value === null || typeof value !== 'object') return value;
    if (typeof root.structuredClone === 'function') return root.structuredClone(value);
    if (isBytes(value)) return copyBuffer(value);
    if (Array.isArray(value)) return value.map(clone);
    const copy = {};
    for (const key of Object.keys(value)) copy[key] = clone(value[key]);
    return copy;
  }

  function positiveInteger(value) {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1;
  }

  function isGeneration(value) {
    return isPlainObject(value) && positiveInteger(value.rev) && isBytes(value.kdbx);
  }

  /**
   * The vault record as stored, or throws vault_storage_error (reason
   * 'corrupt') when it is not one FSB writes. Damaged generations in
   * previous are left out rather than failing the record.
   */
  function checkVaultRecord(record) {
    const valid = isPlainObject(record) && record.id === IDS.VAULT && record.format === FORMAT
      && positiveInteger(record.rev) && isPlainObject(record.kdf) && isPlainObject(record.wrap)
      && typeof record.wrap.iv === 'string' && typeof record.wrap.ct === 'string' && isBytes(record.kdbx);
    if (!valid) throw vaultError('vault_storage_error', 'The stored vault is damaged', { reason: 'corrupt' });
    record.previous = Array.isArray(record.previous) ? record.previous.filter(isGeneration).slice(0, MAX_PREVIOUS) : [];
    return record;
  }

  function nonNegative(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  }

  // When the record's KDBX file was saved. A rewrap moves updatedAt but
  // not this.
  function kdbxSavedAtOf(record) {
    return nonNegative(record.kdbxSavedAt) || nonNegative(record.updatedAt);
  }

  function throttleOf(record) {
    const value = isPlainObject(record) ? record : {};
    return { failures: Math.floor(nonNegative(value.failures)), lockedUntil: nonNegative(value.lockedUntil) };
  }

  function restoredOf(value) {
    if (!isPlainObject(value) || !positiveInteger(value.rev)) return null;
    return {
      rev: value.rev,
      savedAt: nonNegative(value.savedAt),
      detectedAt: nonNegative(value.detectedAt),
      acknowledgedAt: nonNegative(value.acknowledgedAt),
      replacedAt: nonNegative(value.replacedAt),
    };
  }

  // An export made and not yet saved by the page: { at, changes, id }, or
  // null. An id that is not 32 lowercase hex characters reads as '', which
  // no exportSaved call matches.
  function pendingExportOf(value) {
    if (!isPlainObject(value) || !nonNegative(value.at)) return null;
    const id = typeof value.id === 'string' && /^[0-9a-f]{32}$/.test(value.id) ? value.id : '';
    return { at: value.at, changes: Math.floor(nonNegative(value.changes)), id };
  }

  // A list of distinct group ids (32 lowercase hex characters), in the
  // order given; anything else is left out.
  function groupIdsOf(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    for (const item of value) {
      if (typeof item !== 'string') continue;
      const id = item.toLowerCase();
      if (!/^[0-9a-f]{32}$/.test(id) || seen.has(id)) continue;
      seen.add(id);
      if (seen.size >= MAX_AGENT_DENIED_GROUPS) break;
    }
    return Array.from(seen);
  }

  function headOf(rev) {
    return { id: IDS.HEAD, rev };
  }

  function metaOf(record) {
    const value = isPlainObject(record) ? record : {};
    const autoEnabled = {};
    if (isPlainObject(value.autoEnabled)) {
      for (const key of Object.keys(value.autoEnabled)) {
        if (nonNegative(value.autoEnabled[key])) autoEnabled[key] = value.autoEnabled[key];
      }
    }
    return {
      id: IDS.META,
      lastExportAt: nonNegative(value.lastExportAt),
      changesSinceExport: Math.floor(nonNegative(value.changesSinceExport)),
      autoEnabled,
      idleLockMinutes: Math.floor(nonNegative(value.idleLockMinutes)),
      restored: restoredOf(value.restored),
      legacySettledAt: nonNegative(value.legacySettledAt),
      legacyPinKeptAt: nonNegative(value.legacyPinKeptAt),
      agentDeniedGroups: groupIdsOf(value.agentDeniedGroups),
      pendingExport: pendingExportOf(value.pendingExport),
    };
  }

  // ---- IndexedDB backend --------------------------------------------------

  /**
   * The real backend, on options.indexedDB or self.indexedDB. The
   * connection is opened on first use and dropped when another context
   * asks to upgrade the database, or when the browser closes it.
   */
  function createIndexedDbBackend(options) {
    const opts = options || {};
    let connection = null;

    function factory() {
      const idb = opts.indexedDB || root.indexedDB;
      if (!idb || typeof idb.open !== 'function') throw unavailable({ message: 'IndexedDB is missing' });
      return idb;
    }

    function open() {
      if (connection) return connection;
      const opening = new Promise((resolve, reject) => {
        let request;
        try {
          request = factory().open(DB_NAME, DB_VERSION);
        } catch (error) {
          reject(isVaultError(error) ? error : unavailable(error));
          return;
        }
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        };
        request.onsuccess = () => {
          const db = request.result;
          const forget = () => {
            if (connection === opening) connection = null;
          };
          db.onversionchange = () => {
            forget();
            db.close();
          };
          db.onclose = forget;
          resolve(db);
        };
        request.onerror = () => reject(unavailable(request.error));
        request.onblocked = () => reject(unavailable({ message: 'the vault storage is busy' }));
      });
      connection = opening;
      opening.catch(() => {
        if (connection === opening) connection = null;
      });
      return opening;
    }

    async function transact(mode, ids, body) {
      const db = await open();
      return new Promise((resolve, reject) => {
        let tx;
        try {
          // Strict durability: a write completes only once it is on disk,
          // not just handed to the operating system.
          tx = mode === 'readwrite'
            ? db.transaction(STORE_NAME, mode, { durability: 'strict' })
            : db.transaction(STORE_NAME, mode);
        } catch (error) {
          connection = null;
          reject(unavailable(error));
          return;
        }
        const store = tx.objectStore(STORE_NAME);
        const current = {};
        let waiting = ids.length;
        let refusal = null;
        let result;

        function abort(error) {
          if (!refusal) refusal = error;
          try {
            tx.abort();
          } catch (_error) {
            // Already finished; oncomplete or onabort reports it.
          }
        }

        function write() {
          let plan;
          try {
            plan = body(current) || {};
          } catch (error) {
            abort(error);
            return;
          }
          result = plan.result;
          try {
            for (const record of plan.puts || []) store.put(record);
            for (const id of plan.deletes || []) store.delete(id);
          } catch (error) {
            abort(unavailable(error));
          }
        }

        tx.oncomplete = () => {
          if (refusal) reject(refusal);
          else resolve(result);
        };
        tx.onabort = () => reject(refusal || unavailable(tx.error));
        // A failed request's error event reaches the transaction before the
        // transaction aborts (and before tx.error is set); onabort reports.
        tx.onerror = (event) => {
          if (!refusal) refusal = unavailable((event && event.target && event.target.error) || tx.error);
        };

        if (waiting === 0) {
          write();
          return;
        }
        for (const id of ids) {
          const request = store.get(id);
          request.onsuccess = () => {
            current[id] = request.result;
            waiting -= 1;
            if (waiting === 0) write();
          };
          request.onerror = () => {
            refusal = unavailable(request.error);
          };
        }
      });
    }

    function close() {
      const pending = connection;
      connection = null;
      if (pending) pending.then((db) => db.close(), () => {});
    }

    return { kind: 'indexeddb', transact, close };
  }

  // ---- Memory backend -----------------------------------------------------

  /**
   * Keeps records in memory as copies, for tests: records is the Map
   * behind it. Writes apply whole or not at all, as in IndexedDB.
   */
  function createMemoryBackend() {
    const records = new Map();

    async function transact(mode, ids, body) {
      await Promise.resolve();
      const current = {};
      for (const id of ids) current[id] = clone(records.get(id));
      const plan = body(current) || {};
      const puts = (plan.puts || []).map(clone);
      const deletes = plan.deletes || [];
      if (mode !== 'readwrite' && (puts.length || deletes.length)) {
        throw unavailable({ message: 'a read-only transaction cannot write' });
      }
      for (const record of puts) records.set(record.id, record);
      for (const id of deletes) records.delete(id);
      return plan.result;
    }

    return { kind: 'memory', records, transact, close() {} };
  }

  // ---- The store ----------------------------------------------------------

  /** The vault's records on a backend (IndexedDB when none is given). */
  function createStore(backend) {
    const db = backend || createIndexedDbBackend();

    function read(ids) {
      return db.transact('readonly', ids, (current) => ({ result: current }));
    }

    /** The vault record, or null when there is no vault. */
    async function readVault() {
      const { vault } = await read([IDS.VAULT]);
      return vault === undefined || vault === null ? null : checkVaultRecord(vault);
    }

    /**
     * The stored vault's rev, read without its files: a number, or null
     * when there is no head record (no vault, or one stored without it), in
     * which case only readVault tells.
     */
    async function readRev() {
      const { head } = await read([IDS.HEAD]);
      return isPlainObject(head) && positiveInteger(head.rev) ? head.rev : null;
    }

    /** { failures, lockedUntil }, zeros when nothing is stored. */
    async function readThrottle() {
      const { throttle } = await read([IDS.THROTTLE]);
      return throttleOf(throttle);
    }

    /** The count of tries of FSB 0.9.95's PIN alone, as readThrottle. */
    async function readLegacyThrottle() {
      const { legacyThrottle } = await read([IDS.LEGACY_THROTTLE]);
      return throttleOf(legacyThrottle);
    }

    /**
     * Writes the wrong-PIN count and, when legacyThrottle is given, the
     * count of tries of FSB 0.9.95's PIN, in one transaction. throttle
     * null leaves the first as stored.
     */
    async function writeThrottle(throttle, legacyThrottle) {
      const puts = [];
      const record = (id, counted) => {
        const value = throttleOf(counted);
        puts.push({ id, failures: value.failures, lockedUntil: value.lockedUntil });
        return value;
      };
      const value = throttle === null ? null : record(IDS.THROTTLE, throttle);
      if (legacyThrottle !== undefined && legacyThrottle !== null) record(IDS.LEGACY_THROTTLE, legacyThrottle);
      if (puts.length) await db.transact('readwrite', [], () => ({ puts }));
      return value;
    }

    /** The meta record, with defaults for anything missing. */
    async function readMeta() {
      const { meta } = await read([IDS.META]);
      return metaOf(meta);
    }

    /** Changes the meta record with change(meta), in one transaction. */
    function updateMeta(change) {
      return db.transact('readwrite', [IDS.META], (current) => {
        const meta = metaOf(current.meta);
        const next = metaOf(change(meta) || meta);
        return { puts: [next], result: next };
      });
    }

    /**
     * Stores a new vault: { createdAt, pinLength, kdf, wrap, kdbx } at rev
     * 1. Refused with vault_exists when there is one already. Clears what
     * meta knew about any vault before it.
     */
    function createVault(fields) {
      return db.transact('readwrite', [IDS.VAULT, IDS.META], (current) => {
        if (current.vault) throw vaultError('vault_exists', 'There is already a vault');
        const record = {
          id: IDS.VAULT,
          format: FORMAT,
          createdAt: fields.createdAt,
          updatedAt: fields.createdAt,
          kdbxSavedAt: fields.createdAt,
          rev: 1,
          pinLength: fields.pinLength,
          kdf: fields.kdf,
          wrap: fields.wrap,
          kdbx: fields.kdbx,
          previous: [],
        };
        checkVaultRecord(record);
        const meta = metaOf(current.meta);
        const next = Object.assign(metaOf(null), { idleLockMinutes: meta.idleLockMinutes });
        return { puts: [record, headOf(record.rev), next], result: record.rev };
      });
    }

    function currentAt(current, expectedRev) {
      if (!current.vault) throw vaultError('vault_not_configured', 'There is no vault');
      const record = checkVaultRecord(current.vault);
      if (record.rev !== expectedRev) throw conflict();
      return record;
    }

    /**
     * Stores a new generation of the KDBX file over revision expectedRev.
     * The file it replaces moves to the front of previous, which keeps two,
     * with the time it was saved; generations whose rev is in skipRevs
     * (files known not to open) are dropped instead. Counts a change since
     * the last export, clears a restore notice the person has seen, and
     * marks one they have not seen as replaced (see the file comment).
     * Returns the new rev.
     */
    function commitKdbx(change) {
      return db.transact('readwrite', [IDS.VAULT, IDS.META], (current) => {
        const record = currentAt(current, change.expectedRev);
        const skip = Array.isArray(change.skipRevs) ? change.skipRevs : [];
        const previous = [{ rev: record.rev, kdbx: record.kdbx, savedAt: kdbxSavedAtOf(record) }]
          .concat(record.previous)
          .filter((generation) => skip.indexOf(generation.rev) < 0)
          .slice(0, MAX_PREVIOUS);
        const next = Object.assign({}, record, {
          rev: record.rev + 1,
          updatedAt: change.now,
          kdbxSavedAt: change.now,
          kdbx: change.kdbx,
          previous,
        });
        checkVaultRecord(next);
        const meta = metaOf(current.meta);
        meta.changesSinceExport += 1;
        if (meta.restored && meta.restored.acknowledgedAt) meta.restored = null;
        else if (meta.restored && !meta.restored.replacedAt) meta.restored.replacedAt = nonNegative(change.now) || 1;
        return { puts: [next, headOf(next.rev), meta], result: next.rev };
      });
    }

    /**
     * Stores a new PIN wrap ({ kdf, wrap, pinLength }) over revision
     * expectedRev. The KDBX file, the time it was saved and its earlier
     * generations stay as they are. Returns the new rev.
     */
    function commitWrap(change) {
      return db.transact('readwrite', [IDS.VAULT], (current) => {
        const record = currentAt(current, change.expectedRev);
        const next = Object.assign({}, record, {
          rev: record.rev + 1,
          updatedAt: change.now,
          pinLength: change.pinLength,
          kdf: change.kdf,
          wrap: change.wrap,
        });
        checkVaultRecord(next);
        return { puts: [next, headOf(next.rev)], result: next.rev };
      });
    }

    /**
     * Removes the vault and the wrong-PIN count in one transaction (the
     * count stays with options.keepThrottle). The count of tries of FSB
     * 0.9.95's PIN always stays. Meta keeps only the settings in
     * META_PREFERENCES.
     */
    function deleteVault(options) {
      const deletes = options && options.keepThrottle === true ? [IDS.VAULT, IDS.HEAD] : [IDS.VAULT, IDS.HEAD, IDS.THROTTLE];
      return db.transact('readwrite', [IDS.META], (current) => {
        const meta = metaOf(current.meta);
        const kept = metaOf(null);
        for (const key of META_PREFERENCES) kept[key] = meta[key];
        return { puts: [kept], deletes, result: true };
      });
    }

    return {
      backend: db,
      readVault,
      readRev,
      readThrottle,
      readLegacyThrottle,
      writeThrottle,
      readMeta,
      updateMeta,
      createVault,
      commitKdbx,
      commitWrap,
      deleteVault,
    };
  }

  const api = Object.freeze({
    DB_NAME,
    DB_VERSION,
    STORE_NAME,
    IDS,
    FORMAT,
    MAX_PREVIOUS,
    MAX_AGENT_DENIED_GROUPS,
    checkVaultRecord,
    createIndexedDbBackend,
    createMemoryBackend,
    createStore,
  });

  root.FsbVaultStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
