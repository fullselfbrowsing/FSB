'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

function browser(local = {}, managed = {}, gpc = false, before = []) {
  const listeners = [];
  const posts = [];
  let time = 1_800_000_000_000;
  function area(name, values) {
    return {
      async get(keys, callback) {
        const result = {};
        for (const key of [].concat(keys)) {
          if (Object.hasOwn(values, key)) result[key] = structuredClone(values[key]);
        }
        callback?.(result);
        return result;
      },
      async set(patch) {
        const changes = {};
        for (const [key, value] of Object.entries(patch)) {
          changes[key] = { oldValue: values[key], newValue: value };
          if (value === undefined) delete values[key];
          else values[key] = structuredClone(value);
        }
        for (const listener of listeners) listener(changes, name);
      }
    };
  }
  const storage = {
    local: area('local', local), managed: area('managed', managed), session: area('session', {}),
    onChanged: { addListener: listener => listeners.push(listener) }
  };
  const ctx = vm.createContext({
    chrome: { storage }, console, crypto: require('node:crypto').webcrypto, navigator: { globalPrivacyControl: gpc },
    Date: class extends Date { static now() { return time; } },
    AbortController, TextEncoder, setTimeout, clearTimeout,
    fetch: async (_endpoint, request) => {
      posts.push(JSON.parse(request.body).events);
      return { ok: true, status: 200 };
    }
  });
  function load(name) {
    const file = join(__dirname, '..', 'extension', name);
    vm.runInContext(readFileSync(file, 'utf8'), ctx, { filename: name });
  }
  for (const file of before) load(file);
  load('utils/enterprise-mode.js');
  return { ctx, storage, local, load, posts, tick: () => ++time, policy: ctx.FsbEnterpriseMode };
}

test('employee and IT precedence, policy removal, retained preferences and cold start', async () => {
  const prefs = { fsbPageRecordingEnabled: false, fsbTelemetryOptOut: false };
  const it = {};
  const b = browser(prefs, it);
  await b.policy.ready;
  const read = () => b.policy.current;
  assert.equal(read().enabled, false);
  await b.storage.local.set({ fsbEnterpriseMode: true });
  assert.equal(read().managed, false);
  assert.equal(read().values.fsbTelemetryOptOut, true);
  await b.storage.managed.set({ EnterpriseMode: false });
  assert.equal(read().enabled, false);
  assert.equal(read().managed, true);
  assert.equal(read().values.fsbPageRecordingEnabled, false);
  assert.equal(read().values.fsbMcpSessionRecordingEnabled, true);
  await b.storage.managed.set({ EnterpriseMode: true });
  await b.storage.local.set({ fsbEnterpriseMode: false });
  const cold = browser(prefs, it);
  await cold.policy.ready;
  assert.equal(cold.policy.current.enabled, true);
  assert.equal(cold.policy.current.managed, true);
  await b.storage.managed.set({ EnterpriseMode: undefined });
  assert.equal(read().managed, false);
  assert.equal(read().enabled, false);
  assert.equal(read().values.fsbTelemetryOptOut, false);
  assert.deepEqual(prefs, { fsbPageRecordingEnabled: false, fsbTelemetryOptOut: false, fsbEnterpriseMode: false });
});

// The autopilot (decision 0069). background.js loads the adapter first.
const root = join(__dirname, '..', 'extension');
const source = file => readFileSync(join(root, file), 'utf8');
const autopilot = b => [b.ctx.FsbPlatform.caps.builtInAI, b.ctx.FsbPlatform.caps.delegation, b.ctx.FsbPlatform.caps.runTask, b.ctx.FsbPlatform.caps.voiceInput];
const ALL_ON = [true, true, true, true];
const ALL_OFF = [false, false, false, false];
const withAdapter = (local, managed) => browser(local, managed, false, ['utils/platform-adapter.js']);
function cut(script, signature) {   // a top-level function ends at the first line that starts with "}"
  const start = script.indexOf(signature);
  assert.ok(start >= 0, 'missing: ' + signature);
  return script.slice(start, script.indexOf('\n}', start) + 2);
}

test('Enterprise mode turns the autopilot off and on, and changes nothing that was saved for it', async () => {
  const saved = { apiKey: 'key', modelProvider: 'xai', modelName: 'grok', voiceInputEnabled: true, maxIterations: 200 };
  const local = { ...saved };
  const b = withAdapter(local, {});
  await b.policy.ready;
  assert.deepEqual(autopilot(b), ALL_ON);
  const heard = [];
  b.policy.subscribe(() => heard.push(autopilot(b)[0]));
  await b.storage.local.set({ fsbEnterpriseMode: true });
  assert.deepEqual(autopilot(b), ALL_OFF);
  await b.storage.managed.set({ EnterpriseMode: false });
  assert.deepEqual(autopilot(b), ALL_ON, 'a policy of false wins over the employee');
  await b.storage.managed.set({ EnterpriseMode: true });
  await b.storage.local.set({ fsbEnterpriseMode: false });
  assert.deepEqual(autopilot(b), ALL_OFF, 'and so does a policy of true');
  await b.storage.managed.set({ EnterpriseMode: undefined });
  assert.deepEqual(autopilot(b), ALL_ON);
  assert.deepEqual(heard, [true, false, true, false, false, true], 'who listens finds the caps already changed');
  assert.equal(b.ctx.FsbPlatform.built.builtInAI, true);
  for (const [key, value] of Object.entries(saved)) assert.equal(local[key], value, key);
});

test('the autopilot is off when the policy cannot be read', async () => {
  const b = withAdapter({}, {});
  b.storage.managed.get = async () => { throw new Error('unavailable'); };
  const cold = vm.createContext({ chrome: { storage: b.storage }, console: { log() {}, warn() {} }, navigator: {} });
  for (const file of ['utils/platform-adapter.js', 'utils/enterprise-mode.js']) vm.runInContext(source(file), cold);
  await cold.FsbEnterpriseMode.ready;
  assert.equal(cold.FsbPlatform.caps.builtInAI, false);
});

test('a worker that has just started asks the policy before it starts a task', async () => {
  const background = readWorkerSource();
  const b = withAdapter({}, { EnterpriseMode: true });
  vm.runInContext([
    cut(background, 'async function handleStartAutomation(request, sender, sendResponse) {'),
    cut(background, 'async function fsbDelegationStartCommand(request) {'),
    cut(background, 'function fsbDelegationHasExactKeys('),
    cut(source('ws/mcp-tool-dispatcher.js'), 'async function handleStartAutomationRoute({ payload, client }) {')
  ].join('\n'), b.ctx);
  b.ctx.chrome.tabs = { query: async () => [] };
  assert.equal(b.ctx.FsbPlatform.caps.builtInAI, true, 'nobody has read the policy yet');
  let reply;
  const asked = [
    b.ctx.handleStartAutomation({ task: 'buy milk', tabId: 4 }, {}, answer => { reply = answer; }),
    b.ctx.fsbDelegationStartCommand({ type: 'FSB_DELEGATION_START', task: 'buy milk', challengeId: null }),
    b.ctx.handleStartAutomationRoute({ payload: { task: 'buy milk' } })
  ];
  const [, agent, runTask] = await Promise.all(asked);
  for (const refusal of [reply, agent, runTask]) {
    assert.equal(refusal.errorCode, 'capability_unavailable');
    assert.match(refusal.error, /^Enterprise mode has turned off FSB's autopilot\./);
  }
});

test('turning Enterprise mode on ends what the autopilot is doing, and nothing else', async () => {
  const background = readWorkerSource();
  const b = withAdapter({}, {});
  const did = [];
  Object.assign(b.ctx, {
    fsbVoice: { autopilotOff: async () => did.push('mic') },
    fsbHeadsUp: { autopilotOff: async () => { did.push('bar'); throw new Error('one failure does not keep the rest going'); } },
    fsbSessionsReady: Promise.resolve(),
    activeSessions: new Map([
      ['run', { sessionId: 'run', status: 'running' }],
      ['mcp run', { sessionId: 'mcp run', status: 'running' }],
      ['replay', { sessionId: 'replay', status: 'replaying', isReplay: true }]
    ]),
    handleStopAutomation: async ({ sessionId }) => did.push('stop ' + sessionId),
    bootstrapDelegationController: async () => ({ controller: {} }),
    fsbDelegationLifecycleCommand: async ({ type, delegationId }, operation) => {
      did.push([type, operation, delegationId].join(' '));
      return { ok: delegationId !== 'far' };
    },
    fsbDelegationActiveIds: new Set(['near', 'far']),
    automationLogger: { warn: (message, data) => did.push('warned ' + (data.delegationId || data.error)) }
  });
  const end = cut(background, 'async function fsbEndAutopilotWork() {');
  const from = background.indexOf('globalThis.FsbEnterpriseMode?.subscribe((state, previous) => {');
  assert.ok(from > background.indexOf(end), 'the worker follows the policy');
  vm.runInContext([cut(background, 'async function fsbStopHeldDelegations() {'), end,
    background.slice(from, background.indexOf('\n});', from) + 4)].join('\n'), b.ctx);
  const settle = async () => { for (let i = 0; i < 5; i += 1) await new Promise(resolve => setImmediate(resolve)); };
  await b.policy.ready;
  await settle();
  assert.deepEqual(did, [], 'off, it touches nothing');
  await b.storage.local.set({ fsbEnterpriseMode: true });
  await settle();
  assert.deepEqual(did, ['mic', 'bar', 'warned one failure does not keep the rest going', 'stop run', 'stop mcp run',
    'FSB_DELEGATION_STOP stop near', 'FSB_DELEGATION_STOP stop far', 'warned far']);
  did.length = 0;
  await b.storage.managed.set({ EnterpriseMode: true });
  await b.storage.managed.set({ EnterpriseMode: undefined });
  await b.storage.local.set({ fsbEnterpriseMode: false });
  await settle();
  assert.deepEqual(did, [], 'a policy on top of it, and letting go, stop nothing more');
  // The agent that could not be reached is stopped when the bridge is back.
  assert.ok(cut(background, 'function fsbObserveDelegationConnection(connection) {')
    .includes('if (globalThis.FsbPlatform?.held) fsbStopHeldDelegations().catch(() => {});'));
});

test('while the autopilot is held a coding agent can be stopped, and none can be started', async () => {
  const b = withAdapter({ fsbEnterpriseMode: true }, {});
  await b.policy.ready;
  Object.assign(b.ctx, {
    fsbDelegationLifecycleCommand: async (request, operation) => ({ ok: true, operation }),
    fsbDelegationSnapshotCommand: async () => ({ ok: true, snapshot: {} })
  });
  vm.runInContext(cut(readWorkerSource(), 'function fsbHandleDelegationCommand(request) {'), b.ctx);
  const send = type => b.ctx.fsbHandleDelegationCommand({ type });
  assert.equal((await send('FSB_DELEGATION_STOP')).operation, 'stop');
  assert.equal((await send('FSB_DELEGATION_SNAPSHOT')).ok, true);
  for (const type of ['PREFLIGHT', 'CONSENT', 'START', 'RESUME', 'TAKE_CONTROL', 'SET_TRUST']) {
    assert.equal((await send('FSB_DELEGATION_' + type)).errorCode, 'capability_unavailable', type);
  }
  assert.equal(b.ctx.fsbHandleDelegationCommand({ action: 'other' }), null);
});

test('MCP reads list the settings of a held autopilot as read-only, and writes name Enterprise mode', async () => {
  const b = withAdapter({ maxIterations: 200 }, { EnterpriseMode: true });
  b.load('config/config.js');
  b.load('ws/mcp-tool-dispatcher.js');
  const get = key => b.ctx.handleGetSettingsMessageRoute({ payload: { key } });
  const set = (key, value) => b.ctx.handleSetSettingMessageRoute({
    payload: { key, value, agentId: 'employee' }, client: { _isDelegationScopedInbound: () => false }
  });
  const denied = await set('maxIterations', '50');   // the first call of a worker that has just started
  assert.equal(denied.code, 'SETTING_ENTERPRISE_MODE');
  assert.match(denied.recoveryHint, /organization/);
  const all = await get(undefined);
  for (const key of ['maxIterations', 'modelProvider', 'modelName', 'voiceInputEnabled']) assert.ok(all.readOnly.includes(key), key);
  assert.ok(!all.readOnly.includes('debugMode'));
  assert.equal((await get('maxIterations')).writable, false);
  assert.equal(b.local.maxIterations, 200);
  await b.storage.managed.set({ EnterpriseMode: undefined });
  assert.equal((await get('maxIterations')).writable, true);
  assert.equal((await set('maxIterations', '50')).success, true);
});

test('an open Control Panel locks the settings of the autopilot and unlocks them, in place', async () => {
  const b = withAdapter({}, {});
  class Node {
    constructor(name, fields) { Object.assign(this, { name, children: [], parentElement: null, hidden: false, textContent: '', dataset: {} }, fields); }
    append(child) { child.leave(); child.parentElement = this; this.children.push(child); }
    leave() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(one => one !== this); this.parentElement = null; }
    swap(node) { const { parentElement: parent } = this; const at = parent.children.indexOf(this); node.leave(); parent.children[parent.children.indexOf(this)] = node; node.parentElement = parent; this.parentElement = null; return at; }
    replaceWith(node) { this.swap(node); }
    before(node) { const parent = this.parentElement; node.leave(); parent.children.splice(parent.children.indexOf(this), 0, node); node.parentElement = parent; }
    querySelector() { return this.children.find(one => one.className?.includes('enterprise-status')) || null; }
    querySelectorAll() { return this.links || []; }
  }
  const page = new Node('page');
  const link = {};
  const cards = ['limits', 'voice'].map(name => new Node(name, { links: name === 'voice' ? [link] : [], title: new Node('title') }));
  const plainCard = new Node('dom');
  for (const card of [cards[0], plainCard, cards[1]]) page.append(card);
  const tab = new Node('tab');
  const section = { active: true, classList: { contains: () => section.active } };
  const line = new Node('line', { dataset: { i18n: 'panel_107fa062ba' }, textContent: 'Over MCP and in autopilot' });
  const went = [];
  const reads = [];
  Object.assign(b.ctx, {
    document: {
      createElement: name => new Node(name),
      getElementById: id => (id === 'api-config' ? section : null),
      querySelector: selector => (selector === '.nav-item[data-section="api-config"]' ? tab
        : selector === `[data-i18n="${line.dataset.i18n}"]` ? line : null),
      querySelectorAll: selector => (selector === '[data-builtin-ai]' ? cards : cards.map(card => card.title))
    },
    fsbUiLocale: { apply() {}, fill: (node, key, english) => { node.key = key; node.textContent = english; } },
    switchSection: id => { went.push(id); section.active = false; },
    read: () => reads.push('provider')
  });
  const options = source('ui/options.js');
  vm.runInContext(['var hiddenSections = new Set(); let autopilotLocked = false; let heldProviderLoad = null;',
    ...['function lockAutopilotSettings(on) {', 'function followEnterpriseMode() {', 'function showWhoLocked(held, managed) {'].map(one => cut(options, one))].join('\n'), b.ctx);
  const run = code => vm.runInContext(code, b.ctx);
  await b.policy.ready;
  run('followEnterpriseMode()');
  const order = () => page.children.map(one => (one.name === 'fieldset' ? `[${one.children.map(child => child.name)}]` : one.name)).join(' ');
  const notes = () => cards.map(card => { const note = card.title.querySelector(); return note && !note.hidden ? note.textContent : ''; });
  assert.deepEqual([order(), tab.hidden, notes()], ['limits dom voice', false, ['', '']], 'off, the page is as it was');

  await b.storage.local.set({ fsbEnterpriseMode: true });
  assert.equal(order(), '[limits] dom [voice]');
  assert.ok(page.children.filter(one => one.name === 'fieldset').every(one => one.disabled && one.className === 'builtin-ai-off'));
  assert.deepEqual([tab.hidden, went, run("hiddenSections.has('api-config')"), link.inert, line.textContent], [true, ['dashboard'], true, true, 'MCP']);
  assert.deepEqual(notes(), ['Controlled by Enterprise mode', 'Controlled by Enterprise mode']);
  await b.storage.managed.set({ EnterpriseMode: true });
  assert.deepEqual([order(), notes()[0]], ['[limits] dom [voice]', 'Managed by your organization'], 'a policy on top locks nothing twice');

  run('heldProviderLoad = read');
  await b.storage.local.set({ fsbEnterpriseMode: false });
  assert.deepEqual(reads, [], 'the provider is not asked while the policy holds the autopilot');
  await b.storage.managed.set({ EnterpriseMode: undefined });
  assert.deepEqual([order(), tab.hidden, run('hiddenSections.size'), link.inert, line.textContent, line.dataset.i18n],
    ['limits dom voice', false, 0, false, 'Over MCP and in autopilot', 'panel_107fa062ba']);
  assert.deepEqual([notes(), reads], [['', ''], ['provider']], 'and what waited for the autopilot is read now');
  // What is locked at boot is what the build lacks; a held autopilot boots like any other.
  assert.ok(options.includes('const platformCaps = globalThis.FsbPlatform?.built;'));
  assert.match(cut(options, 'async function loadProviderSettings('), /await globalThis\.FsbEnterpriseMode\?\.ready;[\s\S]*heldProviderLoad = globalThis\.FsbPlatform\?\.held\s*\? \(\) => loadProviderSettings\(/);
});

test('failure diagnostics follows the master, its own preference, GPC and enterprise policy', async () => {
  const b = browser();
  await b.policy.ready;
  const blocked = () => b.policy.current.values.fsbFailureDiagnosticsOptOut;
  assert.equal(blocked(), false);
  await b.storage.local.set({ fsbFailureDiagnosticsOptOut: true });
  assert.equal(blocked(), true);
  assert.equal(b.policy.current.values.fsbTelemetryOptOut, false);
  await b.storage.local.set({ fsbTelemetryOptOut: true, fsbFailureDiagnosticsOptOut: false });
  assert.equal(blocked(), true);
  await b.storage.local.set({ fsbTelemetryOptOut: false });
  assert.equal(blocked(), false);
  await b.storage.managed.set({ EnterpriseMode: true });
  assert.equal(blocked(), true);
  await b.storage.managed.set({ EnterpriseMode: undefined });
  assert.equal(blocked(), false);
  const privateBrowser = browser({}, {}, true);
  await privateBrowser.policy.ready;
  assert.equal(privateBrowser.policy.current.values.fsbFailureDiagnosticsOptOut, true);
  assert.equal(privateBrowser.policy.current.values.fsbTelemetryOptOut, false);
});

test('diagnostic authorization checks durable preferences while storage notifications are delayed', async () => {
  const local = {};
  const managed = {};
  const b = browser(local, managed);
  const allowed = (generation = null) => b.policy.canReportFailures(generation);
  await b.policy.ready;
  assert.equal(await allowed(), true);
  local.fsbTelemetryOptOut = true;
  assert.equal(b.policy.current.values.fsbTelemetryOptOut, false);
  assert.equal(await allowed(), false);
  assert.equal(await b.policy.canReportUsage(0), false);
  local.fsbTelemetryOptOut = false;
  local.fsbFailureDiagnosticsOptOut = true;
  assert.equal(await allowed(), false);
  assert.equal(await b.policy.canReportUsage(0), true);
  delete local.fsbFailureDiagnosticsOptOut;
  local.fsbEnterpriseMode = true;
  assert.equal(await allowed(), false);
  managed.EnterpriseMode = false;
  assert.equal(await allowed(), true);
  managed.EnterpriseMode = true;
  assert.equal(await allowed(), false);
  assert.equal(await b.policy.canReportUsage(0), false);
  delete managed.EnterpriseMode;
  delete local.fsbEnterpriseMode;
  local.fsbFailureDiagnosticsConsentGeneration = 'changed-while-asleep';
  assert.equal(await allowed(), false);
  assert.equal(await allowed('changed-while-asleep'), false);
  await b.storage.local.set({ fsbFailureDiagnosticsConsentGeneration: 'next-window' });
  assert.equal(await allowed('next-window'), true);
  b.ctx.navigator.globalPrivacyControl = true;
  assert.equal(await allowed('next-window'), false);
  b.ctx.navigator.globalPrivacyControl = false;
  b.storage.managed.get = async () => { throw new Error('unavailable'); };
  assert.equal(await allowed('next-window'), false);
});

test('usage collectors discard queued data when Chrome has committed a managed opt-out before notifying the worker', async () => {
  const managed = {};
  const b = browser({}, managed);
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  const collector = b.ctx.fsbTelemetryCollector;
  await collector.enqueue({ event_type: 'install_announce' });
  managed.EnterpriseMode = true;
  assert.equal(b.policy.current.enabled, false);
  await collector.flush();
  assert.equal(b.posts.length, 0);
  assert.equal(await collector.getPendingCount(), 0);
  await b.storage.local.set({ fsbUsageData: [{ source: 'mcp', ts: b.tick(), tokens_in: 99 }] });
  managed.EnterpriseMode = false;
  b.tick();
  await collector.flush();
  assert.deepEqual(b.posts.flat().map(event => event.tokens_in), [0]);
});

test('master opt-out aborts a live usage send and excludes the disabled window from resumed reports', async () => {
  const b = browser();
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  const collector = b.ctx.fsbTelemetryCollector;
  const priorFetch = b.ctx.fetch;
  let started;
  const sending = new Promise(resolve => { started = resolve; });
  b.ctx.fetch = (_, { signal }) => new Promise((_, reject) => {
    started(signal);
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
  const flush = collector.flush();
  const signal = await sending;
  await b.ctx.fsbInstallIdentity.setTelemetryOptOut(true);
  assert.ok(signal.aborted);
  await flush;
  const generation = b.policy.current.failureDiagnosticsGeneration;
  await b.storage.local.set({ fsbUsageData: [{ ts: b.tick(), source: 'mcp', client: 'Codex', tokens_in: 99 }] });
  await collector.enqueue({ event_type: 'install_announce' });
  await collector.flush();
  assert.equal(await collector.getPendingCount(), 0);
  b.tick();
  await b.ctx.fsbInstallIdentity.setTelemetryOptOut(false);
  assert.notEqual(b.policy.current.failureDiagnosticsGeneration, generation);
  const privateRow = b.local.fsbUsageData[0];
  await b.storage.local.set({ fsbUsageData: [privateRow, { ...privateRow, ts: b.tick(), tokens_in: 3 }] });
  b.ctx.fetch = priorFetch;
  await collector.flush();
  assert.deepEqual(b.posts.flat().map(event => event.tokens_in), [3]);
});

test('a cold worker discards a stale usage queue and keeps activity after the saved opt-in time', async () => {
  const resume = 1_799_999_999_000;
  const b = browser({
    fsbUsageReportingSince: resume,
    fsbTelemetryAppliedReportingSince: resume - 60000,
    fsbTelemetryLastBeatTs: resume + 50,
    fsbTelemetryQueue: [{ event_type: 'periodic', ts_minute: resume, tokens_in: 92 }],
    fsbUsageData: [
      { source: 'mcp', client: 'Codex', ts: resume - 1, tokens_in: 90 },
      { source: 'mcp', client: 'Codex', ts: resume + 1, tokens_in: 3 }
    ]
  });
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  await b.ctx.fsbTelemetryCollector.flush();
  assert.deepEqual(b.posts.flat().map(event => event.tokens_in), [3]);
  assert.equal(b.local.fsbTelemetryAppliedReportingSince, resume);
});

test('install and retries are suppressed; protected metrics cannot be reported later', async () => {
  const b = browser();
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  const collector = b.ctx.fsbTelemetryCollector;
  await collector.enqueue({ event_type: 'install_announce' });
  assert.equal(await collector.getPendingCount(), 1);
  await b.storage.local.set({ fsbEnterpriseMode: true });
  await collector.enqueue({ event_type: 'install_announce' });
  await collector.flush();
  assert.equal(await collector.getPendingCount(), 0);
  assert.equal(b.posts.length, 0);
  const privateRow = { ts: b.tick(), source: 'mcp', client: 'codex', model: 'private', tokens_in: 900, tokens_out: 4 };
  await b.storage.local.set({ fsbUsageData: [privateRow] });
  b.tick();
  await b.storage.local.set({ fsbEnterpriseMode: false });
  const allowedRow = { ...privateRow, ts: b.tick(), tokens_in: 3, model: 'approved' };
  await b.storage.local.set({ fsbUsageData: [privateRow, allowedRow] });
  await collector.flush();
  assert.equal(b.posts.length, 1);
  assert.deepEqual(b.posts[0].map(e => [e.model, e.tokens_in]), [['approved', 3]]);
});

test('managed startup suppresses the first report; offline removal resets the watermark', async () => {
  const local = { fsbUsageData: [{ ts: 123, source: 'mcp', model: 'private', tokens_in: 99 }] };
  const b = browser(local, { EnterpriseMode: true });
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  await b.ctx.fsbTelemetryCollector.enqueue({ event_type: 'install_announce' });
  await b.ctx.fsbTelemetryCollector.flush();
  assert.equal(b.posts.length, 0);
  assert.equal(local.fsbTelemetryEnterprisePaused, true);
  // A fresh worker sees the policy already removed. Seed a row newer than
  // the last suspended beat, as if activity continued until browser shutdown.
  local.fsbUsageData[0].ts = local.fsbTelemetryLastBeatTs + 1;
  const restarted = browser(local);
  restarted.tick();
  restarted.load('utils/install-identity.js');
  restarted.load('utils/telemetry-collector.js');
  await restarted.ctx.fsbTelemetryCollector.flush();
  assert.deepEqual(restarted.posts.flat().map(e => e.tokens_in), [0]);
  assert.equal(local.fsbTelemetryEnterprisePaused, false);
});

test('managed MCP settings reads and writes use the effective policy for the browser', async () => {
  const b = browser({}, { EnterpriseMode: true });
  b.load('config/config.js');
  b.load('ws/mcp-tool-dispatcher.js');
  const get = key => b.ctx.handleGetSettingsMessageRoute({ payload: { key } });
  const set = (key, value) => b.ctx.handleSetSettingMessageRoute({
    payload: { key, value, agentId: 'employee' }, client: { _isDelegationScopedInbound: () => false }
  });
  const all = await get(undefined);
  for (const [key, value] of Object.entries(b.policy.forced)) {
    assert.equal(all.settings[key], value);
    assert.ok(all.readOnly.includes(key));
    const single = await get(key);
    assert.equal(single.value, value);
    assert.equal(single.writable, false);
    const denied = await set(key, !value);
    assert.equal(denied.code, 'SETTING_ENTERPRISE_MODE');
    assert.match(denied.recoveryHint, /organization/);
    assert.equal(Object.hasOwn(b.local, key), false);
  }
  assert.equal((await set('fsbEnterpriseMode', false)).code, 'SETTING_PROTECTED_KEY');
  await b.storage.managed.set({ EnterpriseMode: false });
  assert.equal((await get('fsbPageRecordingEnabled')).writable, true);
});

test('MCP can opt out without resetting unrelated usage or enabling either reporting channel', async () => {
  const b = browser();
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  b.load('config/config.js');
  b.load('ws/mcp-tool-dispatcher.js');
  const set = (key, value) => b.ctx.handleSetSettingMessageRoute({
    payload: { key, value: String(value), agentId: 'test' }, client: { _isDelegationScopedInbound: () => false }
  });
  const collector = b.ctx.fsbTelemetryCollector;
  await collector.enqueue({ event_type: 'install_announce' });
  assert.equal((await set('fsbFailureDiagnosticsOptOut', true)).success, true);
  assert.equal(b.policy.current.values.fsbFailureDiagnosticsOptOut, true);
  assert.equal(b.policy.current.values.fsbTelemetryOptOut, false);
  assert.equal(await collector.getPendingCount(), 1);
  assert.equal((await set('fsbFailureDiagnosticsOptOut', false)).code, 'SETTING_PROTECTED_KEY');
  assert.equal((await set('fsbTelemetryOptOut', true)).success, true);
  await collector.flush();
  assert.equal(await collector.getPendingCount(), 0);
  assert.equal(b.posts.length, 0);
  assert.equal((await set('fsbTelemetryOptOut', false)).code, 'SETTING_PROTECTED_KEY');
  await b.ctx.fsbInstallIdentity.setTelemetryOptOut(false);
  await collector.flush();
  assert.equal(b.posts.length, 1);
  assert.equal(b.policy.current.values.fsbFailureDiagnosticsOptOut, true);
});

test('activation stops a live MCP recording and drops queued telemetry at the same boundary', async () => {
  const b = browser();
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  b.load('utils/mcp-session-recorder.js');
  const collector = b.ctx.fsbTelemetryCollector;
  const recorder = b.ctx.fsbMcpSessionRecorder;
  const journalWrites = [];
  b.ctx.FsbMcpLatticeJournal = {
    validRunSidecar: () => true,
    beginCall: async () => ({ accepted: true }),
    recordDispatch: async () => journalWrites.push('dispatch'),
    degradeOpenRuns: async reason => journalWrites.push(reason)
  };
  const payload = { agentId: 'employee', recordingRunId: 'active-run', recordingCallId: 'call-one' };
  const entry = { client: 'codex', tool: 'click', requestPayload: payload, success: true, response: {} };
  assert.equal((await recorder.beginCall(payload, 1000)).accepted, true);
  recorder.recordDispatch(entry);
  await recorder._drainForTests();
  assert.deepEqual(journalWrites, ['dispatch']);
  await collector.enqueue({ event_type: 'install_announce' });
  assert.equal(await collector.getPendingCount(), 1);
  await b.storage.managed.set({ EnterpriseMode: true });
  assert.equal((await recorder.beginCall(payload, 1000)).accepted, false);
  recorder.recordDispatch(entry);
  await collector.flush();
  assert.equal(await collector.getPendingCount(), 0);
  assert.equal(b.posts.length, 0);
  await recorder._drainForTests();
  assert.deepEqual(journalWrites, ['dispatch', 'enterprise_mode']);
});

test('a live settings panel follows managed on, managed off, and policy removal', async () => {
  const b = browser({ fsbPageRecordingEnabled: false, fsbEnterpriseMode: true });
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      id, events: {}, checked: false, disabled: false, textContent: '',
      setAttribute() {}, removeAttribute() {},
      addEventListener(name, handler) { this.events[name] = handler; }
    });
    return elements.get(id);
  }
  b.ctx.document = { readyState: 'complete', getElementById: element };
  b.ctx.fsbUiLocale = { fill: (node, key, english) => { node.textContent = english; } };
  b.load('utils/install-identity.js');
  b.load('ui/install-identity-ui.js');
  await b.policy.ready;
  const toggle = element('fsbEnterpriseMode');
  const page = element('fsbPageRecordingEnabled');
  const sessions = element('fsbMcpSessionRecordingEnabled');
  const status = element(page.id + 'Status');
  assert.equal(toggle.disabled, false);
  assert.equal(status.textContent, 'Controlled by Enterprise mode');
  await b.storage.managed.set({ EnterpriseMode: true });
  assert.equal(toggle.disabled, true);
  assert.equal(status.textContent, 'Managed by your organization');
  assert.equal(sessions.checked, false);
  await b.storage.managed.set({ EnterpriseMode: false });
  assert.equal(toggle.disabled, true);
  assert.equal(toggle.checked, false);
  assert.equal(status.hidden, true);
  assert.equal(sessions.disabled, false);
  assert.equal(sessions.checked, true);
  assert.equal(page.checked, false);
  await b.storage.managed.set({ EnterpriseMode: undefined });
  assert.equal(toggle.checked, true);
  assert.equal(toggle.disabled, false);
  toggle.checked = false;
  await toggle.events.change();
  assert.equal(b.local.fsbEnterpriseMode, false);
  assert.equal(sessions.checked, true);
  assert.equal(page.checked, false);
  const usage = element('fsbTelemetryOptOut');
  const diagnostics = element('fsbFailureDiagnosticsOptOut');
  assert.equal(diagnostics.checked, true);
  assert.equal(diagnostics.disabled, false);
  diagnostics.checked = false;
  const priorGeneration = b.policy.current.failureDiagnosticsGeneration;
  await diagnostics.events.change();
  assert.equal(b.local.fsbFailureDiagnosticsOptOut, true);
  assert.notEqual(b.policy.current.failureDiagnosticsGeneration, priorGeneration);
  assert.equal(usage.checked, true);
  usage.checked = false;
  await usage.events.change();
  assert.equal(diagnostics.checked, false);
  assert.equal(diagnostics.disabled, true);
  assert.equal(element(diagnostics.id + 'Status').textContent, 'Disabled while usage reporting is off');
  usage.checked = true;
  await usage.events.change();
  assert.equal(diagnostics.disabled, false);
  assert.equal(diagnostics.checked, false);
  assert.equal(b.local.fsbFailureDiagnosticsOptOut, true);
});

test('privacy updates preserve recording drafts while Enterprise mode still enforces its preferences', async () => {
  const recordingKeys = ['fsbPageRecordingEnabled', 'fsbMcpSessionRecordingEnabled'];
  for (const saved of [true, false]) {
    const b = browser(Object.fromEntries(recordingKeys.map(key => [key, saved])));
    const elements = new Map();
    function element(id) {
      if (!elements.has(id)) elements.set(id, {
        id, events: {}, checked: false, disabled: false, textContent: '',
        addEventListener(name, handler) { this.events[name] = handler; }
      });
      return elements.get(id);
    }
    const touched = new Set();
    b.ctx.FSBSettingsSync = { inspect: () => ({ touched: [...touched] }) };
    b.ctx.document = { readyState: 'complete', getElementById: element };
    b.ctx.fsbUiLocale = { fill: (node, key, english) => { node.textContent = english; } };
    b.load('utils/install-identity.js');
    b.load('ui/install-identity-ui.js');
    await b.policy.ready;
    for (const key of recordingKeys) {
      assert.equal(element(key).checked, saved);
      element(key).checked = !saved;
      touched.add(key);
    }
    for (const id of ['fsbFailureDiagnosticsOptOut', 'fsbTelemetryOptOut']) {
      element(id).checked = false;
      await element(id).events.change();
      for (const key of recordingKeys) {
        assert.equal(element(key).checked, !saved, `${id} preserves the ${key} draft`);
        assert.equal(b.local[key], saved, 'drafts still wait for Save');
      }
    }
    await b.storage.managed.set({ EnterpriseMode: true });
    for (const key of recordingKeys) {
      assert.equal(element(key).disabled, true);
      assert.equal(element(key).checked, false);
    }
    await b.storage.managed.set({ EnterpriseMode: undefined });
    for (const key of recordingKeys) {
      assert.equal(element(key).disabled, false);
      assert.equal(element(key).checked, saved, 'policy release restores the saved preference');
    }
    touched.clear();
    await b.storage.local.set(Object.fromEntries(recordingKeys.map(key => [key, !saved])));
    for (const key of recordingKeys) {
      assert.equal(element(key).checked, !saved, 'clean controls follow external writes');
    }
  }
});

test('enabling Enterprise mode seals runs left open by an earlier individual replay opt-out', async () => {
  const b = browser();
  const reasons = [];
  b.ctx.FsbMcpLatticeJournal = { degradeOpenRuns: async reason => reasons.push(reason) };
  b.load('utils/mcp-session-recorder.js');
  const recorder = b.ctx.fsbMcpSessionRecorder;
  await recorder._drainForTests();
  await b.storage.local.set({ fsbMcpSessionRecordingEnabled: false });
  await recorder._drainForTests();
  await b.storage.local.set({ fsbEnterpriseMode: true });
  await recorder._drainForTests();
  assert.deepEqual(reasons, ['recording_disabled', 'enterprise_mode']);
});

test('a delayed install announcement cannot cross an Enterprise mode interval', async () => {
  const b = browser();
  const timers = [];
  b.ctx.setTimeout = fn => timers.push(fn);
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  const collector = b.ctx.fsbTelemetryCollector;
  await collector.scheduleInstallAnnouncement();
  assert.equal(timers.length, 1);
  await b.storage.local.set({ fsbEnterpriseMode: true });
  await collector.scheduleInstallAnnouncement();
  assert.equal(timers.length, 1);
  await b.storage.local.set({ fsbEnterpriseMode: false });
  await timers[0]();
  assert.equal(b.posts.length, 0);
});

test('reporting work requested during a protected interval stays suppressed after release', async () => {
  const b = browser({}, { EnterpriseMode: true });
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  const collector = b.ctx.fsbTelemetryCollector;
  await b.policy.ready;
  const enqueue = collector.enqueue({ event_type: 'install_announce' });
  const flush = collector.flush();
  await b.storage.managed.set({ EnterpriseMode: false });
  await Promise.all([enqueue, flush]);
  assert.equal(await collector.getPendingCount(), 0);
  assert.equal(b.posts.length, 0);
});

test('activation cancels an in-flight report and drops the unsent retry', async () => {
  const b = browser();
  let started, aborted = false;
  const sending = new Promise(resolve => { started = resolve; });
  b.ctx.fetch = async (_endpoint, request) => new Promise((_resolve, reject) => {
    started();
    request.signal.addEventListener('abort', () => {
      aborted = true;
      reject(new Error('cancelled'));
    });
  });
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  const collector = b.ctx.fsbTelemetryCollector;
  const flush = collector.flush();
  await sending;
  await b.storage.managed.set({ EnterpriseMode: true });
  await flush;
  await collector.flush();
  assert.ok(aborted);
  assert.equal(await collector.getPendingCount(), 0);
});

test('a policy removal delivered during cold start skips the last protected rows', async () => {
  const b = browser({
    fsbUsageData: [{ ts: 123, source: 'mcp', model: 'private', tokens_in: 91 }]
  }, { EnterpriseMode: true });
  b.load('utils/install-identity.js');
  b.load('utils/telemetry-collector.js');
  await b.storage.managed.set({ EnterpriseMode: undefined });
  await b.ctx.fsbTelemetryCollector.flush();
  assert.deepEqual(b.posts.flat().map(e => e.tokens_in), [0]);
});
