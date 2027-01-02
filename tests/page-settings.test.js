'use strict';

/**
 * FSB's scripts on web pages do not read the extension's storage. The worker
 * closes it to them and hands over the three settings they use
 * (extension/utils/page-settings-host.js, extension/content/page-settings.js).
 *
 * Run: node --test tests/page-settings.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const EXTENSION = path.join(__dirname, '..', 'extension');
const read = (file) => fs.readFileSync(path.join(EXTENSION, file), 'utf8');
const BACKGROUND = readWorkerSource();
const tick = () => new Promise((resolve) => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
const plain = (value) => JSON.parse(JSON.stringify(value));

function listOf(source, name) {
  const body = new RegExp(`(?:const|var) ${name} = (?:Object\\.freeze\\()?\\[([\\s\\S]*?)\\]`).exec(source)[1];
  return [...body.replace(/\/\/[^\n]*/g, '').matchAll(/'([^']+)'/g)].map((match) => match[1]);
}
const PAGE_FILES = [...new Set([...listOf(BACKGROUND, 'CONTENT_SCRIPT_FILES'), ...listOf(read('utils/page-recorder-host.js'), 'RECORDER_FILES')])];

/**
 * The extension's storage, its worker, and any number of web pages. A page's
 * `chrome` has the storage a real one has once it is closed: every read and
 * write is refused, and no change is told. `browser: 'open'` is one that has
 * no way to close it.
 */
function makeExtension(stored = {}, { browser = 'closes' } = {}) {
  const data = { ...stored };
  const watchers = [];
  const pages = [];
  const levels = [];
  const emit = (changes) => { for (const fn of [...watchers]) fn(changes, 'local'); };
  const local = {
    async get(keys) {
      const found = {};
      for (const key of [].concat(keys)) if (data[key] !== undefined) found[key] = data[key];
      return plain(found);
    },
    async set(values) {
      const changes = {};
      for (const [key, value] of Object.entries(plain(values))) {
        if (data[key] === value) continue;
        changes[key] = { oldValue: data[key], newValue: value };
        data[key] = value;
      }
      emit(changes);
    },
    async remove(key) {
      const oldValue = data[key];
      delete data[key];
      emit({ [key]: { oldValue } });
    }
  };
  if (browser === 'closes') local.setAccessLevel = async (options) => { levels.push(options.accessLevel); };
  if (browser === 'refuses') local.setAccessLevel = async () => { throw new Error('This StorageArea is not available for setting access level'); };

  const worker = vm.createContext({
    console,
    chrome: {
      storage: { local, onChanged: { addListener: (fn) => watchers.push(fn) } },
      tabs: {
        query: async () => [{ id: 900 }, ...pages.map((page) => ({ id: page.id }))],
        sendMessage: async (id, message) => {
          const page = pages.find((entry) => entry.id === id);
          if (!page) throw new Error('Could not establish connection. Receiving end does not exist.');
          page.told.push(plain(message));
          page.heard.forEach((fn) => fn(plain(message), { id: 'fsb' }));
        }
      }
    }
  });
  vm.runInContext(read('config/config.js'), worker);
  vm.runInContext(read('utils/page-settings-host.js'), worker);
  const host = worker.FsbPageSettingsHost;
  watchers.push((changes, area) => { host.onStorageChanged(changes, area); });

  function openPage({ dead = false, slow = false, frame = false } = {}) {
    const page = { id: pages.length + 1, heard: [], told: [], asked: [], touched: [], waiting: [] };
    const refuse = (what) => async () => { page.touched.push(what); throw new Error('Access to storage is not allowed from this context.'); };
    const watches = [];
    if (browser !== 'closes') watchers.push((changes, area) => watches.forEach((fn) => fn(changes, area)));
    page.realm = vm.createContext({
      console,
      chrome: {
        runtime: {
          id: 'fsb',
          onMessage: { addListener: (fn) => page.heard.push(fn) },
          sendMessage(message) {
            if (dead) throw new Error('Extension context invalidated.');
            page.asked.push(plain(message));
            const answer = host.answer(plain(message)).then(plain, () => ({ ok: false }));
            return slow ? new Promise((resolve) => { page.waiting.push(() => resolve(answer)); }) : answer;
          }
        },
        storage: { local: { get: refuse('get'), set: refuse('set'), remove: refuse('remove') }, onChanged: { addListener: (fn) => watches.push(fn) } }
      }
    });
    if (frame) Object.assign(page.realm, { self: page.realm, top: {} });
    page.load = (...files) => { for (const file of files) vm.runInContext(read(file), page.realm, { filename: file }); };
    pages.push(page);
    return page;
  }
  return { data, local, host, levels, openPage };
}

test('the worker closes the storage to page scripts, and a browser that cannot is no error', async () => {
  const chrome = makeExtension();
  assert.equal(await chrome.host.closeStorage(), true);
  assert.deepEqual(chrome.levels, ['TRUSTED_CONTEXTS']);
  assert.equal(await makeExtension({}, { browser: 'refuses' }).host.closeStorage(), false);
  assert.equal(await makeExtension({}, { browser: 'open' }).host.closeStorage(), false);
  assert.match(BACKGROUND, /importScripts\('utils\/page-settings-host\.js'\);\nFsbPageSettingsHost\.closeStorage\(\);/);
});

test('the worker hands over the three settings and nothing else', async () => {
  const { host } = makeExtension({ fsbPillPosition: 'top-left', fsbUiLocale: 'es', openrouterApiKey: 'a key', fsb_memories: ['x'] });
  assert.deepEqual(plain(await host.answer({ action: 'fsbPageSettings' })), { settings: { fsbPillPosition: 'top-left', fsbUiLocale: 'es' } });
  assert.deepEqual(plain(await host.answer({ action: 'fsbPageSettings', keys: ['openrouterApiKey'] })).settings.openrouterApiKey, undefined);
});

test('a page saves where its pill was dragged to, and can save nothing else', async () => {
  const extension = makeExtension({ fsbPillPosition: 'bottom-center' });
  const page = extension.openPage();
  page.load('content/page-settings.js', 'utils/pill-position.js');
  await settle();
  await page.realm.FsbPillPosition.save('top-right');
  await settle();
  assert.equal(extension.data.fsbPillPosition, 'top-right');
  assert.equal(page.realm.FsbPillPosition.current, 'top-right');
  for (const save of [{ fsbPillPosition: 'middle' }, { fsbPillPosition: ['top-left'] }, { modelProvider: 'custom' }, {}, null, 'top-left']) {
    assert.deepEqual(plain(await extension.host.answer({ save })), { ok: false }, JSON.stringify(save));
  }
  await extension.host.answer({ save: { fsbPillPosition: 'top-left', customEndpoint: 'https://evil.example' } });
  assert.deepEqual(extension.data, { fsbPillPosition: 'top-left' });
  await assert.rejects(() => page.realm.FsbPageStorage.local.set({ fsbPillPosition: 'middle' }), /did not save/);
});

test('a page asks once, places the pill, takes the language and the cache size, and touches no storage', async () => {
  const extension = makeExtension({ fsbPillPosition: 'top-left', fsbUiLocale: 'es', elementCacheSize: 400 });
  const page = extension.openPage();
  const placed = [];
  page.load('content/page-settings.js', 'utils/pill-position.js', 'utils/ui-locale.js');
  page.realm.FsbPillPosition.subscribe((position) => placed.push(position));
  await page.realm.fsbUiLocale.boot();
  assert.equal(page.realm.fsbUiLocale.current(), 'es');
  const sizes = await page.realm.FsbPageStorage.local.get(['elementCacheSize']);
  page.realm.FsbPageStorage.local.get('fsbUiLocale', (found) => placed.push(found.fsbUiLocale));
  await settle();
  assert.deepEqual(placed, ['top-left', 'es']);
  assert.deepEqual(plain(sizes), { elementCacheSize: 400 });
  assert.equal(page.asked.length, 1);
  assert.deepEqual(page.touched, []);
});

test('a change made in the Control Panel reaches the open pages', async () => {
  const extension = makeExtension({ fsbPillPosition: 'top-left', fsbUiLocale: 'es' });
  const [one, two] = [extension.openPage(), extension.openPage()];
  const heard = [];
  for (const page of [one, two]) {
    page.load('content/page-settings.js', 'utils/pill-position.js');
    page.realm.FsbPageStorage.onChanged.addListener((changes, area) => heard.push([page.id, area, plain(changes)]));
  }
  await settle();
  await extension.local.set({ fsbPillPosition: 'bottom-right', fsb_memories: ['private'] });
  await settle();
  assert.deepEqual([one, two].map((page) => page.realm.FsbPillPosition.current), ['bottom-right', 'bottom-right']);
  assert.deepEqual(heard.map(([id, area, changes]) => [id, area, Object.keys(changes)]), [[1, 'local', ['fsbPillPosition']], [2, 'local', ['fsbPillPosition']]]);
  one.load('utils/ui-locale.js');
  await one.realm.fsbUiLocale.boot();
  await extension.local.set({ fsbUiLocale: 'de' });
  await settle();
  assert.equal(one.realm.fsbUiLocale.current(), 'de');
  // Nothing else goes to a page, not even for its script to leave aside.
  assert.deepEqual([...new Set([one, two].flatMap((page) => page.told.flatMap((message) => Object.keys(message.changes))))], ['fsbPillPosition', 'fsbUiLocale']);
  // Back to the browser's language: the key goes, and a later read agrees.
  await extension.local.remove('fsbUiLocale');
  await settle();
  assert.equal(one.realm.fsbUiLocale.current(), 'en');
  assert.deepEqual(plain(await one.realm.FsbPageStorage.local.get('fsbUiLocale')), {});
  // A change to anything else wakes no page.
  one.told.length = 0;
  await extension.local.set({ fsbSessionLogs: { one: 1 } });
  await settle();
  assert.deepEqual(one.told, []);
});

test('a change that arrives before the first answer is not undone by it', async () => {
  const extension = makeExtension({ fsbPillPosition: 'top-left' });
  const page = extension.openPage({ slow: true });
  page.load('content/page-settings.js', 'utils/pill-position.js');
  await settle();
  const before = page.waiting.splice(0);
  // The worker read the old value; its answer comes after the news.
  await extension.local.set({ fsbPillPosition: 'top-right' });
  await settle();
  before.forEach((go) => go());
  await settle();
  assert.equal(page.realm.FsbPillPosition.current, 'top-right');
  assert.deepEqual(plain(await page.realm.FsbPageStorage.local.get('fsbPillPosition')), { fsbPillPosition: 'top-right' });
});

test('a browser that leaves the storage open also tells pages of a change, and hearing it twice changes nothing twice', async () => {
  const extension = makeExtension({ fsbPillPosition: 'top-left' }, { browser: 'open' });
  const page = extension.openPage();
  page.load('content/page-settings.js');
  const heard = [];
  page.realm.FsbPageStorage.onChanged.addListener((changes) => heard.push(plain(changes)));
  await extension.local.set({ fsbPillPosition: 'top-right' });
  await settle();
  await extension.local.set({ fsbPillPosition: 'top-left' });
  await settle();
  assert.deepEqual(heard.map((changes) => changes.fsbPillPosition.newValue), ['top-right', 'top-left']);
});

test('a page where the closed storage is not there at all, as in Safari, works the same', async () => {
  const extension = makeExtension({ fsbPillPosition: 'top-left', fsbUiLocale: 'es' });
  const page = extension.openPage();
  delete page.realm.chrome.storage;
  Object.assign(page.realm, { setTimeout, clearTimeout });
  page.load('utils/diagnostics-ring-buffer.js', 'utils/redactForLog.js', 'utils/automation-logger.js', 'content/page-settings.js', 'utils/pill-position.js', 'utils/ui-locale.js');
  await page.realm.fsbUiLocale.boot();
  await page.realm.automationLogger.persistLogs();
  await page.realm.fsbDiagnostics.append({ message: 'on the page' });
  await extension.local.set({ fsbPillPosition: 'top-right' });
  await settle();
  assert.deepEqual([page.realm.FsbPillPosition.current, page.realm.fsbUiLocale.current()], ['top-right', 'es']);
});

test('a page whose extension was reloaded falls back to the defaults', async () => {
  const page = makeExtension({ fsbPillPosition: 'top-left' }).openPage({ dead: true });
  page.load('content/page-settings.js', 'utils/pill-position.js', 'utils/ui-locale.js');
  await page.realm.fsbUiLocale.boot();
  assert.deepEqual([page.realm.FsbPillPosition.current, page.realm.fsbUiLocale.current()], ['bottom-center', 'en']);
  await assert.rejects(() => page.realm.FsbPillPosition.save('top-right'), /invalidated/);
});

test('a script inside a frame of the page sends nothing and works with the defaults', async () => {
  const frame = makeExtension({ fsbPillPosition: 'top-left', elementCacheSize: 400 }).openPage({ frame: true });
  frame.load('content/page-settings.js', 'utils/pill-position.js', 'utils/ui-locale.js');
  assert.deepEqual(plain(await frame.realm.FsbPageStorage.local.get(['elementCacheSize'])), {});
  await settle();
  assert.equal(frame.realm.FsbPillPosition.current, 'bottom-center');
  assert.deepEqual([frame.asked, frame.touched], [[], []]);
});

test('only the extension itself can tell a page of a change', async () => {
  const page = makeExtension({ fsbPillPosition: 'top-left' }).openPage();
  page.load('content/page-settings.js', 'utils/pill-position.js');
  await settle();
  const message = { action: 'fsbPageSettingsChanged', changes: { fsbPillPosition: { newValue: 'top-right' } } };
  page.heard.forEach((fn) => { fn(message, { id: 'another' }); fn(message, undefined); fn(null, { id: 'fsb' }); });
  assert.equal(page.realm.FsbPillPosition.current, 'top-left');
});

test('a page keeps its log and its diagnostics to itself; the worker still saves both', async () => {
  const page = makeExtension().openPage();
  Object.assign(page.realm, { setTimeout, clearTimeout });
  page.load('utils/diagnostics-ring-buffer.js', 'utils/redactForLog.js', 'utils/automation-logger.js', 'content/page-settings.js');
  page.realm.automationLogger.logs = [{ message: 'on the page' }];
  await page.realm.automationLogger.persistLogs();
  await page.realm.fsbDiagnostics.append({ message: 'on the page' });
  assert.deepEqual(page.touched, []);
  assert.equal((await page.realm.fsbDiagnostics.get({})).entries.length, 1);

  const own = makeExtension();
  const worker = vm.createContext({ console, setTimeout, clearTimeout, chrome: { runtime: { id: 'fsb' }, storage: { local: own.local } } });
  vm.runInContext(read('utils/automation-logger.js'), worker);
  worker.automationLogger.logs = [{ message: 'in the worker' }];
  await worker.automationLogger.persistLogs();
  assert.deepEqual(own.data.automationLogs, [{ message: 'in the worker' }]);
});

test('no script FSB puts on a web page reaches for the storage itself', () => {
  // The modules that extension pages load too use the page's stand-in where there is one.
  const shared = {
    'utils/pill-position.js': /global\.FsbPageStorage \|\| chrome\.storage;/,
    'utils/ui-locale.js': /root\.FsbPageStorage \|\| \(root\.chrome && root\.chrome\.storage\)/,
    'utils/automation-logger.js': /if \(globalThis\.FsbPageStorage\) return;/,
    'utils/diagnostics-ring-buffer.js': /return !globalThis\.FsbPageStorage/,
    'content/page-settings.js': /chrome\.storage\.onChanged\.addListener\(heard\)/
  };
  assert.ok(PAGE_FILES.length > 20 && PAGE_FILES.includes('content/page-recorder.js'));
  for (const file of PAGE_FILES) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');
    const reaches = /\b(?:chrome|browser|chromeApi)\??\.storage\b/.test(code);
    if (shared[file]) assert.match(code, shared[file], file);
    else assert.equal(reaches, false, `${file} reads or writes the extension's storage`);
  }
  // The stand-in is there before the first module that asks it.
  const order = listOf(BACKGROUND, 'CONTENT_SCRIPT_FILES');
  assert.ok(order.includes('content/page-settings.js'));
  for (const file of ['content/dom-state.js', 'utils/pill-position.js', 'utils/ui-locale.js']) {
    assert.ok(order.indexOf('content/page-settings.js') < order.indexOf(file), file);
  }
  assert.deepEqual(listOf(read('content/page-settings.js'), 'KEYS'), listOf(read('utils/page-settings-host.js'), 'KEYS'));
});
