'use strict';

/**
 * The user's AI provider keys are encrypted where they are saved
 * (extension/utils/provider-keys.js, decision 0075): the module on its own, the
 * conversion of the keys earlier versions saved readable, a task, and the
 * Control Panel.
 *
 * The other ways in and out are with their own subjects: the key step of the
 * welcome screens in onboarding-agent-provider-clicks.test.js, Sign in with
 * OpenRouter in openrouter-sign-in.test.js, voice input in voice-session.test.js.
 *
 * Every key here is made up.
 *
 * Run: node tests/provider-keys.test.js
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { IDBFactory, IDBObjectStore } = require('fake-indexeddb');
const { cutFunction } = require('./fixtures/loop-harness.js');
const { openPanel } = require('./helpers/settings-panel-harness');
const { readWorkerSource } = require('./helpers/worker-source.js');

const EXTENSION = path.join(__dirname, '..', 'extension');
const read = (file) => fs.readFileSync(path.join(EXTENSION, file), 'utf8');
const SOURCE = read('utils/provider-keys.js');
const KEY = 'sk-or-v1-made-up-4f1c';
const OTHER = 'sk-made-up-9d2e';
const SEALED = /^fsb-key\/1:[A-Za-z0-9+/]+=*$/;
const plain = (value) => JSON.parse(JSON.stringify(value));

/** The storage of one browser profile: chrome.storage.local and the extension's IndexedDB. */
function profile(stored = {}) {
  const p = { stored: { ...stored }, writes: [], reads: 0, onRead: null, indexedDB: new IDBFactory() };
  p.local = {
    get: async (keys) => {
      p.reads += 1;
      if (p.onRead) await p.onRead(p.reads);
      return Object.fromEntries([...keys].filter((key) => key in p.stored).map((key) => [key, p.stored[key]]));
    },
    set: async (values) => { p.writes.push(plain(values)); Object.assign(p.stored, values); }
  };
  return p;
}

/** One page of the extension, or its worker: a realm of its own over a profile. */
function place(p) {
  const sandbox = { chrome: { storage: { local: p.local } }, indexedDB: p.indexedDB, crypto: webcrypto, btoa, atob, TextEncoder, TextDecoder };
  vm.runInContext(SOURCE, vm.createContext(sandbox), { filename: 'extension/utils/provider-keys.js' });
  return sandbox.FsbProviderKeys;
}

/** What the extension's IndexedDB holds of the opening key, or removes it. */
function openingKey(p, { remove = false } = {}) {
  return new Promise((resolve, reject) => {
    const opening = p.indexedDB.open('fsb-provider-keys');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const work = opening.result.transaction('keys', 'readwrite');
      const asked = remove ? work.objectStore('keys').delete('opening') : work.objectStore('keys').get('opening');
      work.oncomplete = () => { opening.result.close(); resolve(asked.result); };
    };
  });
}

/** An IndexedDB that does not open. */
const NO_DATABASE = {
  open() {
    const request = { error: new Error('Internal error opening backing store') };
    setImmediate(() => request.onerror());
    return request;
  }
};

// ---- the module ------------------------------------------------------------------

test('a sealed key is not readable, and opens again', async () => {
  const keys = place(profile());
  const patch = { modelProvider: 'openrouter', openrouterApiKey: KEY, maxIterations: 60 };
  const sealed = await keys.seal(patch);
  assert.match(sealed.openrouterApiKey, SEALED);
  assert.ok(!JSON.stringify(sealed).includes(KEY));
  assert.deepEqual([sealed.modelProvider, sealed.maxIterations], ['openrouter', 60], 'the other settings are left alone');
  assert.equal(patch.openrouterApiKey, KEY, 'and so is what the caller passed in');
  assert.equal(await keys.open('openrouterApiKey', sealed.openrouterApiKey), KEY);
  assert.notEqual((await keys.seal(patch)).openrouterApiKey, sealed.openrouterApiKey, 'the same key never gives the same text twice');
  for (const key of ['clé-ключ-鍵', 'k'.repeat(4096)]) {
    assert.equal(await keys.open('apiKey', (await keys.seal({ apiKey: key })).apiKey), key);
  }
});

test('it is AES-256, and the key that opens it cannot be exported', async () => {
  const p = profile();
  await place(p).seal({ apiKey: KEY });
  const { key } = await openingKey(p);
  assert.deepEqual(plain(key.algorithm), { name: 'AES-GCM', length: 256 });
  assert.equal(key.extractable, false);
  await assert.rejects(webcrypto.subtle.exportKey('raw', key));
});

test('a sealed key opens only in its own field, and only whole', async () => {
  const keys = place(profile());
  const { openrouterApiKey: sealed } = await keys.seal({ openrouterApiKey: KEY });
  assert.equal(await keys.open('openaiApiKey', sealed), '', 'one provider\'s key does not pass for another\'s');
  assert.equal(await keys.open('openrouterApiKey', sealed.slice(0, -6)), '');
  const at = sealed.length - 10;
  assert.equal(await keys.open('openrouterApiKey', sealed.slice(0, at) + (sealed[at] === 'A' ? 'B' : 'A') + sealed.slice(at + 1)), '');
  assert.equal(await keys.open('openrouterApiKey', 'fsb-key/1:not base64!'), '');
});

test('a key that an earlier version saved readable opens as it is, and nothing else opens', async () => {
  const keys = place(profile());
  assert.equal(await keys.open('openrouterApiKey', KEY), KEY);
  for (const value of ['', undefined, null, 7, {}, true]) assert.equal(await keys.open('openrouterApiKey', value), '');
  assert.deepEqual(plain(await keys.openAll({ apiKey: KEY, openaiApiKey: '', debugMode: true })), { apiKey: KEY, openaiApiKey: '', debugMode: true });
});

test('without a key to save it stores and asks for nothing', async () => {
  const p = profile();
  assert.deepEqual(plain(await place(p).seal({ openrouterApiKey: '', modelProvider: 'fsb' })), { openrouterApiKey: '', modelProvider: 'fsb' });
  assert.equal(await place(p).convert(), 0);
  assert.deepEqual([p.writes.length, (await p.indexedDB.databases()).length], [0, 0]);
});

test('a key that is saved already keeps its form, so saving it again changes nothing', async () => {
  const p = profile();
  const keys = place(p);
  Object.assign(p.stored, await keys.seal({ openrouterApiKey: KEY }));
  const again = await place(p).seal({ openrouterApiKey: KEY, openaiApiKey: OTHER });
  assert.equal(again.openrouterApiKey, p.stored.openrouterApiKey);
  assert.match(again.openaiApiKey, SEALED);
  const changed = await keys.seal({ openrouterApiKey: OTHER });
  assert.notEqual(changed.openrouterApiKey, p.stored.openrouterApiKey);
  assert.equal(await keys.open('openrouterApiKey', changed.openrouterApiKey), OTHER);
});

test('the pages and the worker share one opening key, also when they make it at the same time', async () => {
  const p = profile();
  const [first, second] = await Promise.all([place(p).seal({ apiKey: KEY }), place(p).seal({ openaiApiKey: OTHER })]);
  const third = place(p);
  assert.equal(await third.open('apiKey', first.apiKey), KEY);
  assert.equal(await third.open('openaiApiKey', second.openaiApiKey), OTHER);
});

test('a browser that cannot store a key object keeps its bytes', async (t) => {
  const put = IDBObjectStore.prototype.put;
  t.after(() => { IDBObjectStore.prototype.put = put; });
  IDBObjectStore.prototype.put = function (value) {
    if (value.key) throw new DOMException('The object can not be cloned.', 'DataCloneError');
    return put.call(this, value);
  };
  const p = profile();
  const { openrouterApiKey: sealed } = await place(p).seal({ openrouterApiKey: KEY });
  assert.match(sealed, SEALED);
  assert.deepEqual([(await openingKey(p)).raw.length, (await openingKey(p)).key], [32, undefined]);
  assert.equal(await place(p).open('openrouterApiKey', sealed), KEY, 'and another page opens it with them');
});

test('a key that cannot be sealed is refused, never saved readable', async () => {
  const p = profile();
  p.indexedDB = NO_DATABASE;
  await assert.rejects(place(p).seal({ openrouterApiKey: KEY }), /backing store/);
});

test('when the opening key is gone, a new key can still be saved', async () => {
  const p = profile();
  const { openrouterApiKey: sealed } = await place(p).seal({ openrouterApiKey: KEY });
  await openingKey(p, { remove: true });
  const keys = place(p);
  assert.equal(await keys.open('openrouterApiKey', sealed), '', 'the old one counts as missing');
  const fresh = await keys.seal({ openrouterApiKey: OTHER });
  assert.equal(await place(p).open('openrouterApiKey', fresh.openrouterApiKey), OTHER);
});

// ---- the keys earlier versions saved ---------------------------------------------

const EARLIER = Object.freeze({ modelProvider: 'openrouter', apiKey: '', openrouterApiKey: KEY, openaiApiKey: OTHER, debugMode: true });

test('an update encrypts what was saved readable, and only that', async () => {
  const p = profile(EARLIER);
  assert.equal(await place(p).convert(), 2);
  assert.deepEqual(p.writes.map((write) => Object.keys(write).sort()), [['openaiApiKey', 'openrouterApiKey']]);
  assert.match(p.stored.openrouterApiKey, SEALED);
  assert.match(p.stored.openaiApiKey, SEALED);
  assert.deepEqual([p.stored.modelProvider, p.stored.apiKey, p.stored.debugMode], ['openrouter', '', true]);
  const keys = place(p);
  assert.equal(await keys.open('openrouterApiKey', p.stored.openrouterApiKey), KEY);
  assert.equal(await keys.open('openaiApiKey', p.stored.openaiApiKey), OTHER);
  assert.equal(await keys.convert(), 0, 'the next start finds nothing left to do');
  assert.equal(p.writes.length, 1);
});

test('a key the user saves while the update runs is not undone', async () => {
  const p = profile(EARLIER);
  const { openaiApiKey: typed } = await place(p).seal({ openaiApiKey: 'sk-typed-meanwhile' });
  p.reads = 0;
  p.onRead = (n) => { if (n === 3) p.stored.openaiApiKey = typed; };   // the last look before the write
  await place(p).convert();
  assert.deepEqual(p.writes.map((write) => Object.keys(write)), [['openrouterApiKey']]);
  assert.equal(await place(p).open('openaiApiKey', p.stored.openaiApiKey), 'sk-typed-meanwhile');
});

test('the readable copy stays until the encrypted one is known to open', async () => {
  const p = profile(EARLIER);
  p.onRead = (n) => (n === 3 ? openingKey(p, { remove: true }) : undefined);
  await assert.rejects(place(p).convert(), /did not open again/);
  assert.deepEqual([p.writes.length, p.stored], [0, { ...EARLIER }]);
  p.onRead = null;
  assert.equal(await place(p).convert(), 2, 'the next start tries again');
});

test('the worker converts at an update and at each browser start, and logs no key', async () => {
  const background = readWorkerSource();
  const between = (from, to) => background.slice(background.indexOf(from), background.indexOf(to, background.indexOf(from)));
  assert.match(between('chrome.runtime.onInstalled.addListener(async (details) => {', '\n});'), /\n  await encryptSavedProviderKeys\(\);/);
  assert.match(between('chrome.runtime.onStartup.addListener(async () => {', '\n});'), /\n  await encryptSavedProviderKeys\(\);/);

  const said = [];
  const note = (...args) => { said.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' ')); };
  const convert = (p) => vm.runInNewContext('(' + cutFunction(background, 'encryptSavedProviderKeys') + ')',
    { FsbProviderKeys: place(p), automationLogger: { info: note }, console: { warn: note } })();
  await convert(profile(EARLIER));
  await convert(profile({ modelProvider: 'fsb' }));
  const broken = profile(EARLIER);
  broken.indexedDB = NO_DATABASE;
  await convert(broken);
  assert.deepEqual(said, ['Saved provider keys were encrypted {"count":2}', '[FSB BG] Saved provider keys could not be encrypted: Internal error opening backing store']);
  assert.deepEqual(broken.stored, { ...EARLIER }, 'a start that could not convert leaves the keys as they were');
});

// ---- a task ----------------------------------------------------------------------

test('a task calls with the readable key, and one that no longer opens is asked for again', async (t) => {
  const p = profile({ modelProvider: 'openrouter', modelName: 'openai/gpt-4o' });
  Object.assign(p.stored, await place(p).seal({ openrouterApiKey: KEY, openaiApiKey: OTHER }));
  const before = { chrome: globalThis.chrome, indexedDB: globalThis.indexedDB };
  t.after(() => Object.assign(globalThis, before));
  Object.assign(globalThis, { chrome: { storage: { local: p.local } }, indexedDB: p.indexedDB });
  const Provider = require('../extension/ai/loop-provider.js');

  const { settings } = (await Provider.loadSettings({}, {})).instance;
  assert.equal(settings.openrouterApiKey, KEY);
  assert.match(settings.openaiApiKey, SEALED, 'the other provider\'s key stays encrypted');
  assert.equal(await Provider.missingKey(), '');

  p.stored.openrouterApiKey = (await place(profile()).seal({ openrouterApiKey: KEY })).openrouterApiKey;   // sealed by another profile
  assert.equal(await Provider.missingKey(), 'OpenRouter');
  assert.equal((await Provider.loadSettings({}, {})).providerKey, 'openrouter', 'and the task does not move to the free trial');
});

// ---- the Control Panel -----------------------------------------------------------

const PANEL = Object.freeze({ providerKind: 'api', modelProvider: 'openrouter', modelName: 'openai/gpt-4o', openrouterApiKey: KEY });
/** The keys as the pages of this panel's profile read them. */
const opened = async (panel) => plain(await place({ local: { get: async () => ({}) }, indexedDB: panel.indexedDB }).openAll(panel.stored));

test('the settings form shows a key readable and saves it encrypted', async () => {
  const panel = await openPanel(PANEL);
  await panel.listModels();
  assert.equal(panel.control('openrouterApiKey').value, KEY);
  panel.set('openaiApiKey', OTHER);
  await panel.save();
  assert.deepEqual(panel.toasts, ['success: Settings saved successfully']);
  assert.match(panel.stored.openrouterApiKey, SEALED);
  assert.match(panel.stored.openaiApiKey, SEALED);
  assert.ok(![KEY, OTHER].some((key) => JSON.stringify([panel.writes, panel.stored]).includes(key)));
  assert.deepEqual([panel.control('openrouterApiKey').value, panel.control('openaiApiKey').value], [KEY, OTHER], 'the form keeps showing them');

  const again = await openPanel(panel.stored, { indexedDB: panel.indexedDB });
  await again.listModels();
  assert.deepEqual([again.control('openrouterApiKey').value, again.control('openaiApiKey').value], [KEY, OTHER], 'and so does the next panel');
  again.flip('debugMode');
  await again.save();
  assert.equal(again.stored.openrouterApiKey, panel.stored.openrouterApiKey, 'a save of something else leaves a key as it is');
  assert.deepEqual([...again.run('FSBSettingsSync.inspect().selfWriteKeys')], [], 'so the settings sync waits for no echo of it');

  again.set('openrouterApiKey', 'sk-or-v1-another');
  again.set('openaiApiKey', '');
  await again.save();
  const now = await opened(again);
  assert.deepEqual([now.openrouterApiKey, now.openaiApiKey, again.stored.openaiApiKey], ['sk-or-v1-another', '', ''], 'a new key replaces it, and an emptied field removes it');
});

test('a key that does not open shows as an empty field, and only a new one replaces it', async () => {
  const { openrouterApiKey: foreign } = await place(profile()).seal({ openrouterApiKey: KEY });
  const panel = await openPanel({ ...PANEL, openrouterApiKey: foreign });
  await panel.listModels();
  assert.equal(panel.control('openrouterApiKey').value, '');
  panel.flip('debugMode');
  await panel.save();
  assert.deepEqual([panel.stored.debugMode, panel.stored.openrouterApiKey], [true, foreign], 'nobody emptied the field, so the save leaves the key alone');
  panel.set('openrouterApiKey', OTHER);
  await panel.save();
  assert.equal((await opened(panel)).openrouterApiKey, OTHER);
  panel.set('openrouterApiKey', '');
  await panel.save();
  assert.equal(panel.stored.openrouterApiKey, '');
});

test('a save that cannot encrypt a key stores nothing and says so', async () => {
  const panel = await openPanel({ ...PANEL, openrouterApiKey: '' }, { indexedDB: NO_DATABASE });
  await panel.listModels();
  panel.set('openrouterApiKey', KEY);
  panel.flip('debugMode');
  await panel.save();
  assert.deepEqual(panel.toasts, ['error: Failed to save: Internal error opening backing store']);
  assert.deepEqual([panel.stored.openrouterApiKey, panel.stored.debugMode], ['', undefined]);
  assert.deepEqual([panel.saveBarShown(), panel.asksBeforeLeaving()], [true, true], 'and the change waits for another try');
});

// ---- nothing else ----------------------------------------------------------------

// Every file of the extension that names a provider key's field, and what it does with it.
const KNOWN = {
  'ai/lattice-runtime-adapter.js': 'leaves key fields out of what it records',
  'ai/loop-provider.js': 'opens the one key a task calls with',
  'ai/universal-provider.js': 'names each provider\'s field',
  'background.js': 'asks whether a key is set; the update encrypts the saved ones',
  'config/config.js': 'empty defaults, and a schema that shows a key as [set]',
  'config/init-config.js': 'empty defaults',
  'ui/onboarding.js': 'seals the key pasted in the welcome screens',
  'ui/options.js': 'opens the keys for the form, seals them on Save and on Sign in with OpenRouter',
  'utils/openrouter-sign-in.js': 'hands the issued key to options.js',
  'utils/platform-adapter.js': 'names the settings that are off with the autopilot',
  'utils/provider-keys.js': 'seals and opens them',
  'utils/voice-models.js': 'names each service\'s field',
  'utils/voice-session.js': 'opens the one key a call needs'
};

test('no other file of the extension handles a provider key', () => {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(EXTENSION, dir), { withFileTypes: true })) {
      const file = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) { if (!['dist', 'lib', 'node_modules'].includes(entry.name)) walk(file); continue; }
      if (/\.m?js$/.test(file) && /\b(?:gemini|openai|anthropic|openrouter|custom)ApiKey\b/.test(read(file))) found.push(file);
    }
  };
  walk('');
  assert.deepEqual(found.sort(), Object.keys(KNOWN).sort(),
    'a file that reads a saved provider key opens it with FsbProviderKeys.open, and one that saves it seals it with FsbProviderKeys.seal; then add it to KNOWN');
});
