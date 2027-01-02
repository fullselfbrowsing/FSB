/**
 * Whom the user wants voice input to listen to, and their own voice, if they
 * had it learnt (offscreen/voice-learner.js).
 *
 * Neither is a setting of the settings schema (config/config.js): an agent can
 * read and change some of those, and who may speak to FSB is no agent's
 * business. Nothing is stored until the user chooses.
 *
 * Of the voice only its signature is kept, 192 numbers and no sound, encrypted
 * with AES-256-GCM like the provider keys (utils/provider-keys.js) and with a key
 * of its own, which goes when the voice is deleted. Only the model that made it
 * can compare it, so the model's name is bound to it, and after a change of the
 * model the voice has to be learnt again. As with the keys, this protects a copy
 * of the settings file, and not a computer somebody else controls.
 *
 * No logging: nothing here is safe to write down.
 *
 * One global: FsbVoicePrints (also module.exports for tests).
 */
(function initVoicePrints(root) {
  'use strict';

  const KEYS = Object.freeze({ listenTo: 'voiceListenTo', print: 'voicePrint' });
  const CHOICES = Object.freeze(['everyone', 'starter', 'me']);
  // The speaker model. A build without it can tell no voices apart.
  const MODEL = 'assets/voice/redimnet2-b0-1500ms.tflite';
  const SIZE = 192;

  const MARK = 'fsb-voice/1:';        // what a sealed voice begins with
  const IV_BYTES = 12;
  const DB_NAME = 'fsb-voice-print';
  const STORE_NAME = 'keys';
  const OPENING_KEY = 'opening';

  const local = () => root.chrome.storage.local;
  const cipher = (iv) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(MARK + MODEL), tagLength: 128 });
  const toText = (bytes) => btoa(String.fromCharCode(...bytes));
  const toBytes = (text) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

  // ---- the key that opens it ----------------------------------------------------------

  /** Runs `work` on the kept keys, and resolves with what its request found once it is on the disk. */
  async function onKeys(mode, work) {
    const db = await new Promise((resolve, reject) => {
      const request = root.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('the key storage did not open'));
    });
    try {
      return await new Promise((resolve, reject) => {
        const change = db.transaction(STORE_NAME, mode, { durability: 'strict' });
        const request = work(change.objectStore(STORE_NAME));
        change.oncomplete = () => resolve(request.result);
        change.onabort = change.onerror = () => reject(change.error || new Error('the key storage did not answer'));
      });
    } finally {
      db.close();
    }
  }

  // ---- the choice -------------------------------------------------------------------------

  /** Whom to listen to, from stored settings. */
  function listenTo(stored) {
    const to = stored && stored[KEYS.listenTo];
    return CHOICES.includes(to) ? to : 'everyone';
  }

  async function choose(to) {
    if (!CHOICES.includes(to)) throw new Error('Nobody can be listened to that way');
    if (to === 'everyone') await local().remove(KEYS.listenTo);
    else await local().set({ [KEYS.listenTo]: to });
  }

  let carried = null;

  /** Whether this build carries the model. */
  function tells() {
    if (!carried) {
      carried = root.fetch(root.chrome.runtime.getURL(MODEL)).then((response) => {
        if (response.body) response.body.cancel().catch(() => {});
        return response.ok;
      }).catch(() => false);
    }
    return carried;
  }

  // ---- the voice --------------------------------------------------------------------------

  const sealed = async () => {
    const value = (await local().get(KEYS.print))[KEYS.print];
    return typeof value === 'string' && value.startsWith(MARK) ? value : '';
  };

  async function unseal(value) {
    try {
      const key = await onKeys('readonly', (store) => store.get(OPENING_KEY));
      const bytes = toBytes(value.slice(MARK.length));
      const print = new Float32Array(await root.crypto.subtle.decrypt(cipher(bytes.subarray(0, IV_BYTES)), key, bytes.subarray(IV_BYTES)));
      return print.length === SIZE && print.every(Number.isFinite) ? print : null;
    } catch (_error) {
      return null;
    }
  }

  /** The saved voice, or null when there is none or it cannot be read. */
  async function open() {
    const value = await sealed();
    return value ? unseal(value) : null;
  }

  /** How it stands with the saved voice: 'none', 'unreadable' or 'ready'. */
  async function state() {
    const value = await sealed();
    if (!value) return 'none';
    return await unseal(value) ? 'ready' : 'unreadable';
  }

  /** Keeps `print` in place of what there was, and listens to it alone. False when it could not be kept: then the one before stays, if it still opens. */
  async function save(print) {
    try {
      const voice = Float32Array.from(print);
      const key = await root.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      const iv = root.crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const closed = new Uint8Array(await root.crypto.subtle.encrypt(cipher(iv), key, voice));
      const bytes = new Uint8Array(IV_BYTES + closed.length);
      bytes.set(iv);
      bytes.set(closed, IV_BYTES);
      const value = MARK + toText(bytes);
      await onKeys('readwrite', (store) => store.put(key, OPENING_KEY));
      // It is only saved once it opens again, and is a voice.
      if (!await unseal(value)) throw new Error('The voice did not open again');
      await local().set({ [KEYS.print]: value, [KEYS.listenTo]: 'me' });
      return true;
    } catch (_error) {
      if (!await open().catch(() => null)) await local().remove(KEYS.print).catch(() => {});
      return false;
    }
  }

  /** The voice is gone from this browser, and with it the choice to listen to it alone. */
  async function remove() {
    const alone = listenTo(await local().get(KEYS.listenTo)) === 'me';
    await local().remove(alone ? [KEYS.print, KEYS.listenTo] : KEYS.print);
    try { await onKeys('readwrite', (store) => store.delete(OPENING_KEY)); } catch (_error) { /* what it opened is gone */ }
  }

  const api = Object.freeze({ KEYS, CHOICES, MODEL, SIZE, listenTo, choose, tells, state, save, open, remove });
  root.FsbVoicePrints = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
