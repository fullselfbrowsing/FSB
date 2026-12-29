/**
 * The user's AI provider keys, encrypted where they are saved.
 *
 * A key is saved in chrome.storage.local under its provider's field, sealed
 * with AES-256-GCM. The field's name is bound to it, so one provider's sealed
 * key cannot pass for another's. One random key opens them all. It cannot be
 * exported, and it is kept in the extension's own IndexedDB, which web pages
 * and FSB's scripts on them cannot reach.
 *
 * This keeps a key from being read out of the settings file, or a copy of it.
 * It does not stop a program that runs as the user, or somebody with a copy of
 * the whole browser profile, which holds both halves.
 *
 * An empty field still means that no key is saved, so a check for one needs
 * nothing from here. Versions before 1.1.0 saved keys as readable text: open()
 * takes one as it is, and convert() seals it.
 *
 * No logging: nothing here is safe to write down.
 *
 * One global: FsbProviderKeys (also module.exports for tests).
 */
(function initProviderKeys(root) {
  'use strict';

  const FIELDS = Object.freeze(['apiKey', 'geminiApiKey', 'openaiApiKey', 'anthropicApiKey', 'openrouterApiKey', 'customApiKey']);
  const MARK = 'fsb-key/1:';          // what a sealed key begins with
  const CIPHER = 'AES-GCM';
  const KEY_BYTES = 32;
  const IV_BYTES = 12;

  const DB_NAME = 'fsb-provider-keys';
  const STORE_NAME = 'keys';
  const OPENING_KEY = 'opening';

  const isSealed = (value) => typeof value === 'string' && value.startsWith(MARK);
  const isReadable = (value) => typeof value === 'string' && value.trim() !== '' && !isSealed(value);
  const cipherFor = (field, iv) => ({ name: CIPHER, iv, additionalData: new TextEncoder().encode(MARK + field), tagLength: 128 });
  const toText = (bytes) => btoa(String.fromCharCode(...bytes));
  const toBytes = (text) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

  // ---- the key that opens them ---------------------------------------------------

  function database() {
    return new Promise((resolve, reject) => {
      const request = root.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('the key storage did not open'));
    });
  }

  /** The kept record, or null. With `fresh`, that one is kept unless there is one already. */
  async function record(fresh) {
    const db = await database();
    try {
      return await new Promise((resolve, reject) => {
        // Strict: a key is only worth sealing with once this is on the disk.
        const work = fresh ? db.transaction(STORE_NAME, 'readwrite', { durability: 'strict' }) : db.transaction(STORE_NAME, 'readonly');
        const store = work.objectStore(STORE_NAME);
        let kept = null;
        work.oncomplete = () => resolve(kept);
        work.onabort = work.onerror = () => reject(work.error || new Error('the key storage did not answer'));
        const reading = store.get(OPENING_KEY);
        reading.onsuccess = () => {
          kept = reading.result || null;
          if (kept || !fresh) return;
          try {
            store.put(fresh);
            kept = fresh;
          } catch (error) {
            work.abort();
            reject(error);
          }
        };
      });
    } finally {
      db.close();
    }
  }

  const usable = (raw) => root.crypto.subtle.importKey('raw', raw, { name: CIPHER }, false, ['encrypt', 'decrypt']);
  const read = async (kept) => (kept ? kept.key || usable(kept.raw) : null);

  let held = null;   // once read or made

  async function openingKey({ make = false } = {}) {
    if (held) return held;
    let key = await read(await record());
    if (!key && make) {
      const raw = root.crypto.getRandomValues(new Uint8Array(KEY_BYTES));
      try {
        key = await read(await record({ id: OPENING_KEY, key: await usable(raw) }));
      } catch (error) {
        // A browser that cannot store a key object keeps its bytes.
        if (!error || error.name !== 'DataCloneError') throw error;
        key = await read(await record({ id: OPENING_KEY, raw }));
      }
    }
    held = key;
    return key;
  }

  // ---- opening and sealing -------------------------------------------------------

  /** The key saved in a field, readable. '' when there is none, or when it can no longer be opened. */
  async function open(field, value) {
    if (!isSealed(value)) return typeof value === 'string' ? value : '';
    try {
      const key = await openingKey();
      const bytes = toBytes(value.slice(MARK.length));
      const text = await root.crypto.subtle.decrypt(cipherFor(field, bytes.subarray(0, IV_BYTES)), key, bytes.subarray(IV_BYTES));
      return new TextDecoder().decode(text);
    } catch (_error) {
      return '';
    }
  }

  /** A copy of stored settings with every key in them readable. */
  async function openAll(stored) {
    const out = Object.assign({}, stored);
    for (const field of FIELDS) if (field in out) out[field] = await open(field, out[field]);
    return out;
  }

  /**
   * What to save for a patch of settings: a copy with its keys sealed. A key
   * that is saved already keeps its sealed form, so saving it again changes
   * nothing. Rejects when a key cannot be sealed: it is never saved readable.
   */
  async function seal(patch) {
    const out = Object.assign({}, patch);
    const fields = FIELDS.filter((field) => isReadable(out[field]));
    if (!fields.length) return out;
    const area = root.chrome.storage.local;
    const saved = (await area.get(fields)) || {};
    const key = await openingKey({ make: true });
    for (const field of fields) {
      if (isSealed(saved[field]) && await open(field, saved[field]) === out[field]) {
        out[field] = saved[field];
        continue;
      }
      const iv = root.crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const sealed = new Uint8Array(await root.crypto.subtle.encrypt(cipherFor(field, iv), key, new TextEncoder().encode(out[field])));
      const bytes = new Uint8Array(IV_BYTES + sealed.length);
      bytes.set(iv);
      bytes.set(sealed, IV_BYTES);
      out[field] = MARK + toText(bytes);
    }
    return out;
  }

  /** Seals the keys an earlier version saved readable. Resolves how many there were. */
  async function convert() {
    const area = root.chrome.storage.local;
    const before = (await area.get(FIELDS.slice())) || {};
    const found = FIELDS.filter((field) => isReadable(before[field]));
    if (!found.length) return 0;
    const sealed = await seal(Object.fromEntries(found.map((field) => [field, before[field]])));
    // The readable copy goes only once the key that opens the new one was read
    // back from the disk, and only where nobody has saved another key meanwhile.
    held = null;
    const now = (await area.get(found)) || {};
    const patch = {};
    for (const field of found) {
      if (now[field] !== before[field]) continue;
      if (await open(field, sealed[field]) !== before[field]) throw new Error('an encrypted key did not open again');
      patch[field] = sealed[field];
    }
    if (Object.keys(patch).length) await area.set(patch);
    return found.length;
  }

  const api = Object.freeze({ FIELDS, isSealed, open, openAll, seal, convert });
  root.FsbProviderKeys = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
