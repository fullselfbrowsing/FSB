'use strict';

/**
 * utils/voice-print-store.js: whom voice input listens to, and the user's saved
 * voice, encrypted where it is kept (decision 0088).
 *
 * Every voice here is made up.
 *
 * Run: node tests/voice-print-store.test.js
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { IDBFactory } = require('fake-indexeddb');

const EXTENSION = path.join(__dirname, '..', 'extension');
const SOURCE = fs.readFileSync(path.join(EXTENSION, 'utils', 'voice-print-store.js'), 'utf8');
const SEALED = /^fsb-voice\/1:[A-Za-z0-9+/]+=*$/;
const VOICE = Array.from({ length: 192 }, (_, i) => Math.fround(Math.sin(i + 1) / 10));

/** The storage of one browser profile. */
function profile(stored = {}) {
  const p = { stored: { ...stored }, full: false, indexedDB: new IDBFactory(), fetched: [], carries: true, cancelled: 0 };
  const list = (keys) => (Array.isArray(keys) ? Array.from(keys) : [keys]);
  p.local = {
    get: async (keys) => Object.fromEntries(list(keys).filter((key) => key in p.stored).map((key) => [key, p.stored[key]])),
    set: async (values) => {
      if (p.full) throw new Error('QUOTA_BYTES quota exceeded');
      Object.assign(p.stored, JSON.parse(JSON.stringify(values)));
    },
    remove: async (keys) => { for (const key of list(keys)) delete p.stored[key]; }
  };
  return p;
}

/** The extension's worker, or its Control Panel: a realm of its own over a profile. */
function place(p, source = SOURCE) {
  const sandbox = {
    chrome: { storage: { local: p.local }, runtime: { getURL: (file) => 'chrome-extension://x/' + file } },
    fetch: async (url) => {
      p.fetched.push(url);
      if (!p.carries) throw new TypeError('Failed to fetch');
      return { ok: true, body: { cancel: async () => { p.cancelled += 1; } } };
    },
    indexedDB: p.indexedDB, crypto: webcrypto, btoa, atob, TextEncoder
  };
  vm.runInContext(source, vm.createContext(sandbox), { filename: 'extension/utils/voice-print-store.js' });
  return sandbox.FsbVoicePrints;
}

/** Works on the store of the key that opens the voice. */
function key(p, work) {
  return new Promise((resolve, reject) => {
    const request = p.indexedDB.open('fsb-voice-print', 1);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onsuccess = () => {
      const change = request.result.transaction('keys', 'readwrite');
      const found = work(change.objectStore('keys'));
      change.oncomplete = () => { request.result.close(); resolve(found.result); };
    };
  });
}

test('nothing is stored until the user chooses, and then everybody is heard as before', async () => {
  const p = profile();
  const prints = place(p);
  assert.deepEqual([prints.listenTo({}), prints.listenTo(undefined), prints.listenTo({ voiceListenTo: 'somebody' })], ['everyone', 'everyone', 'everyone']);
  assert.deepEqual([await prints.state(), await prints.open(), p.stored], ['none', null, {}]);
  await prints.choose('starter');
  assert.deepEqual([p.stored, prints.listenTo(p.stored)], [{ voiceListenTo: 'starter' }, 'starter']);
  await prints.choose('everyone');
  assert.deepEqual(p.stored, {});
  await assert.rejects(prints.choose('nobody'));
  assert.deepEqual(p.stored, {});
});

test('a saved voice is encrypted, opens in the worker and in the Control Panel, and is listened to at once', async () => {
  const p = profile();
  assert.equal(await place(p).save(VOICE), true);
  assert.equal(p.stored.voiceListenTo, 'me');
  assert.match(p.stored.voicePrint, SEALED);
  const kept = Buffer.from(p.stored.voicePrint.split(':')[1], 'base64');
  assert.equal(kept.length, 12 + 192 * 4 + 16, 'a nonce, 192 numbers and the proof that nobody changed them');
  assert.equal(kept.includes(Buffer.from(Float32Array.from(VOICE).buffer).subarray(0, 16)), false, 'the voice itself is not in it');
  const there = place(p);
  assert.deepEqual([await there.state(), Array.from(await there.open())], ['ready', VOICE]);
  const opening = await key(p, (store) => store.get('opening'));
  assert.equal(opening.extractable, false, 'nobody can read the key out');
});

test('a voice learnt again replaces the one before, and its key does too', async () => {
  const p = profile();
  const prints = place(p);
  await prints.save(VOICE);
  const before = p.stored.voicePrint;
  await prints.save(VOICE.slice().reverse());
  assert.deepEqual(Array.from(await prints.open()), VOICE.slice().reverse());
  p.stored.voicePrint = before;
  assert.deepEqual([await prints.state(), await prints.open()], ['unreadable', null], 'a copy of the old one opens no more');
});

test('a voice that cannot be kept leaves the one before, as long as that one opens', async () => {
  const p = profile();
  const prints = place(p);
  await prints.save(VOICE);
  // A disk without room: what is written to the store of the key is taken back.
  const { open } = p.indexedDB;
  p.indexedDB.open = (...how) => {
    const request = open.apply(p.indexedDB, how);
    request.addEventListener('success', () => {
      const { transaction } = request.result;
      request.result.transaction = (...what) => {
        const change = transaction.apply(request.result, what);
        if (what[1] === 'readwrite') setImmediate(() => { try { change.abort(); } catch (_error) { /* it is over */ } });
        const { objectStore } = change;
        change.objectStore = (name) => {
          const store = objectStore.call(change, name);
          if (what[1] === 'readwrite') { store.put = () => { change.abort(); throw new Error('QuotaExceededError'); }; }
          return store;
        };
        return change;
      };
    });
    return request;
  };
  assert.equal(await prints.save(VOICE.slice().reverse()), false);
  p.indexedDB.open = open;
  assert.deepEqual([await prints.state(), Array.from(await prints.open()), p.stored.voiceListenTo], ['ready', VOICE, 'me']);
});

test('a deleted voice is gone with its key, and everybody is heard again', async () => {
  const p = profile();
  const prints = place(p);
  await prints.save(VOICE);
  const copy = p.stored.voicePrint;
  await prints.remove();
  assert.deepEqual(p.stored, {});
  assert.equal(await key(p, (store) => store.count()), 0);
  p.stored.voicePrint = copy;
  assert.equal(await prints.open(), null, 'a copy of the settings file does not bring it back');
  // Another choice than the voice stays.
  await prints.save(VOICE);
  await prints.choose('starter');
  await prints.remove();
  assert.deepEqual(p.stored, { voiceListenTo: 'starter' });
});

test('a voice that cannot be read says so, and nobody takes its place', async () => {
  const changed = (value) => value.slice(0, 20) + (value[20] === 'A' ? 'B' : 'A') + value.slice(21);
  const damage = {
    'without its key': (p) => key(p, (store) => store.delete('opening')),
    'changed': async (p) => { p.stored.voicePrint = changed(p.stored.voicePrint); },
    'cut off': async (p) => { p.stored.voicePrint = p.stored.voicePrint.slice(0, 40); },
    'no base64': async (p) => { p.stored.voicePrint = 'fsb-voice/1:%%%'; }
  };
  for (const [how, harm] of Object.entries(damage)) {
    const p = profile();
    const prints = place(p);
    await prints.save(VOICE);
    await harm(p);
    assert.deepEqual([await prints.state(), await prints.open(), prints.listenTo(p.stored)], ['unreadable', null, 'me'], how);
  }
  for (const other of ['', 'fsb-key/1:AAAA', 7, { print: VOICE }]) {
    assert.deepEqual([await place(profile({ voicePrint: other })).state()], ['none'], JSON.stringify(other));
  }
});

test('only the model that made a voice can compare it', async () => {
  const p = profile();
  await place(p).save(VOICE);
  const next = SOURCE.replace("'assets/voice/redimnet2-b0-1500ms.tflite'", "'assets/voice/another.tflite'");
  assert.notEqual(next, SOURCE);
  assert.equal(await place(p, next).state(), 'unreadable');
});

test('what is no voice is not kept, and a full disk leaves none', async () => {
  const p = profile();
  const prints = place(p);
  for (const bad of [null, [], VOICE.slice(1), VOICE.concat(0), VOICE.map((one, i) => (i ? one : NaN)), 'voice']) {
    assert.equal(await prints.save(bad), false);
  }
  assert.deepEqual(p.stored, {});
  await prints.save(VOICE);
  p.full = true;
  assert.equal(await prints.save(VOICE), false);
  assert.equal(p.stored.voicePrint, undefined, 'the old one no longer opens, so it does not stay');
});

test('a build without the model cannot tell voices apart, and is asked once', async () => {
  const p = profile();
  const prints = place(p);
  assert.deepEqual([await prints.tells(), await prints.tells(), p.fetched, p.cancelled],
    [true, true, ['chrome-extension://x/assets/voice/redimnet2-b0-1500ms.tflite'], 1], 'five megabytes are not read for a yes');
  const without = profile();
  without.carries = false;
  assert.equal(await place(without).tells(), false);
});

test('nothing of it is written down', () => {
  assert.doesNotMatch(SOURCE, /console\.|automationLogger|\bwarn\(/);
  assert.doesNotMatch(fs.readFileSync(path.join(EXTENSION, 'config', 'config.js'), 'utf8'), /voiceListenTo|voicePrint/, 'no agent can read or change it');
});
