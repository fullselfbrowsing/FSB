// Safari's entry points with the built-in autopilot on (decision 0063), without
// requiring a signed extension installation.
//
// Safari has Heads up and the autopilot since SAFARI_BUILT_IN_AI is true in
// extension/utils/platform-adapter.js. What needs FSB's local host stays
// Chrome's: a coding agent as the engine, and run_task from an outside agent.
// What needs a hidden page has another home: the model calls run in the worker
// (tests/pi-in-worker.test.mjs) and the Mac app hears the microphone
// (tests/native-mic.test.js, and tests/safari-voice.test.js for a press of the
// mic in the bar). Safari with the switch off is in
// tests/chrome-mcp-only.test.js, beside Chrome with its switch off.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const test = require('node:test');

const source = file => fs.readFileSync(path.join(__dirname, '../extension', file), 'utf8');
function evaluate(ctx, file) { vm.runInContext(source(file), ctx, { filename: file }); }
// mic: false sets the switch of the mic in Safari's bar to off (SAFARI_VOICE_INPUT).
const MIC_SWITCH = '\n  var SAFARI_VOICE_INPUT = true;\n';
function context(chrome = {}, platform = 'safari', { mic = true } = {}) {
  const ctx = vm.createContext({ chrome, __FSB_FORCE_PLATFORM__: platform, setTimeout, clearTimeout, setImmediate, URL, crypto: webcrypto, console });
  const adapter = source('utils/platform-adapter.js');
  assert.ok(adapter.includes(MIC_SWITCH), 'the adapter ships with the mic in Safari\'s bar on');
  vm.runInContext(mic ? adapter : adapter.replace(MIC_SWITCH, '\n  var SAFARI_VOICE_INPUT = false;\n'), ctx, { filename: 'utils/platform-adapter.js' });
  return ctx;
}
// Values built inside a vm context have that realm's prototypes; compare plain copies.
const plain = value => JSON.parse(JSON.stringify(value));
// A top-level declaration ends at the first line that starts with "}".
function cut(script, signature) {
  const start = script.indexOf(signature);
  assert.ok(start >= 0, 'missing: ' + signature);
  return script.slice(start, script.indexOf('\n}', start) + 2);
}
const background = source('background.js');
const dispatcher = source('ws/mcp-tool-dispatcher.js');
const AGENTS = "Coding agents cannot run FSB's autopilot in Safari. Choose an API provider in the Control Panel.";
const RUN_TASK = 'run_task is not available in Safari. Use the direct MCP browser tools, such as open_tab, read_page and click.';

test('Safari has the autopilot, and not what needs pairing, a hidden page or a search API', () => {
  const { FsbPlatform } = context();
  assert.equal(FsbPlatform.id, 'safari');
  const caps = plain(FsbPlatform.caps);
  assert.deepEqual([caps.builtInAI, caps.delegation, caps.runTask], [true, false, false]);
  assert.deepEqual([caps.offscreen, caps.micHost, caps.voiceInput], [false, 'native', true],
    'the Mac app hears the microphone, and the bar offers it');
  const micOff = plain(context({}, 'safari', { mic: false }).FsbPlatform.caps);
  assert.deepEqual([micOff.builtInAI, micOff.micHost, micOff.voiceInput], [true, 'native', false], 'the mic has a switch of its own');
  for (const [refusal, text] of [[FsbPlatform.delegationUnavailable(), AGENTS], [FsbPlatform.runTaskUnavailable(), RUN_TASK]]) {
    // The MCP server hands a refusal named 'autopilot' to the agent as it is (mcp/src/errors.ts).
    assert.deepEqual(plain(refusal), { ok: false, success: false, errorCode: 'capability_unavailable', feature: 'autopilot', error: text });
  }
  // Chrome keeps all of it.
  const chrome = plain(context({}, 'chrome').FsbPlatform.caps);
  assert.deepEqual([chrome.builtInAI, chrome.delegation, chrome.runTask, chrome.micHost, chrome.voiceInput], [true, true, true, 'offscreen', true]);
});

test('the toolbar icon opens Heads up on a page, and one Control Panel tab where the bar cannot be', async () => {
  const base = 'safari-web-extension://installed/';
  // Tab 2 is Safari's Start Page: it has no address FSB may read.
  const pages = [{ id: 1, windowId: 5, url: 'https://example.org' }, { id: 2, windowId: 5 }];
  const activations = [];
  const focus = [];
  const bars = [];
  const area = () => { const data = {}; return { get: async () => ({}), set: async values => { Object.assign(data, values); } }; };
  let click;
  const chrome = {
    runtime: { id: 'installed', getURL: suffix => base + suffix },
    storage: { session: area(), local: area() },
    action: { onClicked: { addListener: fn => { click = fn; } } },
    tabs: {
      query: async () => pages,
      get: async id => ({ ...pages.find(tab => tab.id === id), active: true }),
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
    // The bar's controller, wired as background.js wires it for Safari: the
    // autopilot is on, and there is no search engine to ask for a homepage.
    evaluate(ctx, 'utils/heads-up-controller.js');
    assert.ok(background.includes('  searchHome: chrome.search?.query ? fsbSearchHome : null,'));
    ctx.fsbHeadsUp = ctx.FsbHeadsUp.createHeadsUp({
      chrome,
      log: require('../extension/utils/conversation-log.js'),
      tabStore: require('../extension/utils/tab-conversations.js'),
      canAsk: ctx.FsbPlatform.caps.builtInAI !== false,
      openPanel: tab => ctx.FsbPlatform.openControlPanel(tab),
      searchHome: vm.runInContext('chrome.search?.query ? (() => "https://search.example/") : null', ctx),
      // background.js puts FSB's scripts into the tab and sends the bar its state.
      deliver: async (tabId, message, options) => { bars.push([tabId, message.state.open, message.state.field, options && options.inject]); return true; },
      restricted: url => !/^https?:/.test(String(url || '')),
      sheetOpen: () => false, missingKey: async () => '', restored: () => Promise.resolve(),
      liveSession: () => null, sessionInfo: () => null, delegation: () => null, foreignOwner: async () => null,
      dispatch: async () => undefined, status: () => {}, openTab: () => { throw new Error('no tab is opened for a homepage'); }
    });
    vm.runInContext(cut(background, 'chrome.action.onClicked.addListener(').replace(/\n\}$/, '\n});'), ctx);
    // No popup, navigation subscription or window-resize API is supplied.
    ctx.FsbPlatform.install();
    assert.equal(ctx.chrome.search, undefined, 'the adapter gives Safari no stand-in for chrome.search');
  }
  start();
  await click(pages[0]);
  assert.deepEqual(bars, [[1, 'ask', true, true]], 'on a website the bar opens with its text box, and FSB\'s scripts go in');
  assert.equal(pages.length, 2, 'and no tab is opened');
  await click(pages[0]);
  assert.deepEqual(bars[1].slice(0, 2), [1, null], 'the next click closes it');

  // Where no bar can be drawn Chrome opens the search engine's homepage. Safari
  // cannot ask for one, so the icon opens the Control Panel: one tab, reused.
  await Promise.all([click(pages[1]), click(pages[1])]);
  assert.equal(pages.length, 3);
  assert.equal(pages[2].url, base + 'ui/control_panel.html');
  pages[2].url += '#vault';
  start();   // the worker restarted
  await click(pages[1]);
  await click(pages[2]);
  assert.equal(pages.length, 3);
  assert.deepEqual(activations.slice(-2), [[3, true], [3, true]]);
  assert.deepEqual(focus.slice(-2), [[5, 'focused'], [5, 'focused']]);
  assert.equal(bars.length, 2, 'no bar is sent to a page that cannot hold it');
});

test('a task from the bar starts, with an API provider as its engine whatever was saved', async () => {
  const stored = { providerKind: 'agent', agentProviderId: 'claude-code', modelProvider: 'openrouter', modelName: ' a/model ' };
  const asked = [];
  const ctx = context({ storage: { local: { get: async keys => { asked.push(keys); return stored; } } } });
  vm.runInContext(cut(background, 'async function fsbReadAuthoritativeProviderConfig() {'), ctx);
  vm.runInContext(cut(background, 'async function handleStartAutomation('), ctx);
  // A setting saved in Chrome, or before this version, may still say "agent".
  // Safari has no coding agents, so its autopilot never follows it.
  assert.deepEqual(plain(await ctx.fsbReadAuthoritativeProviderConfig()),
    { providerKind: 'api', agentProviderId: 'claude-code', modelProvider: 'openrouter', modelName: 'a/model', lmstudioBaseUrl: 'http://localhost:1234' });
  // The task is past both gates: it is not refused, and it is not sent to the agents' consent card.
  let consent = 0;
  const before = asked.length;
  ctx.fsbDelegationConsentCommand = async () => { consent += 1; return { ok: false }; };
  let response = null;
  ctx.fsbHeadsUp = { holdsTab: () => { throw new Error('reached the tab checks'); } };
  ctx.activeSessions = new Map();
  ctx.automationLogger = new Proxy({}, { get: () => () => {} });
  await ctx.handleStartAutomation({ task: 'open YouTube', tabId: 1 }, { id: 'installed' }, result => { response = result; }).catch(() => {});
  assert.equal(consent, 0, 'no consent card for a coding agent');
  assert.notEqual(response && response.errorCode, 'capability_unavailable', 'and no refusal: the autopilot is on');
  assert.equal(asked.length, before + 1, 'it read the provider settings, which is where a task begins');

  // Chrome follows the saved setting.
  const chrome = context({ storage: { local: { get: async () => stored } } }, 'chrome');
  vm.runInContext(cut(background, 'async function fsbReadAuthoritativeProviderConfig() {'), chrome);
  assert.equal((await chrome.fsbReadAuthoritativeProviderConfig()).providerKind, 'agent');
});

test('coding agents and run_task are refused in Safari, each in its own words', async () => {
  const ctx = context();
  vm.runInContext(cut(background, 'function fsbHandleDelegationCommand('), ctx);
  vm.runInContext(cut(dispatcher, 'async function handleStartAutomationRoute('), ctx);
  for (const type of ['FSB_DELEGATION_PREFLIGHT', 'FSB_DELEGATION_CONSENT', 'FSB_DELEGATION_START', 'FSB_DELEGATION_RESUME']) {
    assert.equal((await ctx.fsbHandleDelegationCommand({ type })).error, AGENTS, type);
  }
  assert.equal(ctx.fsbHandleDelegationCommand({ action: 'startAutomation' }), null, 'any other message goes on to its own handler');
  const refused = plain(await ctx.handleStartAutomationRoute({ payload: { agentId: 'agent_1', task: 'open YouTube' } }));
  assert.deepEqual([refused.errorCode, refused.feature, refused.error], ['capability_unavailable', 'autopilot', RUN_TASK]);

  // The Control Panel's questions about a coding agent get the same answer
  // before any of them reaches the local host, which Safari cannot run.
  const from = background.indexOf("  if (globalThis.FsbPlatform?.caps?.delegation === false && [\n    'getGrokBuildAuthStatus'");
  assert.ok(from > 0, 'the worker has a gate for the agents\' own messages');
  const gate = new vm.Script('(function (request, sendResponse) {\n' + background.slice(from, background.indexOf('\n  }\n', from) + 5) + '\n  return "went on";\n})').runInContext(ctx);
  for (const action of ['getGrokBuildAuthStatus', 'beginGrokBuildAuth', 'logoutGrokBuildAuth', 'testAgentProviderConnection']) {
    let reply = null;
    assert.equal(gate({ action }, answer => { reply = answer; }), undefined, action + ' stops here');
    assert.equal(reply.error, AGENTS, action);
  }
  for (const action of ['startAutomation', 'testApiConnection', 'getModels']) assert.equal(gate({ action }, () => assert.fail(action)), 'went on');

  // The bridge answers an agent that was paired before as a result, not as a thrown error.
  const bridge = source('ws/mcp-bridge-client.js');
  assert.ok(bridge.includes('if (globalThis.FsbPlatform?.caps?.delegation === false) return globalThis.FsbPlatform.delegationUnavailable();'));
  // And pairing itself never starts.
  assert.ok(cut(background, 'async function bootstrapDelegationController() {').includes('if (globalThis.FsbPlatform?.caps?.delegation === false) {'));
});

test('a worker restart reads the tasks that were running, as in Chrome', async () => {
  const ctx = context();
  vm.runInContext(cut(background, 'async function restoreSessionsFromStorage('), ctx);
  const restored = [];
  ctx.chrome.storage = { session: { get: async () => { restored.push('autopilot sessions'); return {}; } } };
  ctx.restorePersistedMcpVisualSessions = async () => { restored.push('visual sessions'); };
  ctx.activeSessions = new Map();
  ctx.automationLogger = { logServiceWorker() {}, info() {}, warn: (message, data) => restored.push('warn: ' + data.error) };
  await ctx.restoreSessionsFromStorage();
  assert.deepEqual(restored.slice(0, 2), ['autopilot sessions', 'visual sessions']);
});

test('the settings of the autopilot and the mic can be changed, and those of the agents cannot', async () => {
  const ctx = context();
  evaluate(ctx, 'ai/model-discovery.js');
  for (const key of ['modelProvider', 'modelName', 'apiKey', 'customEndpoint', 'lmstudioBaseUrl', 'maxIterations',
    'enableLogin', 'fsbMcpSessionRecordingEnabled', 'fsbAgentCap', 'fsbTriggerCap', 'elementCacheSize',
    'sttProvider', 'voiceInputEnabled', 'voiceContinuous']) {
    assert.equal(ctx.FsbPlatform.unavailableSetting(key), '', key);
  }
  assert.deepEqual(['providerKind', 'agentProviderId'].map(key => ctx.FsbPlatform.unavailableSetting(key)), ['agents', 'agents']);
  // With the mic switched off alone, its settings are the ones nothing reads.
  const micOff = context({}, 'safari', { mic: false }).FsbPlatform;
  assert.deepEqual(['sttProvider', 'voiceInputEnabled', 'voiceContinuous', 'modelProvider'].map(key => micOff.unavailableSetting(key)), ['voice', 'voice', 'voice', '']);
  // Model discovery is not refused any more: it goes on to ask the provider.
  let fetched = 0;
  ctx.fetch = async () => { fetched += 1; throw new Error('offline'); };
  const models = await ctx.FSBModelDiscovery.discoverModels('lmstudio', '');
  assert.notEqual(models && models.errorCode, 'capability_unavailable');
  assert.ok(fetched > 0, 'the provider was asked');
});

test('MCP lists the settings a build cannot use as read-only and refuses a write to them', async () => {
  const saved = { modelName: 'saved-model', maxIterations: 123, voiceContinuous: false, providerKind: 'api' };
  const load = (options) => {
    const ctx = context({ storage: { local: { get: async () => saved } } }, 'safari', options);
    evaluate(ctx, 'config/config.js');
    evaluate(ctx, 'ws/mcp-tool-dispatcher.js');
    return ctx;
  };
  const refused = async (ctx, key, value, words) => {
    assert.equal(ctx.FsbSettingsSchema.describe(key, saved).writable, false, key);
    const reply = await ctx.handleSetSettingMessageRoute({
      client: { _isDelegationScopedInbound: () => false },
      payload: { agentId: 'direct', key, value }
    });
    assert.deepEqual([reply.errorCode, reply.error], ['SETTING_UNSUPPORTED', words]);
  };
  const ctx = load();
  assert.equal(ctx.FsbSettingsSchema.describe('maxIterations', saved).writable, true, 'the autopilot reads it in Safari now');
  assert.equal(ctx.FsbSettingsSchema.describe('debugMode', saved).writable, true);
  assert.equal(ctx.FsbSettingsSchema.describe('voiceContinuous', saved).writable, true, 'and the mic reads this one');
  await refused(ctx, 'providerKind', 'agent', 'providerKind chooses a coding agent to run the autopilot, which Safari cannot do, so it is read-only.');
  // With the mic switched off alone, its settings say so.
  await refused(load({ mic: false }), 'voiceContinuous', true, 'voiceContinuous belongs to voice input, which FSB does not have in Safari yet, so it is read-only.');
  assert.deepEqual([saved.providerKind, saved.voiceContinuous], ['api', false], 'nothing was written');
});

test('only the Control Panel may ask about the Mac\'s microphone', () => {
  const base = 'safari-web-extension://installed/';
  const ctx = context({ runtime: { id: 'installed', getURL: name => base + name } });
  evaluate(ctx, 'vault/vault-service.js');
  const from = background.indexOf("  if (port.name === 'fsb-mic-test') {");
  assert.ok(from > 0, 'the worker has a branch for the port');
  const branch = new vm.Script('(function (port) {\n' + background.slice(from, background.indexOf('\n  }\n', from) + 5) + '\n  return "not this port";\n})').runInContext(ctx);
  const served = [];
  ctx.fsbNativeMic = { servePort: port => served.push(port.sender.url) };
  const knock = (sender, name = 'fsb-mic-test') => {
    const port = { name, sender, dropped: false, disconnect() { port.dropped = true; } };
    const went = branch(port);
    return went === 'not this port' ? went : port.dropped ? 'refused' : 'served';
  };
  const panel = base + 'ui/control_panel.html';
  assert.equal(knock({ id: 'installed', tab: { id: 4 }, frameId: 0, url: panel }), 'served');
  assert.equal(knock({ id: 'installed', tab: { id: 4 }, frameId: 0, url: panel + '#advanced' }), 'served');
  for (const [why, sender] of [
    ['the Control Panel inside a frame', { id: 'installed', tab: { id: 4 }, frameId: 2, url: panel }],
    ['the bar\'s frame on a page', { id: 'installed', tab: { id: 4 }, frameId: 3, url: base + 'ui/heads-up.html' }],
    ['a content script', { id: 'installed', tab: { id: 4 }, frameId: 0, url: 'https://example.org/' }],
    ['another extension', { id: 'other', tab: { id: 4 }, frameId: 0, url: panel }],
    ['no sender', undefined]
  ]) assert.equal(knock(sender), 'refused', why);
  assert.equal(served.length, 2);
  assert.equal(knock({ id: 'installed', tab: { id: 4 }, frameId: 0, url: panel }, 'fsb-vault'), 'not this port');
  // Chrome has no such module: the port is closed, whoever asks.
  delete ctx.fsbNativeMic;
  assert.equal(knock({ id: 'installed', tab: { id: 4 }, frameId: 0, url: panel }), 'refused');
});

test('onboarding runs its whole route in Safari, without the step that shows Chrome\'s menu', () => {
  const onboarding = source('ui/onboarding.js');
  // The three statements that choose the route: mcpOnly, isSafari and STEPS.
  const from = onboarding.indexOf('  const mcpOnly = ');
  const end = ".filter(step => !(isSafari && step === 'pin'));";
  const to = onboarding.indexOf(end, from);
  assert.ok(from > 0 && to > from, 'ui/onboarding.js chooses its steps by platform');
  const steps = platform => vm.runInContext('(function () {\n' + onboarding.slice(from, to + end.length) + '\n  return STEPS;\n})()', context({}, platform));
  assert.deepEqual(plain(steps('safari')), ['welcome', 'path', 'mcp', 'provider', 'apikey', 'done']);
  assert.deepEqual(plain(steps('chrome')), ['welcome', 'path', 'mcp', 'provider', 'apikey', 'pin', 'done']);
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
