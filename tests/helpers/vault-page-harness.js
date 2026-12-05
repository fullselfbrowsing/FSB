'use strict';

/**
 * A Vault page for tests: the #vault section of extension/ui/control_panel.html
 * parsed into a small DOM (tests/helpers/mini-dom.js), with the real page
 * scripts, locale module, exact maps and catalogs (en and es) in a vm
 * context, talking to a real vault service in a service-worker-shaped
 * context (tests/helpers/vault-sw-context.js) over the fake IndexedDB and
 * chrome APIs (tests/helpers/vault-fakes.js), through a port bridge that
 * copies every message as JSON, as Chrome does. The page's timers and
 * Date.now follow one test clock.
 *
 * makePage(options) returns the page; see its comment. Used by
 * tests/vault-options-page.test.js and tests/vault-io.test.js.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { createServiceWorkerContext, loadVaultLibs, loadVaultModules } = require('./vault-sw-context');
const { createFakeChrome, createFakeIndexedDb } = require('./vault-fakes');
const { createDocument, makeEvent } = require('./mini-dom');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// ---- The service side ------------------------------------------------------

const swContext = loadVaultModules(loadVaultLibs(createServiceWorkerContext()));
vm.runInContext(read('extension/config/secure-config.js'), swContext, { filename: 'extension/config/secure-config.js' });
const serviceApi = swContext.FsbVaultService;
const storeApi = swContext.FsbVaultStore;
const SMALL_KDF = Object.freeze({ memKiB: 64, iterations: 2 });
const EXT = 'fsb-vault-page-test';
const ORIGIN = 'chrome-extension://' + EXT;
const VAULT_PAGE_SENDER = { id: EXT, url: ORIGIN + '/ui/control_panel.html#vault', origin: ORIGIN, tab: { id: 9 }, frameId: 0 };

// ---- The page side ---------------------------------------------------------

const HTML = read('extension/ui/control_panel.html');
const SECTION = (() => {
  const start = HTML.indexOf('<section class="content-section" id="vault">');
  const end = HTML.indexOf('</section>', start);
  return HTML.slice(start, end + '</section>'.length);
})();
const OPTIONS_HELPERS = (() => {
  const source = read('extension/ui/options.js');
  return source.slice(0, source.indexOf('// Default settings'));
})();
const CATALOGS = {};
for (const [code, folder] of [['en', 'en'], ['es', 'es']]) {
  const messages = JSON.parse(read(`extension/_locales/${folder}/messages.json`));
  CATALOGS[code] = Object.fromEntries(Object.entries(messages).map(([key, value]) => [key, value.message]));
}

const PAGE_SCRIPTS = [
  'extension/utils/ui-locale.js',
  'extension/utils/panel-exact.js',
  'extension/utils/copy-exact.js',
  'extension/ui/pin-input.js',
  'extension/vault/vault-page-client.js',
  'extension/vault/vault-io-page.js',
  'extension/ui/vault-page.js',
];

// The time a person takes between steps; it lets the page's short timers
// (a refresh after a change) run, as they do in a browser.
const THINK_MS = 150;

function nextTick() {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * A Vault page over a fresh vault worker. options: fixture (0.9.95 storage
 * to seed), local (chrome.storage.local), extensionId, locale ('en' or
 * 'es'), client (a stand-in for fsbVaultClient, for states the real service
 * cannot reach), service (more createVaultService options), browser (true
 * to run the page in a context with WebCrypto, TextEncoder and atob, as a
 * browser page has, which the page's own KeePass code needs), globals
 * (more globals for the page), preload (files to run in the page before
 * its own scripts), loadScript(src, page) (runs a <script> the page adds;
 * without it such a script never loads).
 */
function makePage(options) {
  const opts = options || {};
  const clock = { now: Date.UTC(2026, 10, 30, 9, 0, 0) };
  const fixture = opts.fixture || null;
  const chrome = createFakeChrome({
    local: Object.assign({}, fixture ? fixture.local : {}, opts.local || {}),
    session: Object.assign({}, fixture ? fixture.session : {}),
  });
  chrome.runtime.id = fixture ? fixture.extensionId : (opts.extensionId || EXT);
  const sender = Object.assign({}, VAULT_PAGE_SENDER, { id: chrome.runtime.id, url: 'chrome-extension://' + chrome.runtime.id + '/ui/control_panel.html#vault', origin: 'chrome-extension://' + chrome.runtime.id });
  swContext.chrome = chrome;
  const idb = createFakeIndexedDb();
  const store = storeApi.createStore(storeApi.createIndexedDbBackend({ indexedDB: idb }));
  const service = serviceApi.createVaultService(Object.assign({ store, chrome, kdf: SMALL_KDF, now: () => clock.now, listenForAlarms: false }, opts.service || {}));

  const document = createDocument(SECTION);
  const toasts = [];
  const sentMessages = [];
  const portLog = [];
  const runtimeListeners = [];
  const storageListeners = [];
  const bridge = { inflight: 0 };

  // Timers that run only when the test clock moves.
  const timers = new Map();
  let timerId = 0;
  const addTimer = (fn, ms, repeat) => {
    timerId += 1;
    timers.set(timerId, { fn, due: clock.now + Math.max(0, Number(ms) || 0), every: repeat ? Math.max(1, Number(ms) || 0) : 0 });
    return timerId;
  };
  const advance = async (ms) => {
    const target = clock.now + ms;
    for (;;) {
      let next = null;
      for (const [id, timer] of timers) if (timer.due <= target && (!next || timer.due < next[1].due)) next = [id, timer];
      if (!next) break;
      const [id, timer] = next;
      clock.now = Math.max(clock.now, timer.due);
      if (timer.every) timer.due += timer.every;
      else timers.delete(id);
      timer.fn();
      await idle();
    }
    clock.now = target;
    await idle();
  };

  // One port: each side's messages reach the other as JSON copies, in order.
  function connect(info) {
    bridge.inflight += 1;
    const queue = [];
    const ends = {};
    const deliver = (fn) => {
      queue.push(fn);
      setImmediate(() => queue.shift()());
    };
    const makeEnd = (name) => ({
      name,
      closed: false,
      messageListeners: [],
      disconnectListeners: [],
    });
    const pageEnd = makeEnd(info && info.name);
    const swEnd = makeEnd(info && info.name);
    ends.page = pageEnd;
    ends.sw = swEnd;
    const pagePort = {
      name: pageEnd.name,
      onMessage: { addListener: (fn) => pageEnd.messageListeners.push(fn) },
      onDisconnect: { addListener: (fn) => pageEnd.disconnectListeners.push(fn) },
      postMessage(message) {
        if (pageEnd.closed) throw new Error('Attempting to use a disconnected port object');
        const copy = JSON.parse(JSON.stringify(message));
        portLog.push({ from: 'page', message: copy });
        deliver(() => { if (!swEnd.closed) swEnd.messageListeners.forEach((fn) => fn(JSON.parse(JSON.stringify(copy)))); });
      },
      disconnect() {
        if (pageEnd.closed) return;
        pageEnd.closed = true;
        bridge.inflight -= 1;
        deliver(() => { if (!swEnd.closed) { swEnd.closed = true; swEnd.disconnectListeners.forEach((fn) => fn()); } });
      },
    };
    const swPort = {
      name: swEnd.name,
      sender: JSON.parse(JSON.stringify(sender)),
      onMessage: { addListener: (fn) => swEnd.messageListeners.push(fn) },
      onDisconnect: { addListener: (fn) => swEnd.disconnectListeners.push(fn) },
      postMessage(message) {
        if (swEnd.closed) throw new Error('Attempting to use a disconnected port object');
        const copy = JSON.parse(JSON.stringify(message));
        portLog.push({ from: 'sw', message: copy });
        deliver(() => { if (!pageEnd.closed) pageEnd.messageListeners.forEach((fn) => fn(JSON.parse(JSON.stringify(copy)))); });
      },
      disconnect() {
        if (swEnd.closed) return;
        swEnd.closed = true;
        deliver(() => {
          if (pageEnd.closed) return;
          pageEnd.closed = true;
          bridge.inflight -= 1;
          pageEnd.disconnectListeners.forEach((fn) => fn());
        });
      },
    };
    if (pageEnd.name === 'fsb-vault') service.servePort(swPort);
    return pagePort;
  }

  // The worker's broadcasts and setting writes reach the page.
  const sendMessage = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = (message) => {
    const copy = JSON.parse(JSON.stringify(message));
    setImmediate(() => runtimeListeners.forEach((fn) => fn(copy, { id: chrome.runtime.id })));
    return sendMessage(message);
  };
  const localSet = chrome.storage.local.set;
  chrome.storage.local.set = async (items) => {
    const before = chrome.storage.local.snapshot();
    await localSet(items);
    const changes = {};
    for (const [key, value] of Object.entries(items || {})) changes[key] = { oldValue: before[key], newValue: value };
    setImmediate(() => storageListeners.forEach((fn) => fn(JSON.parse(JSON.stringify(changes)), 'local')));
  };

  const pageChrome = {
    runtime: {
      id: chrome.runtime.id,
      lastError: undefined,
      connect,
      sendMessage(message) {
        sentMessages.push(JSON.parse(JSON.stringify(message)));
        return Promise.resolve();
      },
      onMessage: { addListener: (fn) => runtimeListeners.push(fn) },
    },
    storage: {
      // The page saves the two vault switches itself (ui/vault-page.js).
      local: { get: (keys) => chrome.storage.local.get(keys), set: (items) => chrome.storage.local.set(items) },
      onChanged: { addListener: (fn) => storageListeners.push(fn) },
    },
  };

  const sandbox = {
    console,
    document,
    chrome: pageChrome,
    showToast: (message, type) => toasts.push({ message, type }),
    setTimeout: (fn, ms) => addTimer(fn, ms, false),
    clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms) => addTimer(fn, ms, true),
    clearInterval: (id) => timers.delete(id),
    navigator: { languages: ['en-US'] },
    __clock: clock,
  };
  Object.assign(sandbox, opts.globals || {});
  let context;
  if (opts.browser) {
    context = createServiceWorkerContext({ allowWasm: false });
    Object.assign(context, sandbox);
    vm.runInContext('globalThis.window = globalThis;', context);
  } else {
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    context = vm.createContext(sandbox);
  }
  vm.runInContext('Date.now = function () { return __clock.now; };', context);
  // A <script> the page adds runs through options.loadScript, then loads.
  const appendChild = document.documentElement.appendChild;
  document.head = document.documentElement;
  document.documentElement.appendChild = function appendScript(node) {
    const added = appendChild.call(this, node);
    if (node && node.tagName === 'SCRIPT') {
      const src = node.src || node.getAttribute('src');
      setImmediate(() => {
        try {
          if (typeof opts.loadScript !== 'function') throw new Error('no script loader');
          opts.loadScript(src, page);
          if (typeof node.onload === 'function') node.onload();
        } catch (_error) {
          if (typeof node.onerror === 'function') node.onerror();
        }
      });
    }
    return added;
  };
  for (const file of opts.preload || []) vm.runInContext(read(file), context, { filename: file });
  vm.runInContext(OPTIONS_HELPERS, context, { filename: 'extension/ui/options.js' });
  for (const file of PAGE_SCRIPTS) {
    vm.runInContext(read(file), context, { filename: file });
    if (file === 'extension/utils/copy-exact.js') {
      for (const code of Object.keys(CATALOGS)) context.fsbUiLocale.setCatalog(code, CATALOGS[code]);
      if (opts.locale && opts.locale !== 'en') context.fsbUiLocale.setOverride(opts.locale);
    }
  }
  if (opts.client) context.fsbVaultClient = opts.client;

  async function idle() {
    let quiet = 0;
    for (let i = 0; i < 200000 && quiet < 4; i += 1) {
      await nextTick();
      quiet = bridge.inflight === 0 ? quiet + 1 : 0;
    }
  }

  const el = (id) => document.getElementById(id);
  const page = {
    sandbox: context,
    document,
    service,
    store,
    idb,
    chrome,
    clock,
    toasts,
    sentMessages,
    portLog,
    storageListeners,
    el,
    idle,
    advance,
    vaultPage: context.fsbVaultPage,
    async open() {
      context.fsbVaultPage.init();
      await context.fsbVaultPage.open();
      await idle();
    },
    async click(id) {
      const node = typeof id === 'string' ? el(id) : id;
      if (!node) throw new Error('no element ' + id);
      node.click();
      await idle();
      await advance(THINK_MS);
    },
    // Types as a person does: up to maxLength, then an input event. In a
    // row of PIN digit boxes (pin-input.js) it starts over from the first
    // box and types one character per box, each with its own input event,
    // so a non-digit is dropped and the last digit completes the PIN.
    async type(id, text) {
      const node = typeof id === 'string' ? el(id) : id;
      if (!node) throw new Error('no element ' + id);
      if (node.classList && node.classList.contains('pin-digit')) {
        const boxes = pinBoxes(node);
        for (const box of boxes) {
          box.value = '';
          box.classList.remove('filled');
        }
        let at = 0;
        for (const ch of String(text)) {
          if (at >= boxes.length) break;
          const box = boxes[at];
          box.focus();
          box.value = ch;
          box.dispatchEvent(makeEvent('input'));
          if (box.value) at += 1;
        }
        await idle();
        await advance(THINK_MS);
        return;
      }
      const max = Number(node.maxLength);
      node.value = Number.isInteger(max) && max > 0 ? String(text).slice(0, max) : String(text);
      node.dispatchEvent(makeEvent('input'));
      await idle();
      await advance(THINK_MS);
    },
    async select(id, value) {
      const node = el(id);
      node.value = value;
      node.dispatchEvent(makeEvent('change'));
      await idle();
    },
    async key(id, key) {
      const node = typeof id === 'string' ? el(id) : id;
      node.dispatchEvent(makeEvent('keydown', { key }));
      await idle();
    },
    // A PIN row, named by the id of its first box: the digits typed so far,
    // and how many boxes it has.
    pinValue: (id) => pinBoxes(el(id)).map((box) => box.value).join(''),
    pinLength: (id) => pinBoxes(el(id)).length,
    text: (id) => (el(id) ? el(id).textContent : null),
    visible: (id) => {
      const node = el(id);
      return !!node && node.offsetParent !== null;
    },
    lastToast: () => (toasts.length ? toasts[toasts.length - 1].message : null),
    // Every string the DOM holds: text, attribute values and field values.
    domStrings() {
      const out = [];
      const walk = (node) => {
        if (node.nodeType === 3) out.push(node.nodeValue);
        if (node.nodeType !== 1) return;
        for (const value of node.attributes.values()) out.push(value);
        if (node._value !== null && node._value !== undefined) out.push(String(node._value));
        node.childNodes.forEach(walk);
      };
      walk(document.body);
      return out;
    },
    holds(secret) {
      return page.domStrings().some((value) => value.includes(secret));
    },
  };
  return page;
}

// The boxes of the PIN row that holds box (pin-input.js).
function pinBoxes(box) {
  if (!box || !box.parentNode) return [];
  return box.parentNode.querySelectorAll('input.pin-digit');
}

// Fills the new PIN twice; the dialog submits when the second is complete.
async function choosePin(page, pin, length) {
  if (length === 8) await page.click('vaultPinLength8');
  await page.type('vaultPinNewInput', pin);
  await page.type('vaultPinConfirmInput', pin);
}

// Set Up Vault on the page: the length, the PIN twice, then the button.
async function setUpVault(page, pin, length) {
  if (length === 8) await page.click('vaultSetupLength8');
  await page.type('vaultSetupPinInput', pin);
  await page.type('vaultSetupConfirmInput', pin);
  await page.click('vaultSetupBtn');
}

module.exports = {
  CATALOGS,
  EXT,
  HTML,
  PAGE_SCRIPTS,
  SECTION,
  SMALL_KDF,
  THINK_MS,
  VAULT_PAGE_SENDER,
  choosePin,
  pinBoxes,
  setUpVault,
  makePage,
  read,
  serviceApi,
  storeApi,
  swContext,
};
