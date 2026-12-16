/**
 * Saved histories of the autopilot's pi engine, one per side-panel
 * conversation (ai/agent-loop-pi.js). A follow-up task in the same
 * conversation starts from the history the last run left, so the model sees
 * what it did and read, not a summary of it.
 *
 * - Image bytes are left out, and so are replies that failed or were cut
 *   short by a stop.
 * - The last 50 conversations are kept. A conversation the side panel drops
 *   from its log (fsbConversationMessages: a closed tab, its own cap of 50)
 *   is dropped here too.
 * - A history over the size cap loses its oldest runs first.
 *
 * IndexedDB in the service worker; in memory where there is none (the Node
 * tests). One global: FsbLoopSessionStore.
 */
(function initLoopSessionStore(root) {
  'use strict';

  const DB_NAME = 'fsb-loop-sessions';
  const DB_VERSION = 1;
  const STORE = 'conversations';
  const ORDER = '__order';                 // one record: the conversation ids, newest first
  const LOG_KEY = 'fsbConversationMessages';
  const LIMITS = { conversations: 50, chars: 2000000 };
  const RUN_START = /^Task: /;             // the first message of every run (loop-context.js firstMessage)

  // ---- what is kept --------------------------------------------------------
  const textOf = (message) => (Array.isArray(message && message.content) ? message.content : []).filter((b) => b && b.type === 'text').map((b) => b.text).join('');
  const failed = (m) => m && m.role === 'assistant' && (m.stopReason === 'error' || m.stopReason === 'aborted');

  /**
   * The history as it may be saved: no failed replies, no image bytes, and no
   * tail that ends between a call and its result. Returns a new array.
   */
  function prepare(messages) {
    const list = (Array.isArray(messages) ? messages : []).filter((m) => m && m.role !== 'system' && !failed(m)).map((m) => {
      if (!Array.isArray(m.content) || !m.content.some((b) => b && b.type === 'image')) return m;
      const content = m.content.filter((b) => b && b.type !== 'image');
      return Object.assign({}, m, { content: content.length ? content : [{ type: 'text', text: '(image left out)' }] });
    });
    // Keep everything up to the last point where every call has its result.
    let pending = new Set();
    let end = 0;
    list.forEach((m, i) => {
      if (m.role === 'assistant') {
        pending = new Set((m.content || []).filter((b) => b && b.type === 'toolCall').map((b) => b.id));
      } else if (m.role === 'toolResult') {
        pending.delete(m.toolCallId);
      }
      if (pending.size === 0) end = i + 1;
    });
    return JSON.parse(JSON.stringify(list.slice(0, end)));
  }

  // Drops whole runs from the front until the history fits. Null when the last run alone does not.
  function fitted(messages) {
    let list = messages;
    while (JSON.stringify(list).length > LIMITS.chars) {
      const next = list.findIndex((m, i) => i > 0 && m.role === 'user' && RUN_START.test(textOf(m)));
      if (next < 0) return null;
      list = list.slice(next);
    }
    return list;
  }

  // ---- backends --------------------------------------------------------------
  function memoryBackend() {
    const records = new Map();
    return {
      kind: 'memory',
      get: async (key) => (records.has(key) ? JSON.parse(JSON.stringify(records.get(key))) : null),
      put: async (record) => { records.set(record.conversationId, JSON.parse(JSON.stringify(record))); },
      remove: async (keys) => { for (const key of keys) records.delete(key); }
    };
  }

  function idbBackend(indexedDB) {
    let opened = null;
    const open = () => opened || (opened = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'conversationId' });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opened = null; };
        resolve(db);
      };
      request.onerror = () => { opened = null; reject(request.error || new Error('Could not open the saved conversations')); };
    }));
    // One transaction; resolves with what `work` returns once it is committed.
    const run = async (mode, work) => {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        let value;
        tx.oncomplete = () => resolve(value);
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('A saved-conversation transaction failed'));
        const request = work(tx.objectStore(STORE));
        if (request) request.onsuccess = () => { value = request.result === undefined ? null : request.result; };
      });
    };
    return {
      kind: 'indexeddb',
      get: (key) => run('readonly', (store) => store.get(key)),
      put: (record) => run('readwrite', (store) => { store.put(record); }),
      remove: (keys) => run('readwrite', (store) => { for (const key of keys) store.delete(key); })
    };
  }

  let backend = root.indexedDB && typeof root.indexedDB.open === 'function' ? idbBackend(root.indexedDB) : memoryBackend();
  let queue = Promise.resolve();
  const queued = (work) => { const next = queue.then(work, work); queue = next.catch(() => {}); return next; };

  // ---- the store -------------------------------------------------------------
  const order = async () => { const record = await backend.get(ORDER); return record && Array.isArray(record.ids) ? record.ids : []; };
  const validId = (id) => typeof id === 'string' && id.length > 0 && id !== ORDER;

  /** The saved history of a conversation, or null. */
  async function load(conversationId) {
    if (!validId(conversationId)) return null;
    await queue;
    const record = await backend.get(conversationId);
    return record && Array.isArray(record.messages) && record.messages.length ? record.messages : null;
  }

  /** Saves the history a run left. Returns false when nothing was saved. */
  function save(conversationId, messages) {
    if (!validId(conversationId)) return Promise.resolve(false);
    return queued(async () => {
      const kept = fitted(prepare(messages));
      if (!kept || kept.length === 0) { await dropNow([conversationId]); return false; }
      await backend.put({ conversationId, savedAt: Date.now(), messages: kept });
      const ids = [conversationId].concat((await order()).filter((id) => id !== conversationId));
      await backend.put({ conversationId: ORDER, ids: ids.slice(0, LIMITS.conversations) });
      if (ids.length > LIMITS.conversations) await backend.remove(ids.slice(LIMITS.conversations));
      return true;
    });
  }

  async function dropNow(ids) {
    const wanted = ids.filter(validId);
    if (wanted.length === 0) return;
    await backend.remove(wanted);
    const left = (await order()).filter((id) => wanted.indexOf(id) < 0);
    await backend.put({ conversationId: ORDER, ids: left });
  }

  /** Forgets the given conversations. */
  function drop(conversationIds) {
    return queued(() => dropNow([].concat(conversationIds || [])));
  }

  // The side panel's log is the list of conversations that still exist: what
  // leaves it (a closed tab, its own cap) leaves here.
  function followLog(storage) {
    if (!storage || !storage.onChanged || typeof storage.onChanged.addListener !== 'function') return false;
    storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes || !changes[LOG_KEY]) return;
      const before = changes[LOG_KEY].oldValue && changes[LOG_KEY].oldValue.byConv ? Object.keys(changes[LOG_KEY].oldValue.byConv) : [];
      const after = changes[LOG_KEY].newValue && changes[LOG_KEY].newValue.byConv ? changes[LOG_KEY].newValue.byConv : {};
      const gone = before.filter((id) => !Object.prototype.hasOwnProperty.call(after, id));
      if (gone.length) drop(gone).catch(() => {});
    });
    return true;
  }

  const api = {
    LIMITS, load, save, drop, prepare, followLog,
    get backend() { return backend.kind; },
    // Tests swap the backend: 'memory', or an IndexedDB factory.
    useBackend(kind, factory) { backend = kind === 'indexeddb' ? idbBackend(factory) : memoryBackend(); queue = Promise.resolve(); }
  };
  if (root.chrome && root.chrome.storage) followLog(root.chrome.storage);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FsbLoopSessionStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
