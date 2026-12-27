'use strict';

// When a navigation tool answers (wait_until in
// extension/ws/mcp-tool-dispatcher.js), against a fake chrome:
//
//   - commit answers when the page starts to arrive and waits for nothing
//     more. navigate has seen that in the tab it was given; a tab opened for
//     the page has only been asked for it, so there it is waited for;
//   - load waits for the page's load event, and settle after that for its
//     requests and its DOM to be quiet. The requests are watched from before
//     the navigation (utils/net-quiet.js), so one the page sent as it loaded
//     is waited for;
//   - a page whose load event has not come 2 s after its DOM was parsed, 5 s
//     after the page arrived, or 10 s after the wait began, is answered with
//     pending: true;
//   - a page that opens a JavaScript dialog while it loads is answered at
//     once, with the dialog (utils/dialog-watch.js): it cannot load until the
//     dialog is answered;
//   - with adaptive waits (fsbMcpFastWaits, on unless stored as false) the
//     default is load, and an action whose navigation is its answer waits for
//     the page it opened. Without them the default is commit; the tests here
//     start without them.
//
// Node 20 compatible; binds no port.

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const HOME = 'https://shop.example/';
const CART = 'https://shop.example/cart';

function makeBrowser({ url = HOME, status = 'complete', readyState = 'complete', scriptable = true } = {}) {
  const listeners = {};
  const event = (key) => {
    listeners[key] = [];
    return {
      addListener(fn) { listeners[key].push(fn); },
      removeListener(fn) { const i = listeners[key].indexOf(fn); if (i >= 0) listeners[key].splice(i, 1); },
    };
  };
  const emit = (key, details) => { for (const fn of (listeners[key] || []).slice()) fn(details); };
  const tabs = new Map([[7, { id: 7, url, title: 'Shop', status, active: true, windowId: 1 }]]);
  const page = { readyState, domQuiet: [true] };
  const calls = { scripts: [], update: [], reload: 0, create: [] };
  let nextTabId = 40;
  const chrome = {
    runtime: { id: 'abcdefghijklmnopabcdefghijklmnop', getURL: (rel) => `chrome-extension://abcdefghijklmnopabcdefghijklmnop/${rel || ''}` },
    webNavigation: {
      onCommitted: event('committed'),
      onDOMContentLoaded: event('dom'),
      onCompleted: event('completed'),
      onErrorOccurred: event('error'),
      onReferenceFragmentUpdated: event('fragment'),
      onHistoryStateUpdated: event('history'),
    },
    tabs: {
      onRemoved: event('removed'),
      onUpdated: event('updated'),
      async get(id) {
        if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`);
        return { ...tabs.get(id) };
      },
      async query() { return [...tabs.values()].filter((tab) => tab.active).map((tab) => ({ ...tab })); },
      async update(id, props) {
        calls.update.push({ id, props });
        const tab = tabs.get(id);
        if (props.url) tab.pendingUrl = props.url;
        if (browser.onNavigate) setTimeout(() => browser.onNavigate(id, props.url), 0);
        return { ...tab };
      },
      async create(props) {
        calls.create.push(props);
        nextTabId += 1;
        const tab = { id: nextTabId, url: props.url, title: props.url, status: 'complete', active: !!props.active, windowId: 1 };
        tabs.set(tab.id, tab);
        return { ...tab };
      },
      async reload(id) {
        calls.reload += 1;
        if (browser.onNavigate) setTimeout(() => browser.onNavigate(id, tabs.get(id).url), 0);
      },
      async remove(id) { tabs.delete(id); emit('removed', id); },
    },
    windows: { async get() { return { focused: true, state: 'normal' }; } },
    storage: {
      local: { get: (_key, callback) => (typeof callback === 'function' ? callback({}) : Promise.resolve({})), async set() {}, async remove() {} },
      session: { async get() { return {}; }, async set() {}, async remove() {} },
      onChanged: { addListener() {} },
    },
    scripting: {
      async executeScript({ target, func, args, injectImmediately }) {
        calls.scripts.push({ tabId: target.tabId, name: func.name, args: args ? [...args] : [] });
        if (!scriptable) throw new Error('Cannot access contents of the page.');
        // Chrome keeps a script back until the page's DOM is parsed, unless
        // it is asked not to.
        if (!injectImmediately && page.readyState === 'loading') return new Promise(() => {});
        if (func.name === '_fsbReadyStateInPage') return [{ result: page.readyState }];
        if (func.name === '_fsbDomQuietInPage') return [{ result: { quiet: page.domQuiet.length > 1 ? page.domQuiet.shift() : page.domQuiet[0] } }];
        if (func.name === '_fsbPageAnswersInPage') return [{ result: true }];
        return [{ result: null }];
      },
    },
  };
  const browser = {
    chrome, calls, page, tabs, listeners,
    onNavigate: null,
    listenerCount: () => Object.values(listeners).reduce((sum, list) => sum + list.length, 0),
    // The steps of one page load in the main frame of a tab.
    commit(to, id = 7) {
      const tab = tabs.get(id);
      Object.assign(tab, { url: to, title: '', status: 'loading' });
      delete tab.pendingUrl;
      page.readyState = 'loading';
      emit('committed', { tabId: id, frameId: 0, url: to });
    },
    domReady(id = 7) {
      page.readyState = 'interactive';
      emit('dom', { tabId: id, frameId: 0, url: tabs.get(id).url });
    },
    complete(title = 'Cart', id = 7) {
      Object.assign(tabs.get(id), { status: 'complete', title });
      page.readyState = 'complete';
      emit('completed', { tabId: id, frameId: 0, url: tabs.get(id).url });
    },
    fail(error, id = 7) { emit('error', { tabId: id, frameId: 0, url: tabs.get(id).url, error }); },
    // The tab's own status event, without a load event from the navigation API.
    statusComplete(id = 7) {
      tabs.get(id).status = 'complete';
      for (const fn of (listeners.updated || []).slice()) fn(id, { status: 'complete' }, { ...tabs.get(id) });
    },
    emit,
  };
  return browser;
}

let browser = makeBrowser();
global.chrome = browser.chrome;
global.automationLogger = { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} };
global.fsbAgentRegistryInstance = {
  hasAgent: () => true,
  getAgentTabs: () => [],
  getOwner: () => 'agent_a',
  async bindTab(agentId, tabId) { return { agentId, tabId, ownershipToken: 'tok' }; },
  isOwnedBy: () => true,
  stampAgentNavigation() {},
};
global.FsbDebuggerSessions = { async retain() {}, async releaseUnowned() {}, isReady: () => true, isAttachedTo: () => true };
const dispatcher = require(path.join(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));
const routes = dispatcher.MCP_PHASE199_TOOL_ROUTES;

function use(options) {
  browser = makeBrowser(options);
  global.chrome = browser.chrome;
  dispatcher._setFastWaitsForTest(false);
  delete globalThis.FsbNetQuiet;
  return browser;
}

const after = (ms, fn) => setTimeout(fn, ms);
const SHORT = { capMs: 400, afterDomMs: 80 };

// Runs fn with every timer firing at once and the clock moved on by its
// delay, so a limit is reached without waiting it out. `skipped` is what that
// clock says fn took. The timers alone can add up to a millisecond or two less,
// since a wait sets its timer for what is left of its limit by then.
async function withSkippedClock(fn) {
  const realSetTimeout = global.setTimeout;
  const realNow = Date.now;
  const began = realNow();
  let skipped = 0;
  global.setTimeout = (callback, ms, ...args) => realSetTimeout(() => { skipped += ms || 0; callback(...args); }, 0);
  Date.now = () => realNow() + skipped;
  try {
    return { value: await fn(), skipped: Date.now() - began };
  } finally {
    global.setTimeout = realSetTimeout;
    Date.now = realNow;
  }
}

// ---- the watch ----------------------------------------------------------------------

test('a page whose DOM is not parsed is answered a while after it arrived', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  const started = Date.now();
  assert.deepEqual(await watch.until({ capMs: 2000, afterCommitMs: 80, afterDomMs: 1000 }), { state: 'loading' });
  const took = Date.now() - started;
  assert.ok(took >= 75 && took < 300, `afterCommitMs, not the whole limit: ${took} ms`);
  watch.dispose();
});

test('a page parsed late is not given the time after its DOM on top', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  after(60, () => b.domReady());
  const started = Date.now();
  assert.deepEqual(await watch.until({ capMs: 2000, afterCommitMs: 120, afterDomMs: 1000 }), { state: 'interactive' });
  const took = Date.now() - started;
  assert.ok(took >= 115 && took < 400, `counted from the page's arrival: ${took} ms`);
  watch.dispose();
});

test("the time after a page's arrival does not run while its server has not answered", async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  Object.assign(b.tabs.get(7), { pendingUrl: CART, status: 'loading' });
  after(150, () => b.commit(CART));
  after(180, () => b.complete());
  assert.deepEqual(await watch.until({ capMs: 2000, afterCommitMs: 60, afterDomMs: 40 }), { state: 'complete' });
  watch.dispose();
});

test('a page that was there before the watch counts from the wait', async () => {
  const b = use({ status: 'loading', readyState: 'loading' });
  const watch = dispatcher.watchTabLoad(7);
  after(30, () => b.statusComplete());
  assert.deepEqual(await watch.until({ capMs: 2000, afterCommitMs: 200, afterDomMs: 1000 }), { state: 'complete' });
  watch.dispose();
  const stuck = use({ status: 'loading', readyState: 'loading' });
  const second = dispatcher.watchTabLoad(7);
  const started = Date.now();
  assert.deepEqual(await second.until({ capMs: 2000, afterCommitMs: 80, afterDomMs: 1000 }), { state: 'loading' });
  assert.ok(Date.now() - started < 300);
  second.dispose();
  assert.equal(stuck.listenerCount(), 0);
});

test('a page whose DOM is not parsed is asked for its state at once', async () => {
  // Kept back until the DOM is parsed, the question alone took 750 ms.
  const b = use({ status: 'loading', readyState: 'loading' });
  const watch = dispatcher.watchTabLoad(7);
  const started = Date.now();
  assert.deepEqual(await watch.until({ capMs: 60, afterDomMs: 30 }), { state: 'loading' });
  assert.ok(Date.now() - started < 300, `took ${Date.now() - started} ms`);
  assert.deepEqual(b.calls.scripts.map((script) => script.name), ['_fsbReadyStateInPage']);
  watch.dispose();
});

test('a tab that has loaded is complete at once, with no script in its page', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  assert.deepEqual(await watch.until(SHORT), { state: 'complete' });
  assert.deepEqual(b.calls.scripts, []);
  watch.dispose();
  assert.equal(b.listenerCount(), 0);
});

test('a loading page is complete when its load event comes', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  after(10, () => b.domReady());
  after(30, () => b.complete());
  const started = Date.now();
  assert.deepEqual(await watch.until(SHORT), { state: 'complete' });
  assert.ok(Date.now() - started < 80, 'it did not wait out the limit after the DOM was parsed');
  watch.dispose();
});

test('events that came before the caller looked are not missed', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  b.domReady();
  b.complete();
  // The tab's own status is not asked to say so.
  b.tabs.get(7).status = 'loading';
  assert.deepEqual(await watch.until(SHORT), { state: 'complete' });
  watch.dispose();
});

test('a page whose load event does not come is interactive a while after its DOM was parsed', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  after(10, () => b.domReady());
  const started = Date.now();
  assert.deepEqual(await watch.until(SHORT), { state: 'interactive' });
  const took = Date.now() - started;
  assert.ok(took >= 80 && took < 300, `afterDomMs after the DOM, not the whole limit: ${took} ms`);
  watch.dispose();
});

test('a page whose DOM is not parsed by the limit is still loading', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  const started = Date.now();
  assert.deepEqual(await watch.until({ capMs: 120, afterDomMs: 40 }), { state: 'loading' });
  assert.ok(Date.now() - started >= 110);
  watch.dispose();
});

test('a watch opened on a page that is already parsed asks the page how far it is', async () => {
  const b = use({ status: 'loading', readyState: 'interactive' });
  const watch = dispatcher.watchTabLoad(7);
  const started = Date.now();
  assert.deepEqual(await watch.until(SHORT), { state: 'interactive' });
  assert.ok(Date.now() - started < 300, 'counted from now, not the whole limit');
  assert.deepEqual(b.calls.scripts.map((call) => call.name), ['_fsbReadyStateInPage']);
  watch.dispose();

  const done = use({ status: 'loading', readyState: 'complete' });
  const second = dispatcher.watchTabLoad(7);
  assert.deepEqual(await second.until(SHORT), { state: 'complete' });
  second.dispose();
  assert.equal(done.listenerCount(), 0);
});

test('a page that cannot be asked waits for its events', async () => {
  const b = use({ status: 'loading', scriptable: false });
  const watch = dispatcher.watchTabLoad(7);
  after(20, () => b.complete());
  assert.deepEqual(await watch.until(SHORT), { state: 'complete' });
  watch.dispose();
});

test('a navigation that has not committed is waited for first', async () => {
  const b = use();
  b.tabs.get(7).pendingUrl = CART;
  const watch = dispatcher.watchTabLoad(7);
  after(15, () => b.commit(CART));
  after(30, () => b.complete());
  // The tab still reads complete, for the page it is leaving.
  assert.deepEqual(await watch.until(SHORT), { state: 'complete' });
  assert.equal(b.tabs.get(7).url, CART);
  watch.dispose();

  // A new tab still on about:blank whose destination was asked for.
  const blank = use({ url: 'about:blank' });
  const opening = dispatcher.watchTabLoad(7);
  after(15, () => blank.commit(CART));
  after(30, () => blank.complete());
  assert.deepEqual(await opening.until({ ...SHORT, awaitCommit: true }), { state: 'complete' });
  assert.equal(blank.tabs.get(7).url, CART);
  opening.dispose();

  // One that never commits is still loading at the limit.
  const stuck = use({ url: 'about:blank' });
  const never = dispatcher.watchTabLoad(7);
  assert.deepEqual(await never.until({ capMs: 100, afterDomMs: 40, awaitCommit: true }), { state: 'loading' });
  never.dispose();
  assert.equal(stuck.listenerCount(), 0);
});

test('a second document (a redirect by script) starts the wait over', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(HOME);
  b.domReady();
  // The new document is parsed later than the first one's limit would allow.
  after(20, () => b.commit(CART));
  after(110, () => b.domReady());
  after(140, () => b.complete());
  assert.deepEqual(await watch.until({ capMs: 600, afterDomMs: 60 }), { state: 'complete' });
  assert.equal(b.tabs.get(7).url, CART);
  watch.dispose();
});

test('a page that fails to load says why, and a closed tab is gone', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  after(10, () => b.fail('net::ERR_CONNECTION_RESET'));
  assert.deepEqual(await watch.until(SHORT), { state: 'failed', error: 'net::ERR_CONNECTION_RESET' });
  watch.dispose();

  const closing = use();
  const second = dispatcher.watchTabLoad(7);
  closing.commit(CART);
  after(10, () => closing.chrome.tabs.remove(7));
  assert.deepEqual(await second.until(SHORT), { state: 'gone' });
  second.dispose();
});

test('an aborted navigation is not the failure of the page that is there', async () => {
  // The page starts a download while it loads.
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  after(10, () => b.emit('error', { tabId: 7, frameId: 0, url: `${HOME}file.zip`, error: 'net::ERR_ABORTED' }));
  after(30, () => b.complete());
  assert.deepEqual(await watch.until(SHORT), { state: 'complete' });
  watch.dispose();

  // It gives way to another page: its own load is aborted just before that
  // page commits.
  const moving = use();
  const second = dispatcher.watchTabLoad(7);
  moving.commit(HOME);
  after(10, () => moving.fail('net::ERR_ABORTED'));
  after(15, () => moving.commit(CART));
  after(30, () => moving.complete());
  assert.deepEqual(await second.until(SHORT), { state: 'complete' });
  assert.equal(moving.tabs.get(7).url, CART);
  second.dispose();

  // Its own load was stopped: the tab says that it is at rest.
  const stopped = use();
  const third = dispatcher.watchTabLoad(7);
  stopped.commit(CART);
  after(10, () => { stopped.fail('net::ERR_ABORTED'); stopped.statusComplete(); });
  assert.deepEqual(await third.until(SHORT), { state: 'complete' });
  third.dispose();

  // In a tab that was opened for it, an aborted navigation leaves no page.
  const blank = use({ url: 'about:blank' });
  const fourth = dispatcher.watchTabLoad(7);
  blank.tabs.get(7).pendingUrl = `${HOME}file.zip`;
  after(10, () => blank.fail('net::ERR_ABORTED'));
  assert.deepEqual(await fourth.until({ ...SHORT, awaitCommit: true }), { state: 'failed', error: 'net::ERR_ABORTED' });
  fourth.dispose();
  assert.equal(blank.listenerCount(), 0);
});

test('a new tab whose page cannot be reached fails at once, not at the limit', async () => {
  const b = use({ url: 'about:blank' });
  const watch = dispatcher.watchTabLoad(7);
  b.tabs.get(7).pendingUrl = 'http://127.0.0.1:9/never';
  after(10, () => b.fail('net::ERR_CONNECTION_REFUSED'));
  const started = Date.now();
  assert.deepEqual(await watch.until({ ...SHORT, awaitCommit: true }), { state: 'failed', error: 'net::ERR_CONNECTION_REFUSED' });
  assert.ok(Date.now() - started < 200);
  watch.dispose();

  // The error came before the caller looked.
  const early = use({ url: 'about:blank' });
  const second = dispatcher.watchTabLoad(7);
  early.fail('net::ERR_NAME_NOT_RESOLVED');
  assert.deepEqual(await second.until({ ...SHORT, awaitCommit: true }), { state: 'failed', error: 'net::ERR_NAME_NOT_RESOLVED' });
  second.dispose();
});

test('in a tab that is leaving a page, an error before the commit belongs to that page', async () => {
  const b = use({ status: 'loading' });
  b.tabs.get(7).pendingUrl = CART;
  const watch = dispatcher.watchTabLoad(7);
  // The new navigation aborts the load of the page being left.
  b.fail('net::ERR_ABORTED');
  after(15, () => b.commit(CART));
  after(30, () => b.complete());
  assert.deepEqual(await watch.until(SHORT), { state: 'complete' });
  watch.dispose();
});

test("the tab's own status stands in for a load event that is not reported", async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  after(15, () => b.statusComplete());
  const started = Date.now();
  assert.deepEqual(await watch.until({ capMs: 2000, afterDomMs: 1000 }), { state: 'complete' });
  assert.ok(Date.now() - started < 300, 'at the event, not at the limit');
  watch.dispose();

  // While a navigation has yet to commit, that status is the old page's.
  const blank = use({ url: 'about:blank' });
  const opening = dispatcher.watchTabLoad(7);
  blank.tabs.get(7).pendingUrl = CART;
  after(5, () => blank.statusComplete());
  after(40, () => blank.commit(CART));
  after(60, () => blank.complete());
  const began = Date.now();
  assert.deepEqual(await opening.until({ ...SHORT, awaitCommit: true }), { state: 'complete' });
  assert.ok(Date.now() - began >= 55, 'it waited for the new page');
  assert.equal(blank.tabs.get(7).url, CART);
  opening.dispose();
  assert.equal(blank.listenerCount(), 0);
});

test('other tabs and frames inside the page do not count', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  b.emit('completed', { tabId: 8, frameId: 0, url: CART });
  b.emit('completed', { tabId: 7, frameId: 3, url: 'https://ads.example/frame' });
  b.emit('error', { tabId: 7, frameId: 3, url: 'https://ads.example/frame', error: 'net::ERR_BLOCKED_BY_CLIENT' });
  assert.deepEqual(await watch.until({ capMs: 80, afterDomMs: 40 }), { state: 'loading' });
  watch.dispose();
});

test('a load event the browser never sent does not cost the page its state', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  b.domReady();
  after(20, () => { b.tabs.get(7).status = 'complete'; });
  assert.deepEqual(await watch.until({ capMs: 300, afterDomMs: 60 }), { state: 'complete' });
  watch.dispose();
});

test('there is no watch without navigation events', () => {
  const b = use();
  delete b.chrome.webNavigation.onCompleted;
  assert.equal(dispatcher.watchTabLoad(7), null);
  assert.equal(dispatcher.watchTabLoad(undefined), null);
});

// ---- what a result gains ------------------------------------------------------------

test('commit is the default and waits for nothing', async () => {
  const b = use({ status: 'loading' });
  assert.equal(await dispatcher._fsbAwaitPageLoad(7, {}), null);
  assert.equal(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'commit' }), null);
  assert.equal(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'soon' }), null, 'an unknown value is the default');
  assert.deepEqual(b.calls.scripts, []);
  assert.equal(b.listenerCount(), 0);
  // A watch the caller opened is closed all the same.
  const watch = dispatcher.watchTabLoad(7);
  assert.equal(await dispatcher._fsbAwaitPageLoad(7, {}, watch), null);
  assert.equal(b.listenerCount(), 0);
});

test('load answers loaded: true once the page has loaded', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  after(20, () => b.complete());
  assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'load' }, watch), { loaded: true });
  assert.equal(b.listenerCount(), 0);
});

test('a page still loading at the limit answers pending: true', async () => {
  const b = use();
  b.commit(CART);
  b.domReady();
  const { value, skipped } = await withSkippedClock(() => dispatcher._fsbAwaitPageLoad(7, { wait_until: 'load' }));
  assert.deepEqual(value, { pending: true, status: 'loading' });
  assert.ok(skipped >= 2000 && skipped < 4000, `two seconds after the DOM was parsed: ${skipped}`);
  assert.equal(b.listenerCount(), 0);

  // A script in the page that never comes keeps its DOM from being parsed.
  const stuck = use();
  stuck.commit(CART);
  const unparsed = await withSkippedClock(() => dispatcher._fsbAwaitPageLoad(7, { wait_until: 'load' }));
  assert.deepEqual(unparsed.value, { pending: true, status: 'loading' });
  assert.ok(unparsed.skipped >= 5000 && unparsed.skipped < 7000, `five seconds without a parsed DOM: ${unparsed.skipped}`);

  // A server that does not answer has sent no page to act on.
  const silent = use();
  silent.tabs.get(7).pendingUrl = CART;
  silent.tabs.get(7).status = 'loading';
  const whole = await withSkippedClock(() => dispatcher._fsbAwaitPageLoad(7, { wait_until: 'load' }));
  assert.deepEqual(whole.value, { pending: true, status: 'loading' });
  assert.ok(whole.skipped >= 10000 && whole.skipped < 12500, `ten seconds without an answer: ${whole.skipped}`);
});

test('a page that failed to load says so', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  b.fail('net::ERR_NAME_NOT_RESOLVED');
  assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'load' }, watch),
    { loaded: false, loadError: 'net::ERR_NAME_NOT_RESOLVED' });
});

test('with adaptive waits the default is load, and commit can still be asked for', async () => {
  const b = use();
  dispatcher._setFastWaitsForTest(true);
  try {
    assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, {}), { loaded: true });
    assert.equal(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'commit' }), null);
    assert.equal(b.listenerCount(), 0);
  } finally {
    dispatcher._setFastWaitsForTest(false);
  }
});

test('with the page in results the default is load too: there is no page to give at the commit', async () => {
  const b = use();
  dispatcher._setPageInResultsForTest(true);
  try {
    assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, {}), { loaded: true });
    assert.equal(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'commit' }), null);
    assert.equal(b.listenerCount(), 0);
  } finally {
    dispatcher._setPageInResultsForTest(false);
  }
  assert.equal(await dispatcher._fsbAwaitPageLoad(7, {}), null, 'and commit again with the flag off');
});

test('settle waits for the DOM to be quiet after the load, and says whether it was', async () => {
  const b = use();
  assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'settle' }), { loaded: true, settled: true });
  // Nothing watched the page's requests, so the DOM has to be quiet for longer.
  const [quiet] = b.calls.scripts.filter((call) => call.name === '_fsbDomQuietInPage');
  assert.equal(quiet.args[0], 500);
  assert.ok(quiet.args[1] > 900 && quiet.args[1] <= 1000, String(quiet.args[1]));

  const busy = use();
  busy.page.domQuiet = [false];
  const { value } = await withSkippedClock(() => dispatcher._fsbAwaitPageLoad(7, { wait_until: 'settle' }));
  assert.deepEqual(value, { loaded: true, settled: false });
});

// A watch on the tab's requests with one in flight, which ends when it is waited for.
function requestWatch() {
  const log = { opened: 0, idle: 0, ended: 0 };
  let busy = true;
  let lastActivityAt = Date.now();
  globalThis.FsbNetQuiet = {
    watch: async () => {
      log.opened += 1;
      return {
        seen: () => 1,
        busy: () => busy,
        lastActivityAt: () => lastActivityAt,
        idle: async () => { log.idle += 1; busy = false; lastActivityAt = Date.now() - 600; return true; },
        end: () => { log.ended += 1; },
      };
    },
  };
  return log;
}

test("settle waits for the page's requests too, where they can be watched", async () => {
  // quietMs: with a watch from before the page loaded, and with one opened after.
  for (const [early, quietMs] of [[true, 120], [false, 500]]) {
    const b = use();
    const log = requestWatch();
    try {
      const watch = dispatcher.watchTabLoad(7);
      if (early) await watch.watchRequests();
      assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'settle' }, watch), { loaded: true, settled: true });
      assert.deepEqual(log, { opened: 1, idle: 1, ended: 1 }, 'one watch, its request waited for, then closed');
      const [quiet] = b.calls.scripts.filter((call) => call.name === '_fsbDomQuietInPage');
      assert.equal(quiet.args[0], quietMs, early ? 'watched from the start' : 'opened after the page had sent requests');
      assert.equal(b.listenerCount(), 0);
    } finally {
      delete globalThis.FsbNetQuiet;
    }
  }
});

test('a request watch that opens after the load watch was closed is closed too', async () => {
  use();
  const log = requestWatch();
  try {
    const watch = dispatcher.watchTabLoad(7);
    const opening = watch.watchRequests();
    watch.dispose();
    await opening;
    assert.equal(log.ended, 1);
    assert.equal(watch.requests(), null);
  } finally {
    delete globalThis.FsbNetQuiet;
  }
});

// ---- settle with the real request watch ----------------------------------------------

const netQuiet = require(path.join(__dirname, '..', 'extension', 'utils', 'net-quiet.js'));

// The browser with a debugger that answers, and the real watch reading its events.
function useNetwork(options) {
  const b = use(options);
  const order = [];
  b.chrome.debugger = { async sendCommand(_target, method) { order.push(method); return {}; } };
  const update = b.chrome.tabs.update;
  b.chrome.tabs.update = async (id, props) => { order.push('tabs.update'); return update(id, props); };
  globalThis.FsbNetQuiet = netQuiet;
  const send = (method, params, tabId) => netQuiet._handleEvent({ tabId }, method, params);
  return {
    b, order,
    request: (requestId, { type = 'Fetch', loaderId = 'new', frameId = 'main', url = 'https://shop.example/api', tabId = 7 } = {}) => (
      send('Network.requestWillBeSent', { requestId, type, loaderId, frameId, request: { url } }, tabId)),
    finished: (requestId, tabId = 7) => send('Network.loadingFinished', { requestId }, tabId),
    navigated: (loaderId, parentId, tabId = 7) => (
      send('Page.frameNavigated', { frame: { id: parentId ? 'child' : 'main', loaderId, ...(parentId ? { parentId } : {}) } }, tabId)),
    detached: (frameId, reason, tabId = 7) => send('Page.frameDetached', { frameId, reason }, tabId),
  };
}

test('settle waits for a request the page sent as it loaded, in navigate and in open_tab', async () => {
  for (const tool of ['navigate', 'open_tab']) {
    const net = useNetwork();
    let answeredAt = 0;
    net.b.onNavigate = (id, to) => {
      net.request('doc', { type: 'Document', tabId: id });
      net.b.commit(to, id);
      net.navigated('new', null, id);
      // Sent before the load event, answered well after it.
      net.request('list', { tabId: id });
      net.finished('doc', id);
      after(5, () => net.b.complete('Cart', id));
      after(250, () => { answeredAt = Date.now(); net.finished('list', id); });
    };
    const params = { url: CART, agentId: 'agent_a', wait_until: 'settle', ...(tool === 'navigate' ? { tabId: 7 } : {}) };
    try {
      const result = tool === 'navigate'
        ? await routes.navigate.handler({ tool, params, client: null })
        : await dispatcher.dispatchMcpToolRoute({ tool, params, payload: {} });
      assert.equal(result.success, true, JSON.stringify(result));
      assert.equal(result.loaded, true);
      assert.equal(result.settled, true, `${tool}: ${JSON.stringify(result)}`);
      assert.ok(answeredAt > 0, `${tool} answered before the request it had to wait for`);
      assert.ok(net.order.indexOf('Network.enable') >= 0
        && net.order.indexOf('Network.enable') < net.order.indexOf('tabs.update'), `${tool}: ${net.order.join(', ')}`);
      assert.equal(net.order.at(-1), 'Network.disable', 'the watch is closed');
      assert.equal(net.b.listenerCount(), 0);
    } finally {
      delete globalThis.FsbNetQuiet;
    }
  }
});

test('settle says false when a request is still open at its limit', async () => {
  const net = useNetwork();
  net.b.onNavigate = (id, to) => {
    net.b.commit(to, id);
    net.navigated('new');
    net.request('poll');
    after(5, () => net.b.complete('Cart', id));
  };
  try {
    const began = Date.now();
    const result = await routes.navigate.handler({
      tool: 'navigate', params: { tabId: 7, url: CART, agentId: 'agent_a', wait_until: 'settle' }, client: null
    });
    assert.equal(result.loaded, true);
    assert.equal(result.settled, false);
    const took = Date.now() - began;
    assert.ok(took >= 950 && took < 2000, `a second after the load: ${took} ms`);
  } finally {
    delete globalThis.FsbNetQuiet;
  }
});

test('only settle watches the requests of a page', async () => {
  for (const wait of ['commit', 'load']) {
    const net = useNetwork();
    loadsPages(net.b);
    try {
      await routes.navigate.handler({ tool: 'navigate', params: { tabId: 7, url: CART, agentId: 'agent_a', wait_until: wait }, client: null });
      assert.deepEqual(net.order, ['tabs.update'], wait);
    } finally {
      delete globalThis.FsbNetQuiet;
    }
  }
});

test('the request watch lets go of requests whose end it will not hear', async () => {
  const net = useNetwork();
  const watch = await netQuiet.watch(7);
  try {
    // A new page: what the one before it had asked for is over.
    net.request('old', { loaderId: 'old' });
    net.request('doc', { type: 'Document', loaderId: 'new' });
    net.navigated('frame-loader', 'main');
    assert.equal(watch.busy(), true);
    net.finished('doc');
    assert.equal(watch.busy(), true, 'a frame inside the page that navigates ends nothing');
    const idle = watch.idle(Date.now() + 1000);
    net.navigated('new');
    assert.equal(await idle, true, 'and a wait for them ends');
    assert.equal(watch.busy(), false);

    // The new page's own requests stay.
    net.request('list', { loaderId: 'new' });
    net.navigated('new');
    assert.equal(watch.busy(), true);
    net.finished('list');

    // A frame from another site gets a process of its own as its document arrives.
    net.request('ad', { type: 'Document', loaderId: 'ad', frameId: 'child' });
    net.detached('other', 'remove');
    assert.equal(watch.busy(), true, "another frame's end is not this one's");
    net.detached('child', 'swap');
    assert.equal(watch.busy(), false);

    // An extension's own files are not the page's requests.
    const seen = watch.seen();
    const lastActivityAt = watch.lastActivityAt();
    await new Promise((resolve) => after(5, resolve));
    net.request('strings', { url: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/_locales/en/messages.json' });
    net.finished('strings');
    assert.equal(watch.busy(), false);
    assert.equal(watch.seen(), seen);
    assert.equal(watch.lastActivityAt(), lastActivityAt, 'nor do they put off the quiet');
  } finally {
    watch.end();
    delete globalThis.FsbNetQuiet;
  }
});

test('settle on a page that never loaded has nothing to settle', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  b.fail('net::ERR_CONNECTION_RESET');
  assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'settle' }, watch), { loaded: false, loadError: 'net::ERR_CONNECTION_RESET' });
  assert.equal(b.calls.scripts.some((call) => call.name === '_fsbDomQuietInPage'), false);
});

// ---- a page that opens a dialog as it loads ------------------------------------------

const dialogWatch = require(path.join(__dirname, '..', 'extension', 'utils', 'dialog-watch.js'));
delete globalThis.FsbDialogWatch;

const ALERT = { type: 'alert', message: 'Session expired' };
const alertNote = (tool) => `A JavaScript alert ("Session expired") opened during ${tool}, and the page waits for the answer before anything else runs there. press_key Enter or press_key Escape closes it.`;

// The browser with the real dialog watch. While a dialog is open nothing the
// extension injects in the page answers, as in Chrome.
async function withDialogs(options, fn) {
  const b = use(options);
  globalThis.FsbDialogWatch = dialogWatch;
  const held = new Set();
  const run = b.chrome.scripting.executeScript;
  b.chrome.scripting.executeScript = async (injection) => {
    const answer = await run(injection);
    return held.has(injection.target.tabId) ? new Promise(() => {}) : answer;
  };
  const open = (id = 7, dialog = ALERT) => {
    held.add(id);
    dialogWatch.handleEvent({ tabId: id }, 'Page.javascriptDialogOpening', dialog);
  };
  const close = (id = 7) => {
    held.delete(id);
    dialogWatch.handleEvent({ tabId: id }, 'Page.javascriptDialogClosed', { result: true });
  };
  try {
    return await fn({ b, open, close });
  } finally {
    for (const id of b.tabs.keys()) dialogWatch.forget(id);
    delete globalThis.FsbDialogWatch;
  }
}

test('the wait ends when a dialog opens, and does not start while one is open', async () => {
  await withDialogs({}, async ({ b, open, close }) => {
    const watch = dispatcher.watchTabLoad(7);
    b.commit(CART);
    after(20, () => open());
    const began = Date.now();
    assert.deepEqual(await watch.until({ capMs: 2000, afterDomMs: 1000 }), { state: 'dialog' });
    // Open already: the page, which could not answer, is not asked.
    const asked = b.calls.scripts.length;
    assert.deepEqual(await watch.until({ capMs: 2000, afterDomMs: 1000 }), { state: 'dialog' });
    assert.equal(b.calls.scripts.length, asked);
    assert.ok(Date.now() - began < 500, 'at the dialog, not at the limit');

    // Answered, the page goes on, and the wait with it.
    close();
    after(20, () => b.complete());
    assert.deepEqual(await watch.until({ capMs: 2000, afterDomMs: 1000 }), { state: 'complete' });
    watch.dispose();
    assert.equal(b.listenerCount(), 0);
  });
});

test("another tab's dialog holds nothing up", async () => {
  await withDialogs({}, async ({ b, open }) => {
    const watch = dispatcher.watchTabLoad(7);
    b.commit(CART);
    after(5, () => open(8));
    after(30, () => b.complete());
    assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'load' }, watch), { loaded: true });
    dialogWatch.forget(8);
  });
});

test('navigate, refresh and open_tab name the dialog a loading page opened', async () => {
  for (const tool of ['navigate', 'refresh', 'open_tab']) {
    await withDialogs({}, async ({ b, open }) => {
      b.onNavigate = (id, to) => { b.commit(to, id); after(10, () => open(id)); };
      const began = Date.now();
      const params = { agentId: 'agent_a', wait_until: 'load', ...(tool === 'open_tab' ? { url: CART } : { tabId: 7, url: CART }) };
      const result = tool === 'open_tab'
        ? await dispatcher.dispatchMcpToolRoute({ tool, params, payload: {} })
        : await routes[tool].handler({ tool, params, client: null });
      assert.ok(Date.now() - began < 1500, `${tool} waited ${Date.now() - began} ms`);
      assert.equal(result.success, true, JSON.stringify(result));
      assert.equal(result.pending, true, tool);
      assert.equal(result.status, 'loading', tool);
      assert.deepEqual(result.dialog, ALERT, tool);
      assert.equal('loaded' in result, false, tool);
      if (tool === 'open_tab') {
        assert.ok(result.note.startsWith(`${alertNote(tool)} This tab is in the background`), result.note);
        assert.deepEqual(result.change_report?.dialogs_opened ?? [{ type: 'alert', text: ALERT.message }],
          [{ type: 'alert', text: ALERT.message }]);
      } else {
        assert.equal(result.note, alertNote(tool));
      }
      assert.equal(b.listenerCount(), 0);
    });
  }
});

test('a dialog on a page that has loaded is named beside loaded: true, and settle stops at it', async () => {
  await withDialogs({}, async ({ b, open }) => {
    const watch = dispatcher.watchTabLoad(7);
    b.commit(CART);
    b.complete();
    open();
    assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'settle' }, watch, { tool: 'navigate' }),
      { loaded: true, settled: false, dialog: ALERT, note: alertNote('navigate') });
    assert.equal(b.calls.scripts.some((call) => call.name === '_fsbDomQuietInPage'), false, 'the page is not asked');
  });

  // It opens while the page's quiet is waited for: that answer never comes.
  await withDialogs({}, async ({ b, open }) => {
    const run = b.chrome.scripting.executeScript;
    b.chrome.scripting.executeScript = (injection) => {
      if (injection.func.name !== '_fsbDomQuietInPage') return run(injection);
      after(20, () => open());
      return new Promise(() => {});
    };
    const began = Date.now();
    const result = await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'settle' }, null, { tool: 'navigate' });
    assert.deepEqual(result, { loaded: true, settled: false, dialog: ALERT, note: alertNote('navigate') });
    assert.ok(Date.now() - began < 500, `${Date.now() - began} ms`);
  });
});

test('a dialog that opens while the page is asked how far it is ends that too', async () => {
  await withDialogs({ status: 'loading' }, async ({ b, open }) => {
    const run = b.chrome.scripting.executeScript;
    b.chrome.scripting.executeScript = (injection) => {
      if (injection.func.name !== '_fsbReadyStateInPage') return run(injection);
      after(20, () => open());
      return new Promise(() => {});
    };
    const began = Date.now();
    assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'load' }, null, { tool: 'go_back' }),
      { pending: true, status: 'loading', dialog: ALERT, note: alertNote('go_back') });
    assert.ok(Date.now() - began < 500, `${Date.now() - began} ms`);
    assert.equal(b.listenerCount(), 0);
  });
});

// ---- the tools ----------------------------------------------------------------------

// The page loads as a real one does: commit at once, DOM, then load.
function loadsPages(b, { domAfter = 5, loadAfter = 25, title = 'Cart' } = {}) {
  b.onNavigate = (id, to) => {
    b.commit(to, id);
    after(domAfter, () => b.domReady(id));
    after(loadAfter, () => b.complete(title, id));
  };
}

test('navigate answers at the commit by default: no title yet, nothing said about the load', async () => {
  const b = use();
  loadsPages(b);
  const result = await routes.navigate.handler({ tool: 'navigate', params: { tabId: 7, url: CART, agentId: 'agent_a' }, client: null });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.url, CART);
  assert.equal(result.title, '');
  assert.equal('loaded' in result, false);
  assert.equal('pending' in result, false);
  await new Promise((resolve) => after(40, resolve));
  assert.equal(b.listenerCount(), 0);
});

test('navigate with wait_until load answers with the loaded page', async () => {
  const b = use();
  loadsPages(b);
  const result = await routes.navigate.handler({
    tool: 'navigate', params: { tabId: 7, url: CART, agentId: 'agent_a', wait_until: 'load' }, client: null
  });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.loaded, true);
  assert.equal(result.title, 'Cart', 'the title the page has once loaded');
  assert.equal(result.url, CART);
  assert.equal(b.listenerCount(), 0);
});

test('navigate reports the URL a loaded page redirected to', async () => {
  const b = use();
  b.onNavigate = (id, to) => {
    b.commit(to, id);
    after(5, () => b.commit(`${to}?step=2`, id));
    after(15, () => b.complete('Cart, step 2', id));
  };
  const result = await routes.navigate.handler({
    tool: 'navigate', params: { tabId: 7, url: CART, agentId: 'agent_a', wait_until: 'load' }, client: null
  });
  assert.equal(result.url, `${CART}?step=2`);
  assert.equal(result.title, 'Cart, step 2');
  assert.equal(result.loaded, true);
});

test('refresh and open_tab wait the same way when asked', async () => {
  const b = use();
  loadsPages(b, { title: 'Shop, again' });
  const refreshed = await routes.refresh.handler({ tool: 'refresh', params: { tabId: 7, agentId: 'agent_a', wait_until: 'load' }, client: null });
  assert.equal(refreshed.success, true, JSON.stringify(refreshed));
  assert.equal(refreshed.loaded, true);
  assert.equal(refreshed.title, 'Shop, again');

  const fresh = use();
  loadsPages(fresh);
  const opened = await dispatcher.dispatchMcpToolRoute({
    tool: 'open_tab', params: { agentId: 'agent_a', url: CART, wait_until: 'load' }, payload: {}
  });
  assert.equal(opened.success, true, JSON.stringify(opened));
  assert.equal(opened.url, CART);
  assert.equal(opened.title, 'Cart');
  assert.equal(opened.loaded, true);
  assert.equal('status' in opened, false, 'not loading any more');
  assert.equal(fresh.listenerCount(), 0);

  // A page that cannot be reached is said at once, with the reason.
  const dead = use();
  dead.onNavigate = (id) => dead.fail('net::ERR_CONNECTION_REFUSED', id);
  const began = Date.now();
  const refused = await dispatcher.dispatchMcpToolRoute({
    tool: 'open_tab', params: { agentId: 'agent_a', url: 'http://127.0.0.1:9/never', wait_until: 'load' }, payload: {}
  });
  assert.equal(refused.success, true, JSON.stringify(refused));
  assert.equal(refused.loaded, false);
  assert.equal(refused.loadError, 'net::ERR_CONNECTION_REFUSED');
  assert.ok(Date.now() - began < 1000, 'not after the limit');
  assert.equal(dead.listenerCount(), 0);

  // By default open_tab still answers for a tab that is on its way.
  const plain = use();
  loadsPages(plain);
  const early = await dispatcher.dispatchMcpToolRoute({ tool: 'open_tab', params: { agentId: 'agent_a', url: CART }, payload: {} });
  assert.equal(early.status, 'loading');
  assert.equal('loaded' in early, false);
});

test('commit in a new tab waits until the page starts to arrive, and no longer', async () => {
  // Until the server answers, the tab shows about:blank, which no tool can read.
  const open = {
    open_tab: (params) => dispatcher.dispatchMcpToolRoute({ tool: 'open_tab', params: { agentId: 'agent_a', ...params }, payload: {} }),
    navigate: (params) => routes.navigate.handler({ tool: 'navigate', params: { agentId: 'agent_a', ...params }, client: null })
  };
  for (const [tool, call] of Object.entries(open)) {
    // Asked for, and as the default that it is without adaptive waits.
    for (const params of [{ url: CART, wait_until: 'commit' }, { url: CART }]) {
      const b = use();
      let shown = null;
      b.onNavigate = (id, to) => after(60, () => { b.commit(to, id); shown = id; });
      const began = Date.now();
      const opened = await call(params);
      const took = Date.now() - began;
      assert.equal(opened.success, true, JSON.stringify(opened));
      assert.equal(opened.tabId, shown, `${tool}: the page is there`);
      assert.equal(opened.url, CART);
      assert.equal(opened.status, 'loading');
      assert.equal('loaded' in opened, false);
      assert.equal('pending' in opened, false);
      assert.ok(took >= 55 && took < 400, `${tool} took ${took} ms`);
      assert.deepEqual(b.calls.scripts, [], 'the page is asked nothing');
      assert.equal(b.listenerCount(), 0);
    }
  }

  // A server that cannot be reached is said at once, one that does not
  // answer at the limit.
  const dead = use();
  dead.onNavigate = (id) => dead.fail('net::ERR_CONNECTION_REFUSED', id);
  const refused = await open.open_tab({ url: 'http://127.0.0.1:9/never', wait_until: 'commit' });
  assert.equal(refused.loaded, false);
  assert.equal(refused.loadError, 'net::ERR_CONNECTION_REFUSED');
  assert.equal(dead.listenerCount(), 0);
  const silent = use();
  const { value, skipped } = await withSkippedClock(() => open.open_tab({ url: CART, wait_until: 'commit' }));
  assert.equal(value.pending, true);
  assert.equal(value.status, 'loading');
  assert.ok(skipped >= 10000 && skipped < 12500, `ten seconds without an answer: ${skipped}`);
  assert.equal(silent.listenerCount(), 0);
});

test('a navigation that is refused leaves no watch behind', async () => {
  // Chrome refuses some addresses in tabs.update itself. The watch is open by
  // then, on the tab's events and with settle on its requests too.
  const REFUSED = 'Cannot navigate to a file URL without local file access.';
  const FILE = 'file:///tmp/a.html';
  const navigate = (params) => routes.navigate.handler({ tool: 'navigate', params: { agentId: 'agent_a', ...params }, client: null });
  const calls = {
    open_tab: (params) => dispatcher.dispatchMcpToolRoute({ tool: 'open_tab', params: { agentId: 'agent_a', ...params }, payload: {} }),
    'navigate into a new tab': navigate,
    'navigate in a tab': (params) => navigate({ tabId: 7, ...params })
  };
  const bindTab = global.fsbAgentRegistryInstance.bindTab;
  for (const fastWaits of [false, true]) {
    for (const [name, call] of Object.entries(calls)) {
      for (const wait_until of [undefined, 'commit', 'load', 'settle']) {
        const said = `${name}, wait_until ${wait_until}, adaptive waits ${fastWaits}`;
        const b = use();
        dispatcher._setFastWaitsForTest(fastWaits);
        let opened = 0;
        let ended = 0;
        globalThis.FsbNetQuiet = {
          async watch() { opened += 1; return { busy: () => false, lastActivityAt: () => 0, end() { ended += 1; } }; }
        };
        b.chrome.tabs.update = async () => { throw new Error(REFUSED); };
        try {
          const result = await call({ url: FILE, ...(wait_until ? { wait_until } : {}) });
          assert.equal(result.success, false, said);
          assert.match(JSON.stringify(result), /without local file access/, said);
          assert.equal(b.listenerCount(), 0, `${said}: no listener is left`);
          assert.equal(opened, wait_until === 'settle' ? 1 : 0, said);
          assert.equal(ended, opened, `${said}: its requests are watched no longer`);
        } finally {
          dispatcher._setFastWaitsForTest(false);
          delete globalThis.FsbNetQuiet;
        }
      }
    }
  }

  // The page came, but the tab is another agent's by then.
  const b = use();
  loadsPages(b);
  let ended = 0;
  globalThis.FsbNetQuiet = { async watch() { return { busy: () => false, lastActivityAt: () => 0, end() { ended += 1; } }; } };
  global.fsbAgentRegistryInstance.bindTab = async () => null;
  try {
    const taken = await navigate({ tabId: 7, url: CART, wait_until: 'settle' });
    assert.equal(taken.success, false, JSON.stringify(taken));
    assert.equal(b.listenerCount(), 0);
    assert.equal(ended, 1);
  } finally {
    global.fsbAgentRegistryInstance.bindTab = bindTab;
    delete globalThis.FsbNetQuiet;
  }
});

test('with adaptive waits the navigation tools wait for the load without being asked', async () => {
  const b = use();
  loadsPages(b);
  dispatcher._setFastWaitsForTest(true);
  try {
    const result = await routes.navigate.handler({ tool: 'navigate', params: { tabId: 7, url: CART, agentId: 'agent_a' }, client: null });
    assert.equal(result.loaded, true);
    assert.equal(result.title, 'Cart');
    const early = await routes.navigate.handler({
      tool: 'navigate', params: { tabId: 7, url: HOME, agentId: 'agent_a', wait_until: 'commit' }, client: null
    });
    assert.equal('loaded' in early, false);
  } finally {
    dispatcher._setFastWaitsForTest(false);
  }
});

test('with adaptive waits an action answered by its navigation waits for the page it opened', async () => {
  const run = async (fast) => {
    const b = use();
    dispatcher._setFastWaitsForTest(fast);
    try {
      const result = await dispatcher.runActionAcrossNavigation({
        toolName: 'click', tabId: 7,
        connectionClosed: () => true,
        execute: async () => {
          b.commit(CART);
          after(10, () => b.domReady());
          after(30, () => b.complete());
          return { success: false, outcome: 'unknown', mayHaveExecuted: true, error: 'The page went away.' };
        },
      });
      return { result, listeners: b.listenerCount() };
    } finally {
      dispatcher._setFastWaitsForTest(false);
    }
  };
  // The page in results waits for the opened page as adaptive waits do.
  dispatcher._setPageInResultsForTest(true);
  try {
    const paged = await run(false);
    assert.equal(paged.result.navigationTriggered, true);
    assert.equal(paged.result.loaded, true);
    assert.equal(paged.result.title, 'Cart');
    assert.equal(paged.listeners, 0);
  } finally {
    dispatcher._setPageInResultsForTest(false);
  }
  const fast = await run(true);
  assert.equal(fast.result.success, true, JSON.stringify(fast.result));
  assert.equal(fast.result.navigationTriggered, true);
  assert.equal(fast.result.loaded, true);
  assert.equal(fast.result.title, 'Cart');
  assert.equal(fast.listeners, 0);
  const plain = await run(false);
  assert.equal(plain.result.navigationTriggered, true);
  assert.equal('loaded' in plain.result, false);
  assert.equal(plain.result.title, '', 'answered at the commit, as before');
});

test('with adaptive waits an action that ends on an error page says that the page did not load', async () => {
  const DEAD = 'https://dead.example/';
  // Chrome shows an error page as a loaded tab at the new URL, and reports it
  // as a failure, not as a commit.
  const showErrorPage = (b, error = 'net::ERR_CONNECTION_REFUSED') => {
    Object.assign(b.tabs.get(7), { url: DEAD, title: 'dead.example', status: 'complete' });
    delete b.tabs.get(7).pendingUrl;
    b.emit('error', { tabId: 7, frameId: 0, url: DEAD, error });
  };
  const run = async (fast, act, answer) => {
    const b = use();
    dispatcher._setFastWaitsForTest(fast);
    try {
      const result = await dispatcher.runActionAcrossNavigation({
        toolName: 'click', tabId: 7,
        connectionClosed: () => !answer,
        execute: async () => {
          act(b);
          return answer ? { ...answer } : { success: false, outcome: 'unknown', mayHaveExecuted: true, error: 'The page went away.' };
        },
      });
      assert.equal(b.listenerCount(), 0);
      return result;
    } finally {
      dispatcher._setFastWaitsForTest(false);
    }
  };
  const closed = await run(true, showErrorPage);
  const left = await run(true, (b) => { b.tabs.get(7).pendingUrl = DEAD; after(20, () => showErrorPage(b)); },
    { success: true, hadEffect: true, _fsbUnloading: true });
  for (const result of [closed, left]) {
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.navigationTriggered, true);
    assert.equal(result.url, DEAD);
    assert.equal(result.loaded, false);
    assert.equal(result.loadError, 'net::ERR_CONNECTION_REFUSED');
  }
  // A page that came after the failed one is the answer.
  const recovered = await run(true, (b) => { showErrorPage(b); b.commit(CART); after(10, () => b.complete()); });
  assert.equal(recovered.loaded, true);
  assert.equal('loadError' in recovered, false);
  // Without adaptive waits nothing is said of the load, as before.
  assert.equal('loaded' in await run(false, showErrorPage), false);
});

test('with adaptive waits a screenshot asks for the wait that ends on a page at rest', async () => {
  const take = async (fast) => {
    use();
    const seen = [];
    globalThis.FsbScreenshotCapture = { capture: async (...args) => { seen.push(args); return { success: true }; } };
    dispatcher._setFastWaitsForTest(fast);
    try {
      const result = await dispatcher.MCP_PHASE199_MESSAGE_ROUTES['mcp:capture-screenshot'].handler({
        payload: { agentId: 'agent_a', tabId: 7 }, client: null
      });
      assert.equal(result.success, true, JSON.stringify(result));
      return seen;
    } finally {
      dispatcher._setFastWaitsForTest(false);
      delete globalThis.FsbScreenshotCapture;
    }
  };
  const fast = await take(true);
  assert.equal(fast.length, 1);
  assert.deepEqual(fast[0].slice(1), [7, { adaptiveSettle: true }]);
  // As before with the flag off: the engine gets no options.
  const plain = await take(false);
  assert.deepEqual(plain[0].slice(1), [7]);
});
