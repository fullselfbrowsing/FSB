'use strict';

/**
 * FSB's Vault page: the #vault section of extension/ui/control_panel.html,
 * driven by extension/ui/vault-page.js through extension/vault/
 * vault-page-client.js, with the masked PIN field from extension/ui/
 * pin-input.js.
 *
 * The page scripts run unchanged in a vm context over a small DOM parsed
 * from the real control_panel.html section (tests/helpers/mini-dom.js),
 * with the real locale module, exact maps and catalogs. Their port calls
 * reach a real vault service (extension/vault/vault-service.js) in the
 * service-worker-shaped context, over the fake IndexedDB and chrome APIs,
 * through a port bridge that copies every message as JSON, as Chrome does.
 * The page's timers and Date.now follow one test clock.
 *
 *   1. Wiring: the page loads pin-input.js once, then the client and the
 *      page, before options.js; every id the page uses is in the section;
 *      background.js loads the vault in one importScripts call, after
 *      secure-config.js, and serves the 'fsb-vault' port; the old
 *      1Password page actions and its storage keys are gone.
 *   2. The states: checking, nothing to set up, the earlier vault waiting,
 *      locked, unlocked, paused (a countdown, then locked again) and
 *      unavailable (Try again, and a reset only when the file cannot be
 *      opened), plus the restore notice and its Got it.
 *   3. The PIN field: one masked numeric input per PIN, digits only, as
 *      long as the PIN, in every place a PIN is typed.
 *   4. First save: Add login and Add card ask for a new PIN (6 or 8
 *      digits, typed twice) and then open the form; the login is saved for
 *      this host only unless Allow on subdomains is ticked; the first login
 *      and the first card turn their switches on with a visible line.
 *   5. The forms: required fields, Luhn and expiry checks, an optional
 *      security code and billing address, a one-time-code key checked by
 *      the vault; edits start with secret fields empty and keep what is
 *      saved; only changed fields are sent.
 *   6. Show: the PIN again (wrong ones counted), the value for 10 s as
 *      text, then gone; never in an attribute, a field or the clipboard.
 *   7. Search, delete, lock, unlock, the wrong-PIN pause, Change PIN, the
 *      idle lock (off by default), Delete vault, Forgot PIN.
 *   8. FSB 0.9.95's vault: its PIN moves the entries in, the old PIN is
 *      kept and the page asks for a longer one, both switches turn on, and
 *      no storage key reaches the page.
 *   9. Secrets: no PIN, password, code, card number or security code is
 *      left in the DOM once a form closes; nothing goes through
 *      runtime.sendMessage; leaving the section clears what is shown.
 *  10. Copy: Spanish renders from the catalog.
 *
 * Run: node tests/vault-options-page.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { createServiceWorkerContext, loadVaultLibs, loadVaultModules } = require('./helpers/vault-sw-context');
const { createFakeChrome, createFakeIndexedDb } = require('./helpers/vault-fakes');
const { createDocument, makeEvent } = require('./helpers/mini-dom');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed += 1;
    console.log('  PASS:', msg);
  } else {
    failed += 1;
    console.error('  FAIL:', msg);
  }
}

// ---- The service side ------------------------------------------------------

const swContext = loadVaultModules(loadVaultLibs(createServiceWorkerContext()));
vm.runInContext(read('extension/config/secure-config.js'), swContext, { filename: 'extension/config/secure-config.js' });
const serviceApi = swContext.FsbVaultService;
const storeApi = swContext.FsbVaultStore;
const SMALL_KDF = Object.freeze({ memKiB: 64, iterations: 2 });
const EXT = 'fsb-vault-page-test';
const ORIGIN = 'chrome-extension://' + EXT;
const VAULT_PAGE_SENDER = { id: EXT, url: ORIGIN + '/ui/control_panel.html#vault', origin: ORIGIN, tab: { id: 9 }, frameId: 0 };

const MIXED = JSON.parse(read('tests/fixtures/legacy-vault/mixed-vault.json'));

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
 * cannot reach).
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
  const service = serviceApi.createVaultService({ store, chrome, kdf: SMALL_KDF, now: () => clock.now, listenForAlarms: false });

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
    storage: { onChanged: { addListener: (fn) => storageListeners.push(fn) } },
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
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext('Date.now = function () { return __clock.now; };', sandbox);
  vm.runInContext(OPTIONS_HELPERS, sandbox, { filename: 'extension/ui/options.js' });
  for (const file of PAGE_SCRIPTS) {
    vm.runInContext(read(file), sandbox, { filename: file });
    if (file === 'extension/utils/copy-exact.js') {
      for (const code of Object.keys(CATALOGS)) sandbox.fsbUiLocale.setCatalog(code, CATALOGS[code]);
      if (opts.locale && opts.locale !== 'en') sandbox.fsbUiLocale.setOverride(opts.locale);
    }
  }
  if (opts.client) sandbox.fsbVaultClient = opts.client;

  async function idle() {
    let quiet = 0;
    for (let i = 0; i < 200000 && quiet < 4; i += 1) {
      await nextTick();
      quiet = bridge.inflight === 0 ? quiet + 1 : 0;
    }
  }

  const el = (id) => document.getElementById(id);
  const page = {
    sandbox,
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
    vaultPage: sandbox.fsbVaultPage,
    async open() {
      sandbox.fsbVaultPage.init();
      await sandbox.fsbVaultPage.open();
      await idle();
    },
    async click(id) {
      const node = typeof id === 'string' ? el(id) : id;
      if (!node) throw new Error('no element ' + id);
      node.click();
      await idle();
      await advance(THINK_MS);
    },
    // Types as a person does: up to maxLength, then an input event.
    async type(id, text) {
      const node = typeof id === 'string' ? el(id) : id;
      if (!node) throw new Error('no element ' + id);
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

// Fills the new PIN twice; the dialog submits when the second is complete.
async function choosePin(page, pin, length) {
  if (length === 8) await page.click('vaultPinLength8');
  await page.type('vaultPinNewInput', pin);
  await page.type('vaultPinConfirmInput', pin);
}

async function addLogin(page, values) {
  await page.type('credModalDomain', values.site || '');
  await page.type('credModalUsername', values.username || '');
  await page.type('credModalPassword', values.password || '');
  if (values.title) await page.type('credModalTitle', values.title);
  if (values.otp) await page.type('credModalOtp', values.otp);
  if (values.notes) await page.type('credModalNotes', values.notes);
  if (values.allowSubdomains) await page.click('credModalAllowSubdomains');
  await page.click('credentialModalSave');
}

async function fillCard(page, values) {
  for (const [field, id] of [['nickname', 'paymentMethodNickname'], ['holder', 'paymentMethodCardholderName'], ['number', 'paymentMethodCardNumber'],
    ['year', 'paymentMethodExpiryYear'], ['cvv', 'paymentMethodCvv'], ['line1', 'paymentMethodAddressLine1']]) {
    if (values[field] !== undefined) await page.type(id, values[field]);
  }
  if (values.month !== undefined) await page.select('paymentMethodExpiryMonth', values.month);
}

function rows(page, listId) {
  return page.el(listId).children;
}

// ---- 1. Wiring --------------------------------------------------------------

function checkWiring() {
  console.log('\n--- wiring ---');
  const scripts = [...HTML.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  check(scripts.filter((src) => src === 'pin-input.js').length === 1, 'control_panel.html loads pin-input.js once');
  const at = (src) => scripts.indexOf(src);
  check(at('pin-input.js') >= 0 && at('pin-input.js') < at('../vault/vault-page-client.js')
      && at('../vault/vault-page-client.js') < at('vault-page.js') && at('vault-page.js') < at('options.js'),
  'the PIN field, the client and the page load in that order, before options.js');

  const pageSource = read('extension/ui/vault-page.js');
  const ids = new Set([...pageSource.matchAll(/\bel\('([A-Za-z0-9]+)'\)/g)].map((m) => m[1]));
  for (const m of pageSource.matchAll(/\bon\('([A-Za-z0-9]+)'/g)) ids.add(m[1]);
  for (const m of pageSource.matchAll(/'(vaultTab[A-Z][a-z]+|vaultPinLength)'/g)) ids.add(m[1]);
  ids.delete('vaultPinLength');
  for (const length of [6, 8]) ids.add('vaultPinLength' + length);
  const document = createDocument(SECTION);
  const missing = [...ids].filter((id) => !document.getElementById(id));
  check(ids.size > 60 && missing.length === 0, `every id the Vault page uses is in the section (${ids.size})${missing.length ? ': ' + missing.join(', ') : ''}`);
  const sectionIds = [...SECTION.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const twice = sectionIds.filter((id, i) => sectionIds.indexOf(id) !== i);
  check(twice.length === 0 && HTML.split('id="vault"').length === 2, 'ids in the section are unique');
  check(!/onepassword|1password|vx-|onePassword/i.test(SECTION), 'nothing in the section names the old 1Password page');
  check(!/type="tel"/.test(SECTION) && !/'pin-digit'|\.pin-digit\b/.test(read('extension/ui/pin-input.js') + read('extension/ui/options.css')),
    'no PIN digit boxes are left');

  const options = read('extension/ui/options.js');
  check(!/VAULT_VIEWS|ONEPASSWORD_|fsbOnePassword|onePassword[A-Z]\w*\(|loadOnePasswordStatus|vx-path/.test(options),
    'options.js holds none of the old 1Password page');
  check(/vaultPage\.open\(\)/.test(options) && /vaultPage\.leave\(\)/.test(options) && /vaultPage\.init\(\)/.test(options),
    'options.js opens, leaves and starts the Vault page');
  const css = read('extension/ui/options.css');
  check(!/\.onepassword-|\.vx-/.test(css), 'options.css has no .onepassword-* or .vx-* rules');
  check(/#vault :is\(\.save-btn, \.test-btn, \.detail-btn, \.pin-length-btn, \.vault-link\) \{ min-height: 44px; \}/.test(css)
      && /\.pin-field \{[^}]*height: 44px;/.test(css), 'controls and the PIN field are at least 44px');
  check(/@media \(prefers-reduced-motion: reduce\) \{\s*\.pin-field, \.pin-length-btn \{ transition: none; \}/.test(css),
    'the PIN field honours reduced motion');

  const background = read('extension/background.js');
  const loads = background.match(/importScripts\(\s*'lib\/xmldom\.min\.js',[\s\S]*?\);/);
  const order = loads ? [...loads[0].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  check(JSON.stringify(order) === JSON.stringify([
    'lib/xmldom.min.js', 'lib/kdbxweb.min.js', 'lib/argon2.min.js', 'vault/site-match.js', 'vault/totp.js',
    'vault/vault-model.js', 'vault/kdbx-engine.js', 'vault/vault-store.js', 'vault/vault-keys.js', 'vault/vault-service.js',
  ]), 'background.js loads the vault libraries and modules in one call, in dependency order');
  check(background.indexOf("importScripts('config/secure-config.js')") >= 0
      && background.indexOf("importScripts('config/secure-config.js')") < background.indexOf("'lib/xmldom.min.js'"),
  'the vault loads after secure-config.js, which reads FSB 0.9.95\'s vault');
  const branch = background.match(/if \(port\.name === 'fsb-vault'\) \{[\s\S]*?\n  \}/);
  check(!!branch && /vault\.servePort\(port\)/.test(branch[0]) && /port\.disconnect\(\)/.test(branch[0]) && !/console\./.test(branch[0]),
    "background.js hands 'fsb-vault' ports to the vault and logs nothing about them");
  check(!/fsbHandleOnePasswordUiAction|fsbImportLegacyVault|FSB_LEGACY_IMPORT_|case 'onePassword(Status|Configure|ListVaults|ListLogins|ListCards|Disconnect)'|case 'legacyVault(Import|Delete)'/.test(background),
    'the old Vault page actions are gone from background.js');
  check(/'fsbOnePasswordLoggedIn', 'fsbOnePasswordAccountName', 'fsbOnePasswordDisconnectPending'/.test(background)
      && /await clearRetiredSignInKeys\(\);/.test(background), 'the 1Password page keys are removed on install and update');
}

// ---- 2-4. States, the PIN field, the first save ------------------------------

async function checkFirstSave() {
  console.log('\n--- checking, nothing to set up, and the first save ---');
  const page = makePage();
  page.vaultPage.init();
  check(page.text('vaultStatusText') === 'Checking vault status...' && page.el('vaultPill').getAttribute('data-state') === 'connecting',
    'before the first answer the page says it is checking');
  await page.vaultPage.open();
  await page.idle();
  check(page.text('vaultPillText') === 'Not set up' && page.text('vaultStatusText') === 'Nothing to set up · the first save asks for a PIN',
    'with no vault: Not set up, and nothing to set up');
  check(page.visible('vaultEmptyState') && !page.visible('vaultLockedState') && !page.visible('vaultUnlockedState')
      && !page.visible('vaultItemsGroup') && !page.visible('legacyVaultPanel'), 'only Add login and Add card show');

  for (const id of ['vaultUnlockPinInput', 'legacyVaultPinInput', 'vaultPinCurrentInput', 'vaultPinNewInput', 'vaultPinConfirmInput']) {
    const input = page.el(id);
    const container = input && input.parentNode && input.parentNode.parentNode;
    check(!!input && input.type === 'password' && input.inputMode === 'numeric' && input.autocomplete === 'off'
        && input.className === 'pin-field' && container.querySelectorAll('input').length === 1,
    `${id}: one masked numeric field`);
  }

  await page.click('vaultEmptyAddLoginBtn');
  check(page.visible('vaultPinModal') && page.text('vaultPinModalTitle') === 'Choose a PIN'
      && page.visible('vaultPinNewGroup') && page.visible('vaultPinConfirmGroup') && page.visible('vaultPinLengthGroup')
      && !page.visible('vaultPinCurrentGroup') && page.visible('vaultPinWarning') && page.text('vaultPinSubmit') === 'Create vault',
  'Add login first asks to choose a PIN');
  check(page.document.activeElement === page.el('vaultPinNewInput'), 'the new PIN field has focus');
  check(page.el('vaultPinNewInput').maxLength === 6 && page.el('vaultPinLength6').getAttribute('aria-pressed') === 'true',
    'six digits by default');
  await page.type('vaultPinNewInput', '12ab3');
  check(page.el('vaultPinNewInput').value === '123', 'the PIN field keeps digits only');
  await page.click('vaultPinSubmit');
  check(page.text('vaultPinError') === 'Enter all 6 digits' && page.visible('vaultPinError'), 'a short PIN is refused');
  await page.type('vaultPinNewInput', '135790');
  await page.type('vaultPinConfirmInput', '135791');
  check(page.text('vaultPinError') === 'PINs do not match' && page.el('vaultPinConfirmInput').value === '',
    'PINs that differ are refused and the second is cleared');
  await page.click('vaultPinLength8');
  check(page.el('vaultPinNewInput').maxLength === 8 && page.el('vaultPinConfirmInput').maxLength === 8
      && page.el('vaultPinLength8').getAttribute('aria-pressed') === 'true', 'eight digits can be chosen');
  await page.click('vaultPinLength6');
  const before = page.portLog.length;
  await choosePin(page, '135790');
  check(page.portLog.slice(before).some((entry) => entry.from === 'page' && entry.message.op === 'setup' && entry.message.args.pin === '135790'),
    'the PIN goes to the vault over the port');
  check(!page.visible('vaultPinModal') && page.lastToast() === 'Vault created', 'the vault is made');
  check(['vaultPinNewInput', 'vaultPinConfirmInput', 'vaultPinCurrentInput'].every((id) => page.el(id).value === ''), 'the PIN fields are cleared');
  check(page.visible('credentialModal') && page.text('credentialModalTitle') === 'Add login'
      && page.el('credModalAllowSubdomains').checked === false && !page.visible('credModalPasswordKeep'),
  'then the login form opens, Allow on subdomains unticked');
  check((await page.service.status()).pinLength === 6, 'a six-digit PIN');

  await page.type('credModalDomain', 'example.com');
  await page.click('credentialModalSave');
  check(page.text('credModalError') === 'Enter a password' && page.visible('credentialModal'), 'a login needs a password');
  await page.type('credModalOtp', 'not a key!');
  await page.type('credModalUsername', 'ann@example.com');
  await page.type('credModalPassword', 'pw-first-login');
  await page.click('credentialModalSave');
  check(page.text('credModalError') === 'That one-time code key is not valid', 'a bad one-time-code key is refused by the vault');
  check(page.el('credModalPassword').value === '', 'a refused save clears the password field');
  await page.type('credModalPassword', 'pw-first-login');
  await page.type('credModalOtp', 'JBSW Y3DP EHPK 3PXP');
  await page.type('credModalTitle', 'Example <b>"site"</b>');
  await page.click('credentialModalSave');
  check(!page.visible('credentialModal') && page.lastToast() === 'Credential saved', 'the login is saved');
  check(page.el('enableLogin').checked === true && page.visible('enableLoginAutoOn')
      && page.text('enableLoginAutoOn') === 'Auto-Login is on. FSB signs in with the logins you save.',
  'the first login turns Enable Auto-Login on and says so');
  check(page.chrome.storage.local.data.get('enableLogin') === true, 'the vault wrote the setting');
  check(page.text('vaultPillText') === 'Unlocked' && page.visible('vaultUnlockedState') && page.visible('vaultItemsGroup'),
    'the page is unlocked');
  const loginRows = rows(page, 'credentialsList');
  check(loginRows.length === 1 && loginRows[0].querySelector('.credential-card-domain').textContent === 'Example <b>"site"</b>'
      && loginRows[0].querySelector('.credential-card-username').textContent === 'ann@example.com'
      && loginRows[0].querySelector('.credential-card-domain').children.length === 0,
  'the row shows the title as text and the username');
  check(loginRows[0].textContent.includes('Exact domain') && loginRows[0].textContent.includes('One-time code'),
    'the row says it fills this host only and has a one-time code');
  const listed = JSON.parse(JSON.stringify(await page.service.listLogins({ forVaultPage: true }))).logins;
  check(listed.length === 1 && listed[0].exactOnly === true && listed[0].hasOneTimeCode === true, 'the vault saved it for this host only');
  check(page.text('vaultLoginCount') === '1', 'the Logins tab counts it');
  check(page.visible('vaultBackupNudge') && page.text('vaultBackupLine') === 'No backup yet', 'a new vault suggests a backup');
  check(page.el('vaultIdleLock').value === '0', 'the idle lock is off by default');
  check(!page.holds('pw-first-login') && !page.holds('135790') && !page.holds('JBSWY3DPEHPK3PXP') && !page.holds('JBSW Y3DP'),
    'no PIN, password or key is left in the DOM');
  check(page.sentMessages.length === 0, 'nothing went through runtime.sendMessage');
  return page;
}

async function checkCards(page) {
  console.log('\n--- cards ---');
  await page.click('vaultTabCards');
  check(page.visible('paymentMethodsEmpty') && page.text('paymentMethodsEmpty').includes('No saved cards yet'), 'no cards yet');
  await page.click('vaultAddCardBtn');
  check(page.visible('paymentMethodModal') && page.text('paymentMethodModalTitle') === 'Add card', 'Add card opens the card form');
  await fillCard(page, { number: '4242 4242 4242 4241', month: '12', year: '2030', holder: 'Ann Example' });
  check(page.text('paymentMethodCardBrand') === 'Visa', 'the brand shows as the number is typed');
  await page.click('paymentMethodModalSave');
  check(page.text('paymentMethodModalError') === 'Invalid card number', 'a number that fails the Luhn check is refused');
  await page.type('paymentMethodCardNumber', '4242 4242 4242 4242');
  await page.type('paymentMethodExpiryYear', '2025');
  await page.click('paymentMethodModalSave');
  check(page.text('paymentMethodModalError') === 'Card is expired or expiry is invalid', 'a past expiry is refused');
  await page.type('paymentMethodExpiryYear', '2030');
  await page.type('paymentMethodCardholderName', '');
  await page.click('paymentMethodModalSave');
  check(page.text('paymentMethodModalError') === 'Enter the card number, expiry and cardholder name', 'a card needs its holder');
  await page.type('paymentMethodCardholderName', 'Ann Example');
  await page.type('paymentMethodCvv', '12');
  await page.click('paymentMethodModalSave');
  check(page.text('paymentMethodModalError') === 'The security code must be 3 or 4 digits', 'a short security code is refused');
  await page.type('paymentMethodCvv', '');
  check(page.el('paymentMethodNumberKept').hidden === true, 'a new card has no saved number line');
  await page.click('paymentMethodModalSave');
  check(!page.visible('paymentMethodModal') && page.lastToast() === 'Payment method saved',
    'a card saves with no security code and no billing address');
  check(page.el('enableSavedPayments').checked === true && page.visible('enableSavedPaymentsAutoOn')
      && page.text('enableSavedPaymentsAutoOn') === 'Saved cards are on. FSB asks you before each fill.',
  'the first card turns Enable Saved Payment Methods on and says so');
  const cardRows = rows(page, 'paymentMethodsList');
  check(cardRows.length === 1 && cardRows[0].textContent.includes('•••• 4242') && cardRows[0].textContent.includes('12/30')
      && cardRows[0].textContent.includes('Visa') && cardRows[0].textContent.includes('Ann Example'),
  'the card row shows brand, last four, expiry and holder');
  check(!page.holds('4242424242424242') && !page.holds('4242 4242 4242 4242'), 'the card number is not in the DOM');

  console.log('\n--- editing a card ---');
  const id = cardRows[0].dataset.id;
  await page.click(cardRows[0].querySelectorAll('button')[1]);
  check(page.text('paymentMethodModalTitle') === 'Edit card' && page.el('paymentMethodCardNumber').value === ''
      && page.el('paymentMethodCvv').value === '' && page.el('paymentMethodCardholderName').value === 'Ann Example'
      && page.el('paymentMethodExpiryMonth').value === '12' && page.el('paymentMethodExpiryYear').value === '2030',
  'the edit form starts with the number and security code empty');
  check(page.visible('paymentMethodNumberKept') && page.text('paymentMethodNumberKept') === 'Saved number ends in 4242. Leave blank to keep it.',
    'it names the saved number by its last four');
  const sentBefore = page.portLog.length;
  await page.type('paymentMethodNickname', 'Work card');
  await page.type('paymentMethodCvv', '737');
  await page.click('paymentMethodModalSave');
  const update = page.portLog.slice(sentBefore).find((entry) => entry.from === 'page' && entry.message.op === 'updateCard');
  check(!!update && JSON.stringify(Object.keys(update.message.args.card).sort()) === JSON.stringify(['cvv', 'expectedModified', 'nickname']),
    'only the changed fields are sent');
  const details = JSON.parse(JSON.stringify(await page.service.resolveCard(id))).details;
  check(details.cardNumber === '4242424242424242' && details.cvv === '737' && page.lastToast() === 'Payment method updated',
    'the saved number is kept and the security code is added');
  return page;
}

async function checkEditAndReveal(page) {
  console.log('\n--- editing a login ---');
  await page.click('vaultTabLogins');
  const row = rows(page, 'credentialsList')[0];
  const buttons = row.querySelectorAll('button');
  await page.click(buttons[1]);
  check(page.text('credentialModalTitle') === 'Edit login' && page.el('credModalDomain').value === 'https://example.com'
      && page.el('credModalUsername').value === 'ann@example.com' && page.el('credModalPassword').value === ''
      && page.el('credModalOtp').value === '', 'the edit form shows the saved values, with the password and key empty');
  check(page.visible('credModalPasswordKeep') && page.visible('credModalOtpKeep') && page.visible('credModalOtpRemoveRow'),
    'it says empty fields keep the saved password and key');
  const sentBefore = page.portLog.length;
  await page.type('credModalUsername', 'ann.b@example.com');
  await page.click('credentialModalSave');
  const update = page.portLog.slice(sentBefore).find((entry) => entry.from === 'page' && entry.message.op === 'updateLogin');
  check(!!update && JSON.stringify(Object.keys(update.message.args.login).sort()) === JSON.stringify(['expectedModified', 'username']),
    'only the username is sent');
  const login = JSON.parse(JSON.stringify(await page.service.resolveLogin('https://example.com/login'))).login;
  check(login.username === 'ann.b@example.com' && login.password === 'pw-first-login' && /^\d{6}$/.test(login.oneTimeCode || ''),
    'the password and one-time-code key are kept');

  console.log('\n--- showing a password needs the PIN again ---');
  const showButton = rows(page, 'credentialsList')[0].querySelectorAll('button')[0];
  await page.click(showButton);
  check(page.visible('vaultPinModal') && page.text('vaultPinModalTitle') === 'Enter your PIN to show it'
      && page.visible('vaultPinCurrentGroup') && !page.visible('vaultPinNewGroup') && !page.visible('vaultPinLengthGroup')
      && page.text('vaultPinSubmit') === 'Show', 'Show asks for the PIN');
  await page.type('vaultPinCurrentInput', '000000');
  await page.click('vaultPinSubmit');
  check(page.text('vaultPinError') === 'Wrong PIN · 4 tries left' && !page.holds('pw-first-login'),
    'a wrong PIN shows nothing and counts the try');
  await page.type('vaultPinCurrentInput', '135790');
  await page.click('vaultPinSubmit');
  const slot = rows(page, 'credentialsList')[0].querySelector('.vault-secret');
  check(!page.visible('vaultPinModal') && slot.textContent === 'pw-first-login' && slot.hidden === false,
    'the right PIN shows the password');
  check(![...slot.attributes.values()].some((value) => value.includes('pw-first-login'))
      && page.domStrings().filter((value) => value.includes('pw-first-login')).length === 1,
  'only as text, in one place');
  await page.advance(9000);
  check(slot.textContent === 'pw-first-login', 'it stays for a while');
  await page.advance(1500);
  check(slot.textContent === '' && slot.hidden === true && !page.holds('pw-first-login'), 'and is gone after 10 seconds');
  check((await page.service.status()).attemptsLeft === 5, 'the right PIN reset the count');

  await page.click('vaultTabCards');
  await page.click(rows(page, 'paymentMethodsList')[0].querySelectorAll('button')[0]);
  await page.type('vaultPinCurrentInput', '135790');
  await page.click('vaultPinSubmit');
  check(rows(page, 'paymentMethodsList')[0].querySelector('.vault-secret').textContent === '4242424242424242', 'the card number can be shown too');
  page.vaultPage.leave();
  check(!page.holds('4242424242424242'), 'leaving the section hides it at once');
  await page.click('vaultTabLogins');
  return page;
}

async function checkSearchDeleteLock(page) {
  console.log('\n--- search and delete ---');
  await page.click('vaultAddLoginBtn');
  await addLogin(page, { site: 'shop.example.org', username: 'bo', password: 'pw-shop', allowSubdomains: true });
  check(rows(page, 'credentialsList').length === 2 && page.el('enableLoginAutoOn').hidden === false, 'a second login is saved');
  const shop = JSON.parse(JSON.stringify(await page.service.listLogins({ forVaultPage: true }))).logins.find((l) => l.username === 'bo');
  check(shop && shop.exactOnly === false, 'Allow on subdomains saves it for subdomains too');
  await page.type('credentialSearch', 'SHOP');
  const visibleRows = rows(page, 'credentialsList').filter((row) => !row.hidden);
  check(visibleRows.length === 1 && visibleRows[0].textContent.includes('bo'), 'search filters by site, title and username');
  await page.type('credentialSearch', 'nothing like it');
  check(page.visible('vaultSearchEmpty'), 'a search with no match says so');
  await page.type('credentialSearch', '');
  const shopRow = rows(page, 'credentialsList').find((row) => row.textContent.includes('bo'));
  await page.click(shopRow.querySelectorAll('button')[2]);
  check(page.visible('vaultConfirmModal') && page.text('vaultConfirmBody').includes('shop.example.org')
      && page.document.activeElement === page.el('vaultConfirmCancel'), 'Delete asks first, with Cancel focused');
  await page.click('vaultConfirmOk');
  check(!page.visible('vaultConfirmModal') && page.lastToast() === 'Credential deleted' && rows(page, 'credentialsList').length === 1,
    'the login is deleted');
  check(page.document.activeElement !== null, 'focus returns after the dialog');

  console.log('\n--- idle lock ---');
  await page.select('vaultIdleLock', '15');
  check((await page.service.status()).idleLockMinutes === 15, 'the idle lock can be set');
  await page.select('vaultIdleLock', '0');

  console.log('\n--- lock, unlock and the wrong-PIN pause ---');
  await page.click('vaultLockBtn');
  check(page.text('vaultPillText') === 'Locked' && page.text('vaultStatusText') === 'Vault is locked.' && page.visible('vaultLockedState')
      && !page.visible('vaultItemsGroup') && rows(page, 'credentialsList').length === 0, 'Lock locks the vault and clears the list');
  check(page.el('vaultUnlockPinInput').maxLength === 6 && page.visible('vaultForgotPinBtn'), 'a six-digit field and Forgot PIN');
  for (let i = 0; i < 5; i += 1) {
    await page.type('vaultUnlockPinInput', '111111');
    if (page.el('vaultUnlockPinInput').value) await page.click('vaultUnlockBtn');
  }
  check(page.text('vaultPillText') === 'Paused' && /^Too many tries · wait (29|30) s$/.test(page.text('vaultStatusText'))
      && page.el('vaultUnlockPinInput').disabled && page.el('vaultUnlockBtn').disabled, 'five wrong PINs pause unlocking with a countdown');
  await page.advance(10000);
  check(/^Too many tries · wait (19|20) s$/.test(page.text('vaultStatusText')), 'the countdown runs');
  await page.advance(21000);
  check(page.text('vaultPillText') === 'Locked' && !page.el('vaultUnlockPinInput').disabled, 'then unlocking is open again');
  await page.type('vaultUnlockPinInput', '135790');
  check(page.text('vaultPillText') === 'Unlocked' && rows(page, 'credentialsList').length === 1, 'the full PIN unlocks on its own');
  check(page.el('vaultUnlockPinInput').value === '', 'the PIN field is cleared');

  console.log('\n--- Change PIN ---');
  await page.click('vaultChangePinBtn');
  check(page.text('vaultPinModalTitle') === 'Change PIN' && page.visible('vaultPinCurrentGroup') && page.visible('vaultPinNewGroup')
      && page.text('vaultPinCurrentLabel') === 'Current PIN' && page.text('vaultPinNewLabel') === 'New PIN', 'Change PIN asks for both');
  await page.type('vaultPinCurrentInput', '999999');
  await choosePin(page, '24681357', 8);
  check(page.text('vaultPinError') === 'Wrong PIN · 4 tries left', 'a wrong current PIN is refused');
  await page.type('vaultPinCurrentInput', '135790');
  await choosePin(page, '24681357', 8);
  check(!page.visible('vaultPinModal') && page.lastToast() === 'PIN changed' && (await page.service.status()).pinLength === 8,
    'the PIN changes to eight digits');
  await page.click('vaultLockBtn');
  check(page.el('vaultUnlockPinInput').maxLength === 8, 'the unlock field follows the new length');
  await page.type('vaultUnlockPinInput', '24681357');
  check(page.text('vaultPillText') === 'Unlocked', 'the new PIN unlocks');

  console.log('\n--- Delete vault and Forgot PIN ---');
  await page.click('vaultDeleteBtn');
  check(page.text('vaultConfirmTitle') === 'Delete vault'
      && page.text('vaultConfirmBody') === 'Delete your vault? 1 logins and 1 cards will be deleted from this browser. Export a .kdbx file first if you want to keep them.',
  'Delete vault names what goes');
  await page.click('vaultConfirmCancel');
  check(!page.visible('vaultConfirmModal') && page.text('vaultPillText') === 'Unlocked', 'Cancel keeps it');
  await page.click('vaultLockBtn');
  await page.click('vaultForgotPinBtn');
  check(page.text('vaultConfirmTitle') === 'Reset your vault?' && page.text('vaultConfirmBody').startsWith("FSB can't recover a forgotten PIN.")
      && page.text('vaultConfirmOk') === 'Delete everything and reset', 'Forgot PIN offers a reset, and says what it deletes');
  await page.click('vaultConfirmOk');
  check(page.lastToast() === 'Vault reset' && page.text('vaultPillText') === 'Not set up' && page.visible('vaultEmptyState'),
    'the reset leaves nothing to set up');
  check(page.sentMessages.length === 0 && !page.holds('24681357') && !page.holds('135790'), 'no PIN left anywhere on the page');
}

// ---- 8. FSB 0.9.95's vault ------------------------------------------------------

async function checkLegacy() {
  console.log("\n--- FSB 0.9.95's vault ---");
  const page = makePage({ fixture: MIXED });
  await page.open();
  const legacy = JSON.parse(JSON.stringify(await page.service.status())).legacy;
  check(page.text('vaultStatusText') === 'Your old FSB vault is waiting' && page.visible('legacyVaultPanel') && !page.visible('vaultEmptyState'),
    'the earlier vault waits');
  check(page.text('legacyVaultSummaryText') === `Your old FSB vault holds ${legacy.logins} logins and ${legacy.cards} cards. Enter its PIN to move them into the new vault. The PIN stays the same.`
      && page.visible('legacyVaultPinGroup') && page.el('legacyVaultPinInput').maxLength === 4, 'its PIN field has its four digits');
  await page.type('legacyVaultPinInput', '0000');
  await page.click('legacyVaultMoveBtn');
  check(page.text('legacyVaultError') === 'Wrong PIN · 4 tries left', 'a wrong PIN is refused');
  await page.type('legacyVaultPinInput', MIXED.secret);
  await page.click('legacyVaultMoveBtn');
  const status = JSON.parse(JSON.stringify(await page.service.status()));
  check(status.state === 'unlocked' && status.pinLength === 4 && page.text('vaultPillText') === 'Unlocked', 'the old PIN unlocks the new vault');
  check(page.visible('legacyVaultDoneRow') && /^(Moved \d+ logins and \d+ cards\. The old vault is erased\.|Moved \d+ items\. \d+ could not be read and stay in the old vault\.)$/.test(page.text('legacyVaultSummaryText')),
    'the panel says what moved');
  check(page.visible('vaultPinNudge') && page.text('vaultPinNudgeText') === 'Your PIN has 4 digits, which is easy to guess. Choose a longer one.',
    'a four-digit PIN gets the nudge to choose a longer one');
  check(page.el('enableLogin').checked && page.el('enableSavedPayments').checked && page.visible('enableLoginAutoOn') && page.visible('enableSavedPaymentsAutoOn'),
    'converted logins and cards turn both switches on');
  check(page.visible('vaultBackupNudge'), 'and the page suggests a backup');
  check(!page.domStrings().some((value) => /\b(cred_|payment_method_)/.test(value)), 'no storage key reaches the page');
  const secrets = MIXED.expected.logins.map((login) => login.password).concat(MIXED.expected.cards.map((card) => card.cardNumber));
  // Short values (security codes, the PIN) also occur in placeholders such
  // as 1234 5678 9012 3456, so for them no text or field may equal them.
  const short = MIXED.expected.cards.map((card) => card.cvv).concat([MIXED.secret]);
  check(secrets.every((secret) => !page.holds(secret)) && !page.domStrings().some((value) => short.includes(value.trim())),
    'no converted secret or PIN is in the DOM');
  await page.click('legacyVaultDoneBtn');
  check(!page.visible('legacyVaultDoneRow'), 'Done closes the report');
  await page.click('vaultPinNudgeBtn');
  check(page.text('vaultPinModalTitle') === 'Change PIN' && page.el('vaultPinCurrentInput').maxLength === 4, 'the nudge opens Change PIN');
  await page.type('vaultPinCurrentInput', MIXED.secret);
  await choosePin(page, '975310');
  check(page.lastToast() === 'PIN changed' && !page.visible('vaultPinNudge'), 'a longer PIN ends the nudge');
}

async function checkKeptSixDigitPin() {
  console.log('\n--- a six-digit PIN kept from the earlier vault ---');
  const storage = JSON.parse(read('tests/fixtures/legacy-vault/storage.json'));
  const page = makePage({ local: storage.pinVault, extensionId: 'test-extension-id' });
  await page.open();
  const status = JSON.parse(JSON.stringify(await page.service.status()));
  if (status.state !== 'legacy' || !status.legacy || status.legacy.pinLength !== 6) {
    check(false, 'storage.json holds a six-digit earlier vault');
    return;
  }
  await page.type('legacyVaultPinInput', storage.pin);
  await page.click('legacyVaultMoveBtn');
  check(page.text('vaultPillText') === 'Unlocked'
      && page.text('vaultPinNudgeText') === 'Your PIN came from your old FSB vault, which may have left copies on this device. Choose a new one.',
  'a kept six-digit PIN gets the nudge to choose a new one');
}

// ---- Other states, through a stand-in client ------------------------------------

function standInClient(replies) {
  const calls = [];
  const call = (op, args) => {
    calls.push({ op, args: args || {} });
    const reply = typeof replies[op] === 'function' ? replies[op](args || {}) : replies[op];
    return Promise.resolve(JSON.parse(JSON.stringify(reply || { ok: false, errorCode: 'vault_unavailable' })));
  };
  const client = { calls, call, onChange() {} };
  for (const op of ['status', 'lock', 'reset', 'acknowledgeRestore', 'listLogins', 'listCards', 'legacySummary']) client[op] = () => call(op);
  client.unlock = (pin) => call('unlock', { pin });
  client.setIdleLock = (minutes) => call('setIdleLock', { minutes });
  return client;
}

async function checkOtherStates() {
  console.log('\n--- unavailable, a file that will not open, and the restore notice ---');
  {
    const client = standInClient({ status: { ok: false, errorCode: 'vault_unavailable' } });
    const page = makePage({ client });
    await page.open();
    check(page.text('vaultPillText') === 'Unavailable' && page.text('vaultStatusText') === 'Unable to reach vault service'
        && page.visible('vaultUnavailableState') && !page.visible('vaultResetBrokenBtn'), 'a worker that does not answer: Try again');
    client.status = () => Promise.resolve({ ok: true, state: 'none' });
    await page.click('vaultRetryBtn');
    check(page.text('vaultPillText') === 'Not set up', 'Try again reads the state again');
  }
  {
    const client = standInClient({ status: { ok: true, state: 'unavailable', storageError: { code: 'vault_storage_error', reason: 'corrupt', recoverable: false } } });
    const page = makePage({ client });
    await page.open();
    check(page.text('vaultStatusText') === "FSB can't open the vault on this device." && page.visible('vaultResetBrokenBtn'),
      'a vault file that cannot be opened offers a reset');
  }
  {
    const savedAt = Date.UTC(2026, 10, 29, 18, 30, 0);
    const client = standInClient({
      status: { ok: true, state: 'unlocked', pinLength: 6, counts: { logins: 0, cards: 0 }, storageError: { code: 'vault_storage_error', recoverable: true, restoredAt: savedAt } },
      listLogins: { ok: true, logins: [] },
      listCards: { ok: true, cards: [] },
      acknowledgeRestore: { ok: true },
    });
    const page = makePage({ client });
    await page.open();
    check(page.visible('vaultRestoreNotice') && page.text('vaultRestoreText').startsWith('FSB restored the copy of your vault saved on ')
        && page.text('vaultRestoreText').endsWith('. Changes made after it were lost.'), 'a restored copy is announced, with its date');
    client.status = () => Promise.resolve({ ok: true, state: 'unlocked', pinLength: 6, counts: { logins: 0, cards: 0 } });
    await page.click('vaultRestoreAckBtn');
    check(client.calls.some((entry) => entry.op === 'acknowledgeRestore') && !page.visible('vaultRestoreNotice'), 'Got it acknowledges it');
  }
  {
    const client = standInClient({ status: { ok: true, state: 'blocked', pinLength: 6, retryAfterMs: 61000 } });
    const page = makePage({ client });
    await page.open();
    check(page.text('vaultPillText') === 'Paused' && page.text('vaultStatusText') === 'Too many tries · wait 61 s'
        && page.el('vaultUnlockPinInput').disabled, 'a paused vault counts down');
  }
}

// ---- 9-10. Switches from elsewhere, Spanish ----------------------------------------

async function checkSwitchesAndSpanish() {
  console.log('\n--- a switch turned on elsewhere, and Spanish ---');
  const page = makePage({ locale: 'es' });
  await page.open();
  check(page.text('vaultPillText') === 'Sin configurar'
      && page.text('vaultStatusText') === 'No hay nada que configurar · al guardar por primera vez se pide un PIN', 'the states render in Spanish');
  await page.click('vaultEmptyAddCardBtn');
  check(page.text('vaultPinModalTitle') === 'Elige un PIN' && page.text('vaultPinSubmit') === 'Crear bóveda', 'the PIN dialog renders in Spanish');
  await page.key(page.document.body, 'Escape');
  check(!page.visible('vaultPinModal'), 'Escape closes a dialog');
  page.storageListeners.forEach((fn) => fn({ enableLogin: { oldValue: false, newValue: true } }, 'local'));
  check(page.el('enableLogin').checked === true, 'the Auto-Login switch follows a change made elsewhere');
}

(async () => {
  checkWiring();
  const page = await checkFirstSave();
  await checkCards(page);
  await checkEditAndReveal(page);
  await checkSearchDeleteLock(page);
  await checkLegacy();
  await checkKeptSixDigitPin();
  await checkOtherStates();
  await checkSwitchesAndSpanish();
  console.log(`\nvault-options-page: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
