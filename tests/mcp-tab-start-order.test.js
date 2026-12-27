'use strict';

/**
 * open_tab, switch_tab and a navigate that opens an agent's first tab learn
 * their tab from the action's result, so their visual-session tick runs after
 * the action. Their answer does not wait for that tick or for the page
 * recording it starts (#223): the next action on the tab does, so what
 * happens on a tab keeps its order.
 *
 * Run: node tests/mcp-tab-start-order.test.js
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The bridge client with a dispatcher that answers at once, a visual-session
// tick that takes tickMs and a recording start that takes startMs.
function loadBridge({ tickMs = 5, startMs = 60, tick = null } = {}) {
  const events = [];
  const context = {
    console, Date, Math, EventTarget, CustomEvent, Promise,
    setTimeout, clearTimeout,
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
      events.push(`run:${args.tool}`);
      const tabId = args.tool === 'open_tab' || args.tool === 'navigate' ? 41
        : Number.isFinite(args.params.tabId) ? args.params.tabId : 41;
      return { success: true, tabId, url: 'https://shop.example/' };
    },
    hasMcpToolRoute: () => true,
    getToolByNameOrVerb: (name) => ({ name, _route: 'background', _emitChangeReport: true }),
    wrapWithChangeReport: async (args) => args.execute(),
    resolveAgentTabOrError: async (_agentId, params) => ({
      tabId: Number.isFinite(params.tab_id) ? params.tab_id : 41, ownershipToken: 'tok', skipGate: false
    }),
    MCPVisualSessionLifecycleUtils: {
      recordVisualSessionTick: tick || (async (tabId, _agentId, info) => {
        events.push(`tick:${info.visualReason}`);
        await pause(tickMs);
        return { ok: true, alarmArmed: true };
      }),
      clearVisualSession: async (tabId) => { events.push(`clear:${tabId}`); }
    },
    FsbPageRecorderHost: {
      noteActionStart: async (input) => {
        events.push(`start:${input.reason}`);
        await pause(startMs);
        events.push(`started:${input.reason}`);
      },
      noteActionEnd: () => {}
    },
    globalThis: null
  };
  context.globalThis = context;
  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ws', 'mcp-bridge-client.js'), 'utf8');
  vm.runInNewContext(`${source}\nthis.__bridgeTest = { mcpBridgeClient };`, context, { filename: 'extension/ws/mcp-bridge-client.js' });
  const client = context.__bridgeTest.mcpBridgeClient;
  const act = (tool, reason, params = {}, extra = {}) => client._handleExecuteAction({
    tool, params, agentId: 'agent_a',
    visualSession: { visualReason: reason, client: 'Claude', ...extra }
  });
  return { context, events, client, act };
}

async function timed(promise) {
  const startedAt = Date.now();
  const result = await promise;
  return { result, ms: Date.now() - startedAt };
}

test('open_tab answers without waiting for its tick or the recording it starts', async () => {
  const h = loadBridge();
  const { result, ms } = await timed(h.act('open_tab', 'Opening', { url: 'https://shop.example/' }));
  assert.equal(result.success, true);
  assert.ok(ms < 40, `answered after ${ms} ms`);
  // The tick has begun and the recording has not started.
  assert.deepEqual(h.events, ['run:open_tab', 'tick:Opening']);
  await h.client._tabStarts.get(41);
  assert.deepEqual(h.events, ['run:open_tab', 'tick:Opening', 'start:Opening', 'started:Opening']);
  assert.equal(h.client._tabStarts.size, 0, 'nothing is kept once the tab has started');
});

test('the next action on that tab waits for the tab to start', async () => {
  const h = loadBridge();
  await h.act('open_tab', 'Opening', { url: 'https://shop.example/' });
  const { result, ms } = await timed(h.act('click', 'Clicking', { tab_id: 41, selector: '#buy' }));
  assert.equal(result.success, true);
  assert.ok(ms >= 50, `the click took ${ms} ms`);
  assert.deepEqual(h.events, [
    'run:open_tab', 'tick:Opening', 'start:Opening', 'started:Opening',
    'tick:Clicking', 'start:Clicking', 'started:Clicking', 'run:click'
  ]);
});

test('an action on another tab does not wait', async () => {
  const h = loadBridge({ startMs: 150 });
  await h.act('open_tab', 'Opening', { url: 'https://shop.example/' });
  h.events.length = 0;
  h.context.FsbPageRecorderHost.noteActionStart = async (input) => { h.events.push(`start:${input.reason}`); };
  const { ms } = await timed(h.act('click', 'Clicking', { tab_id: 7, selector: '#buy' }));
  assert.ok(ms < 100, `the click on tab 7 took ${ms} ms`);
  assert.deepEqual(h.events.filter((e) => /Clicking|click/.test(e)), ['tick:Clicking', 'start:Clicking', 'run:click']);
  await h.client._tabStarts.get(41);
});

test('ticks left running on one tab run one after another', async () => {
  const h = loadBridge({ startMs: 40 });
  await h.act('open_tab', 'Opening', { url: 'https://shop.example/' });
  const { ms } = await timed(h.act('switch_tab', 'Switching', { tabId: 41 }));
  assert.ok(ms < 30, `switch_tab answered after ${ms} ms`);
  // Its tick waits for the tab's first one.
  assert.deepEqual(h.events, ['run:open_tab', 'tick:Opening', 'run:switch_tab']);
  await h.client._tabStarts.get(41);
  assert.deepEqual(h.events, [
    'run:open_tab', 'tick:Opening', 'run:switch_tab',
    'start:Opening', 'started:Opening', 'tick:Switching', 'start:Switching', 'started:Switching'
  ]);
  assert.equal(h.client._tabStarts.size, 0);
});

test('a navigate that opens the agent\'s first tab answers the same way', async () => {
  const h = loadBridge();
  h.context.resolveAgentTabOrError = async () => ({ success: false, code: 'NO_OWNED_TAB', agentId: 'agent_a' });
  const { result, ms } = await timed(h.act('navigate', 'Going', { url: 'https://shop.example/' }));
  assert.equal(result.success, true);
  assert.ok(ms < 40, `answered after ${ms} ms`);
  assert.deepEqual(h.events, ['run:navigate', 'tick:Going']);
  await h.client._tabStarts.get(41);
  assert.deepEqual(h.events.slice(-2), ['start:Going', 'started:Going']);
});

test('a final call waits for its tick and its clear, as before', async () => {
  const h = loadBridge();
  const { ms } = await timed(h.act('open_tab', 'Opening', { url: 'https://shop.example/' }, { isFinal: true }));
  assert.ok(ms >= 55, `answered after ${ms} ms`);
  assert.deepEqual(h.events, ['run:open_tab', 'tick:Opening', 'start:Opening', 'started:Opening', 'clear:41']);
  assert.equal(h.client._tabStarts.size, 0);
});

test('a tick that fails is not an unhandled rejection and does not hold the tab', async () => {
  const h = loadBridge({ tick: async () => { throw new Error('storage is gone'); } });
  const warn = console.warn;
  console.warn = () => {};
  try {
    const opened = await h.act('open_tab', 'Opening', { url: 'https://shop.example/' });
    assert.equal(opened.success, true);
    await h.client._tabStarts.get(41);
    assert.equal(h.client._tabStarts.size, 0);
    const clicked = await h.act('click', 'Clicking', { tab_id: 41, selector: '#buy' });
    assert.equal(clicked.success, true);
  } finally {
    console.warn = warn;
  }
});

test('a call without a visual session leaves nothing running', async () => {
  const h = loadBridge();
  const result = await h.client._handleExecuteAction({ tool: 'open_tab', params: { url: 'https://shop.example/' }, agentId: 'agent_a' });
  assert.equal(result.success, true);
  await pause(0);
  assert.deepEqual(h.events, ['run:open_tab']);
  assert.equal(h.client._tabStarts.size, 0);
});
