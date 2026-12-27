'use strict';

const fs = require('fs');
const path = require('path');
const util = require('util');
const vm = require('vm');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function assertEqual(actual, expected, msg) {
  assert(actual === expected, `${msg} (expected: ${expected}, got: ${actual})`);
}

function assertDeepEqual(actual, expected, msg) {
  assert(util.isDeepStrictEqual(actual, expected), `${msg} (expected: ${JSON.stringify(expected)}, got: ${JSON.stringify(actual)})`);
}

function toPlainObject(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function createStorageArea(initial = {}) {
  const store = { ...initial };
  return {
    async get(keys) {
      if (keys == null) return { ...store };
      if (Array.isArray(keys)) {
        const out = {};
        keys.forEach((key) => {
          if (Object.prototype.hasOwnProperty.call(store, key)) out[key] = store[key];
        });
        return out;
      }
      if (typeof keys === 'string') {
        return Object.prototype.hasOwnProperty.call(store, keys) ? { [keys]: store[keys] } : {};
      }
      if (typeof keys === 'object') {
        const out = {};
        Object.keys(keys).forEach((key) => {
          out[key] = Object.prototype.hasOwnProperty.call(store, key) ? store[key] : keys[key];
        });
        return out;
      }
      return { ...store };
    },
    async set(values) {
      Object.assign(store, values);
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      list.forEach((key) => {
        delete store[key];
      });
    },
    _dump() {
      return { ...store };
    }
  };
}

function createFakeTimers() {
  const timeouts = [];
  const intervals = [];
  return {
    timeouts,
    intervals,
    setTimeout(fn, delay) {
      const timer = { fn, delay, cleared: false };
      timeouts.push(timer);
      return timer;
    },
    clearTimeout(timer) {
      if (timer) timer.cleared = true;
    },
    setInterval(fn, delay) {
      const timer = { fn, delay, cleared: false };
      intervals.push(timer);
      return timer;
    },
    clearInterval(timer) {
      if (timer) timer.cleared = true;
    }
  };
}

function createRuntimeOnMessageMock() {
  const listeners = [];
  return {
    addListener(listener) {
      listeners.push(listener);
    },
    removeListener(listener) {
      const index = listeners.indexOf(listener);
      if (index !== -1) listeners.splice(index, 1);
    },
    _emit(message, sender = {}, sendResponse = () => {}) {
      for (const listener of [...listeners]) {
        listener(message, sender, sendResponse);
      }
    },
    _listeners() {
      return [...listeners];
    }
  };
}

function createChromeMock(initialSession = {}, localSeed = {}) {
  const session = createStorageArea(initialSession);
  const local = createStorageArea(localSeed);
  const alarms = new Map();
  const cleared = [];
  return {
    runtime: { id: 'phase-198-test-extension', onMessage: createRuntimeOnMessageMock() },
    storage: { session, local },
    alarms: {
      async create(name, options) {
        alarms.set(name, { name, ...options });
      },
      async clear(name) {
        cleared.push(name);
        alarms.delete(name);
        return true;
      },
      async getAll() {
        return Array.from(alarms.values());
      },
      _created() {
        return Array.from(alarms.values());
      },
      _cleared() {
        return [...cleared];
      }
    }
  };
}

function createFakeWebSocketClass(options = {}) {
  const sockets = [];

  class FakeWebSocket {
    constructor(url, protocols) {
      if (options.throwOnConstruct) {
        throw new Error('server unavailable');
      }
      this.url = url;
      this.protocols = protocols;
      this.readyState = FakeWebSocket.CONNECTING;
      this.sent = [];
      this.closeCount = 0;
      sockets.push(this);
    }

    open() {
      this.readyState = FakeWebSocket.OPEN;
      if (typeof this.onopen === 'function') this.onopen();
    }

    close() {
      this.closeCount += 1;
      if (options.deferClose) {
        this.readyState = FakeWebSocket.CLOSING;
        return;
      }
      this.finishClose();
    }

    finishClose(detail) {
      this.readyState = FakeWebSocket.CLOSED;
      if (typeof this.onclose !== 'function') return;
      // Zero-argument delivery is what every existing case relies on and what
      // the client must keep surviving, so it stays the default. Only opt in to
      // a CloseEvent when a case is specifically about the code or reason.
      if (detail === undefined) {
        this.onclose();
        return;
      }
      this.onclose(detail);
    }

    closeWith(code, reason) {
      this.closeCount += 1;
      this.finishClose({ code, reason });
    }

    send(payload) {
      this.sent.push(payload);
    }

    receive(payload) {
      if (typeof this.onmessage === 'function') {
        this.onmessage({ data: typeof payload === 'string' ? payload : JSON.stringify(payload) });
      }
    }
  }

  FakeWebSocket.CONNECTING = 0;
  FakeWebSocket.OPEN = 1;
  FakeWebSocket.CLOSING = 2;
  FakeWebSocket.CLOSED = 3;
  FakeWebSocket._sockets = sockets;
  return FakeWebSocket;
}

function buildClientHarness(options = {}) {
  const chrome = createChromeMock(options.session, options.storageLocalSeed);
  const timers = createFakeTimers();
  const FakeWebSocket = createFakeWebSocketClass(options);
  const deterministicMath = Object.create(Math);
  deterministicMath.random = () => 0;

  const context = {
    chrome,
    WebSocket: FakeWebSocket,
    console: options.console || console,
    Math: deterministicMath,
    Date,
    EventTarget,
    CustomEvent,
    TextEncoder,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    dispatchMcpMessageRoute: options.dispatchMcpMessageRoute || (async () => ({ success: true })),
    globalThis: {}
  };
  context.globalThis = context;
  if (options.fsbActionIcon) {
    context.fsbActionIcon = options.fsbActionIcon;
  }
  if (options.globals) {
    Object.assign(context, options.globals);
  }
  // Phase 225-01: optionally seed the in-process lifecycle bus before mcp-bridge-client.js
  // captures it. background.js installs this on globalThis in real Chrome.
  if (options.installLifecycleBus) {
    context.fsbAutomationLifecycleBus = new EventTarget();
  }
  if (Array.isArray(options.delegationMappings)) {
    context.fsbAgentRegistryInstance = {
      listDelegationMappings() {
        return options.delegationMappings.map((row) => ({ ...row }));
      },
    };
  }

  // Transport selection reads globalThis.FsbPlatform. It is undefined on
  // Chrome and in every other harness here, which is exactly what keeps the
  // Chrome path at `new WebSocket(...)` with no policy machinery at all.
  if (options.platform === 'safari') {
    context.FsbPlatform = { id: 'safari', caps: { cdp: false, trustedInput: false } };
  }
  if (options.nativeSocketClass) {
    context.FsbNativeBridgeSocket = options.nativeSocketClass;
  }
  // background.js supplies the attachment metadata and Chrome the windows API.
  // Without them the client sends no state frame, as every other case expects.
  if (options.getMcpAttachmentMetadata) {
    context.getMcpAttachmentMetadata = options.getMcpAttachmentMetadata;
  }
  if (options.windows) {
    chrome.windows = options.windows;
  }

  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ws', 'mcp-bridge-client.js'), 'utf8');
  const footer = `
this.__phase198 = {
  MCPBridgeClient,
  mcpBridgeClient,
  MCP_BRIDGE_STATE_KEY: typeof MCP_BRIDGE_STATE_KEY !== 'undefined' ? MCP_BRIDGE_STATE_KEY : undefined,
  MCP_RECONNECT_ALARM: typeof MCP_RECONNECT_ALARM !== 'undefined' ? MCP_RECONNECT_ALARM : undefined,
  MCP_RECONNECT_MAX_MS: typeof MCP_RECONNECT_MAX_MS !== 'undefined' ? MCP_RECONNECT_MAX_MS : undefined,
  MCP_PING_INTERVAL_MS: typeof MCP_PING_INTERVAL_MS !== 'undefined' ? MCP_PING_INTERVAL_MS : undefined,
  DELEGATION_HEARTBEAT_INTERVAL_MS: typeof DELEGATION_HEARTBEAT_INTERVAL_MS !== 'undefined' ? DELEGATION_HEARTBEAT_INTERVAL_MS : undefined,
  DELEGATION_HEARTBEAT_MISS_LIMIT: typeof DELEGATION_HEARTBEAT_MISS_LIMIT !== 'undefined' ? DELEGATION_HEARTBEAT_MISS_LIMIT : undefined,
  DELEGATION_START_REQUEST_TIMEOUT_MS: typeof DELEGATION_START_REQUEST_TIMEOUT_MS !== 'undefined' ? DELEGATION_START_REQUEST_TIMEOUT_MS : undefined,
  PROVIDER_AUTH_BEGIN_REQUEST_TIMEOUT_MS: typeof PROVIDER_AUTH_BEGIN_REQUEST_TIMEOUT_MS !== 'undefined' ? PROVIDER_AUTH_BEGIN_REQUEST_TIMEOUT_MS : undefined,
  ADAPTER_COMPATIBILITY_REQUEST_TIMEOUT_MS: typeof ADAPTER_COMPATIBILITY_REQUEST_TIMEOUT_MS !== 'undefined' ? ADAPTER_COMPATIBILITY_REQUEST_TIMEOUT_MS : undefined,
  MCP_PING_MISS_LIMIT: typeof MCP_PING_MISS_LIMIT !== 'undefined' ? MCP_PING_MISS_LIMIT : undefined,
  MCP_KEEPALIVE_CLOSE_GRACE_MS: typeof MCP_KEEPALIVE_CLOSE_GRACE_MS !== 'undefined' ? MCP_KEEPALIVE_CLOSE_GRACE_MS : undefined,
  MCP_AUTH_BACKOFF_STEP_LIMIT: typeof MCP_AUTH_BACKOFF_STEP_LIMIT !== 'undefined' ? MCP_AUTH_BACKOFF_STEP_LIMIT : undefined,
  MCP_BRIDGE_PAIRING_KEY: typeof MCP_BRIDGE_PAIRING_KEY !== 'undefined' ? MCP_BRIDGE_PAIRING_KEY : undefined,
  FSB_EXT_PROTOCOL: typeof FSB_EXT_PROTOCOL !== 'undefined' ? FSB_EXT_PROTOCOL : undefined,
  lifecycleBus: typeof fsbAutomationLifecycleBus !== 'undefined' ? fsbAutomationLifecycleBus : null
};
`;
  vm.runInNewContext(`${source}\n${footer}`, context, { filename: 'ws/mcp-bridge-client.js' });

  if (options.inboundAuthorityReady !== false) {
    context.__phase198.mcpBridgeClient.setInboundAuthorityReady(true);
    context.__phase198.mcpBridgeClient.setDelegationAuthorityReady(true);
  }

  return {
    chrome,
    timers,
    sockets: FakeWebSocket._sockets,
    exports: context.__phase198
  };
}

async function flushMicrotasks() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function assertNoSecrets(value, msg) {
  const serialized = JSON.stringify(value || {});
  assert(!/password|cardNumber|cvv|apiKey/i.test(serialized), msg);
}

async function runBrowserFirstReconnectCase() {
  console.log('\n--- browser-first reconnect state ---');

  const harness = buildClientHarness({ throwOnConstruct: true });
  const client = harness.exports.mcpBridgeClient;

  assertEqual(harness.exports.MCP_BRIDGE_STATE_KEY, 'mcpBridgeState', 'MCP_BRIDGE_STATE_KEY is exported as mcpBridgeState');
  assertEqual(harness.exports.MCP_RECONNECT_ALARM, 'fsb-mcp-bridge-reconnect', 'MCP_RECONNECT_ALARM is exported as fsb-mcp-bridge-reconnect');
  assertEqual(harness.exports.MCP_RECONNECT_MAX_MS, 30000, 'MCP_RECONNECT_MAX_MS remains bounded at 30000');

  client.connect();
  await flushMicrotasks();

  const sessionState = harness.chrome.storage.session._dump().mcpBridgeState;
  const localState = harness.chrome.storage.local._dump().mcpBridgeState;
  const reconnectAlarm = harness.chrome.alarms._created().find((alarm) => alarm.name === 'fsb-mcp-bridge-reconnect');
  const scheduledDelay = harness.timers.timeouts[0]?.delay;

  assert(sessionState && sessionState.status === 'reconnecting', 'browser-first failure persists reconnecting chrome.storage.session.mcpBridgeState');
  assertEqual(localState, undefined, 'chrome.storage.local._dump().mcpBridgeState remains undefined');
  assert(reconnectAlarm && reconnectAlarm.delayInMinutes === 0.5, 'reconnect alarm options include { delayInMinutes: 0.5 }');
  assert(typeof scheduledDelay === 'number' && scheduledDelay <= 30000, 'in-memory reconnect delay is no greater than 30000ms');
  assertNoSecrets(sessionState, 'mcpBridgeState omits password, cardNumber, cvv, and apiKey fields');
}

async function runServiceWorkerWakeCase() {
  console.log('\n--- service-worker wake state ---');

  const harness = buildClientHarness();
  const client = harness.exports.mcpBridgeClient;

  assert(typeof client.recordWake === 'function', 'mcpBridgeClient.recordWake(reason) exists');
  if (typeof client.recordWake === 'function') {
    await client.recordWake('service-worker-evaluated');
    await client.recordWake('runtime.onMessage');
  }
  await flushMicrotasks();

  const sessionState = harness.chrome.storage.session._dump().mcpBridgeState || (typeof client.getState === 'function' ? client.getState() : undefined);

  assertEqual(sessionState?.lastWakeReason, 'runtime.onMessage', "recordWake('runtime.onMessage') records lastWakeReason");
  assert(typeof sessionState?.wakeCount === 'number' && sessionState.wakeCount >= 2, 'recordWake updates wakeCount');
  assertEqual(harness.chrome.storage.local._dump().mcpBridgeState, undefined, 'wake state does not write chrome.storage.local._dump().mcpBridgeState');
  assertNoSecrets(sessionState, 'wake state omits password, cardNumber, cvv, and apiKey fields');
}

async function runInboundAuthorityReadinessCase() {
  console.log('\n--- cold-boot inbound authority readiness ---');

  let dispatchCalls = 0;
  const harness = buildClientHarness({
    inboundAuthorityReady: false,
    delegationMappings: [{
      delegationId: 'delegation_cold_boot_authority_6108',
      agentId: 'agent_persisted_before_wake',
    }],
    dispatchMcpMessageRoute: async () => {
      dispatchCalls += 1;
      return { accepted: true };
    },
  });
  const client = harness.exports.mcpBridgeClient;
  assertEqual(client.isInboundAuthorityReady(), false,
    'production bridge authority starts closed before combined hydration');
  let rejected = null;
  try {
    await client._routeMessage('agent:status', {
      agentId: 'agent_persisted_before_wake',
      ownershipToken: 'persisted-token-before-wake',
    }, 'cold-boot-old-credential');
  } catch (error) {
    rejected = error;
  }
  assertEqual(rejected && rejected.message, 'mcp_authority_not_ready',
    'old persisted credentials receive the bounded cold-boot rejection');
  assertEqual(dispatchCalls, 0,
    'closed readiness rejects before the MCP dispatcher can read restored authority');

  assertEqual(client.setInboundAuthorityReady(true), true,
    'persisted structural hydration explicitly opens ordinary inbound authority');
  rejected = null;
  try {
    await client._routeMessage('agent:status', {
      agentId: 'agent_persisted_before_wake',
      ownershipToken: 'persisted-token-before-wake',
    }, 'mapped-before-status-reconcile');
  } catch (error) {
    rejected = error;
  }
  assertEqual(rejected && rejected.message, 'delegation_authority_not_ready',
    'a registry-mapped agent remains fenced until daemon status reconciliation');
  rejected = null;
  try {
    await client._routeMessage('agent:register', {
      delegationId: 'delegation_cold_boot_authority_6108',
      clientInfo: { name: 'Claude Code' },
    }, 'delegated-registration-before-status-reconcile');
  } catch (error) {
    rejected = error;
  }
  assertEqual(rejected && rejected.message, 'delegation_authority_not_ready',
    'a delegation-sidecar registration remains fenced before status reconciliation');
  const ordinary = await client._routeMessage('agent:status', {
    agentId: 'agent_unrelated_after_wake',
    ownershipToken: 'ordinary-token-after-wake',
  }, 'ordinary-post-hydration-credential');
  assertDeepEqual(toPlainObject(ordinary), { accepted: true },
    'an unrelated agent remains compatible while delegation reconciliation is pending');
  assertEqual(dispatchCalls, 1,
    'only the unrelated agent reaches dispatch while the delegation fence is closed');

  assertEqual(client.setDelegationAuthorityReady(true), true,
    'daemon status reconciliation explicitly opens delegation-scoped authority');
  const accepted = await client._routeMessage('agent:status', {
    agentId: 'agent_persisted_before_wake',
    ownershipToken: 'persisted-token-before-wake',
  }, 'post-hydration-credential');
  assertDeepEqual(toPlainObject(accepted), { accepted: true },
    'the same route reaches dispatch only after readiness opens');
  assertEqual(dispatchCalls, 2,
    'delegation readiness adds exactly one mapped-agent dispatcher call');
}

async function runConnectedTransitionCase() {
  console.log('\n--- connected transition state ---');

  const harness = buildClientHarness();
  const client = harness.exports.mcpBridgeClient;

  client.connect();
  await flushMicrotasks();
  const socket = harness.sockets[0];
  assert(socket, 'connect creates a WebSocket instance');
  if (socket) socket.open();
  await flushMicrotasks();

  const sessionState = harness.chrome.storage.session._dump().mcpBridgeState || (typeof client.getState === 'function' ? client.getState() : undefined);
  const reconnectDelay = sessionState?.reconnectDelayMs ?? sessionState?.nextReconnectDelayMs ?? client._reconnectDelay;

  assertEqual(sessionState?.status, 'connected', 'fake WebSocket onopen persists status: connected');
  assertEqual(reconnectDelay, 2000, 'fake WebSocket onopen resets reconnect delay to 2000');
  assert(harness.chrome.alarms._cleared().includes('fsb-mcp-bridge-reconnect'), 'fake WebSocket onopen clears fsb-mcp-bridge-reconnect alarm');
  assert(typeof sessionState?.lastConnectedAt === 'string' && sessionState.lastConnectedAt.length > 0, 'fake WebSocket onopen records lastConnectedAt');
  assertNoSecrets(sessionState, 'connected state omits password, cardNumber, cvv, and apiKey fields');
}

async function runAutomationRuntimeEventShapeCase() {
  console.log('\n--- run_task runtime event shape ---');

  const sessionId = 'session_action_event_shape';
  let dispatched = null;
  const harness = buildClientHarness({
    dispatchMcpMessageRoute: async ({ type, payload, mcpMsgId }) => {
      dispatched = { type, payload, mcpMsgId };
      return { success: true, sessionId };
    }
  });
  const client = harness.exports.mcpBridgeClient;
  const sent = [];
  client._send = (payload) => {
    sent.push(payload);
  };

  const resultPromise = client._handleStartAutomation({ task: 'finish checkout' }, 'mcp-msg-199');
  await flushMicrotasks();

  assertDeepEqual(
    dispatched,
    { type: 'mcp:start-automation', payload: { task: 'finish checkout' }, mcpMsgId: 'mcp-msg-199' },
    'run_task dispatches through mcp:start-automation',
  );
  assertEqual(harness.chrome.runtime.onMessage._listeners().length, 1, 'run_task registers one runtime listener');

  harness.chrome.runtime.onMessage._emit({
    action: 'automationProgress',
    sessionId,
    progress: 42,
    phase: 'acting',
    eta: 12,
    actionSummary: 'Clicking submit'
  });

  assertDeepEqual(
    toPlainObject(sent[0]),
    {
      id: 'mcp-msg-199',
      type: 'mcp:progress',
      payload: {
        taskId: sessionId,
        progress: 42,
        phase: 'acting',
        eta: 12,
        action: 'Clicking submit'
      }
    },
    'automationProgress action event emits stable MCP progress payload',
  );

  harness.chrome.runtime.onMessage._emit({
    action: 'automationComplete',
    sessionId,
    result: { summary: 'checkout complete' }
  });

  const result = await resultPromise;
  assertDeepEqual(
    toPlainObject(result),
    {
      sessionId,
      status: 'completed',
      result: { summary: 'checkout complete' }
    },
    'automationComplete action event resolves run_task before timeout',
  );
  assertEqual(harness.chrome.runtime.onMessage._listeners().length, 0, 'run_task removes runtime listener after completion');
  assert(harness.timers.timeouts[0]?.cleared === true, 'run_task clears timeout after completion');
}

async function runAutomationLifecycleBusCase() {
  console.log('\n--- Phase 225-01: run_task resolves via lifecycle bus ---');

  const sessionId = 'session_lifecycle_bus_completion';
  const harness = buildClientHarness({
    installLifecycleBus: true,
    dispatchMcpMessageRoute: async () => ({ success: true, sessionId }),
  });
  const client = harness.exports.mcpBridgeClient;
  client._send = () => {};

  // The harness installed the lifecycle bus inside the vm context before
  // mcp-bridge-client.js evaluated. Reach into the same context to dispatch.
  const bus = harness.exports.lifecycleBus;

  const resultPromise = client._handleStartAutomation({ task: 'lifecycle bus path' }, 'mcp-msg-225-01');
  await flushMicrotasks();

  // Dispatch a terminal event ONLY on the bus (not on chrome.runtime.onMessage)
  // to assert the bus-only resolution path that fixes the same-SW broadcast gap.
  bus.dispatchEvent(new CustomEvent('automationComplete', {
    detail: {
      action: 'automationComplete',
      sessionId,
      result: { summary: 'lifecycle bus completion received' },
    },
  }));

  const result = await resultPromise;
  assertDeepEqual(
    toPlainObject(result),
    {
      sessionId,
      status: 'completed',
      result: { summary: 'lifecycle bus completion received' },
    },
    'lifecycle bus automationComplete resolves run_task without chrome.runtime.onMessage',
  );
  assert(harness.timers.timeouts[0]?.cleared === true, 'lifecycle bus path clears the run_task 300s timeout');

  // Cleanup so subsequent cases get a fresh bus.
  delete globalThis.fsbAutomationLifecycleBus;
}

async function runRunTaskVaultSheetRefusalCase() {
  console.log('\n--- run_task refused while FSB\'s vault sheet asks on the tab ---');

  const refusal = {
    success: false,
    errorCode: 'vault_sheet_open',
    error: 'FSB is asking the user something on this tab (its vault sheet); run_task waits until they answer'
  };
  let response = refusal;
  const harness = buildClientHarness({ dispatchMcpMessageRoute: async () => response });
  const client = harness.exports.mcpBridgeClient;
  const sent = [];
  client._send = (frame) => { sent.push(toPlainObject(frame)); };

  await client._handleMessage(JSON.stringify({ id: 'mcp-run-task-sheet', type: 'mcp:start-automation', payload: { task: 'sign in' } }));
  await flushMicrotasks();
  const frame = sent.find((entry) => entry.id === 'mcp-run-task-sheet');
  assertEqual(frame && frame.type, 'mcp:result', 'the refusal goes back as a result frame');
  assertDeepEqual(frame && frame.payload, refusal,
    'whose payload keeps errorCode vault_sheet_open (and success false), so the server gives its advice');
  assertEqual(harness.chrome.runtime.onMessage._listeners().length, 0, 'and no automation listener is left waiting');

  // Any other refusal still reaches the server as an error frame, as before.
  response = { success: false, errorCode: 'no_active_tab', error: 'No active tab available for automation' };
  await client._handleMessage(JSON.stringify({ id: 'mcp-run-task-no-tab', type: 'mcp:start-automation', payload: { task: 'sign in' } }));
  await flushMicrotasks();
  const other = sent.find((entry) => entry.id === 'mcp-run-task-no-tab');
  assertDeepEqual(other, { id: 'mcp-run-task-no-tab', type: 'mcp:error', payload: { success: false, error: 'No active tab available for automation' } },
    'other start-automation failures are unchanged');
}

async function runBackgroundLifecycleBroadcasterSourceCase() {
  console.log('\n--- Phase 225-01: background lifecycle broadcaster ---');

  const backgroundSource = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');
  const requiredSnippets = [
    'globalThis.fsbAutomationLifecycleBus = new EventTarget()',
    'function fsbBroadcastAutomationLifecycle(message)',
    "bus.dispatchEvent(new CustomEvent(message.action, { detail: message }))",
  ];

  for (const snippet of requiredSnippets) {
    assert(backgroundSource.includes(snippet), `background.js includes ${snippet}`);
  }

  // Ensure terminal broadcasts route through the helper, not raw chrome.runtime.sendMessage.
  const terminalBroadcastRegex = /chrome\.runtime\.sendMessage\(\{\s*\n\s*action:\s*'automation(Complete|Error)'/g;
  const lingering = backgroundSource.match(terminalBroadcastRegex);
  assert(!lingering, 'background.js no longer calls chrome.runtime.sendMessage directly for automationComplete/automationError');
}

async function runVisualSessionRouteCase() {
  console.log('\n--- visual-session route dispatch ---');

  const dispatched = [];
  const harness = buildClientHarness({
    dispatchMcpMessageRoute: async ({ type, payload }) => {
      dispatched.push({ type, payload });
      if (type === 'mcp:start-visual-session') {
        return { success: true, sessionToken: 'visual_token_123', clientLabel: payload.clientLabel, tabId: 7 };
      }
      return { success: true, sessionToken: payload.sessionToken, cleared: true };
    }
  });
  const client = harness.exports.mcpBridgeClient;

  const started = await client._routeMessage('mcp:start-visual-session', {
    clientLabel: 'Codex',
    task: 'Drive checkout',
    detail: 'Preparing checkout'
  }, 'mcp-msg-visual-start');

  assertDeepEqual(
    toPlainObject(dispatched[0]),
    {
      type: 'mcp:start-visual-session',
      payload: {
        clientLabel: 'Codex',
        task: 'Drive checkout',
        detail: 'Preparing checkout'
      }
    },
    'mcp:start-visual-session routes through dispatchMcpMessageRoute',
  );
  assertEqual(started.sessionToken, 'visual_token_123', 'visual-session start returns the issued token');

  const ended = await client._routeMessage('mcp:end-visual-session', {
    sessionToken: 'visual_token_123',
    reason: 'ended'
  }, 'mcp-msg-visual-end');

  assertDeepEqual(
    toPlainObject(dispatched[1]),
    {
      type: 'mcp:end-visual-session',
      payload: {
        sessionToken: 'visual_token_123',
        reason: 'ended'
      }
    },
    'mcp:end-visual-session routes through dispatchMcpMessageRoute',
  );
  assertEqual(ended.cleared, true, 'visual-session end returns the clear result');
}

async function runTriggerMessageRouteCase() {
  console.log('\n--- trigger message route dispatch ---');

  const dispatched = [];
  const harness = buildClientHarness({
    dispatchMcpMessageRoute: async ({ type, payload, mcpMsgId }) => {
      dispatched.push({ type, payload, mcpMsgId });
      return { success: true, routed: type };
    }
  });
  const client = harness.exports.mcpBridgeClient;

  const cases = [
    ['mcp:trigger', { selector: '#price', condition: { kind: 'changed' }, target_tab_id: 7 }],
    ['mcp:stop-trigger', { trigger_id: 'trg_1', tab_id: 7 }],
    ['mcp:get-trigger-status', { trigger_id: 'trg_1', tab_id: 7 }],
    ['mcp:list-triggers', { status: 'armed', tab_id: 7 }]
  ];

  for (let i = 0; i < cases.length; i++) {
    const [type, payload] = cases[i];
    const result = await client._routeMessage(type, payload, `mcp-msg-trigger-${i}`);
    assertDeepEqual(
      toPlainObject(result),
      { success: true, routed: type },
      `${type} returns dispatcher response`,
    );
  }

  assertDeepEqual(
    toPlainObject(dispatched),
    cases.map(([type, payload], i) => ({ type, payload, mcpMsgId: `mcp-msg-trigger-${i}` })),
    'trigger MCP messages route through dispatchMcpMessageRoute',
  );
}

function runIconActivityRouteClassificationCase() {
  console.log('\n--- toolbar icon route classification ---');

  const activities = [];
  const harness = buildClientHarness({
    fsbActionIcon: {
      noteActivity(_tabId, activity) {
        activities.push(activity);
      }
    }
  });
  const client = harness.exports.mcpBridgeClient;

  for (const type of ['mcp:list-credentials', 'mcp:list-payments', 'mcp:stop-trigger']) {
    const callIndex = activities.length;
    client._noteIconActivity(type, {});
    assertEqual(activities.length, callIndex + 1, `${type} reports one toolbar activity`);
    assertEqual(activities[callIndex], 'orbit', `${type} reports read-only Orbit activity`);
  }

  client._noteIconActivity('mcp:trigger', {});
  assertEqual(activities[activities.length - 1], 'sweep', 'a mutating route uses default Sweep activity');

  const beforeCapability = activities.length;
  client._noteIconActivity('mcp:capabilities-invoke', { tab_id: 7 });
  assertEqual(activities.length, beforeCapability,
    'capability invoke skips generic activity so it cannot leave a Sweep tail');
}

async function runIconClaimsTheAgentsTabCase() {
  console.log('\n--- toolbar icon claims the tab the call lands on ---');

  const notes = [];
  const peeks = [];
  const ticks = [];
  const harness = buildClientHarness({
    fsbActionIcon: {
      noteActivity(tabId, activity) { notes.push([tabId, activity]); }
    },
    globals: {
      peekAgentTabId(agentId) {
        peeks.push(agentId);
        return agentId === 'agent_a' ? 42 : null;
      },
      MCPVisualSessionLifecycleUtils: {
        async recordVisualSessionTick(tabId, agentId) { ticks.push([tabId, agentId]); }
      }
    }
  });
  const client = harness.exports.mcpBridgeClient;

  // Hosts omit tab_id when they own one tab. The claim must still be keyed to
  // that tab: a 'global' claim animates the toolbar icon but never reaches
  // the status pill, which reads its tab's own motion.
  client._noteIconActivity('mcp:execute-action', { tool: 'scroll', agentId: 'agent_a', params: {} });
  assertDeepEqual(notes[notes.length - 1], [42, 'sweep'],
    'a call with no tab_id claims the agent\'s own tab');

  client._noteIconActivity('mcp:execute-action', { tool: 'scroll', agentId: 'agent_a', params: { tab_id: 7 } });
  assertDeepEqual(notes[notes.length - 1], [7, 'sweep'], 'an explicit tab_id still wins');

  client._noteIconActivity('mcp:execute-action', { tool: 'scroll', agentId: 'agent_b', params: {} });
  assertDeepEqual(notes[notes.length - 1], [null, 'sweep'],
    'an agent with no resolvable tab falls back to the global claim');

  // open_tab lands on a tab nobody could peek before it existed. The tick that
  // raises its pill claims the new tab.
  const before = notes.length;
  await client._recordVisualSessionTickIfPresent(77, 'agent_a', {
    tool: 'open_tab',
    agentId: 'agent_a',
    params: { url: 'https://example.com' },
    visualSession: { visualReason: 'Opening', client: 'Claude' }
  });
  assertDeepEqual(ticks, [[77, 'agent_a']], 'the visual-session tick still records');
  assertDeepEqual(notes.slice(before), [[77, 'sweep']],
    'the tick claims the tab the call landed on, not the peeked tab');

  const beforeNoSidecar = notes.length;
  await client._recordVisualSessionTickIfPresent(78, 'agent_a', { tool: 'scroll', agentId: 'agent_a' });
  assertEqual(notes.length, beforeNoSidecar, 'no visual session, no pill, no extra claim');
}

async function runIconRestsWhenTheAgentIsDoneCase() {
  console.log('\n--- toolbar icon rests when an agent says it is done ---');

  const events = [];
  const happened = () => events.splice(0);
  const harness = buildClientHarness({
    fsbActionIcon: {
      noteActivity(tabId, activity, owner) { events.push(['note', tabId, activity, owner]); },
      endActivity(owner) { events.push(['end', owner]); }
    },
    globals: {
      peekAgentTabId: () => 42,
      getToolByNameOrVerb: () => ({ name: 'open_tab', _route: 'background' }),
      MCPVisualSessionLifecycleUtils: {
        async recordVisualSessionTick() {},
        async clearVisualSession() {}
      }
    }
  });
  const client = harness.exports.mcpBridgeClient;

  client._noteIconActivity('mcp:execute-action', { tool: 'click', agentId: 'agent_a', params: {} });
  assertDeepEqual(happened(), [['note', 42, 'sweep', 'agent_a']], 'a call says whose work it is');

  // Each of these used to start another 60 seconds.
  for (const [what, type, payload] of [
    ['complete_task', 'mcp:task-status', { tool: 'complete_task', params: { summary: 'Done' } }],
    ['partial_task', 'mcp:task-status', { tool: 'partial_task', params: { summary: 'Half' } }],
    ['fail_task', 'mcp:task-status', { tool: 'fail_task', params: { reason: 'No' } }],
    ['a host that reports the end of a task', 'mcp:task-accounting', { taskId: 't1', taskType: 'fsb_only' }],
    ['the end of a visual session', 'mcp:end-visual-session', {}]
  ]) {
    client._noteIconActivity(type, { ...payload, agentId: 'agent_a' });
    assertDeepEqual(happened(), [['end', 'agent_a']], what + ' ends the motion and starts none');
  }

  // A step marked as the last one moves the icon until it is done.
  client._handleExecuteBackground = async () => {
    events.push(['step']);
    return { success: true, tabId: 77, url: 'https://example.com' };
  };
  client._resolveMcpSessionRecordTarget = async () => null;
  client._recordMcpSessionAction = () => {};
  const step = (isFinal) => client._handleExecuteAction({
    tool: 'open_tab',
    agentId: 'agent_a',
    params: { url: 'https://example.com' },
    visualSession: { visualReason: 'Opening', client: 'Claude', isFinal }
  });
  await step(false);
  assertDeepEqual(happened(), [['step'], ['note', 77, 'sweep', 'agent_a']], 'a step that is not the last one leaves it moving');
  await step(true);
  assertDeepEqual(happened(), [['step'], ['note', 77, 'sweep', 'agent_a'], ['end', 'agent_a']], 'the last step ends the motion once it is done');
}

async function runCapabilityIconLifecycleCase() {
  console.log('\n--- capability Ring request lifecycle ---');

  {
    const events = [];
    const completion = deferred();
    const harness = buildClientHarness({
      fsbActionIcon: {
        noteActivity(tabId, activity) { events.push(['note', tabId, activity]); },
        beginCapability(tabId) { events.push(['begin', tabId]); },
        endCapability(tabId) { events.push(['end', tabId]); }
      },
      dispatchMcpMessageRoute: async ({ type }) => {
        events.push(['dispatch', type]);
        return completion.promise;
      }
    });
    const pending = harness.exports.mcpBridgeClient._routeMessage(
      'mcp:capabilities-invoke',
      { slug: 'github.notifications', tab_id: 7 },
      'capability-success'
    );
    await flushMicrotasks();
    assertDeepEqual(events, [
      ['begin', 7],
      ['dispatch', 'mcp:capabilities-invoke']
    ], 'accepted MCP invoke begins Ring before dispatch and holds it while unsettled');
    completion.resolve({ success: true, data: { ok: true } });
    const result = await pending;
    assertDeepEqual(toPlainObject(result), { success: true, data: { ok: true } },
      'successful MCP invoke preserves its dispatcher result');
    assertDeepEqual(events, [
      ['begin', 7],
      ['dispatch', 'mcp:capabilities-invoke'],
      ['end', 7]
    ], 'successful MCP invoke balances Ring in finally with no generic note');
  }

  for (const scenario of [
    { label: 'guarded result', response: { success: false, code: 'RECIPE_CONSENT_REQUIRED' } },
    { label: 'unavailable router', response: { success: false, error: 'FsbCapabilityRouter unavailable' } }
  ]) {
    const events = [];
    const harness = buildClientHarness({
      fsbActionIcon: {
        noteActivity(tabId, activity) { events.push(['note', tabId, activity]); },
        beginCapability(tabId) { events.push(['begin', tabId]); },
        endCapability(tabId) { events.push(['end', tabId]); }
      },
      dispatchMcpMessageRoute: async () => scenario.response
    });
    const result = await harness.exports.mcpBridgeClient._routeMessage(
      'mcp:capabilities-invoke',
      { slug: 'github.notifications', tab_id: 8 },
      'capability-' + scenario.label.replace(/\s+/g, '-')
    );
    assertDeepEqual(toPlainObject(result), scenario.response,
      scenario.label + ' response is preserved');
    assertDeepEqual(events, [['begin', 8], ['end', 8]],
      scenario.label + ' still balances the capability Ring');
  }

  {
    const events = [];
    const harness = buildClientHarness({
      fsbActionIcon: {
        noteActivity(tabId, activity) { events.push(['note', tabId, activity]); },
        beginCapability(tabId) { events.push(['begin', tabId]); },
        endCapability(tabId) { events.push(['end', tabId]); }
      },
      dispatchMcpMessageRoute: async () => { throw new Error('invalid capability payload'); }
    });
    let thrown = null;
    try {
      await harness.exports.mcpBridgeClient._routeMessage(
        'mcp:capabilities-invoke',
        { slug: '', tab_id: 9 },
        'capability-validation-error'
      );
    } catch (error) {
      thrown = error;
    }
    assertEqual(thrown && thrown.message, 'invalid capability payload',
      'capability validation/dispatch errors still propagate');
    assertDeepEqual(events, [['begin', 9], ['end', 9]],
      'thrown capability errors balance Ring in finally');
  }

  {
    const events = [];
    const harness = buildClientHarness({
      inboundAuthorityReady: false,
      fsbActionIcon: {
        noteActivity(tabId, activity) { events.push(['note', tabId, activity]); },
        beginCapability(tabId) { events.push(['begin', tabId]); },
        endCapability(tabId) { events.push(['end', tabId]); }
      }
    });
    let thrown = null;
    try {
      await harness.exports.mcpBridgeClient._routeMessage(
        'mcp:capabilities-invoke',
        { slug: 'github.notifications', tab_id: 10 },
        'capability-before-authority'
      );
    } catch (error) {
      thrown = error;
    }
    assertEqual(thrown && thrown.message, 'mcp_authority_not_ready',
      'bridge authority still rejects an invoke before routing');
    assertDeepEqual(events, [], 'Ring begins only after bridge authority checks pass');
  }
}

function runBackgroundArmingSourceCase() {
  console.log('\n--- background wake arming source ---');

  const backgroundSource = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');
  const requiredSnippets = [
    'function armMcpBridge(reason)',
    "armMcpBridge('service-worker-evaluated')",
    "armMcpBridge('runtime.onInstalled')",
    "armMcpBridge('runtime.onStartup')",
    "armMcpBridge('runtime.onMessage')",
    "armMcpBridge('runtime.onConnect')",
    "armMcpBridge('webNavigation.onCommitted')",
    "armMcpBridge('action.onClicked')",
    'alarm.name === MCP_RECONNECT_ALARM',
    "armMcpBridge('alarm:' + MCP_RECONNECT_ALARM)"
  ];

  for (const snippet of requiredSnippets) {
    assert(backgroundSource.includes(snippet), `background.js includes ${snippet}`);
  }

  const armStart = backgroundSource.indexOf('function armMcpBridge(reason) {');
  const armEnd = backgroundSource.indexOf("\n\narmMcpBridge('service-worker-evaluated')", armStart);
  const armSource = backgroundSource.slice(armStart, armEnd);
  assert(armSource.includes('mcpBridgeClient.connect()'),
    'cold wake still connects the bridge so daemon status can reconcile');
  assert(!armSource.includes('isInboundAuthorityReady'),
    'socket arming is independent from the inbound command authority gate');

  const visualSessionSnippets = [
    "const MCP_VISUAL_SESSION_STORAGE_KEY = 'fsbMcpVisualSessions'",
    'chrome.storage.session.get([MCP_VISUAL_SESSION_STORAGE_KEY])',
    'chrome.storage.session.set({',
    'restorePersistedMcpVisualSessions()',
    'planMcpVisualSessionReplay',
    'finalClearAt',
    'lastUpdateAt',
    "source: 'contentScriptReady'",
    "source: 'port_ready'",
    'replayMcpVisualSessionForTab(tabId',
  ];

  for (const snippet of visualSessionSnippets) {
    assert(backgroundSource.includes(snippet), `background.js includes ${snippet}`);
  }
}

/**
 * Safari transport selection (ws probe -> native pin), including the TTL.
 *
 * The pin is remembered in chrome.storage.local for 7 days. _transportPlan()
 * stops honouring it once it ages out and goes back to probing ws -- so the
 * outcome recorder MUST score those attempts. When it did not, an expired
 * native pin was permanent in one direction and unreachable in the other: the
 * plan said ws, the recorder said "already native, nothing to score", and the
 * bridge retried a transport that cannot work on that browser forever.
 */
async function runSafariTransportPolicyCase() {
  console.log('\n--- Safari transport policy ---');
  const TTL = 7 * 24 * 60 * 60 * 1000;
  const KEY = 'fsbMcpTransportPolicy';

  async function clientWith(policy) {
    const harness = buildClientHarness({
      platform: 'safari',
      storageLocalSeed: policy ? { [KEY]: policy } : undefined
    });
    const client = new harness.exports.MCPBridgeClient();
    await client._policyHydrating;
    await flushMicrotasks();
    return { harness, client };
  }

  // 1. A fresh native pin is honoured.
  {
    const { client } = await clientWith({ decided: 'native', decidedAt: Date.now(), wsAttempts: 2 });
    assertEqual(client._transportPlan(), 'native', 'fresh native pin selects the native transport');
  }

  // 2. An expired pin re-probes ws.
  {
    const { client } = await clientWith({ decided: 'native', decidedAt: Date.now() - TTL - 1, wsAttempts: 2 });
    assertEqual(client._transportPlan(), 'ws', 'expired native pin falls back to probing ws');

    // ...and the re-probe is scored. Two strikes, from zero -- not inherited
    // from the attempt count that pinned it last time.
    client._activeTransport = 'ws';
    client._recordTransportOutcome('fail', 'socket_close');
    assertEqual(client._transportPlan(), 'ws', 'one failed re-probe does not re-pin');
    client._recordTransportOutcome('fail', 'socket_close');
    assertEqual(client._transportPlan(), 'native', 'a second failure re-pins to native');
    assert(client._transportPolicy.decidedAt > Date.now() - 5000, 'the renewed pin carries a fresh timestamp');
  }

  // 3. A working ws under an expired pin wins outright.
  {
    const { client } = await clientWith({ decided: 'native', decidedAt: Date.now() - TTL - 1, wsAttempts: 2 });
    client._activeTransport = 'ws';
    client._recordTransportOutcome('open');
    assertEqual(client._transportPlan(), 'ws', 'a successful ws re-probe pins ws');
  }

  // 4. A live native pin still suppresses scoring, so a plain server outage
  //    cannot flap the transport back to ws.
  {
    const { client } = await clientWith({ decided: 'native', decidedAt: Date.now(), wsAttempts: 2 });
    client._activeTransport = 'native';
    client._recordTransportOutcome('fail', 'socket_close');
    assertEqual(client._transportPlan(), 'native', 'native failures never re-enable ws');
  }

  // 5. Chrome never enters any of it.
  {
    const harness = buildClientHarness();
    const client = new harness.exports.MCPBridgeClient();
    assertEqual(client._policyHydrating, null, 'Chrome does not hydrate a transport policy');
    assertEqual(client._transportPlan(), 'ws', 'Chrome always plans ws');
    client._recordTransportOutcome('fail', 'security');
    assertEqual(client._transportPolicy, null, 'Chrome never records a transport policy');
  }

  // 6. A LIVE ws pin suppresses scoring, symmetrically with the native pin.
  //
  //    Without this the probe is one-way: ws gets pinned on first success, then
  //    the very next time the MCP server is stopped -- a separate local process
  //    the user starts on demand -- two failed reconnects (~4s at base backoff)
  //    demote a transport this browser has already PROVEN, for the full 7-day
  //    TTL. The onclose guard cannot catch it: `!this._connected` only describes
  //    the current attempt, not "ws has worked here before".
  {
    const { client } = await clientWith({ decided: 'ws', decidedAt: Date.now(), wsAttempts: 0 });
    client._activeTransport = 'ws';
    client._recordTransportOutcome('fail', 'socket_close');
    client._recordTransportOutcome('fail', 'socket_close');
    assertEqual(client._transportPlan(), 'ws',
      'a live ws pin survives a server outage instead of demoting to native');
    assertEqual(client._transportPolicy.wsAttempts, 0,
      'failures under a live ws pin are not scored at all');
  }

  // 7. Every successful open RENEWS the ws pin. A pin that only ever got its
  //    timestamp on the first connect ages out while the transport is plainly
  //    working, which reopens case 6 the moment the TTL lapses.
  {
    const aging = Date.now() - TTL + 60_000;
    const { client } = await clientWith({ decided: 'ws', decidedAt: aging, wsAttempts: 0 });
    client._activeTransport = 'ws';
    client._recordTransportOutcome('open');
    assert(client._transportPolicy.decidedAt > aging, 'a successful open refreshes an aging ws pin');
    assert(client._policyIsFresh(client._transportPolicy), 'the renewed ws pin is fresh again');
  }
}

/**
 * The native transport's payload ceiling is a BYTE budget, so the guard in
 * _sendResult has to measure bytes. JSON.stringify(...).length counts UTF-16
 * units, which under-reports a CJK or emoji payload by up to 3x -- exactly the
 * oversized result the guard exists to refuse would sail through it and get
 * base64-chunked over XPC anyway.
 *
 * softPayloadLimit is an own property of the native transport and undefined on
 * a real WebSocket, so Chrome never reaches any of this.
 */
async function runNativePayloadCapCase() {
  console.log('\n--- native payload cap is measured in bytes ---');

  const harness = buildClientHarness({ platform: 'safari' });
  const client = new harness.exports.MCPBridgeClient();

  const CAP = 1000;
  const sent = [];
  client._ws = { softPayloadLimit: CAP, readyState: 1, send: (s) => sent.push(s) };

  // 600 CJK chars = 1800 UTF-8 bytes: under the cap by .length, over it by bytes.
  const text = '\u6587'.repeat(600);
  assert(text.length < CAP, 'fixture is under the cap by UTF-16 length');
  assert(new TextEncoder().encode(text).length > CAP, 'fixture is over the cap in UTF-8 bytes');

  client._sendResult('req-1', { text });
  assertEqual(sent.length, 1, 'exactly one frame goes out');
  const frame = JSON.parse(sent[0]);
  assertEqual(frame.type, 'mcp:error', 'an over-cap multibyte result is refused, not chunked');
  assert(/payload_too_large/.test(frame.payload.error), 'the refusal names payload_too_large');

  // An ASCII result that genuinely fits still goes through untouched.
  sent.length = 0;
  client._sendResult('req-2', { text: 'a'.repeat(100) });
  assertEqual(JSON.parse(sent[0]).type, 'mcp:result', 'an in-budget result is still delivered');
}

const VALID_PAIRING_CODE = 'fsb-auth.' + 'A'.repeat(43);

async function runPairingConstructionCases() {
  console.log('\n--- Phase 59 pairing-aware connection construction ---');

  {
    const harness = buildClientHarness();
    harness.exports.mcpBridgeClient.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    assertEqual(harness.exports.MCP_BRIDGE_PAIRING_KEY, 'fsbMcpBridgePairing', 'pairing storage key is exact');
    assertEqual(harness.exports.FSB_EXT_PROTOCOL, 'fsb-ext-v1', 'stable extension subprotocol is exact');
    assertEqual(socket.url, 'ws://localhost:7225', 'unpaired WebSocket uses the unchanged bridge URL');
    assertEqual(socket.protocols, undefined, 'unpaired WebSocket preserves the legacy single-argument constructor');
    assert(!/[?#]/.test(socket.url), 'unpaired bridge URL contains no query or hash credential transport');
  }

  {
    const logs = [];
    const harness = buildClientHarness({
      session: {
        fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: 1_783_900_000_000 }
      },
      console: {
        log: (...args) => logs.push(args),
        warn: (...args) => logs.push(args),
        error: (...args) => logs.push(args)
      }
    });
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    assertDeepEqual(toPlainObject(socket.protocols), ['fsb-ext-v1', VALID_PAIRING_CODE], 'configured WebSocket offers stable and credential subprotocols in order');
    assertEqual(socket.url, 'ws://localhost:7225', 'configured WebSocket keeps the credential out of the URL');
    assertEqual(client.getState().pairingStatus, 'configured', 'stored credential begins configured, not paired');
    const publicState = JSON.stringify(client.getState());
    const persistedState = JSON.stringify(harness.chrome.storage.session._dump().mcpBridgeState || {});
    const capturedLogs = JSON.stringify(logs);
    const interior = VALID_PAIRING_CODE.slice(15, 31);
    for (const [value, label] of [[publicState, 'getState'], [persistedState, 'mcpBridgeState'], [capturedLogs, 'captured logs']]) {
      assert(!value.includes(VALID_PAIRING_CODE), `${label} omits the full pairing credential`);
      assert(!value.includes(interior), `${label} omits a 16-character interior credential substring`);
    }
  }

  for (const record of [
    { pairingCode: 'fsb-auth.short', storedAt: Date.now() },
    { pairingCode: VALID_PAIRING_CODE, storedAt: Infinity },
    { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now(), extra: true }
  ]) {
    const harness = buildClientHarness({ session: { fsbMcpBridgePairing: record } });
    harness.exports.mcpBridgeClient.connect();
    await flushMicrotasks();
    assertEqual(harness.sockets[0].protocols, undefined, 'malformed or non-exact session record is ignored');
    assertEqual(harness.exports.mcpBridgeClient.getState().pairingStatus, 'unpaired', 'invalid session record clears in-memory pairing state');
  }
}

async function runPairingProbeAndReloadCases() {
  console.log('\n--- Phase 59 authenticated pairing probe and reload ---');

  {
    const harness = buildClientHarness({
      session: { fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() } }
    });
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const probe = JSON.parse(socket.sent[0]);
    assertEqual(client.getState().pairingStatus, 'configured', 'WebSocket open alone remains configured');
    assertDeepEqual(
      { type: probe.type, method: probe.method, payload: probe.payload },
      { type: 'ext:request', method: 'bridge.auth-status', payload: {} },
      'open configured socket sends the secret-free bridge.auth-status probe'
    );
    assert(!JSON.stringify(probe).includes(VALID_PAIRING_CODE), 'auth-status probe frame contains no credential');
    socket.receive({ id: probe.id, type: 'ext:response', payload: { authorized: true } });
    await flushMicrotasks();
    assertEqual(client.getState().pairingStatus, 'paired', 'exact authorized:true probe promotes to paired');
  }

  {
    const harness = buildClientHarness({
      session: { fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() } }
    });
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const probe = JSON.parse(socket.sent[0]);
    socket.receive({
      id: probe.id,
      type: 'ext:response',
      error: { code: 'ext_unauthorized', message: 'Extension authorization is unavailable', retryable: false }
    });
    await flushMicrotasks();
    assertEqual(client.getState().pairingStatus, 'expired', 'unauthorized probe marks the stored credential expired');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const first = harness.sockets[0];
    first.open();
    await harness.chrome.storage.session.set({
      fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() }
    });
    const reloadPromise = client.reloadPairingAndReconnect();
    await flushMicrotasks();
    const replacement = harness.sockets[1];
    assertEqual(first.closeCount, 1, 'pairing reload closes the prior socket exactly once');
    assert(replacement && replacement !== first, 'pairing reload creates one replacement socket');
    assertDeepEqual(toPlainObject(replacement.protocols), ['fsb-ext-v1', VALID_PAIRING_CODE], 'replacement socket uses newly loaded authority');
    replacement.open();
    const probe = JSON.parse(replacement.sent[0]);
    replacement.receive({ id: probe.id, type: 'ext:response', payload: { authorized: true } });
    const result = await reloadPromise;
    assertDeepEqual(toPlainObject(result), { pairingStatus: 'paired' }, 'reload resolves paired only after authenticated probe');
  }

  {
    const harness = buildClientHarness({
      throwOnConstruct: true,
      session: { fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() } }
    });
    const result = await harness.exports.mcpBridgeClient.reloadPairingAndReconnect();
    assertDeepEqual(toPlainObject(result), { pairingStatus: 'configured' }, 'offline reload retains honest configured status');
  }

  {
    const harness = buildClientHarness({
      deferClose: true,
      session: { fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() } }
    });
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const first = harness.sockets[0];
    first.open();
    const firstProbe = JSON.parse(first.sent[0]);
    first.receive({ id: firstProbe.id, type: 'ext:response', payload: { authorized: true } });
    await flushMicrotasks();
    assertEqual(client.getState().pairingStatus, 'paired', 'incumbent socket is paired before delayed replacement close');

    let oldRejectionCount = 0;
    const oldApplicationRequest = client.sendExtRequest('agent.old-socket', { task: 'do not retain' });
    const oldApplicationOutcome = oldApplicationRequest.then(
      () => ({ resolved: true }),
      (error) => {
        oldRejectionCount++;
        return { resolved: false, error };
      }
    );
    assertEqual(client._extPending.size, 1, 'old socket owns one pending application request before reload');

    const reloadPromise = client.reloadPairingAndReconnect();
    await flushMicrotasks();
    const pairingCloseTimeout = harness.timers.timeouts.find((timer) => timer.delay === 1000 && !timer.cleared);
    assert(pairingCloseTimeout, 'pairing reload exposes the bounded old-socket close timeout');
    pairingCloseTimeout.fn();
    await flushMicrotasks();

    const replacement = harness.sockets[1];
    replacement.open();
    const replacementProbe = JSON.parse(replacement.sent[0]);
    assertEqual(client._extPending.size, 2, 'old application request and replacement auth probe are pending together');

    first.finishClose();
    const oldOutcome = await oldApplicationOutcome;
    assertEqual(oldOutcome.resolved, false, 'late old-socket close rejects its application request instead of resolving');
    assertEqual(oldOutcome.error.code, 'bridge_topology_changed', 'old-socket application request rejects with topology error');
    assertEqual(oldRejectionCount, 1, 'old-socket application request rejects exactly once');
    assertEqual(client._ws, replacement, 'late old-socket close preserves the replacement socket');
    assertEqual(client.isConnected, true, 'late old-socket close preserves replacement connectivity');
    assertEqual(client.getState().status, 'connected', 'late old-socket close preserves connected status');
    assertEqual(client.getState().pairingStatus, 'configured', 'late old-socket close does not expire the in-flight replacement probe');
    assertEqual(client._extPending.size, 1, 'late old-socket close clears only old work and preserves the replacement auth probe');

    replacement.receive({ id: replacementProbe.id, type: 'ext:response', payload: { authorized: true } });
    const result = await reloadPromise;
    assertDeepEqual(toPlainObject(result), { pairingStatus: 'paired' }, 'replacement auth probe settles once after the stale close');
    assertEqual(client.isConnected, true, 'replacement remains connected after authenticated settlement');
    assertEqual(client._extPending.size, 0, 'replacement auth probe clears exactly once after settlement');
  }
}

async function runAdapterCompatibilityRequestCases() {
  console.log('\n--- Phase 62 paired compatibility request lifecycle ---');

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const sentBefore = socket.sent.length;
    await client.requestAdapterCompatibility().then(
      () => assert(false, 'unpaired compatibility request rejects instead of resolving'),
      (error) => assertEqual(error.code, 'ext_unauthorized',
        'compatibility request rejects before transport until pairing is authenticated')
    );
    assertEqual(socket.sent.length, sentBefore,
      'unpaired compatibility request emits no reverse-channel frame');
    assertEqual(client._extPending.size, 0,
      'unpaired compatibility request allocates no pending correlation');
  }

  {
    const harness = buildClientHarness({
      session: { fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() } }
    });
    const client = harness.exports.mcpBridgeClient;
    const pairingTransitions = [];
    const removePairingObserver = client.addPairingStatusObserver((status) => {
      pairingTransitions.push(status);
    });
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const authProbe = JSON.parse(socket.sent[0]);
    socket.receive({ id: authProbe.id, type: 'ext:response', payload: { authorized: true } });
    await flushMicrotasks();
    assertEqual(pairingTransitions.filter((status) => status === 'paired').length, 1,
      'authenticated probe publishes one paired transition');

    const pending = client.requestAdapterCompatibility();
    const request = JSON.parse(socket.sent[1]);
    assertDeepEqual(toPlainObject(request), {
      id: request.id,
      type: 'ext:request',
      method: 'adapter.compatibility',
      payload: {}
    }, 'compatibility wrapper sends only the exact method and empty payload frame');
    assertEqual(harness.exports.ADAPTER_COMPATIBILITY_REQUEST_TIMEOUT_MS, 5000,
      'compatibility wrapper exports one exact five-second timeout');
    const requestTimer = harness.timers.timeouts.find((timer) => (
      timer.delay === 5000 && !timer.cleared
    ));
    assert(!!requestTimer, 'compatibility wrapper owns one live five-second pending timer');
    assertEqual(client._extPending.size, 1,
      'compatibility wrapper allocates exactly one pending correlation');

    const safeSnapshot = {
      schemaVersion: 1,
      checkedAt: 123456789,
      adapters: [{
        adapterId: 'claude-code',
        displayLabel: 'Claude Code',
        status: 'supported',
        reason: 'within_tested_range'
      }]
    };
    socket.receive({ id: request.id, type: 'ext:response', payload: safeSnapshot });
    assertDeepEqual(toPlainObject(await pending), safeSnapshot,
      'compatibility wrapper returns the bounded daemon payload without interpretation');
    assertEqual(requestTimer.cleared, true,
      'compatibility final clears its five-second timer');
    socket.receive({ id: authProbe.id, type: 'ext:response', payload: { authorized: true } });
    await flushMicrotasks();
    assertEqual(pairingTransitions.filter((status) => status === 'paired').length, 1,
      'duplicate authenticated finals cannot publish another paired transition');
    assertEqual(removePairingObserver(), true, 'pairing observer is removable once');
    assertEqual(removePairingObserver(), false, 'pairing observer removal is idempotent');
  }

  {
    const harness = buildClientHarness({
      session: { fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() } }
    });
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const authProbe = JSON.parse(socket.sent[0]);
    socket.receive({ id: authProbe.id, type: 'ext:response', payload: { authorized: true } });
    await flushMicrotasks();
    const timedOut = client.requestAdapterCompatibility();
    const timeout = harness.timers.timeouts.find((timer) => timer.delay === 5000 && !timer.cleared);
    timeout.fn();
    await timedOut.then(
      () => assert(false, 'compatibility timeout rejects instead of resolving'),
      (error) => assertEqual(error.code, 'ext_request_timeout',
        'compatibility timeout preserves the existing reverse-channel error union')
    );
    assertEqual(client._extPending.size, 0,
      'compatibility timeout clears its only pending correlation');
  }
}

async function runExtRequestLifecycleCases() {
  console.log('\n--- Phase 59 reverse request lifecycle ---');

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const pending = client.sendExtRequest('delegate.start', {
      adapterId: 'claude-code',
      task: 'a valid run that exceeds short RPC budgets'
    }, { timeout: 1000 });
    const request = JSON.parse(socket.sent[0]);
    const lifecycleTimer = harness.timers.timeouts.find((timer) => (
      timer.delay === harness.exports.DELEGATION_START_REQUEST_TIMEOUT_MS
      && !timer.cleared
    ));
    assertEqual(harness.exports.DELEGATION_START_REQUEST_TIMEOUT_MS, 2820000,
      'delegate.start owns a 45-minute run plus bounded cleanup transport budget');
    assert(!!lifecycleTimer, 'delegate.start ignores generic 30/120-second RPC timeout selection');
    assertEqual(client._extPending.size, 1,
      'delegate.start remains pending after both generic short-RPC ceilings');
    socket.receive({
      id: request.id,
      type: 'ext:response',
      payload: { delegationId: 'delegation_long_lived', status: 'succeeded' }
    });
    const result = await pending;
    assertDeepEqual(toPlainObject(result), {
      delegationId: 'delegation_long_lived',
      status: 'succeeded'
    }, 'long-lived delegate.start still settles only on its final response');
    assertEqual(lifecycleTimer.cleared, true, 'delegate.start clears its lifecycle timer after final settlement');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const pending = client.sendExtRequest('provider.auth.begin', {
      providerId: 'grok-build'
    }, { timeout: 1000 });
    const request = JSON.parse(socket.sent[0]);
    const authTimer = harness.timers.timeouts.find((timer) => (
      timer.delay === harness.exports.PROVIDER_AUTH_BEGIN_REQUEST_TIMEOUT_MS
      && !timer.cleared
    ));
    assertEqual(harness.exports.PROVIDER_AUTH_BEGIN_REQUEST_TIMEOUT_MS, 390000,
      'provider.auth.begin outlasts the 5-minute login window plus both detection passes');
    assert(!!authTimer, 'provider.auth.begin ignores generic 30/120-second RPC timeout selection');
    assertEqual(client._extPending.size, 1,
      'provider.auth.begin remains pending after the caller-supplied short timeout elapses');
    socket.receive({
      id: request.id,
      type: 'ext:response',
      payload: { state: 'oauth' }
    });
    const result = await pending;
    assertDeepEqual(toPlainObject(result), { state: 'oauth' },
      'provider.auth.begin settles only on its final response');
    assertEqual(authTimer.cleared, true, 'provider.auth.begin clears its login timer after settlement');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const events = [];
    const resultPromise = client.sendExtRequest('agent.test', { task: 'one' }, {
      timeout: 7000,
      onEvent: (eventName, payload) => events.push({ eventName, payload: toPlainObject(payload) })
    });
    const request = JSON.parse(socket.sent[0]);
    assertDeepEqual(
      Object.keys(request).sort(),
      ['id', 'method', 'payload', 'type'],
      'ext request sends only id/type/method/payload'
    );
    assertDeepEqual(
      { type: request.type, method: request.method, payload: request.payload },
      { type: 'ext:request', method: 'agent.test', payload: { task: 'one' } },
      'ext request JSON matches the additive frame contract'
    );
    socket.receive({ id: request.id, type: 'ext:event', event: 'progress', payload: { step: 1 } });
    socket.receive({ id: request.id, type: 'ext:event', event: 'progress', payload: { step: 2 } });
    assertEqual(client._extPending.size, 1, 'events do not settle the pending request');
    socket.receive({ id: request.id, type: 'ext:response', payload: { ok: true } });
    const result = await resultPromise;
    assertDeepEqual(toPlainObject(events), [
      { eventName: 'progress', payload: { step: 1 } },
      { eventName: 'progress', payload: { step: 2 } }
    ], 'zero-or-more ext events are delivered in order before final');
    assertDeepEqual(toPlainObject(result), { ok: true }, 'first final response resolves the request payload');
    assertEqual(client._extPending.size, 0, 'final response clears pending state');
    socket.receive({ id: request.id, type: 'ext:response', payload: { ok: false } });
    assertEqual(client._extPending.size, 0, 'duplicate final is dropped after settlement');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const rejected = client.sendExtRequest('agent.test', {});
    const request = JSON.parse(socket.sent[0]);
    socket.receive({
      id: request.id,
      type: 'ext:response',
      error: { code: 'agent_provider_offline', message: 'No handler', retryable: true }
    });
    await rejected.then(
      () => assert(false, 'error final rejects instead of resolving'),
      (error) => {
        assertEqual(error.code, 'agent_provider_offline', 'error final preserves stable error code');
        assertEqual(error.retryable, true, 'error final preserves retryable flag');
      }
    );
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const timedOut = client.sendExtRequest('agent.timeout', {}, { timeout: 1000 });
    const timeout = harness.timers.timeouts.find((timer) => timer.delay === 1000 && !timer.cleared);
    timeout.fn();
    await timedOut.then(
      () => assert(false, 'timeout rejects instead of resolving'),
      (error) => assertEqual(error.code, 'ext_request_timeout', 'timeout rejects with ext_request_timeout')
    );
    assertEqual(client._extPending.size, 0, 'timeout clears pending state');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const pending = client.sendExtRequest('agent.close', { once: true });
    const originalFrame = socket.sent[0];
    socket.close();
    await pending.then(
      () => assert(false, 'socket close rejects instead of resolving'),
      (error) => assertEqual(error.code, 'bridge_topology_changed', 'socket close rejects with topology error')
    );
    assertEqual(client._extPending.size, 0, 'socket close clears every reverse pending entry');
    const reconnectTimer = harness.timers.timeouts.find((timer) => !timer.cleared && timer.delay >= 2000);
    reconnectTimer.fn();
    await flushMicrotasks();
    const replacement = harness.sockets[1];
    replacement.open();
    assert(!replacement.sent.includes(originalFrame), 'reconnect never replays an application ext request');
  }
}

async function runAsyncExtObserverCases() {
  console.log('\n--- Phase 61 per-correlation async event barriers ---');

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();

    const firstEventGate = deferred();
    const order = [];
    const removeFirst = client.addEventObserver(async (event) => {
      order.push(`${event.payload.owner}:${event.payload.step}:global-1:start`);
      if (event.payload.owner === 'a' && event.payload.step === 1) {
        await firstEventGate.promise;
      }
      order.push(`${event.payload.owner}:${event.payload.step}:global-1:end`);
    });
    client.addEventObserver(async (event) => {
      order.push(`${event.payload.owner}:${event.payload.step}:global-2`);
    });

    const requestA = client.sendExtRequest('delegate.start', { task: 'a' }, {
      onEvent: async (_eventName, payload) => {
        order.push(`${payload.owner}:${payload.step}:request`);
      }
    });
    const frameA = JSON.parse(socket.sent[0]);
    const requestB = client.sendExtRequest('delegate.start', { task: 'b' }, {
      onEvent: async (_eventName, payload) => {
        order.push(`${payload.owner}:${payload.step}:request`);
      }
    });
    const frameB = JSON.parse(socket.sent[1]);

    socket.receive({ id: frameA.id, type: 'ext:event', event: 'progress', payload: { owner: 'a', step: 1 } });
    socket.receive({ id: frameA.id, type: 'ext:event', event: 'progress', payload: { owner: 'a', step: 2 } });
    socket.receive({ id: frameB.id, type: 'ext:event', event: 'progress', payload: { owner: 'b', step: 1 } });
    socket.receive({ id: frameA.id, type: 'ext:response', payload: { ok: 'a' } });
    socket.receive({ id: frameB.id, type: 'ext:response', payload: { ok: 'b' } });

    let aSettled = false;
    requestA.finally(() => { aSettled = true; });
    const resultB = await requestB;
    assertDeepEqual(toPlainObject(resultB), { ok: 'b' }, 'a second correlation settles while the first correlation observer is deferred');
    assertEqual(aSettled, false, 'matching final remains blocked behind its own deferred observer tail');
    assert(order.includes('b:1:request'), 'the unrelated correlation runs its complete observer roster independently');
    assert(!order.includes('a:2:global-1:start'), 'event N+1 waits for deferred event N within one correlation');

    firstEventGate.resolve();
    const resultA = await requestA;
    assertDeepEqual(toPlainObject(resultA), { ok: 'a' }, 'matching final resolves after every earlier event observer completes');
    assertDeepEqual(order.filter((entry) => entry.startsWith('a:')), [
      'a:1:global-1:start',
      'a:1:global-1:end',
      'a:1:global-2',
      'a:1:request',
      'a:2:global-1:start',
      'a:2:global-1:end',
      'a:2:global-2',
      'a:2:request'
    ], 'global observers retain registration order and legacy per-request observers run after them for each event');
    assertEqual(removeFirst(), true, 'observer remover unregisters its observer exactly once');
    assertEqual(removeFirst(), false, 'observer remover is idempotent');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();

    let failingObserverCalls = 0;
    client.addEventObserver((event) => {
      if (event.payload.fail === 'throw') {
        failingObserverCalls++;
        throw new Error('synchronous observer detail');
      }
      if (event.payload.fail === 'reject') {
        failingObserverCalls++;
        return Promise.reject(new Error('asynchronous observer detail'));
      }
      return undefined;
    });

    const throwing = client.sendExtRequest('delegate.start', { task: 'throw' });
    const throwFrame = JSON.parse(socket.sent[0]);
    const unrelated = client.sendExtRequest('delegate.start', { task: 'unrelated' });
    const unrelatedFrame = JSON.parse(socket.sent[1]);
    socket.receive({ id: throwFrame.id, type: 'ext:event', event: 'progress', payload: { fail: 'throw' } });
    socket.receive({ id: unrelatedFrame.id, type: 'ext:event', event: 'progress', payload: { ok: true } });
    socket.receive({ id: throwFrame.id, type: 'ext:response', payload: { nominalSuccess: true } });
    socket.receive({ id: unrelatedFrame.id, type: 'ext:response', payload: { ok: true } });

    await throwing.then(
      () => assert(false, 'a synchronous observer failure wins over a nominal success final'),
      (error) => {
        assertEqual(error.code, 'ext_event_observer_failed', 'synchronous observer failure becomes the typed bridge failure');
        assertEqual(error.retryable, false, 'observer failure is non-retryable at the bridge correlation boundary');
      }
    );
    assertDeepEqual(toPlainObject(await unrelated), { ok: true }, 'observer failure does not reject or delay an unrelated request');

    const rejecting = client.sendExtRequest('delegate.start', { task: 'reject' });
    const rejectFrame = JSON.parse(socket.sent[2]);
    socket.receive({ id: rejectFrame.id, type: 'ext:event', event: 'progress', payload: { fail: 'reject' } });
    socket.receive({ id: rejectFrame.id, type: 'ext:response', payload: { nominalSuccess: true } });
    await rejecting.then(
      () => assert(false, 'an asynchronous observer rejection wins over a later nominal final'),
      (error) => assertEqual(error.code, 'ext_event_observer_failed', 'asynchronous observer rejection uses the same typed bridge failure')
    );
    assertEqual(failingObserverCalls, 2, 'sync and async observer failures each execute once and are never replayed');
  }
}

function runAsyncObserverSourceShapeCase() {
  console.log('\n--- Phase 61 async observer source-shape pins ---');
  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ws', 'mcp-bridge-client.js'), 'utf8');
  for (const snippet of [
    'eventTail: Promise.resolve()',
    'observerError: null',
    'pending.eventTail = pending.eventTail',
    'await pending.eventTail',
    'ext_event_observer_failed',
    'addEventObserver(observer)'
  ]) {
    assert(source.includes(snippet), `bridge source includes per-pending observer barrier: ${snippet}`);
  }
  assert(!source.includes('_extEventTail'), 'bridge source has no global event promise tail');
  assert(!/forEach\s*\(\s*async\b/.test(source), 'bridge source has no unawaited async forEach observer path');
  assert(!source.includes('event observers do not settle'), 'bridge source has no catch-and-continue observer failure path');
}

async function runDelegationHeartbeatCases() {
  console.log('\n--- Phase 61 acknowledged delegation heartbeat ---');

  const activeIntervals = (harness, delay) => harness.timers.intervals
    .filter((timer) => timer.delay === delay && !timer.cleared);

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();

    assertEqual(harness.exports.MCP_PING_INTERVAL_MS, 25000, 'ordinary bridge ping remains on its legacy 25-second cadence');
    assertEqual(harness.exports.DELEGATION_HEARTBEAT_INTERVAL_MS, 20000, 'active delegation heartbeat cadence is exactly 20 seconds');
    assertEqual(harness.exports.DELEGATION_HEARTBEAT_MISS_LIMIT, 3, 'active delegation disconnect threshold is exactly three misses');
    assertEqual(activeIntervals(harness, 25000).length, 1, 'no owner starts only the ordinary bridge timer');
    assertEqual(activeIntervals(harness, 20000).length, 0, 'no active delegation starts no acknowledged heartbeat');
    assertEqual(client.retainDelegationHeartbeat(''), false, 'empty heartbeat owner is rejected');
    assertEqual(client.retainDelegationHeartbeat(' owner-a'), false, 'non-canonical heartbeat owner is rejected');

    assertEqual(client.retainDelegationHeartbeat('owner-a'), true, 'first owner retains the acknowledged heartbeat');
    assertEqual(activeIntervals(harness, 25000).length, 0, 'zero-to-one retain replaces the ordinary timer');
    assertEqual(activeIntervals(harness, 20000).length, 1, 'zero-to-one retain starts exactly one 20-second interval');
    assertEqual(client.retainDelegationHeartbeat('owner-a'), false, 'duplicate retain is idempotent');
    assertEqual(client.retainDelegationHeartbeat('owner-b'), true, 'a second distinct owner increments the refcount');
    assertEqual(activeIntervals(harness, 20000).length, 1, 'two owners still share one heartbeat interval');

    const heartbeatTimer = activeIntervals(harness, 20000)[0];
    heartbeatTimer.fn();
    const firstPing = JSON.parse(socket.sent[socket.sent.length - 1]);
    assertDeepEqual(Object.keys(firstPing).sort(), ['nonce', 'ts', 'type'], 'active heartbeat uses the exact additive ping shape');
    assertEqual(firstPing.type, 'mcp:ping', 'active heartbeat emits mcp:ping');
    assert(Number.isSafeInteger(firstPing.ts) && firstPing.ts >= 0, 'active heartbeat timestamp is a safe non-negative integer');
    assert(/^[A-Za-z0-9_-]{16,64}$/.test(firstPing.nonce), 'active heartbeat nonce is bounded and opaque');

    socket.receive({ type: 'mcp:pong', ts: -1, nonce: firstPing.nonce });
    assertEqual(client._delegationHeartbeatNonce, firstPing.nonce, 'invalid pong timestamp cannot acknowledge the outstanding beat');
    socket.receive({ type: 'mcp:pong', ts: Date.now(), nonce: firstPing.nonce, extra: true });
    assertEqual(client._delegationHeartbeatNonce, firstPing.nonce, 'extra pong fields fail closed without acknowledging the beat');
    socket.receive({ type: 'mcp:pong', ts: Date.now(), nonce: 'w'.repeat(16) });
    assertEqual(client._delegationHeartbeatNonce, firstPing.nonce, 'wrong nonce pong cannot acknowledge the outstanding beat');
    heartbeatTimer.fn();
    const secondPing = JSON.parse(socket.sent[socket.sent.length - 1]);
    assertEqual(client.getDelegationConnectionSnapshot().consecutiveMisses, 1, 'an unacknowledged current nonce increments misses once');
    socket.receive({ type: 'mcp:pong', ts: Date.now(), nonce: firstPing.nonce });
    assertEqual(client.getDelegationConnectionSnapshot().consecutiveMisses, 1, 'stale pong cannot reset the miss counter');
    socket.receive({ type: 'mcp:pong', ts: Date.now(), nonce: secondPing.nonce });
    const acknowledged = client.getDelegationConnectionSnapshot();
    assertEqual(acknowledged.consecutiveMisses, 0, 'exact current nonce pong resets misses');
    assertEqual(acknowledged.state, 'connected', 'exact current nonce pong publishes connected');
    assert(Number.isSafeInteger(acknowledged.lastAckAt), 'exact current nonce pong records an acknowledgement timestamp');
    socket.receive({ type: 'mcp:pong', ts: Date.now(), nonce: secondPing.nonce });
    assertEqual(client._delegationHeartbeatNonce, null, 'duplicate pong is ignored after acknowledgement');

    heartbeatTimer.fn();
    const boundaryPing = JSON.parse(socket.sent[socket.sent.length - 1]);
    socket.receive({ type: 'mcp:pong', ts: Date.now(), nonce: boundaryPing.nonce });
    heartbeatTimer.fn();
    assertEqual(client.getDelegationConnectionSnapshot().consecutiveMisses, 0, 'ack at the heartbeat boundary prevents a false miss');

    assertEqual(client.releaseDelegationHeartbeat('owner-a'), true, 'staggered release removes the first owner');
    assertEqual(activeIntervals(harness, 20000).length, 1, 'one remaining owner keeps the shared heartbeat alive');
    assertEqual(client.releaseDelegationHeartbeat('owner-a'), false, 'duplicate release is idempotent');
    assertEqual(client.releaseDelegationHeartbeat('owner-b'), true, 'final owner release reaches zero');
    assertEqual(activeIntervals(harness, 20000).length, 0, 'one-to-zero release clears the acknowledged heartbeat');
    assertEqual(activeIntervals(harness, 25000).length, 1, 'one-to-zero release restores ordinary bridge keepalive');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    const connectionTransitions = [];
    const removeConnectionObserver = client.addDelegationConnectionObserver((snapshot) => {
      connectionTransitions.push(toPlainObject(snapshot));
    });
    client.retainDelegationHeartbeat('three-miss-owner');
    const heartbeatTimer = activeIntervals(harness, 20000)[0];

    heartbeatTimer.fn();
    heartbeatTimer.fn();
    assertDeepEqual(toPlainObject(client.getDelegationConnectionSnapshot()), {
      state: 'connected',
      consecutiveMisses: 1,
      lastAckAt: null
    }, 'one missed acknowledgement remains connected');
    heartbeatTimer.fn();
    assertEqual(client.getDelegationConnectionSnapshot().consecutiveMisses, 2, 'exactly two consecutive misses remain below disconnect threshold');
    assertEqual(client.getDelegationConnectionSnapshot().state, 'connected', 'exactly two consecutive misses remain connected');
    const staleNonce = JSON.parse(socket.sent[socket.sent.length - 1]).nonce;
    heartbeatTimer.fn();
    const currentPing = JSON.parse(socket.sent[socket.sent.length - 1]);
    assertEqual(client.getDelegationConnectionSnapshot().consecutiveMisses, 3, 'third consecutive unacknowledged beat is counted');
    assertEqual(client.getDelegationConnectionSnapshot().state, 'disconnected', 'three consecutive missed acknowledgements classify disconnected');
    assertDeepEqual(connectionTransitions, [{
      state: 'disconnected',
      consecutiveMisses: 3,
      lastAckAt: null
    }], 'third miss publishes one controller-facing delegation disconnect transition');

    socket.receive({ type: 'mcp:pong', ts: Date.now(), nonce: staleNonce });
    assertEqual(client.getDelegationConnectionSnapshot().state, 'disconnected', 'stale acknowledgement cannot revive a disconnected classification');
    socket.receive({ type: 'mcp:pong', ts: Date.now(), nonce: currentPing.nonce });
    assertEqual(client.getDelegationConnectionSnapshot().state, 'connected', 'later exact current acknowledgement may return to connected');
    assertEqual(client.getDelegationConnectionSnapshot().consecutiveMisses, 0, 'later exact current acknowledgement clears misses without replay');
    assertEqual(connectionTransitions.length, 2, 'exact recovery publishes one connected transition');
    assertEqual(connectionTransitions[1].state, 'connected', 'recovery observer receives connected state');
    assertEqual(removeConnectionObserver(), true, 'delegation connection observer is removable');
    assertEqual(removeConnectionObserver(), false, 'delegation connection observer removal is idempotent');
    assert(socket.sent.every((raw) => JSON.parse(raw).type === 'mcp:ping'), 'heartbeat recovery sends no restart or work-replay frame');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const firstSocket = harness.sockets[0];
    firstSocket.open();
    client.retainDelegationHeartbeat('reconnect-owner');
    const firstTimer = activeIntervals(harness, 20000)[0];
    firstTimer.fn();
    firstSocket.close();
    assertEqual(activeIntervals(harness, 20000).length, 0, 'socket close clears the acknowledged heartbeat timer');
    assertEqual(client.getDelegationConnectionSnapshot().state, 'disconnected', 'socket close publishes disconnected heartbeat state');

    const reconnectTimer = harness.timers.timeouts.find((timer) => !timer.cleared && timer.delay >= 2000);
    reconnectTimer.fn();
    await flushMicrotasks();
    const replacement = harness.sockets[1];
    replacement.open();
    assertEqual(activeIntervals(harness, 20000).length, 1, 'reconnect with a retained owner starts one replacement heartbeat timer');
    assertEqual(activeIntervals(harness, 25000).length, 0, 'reconnect with a retained owner does not also start ordinary keepalive');
    assertEqual(replacement.sent.length, 0, 'reconnect does not replay an outstanding beat or delegated work');
  }
}

function latestTimeout(harness) {
  return harness.timers.timeouts[harness.timers.timeouts.length - 1];
}

async function runAuthRefusalBackoffCase() {
  console.log('\n--- daemon authorization refusal backoff ---');

  const harness = buildClientHarness();
  const client = harness.exports.mcpBridgeClient;
  assertEqual(harness.exports.MCP_AUTH_BACKOFF_STEP_LIMIT, 8, 'refusal backoff is bounded to eight escalation steps');

  client.connect();
  await flushMicrotasks();
  const first = harness.sockets[0];
  first.open();
  assertEqual(client.getState().reconnectDelayMs, 2000, 'a successful upgrade still resets the base reconnect delay');
  assertEqual(client.getState().authRefusalStreak, 0, 'a fresh client carries no refusal streak');

  first.closeWith(1008, 'Extension authorization required');
  await flushMicrotasks();
  assertEqual(
    client.getState().lastDisconnectReason,
    'socket_close_1008:Extension authorization required',
    'the refusal code and reason survive into the persisted disconnect reason',
  );
  assertEqual(client.getState().authRefusalStreak, 1, 'one refusal counts once');
  assertEqual(client.getState().reconnectDelayMs, 3000, 'the refusal overrides the reset the successful upgrade just performed');
  assertEqual(latestTimeout(harness).delay, 3000, 'the scheduled reconnect uses the escalated delay');

  const expected = [4500, 6750, 10125, 15188, 22781, 30000, 30000];
  for (let step = 0; step < expected.length; step += 1) {
    latestTimeout(harness).fn();
    await flushMicrotasks();
    const socket = harness.sockets[step + 1];
    assert(!!socket, `refusal cycle ${step + 2} opens one replacement socket`);
    socket.open();
    assertEqual(client.getState().reconnectDelayMs, 2000, `refusal cycle ${step + 2} still sees the upgrade reset the delay`);
    socket.closeWith(1008, 'Extension authorization required');
    await flushMicrotasks();
    assertEqual(client.getState().reconnectDelayMs, expected[step], `refusal ${step + 2} escalates instead of retrying at a flat rate`);
  }
  assertEqual(client.getState().authRefusalStreak, 8, 'the refusal streak stops at its bound');
  assertEqual(client.getState().status, 'reconnecting', 'a refused bridge stays in the ordinary reconnect state machine');
}

async function runCloseEventShapeCase() {
  console.log('\n--- argument-free and coded close events ---');

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    socket.close();
    await flushMicrotasks();
    assertEqual(client.getState().lastDisconnectReason, 'socket_close', 'an argument-free close keeps the legacy reason and never throws');
    assertEqual(client.getState().reconnectDelayMs, 2000, 'an argument-free close cannot escalate the backoff');
    assertEqual(client.getState().authRefusalStreak, 0, 'an argument-free close records no refusal');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    socket.closeWith(1006, '');
    await flushMicrotasks();
    assertEqual(client.getState().lastDisconnectReason, 'socket_close_1006', 'a reason-free coded close records only the code');
    assertEqual(client.getState().reconnectDelayMs, 2000, 'a non-1008 close leaves the backoff to the ordinary schedule');
  }
}

async function runRevokedPairingSelfHealCase() {
  console.log('\n--- revoked pairing credential self-heal ---');

  {
    const harness = buildClientHarness({
      session: { fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() } }
    });
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    await flushMicrotasks();
    const probe = JSON.parse(socket.sent[0]);
    socket.receive({
      id: probe.id,
      type: 'ext:response',
      error: { code: 'ext_unauthorized', message: 'Extension authorization is unavailable', retryable: false }
    });
    await flushMicrotasks();

    assertEqual(client.getState().pairingStatus, 'expired', 'an unauthorized probe still reports expired');
    assertEqual(client._pairingCode, null, 'an unauthorized probe drops the rejected credential from memory');
    assertEqual(
      harness.chrome.storage.session._dump().fsbMcpBridgePairing,
      undefined,
      'an unauthorized probe removes the stored pairing record',
    );

    socket.closeWith(1008, 'Extension authorization revoked');
    await flushMicrotasks();
    assertEqual(
      client.getState().authRefusalStreak,
      0,
      'a revocation arriving after the error frame already dropped the credential is not counted as a refusal',
    );
    assertEqual(client.getState().reconnectDelayMs, 2000, 'the reconnect after a revocation goes out at the base delay');
    latestTimeout(harness).fn();
    await flushMicrotasks();
    const replacement = harness.sockets[1];
    assertEqual(replacement.protocols, undefined, 'the reconnect after a revoke goes out unpaired');
    replacement.open();
    await flushMicrotasks();
    assertEqual(replacement.sent.length, 0, 'an unpaired reconnect sends no auth probe and cannot be revoked again');
    assertEqual(client.getState().pairingStatus, 'unpaired', 'the unpaired reconnect reports honest unpaired status');
  }

  {
    const harness = buildClientHarness({
      session: { fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() } }
    });
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    await flushMicrotasks();
    socket.closeWith(1008, 'Extension authorization revoked');
    await flushMicrotasks();
    assertEqual(client._pairingCode, null, 'a revoked close clears the credential without the error frame');
    assertEqual(
      harness.chrome.storage.session._dump().fsbMcpBridgePairing,
      undefined,
      'a revoked close removes the stored pairing record',
    );
    assertEqual(
      client.getState().reconnectDelayMs,
      2000,
      'clearing the credential makes the next handshake different, so it is not counted as a repeat refusal',
    );
  }

  {
    const harness = buildClientHarness({
      session: { fsbMcpBridgePairing: { pairingCode: VALID_PAIRING_CODE, storedAt: Date.now() } }
    });
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    socket.open();
    await flushMicrotasks();
    socket.closeWith(1008, 'Extension authorization required');
    await flushMicrotasks();
    // Asserted as booleans so a failure message can never echo the credential.
    assertEqual(client._pairingCode === null, false, 'a slot-contention refusal preserves the credential');
    assertEqual(
      harness.chrome.storage.session._dump().fsbMcpBridgePairing === undefined,
      false,
      'a slot-contention refusal preserves the stored pairing record',
    );
    assertEqual(client.getState().reconnectDelayMs, 3000, 'a slot-contention refusal escalates instead');
  }

  {
    const harness = buildClientHarness();
    const client = harness.exports.mcpBridgeClient;
    client.connect();
    await flushMicrotasks();
    const socket = harness.sockets[0];
    assertEqual(socket.protocols, undefined, 'the socket opens without a credential');
    socket.open();
    await flushMicrotasks();
    socket.closeWith(1008, 'Extension authorization revoked');
    await flushMicrotasks();
    assertEqual(
      client.getState().authRefusalStreak,
      1,
      'revoking a socket that presented no credential is an ordinary refusal',
    );
    assertEqual(client.getState().reconnectDelayMs, 3000, 'a repeated unpaired revocation backs off instead of looping at the base delay');
  }
}

async function runOrdinaryKeepaliveLivenessCase() {
  console.log('\n--- ordinary keepalive liveness ---');

  const harness = buildClientHarness();
  const client = harness.exports.mcpBridgeClient;
  assertEqual(harness.exports.MCP_PING_MISS_LIMIT, 3, 'the ordinary keepalive tolerates exactly three unanswered ticks');

  client.connect();
  await flushMicrotasks();
  const socket = harness.sockets[0];
  socket.open();
  const ping = harness.timers.intervals.find((timer) => timer.delay === 25000 && !timer.cleared);
  assert(!!ping, 'an open socket owns exactly one ordinary keepalive interval');

  ping.fn();
  assertDeepEqual(
    Object.keys(JSON.parse(socket.sent[0])).sort(),
    ['ts', 'type'],
    'the ordinary keepalive ping keeps its exact nonce-free shape',
  );
  socket.receive({ type: 'mcp:pong', ts: Date.now() });
  assertEqual(client._unansweredPings, 0, 'the two-key daemon pong is recorded instead of dropped');
  assert(Number.isSafeInteger(client.getState().lastPongAt), 'the two-key daemon pong records a liveness timestamp');

  ping.fn();
  ping.fn();
  ping.fn();
  assertEqual(socket.sent.length, 4, 'three unanswered ticks still send their pings');
  assertEqual(socket.closeCount, 0, 'three unanswered ticks do not yet close the socket');

  ping.fn();
  await flushMicrotasks();
  assertEqual(socket.closeCount, 1, 'the fourth unanswered tick closes the silent socket exactly once');
  assertEqual(socket.sent.length, 4, 'the closing tick sends no further ping');
  assertEqual(client.getState().lastDisconnectReason, 'keepalive_timeout', 'a keepalive close is labelled as such');
  assertEqual(client.getState().status, 'reconnecting', 'a keepalive close runs the ordinary reconnect path');
  assertEqual(client._ws, null, 'a keepalive close releases the socket so connect() can no longer no-op');
  assertEqual(
    harness.timers.intervals.filter((t) => t.delay === 25000 && !t.cleared).length,
    0,
    'the keepalive interval is cleared by the close it caused',
  );
  assertEqual(
    harness.timers.timeouts.filter((t) => !t.cleared && t.delay >= 2000).length,
    1,
    'a keepalive close schedules exactly one reconnect timer',
  );
  const grace = harness.timers.timeouts.find((t) => t.delay === harness.exports.MCP_KEEPALIVE_CLOSE_GRACE_MS);
  assert(!!grace, 'a keepalive close arms a grace timer for a stalled closing handshake');
  grace.fn();
  await flushMicrotasks();
  assertEqual(
    harness.timers.timeouts.filter((t) => !t.cleared && t.delay >= 2000).length,
    1,
    'the grace timer does nothing once the close has already run',
  );
}

async function runStalledKeepaliveCloseCase() {
  console.log('\n--- keepalive close whose handshake never completes ---');

  const harness = buildClientHarness({ deferClose: true });
  const client = harness.exports.mcpBridgeClient;
  assertEqual(harness.exports.MCP_KEEPALIVE_CLOSE_GRACE_MS, 1000, 'a stalled close is abandoned after one second, like a pairing reload');

  client.connect();
  await flushMicrotasks();
  const socket = harness.sockets[0];
  socket.open();
  const ping = harness.timers.intervals.find((timer) => timer.delay === 25000 && !timer.cleared);
  for (let tick = 0; tick < 4; tick += 1) ping.fn();
  await flushMicrotasks();

  assertEqual(socket.closeCount, 1, 'the silent socket is asked to close');
  assertEqual(socket.readyState, 2, 'the peer never finishes the handshake, so the socket sits in CLOSING');
  assertEqual(client._ws, socket, 'nothing has reconnected yet while the close is pending');
  const reconnectTimers = () => harness.timers.timeouts.filter((t) => !t.cleared && t.delay >= 2000).length;
  assertEqual(reconnectTimers(), 0, 'no reconnect is scheduled before the grace expires');

  const grace = harness.timers.timeouts.find((t) => t.delay === 1000 && !t.cleared);
  assert(!!grace, 'the keepalive close armed its grace timer');
  grace.fn();
  await flushMicrotasks();
  assertEqual(client._ws, null, 'the grace timer releases the stalled socket');
  assertEqual(client.getState().status, 'reconnecting', 'the grace timer runs the ordinary reconnect path');
  assertEqual(client.getState().lastDisconnectReason, 'keepalive_timeout', 'the abandoned close keeps its keepalive label');
  assertEqual(reconnectTimers(), 1, 'the grace timer schedules exactly one reconnect');
  assertEqual(
    harness.timers.intervals.filter((t) => t.delay === 25000 && !t.cleared).length,
    0,
    'the keepalive interval stops with the abandoned socket',
  );

  socket.finishClose({ code: 1006, reason: '' });
  await flushMicrotasks();
  assertEqual(reconnectTimers(), 1, 'the late real close does not schedule a second reconnect');
  assertEqual(client.getState().lastDisconnectReason, 'keepalive_timeout', 'the late real close does not relabel the disconnect');

  latestTimeout(harness).fn();
  await flushMicrotasks();
  assertEqual(harness.sockets.length, 2, 'the reconnect opens a fresh socket');
}

async function runReconnectAlarmBackstopCase() {
  console.log('\n--- reconnect alarm backstop ---');

  const harness = buildClientHarness({ throwOnConstruct: true });
  harness.exports.mcpBridgeClient.connect();
  await flushMicrotasks();
  const alarm = harness.chrome.alarms._created().find((entry) => entry.name === 'fsb-mcp-bridge-reconnect');
  assert(!!alarm, 'a failed connect arms the reconnect alarm');
  assertEqual(alarm.delayInMinutes, 0.5, 'the first wake still lands at the alarms floor');
  assertEqual(alarm.periodInMinutes, 1, 'the alarm repeats so one onopen clear cannot end the eviction backstop');
}

// Safari ends an idle extension's worker within a minute of each wake and on
// its own wakes it again only every few minutes. While connected, Safari keeps
// the reconnect alarm armed every 30 s so a wake lands soon after the worker
// is ended. Chrome keeps clearing it, as before.
async function runSafariWakeBeatCase() {
  console.log('\n--- safari keeps a wake beat while connected ---');

  const harness = buildClientHarness({ platform: 'safari' });
  const client = harness.exports.mcpBridgeClient;
  await client._policyHydrating;
  client.connect();
  await flushMicrotasks();
  const socket = harness.sockets[0];
  assert(!!socket, 'safari opens a WebSocket');
  if (socket) socket.open();
  await flushMicrotasks();

  assertEqual(client._connected, true, 'safari is connected');
  const beat = harness.chrome.alarms._created().find((entry) => entry.name === 'fsb-mcp-bridge-reconnect');
  assert(!!beat, 'connecting in safari leaves the reconnect alarm armed');
  assertEqual(beat && beat.delayInMinutes, 0.5, 'the first beat comes 30 s after connecting');
  assertEqual(beat && beat.periodInMinutes, 0.5, 'and it repeats every 30 s');
  assertEqual(harness.chrome.alarms._cleared().includes('fsb-mcp-bridge-reconnect'), false, 'safari does not clear it on connect');

  client.connect();
  await flushMicrotasks();
  assertEqual(harness.sockets.length, 1, 'a beat while connected opens no second socket');

  client.disconnect();
  await flushMicrotasks();
  assert(harness.chrome.alarms._cleared().includes('fsb-mcp-bridge-reconnect'), 'an intentional disconnect stops the beat');

  const chromeHarness = buildClientHarness();
  chromeHarness.exports.mcpBridgeClient.connect();
  await flushMicrotasks();
  chromeHarness.sockets[0].open();
  await flushMicrotasks();
  assert(chromeHarness.chrome.alarms._cleared().includes('fsb-mcp-bridge-reconnect'), 'chrome still clears the reconnect alarm on connect');
  assertEqual(
    chromeHarness.chrome.alarms._created().some((entry) => entry.name === 'fsb-mcp-bridge-reconnect'),
    false,
    'and keeps no beat while connected',
  );
}

// Agents are stamped with the bridge connection only when they register. A
// reconnect, or a worker restart, re-stamps them onto the new connection, so
// that connection's close still stages their release.
async function runConnectionRestampCase() {
  console.log('\n--- reconnect re-stamps registered agents ---');

  const registryPath = require.resolve('../extension/utils/agent-registry.js');
  delete require.cache[registryPath];
  const { AgentRegistry } = require(registryPath);
  const registry = new AgentRegistry();
  const settleRegistry = () => new Promise((resolve) => setTimeout(resolve, 20));
  const openFresh = async (harness) => {
    harness.exports.mcpBridgeClient.connect();
    await flushMicrotasks();
    harness.sockets[harness.sockets.length - 1].open();
    await settleRegistry();
    return harness.exports.mcpBridgeClient._connectionId;
  };
  const stampOf = (agentId) => registry.listAgents().find((row) => row.agentId === agentId).connectionId;

  const harness = buildClientHarness({ globals: { fsbAgentRegistryInstance: registry } });
  const first = await openFresh(harness);
  const agentId = (await registry.registerAgent()).agentId;
  registry.stampConnectionId(agentId, first);

  harness.sockets[harness.sockets.length - 1].finishClose();
  await settleRegistry();
  assert(registry._stagedReleases.has(first), 'the first close stages the agent');

  const second = await openFresh(harness);
  assert(second && second !== first, 'the reconnect mints a new connection id');
  assertEqual(registry._stagedReleases.has(first), false, 'the reconnect cancels the staged release');
  assertEqual(stampOf(agentId), second, 'the reconnect re-stamps the agent onto the new connection');

  harness.sockets[harness.sockets.length - 1].finishClose();
  await settleRegistry();
  const staged = registry._stagedReleases.get(second);
  assert(!!staged && staged.agentIds.includes(agentId), 'the second close stages the agent again');
  await registry.cancelStagedRelease(second);

  // A restarted worker has no record of the previous connection id.
  const restarted = buildClientHarness({ globals: { fsbAgentRegistryInstance: registry } });
  const third = await openFresh(restarted);
  assertEqual(stampOf(agentId), third, 'a restarted worker re-stamps the agent too');
  await registry.releaseAgent(agentId);
}

// One MCP hub can hold several browsers, and a call that names none goes to the
// one used last. Each extension says when a window of its browser last had
// focus, in the state frame it already sends on connect and on every keepalive.
async function runBrowserFocusReportCase() {
  console.log('\n--- browser focus report ---');

  const attachment = {
    extensionId: 'abcdefghijklmnopabcdefghijklmnop',
    extensionVersion: '0.9.95',
    installInstanceId: 'install-1',
    normalWindowCount: 1,
  };
  const stateFrames = (socket) => socket.sent
    .map((raw) => JSON.parse(raw))
    .filter((frame) => frame.type === 'mcp:extension-state');
  const settle = async () => {
    for (let turn = 0; turn < 6; turn++) await flushMicrotasks();
  };

  let focused = false;
  let failing = false;
  const harness = buildClientHarness({
    getMcpAttachmentMetadata: async () => ({ ...attachment }),
    windows: {
      async getLastFocused() {
        if (failing) throw new Error('No window');
        return { id: 1, focused };
      },
    },
  });
  const client = harness.exports.mcpBridgeClient;
  client.connect();
  await flushMicrotasks();
  const socket = harness.sockets[0];
  socket.open();
  await settle();

  const first = stateFrames(socket)[0];
  assert(!!first, 'the state frame is sent when the socket opens');
  assertEqual(first.focusedAt, null, 'a browser that has not had focus reports none');
  assertEqual(first.extensionId, attachment.extensionId, 'the rest of the frame is unchanged');
  assert(Object.prototype.hasOwnProperty.call(first, 'connectedAt'), 'including when it connected');

  focused = true;
  const before = Date.now();
  const ping = harness.timers.intervals.find((timer) => timer.delay === 25000 && !timer.cleared);
  ping.fn();
  await settle();
  const second = stateFrames(socket)[1];
  assert(Number.isSafeInteger(second.focusedAt) && second.focusedAt >= before, 'a focused window is reported on the next keepalive');
  assertEqual(
    harness.chrome.storage.session._dump().mcpBrowserFocusedAt,
    second.focusedAt,
    'and kept in session storage, so a worker restart still knows it',
  );

  focused = false;
  socket.receive({ type: 'mcp:pong', ts: Date.now() });
  ping.fn();
  await settle();
  assertEqual(stateFrames(socket)[2].focusedAt, second.focusedAt, 'losing focus keeps the last time it had it');

  failing = true;
  socket.receive({ type: 'mcp:pong', ts: Date.now() });
  ping.fn();
  await settle();
  assertEqual(stateFrames(socket).length, 4, 'a windows API that fails does not stop the state frame');
  assertEqual(stateFrames(socket)[3].focusedAt, second.focusedAt, 'and the last known time stands');

  const restarted = buildClientHarness({
    session: { mcpBrowserFocusedAt: 123456 },
    getMcpAttachmentMetadata: async () => ({ ...attachment }),
    windows: { async getLastFocused() { return { id: 1, focused: false }; } },
  });
  restarted.exports.mcpBridgeClient.connect();
  await flushMicrotasks();
  restarted.sockets[0].open();
  await settle();
  assertEqual(stateFrames(restarted.sockets[0])[0].focusedAt, 123456, 'a restarted worker reports the focus time it had stored');

  const bare = buildClientHarness({ getMcpAttachmentMetadata: async () => ({ ...attachment }) });
  bare.exports.mcpBridgeClient.connect();
  await flushMicrotasks();
  bare.sockets[0].open();
  await settle();
  assertEqual(stateFrames(bare.sockets[0])[0].focusedAt, null, 'with no windows API the frame is still sent, with no focus time');
}

async function run() {
  await runSafariTransportPolicyCase();
  await runNativePayloadCapCase();
  await runBrowserFirstReconnectCase();
  await runServiceWorkerWakeCase();
  await runInboundAuthorityReadinessCase();
  await runConnectedTransitionCase();
  await runAutomationRuntimeEventShapeCase();
  await runAutomationLifecycleBusCase();
  await runRunTaskVaultSheetRefusalCase();
  await runBackgroundLifecycleBroadcasterSourceCase();
  await runVisualSessionRouteCase();
  await runTriggerMessageRouteCase();
  runIconActivityRouteClassificationCase();
  await runIconClaimsTheAgentsTabCase();
  await runIconRestsWhenTheAgentIsDoneCase();
  await runCapabilityIconLifecycleCase();
  runBackgroundArmingSourceCase();
  await runPairingConstructionCases();
  await runPairingProbeAndReloadCases();
  await runAdapterCompatibilityRequestCases();
  await runExtRequestLifecycleCases();
  await runAsyncExtObserverCases();
  runAsyncObserverSourceShapeCase();
  await runDelegationHeartbeatCases();
  await runAuthRefusalBackoffCase();
  await runCloseEventShapeCase();
  await runRevokedPairingSelfHealCase();
  await runOrdinaryKeepaliveLivenessCase();
  await runStalledKeepaliveCloseCase();
  await runReconnectAlarmBackstopCase();
  await runSafariWakeBeatCase();
  await runBrowserFocusReportCase();
  await runConnectionRestampCase();

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  failed++;
  console.error('  FAIL: Test harness failed:', error);
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(1);
});
