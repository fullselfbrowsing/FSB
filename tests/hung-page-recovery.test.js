'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const bridge = fs.readFileSync(path.join(__dirname, '../extension/ws/mcp-bridge-client.js'), 'utf8');
const dispatcher = fs.readFileSync(path.join(__dirname, '../extension/ws/mcp-tool-dispatcher.js'), 'utf8');
const background = readWorkerSource();

test('a hung page read returns a typed bounded error', async () => {
  const start = bridge.indexOf('  async _sendToContentScript(tabId, message) {');
  const end = bridge.indexOf('\n  async _handleGetTabs(', start);
  const method = bridge.slice(start, end).replace('12000);', '20);');
  const context = {
    sendMessageWithRetry: () => new Promise(() => {}),
    setTimeout, clearTimeout
  };
  const send = vm.runInNewContext(`({${method}})._sendToContentScript`, context);
  const result = await send(9, { action: 'readPage' });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE');
});

test('a hung mutation reports uncertain execution', async () => {
  const start = bridge.indexOf('  async _sendToContentScript(tabId, message) {');
  const end = bridge.indexOf('\n  async _handleGetTabs(', start);
  const method = bridge.slice(start, end).replace('12000);', '20);');
  const context = { sendMessageWithRetry: (_tabId, _message, _retries, options) => {
    options.onDeliveryState('dispatching');
    return new Promise(() => {});
  }, setTimeout, clearTimeout };
  const send = vm.runInNewContext(`({${method}})._sendToContentScript`, context);
  const result = await send(9, { action: 'executeAction', tool: 'click' });
  assert.equal(result.outcome, 'unknown');
  assert.equal(result.mayHaveExecuted, true);
});

test('navigation and close skip page-side change reports', () => {
  const wrapper = dispatcher.slice(dispatcher.indexOf('async function wrapWithChangeReport('),
    dispatcher.indexOf('\n// ', dispatcher.indexOf('async function wrapWithChangeReport(') + 20));
  assert.match(wrapper, /'navigate', 'close_tab'/);
  assert.match(wrapper, /return execute\(\)/);
});

test('an expired mutation is never sent after delayed page recovery', async () => {
  const start = background.indexOf('async function sendMessageWithRetry(');
  const end = background.indexOf('\n// Domain keyword map', start);
  let sent = 0;
  const context = {
    Date,
    chrome: { tabs: {
      get: async () => ({ url: 'https://example.com' }),
      sendMessage: async () => { sent++; return { success: true }; }
    } },
    checkContentScriptHealth: async () => true
  };
  const send = vm.runInNewContext(`${background.slice(start, end)}\nsendMessageWithRetry`, context);
  const result = await send(7, { action: 'executeAction', tool: 'click',
    _fsbDeadlineAt: Date.now() - 1 });
  assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE');
  assert.equal(result.mayHaveExecuted, false);
  assert.equal(sent, 0);
});

test('CDP lease watchdog releases a hung holder for the next tab operation', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../extension/utils/cdp-lease.js'), 'utf8');
  const timers = [];
  const context = {
    Map, Promise, Number, Error, TypeError,
    setTimeout(callback, delay) {
      const timer = { callback, delay, unref() {} };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { timer.cancelled = true; },
    module: { exports: {} }
  };
  context.globalThis = context;
  vm.runInNewContext(source, context);
  const lease = await context.module.exports.acquire(11);
  const next = context.module.exports.acquire(11);
  const watchdog = timers.find(timer => timer.delay === 20000);
  assert.ok(watchdog);
  watchdog.callback();
  const secondLease = await next;
  assert.equal(secondLease.tabId, 11);
  secondLease.release();
  lease.release();
});

function leaseContext() {
  const source = fs.readFileSync(path.join(__dirname, '../extension/utils/cdp-lease.js'), 'utf8');
  const timers = [];
  const context = {
    Map, Promise, Number, Error, TypeError,
    setTimeout(callback, delay) {
      const timer = { callback, delay, unref() {} };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { timer.cancelled = true; },
    module: { exports: {} }
  };
  context.globalThis = context;
  vm.runInNewContext(source, context);
  return { lease: context.module.exports, timers };
}

test('a holder that asks for a longer lease is not preempted at the default watchdog', async () => {
  const { lease, timers } = leaseContext();
  const capture = await lease.acquire(11, { holdMs: 40000 });
  assert.deepEqual(timers.map(timer => timer.delay), [40000]);
  const typing = lease.acquire(11, { holdMs: 65000 });
  capture.release();
  const handedOff = await typing;
  assert.equal(timers.filter(timer => !timer.cancelled && timer.delay !== 10000).at(-1).delay, 65000);
  handedOff.release();
});

test('long typing and hold verbs size their lease past the work they do', () => {
  const pick = (name, endMarker) => {
    const start = background.indexOf(`function ${name}(`);
    return background.slice(start, background.indexOf(endMarker, start));
  };
  const typingHold = vm.runInNewContext(
    `${pick('keyboardActionLeaseHoldMs', '\n}\n')}\n}\nkeyboardActionLeaseHoldMs`, { Number, Math, Array });
  const verbHold = vm.runInNewContext(
    `${pick('cdpToolLeaseHoldMs', '\n}\n')}\n}\ncdpToolLeaseHoldMs`, { Number });
  // typeWithKeys spends ~45ms a character at delay 30; 400 characters already pass 20s.
  assert.ok(typingHold('typeText', 'x'.repeat(400), undefined, 30) > 400 * 45 + 20000);
  assert.ok(typingHold('pressKeySequence', undefined, new Array(300).fill('a'), 50) > 300 * 60 + 20000);
  assert.equal(typingHold('pressKey', undefined, undefined, 50), 20150);
  assert.ok(verbHold({ holdMs: 30000 }) > 30000 + 20000 - 1);
  assert.ok(verbHold({ steps: 500, maxDelayMs: 40 }) > 500 * 40 + 20000);
  assert.equal(verbHold(undefined), 20000);
});

test('content-script hold and drag requests size their lease like the direct verbs', async () => {
  const pick = (name) => {
    const start = background.indexOf(`function ${name}(`);
    return background.slice(start, background.indexOf('\n}\n', start) + 3);
  };
  const acquired = [];
  const context = {
    Number,
    handleCDPInsertTextUnlocked() {},
    requireForegroundNativeInput: async () => {},
    FsbCdpLease: {
      acquire: async (tabId, options) => {
        acquired.push(options);
        return { release() {} };
      }
    }
  };
  const run = vm.runInNewContext(
    `async ${pick('withPagePointerInput')}\nasync ${pick('runLegacyCdpMessageWithLease')}\n${pick('cdpToolLeaseHoldMs')}\nrunLegacyCdpMessageWithLease`,
    context);
  const sender = { tab: { id: 4 } };
  await run(async () => {}, { x: 1, y: 2, holdMs: 30000 }, sender, () => {});
  await run(async () => {}, { startX: 0, startY: 0, endX: 9, endY: 9, steps: 500, maxDelayMs: 40 }, sender, () => {});
  await run(async () => {}, { x: 1, y: 2 }, sender, () => {});
  assert.ok(acquired[0].holdMs >= 30000 + 20000);
  assert.ok(acquired[1].holdMs > 500 * 40 + 20000);
  assert.equal(acquired[2].holdMs, 20000);
  assert.ok(acquired.every(options => options.timeoutMs === 10000));
});

function harvestPage() {
  const startAt = dispatcher.indexOf('function _fsbHarvestStartInPage(');
  const stopAt = dispatcher.indexOf('function _fsbHarvestStopInPage(');
  const source = dispatcher.slice(startAt, dispatcher.indexOf('\n// Page-context harvest stop', startAt))
    + dispatcher.slice(stopAt, dispatcher.indexOf('\n// Wait for DOM-stable', stopAt));
  const observers = [];
  const timers = [];
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; this.connected = false; observers.push(this); }
    observe() { this.connected = true; }
    disconnect() { this.connected = false; }
  }
  const root = { tagName: 'HTML', className: '', textContent: '', parentElement: null, getAttribute: () => null };
  const window = { location: { href: 'https://example.com/' } };
  const context = {
    window,
    document: {
      documentElement: root, title: 'Example', activeElement: null,
      querySelector: () => null, querySelectorAll: () => []
    },
    MutationObserver: FakeMutationObserver,
    Date, String,
    setTimeout(callback, delay) { const timer = { callback, delay }; timers.push(timer); return timer; },
    clearTimeout(timer) { if (timer) timer.cleared = true; }
  };
  const page = vm.runInNewContext(`${source}\n({ start: _fsbHarvestStartInPage, stop: _fsbHarvestStopInPage })`, context);
  return { page, window, observers, timers, root };
}

test('a change-report start that lands after the service worker gave up installs no observer', () => {
  const { page, window, observers } = harvestPage();
  const result = page.start(null, 'late', Date.now() - 1);
  assert.equal(result.ok, false);
  assert.equal(observers.length, 0);
  assert.equal(window.__fsbChangeReportHandles, undefined);
});

test('overlapping change-report harvests only stop their own observer', () => {
  const { page, window, observers } = harvestPage();
  assert.equal(page.start(null, 'a', Date.now() + 1000).ok, true);
  assert.equal(page.start(null, 'b', Date.now() + 1000).ok, true);
  page.stop('a');
  assert.equal(observers[0].connected, false);
  assert.equal(observers[1].connected, true);
  page.stop('b');
  assert.equal(observers[1].connected, false);
  assert.equal(Object.keys(window.__fsbChangeReportHandles).length, 0);
});

test('an unstopped change-report observer keeps bounded records and expires', () => {
  const { page, window, observers, timers, root } = harvestPage();
  page.start(null, 'orphan', Date.now() + 1000);
  const record = { type: 'attributes', attributeName: 'class', oldValue: '', target: root };
  observers[0].callback(new Array(6000).fill(record));
  const handle = window.__fsbChangeReportHandles.orphan;
  assert.equal(handle.mutations.length, 5000);
  assert.equal(handle.mutationCount, 6000);
  timers.find(timer => timer.delay === 120000).callback();
  assert.equal(observers[0].connected, false);
  assert.equal(window.__fsbChangeReportHandles.orphan, undefined);
});

// The mark FSB draws into the icon of the tab an agent works in (content/tab-glow.js)
// sits in the page's head and changes every beat. An agent must not read it as the page's doing.
test('a change report leaves out the mark on the tab\'s icon, and keeps what the page does to its icons', () => {
  const { page, observers, root } = harvestPage();
  const link = (attrs) => ({ tagName: 'LINK', className: '', textContent: '', getAttribute: (name) => attrs[name] ?? null });
  const mark = link({ rel: 'icon', 'data-fsb-overlay': 'tab-glow' });
  const aside = link({ rel: 'icon-aside', href: '/a.png' });
  const own = link({ rel: 'icon', href: '/a.png' });
  const nodes = (added, removed) => ({ type: 'childList', addedNodes: added, removedNodes: removed, target: root });
  const attr = (target, attributeName, oldValue) => ({ type: 'attributes', attributeName, oldValue, target });
  page.start(null, 'a', Date.now() + 1000);
  observers[0].callback([
    nodes([mark], []), attr(mark, 'href', 'data:1'), nodes([], [mark]),
    attr(aside, 'rel', 'icon'),        // the page's link set aside
    attr(own, 'rel', 'icon-aside'),    // and back in its place
    attr(own, 'rel', 'icon')           // both within one beat
  ]);
  assert.equal(page.stop('a').mutation_count, 0);
  page.start(null, 'b', Date.now() + 1000);
  observers[1].callback([
    attr(own, 'href', '/b.png'), attr(aside, 'href', '/b.png'), nodes([own], []), nodes([own, mark], []),
    attr(link({ rel: 'stylesheet' }), 'rel', 'preload'),
    { type: 'characterData', oldValue: 'x', target: { nodeType: 3 }, addedNodes: [], removedNodes: [] }
  ]);
  const stopped = page.stop('b');
  assert.deepEqual([stopped.mutation_count, stopped.mutations.length], [6, 6]);
});

test('a stopped change-report harvest reports the full mutation count', () => {
  const { page, observers, timers, root } = harvestPage();
  page.start(null, 'a', Date.now() + 1000);
  observers[0].callback(new Array(6000).fill({ type: 'attributes', attributeName: 'class', oldValue: '', target: root }));
  const stopped = page.stop('a');
  assert.equal(stopped.mutations.length, 5000);
  assert.equal(stopped.mutation_count, 6000);
  assert.equal(timers.find(timer => timer.delay === 120000).cleared, true);
});

test('a change-report start that times out queues the stop for its own token', async () => {
  const calls = [];
  const priorChrome = global.chrome;
  global.chrome = {
    tabs: { get: async (id) => ({ id, url: 'https://example.com/' }) },
    scripting: {
      executeScript(options) {
        calls.push(options);
        return options.func.name === '_fsbHarvestStartInPage'
          ? new Promise(() => {})
          : Promise.resolve([{ result: null }]);
      }
    },
    storage: { local: { get: (_key, callback) => callback({}) }, onChanged: { addListener() {} } }
  };
  try {
    const modulePath = require.resolve('../extension/ws/mcp-tool-dispatcher.js');
    delete require.cache[modulePath];
    const loaded = require(modulePath);
    loaded._setChangeReportsEnabledForTest(true);
    const response = await loaded.wrapWithChangeReport({
      toolName: 'click', tabId: 3, params: { selector: '#go' },
      execute: async () => ({ success: true })
    });
    assert.equal(response.success, true);
    assert.equal(response.change_report, undefined);
    assert.equal(calls[0].func.name, '_fsbHarvestStartInPage');
    assert.equal(calls[1].func.name, '_fsbHarvestStopInPage');
    assert.equal(calls[1].args[0], calls[0].args[1]);
    // The give-up timer can fire a moment before the wall-clock deadline set beside it.
    assert.ok(calls[0].args[2] <= Date.now() + 50);
  } finally {
    global.chrome = priorChrome;
  }
});

test('an injection that never settles does not pin the tab past its timeout', async () => {
  const start = background.indexOf('const contentScriptInjectionFlights = new Map();');
  const end = background.indexOf('\nasync function ensureContentScriptInjectedUnlocked', start);
  const source = background.slice(start, end).replace('12000', '20');
  let injections = 0;
  const context = {
    setTimeout,
    ensureContentScriptInjectedUnlocked: () => (++injections === 1 ? new Promise(() => {}) : Promise.resolve(true))
  };
  const ensure = vm.runInNewContext(`${source}\nensureContentScriptInjected`, context);
  const results = await Promise.allSettled([ensure(5), ensure(5)]);
  assert.equal(injections, 1);
  for (const result of results) {
    assert.equal(result.status, 'rejected');
    assert.equal(result.reason.code, 'PAGE_UNRESPONSIVE');
  }
  assert.equal(await ensure(5), true);
  assert.equal(injections, 2);
});

// A document that committed since the last ready signal cannot hold a content
// script, so probing it before the injection only spends timeouts. On Safari a
// send to a tab with no receiver does not fail fast, which left the overlay
// dark on a page an agent had just opened.
function unlockedInjection({ absent, failFirstInjection = false, loadWaitMs = 5000 }) {
  const start = background.indexOf('async function ensureContentScriptInjectedUnlocked(');
  const end = background.indexOf('\nfunction fsbTriggerObserveWatchdogName(', start);
  const loadWait = 'CONTENT_SCRIPT_LOAD_WAIT_MS = 5000';
  assert.ok(background.slice(start, end).includes(loadWait));
  const inject = background.indexOf('async function injectContentScripts(');
  const source = background.slice(inject, background.indexOf('\n}\n', inject) + 3)
    + background.slice(start, end).replace('1000 * Math.pow(2, attempt - 1)', '5')
      .replace(loadWait, `CONTENT_SCRIPT_LOAD_WAIT_MS = ${loadWaitMs}`);
  const events = [];
  let fileInjections = 0;
  const context = {
    Date, Math, setTimeout, setInterval, clearInterval,
    CONTENT_SCRIPT_FILES: ['content/init.js'],
    contentScriptPorts: new Map(),
    contentScriptReadyStatus: new Map(),
    contentScriptHealth: new Map(),
    contentScriptAbsentTabs: new Set(absent ? [9] : []),
    contentScriptDocumentCommits: new Map(),
    automationLogger: { logComm() {}, debug() {} },
    pageLoadWatcher: { pingContentScript: async () => false },
    checkContentScriptHealth: async () => {
      events.push('probe');
      return context.contentScriptReadyStatus.has(9);
    },
    chrome: {
      tabs: { get: async () => ({ id: 9, status: 'complete', url: 'https://example.com/' }) },
      runtime: {},
      scripting: { executeScript: async (details) => {
        if (!details.files) return;
        events.push('inject');
        if (failFirstInjection && ++fileInjections === 1) throw new Error('Frame was removed');
        // The injected script reports ready, as content/lifecycle.js does.
        context.contentScriptReadyStatus.set(9, { ready: true, timestamp: Date.now() });
      } }
    }
  };
  const ensure = vm.runInNewContext(`${source}\nensureContentScriptInjectedUnlocked`, context);
  return { ensure, events, context };
}

test('a freshly committed document is injected into without probing it first', async () => {
  const { ensure, events, context } = unlockedInjection({ absent: true });
  assert.equal(await ensure(9, 1), true);
  assert.deepEqual(events, ['inject', 'probe']);
  assert.equal(context.contentScriptAbsentTabs.has(9), false);
});

test('a document that may already hold a content script is still probed before injecting', async () => {
  const { ensure, events } = unlockedInjection({ absent: false });
  assert.equal(await ensure(9, 1), true);
  assert.deepEqual(events, ['probe', 'inject', 'probe']);
});

test('a caller that heard nothing listens gets the scripts at once, on a loading page too', async () => {
  const { ensure, events } = unlockedInjection({ absent: false });
  assert.equal(await ensure(9, 1, true), true);
  assert.deepEqual(events, ['inject'], 'no wait for the page, no probe before or after');
});

test('only the first attempt skips the probe after a failed injection', async () => {
  const { ensure, events } = unlockedInjection({ absent: true, failFirstInjection: true });
  assert.equal(await ensure(9, 2), true);
  assert.deepEqual(events, ['inject', 'probe', 'inject', 'probe']);
});

// Chrome has a tab count as loading again while its loaded page loads a frame
// it added (an embed, an ad), and while a click starts a download, and sends no
// "complete" after either. open_tab and navigate answer once the page has
// loaded and the overlay's injection starts then, so it often began in such a
// moment, waited out its five seconds, and held the first action on the page.
function loadingTab({ looks, page = () => ({ loaded: false, arrivedMs: 100, parsedMs: 0 }), platform = 'chrome', loadWaitMs }) {
  const fixture = unlockedInjection({ absent: true, loadWaitMs });
  const { context, events } = fixture;
  const listeners = new Set();
  let looked = 0;
  context.clearTimeout = clearTimeout;
  context.FsbPlatform = { id: platform };
  context.chrome.tabs = {
    get: async () => ({ id: 9, url: 'https://example.com/', ...looks(looked++) }),
    onUpdated: { addListener: (listener) => listeners.add(listener), removeListener: (listener) => listeners.delete(listener) }
  };
  const inject = context.chrome.scripting.executeScript;
  context.chrome.scripting.executeScript = async (details) => {
    if (details.files || !/arrivedMs/.test(String(details.func))) return inject(details);
    events.push('ask');
    assert.deepEqual([...details.target.frameIds], [0], 'only the main frame is asked');
    return [{ result: await page() }];
  };
  fixture.listeners = listeners;
  fixture.complete = (tabId = 9) => [...listeners].forEach((listener) => listener(tabId, { status: 'complete' }));
  fixture.run = async () => {
    const started = Date.now();
    const answer = await fixture.ensure(9, 1);
    assert.equal(listeners.size, 0, 'the listener is taken off again');
    return { answer, ms: Date.now() - started };
  };
  return fixture;
}

test('a loaded page is injected into at once while a frame in it loads', async () => {
  const tab = loadingTab({ looks: () => ({ status: 'loading' }), page: () => ({ loaded: true, arrivedMs: 90, parsedMs: 40 }) });
  const { answer, ms } = await tab.run();
  assert.equal(answer, true);
  assert.deepEqual(tab.events, ['ask', 'inject', 'probe']);
  assert.ok(ms < 150, `took ${ms} ms`);
});

test('a tab on its way to another page is waited for, and the page it leaves is not asked', async () => {
  let committed = false;
  const tab = loadingTab({
    looks: () => (committed ? { status: 'loading' } : { status: 'loading', pendingUrl: 'https://example.com/next' }),
    page: () => ({ loaded: committed, arrivedMs: 9000, parsedMs: 9000 })
  });
  setTimeout(() => { committed = true; tab.complete(); }, 60);
  const { answer, ms } = await tab.run();
  assert.equal(answer, true);
  assert.deepEqual(tab.events, ['inject', 'probe']);
  assert.ok(ms >= 50, `the page it leaves was taken for its page after ${ms} ms`);
  assert.ok(ms < 190, `the event ends the wait at once, not the next look: ${ms} ms`);
});

test("another tab's load does not end the wait", async () => {
  const tab = loadingTab({ looks: () => ({ status: 'loading' }) });
  setTimeout(() => tab.complete(8), 20);
  setTimeout(() => tab.complete(9), 90);
  const { ms } = await tab.run();
  assert.ok(ms >= 80, `ended after ${ms} ms`);
});

test('a load that ends without an event ends the wait at the next look', async () => {
  // What a click that starts a download does to its tab.
  const tab = loadingTab({ looks: (nth) => (nth < 3 ? { status: 'loading', pendingUrl: 'https://example.com/file.csv' } : { status: 'complete' }) });
  const { answer, ms } = await tab.run();
  assert.equal(answer, true);
  assert.deepEqual(tab.events, ['inject', 'probe']);
  assert.ok(ms < 1000, `took ${ms} ms`);
});

test('a page whose load does not end is injected into two seconds after its DOM was parsed', async () => {
  let parsedMs = 1700;
  const tab = loadingTab({ looks: () => ({ status: 'loading' }), page: () => { parsedMs += 200; return { loaded: false, arrivedMs: parsedMs + 300, parsedMs }; } });
  const { answer, ms } = await tab.run();
  assert.equal(answer, true);
  // 1,900 ms is too soon, 2,100 ms is not.
  assert.deepEqual(tab.events, ['ask', 'ask', 'inject', 'probe']);
  assert.ok(ms < 1000, `took ${ms} ms`);
});

test('a page that arrived five seconds ago is not waited for again', async () => {
  // open_tab and navigate answer then, and the injection that follows them
  // counts from the same moment. A script that never comes keeps the page's
  // DOM from being parsed.
  const tab = loadingTab({ looks: () => ({ status: 'loading' }), page: () => ({ loaded: false, arrivedMs: 5010, parsedMs: 0 }) });
  const { answer, ms } = await tab.run();
  assert.equal(answer, true);
  assert.deepEqual(tab.events, ['ask', 'inject', 'probe']);
  assert.ok(ms < 150, `took ${ms} ms`);
});

test('a page that is not parsed, or does not answer, is given up on at the limit', async () => {
  for (const page of [() => ({ loaded: false, arrivedMs: 100, parsedMs: 0 }), () => { throw new Error('Cannot access contents of the page.'); }]) {
    const tab = loadingTab({ looks: () => ({ status: 'loading' }), page, loadWaitMs: 300 });
    const { answer, ms } = await tab.run();
    assert.equal(answer, true);
    assert.deepEqual(tab.events.slice(-2), ['inject', 'probe']);
    assert.ok(ms >= 290 && ms < 900, `took ${ms} ms`);
  }
});

test('in Safari, which reports no pendingUrl, the status alone ends the wait', async () => {
  const tab = loadingTab({
    looks: (nth) => ({ status: nth < 3 ? 'loading' : 'complete' }),
    page: () => ({ loaded: true, arrivedMs: 9000, parsedMs: 9000 }),
    platform: 'safari'
  });
  const { answer, ms } = await tab.run();
  assert.equal(answer, true);
  assert.deepEqual(tab.events, ['inject', 'probe'], 'the page may be one the tab is leaving, so it is not asked');
  assert.ok(ms >= 190, `took ${ms} ms`);
});

// A call that follows a navigation closely shares the injection that was under
// way for the document before it. That injection waited a second or more for a
// ready signal its document could no longer send and answered false, and the
// call then failed its send and slept through a retry backoff: two to three
// seconds for a click on a page that had just loaded. webNavigation.onCommitted
// counts the tab's documents, which is how the loop is told.
function leavingDocument({ leaves, onInject }) {
  const fixture = unlockedInjection({ absent: true });
  const { context, events } = fixture;
  // What webNavigation.onCommitted does for the tab's new document.
  fixture.commit = () => {
    context.contentScriptReadyStatus.delete(9);
    context.contentScriptAbsentTabs.add(9);
    context.contentScriptDocumentCommits.set(9, (context.contentScriptDocumentCommits.get(9) || 0) + 1);
  };
  fixture.injections = 0;
  fixture.intervals = [];
  context.setInterval = (callback, ms) => { fixture.intervals.push(ms); return setInterval(callback, ms); };
  context.chrome.scripting.executeScript = async (details) => {
    if (!details.files) return;
    events.push('inject');
    const nth = ++fixture.injections;
    if (leaves(nth)) return onInject(fixture, nth);
    context.contentScriptReadyStatus.set(9, { ready: true, timestamp: Date.now() });
  };
  return fixture;
}

test('a document that left during its injection is followed, not waited out', async () => {
  const fixture = leavingDocument({
    leaves: (nth) => nth === 1,
    onInject: ({ commit }) => { commit(); }
  });
  const started = Date.now();
  // One attempt allowed: following the tab to its new document uses none up.
  assert.equal(await fixture.ensure(9, 1), true);
  // The new document is probed first: an injection sent just as it committed
  // may have landed in it.
  assert.deepEqual(fixture.events, ['inject', 'probe', 'inject', 'probe']);
  assert.ok(Date.now() - started < 500, 'the ready wait of the document that left is not sat out');
  assert.equal(fixture.context.contentScriptAbsentTabs.has(9), false);
});

test('the new document stays marked as holding no content script while the old injection ends', async () => {
  let seenAfterCommit = null;
  const fixture = leavingDocument({
    leaves: (nth) => nth === 1,
    onInject: ({ commit }) => { commit(); }
  });
  const probe = fixture.context.checkContentScriptHealth;
  fixture.context.checkContentScriptHealth = async (...args) => {
    // checkContentScriptHealth answers at once for such a tab; without the
    // mark it waits a second for a port.
    if (seenAfterCommit === null) seenAfterCommit = fixture.context.contentScriptAbsentTabs.has(9);
    return probe(...args);
  };
  assert.equal(await fixture.ensure(9, 1), true);
  assert.equal(seenAfterCommit, true);
});

test('a document that leaves during the ready wait ends the wait', async () => {
  const fixture = leavingDocument({
    leaves: (nth) => nth === 1,
    onInject: ({ commit }) => { setTimeout(commit, 25); }
  });
  const started = Date.now();
  assert.equal(await fixture.ensure(9, 1), true);
  assert.deepEqual(fixture.events, ['inject', 'probe', 'inject', 'probe']);
  assert.ok(Date.now() - started < 500);
});

test('an injection that fails because its document left starts over without the backoff', async () => {
  const fixture = leavingDocument({
    leaves: (nth) => nth === 1,
    onInject: ({ commit }) => {
      commit();
      throw new Error('Frame with ID 0 was removed.');
    }
  });
  const waits = [];
  fixture.context.setTimeout = (callback, ms) => { waits.push(ms); return setTimeout(callback, ms); };
  assert.equal(await fixture.ensure(9, 1), true);
  assert.deepEqual(fixture.events, ['inject', 'probe', 'inject', 'probe']);
  assert.deepEqual(waits, [], 'no retry backoff, and the one attempt was not used up');
});

test('a tab that keeps changing documents does not hold the injection forever', async () => {
  const fixture = leavingDocument({
    leaves: () => true,
    onInject: ({ commit }) => { commit(); }
  });
  assert.equal(await fixture.ensure(9, 1), false);
  assert.equal(fixture.injections, 4, 'three document changes are followed, the fourth is not');
});

test('an injection that fails on a document still there keeps what was known of it', async () => {
  const fixture = leavingDocument({
    leaves: () => true,
    onInject: () => { throw new Error('Cannot access contents of the page.'); }
  });
  await assert.rejects(fixture.ensure(9, 1), /Failed to inject content script after 1 attempts/);
  assert.equal(fixture.injections, 1);
  assert.equal(fixture.context.contentScriptAbsentTabs.has(9), true);
});

test('a ready signal that is already there is not waited for', async () => {
  const fixture = leavingDocument({ leaves: () => false });
  assert.equal(await fixture.ensure(9, 1), true);
  assert.deepEqual(fixture.intervals, [], 'no poll was started');
});

test('a ready signal still to come is looked for every few milliseconds', async () => {
  const fixture = leavingDocument({
    leaves: (nth) => nth === 1,
    onInject: ({ context }) => {
      setTimeout(() => context.contentScriptReadyStatus.set(9, { ready: true, timestamp: Date.now() }), 15);
    }
  });
  assert.equal(await fixture.ensure(9, 1), true);
  assert.equal(fixture.intervals.length, 1);
  // A 100 ms poll made every injection take 100 ms.
  assert.ok(fixture.intervals[0] <= 20, `polled every ${fixture.intervals[0]} ms`);
});

// injectContentScripts on a page in the given state. As in Chrome, the page
// runs the injected function, and executeScript waits for what it returns.
function pageInjection(page) {
  const start = background.indexOf('async function injectContentScripts(');
  const source = background.slice(start, background.indexOf('\n}\n', start) + 3);
  const injected = [];
  const listeners = [];
  const context = {
    CONTENT_SCRIPT_FILES: ['content/init.js'],
    contentScriptAbsentTabs: new Set([9]),
    contentScriptDocumentCommits: new Map(),
    window: {},
    document: { ...page, addEventListener: (type, listener) => listeners.push({ type, listener }) },
    chrome: { scripting: { executeScript: async (details) => {
      if (details.func) return [{ result: await details.func() }];
      injected.push(...details.files);
    } } }
  };
  const inject = vm.runInNewContext(`${source}\ninjectContentScripts`, context);
  return { inject, injected, listeners, context };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('a loaded page without a body, such as an SVG file, gets the scripts at once', async () => {
  for (const readyState of ['interactive', 'complete']) {
    const { inject, injected, listeners, context } = pageInjection({ body: null, readyState });
    inject(9);
    await settle();
    assert.deepEqual(injected, ['content/init.js'], readyState);
    assert.equal(listeners.length, 0, 'nothing left to wait for');
    assert.equal(context.contentScriptAbsentTabs.has(9), false);
  }
});

test('a page that has only begun to load gets the scripts once it is parsed', async () => {
  const { inject, injected, listeners } = pageInjection({ body: null, readyState: 'loading' });
  const done = inject(9);
  await settle();
  assert.deepEqual(injected, [], 'no body to work with yet');
  assert.deepEqual(listeners.map((entry) => entry.type), ['DOMContentLoaded']);
  listeners[0].listener();
  await done;
  assert.deepEqual(injected, ['content/init.js']);
});

test('a page that is still loading but has its body does not wait', async () => {
  const { inject, injected, listeners } = pageInjection({ body: {}, readyState: 'loading' });
  inject(9);
  await settle();
  assert.deepEqual(injected, ['content/init.js']);
  assert.equal(listeners.length, 0);
});

// sendMessageWithRetry checks health before every action. On a document that
// just committed, the check used to wait a second for a port that cannot
// come, then probe twice half a second apart, before the injection. Timers
// here are recorded and fire only when the test (or drain) fires them.
// The send helpers the probes use, defined after sendMessageWithRetry.
function sendHelpersSource() {
  const start = background.indexOf('async function fsbSendToMainFrame(');
  const end = background.indexOf('\n// Domain keyword map: ordered array', start);
  assert.ok(start >= 0 && end > start, 'fsbSendToMainFrame slice');
  return background.slice(start, end);
}

// safari: the Safari build, whose empty answers are asked again through the
// page; direct() answers that call (scripting.executeScript).
function healthCheck({ absent = true, port = null, answer, safari = false, direct = null }) {
  const start = background.indexOf('async function checkContentScriptHealth(');
  const end = background.indexOf('\n// Wait for content script to be ready before starting automation', start);
  assert.ok(start >= 0 && end > start, 'checkContentScriptHealth slice');
  const timers = [];
  const sends = [];
  const directCalls = [];
  const context = {
    ...(safari ? { FsbPlatform: { id: 'safari', caps: { cdp: false } } } : {}),
    Date, Promise,
    CONTENT_SCRIPT_ABSENT_PROBE_MS: 300,
    contentScriptPorts: new Map(port ? [[9, port]] : []),
    contentScriptAbsentTabs: new Set(absent ? [9] : []),
    contentScriptHealth: new Map(),
    automationLogger: { debug() {}, logComm() {} },
    debugLog() {},
    setTimeout(fn, ms) { const timer = { fn, ms, fired: false, cleared: false }; timers.push(timer); return timer; },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
    chrome: { tabs: {
      get: async () => ({ id: 9, url: 'https://example.com/' }),
      sendMessage(tabId, message, options) {
        sends.push({ tabId, action: message.action, frameId: options && options.frameId });
        return answer();
      }
    }, scripting: {
      async executeScript(details) {
        directCalls.push({ target: details.target, world: details.world, request: details.args[0] });
        return [{ frameId: 0, result: direct ? await direct(details.args[0]) : { __fsbNoDirectHandler: true } }];
      }
    } }
  };
  const check = vm.runInNewContext(`${background.slice(start, end)}\n${sendHelpersSource()}\ncheckContentScriptHealth`, context);
  // Runs the check to its end, firing each pending timer in turn.
  const drain = async (promise) => {
    let done = false;
    let value;
    promise.then((result) => { done = true; value = result; });
    for (let i = 0; i < 100 && !done; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      const next = timers.find((timer) => !timer.fired && !timer.cleared);
      if (!done && next) { next.fired = true; next.fn(); }
    }
    assert.equal(done, true, 'the health check finished');
    return value;
  };
  return { check, drain, timers, sends, directCalls, context };
}

const noReceiver = () => Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));

test('a document known to hold no content script gets one probe, without the port wait', async () => {
  const { check, timers, sends, context } = healthCheck({ answer: noReceiver });
  assert.equal(await check(9), false);
  assert.deepEqual(sends, [{ tabId: 9, action: 'healthCheck', frameId: 0 }]);
  assert.deepEqual(timers.map((timer) => [timer.ms, timer.cleared]), [[300, true]]);
  assert.equal(context.contentScriptHealth.get(9).healthy, false);
  assert.equal(context.contentScriptAbsentTabs.has(9), true, 'the injection still follows');
});

test('a page the back/forward cache restored answers the probe and keeps its content script', async () => {
  const { check, sends, context } = healthCheck({ answer: async () => ({ success: true, healthy: true }) });
  assert.equal(await check(9), true);
  assert.equal(sends.length, 1);
  assert.equal(context.contentScriptHealth.get(9).healthy, true);
  assert.equal(context.contentScriptAbsentTabs.has(9), false, 'an answer counts as reporting in');
});

test('a probe that is never answered, as on Safari, ends at the short timeout', async () => {
  const { check, timers } = healthCheck({ answer: () => new Promise(() => {}) });
  const pending = check(9);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 300);
  timers[0].fn();
  assert.equal(await pending, false);
});

test('an empty answer is not taken for a content script', async () => {
  const { check } = healthCheck({ answer: async () => undefined });
  assert.equal(await check(9), false);
});

// Safari answered every message to a stuck page with nothing while its
// content script ran. Without asking the page itself, the health probe failed
// and every action re-injected the content script.
test('in Safari an empty probe answer is asked again through the page, which keeps its content script', async () => {
  const { check, drain, sends, directCalls, context } = healthCheck({
    absent: false, safari: true, answer: async () => undefined,
    direct: async (request) => (request.action === 'healthCheck' ? { success: true, healthy: true } : null)
  });
  assert.equal(await drain(check(9)), true);
  assert.equal(sends.length, 1, 'one probe');
  assert.equal(directCalls.length, 1, 'asked once through the page');
  assert.deepEqual(JSON.parse(JSON.stringify(directCalls[0].target)), { tabId: 9, frameIds: [0] });
  assert.equal(directCalls[0].world, 'ISOLATED');
  assert.equal(typeof directCalls[0].request._fsbDeliveryId, 'string');
  assert.equal(context.contentScriptHealth.get(9).healthy, true);
});

test('in Safari a page with no handler fails the probe, so the content script is injected', async () => {
  const { check, drain, directCalls } = healthCheck({ absent: false, safari: true, answer: async () => undefined });
  assert.equal(await drain(check(9)), false);
  assert.equal(directCalls.length, 2, 'each probe asked the page');
});

test('Chrome never asks the page directly after an empty probe answer', async () => {
  const { check, drain, directCalls } = healthCheck({ absent: false, answer: async () => undefined });
  assert.equal(await drain(check(9)), false);
  assert.equal(directCalls.length, 0);
});

test('a fresh port still answers without any probe', async () => {
  const { check, sends } = healthCheck({ absent: true, port: { lastHeartbeat: Date.now() }, answer: noReceiver });
  assert.equal(await check(9), true);
  assert.equal(sends.length, 0);
});

test('a document not known to be new keeps the port wait and both probes', async () => {
  const { check, drain, timers, sends } = healthCheck({ absent: false, answer: noReceiver });
  assert.equal(await drain(check(9)), false);
  assert.equal(sends.length, 2);
  const waits = timers.map((timer) => timer.ms);
  assert.equal(waits[0], 1000, 'the port wait');
  assert.ok(waits.includes(500), 'the pause between probes');
});

// An answer that is not an object is never a success (_sendToContentScript).
async function sendWithAnswer(message, answer, { safari = false } = {}) {
  const start = bridge.indexOf('  async _sendToContentScript(tabId, message) {');
  const end = bridge.indexOf('\n  async _handleGetTabs(', start);
  const context = {
    sendMessageWithRetry: async (_tabId, _message, _retries, options) => {
      options.onDeliveryState('dispatching');
      return answer;
    },
    setTimeout, clearTimeout
  };
  if (safari) context.FsbPlatform = { id: 'safari' };
  context.globalThis = context;
  const send = vm.runInNewContext(`({${bridge.slice(start, end)}})._sendToContentScript`, context);
  return send(9, message);
}

test('an empty answer to a mutation is an unknown outcome, never a success', async () => {
  for (const answer of [undefined, null, '', true]) {
    const result = await sendWithAnswer({ action: 'executeAction', tool: 'click' }, answer);
    assert.equal(result.success, false, JSON.stringify(answer));
    assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE');
    assert.equal(result.outcome, 'unknown');
    assert.equal(result.mayHaveExecuted, true);
    assert.match(result.error, /answered with nothing/);
  }
});

test('an empty answer to a read fails, and in Safari it says to refresh or restart Safari', async () => {
  const read = await sendWithAnswer({ action: 'readPage' }, undefined);
  assert.equal(read.success, false);
  assert.equal(read.errorCode, 'PAGE_UNRESPONSIVE');
  assert.equal('outcome' in read, false);
  const sheet = await sendWithAnswer({ action: 'executeAction', tool: 'readsheet' }, undefined, { safari: true });
  assert.equal(sheet.outcome, 'failed');
  assert.equal(sheet.mayHaveExecuted, false);
  assert.match(sheet.error, /did not receive the request/);
  assert.match(sheet.error, /refresh/);
  assert.match(sheet.error, /quit and reopen Safari/);
  const answered = await sendWithAnswer({ action: 'readPage' }, { success: true, text: 'Hello' });
  assert.deepEqual(answered, { success: true, text: 'Hello' });
});

// Drops the vm realm's prototypes before a deepEqual.
const plainOf = (value) => JSON.parse(JSON.stringify(value));

// content/messaging.js: the handler the service worker calls through the
// page, and the delivery ids that keep a message from running twice.
function directMessaging() {
  const messaging = fs.readFileSync(path.join(__dirname, '../extension/content/messaging.js'), 'utf8');
  const slice = (from, to) => {
    const start = messaging.indexOf(from);
    const end = messaging.indexOf(to, start);
    assert.ok(start >= 0 && end > start, from);
    return messaging.slice(start, end);
  };
  const claims = slice('  // Answers by delivery id', '  // Named message handler function');
  const head = slice('  function handleBackgroundMessage(request, sender, sendResponse) {', '\n\n    // Store sessionId');
  const direct = slice('  globalThis.__fsbDirectMessage = ', '\n  // ============================================================================\n  // EXPORT TO NAMESPACE');
  const runs = [];
  // The handler's first line asks whether this document is a frame (#223: a
  // frame answers only what is sent to it by name). This one is the page.
  const context = { runs, isInIframe: false };
  context.globalThis = context;
  // The real first lines of handleBackgroundMessage, then a stand-in body:
  // an action answers on a later turn, 'quiet' never answers.
  vm.runInNewContext(`${claims}${head}
    runs.push(request.action);
    if (request.action === 'quiet') return true;
    if (request.action === 'executeAction') {
      Promise.resolve().then(() => sendResponse({ success: true, clicked: request.params.selector }));
      return true;
    }
    sendResponse({ success: true, healthy: true });
    return true;
  }
${direct}
this.handle = handleBackgroundMessage;`, context);
  return context;
}

test('a message asked for directly runs through the handler and resolves with its answer', async () => {
  const page = directMessaging();
  assert.deepEqual(plainOf(await page.__fsbDirectMessage({ action: 'healthCheck', _fsbDeliveryId: 'a' })), { success: true, healthy: true });
  assert.deepEqual(plainOf(await page.__fsbDirectMessage({ action: 'executeAction', params: { selector: '#go' }, _fsbDeliveryId: 'b' })),
    { success: true, clicked: '#go' });
  assert.deepEqual(page.runs, ['healthCheck', 'executeAction']);
});

test('a message that already arrived is not carried out again when asked for directly', async () => {
  const page = directMessaging();
  const request = { action: 'executeAction', params: { selector: '#buy' }, _fsbDeliveryId: 'once' };
  const lost = [];
  assert.equal(page.handle(request, {}, (response) => lost.push(response)), true);
  assert.deepEqual(plainOf(await page.__fsbDirectMessage(request)), { success: true, clicked: '#buy' });
  assert.deepEqual(page.runs, ['executeAction'], 'run once');
  // A second instance of the script (left by a re-injection) leaves it alone.
  assert.equal(page.handle(request, {}, () => assert.fail('answered twice')), false);
  assert.deepEqual(page.runs, ['executeAction']);
});

test('without a delivery id every handler runs as before, and only 20 answers are kept', async () => {
  const page = directMessaging();
  page.handle({ action: 'healthCheck' }, {}, () => {});
  page.handle({ action: 'healthCheck' }, {}, () => {});
  assert.deepEqual(page.runs, ['healthCheck', 'healthCheck']);
  for (let i = 0; i < 25; i++) page.handle({ action: 'healthCheck', _fsbDeliveryId: `id-${i}` }, {}, () => {});
  assert.equal(page.__fsbDeliveries.size, 20);
  assert.equal(page.__fsbDeliveries.has('id-0'), false);
  assert.equal(page.__fsbDeliveries.has('id-24'), true);
});

test('a handler that never answers leaves the direct call pending for the caller to time out', async () => {
  const page = directMessaging();
  let settled = false;
  page.__fsbDirectMessage({ action: 'quiet', _fsbDeliveryId: 'q' }).then(() => { settled = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
});

test('an undelivered mutation is reported as not executed', async () => {
  const start = bridge.indexOf('  async _sendToContentScript(tabId, message) {');
  const end = bridge.indexOf('\n  async _handleGetTabs(', start);
  const context = {
    sendMessageWithRetry: async () => {
      throw { message: 'Failed after 3 attempts: Could not establish connection. Receiving end does not exist.' };
    },
    setTimeout, clearTimeout
  };
  const send = vm.runInNewContext(`({${bridge.slice(start, end)}})._sendToContentScript`, context);
  const result = await send(9, { action: 'executeAction', tool: 'click' });
  assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE');
  assert.equal(result.outcome, 'failed');
  assert.equal(result.mayHaveExecuted, false);
});

test('a direct send that loses its port after dispatch stays uncertain', async () => {
  const start = bridge.indexOf('  async _sendToContentScript(tabId, message) {');
  const end = bridge.indexOf('\n  async _handleGetTabs(', start);
  const chrome = { runtime: {}, tabs: {
    sendMessage(_tabId, _message, _options, callback) {
      chrome.runtime.lastError = { message: 'The message port closed before a response was received.' };
      callback();
      delete chrome.runtime.lastError;
    }
  } };
  const context = { ensureContentScriptInjected: async () => true, chrome, Date, setTimeout, clearTimeout };
  const send = vm.runInNewContext(`({${bridge.slice(start, end)}})._sendToContentScript`, context);
  const result = await send(9, { action: 'executeAction', tool: 'click' });
  assert.equal(result.outcome, 'unknown');
  assert.equal(result.mayHaveExecuted, true);
});

test('a direct send to a closed tab is reported as not delivered', async () => {
  const start = bridge.indexOf('  async _sendToContentScript(tabId, message) {');
  const end = bridge.indexOf('\n  async _handleGetTabs(', start);
  const chrome = { runtime: {}, tabs: {
    sendMessage(_tabId, _message, _options, callback) {
      chrome.runtime.lastError = { message: 'No tab with id: 9.' };
      callback();
      delete chrome.runtime.lastError;
    }
  } };
  const context = { ensureContentScriptInjected: async () => true, chrome, Date, setTimeout, clearTimeout };
  const send = vm.runInNewContext(`({${bridge.slice(start, end)}})._sendToContentScript`, context);
  const result = await send(9, { action: 'executeAction', tool: 'click' });
  assert.equal(result.outcome, 'failed');
  assert.equal(result.mayHaveExecuted, false);
});

// The autopilot's click on a link in Safari, from ai/tool-executor.js through
// sendMessageWithRetry. Safari never answers the message of a page that is gone,
// and the click used to wait out the loop's 150 s. Timers run on a clock of
// the test's own.
function safariClick() {
  const start = background.indexOf('async function sendMessageWithRetry(');
  const end = background.indexOf('\n// Domain keyword map', start);
  let now = Date.now();
  let nextId = 0;
  const timers = new Map();
  const committed = new Set();
  const Clock = class extends Date { static now() { return now; } };
  const chrome = {
    tabs: { get: async () => ({ url: 'https://shop.example/list' }), sendMessage: () => new Promise(() => {}) },
    webNavigation: { onCommitted: { addListener: (fn) => committed.add(fn), removeListener: (fn) => committed.delete(fn) } }
  };
  const context = {
    Date: Clock, Math, chrome,
    FsbPlatform: { id: 'safari', caps: { cdp: false } },
    checkContentScriptHealth: async () => true,
    ensureContentScriptInjected: async () => true,
    classifyFailure: () => 'communication',
    FAILURE_TYPES: { BF_CACHE: 'bf_cache', COMMUNICATION: 'communication' },
    contentScriptHealth: new Map(),
    automationLogger: { logComm() {}, logRecovery() {}, logTiming() {}, debug() {} },
    setTimeout(fn, delay) { const id = ++nextId; timers.set(id, { fn, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); }
  };
  const send = vm.runInNewContext(`${background.slice(start, end)}\nsendMessageWithRetry`, context);
  return {
    async run(work) {
      Object.assign(globalThis, { FsbPlatform: context.FsbPlatform, sendMessageWithRetry: send, chrome });
      try { return await work(); }
      finally { for (const name of ['FsbPlatform', 'sendMessageWithRetry', 'chrome']) delete globalThis[name]; }
    },
    pass(milliseconds) {
      now += milliseconds;
      for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.fn(); }
    },
    commit: (url) => [...committed].forEach((fn) => fn({ tabId: 7, frameId: 0, url })),
    watching: () => committed.size
  };
}

test('Safari: a click that opens a page ends once the page is there, however slow it is', async () => {
  const { executeTool } = require('../extension/ai/tool-executor.js');
  for (const seconds of [1, 40]) {
    const page = safariClick();
    await page.run(async () => {
      let result = null;
      const click = executeTool('click', { selector: '#next' }, 7).then((value) => { result = value; });
      await settle();
      await settle();
      assert.equal(page.watching(), 1, 'the click waits for an answer or a new page');
      page.pass(seconds * 1000);
      await settle();
      assert.equal(result, null, 'still waiting');
      page.commit('https://shop.example/item');
      await Promise.race([click, new Promise((resolve) => setTimeout(resolve, 500))]);
      assert.ok(result, `the page came after ${seconds} s and ended the wait`);
      assert.equal(result.success, false);
      assert.equal(result.result.outcome, 'unknown', 'the loop then looks at the address');
      assert.equal(result.result.mayHaveExecuted, true);
      assert.equal(page.watching(), 0);
    });
  }
});

test('a send to a closed tab is not reported as possibly executed', async () => {
  const start = background.indexOf('async function sendMessageWithRetry(');
  const end = background.indexOf('\n// Domain keyword map', start);
  let sent = 0;
  const context = {
    Date, Math,
    chrome: { tabs: {
      get: async () => ({ url: 'https://example.com' }),
      sendMessage: async () => {
        sent++;
        throw new Error('No tab with id: 7.');
      }
    } },
    checkContentScriptHealth: async () => true,
    ensureContentScriptInjected: async () => true,
    classifyFailure: () => 'communication',
    FAILURE_TYPES: { BF_CACHE: 'bf_cache', COMMUNICATION: 'communication' },
    contentScriptHealth: new Map(),
    automationLogger: { logComm() {}, logRecovery() {}, logTiming() {}, debug() {} },
    setTimeout: (callback) => { callback(); return 0; }
  };
  const send = vm.runInNewContext(`${background.slice(start, end)}\nsendMessageWithRetry`, context);
  await assert.rejects(send(7, { action: 'executeAction', tool: 'click' }, 1),
    (error) => /No tab with id/.test(error.message));
  assert.equal(sent, 1);
});

test('a retry that fails before sending is not reported as possibly executed', async () => {
  const start = background.indexOf('async function sendMessageWithRetry(');
  const end = background.indexOf('\n// Domain keyword map', start);
  let sent = 0;
  let injections = 0;
  const context = {
    Date, Math,
    chrome: { tabs: {
      get: async () => ({ url: 'https://example.com' }),
      sendMessage: async () => {
        sent++;
        throw new Error('Could not establish connection. Receiving end does not exist.');
      }
    } },
    checkContentScriptHealth: async () => sent === 0,
    ensureContentScriptInjected: async () => {
      if (++injections > 1) {
        const error = new Error('Content script injection timed out');
        error.code = 'PAGE_UNRESPONSIVE';
        throw error;
      }
      return true;
    },
    classifyFailure: (error) => (/receiving end/i.test(error.message) ? 'communication' : 'unknown'),
    FAILURE_TYPES: { BF_CACHE: 'bf_cache', COMMUNICATION: 'communication' },
    contentScriptHealth: new Map(),
    automationLogger: { logComm() {}, logRecovery() {}, logTiming() {}, debug() {} },
    setTimeout: (callback) => { callback(); return 0; }
  };
  const send = vm.runInNewContext(`${background.slice(start, end)}\nsendMessageWithRetry`, context);
  await assert.rejects(send(7, { action: 'executeAction', tool: 'click' }, 2),
    (error) => /injection timed out/.test(error.message));
  assert.equal(sent, 1);
});

// "Receiving end does not exist" proves the page never got the message. When
// the injection that follows succeeds, the retry has nothing to wait for; the
// backoff used to add one to two seconds to a call that reached a document
// just after it committed.
function undeliveredSend({ failures, injected }) {
  const start = background.indexOf('async function sendMessageWithRetry(');
  const end = background.indexOf('\n// Domain keyword map', start);
  const fixture = { sent: 0, backoffs: [] };
  const context = {
    Date, Math,
    chrome: { tabs: {
      get: async () => ({ url: 'https://example.com' }),
      sendMessage: async () => {
        if (++fixture.sent <= failures) throw new Error('Could not establish connection. Receiving end does not exist.');
        return { success: true };
      }
    } },
    checkContentScriptHealth: async () => true,
    ensureContentScriptInjected: async () => injected,
    classifyFailure: (error) => (/receiving end/i.test(error.message) ? 'communication' : 'unknown'),
    FAILURE_TYPES: { BF_CACHE: 'bf_cache', COMMUNICATION: 'communication' },
    contentScriptHealth: new Map(),
    automationLogger: { logComm() {}, logRecovery() {}, logTiming() {}, debug() {} },
    // The retry backoff is one second or more; the send's own timers are not.
    setTimeout: (callback, ms) => { if (ms >= 1000) fixture.backoffs.push(ms); callback(); return 0; }
  };
  fixture.send = vm.runInNewContext(`${background.slice(start, end)}\nsendMessageWithRetry`, context);
  return fixture;
}

test('a send that found no content script is retried at once after the injection', async () => {
  const fixture = undeliveredSend({ failures: 1, injected: true });
  const result = await fixture.send(7, { action: 'executeAction', tool: 'click' }, 3);
  assert.equal(result.success, true);
  assert.equal(fixture.sent, 2);
  assert.deepEqual(fixture.backoffs, []);
});

test('the retry still waits when the injection did not take', async () => {
  const fixture = undeliveredSend({ failures: 1, injected: false });
  const result = await fixture.send(7, { action: 'executeAction', tool: 'click' }, 3);
  assert.equal(result.success, true);
  assert.equal(fixture.sent, 2);
  assert.equal(fixture.backoffs.length, 1);
});

test('only the first undelivered send skips the wait', async () => {
  const fixture = undeliveredSend({ failures: 2, injected: true });
  const result = await fixture.send(7, { action: 'executeAction', tool: 'click' }, 3);
  assert.equal(result.success, true);
  assert.equal(fixture.sent, 3);
  assert.equal(fixture.backoffs.length, 1, 'a page that keeps failing gets the backoff');
});

function sheetDeliveryFixture() {
  let now = 0, nextId = 0, finish, notify;
  const timers = new Map();
  const Clock = class extends Date { static now() { return now; } };
  const context = {
    Date: Clock,
    setTimeout(callback, delay) { const id = ++nextId; timers.set(id, { callback, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    sendMessageWithRetry(_tab, _message, _retries, options) {
      notify = options.onDeliveryState;
      return new Promise(resolve => { finish = resolve; });
    }
  };
  const start = bridge.indexOf('  async _sendToContentScript(tabId, message) {');
  const end = bridge.indexOf('\n  async _handleGetTabs(', start);
  const send = vm.runInNewContext(`({${bridge.slice(start, end)}})._sendToContentScript`, context);
  return {
    send, timers, dispatch: () => notify('dispatching'), undelivered: () => notify('undelivered'),
    finish: value => finish(value),
    async advance(milliseconds) {
      const target = now + milliseconds;
      for (;;) {
        const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > target) break;
        now = next[1].at; timers.delete(next[0]); next[1].callback();
        await Promise.resolve(); await Promise.resolve();
      }
      now = target;
    }
  };
}

for (const tool of ['fillsheet', 'readsheet', 'fill_sheet', 'read_sheet']) {
  test(`${tool} can finish beyond 12 seconds without being labelled hung`, async () => {
    const fixture = sheetDeliveryFixture();
    const pending = fixture.send(42, { action: 'executeAction', tool });
    fixture.dispatch();
    await fixture.advance(20000);
    assert.equal(fixture.timers.size, 1);
    fixture.finish({ success: true });
    assert.equal((await pending).success, true);
    assert.equal(fixture.timers.size, 0);
  });
}

test('sheet delivery remains bounded at 12 seconds before any dispatch', async () => {
  const fixture = sheetDeliveryFixture();
  const pending = fixture.send(42, { action: 'executeAction', tool: 'fillsheet' });
  await fixture.advance(12000);
  const result = await pending;
  assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE');
  assert.equal(result.mayHaveExecuted, false);
  assert.equal(result.outcome, 'failed');
});

test('a pending sheet write expires as uncertain execution at its separate reply deadline', async () => {
  const fixture = sheetDeliveryFixture();
  const pending = fixture.send(42, { action: 'executeAction', tool: 'fillsheet' });
  await fixture.advance(11000);
  fixture.dispatch();
  await fixture.advance(124999);
  assert.equal(fixture.timers.size, 1);
  await fixture.advance(1);
  const result = await pending;
  assert.equal(result.errorCode, 'ACTION_RESPONSE_TIMEOUT');
  assert.equal(result.outcome, 'unknown');
  assert.equal(result.mayHaveExecuted, true);
  fixture.finish({ success: true });
  assert.equal(fixture.timers.size, 0);
});

test('a proven undelivered retry does not acquire a new sheet execution window', async () => {
  const fixture = sheetDeliveryFixture();
  const pending = fixture.send(42, { action: 'executeAction', tool: 'fillsheet' });
  await fixture.advance(11000); fixture.dispatch(); fixture.undelivered();
  await fixture.advance(1000);
  const result = await pending;
  assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE');
  assert.equal(result.mayHaveExecuted, false);
});

test('content execution timeout keeps a still-running sheet write uncertain', async () => {
  const messaging = fs.readFileSync(path.join(__dirname, '../extension/content/messaging.js'), 'utf8');
  const start = messaging.indexOf('  async function executeContentAction(');
  const end = messaging.indexOf('\n  function fsbShouldReplaceFinalOverlay', start);
  let expire, delay, finish;
  const execute = vm.runInNewContext(`${messaging.slice(start, end)}\nexecuteContentAction`, {
    FSB: { tools: { fillsheet: () => new Promise(resolve => { finish = resolve; }) } },
    setTimeout(callback, ms) { expire = callback; delay = ms; return 1; }, clearTimeout() {}
  });
  const pending = execute('fillsheet', {});
  const rejected = assert.rejects(pending, error => error.errorCode === 'ACTION_RESPONSE_TIMEOUT' &&
    error.outcome === 'unknown' && error.mayHaveExecuted === true);
  assert.equal(delay, 120000);
  expire(); await rejected;
  finish({ success: true });
});

test('both MCP sheet registrations give delivery and execution time to return', async () => {
  const { createToolHarness, loadAgentScope, loadBuildModule } = require('./mcp-smoke-harness.js');
  const harness = createToolHarness();
  const agentScope = await loadAgentScope();
  const manual = await loadBuildModule('tools/manual.js');
  const readOnly = await loadBuildModule('tools/read-only.js');
  manual.registerManualTools(harness.server, harness.bridge, harness.queue, agentScope);
  readOnly.registerReadOnlyTools(harness.server, harness.bridge, harness.queue, agentScope);
  await harness.getHandler('fill_sheet')({ start_cell: 'A1', data: 'one,two',
    visual_reason: 'Fill the regression-test sheet', client: 'Codex', is_final: false });
  await harness.getHandler('read_sheet')({ range: 'A1:B1' });
  const actions = harness.bridgeCalls.filter(call => call.message.type === 'mcp:execute-action');
  assert.equal(actions.length, 2);
  assert.deepEqual(actions.map(call => call.options.timeout), [150000, 150000]);
});

test('MCP execution timeout advice preserves the pending write without suggesting navigation', async () => {
  const { loadBuildModule } = require('./mcp-smoke-harness.js');
  const { mapFSBError } = await loadBuildModule('errors.js');
  const result = mapFSBError({ success: false, errorCode: 'ACTION_RESPONSE_TIMEOUT', outcome: 'unknown',
    mayHaveExecuted: true, error: 'The write exceeded its response deadline.' });
  const text = result.content.map(item => item.text).join('\n');
  assert.match(text, /may still be running/);
  assert.match(text, /outcome unknown/);
  assert.doesNotMatch(text, /navigate|close_tab/);
});

function navigationHarness({ commit, recover, pendingUpdate = false, frame, beforeCommit } = {}) {
  const event = () => {
    const listeners = new Set();
    return { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn),
      emit: details => { for (const fn of [...listeners]) fn(details); }, listeners };
  };
  const events = Object.fromEntries(['onCommitted', 'onReferenceFragmentUpdated', 'onHistoryStateUpdated', 'onErrorOccurred'].map(k => [k, event()]));
  const removed = event();
  let recoveryCalls = 0;
  let updateCalls = 0;
  const start = dispatcher.indexOf('async function navigateTabAndWaitForCommit(');
  const end = dispatcher.indexOf('\nasync function handleNavigateRoute', start);
  const navigate = vm.runInNewContext(`${dispatcher.slice(start, end)}\nnavigateTabAndWaitForCommit`, {
    chrome: { webNavigation: frame === undefined ? events
      : { ...events, getFrame: async () => { if (frame instanceof Error) throw frame; return frame; } },
      tabs: { onRemoved: removed,
        get: async () => ({ id: 9, url: 'https://old.test/', pendingUrl: 'https://new.test/' }),
        update: async () => { updateCalls++;
          if (beforeCommit) setTimeout(() => events[beforeCommit.event].emit({ tabId: 9, frameId: 0, ...beforeCommit.details }), 1);
          if (commit) setTimeout(() => events[commit.event || 'onCommitted'].emit({
            tabId: 9, frameId: 0, url: commit.url, error: commit.error, documentId: commit.documentId
          }), 2); return pendingUpdate ? new Promise(() => {}) : { id: 9, url: 'https://old.test/' }; } } },
    recoverStalledTabNavigation: async (...args) => { recoveryCalls++; return recover?.(events, ...args) || false; },
    setTimeout: (fn, ms) => setTimeout(fn, ms === 10000 ? 45 : ms === 3000 ? 10 : ms), clearTimeout
  });
  return { navigate, events, removed, recoveryCalls: () => recoveryCalls, updateCalls: () => updateCalls };
}

test('navigate returns the committed redirect URL rather than the previous tab URL', async () => {
  const h = navigationHarness({ commit: { url: 'https://new.test/redirected' } });
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, true);
  assert.equal(result.tab.url, 'https://new.test/redirected');
  assert.equal(h.recoveryCalls(), 1);
  assert.ok(Object.values(h.events).every(e => e.listeners.size === 0));
  assert.equal(h.removed.listeners.size, 0);
});

test('a tabs API shutdown during navigation reports the lost browser and an unknown outcome', async () => {
  for (const eventsAvailable of [false, true]) {
    const rejectShutdown = async () => { throw new Error('The browser is shutting down.'); };
    const event = { addListener() {}, removeListener() {} };
    const context = {
      URL, setTimeout, clearTimeout,
      chrome: {
        tabs: { update: rejectShutdown, get: async () => ({ id: 9, url: 'https://old.test/' }) },
        webNavigation: eventsAvailable ? { onCommitted: event } : null,
      },
    };
    vm.runInNewContext(dispatcher, context);
    const result = await context.dispatchMcpToolRoute({ tool: 'navigate', params: { tabId: 9, url: 'https://new.test/' } });
    assert.equal(result.errorCode, 'BROWSER_NOT_CONNECTED');
    assert.equal(result.outcome, 'unknown');
    assert.equal(result.mayHaveExecuted, true);
    assert.equal(result.retryable, false);
  }
});

test('navigate without a commit reports the pending navigation as uncertain', async () => {
  const h = navigationHarness();
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE');
  assert.equal(result.pendingUrl, 'https://new.test/');
  assert.equal(result.mayHaveExecuted, true);
  assert.ok(Object.values(h.events).every(e => e.listeners.size === 0));
});

test('navigate can recover a stalled renderer and waits for its actual commit', async () => {
  const h = navigationHarness({ recover(events) {
    setTimeout(() => events.onCommitted.emit({ tabId: 9, frameId: 0, url: 'https://new.test/' }), 2);
    return true;
  } });
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, true);
  assert.equal(result.recovered, true);
  assert.equal(h.recoveryCalls(), 1);
});

test('navigate recovery proceeds while the tabs.update callback is stalled', async () => {
  let attempts = 0;
  const h = navigationHarness({ pendingUpdate: true, recover(events) {
    if (++attempts === 1) return false;
    setTimeout(() => events.onCommitted.emit({ tabId: 9, frameId: 0, url: 'https://new.test/' }), 2);
    return true;
  } });
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, true);
  assert.equal(result.recovered, true);
  assert.equal(h.recoveryCalls(), 2);
});

test('navigate deadline is bounded even if tabs.update never answers', async () => {
  const h = navigationHarness({ pendingUpdate: true });
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE');
  assert.equal(h.recoveryCalls(), 2);
  assert.ok(Object.values(h.events).every(e => e.listeners.size === 0));
});

test('navigate does not dispatch a late navigation after renderer recovery times out', async () => {
  let finishRecovery;
  const h = navigationHarness({ recover: () => new Promise(resolve => { finishRecovery = resolve; }) });
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, false);
  assert.equal(result.mayHaveExecuted, false);
  assert.equal(result.outcome, 'failed');
  finishRecovery(true);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(h.updateCalls(), 0);
  assert.ok(Object.values(h.events).every(e => e.listeners.size === 0));
});

for (const event of ['onReferenceFragmentUpdated', 'onHistoryStateUpdated']) {
  test(`navigate recognizes same-document commits from ${event}`, async () => {
    const h = navigationHarness({ commit: { event, url: 'https://new.test/#fragment' } });
    assert.equal((await h.navigate(9, 'https://new.test/#fragment')).tab.url, 'https://new.test/#fragment');
  });
}

test('an aborted load of the outgoing page during renderer recovery does not fail the navigation', async () => {
  const h = navigationHarness({ commit: { url: 'https://new.test/' }, recover(events) {
    events.onErrorOccurred.emit({ tabId: 9, frameId: 0, url: 'https://old.test/loop', error: 'net::ERR_ABORTED' });
    return true;
  } });
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, true);
  assert.equal(result.recovered, true);
  assert.equal(h.updateCalls(), 1);
});

test('a navigation error after the navigation is requested still fails it', async () => {
  const h = navigationHarness({ commit: { event: 'onErrorOccurred', url: 'https://new.test/', error: 'net::ERR_NAME_NOT_RESOLVED' } });
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'navigation_failed');
  assert.equal(result.error, 'net::ERR_NAME_NOT_RESOLVED');
  assert.equal(result.mayHaveExecuted, false);
  assert.ok(Object.values(h.events).every(e => e.listeners.size === 0));
});

const outgoingAbort = { event: 'onErrorOccurred',
  details: { url: 'https://old.test/', error: 'net::ERR_ABORTED', documentId: 'OUTGOING' } };

test('leaving a page that is still loading ignores the aborted load of that page', async () => {
  const h = navigationHarness({ frame: { documentId: 'OUTGOING', url: 'https://old.test/' }, beforeCommit: outgoingAbort,
    commit: { url: 'https://new.test/' } });
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, true);
  assert.equal(result.tab.url, 'https://new.test/');
  assert.ok(Object.values(h.events).every(e => e.listeners.size === 0));
});

for (const [name, documentId, error] of [
  ['that commits an error page', 'ERROR-PAGE', 'net::ERR_CONNECTION_REFUSED'],
  ['that loads no document', '00000000000000000000000000000000', 'net::ERR_ABORTED']
]) {
  test(`a navigation ${name} still fails at once`, async () => {
    const h = navigationHarness({ frame: { documentId: 'OUTGOING', url: 'https://old.test/' },
      commit: { event: 'onErrorOccurred', url: 'https://new.test/', error, documentId } });
    const result = await h.navigate(9, 'https://new.test/');
    assert.equal(result.success, false);
    assert.equal(result.errorCode, 'navigation_failed');
    assert.equal(result.error, error);
    assert.equal(result.mayHaveExecuted, false);
  });
}

test('a failed navigation to the current URL still fails at once', async () => {
  // Only the document, not the URL, tells this failure from the outgoing page's own abort.
  const h = navigationHarness({ frame: { documentId: 'OUTGOING', url: 'https://old.test/' },
    commit: { event: 'onErrorOccurred', url: 'https://old.test/', error: 'net::ERR_CONNECTION_REFUSED', documentId: 'ERROR-PAGE' } });
  const result = await h.navigate(9, 'https://old.test/');
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'navigation_failed');
  assert.equal(result.error, 'net::ERR_CONNECTION_REFUSED');
});

test('without the outgoing document, an aborted load still fails the navigation', async () => {
  const h = navigationHarness({ frame: new Error('No frame'), beforeCommit: outgoingAbort,
    commit: { url: 'https://new.test/' } });
  const result = await h.navigate(9, 'https://new.test/');
  assert.equal(result.success, false);
  assert.equal(result.error, 'net::ERR_ABORTED');
});

test('navigate allows a renderer crash only before the navigation is requested', async () => {
  const allowCrash = [];
  const h = navigationHarness({ pendingUpdate: true, recover(_events, _tabId, _stillPending, options) {
    allowCrash.push(options && options.allowCrash);
    return false;
  } });
  await h.navigate(9, 'https://new.test/');
  assert.deepEqual(allowCrash, [true, false]);
});

const untrustedTerminate = () => new Error('{"code":-32000,"message":"Runtime.terminateExecution is not allowed for untrusted clients"}');

function stalledRendererHarness({ terminate, crash = 'event', crashBound = 5000, stillPending = () => true,
  executeScript = () => new Promise(() => {}), onGrace = () => {} }) {
  const sent = [];
  const probes = [];
  const eventListeners = new Set();
  let released = 0;
  let crashEmitted = false;
  let graces = 0;
  const start = background.indexOf('async function recoverStalledTabNavigation(');
  const end = background.indexOf('\nasync function requireForegroundNativeInput', start);
  const recover = vm.runInNewContext(`${background.slice(start, end)}\nrecoverStalledTabNavigation`, {
    chrome: {
      // By default the responsiveness probe never answers, as on a hung renderer.
      scripting: { executeScript: details => { probes.push(details); return executeScript(); } },
      debugger: {
        sendCommand: async (target, method) => {
          sent.push(method);
          if (method === 'Runtime.terminateExecution') return terminate();
          if (crash === 'reject') throw new Error('Page has pending navigations, not killing');
          // Chrome never answers Page.crash. The session stays attached and
          // reports the crash as an event, after events for other tabs and methods.
          const emit = (tabId, name) => [...eventListeners].forEach(fn => fn({ tabId }, name, {}));
          if (crash === 'event') {
            setTimeout(() => { emit(8, 'Inspector.targetCrashed'); emit(target.tabId, 'Runtime.executionContextsCleared'); }, 2);
            setTimeout(() => { crashEmitted = true; emit(target.tabId, 'Inspector.targetCrashed'); }, 30);
          }
          return new Promise(() => {});
        },
        onEvent: { addListener: fn => eventListeners.add(fn), removeListener: fn => eventListeners.delete(fn) }
      }
    },
    FsbCdpLease: { acquire: async () => ({ release() { released++; } }) },
    keyboardEmulator: { isAttachedTo: () => true },
    attachFsbDebugger: async () => { throw new Error('Must reuse the established FSB debugger session'); },
    // The 1000 ms timer armed while the crash listener is registered is the
    // crash bound; the earlier one is the grace for a long task.
    setTimeout: (fn, ms) => {
      if (ms === 1000 && !eventListeners.size) { graces++; onGrace(); }
      return setTimeout(fn, ms === 500 ? 5 : ms === 1000 ? (eventListeners.size ? crashBound : 5) : ms);
    },
    clearTimeout
  });
  return { run: options => recover(7, stillPending, options), sent, probes, eventListeners,
    released: () => released, crashEmitted: () => crashEmitted, graces: () => graces };
}

test('renderer recovery crashes the hung renderer when Chrome refuses to terminate its script', async () => {
  const h = stalledRendererHarness({ terminate: () => Promise.reject(untrustedTerminate()) });
  const startedAt = Date.now();
  assert.equal(await h.run(), true);
  assert.ok(Date.now() - startedAt < 1000, 'the crash event ends the wait, not its bound');
  assert.equal(h.crashEmitted(), true, 'only this tab\'s crash event ends the wait');
  assert.deepEqual(h.sent, ['Runtime.terminateExecution', 'Page.crash']);
  assert.equal(h.probes[0].injectImmediately, true);
  assert.equal(h.eventListeners.size, 0);
  assert.equal(h.released(), 1);
});

test('a renderer crash that is never reported stays bounded and is not reported as recovered', async () => {
  const h = stalledRendererHarness({ terminate: () => Promise.reject(untrustedTerminate()), crash: 'silent', crashBound: 20 });
  const startedAt = Date.now();
  assert.equal(await h.run(), false);
  assert.ok(Date.now() - startedAt < 1000);
  assert.deepEqual(h.sent, ['Runtime.terminateExecution', 'Page.crash']);
  assert.equal(h.eventListeners.size, 0);
});

test('a refused renderer crash is not reported as recovered and does not wait out its bound', async () => {
  const h = stalledRendererHarness({ terminate: () => Promise.reject(untrustedTerminate()), crash: 'reject' });
  const startedAt = Date.now();
  assert.equal(await h.run(), false);
  assert.ok(Date.now() - startedAt < 1000);
  assert.deepEqual(h.sent, ['Runtime.terminateExecution', 'Page.crash']);
  assert.equal(h.eventListeners.size, 0);
  assert.equal(h.released(), 1);
});

test('a renderer that answers during the grace period is not crashed', async () => {
  let answerProbe;
  const h = stalledRendererHarness({ executeScript: () => new Promise(resolve => { answerProbe = resolve; }),
    terminate: () => { answerProbe([{ result: true }]); return Promise.reject(untrustedTerminate()); } });
  assert.equal(await h.run(), false);
  assert.deepEqual(h.sent, ['Runtime.terminateExecution']);
});

test('a renderer whose probe fails during the grace period is not crashed', async () => {
  let failProbe;
  const h = stalledRendererHarness({ executeScript: () => new Promise((_, reject) => { failProbe = reject; }),
    terminate: () => { failProbe(new Error('Frame with ID 0 was removed.')); return Promise.reject(untrustedTerminate()); } });
  assert.equal(await h.run(), false);
  assert.deepEqual(h.sent, ['Runtime.terminateExecution']);
});

test('a navigation that settles during the grace period is not crashed', async () => {
  let pending = true;
  const h = stalledRendererHarness({ stillPending: () => pending, onGrace: () => { pending = false; },
    terminate: () => Promise.reject(untrustedTerminate()) });
  assert.equal(await h.run(), false);
  assert.deepEqual(h.sent, ['Runtime.terminateExecution']);
  assert.equal(h.graces(), 1);
});

test('renderer recovery does not crash when the caller disallows it', async () => {
  const h = stalledRendererHarness({ terminate: () => Promise.reject(untrustedTerminate()) });
  await assert.rejects(h.run({ allowCrash: false }), /not allowed for untrusted clients/);
  assert.deepEqual(h.sent, ['Runtime.terminateExecution']);
  assert.equal(h.released(), 1);
});

test('other termination failures still fail recovery without crashing the renderer', async () => {
  const h = stalledRendererHarness({ terminate: () => Promise.reject(new Error('Some other failure')) });
  await assert.rejects(h.run(), /Some other failure/);
  assert.deepEqual(h.sent, ['Runtime.terminateExecution']);
  assert.equal(h.released(), 1);
});

test('a navigation that settles while termination is refused is not crashed', async () => {
  let pending = true;
  const h = stalledRendererHarness({ stillPending: () => pending,
    terminate: () => { pending = false; return Promise.reject(untrustedTerminate()); } });
  assert.equal(await h.run(), false);
  assert.deepEqual(h.sent, ['Runtime.terminateExecution']);
  assert.equal(h.graces(), 0, 'a settled navigation does not wait out the grace period');
});

function debuggerSessionContext(overrides = {}) {
  const owners = new Map([[11, 'agent-a'], [12, 'agent-b']]);
  const detachedListeners = [], removedListeners = [], events = [];
  const context = {
    setTimeout, clearTimeout, console,
    fsbAgentRegistryInstance: { getOwner: tabId => owners.get(tabId) },
    chrome: {
      debugger: {
        attach: async target => { events.push(['attach', target.tabId]); },
        detach: async target => { events.push(['detach', target.tabId]); },
        sendCommand: async (target, method) => { events.push([method, target.tabId]); return {}; },
        onDetach: { addListener: callback => detachedListeners.push(callback) }
      },
      tabs: { onRemoved: { addListener: callback => removedListeners.push(callback) } }
    }
  };
  Object.assign(context.chrome.debugger, overrides);
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/utils/cdp-lease.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/utils/debugger-sessions.js'), 'utf8').replace('2000);', '20);'), context);
  return { context, owners, events, sessions: context.FsbDebuggerSessions,
    detached: tabId => detachedListeners.forEach(listener => listener({ tabId })),
    removed: tabId => removedListeners.forEach(listener => listener(tabId)) };
}

test('controlled tabs acknowledge debugger readiness before input and retain it after keyboard cleanup', async () => {
  const { context, sessions, events } = debuggerSessionContext();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/utils/keyboard-emulator.js'), 'utf8'), context);
  const emulator = vm.runInContext('new KeyboardEmulator()', context);
  await sessions.retain(11);
  assert.equal(sessions.isReady(11), true);
  assert.equal((await emulator.pressKey(11, 'ArrowRight')).success, true);
  await emulator.detachDebugger(11);
  await sessions.attach({ tabId: 11 }); // the next screenshot/mouse/upload operation
  await sessions.detach({ tabId: 11 });
  assert.equal(sessions.isReady(11), true);
  assert.deepEqual(events.slice(0, 2), [['attach', 11], ['Runtime.enable', 11]]);
  assert.equal(events.filter(([method]) => method === 'attach').length, 1);
  assert.equal(events.filter(([method]) => method === 'detach').length, 0);
});

test('owned tabs keep independent sessions and release only after ownership and active work end', async () => {
  const { context, sessions, owners, events } = debuggerSessionContext();
  await sessions.retain(11);
  await sessions.retain(12);
  const operation = await context.FsbCdpLease.acquire(11);
  owners.delete(11);
  const cleanup = sessions.releaseUnowned();
  await Promise.resolve();
  assert.equal(sessions.isAttachedTo(11), true);
  operation.release();
  await cleanup;
  assert.equal(sessions.isAttachedTo(11), false);
  assert.equal(sessions.isReady(12), true);
  assert.deepEqual(events.filter(([method]) => method === 'detach'), [['detach', 11]]);
});

test('a foreign debugger is neither adopted nor detached', async () => {
  const { sessions, events } = debuggerSessionContext({ attach: async () => {
    throw new Error('Another debugger is already attached');
  } });
  await assert.rejects(sessions.retain(11), /Another debugger/);
  await sessions.detach({ tabId: 11 }, true);
  assert.equal(sessions.isAttachedTo(11), false);
  assert.equal(events.length, 0);
});

test('external detach and tab close invalidate retained sessions without automatic reattachment', async () => {
  const { sessions, detached, removed, events } = debuggerSessionContext();
  await sessions.retain(11);
  await sessions.retain(12);
  detached(11);
  assert.equal(sessions.isReady(11), false);
  assert.equal(sessions.isReady(12), true);
  assert.equal(events.filter(([method]) => method === 'attach').length, 2);
  await sessions.retain(11);
  assert.equal(events.filter(([method]) => method === 'attach').length, 3);
  removed(12);
  assert.equal(sessions.isAttachedTo(12), false);
});

// Chrome gives an extension no session on a page with a frame of another
// extension: no attach, no command, and not even a detach until it is gone.
// A frame on its way is in the page already, and Chrome does not refuse yet.
function foreignFrameContext({ active = false, windowState = 'normal', shown = true, comesBack = false, noticedAfter = 0, ...overrides } = {}) {
  const page = { frames: 1, coming: 0, shown, session: false, arrive() { page.frames += page.coming; page.coming = 0; } };
  const refuse = () => { if (page.frames || noticedAfter-- > 0) throw new Error('Cannot access a chrome-extension:// URL of different extension'); };
  const h = debuggerSessionContext({
    attach: async target => {
      h.events.push(['attach', target.tabId]);
      if (page.session) throw new Error('Another debugger is already attached to the tab with id: 11.');
      refuse();
      page.session = true;
    },
    detach: async target => {
      h.events.push(['detach', target.tabId]);
      refuse();
      page.session = false;
    },
    sendCommand: async (target, method) => {
      h.events.push([method, target.tabId]);
      refuse();
      return {};
    },
    ...overrides
  });
  Object.assign(h.context.chrome.tabs, { get: async () => ({ active, windowId: 3 }) });
  h.context.chrome.windows = { get: async () => ({ state: windowState }) };
  h.context.chrome.runtime = { getURL: () => 'chrome-extension://fsb/' };
  h.context.chrome.scripting = { executeScript: async ({ target, args: [ownUrl, hiddenOnly] }) => {
    assert.equal(target.allFrames, true);
    assert.equal(ownUrl, 'chrome-extension://fsb/');
    const all = page.frames + page.coming;
    const taken = hiddenOnly && page.shown ? 0 : all;
    h.events.push(['clear', taken]);
    if (taken && !comesBack) page.frames = page.coming = 0;
    return [{ result: { taken, left: all - taken } }, {}];
  } };
  // The session's own steps, without the commands that prepare it.
  const steps = () => h.events.map(([step]) => step).filter(step => ['attach', 'detach', 'clear'].includes(step));
  return { ...h, page, steps };
}

test('another extension\'s frame leaves a background tab before its session is taken', async () => {
  for (const where of [{ active: false }, { active: true, windowState: 'minimized' }, { active: true, shown: false }]) {
    const { sessions, steps } = foreignFrameContext(where);
    await sessions.retain(11);
    assert.equal(sessions.isReady(11), true, JSON.stringify(where));
    assert.deepEqual(steps(), ['attach', 'clear', 'attach'], JSON.stringify(where));
  }
});

test('a list of logins that shows in the tab in front stays, and the refusal says so', async () => {
  const { context, sessions, steps, page } = foreignFrameContext({ active: true });
  const refusal = await sessions.ensure(11);
  assert.equal(refusal.code, 'FOREIGN_EXTENSION_FRAME');
  assert.equal(refusal.retryable, true);
  assert.match(refusal.message, /press_key Escape/);
  // Words that would make it read as a debugger of somebody else's.
  assert.doesNotMatch(refusal.message, /another debugger|already attached|debugger is busy|target is being debugged/i);
  assert.equal(page.frames, 1);
  assert.deepEqual(steps(), ['attach', 'clear']);
  assert.equal(sessions.isAttachedTo(11), false);
  assert.equal(context.FsbCdpLease._queues.size, 0);
});

test('a tab no agent controls keeps the frames of other extensions', async () => {
  const { sessions, steps, page } = foreignFrameContext();
  await assert.rejects(sessions.attach({ tabId: 99 }), { code: 'FOREIGN_EXTENSION_FRAME' });
  assert.equal(await sessions.ensure(99), null);
  assert.equal(page.frames, 1);
  assert.deepEqual(steps(), ['attach']);
});

test('a frame that comes back every time is given up on', async () => {
  const { sessions, steps } = foreignFrameContext({ comesBack: true });
  await assert.rejects(sessions.retain(11), { code: 'FOREIGN_EXTENSION_FRAME' });
  assert.deepEqual(steps(), ['attach', 'clear', 'attach', 'clear', 'attach', 'clear', 'attach']);
});

// Seen in CI on 2026-12-26: Chrome ends the session, and until the frame has
// arrived it grants a new one, which then answers nothing.
test('a frame still on its way is taken out before the session is taken again', async () => {
  const { sessions, steps, page, detached } = foreignFrameContext();
  Object.assign(page, { frames: 0, coming: 1 });
  detached(11);
  assert.equal(await sessions.ensure(11), null);
  assert.deepEqual(steps(), ['clear', 'attach']);
  page.arrive();
  assert.equal(await sessions.ensure(11), null);
  assert.deepEqual(steps(), ['clear', 'attach'], 'the session is good');
});

test('Chrome may notice late that the frame has gone', async () => {
  const { sessions, steps, detached } = foreignFrameContext({ noticedAfter: 2 });
  detached(11);
  assert.equal(await sessions.ensure(11), null);
  assert.deepEqual(steps(), ['clear', 'attach', 'clear', 'attach', 'clear', 'attach']);
});

test('a hung page is asked for a second, and its session taken all the same', async () => {
  const { context, sessions, steps, page, detached } = foreignFrameContext();
  page.frames = 0;
  context.chrome.scripting.executeScript = () => new Promise(() => {});
  const waits = [];
  context.setTimeout = (run, ms) => { waits.push(ms); return setTimeout(run, ms / 100); };
  detached(11);
  assert.equal(await sessions.ensure(11), null);
  assert.deepEqual(steps(), ['attach']);
  assert.ok(waits.includes(1000));
});

test('a list on its way that shows in the tab in front is refused at once', async () => {
  const { sessions, steps, page, detached } = foreignFrameContext({ active: true });
  Object.assign(page, { frames: 0, coming: 1 });
  detached(11);
  assert.equal((await sessions.ensure(11)).code, 'FOREIGN_EXTENSION_FRAME');
  assert.deepEqual(steps(), ['clear'], 'without the session Chrome would grant');
  page.shown = false;
  assert.equal(await sessions.ensure(11), null);
  assert.deepEqual(steps(), ['clear', 'clear', 'attach'], 'once it is closed the session is taken');
});

test('some seconds after Chrome ended a session its own answer counts', async () => {
  const { context, sessions, steps, page, detached } = foreignFrameContext({ active: true });
  let now = 1000;
  context.Date = { now: () => now };
  detached(11);
  // A frame Chrome does not mind: it was never let in.
  Object.assign(page, { frames: 0, coming: 1 });
  now += 4999;
  assert.equal((await sessions.ensure(11)).code, 'FOREIGN_EXTENSION_FRAME');
  now += 1;
  assert.equal(await sessions.ensure(11), null);
  assert.deepEqual(steps(), ['clear', 'attach']);
});

test('a session Chrome granted and now refuses is ended, and a new one taken', async () => {
  const granted = async (options) => {
    const h = foreignFrameContext(options);
    h.context.FsbVisibilityLease = { hold: async () => true, ended: tabId => h.events.push(['lease ended', tabId]) };
    Object.assign(h.page, { frames: 0, coming: 1 });
    await h.sessions.retain(11);
    h.page.arrive();
    assert.equal(h.sessions.isReady(11), true, 'Chrome does not say so by itself');
    h.events.length = 0;
    return h;
  };
  const renewed = ['detach', 'clear', 'detach', 'attach'];

  let h = await granted();
  assert.equal(await h.sessions.ensure(11), null);
  assert.deepEqual(h.steps(), renewed);
  assert.equal(h.sessions.isReady(11), true);
  assert.equal(h.events.filter(([step]) => step === 'lease ended').length, 1, 'the page counts as hidden again until the lease is taken');

  // A tool that takes the session for itself, such as a screenshot, and two at once.
  h = await granted();
  await Promise.all([h.sessions.attach({ tabId: 11 }), h.sessions.attach({ tabId: 11 })]);
  assert.deepEqual(h.steps(), renewed);
  assert.equal(h.page.session, true);

  h = await granted({ active: true });
  assert.equal((await h.sessions.ensure(11)).code, 'FOREIGN_EXTENSION_FRAME');
  await assert.rejects(h.sessions.attach({ tabId: 11 }), { code: 'FOREIGN_EXTENSION_FRAME' });
  h.page.shown = false;
  assert.equal(await h.sessions.ensure(11), null);
  assert.equal(h.page.session, true);
});

test('a session that another extension\'s frame cut off as it opened is ended and taken again', async () => {
  let calls = 0;
  const h = foreignFrameContext({ sendCommand: async () => {
    if (++calls > 1) return {};
    h.page.frames = 1; // it arrives between the attach and the first command
    throw new Error('Cannot access a chrome-extension:// URL of different extension');
  } });
  h.page.frames = 0;
  await h.sessions.retain(11);
  assert.equal(h.sessions.isReady(11), true);
  assert.equal(h.page.session, true);
  // Chrome refuses the first detach and would call the tab taken.
  assert.deepEqual(h.steps(), ['attach', 'detach', 'detach', 'clear', 'detach', 'attach']);
});

test('ensure takes a lost session again, and leaves every other tab alone', async () => {
  const { context, sessions, events, detached } = debuggerSessionContext();
  const attaches = () => events.filter(([method]) => method === 'attach').length;
  assert.equal(await sessions.ensure(11), null);
  assert.equal(await sessions.ensure(11), null);
  assert.equal(attaches(), 1, 'a ready session is not taken twice');
  detached(11);
  assert.equal(await sessions.ensure(11), null);
  assert.equal(sessions.isReady(11), true);
  assert.equal(attaches(), 2);
  assert.equal(await sessions.ensure(99), null);
  assert.equal(attaches(), 2, 'a tab no agent controls');
  context.chrome.debugger.sendCommand = async () => { throw new Error('Not allowed'); };
  assert.equal(await sessions.ensure(11), null);
  assert.equal(attaches(), 2, 'any other error to the question whether Chrome still takes commands');
  context.FsbPlatform = { caps: { cdp: false } };
  assert.equal(await sessions.ensure(12), null);
  assert.equal(attaches(), 2, 'a browser without the debugger');
  const taken = debuggerSessionContext({ attach: async () => { throw new Error('Another debugger is already attached'); } });
  assert.match((await taken.sessions.ensure(11)).message, /Another debugger/, 'it answers with the refusal and does not throw');
});

test('native input takes a lost session again first, and stops at another extension\'s frame', async () => {
  const slice = (from, to) => background.slice(background.indexOf(from), background.indexOf(to, background.indexOf(from)));
  const run = async refusal => {
    const steps = [];
    const execute = vm.runInNewContext(`${slice('function cdpFailureResult(', '\nasync function attachFsbDebugger(')}
      ${slice('async function executeCDPToolDirect(', '\n// Hold and drag verbs')}\nexecuteCDPToolDirect`, {
      FsbDebuggerSessions: { ensure: async tabId => { steps.push(['ensure', tabId]); return refusal; } },
      withPagePointerInput: (tabId, verb, work) => work(),
      executeCDPToolDirectUnlocked: async ({ tool }) => { steps.push([tool]); return { success: true }; }
    });
    return { answer: { ...await execute({ tool: 'cdpInsertText', params: {} }, 11) }, steps };
  };
  const frame = Object.assign(new Error('Another browser extension has a frame.'), { code: 'FOREIGN_EXTENSION_FRAME', retryable: true });
  assert.deepEqual(await run(frame), {
    answer: { success: false, error: frame.message, code: 'FOREIGN_EXTENSION_FRAME', retryable: true },
    steps: [['ensure', 11]]
  });
  // Any other refusal is for the tool itself to meet, as before.
  for (const refusal of [null, new Error('Another debugger is already attached')]) {
    assert.deepEqual(await run(refusal), { answer: { success: true }, steps: [['ensure', 11], ['cdpInsertText']] });
  }
});

test('renderer initialization times out, releases the lease, and permits a later fresh session', async () => {
  const { context, sessions, events } = debuggerSessionContext({ sendCommand: () => new Promise(() => {}) });
  await assert.rejects(sessions.retain(11), /initialization timed out/);
  assert.equal(sessions.isAttachedTo(11), false);
  assert.equal(context.FsbCdpLease._queues.size, 0);
  context.chrome.debugger.sendCommand = async () => ({});
  await sessions.retain(11);
  assert.equal(sessions.isReady(11), true);
  assert.deepEqual(events.filter(([method]) => method === 'detach'), [['detach', 11]]);
});

test('new controlled tabs establish the debugger before loading destination scripts', async () => {
  const events = [];
  const start = dispatcher.indexOf('async function createMcpControlledTab(');
  const end = dispatcher.indexOf('\nasync function handleOpenTabRoute(', start);
  const create = vm.runInNewContext(`${dispatcher.slice(start, end)}\ncreateMcpControlledTab`, {
    chrome: { tabs: {
      create: async params => { events.push(['create', params.url, params.active]); return { id: 11 }; },
      update: async (tabId, params) => { events.push(['navigate', tabId, params.url]); return { id: tabId, ...params }; }
    } },
    bindClaimedTabOrError: async () => { events.push(['bind']); return { ownershipToken: 'token' }; },
    FsbDebuggerSessions: { retain: async tabId => { events.push(['ready', tabId]); } }
  });
  const result = await create({ tool: 'open_tab', url: 'https://example.com/loop', agentId: 'agent-a' });
  assert.deepEqual(events, [['create', 'about:blank', false], ['bind'], ['ready', 11], ['navigate', 11, 'https://example.com/loop']]);
  assert.equal(result.bindResult.ownershipToken, 'token');
});
