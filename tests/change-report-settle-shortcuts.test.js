'use strict';

/**
 * The change-report settle wait after an action is shortened only where
 * nothing is happening, and never at the cost of a mutation:
 *
 *   - execute_js: when the harvest has recorded no mutation, the URL is
 *     unchanged, the tab is not loading and the code starts nothing that can
 *     change the page later (a click, an event, a request, a timer or
 *     promise, a navigation or a scroll), the wait ends 150 ms after the
 *     script instead of waiting for the 300 ms quiet window or the 500 ms
 *     safety net. Any recorded mutation, or such code, keeps the old wait.
 *   - click and type_text: when the content script reports pageStable (its
 *     own stability wait after acting saw the page settle) and the harvest
 *     has already recorded a mutation, the service worker takes the report
 *     without waiting again. An action that has changed nothing yet, or
 *     whose content wait timed out, was skipped or came from an older
 *     content script, waits as before, so a late result still arrives.
 *   - press_enter, select_option, check_box and the other flagged tools keep
 *     the old wait whatever their result says.
 *
 * The page side runs the real harvest start / stop / peek functions, sliced
 * from extension/ws/mcp-tool-dispatcher.js, against a small DOM stand-in. The
 * in-page stability waiter is replaced by a promise the test controls; a
 * waiter that never answers models a hidden tab, whose page timers Chrome
 * throttles, so only the service-worker timers can end the wait.
 *
 * Run: node tests/change-report-settle-shortcuts.test.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const DISPATCHER_PATH = path.join(ROOT, 'extension', 'ws', 'mcp-tool-dispatcher.js');
const BRIDGE_PATH = path.join(ROOT, 'extension', 'ws', 'mcp-bridge-client.js');
const ACTIONS_PATH = path.join(ROOT, 'extension', 'content', 'actions.js');
const dispatcherSrc = fs.readFileSync(DISPATCHER_PATH, 'utf8');

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}

function slice(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  const end = text.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `slice ${startMarker}`);
  return text.slice(start, end);
}

const PAGE_FUNCTIONS = [
  slice(dispatcherSrc, 'function _fsbHarvestStartInPage(', '\n// Page-context harvest stop'),
  slice(dispatcherSrc, 'function _fsbHarvestStopInPage(', '\n// Wait for DOM-stable'),
  slice(dispatcherSrc, 'function _fsbHarvestPeekInPage(', '\nasync function _safeGetTab(')
].join('\n');

const PAGE_URL = 'https://example.com/list';

function domNode(tagName, id, text) {
  return {
    tagName,
    className: '',
    textContent: text || '',
    offsetWidth: 10,
    parentElement: null,
    getAttribute(name) { return name === 'id' ? id : null; }
  };
}

// An FSB overlay host (the action glow, the status pill): FSB stamps every
// such host with data-fsb-overlay, and the harvest finds it through closest().
function overlayNode(id) {
  const node = domNode('DIV', id || 'fsb-action-glow-host');
  node.nodeType = 1;
  node.closest = (selector) => (String(selector).includes('data-fsb-overlay') ? node : null);
  return node;
}

function makePage() {
  const observers = [];
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe() {}
    disconnect() {}
  }
  const window = { location: { href: PAGE_URL } };
  const document = {
    documentElement: domNode('HTML', null),
    body: domNode('BODY', null),
    title: 'List',
    activeElement: null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const context = {
    window,
    document,
    MutationObserver: FakeMutationObserver,
    Date,
    String,
    setTimeout: () => ({}),
    clearTimeout() {}
  };
  const page = vm.runInNewContext(
    `${PAGE_FUNCTIONS}\n({ start: _fsbHarvestStartInPage, stop: _fsbHarvestStopInPage, peek: _fsbHarvestPeekInPage })`,
    context
  );
  // Deliver one childList record to the live harvest observer.
  page.addRow = (id) => {
    const observer = observers[observers.length - 1];
    observer.callback([{
      type: 'childList',
      attributeName: null,
      oldValue: null,
      target: domNode('UL', 'rows'),
      addedNodes: [domNode('LI', id, 'Row ' + id)],
      removedNodes: []
    }]);
  };
  // Deliver arbitrary records to the live harvest observer.
  page.deliver = (records) => {
    observers[observers.length - 1].callback(records);
  };
  // FSB draws its glow: the old host leaves the document, a new one joins it.
  page.addOverlay = () => {
    page.deliver([
      { type: 'childList', attributeName: null, oldValue: null, target: document.documentElement,
        addedNodes: [], removedNodes: [overlayNode('fsb-action-glow-host')] },
      { type: 'childList', attributeName: null, oldValue: null, target: document.documentElement,
        addedNodes: [overlayNode('fsb-action-glow-host')], removedNodes: [] }
    ]);
  };
  page.window = window;
  return page;
}

// Fresh dispatcher per scenario, with chrome.* routed to the fake page.
function setup(options) {
  const opts = options || {};
  const page = makePage();
  const calls = [];
  const tab = { status: 'complete', pendingUrl: undefined, ...(opts.tab || {}) };
  global.chrome = {
    tabs: {
      get: async (id) => ({ id, url: page.window.location.href, status: tab.status, pendingUrl: tab.pendingUrl })
    },
    scripting: {
      executeScript: async (injection) => {
        const name = injection.func.name;
        calls.push(name);
        if (name === '_fsbHarvestStartInPage') return [{ result: page.start(...injection.args) }];
        if (name === '_fsbHarvestStopInPage') return [{ result: page.stop(...injection.args) }];
        if (name === '_fsbHarvestPeekInPage') return [{ result: page.peek(...injection.args) }];
        if (name === '_fsbWaitStableInPage') {
          if (typeof opts.waitStableMs === 'number') {
            await new Promise((resolve) => setTimeout(resolve, opts.waitStableMs));
            return [{ result: true }];
          }
          return new Promise(() => {}); // a hidden tab: the in-page waiter never answers in time
        }
        throw new Error('unexpected injection ' + name);
      }
    },
    storage: { local: { get: (key, cb) => cb({}) }, onChanged: { addListener: () => {} } }
  };
  for (const rel of ['../extension/ws/mcp-tool-dispatcher.js', '../extension/utils/action-verification.js', '../extension/ai/tool-definitions.js']) {
    delete require.cache[require.resolve(rel)];
  }
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  dispatcher._setChangeReportsEnabledForTest(true);
  return { page, calls, tab, dispatcher };
}

async function act(env, toolName, execute, params) {
  const startedAt = Date.now();
  const response = await env.dispatcher.wrapWithChangeReport({
    toolName,
    tabId: 7,
    params: params || {},
    execute
  });
  return { response, elapsed: Date.now() - startedAt };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

(async () => {
  console.log('--- execute_js: early end when nothing is recorded ---');
  {
    const env = setup();
    const { response, elapsed } = await act(env, 'execute_js', async () => ({ success: true, result: '3', tool: 'execute_js' }),
      { code: 'return document.querySelectorAll("li").length;' });
    const cr = response.change_report;
    check(env.calls.includes('_fsbHarvestPeekInPage'), 'zero mutations: the harvest was peeked after 150 ms');
    check(elapsed >= 140 && elapsed < 400, `zero mutations in a hidden tab: settled in ${elapsed} ms (was the 500 ms safety net)`);
    check(cr && cr.mutation_count === 0 && cr.partial !== true, 'the report records nothing and is not partial');
    check(response.success === true && response.result === '3', 'the script result is unchanged');
  }

  console.log('\n--- execute_js: any recorded mutation keeps the old wait ---');
  {
    const env = setup();
    const { response, elapsed } = await act(env, 'execute_js', async () => {
      env.page.addRow('r1');
      return { success: true, result: 'undefined', tool: 'execute_js' };
    });
    const cr = response.change_report;
    check(elapsed >= 480, `a mutation during the script: waited for the safety net (${elapsed} ms)`);
    check(cr && cr.partial === true, 'the safety net still marks the report partial');
    check(cr && cr.mutation_count === 1 && cr.nodes_added.length === 1 && cr.nodes_added[0].selector === '#r1',
      'the report contains the mutation');
  }
  {
    const env = setup();
    let lateTimer = null;
    const { response, elapsed } = await act(env, 'execute_js', async () => {
      lateTimer = setTimeout(() => env.page.addRow('late'), 60);
      return { success: true, result: 'undefined', tool: 'execute_js' };
    });
    clearTimeout(lateTimer);
    const cr = response.change_report;
    check(elapsed >= 480, `a mutation 60 ms after the script: no early end (${elapsed} ms)`);
    check(cr && cr.nodes_added.some((n) => n.selector === '#late'), 'the late mutation is in the report');
  }
  {
    const env = setup();
    let lateTimer = null;
    const { response } = await act(env, 'execute_js', async () => {
      lateTimer = setTimeout(() => env.page.addRow('after-quiet'), 300);
      return { success: true, result: 'undefined', tool: 'execute_js' };
    });
    await sleep(320);
    clearTimeout(lateTimer);
    const cr = response.change_report;
    check(cr && cr.mutation_count === 0, 'a mutation after the report was taken is not in it (report reflects the moment it was taken)');
  }

  console.log('\n--- execute_js: code that can act later keeps the old wait ---');
  for (const code of [
    'document.querySelector("#search").click(); return true',
    'document.querySelector("#q").dispatchEvent(new Event("input", { bubbles: true }));',
    'window.scrollTo(0, document.body.scrollHeight); return true;',
    'window.scroll(0, document.body.scrollHeight); return true;',
    'const feed = document.querySelector(".feed"); feed.scrollTop = feed.scrollHeight;',
    'document.scrollingElement.scrollTop += 800;',
    'document.querySelector("#more").scrollIntoViewIfNeeded();',
    'fetch("/api/rows").then(() => {});',
    'setTimeout(() => {}, 10);',
    // Library and handler forms of the same later effects.
    '$("#add-to-cart").trigger("click"); return true;',
    '$.post("/cart", { id: 1 }); return true;',
    'axios.post("/api/cart", { id: 1 }); return true;',
    'document.querySelector("#q").blur();',
    'document.querySelector("#more").onclick();',
    'window.open("/next", "_self");'
  ]) {
    const env = setup();
    let lateTimer = null;
    const { response, elapsed } = await act(env, 'execute_js', async () => {
      lateTimer = setTimeout(() => env.page.addRow('loaded'), 250);
      return { success: true, result: 'true', tool: 'execute_js' };
    }, { code });
    clearTimeout(lateTimer);
    const cr = response.change_report;
    check(!env.calls.includes('_fsbHarvestPeekInPage') && elapsed >= 480,
      `${code.slice(0, 40)}...: no early end (${elapsed} ms)`);
    check(cr && cr.nodes_added.some((n) => n.selector === '#loaded'),
      `${code.slice(0, 40)}...: a result rendered 250 ms later is in the report`);
  }

  console.log('\n--- execute_js: reading a scroll position or the DOM still ends early ---');
  for (const code of [
    'return document.scrollingElement.scrollTop;',
    'return document.querySelector(".feed").scrollTop === 0;',
    // jQuery reads are not requests.
    'return $(".price").text();',
    'return $("li").get(0).id;'
  ]) {
    const env = setup();
    const { elapsed } = await act(env, 'execute_js', async () => ({ success: true, result: '0', tool: 'execute_js' }), { code });
    check(env.calls.includes('_fsbHarvestPeekInPage') && elapsed >= 140 && elapsed < 400,
      `${code.slice(0, 40)}...: a read is not a scroll, so the wait ends early (${elapsed} ms)`);
  }

  console.log('\n--- execute_js: URL change or a loading tab keeps the old wait ---');
  {
    const env = setup();
    const { elapsed } = await act(env, 'execute_js', async () => {
      env.page.window.location.href = PAGE_URL + '#step-2';
      return { success: true, result: 'undefined', tool: 'execute_js' };
    });
    check(elapsed >= 480, `same-document URL change without a mutation: no early end (${elapsed} ms)`);
  }
  {
    const env = setup({ tab: { status: 'loading' } });
    const { elapsed } = await act(env, 'execute_js', async () => ({ success: true, result: 'undefined', tool: 'execute_js' }));
    check(elapsed >= 480, `tab loading a new document: no early end (${elapsed} ms)`);
  }
  {
    const env = setup({ tab: { pendingUrl: 'https://example.com/next' } });
    const { elapsed } = await act(env, 'execute_js', async () => ({ success: true, result: 'undefined', tool: 'execute_js' }));
    check(elapsed >= 480, `tab with a pending navigation: no early end (${elapsed} ms)`);
  }
  {
    const env = setup({ waitStableMs: 20 });
    const { response, elapsed } = await act(env, 'execute_js', async () => ({ success: true, result: 'undefined', tool: 'execute_js' }));
    check(elapsed < 140 && !env.calls.includes('_fsbHarvestPeekInPage'),
      `a waiter that answers first still ends the wait (${elapsed} ms, no peek)`);
    check(response.change_report && response.change_report.partial !== true, 'that report is not partial');
  }

  console.log('\n--- click and type_text: no second wait after a stable content wait ---');
  for (const [verb, label] of [['click', 'click'], ['type', 'type_text']]) {
    const env = setup();
    const { response, elapsed } = await act(env, verb, async () => {
      env.page.addRow(verb + '-row');
      return { success: true, hadEffect: true, pageStable: true, tool: verb };
    }, { selector: '#go' });
    check(JSON.stringify(env.calls) === JSON.stringify(['_fsbHarvestStartInPage', '_fsbHarvestPeekInPage', '_fsbHarvestStopInPage']),
      `${label} with pageStable and a recorded mutation: start, peek, stop, no waiter injection (got ${env.calls.join(', ')})`);
    check(elapsed < 100, `${label} with pageStable: report taken at once (${elapsed} ms)`);
    const cr = response.change_report;
    check(cr && cr.mutation_count === 1 && cr.nodes_added[0].selector === '#' + verb + '-row' && cr.partial !== true,
      `${label}: the report holds every mutation seen up to the stop`);
  }
  for (const [verb, label] of [['click', 'click'], ['type', 'type_text']]) {
    // "Load more" or a type-ahead list: the content wait saw a quiet DOM, but
    // the page's own request answers later. Nothing recorded yet, so the
    // settle wait runs and the late rows reach the report.
    const env = setup();
    let lateTimer = null;
    const { response, elapsed } = await act(env, verb, async () => {
      lateTimer = setTimeout(() => env.page.addRow(verb + '-late'), 250);
      return { success: true, hadEffect: false, pageStable: true, tool: verb };
    }, { selector: '#go' });
    clearTimeout(lateTimer);
    const cr = response.change_report;
    check(env.calls.includes('_fsbWaitStableInPage') && elapsed >= 480,
      `${label} with pageStable but nothing recorded yet: the settle wait runs (${elapsed} ms)`);
    check(cr && cr.nodes_added.some((n) => n.selector === '#' + verb + '-late'),
      `${label}: a result that arrives 250 ms later is in the report`);
  }
  {
    const env = setup();
    const { response } = await act(env, 'click', async () => ({
      success: false, outcome: 'unknown', mayHaveExecuted: true, hadEffect: false, pageStable: true, tool: 'click'
    }), { selector: '#go' });
    check(env.calls.includes('_fsbWaitStableInPage') && response.change_report,
      'click that reported no effect after a stable wait: the settle wait runs, and the report is attached for the recorder');
  }
  for (const [label, result] of [
    ['pageStable false (content wait timed out)', { success: true, pageStable: false, tool: 'click' }],
    ['no pageStable (wait skipped or older content script)', { success: true, tool: 'click' }]
  ]) {
    const env = setup();
    const { elapsed } = await act(env, 'click', async () => result, { selector: '#go' });
    check(env.calls.includes('_fsbWaitStableInPage') && elapsed >= 480, `click with ${label}: the settle wait runs (${elapsed} ms)`);
  }

  console.log('\n--- FSB\'s own overlays are not page mutations for the shortcuts ---');
  for (const [verb, label] of [['click', 'click'], ['type', 'type_text']]) {
    // A ref or text= target leaves the harvest watching the whole document,
    // where FSB draws its glow on every click. That glow alone must not count
    // as the page having answered, or "Load more" by ref loses its rows.
    const env = setup();
    let lateTimer = null;
    const { response, elapsed } = await act(env, verb, async () => {
      env.page.addOverlay();
      lateTimer = setTimeout(() => env.page.addRow(verb + '-late-after-glow'), 250);
      return { success: true, hadEffect: false, pageStable: true, tool: verb };
    }, { selector: 'e12001' });
    clearTimeout(lateTimer);
    const cr = response.change_report;
    check(env.calls.includes('_fsbHarvestPeekInPage') && env.calls.includes('_fsbWaitStableInPage') && elapsed >= 480,
      `${label} by ref with pageStable and only FSB's glow recorded: the settle wait runs (${elapsed} ms)`);
    check(cr && cr.nodes_added.some((n) => n.selector === '#' + verb + '-late-after-glow'),
      `${label} by ref: a result that arrives 250 ms after the glow is in the report`);
  }
  {
    const env = setup();
    const { response, elapsed } = await act(env, 'click', async () => {
      env.page.addOverlay();
      env.page.addRow('row-with-glow');
      return { success: true, hadEffect: true, pageStable: true, tool: 'click' };
    }, { selector: 'e12001' });
    check(JSON.stringify(env.calls) === JSON.stringify(['_fsbHarvestStartInPage', '_fsbHarvestPeekInPage', '_fsbHarvestStopInPage']),
      `click by ref with the glow and a page row: the shortcut is still taken (got ${env.calls.join(', ')})`);
    check(elapsed < 100, `click by ref with the glow and a page row: report taken at once (${elapsed} ms)`);
    const cr = response.change_report;
    check(cr && cr.mutation_count === 3 && cr.nodes_added.some((n) => n.selector === '#row-with-glow'),
      'the report itself still counts every record, the glow included');
  }
  {
    // The visual-session tick no longer blocks the action, so the status pill
    // can be drawn while an execute_js harvest runs.
    const env = setup();
    const { elapsed } = await act(env, 'execute_js', async () => {
      env.page.addOverlay();
      return { success: true, result: '3', tool: 'execute_js' };
    }, { code: 'return document.querySelectorAll("li").length;' });
    check(env.calls.includes('_fsbHarvestPeekInPage') && elapsed >= 140 && elapsed < 400,
      `execute_js with only an FSB overlay recorded: the quiet exit still applies (${elapsed} ms)`);
  }
  {
    // Peek directly: a record that touches an overlay host and a page node is
    // a page change; records inside an overlay host, or of a text node in
    // one, are not.
    const page = makePage();
    assert.equal(page.start(null, 'mixed', Date.now() + 1000).ok, true);
    const host = overlayNode('fsb-progress-host');
    page.deliver([
      { type: 'attributes', attributeName: 'class', oldValue: '', target: host, addedNodes: [], removedNodes: [] },
      { type: 'characterData', attributeName: null, oldValue: 'a', target: { nodeType: 3, parentElement: host }, addedNodes: [], removedNodes: [] }
    ]);
    check(page.peek('mixed').pageMutationCount === 0, 'peek: changes inside an overlay host are not page mutations');
    page.deliver([{ type: 'childList', attributeName: null, oldValue: null, target: domNode('BODY', null),
      addedNodes: [overlayNode(), domNode('DIV', 'banner', 'Saved')], removedNodes: [] }]);
    check(page.peek('mixed').pageMutationCount === 1, 'peek: a record that also adds a page node is a page mutation');
    page.deliver([{ type: 'childList', attributeName: null, oldValue: null, target: domNode('UL', 'rows'),
      addedNodes: [], removedNodes: [] }]);
    check(page.peek('mixed').pageMutationCount === 2, 'peek: a childList record with no nodes is not taken as FSB\'s');
  }

  console.log('\n--- press_enter, select_option, check_box keep the old wait ---');
  for (const [verb, label] of [['pressEnter', 'press_enter'], ['selectOption', 'select_option'], ['toggleCheckbox', 'check_box'], ['keyPress', 'press_key']]) {
    const env = setup();
    const { response, elapsed } = await act(env, verb, async () => ({ success: true, pageStable: true, tool: verb }), { selector: '#f' });
    check(env.calls.includes('_fsbWaitStableInPage') && !env.calls.includes('_fsbHarvestPeekInPage') && elapsed >= 480,
      `${label}: waits for the waiter or the safety net even with pageStable (${elapsed} ms)`);
    check(response.change_report && response.change_report.partial === true, `${label}: the safety net still marks partial`);
  }

  console.log('\n--- the wire leaves pageStable out ---');
  {
    const bridgeSrc = fs.readFileSync(BRIDGE_PATH, 'utf8');
    const method = slice(bridgeSrc, '  _actionResultForWire(result) {', '\n  _sendError(');
    const av = require('../extension/utils/action-verification.js');
    const shaper = vm.runInNewContext(`({${method}})`, { isEmptyChangeReport: av.isEmptyChangeReport, Object });
    const result = { success: true, clicked: '#go', pageStable: true, hadEffect: true };
    const wire = shaper._actionResultForWire(result);
    check(!Object.prototype.hasOwnProperty.call(wire, 'pageStable') && wire.clicked === '#go' && wire.hadEffect === true,
      'pageStable is not sent; the other fields are');
    check(result.pageStable === true, 'the recorded result object still has it');
    const plainResult = { success: true, tool: 'navigate' };
    check(shaper._actionResultForWire(plainResult) === plainResult, 'a result with nothing to drop is passed through as is');
  }

  console.log('\n--- content script: click reports its own stability wait ---');
  {
    const actionsSrc = fs.readFileSync(ACTIONS_PATH, 'utf8');
    const clickBody = slice(actionsSrc, '  click: async (params) => {', '  // Click on search result links');
    async function runClick(stability, classifyActionTargetRisk = () => null) {
      const element = {
        tagName: 'BUTTON', type: undefined, isConnected: true, textContent: 'Save', innerText: 'Save',
        classList: { contains: () => false },
        getAttribute: () => null,
        closest: () => null,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 20, height: 10 }),
        dispatchEvent: () => true
      };
      const context = {
        window: { screenX: 0, screenY: 0, location: { href: PAGE_URL } },
        document: { querySelector: () => null },
        MouseEvent: function MouseEvent(type, init) { this.type = type; this.init = init; },
        FSB: {
          querySelectorWithShadow: () => element,
          isCanvasBasedEditor: () => false,
          smartEnsureReady: async () => ({ ready: true, scrolled: false }),
          elementCache: new Map(),
          sessionId: null,
          classifyActionTargetRisk
        },
        actionRecorder: { record() {} },
        logger: { logActionExecution() {} },
        captureActionState: () => ({ url: PAGE_URL }),
        verifyActionEffect: () => ({ verified: true, changes: { contentChanged: true }, reason: 'Content changed', localChanges: [], confidence: 'high', whatChanged: 'Content changed' }),
        captureElementDetails: () => ({}),
        diagnoseElementFailure: () => ({}),
        buildFailureReport: (tool, sel, el, error) => ({ success: false, error }),
        generateDiagnostic: () => ({}),
        clickAtCoordinates: async () => ({ success: false }),
        waitForPageStability: async () => stability
      };
      const tools = vm.runInNewContext(`({${clickBody}})`, context);
      return tools.click({ selector: '#save' });
    }
    const stable = await runClick({ stable: true, timedOut: false });
    check(stable.success === true && stable.pageStable === true, 'stable content wait: pageStable true');
    const timedOut = await runClick({ stable: false, timedOut: true });
    check(timedOut.success === true && timedOut.pageStable === false, 'timed-out content wait: pageStable false');
    const errored = await runClick({ stable: false, timedOut: false, reason: 'error' });
    check(errored.pageStable === false, 'a stability wait that failed: pageStable false');
    const risky = await runClick({ stable: true, timedOut: false }, () => 'form_submit');
    check(risky.success === true && risky.pageStable === false, 'a commit-class target keeps the service-worker wait even when the page settled');
    const unclassifiable = await runClick({ stable: true, timedOut: false }, undefined);
    check(unclassifiable.pageStable === true, 'default stub: a safe target settles early');
    const noClassifier = await runClick({ stable: true, timedOut: false }, null);
    check(noClassifier.pageStable === false, 'without the risk classifier the click keeps the service-worker wait');
    const throwing = await runClick({ stable: true, timedOut: false }, () => { throw new Error('boom'); });
    check(throwing.pageStable === false, 'a classifier error keeps the service-worker wait');

    const typeBody = slice(actionsSrc, '  type: async (params) => {', '  pressEnter: async (params) => {');
    const typeWait = typeBody.indexOf('const typeStability = await waitForPageStability(');
    const typeFlag = typeBody.indexOf("const pageStable = !!(typeStability && typeStability.stable === true) && !params.pressEnter;");
    const typeReturn = typeBody.indexOf('        pageStable,\n', typeFlag);
    check(typeWait > 0 && typeFlag > typeWait && typeReturn > typeFlag,
      'type_text: pageStable comes from the stability wait on the input path, and is false when Enter was pressed');
    check((typeBody.match(/pageStable/g) || []).length === 2,
      'type_text: only that input path reports pageStable (contenteditable, editor and recipient paths keep the service-worker wait)');
    const navReturn = slice(clickBody, "method: 'direct-navigation'", '}');
    check(!/pageStable/.test(navReturn), 'click that navigates directly (no content wait) does not report pageStable');
  }

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
})().catch((err) => {
  console.error('  FAIL: change-report-settle-shortcuts threw:', err && err.stack ? err.stack : err);
  process.exit(1);
});
