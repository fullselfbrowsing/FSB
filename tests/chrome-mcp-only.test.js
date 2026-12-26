// FSB runs MCP-only wherever FsbPlatform.caps.builtInAI is false
// (extension/utils/platform-adapter.js): Chrome when CHROME_BUILT_IN_AI is set
// to false, Safari when SAFARI_BUILT_IN_AI is (decision 0029; Chrome ships
// with its switch on again since decision 0051, Safari since decision 0063).
// MCP-only means no ask box on the page and no built-in autopilot, run_task
// included. The toolbar opens the Control Panel, and replay_session starts
// without an approval card.
//
// Unless a test says otherwise, "Chrome" and "Safari" below are the browser
// with its switch off: context() loads the adapter with both forced to false.
//
// Every gate is a guard that does nothing where FsbPlatform is undefined, so
// the bar's and the autopilot's suites keep exercising those paths.
// Here the adapter is loaded first, the way background.js, control_panel.html
// and onboarding.html load it, and the gated functions are cut out of their
// files by signature.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const source = file => fs.readFileSync(path.join(ROOT, 'extension', file), 'utf8');
function evaluate(ctx, file) { vm.runInContext(source(file), ctx, { filename: file }); }
const SHIPPED_SWITCH = '\n  var CHROME_BUILT_IN_AI = true;\n';
const SAFARI_SWITCH = '\n  var SAFARI_BUILT_IN_AI = true;\n';
function context(chrome = {}, platform = 'chrome', extra = {}, { builtInAI = false } = {}) {
  const ctx = vm.createContext({
    chrome, __FSB_FORCE_PLATFORM__: platform, setTimeout, clearTimeout, setImmediate,
    URL, crypto: webcrypto, console, TextEncoder, TextDecoder, ...extra
  });
  ctx.self = ctx;
  const adapter = source('utils/platform-adapter.js');
  assert.ok(adapter.includes(SHIPPED_SWITCH), 'the adapter ships with the switch on');
  assert.ok(adapter.includes(SAFARI_SWITCH), 'and with Safari\'s on');
  vm.runInContext(adapter.replace(SHIPPED_SWITCH, '\n  var CHROME_BUILT_IN_AI = ' + builtInAI + ';\n')
    .replace(SAFARI_SWITCH, '\n  var SAFARI_BUILT_IN_AI = ' + builtInAI + ';\n'), ctx, { filename: 'utils/platform-adapter.js' });
  return ctx;
}
// A top-level declaration ends at the first line that starts with "}".
function cut(script, signature) {
  const start = script.indexOf(signature);
  assert.ok(start >= 0, 'missing: ' + signature);
  return script.slice(start, script.indexOf('\n}', start) + 2);
}
// Values built inside a vm context have that realm's prototypes; compare plain copies.
const plain = value => JSON.parse(JSON.stringify(value));
const background = source('background.js');
const dispatcher = source('ws/mcp-tool-dispatcher.js');

test('each browser ships with its switch on, and off it refuses', () => {
  const shipped = context({}, 'chrome', {}, { builtInAI: true });
  assert.equal(shipped.FsbPlatform.id, 'chrome');
  assert.equal(shipped.FsbPlatform.caps.builtInAI, true, 'Chrome ships with the built-in AI on');
  assert.equal(shipped.FsbPlatform.isUnavailableSetting('apiKey'), false, 'and every setting editable');

  const chrome = context();
  assert.equal(chrome.FsbPlatform.id, 'chrome');
  assert.equal(chrome.FsbPlatform.caps.builtInAI, false);
  const refusal = chrome.FsbPlatform.aiUnavailable();
  assert.equal(refusal.success, false);
  assert.equal(refusal.errorCode, 'capability_unavailable');
  assert.equal(refusal.feature, 'autopilot');
  assert.match(refusal.error, /built-in autopilot is off/);
  assert.match(refusal.error, /open_tab, read_page and click/);
  assert.equal(chrome.FsbPlatform.unavailable('built-in AI').code, 'capability_unavailable');

  // Without the built-in AI nothing of it is left: no coding agents, no run_task, no mic.
  assert.deepEqual(plain([chrome.FsbPlatform.caps.delegation, chrome.FsbPlatform.caps.runTask, chrome.FsbPlatform.caps.voiceInput]),
    [false, false, false]);
  assert.deepEqual(plain(chrome.FsbPlatform.delegationUnavailable()), plain(refusal), 'a coding agent gets the same answer');
  assert.deepEqual(plain(chrome.FsbPlatform.runTaskUnavailable()), plain(refusal), 'and so does run_task');

  // Safari has a switch of its own since decision 0063 (tests/safari-autopilot.test.js has what it turns on).
  assert.equal(context({}, 'safari', {}, { builtInAI: true }).FsbPlatform.caps.builtInAI, true, 'Safari ships with the built-in AI on');
  const safari = context({}, 'safari');
  assert.equal(safari.FsbPlatform.caps.builtInAI, false);
  assert.match(safari.FsbPlatform.aiUnavailable().error, /^Safari has no built-in Autopilot/);
  assert.deepEqual(plain(safari.FsbPlatform.runTaskUnavailable()), plain(safari.FsbPlatform.aiUnavailable()));
  assert.equal(safari.FsbPlatform.isUnavailableSetting('apiKey'), true);

  const adapter = source('utils/platform-adapter.js');
  assert.match(adapter, /\n  var CHROME_BUILT_IN_AI = true;\n/, 'one constant turns the built-in AI off again');
  assert.match(adapter, /\n  var SAFARI_BUILT_IN_AI = true;\n/, 'and one does it for Safari');
  assert.ok(!/\.storage\b/.test(adapter), 'the adapter never touches chrome.storage');
});

test('only settings the built-in AI reads become read-only', () => {
  const ctx = context();
  for (const key of ['providerKind', 'agentProviderId', 'modelProvider', 'modelName', 'apiKey', 'customEndpoint',
    'lmstudioBaseUrl', 'maxIterations', 'sttProvider', 'voiceInputEnabled', 'voiceContinuous']) {
    assert.equal(ctx.FsbPlatform.isUnavailableSetting(key), true, key);
  }
  for (const key of ['enableLogin', 'enableSavedPayments', 'debugMode', 'elementCacheSize',
    'animatedActionHighlights', 'fsbMcpSessionRecordingEnabled', 'fsbAgentCap', 'fsbTriggerCap']) {
    assert.equal(ctx.FsbPlatform.isUnavailableSetting(key), false, key);
  }
});

test('the manifest has no side panel, and the APIs the worker needs', () => {
  const manifest = JSON.parse(source('manifest.json'));
  assert.equal(manifest.side_panel, undefined);
  assert.equal(manifest.action.default_popup, undefined, 'a click on the toolbar icon reaches the worker');
  // Without a panel in the manifest, the open-on-click setting Chrome saved for
  // earlier versions does nothing (checked in Chrome 159).
  assert.ok(!manifest.permissions.includes('sidePanel') && !/chrome\.sidePanel/.test(background));
  // offscreen: the Lattice host seals and verifies replays.
  assert.ok(manifest.permissions.includes('offscreen'));
  const imports = background.match(/^importScripts\('([^']+)'\);$/gm);
  assert.equal(imports[0], "importScripts('utils/install-identity.js');");
  assert.equal(imports[1], "importScripts('utils/platform-adapter.js');", 'the adapter loads before config and AI modules');
});

test('the toolbar opens one Control Panel tab across clicks, section links and worker restarts', async () => {
  const base = 'chrome-extension://installed/';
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
      update: async (id, options) => { activations.push([id, options.active]); },
      get: async id => pages.find(page => page.id === id) || null
    },
    windows: { update: async (id, change) => focus.push([id, Object.keys(change).join(',')]) }
    // No storage: a click that reached it would throw.
  };
  chrome.tabs.onRemoved = { addListener() {} };
  chrome.tabs.onActivated = { addListener() {} };
  // The worker's own wiring of the bar, with the ask box off.
  function start() {
    const names = ['fsbHeadsUpDispatch', 'fsbHeadsUpDeliver', 'fsbHeadsUpForeignOwner', 'isRestrictedURL', 'fsbStopOutsideAgent', 'fsbReplayActionLabel', 'fsbSearchHome'];
    const ctx = context(chrome, 'chrome', Object.fromEntries(names.map(name => [name, () => { throw new Error('not here: ' + name); }])));
    ctx.armMcpBridge = () => {};
    ctx.fsbAutomationLifecycleBus = new EventTarget();
    for (const file of ['utils/conversation-log.js', 'utils/tab-conversations.js', 'utils/heads-up-controller.js', 'utils/run-attention.js']) evaluate(ctx, file);
    vm.runInContext(cut(background, 'async function fsbHeadsUpOpenPanel(tab, section) {'), ctx);
    const begin = background.indexOf('const fsbHeadsUp = FsbHeadsUp.createHeadsUp({');
    const click = background.indexOf('chrome.action.onClicked.addListener(');
    vm.runInContext(background.slice(begin, background.indexOf('\n});', click) + 4), ctx);
  }
  start();
  await Promise.all([click(pages[0]), click(pages[1])]);
  assert.equal(pages.length, 3);
  assert.equal(pages[2].url, base + 'ui/control_panel.html');
  assert.equal(pages[2].windowId, 5);
  pages[2].url += '#vault';
  start();
  await click(pages[1]);
  await click(pages[2]);
  assert.equal(pages.length, 3);
  assert.deepEqual(activations, [[3, true], [3, true]]);
  assert.deepEqual(focus, [[5, 'focused'], [5, 'focused']]);
});

test('Incognito and regular clicks share the regular panel, including with only a private window open', async () => {
  const url = 'chrome-extension://installed/ui/control_panel.html';
  const privateTab = { id: 1, windowId: 1, incognito: true };
  const regularTab = { id: 2, windowId: 2, incognito: false };
  const windows = [{ id: 1, incognito: true }];
  const pages = [privateTab];
  const focused = [];
  const activated = [];
  const chrome = {
    runtime: { getURL: () => url },
    tabs: {
      query: async () => pages,
      create: async options => {
        assert.equal(options.windowId, 2);
        const page = { id: 3, incognito: false, ...options };
        pages.push(page);
        return page;
      },
      update: async id => { activated.push(id); }
    },
    windows: {
      getAll: async () => windows,
      create: async options => {
        assert.deepEqual(plain(options), { incognito: false, focused: true, url });
        const page = { id: 3, windowId: 2, incognito: false, url };
        pages.push(page);
        const win = { id: 2, incognito: false, tabs: [page] };
        windows.push(win);
        return win;
      },
      update: async id => { focused.push(id); }
    }
  };
  const open = context(chrome).FsbPlatform.openControlPanel;
  const first = await open(privateTab);
  assert.equal(first.windowId, 2);
  first.pendingUrl = url + '#vault';
  delete first.url;
  assert.equal((await open(privateTab)).id, first.id);
  assert.deepEqual(activated, [3]);
  assert.deepEqual(focused, [2]);

  pages.splice(pages.indexOf(first), 1, regularTab);
  const [fromPrivate, fromRegular] = await Promise.all([open(privateTab), open(regularTab)]);
  assert.equal(fromPrivate.id, fromRegular.id);
  assert.equal(pages.filter(page => page.url === url).length, 1);
  assert.deepEqual(focused, [2, 2]);
});

test('the worker refuses local, delegated and MCP tasks before touching a tab or stored sessions', async () => {
  let storageReads = 0;
  const ctx = context({ storage: { session: { get: async () => { storageReads++; return {}; } } } });
  for (const [script, signature] of [
    [background, 'async function handleStartAutomation(request, sender, sendResponse) {'],
    [background, 'function fsbHandleDelegationCommand(request) {'],
    [dispatcher, 'async function handleStartAutomationRoute({ payload, client }) {']
  ]) {
    vm.runInContext(cut(script, signature), ctx);
  }
  let response;
  await ctx.handleStartAutomation({ task: 'buy milk', tabId: 4 }, {}, result => { response = result; });
  assert.equal(response.errorCode, 'capability_unavailable');
  for (const type of ['FSB_DELEGATION_PREFLIGHT', 'FSB_DELEGATION_START', 'FSB_DELEGATION_RESUME']) {
    assert.equal((await ctx.fsbHandleDelegationCommand({ type })).errorCode, 'capability_unavailable', type);
  }
  assert.equal(ctx.fsbHandleDelegationCommand({ type: 'something-else' }), null);
  assert.equal((await ctx.handleStartAutomationRoute({ payload: {} })).errorCode, 'capability_unavailable');
  assert.equal(storageReads, 0);
});

// Re-pinned when the restore gate moved inside restoreSessionsFromStorage. It
// used to return before the MCP restores too, which have no other caller, so
// every restart on Chrome dropped the trigger cap, the trigger registry's
// reconcile and the MCP visual sessions.
test('a worker restart reads no stored Autopilot session on Chrome but restores the MCP state', async () => {
  const restart = async (withAdapter) => {
    const reads = [];
    const ran = [];
    const ctx = context({ storage: { session: { get: async (keys) => { reads.push(keys); return {}; } } } }, 'chrome', {
      activeSessions: new Map(),
      automationLogger: { info() {}, warn() {}, debug() {}, logServiceWorker() {} },
      restorePersistedMcpVisualSessions: async () => { ran.push('visual-sessions'); },
      MCPVisualSessionLifecycleUtils: { restoreVisualSessionLifecyclesFromStorage: async () => { ran.push('lifecycles'); } },
      FsbTriggerLifecycle: { restoreTriggersFromStorage: async () => { ran.push('triggers'); } },
      FsbTriggerManager: { loadCapFromStorage: async () => { ran.push('trigger-cap'); } }
    });
    if (!withAdapter) vm.runInContext('globalThis.FsbPlatform = undefined;', ctx);
    vm.runInContext(cut(background, 'async function restoreSessionsFromStorage() {'), ctx);
    await ctx.restoreSessionsFromStorage();
    return { reads, ran };
  };
  const chrome = await restart(true);
  assert.deepEqual(chrome.reads, [], 'no stored session is read on Chrome');
  assert.deepEqual(chrome.ran, ['visual-sessions', 'lifecycles', 'triggers', 'trigger-cap'],
    'the MCP visual sessions, triggers and trigger cap are restored');
  const autopilot = await restart(false);
  assert.deepEqual(autopilot.reads, [null], 'where the autopilot runs, stored sessions are scanned');
  assert.deepEqual(autopilot.ran, chrome.ran);
});

test('the runtime router answers the built-in AI actions with the refusal', () => {
  const router = background.slice(
    background.indexOf('const fsbHandleRuntimeMessage = (request, sender, sendResponse) => {'),
    background.indexOf('const delegationCommand = fsbHandleDelegationCommand(request);')
  );
  assert.ok(router.includes("armMcpBridge('runtime.onMessage');"));
  assert.ok(router.includes('globalThis.FsbPlatform?.caps?.builtInAI === false'));
  for (const action of ['test-connection', 'getGrokBuildAuthStatus',
    'beginGrokBuildAuth', 'logoutGrokBuildAuth', 'testAgentProviderConnection']) {
    assert.ok(router.includes(`'${action}'`), action);
  }
  assert.ok(router.includes('sendResponse(globalThis.FsbPlatform.aiUnavailable());'));
});

test('direct MCP clients stay authorized while delegated identities stay blocked', async () => {
  const calls = [];
  const ctx = context();
  Object.assign(ctx, {
    bootstrapAgentRegistry: async () => {},
    fsbAgentRegistryInstance: {
      getAgentForDelegation() {}, listDelegationMappings() {}, getDelegationReleaseReceipt() {}, quarantineAuthority() {}
    },
    FsbDelegationController: { create() { throw new Error('no controller while MCP-only'); } },
    FsbDelegationEventStore: {},
    fsbDelegationRunContexts: new Map(),
    mcpBridgeClient: {
      setInboundAuthorityReady: ready => calls.push(['inbound', ready]),
      isInboundAuthorityReady: () => false,
      setDelegationAuthorityReady: ready => calls.push(['delegation', ready]),
      isDelegationAuthorityReady: () => false
    }
  });
  vm.runInContext('let fsbDelegationBootPromise = null;\n' +
    cut(background, 'async function bootstrapDelegationController() {'), ctx);
  const boot = await vm.runInContext('bootstrapDelegationController()', ctx);
  assert.equal(boot.controller, null);
  assert.deepEqual(calls, [['delegation', false], ['inbound', true]]);
});

test('the bridge answers delegated calls and refused tasks as results, not thrown errors', () => {
  const bridge = source('ws/mcp-bridge-client.js');
  const gate = bridge.slice(bridge.indexOf('async _routeMessage(type, payload, id) {'),
    bridge.indexOf("throw new Error('delegation_authority_not_ready');"));
  // The gate reads caps.delegation since Safari got the autopilot (decision 0063):
  // without the built-in AI that is false too, and the answer is aiUnavailable()'s (test 1).
  assert.ok(gate.includes('if (globalThis.FsbPlatform?.caps?.delegation === false) return globalThis.FsbPlatform.delegationUnavailable();'));
  // run_task has a gate of its own, for the same reason.
  assert.ok(cut(dispatcher, 'async function handleStartAutomationRoute({ payload, client }) {')
    .includes('if (globalThis.FsbPlatform?.caps?.runTask === false) return globalThis.FsbPlatform.runTaskUnavailable();'));
  assert.ok(bridge.includes("response.errorCode === 'vault_sheet_open' || response.errorCode === 'capability_unavailable'"));
});

test('saved provider settings cannot start model discovery', async () => {
  const ctx = context();
  evaluate(ctx, 'ai/model-discovery.js');
  const models = await ctx.FSBModelDiscovery.discoverModels('lmstudio', 'existing-key');
  assert.equal(models.ok, false);
  assert.equal(models.errorCode, 'capability_unavailable');
  // A model call is refused in ai/agent-loop-pi.js (resolveModel); its scenario is in agent-loop-pi-e2e.test.js.
});

test('MCP lists the built-in AI settings as read-only and refuses a write to them', async () => {
  const saved = { modelName: 'saved-model', maxIterations: 123 };
  const ctx = context({ storage: { local: { get: async () => saved } } });
  evaluate(ctx, 'config/config.js');
  evaluate(ctx, 'ws/mcp-tool-dispatcher.js');
  assert.equal(ctx.FsbSettingsSchema.describe('maxIterations', saved).writable, false);
  assert.equal(ctx.FsbSettingsSchema.describe('modelName', saved).writable, false);
  assert.equal(ctx.FsbSettingsSchema.describe('debugMode', saved).writable, true);
  assert.ok(ctx.FsbSettingsSchema.readOnlyKeys().includes('maxIterations'));
  const reply = await ctx.handleSetSettingMessageRoute({
    client: { _isDelegationScopedInbound: () => false },
    payload: { agentId: 'direct', key: 'maxIterations', value: '50' }
  });
  assert.equal(reply.errorCode, 'SETTING_UNSUPPORTED');
  assert.equal(saved.maxIterations, 123);
});

test('replay_session starts without an approval card, with the scopes the card would grant', async () => {
  // fsbReplayIsTrustedUiSender reads the extension's origin from getURL(''),
  // which is how Safari's safari-web-extension://<uuid>/ pages match too.
  const ctx = context({ runtime: { id: 'ext', getURL: (rel) => 'chrome-extension://ext/' + rel } });
  const started = [];
  Object.assign(ctx, {
    prepareSessionReplay: async sessionId => ({ sessionId, replay: { manifestHash: 'hash-1' }, steps: [] }),
    fsbReplayAssertExecutablePreparation() {},
    fsbReplayPublicPreparation: () => ({
      counts: { total: 3 },
      tabs: [{ id: 'tab-a' }, { id: 'tab-b' }],
      steps: [
        { id: 'read', replay: { availability: 'ready' } },
        { id: 'type', replay: { availability: 'approval-once' } },
        { id: 'run-js', replay: { availability: 'approval-per-step' } }
      ]
    }),
    fsbMutatePendingMcpReplayApprovals() { throw new Error('no approval card while MCP-only'); },
    handleReplaySession: async (request, sender, respond) => {
      assert.equal(ctx.fsbReplayIsTrustedUiSender(sender), true);
      started.push(request);
      respond({ success: true, sessionId: 'replay_1', tabId: 9, totalSteps: 3, manifestHash: request.manifestHash });
    }
  });
  const sentinel = background.slice(background.indexOf('const FSB_MCP_REPLAY_SENDER'),
    background.indexOf('\n', background.indexOf('const FSB_MCP_REPLAY_SENDER')));
  vm.runInContext([
    sentinel,
    cut(background, 'function fsbReplayIsTrustedUiSender(sender) {'),
    cut(background, 'async function fsbStartMcpReplayWithoutApproval(sessionId, prepared, preview) {'),
    cut(background, 'async function requestMcpSessionReplay(sessionId) {')
  ].join('\n'), ctx);
  const result = await ctx.requestMcpSessionReplay('recorded_1');
  assert.equal(result.success, true);
  assert.equal(result.status, 'started');
  assert.equal(result.replaySessionId, 'replay_1');
  assert.equal(result.tabCount, 2);
  assert.match(result.message, /get_session_detail/);
  assert.deepEqual(plain(started), [{ sessionId: 'recorded_1', manifestHash: 'hash-1', approvedScopes: ['write', 'step:run-js'] }]);
  // A look-alike object is not the worker's own sender; extension pages still are.
  assert.equal(ctx.fsbReplayIsTrustedUiSender({ id: 'fsb-mcp-replay' }), false);
  assert.equal(ctx.fsbReplayIsTrustedUiSender({ id: 'ext', url: 'chrome-extension://ext/ui/control_panel.html' }), true);
});

test('Enterprise mode holds the autopilot, and an MCP replay still asks the user', async () => {
  const ctx = context({ tabs: { query: async () => [{ id: 4, url: 'https://shop.example/' }] } }, 'chrome', {}, { builtInAI: true });
  ctx.FsbPlatform.holdAutopilot(true);
  assert.equal(ctx.FsbPlatform.caps.builtInAI, false);
  const offered = [];
  Object.assign(ctx, {
    FSB_MCP_REPLAY_APPROVAL_TTL_MS: 1000,
    prepareSessionReplay: async sessionId => ({ sessionId, replay: { manifestHash: 'hash-1' }, steps: [] }),
    fsbReplayAssertExecutablePreparation() {},
    fsbReplayPublicPreparation: () => ({ counts: { total: 3 }, tabs: [], steps: [] }),
    fsbMutatePendingMcpReplayApprovals: async change => change([]).value,
    fsbStartMcpReplayWithoutApproval() { throw new Error('started without the user'); },
    isRestrictedURL: () => false,
    fsbHeadsUp: { offerReplay: async (tabId, approval) => { offered.push([tabId, approval.sessionId]); return true; } }
  });
  vm.runInContext(cut(background, 'async function requestMcpSessionReplay(sessionId) {'), ctx);
  const result = await ctx.requestMcpSessionReplay('recorded_1');
  assert.equal(result.status, 'approval_required');
  assert.deepEqual(plain(offered), [[4, 'recorded_1']]);
  // And a step that needs a decision waits for it, as with the autopilot on.
  assert.ok(cut(background, 'async function fsbReplayPauseForDecision(session, step, error, options = {}) {')
    .includes('if (globalThis.FsbPlatform?.built?.builtInAI === false) {'));
});

test('a replay step that needs Retry, Skip or Stop stops the replay instead of waiting', async () => {
  const ctx = context();
  const finalized = [];
  ctx.fsbReplayFinalize = async (session, status, error) => { finalized.push([status, error.message]); };
  vm.runInContext(cut(background, 'async function fsbReplayPauseForDecision(session, step, error, options = {}) {'), ctx);
  const session = { status: 'replaying', currentStep: 2 };
  await ctx.fsbReplayPauseForDecision(session, { index: 2, id: 'type' }, new Error('the write could not be proven'));
  assert.deepEqual(finalized, [['replay_stopped', 'Replay stopped at step 3: the write could not be proven']]);
  assert.equal(session.status, 'replaying', 'the replay never pauses for a decision nobody can make');
});

test("an older MCP server's card fill is approved in the Control Panel tab FSB opened", async () => {
  const base = 'chrome-extension://extension/';
  const ctx = context({ runtime: { id: 'extension', getURL: name => base + name, sendMessage: async () => {} } });
  evaluate(ctx, 'vault/vault-service.js');
  evaluate(ctx, 'vault/vault-fill.js');
  ctx.FsbPlatform.openControlPanel = async () => ({ id: 17 });
  let time = 0;
  const fill = ctx.FsbVaultFill.createVaultFill({ now: () => time, paymentTimeoutMs: 2000 });
  const details = { title: 'Test card', cardBrand: 'visa', last4: '1234', merchantDomain: 'example.org' };
  function connect(tabId, frameId, page = 'ui/control_panel.html') {
    const port = {
      sender: { tab: { id: tabId }, frameId, url: base + page, id: 'extension' },
      onDisconnect: { addListener(fn) { port.closed = fn; } },
      onMessage: { addListener(fn) { port.answer = fn; } },
      postMessage(message) { port.prompt = message; },
      disconnect() { port.disconnected = true; }
    };
    fill.servePaymentApprovalPort(port);
    return port;
  }
  for (const approved of [false, true]) {
    const result = fill.requestPaymentConfirmation(details);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(connect(17, 1).disconnected, true, 'a subframe cannot answer');
    assert.equal(connect(18, 0).disconnected, true, 'another tab cannot answer');
    assert.equal(connect(17, 0, 'ui/heads-up.html').disconnected, true, 'another FSB page cannot answer');
    const port = connect(17, 0);
    assert.equal(port.prompt.merchant, details.merchantDomain);
    assert.equal(port.prompt.last4, '1234');
    const { requestId, armMs } = port.prompt;
    port.answer({ approved: true, requestId });
    assert.equal(port.disconnected, undefined, 'Fill card is not armed yet');
    time += armMs + 1;
    port.answer({ approved: true, requestId: 'expired' });
    assert.equal(port.disconnected, undefined, 'an answer to another prompt is ignored');
    port.answer({ approved, requestId });
    assert.equal((await result).approved, approved);
  }
  const pending = fill.requestPaymentConfirmation(details);
  await new Promise(resolve => setImmediate(resolve));
  connect(17, 0).closed();
  const closed = await pending;
  assert.deepEqual([closed.approved, closed.reason], [false, 'closed']);
  assert.ok(background.includes("if (port.name === 'fsb-card-approval') {"), 'the worker routes the approval port');
});

test('the Control Panel loads the adapter, hides API Configuration and greys out AI-only settings', () => {
  const html = source('ui/control_panel.html');
  const options = source('ui/options.js');
  const adapterAt = html.indexOf('<script src="../utils/platform-adapter.js"></script>');
  assert.ok(adapterAt > 0 && adapterAt < html.indexOf('<script src="options.js"></script>'));
  assert.ok(html.includes('<div class="settings-card" id="voiceInputSettings" data-builtin-ai>'));
  assert.ok(/<!-- Automation Limits Card -->\s*<div class="settings-card" data-builtin-ai>/.test(html));
  assert.ok(/<dialog id="cardApprovalDialog"[^>]*>[\s\S]*data-i18n="copy_58723d2bab"[\s\S]*data-card-decline[\s\S]*data-card-approve disabled[\s\S]*<\/dialog>/.test(html));
  // The card approval moved out of the MCP-only branch: an older MCP server's
  // card fill is approved in the Control Panel whichever way tasks run (decision 0063).
  assert.ok(options.includes("  if (platformCaps?.builtInAI === false) {\n    configureMcpOnlySettings();\n  } else {"));
  assert.ok(/\n  \}\n  \/\/ An older MCP server's card fill is approved here, whichever way tasks run\.\n  initializeCardApproval\(\);\n/.test(options));
  assert.ok(options.includes("hiddenSections.add('api-config');"));
  assert.ok(options.includes("port = chrome.runtime.connect({ name: 'fsb-card-approval' });"));
});

test('settings nothing reads are greyed out on every platform, with no code behind them', () => {
  const html = source('ui/control_panel.html');
  const options = source('ui/options.js');
  const idle = [...html.matchAll(/<fieldset class="builtin-ai-off" disabled>([\s\S]*?)<\/fieldset>/g)].map(match => match[1]);
  const settings = { maxDOMElementsSlider: 'maxDOMElements', domOptimization: 'domOptimization',
    prioritizeViewport: 'prioritizeViewport', autoAnalyzeToggle: 'autoAnalyzeMemories' };
  assert.equal(idle.length, 4);
  for (const [id, key] of Object.entries(settings)) {
    const row = idle.find(block => block.includes(`id="${id}"`));
    assert.ok(row, `${id} sits in a disabled fieldset`);
    assert.match(row, /data-idle-setting/, id);
    assert.ok(!row.includes('data-builtin-ai'), `${id} is not wrapped a second time in MCP-only`);
    assert.match(row, /setting-idle-note" data-i18n="panel_3c86be3eae">Temporarily unavailable</, `${id} says why it is grey`);
    assert.ok(!/ checked/.test(row), `${id} does not show as on`);
    for (const name of new Set([id, key])) assert.ok(!options.includes(name), `options.js does not name ${name}`);
    assert.match(background, new RegExp(`const RETIRED_LOOP_STORAGE_KEYS = \\[[^\\]]*'${key}'`), `a saved ${key} is deleted on install and update`);
  }
  assert.match(source('ui/options.css'), /\.builtin-ai-off > :is\(\[data-builtin-ai\], \[data-idle-setting\]\) \{\s*opacity: 0\.55;\s*pointer-events: none;/);
});

test('a greyed-out setting keeps its row in the grouped Advanced layout', () => {
  // configureMcpOnlySettings moves each [data-builtin-ai] group into a
  // fieldset. display: contents drops the fieldset's box, but selectors still
  // see it as the group's parent and its neighbours' sibling. A rule that
  // reaches a card, row or toggle through > or + must also reach it through
  // the fieldset, or that setting loses its layout (the Voice Input card did).
  const css = source('ui/options.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const reach = /[>+]\s*\.(settings-card|setting-item|modern-toggle)(--[\w-]+)?(?![\w-])/;
  let checked = 0;
  for (const [, list] of css.matchAll(/([^{}]+)\{/g)) {
    if (!list.includes('.adv-group')) continue;
    const selectors = list.split(',').map(selector => selector.trim().replace(/\s+/g, ' '));
    for (const selector of selectors) {
      const hit = reach.exec(selector);
      if (!hit) continue;
      checked += 1;
      const twin = `.builtin-ai-off > .${hit[1]}${hit[2] || ''}`;
      assert.ok(selectors.some(other => other.includes(twin)), `${selector} needs a twin naming ${twin}`);
    }
  }
  assert.ok(checked >= 8, `checked ${checked} selectors`);
});

test('the Control Panel swaps the autopilot copy, in the chosen language', () => {
  const ctx = context();
  evaluate(ctx, 'utils/ui-locale.js');
  const catalog = code => Object.fromEntries(Object.entries(JSON.parse(source(`_locales/${code}/messages.json`)))
    .map(([key, entry]) => [key, entry.message]));
  const en = catalog('en');
  const de = catalog('de');
  ctx.fsbUiLocale.setCatalog('en', en);
  ctx.fsbUiLocale.setCatalog('de', de);

  class FakeNode {
    constructor(key, text) { this.attrs = { 'data-i18n': key }; this.textContent = text; this.children = []; this.firstChild = null; }
    get dataset() {
      const attrs = this.attrs;
      return new Proxy({}, { set(_target, name, value) { attrs['data-' + name] = String(value); return true; } });
    }
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; }
  }
  function render(code) {
    ctx.fsbUiLocale.setOverride(code);
    const nodes = [
      new FakeNode('panel_32623395c6', en.panel_32623395c6),
      new FakeNode('panel_107fa062ba', en.panel_107fa062ba)
    ];
    const navItem = { remove() { navItem.removed = true; } };
    const group = { before(fieldset) { group.wrapper = fieldset; }, querySelectorAll: () => [] };
    ctx.document = {
      querySelector(selector) {
        if (selector === '.nav-item[data-section="api-config"]') return navItem;
        const key = /^\[data-i18n="([^"]+)"\]$/.exec(selector);
        return key ? nodes.find(node => node.getAttribute('data-i18n') === key[1]) || null : null;
      },
      querySelectorAll(selector) {
        if (selector === '[data-builtin-ai]') return [group];
        if (selector === '[data-i18n]') return nodes;
        return [];
      },
      createElement: tag => ({ tag, append(child) { this.child = child; } })
    };
    vm.runInContext('var hiddenSections = new Set();\n' +
      cut(source('ui/options.js'), 'function configureMcpOnlySettings() {') + '\n' +
      cut(source('ui/options.js'), 'function lockAutopilotSettings(on) {'), ctx);
    vm.runInContext('configureMcpOnlySettings()', ctx);
    assert.equal(vm.runInContext("hiddenSections.has('api-config')", ctx), true);
    assert.equal(navItem.removed, true);
    assert.deepEqual([group.wrapper.tag, group.wrapper.className, group.wrapper.disabled, group.wrapper.child === group],
      ['fieldset', 'builtin-ai-off', true, true]);
    return nodes.map(node => [node.getAttribute('data-i18n'), node.textContent]);
  }
  for (const [code, messages] of [['en', en], ['de', de]]) {
    assert.deepEqual(render(code), [
      ['entry_install_h', messages.entry_install_h],
      ['entry_label_mcp', messages.entry_label_mcp]
    ], code);
  }
});

test('onboarding goes welcome, MCP, pin, done while the built-in AI is off', () => {
  const onboarding = source('ui/onboarding.js');
  assert.ok(onboarding.includes('let mcpOnly = globalThis.FsbPlatform?.caps?.builtInAI === false;'));
  assert.ok(onboarding.includes("? ['welcome', 'mcp', 'pin', 'done']"));
  assert.ok(onboarding.includes('if (mcpOnly) return STEPS;'));
  assert.ok(onboarding.includes("if (mcpOnly) chrome.runtime.openOptionsPage();"));
  assert.ok(onboarding.includes("ob('toolbar_opens_control_panel', 'Click FSB in the browser toolbar to open the Control Panel.')"));
  const html = source('ui/onboarding.html');
  assert.ok(html.indexOf('../utils/platform-adapter.js') < html.indexOf('onboarding.js'));
  // Enterprise mode holds the autopilot on a build that has it, and only storage
  // knows: the page asks before it builds the planes of its steps (decision 0069).
  assert.ok(html.indexOf('../utils/platform-adapter.js') < html.indexOf('../utils/enterprise-mode.js')
    && html.indexOf('../utils/enterprise-mode.js') < html.indexOf('../ai/model-discovery.js'));
  assert.match(onboarding, /await globalThis\.FsbEnterpriseMode\?\.ready;\s*if \(!mcpOnly && globalThis\.FsbPlatform\?\.held\) \{\s*mcpOnly = true;\s*STEPS = stepsHere\(\);\s*state\.path = 'mcp';\s*\}\s*buildPlanes\(\);/);
});

test('the MCP server passes the autopilot refusal through with its own advice', async () => {
  const errors = path.join(ROOT, 'mcp', 'build', 'errors.js');
  if (!fs.existsSync(errors)) return; // npm test builds mcp/ before this suite
  const { mapFSBError } = await import(pathToFileURL(errors).href);
  const refusal = context().FsbPlatform.aiUnavailable();
  const mapped = mapFSBError(refusal);
  assert.equal(mapped.isError, true);
  assert.deepEqual(JSON.parse(mapped.content[0].text), plain(refusal));
});
