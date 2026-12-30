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
  async function call(type, payload, result, thrown = result instanceof Error) {
    bridge._routeMessage = () => { if (thrown) throw result; return result; };
    await bridge._handleMessage(JSON.stringify({ id: 'local-only', type, payload }));
  }
  // Autopilot's own executor (ai/tool-executor.js), run against a browser that
  // does what `browser` says. The classifier gets the executor's result, as
  // the loop gives it (ai/loop-tools.js noteFailure): in the executor's words.
  //   { refuses: sentence }   every call to the browser rejects with it
  //   { answers: result }     the tool's own handler answers with it: the
  //                           page for a content tool, the debugger for a
  //                           cdp tool
  //   { script: message }     the page ran execute_js's code, and it threw
  //   { capability: result }  the capability router answered with it
  let executorLoaded = false;
  async function autopilot(name, args, browser) {
    if (!executorLoaded) load('ai/tool-executor.js');
    executorLoaded = true;
    const says = async () => {
      if (typeof browser.refuses === 'string') throw new Error(browser.refuses);
      return { success: false, ...browser.answers };
    };
    sandbox.chrome = {
      tabs: { get: says, update: says, reload: says, create: says, query: says, goBack: says, goForward: says, sendMessage: says },
      windows: { update: says },
      // fsbRunGuardedPageScript's answer for code that threw, in the mode the executor runs it in.
      scripting: { executeScript: Object.hasOwn(browser, 'script') ? async () => [{ result: { success: false, error: browser.script } }] : says }
    };
    sandbox.FsbCapabilityRouter = { invoke: async () => browser.capability };
    const result = await sandbox.executeTool(name, args, 7, { cdpHandler: says });
    sandbox.FsbFailureClassifier.action(name, args, result);
    return result;
  }
  const routeOf = name => vm.runInContext('getToolByName', sandbox)(name)?._route;
  return { capture: sandbox.FsbFailureClassifier, call, autopilot, routeOf, rows, replies, sandbox, load };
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
  // A task that a connected agent failed or that ran out of time is the
  // connected agent's, and a provider's refusal is Autopilot's.
  assert.deepEqual(rows.map(r => [r.stage,r.tool,r.reason,r.surface]), [
    ['connection','click','bridge_unavailable','mcp'], ['task','task','task_failed','mcp'],
    ['setup','provider','provider_auth','autopilot'], ['task','task','timeout','mcp']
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
  capture.action('type_text', {}, {success:true, hadEffect:false});
  // A sheet nobody answered, as Autopilot's executor reports it: under its
  // own name for the card fill, and with the vault's answer one level down
  // (ai/tool-executor.js vaultToolFailure).
  for (const reason of ['timeout', 'closed', 'replaced']) {
    capture.action('fill_payment_method', {}, {success:false, error:'private', result:{errorCode:'payment_not_approved', reason, declined:true}});
    capture.action('fill_credential', {}, {success:false, error:'private', result:{errorCode:'credential_not_provided', reason}});
  }
  assert.deepEqual(rows, []);
});

test('Autopilot\'s vault tools are filed under the vault, the card fill by the name Autopilot gives it', t => {
  const { capture, rows, sandbox } = harness(t);
  const names = vm.runInContext('AUTOPILOT_VAULT_TOOLS', sandbox).map(tool => tool.name);
  assert.deepEqual([...names].sort(), ['fill_credential', 'fill_payment_method', 'list_credentials', 'list_payment_methods']);
  for (const name of names) {
    capture.action(name, {}, { success: false, error: 'The FSB vault is not available. private', result: { errorCode: 'vault_unavailable' } });
  }
  capture.action('fill_payment_method', {}, { success: false, error: 'private', result: { errorCode: 'vault_sheet_open' } });
  assert.deepEqual(rows.map(r => [r.stage, r.tool, r.reason, r.surface]), [
    ...names.map(() => ['browser_action', 'vault', 'unknown', 'autopilot']),
    ['setup', 'vault', 'blocked_by_prompt', 'autopilot']
  ]);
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
// [tool, arguments, what the failed call returned to a connected agent, stage, tool label, reason,
//  how the target was named, how Autopilot meets the same cause]
// Autopilot's executor (ai/tool-executor.js) has its own words for a failure,
// so the last entry says what the browser did under it:
//   left out     the tool's own handler answered with the same result: the
//                page for a content tool, the debugger for a cdp tool
//   a string     the browser refused with this sentence
//   { script }   the page ran execute_js's code, which threw this message
//   false        Autopilot does not meet it in this form: only the route of
//                a connected agent writes the code
const none = undefined;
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
  ['upload_file', { selector: '#f' }, { errorCode: 'upload_not_allowed', error: secret }, 'setup', 'upload', 'permission_denied', none, false],
  ['fill_sheet', {}, { error: secret }, 'browser_action', 'sheet', 'unknown'],
  ['search', {}, { errorCode: 'navigation_failed' }, 'browser_action', 'navigate', 'navigation_failed'],

  // Tabs. 1.1.0 told the agent that a route was unavailable.
  // A connected agent's tab tools catch the browser's sentence and put a
  // code on it; Autopilot's executor catches it and puts its own words first.
  ['open_tab', {}, { errorCode: 'tab_unavailable', error: 'No current window' }, 'setup', 'open_tab', 'tab_unavailable', none, 'No current window'],
  ['open_tab', {}, { errorCode: 'tool_failed', error: secret }, 'browser_action', 'open_tab', 'unexpected_error', none, false],
  // A general code does not hide a sentence of the browser's that FSB knows.
  ['switch_tab', {}, { errorCode: 'tool_failed', error: 'switch_tab failed: Tabs cannot be edited right now (user may be dragging a tab).' }, 'setup', 'tab', 'tab_unavailable', none, 'Tabs cannot be edited right now (user may be dragging a tab).'],
  ['close_tab', {}, { errorCode: 'tool_failed', error: 'close_tab failed: ' + secret }, 'browser_action', 'close_tab', 'unexpected_error', none, false],
  ['navigate', {}, { errorCode: 'mcp_route_unavailable', error: 'No current window' }, 'setup', 'navigate', 'tab_unavailable', none, 'No current window'],
  ['navigate', {}, { errorCode: 'tab_unavailable', error: 'navigate failed: No tab with id: 12.' }, 'setup', 'navigate', 'tab_unavailable', none, 'No tab with id: 12.'],
  ['navigate', {}, { errorCode: 'mcp_route_unavailable', error: 'Missing direct MCP route for ' + secret }, 'setup', 'navigate', 'route_unavailable', none, false],
  ['refresh', {}, { errorCode: 'tool_failed', error: 'refresh failed: The tab was closed.' }, 'setup', 'navigate', 'tab_unavailable', none, 'The tab was closed.'],
  ['list_tabs', {}, { errorCode: 'tool_failed', error: "list_tabs failed: Invalid call to tabs.get(). Tab '5' was not found." }, 'setup', 'tab', 'tab_unavailable', none, "Invalid call to tabs.get(). Tab '5' was not found."],
  ['capture_screenshot', {}, { code: 'SCREENSHOT_CAPTURE_FAILED', error: 'Frame with ID 0 is showing error page' }, 'browser_action', 'screenshot', 'page_unavailable'],
  ['capture_screenshot', {}, { code: 'SCREENSHOT_CAPTURE_FAILED', error: 'Another debugger is already attached to the tab with id: 7.' }, 'browser_action', 'screenshot', 'debugger_busy'],
  ['open_tab', {}, { errorCode: 'AGENT_CAP_REACHED' }, 'browser_action', 'open_tab', 'limit_reached', none, false],
  ['switch_tab', {}, { errorCode: 'tab_unavailable' }, 'setup', 'tab', 'tab_unavailable', none, 'No tab with id: 9.'],
  // Autopilot's loop closes tabs itself (ai/loop-tools.js closeTabs).
  ['close_tab', {}, { error: 'No tab with id: 77' }, 'setup', 'close_tab', 'tab_unavailable', none, false],
  ['click', {}, { errorCode: 'NO_ACTIVE_TAB' }, 'setup', 'click', 'tab_unavailable', none, false],
  ['click', {}, { errorCode: 'AMBIGUOUS_TAB' }, 'setup', 'click', 'invalid_arguments', none, false],
  ['navigate', {}, { errorCode: 'navigation_failed' }, 'browser_action', 'navigate', 'navigation_failed', none, false],
  ['go_back', {}, { errorCode: 'navigation_unavailable' }, 'browser_action', 'navigate', 'navigation_failed', none, false],
  ['click', {}, { errorCode: 'AGENT_REGISTRY_UNAVAILABLE' }, 'connection', 'click', 'bridge_unavailable', none, false],
  // The page that a content tool's message was for went away before it took it.
  ['click', { selector: '#a' }, { errorCode: 'tab_unavailable', error: 'click failed: The tab was closed.' }, 'setup', 'click', 'tab_unavailable', none, 'The tab was closed.'],
  ['get_text', { selector: '#a' }, { errorCode: 'tab_unavailable' }, 'setup', 'read_page', 'tab_unavailable', none, 'Could not establish connection. Receiving end does not exist.'],
  ['click_at', { x: 1, y: 2 }, { errorCode: 'tool_failed', error: 'click_at failed: Debugger is not attached to the tab with id: 9.' }, 'browser_action', 'click', 'debugger_busy', 'coordinates', 'Debugger is not attached to the tab with id: 9.'],

  // Scripts: the script's own error, a page that runs nothing, a policy, a
  // fault of FSB's. Each as ws/mcp-bridge-client.js _handleExecuteJS answers
  // a connected agent, and as the executor answers Autopilot.
  ['execute_js', { code: secret }, { errorCode: 'EXECUTE_JS_SCRIPT_ERROR', error: secret }, 'browser_action', 'execute_js', 'script_error', none, { script: secret }],
  // A code that names the cause is never second-guessed by the message.
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_SCRIPT_ERROR', error: 'No tab with id: 5' }, 'browser_action', 'execute_js', 'script_error', none, { script: 'No tab with id: 5' }],
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_PAGE_UNAVAILABLE', error: 'execute_js failed: Frame with ID 0 is showing error page' }, 'browser_action', 'execute_js', 'page_unavailable', none, 'Frame with ID 0 is showing error page'],
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_NO_RESULT', error: 'execute_js failed: Frame with ID 3 is not ready' }, 'browser_action', 'execute_js', 'page_unavailable', none, 'Frame with ID 3 is not ready'],
  ['execute_js', {}, { errorCode: 'restricted_active_tab', error: 'execute_js failed: Cannot access a chrome:// URL' }, 'setup', 'execute_js', 'restricted_page', none, 'Cannot access a chrome:// URL'],
  ['execute_js', {}, { errorCode: 'restricted_active_tab', error: 'execute_js failed: This page cannot be scripted due to an ExtensionsSettings policy.' }, 'setup', 'execute_js', 'restricted_page', none, 'This page cannot be scripted due to an ExtensionsSettings policy.'],
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_NO_RESULT', error: 'execute_js failed: ' + secret }, 'browser_action', 'execute_js', 'unexpected_error', none, false],
  // The engine's own sentences for a page whose policy compiles no string:
  // Chrome's older wording, then what Chrome 159 says of a Content Security
  // Policy and of Trusted Types.
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_BLOCKED_BY_CSP', error: secret }, 'browser_action', 'execute_js', 'script_policy', none,
    { script: "Refused to evaluate a string as JavaScript because 'unsafe-eval' is not an allowed source of script in the following Content Security Policy directive: \"script-src 'self'\"." }],
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_BLOCKED_BY_CSP' }, 'browser_action', 'execute_js', 'script_policy', none,
    { script: "Evaluating a string as JavaScript violates the following Content Security Policy directive because 'unsafe-eval' is not an allowed source of script: \"script-src 'self'\"." }],
  ['execute_js', {}, { errorCode: 'EXECUTE_JS_BLOCKED_BY_CSP' }, 'browser_action', 'execute_js', 'script_policy', none,
    { script: "Evaluating a string as JavaScript violates this document's Trusted Type assignment requirements." }],

  // A code wins over "the effect is unknown", and the stage keeps that fact.
  ['click', { selector: '#a' }, { code: 'ACTION_RESPONSE_TIMEOUT', mayHaveExecuted: true }, 'effect_verification', 'click', 'timeout', 'selector'],
  ['click', { selector: '#a' }, { errorCode: 'BROWSER_NOT_CONNECTED', outcome: 'unknown' }, 'effect_verification', 'click', 'bridge_unavailable', 'selector', false],
  ['click', { selector: '#a' }, { errorCode: 'FRAME_UNRESPONSIVE', mayHaveExecuted: true }, 'effect_verification', 'click', 'page_unresponsive', 'selector'],
  ['click', { selector: '#a' }, { outcome: 'unknown', mayHaveExecuted: true, error: 'Click was dispatched but its effect could not be confirmed. Inspect the page before retrying.' }, 'effect_verification', 'click', 'effect_uncertain', 'selector'],
  ['check_box', { selector: '#a' }, { error: 'Element not found', outcome: 'unknown', mayHaveExecuted: true }, 'effect_verification', 'form_control', 'effect_uncertain', 'selector'],
];

// What Autopilot's executor will not start a tool without.
const needed = {
  navigate: { url: 'https://example.test/' }, switch_tab: { tabId: 9, active: true }, execute_js: { code: 'document.title' }
};

test('each cause FSB knows gets its own label, the same for a connected agent and for Autopilot', async t => {
  const { call, autopilot, routeOf, rows } = harness(t);
  let both = 0;
  for (const [tool, args, result, stage, family, reason, method, how] of causes) {
    const expected = { stage, tool: family, reason, recovery: 'unknown' };
    if (method) expected.target_method = method;
    const about = tool + ' ' + JSON.stringify(result).replaceAll(secret, '<private>');
    rows.length = 0;
    await call('mcp:execute-action', { tool, params: args, agentId: secret }, { success: false, ...result });
    assert.deepEqual(rows, [{ ...expected, surface: 'mcp' }], about);
    if (how === false) continue;
    // A background tool has no handler whose answer the executor passes on.
    assert.ok(how !== undefined || routeOf(tool) !== 'background', about + ': say how Autopilot meets this cause');
    rows.length = 0;
    const browser = typeof how === 'string' ? { refuses: how } : how || { answers: result };
    const answered = await autopilot(tool, { ...needed[tool], ...args }, browser);
    assert.deepEqual(rows, [{ ...expected, surface: 'autopilot' }],
      'Autopilot, ' + about + ', told ' + JSON.stringify(answered.error || '').replaceAll(secret, '<private>'));
    assert.ok(!JSON.stringify(rows).includes(secret));
    both += 1;
  }
  assert.ok(both > 70, 'most causes are met on both surfaces: ' + both);
});

test('Autopilot\'s executor puts its own words before the browser\'s, and the cause is read behind them', async t => {
  const { autopilot, rows } = harness(t);
  const told = async (tool, args, browser) => {
    rows.length = 0;
    const result = await autopilot(tool, args, browser);
    assert.ok(!JSON.stringify(rows).includes(secret));
    return [result.error.replaceAll(secret, '<private>'), ...rows.map(r => [r.stage, r.tool, r.reason, r.surface].join(' / '))];
  };
  const url = 'https://example.test/';
  assert.deepEqual(await told('navigate', { url }, { refuses: 'No tab with id: 12.' }),
    ['Background tool navigate failed: No tab with id: 12.', 'setup / navigate / tab_unavailable / autopilot']);
  assert.deepEqual(await told('refresh', {}, { refuses: 'Tabs cannot be edited right now (user may be dragging a tab).' }),
    ['Background tool refresh failed: Tabs cannot be edited right now (user may be dragging a tab).', 'setup / navigate / tab_unavailable / autopilot']);
  assert.deepEqual(await told('go_back', {}, { refuses: 'No tab with id: 12.' }),
    ['Background tool go_back failed: No tab with id: 12.', 'setup / navigate / tab_unavailable / autopilot']);
  assert.deepEqual(await told('open_tab', { url }, { refuses: 'No current window' }),
    ['Background tool open_tab failed: No current window', 'setup / open_tab / tab_unavailable / autopilot']);
  assert.deepEqual(await told('execute_js', { code: '1' }, { refuses: 'Cannot access a chrome:// URL' }),
    ['Background tool execute_js failed: Cannot access a chrome:// URL', 'setup / execute_js / restricted_page / autopilot']);
  assert.deepEqual(await told('execute_js', { code: '1' }, { refuses: 'Frame with ID 0 is showing error page' }),
    ['Background tool execute_js failed: Frame with ID 0 is showing error page', 'browser_action / execute_js / page_unavailable / autopilot']);
  assert.deepEqual(await told('click', { selector: '#a' }, { refuses: 'The tab was closed.' }),
    ['Content tool click failed: The tab was closed.', 'setup / click / tab_unavailable / autopilot']);
  assert.deepEqual(await told('get_text', { selector: '#a' }, { refuses: 'Cannot access contents of url "' + secret + '"' }),
    ['Content tool get_text failed: Cannot access contents of url "<private>"', 'setup / read_page / restricted_page / autopilot']);
  assert.deepEqual(await told('get_dom_snapshot', {}, { refuses: 'Frame with ID 4 was removed.' }),
    ['get_dom_snapshot failed: Frame with ID 4 was removed.', 'browser_action / snapshot / page_unavailable / autopilot']);
  assert.deepEqual(await told('click_at', { x: 3, y: 4 }, { refuses: 'Debugger is not attached to the tab with id: 9.' }),
    ['CDP tool click_at failed: Debugger is not attached to the tab with id: 9.', 'browser_action / click / debugger_busy / autopilot']);
  // The executor's own sentence for a content tool whose tab went away.
  assert.deepEqual(await told('click', { selector: '#a' }, { refuses: 'Could not establish connection. Receiving end does not exist.' }),
    ['Tab was closed or became inaccessible', 'setup / click / tab_unavailable / autopilot']);
  // The debugger's handler catches for itself and answers with the bare sentence (background.js cdpFailureResult).
  assert.deepEqual(await told('click_at', { x: 3, y: 4 }, { answers: { error: 'Cannot attach to this target.' } }),
    ['Cannot attach to this target.', 'browser_action / click / debugger_busy / autopilot']);
  // Words FSB does not know say nothing, behind the executor's words too.
  assert.deepEqual(await told('navigate', { url }, { refuses: secret }),
    ['Background tool navigate failed: <private>', 'browser_action / navigate / unknown / autopilot']);
  assert.deepEqual(await told('click', { selector: '#a' }, { refuses: secret }),
    ['Content tool click failed: <private>', 'browser_action / click / unknown / autopilot']);
  // Only the executor's three routes are taken off, and only at the start.
  assert.deepEqual(await told('click', { selector: '#a' }, { answers: { error: 'Popup tool click failed: No tab with id: 12.' } }),
    ['Popup tool click failed: No tab with id: 12.', 'browser_action / click / unknown / autopilot']);
  assert.deepEqual(await told('click', { selector: '#a' }, { answers: { error: secret + ' Background tool click failed: No tab with id: 12.' } }),
    ['<private> Background tool click failed: No tab with id: 12.', 'browser_action / click / unknown / autopilot']);
});

// What a script may throw: any words, FSB's and the browser's among them.
const scriptWords = [
  'Element not found: #buy', 'Element not ready: Element is disabled', 'Target is not editable',
  'No tab with id that the script made up', 'No current window', 'Cannot access a chrome:// URL',
  'Frame with ID 0 is showing error page', 'Debugger is not attached, says the page',
  'The tab left the screen before it could be captured.', 'Tab was closed or became inaccessible',
  'Action click timed out', 'Unknown tool: x', 'TAB_NOT_OWNED', 'mcp_route_unavailable', 'tab_unavailable',
  'execute_js failed: No tab with id: 5.', 'Background tool execute_js failed: Cannot access a chrome:// URL',
  'boom is not defined', secret, ''
];

test('the words of a script that execute_js ran name no target, tab or page as the cause', async t => {
  const { call, capture, autopilot, rows } = harness(t);
  const brief = () => rows.splice(0).map(r => [r.stage, r.tool, r.reason, r.surface].join(' / '));
  for (const words of scriptWords) {
    const about = JSON.stringify(words).replaceAll(secret, '<private>');
    // A connected agent: the bridge's answer for code that threw (_handleExecuteJS).
    await call('mcp:execute-action', { tool: 'execute_js', params: { code: secret } },
      { success: false, errorCode: 'EXECUTE_JS_SCRIPT_ERROR', error: words });
    assert.deepEqual(brief(), ['browser_action / execute_js / script_error / mcp'], about);
    // Autopilot: the executor's answer for the same, which carries the same code.
    const answered = await autopilot('execute_js', { code: secret }, { script: words });
    assert.equal(answered.code, 'EXECUTE_JS_SCRIPT_ERROR', about);
    assert.equal(answered.error, words || 'JS execution returned no result', 'the model still reads the script\'s own message');
    assert.deepEqual(brief(), ['browser_action / execute_js / script_error / autopilot'], about);
  }
  // One sentence is the engine's and not the script's: its refusal to compile
  // a string on a page whose policy forbids that. The executor cannot tell a
  // script that throws the same words from the engine, so both are filed as
  // the policy. That is the one label a script's words can reach.
  const policy = await autopilot('execute_js', { code: secret }, { script: 'Refused to evaluate a string as JavaScript, says the script' });
  assert.equal(policy.code, 'EXECUTE_JS_BLOCKED_BY_CSP');
  assert.deepEqual(brief(), ['browser_action / execute_js / script_policy / autopilot']);
  // Only at the start of the message, as the engine writes it.
  const quoted = await autopilot('execute_js', { code: secret }, { script: 'Caught: Refused to evaluate a string as JavaScript' });
  assert.equal(quoted.code, 'EXECUTE_JS_SCRIPT_ERROR');
  assert.deepEqual(brief(), ['browser_action / execute_js / script_error / autopilot']);
  // And FSB's own prefix counts at the start alone.
  capture.action('execute_js', {}, { success: false, error: 'x: click failed: No tab with id: 5' });
  assert.deepEqual(brief(), ['browser_action / execute_js / unknown / autopilot']);
  // A result that came back with no code. Neither surface writes one for a
  // script that threw. If one did, its words would be read only behind the
  // prefix that FSB's own catch writes (the rows of the table above that
  // start with "execute_js failed: "), so words without it choose nothing.
  for (const words of scriptWords.filter(text => text && !/ failed: /.test(text))) {
    const about = JSON.stringify(words).replaceAll(secret, '<private>');
    await call('mcp:execute-action', { tool: 'execute_js', params: {} }, { success: false, error: words });
    capture.action('execute_js', {}, { success: false, error: words });
    capture.action('execute_js', {}, { success: false, error: words, result: { success: false, error: words } });
    assert.deepEqual(brief(), ['browser_action / execute_js / unknown / mcp', 'browser_action / execute_js / unknown / autopilot',
      'browser_action / execute_js / unknown / autopilot'], about);
  }
  // The same words under any other tool are FSB's own, and are read as before.
  capture.action('click', { selector: '#buy' }, { success: false, error: 'Element not found: #buy' });
  await call('mcp:execute-action', { tool: 'close_tab', params: {} }, { success: false, error: 'No tab with id: 77' });
  assert.deepEqual(brief(), ['browser_action / click / target_not_found / autopilot', 'setup / close_tab / tab_unavailable / mcp']);
  // What Safari says of a capture is read for a screenshot only.
  for (const tool of ['execute_js', 'click', 'navigate']) {
    await call('mcp:execute-action', { tool, params: {} },
      { success: false, errorCode: 'tool_failed', error: 'The tab left the screen before it could be captured.' });
    assert.deepEqual(brief().map(row => row.split(' / ')[2]), ['unexpected_error'], tool);
  }
  // The bridge itself throws before any code runs, in words that are FSB's.
  await call('mcp:execute-action', { tool: 'execute_js', params: {} }, new Error('execute_js requires a "code" parameter (string)'));
  await call('mcp:execute-action', { tool: 'execute_js', params: {} }, new Error('No tab with id: 5.'));
  assert.deepEqual(brief(), ['browser_action / execute_js / unexpected_error / mcp', 'setup / execute_js / tab_unavailable / mcp']);
  // Autopilot's two failures that are not the script's carry no code: the
  // browser refused the injection, or the injection came back with nothing.
  const refused = await autopilot('execute_js', { code: '1' }, { refuses: 'No tab with id: 5.' });
  assert.equal(Object.hasOwn(refused, 'code'), false, 'a refusal of the browser\'s is not the script\'s error');
  const nothing = await autopilot('execute_js', { code: '1' }, { answers: {} });
  assert.deepEqual([nothing.error, Object.hasOwn(nothing, 'code')], ['JS execution returned no result', false]);
  assert.deepEqual(brief(), ['setup / execute_js / tab_unavailable / autopilot', 'browser_action / execute_js / unknown / autopilot']);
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
  // What was thrown need not be an Error, and need not have a message.
  for (const value of [{}, { code: secret }, { message: 42 }, [secret], new Error('')]) {
    rows.length = 0;
    await call('mcp:execute-action', { tool: 'click', params: {} }, value, true);
    assert.deepEqual(rows.map(r => [r.stage, r.tool, r.reason]), [['browser_action', 'click', 'unexpected_error']],
      'thrown without a message: ' + Object.prototype.toString.call(value));
  }
  assert.ok(!JSON.stringify(rows).includes(secret));
});

test('a start that run_task turned down is not an error FSB did not expect', async t => {
  const { call, rows } = harness(t);
  // ws/mcp-bridge-client.js _handleStartAutomation throws the refusal, with
  // the code of the route when it has one.
  const refused = async (message, code) => {
    rows.length = 0;
    await call('mcp:start-automation', { task: secret, agentId: secret }, Object.assign(new Error(message), { code }));
    assert.ok(!JSON.stringify(rows).includes(secret));
    return rows.map(r => [r.stage, r.tool, r.reason, r.surface].join(' / '));
  };
  // What release 1.1.0 filed for these, and still the truth: FSB knows no cause by name.
  assert.deepEqual(await refused('Another task is already running in this tab. Stop it, or wait for it to finish, then try again.'),
    ['setup / task / unknown / mcp']);
  assert.deepEqual(await refused('Failed to start automation'), ['setup / task / unknown / mcp']);
  assert.deepEqual(await refused(secret), ['setup / task / unknown / mcp']);
  assert.deepEqual(await refused(''), ['setup / task / unknown / mcp']);
  // A code, or a sentence FSB already labels, still names the cause.
  assert.deepEqual(await refused(secret, 'mcp_route_invalid_params'), ['setup / task / invalid_arguments / mcp']);
  assert.deepEqual(await refused(secret, 'NO_OWNED_TAB'), ['setup / task / tab_ownership / mcp']);
  assert.deepEqual(await refused(secret, 'restricted_active_tab'), ['setup / task / restricted_page / mcp']);
  assert.deepEqual(await refused(secret, 'mcp_authority_not_ready'), ['connection / task / bridge_unavailable / mcp']);
  assert.deepEqual(await refused('No tab with id: 7.'), ['setup / task / tab_unavailable / mcp']);
  // A refusal that came back as a result was never an unexpected error.
  rows.length = 0;
  await call('mcp:start-automation', {}, { success: false, errorCode: 'vault_sheet_open', error: secret });
  await call('mcp:start-automation', {}, { success: false, error: secret });
  assert.deepEqual(rows.map(r => [r.stage, r.tool, r.reason]), [['setup', 'task', 'blocked_by_prompt'], ['setup', 'task', 'unknown']]);
  // Every other message that throws is still told apart.
  for (const [type, payload, family] of [['mcp:execute-action', { tool: 'click', params: {} }, 'click'],
    ['mcp:read-page', {}, 'read_page'], ['mcp:task-status', { tool: 'complete_task' }, 'task'], ['mcp:get-tabs', {}, 'tab']]) {
    rows.length = 0;
    await call(type, payload, new Error(secret));
    assert.deepEqual(rows.map(r => [r.stage, r.tool, r.reason]), [['browser_action', family, 'unexpected_error']], type);
  }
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

test('an answer without "found" is a timeout for wait_for_element, and for no other tool', async t => {
  const { call, capture, autopilot, rows } = harness(t);
  const missing = { found: false, selector: '#late', waitTime: 5000 };
  await call('mcp:execute-action', { tool: 'wait_for_element', params: { selector: '#late' } }, { success: false, ...missing });
  await autopilot('wait_for_element', { selector: '#late' }, { answers: missing });
  for (const tool of ['get_text', 'click', 'scroll_to_element', 'wait_for_stable']) {
    await call('mcp:execute-action', { tool, params: { selector: '#late' } }, { success: false, ...missing });
    await autopilot(tool, { selector: '#late' }, { answers: missing });
    capture.action(tool, { selector: '#late' }, { success: false, found: false });
  }
  assert.deepEqual(rows.map(r => r.reason), ['timeout', 'timeout', ...Array(12).fill('unknown')]);
});

test('a label is looked up as a name the table has itself, never one every object has', async t => {
  const { call, capture, rows } = harness(t);
  for (const name of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
    rows.length = 0;
    await call('mcp:execute-action', { tool: name, params: {} }, { success: false, code: name, errorCode: name, error: name, reason: name });
    await call('mcp:' + name, {}, { success: false, errorCode: name });
    capture.action(name, {}, { success: false, error: name, result: { code: name, errorCode: name, error: name, reason: name } });
    capture.action('invoke_capability', {}, { success: false, error: name, result: { code: 'RECIPE_DOM_FALLBACK_PENDING', reason: name } });
    assert.deepEqual(rows.map(r => [r.stage, r.tool, r.reason]), [
      ['browser_action', 'other', 'unknown'], ['browser_action', 'other', 'unknown'], ['browser_action', 'other', 'unknown'],
      ['browser_action', 'capability', 'route_unavailable']
    ], name);
  }
});

// What a capability call came back with: utils/capability-router.js _err
// writes the code three times, and adds what it knows beside it.
const recipe = (code, extra) => ({ success: false, code, errorCode: code, error: code, ...extra });
// [code, stage, reason]. The setup stage is for a call FSB turned down
// before it sent the site anything.
const capabilityCauses = [
  // What the site's own API answered.
  ['RECIPE_LOGGED_OUT', 'browser_action', 'signed_out'],
  ['RECIPE_FORBIDDEN', 'browser_action', 'site_error'],
  ['RECIPE_HTTP_NOT_FOUND', 'browser_action', 'site_error'],
  ['RECIPE_HTTP_4XX', 'browser_action', 'site_error'],
  ['RECIPE_HTTP_5XX', 'browser_action', 'site_error'],
  ['RECIPE_WRITE_REFUSED', 'browser_action', 'site_error'],
  ['RECIPE_NETWORK_ERROR', 'browser_action', 'network_error'],
  ['RECIPE_NOT_SENT', 'browser_action', 'network_error'],
  ['RECIPE_RATE_LIMITED', 'browser_action', 'rate_limited'],
  ['RECIPE_RESPONSE_SHAPE_INVALID', 'browser_action', 'response_invalid'],
  ['RECIPE_EXPIRED', 'browser_action', 'response_invalid'],
  ['RECIPE_ENDPOINT_RETIRED', 'browser_action', 'response_invalid'],
  ['RECIPE_RESPONSE_TOO_LARGE', 'browser_action', 'limit_reached'],
  ['RECIPE_TIMEOUT', 'browser_action', 'timeout'],
  // The site turned the arguments down (400, 422): a request was sent.
  ['RECIPE_BAD_INPUT', 'browser_action', 'invalid_arguments'],
  // FSB turned the call down before it asked.
  ['RECIPE_SCHEMA_INVALID', 'setup', 'invalid_arguments'],
  ['RECIPE_ORIGIN_MISMATCH', 'setup', 'invalid_arguments'],
  ['RECIPE_CONSENT_REQUIRED', 'setup', 'permission_denied'],
  ['RECIPE_CONSENT_BLOCKED', 'setup', 'permission_denied'],
  ['RECIPE_CONSENT_MUTATING_REQUIRED', 'setup', 'permission_denied'],
  ['RECIPE_CONSENT_DENIED', 'setup', 'permission_denied'],
  ['RECIPE_CONSENT_SENSITIVE_UNCONFIRMED', 'setup', 'permission_denied'],
  ['RECIPE_NOT_FOUND', 'setup', 'route_unavailable'],
  ['RECIPE_LEARN_PENDING', 'setup', 'route_unavailable'],
  ['RECIPE_UNKNOWN_FIELD', 'setup', 'route_unavailable'],
  ['RECIPE_OPCODE_INVALID', 'setup', 'route_unavailable'],
  ['RECIPE_SIGNATURE_INVALID', 'setup', 'route_unavailable'],
  // The direct call fell through to the page, before a request or after one.
  ['RECIPE_DOM_FALLBACK_PENDING', 'browser_action', 'route_unavailable']
];

test('a capability call that failed says what the site answered, or what FSB turned down before it asked', async t => {
  const { call, capture, autopilot, rows } = harness(t);
  const brief = () => rows.splice(0).map(r => {
    assert.deepEqual(Object.keys(r).sort(), ['reason', 'recovery', 'stage', 'surface', 'tool']);
    assert.equal(r.recovery, 'unknown');
    return [r.stage, r.tool, r.reason, r.surface].join(' / ');
  });
  for (const [code, stage, reason] of capabilityCauses) {
    const expected = surface => [stage, 'capability', reason, surface].join(' / ');
    // Beside the code go the slug, a status, and words of the router's or of a handler's.
    const answer = recipe(code, { slug: secret, reason: secret, message: secret, status: 403, recoveryHint: secret });
    // A connected agent: ws/mcp-tool-dispatcher.js hands the router's answer on as it is.
    await call('mcp:capabilities-invoke', { slug: secret, params: { q: secret }, agentId: secret }, answer);
    await call('mcp:capabilities-search', { query: secret }, { success: false, errorCode: code });
    assert.deepEqual(brief(), [expected('mcp'), expected('mcp')], code);
    // Autopilot: the real executor around a router that answered the same,
    // then the answer as the executor nests it, and at the top level.
    const wrapped = await autopilot('invoke_capability', { slug: secret, params: { q: secret } }, { capability: answer });
    assert.deepEqual([wrapped.success, wrapped.error, wrapped.result.code], [false, code, code], 'the executor nests the router\'s answer');
    capture.action('invoke_capability', { slug: secret }, { success: false, error: code, result: { code, errorCode: code, error: code } });
    capture.action('invoke_capability', { slug: secret }, { success: false, code });
    assert.deepEqual(brief(), [expected('autopilot'), expected('autopilot'), expected('autopilot')], code);
  }
  assert.deepEqual(capabilityCauses.filter(cause => cause[1] === 'setup').map(cause => cause[2]).filter((reason, at, all) => all.indexOf(reason) === at),
    ['invalid_arguments', 'permission_denied', 'route_unavailable'], 'only a refusal is filed before the action');

  // A router that files what the site answered under the fall-through code
  // names the code that says so in `reason`. Three codes are read there.
  const fellThrough = reason => recipe('RECIPE_DOM_FALLBACK_PENDING', { slug: secret, reason, recipeBrokenReason: 'http-500', fellBackToDom: true });
  for (const [reason, label] of [['RECIPE_HTTP_5XX', 'site_error'], ['RECIPE_HTTP_4XX', 'site_error'], ['RECIPE_EXPIRED', 'response_invalid'],
    // Any other word there, a code of the table's among them, chooses nothing.
    ['RECIPE_CONSENT_REQUIRED', 'route_unavailable'], ['RECIPE_LOGGED_OUT', 'route_unavailable'], ['no-dom-fallback', 'route_unavailable'],
    [secret, 'route_unavailable'], [undefined, 'route_unavailable']]) {
    await call('mcp:capabilities-invoke', { slug: secret }, fellThrough(reason));
    await autopilot('invoke_capability', { slug: secret }, { capability: fellThrough(reason) });
    assert.deepEqual(brief(), ['mcp', 'autopilot'].map(surface => 'browser_action / capability / ' + label + ' / ' + surface), String(reason).replaceAll(secret, '<private>'));
  }
  // `reason` names a cause under the fall-through code alone.
  await call('mcp:capabilities-invoke', {}, recipe('RECIPE_NOT_FOUND', { reason: 'RECIPE_HTTP_5XX' }));
  await call('mcp:capabilities-invoke', {}, { success: false, reason: 'RECIPE_HTTP_5XX' });
  assert.deepEqual(brief(), ['setup / capability / route_unavailable / mcp', 'browser_action / capability / unknown / mcp']);

  // A handler may put the site's own words in `error` and `reason`
  // (catalog/handlers/slack.js). The code alone is read.
  const slack = recipe('RECIPE_WRITE_REFUSED', { error: 'Slack refused the message: ' + secret + '. Nothing was posted.', reason: 'slack-' + secret });
  await call('mcp:capabilities-invoke', { slug: 'slack.post_message' }, slack);
  await autopilot('invoke_capability', { slug: 'slack.post_message' }, { capability: slack });
  assert.deepEqual(brief(), ['browser_action / capability / site_error / mcp', 'browser_action / capability / site_error / autopilot']);
  // Words in place of the code say nothing, FSB's own sentences and codes
  // among them: a site's API may answer "Element not found".
  for (const words of ['Element not found: #' + secret, 'No tab with id: 5.', 'TAB_NOT_OWNED', 'payment failed: No tab with id: 5.', 'RECIPE_' + secret, 'RECIPE_CAPTURE_BUSY', secret]) {
    await call('mcp:capabilities-invoke', {}, { success: false, code: 'RECIPE_' + secret, errorCode: 'RECIPE_' + secret, error: words });
    await autopilot('invoke_capability', {}, { capability: { success: false, code: 'RECIPE_' + secret, errorCode: 'RECIPE_' + secret, error: words } });
    assert.deepEqual(brief(), ['mcp', 'autopilot'].map(surface => 'browser_action / capability / unknown / ' + surface));
  }
  // The Google Sheets calls have codes of their own.
  for (const [code, cause] of [
    ['ACTIVE_TAB_REQUIRED', 'setup / capability / invalid_arguments'], ['TARGET_MISMATCH', 'setup / capability / invalid_arguments'],
    ['INVALID_ARGUMENT', 'setup / capability / invalid_arguments'], ['SESSION_UNAVAILABLE', 'browser_action / capability / page_unavailable'],
    ['REQUEST_TOO_LARGE', 'browser_action / capability / limit_reached'], ['RESPONSE_TOO_LARGE', 'browser_action / capability / limit_reached']
  ]) {
    await call('mcp:capabilities-invoke', { slug: 'gsheets.read_values' }, recipe('GOOGLE_SHEETS_' + code));
    assert.deepEqual(brief(), [cause + ' / mcp'], code);
  }
  // A write whose outcome nobody knows is filed as that, as for any tool.
  await call('mcp:capabilities-invoke', {}, { success: false, code: 'RECOVERY_AMBIGUOUS', errorCode: 'RECOVERY_AMBIGUOUS', outcome: 'unknown', mayHaveExecuted: true, error: secret });
  await call('mcp:capabilities-invoke', {}, recipe('RECIPE_TIMEOUT', { mayHaveExecuted: true }));
  assert.deepEqual(brief(), ['effect_verification / capability / effect_uncertain / mcp', 'effect_verification / capability / timeout / mcp']);
  // The session that learns a site's API answers in another shape, and names
  // its code in `reason`. No tool reaches it, and nothing is read from there.
  await call('mcp:capabilities-discover', {}, { ok: false, reason: 'RECIPE_CONSENT_DENIED' });
  assert.deepEqual(brief(), ['browser_action / capability / unknown / mcp']);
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
  // The lists that name codes name codes the table has.
  const codes = new Set([...block('reasonCodes').matchAll(/\b(\w+): '/g)].map(found => found[1]));
  assert.ok(codes.size > 80 && codes.has('RECIPE_LOGGED_OUT') && codes.has('tool_failed'), 'the codes were read');
  for (const name of ['catchAllCodes', 'afterRequestCodes', 'fallThroughCauses']) {
    const listed = [...block(name).matchAll(/'(\w+)'/g)].map(found => found[1]);
    assert.ok(listed.length > 1, name + ' was read');
    for (const code of listed) assert.ok(codes.has(code), name + ' ' + code);
  }
  // Every capability code the table has is one the test above gives a stage, and the other way round.
  assert.deepEqual([...codes].filter(code => code.startsWith('RECIPE_')).sort(), capabilityCauses.map(cause => cause[0]).sort());
  // The reasons added for capability calls are each one that a code leads to.
  for (const reason of ['signed_out', 'site_error', 'network_error', 'rate_limited', 'response_invalid']) {
    assert.ok(values(block('reasonCodes')).includes(reason), reason);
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
