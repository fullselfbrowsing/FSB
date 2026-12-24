'use strict';

// When a navigation tool answers (wait_until in
// extension/ws/mcp-tool-dispatcher.js), against a fake chrome:
//
//   - commit answers when the page starts to arrive and waits for nothing;
//   - load waits for the page's load event, and settle after that for its
//     requests and its DOM to be quiet;
//   - a page whose load event has not come 2 s after its DOM was parsed, or
//     10 s after the wait began, is answered with pending: true;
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
      async executeScript({ target, func, args }) {
        calls.scripts.push({ tabId: target.tabId, name: func.name, args: args ? [...args] : [] });
        if (!scriptable) throw new Error('Cannot access contents of the page.');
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
global.FsbDebuggerSessions = { async retain() {}, isReady: () => true, isAttachedTo: () => true };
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
// delay, so a limit is reached without waiting it out.
async function withSkippedClock(fn) {
  const realSetTimeout = global.setTimeout;
  const realNow = Date.now;
  let skipped = 0;
  global.setTimeout = (callback, ms, ...args) => realSetTimeout(() => { skipped += ms || 0; callback(...args); }, 0);
  Date.now = () => realNow() + skipped;
  try {
    return { value: await fn(), skipped };
  } finally {
    global.setTimeout = realSetTimeout;
    Date.now = realNow;
  }
}

// ---- the watch ----------------------------------------------------------------------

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

  const slow = use();
  slow.commit(CART);
  slow.page.readyState = 'loading';
  const whole = await withSkippedClock(() => dispatcher._fsbAwaitPageLoad(7, { wait_until: 'load' }));
  assert.deepEqual(whole.value, { pending: true, status: 'loading' });
  assert.ok(whole.skipped >= 10000 && whole.skipped < 12500, `ten seconds without a parsed DOM: ${whole.skipped}`);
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
  const [quiet] = b.calls.scripts.filter((call) => call.name === '_fsbDomQuietInPage');
  assert.equal(quiet.args[0], 120);
  assert.ok(quiet.args[1] > 900 && quiet.args[1] <= 1000, String(quiet.args[1]));

  const busy = use();
  busy.page.domQuiet = [false];
  const { value } = await withSkippedClock(() => dispatcher._fsbAwaitPageLoad(7, { wait_until: 'settle' }));
  assert.deepEqual(value, { loaded: true, settled: false });
});

test("settle waits for the page's requests too, where they can be watched", async () => {
  const b = use();
  const log = { idle: 0, ended: 0 };
  let busy = true;
  let lastActivityAt = Date.now();
  globalThis.FsbNetQuiet = {
    watch: async () => ({
      seen: () => 1,
      busy: () => busy,
      lastActivityAt: () => lastActivityAt,
      idle: async () => { log.idle += 1; busy = false; lastActivityAt = Date.now() - 500; return true; },
      end: () => { log.ended += 1; },
    }),
  };
  try {
    assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'settle' }), { loaded: true, settled: true });
    assert.equal(log.idle, 1, 'the request in flight was waited for');
    assert.equal(log.ended, 1, 'and the watch closed');
    assert.equal(b.listenerCount(), 0);
  } finally {
    delete globalThis.FsbNetQuiet;
  }
});

test('settle on a page that never loaded has nothing to settle', async () => {
  const b = use();
  const watch = dispatcher.watchTabLoad(7);
  b.commit(CART);
  b.fail('net::ERR_ABORTED');
  assert.deepEqual(await dispatcher._fsbAwaitPageLoad(7, { wait_until: 'settle' }, watch), { loaded: false, loadError: 'net::ERR_ABORTED' });
  assert.equal(b.calls.scripts.some((call) => call.name === '_fsbDomQuietInPage'), false);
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
