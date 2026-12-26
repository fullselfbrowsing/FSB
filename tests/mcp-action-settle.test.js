'use strict';

/**
 * How long an MCP action waits for the page to settle, and which late page
 * changes its change_report still sees.
 *
 * The page halves run here for real under a fake clock: the content script's
 * waitForPageStability (content/actions.js) and the change report's harvest
 * (ws/mcp-tool-dispatcher.js _fsbHarvestStartInPage, _fsbHarvestStopInPage).
 * An action is dispatched at t = 0 and the page changes once, at a chosen
 * time; the change is in the report when it lands before the harvest stops.
 *
 * A content-script action that the service worker hands a settle window
 * (content/messaging.js) makes its own last wait the report's: that wait
 * lasts at least the window, 450 ms, and the harvest stops as soon as the
 * action answers. Any other action keeps the report's own wait, which now
 * runs in the page as the first step of the stop. Before the window, a click
 * waited 300 ms in the content script and then 300 to 450 ms more in the
 * report's wait (650 ms on a still page), and a change 600 ms after the click
 * was still in its report. Now a still page answers in 450 ms, a change up to
 * 450 ms after the click is in its report, and one at 600 ms is not.
 *
 * Also covers the wrapper's injections (wrapWithChangeReport), the content
 * script's window, and the internal stage timer (fsbMcpStageTimings).
 *
 * Run: node tests/mcp-action-settle.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ACTIONS = fs.readFileSync(path.join(ROOT, 'extension/content/actions.js'), 'utf8');
const DISPATCHER = fs.readFileSync(path.join(ROOT, 'extension/ws/mcp-tool-dispatcher.js'), 'utf8');
const MESSAGING = fs.readFileSync(path.join(ROOT, 'extension/content/messaging.js'), 'utf8');

function between(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `start marker found: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.ok(end > start, `end marker found: ${endMarker}`);
  return source.slice(start, end);
}

const PAGE_SOURCE = [
  between(ACTIONS, 'async function waitForPageStability(',
    '\n// =============================================================================\n// END ACTION VERIFICATION UTILITIES'),
  between(DISPATCHER, 'function _fsbHarvestStartInPage(', '\n// Page-context harvest stop'),
  between(DISPATCHER, 'function _fsbHarvestStopInPage(', '\n// Wait for DOM-stable')
].join('\n');

// A clock whose timers run only when step() is called, in time order.
// With stallIntervalsAfter, an interval stops after that many ticks, as one
// does in a hidden Safari page once it is nested five deep; one-shot timers
// keep running on time.
function fakeClock({ stallIntervalsAfter = Infinity } = {}) {
  let now = 1000000;
  let seq = 0;
  const timers = new Map();
  const add = (fn, ms, every) => {
    const id = ++seq;
    timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn, every, ticks: 0 });
    return id;
  };
  class FakeDate extends Date {
    static now() { return now; }
  }
  return {
    get now() { return now; },
    Date: FakeDate,
    setTimeout: (fn, ms) => add(fn, ms, 0),
    setInterval: (fn, ms) => add(fn, ms, Math.max(1, Number(ms) || 1)),
    clearTimeout: (id) => { timers.delete(id); },
    clearInterval: (id) => { timers.delete(id); },
    step() {
      let nextId = null;
      let next = null;
      for (const [id, timer] of timers) {
        if (timer.every && timer.ticks >= stallIntervalsAfter) continue;
        if (!next || timer.at < next.at) { next = timer; nextId = id; }
      }
      if (!next) return false;
      now = next.at;
      if (next.every) { next.at = now + next.every; next.ticks++; }
      else timers.delete(nextId);
      next.fn();
      return true;
    }
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

// Runs the clock until the promise settles.
async function runUntil(clock, promise, limitMs = 10000) {
  let settled = false;
  let value;
  let error;
  Promise.resolve(promise).then((v) => { settled = true; value = v; }, (e) => { settled = true; error = e; });
  const deadline = clock.now + limitMs;
  for (;;) {
    await flush();
    if (settled) break;
    if (clock.now > deadline || !clock.step()) throw new Error('the wait never ended');
  }
  if (error) throw error;
  return value;
}

// A MessageChannel whose message arrives on the next turn of the real event
// loop, which runUntil gives before each step of the clock.
function fakeMessageChannel(posts) {
  return class FakeMessageChannel {
    constructor() {
      const port1 = { onmessage: null, closed: false, close() { this.closed = true; } };
      this.port1 = port1;
      this.port2 = {
        postMessage(data) {
          posts.push(data);
          setImmediate(() => { if (!port1.closed && port1.onmessage) port1.onmessage({ data }); });
        }
      };
    }
  };
}

// A page with one body; mutate() changes it once, as every observer sees it.
// A hidden page reports visibilityState 'hidden' and has a MessageChannel.
function makePage(clock, { hidden = false } = {}) {
  const posts = [];
  const observers = [];
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; this.connected = false; observers.push(this); }
    observe() { this.connected = true; }
    disconnect() { this.connected = false; }
    takeRecords() { return []; }
  }
  const element = (tagName, extra) => ({
    tagName, className: '', textContent: '', offsetWidth: 0, parentElement: null,
    getAttribute: () => null, ...extra
  });
  const body = element('BODY');
  const documentElement = element('HTML');
  const toast = element('DIV', { className: 'toast', textContent: 'Saved', offsetWidth: 120 });
  function XMLHttpRequest() {}
  XMLHttpRequest.prototype.open = function open() {};
  XMLHttpRequest.prototype.send = function send() {};
  const context = vm.createContext({
    window: { location: { href: 'https://example.com/form' }, fetch() {} },
    document: {
      body, documentElement, title: 'Form', activeElement: null,
      visibilityState: hidden ? 'hidden' : 'visible',
      querySelector: () => null, querySelectorAll: () => []
    },
    ...(hidden ? { MessageChannel: fakeMessageChannel(posts) } : {}),
    MutationObserver: FakeMutationObserver,
    XMLHttpRequest,
    Date: clock.Date,
    setTimeout: clock.setTimeout,
    setInterval: clock.setInterval,
    clearTimeout: clock.clearTimeout,
    clearInterval: clock.clearInterval,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    logger: { logTiming() {} },
    FSB: { sessionId: null }
  });
  vm.runInContext(PAGE_SOURCE, context);
  return {
    context,
    posts,
    run: (code) => vm.runInContext(code, context),
    mutate() {
      const records = [{ type: 'childList', target: body, addedNodes: [toast], removedNodes: [], attributeName: null, oldValue: null }];
      for (const observer of observers) if (observer.connected) observer.callback(records);
    }
  };
}

// ---- the content script's wait ------------------------------------------------------

// One content-script wait: `settleWindow` is the window the service worker
// sent with the action (none when null), `changes` when the page changes.
// With hidden, the page is a hidden Safari tab: intervals stop after four
// ticks.
async function contentWait(options, { settleWindow = null, changes = [], hidden = false } = {}) {
  const clock = fakeClock(hidden ? { stallIntervalsAfter: 4 } : {});
  const page = makePage(clock, { hidden });
  const from = clock.now;
  if (settleWindow) page.context.FSB._mcpSettleWindow = { ...settleWindow, consumed: false };
  for (const at of changes) clock.setTimeout(() => page.mutate(), at);
  const result = await runUntil(clock, page.run(`waitForPageStability(${JSON.stringify(options)})`));
  const held = page.context.FSB._mcpSettleWindow;
  return { endedAt: clock.now - from, result, consumed: !!(held && held.consumed), posts: page.posts.length };
}

const CLICK_WAIT = { maxWait: 1000, stableTime: 200 };

test('without a settle window a click waits 300 ms on a still page, tagged or not', async () => {
  for (const options of [CLICK_WAIT, { ...CLICK_WAIT, settle: 'action' }]) {
    const wait = await contentWait(options);
    assert.equal(wait.endedAt, 300, JSON.stringify(options));
    assert.equal(wait.result.stable, true);
  }
});

test('in a settle window a click waits out the window, without the network floor', async () => {
  const wait = await contentWait({ ...CLICK_WAIT, settle: 'action' }, { settleWindow: { minMs: 450 } });
  assert.equal(wait.endedAt, 450);
  assert.equal(wait.result.stable, true);
  assert.equal(wait.consumed, true);
});

test('a wait without the settle tag leaves the window alone', async () => {
  const wait = await contentWait(CLICK_WAIT, { settleWindow: { minMs: 450 } });
  assert.equal(wait.endedAt, 300);
  assert.equal(wait.consumed, false);
});

test('a control whose state already holds needs only 100 ms of quiet', async () => {
  const wait = await contentWait({ ...CLICK_WAIT, settle: 'confirmed' }, { settleWindow: { minMs: 450 } });
  assert.equal(wait.endedAt, 100);
  assert.equal(wait.consumed, true);
});

test('in a settle window the wait still ends after its own quiet time', async () => {
  // press_enter's wait: 300 ms of quiet after a change at 400 ms.
  const wait = await contentWait({ maxWait: 2000, stableTime: 300, settle: 'action' },
    { settleWindow: { minMs: 450 }, changes: [400] });
  assert.equal(wait.endedAt, 700);
});

test("a settle window never outlasts the wait's own limit", async () => {
  const wait = await contentWait({ ...CLICK_WAIT, settle: 'action' }, { settleWindow: { minMs: 5000 } });
  assert.equal(wait.endedAt, 1000);
});

// ---- the same waits in a hidden Safari tab ------------------------------------------
//
// WebKit fires a timer nested five deep in a hidden page on a grid that
// widens the longer the tab is hidden, so the wait's 50 ms check stops after
// about four ticks. Before one-shot checks backed it, every click in a
// background Safari tab answered from the safety timer, at maxWait + 1000.

test('in a hidden tab a click on a still page still answers after its window', async () => {
  const wait = await contentWait({ ...CLICK_WAIT, settle: 'action' }, { settleWindow: { minMs: 450 }, hidden: true });
  assert.equal(wait.endedAt, 450);
  assert.equal(wait.result.stable, true);
  assert.equal(wait.result.reason, 'stable');
});

test('in a hidden tab a page change after the interval stalled is seen, and the wait ends once quiet', async () => {
  const wait = await contentWait({ ...CLICK_WAIT, settle: 'action' },
    { settleWindow: { minMs: 450 }, changes: [300], hidden: true });
  assert.equal(wait.endedAt, 500);
  assert.equal(wait.result.stable, true);
  assert.equal(wait.result.domChangeCount, 1);
  const enter = await contentWait({ maxWait: 2000, stableTime: 300, settle: 'action' },
    { settleWindow: { minMs: 450 }, changes: [400, 650], hidden: true });
  assert.equal(enter.endedAt, 950);
});

test('in a hidden tab a page that never goes quiet ends at maxWait, not after the safety timer', async () => {
  const changes = Array.from({ length: 30 }, (_, i) => 100 * (i + 1));
  const wait = await contentWait({ ...CLICK_WAIT, settle: 'action' }, { settleWindow: { minMs: 450 }, changes, hidden: true });
  assert.equal(wait.endedAt, 1000);
  assert.equal(wait.result.stable, false);
  assert.equal(wait.result.timedOut, true);
  assert.equal(wait.result.reason, 'timeout');
});

test('in a hidden tab the wait without a window keeps its own quiet times', async () => {
  const wait = await contentWait(CLICK_WAIT, { hidden: true });
  assert.equal(wait.endedAt, 300);
  assert.equal(wait.result.stable, true);
});

test('in a hidden tab the wait starts and ends on a fresh task; a visible one posts nothing', async () => {
  const hidden = await contentWait({ ...CLICK_WAIT, settle: 'action' }, { settleWindow: { minMs: 450 }, hidden: true });
  assert.equal(hidden.posts, 2);
  const visible = await contentWait({ ...CLICK_WAIT, settle: 'action' }, { settleWindow: { minMs: 450 } });
  assert.equal(visible.posts, 0);
});

// ---- a click and its change report --------------------------------------------------

// A click as it runs now: the harvest starts, the click dispatches at t = 0,
// its last wait runs in the window the service worker sent, and the harvest
// stops as soon as the click answers.
async function clickTimeline(changeAt) {
  const clock = fakeClock();
  const page = makePage(clock);
  const clickedAt = clock.now;
  page.run(`_fsbHarvestStartInPage(null, 'h', Date.now() + 750)`);
  page.context.FSB._mcpSettleWindow = { minMs: 450, consumed: false };
  if (changeAt !== null) clock.setTimeout(() => page.mutate(), changeAt);
  await runUntil(clock, page.run(`waitForPageStability({ maxWait: 1000, stableTime: 200, settle: 'action' })`));
  const answeredAt = clock.now - clickedAt;
  const stop = page.run(`_fsbHarvestStopInPage('h')`);
  return { answeredAt, seen: stop.mutation_count > 0 };
}

test('a click on a still page answers after its window, and its report waits no more', async () => {
  const timeline = await clickTimeline(null);
  assert.equal(timeline.answeredAt, 450);
  assert.equal(timeline.seen, false);
});

for (const [changeAt, seen] of [[150, true], [400, true], [600, false], [800, false]]) {
  test(`a page change ${changeAt} ms after a click ${seen ? 'is' : 'is not'} in its change report`, async () => {
    const timeline = await clickTimeline(changeAt);
    assert.equal(timeline.seen, seen, JSON.stringify(timeline));
  });
}

// ---- the report's own wait, inside the stop -----------------------------------------

// An action whose answer did not settle the page (press_key has no wait of
// its own, a navigation answers for a page that went away): the stop first
// waits for 300 ms of quiet, 450 ms at most, never past the deadline.
async function stopTimeline(changeAt, { deadlineIn = 500, token = 'h' } = {}) {
  const clock = fakeClock();
  const page = makePage(clock);
  const actedAt = clock.now;
  page.run(`_fsbHarvestStartInPage(null, 'h', Date.now() + 750)`);
  if (changeAt !== null) clock.setTimeout(() => page.mutate(), changeAt);
  const stop = await runUntil(clock,
    page.run(`_fsbHarvestStopInPage('${token}', { quietMs: 300, capMs: 450, deadline: Date.now() + ${deadlineIn} })`));
  return { stoppedAt: clock.now - actedAt, stop };
}

test('the stop waits for 300 ms of quiet first, as the separate wait did', async () => {
  const still = await stopTimeline(null);
  assert.equal(still.stoppedAt, 350);
  assert.equal(still.stop.mutation_count, 0);
  assert.equal(still.stop.settle_partial, undefined);
  const changed = await stopTimeline(150);
  assert.equal(changed.stoppedAt, 450);
  assert.equal(changed.stop.mutation_count, 1);
  assert.equal(changed.stop.settle_partial, undefined);
  const late = await stopTimeline(600);
  assert.equal(late.stop.mutation_count, 0);
});

test('the stop never waits past the deadline, and says when the deadline cut it', async () => {
  // The page ran the stop 100 ms after the service worker asked for it.
  const cut = await stopTimeline(200, { deadlineIn: 400 });
  assert.equal(cut.stoppedAt, 400);
  assert.equal(cut.stop.mutation_count, 1);
  assert.equal(cut.stop.settle_partial, true);
  const late = await stopTimeline(null, { deadlineIn: -1 });
  assert.equal(late.stoppedAt, 0);
  assert.equal(late.stop.ok, true);
  assert.equal(late.stop.settle_partial, true);
});

test('a stop in a document that replaced the harvested one waits, then reports the page', async () => {
  const replaced = await stopTimeline(null, { token: 'gone' });
  assert.equal(replaced.stoppedAt, 350);
  assert.equal(replaced.stop.mutations.length, 0);
  assert.equal(replaced.stop.afterState.title, 'Form');
});

test('a stop without settle answers at once', () => {
  const clock = fakeClock();
  const page = makePage(clock);
  page.run(`_fsbHarvestStartInPage(null, 'h', Date.now() + 750)`);
  page.mutate();
  const stop = page.run(`_fsbHarvestStopInPage('h')`);
  assert.equal(typeof stop.then, 'undefined');
  assert.equal(stop.ok, true);
  assert.equal(stop.mutation_count, 1);
});

// ---- the wrapper --------------------------------------------------------------------

function loadDispatcher() {
  global.chrome = {
    tabs: { get: async (id) => ({ id, url: 'https://example.com/' }) },
    scripting: { executeScript: async () => [{ result: null }] },
    storage: { local: { get: (_key, callback) => callback({}) }, onChanged: { addListener() {} } }
  };
  const modulePath = require.resolve('../extension/ws/mcp-tool-dispatcher.js');
  delete require.cache[modulePath];
  return require(modulePath);
}

const PAGE_URL = 'https://example.com/a';
const STARTED = { ok: true, beforeState: { url: PAGE_URL, title: 'A', inputValues: {} } };
const STOPPED = { ok: true, mutations: [], afterState: { url: PAGE_URL, title: 'A', inputValues: {} }, settle_ms: 5, mutation_count: 0 };
const plainPage = (name) => (name === '_fsbHarvestStartInPage' ? STARTED : STOPPED);

// One click through wrapWithChangeReport. page(name, args) answers each
// injection; the click answers `answer`; urls are the tab's URL at each read.
async function wrapClick({ answer, page = plainPage, urls = [PAGE_URL] }) {
  const dispatcher = loadDispatcher();
  dispatcher._setChangeReportsEnabledForTest(true);
  const calls = [];
  let reads = 0;
  global.chrome.tabs.get = async (id) => ({ id, url: urls[Math.min(reads++, urls.length - 1)] });
  global.chrome.scripting.executeScript = async (options) => {
    calls.push({ name: options.func.name, args: options.args });
    return [{ result: await page(options.func.name, options.args) }];
  };
  const settle = { window: null };
  let windowAtAction;
  const response = await dispatcher.wrapWithChangeReport({
    toolName: 'click', tabId: 4, params: { selector: '#go' }, settle,
    execute: async () => { windowAtAction = settle.window; return answer; }
  });
  return { response, calls, windowAtAction };
}

test('a content action that settled itself costs two injections and no second wait', async () => {
  const { response, calls, windowAtAction } = await wrapClick({ answer: { success: true, _fsbSettled: true } });
  assert.deepEqual(windowAtAction, { minMs: 450 });
  assert.deepEqual(calls.map((call) => call.name), ['_fsbHarvestStartInPage', '_fsbHarvestStopInPage']);
  assert.equal(calls[1].args.length, 1, 'a plain stop');
  assert.equal('_fsbSettled' in response, false);
  assert.ok(response.change_report);
  assert.equal(response.change_report.partial, undefined);
});

test('an action that did not settle itself gets the wait inside its stop', async () => {
  const answers = [
    { success: true },
    { success: true, hadEffect: true, navigationTriggered: true },
    { success: false, outcome: 'unknown', mayHaveExecuted: true, errorCode: 'PAGE_UNRESPONSIVE' },
    { success: false, outcome: 'failed', mayHaveExecuted: false, error: 'The action was not delivered' }
  ];
  for (const answer of answers) {
    const before = Date.now();
    const { response, calls } = await wrapClick({ answer });
    assert.deepEqual(calls.map((call) => call.name), ['_fsbHarvestStartInPage', '_fsbHarvestStopInPage'], JSON.stringify(answer));
    const settle = calls[1].args[1];
    assert.equal(settle.quietMs, 300);
    assert.equal(settle.capMs, 450);
    assert.ok(settle.deadline >= before + 500 && settle.deadline <= Date.now() + 500);
    assert.ok(response.change_report);
  }
});

test('a settle whose injection failed at once is followed by a plain stop', async () => {
  const page = (name, args) => (name === '_fsbHarvestStartInPage' ? STARTED : (args.length > 1 ? null : STOPPED));
  const { response, calls } = await wrapClick({ answer: { success: true }, page });
  assert.deepEqual(calls.map((call) => call.args.length), [3, 2, 1]);
  assert.equal(response.change_report.title_changed, false);
  assert.equal(response.change_report.partial, undefined);
});

test('a page too slow to settle in time marks the report partial', async () => {
  const page = (name) => (name === '_fsbHarvestStartInPage' ? STARTED : { ...STOPPED, settle_partial: true });
  const { response, calls } = await wrapClick({ answer: { success: true }, page });
  assert.equal(calls.length, 2);
  assert.equal(response.change_report.partial, true);
});

test('a page that never answers the stop keeps it no longer than the two old steps did', async () => {
  const page = (name) => (name === '_fsbHarvestStartInPage' ? STARTED : new Promise(() => {}));
  const before = Date.now();
  const { response, calls } = await wrapClick({ answer: { success: true }, page });
  const took = Date.now() - before;
  assert.ok(took >= 1200 && took < 2500, `took ${took} ms`);
  assert.equal(calls.length, 2, 'no second stop behind a hung one');
  assert.equal(response.change_report.partial, true);
});

test('no settle window when the harvest could not start', async () => {
  const page = (name) => (name === '_fsbHarvestStartInPage' ? null : STOPPED);
  const { response, windowAtAction } = await wrapClick({ answer: { success: true }, page });
  assert.equal(windowAtAction, null);
  assert.equal(response.change_report, undefined);
});

test('a settled action whose tab changed origin skips the stop', async () => {
  const { response, calls } = await wrapClick({
    answer: { success: true, _fsbSettled: true },
    urls: [PAGE_URL, 'https://other.example/b']
  });
  assert.deepEqual(calls.map((call) => call.name), ['_fsbHarvestStartInPage']);
  assert.equal(response.change_report.cross_origin, true);
  assert.equal('_fsbSettled' in response, false);
});

// ---- the content script's window ----------------------------------------------------

// content/messaging.js's handler for an action message, with a click tool
// the test supplies.
function contentHandler(click, { document = { activeElement: null } } = {}) {
  const source = between(MESSAGING, '  async function executeContentAction(', '\n  function fsbShouldReplaceFinalOverlay')
    + '\n' + between(MESSAGING, '  async function handleAsyncMessage(',
      '\n  // ============================================================================\n  // MAIN MESSAGE HANDLER');
  const noop = () => {};
  const FSB = {
    sessionId: null,
    tools: { click },
    viewportGlow: { show: noop, dismiss: noop, setState: noop, destroy: noop },
    actionGlowOverlay: { show: noop, hide: noop, destroy: noop },
    progressOverlay: { noteAction: noop },
    invalidateElementIndexes: noop,
    querySelectorWithShadow: () => null
  };
  const context = vm.createContext({
    FSB,
    logger: { logComm: noop, logActionExecution: noop, logTiming: noop, warn: noop, debug: noop, error: noop },
    document,
    CustomEvent,
    hiddenTabCode: () => null,
    frameNotFoundNote: () => null,
    setTimeout,
    clearTimeout
  });
  const handle = vm.runInContext(`${source}\nhandleAsyncMessage`, context);
  const send = (request) => new Promise((resolve) => { handle(request, resolve); });
  return { FSB, send };
}

const clickMessage = (extra) => ({ action: 'executeAction', tool: 'click', params: { selector: '#go' }, ...extra });

test('the content script opens a window only for an MCP action that brought one', async () => {
  let seen;
  const { FSB, send } = contentHandler(async () => { seen = FSB._mcpSettleWindow; return { success: true }; });
  await send(clickMessage({ source: 'mcp-manual', settleWindow: { minMs: 450 } }));
  assert.equal(seen.minMs, 450);
  assert.equal(FSB._mcpSettleWindow, null, 'closed once the action answered');
  for (const extra of [{ source: 'mcp-manual' }, { settleWindow: { minMs: 450 } }, { source: 'mcp-manual', settleWindow: {} }]) {
    await send(clickMessage(extra));
    assert.ok(!seen, JSON.stringify(extra));
  }
});

test("the answer says _fsbSettled only when the action's wait used the window", async () => {
  let consume = true;
  const { FSB, send } = contentHandler(async () => {
    if (consume) FSB._mcpSettleWindow.consumed = true;
    return { success: true, clicked: '#go' };
  });
  const used = await send(clickMessage({ source: 'mcp-manual', settleWindow: { minMs: 450 } }));
  assert.equal(used._fsbSettled, true);
  assert.equal(used.clicked, '#go');
  consume = false;
  const unused = await send(clickMessage({ source: 'mcp-manual', settleWindow: { minMs: 450 } }));
  assert.equal('_fsbSettled' in unused, false);
});

test('an action that arrives while another holds the window runs without one', async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const windows = [];
  const { FSB, send } = contentHandler(async (params) => {
    windows.push(FSB._mcpSettleWindow);
    if (params.first) await held;
    return { success: true };
  });
  const first = send({ ...clickMessage({ source: 'mcp-manual', settleWindow: { minMs: 450 } }), params: { selector: '#go', first: true } });
  await flush();
  const second = await send(clickMessage({ source: 'mcp-manual', settleWindow: { minMs: 450 } }));
  assert.equal(windows[1], windows[0], 'the second action found the first window, not one of its own');
  assert.equal('_fsbSettled' in second, false);
  release();
  await first;
  assert.equal(FSB._mcpSettleWindow, null);
});

// ---- controls that answer on their own state ----------------------------------------

// One tool from content/actions.js with the stubs it needs. Its waits are
// recorded, not run.
function loadTool(name, endMarker, element, fsb = {}) {
  const body = between(ACTIONS, `  ${name}: async (params) => {`, endMarker);
  const waits = [];
  const noop = () => {};
  const context = vm.createContext({
    FSB: {
      querySelectorWithShadow: () => element,
      smartEnsureReady: async () => ({ ready: true, scrolled: false }),
      ...fsb
    },
    Event: class Event { constructor(type) { this.type = type; } },
    captureActionState: () => ({}),
    verifyActionEffect: () => ({ verified: true, reason: 'changed', changes: {} }),
    checkBinaryState: () => ({ shouldAct: true }),
    actionRecorder: { record: noop },
    captureElementDetails: () => ({}),
    generateDiagnostic: () => null,
    buildFailureReport: (_action, _selector, _element, error) => ({ success: false, error }),
    refetchAfterScroll: () => ({ element: null }),
    waitForPageStability: async (options) => { waits.push(options.settle); return { stable: true }; }
  });
  return { tool: vm.runInContext(`({${body}})`, context)[name], waits };
}

// A select with Small (s) and Medium (m); revert puts it back on Small when
// it changes, as a page that refuses the choice would.
function fakeSelect({ revert = false } = {}) {
  const select = { tagName: 'SELECT', selectedIndex: 0 };
  select.options = [['s', 'Small'], ['m', 'Medium']].map(([value, text], index) => ({
    value, text, set selected(on) { if (on) select.selectedIndex = index; }
  }));
  Object.defineProperty(select, 'value', {
    get() { return select.options[select.selectedIndex].value; },
    set(value) { select.selectedIndex = select.options.findIndex((option) => option.value === value); }
  });
  select.dispatchEvent = () => { if (revert) select.selectedIndex = 0; };
  return select;
}

const SELECT_END = '  // Check/uncheck checkbox or radio with verification';

test('select_option answers on the option it shows, and waits out the window when the page changed it', async () => {
  for (const params of [{ value: 'm' }, { index: 1 }, { text: 'Medium' }]) {
    const { tool, waits } = loadTool('selectOption', SELECT_END, fakeSelect());
    assert.equal((await tool({ selector: '#size', ...params })).success, true);
    assert.deepEqual(waits, ['confirmed'], JSON.stringify(params));
  }
  const { tool, waits } = loadTool('selectOption', SELECT_END, fakeSelect({ revert: true }));
  await tool({ selector: '#size', value: 'm' });
  assert.deepEqual(waits, ['action']);
});

test('check_box answers on the state it set, and waits out the window when the page changed it', async () => {
  const box = ({ revert = false } = {}) => {
    const element = { type: 'checkbox', checked: false };
    element.dispatchEvent = () => { if (revert) element.checked = false; };
    return element;
  };
  for (const params of [{ checked: true }, {}]) {
    const { tool, waits } = loadTool('toggleCheckbox', '  refresh: () => {', box());
    assert.equal((await tool({ selector: '#agree', ...params })).success, true);
    assert.deepEqual(waits, ['confirmed'], JSON.stringify(params));
  }
  const { tool, waits } = loadTool('toggleCheckbox', '  refresh: () => {', box({ revert: true }));
  await tool({ selector: '#agree', checked: true });
  assert.deepEqual(waits, ['action']);
});

test('clear_input waits on its emptied field only for an MCP action', async () => {
  const field = ({ refill = false } = {}) => {
    const element = { tagName: 'INPUT', value: 'abc' };
    element.dispatchEvent = () => { if (refill) element.value = 'abc'; };
    return element;
  };
  const END = '  // Multi-tab management tools';
  const open = { _mcpSettleWindow: { minMs: 450, consumed: false } };
  let loaded = loadTool('clearInput', END, field(), open);
  assert.equal((await loaded.tool({ selector: '#q' })).success, true);
  assert.deepEqual(loaded.waits, ['confirmed']);
  loaded = loadTool('clearInput', END, field({ refill: true }), open);
  await loaded.tool({ selector: '#q' });
  assert.deepEqual(loaded.waits, ['action']);
  loaded = loadTool('clearInput', END, field());
  await loaded.tool({ selector: '#q' });
  assert.deepEqual(loaded.waits, [], 'no wait without a window, as before');
});

test('type_text answers on its text only in a plain field that opens nothing', () => {
  const holds = vm.runInNewContext(`${between(ACTIONS, '  function typedTextHolds(',
    '\n  function selectEditableInsertion(')}\ntypedTextHolds`);
  const field = (tagName, attrs = {}, type = 'text') => ({
    tagName, type,
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
    hasAttribute: (name) => name in attrs
  });
  const typed = (element, params = {}, text = 'Ada') => holds(element, params, text, 'Ada');
  assert.equal(typed(field('INPUT')), true);
  assert.equal(typed(field('TEXTAREA', {}, 'textarea')), true);
  assert.equal(typed(field('INPUT', { 'aria-autocomplete': 'none', 'aria-haspopup': 'false' })), true);
  assert.equal(typed(field('INPUT'), { pressEnter: true }), false, 'Enter may submit');
  assert.equal(typed(field('INPUT'), {}, 'Ad'), false, 'the text does not hold');
  assert.equal(typed(field('DIV', { contenteditable: 'true' })), false);
  for (const attrs of [{ role: 'combobox' }, { list: 'cities' }, { 'aria-autocomplete': 'list' }, { 'aria-haspopup': 'listbox' }]) {
    assert.equal(typed(field('INPUT', attrs)), false, JSON.stringify(attrs));
  }
  assert.equal(typed(field('INPUT', {}, 'search')), false, 'a search box');
  const typeTool = between(ACTIONS, '  type: async (params) => {', '  pressEnter: async (params) => {');
  assert.match(typeTool, /typedTextHolds\(element, params, finalCheck, expectedValue\)/);
});

// ---- stage timer --------------------------------------------------------------------

test('the stage timer keeps names and milliseconds only, for the last 200 entries', () => {
  loadDispatcher();
  const timings = globalThis.fsbMcpStageTimings;
  timings.clear();
  timings.record('action', 'click', { execute: 12.34, settle: 'slow', url: 'https://example.com/' },
    { partial: false, selector: '#secret', count: 3 });
  const [entry] = timings.recent(1);
  assert.deepEqual(entry.stages, { execute: 12.3 });
  assert.equal(entry.partial, false);
  assert.equal(entry.count, 3);
  assert.equal('selector' in entry, false);
  for (let i = 0; i < 250; i++) timings.record('send', 'x'.repeat(100), { total: i });
  assert.equal(timings.recent(1000).length, 200);
  assert.equal(timings.recent(1)[0].name.length, 64);
  const summary = timings.summary()[`send:${'x'.repeat(64)}`].total;
  assert.equal(summary.n, 200);
  assert.equal(summary.max, 249);
  assert.equal(summary.median, 150);
  timings.clear();
});

test('a change-reported action records its stages', async () => {
  // wrapClick loads the dispatcher afresh, with an empty timer.
  const { response } = await wrapClick({ answer: { success: true, _fsbSettled: true } });
  assert.ok(response.change_report);
  const [entry] = globalThis.fsbMcpStageTimings.recent(1);
  assert.equal(entry.kind, 'action');
  assert.equal(entry.name, 'click');
  assert.equal(entry.settled, true);
  for (const stage of ['tabUrl', 'harvestStart', 'execute', 'settle', 'stop', 'report', 'total']) {
    assert.equal(typeof entry.stages[stage], 'number', stage);
  }
});

// Safari: the dialog guard in the page (background.js fsbDialogGuardInPage)
// reports each dialog it answered as an fsb-dialog-answered event, and the
// action's answer says which opened while it ran. An accept the agent asked
// for arrives as the action's dialogPolicy and arms the guard first.
test('an action answer reports the dialogs the page guard answered while it ran', async () => {
  const page = new EventTarget();
  page.activeElement = null;
  const arms = [];
  page.addEventListener('fsb-dialog-arm', (event) => arms.push(JSON.parse(event.detail)));
  const opened = (dialog) => page.dispatchEvent(new CustomEvent('fsb-dialog-answered', { detail: JSON.stringify(dialog) }));
  let during = [];
  const { send } = contentHandler(async () => {
    during.forEach(opened);
    return { success: true, clicked: '#go', note: 'Clicked.' };
  }, { document: page });

  during = [{ type: 'alert', message: 'Saved.', answer: 'closed' }];
  opened({ type: 'confirm', message: 'Before the action', answer: 'dismissed' });
  const alerted = await send(clickMessage({ source: 'mcp-manual' }));
  assert.deepEqual(JSON.parse(JSON.stringify(alerted.dialogs)), [{ type: 'alert', message: 'Saved.', answer: 'closed' }],
    'only dialogs that opened during the action');
  assert.equal(alerted.note, 'Clicked. A JavaScript alert ("Saved.") opened and was closed.');

  during = [
    { type: 'confirm', message: 'Delete?', answer: 'dismissed' },
    { type: 'prompt', message: 'Name?', defaultPrompt: 'Guest', answer: 'dismissed' }
  ];
  const cancelled = await send(clickMessage({ source: 'mcp-manual' }));
  assert.equal(cancelled.dialogs.length, 2);
  assert.equal(cancelled.dialogs[1].defaultPrompt, 'Guest');
  assert.match(cancelled.note, /confirm dialog \("Delete\?"\) opened and was answered with Cancel/);
  assert.match(cancelled.note, /To accept it instead, call press_key Enter, then repeat this action\./);
  assert.match(cancelled.note, /set the reply with insert_text if one is needed, then call press_key Enter/);
  assert.deepEqual(arms, [], 'nothing armed without a dialogPolicy');

  during = [{ type: 'confirm', message: 'Delete?', answer: 'accepted' }];
  const accepted = await send(clickMessage({ source: 'mcp-manual', dialogPolicy: { accept: true, promptText: 'Ada' } }));
  assert.deepEqual(arms, [{ ttlMs: 60000, promptText: 'Ada' }]);
  assert.match(accepted.note, /opened and was accepted, as asked\./);

  // In a tab of the user's own runs the user answers (by: 'user'). The model
  // is told what they pressed, and gets no advice to answer it itself.
  during = [
    { type: 'alert', message: 'Saved.', answer: 'closed', by: 'user' },
    { type: 'confirm', message: 'Delete?', answer: 'dismissed', by: 'user' },
    { type: 'prompt', message: 'Name?', defaultPrompt: 'Guest', answer: 'accepted', by: 'user' }
  ];
  const asked = await send(clickMessage({ source: 'mcp-manual' }));
  assert.equal(asked.note, 'Clicked. A JavaScript alert ("Saved.") opened, and the user closed it. '
    + 'A JavaScript confirm dialog ("Delete?") opened, and the user pressed Cancel. '
    + 'A JavaScript prompt ("Name?") opened, and the user pressed OK. What they typed is not shown to you.');
  assert.ok(asked.dialogs.length === 3 && asked.dialogs.every((dialog) => dialog.by === 'user'));

  during = [];
  const quiet = await send(clickMessage({ source: 'mcp-manual', dialogPolicy: { accept: false } }));
  assert.equal('dialogs' in quiet, false);
  assert.equal(quiet.note, 'Clicked.');
  assert.equal(arms.length, 1, 'only an accept arms the guard');
});

// A click whose button only calls confirm() changes nothing FSB can see, so
// it answered "outcome unknown" on device (1000000.2) and the dialog never
// reached the agent. The dialog is the click's effect: it answers as a
// success with the dialog. A failure that never dispatched keeps its error,
// with the dialogs listed for utils/dialog-watch.js.
test('a dialog confirms an action that could not confirm its effect otherwise', async () => {
  const page = new EventTarget();
  page.activeElement = null;
  const opened = (dialog) => page.dispatchEvent(new CustomEvent('fsb-dialog-answered', { detail: JSON.stringify(dialog) }));
  let answer;
  let dialog = { type: 'confirm', message: 'E2E confirm: proceed?', answer: 'dismissed' };
  const { send } = contentHandler(async () => {
    if (dialog) opened(dialog);
    return answer;
  }, { document: page });

  answer = {
    success: false, outcome: 'unknown', mayHaveExecuted: true, hadEffect: false, clicked: '#btn-confirm',
    error: 'Click was dispatched but its effect could not be confirmed. Inspect the page before retrying.'
  };
  const confirmed = await send(clickMessage({ source: 'mcp-manual' }));
  assert.equal(confirmed.success, true);
  assert.equal(confirmed.hadEffect, true);
  for (const key of ['error', 'outcome', 'mayHaveExecuted']) assert.equal(key in confirmed, false, key);
  assert.equal(confirmed.clicked, '#btn-confirm');
  assert.equal(confirmed.dialogs[0].answer, 'dismissed');
  assert.match(confirmed.note, /answered with Cancel/);

  answer = { success: false, error: 'Element not found: #missing' };
  const missing = await send(clickMessage({ source: 'mcp-manual' }));
  assert.equal(missing.success, false, 'a click that never ran is still a failure');
  assert.equal(missing.error, 'Element not found: #missing');
  assert.equal(missing.dialogs.length, 1, 'with the dialog listed');

  dialog = null;
  answer = { success: false, outcome: 'unknown', mayHaveExecuted: true, error: 'Click was dispatched but its effect could not be confirmed.' };
  const unknown = await send(clickMessage({ source: 'mcp-manual' }));
  assert.equal(unknown.success, false, 'without a dialog the outcome stays unknown');
  assert.equal(unknown.outcome, 'unknown');
  assert.equal('dialogs' in unknown, false);
});
