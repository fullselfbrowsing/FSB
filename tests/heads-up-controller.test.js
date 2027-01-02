'use strict';

/**
 * The worker's side of the bar on the page (extension/utils/heads-up-controller.js):
 * its state per tab, the frames' trust check, starting, steering and stopping a
 * task, text a run never read, the typing hold, conversations and hand-offs.
 *
 * Run: node tests/heads-up-controller.test.js
 */

const assert = require('assert');
const { webcrypto } = require('crypto');
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const Log = require('../extension/utils/conversation-log.js');
const TabStore = require('../extension/utils/tab-conversations.js');
const { createHeadsUp, PORT, PAGE, KEY, SEARCH_KEY, TYPING_IDLE_MS } = require('../extension/utils/heads-up-controller.js');
const FsbVoice = require('../extension/utils/voice-session.js');
const VoiceModels = require('../extension/utils/voice-models.js');
const VoiceTranscribe = require('../extension/utils/voice-transcribe.js');
const Trial = require('../extension/utils/fsb-trial.js');
const { readWorkerSource } = require('./helpers/worker-source.js');

const ID = 'extensionid';
const PAGE_URL = 'chrome-extension://' + ID + '/' + PAGE;
const TAB = 7;
const tick = () => new Promise((resolve) => setImmediate(resolve));

function area(data = {}) {
  return {
    data,
    async get(keys) {
      const list = typeof keys === 'string' ? [keys] : keys;
      return structuredClone(Object.fromEntries(list.filter((k) => k in data).map((k) => [k, data[k]])));
    },
    async set(values) { Object.assign(data, structuredClone(values)); }
  };
}

function event() {
  const listeners = [];
  return { addListener: (fn) => listeners.push(fn), fire: (...args) => Promise.all(listeners.map((fn) => fn(...args))) };
}

function makePort(sender) {
  const port = {
    name: PORT, sender, sent: [], onMessage: event(), onDisconnect: event(), closed: false,
    postMessage(message) { port.sent.push(structuredClone(message)); },
    disconnect() { port.closed = true; port.onDisconnect.fire(); }
  };
  port.say = (message) => port.onMessage.fire(message);
  port.last = (type) => port.sent.filter((m) => m.type === type).pop();
  return port;
}

const frameSender = (over) => Object.assign({ id: ID, tab: { id: TAB }, frameId: 4, url: PAGE_URL, documentId: 'doc-1' }, over);
const pageSender = (over) => Object.assign({ id: ID, tab: { id: TAB, url: 'https://shop.example/' }, frameId: 0 }, over);

function harness(options = {}) {
  const session = area(options.session);
  const local = area(options.local);
  const w = {
    clock: 1000, session, local, calls: [], pushes: [], statuses: [], panels: [], opened: [],
    made: [], closed: [], grouped: [], asked: [], home: 'https://search.example/', nextTab: 50,
    elsewhere: new Set(),   // tabs behind another one in their window
    live: new Map(), owner: null, delegations: {}, canDeliver: true, replies: Object.assign({
      FSB_DELEGATION_PREFLIGHT: () => ({ ok: true, kind: 'api' }),
      ensureLegacyAgent: () => ({ success: true, agentId: 'legacy:headsup', ownershipToken: null }),
      startAutomation: (r) => { w.live.set('session_1', { tabId: r.tabId, steps: 0 }); return { success: true, sessionId: 'session_1' }; },
      steerAutomation: () => ({ success: true }),
      stopAutomation: () => ({ success: true }),
      deleteSessionHistory: () => ({ success: true })
    }, options.replies)
  };
  w.build = () => createHeadsUp(Object.assign({
    chrome: {
      runtime: { id: ID, getURL: (path) => 'chrome-extension://' + ID + '/' + path },
      storage: { session, local },
      tabs: {
        get: async (id) => ({ id, active: !w.elsewhere.has(id) }),
        create: async (options) => { const tab = Object.assign({ id: w.nextTab++ }, options); w.made.push(tab); return tab; },
        remove: async (id) => { w.closed.push(id); },
        group: async (options) => { w.grouped.push(options); }
      }
    },
    log: Log, tabStore: TabStore,
    dispatch: async (request) => {
      w.calls.push(request);
      const reply = w.replies[request.action || request.type];
      return reply ? reply(request) : undefined;
    },
    deliver: async (tabId, message, opts) => { w.pushes.push({ tabId, message: structuredClone(message), opts }); return w.canDeliver; },
    status: (tabId, data) => w.statuses.push({ tabId, data }),
    missingKey: async () => w.missingKey || '',
    trialOver: async () => w.trialOver || '',
    restricted: (url) => !/^https?:/.test(String(url || '')),
    sheetOpen: (tabId) => w.sheetOn === tabId,
    openPanel: (tab, section) => { w.panels.push(section || true); return true; },
    openTab: (url) => w.opened.push(url),
    searchHome: async (tabId) => { w.asked.push(tabId); if (w.home instanceof Error) throw w.home; return w.home; },
    restored: () => Promise.resolve(),
    liveSession: (tabId) => {
      for (const [sessionId, s] of w.live) if (s.tabId === tabId && !s.over) return { sessionId };
      return null;
    },
    sessionInfo: (id) => (w.live.has(id) ? { steps: w.live.get(id).steps } : null),
    delegation: (id) => w.delegations[id] || null,
    foreignOwner: async () => w.owner,
    stopOutside: async () => { w.owner = null; return true; },
    describe: (tool) => 'did ' + tool,
    replayLabel: (step) => 'replay ' + step.tool,
    now: () => w.clock,
    sleep: async (ms) => { w.clock += ms; await tick(); }
  }, options.deps));
  w.hu = w.build();
  w.state = (tabId = TAB) => w.hu.pageState(tabId);
  // What the page last heard. A mark changes only what the tab's icon says.
  w.shown = () => {
    const { tabId, message } = w.pushes[w.pushes.length - 1];
    if (!message.mark) return message.state;
    const drawn = w.pushes.filter((one) => one.tabId === tabId && one.message.state).pop();
    return Object.assign({}, drawn && drawn.message.state, { glow: message.mark.glow, behind: message.mark.behind });
  };
  w.messages = (id) => Log.getMessages(local.data[Log.STORAGE_KEY] || Log.emptyEnvelope(), id).map((m) => m.role + ': ' + m.content);
  w.conversation = (tabId = TAB) => TabStore.getTabConversation(session.data[TabStore.STORAGE_KEY], tabId);
  w.end = (detail) => {
    if (w.live.has('session_1')) w.live.get('session_1').over = true;   // the worker knows it a little longer
    return w.hu.onLifecycle(Object.assign({ action: 'automationComplete', sessionId: 'session_1', tabId: TAB, result: 'It costs 12 euros.', outcome: 'success' }, detail));
  };
  w.rows = async () => {
    const before = w.hu.at(TAB).card;
    w.hu.at(TAB).card = { view: 'list' };
    const { rows } = await w.hu.cardState(TAB);
    w.hu.at(TAB).card = before;
    return rows;
  };
  w.frame = async (role, sender) => {
    const { token } = await w.hu.onPage({ action: 'headsUp', do: 'token', role }, pageSender());
    const port = makePort(frameSender(sender));
    w.hu.servePort(port);
    await port.say({ type: 'hello', role, token });
    return port;
  };
  return w;
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('the icon opens the bar, and closes it on the next click', async () => {
  const w = harness();
  await w.hu.onIcon({ id: TAB, url: 'https://shop.example/' });
  assert.strictEqual(w.shown().open, 'ask');
  assert.strictEqual(w.shown().field, true);
  assert.strictEqual(w.pushes[0].opts.inject, true, 'a click puts the content scripts in');
  await w.hu.onIcon({ id: TAB, url: 'https://shop.example/' });
  assert.strictEqual(w.shown().open, null);
});

// A tab as the browser hands it to the icon's listener.
const tabAt = (url, over) => Object.assign({ id: TAB, url, windowId: 3, index: 4, groupId: -1 }, over);

test('with its setting off, the icon opens the Control Panel where no bar can be drawn', async () => {
  const w = harness({ local: { [SEARCH_KEY]: false } });
  await w.hu.onIcon(tabAt('chrome://newtab/'));
  await w.hu.onIcon(tabAt('chrome://extensions/'));
  assert.deepStrictEqual([w.panels.length, w.pushes.length], [2, 0]);
  w.canDeliver = false;   // the Web Store: an https page no script reaches
  await w.hu.onIcon(tabAt('https://chromewebstore.google.com/'));
  assert.strictEqual(w.panels.length, 3);
  assert.strictEqual(w.state().open, null);
  assert.deepStrictEqual([w.made, w.closed, w.asked], [[], [], []], 'no tab is touched');
  w.canDeliver = true;
  await w.hu.onIcon(tabAt('https://shop.example/'));
  assert.deepStrictEqual([w.shown().open, w.panels.length], ['ask', 3], 'a website still gets the bar');
  const mcpOnly = harness({ deps: { canAsk: false } });
  await mcpOnly.hu.onIcon(tabAt('https://shop.example/'));
  await mcpOnly.hu.onIcon(tabAt('chrome://newtab/'));
  assert.deepStrictEqual([mcpOnly.panels.length, mcpOnly.pushes.length, mcpOnly.made.length], [2, 0, 0], 'without the autopilot it always does');
});

// Enterprise mode (FsbPlatform.held): the autopilot can go, and come back, while the worker runs.
const heldDeps = (on) => ({ canAsk: () => !on.held, held: () => on.held });

test('Enterprise mode closes the ask boxes, keeps their text, and the icon opens the Control Panel', async () => {
  const on = { held: false };
  const w = harness({ deps: heldDeps(on) });
  await w.hu.onIcon(tabAt('https://shop.example/'));
  w.hu.setDraft(TAB, 'find a kettle');
  assert.deepStrictEqual([w.shown().open, w.shown().canAsk], ['ask', true]);
  on.held = true;
  await w.hu.autopilotOff();
  assert.deepStrictEqual([w.shown().open, w.shown().field, w.shown().canAsk], [null, false, false]);
  await w.hu.onIcon(tabAt('https://shop.example/'));
  assert.deepStrictEqual([w.panels.length, w.state().open], [1, null]);
  // Nothing else opens a box to ask in, and nothing starts.
  await w.hu.start(TAB, 'and a toaster');
  assert.deepStrictEqual([w.state().open, w.calls.filter((c) => c.action === 'startAutomation').length], [null, 0]);
  on.held = false;
  await w.hu.onIcon(tabAt('https://shop.example/'));
  assert.deepStrictEqual([w.shown().open, w.hu.at(TAB).draft, w.panels.length], ['ask', 'and a toaster\nfind a kettle', 1], 'let go, the box is back with what was written');
});

test('a task that is starting when Enterprise mode comes on does not start', async () => {
  const on = { held: false };
  let answer;
  const w = harness({ deps: heldDeps(on), replies: { startAutomation: () => new Promise((resolve) => { answer = resolve; }) } });
  await w.hu.onIcon(tabAt('https://shop.example/'));
  const started = w.hu.start(TAB, 'find a kettle');
  while (!answer) await tick();
  on.held = true;
  await w.hu.autopilotOff();
  assert.deepStrictEqual([w.state().running, w.state().open, w.hu.at(TAB).draft], [false, null, 'find a kettle']);
  answer({ success: true, sessionId: 'session_1' });   // it was let in a moment before
  assert.strictEqual(await started, false);
  assert.deepStrictEqual(w.calls.filter((c) => c.action === 'stopAutomation').map((c) => c.sessionId), ['session_1']);
});

test('a run that Enterprise mode stops leaves no box, and what was typed to it stays', async () => {
  const on = { held: false };
  const w = harness({ deps: heldDeps(on) });
  await w.hu.start(TAB, 'find a kettle');
  await w.hu.openBar(TAB);
  w.hu.setDraft(TAB, 'only stovetop');
  on.held = true;
  await w.hu.autopilotOff();
  assert.strictEqual(w.state().running, true, 'the run is the worker\'s to stop');
  await w.end({ outcome: 'stopped', stopped: true, reason: 'user_stopped', result: '' });
  assert.deepStrictEqual([w.state().running, w.state().open, w.hu.at(TAB).draft], [false, null, 'only stovetop']);
});

test('under Enterprise mode the icon still shows a replay that waits for approval', async () => {
  const on = { held: true };
  const approval = { requestId: 'q9', sessionId: 's9', manifestHash: 'h', preview: { steps: [], tabs: [], counts: {} } };
  const w = harness({ deps: heldDeps(on), replies: { getPendingMcpReplayApprovals: () => ({ success: true, approvals: [approval] }) } });
  await w.hu.onIcon(tabAt('https://shop.example/'));
  assert.deepStrictEqual([w.panels.length, w.shown().card, w.shown().open, w.hu.at(TAB).card.requestId], [0, true, null, 'q9']);
  await w.hu.onIcon(tabAt('https://shop.example/'));
  assert.strictEqual(w.panels.length, 1, 'shown once, the icon opens the Control Panel again');
  const restricted = harness({ deps: heldDeps(on), replies: { getPendingMcpReplayApprovals: () => ({ success: true, approvals: [approval] }) } });
  await restricted.hu.onIcon(tabAt('chrome://newtab/'));
  assert.deepStrictEqual([restricted.panels.length, restricted.made.length], [1, 0]);
});

test('a worker that does not know the policy yet waits for it before the icon does anything', async () => {
  const on = { held: false };
  let known;
  const w = harness({ deps: { ...heldDeps(on), policyReady: () => new Promise((resolve) => { known = resolve; }) } });
  const pressed = w.hu.onIcon(tabAt('https://shop.example/'));
  await tick();
  assert.deepStrictEqual([w.panels.length, w.pushes.length], [0, 0]);
  on.held = true;
  known();
  await tick();
  known();   // the bar's own state asks too
  await pressed;
  assert.deepStrictEqual([w.panels.length, w.state().open], [1, null]);
});

test('the icon opens the search homepage in place of an empty tab, with the bar on it', async () => {
  for (const url of ['chrome://newtab/', 'chrome://new-tab-page/', 'edge://newtab/', 'about:blank', '']) {
    const w = harness();
    await w.hu.onIcon(tabAt(url, { groupId: 9 }));
    assert.deepStrictEqual(w.asked, [TAB], url + ': the empty tab is what the engine is asked through');
    assert.deepStrictEqual(w.made, [{ id: 50, url: 'https://search.example/', active: true, windowId: 3, index: 4, openerTabId: TAB }]);
    assert.deepStrictEqual([w.closed, w.grouped, w.panels.length], [[TAB], [{ tabIds: [50], groupId: 9 }], 0]);
    await w.hu.restore(50, { inject: true });   // the new page has begun
    assert.deepStrictEqual([w.pushes[0].tabId, w.pushes[0].opts.inject, w.shown().open, w.shown().field], [50, true, 'ask', true]);
  }
});

test('any other page without the bar stays, and the homepage opens beside it', async () => {
  const w = harness();
  await w.hu.onIcon(tabAt('chrome://settings/'));
  assert.deepStrictEqual(w.made.map((t) => [t.url, t.active, t.index]), [['about:blank', false, 5], ['https://search.example/', true, 5]]);
  assert.deepStrictEqual([w.asked, w.closed, w.panels.length], [[50], [50], 0], 'only the tab made to ask is closed');
  assert.strictEqual(w.state(51).open, 'ask');

  const store = harness();
  store.canDeliver = false;   // the Web Store: an https page no script reaches
  await store.hu.onIcon(tabAt('https://chromewebstore.google.com/'));
  assert.deepStrictEqual([store.closed, store.state().open, store.state(51).open, store.panels.length], [[50], null, 'ask', 0]);

  const sandboxed = harness();   // a page that keeps the text box from running
  await sandboxed.hu.openBar(TAB);
  await sandboxed.hu.onPage({ do: 'blocked' }, pageSender({ tab: tabAt('https://shop.example/feed.xml') }));
  await tick(); await tick(); await tick();
  assert.deepStrictEqual([sandboxed.closed, sandboxed.state().open, sandboxed.state(51).open, sandboxed.panels.length], [[50], null, 'ask', 0]);
});

test('a double click opens one homepage', async () => {
  for (const [url, made] of [['chrome://newtab/', 1], ['chrome://settings/', 2]]) {
    const w = harness();
    await Promise.all([w.hu.onIcon(tabAt(url)), w.hu.onIcon(tabAt(url))]);
    assert.deepStrictEqual([w.made.length, w.closed.length, w.panels.length], [made, 1, 0], url);
  }
});

test('an empty tab an agent works in is left to it', async () => {
  for (const busy of [(w) => { w.owner = { agentId: 'agent_1', label: 'Claude Code' }; }, (w) => { w.live.set('session_1', { tabId: TAB, steps: 0 }); }]) {
    const w = harness();
    busy(w);
    await w.hu.onIcon(tabAt('about:blank'));
    assert.deepStrictEqual([w.asked, w.closed, w.state(51).open], [[50], [50], 'ask']);
  }
});

test('without a search homepage the icon opens the Control Panel and leaves no tab behind', async () => {
  for (const home of ['', new Error('Missing default search provider.')]) {
    for (const [url, closed] of [['chrome://newtab/', []], ['chrome://settings/', [50]]]) {
      const w = harness();
      w.home = home;
      await w.hu.onIcon(tabAt(url));
      assert.deepStrictEqual([w.panels.length, w.closed, w.made.filter((t) => t.active).length], [1, closed, 0], url);
    }
  }
});

// Safari has no search API, so the user names the engine and the worker gives
// the controller its homepage (background.js: chosenHome).
test('where the user names the search engine, its homepage opens beside the page and no tab is closed', async () => {
  const w = harness({ deps: { searchHome: null, chosenHome: async () => 'https://chosen.example/' } });
  for (const [i, url] of ['favorites://', '', 'safari-resource://page', undefined].entries()) {
    await w.hu.onIcon(tabAt(url, { id: 20 + i, index: 3 }));
    assert.deepStrictEqual(w.made.at(-1), { id: 50 + i, url: 'https://chosen.example/', active: true, windowId: w.made[0].windowId, index: url === 'favorites://' ? 3 : 4, openerTabId: 20 + i }, String(url));
    assert.strictEqual(w.state(50 + i).open, 'ask', 'the bar is ready on it');
  }
  assert.deepStrictEqual([w.made.length, w.closed, w.asked, w.panels.length], [4, [20], [], 0], 'only the tab that says it is empty goes: one without an address may be a site FSB is kept off');
  await w.hu.onIcon(tabAt('https://chosen.example/', { id: 50 }));
  assert.strictEqual(w.made.length, 4, 'there the click works on the bar');
  await w.local.set({ fsbIconOpensSearch: false });
  await w.hu.onIcon(tabAt('', { id: 30 }));
  assert.deepStrictEqual([w.made.length, w.panels.length], [4, 1], 'and the setting still chooses the Control Panel');
});

test('clicks on the icon while the first is still at work are one click', async () => {
  let go;
  let asked = 0;
  const held = new Promise((resolve) => { go = resolve; });
  const w = harness({ deps: { deliver: async () => { asked += 1; await held; return true; } } });
  const clicks = [1, 2, 3].map(() => w.hu.onIcon(tabAt('https://shop.example/')));
  await tick(); await tick();
  assert.strictEqual(asked, 1, 'the page is asked once');
  go();
  await Promise.all(clicks);
  assert.strictEqual(w.state().open, 'ask', 'and the bar is open, not opened and closed again');
  await w.hu.onIcon(tabAt('https://shop.example/'));
  assert.strictEqual(w.state().open, null, 'the next click closes it as ever');
});

// A build without either (deps.searchHome and deps.chosenHome null).
test('where the browser cannot name a search homepage, the icon opens the Control Panel on a page without the bar', async () => {
  const w = harness({ deps: { searchHome: null } });
  await w.hu.onIcon(tabAt('safari-web-extension://0A1B2C3D-0000-4000-8000-000000000000/ui/control_panel.html'));
  await w.hu.onIcon(tabAt('favorites://'));
  await w.hu.onIcon(tabAt(''));
  assert.deepStrictEqual([w.panels.length, w.made, w.closed, w.pushes.length], [3, [], [], 0], 'no tab is made to ask through, and none is closed');
  w.canDeliver = false;   // a site FSB is not allowed on
  await w.hu.onIcon(tabAt('https://bank.example/'));
  assert.deepStrictEqual([w.panels.length, w.made, w.state().open], [4, [], null]);
  w.canDeliver = true;
  await w.hu.onIcon(tabAt('https://shop.example/'));
  assert.deepStrictEqual([w.shown().open, w.shown().field, w.panels.length], ['ask', true, 4], 'a website gets the bar');
});

test('a homepage that cannot hold the bar either leads to the Control Panel, not to more tabs', async () => {
  const w = harness();
  await w.hu.onIcon(tabAt('chrome://newtab/'));
  const tab = tabAt('https://search.example/', { id: 50 });
  await w.hu.onPage({ do: 'blocked' }, pageSender({ tab }));   // comes by itself, with no click
  await tick(); await tick(); await tick();
  assert.deepStrictEqual([w.made.length, w.panels.length], [1, 1]);
  w.canDeliver = false;   // offline: the page is the browser's error page
  await w.hu.onIcon(tab);
  assert.deepStrictEqual([w.made.length, w.panels.length], [1, 2]);
  await w.hu.onIcon(tabAt('chrome://settings/', { id: 50 }));
  assert.strictEqual(w.made.length, 3, 'once the user has gone on from there, the icon opens it again');
});

test("the search homepage is the address of the browser's own engine", async () => {
  const source = readWorkerSource();
  const at = source.indexOf('function fsbSearchHome(tabId) {');
  const body = source.slice(at, source.indexOf('\n}\n', at) + 2);
  const ask = async (query) => {
    const seen = event();
    const searches = [];
    const chrome = {
      search: query && { query: async (options) => { searches.push(options); return query((details) => seen.fire(details)); } },
      webNavigation: { onBeforeNavigate: { addListener: seen.addListener, removeListener: () => { chrome.removed = true; } } }
    };
    const home = await new Function('chrome', 'setTimeout', body + '\nreturn fsbSearchHome(7);')(chrome, (fn, ms, value) => setTimeout(fn, ms / 100, value));
    return { home, searches, removed: chrome.removed };
  };
  const found = await ask((go) => {
    go({ tabId: 8, frameId: 0, url: 'https://other.example/' });
    go({ tabId: 7, frameId: 2, url: 'https://frame.example/' });
    go({ tabId: 7, frameId: 0, url: 'about:blank' });
    go({ tabId: 7, frameId: 0, url: 'https://duckduckgo.com/?q=+&t=x' });
  });
  assert.deepStrictEqual(found, { home: 'https://duckduckgo.com/', searches: [{ text: ' ', tabId: 7 }], removed: true });
  assert.strictEqual((await ask(() => { throw new Error('Missing default search provider.'); })).home, '');
  assert.strictEqual((await ask(() => {})).home, '', 'a navigation that never comes');
  assert.strictEqual((await ask(null)).home, '', 'a browser without the search API');
});

test('the icon leaves a vault question alone', async () => {
  const w = harness();
  w.sheetOn = TAB;
  await w.hu.onIcon({ id: TAB, url: 'https://shop.example/' });
  assert.strictEqual(w.pushes.length, 0, 'no bar over the sheet');
  assert.strictEqual(w.panels.length, 0, 'and no Control Panel instead');
});

test('a frame gets nothing without the token this worker gave its tab', async () => {
  const w = harness();
  await w.hu.ready();
  for (const over of [{ id: 'other' }, { frameId: 0 }, { tab: undefined }, { url: 'https://shop.example/' }]) {
    const port = makePort(frameSender(over));
    w.hu.servePort(port);
    assert.strictEqual(port.closed, true, JSON.stringify(over));
  }
  const { token } = await w.hu.onPage({ do: 'token', role: 'field' }, pageSender());
  const wrong = makePort(frameSender());
  w.hu.servePort(wrong);
  await wrong.say({ type: 'send', text: 'buy everything' });
  await wrong.say({ type: 'hello', role: 'field', token: 'guess' });
  await wrong.say({ type: 'hello', role: 'card', token });
  assert.deepStrictEqual(wrong.sent.map((m) => m.type), ['refused', 'refused', 'refused']);
  assert.strictEqual(w.calls.length, 0);
  const right = makePort(frameSender());
  w.hu.servePort(right);
  await right.say({ type: 'hello', role: 'field', token });
  assert.strictEqual(right.sent[0].type, 'ready');
  const copy = makePort(frameSender({ documentId: 'doc-2' }));
  w.hu.servePort(copy);
  await copy.say({ type: 'hello', role: 'field', token });
  assert.strictEqual(copy.sent[0].type, 'refused', 'a token belongs to the first document that used it');
});

// Safari writes the extension's own host in capitals in runtime.getURL() and
// in small letters in a sender's address, depending on how the frame was reached.
test('Safari\'s two spellings of FSB\'s own address are one page, and nothing else is', async () => {
  const HOST = '0A1B2C3D-0000-4000-8000-000000000000';
  const safari = () => harness({ deps: { chrome: {
    runtime: { id: ID, getURL: (file) => 'safari-web-extension://' + HOST + '/' + file },
    storage: { session: area(), local: area() },
    tabs: { get: async (id) => ({ id, active: true }) }
  } } });
  const knock = (w, url) => { const port = makePort(frameSender({ url })); w.hu.servePort(port); return port; };
  const w = safari();
  await w.hu.ready();
  const { token } = await w.hu.onPage({ do: 'token', role: 'field' }, pageSender());
  for (const url of [
    'safari-web-extension://' + HOST.toLowerCase() + '/' + PAGE,
    'safari-web-extension://' + HOST + '/' + PAGE,
    'SAFARI-WEB-EXTENSION://' + HOST.toLowerCase() + '/' + PAGE + '?role=field#x'
  ]) assert.strictEqual(knock(w, url).closed, false, url);
  const let_in = knock(w, 'safari-web-extension://' + HOST.toLowerCase() + '/' + PAGE);
  await let_in.say({ type: 'hello', role: 'field', token });
  assert.strictEqual(let_in.sent[0].type, 'ready', 'and the token still decides');
  for (const url of [
    'safari-web-extension://' + HOST.toLowerCase() + '/' + PAGE.toUpperCase(),            // only the host is spelled two ways
    'safari-web-extension://' + HOST.toLowerCase() + '/ui/control_panel.html',
    'safari-web-extension://0a1b2c3d-0000-4000-8000-00000000ffff/' + PAGE,                 // another extension's page
    'safari-web-extension://' + HOST.toLowerCase() + '.evil.example/' + PAGE,
    'https://shop.example/' + PAGE
  ]) assert.strictEqual(knock(w, url).closed, true, url);
  // Chrome's ids have one spelling: a host in other letters is another extension.
  const chrome = harness();
  await chrome.hu.ready();
  assert.strictEqual(knock(chrome, PAGE_URL).closed, false);
  assert.strictEqual(knock(chrome, PAGE_URL.replace(ID, ID.toUpperCase())).closed, true);
});

test('the page gets no text the user typed and no answer', async () => {
  const w = harness();
  const field = await w.frame('field');
  await w.hu.openBar(TAB);
  await field.say({ type: 'draft', text: 'my secret plan' });
  await field.say({ type: 'send', text: 'my secret plan' });
  await w.end({ result: 'the secret answer' });
  assert.ok(!JSON.stringify(w.pushes).includes('secret'), JSON.stringify(w.pushes));
});

test('buttons work only from the top frame of a tab', async () => {
  const w = harness();
  assert.deepStrictEqual(await w.hu.onPage({ do: 'open' }, pageSender({ frameId: 3 })), { ok: false });
  assert.deepStrictEqual(await w.hu.onPage({ do: 'open' }, { id: ID }), { ok: false });
  assert.deepStrictEqual(await w.hu.onPage({ do: 'open' }, pageSender()), { ok: true });
});

test('a task starts, ends, and its answer stays in the card', async () => {
  const w = harness();
  const field = await w.frame('field');
  const card = await w.frame('card');
  await w.hu.openBar(TAB);
  await field.say({ type: 'send', text: 'find the price' });
  const start = w.calls.find((c) => c.action === 'startAutomation');
  assert.deepStrictEqual([start.task, start.tabId, start.agentId], ['find the price', TAB, 'legacy:headsup']);
  assert.match(w.calls.find((c) => c.type === 'FSB_DELEGATION_PREFLIGHT').intentId, /^intent_[0-9a-f]+$/);
  assert.strictEqual(field.last('draft').text, '', 'the box is empty after Send');
  assert.deepStrictEqual([w.state().running, w.state().open, w.state().steerable], [true, null, true]);
  w.live.get('session_1').steps = 5;
  w.clock += 10000;
  await w.end();
  await w.hu.idle();
  await tick();
  assert.strictEqual(w.shown().result.tone, 'done');
  const shown = card.last('card');
  assert.deepStrictEqual([shown.view, shown.result.text, shown.result.steps, shown.result.ms], ['result', 'It costs 12 euros.', 5, 10000]);
  assert.deepStrictEqual(w.messages(start.conversationId), ['user: find the price', 'assistant: It costs 12 euros.']);
});

test('while an answer is up the box continues it; closing the card starts afresh', async () => {
  const w = harness();
  const field = await w.frame('field');
  const card = await w.frame('card');
  await w.hu.start(TAB, 'find the price');
  const first = w.conversation();
  await w.end();
  await w.hu.openBar(TAB);
  assert.strictEqual(field.last('state').hint, 'follow');
  await field.say({ type: 'send', text: 'and in blue?' });
  assert.strictEqual(w.calls.filter((c) => c.action === 'startAutomation')[1].conversationId, first);
  await w.end();
  await card.say({ type: 'close' });
  assert.deepStrictEqual([w.state().card, w.state().result], [false, null]);
  assert.notStrictEqual(w.conversation(), first);
});

test('a start that fails puts the text back and says why', async () => {
  const w = harness({ replies: { startAutomation: () => ({ success: false, error: 'No API key is set' }) } });
  const field = await w.frame('field');
  const card = await w.frame('card');
  await w.hu.openBar(TAB);
  await field.say({ type: 'send', text: 'find the price' });
  await tick();
  assert.strictEqual(field.last('draft').text, 'find the price');
  assert.deepStrictEqual([w.state().open, card.last('card').view, card.last('card').text], ['ask', 'error', 'No API key is set']);
});

// Found in review: a refused task was listed as done, and Try again listed it twice.
test('a task that was refused is no part of the conversations; one that runs is, once', async () => {
  const w = harness({ replies: { startAutomation: () => ({ success: false, error: 'No API key is set' }) } });
  const card = await w.frame('card');
  await w.hu.start(TAB, 'find the price');
  await w.hu.idle();
  assert.deepStrictEqual([w.messages(w.conversation()), await w.rows()], [[], []]);
  w.replies.startAutomation = () => { w.live.set('session_1', { tabId: TAB, steps: 0 }); return { success: true, sessionId: 'session_1' }; };
  await card.say({ type: 'retry' });
  await w.hu.idle();
  assert.deepStrictEqual(w.messages(w.conversation()), ['user: find the price']);
  assert.deepStrictEqual((await w.rows()).map((r) => [r.title, r.tone]), [['find the price', null]], 'a task that still works has no outcome');
});

test('a provider without its key: the text goes back and the card names the provider', async () => {
  const w = harness();
  w.missingKey = 'xAI';
  const field = await w.frame('field');
  const card = await w.frame('card');
  await w.hu.openBar(TAB);
  await field.say({ type: 'send', text: 'find the price' });
  await tick();
  assert.strictEqual(field.last('draft').text, 'find the price');
  assert.deepStrictEqual([w.state().open, card.last('card').view, card.last('card').needsKey], ['ask', 'error', 'xAI']);
  assert.ok(!w.calls.some((call) => call.action === 'startAutomation'), 'nothing is started');
  w.missingKey = '';
  await card.say({ type: 'retry' });
  await tick();
  assert.strictEqual(w.state().running, true);
});

test('only a failure of the provider points at the settings', async () => {
  for (const [reason, settings] of [['error', true], ['fail_task', false], ['model_refused', false]]) {
    const w = harness();
    await w.hu.start(TAB, 'delete the project');
    await w.end({ action: 'automationError', outcome: 'error', reason, error: 'No.' });
    const result = w.hu.at(TAB).result;
    assert.deepStrictEqual([result.tone, result.settings, 'trial' in result], ['failed', settings, false], reason);
  }
});

test('a free trial that is over: the text goes back and the card says why', async () => {
  const w = harness();
  w.trialOver = 'trial_spent';
  const field = await w.frame('field');
  const card = await w.frame('card');
  await w.hu.openBar(TAB);
  await field.say({ type: 'send', text: 'find the price' });
  await tick();
  assert.strictEqual(field.last('draft').text, 'find the price');
  assert.deepStrictEqual([w.state().open, card.last('card').view, card.last('card').trial], ['ask', 'error', 'trial_spent']);
  assert.ok(!w.calls.some((call) => call.action === 'startAutomation'), 'nothing is started');
  w.trialOver = '';
  await card.say({ type: 'retry' });
  await tick();
  assert.strictEqual(w.state().running, true, 'with a key of one\'s own in place, Try again starts it');
});

test('a provider that still needs its key is said first, and a word that is no end of the trial starts the task', async () => {
  const both = harness();
  both.missingKey = 'xAI';
  both.trialOver = 'trial_spent';
  const card = await both.frame('card');
  await both.hu.start(TAB, 'find the price');
  assert.deepStrictEqual([card.last('card').needsKey, card.last('card').trial], ['xAI', undefined]);

  const other = harness();
  other.trialOver = 'trial_paused';   // a pause is the server's to say, as the task runs
  assert.strictEqual(await other.hu.start(TAB, 'find the price'), true);
});

test('a task the free trial\'s server refused points at the settings and names the reason', async () => {
  for (const reason of ['trial_spent', 'trial_paused', 'new_id_limit']) {
    const w = harness();
    await w.hu.start(TAB, 'find the price');
    await w.end({ action: 'automationError', outcome: 'error', reason, error: 'In English, from the worker.' });
    const result = w.hu.at(TAB).result;
    assert.deepStrictEqual([result.tone, result.settings, result.trial], ['failed', true, reason], reason);
  }
});

test('a page that keeps the text box from running gets the Control Panel instead, with the setting off', async () => {
  const w = harness({ local: { [SEARCH_KEY]: false } });
  assert.deepStrictEqual(await w.hu.onPage({ action: 'headsUp', do: 'blocked' }, pageSender()), { ok: false });
  await w.hu.openBar(TAB);
  assert.deepStrictEqual(await w.hu.onPage({ action: 'headsUp', do: 'blocked' }, pageSender()), { ok: true });
  await tick();
  assert.deepStrictEqual([w.state().open, w.panels], [null, [true]]);
});

test('a new document gets the scripts only when there is something to show', async () => {
  const w = harness();
  await w.hu.restore(TAB, { inject: true });
  assert.strictEqual(w.pushes.length, 0, 'a tab the user never opened the bar in is left alone');
  await w.hu.openBar(TAB);
  w.pushes.length = 0;
  await w.hu.restore(TAB, { inject: true });
  await w.hu.restore(TAB);
  assert.deepStrictEqual(w.pushes.map((one) => one.opts.inject), [true, false]);
});

test('a message during a run steers it; one it no longer takes is the next task', async () => {
  const w = harness();
  const field = await w.frame('field');
  await w.hu.start(TAB, 'find the price');
  await w.hu.openBar(TAB);
  assert.strictEqual(w.state().open, 'steer');
  await field.say({ type: 'send', text: 'only the blue one' });
  assert.deepStrictEqual(w.calls.pop(), { action: 'steerAutomation', sessionId: 'session_1', text: 'only the blue one' });
  assert.strictEqual(w.statuses.pop().data.statusText, 'Got it');
  assert.strictEqual(w.state().open, null);
  assert.deepStrictEqual(w.messages(w.conversation()), ['user: find the price', 'user: only the blue one']);
  w.replies.steerAutomation = () => ({ success: false });
  await w.hu.openBar(TAB);
  await field.say({ type: 'send', text: 'then email it to me' });
  assert.strictEqual(w.hu.at(TAB).queue, 'then email it to me');
  await w.end();
  await tick(); await tick(); await tick();
  assert.strictEqual(w.calls.filter((c) => c.action === 'startAutomation').pop().task, 'then email it to me');
});

test('Alt+Enter queues without steering', async () => {
  const w = harness();
  const field = await w.frame('field');
  await w.hu.start(TAB, 'find the price');
  await w.hu.openBar(TAB);
  await field.say({ type: 'send', text: 'then email it', queue: true });
  assert.ok(!w.calls.some((c) => c.action === 'steerAutomation'));
  assert.strictEqual(w.hu.at(TAB).queue, 'then email it');
});

// The worker asks before it takes an ended run's pill off the page (background.js cleanupSession).
test('a tab holds its pill for the run after the one that ended', async () => {
  const w = harness();
  assert.strictEqual(w.hu.holds(TAB, 'session_1'), false, 'a tab with no state');
  let answer;
  w.replies.FSB_DELEGATION_PREFLIGHT = () => new Promise((resolve) => { answer = resolve; });
  const starting = w.hu.start(TAB, 'buy the kettle');
  await tick();
  assert.strictEqual(w.hu.holds(TAB, 'session_0'), true, 'a task that is starting');
  answer({ ok: true, kind: 'api' });
  await starting;
  assert.deepStrictEqual([w.hu.holds(TAB, 'session_0'), w.hu.holds(TAB, 'session_1')], [true, false], 'the run that works there, for any session but its own');
  await w.end();
  assert.strictEqual(w.hu.holds(TAB, 'session_1'), false, 'an answer in the card is no run');
  w.hu.setRun(TAB, { kind: 'agent', delegationId: 'd1', task: 'x', startedAt: 1 });
  assert.strictEqual(w.hu.holds(TAB, 'session_1'), true, 'a coding agent, which has no session here');
});

test('messages a run never read come back and never run on their own', async () => {
  const w = harness();
  const field = await w.frame('field');
  await w.hu.start(TAB, 'find the price');
  await w.hu.steer(TAB, 'also check stock', true);
  await w.hu.openBar(TAB);
  await field.say({ type: 'draft', text: 'half a thou' });
  await w.end({ action: 'automationError', result: undefined, error: 'The provider failed', outcome: 'error', unread: ['only the blue one'] });
  await tick(); await tick();
  assert.strictEqual(w.calls.filter((c) => c.action === 'startAutomation').length, 1);
  assert.strictEqual(w.hu.at(TAB).draft, 'only the blue one\nhalf a thou\nalso check stock');
  assert.deepStrictEqual([w.state().open, w.state().result.tone], ['ask', 'failed']);
});

test('stopping: the queue and unread text come back, and nothing is left on the page', async () => {
  const w = harness();
  w.replies.stopAutomation = () => { w.live.clear(); return w.end({ outcome: 'stopped', reason: 'user_stopped', stopped: true, result: undefined, unread: ['blue only'] }).then(() => ({ success: true })); };
  await w.hu.start(TAB, 'find the price');
  await w.hu.steer(TAB, 'then email it', true);
  assert.deepStrictEqual(await w.hu.onPage({ do: 'stop' }, pageSender()), { ok: true });
  assert.strictEqual(w.hu.at(TAB).draft, 'blue only\nthen email it');
  assert.strictEqual(w.shown().result.tone, 'stopped');
  assert.deepStrictEqual([w.state().result, w.state().card, w.state().running], [null, false, false]);
});

test('a run the browser cut off ends as partial, with its text', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find the price');
  await w.end({ stopped: true, outcome: 'stopped', reason: 'service_worker_restart', result: 'The browser restarted the extension.' });
  assert.deepStrictEqual([w.hu.at(TAB).result.tone, w.hu.at(TAB).result.text], ['partial', 'The browser restarted the extension.']);
});

// Found in review: "then submit it" ran on a form its task had left half filled in.
test('only a finished task is followed by the queued one; after any other end it comes back', async () => {
  const ends = [
    ['failed', { action: 'automationError', error: 'The provider said no.', result: undefined, reason: 'error' }],
    ['failed', { outcome: 'error', error: 'The provider said no.' }],
    ['partial', { partial: true, outcome: 'partial', result: 'Two fields are left.' }],
    ['partial', { stopped: true, outcome: 'stopped', reason: 'service_worker_restart', result: 'The browser restarted the extension.' }]
  ];
  for (const [tone, detail] of ends) {
    const w = harness();
    const card = await w.frame('card');
    await w.hu.start(TAB, 'fill in the order');
    await w.hu.steer(TAB, 'then submit it', true);
    await w.end(detail);
    await tick(); await tick();
    const st = w.hu.at(TAB);
    assert.deepStrictEqual([st.queue, st.draft, st.open, w.state().field, w.state().running], ['', 'then submit it', 'ask', true, false], tone);
    assert.deepStrictEqual([card.last('card').view, card.last('card').result.tone, card.last('card').returned], ['result', tone, 'queued'], 'the card says how it ended');
    assert.deepStrictEqual(sentTo(w, 'startAutomation').map((c) => c.task), ['fill in the order']);
  }
  const done = harness();
  await done.hu.start(TAB, 'fill in the order');
  await done.hu.steer(TAB, 'then submit it', true);
  await done.end();
  while (sentTo(done, 'startAutomation').length < 2) await tick();
  assert.deepStrictEqual(sentTo(done, 'startAutomation').map((c) => c.task), ['fill in the order', 'then submit it']);
});

test('stopping during the start undoes it', async () => {
  let go;
  const w = harness({ replies: { startAutomation: () => new Promise((resolve) => { go = resolve; }) } });
  const starting = w.hu.start(TAB, 'find the price');
  while (!go) await tick();
  await w.hu.stop(TAB);
  assert.strictEqual(w.hu.at(TAB).draft, 'find the price');
  go({ success: true, sessionId: 'session_1' });
  assert.strictEqual(await starting, false);
  assert.deepStrictEqual(w.calls.pop(), { action: 'stopAutomation', sessionId: 'session_1' });
  assert.strictEqual(w.state().running, false);
});

// Found in review: what the user sent before the run had its session was dropped.
// starting() keeps one of the worker's answers back until the test lets it go.
function starting(action, options = {}) {
  const w = harness(options);
  const reply = w.replies[action];
  let go;
  w.replies[action] = (request) => new Promise((resolve) => { go = (over) => { w.replies[action] = reply; resolve(over || reply(request)); }; });
  w.begin = async (task) => {
    const started = w.hu.start(TAB, task);
    while (!go) await tick();
    return { started, go: (over) => { go(over); return started; } };
  };
  return w;
}
const sentTo = (w, action) => w.calls.filter((c) => (c.action || c.type) === action);

test('a message sent while the task starts goes to its run as soon as there is one', async () => {
  for (const action of ['FSB_DELEGATION_PREFLIGHT', 'startAutomation']) {
    const w = starting(action);
    const field = await w.frame('field');
    const { go } = await w.begin('order a mug');
    await w.hu.openBar(TAB);
    assert.deepStrictEqual([w.shown().open, w.shown().field, w.shown().steerable], ['steer', true, false], 'the bar has its box before there is a run');
    await field.say({ type: 'send', text: 'the blue one' });
    assert.deepStrictEqual([w.statuses.pop().data, w.state().open, field.last('draft').text], [{ phase: 'planning', taskName: 'order a mug', statusText: 'Got it' }, null, '']);
    await field.say({ type: 'send', text: 'size M' });
    await field.say({ type: 'send', text: 'then email me', queue: true });
    assert.strictEqual(w.statuses.pop().data.statusText, 'Queued for when this task ends');
    assert.strictEqual(sentTo(w, 'steerAutomation').length, 0);
    await w.hu.openBar(TAB);   // the user goes on typing
    await field.say({ type: 'draft', text: 'and a' });
    assert.strictEqual(await go(), true);
    assert.deepStrictEqual(sentTo(w, 'steerAutomation'), [{ action: 'steerAutomation', sessionId: 'session_1', text: 'the blue one\nsize M' }]);
    assert.deepStrictEqual(w.messages(w.conversation()), ['user: order a mug', 'user: the blue one\nsize M']);
    assert.deepStrictEqual([w.state().open, w.hu.at(TAB).draft, w.hu.at(TAB).queue], ['steer', 'and a', 'then email me'], 'the box stays as the user left it');
    assert.strictEqual(w.shown().field, true);
    assert.deepStrictEqual(sentTo(w, 'startAutomation').map((c) => c.task), ['order a mug']);
  }
});

test('a run that no longer takes it leaves the message for the next task, before the queue', async () => {
  const w = starting('startAutomation', { replies: { steerAutomation: () => ({ success: false }) } });
  const { go } = await w.begin('order a mug');
  await w.hu.steer(TAB, 'then email me', true);
  await w.hu.steer(TAB, 'the blue one');
  await go();
  assert.deepStrictEqual([w.hu.at(TAB).queue, w.hu.at(TAB).held], ['the blue one\nthen email me', '']);
  await w.end();
  await tick(); await tick(); await tick();
  assert.strictEqual(sentTo(w, 'startAutomation').pop().task, 'the blue one\nthen email me');
});

test('a start that does not happen gives back everything, in the order it was written', async () => {
  const all = 'order a mug\nthe blue one\nthen email me';
  const say = async (w) => {
    await w.hu.steer(TAB, 'then email me', true);
    await w.hu.steer(TAB, 'the blue one');
    w.hu.at(TAB).draft = 'half a thou';
  };
  const failed = starting('startAutomation');
  const one = await failed.begin('order a mug');
  await say(failed);
  assert.strictEqual(await one.go({ success: false, error: 'The page cannot be used' }), false);
  const st = failed.hu.at(TAB);
  assert.deepStrictEqual([st.draft, st.card.task, st.held, st.queue, st.open], [all + '\nhalf a thou', all, '', '', 'ask'], 'Try again has it all');
  const stopped = starting('startAutomation');
  await stopped.begin('order a mug');
  await say(stopped);
  await stopped.hu.stop(TAB);
  assert.deepStrictEqual([stopped.hu.at(TAB).draft, stopped.hu.at(TAB).queue, stopped.state().running], [all + '\nhalf a thou', '', false], 'a stop');
  const restarted = starting('FSB_DELEGATION_PREFLIGHT');
  await restarted.begin('order a mug');
  await restarted.hu.idle();
  assert.strictEqual(restarted.session.data[KEY].tabs[TAB].starting.task, 'order a mug', 'a start in a tab with nothing else to keep is stored');
  await say(restarted);
  await restarted.hu.push(TAB);
  await restarted.hu.idle();
  restarted.hu = restarted.build();
  await restarted.hu.ready();
  assert.deepStrictEqual([restarted.hu.at(TAB).draft, restarted.hu.at(TAB).held, restarted.hu.at(TAB).queue, restarted.state().running], [all + '\nhalf a thou', '', '', false], 'a restart of the worker');
});

test('of two tasks sent at once, the second is a message for the first', async () => {
  const w = harness();
  assert.deepStrictEqual(await Promise.all([w.hu.start(TAB, 'order a mug'), w.hu.start(TAB, 'the blue one')]), [true, true]);
  assert.deepStrictEqual([sentTo(w, 'startAutomation').map((c) => c.task), sentTo(w, 'steerAutomation').map((c) => c.text)], [['order a mug'], ['the blue one']]);
});

test('the bar follows a run that goes to another tab', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find the price');
  const conversation = w.conversation();
  await w.hu.openBar(TAB);
  w.hu.at(TAB).draft = 'typing';
  w.hu.follow(9, 'session_1');
  await w.hu.idle();
  assert.deepStrictEqual([w.state(TAB).running, w.state(TAB).open], [false, null]);
  assert.deepStrictEqual(w.statuses.filter((one) => one.data.phase === 'ended').map((one) => one.tabId), [TAB], 'the pill goes from the old tab only');
  assert.deepStrictEqual([w.state(9).running, w.state(9).open, w.hu.at(9).draft], [true, 'steer', 'typing']);
  await w.end({ tabId: 9 });
  assert.strictEqual(w.state(9).result.tone, 'done');
  assert.strictEqual(w.conversation(9), conversation);
});

// What the page marks its tab with while the user is on another one (content/tab-glow.js).
test('the tab of a task from the bar is to glow, and then its answer; a stopped one is not', async () => {
  const w = harness();
  assert.strictEqual(w.state().glow, null);
  w.hu.at(TAB).starting = { id: 'intent_1', task: 'find the price' };
  assert.strictEqual(w.state().glow, 'working', 'from the moment it starts');
  w.hu.at(TAB).starting = null;
  await w.hu.start(TAB, 'find the price');
  assert.strictEqual(w.state().glow, 'working');
  w.hu.follow(9, 'session_1');
  await w.hu.idle();
  assert.deepStrictEqual([w.state(TAB).glow, w.state(9).glow], [null, 'working'], 'it goes with the run');
  await w.end({ tabId: 9 });
  assert.deepStrictEqual([w.state(9).glow, w.state(9).result.id, w.shown().glow], ['answer', 'session_1', 'answer']);
  await w.hu.onPage({ do: 'close-card' }, pageSender({ tab: { id: 9, url: 'https://shop.example/' } }));
  assert.strictEqual(w.state(9).glow, null, 'an answer the user closed');

  const failed = harness();
  await failed.hu.start(TAB, 'find the price');
  await failed.end({ action: 'automationError', error: 'The provider said no.', result: undefined });
  assert.deepStrictEqual([failed.state().result.tone, failed.state().glow], ['failed', 'answer'], 'a run that failed has something to say too');

  const stopped = harness();
  stopped.replies.stopAutomation = () => { stopped.live.clear(); return stopped.end({ outcome: 'stopped', reason: 'user_stopped', stopped: true, result: undefined }).then(() => ({ success: true })); };
  await stopped.hu.start(TAB, 'find the price');
  await stopped.hu.onPage({ do: 'stop' }, pageSender());
  assert.strictEqual(stopped.shown().glow, null, 'the user was there to stop it');

  const agent = harness();
  agent.hu.at(TAB).starting = { id: 'intent_1', task: 'tidy', agent: true };
  assert.strictEqual(agent.state().glow, 'working', 'a coding agent works like the autopilot');
  agent.hu.at(TAB).starting = null;
  agent.hu.at(TAB).run = { kind: 'agent', delegationId: 'd1', task: 'tidy', startedAt: agent.clock, conversationId: 'c1' };
  assert.strictEqual(agent.state().glow, 'working');
  await agent.hu.onDelegation(snapshotOf('completed', { terminal: { answer: 'All tidy.' } }));
  assert.deepStrictEqual([agent.state().result.tone, agent.state().glow], ['done', 'answer'], 'and its answer waits in the tab');
});

// A client over MCP, run_task, or a coding agent in a tab of its own: the bar
// hears of it from the entry behind the agent's pill (utils/mcp-visual-session-lifecycle.js).
const MCP_AGENT = 'agent_1';
const marksOf = (w) => w.pushes.map((one) => [one.tabId, one.message.mark, one.opts.inject]);

test('the tab an outside agent works in glows until it is done, and only the mark is sent', async () => {
  const w = harness();
  w.elsewhere.add(TAB);
  await w.hu.outside(TAB, MCP_AGENT, true);
  assert.deepStrictEqual(marksOf(w), [[TAB, { glow: 'working', behind: true, id: '' }, false]]);
  assert.ok(!('state' in w.pushes[0].message), 'a state of the bar could take the pill away from the agent');
  await w.hu.outside(TAB, MCP_AGENT, true);
  await w.hu.outside(TAB, MCP_AGENT, true);
  assert.strictEqual(w.pushes.length, 1, 'its next calls change nothing');
  w.elsewhere.clear();
  await w.hu.onActivated();
  assert.deepStrictEqual(w.pushes.at(-1).message, { action: 'headsUp', mark: { glow: 'working', behind: false, id: '' } }, 'the user looks at the tab');
  w.elsewhere.add(TAB);
  await w.hu.onActivated();
  await w.hu.outside(TAB, MCP_AGENT, false);
  assert.deepStrictEqual(w.pushes.at(-1).message.mark, { glow: null, behind: true, id: '' }, 'it has no answer to show here');
  const sent = w.pushes.length;
  await w.hu.onActivated();
  assert.strictEqual(w.pushes.length, sent);
  await w.hu.outside(TAB, MCP_AGENT, true);
  assert.strictEqual(w.pushes.at(-1).message.mark.glow, 'working', 'and it may come back');
});

test('two agents mark two tabs, and an agent that ends before its mark is sent leaves none', async () => {
  const w = harness();
  await Promise.all([w.hu.outside(TAB, MCP_AGENT, true), w.hu.outside(9, 'agent_2', true)]);
  await w.hu.outside(TAB, MCP_AGENT, false);
  assert.deepStrictEqual([w.state(TAB).glow, w.state(9).glow], [null, 'working']);
  const quick = harness();
  await Promise.all([quick.hu.outside(TAB, MCP_AGENT, true), quick.hu.outside(TAB, MCP_AGENT, false)]);
  assert.strictEqual(quick.pushes.at(-1).message.mark.glow, null);
});

test("the bar's own runs are not taken for an outside agent", async () => {
  const w = harness();
  await w.hu.start(TAB, 'find the price');
  await tick();
  const sent = w.pushes.length;
  await w.hu.outside(TAB, 'legacy:headsup', true);
  await w.end();
  await w.hu.outside(TAB, 'legacy:headsup', false);
  assert.deepStrictEqual([w.state().glow, w.pushes.slice(sent).some((one) => one.message.mark)], ['answer', false], 'the answer keeps its mark');
});

test('an outside agent in a tab with an answer glows, and then the answer has its mark again', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find the price');
  await w.end();
  await w.hu.outside(TAB, MCP_AGENT, true);
  assert.strictEqual(w.shown().glow, 'working');
  await w.hu.outside(TAB, MCP_AGENT, false);
  assert.deepStrictEqual(w.pushes.at(-1).message.mark, { glow: 'answer', behind: false, id: 'session_1' });
});

test('a page that loads again hears of the outside agent, and a restarted worker can end the mark', async () => {
  const w = harness();
  await w.hu.outside(TAB, MCP_AGENT, true);
  await w.hu.restore(TAB, { inject: true });
  assert.deepStrictEqual(marksOf(w).at(-1), [TAB, { glow: 'working', behind: false, id: '' }, false], 'the mark alone, and nothing is put into the page for it');
  assert.strictEqual(w.pushes.length, 2);
  await w.hu.idle();
  w.hu = w.build();   // the worker was restarted, and the entry ran out while it was away
  await w.hu.outside(TAB, MCP_AGENT, false);
  assert.deepStrictEqual(w.pushes.at(-1).message.mark, { glow: null, behind: false, id: '' });
});

// Found in review: the page of a tab an agent works in is told it is visible
// (utils/visibility-lease.js), so the worker has to say when the user is elsewhere.
test('the page is told when the user is on another tab than the one that glows', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find the price');
  await tick();
  assert.deepStrictEqual([w.shown().glow, w.shown().behind], ['working', false]);
  const sent = w.pushes.length;
  await w.hu.onActivated();
  assert.strictEqual(w.pushes.length, sent, 'nothing is sent while nothing has changed');
  w.elsewhere.add(TAB);   // the user goes to another tab
  await w.hu.onActivated();
  assert.deepStrictEqual([w.pushes.length, w.shown().glow, w.shown().behind, w.pushes.at(-1).opts.inject], [sent + 1, 'working', true, false]);
  await w.end();
  assert.deepStrictEqual([w.shown().glow, w.shown().behind], ['answer', true], 'the answer comes with it');
  w.elsewhere.clear();
  await w.hu.onActivated();
  assert.deepStrictEqual([w.shown().glow, w.shown().behind], ['answer', false], 'and they come back');

  // The run moves to a tab it opened behind the one the user went to.
  const moved = harness();
  await moved.hu.start(TAB, 'find the price');
  moved.elsewhere.add(9);
  moved.hu.follow(9, 'session_1');
  await tick(); await tick();
  assert.deepStrictEqual([moved.pushes.at(-1).tabId, moved.shown().glow, moved.shown().behind], [9, 'working', true]);

  // A worker that was restarted still knows it, and a page that loads again hears it.
  await moved.hu.idle();
  moved.hu = moved.build();
  await moved.hu.restore(9);
  assert.deepStrictEqual([moved.shown().glow, moved.shown().behind], ['working', true]);
});

test('a tab with nothing to mark is sent nothing when the user changes tabs', async () => {
  const w = harness();
  w.replies.stopAutomation = () => { w.live.clear(); return w.end({ outcome: 'stopped', reason: 'user_stopped', stopped: true, result: undefined }).then(() => ({ success: true })); };
  await w.hu.start(TAB, 'find the price');
  await w.hu.onPage({ do: 'stop' }, pageSender());
  assert.strictEqual(w.shown().result.tone, 'stopped');
  const sent = w.pushes.length;
  w.elsewhere.add(TAB);
  await w.hu.onActivated();
  await tick();
  assert.strictEqual(w.pushes.length, sent, 'another state would take "Task stopped" away at once');
});

test('the typing hold: keys wait for the box to close, clicks for a pause', async () => {
  const w = harness();
  const field = await w.frame('field');
  const run = { tabId: TAB, stopped: () => false };
  assert.strictEqual(await w.hu.hold({ ...run, keyboard: true }), 0, 'no box, no wait');
  await w.hu.start(TAB, 'find the price');
  await w.hu.openBar(TAB);
  assert.strictEqual(await w.hu.hold({ ...run, keyboard: false }), 0, 'an open box nobody types in holds no click');
  await field.say({ type: 'key' });
  const click = await w.hu.hold({ ...run, keyboard: false });
  assert.ok(click >= 600 && click < 1000, 'a click waits for the pause: ' + click);
  const typed = w.hu.hold({ ...run, keyboard: true });
  for (let i = 0; i < 20; i += 1) await tick();
  assert.strictEqual(w.statuses.pop().data.statusText, 'Waiting while you type');
  await w.hu.closeBar(TAB);
  assert.ok(await typed > 0);
  await w.hu.openBar(TAB);
  const forgotten = await w.hu.hold({ ...run, keyboard: true });
  assert.ok(forgotten >= TYPING_IDLE_MS && forgotten < TYPING_IDLE_MS + 1000, 'a box left open lets go: ' + forgotten);
  await field.say({ type: 'key' });
  let stopped = false;
  const cut = w.hu.hold({ tabId: TAB, keyboard: true, stopped: () => stopped });
  await tick();
  stopped = true;
  assert.ok(await cut < 1000);
});

test('an outside agent: Stop while it works, Take control when it does not', async () => {
  const w = harness();
  const card = await w.frame('card');
  const field = await w.frame('field');
  w.owner = { agentId: 'agent_1', label: 'Claude Code', working: true };
  await w.hu.openBar(TAB);
  assert.deepStrictEqual([w.state().open, w.state().field, w.state().own], ['steer', false, false]);
  w.owner = { agentId: 'agent_1', label: 'Claude Code', working: false };
  await w.hu.openBar(TAB);
  await tick();
  assert.deepStrictEqual([w.state().open, w.state().locked, card.last('card').view, card.last('card').agent], ['ask', true, 'locked', 'Claude Code']);
  await field.say({ type: 'send', text: 'mine now' });
  assert.strictEqual(w.calls.length, 0, 'a locked box starts nothing');
  await card.say({ type: 'take' });
  assert.deepStrictEqual([w.state().open, w.state().locked, w.state().card], ['ask', false, false]);
});

test('conversations: one row each, this tab first, and picking one continues it', async () => {
  const sessions = [
    { id: 's1', conversationId: 'c1', lastTask: 'old task', startTime: 1, endTime: 2, status: 'completed', actionCount: 2 },
    { id: 's2', conversationId: 'c1', lastTask: 'newer task', startTime: 3, endTime: 4, status: 'completed', actionCount: 3 },
    { id: 's3', mode: 'mcp-agent', mcpClient: 'Codex', task: 'other agent', startTime: 8, endTime: 9, status: 'failed', actionCount: 1 }
  ];
  const w = harness({ local: {
    fsbSessionIndex: sessions, fsbPageRecordingIndex: { s2: {} },
    fsbSessionLogs: { s2: { actionHistory: [{ tool: 'navigate', params: {} }, { tool: 'click', params: {} }] } }
  } });
  await w.hu.ready();
  w.hu.at(TAB).seen = ['c1'];
  const card = await w.frame('card');
  await w.hu.onPage({ do: 'history' }, pageSender());
  await tick(); await tick();
  const rows = card.last('card').rows;
  assert.deepStrictEqual(rows.map((r) => [r.id, r.title, r.steps, r.here, r.tone]), [['c1', 'newer task', 5, true, 'done'], ['s3', 'other agent', 1, false, 'failed']]);
  assert.deepStrictEqual([rows[0].watch, rows[1].agent], [true, 'Codex']);
  await card.say({ type: 'open', id: 'c1', kind: 'conversation' });
  await tick(); await tick();
  const view = card.last('card');
  assert.deepStrictEqual([view.view, view.title, view.steps, view.messages.map((m) => m.text)], ['conversation', 'newer task', ['did navigate', 'did click'], ['old task', 'newer task']]);
  assert.deepStrictEqual([w.conversation(), w.state().open], ['c1', 'ask']);
  await w.hu.start(TAB, 'go on');
  assert.strictEqual(w.calls.find((c) => c.action === 'startAutomation').conversationId, 'c1');
  await card.say({ type: 'delete', id: 'c1', kind: 'conversation' });
  assert.deepStrictEqual(w.calls.filter((c) => c.action === 'deleteSessionHistory').map((c) => c.sessionId), ['s1', 's2']);
  assert.deepStrictEqual(w.messages('c1'), []);
});

// Found in review: the task that started was logged in the conversation the user
// had only looked up, and the bar lost its Stop.
test('a conversation opened while a task starts is read, not continued', async () => {
  const sessions = [{ id: 's1', conversationId: 'c1', lastTask: 'old task', startTime: 1, endTime: 2, status: 'completed', actionCount: 2 }];
  for (const message of [{ type: 'open', id: 'c1', kind: 'conversation' }, { type: 'new' }]) {
    let go;
    const w = harness({ local: { fsbSessionIndex: sessions }, replies: { FSB_DELEGATION_PREFLIGHT: () => new Promise((resolve) => { go = () => resolve({ ok: true, kind: 'api' }); }) } });
    const card = await w.frame('card');
    const begun = w.hu.start(TAB, 'find the price');
    while (!go) await tick();
    await w.hu.openBar(TAB);
    await card.say(message);
    await tick();
    assert.deepStrictEqual([w.state().open, w.state().running], ['steer', true], message.type + ': the bar keeps its Stop');
    if (message.type === 'open') assert.strictEqual(card.last('card').view, 'conversation', 'it can be read');
    go();
    assert.strictEqual(await begun, true);
    await w.hu.idle();
    const started = sentTo(w, 'startAutomation')[0].conversationId;
    assert.ok(started && started !== 'c1' && started === w.conversation(), 'the task has a conversation of its own');
    assert.deepStrictEqual([w.messages('c1'), w.messages(started)], [[], ['user: find the price']]);
  }
});

test('another agent\'s session can be read, not continued', async () => {
  const w = harness({ local: { fsbSessionIndex: [{ id: 's3', mode: 'mcp-agent', task: 'other agent', startTime: 8, status: 'completed' }] } });
  const card = await w.frame('card');
  await card.say({ type: 'open', id: 's3', kind: 'session' });
  assert.strictEqual(w.state().open, null);
  assert.ok(!w.conversation());
});

test('state survives a restart of the worker; a start it cut off gives the text back', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find the price');
  await w.hu.openBar(TAB);
  await w.hu.idle();
  assert.ok(w.session.data[KEY].tabs[TAB].run);
  w.hu = w.build();
  await w.hu.ready();
  await tick();
  assert.deepStrictEqual([w.state().running, w.state().open], [true, 'steer']);
  w.live.clear();   // nothing knows the run any more
  await w.hu.openBar(TAB);
  assert.deepStrictEqual([w.state().running, w.state().open], [false, 'ask']);
  w.session.data[KEY].tabs[TAB] = Object.assign({}, w.session.data[KEY].tabs[TAB], { run: null, starting: { id: 'i', task: 'cut off' }, draft: '' });
  w.hu = w.build();
  w.pushes.length = 0;
  await w.hu.ready();
  await tick();
  assert.deepStrictEqual([w.hu.at(TAB).draft, w.state().running], ['cut off', false]);
  // Found in review: the page was not told, and its tab went on flashing as if somebody worked there.
  const told = w.pushes.filter((entry) => entry.message.state).pop();
  assert.deepStrictEqual(told && [told.tabId, told.message.state.running, told.message.state.glow], [TAB, false, null]);
});

test('a closed tab leaves nothing behind', async () => {
  const w = harness();
  await w.hu.openBar(TAB);
  await w.hu.start(TAB, 'find the price');
  await w.hu.onTabRemoved(TAB);
  await w.hu.idle();
  assert.deepStrictEqual(w.session.data[KEY].tabs, {});
  assert.strictEqual(w.conversation(), null);
});

const provider = { ok: true, kind: 'agent', providerId: 'claude-code', providerLabel: 'Claude Code' };
const snapshotOf = (state, over) => Object.assign({ delegationId: 'd1', state, terminal: null }, over);

test('a task for a coding agent asks first, then shows its feed and its answer', async () => {
  const w = harness({ replies: {
    FSB_DELEGATION_PREFLIGHT: () => provider,
    FSB_DELEGATION_CONSENT: () => ({ ok: true, trusted: false, challengeId: 'ch1', providerId: 'claude-code' }),
    FSB_DELEGATION_SET_TRUST: () => ({ ok: true }),
    FSB_DELEGATION_START: () => ({ ok: true, snapshot: snapshotOf('starting') })
  } });
  const field = await w.frame('field');
  const card = await w.frame('card');
  await w.hu.openBar(TAB);
  await field.say({ type: 'send', text: 'tidy my inbox' });
  await tick();
  assert.deepStrictEqual([card.last('card').view, card.last('card').agent, w.state().running], ['consent', 'Claude Code', false]);
  assert.ok(!w.calls.some((c) => c.type === 'FSB_DELEGATION_START'));
  assert.strictEqual(w.state().open, 'ask', 'the box under the question holds the task');
  w.delegations.d1 = snapshotOf('starting');
  await card.say({ type: 'consent', allow: true, trust: true });
  assert.deepStrictEqual(w.calls.find((c) => c.type === 'FSB_DELEGATION_SET_TRUST'), { type: 'FSB_DELEGATION_SET_TRUST', challengeId: 'ch1', providerId: 'claude-code', trusted: true });
  assert.deepStrictEqual(w.calls.find((c) => c.type === 'FSB_DELEGATION_START'), { type: 'FSB_DELEGATION_START', challengeId: null, task: 'tidy my inbox' });
  await tick();
  assert.deepStrictEqual([w.state().running, w.state().steerable, card.last('card').run.state, w.hu.at(TAB).draft], [true, false, 'starting', '']);
  const call = (n, status) => ({ kind: 'tool-call', title: 'step ' + n, tool: { name: 'click', status } });
  w.delegations.d1 = snapshotOf('running', { provider: { id: 'claude-code', label: 'Claude Code' }, entries: [{ kind: 'init' }].concat(...Array.from({ length: 900 }, (_, n) => [call(n, 'running'), call(n, n === 899 ? 'failed' : 'succeeded')])) });
  const last = () => w.statuses[w.statuses.length - 1].data;
  assert.strictEqual(last().statusText, 'Starting agent');
  await w.hu.onDelegation(snapshotOf('running'));
  assert.strictEqual(last().statusText, 'Working');
  const told = w.statuses.length;
  await w.hu.onDelegation(snapshotOf('running'));
  assert.strictEqual(w.statuses.length, told, 'its steps are in the card, not on the pill');
  await tick();
  const shown = card.last('card').run;
  assert.deepStrictEqual([shown.name, shown.calls, shown.recent.length, shown.recent[5]], ['Claude Code', 901, 6, { text: 'step 899', failed: true }], 'a call and its result are one row');
  assert.ok(JSON.stringify(card.last('card')).length < 1000, 'the card gets the last steps, not the whole run');
  await w.hu.onDelegation(snapshotOf('completed', { terminal: { answer: 'All tidy.' } }));
  await tick();
  assert.deepStrictEqual(last(), { phase: 'ended', reason: 'completed' }, 'the page puts out its glow');
  assert.deepStrictEqual([card.last('card').view, card.last('card').result.text, w.state().running], ['result', 'All tidy.', false]);
  assert.deepStrictEqual(w.messages(w.hu.at(TAB).seen[0]), ['user: tidy my inbox', 'assistant: All tidy.']);
});

// The worker takes a consent only with the very text it was asked for (utils/delegation-consent.js).
test('what is sent while a coding agent starts joins the task the user allows', async () => {
  let asked = 0;
  const replies = {
    FSB_DELEGATION_PREFLIGHT: () => provider,
    FSB_DELEGATION_CONSENT: () => ({ ok: true, trusted: false, challengeId: 'ch' + (asked += 1), providerId: 'claude-code' }),
    FSB_DELEGATION_START: () => ({ ok: true, snapshot: snapshotOf('starting') })
  };
  const w = starting('FSB_DELEGATION_CONSENT', { replies });
  const card = await w.frame('card');
  const { go } = await w.begin('tidy my inbox');
  await w.hu.steer(TAB, 'only the newsletters');
  await w.hu.steer(TAB, 'then email me', true);
  await go();
  const all = 'tidy my inbox\nonly the newsletters\nthen email me';
  assert.deepStrictEqual(sentTo(w, 'FSB_DELEGATION_CONSENT').map((c) => c.task), ['tidy my inbox', all]);
  assert.deepStrictEqual([w.hu.at(TAB).card.task, w.hu.at(TAB).card.challengeId, w.hu.at(TAB).draft, w.hu.at(TAB).queue], [all, 'ch2', all, ''], 'the question is about all of it, and so is the box');
  w.delegations.d1 = snapshotOf('starting');
  await card.say({ type: 'consent', allow: true, trust: false });
  assert.deepStrictEqual(sentTo(w, 'FSB_DELEGATION_START'), [{ type: 'FSB_DELEGATION_START', challengeId: 'ch2', task: all }]);
  assert.strictEqual(w.hu.at(TAB).draft, '');
});

test('a trusted coding agent gets the message in its task; once it is asked to start, a message is for later', async () => {
  const w = starting('FSB_DELEGATION_PREFLIGHT', { replies: {
    FSB_DELEGATION_PREFLIGHT: () => provider,
    FSB_DELEGATION_CONSENT: () => ({ ok: true, trusted: true, providerId: 'claude-code' })
  } });
  let run;
  w.replies.FSB_DELEGATION_START = () => new Promise((resolve) => { run = resolve; });
  w.delegations.d1 = snapshotOf('starting');
  const { started, go } = await w.begin('tidy my inbox');
  await w.hu.steer(TAB, 'only the newsletters');
  await w.hu.steer(TAB, 'then email me', true);
  go();
  while (!run) await tick();
  assert.strictEqual(sentTo(w, 'FSB_DELEGATION_START')[0].task, 'tidy my inbox\nonly the newsletters');
  await w.hu.steer(TAB, 'and archive the rest');
  assert.strictEqual(w.statuses.pop().data.statusText, 'Queued for when this task ends');
  run({ ok: true, snapshot: snapshotOf('starting') });
  assert.strictEqual(await started, true);
  assert.deepStrictEqual([w.hu.at(TAB).queue, w.hu.at(TAB).held, sentTo(w, 'steerAutomation').length], ['then email me\nand archive the rest', '', 0]);
});

// A coding agent the user trusts: it starts without a question. `hold` keeps
// back the worker's answer to that action until go() is called.
function trusted(hold, replies) {
  const w = (hold ? starting : (_action, options) => harness(options))(hold, { replies: Object.assign({
    FSB_DELEGATION_PREFLIGHT: () => provider,
    FSB_DELEGATION_CONSENT: () => ({ ok: true, trusted: true, providerId: 'claude-code' }),
    FSB_DELEGATION_START: () => ({ ok: true, snapshot: snapshotOf('running') })
  }, replies) });
  w.delegations.d1 = snapshotOf('running');
  return w;
}

test('the box stays while a coding agent starts, and for as long as it holds unsent text', async () => {
  for (const action of ['FSB_DELEGATION_PREFLIGHT', 'FSB_DELEGATION_START']) {
    const w = trusted(action);
    const field = await w.frame('field');
    const { go } = await w.begin('tidy my inbox');
    await w.hu.openBar(TAB);
    assert.deepStrictEqual([w.shown().open, w.shown().field], ['steer', true], action);
    await field.say({ type: 'draft', text: 'then arch' });
    const posted = field.sent.filter((m) => m.type === 'draft').length;
    assert.strictEqual(await go(), true);
    assert.deepStrictEqual([w.shown().open, w.shown().field, w.shown().steerable, w.hu.at(TAB).draft], ['steer', true, false, 'then arch'], 'no key goes to the page');
    assert.strictEqual(field.sent.filter((m) => m.type === 'draft').length, posted, 'the box is not written over while the user types');
    await field.say({ type: 'send', text: 'then archive it' });
    assert.deepStrictEqual([w.state().open, w.hu.at(TAB).queue, w.statuses.pop().data.statusText], [null, 'then archive it', 'Queued for when this task ends']);
    await w.hu.openBar(TAB);
    assert.deepStrictEqual([w.shown().open, w.shown().field], ['steer', false], 'the run itself takes no messages');
  }
  const empty = trusted('FSB_DELEGATION_START');
  const { go } = await empty.begin('tidy my inbox');
  await empty.hu.openBar(TAB);
  await go();
  assert.strictEqual(empty.shown().field, false, 'an empty box goes');
});

test('a follow-up behind a coding agent that did not finish comes back, and never runs on its own', async () => {
  const tasks = (w) => sentTo(w, 'FSB_DELEGATION_START').map((c) => c.task);
  for (const state of ['stopped', 'failed', 'restart_lost']) {
    const w = trusted();
    const card = await w.frame('card');
    await w.hu.start(TAB, 'tidy my inbox');
    await w.hu.steer(TAB, 'then email me the receipt');
    await w.hu.openBar(TAB);
    w.delegations.d1 = snapshotOf(state);
    await w.hu.onDelegation(snapshotOf(state));
    await tick();
    const st = w.hu.at(TAB);
    assert.deepStrictEqual([st.queue, st.draft, st.open, w.state().field], ['', 'then email me the receipt', 'ask', true], state);
    if (state !== 'stopped') assert.deepStrictEqual([card.last('card').view, card.last('card').returned], ['agent', 'queued'], 'its card says so');
    w.delegations.d1 = snapshotOf('running');
    await w.hu.start(TAB, 'and the spam');
    await w.hu.onDelegation(snapshotOf('completed', { terminal: { answer: 'Done.' } }));
    await tick(); await tick(); await tick();
    assert.deepStrictEqual(tasks(w), ['tidy my inbox', 'and the spam'], 'the next task does not set it off');
  }
  const done = trusted();
  await done.hu.start(TAB, 'tidy my inbox');
  await done.hu.steer(TAB, 'then email me the receipt');
  await done.hu.onDelegation(snapshotOf('completed', { terminal: { answer: 'Done.' } }));
  while (tasks(done).length < 2) await tick();
  assert.deepStrictEqual(tasks(done), ['tidy my inbox', 'then email me the receipt'], 'after a finished task it runs');
});

test('the bar closes when a coding agent fails, unless it holds text', async () => {
  for (const [draft, open] of [['', null], ['half a thou', 'ask']]) {
    const w = trusted();
    await w.hu.start(TAB, 'tidy my inbox');
    await w.hu.openBar(TAB);
    w.hu.at(TAB).draft = draft;
    await w.hu.onDelegation(snapshotOf('failed'));
    assert.deepStrictEqual([w.state().open, w.state().running, w.state().card, w.hu.at(TAB).draft], [open, false, true, draft]);
  }
});

// Found in review: until the log was written, the tab still counted as starting.
test('a coding agent\'s run is known before its task is logged', async () => {
  const held = () => {
    const w = trusted(null, { FSB_DELEGATION_STOP: () => ({ ok: true, snapshot: snapshotOf('stopped') }) });
    const { set } = w.local;
    let go;
    const gate = new Promise((resolve) => { go = resolve; });
    w.local.set = async (values) => { await gate; return set(values); };
    return Object.assign(w, { go });
  };
  const w = held();
  const begun = w.hu.start(TAB, 'tidy my inbox');
  while (!w.hu.at(TAB).run && !w.calls.some((c) => c.type === 'FSB_DELEGATION_START')) await tick();
  await tick(); await tick();
  await w.hu.stop(TAB);
  const stopped = [sentTo(w, 'FSB_DELEGATION_STOP').map((c) => c.delegationId), w.state().running];
  w.go();   // before the assertion: a log held for good would hang the tests after this one
  await begun;
  assert.deepStrictEqual(stopped, [['d1'], false], 'a stop reaches the agent');
  assert.strictEqual(w.state().running, false, 'and it stays stopped');

  const quick = held();
  const started = quick.hu.start(TAB, 'tidy my inbox');
  while (!quick.calls.some((c) => c.type === 'FSB_DELEGATION_START')) await tick();
  await tick(); await tick();
  const ended = quick.hu.onDelegation(snapshotOf('completed', { terminal: { answer: 'All tidy.' } }));
  await tick();
  quick.go();
  await Promise.all([started, ended]);
  await quick.hu.idle();
  assert.deepStrictEqual([quick.state().running, quick.state().result.tone], [false, 'done'], 'an end that comes at once is not missed');
  assert.deepStrictEqual(quick.messages(quick.hu.at(TAB).seen[0]), ['user: tidy my inbox', 'assistant: All tidy.'], 'in the order they came');
});

test('a follow-up comes back when its run is gone without a word', async () => {
  const back = (w) => [w.hu.at(TAB).queue, w.hu.at(TAB).draft, w.state().running];
  const lost = harness();
  await lost.hu.ready();   // only then does it know which sessions are left
  await lost.hu.start(TAB, 'find the price');
  await lost.hu.steer(TAB, 'then email me', true);
  lost.live.clear();   // the worker no longer knows the session
  await lost.hu.openBar(TAB);
  assert.deepStrictEqual([...back(lost), lost.state().open], ['', 'then email me', false, 'ask']);
  const gone = trusted();
  await gone.hu.ready();
  await gone.hu.start(TAB, 'tidy my inbox');
  await gone.hu.steer(TAB, 'then email me');
  delete gone.delegations.d1;
  await gone.hu.openBar(TAB);
  assert.deepStrictEqual([...back(gone), gone.state().open], ['', 'then email me', false, 'ask'], 'a coding agent');
  const over = harness({ replies: { stopAutomation: () => ({ success: false, alreadyEnded: true }) } });
  await over.hu.start(TAB, 'find the price');
  await over.hu.steer(TAB, 'then email me', true);
  over.live.get('session_1').over = true;
  assert.strictEqual(await over.hu.stop(TAB), true);
  assert.deepStrictEqual(back(over), ['', 'then email me', false], 'a stop that came too late');
});

test('the list says how a coding agent\'s run ended', async () => {
  for (const [state, tone] of [['completed', 'done'], ['stopped', 'stopped'], ['failed', 'failed'], ['restart_lost', 'failed']]) {
    const w = harness({ replies: {
      FSB_DELEGATION_PREFLIGHT: () => provider,
      FSB_DELEGATION_CONSENT: () => ({ ok: true, trusted: true, providerId: 'claude-code' }),
      FSB_DELEGATION_START: () => ({ ok: true, snapshot: snapshotOf('running') })
    } });
    w.delegations.d1 = snapshotOf('running');
    const tones = async () => { await w.hu.idle(); return (await w.rows()).map((r) => [r.title, r.tone]); };
    await w.hu.start(TAB, 'tidy my inbox');
    assert.deepStrictEqual(await tones(), [['tidy my inbox', null]], 'while it works');
    await w.hu.onDelegation(snapshotOf(state));
    assert.deepStrictEqual(await tones(), [['tidy my inbox', tone]], state);
    await w.hu.start(TAB, 'and the spam');
    assert.deepStrictEqual(await tones(), [['and the spam', null]], 'the next task in it starts afresh');
  }
});

test('the answer of a coding agent says what the run used', async () => {
  const w = harness();
  const used = async (over) => {
    w.hu.at(TAB).run = { kind: 'agent', delegationId: 'd1', task: 'tidy', startedAt: w.clock, conversationId: 'c1' };
    await w.hu.onDelegation(snapshotOf('completed', Object.assign({ terminal: { answer: 'x' } }, over)));
    return w.hu.at(TAB).result.usage;
  };
  assert.strictEqual(await used({}), null);
  assert.deepStrictEqual(await used({ summary: { totalTokens: 1200, billingKind: 'subscription', usd: null } }), { tokens: 1200, billing: 'included', usd: null });
  assert.deepStrictEqual(await used({ summary: { totalTokens: null, billingKind: 'api', usd: 0.12 } }), { tokens: null, billing: 'usd', usd: 0.12 });
  assert.deepStrictEqual(await used({ acceptedIdentity: { authState: 'oauth' }, summary: { totalTokens: 9, billingKind: 'subscription', usd: null } }), { tokens: 9, billing: 'grok', usd: null });
  assert.deepStrictEqual(await used({ summary: { totalTokens: 9, billingKind: 'unknown', usd: null } }), { tokens: 9, billing: null, usd: null });
});

test('a coding agent that cannot be confirmed stopped keeps its Stop', async () => {
  const w = harness({ replies: { FSB_DELEGATION_STOP: () => ({ ok: false, code: 'tree_unsettled', snapshot: snapshotOf('stopping') }) } });
  w.hu.at(TAB).run = { kind: 'agent', delegationId: 'd1', task: 'tidy', startedAt: w.clock, conversationId: 'c1' };
  assert.strictEqual((await w.hu.onPage({ action: 'headsUp', do: 'stop' }, pageSender())).ok, false);
  assert.strictEqual(w.state().running, true);
  assert.strictEqual(w.statuses[w.statuses.length - 1].data.statusText, 'Stop is not confirmed. Press Stop again.');
  w.replies.FSB_DELEGATION_STOP = () => ({ ok: true, snapshot: snapshotOf('stopped') });
  assert.strictEqual((await w.hu.onPage({ action: 'headsUp', do: 'stop' }, pageSender())).ok, true);
  assert.strictEqual(w.state().running, false);
});

test('refusing a coding agent keeps the text; a missing one explains the setup', async () => {
  const w = harness({ replies: {
    FSB_DELEGATION_PREFLIGHT: () => provider,
    FSB_DELEGATION_CONSENT: () => ({ ok: true, trusted: false, challengeId: 'ch1', providerId: 'claude-code' })
  } });
  const card = await w.frame('card');
  await w.hu.start(TAB, 'tidy my inbox');
  await card.say({ type: 'consent', allow: false });
  assert.deepStrictEqual([w.hu.at(TAB).draft, w.state().open, w.state().card], ['tidy my inbox', 'ask', false]);
  w.replies.FSB_DELEGATION_PREFLIGHT = () => ({ ok: false, code: 'agent_unpaired', providerLabel: 'Codex' });
  w.hu.at(TAB).draft = '';
  await w.hu.start(TAB, 'tidy my inbox');
  await tick();
  assert.deepStrictEqual([card.last('card').view, card.last('card').code, card.last('card').agent, w.hu.at(TAB).draft], ['setup', 'agent_unpaired', 'Codex', 'tidy my inbox']);
});

const recording = () => ({
  success: true, manifestHash: 'hash1', tabs: [{}], counts: { executable: 3 }, totalSourceSteps: 3, pendingDecision: null,
  steps: [
    { id: 's1', tool: 'read_page', arguments: { note: 'private words' }, replay: { availability: 'ready' } },
    { id: 's2', tool: 'click', replay: { availability: 'approval-once' } },
    { id: 's3', tool: 'submit', replay: { availability: 'approval-per-step' } }
  ]
});

test('a recording is replayed only after the user approves its steps', async () => {
  const w = harness({ replies: { prepareSessionReplay: recording, replaySession: () => ({ success: true, sessionId: 'r1', tabId: 9 }) } });
  const card = await w.frame('card');
  await card.say({ type: 'replay', id: 'session_9' });
  await tick();
  const shown = card.last('card');
  assert.deepStrictEqual([shown.view, shown.preview.writes, shown.preview.high, shown.preview.tabs], ['replay', 1, 1, 1]);
  assert.ok(!JSON.stringify(shown).includes('private words'), 'the card gets a label, not the arguments');
  assert.ok(!w.calls.some((c) => c.action === 'replaySession'));
  await card.say({ type: 'replay-go' });
  const go = w.calls.find((c) => c.action === 'replaySession');
  assert.deepStrictEqual([go.sessionId, go.manifestHash, go.approvedScopes], ['session_9', 'hash1', ['write', 'step:s3']]);
  assert.strictEqual(w.state().card, false);
});

test('a replay that does not start says why, and can be tried again', async () => {
  const w = harness({ replies: { prepareSessionReplay: recording, replaySession: () => ({ success: false, error: 'No tab' }) } });
  const card = await w.frame('card');
  await card.say({ type: 'replay', id: 'session_9' });
  await card.say({ type: 'replay-go' });
  await tick();
  assert.deepStrictEqual([card.last('card').failed, card.last('card').working], ['No tab', false]);
  await card.say({ type: 'replay-cancel' });
  assert.strictEqual(w.hu.at(TAB).card.view, 'conversation');
});

test('an MCP client\'s replay waits for the user on the page', async () => {
  const approval = { requestId: 'q1', sessionId: 'session_9', manifestHash: 'hash1', preview: recording() };
  const w = harness({ replies: { approveMcpReplay: () => ({ success: true }), cancelMcpReplay: () => ({ success: true }), getPendingMcpReplayApprovals: () => ({ success: true, approvals: [approval] }) } });
  w.canDeliver = false;
  assert.strictEqual(await w.hu.offerReplay(TAB, approval), false);
  assert.strictEqual(w.state().card, false, 'a page that cannot show it keeps nothing');
  w.canDeliver = true;
  await w.hu.openBar(TAB);
  await tick();
  await tick();
  assert.strictEqual(w.hu.at(TAB).card.requestId, 'q1', 'it comes up with the next bar');
  await w.hu.closeBar(TAB);
  assert.deepStrictEqual([w.state().card, w.state().waits], [true, true], 'and stays when the bar closes: someone waits for the answer');
  const card = await w.frame('card');
  await card.say({ type: 'replay-go' });
  assert.deepStrictEqual(w.calls.filter((c) => c.action === 'approveMcpReplay').map((c) => [c.requestId, c.manifestHash]), [['q1', 'hash1']]);
  await w.hu.offerReplay(TAB, approval);
  await card.say({ type: 'close' });
  assert.strictEqual(w.calls.filter((c) => c.action === 'cancelMcpReplay').length, 1, 'closing the card is a no');
});

test('a card with only the bar behind it hides with the bar and comes back with it', async () => {
  const w = harness({ replies: {
    FSB_DELEGATION_PREFLIGHT: () => provider,
    FSB_DELEGATION_CONSENT: () => ({ ok: true, trusted: false, challengeId: 'ch1', providerId: 'claude-code' })
  } });
  const card = await w.frame('card');
  await w.hu.start(TAB, 'tidy my inbox');
  assert.deepStrictEqual([w.state().card, w.state().waits], [true, false]);
  await w.hu.closeBar(TAB);
  assert.deepStrictEqual([w.state().card, w.state().open], [false, null]);
  const pushes = w.pushes.length;
  await w.hu.restore(TAB, { inject: true });
  assert.strictEqual(w.pushes.length, pushes, 'a new page gets no scripts for a card nobody sees');
  await w.hu.openBar(TAB);
  assert.deepStrictEqual([w.state().card, w.hu.at(TAB).card.view, w.hu.at(TAB).draft], [true, 'consent', 'tidy my inbox']);
  await card.say({ type: 'open', id: 'c1', kind: 'conversation' });
  await w.hu.closeBar(TAB);
  assert.strictEqual(w.state().card, false);
  assert.strictEqual(await w.hu.offerReplay(TAB, { requestId: 'q1', sessionId: 's', manifestHash: 'h', preview: recording() }), true, 'a hidden card is not in the way of a request');
});

test('a replay that may have written already asks before it goes on', async () => {
  const w = harness({ replies: { replayStepDecision: () => ({ success: true }) } });
  const card = await w.frame('card');
  await w.hu.onReplayDecision({ sessionId: 'r1', tabId: TAB, stepNumber: 2, tool: 'click', error: 'unclear' });
  await tick();
  assert.deepStrictEqual([card.last('card').view, card.last('card').label], ['replay-decision', 'replay click']);
  await card.say({ type: 'close' });
  assert.strictEqual(w.state().card, true, 'it cannot be put aside');
  await card.say({ type: 'replay-decide', decision: 'skip' });
  assert.deepStrictEqual(w.calls.filter((c) => c.action === 'replayStepDecision').map((c) => [c.sessionId, c.decision]), [['r1', 'skip']]);
  assert.strictEqual(w.state().card, false);
  await w.hu.onReplayDecision({ sessionId: 'r1', tabId: TAB, stepNumber: 3, tool: 'click', error: 'unclear' });
  await w.hu.onLifecycle({ action: 'automationComplete', sessionId: 'r1', tabId: TAB });
  assert.strictEqual(w.state().card, false, 'a replay that ended asks nothing');
});

// A voice session that only keeps notes (utils/voice-session.js has its own suite).
function fakeVoice(state = 'idle') {
  const v = { state, calls: [] };
  return Object.assign(v, {
    ready: async () => {},
    mic: () => (v.state ? { state: v.state, hearing: false } : null),
    press: async (tabId) => { v.calls.push(['press', tabId]); },
    accept: async (tabId, engine) => { v.calls.push(['accept', tabId, engine]); },
    edited: (tabId, text) => { v.calls.push(['edited', tabId, text]); },
    closed: (tabId) => { v.calls.push(['closed', tabId]); },
    stopped: (tabId) => { v.calls.push(['stopped', tabId]); },
    moved: (from, to) => { v.calls.push(['moved', from, to]); },
    live: () => v.live_ || null,
    unlocked: () => v.unlocked_ === true,
    opens: () => v.opens_ === true,
    everyone: async (tabId) => { v.calls.push(['everyone', tabId]); }
  });
}

test('the text box has a mic, except while an agent holds the tab or voice input is off', async () => {
  const voice = fakeVoice();
  const w = harness({ deps: { voice: () => voice } });
  const field = await w.frame('field');
  await w.hu.openBar(TAB);
  assert.deepStrictEqual([field.last('state').mic, field.last('state').hint], [{ state: 'idle', hearing: false }, 'ask']);
  await field.say({ type: 'mic' });
  assert.deepStrictEqual(voice.calls.filter((c) => c[0] === 'press'), [['press', TAB]]);
  voice.state = 'on';
  await w.hu.push(TAB);
  assert.strictEqual(field.last('state').hint, 'listening');
  assert.ok(!('mic' in w.shown()) && !('hearing' in w.shown()), 'the page is not told');
  w.owner = { agentId: 'agent_1', label: 'Claude Code' };
  await w.hu.openBar(TAB);
  assert.strictEqual(field.last('state').mic, null);
  voice.calls.length = 0;
  await field.say({ type: 'mic' });
  assert.deepStrictEqual(voice.calls, []);
  voice.state = null;
  w.owner = null;
  await w.hu.openBar(TAB);
  assert.strictEqual(field.last('state').mic, null);
});

test('a press of the mic takes away what the last one came to', async () => {
  const voice = fakeVoice();
  const w = harness({ deps: { voice: () => voice } });
  const field = await w.frame('field');
  const card = await w.frame('card');
  await w.hu.openBar(TAB);
  await w.hu.voiceCard(TAB, { why: 'no_voice' });
  assert.strictEqual(card.last('card').why, 'no_voice');
  await field.say({ type: 'mic' });
  assert.strictEqual(w.hu.at(TAB).card, null);
  voice.press = (tabId) => w.hu.voiceCard(tabId, { why: 'no_engine_me' });
  await field.say({ type: 'mic' });
  assert.strictEqual(w.hu.at(TAB).card.why, 'no_engine_me', 'and this one says what is wrong now');
  w.hu.at(TAB).card = { view: 'list' };
  voice.press = async () => {};
  await field.say({ type: 'mic' });
  assert.deepStrictEqual(w.hu.at(TAB).card, { view: 'list' }, 'another card stays');
});

test('typing, sending and closing reach the voice session', async () => {
  const voice = fakeVoice();
  const w = harness({ deps: { voice: () => voice } });
  const field = await w.frame('field');
  await w.hu.openBar(TAB);
  await field.say({ type: 'draft', text: 'find the' });
  await field.say({ type: 'send', text: 'find the price' });
  assert.deepStrictEqual(voice.calls.slice(0, 2), [['edited', TAB, 'find the'], ['closed', TAB]]);
  voice.calls.length = 0;
  await w.hu.openBar(TAB);
  assert.deepStrictEqual(voice.calls, [], 'an open box keeps it');
  await w.hu.closeBar(TAB);
  assert.deepStrictEqual(voice.calls, [['closed', TAB]]);
});

test('the way to the system\'s microphone settings opens only from the card that offers it', async () => {
  const voice = fakeVoice();
  let opened = 0;
  const w = harness({ deps: { voice: () => voice, micSettings: async () => { opened += 1; return true; } } });
  const card = await w.frame('card');
  await w.hu.openBar(TAB);
  await card.say({ type: 'mic-settings' });
  assert.strictEqual(opened, 0, 'no card, no way');
  for (const why of ['first', 'mic_lost', 'mac_mic_failed', 'no_engine']) {
    await w.hu.voiceCard(TAB, { why, engine: 'openrouter' });
    await card.say({ type: 'mic-settings' });
    assert.strictEqual(opened, 0, why);
  }
  await w.hu.voiceCard(TAB, { why: 'mac_mic_off' });
  await card.say({ type: 'mic-settings' });
  assert.deepStrictEqual([opened, w.hu.at(TAB).card.why], [1, 'mac_mic_off'], 'the card stays: the user comes back to it');
  // A browser whose microphone is its own has no such way (Chrome).
  const chrome = harness({ deps: { voice: () => voice } });
  const other = await chrome.frame('card');
  await chrome.hu.openBar(TAB);
  await chrome.hu.voiceCard(TAB, { why: 'mac_mic_off' });
  await other.say({ type: 'mic-settings' });
  assert.strictEqual(chrome.hu.at(TAB).card.why, 'mac_mic_off', 'nothing happens, and nothing breaks');
});

test('a card of voice input stands in front of the answer and gives it back', async () => {
  const voice = fakeVoice();
  const w = harness({ deps: { voice: () => voice } });
  const card = await w.frame('card');
  await w.hu.start(TAB, 'find the price');
  await w.end();
  await w.hu.openBar(TAB);
  await w.hu.voiceCard(TAB, { why: 'first', engine: 'fsb' });
  await tick();
  assert.deepStrictEqual([card.last('card').view, card.last('card').why, card.last('card').engine], ['voice', 'first', 'fsb']);
  await card.say({ type: 'voice-go' });
  assert.deepStrictEqual([voice.calls.filter((c) => c[0] === 'accept'), w.hu.at(TAB).card], [[['accept', TAB, 'fsb']], { view: 'result' }]);
  await card.say({ type: 'voice-go' });
  assert.strictEqual(voice.calls.filter((c) => c[0] === 'accept').length, 1, 'only that card starts it');
  await w.hu.voiceCard(TAB, { why: 'no_mic' });
  await card.say({ type: 'close' });
  assert.deepStrictEqual([w.hu.at(TAB).card, !!w.hu.at(TAB).result], [{ view: 'result' }, true], 'the thread goes on');
  await w.hu.closeBar(TAB);
  await w.hu.voiceCard(TAB, { why: 'mic_lost' });
  assert.deepStrictEqual(w.hu.at(TAB).card, { view: 'result' }, 'no card without the box');
});

// ---- voice mode ----------------------------------------------------------------------------

test('a spoken task has its own engine, so the provider of the bar is not asked about', async () => {
  const w = harness();
  w.missingKey = 'xAI';
  w.replies.FSB_DELEGATION_PREFLIGHT = () => ({ ok: true, kind: 'agent' });
  assert.strictEqual(await w.hu.start(TAB, 'Open the news.', { open: false }), true);
  const start = w.calls.find((c) => c.action === 'startAutomation');
  assert.deepStrictEqual([start.voice, w.calls.some((c) => c.type === 'FSB_DELEGATION_PREFLIGHT')], [{ open: false }, false]);
  await w.hu.idle();
  assert.deepStrictEqual(w.messages(w.conversation()), ['user: Open the news.']);
  await w.end({ action: 'automationError', error: 'No credit.', outcome: 'error' });
  const card = await w.frame('card');
  w.calls.length = 0;
  await card.say({ type: 'retry' });
  assert.deepStrictEqual(w.calls.find((c) => c.action === 'startAutomation').voice, { open: false }, 'and Try again keeps it');
});

test('a task on the first words of a sentence takes its name from the whole of it', async () => {
  const w = harness();
  await w.hu.start(TAB, 'open the', { open: true });
  assert.deepStrictEqual([w.calls.find((c) => c.action === 'startAutomation').voice, w.shown().running, w.shown().open], [{ open: true }, true, null]);
  await w.hu.idle();
  assert.deepStrictEqual(w.messages(w.conversation()), [], 'half a sentence is no message');
  w.replies.heardAutomation = () => ({ success: true });
  assert.strictEqual(await w.hu.heard(TAB, { more: 'news' }), true);
  assert.strictEqual(await w.hu.heard(TAB, { final: 'Open the news.' }), true);
  assert.deepStrictEqual(w.calls.filter((c) => c.action === 'heardAutomation').map((c) => [c.sessionId, c.more, c.final]),
    [['session_1', 'news', undefined], ['session_1', undefined, 'Open the news.']]);
  assert.deepStrictEqual([w.messages(w.conversation()), w.hu.at(TAB).run.task, w.hu.at(TAB).run.open], [['user: Open the news.'], 'Open the news.', false]);
  assert.strictEqual(await w.hu.heard(TAB, { more: 'x' }), false, 'a whole sentence takes no more');
  await w.end();
  assert.deepStrictEqual(w.hu.at(TAB).result.task, 'Open the news.');
});

test('a task whose sentence never ended still has its words in the conversation', async () => {
  const w = harness();
  await w.hu.start(TAB, 'open the news', { open: true });
  await w.end({ result: 'Opened.' });
  await w.hu.idle();
  assert.deepStrictEqual(w.messages(w.conversation()), ['user: open the news', 'assistant: Opened.']);
});

test('a task on words not meant for FSB gives back the answer that stood there, and leaves no word', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find the price');
  await w.end();
  await w.hu.idle();
  const before = structuredClone(w.hu.at(TAB));
  const said = w.messages(w.conversation());
  w.live.clear();
  await w.hu.start(TAB, 'so I told', { open: true });
  assert.strictEqual(w.shown().result, null);
  const answered = { last: 'find the price', end: 'It costs 12 euros.', asked: false };
  assert.deepStrictEqual(w.hu.work(TAB), { running: true, task: 'so I told', ...answered });
  w.replies.stopAutomation = (r) => { assert.strictEqual(r.quiet, true); return { success: true }; };
  await w.hu.drop(TAB);
  await w.end({ outcome: 'stopped', stopped: true, reason: 'user_stopped', quiet: true, result: 'Automation stopped by user' });
  await w.hu.idle();
  assert.deepStrictEqual([w.hu.at(TAB).result, w.hu.at(TAB).card, w.hu.at(TAB).run, w.hu.at(TAB).open, w.hu.at(TAB).draft], [before.result, { view: 'result' }, null, null, '']);
  assert.deepStrictEqual(w.messages(w.conversation()), said);
  assert.deepStrictEqual(w.hu.work(TAB), { running: false, task: '', ...answered });
  await w.hu.drop(TAB);
  assert.strictEqual(w.calls.filter((c) => c.action === 'stopAutomation').length, 1, 'only an open one can be dropped');
});

// Found in review: such a task may look at another tab first. The answer that
// stood in the first tab was put up in the second one, over its own.
test('a task on words not meant for FSB puts back every tab it has been in', async () => {
  const QUIET = { outcome: 'stopped', stopped: true, reason: 'user_stopped', quiet: true, result: 'Automation stopped by user' };
  const answered = async (w, tabId, task, result) => {
    await w.hu.start(tabId, task);
    await w.end({ tabId, result });
    await w.hu.idle();
    w.live.clear();
  };
  const stands = (w, tabId) => { const { result, card, seen, run, open } = w.hu.at(tabId); return structuredClone({ result, card, seen, run, open, conversation: w.conversation(tabId) }); };
  const two = async () => {
    const w = harness();
    await answered(w, TAB, 'find the price', 'It costs 12 euros.');
    await answered(w, 9, 'find the size', 'It is a large one.');
    return Object.assign(w, { first: stands(w, TAB), second: stands(w, 9) });
  };

  const w = await two();
  assert.notStrictEqual(w.first.conversation, w.second.conversation);
  await w.hu.start(TAB, 'so I told', { open: true });
  w.hu.follow(9, 'session_1');
  assert.strictEqual(w.hu.work(9).end, 'It costs 12 euros.', 'it began beside the first answer');
  w.hu.follow(11, 'session_1');   // a tab with nothing in it
  w.hu.follow(9, 'session_1');    // and back
  await w.hu.idle();
  assert.deepStrictEqual([w.conversation(9), w.conversation(11)], [w.first.conversation, w.first.conversation]);
  w.pushes.length = 0;
  await w.end({ tabId: 9, ...QUIET });
  await w.hu.idle();
  assert.deepStrictEqual([stands(w, TAB), stands(w, 9)], [w.first, w.second], 'each has its own answer and conversation');
  assert.deepStrictEqual(stands(w, 11), { result: null, card: null, seen: [], run: null, open: null, conversation: null });
  assert.deepStrictEqual([TAB, 9, 11].map((id) => w.pushes.filter((p) => p.tabId === id).pop().message.state.card), [true, true, false], 'and its page is told');
  assert.strictEqual(w.hu.work(9).end, 'It is a large one.');

  // At once, before the move has been written down.
  const quick = await two();
  await quick.hu.start(TAB, 'so I told', { open: true });
  quick.hu.follow(9, 'session_1');
  await quick.end({ tabId: 9, ...QUIET });
  await quick.hu.idle();
  assert.deepStrictEqual([stands(quick, TAB), stands(quick, 9)], [quick.first, quick.second]);

  // The worker was restarted in between.
  const later = await two();
  await later.hu.start(TAB, 'so I told', { open: true });
  later.hu.follow(9, 'session_1');
  await later.hu.idle();
  later.hu = later.build();
  await later.end({ tabId: 9, ...QUIET });
  await later.hu.idle();
  assert.deepStrictEqual([stands(later, TAB), stands(later, 9)], [later.first, later.second]);

  // The first tab has gone, or has something of its own by now.
  const gone = await two();
  await gone.hu.start(TAB, 'so I told', { open: true });
  gone.hu.follow(9, 'session_1');
  await gone.hu.onTabRemoved(TAB);
  await gone.end({ tabId: 9, ...QUIET });
  await gone.hu.idle();
  assert.deepStrictEqual([stands(gone, 9), Object.keys(gone.session.data[KEY].tabs)], [gone.second, ['9']]);
  const busy = await two();
  await busy.hu.start(TAB, 'so I told', { open: true });
  busy.hu.follow(9, 'session_1');
  busy.hu.at(TAB).card = { view: 'conversation', id: 'c9' };
  await busy.end({ tabId: 9, ...QUIET });
  await busy.hu.idle();
  assert.deepStrictEqual([busy.hu.at(TAB).card.view, busy.hu.at(TAB).result, stands(busy, 9)], ['conversation', null, busy.second]);

  // What the user typed is where they are. A whole sentence is a task, and nothing comes back after it.
  const typed = await two();
  await typed.hu.start(TAB, 'so I told', { open: true });
  typed.hu.follow(9, 'session_1');
  await typed.end({ tabId: 9, ...QUIET, unread: ['in size 40'] });
  assert.deepStrictEqual([typed.hu.at(9).draft, typed.hu.at(9).open, typed.hu.at(9).result.text, typed.hu.at(TAB).draft], ['in size 40', 'ask', 'It is a large one.', '']);
  const meant = await two();
  meant.replies.heardAutomation = () => ({ success: true });
  await meant.hu.start(TAB, 'open the', { open: true });
  meant.hu.follow(9, 'session_1');
  await meant.hu.heard(9, { final: 'Open the news.' });
  await meant.end({ tabId: 9, result: 'The news is open.' });
  await meant.hu.idle();
  assert.deepStrictEqual([meant.hu.at(TAB).result, meant.hu.at(9).result.text, meant.conversation(9)], [null, 'The news is open.', meant.first.conversation]);
});

test('what was typed for such a task comes back', async () => {
  const w = harness();
  await w.hu.start(TAB, 'so I told', { open: true });
  await w.hu.steer(TAB, 'use the red one', true);
  await w.end({ stopped: true, reason: 'user_stopped', quiet: true, unread: ['in size 40'] });
  assert.deepStrictEqual([w.hu.at(TAB).draft, w.hu.at(TAB).returned, w.shown().open], ['in size 40\nuse the red one', 'unread', 'ask']);
});

test('an early start that fails says nothing: the whole sentence tries again, and says why', async () => {
  const w = harness({ replies: { startAutomation: () => ({ success: false, error: 'This page cannot be used.' }) } });
  assert.strictEqual(await w.hu.start(TAB, 'open the', { open: true }), false);
  assert.deepStrictEqual([w.hu.at(TAB).card, w.hu.at(TAB).draft, w.shown().running], [null, '', false]);
  assert.strictEqual(await w.hu.say(TAB, 'Open the news.'), false);
  assert.deepStrictEqual([w.hu.at(TAB).card.view, w.hu.at(TAB).card.spoken, w.hu.at(TAB).draft, w.shown().open], ['error', true, 'Open the news.', 'ask']);
  const held = harness();
  held.owner = { agentId: 'agent_1', label: 'Claude Code' };
  assert.strictEqual(await held.hu.start(TAB, 'open the', { open: true }), false);
  assert.strictEqual(held.pushes.length, 0, 'nor while an agent holds the tab');
  await held.hu.say(TAB, 'Open the news.');
  assert.deepStrictEqual([held.hu.at(TAB).card.view, held.hu.at(TAB).draft], ['locked', 'Open the news.']);
});

test('a spoken sentence reaches the task that works, and leaves the box alone', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find a kettle');
  await w.hu.openBar(TAB);
  w.hu.setDraft(TAB, 'half a th');
  await w.hu.say(TAB, 'Only red ones.', { note: 'Only red ones' });
  assert.deepStrictEqual(w.calls.filter((c) => c.action === 'steerAutomation').map((c) => c.text), ['Only red ones.']);
  assert.deepStrictEqual([w.statuses[w.statuses.length - 1].data.statusText, w.hu.at(TAB).open, w.hu.at(TAB).draft], ['Got it. Only red ones', 'steer', 'half a th']);
  await w.hu.say(TAB, 'Under fifty euros.');
  assert.strictEqual(w.statuses[w.statuses.length - 1].data.statusText, 'Got it', 'without a note it says what it always does');
  await w.hu.say(TAB, 'Then open the news.', { later: true });
  assert.deepStrictEqual([w.hu.at(TAB).queue, w.statuses[w.statuses.length - 1].data.statusText], ['Then open the news.', 'Queued for when this task ends']);
  w.hu.setDraft(TAB, '');
  w.calls.length = 0;
  await w.end();
  await tick();
  assert.deepStrictEqual(w.calls.find((c) => c.action === 'startAutomation').voice, { open: false }, 'it runs as a spoken task');
});

test('a spoken task that starts while the user writes leaves the box to them', async () => {
  const writing = async (over) => {
    const w = harness(over);
    const field = await w.frame('field');
    await w.hu.openBar(TAB);
    await field.say({ type: 'draft', text: 'Dear Ann, about the inv' });
    return Object.assign(w, { field, box: () => [w.shown().open, w.shown().field, w.hu.at(TAB).draft] });
  };
  const w = await writing();
  await w.hu.start(TAB, 'so I told', { open: true });
  assert.deepStrictEqual([w.shown().running, ...w.box()], [true, 'steer', true, 'Dear Ann, about the inv'], 'the next keys would go to the page');
  assert.ok(w.pushes.every(({ message }) => !message.state || message.state.open), 'and it never closed in between');
  await w.field.say({ type: 'key' });
  assert.ok(await w.hu.hold({ tabId: TAB, keyboard: false, stopped: () => false }) >= 600, 'the run waits for their keys');
  await w.hu.drop(TAB);
  await w.end({ outcome: 'stopped', stopped: true, reason: 'user_stopped', quiet: true });
  assert.deepStrictEqual([w.shown().running, ...w.box()], [false, 'ask', true, 'Dear Ann, about the inv'], 'the words were not for FSB: all is as it was');

  const emptied = await writing();
  await emptied.hu.start(TAB, 'so I told', { open: true });
  await emptied.field.say({ type: 'draft', text: '' });
  await emptied.end({ outcome: 'stopped', stopped: true, reason: 'user_stopped', quiet: true });
  assert.deepStrictEqual(emptied.box(), ['ask', true, ''], 'also when they have just emptied it');
  const shut = await writing();
  await shut.hu.start(TAB, 'so I told', { open: true });
  await shut.hu.closeBar(TAB);
  await shut.end({ outcome: 'stopped', stopped: true, reason: 'user_stopped', quiet: true });
  assert.deepStrictEqual([shut.hu.at(TAB).open, shut.hu.at(TAB).draft], [null, 'Dear Ann, about the inv'], 'one they closed meanwhile stays closed');

  const refused = await writing({ replies: { startAutomation: () => ({ success: false, error: 'This page cannot be used.' }) } });
  assert.strictEqual(await refused.hu.start(TAB, 'open the', { open: true }), false);
  assert.deepStrictEqual([refused.hu.at(TAB).card, ...refused.box()], [null, 'ask', true, 'Dear Ann, about the inv']);

  const whole = await writing();
  await whole.hu.say(TAB, 'Open the news.');
  assert.deepStrictEqual(whole.box(), ['steer', true, 'Dear Ann, about the inv']);
  await whole.end();
  assert.deepStrictEqual([whole.hu.at(TAB).card, ...whole.box()], [{ view: 'result' }, 'ask', true, 'Dear Ann, about the inv'], 'the answer comes above it');

  const empty = harness();
  await empty.hu.openBar(TAB);
  await empty.hu.start(TAB, 'open the', { open: true });
  assert.strictEqual(empty.shown().open, null, 'an empty box makes room for the pill');
});

// Found in review: a stop took the box away under the user's hands, and the next keys went to the page.
test('a stop leaves a box with unsent text, and closes an empty one', async () => {
  const TEXT = 'Dear Ann, about the inv';
  const stopped = { outcome: 'stopped', stopped: true, reason: 'user_stopped', result: undefined };
  const box = (w) => [w.shown().running, w.shown().open, w.shown().field, w.hu.at(TAB).draft];
  const stopsAs = (w, reply) => { w.replies.stopAutomation = async () => { w.live.clear(); if (reply.success) await w.end(stopped); return reply; }; };
  const writes = async (w, text = TEXT) => {
    const field = await w.frame('field');
    await w.hu.openBar(TAB);
    await field.say({ type: 'draft', text });
    return field;
  };

  for (const spoken of [undefined, { open: false }, { open: true }]) {
    const w = harness();
    stopsAs(w, { success: true });
    await w.hu.start(TAB, 'find the price', spoken);
    const field = await writes(w);
    await field.say({ type: 'key' });
    w.pushes.length = 0;
    assert.strictEqual(await w.hu.stop(TAB), true);
    assert.deepStrictEqual([...box(w), w.shown().result.tone], [false, 'ask', true, TEXT, 'stopped'], JSON.stringify(spoken));
    assert.ok(w.pushes.every(({ message }) => !message.state || message.state.open), 'and it never closed in between');
    assert.strictEqual(await w.hu.hold({ tabId: TAB, keyboard: true, stopped: () => false }), 0, 'nothing waits for its keys any more');
  }

  const empty = harness();
  stopsAs(empty, { success: true });
  await empty.hu.start(TAB, 'find the price');
  await writes(empty, ' ');
  await empty.hu.stop(TAB);
  assert.deepStrictEqual([empty.shown().open, empty.shown().result.tone], [null, 'stopped']);

  // Written before the task, which speech then started.
  const early = starting('startAutomation');
  await writes(early);
  const begun = early.hu.start(TAB, 'open the', { open: true });
  while (!sentTo(early, 'startAutomation').length) await tick();
  await early.hu.stop(TAB);
  assert.deepStrictEqual(box(early), [false, 'ask', true, TEXT], 'while the task starts');
  void begun;

  // The task's own text goes back to a box that was open but empty: that one closes, as before.
  const own = starting('startAutomation');
  const { started, go } = await own.begin('find the price');
  await own.hu.openBar(TAB);
  await own.hu.stop(TAB);
  assert.deepStrictEqual([own.shown().open, own.hu.at(TAB).draft], [null, 'find the price']);
  go();
  await started;

  // Its run had ended already, or was never known here.
  const late = harness();
  stopsAs(late, { success: false, alreadyEnded: true });
  await late.hu.start(TAB, 'find the price');
  await writes(late);
  assert.strictEqual(await late.hu.stop(TAB), true);
  assert.deepStrictEqual(box(late), [false, 'ask', true, TEXT], 'a stop that came too late');
  const other = harness();
  other.live.set('session_2', { tabId: TAB, steps: 0 });
  await writes(other);
  other.replies.stopAutomation = () => { other.live.clear(); return { success: true }; };
  assert.strictEqual(await other.hu.stop(TAB), true);
  assert.deepStrictEqual(box(other), [false, 'ask', true, TEXT], 'a run of another surface');
});

test('a follow-up that is partly typed runs as a typed one', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find a kettle');
  await w.hu.say(TAB, 'Then open the news.', { later: true });
  await w.hu.steer(TAB, 'and read the first one', true);
  w.calls.length = 0;
  await w.end();
  await tick();
  assert.strictEqual(w.calls.find((c) => c.action === 'startAutomation').voice, undefined);
  const other = harness();
  await other.hu.start(TAB, 'find a kettle');
  await other.hu.steer(TAB, 'then open the news', true);
  await other.hu.say(TAB, 'And read the first one.', { later: true });
  other.calls.length = 0;
  await other.end();
  await tick();
  assert.strictEqual(other.calls.find((c) => c.action === 'startAutomation').voice, undefined, 'in either order');
});

test('a spoken task that meets another one goes to it, or waits for its own end', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find a kettle');
  assert.strictEqual(await w.hu.start(TAB, 'only the', { open: true }), false, 'the first words are only for a task of their own');
  await w.hu.openBar(TAB);
  await w.hu.start(TAB, 'Only red ones.', { open: false });
  assert.deepStrictEqual([w.calls.filter((c) => c.action === 'steerAutomation').map((c) => c.text), w.hu.at(TAB).open], [['Only red ones.'], 'steer']);
  await w.hu.drop(TAB);
  assert.ok(!w.calls.some((c) => c.action === 'stopAutomation'), 'and no word ends a task that was wanted');
});

test('Stop while a task starts on its first words leaves no trace of it', async () => {
  const w = harness();
  let go = null;
  w.replies.startAutomation = async () => { await new Promise((resolve) => { go = resolve; }); return { success: true, sessionId: 'session_1' }; };
  const started = w.hu.start(TAB, 'open the', { open: true });
  while (!go) await tick();
  await w.hu.stop(TAB);
  assert.strictEqual(w.hu.at(TAB).draft, '', 'half a sentence does not come back');
  go();
  assert.strictEqual(await started, false);
  assert.strictEqual(w.calls.find((c) => c.action === 'stopAutomation').quiet, true);
});

test('a sentence that comes as the task ends is the next task; one that comes as it starts goes to it', async () => {
  const w = harness();
  await w.hu.start(TAB, 'find a kettle');
  w.replies.steerAutomation = async () => { await w.end(); return { success: false }; };
  w.calls.length = 0;
  await w.hu.say(TAB, 'Only red ones.');
  await tick();
  assert.deepStrictEqual(w.calls.filter((c) => c.action === 'startAutomation').map((c) => [c.task, c.voice]), [['Only red ones.', { open: false }]]);
  const early = harness();
  let go = null;
  early.replies.startAutomation = async (r) => { await new Promise((resolve) => { go = resolve; }); early.live.set('session_1', { tabId: r.tabId, steps: 0 }); return { success: true, sessionId: 'session_1' }; };
  const started = early.hu.start(TAB, 'find a kettle');
  while (!go) await tick();
  await early.hu.say(TAB, 'Only red ones.');
  assert.strictEqual(early.hu.at(TAB).held, 'Only red ones.');
  go();
  await started;
  assert.deepStrictEqual(early.calls.filter((c) => c.action === 'steerAutomation').map((c) => c.text), ['Only red ones.']);
});

test('voice mode shows on the pill, survives a new page, and hears of Stop and of a task that moves', async () => {
  const voice = fakeVoice();
  const w = harness({ deps: { voice: () => voice } });
  assert.strictEqual(w.state().voice, null);
  voice.live_ = 'listening';
  assert.strictEqual(w.state().voice, 'listening');
  await w.hu.restore(TAB);
  assert.strictEqual(w.pushes.length, 1, 'with nothing else to show');
  w.hu.said(TAB, 'open the news');
  const long = 'word '.repeat(60).trim();
  w.hu.said(TAB, long);
  const said = w.pushes.slice(-2).map((p) => p.message);
  assert.deepStrictEqual(said[0], { action: 'headsUp', said: 'open the news' });
  assert.ok(said[1].said.startsWith('…word ') && said[1].said.length <= 121 && long.endsWith(said[1].said.slice(1)), 'the end of it, from the start of a word');
  assert.ok(!JSON.stringify(w.state()).includes('news') && !JSON.stringify(w.session.data).includes('news'), 'kept nowhere');
  await w.hu.start(TAB, 'find a kettle');
  await w.hu.onPage({ action: 'headsUp', do: 'stop' }, pageSender());
  assert.deepStrictEqual(voice.calls.filter((c) => c[0] === 'stopped'), [['stopped', TAB]]);
  w.hu.follow(9, 'session_1');
  assert.deepStrictEqual(voice.calls.filter((c) => c[0] === 'moved'), [['moved', TAB, 9]]);
});

test('"Listen to everyone" reaches the voice session only from the open box, and only where it is offered', async () => {
  const voice = fakeVoice('on');
  const w = harness({ deps: { voice: () => voice } });
  const asked = () => voice.calls.filter((c) => c[0] === 'everyone').length;
  const field = await w.frame('field');
  await w.hu.openBar(TAB);
  assert.strictEqual(field.last('state').opens, false);
  await field.say({ type: 'everyone' });
  assert.strictEqual(asked(), 0, 'with "Only me" there is no such button, and a press of one does nothing');
  voice.opens_ = true;
  await w.hu.push(TAB);
  assert.strictEqual(field.last('state').opens, true);
  assert.ok(!('opens' in w.shown()), 'the page is not told');
  assert.deepStrictEqual(await w.hu.onPage({ action: 'headsUp', do: 'everyone' }, pageSender()), { ok: false }, 'and cannot ask for it');
  const card = await w.frame('card');
  await card.say({ type: 'everyone' });
  assert.strictEqual(asked(), 0);
  await field.say({ type: 'everyone' });
  assert.deepStrictEqual(voice.calls.filter((c) => c[0] === 'everyone'), [['everyone', TAB]]);
  await w.hu.closeBar(TAB);
  await field.say({ type: 'everyone' });
  w.owner = { agentId: 'agent_1', label: 'Claude Code' };
  await w.hu.openBar(TAB);
  assert.strictEqual(field.last('state').opens, false, 'not in a tab another agent uses');
  await field.say({ type: 'everyone' });
  assert.strictEqual(asked(), 1);
});

test('that voices could not be told apart is said to the page and to the box', async () => {
  const voice = fakeVoice('on');
  const w = harness({ deps: { voice: () => voice } });
  const field = await w.frame('field');
  await w.hu.openBar(TAB);
  assert.deepStrictEqual([w.shown().unlocked, field.last('state').unlocked], [false, false]);
  voice.unlocked_ = true;
  await w.hu.push(TAB);
  assert.deepStrictEqual([w.shown().unlocked, field.last('state').unlocked], [true, true]);
  assert.strictEqual(harness().state().unlocked, false, 'without voice input there is nothing to say');
});

test('a push that brings nothing new leaves the card alone, and any news draws it', async () => {
  const voice = fakeVoice();
  voice.live_ = 'listening';
  const w = harness({ deps: { voice: () => voice } });
  const card = await w.frame('card');
  const sends = async (act) => { const before = card.sent.length; await act(); for (let i = 0; i < 6; i += 1) await tick(); return card.sent.length - before; };
  await w.hu.start(TAB, 'find the price');
  await w.end();
  for (let i = 0; i < 6; i += 1) await tick();
  assert.strictEqual(card.last('card').view, 'result');
  assert.strictEqual(await sends(() => w.hu.push(TAB)), 0, 'somebody spoke');
  assert.strictEqual(await sends(async () => { voice.live_ = 'hearing'; await w.hu.push(TAB); }), 0);
  assert.strictEqual(await sends(async () => { w.hu.at(TAB).returned = 'queued'; await w.hu.push(TAB); }), 1, 'the card says more now');
  assert.strictEqual(await sends(() => w.hu.voiceCard(TAB, { why: 'mic_lost' }, { always: true })), 1);
  assert.strictEqual(await sends(() => w.hu.voiceCard(TAB, { why: 'mic_lost' }, { always: true })), 1, 'the same thing happened again');
  assert.strictEqual(await sends(() => w.hu.push(TAB)), 0);
  // A conversation hides with the box, and the page waits for it to be drawn when it comes back.
  await w.hu.openBar(TAB);
  await card.say({ type: 'list' });
  await card.say({ type: 'open', id: 'c1' });
  for (let i = 0; i < 6; i += 1) await tick();
  assert.strictEqual(card.last('card').view, 'conversation');
  assert.strictEqual(await sends(() => w.hu.push(TAB)), 0);
  assert.strictEqual(await sends(async () => { await w.hu.closeBar(TAB); await w.hu.openBar(TAB); }) > 0, true);
  // A frame of a new page has nothing yet.
  const next = await w.frame('card');
  assert.strictEqual(next.last('card').view, 'conversation');
});

test('a voice that is ignored tells the page, the box and the card nothing', async () => {
  const session = area(); const local = area({ voiceInputEnabled: true, voiceContinuous: true, openrouterApiKey: 'k', fsbVoiceNotices: { continuous: true } });
  const host = Object.assign(makePort(), { name: 'voice' });
  let voice = null;
  const w = harness({ deps: { voice: () => voice } });
  voice = FsbVoice.createVoice({
    chrome: { runtime: { id: ID, getURL: (path) => path }, storage: { local: { ...local, remove: async () => {} }, session: { ...session, remove: async () => {} } } },
    bar: w.hu, models: Object.assign({}, VoiceModels, { continuous: () => ({ service: 'openrouter' }), check: async ({ state }) => state || {} }),
    speech: VoiceTranscribe, trial: Trial, openHost: async () => {}, connectHost: () => host, ask: async () => ({ ok: false }),
    warn: (message, error) => { throw error || new Error(message); }, setTimer: () => 0, clearTimer() {}
  });
  const settle = async () => { for (let i = 0; i < 12; i += 1) await tick(); };
  const hears = async (type, detail) => { await host.onMessage.fire({ type, id: voice.current().id, ...detail }); await settle(); };
  await w.hu.openBar(TAB);
  const frames = { field: await w.frame('field'), card: await w.frame('card') };
  await w.hu.voiceCard(TAB, { why: 'no_mic' });
  await voice.press(TAB);
  await hears('open');
  const page = () => JSON.stringify(w.pushes[w.pushes.length - 1].message);
  const before = [page(), JSON.stringify(frames.field.last('state')), frames.card.sent.length];
  assert.match(before[0], /"voice":"listening"/);
  const from = w.pushes.length;
  await hears('speech', { on: true, n: 1, unknown: true });
  assert.deepStrictEqual([page(), JSON.stringify(frames.field.last('state')), frames.card.sent.length], before, 'while they speak');
  await hears('speech', { on: false });
  await hears('final', { n: 1, text: '' });
  assert.deepStrictEqual([JSON.stringify(frames.field.last('state')), frames.card.sent.length], before.slice(1), 'and after it');
  for (const { message } of w.pushes.slice(from)) assert.ok(JSON.stringify(message) === before[0] || message.said === '', JSON.stringify(message));
  await hears('speech', { on: true, n: 2 });
  assert.notStrictEqual(page(), before[0], 'one that is heard shows');
});

// A tab in voice mode where a task has just ended.
async function talked(result, { spoken = { open: false }, detail, task = 'Open YouTube.' } = {}) {
  const voice = fakeVoice();
  voice.live_ = 'listening';
  const w = harness({ deps: { voice: () => voice } });
  await w.hu.start(TAB, task, spoken);
  await w.end(Object.assign({ result }, detail));
  await w.hu.idle();
  return Object.assign(w, { voice });
}

test('a spoken task that only did something ends with Done on the pill and no card', async () => {
  for (const text of ['Done', 'Done.', ' **Done** ', 'done!']) {
    const w = await talked(text);
    assert.deepStrictEqual([w.shown().result.tone, w.shown().card, w.hu.at(TAB).card, w.shown().glow], ['done', false, null, 'answer'], text);
    assert.deepStrictEqual(w.messages(w.conversation()), ['user: Open YouTube.', 'assistant: ' + text], 'the conversation has it');
  }
});

test('every other end shows its card, in voice mode too', async () => {
  const shows = async (...args) => { const w = await talked(...args); assert.deepStrictEqual([w.hu.at(TAB).card, w.shown().card], [{ view: 'result' }, true], JSON.stringify(args)); return w; };
  await shows('It costs 12 euros.');
  await shows('Done. It costs 12 euros.');
  await shows('Done\n\nIt costs 12 euros.');
  await shows('Done', { spoken: null });
  await shows('Done', { detail: { outcome: 'partial', partial: true } });
  await shows('', { detail: { action: 'automationError', outcome: 'error', error: 'Done' } });
  const voice = fakeVoice();
  const off = harness({ deps: { voice: () => voice } });
  await off.hu.start(TAB, 'Open YouTube.', { open: false });
  await off.end({ result: 'Done' });
  assert.deepStrictEqual(off.hu.at(TAB).card, { view: 'result' }, 'the mic is off: a card is the only thing that can be closed');
  voice.live_ = 'listening';
  const unread = harness({ deps: { voice: () => voice } });
  await unread.hu.start(TAB, 'Open YouTube.', { open: false });
  await unread.end({ result: 'Done', unread: ['in full screen'] });
  assert.deepStrictEqual([unread.hu.at(TAB).card, unread.hu.at(TAB).draft], [{ view: 'result' }, 'in full screen'], 'the card says why there is text in the box');
});

test('nothing brings the card of a quiet Done back', async () => {
  const w = await talked('Done');
  const card = await w.frame('card');
  const field = await w.frame('field');
  const none = (why) => assert.deepStrictEqual([w.hu.at(TAB).card, w.shown().card, !!w.hu.at(TAB).result], [null, false, true], why);
  await w.hu.openBar(TAB);
  none('the box opened');
  assert.strictEqual(field.last('state').hint, 'follow');
  const history = () => w.hu.onPage({ action: 'headsUp', do: 'history' }, pageSender());
  await history();
  assert.strictEqual(w.hu.at(TAB).card.view, 'list');
  await history();
  none('the history opened and closed');
  await history();
  await field.say({ type: 'escape' });
  none('it closed with Escape');
  await history();
  await card.say({ type: 'close' });
  none('it closed with its button');
  await w.hu.voiceCard(TAB, { why: 'mic_lost' }, { always: true });
  await card.say({ type: 'close' });
  none('a card of voice input stood there');
  await w.hu.voiceCard(TAB, { why: 'first', engine: 'continuous' });
  await card.say({ type: 'voice-go' });
  none('and its button was pressed');
  await history();
  await w.hu.closeBar(TAB);
  none('the bar closed under the history');
});

test('a quiet Done goes with voice mode, and ends its conversation', async () => {
  const w = await talked('Done');
  const conversation = w.conversation();
  await w.hu.push(TAB);
  assert.ok(w.shown().result, 'it stays while the mic listens');
  w.voice.live_ = 'hearing';
  await w.hu.push(TAB);
  assert.ok(w.shown().result);
  await w.hu.openBar(TAB);
  w.voice.live_ = null;
  await w.hu.push(TAB);
  assert.ok(w.shown().result, 'an open box can still ask a follow-up');
  await w.hu.closeBar(TAB);
  await w.hu.idle();
  await tick();
  assert.deepStrictEqual([w.shown().result, w.shown().card, w.conversation() === conversation], [null, false, false]);
  const answer = await talked('It costs 12 euros.');
  answer.voice.live_ = null;
  await answer.hu.push(TAB);
  assert.ok(answer.shown().result && answer.shown().card, 'an answer with a card stays until it is closed');
  const quiet = await talked('Done');
  quiet.voice.live_ = 'closed';
  await quiet.hu.push(TAB);
  assert.strictEqual(quiet.shown().result, null, 'the pill says that the mic is off');
});

test('voice mode knows whether the last answer asked something', async () => {
  const last = async (text) => { const w = await talked(text); const { asked, end } = w.hu.work(TAB); return [asked, end]; };
  assert.deepStrictEqual(await last('There are two. Do you want the red one?'), [true, 'There are two. Do you want the red one?']);
  for (const text of ['Which one?**', '¿Cuál?', 'どちらにしますか？', 'أي واحد؟', '"Which one?"']) assert.strictEqual((await last(text))[0], true, text);
  for (const text of ['Is it red? It is.', 'It is red.', '']) assert.strictEqual((await last(text))[0], false, text);
  assert.strictEqual((await last('x'.repeat(1000) + ' the end?'))[1].length, 300);
  assert.deepStrictEqual(harness().hu.work(TAB), { running: false, task: '', last: '', end: '', asked: false });
});

test('a card of voice mode also shows with the box closed', async () => {
  const voice = fakeVoice();
  const w = harness({ deps: { voice: () => voice } });
  await w.hu.voiceCard(TAB, { why: 'mic_lost' }, { always: true });
  assert.deepStrictEqual([w.shown().open, w.shown().card], ['ask', true]);
  const busy = harness({ deps: { voice: () => voice } });
  await busy.hu.start(TAB, 'find a kettle');
  await busy.hu.voiceCard(TAB, { why: 'failing' }, { always: true });
  assert.deepStrictEqual([busy.shown().open, busy.shown().card, busy.shown().running], [null, true, true], 'the task goes on below it');
});

(async () => {
  let failed = 0;
  process.exitCode = 1;   // a test that never settles ends the process here, short of the summary
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log('  PASS ' + name);
    } catch (error) {
      failed += 1;
      console.error('  FAIL ' + name + '\n' + (error && error.stack || error));
    }
  }
  console.log(`heads-up-controller: ${tests.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
