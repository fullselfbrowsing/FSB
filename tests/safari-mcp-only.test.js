// Exercise the Safari entry points without requiring a signed extension installation.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const test = require('node:test');

const source = file => fs.readFileSync(path.join(__dirname, '../extension', file), 'utf8');
function evaluate(ctx, file) { vm.runInContext(source(file), ctx, { filename: file }); }
function context(chrome = {}) {
  const ctx = vm.createContext({ chrome, __FSB_FORCE_PLATFORM__: 'safari', setTimeout, clearTimeout, URL, crypto: webcrypto, console });
  evaluate(ctx, 'utils/platform-adapter.js');
  return ctx;
}

test('the toolbar opens one regular Control Panel tab across clicks, page changes and worker restarts', async () => {
  const base = 'safari-web-extension://installed/';
  const pages = [{ id: 1, windowId: 5, url: 'https://example.org' }, { id: 2, windowId: 5 }];
  const activations = [];
  const focus = [];
  let click;
  const chrome = {
    runtime: { getURL: suffix => base + suffix },
    action: { onClicked: { addListener: fn => { click = fn; } } },
    tabs: {
      query: async () => pages,
      create: async options => {
        const tab = { id: pages.length + 1, ...options };
        pages.push(tab);
        return tab;
      },
      update: async (id, options) => { activations.push([id, options.active]); }
    },
    windows: { update: async (id, change) => focus.push([id, Object.keys(change).join(',')]) }
  };
  function start() {
    const ctx = context(chrome);
    ctx.armMcpBridge = () => {};
    // The bar's controller, wired as background.js wires it: without the
    // built-in autopilot, a click on the icon opens the Control Panel.
    evaluate(ctx, 'utils/heads-up-controller.js');
    ctx.fsbHeadsUp = ctx.FsbHeadsUp.createHeadsUp({
      chrome,
      canAsk: ctx.FsbPlatform.caps.builtInAI !== false,
      openPanel: tab => ctx.FsbPlatform.openControlPanel(tab)
    });
    const bg = source('background.js');
    const start = bg.indexOf('chrome.action.onClicked.addListener(');
    vm.runInContext(bg.slice(start, bg.indexOf('\n});', start) + 4), ctx);
    // No script injection, popup, navigation subscription or window-resize API is supplied.
    ctx.FsbPlatform.install();
  }
  start();
  await Promise.all([click(pages[0]), click(pages[1])]);
  assert.equal(pages.length, 3);
  assert.equal(pages[2].url, base + 'ui/control_panel.html');
  pages[2].url += '#vault';
  start();
  await click(pages[1]);
  await click(pages[2]);
  assert.equal(pages.length, 3);
  assert.deepEqual(activations, [[3, true], [3, true]]);
  assert.deepEqual(focus, [[5, 'focused'], [5, 'focused']]);
});

test('the worker refuses local, delegated and MCP tasks before touching a tab or restored Autopilot sessions', async () => {
  const ctx = context();
  const bg = source('background.js');
  const dispatcher = source('ws/mcp-tool-dispatcher.js');
  for (const [script, signature] of [
    [bg, 'async function handleStartAutomation('], [bg, 'async function restoreSessionsFromStorage('],
    [bg, 'function fsbHandleDelegationCommand('], [dispatcher, 'async function handleStartAutomationRoute(']
  ]) {
    const i = script.indexOf(signature);
    vm.runInContext(script.slice(i, script.indexOf('\n}', i) + 2), ctx);
  }
  let response;
  await ctx.handleStartAutomation({}, {}, result => { response = result; });
  assert.equal(response.errorCode, 'capability_unavailable');
  for (const type of ['FSB_DELEGATION_START', 'FSB_DELEGATION_RESUME']) {
    assert.equal((await ctx.fsbHandleDelegationCommand({ type })).errorCode, 'capability_unavailable');
  }
  assert.equal((await ctx.handleStartAutomationRoute({ payload: {} })).errorCode, 'capability_unavailable');
  // A worker restart reads no Autopilot sessions or conversations, but the MCP
  // state stored after them (visual sessions, triggers) comes back on Safari too.
  const restored = [];
  ctx.chrome.storage = { session: { get: async () => { restored.push('autopilot sessions'); return {}; } } };
  ctx.restoreConversationSessions = async () => { restored.push('conversations'); };
  ctx.restorePersistedMcpVisualSessions = async () => { restored.push('visual sessions'); };
  ctx.activeSessions = new Map();
  ctx.conversationSessions = new Map();
  ctx.automationLogger = { logServiceWorker() {}, warn: (message, data) => restored.push('warn: ' + data.error) };
  await ctx.restoreSessionsFromStorage();
  assert.deepEqual(restored, ['visual sessions']);
});

test('saved provider settings cannot start discovery, model calls or enrichment', async () => {
  const ctx = context();
  for (const file of ['ai/model-discovery.js', 'ai/universal-provider.js', 'lib/memory/memory-extractor.js']) {
    evaluate(ctx, file);
  }
  const model = await ctx.FSBModelDiscovery.discoverModels('lmstudio', 'existing-key');
  assert.equal(model.ok, false);
  assert.throws(() => vm.runInContext('new UniversalProvider({modelProvider:"lmstudio"})', ctx), /capability_unavailable/);
  const extracted = await vm.runInContext('new MemoryExtractor().extract({})', ctx);
  assert.equal(extracted.length, 0);
  for (const key of ['modelName', 'customEndpoint', 'domOptimization', 'maxIterations', 'voiceInputEnabled']) {
    assert.equal(ctx.FsbPlatform.isUnavailableSetting(key), true, key);
  }
  for (const key of ['enableLogin', 'fsbMcpSessionRecordingEnabled', 'fsbAgentCap', 'fsbTriggerCap', 'elementCacheSize']) {
    assert.equal(ctx.FsbPlatform.isUnavailableSetting(key), false, key);
  }
});

test('MCP lists disabled settings as read-only and refuses a write to them', async () => {
  const saved = { modelName: 'saved-model', maxIterations: 123 };
  const ctx = context({ storage: { local: { get: async () => saved } } });
  evaluate(ctx, 'config/config.js');
  evaluate(ctx, 'ws/mcp-tool-dispatcher.js');
  assert.equal(ctx.FsbSettingsSchema.describe('maxIterations', saved).writable, false);
  assert.equal(ctx.FsbSettingsSchema.describe('debugMode', saved).writable, true);
  const reply = await ctx.handleSetSettingMessageRoute({
    client: { _isDelegationScopedInbound: () => false },
    payload: { agentId: 'direct', key: 'maxIterations', value: '50' }
  });
  assert.equal(reply.errorCode, 'SETTING_UNSUPPORTED');
  assert.equal(saved.maxIterations, 123);
});

test('legacy card approval requires an armed response from the selected top-level Control Panel tab', async () => {
  const base = 'safari-web-extension://installed/';
  const ctx = context({ runtime: { id: 'extension', getURL: name => base + name, sendMessage: async () => {} } });
  evaluate(ctx, 'vault/vault-service.js');
  evaluate(ctx, 'vault/vault-fill.js');
  ctx.FsbPlatform.openControlPanel = async () => ({ id: 17 });
  let time = 0;
  const fill = ctx.FsbVaultFill.createVaultFill({ now: () => time, paymentTimeoutMs: 2000 });
  const details = { title: 'Test card', last4: '1234', merchantDomain: 'example.org' };
  function connect(tabId, frameId) {
    const port = {
      sender: { tab: { id: tabId }, frameId, url: base + 'ui/control_panel.html', id: 'extension' },
      onDisconnect: { addListener(fn) { port.closed = fn; } },
      onMessage: { addListener(fn) { port.answer = fn; } },
      postMessage(msg) { port.prompt = msg; },
      disconnect() { port.disconnected = true; }
    };
    fill.servePaymentApprovalPort(port);
    return port;
  }
  for (const approved of [false, true]) {
    const result = fill.requestPaymentConfirmation(details);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(connect(17, 1).disconnected, true);
    assert.equal(connect(18, 0).disconnected, true);
    const port = connect(17, 0);
    assert.equal(port.prompt.merchant, details.merchantDomain);
    const { requestId, armMs } = port.prompt;
    port.answer({ approved: true, requestId });
    assert.equal(port.disconnected, undefined);
    time += armMs + 1;
    port.answer({ approved: true, requestId: 'expired' });
    assert.equal(port.disconnected, undefined);
    port.answer({ approved, requestId });
    assert.equal((await result).approved, approved);
  }
});

// Replay runs in the Lattice host of Chrome's offscreen document. Safari has
// none, so both replay routes answer at once and name the way to read a
// session instead; the host is never asked.
function replayRoutes(ctx) {
  const dispatcher = source('ws/mcp-tool-dispatcher.js');
  const pick = (signature) => {
    const i = dispatcher.indexOf(signature);
    assert.ok(i >= 0, signature);
    return dispatcher.slice(i, dispatcher.indexOf('\n}', i) + 2);
  };
  vm.runInContext([
    "const MCP_ROUTE_RECOVERY_HINT = 'Use an explicitly supported MCP route or a navigation recovery tool.';",
    pick('function createMcpRouteError('),
    pick('function sessionReplayUnavailableHere('),
    pick('async function handleGetSessionReplayMessageRoute('),
    pick('async function handleReplaySessionRequestMessageRoute('),
    'this.routes = { get: handleGetSessionReplayMessageRoute, replay: handleReplaySessionRequestMessageRoute };'
  ].join('\n'), ctx);
  const asked = [];
  ctx.FsbLatticeReplay = { prepareReplay: async (id) => { asked.push(['prepare', id]); throw new Error('Lattice replay host rejected the request'); } };
  ctx.requestMcpSessionReplay = async (id) => { asked.push(['replay', id]); return { success: true, started: true }; };
  ctx.sanitizeValue = (value) => value;
  return { routes: ctx.routes, asked };
}

test('Safari answers both replay routes at once with what it cannot do and what to use instead', async () => {
  const ctx = context();
  assert.equal(ctx.FsbPlatform.caps.offscreen, false);
  const { routes, asked } = replayRoutes(ctx);
  for (const [route, tool, routeFamily] of [[routes.get, 'get_session_replay', 'observability'], [routes.replay, 'replay_session', 'replay']]) {
    const answer = JSON.parse(JSON.stringify(await route({ payload: { sessionId: 'session-1' } })));
    assert.equal(answer.success, false);
    assert.equal(answer.errorCode, 'mcp_route_unavailable', 'the code the MCP server shows with its recovery hint');
    assert.equal(answer.reason, 'capability_unavailable');
    assert.equal(answer.feature, 'session replay');
    assert.equal(answer.tool, tool);
    assert.equal(answer.routeFamily, routeFamily);
    assert.match(answer.error, /Safari does not have/);
    assert.match(answer.recoveryHint, /get_session_detail/);
  }
  assert.deepEqual(asked, [], 'the replay host is never asked');
});

test('Chrome still prepares and requests replays through the host', async () => {
  const ctx = vm.createContext({ FsbPlatform: { id: 'chrome', caps: { offscreen: true } } });
  const { routes, asked } = replayRoutes(ctx);
  const prepared = await routes.get({ payload: { sessionId: 'session-1' } });
  assert.equal(prepared.error, 'Lattice replay host rejected the request');
  assert.equal((await routes.replay({ payload: { sessionId: 'session-1' } })).started, true);
  assert.deepEqual(JSON.parse(JSON.stringify(asked)), [['prepare', 'session-1'], ['replay', 'session-1']]);
});
