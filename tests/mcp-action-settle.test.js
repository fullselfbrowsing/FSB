'use strict';

/**
 * How long an MCP action waits for the page to settle, and which late page
 * changes its change_report still sees.
 *
 * The page halves run here for real under a fake clock: the content script's
 * waitForPageStability (content/actions.js) and the change report's harvest
 * (ws/mcp-tool-dispatcher.js _fsbHarvestStartInPage, _fsbHarvestStopInPage,
 * _fsbWaitStableInPage). A click is dispatched at t = 0 and the page changes
 * once, at a chosen time; the change is in the report when it lands before
 * the harvest stops.
 *
 * Also covers the internal stage timer (fsbMcpStageTimings).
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
  between(DISPATCHER, 'function _fsbHarvestStopInPage(', '\n// Wait for DOM-stable'),
  between(DISPATCHER, 'function _fsbWaitStableInPage(', '\n// Resolve the buildChangeReport')
].join('\n');

// A clock whose timers run only when step() is called, in time order.
function fakeClock() {
  let now = 1000000;
  let seq = 0;
  const timers = new Map();
  const add = (fn, ms, every) => {
    const id = ++seq;
    timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn, every });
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
        if (!next || timer.at < next.at) { next = timer; nextId = id; }
      }
      if (!next) return false;
      now = next.at;
      if (next.every) next.at = now + next.every;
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

// A page with one body; mutate() changes it once, as every observer sees it.
function makePage(clock) {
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
      querySelector: () => null, querySelectorAll: () => []
    },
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
    run: (code) => vm.runInContext(code, context),
    mutate() {
      const records = [{ type: 'childList', target: body, addedNodes: [toast], removedNodes: [], attributeName: null, oldValue: null }];
      for (const observer of observers) if (observer.connected) observer.callback(records);
    }
  };
}

// Today's click: the content script's own wait (content/actions.js click),
// then the change report's second wait, then the stop. Times are from the
// click; changeAt is when the page changes, or null for never.
async function clickTimeline(changeAt) {
  const clock = fakeClock();
  const page = makePage(clock);
  const clickedAt = clock.now;
  page.run(`_fsbHarvestStartInPage(null, 'h', Date.now() + 750)`);
  if (changeAt !== null) clock.setTimeout(() => page.mutate(), changeAt);
  await runUntil(clock, page.run('waitForPageStability({ maxWait: 1000, stableTime: 200 })'));
  const contentDone = clock.now - clickedAt;
  await runUntil(clock, page.run('_fsbWaitStableInPage()'));
  const stoppedAt = clock.now - clickedAt;
  const stop = page.run(`_fsbHarvestStopInPage('h')`);
  return { contentDone, stoppedAt, seen: stop.mutation_count > 0 };
}

test('the content wait of a click lasts 300 ms on a still page: the network floor', async () => {
  const clock = fakeClock();
  const page = makePage(clock);
  const startedAt = clock.now;
  const result = await runUntil(clock, page.run('waitForPageStability({ maxWait: 1000, stableTime: 200 })'));
  assert.equal(clock.now - startedAt, 300);
  assert.equal(result.stable, true);
});

test('a click on a still page waits twice: the content script, then the change report', async () => {
  const timeline = await clickTimeline(null);
  assert.equal(timeline.contentDone, 300);
  assert.equal(timeline.stoppedAt, 650);
  assert.equal(timeline.seen, false);
});

for (const [changeAt, seen] of [[150, true], [400, true], [600, true], [800, false]]) {
  test(`a page change ${changeAt} ms after a click ${seen ? 'is' : 'is not'} in its change report`, async () => {
    const timeline = await clickTimeline(changeAt);
    assert.equal(timeline.seen, seen, JSON.stringify(timeline));
  });
}

// ---- stage timer ---------------------------------------------------------------------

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
  const dispatcher = loadDispatcher();
  dispatcher._setChangeReportsEnabledForTest(true);
  global.chrome.scripting.executeScript = async (options) => {
    if (options.func.name === '_fsbHarvestStartInPage') return [{ result: { ok: true, beforeState: { url: 'https://example.com/' } } }];
    if (options.func.name === '_fsbHarvestStopInPage') return [{ result: { ok: true, mutations: [], afterState: { url: 'https://example.com/' }, settle_ms: 1 } }];
    return [{ result: true }];
  };
  globalThis.fsbMcpStageTimings.clear();
  const response = await dispatcher.wrapWithChangeReport({
    toolName: 'click', tabId: 4, params: { selector: '#go' }, execute: async () => ({ success: true })
  });
  assert.ok(response.change_report);
  const [entry] = globalThis.fsbMcpStageTimings.recent(1);
  assert.equal(entry.kind, 'action');
  assert.equal(entry.name, 'click');
  for (const stage of ['tabUrl', 'harvestStart', 'execute', 'settle', 'stop', 'report', 'total']) {
    assert.equal(typeof entry.stages[stage], 'number', stage);
  }
});
