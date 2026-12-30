'use strict';

// The page recorder's hooks into the rest of the extension: MCP bridge,
// Autopilot loop, visual-session lifecycle and the service worker. These are
// one-line calls that a refactor could drop without any recorder test noticing.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const bridge = read('extension/ws/mcp-bridge-client.js');
// The autopilot loop: its core and its tool layer.
const agentLoop = read('extension/ai/agent-loop-pi.js');
const loopTools = read('extension/ai/loop-tools.js');
const background = readWorkerSource();

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start !== -1, 'found ' + signature);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unbalanced ' + signature);
}

function extractTopLevel(source, name) {
  const asyncSig = 'async function ' + name + '(';
  const syncSig = 'function ' + name + '(';
  return functionBody(source, source.includes(asyncSig) ? asyncSig : syncSig);
}

test('the MCP bridge notes action start after the visual-session tick and end when it records the action', () => {
  const tick = functionBody(bridge, 'async _recordVisualSessionTickIfPresent(');
  assert.match(tick, /await fsbNotePageRecordingStart\(tabId, agentId, payload, sidecar\);\s*\}$/);
  const record = functionBody(bridge, '_recordMcpSessionAction(payload, response, resolvedTabId, targetContext) {');
  assert.match(record, /^_recordMcpSessionAction\([^)]*\) \{\s*fsbNotePageRecordingEnd\(payload, response, resolvedTabId\);/);
  const execute = functionBody(bridge, 'async _handleExecuteAction(');
  assert.ok(!/fsbNotePageRecording/.test(execute), '_handleExecuteAction itself stays untouched (source-window pins)');
});

test('the bridge helpers map the MCP payload and never throw', async () => {
  const calls = [];
  const ctx = { globalThis: null, Number };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(extractTopLevel(bridge, 'fsbNotePageRecordingStart') + '\n' + extractTopLevel(bridge, 'fsbNotePageRecordingEnd'), ctx);
  await ctx.fsbNotePageRecordingStart(7, 'agent-1', { recordingRunId: 'run-1', recordingCallId: 'call-9', tool: 'click' }, { visualReason: 'Clicking Buy' });
  assert.equal(calls.length, 0, 'no host loaded: a no-op');
  ctx.FsbPageRecorderHost = {
    noteActionStart: async (input) => { calls.push(['start', JSON.parse(JSON.stringify(input))]); },
    noteActionEnd: (input) => { calls.push(['end', JSON.parse(JSON.stringify(input))]); }
  };
  await ctx.fsbNotePageRecordingStart(7, 'agent-1', { recordingRunId: 'run-1', recordingCallId: 'call-9', tool: 'click' }, { visualReason: 'Clicking Buy' });
  ctx.fsbNotePageRecordingEnd({ agentId: 'agent-1', recordingRunId: 'run-1', recordingCallId: 'call-9', tool: 'click' }, { success: false }, '7');
  assert.deepEqual(calls[0], ['start', { driver: 'mcp', tabId: 7, agentId: 'agent-1', recordingRunId: 'run-1', actionId: 'call-9', tool: 'click', reason: 'Clicking Buy' }]);
  assert.deepEqual(calls[1], ['end', { tabId: 7, agentId: 'agent-1', recordingRunId: 'run-1', actionId: 'call-9', tool: 'click', success: false }]);
  ctx.FsbPageRecorderHost = { noteActionStart: async () => { throw new Error('boom'); }, noteActionEnd: () => { throw new Error('boom'); } };
  await ctx.fsbNotePageRecordingStart(7, 'a', {}, {});
  ctx.fsbNotePageRecordingEnd({}, {}, 7);
});

// Re-pinned when a slow tick stopped counting as a failed one. The tick arms
// its alarm before it tells the page, which can take seconds on a page still
// loading, so a tick that outlasts the 750 ms wait now settles capture by its
// own answer, after the action has gone ahead.
test('page capture requires a registered visual session with an armed expiry', async () => {
  const method = functionBody(bridge, 'async _recordVisualSessionTickIfPresent(');
  const successful = { ok: true, alarmArmed: true };
  const refused = { ok: false, reason: 'storage_write_failed' };
  const cases = [
    { outcome: 'registered', starts: 1, stopped: [] },
    { outcome: 'refused', starts: 0, stopped: ['A'] },
    { outcome: 'throws', starts: 0, stopped: ['A'] },
    { outcome: 'alarm-failed', starts: 0, stopped: ['A'] },
    { outcome: 'timed-out', late: successful, starts: 1, stopped: [] },
    { outcome: 'timed-out', late: refused, starts: 0, stopped: ['A'] },
    { outcome: 'timed-out', late: new Error('disconnected'), starts: 0, stopped: ['A'] }
  ];
  for (const { outcome, late, starts: wantStarts, stopped: wantStopped } of cases) {
    const label = outcome + (late ? ' then ' + (late instanceof Error ? 'throws' : late.ok ? 'registered' : 'refused') : '');
    let releaseTick, failTick, expire, starts = 0;
    const stopped = [];
    const ctx = {
      MCPVisualSessionLifecycleUtils: { async recordVisualSessionTick() {
        if (outcome === 'throws') throw new Error('disconnected');
        if (outcome === 'timed-out') return new Promise((resolve, reject) => { releaseTick = resolve; failTick = reject; });
        if (outcome === 'refused') return refused;
        return outcome === 'alarm-failed' ? { ok: true, alarmArmed: false } : successful;
      } },
      FsbPageRecorderHost: { onVisualSessionCleared(owner) { stopped.push(owner.agentId); } },
      fsbNotePageRecordingStart() { starts++; },
      console: { warn() {} },
      setTimeout(resolve) { expire = resolve; return 1; },
      clearTimeout() {}
    };
    const client = vm.runInNewContext('({ _noteIconActivity() {}, ' + method + ' })', ctx);
    const action = client._recordVisualSessionTickIfPresent(5, 'A', { visualSession: { client: 'Codex' } });
    if (outcome === 'timed-out') {
      await new Promise(resolve => setImmediate(resolve));
      expire();
    }
    await action;
    if (outcome === 'timed-out') {
      assert.equal(starts + stopped.length, 0, label + ': the action goes ahead before the tick answers');
      if (late instanceof Error) failTick(late);
      else releaseTick(late);
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(starts, wantStarts, label);
    assert.deepEqual(stopped, wantStopped, label);
  }
});

test('a delayed tick cannot restart capture after cleanup or replace a newer tick', async () => {
  const method = functionBody(bridge, 'async _recordVisualSessionTickIfPresent(');
  for (const outcome of ['live', 'is_final', 'tab_closed', 'superseded', 'clearing']) {
    const session = new Map();
    const alarms = new Map();
    const events = [];
    let releaseTick, releaseClear, expire;
    let broadcasts = 0;
    const ctx = {
      chrome: {
        storage: { session: {
          async get(key) { return { [key]: session.get(key) }; },
          async set(values) { Object.entries(values).forEach(([k, v]) => session.set(k, v)); },
          async remove(key) { session.delete(key); }
        } },
        alarms: {
          async create(name, value) { alarms.set(name, value); },
          async clear(name) { alarms.delete(name); return true; }
        }
      },
      MCPVisualSessionUtils: require('../extension/utils/mcp-visual-session.js'),
      sendSessionStatus() {
        if (++broadcasts === 1) return new Promise(resolve => { releaseTick = resolve; });
        if (outcome === 'clearing') return new Promise(resolve => { releaseClear = resolve; });
      },
      FsbPageRecorderHost: { onVisualSessionCleared() { events.push('stop'); } },
      fsbNotePageRecordingStart() { events.push('start'); },
      console,
      setTimeout(resolve) { expire = resolve; return 1; },
      clearTimeout() {}
    };
    vm.createContext(ctx);
    vm.runInContext(read('extension/utils/mcp-visual-session-lifecycle.js'), ctx);
    const lc = ctx.MCPVisualSessionLifecycleUtils;
    const client = vm.runInContext('({ _noteIconActivity() {}, ' + method + ' })', ctx);
    const payload = { visualSession: { client: 'Codex', visualReason: 'Clicking Continue' } };
    const first = client._recordVisualSessionTickIfPresent(5, 'A', payload);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(typeof releaseTick, 'function', 'tick is waiting for its page broadcast');
    expire();
    await first;
    let clearing;
    if (outcome === 'is_final') await lc.clearVisualSession(5, { reason: 'is_final', skipBroadcast: true });
    if (outcome === 'tab_closed') await lc.handleVisualSessionLifecycleTabRemoved(5);
    if (outcome === 'superseded') await client._recordVisualSessionTickIfPresent(5, 'A', payload);
    if (outcome === 'clearing') {
      clearing = lc.clearVisualSession(5, { reason: 'is_final' });
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(typeof releaseClear, 'function', 'cleanup is still awaiting its broadcast');
    }
    const before = events.slice();
    releaseTick();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, outcome === 'live' ? ['start'] : before, outcome + ': late tick cannot change capture');
    if (clearing) { releaseClear(); await clearing; }
    if (outcome === 'is_final' || outcome === 'tab_closed' || outcome === 'clearing') {
      assert.equal(alarms.size, 0, 'cleanup removed the expiry alarm');
      assert.equal(session.size, 0, 'cleanup removed the visual session');
    }
  }
});

// Cleanup can pause at any asynchronous boundary. A new tick must not publish
// a permit or expiry until the old recorder has actually stopped.
test('ticks wait for every cleanup stage without blocking other tabs', async () => {
  for (const stage of ['read', 'broadcast', 'remove', 'alarm', 'recorder', 'missing-entry']) {
    for (const nextAgent of ['A', 'B']) {
      const session = new Map();
      const alarms = new Map();
      const events = [];
      let hold = false;
      let entered;
      let release;
      const paused = new Promise(resolve => { entered = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      const pause = async (at) => {
        if (hold && stage === at) { hold = false; entered(); await gate; }
      };
      const ctx = {
        chrome: {
          storage: { session: {
            async get(key) { if (key === 'mcpVisualSession:5') await pause('read'); return { [key]: session.get(key) }; },
            async set(values) { Object.entries(values).forEach(([k, v]) => session.set(k, v)); },
            async remove(key) { await pause('remove'); session.delete(key); }
          } },
          alarms: {
            async create(name, value) { alarms.set(name, value); },
            async clear(name) {
              if (name === 'mcpVisualDeath:5') await pause(stage === 'missing-entry' ? 'missing-entry' : 'alarm');
              alarms.delete(name);
              return true;
            }
          }
        },
        MCPVisualSessionUtils: require('../extension/utils/mcp-visual-session.js'),
        async sendSessionStatus(tabId, status) { if (status.phase === 'ended') await pause('broadcast'); },
        FsbPageRecorderHost: { async onVisualSessionCleared() { await pause('recorder'); events.push('stop'); } },
        console
      };
      vm.createContext(ctx);
      vm.runInContext(read('extension/utils/mcp-visual-session-lifecycle.js'), ctx);
      const lc = ctx.MCPVisualSessionLifecycleUtils;
      const fields = { client: 'Codex', visualReason: 'Clicking Continue' };
      const old = await lc.recordVisualSessionTick(5, 'A', fields);
      if (stage === 'missing-entry') session.clear();
      hold = true;
      const clearing = lc.clearVisualSession(5, { reason: 'timeout' });
      assert.equal(old.isCurrent(), false, 'cleanup immediately revokes the old capture');
      await paused;
      let newResult;
      const next = lc.recordVisualSessionTick(5, nextAgent, fields).then(result => {
        newResult = result;
        if (result.ok && result.isCurrent()) events.push('start');
      });
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(newResult, undefined, stage + ': new tick waits for cleanup');
      const other = await lc.recordVisualSessionTick(6, 'C', fields);
      assert.equal(other.ok, true, 'another tab proceeds while cleanup waits');
      release();
      await clearing;
      await next;
      assert.equal(newResult.ok, true, stage + ': new owner can start after cleanup');
      assert.equal(newResult.action, 'created');
      assert.equal(newResult.isCurrent(), true);
      assert.equal(newResult.alarmArmed, true);
      assert.equal(session.get('mcpVisualSession:5').agentId, nextAgent);
      assert.equal(alarms.get('mcpVisualDeath:5').when, newResult.entry.deadlineAt);
      assert.deepEqual(events, stage === 'missing-entry' ? ['start'] : ['stop', 'start']);
    }
  }
});

test('page reinjection does not replay a superseded running overlay', async () => {
  const background = readWorkerSource();
  const start = background.indexOf('async function sendSessionStatus(');
  const end = background.indexOf('function getMcpVisualSessionManager(', start);
  let resumeInjection;
  let injectionStarted;
  const injecting = new Promise(resolve => { injectionStarted = resolve; });
  let deliveries = 0;
  // Its send goes through fsbSendToMainFrame (after sendMessageWithRetry).
  const helpersAt = background.indexOf('async function fsbSendToMainFrame(');
  const helpers = background.slice(helpersAt, background.indexOf('\n// Domain keyword map: ordered array', helpersAt));
  const sendSessionStatus = vm.runInNewContext(background.slice(start, end) + '\n' + helpers + '\nsendSessionStatus', {
    chrome: { tabs: { async sendMessage() {
      deliveries += 1;
      if (deliveries === 1) throw new Error('content script unavailable');
    } } },
    ensureContentScriptInjected() {
      return new Promise(resolve => { resumeInjection = resolve; injectionStarted(); });
    },
    // The page has reported in, so the first send is a real probe.
    contentScriptAbsentTabs: new Set(),
    setTimeout() {}
  });
  let current = true;
  const delivery = sendSessionStatus(5, { phase: 'planning' }, () => current);
  await injecting;
  current = false;
  resumeInjection();
  await delivery;
  assert.equal(deliveries, 1);
});

test('cleanup waits for an in-flight storage write and revokes queued ticks', async () => {
  const session = new Map();
  const alarms = new Map();
  let release;
  let entered;
  const paused = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const ctx = {
    chrome: {
      storage: { session: {
        async get(key) { return { [key]: session.get(key) }; },
        async set(values) { entered(); await gate; Object.entries(values).forEach(([k, v]) => session.set(k, v)); },
        async remove(key) { session.delete(key); }
      } },
      alarms: {
        async create(name, value) { alarms.set(name, value); },
        async clear(name) { alarms.delete(name); return true; }
      }
    },
    MCPVisualSessionUtils: require('../extension/utils/mcp-visual-session.js'),
    console
  };
  vm.createContext(ctx);
  vm.runInContext(read('extension/utils/mcp-visual-session-lifecycle.js'), ctx);
  const lc = ctx.MCPVisualSessionLifecycleUtils;
  const fields = { client: 'Codex', visualReason: 'Clicking Continue' };
  const writing = lc.recordVisualSessionTick(5, 'A', fields);
  await paused;
  const queued = lc.recordVisualSessionTick(5, 'A', fields);
  const clearing = lc.clearVisualSession(5, { skipBroadcast: true });
  release();
  const [first, second] = await Promise.all([writing, queued, clearing]);
  assert.equal(first.isCurrent(), false);
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'session_cleared');
  assert.equal(second.isCurrent(), false);
  assert.equal(session.size, 0, 'a delayed write cannot resurrect cleared storage');
  assert.equal(alarms.size, 0, 'a delayed write cannot resurrect the alarm');
});

test('a clear limited to one agent leaves another agent\'s queued ticks current', async () => {
  async function run(clearingAgent) {
    const session = new Map();
    const alarms = new Map();
    let release;
    let entered;
    const paused = new Promise(resolve => { entered = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    const ctx = {
      chrome: {
        storage: { session: {
          async get(key) { return { [key]: session.get(key) }; },
          async set(values) { entered(); await gate; Object.entries(values).forEach(([k, v]) => session.set(k, v)); },
          async remove(key) { session.delete(key); }
        } },
        alarms: {
          async create(name, value) { alarms.set(name, value); },
          async clear(name) { alarms.delete(name); return true; }
        }
      },
      MCPVisualSessionUtils: require('../extension/utils/mcp-visual-session.js'),
      console
    };
    vm.createContext(ctx);
    vm.runInContext(read('extension/utils/mcp-visual-session-lifecycle.js'), ctx);
    const lc = ctx.MCPVisualSessionLifecycleUtils;
    const fields = { client: 'Codex', visualReason: 'Clicking Continue' };
    const writing = lc.recordVisualSessionTick(5, 'B', fields);
    await paused;
    const queued = lc.recordVisualSessionTick(5, 'B', fields);
    const clearing = lc.clearVisualSession(5, { skipBroadcast: true, agentId: clearingAgent });
    release();
    const [, second, cleared] = await Promise.all([writing, queued, clearing]);
    return { second, cleared, session, alarms };
  }

  const foreign = await run('A');
  assert.equal(foreign.cleared.action, 'noop', 'agent A does not own the tab');
  assert.equal(foreign.second.ok, true, 'B\'s tick queued behind the write still lands');
  assert.equal(foreign.second.isCurrent(), true, 'and keeps its capture permit');
  assert.equal(foreign.session.get('mcpVisualSession:5').agentId, 'B');
  assert.equal(foreign.alarms.size, 1);

  const owner = await run('B');
  assert.equal(owner.cleared.action, 'cleared');
  assert.equal(owner.second.isCurrent(), false, 'the owner\'s clear revokes the permit');
  assert.equal(owner.session.size, 0);
  assert.equal(owner.alarms.size, 0);
});

test('the Autopilot loop notes each tool call around execution and finalizes after the last frame', () => {
  // tests/agent-loop-pi-e2e.test.js runs this ("each action is marked in the page
  // recording, which ends with the run"); these pins keep the order readable.
  const startAt = loopTools.indexOf('const recording = await recordStart(run, call, tabId);');
  const executeAt = loopTools.indexOf('left = await bounded(run, () => dispatch(run, call, tabId, () => waiting, open.signal), LIMITS.callMs);');
  assert.ok(startAt !== -1 && executeAt !== -1 && startAt < executeAt, 'noteActionStart runs before the call is dispatched');
  assert.match(loopTools, /recorder\.noteActionStart\(\{\s*driver: 'autopilot',/, 'the start names the autopilot driver');
  // The end is noted on the tab the call started on, also when the run stops mid-call.
  assert.match(loopTools, /if \(left\.stopped\) \{\s*if \(recording\) recordEnd\(run, call, tabId, null\);/);
  const endAt = loopTools.indexOf('if (recording) recordEnd(run, call, tabId, raw);');
  assert.ok(executeAt < endAt && endAt < loopTools.indexOf('const landed = session.tabId;'), 'the end is noted on the start tab, before the run follows a tab change');
  assert.match(agentLoop, /await sleep\(LIMITS\.finalOverlayMs\);[^\n]*\n\s*await Tools\.endRecording\(sessionId\);/);
  assert.match(agentLoop, /finalOverlayMs: 900/);
});

test('the service worker loads the recorder and follows history deletes and session cleanup', () => {
  assert.match(background, /importScripts\('utils\/page-recording-store\.js', 'utils\/page-recorder-host\.js'\)/);
  assert.ok(background.indexOf("importScripts('utils/mcp-session-recorder.js')") < background.indexOf("'utils/page-recorder-host.js'"),
    'loaded after the MCP recorder whose patterns it reuses');
  assert.match(background, /FsbPageRecorderHost\.onHistoryDeleted\(\[sessionId\]\)/);
  assert.match(background, /FsbPageRecorderHost\.onHistoryCleared\(\)/);
  const cleanupAt = background.indexOf('async function cleanupSession(');
  const finalizeAt = background.indexOf('FsbPageRecorderHost.finalizeAutopilotSession(sessionId)', cleanupAt);
  const deleteAt = background.indexOf('activeSessions.delete(sessionId);', cleanupAt);
  assert.ok(cleanupAt !== -1 && finalizeAt > cleanupAt && finalizeAt < deleteAt,
    'cleanupSession finalizes an Autopilot recording before dropping the session');
  assert.ok(!/dom-stream|domStream|phantom-stream/.test(background), 'no retired live-preview tokens (dashboard-sunset)');
});

test('recordings pass through the vault\'s read guard the service worker loads', () => {
  const hostSource = read('extension/utils/page-recorder-host.js');
  assert.match(hostSource, /secrets: function \(\) \{ return globalScope\.fsbSecretRegistry \|\| null; \}/,
    'the host reads the worker\'s own record of filled secrets');
  assert.match(hostSource, /var clean = scrubbed\(entry\.tabId, Array\.isArray\(m\.chunks\) \? m\.chunks : \[\]\);/,
    'every batch is scrubbed for its tab before it is stored');
  assert.match(hostSource, /data: scrubbed\(track \? track\.tabId : null, data \|\| \{\}\) \|\| \{\}/,
    'and so is every marker');
  assert.match(background, /importScripts\('vault\/secret-registry\.js'\)/, 'the worker loads the record');
  // The vault pill holds the credential sheet's frame, where the user types a
  // PIN or a login: it is an FSB overlay before it reaches the page, so the
  // page capture (skipElement: [data-fsb-overlay]) never records it, and
  // neither does the overlay scene, which takes only the roles it lists.
  const pill = read('extension/content/vault-pill.js');
  const markAt = pill.indexOf("host.setAttribute('data-fsb-overlay', 'vault-pill');");
  const attachAt = pill.indexOf('document.documentElement.appendChild(host);', markAt);
  assert.ok(markAt !== -1 && attachAt > markAt, 'the vault pill is marked as an FSB overlay before it is attached');
  assert.match(pill, /attachShadow\(\{ mode: 'closed' \}\)/, 'and its sheet sits in a closed shadow root');
  assert.doesNotMatch(pill, /data-fsb-overlay-role/, 'the vault pill has no role the scene could take');
  const recorder = read('extension/content/page-recorder.js');
  assert.match(recorder, /skipElement: isFsbOverlay,/);
  assert.match(recorder, /if \(host\.getAttribute\('data-fsb-overlay'\) === 'vault-pill'\) return null;/);
  const roles = recorder.match(/var SCENE_ROLES = \{([\s\S]*?)\};/)[1];
  // The element inspector shows raw field values, passwords included.
  assert.doesNotMatch(roles, /vault|inspector/);
});

test('clearing a visual session ends that tab\'s recording track', async () => {
  const session = new Map([['mcpVisualSession:5', { tabId: 5, agentId: 'agent-1', client: 'Claude Code', deadlineAt: Date.now() + 60_000 }]]);
  const cleared = [];
  global.chrome = {
    storage: { session: {
      async get(key) { return session.has(key) ? { [key]: session.get(key) } : {}; },
      async set(values) { Object.entries(values).forEach(([k, v]) => session.set(k, v)); },
      async remove(key) { session.delete(key); }
    } },
    alarms: { async clear() { return true; }, async create() {} }
  };
  global.FsbPageRecorderHost = { onVisualSessionCleared: (entry, reason) => cleared.push([entry.tabId, reason]) };
  try {
    delete require.cache[require.resolve('../extension/utils/mcp-visual-session-lifecycle.js')];
    const lifecycle = require('../extension/utils/mcp-visual-session-lifecycle.js');
    const storageKey = lifecycle.storageKeyForTab ? lifecycle.storageKeyForTab(5) : 'mcpVisualSession:5';
    if (storageKey !== 'mcpVisualSession:5') session.set(storageKey, session.get('mcpVisualSession:5'));
    const result = await lifecycle.clearVisualSession(5, { reason: 'is_final', skipBroadcast: true });
    assert.equal(result.action, 'cleared');
    assert.deepEqual(cleared, [[5, 'is_final']]);
    const noop = await lifecycle.clearVisualSession(5, { reason: 'timeout', skipBroadcast: true });
    assert.equal(noop.action, 'noop');
    assert.equal(cleared.length, 1, 'no entry, no track end');
  } finally {
    delete global.chrome;
    delete global.FsbPageRecorderHost;
  }
});
