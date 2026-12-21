'use strict';

// Verify MCP session lookup, stop routing, and an agent iteration whose model
// returns after its session has ended or been replaced.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function buildHarness({ activeSessionEntries = [], historicalSession = null, stopHandler = null } = {}) {
  const dispatcherSource = fs.readFileSync(
    path.join(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'),
    'utf8',
  );

  const context = {
    console,
    Math,
    Date,
    Map,
    Set,
    Array,
    Object,
    Number,
    Boolean,
    String,
    Promise,
    URL,
    Blob: typeof Blob !== 'undefined' ? Blob : undefined,
    JSON,
    activeSessions: undefined, // populated inside vm to use the same Map class
    automationLogger: {
      loadSession: async (sessionId) => (historicalSession && historicalSession.sessionId === sessionId ? historicalSession : null),
      listSessions: async () => [],
      info: () => {},
      debug: () => {},
      warn: () => {},
      error: () => {},
    },
    handleStopAutomation: stopHandler || ((req, _sender, sendResponse) => sendResponse({ success: true, sessionId: req.sessionId, stopped: true })),
    require: (modulePath) => {
      // Resolve relative requires from the dispatcher's location.
      if (modulePath.startsWith('../ai/tool-definitions.js')) {
        return require(path.join(__dirname, '..', 'extension', 'ai', 'tool-definitions.js'));
      }
      if (modulePath.startsWith('../utils/mcp-visual-session.js')) {
        return require(path.join(__dirname, '..', 'extension', 'utils', 'mcp-visual-session.js'));
      }
      throw new Error('Unsupported require in test harness: ' + modulePath);
    },
    chrome: {
      tabs: {
        query: async () => [],
      },
    },
    module: { exports: {} },
    globalThis: {},
  };
  context.globalThis = context;
  context.module.exports = {};

  // Initialize activeSessions as a Map constructed inside the vm so
  // dispatcher's `instanceof Map` check passes against the vm's Map class.
  const setupSource = `
    activeSessions = new Map();
    if (typeof __seed_active_session_entries !== 'undefined') {
      for (const [key, value] of __seed_active_session_entries) {
        activeSessions.set(key, value);
      }
    }
  `;
  context.__seed_active_session_entries = activeSessionEntries;
  vm.runInNewContext(setupSource + '\n' + dispatcherSource, context, { filename: 'ws/mcp-tool-dispatcher.js' });

  return {
    dispatcher: context.module.exports,
    context,
  };
}

async function runGetSessionDetailFallbackCase() {
  console.log('\n--- get_session_detail returns in-flight snapshot ---');

  const sessionId = 'session_active_1';
  const liveSession = {
    sessionId,
    status: 'running',
    task: 'Open Excalidraw and draw a triangle',
    startTime: Date.now() - 5000,
    iterationCount: 4,
    maxIterations: 20,
    actionHistory: [
      { tool: 'click', timestamp: Date.now() - 100, iteration: 4, params: { selector: '#draw-tool' }, result: { success: true } },
    ],
    tabId: 17,
    lastUrl: 'https://excalidraw.com/',
  };
  const { dispatcher } = buildHarness({ activeSessionEntries: [[sessionId, liveSession]] });

  const result = await dispatcher.dispatchMcpMessageRoute({
    type: 'mcp:get-session',
    payload: { sessionId },
  });

  assert(result && result.success === true, 'in-flight get_session_detail returns success=true');
  assert(result && result.inFlight === true, 'in-flight get_session_detail flags inFlight: true');
  assert(result && result.session && result.session.final === false, 'in-flight snapshot carries final: false');
  assert(result && result.session && result.session.sessionId === sessionId, 'snapshot includes sessionId');
  assert(result && result.session && result.session.actionCount === 1, 'snapshot includes actionCount');
  assert(result && result.session && typeof result.session.note === 'string' && result.session.note.length > 0, 'snapshot includes a human-readable note');
}

async function runGetSessionDetailMissingCase() {
  console.log('\n--- get_session_detail surfaces session_not_found for unknown id ---');

  const { dispatcher } = buildHarness();

  const result = await dispatcher.dispatchMcpMessageRoute({
    type: 'mcp:get-session',
    payload: { sessionId: 'session_does_not_exist' },
  });

  assert(result && result.success === false, 'unknown session returns success=false');
  assert(result && result.errorCode === 'session_not_found', 'unknown session returns errorCode=session_not_found (not generic action_rejected)');
  assert(result && typeof result.error === 'string' && result.error.includes('not found'), 'error message describes the actual failure');
  assert(result && typeof result.recoveryHint === 'string' && result.recoveryHint.includes('list_sessions') && result.recoveryHint.includes('get_task_status'), 'recovery hint suggests list_sessions and get_task_status');
}

async function runCompletedReplayLookupCase() {
  const { dispatcher, context } = buildHarness();
  const id = 'replay_123_test';
  for (const status of ['replay_completed', 'replay_failed', 'replay_stopped']) {
    context.FsbLatticeReplay = { getTerminalReplayOutcome: async requestedId => requestedId === id
      ? { id, status, actionCount: 2, nextStep: 2, startedAt: 100, finishedAt: 200, error: null } : null };
    const json = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-session', payload: { sessionId: id } });
    assert(json.success && json.session.final && json.session.sessionId === id && json.session.status === status &&
      json.session.startedAt === 100 && json.session.finishedAt === 200 && json.session.nextStep === 2,
      'JSON returns the saved ' + status + ' outcome after worker restart');
    const text = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-session', payload: { sessionId: id, format: 'text' } });
    assert(text.success && text.format === 'text' && text.text.includes(status) && text.text.includes(id) &&
      text.text.includes('Started at (Unix ms): 100') && text.text.includes('Finished at (Unix ms): 200') &&
      text.text.includes('Next step index: 2') && text.text.includes('Recorded actions: 2'),
      'text returns the saved ' + status + ' outcome');
  }
}

// MCP sessions live in the lattice journal. list_sessions lists them through
// their index rows, so get_session_detail must read the journal too, and must
// not pass on what the calls carried.
async function runJournalSessionDetailCase() {
  console.log('\n--- get_session_detail reads MCP sessions from the journal ---');

  const { dispatcher, context } = buildHarness();
  const id = 'session_1797396851376_7aebe43d_fd741c2406a3';
  const secret = 'hunter2-do-not-leak';
  const summary = {
    id, task: 'MCP agent session', status: 'completed', startTime: 100, endTime: 200,
    actionCount: 3, storageBackend: 'journal-v2', recordingState: 'healthy', replayIntegrity: 'verified'
  };
  const call = (sequence, tool, request, success, result) => ({
    sequence, kind: 'tool.call', timestamp: new Date(1000 + sequence).toISOString(),
    metadata: { tool, success, request: { storage: 'inline', inline: request }, result: { storage: 'inline', inline: result } }
  });
  const pages = [
    { session: summary, hasMore: true, nextSequence: 2, events: [
      { sequence: 0, kind: 'recording.start', timestamp: new Date(1000).toISOString(), metadata: {} },
      call(1, 'type', { selector: '#password', text: secret }, true, { success: true, typed: secret }),
      call(2, 'navigate', { url: 'https://example.com/account?token=' + secret }, true, { success: true })
    ] },
    { session: summary, hasMore: false, nextSequence: null, events: [
      call(3, 'click', { selector: '#missing' }, false, { success: false, error: 'Element not found' })
    ] }
  ];
  const requests = [];
  context.FsbMcpLatticeJournal = {
    hasSession: async (sessionId) => sessionId === id,
    getSessionDetail: async (input) => {
      requests.push(input);
      return input.afterSequence === 2 ? pages[1] : pages[0];
    },
    getReplayMetadata: async () => ({ integrity: 'verified', provenance: 'capture', manifestHash: 'abc', receipt: { secret }, counts: { executable: 2 } }),
    exportHumanReadable: async () => 'FSB MCP SESSION REPORT\nSession ID: ' + id + '\n[OK] Call 1: type'
  };

  const json = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-session', payload: { sessionId: id } });
  const history = json && json.session && json.session.actionHistory;
  assert(json && json.success === true && json.session.sessionId === id && json.session.final === true,
    'a journal session listed by list_sessions is found');
  assert(requests.length === 2 && requests[1].afterSequence === 2,
    'detail pages through the journal to the last call');
  assert(Array.isArray(history) && history.length === 3 && json.session.callCount === 3
    && history[0].tool === 'type' && history[0].selector === '#password'
    && history[1].domain === 'example.com'
    && history[2].result.success === false && history[2].result.error === 'Element not found',
    'each call reports its tool, target, success and error');
  assert(!JSON.stringify(json).includes(secret), 'nothing a call typed or received reaches the detail');
  assert(json.session.replaySummary && json.session.replaySummary.integrity === 'verified' && !('replay' in json.session),
    'the replay record is summarised, its receipt left out');

  const text = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-session', payload: { sessionId: id, format: 'text' } });
  assert(text && text.success === true && text.format === 'text' && text.text.includes('Session ID: ' + id),
    'the text format is the journal\'s own report');
}

async function runIndexOnlySessionDetailCase() {
  console.log('\n--- get_session_detail answers with the summary of an index-only session ---');

  const { dispatcher, context } = buildHarness();
  const id = 'session_1797396851376_degraded_0123456789ab';
  context.automationLogger.listSessions = async () => [
    { id: 'other', task: 'Other', status: 'completed' },
    { id, task: 'Gap session', status: 'completed', recordingState: 'degraded', degradedReason: 'journal_append_failed', journalGap: true }
  ];

  const json = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-session', payload: { sessionId: id } });
  assert(json && json.success === true && json.session.sessionId === id && json.session.task === 'Gap session'
    && Array.isArray(json.session.actionHistory) && json.session.actionHistory.length === 0
    && typeof json.session.note === 'string',
    'an index-only session returns its summary and says its calls were not kept');

  const text = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-session', payload: { sessionId: id, format: 'text' } });
  assert(text && text.success === true && text.text.includes('Degraded: journal_append_failed'),
    'the text format names why the calls are missing');

  const missing = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-session', payload: { sessionId: 'session_unknown' } });
  assert(missing && missing.errorCode === 'session_not_found', 'an id in no store is still session_not_found');
}

async function runStopTaskInFlightCase() {
  console.log('\n--- stop_task resolves in-flight session when no sessionId provided ---');

  const sessionId = 'session_active_for_stop';
  const liveSession = { sessionId, status: 'running', task: 'long task', startTime: Date.now(), iterationCount: 1, actionHistory: [], tabId: 9 };

  let stopRequest = null;
  const { dispatcher } = buildHarness({
    activeSessionEntries: [[sessionId, liveSession]],
    stopHandler: (req, _sender, sendResponse) => {
      stopRequest = req;
      sendResponse({ success: true, sessionId: req.sessionId, stopped: true });
    },
  });

  const result = await dispatcher.dispatchMcpMessageRoute({
    type: 'mcp:stop-automation',
    payload: {}, // MCP stop_task tool ships no sessionId in its schema
  });

  assert(result && result.success === true, 'stop_task on in-flight session returns success');
  assert(stopRequest && stopRequest.sessionId === sessionId, 'dispatcher forwarded the active sessionId to handleStopAutomation');
}

async function runStopTaskNoSessionCase() {
  console.log('\n--- stop_task returns session_not_found when no in-flight session ---');

  const { dispatcher } = buildHarness();

  const result = await dispatcher.dispatchMcpMessageRoute({
    type: 'mcp:stop-automation',
    payload: {},
  });

  assert(result && result.success === false, 'stop_task with no active session returns success=false');
  assert(result && result.errorCode === 'session_not_found', 'stop_task surfaces session_not_found error code');
  assert(result && typeof result.recoveryHint === 'string' && result.recoveryHint.includes('get_task_status'), 'stop_task recovery hint suggests get_task_status');
}

async function runLateModelResponseCase({ rejectResponse = false, replaceSession = false } = {}) {
  require('../extension/ai/lattice-provider-bridge.js');
  const { runAgentIteration } = require('../extension/ai/agent-loop.js');
  const sessionId = 'held-model';
  const session = {
    sessionId, status: 'running', tabId: 9, startTime: Date.now(),
    messages: [{ role: 'user', content: 'Test a held response' }],
    tools: [], actionHistory: [],
    agentState: { iterationCount: 0, totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, startTime: Date.now() },
    providerConfig: {
      providerKey: 'xai', model: 'fixture',
      providerInstance: { config: { keyField: 'apiKey' }, settings: { apiKey: 'fixture' } },
    },
  };
  const sessions = new Map([[sessionId, session]]);
  let release;
  let pageCalls = 0;
  let writes = 0;
  const previousChrome = global.chrome;
  global.chrome = {
    runtime: { id: 'fsb-test', sendMessage: async (message) => {
      if (message.type !== 'lattice-provider-execute') return;
      await new Promise(resolve => { release = resolve; });
      if (rejectResponse) throw new Error('late provider failure');
      return { ok: true, response: { rawResponse: { choices: [{
        finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: [
          { id: 'read', type: 'function', function: { name: 'get_page_snapshot', arguments: '{}' } },
          { id: 'done', type: 'function', function: { name: 'complete_task', arguments: '{"summary":"Late completion"}' } },
        ] },
      }] } } };
    } },
    tabs: { sendMessage: async () => { pageCalls++; } },
  };
  try {
    const iteration = runAgentIteration(sessionId, {
      activeSessions: sessions, persistSession: async () => { writes++; }, sendSessionStatus: async () => {},
    });
    await new Promise(resolve => setImmediate(resolve));
    if (!release) throw new Error('Iteration never reached the model fixture');
    if (replaceSession) {
      sessions.set(sessionId, { sessionId, status: 'running' });
    } else {
      session.status = 'stopped';
      sessions.delete(sessionId);
    }
    release();
    await iteration;
    const label = replaceSession ? 'replaced session' : (rejectResponse ? 'stopped run with a model error' : 'stopped run with model tool calls');
    assert(pageCalls === 0 && writes === 0, label + ' performs no page action or session write');
    assert(session.status === (replaceSession ? 'running' : 'stopped') && !session._nextIterationTimer,
      label + ' leaves the original status intact without scheduling another iteration');
  } finally {
    clearTimeout(session._nextIterationTimer);
    global.chrome = previousChrome;
  }
}

async function run() {
  await runGetSessionDetailFallbackCase();
  await runGetSessionDetailMissingCase();
  await runCompletedReplayLookupCase();
  await runJournalSessionDetailCase();
  await runIndexOnlySessionDetailCase();
  await runStopTaskInFlightCase();
  await runStopTaskNoSessionCase();
  await runLateModelResponseCase();
  await runLateModelResponseCase({ rejectResponse: true });
  await runLateModelResponseCase({ replaceSession: true });

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  failed++;
  console.error('  FAIL: Test harness failed:', error);
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(1);
});
