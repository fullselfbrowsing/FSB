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
const UTILS = fs.readFileSync(path.join(ROOT, 'extension/content/utils.js'), 'utf8');
const LIFECYCLE = fs.readFileSync(path.join(ROOT, 'extension/content/lifecycle.js'), 'utf8');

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
    },
    // The records a test gives, as every observer sees them.
    notify(records) {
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

// One click through wrapWithChangeReport with the fixed window, as it is
// with adaptive waits off. page(name, args) answers each injection; the click
// answers `answer`; urls are the tab's URL at each read.
async function wrapClick({ answer, page = plainPage, urls = [PAGE_URL] }) {
  const dispatcher = loadDispatcher();
  dispatcher._setChangeReportsEnabledForTest(true);
  dispatcher._setFastWaitsForTest(false);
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
    highlightManager: { hide: noop },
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

test('the answer says _fsbUnloading when the page began to leave while the action ran', async () => {
  let leaves = true;
  const { FSB, send } = contentHandler(async () => {
    if (leaves) FSB._unloadStartedAt = Date.now();
    return { success: true, clicked: '#go' };
  });
  assert.equal((await send(clickMessage({ source: 'mcp-manual' })))._fsbUnloading, true);
  // The autopilot reads the answer itself, so it gets no mark.
  assert.equal('_fsbUnloading' in await send(clickMessage()), false);
  // A page that stayed (its link was a download) still holds the time it
  // began to leave: that says nothing about a later action.
  leaves = false;
  FSB._unloadStartedAt = Date.now() - 50;
  assert.equal('_fsbUnloading' in await send(clickMessage({ source: 'mcp-manual' })), false);
  FSB._unloadStartedAt = undefined;
  assert.equal('_fsbUnloading' in await send(clickMessage({ source: 'mcp-manual' })), false);
});

test('the answer also says when the page asked "Leave site?" first', async () => {
  let asks = true;
  const { FSB, send } = contentHandler(async () => {
    FSB._unloadStartedAt = Date.now();
    return { success: true, clicked: '#go' };
  });
  FSB.askedToLeave = () => asks;
  const asked = await send(clickMessage({ source: 'mcp-manual' }));
  assert.equal(asked._fsbUnloading, true);
  assert.equal(asked._fsbAskedToLeave, true);
  assert.equal('_fsbAskedToLeave' in await send(clickMessage()), false, 'no mark for the autopilot');
  asks = false;
  assert.equal('_fsbAskedToLeave' in await send(clickMessage({ source: 'mcp-manual' })), false);
});

// ---- controls that answer on their own state ----------------------------------------

// One tool from content/actions.js with the stubs it needs. Its waits are
// recorded, not run.
function loadTool(name, endMarker, element, fsb = {}, stubs = {}) {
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
    waitForPageStability: async (options) => { waits.push(options.settle); return { stable: true }; },
    ...stubs
  });
  // What the tools share above their own definitions.
  const shared = between(ACTIONS, 'const SELECT_OPTIONS_LISTED = ', '// Tool functions for browser automation');
  return { tool: vm.runInContext(`${shared}\n({${body}})`, context)[name], waits };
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
const ENTER_END = '  // Move mouse to coordinates (simulated)';

test('select_option answers on the option it shows, and waits out the window when the page changed it', async () => {
  for (const params of [{ value: 'm' }, { index: 1 }, { text: 'Medium' }]) {
    const { tool, waits } = loadTool('selectOption', SELECT_END, fakeSelect());
    assert.equal((await tool({ selector: '#size', ...params })).success, true);
    assert.deepEqual(waits, ['confirmed'], JSON.stringify(params));
  }
  const { tool, waits } = loadTool('selectOption', SELECT_END, fakeSelect({ revert: true }));
  const refused = await tool({ selector: '#size', value: 'm' });
  assert.deepEqual(waits, ['action']);
  // The change was fired, so the page may have acted on it before it went back.
  assert.equal(refused.success, false);
  assert.equal(refused.outcome, 'unknown');
  assert.equal(refused.mayHaveExecuted, true);
  assert.equal(refused.error, '"Medium" was selected, but the page changed the dropdown: it now shows "Small".');
});

test('select_option on a menu that opens a page and goes back to its first entry is a success', async () => {
  const { tool } = loadTool('selectOption', SELECT_END, fakeSelect({ revert: true }), {},
    { verifyActionEffect: () => ({ verified: false, reason: 'no', changes: { navigationStarted: true } }) });
  assert.equal((await tool({ selector: '#size', value: 'm' })).success, true);
});

test('select_option on a dropdown the page draws anew goes by the one that is there now', async () => {
  const run = async (shownIndex) => {
    const old = fakeSelect();
    const fresh = fakeSelect();
    fresh.selectedIndex = shownIndex;
    let current = old;
    old.dispatchEvent = () => { old.isConnected = false; current = fresh; };
    const { tool } = loadTool('selectOption', SELECT_END, null, { querySelectorWithShadow: () => current });
    return tool({ selector: '#size', value: 'Medium' });
  };
  assert.equal((await run(1)).success, true);
  const lost = await run(0);
  assert.equal(lost.success, false);
  assert.match(lost.error, /it now shows "Small"/);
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

// ---- adaptive waits (chrome.storage.local.fsbMcpFastWaits) --------------------------
//
// On by default. With them, and with a watch on the tab's requests
// (utils/net-quiet.js), an action answers once its effect shows and the page
// has been quiet for 120 ms. An action that sees no effect keeps looking for
// the window it waits without them (450 ms), so it reports "no effect" no
// sooner than before; a request it started is waited for by the service
// worker, within the same window.

const ADAPTIVE = { minMs: 120, quietMs: 120, fullMs: 450 };

test('in an adaptive window an action waits 120 ms of quiet, and marks when its wait began', async () => {
  const still = await contentWait({ ...CLICK_WAIT, settle: 'action' }, { settleWindow: ADAPTIVE });
  assert.equal(still.endedAt, 120);
  assert.equal(still.consumed, true);
  const changed = await contentWait({ ...CLICK_WAIT, settle: 'action' }, { settleWindow: ADAPTIVE, changes: [60] });
  assert.equal(changed.endedAt, 180);
  const enter = await contentWait({ maxWait: 2000, stableTime: 300, settle: 'action' }, { settleWindow: ADAPTIVE });
  assert.equal(enter.endedAt, 120, "the window's quiet time, not the action's longer one");
  const confirmed = await contentWait({ ...CLICK_WAIT, settle: 'confirmed' }, { settleWindow: ADAPTIVE });
  assert.equal(confirmed.endedAt, 100);
});

// The click tool's last wait and its judgement, as content/actions.js has
// them. The page changes at `effectAt` (null for never), which the click then
// sees as its effect; `noise` are changes it does not count as one.
const CLICK_JUDGEMENT = between(ACTIONS, '      // VERIFY-04: Wait for page stability',
  '      // CRITICAL FIX: Return success=false when click has no effect');

async function clickJudgement(effectAt, settleWindow, { noise = [] } = {}) {
  const clock = fakeClock();
  const page = makePage(clock);
  const from = clock.now;
  let changed = false;
  let judged = 0;
  Object.assign(page.context, {
    element: { tagName: 'BUTTON', type: 'button', closest: () => null, getAttribute: () => null, classList: { contains: () => false } },
    preState: {},
    captureActionState: () => ({ changed }),
    verifyActionEffect: (_pre, post) => { judged++; return { verified: post.changed, changes: {} }; }
  });
  page.context.FSB.isCanvasBasedEditor = () => false;
  if (settleWindow) page.context.FSB._mcpSettleWindow = { ...settleWindow, consumed: false };
  if (effectAt !== null) clock.setTimeout(() => { changed = true; page.mutate(); }, effectAt);
  for (const at of noise) clock.setTimeout(() => page.mutate(), at);
  const hadEffect = await runUntil(clock, page.run(`(async () => {\n${CLICK_JUDGEMENT}\nreturn !!hadEffect; })()`));
  return { answeredAt: clock.now - from, hadEffect, judged };
}

test('with adaptive waits a click whose effect shows at once answers after 120 ms of quiet', async () => {
  const click = await clickJudgement(10, ADAPTIVE);
  assert.deepEqual(click, { answeredAt: 130, hadEffect: true, judged: 1 });
});

test('with adaptive waits a click whose effect comes later is judged again once the page changed', async () => {
  const click = await clickJudgement(300, ADAPTIVE);
  assert.deepEqual(click, { answeredAt: 420, hadEffect: true, judged: 2 });
});

test('with adaptive waits a click with no effect says so only after the whole window, as before', async () => {
  const still = await clickJudgement(null, ADAPTIVE);
  assert.deepEqual(still, { answeredAt: 450, hadEffect: false, judged: 2 });
  const late = await clickJudgement(600, ADAPTIVE);
  assert.deepEqual(late, { answeredAt: 450, hadEffect: false, judged: 2 });
  assert.deepEqual(await clickJudgement(null, { minMs: 450 }), { answeredAt: 450, hadEffect: false, judged: 1 },
    'the fixed window: the same moment, judged once');
});

test('with adaptive waits a change that is not the effect leads to another look, not to an answer', async () => {
  // Something else on the page moves at 200 ms; the click's effect lands at 380 ms.
  const click = await clickJudgement(380, ADAPTIVE, { noise: [200] });
  assert.deepEqual(click, { answeredAt: 500, hadEffect: true, judged: 3 });
  const never = await clickJudgement(null, ADAPTIVE, { noise: [200] });
  assert.deepEqual(never, { answeredAt: 450, hadEffect: false, judged: 3 });
});

test('with adaptive waits a page that never goes quiet ends the click a second after it, as before', async () => {
  const noise = Array.from({ length: 30 }, (_, i) => 100 * (i + 1));
  const adaptive = await clickJudgement(null, ADAPTIVE, { noise });
  assert.equal(adaptive.answeredAt, 1000);
  assert.equal(adaptive.hadEffect, false);
  assert.equal((await clickJudgement(null, { minMs: 450 }, { noise })).answeredAt, 1000);
});

test('without adaptive waits a click is judged once, when it was', async () => {
  assert.deepEqual(await clickJudgement(300, { minMs: 450 }), { answeredAt: 500, hadEffect: true, judged: 1 });
  assert.deepEqual(await clickJudgement(null, null), { answeredAt: 300, hadEffect: false, judged: 1 },
    'no window at all (the autopilot): no second look');
});

// ---- a page that leaves, and FSB's own nodes ----------------------------------------
//
// As a page begins to leave, content/visual-feedback.js takes FSB's overlays
// off it. The click counts the page's elements before and after, and read
// those three nodes going as its effect: it answered "No observable changes"
// from the old page while the new one was still on its way.

const VERIFICATION = between(ACTIONS, '// ACTION VERIFICATION UTILITIES', '/**\n * 8-point diagnostic check');
const OWN_NODES = between(UTILS, '  const FSB_HOST_IDS = new Set([', "  /**\n   * Return an element's shadow root");
const LEAVING = between(LIFECYCLE, '  if (!inFrame) {\n    window.addEventListener(\'beforeunload\'',
  '  window.addEventListener(\'pagehide\'');

// The page's side of leaving, as content/lifecycle.js listens for it.
function leavingListeners(FSB, { inFrame = false, now = () => Date.now() } = {}) {
  const listeners = {};
  vm.runInNewContext(LEAVING, {
    FSB, inFrame, Date: { now }, backgroundPort: null, reconnectAttempts: 0, establishBackgroundConnection() {},
    logger: { info() {} },
    window: { FSB, location: { href: '' }, addEventListener(name, listener) { listeners[name] = listener; } }
  });
  return listeners;
}

// One click on a link, judged by the real code on a page of 36 elements with
// FSB's three overlays on it. At `goesAt` the overlays leave; with `unloads`
// the page begins to leave at that moment too.
async function clickOnLink({ goesAt = 5, unloads = true, asks = null, settleWindow = ADAPTIVE, pageNodesGo = 0, leftBefore = 0, movesTo = null } = {}) {
  const clock = fakeClock();
  const page = makePage(clock);
  const from = clock.now;
  let own = 3;
  let others = 36;
  const link = {
    tagName: 'A', type: '', isConnected: true, className: '', innerText: 'Next', classList: { contains: () => false },
    closest: () => link, getAttribute: () => null, hasAttribute: () => false, querySelector: () => null, getRootNode: () => page.context.document,
    getBoundingClientRect: () => ({ height: 10 })
  };
  page.context.document.querySelectorAll = (selector) => ({
    length: selector === '*' ? others + own : (selector.startsWith('[data-fsb-overlay], [data-fsb-overlay] *, ') ? own : 0)
  });
  Object.assign(page.context.FSB, { isCanvasBasedEditor: () => false, getClassName: () => '', _mcpSettleWindow: { ...settleWindow, consumed: false }, _unloadStartedAt: leftBefore });
  const listeners = leavingListeners(page.context.FSB, { now: () => clock.now });
  page.context.element = link;
  page.run(`${OWN_NODES}\nFSB.countFsbNodes = countFsbNodes;\n${VERIFICATION}\nglobalThis.preState = captureActionState(element, 'click');`);
  clock.setTimeout(() => {
    if (unloads) listeners.beforeunload(asks || { defaultPrevented: false, returnValue: '' });
    if (movesTo) page.context.window.location.href = movesTo;
    own = 0;
    others -= pageNodesGo;
  }, goesAt);
  const click = await runUntil(clock, page.run(`(async () => {\n${CLICK_JUDGEMENT}\nreturn { hadEffect: !!hadEffect, verification }; })()`));
  return { answeredAt: clock.now - from, hadEffect: click.hadEffect, ...click.verification };
}

test('a click whose page begins to leave says the navigation started, not that elements went', async () => {
  for (const [settleWindow, answeredAt] of [[ADAPTIVE, 120], [{ minMs: 450 }, 450]]) {
    const click = await clickOnLink({ settleWindow });
    assert.equal(click.answeredAt, answeredAt);
    assert.equal(click.hadEffect, true);
    assert.equal(click.changes.navigationStarted, true);
    assert.equal(click.changes.elementCountChanged, false);
    assert.equal(click.whatChanged, 'Navigation started');
    assert.equal(click.reason, 'Action verified: navigationStarted');
  }
  // A page that notes its state in its own URL as it goes is leaving all the same.
  const moved = await clickOnLink({ movesTo: 'https://example.com/form?left=1' });
  assert.equal(moved.changes.urlChanged, true);
  assert.equal(moved.whatChanged, 'Navigation started');
});

test('a click whose page asks "Leave site?" is not confirmed by its leaving', async () => {
  for (const asks of [{ defaultPrevented: true, returnValue: '' }, { defaultPrevented: false, returnValue: 'Unsaved changes' }]) {
    const click = await clickOnLink({ asks });
    assert.equal(click.hadEffect, false, 'the answer may have been to stay');
    assert.equal(click.changes.navigationStarted, false);
    assert.equal(click.changes.askedToLeave, true);
    assert.match(click.whatChanged, /asked "Leave site\?"/);
    // What else the click did still counts.
    assert.equal((await clickOnLink({ asks, pageNodesGo: 3 })).hadEffect, true);
  }
  assert.equal('askedToLeave' in (await clickOnLink()).changes, false);
});

test('an Enter whose form was sent, on a page that asks "Leave site?", is not confirmed', async () => {
  const field = { tagName: 'INPUT', value: 'shoes', isConnected: true, focus() {}, closest: () => ({}) };
  const enter = async (askedToLeave) => {
    let submit = null;
    return loadTool('pressEnter', ENTER_END, field, {}, {
      sendEnterKey: async () => { submit(); return {}; }, fsbAwaitLateEffect: async () => false, diagnoseElementFailure: () => null,
      document: { addEventListener: (name, listener) => { submit = listener; }, removeEventListener() {} },
      window: { location: { href: 'https://example.com/form' } },
      verifyActionEffect: () => ({ verified: false, reason: 'no', changes: { navigationStarted: false, ...(askedToLeave ? { askedToLeave } : {}) } })
    }).tool({ selector: '#q' });
  };
  assert.equal((await enter(false)).success, true, 'the submit is the sign');
  const asked = await enter(true);
  assert.equal(asked.success, false);
  assert.equal(asked.outcome, 'unknown');
  assert.equal(asked.mayHaveExecuted, true, 'so the service worker still looks for the new page');
});

test('an Enter in a form that opens a page without a submit is confirmed', async () => {
  const field = { tagName: 'INPUT', value: 'shoes', isConnected: true, focus() {}, closest: () => ({}) };
  const enter = async (navigationStarted) => loadTool('pressEnter', ENTER_END, field, {}, {
    sendEnterKey: async () => ({}), fsbAwaitLateEffect: async () => false, diagnoseElementFailure: () => null,
    document: { addEventListener() {}, removeEventListener() {} }, window: { location: { href: 'https://example.com/form' } },
    verifyActionEffect: () => ({ verified: true, reason: 'yes', changes: { navigationStarted, focusChanged: true } })
  }).tool({ selector: '#q' });
  assert.equal((await enter(true)).success, true);
  const unsure = await enter(false);
  assert.equal(unsure.success, false, 'focus moving is no sign of it');
  assert.equal(unsure.outcome, 'unknown');
});

test("FSB's overlays leaving the page is no effect of a click; the page's own nodes are", async () => {
  const still = await clickOnLink({ unloads: false });
  assert.equal(still.hadEffect, false);
  assert.equal(still.changes.elementCountChanged, false);
  assert.equal(still.changes.navigationStarted, false);
  assert.equal(still.answeredAt, 450, 'it looked for the whole window');
  assert.equal((await clickOnLink({ unloads: false, pageNodesGo: 3 })).changes.elementCountChanged, true);
  // Nor is a page that began to leave before the click, and stayed (its link was a download).
  assert.equal((await clickOnLink({ unloads: false, leftBefore: 900000 })).changes.navigationStarted, false);
});

test('the time a page began to leave is kept for the main frame, until the page returns', () => {
  const FSB = {};
  const listeners = leavingListeners(FSB, { now: () => 1234 });
  listeners.beforeunload();
  assert.equal(FSB._unloadStartedAt, 1234);
  listeners.pageshow({ persisted: false });
  assert.equal(FSB._unloadStartedAt, 1234, 'the first show of a page is no return');
  listeners.pageshow({ persisted: true });
  assert.equal(FSB._unloadStartedAt, 0);
  assert.equal('beforeunload' in leavingListeners({}, { inFrame: true }), false, 'a frame that goes is not the tab leaving');

  // Whether the page asked is read once all of its listeners have run.
  const event = { defaultPrevented: false, returnValue: '' };
  assert.equal(FSB.askedToLeave(), false, 'an event without a sign of it');
  listeners.beforeunload(event);
  assert.equal(FSB.askedToLeave(), false);
  event.defaultPrevented = true;
  assert.equal(FSB.askedToLeave(), true);
  listeners.pageshow({ persisted: true });
  assert.equal(FSB.askedToLeave(), false);
});

test("the change report leaves FSB's own nodes out, and keeps the page's", () => {
  const page = makePage(fakeClock());
  const node = (tagName, { id = '', own = false, inside = null } = {}) => ({
    nodeType: 1, tagName, id, className: '', textContent: '', offsetWidth: 10, parentElement: inside,
    getAttribute: (name) => (name === 'id' ? id || null : null),
    closest(selector) {
      assert.ok(selector.startsWith('[data-fsb-overlay], #fsb-progress-host'), selector);
      return own ? this : (inside ? inside.closest(selector) : null);
    }
  });
  const html = node('HTML');
  const glow = node('DIV', { id: 'fsb-action-glow-host', own: true });
  const inGlow = node('SPAN', { inside: glow });
  const row = node('LI', { id: 'row' });
  const record = (type, target, added = [], removed = [], attributeName = null) =>
    ({ type, target, addedNodes: added, removedNodes: removed, attributeName, oldValue: null });
  page.run(`${OWN_NODES}\nwindow.FSB = { isFsbNode };`);
  assert.equal(page.run("_fsbHarvestStartInPage(null, 'own', Infinity, true)").ok, true);
  page.notify([
    record('childList', html, [glow]),
    record('attributes', glow, [], [], 'style'),
    record('attributes', inGlow, [], [], 'class'),
    record('characterData', { nodeType: 3, parentElement: inGlow }),
    record('childList', html, [], [glow]),
    record('childList', html, [row]),
    record('childList', html, [row, glow], [glow]),
    record('attributes', row, [], [], 'class'),
    record('childList', row, [{ nodeType: 3, parentElement: row, textContent: 'text' }])
  ]);
  const stop = page.run("_fsbHarvestStopInPage('own')");
  assert.equal(stop.mutation_count, 4);
  const names = (nodes) => Array.from(nodes, (entry) => entry._selector);
  assert.deepEqual(Array.from(stop.mutations, (entry) => [entry.type, names(entry.addedNodes), names(entry.removedNodes)]), [
    ['childList', ['#row'], []],
    ['childList', ['#row'], []],
    ['attributes', [], []],
    ['childList', [undefined], []]
  ]);
});

test('the content script keeps the adaptive fields of a window within bounds', async () => {
  let seen;
  const { FSB, send } = contentHandler(async () => { seen = { ...FSB._mcpSettleWindow }; return { success: true }; });
  await send(clickMessage({ source: 'mcp-manual', settleWindow: ADAPTIVE }));
  assert.deepEqual(seen, { minMs: 120, quietMs: 120, fullMs: 450, consumed: false });
  await send(clickMessage({ source: 'mcp-manual', settleWindow: { minMs: 120, quietMs: 1, fullMs: 60000 } }));
  assert.deepEqual(seen, { minMs: 120, quietMs: 50, fullMs: 2000, consumed: false });
  await send(clickMessage({ source: 'mcp-manual', settleWindow: { minMs: 450, quietMs: 'soon', fullMs: null } }));
  assert.deepEqual(seen, { minMs: 450, consumed: false }, 'a fixed window stays as it was');
});

test('the answer says how much of an adaptive window the action used, and nothing for a fixed one', async () => {
  const { FSB, send } = contentHandler(async () => {
    FSB._mcpSettleWindow.consumed = true;
    FSB._mcpSettleWindow.startedAt = Date.now() - 200;
    return { success: true };
  });
  const adaptive = await send(clickMessage({ source: 'mcp-manual', settleWindow: ADAPTIVE }));
  assert.equal(adaptive._fsbSettled, true);
  assert.ok(adaptive._fsbSettledMs >= 200 && adaptive._fsbSettledMs < 400, String(adaptive._fsbSettledMs));
  const fixed = await send(clickMessage({ source: 'mcp-manual', settleWindow: { minMs: 450 } }));
  assert.equal(fixed._fsbSettled, true);
  assert.equal('_fsbSettledMs' in fixed, false);
});

// A watch as utils/net-quiet.js hands one out. `idle` answers the wait for
// the requests in flight: true when they ended, false at the deadline.
function fakeWatch({ busy = false, seen = 0, lastActivityAgo = null, idle = true } = {}) {
  const log = { ended: 0, idleWaits: [] };
  const handle = {
    seen: () => seen,
    busy: () => busy,
    lastActivityAt: () => (lastActivityAgo === null ? 0 : Date.now() - lastActivityAgo),
    idle: async (deadlineAt) => { log.idleWaits.push(deadlineAt - Date.now()); busy = false; return idle; },
    end: () => { log.ended++; }
  };
  return { handle, log };
}

// One action through wrapWithChangeReport with adaptive waits on. `watch` is
// what FsbNetQuiet.watch resolves (null: no watch to be had); with
// `netQuiet: false` the module is not loaded at all.
async function wrapFast({ answer, watch = null, netQuiet = true, page = plainPage, toolName = 'click', params = { selector: '#go' }, fast = true }) {
  const dispatcher = loadDispatcher();
  dispatcher._setChangeReportsEnabledForTest(true);
  dispatcher._setFastWaitsForTest(fast);
  const calls = [];
  global.chrome.scripting.executeScript = async (options) => {
    calls.push({ name: options.func.name, args: options.args });
    return [{ result: await page(options.func.name, options.args) }];
  };
  const watched = [];
  if (netQuiet) globalThis.FsbNetQuiet = { watch: async (tabId) => { watched.push(tabId); return watch; } };
  const settle = { window: null };
  let windowAtAction;
  try {
    const response = await dispatcher.wrapWithChangeReport({
      toolName, tabId: 4, params, settle,
      execute: async () => { windowAtAction = settle.window; return typeof answer === 'function' ? answer() : answer; }
    });
    return { response, calls, windowAtAction, watched };
  } finally {
    delete globalThis.FsbNetQuiet;
  }
}

test('adaptive waits are on unless the stored flag is false', async () => {
  assert.equal(loadDispatcher()._getFastWaits(), true);
  // What is stored when the worker starts, and what is stored later.
  const listeners = [];
  const start = (stored) => {
    listeners.length = 0;
    global.chrome = {
      storage: {
        local: { get: (key, callback) => { if (stored) callback(key === 'fsbMcpFastWaits' ? stored : {}); } },
        onChanged: { addListener: (listener) => listeners.push(listener) }
      }
    };
    const modulePath = require.resolve('../extension/ws/mcp-tool-dispatcher.js');
    delete require.cache[modulePath];
    return require(modulePath);
  };
  assert.equal(start(null)._getFastWaits(), true, 'the storage has not answered yet');
  assert.equal(start({})._getFastWaits(), true, 'nothing stored');
  assert.equal(start({ fsbMcpFastWaits: true })._getFastWaits(), true);
  const stored = start({ fsbMcpFastWaits: false });
  assert.equal(stored._getFastWaits(), false);
  const change = (changes, area = 'local') => { for (const listener of listeners) listener(changes, area); };
  change({ fsbMcpFastWaits: { oldValue: false } });
  assert.equal(stored._getFastWaits(), true, 'the flag taken away again');
  change({ fsbMcpFastWaits: { newValue: false } }, 'sync');
  change({ somethingElse: { newValue: false } });
  assert.equal(stored._getFastWaits(), true);
  change({ fsbMcpFastWaits: { newValue: false } });
  assert.equal(stored._getFastWaits(), false);
});

test('with adaptive waits off an action gets the fixed window', async () => {
  const { watch } = { watch: fakeWatch() };
  const off = await wrapFast({ answer: { success: true, _fsbSettled: true }, watch: watch.handle, fast: false });
  assert.deepEqual(off.windowAtAction, { minMs: 450 });
  assert.deepEqual(off.watched, [], 'no watch is opened');
});

test('with the flag on but no watch on the requests, the fixed window stays', async () => {
  for (const options of [{ netQuiet: false }, { watch: null }]) {
    const { response, calls, windowAtAction } = await wrapFast({ answer: { success: true, _fsbSettled: true }, ...options });
    assert.deepEqual(windowAtAction, { minMs: 450 }, JSON.stringify(options));
    // Both carry one more argument with the flag on (the wider capture, below).
    assert.deepEqual(calls.map((call) => call.args.length), [4, 3]);
    assert.equal(calls[1].args[1], null, 'a plain stop');
    assert.ok(response.change_report);
    const unsettled = await wrapFast({ answer: { success: true }, ...options });
    assert.equal(unsettled.calls[1].args[1].quietMs, 300);
    assert.equal(unsettled.calls[1].args[1].capMs, 450);
  }
});

test('with a watch, a content action gets the adaptive window and its report is taken as it answers', async () => {
  const watch = fakeWatch();
  const { response, calls, windowAtAction, watched } = await wrapFast({
    answer: { success: true, _fsbSettled: true, _fsbSettledMs: 124 }, watch: watch.handle
  });
  assert.deepEqual(watched, [4]);
  assert.deepEqual(windowAtAction, { minMs: 120, quietMs: 120, fullMs: 450 });
  assert.deepEqual(calls.map((call) => call.name), ['_fsbHarvestStartInPage', '_fsbHarvestStopInPage']);
  assert.equal(calls[1].args[1], null, 'a plain stop: nothing in flight, nothing just answered');
  assert.equal('_fsbSettled' in response, false);
  assert.equal('_fsbSettledMs' in response, false);
  assert.equal(response.change_report.requests_pending, undefined);
  assert.equal(watch.log.ended, 1, 'the watch is closed');
  assert.deepEqual(watch.log.idleWaits, []);
  assert.equal(globalThis.fsbMcpStageTimings.recent(1)[0].adaptive, true);
});

test('with a watch, a request the action started is waited for, then the page gets its quiet time', async () => {
  const watch = fakeWatch({ busy: true, seen: 1, lastActivityAgo: 0 });
  const { response, calls } = await wrapFast({
    answer: { success: true, _fsbSettled: true, _fsbSettledMs: 124 }, watch: watch.handle
  });
  assert.equal(watch.log.idleWaits.length, 1);
  assert.ok(watch.log.idleWaits[0] > 300 && watch.log.idleWaits[0] <= 326, `the rest of the window: ${watch.log.idleWaits[0]}`);
  const settle = calls[1].args[1];
  assert.equal(settle.quietMs, 120);
  assert.ok(settle.capMs >= 120 && settle.capMs <= 326, String(settle.capMs));
  assert.equal(response.change_report.requests_pending, undefined);
  assert.equal(watch.log.ended, 1);
});

test('with a watch, a request still in flight when the window ends is said, not waited out', async () => {
  const watch = fakeWatch({ busy: true, seen: 1, lastActivityAgo: 400, idle: false });
  const { response, calls } = await wrapFast({
    answer: { success: true, hadEffect: true, _fsbSettled: true, _fsbSettledMs: 124 }, watch: watch.handle
  });
  assert.equal(response.change_report.requests_pending, true);
  assert.equal(calls[1].args[1], null, 'no quiet time for an answer that has not come');
  assert.equal(response.success, true);
  assert.equal('requests_pending' in response, false);
});

test('an action that saw no effect has used the whole window, and its reason names the request', async () => {
  const error = 'Click was dispatched but its effect could not be confirmed. Inspect the page before retrying.';
  const watch = fakeWatch({ busy: true, seen: 1, lastActivityAgo: 455, idle: false });
  const { response } = await wrapFast({
    answer: { success: false, outcome: 'unknown', mayHaveExecuted: true, hadEffect: false, error, _fsbSettled: true, _fsbSettledMs: 455 },
    watch: watch.handle
  });
  assert.ok(watch.log.idleWaits[0] <= 0, `no time left to wait for it: ${watch.log.idleWaits[0]}`);
  assert.equal(response.success, false);
  assert.equal(response.outcome, 'unknown');
  assert.equal(response.error, `${error} A request the action started had not been answered yet.`);
  assert.equal(response.requests_pending, true);
  // Without a request in flight the reason stays as the action gave it.
  const quiet = await wrapFast({
    answer: { success: false, outcome: 'unknown', mayHaveExecuted: true, hadEffect: false, error, _fsbSettled: true, _fsbSettledMs: 455 },
    watch: fakeWatch().handle
  });
  assert.equal(quiet.response.error, error);
  assert.equal('requests_pending' in quiet.response, false);
});

test('with a watch, an action with no wait of its own settles in its stop: 120 ms of quiet, 450 ms at most', async () => {
  const before = Date.now();
  const watch = fakeWatch();
  const { response, calls } = await wrapFast({ answer: { success: true }, watch: watch.handle, toolName: 'press_key', params: { key: 'a' } });
  const settle = calls[1].args[1];
  assert.equal(settle.quietMs, 120);
  assert.ok(settle.capMs > 400 && settle.capMs <= 450, String(settle.capMs));
  assert.ok(settle.deadline >= before + 500 && settle.deadline <= Date.now() + 500);
  assert.ok(response.change_report);
  assert.equal(watch.log.ended, 1);
});

test('with adaptive waits execute_js answers when the script has run, unless it asks for the report', async () => {
  const params = { code: 'return document.title' };
  const read = await wrapFast({ answer: { success: true, result: 'A' }, watch: fakeWatch().handle, toolName: 'execute_js', params });
  assert.deepEqual(read.calls, [], 'nothing is injected');
  assert.deepEqual(read.response, { success: true, result: 'A' });
  assert.deepEqual(read.watched, []);
  const asked = await wrapFast({
    answer: { success: true, result: 'A' }, watch: fakeWatch().handle, toolName: 'execute_js', params: { ...params, report: true }
  });
  assert.equal(asked.calls.length, 2);
  assert.ok(asked.response.change_report);
  const off = await wrapFast({ answer: { success: true, result: 'A' }, toolName: 'execute_js', params, fast: false });
  assert.equal(off.calls.length, 2, 'without adaptive waits every script gets its report, as before');
  assert.equal(off.calls[1].args[1].quietMs, 300);
});

test('with a watch, a dialog the action opened closes the watch', async () => {
  const watch = fakeWatch({ busy: true, seen: 1, lastActivityAgo: 0 });
  let open = null;
  globalThis.FsbDialogWatch = { current: () => open };
  try {
    const { response } = await wrapFast({
      answer: () => { open = { type: 'confirm', message: 'Delete?' }; return { success: true }; }, watch: watch.handle
    });
    assert.equal(watch.log.ended, 1);
    assert.deepEqual(watch.log.idleWaits, [], 'nothing is waited for behind a dialog');
    assert.ok(response.change_report);
  } finally {
    delete globalThis.FsbDialogWatch;
  }
});

// ---- what the report says with adaptive waits ---------------------------------------
//
// The report is built in the service worker from what the page sent, and a
// node's methods do not travel: an added node came out with no text and no
// id, an ARIA dialog was not seen as one, and a checkbox or a select box
// never showed as changed. With adaptive waits the page sends those as data.

// The fields of a small form, as document.querySelectorAll finds them.
function formFields() {
  const field = (extra) => ({ id: '', name: '', value: '', textContent: '', type: 'text', style: null, tagName: 'INPUT', ...extra });
  return {
    name: field({ id: 'name', value: 'Ada' }),
    agree: field({ id: 'agree', type: 'checkbox', value: 'on', checked: false }),
    small: field({ name: 'size', type: 'radio', value: 's', checked: true }),
    medium: field({ name: 'size', type: 'radio', value: 'm', checked: false }),
    colour: field({ id: 'colour', tagName: 'SELECT', type: 'select-one', value: 'red' })
  };
}

function pageWithForm(clock) {
  const page = makePage(clock);
  const fields = formFields();
  page.context.document.querySelectorAll = (selector) => Object.values(fields)
    .filter((field) => field.tagName !== 'SELECT' || /\bselect\b/.test(selector));
  return { page, fields };
}

test('with adaptive waits the capture reads a checkbox and a radio as their state, and select boxes too', () => {
  const { page, fields } = pageWithForm(fakeClock());
  const start = page.run(`_fsbHarvestStartInPage(null, 'h', Date.now() + 750, true)`);
  assert.deepEqual({ ...start.beforeState.inputValues },
    { name: 'Ada', agree: 'unchecked', 'size=s': 'checked', 'size=m': 'unchecked', colour: 'red' });
  fields.agree.checked = true;
  fields.small.checked = false;
  fields.medium.checked = true;
  fields.colour.value = 'blue';
  const stop = page.run(`_fsbHarvestStopInPage('h')`);
  assert.deepEqual({ ...stop.afterState.inputValues },
    { name: 'Ada', agree: 'checked', 'size=s': 'unchecked', 'size=m': 'checked', colour: 'blue' });
});

test('without them the capture is the one it was: values only, no select boxes', () => {
  const { page, fields } = pageWithForm(fakeClock());
  const start = page.run(`_fsbHarvestStartInPage(null, 'h', Date.now() + 750)`);
  assert.deepEqual({ ...start.beforeState.inputValues }, { name: 'Ada', agree: 'on', size: 'm' });
  fields.agree.checked = true;
  const stop = page.run(`_fsbHarvestStopInPage('h')`);
  assert.deepEqual({ ...stop.afterState.inputValues }, { name: 'Ada', agree: 'on', size: 'm' });
});

test('a form that is the same in the document the action opened is not reported as changed', async () => {
  for (const fast of [true, false]) {
    const before = pageWithForm(fakeClock()).page;
    const opened = pageWithForm(fakeClock()).page;
    // The start runs in the page that is left, the stop in the one that came.
    const page = (name, args) => (name === '_fsbHarvestStartInPage' ? before : opened)
      .run(`${name}(...${JSON.stringify(args)})`);
    const { response, calls } = await wrapFast({ answer: { success: true, _fsbSettled: true }, page, fast, netQuiet: false });
    assert.deepEqual(calls.map((call) => call.name), ['_fsbHarvestStartInPage', '_fsbHarvestStopInPage']);
    assert.deepEqual({ ...response.change_report.inputs_changed }, {}, `adaptive waits: ${fast}`);
  }
});

test('with adaptive waits an attribute record carries the value the attribute has now', () => {
  for (const wide of [true, false]) {
    const clock = fakeClock();
    const page = makePage(clock);
    const attrs = { 'aria-expanded': 'true' };
    const button = { tagName: 'BUTTON', className: '', textContent: 'Menu', offsetWidth: 80, getAttribute: (name) => (name in attrs ? attrs[name] : null) };
    page.run(`_fsbHarvestStartInPage(null, 'h', Date.now() + 750${wide ? ', true' : ''})`);
    page.notify([{ type: 'attributes', target: button, attributeName: 'aria-expanded', oldValue: 'false', addedNodes: [], removedNodes: [] }]);
    const stop = page.run(`_fsbHarvestStopInPage('h')`);
    assert.equal(stop.mutations.length, 1);
    assert.equal(stop.mutations[0].oldValue, 'false');
    if (wide) assert.equal(stop.mutations[0].attributeValue, 'true');
    else assert.equal('attributeValue' in stop.mutations[0], false);
  }
});

// What the page answers the stop with when one list item was added, as it
// arrives in the service worker (plain data).
const ADDED_ROW = JSON.parse(JSON.stringify({
  ok: true, settle_ms: 5, mutation_count: 1,
  afterState: { url: PAGE_URL, title: 'A', inputValues: { agree: 'checked' } },
  mutations: [{
    type: 'childList', attributeName: null, oldValue: null,
    target: { tagName: 'UL', _id: 'log', _className: '', _role: null, _isDialog: false, _text: '', _selector: '#log', offsetWidth: 300, className: '' },
    addedNodes: [{ tagName: 'LI', _id: 'row-1', _className: '', _role: null, _isDialog: false, _text: 'Saved at 10:42', _selector: '#row-1', offsetWidth: 300, className: '' }],
    removedNodes: []
  }]
}));

test('with adaptive waits the report names what was added, and a checkbox that changed', async () => {
  const page = (name) => (name === '_fsbHarvestStartInPage'
    ? { ok: true, beforeState: { url: PAGE_URL, title: 'A', inputValues: { agree: 'unchecked' } } } : ADDED_ROW);
  const fast = await wrapFast({ answer: { success: true, _fsbSettled: true, _fsbSettledMs: 124 }, watch: fakeWatch().handle, page });
  assert.equal(fast.calls[0].args[3], true, 'the start is asked for the wider capture');
  assert.deepEqual(fast.response.change_report.nodes_added, [{ tag: 'li', text: 'Saved at 10:42', selector: '#row-1' }]);
  assert.deepEqual(fast.response.change_report.inputs_changed, { agree: { before: 'unchecked', after: 'checked' } });
  const off = await wrapFast({ answer: { success: true, _fsbSettled: true }, page, fast: false });
  assert.equal(off.calls[0].args.length, 3, 'the start as it was');
  assert.deepEqual(off.response.change_report.nodes_added, [{ tag: 'li', text: '', selector: 'li' }]);
});

// ---- the watch on a tab's requests (utils/net-quiet.js) -----------------------------

// The module with a debugger that records its commands; `ready` are the tabs
// with a debugger session.
function loadNetQuiet({ ready = [4], enable = async () => ({}) } = {}) {
  const commands = [];
  const sessions = new Set(ready);
  const listeners = { event: [], detach: [] };
  global.chrome = {
    debugger: {
      sendCommand: async (target, method) => { commands.push(`${target.tabId}:${method}`); return method === 'Network.enable' ? enable() : {}; },
      onEvent: { addListener: (fn) => listeners.event.push(fn) },
      onDetach: { addListener: (fn) => listeners.detach.push(fn) }
    }
  };
  globalThis.FsbDebuggerSessions = { isReady: (tabId) => sessions.has(tabId) };
  const modulePath = require.resolve('../extension/utils/net-quiet.js');
  delete require.cache[modulePath];
  const netQuiet = require(modulePath);
  const emit = (tabId, method, params) => { for (const fn of listeners.event) fn({ tabId }, method, params); };
  return {
    netQuiet, commands, sessions,
    start: (tabId, requestId, type = 'Fetch') => emit(tabId, 'Network.requestWillBeSent', { requestId, type }),
    finish: (tabId, requestId) => emit(tabId, 'Network.loadingFinished', { requestId }),
    fail: (tabId, requestId) => emit(tabId, 'Network.loadingFailed', { requestId }),
    detach: (tabId) => { sessions.delete(tabId); for (const fn of listeners.detach) fn({ tabId }); },
    unload() { delete globalThis.FsbDebuggerSessions; delete globalThis.FsbNetQuiet; }
  };
}

test('a watch needs a ready debugger session, and switches the Network domain on only while open', async () => {
  const rig = loadNetQuiet();
  try {
    assert.equal(await rig.netQuiet.watch(9), null, 'a tab FSB holds no session on');
    assert.equal(await rig.netQuiet.watch(undefined), null);
    assert.deepEqual(rig.commands, []);
    const first = await rig.netQuiet.watch(4);
    const second = await rig.netQuiet.watch(4);
    assert.deepEqual(rig.commands, ['4:Network.enable'], 'once for both');
    first.end();
    first.end();
    assert.deepEqual(rig.commands, ['4:Network.enable'], 'still on for the other');
    second.end();
    assert.deepEqual(rig.commands, ['4:Network.enable', '4:Network.disable']);
  } finally { rig.unload(); }
});

test('a watch that cannot switch the domain on is no watch', async () => {
  const rig = loadNetQuiet({ enable: async () => { throw new Error('Debugger is not attached'); } });
  try {
    assert.equal(await rig.netQuiet.watch(4), null);
    // The next action tries again.
    assert.equal(await rig.netQuiet.watch(4), null);
    assert.deepEqual(rig.commands.filter((c) => c === '4:Network.enable').length, 2);
  } finally { rig.unload(); }
});

test('watches opened together share one answer: when the domain cannot be switched on, none is a watch', async () => {
  let fail;
  let enable = () => new Promise((_, reject) => { fail = reject; });
  const rig = loadNetQuiet({ enable: () => enable() });
  try {
    const both = Promise.all([rig.netQuiet.watch(4), rig.netQuiet.watch(4)]);
    fail(new Error('Debugger is not attached'));
    assert.deepEqual(await both, [null, null]);
    assert.equal(rig.netQuiet.watching(4), false);
    assert.deepEqual(rig.commands, ['4:Network.enable', '4:Network.disable']);

    // The next one starts afresh, and what is left of the failed ones does
    // not switch it off.
    enable = async () => ({});
    const watch = await rig.netQuiet.watch(4);
    assert.equal(rig.netQuiet.watching(4), true);
    assert.equal(rig.commands.filter((c) => c === '4:Network.enable').length, 2);
    watch.end();
    assert.equal(rig.commands.at(-1), '4:Network.disable');

    // One that ends before the answer leaves the other its watch.
    let done;
    enable = () => new Promise((resolve) => { done = resolve; });
    const first = rig.netQuiet.watch(4);
    const second = rig.netQuiet.watch(4);
    done({});
    (await first).end();
    rig.start(4, 'a');
    const still = await second;
    assert.equal(still.busy(), true);
    still.end();
  } finally { rig.unload(); }
});

test('a watch that ends leaves the domain on for a network capture on the same tab', async () => {
  const rig = loadNetQuiet({ ready: [4, 5] });
  globalThis.FsbNetworkCapture = { usesNetwork: (tabId) => tabId === 4 };
  try {
    (await rig.netQuiet.watch(4)).end();
    (await rig.netQuiet.watch(5)).end();
    assert.deepEqual(rig.commands, ['4:Network.enable', '5:Network.enable', '5:Network.disable']);
  } finally { delete globalThis.FsbNetworkCapture; rig.unload(); }
});

test('a watch counts the requests whose answer changes a page, and is idle when the last ends', async () => {
  const rig = loadNetQuiet();
  try {
    const watch = await rig.netQuiet.watch(4);
    assert.equal(watch.busy(), false);
    assert.equal(watch.seen(), 0);
    assert.equal(watch.lastActivityAt(), 0);
    assert.equal(await watch.idle(Date.now() + 1000), true, 'nothing in flight');
    for (const type of ['Image', 'Font', 'Media', 'Ping', 'WebSocket', 'EventSource', 'Stylesheet']) rig.start(4, `x-${type}`, type);
    assert.equal(watch.seen(), 0, 'requests that change nothing an agent reads, or never end');
    rig.start(4, 'a', 'Fetch');
    rig.start(4, 'b', 'XHR');
    rig.start(4, 'a', 'Fetch');
    rig.start(5, 'c', 'Fetch');
    assert.equal(watch.seen(), 2, 'a redirect is the same request; another tab is another watch');
    assert.equal(watch.busy(), true);
    assert.ok(watch.lastActivityAt() > 0);
    const idle = watch.idle(Date.now() + 5000);
    rig.finish(4, 'a');
    assert.equal(watch.busy(), true);
    rig.fail(4, 'b');
    assert.equal(await idle, true);
    assert.equal(watch.busy(), false);
    watch.end();
  } finally { rig.unload(); }
});

test('a wait for idle gives up at its deadline, and a lost session ends it at once', async () => {
  const rig = loadNetQuiet();
  try {
    const watch = await rig.netQuiet.watch(4);
    rig.start(4, 'slow', 'Fetch');
    assert.equal(await watch.idle(Date.now() - 1), false, 'a deadline already past');
    const began = Date.now();
    assert.equal(await watch.idle(began + 40), false);
    assert.ok(Date.now() - began >= 35, 'it waited for the deadline');
    assert.equal(watch.busy(), true);
    const idle = watch.idle(Date.now() + 5000);
    rig.detach(4);
    assert.equal(await idle, true, 'nothing more can be learned');
    assert.equal(watch.busy(), false);
    watch.end();
    assert.equal(rig.commands.includes('4:Network.disable'), false, 'no command to a session that is gone');
  } finally { rig.unload(); }
});

test('a watch opened after a request began does not wait for it', async () => {
  const rig = loadNetQuiet();
  try {
    rig.start(4, 'earlier', 'Fetch');
    const watch = await rig.netQuiet.watch(4);
    rig.finish(4, 'earlier');
    assert.equal(watch.seen(), 0);
    assert.equal(watch.busy(), false);
    watch.end();
  } finally { rig.unload(); }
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
