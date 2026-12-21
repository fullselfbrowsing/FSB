'use strict';

/**
 * The read tools pass their arguments to the content script where it reads
 * them, and their results say what they left out:
 *   - read_page's full flag travels inside params (it used to travel at the
 *     top level, where nothing read it, so full: true returned the screen);
 *   - read_page's scope travels there too, only when it is "all": the content
 *     script reads the main content by itself;
 *   - get_dom_snapshot's maxElements travels inside options, only when the
 *     caller gave one, capped at 2000;
 *   - read_page hands back the content script's viewportOnly, framesSkipped
 *     and note as they are;
 *   - get_page_snapshot reports truncated, totalElements and framesSkipped,
 *     with a note on how to reach elements past the cut.
 *
 * The page-side numbers (what counts as cut, which frames are skipped) run
 * against real pages in tests/snapshot-refs.test.mjs.
 *
 * Node 20-safe: vm and fake chrome only; no ports, no global WebSocket.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed += 1; console.log('  PASS:', msg); } else { failed += 1; console.error('  FAIL:', msg); }
}

// ---- the bridge client, loaded as the service worker loads it -------------

function loadBridgeClient() {
  const noop = () => {};
  const context = {
    console,
    Date,
    Math,
    EventTarget,
    CustomEvent,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: noop,
    WebSocket: class { constructor() { this.readyState = 0; } send() {} close() {} },
    chrome: {
      runtime: { id: 'read-tools-test', onMessage: { addListener: noop }, sendMessage: noop },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        session: { get: async () => ({}), set: async () => {} }
      },
      alarms: { create: async () => {}, clear: async () => true, getAll: async () => [] }
    },
    dispatchMcpMessageRoute: async () => ({ success: true }),
    dispatchMcpToolRoute: async () => ({ success: true }),
    resolveAgentTabOrError: async () => ({ success: true, tabId: 7, ownershipToken: null, skipGate: true })
  };
  context.globalThis = context;
  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ws', 'mcp-bridge-client.js'), 'utf8');
  vm.runInNewContext(`${source}\nthis.__readTools = { MCPBridgeClient };`, context, { filename: 'ws/mcp-bridge-client.js' });
  const client = new context.__readTools.MCPBridgeClient({ inboundAuthorityReady: false, delegationAuthorityReady: false });
  const sent = [];
  let reply = { success: true };
  client._sendToContentScript = async (tabId, message) => {
    sent.push({ tabId, message });
    return reply;
  };
  return { client, sent, setReply(value) { reply = value; } };
}

// ---- the dispatcher, for the page snapshot route --------------------------

global.chrome = {
  runtime: { id: 'read-tools-test', getURL: (rel) => `chrome-extension://read-tools-test/${rel || ''}` },
  tabs: {
    async get(tabId) { return { id: tabId, url: 'https://shop.example/catalogue', title: 'Catalogue', status: 'complete' }; },
    async query() { return []; }
  },
  storage: {
    local: { async get() { return {}; }, async set() {}, async remove() {} },
    session: { async get() { return {}; }, async set() {}, async remove() {} },
    onChanged: { addListener() {} }
  }
};
global.automationLogger = { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} };
global.resolveAgentTabOrError = async () => ({ success: true, tabId: 7, ownershipToken: null, skipGate: true });
const dispatcher = require(path.join(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));

async function snapshotWith(reply) {
  const messages = [];
  const client = {
    async _sendToContentScript(tabId, message) {
      messages.push({ tabId, message });
      return reply;
    }
  };
  const result = await dispatcher.dispatchMcpMessageRoute({
    type: 'mcp:get-page-snapshot',
    payload: { agentId: 'agent_read' },
    client
  });
  return { result, messages };
}

async function run() {
  console.log('\n--- read_page sends full where the content script reads it ---');
  {
    const { client, sent } = loadBridgeClient();
    await client._handleReadPage({ agentId: 'agent_read', full: true });
    await client._handleReadPage({ agentId: 'agent_read' });
    await client._handleReadPage({ agentId: 'agent_read', full: 'yes' });
    check(sent.length === 3, 'three content-script messages');
    check(sent[0].message.action === 'readPage' && sent[0].tabId === 7, 'readPage goes to the resolved tab');
    check(sent[0].message.params && sent[0].message.params.full === true, 'full: true arrives as params.full');
    check(!('full' in sent[0].message), 'no top-level full field, which nothing reads');
    check(sent[1].message.params.full === false, 'the default read is the screen');
    check(sent[2].message.params.full === false, 'only a real true asks for the whole page');
    check(!('scope' in sent[1].message.params), 'the default read names no scope');
    await client._handleReadPage({ agentId: 'agent_read', scope: 'all' });
    await client._handleReadPage({ agentId: 'agent_read', scope: 'main' });
    await client._handleReadPage({ agentId: 'agent_read', scope: 'everything' });
    check(sent[3].message.params.scope === 'all', 'scope: "all" arrives as params.scope');
    check(!('scope' in sent[4].message.params) && !('scope' in sent[5].message.params), 'any other scope is the default');
  }

  console.log('\n--- read_page returns what the content script says it left out ---');
  {
    const { client, setReply } = loadBridgeClient();
    const reply = {
      success: true,
      text: '# Catalogue',
      charCount: 11,
      viewportOnly: true,
      framesSkipped: { count: 1, frames: [{ src: '/frame_top', title: 'frame-top' }] },
      note: 'Only the part of the page on screen was read. Call read_page with full: true to read the whole page.'
    };
    setReply(reply);
    const result = await client._handleReadPage({ agentId: 'agent_read' });
    check(result.viewportOnly === true, 'viewportOnly reaches the caller');
    check(result.framesSkipped && result.framesSkipped.count === 1, 'framesSkipped reaches the caller');
    check(typeof result.note === 'string' && result.note.includes('full: true'), 'the note names full: true');
  }

  console.log('\n--- get_dom_snapshot sends maxElements inside options ---');
  {
    const { client, sent } = loadBridgeClient();
    await client._handleGetDOM({ agentId: 'agent_read', maxElements: 300 });
    await client._handleGetDOM({ agentId: 'agent_read' });
    await client._handleGetDOM({ agentId: 'agent_read', maxElements: 50000 });
    await client._handleGetDOM({ agentId: 'agent_read', maxElements: 'lots' });
    await client._handleGetDOM({ agentId: 'agent_read', maxElements: 0 });
    check(sent[0].message.action === 'getDOM', 'getDOM goes to the content script');
    check(sent[0].message.options && sent[0].message.options.maxElements === 300, 'a caller value arrives as options.maxElements');
    check(!('maxElements' in sent[0].message), 'no top-level maxElements, which nothing reads');
    check(!('options' in sent[1].message), 'without a caller value the content script keeps its own default');
    check(sent[2].message.options.maxElements === 2000, 'a larger value is capped at 2000');
    check(!('options' in sent[3].message) && !('options' in sent[4].message), 'a value that is not a positive number is ignored');
  }

  console.log('\n--- get_page_snapshot says when it cut the element list ---');
  {
    const { result, messages } = await snapshotWith({
      success: true,
      markdownSnapshot: '# Catalogue\n> URL: https://shop.example/catalogue',
      refGeneration: 3,
      elementCount: 50,
      truncated: true,
      totalElements: 114
    });
    check(messages.length === 1 && messages[0].message.action === 'getMarkdownSnapshot', 'the snapshot is asked for once');
    check(result.success === true && result.tool === 'get_page_snapshot', 'the snapshot succeeds');
    check(result.elementCount === 50, 'elementCount is the kept count');
    check(result.truncated === true, 'truncated is reported');
    check(result.totalElements === 114, 'totalElements is reported');
    check(typeof result.note === 'string' && result.note.includes('50 of the 114'), 'the note gives both numbers');
    check(/scroll and take another snapshot/.test(result.note) && /CSS selectors/.test(result.note),
      'the note says how to reach the rest');
    check(!/maxElements|charBudget/.test(result.note), 'the note names no parameter (the tool has none)');
  }

  console.log('\n--- a snapshot that kept everything has no note ---');
  {
    const { result } = await snapshotWith({
      success: true,
      markdownSnapshot: '# Small page',
      refGeneration: 1,
      elementCount: 12,
      truncated: false,
      totalElements: 12
    });
    check(result.truncated === false && result.totalElements === 12, 'truncated false with the total');
    check(!('note' in result), 'no note');
    check(!('framesSkipped' in result), 'no framesSkipped');
  }

  console.log('\n--- the snapshot passes on skipped frames and their note ---');
  {
    const framesNote = 'This page has 2 frames that FSB does not read: text and fields inside them are not included.';
    const { result } = await snapshotWith({
      success: true,
      markdownSnapshot: '# Frames',
      refGeneration: 1,
      elementCount: 50,
      truncated: true,
      totalElements: 80,
      framesSkipped: { count: 2, frames: [{ src: '/frame_top', title: 'frame-top' }, { src: '/frame_bottom', title: 'frame-bottom' }] },
      note: framesNote
    });
    check(result.framesSkipped && result.framesSkipped.count === 2, 'framesSkipped reaches the caller');
    check(result.note.includes('50 of the 80') && result.note.includes(framesNote), 'one note carries both the cut and the frames');
  }

  console.log('\n--- an older content script without the new fields ---');
  {
    const { result } = await snapshotWith({ success: true, markdownSnapshot: '# Old', refGeneration: 1, elementCount: 9 });
    check(result.success === true && result.elementCount === 9, 'the snapshot still succeeds');
    check(!('truncated' in result) && !('totalElements' in result) && !('note' in result), 'nothing is guessed');
  }

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
