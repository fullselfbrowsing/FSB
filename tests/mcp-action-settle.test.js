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
    timers,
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
  const scrollListeners = new Set();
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
      querySelector: () => null, querySelectorAll: () => [],
      timeline: { get currentTime() { return clock.now; } },
      getAnimations: () => [],
      addEventListener: (name, listener) => { if (name === 'scroll') scrollListeners.add(listener); },
      removeEventListener: (name, listener) => { scrollListeners.delete(listener); }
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
    observers,
    run: (code) => vm.runInContext(code, context),
    mutate() {
      const records = [{ type: 'childList', target: body, addedNodes: [toast], removedNodes: [], attributeName: null, oldValue: null }];
      for (const observer of observers) if (observer.connected) observer.callback(records);
    },
    scroll() { for (const listener of scrollListeners) listener(); },
    scrollListeners,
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

// A running transition, as document.getAnimations() lists it.
function transition(startTime, { property = 'opacity', endTime = 300, target = { tagName: 'DIV' }, playState = 'running' } = {}) {
  return { playState, startTime, transitionProperty: property, effect: { target, getComputedTiming: () => ({ endTime }) } };
}

// An action's last wait in an adaptive window. `moves` lists what runs at a
// time after the action, `styled` are the times a script sets a style, and
// the page scrolls until `scrollsUntil`.
async function motionWait({ moves = () => [], styled = [], styledNode = { tagName: 'DIV' }, scrollsUntil = 0, settle = 'action', settleWindow = ADAPTIVE, control = null } = {}) {
  const clock = fakeClock();
  const page = makePage(clock);
  const actedAt = clock.now;
  page.context.document.getAnimations = () => moves(clock.now - actedAt, actedAt);
  page.context.FSB.isFsbNode = (node) => node.own === true;
  page.context.FSB._mcpSettleWindow = { ...settleWindow, consumed: false, before: { clock: actedAt, control } };
  for (const at of styled) clock.setTimeout(() => page.notify([{ type: 'attributes', attributeName: 'style', target: styledNode }]), at);
  for (let at = 10; at < scrollsUntil; at += 10) clock.setTimeout(() => page.scroll(), at);
  await runUntil(clock, page.run(`waitForPageStability({ maxWait: 1000, stableTime: 200, settle: '${settle}' })`));
  assert.equal(page.scrollListeners.size, 0, 'it no longer listens');
  return clock.now - actedAt;
}

test('with adaptive waits an action waits until what it set in motion has come to rest', async () => {
  const until = (end, options) => (now, from) => (now < end ? [transition(from + 16, options)] : []);
  assert.equal(await motionWait(), 120);
  // A dialog that slides in for 300 ms: Bootstrap takes no click before.
  const slid = await motionWait({ moves: until(300) });
  assert.ok(slid >= 300 && slid <= 350, String(slid));
  // One that has not begun to run has no start time yet.
  const pending = await motionWait({ moves: (now) => (now < 200 ? [transition(null)] : []) });
  assert.ok(pending >= 200 && pending <= 250, String(pending));
  assert.equal(await motionWait({ moves: until(900) }), 450, 'the end of the window at the latest');

  const button = { contains: (node) => node.inside === true };
  for (const [name, options] of [['a colour', { property: 'background-color' }], ['a shadow', { property: 'box-shadow' }], ['an endless spinner', { property: '', endTime: Infinity }],
    ['a ripple on the button', { target: { inside: true } }], ["FSB's own glow", { target: { own: true } }], ['a finished one', { playState: 'finished' }]]) {
    assert.equal(await motionWait({ moves: until(900, options), control: button }), 120, name);
  }
  assert.equal(await motionWait({ moves: (now, from) => [transition(from - 5)] }), 120, 'what moved before the action');
});

test('with adaptive waits a style that changes frame by frame and a page that glides are motion too', async () => {
  const frames = Array.from({ length: 13 }, (_, i) => i * 16);
  const slid = await motionWait({ styled: frames });
  assert.ok(slid >= 232 && slid <= 250, String(slid));
  assert.equal(await motionWait({ styled: [5] }), 120, 'a style set once');
  assert.equal(await motionWait({ styled: frames, styledNode: { inside: true }, control: { contains: (node) => node.inside === true } }), 120);
  assert.equal(await motionWait({ styled: frames, styledNode: { own: true } }), 120);
  const glided = await motionWait({ scrollsUntil: 300 });
  assert.ok(glided >= 330 && glided <= 350, String(glided));
  // Neither a control whose new state holds nor the fixed window is held up.
  assert.equal(await motionWait({ scrollsUntil: 300, settle: 'confirmed' }), 100);
  assert.equal(await motionWait({ scrollsUntil: 600, settleWindow: { minMs: 450 } }), 450);
});

test('the window notes the control and the time before the action, once', () => {
  const clock = fakeClock();
  const page = makePage(clock);
  page.run(between(ACTIONS, '// What carries a label', '/**\n * Captures comprehensive state'));
  const held = page.context.FSB._mcpSettleWindow = {};
  page.context.button = { isConnected: true, closest: () => page.context.button, innerText: 'Open', querySelectorAll: () => [] };
  const note = () => page.run(`notePageBesideControl({ bodyTextLength: 10, elementCount: 5 }, button, 'click')`);
  const from = clock.now;
  note();
  clock.setTimeout(() => {}, 200);
  clock.step();
  note();
  assert.equal(held.before.clock, from);
  assert.equal(held.before.control, page.context.button);
  assert.equal(page.context.FSB._mcpBefore, held.before, 'and leaves the note for the stop');
});

// With adaptive waits the stop of an action that did not wait itself asks for
// 120 ms of quiet, but only once the action has reached the page. Until then
// the 300 ms stay, so what a timer or a socket brings is reported as before.
// `shows` are [ms after the action, a mutation record or a change to the page].
async function adaptiveStop(shows, { token = 'h', loadingBefore = 0, focus = null, moves = null, scrollsUntil = 0, settle = {}, noted = null } = {}) {
  const clock = fakeClock();
  const page = makePage(clock);
  const actedAt = clock.now;
  if (moves) page.context.document.getAnimations = () => moves(clock.now - actedAt, actedAt);
  page.context.FSB.pageMoves = page.context.fsbPageMoves;
  for (let at = 10; at < scrollsUntil; at += 10) clock.setTimeout(() => page.scroll(), at);
  let loading = loadingBefore;
  page.context.FSB.countLoadingSigns = () => loading;
  page.context.window.FSB = page.context.FSB;
  page.context.document.activeElement = focus;
  page.run(`_fsbHarvestStartInPage(null, 'h', Date.now() + 750, true)`);
  if (noted) page.context.FSB._mcpBefore = { control: noted.control, clock: actedAt - (noted.age || 0) };
  for (const [at, what] of shows) {
    const act = () => { if (what.loading !== undefined) loading = what.loading; if (what.type) page.notify([{ addedNodes: [], removedNodes: [], attributeName: null, oldValue: null, target: page.context.document.body, ...what }]); };
    if (at < 0) act(); else clock.setTimeout(act, at);
  }
  const stop = await runUntil(clock,
    page.run(`_fsbHarvestStopInPage('${token}', { quietMs: 120, stillMs: 300, ...${JSON.stringify(settle)}, capMs: 450, deadline: Date.now() + 500 }, true)`));
  assert.equal(page.scrollListeners.size, 0, 'it no longer listens');
  return { stoppedAt: clock.now - actedAt, count: stop.mutation_count };
}

const CLASS_CHANGE = { type: 'attributes', attributeName: 'class', oldValue: '' };
const ADDED = { type: 'childList', addedNodes: [{ tagName: 'LI', className: '', textContent: 'Lamp', getAttribute: () => null }] };

test('with stillMs the stop answers early only once the action has reached the page', async () => {
  assert.equal((await adaptiveStop([])).stoppedAt, 350, 'nothing at all: as long as before');
  assert.deepEqual(await adaptiveStop([[-1, ADDED]]), { stoppedAt: 150, count: 1 });
  assert.deepEqual(await adaptiveStop([[-1, { type: 'characterData' }]]), { stoppedAt: 150, count: 1 });
  // Only a class: the list that a timer brings 250 ms later is still reported.
  assert.deepEqual(await adaptiveStop([[-1, CLASS_CHANGE]]), { stoppedAt: 350, count: 1 });
  assert.deepEqual(await adaptiveStop([[-1, CLASS_CHANGE], [250, ADDED]]), { stoppedAt: 400, count: 2 });
  assert.deepEqual(await adaptiveStop([[200, ADDED]]), { stoppedAt: 350, count: 1 });
  // Never longer than before: 450 ms at most.
  assert.equal((await adaptiveStop([[100, CLASS_CHANGE], [390, ADDED]])).stoppedAt, 450);
});

test('with stillMs a loading sign the action brought does not end the stop early', async () => {
  assert.equal((await adaptiveStop([[-1, { ...ADDED, loading: 1 }]])).stoppedAt, 350);
  assert.deepEqual(await adaptiveStop([[-1, { ...ADDED, loading: 1 }], [200, { ...ADDED, loading: 0 }]]), { stoppedAt: 350, count: 2 });
  assert.equal((await adaptiveStop([[-1, ADDED]], { loadingBefore: 3 })).stoppedAt, 150, 'one that was there before says nothing');
});

test("with stillMs what is typed into a rich text field is not yet the page's answer", async () => {
  const words = {};
  const editor = { isContentEditable: true, tagName: 'DIV', className: '', getAttribute: () => null, contains: (node) => node === words || node === editor };
  const typed = { type: 'characterData', target: words };
  assert.equal((await adaptiveStop([[-1, typed]])).stoppedAt, 150, 'words elsewhere are');
  assert.equal((await adaptiveStop([[-1, typed]], { focus: editor })).stoppedAt, 350);
  assert.equal((await adaptiveStop([[-1, typed], [200, ADDED]], { focus: editor })).stoppedAt, 350);
});

test('with stillMs the stop waits for what the action set in motion, within its cap', async () => {
  const until = (end) => (now, from) => (now < end ? [transition(from + 16)] : []);
  assert.equal((await adaptiveStop([[-1, ADDED]], { moves: until(180) })).stoppedAt, 200);
  assert.equal((await adaptiveStop([[-1, ADDED]], { moves: until(900) })).stoppedAt, 450);
  assert.equal((await adaptiveStop([], { moves: until(320) })).stoppedAt, 350);
  assert.equal((await adaptiveStop([[-1, ADDED]], { moves: (now, from) => [transition(from - 100)] })).stoppedAt, 150, 'one that ran before');
  assert.equal((await adaptiveStop([[-1, ADDED]], { scrollsUntil: 200 })).stoppedAt, 250, 'a page that glides');
  assert.equal((await adaptiveStop([], { scrollsUntil: 200 })).stoppedAt, 350);
});

test('with stillMs a document that replaced the harvested one is the effect', async () => {
  assert.equal((await adaptiveStop([], { token: 'gone' })).stoppedAt, 150);
});

// After an action that waited itself the stop asks for the page's quiet and
// for motion only (stillMs is quietMs), and knows the control the action was
// on from the content script's note.
test('after an answer the stop waits for what it set in motion, but not on the control itself', async () => {
  const until = (end, options) => (now, from) => (now < end ? [transition(from + 16, options)] : []);
  const button = { contains: (node) => node.inside === true };
  const ripple = { target: { inside: true } };
  const settle = { stillMs: 120 };
  assert.equal((await adaptiveStop([], { settle })).stoppedAt, 150, 'no 300 ms: the action has judged its effect');
  assert.equal((await adaptiveStop([], { settle, moves: until(320) })).stoppedAt, 350);
  assert.equal((await adaptiveStop([], { settle, moves: until(320, ripple), noted: { control: button } })).stoppedAt, 150);
  assert.equal((await adaptiveStop([], { settle, moves: until(320), noted: { control: button } })).stoppedAt, 350);
  assert.equal((await adaptiveStop([], { settle, moves: until(320, ripple), noted: { control: button, age: 40 } })).stoppedAt, 350,
    'the note of an earlier action says nothing');
});

test('a harvest that is kept goes on until it is stopped or dropped', async () => {
  const clock = fakeClock();
  const page = makePage(clock);
  page.context.window.FSB = page.context.FSB;
  page.run(`_fsbHarvestStartInPage(null, 'h', Date.now() + 750, true)`);
  const settle = `{ quietMs: 120, stillMs: 120, keep: true, capMs: 450, deadline: Date.now() + 500 }`;
  const drop = () => JSON.stringify(page.run(`_fsbHarvestStopInPage('h', { drop: true })`));
  page.mutate();
  assert.equal((await runUntil(clock, page.run(`_fsbHarvestStopInPage('h', ${settle}, true)`))).mutation_count, 1);
  page.mutate();
  const second = await runUntil(clock, page.run(`_fsbHarvestStopInPage('h', ${settle}, true)`));
  assert.equal(second.mutation_count, 2, 'what came before the first stop is in the second too');
  assert.equal(second.replaced, undefined);
  assert.equal(page.observers.filter((observer) => observer.connected).length, 1);
  assert.equal(drop(), '{"ok":true}');
  assert.equal(page.observers.filter((observer) => observer.connected).length, 0);
  assert.equal(clock.timers.size, 0, 'its two-minute limit is gone with it');
  assert.equal(page.run(`_fsbHarvestStopInPage('h', null, true)`).replaced, true, 'nothing is left of it');
  assert.equal(drop(), '{"ok":true}');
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
    // As without adaptive waits: nothing is left to wait for.
    fsbAwaitLateEffect: async () => false,
    fsbEffectReached: () => true,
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

// A page that keeps a control's state itself (a controlled React input whose
// change goes to a store or a server first) takes the change back as it is
// fired and shows it a moment later. The control answers on what it shows
// then, within the window (fsbAwaitLateEffect; each call is one more look).
test('with adaptive waits select_option and check_box look again at a control the page took back', async () => {
  const looksUntil = (look, act) => { let looks = 0; return { fsbAwaitLateEffect: async () => { looks++; if (looks === look) act(); return looks <= 3; }, count: () => looks }; };
  const select = fakeSelect({ revert: true });
  let late = looksUntil(2, () => { select.selectedIndex = 1; });
  const chosen = await loadTool('selectOption', SELECT_END, select, {}, late).tool({ selector: '#size', value: 'm' });
  assert.equal(chosen.success, true, chosen.error);
  assert.equal(late.count(), 2, 'it stops looking once the option shows');
  late = looksUntil(9, () => {});
  const refused = await loadTool('selectOption', SELECT_END, fakeSelect({ revert: true }), {}, late).tool({ selector: '#size', value: 'm' });
  assert.equal(refused.outcome, 'unknown');
  assert.match(refused.error, /it now shows "Small"/);
  assert.equal(late.count(), 4, 'refused only once the window has ended');

  const box = { type: 'checkbox', checked: false, dispatchEvent() { box.checked = false; } };
  late = looksUntil(1, () => { box.checked = true; });
  const judged = { verifyActionEffect: () => ({ verified: box.checked, reason: 'checkedChanged', changes: {} }) };
  const ticked = await loadTool('toggleCheckbox', '  refresh: () => {', box, {}, { ...late, ...judged }).tool({ selector: '#agree', checked: true });
  assert.equal(ticked.success, true, ticked.error);
  assert.equal(ticked.checked, true);
  assert.equal(late.count(), 1);

  const field = { tagName: 'INPUT', value: 'abc', dispatchEvent() { field.value = 'abc'; } };
  late = looksUntil(2, () => { field.value = ''; });
  await loadTool('clearInput', '  // Multi-tab management tools', field, { _mcpSettleWindow: {} }, late).tool({ selector: '#q' });
  assert.equal(field.value, '');
  assert.equal(late.count(), 2);
});

// The loading signs of a page that holds these texts, given as [text, what it
// sits in]; `marked` elements match the selector of states and classes.
function loadingSigns(texts, { marked = 0, hidden = false, own = false } = {}) {
  const context = vm.createContext({
    FSB: { isFsbNode: () => own },
    NodeFilter: { SHOW_TEXT: 4 },
    document: {
      body: {},
      querySelectorAll: () => Array.from({ length: marked }, () => ({ checkVisibility: () => !hidden })),
      createTreeWalker: () => {
        let at = -1;
        return {
          nextNode: () => ++at < texts.length,
          get currentNode() {
            const [data, tag = 'p'] = [].concat(texts[at]);
            const parentElement = { checkVisibility: () => !hidden, closest: (selector) => (selector.split(', ').includes(tag) ? {} : null) };
            return { data, length: data.length, parentElement };
          }
        };
      }
    }
  });
  vm.runInContext(between(ACTIONS, '// What carries a label', '// For fsbEffectReached, by action state'), context);
  return vm.runInContext('countLoadingSigns()', context);
}

test('a loading sign is a state or a class, or a short text that says so', () => {
  assert.equal(loadingSigns([], { marked: 2 }), 2);
  for (const text of ['Loading', 'Loading results', '  Please wait a moment\n', 'Your order is processing.', 'Chargement…', 'Wird geladen ...', '\u52a0\u8f7d\u4e2d\u2026', 'Searching...']) {
    assert.equal(loadingSigns([text]), 1, text);
  }
  for (const text of ['Saved', 'Uploading', 'Downloadings', '1 2 3 …', '…', '...', 'Page 4', `Loading docks ${'and the ships that call at them '.repeat(4)}`, `${'A long headline that a list cuts short '}and then…`]) {
    assert.equal(loadingSigns([text]), 0, text);
  }
  // A label that trails off names a dialog or more of a list; one that says
  // "Loading" is a sign wherever it stands.
  assert.equal(loadingSigns([['Open…', 'button'], ['Load more...', 'a'], ['Save as…', '[role="menuitem"]']]), 0);
  assert.equal(loadingSigns([['Loading…', 'button']]), 1);
  // What does not show, and FSB's own overlays, say nothing about the page.
  assert.equal(loadingSigns(['Loading'], { marked: 2, hidden: true }), 0);
  assert.equal(loadingSigns(['Loading'], { marked: 2, own: true }), 0);
  // The texts of an endless page are not all read.
  assert.equal(loadingSigns([...Array.from({ length: 20000 }, () => 'Lamp'), 'Loading']), 0);
});

// The scroll tools, on a page 5000 pixels long with a viewport of 700. A
// smooth scroll glides as Chrome's does: the root of the distance, in
// sixtieths of a second.
const SCROLL_TOOLS = between(ACTIONS, '  scroll: async (params) => {', '  // Click an element\n  click: async');

async function scrollPage(tool, params = {}, { from = 0, elementAt = null, hidden = false } = {}) {
  const clock = fakeClock();
  const page = makePage(clock, { hidden });
  const startedAt = clock.now;
  const asked = [];
  let glide = { from, to: from, at: clock.now, ms: 0 };
  const top = () => { const t = glide.ms ? Math.min(1, (clock.now - glide.at) / glide.ms) : 1; return glide.from + (glide.to - glide.from) * t; };
  const go = (to, behavior) => {
    asked.push(behavior);
    const target = Math.max(0, Math.min(4300, to));
    glide = { from: top(), to: target, at: clock.now, ms: behavior === 'instant' ? 0 : Math.sqrt(Math.abs(target - top())) / 60 * 1000 };
  };
  const element = {
    getBoundingClientRect: () => ({ top: elementAt - top(), bottom: elementAt - top() + 40, left: 0, height: 40 }),
    scrollIntoView: ({ behavior }) => go(elementAt + 20 - 350, behavior)
  };
  Object.assign(page.context.document, { querySelector: () => element });
  page.context.document.body.scrollHeight = 5000;
  page.context.document.documentElement.scrollHeight = 5000;
  Object.assign(page.context.window, { innerHeight: 700, scrollTo: ({ top: to, behavior }) => go(to, behavior), scrollBy: ({ top: by, behavior }) => go(top() + by, behavior) });
  Object.defineProperty(page.context.window, 'scrollY', { get: top });
  page.context.FSB.scrollBehavior = () => (hidden ? 'instant' : 'smooth');
  page.context.FSB._mcpSettleWindow = { ...ADAPTIVE, consumed: false };
  page.context.waitForStability = page.run(`((profile, options) => waitForPageStability({ maxWait: 2000, stableTime: 200, networkQuietTime: 150, ...options }))`);
  page.run(`globalThis.scrollTools = ({${SCROLL_TOOLS}});`);
  const result = await runUntil(clock, page.context.scrollTools[tool](params));
  return { answeredAt: clock.now - startedAt, asked, restsAt: glide.to, top: top(), result };
}

test('the scroll tools jump, and say where the page is', async () => {
  // Also where the page's CSS asks for smooth scrolling, which 'instant' overrides.
  const bottom = await scrollPage('scrollToBottom');
  assert.deepEqual([bottom.asked, bottom.result.scrollY, bottom.top], [['instant'], 4300, 4300]);
  const up = await scrollPage('scrollToTop', {}, { from: 4000 });
  assert.deepEqual([up.asked, up.result.scrollY, up.result.atTop], [['instant'], 0, true]);
  assert.equal(up.answeredAt, 120);
  const down = await scrollPage('scroll', { direction: 'down' });
  assert.deepEqual([down.asked, down.result.scrollY, down.result.hasMoreBelow], [['instant'], 600, true]);
});

test('scroll_to_element answers with the element in view: after a glide that is near, after a jump that is far', async () => {
  const near = await scrollPage('scrollToElement', { selector: '#k' }, { elementAt: 900 });
  assert.deepEqual([near.asked, near.result.elementInViewport, near.top], [['smooth'], true, near.restsAt]);
  assert.ok(near.answeredAt > 380 && near.answeredAt <= 520, `a glide of 570 pixels is waited out: ${near.answeredAt}`);
  const far = await scrollPage('scrollToElement', { selector: '#k' }, { elementAt: 3000 });
  assert.deepEqual([far.asked, far.result.elementInViewport, far.result.scrollY, far.answeredAt], [['instant'], true, 2670, 120]);
  const there = await scrollPage('scrollToElement', { selector: '#k' }, { elementAt: 330 });
  assert.equal(there.answeredAt, 120, 'nothing to wait for');
  const behind = await scrollPage('scrollToElement', { selector: '#k' }, { elementAt: 900, hidden: true });
  assert.deepEqual([behind.asked, behind.result.elementInViewport], [['instant'], true]);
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
    verifyActionEffect: (_pre, post) => { judged++; return { verified: post.changed, changes: { contentChanged: post.changed } }; },
    pageBesideControl: new WeakMap()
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

// One click on a button, judged by the real code. `steps` are [ms after the
// click, what the page shows from then on]: the button's class and label, the
// words and elements of the rest of the page, its loading signs, and the part
// that follows the button.
async function clickOnButton(steps, { settleWindow = ADAPTIVE, before = {} } = {}) {
  const clock = fakeClock();
  const page = makePage(clock);
  const from = clock.now;
  const now = { className: '', label: 'Save', words: 'The page as it was before the click.', elements: 40, loading: 0, display: 'block', opacity: '1', height: 20, ...before };
  const next = { tagName: 'DIV', getAttribute: () => null, getBoundingClientRect: () => ({ height: now.height }) };
  const button = {
    tagName: 'BUTTON', type: 'button', isConnected: true, nextElementSibling: next, classList: { contains: () => false },
    get className() { return now.className; }, get innerText() { return now.label; },
    closest: (selector) => (selector.startsWith('button') ? button : null),
    getAttribute: () => null, hasAttribute: () => false, querySelector: () => null, querySelectorAll: () => [], getRootNode: () => page.context.document
  };
  Object.defineProperty(page.context.document.body, 'innerText', { get: () => `${now.label} ${now.words}` });
  page.context.document.querySelectorAll = (selector) => (selector === '*' ? { length: now.elements }
    : Array.from({ length: selector.startsWith('[aria-busy') ? now.loading : 0 }, () => ({ checkVisibility: () => true })));
  page.context.getComputedStyle = () => ({ display: now.display, visibility: 'visible', opacity: now.opacity });
  Object.assign(page.context.FSB, { isCanvasBasedEditor: () => false, getClassName: (el) => el.className, _mcpSettleWindow: { ...settleWindow, consumed: false } });
  page.context.element = button;
  page.run(`${VERIFICATION}\nglobalThis.preState = captureActionState(element, 'click');`);
  for (const [at, shows] of steps) clock.setTimeout(() => { Object.assign(now, shows); page.mutate(); }, at);
  const hadEffect = await runUntil(clock, page.run(`(async () => {\n${CLICK_JUDGEMENT}\nreturn !!hadEffect; })()`));
  return { answeredAt: clock.now - from, hadEffect };
}

const NEW_WORDS = { words: 'The page as it was before the click. Now it holds the answer too.' };

test('with adaptive waits a sign on the control alone does not end a click early', async () => {
  const signs = {
    'a class': { className: 'pressed' },
    'a longer label': { label: 'Saving the changes you made' },
    'a loading sign with words of its own': { words: 'The page as it was before the click. Please wait a moment.', elements: 44, loading: 1 },
    'a part that is still fading': { opacity: '0.4' },
    'a part that is still opening': { height: 90 }
  };
  for (const [name, sign] of Object.entries(signs)) {
    // The second half comes at 250 ms, from a timer or a socket.
    const twoSteps = await clickOnButton([[5, sign], [250, { ...NEW_WORDS, elements: 48, loading: 0 }]]);
    assert.deepEqual(twoSteps, { answeredAt: 370, hadEffect: true }, name);
    // Nothing follows: the click has looked for as long as it did before.
    const alone = await clickOnButton([[5, sign]]);
    assert.equal(alone.answeredAt, 450, name);
    assert.equal(alone.hadEffect, true, name);
    // Without adaptive waits it is judged once, when it was.
    assert.equal((await clickOnButton([[5, sign]], { settleWindow: { minMs: 450 } })).answeredAt, 450, name);
  }
});

test('with adaptive waits a click whose effect is on the page answers once it is quiet', async () => {
  for (const [name, shows] of Object.entries({
    'new words': NEW_WORDS,
    'new elements': { elements: 43 },
    'a part that shows now': { display: 'none' },
    'a new class and new words': { className: 'pressed', ...NEW_WORDS }
  })) {
    assert.deepEqual(await clickOnButton([[5, shows]]), { answeredAt: 125, hadEffect: true }, name);
  }
  // A change too small to count, late in the window: the page's quiet is not
  // waited for a second time.
  assert.equal((await clickOnButton([[300, { words: 'The page as it was before the click. Yes' }]])).answeredAt, 450);
  // A loading sign that was there before the click says nothing about it.
  assert.equal((await clickOnButton([[5, NEW_WORDS]], { before: { loading: 2 } })).answeredAt, 125);
  assert.equal((await clickOnButton([[5, { ...NEW_WORDS, loading: 1 }]])).answeredAt, 450, 'one that came with it does');
});

test('an effect is on the page by what the states say when nothing was noted beside them', () => {
  const page = makePage(fakeClock());
  page.context.pageBesideControl = new WeakMap();
  const reached = (changes) => page.run(`fsbEffectReached({}, {}, ${JSON.stringify(changes)})`);
  assert.equal(reached({ contentChanged: true }), true);
  assert.equal(reached({ relatedVisibilityChanged: true }), true);
  assert.equal(reached({ navigationStarted: true }), true);
  assert.equal(reached({ classChanged: true, focusChanged: true, urlChanged: true }), false);
  assert.equal(reached(null), false);
});

test("what is typed into a rich text field is the field's own, up to its outermost element", () => {
  const page = makePage(fakeClock());
  page.run(between(ACTIONS, '// What carries a label', '/**\n * Captures comprehensive state'));
  const inside = (words, elements, more) => ({ isConnected: true, closest: () => null, innerText: 'x'.repeat(words), querySelectorAll: () => ({ length: elements }), ...more });
  const editor = inside(40, 6, { isContentEditable: true, parentElement: { isContentEditable: false } });
  const paragraph = inside(12, 1, { isContentEditable: true, parentElement: editor });
  const beside = (element, actionType) => {
    page.context.element = element;
    page.context.FSB._mcpSettleWindow = {};
    return page.run(`(() => { const state = { bodyTextLength: 100, elementCount: 50 }; notePageBesideControl(state, element, '${actionType}'); const { words, elements } = pageBesideControl.get(state); return [words, elements].join(); })()`);
  };
  assert.equal(beside(paragraph, 'type'), '60,44');
  assert.equal(beside(editor, 'pressEnter'), '60,44');
  assert.equal(beside(paragraph, 'click'), '100,50', 'a click may change what the field holds');
  assert.equal(beside(inside(40, 6, { isContentEditable: false }), 'type'), '100,50');
  assert.equal(beside(null, 'type'), '100,50');
});

// type_text's last wait and judgement in a field that may open a list, and in
// a plain one (`holds`: typedTextHolds has the text for its effect).
const TYPE_JUDGEMENT = between(ACTIONS, '      const textHolds = !(isRecipientField && looksLikeEmail)',
  '      if (!verification.verified) {\n        verification.verified = true;');

test('with adaptive waits type_text looks on for the list a field opens; a plain field answers on its text', async () => {
  const typed = async (listAt, { holds = false, settleWindow = ADAPTIVE } = {}) => {
    const clock = fakeClock();
    const page = makePage(clock);
    const from = clock.now;
    let changed = false;
    Object.assign(page.context, {
      isRecipientField: false, looksLikeEmail: false, element: {}, params: {}, finalCheck: 'lam', expectedValue: 'lam', preState: {}, lastVerification: null,
      typedTextHolds: () => holds, captureActionState: () => ({ changed }), pageBesideControl: new WeakMap(),
      verifyActionEffect: (_pre, post) => ({ verified: true, changes: { valueChanged: true, contentChanged: post.changed } })
    });
    page.context.FSB._mcpSettleWindow = { ...settleWindow, consumed: false };
    if (listAt !== null) clock.setTimeout(() => { changed = true; page.mutate(); }, listAt);
    await runUntil(clock, page.run(`(async () => {\n${TYPE_JUDGEMENT}\nreturn true; })()`));
    return clock.now - from;
  };
  assert.equal(await typed(30), 150);
  assert.equal(await typed(300), 420, 'after a pause for more keys');
  assert.equal(await typed(null), 450, 'no list: as long as before');
  assert.equal(await typed(300, { holds: true }), 100);
  assert.equal(await typed(300, { settleWindow: { minMs: 450 } }), 500);
});

test('an action that does not judge its effect looks on until the page shows it', async () => {
  const page = makePage(fakeClock());
  let looks = 0;
  Object.assign(page.context, { detectChanges: (_pre, post) => post, pageBesideControl: new WeakMap(), captureActionState: () => ({ contentChanged: looks >= 2 }) });
  page.run('fsbAwaitLateEffect = async () => ++looks <= 5');
  page.context.looks = 0;
  Object.defineProperty(page.context, 'looks', { get: () => looks, set: (value) => { looks = value; } });
  await page.run('fsbAwaitEffect({}, {}, "click")');
  assert.equal(looks, 2);
  looks = 0;
  await page.run('fsbAwaitEffect(null, {}, "click")');
  assert.equal(looks, 0, 'no state from before the action: no window, no second look');
  for (const [name, start, end] of [['a covered button', "clickDispatched = true;\n            element.click();", 'method: \'programmatic_click_obscured_fallback\''],
    ['a dropped file', '// 3. drop -- the actual file drop event', '// Check for success indicators']]) {
    assert.match(between(ACTIONS, start, end), /await fsbAwaitEffect\(preState, element, '(click|dropfile)'\);/, name);
  }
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
// `netQuiet: false` the module is not loaded at all. `parsed: false` is a page
// whose DOM is not parsed yet: Chrome keeps scripts back from it unless it is
// asked not to.
async function wrapFast({ answer, watch = null, netQuiet = true, page = plainPage, toolName = 'click', params = { selector: '#go' }, fast = true, parsed = true }) {
  const dispatcher = loadDispatcher();
  dispatcher._setChangeReportsEnabledForTest(true);
  dispatcher._setFastWaitsForTest(fast);
  const calls = [];
  global.chrome.scripting.executeScript = async (options) => {
    calls.push({ name: options.func.name, args: options.args });
    if (!parsed && !options.injectImmediately) return new Promise(() => {});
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

test('an action on a page that waits for one of its own files has its report, and no wait for the page', async () => {
  // A script that never comes keeps the DOM from being parsed. The report's
  // scripts were kept back with it, each for 750 ms, and there was no report.
  for (const fast of [true, false]) {
    const started = Date.now();
    const { response } = await wrapFast({
      answer: { success: true, _fsbSettled: true, _fsbSettledMs: 124 }, watch: fakeWatch().handle, parsed: false, fast
    });
    assert.ok(response.change_report, `adaptive waits ${fast}`);
    assert.ok(Date.now() - started < 400, `adaptive waits ${fast}: ${Date.now() - started} ms`);
  }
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
  assert.equal(settle.stillMs, 300, 'the quiet time from before, until the action has reached the page');
  assert.ok(settle.capMs > 400 && settle.capMs <= 450, String(settle.capMs));
  assert.ok(settle.deadline >= before + 500 && settle.deadline <= Date.now() + 500);
  assert.ok(response.change_report);
  assert.equal(watch.log.ended, 1);
});

// A watch on requests that begin and end at these times (ms from now), and a
// page whose stops each take the quiet time they ask for. Each stop reads the
// entries that the answers have brought by then.
function requestChain(requests, { replacedAt = Infinity } = {}) {
  const from = Date.now();
  const now = () => Date.now() - from;
  const log = { ended: 0 };
  const busy = () => requests.some(([begins, ends]) => begins <= now() && now() < ends);
  const handle = {
    seen: () => requests.filter(([begins]) => begins <= now()).length,
    busy,
    lastActivityAt: () => from + Math.max(-from, ...requests.flat().filter((at) => at <= now())),
    idle: async (deadlineAt) => {
      while (busy() && Date.now() < deadlineAt) await new Promise((resolve) => setTimeout(resolve, 2));
      return !busy();
    },
    end: () => { log.ended++; }
  };
  const page = async (name, args) => {
    if (name !== '_fsbHarvestStopInPage') return plainPage(name, args);
    if (args[1]?.quietMs) await new Promise((resolve) => setTimeout(resolve, args[1].quietMs));
    const entries = requests.filter(([, ends]) => ends <= now()).map((_, i) => ({ tagName: 'LI', textContent: `Answer ${i + 1}`, id: `a${i + 1}` }));
    return { ok: true, afterState: {}, settle_ms: 1, mutation_count: entries.length, ...(now() >= replacedAt ? { replaced: true } : {}),
      mutations: entries.map((node) => ({ type: 'childList', target: { tagName: 'UL' }, addedNodes: [node], removedNodes: [] })) };
  };
  return { handle, page, log };
}

// Runs a test of such a chain on a mocked clock, which stands still while the
// machine is busy. On the real one a stall of a few milliseconds was enough to
// miss the gap between two requests, or to start in the middle of the second.
async function onMockedClock(t, run) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const clock = { get now() { return Date.now(); }, step() { t.mock.timers.tick(1); return true; } };
    return await runUntil(clock, run());
  } finally {
    t.mock.timers.reset();
  }
}

const stopKinds = (calls) => calls.slice(1).map((call) => (call.args[1] === null ? 'plain' : call.args[1].drop ? 'drop' : 'wait'));

test('the answer to a request often starts the next, which is waited for in its turn', (t) => onMockedClock(t, async () => {
  const answer = { success: true, _fsbSettled: true, _fsbSettledMs: 124 };
  const two = requestChain([[0, 50], [60, 190]]);
  const { response, calls } = await wrapFast({ answer, watch: two.handle, page: two.page });
  assert.deepEqual(stopKinds(calls), ['wait', 'wait', 'drop']);
  assert.equal(response.change_report.nodes_added.length, 2, 'the entries both have brought');
  assert.equal(response.change_report.requests_pending, undefined);
  assert.equal(two.log.ended, 1);
  for (const call of calls.slice(1, 3)) {
    assert.equal(call.args[1].keep, true);
    assert.equal(call.args[1].stillMs, 120, 'the action has judged its own effect');
  }

  const one = requestChain([[0, 50]]);
  assert.deepEqual(stopKinds((await wrapFast({ answer: { ...answer }, watch: one.handle, page: one.page })).calls), ['wait', 'drop']);
  // An action that did not wait itself hears a request that begins late.
  const late = requestChain([[80, 160]]);
  const key = await wrapFast({ answer: { success: true }, watch: late.handle, page: late.page, toolName: 'press_key', params: { key: 'a' } });
  assert.deepEqual(stopKinds(key.calls), ['wait', 'wait', 'drop']);
  assert.equal(key.response.change_report.nodes_added.length, 1);
}));

test('a chain that outlasts the window is said to go on', (t) => onMockedClock(t, async () => {
  const answer = () => ({ success: true, _fsbSettled: true, _fsbSettledMs: 124 });
  // The second request is still running as the window ends: what the page
  // shows by then is read once more.
  const long = requestChain([[0, 60], [70, 900]]);
  const ended = await wrapFast({ answer: answer(), watch: long.handle, page: long.page });
  assert.deepEqual(stopKinds(ended.calls), ['wait', 'plain']);
  assert.equal(ended.response.change_report.requests_pending, true);
  assert.equal(ended.response.change_report.nodes_added.length, 1);
  // The third began while the page went quiet after the second.
  const third = requestChain([[0, 60], [65, 300], [305, 900]]);
  const more = await wrapFast({ answer: answer(), watch: third.handle, page: third.page });
  assert.deepEqual(stopKinds(more.calls), ['wait', 'wait', 'drop']);
  assert.equal(more.response.change_report.requests_pending, true);
  assert.equal(more.response.change_report.nodes_added.length, 2);
}));

test('a page that replaced the one the action was on is not waited for here', (t) => onMockedClock(t, async () => {
  const chain = requestChain([[0, 50], [60, 190]], { replacedAt: 40 });
  const { response, calls } = await wrapFast({ answer: { success: true, _fsbSettled: true, _fsbSettledMs: 124 }, watch: chain.handle, page: chain.page });
  assert.deepEqual(stopKinds(calls), ['wait']);
  assert.equal(response.change_report.requests_pending, undefined);
}));

test('on a page that never rests an action does not wait for quiet once more', async () => {
  const polled = () => fakeWatch({ busy: true, seen: 4, lastActivityAgo: 30, idle: false });
  const restless = await wrapFast({ answer: { success: true, _fsbSettled: true, _fsbSettledMs: 1004 }, watch: polled().handle });
  assert.deepEqual(stopKinds(restless.calls), ['plain']);
  assert.equal(restless.response.change_report.requests_pending, true);
  // One whose effect came at the very end of the window is no such page.
  const late = await wrapFast({ answer: { success: true, _fsbSettled: true, _fsbSettledMs: 575 }, watch: polled().handle });
  assert.equal(stopKinds(late.calls)[0], 'wait');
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
  assert.deepEqual(stopKinds(asked.calls), ['wait', 'drop']);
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
    respond: (tabId, requestId, headers) => emit(tabId, 'Network.responseReceived', { requestId, type: 'Fetch', response: { status: 200, headers } }),
    data: (tabId, requestId, encodedDataLength, dataLength = encodedDataLength) => emit(tabId, 'Network.dataReceived', { requestId, dataLength, encodedDataLength }),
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

// Chrome says loadingFinished once the page has read the answer. With
// Cache-Control: no-store an answer that the page never reads never ends.
test('an answer that has arrived whole is over, whether the page reads it or not', async () => {
  const rig = loadNetQuiet();
  try {
    const watch = await rig.netQuiet.watch(4);
    rig.start(4, 'a');
    rig.respond(4, 'a', { 'Content-Length': '11' });
    assert.equal(watch.busy(), true);
    rig.data(4, 'a', 4);
    assert.equal(watch.busy(), true, 'the rest is still to come');
    const idle = watch.idle(Date.now() + 5000);
    rig.data(4, 'a', 7);
    assert.equal(await idle, true);
    const endedAt = watch.lastActivityAt();
    await new Promise((resolve) => setTimeout(resolve, 5));
    rig.finish(4, 'a');
    assert.equal(watch.lastActivityAt(), endedAt, 'its end, when Chrome says it after all, is no news');

    // The length counts what was sent, as encodedDataLength does.
    rig.start(4, 'gzip');
    rig.respond(4, 'gzip', { 'content-length': '1958', 'content-encoding': 'gzip' });
    rig.data(4, 'gzip', 0, 13790);
    assert.equal(watch.busy(), true);
    rig.data(4, 'gzip', 1958, 0);
    assert.equal(watch.busy(), false);
    rig.start(4, 'empty');
    rig.respond(4, 'empty', { 'content-length': '0' });
    assert.equal(watch.busy(), false);

    // One that does not say how long it is ends when Chrome says so.
    rig.start(4, 'streamed');
    rig.respond(4, 'streamed', { 'transfer-encoding': 'chunked' });
    rig.data(4, 'streamed', 26);
    assert.equal(watch.busy(), true);
    rig.finish(4, 'streamed');
    assert.equal(watch.busy(), false);
    rig.respond(4, 'unknown', { 'content-length': '0' });
    rig.data(4, 'unknown', 5);
    assert.equal(watch.seen(), 4);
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
