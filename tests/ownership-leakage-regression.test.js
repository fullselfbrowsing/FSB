'use strict';

/**
 * Who holds a tab: the page's Stop and Take control end an outside agent's use
 * of that tab and of no other, and an agent's new tabs stay its own.
 *
 * Run: node tests/ownership-leakage-regression.test.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const BACKGROUND_PATH = path.resolve(__dirname, '../extension/background.js');
// The autopilot's tool layer (replaced ai/agent-loop.js).
const AGENT_LOOP_PATH = path.resolve(__dirname, '../extension/ai/loop-tools.js');
const MCP_BRIDGE_PATH = path.resolve(__dirname, '../extension/ws/mcp-bridge-client.js');
const REGISTRY_PATH = require.resolve('../extension/utils/agent-registry.js');

const backgroundSource = fs.readFileSync(BACKGROUND_PATH, 'utf8');
const agentLoopSource = fs.readFileSync(AGENT_LOOP_PATH, 'utf8');
const mcpBridgeSource = fs.readFileSync(MCP_BRIDGE_PATH, 'utf8');

function extractNamedFunction(source, name) {
  const asyncStart = source.indexOf('async function ' + name + '(');
  const start = asyncStart >= 0 ? asyncStart : source.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('Function not found: ' + name);
  const brace = source.indexOf('{', start);
  let depth = 0;
  for (let index = brace; index < source.length; index++) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('Unbalanced function: ' + name);
}

function createStorageArea() {
  const store = {};
  return {
    async get(key) {
      if (typeof key === 'string') return store[key] === undefined ? {} : { [key]: store[key] };
      return Object.assign({}, store);
    },
    async set(value) { Object.assign(store, value); },
    async remove(key) { delete store[key]; }
  };
}

async function testStopOutsideAgent() {
  globalThis.chrome = {
    runtime: { id: 'ownership-leakage-test', getURL: (value) => 'chrome-extension://ownership-leakage-test/' + value },
    storage: { session: createStorageArea(), local: createStorageArea(), onChanged: { addListener() {} } },
    tabs: { async get(tabId) { return { id: tabId, windowId: 1, active: true, incognito: false }; } }
  };
  delete require.cache[REGISTRY_PATH];
  const { AgentRegistry } = require(REGISTRY_PATH);
  const registry = new AgentRegistry();
  registry.setCap(8);

  const events = [];
  const rested = [];   // whose motion the toolbar icon was told to end
  const pills = new Map();
  const context = {
    fsbActionIcon: { endActivity: (owner) => { rested.push(owner); } },
    chrome: globalThis.chrome,
    FsbHeadsUp: { PAGE: 'ui/heads-up.html' },
    fsbAgentRegistryInstance: registry,
    fsbDelegationControllerInstance: { getSnapshot: () => ({ terminal: context.delegationOver ? { code: 'completed' } : null }) },
    activeSessions: new Map(),
    mcpVisualSessionManager: {
      getTokenForTab: (tabId) => (pills.has(tabId) ? 'pill_' + tabId : null),
      getSession: (token) => pills.get(Number(token.slice(5)))
    },
    MCPVisualSessionLifecycleUtils: { async clearVisualSession(tabId, { reason }) { events.push('kept pill ' + tabId + ' ' + reason); await globalThis.chrome.storage.session.remove('mcpVisualSession:' + tabId); } },
    async clearMcpVisualSession(token) { events.push('pill'); pills.delete(Number(token.slice(5))); },
    async fsbHandleDelegationCommand(command) { events.push(command.type + ' ' + command.delegationId); return { ok: context.delegationStops === true }; },
    handleStopAutomation(request, sender, respond) {
      events.push('stop');
      assert.strictEqual(sender.url, globalThis.chrome.runtime.getURL('ui/heads-up.html'));
      context.activeSessions.delete(request.sessionId);
      respond({ success: context.sessionStops !== false });
    }
  };
  context.globalThis = context;
  vm.createContext(context);
  ['fsbStopLocalAutomationForTakeControl', 'fsbDelegationOwning', 'fsbStopOutsideAgent', 'fsbOutsidePill', 'fsbHeadsUpForeignOwner']
    .forEach((name) => vm.runInContext(extractNamedFunction(backgroundSource, name), context));
  const release = registry.releaseTab.bind(registry);
  registry.releaseTab = async (tabId) => { events.push('release'); return release(tabId); };
  const said = () => events.splice(0);
  const foreign = async (tabId) => JSON.parse(JSON.stringify(await context.fsbHeadsUpForeignOwner(tabId)));

  assert.strictEqual(await context.fsbStopOutsideAgent(20), false, 'nothing to stop in a free tab');
  assert.strictEqual(await foreign(20), null);

  const A = (await registry.registerAgent()).agentId;
  const binding = await registry.bindTab(A, 20);
  await registry.bindTab(A, 21);
  await globalThis.chrome.storage.session.set({ fsbAgentClientLabels: { [A]: 'Claude' } });
  pills.set(20, { clientLabel: 'Claude Code', lifecycle: 'running' });
  assert.deepStrictEqual(await foreign(20), { agentId: A, label: 'Claude', working: true, delegationId: null });
  assert.deepStrictEqual(await foreign(21), { agentId: A, label: 'Claude', working: false, delegationId: null });
  assert.strictEqual(await context.fsbStopOutsideAgent(20), true);
  assert.deepStrictEqual(said(), ['release', 'pill']);
  assert.deepStrictEqual(rested.splice(0), [A], 'the toolbar icon rests with the agent the user stopped');
  assert.strictEqual(registry.getOwner(20), null);
  assert.strictEqual(registry.getOwner(21), A, 'only this tab is released');
  assert.strictEqual(registry.isOwnedBy(20, A, binding.ownershipToken), false, 'the old ownership token is void');

  // FSB's own surfaces are not outside agents.
  await registry.getOrRegisterLegacyAgent('headsup');
  await registry.bindTab('legacy:headsup', 22);
  assert.strictEqual(await foreign(22), null);

  // Most clients open no session of their own: FSB keeps one between their calls.
  const kept = (tabId, over) => globalThis.chrome.storage.session.set({ ['mcpVisualSession:' + tabId]: Object.assign({ tabId, agentId: A, client: 'Codex', driver: 'mcp', isFinal: false, deadlineAt: Date.now() + 60000 }, over) });
  await kept(21);
  assert.deepStrictEqual(await foreign(21), { agentId: A, label: 'Claude', working: true, delegationId: null });
  await kept(21, { deadlineAt: Date.now() - 1 });
  assert.strictEqual((await foreign(21)).working, false, 'an agent that has gone quiet is not at work');
  await kept(21);
  assert.strictEqual(await context.fsbStopOutsideAgent(21), true);
  assert.deepStrictEqual(said(), ['release', 'kept pill 21 user_stopped']);
  await kept(22, { agentId: 'legacy:headsup', driver: 'autopilot' });
  assert.strictEqual(await foreign(22), null, 'the session FSB keeps for its own run is not another agent');

  // An agent whose autopilot run works in the tab: the run ends first.
  const B = (await registry.registerAgent()).agentId;
  await registry.bindTab(B, 30);
  context.activeSessions.set('session_1', { agentId: B, tabId: 30, status: 'running' });
  assert.strictEqual(await context.fsbStopOutsideAgent(30), true);
  assert.deepStrictEqual(said(), ['stop', 'release'], 'its run ends before the tab is released');
  assert.strictEqual(registry.hasAgent(B), false, 'an agent without tabs is forgotten');

  const C = (await registry.registerAgent()).agentId;
  await registry.bindTab(C, 40);
  context.activeSessions.set('session_2', { agentId: C, tabId: 40, status: 'running' });
  context.sessionStops = false;
  rested.length = 0;
  assert.strictEqual(await context.fsbStopOutsideAgent(40), false, 'a run that does not stop keeps its tab');
  assert.strictEqual(registry.getOwner(40), C);
  assert.deepStrictEqual(rested, [], 'and the icon goes on for it');
  said();

  // A run handed to a coding agent is stopped as a whole, never tab by tab.
  registry.listDelegationMappings = () => [{ delegationId: 'Delegation_test_12345678', agentId: C }];
  assert.strictEqual((await foreign(40)).delegationId, 'Delegation_test_12345678');
  assert.strictEqual(await context.fsbStopOutsideAgent(40), false);
  assert.strictEqual(registry.getOwner(40), C, 'a stop that is not confirmed releases nothing');
  context.delegationStops = true;
  assert.strictEqual(await context.fsbStopOutsideAgent(40), true);
  assert.deepStrictEqual(said(), ['FSB_DELEGATION_STOP Delegation_test_12345678', 'FSB_DELEGATION_STOP Delegation_test_12345678']);
  context.delegationOver = true;
  assert.strictEqual((await foreign(40)).delegationId, null, 'a run that is over is no longer the holder');

  delete globalThis.chrome;
}

function testActionWiring() {
  assert(backgroundSource.includes("importScripts('utils/agent-tab-spawn-provenance.js')"));
  assert(mcpBridgeSource.includes('provenance.run({ agentId, openerTabId: tabId }, rawExecuteFn)'));
  // The run is told which tabs its own calls opened: runs started from the bar share one agent.
  // So is what brings the run's tab forward (utils/run-attention.js): a tab the run's
  // click opened comes to the front by the browser's doing, not the user's.
  assert(agentLoopSource.includes('provenance.begin({ agentId: session.agentId, openerTabId: tabId, opened: (id) => { run.spawned.add(id); if (attention) attention.spawned(run.sessionId, id); } })'));
  assert(agentLoopSource.includes('bound = await reg.bindTab(session.agentId, target);'));
  assert(backgroundSource.includes('sessionData.agentId = resolvedAgentId'));
}

(async () => {
  await testStopOutsideAgent();
  testActionWiring();
  console.log('PASS ownership leakage regression');
})().catch((error) => {
  console.error('FAIL ownership leakage regression:', error && error.stack ? error.stack : error);
  process.exit(1);
});
