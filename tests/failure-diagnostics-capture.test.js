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
    // The code says why the effect is unknown; the stage says that it is.
    { stage: 'effect_verification', tool: 'click', reason: 'page_unresponsive', recovery: 'unknown', surface: 'mcp', target_method: 'coordinates' },
    { stage: 'browser_action', tool: 'click', reason: 'target_not_found', recovery: 'unknown', surface: 'mcp', target_method: 'selector' },
    { stage: 'browser_action', tool: 'other', reason: 'unknown', recovery: 'unknown', surface: 'mcp' }
  ]);
  assert.ok(!JSON.stringify(rows).includes(secret));
});

test('direct reads, preflight checks and guarded closes reach the outer collector', async t => {
  const { call, rows } = harness(t);
  await call('mcp:read-page', {}, { success: false, errorCode: 'restricted_active_tab' });
  await call('mcp:capture-screenshot', {}, { success: false, errorCode: 'SCREENSHOT_DEBUGGER_BUSY' });
  await call('mcp:execute-action', { tool: 'cdpInsertText', params: { text: 'private' } },
    { success: false, code: 'FOREIGN_EXTENSION_FRAME' });
  await call('mcp:execute-action', { tool: 'close_tab', params: { allow_active: true, tab_id: 11 } },
    { success: false, code: 'TAB_NOT_OWNED' });
  await call('mcp:execute-action', { tool: 'close_tab', params: { allow_active: false } },
    { success: false, errorCode: 'active_tab_close_rejected' });
  await call('mcp:execute-action', { tool: 'close_tab', params: { allow_active: 'private' } },
    { success: false, errorCode: 'active_tab_close_rejected' });
  await call('mcp:start-automation', {}, Object.assign(new Error('private'), { code: 'mcp_route_invalid_params' }));
  assert.deepEqual(rows.map(r => [r.stage, r.tool, r.reason]), [
    ['setup','read_page','restricted_page'], ['browser_action','screenshot','debugger_busy'],
    ['browser_action','type','debugger_busy'],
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
  assert.deepEqual(rows.map(r=>r.reason), ['page_unresponsive','invalid_arguments','permission_denied',
    'provider_request','provider_error','task_failed','page_unresponsive']);
  assert.equal(rows[0].stage, 'effect_verification');
  assert.equal(rows[0].recovery, 'unverified');
  assert.equal(rows[4].stage, 'task');
  assert.ok(rows.every(r => r.surface === 'autopilot'), 'everything the loop reports is marked as Autopilot');
  capture.action('type_text', {selector: 'private'}, {success:false, outcome:'unknown', fallbackUsed:true});
  assert.deepEqual(rows.at(-1), { stage: 'effect_verification', tool: 'type', reason: 'effect_uncertain',
    recovery: 'unverified', surface: 'autopilot', target_method: 'selector' });
});

test('recording errors leave the original bridge reply intact', async t => {
  const { sandbox, call, replies } = harness(t);
  sandbox.fsbFailureDiagnostics.record = () => { throw new Error('no store'); };
  await call('mcp:execute-action', {tool:'click'}, {success:false,error:'original'});
  sandbox.fsbFailureDiagnostics.record = async () => { throw new Error('offline'); };
  await call('mcp:execute-action', {tool:'click'}, {success:false,error:'original'});
  assert.deepEqual(replies.map(x => [x.success,x.error]), [[false,'original'],[false,'original']]);
});

const secret = 'private@example.org /account?pin=1234';
const hiddenTab = 'The tab is in the background (document.visibilityState is "hidden")';
// [tool, arguments, what the failed call returned, stage, tool label, reason, how the target was named]
const causes = [
  // Screenshots: 253 of 698 rows of 1.1.0 were screenshot/unknown.
  ['capture_screenshot', {}, { code: 'SCREENSHOT_CAPTURE_FAILED', errorCode: 'SCREENSHOT_CAPTURE_FAILED', error: secret }, 'browser_action', 'screenshot', 'capture_failed'],
  ['capture_screenshot', {}, { errorCode: 'SCREENSHOT_REGION_OUT_OF_BOUNDS' }, 'browser_action', 'screenshot', 'out_of_bounds'],
  ['capture_screenshot', { selector: '#' + secret }, { errorCode: 'SCREENSHOT_TARGET_NOT_FOUND', error: 'No element matched #' + secret }, 'browser_action', 'screenshot', 'target_not_found'],
  ['capture_screenshot', {}, { errorCode: 'INVALID_SCREENSHOT_ARGUMENTS' }, 'setup', 'screenshot', 'invalid_arguments'],
  ['capture_screenshot', {}, { errorCode: 'SCREENSHOT_TOO_LARGE' }, 'browser_action', 'screenshot', 'limit_reached'],
  ['capture_screenshot', {}, { errorCode: 'SCREENSHOT_PAGE_NOT_SCRIPTABLE' }, 'browser_action', 'screenshot', 'page_unavailable'],
  ['capture_screenshot', {}, { errorCode: 'NO_OWNED_TAB' }, 'setup', 'screenshot', 'tab_ownership'],
  ['capture_screenshot', {}, { errorCode: 'TAB_OUT_OF_SCOPE' }, 'setup', 'screenshot', 'tab_ownership'],
  ['capture_screenshot', {}, { errorCode: 'TAB_INCOGNITO_NOT_SUPPORTED' }, 'setup', 'screenshot', 'tab_ownership'],
  ['capture_screenshot', {}, { errorCode: 'DIALOG_OPEN' }, 'setup', 'screenshot', 'blocked_by_prompt'],
  ['capture_screenshot', {}, { errorCode: 'vault_sheet_open' }, 'setup', 'screenshot', 'blocked_by_prompt'],
  // Safari says these under the general capture code.
  ['capture_screenshot', {}, { errorCode: 'SCREENSHOT_CAPTURE_FAILED', error: 'Only the tab on screen can be captured here. Use switch_tab with active:true, then retry.' }, 'browser_action', 'screenshot', 'foreground_required'],
  ['capture_screenshot', {}, { errorCode: 'SCREENSHOT_CAPTURE_FAILED', error: 'The tab left the screen before it could be captured. Use switch_tab with active:true, then retry.' }, 'browser_action', 'screenshot', 'foreground_required'],
  ['capture_screenshot', {}, { errorCode: 'SCREENSHOT_CAPTURE_FAILED', error: 'The browser returned no frame. Its window may be covered or minimized: bring it to the front, then retry.' }, 'browser_action', 'screenshot', 'foreground_required'],

  // Targets. A ref travels in "selector", and a stale one is a target that is gone.
  ['click', { selector: 'e12' }, { error: 'Element ref "e12" (button "' + secret + '") is stale. The page has changed. Use elements from the current snapshot.', refStale: true }, 'browser_action', 'click', 'target_not_found', 'reference'],
  ['click', { selector: 'E7' }, { error: 'Unknown ref "E7". Use refs from the latest page snapshot.', refStale: true }, 'browser_action', 'click', 'target_not_found', 'reference'],
  ['click', { selector: '#buy' }, { error: 'Element no longer in DOM' }, 'browser_action', 'click', 'target_not_found', 'selector'],
  ['click', { selector: '#buy' }, { error: 'Element became stale after scrolling: #' + secret }, 'browser_action', 'click', 'target_not_found', 'selector'],
  ['click', { x: 1, y: 2 }, { errorCode: 'TARGET_DISABLED' }, 'browser_action', 'click', 'target_disabled', 'coordinates'],
  ['click', { text: secret }, { error: 'No visible element found with text ' + secret }, 'browser_action', 'click', 'target_not_found', 'other'],

  // The readiness check's causes, which 1.1.0 reported as one.
  ['click', { selector: '#a' }, { error: 'Element not ready: Element has zero dimensions' }, 'browser_action', 'click', 'target_hidden', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready: Element not visible (checkVisibility returned false)' }, 'browser_action', 'click', 'target_hidden', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready: Element has display:none' }, 'browser_action', 'click', 'target_hidden', 'selector'],
  ['hover', { selector: '#a' }, { error: 'Element not ready for hover: Element has visibility:hidden' }, 'browser_action', 'hover', 'target_hidden', 'selector'],
  ['focus', { selector: '#a' }, { error: 'Element not ready for focus: Element has opacity:0' }, 'browser_action', 'form_control', 'target_hidden', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready: Element is disabled (native :disabled)' }, 'browser_action', 'click', 'target_disabled', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready: Ancestor button is disabled (native :disabled)' }, 'browser_action', 'click', 'target_disabled', 'selector'],
  ['right_click', { selector: '#a' }, { error: 'Element not ready for right click: Element has aria-disabled="true"' }, 'browser_action', 'click', 'target_disabled', 'selector'],
  ['double_click', { selector: '#a' }, { error: 'Element not ready for double click: Element is inert or inside inert container' }, 'browser_action', 'click', 'target_disabled', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready: Element position is unstable (animating)' }, 'browser_action', 'click', 'target_unstable', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready: Element is outside viewport (even after scroll attempt)' }, 'browser_action', 'click', 'target_offscreen', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready: Element is obscured at center' }, 'browser_action', 'click', 'target_obscured', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready: Element obscured by fixed/sticky element: ' + secret }, 'browser_action', 'click', 'target_obscured', 'selector'],
  ['type_text', { selector: '#a' }, { error: 'Element not ready for typing: Element is readonly' }, 'browser_action', 'type', 'target_not_editable', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready' }, 'browser_action', 'click', 'target_not_ready', 'selector'],
  ['click', { selector: '#a' }, { error: 'Element not ready: ' + secret }, 'browser_action', 'click', 'target_not_ready', 'selector'],
  // A hidden tab that never drew its target says so in a code.
  ['click', { selector: '#a' }, { error: 'Element not ready: Element has zero dimensions. ' + hiddenTab, errorCode: 'TAB_HIDDEN' }, 'browser_action', 'click', 'foreground_required', 'selector'],

  // Fields that are not fields.
  ['type_text', { selector: '#a' }, { error: 'Element is not an input field' }, 'browser_action', 'type', 'target_not_editable', 'selector'],
  ['type_text', { selector: '#a' }, { error: 'Selector does not identify a single editable field' }, 'browser_action', 'type', 'target_not_editable', 'selector'],
  ['insert_text', {}, { error: 'Selector must identify exactly one editable field' }, 'browser_action', 'type', 'target_not_editable'],
  ['insert_text', {}, { error: 'Target is not one editable field' }, 'browser_action', 'type', 'target_not_editable'],
  ['type_text', { selector: '#a' }, { errorCode: 'TEXT_NOT_ENTERED', error: 'The field did not take the text.' }, 'browser_action', 'type', 'no_effect', 'selector'],

  // Tools that 1.1.0 filed under "other".
  ['press_key', {}, { outcome: 'unknown', mayHaveExecuted: true, error: 'The key may have reached the page. Inspect its effect before retrying.' }, 'effect_verification', 'key', 'effect_uncertain'],
  ['press_enter', { selector: '#q' }, { error: 'Element not found: #' + secret }, 'browser_action', 'key', 'target_not_found', 'selector'],
  ['check_box', { selector: '#c' }, { error: 'Checkbox/radio element not found with selector ' + secret }, 'browser_action', 'form_control', 'target_not_found', 'selector'],
  ['select_option', { selector: 'e3' }, { error: 'Select element not found with selector e3' }, 'browser_action', 'form_control', 'target_not_found', 'reference'],
  ['select_text_range', { selector: '#c' }, { error: 'Element not found' }, 'browser_action', 'form_control', 'target_not_found', 'selector'],
  ['scroll_to_element', { selector: '#c' }, { error: 'Element not found' }, 'browser_action', 'scroll', 'target_not_found', 'selector'],
  ['scroll', {}, { errorCode: 'PAGE_UNRESPONSIVE' }, 'browser_action', 'scroll', 'page_unresponsive'],
  ['wait_for_element', { selector: '#late' }, { found: false, selector: '#late', waitTime: 5000 }, 'browser_action', 'wait', 'timeout', 'selector'],
  ['wait_for_stable', {}, { error: secret }, 'browser_action', 'wait', 'unknown'],
  ['drag_drop', {}, { error: 'Source element not found' }, 'browser_action', 'drag', 'target_not_found'],
  ['drag_drop', {}, { error: 'Target element not found' }, 'browser_action', 'drag', 'target_not_found'],
  ['drop_file', { selector: '#z' }, { error: 'Dropzone element not found' }, 'browser_action', 'upload', 'target_not_found', 'selector'],
  ['upload_file', { selector: '#f' }, { errorCode: 'upload_not_allowed', error: secret }, 'setup', 'upload', 'permission_denied'],
  ['fill_sheet', {}, { error: secret }, 'browser_action', 'sheet', 'unknown'],
  ['search', {}, { errorCode: 'navigation_failed' }, 'browser_action', 'navigate', 'navigation_failed'],

  // Tabs. 1.1.0 told the agent that a route was unavailable.
  ['open_tab', {}, { errorCode: 'tab_unavailable', error: 'No current window' }, 'setup', 'open_tab', 'tab_unavailable'],
  ['open_tab', {}, { errorCode: 'tool_failed', error: secret }, 'browser_action', 'open_tab', 'unexpected_error'],
  // A general code does not hide a sentence of the browser's that FSB knows.
  ['switch_tab', {}, { errorCode: 'tool_failed', error: 'switch_tab failed: Tabs cannot be edited right now (user may be dragging a tab).' }, 'setup', 'tab', 'tab_unavailable'],
  ['close_tab', {}, { errorCode: 'tool_failed', error: 'close_tab failed: ' + secret }, 'browser_action', 'close_tab', 'unexpected_error'],
  ['navigate', {}, { errorCode: 'mcp_route_unavailable', error: 'No current window' }, 'setup', 'navigate', 'tab_unavailable'],
  ['navigate', {}, { errorCode: 'mcp_route_unavailable', error: 'Missing direct MCP route for ' + secret }, 'setup', 'navigate', 'route_unavailable'],
  ['list_tabs', {}, { errorCode: 'tool_failed', error: "list_tabs failed: Invalid call to tabs.get(). Tab '5' was not found." }, 'setup', 'tab', 'tab_unavailable'],
  ['capture_screenshot', {}, { code: 'SCREENSHOT_CAPTURE_FAILED', error: 'Frame with ID 0 is showing error page' }, 'browser_action', 'screenshot', 'page_unavailable'],
  ['capture_screenshot', {}, { code: 'SCREENSHOT_CAPTURE_FAILED', error: 'Another debugger is already attached to the tab with id: 7.' }, 'browser_action', 'screenshot', 'debugger_busy'],
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_NO_RESULT', error: 'execute_js failed: Frame with ID 3 is not ready' }, 'browser_action', 'execute_js', 'page_unavailable'],
  ['execute_js', {}, { error: 'execute_js failed: This page cannot be scripted due to an ExtensionsSettings policy.' }, 'setup', 'execute_js', 'restricted_page'],
  // A code that names the cause is never second-guessed by the message.
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_SCRIPT_ERROR', error: 'No tab with id: 5' }, 'browser_action', 'execute_js', 'script_error'],
  ['open_tab', {}, { errorCode: 'AGENT_CAP_REACHED' }, 'browser_action', 'open_tab', 'limit_reached'],
  ['switch_tab', {}, { errorCode: 'tab_unavailable' }, 'setup', 'tab', 'tab_unavailable'],
  ['close_tab', {}, { error: 'No tab with id: 77' }, 'setup', 'close_tab', 'tab_unavailable'],
  ['click', {}, { errorCode: 'NO_ACTIVE_TAB' }, 'setup', 'click', 'tab_unavailable'],
  ['click', {}, { errorCode: 'AMBIGUOUS_TAB' }, 'setup', 'click', 'invalid_arguments'],
  ['navigate', {}, { errorCode: 'navigation_failed' }, 'browser_action', 'navigate', 'navigation_failed'],
  ['go_back', {}, { errorCode: 'navigation_unavailable' }, 'browser_action', 'navigate', 'navigation_failed'],
  ['click', {}, { errorCode: 'AGENT_REGISTRY_UNAVAILABLE' }, 'connection', 'click', 'bridge_unavailable'],

  // Scripts: the agent's own error, a page that runs nothing, a policy, a fault of FSB's.
  ['execute_js', { code: secret }, { errorCode: 'EXECUTE_JS_SCRIPT_ERROR', error: secret }, 'browser_action', 'execute_js', 'script_error'],
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_PAGE_UNAVAILABLE' }, 'browser_action', 'execute_js', 'page_unavailable'],
  ['execute_js', {}, { error: 'Frame with ID 0 is showing error page' }, 'browser_action', 'execute_js', 'page_unavailable'],
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_NO_RESULT' }, 'browser_action', 'execute_js', 'unexpected_error'],
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_BLOCKED_BY_CSP' }, 'browser_action', 'execute_js', 'script_policy'],
  ['execute_js', {}, { error: 'Cannot access a chrome:// URL' }, 'setup', 'execute_js', 'restricted_page'],

  // A code wins over "the effect is unknown", and the stage keeps that fact.
  ['click', { selector: '#a' }, { code: 'ACTION_RESPONSE_TIMEOUT', mayHaveExecuted: true }, 'effect_verification', 'click', 'timeout', 'selector'],
  ['click', { selector: '#a' }, { errorCode: 'BROWSER_NOT_CONNECTED', outcome: 'unknown' }, 'effect_verification', 'click', 'bridge_unavailable', 'selector'],
  ['click', { selector: '#a' }, { errorCode: 'FRAME_UNRESPONSIVE', mayHaveExecuted: true }, 'effect_verification', 'click', 'page_unresponsive', 'selector'],
  ['click', { selector: '#a' }, { outcome: 'unknown', mayHaveExecuted: true, error: 'Click was dispatched but its effect could not be confirmed. Inspect the page before retrying.' }, 'effect_verification', 'click', 'effect_uncertain', 'selector'],
  ['check_box', { selector: '#a' }, { error: 'Element not found', outcome: 'unknown', mayHaveExecuted: true }, 'effect_verification', 'form_control', 'effect_uncertain', 'selector'],
];

test('each cause FSB knows gets its own label, the same for a connected agent and for Autopilot', async t => {
  const { call, capture, rows } = harness(t);
  for (const [tool, args, result, stage, family, reason, method] of causes) {
    const expected = { stage, tool: family, reason, recovery: 'unknown' };
    if (method) expected.target_method = method;
    rows.length = 0;
    await call('mcp:execute-action', { tool, params: args, agentId: secret }, { success: false, ...result });
    capture.action(tool, args, { success: false, result });
    assert.deepEqual(rows, [{ ...expected, surface: 'mcp' }, { ...expected, surface: 'autopilot' }],
      tool + ' ' + JSON.stringify(result).replaceAll(secret, '<private>'));
    assert.ok(!JSON.stringify(rows).includes(secret));
  }
});

test('an error that was thrown is told apart from a failure with no known cause', async t => {
  const { call, rows } = harness(t);
  const thrown = async (tool, message) => {
    rows.length = 0;
    await call('mcp:execute-action', { tool, params: {} }, new Error(message));
    return rows.map(r => [r.stage, r.tool, r.reason]);
  };
  assert.deepEqual(await thrown('open_tab', 'No current window'), [['setup', 'open_tab', 'tab_unavailable']]);
  assert.deepEqual(await thrown('switch_tab', 'No tab with id: 12.'), [['setup', 'tab', 'tab_unavailable']]);
  assert.deepEqual(await thrown('click', 'Tabs cannot be edited right now (user may be dragging a tab).'), [['setup', 'click', 'tab_unavailable']]);
  assert.deepEqual(await thrown('get_text', 'Cannot access contents of url "' + secret + '"'), [['setup', 'read_page', 'restricted_page']]);
  assert.deepEqual(await thrown('click', 'Frame with ID 4 was removed.'), [['browser_action', 'click', 'page_unavailable']]);
  assert.deepEqual(await thrown('press_key', 'Debugger is not attached to the tab with id: 9.'), [['browser_action', 'key', 'debugger_busy']]);
  assert.deepEqual(await thrown('click', secret), [['browser_action', 'click', 'unexpected_error']]);
  rows.length = 0;
  await call('mcp:execute-action', { tool: 'click', params: {} }, { success: false, error: secret });
  assert.deepEqual(rows.map(r => r.reason), ['unknown'], 'a returned failure with words FSB does not know stays unknown');
  assert.ok(!JSON.stringify(rows).includes(secret));
});

test('message routes report under their tool, and a sheet nobody answered is not a failure', async t => {
  const { call, rows } = harness(t);
  const route = async (type, result, payload = {}) => {
    rows.length = 0;
    await call(type, payload, { success: false, ...result });
    return rows.map(r => [r.stage, r.tool, r.reason]);
  };
  assert.deepEqual(await route('mcp:get-tabs', { errorCode: 'tool_failed' }), [['browser_action', 'tab', 'unexpected_error']]);
  assert.deepEqual(await route('mcp:go-back', { errorCode: 'navigation_unavailable' }), [['browser_action', 'navigate', 'navigation_failed']]);
  assert.deepEqual(await route('mcp:set-setting', { errorCode: 'SETTING_UNKNOWN_KEY' }), [['setup', 'settings', 'invalid_arguments']]);
  assert.deepEqual(await route('mcp:set-setting', { errorCode: 'SETTING_PROTECTED_KEY' }), [['setup', 'settings', 'permission_denied']]);
  assert.deepEqual(await route('mcp:get-settings', { errorCode: 'SETTING_REQUEST_INVALID' }), [['setup', 'settings', 'invalid_arguments']]);
  assert.deepEqual(await route('mcp:capabilities-invoke', { errorCode: 'capability_unavailable' }), [['setup', 'capability', 'route_unavailable']]);
  assert.deepEqual(await route('mcp:capabilities-search', { error: secret }), [['browser_action', 'capability', 'unknown']]);
  assert.deepEqual(await route('mcp:trigger', { errorCode: 'TRIGGER_CAP_REACHED' }), [['browser_action', 'trigger', 'limit_reached']]);
  assert.deepEqual(await route('mcp:list-credentials', { errorCode: 'vault_sheet_open' }), [['setup', 'vault', 'blocked_by_prompt']]);
  assert.deepEqual(await route('mcp:get-logs', { error: secret }), [['browser_action', 'other', 'unknown']]);

  // The login sheet has no "declined" mark, so 1.1.0 counted these three.
  for (const reason of ['timeout', 'closed', 'replaced']) {
    assert.deepEqual(await route('mcp:fill-credential', { errorCode: 'credential_not_provided', reason }), [], reason);
    assert.deepEqual(await route('mcp:use-payment-method', { declined: true, errorCode: 'payment_not_approved', reason }), [], reason);
  }
  assert.deepEqual(await route('mcp:fill-credential', { errorCode: 'credential_not_provided', reason: 'stopped' }), []);
  assert.deepEqual(await route('mcp:fill-credential', { errorCode: 'credential_not_provided', reason: secret }),
    [['browser_action', 'vault', 'unknown']]);
  assert.ok(!JSON.stringify(rows).includes(secret));
});

test('every label in the classifier is one the schema accepts', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'utils', 'failure-classifier.js'), 'utf8');
  const block = name => {
    const start = source.indexOf('const ' + name + ' = ');
    assert.notEqual(start, -1, name);
    return source.slice(start, source.indexOf(';\n', start));
  };
  const row = change => ({ stage: 'browser_action', tool: 'other', reason: 'unknown', recovery: 'unknown', count: 1, ...change });
  const values = text => [...text.matchAll(/[:,\[]\s*'([a-z_]+)'/g)].map(found => found[1]);
  const families = new Set(values(block('toolFamilies')));
  assert.ok(families.size > 20, 'the tool families were read');
  for (const tool of families) assert.equal(schema.validRow(row({ tool })), true, 'tool ' + tool);
  for (const name of ['reasonCodes', 'readinessReasons', 'browserReasons', 'setupReasons']) {
    const reasons = new Set(values(block(name)));
    assert.ok(reasons.size > 2, name + ' was read');
    for (const reason of reasons) assert.equal(schema.validRow(row({ reason })), true, name + ' ' + reason);
  }
  for (const tool of values(block('targetedFamilies'))) {
    assert.equal(schema.validRow(row({ tool, target_method: 'reference' })), true, 'target of ' + tool);
  }
  // Every reason that errorReason returns by name also has to be known.
  const naming = source.slice(source.indexOf('function errorReason('), source.indexOf('function targetMethod('));
  const named = [...naming.matchAll(/'([a-z]+_[a-z_]+|unknown)'(?=;| :|\)|$)/gm)].map(found => found[1]);
  assert.ok(named.includes('effect_uncertain') && named.includes('unexpected_error') && named.includes('unknown'));
  for (const reason of named) {
    assert.equal(schema.validRow(row({ reason })), true, 'returned ' + reason);
  }
});

// How the autopilot's loop reports through this classifier is covered by the
// scenario "what failed reaches the failure diagnostics, as fixed labels" in
// tests/agent-loop-pi-e2e.test.js, which runs the real loop.
