'use strict';

// An action whose content-script connection closes because the page navigated.
//
// Part 1 drives runActionAcrossNavigation (extension/ws/mcp-tool-dispatcher.js)
// against a fake chrome: a closed connection with a changed URL or a newly
// committed main-frame document becomes a success that names the navigation; a
// closed connection with no sign of one keeps the unknown outcome and waits
// for nothing; a navigation that never commits is given up on after
// ACTION_NAVIGATION_WAIT_MS; an action that got its answer is untouched, unless
// the page marked it as given while it was leaving (_fsbUnloading): then the
// navigation is waited for and reported the same way.
//
// Part 2 loads the real bridge client and background.js's sendMessageWithRetry
// in a vm and routes mcp:execute-action through _handleMessage, with a
// tabs.sendMessage that rejects the way Chrome does when the port closes: the
// wire frame carries the navigation, or the unknown outcome byte for byte when
// the tab did not navigate. A replay gets the same answer as a live call, and
// the session records the navigating click as a success, so a later replay
// offers it again instead of skipping it as a failed call.
//
// Node 20 compatible; binds no port.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const repoRoot = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(repoRoot, relative), 'utf8');

const PORT_CLOSED = 'The message port closed before a response was received.';
const UNKNOWN_OUTCOME = Object.freeze({
  success: false,
  outcome: 'unknown',
  mayHaveExecuted: true,
  error: 'The action may have run before the content-script connection closed. Inspect the page before retrying.',
});
const CART = 'https://shop.example/cart';
const ORDER = 'https://shop.example/orders/42';

function makeBrowser() {
  const listeners = { committed: [], fragment: [], history: [], failed: [] };
  const event = (key) => ({
    addListener(fn) { listeners[key].push(fn); },
    removeListener(fn) { const i = listeners[key].indexOf(fn); if (i >= 0) listeners[key].splice(i, 1); },
  });
  const page = {
    url: CART,
    pendingUrl: '',
    title: 'Cart - Shop',
    documentId: 'doc-cart',
  };
  const calls = { tabsGet: 0, getFrame: 0, sent: [] };
  const chrome = {
    webNavigation: {
      onCommitted: event('committed'),
      onReferenceFragmentUpdated: event('fragment'),
      onHistoryStateUpdated: event('history'),
      onErrorOccurred: event('failed'),
      async getFrame({ tabId, frameId }) {
        calls.getFrame++;
        return { tabId, frameId, url: page.url, documentId: page.documentId };
      },
    },
    tabs: {
      async get(id) {
        calls.tabsGet++;
        return {
          id,
          url: page.url,
          pendingUrl: page.pendingUrl || undefined,
          title: page.title,
          status: page.status || (page.pendingUrl ? 'loading' : 'complete'),
        };
      },
    },
    scripting: {
      async executeScript() { return [{ frameId: 0, result: null }]; },
    },
  };
  // The tab commits a new main-frame document; report: false holds the
  // webNavigation event back, as when it trails the closed connection.
  const navigate = (url, { documentId = 'doc-next', title = 'Order 42 - Shop', report = true } = {}) => {
    page.url = url;
    page.pendingUrl = '';
    page.title = title;
    page.documentId = documentId;
    if (report) reportCommit(url);
  };
  const reportCommit = (url, tabId = 7) => {
    for (const fn of listeners.committed.slice()) fn({ frameId: 0, tabId, url });
  };
  // A main-frame navigation ended without a new page.
  const reportFailure = (tabId = 7, frameId = 0) => {
    for (const fn of listeners.failed.slice()) fn({ frameId, tabId, url: ORDER, error: 'net::ERR_ABORTED' });
  };
  return { chrome, page, calls, listeners, navigate, reportCommit, reportFailure };
}

let browser = makeBrowser();
global.chrome = browser.chrome;
global.ensureContentScriptInjected = async () => true;
global.markContentScriptKnownEmpty = () => {};
const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');

function freshBrowser() {
  browser = makeBrowser();
  global.chrome = browser.chrome;
  return browser;
}

function listenerCount(b) {
  return Object.values(b.listeners).reduce((sum, list) => sum + list.length, 0);
}

// Runs one action whose connection closes after `duringAction` has run.
async function runClosed(b, duringAction, toolName = 'click') {
  const unknown = { ...UNKNOWN_OUTCOME };
  let closed = false;
  const started = Date.now();
  const result = await dispatcher.runActionAcrossNavigation({
    toolName,
    tabId: 7,
    execute: async () => {
      await new Promise((resolve) => setImmediate(resolve));
      if (duringAction) duringAction();
      closed = true;
      return unknown;
    },
    connectionClosed: () => closed,
  });
  return { result, unknown, elapsed: Date.now() - started };
}

// ---------------------------------------------------------------------------
// Part 1: what a closed connection becomes

test('a closed connection with a changed URL is a success that names the navigation', async () => {
  const b = freshBrowser();
  const { result, unknown, elapsed } = await runClosed(b, () => b.navigate(ORDER));
  assert.notEqual(result, unknown);
  assert.deepEqual(result, {
    success: true,
    tool: 'click',
    tabId: 7,
    url: ORDER,
    domain: 'shop.example',
    title: 'Order 42 - Shop',
    hadEffect: true,
    navigationTriggered: true,
  });
  assert.equal(JSON.stringify(result).includes('mayHaveExecuted'), false);
  assert.ok(elapsed < 300, `a committed navigation is not waited for (${elapsed} ms)`);
  assert.equal(listenerCount(b), 0, 'every listener is removed');
});

test('a wire verb is reported under its tool name', async () => {
  const b = freshBrowser();
  const { result } = await runClosed(b, () => b.navigate('https://shop.example/search?q=shoes'), 'pressEnter');
  assert.equal(result.success, true);
  assert.equal(result.tool, 'press_enter');
  assert.equal(result.url, 'https://shop.example/search?q=shoes');
});

test('a new document at the same URL counts once its commit is reported', async () => {
  const reported = freshBrowser();
  const sameUrl = await runClosed(reported, () => reported.navigate(CART, { documentId: 'doc-cart-2' }));
  assert.equal(sameUrl.result.success, true);
  assert.equal(sameUrl.result.navigationTriggered, true);
  assert.equal(sameUrl.result.url, CART);

  // The commit report trails the closed connection by a moment.
  const trailing = freshBrowser();
  const late = await runClosed(trailing, () => {
    trailing.navigate(CART, { documentId: 'doc-cart-2', report: false });
    setTimeout(() => trailing.reportCommit(CART), 120);
  });
  assert.equal(late.result.success, true);
  assert.equal(late.result.navigationTriggered, true);
  assert.ok(late.elapsed >= 100 && late.elapsed < 700, `answered when the commit was reported (${late.elapsed} ms)`);
  assert.equal(listenerCount(trailing), 0);
});

test('a closed connection with no sign of a navigation keeps the unknown outcome and waits for nothing', async () => {
  const b = freshBrowser();
  const { result, unknown, elapsed } = await runClosed(b, null);
  assert.equal(result, unknown, 'the same result object');
  assert.deepEqual(result, UNKNOWN_OUTCOME, 'with nothing added or removed');
  assert.ok(elapsed < 150, `no wait where nothing navigated (${elapsed} ms)`);
  assert.equal(listenerCount(b), 0);

  // A commit in another tab, and one in a subframe, are not this tab's navigation.
  const other = freshBrowser();
  const elsewhere = await runClosed(other, () => {
    other.reportCommit('https://elsewhere.example/', 9);
    for (const fn of other.listeners.committed.slice()) fn({ frameId: 3, tabId: 7, url: 'https://ads.example/frame' });
  });
  assert.equal(elsewhere.result, elsewhere.unknown);
});

test('a pending navigation is waited for until it commits', async () => {
  const b = freshBrowser();
  const { result, elapsed } = await runClosed(b, () => {
    b.page.pendingUrl = ORDER;
    setTimeout(() => b.navigate(ORDER), 200);
  });
  assert.equal(result.success, true);
  assert.equal(result.url, ORDER);
  assert.ok(elapsed >= 180 && elapsed < 800, `answered at the commit (${elapsed} ms)`);
  assert.equal(listenerCount(b), 0);
});

test('a navigation that never commits is given up on after the bounded wait', async () => {
  assert.equal(dispatcher.ACTION_NAVIGATION_WAIT_MS, 1000);

  const b = freshBrowser();
  const pending = await runClosed(b, () => { b.page.pendingUrl = 'https://slow.example/'; });
  assert.equal(pending.result, pending.unknown, 'no commit, no success');
  assert.deepEqual(pending.result, UNKNOWN_OUTCOME);
  assert.ok(pending.elapsed >= 950 && pending.elapsed < 1600, `gave up after ${pending.elapsed} ms`);
  assert.equal(listenerCount(b), 0);

  // A main frame that reports another document id but never a commit (a
  // renderer that went away, say) is not a navigation either.
  const gone = freshBrowser();
  const replaced = await runClosed(gone, () => { gone.page.documentId = 'doc-unreported'; });
  assert.equal(replaced.result, replaced.unknown);
  assert.ok(replaced.elapsed >= 950 && replaced.elapsed < 1600, `gave up after ${replaced.elapsed} ms`);
});

test('a tab that was already navigating when the action was sent keeps the unknown outcome', async () => {
  const b = freshBrowser();
  b.page.pendingUrl = ORDER;
  const { result, unknown, elapsed } = await runClosed(b, () => b.navigate(ORDER));
  assert.equal(result, unknown);
  assert.ok(elapsed < 150, `and is not waited on (${elapsed} ms)`);
});

test('an action that got its answer is untouched, whatever the tab did', async () => {
  const answers = [
    { success: true, clicked: '#add', hadEffect: true, pageStable: true },
    { success: false, error: 'Element not found' },
    // The content script answered, so its own unknown outcome stands even
    // though the URL moved (an instant-search field rewriting the query).
    { success: false, outcome: 'unknown', mayHaveExecuted: true, error: 'Click was dispatched but its effect could not be confirmed. Inspect the page before retrying.' },
  ];
  for (const answer of answers) {
    const b = freshBrowser();
    const copy = JSON.stringify(answer);
    const started = Date.now();
    const result = await dispatcher.runActionAcrossNavigation({
      toolName: 'click',
      tabId: 7,
      execute: async () => { b.navigate(ORDER); return answer; },
      connectionClosed: () => false,
    });
    assert.equal(result, answer, 'the same result object');
    assert.equal(JSON.stringify(result), copy, 'unchanged');
    assert.ok(Date.now() - started < 150, 'and not delayed');
    assert.equal(listenerCount(b), 0);
  }
});

// ---------------------------------------------------------------------------
// A page that answered while it was leaving

const LEFT = Object.freeze({ success: true, clicked: '#checkout', hadEffect: true, verification: { whatChanged: 'Navigation started' } });
const NAVIGATED = Object.freeze({
  success: true, tool: 'click', tabId: 7, url: ORDER, domain: 'shop.example', title: 'Order 42 - Shop',
  hadEffect: true, navigationTriggered: true,
});

// Runs one action on a mocked clock. The page answers with `answer` after
// duringAction has run; `later` maps a time after the answer to what the
// browser does then. Resolves with the result and how long it was held.
async function runLeaving(t, b, { duringAction, answer = { ...LEFT, _fsbUnloading: true }, later = {}, toolName = 'click', closed = false } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    let result;
    let answeredAt = null;
    let heldUntil = null;
    dispatcher.runActionAcrossNavigation({
      toolName,
      tabId: 7,
      execute: async () => {
        if (duringAction) duringAction();
        answeredAt = Date.now();
        return answer;
      },
      connectionClosed: () => closed,
    }).then((value) => { result = value; heldUntil = Date.now(); });
    const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve)); };
    await flush();
    for (let at = 0; heldUntil === null && at <= 30000; at += 10) {
      if (later[at]) { later[at](); await flush(); }
      if (heldUntil !== null) break;
      t.mock.timers.tick(10);
      await flush();
    }
    assert.notEqual(heldUntil, null, 'the action was answered');
    return { result, held: heldUntil - answeredAt, answer };
  } finally {
    t.mock.timers.reset();
  }
}

test('an answer from a page that is leaving waits for the new page, and names it', async (t) => {
  const b = freshBrowser();
  const { result, held } = await runLeaving(t, b, {
    duringAction: () => { b.page.pendingUrl = ORDER; },
    later: { 700: () => b.navigate(ORDER) },
  });
  assert.deepEqual(result, NAVIGATED);
  assert.equal(held, 700, 'as long as the server took');
  assert.equal(listenerCount(b), 0, 'every listener is removed');

  // The commit came before the answer was looked at.
  const fast = freshBrowser();
  const there = await runLeaving(t, fast, { duringAction: () => fast.navigate(ORDER) });
  assert.deepEqual(there.result, NAVIGATED);
  assert.equal(there.held, 0);

  // An action the page could not confirm is confirmed by the page it opened.
  const enter = freshBrowser();
  const unknown = await runLeaving(t, enter, {
    toolName: 'pressEnter',
    answer: { ...UNKNOWN_OUTCOME, _fsbUnloading: true },
    duringAction: () => { enter.page.pendingUrl = ORDER; },
    later: { 300: () => enter.navigate(ORDER) },
  });
  assert.deepEqual(unknown.result, { ...NAVIGATED, tool: 'press_enter' });
});

test('a navigation the page announced has a second to show on the tab', async (t) => {
  const b = freshBrowser();
  const { result, held } = await runLeaving(t, b, { later: { 400: () => b.navigate(ORDER) } });
  assert.deepEqual(result, NAVIGATED);
  assert.equal(held, 400);

  // "Leave site?" answered with stay: nothing follows, and nothing says so.
  const stayed = freshBrowser();
  const none = await runLeaving(t, stayed);
  assert.equal(none.result, none.answer, 'the page\'s own answer');
  assert.deepEqual(none.result, LEFT, 'without the mark');
  assert.equal(none.held, 1000);
  assert.equal(listenerCount(stayed), 0);

  // It says that it asked: its own answer cannot tell what was answered.
  const asked = freshBrowser();
  const marks = { _fsbUnloading: true, _fsbAskedToLeave: true };
  const unsure = await runLeaving(t, asked, { answer: { ...UNKNOWN_OUTCOME, ...marks } });
  const { note, ...rest } = unsure.result;
  assert.deepEqual(rest, UNKNOWN_OUTCOME, 'without the marks');
  assert.match(note, /^The page asked "Leave site\?" and is still open\./);
  assert.equal(unsure.held, 1000);
  const warned = await runLeaving(t, freshBrowser(), { answer: { ...UNKNOWN_OUTCOME, ...marks, note: 'A dialog was answered.' } });
  assert.match(warned.result.note, /^A dialog was answered\. The page asked/);
  // Told to leave, it opens the new page, which confirms the action.
  const left = freshBrowser();
  const gone = await runLeaving(t, left, { answer: { ...UNKNOWN_OUTCOME, ...marks }, later: { 300: () => left.navigate(ORDER) } });
  assert.deepEqual(gone.result, NAVIGATED);

  // Safari reports no pendingUrl: the tab's status shows the navigation.
  const safari = freshBrowser();
  const slow = await runLeaving(t, safari, {
    duringAction: () => { safari.page.status = 'loading'; },
    later: { 3000: () => { safari.page.status = 'complete'; safari.navigate(ORDER); } },
  });
  assert.deepEqual(slow.result, NAVIGATED);
  assert.equal(slow.held, 3000);
  // On a page that was still loading as the action was sent, it shows nothing.
  const loading = freshBrowser();
  loading.page.status = 'loading';
  const own = await runLeaving(t, loading);
  assert.deepEqual(own.result, LEFT);
  assert.equal(own.held, 1000);
});

test('a navigation that ends without a new page leaves the page\'s own answer', async (t) => {
  // A download that began and ended before the click was judged.
  const quick = freshBrowser();
  const before = await runLeaving(t, quick, { duringAction: () => quick.reportFailure() });
  assert.equal(before.result, before.answer);
  assert.deepEqual(before.result, LEFT);
  assert.equal(before.held, 0, 'at once');

  // One the server takes 600 ms to answer, or that is stopped then.
  const slow = freshBrowser();
  const after = await runLeaving(t, slow, {
    duringAction: () => { slow.page.pendingUrl = ORDER; },
    later: { 600: () => { slow.page.pendingUrl = ''; slow.reportFailure(); } },
  });
  assert.deepEqual(after.result, LEFT);
  assert.equal(after.held, 600);
  assert.equal(listenerCount(slow), 0);

  // The tab may show the end of it a moment after the browser reported it.
  const trailing = freshBrowser();
  const trailed = await runLeaving(t, trailing, {
    duringAction: () => { trailing.page.pendingUrl = ORDER; },
    later: { 600: () => trailing.reportFailure(), 620: () => { trailing.page.pendingUrl = ''; } },
  });
  assert.deepEqual(trailed.result, LEFT);
  assert.equal(trailed.held, 750);

  // A failure in another tab, or in a frame, is not this one's.
  for (const where of [[9, 0], [7, 3]]) {
    const other = freshBrowser();
    const elsewhere = await runLeaving(t, other, {
      later: { 100: () => other.reportFailure(...where), 500: () => other.navigate(ORDER) },
    });
    assert.deepEqual(elsewhere.result, NAVIGATED, `tab and frame ${where}`);
  }
});

test('a second navigation that cancels the first is the one reported', async (t) => {
  const b = freshBrowser();
  const { result, held } = await runLeaving(t, b, {
    duringAction: () => { b.page.pendingUrl = CART; },
    later: { 100: () => { b.page.pendingUrl = ORDER; b.reportFailure(); }, 900: () => b.navigate(ORDER) },
  });
  assert.deepEqual(result, NAVIGATED);
  assert.equal(held, 900);
});

test('an error page is a new page, and a URL the leaving page set itself is not', async (t) => {
  // Chrome reports an error page as a failure at the new URL, not as a commit.
  const refused = freshBrowser();
  const error = await runLeaving(t, refused, {
    duringAction: () => { refused.page.pendingUrl = ORDER; },
    later: { 200: () => { refused.navigate(ORDER, { title: 'shop.example', report: false, documentId: 'doc-cart' }); refused.reportFailure(); } },
  });
  assert.deepEqual(error.result, { ...NAVIGATED, title: 'shop.example' });
  assert.equal(error.held, 200);

  const pushed = freshBrowser();
  const own = await runLeaving(t, pushed, {
    duringAction: () => { pushed.page.url = `${CART}?step=2`; },
    later: { 500: () => pushed.navigate(ORDER) },
  });
  assert.deepEqual(own.result, NAVIGATED);
  assert.equal(own.held, 500);
});

test('a page that has not come after ten seconds is said to be on its way', async (t) => {
  const b = freshBrowser();
  const { result, held } = await runLeaving(t, b, { duringAction: () => { b.page.pendingUrl = ORDER; } });
  assert.deepEqual(result, { ...LEFT, navigationTriggered: true, pending: true });
  assert.ok(held >= 10000 && held <= 10010, `${held} ms`);
  assert.equal(listenerCount(b), 0);
});

test('what failed before it ran is not answered by the page that is leaving', async (t) => {
  const b = freshBrowser();
  const { result, held, answer } = await runLeaving(t, b, {
    answer: { success: false, error: 'Element not found', _fsbUnloading: true },
    duringAction: () => b.navigate(ORDER),
  });
  assert.equal(result, answer);
  assert.deepEqual(result, { success: false, error: 'Element not found' });
  assert.equal(held, 0);
});

test('the mark leaves with no answer, whatever the tool or the connection', async (t) => {
  for (const toolName of ['getText', 'fillsheet', 'not_a_tool']) {
    const b = freshBrowser();
    const { result, held } = await runLeaving(t, b, { toolName, answer: { success: true, text: 'Cart', _fsbUnloading: true } });
    assert.deepEqual(result, { success: true, text: 'Cart' }, toolName);
    assert.equal(held, 0);
  }
  const closed = freshBrowser();
  const { result } = await runLeaving(t, closed, { closed: true, answer: { ...UNKNOWN_OUTCOME, _fsbUnloading: true } });
  assert.deepEqual(result, UNKNOWN_OUTCOME);
  // An answer that says it worked has no unknown outcome to replace.
  const worked = freshBrowser();
  const kept = await runLeaving(t, worked, { closed: true, duringAction: () => worked.navigate(ORDER) });
  assert.deepEqual(kept.result, LEFT);
  // Anything but true is no mark.
  const odd = freshBrowser();
  const strange = await runLeaving(t, odd, { answer: { ...LEFT, _fsbUnloading: 'yes' }, duringAction: () => odd.navigate(ORDER) });
  assert.deepEqual(strange.result, LEFT);
});

test('what the page said of its dialogs and its input stays with the navigation', async (t) => {
  const b = freshBrowser();
  const dialogs = [{ type: 'confirm', message: 'Place the order?', answered: 'accepted' }];
  const { result } = await runLeaving(t, b, {
    answer: { ...LEFT, dialogs, note: 'A dialog was answered.', warning: 'Enter was simulated.', _fsbUnloading: true, _fsbSettled: true },
    duringAction: () => b.navigate(ORDER),
  });
  assert.deepEqual(result, { ...NAVIGATED, dialogs, note: 'A dialog was answered.', warning: 'Enter was simulated.' });
});

test('with adaptive waits, or the page in results, the new page is waited for until it loads, ten seconds in all', async (t) => {
  for (const setFlag of [dispatcher._setFastWaitsForTest, dispatcher._setPageInResultsForTest]) {
    setFlag(true);
    try {
      const b = freshBrowser();
      const loads = { completed: [] };
      b.chrome.webNavigation.onCompleted = {
        addListener: (fn) => loads.completed.push(fn),
        removeListener: (fn) => loads.completed.splice(loads.completed.indexOf(fn), 1),
      };
      const { result, held } = await runLeaving(t, b, {
        duringAction: () => { b.page.pendingUrl = ORDER; },
        later: {
          500: () => { b.navigate(ORDER); b.page.status = 'loading'; },
          800: () => { b.page.status = 'complete'; for (const fn of loads.completed.slice()) fn({ tabId: 7, frameId: 0 }); },
        },
      });
      assert.deepEqual(result, { ...NAVIGATED, loaded: true });
      assert.equal(held, 800);

      // The commit took nine seconds: the load gets the one that is left.
      const slow = freshBrowser();
      slow.chrome.webNavigation.onCompleted = { addListener() {}, removeListener() {} };
      const late = await runLeaving(t, slow, {
        duringAction: () => { slow.page.pendingUrl = ORDER; },
        later: { 9000: () => { slow.navigate(ORDER); slow.page.status = 'loading'; } },
      });
      assert.deepEqual(late.result, { ...NAVIGATED, pending: true, status: 'loading' });
      assert.ok(late.held >= 10000 && late.held <= 10010, `${late.held} ms`);
    } finally {
      setFlag(false);
    }
  }
});

test('reads, sheet fills and tools that do not run in the content script are never answered by a navigation', async () => {
  for (const toolName of ['getText', 'read_page', 'fillsheet', 'navigate', 'cdpClickAt', 'not_a_tool']) {
    const b = freshBrowser();
    const { result, unknown } = await runClosed(b, () => b.navigate(ORDER), toolName);
    assert.equal(result, unknown, `${toolName}: the unknown outcome stands`);
    assert.equal(b.calls.tabsGet + b.calls.getFrame, 0, `${toolName}: the tab is not even read`);
  }
});

test('an action that did not navigate costs one tab read it never waits for, and leaves no listener', async () => {
  const b = freshBrowser();
  let listenersDuringAction = -1;
  const answer = { success: true, typed: 'shoes' };
  const result = await dispatcher.runActionAcrossNavigation({
    toolName: 'type',
    tabId: 7,
    execute: async () => { listenersDuringAction = b.listeners.committed.length; return answer; },
    connectionClosed: () => false,
  });
  assert.equal(result, answer);
  assert.equal(listenersDuringAction, 1, 'new documents are recorded while the action runs');
  assert.equal(b.listeners.fragment.length + b.listeners.history.length, 0);
  assert.equal(b.calls.tabsGet, 1, 'the tab is read once, before the action');
  assert.equal(b.calls.getFrame, 1);
  assert.equal(listenerCount(b), 0);
});

test('watchTabCommits counts same-document navigations unless asked for new documents only', async () => {
  const b = freshBrowser();
  const all = dispatcher.watchTabCommits(7);
  const documents = dispatcher.watchTabCommits(7, { newDocumentsOnly: true });
  for (const fn of b.listeners.history.slice()) fn({ frameId: 0, tabId: 7, url: `${CART}?step=2` });
  for (const fn of b.listeners.fragment.slice()) fn({ frameId: 0, tabId: 7, url: `${CART}#top` });
  assert.equal(all.lastSeq(), 2);
  assert.equal(documents.lastSeq(), 0);
  const hit = await all.waitFor((commit) => commit.newDocument === false, Date.now() + 10, 0);
  assert.equal(hit.url, `${CART}?step=2`);

  // A waiter is released when the watcher is disposed, without waiting out its deadline.
  const started = Date.now();
  const waiting = documents.waitFor(() => true, Date.now() + 5000, 0);
  documents.dispose();
  assert.equal(await waiting, null);
  assert.ok(Date.now() - started < 200, 'released at once');
  all.dispose();
  assert.equal(listenerCount(b), 0);
});

// ---------------------------------------------------------------------------
// Part 2: the bridge, with the real delivery path

const BACKGROUND = readWorkerSource();

function sendMessageWithRetrySource() {
  const start = BACKGROUND.indexOf('async function sendMessageWithRetry(');
  const end = BACKGROUND.indexOf('\n// Domain keyword map: ordered array', start);
  assert.ok(start > 0 && end > start, 'sendMessageWithRetry present');
  return BACKGROUND.slice(start, end);
}

// withRetry: false leaves sendMessageWithRetry out, so the bridge sends
// through its own fallback with a callback and chrome.runtime.lastError.
// safari: true loads it as the Safari build runs (FsbPlatform.id 'safari').
// expireDeadlines: true fires every timer of 12 s or more at once, so the
// bridge's delivery deadline passes without a real wait; shortTimers: true
// fires those of 5 s or less (sendMessageWithRetry's backoff) at once.
function loadBridge(b, { withRetry = true, safari = false, expireDeadlines = false, shortTimers = false } = {}) {
  const definitions = require('../extension/ai/tool-definitions.js');
  const av = require('../extension/utils/action-verification.js');
  const storageArea = () => ({ async get() { return {}; }, async set() {}, async remove() {} });
  class FakeWebSocket {
    constructor() { this.readyState = FakeWebSocket.OPEN; this.sent = []; }
    send(data) { this.sent.push(data); }
    close() {}
  }
  FakeWebSocket.OPEN = 1;
  FakeWebSocket.CLOSED = 3;
  // What the page does with a delivered action: resolve with the content
  // script's answer, or reject as Chrome does when the port closes.
  // direct(request) answers a call through the page (scripting.executeScript),
  // as content/messaging.js __fsbDirectMessage does.
  const delivery = { answer: async () => ({ success: true }), direct: async () => ({ __fsbNoDirectHandler: true }) };
  const direct = [];
  b.chrome.scripting.executeScript = async (details) => {
    const request = Array.isArray(details.args) ? details.args[0] : null;
    if (!request || typeof request !== 'object' || !request.action) return [{ frameId: 0, result: null }];
    direct.push({ target: details.target, world: details.world, request });
    return [{ frameId: 0, result: await delivery.direct(request) }];
  };
  Object.assign(b.chrome, {
    runtime: { id: 'action-navigation-test', onMessage: { addListener() {}, removeListener() {} }, sendMessage() {} },
    storage: { session: storageArea(), local: storageArea() },
    alarms: { async create() {}, async clear() { return true; }, async getAll() { return []; } },
  });
  b.chrome.tabs.sendMessage = (tabId, message, options, callback) => {
    b.calls.sent.push({ tabId, tool: message.tool, source: message.source });
    const answered = Promise.resolve().then(() => delivery.answer(message));
    if (typeof callback !== 'function') return answered;
    answered.then((response) => callback(response), (error) => {
      b.chrome.runtime.lastError = { message: error.message };
      try { callback(undefined); } finally { delete b.chrome.runtime.lastError; }
    });
    return undefined;
  };
  const context = {
    chrome: b.chrome,
    WebSocket: FakeWebSocket,
    console, Math, Date, URL, EventTarget, CustomEvent,
    setTimeout: (fn, ms) => {
      const timer = { cancelled: false };
      if ((expireDeadlines && ms >= 12000) || (shortTimers && ms <= 5000)) setImmediate(() => { if (!timer.cancelled) fn(); });
      return timer;
    },
    clearTimeout(timer) { if (timer) timer.cancelled = true; },
    setInterval: () => ({}),
    clearInterval() {},
    getToolByNameOrVerb: definitions.getToolByNameOrVerb,
    isEmptyChangeReport: av.isEmptyChangeReport,
    wrapWithChangeReport: dispatcher.wrapWithChangeReport,
    runActionAcrossNavigation: dispatcher.runActionAcrossNavigation,
    // What sendMessageWithRetry reaches for in background.js.
    checkContentScriptHealth: async () => true,
    ensureContentScriptInjected: async () => true,
    contentScriptHealth: new Map(),
    classifyFailure: () => 'communication',
    FAILURE_TYPES: { BF_CACHE: 'bfcache', COMMUNICATION: 'communication' },
    automationLogger: { logComm() {}, logRecovery() {}, logNavigation() {}, logTiming() {}, debug() {} },
    ...(safari ? { FsbPlatform: { id: 'safari', caps: { cdp: false, offscreen: false, trustedInput: false } } } : {}),
  };
  context.globalThis = context;
  vm.createContext(context);
  if (withRetry) {
    vm.runInContext(sendMessageWithRetrySource(), context, { filename: 'background.js#sendMessageWithRetry' });
  }
  vm.runInContext(`${read('extension/ws/mcp-bridge-client.js')}\nthis.__bridge = mcpBridgeClient;`, context, { filename: 'ws/mcp-bridge-client.js' });
  const client = context.__bridge;
  client.setInboundAuthorityReady(true);
  client.setDelegationAuthorityReady(true);
  context.resolveAgentTabOrError = async () => ({ success: true, tabId: 7 });
  client._resolveMcpSessionRecordTarget = async () => ({ targetOriginResolved: true, targetUrl: b.page.url, targetOrigin: 'https://shop.example' });
  client._recordVisualSessionTickIfPresent = async () => {};
  client._clearVisualSessionIfFinal = async () => {};
  const recorded = [];
  context.fsbMcpSessionRecorder = { recordAction(entry) { recorded.push({ tool: entry.tool, success: entry.success, response: { ...entry.response } }); } };
  const frames = [];
  client._send = (frame) => frames.push(frame);
  let calls = 0;
  // The result frame's payload as the MCP server parses it off the socket.
  const call = async (tool, params) => {
    const id = `call-${++calls}`;
    await client._handleMessage(JSON.stringify({
      id,
      type: 'mcp:execute-action',
      payload: { tool, params, agentId: 'agent-1' },
    }));
    const frame = frames.find((f) => f && f.id === id && f.type === 'mcp:result');
    assert.ok(frame, 'an mcp:result frame was sent');
    return plain(frame.payload);
  };
  return { context, client, delivery, recorded, call, direct };
}

// As JSON carries it; also drops the vm realm's prototypes before a deepEqual.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function portClosed() {
  return Promise.reject(new Error(PORT_CLOSED));
}

test('a click that navigates reaches the host as a navigation', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b);
  bridge.delivery.answer = () => { b.navigate(ORDER); return portClosed(); };
  const started = Date.now();
  const payload = await bridge.call('click', { selector: '#checkout' });
  const elapsed = Date.now() - started;

  assert.deepEqual(payload, {
    success: true,
    tool: 'click',
    tabId: 7,
    url: ORDER,
    domain: 'shop.example',
    title: 'Order 42 - Shop',
    hadEffect: true,
    navigationTriggered: true,
  });
  assert.ok(elapsed < 500, `answered without waiting out the bound (${elapsed} ms)`);
  assert.deepEqual(b.calls.sent, [{ tabId: 7, tool: 'click', source: 'mcp-manual' }], 'the action was sent once');
  assert.equal(bridge.recorded.length, 1);
  assert.equal(bridge.recorded[0].success, true, 'the session records a success');
  assert.equal(bridge.recorded[0].response.navigationTriggered, true);
  assert.equal(listenerCount(b), 0);
});

test('a closed connection with no navigation reaches the host as the unknown outcome', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b);
  bridge.delivery.answer = () => portClosed();
  const started = Date.now();
  const payload = await bridge.call('click', { selector: '#checkout' });
  assert.deepEqual(payload, UNKNOWN_OUTCOME);
  assert.deepEqual(Object.keys(payload), ['success', 'outcome', 'mayHaveExecuted', 'error']);
  assert.ok(Date.now() - started < 300, 'without a wait');
  assert.equal(bridge.recorded[0].success, false);
  assert.equal(listenerCount(b), 0);
});

test('an action the page answered is sent on as the page answered it', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b);
  const answer = { success: true, clicked: '#add', hadEffect: true, scrolled: false };
  bridge.delivery.answer = async () => ({ ...answer });
  assert.deepEqual(await bridge.call('click', { selector: '#add' }), answer);
  assert.equal(bridge.recorded[0].success, true);

  // The page moved on after it had answered: still the page's own answer.
  bridge.delivery.answer = async () => { b.navigate(ORDER); return { success: false, error: 'Element not found' }; };
  assert.deepEqual(await bridge.call('click', { selector: '#gone' }), { success: false, error: 'Element not found' });
  assert.equal(listenerCount(b), 0);
});

test('a click answered by the page it leaves reaches the host as the navigation', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b);
  bridge.delivery.answer = async () => {
    b.page.pendingUrl = ORDER;
    setTimeout(() => b.navigate(ORDER), 120);
    return { ...LEFT, _fsbUnloading: true };
  };
  assert.deepEqual(await bridge.call('click', { selector: '#checkout' }), NAVIGATED);
  assert.equal(bridge.recorded[0].success, true);
  assert.equal(bridge.recorded[0].response.navigationTriggered, true);
  assert.equal(listenerCount(b), 0);
});

test('a replayed click that navigates gets the same answer as a live one', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b);
  bridge.delivery.answer = () => { b.navigate(ORDER); return portClosed(); };
  // Replays call _handleExecuteAction directly (background.js replay loop).
  const result = await bridge.client._handleExecuteAction({ tool: 'click', params: { selector: '#checkout' }, agentId: 'agent-1' });
  assert.equal(plain(result).success, true);
  assert.equal(plain(result).navigationTriggered, true);
  assert.equal(plain(result).url, ORDER);
  assert.equal(listenerCount(b), 0);
});

test('a recorded click that navigated is offered for replay; the unknown outcome is not', async () => {
  const replay = require('../extension/utils/lattice-replay.js');
  const b = freshBrowser();
  const bridge = loadBridge(b);
  bridge.delivery.answer = () => { b.navigate(ORDER); return portClosed(); };
  await bridge.call('click', { selector: '#checkout' });
  b.navigate(CART, { title: 'Cart - Shop', documentId: 'doc-cart-3' });
  bridge.delivery.answer = () => portClosed();
  await bridge.call('click', { selector: '#checkout' });

  const [navigated, unknown] = bridge.recorded.map((entry) => replay.classifyReplayEntry({
    tool: entry.tool,
    success: entry.success,
    arguments: { selector: '#checkout' },
    result: entry.response,
  }));
  assert.deepEqual({ risk: navigated.risk, availability: navigated.availability }, { risk: 'write', availability: 'approval-once' });
  assert.deepEqual({ risk: unknown.risk, availability: unknown.availability }, { risk: 'inspect-only', availability: 'unsupported' });
});

test('the bridge\'s own fallback send also reports a navigation', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b, { withRetry: false });
  assert.equal(typeof bridge.context.sendMessageWithRetry, 'undefined');
  bridge.delivery.answer = () => { b.navigate(ORDER); return portClosed(); };
  const payload = await bridge.call('click', { selector: '#checkout' });
  assert.equal(payload.success, true);
  assert.equal(payload.navigationTriggered, true);
  assert.equal(payload.url, ORDER);

  // Without a navigation the fallback keeps its own uncertain result.
  b.page.pendingUrl = '';
  bridge.delivery.answer = () => portClosed();
  const unknown = await bridge.call('click', { selector: '#checkout' });
  assert.equal(unknown.success, false);
  assert.equal(unknown.outcome, 'unknown');
  assert.equal(unknown.mayHaveExecuted, true);
  assert.equal(listenerCount(b), 0);
});

test('sendMessageWithRetry tells a caller that asks that the connection closed', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b);
  bridge.delivery.answer = () => { b.navigate(ORDER); return portClosed(); };
  const send = vm.runInContext('sendMessageWithRetry', bridge.context);
  // A caller without a delivery callback (the autopilot) gets the unknown outcome as before.
  const result = await send(7, { action: 'executeAction', tool: 'click', params: { selector: '#checkout' } });
  assert.deepEqual(plain(result), UNKNOWN_OUTCOME);
  assert.deepEqual(Object.keys(result), ['success', 'outcome', 'mayHaveExecuted', 'error']);

  const states = [];
  const onDeliveryState = (state) => states.push(state);
  await send(7, { action: 'executeAction', tool: 'click', params: {} }, 3, { onDeliveryState });
  assert.deepEqual(states, ['dispatching', 'closed']);

  // An action Chrome could not deliver is never reported as a closed connection.
  states.length = 0;
  bridge.delivery.answer = () => Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));
  await assert.rejects(send(7, { action: 'executeAction', tool: 'click', params: {} }, 1, { onDeliveryState }));
  assert.deepEqual(states, ['dispatching', 'undelivered']);
});

// Safari leaves the send pending when the page navigates away; Chrome
// rejects it. A new document committing in the tab ends the wait.
const never = () => new Promise(() => {});

test('in Safari a click that opens a page answers with the navigation, not the 12 s deadline', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b, { safari: true });
  let listenersDuringSend = 0;
  bridge.delivery.answer = () => {
    listenersDuringSend = b.listeners.committed.length;
    b.navigate(ORDER);
    return never();
  };
  const started = Date.now();
  const payload = await bridge.call('click', { selector: '#checkout' });
  assert.equal(listenersDuringSend, 2, 'the dispatcher watches, and so does the send');
  assert.deepEqual(payload, {
    success: true,
    tool: 'click',
    tabId: 7,
    url: ORDER,
    domain: 'shop.example',
    title: 'Order 42 - Shop',
    hadEffect: true,
    navigationTriggered: true,
  });
  assert.ok(Date.now() - started < 500, 'answered within the navigation wait');
  assert.equal(bridge.recorded[0].success, true);
  assert.equal(listenerCount(b), 0);
});

test('in Safari a pending send with no new document keeps the deadline answer, and its listener goes', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b, { safari: true, expireDeadlines: true });
  bridge.delivery.answer = () => never();
  const payload = await bridge.call('click', { selector: '#checkout' });
  assert.equal(payload.success, false);
  assert.equal(payload.errorCode, 'PAGE_UNRESPONSIVE');
  assert.equal(payload.outcome, 'unknown');
  assert.equal(payload.mayHaveExecuted, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(listenerCount(b), 0, 'the send\'s listener is gone after the deadline');
});

test('in Safari a change of fragment alone, or another tab or frame, does not end the wait', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b, { safari: true });
  bridge.delivery.answer = async () => {
    for (const fn of b.listeners.committed.slice()) {
      fn({ frameId: 0, tabId: 7, url: `${CART}#summary` });
      fn({ frameId: 0, tabId: 8, url: ORDER });
      fn({ frameId: 3, tabId: 7, url: 'https://ads.example/frame' });
    }
    await new Promise((resolve) => setImmediate(resolve));
    return { success: true, clicked: '#summary-link' };
  };
  assert.deepEqual(await bridge.call('click', { selector: '#summary-link' }), { success: true, clicked: '#summary-link' });
  assert.equal(listenerCount(b), 0);
});

test('Chrome never watches for a new document: a port that closes is the signal there', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b);
  let listenersDuringSend = 0;
  bridge.delivery.answer = async () => {
    listenersDuringSend = b.listeners.committed.length;
    b.navigate(ORDER);
    await new Promise((resolve) => setImmediate(resolve));
    return { success: true, clicked: '#checkout' };
  };
  assert.deepEqual(await bridge.call('click', { selector: '#checkout' }), { success: true, clicked: '#checkout' });
  assert.equal(listenersDuringSend, 1, 'only the dispatcher watches');
  assert.equal(listenerCount(b), 0);
});

// Safari can answer a message with nothing though the page never got it.

test('in Safari an empty answer is asked again through the page, under the same delivery id', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b, { safari: true });
  const ids = [];
  bridge.delivery.answer = async (message) => { ids.push(message._fsbDeliveryId); return undefined; };
  bridge.delivery.direct = async (request) => ({ success: true, clicked: request.params.selector });
  assert.deepEqual(await bridge.call('click', { selector: '#add' }), { success: true, clicked: '#add' });
  assert.equal(b.calls.sent.length, 1, 'sent once');
  assert.equal(bridge.direct.length, 1, 'asked once through the page');
  assert.deepEqual(plain(bridge.direct[0].target), { tabId: 7, frameIds: [0] });
  assert.equal(bridge.direct[0].world, 'ISOLATED');
  assert.equal(typeof ids[0], 'string');
  assert.equal(bridge.direct[0].request._fsbDeliveryId, ids[0], 'the page can tell a message it already ran');
  assert.equal(bridge.recorded[0].success, true);
  assert.equal(listenerCount(b), 0);
});

test('in Safari an empty answer from a page with no handler injects and sends again', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b, { safari: true, shortTimers: true });
  let injections = 0;
  bridge.context.ensureContentScriptInjected = async () => { injections++; return true; };
  let sends = 0;
  bridge.delivery.answer = async () => (++sends === 1 ? undefined : { success: true, clicked: '#add' });
  assert.deepEqual(await bridge.call('click', { selector: '#add' }), { success: true, clicked: '#add' });
  assert.equal(sends, 2);
  assert.equal(bridge.direct.length, 1);
  assert.equal(injections, 1);
  assert.equal(listenerCount(b), 0);
});

test('in Safari a direct call the page cannot take leaves the outcome unknown', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b, { safari: true });
  bridge.delivery.answer = async () => undefined;
  bridge.delivery.direct = async () => { throw new Error('Frame was removed'); };
  const payload = await bridge.call('click', { selector: '#add' });
  assert.deepEqual(payload, UNKNOWN_OUTCOME);
  assert.equal(bridge.recorded[0].success, false);
  assert.equal(listenerCount(b), 0);
});

test('Chrome never calls through the page: an empty answer is an error, never a success', async () => {
  const b = freshBrowser();
  const bridge = loadBridge(b);
  bridge.delivery.answer = async () => undefined;
  const payload = await bridge.call('click', { selector: '#add' });
  assert.deepEqual(payload, {
    success: false,
    errorCode: 'PAGE_UNRESPONSIVE',
    outcome: 'unknown',
    mayHaveExecuted: true,
    error: 'The page answered with nothing. Inspect its state before retrying.',
  });
  assert.equal(bridge.direct.length, 0);
  assert.equal(bridge.recorded[0].success, false);
});

test('the suite runs once in the npm test chain and the refinements command list', () => {
  const pkg = JSON.parse(read('package.json'));
  const command = 'node tests/mcp-action-navigation.test.js';
  const chain = pkg.scripts.test.split(' && ');
  assert.equal(chain.filter((cmd) => cmd === command).length, 1);
  assert.equal(read('tests/delegation-phase-contract.test.js').split(`'${command}',`).length - 1, 1);
});
