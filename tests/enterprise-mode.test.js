'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function browser(local = {}, managed = {}, gpc = false) {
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
