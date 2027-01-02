'use strict';

/**
 * Phase 247/248 -- recovery tools can bootstrap from chrome://newtab/
 * without stealing foreground focus by default.
 *
 * Covers the real MCP bridge action path for zero-owned agents and the
 * production dispatcher ownership/adoption behavior for navigate/switch_tab.
 *
 * Run: node tests/recovery-tools-bootstrap.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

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

function loadBridgeHarness() {
  const dispatches = [];
  const wrappedChangeReports = [];
  const context = {
    console,
    Date,
    Math,
    EventTarget,
    CustomEvent,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    WebSocket: class FakeWebSocket {},
    chrome: {
      storage: { session: { set: async () => {}, get: async () => ({}) } },
      alarms: { create: async () => {}, clear: async () => {} },
      runtime: { onMessage: { addListener: () => {}, removeListener: () => {} } }
    },
    dispatchMcpMessageRoute: async () => ({ success: true }),
    dispatchMcpToolRoute: async (args) => {
      dispatches.push(args);
      return { success: true, tool: args.tool, params: args.params };
    },
    hasMcpToolRoute: () => true,
    getToolByNameOrVerb: (name) => ({ name, _route: 'background', _emitChangeReport: true }),
    wrapWithChangeReport: async (args) => {
      wrappedChangeReports.push(args);
      return args.execute();
    },
    globalThis: null
  };
  context.globalThis = context;

  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ws', 'mcp-bridge-client.js'), 'utf8');
  const footer = 'this.__bridgeTest = { MCPBridgeClient, mcpBridgeClient };';
  vm.runInNewContext(`${source}\n${footer}`, context, { filename: 'extension/ws/mcp-bridge-client.js' });
  return { context, dispatches, wrappedChangeReports, client: context.__bridgeTest.mcpBridgeClient };
}

function buildRegistryMock(opts = {}) {
  const knownAgents = new Set(opts.knownAgents || []);
  const owners = new Map(opts.owners || []);
  const metadata = new Map(opts.metadata || []);
  const bindCalls = [];
  const releaseCalls = [];
  return {
    hasAgent(agentId) {
      return knownAgents.has(agentId);
    },
    isOwnedBy(tabId, agentId, ownershipToken) {
      if (owners.get(tabId) !== agentId) return false;
      if (ownershipToken === undefined) return true;
      const meta = metadata.get(tabId);
      return !!meta && meta.ownershipToken === ownershipToken;
    },
    getOwner(tabId) {
      return owners.get(tabId) || null;
    },
    getTabMetadata(tabId) {
      return metadata.get(tabId) || null;
    },
    getAgentWindowId(agentId) {
      return opts.agentWindowIds && opts.agentWindowIds[agentId] ? opts.agentWindowIds[agentId] : null;
    },
    async bindTab(agentId, tabId) {
      bindCalls.push({ agentId, tabId });
      const existingOwner = owners.get(tabId);
      if (existingOwner && existingOwner !== agentId) return false;
      owners.set(tabId, agentId);
      const token = 'tok-' + agentId + '-' + tabId;
      metadata.set(tabId, { ownershipToken: token, incognito: false, windowId: 1, boundAt: Date.now() });
      return { agentId, tabId, ownershipToken: token };
    },
    async releaseTab(tabId) {
      releaseCalls.push(tabId);
      owners.delete(tabId);
      metadata.delete(tabId);
      return true;
    },
    _bindCalls: bindCalls,
    _releaseCalls: releaseCalls,
    _owners: owners
  };
}

function installChromeForDispatcher({ activeTab, tabs, nextTabId }) {
  const updateCalls = [];
  const createCalls = [];
  const removeCalls = [];
  const windowUpdateCalls = [];
  const tabsById = new Map((tabs || []).map(tab => [tab.id, { ...tab }]));
  if (activeTab) tabsById.set(activeTab.id, { ...activeTab });
  let nextCreatedTabId = Number.isFinite(nextTabId) ? nextTabId : 1000;
  global.chrome = {
    tabs: {
      async query(queryInfo) {
        if (queryInfo && queryInfo.active && queryInfo.currentWindow) {
          return activeTab ? [{ ...tabsById.get(activeTab.id), active: true }] : [];
        }
        return Array.from(tabsById.values()).map(tab => ({ ...tab }));
      },
      async create(createProperties) {
        const tab = {
          id: nextCreatedTabId++,
          url: createProperties && createProperties.url ? createProperties.url : 'about:blank',
          title: '',
          active: !!(createProperties && createProperties.active === true),
          windowId: createProperties && Number.isFinite(createProperties.windowId)
            ? createProperties.windowId
            : (activeTab && Number.isFinite(activeTab.windowId) ? activeTab.windowId : 1)
        };
        createCalls.push({ ...createProperties });
        if (tab.active) {
          tabsById.forEach((existing) => { existing.active = false; });
          if (activeTab) activeTab.active = false;
        }
        tabsById.set(tab.id, { ...tab });
        return { ...tab };
      },
      async get(tabId) {
        const tab = tabsById.get(tabId);
        if (!tab) throw new Error('No tab with id ' + tabId);
        return { ...tab };
      },
      async update(tabId, updates) {
        updateCalls.push({ tabId, updates: { ...updates } });
        const tab = tabsById.get(tabId);
        if (!tab) throw new Error('No tab with id ' + tabId);
        Object.assign(tab, updates);
        if (updates.url) tab.url = updates.url;
        if (updates.active === true) {
          tabsById.forEach((existing) => { existing.active = false; });
          tab.active = true;
          if (activeTab) activeTab.active = activeTab.id === tabId;
        }
        return { ...tab };
      },
      async remove(tabId) {
        removeCalls.push(tabId);
        const ids = Array.isArray(tabId) ? tabId : [tabId];
        for (const id of ids) {
          tabsById.delete(id);
        }
      }
    },
    windows: {
      update: async (windowId, updates) => {
        windowUpdateCalls.push({ windowId, updates: { ...updates } });
        return {};
      }
    },
    storage: {
      local: { get: (_key, cb) => cb({}) },
      onChanged: { addListener: () => {} }
    }
  };
  return { updateCalls, createCalls, removeCalls, windowUpdateCalls };
}

async function testBridgeOpenTabBypassesResolver() {
  console.log('\n--- bridge open_tab bypasses zero-owned resolver ---');
  const h = loadBridgeHarness();
  h.context.resolveAgentTabOrError = async () => {
    throw new Error('open_tab must not call resolver');
  };
  const result = await h.client._handleExecuteAction({
    tool: 'open_tab',
    params: { url: 'https://example.com' },
    agentId: 'agent_a'
  });
  check(result && result.success === true, 'open_tab dispatch succeeded');
  check(h.dispatches.length === 1, 'dispatchMcpToolRoute called once');
  check(h.dispatches[0].tool === 'open_tab', 'dispatched tool open_tab');
  check(!Object.prototype.hasOwnProperty.call(h.dispatches[0].params, 'tabId'), 'open_tab params do not invent tabId');
  check(h.dispatches[0].params.agentId === 'agent_a', 'agentId threaded');
}

async function testBridgeNavigateZeroOwnedFallback() {
  console.log('\n--- bridge navigate falls back only on NO_OWNED_TAB ---');
  const h = loadBridgeHarness();
  h.context.resolveAgentTabOrError = async () => ({ success: false, code: 'NO_OWNED_TAB', agentId: 'agent_a' });
  const result = await h.client._handleExecuteAction({
    tool: 'navigate',
    params: { url: 'https://example.com' },
    agentId: 'agent_a'
  });
  check(result && result.success === true, 'navigate fallback dispatch succeeded');
  check(h.dispatches.length === 1, 'navigate dispatched once');
  check(!Object.prototype.hasOwnProperty.call(h.dispatches[0].params, 'tabId'), 'navigate fallback does not invent tabId');

  const h2 = loadBridgeHarness();
  h2.context.resolveAgentTabOrError = async () => ({ success: false, code: 'NO_OWNED_TAB', agentId: 'agent_a' });
  const click = await h2.client._handleExecuteAction({
    tool: 'click',
    params: { selector: '#x' },
    agentId: 'agent_a'
  });
  check(click && click.code === 'NO_OWNED_TAB', 'non-bootstrap click still returns NO_OWNED_TAB');
  check(h2.dispatches.length === 0, 'non-bootstrap click did not dispatch');
}

async function testBridgeSwitchTabBypassesResolver() {
  console.log('\n--- bridge switch_tab bypasses resolver and keeps target tabId ---');
  const h = loadBridgeHarness();
  h.context.resolveAgentTabOrError = async () => {
    throw new Error('switch_tab must not call resolver');
  };
  const result = await h.client._handleExecuteAction({
    tool: 'switch_tab',
    params: { tabId: 42 },
    agentId: 'agent_a'
  });
  check(result && result.success === true, 'switch_tab dispatch succeeded');
  check(h.dispatches[0].params.tabId === 42, 'switch_tab forwards required tabId');
}

async function testBridgeCloseTabUsesDispatcherSyntheticChangeReport() {
  console.log('\n--- bridge close_tab resolves target but skips DOM change wrapper ---');
  const h = loadBridgeHarness();
  const resolverOptions = [];
  h.context.resolveAgentTabOrError = async (_agentId, _params, _client, options) => {
    resolverOptions.push(options);
    return { tabId: 42, ownershipToken: 'tok-agent_a-42', skipGate: false };
  };
  const result = await h.client._handleExecuteAction({
    tool: 'close_tab',
    params: { tab_id: 42 },
    agentId: 'agent_a',
    ownershipToken: 'tok-agent_a-42'
  });
  check(result && result.success === true, 'close_tab dispatch succeeded');
  check(h.dispatches.length === 1, 'close_tab dispatched once');
  check(h.dispatches[0].tool === 'close_tab', 'dispatched tool close_tab');
  check(h.dispatches[0].params.tabId === 42, 'close_tab routeParams include resolved camelCase tabId');
  check(h.wrappedChangeReports.length === 0, 'close_tab leaves change_report to dispatcher synthetic path');
  check(resolverOptions.length === 1 && resolverOptions[0].allowOrphanTarget === true
    && resolverOptions[0].allowUnownedClaim === false,
    'close_tab may resolve an orphan but never claims an unowned tab');
}

async function testDispatcherNavigateCreatesBackgroundTabWhenZeroOwned() {
  console.log('\n--- dispatcher navigate creates background tab when zero-owned on chrome://newtab/ ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const registry = buildRegistryMock({ knownAgents: ['agent_a'] });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'chrome://newtab/', title: 'New Tab', active: true, windowId: 1 },
    tabs: [],
    nextTabId: 30
  });
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'navigate',
      params: { url: 'https://example.com', agentId: 'agent_a' },
      payload: { agentId: 'agent_a' },
      client: {
        _getActiveTab: async () => {
          throw new Error('navigate bootstrap must not inspect active chrome://newtab/');
        }
      }
    });
    check(result && result.success === true, 'navigate succeeded');
    check(chromeMock.createCalls.length === 1, 'chrome.tabs.create called once');
    check(chromeMock.createCalls[0].url === 'https://example.com', 'chrome.tabs.create used requested URL');
    check(chromeMock.createCalls[0].active === false, 'chrome.tabs.create used active:false');
    check(chromeMock.updateCalls.length === 0, 'chrome.tabs.update not called');
    check(registry._bindCalls.length === 1 && registry._bindCalls[0].tabId === 30, 'navigate bound created background tab 30');
    check(typeof result.ownershipToken === 'string', 'navigate returned ownershipToken');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete global.chrome;
  }
}

async function testDispatcherNavigateRejectsOtherOwnedExplicitTarget() {
  console.log('\n--- dispatcher navigate rejects other-owned explicit target before update ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const registry = buildRegistryMock({ knownAgents: ['agent_a', 'agent_b'], owners: [[10, 'agent_b']] });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'chrome://newtab/', title: 'New Tab', active: true, windowId: 1 },
    tabs: []
  });
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'navigate',
      params: { url: 'https://example.com', tabId: 10, agentId: 'agent_a' },
      payload: { agentId: 'agent_a' },
      client: {
        _getActiveTab: async () => ({ id: 10, url: 'chrome://newtab/', title: 'New Tab', active: true, windowId: 1 })
      }
    });
    check(result && result.code === 'TAB_NOT_OWNED', 'navigate rejects with TAB_NOT_OWNED');
    check(chromeMock.updateCalls.length === 0, 'chrome.tabs.update not called');
    check(chromeMock.createCalls.length === 0, 'chrome.tabs.create not called');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete global.chrome;
  }
}

async function testDispatcherSwitchTabClaimsUnownedTarget() {
  console.log('\n--- dispatcher switch_tab selects unowned target without focus transfer by default ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const registry = buildRegistryMock({ knownAgents: ['agent_a'] });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'chrome://newtab/', title: 'New Tab', active: true, windowId: 1 },
    tabs: [{ id: 20, url: 'https://google.com/', title: 'Google', active: false, windowId: 1 }]
  });
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'switch_tab',
      params: { tabId: 20, agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(result && result.success === true, 'switch_tab succeeded');
    check(registry._bindCalls.length === 1 && registry._bindCalls[0].tabId === 20, 'switch_tab bound target tab 20');
    check(chromeMock.updateCalls.length === 0, 'switch_tab did not foreground target by default');
    check(typeof result.ownershipToken === 'string', 'switch_tab returned ownershipToken');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete global.chrome;
  }
}

async function testDispatcherSwitchTabActiveTrueForegroundsTarget() {
  console.log('\n--- dispatcher switch_tab active:true foregrounds target explicitly ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const registry = buildRegistryMock({ knownAgents: ['agent_a'] });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'chrome://newtab/', title: 'New Tab', active: true, windowId: 1 },
    tabs: [{ id: 20, url: 'https://google.com/', title: 'Google', active: false, windowId: 1 }]
  });
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'switch_tab',
      params: { tabId: 20, active: true, agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(result && result.success === true, 'switch_tab active:true succeeded');
    check(registry._bindCalls.length === 1 && registry._bindCalls[0].tabId === 20, 'switch_tab active:true bound target tab 20');
    check(chromeMock.updateCalls.length === 1 && chromeMock.updateCalls[0].updates.active === true, 'switch_tab active:true foregrounded target');
    check(chromeMock.windowUpdateCalls.length === 1 && chromeMock.windowUpdateCalls[0].updates.focused === true, 'switch_tab active:true focused target window');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete global.chrome;
  }
}

async function testDispatcherSwitchTabRejectsOtherOwnedTarget() {
  console.log('\n--- dispatcher switch_tab rejects other-owned target before focus transfer ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const registry = buildRegistryMock({ knownAgents: ['agent_a', 'agent_b'], owners: [[20, 'agent_b']] });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'chrome://newtab/', title: 'New Tab', active: true, windowId: 1 },
    tabs: [{ id: 20, url: 'https://google.com/', title: 'Google', active: false, windowId: 1 }]
  });
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'switch_tab',
      params: { tabId: 20, agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(result && result.code === 'TAB_NOT_OWNED', 'switch_tab rejects with TAB_NOT_OWNED');
    check(chromeMock.updateCalls.length === 0, 'chrome.tabs.update not called');
    check(chromeMock.createCalls.length === 0, 'chrome.tabs.create not called');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete global.chrome;
  }
}

async function testDispatcherOpenTabSyntheticChangeReport() {
  console.log('\n--- dispatcher open_tab returns synthetic change_report without focus transfer ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  if (typeof dispatcher._setChangeReportsEnabledForTest === 'function') {
    dispatcher._setChangeReportsEnabledForTest(true);
  }
  const registry = buildRegistryMock({ knownAgents: ['agent_a'] });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'https://google.com/', title: 'Google', active: true, windowId: 1 },
    tabs: [],
    nextTabId: 40
  });
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'open_tab',
      params: { url: 'https://example.com', agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(result && result.success === true, 'open_tab succeeded');
    check(chromeMock.createCalls.length === 1 && chromeMock.createCalls[0].active === false, 'open_tab created background tab');
    check(result && result.change_report, 'open_tab attached change_report');
    check(result.change_report.url.before === null, 'open_tab change_report url.before is null');
    check(result.change_report.url.after === 'https://example.com', 'open_tab change_report url.after is created URL');
    check(result.change_report.url.changed === true, 'open_tab change_report url.changed is true');
    check(result.change_report.focus_shift === null, 'open_tab change_report focus_shift is null');
    check(result.change_report.partial === true, 'open_tab change_report marks partial synthetic report');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete global.chrome;
  }
}

async function testDispatcherOpenTabHonorsChangeReportToggleOff() {
  console.log('\n--- dispatcher open_tab omits change_report when toggle is off ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  if (typeof dispatcher._setChangeReportsEnabledForTest === 'function') {
    dispatcher._setChangeReportsEnabledForTest(false);
  }
  const registry = buildRegistryMock({ knownAgents: ['agent_a'] });
  globalThis.fsbAgentRegistryInstance = registry;
  installChromeForDispatcher({
    activeTab: { id: 10, url: 'https://google.com/', title: 'Google', active: true, windowId: 1 },
    tabs: [],
    nextTabId: 41
  });
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'open_tab',
      params: { url: 'https://example.org', agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(result && result.success === true, 'open_tab succeeded with toggle off');
    check(!result.change_report, 'open_tab omitted change_report with toggle off');
  } finally {
    if (typeof dispatcher._setChangeReportsEnabledForTest === 'function') {
      dispatcher._setChangeReportsEnabledForTest(true);
    }
    delete globalThis.fsbAgentRegistryInstance;
    delete global.chrome;
  }
}

async function testDispatcherCloseTabClosesBackgroundOwnedTab() {
  console.log('\n--- dispatcher close_tab closes background owned tab and releases ownership ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  if (typeof dispatcher._setChangeReportsEnabledForTest === 'function') {
    dispatcher._setChangeReportsEnabledForTest(true);
  }
  const registry = buildRegistryMock({
    knownAgents: ['agent_a'],
    owners: [[20, 'agent_a']],
    metadata: [[20, { ownershipToken: 'tok-agent_a-20', incognito: false, windowId: 1 }]],
    agentWindowIds: { agent_a: 1 }
  });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'https://google.com/', title: 'Google', active: true, windowId: 1 },
    tabs: [{ id: 20, url: 'https://example.com/', title: 'Example', active: false, windowId: 1 }]
  });
  const windowNotes = [];
  globalThis.fsbNoteTabClosingInWindow = (windowId) => { windowNotes.push(windowId); };
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'close_tab',
      params: { tabId: 20, agentId: 'agent_a', ownershipToken: 'tok-agent_a-20' }
    });
    check(result && result.success === true, 'close_tab succeeded');
    check(windowNotes.length === 0,
      'closing a background tab brings nothing forward, so its window is not noted');
    check(result.closed === true, 'close_tab reports closed:true');
    check(result.wasActive === false, 'close_tab reports wasActive:false for background tab');
    check(chromeMock.removeCalls.length === 1 && chromeMock.removeCalls[0] === 20, 'chrome.tabs.remove called for target tab');
    check(registry._releaseCalls.length === 1 && registry._releaseCalls[0] === 20, 'registry.releaseTab called after close');
    check(result && result.change_report, 'close_tab attached change_report');
    check(result.change_report.url.before === 'https://example.com/', 'close_tab change_report url.before is closed URL');
    check(result.change_report.url.after === null, 'close_tab change_report url.after is null');
    check(result.change_report.focus_shift === null, 'close_tab change_report focus_shift is null');
    check(result.change_report.partial === true, 'close_tab change_report marks partial synthetic report');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete globalThis.fsbNoteTabClosingInWindow;
    delete global.chrome;
  }
}

async function testDispatcherCloseTabRejectsActiveByDefault() {
  console.log('\n--- dispatcher close_tab rejects active tab without allow_active ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const registry = buildRegistryMock({
    knownAgents: ['agent_a'],
    owners: [[10, 'agent_a']],
    metadata: [[10, { ownershipToken: 'tok-agent_a-10', incognito: false, windowId: 1 }]],
    agentWindowIds: { agent_a: 1 }
  });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'https://google.com/', title: 'Google', active: true, windowId: 1 },
    tabs: []
  });
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'close_tab',
      params: { tabId: 10, agentId: 'agent_a', ownershipToken: 'tok-agent_a-10' }
    });
    check(result && result.success === false, 'close_tab active reject returns failure');
    check(result.errorCode === 'active_tab_close_rejected', 'close_tab active reject has typed errorCode');
    check(chromeMock.removeCalls.length === 0, 'chrome.tabs.remove not called for protected active tab');
    check(registry._releaseCalls.length === 0, 'registry.releaseTab not called for protected active tab');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete global.chrome;
  }
}

async function testDispatcherCloseTabAllowActiveClosesActiveTab() {
  console.log('\n--- dispatcher close_tab allow_active:true closes active owned tab ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const registry = buildRegistryMock({
    knownAgents: ['agent_a'],
    owners: [[10, 'agent_a']],
    metadata: [[10, { ownershipToken: 'tok-agent_a-10', incognito: false, windowId: 1 }]],
    agentWindowIds: { agent_a: 1 }
  });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'https://google.com/', title: 'Google', active: true, windowId: 1 },
    tabs: []
  });
  // Each note records how many tabs had been removed when it was taken.
  const windowNotes = [];
  globalThis.fsbNoteTabClosingInWindow = (windowId) => {
    windowNotes.push({ windowId, removedBefore: chromeMock.removeCalls.length });
  };
  try {
    const result = await dispatcher.dispatchMcpToolRoute({
      tool: 'close_tab',
      params: { tabId: 10, allow_active: true, agentId: 'agent_a', ownershipToken: 'tok-agent_a-10' }
    });
    check(result && result.success === true, 'close_tab allow_active:true succeeded');
    check(result.wasActive === true, 'close_tab allow_active:true reports wasActive:true');
    check(chromeMock.removeCalls.length === 1 && chromeMock.removeCalls[0] === 10, 'chrome.tabs.remove called for active target');
    check(registry._releaseCalls.length === 1 && registry._releaseCalls[0] === 10, 'registry.releaseTab called for active target');
    check(windowNotes.length === 1 && windowNotes[0].windowId === 1 && windowNotes[0].removedBefore === 0,
      'closing the active tab notes its window before the tab is removed');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete globalThis.fsbNoteTabClosingInWindow;
    delete global.chrome;
  }
}

// Orphans: tabs an agent opened and then left. Driven through the real
// registry and dispatcher: another agent sees them in list_tabs, may close
// them or take them over, and still cannot close the user's own tab.
async function testOrphanTabsCanBeListedClosedAndTakenOver() {
  console.log('\n--- orphan tabs: listed, closed and taken over; user tabs stay closed ---');
  const registryPath = require.resolve('../extension/utils/agent-registry.js');
  delete require.cache[registryPath];
  const { AgentRegistry } = require(registryPath);
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 50, url: 'https://mail.example.com/', title: 'User mail', windowId: 1, active: true },
    nextTabId: 600
  });
  const registry = new AgentRegistry();
  globalThis.fsbAgentRegistryInstance = registry;
  const ownerReleased = [];
  globalThis.FsbTriggerLifecycle = { handleTriggerOwnerReleased: async (agentId) => { ownerReleased.push(agentId); } };
  const openTab = async (agentId, url) => dispatcher.dispatchMcpToolRoute({ tool: 'open_tab', params: { url, agentId } });
  const listTabs = async (agentId) => dispatcher.dispatchMcpToolRoute({ tool: 'list_tabs', params: { agentId } });
  try {
    const A = (await registry.registerAgent()).agentId;
    const first = await openTab(A, 'https://example.com/one');
    const second = await openTab(A, 'https://example.com/two');
    check(first.success === true && second.success === true && first.tabId === 600 && second.tabId === 601,
      'agent A opens tabs 600 and 601');
    const released = await dispatcher.dispatchMcpMessageRoute({ type: 'agent:release', payload: { agentId: A } });
    check(released.success === true && released.released === true, 'agent:release releases A');
    check(ownerReleased.length === 1 && ownerReleased[0] === A, 'agent:release stops the agent\'s triggers');

    const B = (await registry.registerAgent()).agentId;
    const own = await openTab(B, 'https://example.com/mine');
    check(own.success === true && own.tabId === 602, 'agent B opens its own tab 602');
    let listed = await listTabs(B);
    check(listed.success === true && JSON.stringify(listed.tabs.map((tab) => tab.id)) === '[602]'
      && listed.totalTabs === 1, 'list_tabs still counts only B\'s own tabs');
    check(Array.isArray(listed.orphanTabs) && JSON.stringify(listed.orphanTabs.map((tab) => tab.id)) === '[600,601]',
      'list_tabs lists A\'s tabs as orphanTabs');

    const closed = await dispatcher.dispatchMcpToolRoute({ tool: 'close_tab', params: { tabId: 600, agentId: B } });
    check(closed.success === true && chromeMock.removeCalls.includes(600), 'B closes orphan 600');
    check(registry.isOrphanTab(600) === false && registry._orphanCloseClaims.size === 0,
      'the closed orphan is forgotten and its reservation dropped');

    const userClose = await dispatcher.dispatchMcpToolRoute({
      tool: 'close_tab',
      params: { tabId: 50, agentId: B, allow_active: true }
    });
    check(userClose.success === false && userClose.code === 'TAB_NOT_OWNED' && !chromeMock.removeCalls.includes(50),
      'B still cannot close the user\'s tab');

    const taken = await dispatcher.dispatchMcpToolRoute({ tool: 'switch_tab', params: { tabId: 601, agentId: B } });
    check(taken.success === true && registry.getOwner(601) === B, 'B takes over orphan 601 with switch_tab');
    listed = await listTabs(B);
    check(JSON.stringify(listed.tabs.map((tab) => tab.id).sort()) === '[601,602]' && listed.orphanTabs === undefined,
      'list_tabs shows the taken-over tab as B\'s and no orphans');

    // An orphan in another window cannot be taken over: every later call on
    // it would fail the gate's cross-window check.
    const C = (await registry.registerAgent()).agentId;
    const far = await openTab(C, 'https://example.com/far');
    await chrome.tabs.update(far.tabId, { windowId: 2 });
    await registry.releaseAgent(C);
    const farSwitch = await dispatcher.dispatchMcpToolRoute({ tool: 'switch_tab', params: { tabId: far.tabId, agentId: B } });
    check(farSwitch.success === false && farSwitch.code === 'TAB_OUT_OF_SCOPE' && registry.isOrphanTab(far.tabId),
      'switch_tab refuses an orphan outside B\'s window and leaves it an orphan');
    const farNavigate = await dispatcher.dispatchMcpToolRoute({
      tool: 'navigate',
      params: { tabId: far.tabId, url: 'https://example.com/elsewhere', agentId: B }
    });
    check(farNavigate.success === false && farNavigate.code === 'TAB_OUT_OF_SCOPE',
      'navigate refuses the same orphan');

    // navigate binds an orphan before it navigates.
    const E = (await registry.registerAgent()).agentId;
    const near = await openTab(E, 'https://example.com/near');
    await registry.releaseAgent(E);
    let ownerAtUpdate = 'unset';
    const update = chrome.tabs.update;
    chrome.tabs.update = async (tabId, updates) => {
      if (tabId === near.tabId && updates && updates.url) ownerAtUpdate = registry.getOwner(tabId);
      return update(tabId, updates);
    };
    const navigated = await dispatcher.dispatchMcpToolRoute({
      tool: 'navigate',
      params: { tabId: near.tabId, url: 'https://example.com/next', agentId: B }
    });
    chrome.tabs.update = update;
    check(navigated.success === true && ownerAtUpdate === B && registry.getOwner(near.tabId) === B,
      'navigate takes the orphan over before the navigation starts');
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete globalThis.FsbTriggerLifecycle;
    delete global.chrome;
  }
}

// When the active tab closes, Chrome brings a neighbour forward by itself.
// Runs background.js's orphan listeners against fake browser events: an
// orphan brought forward that way stays an orphan, one the user picks later
// becomes the user's.
async function testBackgroundKeepsOrphanChromeBringsForward() {
  console.log('\n--- background: an orphan Chrome brings forward after a close stays an orphan ---');
  const source = readWorkerSource();
  const start = source.indexOf('// An orphan (a tab an agent opened and then left) becomes the user\'s once the');
  const end = source.indexOf('// Send periodic heartbeats to keep port connections validated', start);
  check(start !== -1 && end > start, 'background.js orphan listener block found');
  if (start === -1 || end <= start) return;

  let now = 1000;
  const listeners = { removed: [], activated: [], committed: [] };
  const orphans = new Set([601, 602, 603]);
  const context = {
    Date: { now: () => now },
    Map,
    chrome: {
      tabs: {
        onRemoved: { addListener: (fn) => listeners.removed.push(fn) },
        onActivated: { addListener: (fn) => listeners.activated.push(fn) }
      },
      webNavigation: { onCommitted: { addListener: (fn) => listeners.committed.push(fn) } }
    },
    fsbAgentRegistryInstance: {
      isOrphanTab: (tabId) => orphans.has(tabId),
      forgetOrphanTab: async (tabId) => orphans.delete(tabId)
    }
  };
  context.globalThis = context;
  vm.runInNewContext(source.slice(start, end), context, { filename: 'extension/background.js' });
  const removed = (tabId, removeInfo) => listeners.removed.forEach((fn) => fn(tabId, removeInfo));
  const activated = (tabId, windowId) => listeners.activated.forEach((fn) => fn({ tabId, windowId }));

  check(listeners.removed.length === 1 && listeners.activated.length === 1
    && typeof context.fsbNoteTabClosingInWindow === 'function',
    'background.js listens for closed and activated tabs and offers close_tab its window note');

  // tabs.onRemoved first, as Chrome sends it.
  removed(600, { windowId: 1, isWindowClosing: false });
  now += 10;
  activated(601, 1);
  check(orphans.has(601), 'an orphan brought forward right after a close in its window stays an orphan');

  now += 4000;
  activated(601, 1);
  check(!orphans.has(601), 'the same orphan picked by the user later becomes the user\'s');

  // close_tab notes its window before the removal, so the activation may
  // arrive before tabs.onRemoved.
  now += 4000;
  context.fsbNoteTabClosingInWindow(1);
  now += 5;
  activated(602, 1);
  removed(604, { windowId: 1, isWindowClosing: false });
  check(orphans.has(602), 'close_tab\'s note holds even when the activation arrives before tabs.onRemoved');

  // A close in another window says nothing about this one.
  now += 4000;
  removed(700, { windowId: 2, isWindowClosing: false });
  now += 5;
  activated(603, 1);
  check(!orphans.has(603), 'a close in another window does not hold an orphan the user brings forward');
}

function testBrowserFailureMessagesBecomeCodes() {
  console.log('\n--- the browser\'s own failure messages become codes ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const { mcpBrowserFailureCode } = require('../extension/ws/mcp-tool-dispatcher.js');
  // Chrome's messages, then Safari's.
  const gone = [
    'No tab with id: 12.',
    'No tab with given id 12.',
    'No window with id: 3.',
    'No current window',
    'Browser windows not allowed.',
    'Invalid call to tabs.get(). Tab not found.',
    'Invalid call to tabs.remove(). Tab \'12\' was not found.',
    'Invalid call to windows.update(). Window not found.'
  ];
  for (const message of gone) {
    check(mcpBrowserFailureCode(message) === 'tab_unavailable', 'tab_unavailable: ' + message);
  }
  const refusedUrl = [
    'Invalid url: "htp:/nowhere".',
    'JavaScript URLs are not allowed in API based extension navigations. Use chrome.scripting.executeScript instead.',
    'Cannot navigate to a devtools:// page.',
    'Cannot navigate to a file URL without local file access.',
    'I\'m sorry. I\'m afraid I can\'t do that.',
    'Invalid call to tabs.update(). The \'url\' value is invalid, because it cannot be a JavaScript URL.'
  ];
  for (const message of refusedUrl) {
    check(mcpBrowserFailureCode(message) === 'mcp_route_invalid_params', 'mcp_route_invalid_params: ' + message);
  }
  // Only the start of a message counts, and anything else is the tool's failure.
  const other = [
    'The tab strip is not ready',
    // The tab is still there, and a retry is the right next step.
    'Tabs cannot be edited right now (user may be dragging a tab).',
    'The page said: No tab with id: 12.',
    'Invalid call to tabs.query(). Something else was not found.',
    'Element not found',
    '',
    undefined,
    null,
    42
  ];
  for (const message of other) {
    check(mcpBrowserFailureCode(message) === 'tool_failed', 'tool_failed: ' + JSON.stringify(message));
  }
}

async function testDispatcherTabToolsNameWhatFailed() {
  console.log('\n--- switch_tab, close_tab and list_tabs name what failed ---');
  delete require.cache[require.resolve('../extension/ws/mcp-tool-dispatcher.js')];
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const registry = buildRegistryMock({
    knownAgents: ['agent_a'],
    owners: [[20, 'agent_a'], [21, 'agent_a']],
    metadata: [
      [20, { ownershipToken: 'tok-agent_a-20', incognito: false, windowId: 1 }],
      [21, { ownershipToken: 'tok-agent_a-21', incognito: false, windowId: 1 }]
    ],
    agentWindowIds: { agent_a: 1 }
  });
  globalThis.fsbAgentRegistryInstance = registry;
  const chromeMock = installChromeForDispatcher({
    activeTab: { id: 10, url: 'https://google.com/', title: 'Google', active: true, windowId: 1 },
    tabs: [{ id: 21, url: 'https://example.com/', title: 'Example', active: false, windowId: 1 }]
  });
  // Chrome's own words for a tab that is gone.
  const realGet = global.chrome.tabs.get;
  global.chrome.tabs.get = async (tabId) => {
    if (tabId === 20 || tabId === 30) throw new Error('No tab with id: ' + tabId + '.');
    return realGet(tabId);
  };
  const results = [];
  try {
    // Tab 30 is nobody's, so switch_tab may claim it; it closed before the claim.
    const switched = await dispatcher.dispatchMcpToolRoute({
      tool: 'switch_tab',
      params: { tabId: 30, agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(switched.success === false && switched.errorCode === 'tab_unavailable', 'switch_tab to a closed tab is tab_unavailable');
    check(switched.error === 'switch_tab failed: No tab with id: 30.' && switched.tabId === 30,
      'with Chrome\'s own message and the tab id');
    check(registry._bindCalls.length === 0, 'and claims nothing');
    results.push(switched);

    const closedAlready = await dispatcher.dispatchMcpToolRoute({
      tool: 'close_tab',
      params: { tabId: 20, agentId: 'agent_a', ownershipToken: 'tok-agent_a-20' }
    });
    check(closedAlready.success === false && closedAlready.errorCode === 'tab_unavailable' && closedAlready.tabId === 20,
      'close_tab on a tab that is already closed is tab_unavailable');
    check(/list_tabs/.test(closedAlready.recoveryHint) && /open_tab/.test(closedAlready.recoveryHint),
      'the hint names list_tabs and open_tab');
    check(chromeMock.removeCalls.length === 0, 'and nothing is removed');
    results.push(closedAlready);

    global.chrome.tabs.remove = async () => { throw new Error('The tab would not close'); };
    const wouldNotClose = await dispatcher.dispatchMcpToolRoute({
      tool: 'close_tab',
      params: { tabId: 21, agentId: 'agent_a', ownershipToken: 'tok-agent_a-21' }
    });
    check(wouldNotClose.success === false && wouldNotClose.errorCode === 'tool_failed',
      'a close the browser fails for another reason is tool_failed');
    check(wouldNotClose.error === 'close_tab failed: The tab would not close', 'with the browser\'s own message');
    check(registry._owners.get(21) === 'agent_a', 'and the tab stays the agent\'s');
    results.push(wouldNotClose);

    registry.getAgentTabs = () => { throw new Error('The registry is not ready'); };
    const listed = await dispatcher.dispatchMcpToolRoute({
      tool: 'list_tabs',
      params: { agentId: 'agent_a' },
      payload: { agentId: 'agent_a' }
    });
    check(listed.success === false && listed.errorCode === 'tool_failed'
      && listed.error === 'list_tabs failed: The registry is not ready', 'a list_tabs that throws is tool_failed');
    results.push(listed);

    for (const result of results) {
      check(result.errorCode !== 'mcp_route_unavailable' && !/route/i.test(result.recoveryHint),
        result.tool + ' does not read as a missing route');
    }
  } finally {
    delete globalThis.fsbAgentRegistryInstance;
    delete global.chrome;
  }
}

async function run() {
  testBrowserFailureMessagesBecomeCodes();
  await testDispatcherTabToolsNameWhatFailed();
  await testBridgeOpenTabBypassesResolver();
  await testBridgeNavigateZeroOwnedFallback();
  await testBridgeSwitchTabBypassesResolver();
  await testBridgeCloseTabUsesDispatcherSyntheticChangeReport();
  await testDispatcherNavigateCreatesBackgroundTabWhenZeroOwned();
  await testDispatcherNavigateRejectsOtherOwnedExplicitTarget();
  await testDispatcherSwitchTabClaimsUnownedTarget();
  await testDispatcherSwitchTabActiveTrueForegroundsTarget();
  await testDispatcherSwitchTabRejectsOtherOwnedTarget();
  await testDispatcherOpenTabSyntheticChangeReport();
  await testDispatcherOpenTabHonorsChangeReportToggleOff();
  await testDispatcherCloseTabClosesBackgroundOwnedTab();
  await testDispatcherCloseTabRejectsActiveByDefault();
  await testDispatcherCloseTabAllowActiveClosesActiveTab();
  await testOrphanTabsCanBeListedClosedAndTakenOver();
  await testBackgroundKeepsOrphanChromeBringsForward();

  console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  failed++;
  console.error('  FAIL: uncaught error:', err && err.stack ? err.stack : err);
  console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
  process.exit(1);
});
