'use strict';

/**
 * Phase 246 plan 01 -- Wave 0 RED scaffold for open_tab background-default.
 *
 * Validates the open_tab default flip (D-05), the schema documentation
 * (D-06), and the preserved bindTab + ownershipToken contract (D-08).
 * After the flip, `chrome.tabs.create` MUST be invoked with `active: false`
 * unless the caller explicitly passes `active: true`. open_tab still binds
 * the freshly created tab to the agent and surfaces ownershipToken in the
 * response (Phase 240 D-08 contract).
 *
 * Coverage (per plan 246-01 Task 1 <behavior>):
 *   Test 1 (D-05 default)  -- omit `active` -> chrome.tabs.create called
 *                              with active:false.
 *   Test 2 (D-05 explicit) -- `active: true` -> create called with
 *                              active:true.
 *   Test 3 (D-05 explicit) -- `active: false` -> create called with
 *                              active:false.
 *   Test 4 (D-08 bindTab)  -- After Test 1, registry's bindTab(agentId,
 *                              tabId) was called.
 *   Test 5 (D-08 token)    -- response object surfaces ownershipToken.
 *
 * Wave 0 posture: this file is RED-skeleton. The resolver module does not
 * yet exist (Task 2 creates it); we short-circuit on MODULE_NOT_FOUND.
 *
 * Run: node tests/open-tab-background-default.test.js
 */

const path = require('path');
const fs = require('fs');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

const RESOLVER_PATH = path.resolve(__dirname, '..', 'extension', 'utils', 'agent-tab-resolver.js');

// Phase 246-01 Task 5: open_tab default flipped; gates retired. Resolver and
// dispatcher source must be present for the tests below to exercise the
// flipped behavior end-to-end.
require(RESOLVER_PATH);

// ---- Mock registry helpers ------------------------------------------------

function buildRegistryMock(opts) {
  opts = opts || {};
  const knownAgents = new Set(opts.knownAgents || []);
  const tabOwners = new Map(opts.tabOwners || []);
  const bindCalls = [];
  const releaseCalls = [];
  return {
    async releaseTab(tabId) {
      releaseCalls.push(tabId);
      return tabOwners.delete(tabId);
    },
    _releaseCalls: releaseCalls,
    hasAgent(agentId) {
      return typeof agentId === 'string' && knownAgents.has(agentId);
    },
    getAgentTabs(agentId) {
      if (!knownAgents.has(agentId)) return null;
      const tabs = [];
      tabOwners.forEach((owner, tabId) => {
        if (owner === agentId) tabs.push(tabId);
      });
      return tabs;
    },
    isOwnedBy(tabId, agentId, _ownershipToken) {
      return tabOwners.get(tabId) === agentId;
    },
    getOwner(tabId) {
      return tabOwners.get(tabId) || null;
    },
    getTabMetadata(_tabId) {
      return null;
    },
    getAgentWindowId(_agentId) {
      return null;
    },
    async bindTab(agentId, tabId) {
      bindCalls.push({ agentId, tabId });
      knownAgents.add(agentId);
      tabOwners.set(tabId, agentId);
      return { agentId, tabId, ownershipToken: 'tok_test_' + tabId };
    },
    _bindCalls: bindCalls
  };
}

function installRegistry(mock) {
  globalThis.fsbAgentRegistryInstance = mock;
}

function uninstallRegistry() {
  delete globalThis.fsbAgentRegistryInstance;
}

// ---- Chrome API mock ------------------------------------------------------

function installChrome(captured) {
  globalThis.chrome = {
    tabs: {
      async create(params) {
        captured.createArgs = Object.assign({}, params);
        return { id: 999, url: params.url, active: !!params.active };
      },
      async query() { return []; }
    }
  };
}

function uninstallChrome(prev) {
  if (prev === undefined) {
    delete globalThis.chrome;
  } else {
    globalThis.chrome = prev;
  }
}

// =========================================================================
// Test 1 (D-05 default) -- omit active -> chrome.tabs.create active:false
// =========================================================================
async function test1_defaultBackground() {
  console.log('--- Test 1: D-05 default (no active flag) -> chrome.tabs.create active:false ---');
  const captured = {};
  const prevChrome = globalThis.chrome;
  installChrome(captured);
  const mock = buildRegistryMock({ knownAgents: ['agent_a'] });
  installRegistry(mock);
  try {
    const dispatcher = require(path.resolve(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'open_tab',
      params: { url: 'https://example.com', agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(captured.createArgs && captured.createArgs.active === false, 'chrome.tabs.create called with active:false');
    check(captured.createArgs && captured.createArgs.url === 'https://example.com', 'url forwarded to create');
    check(result && result.success !== false, 'open_tab succeeded (result.success not false)');
  } finally {
    uninstallRegistry();
    uninstallChrome(prevChrome);
  }
}

// =========================================================================
// Test 2 (D-05 explicit true) -- active:true -> create active:true
// =========================================================================
async function test2_explicitActiveTrue() {
  console.log('--- Test 2: D-05 explicit active:true -> chrome.tabs.create active:true ---');
  const captured = {};
  const prevChrome = globalThis.chrome;
  installChrome(captured);
  const mock = buildRegistryMock({ knownAgents: ['agent_a'] });
  installRegistry(mock);
  try {
    const dispatcher = require(path.resolve(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));
    await dispatcher.dispatchMcpToolRoute({
      tool: 'open_tab',
      params: { url: 'https://example.com', active: true, agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(captured.createArgs && captured.createArgs.active === true, 'chrome.tabs.create called with active:true');
  } finally {
    uninstallRegistry();
    uninstallChrome(prevChrome);
  }
}

// =========================================================================
// Test 3 (D-05 explicit false) -- active:false -> create active:false
// =========================================================================
async function test3_explicitActiveFalse() {
  console.log('--- Test 3: D-05 explicit active:false -> chrome.tabs.create active:false ---');
  const captured = {};
  const prevChrome = globalThis.chrome;
  installChrome(captured);
  const mock = buildRegistryMock({ knownAgents: ['agent_a'] });
  installRegistry(mock);
  try {
    const dispatcher = require(path.resolve(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));
    await dispatcher.dispatchMcpToolRoute({
      tool: 'open_tab',
      params: { url: 'https://example.com', active: false, agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(captured.createArgs && captured.createArgs.active === false, 'chrome.tabs.create called with active:false');
  } finally {
    uninstallRegistry();
    uninstallChrome(prevChrome);
  }
}

// =========================================================================
// Test 4 (D-08 bindTab preserved)
// =========================================================================
async function test4_bindTabPreserved() {
  console.log('--- Test 4: D-08 bindTab still called on success ---');
  const captured = {};
  const prevChrome = globalThis.chrome;
  installChrome(captured);
  const mock = buildRegistryMock({ knownAgents: ['agent_a'] });
  installRegistry(mock);
  try {
    const dispatcher = require(path.resolve(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));
    await dispatcher.dispatchMcpToolRoute({
      tool: 'open_tab',
      params: { url: 'https://example.com', agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(mock._bindCalls.length === 1, 'bindTab was called exactly once');
    check(mock._bindCalls[0].agentId === 'agent_a', 'bindTab agentId === agent_a');
    check(mock._bindCalls[0].tabId === 999, 'bindTab tabId === 999 (from create response)');
  } finally {
    uninstallRegistry();
    uninstallChrome(prevChrome);
  }
}

// =========================================================================
// Test 5 (D-08 ownershipToken in response)
// =========================================================================
async function test5_ownershipTokenSurfaced() {
  console.log('--- Test 5: D-08 response surfaces ownershipToken ---');
  const captured = {};
  const prevChrome = globalThis.chrome;
  installChrome(captured);
  const mock = buildRegistryMock({ knownAgents: ['agent_a'] });
  installRegistry(mock);
  try {
    const dispatcher = require(path.resolve(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'open_tab',
      params: { url: 'https://example.com', agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(result && typeof result.ownershipToken === 'string', 'response.ownershipToken is a string');
    check(result && result.ownershipToken === 'tok_test_999', 'ownershipToken === tok_test_999 (from mock bindTab)');
  } finally {
    uninstallRegistry();
    uninstallChrome(prevChrome);
  }
}

// =========================================================================
// Test 6 (Phase 61) -- delegation ownership does not change focus policy
// =========================================================================
async function test6_delegationLeavesBackgroundDefaultUntouched() {
  console.log('--- Test 6: Phase 61 delegation lifecycle leaves background-open policy untouched ---');
  const dispatcherPath = path.resolve(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js');
  const source = fs.readFileSync(dispatcherPath, 'utf8');
  const start = source.indexOf('async function handleOpenTabRoute');
  const end = source.indexOf('\nasync function ', start + 1);
  const body = source.slice(start, end === -1 ? source.length : end);
  check(start !== -1, 'handleOpenTabRoute source exists');
  // The call gained a beforeNavigate argument for wait_until (#223), so the pin
  // is now the call and the line that carries the focus policy.
  check(
    body.includes("await createMcpControlledTab({")
      && body.includes("tool: 'open_tab', url: params.url || 'about:blank', active: params.active === true, agentId,"),
    'open_tab still defaults to background and focuses only on explicit active:true',
  );
  check(!body.includes('sealHoldLease') && !body.includes('restoreHoldLease')
    && !body.includes('releaseDelegation'),
  'open_tab route does not perform delegation lease transitions');
}

// =========================================================================
// Test 7 -- a tab the browser will not open names what happened
// =========================================================================
async function openTabWhenCreateRejects(message) {
  const prevChrome = globalThis.chrome;
  globalThis.chrome = {
    tabs: {
      async create() { throw new Error(message); },
      async query() { return []; }
    }
  };
  installRegistry(buildRegistryMock({ knownAgents: ['agent_a'] }));
  try {
    const dispatcher = require(path.resolve(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));
    return await dispatcher.dispatchMcpToolRoute({
      tool: 'open_tab',
      params: { url: 'https://example.com', agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
  } finally {
    uninstallRegistry();
    uninstallChrome(prevChrome);
  }
}

async function test7_failureNamesWhatHappened() {
  console.log('--- Test 7: a failed open_tab carries a code for what happened ---');
  // Chrome's answer when it runs without a window, as just after a restart.
  const noWindow = await openTabWhenCreateRejects('No current window');
  check(noWindow.success === false && noWindow.errorCode === 'tab_unavailable', 'a browser without a window is tab_unavailable');
  check(noWindow.error === 'open_tab failed: No current window', 'the error says the tool failed, with Chrome\'s own message');
  check(/ask the user to open one/.test(noWindow.recoveryHint), 'the hint says to have a window opened');

  const badUrl = await openTabWhenCreateRejects('Invalid url: "htp:/nowhere".');
  check(badUrl.errorCode === 'mcp_route_invalid_params', 'a URL Chrome will not open is the caller\'s argument to correct');
  check(/http:\/\/ or https:\/\/ URL/.test(badUrl.recoveryHint), 'the hint asks for a URL the browser can open');

  const other = await openTabWhenCreateRejects('The tab strip is not ready');
  check(other.errorCode === 'tool_failed', 'any other error is tool_failed');
  check(other.error === 'open_tab failed: The tab strip is not ready', 'with the browser\'s own message');

  for (const result of [noWindow, badUrl, other]) {
    check(result.errorCode !== 'mcp_route_unavailable' && !/route/i.test(result.recoveryHint),
      'the result does not read as a missing route: ' + result.errorCode);
    check(result.tool === 'open_tab' && result.routeFamily === 'browser', 'the result still names its tool');
  }
}

// =========================================================================
// Test 8 -- a refused navigation leaves no blank tab behind
// =========================================================================
// With a debugger session the tab opens blank, is bound to the agent, and
// only then navigates. `update` and `remove` stand in for chrome.tabs.
async function openThroughBlankTab({ tool = 'open_tab', update, remove }) {
  const prevChrome = globalThis.chrome;
  const prevSessions = globalThis.FsbDebuggerSessions;
  const calls = { create: [], update: [], remove: [] };
  globalThis.chrome = {
    tabs: {
      async create(params) { calls.create.push(params.url); return { id: 999, url: params.url, active: false }; },
      async update(tabId, params) { calls.update.push([tabId, params.url]); return update(tabId, params); },
      async remove(tabId) { calls.remove.push(tabId); if (remove) return remove(tabId); },
      async get(tabId) { return { id: tabId, url: 'https://example.com/', active: false }; },
      async query() { return []; }
    }
  };
  globalThis.FsbDebuggerSessions = { retain: async () => {} };
  const registry = buildRegistryMock({ knownAgents: ['agent_a'] });
  installRegistry(registry);
  try {
    const dispatcher = require(path.resolve(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));
    const result = await dispatcher.dispatchMcpToolRoute({
      tool,
      params: { url: 'htp:/nowhere', agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    return { result, calls, registry };
  } finally {
    uninstallRegistry();
    uninstallChrome(prevChrome);
    if (prevSessions === undefined) delete globalThis.FsbDebuggerSessions;
    else globalThis.FsbDebuggerSessions = prevSessions;
  }
}

async function test8_refusedNavigationClosesTheTab() {
  console.log('--- Test 8: a refused navigation closes the blank tab and releases it ---');
  const reject = (message) => async () => { throw new Error(message); };

  const refused = await openThroughBlankTab({ update: reject('Invalid url: "htp:/nowhere".') });
  check(refused.calls.create[0] === 'about:blank' && refused.registry._bindCalls.length === 1,
    'the tab opened blank and was bound to the agent');
  check(refused.calls.update.length === 1 && refused.calls.update[0][1] === 'htp:/nowhere', 'the navigation was asked for');
  check(refused.calls.remove.length === 1 && refused.calls.remove[0] === 999, 'the blank tab is closed');
  check(refused.registry._releaseCalls.length === 1 && refused.registry._releaseCalls[0] === 999
    && refused.registry.getOwner(999) === null, 'and no longer the agent\'s');
  check(refused.result.success === false && refused.result.errorCode === 'mcp_route_invalid_params',
    'a URL Chrome will not open is the caller\'s argument to correct');
  check(refused.result.error === 'open_tab failed: Invalid url: "htp:/nowhere".', 'with Chrome\'s own message');
  check(!('ownershipToken' in refused.result) && !('tabId' in refused.result), 'the failure hands out no tab');

  const blocked = await openThroughBlankTab({ update: reject('The navigation was blocked') });
  check(blocked.result.errorCode === 'navigation_failed' && blocked.result.url === 'htp:/nowhere',
    'any other refusal is a navigation that failed, with its URL');
  check(blocked.calls.remove.length === 1 && blocked.registry._releaseCalls.length === 1, 'its tab is closed and released too');

  const stuck = await openThroughBlankTab({
    update: reject('Invalid url: "htp:/nowhere".'),
    remove: reject('Tabs cannot be edited right now (user may be dragging a tab).')
  });
  check(stuck.calls.remove.length === 1 && stuck.registry._releaseCalls.length === 0 && stuck.registry.getOwner(999) === 'agent_a',
    'a tab that will not close stays the agent\'s, so the agent can close it later');
  check(stuck.result.errorCode === 'mcp_route_invalid_params', 'and the navigation\'s failure is still what is reported');

  // navigate opens an agent's first tab the same way.
  const navigated = await openThroughBlankTab({ tool: 'navigate', update: reject('Invalid url: "htp:/nowhere".') });
  check(navigated.result.success === false && navigated.calls.remove[0] === 999 && navigated.registry._releaseCalls[0] === 999,
    'navigate leaves no blank tab behind either');
  check(navigated.result.errorCode === 'mcp_route_invalid_params' && navigated.result.error === 'Invalid url: "htp:/nowhere".',
    'navigate says the URL was refused, in the browser\'s own words');
  check(/http:\/\/ or https:\/\//.test(navigated.result.recoveryHint), 'and its hint asks for a URL the browser can open');
  const offline = await openThroughBlankTab({ tool: 'navigate', update: reject('net::ERR_INTERNET_DISCONNECTED') });
  check(offline.result.errorCode === 'navigation_failed', 'any other refusal of navigate\'s first tab is a navigation that failed');

  const opened = await openThroughBlankTab({ update: async (tabId, params) => ({ id: tabId, url: params.url, active: false }) });
  check(opened.result.success === true && opened.calls.remove.length === 0 && opened.registry._releaseCalls.length === 0,
    'a navigation the browser accepts keeps its tab');
  check(opened.result.ownershipToken === 'tok_test_999', 'and still hands out the ownership token');
}

async function run() {
  await test1_defaultBackground();
  await test2_explicitActiveTrue();
  await test3_explicitActiveFalse();
  await test4_bindTabPreserved();
  await test5_ownershipTokenSurfaced();
  await test6_delegationLeavesBackgroundDefaultUntouched();
  await test7_failureNamesWhatHappened();
  await test8_refusedNavigationClosesTheTab();

  console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  failed++;
  console.error('  FAIL: uncaught error:', err && err.stack ? err.stack : err);
  console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
  process.exit(1);
});
