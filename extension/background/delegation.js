// Phase 61 -- one service-worker-owned delegation lifecycle authority.
// Hydration intentionally completes before either the runtime subscriber or
// bridge observer is installed, so persisted history is never replayed as a
// polite live announcement after an MV3 worker wake.
let fsbDelegationBootPromise = null;
let fsbDelegationBridgeObserverInstalled = false;
let fsbDelegationConnectionObserverInstalled = false;
let fsbDelegationConnectionTail = Promise.resolve();
let fsbDelegationConnectionEpoch = 0;
const fsbDelegationActiveIds = new Set();
const fsbDelegationRunContexts = new Map();
const FSB_DELEGATION_GENERATION_PREFIX = 'fsbDelegationGeneration:v1:';
// Mirrors failureCode() in mcp/src/agent-providers/spawn-supervisor.ts. Codes
// outside this roster are dropped rather than shown.
const FSB_DELEGATION_START_REJECTION_DETAILS = new Set([
  'adapter_unavailable',
  'sandbox_unavailable',
  'capability_missing',
  'isolation_unavailable',
  'binary_changed',
  'spawn_failed',
  'activation_failed',
  'agent_protocol_drift',
  'route_lost',
  'daemon_shutdown',
  'tree_unsettled',
  'runtime_cleanup_failed',
  'cancelled'
]);

const FSB_DELEGATION_GENERATION_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const FSB_DELEGATION_PROFILE_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const FSB_DELEGATION_STATUS_TIMEOUT_MS = 5000;
const FSB_DELEGATION_STATUS_ACTIVE_LIMIT = 64;
const FSB_DELEGATION_STATUS_LOSS_LIMIT = 128;
const FSB_DELEGATION_ACCEPTED_IDENTITY_KEYS = Object.freeze([
  'providerId', 'label', 'profileVersion', 'authState', 'billingKind'
]);

function fsbDelegationHasExactKeys(value, expected) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  const sortedExpected = expected.slice().sort();
  return actual.length === sortedExpected.length
    && actual.every((key, index) => key === sortedExpected[index]);
}

function fsbDelegationReadExactOwnDataRecord(value, expected, allowNullPrototype) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && !(allowNullPrototype && prototype === null)) return null;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== expected.length) return null;
    const record = {};
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor
          || descriptor.enumerable !== true
          || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
      record[key] = descriptor.value;
    }
    return ownKeys.every((key) => typeof key === 'string' && expected.includes(key))
      ? record
      : null;
  } catch (_error) {
    return null;
  }
}

function fsbDelegationAcceptedIdentity(value) {
  const canonical = globalThis.FsbDelegationProviders;
  return canonical && typeof canonical.validateAcceptedAgentIdentity === 'function'
    ? canonical.validateAcceptedAgentIdentity(value)
    : null;
}

function fsbDelegationSameAcceptedIdentity(left, right) {
  const acceptedLeft = fsbDelegationAcceptedIdentity(left);
  const acceptedRight = fsbDelegationAcceptedIdentity(right);
  return !!acceptedLeft
    && !!acceptedRight
    && FSB_DELEGATION_ACCEPTED_IDENTITY_KEYS.every(
      (key) => acceptedLeft[key] === acceptedRight[key]
    );
}

function fsbDelegationCreateRunContext(value) {
  const acceptedIdentity = fsbDelegationAcceptedIdentity(value);
  if (!acceptedIdentity
      || !FSB_DELEGATION_PROFILE_VERSION_PATTERN.test(acceptedIdentity.profileVersion)) return null;
  return Object.freeze({
    acceptedIdentity,
    providerId: acceptedIdentity.providerId,
    label: acceptedIdentity.label,
    profileVersion: acceptedIdentity.profileVersion,
    authState: acceptedIdentity.authState,
    billingKind: acceptedIdentity.billingKind
  });
}

function fsbDelegationRunContextFromSnapshot(snapshot) {
  if (!snapshot
      || typeof snapshot !== 'object'
      || !snapshot.provider
      || typeof snapshot.provider !== 'object'
      || !Array.isArray(snapshot.entries)) return null;
  const initEntry = snapshot.entries.find((entry) => (
    entry && entry.init && entry.init.client && typeof entry.init.profileVersion === 'string'
  ));
  if (!initEntry
      || snapshot.provider.id !== initEntry.init.client.id
      || snapshot.provider.label !== initEntry.init.client.label) return null;
  const context = fsbDelegationCreateRunContext(snapshot.acceptedIdentity);
  return context
    && context.providerId === snapshot.provider.id
    && context.label === snapshot.provider.label
    && context.profileVersion === initEntry.init.profileVersion
    ? context
    : null;
}

function fsbDelegationStatusIsCanonical(value) {
  if (!fsbDelegationHasExactKeys(value, ['active', 'generation', 'restartLosses', 'routeLosses'])
      || typeof value.generation !== 'string'
      || !FSB_DELEGATION_GENERATION_PATTERN.test(value.generation)
      || !Array.isArray(value.active)
      || value.active.length > FSB_DELEGATION_STATUS_ACTIVE_LIMIT
      || !Array.isArray(value.restartLosses)
      || value.restartLosses.length > FSB_DELEGATION_STATUS_LOSS_LIMIT
      || !Array.isArray(value.routeLosses)
      || value.routeLosses.length > FSB_DELEGATION_STATUS_LOSS_LIMIT) {
    return false;
  }
  const activeIds = new Set();
  for (const row of value.active) {
    if (!fsbDelegationHasExactKeys(row, ['delegationId', 'state'])
        || typeof row.delegationId !== 'string'
        || !FSB_DELEGATION_GENERATION_PATTERN.test(row.delegationId)
        || (row.state !== 'running' && row.state !== 'held' && row.state !== 'stopping')
        || activeIds.has(row.delegationId)) {
      return false;
    }
    activeIds.add(row.delegationId);
  }
  const dispositionIds = new Set();
  for (const row of value.restartLosses) {
    if (!fsbDelegationHasExactKeys(row, ['code', 'delegationId', 'recoveredAt'])
        || row.code !== 'daemon_restart_lost_run'
        || typeof row.delegationId !== 'string'
        || !FSB_DELEGATION_GENERATION_PATTERN.test(row.delegationId)
        || !Number.isSafeInteger(row.recoveredAt)
        || row.recoveredAt < 0
        || activeIds.has(row.delegationId)
        || dispositionIds.has(row.delegationId)) {
      return false;
    }
    dispositionIds.add(row.delegationId);
  }
  for (const row of value.routeLosses) {
    if (!fsbDelegationHasExactKeys(row, ['code', 'delegationId', 'lostAt'])
        || row.code !== 'route_lost'
        || typeof row.delegationId !== 'string'
        || !FSB_DELEGATION_GENERATION_PATTERN.test(row.delegationId)
        || !Number.isSafeInteger(row.lostAt)
        || row.lostAt < 0
        || activeIds.has(row.delegationId)
        || dispositionIds.has(row.delegationId)) {
      return false;
    }
    dispositionIds.add(row.delegationId);
  }
  return true;
}

function fsbDelegationGenerationKey(delegationId) {
  return FSB_DELEGATION_GENERATION_PREFIX + delegationId;
}

async function fsbLoadDelegationGeneration({ delegationId }) {
  const key = fsbDelegationGenerationKey(delegationId);
  const stored = await chrome.storage.session.get([key]);
  const record = stored && stored[key];
  if (!fsbDelegationHasExactKeys(record, ['delegationId', 'generation', 'v'])
      || record.v !== 1
      || record.delegationId !== delegationId
      || typeof record.generation !== 'string'
      || !FSB_DELEGATION_GENERATION_PATTERN.test(record.generation)) {
    return null;
  }
  return record.generation;
}

async function fsbSaveDelegationGeneration({ delegationId, generation }) {
  if (typeof generation !== 'string'
      || !FSB_DELEGATION_GENERATION_PATTERN.test(generation)) {
    throw new Error('delegation generation is invalid');
  }
  const key = fsbDelegationGenerationKey(delegationId);
  await chrome.storage.session.set({
    [key]: { v: 1, delegationId, generation }
  });
}

async function fsbClearDelegationGeneration({ delegationId }) {
  await chrome.storage.session.remove(fsbDelegationGenerationKey(delegationId));
}

async function fsbWaitForDelegationBridge() {
  armMcpBridge('delegation-reconcile');
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (mcpBridgeClient.isConnected === true) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return mcpBridgeClient.isConnected === true;
}

async function fsbReadDelegationStatus() {
  const status = await mcpBridgeClient.sendExtRequest(
    'delegate.status',
    {},
    { timeout: FSB_DELEGATION_STATUS_TIMEOUT_MS }
  );
  if (!fsbDelegationStatusIsCanonical(status)) {
    throw new Error('delegation status response is invalid');
  }
  return status;
}

async function fsbReconcileDelegationSnapshots(controller, snapshots) {
  if (!Array.isArray(snapshots) || snapshots.length === 0) return true;
  let connection = mcpBridgeClient.getDelegationConnectionSnapshot();
  let status;
  let statusVerified = false;
  if ((connection && connection.state === 'connected')
      || await fsbWaitForDelegationBridge()) {
    try {
      status = await fsbReadDelegationStatus();
      statusVerified = true;
      connection = { state: 'connected' };
    } catch (_error) {
      status = undefined;
      connection = mcpBridgeClient.getDelegationConnectionSnapshot();
    }
  }
  const connectionState = connection && connection.state === 'connected'
    ? 'connected'
    : 'disconnected';
  let allReconciled = true;
  for (const snapshot of snapshots) {
    if (!snapshot || typeof snapshot.delegationId !== 'string') continue;
    try {
      await controller.reconcile({
        delegationId: snapshot.delegationId,
        connection: connectionState,
        status
      });
    } catch (_error) {
      // A corrupt or concurrently-terminal record cannot poison other ids.
      allReconciled = false;
    }
  }
  return statusVerified && allReconciled;
}

async function fsbReadAuthoritativeProviderConfig() {
  const stored = await chrome.storage.local.get([
    'providerKind', 'agentProviderId', 'modelProvider', 'modelName', 'lmstudioBaseUrl'
  ]);
  // Where no coding agent can be the engine (Safari), a stored 'agent' is not followed.
  const agents = globalThis.FsbPlatform?.caps?.delegation !== false;
  return {
    providerKind: agents && typeof stored.providerKind === 'string' ? stored.providerKind : 'api',
    agentProviderId: typeof stored.agentProviderId === 'string' ? stored.agentProviderId : '',
    modelProvider: typeof stored.modelProvider === 'string' ? stored.modelProvider : FsbTrial.PROVIDER,
    modelName: typeof stored.modelName === 'string' ? stored.modelName.trim() : '',
    lmstudioBaseUrl: typeof stored.lmstudioBaseUrl === 'string'
      ? stored.lmstudioBaseUrl
      : 'http://localhost:1234'
  };
}

async function fsbResolveLmStudioModelForStart(providerConfig) {
  if (!providerConfig
      || providerConfig.providerKind !== 'api'
      || providerConfig.modelProvider !== 'lmstudio'
      || providerConfig.modelName) {
    return providerConfig;
  }

  const discovery = globalThis.FSBModelDiscovery;
  if (!discovery || typeof discovery.discoverModels !== 'function') {
    throw new Error('LM Studio model discovery is unavailable. Open Settings and select a loaded chat model.');
  }

  const result = await discovery.discoverModels('lmstudio', '', {
    baseUrl: providerConfig.lmstudioBaseUrl,
    timeoutMs: 5000
  });
  const models = result && result.ok === true && Array.isArray(result.models)
    ? result.models.filter(model => model && model.id)
    : [];

  if (models.length === 1) {
    const modelName = String(models[0].id);
    await chrome.storage.local.set({ modelName: modelName });
    if (typeof automationLogger !== 'undefined') {
      automationLogger.info('LM Studio model auto-migrated', {
        phase: 'startup-preflight',
        provider: 'lmstudio',
        model: modelName,
        modelCount: 1
      });
    }
    return Object.assign({}, providerConfig, { modelName: modelName });
  }

  if (models.length > 1) {
    throw new Error('Multiple LM Studio chat models are loaded. Open Settings and choose the model FSB should use.');
  }

  const detail = result && result.reason === 'empty-response'
    ? 'No compatible chat model is loaded.'
    : ((result && result.message) || 'Could not connect to the LM Studio server.');
  throw new Error('LM Studio is not ready: ' + detail + ' Open Settings after loading a chat model.');
}

async function fsbReadAuthoritativeProviderEvidence(providerId) {
  const canonical = globalThis.FsbDelegationProviders;
  const providers = globalThis.FsbMcpAgentProviders;
  if (!canonical
      || typeof canonical.isShippedId !== 'function'
      || !canonical.isShippedId(providerId)
      || !providers
      || typeof providers.getMergedClients !== 'function') return null;
  const registry = globalThis.fsbAgentRegistryInstance;
  const liveRecords = registry && typeof registry.listAgents === 'function'
    ? await Promise.resolve(registry.listAgents())
    : [];
  const clients = await providers.getMergedClients(liveRecords);
  let rowDescriptor;
  let compatibilityDescriptor;
  let acceptedIdentityDescriptor;
  let authStateDescriptor;
  try {
    rowDescriptor = Object.getOwnPropertyDescriptor(clients, providerId);
    if (!rowDescriptor
        || rowDescriptor.enumerable !== true
        || !Object.prototype.hasOwnProperty.call(rowDescriptor, 'value')) return null;
    compatibilityDescriptor = Object.getOwnPropertyDescriptor(rowDescriptor.value, 'compatibility');
    acceptedIdentityDescriptor = Object.getOwnPropertyDescriptor(
      rowDescriptor.value,
      'acceptedIdentity'
    );
    authStateDescriptor = Object.getOwnPropertyDescriptor(rowDescriptor.value, 'authState');
  } catch (_error) {
    return null;
  }
  const compatibility = compatibilityDescriptor
    && compatibilityDescriptor.enumerable === true
    && Object.prototype.hasOwnProperty.call(compatibilityDescriptor, 'value')
    ? compatibilityDescriptor.value
    : null;
  let acceptedIdentity = acceptedIdentityDescriptor
    && acceptedIdentityDescriptor.enumerable === true
    && Object.prototype.hasOwnProperty.call(acceptedIdentityDescriptor, 'value')
    ? fsbDelegationAcceptedIdentity(acceptedIdentityDescriptor.value)
    : null;
  const projectedAuthState = authStateDescriptor
    && authStateDescriptor.enumerable === true
    && Object.prototype.hasOwnProperty.call(authStateDescriptor, 'value')
    ? authStateDescriptor.value
    : undefined;
  let authState = projectedAuthState === 'oauth'
    || projectedAuthState === 'unauthenticated'
    || projectedAuthState === 'unknown'
    ? projectedAuthState
    : (acceptedIdentity ? acceptedIdentity.authState : 'unknown');
  if (acceptedIdentity && acceptedIdentity.authState !== authState) {
    acceptedIdentity = null;
    authState = 'unknown';
  }
  return Object.freeze({ compatibility, acceptedIdentity, authState });
}

function fsbDelegationBridgeState() {
  if (typeof mcpBridgeClient === 'undefined'
      || !mcpBridgeClient
      || typeof mcpBridgeClient.getState !== 'function') {
    return {
      connected: false,
      status: 'disconnected',
      pairingStatus: 'unknown',
      delegationConnection: { state: 'disconnected' }
    };
  }
  return mcpBridgeClient.getState();
}

async function fsbDelegationPreflightResult() {
  const config = await fsbReadAuthoritativeProviderConfig();
  const evidence = config.providerKind === 'agent'
    ? await fsbReadAuthoritativeProviderEvidence(config.agentProviderId)
    : null;
  const result = globalThis.FsbDelegationPreflight.check({
    providerKind: config.providerKind,
    agentProviderId: config.agentProviderId,
    modelProvider: config.modelProvider,
    bridgeState: fsbDelegationBridgeState(),
    compatibility: evidence && evidence.compatibility,
    acceptedIdentity: evidence && evidence.acceptedIdentity,
    authState: evidence && evidence.authState
  });
  return { config, result };
}

async function fsbRefreshDelegationAuthorityIfNeeded(authority) {
  const refreshableGrokAuthEvidence = authority
    && authority.config
    && authority.config.agentProviderId === FSB_GROK_BUILD_PROVIDER_ID
    && authority.result
    && (authority.result.code === 'auth_unauthenticated'
      || authority.result.code === 'auth_unknown');
  if (!authority
      || !authority.config
      || authority.config.providerKind !== 'agent'
      || !authority.result
      || authority.result.ok !== false
      || (authority.result.code !== 'provider_status_refresh'
        && !refreshableGrokAuthEvidence)) return authority;
  try {
    await fsbRefreshMcpCompatibility();
    return await fsbDelegationPreflightResult();
  } catch (_error) {
    return authority;
  }
}

const FSB_NATIVE_WAKE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const FSB_NATIVE_WAKE_BRIDGE_TIMEOUT_MS = 5000;
const FSB_NATIVE_WAKE_BRIDGE_POLL_MS = 50;
const FSB_MCP_BRIDGE_PAIRING_KEY = 'fsbMcpBridgePairing';
let fsbAgentBridgeReadyAttempt = null;

function fsbNativeWakeBridgeReady() {
  const state = fsbDelegationBridgeState();
  return !!state
    && state.connected === true
    && state.status === 'connected'
    && state.pairingStatus === 'paired'
    && !!state.delegationConnection
    && state.delegationConnection.state === 'connected';
}

function fsbBroadcastNativeWakeChecking(attemptId, intentId) {
  if (!FSB_NATIVE_WAKE_ID_PATTERN.test(attemptId)
      || !FSB_NATIVE_WAKE_ID_PATTERN.test(intentId)) return false;
  try {
    const pending = chrome.runtime.sendMessage({
      type: 'FSB_NATIVE_WAKE_CHECKING',
      attemptId: attemptId,
      intentId: intentId
    });
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    if (globalThis.fsbHeadsUp) globalThis.fsbHeadsUp.onAgentWake(intentId);
    return true;
  } catch (_error) {
    return false;
  }
}

function fsbAgentBridgeFailure(code) {
  return Object.freeze({ ok: false, code: code });
}

function fsbCurrentNativeHostInstallCommand() {
  const helper = globalThis.FsbNativeHostInstallCommand;
  const runtimeId = typeof chrome !== 'undefined'
    && chrome.runtime
    && typeof chrome.runtime.id === 'string'
    ? chrome.runtime.id
    : '';
  if (!helper || typeof helper.buildInstallCommand !== 'function') return null;
  try {
    return helper.buildInstallCommand(runtimeId, globalThis.navigator);
  } catch (_error) {
    return null;
  }
}

function fsbAgentBridgeFailureMessage(code) {
  if (code === 'native_host_missing') {
    const command = fsbCurrentNativeHostInstallCommand();
    return command
      ? `Install the FSB native helper, then try again: ${command}`
      : 'Install the FSB native helper for this browser and extension, then try again.';
  }
  if (code === 'extension_origin_mismatch') {
    return 'The FSB native helper is paired with a different extension. Reset pairing with: npx -y fsb-mcp-server@latest pair --reset. Then try again so FSB can pair this extension automatically.';
  }
  if (code === 'bridge_session_unavailable') {
    return 'The local FSB service did not publish a usable session. Restart it and try again.';
  }
  return 'The local FSB agent service could not be reached. Try again.';
}

const FSB_AGENT_CONNECTION_FAILURE_CODES = Object.freeze({
  binary_not_found: true,
  unsupported_version: true,
  adapter_unavailable: true,
  sandbox_unavailable: true,
  capability_missing: true,
  capability_unverified: true,
  isolation_unavailable: true,
  agent_protocol_drift: true,
  binary_changed: true,
  auth_unauthenticated: true,
  connection_test_timeout: true,
  connection_test_cancelled: true,
  connection_test_malformed: true,
  connection_test_tools_used: true,
  connection_test_failed: true,
  connection_test_cleanup_failed: true
});
const FSB_AGENT_CONNECTION_TEST_REQUEST_TIMEOUT_MS = 120000;
// Both Grok auth reads outrun the bridge's 30s default. provider.auth.status is one
// detection -- six bounded 5s probes -- and provider.auth.logout runs two of them around
// the logout probe, so a slow install can spend a minute answering. Both stay under
// MAX_EXT_REQUEST_TIMEOUT_MS so the transport keeps them verbatim.
const FSB_GROK_AUTH_STATUS_REQUEST_TIMEOUT_MS = 60000;
const FSB_GROK_AUTH_LOGOUT_REQUEST_TIMEOUT_MS = 90000;
const FSB_GROK_BUILD_PROVIDER_ID = 'grok-build';
const FSB_GROK_AUTH_STATES = Object.freeze({
  oauth: true,
  unauthenticated: true,
  unknown: true
});
const FSB_GROK_AUTH_PROGRESS_STATES = Object.freeze({
  opening_browser: true,
  waiting: true,
  authenticated: true,
  failed: true,
  cancelled: true
});
// Mirrors GrokBuildAuthBeginReason in mcp/src/agent-providers/grok-auth.ts. The
// daemon answers begin() with the settled state plus why, because the bridge
// collapses every ext-handler throw into one opaque code and the panel has to
// name the refusal.
const FSB_GROK_AUTH_BEGIN_REASONS = Object.freeze({
  none: true,
  cancelled: true,
  login_failed: true,
  version_unsupported: true,
  sandbox_unavailable: true,
  capability_missing: true,
  isolation_unavailable: true,
  agent_protocol_drift: true,
  binary_changed: true,
  adapter_unavailable: true,
  provider_auth_locked: true,
  session_cleanup_blocked: true
});
const FSB_GROK_LOGIN_HOSTS = Object.freeze({
  'auth.x.ai': true,
  'accounts.x.ai': true,
  'grok.com': true,
  'auth.grok.com': true
});
const FSB_GROK_LOGIN_SENSITIVE_QUERY_KEY =
  /(?:token|secret|password|credential|api[_-]?key|authorization)/i;

function fsbSafeGrokAuthState(value) {
  return typeof value === 'string'
    && Object.prototype.hasOwnProperty.call(FSB_GROK_AUTH_STATES, value)
    ? value
    : null;
}

function fsbSafeGrokLoginUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    if (parsed.hash !== ''
        || Array.from(parsed.searchParams.keys()).some((key) => (
          FSB_GROK_LOGIN_SENSITIVE_QUERY_KEY.test(key)
        ))) return null;
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && Object.prototype.hasOwnProperty.call(
        FSB_GROK_LOGIN_HOSTS,
        parsed.hostname.toLowerCase()
      )
      ? parsed.toString()
      : null;
  } catch (_error) {
    return null;
  }
}

function fsbSafeGrokAuthBeginResponse(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.length !== 2 || keys[0] !== 'reason' || keys[1] !== 'state') return null;
  const state = fsbSafeGrokAuthState(value.state);
  if (!state
      || typeof value.reason !== 'string'
      || !Object.prototype.hasOwnProperty.call(FSB_GROK_AUTH_BEGIN_REASONS, value.reason)) {
    return null;
  }
  return Object.freeze({ state: state, reason: value.reason });
}

function fsbSafeGrokAuthResponse(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  const state = keys.length === 1 && keys[0] === 'state'
    ? fsbSafeGrokAuthState(value.state)
    : null;
  return state ? Object.freeze({ state: state }) : null;
}

// Mirrors grokLogoutResult() in mcp/src/agent-providers/serve-delegation.ts.
// Logout answers with the settled state, or with the locked marker when a Grok
// run or a blocked session cleanup owns the profile. A daemon-side throw cannot
// carry that distinction -- the bridge rewrites every handler error to one
// opaque code -- so the refusal arrives in the payload.
function fsbSafeGrokLogoutResponse(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.length === 1
      && keys[0] === 'state'
      && value.state === 'unauthenticated') {
    return Object.freeze({ state: 'unauthenticated', locked: false });
  }
  if (keys.length === 2
      && keys[0] === 'locked'
      && keys[1] === 'state'
      && value.locked === true
      && value.state === 'unknown') {
    return Object.freeze({ state: 'unknown', locked: true });
  }
  return null;
}

function fsbSafeGrokAuthProgress(eventName, value) {
  if (eventName !== 'provider.auth.progress'
      || !value
      || typeof value !== 'object'
      || Array.isArray(value)) return null;
  const keys = Object.keys(value).sort();
  const hasUrl = keys.length === 3
    && keys[0] === 'providerId'
    && keys[1] === 'state'
    && keys[2] === 'url';
  const noUrl = keys.length === 2
    && keys[0] === 'providerId'
    && keys[1] === 'state';
  if ((!hasUrl && !noUrl)
      || value.providerId !== FSB_GROK_BUILD_PROVIDER_ID
      || typeof value.state !== 'string'
      || !Object.prototype.hasOwnProperty.call(FSB_GROK_AUTH_PROGRESS_STATES, value.state)) {
    return null;
  }
  const url = hasUrl ? fsbSafeGrokLoginUrl(value.url) : null;
  if (hasUrl && (value.state !== 'waiting' || !url)) return null;
  return Object.freeze({
    providerId: FSB_GROK_BUILD_PROVIDER_ID,
    state: value.state,
    ...(url ? { url: url } : {})
  });
}

function fsbBroadcastGrokAuthProgress(progress) {
  try {
    const pending = chrome.runtime.sendMessage({
      type: 'FSB_GROK_BUILD_AUTH_PROGRESS',
      providerId: progress.providerId,
      state: progress.state,
      ...(progress.url ? { url: progress.url } : {})
    });
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (_error) { /* no open extension page is listening */ }
}

function fsbSafeAgentConnectionFailureCode(code) {
  return typeof code === 'string'
    && Object.prototype.hasOwnProperty.call(FSB_AGENT_CONNECTION_FAILURE_CODES, code)
    ? code
    : 'connection_test_failed';
}

function fsbAgentConnectionFailureMessage(code, providerId) {
  const provider = globalThis.FsbDelegationProviders
    && typeof globalThis.FsbDelegationProviders.get === 'function'
    ? globalThis.FsbDelegationProviders.get(providerId)
    : null;
  const label = provider && provider.label ? provider.label : 'The selected agent';
  if (code === 'binary_not_found') return `${label} is not installed or is not on PATH.`;
  if (code === 'unsupported_version') return `${label} must be updated to a supported version.`;
  if (code === 'sandbox_unavailable') return `${label} could not start the required strict sandbox. Resolve the local sandbox environment problem and try again.`;
  if (code === 'capability_missing') return `${label} is missing a capability required by FSB.`;
  if (code === 'capability_unverified') return `${label} capabilities have not been verified. Refresh provider status and check that the native helper is up to date.`;
  if (code === 'isolation_unavailable') return `${label} private configuration could not be verified.`;
  if (code === 'agent_protocol_drift') return `${label} returned an incompatible protocol response.`;
  if (code === 'binary_changed') return `${label} changed while it was being checked. Try again.`;
  if (code === 'adapter_unavailable') {
    return `${label} was found at a supported version, but its isolation or protocol profile could not be verified.`;
  }
  if (code === 'auth_unauthenticated') {
    return providerId === FSB_GROK_BUILD_PROVIDER_ID
      ? 'Connect SuperGrok to the private FSB Grok Build profile, then try again.'
      : `Sign in to ${label} locally, then try again.`;
  }
  if (code === 'connection_test_timeout') return `${label} did not respond within 60 seconds.`;
  if (code === 'connection_test_cancelled') return `${label} connection test was cancelled.`;
  if (code === 'connection_test_malformed') return `${label} returned an invalid response.`;
  if (code === 'connection_test_tools_used') return `${label} attempted to use tools during validation.`;
  if (code === 'connection_test_cleanup_failed') return `${label} validation cleanup did not settle safely.`;
  if (code === 'connection_test_failed') return `${label} could not complete the validation request.`;
  return fsbAgentBridgeFailureMessage(code);
}

async function fsbWaitForAgentBridgeReady() {
  for (let elapsed = 0;
    elapsed < FSB_NATIVE_WAKE_BRIDGE_TIMEOUT_MS;
    elapsed += FSB_NATIVE_WAKE_BRIDGE_POLL_MS) {
    if (fsbNativeWakeBridgeReady()) return true;
    await new Promise((resolve) => setTimeout(resolve, FSB_NATIVE_WAKE_BRIDGE_POLL_MS));
  }
  return fsbNativeWakeBridgeReady();
}

function fsbEnsureAgentBridgeReady(intentId = null) {
  if (fsbNativeWakeBridgeReady()) {
    return Promise.resolve(Object.freeze({ ok: true }));
  }
  if (fsbAgentBridgeReadyAttempt) {
    if (intentId && fsbAgentBridgeReadyAttempt.attemptId) {
      fsbBroadcastNativeWakeChecking(fsbAgentBridgeReadyAttempt.attemptId, intentId);
    }
    return fsbAgentBridgeReadyAttempt.promise;
  }

  const wakeController = globalThis.FsbNativeHostWake;
  if (!wakeController || typeof wakeController.ensureBootstrap !== 'function') {
    return Promise.resolve(fsbAgentBridgeFailure('native_host_missing'));
  }

  let bootstrapPromise;
  try {
    bootstrapPromise = wakeController.ensureBootstrap();
  } catch (_error) {
    return Promise.resolve(fsbAgentBridgeFailure('native_host_unavailable'));
  }
  const attemptId = bootstrapPromise
    && typeof bootstrapPromise.attemptId === 'string'
    && FSB_NATIVE_WAKE_ID_PATTERN.test(bootstrapPromise.attemptId)
    ? bootstrapPromise.attemptId
    : null;
  if (intentId && attemptId) fsbBroadcastNativeWakeChecking(attemptId, intentId);

  const work = (async () => {
    let bootstrapResult;
    let pairingCode = '';
    try {
      bootstrapResult = await bootstrapPromise;
      if (
        !bootstrapResult
        || bootstrapResult.ok !== true
        || typeof bootstrapResult.pairingCode !== 'string'
      ) {
        const nativeMissing = typeof wakeController.getPresence === 'function'
          && wakeController.getPresence() === 'absent';
        const reason = bootstrapResult && typeof bootstrapResult.reason === 'string'
          ? bootstrapResult.reason
          : (nativeMissing ? 'native_host_missing' : 'native_host_unavailable');
        return fsbAgentBridgeFailure(reason);
      }
      pairingCode = bootstrapResult.pairingCode;
      bootstrapResult = null;
      await chrome.storage.session.set({
        [FSB_MCP_BRIDGE_PAIRING_KEY]: {
          pairingCode: pairingCode,
          storedAt: Date.now()
        }
      });
      pairingCode = '';
    } catch (_error) {
      pairingCode = '';
      return fsbAgentBridgeFailure('bridge_bootstrap_failed');
    }

    if (
      typeof mcpBridgeClient === 'undefined'
      || !mcpBridgeClient
      || typeof mcpBridgeClient.reloadPairingAndReconnect !== 'function'
    ) {
      return fsbAgentBridgeFailure('bridge_unavailable');
    }

    for (let readinessAttempt = 0; readinessAttempt < 2; readinessAttempt += 1) {
      try {
        await mcpBridgeClient.reloadPairingAndReconnect();
      } catch (_error) {
        // The bounded readiness check below decides whether one retry is needed.
      }
      armMcpBridge(readinessAttempt === 0 ? 'native-host-bootstrap' : 'native-host-bootstrap-retry');
      if (await fsbWaitForAgentBridgeReady()) {
        try {
          await fsbRefreshMcpCompatibility();
        } catch (_error) {
          // Preflight or the connection-test request returns the bounded provider failure.
        }
        return Object.freeze({ ok: true });
      }
    }
    return fsbAgentBridgeFailure('bridge_not_ready');
  })();

  let tracked;
  tracked = work.finally(() => {
    if (fsbAgentBridgeReadyAttempt && fsbAgentBridgeReadyAttempt.promise === tracked) {
      fsbAgentBridgeReadyAttempt = null;
    }
  });
  fsbAgentBridgeReadyAttempt = Object.freeze({
    attemptId: attemptId,
    promise: tracked
  });
  return tracked;
}

async function fsbEnsureConfiguredAgentBridgeReady() {
  const config = await fsbReadAuthoritativeProviderConfig();
  if (config.providerKind !== 'agent') return Object.freeze({ ok: true });
  return fsbEnsureAgentBridgeReady();
}

async function fsbDelegationTaskDigest(task) {
  if (typeof task !== 'string' || task.trim().length === 0 || task.length > 200000) {
    throw new Error('invalid delegation task');
  }
  if (!globalThis.crypto || !globalThis.crypto.subtle || typeof TextEncoder !== 'function') {
    throw new Error('delegation digest is unavailable');
  }
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(task));
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('');
}

function fsbDelegationFailure(code, snapshot) {
  return { ok: false, code, snapshot: snapshot || null };
}

function fsbDelegationTrustFailure(code) {
  if (code === 'unsupported_provider') return { ok: false, code: 'unsupported_provider' };
  if (typeof code === 'string' && code.indexOf('storage') !== -1) {
    return { ok: false, code: 'trust_storage_failed' };
  }
  return { ok: false, code: 'trust_challenge_invalid' };
}

function fsbDelegationBridgePreflightFailure(originalResult, bridgeReady) {
  if (!originalResult
      || originalResult.ok !== false
      || (originalResult.code !== 'agent_offline'
        && originalResult.code !== 'agent_unpaired')) {
    return originalResult;
  }
  const readinessCode = bridgeReady && typeof bridgeReady.code === 'string'
    ? bridgeReady.code
    : '';
  const code = readinessCode === 'native_host_missing'
    || readinessCode === 'extension_origin_mismatch'
    || readinessCode === 'bridge_session_unavailable'
    ? readinessCode
    : 'agent_offline';
  return {
    ok: false,
    code,
    providerId: originalResult.providerId,
    providerLabel: originalResult.providerLabel
  };
}

async function fsbDelegationPreflightCommand(request) {
  const hasIntentId = !!request
    && typeof request === 'object'
    && Object.prototype.hasOwnProperty.call(request, 'intentId');
  const expectedKeys = hasIntentId ? ['intentId', 'task', 'type'] : ['task', 'type'];
  if (!fsbDelegationHasExactKeys(request, expectedKeys)
      || typeof request.task !== 'string'
      || request.task.trim().length === 0
      || (hasIntentId && (typeof request.intentId !== 'string'
        || !FSB_NATIVE_WAKE_ID_PATTERN.test(request.intentId)))) {
    return { ok: false, code: 'invalid_request' };
  }
  let authority;
  try {
    authority = await fsbDelegationPreflightResult();
  } catch (_error) {
    return { ok: false, code: 'agent_offline', providerId: '', providerLabel: 'Selected provider' };
  }
  const originalResult = authority.result;
  if (originalResult && originalResult.ok === true) return originalResult;
  if (!authority.config || authority.config.providerKind !== 'agent') return originalResult;
  let bridgeReady;
  try {
    bridgeReady = await fsbEnsureAgentBridgeReady(hasIntentId ? request.intentId : null);
  } catch (_error) {
    return fsbDelegationBridgePreflightFailure(originalResult, null);
  }
  if (!bridgeReady || bridgeReady.ok !== true) {
    return fsbDelegationBridgePreflightFailure(originalResult, bridgeReady);
  }
  try {
    authority = await fsbDelegationPreflightResult();
    authority = await fsbRefreshDelegationAuthorityIfNeeded(authority);
    return authority.result;
  } catch (_error) {
    return originalResult;
  }
}

async function fsbDelegationConsentCommand(request) {
  if (!fsbDelegationHasExactKeys(request, ['task', 'type'])
      || typeof request.task !== 'string'
      || request.task.trim().length === 0) {
    return { ok: false, code: 'invalid_request' };
  }
  try {
    const readiness = await fsbEnsureConfiguredAgentBridgeReady();
    if (!readiness || readiness.ok !== true) {
      return { ok: false, code: 'agent_offline', providerId: '', providerLabel: 'Selected provider' };
    }
  } catch (_error) {
    return { ok: false, code: 'agent_offline', providerId: '', providerLabel: 'Selected provider' };
  }
  let authority;
  try {
    authority = await fsbDelegationPreflightResult();
    authority = await fsbRefreshDelegationAuthorityIfNeeded(authority);
  } catch (_error) {
    return { ok: false, code: 'agent_offline', providerId: '', providerLabel: 'Selected provider' };
  }
  if (!authority.result.ok || authority.result.kind !== 'agent') return authority.result;
  const trusted = await globalThis.FsbDelegationConsent.getTrusted(authority.result.providerId);
  if (trusted) {
    return {
      ok: true,
      providerId: authority.result.providerId,
      providerLabel: authority.result.providerLabel,
      trusted: true,
      challengeId: null,
      expiresAt: null
    };
  }
  let taskDigest;
  try {
    taskDigest = await fsbDelegationTaskDigest(request.task);
  } catch (_error) {
    return { ok: false, code: 'invalid_request' };
  }
  const issued = await globalThis.FsbDelegationConsent.issueChallenge({
    acceptedIdentity: authority.result.acceptedIdentity,
    taskDigest
  });
  if (!issued || issued.ok !== true) {
    return { ok: false, code: 'consent_required' };
  }
  return {
    ok: true,
    providerId: authority.result.providerId,
    providerLabel: authority.result.providerLabel,
    trusted: false,
    challengeId: issued.challengeId,
    expiresAt: issued.expiresAt
  };
}

async function fsbDelegationSetTrustCommand(request) {
  if (!fsbDelegationHasExactKeys(request, ['challengeId', 'providerId', 'trusted', 'type'])
      || typeof request.challengeId !== 'string'
      || request.trusted !== true) {
    return { ok: false, code: 'trust_challenge_invalid' };
  }
  const canonical = globalThis.FsbDelegationProviders;
  if (!canonical
      || typeof canonical.isShippedId !== 'function'
      || !canonical.isShippedId(request.providerId)) {
    return { ok: false, code: 'unsupported_provider' };
  }
  let authority;
  try {
    authority = await fsbDelegationPreflightResult();
    authority = await fsbRefreshDelegationAuthorityIfNeeded(authority);
  } catch (_error) {
    return { ok: false, code: 'trust_provider_changed' };
  }
  if (!authority.result.ok
      || authority.result.kind !== 'agent'
      || authority.result.providerId !== request.providerId) {
    return {
      ok: false,
      code: authority.result && authority.result.code === 'unsupported_provider'
        ? 'unsupported_provider'
        : 'trust_provider_changed'
    };
  }
  const result = await globalThis.FsbDelegationConsent.writeTrustFromChallenge({
    challengeId: request.challengeId,
    acceptedIdentity: authority.result.acceptedIdentity,
    trusted: true
  });
  return result && result.ok === true
    ? { ok: true, providerId: request.providerId, trusted: true }
    : fsbDelegationTrustFailure(result && result.code);
}

async function fsbDelegationClearTrustCommand(request) {
  const canonical = globalThis.FsbDelegationProviders;
  if (!fsbDelegationHasExactKeys(request, ['providerId', 'type'])
      || !canonical
      || typeof canonical.isShippedId !== 'function'
      || !canonical.isShippedId(request.providerId)) {
    return { ok: false, code: 'unsupported_provider' };
  }
  const result = await globalThis.FsbDelegationConsent.clearTrusted({
    providerId: request.providerId
  });
  return result && result.ok === true
    ? { ok: true, providerId: request.providerId, trusted: false }
    : fsbDelegationTrustFailure(result && result.code);
}

const FSB_AGENT_PROTOCOL_DRIFT_SEEN_LIMIT = 512;
const fsbAgentProtocolDriftSeenDelegationIds = new Set();
const FSB_AGENT_PROTOCOL_DRIFT_DETAIL_KEYS = Object.freeze([
  'adapterId', 'eventIndex', 'expected', 'issuePaths', 'profileVersion', 'reason'
]);
const FSB_AGENT_PROTOCOL_DRIFT_LEGACY_KEYS = Object.freeze([
  'adapterId', 'expected', 'observed'
]);

function fsbReadExactAgentProtocolDriftRecord(value, expectedKeys) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)
        || Object.getPrototypeOf(value) !== Object.prototype) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== expectedKeys.length) return null;
    const record = Object.create(Object.prototype);
    for (const key of expectedKeys) {
      if (!keys.includes(key)) return null;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor
          || descriptor.enumerable !== true
          || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
      record[key] = descriptor.value;
    }
    return keys.every((key) => typeof key === 'string' && expectedKeys.includes(key))
      ? record
      : null;
  } catch (_error) {
    return null;
  }
}

function fsbReadAgentProtocolDriftDataProperty(value, key) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)
        || Object.getPrototypeOf(value) !== Object.prototype) return null;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor
        || descriptor.enumerable !== true
        || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
    return { value: descriptor.value };
  } catch (_error) {
    return null;
  }
}

function fsbProjectAgentProtocolDriftDetail(finalResult) {
  try {
    const terminalProperty = fsbReadAgentProtocolDriftDataProperty(finalResult, 'terminal');
    const terminal = terminalProperty && terminalProperty.value;
    const codeProperty = fsbReadAgentProtocolDriftDataProperty(terminal, 'code');
    const detailProperty = fsbReadAgentProtocolDriftDataProperty(terminal, 'detail');
    if (!codeProperty
        || codeProperty.value !== 'agent_protocol_drift'
        || !detailProperty) return null;

    const detail = detailProperty.value;
    const current = fsbReadExactAgentProtocolDriftRecord(
      detail,
      FSB_AGENT_PROTOCOL_DRIFT_DETAIL_KEYS
    );
    if (current) return current;

    const legacy = fsbReadExactAgentProtocolDriftRecord(
      detail,
      FSB_AGENT_PROTOCOL_DRIFT_LEGACY_KEYS
    );
    const profileProperty = fsbReadAgentProtocolDriftDataProperty(terminal, 'profileVersion');
    if (!legacy
        || !profileProperty) return null;
    const projected = Object.create(Object.prototype);
    projected.adapterId = legacy.adapterId;
    projected.profileVersion = profileProperty.value;
    projected.reason = legacy.observed;
    projected.expected = legacy.expected;
    projected.eventIndex = 1;
    projected.issuePaths = Array.from([]);
    return projected;
  } catch (_error) {
    return null;
  }
}

function fsbReportAgentProtocolDriftOnce(delegationId, finalResult, runContext) {
  try {
    if (typeof delegationId !== 'string'
        || delegationId.length === 0
        || fsbAgentProtocolDriftSeenDelegationIds.has(delegationId)
        || !runContext
        || typeof runContext !== 'object') {
      return false;
    }

    const diagnostics = globalThis.FsbAgentProtocolDriftDiagnostics;
    const validate = diagnostics && diagnostics.validateAgentProtocolDriftDetail;
    const report = diagnostics && diagnostics.reportAgentProtocolDrift;
    if (typeof validate !== 'function' || typeof report !== 'function') return false;

    const projected = fsbProjectAgentProtocolDriftDetail(finalResult);
    const safeDetail = projected && validate.call(diagnostics, projected);
    if (!safeDetail
        || safeDetail.adapterId !== runContext.providerId
        || safeDetail.profileVersion !== runContext.profileVersion) return false;

    if (fsbAgentProtocolDriftSeenDelegationIds.size >= FSB_AGENT_PROTOCOL_DRIFT_SEEN_LIMIT) {
      const oldest = fsbAgentProtocolDriftSeenDelegationIds.values().next();
      if (!oldest.done) fsbAgentProtocolDriftSeenDelegationIds.delete(oldest.value);
    }
    fsbAgentProtocolDriftSeenDelegationIds.add(delegationId);

    try {
      report.call(diagnostics, safeDetail);
    } catch (_error) {
      // Diagnostics are observational and cannot affect terminal settlement.
    }
    return true;
  } catch (_error) {
    return false;
  }
}

function fsbDelegationTerminalCode(value) {
  if (value === 'ext_request_timeout' || value === 'bridge_topology_changed') {
    return 'route_lost';
  }
  if (value === 'runtime_cleanup_failed') return 'tree_unsettled';
  const allowed = new Set([
    'cancelled', 'route_lost', 'agent_protocol_drift', 'tree_unsettled',
    'sandbox_unavailable', 'capability_missing', 'isolation_unavailable', 'binary_changed',
    'hold_expired', 'daemon_restart_lost_run', 'provider_error', 'agent_failed'
  ]);
  return typeof value === 'string' && allowed.has(value) ? value : 'agent_failed';
}

// The delegated CLI's final answer rides on the normalized result payload. Read
// only that one string, and only for a completed run, so a provider error's prose
// is never forwarded. The descriptor read keeps a getter on the payload inert.
function fsbDelegationAnswerFromFinal(code, finalResult) {
  if (code !== 'completed') return null;
  try {
    const terminal = finalResult && finalResult.terminal;
    if (!terminal || terminal.type !== 'result') return null;
    const payload = terminal.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(payload, 'result');
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
    return typeof descriptor.value === 'string' ? descriptor.value : null;
  } catch (_error) {
    return null;
  }
}

// The supervisor already knows exactly which start gate refused a run and puts
// that code on the diagnostic terminal it settles delegate.start with. Read it
// back through a closed roster so a rejected start can name its own cause
// instead of collapsing every gate into one opaque card. Unknown codes stay out.
function fsbDelegationStartRejectionDetail(finalResult) {
  try {
    if (!finalResult || typeof finalResult !== 'object' || Array.isArray(finalResult)) return null;
    const terminal = fsbDelegationReadExactOwnDataRecord(
      finalResult,
      ['delegationId', 'status', 'terminal'],
      false
    );
    if (!terminal || terminal.status !== 'failed') return null;
    const diagnostic = terminal.terminal;
    if (!diagnostic || typeof diagnostic !== 'object' || Array.isArray(diagnostic)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(diagnostic, 'code');
    if (!descriptor
        || descriptor.enumerable !== true
        || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
    return FSB_DELEGATION_START_REJECTION_DETAILS.has(descriptor.value)
      ? descriptor.value
      : null;
  } catch (_error) {
    return null;
  }
}

function fsbDelegationStartRejected(detail) {
  return typeof detail === 'string' && FSB_DELEGATION_START_REJECTION_DETAILS.has(detail)
    ? { ok: false, code: 'start_rejected', snapshot: null, detail }
    : fsbDelegationFailure('start_rejected', null);
}

function fsbLogDelegationStartRejected(providerId, stage, detail) {
  try {
    if (typeof automationLogger === 'undefined'
        || !automationLogger
        || typeof automationLogger.info !== 'function') return false;
    automationLogger.info('Delegation start rejected', {
      phase: 'delegation-start-rejected',
      providerId: typeof providerId === 'string' ? providerId : null,
      stage,
      terminalCode: typeof detail === 'string' ? detail : null
    });
    return true;
  } catch (_error) {
    return false;
  }
}

function fsbLogDelegationStartPreflight(code) {
  try {
    if (typeof automationLogger === 'undefined'
        || !automationLogger
        || typeof automationLogger.info !== 'function') return false;
    automationLogger.info('Delegation start preflight refused', {
      phase: 'delegation-start-preflight',
      preflightCode: typeof code === 'string' ? code : null
    });
    return true;
  } catch (_error) {
    return false;
  }
}

function fsbLogDelegationTerminalSettlement(delegationId, code, finalResult, runContext) {
  try {
    if (typeof automationLogger === 'undefined'
        || !automationLogger
        || typeof automationLogger.info !== 'function') return false;
    const supervisorStatus = finalResult
      && (finalResult.status === 'succeeded'
        || finalResult.status === 'failed'
        || finalResult.status === 'cancelled')
      ? finalResult.status
      : 'transport_error';
    automationLogger.info('Delegation run settled', {
      phase: 'delegation-terminal',
      delegationId,
      providerId: runContext.providerId,
      profileVersion: runContext.profileVersion,
      supervisorStatus,
      terminalCode: code
    });
    return true;
  } catch (_error) {
    return false;
  }
}

async function fsbSettleDelegationFromFinal(delegationId, finalResult, transportError) {
  const controller = globalThis.fsbDelegationControllerInstance;
  if (!controller) {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
    return;
  }
  let snapshot;
  try { snapshot = controller.getSnapshot(delegationId); } catch (_error) {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
    return;
  }
  if (!snapshot || snapshot.terminal) {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
    return;
  }
  const runContext = fsbDelegationRunContexts.get(delegationId) || null;
  if (!runContext) return;

  let code = transportError && transportError.code
    ? fsbDelegationTerminalCode(transportError.code)
    : null;
  if (!code && finalResult && finalResult.status === 'succeeded') code = 'completed';
  if (!code && finalResult && finalResult.status === 'cancelled') code = 'cancelled';
  // A normalized provider result with is_error=true is distinct from a
  // transport/protocol failure. Persist only this closed classification;
  // never copy the provider's raw result payload into browser state.
  if (!code
      && finalResult
      && finalResult.status === 'failed'
      && finalResult.terminal
      && finalResult.terminal.type === 'result'
      && finalResult.terminal.payload
      && finalResult.terminal.payload.is_error === true) {
    code = 'provider_error';
  }
  if (!code && finalResult && finalResult.terminal && finalResult.terminal.type === 'diagnostic') {
    code = fsbDelegationTerminalCode(finalResult.terminal.code);
  }
  if (!code) code = 'agent_failed';
  const answer = fsbDelegationAnswerFromFinal(code, finalResult);

  try {
    await controller.acceptEvent({
      delegationId,
      event: { type: 'terminal', sessionId: null, payload: {} },
      context: {
        timestamp: Date.now(),
        terminalCode: code,
        treeSettled: !transportError && code !== 'tree_unsettled',
        acceptedIdentity: runContext.acceptedIdentity,
        ...(answer === null ? {} : { answer })
      }
    });
    if (code === 'completed' && globalThis.fsbTaskTokens) {
      const provider = runContext.acceptedIdentity.providerId === 'claude-code' ? 'anthropic' : 'grok';
      const usage = globalThis.fsbTaskTokens.normalize(provider, finalResult?.terminal?.payload?.usage);
      await globalThis.fsbTaskTokens.complete('delegate:'+delegationId, snapshot.entries.some(entry => entry.tool?.status === 'running' && typeof entry.tool.name === 'string' &&
        !/^(?:mcp__)?(?:plugin_fsb_fsb|fsb|user-fsb)__/.test(entry.tool.name)) ? 'mixed' : 'fsb_only', usage);
    }
    fsbLogDelegationTerminalSettlement(delegationId, code, finalResult, runContext);
    if (code === 'agent_protocol_drift') {
      fsbReportAgentProtocolDriftOnce(delegationId, finalResult, runContext);
    }
  } catch (_error) {
    // A streamed result or concurrent Stop may already have settled the exact
    // record. The controller remains the only terminal authority either way.
  } finally {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
  }
}

async function fsbDelegationStartCommand(request) {
  if (!fsbDelegationHasExactKeys(request, ['challengeId', 'task', 'type'])
      || (request.challengeId !== null && typeof request.challengeId !== 'string')
      || typeof request.task !== 'string'
      || request.task.trim().length === 0) {
    return fsbDelegationFailure('invalid_request', null);
  }

  // Taken before any await so a slow preflight or spawn cannot move it. Resolved
  // here rather than sent by the caller: this command never receives `sender`, so a
  // caller-supplied tab id could not be trust-checked.
  let originTabId = null;
  try {
    const originTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const originTab = originTabs && originTabs[0];
    if (originTab && Number.isSafeInteger(originTab.id)) originTabId = originTab.id;
  } catch (_error) {
    originTabId = null;
  }
  // A worker that has just started may not have read the policy when the command came in.
  await globalThis.FsbEnterpriseMode?.ready;
  if (globalThis.FsbPlatform?.held) return globalThis.FsbPlatform.delegationUnavailable();

  try {
    const readiness = await fsbEnsureConfiguredAgentBridgeReady();
    if (!readiness || readiness.ok !== true) {
      return fsbDelegationFailure('preflight_failed', null);
    }
  } catch (_error) {
    return fsbDelegationFailure('preflight_failed', null);
  }

  let authority;
  try {
    authority = await fsbDelegationPreflightResult();
    authority = await fsbRefreshDelegationAuthorityIfNeeded(authority);
  } catch (_error) {
    return fsbDelegationFailure('preflight_failed', null);
  }
  if (!authority.result.ok
      || authority.result.kind !== 'agent') {
    fsbLogDelegationStartPreflight(authority.result.code);
    return fsbDelegationFailure('preflight_failed', null);
  }
  const selectedProvider = globalThis.FsbDelegationProviders.get(
    authority.result.providerId
  );
  if (!selectedProvider) return fsbDelegationFailure('preflight_failed', null);

  let taskDigest;
  try {
    taskDigest = await fsbDelegationTaskDigest(request.task);
  } catch (_error) {
    return fsbDelegationFailure('invalid_request', null);
  }
  const trusted = await globalThis.FsbDelegationConsent.getTrusted(selectedProvider.id);
  let challengeId = request.challengeId;
  if (trusted) {
    if (challengeId !== null) return fsbDelegationFailure('consent_invalid', null);
    const issued = await globalThis.FsbDelegationConsent.issueChallenge({
      acceptedIdentity: authority.result.acceptedIdentity,
      taskDigest
    });
    if (!issued || issued.ok !== true) return fsbDelegationFailure('consent_required', null);
    challengeId = issued.challengeId;
  } else if (typeof challengeId !== 'string' || challengeId.length === 0) {
    return fsbDelegationFailure('consent_required', null);
  }

  let currentAuthority;
  try {
    currentAuthority = await fsbDelegationPreflightResult();
    currentAuthority = await fsbRefreshDelegationAuthorityIfNeeded(currentAuthority);
  } catch (_error) {
    return fsbDelegationFailure('provider_changed', null);
  }
  if (!currentAuthority.result.ok
      || currentAuthority.result.kind !== 'agent'
      || currentAuthority.result.providerId !== authority.result.providerId) {
    return fsbDelegationFailure('provider_changed', null);
  }

  const consumed = await globalThis.FsbDelegationConsent.consumeChallenge({
    challengeId,
    acceptedIdentity: currentAuthority.result.acceptedIdentity,
    taskDigest
  });
  if (!consumed || consumed.ok !== true) {
    return fsbDelegationFailure(
      consumed && consumed.code === 'challenge_not_found' ? 'consent_required' : 'consent_invalid',
      null
    );
  }
  const consumedIdentity = fsbDelegationAcceptedIdentity(consumed.acceptedIdentity);
  if (!consumedIdentity
      || !fsbDelegationSameAcceptedIdentity(
        consumedIdentity,
        currentAuthority.result.acceptedIdentity
      )) {
    return fsbDelegationFailure('provider_changed', null);
  }

  let controller = null;
  let resolveAccepted;
  let rejectAccepted;
  const acceptedPromise = new Promise((resolve, reject) => {
    resolveAccepted = resolve;
    rejectAccepted = reject;
  });
  let finalPromise;
  try {
    finalPromise = mcpBridgeClient.sendExtRequest(
      'delegate.start',
      { acceptedIdentity: consumedIdentity, task: request.task },
      {
        async onEvent(eventName, payload) {
          if (eventName !== 'delegation.started') return;
          const started = fsbDelegationReadExactOwnDataRecord(
            payload,
            ['acceptedIdentity', 'delegationId'],
            false
          );
          const echoedIdentity = started
            ? fsbDelegationAcceptedIdentity(started.acceptedIdentity)
            : null;
          if (!started
              || !echoedIdentity
              || !fsbDelegationSameAcceptedIdentity(echoedIdentity, consumedIdentity)
              || typeof started.delegationId !== 'string'
              || !FSB_DELEGATION_GENERATION_PATTERN.test(started.delegationId)) {
            const error = new Error('missing server delegation id');
            rejectAccepted(error);
            throw error;
          }
          const runContext = fsbDelegationCreateRunContext(echoedIdentity);
          if (!runContext || fsbDelegationRunContexts.has(started.delegationId)) {
            const error = new Error('delegation run context is invalid');
            rejectAccepted(error);
            throw error;
          }
          try {
            controller = (await bootstrapDelegationController()).controller;
            const startedRun = await controller.start({
              delegationId: started.delegationId,
              acceptedIdentity: echoedIdentity,
              connection: 'connected'
            });
            if (!startedRun || startedRun.ok !== true) {
              throw new Error('delegation controller rejected start');
            }
            await globalThis.fsbTaskTokens?.openDelegation(started.delegationId,
              echoedIdentity.providerId === 'claude-code' ? 'Claude' : 'Grok');
            fsbDelegationRunContexts.set(started.delegationId, runContext);
            if (originTabId !== null && globalThis.FsbDelegationTabSeed) {
              globalThis.FsbDelegationTabSeed.reserve({
                delegationId: started.delegationId,
                tabId: originTabId
              });
            }
          } catch (error) {
            fsbDelegationRunContexts.delete(started.delegationId);
            if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(started.delegationId);
            rejectAccepted(error);
            throw error;
          }
          resolveAccepted(started.delegationId);
        }
      }
    );
  } catch (error) {
    fsbLogDelegationStartRejected(authority.result.providerId, 'transport', null);
    return fsbDelegationFailure('start_rejected', null);
  }

  let settledBeforeAcceptance = null;
  const rejectedBeforeAcceptance = finalPromise.then(
    (result) => {
      settledBeforeAcceptance = result;
      throw new Error('delegate.start completed without acceptance');
    },
    (error) => { throw error; }
  );
  let delegationId;
  try {
    delegationId = await Promise.race([acceptedPromise, rejectedBeforeAcceptance]);
  } catch (_error) {
    const detail = fsbDelegationStartRejectionDetail(settledBeforeAcceptance);
    fsbLogDelegationStartRejected(authority.result.providerId, 'supervisor', detail);
    return fsbDelegationStartRejected(detail);
  }

  finalPromise.then(
    (result) => fsbSettleDelegationFromFinal(delegationId, result, null),
    (error) => fsbSettleDelegationFromFinal(delegationId, null, error)
  ).catch(() => {});
  if (!controller) {
    fsbLogDelegationStartRejected(authority.result.providerId, 'controller', null);
    return fsbDelegationFailure('start_rejected', null);
  }
  const acceptedSnapshot = controller.getSnapshot(delegationId);
  if (acceptedSnapshot) {
    await fsbReconcileDelegationSnapshots(controller, [acceptedSnapshot]);
  }
  const snapshot = controller.getSnapshot(delegationId);
  if (!snapshot) {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
    fsbLogDelegationStartRejected(authority.result.providerId, 'snapshot', null);
    return fsbDelegationFailure('start_rejected', null);
  }
  if (globalThis.FsbPlatform?.held) {   // Enterprise mode came on while it started
    await fsbStopHeldDelegations();
    return globalThis.FsbPlatform.delegationUnavailable();
  }
  return { ok: true, snapshot };
}

// Enterprise mode has turned the autopilot off, and the coding agents that run
// it stop with it. A stop that cannot reach the agent now is sent again when the
// bridge is back (fsbObserveDelegationConnection); Stop on the page works too.
async function fsbStopHeldDelegations() {
  await bootstrapDelegationController();
  for (const delegationId of Array.from(fsbDelegationActiveIds)) {
    const reply = await fsbDelegationLifecycleCommand({ type: 'FSB_DELEGATION_STOP', delegationId }, 'stop').catch(() => null);
    if (!reply || reply.ok !== true) {
      automationLogger.warn('Enterprise mode could not stop a coding agent yet', { delegationId, code: reply?.code || 'unknown' });
    }
  }
}

function fsbDelegationMapLifecycleFailure(operation, result) {
  const code = result && result.code;
  if (code === 'invalid_transition' || code === 'already_terminal') return 'invalid_state';
  if (code === 'unknown_delegation' || code === 'invalid_delegation_id') return 'delegation_mismatch';
  if (code === 'delegation_binding_rejected' || code === 'active_tab_not_owned') return 'mapping_unavailable';
  if (operation === 'take') {
    return code && code.indexOf('lease') !== -1 ? 'hold_lease_failed' : 'hold_failed';
  }
  if (operation === 'resume') {
    return code === 'resume_ownership_lost' || code === 'hold_expired'
      ? 'resume_ownership_lost'
      : 'resume_failed';
  }
  return code && code.indexOf('persistence') !== -1 ? 'persistence_failed' : 'stop_failed';
}

async function fsbDelegationLifecycleCommand(request, operation) {
  if (!fsbDelegationHasExactKeys(request, ['delegationId', 'type'])
      || typeof request.delegationId !== 'string'
      || request.delegationId.length === 0) {
    return fsbDelegationFailure('invalid_request', null);
  }
  let controller;
  try { controller = (await bootstrapDelegationController()).controller; } catch (_error) {
    return fsbDelegationFailure(operation === 'stop' ? 'stop_failed' : operation === 'resume' ? 'resume_failed' : 'hold_failed', null);
  }
  const before = controller.getSnapshot(request.delegationId);
  if (!before) return fsbDelegationFailure('delegation_mismatch', null);
  let result;
  try {
    if (operation === 'take') result = await controller.takeControl({ delegationId: request.delegationId });
    else if (operation === 'resume') result = await controller.resume({ delegationId: request.delegationId });
    else result = await controller.stop({ delegationId: request.delegationId });
  } catch (error) {
    return fsbDelegationFailure(
      fsbDelegationMapLifecycleFailure(operation, { code: error && error.code }),
      controller.getSnapshot(request.delegationId) || before
    );
  }
  try {
    await controller.refreshActiveTab({ delegationId: request.delegationId });
  } catch (_error) {
    // Active-tab eligibility is presentation authority, not lifecycle
    // settlement. A failed refresh hides contextual controls by leaving the
    // canonical snapshot fail-closed; it never changes the operation result.
  }
  const refreshed = controller.getSnapshot(request.delegationId);
  if (!result || result.ok !== true) {
    return fsbDelegationFailure(
      fsbDelegationMapLifecycleFailure(operation, result),
      refreshed || (result && result.snapshot) || before
    );
  }
  return { ok: true, snapshot: refreshed || result.snapshot };
}

async function fsbDelegationSnapshotCommand(request) {
  if (!fsbDelegationHasExactKeys(request, ['delegationId', 'type'])
      || (request.delegationId !== null && typeof request.delegationId !== 'string')) {
    return fsbDelegationFailure('invalid_request', null);
  }
  let boot;
  try { boot = await bootstrapDelegationController(); } catch (_error) {
    return fsbDelegationFailure('persistence_failed', null);
  }
  if (request.delegationId === null) return { ok: true, snapshot: null };
  const before = boot.controller.getSnapshot(request.delegationId);
  if (before) await fsbReconcileDelegationSnapshots(boot.controller, [before]);
  if (before) {
    try {
      await boot.controller.refreshActiveTab({ delegationId: request.delegationId });
    } catch (_error) {
      // The controller owns the fail-closed activeTab field. Snapshot reads
      // remain available even if the browser cannot resolve an active tab.
    }
  }
  const snapshot = boot.controller.getSnapshot(request.delegationId);
  return snapshot
    ? { ok: true, snapshot }
    : fsbDelegationFailure('delegation_mismatch', null);
}

function fsbHandleDelegationCommand(request) {
  const platform = globalThis.FsbPlatform;
  // While Enterprise mode holds the autopilot, a run that is still going can be stopped.
  const ends = platform?.held === true && platform.built.delegation
    && ['FSB_DELEGATION_STOP', 'FSB_DELEGATION_SNAPSHOT'].includes(request?.type);
  // Every typed task asks PREFLIGHT which engine runs it. Where no coding agent can
  // (Safari), it answers with the API provider, so only the rest is refused there.
  const asksEngine = request?.type === 'FSB_DELEGATION_PREFLIGHT' && platform?.caps?.builtInAI === true;
  if (platform?.caps?.delegation === false && !ends && !asksEngine &&
      typeof request?.type === 'string' && request.type.startsWith('FSB_DELEGATION_')) {
    return Promise.resolve(globalThis.FsbPlatform.delegationUnavailable());
  }
  switch (request && request.type) {
    case 'FSB_DELEGATION_PREFLIGHT': return fsbDelegationPreflightCommand(request);
    case 'FSB_DELEGATION_CONSENT': return fsbDelegationConsentCommand(request);
    case 'FSB_DELEGATION_SET_TRUST': return fsbDelegationSetTrustCommand(request);
    case 'FSB_DELEGATION_CLEAR_TRUST': return fsbDelegationClearTrustCommand(request);
    case 'FSB_DELEGATION_START': return fsbDelegationStartCommand(request);
    case 'FSB_DELEGATION_TAKE_CONTROL': return fsbDelegationLifecycleCommand(request, 'take');
    case 'FSB_DELEGATION_RESUME': return fsbDelegationLifecycleCommand(request, 'resume');
    case 'FSB_DELEGATION_STOP': return fsbDelegationLifecycleCommand(request, 'stop');
    case 'FSB_DELEGATION_SNAPSHOT': return fsbDelegationSnapshotCommand(request);
    default: return null;
  }
}

function fsbDelegationEventContext(delegationId, event) {
  const runContext = fsbDelegationRunContexts.get(delegationId) || null;
  if (!runContext) return null;
  return {
    timestamp: Date.now(),
    acceptedIdentity: runContext.acceptedIdentity
  };
}

async function fsbObserveDelegationBridgeEvent(bridgeEvent) {
  const bridgeRecord = fsbDelegationReadExactOwnDataRecord(
    bridgeEvent,
    ['event', 'id', 'method', 'payload'],
    false
  );
  if (!bridgeRecord || bridgeRecord.method !== 'delegate.start') {
    return;
  }

  if (bridgeRecord.event === 'delegation.started') {
    const payload = fsbDelegationReadExactOwnDataRecord(
      bridgeRecord.payload,
      ['acceptedIdentity', 'delegationId'],
      false
    );
    const acceptedIdentity = payload
      ? fsbDelegationAcceptedIdentity(payload.acceptedIdentity)
      : null;
    if (!payload
        || !acceptedIdentity
        || typeof payload.delegationId !== 'string'
        || !FSB_DELEGATION_GENERATION_PATTERN.test(payload.delegationId)) {
      throw new Error('delegation.started payload is invalid');
    }
    // Request-bound onEvent acceptance compares this identity with consumed
    // consent before it boots or persists controller state.
    return;
  }

  if (bridgeRecord.event !== 'delegation.event') return;
  const controller = globalThis.fsbDelegationControllerInstance;
  if (!controller) throw new Error('delegation controller is unavailable');
  const payload = bridgeRecord.payload;
  if (!fsbDelegationHasExactKeys(payload, ['delegationId', 'event'])
      || typeof payload.delegationId !== 'string'
      || !fsbDelegationHasExactKeys(payload.event, ['payload', 'sessionId', 'type'])) {
    throw new Error('delegation.event payload is invalid');
  }
  const context = fsbDelegationEventContext(payload.delegationId, payload.event);
  if (!context) throw new Error('delegation run context is unavailable');
  try {
    await controller.acceptEvent({
      delegationId: payload.delegationId,
      event: payload.event,
      context
    });
  } finally {
    if (payload.event.type === 'terminal') {
      fsbDelegationRunContexts.delete(payload.delegationId);
      if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(payload.delegationId);
    }
  }
}

function fsbObserveDelegationConnection(connection) {
  if (!connection || (connection.state !== 'connected' && connection.state !== 'disconnected')) {
    return Promise.resolve();
  }
  const connectionEpoch = ++fsbDelegationConnectionEpoch;
  if (fsbDelegationActiveIds.size > 0) {
    mcpBridgeClient.setDelegationAuthorityReady(false);
  } else if (connection.state === 'connected') {
    mcpBridgeClient.setDelegationAuthorityReady(true);
  }
  fsbDelegationConnectionTail = fsbDelegationConnectionTail.catch(() => {}).then(async () => {
    const controller = globalThis.fsbDelegationControllerInstance;
    if (!controller) return;
    const snapshots = [];
    for (const delegationId of Array.from(fsbDelegationActiveIds)) {
      let snapshot = null;
      try { snapshot = controller.getSnapshot(delegationId); } catch (_error) { /* stale id */ }
      if (!snapshot || snapshot.terminal) {
        fsbDelegationActiveIds.delete(delegationId);
      } else {
        snapshots.push(snapshot);
      }
    }
    if (snapshots.length === 0) {
      if (connectionEpoch === fsbDelegationConnectionEpoch) {
        mcpBridgeClient.setDelegationAuthorityReady(true);
      }
      return;
    }
    if (connection.state === 'connected') {
      const reconciled = await fsbReconcileDelegationSnapshots(controller, snapshots);
      if (globalThis.FsbPlatform?.held) fsbStopHeldDelegations().catch(() => {});
      const latestConnection = mcpBridgeClient.getDelegationConnectionSnapshot();
      if (connectionEpoch === fsbDelegationConnectionEpoch) {
        const ready = reconciled === true
          && latestConnection
          && latestConnection.state === 'connected';
        mcpBridgeClient.setDelegationAuthorityReady(ready);
      }
      return;
    }
    for (const snapshot of snapshots) {
      try {
        await controller.reconcile({
          delegationId: snapshot.delegationId,
          connection: 'disconnected'
        });
      } catch (_error) { /* one stale record cannot block the remaining fanout */ }
    }
    if (connectionEpoch === fsbDelegationConnectionEpoch
        && fsbDelegationActiveIds.size === 0) {
      mcpBridgeClient.setDelegationAuthorityReady(true);
    }
  });
  return fsbDelegationConnectionTail;
}

async function bootstrapDelegationController() {
  if (fsbDelegationBootPromise) return fsbDelegationBootPromise;
  fsbDelegationBootPromise = (async () => {
    await bootstrapAgentRegistry();
    const registry = globalThis.fsbAgentRegistryInstance;
    if (!globalThis.FsbDelegationController
        || !globalThis.FsbDelegationEventStore
        || typeof mcpBridgeClient === 'undefined'
        || !mcpBridgeClient
        || typeof mcpBridgeClient.setInboundAuthorityReady !== 'function'
        || typeof mcpBridgeClient.isInboundAuthorityReady !== 'function'
        || typeof mcpBridgeClient.setDelegationAuthorityReady !== 'function'
        || typeof mcpBridgeClient.isDelegationAuthorityReady !== 'function') {
      throw new Error('delegation dependencies are unavailable');
    }
    if (!registry
        || typeof registry.getAgentForDelegation !== 'function'
        || typeof registry.listDelegationMappings !== 'function'
        || typeof registry.getDelegationReleaseReceipt !== 'function'
        || typeof registry.quarantineAuthority !== 'function') {
      const error = new Error('delegation registry authority is unavailable');
      error.code = 'delegation_binding_rejected';
      throw error;
    }
    // What the build has: a run that was going when Enterprise mode came on is
    // stopped through this controller, and the next one needs it once it is off.
    if (globalThis.FsbPlatform?.built?.delegation === false) {
      // Direct clients use the hydrated registry. Delegated identities from
      // older installs stay blocked, including after a worker restart.
      mcpBridgeClient.setDelegationAuthorityReady(false);
      mcpBridgeClient.setInboundAuthorityReady(true);
      return { controller: null };
    }
    mcpBridgeClient.setInboundAuthorityReady(false);
    mcpBridgeClient.setDelegationAuthorityReady(false);
    if (!globalThis.fsbDelegationControllerInstance) {
      globalThis.fsbDelegationControllerInstance = globalThis.FsbDelegationController.create({
        eventStore: globalThis.FsbDelegationEventStore,
        registry,
        cancel: ({ delegationId }) => mcpBridgeClient.sendExtRequest('delegate.cancel', { delegationId }),
        hold: ({ delegationId }) => mcpBridgeClient.sendExtRequest('delegate.hold', { delegationId }),
        resume: ({ delegationId }) => mcpBridgeClient.sendExtRequest('delegate.resume', { delegationId }),
        status: fsbReadDelegationStatus,
        loadGeneration: fsbLoadDelegationGeneration,
        saveGeneration: fsbSaveDelegationGeneration,
        clearGeneration: fsbClearDelegationGeneration,
        retainHeartbeat: (delegationId) => mcpBridgeClient.retainDelegationHeartbeat(delegationId),
        releaseHeartbeat: (delegationId) => mcpBridgeClient.releaseDelegationHeartbeat(delegationId),
        releaseVisualSessions: ({ delegationId, agentId }) => {
          if (typeof MCPVisualSessionLifecycleUtils === 'undefined'
              || typeof MCPVisualSessionLifecycleUtils.clearVisualSessionsForAgent !== 'function') {
            return false;
          }
          Promise.resolve(
            MCPVisualSessionLifecycleUtils.clearVisualSessionsForAgent(agentId, { reason: 'delegation_terminal' })
          ).then((result) => {
            if (typeof automationLogger === 'undefined' || !automationLogger) return;
            automationLogger.info('Delegation visual overlay cleared', {
              phase: 'delegation-visual-clear',
              delegationId,
              agentId,
              cleared: result && Number.isFinite(result.cleared) ? result.cleared : 0
            });
          }).catch(() => {});
          return true;
        },
        getConnectionSnapshot: () => mcpBridgeClient.getDelegationConnectionSnapshot(),
        getActiveTab: async () => {
          const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
          const active = Array.isArray(tabs) && tabs.length === 1 ? tabs[0] : null;
          return active && Number.isSafeInteger(active.id) ? { tabId: active.id } : null;
        },
        getLiveTabIds: async ({ tabIds }) => {
          if (!Array.isArray(tabIds)) return [];
          const identities = await Promise.all(tabIds.map(async (tabId) => {
            if (!Number.isSafeInteger(tabId)) return null;
            try {
              const tab = await chrome.tabs.get(tabId);
              return tab && tab.id === tabId ? tabId : null;
            } catch (_error) {
              return null;
            }
          }));
          return identities.filter(Number.isSafeInteger);
        }
      });
    }
    const controller = globalThis.fsbDelegationControllerInstance;
    const hydratedSnapshots = await controller.hydrate();
    hydratedSnapshots.forEach((snapshot) => {
      fsbDelegationActiveIds.add(snapshot.delegationId);
      const runContext = fsbDelegationRunContextFromSnapshot(snapshot);
      if (runContext) fsbDelegationRunContexts.set(snapshot.delegationId, runContext);
    });
    controller.subscribe((runtimeEvent) => {
      if (runtimeEvent.view.terminal) {
        fsbDelegationActiveIds.delete(runtimeEvent.view.delegationId);
        fsbDelegationRunContexts.delete(runtimeEvent.view.delegationId);
        if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(runtimeEvent.view.delegationId);
      } else {
        fsbDelegationActiveIds.add(runtimeEvent.view.delegationId);
      }
      if (globalThis.fsbHeadsUp) globalThis.fsbHeadsUp.onDelegation(runtimeEvent.view);
    });
    if (!fsbDelegationBridgeObserverInstalled) {
      mcpBridgeClient.addEventObserver(fsbObserveDelegationBridgeEvent);
      fsbDelegationBridgeObserverInstalled = true;
    }
    if (!fsbDelegationConnectionObserverInstalled) {
      mcpBridgeClient.addDelegationConnectionObserver(fsbObserveDelegationConnection);
      fsbDelegationConnectionObserverInstalled = true;
    }
    mcpBridgeClient.setInboundAuthorityReady(true);
    const reconciliationEpoch = fsbDelegationConnectionEpoch;
    const statusReconciled = await fsbReconcileDelegationSnapshots(controller, hydratedSnapshots);
    const latestConnection = mcpBridgeClient.getDelegationConnectionSnapshot();
    const authorityReady = fsbDelegationActiveIds.size === 0
      || (statusReconciled === true
        && reconciliationEpoch === fsbDelegationConnectionEpoch
        && latestConnection
        && latestConnection.state === 'connected');
    if (authorityReady) {
      mcpBridgeClient.setDelegationAuthorityReady(true);
      armMcpBridge('delegation-authority-ready');
    }
    return {
      controller,
      hydratedSnapshots: hydratedSnapshots.map((snapshot) => (
        controller.getSnapshot(snapshot.delegationId)
      )).filter(Boolean)
    };
  })().catch((error) => {
    if (typeof mcpBridgeClient !== 'undefined'
        && mcpBridgeClient
        && typeof mcpBridgeClient.setInboundAuthorityReady === 'function') {
      mcpBridgeClient.setInboundAuthorityReady(false);
      if (typeof mcpBridgeClient.setDelegationAuthorityReady === 'function') {
        mcpBridgeClient.setDelegationAuthorityReady(false);
      }
    }
    if (globalThis.fsbAgentRegistryInstance
        && typeof globalThis.fsbAgentRegistryInstance.quarantineAuthority === 'function') {
      globalThis.fsbAgentRegistryInstance.quarantineAuthority();
    }
    fsbDelegationRunContexts.clear();
    fsbDelegationBootPromise = null;
    throw error;
  });
  return fsbDelegationBootPromise;
}

function fsbOnGetGrokBuildAuthStatus(request, sender, sendResponse) {
  if (!fsbDelegationHasExactKeys(request, ['action'])) {
    sendResponse({ success: false, errorCode: 'invalid_request' });
    return false;
  }
  (async () => {
    const readiness = await fsbEnsureAgentBridgeReady();
    if (!readiness || readiness.ok !== true) {
      sendResponse({
        success: false,
        errorCode: readiness && typeof readiness.code === 'string'
          ? readiness.code
          : 'bridge_not_ready'
      });
      return;
    }
    try {
      const value = await mcpBridgeClient.sendExtRequest(
        'provider.auth.status',
        { providerId: FSB_GROK_BUILD_PROVIDER_ID },
        { timeout: FSB_GROK_AUTH_STATUS_REQUEST_TIMEOUT_MS }
      );
      const result = fsbSafeGrokAuthResponse(value);
      if (!result) throw new Error('provider_auth_malformed');
      if (result.state === 'oauth') {
        try { await fsbRefreshMcpCompatibility(); }
        catch (_error) { /* delegation preflight retries stale Grok auth evidence */ }
      }
      sendResponse({ success: true, state: result.state });
    } catch (error) {
      sendResponse({
        success: false,
        errorCode: error && error.code === 'ext_request_timeout'
          ? 'provider_auth_timeout'
          : 'provider_auth_failed'
      });
    }
  })();
  return true;
}

function fsbOnBeginGrokBuildAuth(request, sender, sendResponse) {
  if (!fsbDelegationHasExactKeys(request, ['action'])) {
    sendResponse({ success: false, errorCode: 'invalid_request' });
    return false;
  }
  (async () => {
    const readiness = await fsbEnsureAgentBridgeReady();
    if (!readiness || readiness.ok !== true) {
      sendResponse({
        success: false,
        errorCode: readiness && typeof readiness.code === 'string'
          ? readiness.code
          : 'bridge_not_ready'
      });
      return;
    }
    try {
      const value = await mcpBridgeClient.sendExtRequest(
        'provider.auth.begin',
        { providerId: FSB_GROK_BUILD_PROVIDER_ID },
        {
          onEvent: async (eventName, payload) => {
            const progress = fsbSafeGrokAuthProgress(eventName, payload);
            if (!progress) throw new Error('provider_auth_malformed');
            fsbBroadcastGrokAuthProgress(progress);
          }
        }
      );
      const result = fsbSafeGrokAuthBeginResponse(value);
      if (!result) throw new Error('provider_auth_malformed');
      if (result.state === 'oauth') {
        try { await fsbRefreshMcpCompatibility(); }
        catch (_error) { /* delegation preflight retries stale Grok auth evidence */ }
      }
      // reason travels even on success so the panel can tell a completed
      // sign-in apart from a refusal it must explain.
      sendResponse({ success: true, state: result.state, reason: result.reason });
    } catch (error) {
      sendResponse({
        success: false,
        errorCode: error && error.code === 'ext_request_timeout'
          ? 'provider_auth_timeout'
          : 'provider_auth_failed'
      });
    }
  })();
  return true;
}

function fsbOnLogoutGrokBuildAuth(request, sender, sendResponse) {
  if (!fsbDelegationHasExactKeys(request, ['action'])) {
    sendResponse({ success: false, errorCode: 'invalid_request' });
    return false;
  }
  (async () => {
    const readiness = await fsbEnsureAgentBridgeReady();
    if (!readiness || readiness.ok !== true) {
      sendResponse({
        success: false,
        errorCode: readiness && typeof readiness.code === 'string'
          ? readiness.code
          : 'bridge_not_ready'
      });
      return;
    }
    try {
      const value = await mcpBridgeClient.sendExtRequest(
        'provider.auth.logout',
        { providerId: FSB_GROK_BUILD_PROVIDER_ID },
        { timeout: FSB_GROK_AUTH_LOGOUT_REQUEST_TIMEOUT_MS }
      );
      const result = fsbSafeGrokLogoutResponse(value);
      if (!result) throw new Error('provider_auth_malformed');
      if (result.locked === true) {
        sendResponse({ success: false, errorCode: 'provider_auth_locked' });
        return;
      }
      try { await fsbRefreshMcpCompatibility(); }
      catch (_error) { /* status refresh remains available from the provider panel */ }
      sendResponse({ success: true, state: result.state });
    } catch (error) {
      sendResponse({
        success: false,
        errorCode: error && error.code === 'ext_request_timeout'
          ? 'provider_auth_timeout'
          : 'provider_auth_failed'
      });
    }
  })();
  return true;
}

function fsbOnTestAgentProviderConnection(request, sender, sendResponse) {
  const exactRequest = fsbDelegationHasExactKeys(request, ['action', 'providerId']);
  const providerId = exactRequest && typeof request.providerId === 'string'
    ? request.providerId
    : '';
  const providers = globalThis.FsbDelegationProviders;
  if (
    !exactRequest
    || !providers
    || typeof providers.isShippedId !== 'function'
    || !providers.isShippedId(providerId)
  ) {
    sendResponse({
      success: false,
      ok: false,
      errorCode: 'invalid_request',
      message: 'Select a supported agent provider.'
    });
    return false;
  }
  (async () => {
    const readiness = await fsbEnsureAgentBridgeReady();
    if (!readiness || readiness.ok !== true) {
      const code = readiness && typeof readiness.code === 'string'
        ? readiness.code
        : 'bridge_not_ready';
      sendResponse({
        success: true,
        ok: false,
        providerId: providerId,
        errorCode: code,
        message: fsbAgentConnectionFailureMessage(code, providerId)
      });
      return;
    }
    try {
      const result = await mcpBridgeClient.sendExtRequest(
        'provider.test-connection',
        { providerId: providerId },
        { timeout: FSB_AGENT_CONNECTION_TEST_REQUEST_TIMEOUT_MS }
      );
      const success = result
        && typeof result === 'object'
        && !Array.isArray(result)
        && Object.keys(result).length === 2
        && result.ok === true
        && result.providerId === providerId;
      const failed = result
        && typeof result === 'object'
        && !Array.isArray(result)
        && Object.keys(result).length === 3
        && result.ok === false
        && result.providerId === providerId
        && typeof result.code === 'string'
        && fsbSafeAgentConnectionFailureCode(result.code) === result.code;
      if (success) {
        sendResponse({
          success: true,
          ok: true,
          providerId: providerId
        });
      } else if (failed) {
        sendResponse({
          success: true,
          ok: false,
          providerId: providerId,
          errorCode: result.code,
          message: fsbAgentConnectionFailureMessage(result.code, providerId)
        });
      } else {
        throw Object.assign(new Error('invalid connection response'), {
          code: 'connection_test_malformed'
        });
      }
    } catch (error) {
      const code = fsbSafeAgentConnectionFailureCode(
        error && typeof error.code === 'string' ? error.code : ''
      );
      sendResponse({
        success: true,
        ok: false,
        providerId: providerId,
        errorCode: code,
        message: fsbAgentConnectionFailureMessage(code, providerId)
      });
    }
  })().catch(() => {
    sendResponse({
      success: true,
      ok: false,
      providerId: providerId,
      errorCode: 'connection_test_failed',
      message: fsbAgentConnectionFailureMessage('connection_test_failed', providerId)
    });
  });
  return true;
}
