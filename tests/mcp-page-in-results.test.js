'use strict';

/**
 * The page in results (#195, #223), behind the stored flag
 * fsbMcpPageInResults.
 *
 * A call that changes the page answers with what an agent would read next,
 * in `page`: the outline of the page a navigation brought, or the lines that
 * changed since the page last gave an outline. This suite runs the
 * background half against a fake Chrome:
 *   - which calls get a page, and whether the whole outline or the changes;
 *   - what the page is asked (bare, with its text noted, 3,000 characters);
 *   - a page that cannot be read leaves the result as it was, and soon;
 *   - the text is cut where the outline's own limit does not reach;
 *   - the bridge adds the page before it scrubs the result, for an action
 *     and for the calls that open or claim a tab.
 *
 * The page half (bare, maxChars, texts, notAfter) runs in Chrome in
 * tests/snapshot-refs.test.mjs; the frames of a page in
 * tests/mcp-frames.test.js; the wait for the page in
 * tests/mcp-page-load-wait.test.js.
 *
 * Run: node tests/mcp-page-in-results.test.js
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

// The tabs of the fake browser, and the tabs a JavaScript dialog blocks.
const tabs = new Map();
const blocked = new Set();
function reset() {
  tabs.clear();
  blocked.clear();
  tabs.set(7, { url: 'https://shop.example/cart' });
  tabs.set(9, { url: 'https://shop.example/help' });
}

global.chrome = {
  runtime: { id: 'page-test', getURL: (rel) => `chrome-extension://page-test/${rel || ''}` },
  tabs: {
    async get(tabId) {
      const tab = tabs.get(tabId);
      if (!tab) throw new Error(`No tab with id: ${tabId}.`);
      return { id: tabId, title: 'Shop', status: 'complete', ...tab };
    },
    async query() { return []; }
  },
  storage: {
    local: { async get() { return {}; }, async set() {}, async remove() {} },
    session: { async get() { return {}; }, async set() {}, async remove() {} },
    onChanged: { addListener() {} }
  }
};
global.automationLogger = { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} };
global.FsbDialogWatch = { current: (tabId) => (blocked.has(tabId) ? { type: 'confirm', message: 'Leave?' } : null) };
const dispatcher = require(path.join(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));

const OUTLINE = ['## Cart', '- textbox "Coupon" [e1]', '- button "Apply" [e2]'].join('\n');
const DIFF = ['> Since the last outline: 0 added (+), 1 changed (~), 0 gone (-), 1 new line of text.', '~ button "Apply" [e2] disabled', '+ text "Coupon applied"'].join('\n');
// The page's content script, as content/dom-analysis.js buildOutline answers.
const answers = (message) => (message.options.diff === true
  ? { success: true, outline: DIFF, mode: 'diff', elementCount: 1, totalElements: 1, truncated: false }
  : { success: true, outline: OUTLINE, mode: 'outline', elementCount: 2, totalElements: 2, truncated: false });

function pageOf(answer = answers) {
  const sent = [];
  const send = async (message) => {
    sent.push(message);
    return typeof answer === 'function' ? answer(message) : answer;
  };
  return { sent, send };
}
const ask = (toolName, result, page, extra = {}) => dispatcher.fsbPageForResult({ tabId: 7, toolName, params: {}, result, send: page.send, ...extra });
const LOADED = { success: true, tool: 'navigate', tabId: 7, url: 'https://shop.example/cart', title: 'Cart', loaded: true };

function withFlag(run) {
  return async () => {
    reset();
    dispatcher._setPageInResultsForTest(true);
    try { await run(); } finally { dispatcher._setPageInResultsForTest(false); }
  };
}

test('the flag is off unless it is stored as true', () => {
  assert.equal(dispatcher._getPageInResults(), false);
  dispatcher._setPageInResultsForTest('yes');
  assert.equal(dispatcher._getPageInResults(), false);
  dispatcher._setPageInResultsForTest(true);
  assert.equal(dispatcher._getPageInResults(), true);
  dispatcher._setPageInResultsForTest(false);
});

test('with the flag off a result is left alone and its page is not asked', async () => {
  reset();
  const page = pageOf();
  const result = { ...LOADED };
  assert.equal(await ask('navigate', result, page), result);
  assert.equal(await ask('click', { success: true, clicked: '#buy' }, page) .page, undefined);
  assert.deepEqual(page.sent, []);
});

test('a navigation answers with the outline of its page', withFlag(async () => {
  const page = pageOf();
  const result = { ...LOADED };
  const before = Date.now();
  const answered = await ask('navigate', result, page);
  assert.deepEqual(answered, { ...LOADED, page: OUTLINE });
  assert.equal('page' in result, false, 'the result it was given is not written to');
  assert.equal(page.sent.length, 1);
  const { notAfter, ...options } = page.sent[0].options;
  assert.equal(page.sent[0].action, 'getOutline');
  // Without the title and URL the result holds, with the page's text noted
  // for the next diff, in 3,000 characters.
  assert.deepEqual(options, { bare: true, texts: true, maxChars: 3000 });
  assert.ok(notAfter >= before + 1500 && notAfter <= Date.now() + 1500, 'the page is told how long its answer is of use');
}));

test('every call that brings a page into the tab gets the whole outline', withFlag(async () => {
  for (const tool of ['navigate', 'open_tab', 'refresh', 'go_back', 'go_forward']) {
    const page = pageOf();
    const answered = await ask(tool, { success: true, tool, tabId: 7, loaded: true }, page);
    assert.equal(answered.page, OUTLINE, tool);
    assert.equal(page.sent[0].options.diff, undefined, tool);
    // A page still loading when the wait ended can be read as far as it is.
    const pending = await ask(tool, { success: true, tool, tabId: 7, pending: true, status: 'loading' }, pageOf());
    assert.equal(pending.page, OUTLINE, `${tool}, pending`);
  }
  // switch_tab shows a page that was there all along.
  const switched = pageOf();
  assert.equal((await ask('switch_tab', { success: true, tool: 'switch_tab', tabId: 7 }, switched)).page, OUTLINE);
  assert.equal(switched.sent[0].options.diff, undefined);
}));

test('a navigation that did not wait for its page, or whose page failed, gets none', withFlag(async () => {
  const cases = [
    ['answered at commit', { success: true, tool: 'navigate', tabId: 7 }],
    ['not committed yet', { success: true, tool: 'navigate', tabId: 7, status: 'loading' }],
    ['failed to load', { success: true, tool: 'navigate', tabId: 7, loaded: false, loadError: 'net::ERR_NAME_NOT_RESOLVED' }],
    ['a history step the tab did not report', { success: true, tool: 'go_back', tabId: 7, note: 'The tab did not report a history change within 2 seconds.' }],
    ['a switch to a tab whose page is on its way', { success: true, tool: 'switch_tab', tabId: 7, status: 'loading' }]
  ];
  for (const [name, result] of cases) {
    const page = pageOf();
    assert.equal(await ask(result.tool, result, page), result, name);
    assert.deepEqual(page.sent, [], name);
  }
}));

test('an action answers with what changed on its page', withFlag(async () => {
  const acting = ['click', 'type_text', 'press_enter', 'press_key', 'select_option', 'check_box', 'clear_input', 'double_click',
    'right_click', 'drag_drop', 'scroll_to_bottom', 'scroll_to_element', 'click_at', 'insert_text', 'set_attribute', 'upload_file',
    // No change report of their own, and the page changes all the same.
    'hover', 'search', 'scroll'];
  for (const tool of acting) {
    const page = pageOf();
    const answered = await ask(tool, { success: true, hadEffect: true }, page);
    assert.equal(answered.page, DIFF, tool);
    assert.equal(page.sent[0].options.diff, true, tool);
    assert.equal(page.sent[0].options.bare, true, tool);
    assert.equal(page.sent[0].options.texts, true, tool);
    assert.equal(page.sent[0].options.maxChars, 3000, tool);
  }
  // A wire verb names the same tool.
  assert.equal((await ask('scrollToBottom', { success: true }, pageOf())).page, DIFF);
  // An action answered by the page it opened: that page has given no outline
  // yet, and the page's answer is all of it.
  const opened = await ask('click', { success: true, tool: 'click', tabId: 7, navigationTriggered: true, loaded: true }, pageOf());
  assert.equal(opened.page, DIFF);
  // The page it opened failed to load.
  const failed = pageOf();
  await ask('click', { success: true, tool: 'click', tabId: 7, navigationTriggered: true, loaded: false }, failed);
  assert.deepEqual(failed.sent, []);
}));

test('a call that changes nothing on the page gets none', withFlag(async () => {
  for (const tool of ['read_page', 'get_text', 'get_attribute', 'get_page_snapshot', 'get_dom_snapshot', 'list_tabs',
    'capture_screenshot', 'wait_for_element', 'close_tab', 'execute_js', 'focus', 'scroll_at', 'trigger',
    'fill_credential', 'use_payment_method', 'no_such_tool', '', undefined]) {
    const page = pageOf();
    const result = { success: true };
    assert.equal(await ask(tool, result, page), result, String(tool));
    assert.deepEqual(page.sent, [], String(tool));
  }
  // A script is mostly run to read a value; report: true asks what it changed.
  const script = pageOf();
  const reported = await ask('execute_js', { success: true, result: '1' }, script, { params: { report: true } });
  assert.equal(reported.page, DIFF);
  assert.equal(script.sent[0].options.diff, true);
}));

test('a caller that is the place for one kind of page gets no other', withFlag(async () => {
  // The bridge reads a navigation's page where its route answers and an
  // action's after its change report; each place asks for its own kind.
  for (const [tool, result, only] of [['navigate', LOADED, 'diff'], ['switch_tab', { success: true, tabId: 7 }, 'diff'],
    ['click', { success: true, hadEffect: true }, 'outline'], ['search', { success: true }, 'outline']]) {
    const page = pageOf();
    assert.equal(await ask(tool, result, page, { only }), result, tool);
    assert.deepEqual(page.sent, [], tool);
  }
  assert.equal((await ask('navigate', { ...LOADED }, pageOf(), { only: 'outline' })).page, OUTLINE);
  assert.equal((await ask('click', { success: true }, pageOf(), { only: 'diff' })).page, DIFF);
}));

test('a call that failed gets no page', withFlag(async () => {
  for (const result of [
    { success: false, error: 'Element not found' },
    { success: false, outcome: 'unknown', mayHaveExecuted: true, error: 'The page did not answer.' },
    { clicked: '#buy' },
    null, undefined, 'done'
  ]) {
    const page = pageOf();
    assert.equal(await ask('click', result, page), result);
    assert.deepEqual(page.sent, []);
  }
}));

test('a page that cannot be read leaves the result as it was', withFlag(async () => {
  const result = { ...LOADED };
  // A JavaScript dialog blocks the page until it is answered.
  blocked.add(7);
  let page = pageOf();
  assert.equal(await ask('navigate', result, page), result);
  assert.deepEqual(page.sent, []);
  blocked.clear();
  // Pages of the browser, and a tab that is gone.
  for (const url of ['chrome://newtab/', 'about:blank', 'chrome-extension://abc/options.html', '']) {
    tabs.set(7, { url });
    page = pageOf();
    assert.equal(await ask('navigate', result, page), result, url);
    assert.deepEqual(page.sent, [], url);
  }
  tabs.delete(7);
  page = pageOf();
  assert.equal(await ask('navigate', result, page), result);
  assert.deepEqual(page.sent, []);
  reset();
  // No tab, or no way to its page.
  assert.equal(await dispatcher.fsbPageForResult({ toolName: 'navigate', params: {}, result, send: pageOf().send }), result);
  assert.equal(await dispatcher.fsbPageForResult({ tabId: 7, toolName: 'navigate', params: {}, result }), result);
  assert.equal(await dispatcher.fsbPageForResult(null), null);
  // The page answers without an outline, or does not answer.
  for (const answer of [
    { success: false, error: 'Outline unavailable' },
    { success: false, late: true, error: 'The outline was asked for too late to be of use.' },
    { success: false, outline: '- button "Stale" [e1]' },
    { success: true },
    { success: true, outline: 12 },
    null, undefined, 'ok'
  ]) {
    assert.equal(await ask('navigate', result, pageOf(() => answer)), result, JSON.stringify(answer));
  }
  const throwing = { send: async () => { throw new Error('Could not establish connection. Receiving end does not exist.'); } };
  assert.equal(await ask('navigate', result, throwing), result);
  assert.equal(await ask('click', { success: true }, throwing).then((answered) => answered.page), undefined);
}));

test('a page that does not answer costs the call a second and a half, no more', withFlag(async () => {
  const result = { ...LOADED };
  const silent = { send: () => new Promise(() => {}) };
  const started = Date.now();
  assert.equal(await ask('navigate', result, silent), result);
  const took = Date.now() - started;
  assert.ok(took >= 1400 && took < 2500, `${took} ms`);
}));

test('frames the outline did not read are said with the whole page, not with every change', withFlag(async () => {
  const note = 'The page has 1 frame that was not read.';
  const whole = await ask('navigate', { ...LOADED }, pageOf((message) => ({ ...answers(message), note, framesSkipped: { count: 1 } })));
  assert.equal(whole.page, `${OUTLINE}\n> ${note}`);
  const change = await ask('click', { success: true }, pageOf((message) => ({ ...answers(message), note, framesSkipped: { count: 1 } })));
  assert.equal(change.page, DIFF);
  // With frames off the page is not asked to name its frames.
  const page = pageOf();
  await ask('navigate', { ...LOADED }, page);
  assert.equal(page.sent[0].options.frames, undefined);
}));

test('text over 3,000 characters is cut at a line end, with where the rest is', withFlag(async () => {
  const lines = [];
  for (let i = 1; i <= 120; i++) lines.push(`- button "Add product number ${i} to the cart" [e${i}]`);
  const long = lines.join('\n');
  assert.ok(long.length > 3000);
  const answered = await ask('navigate', { ...LOADED }, pageOf({ success: true, outline: long, mode: 'outline', elementCount: 120, totalElements: 120 }));
  const got = answered.page.split('\n');
  assert.ok(answered.page.length <= 3000, `${answered.page.length} characters`);
  assert.ok(answered.page.length > 2900, 'the room is used');
  assert.equal(got[got.length - 1], '> The rest is not listed here; get_page_snapshot lists it.');
  assert.deepEqual(got.slice(0, -1), lines.slice(0, got.length - 1), 'whole lines, in their order');
  // One line longer than the limit is cut inside the limit all the same.
  const one = await ask('navigate', { ...LOADED }, pageOf({ success: true, outline: 'x'.repeat(5000), mode: 'outline' }));
  assert.ok(one.page.length <= 3000);
  assert.ok(one.page.endsWith('\n> The rest is not listed here; get_page_snapshot lists it.'));
  // Text at the limit is left alone.
  const exact = 'y'.repeat(3000);
  assert.equal((await ask('navigate', { ...LOADED }, pageOf({ success: true, outline: exact, mode: 'outline' }))).page, exact);
}));

// ---- the bridge ------------------------------------------------------------

// The bridge client as the service worker loads it. Tool routes answer as
// the dispatcher's do; the page's content script answers actions and outlines.
function loadBridge({ routes = {} } = {}) {
  const calls = { content: [], reports: 0, routed: [] };
  const context = {
    console, Date, Math, EventTarget, CustomEvent, Promise,
    setTimeout, clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    WebSocket: class FakeWebSocket {},
    chrome: {
      storage: { session: { set: async () => {}, get: async () => ({}) }, local: { set: async () => {}, get: async () => ({}) } },
      alarms: { create: async () => {}, clear: async () => {} },
      runtime: { onMessage: { addListener: () => {}, removeListener: () => {} } }
    },
    dispatchMcpMessageRoute: async () => ({ success: true }),
    dispatchMcpToolRoute: async ({ tool, params }) => { calls.routed.push({ tool, params }); return routes[tool](params); },
    hasMcpToolRoute: (name) => typeof routes[name] === 'function',
    getToolByNameOrVerb: (name) => ({
      open_tab: { name, _route: 'background', _emitChangeReport: true },
      switch_tab: { name, _route: 'background', _emitChangeReport: true },
      navigate: { name, _route: 'background', _emitChangeReport: true },
      close_tab: { name, _route: 'background', _emitChangeReport: true },
      click: { name, _route: 'content', _emitChangeReport: true },
      press_key: { name, _route: 'background', _emitChangeReport: true },
      refresh: { name, _route: 'background', _emitChangeReport: true },
      get_text: { name, _route: 'content', _readOnly: true }
    }[name] || { name, _route: 'content' }),
    wrapWithChangeReport: async (args) => { calls.reports++; return args.execute(); },
    resolveAgentTabOrError: async () => ({ success: true, tabId: 7, ownershipToken: null, skipGate: true }),
    fsbPageForResult: dispatcher.fsbPageForResult,
    fsbPageInResultsOn: dispatcher._getPageInResults,
    // Every value FSB filled from the vault leaves a result as [hidden].
    fsbSecretRegistry: { scrub: (_scope, value) => JSON.parse(JSON.stringify(value).split('hunter2').join('[hidden]')) },
    globalThis: null
  };
  context.globalThis = context;
  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ws', 'mcp-bridge-client.js'), 'utf8');
  vm.runInNewContext(`${source}\nthis.__bridgeTest = { MCPBridgeClient };`, context, { filename: 'extension/ws/mcp-bridge-client.js' });
  const client = new context.__bridgeTest.MCPBridgeClient({ inboundAuthorityReady: false, delegationAuthorityReady: false });
  client._sendToContentScript = async (tabId, message) => {
    calls.content.push({ tabId, action: message.action, options: message.options });
    if (message.action === 'getOutline') {
      return message.options.diff === true
        ? { success: true, mode: 'diff', outline: '> Since the last outline: 0 added (+), 1 changed (~), 0 gone (-).\n~ textbox "Password" [e3] = "hunter2"' }
        : { success: true, mode: 'outline', outline: `## Tab ${tabId}\n- textbox "Password" [e3] = "hunter2"` };
    }
    return { success: true, clicked: message.params.selector, hadEffect: true };
  };
  return { client, calls };
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const act = (client, tool, params) => client._handleExecuteAction({ tool, params, agentId: 'agent_page' });

test('the bridge adds the page to an action\'s result before it scrubs it', withFlag(async () => {
  const { client, calls } = loadBridge();
  const result = plain(await act(client, 'click', { selector: '#save' }));
  assert.equal(result.success, true);
  assert.equal(result.clicked, '#save');
  assert.equal(result.page, '> Since the last outline: 0 added (+), 1 changed (~), 0 gone (-).\n~ textbox "Password" [e3] = "[hidden]"');
  assert.deepEqual(calls.content.map((call) => [call.tabId, call.action]), [[7, 'executeAction'], [7, 'getOutline']],
    'the page is read once, after the action');
  assert.equal(calls.content[1].options.diff, true);
  assert.equal(calls.reports, 1, 'the change report is taken as before');
  // A read is a read.
  const read = loadBridge();
  await act(read.client, 'get_text', { selector: '#total' });
  assert.deepEqual(read.calls.content.map((call) => call.action), ['executeAction']);
}));

test('with the flag off the bridge asks the page for nothing more', async () => {
  reset();
  const { client, calls } = loadBridge();
  const result = plain(await act(client, 'click', { selector: '#save' }));
  assert.deepEqual(result, { success: true, clicked: '#save', hadEffect: true });
  assert.deepEqual(calls.content.map((call) => call.action), ['executeAction']);
});

test('open_tab and switch_tab answer with the page of the tab their result names', withFlag(async () => {
  const routes = {
    open_tab: async () => ({ success: true, tool: 'open_tab', tabId: 9, url: 'https://shop.example/help', loaded: true }),
    switch_tab: async () => ({ success: true, tool: 'switch_tab', tabId: 9, url: 'https://shop.example/help' })
  };
  for (const tool of ['open_tab', 'switch_tab']) {
    const { client, calls } = loadBridge({ routes });
    client._resolveMcpSessionRecordTarget = async () => null;
    client._recordMcpSessionAction = () => {};
    client._startTabAfterAction = async () => {};
    const result = plain(await act(client, tool, tool === 'open_tab' ? { url: 'https://shop.example/help' } : { tabId: 9 }));
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.page, '## Tab 9\n- textbox "Password" [e3] = "[hidden]"', tool);
    assert.deepEqual(calls.content.map((call) => [call.tabId, call.action]), [[9, 'getOutline']], tool);
  }
  // A tab opened without waiting for its page has none to read yet.
  const early = loadBridge({ routes: { open_tab: async () => ({ success: true, tool: 'open_tab', tabId: 9, status: 'loading' }) } });
  early.client._resolveMcpSessionRecordTarget = async () => null;
  early.client._recordMcpSessionAction = () => {};
  early.client._startTabAfterAction = async () => {};
  const opened = plain(await act(early.client, 'open_tab', { url: 'https://shop.example/help', wait_until: 'commit' }));
  assert.equal(opened.page, undefined);
  assert.deepEqual(early.calls.content, []);
}));

test('navigate answers with its page, and close_tab with none', withFlag(async () => {
  const routes = {
    navigate: async () => ({ success: true, tool: 'navigate', tabId: 7, url: 'https://shop.example/cart', loaded: true }),
    close_tab: async () => ({ success: true, tool: 'close_tab', tabId: 7, closed: true })
  };
  const { client, calls } = loadBridge({ routes });
  const result = plain(await act(client, 'navigate', { url: 'https://shop.example/cart' }));
  assert.equal(result.page, '## Tab 7\n- textbox "Password" [e3] = "[hidden]"');
  assert.deepEqual(calls.content.map((call) => [call.tabId, call.action, call.options.diff]), [[7, 'getOutline', undefined]],
    'read once, as a whole page');
  // A result that names no tab is about the tab the call ran in.
  const unnamed = loadBridge({ routes: { refresh: async () => ({ success: true, tool: 'refresh', loaded: true }) } });
  const refreshed = plain(await act(unnamed.client, 'refresh', {}));
  assert.equal(refreshed.page, '## Tab 7\n- textbox "Password" [e3] = "[hidden]"');
  assert.deepEqual(unnamed.calls.content.map((call) => [call.tabId, call.action]), [[7, 'getOutline']]);
  const closing = loadBridge({ routes });
  const closed = plain(await act(closing.client, 'close_tab', { tabId: 7 }));
  assert.equal(closed.page, undefined);
  assert.deepEqual(closing.calls.content, []);
}));

test('an action the service worker carries out itself answers with what it changed, read once', withFlag(async () => {
  const routes = { press_key: async () => ({ success: true, tool: 'press_key', key: 'Tab' }) };
  const { client, calls } = loadBridge({ routes });
  const result = plain(await act(client, 'press_key', { key: 'Tab' }));
  assert.equal(result.key, 'Tab');
  assert.match(result.page, /^> Since the last outline: /);
  assert.deepEqual(calls.content.map((call) => [call.tabId, call.action, call.options.diff]), [[7, 'getOutline', true]]);
  assert.deepEqual(calls.routed.map((call) => call.tool), ['press_key']);
}));
