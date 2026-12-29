'use strict';

/**
 * A service worker for fill tests: the real vault service
 * (extension/vault/vault-service.js, over the fake IndexedDB and chrome
 * APIs with a cheap Argon2) and the real fill layer
 * (extension/vault/vault-fill.js) in one service-worker-shaped context
 * (tests/helpers/vault-sw-context.js), with a fake tab, content script,
 * status pill, sheet frame and Control Panel around them. Timers and the
 * vault's clock follow one test clock.
 *
 * makeHarness(options) returns the harness; see its comment. Used by
 * tests/vault-fill.test.js, tests/vault-credential-sheet.test.js and
 * tests/vault-read-guard.test.js.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { createServiceWorkerContext, loadVaultLibs, loadVaultModules } = require('./vault-sw-context');
const { createFakeChrome, createFakeIndexedDb } = require('./vault-fakes');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const swContext = loadVaultModules(loadVaultLibs(createServiceWorkerContext()));
vm.runInContext(read('extension/config/secure-config.js'), swContext, { filename: 'extension/config/secure-config.js' });

const SMALL_KDF = Object.freeze({ memKiB: 64, iterations: 2 });
const EXT = 'fsb-vault-fill-test';
const PIN = '246810';
const TAB = 41;

const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function nextTick() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function drain(rounds) {
  for (let i = 0; i < rounds; i += 1) await nextTick();
}

// Vault calls the fill layer has made that have not answered yet (a call
// waiting on hold() is not counted until it is released). The vault's
// WebCrypto and Argon2 work finishes on other threads, so a fixed number
// of ticks is not enough on a busy machine.
let inflight = 0;

/**
 * Waits until the fill layer has nothing more to do on its own: no vault
 * call is under way and the queues are empty.
 */
async function idle() {
  for (let i = 0; i < 5000; i += 1) {
    await drain(20);
    if (inflight === 0) {
      await drain(20);
      if (inflight === 0) return;
    } else {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  }
  throw new Error('the vault did not settle');
}

/**
 * options:
 *   tabUrl        the tab's URL (default https://example.com/login);
 *   local         chrome.storage.local to start with;
 *   fixture       FSB 0.9.95 storage to seed (tests/fixtures/legacy-vault);
 *   sheetShown    whether the pill can show the sheet (default true);
 *   panel         'open' (an older server's card fill shows its prompt in the
 *                 Control Panel, which waits for approve() or decline(); the
 *                 default), or 'fails' (the Control Panel does not open);
 *   fillReply(params, tool)  the content script's answer to a fill;
 *   scanReply(params)  its answer to scanLoginFields, the read fill_credential
 *                 makes first (content/login-fields.js). The default answers
 *                 { success: false }: the page could not say, and the fill
 *                 goes on as it did before scans. Scans are kept in scans,
 *                 never in fills;
 *   paymentScanReply(params)  the card-number boxes' lengths, if split;
 *   secretRegistry  stands in for self.fsbSecretRegistry
 *                 (vault/secret-registry.js) in the vault and the fill layer;
 *   stepTimeoutMs, paymentTimeoutMs, busyGraceMs  the fill layer's limits.
 */
function makeHarness(options) {
  const opts = options || {};
  const clock = { now: Date.UTC(2026, 10, 30, 9, 0, 0) };
  const fixture = opts.fixture || null;
  const chrome = createFakeChrome({
    local: Object.assign({}, fixture ? fixture.local : {}, opts.local || {}),
    session: Object.assign({}, fixture ? fixture.session : {}),
  });
  chrome.runtime.id = fixture ? fixture.extensionId : EXT;
  const storageListeners = [];
  chrome.storage.onChanged = { addListener(listener) { storageListeners.push(listener); } };
  async function setPayments(enabled) {
    const { enableSavedPayments: oldValue } = await chrome.storage.local.get('enableSavedPayments');
    await chrome.storage.local.set({ enableSavedPayments: enabled });
    for (const listener of storageListeners) listener({ enableSavedPayments: { oldValue, newValue: enabled } }, 'local');
  }
  const origin = 'chrome-extension://' + chrome.runtime.id;
  chrome.runtime.getURL = (rel) => origin + '/' + String(rel).replace(/^\//, '');

  // ---- timers on the test clock ----
  const timers = new Map();
  let timerId = 0;
  const setTimer = (fn, ms) => {
    timerId += 1;
    timers.set(timerId, { fn, due: clock.now + Math.max(0, Number(ms) || 0) });
    return timerId;
  };
  const clearTimer = (id) => { timers.delete(id); };
  async function advance(ms) {
    const target = clock.now + ms;
    for (;;) {
      let next = null;
      for (const [id, timer] of timers) if (timer.due <= target && (!next || timer.due < next[1].due)) next = [id, timer];
      if (!next) break;
      timers.delete(next[0]);
      clock.now = Math.max(clock.now, next[1].due);
      next[1].fn();
      await idle();
    }
    clock.now = target;
    await idle();
  }

  // ---- the tab ----
  // gateNext: a promise the next chrome.tabs.get waits for.
  const tab = { url: opts.tabUrl || 'https://example.com/login', gets: 0, onGet: null, gateNext: null };
  const opened = [];
  chrome.tabs = {
    async get(tabId) {
      tab.gets += 1;
      if (tab.gateNext) {
        const gate = tab.gateNext;
        tab.gateNext = null;
        await gate;
      }
      if (typeof tab.onGet === 'function') tab.onGet(tab.gets);
      if (tabId !== TAB) throw new Error('No tab with id: ' + tabId);
      return { id: tabId, url: tab.url };
    },
    async create(info) {
      opened.push(plain(info));
      return { id: 99 };
    },
  };

  // ---- the Control Panel, which approves an older server's card fill ----
  const PANEL_TAB = 77;
  const VAULT_PAGE = { id: chrome.runtime.id, url: origin + '/ui/control_panel.html', origin, tab: { id: PANEL_TAB }, frameId: 0 };
  const prompts = [];
  let panelPort = null;
  // A page connects its 'fsb-card-approval' port, as Chrome delivers it.
  function connectPanel(sender) {
    const listeners = [];
    const gone = [];
    const port = {
      name: 'fsb-card-approval', sender: sender || VAULT_PAGE, closed: false,
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onDisconnect: { addListener: (fn) => gone.push(fn) },
      postMessage: (message) => prompts.push(plain(message)),
      disconnect() { port.closed = true; },
      answer: (message) => listeners.slice().forEach((fn) => fn(plain(message))),
      leave: () => gone.slice().forEach((fn) => fn()),
    };
    fill.servePaymentApprovalPort(port);
    return port;
  }
  const baseSend = chrome.runtime.sendMessage.bind(chrome.runtime);
  chrome.runtime.sendMessage = (message) => {
    if (message && message.action === 'fsbCardApprovalReady') {
      panelPort = connectPanel();
      return Promise.resolve();
    }
    return baseSend(message);
  };
  swContext.FsbPlatform = {
    async openControlPanel() {
      if (opts.panel === 'fails') throw new Error('No window');
      return { id: PANEL_TAB };
    },
  };
  // Fill card counts from 700 ms on; the buttons echo the prompt they are on.
  async function approve(message) {
    await advance(700);
    panelPort.answer(Object.assign({ requestId: prompts[prompts.length - 1].requestId, approved: true }, message || {}));
    await idle();
  }
  async function decline() {
    panelPort.answer({ requestId: prompts[prompts.length - 1].requestId, approved: false });
    await idle();
  }

  // ---- the vault ----
  swContext.chrome = chrome;
  const idb = createFakeIndexedDb();
  const storeApi = swContext.FsbVaultStore;
  const store = storeApi.createStore(storeApi.createIndexedDbBackend({ indexedDB: idb }));
  const service = swContext.FsbVaultService.createVaultService({
    store, chrome, kdf: SMALL_KDF, now: () => clock.now, listenForAlarms: false, secretRegistry: opts.secretRegistry,
  });
  // What the fill layer asks the vault, in order; hold(method) makes the
  // next such call wait until the returned release() runs.
  const vaultCalls = [];
  const holds = new Map();
  const vault = {};
  for (const name of Object.keys(service)) {
    vault[name] = async (...args) => {
      vaultCalls.push(name);
      const gate = holds.get(name);
      if (gate) {
        holds.delete(name);
        await gate;
      }
      inflight += 1;
      try {
        return await service[name](...args);
      } finally {
        inflight -= 1;
      }
    };
  }
  function hold(method) {
    let release;
    holds.set(method, new Promise((resolve) => { release = resolve; }));
    return () => release();
  }
  const fill = swContext.FsbVaultFill.createVaultFill({
    vault,
    chrome,
    setTimeout: setTimer,
    clearTimeout: clearTimer,
    now: () => clock.now,
    stepTimeoutMs: opts.stepTimeoutMs,
    paymentTimeoutMs: opts.paymentTimeoutMs,
    busyGraceMs: opts.busyGraceMs,
    secretRegistry: opts.secretRegistry,
  });

  // ---- the content script and the pill ----
  const fills = [];
  const scans = [];
  const pills = [];
  let lastAsk = null;
  function defaultReply(params, tool) {
    if (tool === 'fillPaymentFields') {
      const filled = [];
      if (params.cardNumber) filled.push('cc-number');
      if (params.cvv) filled.push('cc-csc');
      if (params.expiryMonth) filled.push('cc-exp');
      if (params.cardholderName) filled.push('cc-name');
      return { success: true, filled, totalFieldsDetected: filled.length };
    }
    const filled = [];
    if (params.username) filled.push('username');
    if (params.password) filled.push('password');
    if (params.oneTimeCode) filled.push('one-time-code');
    return { success: true, filled, fieldsFound: { username: !!params.username, password: !!params.password, oneTimeCode: !!params.oneTimeCode } };
  }
  // holdSend() makes the next fill wait, once the content script has it,
  // until the returned release() runs.
  let sendGate = null;
  async function send(tabId, message) {
    if (message && message.tool === 'scanPaymentNumber') {
      return opts.paymentScanReply ? opts.paymentScanReply(message.params) : { success: true, parts: [] };
    }
    if (message && message.tool === 'scanLoginFields') {
      scans.push({ tabId, message: plain(message) });
      const scanned = opts.scanReply ? opts.scanReply(message.params) : { success: false };
      return scanned instanceof Error ? Promise.reject(scanned) : scanned;
    }
    fills.push({ tabId, message: plain(message) });
    if (sendGate) {
      const gate = sendGate;
      sendGate = null;
      await gate;
    }
    const reply = (opts.fillReply || defaultReply)(message.params, message.tool);
    return reply instanceof Error ? Promise.reject(reply) : reply;
  }
  function holdSend() {
    let release;
    sendGate = new Promise((resolve) => { release = resolve; });
    return () => release();
  }
  const hooks = {
    async status(state) {
      pills.push(plain(state));
      if (state && state.phase === 'ask') {
        lastAsk = plain(state);
        return { shown: opts.sheetShown !== false };
      }
      return { shown: true };
    },
  };

  // ---- the sheet frame ----
  const SHEET_URL = origin + '/ui/credential-sheet.html';
  /**
   * Connects a sheet frame to the worker, as Chrome does for a port named
   * fsb-credential-sheet: messages are JSON copies. sender overrides the
   * frame's sender. Returns { post(message), messages, last(), closed,
   * close() }.
   */
  function openSheet(sender) {
    const workerSide = { messageListeners: [], disconnectListeners: [] };
    const sheet = { messages: [], closed: false };
    const port = {
      name: 'fsb-credential-sheet',
      sender: sender || { id: chrome.runtime.id, url: SHEET_URL, origin, tab: { id: TAB, url: tab.url }, frameId: 3 },
      onMessage: { addListener: (fn) => workerSide.messageListeners.push(fn) },
      onDisconnect: { addListener: (fn) => workerSide.disconnectListeners.push(fn) },
      postMessage(message) {
        if (sheet.closed) throw new Error('Attempting to use a disconnected port object');
        sheet.messages.push(plain(message));
      },
      disconnect() {
        sheet.closed = true;
      },
    };
    fill.serveSheetPort(port);
    sheet.post = async (message) => {
      const copy = plain(message);
      for (const fn of workerSide.messageListeners.slice()) fn(copy);
      await idle();
    };
    sheet.last = () => sheet.messages[sheet.messages.length - 1];
    sheet.close = async () => {
      sheet.closed = true;
      for (const fn of workerSide.disconnectListeners.slice()) fn();
      await idle();
    };
    sheet.ready = async () => sheet.post({ type: 'ready', requestId: lastAsk.requestId, nonce: lastAsk.nonce });
    return sheet;
  }

  async function setupVault(pin) {
    return plain(await service.setup(pin || PIN));
  }
  async function saveLogin(url, login) {
    return plain(await service.saveLogin(url, login));
  }
  async function saveCard(card) {
    return plain(await service.saveCard(card));
  }

  return {
    TAB,
    PIN,
    SHEET_URL,
    VAULT_PAGE,
    setPayments,
    origin,
    clock,
    chrome,
    idb,
    store,
    service,
    fill,
    vaultCalls,
    hold,
    holdSend,
    tab,
    fills,
    scans,
    pills,
    prompts,
    opened,
    timers,
    advance,
    connectPanel,
    approve,
    decline,
    panelPort: () => panelPort,
    send,
    hooks,
    openSheet,
    setupVault,
    saveLogin,
    saveCard,
    lastAsk: () => lastAsk,
    phases: () => pills.map((state) => state.phase),
    fillLogin: (options) => fill.fillLoginInTab(TAB, Object.assign({ requireUnique: true, askUser: true, vaultProtocol: 2, client: 'Claude' }, options || {}), send, hooks),
    fillCard: (id, options) => fill.fillCardInTab(TAB, id, send, Object.assign({ askUser: true, vaultProtocol: 2 }, options || {}), hooks),
  };
}

module.exports = { EXT, PIN, TAB, SMALL_KDF, idle, makeHarness, plain, read, swContext };
