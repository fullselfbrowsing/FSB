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
 *   8. The model's own login tools, list_credentials and fill_credential
 *      (tool-executor.js executeVaultToolForAutopilot): offered and answered
 *      only while Auto-Login is on, for the logins of the current site only.
 *      They sign in step by step with one account, and share the step's
 *      limits: two passwords a page, and no second question where the user
 *      said no. The card tools have their own suite,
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
const { readWorkerSource } = require('./helpers/worker-source.js');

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
const BACKGROUND = readWorkerSource();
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
const signIn = vm.runInContext(`(function () {
${constLine(EXECUTOR, 'AUTOPILOT_VAULT_PROTOCOL')}
${namedFunction(EXECUTOR, 'makeResult')}
${between(EXECUTOR, 'const VAULT_NEVER_IN_CHAT', '/**')}
${namedFunction(EXECUTOR, 'autopilotVaultSettingOn')}
${namedFunction(EXECUTOR, 'executeVaultToolForAutopilot')}
${namedFunction(EXECUTOR, 'sendVaultFillMessage')}
${namedFunction(EXECUTOR, 'autopilotVaultHooks')}
${constLine(BACKGROUND, 'FSB_SIGN_IN_PASSES')}
${constLine(BACKGROUND, 'FSB_SIGN_INS_PER_PAGE')}
${constLine(BACKGROUND, 'FSB_SIGN_IN_SECRETS')}
${namedFunction(BACKGROUND, 'fsbLoginPageProbe')}
${namedFunction(BACKGROUND, 'fsbAutopilotSignIns')}
${namedFunction(BACKGROUND, 'fsbAutopilotSignIn')}
const tools = ${JSON.stringify(require('../extension/ai/tool-definitions.js').AUTOPILOT_VAULT_TOOLS)};
const tool = (name, params, tabId, options) => executeVaultToolForAutopilot(tools.find((entry) => entry.name === name), params, tabId, options);
return {
  step: fsbAutopilotSignIn,
  record: fsbAutopilotSignIns,
  tool,
  withoutVault: async (name) => {
    const vault = globalThis.fsbVaultFill;
    globalThis.fsbVaultFill = null;
    try { return await tool(name, {}, 1, {}); } finally { globalThis.fsbVaultFill = vault; }
  },
};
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
  const worker = { h, logs: [], keys: [], probes: 0, passwordBox: true, password: undefined };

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
      return [{ result: { url: h.tab.url, passwordBox: worker.passwordBox, password: worker.password } }];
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

  worker.signIn = (given) => signIn.step(SESSION, worker.session, given || {});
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
    options: { source, signInOnLoginPage: (sessionId, session, given) => signIn.step(sessionId, session, given) },
  };
  return run;
}

async function agentLoop() {
  console.log('\n--- the agent loop signs in before it asks the model ---');
  check((BACKGROUND.match(/signInOnLoginPage: fsbAutopilotSignIn,/g) || []).length === 1, 'background.js passes the step to every autopilot run');
  check(/await Tools\.signIn\(run\)/.test(read('extension/ai/agent-loop-pi.js')), 'agent-loop-pi.js runs it');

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

// ---- the model's own login tools (extension/ai/tool-executor.js) -------------

const CREDENTIAL = (id, title, username, more) => Object.assign({ id, title, username, group: 'FSB', hasOneTimeCode: false }, more || {});

// What the page shows, for the page reader: fields by role, and the step.
const page = (step, ...roles) => ({
  success: true, layout: 'L1', step, needsPerson: [],
  fields: roles.map((role) => ({ slot: role + '#0', role, secret: role !== 'username' })),
});
// The page's answer to such a fill: every field it was given.
const typedAll = (params) => (params.fields
  ? { success: true, filled: params.fields.map((field) => field.report) }
  : { success: true, filled: ['username', 'password', 'oneTimeCode'].filter((key) => params[key]).map((key) => (key === 'oneTimeCode' ? 'one-time-code' : key)) });

/** withLogin, with the model's tools: worker.tool(name, params), and worker.show(url, step, ...roles) for the page. */
async function withTools(options, site) {
  let shown = page('combined', 'username', 'password');
  const worker = await withLogin(Object.assign({ scanReply: () => shown, fillReply: typedAll }, options || {}), site);
  worker.results = [];
  worker.show = (url, step, ...roles) => {
    worker.h.tab.url = url;
    shown = page(step, ...roles);
    worker.passwordBox = worker.password = roles.includes('password');
  };
  worker.shown = () => shown;
  worker.unreadable = () => { shown = null; };
  worker.tool = async (name, params) => {
    const result = plain(await signIn.tool(name, params || {}, worker.h.TAB, { signIns: signIn.record(worker.session) }));
    worker.results.push(result);
    return result;
  };
  worker.toolAsks = async (name, params) => {
    const before = worker.h.phases().filter((phase) => phase === 'ask').length;
    const result = worker.tool(name, params);
    await until(() => worker.h.phases().filter((phase) => phase === 'ask').length > before, 'the sheet');
    const sheet = worker.h.openSheet();
    await sheet.ready();
    worker.sheets = (worker.sheets || []).concat(sheet);
    return { result, sheet };
  };
  worker.asked = () => worker.h.phases().filter((phase) => phase === 'ask').length;
  // The values the page got, by field.
  worker.typed = () => worker.filled().map((params) => (params.fields || []).reduce((out, field) => Object.assign(out, { [field.report]: field.value }), {}));
  return worker;
}

async function loginList() {
  console.log('\n--- list_credentials: the logins of this site, and no others ---');
  const worker = await withTools();
  await worker.h.saveLogin('https://bank.example', { title: 'Bank', username: 'ann@bank.example', password: TYPED_SECRET });
  const listed = await worker.tool('list_credentials');
  check(listed.success && JSON.stringify(listed.result) === JSON.stringify({ credentials: [CREDENTIAL(worker.id, 'Example', 'ann@example.com')] }),
    'the login for this site, by id, title, user name and group; the bank\'s is not mentioned: ' + JSON.stringify(listed.result));
  const all = plain(await worker.h.fill.listLogins());
  check(all.success && all.credentials.length === 2, 'an MCP client still gets the whole list');
  worker.h.tab.url = 'https://nothing.example/';
  check(JSON.stringify((await worker.tool('list_credentials')).result) === '{"credentials":[]}', 'a site with nothing saved gives an empty list');
  worker.h.tab.url = 'chrome://settings/';
  check((await worker.tool('list_credentials')).success === false, 'a browser page gives no list');
  worker.h.tab.url = 'https://example.com/login';
  await worker.h.service.lock();
  const locked = await worker.tool('list_credentials');
  check(!locked.success && locked.result.errorCode === 'vault_locked' && /Call fill_credential on the sign-in page/.test(locked.error) && worker.asked() === 0,
    'a locked vault lists nothing, asks nothing, and says which tool asks');
  check(worker.h.fills.length === 0 && holdsNone(worker.results), 'nothing is filled by a list, and it holds no secret');
}

async function loginSteps() {
  console.log('\n--- fill_credential: the email, then the password, then the code ---');
  const worker = await withTools();
  const work = await worker.h.saveLogin('https://example.com', { title: 'Work', username: 'ann@work.example', password: TYPED_SECRET, otp: 'JBSWY3DPEHPK3PXP' });
  worker.show('https://example.com/login', 'identifier', 'username');
  check(await worker.signIn() === '' && worker.asked() === 0, 'the step before a turn leaves an email page alone');
  const { result, sheet } = await worker.toolAsks('fill_credential');
  check(sheet.last().mode === 'choose' && sheet.last().logins.length === 2, 'with two logins, the user picks one on the page');
  await worker.h.advance(700);
  await sheet.post({ type: 'choose', itemId: work.id });
  const first = await result;
  check(first.success && first.result.credentialId === work.id && first.result.site === 'example.com' && first.result.step === 'identifier'
      && JSON.stringify(first.result.filled) === '["username"]' && /FSB did not press the sign-in button: click it once/.test(first.result.next),
    'the email is filled, and the model is told what went in and to press the button: ' + JSON.stringify(first.result));
  worker.show('https://example.com/login/password', 'secret', 'password');
  const note = await worker.signIn();
  check(/FSB filled the sign-in form/.test(note) && worker.asked() === 1 && worker.typed()[1].password === TYPED_SECRET,
    'on the password page the step before the turn takes the same account, and asks nothing');
  worker.show('https://example.com/login/code', 'code', 'code');
  const code = await worker.tool('fill_credential');
  check(code.success && worker.asked() === 1 && /^\d{6}$/.test(worker.typed()[2]['one-time-code']) && !JSON.stringify(code).includes(worker.typed()[2]['one-time-code']),
    'and the code page gets that account\'s code, which the model never sees: ' + JSON.stringify(code.error || code.result));
  check(holdsNone(worker.results) && holdsNone(worker.said()), 'no result, pill state, log line or sheet message holds a secret');

  const named = await withTools();
  const other = await named.h.saveLogin('https://example.com', { title: 'Work', username: 'ann@work.example', password: TYPED_SECRET });
  check((await named.tool('fill_credential', { credentialId: other.id })).success && named.typed()[0].username === 'ann@work.example' && named.asked() === 0,
    'a login the model names is filled without asking');
  const bank = await named.h.saveLogin('https://bank.example', { title: 'Bank', username: 'ann@bank.example', password: TYPED_SECRET });
  named.show('https://example.com/other', 'combined', 'username', 'password');
  const elsewhere = await named.tool('fill_credential', { credentialId: bank.id });
  check(!elsewhere.success && named.h.fills.length === 1, 'another site\'s login is not: ' + elsewhere.error);
  check((await named.tool('fill_credential', { credentialId: 'x'.repeat(141) })).result.errorCode === 'invalid_request' && named.h.fills.length === 1, 'nor is something that is no id');

  const locked = await withTools();
  await locked.h.service.lock();
  const asks = await locked.toolAsks('fill_credential');
  check(asks.sheet.last().mode === 'unlock', 'a locked vault asks for its PIN on the page');
  await asks.sheet.post({ type: 'unlock', pin: PIN });
  check((await asks.result).success && locked.typed()[0].password === SECRET && holdsNone(locked.results), 'and then fills');
}

async function loginLimits() {
  console.log('\n--- the limits the tool and the step before a turn share ---');
  const worker = await withTools();
  check(/FSB filled/.test(await worker.signIn()) && (await worker.tool('fill_credential')).success && worker.h.fills.length === 2,
    'one fill by the step and one by the model: two on this page');
  const third = await worker.tool('fill_credential');
  check(!third.success && third.result.errorCode === 'sign_in_limit' && /does not lock the account/.test(third.error) && worker.h.fills.length === 2,
    'a third password is refused: ' + third.error);
  check(await worker.signIn() === '' && worker.h.fills.length === 2, 'and the step does not type one either');
  worker.show('https://example.com/login', 'code', 'code');
  check((await worker.tool('fill_credential')).result.errorCode !== 'sign_in_limit', 'a code page at the same address is not held back by it');
  worker.show('https://example.com/other', 'combined', 'username', 'password');
  check((await worker.tool('fill_credential')).success, 'nor is another page');

  // A PIN, memorable word or answer is often asked for in a plain box, and a
  // wrong one locks an account too.
  const QUESTION = 'What was your first pet?';
  const extras = [{ role: 'pin', value: '4321' }, { role: 'memorable', value: 'harbour' }, { role: 'answer', name: QUESTION, value: 'Rex' }];
  for (const { role, value } of extras) {
    const plainBox = await withTools({ fillReply: typedAll, tabUrl: 'https://bank.example/login' }, 'https://bank.example');
    const bank = await plainBox.h.saveLogin('https://bank.example', { title: 'Bank', username: 'ann', password: TYPED_SECRET, fields: extras });
    plainBox.show('https://bank.example/step', 'secret', role);
    plainBox.shown().fields[0].question = QUESTION;
    const tries = [];
    for (let i = 0; i < 4; i += 1) tries.push(await plainBox.tool('fill_credential', { credentialId: bank.id }));
    check(plainBox.password === false && plainBox.typed().length === 2 && plainBox.typed().every((typed) => typed[role] === value)
        && tries.slice(2).every((result) => result.result.errorCode === 'sign_in_limit' && /does not lock the account/.test(result.error)),
      'two tries at the ' + role + ' in a plain box, and no third: ' + JSON.stringify(tries.map((result) => result.result && (result.result.filled || result.result.errorCode))));
    plainBox.show('https://bank.example/step', 'code', 'code');
    check((await plainBox.tool('fill_credential', { credentialId: bank.id })).result.errorCode !== 'sign_in_limit', 'a code page at that address is still not held back');
    plainBox.show('https://bank.example/step', 'secret', 'password');
    plainBox.password = false;   // "show password" made it a text box
    check((await plainBox.tool('fill_credential', { credentialId: bank.id })).result.errorCode === 'sign_in_limit', 'a password box that shows its text is');
    plainBox.unreadable();
    check((await plainBox.tool('fill_credential', { credentialId: bank.id })).result.errorCode === 'sign_in_limit' && plainBox.typed().length === 2, 'and so is a page that does not say what it asks for');
  }

  const emails = await withTools();
  emails.show('https://example.com/login', 'identifier', 'username');
  for (let i = 0; i < 3; i += 1) await emails.tool('fill_credential');
  check(emails.h.fills.length === 3 && emails.results.every((result) => result.success), 'an email can be typed again');
  emails.show('https://example.com/login', 'secret', 'password');
  check((await emails.tool('fill_credential')).success, 'and was no try at a password: the password at the same address still goes in');

  const wrong = await withTools();
  await wrong.h.saveLogin('https://example.com', { title: 'Work', username: 'ann@work.example', password: TYPED_SECRET });
  await wrong.tool('fill_credential', { credentialId: wrong.id });
  const again = await wrong.toolAsks('fill_credential');
  check(again.sheet.last().mode === 'choose', 'a page that asks for the password again lets the user pick another login');
  await again.sheet.post({ type: 'cancel' });
  const cancelled = await again.result;
  check(!cancelled.success && cancelled.result.errorCode === 'credential_not_provided' && /Do not ask again on this page/.test(cancelled.error), 'Cancel fails the call: ' + cancelled.error);
  const asked = wrong.asked();
  check((await wrong.tool('fill_credential')).result.errorCode === 'credential_not_provided' && await wrong.signIn() === '' && wrong.asked() === asked,
    'and neither the tool nor the step asks again there');

  const before = await withTools({ tabUrl: 'https://other.example/login' });
  before.show('https://other.example/login', 'combined', 'username', 'password');
  const step = await before.asks();
  await step.sheet.post({ type: 'cancel' });
  check(await step.note === '' && (await before.tool('fill_credential')).result.errorCode === 'credential_not_provided' && before.asked() === 1,
    'nor does the tool when the user said no to the step');

  const off = await withTools();
  await off.h.chrome.storage.local.set({ enableLogin: false });
  const calls = off.h.vaultCalls.length;
  const refused = [await off.tool('list_credentials'), await off.tool('fill_credential')];
  check(refused.every((result) => !result.success && result.result.errorCode === 'logins_disabled' && /Enable Auto-Login/.test(result.error))
      && off.h.vaultCalls.length === calls && off.h.fills.length === 0, 'with Auto-Login switched off, even during a run, both are refused and the vault is not asked');
  const gone = plain(await signIn.withoutVault('fill_credential'));
  check(gone.success === false && /FSB vault is not available/.test(gone.error), 'without the vault, it says so');
}

function loginOffer() {
  console.log('\n--- the model is offered them only while Auto-Login is on ---');
  const names = (options) => Tools.project(options).map((tool) => tool.name);
  const [off, on] = [names({}), names({ logins: true })];
  check(!off.includes('fill_credential') && !off.includes('list_credentials') && off.includes('fill_payment_method'), 'off: the card tools alone');
  check(on.filter((name) => !off.includes(name)).join() === 'list_credentials,fill_credential' && off.every((name) => on.includes(name)), 'on: both, and nothing else changes');
  check((BACKGROUND.match(/signIns: fsbAutopilotSignIns,/g) || []).length === 1, 'background.js passes the record of sign-ins to every autopilot run');
  check(!/case 'fill_credential'/.test(EXECUTOR), 'the executor has one way to fill a login, not two');
}

// A sheet nobody answers leaves Node with nothing to do, and it would end this
// run with code 0, the checks after it never made.
let finished = false;
process.on('exit', () => {
  if (finished) return;
  console.error('  FAIL: the run ended before its last check: something still waits for an answer');
  process.exitCode = 1;
});

(async () => {
  const sections = [freshInstall, savedLogin, lockedVault, typedLogin, severalLogins, movedAndHttp, agentLoop, contentFill, loginOffer, loginList, loginSteps, loginLimits];
  for (const section of sections) {
    try {
      await section();
    } catch (error) {
      failed += 1;
      console.error('  FAIL:', section.name, 'threw:', error && error.stack ? error.stack : error);
    }
  }
  console.log(`\nvault-autopilot-login: ${passed} passed, ${failed} failed`);
  finished = true;
  process.exit(failed > 0 ? 1 : 0);
})();
