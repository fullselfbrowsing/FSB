'use strict';

// go_back, go_forward and refresh report the page they leave the tab on, and
// only once the tab has moved (handleNavigationHistoryRoute in
// extension/ws/mcp-tool-dispatcher.js), against a fake chrome:
//
//   - Chrome's own Back and Forward pass over entries added without a user
//     gesture, as FSB's navigate and click add them: they refuse ("Cannot find
//     a next page in history.") when every entry on that side is one, and
//     otherwise jump past them. With a debugger session the step goes through
//     the tab's entry list instead, exactly one entry. Without one, Chrome's
//     own Back or Forward runs, and history.back() / forward() in the page
//     takes the step where Chrome refuses.
//   - No entry on that side is navigation_unavailable, worded for the
//     direction, with a recovery hint that names navigate. Without a session
//     the page's Navigation API says so when it lists every entry; with
//     cross-origin or frame entries it cannot, and the step is tried.
//   - A step the tab never reports is a success with a note when the page
//     answers, and PAGE_UNRESPONSIVE when it does not.
//   - refresh waits for the reloaded document; none in time is
//     PAGE_UNRESPONSIVE, not success.
//
// The built-in autopilot's go_back and go_forward (extension/ai/tool-executor.js)
// take the same step (fsbStepThroughHistory).
//
// Node 20 compatible; binds no port.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const repoRoot = path.resolve(__dirname, '..');
const A = 'https://shop.example/';
const B = 'https://shop.example/travel';
const C = 'https://shop.example/travel/book-1';
const REFUSAL = 'Cannot find a next page in history.';

// A tab at entries[index]. Options decide how Chrome's Back/Forward/Reload,
// the debugger and the page behave.
function makeBrowser({
  entries = [A, B, C],
  index = 2,
  // Entries Chrome's own Back and Forward pass over: every page FSB left by a
  // click or navigate.
  skippable = [0, 1],
  sessionReady = true,
  scriptable = true,
  reportsSteps = true,
  reloadCommits = true,
  reloadCommitDelayMs = 0,
  // What the page's Navigation API lists: every entry ('all', one origin),
  // only the current one, its neighbours being cross-origin ('partial'), or
  // nothing, the API being missing ('none').
  navigationApi = 'all',
} = {}) {
  const listeners = { committed: [], fragment: [], history: [] };
  const event = (key) => ({
    addListener(fn) { listeners[key].push(fn); },
    removeListener(fn) { const i = listeners[key].indexOf(fn); if (i >= 0) listeners[key].splice(i, 1); },
  });
  const state = { index, titles: { [A]: 'Shop', [B]: 'Travel', [C]: 'Book 1' } };
  const calls = { goBack: 0, goForward: 0, reload: 0, cdp: [], scripts: [] };
  const commit = (url) => {
    for (const fn of listeners.committed.slice()) fn({ tabId: 7, frameId: 0, url, transitionQualifiers: ['forward_back'] });
  };
  const move = (step) => {
    const next = state.index + step;
    if (next < 0 || next >= entries.length) return false;
    state.index = next;
    if (reportsSteps) commit(entries[next]);
    return true;
  };
  // The page the in-page step runs in. history.back() and forward() do
  // nothing past either end, as in Chrome.
  const pageWindow = () => {
    const page = { history: { length: entries.length, back() { move(-1); }, forward() { move(1); } } };
    if (navigationApi === 'all') {
      page.navigation = {
        entries: () => entries.map((url) => ({ url })),
        canGoBack: state.index > 0,
        canGoForward: state.index < entries.length - 1,
      };
    } else if (navigationApi === 'partial') {
      page.navigation = { entries: () => [{ url: entries[state.index] }], canGoBack: false, canGoForward: false };
    }
    return page;
  };
  const chrome = {
    webNavigation: {
      onCommitted: event('committed'),
      onReferenceFragmentUpdated: event('fragment'),
      onHistoryStateUpdated: event('history'),
    },
    tabs: {
      async get(id) {
        const url = entries[state.index];
        return { id, url, title: state.titles[url], active: true, windowId: 1 };
      },
      async query() { return [await chrome.tabs.get(7)]; },
      async goBack() {
        calls.goBack++;
        let target = state.index - 1;
        while (target >= 0 && skippable.includes(target)) target--;
        if (target < 0) throw new Error(REFUSAL);
        move(target - state.index);
      },
      async goForward() {
        calls.goForward++;
        let target = state.index + 1;
        while (target < entries.length && skippable.includes(target)) target++;
        if (target >= entries.length) throw new Error(REFUSAL);
        move(target - state.index);
      },
      async reload() {
        calls.reload++;
        if (!reloadCommits) return;
        setTimeout(() => commit(entries[state.index]), reloadCommitDelayMs);
      },
    },
    debugger: {
      async sendCommand(target, method, params) {
        calls.cdp.push({ method, params: params ? { ...params } : undefined });
        if (method === 'Page.getNavigationHistory') {
          return { currentIndex: state.index, entries: entries.map((url, i) => ({ id: 100 + i, url })) };
        }
        if (method === 'Page.navigateToHistoryEntry') {
          move(params.entryId - 100 - state.index);
          return {};
        }
        throw new Error(`unexpected ${method}`);
      },
    },
    scripting: {
      async executeScript({ func, args }) {
        calls.scripts.push({ name: func.name, args: args ? [...args] : [] });
        if (!scriptable) throw new Error('Cannot access contents of the page.');
        if (func.name === '_fsbHistoryStepInPage') {
          // The real step, run against the page this fake keeps.
          const previous = global.window;
          global.window = pageWindow();
          try {
            return [{ result: func(...(args || [])) }];
          } finally {
            if (previous === undefined) delete global.window;
            else global.window = previous;
          }
        }
        if (func.name === '_fsbPageAnswersInPage') return [{ result: true }];
        return [{ result: null }];
      },
    },
  };
  global.FsbDebuggerSessions = { isReady: () => sessionReady };
  return { chrome, calls, listeners, state };
}

let browser = makeBrowser();
global.chrome = browser.chrome;
global.automationLogger = { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} };
const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
const { executeTool } = require('../extension/ai/tool-executor.js');
const routes = dispatcher.MCP_PHASE199_TOOL_ROUTES;

function use(options) {
  browser = makeBrowser(options);
  global.chrome = browser.chrome;
  return browser;
}

function listenerCount(b) {
  return Object.values(b.listeners).reduce((sum, list) => sum + list.length, 0);
}

async function run(tool, b) {
  const started = Date.now();
  const result = await routes[tool].handler({ tool, params: { tabId: 7 }, client: null });
  return { result, elapsed: Date.now() - started, listeners: listenerCount(b) };
}

// Runs fn with every timer firing at once and the clock moved on by its delay,
// so a deadline is reached without waiting it out. Returns the skipped time.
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

test('with a debugger session go_back steps exactly one entry and reports the page it reached', async () => {
  const b = use();
  const { result, listeners } = await run('go_back', b);
  assert.deepEqual(result, { success: true, tool: 'go_back', tabId: 7, url: B, domain: 'shop.example', title: 'Travel' });
  assert.deepEqual(b.calls.cdp, [
    { method: 'Page.getNavigationHistory', params: undefined },
    { method: 'Page.navigateToHistoryEntry', params: { entryId: 101 } },
  ]);
  assert.equal(b.calls.goBack, 0, 'Chrome\'s own Back is not asked');
  assert.deepEqual(b.calls.scripts, [], 'the page is not scripted');
  assert.equal(listeners, 0);
});

test('go_forward from the first entry stops at the next page, where Chrome\'s Forward would jump to the last', async () => {
  const b = use({ index: 0 });
  const { result } = await run('go_forward', b);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.tool, 'go_forward');
  assert.equal(result.url, B);
  assert.deepEqual(b.calls.cdp[1], { method: 'Page.navigateToHistoryEntry', params: { entryId: 101 } });
  assert.equal(b.calls.goForward, 0);

  // The fake's Forward jumps as Chrome's does, which is why it is not used here.
  const chromeOnly = use({ index: 0 });
  await chromeOnly.chrome.tabs.goForward(7);
  assert.equal(chromeOnly.state.index, 2);
});

test('without a debugger session Chrome\'s own Back runs', async () => {
  const b = use({ sessionReady: false, skippable: [] });
  const { result } = await run('go_back', b);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.url, B);
  assert.equal(b.calls.goBack, 1);
  assert.deepEqual(b.calls.cdp, []);
  assert.deepEqual(b.calls.scripts, []);
});

test('without a session, where Chrome refuses, the page\'s own history takes the step', async () => {
  const b = use({ sessionReady: false });
  const { result } = await run('go_back', b);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.url, B, 'exactly one entry back');
  assert.equal(b.calls.goBack, 1);
  assert.deepEqual(b.calls.cdp, []);
  assert.deepEqual(b.calls.scripts, [{ name: '_fsbHistoryStepInPage', args: [-1] }]);
});

test('without a session, a page whose Navigation API cannot see every entry still takes the step', async () => {
  // Cross-origin or frame entries: the API lists fewer entries than
  // history.length, so history.length decides, as before.
  for (const navigationApi of ['partial', 'none']) {
    const b = use({ sessionReady: false, navigationApi });
    const { result } = await run('go_back', b);
    assert.equal(result.success, true, `${navigationApi}: ${JSON.stringify(result)}`);
    assert.equal(result.url, B, `${navigationApi}: exactly one entry back`);
  }

  // The limit that leaves: at the first entry with neighbours the API cannot
  // see, history.back() does nothing, and the result is the hedged note.
  const edge = use({ sessionReady: false, navigationApi: 'partial', index: 0 });
  const { value } = await withSkippedClock(() => run('go_back', edge));
  assert.equal(value.result.success, true);
  assert.match(value.result.note, /did not report a history change within 2 seconds/);
});

test('no earlier or later entry is navigation_unavailable, worded for the direction', async () => {
  for (const [tool, options, sentence] of [
    ['go_back', { index: 0 }, "There is no earlier page in this tab's history."],
    ['go_forward', { index: 2 }, "There is no later page in this tab's history."],
    ['go_back', { entries: [A], index: 0, sessionReady: false }, "There is no earlier page in this tab's history."],
    // Without a session, at either end of a longer history: Chrome refuses,
    // and the page's Navigation API, listing every entry, says there is none.
    ['go_back', { index: 0, sessionReady: false }, "There is no earlier page in this tab's history."],
    ['go_forward', { index: 2, sessionReady: false }, "There is no later page in this tab's history."],
  ]) {
    const b = use(options);
    const { result, listeners } = await run(tool, b);
    assert.deepEqual(result, {
      success: false,
      errorCode: 'navigation_unavailable',
      tool,
      tabId: 7,
      error: sentence,
      recoveryHint: 'Use navigate with the URL of the page you want.',
    });
    assert.equal(b.calls.cdp.some((call) => call.method === 'Page.navigateToHistoryEntry'), false);
    assert.equal(listeners, 0);
  }
});

test('a refusal on a page FSB cannot script says so without the word "next"', async () => {
  const b = use({ sessionReady: false, scriptable: false });
  const { result } = await run('go_back', b);
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'navigation_unavailable');
  assert.match(result.error, /^Chrome could not go back in this tab \(Cannot find a next page in history\.\), and the page's own history could not be reached\.$/);
});

test('a step the tab never reports: a note when the page answers, PAGE_UNRESPONSIVE when it does not', async () => {
  const quiet = use({ reportsSteps: false });
  const { value: answered, skipped } = await withSkippedClock(() => run('go_back', quiet));
  assert.equal(answered.result.success, true);
  assert.equal(answered.result.url, B);
  assert.match(answered.result.note, /did not report a history change within 2 seconds, though its page answers/);
  assert.ok(skipped >= 2000, `the two-second wait elapsed on the skipped clock (${skipped} ms)`);
  assert.equal(answered.listeners, 0);

  const stuck = use({ reportsSteps: false, scriptable: false });
  const { value: { result } } = await withSkippedClock(() => run('go_back', stuck));
  assert.deepEqual(result, {
    success: false,
    errorCode: 'PAGE_UNRESPONSIVE',
    tool: 'go_back',
    tabId: 7,
    outcome: 'unknown',
    mayHaveExecuted: true,
    retryable: false,
    error: 'The tab did not report the history step, and its page does not answer. Use navigate or close_tab to recover the tab.',
  });
});

test('refresh waits for the reloaded document before it reports success', async () => {
  const b = use({ reloadCommitDelayMs: 150 });
  const { result, elapsed, listeners } = await run('refresh', b);
  assert.deepEqual(result, { success: true, tool: 'refresh', tabId: 7, url: C, domain: 'shop.example', title: 'Book 1' });
  assert.ok(elapsed >= 140, `answered at the commit, not when reload() returned (${elapsed} ms)`);
  assert.equal(listeners, 0);
});

test('refresh with no reload in time is PAGE_UNRESPONSIVE, not success', async () => {
  const b = use({ reloadCommits: false });
  const { value: outcome, skipped } = await withSkippedClock(() => run('refresh', b));
  assert.deepEqual(outcome.result, {
    success: false,
    errorCode: 'PAGE_UNRESPONSIVE',
    tool: 'refresh',
    tabId: 7,
    outcome: 'unknown',
    mayHaveExecuted: true,
    retryable: false,
    error: 'The reload did not commit before its deadline. Use navigate or close_tab to recover the tab.',
  });
  assert.ok(skipped >= 10000, `the full ten-second deadline elapsed on the skipped clock (${skipped} ms)`);
  assert.equal(outcome.listeners, 0);
});

test('the autopilot steps exactly one entry, where Chrome refuses or would jump', async () => {
  for (const [tool, options, url, direction] of [
    ['go_back', {}, B, 'back'],
    ['go_forward', { index: 0 }, B, 'forward'],
    // No debugger session: Chrome refuses, and the page's own history steps.
    ['go_back', { sessionReady: false }, B, 'back'],
  ]) {
    const b = use(options);
    const result = await executeTool(tool, {}, 7);
    assert.deepEqual(result, { success: true, hadEffect: true, error: null, navigationTriggered: true, result: { direction } });
    assert.equal((await b.chrome.tabs.get(7)).url, url, `${tool} ${JSON.stringify(options)}`);
    assert.equal(listenerCount(b), 0);
  }
});

test('the autopilot hears that there is no page on that side, and what to do instead', async () => {
  for (const [tool, options, side] of [['go_back', { index: 0 }, 'earlier'], ['go_forward', {}, 'later']]) {
    const b = use(options);
    const result = await executeTool(tool, {}, 7);
    assert.deepEqual([result.success, result.navigationTriggered, result.error],
      [false, false, `There is no ${side} page in this tab's history. Use navigate with the URL of the page you want.`]);
    assert.equal(b.calls.cdp.some((call) => call.method === 'Page.navigateToHistoryEntry'), false);
  }
});

test('the autopilot is not told of a change the tab never reported', async () => {
  const quiet = use({ reportsSteps: false });
  const { value, skipped } = await withSkippedClock(() => executeTool('go_back', {}, 7));
  assert.deepEqual([value.success, value.navigationTriggered], [true, false]);
  assert.ok(skipped >= 2000, `two seconds were given to it (${skipped} ms)`);
  assert.equal(listenerCount(quiet), 0);
});

test('a page that asks "Leave site?" gives the autopilot\'s step back to its loop, which waits for the user', async () => {
  const b = use({ reportsSteps: false });
  const listening = [];
  global.FsbDialogWatch = {
    onOpened: { addListener(fn) { listening.push(fn); }, removeListener(fn) { listening.splice(listening.indexOf(fn), 1); } },
    blockedNavigation() {},
  };
  // Chrome holds the command until the question is answered.
  b.chrome.debugger.sendCommand = async (target, method) => {
    if (method === 'Page.getNavigationHistory') return { currentIndex: 2, entries: [A, B, C].map((url, i) => ({ id: 100 + i, url })) };
    for (const fn of listening.slice()) fn(7, { type: 'beforeunload', message: '' });
    return new Promise(() => {});
  };
  try {
    const started = Date.now();
    const result = await executeTool('go_back', {}, 7);
    assert.deepEqual([result.success, result.navigationTriggered], [true, true]);
    assert.ok(Date.now() - started < 1000, 'at once, not when a wait runs out');
    assert.deepEqual([listening.length, listenerCount(b)], [0, 0]);
  } finally {
    delete global.FsbDialogWatch;
  }
});

test('the suite runs once in the npm test chain and the refinements command list', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const command = 'node tests/navigation-history-results.test.js';
  assert.equal(pkg.scripts.test.split(' && ').filter((cmd) => cmd === command).length, 1);
  const contract = fs.readFileSync(path.join(repoRoot, 'tests/delegation-phase-contract.test.js'), 'utf8');
  assert.equal(contract.split(`'${command}',`).length - 1, 1);
});
