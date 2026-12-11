'use strict';

/**
 * What open_tab and switch_tab tell an agent about a tab it works in the
 * background: whether the tab is in front, whether FSB keeps its page
 * rendering anyway (the visibility lease), and, for a tab that is still
 * loading, the page it is loading rather than about:blank.
 *
 * Node 20-safe: fake chrome only; no ports, no global WebSocket.
 */

const path = require('path');

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed += 1; console.log('  PASS:', msg); } else { failed += 1; console.error('  FAIL:', msg); }
}

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const tabs = new Map();
const calls = { update: [], create: [], retain: [] };
const held = new Set();
let nextTabId = 600;

global.chrome = {
  runtime: { id: EXTENSION_ID, getURL: (rel) => `chrome-extension://${EXTENSION_ID}/${rel || ''}` },
  tabs: {
    async get(tabId) {
      if (!tabs.has(tabId)) throw new Error('No tab with id: ' + tabId);
      return { ...tabs.get(tabId) };
    },
    // As in Chrome: update() starts the navigation and returns the tab before
    // it commits, still showing the page it is leaving in url.
    async update(tabId, props) {
      calls.update.push({ tabId, props });
      const tab = { ...(tabs.get(tabId) || { id: tabId }) };
      const { url, ...rest } = props;
      Object.assign(tab, rest);
      if (url) tab.pendingUrl = url;
      tabs.set(tabId, tab);
      return { ...tab };
    },
    async create(props) {
      calls.create.push(props);
      nextTabId += 1;
      // Chrome titles a page without a <title> by its URL ("about:blank").
      const tab = { id: nextTabId, url: props.url, active: !!props.active, windowId: 1, title: props.url };
      tabs.set(tab.id, tab);
      return { ...tab };
    },
    async query() { return [...tabs.values()].filter((tab) => tab.active); },
    async remove() {}
  },
  windows: { async get() { return { focused: true, state: 'normal' }; } },
  storage: {
    local: { async get() { return {}; }, async set() {}, async remove() {} },
    session: { async get() { return {}; }, async set() {}, async remove() {} },
    onChanged: { addListener() {} }
  },
  webNavigation: { onCommitted: { addListener() {}, removeListener() {} } }
};
global.automationLogger = { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} };
const owners = new Map();
global.fsbAgentRegistryInstance = {
  hasAgent: () => true,
  getAgentTabs: () => [],
  getOwner: (tabId) => owners.get(tabId) || null,
  async bindTab(agentId, tabId) { owners.set(tabId, agentId); return { agentId, tabId, ownershipToken: 'tok' }; },
  isOwnedBy: () => true,
  stampAgentNavigation() {}
};
// retain() takes the visibility lease in the extension; here it records the
// call, and the test decides whether the lease was granted.
global.FsbDebuggerSessions = {
  async retain(tabId) { calls.retain.push({ tabId, updatesBefore: calls.update.length }); },
  isReady: () => true,
  isAttachedTo: () => true
};
global.FsbVisibilityLease = { isHeld: (tabId) => held.has(tabId) };

const dispatcher = require(path.join(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));

async function openTab(params, granted) {
  held.clear();
  if (granted) held.add(nextTabId + 1);
  calls.update.length = 0; calls.create.length = 0; calls.retain.length = 0;
  return dispatcher.dispatchMcpToolRoute({ tool: 'open_tab', params: { agentId: 'agent_bg', ...params }, payload: {} });
}

async function run() {
  console.log('\n--- open_tab reports the page a loading tab is opening ---');
  {
    const result = await openTab({ url: 'https://example.com/docs' }, true);
    check(result && result.success === true, 'open_tab succeeds');
    check(calls.create.length === 1 && calls.create[0].url === 'about:blank' && calls.create[0].active === false,
      'the tab opens blank, in the background');
    check(calls.retain.length === 1 && calls.retain[0].updatesBefore === 0, 'the session (and the lease) is taken before the navigation starts');
    check(calls.update.length === 1 && calls.update[0].props.url === 'https://example.com/docs', 'then the tab navigates');
    check(result.url === 'https://example.com/docs', `url is the destination, not about:blank (got ${JSON.stringify(result.url)})`);
    check(result.domain === 'example.com', `domain follows the destination (got ${JSON.stringify(result.domain)})`);
    check(result.title === '', `title is empty, not the blank page's (got ${JSON.stringify(result.title)})`);
    check(result.status === 'loading', `status says the tab is still loading (got ${JSON.stringify(result.status)})`);
    check(result.change_report === undefined || result.change_report.url.after === 'https://example.com/docs',
      'a change report, when on, names the destination');
    check(result.foreground === false, 'foreground is false for a background tab');
    check(result.rendersInBackground === true, 'rendersInBackground is true under the lease');
    check(!('note' in result), 'no note when the page renders');
  }

  console.log('\n--- without the lease the result says the page is hidden ---');
  {
    const result = await openTab({ url: 'https://example.com/' }, false);
    check(result && result.success === true, 'open_tab succeeds without the lease');
    check(result.foreground === false && result.rendersInBackground === false, 'neither in front nor rendering');
    check(typeof result.note === 'string' && /hidden/.test(result.note) && result.note.includes('switch_tab with active:true'),
      'the note says the page is hidden and how to bring the tab forward');
  }

  console.log('\n--- a tab opened in front needs no note ---');
  {
    const result = await openTab({ url: 'https://example.com/', active: true }, false);
    check(result.foreground === true && !('note' in result), 'foreground true, no note');
  }

  console.log('\n--- a side-panel agent\'s tab, brought to the front after it opens, says so ---');
  {
    // activateSidePanelAgentTab selects the tab once it exists; the result
    // reports the tab as it then is, not as chrome.tabs.create returned it.
    const result = await openTab({ url: 'https://example.com/', agentId: 'legacy:sidepanel' }, false);
    check(result && result.success === true, 'open_tab succeeds for a side-panel agent');
    check(calls.create.length === 1 && calls.create[0].active === false, 'the tab opens in the background');
    check(calls.update.some((call) => call.props.active === true), 'then it is brought to the front');
    check(result.foreground === true, `foreground is true (got ${JSON.stringify(result.foreground)})`);
    check(!('note' in result), 'no note that the page is hidden');
  }

  const getWindow = chrome.windows.get;
  for (const windowState of [{ focused: true, state: 'minimized' }, { focused: false, state: 'normal' }, { focused: true }, null]) {
    chrome.windows.get = async () => {
      if (!windowState) throw new Error('window closed');
      return windowState;
    };
    for (const lease of [true, false]) {
      const opened = await openTab({ active: true }, lease);
      const switched = await dispatcher.dispatchMcpToolRoute({ tool: 'switch_tab',
        params: { tabId: opened.tabId, agentId: 'agent_bg' }, payload: {} });
      for (const result of [opened, switched]) {
        check(result.foreground === false && result.rendersInBackground === lease && !!result.note === !lease,
          'window focus and background rendering are reported independently');
      }
    }
  }
  chrome.windows.get = getWindow;

  console.log('\n--- a blank tab reports about:blank ---');
  {
    const result = await openTab({}, true);
    check(calls.update.length === 0, 'a blank tab is not navigated');
    check(result.url === 'about:blank', `url is about:blank (got ${JSON.stringify(result.url)})`);
    check(result.title === 'about:blank' && !('status' in result), 'a tab that is not loading keeps its title and has no status');
  }

  console.log('\n--- switch_tab takes the lease for the tab it selects ---');
  {
    tabs.set(700, { id: 700, url: 'https://example.org/a', active: false, windowId: 1, title: 'A' });
    held.clear();
    held.add(700);
    calls.retain.length = 0;
    const result = await dispatcher.dispatchMcpToolRoute({ tool: 'switch_tab', params: { tabId: 700, agentId: 'agent_bg' }, payload: {} });
    check(result && result.success === true, 'switch_tab succeeds');
    check(calls.retain.length === 1 && calls.retain[0].tabId === 700, 'switch_tab retains the selected tab');
    check(result.url === 'https://example.org/a' && result.domain === 'example.org', 'a committed tab reports its url');
    check(result.foreground === false && result.rendersInBackground === true && !('note' in result),
      'the selected background tab renders under the lease');
  }

  console.log('\n--- switch_tab still answers when the session cannot be taken ---');
  {
    tabs.set(701, { id: 701, url: 'https://example.org/b', active: false, windowId: 1, title: 'B' });
    held.clear();
    const retain = global.FsbDebuggerSessions.retain;
    global.FsbDebuggerSessions.retain = async () => { throw new Error('Another debugger is attached'); };
    try {
      const result = await dispatcher.dispatchMcpToolRoute({ tool: 'switch_tab', params: { tabId: 701, agentId: 'agent_bg' }, payload: {} });
      check(result && result.success === true, 'switch_tab succeeds');
      check(result.rendersInBackground === false && typeof result.note === 'string', 'and says the page is hidden');
    } finally {
      global.FsbDebuggerSessions.retain = retain;
    }
  }
}

run().then(() => {
  console.log(`\nbackground-tab-results: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
