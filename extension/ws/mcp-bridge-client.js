/**
 * MCP Bridge Client for FSB Chrome Extension
 *
 * Connects to the local MCP server's WebSocket bridge on ws://localhost:7225.
 * Routes incoming MCP tool requests to the extension's existing action handlers
 * and sends results back. Auto-reconnects with exponential backoff.
 */

const MCP_BRIDGE_URL = 'ws://localhost:7225';
const MCP_BRIDGE_STATE_KEY = 'mcpBridgeState';
// When a window of this browser last had focus. One MCP hub can hold several
// browsers (Chrome and Safari), and a call that names none goes to the one
// used last. Kept in session storage so a worker restart reports the true
// last focus, not the moment it restarted.
const MCP_BROWSER_FOCUS_KEY = 'mcpBrowserFocusedAt';
const MCP_BRIDGE_PAIRING_KEY = 'fsbMcpBridgePairing';
const FSB_EXT_PROTOCOL = 'fsb-ext-v1';
const MCP_BRIDGE_PAIRING_PATTERN = /^fsb-auth\.[A-Za-z0-9_-]{43}$/;
const DEFAULT_EXT_REQUEST_TIMEOUT_MS = 30000;
const MIN_EXT_REQUEST_TIMEOUT_MS = 1000;
const MAX_EXT_REQUEST_TIMEOUT_MS = 120000;
// provider.auth.begin brackets the 5-minute browser login with a detection on
// each side: one before the login child is spawned and one to verify the
// result. Each detection is up to six bounded 5s probes, so the transport
// ceiling has to outlast the whole window plus a margin -- otherwise the panel
// reports provider_auth_timeout while the daemon is still finishing a login
// that succeeds, and the user is told sign-in failed when it did not.
const PROVIDER_AUTH_BEGIN_REQUEST_TIMEOUT_MS = (5 * 60 * 1000) + (2 * 30 * 1000) + (30 * 1000);
// delegate.start is a run-lifecycle request, not a short RPC. The controller's
// 45-minute watchdog is authoritative; this transport ceiling leaves a bounded
// two-minute cleanup window for the exact-id cancellation/final response.
const DELEGATION_START_REQUEST_TIMEOUT_MS = (45 * 60 * 1000) + (2 * 60 * 1000);
const AUTH_STATUS_TIMEOUT_MS = 5000;
const ADAPTER_COMPATIBILITY_REQUEST_TIMEOUT_MS = 5000;
const EXT_METHOD_PATTERN = /^[a-z][a-z0-9_.:-]{0,127}$/;
const MCP_RECONNECT_ALARM = 'fsb-mcp-bridge-reconnect';
const MCP_RECONNECT_BASE_MS = 2000;
const MCP_RECONNECT_MAX_MS = 30000;
const MCP_PING_INTERVAL_MS = 25000;
// The ordinary keepalive is the only liveness detector a non-delegation socket
// has. The daemon answers every mcp:ping inline before any routing, so a miss
// means the peer is gone rather than busy; four consecutive unanswered ticks
// (~100s) is the point at which a silent socket is treated as dead. That sits
// just above the daemon's own 90s staleness window so the two reapers do not
// race to claim the same socket.
const MCP_PING_MISS_LIMIT = 3;
// A peer that has stopped answering will not finish a closing handshake
// either, and Chrome waits 60s for one before it fires onclose. Past this grace
// the close path runs without it, as the pairing reload already does.
const MCP_KEEPALIVE_CLOSE_GRACE_MS = 1000;
// A 1008 close is the daemon deciding, not the transport failing, and the
// upgrade that preceded it already reset the backoff. Refusals are counted
// separately and the delay derives from the count, so the reset cannot flatten
// it back into an unbounded flat-rate retry.
const MCP_AUTH_BACKOFF_STEP_LIMIT = 8;
const MCP_CLOSE_REASON_MAX_LENGTH = 64;
const MCP_CLOSE_REASON_AUTH_REVOKED = 'Extension authorization revoked';
const DELEGATION_HEARTBEAT_INTERVAL_MS = 20000;
const DELEGATION_HEARTBEAT_MISS_LIMIT = 3;
const DELEGATION_HEARTBEAT_NONCE_MIN_LENGTH = 16;
const DELEGATION_HEARTBEAT_NONCE_MAX_LENGTH = 64;
const DELEGATION_HEARTBEAT_NONCE_PATTERN = /^[A-Za-z0-9_-]+$/;
const MCP_DELEGATION_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const MCP_DISPATCHER_SYNTHETIC_CHANGE_REPORT_TOOLS = new Set(['open_tab', 'close_tab']);
// Toolbar icon classes keyed by message type. Read-only tools never reach
// mcp:execute-action -- they have their own routes and carry no tool name, so
// the route itself is what identifies them as reading.
const MCP_ICON_READ_MESSAGE_TYPES = new Set([
  'mcp:get-tabs', 'mcp:get-dom', 'mcp:read-page', 'mcp:get-page-snapshot',
  'mcp:capture-screenshot',
  'mcp:stop-trigger', 'mcp:get-trigger-status', 'mcp:list-triggers',
  'mcp:get-task-snapshot', 'mcp:get-status', 'mcp:get-config', 'mcp:get-site-guides',
  'mcp:get-memory', 'mcp:search-memory', 'mcp:list-sessions', 'mcp:get-session',
  'mcp:get-session-replay',
  'mcp:get-settings',
  'mcp:get-logs', 'mcp:get-diagnostics', 'mcp:capabilities-search', 'mcp:list-agents',
  'mcp:list-credentials', 'mcp:list-payments'
]);
// With these an agent or its host says that the work is over. They are no step
// of it, and counting them as one kept the icon moving for another minute.
const MCP_ICON_DONE_MESSAGE_TYPES = new Set([
  'mcp:task-status', 'mcp:task-accounting', 'mcp:end-visual-session'
]);
const TRIGGER_HEARTBEAT_INTERVAL_MS = 30000;
const TRIGGER_BLOCKING_TIMEOUT_DEFAULT_MS = 120000;
const TRIGGER_BLOCKING_SAFETY_CEILING_MS = 240000;

// Page recording hooks (utils/page-recorder-host.js). Plain functions rather
// than client methods so stubbed clients in tests run unchanged; both are
// best-effort and never affect the action itself.
async function fsbNotePageRecordingStart(tabId, agentId, payload, sidecar) {
  const host = globalThis.FsbPageRecorderHost;
  if (!host || typeof host.noteActionStart !== 'function') return;
  try {
    await host.noteActionStart({
      driver: 'mcp',
      tabId,
      agentId,
      recordingRunId: payload && typeof payload.recordingRunId === 'string' ? payload.recordingRunId : null,
      actionId: payload && typeof payload.recordingCallId === 'string' ? payload.recordingCallId : null,
      tool: payload && typeof payload.tool === 'string' ? payload.tool : null,
      reason: sidecar && typeof sidecar.visualReason === 'string' ? sidecar.visualReason : ''
    });
  } catch (_err) { /* recording never blocks an action */ }
}

function fsbNotePageRecordingEnd(payload, response, tabId) {
  const host = globalThis.FsbPageRecorderHost;
  if (!host || typeof host.noteActionEnd !== 'function') return;
  try {
    host.noteActionEnd({
      tabId: Number(tabId),
      agentId: payload && typeof payload.agentId === 'string' ? payload.agentId : null,
      recordingRunId: payload && typeof payload.recordingRunId === 'string' ? payload.recordingRunId : null,
      actionId: payload && typeof payload.recordingCallId === 'string' ? payload.recordingCallId : null,
      tool: payload && typeof payload.tool === 'string' ? payload.tool : null,
      success: !(response && response.success === false)
    });
  } catch (_err) { /* best-effort */ }
}

function isMcpGoogleSheetsDocumentUrl(value) {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (typeof URL !== 'function') return true;
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname === 'docs.google.com' &&
      /^\/spreadsheets\/d\/[^/]+(?:\/|$)/.test(parsed.pathname);
  } catch (_e) {
    return false;
  }
}

function isMcpSpreadsheetRecord(payload, response) {
  const tool = payload && payload.tool;
  if (tool === 'fill_sheet' || tool === 'read_sheet' || tool === 'fillsheet' || tool === 'readsheet') {
    return true;
  }
  const responseUrl = response && response.change_report && response.change_report.url;
  return [
    payload && payload.params && payload.params.url,
    response && response.url,
    responseUrl && responseUrl.before,
    responseUrl && responseUrl.after
  ].some(isMcpGoogleSheetsDocumentUrl);
}

// Phase 241 D-07 / D-08 -- mirror of agent-registry.js RECONNECT_GRACE_MS.
// On bridge _ws.onclose the bridge asks the registry to stage release for
// every agent stamped with the current connection_id; that staged release
// fires after this many ms unless the bridge reconnects under the prior
// connection_id and cancels it. setTimeout (not the Chrome alarms API) is
// authoritative because the alarms API minimum delay is 30s, well above the
// 10s default grace. Hydrate-time recovery in agent-registry.js covers the
// SW-eviction-during-grace case via the persisted stagedReleases envelope.
const RECONNECT_GRACE_MS = 10000;

// ---------------------------------------------------------------------------
// Safari transport selection.
//
// The MCP server, its port (7225) and the wire protocol are IDENTICAL on both
// transports. Only the pipe differs:
//   'ws'     -- new WebSocket(MCP_BRIDGE_URL). What Chrome always uses.
//   'native' -- ws/mcp-native-transport.js, where the Safari container app
//               holds the real socket to :7225 and relays frames over
//               a native-messaging port.
//
// Which one Safari can actually use is genuinely undetermined: Apple forum
// reports of CSP-blocked localhost WebSockets run from Safari 14 through 2025,
// but none of them tried an explicit MV3 extension_pages connect-src (which
// scripts/build-safari.mjs now emits). So we probe rather than guess -- try
// direct first, pin to native after two failures, and remember the answer.
//
// Stored in chrome.storage.LOCAL, not session: session is wiped on browser
// restart, which would re-probe on every launch.
// ---------------------------------------------------------------------------
const MCP_TRANSPORT_POLICY_KEY = 'fsbMcpTransportPolicy';
const MCP_TRANSPORT_OVERRIDE_KEY = 'fsbMcpTransportOverride';
const MCP_TRANSPORT_POLICY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MCP_WS_PROBE_MAX_ATTEMPTS = 2;
const MCP_POLICY_HYDRATE_TIMEOUT_MS = 500;
// Safari evicts idle background service workers more aggressively than Chrome,
// so the ping sits further inside the idle window there. Chrome is unchanged.
const MCP_PING_INTERVAL_SAFARI_MS = 20000;

function isPlainMcpClientInventory(value) {
  return !!value && typeof value === 'object'
    && !Array.isArray(value)
    && Object.prototype.toString.call(value) === '[object Object]';
}

// The browser's own sentences for a script it never sent to the page, matched
// by their fixed start; the id or URL inside is never read. The first set is a
// page that cannot take a script now: a browser error page, or a frame or tab
// that is not there or not ready. The second is a page no extension may script
// (chrome://, the Web Store, a site the user or a policy keeps extensions
// off). The last ones in each are Safari's. "Frame with ID 0 was removed." is
// in neither: Chrome also says it of a page that went away with the script
// already running in it.
const EXECUTE_JS_PAGE_UNAVAILABLE_ERRORS = /^(?:Frame with ID -?\d+ (?:is showing error page|is not ready)|No frame with ID: |No tab with id: |Failed to execute script\.$|Invalid call to scripting\.executeScript\(\)\. (?:Tab not found|Could not execute script on this tab))/;
const EXECUTE_JS_RESTRICTED_PAGE_ERRORS = /^(?:Cannot access |The extensions gallery cannot be scripted|The New Tab Page cannot be scripted|This page cannot be scripted|Failed to execute script\. Extension does not have access |Invalid call to scripting\.executeScript\(\)\. This extension does not have access )/;

/**
 * The code of an execute_js call whose injection the browser refused or lost.
 * An error of the script itself never comes this way: the page function
 * catches it and returns it as its result.
 * @param {string} message - the browser's error message
 * @returns {string} one of three fixed codes, never any part of the message
 */
function executeJsInjectionFailureCode(message) {
  const text = typeof message === 'string' ? message : '';
  if (EXECUTE_JS_PAGE_UNAVAILABLE_ERRORS.test(text)) return 'EXECUTE_JS_PAGE_UNAVAILABLE';
  if (EXECUTE_JS_RESTRICTED_PAGE_ERRORS.test(text)) return 'restricted_active_tab';
  return 'EXECUTE_JS_NO_RESULT';
}

// The next step after each kind of failure. fsb-mcp-server hands it to the
// agent as it is.
const EXECUTE_JS_FAILURE_HINTS = {
  EXECUTE_JS_SCRIPT_ERROR: 'Fix the script, then run it again. Anything it did before the error stays done.',
  EXECUTE_JS_PAGE_UNAVAILABLE: 'Navigate the tab, or wait until its page has loaded, then run it again. If the tab is gone, call list_tabs.',
  EXECUTE_JS_NO_RESULT: 'Read the page with read_page before you run it again, because the script may have run. If the tab is gone, call list_tabs.'
};

function withExecuteJsHint(result) {
  const hint = result && EXECUTE_JS_FAILURE_HINTS[result.errorCode];
  return hint ? { ...result, recoveryHint: hint } : result;
}

class MCPBridgeClient {
  constructor(options = {}) {
    this._ws = null;
    this._activeTransport = 'ws';
    this._transportPolicy = null;
    this._policyHydrating = null;
    this._reconnectDelay = MCP_RECONNECT_BASE_MS;
    this._reconnectTimer = null;
    this._pingTimer = null;
    this._delegationHeartbeatTimer = null;
    this._delegationHeartbeatOwners = new Set();
    this._delegationHeartbeatNonce = null;
    this._delegationHeartbeatNonceCounter = 0;
    this._delegationHeartbeatConsecutiveMisses = 0;
    this._delegationHeartbeatLastAckAt = null;
    this._delegationConnectionState = 'disconnected';
    this._delegationConnectionObservers = [];
    this._intentionalClose = false;
    this._connected = false;
    this._status = 'idle';
    this._lastWakeReason = null;
    this._wakeCount = 0;
    this._lastConnectAttemptAt = null;
    this._lastConnectedAt = null;
    this._lastDisconnectedAt = null;
    this._lastDisconnectReason = null;
    this._nextReconnectAt = null;
    this._reconnectAttemptCount = 0;
    // Consecutive daemon refusals (close code 1008). Deliberately not reset by
    // onopen: the upgrade succeeding is exactly what makes a refusal invisible
    // to the ordinary delay. Only a completed round trip clears it.
    this._authRefusalStreak = 0;
    this._lastPongAt = null;
    this._unansweredPings = 0;
    // Phase 241 D-08 -- per-bridge-connect connection_id state.
    // _connectionId is minted at every _ws.onopen via crypto.randomUUID() and
    // threaded through agent:register so the registry can stamp it on each
    // freshly minted agent. _lastKnownConnectionId carries the prior id from
    // _ws.onclose -> next _ws.onopen so the staged release for the prior id
    // can be cancelled on a fast reconnect (within RECONNECT_GRACE_MS).
    this._connectionId = null;
    this._lastKnownConnectionId = null;
    this._pairingCode = null;
    this._pairingLoaded = false;
    this._pairingLoadPromise = null;
    this._pairingReloadPromise = null;
    this._pairingStatus = 'unpaired';
    this._pairingStatusObservers = [];
    this._authProbePromise = null;
    this._extPending = new Map();
    this._extEventObservers = [];
    this._inboundAuthorityReady = !!(options && options.inboundAuthorityReady === true);
    this._delegationAuthorityReady = !!(options && options.delegationAuthorityReady === true);
    this._extRequestCounter = 0;
    this._replacementSockets = new Set();
    this._socketWaiters = new Set();
    this._focusedAt = null;
    this._focusHydrating = this._hydrateFocus();

    // Fire-and-forget so _policyHydrating is already set by the time
    // background.js arms the bridge at service-worker evaluation time.
    // Resolves immediately to null on Chrome.
    this._hydrateTransportPolicy();
  }

  getState() {
    return {
      status: this._status,
      connected: this._connected,
      pairingStatus: this._pairingStatus,
      url: MCP_BRIDGE_URL,
      // Which pipe carried this connection. Surfaces in the diagnostics panel
      // via chrome.storage.session.mcpBridgeState; always 'ws' on Chrome.
      transport: this._activeTransport,
      reconnectDelayMs: this._reconnectDelay,
      maxReconnectDelayMs: MCP_RECONNECT_MAX_MS,
      nextReconnectAt: this._nextReconnectAt,
      reconnectAttemptCount: this._reconnectAttemptCount,
      wakeCount: this._wakeCount,
      lastWakeReason: this._lastWakeReason,
      lastConnectAttemptAt: this._lastConnectAttemptAt,
      lastConnectedAt: this._lastConnectedAt,
      lastDisconnectedAt: this._lastDisconnectedAt,
      lastDisconnectReason: this._lastDisconnectReason,
      authRefusalStreak: this._authRefusalStreak,
      lastPongAt: this._lastPongAt,
      delegationConnection: this.getDelegationConnectionSnapshot(),
      updatedAt: this._timestamp()
    };
  }

  recordWake(reason) {
    this._lastWakeReason = reason || 'unknown';
    this._wakeCount += 1;
    this._persistState({ status: this._status || 'waking' });
  }

  /**
   * Start the connection. Safe to call multiple times.
   */
  connect() {
    // background.js arms the bridge at service-worker evaluation time, before
    // any async storage read can resolve. Without this deferral every Safari SW
    // wake would burn one direct-WebSocket attempt (and log one CSP error)
    // before the pinned policy loaded. Chrome never enters this branch:
    // _policyHydrating is only ever set on Safari.
    if (this._policyHydrating) {
      const pending = this._policyHydrating;
      pending.then(() => this.connect(), () => this.connect());
      return;
    }
    if (!this._pairingLoaded) {
      this._ensurePairingLoaded().then(() => this.connect()).catch(() => this.connect());
      return;
    }

    if (this._ws && (this._ws.readyState === WebSocket.OPEN || this._ws.readyState === WebSocket.CONNECTING)) {
      this._persistState();
      return;
    }

    this._intentionalClose = false;
    this._status = 'connecting';
    this._lastConnectAttemptAt = this._timestamp();
    this._persistState();

    // Captured here because the credential this socket presents may be gone by
    // the time it closes -- see the 1008 handling in onclose.
    const openedWithCredential = !!this._pairingCode;
    try {
      this._ws = this._createSocket(this._pairingCode
        ? [FSB_EXT_PROTOCOL, this._pairingCode]
        : null);
    } catch (err) {
      console.log('[FSB MCP Bridge] WebSocket construction failed');
      this._ws = null;
      this._connected = false;
      this._status = 'disconnected';
      this._lastDisconnectedAt = this._timestamp();
      this._lastDisconnectReason = 'construct_failed';
      // A synchronous SecurityError is Safari's CSP refusal -- unambiguous, so
      // pin to native immediately rather than spending a second attempt.
      this._recordTransportOutcome('fail', this._classifyWsFailure(err));
      this._persistState();
      this._scheduleReconnect();
      this._notifySocketWaiters('offline', null);
      return;
    }

    const socket = this._ws;

    socket.onopen = () => {
      if (this._ws !== socket) return;
      console.log('[FSB MCP Bridge] Connected to local MCP bridge (transport=' + this._activeTransport + ')');
      this._recordTransportOutcome('open');
      this._connected = true;
      this._status = 'connected';
      this._reconnectDelay = MCP_RECONNECT_BASE_MS;
      this._nextReconnectAt = null;
      this._lastConnectedAt = this._timestamp();
      this._sendExtensionState().catch(() => {});
      this._lastDisconnectReason = null;
      if (this._isSafari()) this._scheduleSafariWakeBeat();
      else this._clearReconnectAlarm();
      this._delegationHeartbeatNonce = null;
      this._delegationHeartbeatConsecutiveMisses = 0;
      this._delegationConnectionState = 'connected';
      this._notifyDelegationConnectionObservers();
      this._persistState();
      if (this._delegationHeartbeatOwners.size > 0) {
        this._startDelegationHeartbeat();
      } else {
        this._startPing();
      }
      // Phase 241 D-08 -- mint a fresh connection_id at onopen.
      // crypto.randomUUID is available in MV3 service workers and Node 18+.
      // The defensive fallback ensures the bridge never throws even if the
      // global is absent (Pitfall: should never trigger in practice).
      this._connectionId = (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function')
        ? crypto.randomUUID()
        : (Date.now().toString(16) + '-' + Math.random().toString(16).slice(2, 10));
      // Phase 241 D-08 -- cancel any staged release left over from the prior
      // connection_id. _lastKnownConnectionId holds the id that was active
      // when onclose fired so we can find the staging entry the registry
      // recorded for it. Best-effort: a missing registry / missing helper is
      // never fatal; the staged release will simply expire normally.
      try {
        const reg = globalThis.fsbAgentRegistryInstance;
        if (reg && typeof reg.cancelStagedRelease === 'function' && this._lastKnownConnectionId) {
          const cancelP = reg.cancelStagedRelease(this._lastKnownConnectionId);
          if (cancelP && typeof cancelP.catch === 'function') {
            cancelP.catch(() => { /* best-effort */ });
          }
        }
        // Agents that registered over an earlier connection now talk over
        // this one. Re-stamp them so that this connection's close stages
        // their release; agents are stamped only when they register. The
        // registry's lock runs this after the cancel above.
        if (reg && typeof reg.restampStaleConnections === 'function') {
          const restampP = reg.restampStaleConnections(this._connectionId);
          if (restampP && typeof restampP.catch === 'function') {
            restampP.catch(() => { /* best-effort */ });
          }
        }
      } catch (_e) { /* best-effort */ }
      this._lastKnownConnectionId = this._connectionId;
      // v0.9.69 telemetry follow-up: reset the dispatcher's connection-scoped
      // MCP client label cache. The cache fallback fills in non-action route
      // recordDispatch rows (agent:register / mcp:get-tabs / mcp:get-dom /
      // mcp:get-diagnostics / mcp:read-page) which never carry a
      // visualSession.client sidecar. Clearing on every fresh open prevents
      // a prior client's label from leaking across reconnects to a different
      // MCP client process holding the localhost:7225 port. Best-effort:
      // the dispatcher is loaded into the same SW global scope, but defend
      // against a load-order race by feature-checking the function.
      try {
        if (typeof globalThis.clearLastKnownMcpClientLabel === 'function') {
          globalThis.clearLastKnownMcpClientLabel();
        }
      } catch (_e) { /* best-effort */ }
      // Phase 239 plan 03 -- best-effort reconciliation of any in-flight
      // run_task snapshots that survived an SW eviction. Authoritative
      // settle still lives server-side in autopilot.ts via sw_evicted.
      try { this._reconcileInFlightTasksOnConnect(); } catch (_e) { /* best-effort */ }
      if (this._pairingCode) {
        this._setPairingStatus('configured');
        this._authProbePromise = this._probePairingStatus(socket);
      } else {
        this._setPairingStatus('unpaired');
        this._authProbePromise = null;
      }
      this._notifySocketWaiters('open', socket);
    };

    socket.onmessage = (event) => {
      this._handleMessage(event.data);
    };

    socket.onclose = (event) => {
      // A browser delivers a CloseEvent here, but several synthetic close paths
      // invoke this with no argument at all, so every read is optional.
      const closeCode = event && typeof event.code === 'number' ? event.code : null;
      const closeReason = this._sanitizeCloseReason(event && event.reason);
      const wasReplacement = this._replacementSockets.delete(socket);
      if (this._ws !== socket) {
        this._rejectExtPendingForSocket(socket);
        this._notifySocketWaiters('close', socket);
        return;
      }
      this._ws = null;
      console.log('[FSB MCP Bridge] Disconnected from local MCP bridge');
      // Scored only when the socket never reached OPEN -- a working-then-broken
      // connection means the SERVER went away, not that the transport is wrong.
      //
      // Always 'socket_close': onerror hands a real WebSocket an opaque Event
      // with no message, so there is nothing to classify here. The one failure
      // that IS identifiable -- Safari's synchronous SecurityError from
      // new WebSocket() under a blocking CSP -- is classified in connect()'s
      // construct catch, which scores it as 'security' and pins immediately.
      if (!this._connected) {
        this._recordTransportOutcome('fail', 'socket_close');
      }
      this._connected = false;
      this._status = 'disconnected';
      this._lastDisconnectedAt = this._timestamp();
      this._lastDisconnectReason = this._intentionalClose
        ? 'intentional_close'
        : this._describeSocketClose(closeCode, closeReason, this._lastDisconnectReason);
      // Phase 241 D-08 -- stage release for ALL agents stamped with the
      // current connection_id. The registry resolves the agentIds snapshot
      // at stage time (Q2 resolution) so a fresh agent claimed under a
      // different bridge connect after this point is NOT swept up by the
      // expiring grace timer. Best-effort: never let registry errors block
      // the existing reconnect schedule below.
      try {
        const reg = globalThis.fsbAgentRegistryInstance;
        if (reg && typeof reg.stageReleaseByConnectionId === 'function' && this._connectionId) {
          const stageP = reg.stageReleaseByConnectionId(this._connectionId, RECONNECT_GRACE_MS);
          if (stageP && typeof stageP.catch === 'function') {
            stageP.catch(() => { /* best-effort */ });
          }
        }
      } catch (_e) { /* best-effort */ }
      // Phase 239 plan 03 -- arm reconciler for the next connect cycle.
      this._inFlightTasksReconciled = false;
      this._rejectAllExtPending();
      // A 1008 close is the daemon refusing this socket, not the transport
      // failing. The upgrade succeeded milliseconds earlier, so onopen has
      // already reset _reconnectDelay to the base; honouring that reset is what
      // turns a refusal into an unbounded flat-rate retry. The refusal streak
      // owns the delay instead, and only a completed round trip clears it.
      //
      // The exception is a revocation of a credential this socket presented:
      // that is a verdict on the credential, the next handshake goes out
      // without it, so it is not a repeat refusal. The daemon sends
      // ext_unauthorized before this close and that frame usually drops the
      // credential first, so the decision rests on what the socket opened
      // with, not on what is still stored. A revocation of a socket that
      // presented nothing is an ordinary refusal and backs off like one.
      if (!this._intentionalClose && !wasReplacement && closeCode === 1008) {
        const revokedCredential = closeReason === MCP_CLOSE_REASON_AUTH_REVOKED
          && openedWithCredential;
        if (revokedCredential) {
          this._forgetPairingCredential('authorization_revoked');
        } else {
          this._authRefusalStreak = Math.min(
            this._authRefusalStreak + 1,
            MCP_AUTH_BACKOFF_STEP_LIMIT,
          );
          this._reconnectDelay = Math.min(
            Math.round(MCP_RECONNECT_BASE_MS * Math.pow(1.5, this._authRefusalStreak)),
            MCP_RECONNECT_MAX_MS,
          );
        }
      }
      if (this._pairingStatus === 'paired') {
        this._setPairingStatus(this._pairingCode ? 'configured' : 'unpaired');
      }
      this._persistState();
      this._stopPing();
      this._stopDelegationHeartbeat();
      this._delegationConnectionState = 'disconnected';
      this._notifyDelegationConnectionObservers();
      this._persistState();
      this._notifySocketWaiters('close', socket);
      if (!this._intentionalClose && !wasReplacement) {
        this._scheduleReconnect();
      }
    };

    socket.onerror = () => {
      // Errors are followed by onclose, so reconnect happens there
      if (this._ws !== socket) return;
      this._lastDisconnectReason = 'socket_error';
    };
  }

  /**
   * Gracefully disconnect.
   */
  disconnect() {
    this._intentionalClose = true;
    this._stopPing();
    this._stopDelegationHeartbeat();
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    this._clearReconnectAlarm();
    if (this._ws) {
      this._ws.close();
      this._ws = null;
    }
    this._rejectAllExtPending();
    this._connected = false;
    this._status = 'disconnected';
    this._lastDisconnectedAt = this._timestamp();
    this._lastDisconnectReason = 'intentional_close';
    this._delegationConnectionState = 'disconnected';
    this._nextReconnectAt = null;
    this._persistState();
  }

  get isConnected() {
    return this._connected;
  }

  /**
   * Phase 241 D-08 -- expose the current per-bridge-connect connection_id
   * so any code path that wants to thread it into outbound payloads can read
   * it sync without depending on the private field. Returns null pre-connect
   * or after disconnect-then-reset (reset only happens on intentional close;
   * during reconnect the prior id is preserved on _lastKnownConnectionId so
   * the cancel-on-reopen flow can find it).
   */
  getConnectionId() {
    return this._connectionId || null;
  }

  // --------------------------------------------------------------------------
  // Pairing and extension reverse requests
  // --------------------------------------------------------------------------

  _isPlainRecord(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    if (Object.prototype.toString.call(value) !== '[object Object]') return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === null
      || (prototype.constructor && prototype.constructor.name === 'Object');
  }

  _isValidPairingRecord(value) {
    if (!this._isPlainRecord(value)) return false;
    const keys = Object.keys(value).sort();
    return keys.length === 2
      && keys[0] === 'pairingCode'
      && keys[1] === 'storedAt'
      && typeof value.pairingCode === 'string'
      && MCP_BRIDGE_PAIRING_PATTERN.test(value.pairingCode)
      && Number.isFinite(value.storedAt);
  }

  _setPairingStatus(status) {
    if (!['unpaired', 'configured', 'paired', 'expired'].includes(status)) return;
    const changed = this._pairingStatus !== status;
    this._pairingStatus = status;
    this._persistState({ pairingStatus: status });
    if (changed) this._notifyPairingStatusObservers(status);
  }

  addPairingStatusObserver(observer) {
    if (typeof observer !== 'function') {
      throw new TypeError('Pairing status observer must be a function');
    }
    this._pairingStatusObservers.push(observer);
    let removed = false;
    return () => {
      if (removed) return false;
      removed = true;
      const index = this._pairingStatusObservers.indexOf(observer);
      if (index === -1) return false;
      this._pairingStatusObservers.splice(index, 1);
      return true;
    };
  }

  _notifyPairingStatusObservers(status) {
    for (const observer of [...this._pairingStatusObservers]) {
      try {
        const pending = observer(status);
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch (_error) { /* observer isolation */ }
    }
  }

  async _readPairingFromSession() {
    let record = null;
    try {
      const area = typeof chrome !== 'undefined' ? chrome.storage?.session : null;
      if (area && typeof area.get === 'function') {
        const stored = await area.get([MCP_BRIDGE_PAIRING_KEY]);
        record = stored && stored[MCP_BRIDGE_PAIRING_KEY];
      }
    } catch (_error) {
      record = null;
    }

    this._pairingCode = this._isValidPairingRecord(record) ? record.pairingCode : null;
    this._pairingLoaded = true;
    this._setPairingStatus(this._pairingCode ? 'configured' : 'unpaired');
    return this._pairingCode;
  }

  _ensurePairingLoaded() {
    if (this._pairingLoaded) return Promise.resolve(this._pairingCode);
    if (this._pairingLoadPromise) return this._pairingLoadPromise;
    this._pairingLoadPromise = this._readPairingFromSession()
      .catch(() => {
        this._pairingCode = null;
        this._pairingLoaded = true;
        this._setPairingStatus('unpaired');
        return null;
      })
      .finally(() => {
        this._pairingLoadPromise = null;
      });
    return this._pairingLoadPromise;
  }

  /**
   * Drop a credential the daemon has told us is dead, in memory and in
   * chrome.storage.session. The stored record has no expiry and no other
   * remover, and it is scoped to the browser session rather than to the
   * service worker, so without this it outlives every worker restart and every
   * reconnect until the browser itself exits.
   *
   * Going unpaired is a downgrade, not an outage: authorization gates only the
   * reverse channel, so every ordinary browser tool keeps working, and a
   * delegation run mints a fresh code on its next preflight.
   *
   * Returns true when a credential was actually dropped.
   */
  _forgetPairingCredential(reason) {
    // A pairing reload has already written and loaded a fresh credential; a
    // late failure from the socket being retired must not delete it.
    if (this._pairingReloadPromise) return false;
    if (!this._pairingCode) return false;

    this._pairingCode = null;
    this._pairingLoaded = true;
    this._pairingLoadPromise = null;
    if (this._pairingStatus === 'configured' || this._pairingStatus === 'paired') {
      this._setPairingStatus('expired');
    }

    try {
      const area = typeof chrome !== 'undefined' ? chrome.storage?.session : null;
      if (area && typeof area.remove === 'function') {
        const result = area.remove(MCP_BRIDGE_PAIRING_KEY);
        if (result && typeof result.catch === 'function') result.catch(() => {});
      }
    } catch (_error) { /* best-effort; the in-memory clear is authoritative */ }

    console.log('[FSB MCP Bridge] Dropped a rejected pairing credential:', reason);
    this._persistState();
    return true;
  }

  _notifySocketWaiters(event, socket) {
    for (const waiter of [...this._socketWaiters]) {
      try { waiter(event, socket); } catch (_error) { /* isolated waiter */ }
    }
  }

  _waitForReplacementSocket() {
    const current = this._ws;
    if (current && current.readyState === WebSocket.OPEN) {
      return Promise.resolve({ event: 'open', socket: current });
    }
    if (!current) return Promise.resolve({ event: 'offline', socket: null });

    return new Promise((resolve) => {
      let timer = null;
      const finish = (event, socket) => {
        if (timer) clearTimeout(timer);
        this._socketWaiters.delete(waiter);
        resolve({ event, socket });
      };
      const waiter = (event, socket) => {
        if (socket !== current && event !== 'offline') return;
        if (event === 'open' || event === 'close' || event === 'offline') finish(event, socket);
      };
      this._socketWaiters.add(waiter);
      timer = setTimeout(() => finish('offline', null), AUTH_STATUS_TIMEOUT_MS);
    });
  }

  async _closeSocketForPairingReload() {
    const socket = this._ws;
    if (!socket || (socket.readyState !== WebSocket.OPEN && socket.readyState !== WebSocket.CONNECTING)) {
      this._ws = null;
      return;
    }

    this._replacementSockets.add(socket);
    await new Promise((resolve) => {
      let timer = null;
      const waiter = (event, closedSocket) => {
        if (event !== 'close' || closedSocket !== socket) return;
        if (timer) clearTimeout(timer);
        this._socketWaiters.delete(waiter);
        resolve();
      };
      this._socketWaiters.add(waiter);
      timer = setTimeout(() => {
        this._socketWaiters.delete(waiter);
        if (this._ws === socket) this._ws = null;
        resolve();
      }, 1000);
      try {
        socket.close();
      } catch (_error) {
        if (timer) clearTimeout(timer);
        this._socketWaiters.delete(waiter);
        if (this._ws === socket) this._ws = null;
        resolve();
      }
    });
  }

  reloadPairingAndReconnect() {
    if (this._pairingReloadPromise) return this._pairingReloadPromise;
    this._pairingReloadPromise = this._reloadPairingAndReconnect()
      .finally(() => {
        this._pairingReloadPromise = null;
      });
    return this._pairingReloadPromise;
  }

  async _reloadPairingAndReconnect() {
    this._pairingLoaded = false;
    this._pairingLoadPromise = null;
    await this._ensurePairingLoaded();
    // A fresh credential is a materially different handshake, so re-pairing
    // should not inherit a backoff the old one earned.
    this._authRefusalStreak = 0;

    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    this._clearReconnectAlarm();
    await this._closeSocketForPairingReload();
    this._intentionalClose = false;
    this.connect();

    if (!this._pairingCode) {
      this._setPairingStatus('unpaired');
      return { pairingStatus: 'unpaired' };
    }

    this._setPairingStatus('configured');
    const outcome = await this._waitForReplacementSocket();
    if (outcome.event !== 'open' || !outcome.socket) {
      return { pairingStatus: 'configured' };
    }

    const probe = this._authProbePromise;
    if (probe) await probe;
    return { pairingStatus: this._pairingStatus };
  }

  async _probePairingStatus(socket) {
    if (!this._pairingCode || this._ws !== socket || socket.readyState !== WebSocket.OPEN) {
      return this._pairingStatus;
    }
    try {
      const response = await this.sendExtRequest('bridge.auth-status', {}, { timeout: AUTH_STATUS_TIMEOUT_MS });
      const exactAuthorized = this._isPlainRecord(response)
        && Object.keys(response).length === 1
        && response.authorized === true;
      if (this._ws !== socket) return this._pairingStatus;
      this._setPairingStatus(exactAuthorized ? 'paired' : 'expired');
    } catch (_error) {
      if (this._ws === socket) this._setPairingStatus('expired');
    }
    return this._pairingStatus;
  }

  _boundedExtTimeout(value) {
    if (value === undefined) return DEFAULT_EXT_REQUEST_TIMEOUT_MS;
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return DEFAULT_EXT_REQUEST_TIMEOUT_MS;
    return Math.max(MIN_EXT_REQUEST_TIMEOUT_MS, Math.min(MAX_EXT_REQUEST_TIMEOUT_MS, numeric));
  }

  _makeExtError(message, code, retryable) {
    const error = new Error(message);
    error.code = code;
    error.retryable = retryable === true;
    return error;
  }

  addEventObserver(observer) {
    if (typeof observer !== 'function') {
      throw new TypeError('Extension event observer must be a function');
    }
    this._extEventObservers.push(observer);
    let removed = false;
    return () => {
      if (removed) return false;
      removed = true;
      const index = this._extEventObservers.indexOf(observer);
      if (index === -1) return false;
      this._extEventObservers.splice(index, 1);
      return true;
    };
  }

  _makeExtObserverError(error) {
    const typed = this._makeExtError(
      'Extension event observer failed',
      'ext_event_observer_failed',
      false,
    );
    if (error !== undefined) typed.cause = error;
    return typed;
  }

  async _runExtEventObservers(pending, id, eventName, payload, observers) {
    const event = Object.freeze({
      id,
      method: pending.method,
      event: eventName,
      payload,
    });
    for (const observer of observers) {
      await observer(event);
    }
    if (pending.onEvent) {
      await pending.onEvent(eventName, payload);
    }
  }

  _appendExtEvent(pending, id, eventName, payload) {
    const observers = [...this._extEventObservers];
    pending.eventTail = pending.eventTail
      .then(async () => {
        if (pending.observerError) return;
        await this._runExtEventObservers(pending, id, eventName, payload, observers);
      })
      .catch((error) => {
        if (!pending.observerError) {
          pending.observerError = this._makeExtObserverError(error);
        }
      });
  }

  async _settleExtResponseAfterEvents(pending, response) {
    await pending.eventTail;
    if (pending.observerError) {
      pending.reject(pending.observerError);
      return;
    }
    if (response.hasPayload) {
      pending.resolve(response.payload);
      return;
    }
    if (response.error.code === 'ext_unauthorized') {
      // This error has exactly one producer: the daemon evaluated our
      // credential against its current session and rejected it. Unlike a slot
      // refusal, that is a verdict on the credential itself, so keeping it
      // would just replay the same rejection on every reconnect forever.
      this._setPairingStatus('expired');
      this._forgetPairingCredential('ext_unauthorized');
    }
    pending.reject(this._makeExtError(
      response.error.message,
      response.error.code,
      response.error.retryable,
    ));
  }

  sendExtRequest(method, payload, options = {}) {
    if (typeof method !== 'string' || !EXT_METHOD_PATTERN.test(method)) {
      return Promise.reject(this._makeExtError('Invalid extension request method', 'invalid_ext_request', false));
    }
    if (!this._isPlainRecord(payload) || Object.keys(payload).length > 100) {
      return Promise.reject(this._makeExtError('Invalid extension request payload', 'invalid_ext_request', false));
    }
    const socket = this._ws;
    if (!this._connected || !socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(this._makeExtError('Local bridge is not connected', 'agent_provider_offline', true));
    }

    const connectionPart = this._connectionId
      || (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2, 10));
    const id = `ext_${connectionPart}_${++this._extRequestCounter}_${Date.now()}`;
    const timeoutMs = method === 'delegate.start'
      ? DELEGATION_START_REQUEST_TIMEOUT_MS
      : (method === 'provider.auth.begin'
          ? PROVIDER_AUTH_BEGIN_REQUEST_TIMEOUT_MS
          : this._boundedExtTimeout(options.timeout));

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const pending = this._extPending.get(id);
        if (!pending) return;
        this._extPending.delete(id);
        reject(this._makeExtError('Extension request timed out', 'ext_request_timeout', true));
      }, timeoutMs);

      this._extPending.set(id, {
        resolve,
        reject,
        timer,
        socket,
        method,
        onEvent: typeof options.onEvent === 'function' ? options.onEvent : null,
        eventTail: Promise.resolve(),
        observerError: null,
      });

      try {
        this._send({ id, type: 'ext:request', method, payload });
      } catch (_error) {
        clearTimeout(timer);
        this._extPending.delete(id);
        reject(this._makeExtError('Local bridge send failed', 'bridge_topology_changed', true));
      }
    });
  }

  requestAdapterCompatibility() {
    if (this._pairingStatus !== 'paired') {
      return Promise.reject(this._makeExtError(
        'Extension pairing is not authenticated',
        'ext_unauthorized',
        false,
      ));
    }
    return this.sendExtRequest('adapter.compatibility', {}, { timeout: ADAPTER_COMPATIBILITY_REQUEST_TIMEOUT_MS });
  }

  _handleExtFrame(msg) {
    if (!msg || (msg.type !== 'ext:event' && msg.type !== 'ext:response') || typeof msg.id !== 'string') {
      return false;
    }
    const pending = this._extPending.get(msg.id);
    if (!pending || pending.socket !== this._ws) return true;

    if (msg.type === 'ext:event') {
      if (typeof msg.event !== 'string' || !this._isPlainRecord(msg.payload)) return true;
      this._appendExtEvent(pending, msg.id, msg.event, msg.payload);
      return true;
    }

    const hasPayload = Object.prototype.hasOwnProperty.call(msg, 'payload');
    const hasError = Object.prototype.hasOwnProperty.call(msg, 'error');
    if (hasPayload === hasError) return true;
    if (hasPayload && !this._isPlainRecord(msg.payload)) return true;
    if (hasError && !this._isPlainRecord(msg.error)) return true;
    clearTimeout(pending.timer);
    this._extPending.delete(msg.id);
    const response = hasPayload
      ? { hasPayload: true, payload: msg.payload }
      : {
          hasPayload: false,
          error: {
            code: typeof msg.error.code === 'string' ? msg.error.code : 'invalid_ext_request',
            message: typeof msg.error.message === 'string' ? msg.error.message : 'Extension request failed',
            retryable: msg.error.retryable === true,
          },
        };
    this._settleExtResponseAfterEvents(pending, response).catch((error) => {
      pending.reject(this._makeExtObserverError(error));
    });
    return true;
  }

  _rejectAllExtPending() {
    for (const [id, pending] of this._extPending) {
      clearTimeout(pending.timer);
      this._extPending.delete(id);
      pending.reject(this._makeExtError(
        'Bridge topology changed before the extension request completed',
        'bridge_topology_changed',
        true,
      ));
    }
  }

  _rejectExtPendingForSocket(socket) {
    for (const [id, pending] of this._extPending) {
      if (pending.socket !== socket) continue;
      clearTimeout(pending.timer);
      this._extPending.delete(id);
      pending.reject(this._makeExtError(
        'Bridge topology changed before the extension request completed',
        'bridge_topology_changed',
        true,
      ));
    }
  }

  // --------------------------------------------------------------------------
  // Reconnect
  // --------------------------------------------------------------------------

  _scheduleReconnect() {
    if (this._intentionalClose) return;
    if (this._reconnectTimer) return;

    this._reconnectAttemptCount += 1;
    const jitter = Math.random() * 500;
    const delay = Math.min(this._reconnectDelay + jitter, MCP_RECONNECT_MAX_MS);
    this._status = 'reconnecting';
    this._nextReconnectAt = this._timestamp(Date.now() + delay);
    this._persistState({ status: 'reconnecting' });
    this._scheduleReconnectAlarm(delay);

    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this._reconnectDelay = Math.min(this._reconnectDelay * 1.5, MCP_RECONNECT_MAX_MS);
      this.connect();
    }, delay);
  }

  _sanitizeCloseReason(value) {
    if (value === undefined || value === null) return '';
    const text = String(value).slice(0, MCP_CLOSE_REASON_MAX_LENGTH);
    // The daemon's close reasons are a closed set of four literals, but the
    // reason is peer-controlled text that lands in persisted diagnostics, so
    // anything credential-shaped is dropped rather than echoed.
    if (text.includes('fsb-auth.')) return '';
    return text.replace(/[^A-Za-z0-9 ._:-]/g, '');
  }

  _describeSocketClose(code, reason, priorReason) {
    if (priorReason === 'keepalive_timeout') return 'keepalive_timeout';
    const base = priorReason === 'socket_error' ? 'socket_error' : 'socket_close';
    if (code === null) return base;
    return reason ? `${base}_${code}:${reason}` : `${base}_${code}`;
  }

  _timestamp(time = Date.now()) {
    return new Date(time).toISOString();
  }

  _persistState(patch = {}) {
    if (typeof chrome === 'undefined' || !chrome.storage?.session || typeof chrome.storage.session.set !== 'function') return;

    const state = {
      ...this.getState(),
      ...patch,
      updatedAt: this._timestamp()
    };

    try {
      const result = chrome.storage.session.set({ [MCP_BRIDGE_STATE_KEY]: state });
      if (result && typeof result.catch === 'function') {
        result.catch((err) => {
          console.warn('[FSB MCP Bridge] Failed to persist bridge state:', err.message || String(err));
        });
      }
    } catch (err) {
      console.warn('[FSB MCP Bridge] Failed to persist bridge state:', err.message || String(err));
    }
  }

  _clearReconnectAlarm() {
    const alarms = typeof chrome !== 'undefined' ? chrome.alarms : null;
    if (!alarms || typeof alarms.clear !== 'function') return;

    try {
      const result = alarms.clear(MCP_RECONNECT_ALARM);
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch (err) {
      // Alarm cleanup is best-effort; reconnect state remains authoritative.
    }
  }

  _scheduleReconnectAlarm(delayMs) {
    const alarms = typeof chrome !== 'undefined' ? chrome.alarms : null;
    if (!alarms || typeof alarms.create !== 'function') return;

    try {
      // delayInMinutes sits at the alarms floor rather than tracking the
      // in-memory delay, which never exceeds it. periodInMinutes is what makes
      // this a backstop: onopen clears this alarm on every cycle, so a one-shot
      // wake is lost the moment an upgrade succeeds and is then refused --
      // exactly the state that needs a wake.
      const result = alarms.create(MCP_RECONNECT_ALARM, {
        delayInMinutes: 0.5,
        periodInMinutes: 1,
      });
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch (err) {
      // The in-memory timer still retries while the service worker is alive.
    }
  }

  /**
   * Safari only. Safari ends an idle extension's service worker within a
   * minute of each wake and on its own wakes it again only every few minutes,
   * so a connected bridge was gone for most of an idle stretch and calls from
   * an agent failed at once. While connected, the reconnect alarm stays armed
   * every 30 seconds instead of being cleared, so a wake lands soon after
   * Safari ends the worker. Its handler's connect() does nothing while the
   * socket is open. disconnect() still clears it.
   */
  _scheduleSafariWakeBeat() {
    const alarms = typeof chrome !== 'undefined' ? chrome.alarms : null;
    if (!alarms || typeof alarms.create !== 'function') return;

    try {
      const result = alarms.create(MCP_RECONNECT_ALARM, {
        delayInMinutes: 0.5,
        periodInMinutes: 0.5,
      });
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch (err) {
      // Best-effort: Safari's own wakes still reconnect the bridge.
    }
  }

  // --------------------------------------------------------------------------
  // Keepalive
  // --------------------------------------------------------------------------

  // --------------------------------------------------------------------------
  // Transport selection (Safari). Every method here is a no-op on Chrome.
  // --------------------------------------------------------------------------

  _isSafari() {
    const p = globalThis.FsbPlatform;
    return !!(p && p.id === 'safari');
  }

  _pingIntervalMs() {
    return this._isSafari() ? MCP_PING_INTERVAL_SAFARI_MS : MCP_PING_INTERVAL_MS;
  }

  /**
   * Is a recorded decision still in force?
   *
   * SHARED BY _transportPlan() AND _recordTransportOutcome() ON PURPOSE. When
   * these two disagreed about what 'pinned' meant, an expired native pin was
   * unreachable in one direction and permanent in the other: the plan reverted
   * to ws while the recorder still saw decided === 'native' and refused to
   * score the failure, so the probe could never re-pin and the bridge retried
   * a transport that cannot work, forever.
   */
  _policyIsFresh(policy) {
    return !!(policy && policy.decidedAt &&
      (Date.now() - policy.decidedAt) < MCP_TRANSPORT_POLICY_TTL_MS);
  }

  /**
   * Synchronous. Reads the memoized policy only -- connect() guarantees
   * hydration already ran (see the _policyHydrating deferral).
   */
  _transportPlan() {
    if (!this._isSafari()) return 'ws';
    const policy = this._transportPolicy;
    if (!policy) return 'ws';
    if (policy.override === 'ws' || policy.override === 'native') return policy.override;
    if (policy.decided === 'native' || policy.decided === 'ws') {
      if (this._policyIsFresh(policy)) return policy.decided;
    }
    return 'ws';
  }

  /**
   * @param {string[]|null} protocols - pairing subprotocols. The native
   *   transport has no subprotocol channel, so a native socket always connects
   *   unpaired; Safari has no native host to mint a pairing code anyway.
   */
  _createSocket(protocols) {
    const plan = this._transportPlan();
    this._activeTransport = plan;
    if (plan === 'native' && typeof globalThis.FsbNativeBridgeSocket === 'function') {
      return new globalThis.FsbNativeBridgeSocket({ url: MCP_BRIDGE_URL });
    }
    this._activeTransport = 'ws';
    return protocols
      ? new WebSocket(MCP_BRIDGE_URL, protocols)
      : new WebSocket(MCP_BRIDGE_URL);
  }

  _classifyWsFailure(err) {
    if (err && err.name === 'SecurityError') return 'security';
    const msg = (err && err.message) ? String(err.message).toLowerCase() : '';
    if (msg.indexOf('content security policy') !== -1 || msg.indexOf('insecure') !== -1) return 'security';
    return 'construct_throw';
  }

  _hydrateTransportPolicy() {
    if (!this._isSafari()) return Promise.resolve(null);
    if (this._transportPolicy) return Promise.resolve(this._transportPolicy);

    const storage = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) || null;
    if (!storage || typeof storage.get !== 'function') {
      this._transportPolicy = { decided: null, wsAttempts: 0 };
      return Promise.resolve(this._transportPolicy);
    }

    const read = new Promise((resolve) => {
      try {
        const out = storage.get([MCP_TRANSPORT_POLICY_KEY, MCP_TRANSPORT_OVERRIDE_KEY], (data) => resolve(data || {}));
        if (out && typeof out.then === 'function') out.then((d) => resolve(d || {}), () => resolve({}));
      } catch (_e) { resolve({}); }
    });

    // Hard timeout so a wedged storage read can never hang the bridge.
    const guarded = Promise.race([
      read,
      new Promise((resolve) => setTimeout(() => resolve({}), MCP_POLICY_HYDRATE_TIMEOUT_MS))
    ]);

    this._policyHydrating = guarded.then((data) => {
      const stored = data[MCP_TRANSPORT_POLICY_KEY] || {};
      this._transportPolicy = {
        decided: stored.decided || null,
        decidedAt: stored.decidedAt || 0,
        wsAttempts: stored.wsAttempts || 0,
        override: data[MCP_TRANSPORT_OVERRIDE_KEY] || null
      };
      this._policyHydrating = null;
      return this._transportPolicy;
    }, () => {
      this._transportPolicy = { decided: null, wsAttempts: 0 };
      this._policyHydrating = null;
      return this._transportPolicy;
    });

    return this._policyHydrating;
  }

  _persistTransportPolicy() {
    const storage = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) || null;
    if (!storage || typeof storage.set !== 'function' || !this._transportPolicy) return;
    try {
      const payload = {};
      payload[MCP_TRANSPORT_POLICY_KEY] = {
        decided: this._transportPolicy.decided,
        decidedAt: this._transportPolicy.decidedAt || 0,
        wsAttempts: this._transportPolicy.wsAttempts || 0
      };
      const r = storage.set(payload);
      if (r && typeof r.catch === 'function') r.catch(() => {});
    } catch (_e) { /* best effort */ }
  }

  /**
   * Two-strikes-then-pin, with one deliberate asymmetry: the pin is sticky in
   * ONE direction only. A native failure never re-enables ws (it just feeds the
   * normal backoff), because flapping between transports would turn a plain
   * server outage into an unreadable reconnect storm.
   */
  _recordTransportOutcome(kind, detail) {
    if (!this._isSafari() || !this._transportPolicy) return;
    const policy = this._transportPolicy;

    if (kind === 'open') {
      if (this._activeTransport === 'ws') {
        // Renew on EVERY successful open, not just the first. A pin that is
        // never refreshed ages out while the transport is demonstrably
        // working, and the next two-failure window -- a plain server restart
        // -- then demotes it.
        const firstTime = policy.decided !== 'ws';
        policy.decided = 'ws';
        policy.decidedAt = Date.now();
        policy.wsAttempts = 0;
        this._persistTransportPolicy();
        if (firstTime) {
          console.log('[FSB MCP Bridge] direct ws://localhost:7225 works on this browser; pinning transport=ws');
        }
      } else if (this._activeTransport === 'native' && policy.decided !== 'native') {
        policy.decided = 'native';
        policy.decidedAt = Date.now();
        this._persistTransportPolicy();
      }
      return;
    }

    // Only a LIVE pin suppresses scoring, in EITHER direction. Once a pin ages
    // out, _transportPlan() re-probes ws and those attempts have to be scored
    // or the expired pin can never be renewed. While a ws pin is still live,
    // though, a failure means the SERVER went away -- ws is already proven on
    // this browser -- so scoring it would let a plain server restart demote a
    // working transport for the whole TTL.
    if (this._activeTransport !== 'ws') return;
    if (policy.decided === 'native' && this._policyIsFresh(policy)) return;
    if (policy.decided === 'ws' && this._policyIsFresh(policy)) return;

    // An expired native pin means _transportPlan() has already gone back to
    // probing ws. Clear it so the probe starts from zero instead of inheriting
    // the attempt count that pinned it last time, which would re-pin on the
    // first failure rather than the documented two.
    if (policy.decided === 'native') {
      policy.decided = null;
      policy.decidedAt = 0;
      policy.wsAttempts = 0;
    }

    policy.wsAttempts = (policy.wsAttempts || 0) + (detail === 'security' ? MCP_WS_PROBE_MAX_ATTEMPTS : 1);
    if (policy.wsAttempts >= MCP_WS_PROBE_MAX_ATTEMPTS) {
      policy.decided = 'native';
      policy.decidedAt = Date.now();
      console.log('[FSB MCP Bridge] direct WebSocket unavailable (' + (detail || 'unknown') +
        '); pinning transport=native -- the container app will hold ws://localhost:7225');
    }
    this._persistTransportPolicy();
  }

  _startPing() {
    this._stopPing();
    if (this._delegationHeartbeatOwners.size > 0) return;
    this._lastPongAt = null;
    this._unansweredPings = 0;
    this._pingTimer = setInterval(() => {
      const socket = this._ws;
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      if (this._unansweredPings >= MCP_PING_MISS_LIMIT) {
        // The peer has ignored MCP_PING_MISS_LIMIT consecutive pings. A socket
        // that still reads OPEN but answers nothing is what makes connect()
        // no-op forever at its readyState guard, so hand the existing
        // onclose -> _scheduleReconnect path a real close rather than adding
        // another timer to watch this one.
        this._lastDisconnectReason = 'keepalive_timeout';
        try { socket.close(); } catch (_error) { /* the grace timer below still runs onclose */ }
        setTimeout(() => {
          // onclose clears _ws, so still owning the socket means it has not run.
          // When the real close arrives later it finds a stale socket and only
          // settles that socket's leftovers.
          if (this._ws !== socket || typeof socket.onclose !== 'function') return;
          socket.onclose();
        }, MCP_KEEPALIVE_CLOSE_GRACE_MS);
        return;
      }
      this._unansweredPings += 1;
      socket.send(JSON.stringify({ type: 'mcp:ping', ts: Date.now() }));
      this._sendExtensionState().catch(() => {});
    }, this._pingIntervalMs());
  }

  _stopPing() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _isValidDelegationHeartbeatOwner(ownerId) {
    return typeof ownerId === 'string'
      && ownerId.length > 0
      && ownerId.length <= 200
      && ownerId.trim() === ownerId;
  }

  _isValidDelegationHeartbeatNonce(nonce) {
    return typeof nonce === 'string'
      && nonce.length >= DELEGATION_HEARTBEAT_NONCE_MIN_LENGTH
      && nonce.length <= DELEGATION_HEARTBEAT_NONCE_MAX_LENGTH
      && DELEGATION_HEARTBEAT_NONCE_PATTERN.test(nonce);
  }

  _mintDelegationHeartbeatNonce() {
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '');
    }
    this._delegationHeartbeatNonceCounter += 1;
    const entropy = Math.random().toString(36).slice(2);
    return `${Date.now().toString(36)}_${this._delegationHeartbeatNonceCounter.toString(36)}_${entropy}`
      .padEnd(DELEGATION_HEARTBEAT_NONCE_MIN_LENGTH, '0')
      .slice(0, DELEGATION_HEARTBEAT_NONCE_MAX_LENGTH);
  }

  getDelegationConnectionSnapshot() {
    return {
      state: this._delegationConnectionState,
      consecutiveMisses: this._delegationHeartbeatConsecutiveMisses,
      lastAckAt: this._delegationHeartbeatLastAckAt,
    };
  }

  addDelegationConnectionObserver(observer) {
    if (typeof observer !== 'function') {
      throw new TypeError('Delegation connection observer must be a function');
    }
    this._delegationConnectionObservers.push(observer);
    let removed = false;
    return () => {
      if (removed) return false;
      removed = true;
      const index = this._delegationConnectionObservers.indexOf(observer);
      if (index === -1) return false;
      this._delegationConnectionObservers.splice(index, 1);
      return true;
    };
  }

  _notifyDelegationConnectionObservers() {
    const snapshot = Object.freeze(this.getDelegationConnectionSnapshot());
    for (const observer of [...this._delegationConnectionObservers]) {
      try {
        const pending = observer(snapshot);
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch (_error) { /* observer isolation */ }
    }
  }

  retainDelegationHeartbeat(ownerId) {
    if (!this._isValidDelegationHeartbeatOwner(ownerId)) return false;
    if (this._delegationHeartbeatOwners.has(ownerId)) return false;
    const wasEmpty = this._delegationHeartbeatOwners.size === 0;
    this._delegationHeartbeatOwners.add(ownerId);
    if (wasEmpty) {
      this._stopPing();
      this._delegationHeartbeatNonce = null;
      this._delegationHeartbeatConsecutiveMisses = 0;
      this._delegationConnectionState = this._connected ? 'connected' : 'disconnected';
      this._startDelegationHeartbeat();
      this._persistState();
    }
    return true;
  }

  releaseDelegationHeartbeat(ownerId) {
    if (!this._isValidDelegationHeartbeatOwner(ownerId)) return false;
    if (!this._delegationHeartbeatOwners.delete(ownerId)) return false;
    if (this._delegationHeartbeatOwners.size === 0) {
      this._stopDelegationHeartbeat();
      this._delegationHeartbeatConsecutiveMisses = 0;
      this._delegationConnectionState = this._connected ? 'connected' : 'disconnected';
      if (this._connected) this._startPing();
      this._persistState();
    }
    return true;
  }

  _startDelegationHeartbeat() {
    if (this._delegationHeartbeatTimer || this._delegationHeartbeatOwners.size === 0) return;
    this._delegationHeartbeatTimer = setInterval(
      () => this._delegationHeartbeatTick(),
      DELEGATION_HEARTBEAT_INTERVAL_MS,
    );
  }

  _stopDelegationHeartbeat() {
    if (this._delegationHeartbeatTimer) {
      clearInterval(this._delegationHeartbeatTimer);
      this._delegationHeartbeatTimer = null;
    }
    this._delegationHeartbeatNonce = null;
  }

  _delegationHeartbeatTick() {
    if (this._delegationHeartbeatOwners.size === 0) {
      this._stopDelegationHeartbeat();
      return;
    }
    if (this._delegationHeartbeatNonce !== null) {
      this._delegationHeartbeatConsecutiveMisses += 1;
      this._delegationHeartbeatNonce = null;
      if (this._delegationHeartbeatConsecutiveMisses >= DELEGATION_HEARTBEAT_MISS_LIMIT) {
        if (this._delegationConnectionState !== 'disconnected') {
          this._delegationConnectionState = 'disconnected';
          this._notifyDelegationConnectionObservers();
        }
      }
      this._persistState();
    }
    if (!this._ws || this._ws.readyState !== WebSocket.OPEN) return;

    const nonce = this._mintDelegationHeartbeatNonce();
    if (!this._isValidDelegationHeartbeatNonce(nonce)) return;
    this._delegationHeartbeatNonce = nonce;
    try {
      this._ws.send(JSON.stringify({ type: 'mcp:ping', ts: Date.now(), nonce }));
    } catch (_error) {
      // The outstanding nonce is counted as missed on the next heartbeat.
    }
  }

  _handleDelegationHeartbeatPong(msg) {
    if (!this._isPlainRecord(msg)) return;
    const keys = Object.keys(msg).sort();
    if (keys.length !== 3 || keys[0] !== 'nonce' || keys[1] !== 'ts' || keys[2] !== 'type') return;
    if (msg.type !== 'mcp:pong' || !Number.isSafeInteger(msg.ts) || msg.ts < 0) return;
    if (!this._isValidDelegationHeartbeatNonce(msg.nonce)) return;
    if (msg.nonce !== this._delegationHeartbeatNonce) return;

    this._delegationHeartbeatNonce = null;
    this._delegationHeartbeatConsecutiveMisses = 0;
    this._delegationHeartbeatLastAckAt = Date.now();
    const wasDisconnected = this._delegationConnectionState !== 'connected';
    this._delegationConnectionState = 'connected';
    if (wasDisconnected) this._notifyDelegationConnectionObservers();
    this._persistState();
  }

  /**
   * Liveness bookkeeping for any daemon pong, in both the nonce-free two-key
   * shape the ordinary keepalive gets back and the three-key acknowledged
   * shape. This is liveness only -- acknowledging a specific beat stays in
   * _handleDelegationHeartbeatPong and still requires the exact nonce.
   */
  _notePongFrame(msg) {
    if (!this._isPlainRecord(msg) || msg.type !== 'mcp:pong') return;
    if (!Number.isSafeInteger(msg.ts) || msg.ts < 0) return;
    const keys = Object.keys(msg).sort();
    const plain = keys.length === 2 && keys[0] === 'ts' && keys[1] === 'type';
    const acknowledged = keys.length === 3
      && keys[0] === 'nonce' && keys[1] === 'ts' && keys[2] === 'type';
    if (!plain && !acknowledged) return;
    this._lastPongAt = Date.now();
    this._unansweredPings = 0;
    // A completed round trip is the only evidence that this socket was
    // accepted rather than refused microseconds after the upgrade.
    this._authRefusalStreak = 0;
  }

  // --------------------------------------------------------------------------
  // Message handling
  // --------------------------------------------------------------------------

  setInboundAuthorityReady(ready) {
    this._inboundAuthorityReady = ready === true;
    return this._inboundAuthorityReady;
  }

  isInboundAuthorityReady() {
    return this._inboundAuthorityReady === true;
  }

  setDelegationAuthorityReady(ready) {
    this._delegationAuthorityReady = ready === true;
    return this._delegationAuthorityReady;
  }

  isDelegationAuthorityReady() {
    return this._delegationAuthorityReady === true;
  }

  _isDelegationScopedInbound(type, payload) {
    if (type === 'agent:register'
        && payload
        && typeof payload === 'object'
        && Object.prototype.hasOwnProperty.call(payload, 'delegationId')) {
      return true;
    }
    const agentId = payload
      && typeof payload === 'object'
      && Object.prototype.hasOwnProperty.call(payload, 'agentId')
      && typeof payload.agentId === 'string'
      ? payload.agentId
      : null;
    if (!agentId) return false;
    const registry = globalThis.fsbAgentRegistryInstance;
    if (!registry || typeof registry.listDelegationMappings !== 'function') return true;
    let mappings;
    try {
      mappings = registry.listDelegationMappings();
    } catch (_error) {
      return true;
    }
    if (!Array.isArray(mappings) || mappings.length > 64) return true;
    const delegationIds = new Set();
    const agentIds = new Set();
    let mapped = false;
    for (const row of mappings) {
      if (!row
          || typeof row !== 'object'
          || Array.isArray(row)
          || Object.keys(row).length !== 2
          || !Object.prototype.hasOwnProperty.call(row, 'delegationId')
          || !Object.prototype.hasOwnProperty.call(row, 'agentId')
          || typeof row.delegationId !== 'string'
          || !MCP_DELEGATION_ID_PATTERN.test(row.delegationId)
          || typeof row.agentId !== 'string'
          || row.agentId.length === 0
          || row.agentId.length > 128
          || delegationIds.has(row.delegationId)
          || agentIds.has(row.agentId)) {
        return true;
      }
      delegationIds.add(row.delegationId);
      agentIds.add(row.agentId);
      if (row.agentId === agentId) mapped = true;
    }
    return mapped;
  }

  _send(data) {
    if (this._ws && this._ws.readyState === WebSocket.OPEN) {
      const safe = this._scrubSecrets(data);
      this._ws.send(typeof safe === 'string' ? safe : JSON.stringify(safe));
    }
  }

  // Every secret value FSB filled into a tab (a password, a one-time code,
  // a card number or security code) is left out of what goes back to the
  // MCP server, whichever field or node holds it by then
  // (vault/secret-registry.js). An MCP frame is not tied to one tab, so
  // every live value counts; the frame's own id, type and method are left
  // as they are (scrubFrame).
  _scrubSecrets(value) {
    const registry = typeof globalThis !== 'undefined' ? globalThis.fsbSecretRegistry : null;
    if (registry && typeof registry.scrubFrame === 'function') return registry.scrubFrame(value);
    return registry && typeof registry.scrub === 'function' ? registry.scrub(null, value) : value;
  }

  async _hydrateFocus() {
    try {
      if (typeof chrome === 'undefined' || !chrome.storage?.session || typeof chrome.storage.session.get !== 'function') return;
      const stored = await chrome.storage.session.get(MCP_BROWSER_FOCUS_KEY);
      const value = stored ? stored[MCP_BROWSER_FOCUS_KEY] : null;
      if (Number.isSafeInteger(value) && value > 0 && (this._focusedAt === null || value > this._focusedAt)) {
        this._focusedAt = value;
      }
    } catch (_error) { /* no session storage: focus starts unknown */ }
  }

  /**
   * When a window of this browser last had focus, or null if never seen.
   * Sampled when the state frame is sent (on connect and on every keepalive),
   * not from a focus listener: a listener would wake the service worker on
   * every window switch, and Safari does not deliver one reliably.
   */
  async _readFocusedAt() {
    try { await this._focusHydrating; } catch (_error) { /* starts unknown */ }
    try {
      if (typeof chrome !== 'undefined' && chrome.windows && typeof chrome.windows.getLastFocused === 'function') {
        const lastFocused = await chrome.windows.getLastFocused();
        if (lastFocused && lastFocused.focused === true) {
          this._focusedAt = Date.now();
          if (chrome.storage?.session && typeof chrome.storage.session.set === 'function') {
            Promise.resolve(chrome.storage.session.set({ [MCP_BROWSER_FOCUS_KEY]: this._focusedAt })).catch(() => {});
          }
        }
      }
    } catch (_error) { /* no window to ask: the last known time stands */ }
    return this._focusedAt;
  }

  async _sendExtensionState() {
    if (typeof getMcpAttachmentMetadata !== 'function') return;
    const [attachment, focusedAt] = await Promise.all([getMcpAttachmentMetadata(), this._readFocusedAt()]);
    this._send({ type: 'mcp:extension-state', ...attachment, connectedAt: this._lastConnectedAt || null, focusedAt });
  }

  _sendResult(id, payload) {
    // Native messaging has a per-message ceiling that a plain WebSocket does
    // not, and FSB routinely exceeds it (read_page full:true, get_dom_snapshot
    // with a large max_elements). Chunking removes the cap but not the cost, so
    // refuse oversized results with something the model can act on.
    //
    // softPayloadLimit is an own property of the native transport and undefined
    // on a real WebSocket, so this needs no platform branch. Truncating is NOT
    // an option: a truncated JSON string is unparseable at the far end.
    const cap = this._ws && this._ws.softPayloadLimit;
    if (cap) {
      const raw = JSON.stringify({ id, type: 'mcp:result', payload });
      // UTF-8 bytes, not UTF-16 units: cap is a byte budget, and a CJK or
      // emoji-heavy result runs up to 3x its character count. Constructed
      // inline rather than at module scope -- this branch is unreachable on
      // Chrome (softPayloadLimit is undefined on a real WebSocket), and the
      // Node test sandbox has no TextEncoder until a case opts into one.
      const size = new TextEncoder().encode(raw).length;
      if (size > cap) {
        this._sendError(id,
          'payload_too_large: result is ' + size + ' bytes, over this transport\'s ' + cap +
          ' byte limit. Retry with a narrower selector or a smaller max_elements.');
        return;
      }
    }
    this._send({ id, type: 'mcp:result', payload });
  }

  _sendError(id, error) {
    this._send({ id, type: 'mcp:error', payload: { success: false, error } });
  }

  _sendProgress(id, progressData) {
    this._send({ id, type: 'mcp:progress', payload: progressData });
  }

  async _handleMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    // Reverse-channel responses/events are correlated independently from
    // inbound MCP commands and must never reach the MCP dispatcher.
    if (msg && (msg.type === 'ext:event' || msg.type === 'ext:response')) {
      this._handleExtFrame(msg);
      return;
    }

    if (msg.type === 'mcp:pong') {
      this._notePongFrame(msg);
      this._handleDelegationHeartbeatPong(msg);
      return;
    }

    const { id, type, payload } = msg;
    if (!id || !type) return;

    // Where this call's time goes (fsbMcpStageTimings in
    // ws/mcp-tool-dispatcher.js): names and milliseconds, kept in memory.
    let callClock = null;
    try { callClock = globalThis.fsbMcpStageTimings?.startCall?.(payload) || null; } catch (_error) { callClock = null; }
    let repliedMs = null;

    const recorder = (typeof globalThis !== 'undefined') ? globalThis.fsbMcpSessionRecorder : null;
    const recordingIdentity = payload && typeof payload.agentId === 'string' &&
      typeof payload.recordingRunId === 'string' && typeof payload.recordingCallId === 'string'
      ? {
          agentId: payload.agentId,
          recordingRunId: payload.recordingRunId,
          recordingCallId: payload.recordingCallId,
          client: typeof globalThis.resolveMcpClientLabel === 'function'
            ? globalThis.resolveMcpClientLabel(payload)
            : 'unknown',
          task: type,
          taskSource: 'tool',
          tool: typeof payload.tool === 'string' ? payload.tool : type
        }
      : null;
    if (recordingIdentity && recorder && typeof recorder.beginCall === 'function') {
      try {
        Promise.resolve(recorder.beginCall(recordingIdentity, payload.recordingLeaseMs))
          .catch(function () { /* recording never gates routing */ });
      } catch (_error) { /* recording never gates routing */ }
    }

    const accounting = globalThis.fsbTaskTokens;
    let accountingCall;
    let accountingResult;
    const countCall = accounting && payload?.agentId && type.startsWith('mcp:') &&
      !['mcp:task-accounting','mcp:start-visual-session','mcp:end-visual-session','mcp:get-task-snapshot'].includes(type);
    if (countCall) {
      const delegate = payload.accountingDelegation;
      const explicit = delegate || payload.accountingTask;
      const scope = delegate ? 'delegate:'+delegate : explicit ? 'client:'+explicit : 'agent:'+(payload.accountingAgent || payload.agentId);
      const tool = payload.accountingTool || payload.tool || type.slice(4).replace(/-/g,'_');
      const {agentId, accountingAgent, recordingRunId, recordingCallId, connectionId, ownershipToken,
        recordingLeaseMs, visualSession, accountingTask, accountingCall:logicalCall, accountingDelegation, accountingTool, ...args} = payload;
      accountingCall = await accounting.begin({scope, explicit:!!explicit, tool,
        client:globalThis.resolveMcpClientLabel?.(payload), callId:logicalCall || recordingCallId || id,
        args:payload.params ?? args, lease:recordingLeaseMs});
    }
    callClock?.lap('ledgerBegin');
    let dispatchError;
    try {
      const result = await this._routeMessage(type, payload || {}, id);
      accountingResult = result;
      callClock?.lap('route');
      this._sendResult(id, { success: true, ...result });
    } catch (err) {
      dispatchError = err;
      callClock?.lap('route');
      this._sendError(id, err.message || 'Unknown error');
    } finally {
      if (callClock) {
        callClock.lap('reply');
        repliedMs = callClock.total();
      }
      globalThis.FsbFailureClassifier?.mcp(type, payload, accountingResult ?? dispatchError, !accountingResult && !!dispatchError);
      if (accountingCall) {
        const status = {complete_task:'completed',partial_task:'partial',fail_task:'failed'}[payload.tool];
        await accounting.end(accountingCall,accountingResult,type === 'mcp:task-status' && !!status && accountingResult?.status === status);
      }
      callClock?.lap('ledgerEnd');
      if (recordingIdentity && recorder && typeof recorder.endCall === 'function') {
        try { await recorder.endCall(recordingIdentity); } catch (_error) { /* recording never gates routing */ }
      }
      if (callClock) {
        callClock.lap('recorderEnd');
        // replied: until the answer left. total: until the bookkeeping after it was done.
        globalThis.fsbMcpStageTimings?.record?.('call', typeof payload.tool === 'string' ? payload.tool : type,
          { ...callClock.stages, replied: repliedMs, total: callClock.total() }, { failed: !!dispatchError });
      }
    }
  }

  /**
   * Route an MCP message type to the appropriate extension handler.
   * Returns the result payload.
   */
  async _routeMessage(type, payload, id) {
    if (type !== 'system:client-inventory' && this._inboundAuthorityReady !== true) {
      throw new Error('mcp_authority_not_ready');
    }
    if (this._delegationAuthorityReady !== true
        && this._isDelegationScopedInbound(type, payload)) {
      if (globalThis.FsbPlatform?.caps?.delegation === false) return globalThis.FsbPlatform.delegationUnavailable();
      throw new Error('delegation_authority_not_ready');
    }
    // Toolbar icon: report what KIND of work is starting. Presentation-only and
    // fully guarded -- it must never gate, delay or fail a tool.
    this._noteIconActivity(type, payload);
    switch (type) {
      case 'system:client-inventory': {
        if (!isPlainMcpClientInventory(payload && payload.platforms)) {
          throw new Error('Invalid MCP client inventory payload');
        }
        const providers = globalThis.FsbMcpAgentProviders;
        if (!providers || typeof providers.replaceInstalled !== 'function') {
          throw new Error('MCP client inventory storage unavailable');
        }
        await providers.replaceInstalled(payload.platforms);
        return { accepted: true };
      }

      // Phase 240/246 agent lifecycle handshake. Server opens every connection
      // with agent:register; without these cases the switch's default throws
      // "Unknown MCP message type" and every subsequent tool rejects.
      case 'agent:register':
      case 'agent:release':
      case 'agent:status':
        return dispatchMcpMessageRoute({ type, payload, client: this, mcpMsgId: id });

      case 'mcp:get-tabs':
        return dispatchMcpMessageRoute({ type, payload, client: this, mcpMsgId: id });

      case 'mcp:get-diagnostics':
        return dispatchMcpMessageRoute({ type, payload, client: this, mcpMsgId: id });

      case 'mcp:get-dom':
        return dispatchMcpMessageRoute({ type, payload, client: this, mcpMsgId: id });

      case 'mcp:read-page':
        return dispatchMcpMessageRoute({ type, payload, client: this, mcpMsgId: id });

      case 'mcp:capture-screenshot':
        return dispatchMcpMessageRoute({ type, payload, client: this, mcpMsgId: id });

      case 'mcp:stop-trigger':
      case 'mcp:get-trigger-status':
      case 'mcp:list-triggers':
        return dispatchMcpMessageRoute({ type, payload, client: this, mcpMsgId: id });

      // Phase 66.1 (D-06): the settings tool. Dispatcher-owned routes; the
      // delegated-write refusal runs in handleSetSettingMessageRoute (D-20).
      case 'mcp:get-settings':
      case 'mcp:set-setting':
        return dispatchMcpMessageRoute({ type, payload, client: this, mcpMsgId: id });

      case 'mcp:trigger':
        return this._handleTrigger(payload, id);

      case 'mcp:start-visual-session':
        return this._handleStartVisualSession(payload);

      case 'mcp:end-visual-session':
        return this._handleEndVisualSession(payload);

      case 'mcp:task-accounting':
        await globalThis.fsbTaskTokens?.complete('client:'+payload.taskId,payload.taskType,payload.usage,
          payload.includedChildren || []);
        return {accepted:true};

      case 'mcp:task-status': {
        const taskParams = (payload.params && typeof payload.params === 'object')
          ? { ...payload.params }
          : {};
        // The dispatcher ownership gate consumes camelCase tabId while the
        // public MCP schema remains snake_case tab_id.
        if (Number.isFinite(taskParams.tab_id) && !Number.isFinite(taskParams.tabId)) {
          taskParams.tabId = taskParams.tab_id;
        }
        return dispatchMcpToolRoute({
          tool: payload.tool,
          params: taskParams,
          client: this,
          payload
        });
      }

      case 'mcp:execute-action':
        return this._handleExecuteAction(payload);

      case 'mcp:start-automation':
        return this._handleStartAutomation(payload, id);

      // Phase 239 plan 03 -- D-05 SW-wake snapshot lookup route.
      // Server-side autopilot.ts run_task catches Bridge disconnected and asks
      // the extension (after reconnect) for the persisted snapshot so the tool
      // can resolve with sw_evicted: true + partial_state.
      // Correlation key is `agentId` (per the <interfaces> block at top of plan).
      case 'mcp:get-task-snapshot':
        return this._handleGetTaskSnapshot(payload, id);

      case 'mcp:stop-automation':
        return this._handleStopAutomation(payload);

      case 'mcp:get-status':
        return this._handleGetStatus(payload);

      case 'mcp:get-config':
        return this._handleGetConfig();

      case 'mcp:get-site-guides':
        return this._handleGetSiteGuides(payload);

      case 'mcp:get-page-snapshot':
        return this._handleGetPageSnapshot(payload);

      case 'mcp:get-memory':
        return this._handleGetMemory(payload);

      case 'mcp:list-sessions':
        return this._handleListSessions(payload);

      case 'mcp:get-session':
        return this._handleGetSession(payload);

      case 'mcp:get-session-replay':
        return this._handleGetSessionReplay(payload);

      case 'mcp:replay-session':
        return this._handleReplaySessionRequest(payload);

      case 'mcp:get-logs':
        return this._handleGetLogs(payload);

      case 'mcp:search-memory':
        return this._handleSearchMemory(payload);

      // Capability surface (Phase 28) -- thin pass-throughs into the dispatcher;
      // origin/tab resolution lives in the dispatcher handlers, not here.
      case 'mcp:capabilities-search':
        return this._handleCapabilitiesSearch(payload);

      case 'mcp:capabilities-invoke':
        return this._handleCapabilitiesInvoke(payload);

      // Phase 31 DISC-01: the user-initiated discovery trigger. Thin pass-through --
      // the authoritative origin/tabId resolution + the consent-gated capture session
      // run in the dispatcher handler, NOT here. Internal control surface (out of
      // TOOL_REGISTRY, INV-01).
      case 'mcp:capabilities-discover':
        return this._handleCapabilitiesDiscover(payload);

      case 'mcp:create-agent':
        return this._handleAgentAction('createAgent', payload);

      case 'mcp:list-agents':
        return this._handleAgentAction('listAgents', payload);

      case 'mcp:run-agent':
        return this._handleAgentAction('runAgent', payload);

      case 'mcp:stop-agent':
        return this._handleAgentAction('stopAgent', payload);

      case 'mcp:delete-agent':
        return this._handleAgentAction('deleteAgent', payload);

      case 'mcp:toggle-agent':
        return this._handleAgentAction('toggleAgent', payload);

      case 'mcp:get-agent-stats':
        return this._handleAgentAction('getAgentStats', payload);

      case 'mcp:get-agent-history':
        return this._handleAgentAction('getAgentHistory', payload);

      // Vault tools (Phase 195) -- secrets never cross WebSocket
      case 'mcp:list-credentials':
        return this._handleListCredentials();

      case 'mcp:fill-credential':
        return this._handleFillCredential(payload);

      case 'mcp:list-payments':
        return this._handleListPayments();

      case 'mcp:use-payment-method':
        return this._handleUsePaymentMethod(payload);

      default:
        await this._recordUnsupportedMcpMessage(type, payload);
        throw new Error('Unknown MCP message type: ' + type);
    }
  }

  // --------------------------------------------------------------------------
  // Handler implementations
  // Uses background.js functions directly (same service worker scope via importScripts)
  // --------------------------------------------------------------------------

  async _getActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab;
  }

  /**
   * Send message to content script using background.js's sendMessageWithRetry.
   * This ensures content scripts are injected before sending, handling the
   * MV3 content script lifecycle properly.
   */
  async _sendToContentScript(tabId, message) {
    const deliveryDeadline = Date.now() + 12000;
    if (message.action === 'executeAction') message._fsbDeadlineAt = deliveryDeadline;
    const isAction = message.action === 'executeAction';
    const isSheet = isAction && ['fillsheet', 'readsheet', 'fill_sheet', 'read_sheet'].includes(message.tool);
    // scanLoginFields (the vault reading a sign-in page) changes nothing.
    const isMutation = isAction && !['readsheet', 'read_sheet', 'scanLoginFields'].includes(message.tool);
    let dispatched = false;
    let settled = false;
    let timer;
    let resolveTimeout;
    const uncertainResult = () => ({ success: false, outcome: isMutation ? 'unknown' : 'failed',
      mayHaveExecuted: isMutation, errorCode: 'PAGE_UNRESPONSIVE',
      error: 'The page did not answer. Inspect its state before retrying.' });
    // An answer that is not an object is never a success. Safari can resolve
    // a message with nothing when the page never received it, and callers
    // used to read that as success (background.js fsbSendToMainFrame).
    const emptyAnswerResult = () => {
      const safari = typeof globalThis !== 'undefined' && globalThis.FsbPlatform && globalThis.FsbPlatform.id === 'safari';
      const unknown = isMutation && dispatched;
      return { success: false, errorCode: 'PAGE_UNRESPONSIVE',
        ...(isAction ? { outcome: unknown ? 'unknown' : 'failed', mayHaveExecuted: unknown } : {}),
        error: safari
          ? 'The page did not receive the request: Safari answered for it with nothing. '
            + (unknown ? 'Inspect the page before retrying. ' : '')
            + 'Run refresh on this tab and try again; if every page of this site does this, quit and reopen Safari.'
          : 'The page answered with nothing. ' + (unknown ? 'Inspect its state before retrying.' : 'Try again.') };
    };
    const timeoutResult = () => {
      if (isSheet && dispatched) {
        return { success: false, outcome: isMutation ? 'unknown' : 'failed', mayHaveExecuted: isMutation,
          errorCode: 'ACTION_RESPONSE_TIMEOUT',
          error: 'The sheet operation exceeded its response deadline and may still be running. Wait and inspect its state before retrying.' };
      }
      if (isAction && dispatched) return uncertainResult();
      return { success: false, errorCode: 'PAGE_UNRESPONSIVE',
        ...(isAction ? { outcome: 'failed', mayHaveExecuted: false } : {}),
        error: 'The page did not answer before the delivery deadline.' };
    };
    const timeout = new Promise(resolve => { resolveTimeout = resolve; });
    const armWait = (milliseconds) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        settled = true;
        resolveTimeout(timeoutResult());
      }, milliseconds);
    };
    const onDeliveryState = (state) => {
      if (settled) return;
      // The action was delivered and its connection closed before an answer,
      // as it does when the action navigates the page. The message carries
      // the mark to runActionAcrossNavigation.
      if (state === 'closed') {
        message._fsbConnectionClosed = true;
        return;
      }
      dispatched = state === 'dispatching';
      // An undelivered attempt may retry only within the original delivery
      // window. A sheet that was dispatched gets its own execution budget.
      if (!dispatched) armWait(Math.max(0, deliveryDeadline - Date.now()));
      else if (isSheet) armWait(125000);
    };
    armWait(12000);
    // operation() rejects only when the message was never delivered; a
    // possibly delivered action resolves with an uncertain result instead.
    const operation = async () => {
      // sendMessageWithRetry is defined in background.js (same scope).
      if (typeof sendMessageWithRetry === 'function') {
        return await sendMessageWithRetry(tabId, message, 3, { onDeliveryState });
      }
      if (typeof ensureContentScriptInjected === 'function') {
        await ensureContentScriptInjected(tabId);
      }
      if (Date.now() >= deliveryDeadline) {
        return { success: false, errorCode: 'PAGE_UNRESPONSIVE',
          ...(isAction ? { outcome: 'failed', mayHaveExecuted: false } : {}),
          error: 'The page did not answer before the delivery deadline.' };
      }
      return new Promise((resolve, reject) => {
        onDeliveryState('dispatching');
        chrome.tabs.sendMessage(tabId, message, { frameId: 0 }, (response) => {
          if (chrome.runtime.lastError) {
            const reason = chrome.runtime.lastError.message || '';
            if (message.action === 'executeAction' && !/receiving end does not exist|no tab with id/i.test(reason)) {
              onDeliveryState('closed');
              resolve(uncertainResult());
              return;
            }
            onDeliveryState('undelivered');
            reject(new Error(reason));
            return;
          }
          resolve(response);
        });
      });
    };
    try {
      const answer = await Promise.race([operation(), timeout]);
      return answer && typeof answer === 'object' ? answer : emptyAnswerResult();
    } catch (error) {
      const reason = error?.message || String(error);
      if (isAction && dispatched && !/receiving end does not exist|no tab with id/i.test(reason)) {
        return uncertainResult();
      }
      return message.action === 'executeAction'
        ? { success: false, outcome: 'failed', mayHaveExecuted: false,
            errorCode: 'PAGE_UNRESPONSIVE', error: `The action was not delivered: ${reason}` }
        : { success: false, errorCode: 'PAGE_UNRESPONSIVE',
            error: `The page did not answer: ${reason}` };
    } finally {
      settled = true;
      clearTimeout(timer);
    }
  }

  async _handleGetTabs(payload = {}) {
    return dispatchMcpToolRoute({ tool: 'list_tabs', params: payload, client: this });
  }

  async _handleGetDOM(payload) {
    const { agentId } = payload || {};
    // Phase 246 D-02: read tools resolve via the agent-scoped registry
    // (single-tab agent or explicit tab_id). Legacy:* agents fall through to
    // active-tab semantics via the resolver's first-line branch. The resolver
    // returns either {tabId, ownershipToken, skipGate} or a plain-object
    // error envelope (NO_OWNED_TAB / AMBIGUOUS_TAB / NO_ACTIVE_TAB /
    // AGENT_REGISTRY_UNAVAILABLE) that surfaces directly as the response.
    const params = (payload && payload.params) || payload || {};
    const resolved = await (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function'
      ? globalThis.resolveAgentTabOrError(agentId, params, this)
      : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
    if (resolved.success === false) {
      return resolved;
    }
    // A JavaScript dialog blocks the page (utils/dialog-watch.js).
    const dialogRefusal = globalThis.FsbDialogWatch?.refusal?.(resolved.tabId, 'get_dom_snapshot');
    if (dialogRefusal) return dialogRefusal;
    // The content script reads its limits from options. Without a caller
    // value it keeps its own default.
    const maxElements = Number(params.maxElements);
    const response = await this._sendToContentScript(resolved.tabId, {
      action: 'getDOM',
      ...(Number.isFinite(maxElements) && maxElements >= 1
        ? { options: { maxElements: Math.min(Math.floor(maxElements), 2000) } }
        : {}),
    });
    return response;
  }

  async _handleReadPage(payload) {
    const { agentId } = payload || {};
    // Phase 246 D-02: see _handleGetDOM rationale.
    const params = (payload && payload.params) || payload || {};
    const resolved = await (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function'
      ? globalThis.resolveAgentTabOrError(agentId, params, this)
      : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
    if (resolved.success === false) {
      return resolved;
    }
    const dialogRefusal = globalThis.FsbDialogWatch?.refusal?.(resolved.tabId, 'read_page');
    if (dialogRefusal) return dialogRefusal;
    // With frames read (#223, fsbMcpFrames) the page's own script leaves its
    // "frames are not read" note out, and their text follows the page's.
    const readFrames = typeof globalThis !== 'undefined' && typeof globalThis.fsbFramesOn === 'function'
      && globalThis.fsbFramesOn() === true && typeof globalThis.fsbReadFrames === 'function';
    // The content script reads its flags from params.
    const response = await this._sendToContentScript(resolved.tabId, {
      action: 'readPage',
      params: {
        full: params.full === true,
        ...(params.scope === 'all' ? { scope: 'all' } : {}),
        ...(readFrames ? { frames: true } : {}),
      },
    });
    if (!readFrames || !response || response.success !== true || typeof response.text !== 'string') return response;
    const frames = await globalThis.fsbReadFrames(resolved.tabId, params);
    if (!frames || (frames.framesRead === 0 && frames.framesSkipped === 0)) return response;
    const notes = [response.note];
    if (frames.framesSkipped > 0) {
      notes.push(frames.framesSkipped === 1
        ? '1 frame of this page could not be read.'
        : `${frames.framesSkipped} frames of this page could not be read.`);
    }
    const note = notes.filter(Boolean).join(' ');
    // A page with no text of its own answers with a sentence that says so,
    // which the frames' text replaces.
    const text = frames.text
      ? (response.charCount > 0 ? `${response.text}\n\n${frames.text}` : frames.text)
      : null;
    return {
      ...response,
      ...(text ? { text, charCount: text.length } : {}),
      framesRead: frames.framesRead,
      ...(frames.framesSkipped > 0 ? { framesSkipped: { count: frames.framesSkipped } } : {}),
      ...(note ? { note } : {}),
    };
  }

  async _handleStartVisualSession(payload = {}) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:start-visual-session',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleEndVisualSession(payload = {}) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:end-visual-session',
      payload,
      client: this
    });
    return response || {};
  }

  /**
   * Phase 256 Plan 03 -- fire the implicit visual-session lifecycle tick on
   * an action-tool call. The hook runs AFTER the v0.9.60 ownership gate
   * (resolveAgentTabOrError) passes AND AFTER a concrete tabId is known,
   * BEFORE the underlying action executes. See .planning/v0.9.62-CONTRACT.md
   * Field Bundle section and .planning/phases/256-.../256-CONTEXT.md ordering.
   *
   * Sidecar field SHAPE (per Phase 256 Plan 02):
   *   payload.visualSession = { visualReason, client, isFinal }
   *
   * Tabs where the sidecar is absent (no visualSession on payload) get a
   * no-op -- zero-overhead path for any caller that bypasses the server-side
   * Phase 255 schema layer. Read-only MCP tools never reach this code path
   * (they route through different methods like _handleGetDOM / _handleReadPage).
   *
   * Requirements satisfied: TIMEOUT-01 (implicit start) + TIMEOUT-02 (sliding
   * re-arm) + TIMEOUT-05 (ownership-gating wins, by virtue of being called
   * AFTER resolved.success === true).
   */
  /**
   * Tab id for an icon claim: the tab the call names, else the agent's own tab
   * the resolver would route it to. Hosts usually omit tab_id when they own a
   * single tab, and a claim keyed 'global' still drives the toolbar icon but
   * never reaches the status pill on the page. Null when neither is known.
   */
  _iconTabIdFrom(payload) {
    const bag = payload || {};
    const params = bag.params || {};
    const candidates = [bag.tabId, bag.tab_id, params.tabId, params.tab_id];
    for (let i = 0; i < candidates.length; i++) {
      const n = Number(candidates[i]);
      if (Number.isFinite(n) && n > 0) return n;
    }
    const peek = typeof globalThis !== 'undefined' ? globalThis.peekAgentTabId : null;
    if (typeof peek === 'function') {
      try {
        const n = Number(peek(bag.agentId));
        if (Number.isFinite(n) && n > 0) return n;
      } catch (_e) { /* the icon is presentation-only */ }
    }
    return null;
  }

  /**
   * Classify the inbound message for the toolbar icon. Action tools carry a tool
   * name (as an FSB verb) which resolveIconActivity understands; every other
   * route is identified by its message type alone. A message that says the work
   * is over lets the icon rest instead.
   */
  _noteIconActivity(type, payload) {
    try {
      const icon = globalThis.fsbActionIcon;
      if (!icon || typeof icon.noteActivity !== 'function') return;
      if (typeof type !== 'string' || type.indexOf('mcp:') !== 0) return;
      // Capability invokes own a balanced Ring claim around their full request.
      // Skipping the generic claim prevents a 60-second Sweep tail afterwards.
      if (type === 'mcp:capabilities-invoke') return;
      const agentId = payload && payload.agentId;
      if (MCP_ICON_DONE_MESSAGE_TYPES.has(type)) {
        this._endIconActivity(agentId);
        return;
      }
      let activity;
      if (type === 'mcp:execute-action') {
        activity = typeof resolveIconActivity === 'function'
          ? resolveIconActivity(payload && payload.tool)
          : 'sweep';
      } else {
        activity = MCP_ICON_READ_MESSAGE_TYPES.has(type) ? 'orbit' : 'sweep';
      }
      if (!activity) return;
      icon.noteActivity(this._iconTabIdFrom(payload), activity, agentId);
    } catch (_e) { /* the icon is presentation-only */ }
  }

  /**
   * An agent that is done lets the icon rest now, and not a minute after its
   * last call (utils/action-icon.js).
   */
  _endIconActivity(agentId) {
    try {
      const icon = globalThis.fsbActionIcon;
      if (icon && typeof icon.endActivity === 'function') icon.endActivity(agentId);
    } catch (_e) { /* the icon is presentation-only */ }
  }

  /**
   * The visual-session tick of a call that ticks after its action ran:
   * open_tab, switch_tab and a navigate that opens the agent's first tab,
   * which learn their tab only from the action's result. Nothing more happens
   * on the tab in such a call, so its answer does not wait for the tick or for
   * the page recording the tick starts (25 to 35 ms on a new tab). The next
   * action on the tab waits for both before its own tick, and ticks left
   * running on one tab run one after another, so their order is what it was.
   * Resolves once the tick, and the clear of a final call, are done.
   */
  _startTabAfterAction(tabId, agentId, payload) {
    const starts = this._tabStarts || (this._tabStarts = new Map());
    const run = () => this._recordVisualSessionTickIfPresent(tabId, agentId, payload)
      .then(() => this._clearVisualSessionIfFinal(tabId, agentId, payload));
    const started = (starts.get(tabId) || Promise.resolve()).then(run)
      .catch(() => { /* the lifecycle never fails an action */ })
      .finally(() => { if (starts.get(tabId) === started) starts.delete(tabId); });
    starts.set(tabId, started);
    return started;
  }

  async _recordVisualSessionTickIfPresent(tabId, agentId, payload) {
    if (typeof MCPVisualSessionLifecycleUtils === 'undefined') return;
    if (typeof MCPVisualSessionLifecycleUtils.recordVisualSessionTick !== 'function') return;
    const sidecar = payload && payload.visualSession;
    if (!sidecar || typeof sidecar !== 'object') return;
    if (!Number.isFinite(tabId) || tabId <= 0) return;
    if (typeof agentId !== 'string' || !agentId) return;
    // The pill this tick raises plays the icon's motion for its own tab, so the
    // call's activity is claimed on the tab it landed on. That differs from the
    // routed tab when open_tab or switch_tab moves the agent to another tab.
    this._noteIconActivity('mcp:execute-action', { ...payload, tabId });
    // Page capture needs a registered visual session with an armed expiry.
    const armed = (result) => result?.ok === true && result.alarmArmed === true;
    const stale = (result) => typeof result?.isCurrent === 'function' && !result.isCurrent();
    // A failed refresh may have cleared the previous inactivity alarm.
    // Stop this agent's capture even when its browser action goes ahead.
    const stopCapture = () => {
      globalThis.FsbPageRecorderHost?.onVisualSessionCleared?.(
        { tabId, agentId, driver: 'mcp' }, 'visual-session-unavailable'
      );
    };
    const timedOut = {};
    let pending;
    let tick;
    let timer;
    // Stage timing: what ran since the call's last lap was the action itself
    // (open_tab and switch_tab tick after they ran); the wait below is the tick's.
    const timings = globalThis.fsbMcpStageTimings;
    try { timings?.lap?.(payload, 'run'); } catch (_error) { /* timing never affects a call */ }
    try {
      // The tick answers once the session is stored and its timer armed. The
      // overlay's message has left for the page by then, ahead of the action's
      // own, but its acknowledgement is not waited for: a page that is still
      // loading (open_tab, go_back) or that a dialog blocks took 150 to 750 ms
      // to give one, on every such call.
      pending = Promise.resolve(MCPVisualSessionLifecycleUtils.recordVisualSessionTick(tabId, agentId, {
        visualReason: typeof sidecar.visualReason === 'string' ? sidecar.visualReason : '',
        client: typeof sidecar.client === 'string' ? sidecar.client : '',
        isFinal: sidecar.isFinal === true
      }, { awaitPage: false }));
      tick = await Promise.race([pending, new Promise((resolve) => { timer = setTimeout(() => resolve(timedOut), 750); })]);
    } catch (err) {
      // Non-blocking: lifecycle failures must not break the underlying action.
      // The overlay simply does not light up. The action still executes per
      // the Phase 256 design (lifecycle is informational, not gating).
      console.warn('[FSB MCP] recordVisualSessionTick failed (non-blocking):', err && err.message);
    } finally {
      clearTimeout(timer);
      try { timings?.lap?.(payload, 'visualTick'); } catch (_error) { /* timing never affects a call */ }
    }
    if (tick === timedOut) {
      // A slow tick is not a failed one: it arms the alarm before it tells the
      // page, and telling a page that is still loading (right after open_tab or
      // navigate) can take seconds. The action goes ahead now; the tick's own
      // answer starts or stops this agent's capture when it comes.
      pending.then((late) => {
        // The session may have ended or been replaced during the broadcast.
        // Ignore its old result without stopping a newer capture on this tab.
        if (stale(late)) return;
        return armed(late) ? fsbNotePageRecordingStart(tabId, agentId, payload, sidecar) : stopCapture();
      }, (err) => {
        console.warn('[FSB MCP] recordVisualSessionTick failed (non-blocking):', err && err.message);
        stopCapture();
      }).catch(() => { /* recording never blocks an action */ });
      return;
    }
    if (stale(tick)) return;
    if (!armed(tick)) {
      stopCapture();
      return;
    }
    await fsbNotePageRecordingStart(tabId, agentId, payload, sidecar);
  }

  /**
   * Phase 257 -- explicit completion via is_final: true.
   *
   * Companion to _recordVisualSessionTickIfPresent. Fires AFTER the
   * action's change_report resolves successfully, in BOTH the resolved-tab
   * branch and the bootstrap (open_tab / switch_tab) branch of
   * _handleExecuteAction.
   *
   * Behaviour:
   *   - No-op when MCPVisualSessionLifecycleUtils is not loaded.
   *   - No-op when payload.visualSession sidecar is absent.
   *   - No-op when sidecar.isFinal !== true (existing Phase 256 60s sliding
   *     window remains the clear path in that case).
   *   - On is_final === true: invokes clearVisualSession(tabId, { reason:
   *     'is_final' }) which deletes the storage entry, cancels the
   *     mcpVisualDeath:<tabId> alarm, and broadcasts the v0.9.36 clear
   *     payload to the content script. Idempotent on no-entry per
   *     Phase 256 helper semantics.
   *   - Errors are swallowed (non-blocking): the underlying action's return
   *     value is unaffected. console.warn carries the message for diagnostics.
   *
   * Requirements satisfied: COMPLETE-01 (caller signals via is_final),
   * COMPLETE-02 (immediate clear post-change_report), COMPLETE-03
   * (idempotent on no active session -- delegated to clearVisualSession).
   */
  async _clearVisualSessionIfFinal(tabId, agentId, payload) {
    if (typeof MCPVisualSessionLifecycleUtils === 'undefined') return;
    if (typeof MCPVisualSessionLifecycleUtils.clearVisualSession !== 'function') return;
    const sidecar = payload && payload.visualSession;
    if (!sidecar || typeof sidecar !== 'object') return;
    if (sidecar.isFinal !== true) return;
    this._endIconActivity(agentId);
    if (!Number.isFinite(tabId) || tabId <= 0) return;
    if (typeof agentId !== 'string' || !agentId) return;
    try {
      await Promise.race([MCPVisualSessionLifecycleUtils.clearVisualSession(tabId, { reason: 'is_final' }),
        new Promise((resolve) => setTimeout(resolve, 750))]);
    } catch (err) {
      // Non-blocking: lifecycle failures must not break the underlying action.
      console.warn('[FSB MCP] clearVisualSession (is_final) failed (non-blocking):', err && err.message);
    }
  }

  /**
   * Session-recorder tap at the bridge level so content- and cdp-routed
   * action tools are recorded too -- the dispatcher choke points only ever
   * see background-routed actions (executeFn's default branch sends straight
   * to the content script). The target-origin lookup is best-effort and its
   * failure only drops the diagnostic record; recording remains fire-and-forget,
   * whole-body guarded, and never alters the action result. Placed ABOVE
   * _handleExecuteAction so the 4500-char source gates
   * in tests/action-tool-agent-scoped.test.js and
   * tests/ownership-error-codes.test.js keep resolveAgentTabOrError in view.
   */
  /**
   * Resolve safe replay bootstrap context for ordinary HTTP(S) pages. Google
   * Sheets targets deliberately stay boolean-only because the document path is
   * private content that the generic URL sanitizer cannot recognize. Unresolved
   * tabs also remain boolean-only and fail closed.
   */
  async _resolveMcpSessionRecordTarget(resolvedTabId, knownUrl) {
    const unresolved = { targetOriginResolved: false, spreadsheetTarget: false };
    try {
      if (!Number.isFinite(resolvedTabId)) return unresolved;
      let targetUrl = typeof knownUrl === 'string' && knownUrl.length > 0 ? knownUrl : '';
      if (!targetUrl) {
        const tab = await chrome.tabs.get(resolvedTabId);
        targetUrl = (tab && (tab.url || tab.pendingUrl)) || '';
      }
      if (!targetUrl) return unresolved;
      if (isMcpGoogleSheetsDocumentUrl(targetUrl)) {
        return { targetOriginResolved: true, spreadsheetTarget: true };
      }
      let targetOrigin = null;
      try {
        const parsed = new URL(targetUrl);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') targetOrigin = parsed.origin;
      } catch (_e) { /* recorder keeps the URL inspectable but replay origin unresolved */ }
      return {
        targetOriginResolved: true,
        spreadsheetTarget: false,
        targetUrl,
        targetOrigin
      };
    } catch (_e) {
      return unresolved;
    }
  }

  async _recordUnsupportedMcpMessage(type, payload) {
    try {
      const agentId = payload && payload.agentId;
      const params = (payload && payload.params) || payload || {};
      let tabId = Number.isFinite(payload && payload.tab_id)
        ? payload.tab_id
        : (Number.isFinite(params && params.tab_id) ? params.tab_id : null);
      if (!Number.isFinite(tabId) && typeof globalThis.resolveAgentTabOrError === 'function') {
        const resolved = await globalThis.resolveAgentTabOrError(agentId, params, this);
        if (resolved && resolved.success !== false && Number.isFinite(resolved.tabId)) tabId = resolved.tabId;
      }
      const target = await this._resolveMcpSessionRecordTarget(tabId);
      if (!globalThis.fsbMcpSessionRecorder ||
          typeof globalThis.fsbMcpSessionRecorder.recordDispatch !== 'function') return;
      const replayContext = { routeFamily: 'unsupported' };
      if (target.spreadsheetTarget !== true) {
        if (typeof target.targetUrl === 'string') replayContext.targetUrl = target.targetUrl;
        if (typeof target.targetOrigin === 'string') replayContext.targetOrigin = target.targetOrigin;
      }
      globalThis.fsbMcpSessionRecorder.recordDispatch({
        client: typeof globalThis.resolveMcpClientLabel === 'function'
          ? globalThis.resolveMcpClientLabel(payload)
          : null,
        tool: type,
        requestPayload: payload || {},
        response: { success: false, errorCode: 'mcp_route_unavailable', error: 'Unknown MCP message type: ' + type },
        success: false,
        dispatcher_route: 'unsupported-message',
        tabId: Number.isFinite(tabId) ? tabId : null,
        replayContext
      });
    } catch (_error) { /* unsupported-route inspection never changes the wire error */ }
  }

  _recordMcpSessionAction(payload, response, resolvedTabId, targetContext) {
    fsbNotePageRecordingEnd(payload, response, resolvedTabId);
    try {
      if (typeof globalThis === 'undefined' ||
          !globalThis.fsbMcpSessionRecorder ||
          typeof globalThis.fsbMcpSessionRecorder.recordAction !== 'function') {
        return;
      }
      const replayContext = targetContext ? {
        routeFamily: (() => {
          try {
            const definition = typeof getToolByNameOrVerb === 'function'
              ? getToolByNameOrVerb(payload && payload.tool)
              : null;
            return definition && definition._route ? definition._route : 'content';
          } catch (_e) {
            return 'content';
          }
        })()
      } : null;
      if (replayContext && targetContext.spreadsheetTarget !== true) {
        if (typeof targetContext.targetUrl === 'string') replayContext.targetUrl = targetContext.targetUrl;
        if (typeof targetContext.targetOrigin === 'string') replayContext.targetOrigin = targetContext.targetOrigin;
      }
      let sessionRecordEntry = {
        client: (typeof globalThis.resolveMcpClientLabel === 'function')
          ? globalThis.resolveMcpClientLabel(payload)
          : null,
        tool: payload && payload.tool,
        params: (payload && payload.params) || {},
        payload: payload,
        response: response,
        success: !(response && typeof response === 'object' && response.success === false),
        tabId: Number.isFinite(resolvedTabId) ? resolvedTabId : null,
        requireTargetOrigin: true,
        targetOriginResolved: targetContext && targetContext.targetOriginResolved === true,
        spreadsheetTarget: targetContext && targetContext.spreadsheetTarget === true,
        replayContext
      };
      const spreadsheetRedactor = globalThis.FsbSpreadsheetRecordRedaction;
      const spreadsheetTool = sessionRecordEntry.spreadsheetTarget === true ||
        isMcpSpreadsheetRecord(payload, response);
      const unresolvedRecordTarget = sessionRecordEntry.targetOriginResolved !== true;
      if (!spreadsheetRedactor || typeof spreadsheetRedactor.recordSafely !== 'function') {
        if (!spreadsheetTool && !unresolvedRecordTarget) {
          globalThis.fsbMcpSessionRecorder.recordAction(sessionRecordEntry);
        }
      } else {
        spreadsheetRedactor.recordSafely(
          globalThis.fsbMcpSessionRecorder,
          'recordAction',
          sessionRecordEntry
        );
      }
    } catch (_e) { /* never let session recording break the action */ }
  }

  async _handleExecuteAction(payload) {
    // Phase 246 D-13: resolver replaces _getActiveTab; legacy:* surfaces fall
    // through to active-tab via the resolver's first-line branch.
    //
    // Phase 247: tab bootstrap/recovery tools are a deliberate exception to
    // the "resolve an already-owned target first" rule. open_tab creates the
    // first owned tab; switch_tab may claim an unowned tab; navigate may need
    // to recover from chrome://newtab/ when the agent owns zero tabs.
    const agentId = (payload && payload.agentId) || null;
    const params = payload && payload.params ? payload.params : {};
    const toolName = payload && payload.tool;
    // Results leave out every value FSB filled (vault/secret-registry.js).
    const scrubbed = (value) => (globalThis.fsbSecretRegistry ? globalThis.fsbSecretRegistry.scrub(null, value) : value);
    const toolDef = typeof getToolByNameOrVerb === 'function' ? getToolByNameOrVerb(toolName) : null;
    if (!toolDef) {
      return {
        success: false,
        errorCode: 'mcp_route_unavailable',
        tool: toolName,
        routeFamily: 'manual',
        error: `Unknown MCP tool or wire verb: ${toolName}`,
        recoveryHint: 'Update the FSB extension and MCP server, then retry with a supported tool.'
      };
    }
    const usesDispatcherSyntheticChangeReport = MCP_DISPATCHER_SYNTHETIC_CHANGE_REPORT_TOOLS.has(toolName);

    const buildRouteParams = (extra) => ({
      ...params,
      ...(extra || {}),
      ...(agentId ? { agentId } : {}),
      ...(payload && payload.ownershipToken ? { ownershipToken: payload.ownershipToken } : {}),
      ...(payload && payload.connectionId ? { connectionId: payload.connectionId } : {})
    });

    const dispatchBackground = async (tabIdForDispatch, routeParams) => {
      const tab = Number.isFinite(tabIdForDispatch) ? { id: tabIdForDispatch } : null;
      return this._handleExecuteBackground(tab, payload, toolDef, routeParams);
    };

    const dispatchWithoutResolvedTab = async (routeParams) => {
      const tabIdForReport = Number.isFinite(routeParams && routeParams.tabId) ? routeParams.tabId : null;
      const executeFn = async () => dispatchBackground(tabIdForReport, routeParams);
      if (typeof wrapWithChangeReport === 'function' && !usesDispatcherSyntheticChangeReport) {
        return wrapWithChangeReport({
          toolName,
          tabId: tabIdForReport,
          params,
          execute: executeFn
        });
      }
      return executeFn();
    };

    if (toolName === 'open_tab' || toolName === 'switch_tab') {
      // Phase 256 Plan 03 -- bootstrap branch lifecycle tick.
      // open_tab / switch_tab create or claim the destination tab; the tabId
      // is known only AFTER the dispatch returns. Fire the lifecycle tick
      // POST-dispatch on success; ownership has been established by the
      // dispatcher itself (open_tab mints the agent's first owned tab;
      // switch_tab passes through checkOwnershipGate's CLAIMABLE recovery
      // arm in mcp-tool-dispatcher.js line 258).
      const dispatched = scrubbed(await dispatchWithoutResolvedTab(buildRouteParams()));
      // Conservative success check: dispatched.success === true AND a tabId
      // on the response. open_tab returns `tabId`; switch_tab returns `tabId`.
      // Skip the tick if the dispatch failed (no overlay for a failed action).
      if (dispatched && dispatched.success === true) {
        const resolvedTabId = Number.isFinite(dispatched && dispatched.tabId) ? dispatched.tabId : null;
        if (resolvedTabId !== null) {
          const recordTarget = await this._resolveMcpSessionRecordTarget(resolvedTabId, dispatched.url);
          this._recordMcpSessionAction(payload, dispatched, resolvedTabId, recordTarget);
          // Phase 257 -- explicit completion. When the caller marks this
          // bootstrap call as the final action of the task, the visual
          // session is cleared after its tick rather than by the 60s
          // sliding-window timer (gated by sidecar.isFinal === true inside
          // the helper), and the answer waits for that as it always did.
          const starting = this._startTabAfterAction(resolvedTabId, agentId, payload);
          if (payload && payload.visualSession && payload.visualSession.isFinal === true) await starting;
        }
      }
      return dispatched;
    }

    const resolved = await (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function'
      ? globalThis.resolveAgentTabOrError(agentId, params, this, {
          allowUnownedClaim: toolName === 'navigate',
          allowOrphanTarget: toolName === 'close_tab'
        })
      : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
    // A lap on this call's stage clock (fsbMcpStageTimings). The visual tick
    // times itself, so the branch above needs none. Defined down here because
    // source gates in three tests keep the resolver call near the method's start.
    const lapStage = (stage) => {
      try { globalThis.fsbMcpStageTimings?.lap?.(payload, stage); } catch (_error) { /* timing never affects a call */ }
    };
    lapStage('resolveTab');
    if (resolved.success === false) {
      if (toolName === 'navigate' && resolved.code === 'NO_OWNED_TAB') {
        // Codex PR #33 P2 -- navigate bootstrap parity with open_tab/switch_tab.
        // The NO_OWNED_TAB branch creates the agent's first owned tab via
        // navigate's dispatcher path; mirror the post-dispatch visual-session
        // lifecycle from lines 705-728 so the implicit visual session is
        // started/refreshed on success and final-cleared when sidecar.isFinal.
        const dispatched = scrubbed(await dispatchWithoutResolvedTab(buildRouteParams()));
        if (dispatched && dispatched.success === true) {
          const resolvedTabId = Number.isFinite(dispatched && dispatched.tabId) ? dispatched.tabId : null;
          if (resolvedTabId !== null) {
            const recordTarget = await this._resolveMcpSessionRecordTarget(resolvedTabId, dispatched.url);
            this._recordMcpSessionAction(payload, dispatched, resolvedTabId, recordTarget);
            const starting = this._startTabAfterAction(resolvedTabId, agentId, payload);
            if (payload && payload.visualSession && payload.visualSession.isFinal === true) await starting;
          }
        }
        return dispatched;
      }
      // Surface plain-object error envelope; bridge serializes to MCP shape.
      return resolved;
    }

    // Phase 246 D-16: feed the resolved tabId into routeParams so
    // _resolveTabIdForGate (camelCase only) finds it and the gate's tab-arm
    // fires. EXCEPTION: legacy:* surfaces (resolved.skipGate === true) MUST
    // NOT push tabId into routeParams -- the gate's tab-arm SKIPS for legacy
    // surfaces (Phase 240's D-02 carve-out preserved). See Pitfall 3.
    const tabId = resolved.tabId;
    const tab = { id: tabId };

    // While FSB's vault sheet asks the user on this tab (a PIN, a login),
    // nothing may click, type or take a screenshot there
    // (vault/vault-fill.js sheetGuard). The check takes the tool's own name,
    // so a wire verb (cdpCaptureScreenshot, say) is judged as its tool.
    const vaultFill = typeof globalThis !== 'undefined' ? globalThis.fsbVaultFill : null;
    const sheetRefusal = vaultFill && typeof vaultFill.sheetGuard === 'function'
      ? vaultFill.sheetGuard(tabId, toolDef.name, toolDef._readOnly === true)
      : null;
    if (sheetRefusal) return sheetRefusal;
    // A JavaScript dialog blocks its page (utils/dialog-watch.js). press_key
    // Enter or Escape and press_enter answer it, insert_text fills a prompt
    // and close_tab closes the tab; any other call is refused at once instead
    // of waiting on the page.
    const dialogWatch = typeof globalThis !== 'undefined' ? globalThis.FsbDialogWatch : null;
    const dialogStep = dialogWatch && typeof dialogWatch.stepFor === 'function'
      ? dialogWatch.stepFor(tabId, toolDef.name, params)
      : null;
    if (dialogStep && dialogStep.refusal) return scrubbed(dialogStep.refusal);
    // A call that answers a dialog, or would have answered one the user
    // closed meanwhile, never touches the page. In Safari the page guard
    // already answered it, and the call arms the next one instead (arm).
    const answersDialog = !!(dialogStep
      && (dialogStep.answer || dialogStep.alreadyClosed || typeof dialogStep.promptText === 'string'
        || dialogStep.arm));

    // Check dialogs before this probe: its script cannot run on a blocked page.
    // set_attribute may not change the type, style or value attribute of a
    // field holding a value FSB filled from the vault, whatever node it is
    // (vault/secret-registry.js attributeWriteRefusal: vault_field_protected).
    const secretRegistry = typeof globalThis !== 'undefined' ? globalThis.fsbSecretRegistry : null;
    if (toolDef.name === 'set_attribute' && secretRegistry && typeof secretRegistry.attributeWriteRefusal === 'function') {
      const fieldRefusal = await secretRegistry.attributeWriteRefusal(tabId, params.selector, params.attribute);
      if (fieldRefusal) return fieldRefusal;
    }

    // Phase 256 Plan 03 -- implicit visual-session lifecycle tick.
    // Runs AFTER resolveAgentTabOrError approves the tab + agent pairing
    // (v0.9.60 ownership gate) and BEFORE the underlying executeFn fires.
    // TIMEOUT-05 ownership-gating-wins: this line is unreachable when
    // resolved.success === false above.
    lapStage('guards');
    // A tick an earlier open_tab or switch_tab left running on this tab
    // (_startTabAfterAction) is waited for first, so the tab's ticks and its
    // recording start keep their order.
    const tabStarting = this._tabStarts ? this._tabStarts.get(tabId) : null;
    if (tabStarting) await tabStarting;
    await this._recordVisualSessionTickIfPresent(tabId, agentId, payload);

    const routeParams = {
      ...params,
      ...(resolved.skipGate ? {} : { tabId }),
      ...(agentId ? { agentId } : {}),
      ...(payload && payload.ownershipToken ? { ownershipToken: payload.ownershipToken } : {}),
      ...(payload && payload.connectionId ? { connectionId: payload.connectionId } : {})
    };

    // Phase 245: route the dispatch through wrapWithChangeReport when the
    // tool's _emitChangeReport flag is true and the global toggle is on.
    // The wrapper short-circuits to executeFn() when either gate is off, so
    // adding this wrap is zero-overhead for read tools / opt-out tools / when
    // fsbChangeReportsEnabled is false.
    // Once its harvest runs, the wrapper puts a settle window here, and a
    // content-script action carries it: the action's own last wait then
    // stands for the report's (content/messaging.js).
    const settle = { window: null };
    // A selector that names an element inside a frame (f12e7, from an outline
    // that read the frame) sends the action to that frame's content script,
    // or is refused by a tool that cannot act there. null for every other call.
    const frameTarget = typeof globalThis !== 'undefined' && typeof globalThis.fsbFrameTarget === 'function'
      ? globalThis.fsbFrameTarget(toolDef, params) : null;
    const routeAction = async () => {
      if (frameTarget) {
        return frameTarget.refusal || globalThis.fsbRunFrameAction(tabId, frameTarget, payload.tool);
      }
      if (toolDef && toolDef._route === 'background') {
        return this._handleExecuteBackground(tab, payload, toolDef, routeParams);
      }
      if (toolDef && toolDef._route === 'cdp') {
        if (typeof executeCDPToolDirect !== 'function' || !toolDef._cdpVerb) {
          return {
            success: false,
            errorCode: 'mcp_route_unavailable',
            tool: payload.tool,
            routeFamily: 'cdp',
            error: `CDP replay handler unavailable for ${payload.tool}`
          };
        }
        return executeCDPToolDirect({ tool: toolDef._cdpVerb, params }, tabId);
      }
      // Default: send to content script (content-routed or unknown tools)
      // In Safari, an accept the agent asked for rides on the next action,
      // which arms the page's dialog guard (utils/dialog-watch.js takeArmed).
      const dialogPolicy = dialogWatch && typeof dialogWatch.takeArmed === 'function'
        ? dialogWatch.takeArmed(tabId) : null;
      const message = {
        action: 'executeAction',
        tool: payload.tool,
        params,
        source: 'mcp-manual',
        ...(settle.window ? { settleWindow: settle.window } : {}),
        ...(dialogPolicy ? { dialogPolicy } : {}),
      };
      const send = () => this._sendToContentScript(tabId, message);
      // An action that navigates closes its connection before it can answer;
      // the dispatcher then reports the navigation instead of an unknown outcome.
      if (typeof globalThis !== 'undefined' && typeof globalThis.runActionAcrossNavigation === 'function') {
        return globalThis.runActionAcrossNavigation({
          toolName: payload.tool,
          tabId,
          execute: send,
          connectionClosed: () => message._fsbConnectionClosed === true
        });
      }
      return send();
    };
    // A dialog is answered here, so the call is recorded and its visual
    // session ends like any other. An action ends as soon as it opens a
    // dialog, which the call after it has to answer; close_tab closes a tab
    // whose page asks "Leave site?", unless its own active-tab check refuses
    // the close first. The navigation routes report a dialog that holds them
    // on their own, as a navigation that has not happened.
    const rawExecuteFn = async () => {
      if (!dialogWatch) return routeAction();
      if (answersDialog) return dialogWatch.carryOut(tabId, toolDef.name, dialogStep);
      if (toolDef.name === 'close_tab') {
        // The route closes the tab its params name. A legacy:* call resolves
        // to the active tab but closes the one it names, so the dialog and the
        // active-tab check are those of the tab closed. With none named the
        // route refuses the call, and no dialog is answered.
        const closeTabId = routeParams.tabId;
        if (!Number.isFinite(closeTabId)) return routeAction();
        const refuse = typeof globalThis !== 'undefined' && typeof globalThis.closeTabRefusal === 'function'
          ? async () => globalThis.closeTabRefusal(closeTabId, await chrome.tabs.get(closeTabId), routeParams)
          : null;
        return dialogWatch.closing(closeTabId, routeAction, refuse);
      }
      if (['navigate', 'refresh', 'go_back', 'go_forward'].includes(toolDef.name)) return routeAction();
      return dialogWatch.race(tabId, toolDef.name, routeAction);
    };
    const executeFn = async () => {
      const provenance = (typeof globalThis !== 'undefined')
        ? globalThis.FsbAgentTabSpawnProvenance
        : null;
      const actionCanSpawnChild = !!(toolDef && (
        toolDef._route === 'content'
        || toolDef._route === 'cdp'
        || toolName === 'execute_js'
      ));
      if (!agentId
          || !actionCanSpawnChild
          || (toolDef && toolDef._readOnly === true)
          || !provenance
          || typeof provenance.run !== 'function') {
        return rawExecuteFn();
      }
      return provenance.run({ agentId, openerTabId: tabId }, rawExecuteFn);
    };

    // Inspect the resolver-approved target as close as possible to execution.
    // A failed lookup resolves to an unresolved recorder context and never
    // prevents the browser action from running.
    const recordTarget = await this._resolveMcpSessionRecordTarget(tabId);
    lapStage('recordTarget');

    let actionResult;
    // The change report watches the page's own document. An action inside a
    // frame is checked by the frame's script, so no report is taken for it.
    if (typeof wrapWithChangeReport === 'function' && !usesDispatcherSyntheticChangeReport && !answersDialog && !frameTarget) {
      actionResult = await wrapWithChangeReport({
        toolName: payload.tool,
        tabId,
        params,
        execute: executeFn,
        settle
      });
    } else {
      actionResult = await executeFn();
    }
    lapStage('run');
    // What the action changed on its page (_withPage), read once the page
    // has settled for the change report.
    if (typeof this._withPage === 'function') actionResult = await this._withPage(payload, actionResult, tabId, 'diff');
    lapStage('page');
    // Its change report, and its page, included.
    actionResult = scrubbed(actionResult);
    // Safari: dialogs the page guard answered while the action ran.
    if (dialogWatch && typeof dialogWatch.noteAnswered === 'function' && actionResult
        && Array.isArray(actionResult.dialogs)) {
      dialogWatch.noteAnswered(tabId, actionResult.dialogs);
    }

    // Session-recorder action tap: all three routes (content, cdp,
    // background) converge here with the resolver-approved tab identity.
    // Resolver-failure returns above record nothing (nothing executed).
    this._recordMcpSessionAction(payload, actionResult, tabId, recordTarget);

    // Phase 257 -- explicit completion. When the caller marks this action as
    // the final action of the task, clear the visual session immediately
    // rather than waiting for the 60s sliding-window timer. Fires AFTER
    // change_report resolves (wrapWithChangeReport awaits the report before
    // returning) so the user sees the action's effect land first, then the
    // overlay vanishes. Gated by sidecar.isFinal === true inside the helper.
    await this._clearVisualSessionIfFinal(tabId, agentId, payload);
    lapStage('finalClear');

    return actionResult;
  }

  /**
   * Handle background-routed tools directly in the service worker.
   * Special-cases execute_js (chrome.scripting.executeScript); others
   * dispatch via chrome.runtime.sendMessage to background.js onMessage handler.
   *
   * Phase 246 D-16: accepts a routeParams arg from _handleExecuteAction
   * containing the resolver-fed tabId (camelCase) plus agentId/ownershipToken/
   * connectionId. Falls back to rebuilding from payload for back-compat
   * with any caller that does not pass routeParams.
   */
  async _handleExecuteBackground(tab, payload, toolDef, routeParams) {
    const toolName = payload.tool;
    const params = payload.params || {};

    // Phase 246 D-16: routeParams already built by caller (skipGate-aware).
    // Fall back to legacy reconstruction only if a caller bypassed
    // _handleExecuteAction (defensive; preserves Phase 245 back-compat).
    if (!routeParams) {
      routeParams = {
        ...params,
        ...(payload && payload.agentId ? { agentId: payload.agentId } : {}),
        ...(payload && payload.ownershipToken ? { ownershipToken: payload.ownershipToken } : {}),
        ...(payload && payload.connectionId ? { connectionId: payload.connectionId } : {})
      };
    }

    // Special handler for execute_js -- uses chrome.scripting.executeScript directly
    if (toolName === 'execute_js') {
      return this._handleExecuteJS(tab, params, routeParams);
    }

    if (typeof hasMcpToolRoute === 'function' && hasMcpToolRoute(toolName)) {
      const routed = await dispatchMcpToolRoute({ tool: payload.tool, params: routeParams, client: this, tab, payload });
      // A call that brings a page into a tab answers with that page.
      return this._withPage(payload, routed, tab ? tab.id : null, 'outline');
    }

    if (toolName === 'fill_credential' || toolName === 'fill_payment_method') {
      const bgAction = toolDef._contentVerb || toolName;
      const response = await this._dispatchToBackground({
        action: bgAction,
        ...params,
        tabId: tab.id,
      });
      return response;
    }

    if (typeof createMcpRouteError === 'function') {
      return createMcpRouteError(toolName, 'background', `Unsupported MCP background route: ${toolName}`);
    }

    return {
      success: false,
      errorCode: 'mcp_route_unavailable',
      tool: toolName,
      routeFamily: 'background',
      recoveryHint: 'Use a supported MCP browser/tab route.',
      error: `Unsupported MCP background route: ${toolName}`
    };
  }

  /**
   * With fsbMcpPageInResults the result of a call says what its page shows
   * now (ws/mcp-tool-dispatcher.js fsbPageForResult): the outline of the
   * page a navigation or a tab call brought, asked for where its route
   * answers (`only` 'outline'), and what an action changed, asked for after
   * its change report ('diff'). The page goes in before the result is
   * scrubbed. With the flag off the result is returned as it is.
   */
  async _withPage(payload, result, callTabId, only) {
    const scope = typeof globalThis !== 'undefined' ? globalThis : null;
    if (!scope || typeof scope.fsbPageForResult !== 'function'
        || typeof scope.fsbPageInResultsOn !== 'function' || scope.fsbPageInResultsOn() !== true) {
      return result;
    }
    // The tab a result names is the one its page is in: the tab the call
    // opened, claimed or navigated.
    const pageTabId = result && Number.isFinite(result.tabId) ? result.tabId : callTabId;
    return scope.fsbPageForResult({
      tabId: pageTabId,
      toolName: payload && payload.tool,
      params: (payload && payload.params) || {},
      result,
      only,
      send: (message) => this._sendToContentScript(pageTabId, message)
    });
  }

  /**
   * Execute arbitrary JavaScript in the active tab's MAIN world.
   * Uses chrome.scripting.executeScript (same pattern as background.js:5945).
   * Per D-01: MAIN world gives full page DOM access.
   */
  async _handleExecuteJS(tab, params, routeParams = null) {
    const code = params.code;
    if (!code || typeof code !== 'string') {
      throw new Error('execute_js requires a "code" parameter (string)');
    }

    // A failure names its kind in errorCode: the script's own error
    // (EXECUTE_JS_SCRIPT_ERROR), a page that cannot run one
    // (EXECUTE_JS_PAGE_UNAVAILABLE, restricted_active_tab,
    // EXECUTE_JS_BLOCKED_BY_CSP), a disabled control (TARGET_DISABLED), or no
    // answer for another reason (EXECUTE_JS_NO_RESULT). Only a run whose
    // outcome is unknown has none (background/cdp-tools.js evaluateExecuteJsWithDebugger).
    if (typeof fsbRunGuardedPageScript !== 'function') {
      return withExecuteJsHint({ success: false, tool: 'execute_js', errorCode: 'EXECUTE_JS_NO_RESULT', error: 'execute_js is unavailable: the page-script runner did not load' });
    }

    try {
      // Runs the code as a function body (so `return` works) and refuses
      // activations of disabled controls; see fsbRunGuardedPageScript.
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        func: fsbRunGuardedPageScript,
        args: [code, 'function'],
      });

      // chrome.scripting.executeScript returns an array of InjectionResult
      const injectionResult = results && results[0];
      const resultValue = injectionResult && injectionResult.result;
      if (!resultValue) {
        // The page function always answers with an object, so it did not
        // finish. Safari says why beside the empty result, where Chrome mostly
        // rejects. Chrome says nothing of a site it blocks JavaScript on.
        const reason = injectionResult && injectionResult.error;
        if (typeof reason === 'string' && reason) throw new Error(reason);
        return withExecuteJsHint({ success: false, errorCode: 'EXECUTE_JS_NO_RESULT', error: 'No result from script execution. The browser may block JavaScript on this site.' });
      }
      if (resultValue.blockedByPolicy) {
        return this._executeJsPastPagePolicy(tab, code, resultValue.error, routeParams);
      }
      if (Array.isArray(resultValue.blocked) && resultValue.blocked.length > 0) {
        return blockedPageScriptResult(resultValue);
      }
      if (resultValue.error) {
        // The code threw or did not compile. Its message is passed on as it is.
        return withExecuteJsHint({ success: false, errorCode: 'EXECUTE_JS_SCRIPT_ERROR', error: resultValue.error });
      }

      return {
        success: true,
        result: resultValue.value,
        tool: 'execute_js',
      };
    } catch (err) {
      // The browser refused or lost the injection, or FSB itself failed.
      const message = (err && err.message) || String(err);
      const failure = {
        success: false,
        errorCode: executeJsInjectionFailureCode(message),
        error: `execute_js failed: ${message}`,
      };
      if (failure.errorCode === 'restricted_active_tab') {
        // The page a restricted-page result names (buildRestrictedMcpResponse).
        let currentUrl = '';
        try { currentUrl = (await chrome.tabs.get(tab.id)).url || ''; } catch (_e) { /* the tab is gone */ }
        failure.currentUrl = currentUrl;
        failure.pageType = typeof getPageTypeDescriptionForMcp === 'function'
          ? getPageTypeDescriptionForMcp(currentUrl) : 'Restricted page';
      }
      return withExecuteJsHint(failure);
    }
  }

  /**
   * The page's policy refused to compile execute_js code, so none of it ran.
   * Chrome evaluates it through FSB's debugger session, which that policy does
   * not govern, on a non-incognito tab the agent owns: FSB already holds a
   * debugger session there, so no new "started debugging" bar appears.
   * Everywhere else (Safari, other tabs) the call fails with a code that
   * points at the tools that need no page code.
   */
  async _executeJsPastPagePolicy(tab, code, pageError, routeParams) {
    const agentId = routeParams && typeof routeParams.agentId === 'string' ? routeParams.agentId : null;
    const registry = typeof globalThis !== 'undefined' ? globalThis.fsbAgentRegistryInstance : null;
    const caps = typeof globalThis !== 'undefined' && globalThis.FsbPlatform ? globalThis.FsbPlatform.caps : null;
    const meta = registry && typeof registry.getTabMetadata === 'function' ? registry.getTabMetadata(tab.id) : null;
    const viaDebugger = !!(caps && caps.cdp === true)
      && typeof globalThis.evaluateExecuteJsWithDebugger === 'function'
      && !!agentId && !!registry && typeof registry.isOwnedBy === 'function' && registry.isOwnedBy(tab.id, agentId)
      && tab.incognito !== true && !(meta && meta.incognito === true);
    let reason = pageError;
    if (viaDebugger) {
      try {
        return withExecuteJsHint(await globalThis.evaluateExecuteJsWithDebugger(tab.id, code));
      } catch (error) {
        // Thrown only before the code could run (no lease, no debugger).
        reason = `${pageError} Running it through the debugger failed too: ${(error && error.message) || String(error)}`;
      }
    }
    return {
      success: false,
      error: reason,
      errorCode: 'EXECUTE_JS_BLOCKED_BY_CSP',
      tool: 'execute_js',
      recoveryHint: 'Read the page with read_page or get_text, and act on it with click, type_text, select_option or drag_drop, which need no code in the page.'
    };
  }

  /**
   * Dispatch a request to background.js's onMessage handler.
   *
   * This file is evaluated inside the background service worker, and
   * chrome.runtime.sendMessage() never delivers to onMessage listeners in
   * the sender's own context (the same constraint Phase 225-01 documents
   * for lifecycle broadcasts). background.js exposes
   * globalThis.fsbDispatchInternalMessage, which invokes its listener
   * directly and resolves with the handler's sendResponse envelope. The
   * sendMessage fallback stays for contexts where the global is absent
   * (standalone harnesses); it degrades to the port-closed error envelope
   * rather than throwing.
   */
  _dispatchToBackground(request) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.fsbDispatchInternalMessage === 'function') {
      return Promise.resolve()
        .then(() => globalThis.fsbDispatchInternalMessage(request))
        .then((response) => response || {})
        .catch((error) => ({ success: false, error: (error && error.message) ? error.message : String(error) }));
    }
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(request, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ success: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(response || {});
      });
    });
  }

  _triggerFinitePositiveMs(value) {
    return Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
  }

  _triggerSafetyCeilingMs(payload = {}) {
    const requested = this._triggerFinitePositiveMs(payload.safety_ceiling_ms);
    return Math.min(requested || TRIGGER_BLOCKING_SAFETY_CEILING_MS, TRIGGER_BLOCKING_SAFETY_CEILING_MS);
  }

  _triggerTimeoutMs(payload = {}) {
    return this._triggerFinitePositiveMs(payload.timeout_ms) || TRIGGER_BLOCKING_TIMEOUT_DEFAULT_MS;
  }

  _triggerTargetTabId(payload = {}, snapshot = null) {
    const fromSnapshot = snapshot && Number(snapshot.target_tab_id);
    if (Number.isFinite(fromSnapshot)) return fromSnapshot;
    const fromTarget = Number(payload && payload.target_tab_id);
    if (Number.isFinite(fromTarget)) return fromTarget;
    const fromTab = Number(payload && payload.tab_id);
    return Number.isFinite(fromTab) ? fromTab : null;
  }

  _triggerCurrentValue(snapshot = null) {
    if (!snapshot || typeof snapshot !== 'object') return null;
    if (snapshot.reported_value !== undefined && snapshot.reported_value !== null) return snapshot.reported_value;
    if (snapshot.last_value !== undefined && snapshot.last_value !== null) return snapshot.last_value;
    return snapshot.baseline !== undefined ? snapshot.baseline : null;
  }

  _triggerHeartbeatPayload(triggerId, payload = {}, snapshot = null, startedAt = Date.now()) {
    const now = Date.now();
    return {
      trigger_id: triggerId,
      alive: true,
      elapsed_ms: Math.max(0, now - startedAt),
      status: (snapshot && snapshot.status) || 'unknown',
      current_value: this._triggerCurrentValue(snapshot),
      last_evaluated_at: snapshot && snapshot.last_evaluated_at,
      last_reported_at: snapshot && snapshot.last_reported_at,
      target_tab_id: this._triggerTargetTabId(payload, snapshot)
    };
  }

  async _readTriggerSnapshot(triggerId) {
    try {
      const store = (typeof globalThis !== 'undefined') ? globalThis.FsbTriggerStore : null;
      if (store && typeof store.readSnapshot === 'function') {
        return await store.readSnapshot(triggerId);
      }
    } catch (_e) { /* best-effort */ }
    return null;
  }

  _triggerTimeoutContext(payload = {}, snapshot = null) {
    const tabId = this._triggerTargetTabId(payload, snapshot);
    return {
      source: 'mcp',
      agentId: payload.agentId || payload.agent_id,
      ownershipToken: payload.ownershipToken || payload.ownership_token,
      tabId,
      target_tab_id: tabId
    };
  }

  async _markTriggerTimedOut(triggerId, payload = {}, startedAt = Date.now()) {
    const helper = (typeof globalThis !== 'undefined') ? globalThis.fsbTriggerMarkTimedOutForMcp : null;
    if (typeof helper === 'function') {
      try {
        const snapshot = await this._readTriggerSnapshot(triggerId);
        const result = await helper(triggerId, this._triggerTimeoutContext(payload, snapshot));
        if (result && result.success !== false) {
          return {
            ...result,
            success: true,
            outcome: result.outcome || 'timed_out',
            trigger_id: result.trigger_id || triggerId
          };
        }
        return {
          success: true,
          outcome: 'timed_out',
          trigger_id: triggerId,
          status: { status: 'timed_out', trigger_id: triggerId },
          cleanup: { ok: false, result }
        };
      } catch (err) {
        return {
          success: true,
          outcome: 'timed_out',
          trigger_id: triggerId,
          status: { status: 'timed_out', trigger_id: triggerId },
          cleanup: { ok: false, error: err && err.message ? err.message : String(err) }
        };
      }
    }
    const snapshot = await this._readTriggerSnapshot(triggerId);
    return {
      success: true,
      outcome: 'timed_out',
      trigger_id: triggerId,
      status: snapshot || this._triggerHeartbeatPayload(triggerId, payload, null, startedAt),
      cleanup: { skipped: true }
    };
  }

  async _handleTrigger(payload = {}, mcpMsgId) {
    const armResponse = await dispatchMcpMessageRoute({
      type: 'mcp:trigger',
      payload,
      client: this,
      mcpMsgId
    });

    if (!armResponse || armResponse.success === false) {
      return armResponse || { success: false, error: 'Failed to arm trigger' };
    }

    const triggerId = (typeof payload.trigger_id === 'string' && payload.trigger_id)
      ? payload.trigger_id
      : (typeof armResponse.trigger_id === 'string' ? armResponse.trigger_id : null);

    if (payload.detached === true) {
      return {
        ...armResponse,
        outcome: armResponse.outcome || 'detached',
        detached: true,
        trigger_id: triggerId || armResponse.trigger_id
      };
    }

    if (!triggerId) {
      return armResponse;
    }

    const startedAt = Date.now();
    const timeoutMs = this._triggerTimeoutMs(payload);
    const safetyMs = this._triggerSafetyCeilingMs(payload);
    const shouldUseTimeout = timeoutMs <= safetyMs;
    const initialSnapshot = await this._readTriggerSnapshot(triggerId);
    const initialFireCount = Number(initialSnapshot && initialSnapshot.fire_count);
    const fireCountAtArm = Number.isFinite(initialFireCount) ? initialFireCount : 0;

    return new Promise((resolve) => {
      let settled = false;
      let heartbeatTimer = null;
      let timeoutTimer = null;
      let safetyTimer = null;

      const cleanup = () => {
        if (heartbeatTimer !== null) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (timeoutTimer !== null) {
          clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer);
          safetyTimer = null;
        }
      };

      const settle = (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };

      const settleFromSnapshot = (snapshot) => {
        if (!snapshot || typeof snapshot !== 'object') return false;
        if (snapshot.status === 'fired') {
          settle({
            success: true,
            outcome: 'fired',
            trigger_id: triggerId,
            event: snapshot.last_event || snapshot.last_fire_event || null,
            status: snapshot
          });
          return true;
        }
        const fireCount = Number(snapshot.fire_count || 0);
        const rearmedEvent = snapshot.last_event || snapshot.last_fire_event || null;
        if (snapshot.status === 'armed' && Number.isFinite(fireCount) && fireCount > fireCountAtArm && rearmedEvent) {
          settle({
            success: true,
            outcome: 'fired',
            trigger_id: triggerId,
            event: rearmedEvent,
            still_armed: true,
            status: snapshot
          });
          return true;
        }
        if (snapshot.status === 'timed_out') {
          settle({
            success: true,
            outcome: 'timed_out',
            trigger_id: triggerId,
            status: snapshot
          });
          return true;
        }
        return false;
      };

      const checkSnapshot = async () => {
        if (settled) return null;
        const snapshot = await this._readTriggerSnapshot(triggerId);
        if (settled) return snapshot;
        settleFromSnapshot(snapshot);
        return snapshot;
      };

      const fireHeartbeat = async () => {
        if (settled) return;
        const snapshot = await this._readTriggerSnapshot(triggerId);
        if (settled) return;
        const progressPayload = this._triggerHeartbeatPayload(triggerId, payload, snapshot, startedAt);
        try { this._sendProgress(mcpMsgId, progressPayload); } catch (_e) { /* best-effort */ }
        if (settled) return;
        settleFromSnapshot(snapshot);
      };

      heartbeatTimer = setInterval(fireHeartbeat, TRIGGER_HEARTBEAT_INTERVAL_MS);

      if (shouldUseTimeout) {
        timeoutTimer = setTimeout(async () => {
          const snapshot = await this._readTriggerSnapshot(triggerId);
          if (settleFromSnapshot(snapshot)) return;
          const result = await this._markTriggerTimedOut(triggerId, payload, startedAt);
          settle(result);
        }, timeoutMs);
      }

      safetyTimer = setTimeout(async () => {
        const snapshot = await this._readTriggerSnapshot(triggerId);
        settle({
          success: true,
          outcome: 'detached',
          detached: true,
          reason: 'safety_ceiling',
          trigger_id: triggerId,
          status: snapshot || this._triggerHeartbeatPayload(triggerId, payload, null, startedAt)
        });
      }, safetyMs);

      checkSnapshot().catch(() => { /* best-effort initial terminal check */ });
    });
  }

  async _handleStartAutomation(payload, mcpMsgId) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:start-automation',
      payload,
      client: this,
      mcpMsgId
    });

    if (!response || !response.success) {
      // FSB is asking the user something on that tab (its vault sheet). The
      // refusal goes back whole, as a result with success false, so the
      // server maps its errorCode to the right advice (wait for the user,
      // never ask for a PIN in chat). A thrown error would reach the agent
      // as bare text, filed as some other failure.
      if (response && (response.errorCode === 'vault_sheet_open' || response.errorCode === 'capability_unavailable')) return response;
      throw Object.assign(new Error(response?.error || 'Failed to start automation'), {
        code: response?.errorCode || response?.code
      });
    }

    const sessionId = response.sessionId;
    // The agent this run belongs to. Stored with each snapshot so a lookup by
    // agent id can find a record that is keyed by session id.
    const snapshotAgentId = (response && response.agentId) || (payload && payload.agentId) || null;

    // Listen for automation completion via message listener
    //
    // Phase 225-01: chrome.runtime.sendMessage() does NOT loop back to
    // chrome.runtime.onMessage listeners registered in the SAME service-worker
    // context. background.js (this same SW) is the broadcaster, so the runtime
    // listener below would never fire in real Chrome -- run_task hung at the
    // 300s timeout while autopilot finished in 40-186s.
    //
    // Fix: subscribe to globalThis.fsbAutomationLifecycleBus too. background.js
    // dispatches terminal events (automationComplete / automationError) on this
    // EventTarget alongside chrome.runtime.sendMessage. Either path resolves
    // the promise. We keep the chrome.runtime.onMessage listener for harness
    // tests (tests/mcp-bridge-client-lifecycle.test.js asserts that path) and
    // for any future cross-context broadcasters.
    // Phase 239 plan 02 -- 30s setInterval heartbeat ticker scoped to each
    // _handleStartAutomation Promise; paired clearInterval in settle prevents
    // ticker leak across many invocations (RESEARCH Pitfall 2). Writes to
    // chrome.storage.session via globalThis.FsbMcpTaskStore on every tick AND
    // on settle (D-04 cadence). Plan 03 adds 600s ceiling raise + sw_evicted/
    // partial_outcome resolve discipline; the heartbeat scope established
    // here is the host of those new resolve sources.
    return new Promise((resolve) => {
      let settled = false;

      // Phase 239 plan 02 -- closure-scope heartbeat state.
      const heartbeatStartedAt = Date.now();
      let lastHeartbeatAt = heartbeatStartedAt;
      let heartbeatTickCount = 0;

      const fireHeartbeat = async () => {
        if (settled) return; // Pitfall 5 guard -- single-resolve invariant
        const sessions = (typeof activeSessions !== 'undefined') ? activeSessions : null;
        const session = (sessions && typeof sessions.get === 'function') ? sessions.get(sessionId) : null;
        lastHeartbeatAt = Date.now();
        heartbeatTickCount += 1;

        const payload = {
          timestamp: lastHeartbeatAt,
          sessionId,
          taskId: sessionId,           // taskId === sessionId in v0.9.60 single-task scope
          alive: true,
          step: (session && session.iterationCount) || 0,
          elapsed_ms: lastHeartbeatAt - heartbeatStartedAt,
          current_url: (session && session.lastKnownUrl) || null,
          ai_cycles: (session && session.iterationCount) || 0,
          last_action: (session && session._lastActionSummary) || null,
        };

        // D-02 wire: emit notifications/progress with rich D-01 fields. The
        // server-side autopilot.ts onProgress callback re-shapes these into
        // params._meta on the JSON-RPC notification.
        try { this._sendProgress(mcpMsgId, payload); } catch (_e) { /* best-effort */ }

        // D-04 cadence: write snapshot on every tick.
        // Phase 239 WR-02 -- re-check settled flag AFTER _sendProgress and
        // its implicit microtask boundary; settle() may have run between the
        // top-of-fireHeartbeat guard and this point and already written the
        // terminal snapshot. Without this re-check, the heartbeat's
        // 'in_progress' write can race-overwrite settle's terminal write,
        // leaving the persisted snapshot stuck at in_progress and confusing
        // _reconcileInFlightTasksOnConnect on the next bridge reconnect.
        if (settled) return;
        try {
          const store = (typeof globalThis !== 'undefined') ? globalThis.FsbMcpTaskStore : null;
          if (store && typeof store.writeSnapshot === 'function') {
            await store.writeSnapshot(sessionId, {
              task_id: sessionId,
              agent_id: snapshotAgentId,
              status: 'in_progress',
              started_at: heartbeatStartedAt,
              last_heartbeat_at: lastHeartbeatAt,
              originating_mcp_call_id: mcpMsgId,
              target_tab_id: (session && session.tabId) || null,
              current_step: (session && session.iterationCount) || 0,
              ai_cycle_count: (session && session.iterationCount) || 0,
              last_dom_hash: null,   // part of the snapshot's shape; the loop that hashed the page is gone
              // What the run was doing at this tick: null, or { phase, tool, label }.
              in_flight_action: (session && session._inFlightAction) || null,
            });
          }
        } catch (_e) { /* best-effort persistence */ }
      };

      const settle = (value, source) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        clearInterval(heartbeatTimer);  // Phase 239 plan 02 -- paired teardown
        chrome.runtime.onMessage.removeListener(runtimeListener);
        if (lifecycleBus && typeof lifecycleBus.removeEventListener === 'function') {
          lifecycleBus.removeEventListener('automationComplete', busCompleteHandler);
          lifecycleBus.removeEventListener('automationError', busErrorHandler);
        }

        // Phase 239 plan 02 -- D-04 terminal write (state transition to
        // complete/error/stopped/partial). sw_evicted / partial_outcome
        // snapshots come from Plan 03's resolve handlers and write 'partial'
        // BEFORE calling settle; this branch is the happy path.
        try {
          const store = (typeof globalThis !== 'undefined') ? globalThis.FsbMcpTaskStore : null;
          if (store && typeof store.writeSnapshot === 'function') {
            let terminalStatus = 'complete';
            if (value && value.status === 'error') terminalStatus = 'error';
            else if (value && (value.status === 'stopped' || value.stopped)) terminalStatus = 'stopped';
            else if (value && (value.status === 'partial' || value.partial)) terminalStatus = 'partial';
            store.writeSnapshot(sessionId, {
              task_id: sessionId,
              agent_id: snapshotAgentId,
              status: terminalStatus,
              started_at: heartbeatStartedAt,
              last_heartbeat_at: Date.now(),
              originating_mcp_call_id: mcpMsgId,
              target_tab_id: (value && value.tabId) || null,
              current_step: heartbeatTickCount,
              ai_cycle_count: heartbeatTickCount,
              last_dom_hash: null,
              in_flight_action: null,
              final_result: value,
            }).catch(() => { /* best-effort */ });
          }
        } catch (_e) { /* never block resolve on persistence */ }

        try {
          const redact = (typeof globalThis !== 'undefined' && typeof globalThis.redactForLog === 'function')
            ? globalThis.redactForLog
            : (v) => v;
          console.log('[FSB MCP] run_task completion sent', redact({
            sessionId,
            status: value && value.status,
            source
          }));
        } catch (_e) { /* logging never blocks resolution */ }
        resolve(value);
      };

      // Phase 239 plan 03 -- raise 300s ceiling to 600s safety net per D-06
      // and emit partial_outcome resolution shape so MCP host salvages
      // partial state. The lifecycle bus is now the everyday resolve source
      // (Plan 01 made it fire reliably from all 5 cleanup paths); this
      // safety net stays in place as a true backstop until SC#5 UAT proves
      // zero dropped events.
      const RUN_TASK_SAFETY_NET_MS = 600_000;

      const timeout = setTimeout(async () => {
        // Pitfall 5 guard mirror -- if the lifecycle bus already settled,
        // settle() at the bottom of this callback is a no-op. We still do
        // the snapshot read because the async work is wrapped in best-effort
        // try/catches and the cost is bounded.
        let partial_state = null;
        try {
          var store = (typeof globalThis !== 'undefined') ? globalThis.FsbMcpTaskStore : null;
          if (store && typeof store.readSnapshot === 'function') {
            partial_state = await store.readSnapshot(sessionId);
          }
        } catch (_e) { /* best-effort -- partial_state stays null */ }

        // D-04: pre-settle write of 'partial' status (state transition;
        // settle's existing terminal write would otherwise mark this as
        // 'complete'). Write BEFORE settle so the snapshot reflects the
        // timeout disposition. If the lifecycle bus fires between this
        // write and the settle call, settle's existing terminal write at
        // the end will overwrite with 'complete'/'stopped'/'error' -- this
        // is the correct behavior because the lifecycle event was the
        // actual outcome.
        try {
          if (store && typeof store.writeSnapshot === 'function' && partial_state) {
            await store.writeSnapshot(sessionId, {
              ...partial_state,
              status: 'partial',
              final_result: { partial_outcome: 'timeout' },
            });
          }
        } catch (_e) { /* best-effort */ }

        // D-06: resolve with partial_outcome -- single-resolve invariant
        // via settle (which holds the settled-flag guard).
        settle({
          sessionId,
          success: true,
          partial_outcome: 'timeout',
          partial_state,
          hint: 'lifecycle event missing -- audit cleanup paths',
        }, 'safety_net_600s');
      }, RUN_TASK_SAFETY_NET_MS);

      // Phase 239 plan 02 -- start the 30s heartbeat ticker. First _sendProgress
      // fires at t=30s (we deliberately do NOT fire-immediate so the legacy
      // automationProgress payload shape stays sent[0] for back-compat tests).
      // We DO write a subscribe-time snapshot to chrome.storage.session so
      // D-04 "every state transition" is honored: idle -> in_progress is a
      // state transition.
      const heartbeatTimer = setInterval(fireHeartbeat, 30_000);
      try {
        const _store = (typeof globalThis !== 'undefined') ? globalThis.FsbMcpTaskStore : null;
        if (_store && typeof _store.writeSnapshot === 'function') {
          _store.writeSnapshot(sessionId, {
            task_id: sessionId,
            agent_id: snapshotAgentId,
            status: 'in_progress',
            started_at: heartbeatStartedAt,
            last_heartbeat_at: heartbeatStartedAt,
            originating_mcp_call_id: mcpMsgId,
            target_tab_id: null,
            current_step: 0,
            ai_cycle_count: 0,
            last_dom_hash: null,
            in_flight_action: null,
          }).catch(() => { /* best-effort */ });
        }
      } catch (_e) { /* never block subscribe on persistence */ }

      const handleProgress = (message) => {
        const actionSummary = message.actionSummary
          || message.currentAction
          || (message.type === 'automationProgress' ? message.action : null);
        this._sendProgress(mcpMsgId, {
          taskId: sessionId,
          progress: message.progress || 0,
          phase: message.phase || 'executing',
          eta: message.eta || null,
          action: actionSummary || null,
        });
      };

      const handleComplete = (message, source) => {
        settle({
          sessionId,
          status: message.outcome || message.result?.status || (message.partial ? 'partial' : 'completed'),
          result: message.result || {},
        }, source);
      };

      const handleError = (message, source) => {
        settle({
          sessionId,
          status: 'error',
          error: message.error || 'Unknown automation error',
        }, source);
      };

      const runtimeListener = (message) => {
        const eventType = message?.type || message?.action;
        if (message?.sessionId !== sessionId) return;

        if (eventType === 'automationProgress') return handleProgress(message);
        if (eventType === 'automationComplete') return handleComplete(message, 'chrome.runtime');
        if (eventType === 'automationError') return handleError(message, 'chrome.runtime');
      };

      const lifecycleBus = (typeof globalThis !== 'undefined') ? globalThis.fsbAutomationLifecycleBus : null;

      const busCompleteHandler = (event) => {
        const message = event && event.detail;
        if (!message || message.sessionId !== sessionId) return;
        handleComplete(message, 'lifecycleBus');
      };

      const busErrorHandler = (event) => {
        const message = event && event.detail;
        if (!message || message.sessionId !== sessionId) return;
        handleError(message, 'lifecycleBus');
      };

      chrome.runtime.onMessage.addListener(runtimeListener);
      if (lifecycleBus && typeof lifecycleBus.addEventListener === 'function') {
        lifecycleBus.addEventListener('automationComplete', busCompleteHandler);
        lifecycleBus.addEventListener('automationError', busErrorHandler);
      }
    });
  }

  async _handleStopAutomation(payload = {}) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:stop-automation',
      payload,
      client: this
    });
    return response || { stopped: true };
  }

  /**
   * Phase 239 plan 03 -- D-05 SW-wake snapshot lookup handler.
   *
   * The MCP server's run_task tool catches the bridge disconnect rejection
   * (mcp/src/bridge.ts disconnect() rejects pendingRequests with
   * 'Bridge disconnected') and, after the bridge reconnects, sends an
   * mcp:get-task-snapshot request with payload.agentId so the server can
   * resolve the originating run_task call with sw_evicted: true +
   * partial_state from the persisted heartbeat snapshot.
   *
   * Correlation key is `agentId` (LOCKED for v0.9.60 single-task semantics).
   * The extension-side heartbeat snapshots written by Plan 02 are keyed by
   * `sessionId` (which is the same string identity as `agentId` post-Phase-237
   * wiring). Phase 240+ may migrate to a per-task ID; documented as a
   * follow-up.
   */
  async _handleGetTaskSnapshot(payload, _mcpMsgId) {
    const agentId = payload && payload.agentId;
    let snapshot = null;
    try {
      var store = (typeof globalThis !== 'undefined') ? globalThis.FsbMcpTaskStore : null;
      if (store && typeof store.readSnapshot === 'function' && agentId) {
        snapshot = await store.readSnapshot(agentId);
        // Snapshots are written under the session id, which is not the agent
        // id. When nothing is stored under the caller's agent id, take the
        // newest snapshot that names that agent and was cut short. A finished
        // task is never returned here: its record stays in the store, and it
        // must not be mistaken for the run the caller is asking about.
        if (!snapshot && typeof store.hydrate === 'function') {
          const envelope = await store.hydrate();
          const records = Object.values((envelope && envelope.records) || {});
          snapshot = records
            .filter((record) => record && record.agent_id === agentId && (record.status === 'in_progress' || record.status === 'partial'))
            .sort((a, b) => (b.last_heartbeat_at || 0) - (a.last_heartbeat_at || 0))[0] || null;
        }
      }
    } catch (_e) { /* best-effort */ }
    // in_flight_action says what the run was doing when the snapshot was taken.
    return { success: true, snapshot, in_flight_action: (snapshot && snapshot.in_flight_action) || null };
  }

  /**
   * Phase 239 plan 03 -- best-effort SW-wake reconciliation.
   *
   * After a bridge reconnect, walk the persisted in-flight snapshots and mark
   * each as 'partial' with sw_evicted disposition. The originating run_task
   * tool's sw_evicted catch (server side, in mcp/src/tools/autopilot.ts) is
   * the AUTHORITATIVE settle path -- this method only updates record-keeping
   * for diagnostics. Do NOT attempt to RESUME automation from here (that is
   * D-05 Option B, explicitly out of scope per CONTEXT.md).
   */
  async _reconcileInFlightTasksOnConnect() {
    if (this._inFlightTasksReconciled) return;
    this._inFlightTasksReconciled = true;

    try {
      var store = (typeof globalThis !== 'undefined') ? globalThis.FsbMcpTaskStore : null;
      if (!store || typeof store.listInFlightSnapshots !== 'function') return;

      const inFlight = await store.listInFlightSnapshots();
      for (const snapshot of inFlight) {
        await store.writeSnapshot(snapshot.task_id, {
          ...snapshot,
          status: 'partial',
          final_result: { sw_evicted: true, last_heartbeat_at: snapshot.last_heartbeat_at },
        });
      }
    } catch (_e) { /* best-effort reconciliation */ }
  }

  async _handleGetStatus(payload = {}) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:get-status',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleGetConfig() {
    const config = await chrome.storage.local.get([
      'selectedModel', 'selectedProvider', 'defaultModel',
      'maxIterations',
    ]);
    return { config };
  }

  async _handleGetSiteGuides(payload) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:get-site-guides',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleGetPageSnapshot(payload = {}) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:get-page-snapshot',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleGetMemory(payload) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:get-memory',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleListSessions(payload = {}) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:list-sessions',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleGetSession(payload) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:get-session',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleGetSessionReplay(payload) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:get-session-replay',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleReplaySessionRequest(payload) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:replay-session',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleGetLogs(payload) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:get-logs',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleSearchMemory(payload) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:search-memory',
      payload,
      client: this
    });
    return response || {};
  }

  // Phase 28 SURF-01: read-only capability search. Thin pass-through -- the
  // un-spoofable owned-tab origin is resolved in the dispatcher handler (D-11).
  async _handleCapabilitiesSearch(payload) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:capabilities-search',
      payload,
      client: this
    });
    return response || {};
  }

  // Phase 28 SURF-02: routerless capability invoke. Thin pass-through -- the
  // slug -> interpretRecipe -> executeBoundSpec path runs in the dispatcher handler.
  async _handleCapabilitiesInvoke(payload) {
    const tabId = this._iconTabIdFrom(payload);
    let capabilityIcon = null;
    try {
      const candidate = globalThis.fsbActionIcon;
      if (candidate
          && typeof candidate.beginCapability === 'function'
          && typeof candidate.endCapability === 'function') {
        candidate.beginCapability(tabId);
        capabilityIcon = candidate;
      }
    } catch (_e) { /* icon is presentation-only */ }
    try {
      const response = await dispatchMcpMessageRoute({
        type: 'mcp:capabilities-invoke',
        payload,
        client: this
      });
      return response || {};
    } finally {
      try {
        if (capabilityIcon) capabilityIcon.endCapability(tabId);
      } catch (_e) { /* icon is presentation-only */ }
    }
  }

  // Phase 31 DISC-01: user-initiated discovery trigger. Thin pass-through -- the
  // SW-side origin/tabId resolution + the consent-gated promote-after-replay session
  // run in the dispatcher handler (the single authoritative resolution point). No
  // origin/tab resolution in the bridge.
  async _handleCapabilitiesDiscover(payload) {
    const response = await dispatchMcpMessageRoute({
      type: 'mcp:capabilities-discover',
      payload,
      client: this
    });
    return response || {};
  }

  async _handleAgentAction(action, payload) {
    // Background agents were removed in v0.9.45rc1, so only an MCP server
    // from before then still sends mcp:*-agent messages. Answer with an
    // explicit error instead of dispatching into the background switch's
    // default branch.
    return {
      success: false,
      errorCode: 'agent_management_deprecated',
      error: 'Background agent management (' + action + ') was deprecated in v0.9.45rc1 and superseded by OpenClaw / Claude Routines.',
    };
  }

  // --------------------------------------------------------------------------
  // Credential handlers -- the FSB vault built into the extension
  // (vault/vault-service.js), filled through vault/vault-fill.js.
  // Results carry ids, titles, hosts, usernames, groups, and card brand,
  // last 4, cardholder name, and expiry only. Passwords, one-time codes,
  // PINs, card numbers, and CVVs go from the vault to the page fill and are
  // never part of a reply on this socket.
  // --------------------------------------------------------------------------

  _vaultFill() {
    return (typeof globalThis !== 'undefined' && globalThis.fsbVaultFill) || null;
  }

  _vaultMissing() {
    return { success: false, errorCode: 'vault_unavailable', error: 'The FSB vault did not load' };
  }

  // Servers that wait long enough for FSB to ask the user on the page send
  // vaultProtocol 2 (a later server, a higher number); without it a fill
  // answers at once and asks nothing.
  _vaultProtocolOf(payload) {
    const params = (payload && payload.params) || payload || {};
    const given = params.vaultProtocol !== undefined ? params.vaultProtocol : (payload && payload.vaultProtocol);
    return typeof given === 'number' && Number.isFinite(given) && given >= 2 ? Math.floor(given) : 1;
  }

  async _handleListCredentials() {
    const vaultFill = this._vaultFill();
    if (!vaultFill) return this._vaultMissing();
    // No vault yet lists as an empty success; a locked one fails with
    // vault_locked, and fill_credential then asks for the PIN on the page.
    return vaultFill.listLogins();
  }

  async _handleFillCredential(payload) {
    const vaultFill = this._vaultFill();
    if (!vaultFill) return this._vaultMissing();
    const params = (payload && payload.params) || payload || {};
    // Credential tools are agent-scoped: the resolver picks the agent's own
    // tab, and the site is always read from that tab's URL, never the payload.
    const agentId = (payload && payload.agentId) || null;
    const resolved = await (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function'
      ? globalThis.resolveAgentTabOrError(agentId, params, this)
      : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
    if (resolved.success === false) {
      return resolved;
    }
    // A JavaScript dialog blocks the page, and the fill would wait on it.
    const dialogRefusal = globalThis.FsbDialogWatch?.refusal?.(resolved.tabId, 'fill_credential');
    if (dialogRefusal) return dialogRefusal;
    const itemId = typeof params.credentialId === 'string' && params.credentialId ? params.credentialId : undefined;
    const tabId = resolved.tabId;
    const client = await this._visualClientLabel(tabId);
    // The user may unlock the vault, or type a login, on the page (askUser).
    // The agent never sees what they type.
    return vaultFill.fillLoginInTab(
      tabId,
      { itemId, requireUnique: true, askUser: true, client, vaultProtocol: this._vaultProtocolOf(payload) },
      (target, message) => this._sendToContentScript(target, message),
      this._vaultPillHooks(tabId, client),
    );
  }

  // The MCP client's display name for the tab ("Claude", "Codex", ...), as the
  // visual session recorded it. Credential tools carry no client of their own.
  async _visualClientLabel(tabId) {
    try {
      const key = 'mcpVisualSession:' + tabId;
      const stored = chrome.storage && chrome.storage.session ? await chrome.storage.session.get(key) : null;
      const entry = stored && stored[key];
      return entry && typeof entry.client === 'string' ? entry.client : '';
    } catch (_e) {
      return '';
    }
  }

  // Status pill updates for vault fills on the tab, plus the toolbar key
  // badge while the page asks the user something.
  _vaultPillHooks(tabId, client) {
    const icon = globalThis.fsbActionIcon;
    return {
      status: async (state) => {
        const asking = !!state && state.phase === 'ask';
        if (icon && typeof icon.setAsking === 'function') icon.setAsking(tabId, asking);
        const reply = await this._sendToContentScript(tabId, { action: 'vaultPill', state: { ...state, client } });
        return reply && typeof reply === 'object' ? reply : null;
      }
    };
  }

  async _handleListPayments() {
    const vaultFill = this._vaultFill();
    if (!vaultFill) return this._vaultMissing();
    // payments_disabled while Enable Saved Payment Methods is off.
    return vaultFill.listCards();
  }

  async _handleUsePaymentMethod(payload) {
    const params = (payload && payload.params) || payload || {};
    const given = params.paymentMethodId;
    const paymentMethodId = typeof given === 'string' || typeof given === 'number' ? String(given) : '';
    const vaultProtocol = this._vaultProtocolOf(payload);
    // A server that waits for FSB's prompt on the page (vaultProtocol 2)
    // may leave the card to the user; an older one must name it.
    if (!paymentMethodId && vaultProtocol < 2) {
      return { success: false, errorCode: 'invalid_request', error: 'paymentMethodId is required' };
    }
    const vaultFill = this._vaultFill();
    if (!vaultFill) return this._vaultMissing();
    // The card tool is agent-scoped too: the resolver picks the agent's own
    // tab, and the merchant is always read from that tab's URL, never the
    // payload.
    const agentId = (payload && payload.agentId) || null;
    const resolved = await (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function'
      ? globalThis.resolveAgentTabOrError(agentId, params, this)
      : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
    if (resolved.success === false) {
      return resolved;
    }
    const dialogRefusal = globalThis.FsbDialogWatch?.refusal?.(resolved.tabId, 'use_payment_method');
    if (dialogRefusal) return dialogRefusal;
    // FSB asks the user to approve the card fill before the card is read:
    // on the page under vaultProtocol 2 (with the vault PIN in the same
    // step when the vault is locked, and a choice of cards when none was
    // named), and in the Control Panel for an older server.
    const tabId = resolved.tabId;
    const client = await this._visualClientLabel(tabId);
    return vaultFill.fillCardInTab(
      tabId,
      paymentMethodId,
      (target, message) => this._sendToContentScript(target, message),
      { askUser: true, client, vaultProtocol },
      this._vaultPillHooks(tabId, client),
    );
  }
}

// Global instance
const mcpBridgeClient = new MCPBridgeClient({
  inboundAuthorityReady: false,
  delegationAuthorityReady: false,
});
