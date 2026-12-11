'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const schema = require('../extension/shared/failure-diagnostics-schema.js');

function harness(t) {
  const rows = [];
  const replies = [];
  t.after(() => {
    for (const row of rows) assert.equal(schema.validRow({ ...row, count: 1 }), true);
  });
  const sandbox = vm.createContext({
    console,
    fsbFailureDiagnostics: { record: row => { rows.push(structuredClone(row)); } }
  });
  function load(file) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'extension', file), 'utf8'), sandbox);
  }
  load('utils/failure-classifier.js');
  load('ai/tool-definitions.js');
  load('ws/mcp-bridge-client.js');
  const bridge = vm.runInContext('mcpBridgeClient', sandbox);
  bridge._sendResult = (id, result) => { replies.push(result); };
  bridge._sendError = (id, error) => { replies.push(error); };
  async function call(type, payload, result) {
    bridge._routeMessage = () => { if (result instanceof Error) throw result; return result; };
    await bridge._handleMessage(JSON.stringify({ id: 'local-only', type, payload }));
  }
  return { capture: sandbox.FsbFailureClassifier, call, rows, replies, sandbox, load };
}

test('MCP wire verbs preserve their family and expose only fixed labels', async t => {
  const { call, rows } = harness(t);
  const secret = 'private@example.org';
  await call('mcp:execute-action', {
    tool: 'cdpClickAt', params: { x: 144, y: 420, text: secret }, agentId: secret
  }, { success: false, code: 'PAGE_UNRESPONSIVE', mayHaveExecuted: true, error: secret });
  await call('mcp:execute-action', { tool: 'click', params: { selector: '#'+secret } },
    { success: false, error: 'Element not found: #'+secret, diagnostic: { suggestion: secret } });
  await call('mcp:execute-action', { tool: secret, params: { code: secret, url: secret } },
    { success: false, code: secret, error: secret });
  assert.deepEqual(rows, [
    { stage: 'effect_verification', tool: 'click', reason: 'effect_uncertain', recovery: 'unknown', target_method: 'coordinates' },
    { stage: 'browser_action', tool: 'click', reason: 'target_not_found', recovery: 'unknown', target_method: 'selector' },
    { stage: 'browser_action', tool: 'other', reason: 'unknown', recovery: 'unknown' }
  ]);
});

test('direct reads, preflight checks and guarded closes reach the outer collector', async t => {
  const { call, rows } = harness(t);
  await call('mcp:read-page', {}, { success: false, errorCode: 'restricted_active_tab' });
  await call('mcp:capture-screenshot', {}, { success: false, errorCode: 'SCREENSHOT_DEBUGGER_BUSY' });
  await call('mcp:execute-action', { tool: 'close_tab', params: { allow_active: true, tab_id: 11 } },
    { success: false, code: 'TAB_NOT_OWNED' });
  await call('mcp:execute-action', { tool: 'close_tab', params: { allow_active: false } },
    { success: false, errorCode: 'active_tab_close_rejected' });
  await call('mcp:execute-action', { tool: 'close_tab', params: { allow_active: 'private' } },
    { success: false, errorCode: 'active_tab_close_rejected' });
  await call('mcp:start-automation', {}, Object.assign(new Error('private'), { code: 'mcp_route_invalid_params' }));
  assert.deepEqual(rows.map(r => [r.stage, r.tool, r.reason]), [
    ['setup','read_page','restricted_page'], ['browser_action','screenshot','debugger_busy'],
    ['setup','close_tab','tab_ownership'], ['setup','close_tab','active_tab_guard'],
    ['setup','close_tab','active_tab_guard'], ['setup','task','invalid_arguments']
  ]);
  assert.deepEqual(rows.filter(r => Object.hasOwn(r,'active_close_override')).map(r => r.active_close_override), [true,false]);
  assert.ok(rows.every(r => !Object.hasOwn(r,'target_method')));
});

test('account for a final retry and terminal failure only once', async t => {
  const { call, capture, rows } = harness(t);
  const cmd = 'mcp:execute-action';
  const stale = { success: false, code: 'AGENT_NOT_REGISTERED' };
  await call(cmd, { tool: 'click', recordingCallId: 'first' }, stale);
  await call(cmd, { tool: 'click', recordingCallId: 'retry', accountingCall: 'first' }, stale);
  await call('mcp:task-status', { tool:'fail_task', params: { reason:'private' } }, { success:false, status:'failed' });
  capture.terminal('provider',401);
  await call('mcp:start-automation', {}, { sessionId: 'private', status: 'error', error: 'private' });
  await call('mcp:start-automation', {}, { sessionId: 'private', partial_outcome: 'timeout', success: true });
  assert.deepEqual(rows.map(r => [r.stage,r.tool,r.reason]), [
    ['connection','click','bridge_unavailable'], ['task','task','task_failed'],
    ['setup','provider','provider_auth'], ['task','task','timeout']
  ]);
});

test('exclude successful actions, cancellation, idle expiry and non-failing partial outcomes', async t => {
  const { call, capture, rows } = harness(t);
  await call('mcp:execute-action', {tool:'execute_js'}, {
    success: true, result: { success:false, error:'Element not found' }
  });
  await call('mcp:task-status', {tool:'partial_task'}, {success:true, status:'partial'});
  await call('mcp:stop-automation', {}, {success:false, status:'stopped'});
  await call('mcp:get-task-snapshot', {}, {success:false});
  await call('mcp:task-accounting', {}, {success:false});
  capture.action('click', {}, {success:false, reason:'idle_timeout'});
  capture.action('fill_credential', {}, {success:false, result:{reason:'user_declined'}});
  capture.action('use_payment_method', {}, {success:false, declined:true, errorCode:'payment_not_approved', reason:'closed'});
  capture.action('type_text', {}, {success:true, hadEffect:false});
  assert.deepEqual(rows, []);
});

test('Autopilot capture handles wrapped errors, preflight and pre-action terminal failures', t => {
  const {capture, rows} = harness(t);
  capture.action('type_text', {selector: 'private'}, {
    success:false, result: {outcome:'unknown', fallbackUsed:true, code:'PAGE_UNRESPONSIVE'}
  });
  capture.action('type_text', {}, {success:false, error:'private input'}, false, 'invalid_arguments');
  capture.action('click', {}, {success:false}, false, 'permission_denied');
  capture.terminal('provider', 400);
  capture.terminal('provider', 503, true);
  capture.terminal('task');
  capture.missingContent();
  assert.deepEqual(rows.map(r=>r.reason), ['effect_uncertain','invalid_arguments','permission_denied',
    'provider_request','provider_error','task_failed','page_unresponsive']);
  assert.equal(rows[0].recovery, 'unverified');
  assert.equal(rows[4].stage, 'task');
});

test('recording errors leave the original bridge reply intact', async t => {
  const { sandbox, call, replies } = harness(t);
  sandbox.fsbFailureDiagnostics.record = () => { throw new Error('no store'); };
  await call('mcp:execute-action', {tool:'click'}, {success:false,error:'original'});
  sandbox.fsbFailureDiagnostics.record = async () => { throw new Error('offline'); };
  await call('mcp:execute-action', {tool:'click'}, {success:false,error:'original'});
  assert.deepEqual(replies.map(x => [x.success,x.error]), [[false,'original'],[false,'original']]);
});

test('Autopilot places provider authentication failures before or after the first recorded action', async t => {
  const { sandbox, load, rows } = harness(t);
  sandbox.console = { log() {}, warn() {}, error() {} };
  sandbox.setTimeout = (callback) => { callback(); };
  sandbox.fsbBroadcastAutomationLifecycle = async () => {};
  load('ai/agent-loop.js');
  let requests = 0;
  sandbox.callProviderWithTools = async () => {
    requests++;
    throw Object.assign(new Error('sensitive provider body'), { status: 401 });
  };
  for (const actionHistory of [[], [{ tool:'click', result: {success:true} }]]) {
    const session = { status:'running', task:'private prompt', messages:[], tools:[], actionHistory,
      providerConfig:{providerKey:'example',model:'example'}, agentState:{iterationCount:0,startTime:Date.now()} };
    await sandbox.runAgentIteration('example', {
      activeSessions: new Map([['example',session]]),
      hooks: { emit: async () => ({}) }, persistSession: async () => {}
    });
    assert.equal(session.status,'error');
  }
  assert.equal(requests,2);
  assert.deepEqual(rows, ['setup','task'].map(stage =>
    ({stage,tool:'provider',reason:'provider_auth',recovery:'unknown'})));
});
