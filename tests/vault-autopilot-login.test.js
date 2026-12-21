'use strict';

/**
 * Autopilot sign-in from the FSB vault.
 *
 * fsbAutopilotSignIn (extension/background.js), the step the agent loop runs
 * before each model turn (Tools.signIn in extension/ai/loop-tools.js), runs
 * from its own source with the page messenger and hooks of
 * extension/ai/tool-executor.js, over the real fill layer and vault service
 * (tests/helpers/vault-fill-harness.js) and the real settings reader
 * (extension/config/config.js). The user answers in FSB's sheet on the page
 * (ui/credential-sheet.html), here its port.
 *
 *   1. On a fresh install Enable Auto-Login is off and the step does nothing;
 *      the first login saved turns it on, and the next login page fills.
 *   2. A page with no empty password box costs one small probe.
 *   3. A login fills and the model gets a note with no secret, which says that
 *      it has to press the sign-in button itself. FSB presses none.
 *   4. The sheet asks for the vault PIN (FSB 0.9.95's own, too), for a login
 *      to type and save, and for one of several saved logins: a choice counts
 *      0.7 seconds after the list is shown, and only for a login on it.
 *   5. A page is asked about once, filled at most twice, and read again when
 *      it moved before the fill. An https login never fills an http page.
 *   6. A run that stops closes the sheet at once, and nothing is filled. The
 *      time the user took is given back to the run, except to one an MCP
 *      client waits for.
 *   7. No PIN, password or typed value is in a pill state, a log line, the
 *      note or a sheet message.
 *   8. The executor's fill_credential case uses the FSB vault (fsbVaultFill).
 *      Autopilot's card tools have their own suite,
 *      tests/vault-autopilot-cards.test.js.
 *   9. The content script's fills, where every vault fill ends: values for
 *      another origin are refused before the page is read, and passwords and
 *      one-time codes go into the right fields.
 *
 * Run: node tests/vault-autopilot-login.test.js
 */

const path = require('path');
const vm = require('vm');
const { makeHarness, plain, idle, read, swContext } = require('./helpers/vault-fill-harness');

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
const EXECUTOR = read('extension/ai/tool-executor.js');
const MIXED = JSON.parse(read('tests/fixtures/legacy-vault/mixed-vault.json'));

const PIN = '913572';
const NEW_PIN = '135790';
const SECRET = 'Tr0ub4dor-vault-77';
const TYPED_SECRET = 'Typed-only-pass-41';
const SECRETS = [PIN, NEW_PIN, SECRET, TYPED_SECRET, MIXED.secret, 'correct horse battery staple'];

// A secret counts only where it stands on its own: random hex ids may hold
// a short run of the same digits.
function holdsNone(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return SECRETS.every((secret) => {
    const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return !new RegExp('(^|[^0-9a-f])' + escaped + '($|[^0-9a-f])', 'i').test(text);
  });
}

async function until(condition, label) {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > 15000) throw new Error('timed out waiting for ' + label);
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

// The sign-in step and what it uses, as the worker has them. The sheet's
// messenger comes from tool-executor.js, which background.js loads first.
vm.runInContext(read('extension/config/config.js'), swContext, { filename: 'extension/config/config.js' });
const signInStep = vm.runInContext(`(function () {
${constLine(EXECUTOR, 'AUTOPILOT_VAULT_PROTOCOL')}
${namedFunction(EXECUTOR, 'sendVaultFillMessage')}
${namedFunction(EXECUTOR, 'autopilotVaultHooks')}
${constLine(BACKGROUND, 'FSB_SIGN_IN_PASSES')}
${constLine(BACKGROUND, 'FSB_SIGN_INS_PER_PAGE')}
${namedFunction(BACKGROUND, 'fsbLoginPageProbe')}
${namedFunction(BACKGROUND, 'fsbAutopilotSignIn')}
return fsbAutopilotSignIn;
})()`, swContext, { filename: 'extension/background.js (sign-in)' });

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

const SESSION = 'session-1';

/**
 * The worker for one scenario: the vault harness, plus what the sign-in step
 * needs from background.js's world. options go to makeHarness.
 */
function startWorker(options) {
  const h = makeHarness(options);
  const chrome = h.chrome;
  const worker = { h, logs: [], keys: [], probes: 0, passwordBox: true };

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

  // The probe: is there an empty password box on the tab's page?
  chrome.scripting = {
    async executeScript(details) {
      worker.probes += 1;
      worker.probe = details;
      return [{ result: { url: h.tab.url, passwordBox: worker.passwordBox } }];
    },
  };
  // The page: its pill (which opens the sheet) and its fields.
  chrome.tabs.sendMessage = async (tabId, message) => (message.action === 'vaultPill'
    ? h.hooks.status(message.state)
    : h.send(tabId, message));

  worker.session = { tabId: h.TAB, task: 'Check my account', status: 'running' };
  const log = (level) => (...args) => worker.logs.push([level, plain(args)]);
  Object.assign(swContext, {
    fsbVaultFill: h.fill,
    fsbActionIcon: { setAsking: (tabId, on) => worker.keys.push(on) },
    ensureContentScriptInjected: async () => true,
    automationLogger: { info: log('info'), debug: log('debug'), warn: log('warn'), error: log('error') },
    activeSessions: new Map([[SESSION, worker.session]]),
    isSessionTerminating: (id) => !swContext.activeSessions.get(id) || swContext.activeSessions.get(id).status !== 'running',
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

  worker.signIn = (given) => signInStep(SESSION, worker.session, given || {});
  // A step that asks: { note (a promise), sheet }, once the sheet is up.
  worker.asks = async (given) => {
    const before = h.phases().filter((phase) => phase === 'ask').length;
    const note = worker.signIn(given);
    await until(() => h.phases().filter((phase) => phase === 'ask').length > before, 'the sheet');
    const sheet = h.openSheet();
    await sheet.ready();
    worker.sheets = (worker.sheets || []).concat(sheet);
    return { note, sheet };
  };
  worker.handled = () => Array.from(worker.session._loginHandledForUrl || []);
  worker.filled = () => h.fills.map((entry) => entry.message.params);
  // Everything that left the worker, except the fills themselves.
  worker.said = () => ({ pills: h.pills, logs: worker.logs, sheets: (worker.sheets || []).map((sheet) => sheet.messages) });
  return worker;
}

async function withLogin(options, site) {
  const worker = startWorker(Object.assign({ local: { enableLogin: true } }, options || {}));
  await worker.h.setupVault(PIN);
  const saved = await worker.h.saveLogin(site || 'https://example.com', { title: 'Example', username: 'ann@example.com', password: SECRET });
  worker.id = saved.id;
  return worker;
}

// ---- the checks ------------------------------------------------------------------

async function freshInstall() {
  console.log('\n--- a fresh install: Auto-Login turns on at the first saved login ---');
  const settings = await freshInstallSettings();
  check(settings.enableLogin === false, 'a fresh install stores Enable Auto-Login off');
  const worker = startWorker({ local: settings });
  check(await worker.signIn() === '' && worker.probes === 0 && worker.h.vaultCalls.length === 0 && worker.h.pills.length === 0,
    'with Auto-Login off nothing is read, not even whether there is a password box, and nothing is asked');

  await worker.h.setupVault(PIN);
  const saved = await worker.h.saveLogin('https://example.com', { title: 'Example', username: 'ann@example.com', password: SECRET });
  check(saved.ok && saved.turnedOn.includes('enableLogin') && worker.h.chrome.storage.local.data.get('enableLogin') === true,
    'the first saved login turns Enable Auto-Login on');
  const note = await worker.signIn();
  const fill = worker.filled()[0];
  check(note && fill.username === 'ann@example.com' && fill.password === SECRET && fill.expectedOrigin === 'https://example.com',
    'the next login page fills from the vault at once, pinned to its origin');
  check(JSON.stringify(worker.h.phases()) === '["checking","signing_vault","filled_vault"]' && worker.keys.every((on) => on === false),
    'the page says "Signing in", then "Filled", and nobody was asked');
}

async function savedLogin() {
  console.log('\n--- a saved login fills, and the model presses the button ---');
  const worker = await withLogin();
  worker.passwordBox = false;
  check(await worker.signIn() === '' && worker.probes === 1 && worker.h.pills.length === 0 && worker.h.scans.length === 0,
    'a page with no empty password box costs one small probe, and the pill says nothing');
  check(JSON.stringify(plain(worker.probe.target)) === JSON.stringify({ tabId: worker.h.TAB, frameIds: [0] }), 'the probe reads the top frame only');
  worker.passwordBox = true;
  const note = await worker.signIn();
  check(/FSB filled the sign-in form on example\.com/.test(note) && /never shown to you/.test(note)
      && /FSB did not press the sign-in button: click it once/.test(note)
      && /Never ask for a password, PIN or one-time code in chat, and never type one\./.test(note) && holdsNone(note),
    'the model is told that the form is filled, with no secret, and to click the button once: ' + note);
  check(worker.h.fills.length === 1 && worker.h.fills[0].message.tool === 'fillCredentialFields', 'FSB sends the fill and no click');
  // The tab stayed on the sign-in URL (a two-step form, or a password the
  // site refused): one more try there, then none.
  const second = await worker.signIn();
  const third = await worker.signIn();
  check(second !== '' && third === '' && worker.h.fills.length === 2, 'a page that stays put is filled once more, and then not again in this run');
  worker.h.tab.url = 'https://example.com/login/again';
  check(await worker.signIn() !== '' && worker.h.fills.length === 3, 'another page is');
  check(holdsNone(worker.said()), 'no PIN or password is in a pill state or a log line');
}

async function lockedVault() {
  console.log('\n--- a locked vault asks for its PIN on the page ---');
  const worker = await withLogin();
  await worker.h.service.lock();
  const { note, sheet } = await worker.asks();
  const init = sheet.last();
  check(init.type === 'init' && init.mode === 'unlock' && init.site === 'example.com' && init.pinLength === 6 && init.client === '',
    'the sheet asks for the PIN, names the site, and names no app: it is FSB\'s own run');
  check(worker.keys[worker.keys.length - 1] === true, 'the toolbar icon carries the key while it asks');
  await sheet.post({ type: 'unlock', pin: '000000' });
  check(sheet.last().type === 'unlock_failed' && sheet.last().attemptsLeft === 4, 'a wrong PIN says how many tries are left');
  await sheet.post({ type: 'unlock', pin: PIN });
  check((await note).includes('FSB filled the sign-in form') && worker.filled()[0].password === SECRET && sheet.closed,
    'the right one opens the vault and fills the login');
  check(worker.keys[worker.keys.length - 1] === false, 'and the key is gone');
  check(holdsNone(worker.said()) && holdsNone(await note), 'the PIN is in no message, log line or note');

  const old = startWorker({ fixture: MIXED, local: { enableLogin: true } });
  const asked = await old.asks();
  check(asked.sheet.last().mode === 'unlock' && asked.sheet.last().legacy === true && asked.sheet.last().pinLength === 4,
    'FSB 0.9.95\'s vault asks for its own PIN, of its own length');
  await asked.sheet.post({ type: 'unlock', pin: MIXED.secret });
  check((await asked.note) !== '' && old.filled()[0].password === 'correct horse battery staple', 'and its login fills');
  check(holdsNone(old.said()), 'with no secret in a message or log line');
}

async function typedLogin() {
  console.log('\n--- nothing saved: the user types a login on the page ---');
  const worker = await withLogin({ tabUrl: 'https://other.example/login' });
  const { note, sheet } = await worker.asks();
  check(sheet.last().mode === 'type' && sheet.last().canSave === true, 'the sheet asks for the login, and offers to save it');
  await sheet.post({ type: 'submit', username: 'bo@other.example', password: TYPED_SECRET, save: true });
  check(/FSB filled the sign-in form on other\.example/.test(await note) && worker.filled()[0].password === TYPED_SECRET
      && worker.filled()[0].expectedOrigin === 'https://other.example', 'it fills, and the model gets the same note');
  const found = plain(await worker.h.service.resolveLogin('https://other.example/login', { requireUnique: true }));
  check(found.ok && found.login.username === 'bo@other.example', 'and is saved');
  check(holdsNone(worker.said()) && holdsNone(await note), 'what was typed is in no pill state, log line, note or sheet message');

  const first = startWorker({ local: { enableLogin: true } });
  const made = await first.asks();
  await made.sheet.post({ type: 'submit', username: 'ann@example.com', password: TYPED_SECRET, save: true });
  check(made.sheet.last().mode === 'create', 'with no vault yet, saving asks for a new PIN');
  await made.sheet.post({ type: 'create', pin: NEW_PIN });
  check((await made.note) !== '' && plain(await first.h.service.status()).counts.logins === 1 && holdsNone(first.said()), 'and makes the vault, with the login in it');

  const no = await withLogin({ tabUrl: 'https://other.example/login' });
  const declined = await no.asks();
  await declined.sheet.post({ type: 'cancel' });
  check(await declined.note === '' && no.h.fills.length === 0 && no.handled().includes('https://other.example/login'),
    'Cancel fills nothing, and the model is told nothing');
  const probes = no.probes;
  check(await no.signIn() === '' && no.h.phases().filter((phase) => phase === 'ask').length === 1 && no.probes === probes + 1,
    'the page is not asked about again in this run');
}

async function severalLogins() {
  console.log('\n--- several saved logins: the user picks one on the page ---');
  const worker = await withLogin();
  const work = await worker.h.saveLogin('https://example.com', { title: 'Work', username: 'ann@work.example', password: TYPED_SECRET });
  const { note, sheet } = await worker.asks();
  const init = sheet.last();
  check(init.mode === 'choose' && init.logins.length === 2 && init.logins.every((login) => Object.keys(login).sort().join() === 'group,id,title,username')
      && holdsNone(init), 'the sheet lists them by title, user name and group, and nothing else');
  await sheet.post({ type: 'choose', itemId: work.id });
  check(sheet.last().type === 'refused' && sheet.last().errorCode === 'not_armed' && worker.h.fills.length === 0, 'a choice in the list\'s first 0.7 seconds does not count');
  await worker.h.advance(700);
  await sheet.post({ type: 'choose', itemId: 'f'.repeat(32) });
  check(sheet.last().errorCode === 'invalid_request' && worker.h.fills.length === 0, 'nor does a login that is not on it');
  await sheet.post({ type: 'choose', itemId: work.id });
  check((await note) !== '' && worker.filled().length === 1 && worker.filled()[0].password === TYPED_SECRET && sheet.closed, 'the chosen login fills');
  check(holdsNone(worker.said()), 'and no password was in the list or a log line');

  const locked = await withLogin();
  await locked.h.saveLogin('https://example.com', { title: 'Work', username: 'ann@work.example', password: TYPED_SECRET });
  await locked.h.service.lock();
  const asked = await locked.asks();
  await asked.sheet.post({ type: 'unlock', pin: PIN });
  check(asked.sheet.last().type === 'mode' && asked.sheet.last().mode === 'choose' && asked.sheet.last().logins.length === 2,
    'a locked vault asks for the PIN first, then which login');
  await asked.sheet.post({ type: 'choose', itemId: locked.id });
  check(asked.sheet.last().errorCode === 'not_armed', 'and its list waits 0.7 seconds too, so the click on Unlock cannot choose');
  await asked.sheet.post({ type: 'type_instead' });
  check(asked.sheet.last().mode === 'type' && asked.sheet.last().canSave === false, 'typing another login instead saves nothing beside them');
  await asked.sheet.post({ type: 'submit', username: 'third@example.com', password: 'Third-login-pass-9', save: true });
  check((await asked.note) !== '' && locked.filled()[0].username === 'third@example.com' && plain(await locked.h.service.listLogins()).logins.length === 2,
    'it fills, and the vault still holds two');
}

async function movedAndHttp() {
  console.log('\n--- pages that moved, and http pages ---');
  const worker = await withLogin();
  // The tab goes elsewhere between the vault's answer and the fill, once.
  worker.h.tab.onGet = (gets) => { if (gets === 2) worker.h.tab.url = 'https://example.org/login'; };
  const { note, sheet } = await worker.asks();
  check(worker.h.fills.length === 0 && worker.probes === 2 && sheet.last().site === 'example.org',
    'a tab that moved before the fill gets nothing; the new page is read and asked about');
  await sheet.post({ type: 'cancel' });
  await note;
  check(!worker.handled().includes('https://example.com/login'), 'and the page it left is not marked as done');

  const http = await withLogin({ tabUrl: 'http://example.com/login' });
  check(await http.signIn() === '' && http.h.fills.length === 0 && http.h.phases().indexOf('ask') < 0,
    'a login saved for https is not filled or offered on an http page');

  const stuck = await withLogin({ sheetShown: false });
  await stuck.h.service.lock();
  check(await stuck.signIn() === '' && stuck.h.fills.length === 0 && stuck.handled().length === 1, 'a page that cannot show the sheet is left to the model at once');
}

// ---- the agent loop: sign-in before each model turn -------------------------

const Tools = require(path.join(ROOT, 'extension/ai/loop-tools.js'));

// Runs the loop's own step (Tools.signIn), which the loop awaits before each
// model call and which says whether the run goes on.
function loopRun(worker, source) {
  const controller = new AbortController();
  const run = {
    sessionId: SESSION, session: worker.session, history: [], signal: controller.signal,
    deadline: Date.now() + 600000, hardDeadline: Date.now() + 900000,
    stopped: () => controller.signal.aborted || worker.session.status !== 'running',
    stop: () => { worker.session.status = 'stopped'; controller.abort(); },
    options: { source, signInOnLoginPage: (sessionId, session, given) => signInStep(sessionId, session, given) },
  };
  return run;
}

async function agentLoop() {
  console.log('\n--- the agent loop signs in before it asks the model ---');
  check((BACKGROUND.match(/signInOnLoginPage: fsbAutopilotSignIn,/g) || []).length === 1, 'background.js passes the step to every autopilot run');
  for (const engine of ['agent-loop-next.js', 'agent-loop-pi.js']) {
    const file = path.join(ROOT, 'extension/ai', engine);
    if (!require('fs').existsSync(file)) continue;
    check(/await Tools\.signIn\(run\)/.test(read('extension/ai/' + engine)), engine + ' runs it');
  }

  for (const source of ['headsup', 'mcp']) {
    const worker = await withLogin();
    await worker.h.service.lock();
    const run = loopRun(worker, source);
    const [deadline, hard] = [run.deadline, run.hardDeadline];
    const step = Tools.signIn(run);
    await until(() => worker.h.lastAsk(), 'the sheet');
    check(run.history.length === 0 && run.askedAt > 0, 'while the sheet asks, the model is not asked');
    const sheet = worker.h.openSheet();
    await sheet.ready();
    await new Promise((resolve) => setTimeout(resolve, 60));
    await sheet.post({ type: 'unlock', pin: PIN });
    check(await step === true && run.history.length === 1 && /FSB filled the sign-in form/.test(JSON.stringify(run.history)) && holdsNone(run.history),
      'then its turn carries the note, and no secret');
    const given = run.deadline - deadline;
    check(source === 'mcp' ? given === 0 : given >= 50 && run.hardDeadline - hard === given,
      source === 'mcp' ? 'a run an MCP client waits for gets no time back' : 'the time the user took does not count against the run (' + given + ' ms)');
    check(!run.askedAt, 'and the wait is over');
  }

  const worker = await withLogin();
  await worker.h.service.lock();
  const run = loopRun(worker, 'headsup');
  const step = Tools.signIn(run);
  await until(() => worker.h.lastAsk(), 'the sheet');
  const sheet = worker.h.openSheet();
  await sheet.ready();
  run.stop();
  check(await step === false, 'a run stopped while the sheet asks ends its step at once');
  await idle();
  check(sheet.closed && worker.h.phases().slice(-1)[0] === 'exit' && !worker.h.fill.sheetOpenOn(worker.h.TAB), 'the sheet closes with it');
  await sheet.post({ type: 'unlock', pin: PIN });
  check(worker.h.fills.length === 0 && run.history.length === 0 && plain(await worker.h.service.status()).state === 'locked', 'nothing is filled, and the vault stays locked');

  const late = await withLogin();
  const release = late.h.holdSend();
  const filling = late.signIn();
  await until(() => late.h.fills.length === 1, 'the fill');
  late.session.status = 'stopped';
  release();
  check(await filling === '', 'a run that stopped during the fill gets no note');
}

// ---- the content script's fill (extension/content/actions.js) ---------------
// Every vault fill ends in fillCredentialFields or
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
  const sections = [freshInstall, savedLogin, lockedVault, typedLogin, severalLogins, movedAndHttp, agentLoop, contentFill, executorCases];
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
