'use strict';

/**
 * Phase 256 Plan 04 -- lifecycle unit tests for the v0.9.62 implicit
 * visual-session contract. Extended in Phase 257 with cases J/K/L for
 * the explicit-completion (is_final) immediate-clear path.
 *
 * Source-of-truth: .planning/v0.9.62-CONTRACT.md (Field Bundle section,
 * Badge Allowlist citation), .planning/phases/256-.../256-CONTEXT.md, and
 * .planning/phases/257-.../257-CONTEXT.md.
 *
 * What this test locks:
 *   A. recordVisualSessionTick on a fresh tab writes the documented shape
 *      and creates the death alarm (TIMEOUT-01 implicit start).
 *   B. recordVisualSessionTick on the same tab+agent re-arms the window
 *      (TIMEOUT-02 sliding 60s).
 *   C. recordVisualSessionTick from a different agentId rejects
 *      (TIMEOUT-05 ownership-gating defense-in-depth).
 *   D. handleVisualSessionLifecycleAlarm at-or-after deadline clears
 *      (TIMEOUT-03 auto-clear).
 *   E. handleVisualSessionLifecycleAlarm before deadline reschedules.
 *   F. restoreVisualSessionLifecyclesFromStorage replays live entries +
 *      immediate-clears elapsed ones (TIMEOUT-04 SW-eviction replay).
 *   G. handleVisualSessionLifecycleTabRemoved cleans up storage + alarm.
 *   H. recordVisualSessionTick with non-allowlisted client rejects
 *      (defense-in-depth dual of Phase 255 BADGE_NOT_ALLOWED).
 *   I. Module structurally exposes no read-only API surface (read-tool
 *      no-op is contract-shape, not behaviour).
 *   J. clearVisualSession on an active session deletes storage, clears
 *      the alarm, and broadcasts the clear payload IMMEDIATELY (COMPLETE-01,
 *      COMPLETE-02 -- the helper Phase 257's _clearVisualSessionIfFinal
 *      invokes).
 *   K. clearVisualSession on a tab with no active session is a no-op
 *      (COMPLETE-03 -- idempotent on confused / redundant final signals).
 *   L. clearVisualSession cancels the death timer (does NOT re-arm),
 *      reinforcing COMPLETE-02.
 *   M. clearVisualSessionsForAgent clears every entry owned by one agent
 *      (delegation-terminal immediate teardown) and leaves other agents'
 *      entries untouched; unknown agent is a counted no-op; invalid
 *      agentId rejects.
 *   N. replayVisualSessionLifecycleForTab re-sends a live entry without
 *      extending its window, clears an elapsed one, leaves is_final alone,
 *      and background.js calls it on content-script ready and tab load.
 *   O. sendSessionStatus counts only an answer from the overlay handler as
 *      delivered: an empty answer, a send that never settles and a rejected
 *      send all inject the content script and send again, and a document
 *      that has only just committed is injected into without a probe.
 *   R. The entry tells the page's bar when an agent works in the tab and when
 *      it no longer does (fsbHeadsUp.outside), for the mark on the tab's icon.
 *
 * Run: node tests/mcp-visual-tick-lifecycle.test.js
 */

const path = require('path');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}

// ------------------------------------------------------------------
// In-memory chrome.storage.session + chrome.alarms fakes.
// Pattern copied verbatim from tests/mcp-bridge-client-lifecycle.test.js
// lines 118-146 (createStorageArea + createChromeMock), augmented with
// _keys() on the storage area so tests can assert key namespacing.
// ------------------------------------------------------------------

function createStorageArea(initial) {
  const store = Object.assign({}, initial || {});
  return {
    async get(keys) {
      if (keys == null) return Object.assign({}, store);
      if (Array.isArray(keys)) {
        const out = {};
        keys.forEach((key) => {
          if (Object.prototype.hasOwnProperty.call(store, key)) out[key] = store[key];
        });
        return out;
      }
      if (typeof keys === 'string') {
        return Object.prototype.hasOwnProperty.call(store, keys) ? { [keys]: store[keys] } : {};
      }
      if (typeof keys === 'object') {
        const out = {};
        Object.keys(keys).forEach((key) => {
          out[key] = Object.prototype.hasOwnProperty.call(store, key) ? store[key] : keys[key];
        });
        return out;
      }
      return Object.assign({}, store);
    },
    async set(values) {
      Object.assign(store, values);
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      list.forEach((key) => { delete store[key]; });
    },
    _dump() { return Object.assign({}, store); },
    _keys() { return Object.keys(store); }
  };
}

function createChromeMock() {
  const session = createStorageArea();
  const alarms = new Map();
  const cleared = [];
  // Phase 257 -- track create-call history (not just live state) so Case L
  // can assert "no new alarm re-armed under the same name during the clear".
  // The existing _created() returns the LIVE map for back-compat with cases
  // A-I; _createHistory() returns the append-only history.
  const createHistory = [];
  return {
    storage: { session },
    alarms: {
      async create(name, options) {
        const record = Object.assign({ name }, options || {});
        alarms.set(name, record);
        createHistory.push(record);
      },
      async clear(name) {
        cleared.push(name);
        alarms.delete(name);
        return true;
      },
      async getAll() {
        return Array.from(alarms.values());
      },
      _created() { return Array.from(alarms.values()); },
      _createHistory() { return createHistory.slice(); },
      _cleared() { return cleared.slice(); }
    }
  };
}

// ------------------------------------------------------------------
// Harness: load the v0.9.36 utils, install the chrome mock + a fake
// sendSessionStatus on the Node global, then re-require the lifecycle
// module with a clean require.cache slot so the IIFE rebinds against
// the fresh global state.
// ------------------------------------------------------------------

const LIFECYCLE_MODULE_PATH = require.resolve('../extension/utils/mcp-visual-session-lifecycle.js');
const VISUAL_SESSION_UTILS_PATH = require.resolve('../extension/utils/mcp-visual-session.js');
const { buildOverlayState, shouldApplyOverlayState } = require('../extension/utils/overlay-state.js');

function setupHarness() {
  const chromeMock = createChromeMock();
  const capturedStatusBroadcasts = [];

  global.chrome = chromeMock;
  global.MCPVisualSessionUtils = require(VISUAL_SESSION_UTILS_PATH);
  global.sendSessionStatus = async (tabId, statusData) => {
    capturedStatusBroadcasts.push({ tabId, statusData });
  };

  delete require.cache[LIFECYCLE_MODULE_PATH];
  const lc = require(LIFECYCLE_MODULE_PATH);

  return {
    chromeMock,
    lc,
    capturedStatusBroadcasts,
    resetBroadcasts() { capturedStatusBroadcasts.length = 0; }
  };
}

// ------------------------------------------------------------------
// Cases A through I
// ------------------------------------------------------------------

async function caseA() {
  console.log('\n--- Case A: implicit start on fresh tab (TIMEOUT-01) ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();

  const before = Date.now();
  const result = await lc.recordVisualSessionTick(42, 'agent_abc', {
    visualReason: 'Logging in',
    client: 'Claude',
    isFinal: false
  });
  const after = Date.now();

  check(result && result.ok === true && result.action === 'created', 'A.1 recordVisualSessionTick returned ok=true action=created');
  check(result.alarmArmed === true, 'a new recording can rely on the expiry alarm');
  const stored = await chromeMock.storage.session.get(['mcpVisualSession:42']);
  const entry = stored['mcpVisualSession:42'];
  check(entry && entry.tabId === 42, 'A.2 entry persisted under mcpVisualSession:42');
  check(entry && entry.agentId === 'agent_abc', 'A.3 entry.agentId matches caller');
  check(entry && entry.client === 'Claude', 'A.4 entry.client normalised to canonical label');
  check(entry && entry.visualReason === 'Logging in', 'A.5 entry.visualReason trimmed');
  check(entry && entry.startedAt >= before && entry.startedAt <= after, 'A.6 entry.startedAt within now()-window');
  check(entry && entry.deadlineAt === entry.lastTickAt + 60000, 'A.7 deadlineAt = lastTickAt + 60000 (TIMEOUT-01)');
  check(entry && entry.isFinal === false, 'A.8 entry.isFinal mirrors caller');

  const alarms = chromeMock.alarms._created();
  const deathAlarm = alarms.find((a) => a.name === 'mcpVisualDeath:42');
  check(!!deathAlarm, 'A.9 chrome.alarms entry mcpVisualDeath:42 created');
  check(deathAlarm && deathAlarm.when === entry.deadlineAt, 'A.10 alarm when=entry.deadlineAt');

  check(capturedStatusBroadcasts.length === 1, 'A.11 sendSessionStatus broadcast fired once');
  check(capturedStatusBroadcasts[0] && capturedStatusBroadcasts[0].tabId === 42, 'A.12 broadcast went to tabId 42');
  check(capturedStatusBroadcasts[0] && capturedStatusBroadcasts[0].statusData && capturedStatusBroadcasts[0].statusData.clientLabel === 'Claude', 'A.13 broadcast carries clientLabel=Claude');
  // The status pill shows the agent id on hover, for when two agents share a client.
  check(capturedStatusBroadcasts[0] && capturedStatusBroadcasts[0].statusData && capturedStatusBroadcasts[0].statusData.agentId === 'agent_abc', 'A.14 broadcast carries the caller agentId for the pill hover row');
  chromeMock.alarms.create = async () => { throw new Error('alarm unavailable'); };
  const refreshed = await lc.recordVisualSessionTick(42, 'agent_abc', { visualReason: 'Next step', client: 'Claude' });
  check(refreshed.ok === true && refreshed.alarmArmed === false, 'a stored visual tick reports a missing capture expiry');
}

async function caseB() {
  console.log('\n--- Case B: sliding re-arm on same tab+agent (TIMEOUT-02) ---');
  const { chromeMock, lc } = setupHarness();

  await lc.recordVisualSessionTick(99, 'agent_xyz', { visualReason: 'Step 1', client: 'Codex' });
  const first = (await chromeMock.storage.session.get(['mcpVisualSession:99']))['mcpVisualSession:99'];
  const firstAlarmList = chromeMock.alarms._created().filter((a) => a.name === 'mcpVisualDeath:99');
  check(firstAlarmList.length === 1, 'B.0 first tick created exactly one alarm');

  // Ensure the second tick lands on a strictly-later millisecond reading.
  await new Promise((resolve) => setTimeout(resolve, 10));

  await lc.recordVisualSessionTick(99, 'agent_xyz', { visualReason: 'Step 2', client: 'Codex' });
  const second = (await chromeMock.storage.session.get(['mcpVisualSession:99']))['mcpVisualSession:99'];
  const secondAlarms = chromeMock.alarms._created().filter((a) => a.name === 'mcpVisualDeath:99');

  check(second.startedAt === first.startedAt, 'B.1 startedAt preserved across ticks');
  check(second.lastTickAt > first.lastTickAt, 'B.2 lastTickAt advanced (TIMEOUT-02)');
  check(second.deadlineAt === second.lastTickAt + 60000, 'B.3 deadlineAt = new lastTickAt + 60000');
  check(second.visualReason === 'Step 2', 'B.4 visualReason refreshed');
  check(secondAlarms.length === 1 && secondAlarms[0].when === second.deadlineAt, 'B.5 alarm replaced with new when');
  check(chromeMock.alarms._cleared().filter((name) => name === 'mcpVisualDeath:99').length >= 1, 'B.6 previous alarm cleared before re-create');
}

async function caseC() {
  console.log('\n--- Case C: cross-agent tick rejected (TIMEOUT-05 defense-in-depth) ---');
  const { chromeMock, lc } = setupHarness();

  await lc.recordVisualSessionTick(7, 'agent_owner', { visualReason: 'reason', client: 'Claude' });
  const before = (await chromeMock.storage.session.get(['mcpVisualSession:7']))['mcpVisualSession:7'];

  const result = await lc.recordVisualSessionTick(7, 'agent_intruder', { visualReason: 'intruder reason', client: 'Claude' });
  const after = (await chromeMock.storage.session.get(['mcpVisualSession:7']))['mcpVisualSession:7'];

  check(result && result.ok === false && result.reason === 'agent_mismatch', 'C.1 cross-agent tick returns ok=false reason=agent_mismatch (TIMEOUT-05 defense-in-depth)');
  check(before.lastTickAt === after.lastTickAt, 'C.2 storage entry not mutated by cross-agent tick');
  check(before.visualReason === after.visualReason, 'C.3 visualReason unchanged on rejection');
  check(before.agentId === after.agentId, 'C.4 agentId unchanged on rejection');
}

async function caseD() {
  console.log('\n--- Case D: alarm fires at-or-after deadline -> auto-clear (TIMEOUT-03) ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();

  await lc.recordVisualSessionTick(11, 'agent_a', { visualReason: 'r', client: 'Gemini' });
  const key = 'mcpVisualSession:11';

  // Force the deadline into the past by mutating storage directly so the
  // alarm handler takes the auto-clear branch deterministically.
  const entry = (await chromeMock.storage.session.get([key]))[key];
  entry.deadlineAt = Date.now() - 1000;
  await chromeMock.storage.session.set({ [key]: entry });
  capturedStatusBroadcasts.length = 0;

  const r = await lc.handleVisualSessionLifecycleAlarm({ name: 'mcpVisualDeath:11' });
  check(r && r.ok === true && r.action === 'cleared', 'D.1 handler returned action=cleared (TIMEOUT-03)');

  const post = (await chromeMock.storage.session.get([key]))[key];
  check(post === undefined, 'D.2 storage entry removed');
  check(capturedStatusBroadcasts.length === 1, 'D.3 one clear-broadcast fired');
  check(capturedStatusBroadcasts[0] && capturedStatusBroadcasts[0].statusData && capturedStatusBroadcasts[0].statusData.phase === 'ended', 'D.4 clear broadcast carries phase=ended');
  check(chromeMock.alarms._cleared().includes('mcpVisualDeath:11'), 'D.5 alarm cleared');
}

async function caseE() {
  console.log('\n--- Case E: alarm fires BEFORE deadline -> reschedule, no clear ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();

  await lc.recordVisualSessionTick(22, 'agent_b', { visualReason: 'r2', client: 'Cursor' });
  const key = 'mcpVisualSession:22';
  const entry = (await chromeMock.storage.session.get([key]))[key];
  const futureDeadline = Date.now() + 30000;
  entry.deadlineAt = futureDeadline;
  await chromeMock.storage.session.set({ [key]: entry });
  capturedStatusBroadcasts.length = 0;

  const r = await lc.handleVisualSessionLifecycleAlarm({ name: 'mcpVisualDeath:22' });
  check(r && r.ok === true && r.action === 'rescheduled', 'E.1 early-fire returned action=rescheduled');

  const post = (await chromeMock.storage.session.get([key]))[key];
  check(post && post.deadlineAt === futureDeadline, 'E.2 storage entry NOT removed on early fire');

  const reAlarms = chromeMock.alarms._created().filter((a) => a.name === 'mcpVisualDeath:22');
  check(reAlarms.length >= 1 && reAlarms[reAlarms.length - 1].when === futureDeadline, 'E.3 alarm rescheduled at the original deadlineAt');
  check(capturedStatusBroadcasts.length === 0, 'E.4 no clear-broadcast on early fire');
}

async function caseF() {
  console.log('\n--- Case F: SW-eviction restore replays live + clears elapsed (TIMEOUT-04) ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();
  const now = Date.now();

  await chromeMock.storage.session.set({
    'mcpVisualSession:101': {
      tabId: 101,
      agentId: 'agent_live',
      client: 'Claude',
      visualReason: 'live',
      startedAt: now - 10000,
      lastTickAt: now - 10000,
      deadlineAt: now + 50000,
      isFinal: false
    },
    'mcpVisualSession:102': {
      tabId: 102,
      agentId: 'agent_dead',
      client: 'Codex',
      visualReason: 'dead',
      startedAt: now - 120000,
      lastTickAt: now - 120000,
      deadlineAt: now - 60000,
      isFinal: false
    },
    'mcpVisualSession:103': {
      // Malformed: missing agentId. Should be dropped.
      tabId: 103,
      client: 'Claude',
      visualReason: 'malformed',
      startedAt: now,
      lastTickAt: now,
      deadlineAt: now + 30000,
      isFinal: false
    }
  });

  const r = await lc.restoreVisualSessionLifecyclesFromStorage();
  check(r && r.ok === true, 'F.1 restore returned ok=true');
  check(r.restored === 1, 'F.2 one live entry restored');
  check(r.cleared === 1, 'F.3 one elapsed entry cleared');
  check(r.dropped === 1, 'F.4 one malformed entry dropped');

  const liveStored = (await chromeMock.storage.session.get(['mcpVisualSession:101']))['mcpVisualSession:101'];
  check(liveStored && liveStored.deadlineAt === now + 50000, 'F.5 live entry deadline preserved (TIMEOUT-04 -- deadline arithmetic does NOT silently reset)');

  const deadStored = (await chromeMock.storage.session.get(['mcpVisualSession:102']))['mcpVisualSession:102'];
  check(deadStored === undefined, 'F.6 elapsed entry removed');

  const malformedStored = (await chromeMock.storage.session.get(['mcpVisualSession:103']))['mcpVisualSession:103'];
  check(malformedStored === undefined, 'F.7 malformed entry removed');

  const liveAlarm = chromeMock.alarms._created().find((a) => a.name === 'mcpVisualDeath:101');
  check(liveAlarm && liveAlarm.when === now + 50000, 'F.8 alarm re-armed for live entry with original when');

  const elapsedAlarm = chromeMock.alarms._created().find((a) => a.name === 'mcpVisualDeath:102');
  check(!elapsedAlarm, 'F.9 no alarm created for elapsed entry (it was auto-cleared, not rearmed)');
  check(capturedStatusBroadcasts[0]?.statusData.sessionToken === 'lifecycle:102',
    'F.10 a legacy entry clears the token an already-open page received');
}

async function caseG() {
  console.log('\n--- Case G: tab-removed cleanup (no broadcast; tab is gone) ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();

  await lc.recordVisualSessionTick(55, 'agent_c', { visualReason: 'r', client: 'Antigravity' });
  capturedStatusBroadcasts.length = 0;

  await lc.handleVisualSessionLifecycleTabRemoved(55);

  const post = (await chromeMock.storage.session.get(['mcpVisualSession:55']))['mcpVisualSession:55'];
  check(post === undefined, 'G.1 storage entry removed on tab close');
  check(chromeMock.alarms._cleared().includes('mcpVisualDeath:55'), 'G.2 alarm cleared on tab close');
  // Tab-removed MUST NOT broadcast (the tab is gone; no consumer).
  check(capturedStatusBroadcasts.length === 0, 'G.3 no overlay broadcast on tab close');
}

async function caseH() {
  console.log('\n--- Case H: client allowlist defense-in-depth ---');
  const { chromeMock, lc } = setupHarness();

  const r = await lc.recordVisualSessionTick(77, 'agent_d', { visualReason: 'r', client: 'NotARealClient' });
  check(r && r.ok === false && r.reason === 'client_not_allowed', 'H.1 non-allowlisted client rejected at lifecycle layer (defense-in-depth dual of Phase 255 BADGE_NOT_ALLOWED)');

  const stored = (await chromeMock.storage.session.get(['mcpVisualSession:77']))['mcpVisualSession:77'];
  check(stored === undefined, 'H.2 no storage write on allowlist rejection');

  const alarms = chromeMock.alarms._created().filter((a) => a.name === 'mcpVisualDeath:77');
  check(alarms.length === 0, 'H.3 no alarm create on allowlist rejection');
}

function caseI() {
  console.log('\n--- Case I: module surface shape (read-tool no-op is structural) ---');
  const { lc } = setupHarness();
  const exportedNames = Object.keys(lc).sort();
  const expected = [
    'MCP_VISUAL_LIFECYCLE_ALARM_PREFIX',
    'MCP_VISUAL_LIFECYCLE_DEATH_MS',
    'MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX',
    'clearVisualSession',
    'clearVisualSessionsForAgent',
    'handleVisualSessionLifecycleAlarm',
    'handleVisualSessionLifecycleTabRemoved',
    'recordVisualSessionTick',
    'restoreVisualSessionLifecyclesFromStorage'
  ];

  for (const name of expected) {
    check(exportedNames.includes(name), 'I.1 module exports ' + name);
  }

  // Read-only-tool no-op is STRUCTURAL: the lifecycle module exposes NO
  // read-tool surface. Read tools route through different methods in
  // mcp-bridge-client.js (_handleGetDOM, _handleReadPage, etc.) and never
  // reach _handleExecuteAction where recordVisualSessionTick is wired
  // (Plan 03). The lifecycle module's contract is "action-tool-only by
  // construction" -- read tools are structurally precluded.
  const forbidden = ['recordReadOnlyTick', 'handleReadOnlyTool', 'readToolNoOp'];
  for (const name of forbidden) {
    check(!exportedNames.includes(name), 'I.2 module does NOT export read-tool surface ' + name + ' (read tools structurally precluded)');
  }

  // Constant sanity: the published prefixes / TTL match the contract.
  check(lc.MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX === 'mcpVisualSession:', 'I.3 storage prefix exported as mcpVisualSession:');
  check(lc.MCP_VISUAL_LIFECYCLE_ALARM_PREFIX === 'mcpVisualDeath:', 'I.4 alarm prefix exported as mcpVisualDeath:');
  check(lc.MCP_VISUAL_LIFECYCLE_DEATH_MS === 60000, 'I.5 death TTL exported as 60000 ms');
}

// ------------------------------------------------------------------
// Cases J / K / L -- Phase 257 explicit-completion (is_final) coverage
// ------------------------------------------------------------------

async function caseJ() {
  console.log('\n--- Case J: clearVisualSession immediate clear on active session (COMPLETE-01, COMPLETE-02) ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();

  await lc.recordVisualSessionTick(88, 'agent_complete', { visualReason: 'Final task step', client: 'Claude', isFinal: false });
  const tickStored = (await chromeMock.storage.session.get(['mcpVisualSession:88']))['mcpVisualSession:88'];
  check(tickStored && tickStored.tabId === 88, 'J.0 precondition: active session entry exists at mcpVisualSession:88');
  const tickAlarm = chromeMock.alarms._created().find((a) => a.name === 'mcpVisualDeath:88');
  check(!!tickAlarm, 'J.0b precondition: mcpVisualDeath:88 alarm armed');

  capturedStatusBroadcasts.length = 0;
  const clearedBefore = chromeMock.alarms._cleared().slice();

  const r = await lc.clearVisualSession(88, { reason: 'is_final' });

  check(r && r.ok === true && r.action === 'cleared', 'J.1 clearVisualSession returned ok=true action=cleared (COMPLETE-01)');
  const post = (await chromeMock.storage.session.get(['mcpVisualSession:88']))['mcpVisualSession:88'];
  check(post === undefined, 'J.2 storage entry removed immediately (COMPLETE-02 -- no 60s wait)');
  check(capturedStatusBroadcasts.length === 1, 'J.3 exactly one clear-broadcast fired (renderer clear hook invoked)');
  check(capturedStatusBroadcasts[0] && capturedStatusBroadcasts[0].statusData && capturedStatusBroadcasts[0].statusData.phase === 'ended', 'J.4 clear broadcast carries phase=ended (v0.9.36 renderer-compatible)');
  check(capturedStatusBroadcasts[0] && capturedStatusBroadcasts[0].tabId === 88, 'J.5 broadcast targeted the correct tab');
  const clearedAfter = chromeMock.alarms._cleared();
  const newlyCleared = clearedAfter.slice(clearedBefore.length);
  check(newlyCleared.includes('mcpVisualDeath:88'), 'J.6 mcpVisualDeath:88 alarm cancelled (death timer cancelled, not merely re-armed)');
}

async function caseK() {
  console.log('\n--- Case K: clearVisualSession on no-active-session is a no-op (COMPLETE-03) ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();

  const pre = (await chromeMock.storage.session.get(['mcpVisualSession:89']))['mcpVisualSession:89'];
  check(pre === undefined, 'K.0 precondition: no active session at mcpVisualSession:89');
  capturedStatusBroadcasts.length = 0;

  const r = await lc.clearVisualSession(89, { reason: 'is_final' });

  check(r && r.ok === true && r.action === 'noop', 'K.1 clearVisualSession returned ok=true action=noop (COMPLETE-03 idempotent)');
  const post = (await chromeMock.storage.session.get(['mcpVisualSession:89']))['mcpVisualSession:89'];
  check(post === undefined, 'K.2 storage remains empty (no write on no-op)');
  check(capturedStatusBroadcasts.length === 0, 'K.3 no broadcast fired on no-op (no overlay flash)');
  // Note: the Phase 256 helper still calls chrome.alarms.clear as a safety
  // measure on the no-entry branch (extension/utils/mcp-visual-session-lifecycle.js
  // line 434). That call is a no-op for a non-existent alarm and is NOT a
  // Phase 257 regression -- it is documented Phase 256 defense-in-depth.
  // Case K asserts the OBSERVABLE no-op invariants: no storage mutation
  // and no broadcast.
  // No typed error / exception should have been thrown:
  check(r && !r.error && r.ok !== false, 'K.4 no error or rejection envelope (COMPLETE-03 -- confused final signals do not pollute logs)');
}

async function caseL() {
  console.log('\n--- Case L: clearVisualSession cancels the death timer (COMPLETE-02 reinforcement) ---');
  const { chromeMock, lc } = setupHarness();

  await lc.recordVisualSessionTick(91, 'agent_l', { visualReason: 'final', client: 'Codex', isFinal: false });
  const tickHistoryBefore = chromeMock.alarms._createHistory().filter((a) => a.name === 'mcpVisualDeath:91');
  check(tickHistoryBefore.length === 1, 'L.0 precondition: exactly one mcpVisualDeath:91 alarm armed');

  await lc.clearVisualSession(91, { reason: 'is_final' });

  // After clear, the alarm must be gone from getAll() AND no new alarm
  // re-armed under the same name. The 60s death timer is cancelled, not
  // refreshed.
  const remaining = await chromeMock.alarms.getAll();
  const stillArmed = remaining.find((a) => a.name === 'mcpVisualDeath:91');
  check(!stillArmed, 'L.1 mcpVisualDeath:91 alarm not present after clear (death timer cancelled)');

  const allCreatedForTab = chromeMock.alarms._createHistory().filter((a) => a.name === 'mcpVisualDeath:91');
  check(allCreatedForTab.length === 1, 'L.2 no new alarm re-armed after clear (created count remains at 1 -- the original tick)');

  check(chromeMock.alarms._cleared().filter((name) => name === 'mcpVisualDeath:91').length >= 1, 'L.3 chrome.alarms.clear called for mcpVisualDeath:91 at least once during the clear path');
}

async function caseM() {
  console.log('\n--- Case M: clearVisualSessionsForAgent clears one agent\'s entries (delegation terminal) ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();

  await lc.recordVisualSessionTick(201, 'agent_term', { visualReason: 'step a', client: 'Claude' });
  await lc.recordVisualSessionTick(202, 'agent_term', { visualReason: 'step b', client: 'Claude' });
  await lc.recordVisualSessionTick(203, 'agent_other', { visualReason: 'other work', client: 'Codex' });
  capturedStatusBroadcasts.length = 0;
  const clearedBefore = chromeMock.alarms._cleared().length;

  const r = await lc.clearVisualSessionsForAgent('agent_term', { reason: 'delegation_terminal' });

  check(r && r.ok === true && r.cleared === 2, 'M.1 returned ok=true cleared=2 for the owning agent');
  const dump = chromeMock.storage.session._dump();
  check(dump['mcpVisualSession:201'] === undefined && dump['mcpVisualSession:202'] === undefined, 'M.2 both owned entries removed from storage');
  check(dump['mcpVisualSession:203'] && dump['mcpVisualSession:203'].agentId === 'agent_other', 'M.3 other agent\'s entry untouched');

  check(capturedStatusBroadcasts.length === 2, 'M.4 exactly two clear-broadcasts fired');
  const broadcastTabs = capturedStatusBroadcasts.map((b) => b.tabId).sort();
  check(broadcastTabs[0] === 201 && broadcastTabs[1] === 202, 'M.5 broadcasts targeted tabs 201 and 202');
  check(capturedStatusBroadcasts.every((b) => b.statusData && b.statusData.phase === 'ended'), 'M.6 every broadcast carries phase=ended');
  check(capturedStatusBroadcasts.every((b) => b.statusData && b.statusData.reason === 'delegation_terminal'), 'M.7 every broadcast carries reason=delegation_terminal');

  const newlyCleared = chromeMock.alarms._cleared().slice(clearedBefore);
  check(newlyCleared.includes('mcpVisualDeath:201') && newlyCleared.includes('mcpVisualDeath:202'), 'M.8 death timers cancelled for both owned tabs');
  const remaining = await chromeMock.alarms.getAll();
  check(!!remaining.find((a) => a.name === 'mcpVisualDeath:203'), 'M.9 other agent\'s death timer still armed');

  capturedStatusBroadcasts.length = 0;
  const rUnknown = await lc.clearVisualSessionsForAgent('agent_never_seen', { reason: 'delegation_terminal' });
  check(rUnknown && rUnknown.ok === true && rUnknown.cleared === 0, 'M.10 unknown agent returns ok=true cleared=0');
  check(capturedStatusBroadcasts.length === 0, 'M.11 unknown agent fires no broadcasts');

  const rInvalid = await lc.clearVisualSessionsForAgent('   ', { reason: 'delegation_terminal' });
  check(rInvalid && rInvalid.ok === false && rInvalid.reason === 'invalid_agent_id', 'M.12 blank agentId rejects with invalid_agent_id');
  const rNonString = await lc.clearVisualSessionsForAgent(42, { reason: 'delegation_terminal' });
  check(rNonString && rNonString.ok === false && rNonString.reason === 'invalid_agent_id', 'M.13 non-string agentId rejects with invalid_agent_id');
}

async function caseN() {
  console.log('\n--- Case N: an implicit session can restart on the same page ---');
  const { lc, capturedStatusBroadcasts } = setupHarness();
  const options = { visualReason: 'First action', client: 'Codex' };
  await lc.recordVisualSessionTick(42, 'agent_a', options);

  delete require.cache[LIFECYCLE_MODULE_PATH];
  const restartedWorker = require(LIFECYCLE_MODULE_PATH);
  await restartedWorker.recordVisualSessionTick(42, 'agent_a', { ...options, visualReason: 'Follow-up action' });
  await restartedWorker.clearVisualSession(42, { reason: 'is_final' });
  await restartedWorker.recordVisualSessionTick(42, 'agent_a', { ...options, visualReason: 'Next session' });

  const [first, followUp, clear, next] = capturedStatusBroadcasts.map(({ statusData }) => buildOverlayState(statusData));
  check(followUp.sessionToken === first.sessionToken && followUp.version > first.version,
    'N.1 the worker restart preserves the session token and advances the version');
  check(clear.sessionToken === followUp.sessionToken && clear.version > followUp.version,
    'N.2 cleanup follows the latest tick version for the session it clears');
  check(next.sessionToken !== clear.sessionToken && shouldApplyOverlayState(clear, next),
    'N.3 the next session appears on the same page after cleanup');
  check(!shouldApplyOverlayState(next, clear), 'N.4 a late clear cannot hide the next session');
  check(!shouldApplyOverlayState(followUp, first), 'N.5 a delayed older tick cannot overwrite the latest status');
}

async function caseO() {
  console.log('\n--- Case O: timeouts serialize with action ticks on the same tab ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();
  const fields = { visualReason: 'Activity', client: 'Codex' };
  const key = 'mcpVisualSession:23';
  const name = 'mcpVisualDeath:23';
  const first = await lc.recordVisualSessionTick(23, 'agent_a', fields);
  first.entry.deadlineAt = Date.now() - 1;

  const storage = chromeMock.storage.session;
  const write = storage.set;
  let releaseWrite;
  let writing;
  const writeStarted = new Promise(resolve => { writing = resolve; });
  storage.set = async entries => {
    await new Promise(resolve => { releaseWrite = resolve; writing(); });
    return write(entries);
  };
  const refreshing = lc.recordVisualSessionTick(23, 'agent_a', fields);
  await writeStarted;
  const staleAlarm = lc.handleVisualSessionLifecycleAlarm({ name });
  await new Promise(setImmediate);
  releaseWrite();
  const [fresh, expiry] = await Promise.all([refreshing, staleAlarm]);
  storage.set = write;

  check(fresh.ok && fresh.isCurrent(), 'O.1 a queued stale alarm leaves the refreshed tick current');
  check(expiry.action === 'rescheduled', 'O.2 a stale alarm uses the current deadline');
  check((await storage.get(key))[key]?.deadlineAt === fresh.entry.deadlineAt,
    'O.3 the refreshed session remains stored');
  check(chromeMock.alarms._created().find(alarm => alarm.name === name)?.when === fresh.entry.deadlineAt,
    'O.4 the alarm is scheduled for the refreshed deadline');
  check(capturedStatusBroadcasts.every(({ statusData }) => statusData.phase !== 'ended'),
    'O.5 the stale alarm sends no clear');

  fresh.entry.deadlineAt = Date.now() - 1;
  const sender = global.sendSessionStatus;
  let releaseClear;
  let clearing;
  const clearStarted = new Promise(resolve => { clearing = resolve; });
  global.sendSessionStatus = async (tabId, statusData) => {
    if (statusData.phase === 'ended') {
      await new Promise(resolve => { releaseClear = resolve; clearing(); });
    }
    return sender(tabId, statusData);
  };
  const actualExpiry = lc.handleVisualSessionLifecycleAlarm({ name });
  await clearStarted;
  const restarting = lc.recordVisualSessionTick(23, 'agent_a', fields);
  releaseClear();
  const [expired, restarted] = await Promise.all([actualExpiry, restarting]);
  check(expired.action === 'cleared' && !fresh.isCurrent(), 'O.6 expiry revokes the ended session');
  check(restarted.ok && restarted.action === 'created' && restarted.isCurrent(),
    'O.7 a tick queued behind expiry starts a new session');
  check(restarted.entry.sessionToken !== fresh.entry.sessionToken, 'O.8 the restarted session has a new token');
}

async function caseP() {
  console.log('\n--- Case P: startup restore uses the latest deadline ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();
  const fields = { visualReason: 'Activity', client: 'Codex' };
  const key = 'mcpVisualSession:24';
  const first = await lc.recordVisualSessionTick(24, 'agent_a', fields);
  first.entry.deadlineAt = Date.now() - 1;

  const read = chromeMock.storage.session.get;
  let resumeScan;
  let scanning;
  const scanStarted = new Promise(resolve => { scanning = resolve; });
  chromeMock.storage.session.get = async keys => {
    const snapshot = await read(keys);
    if (keys === null) {
      await new Promise(resolve => { resumeScan = resolve; scanning(); });
    }
    return snapshot;
  };
  const restoring = lc.restoreVisualSessionLifecyclesFromStorage();
  await scanStarted;
  const fresh = await lc.recordVisualSessionTick(24, 'agent_a', fields);
  resumeScan();
  const result = await restoring;
  check(result.restored === 1 && result.cleared === 0, 'P.1 restore accounts for the newer tick');
  check((await read(key))[key]?.deadlineAt === fresh.entry.deadlineAt && fresh.isCurrent(),
    'P.2 restore preserves the active session and its capture');
  check(capturedStatusBroadcasts.every(({ statusData }) => statusData.phase !== 'ended'),
    'P.3 restore sends no clear for an obsolete deadline');
}

// ------------------------------------------------------------------
// Driver
// ------------------------------------------------------------------

// ------------------------------------------------------------------
// Case N -- replay on page load. open_tab / navigate record their tick
// before the destination page has a content script, so the tick's own
// broadcast is lost; background.js replays the entry when the tab finishes
// loading and when the page's content script reports ready.
// ------------------------------------------------------------------

async function caseN() {
  console.log('\n--- Case N: replayVisualSessionLifecycleForTab (overlay after open_tab / navigate) ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();

  const none = await lc.replayVisualSessionLifecycleForTab(500);
  check(none && none.ok === true && none.action === 'noop', 'N.1 no entry -> noop');
  check(capturedStatusBroadcasts.length === 0, 'N.2 no entry -> nothing broadcast');

  await lc.recordVisualSessionTick(501, 'agent_replay', { visualReason: 'Opening the page', client: 'Claude' });
  const before = (await chromeMock.storage.session.get(['mcpVisualSession:501']))['mcpVisualSession:501'];
  const createsBefore = chromeMock.alarms._createHistory().length;
  capturedStatusBroadcasts.length = 0;

  const live = await lc.replayVisualSessionLifecycleForTab(501);
  const after = (await chromeMock.storage.session.get(['mcpVisualSession:501']))['mcpVisualSession:501'];
  check(live && live.ok === true && live.action === 'replayed', 'N.3 live entry -> replayed');
  check(capturedStatusBroadcasts.length === 1 && capturedStatusBroadcasts[0].tabId === 501, 'N.4 one running broadcast to the tab');
  check(capturedStatusBroadcasts[0] && capturedStatusBroadcasts[0].statusData
    && capturedStatusBroadcasts[0].statusData.clientLabel === 'Claude', 'N.5 broadcast carries the client label');
  check(after && after.deadlineAt === before.deadlineAt && after.lastTickAt === before.lastTickAt,
    'N.6 a replay does not extend the 60 s window');
  check(chromeMock.alarms._createHistory().length === createsBefore, 'N.7 a replay arms no new alarm');

  await chromeMock.storage.session.set({ 'mcpVisualSession:502': {
    tabId: 502, agentId: 'agent_replay', client: 'Claude', visualReason: 'Old step',
    startedAt: Date.now() - 120000, lastTickAt: Date.now() - 90000, deadlineAt: Date.now() - 30000, isFinal: false
  } });
  capturedStatusBroadcasts.length = 0;
  const elapsed = await lc.replayVisualSessionLifecycleForTab(502);
  const gone = (await chromeMock.storage.session.get(['mcpVisualSession:502']))['mcpVisualSession:502'];
  check(elapsed && elapsed.action === 'cleared', 'N.8 elapsed entry -> cleared instead of replayed');
  check(gone === undefined, 'N.9 elapsed entry removed from storage');
  check(capturedStatusBroadcasts.length === 1 && capturedStatusBroadcasts[0].statusData.phase === 'ended',
    'N.10 elapsed entry broadcasts the clear payload, not a running one');

  await chromeMock.storage.session.set({ 'mcpVisualSession:503': {
    tabId: 503, agentId: 'agent_replay', client: 'Claude', visualReason: 'Done',
    startedAt: Date.now(), lastTickAt: Date.now(), deadlineAt: Date.now() + 60000, isFinal: true
  } });
  capturedStatusBroadcasts.length = 0;
  const finished = await lc.replayVisualSessionLifecycleForTab(503);
  check(finished && finished.action === 'noop' && capturedStatusBroadcasts.length === 0,
    'N.11 an is_final entry is not brought back');

  const invalid = await lc.replayVisualSessionLifecycleForTab(0);
  check(invalid && invalid.ok === false && invalid.reason === 'invalid_tab_id', 'N.12 invalid tab id rejected');

  // background.js wiring: both content-script ready signals and tab load.
  const fs = require('fs');
  const bg = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');
  const chained = bg.match(/\.then\(\(replayed\) => replayed \|\| replayMcpVisualLifecycleForTab\(tabId\)\)/g) || [];
  check(chained.length === 2, 'N.13 port_ready and contentScriptReady fall through to the implicit replay');
  const onUpdatedStart = bg.indexOf("fsbTriggerRearmLiveObserversForTab(tabId, 'tabs.onUpdated.complete')");
  const onUpdatedEnd = onUpdatedStart >= 0 ? bg.indexOf('\n});\n', onUpdatedStart) : -1;
  const onUpdatedBlock = onUpdatedEnd > onUpdatedStart ? bg.slice(onUpdatedStart, onUpdatedEnd) : '';
  check(onUpdatedBlock.includes('replayMcpVisualLifecycleForTab(tabId)'), 'N.14 tabs.onUpdated complete replays the implicit session');
  check(/function replayMcpVisualLifecycleForTab\(tabId\) \{\n  if \(hasExplicitMcpVisualSession\(tabId\)\) return Promise\.resolve\(null\);/.test(bg),
    'N.15 an explicit start_visual_session session on the tab takes precedence');
}

// ------------------------------------------------------------------
// Case O -- delivery to a page with no content script. sendSessionStatus is
// the only path that injects for the overlay, and it used to inject only when
// its first send threw. Chrome rejects a send to a tab with no receiver; Safari
// answers empty or does not settle, so the overlay never appeared on a page an
// agent had just opened. Only an answer from the overlay handler may count as
// delivered, and a document that has only just committed is injected into
// without probing it first.
// ------------------------------------------------------------------

function loadSendSessionStatus(sendMessage, absentTabs) {
  const fs = require('fs');
  const vm = require('vm');
  const bg = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');
  // Prefix only: the signature also takes an isCurrent fence.
  const start = bg.indexOf('async function sendSessionStatus(');
  const end = bg.indexOf('\nfunction getMcpVisualSessionManager()', start);
  // Shorten the caps so a send that never settles costs milliseconds here.
  // The send goes through fsbSendToMainFrame, defined after
  // sendMessageWithRetry; with no FsbPlatform it is Chrome's plain send.
  const helpersAt = bg.indexOf('async function fsbSendToMainFrame(');
  const helpers = bg.slice(helpersAt, bg.indexOf('\n// Domain keyword map: ordered array', helpersAt));
  const source = bg.slice(start, end).replace(/, 750\)/g, ', 30)').replace(', 1000)', ', 60)') + '\n' + helpers;
  const events = [];
  const debug = [];
  let sends = 0;
  const context = {
    setTimeout,
    clearTimeout,
    contentScriptAbsentTabs: new Set(absentTabs || []),
    automationLogger: { debug: (message, data) => debug.push({ message, data }) },
    ensureContentScriptInjected: async (tabId, retries) => { events.push('inject:' + tabId + ':' + retries); return true; },
    chrome: { tabs: { sendMessage: (tabId, payload, options) => {
      sends++;
      events.push('send:' + tabId + ':' + payload.action + ':' + options.frameId);
      return sendMessage(sends);
    } } }
  };
  return { send: vm.runInNewContext(source + '\nsendSessionStatus', context), events, debug };
}

async function caseO() {
  console.log('\n--- Case O: sendSessionStatus injects when the page holds no content script ---');
  const status = { phase: 'running', reason: 'Opening the page' };
  const sent = 'send:7:sessionStatus:0';
  const injected = 'inject:7:1';

  const answered = loadSendSessionStatus(async () => ({ success: true }));
  await answered.send(7, status);
  check(answered.events.join() === sent, 'O.1 an answered send is delivered once, with no injection');

  const declined = loadSendSessionStatus(async () => ({ success: false, error: 'overlay failed' }));
  await declined.send(7, status);
  check(declined.events.join() === sent, 'O.2 an error answer still comes from a content script: no injection');

  const empty = loadSendSessionStatus(async (n) => (n === 1 ? undefined : { success: true }));
  await empty.send(7, status);
  check(empty.events.join() === [sent, injected, sent].join(),
    'O.3 an empty answer (Safari, no receiver) injects and sends again');

  const hung = loadSendSessionStatus((n) => (n === 1 ? new Promise(() => {}) : Promise.resolve({ success: true })));
  await hung.send(7, status);
  check(hung.events.join() === [sent, injected, sent].join(),
    'O.4 a send that never settles injects after the probe cap and sends again');

  const rejected = loadSendSessionStatus((n) => (n === 1
    ? Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'))
    : Promise.resolve({ success: true })));
  await rejected.send(7, status);
  check(rejected.events.join() === [sent, injected, sent].join(),
    'O.5 a rejected send (Chrome, no receiver) injects and sends again');

  const fresh = loadSendSessionStatus(async () => ({ success: true }), [7]);
  await fresh.send(7, status);
  check(fresh.events.join() === [injected, sent].join(),
    'O.6 a freshly committed document is injected into first, with no probe');

  const silent = loadSendSessionStatus(async () => undefined);
  let threw = false;
  try { await silent.send(7, status); } catch (_e) { threw = true; }
  check(!threw && silent.events.join() === [sent, injected, sent].join(),
    'O.7 a page that never answers is tried once more and does not throw');
  check(silent.debug.length === 1 && silent.debug[0].message === 'sendSessionStatus delivery failed'
    && silent.debug[0].data.error === 'Status not acknowledged', 'O.8 the undelivered status is logged, with its reason');

  // background.js bookkeeping: which documents cannot hold a content script yet.
  const fs = require('fs');
  const bg = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');
  const block = (startText, endText) => {
    const start = bg.indexOf(startText);
    const end = start >= 0 ? bg.indexOf(endText, start) : -1;
    return end > start ? bg.slice(start, end) : '';
  };
  check(block('chrome.webNavigation.onCommitted.addListener((details) => {', '\n});\n')
    .includes('contentScriptAbsentTabs.add(tabId);'), 'O.9 a main-frame commit marks the tab as holding no content script');
  check(block("if (port.name === 'content-script') {", 'port.onMessage.addListener(')
    .includes('contentScriptAbsentTabs.delete(tabId);'), 'O.10 a content-script port connecting clears the mark');
  check(block("case 'contentScriptReady':", 'replayMcpVisualSessionForTab(tabId')
    .includes('contentScriptAbsentTabs.delete(tabId);'), 'O.11 contentScriptReady from the main frame clears the mark');
  check(block('chrome.tabs.onRemoved.addListener((tabId) => {\n  contentScriptPorts.delete(tabId);', '\n});\n')
    .includes('contentScriptAbsentTabs.delete(tabId);'), 'O.12 closing the tab clears the mark');
}

// ------------------------------------------------------------------
// Case P -- an ended autopilot run clears its own tick. The loop records a
// non-final tick on every tool dispatch; endSessionOverlays only told the page.
// The entry stayed in storage, and the tab-load replay above brought the
// running overlay back on the next navigation for up to 60 s.
// ------------------------------------------------------------------

function loadEndSessionOverlays(lc) {
  const fs = require('fs');
  const vm = require('vm');
  const bg = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');
  const start = bg.indexOf('async function endSessionOverlays(session, reason, takenOver = () => false) {');
  const end = bg.indexOf('\n/**\n * Send session status to content script', start);
  const sent = [];
  const context = {
    MCPVisualSessionLifecycleUtils: lc,
    automationLogger: { debug() {} },
    // As the real one: nothing goes to a tab the status no longer belongs to.
    sendSessionStatus: async (tabId, statusData, isCurrent = () => true) => {
      if (isCurrent()) sent.push({ tabId, phase: statusData.phase });
    },
    Number, Set, String
  };
  const source = start >= 0 && end > start ? bg.slice(start, end) : 'async function endSessionOverlays() {}';
  return { end: vm.runInNewContext(source + '\nendSessionOverlays', context), sent };
}

async function caseP() {
  console.log('\n--- Case P: an ended session clears the visual tick it left behind ---');
  const { chromeMock, lc, capturedStatusBroadcasts } = setupHarness();
  const read = async (tabId) => (await chromeMock.storage.session.get(['mcpVisualSession:' + tabId]))['mcpVisualSession:' + tabId];

  await lc.recordVisualSessionTick(601, 'agent_owner', { visualReason: 'Step', client: 'Claude' });
  const other = await lc.clearVisualSession(601, { reason: 'session_complete', agentId: 'agent_other' });
  check(other && other.ok === true && other.action === 'noop', 'P.1 a clear scoped to another agent is a no-op');
  check(!!(await read(601)), 'P.2 and the owner\'s entry stays');
  const own = await lc.clearVisualSession(601, { reason: 'session_complete', agentId: 'agent_owner' });
  check(own && own.action === 'cleared' && (await read(601)) === undefined, 'P.3 a clear scoped to the owner removes it');

  await lc.recordVisualSessionTick(602, 'legacy:sidepanel', {
    visualReason: 'autopilot-tool-dispatch:click', client: 'Autopilot', driver: 'autopilot', isFinal: false
  });
  await lc.recordVisualSessionTick(603, 'legacy:sidepanel', {
    visualReason: 'autopilot-tool-dispatch:click', client: 'Autopilot', driver: 'autopilot', isFinal: false
  });
  await lc.recordVisualSessionTick(604, 'agent_someone_else', { visualReason: 'Step', client: 'Claude' });
  const { end, sent } = loadEndSessionOverlays(lc);
  const session = { tabId: 602, previousTabId: 603, agentId: 'legacy:sidepanel' };
  capturedStatusBroadcasts.length = 0;
  await end(session, 'complete');
  check(sent.length === 2 && sent.every((s) => s.phase === 'ended'), 'P.4 both tabs are still told the session ended');
  check((await read(602)) === undefined, 'P.5 the current tab\'s tick is cleared');
  check((await read(603)) === undefined, 'P.6 the previous tab\'s tick is cleared too');
  check(!!(await read(604)), 'P.7 another agent\'s tick is untouched');
  check(capturedStatusBroadcasts.length === 0, 'P.8 the clear sends no second ended status');
  const replay = await lc.replayVisualSessionLifecycleForTab(602);
  check(replay && replay.action === 'noop' && capturedStatusBroadcasts.length === 0,
    'P.9 the next page load on that tab replays nothing');

  const { end: endNoAgent } = loadEndSessionOverlays(lc);
  await lc.recordVisualSessionTick(605, 'agent_owner', { visualReason: 'Step', client: 'Claude' });
  await endNoAgent({ tabId: 605 }, 'stopped');
  check(!!(await read(605)), 'P.10 a session with no agent id clears nothing');
}

// ------------------------------------------------------------------
// Case Q -- a run's cleanup comes after its final overlay had its time. By
// then a follow-up can be running in the same tab, and the 'ended' status of
// the first run took the follow-up's pill off the page.
// ------------------------------------------------------------------

function loadCleanupSession(lc, { sessions, headsUp }) {
  const fs = require('fs');
  const vm = require('vm');
  const bg = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');
  const cut = (from, to) => {
    const start = bg.indexOf(from);
    const end = bg.indexOf(to, start);
    return start >= 0 && end > start ? bg.slice(start, end) : '';
  };
  const sent = [];
  const context = {
    MCPVisualSessionLifecycleUtils: lc,
    automationLogger: { debug() {}, logServiceWorker() {} },
    sendSessionStatus: async (tabId, statusData, isCurrent = () => true) => {
      if (isCurrent()) sent.push({ tabId, phase: statusData.phase });
    },
    activeSessions: new Map(sessions),
    removePersistedSession() {}, stopKeepAlive() {},
    Number, Set, String, Promise, setTimeout, clearTimeout
  };
  context.globalThis = { fsbHeadsUp: headsUp };
  const source = cut('async function endSessionOverlays(', '\n/**\n * Send session status to content script')
    + cut('function liveSessionIn(', '\n// EASY WIN #10: Helper to clean up session')
    + cut('async function cleanupSession(', '\n}\n') + '\n}\ncleanupSession';
  return { cleanup: vm.runInNewContext(source, context), sent, activeSessions: context.activeSessions };
}

async function caseQ() {
  console.log('\n--- Case Q: a run\'s cleanup leaves the pill of the next run alone ---');
  const { chromeMock, lc } = setupHarness();
  const read = async (tabId) => (await chromeMock.storage.session.get(['mcpVisualSession:' + tabId]))['mcpVisualSession:' + tabId];
  const first = (over) => ['s1', Object.assign({ tabId: 701, status: 'completed', agentId: 'legacy:headsup' }, over)];
  const next = (over) => ['s2', Object.assign({ tabId: 701, status: 'running' }, over)];
  const bar = (tabs) => ({ holds: (tabId, sessionId) => sessionId === 's1' && tabs.includes(tabId) });
  const ended = async (sessions, headsUp) => {
    const w = loadCleanupSession(lc, { sessions, headsUp });
    await w.cleanup('s1');
    check(!w.activeSessions.has('s1'), 'the first session is gone from the worker');
    return w.sent.map((s) => s.tabId).join();
  };

  check(await ended([first()], bar([])) === '701', 'Q.1 with nothing after it, the tab is told the session ended');
  await lc.recordVisualSessionTick(701, 'legacy:headsup', { visualReason: 'autopilot-tool-dispatch:click', client: 'Autopilot', driver: 'autopilot', isFinal: false });
  check(await ended([first(), next()], undefined) === '', 'Q.2 a second session at work in the tab keeps its pill');
  check((await read(701)) === undefined, 'Q.3 and the first run\'s tick is still cleared');
  check(await ended([first(), next({ isTerminating: true })], bar([])) === '701', 'Q.4 a second session that is ending as well keeps nothing');
  check(await ended([first(), next({ tabId: 702 })], bar([])) === '701', 'Q.5 nor does one in another tab');
  check(await ended([first()], bar([701])) === '', 'Q.6 a task the bar starts, or gave to a coding agent, keeps its pill');
  check(await ended([first({ previousTabId: 703 }), next({ tabId: 703 })], bar([])) === '701', 'Q.7 the tab the run left is asked about on its own');
}

async function caseR() {
  console.log('\n--- Case R: the tab\'s icon is marked for as long as the entry lives ---');
  const { chromeMock, lc } = setupHarness();
  const heard = [];
  const told = () => heard.splice(0).join(' ');
  const step = (extra) => Object.assign({ visualReason: 'Step', client: 'Claude' }, extra);
  const expire = async (tabId) => {
    const key = 'mcpVisualSession:' + tabId;
    const entry = (await chromeMock.storage.session.get([key]))[key];
    entry.deadlineAt = Date.now() - 1;
    await chromeMock.storage.session.set({ [key]: entry });
  };
  global.fsbHeadsUp = { outside: async (tabId, agentId, working) => { heard.push(tabId + ':' + agentId + ':' + working); } };
  try {
    await lc.recordVisualSessionTick(801, 'agent_a', step());
    check(told() === '801:agent_a:true', 'R.1 a call by an agent marks its tab');
    await lc.recordVisualSessionTick(801, 'agent_b', step());
    check(told() === '', 'R.2 a call that is refused marks nothing');
    await lc.recordVisualSessionTick(801, 'agent_a', step({ isFinal: true }));
    check(told() === '', 'R.3 nor does its last one');
    await lc.clearVisualSession(801, { reason: 'complete' });
    check(told() === '801:agent_a:false', 'R.4 which takes the mark off as the entry goes');
    await lc.clearVisualSession(801, { reason: 'complete' });
    check(told() === '', 'R.5 once');

    await lc.recordVisualSessionTick(802, 'agent_a', step());
    told();
    await lc.handleVisualSessionLifecycleAlarm({ name: 'mcpVisualDeath:802' });
    check(told() === '802:agent_a:true', 'R.6 an alarm that comes early leaves the mark');
    await expire(802);
    await lc.handleVisualSessionLifecycleAlarm({ name: 'mcpVisualDeath:802' });
    check(told() === '802:agent_a:false', 'R.7 an agent that went quiet loses it with its pill');

    await lc.recordVisualSessionTick(803, 'agent_a', step());
    await lc.recordVisualSessionTick(804, 'agent_a', step());
    await expire(804);
    told();
    await lc.restoreVisualSessionLifecyclesFromStorage();
    check(heard.splice(0).sort().join(' ') === '803:agent_a:true 804:agent_a:false', 'R.8 a restarted worker marks the live tab again and clears the other');

    for (const outside of [async () => { throw new Error('no'); }, () => { throw new Error('no'); }, () => new Promise(() => {}), undefined]) {
      global.fsbHeadsUp = { outside };
      const ticked = await lc.recordVisualSessionTick(805, 'agent_a', step());
      const cleared = await lc.clearVisualSession(805, { reason: 'complete' });
      check(ticked.ok === true && cleared.action === 'cleared', 'R.9 a bar that fails, or never answers, holds nothing up');
    }
  } finally {
    delete global.fsbHeadsUp;
  }
}

// Case S -- a tick that does not wait for the page. An MCP action ticks
// before it runs; a page that is still loading, or one a dialog blocks,
// acknowledges the overlay late or never, and that held the action.
async function caseS() {
  console.log('\n--- Case S: awaitPage false answers once the session is stored ---');
  const { chromeMock, lc } = setupHarness();
  const fields = { visualReason: 'Opening the page', client: 'Claude' };
  let acknowledge;
  let asked = 0;
  global.sendSessionStatus = async () => {
    asked++;
    await new Promise(resolve => { acknowledge = resolve; });
  };

  const tick = await lc.recordVisualSessionTick(31, 'agent_s', fields, { awaitPage: false });
  check(tick.ok === true && tick.alarmArmed === true, 'S.1 the tick answers while the page has not acknowledged');
  check(asked === 1, 'S.2 the message to the page left before the tick answered');
  check((await chromeMock.storage.session.get(['mcpVisualSession:31']))['mcpVisualSession:31']?.agentId === 'agent_s',
    'S.3 the session is stored by then');
  check(!!chromeMock.alarms._created().find(alarm => alarm.name === 'mcpVisualDeath:31'), 'S.4 and its timer is armed');
  let settled = false;
  tick.told.then(() => { settled = true; });
  await new Promise(setImmediate);
  check(settled === false, 'S.5 told stays pending until the page answers');
  acknowledge();
  check((await tick.told) === true && settled === true, 'S.6 told settles true once it has');

  // Without the option a tick waits for the page, as the Autopilot's does.
  let waited = false;
  const waiting = lc.recordVisualSessionTick(31, 'agent_s', fields).then(result => { waited = true; return result; });
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  check(waited === false, 'S.7 the default still waits for the acknowledgement');
  acknowledge();
  const result = await waiting;
  check(result.ok === true && !('told' in result), 'S.8 and its result carries no told');

  // A page that never takes the message must not turn the tick into a failure.
  global.sendSessionStatus = async () => { throw new Error('no page'); };
  const refused = await lc.recordVisualSessionTick(31, 'agent_s', fields, { awaitPage: false });
  check(refused.ok === true && (await refused.told) === false, 'S.9 a page that refuses the message leaves the tick ok');
}

(async () => {
  await caseA();
  await caseB();
  await caseC();
  await caseD();
  await caseE();
  await caseF();
  await caseG();
  await caseH();
  caseI();
  await caseJ();
  await caseK();
  await caseL();
  await caseM();
  await caseN();
  await caseO();
  await caseP();
  await caseQ();
  await caseR();
  await caseS();

  console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
  process.exit(failed > 0 ? 1 : 0);
})().catch((err) => {
  console.error('FATAL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
