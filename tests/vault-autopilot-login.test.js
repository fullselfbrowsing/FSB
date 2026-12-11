'use strict';

/**
 * Autopilot sign-in from the FSB vault.
 *
 * The login hook in extension/background.js (fsbLoginHookPass) and the
 * step that runs it before each agent-loop model turn (fsbAutopilotSignIn)
 * run from their own source, with the helpers it calls, in a service-worker context with the
 * real vault service (tests/helpers/vault-fill-harness.js) and the real
 * settings reader (extension/config/config.js). The side panel's sign-in
 * prompt (showLoginPrompt and the loginDetected and vaultResultRow cases in
 * extension/ui/sidepanel.js) runs from its own source too, on a small DOM
 * (tests/helpers/mini-dom.js), and answers the hook the way Chrome carries
 * it: runtime messages for answers with no secret, and ports for the PIN
 * ('fsb-vault') and a typed login ('fsb-login-answer'), each message copied
 * as JSON on the way.
 *
 *   1. The hook asks the vault for a login once per page and never guesses
 *      between several (one `.resolveLogin(` call, with requireUnique).
 *   2. On a fresh install Enable Auto-Login is off and the hook does
 *      nothing; the first login saved turns it on, and the next login page
 *      fills from the vault with those same settings.
 *   3. A locked vault sends loginDetected with vaultLocked. The PIN goes to
 *      the vault over the 'fsb-vault' port; a wrong one says how many tries
 *      are left; the panel then says only that the vault opened, and the
 *      hook looks the site up again and fills. FSB 0.9.95's vault unlocks
 *      with its own PIN, of its own length, and its login fills.
 *   4. A typed login travels over its own port, fills, then is saved: into
 *      the open vault, or, with no vault yet, into one made with the PIN
 *      chosen in the panel's create step. Not now saves nothing and makes
 *      no vault. Typing while the vault stays locked saves nothing, even
 *      when the answer asks to.
 *   5. BrowserSkipAutoSubmit fills without the submit click; several
 *      matching logins go to the chooser (username · group); an https login
 *      is never offered on an http page.
 *   6. Answers come only from the side panel, and a typed login is never
 *      taken from a runtime message. An unlock nobody answers ends in a
 *      "Your vault is locked" row.
 *   7. No PIN, password or typed value is in a runtime message, a chat row
 *      or a log line, nor left in the prompt once it closes.
 *   8. The executor's fill_credential case uses the FSB vault
 *      (fsbVaultFill). Autopilot's card tools have their own suite,
 *      tests/vault-autopilot-cards.test.js.
 *   9. The agent loop (extension/ai/agent-loop.js runAgentIteration, which
 *      background.js starts for every autopilot run) runs the sign-in step
 *      before each model turn: Auto-Login off reads nothing; a page with
 *      no password box costs one probe; a saved login fills and the model
 *      gets a note with no secret; a page that stays put is filled once
 *      more, then not again; a locked vault unlocks in the side panel
 *      before the model is asked; a run stopped while the panel asks fills
 *      nothing and never calls the model.
 *  10. The content script's fills, where every other vault fill ends:
 *      values for another origin are refused before the page is read, and
 *      passwords and one-time codes go into the right fields.
 *
 * Run: node tests/vault-autopilot-login.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createDocument, makeEvent } = require('./helpers/mini-dom');
const { makeHarness, plain, read, swContext } = require('./helpers/vault-fill-harness');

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

const ROOT = path.join(__dirname, '..');
const BACKGROUND = read('extension/background.js');
const PANEL = read('extension/ui/sidepanel.js');
const EXECUTOR = read('extension/ai/tool-executor.js');
const MIXED = JSON.parse(read('tests/fixtures/legacy-vault/mixed-vault.json'));

const PIN = '913572';
const NEW_PIN = '135790';
const SECRET = 'Tr0ub4dor-vault-77';
const TYPED_SECRET = 'Typed-only-pass-41';
const SECRETS = [PIN, NEW_PIN, SECRET, TYPED_SECRET, MIXED.secret, 'correct horse battery staple'];
const DB = 'fsb-vault';
const STORE = 'records';

// A secret counts only where it stands on its own: random hex ids may hold
// a short run of the same digits.
function holdsNone(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return SECRETS.every((secret) => {
    const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return !new RegExp('(^|[^0-9a-f])' + escaped + '($|[^0-9a-f])', 'i').test(text);
  });
}

async function until(condition, label, limitMs) {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > (limitMs || 15000)) throw new Error('timed out waiting for ' + label);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

// ---- source extraction ------------------------------------------------------

// The source of `function name(...) { ... }` (async or not): its body by
// balanced braces, after the parameter list (which may destructure).
function namedFunction(source, name) {
  const match = new RegExp('(?:^|\\n)((?:async )?function ' + name + '\\()').exec(source);
  if (!match) throw new Error('missing function ' + name);
  const start = match.index + match[0].indexOf(match[1]);
  let depth = 0;
  let i = source.indexOf('(', start);
  for (; i < source.length; i += 1) {
    if (source[i] === '(') depth += 1;
    if (source[i] === ')') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return balanced(source, start, i);
}

function balanced(source, start, from) {
  const open = source.indexOf('{', from === undefined ? start : from);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error('unbalanced block at ' + start);
}

function constLine(source, name) {
  const match = new RegExp('^const ' + name + ' = .*;$', 'm').exec(source);
  if (!match) throw new Error('missing const ' + name);
  return match[0];
}

function between(source, from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  if (start < 0 || end < 0) throw new Error('missing ' + from);
  return source.slice(start, end);
}

const HOOK = namedFunction(BACKGROUND, 'fsbLoginHookPass');
// What cleanupSession does with a sign-in prompt still waiting.
const LOGIN_CLEANUP = between(namedFunction(BACKGROUND, 'cleanupSession'),
  '    // Clean up orphaned login handler if session had one', '    // Terminal replay overlays');

const SIGN_IN_FUNCTIONS = [
  'fsbReplayOrigin', 'fsbIsSidePanelSender', 'waitForLoginResponse', 'fsbTypedLoginAnswer',
  'fsbServeLoginAnswerPort', 'extractLoginFields', 'fsbVaultApi', 'fsbLoginVaultCall', 'fsbLegacyPinWaiting',
  'fsbLoginVaultCanCreate', 'fsbLoginUnlockAsk', 'fsbLoginCandidates', 'fsbResolveChosenLogin', 'fsbSaveTypedLogin',
  'fsbSendVaultRow', 'fsbSignedInRow', 'fillCredentialsOnPage', 'fillCredentialsOnPageDirect',
  'fsbLoginHookPass', 'fsbLoginPageProbe', 'fsbAutopilotSignIn',
];
const SIGN_IN_CONSTS = ['FSB_LOGIN_ANSWER_PORT', 'FSB_LOGIN_RUNTIME_ANSWERS', 'FSB_LOGIN_MAX_TYPED_LENGTH', 'fsbLoginPromptWaiters',
  'FSB_SIGN_IN_PASSES', 'FSB_SIGN_INS_PER_PAGE'];

// The hook and its helpers, as background.js has them, inside a function
// that takes the timers: a timer of a minute or more (the prompt's two
// minutes) waits for fireLongTimers(); the rest run at once.
vm.runInContext(read('extension/config/config.js'), swContext, { filename: 'extension/config/config.js' });
const makeSignIn = vm.runInContext(`(function makeSignIn(setTimeout, clearTimeout) {
${SIGN_IN_CONSTS.map((name) => constLine(BACKGROUND, name)).join('\n')}
${SIGN_IN_FUNCTIONS.map((name) => namedFunction(BACKGROUND, name)).join('\n\n')}
function dropLoginPrompt(session, sessionId) {
${LOGIN_CLEANUP}
}
return { loginHookPass: fsbLoginHookPass, fsbAutopilotSignIn, dropLoginPrompt, fsbServeLoginAnswerPort, fsbLoginPromptWaiters,
  fsbLoginUnlockAsk, fsbTypedLoginAnswer, fsbIsSidePanelSender };
})`, swContext, { filename: 'extension/background.js (sign-in)' });

// A fresh install's settings: what init-config.js stores on install.
async function freshInstallSettings() {
  let onInstalled = null;
  const stored = {};
  const context = {
    console,
    chrome: {
      runtime: {
        onInstalled: { addListener: (fn) => { onInstalled = fn; } },
        getManifest: () => ({ update_url: 'https://clients2.google.com/service/update2/crx' }),
        getURL: (rel) => 'chrome-extension://fresh/' + rel,
      },
      storage: { local: { get: async () => ({}), set: async (items) => Object.assign(stored, items) } },
      tabs: { create: async () => ({}) },
    },
  };
  vm.createContext(context);
  vm.runInContext(read('extension/config/init-config.js'), context);
  await onInstalled({ reason: 'install' });
  delete stored.fsbOnboardingAutoOpenedAt;
  return JSON.parse(JSON.stringify(stored));
}

// ---- the service worker -------------------------------------------------------

const PAGE_FILLED = { success: true, filledUsername: true, filledPassword: true, usernameVerified: true, passwordVerified: true };
const SESSION = 'session-1';

function loginDom(url) {
  return {
    structuredDOM: {
      url,
      elements: [
        { type: 'input', id: 'email', attributes: { type: 'email', name: 'email' }, selectors: ['#email'] },
        { type: 'input', id: 'password', inputType: 'password', attributes: { type: 'password', name: 'password' }, selectors: ['#password'] },
        { type: 'button', id: 'signin', text: 'Sign in', attributes: { type: 'submit' }, selectors: ['#signin'] },
      ],
      htmlContext: { pageStructure: { forms: [] } },
    },
  };
}

/**
 * The worker for one scenario: the vault harness, plus what the hook needs
 * from background.js's world. options: tabUrl, local, fixture.
 */
function startWorker(options) {
  const opts = options || {};
  const h = makeHarness({ tabUrl: opts.tabUrl || 'https://example.com/login', local: opts.local, fixture: opts.fixture });
  const chrome = h.chrome;

  // chrome.storage.onChanged, as Chrome fires it for chrome.storage.local.
  const changeListeners = [];
  chrome.storage.onChanged = { addListener: (fn) => changeListeners.push(fn), removeListener() {} };
  const local = chrome.storage.local;
  const baseSet = local.set.bind(local);
  local.set = async (items) => {
    const before = local.snapshot();
    await baseSet(items);
    const changes = {};
    for (const [key, value] of Object.entries(items || {})) changes[key] = { oldValue: before[key], newValue: value };
    for (const listener of changeListeners) listener(changes, 'local');
  };

  // The MAIN-world page fill: what it was given, and the page's answer.
  const pageFills = [];
  const worker = { h, pageFills, pageReply: PAGE_FILLED, workerSent: [], logs: [], panel: null, longTimers: new Map(),
    passwordBox: true, probes: 0, domReads: 0 };
  chrome.scripting = {
    async executeScript(details) {
      // fsbLoginPageProbe: is there a password box on the tab's page?
      if (/passwordBox/.test(String(details.func))) {
        worker.probes += 1;
        return [{ result: { url: h.tab.url, passwordBox: worker.passwordBox } }];
      }
      pageFills.push({ target: plain(details.target), world: details.world, args: plain(details.args), source: String(details.func) });
      return [{ result: worker.pageReply }];
    },
  };
  // What the worker sends; the side panel gets its share, as Chrome would.
  chrome.runtime.sendMessage = (message) => {
    const copy = plain(message);
    worker.workerSent.push(copy);
    if (worker.panel && copy && (copy.action === 'loginDetected' || copy.action === 'vaultResultRow')) {
      setImmediate(() => worker.panel.dispatch(copy));
    }
    return Promise.resolve(undefined);
  };

  // The vault as the hook reaches it (globalThis.fsbVault), counting calls.
  worker.vaultCalls = [];
  const vault = {};
  for (const name of Object.keys(h.service)) {
    vault[name] = (...args) => {
      worker.vaultCalls.push(name);
      return h.service[name](...args);
    };
  }

  const session = { tabId: h.TAB, task: 'Check my account', status: 'running', iterationCount: 1, maxIterations: 100, animatedActionHighlights: false };
  const log = (level) => (...args) => worker.logs.push([level, plain(args)]);
  Object.assign(swContext, {
    fsbVault: vault,
    automationLogger: { info: log('info'), debug: log('debug'), warn: log('warn'), error: log('error') },
    sendSessionStatus: (tabId, state) => worker.logs.push(['status', plain(state)]),
    calculateProgress: () => ({ progressPercent: 10, estimatedTimeRemaining: null }),
    activeSessions: new Map([[SESSION, session]]),
    isSessionTerminating: (id) => !swContext.activeSessions.get(id) || swContext.activeSessions.get(id).status !== 'running',
    // background.js's content-script messenger, as fsbAutopilotSignIn uses
    // it to read the page.
    sendMessageWithRetry: async (_tabId, message) => {
      if (!message || message.action !== 'getDOM') return {};
      worker.domReads += 1;
      return Object.assign({ success: true }, loginDom(h.tab.url));
    },
  });
  // background.js reads settings through config.js's own instance, a
  // top-level const that bare `config` names (not swContext.config). Start
  // it fresh for this worker, and let this worker's storage changes clear
  // its cache, as Chrome's do.
  const sharedConfig = vm.runInContext('config', swContext);
  const freshSettings = () => {
    sharedConfig._cachedConfig = null;
    sharedConfig._cacheTimestamp = 0;
  };
  freshSettings();
  changeListeners.push((_changes, area) => { if (area === 'local') freshSettings(); });
  swContext.config = sharedConfig;

  let timerId = 0;
  const setTimer = (fn, ms) => {
    if (ms >= 60000) {
      timerId += 1;
      worker.longTimers.set(timerId, fn);
      return timerId;
    }
    return setTimeout(fn, 0);
  };
  const clearTimer = (id) => {
    if (worker.longTimers.has(id)) worker.longTimers.delete(id);
    else clearTimeout(id);
  };
  const bg = makeSignIn(setTimer, clearTimer);
  worker.bg = bg;
  worker.session = session;
  worker.fireLongTimers = () => {
    const due = Array.from(worker.longTimers.values());
    worker.longTimers.clear();
    due.forEach((fn) => fn());
  };

  // One pass of the hook on the tab's page, with the settings the loop reads.
  worker.hookPass = async (url) => {
    if (url) h.tab.url = url;
    const settings = await swContext.config.getAll();
    return bg.loginHookPass(session, SESSION, loginDom(h.tab.url), settings);
  };
  worker.sent = (action) => worker.workerSent.filter((message) => message && message.action === action);
  worker.rows = () => worker.sent('vaultResultRow').map((message) => message.row);
  worker.handled = () => Array.from(session._loginHandledForUrl || []);
  return worker;
}

// A port as Chrome makes one between two contexts: messages are JSON
// copies, delivered later; disconnecting one end closes it at once and
// tells the other end later, which drops what arrives after that.
function portPair(name, sender, log) {
  const make = () => {
    const listeners = { message: [], disconnect: [] };
    return {
      listeners,
      open: true,
      side: {
        name,
        onMessage: { addListener: (fn) => listeners.message.push(fn), removeListener() {} },
        onDisconnect: { addListener: (fn) => listeners.disconnect.push(fn), removeListener() {} },
      },
    };
  };
  const a = make();
  const b = make();
  const wire = (from, to, direction) => {
    from.side.postMessage = (message) => {
      if (!from.open) throw new Error('Attempting to use a disconnected port object');
      const copy = JSON.parse(JSON.stringify(message));
      if (log) log.push({ name, direction, message: copy });
      setImmediate(() => {
        if (to.open) to.listeners.message.slice().forEach((fn) => fn(copy));
      });
    };
    from.side.disconnect = () => {
      if (!from.open) return;
      from.open = false;
      setImmediate(() => {
        if (!to.open) return;
        to.open = false;
        to.listeners.disconnect.slice().forEach((fn) => fn());
      });
    };
  };
  wire(a, b, 'to-worker');
  wire(b, a, 'to-page');
  b.side.sender = sender;
  return { page: a.side, worker: b.side };
}

const sidePanelSender = (worker) => plain(worker.h.SIDE_PANEL);
const vaultPageSender = (worker) => ({
  id: worker.h.chrome.runtime.id,
  url: worker.h.origin + '/ui/control_panel.html#vault',
  origin: worker.h.origin,
  tab: { id: 7, url: worker.h.origin + '/ui/control_panel.html#vault' },
  frameId: 0,
});

// One call on a port to the worker, from a given sender: resolves the reply.
function portCall(worker, name, sender, message) {
  return new Promise((resolve) => {
    const pair = portPair(name, sender, null);
    pair.page.onMessage.addListener((reply) => resolve(reply));
    pair.page.onDisconnect.addListener(() => resolve({ ok: false, errorCode: 'disconnected' }));
    if (name === 'fsb-vault') worker.h.service.servePort(pair.worker);
    else worker.bg.fsbServeLoginAnswerPort(pair.worker);
    pair.page.postMessage(message);
  });
}

// ---- the side panel -------------------------------------------------------------

const PANEL_FUNCTIONS = [
  'escapeHtml', 'escapeAttr', 'spExactKey', 'spSubsJson', 'spHtml', 'spAttr', 'spLine',
  'vpPortCall', 'vpVaultCall', 'vpSend', 'vpChip', 'vpChips', 'showLoginPrompt', 'removeLoginPrompt', 'vaultRowSpec', 'addVaultRow',
];
const PANEL_CASES = between(PANEL, "    case 'loginDetected':", "    case 'paymentFillConfirmation':")
  + between(PANEL, "    case 'vaultResultRow':", "    case 'sessionStateEvent':");
const VP_SVG_SOURCE = balanced(PANEL, PANEL.indexOf('const VP_SVG = ')) + ';';
const EN = JSON.parse(read('extension/_locales/en/messages.json'));

/** The side panel, connected to worker. */
function startPanel(worker) {
  const document = createDocument('<div id="chatMessages"></div>');
  const panel = { document, sent: [], ports: [], statuses: [], opened: [] };
  const unref = (timer) => { if (timer && typeof timer.unref === 'function') timer.unref(); return timer; };
  const context = {
    document,
    console,
    Date,
    JSON,
    Math,
    Promise,
    setTimeout: (fn, ms) => unref(setTimeout(fn, ms)),
    clearTimeout,
    setInterval: (fn, ms) => unref(setInterval(fn, ms)),
    clearInterval,
    module: undefined,
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(read('extension/utils/ui-locale.js'), context, { filename: 'extension/utils/ui-locale.js' });
  vm.runInContext(read('extension/utils/copy-exact.js'), context, { filename: 'extension/utils/copy-exact.js' });
  // sidepanel.html loads pin-input.js, which draws the PIN digit boxes.
  vm.runInContext(read('extension/ui/pin-input.js'), context, { filename: 'extension/ui/pin-input.js' });
  context.fsbUiLocale.setCatalog('en', context.fsbUiLocale.parseMessages(EN));
  context.chrome = {
    runtime: {
      id: worker.h.chrome.runtime.id,
      lastError: undefined,
      sendMessage(message) {
        const copy = JSON.parse(JSON.stringify(message));
        panel.sent.push(copy);
        setImmediate(() => worker.h.deliver(copy, sidePanelSender(worker)));
        return Promise.resolve({ received: true });
      },
      connect({ name }) {
        const pair = portPair(name, sidePanelSender(worker), panel.ports);
        if (name === 'fsb-vault') worker.h.service.servePort(pair.worker);
        else if (name === 'fsb-login-answer') worker.bg.fsbServeLoginAnswerPort(pair.worker);
        else throw new Error('no port ' + name);
        return pair.page;
      },
    },
  };
  context.__panel = panel;
  vm.runInContext(`
var currentSessionId = ${JSON.stringify(SESSION)};
var currentStatusMessage = null;
var chatMessages = document.getElementById('chatMessages');
function updateStatusMessage() {}
function scrollToBottom() {}
function addStatusMessage(text) { __panel.statuses.push(String(text)); }
function openControlPanelSection(id) { __panel.opened.push(id); }
${VP_SVG_SOURCE}
${constLine(PANEL, 'VP_PORT_TIMEOUT_MS')}
${PANEL_FUNCTIONS.map((name) => namedFunction(PANEL, name)).join('\n\n')}
function __dispatch(request, sendResponse) {
  switch (request.action) {
${PANEL_CASES}
  }
}
`, context, { filename: 'extension/ui/sidepanel.js (sign-in)' });
  panel.dispatch = (message) => context.__dispatch(message, () => {});
  panel.removePrompt = () => context.removeLoginPrompt();
  panel.$ = (id) => document.getElementById(id);
  panel.prompt = () => document.getElementById('login-prompt');
  panel.text = (node) => (node ? node.textContent.replace(/\s+/g, ' ').trim() : '');
  // A PIN row (.vp-pin, drawn by pin-input.js): its digit boxes and the
  // digits in them.
  panel.boxes = (id) => panel.$(id).querySelectorAll('input.pin-digit');
  panel.pinValue = (id) => panel.boxes(id).map((box) => box.value).join('');
  panel.type = (id, value) => {
    const input = panel.$(id);
    if (input.classList.contains('vp-pin')) {
      // Starts over, then one character per box, as typing does when each
      // digit moves focus on; a non-digit is dropped where it lands.
      panel.boxes(id).forEach((box) => { box.value = ''; box.classList.remove('filled'); });
      for (const ch of String(value)) {
        const box = panel.boxes(id).find((one) => !one.value);
        if (!box) break;
        box.focus();
        box.value = ch;
        box.dispatchEvent(makeEvent('input'));
      }
      return;
    }
    input.value = value;
    input.dispatchEvent(makeEvent('input'));
  };
  panel.press = (id, key) => {
    const node = panel.$(id);
    (node.classList.contains('vp-pin') ? panel.boxes(id)[0] : node).dispatchEvent(makeEvent('keydown', { key }));
  };
  panel.click = (id) => panel.$(id).click();
  panel.rows = () => document.querySelectorAll('.sp-row').map((row) => panel.text(row));
  panel.portMessages = (name) => panel.ports.filter((entry) => entry.name === name && entry.direction === 'to-worker').map((entry) => entry.message);
  worker.panel = panel;
  return panel;
}

// Everything that left either side other than over a port, and what the
// prompt left on screen.
function leaks(worker, panel) {
  return {
    workerSent: worker.workerSent,
    panelSent: panel.sent,
    logs: worker.logs,
    rows: panel.rows(),
    statuses: panel.statuses,
    chat: panel.document.getElementById('chatMessages').innerHTML,
    values: panel.document.querySelectorAll('input').map((input) => input.value),
  };
}

async function waitForPrompt(worker, panel) {
  await until(() => worker.sent('loginDetected').length > 0 && panel.prompt(), 'the sign-in prompt');
  return worker.sent('loginDetected').slice(-1)[0];
}

async function openVaultWithLogin(worker, site, login) {
  await worker.h.setupVault(PIN);
  return worker.h.saveLogin(site, login);
}

// ---- the checks ------------------------------------------------------------------

async function sourceChecks() {
  console.log('\n--- the hook as written ---');
  check((HOOK.match(/\.resolveLogin\(/g) || []).length === 1
      && /loginVault\.resolveLogin\(currentUrl, \{ requireUnique: true \}\)/.test(HOOK),
    'the hook asks the vault once, for a unique login: no second, unguarded lookup');
  // The earlier client's file and global names are built from parts, so
  // this file never spells out the retired vendor's name.
  const oldFile = 'one' + 'password-client';
  const oldGlobal = 'fsbOne' + 'Password';
  check(!fs.existsSync(path.join(ROOT, 'extension/utils/' + oldFile + '.js'))
      && !new RegExp(oldFile + '|' + oldGlobal + '\\b|' + oldGlobal + 'Client').test(BACKGROUND + PANEL + EXECUTOR + read('extension/ai/agent-loop.js')),
    'the earlier credential client is gone, and nothing loads or calls it');
  const runtimeAnswers = /const FSB_LOGIN_RUNTIME_ANSWERS = Object\.freeze\(\[([^\]]*)\]\);/.exec(BACKGROUND);
  check(!!runtimeAnswers && /'loginVaultUnlocked'/.test(runtimeAnswers[1]) && !/loginFormSubmitted/.test(runtimeAnswers[1]),
    'waitForLoginResponse takes loginVaultUnlocked as a runtime message, and never a typed login');
  check(!/loginFormSubmitted/.test(PANEL) && PANEL.includes("vpPortCall('fsb-login-answer', answer)")
      && BACKGROUND.includes("const FSB_LOGIN_ANSWER_PORT = 'fsb-login-answer';")
      && /if \(port\.name === FSB_LOGIN_ANSWER_PORT\) \{\s*fsbServeLoginAnswerPort\(port\);/.test(BACKGROUND),
    'the side panel sends a typed login only on its own port, which the worker serves');
  check(PANEL.includes("vpVaultCall('unlock', { pin })") && PANEL.includes("vpPortCall('fsb-vault', {"),
    'the side panel sends the PIN to the vault over the fsb-vault port');
  check(/fsbLoginPromptWaiters\.delete\(sessionId\);/.test(namedFunction(BACKGROUND, 'cleanupSession')),
    'a session that ends drops its waiting prompt, so a late typed login finds nothing');
  const loop = read('extension/ai/agent-loop.js');
  // The vault tools that post side-panel rows (autopilot's card tools) get
  // the agent loop's options, session included.
  check(/dataHandler: handleDataTool,\s*\/\/[^\n]*\n\s*sessionId: sessionId\s*\}\);/.test(loop)
      && EXECUTOR.includes('return executeVaultToolForAutopilot(vaultTool, params, tabId, options);'),
    'the agent loop passes its session to the tools it runs');
  const rowCase = between(PANEL, "    case 'vaultResultRow':", "    case 'sessionStateEvent':");
  check(rowCase.includes('if (request.sessionId && request.sessionId === currentSessionId) addVaultRow(request.row);'),
    'the side panel shows a vault row only in its own conversation');
  const ask = makeSignIn(setTimeout, clearTimeout).fsbLoginUnlockAsk;
  const openWithLegacy = { ok: true, state: 'unlocked', pinLength: 6 };
  const legacyMiss = { ok: false, errorCode: 'credential_not_found', legacy: true };
  check(plain(ask(openWithLegacy, legacyMiss, false)).typeCanSave === true && ask(openWithLegacy, legacyMiss, true) === null,
    'an open vault with FSB 0.9.95\'s logins waiting asks for the PIN once per page, then no more');
  check(ask({ ok: true, state: 'legacy', pinLength: 4, legacy: { present: true, pinProtected: true, passphrase: true } }, null, false) === null,
    'FSB 0.9.95\'s passphrase vault is never asked for with a PIN field');

  // With the vault's scripts not loaded, the side panel is still told apart.
  const isPanel = makeSignIn(setTimeout, clearTimeout).fsbIsSidePanelSender;
  const savedService = swContext.FsbVaultService;
  const savedChrome = swContext.chrome;
  const ext = 'fsb-sender-test';
  swContext.chrome = { runtime: { id: ext } };
  const shapes = {
    panel: { id: ext, url: 'chrome-extension://' + ext + '/ui/sidepanel.html', origin: 'chrome-extension://' + ext },
    tabbed: { id: ext, url: 'chrome-extension://' + ext + '/ui/sidepanel.html', origin: 'chrome-extension://' + ext, tab: { id: 3 }, frameId: 0 },
    page: { id: ext, url: 'chrome-extension://' + ext + '/ui/control_panel.html', origin: 'chrome-extension://' + ext, tab: { id: 3 }, frameId: 0 },
    other: { id: 'another-extension', url: 'chrome-extension://another-extension/ui/sidepanel.html' },
    web: { id: ext, url: 'https://example.com/ui/sidepanel.html', origin: 'https://example.com' },
  };
  const verdicts = (fn) => Object.keys(shapes).filter((name) => fn(shapes[name]));
  const withService = verdicts(isPanel);
  swContext.FsbVaultService = undefined;
  let withoutService;
  try {
    withoutService = verdicts(isPanel);
  } finally {
    swContext.FsbVaultService = savedService;
    swContext.chrome = savedChrome;
  }
  check(JSON.stringify(withService) === '["panel"]' && JSON.stringify(withoutService) === '["panel"]',
    'only the tab-less side panel answers a sign-in, whether or not the vault loaded');
}

async function freshInstall() {
  console.log('\n--- a fresh install: Auto-Login turns on at the first saved login ---');
  const fresh = await freshInstallSettings();
  check(fresh.enableLogin === false && fresh.modelProvider === 'xai', 'a fresh install stores Enable Auto-Login off');
  const worker = startWorker({ local: fresh });
  const panel = startPanel(worker);
  const first = await worker.hookPass();
  check(first === 'continued' && worker.sent('loginDetected').length === 0 && worker.vaultCalls.length === 0 && worker.pageFills.length === 0,
    'with Auto-Login off the hook asks nothing and reads no vault');

  // The first login saved, on the Vault page, over its port.
  const made = await portCall(worker, 'fsb-vault', vaultPageSender(worker), { op: 'setup', args: { pin: PIN } });
  const saved = await portCall(worker, 'fsb-vault', vaultPageSender(worker),
    { op: 'saveLogin', args: { site: 'https://example.com', login: { title: 'Example', username: 'ann@example.com', password: SECRET } } });
  check(made.ok && saved.ok && saved.turnedOn.includes('enableLogin') && worker.h.chrome.storage.local.data.get('enableLogin') === true,
    'the first saved login turns Enable Auto-Login on');

  // The loop's settings reader saw Auto-Login off moments ago; the change
  // reaches it at once.
  const second = await worker.hookPass();
  const fill = worker.pageFills[0];
  check(second === 'signed_in' && fill && fill.world === 'MAIN'
      && JSON.stringify(fill.args) === JSON.stringify(['https://example.com', '#email', '#password', '#signin', 'ann@example.com', SECRET]),
    'the next login page fills from the vault, pinned to its origin, with the fresh-install settings');
  // The page-fill function checks the origin again inside the page,
  // before either value reaches any page API.
  const touched = { count: 0 };
  const pageContext = {
    location: { origin: 'https://evil.test' },
    document: new Proxy({}, { get() { touched.count += 1; return () => null; } }),
    setTimeout: () => { touched.count += 1; },
  };
  const pageResult = vm.runInNewContext('(' + fill.source + ')', pageContext)(...fill.args);
  check(pageResult && pageResult.originChanged === true && touched.count === 0,
    'in the page, a document of another origin gets nothing: the fill checks the origin first');
  await until(() => panel.rows().length === 1, 'the signed-in row');
  check(panel.rows()[0].includes('Signed in from your vault') && panel.rows()[0].includes('Example · ann@example.com'),
    'the chat says "Signed in from your vault", with the title and user name only');
  check(worker.sent('loginDetected').length === 0, 'nothing was asked; the page is read again to check the sign-in');
  check(holdsNone(leaks(worker, panel)), 'no password or PIN is in a runtime message, row or log line');
}

async function lockedVault() {
  console.log('\n--- a locked vault unlocks in the side panel, then fills ---');
  const worker = startWorker({ local: { enableLogin: true } });
  const panel = startPanel(worker);
  await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
  await worker.h.service.lock();
  const pass = worker.hookPass();
  const detected = await waitForPrompt(worker, panel);
  check(detected.vaultLocked === true && detected.legacy === false && detected.pinLength === 6 && detected.canSave === false
      && detected.createVault === false && detected.candidates.length === 0 && holdsNone(detected),
    'loginDetected says the vault is locked, with its PIN length, and nothing else to offer');
  const pinBoxes = panel.boxes('loginPromptPin');
  check(panel.text(panel.prompt()).includes('Unlock your FSB vault') && pinBoxes.length === 6
      && pinBoxes.every((box) => box.type === 'password' && box.inputMode === 'numeric' && box.maxLength === 1
        && box.getAttribute('aria-describedby') === 'loginPromptPinError')
      && panel.$('loginPromptUnlock').disabled,
  'the panel shows the unlock step: one masked numeric box per digit, and Unlock waits for every digit');
  check(!!panel.$('loginPromptTypeInstead') && !!panel.$('loginPromptSkip'), 'with "Type it instead" and Skip');

  panel.type('loginPromptPin', '12a4');
  check(panel.pinValue('loginPromptPin') === '124', 'the PIN boxes keep digits only');
  // The last digit sends the PIN; Unlock pressed after it sends nothing more.
  panel.type('loginPromptPin', '000000');
  panel.click('loginPromptUnlock');
  await until(() => !panel.$('loginPromptPinError').hidden, 'the wrong-PIN line');
  check(panel.text(panel.$('loginPromptPinError')).includes('Wrong PIN · tries left: 4') && panel.pinValue('loginPromptPin') === '',
    'a wrong PIN says how many tries are left, and the boxes are cleared');
  check(plain(await worker.h.service.status()).attemptsLeft === 4, 'the wrong try was counted by the vault');

  panel.type('loginPromptPin', PIN);
  panel.press('loginPromptPin', 'Enter');
  panel.press('loginPromptPin', 'Enter');
  panel.click('loginPromptUnlock');
  await until(() => !panel.prompt(), 'the prompt to close');
  const unlocks = panel.portMessages('fsb-vault').filter((message) => message.op === 'unlock');
  check(unlocks.length === 2 && unlocks[1].args.pin === PIN, 'the last digit sends the PIN once over the fsb-vault port, however often Enter or Unlock is pressed');
  check(panel.sent.some((message) => message.action === 'loginVaultUnlocked' && message.sessionId === SESSION)
      && panel.sent.every((message) => Object.keys(message).every((key) => key === 'action' || key === 'sessionId')),
    'the panel tells the worker only that the vault opened');
  const outcome = await pass;
  check(outcome === 'reread' && !worker.handled().includes(worker.h.tab.url),
    'the hook asks for the page to be read again, to look the site up, without marking the page handled');
  check(worker.pageFills.length === 0, 'nothing was filled before the second look');
  const again = await worker.hookPass();
  check(again === 'signed_in' && worker.pageFills.length === 1 && worker.pageFills[0].args[5] === SECRET,
    'the second pass fills from the now open vault');
  check(holdsNone(leaks(worker, panel)), 'no PIN or password is in a runtime message, row or log line, nor left in the prompt');
}

async function oldVaultPin() {
  console.log('\n--- FSB 0.9.95\'s vault unlocks with its own PIN ---');
  const worker = startWorker({ fixture: MIXED, local: { enableLogin: true } });
  const panel = startPanel(worker);
  const pass = worker.hookPass();
  const detected = await waitForPrompt(worker, panel);
  check(detected.vaultLocked === true && detected.legacy === true && detected.pinLength === 4,
    'with no vault yet, FSB 0.9.95\'s vault asks for its PIN, which has 4 digits');
  check(panel.text(panel.prompt()).includes('Use the PIN from your old FSB vault') && panel.boxes('loginPromptPin').length === 4,
    'the panel says so, with 4 digit boxes');
  panel.type('loginPromptPin', MIXED.secret);
  panel.click('loginPromptUnlock');
  await until(() => !panel.prompt(), 'the prompt to close');
  await pass;
  await worker.hookPass();
  check(worker.pageFills.length === 1 && worker.pageFills[0].args[4] === 'ann@example.com'
      && worker.pageFills[0].args[5] === 'correct horse battery staple',
    'the old PIN brings the old vault over, then its login fills');
  const status = plain(await worker.h.service.status());
  check(status.state === 'unlocked' && status.pinLength === 4 && status.legacyPinKept === true, 'the vault now exists and keeps the old PIN');
  check(!/cred_|unreadable|notConverted/.test(JSON.stringify(worker.workerSent.concat(panel.sent)))
      && holdsNone(leaks(worker, panel)), 'no conversion report or secret reached a runtime message');
}

async function typedSaveIntoOpenVault() {
  console.log('\n--- a typed login fills, then saves into the open vault ---');
  const worker = startWorker({ tabUrl: 'https://other.example/login', local: { enableLogin: true } });
  const panel = startPanel(worker);
  await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
  const pass = worker.hookPass();
  const detected = await waitForPrompt(worker, panel);
  check(detected.vaultLocked === false && detected.canSave === true && detected.createVault === false, 'nothing saved here: the prompt offers to save');
  check(!!panel.$('loginPromptSave') && panel.$('loginPromptSave').classList.contains('on')
      && panel.text(panel.prompt()).includes('Save to FSB vault'), 'the typed form shows "Save to FSB vault", on');
  panel.type('loginPromptUsername', '  bo@other.example ');
  panel.type('loginPromptPassword', TYPED_SECRET);
  panel.click('loginPromptSubmit');
  const outcome = await pass;
  const answers = panel.portMessages('fsb-login-answer');
  check(answers.length === 1 && answers[0].password === TYPED_SECRET && answers[0].username === 'bo@other.example' && answers[0].save === true,
    'the typed login goes over its own port, trimmed user name and all');
  check(outcome === 'signed_in' && worker.pageFills.length === 1 && worker.pageFills[0].args[5] === TYPED_SECRET
      && worker.pageFills[0].args[0] === 'https://other.example', 'the worker fills it on its own origin');
  const resolved = plain(await worker.h.service.resolveLogin('https://other.example/login', { requireUnique: true }));
  check(resolved.ok && resolved.login.username === 'bo@other.example' && resolved.login.password === TYPED_SECRET,
    'then saves it into the vault');
  await until(() => panel.rows().length === 1, 'the typed row');
  check(panel.rows()[0].includes('Signed in on other.example') && panel.rows()[0].includes('Saved to your vault'),
    'the chat says it was saved to the vault');
  check(holdsNone(leaks(worker, panel)), 'the typed password is in no runtime message, row or log line, nor left in the prompt');
}

// With Auto-Login on and no vault yet. A real fresh install stores
// Auto-Login off, so the hook does not run there at all (see freshInstall):
// its first save comes from the Vault page or an MCP fill instead.
async function noVaultYet() {
  console.log('\n--- no vault yet, with Auto-Login on: the first save makes it, with a PIN chosen in the panel ---');
  const fresh = await freshInstallSettings();
  const worker = startWorker({ local: Object.assign({}, fresh, { enableLogin: true }) });
  const panel = startPanel(worker);
  const pass = worker.hookPass();
  const detected = await waitForPrompt(worker, panel);
  check(detected.createVault === true && detected.canSave === false && detected.vaultLocked === false,
    'with no vault, the prompt says saving makes one');
  check(!!panel.$('loginPromptSave'), 'and the typed form still offers "Save to FSB vault"');
  panel.type('loginPromptUsername', 'ann@example.com');
  panel.type('loginPromptPassword', TYPED_SECRET);
  panel.click('loginPromptSubmit');
  check(panel.text(panel.prompt()).includes('Save this login?') && panel.text(panel.prompt()).includes('Choose a 6-digit PIN for your FSB vault')
      && panel.boxes('loginPromptNewPin').length === 6 && panel.boxes('loginPromptRepeatPin').length === 6
      && panel.boxes('loginPromptNewPin').concat(panel.boxes('loginPromptRepeatPin')).every((box) => box.type === 'password')
      && panel.$('loginPromptSavePin').disabled, 'Sign in first asks for a new 6-digit PIN, typed twice in masked digit boxes');
  check(panel.portMessages('fsb-login-answer').length === 0, 'nothing has gone to the worker yet');
  panel.type('loginPromptNewPin', '123456');
  panel.type('loginPromptRepeatPin', '654321');
  panel.click('loginPromptSavePin');
  check(panel.text(panel.$('loginPromptCreateError')).includes('PINs do not match') && panel.pinValue('loginPromptNewPin') === ''
      && panel.portMessages('fsb-login-answer').length === 0, 'PINs that differ are refused in the panel, and cleared');
  panel.type('loginPromptNewPin', NEW_PIN);
  panel.type('loginPromptRepeatPin', NEW_PIN);
  panel.press('loginPromptRepeatPin', 'Enter');
  const outcome = await pass;
  const answers = panel.portMessages('fsb-login-answer');
  check(answers.length === 1 && answers[0].newPin === NEW_PIN && answers[0].save === true, 'the PIN goes with the typed login, over its port');
  check(outcome === 'signed_in' && worker.pageFills.length === 1 && worker.pageFills[0].args[5] === TYPED_SECRET, 'the login fills');
  const status = plain(await worker.h.service.status());
  check(status.state === 'unlocked' && status.pinLength === 6 && status.counts && status.counts.logins === 1,
    'the vault is made, open, with the typed login in it');
  check(worker.h.chrome.storage.local.data.get('enableLogin') === true
      && plain(await worker.h.store.readMeta()).autoEnabled.enableLogin > 0, 'Auto-Login stays on, and the vault notes it turned it on');
  await worker.h.service.lock();
  check(plain(await worker.h.service.unlock(NEW_PIN)).ok === true, 'the vault opens with the PIN chosen in the panel');
  await until(() => panel.rows().length === 1, 'the typed row');
  check(panel.rows()[0].includes('Saved to your vault'), 'the chat says it was saved');
  check(holdsNone(leaks(worker, panel)), 'neither the PIN nor the password is in a runtime message, row or log line');

  console.log('\n--- no vault yet, and Not now ---');
  const second = startWorker({ local: { enableLogin: true } });
  const secondPanel = startPanel(second);
  const secondPass = second.hookPass();
  await waitForPrompt(second, secondPanel);
  secondPanel.type('loginPromptUsername', 'ann@example.com');
  secondPanel.type('loginPromptPassword', TYPED_SECRET);
  secondPanel.click('loginPromptSubmit');
  secondPanel.click('loginPromptNotNow');
  await secondPass;
  check(second.pageFills.length === 1 && plain(await second.h.service.status()).state === 'none'
      && secondPanel.portMessages('fsb-login-answer')[0].save === false && !('newPin' in secondPanel.portMessages('fsb-login-answer')[0]),
    'Not now signs in without saving, and makes no vault');
  await until(() => secondPanel.rows().length === 1, 'the typed row');
  check(secondPanel.rows()[0].includes('Not saved'), 'the chat says it was not saved');

  console.log('\n--- no vault yet, and a fill that fails ---');
  const third = startWorker({ local: { enableLogin: true } });
  const thirdPanel = startPanel(third);
  third.pageReply = { success: false, filledUsername: false, filledPassword: false };
  const thirdPass = third.hookPass();
  await waitForPrompt(third, thirdPanel);
  thirdPanel.type('loginPromptUsername', 'ann@example.com');
  thirdPanel.type('loginPromptPassword', TYPED_SECRET);
  thirdPanel.click('loginPromptSubmit');
  thirdPanel.type('loginPromptNewPin', NEW_PIN);
  thirdPanel.type('loginPromptRepeatPin', NEW_PIN);
  thirdPanel.click('loginPromptSavePin');
  const thirdOutcome = await thirdPass;
  check(thirdOutcome === 'continued' && plain(await third.h.service.status()).state === 'none' && third.handled().includes(third.h.tab.url),
    'a login the page would not take is not saved, no vault is made, and the AI takes the page');
}

async function lockedTyping() {
  console.log('\n--- typing while the vault stays locked saves nothing ---');
  const worker = startWorker({ tabUrl: 'https://other.example/login', local: { enableLogin: true } });
  const panel = startPanel(worker);
  await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
  await worker.h.service.lock();
  const pass = worker.hookPass();
  await waitForPrompt(worker, panel);
  // A step drawn over another empties the fields it replaces, so digits or
  // a password typed there are not left in boxes taken off the page.
  panel.type('loginPromptPin', '135');
  const unlockBoxes = panel.boxes('loginPromptPin');
  const typedDigits = unlockBoxes.map((box) => box.value).join('');
  panel.click('loginPromptTypeInstead');
  check(typedDigits === '135' && unlockBoxes.every((box) => box.value === ''),
    '"Type it instead" empties the PIN digits typed so far');
  check(!panel.$('loginPromptSave') && panel.text(panel.prompt()).includes('Not saved · your FSB vault is locked')
      && !!panel.$('loginPromptUnlockInstead'), 'the typed form offers no save, says why, and offers the unlock again');
  panel.type('loginPromptPassword', TYPED_SECRET);
  const typedPassword = panel.$('loginPromptPassword');
  panel.click('loginPromptUnlockInstead');
  check(!!panel.$('loginPromptPin'), '"Unlock your FSB vault instead" goes back to the PIN');
  check(typedPassword.value === '', 'and empties the password typed in the form');
  panel.click('loginPromptTypeInstead');
  // An answer that asks to save anyway (and names a PIN) is still not saved.
  const reply = await portCall(worker, 'fsb-login-answer', sidePanelSender(worker),
    { sessionId: SESSION, username: 'bo', password: TYPED_SECRET, save: true, newPin: NEW_PIN });
  const outcome = await pass;
  check(reply.ok === true && outcome === 'signed_in' && worker.pageFills.length === 1, 'the typed login fills');
  const status = plain(await worker.h.service.status());
  check(status.state === 'locked' && worker.rows().some((row) => row.outcome === 'signed_in_typed' && row.saved === false),
    'but nothing is saved, and the vault stays locked with no new PIN');
}

async function skipAutoSubmitAndChooser() {
  console.log('\n--- BrowserSkipAutoSubmit, several logins, and http pages ---');
  const engine = swContext.FsbKdbxEngine;
  const RealmMap = vm.runInContext('Map', swContext);
  const worker = startWorker({ local: { enableLogin: true } });
  const panel = startPanel(worker);
  const saved = await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
  const record = worker.h.idb.read(DB, STORE, 'vault');
  const sessionKey = Buffer.from(worker.h.chrome.storage.session.data.get('fsbVaultKey'), 'base64');
  const db = await engine.loadInternal(record.kdbx, sessionKey);
  const entry = engine.findEntry(db, saved.id);
  if (!entry.customData) entry.customData = new RealmMap();
  entry.customData.set('BrowserSkipAutoSubmit', { value: 'true' });
  await worker.h.store.commitKdbx({ expectedRev: record.rev, kdbx: await engine.saveInternal(db), now: worker.h.clock.now });
  await worker.hookPass();
  check(worker.pageFills.length === 1 && worker.pageFills[0].args[3] === null && worker.pageFills[0].args[5] === SECRET,
    'a login marked BrowserSkipAutoSubmit fills without the submit click');

  // The page read says example.com, but the tab went elsewhere meanwhile.
  worker.session._loginHandledForUrl = [];
  worker.h.tab.url = 'https://evil.test/login';
  const settings = await swContext.config.getAll();
  const moved = await worker.bg.loginHookPass(worker.session, SESSION, loginDom('https://example.com/login'), settings);
  check(moved === 'reread' && worker.pageFills.length === 1 && !worker.handled().includes('https://example.com/login'),
    'a tab that moved before the fill gets nothing, and the loop reads the new page');

  const several = startWorker({ local: { enableLogin: true } });
  const severalPanel = startPanel(several);
  await openVaultWithLogin(several, 'https://example.com', { username: 'ann@example.com', password: SECRET });
  const second = await several.h.saveLogin('https://example.com', { username: 'ann@work.example', password: TYPED_SECRET, title: 'Work' });
  const pass = several.hookPass();
  const detected = await waitForPrompt(several, severalPanel);
  check(detected.candidates.length === 2 && detected.candidates.every((c) => c.id && 'group' in c && !('password' in c))
      && detected.canSave === false && holdsNone(detected), 'several logins come as candidates with their group, and no save is offered');
  const options = severalPanel.document.querySelectorAll('.sp-opt');
  check(options.length === 2 && severalPanel.text(options[0]).includes(detected.candidates[0].group),
    'the chooser names each login with its user name and group');
  const pick = options.find((option) => severalPanel.text(option).includes('ann@work.example'));
  pick.click();
  severalPanel.click('loginPromptChoose');
  await pass;
  check(severalPanel.sent.some((message) => message.action === 'loginAccountChosen' && message.itemId === second.id)
      && several.pageFills.length === 1 && several.pageFills[0].args[5] === TYPED_SECRET, 'the chosen login, by id, is the one filled');

  // Typed instead, beside several saved logins: filled, never saved as a
  // third, even when the answer asks.
  several.session._loginHandledForUrl = [];
  const typedPass = several.hookPass();
  await until(() => several.sent('loginDetected').length === 2, 'the second prompt');
  const typedReply = await portCall(several, 'fsb-login-answer', sidePanelSender(several),
    { sessionId: SESSION, username: 'third@example.com', password: 'Third-login-pass-9', save: true });
  await typedPass;
  const listed = plain(await several.h.service.listLogins());
  check(typedReply.ok && several.pageFills.length === 2 && listed.logins.length === 2
      && several.rows().some((row) => row.outcome === 'signed_in_typed' && row.saved === false),
    'a login typed instead of choosing fills, and is not saved beside the others');

  const http = startWorker({ tabUrl: 'http://example.com/login', local: { enableLogin: true } });
  startPanel(http);
  await openVaultWithLogin(http, 'https://example.com', { username: 'ann@example.com', password: SECRET });
  const httpOutcome = await http.hookPass();
  check(httpOutcome === 'continued' && http.pageFills.length === 0 && http.sent('loginDetected').length === 0
      && http.rows().some((row) => row.outcome === 'not_https'), 'an https login is never offered or filled on an http page');
}

async function senders() {
  console.log('\n--- answers come only from the side panel ---');
  const worker = startWorker({ local: { enableLogin: true } });
  const panel = startPanel(worker);
  await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
  await worker.h.service.lock();
  const pass = worker.hookPass();
  let settled = false;
  pass.then(() => { settled = true; });
  await waitForPrompt(worker, panel);
  const typed = { sessionId: SESSION, username: 'mallory', password: TYPED_SECRET, save: true };
  const fromVaultPage = await portCall(worker, 'fsb-login-answer', vaultPageSender(worker), typed);
  const fromContent = await portCall(worker, 'fsb-login-answer',
    { id: worker.h.chrome.runtime.id, url: 'https://example.com/login', origin: 'https://example.com', tab: { id: worker.h.TAB }, frameId: 0 }, typed);
  const sheetSender = { id: worker.h.chrome.runtime.id, url: worker.h.SHEET_URL, origin: worker.h.origin, tab: { id: worker.h.TAB }, frameId: 3 };
  const fromSheet = await portCall(worker, 'fsb-login-answer', sheetSender, typed);
  check([fromVaultPage, fromContent, fromSheet].every((reply) => reply.ok === false && reply.errorCode === 'untrusted_sender'),
    'a typed login from the Vault page, a content script or a frame a page embeds is refused');
  worker.h.deliver({ action: 'loginVaultUnlocked', sessionId: SESSION }, sheetSender);
  worker.h.deliver({ action: 'loginSkipped', sessionId: SESSION }, vaultPageSender(worker));
  worker.h.deliver({ action: 'loginFormSubmitted', sessionId: SESSION, credentials: { username: 'x', password: TYPED_SECRET }, save: true },
    sidePanelSender(worker));
  await new Promise((resolve) => setTimeout(resolve, 20));
  check(!settled && worker.pageFills.length === 0, 'runtime answers from other pages, and a typed login as a runtime message, are ignored');
  const malformed = await portCall(worker, 'fsb-login-answer', sidePanelSender(worker), { sessionId: SESSION, username: '', password: '' });
  const other = await portCall(worker, 'fsb-login-answer', sidePanelSender(worker), Object.assign({}, typed, { sessionId: 'session-2' }));
  check(malformed.errorCode === 'invalid_request' && other.errorCode === 'no_prompt' && !settled,
    'an empty answer is refused, and one for another session finds no prompt');
  check(worker.longTimers.size === 1, 'the prompt waits two minutes at most');
  worker.fireLongTimers();
  const outcome = await pass;
  check(outcome === 'continued' && worker.handled().includes(worker.h.tab.url)
      && worker.rows().some((row) => row.outcome === 'vault_locked'), 'an unlock nobody answered ends with a "Your vault is locked" row');
  await until(() => panel.rows().some((row) => row.includes('Your vault is locked')), 'the locked row');
  const lockedRow = panel.document.querySelectorAll('.sp-row').find((row) => panel.text(row).includes('Your vault is locked'));
  check(panel.text(lockedRow).includes('Unlock it to sign in or fill cards.'), 'the row says how to fix it');
  check(!panel.prompt(), 'and the unlock step it gave up on is gone, so a PIN typed now opens nothing for nobody');
  lockedRow.querySelector('[data-vp-action]').click();
  check(panel.opened.includes('vault'), 'and opens Vault settings');
  const late = await portCall(worker, 'fsb-login-answer', sidePanelSender(worker), typed);
  check(late.errorCode === 'no_prompt' && worker.pageFills.length === 0, 'a typed login sent after the prompt ended goes nowhere');
}

async function promptEndsMidUnlock() {
  console.log('\n--- a prompt taken away while its unlock is under way ---');
  const worker = startWorker({ local: { enableLogin: true } });
  const panel = startPanel(worker);
  await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
  await worker.h.service.lock();
  const pass = worker.hookPass();
  await waitForPrompt(worker, panel);
  panel.type('loginPromptPin', PIN);
  panel.click('loginPromptUnlock');
  // The run ends before the vault answers (removeLoginPrompt, as on a
  // session's end).
  const fieldBoxes = panel.boxes('loginPromptPin');
  panel.removePrompt();
  await until(() => panel.portMessages('fsb-vault').some((message) => message.op === 'unlock'), 'the unlock call');
  for (let i = 0; i < 500 && plain(await worker.h.service.status()).state !== 'unlocked'; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  await new Promise((resolve) => setTimeout(resolve, 20));
  check(plain(await worker.h.service.status()).state === 'unlocked', 'the unlock itself still went through');
  check(!panel.prompt() && fieldBoxes.length === 6 && fieldBoxes.every((box) => box.value === ''), 'the prompt is gone, and its PIN boxes are empty');
  check(!panel.sent.some((message) => message.action === 'loginVaultUnlocked') && !panel.statuses.includes('Signing in...'),
    'the late answer neither tells the worker the vault opened nor says "Signing in..."');
  worker.fireLongTimers();
  await pass;
}

async function bringOverStep() {
  console.log('\n--- the vault is open, and FSB 0.9.95\'s vault may still hold the login ---');
  const worker = startWorker({ local: { enableLogin: true } });
  const panel = startPanel(worker);
  panel.dispatch({ action: 'loginDetected', sessionId: SESSION, domain: 'example.com', fields: ['username', 'password'],
    canSave: true, createVault: false, vaultLocked: true, legacy: false, pinLength: 6, typeCanSave: true, retryAfterMs: 0, candidates: [] });
  const text = panel.text(panel.prompt());
  check(text.includes('Bring over your old logins?')
      && text.includes('Your old FSB vault may still hold logins for this site. Enter your vault PIN to move them into this vault.')
      && panel.text(panel.$('loginPromptUnlock')) === 'Move them'
      && !text.includes('Unlock your FSB vault') && !text.includes('It stays unlocked until you close the browser.'),
  'the step says it moves logins over from the old vault, not that it unlocks an open vault');
  panel.click('loginPromptTypeInstead');
  check(!!panel.$('loginPromptSave'), '"Type it instead" may still save, since the vault is open');
  panel.click('loginPromptSkip');
}

// ---- the agent loop: sign-in before each model turn -------------------------

// A session as ai/agent-loop.js runAgentIteration needs it, on the worker's
// own session object, with a provider that ends the run on its first turn.
function loopReady(worker) {
  // The provider bridge first, as the worker loads it: agent-loop.js calls
  // its executeViaBridge.
  require(path.join(ROOT, 'extension/ai/lattice-provider-bridge.js'));
  const loop = require(path.join(ROOT, 'extension/ai/agent-loop.js'));
  Object.assign(worker.session, {
    status: 'running',
    messages: [{ role: 'system', content: 'You drive a browser.' }, { role: 'user', content: 'Check my account' }],
    agentState: { iterationCount: 0, totalCost: 0, totalInputTokens: 0, totalOutputTokens: 0, startTime: Date.now() },
    tools: loop.getPublicTools(),
    providerConfig: {
      providerKey: 'xai',
      model: 'grok-test',
      providerInstance: { config: { keyField: 'apiKey' }, settings: { apiKey: 'test-key' }, model: 'grok-test', getEndpoint: () => 'test' },
    },
  });
  return loop;
}

// Runs one agent-loop iteration with fsbAutopilotSignIn as background.js
// passes it. The provider call goes over the Lattice bridge
// (chrome.runtime.sendMessage in this Node context), where its request is
// kept and answered with a closing text turn.
async function oneIteration(worker, loop, requests, whileRunning) {
  const saved = global.chrome;
  global.chrome = {
    runtime: {
      id: 'fsb-test',
      sendMessage: async (envelope) => {
        if (!envelope || envelope.type !== 'lattice-provider-execute') return undefined;
        requests.push(JSON.parse(JSON.stringify(envelope.requestBody)));
        return { ok: true, response: { rawResponse: { choices: [{ message: { role: 'assistant', content: 'Done.' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 1, completion_tokens: 1 } } } };
      },
    },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    tabs: { get: async (tabId) => ({ id: tabId, url: worker.h.tab.url }) },
  };
  try {
    const order = [];
    const iteration = loop.runAgentIteration(SESSION, {
      activeSessions: swContext.activeSessions,
      persistSession: async () => {},
      sendSessionStatus: async () => {},
      endSessionOverlays: async () => {},
      cleanupSession: async () => { order.push('cleanup'); },
      signInOnLoginPage: async (sessionId, session) => {
        order.push('sign-in');
        const note = await worker.bg.fsbAutopilotSignIn(sessionId, session);
        order.push('signed-in');
        return note;
      },
      hooks: null,
    });
    if (whileRunning) await whileRunning();
    await iteration;
    return order;
  } finally {
    global.chrome = saved;
  }
}

async function agentLoopSignIn() {
  console.log('\n--- the agent loop signs in before it asks the model ---');
  const LOOP = read('extension/ai/agent-loop.js');
  const iteration = namedFunction(LOOP, 'runAgentIteration');
  const step = iteration.indexOf('signInNote = await options.signInOnLoginPage(sessionId, session);');
  check(step > 0 && step < iteration.indexOf('response = await callProviderWithTools(')
      && step < iteration.indexOf('var turnMessages = buildTurnMessages(session);'),
    'runAgentIteration runs the sign-in step before it builds the turn and calls the provider');
  // A new run builds its options as loopOptions, which the next loop shares.
  check((BACKGROUND.match(/runAgentLoop\(sessionId, \{/g) || []).length === 1
      && (BACKGROUND.match(/runAgentLoop\(sessionId, loopOptions\);/g) || []).length === 1
      && /const loopOptions = \{[^}]*signInOnLoginPage: fsbAutopilotSignIn,/.test(BACKGROUND)
      && (BACKGROUND.match(/signInOnLoginPage: fsbAutopilotSignIn,/g) || []).length === 2,
    'both agent-loop starts in background.js (a new run and a follow-up) pass fsbAutopilotSignIn');
  check(!/startAutomationLoop|loopResolve/.test(HOOK), 'the hook itself no longer restarts the old loop: it says what happened');

  {
    // Auto-Login off: no page is touched.
    const worker = startWorker({ local: {} });
    check(await worker.bg.fsbAutopilotSignIn(SESSION, worker.session) === '' && worker.probes === 0 && worker.domReads === 0,
      'with Auto-Login off, nothing is read, not even whether there is a password box');
  }
  {
    const worker = startWorker({ local: { enableLogin: true } });
    startPanel(worker);
    await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
    worker.passwordBox = false;
    check(await worker.bg.fsbAutopilotSignIn(SESSION, worker.session) === '' && worker.probes === 1 && worker.domReads === 0
        && worker.pageFills.length === 0, 'a page with no password box costs one small probe and no page read');
    worker.passwordBox = true;
    const note = await worker.bg.fsbAutopilotSignIn(SESSION, worker.session);
    check(worker.pageFills.length === 1 && worker.pageFills[0].args[5] === SECRET && worker.domReads === 1,
      'on a login page it reads the page once and fills the saved login');
    check(/FSB filled the sign-in form on example\.com/.test(note) && /never shown to you/.test(note)
        && /Never ask for a password, PIN or one-time code in chat, and never type one\./.test(note) && holdsNone(note),
      'and tells the model it signed in, with no secret: ' + note);
    // The tab stayed on the sign-in URL (a two-step form, or a password the
    // site refused): one more try there, then none.
    const second = await worker.bg.fsbAutopilotSignIn(SESSION, worker.session);
    const third = await worker.bg.fsbAutopilotSignIn(SESSION, worker.session);
    check(second !== '' && third === '' && worker.pageFills.length === 2,
      'a page that stays put after a sign-in is filled once more, and then not again in this run');
  }
  {
    // A locked vault: the side panel asks for the PIN, then the next pass
    // fills, all before the model is asked.
    const worker = startWorker({ local: { enableLogin: true } });
    const panel = startPanel(worker);
    await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
    await worker.h.service.lock();
    const loop = loopReady(worker);
    const requests = [];
    const order = await oneIteration(worker, loop, requests, async () => {
      await waitForPrompt(worker, panel);
      check(requests.length === 0, 'while the side panel asks for the PIN, the model is not asked');
      panel.type('loginPromptPin', PIN);
      panel.click('loginPromptUnlock');
    });
    const turn = requests[0] ? JSON.stringify(requests[0]) : '';
    check(order[0] === 'sign-in' && order[1] === 'signed-in' && requests.length === 1 && worker.pageFills.length === 1
        && worker.pageFills[0].args[5] === SECRET, 'the vault unlocks, the login fills, and only then is the model asked');
    check(/FSB filled the sign-in form on example\.com/.test(turn) && holdsNone(requests),
      'the model\'s turn carries the note and no PIN or password');
  }
  {
    // The run stops while the side panel asks: cleanupSession settles the
    // prompt, the step ends, and the model is never asked.
    const worker = startWorker({ local: { enableLogin: true } });
    const panel = startPanel(worker);
    await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
    await worker.h.service.lock();
    const loop = loopReady(worker);
    const requests = [];
    const order = await oneIteration(worker, loop, requests, async () => {
      await waitForPrompt(worker, panel);
      worker.session.status = 'stopped';
      worker.bg.dropLoginPrompt(worker.session, SESSION);
    });
    check(JSON.stringify(order) === '["sign-in","signed-in"]' && requests.length === 0 && worker.pageFills.length === 0
        && !worker.bg.fsbLoginPromptWaiters.has(SESSION),
      'a run stopped while the side panel asks fills nothing and never calls the model');
  }
}

async function unlockClaimedButLocked() {
  console.log('\n--- "the vault opened" while it did not ---');
  const worker = startWorker({ local: { enableLogin: true } });
  startPanel(worker);
  await openVaultWithLogin(worker, 'https://example.com', { username: 'ann@example.com', password: SECRET });
  await worker.h.service.lock();
  const pass = worker.hookPass();
  await until(() => worker.sent('loginDetected').length === 1, 'the unlock prompt');
  worker.h.deliver({ action: 'loginVaultUnlocked', sessionId: SESSION }, sidePanelSender(worker));
  const outcome = await pass;
  await new Promise((resolve) => setTimeout(resolve, 10));
  check(outcome === 'continued' && worker.handled().includes(worker.h.tab.url) && worker.pageFills.length === 0,
    'the hook checks the vault itself: still locked, it asks no more on this page and leaves it to the AI');
}

// ---- the content script's fill (extension/content/actions.js) ---------------
// Every vault fill but the hook's own ends in fillCredentialFields or
// fillPaymentFields. They run here from the real file against a small fake
// DOM: elements with parents, attributes, labels, visibility, and a value
// setter on the input prototype.

const ACTIONS = read('extension/content/actions.js');

class FakeElement {
  constructor(attrs, parent, tagName) {
    this.attrs = Object.assign({}, attrs || {});
    this.parentElement = parent || null;
    this.tagName = tagName || 'div';
    this.visible = true;
  }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? String(this.attrs[name]) : null;
  }
  contains(other) {
    for (let node = other; node; node = node.parentElement) if (node === this) return true;
    return false;
  }
  // Tag names and [role="group"] only, which is all the fill code asks for.
  closest(selectors) {
    const wanted = selectors.split(',').map((entry) => entry.trim());
    for (let node = this; node; node = node.parentElement) {
      if (wanted.some((sel) => (sel === '[role="group"]' ? node.getAttribute('role') === 'group' : node.tagName === sel))) return node;
    }
    return null;
  }
  get offsetParent() { return this.visible ? (this.parentElement || {}) : null; }
}

function makeFillDom() {
  class HTMLInputElement extends FakeElement {
    get value() { return this._value || ''; }
    set value(next) { this._value = String(next); }
    get type() { return (this.getAttribute('type') || 'text').toLowerCase(); }
    get name() { return this.getAttribute('name') || ''; }
    get id() { return this.getAttribute('id') || ''; }
    get labels() { return this.labelText ? [{ textContent: this.labelText }] : []; }
    focus() {}
    dispatchEvent() { return true; }
  }
  class HTMLTextAreaElement extends HTMLInputElement {}
  const documentElement = new FakeElement({}, null, 'html');
  const body = new FakeElement({}, documentElement, 'body');
  const form = new FakeElement({ method: 'post' }, body, 'form');
  const inputs = [];
  const input = (attrs, parent, extra) => {
    const element = Object.assign(new HTMLInputElement(attrs, parent || form, 'input'), extra || {});
    inputs.push(element);
    return element;
  };
  const tools = {};
  const context = {
    tools,
    window: { location: { origin: 'https://example.com' } },
    document: { body, documentElement, querySelectorAll: () => inputs.slice() },
    HTMLInputElement,
    HTMLTextAreaElement,
    Event: class Event { constructor(type) { this.type = type; } },
    FSB: {
      inferElementPurpose(element) {
        if (element.type === 'password') return { role: 'credential-input', intent: 'password' };
        if (element.purpose === 'username') return { role: 'credential-input', intent: 'username' };
        return null;
      },
    },
  };
  vm.runInNewContext(between(ACTIONS, '  const OTP_FIELD_PATTERN', '  tools.fillPaymentFields = '), context, { filename: 'extension/content/actions.js' });
  const fill = (params) => tools.fillCredentialFields(Object.assign({ expectedOrigin: 'https://example.com' }, params));
  return { form, input, fill, wrapper: (parent) => new FakeElement({}, parent || form) };
}

async function contentFill() {
  console.log('\n--- the content script\'s fill ---');
  const loadFillTools = (origin) => {
    const domReads = { count: 0 };
    const context = {
      tools: {},
      window: { location: { origin } },
      document: { querySelectorAll: () => { domReads.count += 1; return []; } },
      FSB: { inferElementPurpose: () => null },
    };
    vm.runInNewContext(between(ACTIONS, '  const OTP_FIELD_PATTERN', '  FSB.clickAtCoordinates = clickAtCoordinates;'), context);
    return { tools: context.tools, domReads };
  };
  {
    const { tools, domReads } = loadFillTools('https://evil.test');
    const result = await tools.fillCredentialFields({ username: 'alice', password: SECRET, expectedOrigin: 'https://example.com' });
    check(result.errorCode === 'page_changed' && domReads.count === 0, 'a login meant for another origin is refused before the page is read');
  }
  {
    const { tools, domReads } = loadFillTools('https://shop.test:8443');
    const result = await tools.fillPaymentFields({ cardNumber: '4111111111111111', expectedOrigin: 'https://shop.test' });
    check(result.errorCode === 'merchant_changed' && domReads.count === 0, 'a card meant for another origin (another port) is refused before the page is read');
  }
  {
    const { tools, domReads } = loadFillTools('https://example.com');
    const login = await tools.fillCredentialFields({ password: SECRET });
    const card = await tools.fillPaymentFields({ cardNumber: '4111111111111111' });
    check(login.errorCode === 'page_changed' && card.errorCode === 'merchant_changed' && domReads.count === 0, 'a fill without an origin is refused');
  }
  {
    const { tools, domReads } = loadFillTools('https://example.com');
    const login = await tools.fillCredentialFields({ password: SECRET, expectedOrigin: 'https://example.com' });
    const pay = await tools.fillPaymentFields({ cardNumber: '4111111111111111', expectedOrigin: 'https://example.com' });
    check(/No login fields/.test(login.error) && /No payment fields/.test(pay.error) && domReads.count === 2, 'the matching origin reaches the field search');
  }
  {
    const dom = makeFillDom();
    const user = dom.input({ type: 'email', name: 'email' }, dom.form, { purpose: 'username' });
    const pass = dom.input({ type: 'password', name: 'passcode' }, dom.form, { labelText: 'Passcode' });
    const result = await dom.fill({ username: 'alice', password: SECRET });
    check(result.success === true && JSON.stringify(Array.from(result.filled)) === '["username","password"]' && user.value === 'alice' && pass.value === SECRET,
      'a password box labelled "Passcode" gets the password when there is no code');
  }
  {
    const dom = makeFillDom();
    const pass = dom.input({ type: 'password', name: 'security_code', autocomplete: 'current-password' });
    const result = await dom.fill({ password: SECRET, oneTimeCode: '123456' });
    check(result.success === true && pass.value === SECRET && result.fieldsFound.oneTimeCode === false,
      'autocomplete="current-password" keeps a "Security code" box a password box, and the code never goes in it');
  }
  {
    const dom = makeFillDom();
    const code = dom.input({ type: 'text', name: 'code', autocomplete: 'one-time-code' });
    const result = await dom.fill({ oneTimeCode: '123456' });
    check(JSON.stringify(Array.from(result.filled)) === '["one-time-code"]' && code.value === '123456', 'an autocomplete="one-time-code" field gets the code');
  }
  {
    const dom = makeFillDom();
    const group = dom.wrapper();
    const boxes = Array.from({ length: 6 }, () => dom.input({ type: 'text', maxlength: '1' }, dom.wrapper(group)));
    const result = await dom.fill({ oneTimeCode: '123456' });
    check(JSON.stringify(Array.from(result.filled)) === '["one-time-code"]' && boxes.map((box) => box.value).join('') === '123456',
      'split code boxes that each sit in their own wrapper get the code');
  }
  {
    const dom = makeFillDom();
    const group = dom.wrapper();
    const boxes = Array.from({ length: 6 }, () => dom.input({ type: 'tel', maxlength: '1' }, group));
    const result = await dom.fill({ oneTimeCode: '654321' });
    check(JSON.stringify(Array.from(result.filled)) === '["one-time-code"]' && boxes.map((box) => box.value).join('') === '654321',
      'split code boxes that are siblings get the code');
  }
}

async function executorCases() {
  console.log('\n--- the executor\'s fill_credential case uses the FSB vault ---');
  const makeResultSrc = EXECUTOR.slice(EXECUTOR.indexOf('function makeResult('), EXECUTOR.indexOf('function buildAutopilotTriggerParams('));
  const senderStart = EXECUTOR.indexOf('function sendVaultFillMessage(');
  const senderSrc = EXECUTOR.slice(senderStart, EXECUTOR.indexOf('\n}\n', senderStart) + 3);
  const credStart = EXECUTOR.indexOf("      case 'fill_credential': {");
  const credEnd = EXECUTOR.indexOf('      default: {', credStart);
  check(credStart > 0 && credEnd > credStart, 'the case is found in tool-executor.js');
  const run = (cases, vaultFill) => {
    const context = {
      chrome: { tabs: { sendMessage: async () => ({}) } },
      fsbVaultFill: vaultFill,
    };
    context.globalThis = context;
    const fn = vm.runInNewContext(
      `${makeResultSrc}\n${senderSrc}\n(async function (tool, params, tabId, dataHandler) { switch (tool.name) {\n${cases}\n} })`, context);
    return { call: (name, params) => fn({ name }, params, 5, null) };
  };
  const credCase = EXECUTOR.slice(credStart, credEnd);
  const calls = [];
  const candidates = [{ id: 'a'.repeat(32), title: 'Personal', username: 'me', group: 'FSB' }, { id: 'b'.repeat(32), title: 'Work', username: 'me@work', group: 'Work' }];
  const cred = run(credCase, {
    async fillLoginInTab(tabId, options, send) {
      calls.push({ tabId, options: JSON.parse(JSON.stringify(options)), sender: send && send.name });
      return options.itemId ? { success: true, credentialId: options.itemId, site: 'example.com', filled: ['password'] }
        : { success: false, errorCode: 'multiple_credentials', error: 'pick one', candidates };
    },
  });
  const ambiguous = await cred.call('fill_credential', {});
  check(calls[0].tabId === 5 && calls[0].options.requireUnique === true && !('askUser' in calls[0].options)
      && ambiguous.success === false && ambiguous.result.errorCode === 'multiple_credentials'
      && JSON.stringify(ambiguous.result.candidates) === JSON.stringify(candidates),
    'fill_credential asks the vault for a unique login, asks nothing on the page, and returns candidates');
  check(senderStart > 0 && calls[0].sender === 'sendVaultFillMessage',
    'its fill reaches the page through sendVaultFillMessage, which injects FSB\'s content script first');
  const picked = await cred.call('fill_credential', { credential_id: 'b'.repeat(32) });
  check(calls[1].options.itemId === 'b'.repeat(32) && picked.success === true && picked.result.candidates === undefined,
    'credential_id picks one');
  const missing = await run(credCase, null).call('fill_credential', {});
  check(missing.success === false && /FSB vault/.test(missing.error), 'without the vault, it says the vault is not available');
}

(async () => {
  const sections = [sourceChecks, freshInstall, lockedVault, oldVaultPin, typedSaveIntoOpenVault, noVaultYet, lockedTyping,
    skipAutoSubmitAndChooser, senders, promptEndsMidUnlock, bringOverStep, unlockClaimedButLocked, agentLoopSignIn, contentFill, executorCases];
  for (const section of sections) {
    try {
      await section();
    } catch (error) {
      failed += 1;
      console.error('  FAIL:', section.name, 'threw:', error && error.stack ? error.stack : error);
    }
  }
  console.log(`\nvault-autopilot-login: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
