'use strict';

/**
 * A control panel for tests of its settings form: the body of
 * extension/ui/control_panel.html in a small DOM (tests/helpers/mini-dom.js),
 * with the page's own scripts for the settings, started by DOMContentLoaded
 * as in Chrome. The parts of the page that hold no setting (analytics, the
 * Memory tab, the vault) are left out.
 *
 * chrome.storage.local is a plain object. Its reads and writes can be made to
 * fail, and a provider's model list arrives only when the test says so, which
 * is when the form of the shipped page used to be filled.
 *
 *   const panel = await openPanel({ maxIterations: 60 });
 *   panel.set('maxIterations', '80');
 *   await panel.save();
 *   panel.stored.maxIterations;   // 80
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { IDBFactory } = require('fake-indexeddb');
const { createDocument, makeEvent } = require('./mini-dom');

const EXTENSION = process.env.FSB_PANEL_ROOT || path.join(__dirname, '..', '..', 'extension');
const read = (file) => fs.readFileSync(path.join(EXTENSION, file), 'utf8');

const SCRIPTS = [
  'utils/platform-adapter.js', 'utils/enterprise-mode.js', 'utils/fsb-trial.js', 'utils/voice-models.js',
  'config/config.js', 'ai/universal-provider.js', 'ai/model-discovery.js', 'utils/agent-cap-recommendation.js',
  'ui/cap-counter-helpers.js', 'utils/delegation-providers.js', 'ui/providers-panel.js', 'ui/voice-input-settings.js',
  'utils/openrouter-sign-in.js', 'utils/provider-keys.js', 'ui/options.js'
];

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const event = () => ({ addListener() {}, removeListener() {} });

function pageBody() {
  const html = read('ui/control_panel.html');
  return html.slice(html.indexOf('<body'), html.indexOf('</body>')).replace(/<script\b[\s\S]*?<\/script>/g, '');
}

/**
 * @param {Object} stored - What chrome.storage.local holds
 * @param {Object} [options]
 * @param {string[]} [options.models] - The model ids the provider lists
 * @param {Object|null} [options.trial] - What FSB's server says about the free trial (panel.trial changes it); null is a server that cannot be reached
 * @param {string} [options.readError] - Chrome refuses reads of the settings with this message (panel.readError changes it)
 * @param {string} [options.writeError] - The same for writes (panel.writeError)
 * @param {IDBFactory} [options.indexedDB] - The extension's IndexedDB, to share it with a worker or a second panel (panel.indexedDB)
 */
async function openPanel(stored, options = {}) {
  const document = createDocument(pageBody());
  const storage = copy(stored) || {};
  const storageListeners = [];
  const windowListeners = {};
  const localeListeners = [];
  const lists = [];      // model lists asked for and not answered yet
  const toasts = [];
  const writes = [];
  const panel = { document, stored: storage, toasts, writes, readError: options.readError || null, writeError: options.writeError || null, indexedDB: options.indexedDB || new IDBFactory() };
  // The free trial's status call: each one asked is kept, and answered at once.
  const NEW_TRIAL = { ok: true, state: 'new', usedUsd: 0, limitUsd: 1, days: 30, startedAt: null, endsAt: null, pausedUntil: null };
  panel.trial = options.trial === undefined ? NEW_TRIAL : options.trial;
  panel.trialAsks = [];

  // Web Crypto answers from another thread, whenever it is done (a key is encrypted on Save).
  let working = 0;
  const subtle = new Proxy(crypto.subtle, {
    get: (target, name) => async (...args) => { working += 1; try { return await target[name](...args); } finally { working -= 1; } }
  });
  // Every task the page has queued, and the ones those queue.
  const idle = async (turns = 40) => {
    for (let quiet = 0; quiet < turns; quiet = working ? 0 : quiet + 1) await new Promise((resolve) => setImmediate(resolve));
  };

  const runtime = {
    id: 'fsb-settings-test', lastError: undefined, getManifest: () => ({ version: '1.1.0' }), getURL: (file) => 'chrome-extension://fsb-settings-test/' + file,
    sendMessage: () => Promise.resolve({}), onMessage: event(), connect: () => ({ onMessage: event(), onDisconnect: event(), postMessage() {}, disconnect() {} })
  };
  const refuse = (message, callback) => {
    if (!callback) return Promise.reject(new Error(message));
    setImmediate(() => { runtime.lastError = { message }; callback(); runtime.lastError = undefined; });
    return undefined;
  };
  const change = (values) => {
    const changes = {};
    for (const [key, value] of Object.entries(values)) {
      if (JSON.stringify(storage[key]) === JSON.stringify(value)) continue;
      changes[key] = key in storage ? { oldValue: copy(storage[key]), newValue: copy(value) } : { newValue: copy(value) };
      storage[key] = copy(value);
    }
    if (Object.keys(changes).length) setImmediate(() => storageListeners.forEach((listener) => listener(changes, 'local')));
  };
  const local = {
    get(keys, callback) {
      if (panel.readError && Array.isArray(keys) && keys.includes('modelProvider')) return refuse(panel.readError, callback);
      const wanted = keys === null || keys === undefined ? Object.keys(storage) : typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const found = Object.fromEntries(wanted.filter((key) => key in storage).map((key) => [key, copy(storage[key])]));
      if (!callback) return Promise.resolve(found);
      setImmediate(() => callback(found));
      return undefined;
    },
    set(values, callback) {
      if (panel.writeError) return refuse(panel.writeError, callback);
      writes.push(copy(values));
      change(values);
      if (!callback) return Promise.resolve();
      setImmediate(callback);
      return undefined;
    },
    remove(keys, callback) { [].concat(keys).forEach((key) => { delete storage[key]; }); if (callback) callback(); return Promise.resolve(); }
  };
  const area = { get: async () => ({}), set: async () => {}, onChanged: event() };

  const names = options.models || ['nvidia/nemotron-3.5-lightning', 'openai/gpt-4o'];
  const list = (body) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });
  const sandbox = {
    console: { log() {}, info() {}, debug() {}, warn() {}, error() {} },
    // The page's short timers, the Save bar's slide for example, end at once.
    setTimeout: (callback, ms) => (ms > 300 ? setTimeout(callback, ms) : setImmediate(callback)),
    clearTimeout: (timer) => { clearTimeout(timer); clearImmediate(timer); },
    setInterval: () => 0, clearInterval() {}, queueMicrotask, structuredClone,
    URL, URLSearchParams, AbortController, AbortSignal, TextEncoder, TextDecoder, performance, btoa, atob, indexedDB: panel.indexedDB,
    crypto: { subtle, getRandomValues: (bytes) => crypto.getRandomValues(bytes), randomUUID: () => crypto.randomUUID() },
    document, navigator: { language: 'en', languages: ['en'], userAgent: '' },
    location: { hash: '', href: 'chrome-extension://fsb-settings-test/ui/control_panel.html', search: '' }, history: { replaceState() {}, pushState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (callback) => setImmediate(callback), cancelAnimationFrame() {},
    addEventListener: (type, listener) => { (windowListeners[type] = windowListeners[type] || []).push(listener); }, removeEventListener() {},
    MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} },
    fetch: (url, init) => new Promise((resolve, reject) => {
      if (/\/api\/trial\/status$/.test(String(url))) {
        panel.trialAsks.push({ url: String(url), headers: copy((init && init.headers) || {}) });
        if (panel.trial === null) return reject(new TypeError('Failed to fetch'));
        return resolve({ ...list(panel.trial), status: panel.trial.httpStatus || 200 });
      }
      if (init && init.signal) init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      if (/\/models(?:$|\?)/.test(String(url))) {
        lists.push({
          answer: () => resolve(list({ data: names.map((id) => ({ id, name: id, object: 'model', context_length: 131072 })) })),
          fail: () => reject(new TypeError('Failed to fetch'))
        });
      }
    }),
    // The page in English: the locale's own script is another test's subject.
    fsbUiLocale: { fill(node, key, english) { node.textContent = english; }, current: () => 'en', onChange(listener) { localeListeners.push(listener); } },
    Option: function (label, value) { return Object.assign(document.createElement('option'), { textContent: label, value }); },
    FSBAnalytics: function () { return { initPromise: new Promise(() => {}), addEventListener() {}, getStats: () => ({}) }; },
    chrome: {
      runtime, storage: { local, session: area, managed: { get: async () => ({}) }, onChanged: { addListener: (listener) => storageListeners.push(listener) } },
      tabs: { create: async () => ({}), query: async () => [], onUpdated: event(), onActivated: event() }, permissions: { contains: async () => false, onAdded: event(), onRemoved: event() },
      i18n: { getMessage: () => '', getUILanguage: () => 'en' }
    }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  const run = (code) => vm.runInContext(code, context);
  for (const file of SCRIPTS) vm.runInContext(read(file), context, { filename: file });
  // What the page says is what a test reads; whether a key works is another test's subject.
  sandbox.noteToast = (message, kind) => { toasts.push(kind + ': ' + message); };
  run('showToast = (message, kind = "info") => noteToast(message, kind); checkApiConnection = async () => {};');

  const control = (id) => {
    const found = document.getElementById(id);
    if (!found) throw new Error('no control #' + id);
    return found;
  };
  Object.assign(panel, {
    control, idle, run,
    // The user turns a switch, types into a field, or picks from a select.
    flip: (id) => { control(id).click(); return control(id).checked; },
    set(id, value) { const field = control(id); field.value = value; field.dispatchEvent(makeEvent(field.tagName === 'SELECT' ? 'change' : 'input')); },
    async save() { control('saveBtn').click(); await idle(); },
    async pressSaveKeys() { document.dispatchEvent(makeEvent('keydown', { key: 's', metaKey: true })); await idle(); },
    async discard() { control('discardBtn').click(); await idle(); },
    // The provider answers every list it was asked for, or cannot be reached.
    async listModels() { while (lists.length) lists.shift().answer(); await idle(); },
    async loseProvider() { while (lists.length) lists.shift().fail(); await idle(); },
    listsAskedFor: () => lists.length,
    // The page's language is known, or changes. Only what depends on it by itself (dates, amounts) shows here.
    async speak(language) { document.documentElement.lang = language; localeListeners.forEach((listener) => listener()); await idle(); },
    // Another writer: the MCP settings tool, or a second panel.
    async writeOutside(values) { change(values); await idle(); },
    saveBarShown: () => control('saveBar').style.display === 'block',
    asksBeforeLeaving() {
      const leaving = makeEvent('beforeunload');
      (windowListeners.beforeunload || []).forEach((listener) => listener(leaving));
      return leaving.defaultPrevented;
    },
    // The stored settings as the page reads them, their keys decrypted.
    async opened() { return copy(await run('FsbProviderKeys').openAll(storage)); },
    // The settings the form shows, under the names they are stored by.
    form() {
      const shown = {};
      for (const key of ['maxIterations', 'elementCacheSize', 'fsbAgentCap', 'fsbTriggerCap', 'fsbMcpSessionRetentionDays']) shown[key] = Number(control(key).value);
      for (const key of ['debugMode', 'animatedActionHighlights', 'voiceInputEnabled', 'voiceContinuous', 'fsbChangeReportsEnabled', 'fsbMcpSessionRecordingEnabled', 'fsbPageRecordingEnabled']) shown[key] = control(key).checked;
      for (const key of ['sttProvider', 'openrouterApiKey', 'openaiApiKey', 'customEndpoint', 'lmstudioBaseUrl']) shown[key] = control(key).value;
      return shown;
    }
  });

  document.dispatchEvent(makeEvent('DOMContentLoaded'));
  await idle();
  return panel;
}

module.exports = { openPanel };
