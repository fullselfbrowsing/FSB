'use strict';

// In Chrome extension importScripts context, registry helpers
// are globals from ai/tool-definitions.js. In Node.js/tests, fall back to require().
var _mcp_defs = (typeof TOOL_REGISTRY !== 'undefined')
  ? { TOOL_REGISTRY, getToolByName, getToolByNameOrVerb }
  : (typeof require !== 'undefined' ? require('../ai/tool-definitions.js') : {});
var _mcp_getToolByName = _mcp_defs.getToolByName;
var _mcp_getToolByNameOrVerb = _mcp_defs.getToolByNameOrVerb;

// Phase 245 D-07: global toggle for change_report emission. Hydrated from
// chrome.storage.local.fsbChangeReportsEnabled at module load and refreshed
// via chrome.storage.onChanged. Default true. When false, the dispatcher
// skips harvest instrumentation entirely (zero overhead).
let fsbChangeReportsEnabled = true;
try {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local
      && typeof chrome.storage.local.get === 'function') {
    chrome.storage.local.get('fsbChangeReportsEnabled', (data) => {
      try {
        const v = data && data.fsbChangeReportsEnabled;
        if (typeof v === 'boolean') fsbChangeReportsEnabled = v;
      } catch (_e) { /* hydration best-effort */ }
    });
    if (chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
      chrome.storage.onChanged.addListener((changes, area) => {
        try {
          if (area === 'local' && changes && Object.prototype.hasOwnProperty.call(changes, 'fsbChangeReportsEnabled')) {
            const nv = changes.fsbChangeReportsEnabled.newValue;
            if (typeof nv === 'boolean') fsbChangeReportsEnabled = nv;
          }
        } catch (_e) { /* listener best-effort */ }
      });
    }
  }
} catch (_e) { /* chrome.storage unavailable in test harness; default stays true */ }

function _getChangeReportsEnabled() { return fsbChangeReportsEnabled; }
function _setChangeReportsEnabledForTest(v) { fsbChangeReportsEnabled = !!v; }
var _mcp_visual_defs = (typeof MCPVisualSessionUtils !== 'undefined')
  ? MCPVisualSessionUtils
  : (typeof require !== 'undefined' ? require('../utils/mcp-visual-session.js') : {});
var _mcp_normalizeVisualClientLabel = _mcp_visual_defs.normalizeMcpVisualClientLabel;
var _mcp_getAllowedVisualClientLabels = _mcp_visual_defs.getAllowedMcpVisualClientLabels;

const MCP_NAVIGATION_RECOVERY_TOOLS = ['navigate', 'open_tab', 'switch_tab', 'list_tabs'];
const MCP_ROUTE_RECOVERY_HINT = 'Use an explicitly supported MCP route or a navigation recovery tool.';
const MCP_PHASE199_EXCLUDED_BACKGROUND_TOOLS = new Set(['fill_credential', 'fill_payment_method']);
const MCP_CLAIMABLE_RECOVERY_TOOLS = new Set(['navigate', 'switch_tab']);

// Quick task 260524-7n9 -- storage key that mirrors the per-agent client-label
// cache (_agentClientLabelCache, declared further below) to chrome.storage.session
// so popup + sidepanel UI surfaces (different contexts from the SW where the
// in-memory cache lives) can read the canonical MCP client name for the chip.
// Map shape: { [agentId: string]: clientLabel: string }, e.g.
//   { 'agent_aaa': 'Claude', 'agent_bbb': 'Codex' }.
// Persistence is fire-and-forget on the dispatcher hot path; the helper
// _persistAgentClientLabel below catches every failure mode.
const FSB_AGENT_CLIENT_LABELS_KEY = 'fsbAgentClientLabels';
const MCP_TASK_OUTCOME_STATUS = Object.freeze({
  complete_task: 'completed',
  partial_task: 'partial',
  fail_task: 'failed'
});

const MCP_PHASE199_TOOL_ROUTES = {
  navigate: { routeFamily: 'browser', handler: handleNavigateRoute },
  go_back: { routeFamily: 'browser', handler: handleNavigationHistoryRoute },
  go_forward: { routeFamily: 'browser', handler: handleNavigationHistoryRoute },
  refresh: { routeFamily: 'browser', handler: handleNavigationHistoryRoute },
  open_tab: { routeFamily: 'browser', handler: handleOpenTabRoute },
  switch_tab: { routeFamily: 'browser', handler: handleSwitchTabRoute },
  close_tab: { routeFamily: 'browser', handler: handleCloseTabRoute },
  list_tabs: { routeFamily: 'browser', handler: handleListTabsRoute },
  start_visual_session: { routeFamily: 'visual-session', messageType: 'mcp:start-visual-session', handler: handleToolAliasRoute },
  end_visual_session: { routeFamily: 'visual-session', messageType: 'mcp:end-visual-session', handler: handleToolAliasRoute },
  execute_js: { routeFamily: 'browser', handler: handleExecuteJsRoute },
  upload_file: { routeFamily: 'browser', handler: handleUploadFileRoute },
  run_task: { routeFamily: 'autopilot', messageType: 'mcp:start-automation', handler: handleToolAliasRoute },
  stop_task: { routeFamily: 'autopilot', messageType: 'mcp:stop-automation', handler: handleToolAliasRoute },
  get_task_status: { routeFamily: 'autopilot', messageType: 'mcp:get-status', handler: handleToolAliasRoute },
  trigger: { routeFamily: 'trigger', messageType: 'mcp:trigger', handler: handleToolAliasRoute },
  stop_trigger: { routeFamily: 'trigger', messageType: 'mcp:stop-trigger', handler: handleToolAliasRoute },
  get_trigger_status: { routeFamily: 'trigger', messageType: 'mcp:get-trigger-status', handler: handleToolAliasRoute },
  list_triggers: { routeFamily: 'trigger', messageType: 'mcp:list-triggers', handler: handleToolAliasRoute },
  get_site_guide: { routeFamily: 'read-only', messageType: 'mcp:get-site-guides', handler: handleToolAliasRoute },
  get_page_snapshot: { routeFamily: 'read-only', messageType: 'mcp:get-page-snapshot', handler: handleToolAliasRoute },
  list_sessions: { routeFamily: 'observability', messageType: 'mcp:list-sessions', handler: handleToolAliasRoute },
  get_session_detail: { routeFamily: 'observability', messageType: 'mcp:get-session', handler: handleToolAliasRoute },
  get_session_replay: { routeFamily: 'observability', messageType: 'mcp:get-session-replay', handler: handleToolAliasRoute },
  replay_session: { routeFamily: 'replay', messageType: 'mcp:replay-session', handler: handleToolAliasRoute },
  get_logs: { routeFamily: 'observability', messageType: 'mcp:get-logs', handler: handleToolAliasRoute },
  search_memory: { routeFamily: 'observability', messageType: 'mcp:search-memory', handler: handleToolAliasRoute },
  get_memory_stats: { routeFamily: 'observability', messageType: 'mcp:get-memory', handler: handleToolAliasRoute },
  read_page: { routeFamily: 'read-only', messageType: 'mcp:read-page', handler: handleToolAliasRoute },
  get_dom_snapshot: { routeFamily: 'read-only', messageType: 'mcp:get-dom', handler: handleToolAliasRoute },
  report_progress: { routeFamily: 'task-status', handler: handleReportProgressRoute },
  complete_task: { routeFamily: 'task-status', handler: handleCompleteTaskRoute },
  partial_task: { routeFamily: 'task-status', handler: handlePartialTaskRoute },
  fail_task: { routeFamily: 'task-status', handler: handleFailTaskRoute }
};

const MCP_PHASE199_MESSAGE_ROUTES = {
  'mcp:get-tabs': { routeFamily: 'read-only', helperName: '_handleGetTabs' },
  'mcp:capture-screenshot': { routeFamily: 'developer-uat', handler: handleCaptureScreenshotMessageRoute },
  'mcp:get-diagnostics': { routeFamily: 'diagnostics', handler: handleGetDiagnosticsMessageRoute },
  'mcp:get-site-guides': { routeFamily: 'read-only', handler: handleGetSiteGuidesRoute },
  'mcp:get-page-snapshot': { routeFamily: 'read-only', handler: handleGetPageSnapshotRoute },
  'mcp:get-dom': { routeFamily: 'read-only', helperName: '_handleGetDOM' },
  'mcp:read-page': { routeFamily: 'read-only', helperName: '_handleReadPage' },
  'mcp:start-visual-session': { routeFamily: 'visual-session', handler: handleStartVisualSessionRoute },
  'mcp:end-visual-session': { routeFamily: 'visual-session', handler: handleEndVisualSessionRoute },
  'mcp:start-automation': { routeFamily: 'autopilot', handler: handleStartAutomationRoute },
  'mcp:stop-automation': { routeFamily: 'autopilot', handler: handleStopAutomationRoute },
  'mcp:get-status': { routeFamily: 'autopilot', handler: handleGetStatusRoute },
  'mcp:trigger': { routeFamily: 'trigger', handler: handleTriggerToolMessageRoute },
  'mcp:stop-trigger': { routeFamily: 'trigger', handler: handleTriggerToolMessageRoute },
  'mcp:get-trigger-status': { routeFamily: 'trigger', handler: handleTriggerToolMessageRoute },
  'mcp:list-triggers': { routeFamily: 'trigger', handler: handleTriggerToolMessageRoute },
  'mcp:list-sessions': { routeFamily: 'observability', handler: handleListSessionsMessageRoute },
  'mcp:get-session': { routeFamily: 'observability', handler: handleGetSessionMessageRoute },
  'mcp:get-session-replay': { routeFamily: 'observability', handler: handleGetSessionReplayMessageRoute },
  'mcp:replay-session': { routeFamily: 'replay', handler: handleReplaySessionRequestMessageRoute },
  'mcp:get-logs': { routeFamily: 'observability', handler: handleGetLogsMessageRoute },
  'mcp:search-memory': { routeFamily: 'observability', handler: handleSearchMemoryMessageRoute },
  'mcp:get-memory': { routeFamily: 'observability', handler: handleGetMemoryMessageRoute },
  // Phase 28/29 (SURF-01/SURF-02 + CAT D-03): lean two-tool capability surface. capabilities-search
  // is read-only (the owned-tab origin is resolved authoritatively SW-side, un-spoofable; D-11) and
  // returns <=5 ranked schema-on-hit hits. capabilities-invoke now calls the shared
  // FsbCapabilityRouter.invoke(...) -- the one engine both front doors hit (INV-02); the old
  // routerless body (getRecipeBySlug -> interpretRecipe -> executeBoundSpec) moved INTO the router's
  // T1b tier. The reroute is INTERNAL-ONLY: these wire names and handler bindings are byte-unchanged,
  // so the frozen INV-01 registry hash never moves. Typed RECIPE_* reasons surface verbatim via the
  // existing errors.ts /^RECIPE_.+$/ passthrough (no errors.ts edit).
  'mcp:capabilities-search': { routeFamily: 'capabilities', handler: handleCapabilitiesSearchMessageRoute },
  'mcp:capabilities-invoke': { routeFamily: 'capabilities', handler: handleCapabilitiesInvokeMessageRoute },
  // Phase 31 (DISC-01, D-01): the user-initiated, time-boxed discovery trigger. An
  // INTERNAL-ONLY message route with SW-side tabId resolution; the consent-gated
  // origin is read from the ACTUAL target tab (ME-02), not from payload.origin -- a
  // supplied payload.origin must match the tab origin or the route rejects. It is a
  // control surface, NOT an MCP tool schema -- it does NOT enter
  // TOOL_REGISTRY / getPublicTools, so the frozen INV-01 tool-definitions parity hash
  // is UNMOVED (gated by tool-definitions-parity + capability-mcp-surface).
  'mcp:capabilities-discover': { routeFamily: 'capabilities', handler: handleCapabilitiesDiscoverMessageRoute },
  // Phase 242: single-step ownership-gated history back. handleBackRoute
  // performs history.length precheck, chrome.tabs.goBack, settle race,
  // 5-status classification, and bindTab parity (D-08). Background-tab
  // compatible: NEVER calls chrome.tabs.update inside the handler body.
  'mcp:go-back':    { routeFamily: 'browser', handler: handleBackRoute },
  // Phase 238: agent identity routes. Resolve through globalThis.fsbAgentRegistryInstance
  // (Phase 237 registry surface). Phase 240 will validate ownership at every dispatch
  // boundary; Phase 238 is structural setup only.
  'agent:register': { routeFamily: 'agent', handler: handleAgentRegisterRoute },
  'agent:release':  { routeFamily: 'agent', handler: handleAgentReleaseRoute },
  'agent:status':   { routeFamily: 'agent', handler: handleAgentStatusRoute },
  // Phase 66.1 (SET-01/SET-02, D-06): the settings tool's two INTERNAL-ONLY
  // message routes. They are not TOOL_REGISTRY tools, so the frozen INV-01
  // registry hash is unmoved. They are reachable only through the MCP bridge
  // (MCPBridgeClient._routeMessage); chrome.runtime.onMessage handles neither,
  // so pages and content scripts cannot reach them. Writes from delegated
  // agent runs are refused inside handleSetSettingMessageRoute (D-20).
  'mcp:get-settings': { routeFamily: 'settings', handler: handleGetSettingsMessageRoute },
  'mcp:set-setting': { routeFamily: 'settings', handler: handleSetSettingMessageRoute }
};

// Non-enumerable, in-process-only recorder context. A Symbol prevents an MCP
// caller from spoofing the resolved tab/origin metadata and keeps it out of
// the bridge response JSON.
const MCP_REPLAY_RECORD_CONTEXT = Symbol('fsb-mcp-replay-record-context');
// Ingress stamp { receivedAt } from the bridge client (Phase 66, D-04): the same registry symbol under this file's own name.
const MCP_DISPATCHER_CALL_TIMING = Symbol.for('fsb.mcp.call-timing');

const MCP_VISUAL_SESSION_TASK_STATUS_TOOLS = new Set([
  'report_progress',
  'complete_task',
  'partial_task',
  'fail_task'
]);

const MCP_TRIGGER_MESSAGE_TO_TOOL_NAME = {
  'mcp:trigger': 'trigger',
  'mcp:stop-trigger': 'stop_trigger',
  'mcp:get-trigger-status': 'get_trigger_status',
  'mcp:list-triggers': 'list_triggers'
};

function createMcpRouteError(tool, routeFamily, recoveryHint = MCP_ROUTE_RECOVERY_HINT, extra = {}) {
  return {
    success: false,
    errorCode: extra.errorCode || 'mcp_route_unavailable',
    tool,
    routeFamily,
    recoveryHint: extra.recoveryHint || recoveryHint || MCP_ROUTE_RECOVERY_HINT,
    error: extra.error || `Missing direct MCP route for ${tool}`,
    ...extra
  };
}

// While FSB's vault sheet asks the user on a tab (a PIN, a login), nothing
// may click, type or take a screenshot there: the refusal
// (vault_sheet_open) from vault/vault-fill.js sheetGuard, or null.
function vaultSheetRefusal(tabId, tool, readOnly) {
  const vaultFill = typeof globalThis !== 'undefined' ? globalThis.fsbVaultFill : null;
  if (!vaultFill || typeof vaultFill.sheetGuard !== 'function' || !Number.isFinite(tabId)) return null;
  return vaultFill.sheetGuard(tabId, tool, readOnly === true);
}

// What a route returns leaves out every secret value FSB filled into a tab
// (vault/secret-registry.js), before it is recorded or sent. A route's
// result is not tied to one tab here, so every live value counts.
function mcpScrubSecretValues(value) {
  const registry = typeof globalThis !== 'undefined' ? globalThis.fsbSecretRegistry : null;
  return registry && typeof registry.scrub === 'function' ? registry.scrub(null, value) : value;
}

function createMcpInvalidParamsError(tool, error, extra = {}) {
  const routeFamily = extra.routeFamily || 'browser';
  const rest = { ...extra };
  delete rest.routeFamily;
  return createMcpRouteError(tool, routeFamily, 'Provide the required MCP tool parameters and retry.', {
    errorCode: 'mcp_route_invalid_params',
    error,
    ...rest
  });
}

function hasMcpToolRoute(tool) {
  return Object.prototype.hasOwnProperty.call(MCP_PHASE199_TOOL_ROUTES, tool);
}

function hasMcpMessageRoute(type) {
  return Object.prototype.hasOwnProperty.call(MCP_PHASE199_MESSAGE_ROUTES, type);
}

function getMcpRouteContracts() {
  return {
    toolRoutes: Object.fromEntries(Object.entries(MCP_PHASE199_TOOL_ROUTES).map(([tool, route]) => [
      tool,
      { routeFamily: route.routeFamily, handler: route.handler.name, ...(route.messageType ? { messageType: route.messageType } : {}) }
    ])),
    messageRoutes: Object.fromEntries(Object.entries(MCP_PHASE199_MESSAGE_ROUTES).map(([type, route]) => [
      type,
      { routeFamily: route.routeFamily, ...(route.helperName ? { helperName: route.helperName } : {}), ...(route.handler ? { handler: route.handler.name } : {}) }
    ])),
    excludedBackgroundTools: Array.from(MCP_PHASE199_EXCLUDED_BACKGROUND_TOOLS),
    navigationRecoveryTools: MCP_NAVIGATION_RECOVERY_TOOLS.slice()
  };
}

// ---- Phase 240 ownership gate ------------------------------------------
// D-06: single chokepoint at dispatchMcpToolRoute. D-07: synchronous; no
// await between gate check and route.handler invocation. The cached
// metadata on the registry record (Phase 240 plan 01) eliminates the need
// for any chrome.tabs.get round-trip at dispatch time. Plain-object error
// pattern matches Phase 238 createMcpRouteError shape.

function _resolveTabIdForGate(tool, params, payload) {
  const tabIdParam = params && Number.isFinite(params.tabId) ? params.tabId : null;
  const tabIdPayload = payload && Number.isFinite(payload.tabId) ? payload.tabId : null;
  if (tabIdParam !== null) return tabIdParam;
  if (tabIdPayload !== null) return tabIdPayload;
  // Tools that create a tab or do not target one: gate skips the tabId arm.
  // (open_tab creates; list_tabs enumerates; navigate without explicit tabId
  // resolves via getActiveTabFromClient inside the handler -- gate cannot
  // resolve sync, so the handler's own bindTab call (D-08) is the backstop.)
  return null;
}

function createMcpOwnershipError(code, extra = {}) {
  return {
    success: false,
    code,
    errorCode: code,
    error: code,
    ...extra
  };
}

function getRegistryOwner(reg, tabId) {
  return (reg && typeof reg.getOwner === 'function') ? (reg.getOwner(tabId) || null) : null;
}

function checkClaimableTargetBeforeSideEffect({ tool, tabId, agentId, ownershipToken }) {
  const reg = (typeof globalThis !== 'undefined') ? globalThis.fsbAgentRegistryInstance : null;
  if (!reg || !Number.isFinite(tabId)) return null;
  if (!agentId || (typeof reg.hasAgent === 'function' && !reg.hasAgent(agentId))) {
    return createMcpOwnershipError('AGENT_NOT_REGISTERED', { requestingAgentId: agentId || null });
  }
  const ownerAgentId = getRegistryOwner(reg, tabId);
  if (ownerAgentId && ownerAgentId !== agentId) {
    return createMcpOwnershipError('TAB_NOT_OWNED', { ownerAgentId, requestedTabId: tabId, requestingAgentId: agentId });
  }
  if (ownerAgentId === agentId
      && typeof reg.isOwnedBy === 'function'
      && !reg.isOwnedBy(tabId, agentId, ownershipToken)) {
    return createMcpOwnershipError('TAB_NOT_OWNED', { ownerAgentId, requestedTabId: tabId, requestingAgentId: agentId });
  }
  return null;
}

async function bindClaimedTabOrError({ tool, tabId, agentId }) {
  if (!agentId || !Number.isFinite(tabId)
      || typeof globalThis === 'undefined'
      || !globalThis.fsbAgentRegistryInstance
      || typeof globalThis.fsbAgentRegistryInstance.bindTab !== 'function') {
    return null;
  }
  try {
    const bindResult = await globalThis.fsbAgentRegistryInstance.bindTab(agentId, tabId);
    if (!bindResult) {
      const ownerAgentId = getRegistryOwner(globalThis.fsbAgentRegistryInstance, tabId);
      return createMcpOwnershipError('TAB_NOT_OWNED', {
        tool,
        ownerAgentId,
        requestedTabId: tabId,
        requestingAgentId: agentId
      });
    }
    return bindResult;
  } catch (error) {
    return createMcpRouteError(tool, 'browser', MCP_ROUTE_RECOVERY_HINT, {
      errorCode: 'ownership_bind_failed',
      tabId,
      error: error.message || String(error)
    });
  }
}

// Sync reads the gate consumes via the `reg` alias (= globalThis.fsbAgentRegistryInstance):
//   reg.hasAgent, reg.isOwnedBy, reg.getOwner,
//   globalThis.fsbAgentRegistryInstance.getTabMetadata,
//   reg.getAgentWindowId
// All Map.get-shaped lookups; D-07 same-microtask discipline preserved.
function checkOwnershipGate({ tool, params, payload }) {
  const reg = (typeof globalThis !== 'undefined') ? globalThis.fsbAgentRegistryInstance : null;
  if (!reg) return null; // pre-Phase-237 boot or test harness without registry; graceful pass

  const src = (payload && Object.keys(payload).length) ? payload : (params || {});
  const agentId = src.agentId || null;
  const ownershipToken = src.ownershipToken || null;

  if (!agentId || (typeof reg.hasAgent === 'function' && !reg.hasAgent(agentId))) {
    return createMcpOwnershipError('AGENT_NOT_REGISTERED', { requestingAgentId: agentId });
  }

  const tabId = _resolveTabIdForGate(tool, params, payload);
  if (tabId === null) return null; // tab-creating tool or active-tab-resolved-later; agent-only check passed

  // 1. Token-aware ownership (D-04).
  if (typeof reg.isOwnedBy === 'function' && !reg.isOwnedBy(tabId, agentId, ownershipToken)) {
    const ownerAgentId = getRegistryOwner(reg, tabId);
    if (!ownerAgentId && MCP_CLAIMABLE_RECOVERY_TOOLS.has(tool)) {
      // Phase 247: recovery tools may claim unowned tabs. Other-agent tabs
      // still reject above; same-agent token mismatches still reject because
      // ownerAgentId is non-null.
    } else {
      return createMcpOwnershipError('TAB_NOT_OWNED', { ownerAgentId, requestedTabId: tabId, requestingAgentId: agentId });
    }
  }

  // 2. Incognito reject (D-10 / OWN-05).
  const meta = (typeof reg.getTabMetadata === 'function') ? reg.getTabMetadata(tabId) : null;
  if (meta && meta.incognito === true) {
    return createMcpOwnershipError('TAB_INCOGNITO_NOT_SUPPORTED', { tabId });
  }

  // 3. Cross-window reject (Open Q2: per-agent windowId pinning). Set-once on
  // first bindTab; null pin means "not yet pinned" -- skip this arm.
  if (meta && Number.isFinite(meta.windowId) && typeof reg.getAgentWindowId === 'function') {
    const pinnedWindowId = reg.getAgentWindowId(agentId);
    if (Number.isFinite(pinnedWindowId) && pinnedWindowId !== meta.windowId) {
      return createMcpOwnershipError('TAB_OUT_OF_SCOPE', { tabId, reason: 'cross_window' });
    }
  }

  return null; // pass
}

// Extracts the canonical MCP client label from a bridge payload.
//
// Callers of dispatchMcpToolRoute / dispatchMcpMessageRoute pass `client: this`
// (the MCPBridgeClient INSTANCE OBJECT) for downstream helper invocation,
// restricted-response synthesis, etc. The telemetry recorder
// (extension/utils/mcp-metrics-recorder.js) expects a STRING client label and
// falls back to 'unknown' when given anything else -- which silently turned
// every production telemetry_events.mcp_client into 'unknown'.
//
// The canonical normalised label is carried on the bridge payload as
// `payload.visualSession.client`. The MCP server attaches it in
// mcp/src/tools/manual.ts buildVisualSessionSidecar after the
// normalizeMcpVisualClientLabel allowlist gate (mcp/src/tools/visual-session.ts).
// This helper extracts it for the recordDispatch call sites so telemetry
// records the real client name without changing the bridge-object semantics
// the rest of the dispatch flow relies on.
function extractMcpClientLabel(payload) {
  if (payload && payload.visualSession && typeof payload.visualSession.client === 'string') {
    const label = payload.visualSession.client.trim();
    if (label.length > 0) return label;
  }
  return 'unknown';
}

// Per-agent cache of the last canonical MCP client label observed on an
// action-tool payload. Non-action message routes (agent:register, mcp:get-tabs,
// mcp:get-dom, mcp:get-diagnostics, mcp:read-page) never carry a
// `visualSession.client` -- the sidecar is built only by manual-tool dispatch
// in mcp/src/tools/manual.ts. Without this cache every non-action recordDispatch
// row lands on 'unknown' even when a real client is connected.
//
// Why keyed by agentId, NOT a single module-wide slot:
//   The bridge runs in hub mode (mcp/src/bridge.ts) and serves MULTIPLE
//   concurrent relay clients (one per MCP-client process: Claude, Codex,
//   Cursor, ...) across the same extension WebSocket. A single global slot
//   would let Client A's action seed the cache, then misattribute Client B's
//   payload-less get-tabs / get-dom call as Client A. Codex review on PR #59
//   (P2) called this out; we key by `payload.agentId` (injected by
//   mcp/src/agent-bridge.ts buildAgentPayload on every post-register message)
//   so each relay client's fallback is isolated.
//
// Lifecycle:
//   - cleared by clearLastKnownMcpClientLabel() from mcp-bridge-client.js
//     `_ws.onopen` so a different MCP client reconnecting on the same port
//     never inherits the prior client's labels.
//   - written by resolveMcpClientLabel(payload) whenever the payload carries
//     BOTH a real allowlist label AND an agentId.
//   - read by resolveMcpClientLabel(payload) when the payload itself does not
//     carry a label but DOES carry an agentId (fallback BEFORE 'unknown').
//
// The very first agent:register message has neither agentId nor
// visualSession.client (the MCP server learns its agent_id from the response),
// so it still records 'unknown' -- acceptable since exactly one such message
// fires per relay-client session.
const _agentClientLabelCache = new Map();

// Quick task 260524-8qv -- Codex PR #78 Findings 1 + 4 (P2). Serialize every
// chrome.storage.session read/write/remove for the per-agent client-label map
// so:
//   (a) Finding 1 -- two concurrent resolveMcpClientLabel persists in hub
//       mode cannot both read the prior map, mutate private copies, and race
//       to set(). Without serialization the second write silently overwrites
//       the first, dropping one client's label.
//   (b) Finding 4 -- clearLastKnownMcpClientLabel's session.remove submitted
//       AFTER an in-flight _persistAgentClientLabel cannot be re-populated by
//       the persist's late-arriving set(), which would resurrect stale
//       labels after a bridge reconnect.
// Mirrors the agent-registry.js _registryChain pattern (lines 180..185)
// verbatim shape: .then(fn, fn) so a rejection does not poison the chain;
// .catch(() => {}) on assignment so _labelStorageChain itself never holds a
// rejected promise (which would leak to UnhandledRejection). Module-scope
// (NOT instance-scope); the MV3 service worker is single-threaded so one
// chain serializes all callers. After SW eviction the chain is reborn as
// Promise.resolve() -- correct because no operations are in-flight on a
// freshly-spawned SW.
var _labelStorageChain = Promise.resolve();
function _withLabelStorageLock(fn) {
  var next = _labelStorageChain.then(fn, fn);
  _labelStorageChain = next.catch(function () { /* swallow so chain continues */ });
  return next;
}

function _payloadAgentId(payload) {
  if (payload && typeof payload.agentId === 'string' && payload.agentId.length > 0) {
    return payload.agentId;
  }
  return null;
}

// Quick task 260524-7n9 -- mirror an agent -> canonical-MCP-client-label
// mapping into chrome.storage.session so the popup + sidepanel can show
// "owned by Claude" (etc.) in the owner-chip instead of "owned by agent_<hex>".
//
// Hot-path discipline:
//   - Fire-and-forget from resolveMcpClientLabel (which lives on the
//     dispatcher hot path inside the recordDispatch finally blocks).
//   - Returns synchronously at the first guard when chrome.storage.session
//     is unavailable (Node test harness; restricted contexts).
//   - Wrapped in try/catch so a storage hiccup can NEVER throw into
//     resolveMcpClientLabel's return path.
//   - Skips no-op writes (label already matches) to avoid storms on hot
//     dispatch paths where the same agent fires identical labels rapidly.
//   - Never persists 'unknown' -- callers gate on label !== 'unknown'
//     before invoking this helper.
async function _persistAgentClientLabel(agentId, label) {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session) return;
    if (typeof agentId !== 'string' || agentId.length === 0) return;
    if (typeof label !== 'string' || label.length === 0) return;
    // Quick task 260524-8qv -- Codex PR #78 Finding 1 (P2). The get/set pair
    // MUST run inside _withLabelStorageLock so a concurrent persist for a
    // different agentId cannot observe the same prior map, mutate its own
    // copy, and race to set() (lost-update). The early-return guards above
    // stay OUTSIDE the lock -- no reason to serialize a no-op.
    return _withLabelStorageLock(async function () {
      const prior = await chrome.storage.session.get([FSB_AGENT_CLIENT_LABELS_KEY]);
      const existing = prior && prior[FSB_AGENT_CLIENT_LABELS_KEY];
      const map = (existing && typeof existing === 'object' && !Array.isArray(existing)) ? existing : {};
      if (map[agentId] === label) return; // no-op write -- avoid storm of identical writes on hot dispatch paths
      map[agentId] = label;
      const payload = {};
      payload[FSB_AGENT_CLIENT_LABELS_KEY] = map;
      await chrome.storage.session.set(payload);
    });
  } catch (_e) { /* swallow -- diagnostic-only path */ }
}

// Canonical chip label from the MCP initialize clientInfo, so ownership UI can
// say "Owned by Claude" from the first render after agent:register instead of
// falling back to the raw agent id until an action-tool sidecar arrives.
function canonicalLabelFromClientInfo(clientInfo) {
  if (!clientInfo || typeof clientInfo.name !== 'string') return null;
  const name = clientInfo.name.toLowerCase();
  if (name.includes('claude')) return 'Claude';
  if (name.includes('codex')) return 'Codex';
  if (name.includes('opencode')) return 'OpenCode';
  if (name.includes('cursor')) return 'Cursor';
  if (name.includes('antigravity')) return 'Antigravity';
  if (name.includes('cline')) return 'Cline';
  return null;
}

function resolveMcpClientLabel(payload) {
  const fromPayload = extractMcpClientLabel(payload);
  const agentId = _payloadAgentId(payload);
  if (fromPayload !== 'unknown') {
    if (agentId) {
      _agentClientLabelCache.set(agentId, fromPayload);
      // Quick task 260524-7n9 -- fire-and-forget mirror to chrome.storage.session.
      // NOT awaited: resolveMcpClientLabel MUST stay synchronous so the two
      // recordDispatch call sites continue to receive a plain string. The
      // helper's own try/catch handles every failure mode.
      _persistAgentClientLabel(agentId, fromPayload);
    }
    return fromPayload;
  }
  if (agentId) {
    const cached = _agentClientLabelCache.get(agentId);
    if (typeof cached === 'string' && cached.length > 0) {
      return cached;
    }
  }
  return 'unknown';
}

function clearLastKnownMcpClientLabel() {
  _agentClientLabelCache.clear();
  // Quick task 260524-7n9 -- best-effort, non-throwing storage clear so a
  // fresh bridge reconnect does not inherit the prior bridge's persisted
  // labels. The in-memory _agentClientLabelCache.clear() above is the
  // authoritative reset; this storage.remove is the mirror.
  //
  // Quick task 260524-8qv -- Codex PR #78 Finding 4 (P2). The remove MUST
  // run inside _withLabelStorageLock so submission order is honored relative
  // to any in-flight _persistAgentClientLabel. A persist submitted BEFORE
  // this clear writes first, then this clear wipes the map; a persist
  // submitted AFTER this clear sees the cleared state. Either ordering ends
  // in a correct invariant. The in-memory _agentClientLabelCache.clear()
  // STAYS outside the lock -- it is synchronous and authoritative; the
  // storage remove is a mirror.
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session
        && typeof chrome.storage.session.remove === 'function') {
      // Fire-and-forget; bridge reconnect must not stall on storage.
      _withLabelStorageLock(function () {
        return chrome.storage.session.remove(FSB_AGENT_CLIENT_LABELS_KEY).catch(function () {});
      });
    }
  } catch (_e) { /* swallow */ }
}

// Test-only accessor for the per-agent slot. Kept underscored to discourage
// runtime callers; the resolver's return value is the supported surface.
function _peekLastKnownMcpClientLabel(agentId) {
  if (typeof agentId === 'string' && agentId.length > 0) {
    return _agentClientLabelCache.has(agentId) ? _agentClientLabelCache.get(agentId) : null;
  }
  return _agentClientLabelCache.size === 0 ? null : Object.fromEntries(_agentClientLabelCache);
}

function canonicalizeVisualSessionOwnershipToken(payload, sessionTabId, hasExplicitTabId) {
  if (hasExplicitTabId || !payload || typeof payload !== 'object') return payload;

  const reg = (typeof globalThis !== 'undefined') ? globalThis.fsbAgentRegistryInstance : null;
  const agentId = payload.agentId;
  const ownershipToken = payload.ownershipToken;
  if (!reg || typeof agentId !== 'string' || !agentId ||
      typeof ownershipToken !== 'string' || !ownershipToken ||
      typeof reg.getAgentTabs !== 'function' ||
      typeof reg.isOwnedBy !== 'function' ||
      typeof reg.getTabMetadata !== 'function') {
    return payload;
  }

  const ownedTabIds = reg.getAgentTabs(agentId);
  const tokenProvesCurrentAgentOwnership = Array.isArray(ownedTabIds) && ownedTabIds.some((tabId) => (
    Number.isFinite(tabId) && reg.isOwnedBy(tabId, agentId, ownershipToken)
  ));
  if (!tokenProvesCurrentAgentOwnership || getRegistryOwner(reg, sessionTabId) !== agentId) {
    return payload;
  }

  const sessionMetadata = reg.getTabMetadata(sessionTabId);
  const sessionOwnershipToken = sessionMetadata && sessionMetadata.ownershipToken;
  if (typeof sessionOwnershipToken !== 'string' || !sessionOwnershipToken) return payload;

  return {
    ...payload,
    ownershipToken: sessionOwnershipToken
  };
}

function canonicalizeVisualSessionTaskParams(tool, params, payload) {
  if (!MCP_VISUAL_SESSION_TASK_STATUS_TOOLS.has(tool)) {
    return { params, payload };
  }

  const sessionToken = boundedString(params?.session_token || params?.sessionToken, 200);
  if (!sessionToken) return { params, payload };

  const resolver = typeof globalThis !== 'undefined'
    ? globalThis.resolveMcpVisualSessionTabId
    : null;
  if (typeof resolver !== 'function') {
    return {
      error: createMcpRouteError(tool, 'visual-session', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: 'visual_session_unavailable',
        error: 'Visual-session ownership resolver unavailable'
      })
    };
  }

  let sessionTabId;
  try {
    sessionTabId = resolver(sessionToken);
  } catch (error) {
    return {
      error: createMcpRouteError(tool, 'visual-session', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: 'visual_session_unavailable',
        error: error?.message || 'Visual-session ownership resolver unavailable'
      })
    };
  }

  // A missing token still follows the existing callback path so callers keep
  // receiving the canonical visual_session_not_found response.
  if (!Number.isFinite(sessionTabId) || sessionTabId <= 0) return { params, payload };

  const explicitTabIds = [params?.tabId, params?.tab_id].filter(Number.isFinite);
  if (explicitTabIds.some((tabId) => tabId !== sessionTabId)) {
    return {
      error: createMcpInvalidParamsError(
        tool,
        'The supplied tab_id does not match the visual session token',
        { routeFamily: 'task-status' }
      )
    };
  }

  return {
    params: {
      ...params,
      tabId: sessionTabId,
      tab_id: sessionTabId
    },
    payload: canonicalizeVisualSessionOwnershipToken(payload, sessionTabId, explicitTabIds.length > 0)
  };
}

// Phase 66 (MEAS-01, D-04): per-call timing on the dispatcher's own recording
// paths. The stamp is read only from the symbol property, so a caller-supplied
// string key named timing is never trusted. Date.now() only.
function readDispatcherCallStamp(payload) {
  try {
    if (!payload || typeof payload !== 'object') return null;
    const stamp = payload[MCP_DISPATCHER_CALL_TIMING];
    if (!stamp || typeof stamp !== 'object') return null;
    const receivedAt = stamp.receivedAt;
    if (!Number.isSafeInteger(receivedAt) || receivedAt < 0) return null;
    return { receivedAt };
  } catch (_error) {
    return null;
  }
}

// Completion is taken synchronously at the recorder call site. No stamp, or a
// wall clock that stepped backwards, gives null: never an invented 0.
function buildDispatcherCallTiming(stamp) {
  try {
    const receivedAt = stamp ? stamp.receivedAt : null;
    if (!Number.isSafeInteger(receivedAt) || receivedAt < 0) return null;
    const completedAt = Date.now();
    if (!Number.isSafeInteger(completedAt) || completedAt < receivedAt) return null;
    return { v: 1, receivedAt, completedAt, fsbMs: completedAt - receivedAt };
  } catch (_error) {
    return null;
  }
}

async function dispatchMcpToolRoute({ tool, params = {}, client = null, tab = null, payload = {} }) {
  const route = MCP_PHASE199_TOOL_ROUTES[tool];
  if (!route) {
    return createMcpRouteError(tool, 'tool', MCP_ROUTE_RECOVERY_HINT);
  }

  if (typeof route.handler !== 'function') {
    return createMcpRouteError(tool, route.routeFamily, MCP_ROUTE_RECOVERY_HINT);
  }

  // Canonicalization may hand back a spread copy of the payload, which drops
  // the symbol stamp, so the timing stamp is read from the original first.
  const callTimingStamp = readDispatcherCallStamp(payload);
  const canonicalized = canonicalizeVisualSessionTaskParams(tool, params, payload);
  if (canonicalized.error) return canonicalized.error;
  params = canonicalized.params;
  payload = canonicalized.payload;

  // Phase 240 D-06 / D-07: inline ownership gate. Sync; no await between gate
  // check and route.handler invocation. Same microtask discipline.
  const gateResult = checkOwnershipGate({ tool, params, payload });
  if (gateResult) return gateResult;

  // Phase 271 / v0.9.69 -- MCP analytics chokepoint. recordDispatch fires in
  // finally on BOTH success and failure paths; errors do NOT skip recording.
  // The recorder's own try/catch insulates this dispatcher from any internal
  // recorder failure, but we wrap the call in a second try/catch as defence
  // in depth: the metrics call MUST NEVER alter the dispatcher's resolved
  // value or thrown error. Early-return paths above (!route, handler missing,
  // gateResult) intentionally do NOT call recordDispatch -- those are
  // dispatcher-internal errors where no tool actually ran.
  //
  // CR-01 (271-REVIEW.md): When invoked via a tool route alias, the outer
  // tool route is responsible for recording. The `_mcpMetricsSuppressInner`
  // flag below is propagated by handleToolAliasRoute into
  // dispatchMcpMessageRoute and suppresses the inner message-route recording
  // to prevent double-counting. The outer dispatchMcpToolRoute ALWAYS records
  // (with dispatcher_route: 'tool'); the inner dispatchMcpMessageRoute
  // skips its finally when the flag is true. Non-alias handlers ignore the
  // flag, so this is a no-op for the 13 non-alias tool routes.
  let response = undefined;
  let success = false;
  try {
    response = mcpScrubSecretValues(await route.handler({
      tool,
      params: params || {},
      client,
      tab,
      payload,
      route,
      _mcpMetricsSuppressInner: true
    }));
    success = !(response && typeof response === 'object' && response.success === false);
    return response;
  } finally {
    try {
      if (
        typeof globalThis !== 'undefined' &&
        globalThis.fsbMcpMetricsRecorder &&
        typeof globalThis.fsbMcpMetricsRecorder.recordDispatch === 'function'
      ) {
        // Fire-and-forget; intentionally NOT awaited so a slow storage write
        // never blocks the dispatcher's return to the WS client.
        globalThis.fsbMcpMetricsRecorder.recordDispatch({
          client: resolveMcpClientLabel(payload),
          tool,
          requestMetadata: {
            textLength: payload && typeof payload.text === 'string' ? payload.text.length : 0
          },
          success,
          dispatcher_route: 'tool'
        });
      }
    } catch (_e) { /* defence in depth -- never let metrics break dispatch */ }
    // Terminal task summaries are the only MCP-to-memory handoff. Record only
    // a handler-confirmed lifecycle response (fail_task intentionally returns
    // success:false with status:'failed'); invalid params and ownership
    // rejections never reach this point with the matching status.
    try {
      if (
        MCP_TASK_OUTCOME_STATUS[tool] &&
        response && response.status === MCP_TASK_OUTCOME_STATUS[tool] &&
        typeof globalThis !== 'undefined' &&
        globalThis.fsbMcpSessionRecorder &&
        typeof globalThis.fsbMcpSessionRecorder.recordTaskOutcome === 'function'
      ) {
        globalThis.fsbMcpSessionRecorder.recordTaskOutcome({ tool, params, payload, response, timing: buildDispatcherCallTiming(callTimingStamp) });
      }
    } catch (_e) { /* never let task-memory recording break dispatch */ }
    // NOTE (260707-7id review fix): the session-recorder sibling hook that
    // lived here moved to MCPBridgeClient._recordMcpSessionAction -- this
    // route only ever carries background-routed actions (all originating in
    // _handleExecuteAction, which now records them with the resolved tabId),
    // so recording here again would double-count every background action.
  }
}

async function dispatchMcpMessageRoute({ type, payload = {}, client = null, mcpMsgId = null, _mcpMetricsSuppressInner = false }) {
  const route = MCP_PHASE199_MESSAGE_ROUTES[type];
  if (!route) {
    return createMcpRouteError(type, 'message', MCP_ROUTE_RECOVERY_HINT);
  }

  const readRouteInspection = await buildRestrictedResponseIfReadRoute({ type, client, payload });
  if (readRouteInspection.restrictedResponse) return readRouteInspection.restrictedResponse;

  // Phase 271 / v0.9.69 -- MCP analytics chokepoint (message surface). Same
  // try/finally pattern as dispatchMcpToolRoute: recorder fires from finally
  // on BOTH success and failure paths and on both terminal arms (route.handler
  // and client.helperName). Early-return paths (!route, restricted-read
  // synthesis) do NOT record -- the route never ran.
  let response = undefined;
  let success = false;
  try {
    if (typeof route.handler === 'function') {
      try {
        response = mcpScrubSecretValues(await route.handler({ type, payload: payload || {}, client, mcpMsgId, route }));
        success = !(response && typeof response === 'object' && response.success === false);
        return response;
      } catch (error) {
        response = await maybeBuildRestrictedResponse({ error, tool: type, client });
        success = false;
        return response;
      }
    }

    if (!client || typeof client[route.helperName] !== 'function') {
      const restrictedResponse = await buildRestrictedResponseIfActive({ client, tool: type, error: new Error('Bridge client helper unavailable') });
      if (restrictedResponse) {
        response = restrictedResponse;
        success = !(restrictedResponse && restrictedResponse.success === false);
        return restrictedResponse;
      }
      response = createMcpRouteError(type, 'message', MCP_ROUTE_RECOVERY_HINT, { error: 'Bridge client helper unavailable' });
      success = false;
      return response;
    }

    try {
      response = mcpScrubSecretValues(await client[route.helperName](payload || {}, mcpMsgId));
      success = !(response && typeof response === 'object' && response.success === false);
      return response;
    } catch (error) {
      response = await maybeBuildRestrictedResponse({ error, tool: type, client });
      success = false;
      return response;
    }
  } finally {
    // CR-01 (271-REVIEW.md): when invoked via a tool route alias, the outer
    // dispatchMcpToolRoute is responsible for recording. The
    // `_mcpMetricsSuppressInner` flag suppresses the inner message-route
    // recording to prevent double-counting for the 14 alias-routed tools
    // (run_task, read_page, get_dom_snapshot, ...). Direct WS message
    // dispatches (the normal path) leave the flag at its default `false`
    // and continue to record as before.
    //
    // IMPORTANT: do NOT use `if (flag) return;` inside this finally block --
    // a bare `return` from a finally OVERRIDES the try block's return value
    // (the return propagates as `undefined`, swallowing the handler's real
    // response). Instead, gate the recordDispatch call itself so the try
    // block's return value flows through unchanged.
    if (!_mcpMetricsSuppressInner) {
      try {
        if (
          typeof globalThis !== 'undefined' &&
          globalThis.fsbMcpMetricsRecorder &&
          typeof globalThis.fsbMcpMetricsRecorder.recordDispatch === 'function'
        ) {
          globalThis.fsbMcpMetricsRecorder.recordDispatch({
            client: resolveMcpClientLabel(payload),
            tool: type,
            requestMetadata: {
              textLength: payload && typeof payload.text === 'string' ? payload.text.length : 0
            },
            success,
            dispatcher_route: 'message'
          });
        }
      } catch (_e) { /* defence in depth -- never let metrics break dispatch */ }
      // Quick 260707-7id -- MCP session recorder hook (message surface):
      // read-only/message traffic JOINs open sessions by agentId. The
      // action-tool sibling lives in MCPBridgeClient._recordMcpSessionAction
      // (bridge level, all routes). INSIDE the !_mcpMetricsSuppressInner
      // gate so alias-routed dispatches (run_task, read_page, ...) cannot be
      // recorded twice should an action alias ever record upstream.
      // Separate sibling try/catch AFTER the metrics block (Test 9 regex
      // spans undisturbed); fire-and-forget, NOT awaited, no return.
      try {
        if (
          typeof globalThis !== 'undefined' &&
          globalThis.fsbMcpSessionRecorder &&
          typeof globalThis.fsbMcpSessionRecorder.recordDispatch === 'function'
        ) {
          var sessionRecordEntry = {
            client: resolveMcpClientLabel(payload),
            tool: type,
            requestPayload: sanitizeMcpMessageRequestForRecording(type, payload),
            // Screenshot pixels are transport-only. The session journal keeps
            // sanitized metadata and never receives base64.
            response: sanitizeMcpMessageResponseForRecording(type, response),
            success,
            dispatcher_route: 'message',
            tabId: payload && payload[MCP_REPLAY_RECORD_CONTEXT]
              ? payload[MCP_REPLAY_RECORD_CONTEXT].tabId
              : (readRouteInspection.recordContext ? readRouteInspection.recordContext.tabId : null),
            requireTargetOrigin: readRouteInspection.applies === true,
            targetOriginResolved: readRouteInspection.recordContext
              ? readRouteInspection.recordContext.targetOriginResolved
              : true,
            spreadsheetTarget: readRouteInspection.recordContext
              ? readRouteInspection.recordContext.spreadsheetTarget
              : false,
            replayContext: payload && payload[MCP_REPLAY_RECORD_CONTEXT]
              ? Object.assign({}, payload[MCP_REPLAY_RECORD_CONTEXT], { routeFamily: route.routeFamily })
              : Object.assign({}, readRouteInspection.recordContext || {}, { routeFamily: route.routeFamily }),
            timing: buildDispatcherCallTiming(readDispatcherCallStamp(payload))
          };
          var spreadsheetRedactor = globalThis.FsbSpreadsheetRecordRedaction;
          var spreadsheetInvoke = type === 'mcp:capabilities-invoke'
            && payload && typeof payload.slug === 'string' && payload.slug.indexOf('gsheets.') === 0;
          var spreadsheetRecord = spreadsheetInvoke || sessionRecordEntry.spreadsheetTarget === true ||
            hasGoogleSheetsDocumentUrlForRecord(sessionRecordEntry);
          var unresolvedRecordTarget = sessionRecordEntry.requireTargetOrigin === true &&
            sessionRecordEntry.targetOriginResolved !== true;
          if (!spreadsheetRedactor || typeof spreadsheetRedactor.recordSafely !== 'function') {
            if (!spreadsheetRecord && !unresolvedRecordTarget) {
              globalThis.fsbMcpSessionRecorder.recordDispatch(sessionRecordEntry);
            }
          } else {
            spreadsheetRedactor.recordSafely(
              globalThis.fsbMcpSessionRecorder,
              'recordDispatch',
              sessionRecordEntry
            );
          }
        }
      } catch (_e) { /* defence in depth -- never let session recording break dispatch */ }
    }
  }
}

// Phase 66.1 D-19: a settings call is recorded without the submitted value.
// The key label uses the schema's key pattern as a literal, so recording never
// depends on the FsbSettingsSchema global.
const SETTINGS_RECORDING_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

function _isSettingsRecordingType(type) {
  return type === 'mcp:get-settings' || type === 'mcp:set-setting';
}

function _settingsRecordingKeyLabel(key) {
  return typeof key === 'string' && SETTINGS_RECORDING_KEY_PATTERN.test(key) ? key : '[invalid]';
}

// Every other type keeps its payload reference. A settings request keeps key
// (or '[invalid]'), agentId, the recording fields and any symbol-keyed context,
// never value. A settings payload that is not a plain object records nothing.
function sanitizeMcpMessageRequestForRecording(type, payload) {
  if (!_isSettingsRecordingType(type) || payload === null || payload === undefined) return payload;
  if (typeof payload !== 'object' || Array.isArray(payload)) return {};
  const recorded = Object.assign({}, payload);
  delete recorded.value;
  if (Object.prototype.hasOwnProperty.call(recorded, 'key')) {
    recorded.key = _settingsRecordingKeyLabel(recorded.key);
  }
  return recorded;
}

// Settings replies are recorded as summaries: read-all as its key count,
// read-one as key and writable, an accepted write as key, value, previous and
// changed (writable keys only, never a secret), a failure as code and key.
// A copy of a write's coupled map ({ key: { value, previous } }) holding only
// well-formed key labels; null when there is none. Shared by the reply, the
// operator log line and the journal summary.
function _settingsCoupledSummary(coupled) {
  if (!coupled || typeof coupled !== 'object' || Array.isArray(coupled)) return null;
  const out = {};
  for (const key of Object.keys(coupled)) {
    const entry = coupled[key];
    if (!SETTINGS_RECORDING_KEY_PATTERN.test(key) || !entry || typeof entry !== 'object') continue;
    out[key] = { value: entry.value, previous: entry.previous };
  }
  return Object.keys(out).length > 0 ? out : null;
}

function _summarizeSettingsResponseForRecording(type, response) {
  if (response === null || response === undefined) return response;
  if (typeof response !== 'object' || Array.isArray(response)) return { success: false };
  if (response.success === false) {
    const failure = { success: false };
    const code = response.code || response.errorCode;
    if (typeof code === 'string' && code !== '') failure.code = code;
    if (response.key !== undefined) failure.key = _settingsRecordingKeyLabel(response.key);
    return failure;
  }
  if (type === 'mcp:get-settings') {
    if (response.settings && typeof response.settings === 'object') {
      return { success: true, keyCount: Object.keys(response.settings).length };
    }
    return { success: true, key: _settingsRecordingKeyLabel(response.key), writable: response.writable === true };
  }
  const summary = {
    success: true,
    key: _settingsRecordingKeyLabel(response.key),
    value: response.value,
    previous: response.previous,
    changed: Array.isArray(response.changed) ? response.changed.slice() : []
  };
  const coupled = _settingsCoupledSummary(response.coupled);
  if (coupled) summary.coupled = coupled;
  return summary;
}

function sanitizeMcpMessageResponseForRecording(type, response) {
  if (_isSettingsRecordingType(type)) return _summarizeSettingsResponseForRecording(type, response);
  if (type !== 'mcp:capture-screenshot' || !response || typeof response !== 'object') {
    return response;
  }
  const metadata = response.metadata && typeof response.metadata === 'object'
    ? response.metadata
    : {};
  const recordedMetadata = {};
  for (const key of [
    'capture_id',
    'output_width',
    'output_height',
    'byte_length',
    'duration_ms',
    'delivery_status'
  ]) {
    if (metadata[key] !== undefined) recordedMetadata[key] = metadata[key];
  }

  const sanitized = {
    success: response.success !== false,
    metadata: recordedMetadata
  };
  if (response.success === false) {
    const code = response.code || response.errorCode;
    if (code) sanitized.code = code;
    sanitized.retryable = response.retryable === true;
  }
  return sanitized;
}

function buildRestrictedMcpResponse({ currentUrl, pageType, tool, error }) {
  return {
    success: false,
    errorCode: 'restricted_active_tab',
    error: error?.message || String(error || 'Active tab is restricted'),
    currentUrl: currentUrl || '',
    pageType: pageType || 'Restricted page',
    tool: tool || null,
    validRecoveryTools: MCP_NAVIGATION_RECOVERY_TOOLS.slice()
  };
}

async function buildRestrictedResponseIfReadRoute({ type, client, payload }) {
  if (type !== 'mcp:read-page' && type !== 'mcp:get-dom' && type !== 'mcp:capture-screenshot') {
    return { applies: false, recordContext: null, restrictedResponse: null };
  }
  const tool = type === 'mcp:read-page'
    ? 'read_page'
    : (type === 'mcp:get-dom' ? 'get_dom_snapshot' : 'capture_screenshot');

  if (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function') {
    return buildRestrictedResponseForResolvedTab({ tool, client, payload });
  }

  // No resolver wired up (e.g. isolated test harnesses) -- unchanged pre-fix
  // behavior: check the OS-active tab.
  const activeTab = await getActiveTabFromClient(client).catch(() => null);
  const currentUrl = activeTab?.url || '';
  return {
    applies: true,
    recordContext: buildReadRouteRecordContext(activeTab),
    restrictedResponse: isRestrictedMcpUrl(currentUrl)
      ? buildRestrictedMcpResponse({
          currentUrl,
          pageType: getPageTypeDescriptionForMcp(currentUrl),
          tool,
          error: 'Active tab is restricted'
        })
      : null
  };
}

async function handleCaptureScreenshotMessageRoute({ payload = {}, client = null }) {
  const engine = (typeof globalThis !== 'undefined') ? globalThis.FsbScreenshotCapture : null;
  if (!engine || typeof engine.capture !== 'function') {
    return {
      success: false,
      code: 'SCREENSHOT_CAPTURE_FAILED',
      errorCode: 'SCREENSHOT_CAPTURE_FAILED',
      error: 'Screenshot capture engine unavailable'
    };
  }

  const agentId = payload && payload.agentId ? payload.agentId : null;
  let resolved;
  if (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function') {
    resolved = await globalThis.resolveAgentTabOrError(agentId, payload, client);
  } else {
    const activeTab = await getActiveTabFromClient(client).catch(() => null);
    resolved = activeTab && Number.isFinite(activeTab.id)
      ? { tabId: activeTab.id, ownershipToken: null, skipGate: true }
      : { success: false, code: 'NO_ACTIVE_TAB', errorCode: 'NO_ACTIVE_TAB', error: 'NO_ACTIVE_TAB' };
  }
  if (!resolved || resolved.success === false || !Number.isFinite(resolved.tabId)) {
    const code = resolved && resolved.code ? resolved.code : 'NO_OWNED_TAB';
    return {
      success: false,
      error: code,
      errorCode: code,
      ...(resolved || {})
    };
  }

  if (resolved.skipGate !== true) {
    const gateResult = checkOwnershipGate({
      tool: 'capture_screenshot',
      params: { tabId: resolved.tabId },
      payload: { ...payload, tabId: resolved.tabId }
    });
    if (gateResult) return gateResult;
  }

  // No picture of a tab where FSB's vault sheet is asking the user.
  const sheetRefusal = vaultSheetRefusal(resolved.tabId, 'capture_screenshot', true);
  if (sheetRefusal) return sheetRefusal;

  let tab;
  try {
    tab = await getChromeTabsApi().get(resolved.tabId);
  } catch (error) {
    return {
      success: false,
      code: 'SCREENSHOT_CAPTURE_FAILED',
      errorCode: 'SCREENSHOT_CAPTURE_FAILED',
      error: error && error.message ? error.message : String(error)
    };
  }
  const currentUrl = (tab && (tab.url || tab.pendingUrl)) || '';
  if (isRestrictedMcpUrl(currentUrl)) {
    return buildRestrictedMcpResponse({
      currentUrl,
      pageType: getPageTypeDescriptionForMcp(currentUrl),
      tool: 'capture_screenshot',
      error: 'Screenshot capture is unavailable on restricted pages'
    });
  }

  return engine.capture(payload, resolved.tabId);
}

// Checks restriction on the CALLER'S ACTUAL TARGET tab (via the same
// resolveAgentTabOrError the real _handleGetDOM/_handleReadPage handlers use)
// instead of Chrome's OS-focused tab. Any resolution failure defers to the
// real handler rather than guessing; the unresolved recording context then
// makes the diagnostic hook fail closed. The real handler makes the identical
// resolveAgentTabOrError call and returns its error shape verbatim.
async function buildRestrictedResponseForResolvedTab({ tool, client, payload }) {
  const agentId = (payload && payload.agentId) || null;
  const params = (payload && payload.params) || payload || {}; // matches _handleGetDOM/_handleReadPage

  let resolved;
  try {
    resolved = await globalThis.resolveAgentTabOrError(agentId, params, client);
  } catch (_e) {
    return { applies: true, recordContext: null, restrictedResponse: null };
  }
  if (!resolved || resolved.success === false || !Number.isFinite(resolved.tabId)) {
    return { applies: true, recordContext: null, restrictedResponse: null };
  }

  let tab;
  try {
    tab = await getChromeTabsApi().get(resolved.tabId);
  } catch (_e) {
    return { applies: true, recordContext: null, restrictedResponse: null };
  }

  const currentUrl = (tab && tab.url) || '';
  return {
    applies: true,
    recordContext: buildReadRouteRecordContext(tab),
    restrictedResponse: isRestrictedMcpUrl(currentUrl)
      ? buildRestrictedMcpResponse({
          currentUrl,
          pageType: getPageTypeDescriptionForMcp(currentUrl),
          tool,
          error: 'Active tab is restricted'
        })
      : null
  };
}

function buildReadRouteRecordContext(tab) {
  const currentUrl = (tab && (tab.url || tab.pendingUrl)) || '';
  let targetOrigin = null;
  try {
    const parsed = new URL(currentUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') targetOrigin = parsed.origin;
  } catch (_e) { /* unresolved target remains fail-closed */ }
  return {
    tabId: tab && Number.isFinite(tab.id) ? tab.id : null,
    targetOriginResolved: currentUrl.length > 0,
    spreadsheetTarget: isGoogleSheetsDocumentUrlForRecord(currentUrl),
    targetUrl: currentUrl || null,
    targetOrigin
  };
}

function isGoogleSheetsDocumentUrlForRecord(value) {
  if (typeof value !== 'string' || value.length === 0) return false;
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname === 'docs.google.com' &&
      /^\/spreadsheets\/d\/[^/]+(?:\/|$)/.test(parsed.pathname);
  } catch (_e) {
    return false;
  }
}

function hasGoogleSheetsDocumentUrlForRecord(entry) {
  const payload = (entry && entry.requestPayload) || {};
  const params = payload && payload.params && typeof payload.params === 'object' ? payload.params : {};
  const response = entry && entry.response && typeof entry.response === 'object' ? entry.response : {};
  const changeUrl = response.change_report && response.change_report.url && typeof response.change_report.url === 'object'
    ? response.change_report.url
    : {};
  return [params.url, response.url, changeUrl.before, changeUrl.after]
    .some(isGoogleSheetsDocumentUrlForRecord);
}

async function maybeBuildRestrictedResponse({ error, tool, client }) {
  const restrictedResponse = await buildRestrictedResponseIfActive({ client, tool, error });
  if (restrictedResponse) return restrictedResponse;
  throw error;
}

async function buildRestrictedResponseIfActive({ client, tool, error }) {
  const activeTab = await getActiveTabFromClient(client).catch(() => null);
  const currentUrl = activeTab?.url || '';
  if (!isRestrictedMcpUrl(currentUrl)) {
    return null;
  }

  return buildRestrictedMcpResponse({
    currentUrl,
    pageType: getPageTypeDescriptionForMcp(currentUrl),
    tool,
    error
  });
}

async function getActiveTabFromClient(client) {
  if (client && typeof client._getActiveTab === 'function') {
    return client._getActiveTab();
  }
  const tabsApi = getChromeTabsApi();
  const tabs = await tabsApi.query({ active: true, currentWindow: true });
  return tabs && tabs[0] ? tabs[0] : null;
}

function getChromeTabsApi() {
  if (typeof chrome === 'undefined' || !chrome.tabs) {
    throw new Error('chrome.tabs API unavailable');
  }
  return chrome.tabs;
}

function isRestrictedMcpUrl(url) {
  if (!url) return true;
  if (typeof isRestrictedURL === 'function' && isRestrictedURL(url)) return true;
  const restrictedPages = [
    'about:blank',
    'about:newtab',
    'chrome://newtab/',
    'chrome://settings/',
    'chrome://extensions/',
    'chrome://history/',
    'chrome://downloads/'
  ];
  if (restrictedPages.some(page => url.startsWith(page))) return true;
  const restrictedProtocols = ['chrome://', 'chrome-extension://', 'moz-extension://', 'edge://', 'about:', 'file://'];
  return restrictedProtocols.some(protocol => url.startsWith(protocol));
}

// MCP agents automate web pages, never an extension's own pages: a click in
// FSB's Control Panel would change settings (or grant consent) around the
// settings tool's rules. chrome.tabs.create/update resolve a relative URL
// against the extension's origin ('ui/control_panel.html' opens the Control
// Panel), so a target is judged by the URL Chrome would actually open.
const MCP_EXTENSION_PAGE_ERROR = 'Extension pages cannot be opened or driven over MCP. '
  + 'Use the settings tool to read or change FSB settings, and a full https:// URL to open a web page.';

function resolveMcpTargetUrl(raw) {
  // A blank URL names no page: open_tab falls back to about:blank, and a tab
  // that has not committed yet reports url '' beside its pendingUrl. Resolved
  // against the base it would read as the extension's own root.
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  let base = 'chrome-extension://invalid/';
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
      base = chrome.runtime.getURL('');
    }
  } catch (_e) { /* keep the placeholder base: relative input still resolves to an extension page */ }
  try {
    return new URL(raw.trim(), base);
  } catch (_e) {
    return null;
  }
}

function isMcpExtensionPageTarget(raw) {
  const resolved = resolveMcpTargetUrl(raw);
  return !!resolved && resolved.protocol === 'chrome-extension:';
}

function refuseMcpExtensionPage(tool, url) {
  return buildRestrictedMcpResponse({
    currentUrl: typeof url === 'string' ? url : '',
    pageType: 'Chrome extension page',
    tool,
    error: MCP_EXTENSION_PAGE_ERROR
  });
}

function getPageTypeDescriptionForMcp(url) {
  if (!url) return 'Restricted page';
  if (url.startsWith('chrome://')) return 'Chrome internal page';
  if (url.startsWith('chrome-extension://')) return 'Chrome extension page';
  if (url.startsWith('edge://')) return 'Edge internal page';
  if (url.startsWith('about:')) return 'Browser internal page';
  if (url.startsWith('file://')) return 'Local file';
  return 'Restricted page';
}

function getDomainFromUrl(url) {
  if (!url) return '';
  try {
    return new URL(url).hostname;
  } catch (_) {
    return '';
  }
}

function sanitizeTab(tab) {
  return {
    id: tab?.id ?? null,
    title: tab?.title || 'Untitled Tab',
    isActive: Boolean(tab?.active),
    domain: getDomainFromUrl(tab?.url),
    windowId: tab?.windowId ?? null
  };
}

function sanitizeSingleTab(tool, tab, extra = {}) {
  return {
    success: true,
    tool,
    tabId: tab?.id ?? null,
    url: tab?.url || '',
    domain: getDomainFromUrl(tab?.url),
    title: tab?.title || '',
    ...extra
  };
}

function shouldEmitSyntheticChangeReport(tool) {
  const toolDef = (typeof _mcp_getToolByNameOrVerb === 'function') ? _mcp_getToolByNameOrVerb(tool) : null;
  return !!(fsbChangeReportsEnabled && toolDef && toolDef._emitChangeReport === true);
}

function attachOpenTabChangeReport(response, params) {
  if (!response || response.success !== true || !shouldEmitSyntheticChangeReport('open_tab')) {
    return response;
  }
  const afterUrl = response.url || (params && typeof params.url === 'string' ? params.url : 'about:blank');
  response.change_report = {
    url: { before: null, after: afterUrl, changed: true },
    title_changed: false,
    dialogs_opened: [],
    nodes_added: [],
    nodes_removed: [],
    attrs_changed: [],
    inputs_changed: {},
    focus_shift: null,
    mutation_count: 0,
    settle_ms: 0,
    truncated: false,
    partial: true
  };
  return response;
}

function attachCloseTabChangeReport(response, tab) {
  if (!response || response.success !== true || !shouldEmitSyntheticChangeReport('close_tab')) {
    return response;
  }
  response.change_report = {
    url: { before: (tab && tab.url) || '', after: null, changed: true },
    title_changed: false,
    dialogs_opened: [],
    nodes_added: [],
    nodes_removed: [],
    attrs_changed: [],
    inputs_changed: {},
    focus_shift: null,
    mutation_count: 0,
    settle_ms: 0,
    truncated: false,
    partial: true
  };
  return response;
}

function hasActiveAutomationSessionForTab(tabId) {
  if (!Number.isFinite(tabId)) return false;
  const sessions = getActiveSessionsMap();
  for (const session of sessions.values()) {
    if (!session || session.isBackgroundAgent) continue;
    if (session.tabId === tabId || session.originalTabId === tabId || session.previousTabId === tabId) {
      return true;
    }
  }
  return false;
}

async function navigateTabAndWaitForCommit(tabId, url) {
  const events = chrome.webNavigation;
  if (!events?.onCommitted) {
    // Embedded hosts without webNavigation still have to confirm the requested URL.
    const updated = await chrome.tabs.update(tabId, { url });
    return updated?.url === url ? { success: true, tab: updated } : {
      success: false, errorCode: 'PAGE_UNRESPONSIVE', outcome: 'unknown', mayHaveExecuted: true,
      error: 'Navigation was requested but the destination has not committed. Use close_tab if the page remains stuck.'
    };
  }
  let settled = false;
  let timer;
  let recoveryTimer;
  let recovered = false;
  let navigationRequested = false;
  const listeners = [];
  let finish;
  const result = new Promise(resolve => { finish = value => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    clearTimeout(recoveryTimer);
    for (const [event, listener] of listeners) event.removeListener(listener);
    resolve(value);
  }; });
  const listen = (event, listener) => {
    if (!event) return;
    event.addListener(listener);
    listeners.push([event, listener]);
  };
  // This navigation also aborts the outgoing page's unfinished load, and
  // webNavigation reports that under the outgoing document. A failure of this
  // navigation carries the error page's document, or none.
  let outgoingDocumentId;
  if (typeof events.getFrame === 'function') {
    Promise.resolve(events.getFrame({ tabId, frameId: 0 }))
      .then(frame => { outgoingDocumentId = frame && frame.documentId; }, () => {});
  }
  const committed = details => {
    if (details.tabId === tabId && details.frameId === 0) finish({ success: true, url: details.url });
  };
  listen(events.onCommitted, committed);
  listen(events.onReferenceFragmentUpdated, committed);
  listen(events.onHistoryStateUpdated, committed);
  listen(events.onErrorOccurred, details => {
    // Recovering a hung renderer can abort the outgoing page's own load before
    // this navigation is requested; that error is not this navigation's.
    if (!navigationRequested) return;
    if (outgoingDocumentId && details.documentId === outgoingDocumentId) return;
    if (details.tabId === tabId && details.frameId === 0) finish({
      success: false, errorCode: 'navigation_failed', error: details.error,
      outcome: 'failed', mayHaveExecuted: false
    });
  });
  listen(chrome.tabs.onRemoved, removedId => {
    if (removedId === tabId) finish({ success: false, errorCode: 'navigation_failed', error: 'Tab closed during navigation' });
  });
  timer = setTimeout(() => finish({ success: false, errorCode: 'PAGE_UNRESPONSIVE',
    outcome: navigationRequested ? 'unknown' : 'failed', mayHaveExecuted: navigationRequested, retryable: false,
    error: navigationRequested
      ? 'Navigation did not commit before its deadline. Use close_tab to recover the stuck tab.'
      : 'The renderer did not recover before the navigation deadline. Use close_tab to recover the stuck tab.' }), 10000);
  try {
    const recoverRenderer = async () => {
      if (typeof recoverStalledTabNavigation !== 'function') return false;
      try { return await recoverStalledTabNavigation(tabId, () => !settled, { allowCrash: !navigationRequested }); }
      catch (error) {
        globalThis.automationLogger?.debug('Navigation renderer recovery failed', { tabId, error: error.message || String(error) });
        return false;
      }
    };
    const requestNavigation = async () => {
      // Recover the outgoing renderer before a navigation changes its debugger
      // target. Responsive pages only incur the short responsiveness probe.
      recovered = await recoverRenderer();
      if (settled) return;
      if (globalThis.FsbDebuggerSessions && !globalThis.FsbDebuggerSessions.isReady(tabId)) {
        try { await globalThis.FsbDebuggerSessions.retain(tabId); }
        catch (error) {
          globalThis.automationLogger?.debug('Navigation debugger initialization failed', { tabId, error: error.message });
        }
      }
      if (settled) return;
      navigationRequested = true;
      // A hung renderer can also delay the tabs.update callback. The commit
      // listener and recovery deadline keep running while it is pending.
      const updating = chrome.tabs.update(tabId, { url });
      updating.catch(error => finish({ success: false, errorCode: 'navigation_failed',
        error: error.message || String(error), outcome: 'failed', mayHaveExecuted: false }));
      if (!settled) recoveryTimer = setTimeout(async () => {
        recovered = (await recoverRenderer()) || recovered;
      }, 3000);
    };
    requestNavigation().catch(error => finish({ success: false, errorCode: 'navigation_failed',
      error: error.message || String(error), outcome: 'failed', mayHaveExecuted: false }));
    const navigation = await result;
    if (!navigation.success && globalThis.FsbDebuggerSessions) {
      globalThis.FsbDebuggerSessions.releaseUnowned().catch(() => {});
    }
    const current = await chrome.tabs.get(tabId);
    return navigation.success
      ? { success: true, tab: { ...current, url: navigation.url }, recovered }
      : { ...navigation, tabId, currentUrl: current.url, pendingUrl: current.pendingUrl };
  } catch (error) {
    finish({ success: false });
    throw error;
  }
}

async function handleNavigateRoute({ params, client, tab }) {
  const { agentId } = params || {};
  // Phase 240: agentId now load-bearing for the bindTab D-08 site below.
  if (!params?.url || typeof params.url !== 'string') {
    return createMcpInvalidParamsError('navigate', 'navigate requires url');
  }
  if (isMcpExtensionPageTarget(params.url)) return refuseMcpExtensionPage('navigate', params.url);

  try {
    getChromeTabsApi();
    const targetTabId = Number.isFinite(params.tabId)
      ? params.tabId
      : (tab && Number.isFinite(tab.id) ? tab.id : null);

    if (targetTabId === null) {
      const { tab: createdTab, bindResult } = await createMcpControlledTab({ tool: 'navigate', url: params.url, active: false, agentId });
      if (bindResult && bindResult.success === false) return bindResult;
      const extra = (bindResult && bindResult.ownershipToken)
        ? { ownershipToken: bindResult.ownershipToken }
        : {};
      if (createdTab && Number.isFinite(createdTab.id)) {
        await activateSidePanelAgentTab(agentId, createdTab.id);
      }
      return sanitizeSingleTab('navigate', createdTab, extra);
    }

    const ownershipPrecheck = checkClaimableTargetBeforeSideEffect({
      tool: 'navigate',
      tabId: targetTabId,
      agentId,
      ownershipToken: params.ownershipToken
    });
    if (ownershipPrecheck) return ownershipPrecheck;

    // Phase 243 plan 02 (BG-04): stamp lastAgentNavigationAt BEFORE the
    // chrome.tabs.update so the webNavigation.onCommitted listener suppresses
    // its agent-tab-user-navigation emission within the 500ms window for
    // user-initiated transitionTypes (link / typed) the commit produces.
    try {
      if (typeof globalThis !== 'undefined'
          && globalThis.fsbAgentRegistryInstance
          && typeof globalThis.fsbAgentRegistryInstance.stampAgentNavigation === 'function') {
        globalThis.fsbAgentRegistryInstance.stampAgentNavigation(targetTabId);
      }
    } catch (_e) { /* best-effort */ }
    const navigation = await navigateTabAndWaitForCommit(targetTabId, params.url);
    if (!navigation.success) return navigation;
    const updatedTab = navigation.tab;
    await activateSidePanelAgentTab(agentId, targetTabId);

    // Phase 240 D-08: bindTab on the navigated tab BEFORE returning success
    // so the originating agent owns the tab; the freshly minted ownershipToken
    // threads back through sanitizeSingleTab so AgentScope can capture it.
    let bindResult = await bindClaimedTabOrError({ tool: 'navigate', tabId: targetTabId, agentId });
    if (bindResult && bindResult.success === false) return bindResult;
    const extra = (bindResult && bindResult.ownershipToken)
      ? { ownershipToken: bindResult.ownershipToken }
      : {};
    if (navigation.recovered) extra.recovered = true;
    return sanitizeSingleTab('navigate', { ...updatedTab, id: targetTabId, url: updatedTab?.url || params.url }, extra);
  } catch (error) {
    return createMcpRouteError('navigate', 'browser', MCP_ROUTE_RECOVERY_HINT, { error: error.message || String(error) });
  }
}

async function handleNavigationHistoryRoute({ tool, params, client }) {
  const { agentId } = params || {};
  // Phase 240: agentId now load-bearing for the bindTab D-08 site below.
  let targetTabId = Number.isFinite(params?.tabId) ? params.tabId : null;
  try {
    getChromeTabsApi();
    const activeTab = await getActiveTabFromClient(client);
    if (!activeTab?.id && targetTabId === null) {
      return createMcpRouteError(tool, 'browser', 'Use list_tabs or open_tab to find a navigable tab before retrying.', {
        errorCode: 'no_active_tab',
        error: 'No active tab available for navigation'
      });
    }

    targetTabId = targetTabId === null ? activeTab.id : targetTabId;
    // Phase 243 plan 02 (BG-04): stamp BEFORE chrome.tabs.goBack/goForward/
    // reload so the webNavigation.onCommitted listener suppresses its
    // agent-tab-user-navigation emission within the 500ms window. The
    // auto_bookmark / reload transitionTypes both fall in
    // USER_INITIATED_TRANSITIONS and would otherwise trip a false positive.
    try {
      if (typeof globalThis !== 'undefined'
          && globalThis.fsbAgentRegistryInstance
          && typeof globalThis.fsbAgentRegistryInstance.stampAgentNavigation === 'function') {
        globalThis.fsbAgentRegistryInstance.stampAgentNavigation(targetTabId);
      }
    } catch (_e) { /* best-effort */ }
    if (tool === 'go_back') {
      await chrome.tabs.goBack(targetTabId);
    } else if (tool === 'go_forward') {
      await chrome.tabs.goForward(targetTabId);
    } else {
      await chrome.tabs.reload(targetTabId);
    }

    // Phase 240 D-08: bindTab on the navigated tab BEFORE returning success.
    let bindResult = null;
    if (agentId
        && typeof globalThis !== 'undefined'
        && globalThis.fsbAgentRegistryInstance
        && typeof globalThis.fsbAgentRegistryInstance.bindTab === 'function'
        && Number.isFinite(targetTabId)) {
      try {
        bindResult = await globalThis.fsbAgentRegistryInstance.bindTab(agentId, targetTabId);
      } catch (_e) {
        bindResult = null;
      }
    }
    const response = { success: true, tool, tabId: targetTabId };
    if (bindResult && bindResult.ownershipToken) {
      response.ownershipToken = bindResult.ownershipToken;
    }
    return response;
  } catch (error) {
    return {
      success: false,
      errorCode: 'navigation_unavailable',
      tool,
      tabId: targetTabId,
      error: error.message || String(error)
    };
  }
}

// ---- Phase 242 'back' MCP tool helpers ---------------------------------
// Single-step ownership-gated history-back. Order in declaration:
//   waitForBackSettle  -- helper used by handleBackRoute settle race.
//   classifyBackOutcome -- helper used by handleBackRoute status mapping.
//   handleBackRoute     -- the route entry exposed via MCP_PHASE199_MESSAGE_ROUTES.
// Hard invariants (BACK-02..BACK-05, D-08):
//   * No chrome.tabs.update reference anywhere in this section
//     (background-tab compatibility).
//   * The 5-code status discriminator is canonical:
//       'ok' | 'no_history' | 'cross_origin' | 'bf_cache' | 'fragment_only'.
//   * Phase 240 ownership gate is invoked at the TOP of handleBackRoute
//     because dispatchMcpMessageRoute does NOT inline-gate message routes
//     today (only dispatchMcpToolRoute does, line 194).

/**
 * Race three legs to detect when chrome.tabs.goBack has settled:
 *   1. chrome.tabs.onUpdated 'complete' for the target tab.
 *   2. window 'pageshow' event observed inside the post-back document via
 *      chrome.scripting.executeScript injection. Captures event.persisted
 *      so the caller can distinguish BF-cache restoration.
 *   3. Hard 2s timeout (caller passes timeoutMs).
 * Self-cleans the onUpdated listener and the timeout regardless of which
 * leg wins. Resolves at most once via the `finished` guard.
 *
 * @param {number} tabId  Target tab id (must be finite).
 * @param {number} timeoutMs  Outer hard cap (ms). RESEARCH lines 333-371.
 * @returns {Promise<{method:'pageshow'|'onUpdated'|'timeout', persisted: boolean|null}>}
 */
function waitForBackSettle(tabId, timeoutMs) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      try { cleanup(); } catch (_e) { /* swallow */ }
      resolve(result);
    };

    let onUpdatedListener = null;
    let timeoutHandle = null;

    const cleanup = () => {
      if (onUpdatedListener && typeof chrome !== 'undefined'
          && chrome.tabs && chrome.tabs.onUpdated
          && typeof chrome.tabs.onUpdated.removeListener === 'function') {
        try { chrome.tabs.onUpdated.removeListener(onUpdatedListener); } catch (_e) {}
      }
      onUpdatedListener = null;
      if (timeoutHandle !== null) {
        try { clearTimeout(timeoutHandle); } catch (_e) {}
        timeoutHandle = null;
      }
    };

    // Leg 1: chrome.tabs.onUpdated 'complete'.
    if (typeof chrome !== 'undefined'
        && chrome.tabs && chrome.tabs.onUpdated
        && typeof chrome.tabs.onUpdated.addListener === 'function') {
      onUpdatedListener = (updatedTabId, changeInfo) => {
        if (updatedTabId === tabId && changeInfo && changeInfo.status === 'complete') {
          finish({ method: 'onUpdated', persisted: null });
        }
      };
      try { chrome.tabs.onUpdated.addListener(onUpdatedListener); } catch (_e) { onUpdatedListener = null; }
    }

    // Leg 2: pageshow via injected one-shot listener.
    if (typeof chrome !== 'undefined' && chrome.scripting
        && typeof chrome.scripting.executeScript === 'function') {
      // Inner timeout deliberately above the outer budget so the outer
      // Promise.race's timeout leg always resolves first when no pageshow.
      const innerTimeoutMs = Math.max(timeoutMs + 500, 2500);
      const inject = async () => {
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId },
            func: (innerTimeout) => new Promise((res) => {
              const handler = (event) => {
                window.removeEventListener('pageshow', handler);
                res({ method: 'pageshow', persisted: !!event.persisted });
              };
              window.addEventListener('pageshow', handler, { once: true });
              setTimeout(() => {
                try { window.removeEventListener('pageshow', handler); } catch (_e) {}
                res({ method: 'pageshow', persisted: null, timeout: true });
              }, innerTimeout);
            }),
            args: [innerTimeoutMs]
          });
          if (Array.isArray(results) && results.length > 0) {
            const inner = results[0] && results[0].result;
            if (inner && inner.method === 'pageshow' && inner.timeout !== true) {
              finish({ method: 'pageshow', persisted: !!inner.persisted });
            }
          }
        } catch (_e) {
          // Intentional swallow per RESEARCH line 350-356: chrome:// pages
          // and other restricted contexts cannot host injection. Let the
          // other legs decide the outcome.
        }
      };
      inject();
    }

    // Leg 3: hard timeout.
    timeoutHandle = setTimeout(() => {
      finish({ method: 'timeout', persisted: null });
    }, Math.max(0, timeoutMs));
  });
}

/**
 * Map pre/post URL components + settle outcome to the canonical 5-status
 * discriminator. Mirrors RESEARCH lines 376-396 with the Pitfall-1 SPA
 * carve-out (timeout + URL changed + same origin -> 'ok', not 'bf_cache').
 *
 * Resolution order (first match wins):
 *   1. preUrl === postUrl                        -> 'ok' (defensive; SPA replaceState).
 *   2. same origin + same pathname + same search + different hash -> 'fragment_only'.
 *   3. preOrigin && postOrigin && preOrigin !== postOrigin -> 'cross_origin'.
 *   4. settled.method === 'pageshow' && settled.persisted === true -> 'bf_cache'.
 *   5. settled.method === 'timeout' && postUrl === preUrl -> 'bf_cache'.
 *   6. default                                            -> 'ok'.
 *
 * Note: case (1) returns 'ok' rather than a no-op marker because callers
 * upstream (Phase 240 gate + handleBackRoute) treat 'ok' as the success
 * baseline; SPA replaceState scenarios where the URL is identical are
 * indistinguishable from idempotent back without observable state change,
 * so 'ok' is the truthful classification.
 *
 * WR-02 best-effort caveat: the 'bf_cache' discriminator is only as
 * accurate as the pageshow leg of waitForBackSettle. That leg injects
 * its listener via chrome.scripting.executeScript AFTER chrome.tabs.goBack
 * has already fired (handleBackRoute step 5 -> step 6), so a same-origin
 * BF-cache restoration whose pageshow event fires before the listener
 * lands will fall through to the 'ok' default branch instead of being
 * classified as 'bf_cache'. Callers relying on 'bf_cache' for snapshot
 * invalidation should treat 'ok' as best-effort and may occasionally
 * shadow a missed BF-cache event.
 *
 * Note: 'no_history' is decided upstream by handleBackRoute's
 * history.length precheck (step 4); this helper only classifies the
 * post-goBack settle outcome.
 *
 * @param {object} args
 * @param {string} args.preUrl    URL from chrome.tabs.get BEFORE goBack.
 * @param {string} args.postUrl   URL from chrome.tabs.get AFTER settle.
 * @param {string} args.preOrigin URL.origin parsed from preUrl, or '' on parse failure.
 * @param {string} args.postOrigin URL.origin parsed from postUrl, or '' on parse failure.
 * @param {{method:string,persisted:boolean|null}} args.settled  waitForBackSettle output.
 * @returns {'ok'|'cross_origin'|'bf_cache'|'fragment_only'}
 */
function classifyBackOutcome({ preUrl, postUrl, preOrigin, postOrigin, settled }) {
  if (preUrl === postUrl) {
    // Defensive: SPA replaceState back may not change observable URL.
    return 'ok';
  }

  // Fragment-only: same origin + same pathname + same search, different hash.
  let prePath = '', preSearch = '', preHash = '';
  let postPath = '', postSearch = '', postHash = '';
  try { const u = new URL(preUrl); prePath = u.pathname; preSearch = u.search; preHash = u.hash; } catch (_e) {}
  try { const u = new URL(postUrl); postPath = u.pathname; postSearch = u.search; postHash = u.hash; } catch (_e) {}
  if (preOrigin && postOrigin && preOrigin === postOrigin
      && prePath === postPath && preSearch === postSearch && preHash !== postHash) {
    return 'fragment_only';
  }

  if (preOrigin && postOrigin && preOrigin !== postOrigin) {
    return 'cross_origin';
  }

  if (settled && settled.method === 'pageshow' && settled.persisted === true) {
    return 'bf_cache';
  }

  // Pitfall-1: timeout with URL change is the SPA case -- classify as 'ok'.
  // Only timeout WITHOUT URL change is treated as bf_cache.
  if (settled && settled.method === 'timeout' && postUrl === preUrl) {
    return 'bf_cache';
  }

  return 'ok';
}

/**
 * Phase 242 BACK-02..BACK-05: handle the 'mcp:go-back' bridge message.
 *
 * Flow (synchronous up to first await; D-07 gate discipline):
 *   1. Defensive ownership gate (since dispatchMcpMessageRoute does NOT
 *      inline-gate message routes today; the inline gate lives only in
 *      dispatchMcpToolRoute at line 194). Cross-agent calls reject here
 *      with TAB_NOT_OWNED + ownerAgentId before any chrome API touches.
 *   2. Resolve targetTabId (payload.tabId or active tab).
 *   3. Capture pre-back URL via chrome.tabs.get.
 *   4. history.length precheck via chrome.scripting.executeScript. On
 *      depth <= 1 OR injection failure (chrome:// etc.), return
 *      { status: 'no_history', resultingUrl: preUrl, historyDepth }
 *      WITHOUT calling chrome.tabs.goBack.
 *   5. chrome.tabs.goBack -- background-tab safe (no chrome.tabs.update).
 *   6. waitForBackSettle race (pageshow / onUpdated complete / 2s timeout).
 *   7. chrome.tabs.get post-back. If tab closed mid-flight, return
 *      { errorCode: 'tab_closed_during_back' } (Pitfall 5).
 *   8. classifyBackOutcome -> 5-code status.
 *   9. bindTab parity (D-08 mirrors handleNavigationHistoryRoute lines
 *      431-443 exactly) so cross-origin back refreshes the
 *      (agentId, tabId, ownershipToken) triple.
 *
 * @param {object} args
 * @param {string} args.type     'mcp:go-back'.
 * @param {object} args.payload  Bridge envelope payload (agentId, ownershipToken, tabId?).
 * @param {object} [args.client] Optional bridge client (active-tab resolver).
 * @returns {Promise<object>}    Either { success:true, status, resultingUrl, historyDepth, tabId, ownershipToken? }
 *                               or a Phase 240 reject {success:false, code:'TAB_NOT_OWNED', ...}
 *                               or createMcpRouteError-shaped error.
 */
async function handleBackRoute({ payload = {}, client = null }) {
  // 1. Defensive ownership gate (mirror dispatchMcpToolRoute line 194).
  // dispatchMcpMessageRoute does not inline-gate today; this defensive call
  // ensures cross-agent calls reject before any side effect.
  const gateResult = checkOwnershipGate({ tool: 'back', params: {}, payload });
  if (gateResult) return gateResult;

  const agentId = (payload && payload.agentId) || null;

  // 2. Resolve targetTabId.
  let targetTabId = (payload && Number.isFinite(payload.tabId)) ? payload.tabId : null;
  try {
    getChromeTabsApi();
  } catch (error) {
    return createMcpRouteError('back', 'browser', MCP_ROUTE_RECOVERY_HINT, {
      errorCode: 'navigation_unavailable',
      error: error.message || String(error)
    });
  }

  if (targetTabId === null) {
    let activeTab = null;
    try {
      activeTab = await getActiveTabFromClient(client);
    } catch (_e) {
      activeTab = null;
    }
    if (!activeTab || !Number.isFinite(activeTab.id)) {
      return createMcpRouteError('back', 'browser', 'Use list_tabs or open_tab to find a navigable tab before retrying.', {
        errorCode: 'no_active_tab',
        error: 'No active tab available for back navigation'
      });
    }
    targetTabId = activeTab.id;

    // WR-01: The gate above (step 1) ran with payload.tabId omitted, which
    // causes _resolveTabIdForGate to skip the tab-ownership arm entirely.
    // Now that we have a concrete tabId, re-run the gate so a registered-
    // but-non-owning agent cannot drive history-back on a tab it does not
    // own. The gate is sync and cheap; thread the resolved tabId through a
    // fresh payload object to preserve the existing contract.
    const recheck = checkOwnershipGate({
      tool: 'back',
      params: {},
      payload: { ...payload, tabId: targetTabId }
    });
    if (recheck) return recheck;
  }
  // Phase 69 D-17: same-call expect, resolved only after the ownership gates.
  const expectCtx = _resolveExpectSpec(payload && payload.expect, 'back');

  // 3. Capture pre-back state.
  let preTab = null;
  try {
    preTab = await chrome.tabs.get(targetTabId);
  } catch (error) {
    return createMcpRouteError('back', 'browser', MCP_ROUTE_RECOVERY_HINT, {
      errorCode: 'tab_unavailable',
      tabId: targetTabId,
      error: error.message || String(error)
    });
  }
  const preUrl = (preTab && typeof preTab.url === 'string') ? preTab.url : '';
  let preOrigin = '';
  try { preOrigin = new URL(preUrl).origin; } catch (_e) { preOrigin = ''; }

  // 4. history.length precheck (BACK-02). Failure modes (chrome://, no
  // permission, tab in restricted context) all collapse to 'no_history'
  // fail-closed: never call goBack on an unverifiable history length.
  let historyDepth = 0;
  let prechecked = false;
  try {
    if (chrome && chrome.scripting && typeof chrome.scripting.executeScript === 'function') {
      const results = await chrome.scripting.executeScript({
        target: { tabId: targetTabId },
        func: () => window.history.length
      });
      if (Array.isArray(results) && results.length > 0) {
        const raw = results[0] && results[0].result;
        if (Number.isFinite(raw)) {
          historyDepth = raw;
          prechecked = true;
        }
      }
    }
  } catch (_e) {
    // Restricted contexts (chrome://, devtools, etc.) -- fall through to
    // the no_history fail-closed branch below.
    prechecked = false;
  }
  if (!prechecked || historyDepth <= 1) {
    const noHistory = {
      success: true,
      status: 'no_history',
      resultingUrl: preUrl,
      historyDepth: prechecked ? historyDepth : 1,
      tabId: targetTabId,
      tool: 'back'
    };
    // Nothing navigated, so no commit is required.
    return expectCtx ? _attachExpectResult(noHistory, expectCtx, targetTabId, null) : noHistory;
  }

  // RESEARCH Pitfall 1: the settle below can end (2 s timeout, pageshow or
  // onUpdated leg) before the history navigation commits, so with expect the
  // commit watcher is subscribed before goBack and the checks wait for it.
  const backCommit = expectCtx ? _watchMainFrameCommit(targetTabId, 'back') : null;

  // 5. Fire goBack. NEVER call the focus-stealing tabs update API here
  //    (D-08 background-tab posture; verification gate excludes the literal
  //    method call from this handler body).
  // Phase 243 plan 02 (BG-04): stamp BEFORE chrome.tabs.goBack so the
  // webNavigation.onCommitted listener suppresses its
  // agent-tab-user-navigation emission within the 500ms window. Phase 242
  // back transitionType auto_bookmark falls in USER_INITIATED_TRANSITIONS;
  // this is the canonical false-positive vector the suppression guards.
  try {
    if (typeof globalThis !== 'undefined'
        && globalThis.fsbAgentRegistryInstance
        && typeof globalThis.fsbAgentRegistryInstance.stampAgentNavigation === 'function') {
      globalThis.fsbAgentRegistryInstance.stampAgentNavigation(targetTabId);
    }
  } catch (_e) { /* best-effort */ }
  try {
    await chrome.tabs.goBack(targetTabId);
  } catch (error) {
    if (backCommit) backCommit.dispose();
    return {
      success: false,
      errorCode: 'navigation_unavailable',
      tool: 'back',
      tabId: targetTabId,
      error: error.message || String(error)
    };
  }

  // 6. Settle race (BACK-04).
  const settled = await waitForBackSettle(targetTabId, 2000);

  // 7. Read post-back state.
  let postTab = null;
  try {
    postTab = await chrome.tabs.get(targetTabId);
  } catch (error) {
    if (backCommit) backCommit.dispose();
    return {
      success: false,
      errorCode: 'tab_closed_during_back',
      tool: 'back',
      tabId: targetTabId,
      error: error.message || String(error)
    };
  }
  const postUrl = (postTab && typeof postTab.url === 'string') ? postTab.url : '';
  let postOrigin = '';
  try { postOrigin = new URL(postUrl).origin; } catch (_e) { postOrigin = ''; }

  // 8. Classify (BACK-03).
  const status = classifyBackOutcome({ preUrl, postUrl, preOrigin, postOrigin, settled });

  // 9. bindTab parity (D-08): mirror handleNavigationHistoryRoute exactly so
  // cross-origin back refreshes the (agentId, tabId, ownershipToken) triple.
  let bindResult = null;
  if (agentId
      && typeof globalThis !== 'undefined'
      && globalThis.fsbAgentRegistryInstance
      && typeof globalThis.fsbAgentRegistryInstance.bindTab === 'function'
      && Number.isFinite(targetTabId)) {
    try {
      bindResult = await globalThis.fsbAgentRegistryInstance.bindTab(agentId, targetTabId);
    } catch (_e) {
      bindResult = null;
    }
  }

  const response = {
    success: true,
    status,
    resultingUrl: postUrl,
    historyDepth,
    tabId: targetTabId,
    tool: 'back'
  };
  if (bindResult && bindResult.ownershipToken) {
    response.ownershipToken = bindResult.ownershipToken;
  }
  // Phase 69 D-17: evaluated after back's own settle and bindTab.
  if (backCommit) {
    try { await _attachExpectResult(response, expectCtx, targetTabId, backCommit); }
    finally { backCommit.dispose(); }
  }
  return response;
}

async function createMcpControlledTab({ tool, url = 'about:blank', active = false, agentId }) {
  const sessions = globalThis.FsbDebuggerSessions;
  const tab = await chrome.tabs.create({ url: sessions ? 'about:blank' : url, active });
  const bindResult = await bindClaimedTabOrError({ tool, tabId: tab?.id, agentId });
  if (bindResult?.success === false) {
    if (Number.isFinite(tab?.id)) await chrome.tabs.remove(tab.id).catch(() => {});
    return { tab, bindResult };
  }
  if (!sessions || !Number.isFinite(tab?.id)) return { tab, bindResult };
  try { await sessions.retain(tab.id); }
  catch (error) {
    globalThis.automationLogger?.debug('Controlled tab debugger initialization failed', { tabId: tab.id, error: error.message });
  }
  // Establish the interruption channel before any destination scripts run.
  const updated = url === 'about:blank' ? tab : await chrome.tabs.update(tab.id, { url });
  return { tab: updated, bindResult };
}

async function handleOpenTabRoute({ params }) {
  const { agentId } = params || {};
  if (params && typeof params.url === 'string' && isMcpExtensionPageTarget(params.url)) {
    return refuseMcpExtensionPage('open_tab', params.url);
  }
  // Phase 240: agentId now load-bearing for the bindTab D-08 site below.
  try {
    getChromeTabsApi();
    // Phase 246 D-05: default to background; explicit active:true required to
    // steal focus. This eliminates the "open_tab steals user focus mid-task"
    // multi-agent UX bug. The bindTab + ownershipToken contract (D-08) below
    // is preserved byte-for-byte.
    const { tab, bindResult } = await createMcpControlledTab({ tool: 'open_tab', url: params.url || 'about:blank', active: params.active === true, agentId });
    if (bindResult?.success === false) return bindResult;
    if (tab && Number.isFinite(tab.id)) await activateSidePanelAgentTab(agentId, tab.id);
    const extra = (bindResult && bindResult.ownershipToken)
      ? { ownershipToken: bindResult.ownershipToken }
      : {};
    return attachOpenTabChangeReport(sanitizeSingleTab('open_tab', tab, extra), params);
  } catch (error) {
    return createMcpRouteError('open_tab', 'browser', MCP_ROUTE_RECOVERY_HINT, { error: error.message || String(error) });
  }
}

// Phase 34: MCP front door for upload_file. Tab ownership is already enforced
// by resolveAgentTabOrError + checkOwnershipGate before this runs; the shared
// background helper (executeUploadFile) owns the denylist + audit chokepoint.
async function handleUploadFileRoute({ params, tab, payload }) {
  const p = params || {};
  const targetTabId = Number.isFinite(p.tabId)
    ? p.tabId
    : (tab && Number.isFinite(tab.id) ? tab.id : null);
  if (!Number.isFinite(targetTabId)) {
    return createMcpInvalidParamsError('upload_file', 'upload_file requires a resolved tab');
  }
  if (typeof p.selector !== 'string' || !p.selector.trim()) {
    return createMcpInvalidParamsError('upload_file', 'upload_file requires a selector');
  }
  if (typeof p.file_path !== 'string' || !p.file_path.trim()) {
    return createMcpInvalidParamsError('upload_file', 'upload_file requires file_path');
  }
  const uploadFn = (typeof globalThis !== 'undefined' && typeof globalThis.executeUploadFile === 'function')
    ? globalThis.executeUploadFile
    : null;
  if (!uploadFn) {
    return createMcpRouteError('upload_file', 'browser', MCP_ROUTE_RECOVERY_HINT, { error: 'upload handler unavailable' });
  }
  try {
    const result = await uploadFn(targetTabId, p.selector, p.file_path, {
      allowManagedScreenshot: payload && payload.managedScreenshotAttested === true
    });
    if (result && result.success) {
      return { success: true, tool: 'upload_file', method: result.method, selector: result.selector, file: result.file };
    }
    return createMcpRouteError('upload_file', 'browser', MCP_ROUTE_RECOVERY_HINT, {
      error: (result && result.error) || 'upload_file failed',
      reason: result && result.reason
    });
  } catch (error) {
    return createMcpRouteError('upload_file', 'browser', MCP_ROUTE_RECOVERY_HINT, { error: error.message || String(error) });
  }
}

async function handleSwitchTabRoute({ params }) {
  const { agentId } = params || {};
  if (!Number.isFinite(params?.tabId)) {
    return createMcpInvalidParamsError('switch_tab', 'switch_tab requires numeric tabId');
  }

  try {
    getChromeTabsApi();
    const ownershipPrecheck = checkClaimableTargetBeforeSideEffect({
      tool: 'switch_tab',
      tabId: params.tabId,
      agentId,
      ownershipToken: params.ownershipToken
    });
    if (ownershipPrecheck) return ownershipPrecheck;

    const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const previousTabId = currentTab ? currentTab.id : null;

    // switch_tab is background-safe by default. Its explicit active:true flag
    // is the only foreground escape hatch for MCP tab selection.
    const toolDef = (typeof _mcp_getToolByName === 'function')
      ? _mcp_getToolByName('switch_tab')
      : null;
    const forceForeground = !!(toolDef && toolDef._forceForeground === true && params.active === true);

    let tab = await chrome.tabs.get(params.tabId);
    // Never claim a tab that shows an extension page (the user's open
    // Control Panel, for one): the claim itself is refused.
    if (tab && (isMcpExtensionPageTarget(tab.url) || isMcpExtensionPageTarget(tab.pendingUrl))) {
      return refuseMcpExtensionPage('switch_tab', tab.url || tab.pendingUrl);
    }
    const bindResult = await bindClaimedTabOrError({ tool: 'switch_tab', tabId: params.tabId, agentId });
    if (bindResult && bindResult.success === false) return bindResult;

    if (forceForeground) {
      tab = await chrome.tabs.update(params.tabId, { active: true });
      if (chrome.tabs.get) {
        tab = await chrome.tabs.get(params.tabId);
      }
      if (typeof chrome !== 'undefined' && chrome.windows?.update && tab?.windowId) {
        await chrome.windows.update(tab.windowId, { focused: true });
      }
    }
    // A side-panel-started agent's working tab always comes forward, even when the
    // agent did not ask for it. No-op for ordinary MCP clients.
    if (!forceForeground) await activateSidePanelAgentTab(agentId, params.tabId);

    const extra = (bindResult && bindResult.ownershipToken)
      ? { ownershipToken: bindResult.ownershipToken }
      : {};
    return sanitizeSingleTab('switch_tab', tab, { tabId: params.tabId, previousTabId, ...extra });
  } catch (error) {
    return createMcpRouteError('switch_tab', 'browser', MCP_ROUTE_RECOVERY_HINT, { error: error.message || String(error), tabId: params.tabId });
  }
}

async function handleCloseTabRoute({ params }) {
  const tabId = params && Number.isFinite(params.tabId) ? params.tabId : null;
  if (!Number.isFinite(tabId)) {
    return createMcpInvalidParamsError('close_tab', 'close_tab requires numeric tabId');
  }

  try {
    getChromeTabsApi();
    const tab = await chrome.tabs.get(tabId);
    if (tab && tab.active === true && params.allow_active !== true) {
      return createMcpRouteError('close_tab', 'browser', 'Pass allow_active:true only if you intentionally want to close the active tab.', {
        errorCode: 'active_tab_close_rejected',
        tabId,
        error: 'close_tab refused to close the active tab without allow_active:true'
      });
    }

    await chrome.tabs.remove(tabId);
    if (typeof globalThis !== 'undefined'
        && globalThis.fsbAgentRegistryInstance
        && typeof globalThis.fsbAgentRegistryInstance.releaseTab === 'function') {
      try {
        await globalThis.fsbAgentRegistryInstance.releaseTab(tabId);
      } catch (_e) { /* chrome.tabs.onRemoved also performs registry cleanup */ }
    }

    return attachCloseTabChangeReport({
      success: true,
      tool: 'close_tab',
      tabId,
      closed: true,
      wasActive: Boolean(tab && tab.active)
    }, tab);
  } catch (error) {
    return createMcpRouteError('close_tab', 'browser', MCP_ROUTE_RECOVERY_HINT, {
      error: error.message || String(error),
      tabId
    });
  }
}

async function handleListTabsRoute({ params }) {
  const { agentId } = params || {};
  try {
    getChromeTabsApi();
    const reg = (typeof globalThis !== 'undefined')
      ? globalThis.fsbAgentRegistryInstance
      : null;
    if (!reg || typeof reg.getAgentTabs !== 'function') {
      return createMcpOwnershipError('AGENT_REGISTRY_UNAVAILABLE', {
        requestingAgentId: agentId || null
      });
    }
    if (!agentId || (typeof reg.hasAgent === 'function' && !reg.hasAgent(agentId))) {
      return createMcpOwnershipError('AGENT_NOT_REGISTERED', {
        requestingAgentId: agentId || null
      });
    }
    const ownedTabIds = reg.getAgentTabs(agentId);
    if (ownedTabIds === null) {
      return createMcpOwnershipError('AGENT_NOT_REGISTERED', {
        requestingAgentId: agentId
      });
    }
    if (!Array.isArray(ownedTabIds)) {
      return createMcpOwnershipError('AGENT_REGISTRY_UNAVAILABLE', {
        requestingAgentId: agentId
      });
    }

    // Resolve only registry-owned ids. Per-tab failures are expected when a
    // close races the registry's onRemoved cleanup; omit those stale ids.
    const ownedTabs = (await Promise.all(ownedTabIds.filter(Number.isFinite).map(async (tabId) => {
      try { return await chrome.tabs.get(tabId); }
      catch (_error) { return null; }
    }))).filter(Boolean);

    // Preserve currentWindowOnly without enumerating the browser. The active
    // tab lookup is used only to identify the current window and is never
    // returned unless that exact tab also belongs to the caller.
    let activeTab = null;
    try {
      const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
      activeTab = activeTabs && activeTabs[0] ? activeTabs[0] : null;
    } catch (_error) { /* activeTabId remains null; owned tabs still return */ }
    const visibleTabs = params?.currentWindowOnly === true && activeTab
      ? ownedTabs.filter((tab) => tab && tab.windowId === activeTab.windowId)
      : (params?.currentWindowOnly === true ? [] : ownedTabs);
    const sanitizedTabs = visibleTabs.map(sanitizeTab);
    const visibleIds = new Set(sanitizedTabs.map((tab) => tab.id));
    return {
      success: true,
      tool: 'list_tabs',
      tabs: sanitizedTabs,
      activeTabId: activeTab && visibleIds.has(activeTab.id) ? activeTab.id : null,
      totalTabs: sanitizedTabs.length
    };
  } catch (error) {
    return createMcpRouteError('list_tabs', 'browser', MCP_ROUTE_RECOVERY_HINT, { error: error.message || String(error) });
  }
}

async function handleExecuteJsRoute({ payload } = {}) {
  const { agentId } = payload || {};
  // Phase 240 will validate agent_id; Phase 238 deliberately ignores it.
  void agentId;
  return createMcpRouteError('execute_js', 'browser', MCP_ROUTE_RECOVERY_HINT, { error: 'execute_js remains handled by the bridge client direct scripting path' });
}

async function handleGetSiteGuideRoute({ params, client }) {
  if (!client || typeof client._handleGetSiteGuides !== 'function') {
    return createMcpRouteError('get_site_guide', 'browser', MCP_ROUTE_RECOVERY_HINT, { error: 'Bridge client site guide helper unavailable' });
  }
  return client._handleGetSiteGuides(params);
}

function boundedString(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

function boundedPositiveInt(value, defaultValue, maxValue) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return defaultValue;
  return Math.min(parsed, maxValue);
}

function isPromptOrRawResponseLog(entry) {
  const logType = entry?.data?.logType || entry?.logType || null;
  return logType === 'prompt' || logType === 'rawResponse';
}

function isSensitiveKey(key) {
  return /password|passcode|token|secret|apikey|api_key|authorization|credential|cardnumber|card_number|cvv|cvc|vault|payment|privatekey|private_key/i.test(String(key || ''));
}

function sanitizeValue(value, options = {}, depth = 0) {
  const maxString = options.maxString || 1000;
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.slice(0, maxString);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    const maxArray = options.maxArray || 50;
    return value.slice(0, maxArray).map(item => sanitizeValue(item, options, depth + 1));
  }
  if (typeof value === 'object') {
    if (depth >= (options.maxDepth || 3)) return '[object]';
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      if (isSensitiveKey(key)) continue;
      output[key] = sanitizeValue(item, options, depth + 1);
    }
    return output;
  }
  return String(value).slice(0, maxString);
}

function sanitizeLogEntry(entry) {
  return sanitizeValue(entry || {}, { maxString: 1000, maxArray: 50, maxDepth: 4 });
}

function filterAndCapLogs(logs, limit) {
  const cappedLimit = boundedPositiveInt(limit, 50, 200);
  return (Array.isArray(logs) ? logs : [])
    .filter(entry => !isPromptOrRawResponseLog(entry))
    .slice(-cappedLimit)
    .map(sanitizeLogEntry);
}

function sanitizeSessionMetadata(session) {
  if (!session || typeof session !== 'object') return null;
  const sanitized = sanitizeValue(session, { maxString: 1000, maxArray: 100, maxDepth: 4 });
  delete sanitized.logs;
  delete sanitized.actionHistory;
  return sanitized;
}

function sanitizeActionHistoryEntry(action) {
  const params = (action?.params && typeof action.params === 'object') ? action.params : {};
  const result = (action?.result && typeof action.result === 'object') ? action.result : {};
  return {
    tool: action?.tool || null,
    timestamp: action?.timestamp || null,
    iteration: action?.iteration || null,
    ...(params.selector ? { selector: boundedString(params.selector, 250) } : {}),
    ...(params.url ? { domain: getDomainFromUrl(params.url) } : {}),
    result: {
      // Stored rows keep a top-level success flag and no result object.
      success: typeof result.success === 'boolean' ? result.success : action?.success === true,
      ...(result.error ? { error: boundedString(result.error, 500) } : {})
    },
    // Phase 66 (D-05): only measured values; an unmeasured call has no key.
    ...(Number.isFinite(action?.durationMs) && action.durationMs >= 0 ? { durationMs: action.durationMs } : {}),
    ...(validProjectionTiming(action?.timing) ? { timing: validProjectionTiming(action.timing) } : {}),
    // Phase 68 (D-23): a fast step's marker; its params never leave.
    ...(action && action.decisionSource === 'jev' ? { decisionSource: 'jev' } : {})
  };
}

function sanitizeSessionDetail(session) {
  if (!session || typeof session !== 'object') {
    return null;
  }

  const sanitized = sanitizeSessionMetadata(session);
  // The raw replay record carries a signing receipt and is too deeply nested
  // for the generic metadata sanitizer. Expose it only through the verified,
  // receipt-free get_session_replay route below.
  delete sanitized.replay;
  if (session.replay && typeof session.replay === 'object') {
    sanitized.replaySummary = {
      integrity: session.replay.integrity || null,
      provenance: session.replay.provenance || null,
      manifestHash: session.replay.manifestHash || null,
      counts: sanitizeValue(session.replay.counts || {}, { maxString: 200, maxArray: 10, maxDepth: 3 })
    };
  }
  sanitized.logs = filterAndCapLogs(session.logs || [], 200);
  if (Array.isArray(session.actionHistory)) {
    sanitized.actionHistory = session.actionHistory.slice(-100).map(sanitizeActionHistoryEntry);
  }
  // Phase 233: defensive iteration intent log (toolCallLog) — captures every
  // tool call the LLM emitted regardless of whether actionHistory recorded it.
  if (Array.isArray(session.toolCallLog)) {
    sanitized.toolCallLog = session.toolCallLog.slice(-200);
  }
  // Phase 66 (MEAS-01; D-05, D-10, D-12): stored measurement fields leave only
  // through the explicit block below. The generic sanitizer drops every
  // /token/i key and flattens deep objects, so it would mangle them.
  delete sanitized.iterationTiming;
  delete sanitized.measurementSummary;
  // Phase 68 (AUTO-04, D-23): the same for the fast-mode block. It is added
  // only when the session has one, so other sessions read exactly as before.
  delete sanitized.jevMeasurement;
  sanitized.measurement = session.mode === 'mcp-agent'
    ? buildMcpMeasurementFromLegacy(session)
    : buildAutopilotMeasurement(session);
  if (session.jevMeasurement && typeof session.jevMeasurement === 'object' && !Array.isArray(session.jevMeasurement)) {
    sanitized.jevMeasurement = projectJevMeasurement(session.jevMeasurement);
  }
  withLegacyCostBasis(sanitized, session);
  return sanitized;
}

// ---- Phase 66 (MEAS-01/MEAS-02; D-03, D-06..D-08, D-12) -----------------------
//
// Journal-backed MCP sessions for get_session_detail. Journal tool.call events
// hold full request and result payloads, so they never leave as-is: each one
// becomes a pseudo-action fed through sanitizeActionHistoryEntry, then gains
// its sequence, route, logical tab and validated call timing. Paging is
// internal and bounded; the tool gains no parameters (MCP-04).
const JOURNAL_DETAIL_MAX_PAGES = 20;
const JOURNAL_DETAIL_PAGE_LIMIT = 500;
const JOURNAL_DETAIL_ROW_LIMIT = 100;

// Only an inline descriptor contributes, and only when it holds a plain
// object. Artifact and omitted descriptors contribute nothing.
function projectJournalDescriptorObject(descriptor) {
  if (!descriptor || typeof descriptor !== 'object' || descriptor.storage !== 'inline') return {};
  const inline = descriptor.inline;
  return inline && typeof inline === 'object' && !Array.isArray(inline) ? inline : {};
}

// The v1 call-timing contract: safe non-negative integer times, completedAt
// at or after receivedAt, fsbMs recomputed. Returns a fresh object or null.
function validProjectionTiming(value) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if (value.v !== 1) return null;
    const receivedAt = value.receivedAt;
    const completedAt = value.completedAt;
    if (!Number.isSafeInteger(receivedAt) || receivedAt < 0) return null;
    if (!Number.isSafeInteger(completedAt) || completedAt < receivedAt) return null;
    return { v: 1, receivedAt, completedAt, fsbMs: completedAt - receivedAt };
  } catch (_error) {
    return null;
  }
}

function projectJournalToolCall(event) {
  const metadata = event && event.metadata && typeof event.metadata === 'object' ? event.metadata : {};
  const request = projectJournalDescriptorObject(metadata.request);
  const requestParams = request.params && typeof request.params === 'object' && !Array.isArray(request.params)
    ? request.params
    : {};
  const result = projectJournalDescriptorObject(metadata.result);
  const row = sanitizeActionHistoryEntry({
    tool: typeof metadata.tool === 'string' ? metadata.tool.slice(0, 100) : '',
    timestamp: Date.parse(event && event.timestamp),
    iteration: null,
    params: requestParams,
    // A result kept as an artifact (or omitted) has no inline object, so the
    // journal's own success flag stands in for it.
    result: {
      success: typeof result.success === 'boolean' ? result.success : metadata.success !== false,
      error: result.error
    }
  });
  row.sequence = event && Number.isSafeInteger(event.sequence) ? event.sequence : null;
  row.route = typeof metadata.route === 'string' ? metadata.route.slice(0, 40) : null;
  row.logicalTab = typeof metadata.logicalTab === 'string' ? metadata.logicalTab.slice(0, 40) : null;
  const timing = validProjectionTiming(metadata.timing);
  if (timing) {
    row.timing = timing;
    row.durationMs = timing.fsbMs;
  }
  return row;
}

// Running per-call statistics, shared by the journal and legacy MCP paths so
// both report the same measures. Caller gap = receivedAt(n) - completedAt(n-1)
// and call interval = receivedAt(n) - receivedAt(n-1), both over consecutive
// timed calls in sequence order. An untimed call breaks the chain; a negative
// gap counts as overlapped and a negative interval is left out.
function createMcpCallStats() {
  return {
    calls: 0,
    callsWithTiming: 0,
    fsbValues: [],
    gapValues: [],
    intervalValues: [],
    overlapped: 0,
    firstReceivedAt: null,
    lastCompletedAt: null,
    previousTiming: null,
    pagesRead: 0,
    truncated: false
  };
}

function addMcpCallToStats(stats, timing) {
  stats.calls += 1;
  if (timing) {
    stats.callsWithTiming += 1;
    stats.fsbValues.push(timing.fsbMs);
    if (stats.firstReceivedAt === null || timing.receivedAt < stats.firstReceivedAt) {
      stats.firstReceivedAt = timing.receivedAt;
    }
    if (stats.lastCompletedAt === null || timing.completedAt > stats.lastCompletedAt) {
      stats.lastCompletedAt = timing.completedAt;
    }
    const previous = stats.previousTiming;
    if (previous) {
      const gap = timing.receivedAt - previous.completedAt;
      if (gap >= 0) stats.gapValues.push(gap);
      else stats.overlapped += 1;
      const interval = timing.receivedAt - previous.receivedAt;
      if (interval >= 0) stats.intervalValues.push(interval);
    }
  }
  stats.previousTiming = timing || null;
}

// Linear interpolation between order statistics, the same rule as the bench
// report's quantile (scripts/bench/lib/stats.mjs).
function measurementQuantile(sorted, q) {
  if (!sorted.length) return null;
  const h = (sorted.length - 1) * q;
  const lo = Math.floor(h);
  return sorted[lo] + (h - lo) * (sorted[Math.ceil(h)] - sorted[lo]);
}

// Total, median and p90 over the finite values; all null (count 0) when there
// are none, so "no data" never reads as a measured zero.
function summarizeMeasurementValues(values) {
  const finite = (Array.isArray(values) ? values : [])
    .filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (!finite.length) return { total: null, median: null, p90: null, count: 0 };
  const sorted = finite.slice().sort((a, b) => a - b);
  let total = 0;
  for (const value of sorted) total += value;
  return {
    total,
    median: measurementQuantile(sorted, 0.5),
    p90: measurementQuantile(sorted, 0.9),
    count: sorted.length
  };
}

function readMcpEndReason(session) {
  const details = session && session.outcomeDetails;
  const reason = details && typeof details === 'object' ? details.reason : null;
  return typeof reason === 'string' && reason ? reason.slice(0, 64) : null;
}

// The MCP measurement block (v1). It is attached after the generic sanitizer,
// so it is never passed through the key filter. activeSpanMs spans the timed
// calls only, never the session end minus its start, so an idle-timeout tail
// is never counted (D-06). Queue wait and the host's own model time, tokens
// and cost are not visible to FSB and are labelled, never 0 (D-03, D-12).
function buildMcpMeasurementFromStats(stats, sessionMeta, source) {
  const fsb = summarizeMeasurementValues(stats.fsbValues);
  const gaps = summarizeMeasurementValues(stats.gapValues);
  const intervals = summarizeMeasurementValues(stats.intervalValues);
  const endReason = readMcpEndReason(sessionMeta);
  const hasSpan = Number.isSafeInteger(stats.firstReceivedAt) && Number.isSafeInteger(stats.lastCompletedAt) &&
    stats.lastCompletedAt >= stats.firstReceivedAt;
  return {
    v: 1,
    kind: 'mcp',
    source: source === 'journal' ? 'journal' : 'legacy',
    calls: stats.calls,
    callsWithTiming: stats.callsWithTiming,
    fsbMs: { total: fsb.total, median: fsb.median, p90: fsb.p90 },
    callerGapMs: {
      total: gaps.total,
      median: gaps.median,
      p90: gaps.p90,
      count: gaps.count,
      overlapped: stats.overlapped,
      label: 'upper bound on host thinking time'
    },
    callIntervalMs: { median: intervals.median, p90: intervals.p90, count: intervals.count },
    activeSpanMs: hasSpan ? stats.lastCompletedAt - stats.firstReceivedAt : null,
    endReason,
    idleTimeout: endReason === 'idle_timeout',
    idleTailExcluded: true,
    queueWaitMs: null,
    queueWaitStatus: 'not_measured',
    host: {
      modelMs: null,
      inputTokens: null,
      outputTokens: null,
      costUsd: null,
      status: 'unavailable',
      reason: 'host does not report to FSB'
    },
    truncated: stats.truncated === true,
    pagesRead: stats.pagesRead
  };
}

// Pages journal.getSessionDetail 500 events at a time, for at most
// JOURNAL_DETAIL_MAX_PAGES pages. Statistics cover every call read; only the
// last JOURNAL_DETAIL_ROW_LIMIT calls are projected into rows. Reading stops
// early, with truncated true, when the bound is hit or the cursor stalls.
async function collectJournalToolCalls(journal, sessionId) {
  const stats = createMcpCallStats();
  const recent = [];
  let session = null;
  let afterSequence = -1;
  let more = true;
  while (more && stats.pagesRead < JOURNAL_DETAIL_MAX_PAGES) {
    const detail = await journal.getSessionDetail({ sessionId, afterSequence, limit: JOURNAL_DETAIL_PAGE_LIMIT });
    if (!detail || typeof detail !== 'object') break;
    stats.pagesRead += 1;
    if (!session && detail.session && typeof detail.session === 'object') session = detail.session;
    const events = Array.isArray(detail.events) ? detail.events : [];
    for (const event of events) {
      if (!event || typeof event !== 'object' || event.kind !== 'tool.call') continue;
      const metadata = event.metadata && typeof event.metadata === 'object' ? event.metadata : {};
      addMcpCallToStats(stats, validProjectionTiming(metadata.timing));
      recent.push(event);
      if (recent.length > JOURNAL_DETAIL_ROW_LIMIT) recent.shift();
    }
    more = detail.hasMore === true;
    if (more) {
      const next = detail.nextSequence;
      if (!Number.isSafeInteger(next) || next <= afterSequence) break;
      afterSequence = next;
    }
  }
  if (!session) throw new Error('Journal session detail missing');
  stats.truncated = more;
  delete stats.previousTiming;
  return { session, rows: recent.map(projectJournalToolCall), stats };
}

function projectJournalSessionForMcp(collected) {
  const sanitized = sanitizeSessionMetadata(collected.session) || {};
  sanitized.logs = [];
  sanitized.actionHistory = collected.rows;
  sanitized.callsTotal = collected.stats.calls;
  sanitized.actionHistoryTruncated = collected.stats.calls > collected.rows.length;
  sanitized.measurement = buildMcpMeasurementFromStats(collected.stats, collected.session, 'journal');
  return sanitized;
}

// Legacy (history-store) MCP sessions: the same statistics over the timing
// stored on their actionHistory rows. No paging applies.
function buildMcpMeasurementFromLegacy(session) {
  const stats = createMcpCallStats();
  const actions = Array.isArray(session && session.actionHistory) ? session.actionHistory : [];
  for (const action of actions) {
    addMcpCallToStats(stats, validProjectionTiming(action && action.timing));
  }
  delete stats.previousTiming;
  return buildMcpMeasurementFromStats(stats, session, 'legacy');
}

function measurementNumberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function measurementCountOrNull(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function measurementPositiveOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function measurementSourceLabel(value, allowed) {
  return allowed.indexOf(value) !== -1 ? value : 'unavailable';
}

function measurementModelName(value) {
  return typeof value === 'string' && value ? value.slice(0, 128) : null;
}

// Basis of the legacy totalCost (BASIS LABELS, W1/I-B). The legacy total is
// always a price-table sum, so it is never 'provider'. With a measurement
// summary it is 'unavailable' when the measured cost is unavailable or any
// stored row had no price row, because the legacy total then holds the
// unknown-model display fallback. LM Studio rows are priced by a local $0
// rule that the legacy total never applied, so a positive legacy total next
// to them is that same fallback and is 'unavailable' too. Otherwise
// 'estimate', even at 0. Without a summary (pre-Phase-66 sessions) it is
// 'estimate' only for a positive total. automation-logger.js applies the same
// rule at save time.
function legacyCostBasisFor(session) {
  const source = session && typeof session === 'object' ? session : {};
  const summary = source.measurementSummary;
  const positiveTotal = measurementPositiveOrNull(source.totalCost) !== null;
  if (summary && typeof summary === 'object' && !Array.isArray(summary)) {
    const rows = Array.isArray(source.iterationTiming) ? source.iterationTiming : [];
    const isRow = (row) => !!row && typeof row === 'object';
    const unpriced = rows.some((row) => isRow(row) && row.pricingKey === null);
    const localFallback = positiveTotal && rows.some((row) => isRow(row) && row.pricingKey === 'lmstudio-local');
    return (summary.costSource === 'unavailable' || unpriced || localFallback) ? 'unavailable' : 'estimate';
  }
  return positiveTotal ? 'estimate' : 'unavailable';
}

// The label stored at save time wins when it is valid (I-2): index entries
// never carry the summary, so list_sessions could not recompute the rule, and
// both routes must agree. Anything else is recomputed.
function resolveLegacyCostBasis(session) {
  const stored = session && typeof session === 'object' ? session.totalCostBasis : null;
  if (stored === 'estimate' || stored === 'unavailable') return stored;
  return legacyCostBasisFor(session);
}

// Legacy token totals sum provider-reported usage.
function legacyUsageBasisFor(session) {
  const source = session && typeof session === 'object' ? session : {};
  return measurementPositiveOrNull(source.totalInputTokens) !== null ||
    measurementPositiveOrNull(source.totalOutputTokens) !== null ? 'provider' : 'unavailable';
}

// Adds totalCostBasis beside an existing totalCost key; changes no value.
function withLegacyCostBasis(target, source) {
  if (target && typeof target === 'object' && Object.prototype.hasOwnProperty.call(target, 'totalCost')) {
    target.totalCostBasis = resolveLegacyCostBasis(source);
  }
  return target;
}

function projectAutopilotIterationRow(row) {
  const usage = row.usage && typeof row.usage === 'object' ? row.usage : {};
  return {
    iteration: measurementCountOrNull(row.iteration),
    startedAt: measurementNumberOrNull(row.startedAt),
    modelMs: measurementNumberOrNull(row.modelMs),
    modelRetried: row.modelRetried === true,
    toolMs: measurementNumberOrNull(row.toolMs),
    toolCount: measurementCountOrNull(row.toolCount),
    inputTokens: measurementNumberOrNull(usage.input),
    outputTokens: measurementNumberOrNull(usage.output),
    reasoningTokens: measurementNumberOrNull(usage.reasoning),
    cachedInputTokens: measurementNumberOrNull(usage.cachedInput),
    usageSource: measurementSourceLabel(row.usageSource, ['provider', 'unavailable']),
    costUsd: measurementNumberOrNull(row.costUsd),
    costSource: measurementSourceLabel(row.costSource, ['provider', 'estimate', 'unavailable']),
    servedModel: measurementModelName(row.servedModel),
    estimateDeltaPct: typeof row.estimateDeltaPct === 'number' && Number.isFinite(row.estimateDeltaPct)
      ? row.estimateDeltaPct
      : null
  };
}

// Phase 68 (AUTO-04, D-23): the fast-mode measurement block, projected key by
// key from the stored record. A string leaves only as a code word or a
// bounded model id, so no label, URL or page text can; missing numbers are
// null, never 0, and usage and cost keep their source labels. Jev cost stays
// in this block, outside costUsd and the provider measurement, and is never
// priced here. automation-logger.js cloneJevMeasurementForPersistence keeps
// the same keys; tests/jev-fast-measurement.test.js holds both to the 68-04
// producers.
function jevMeasurementCode(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : null;
}

function jevMeasurementString(value, maxLength) {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength ? value : null;
}

function projectJevAttempt(attempt) {
  const usage = attempt.usage && typeof attempt.usage === 'object' ? attempt.usage : {};
  const cost = attempt.cost && typeof attempt.cost === 'object' ? attempt.cost : {};
  return {
    iteration: measurementCountOrNull(attempt.iteration),
    command: measurementCountOrNull(attempt.command),
    decisionSource: attempt.decisionSource === 'jev' ? 'jev' : null,
    jevCalled: attempt.jevCalled === true,
    servedModel: jevMeasurementString(attempt.servedModel, 128),
    instrumentVersion: jevMeasurementString(attempt.instrumentVersion, 64),
    calibrationStatus: jevMeasurementCode(attempt.calibrationStatus),
    latencyMs: measurementNumberOrNull(attempt.latencyMs),
    usage: {
      inputTokens: measurementCountOrNull(usage.inputTokens),
      source: measurementSourceLabel(usage.source, ['provider', 'unavailable'])
    },
    cost: {
      usd: measurementNumberOrNull(cost.usd),
      source: measurementSourceLabel(cost.source, ['provider', 'estimate', 'unavailable'])
    },
    fallback: jevMeasurementCode(attempt.fallback),
    outcome: jevMeasurementCode(attempt.outcome),
    escalationReason: jevMeasurementCode(attempt.escalationReason),
    op: jevMeasurementCode(attempt.op),
    stepOutcome: jevMeasurementCode(attempt.stepOutcome)
  };
}

function projectJevCommand(command) {
  const usd = command.usd && typeof command.usd === 'object' ? command.usd : {};
  const escalations = {};
  if (command.escalations && typeof command.escalations === 'object' && !Array.isArray(command.escalations)) {
    for (const reason of Object.keys(command.escalations).slice(0, 100)) {
      const count = measurementCountOrNull(command.escalations[reason]);
      if (jevMeasurementCode(reason) !== null && count !== null) escalations[reason] = count;
    }
  }
  return {
    command: measurementCountOrNull(command.command),
    fastSteps: measurementCountOrNull(command.fastSteps),
    jevCalls: measurementCountOrNull(command.jevCalls),
    jevMs: measurementNumberOrNull(command.jevMs),
    usd: { provider: measurementNumberOrNull(usd.provider), estimate: measurementNumberOrNull(usd.estimate) },
    escalations
  };
}

function projectJevMeasurement(block) {
  const isRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
  const attempts = Array.isArray(block && block.attempts) ? block.attempts.filter(isRecord).slice(-100) : [];
  const commands = Array.isArray(block && block.commands) ? block.commands.filter(isRecord).slice(-100) : [];
  return {
    v: 1,
    attempts: attempts.map(projectJevAttempt),
    commands: commands.map(projectJevCommand)
  };
}

// The autopilot measurement block (v1), built from the flat stored fields
// (D-05, D-10). Stored usage.input/output/reasoning/cachedInput become the
// *Tokens names only here, after the key filter. Model and tool median and
// p90 cover the stored per-iteration rows (the last 100). A session saved
// before Phase 66 reports recorded: false with every measured value null.
function buildAutopilotMeasurement(session) {
  const source = session && typeof session === 'object' ? session : {};
  const rawSummary = source.measurementSummary;
  const summary = rawSummary && typeof rawSummary === 'object' && !Array.isArray(rawSummary) && rawSummary.v === 1
    ? rawSummary
    : null;
  const rows = summary && Array.isArray(source.iterationTiming)
    ? source.iterationTiming.filter((row) => !!row && typeof row === 'object' && !Array.isArray(row)).slice(-100)
    : [];
  const usage = summary && summary.usage && typeof summary.usage === 'object' ? summary.usage : {};
  const model = summarizeMeasurementValues(rows.map((row) => measurementNumberOrNull(row.modelMs)));
  const tool = summarizeMeasurementValues(rows.map((row) => measurementNumberOrNull(row.toolMs)));
  return {
    v: 1,
    kind: 'autopilot',
    recorded: !!summary,
    iterations: summary ? measurementCountOrNull(summary.iterations) : null,
    modelMs: {
      total: summary ? measurementNumberOrNull(summary.modelMsTotal) : null,
      median: model.median,
      p90: model.p90
    },
    toolMs: {
      total: summary ? measurementNumberOrNull(summary.toolMsTotal) : null,
      median: tool.median,
      p90: tool.p90,
      calls: summary ? measurementCountOrNull(summary.toolCount) : null
    },
    inputTokens: measurementNumberOrNull(usage.input),
    outputTokens: measurementNumberOrNull(usage.output),
    reasoningTokens: measurementNumberOrNull(usage.reasoning),
    cachedInputTokens: measurementNumberOrNull(usage.cachedInput),
    usageSource: summary ? measurementSourceLabel(summary.usageSource, ['provider', 'mixed', 'unavailable']) : 'unavailable',
    costUsd: summary ? measurementNumberOrNull(summary.costUsd) : null,
    costSource: summary ? measurementSourceLabel(summary.costSource, ['provider', 'estimate', 'mixed', 'unavailable']) : 'unavailable',
    costIterations: summary ? measurementCountOrNull(summary.costIterations) : null,
    requestedModel: summary ? measurementModelName(summary.requestedModel) : null,
    servedModels: summary && Array.isArray(summary.servedModels)
      ? summary.servedModels.map(measurementModelName).filter(Boolean).slice(0, 10)
      : [],
    perIteration: rows.map(projectAutopilotIterationRow),
    legacyTotals: {
      costUsd: measurementPositiveOrNull(source.totalCost),
      costBasis: resolveLegacyCostBasis(source),
      inputTokens: measurementPositiveOrNull(source.totalInputTokens),
      outputTokens: measurementPositiveOrNull(source.totalOutputTokens),
      usageBasis: legacyUsageBasisFor(source),
      label: 'legacy price-table total; not provider-reported'
    }
  };
}

function sanitizeMemoryEntry(memory) {
  return {
    id: memory?.id || null,
    type: memory?.type || null,
    text: String(memory?.text || '').slice(0, 500),
    metadata: sanitizeValue(memory?.metadata || {}, { maxString: 500, maxArray: 25, maxDepth: 3 })
  };
}

function getMemoryListStorageUsageBytes(memories) {
  try {
    return new Blob([JSON.stringify(memories || [])]).size;
  } catch (_) {
    try {
      return JSON.stringify(memories || []).length;
    } catch (__) {
      return 0;
    }
  }
}

function getActiveSessionsMap() {
  return (typeof activeSessions !== 'undefined' && activeSessions instanceof Map) ? activeSessions : new Map();
}

function isLegacyOrMissingMcpAgent(agentId) {
  return typeof agentId !== 'string' || agentId.length === 0 || agentId.startsWith('legacy:');
}

function getAgentScopedAutomationSessions(agentId) {
  const sessions = getActiveSessionsMap();
  if (isLegacyOrMissingMcpAgent(agentId)) return sessions;
  return new Map(Array.from(sessions.entries()).filter((entry) => {
    const session = entry[1];
    return session && session.agentId === agentId;
  }));
}

function validateRegisteredMcpAgent(agentId) {
  if (isLegacyOrMissingMcpAgent(agentId)) return null;
  const reg = (typeof globalThis !== 'undefined')
    ? globalThis.fsbAgentRegistryInstance
    : null;
  if (!reg || typeof reg.hasAgent !== 'function') {
    return createMcpOwnershipError('AGENT_REGISTRY_UNAVAILABLE', {
      requestingAgentId: agentId
    });
  }
  if (!reg.hasAgent(agentId)) {
    return createMcpOwnershipError('AGENT_NOT_REGISTERED', {
      requestingAgentId: agentId
    });
  }
  return null;
}

function callCallbackHandler(handlerName, request, sender = {}, routeFamily = 'autopilot') {
  const handler = typeof globalThis !== 'undefined' ? globalThis[handlerName] : null;
  const directHandler = typeof handler === 'function'
    ? handler
    : (handlerName === 'handleStartAutomation' && typeof handleStartAutomation === 'function')
      ? handleStartAutomation
      : (handlerName === 'handleStopAutomation' && typeof handleStopAutomation === 'function')
        ? handleStopAutomation
        : null;

  if (typeof directHandler !== 'function') {
    return Promise.resolve(createMcpRouteError(request?.action || handlerName, routeFamily, MCP_ROUTE_RECOVERY_HINT, { error: `${handlerName} unavailable` }));
  }

  return new Promise((resolve) => {
    try {
      const result = directHandler(request, sender, (response) => resolve(response || {}));
      if (result && typeof result.catch === 'function') {
        result.catch((error) => resolve({ success: false, error: error.message || String(error) }));
      }
    } catch (error) {
      resolve({ success: false, error: error.message || String(error) });
    }
  });
}

// CR-01 (271-REVIEW.md): handleToolAliasRoute is the bridge between the two
// dispatchers for the 14 alias-routed tools. When invoked via a tool route
// alias, the outer tool route (dispatchMcpToolRoute) is responsible for
// recording. This handler propagates the `_mcpMetricsSuppressInner` flag
// passed in by dispatchMcpToolRoute into the inner dispatchMcpMessageRoute
// call so the inner finally skips its recordDispatch -- preventing the
// double-write that would otherwise inflate every alias-routed metric by 2x.
async function handleToolAliasRoute({ params, client, route, _mcpMetricsSuppressInner }) {
  return dispatchMcpMessageRoute({
    type: route.messageType,
    payload: params || {},
    client,
    _mcpMetricsSuppressInner
  });
}

async function handleTriggerToolMessageRoute({ type, payload = {}, route }) {
  const toolName = MCP_TRIGGER_MESSAGE_TO_TOOL_NAME[type] || null;
  if (!toolName) {
    return createMcpRouteError(type, 'trigger', MCP_ROUTE_RECOVERY_HINT, {
      errorCode: 'mcp_trigger_route_unknown',
      error: `Unknown trigger route message type ${type}`
    });
  }

  const dispatch = (typeof globalThis !== 'undefined') ? globalThis.fsbTriggerDispatchToolRequest : null;
  if (typeof dispatch !== 'function') {
    return createMcpRouteError(toolName, (route && route.routeFamily) || 'trigger', MCP_ROUTE_RECOVERY_HINT, {
      errorCode: 'trigger_dispatch_unavailable',
      error: 'fsbTriggerDispatchToolRequest unavailable'
    });
  }

  const requestPayload = payload || {};
  const normalizedPayload = {
    ...requestPayload,
    tabId: requestPayload.tabId ?? requestPayload.tab_id ?? requestPayload.target_tab_id
  };
  const gateResult = checkOwnershipGate({
    tool: toolName,
    params: normalizedPayload,
    payload: normalizedPayload
  });
  if (gateResult) return gateResult;

  const context = {
    agentId: normalizedPayload.agentId,
    ownershipToken: normalizedPayload.ownershipToken,
    tabId: normalizedPayload.tabId,
    source: 'mcp'
  };
  return dispatch(toolName, normalizedPayload, context);
}

async function handleStartVisualSessionRoute({ payload, client }) {
  const { agentId } = payload || {};
  // Phase 240 D-09: agentId is threaded into handleStartMcpVisualSession so
  // the same-agent resume / cross-agent reject branch in
  // McpVisualSessionManager.startSession can fire on production dispatch.
  const clientLabel = _mcp_normalizeVisualClientLabel(payload?.clientLabel || payload?.client);
  if (!clientLabel) {
    return createMcpRouteError('start_visual_session', 'visual-session', 'Retry with one of the approved MCP client labels.', {
      errorCode: 'invalid_client_label',
      error: 'Unapproved MCP client label',
      clientLabel: payload?.clientLabel || payload?.client || null,
      allowedClients: _mcp_getAllowedVisualClientLabels()
    });
  }

  const task = boundedString(payload?.task, 500);
  if (!task) {
    return createMcpInvalidParamsError('start_visual_session', 'start_visual_session requires task', { routeFamily: 'visual-session' });
  }

  // Phase 246 D-09: resolver replaces active-tab fetch for MCP agents.
  // Single mental model across read/visual/action surfaces. Legacy:* and
  // missing-agentId callers preserve the prior active-tab path so existing
  // contract tests continue to behave byte-for-byte.
  let tab;
  let resolvedFromRegistry = false;
  const isLegacyOrMissingAgent = (typeof agentId !== 'string' || !agentId || agentId.startsWith('legacy:'));
  if (isLegacyOrMissingAgent) {
    tab = await getActiveTabFromClient(client);
    if (!tab?.id) {
      return createMcpRouteError('start_visual_session', 'visual-session', 'Use navigate, open_tab, switch_tab, or list_tabs to move to a normal webpage first.', {
        errorCode: 'no_active_tab',
        error: 'No active tab available for visual session'
      });
    }
  } else {
    const resolved = await (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function'
      ? globalThis.resolveAgentTabOrError(agentId, payload || {}, client)
      : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
    if (resolved.success === false) {
      return createMcpRouteError('start_visual_session', 'visual-session', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: resolved.code,
        error: 'Tab resolution failed: ' + resolved.code,
        agentId: resolved.agentId,
        ...(resolved.tabIds ? { tabIds: resolved.tabIds } : {})
      });
    }
    resolvedFromRegistry = true;
    // Registry path returned tabId only; fetch tab metadata for
    // restricted-page detection.
    try {
      tab = await chrome.tabs.get(resolved.tabId);
    } catch (_e) {
      return createMcpRouteError('start_visual_session', 'visual-session', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: 'tab_unavailable',
        error: 'Resolved tabId ' + resolved.tabId + ' could not be loaded'
      });
    }
    if (!tab?.id) {
      return createMcpRouteError('start_visual_session', 'visual-session', 'Use navigate, open_tab, switch_tab, or list_tabs to move to a normal webpage first.', {
        errorCode: 'no_active_tab',
        error: 'No active tab available for visual session'
      });
    }
  }
  // Reference resolvedFromRegistry to silence unused-var hints. The flag
  // is informational and may be consumed by future diagnostics.
  void resolvedFromRegistry;

  if (isRestrictedMcpUrl(tab.url || '')) {
    return buildRestrictedMcpResponse({
      currentUrl: tab.url || '',
      pageType: getPageTypeDescriptionForMcp(tab.url || ''),
      tool: 'start_visual_session',
      error: 'Active tab is restricted'
    });
  }

  if (hasActiveAutomationSessionForTab(tab.id)) {
    return createMcpRouteError('start_visual_session', 'visual-session', 'Wait for the current FSB automation to finish or stop it before starting a client-owned visual session.', {
      errorCode: 'visual_surface_busy',
      error: 'FSB automation already owns the active visual surface on this tab',
      tabId: tab.id
    });
  }

  return callCallbackHandler(
    'handleStartMcpVisualSession',
    {
      action: 'startMcpVisualSession',
      tabId: tab.id,
      clientLabel,
      task,
      detail: boundedString(payload?.detail, 1000),
      agentId: typeof agentId === 'string' && agentId ? agentId : null
    },
    { tab: { id: tab.id } }
  );
}

async function handleEndVisualSessionRoute({ payload }) {
  const { agentId } = payload || {};
  // Phase 240 will validate agent_id; Phase 238 deliberately ignores it.
  void agentId;
  const sessionToken = boundedString(payload?.sessionToken || payload?.session_token, 200);
  if (!sessionToken) {
    return createMcpInvalidParamsError('end_visual_session', 'end_visual_session requires sessionToken', { routeFamily: 'visual-session' });
  }

  return callCallbackHandler(
    'handleEndMcpVisualSession',
    {
      action: 'endMcpVisualSession',
      sessionToken,
      reason: boundedString(payload?.reason, 100)
    },
    {}
  );
}

// Phase 238: agent identity routes. Resolve through the Phase 237 registry
// surface (globalThis.fsbAgentRegistryInstance). Phase 240 will validate
// ownership at every dispatch boundary; Phase 238 is structural setup only.

function sanitizeMcpClientInfo(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const sanitized = {};
  if (typeof value.name === 'string') sanitized.name = value.name.slice(0, 200);
  if (typeof value.version === 'string') sanitized.version = value.version.slice(0, 200);
  return Object.keys(sanitized).length > 0 ? sanitized : null;
}

function isPlainMcpEvidenceMap(value) {
  return !!value && typeof value === 'object'
    && !Array.isArray(value)
    && Object.prototype.toString.call(value) === '[object Object]';
}

function runMcpAgentProviderWrite(method, ...args) {
  try {
    const providers = globalThis.FsbMcpAgentProviders;
    if (!providers || typeof providers[method] !== 'function') return;
    const result = providers[method](...args);
    if (result && typeof result.catch === 'function') {
      result.catch(() => { /* best-effort evidence write */ });
    }
  } catch (_e) { /* best-effort evidence write */ }
}

const FSB_DELEGATION_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

function resolveDelegationRegistrationGate(explicitGate) {
  if (typeof explicitGate === 'function') return explicitGate;
  const controller = globalThis.fsbDelegationControllerInstance;
  if (controller && typeof controller.bindRegisteredAgent === 'function') {
    return controller.bindRegisteredAgent.bind(controller);
  }
  return null;
}

// Hands the side panel's originating tab to a freshly registered delegated agent,
// so it continues in the user's tab instead of opening a new one. Every refusal
// returns null, leaving the agent owning nothing -- i.e. today's open_tab flow.
const fsbDelegatedAgentIds = new Set();
const FSB_DELEGATED_AGENT_LIMIT = 64;

// The user watches a delegated run in the side panel, so the tab it is working in
// is brought to the front. Best-effort: a failure here never fails the tool call.
// Did this run start in the side panel? Only those may take focus: an API-provider
// autopilot run (a legacy:* surface agent) or a delegated CLI run. Ordinary MCP
// clients keep the Phase 246 D-05 background default.
//
// The registry is consulted rather than trusting in-memory state, because the service
// worker can be evicted between agent:register and the first tab action.
function isSidePanelOriginatedAgent(agentId) {
  if (typeof agentId !== 'string' || !agentId) return false;
  if (agentId.indexOf('legacy:') === 0) return true;
  if (fsbDelegatedAgentIds.has(agentId)) return true;
  const reg = globalThis.fsbAgentRegistryInstance;
  if (!reg || typeof reg.listDelegationMappings !== 'function') return false;
  try {
    return reg.listDelegationMappings().some((row) => row && row.agentId === agentId);
  } catch (_e) {
    return false;
  }
}

// The user watches a side-panel run live, so the tab it is working in is brought to
// the front. Best-effort: a failure here never fails the tool call.
// Foreground-audit note: this is the one foreground path outside the per-tool
// _forceForeground opt-in. It is scoped to side-panel-originated agents only (the
// user started this run and is watching it in the panel); ordinary MCP clients
// never reach chrome.tabs.update({ active: true }) here.
async function activateSidePanelAgentTab(agentId, tabId) {
  const fromSidePanel = isSidePanelOriginatedAgent(agentId);
  let outcome = 'skipped_not_side_panel';
  if (fromSidePanel && Number.isFinite(tabId)) {
    try {
      const updated = await chrome.tabs.update(tabId, { active: true });
      outcome = 'activated';
      if (updated && Number.isFinite(updated.windowId)
          && chrome.windows && typeof chrome.windows.update === 'function') {
        try { await chrome.windows.update(updated.windowId, { focused: true }); }
        catch (_e) { outcome = 'activated_window_focus_failed'; }
      }
    } catch (error) {
      outcome = 'update_failed:' + ((error && error.message) || String(error));
    }
  } else if (fromSidePanel) {
    outcome = 'skipped_bad_tab_id';
  }
  if (typeof automationLogger !== 'undefined') {
    automationLogger.info('Side panel tab activation', {
      phase: 'side-panel-activation',
      agentId: typeof agentId === 'string' ? agentId.slice(0, 12) : null,
      tabId: Number.isFinite(tabId) ? tabId : null,
      fromSidePanel: fromSidePanel,
      trackedInMemory: fsbDelegatedAgentIds.size,
      outcome: outcome
    });
  }
  return outcome === 'activated' || outcome === 'activated_window_focus_failed';
}

async function adoptDelegationSeedTab(delegationId, agentId) {
  const seed = globalThis.FsbDelegationTabSeed;
  const reg = globalThis.fsbAgentRegistryInstance;
  if (!seed || typeof seed.adopt !== 'function' || !reg) return null;
  try {
    return await seed.adopt({
      registry: reg,
      tabsApi: (typeof chrome !== 'undefined' && chrome.tabs) ? chrome.tabs : null,
      hasLiveSession: typeof globalThis.fsbTabHasLiveAutomationSession === 'function'
        ? globalThis.fsbTabHasLiveAutomationSession
        : null,
      delegationId,
      agentId
    });
  } catch (_e) {
    return null;
  }
}

async function rollbackDelegatedAgentRegistration(registry, agentId) {
  if (!registry || typeof registry.releaseAgent !== 'function' || typeof agentId !== 'string') {
    return false;
  }
  try {
    return (await registry.releaseAgent(agentId, 'delegation-registration-rejected')) === true;
  } catch (_e) {
    return false;
  }
}

async function handleAgentRegisterRoute({ payload, client, bindRegisteredAgent, authorizeDelegation } = {}) {
  const reg = globalThis.fsbAgentRegistryInstance;
  if (!reg || typeof reg.registerAgent !== 'function') {
    return { success: false, errorCode: 'agent_registry_unavailable', error: 'AgentRegistry not initialized' };
  }
  // D-12: ignore caller-supplied agentId; registry mints fresh via crypto.randomUUID().
  const minted = await reg.registerAgent();
  // Phase 241 D-03: cap-rejection branch -- the registry returns a typed
  // AGENT_CAP_REACHED envelope when the active count is at the cap. Surface
  // it upstream as { success:false, code, cap, active } so the MCP server's
  // AgentScope can throw a typed error instead of treating the response as a
  // successful mint.
  if (minted && minted.code === 'AGENT_CAP_REACHED') {
    return {
      success: false,
      code: 'AGENT_CAP_REACHED',
      cap: minted.cap,
      active: minted.active
    };
  }
  const agentId = minted && minted.agentId;
  const agentIdShort = (minted && minted.agentIdShort)
    || ((globalThis.FsbAgentRegistry && typeof globalThis.FsbAgentRegistry.formatAgentIdForDisplay === 'function')
      ? globalThis.FsbAgentRegistry.formatAgentIdForDisplay(agentId || '')
      : (typeof agentId === 'string' ? agentId.slice(0, 12) : ''));
  const hasDelegationSidecar = !!payload
    && Object.prototype.hasOwnProperty.call(payload, 'delegationId');
  let seededOwnershipTokens = {};
  if (hasDelegationSidecar) {
    const delegationId = payload.delegationId;
    const gate = resolveDelegationRegistrationGate(bindRegisteredAgent || authorizeDelegation);
    let binding = null;
    if (typeof delegationId === 'string' && FSB_DELEGATION_ID_PATTERN.test(delegationId) && gate) {
      try {
        binding = await gate({ delegationId, agentId });
      } catch (_e) {
        binding = null;
      }
    }
    if (!binding || binding.ok !== true) {
      const rolledBack = await rollbackDelegatedAgentRegistration(reg, agentId);
      return {
        success: false,
        errorCode: (binding && typeof binding.code === 'string')
          ? binding.code
          : 'delegation_binding_rejected',
        rolledBack
      };
    }
    fsbDelegatedAgentIds.add(agentId);
    console.log('[FSB MCP Dispatcher] delegated agent tracked ' + String(agentId).slice(0, 12));
    while (fsbDelegatedAgentIds.size > FSB_DELEGATED_AGENT_LIMIT) {
      fsbDelegatedAgentIds.delete(fsbDelegatedAgentIds.values().next().value);
    }
    const seeded = await adoptDelegationSeedTab(delegationId, agentId);
    console.log('[FSB MCP Dispatcher] seed adopt -> ' + (seeded ? ('tab ' + seeded.tabId) : 'refused'));
    if (seeded) seededOwnershipTokens[String(seeded.tabId)] = seeded.ownershipToken;
  }
  // Phase 241 D-08: capture per-bridge connection_id from the caller's payload
  // and stamp it on the agent record so a later bridge onclose can stage all
  // matching agents for grace-window release. The bridge mints the UUID at
  // onopen and threads it through every agent:register; the registry's
  // findAgentByConnectionId path keys off this stamp.
  const connectionId = (payload && typeof payload.connectionId === 'string' && payload.connectionId.length > 0)
    ? payload.connectionId
    : (client && typeof client.getConnectionId === 'function' ? client.getConnectionId() : null);
  if (connectionId && typeof reg.stampConnectionId === 'function') {
    try { reg.stampConnectionId(agentId, connectionId); } catch (_e) { /* best-effort */ }
  }
  const clientInfo = sanitizeMcpClientInfo(payload && payload.clientInfo);
  if (clientInfo) {
    if (typeof reg.stampClientInfo === 'function') {
      try { reg.stampClientInfo(agentId, clientInfo); } catch (_e) { /* best-effort */ }
    }
    runMcpAgentProviderWrite('recordConnected', agentId, clientInfo);
    const registerLabel = canonicalLabelFromClientInfo(clientInfo);
    if (registerLabel) {
      _agentClientLabelCache.set(agentId, registerLabel);
      _persistAgentClientLabel(agentId, registerLabel);
    }
  }
  if (isPlainMcpEvidenceMap(payload && payload.platforms)) {
    runMcpAgentProviderWrite('replaceInstalled', payload.platforms);
  }
  console.log('[FSB MCP Dispatcher] agent:register minted ' + agentIdShort);
  // Phase 240 Open Q1 resolution: agent:register response carries an empty
  // ownershipTokens map at register time. Subsequent bindTab-firing handlers
  // include `ownershipToken: <new>` in their per-call response; the MCP
  // server's AgentScope (Plan 03 owns server-side AgentScope wiring)
  // accumulates them per-tab.
  // Phase 241 D-08: reflect connectionId on the response so AgentScope can
  // capture it (server-side) -- additive field; older callers ignore it.
  return { success: true, agentId, agentIdShort, ownershipTokens: seededOwnershipTokens, connectionId: connectionId };
}

async function handleAgentReleaseRoute({ payload } = {}) {
  const reg = globalThis.fsbAgentRegistryInstance;
  if (!reg || typeof reg.releaseAgent !== 'function') {
    return { success: false, errorCode: 'agent_registry_unavailable', error: 'AgentRegistry not initialized' };
  }
  const agentId = payload && payload.agentId;
  if (!agentId) {
    return createMcpInvalidParamsError('agent:release', 'agent:release requires agentId', { routeFamily: 'agent' });
  }
  const reason = (payload && payload.reason) || 'mcp-explicit';
  const result = await reg.releaseAgent(agentId, reason);
  // The Phase 237 registry returns a plain boolean today; future evolution may
  // return { released, releasedTabIds }. Accept either shape defensively.
  const released = (result === true) || !!(result && result.released);
  return { success: true, released };
}

async function handleAgentStatusRoute({ payload } = {}) {
  const reg = globalThis.fsbAgentRegistryInstance;
  if (!reg || typeof reg.getAgentTabs !== 'function') {
    return { success: false, errorCode: 'agent_registry_unavailable', error: 'AgentRegistry not initialized' };
  }
  const agentId = payload && payload.agentId;
  if (!agentId) {
    return createMcpInvalidParamsError('agent:status', 'agent:status requires agentId', { routeFamily: 'agent' });
  }
  const tabIds = reg.getAgentTabs(agentId) || [];
  const fmt = (globalThis.FsbAgentRegistry && typeof globalThis.FsbAgentRegistry.formatAgentIdForDisplay === 'function')
    ? globalThis.FsbAgentRegistry.formatAgentIdForDisplay
    : (id) => String(id || '').slice(0, 12);
  return { success: true, agentId, agentIdShort: fmt(agentId), tabIds };
}

async function handleStartAutomationRoute({ payload, client }) {
  const { agentId } = payload || {};
  const validationError = validateRegisteredMcpAgent(agentId);
  if (validationError) return validationError;

  let tab = null;
  let resolved = null;
  if (isLegacyOrMissingMcpAgent(agentId)) {
    tab = await getActiveTabFromClient(client);
  } else {
    resolved = await (typeof globalThis !== 'undefined'
        && typeof globalThis.resolveAgentTabOrError === 'function'
      ? globalThis.resolveAgentTabOrError(agentId, payload || {}, client)
      : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
    if (resolved.success === false) return resolved;
    try {
      getChromeTabsApi();
      tab = await chrome.tabs.get(resolved.tabId);
    } catch (_error) {
      return createMcpRouteError('run_task', 'autopilot', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: 'tab_not_found',
        error: 'The agent-owned tab is no longer available'
      });
    }
  }
  if (!tab?.id) {
    return createMcpRouteError('run_task', 'autopilot', 'Use navigate, open_tab, switch_tab, or list_tabs to move to a normal webpage first.', {
      errorCode: 'no_active_tab',
      error: 'No active tab available for automation'
    });
  }
  // Autopilot clicks, types and takes screenshots on the tab.
  const sheetRefusal = vaultSheetRefusal(tab.id, 'run_task', false);
  if (sheetRefusal) return sheetRefusal;

  return callCallbackHandler(
    'handleStartAutomation',
    {
      action: 'startAutomation',
      task: payload.task,
      tabId: tab.id,
      source: 'mcp',
      ...(agentId ? { agentId } : {}),
      ...(payload && payload.ownershipToken ? { ownershipToken: payload.ownershipToken } : {})
    },
    { tab: { id: tab.id } }
  );
}

async function handleStopAutomationRoute({ payload, client }) {
  const { agentId } = payload || {};
  const validationError = validateRegisteredMcpAgent(agentId);
  if (validationError) return validationError;
  const sessions = getAgentScopedAutomationSessions(agentId);

  // Phase 225-01 (Task 2): MCP stop_task tool ships no sessionId in its
  // schema, so payload.sessionId is undefined and handleStopAutomation cannot
  // find anything in storage. Resolve to the in-flight session via the active
  // sessions map (same source get_task_status uses for currentSessionId).
  let sessionId = payload && payload.sessionId;
  if (sessionId && !sessions.has(sessionId)) {
    return createMcpOwnershipError('TAB_NOT_OWNED', {
      requestingAgentId: agentId || null,
      sessionId
    });
  }
  if (!sessionId) {
    const ids = Array.from(sessions.keys());
    if (ids.length > 0) {
      sessionId = ids[0];
      try {
        const redact = (typeof globalThis !== 'undefined' && typeof globalThis.redactForLog === 'function')
          ? globalThis.redactForLog
          : (v) => v;
        console.log('[FSB MCP] stop_task resolved in-flight session', redact({ sessionId }));
      } catch (_e) { /* logging never blocks dispatch */ }
    }
  }

  const session = sessions.get(sessionId) || null;
  const tab = session && Number.isFinite(session.tabId)
    ? { id: session.tabId }
    : await getActiveTabFromClient(client).catch(() => null);

  if (!sessionId) {
    return {
      success: false,
      errorCode: 'session_not_found',
      tool: 'stop_task',
      routeFamily: 'autopilot',
      error: 'No active automation session to stop',
      recoveryHint: 'Use get_task_status to confirm whether a session is running before calling stop_task.'
    };
  }

  return callCallbackHandler(
    'handleStopAutomation',
    {
      action: 'stopAutomation',
      sessionId
    },
    tab?.id ? { tab: { id: tab.id } } : {}
  );
}

async function handleGetStatusRoute({ payload } = {}) {
  const { agentId } = payload || {};
  const validationError = validateRegisteredMcpAgent(agentId);
  if (validationError) return validationError;
  const sessions = getAgentScopedAutomationSessions(agentId);
  const sessionIds = Array.from(sessions.keys());
  const firstSession = sessionIds.length > 0 ? sessions.get(sessionIds[0]) : null;
  return {
    status: 'ready',
    activeSessions: sessions.size,
    sessionIds,
    currentSessionId: sessionIds[0] || null,
    currentTask: firstSession?.task || null,
    currentStartTime: firstSession?.startTime || null,
    currentIterationCount: firstSession?.iterationCount || 0,
    currentMaxIterations: firstSession?.maxIterations || 100,
    currentActionCount: firstSession?.actionHistory?.length || 0
  };
}

async function handleGetPageSnapshotRoute({ payload, client }) {
  const { agentId } = payload || {};
  // Phase 246 D-02: get_page_snapshot routes via the agent-scoped resolver.
  // Legacy:* agents fall through to active-tab semantics via the resolver's
  // first-line branch. Single-tab MCP agents auto-resolve; multi-tab agents
  // must pass tab_id to disambiguate (resolver returns AMBIGUOUS_TAB).
  const resolved = await (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function'
    ? globalThis.resolveAgentTabOrError(agentId, payload || {}, client)
    : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
  if (resolved.success === false) {
    return createMcpRouteError('get_page_snapshot', 'read-only', MCP_ROUTE_RECOVERY_HINT, {
      errorCode: resolved.code,
      error: 'Tab resolution failed: ' + resolved.code,
      agentId: resolved.agentId,
      ...(resolved.tabIds ? { tabIds: resolved.tabIds } : {})
    });
  }

  // The resolver returns tabId only; restricted-page detection still needs
  // the URL, so fetch the tab metadata via chrome.tabs.get.
  let tab;
  try {
    tab = await chrome.tabs.get(resolved.tabId);
  } catch (_e) {
    return createMcpRouteError('get_page_snapshot', 'read-only', MCP_ROUTE_RECOVERY_HINT, {
      errorCode: 'tab_unavailable',
      error: 'Resolved tabId ' + resolved.tabId + ' could not be loaded'
    });
  }

  if (isRestrictedMcpUrl(tab.url || '')) {
    return buildRestrictedMcpResponse({
      currentUrl: tab.url || '',
      pageType: getPageTypeDescriptionForMcp(tab.url || ''),
      tool: 'get_page_snapshot',
      error: 'Active tab is restricted'
    });
  }

  const charBudget = boundedPositiveInt(payload?.charBudget, 12000, 32000);
  const maxElements = boundedPositiveInt(payload?.maxElements, 80, 250);

  const sendToContentScript = (typeof client?._sendToContentScript === 'function')
    ? (tabId, message) => client._sendToContentScript(tabId, message)
    : (tabId, message) => new Promise((resolve, reject) => {
        try {
          getChromeTabsApi();
          chrome.tabs.sendMessage(tabId, message, { frameId: 0 }, (response) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
              return;
            }
            resolve(response || {});
          });
        } catch (error) {
          reject(error);
        }
      });

  try {
    const response = await sendToContentScript(resolved.tabId, {
      action: 'getMarkdownSnapshot',
      options: { charBudget, maxElements }
    });
    if (response && response.success && response.markdownSnapshot) {
      return {
        success: true,
        tool: 'get_page_snapshot',
        snapshot: response.markdownSnapshot,
        elementCount: response.elementCount || 0,
        url: tab.url || '',
        tabId: resolved.tabId
      };
    }
    return createMcpRouteError('get_page_snapshot', 'read-only', MCP_ROUTE_RECOVERY_HINT, {
      error: (response && response.error) || 'Snapshot unavailable'
    });
  } catch (error) {
    return createMcpRouteError('get_page_snapshot', 'read-only', MCP_ROUTE_RECOVERY_HINT, {
      error: error.message || String(error)
    });
  }
}

async function handleGetSiteGuidesRoute({ payload }) {
  const task = payload.task || payload.query || '';
  const url = payload.url || payload.domain || '';
  let guide = null;

  if (task && typeof getGuideForTask === 'function') {
    guide = getGuideForTask(task, url);
  } else if (url && typeof getGuideForUrl === 'function') {
    guide = getGuideForUrl(url);
  }

  return { success: true, guide: guide || null };
}

async function handleGetDiagnosticsMessageRoute() {
  const helper = (typeof globalThis !== 'undefined' && typeof globalThis.collectMcpDiagnosticsSnapshot === 'function')
    ? globalThis.collectMcpDiagnosticsSnapshot
    : (typeof collectMcpDiagnosticsSnapshot === 'function' ? collectMcpDiagnosticsSnapshot : null);

  if (typeof helper !== 'function') {
    return createMcpRouteError('mcp:get-diagnostics', 'diagnostics', MCP_ROUTE_RECOVERY_HINT, {
      error: 'Background diagnostics helper unavailable'
    });
  }

  return helper();
}

async function handleListSessionsMessageRoute({ payload }) {
  if (typeof automationLogger === 'undefined' || typeof automationLogger?.listSessions !== 'function') {
    return createMcpRouteError('list_sessions', 'observability', MCP_ROUTE_RECOVERY_HINT, { error: 'Automation logger sessions unavailable' });
  }

  const limit = boundedPositiveInt(payload.limit, 50, 50);
  const sessions = await automationLogger.listSessions();
  return {
    success: true,
    // Phase 66 (I-2): an entry's totalCost gains the same basis label that
    // get_session_detail returns for that session.
    sessions: (Array.isArray(sessions) ? sessions : []).slice(0, limit).map(sanitizeSessionMetadata).filter(Boolean)
      .map((entry) => withLegacyCostBasis(entry, entry))
  };
}

function buildInFlightSessionSnapshot(sessionId, session) {
  if (!session || typeof session !== 'object') return null;
  const lastAction = Array.isArray(session.actionHistory) && session.actionHistory.length > 0
    ? session.actionHistory[session.actionHistory.length - 1]
    : null;
  return {
    sessionId,
    final: false,
    status: session.status || 'in-flight',
    startedAt: session.startTime || null,
    iterationCount: session.iterationCount || 0,
    maxIterations: session.maxIterations || null,
    actionCount: Array.isArray(session.actionHistory) ? session.actionHistory.length : 0,
    currentAction: lastAction ? sanitizeActionHistoryEntry(lastAction) : null,
    taskDescription: typeof session.task === 'string' ? boundedString(session.task, 500) : null,
    tabId: typeof session.tabId === 'number' ? session.tabId : null,
    lastUrl: typeof session.lastUrl === 'string' ? session.lastUrl : null,
    note: 'In-flight session: no terminal outcome yet. Re-query after completion (or via list_sessions) for full history.'
  };
}

async function handleGetSessionMessageRoute({ payload }) {
  if (!payload.sessionId) {
    return createMcpInvalidParamsError('get_session_detail', 'get_session_detail requires sessionId', { routeFamily: 'observability' });
  }

  // Phase 66 (MEAS-02, D-07): journal-backed MCP sessions resolve first, then
  // the history store, then in-flight sessions. The branch is skipped when
  // the journal module is not loaded, and a failing lookup falls through.
  const journal = (typeof globalThis !== 'undefined') ? globalThis.FsbMcpLatticeJournal : null;
  if (journal && typeof journal.hasSession === 'function' && typeof journal.getSessionDetail === 'function') {
    let isJournal = false;
    try {
      isJournal = (await journal.hasSession(payload.sessionId)) === true;
    } catch (_error) {
      isJournal = false;
    }
    if (isJournal) {
      if (payload.format === 'text') {
        if (typeof journal.exportHumanReadable !== 'function') {
          return createMcpRouteError('get_session_detail', 'observability', MCP_ROUTE_RECOVERY_HINT, {
            error: 'Human-readable session exporter unavailable'
          });
        }
        try {
          return { success: true, format: 'text', text: await journal.exportHumanReadable(payload.sessionId) };
        } catch (_error) {
          return createMcpRouteError('get_session_detail', 'observability', MCP_ROUTE_RECOVERY_HINT, {
            error: 'Journal session detail unavailable'
          });
        }
      }
      try {
        return {
          success: true,
          session: projectJournalSessionForMcp(await collectJournalToolCalls(journal, payload.sessionId))
        };
      } catch (_error) {
        return createMcpRouteError('get_session_detail', 'observability', MCP_ROUTE_RECOVERY_HINT, {
          error: 'Journal session detail unavailable'
        });
      }
    }
  }

  if (typeof automationLogger === 'undefined' || typeof automationLogger?.loadSession !== 'function') {
    return createMcpRouteError('get_session_detail', 'observability', MCP_ROUTE_RECOVERY_HINT, { error: 'Automation logger session loader unavailable' });
  }

  const session = await automationLogger.loadSession(payload.sessionId);
  if (session) {
    if (payload.format === 'text') {
      if (typeof automationLogger.exportHumanReadable !== 'function') {
        return createMcpRouteError('get_session_detail', 'observability', MCP_ROUTE_RECOVERY_HINT, {
          error: 'Human-readable session exporter unavailable'
        });
      }
      return { success: true, format: 'text', text: await automationLogger.exportHumanReadable(payload.sessionId) };
    }
    return {
      success: true,
      session: sanitizeSessionDetail(session)
    };
  }

  // Phase 225-01 (Task 2): historical lookup missed -- fall back to in-flight
  // sessions. Active sessions live in the activeSessions map (same source
  // currentSessionId is derived from in handleGetStatusRoute) and are NOT yet
  // in the history store. Without this fallback, get_session_detail returns
  // "Session not found" while the session is actively running.
  const activeSessions = getActiveSessionsMap();
  const liveSession = activeSessions.get(payload.sessionId);
  if (liveSession) {
    try {
      const redact = (typeof globalThis !== 'undefined' && typeof globalThis.redactForLog === 'function')
        ? globalThis.redactForLog
        : (v) => v;
      console.log('[FSB MCP] get_session_detail resolved in-flight session', redact({ sessionId: payload.sessionId, status: liveSession.status }));
    } catch (_e) { /* logging never blocks dispatch */ }
    return {
      success: true,
      session: buildInFlightSessionSnapshot(payload.sessionId, liveSession),
      inFlight: true
    };
  }

  return {
    success: false,
    errorCode: 'session_not_found',
    tool: 'get_session_detail',
    routeFamily: 'observability',
    error: `Session ${payload.sessionId} not found in active or historical sessions`,
    recoveryHint: 'Use list_sessions to see historical sessions, or get_task_status to check for an active session.'
  };
}

async function handleGetSessionReplayMessageRoute({ payload }) {
  if (!payload.sessionId) {
    return createMcpInvalidParamsError('get_session_replay', 'get_session_replay requires sessionId', {
      routeFamily: 'observability'
    });
  }
  if (typeof globalThis === 'undefined' || !globalThis.FsbLatticeReplay ||
      typeof globalThis.FsbLatticeReplay.prepareReplay !== 'function') {
    return createMcpRouteError('get_session_replay', 'observability', MCP_ROUTE_RECOVERY_HINT, {
      error: 'Verified replay support unavailable'
    });
  }
  try {
    const prepared = await globalThis.FsbLatticeReplay.prepareReplay(payload.sessionId);
    if (!prepared || prepared.verified !== true) throw new Error('Replay integrity verification failed');
    const preview = typeof fsbReplayPublicPreparation === 'function'
      ? fsbReplayPublicPreparation(prepared)
      : {
          success: true,
          verified: true,
          sessionId: prepared.sessionId,
          manifestHash: prepared.replay?.manifestHash || null,
          startUrl: prepared.startUrl,
          tabs: prepared.tabs || [],
          counts: prepared.counts,
          steps: prepared.steps || []
        };
    // Keep step objects structural; omit receipt/signature material entirely.
    return {
      success: true,
      replay: sanitizeValue(preview, { maxString: 10000, maxArray: 100, maxDepth: 10 })
    };
  } catch (error) {
    return createMcpRouteError('get_session_replay', 'observability', MCP_ROUTE_RECOVERY_HINT, {
      error: error?.message || String(error)
    });
  }
}

async function handleReplaySessionRequestMessageRoute({ payload }) {
  if (!payload.sessionId) {
    return createMcpInvalidParamsError('replay_session', 'replay_session requires sessionId', {
      routeFamily: 'replay'
    });
  }
  if (typeof requestMcpSessionReplay !== 'function') {
    return createMcpRouteError('replay_session', 'replay', MCP_ROUTE_RECOVERY_HINT, {
      error: 'Consent-gated replay support unavailable'
    });
  }
  try {
    return await requestMcpSessionReplay(payload.sessionId);
  } catch (error) {
    return createMcpRouteError('replay_session', 'replay', MCP_ROUTE_RECOVERY_HINT, {
      error: error?.message || String(error)
    });
  }
}

async function handleGetLogsMessageRoute({ payload }) {
  if (typeof automationLogger === 'undefined') {
    return createMcpRouteError('get_logs', 'observability', MCP_ROUTE_RECOVERY_HINT, { error: 'Automation logger unavailable' });
  }

  const requestedLimit = payload.count || payload.limit || 50;
  const logs = payload.sessionId && typeof automationLogger.getSessionLogs === 'function'
    ? automationLogger.getSessionLogs(payload.sessionId)
    : typeof automationLogger.getRecentLogs === 'function'
      ? automationLogger.getRecentLogs(boundedPositiveInt(requestedLimit, 50, 200))
      : [];
  const sanitizedLogs = filterAndCapLogs(logs, requestedLimit);
  return {
    success: true,
    logs: sanitizedLogs,
    count: sanitizedLogs.length
  };
}

// ---- Phase 66.1 settings routes (SET-01, SET-02) ---------------------------
// mcp:get-settings reads every setting or one key; mcp:set-setting writes one
// key (or the modelProvider+modelName pair) to chrome.storage.local. The
// schema (globalThis.FsbSettingsSchema, extension/config/config.js) owns every
// rule, mask and sentence. These routes read storage, gather the outside
// facts the schema needs, write the planned patch and log the outcome. Both
// handlers return typed SETTING_* failures and never throw. A submitted value
// never goes into an error, a log line or a console call.

// Serializes every settings write (read, plan, write) so concurrent writes
// each report the right previous value and never interleave the provider
// pair (Pitfall 9). Same shape as _withLabelStorageLock, on its own chain.
var _settingsWriteChain = Promise.resolve();
function _withSettingsWriteLock(fn) {
  var next = _settingsWriteChain.then(fn, fn);
  _settingsWriteChain = next.catch(function () { /* swallow so chain continues */ });
  return next;
}

// The recovery hint every SETTING_* failure carries. mcp/src/errors.ts shows a
// result's recoveryHint and keeps no per-code table of its own.
const SETTING_RECOVERY_HINTS = Object.freeze({
  SETTING_PROTECTED_KEY: 'Change this setting in the FSB Control Panel.',
  SETTING_DELEGATED_WRITE_REFUSED: 'Change this setting in the FSB Control Panel.',
  SETTING_PROVIDER_NOT_READY: 'Change this setting in the FSB Control Panel.',
  SETTING_UNSUPPORTED: 'Update the FSB extension, or change the setting in the FSB Control Panel.',
  default: 'Call settings with only a key to see its type and allowed values, or with no arguments to list every setting.'
});

// Same sentence as the schema's unknown-key failure.
const SETTING_UNKNOWN_KEY_ERROR = 'Unknown setting key. Call settings with no arguments to list keys.';

function _settingsFailure(code, error, extra) {
  const recoveryHint = (code !== 'default' && Object.prototype.hasOwnProperty.call(SETTING_RECOVERY_HINTS, code))
    ? SETTING_RECOVERY_HINTS[code]
    : SETTING_RECOVERY_HINTS.default;
  return Object.assign({ success: false, code, errorCode: code, error, recoveryHint }, extra || {});
}

// Looked up at call time, so a test fixture instance (D-17) or an older build
// without the schema is honoured. A partial schema counts as missing.
function _resolveSettingsSchema() {
  const schema = typeof globalThis !== 'undefined' ? globalThis.FsbSettingsSchema : undefined;
  if (!schema || typeof schema !== 'object') return null;
  const required = ['keys', 'get', 'safeKeyLabel', 'effectiveDefault', 'projectAll', 'describe', 'planWrite',
    'knownModelIds', 'discoveredIdsFromCache'];
  for (const name of required) {
    if (typeof schema[name] !== 'function') return null;
  }
  return schema;
}

async function _readSettingsStorage(keys) {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local
      || typeof chrome.storage.local.get !== 'function') {
    throw new Error('chrome.storage.local unavailable');
  }
  const result = await chrome.storage.local.get(keys);
  return (result && typeof result === 'object') ? result : {};
}

async function _writeSettingsStorage(patch) {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local
      || typeof chrome.storage.local.set !== 'function') {
    throw new Error('chrome.storage.local unavailable');
  }
  await chrome.storage.local.set(patch);
}

// A schema enum's unset value is stored as no key at all (fsbUiLocale 'auto').
async function _removeSettingsStorage(keys) {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local
      || typeof chrome.storage.local.remove !== 'function') {
    throw new Error('chrome.storage.local unavailable');
  }
  await chrome.storage.local.remove(keys);
}

// The provider the D-15 model rules compare against: the stored string, else
// the schema's effective default (as the schema's own planWrite does).
function _settingsCurrentProvider(schema, stored) {
  if (stored && typeof stored.modelProvider === 'string') return stored.modelProvider;
  const fallback = schema.effectiveDefault('modelProvider');
  return typeof fallback === 'string' ? fallback : '';
}

// The outside facts planWrite and the read projection need (ctx). Every one
// is optional and fails closed in the schema when it is missing.
async function _buildSettingsContext(schema, stored, needDiscoveryFor) {
  const ctx = {};
  // D-12: getRecommendedAgentCap is async. Without the await the schema would
  // see a Promise instead of a number and quietly fall back to 8.
  const capModule = typeof globalThis !== 'undefined' ? globalThis.FsbAgentCapRecommendation : undefined;
  if (capModule && typeof capModule.getRecommendedAgentCap === 'function') {
    try {
      ctx.agentCapRecommendation = await capModule.getRecommendedAgentCap();
    } catch (_e) {
      ctx.agentCapRecommendation = undefined;
    }
  }
  const providers = typeof globalThis !== 'undefined' ? globalThis.FsbDelegationProviders : undefined;
  if (providers && typeof providers.isShippedId === 'function') {
    ctx.isShippedAgentId = function (id) { return providers.isShippedId(id) === true; };
    if (typeof providers.ids === 'function') {
      try {
        const ids = providers.ids();
        if (Array.isArray(ids)) {
          ctx.shippedAgentIds = ids.filter(function (id) {
            try { return providers.isShippedId(id) === true; } catch (_e) { return false; }
          });
        }
      } catch (_e) { /* the shipped list stays unknown */ }
    }
  }
  if (typeof needDiscoveryFor === 'string' && needDiscoveryFor !== '') {
    // Pitfall 7: the persisted discovery cache, never the SW's in-memory copy,
    // and never a network call.
    const cached = await _readSettingsStorage('fsbDiscoveryCache');
    ctx.discoveredModelIds = schema.discoveredIdsFromCache(cached.fsbDiscoveryCache, needDiscoveryFor, Date.now());
  }
  return ctx;
}

function _isHostedSettingsProvider(schema, provider) {
  return Array.isArray(schema.HOSTED_PROVIDERS) && schema.HOSTED_PROVIDERS.indexOf(provider) !== -1;
}

// D-18 operator line in automationLogs, written whether or not session
// recording is on. Fire-and-forget: it never gates or changes the response.
function _logSettingsWrite(level, data) {
  try {
    if (typeof automationLogger === 'undefined' || !automationLogger) return;
    const method = level === 'warn' ? 'warn' : 'info';
    if (typeof automationLogger[method] !== 'function') return;
    const message = method === 'warn' ? 'MCP settings write refused' : 'MCP settings write';
    const logged = automationLogger[method](message, data);
    if (logged && typeof logged.catch === 'function') logged.catch(function () {});
  } catch (_e) { /* the operator log never gates the response */ }
}

async function handleGetSettingsMessageRoute({ payload } = {}) {
  try {
    const schema = _resolveSettingsSchema();
    if (!schema) return _settingsFailure('SETTING_UNSUPPORTED', 'This FSB build has no settings schema.');
    const request = (payload && typeof payload === 'object') ? payload : {};
    const key = request.key;
    if (key !== undefined && (typeof key !== 'string' || !schema.get(key))) {
      return _settingsFailure('SETTING_UNKNOWN_KEY', SETTING_UNKNOWN_KEY_ERROR, { key: schema.safeKeyLabel(key) });
    }
    const stored = await _readSettingsStorage(schema.keys());
    if (key === undefined) {
      const ctx = await _buildSettingsContext(schema, stored, null);
      return Object.assign({ success: true }, schema.projectAll(stored, ctx));
    }
    const provider = key === 'modelName' ? _settingsCurrentProvider(schema, stored) : '';
    const hosted = provider !== '' && _isHostedSettingsProvider(schema, provider);
    const ctx = await _buildSettingsContext(schema, stored, hosted ? provider : null);
    const described = schema.describe(key, stored, ctx);
    if (!described) {
      return _settingsFailure('SETTING_UNKNOWN_KEY', SETTING_UNKNOWN_KEY_ERROR, { key: schema.safeKeyLabel(key) });
    }
    const reply = Object.assign({ success: true }, described);
    if (key === 'modelName' && hosted) {
      const cap = Number.isInteger(schema.MODEL_LIST_CAP) ? schema.MODEL_LIST_CAP : 25;
      reply.values = schema.knownModelIds(provider, ctx.discoveredModelIds).slice(0, cap);
    }
    if (key === 'agentProviderId' && Array.isArray(ctx.shippedAgentIds)) {
      reply.values = [''].concat(ctx.shippedAgentIds);
    }
    return reply;
  } catch (_e) {
    return _settingsFailure('SETTING_STORAGE_FAILED', 'Could not read FSB settings.');
  }
}

async function handleSetSettingMessageRoute({ payload, client } = {}) {
  const request = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : null;
  let schema = null;
  try { schema = _resolveSettingsSchema(); } catch (_e) { schema = null; }
  let clientLabel = 'unknown';
  try {
    const resolved = resolveMcpClientLabel(request);
    if (typeof resolved === 'string' && resolved !== '') clientLabel = resolved;
  } catch (_e) { clientLabel = 'unknown'; }

  // Refusals log the safe key label and the code only (D-18).
  function refuse(code, error, extra) {
    let keyLabel = '[invalid]';
    try {
      if (schema && request) keyLabel = schema.safeKeyLabel(request.key);
    } catch (_e) { keyLabel = '[invalid]'; }
    _logSettingsWrite('warn', { key: keyLabel, code, client: clientLabel, at: new Date().toISOString() });
    return _settingsFailure(code, error, extra);
  }

  if (!request) return refuse('SETTING_REQUEST_INVALID', 'The settings request is malformed.');
  if (!schema) return refuse('SETTING_UNSUPPORTED', 'This FSB build has no settings schema.');

  // D-20: delegated agent runs can read settings but never write them. This
  // runs before anything reads the value, and fails closed: a missing agentId,
  // a missing client or detector, a throwing detector, or any answer other
  // than exactly false (the registry is missing, malformed or maps this
  // agent to a delegation) is a refusal.
  let writeAllowed = false;
  if (typeof request.agentId === 'string' && request.agentId.length > 0
      && client && typeof client._isDelegationScopedInbound === 'function') {
    try {
      writeAllowed = client._isDelegationScopedInbound('mcp:set-setting', request) === false;
    } catch (_e) {
      writeAllowed = false;
    }
  }
  if (!writeAllowed) {
    return refuse('SETTING_DELEGATED_WRITE_REFUSED',
      'Settings writes are not allowed from delegated agent runs or unidentified sessions.');
  }

  try {
    return await _withSettingsWriteLock(async function () {
      const key = request.key;
      const stored = await _readSettingsStorage(schema.keys());
      const provider = key === 'modelName' ? _settingsCurrentProvider(schema, stored) : '';
      const ctx = await _buildSettingsContext(schema, stored,
        provider !== '' && _isHostedSettingsProvider(schema, provider) ? provider : null);
      const plan = schema.planWrite(key, request.value, stored, ctx);
      if (!plan || plan.ok !== true) {
        const code = plan && typeof plan.code === 'string' ? plan.code : 'SETTING_REQUEST_INVALID';
        const extra = { key: plan && typeof plan.key === 'string' ? plan.key : schema.safeKeyLabel(key) };
        if (plan && plan.range) extra.range = plan.range;
        if (plan && Array.isArray(plan.values)) extra.values = plan.values;
        return refuse(code, plan && typeof plan.error === 'string' ? plan.error : 'The setting could not be changed.', extra);
      }
      const patch = plan.patch && typeof plan.patch === 'object' ? plan.patch : {};
      if (Object.keys(patch).length > 0) {
        try {
          await _writeSettingsStorage(patch);
        } catch (_e) {
          return refuse('SETTING_STORAGE_FAILED', 'Could not save the setting.', { key: plan.key });
        }
      }
      // Only schema keys are ever removed.
      const remove = Array.isArray(plan.remove)
        ? plan.remove.filter((removeKey) => typeof removeKey === 'string' && !!schema.get(removeKey))
        : [];
      if (remove.length > 0) {
        try {
          await _removeSettingsStorage(remove);
        } catch (_e) {
          return refuse('SETTING_STORAGE_FAILED', 'Could not save the setting.', { key: plan.key });
        }
      }
      const changed = Array.isArray(plan.changed) ? plan.changed.slice() : [];
      // D-18: the other key a write also set (modelName on a provider change),
      // with its new and previous value. Absent for one-key writes.
      const coupled = _settingsCoupledSummary(plan.coupled);
      const logged = {
        key: plan.key,
        previous: plan.previous,
        value: plan.value,
        changed: changed.slice(),
        client: clientLabel,
        at: new Date().toISOString()
      };
      if (coupled) logged.coupled = coupled;
      _logSettingsWrite('info', logged);
      const reply = { success: true, key: plan.key, value: plan.value, previous: plan.previous, changed };
      if (coupled) reply.coupled = _settingsCoupledSummary(coupled);
      return reply;
    });
  } catch (_e) {
    return refuse('SETTING_STORAGE_FAILED', 'Could not change the setting.');
  }
}

async function handleSearchMemoryMessageRoute({ payload }) {
  if (typeof memoryManager === 'undefined' || typeof memoryManager?.search !== 'function') {
    return createMcpRouteError('search_memory', 'observability', MCP_ROUTE_RECOVERY_HINT, { error: 'Memory search unavailable' });
  }

  const filters = payload.filters || {
    ...(payload.domain ? { domain: payload.domain } : {}),
    ...(payload.type ? { type: payload.type } : {})
  };
  const options = {
    ...(payload.options || {}),
    topN: boundedPositiveInt(payload.options?.topN || payload.topN || payload.limit, 5, 25)
  };
  const results = await memoryManager.search(payload.query || '', filters, options);
  return {
    success: true,
    results: (Array.isArray(results) ? results : []).slice(0, options.topN).map(sanitizeMemoryEntry)
  };
}

// Phase 28 SURF-01: read-only capability search. Non-legacy MCP agents resolve
// the owned tab before origin biasing (D-11); payload.origin is only an expected
// origin hint on that path. Legacy/missing-agent callers keep active-tab/origin-
// override compatibility. Returns { success:true, results } capped at <=5 hits.
async function handleCapabilitiesSearchMessageRoute({ payload, client }) {
  if (typeof FsbCapabilitySearch === 'undefined' || typeof FsbCapabilitySearch.search !== 'function') {
    return createMcpRouteError('search_capabilities', 'capabilities', MCP_ROUTE_RECOVERY_HINT, { error: 'Capability search unavailable' });
  }
  payload = payload || {};
  const { agentId } = payload;
  const isLegacyOrMissingAgent = (typeof agentId !== 'string' || !agentId || agentId.startsWith('legacy:'));

  let ownedOrigin = null;
  if (isLegacyOrMissingAgent) {
    ownedOrigin = payload.origin || null;
    if (!ownedOrigin) {
      const requestedTabId = Number.isFinite(payload.tab_id) ? payload.tab_id : null;
      try {
        const tab = requestedTabId !== null ? await chrome.tabs.get(requestedTabId) : await getActiveTabFromClient(client);
        ownedOrigin = (tab && tab.url) ? new URL(tab.url).origin : null;
      } catch (e) {
        ownedOrigin = null;
      }
    }
  } else {
    const resolved = await (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function'
      ? globalThis.resolveAgentTabOrError(agentId, payload || {}, client)
      : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
    if (resolved.success === false) {
      return createMcpRouteError('search_capabilities', 'capabilities', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: resolved.code,
        error: 'Tab resolution failed: ' + resolved.code,
        agentId: resolved.agentId,
        ...(resolved.tabIds ? { tabIds: resolved.tabIds } : {})
      });
    }
    let tab = null;
    try {
      tab = await chrome.tabs.get(resolved.tabId);
    } catch (_e) {
      return createMcpRouteError('search_capabilities', 'capabilities', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: 'tab_unavailable',
        error: 'Resolved tabId ' + resolved.tabId + ' could not be loaded'
      });
    }
    try {
      ownedOrigin = (tab && tab.url) ? new URL(tab.url).origin : null;
    } catch (_e) {
      ownedOrigin = null;
    }
    if (payload.origin && ownedOrigin && payload.origin !== ownedOrigin) {
      return createMcpRouteError('search_capabilities', 'capabilities', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: 'RECIPE_CONSENT_REQUIRED',
        error: 'RECIPE_CONSENT_REQUIRED',
        reason: 'supplied origin does not match the target tab origin'
      });
    }
  }
  const topN = boundedPositiveInt(payload.topN, 5, 5);
  const results = FsbCapabilitySearch.search(payload.query || '', ownedOrigin, topN);
  return { success: true, results };
}

// Phase 29 SURF/CAT D-03 (the internal-only reroute): invoke now calls the shared
// FsbCapabilityRouter.invoke(...) -- the ONE engine both front doors hit (INV-02). The old
// routerless body (getRecipeBySlug -> interpretRecipe -> executeBoundSpec) moved INTO the
// router's T1b tier (Plan 02); this handler is now a single router call. The wire names and
// the route table are byte-unchanged, so the frozen INV-01 registry hash never moves and the
// two capability tools stay OUTSIDE TOOL_REGISTRY. The target tab is resolved
// SW-side: non-legacy MCP agents must pass through the ownership-aware agent
// resolver, while legacy/missing-agent callers preserve the active/explicit-tab
// path. The origin is then derived from the ACTUAL resolved tab; payload.origin is
// only accepted as a matching hint. The router routes but never re-targets -- the
// two-point origin-pin still holds downstream in executeBoundSpec. Typed RECIPE_*
// fall-through reasons (RECIPE_NOT_FOUND / RECIPE_LEARN_PENDING /
// RECIPE_DOM_FALLBACK_PENDING) surface verbatim via the existing errors.ts
// /^RECIPE_.+$/ passthrough (no errors.ts edit). The reroute is internal-only --
// there is no second invoke path (INV-02).
async function handleCapabilitiesInvokeMessageRoute({ payload, client }) {
  if (typeof FsbCapabilityRouter === 'undefined' || typeof FsbCapabilityRouter.invoke !== 'function') {
    return createMcpRouteError('invoke_capability', 'capabilities', MCP_ROUTE_RECOVERY_HINT, { error: 'Capability router unavailable' });
  }
  payload = payload || {};
  const { agentId } = payload;
  const isLegacyOrMissingAgent = (typeof agentId !== 'string' || !agentId || agentId.startsWith('legacy:'));

  let tab = null;
  if (isLegacyOrMissingAgent) {
    const requestedTabId = Number.isFinite(payload.tab_id) ? payload.tab_id : null;
    try {
      tab = requestedTabId !== null ? await chrome.tabs.get(requestedTabId) : await getActiveTabFromClient(client);
    } catch (_e) {
      tab = null;
    }
  } else {
    const resolved = await (typeof globalThis !== 'undefined' && typeof globalThis.resolveAgentTabOrError === 'function'
      ? globalThis.resolveAgentTabOrError(agentId, payload || {}, client)
      : { success: false, code: 'AGENT_REGISTRY_UNAVAILABLE', agentId });
    if (resolved.success === false) {
      return createMcpRouteError('invoke_capability', 'capabilities', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: resolved.code,
        error: 'Tab resolution failed: ' + resolved.code,
        agentId: resolved.agentId,
        ...(resolved.tabIds ? { tabIds: resolved.tabIds } : {})
      });
    }
    try {
      tab = await chrome.tabs.get(resolved.tabId);
    } catch (_e) {
      return createMcpRouteError('invoke_capability', 'capabilities', MCP_ROUTE_RECOVERY_HINT, {
        errorCode: 'tab_unavailable',
        error: 'Resolved tabId ' + resolved.tabId + ' could not be loaded'
      });
    }
  }

  const tabId = Number.isFinite(tab?.id) ? tab.id : null;
  let origin = null;
  try {
    origin = (tab && tab.url) ? new URL(tab.url).origin : null;
  } catch (_e) {
    origin = null;
  }
  var replayCatalogEntry = (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog &&
    typeof FsbCapabilityCatalog.resolve === 'function')
    ? FsbCapabilityCatalog.resolve(payload.slug, origin)
    : null;
  Object.defineProperty(payload, MCP_REPLAY_RECORD_CONTEXT, {
    value: {
      tabId,
      targetUrl: tab && typeof tab.url === 'string' ? tab.url : null,
      targetOrigin: origin,
      slug: typeof payload.slug === 'string' ? payload.slug : null,
      sideEffectClass: replayCatalogEntry?.descriptor?.sideEffectClass || 'write',
      service: replayCatalogEntry?.descriptor?.service || null,
      tier: replayCatalogEntry?.tier || null,
      routeFamily: 'capabilities'
    },
    enumerable: false,
    configurable: true
  });
  if (payload.origin && origin && payload.origin !== origin) {
    return createMcpRouteError('invoke_capability', 'capabilities', MCP_ROUTE_RECOVERY_HINT, {
      errorCode: 'RECIPE_CONSENT_REQUIRED',
      error: 'RECIPE_CONSENT_REQUIRED',
      reason: 'supplied origin does not match the target tab origin'
    });
  }
  // A capability that writes acts as the user on the tab; only one that
  // reads may run while FSB's vault sheet asks there.
  const sheetRefusal = vaultSheetRefusal(tabId, 'invoke_capability',
    replayCatalogEntry?.descriptor?.sideEffectClass === 'read');
  if (sheetRefusal) return sheetRefusal;
  // Capability-call overlay treatment: emit a distinct "calling" status
  // before dispatch and a "guarded" status on a typed pending/blocked
  // result, so the on-page overlay shows something other than the generic
  // DOM-action phases for a first-party API call. capability-router.js
  // itself stays untouched (pure module, no chrome.* access by charter) --
  // this is presentation-layer instrumentation at the front door only.
  // A cheap, side-effect-free resolve() preview (the same pure lookup
  // invoke() performs internally) gives us descriptor/tier for the chip,
  // without duplicating router dispatch logic.
  if (tabId !== null) {
    try {
      var previewEntry = (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
        && typeof FsbCapabilityCatalog.resolve === 'function')
        ? FsbCapabilityCatalog.resolve(payload.slug, origin)
        : null;
      var previewService = (previewEntry && previewEntry.descriptor && previewEntry.descriptor.service) || origin || '';
      var previewReady = !!(previewEntry && (previewEntry.tier === 'T1a' || previewEntry.tier === 'T1b' || previewEntry.tier === 'T0'));
      var previewStoppable = Array.from(getActiveSessionsMap().values()).some(function(s) { return s && s.tabId === tabId && s.status === 'running'; });
      sendSessionStatus(tabId, {
        phase: 'calling',
        guarded: false,
        capability: {
          chipText: previewService + ' · ' + String(payload.slug || ''),
          guarded: false,
          readinessLabel: previewReady ? 'T1 ready' : 'Guarded',
          readinessClass: previewReady ? 'ready' : 'guarded',
          noteText: null
        },
        stoppable: previewStoppable
      });
    } catch (_previewErr) {
      // Non-blocking: overlay preview is best-effort, never gates the real invoke.
    }
  }

  var invokeResult = await FsbCapabilityRouter.invoke(payload.slug, payload.params || {}, {
    origin,
    tabId,
    url: (tab && typeof tab.url === 'string') ? tab.url : ''
  });

  if (tabId !== null && invokeResult && invokeResult.success === false && invokeResult.code) {
    try {
      var guardedNoteText = (typeof FSBOverlayStateUtils !== 'undefined' && FSBOverlayStateUtils.mapCapabilityErrorToNote)
        ? FSBOverlayStateUtils.mapCapabilityErrorToNote(invokeResult.code)
        : null;
      if (guardedNoteText) {
        sendSessionStatus(tabId, {
          phase: 'calling',
          guarded: true,
          capability: {
            chipText: (origin || '') + ' · ' + String(payload.slug || ''),
            guarded: true,
            noteText: guardedNoteText
          },
          stoppable: false
        });
      }
    } catch (_guardedErr) {
      // Non-blocking: overlay status is best-effort, never alters the real result.
    }
  }

  return invokeResult;
}

// Phase 31 DISC-01 / D-01: the user-initiated, time-boxed discovery trigger. This
// INTERNAL-ONLY route resolves the attach target SW-side: tabId comes from explicit
// payload.tab_id, else the active/owned tab. The session origin is then read from the
// ACTUAL resolved tab (chrome.tabs.get -> new URL(tab.url).origin), NOT from
// payload.origin (ME-02): because the debugger attaches to tabId and the consent gate
// must apply to the origin that is actually attached, the gated origin is derived from
// the un-spoofable tab origin (the D-11 pattern). A supplied payload.origin is a hint
// that must MATCH the tab's real origin or the route rejects (RECIPE_CONSENT_REQUIRED)
// -- a caller can no longer pair a consented origin with a different tab to land the
// debugger banner on an un-gated origin. It then runs the promote-after-replay
// discovery session (FsbDiscoverySession.runDiscovery), which itself enforces the
// Phase-30 consent gate INSIDE FsbNetworkCapture.startSession BEFORE any debugger
// attach (a default-OFF / denied / sensitive-unconfirmed origin returns a
// RECIPE_CONSENT_* reason and NOTHING is captured). This route registers via the
// message-route table ONLY -- it is NOT added to TOOL_REGISTRY and NOT to
// getPublicTools (INV-01): the discovery trigger is a control surface, not an MCP
// tool schema, so the frozen tool-definitions parity hash never moves. The session
// bounds (maxMs/maxCount) fall back to the capture module's own defaults when absent;
// confirmed_sensitive is threaded as the extra-confirm flag for a sensitive origin.
async function handleCapabilitiesDiscoverMessageRoute({ payload }) {
  if (typeof FsbDiscoverySession === 'undefined' || typeof FsbDiscoverySession.runDiscovery !== 'function') {
    return createMcpRouteError('discover_capabilities', 'capabilities', MCP_ROUTE_RECOVERY_HINT, { error: 'Capability discovery unavailable' });
  }
  payload = payload || {};
  // Resolve tabId SW-side: explicit payload.tab_id, else the active/owned tab.
  let tabId = Number.isFinite(payload.tab_id) ? payload.tab_id : null;
  if (tabId === null) {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = tabs[0] ? tabs[0].id : null;
    } catch (e) {
      // active-tab lookup failed; leave tabId null. The consent gate + same-origin
      // filter inside the capture session fail closed on a null origin/tabId.
    }
  }
  // ME-02: resolve the AUTHORITATIVE origin from the ACTUAL resolved tab (the
  // un-spoofable D-11 pattern the invoke path uses), NOT from payload.origin. The
  // discovery session attaches the debugger to `tabId` and surfaces the "DevTools is
  // debugging this tab" banner on it; the Phase-30 consent gate must therefore be
  // evaluated against the origin that is actually attached. Taking the origin from a
  // caller-supplied payload.origin verbatim let a caller pair origin=benign.com
  // (consented, non-sensitive) with tab_id=<a bank.com tab>, so the gate passed for
  // benign.com while the attach + banner landed on the un-gated bank.com. We read the
  // real origin from the tab and gate THAT.
  let origin = null;
  if (tabId !== null) {
    try {
      const tab = await chrome.tabs.get(tabId);
      origin = (tab && tab.url) ? new URL(tab.url).origin : null;
    } catch (e) {
      // tab lookup/URL parse failed; leave origin null -> the gate fails closed.
      origin = null;
    }
  }
  // If the caller ALSO supplied payload.origin, it is a non-authoritative hint: it
  // must MATCH the tab's real origin or we reject (the gated origin and the attach
  // target must be the same value). A mismatch is a spoof attempt -> fail closed.
  if (payload.origin && origin && payload.origin !== origin) {
    return createMcpRouteError(
      'discover_capabilities',
      'capabilities',
      MCP_ROUTE_RECOVERY_HINT,
      { error: 'RECIPE_CONSENT_REQUIRED', reason: 'supplied origin does not match the target tab origin' }
    );
  }
  // Session bounds: explicit numeric overrides only; otherwise undefined so the
  // capture module applies its own DEFAULT_MAX_MS / DEFAULT_MAX_COUNT.
  const maxMs = Number.isFinite(payload.max_ms) ? payload.max_ms : undefined;
  const maxCount = Number.isFinite(payload.max_count) ? payload.max_count : undefined;
  return await FsbDiscoverySession.runDiscovery(origin, {
    tabId,
    maxMs,
    maxCount,
    confirmedSensitive: !!payload.confirmed_sensitive
  });
}

async function handleGetMemoryMessageRoute({ payload }) {
  if (typeof memoryManager === 'undefined' || typeof memoryManager?.getAll !== 'function') {
    return createMcpRouteError('get_memory_stats', 'observability', MCP_ROUTE_RECOVERY_HINT, { error: 'Memory manager unavailable' });
  }

  const memories = await memoryManager.getAll();
  const memoryList = Array.isArray(memories) ? memories : [];
  if (payload.statsOnly === true) {
    const byType = {};
    for (const memory of memoryList) {
      const type = memory?.type || 'unknown';
      byType[type] = (byType[type] || 0) + 1;
    }
    return {
      success: true,
      stats: {
        total: memoryList.length,
        byType,
        storageUsageBytes: getMemoryListStorageUsageBytes(memoryList)
      }
    };
  }

  const limit = boundedPositiveInt(payload.limit, 25, 100);
  return {
    success: true,
    memories: memoryList.slice(0, limit).map(sanitizeMemoryEntry),
    total: memoryList.length
  };
}

async function handleReportProgressRoute({ params, payload }) {
  const { agentId } = payload || {};
  // Phase 240 will validate agent_id; Phase 238 deliberately ignores it.
  void agentId;
  const message = boundedString(params?.message, 500);
  if (!message) {
    return createMcpInvalidParamsError('report_progress', 'report_progress requires message', { routeFamily: 'task-status' });
  }

  const sessionToken = boundedString(params?.session_token || params?.sessionToken, 200);
  if (sessionToken) {
    return callCallbackHandler(
      'handleMcpVisualSessionTaskStatus',
      {
        action: 'mcpVisualSessionTaskStatus',
        tool: 'report_progress',
        sessionToken,
        message
      },
      {},
      'visual-session'
    );
  }

  if (typeof automationLogger !== 'undefined' && automationLogger?.info) {
    automationLogger.info('MCP progress report', { message });
  }

  return { success: true, tool: 'report_progress', hadEffect: false, message };
}

async function handleCompleteTaskRoute({ params, payload }) {
  const { agentId } = payload || {};
  // Phase 240 will validate agent_id; Phase 238 deliberately ignores it.
  void agentId;
  const summary = boundedString(params?.summary, 2000);
  if (!summary) {
    return createMcpInvalidParamsError('complete_task', 'complete_task requires summary', { routeFamily: 'task-status' });
  }

  const sessionToken = boundedString(params?.session_token || params?.sessionToken, 200);
  if (sessionToken) {
    return callCallbackHandler(
      'handleMcpVisualSessionTaskStatus',
      {
        action: 'mcpVisualSessionTaskStatus',
        tool: 'complete_task',
        sessionToken,
        summary
      },
      {},
      'visual-session'
    );
  }

  return { success: true, tool: 'complete_task', status: 'completed', hadEffect: false, summary };
}

async function handlePartialTaskRoute({ params, payload }) {
  const { agentId } = payload || {};
  // Phase 240 will validate agent_id; Phase 238 deliberately ignores it.
  void agentId;
  const summary = boundedString(params?.summary, 2000);
  const blocker = boundedString(params?.blocker, 1000);
  if (!summary || !blocker) {
    return createMcpInvalidParamsError('partial_task', 'partial_task requires summary and blocker', { routeFamily: 'task-status' });
  }

  const nextStep = boundedString(params?.next_step, 1000);
  const reason = boundedString(params?.reason, 100);
  const sessionToken = boundedString(params?.session_token || params?.sessionToken, 200);
  if (sessionToken) {
    return callCallbackHandler(
      'handleMcpVisualSessionTaskStatus',
      {
        action: 'mcpVisualSessionTaskStatus',
        tool: 'partial_task',
        sessionToken,
        summary,
        blocker,
        ...(nextStep ? { nextStep } : {}),
        ...(reason ? { reason } : {})
      },
      {},
      'visual-session'
    );
  }

  return {
    success: true,
    tool: 'partial_task',
    status: 'partial',
    hadEffect: false,
    summary,
    blocker,
    ...(nextStep ? { nextStep } : {}),
    ...(reason ? { reason } : {})
  };
}

async function handleFailTaskRoute({ params, payload }) {
  const { agentId } = payload || {};
  // Phase 240 will validate agent_id; Phase 238 deliberately ignores it.
  void agentId;
  const reason = boundedString(params?.reason, 1000);
  if (!reason) {
    return createMcpInvalidParamsError('fail_task', 'fail_task requires reason', { routeFamily: 'task-status' });
  }

  const sessionToken = boundedString(params?.session_token || params?.sessionToken, 200);
  if (sessionToken) {
    return callCallbackHandler(
      'handleMcpVisualSessionTaskStatus',
      {
        action: 'mcpVisualSessionTaskStatus',
        tool: 'fail_task',
        sessionToken,
        reason
      },
      {},
      'visual-session'
    );
  }

  return { success: false, tool: 'fail_task', status: 'failed', hadEffect: false, error: reason, reason };
}

// =============================================================================
// Phase 245 -- change_report harvest wrap-around (D-01 / D-04 / D-07 / D-09)
// =============================================================================
//
// wrapWithChangeReport orchestrates a MutationObserver harvest before/after
// any dispatched action tool when:
//   1. The tool's _emitChangeReport flag is true (D-05/D-06)
//   2. fsbChangeReportsEnabled is true (D-07)
// Otherwise it just runs the action with zero overhead.
//
// Architecture:
// - Page-context harvest is injected via chrome.scripting.executeScript, in
//   the content scripts' isolated world, so the observer can see real DOM
//   mutations. before/after page state are captured in the same injected
//   calls.
// - buildChangeReport / applyChangeReportSizeCap are pure functions that come
//   from utils/action-verification.js (importScripted into the SW). They run
//   in SW context with serialized mutation records.
// - 500ms safety net (D-09) caps total wait. partial:true is set on hit.
//   click and type_text skip the wait when their content script reports
//   pageStable and the harvest has already recorded a page mutation; execute_js
//   ends it 150 ms after the script when the harvest has recorded no page
//   mutation and the script starts nothing that can change the page later.
//   FSB's own overlays (the action glow, the status pill) are not page
//   mutations for either shortcut, though the report still lists them.
// - Cross-origin transition (D-08) skips DOM inspection and emits URL-only
//   report with cross_origin:true.
// - All harvest failures are swallowed (try/catch); the underlying action
//   result is never blocked by report failures.
//
// Returns the original response with `change_report` (and optionally
// `change_report_hint`) attached, or the unmodified response on any error.

const _CHANGE_REPORT_SAFETY_NET_MS = 500;
const _PAGE_INJECTION_TIMEOUT_MS = 750;
// execute_js: how long after the script returns a harvest with nothing
// recorded ends the settle wait.
const _CHANGE_REPORT_QUIET_EXIT_MS = 150;
// execute_js code that can change the page after it returns: a click or an
// event a handler answers later (native calls, jQuery .trigger and inline
// on<event>() handlers included), a request (fetch, XMLHttpRequest, jQuery
// and axios helpers), a timer or promise, a navigation or window.open, or a
// scroll that loads more (scroll, scrollTo, scrollBy, scrollIntoView and
// scrollIntoViewIfNeeded calls, and scrollTop / scrollLeft assignments). Such
// a script keeps the full settle wait, so a result rendered a few hundred ms
// later still reaches its change report. A false match only costs that wait.
const _EXECUTE_JS_LATER_EFFECT_PATTERN = new RegExp([
  '\\.(?:click|submit|requestSubmit|dispatchEvent|focus|blur|trigger|triggerHandler|load|scrollIntoView(?:IfNeeded)?|postMessage)\\s*\\(',
  '\\.on[a-z]+\\s*\\(',
  '\\bscroll(?:To|By)?\\s*\\(',
  '\\bscroll(?:Top|Left)\\s*[-+]?=(?!=)',
  '\\b(?:fetch|XMLHttpRequest|sendBeacon|setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|queueMicrotask|Promise|async|await)\\b',
  '(?<![\\w$])(?:\\$|jQuery|axios)\\s*\\.\\s*(?:ajax|get|getJSON|getScript|post|put|patch|delete|request)\\s*\\(',
  '\\baxios\\s*\\(',
  '\\.then\\s*\\(',
  '\\bopen\\s*\\(',
  '\\bnavigation\\.navigate\\s*\\(',
  '\\blocation(?:\\.href)?\\s*=(?!=)',
  '\\blocation\\.(?:assign|replace|reload)\\s*\\(',
  '\\bhistory\\.(?:pushState|replaceState|back|forward|go)\\s*\\('
].join('|'));
// Tools whose content script waits for page stability after acting and
// reports the outcome as pageStable.
const _CONTENT_SETTLED_TOOLS = Object.freeze(['click', 'type_text']);
let _changeReportSeq = 0;

// Page-context harvest start: captures beforeState and starts a scoped
// MutationObserver. Stores the handle under its token in
// window.__fsbChangeReportHandles so overlapping harvests stay separate.
// This function is serialized and injected via chrome.scripting.executeScript;
// it must be self-contained (no closures over SW scope).
function _fsbHarvestStartInPage(targetSelector, token, deadline) {
  try {
    // D-25: sensitive inputs never leave the page with their value. Same rules
    // as isRedactedField in utils/action-verification.js: input type password
    // or hidden; an autocomplete token current-password, new-password,
    // one-time-code or cc-*; or a name, id or autocomplete matching
    // EXPECT_SENSITIVE_NAME_SOURCE after the camelCase word split (short terms
    // are letter-boundary aware, so 'footprint' stays non-sensitive). The
    // marker is EXPECT_REDACTED. Both literals must stay identical to those
    // constants (tests/change-report-redaction.test.js).
    const REDACTED = '[redacted]';
    const SENSITIVE_NAME_RE = new RegExp('(?<![a-z])(?:t?otp|pwd|cvv|cvc|cc[-_ ]?num(?:ber)?)(?![a-z])|pass(?:wd|[-_ ]?(?:word|code))|card[-_ ]?num(?:ber)?|security[-_ ]?code|one[-_ ]?time[-_ ]?(?:code|pass)', 'i');
    function isSensitiveInput(el) {
      if (!el || typeof el !== 'object') return false;
      const read = function (name) {
        try { return (typeof el.getAttribute === 'function') ? el.getAttribute(name) : null; } catch (_) { return null; }
      };
      const tag = (typeof el.tagName === 'string') ? el.tagName.toLowerCase() : '';
      let type = (typeof el.type === 'string') ? el.type : read('type');
      type = (typeof type === 'string') ? type.toLowerCase() : '';
      if ((tag === '' || tag === 'input') && (type === 'password' || type === 'hidden')) return true;
      try {
        const fsb = typeof window !== 'undefined' ? window.FSB : null;
        if (fsb && typeof fsb.isSecretField === 'function' && fsb.isSecretField(el)) return true;
        const inline = el.style?.getPropertyValue?.('-webkit-text-security')?.trim().toLowerCase();
        if (inline && inline !== 'none') return true;
        const computed = typeof getComputedStyle === 'function'
          ? getComputedStyle(el).getPropertyValue('-webkit-text-security').trim().toLowerCase()
          : '';
        if (computed && computed !== 'none') return true;
      } catch (_) { /* No computed style in this context. */ }
      let ac = read('autocomplete');
      if (typeof ac !== 'string') ac = (typeof el.autocomplete === 'string') ? el.autocomplete : '';
      const tokens = ac.toLowerCase().split(/\s+/);
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t === 'current-password' || t === 'new-password' || t === 'one-time-code' || t.indexOf('cc-') === 0) return true;
      }
      let name = read('name');
      if (typeof name !== 'string') name = (typeof el.name === 'string') ? el.name : '';
      let id = read('id');
      if (typeof id !== 'string') id = (typeof el.id === 'string') ? el.id : '';
      const names = [name, id, ac];
      for (let i = 0; i < names.length; i++) {
        const v = names[i];
        if (v && SENSITIVE_NAME_RE.test(v.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2'))) return true;
      }
      return false;
    }
    function getClassName(el) {
      if (!el) return '';
      const cn = el.className;
      if (typeof cn === 'string') return cn;
      if (cn && typeof cn.baseVal === 'string') return cn.baseVal;
      return '';
    }
    function buildSel(el) {
      if (!el || typeof el.tagName !== 'string') return null;
      const id = (typeof el.getAttribute === 'function') ? el.getAttribute('id') : null;
      if (id) return '#' + id;
      const cn = getClassName(el);
      if (cn) {
        const first = cn.trim().split(/\s+/)[0];
        if (first) return el.tagName.toLowerCase() + '.' + first;
      }
      return el.tagName.toLowerCase();
    }
    // side (optional, page-only): collects the raw values (side.raw) and the
    // elements (side.els) of sensitive inputs; side.wasSensitive lists inputs
    // that were sensitive at harvest start (a show-password toggle may have
    // flipped them to type=text since).
    function captureState(side) {
      const state = {
        url: window.location.href,
        title: document.title,
        elementCount: document.querySelectorAll('*').length,
        inputValues: {},
        redactedInputKeys: [],
        activeElementSelector: null,
        timestamp: Date.now()
      };
      const wasSensitive = (side && Array.isArray(side.wasSensitive)) ? side.wasSensitive : null;
      const inputs = document.querySelectorAll('input, textarea, [contenteditable="true"]');
      for (let i = 0; i < inputs.length && i < 20; i++) {
        const inp = inputs[i];
        const key = inp.id || inp.name || ('input_' + i);
        if (isSensitiveInput(inp) || (wasSensitive && wasSensitive.indexOf(inp) !== -1)) {
          // Emptiness is not a secret: '' stays ''.
          const raw = inp.value || inp.textContent || '';
          state.inputValues[key] = raw ? REDACTED : '';
          if (state.redactedInputKeys.indexOf(key) === -1) state.redactedInputKeys.push(key);
          if (side) { side.raw[key] = raw; side.els.push(inp); }
        } else {
          state.inputValues[key] = inp.value || inp.textContent || '';
        }
      }
      const ae = document.activeElement;
      if (ae && ae !== document.body) state.activeElementSelector = buildSel(ae);
      return state;
    }
    function resolveScope(sel) {
      let target = null;
      if (sel) { try { target = document.querySelector(sel); } catch (_) { target = null; } }
      if (!target) return document.documentElement;
      let cur = target.parentElement, steps = 0;
      while (cur && steps < 3) {
        const tag = (cur.tagName || '').toLowerCase();
        if (tag === 'form' || tag === 'dialog' || tag === 'main') return cur;
        cur = cur.parentElement; steps++;
      }
      return cur || target.parentElement || document.documentElement;
    }
    // The service worker stops waiting for this injection at `deadline`. An
    // observer installed after that would never be stopped.
    if (Date.now() > deadline) return { ok: false, expired: true };
    const handles = window.__fsbChangeReportHandles || (window.__fsbChangeReportHandles = {});
    const sensitiveSide = { raw: {}, els: [] };
    const beforeState = captureState(sensitiveSide);
    const root = resolveScope(targetSelector);
    const handle = { beforeState, mutations: [], mutationCount: 0, pageMutationCount: 0, startedAt: Date.now() };
    // D-25: the raw values of sensitive inputs stay on this page-side handle
    // for the stop's change detection and are never returned; they are
    // deleted with the handle at stop or at the two-minute expiry.
    handle.sensitiveRaw = sensitiveSide.raw;
    handle.sensitiveEls = sensitiveSide.els;
    // A stop that never arrives must not leave the observer running: retain
    // at most 5000 records and disconnect after two minutes.
    handle.expiry = setTimeout(() => {
      if (handle.observer) {
        try { handle.observer.disconnect(); } catch (_) { /* idempotent */ }
      }
      if (handles[token] === handle) delete handles[token];
    }, 120000);
    handles[token] = handle;
    if (typeof MutationObserver === 'undefined' || !root) {
      handle.noObserver = true;
      return { ok: true, beforeState };
    }
    // FSB marks every overlay host it draws (the action glow, the viewport
    // glow, the status pill) with data-fsb-overlay. A record that only adds,
    // removes or changes such a host is FSB's drawing, not the page's answer
    // to the action, so pageMutationCount leaves it out. A record that also
    // touches a page node counts.
    function isFsbOverlayNode(node) {
      try {
        const el = node && node.nodeType === 3 ? node.parentElement : node;
        return !!el && typeof el.closest === 'function' && el.closest('[data-fsb-overlay]') !== null;
      } catch (_) { return false; }
    }
    function isFsbOverlayRecord(record) {
      if (!record) return false;
      if (isFsbOverlayNode(record.target)) return true;
      if (record.type !== 'childList') return false;
      let nodes = 0;
      for (const list of [record.addedNodes, record.removedNodes]) {
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          if (!isFsbOverlayNode(list[i])) return false;
          nodes++;
        }
      }
      return nodes > 0;
    }
    const observer = new MutationObserver((records) => {
      handle.mutationCount += records.length;
      for (let i = 0; i < records.length; i++) {
        if (!isFsbOverlayRecord(records[i])) handle.pageMutationCount++;
        if (handle.mutations.length < 5000) handle.mutations.push(records[i]);
      }
    });
    try {
      observer.observe(root, {
        subtree: true, childList: true,
        attributes: true, attributeOldValue: true,
        characterData: true, characterDataOldValue: true
      });
      handle.observer = observer;
    } catch (_) { /* observation failed; handle continues with empty mutations */ }
    return { ok: true, beforeState };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

// Page-context harvest stop: serializes mutation records, captures afterState,
// disconnects the observer, returns plain-data shape buildChangeReport accepts.
function _fsbHarvestStopInPage(token) {
  try {
    // D-25: sensitive inputs never leave the page with their value. Same rules
    // as isRedactedField in utils/action-verification.js: input type password
    // or hidden; an autocomplete token current-password, new-password,
    // one-time-code or cc-*; or a name, id or autocomplete matching
    // EXPECT_SENSITIVE_NAME_SOURCE after the camelCase word split (short terms
    // are letter-boundary aware, so 'footprint' stays non-sensitive). The
    // marker is EXPECT_REDACTED. Both literals must stay identical to those
    // constants (tests/change-report-redaction.test.js).
    const REDACTED = '[redacted]';
    const SENSITIVE_NAME_RE = new RegExp('(?<![a-z])(?:t?otp|pwd|cvv|cvc|cc[-_ ]?num(?:ber)?)(?![a-z])|pass(?:wd|[-_ ]?(?:word|code))|card[-_ ]?num(?:ber)?|security[-_ ]?code|one[-_ ]?time[-_ ]?(?:code|pass)', 'i');
    function isSensitiveInput(el) {
      if (!el || typeof el !== 'object') return false;
      const read = function (name) {
        try { return (typeof el.getAttribute === 'function') ? el.getAttribute(name) : null; } catch (_) { return null; }
      };
      const tag = (typeof el.tagName === 'string') ? el.tagName.toLowerCase() : '';
      let type = (typeof el.type === 'string') ? el.type : read('type');
      type = (typeof type === 'string') ? type.toLowerCase() : '';
      if ((tag === '' || tag === 'input') && (type === 'password' || type === 'hidden')) return true;
      try {
        const fsb = typeof window !== 'undefined' ? window.FSB : null;
        if (fsb && typeof fsb.isSecretField === 'function' && fsb.isSecretField(el)) return true;
        const inline = el.style?.getPropertyValue?.('-webkit-text-security')?.trim().toLowerCase();
        if (inline && inline !== 'none') return true;
        const computed = typeof getComputedStyle === 'function'
          ? getComputedStyle(el).getPropertyValue('-webkit-text-security').trim().toLowerCase()
          : '';
        if (computed && computed !== 'none') return true;
      } catch (_) { /* No computed style in this context. */ }
      let ac = read('autocomplete');
      if (typeof ac !== 'string') ac = (typeof el.autocomplete === 'string') ? el.autocomplete : '';
      const tokens = ac.toLowerCase().split(/\s+/);
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t === 'current-password' || t === 'new-password' || t === 'one-time-code' || t.indexOf('cc-') === 0) return true;
      }
      let name = read('name');
      if (typeof name !== 'string') name = (typeof el.name === 'string') ? el.name : '';
      let id = read('id');
      if (typeof id !== 'string') id = (typeof el.id === 'string') ? el.id : '';
      const names = [name, id, ac];
      for (let i = 0; i < names.length; i++) {
        const v = names[i];
        if (v && SENSITIVE_NAME_RE.test(v.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2'))) return true;
      }
      return false;
    }
    function getClassName(el) {
      if (!el) return '';
      const cn = el.className;
      if (typeof cn === 'string') return cn;
      if (cn && typeof cn.baseVal === 'string') return cn.baseVal;
      return '';
    }
    function buildSel(el) {
      if (!el || typeof el.tagName !== 'string') return null;
      const id = (typeof el.getAttribute === 'function') ? el.getAttribute('id') : null;
      if (id) return '#' + id;
      const cn = getClassName(el);
      if (cn) {
        const first = cn.trim().split(/\s+/)[0];
        if (first) return el.tagName.toLowerCase() + '.' + first;
      }
      return el.tagName.toLowerCase();
    }
    // side (optional, page-only): collects the raw values (side.raw) and the
    // elements (side.els) of sensitive inputs; side.wasSensitive lists inputs
    // that were sensitive at harvest start (a show-password toggle may have
    // flipped them to type=text since).
    function captureState(side) {
      const state = {
        url: window.location.href,
        title: document.title,
        elementCount: document.querySelectorAll('*').length,
        inputValues: {},
        redactedInputKeys: [],
        activeElementSelector: null,
        timestamp: Date.now()
      };
      const wasSensitive = (side && Array.isArray(side.wasSensitive)) ? side.wasSensitive : null;
      const inputs = document.querySelectorAll('input, textarea, [contenteditable="true"]');
      for (let i = 0; i < inputs.length && i < 20; i++) {
        const inp = inputs[i];
        const key = inp.id || inp.name || ('input_' + i);
        if (isSensitiveInput(inp) || (wasSensitive && wasSensitive.indexOf(inp) !== -1)) {
          // Emptiness is not a secret: '' stays ''.
          const raw = inp.value || inp.textContent || '';
          state.inputValues[key] = raw ? REDACTED : '';
          if (state.redactedInputKeys.indexOf(key) === -1) state.redactedInputKeys.push(key);
          if (side) { side.raw[key] = raw; side.els.push(inp); }
        } else {
          state.inputValues[key] = inp.value || inp.textContent || '';
        }
      }
      const ae = document.activeElement;
      if (ae && ae !== document.body) state.activeElementSelector = buildSel(ae);
      return state;
    }
    function serializeNode(n) {
      if (!n) return null;
      // Some properties (className via SVGAnimatedString) require special handling;
      // we pre-compute selector + tag + text snippet so the SW-side builder
      // does not need DOM access.
      const tag = (typeof n.tagName === 'string') ? n.tagName : null;
      if (!tag) return { tagName: null }; // text/comment node placeholder
      const id = (typeof n.getAttribute === 'function') ? n.getAttribute('id') : null;
      const cn = getClassName(n);
      // Preserve buildNodeSelector heuristic results so SW-side builder logic
      // produces identical selectors.
      const text = (n.textContent || '').slice(0, 200);
      const role = (typeof n.getAttribute === 'function') ? n.getAttribute('role') : null;
      const isDialog = (tag.toLowerCase() === 'dialog')
        || role === 'dialog' || role === 'alertdialog'
        || (cn && /(^|\s)(modal|popup)(\s|$)/i.test(cn));
      const offsetWidth = (typeof n.offsetWidth === 'number') ? n.offsetWidth : 0;
      // Synthesize the fields the SW-side buildChangeReport reads:
      // tagName (for `typeof === 'string'` check), getAttribute (for selector
      // + role + isDialog), className (for selector), textContent (for snippet),
      // offsetWidth (for visibility check inside isDialogNode).
      return {
        tagName: tag,
        _id: id,
        _className: cn,
        _role: role,
        _isDialog: isDialog && offsetWidth > 0,
        _text: text,
        _selector: id ? ('#' + id) : (cn ? (tag.toLowerCase() + '.' + cn.trim().split(/\s+/)[0]) : tag.toLowerCase()),
        offsetWidth: offsetWidth,
        // Synthesize getAttribute on the wire so SW-side filter rules
        // (isNoiseMutation reads attributeName, oldValue) keep working when
        // pushed through this serializer.
        getAttribute(name) {
          if (name === 'id') return this._id;
          if (name === 'class') return this._className;
          if (name === 'role') return this._role;
          return null;
        },
        get className() { return this._className; }
      };
    }
    const handles = window.__fsbChangeReportHandles || {};
    const handle = handles[token];
    if (!handle) {
      const loneState = captureState(null);
      loneState.redactedInputsChanged = [];
      return { ok: true, mutations: [], afterState: loneState, settle_ms: 0 };
    }
    delete handles[token];
    clearTimeout(handle.expiry);
    if (handle.observer && typeof handle.observer.disconnect === 'function') {
      try { handle.observer.disconnect(); } catch (_) { /* idempotent */ }
    }
    const settle_ms = Date.now() - (handle.startedAt || Date.now());
    const sensitiveEls = Array.isArray(handle.sensitiveEls) ? handle.sensitiveEls : [];
    const serialized = [];
    for (let i = 0; i < handle.mutations.length; i++) {
      const rec = handle.mutations[i];
      const added = [];
      if (rec.addedNodes) for (let j = 0; j < rec.addedNodes.length; j++) added.push(serializeNode(rec.addedNodes[j]));
      const removed = [];
      if (rec.removedNodes) for (let j = 0; j < rec.removedNodes.length; j++) removed.push(serializeNode(rec.removedNodes[j]));
      const sensitiveTarget = isSensitiveInput(rec.target) || sensitiveEls.indexOf(rec.target) !== -1;
      const keepsOldValue = rec.type !== 'attributes' || !sensitiveTarget
        || /^(id|class|type|name|disabled|readonly|required|role|aria-[a-z-]+)$/.test(rec.attributeName || '');
      const entry = {
        type: rec.type,
        attributeName: rec.attributeName || null,
        oldValue: rec.oldValue == null ? null : (keepsOldValue || rec.oldValue === '' ? String(rec.oldValue) : '[hidden]'),
        target: serializeNode(rec.target),
        addedNodes: added,
        removedNodes: removed
      };
      // D-25: a 'value' attribute record on a sensitive input (a React-synced
      // password value attribute, a rotated hidden-input token) carries the
      // secret in oldValue. Mask it here and flag the record for the builder;
      // the flag never reaches change_report. Every other record keeps
      // exactly today's six keys.
      if (rec.type === 'attributes' && rec.attributeName === 'value'
          && sensitiveTarget) {
        entry.oldValue = entry.oldValue === null ? null : (entry.oldValue === '' ? '' : REDACTED);
        entry.valueRedacted = true;
      }
      serialized.push(entry);
    }
    const afterSide = { raw: {}, els: [], wasSensitive: sensitiveEls };
    const afterState = captureState(afterSide);
    // D-25 change detection without values: compare the raw values on the
    // page and report only the keys of sensitive inputs that changed,
    // appeared or disappeared.
    const beforeRaw = (handle.sensitiveRaw && typeof handle.sensitiveRaw === 'object') ? handle.sensitiveRaw : {};
    const changedKeys = [];
    for (const key in afterSide.raw) {
      if (!Object.prototype.hasOwnProperty.call(beforeRaw, key) || beforeRaw[key] !== afterSide.raw[key]) changedKeys.push(key);
    }
    for (const key in beforeRaw) {
      if (!Object.prototype.hasOwnProperty.call(afterSide.raw, key) && changedKeys.indexOf(key) === -1) changedKeys.push(key);
    }
    afterState.redactedInputsChanged = changedKeys;
    return { ok: true, mutations: serialized, afterState, settle_ms, mutation_count: handle.mutationCount };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

// Wait for DOM-stable in the page (no mutations for 300ms). Best-effort; the
// safety net in the SW caller caps total wait at 500ms.
function _fsbWaitStableInPage() {
  try {
    return new Promise((resolve) => {
      let lastTick = Date.now();
      const target = document.body || document.documentElement;
      if (!target || typeof MutationObserver === 'undefined') return resolve(true);
      const obs = new MutationObserver(() => { lastTick = Date.now(); });
      obs.observe(target, { subtree: true, childList: true, attributes: true });
      const interval = setInterval(() => {
        if (Date.now() - lastTick > 300) {
          obs.disconnect();
          clearInterval(interval);
          resolve(true);
        }
      }, 50);
      // Hard cap at 450ms (under 500ms safety net) so SW-side race resolves
      // cleanly without leaking the interval.
      setTimeout(() => { try { obs.disconnect(); clearInterval(interval); resolve(true); } catch (_) {} }, 450);
    });
  } catch (_) { return Promise.resolve(true); }
}

// Page-context harvest peek: reports how many page mutations the harvest
// observer has recorded so far (FSB's own overlays are not counted) and
// whether the URL is still the one captured at harvest start, without
// stopping the harvest. ok:false when the harvest has no live observer, so
// nothing can be concluded.
function _fsbHarvestPeekInPage(token) {
  try {
    const handles = window.__fsbChangeReportHandles || {};
    const handle = handles[token];
    if (!handle || !handle.observer) return { ok: false };
    const startUrl = handle.beforeState ? handle.beforeState.url : null;
    return { ok: true, pageMutationCount: handle.pageMutationCount, urlUnchanged: window.location.href === startUrl };
  } catch (_) {
    return { ok: false };
  }
}

async function _safeGetTab(tabId) {
  try {
    if (typeof chrome === 'undefined' || !chrome.tabs || typeof chrome.tabs.get !== 'function') return null;
    return (await chrome.tabs.get(tabId)) || null;
  } catch (_) { return null; }
}

// Waits for the page to go quiet after an action. Resolves 'stable' when the
// in-page waiter saw 300 ms without a mutation (it gives up at 450 ms), or
// 'safety' when the 500 ms safety net wins first. With quietExit, it also
// resolves 'quiet' 150 ms after the action when the harvest has recorded no
// page mutation, the URL is unchanged and the tab is not loading a new
// document; once the page changes, only the waiter and the safety net can end it.
function _awaitChangeReportSettle(tabId, harvestToken, quietExit) {
  return new Promise((resolve) => {
    let done = false;
    let quietTimer = null;
    const safetyTimer = setTimeout(() => finish('safety'), _CHANGE_REPORT_SAFETY_NET_MS);
    function finish(winner) {
      if (done) return;
      done = true;
      clearTimeout(safetyTimer);
      if (quietTimer !== null) clearTimeout(quietTimer);
      resolve(winner);
    }
    _injectFn(tabId, _fsbWaitStableInPage, []).then(() => finish('stable'), () => finish('stable'));
    if (!quietExit) return;
    quietTimer = setTimeout(() => {
      quietTimer = null;
      if (done) return;
      Promise.all([_injectFn(tabId, _fsbHarvestPeekInPage, [harvestToken]), _safeGetTab(tabId)])
        .then(([peek, tab]) => {
          const loading = !tab || tab.status === 'loading'
            || (typeof tab.pendingUrl === 'string' && tab.pendingUrl.length > 0);
          if (!loading && peek && peek.ok === true && peek.pageMutationCount === 0 && peek.urlUnchanged === true) {
            finish('quiet');
          }
        }, () => { /* the waiter or the safety net still ends the wait */ });
    }, _CHANGE_REPORT_QUIET_EXIT_MS);
  });
}

// Resolve the buildChangeReport / applyChangeReportSizeCap exports. In SW
// context they live on globalThis (importScripts'd). In Node tests they
// live on require().
function _resolveChangeReportBuilders() {
  if (typeof buildChangeReport === 'function' && typeof applyChangeReportSizeCap === 'function') {
    return { buildChangeReport, applyChangeReportSizeCap };
  }
  if (typeof globalThis !== 'undefined'
      && typeof globalThis.buildChangeReport === 'function'
      && typeof globalThis.applyChangeReportSizeCap === 'function') {
    return {
      buildChangeReport: globalThis.buildChangeReport,
      applyChangeReportSizeCap: globalThis.applyChangeReportSizeCap
    };
  }
  if (typeof require !== 'undefined') {
    try {
      const av = require('../utils/action-verification.js');
      if (av && typeof av.buildChangeReport === 'function' && typeof av.applyChangeReportSizeCap === 'function') {
        return av;
      }
    } catch (_) { /* not available */ }
  }
  return null;
}

function _resolveTargetSelector(params) {
  if (!params || typeof params !== 'object') return null;
  if (typeof params.selector === 'string' && params.selector.length > 0) return params.selector;
  if (typeof params.elementId === 'string' && params.elementId.length > 0) return params.elementId;
  if (typeof params.sourceSelector === 'string' && params.sourceSelector.length > 0) return params.sourceSelector;
  return null;
}

// The harvest runs in the content scripts' isolated world, where it can ask
// their check of which fields read as hidden (isSecretInput in the harvest
// functions above); page scripts cannot reach its handles there either. A MutationObserver there sees every change to the page's DOM.
async function _injectFn(tabId, func, args) {
  if (typeof chrome === 'undefined' || !chrome.scripting || typeof chrome.scripting.executeScript !== 'function') {
    return null;
  }
  try {
    const injection = chrome.scripting.executeScript({
      target: { tabId },
      world: 'ISOLATED',
      func,
      args: args || []
    });
    const results = await Promise.race([
      injection,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Page injection timed out')), _PAGE_INJECTION_TIMEOUT_MS))
    ]);
    return results && results[0] ? results[0].result : null;
  } catch (_) {
    return null;
  }
}

async function _safeGetTabUrl(tabId) {
  const t = await _safeGetTab(tabId);
  return (t && typeof t.url === 'string') ? t.url : null;
}

function _originOf(url) {
  if (!url) return null;
  try { return new URL(url).origin; } catch (_) { return null; }
}

// ---- Phase 69 same-call expect (D-17..D-20) ----------------------------------
// Evaluated after execute() for the 29 expect tools, whatever the change-report
// toggle or the tool's _emitChangeReport flag. Without expect nothing here runs.

// D-18: the read-only probe runs in the ISOLATED world, so page scripts cannot
// patch the DOM APIs it reads, and with injectImmediately, so a still-loading
// document is probed instead of queued behind document_idle. Sibling of
// _injectFn, whose MAIN-world calls are unchanged. Never throws.
async function _injectProbe(tabId, func, args) {
  if (typeof chrome === 'undefined' || !chrome.scripting || typeof chrome.scripting.executeScript !== 'function') {
    return { ok: false, reason: 'no_scripting' };
  }
  let timer = null;
  try {
    const injection = chrome.scripting.executeScript({
      target: { tabId },
      world: 'ISOLATED',
      injectImmediately: true,
      func,
      args: args || []
    });
    const timedOut = {};
    const results = await Promise.race([
      injection,
      new Promise((resolve) => { timer = setTimeout(() => resolve(timedOut), _PAGE_INJECTION_TIMEOUT_MS); })
    ]);
    if (results === timedOut) return { ok: false, reason: 'timeout' };
    const first = Array.isArray(results) ? results[0] : null;
    if (!first) return { ok: false, reason: 'no_result' };
    const documentId = (typeof first.documentId === 'string' && first.documentId) ? first.documentId : null;
    return { ok: true, result: first.result, documentId };
  } catch (err) {
    return { ok: false, reason: (err && err.message) ? String(err.message) : String(err) };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

// The evaluator lives in utils/action-verification.js (plan 69-03). In the
// service worker its EXPECT_* constants are top-level const bindings of a
// classic script: shared lexically, never properties of globalThis or self,
// so only bare identifiers reach them (a globalThis.EXPECT_* read would
// silently disable expect in the real extension). Node tests use require.
function _resolveExpectEvaluator() {
  try {
    if (typeof normalizeExpectSpec === 'function' && typeof evaluateExpectation === 'function'
        && typeof buildUncertainExpectResult === 'function' && typeof _fsbExpectProbeInPage === 'function'
        && typeof EXPECT_TOOL_NAMES !== 'undefined' && typeof EXPECT_NAV_TOOL_NAMES !== 'undefined') {
      return {
        normalizeExpectSpec, evaluateExpectation, buildUncertainExpectResult, _fsbExpectProbeInPage,
        EXPECT_TOOL_NAMES, EXPECT_NAV_TOOL_NAMES
      };
    }
  } catch (_) { /* a binding left uninitialized by a failed script load */ }
  if (typeof require !== 'undefined') {
    try {
      const av = require('../utils/action-verification.js');
      if (av && typeof av.normalizeExpectSpec === 'function' && typeof av.evaluateExpectation === 'function'
          && typeof av.buildUncertainExpectResult === 'function' && typeof av._fsbExpectProbeInPage === 'function'
          && Array.isArray(av.EXPECT_TOOL_NAMES) && Array.isArray(av.EXPECT_NAV_TOOL_NAMES)) {
        return {
          normalizeExpectSpec: av.normalizeExpectSpec,
          evaluateExpectation: av.evaluateExpectation,
          buildUncertainExpectResult: av.buildUncertainExpectResult,
          _fsbExpectProbeInPage: av._fsbExpectProbeInPage,
          EXPECT_TOOL_NAMES: av.EXPECT_TOOL_NAMES,
          EXPECT_NAV_TOOL_NAMES: av.EXPECT_NAV_TOOL_NAMES
        };
      }
    } catch (_) { /* not available */ }
  }
  return null;
}

// null means today's path: no expect, an evaluator that is unavailable (the
// MCP side then reports extension_unsupported) or a tool outside the 29.
// The bridge passes wire verbs (type, keyPress, cdpClickAt, ...), so the
// name is resolved before the membership check (RESEARCH Finding 9).
function _resolveExpectSpec(rawExpect, toolNameOrVerb) {
  if (rawExpect === undefined || rawExpect === null) return null;
  const evaluator = _resolveExpectEvaluator();
  if (!evaluator) return null;
  let toolName = null;
  try {
    const def = (typeof _mcp_getToolByNameOrVerb === 'function') ? _mcp_getToolByNameOrVerb(toolNameOrVerb) : null;
    toolName = (def && typeof def.name === 'string') ? def.name : null;
  } catch (_) { toolName = null; }
  if (!toolName && toolNameOrVerb === 'back') toolName = 'back';
  if (!toolName || evaluator.EXPECT_TOOL_NAMES.indexOf(toolName) === -1) return null;
  let normalized;
  try { normalized = evaluator.normalizeExpectSpec(rawExpect); } catch (_) { normalized = { ok: false, reason: 'invalid_expect' }; }
  return {
    toolName,
    isNav: evaluator.EXPECT_NAV_TOOL_NAMES.indexOf(toolName) !== -1,
    normalized,
    evaluator
  };
}

// Main-frame commit watcher for navigation tools (RESEARCH Finding 2,
// Pitfall 1). Subscribe it before the navigation starts: until a commit is
// seen the evaluator judges nothing, and a probe of any other document than
// the latest committed one is stale. A null tabId buffers commits per tab
// until bindTab(id) picks one (navigate bootstrap). Same listen and remove
// pattern as navigateTabAndWaitForCommit.
//
// Same-document events (fragment or history-state updates) need care: the
// outgoing document keeps running until the new one commits, so its own
// pushState / replaceState / hash updates during the network phase are not
// the commit (69-REVIEW WR-01). A same-document event therefore counts only
// while no cross-document navigation is pending (isCommitted(tab) sees no
// tab.pendingUrl), and never for refresh, whose result is always a new
// document. An onCommitted (new document) always counts.
function _watchMainFrameCommit(tabId, toolName) {
  const events = (typeof chrome !== 'undefined' && chrome.webNavigation) ? chrome.webNavigation : null;
  if (!events || !events.onCommitted || typeof events.onCommitted.addListener !== 'function') {
    return { required: false, isCommitted: () => true, documentId: () => null, bindTab() {}, dispose() {} };
  }
  const acceptSameDocument = toolName !== 'refresh';
  let boundTab = Number.isFinite(tabId) ? tabId : null;
  // Per-tab commit state; before bindTab every tab is buffered.
  const seen = new Map();
  const listeners = [];
  const record = (details, newDocument) => {
    if (!details || details.frameId !== 0 || !Number.isFinite(details.tabId)) return;
    if (boundTab !== null && details.tabId !== boundTab) return;
    if (!newDocument && !acceptSameDocument) return;
    const doc = (typeof details.documentId === 'string' && details.documentId) ? details.documentId : null;
    let entry = seen.get(details.tabId);
    if (!entry) { entry = { newDocument: false, sameDocument: false, doc: null }; seen.set(details.tabId, entry); }
    if (newDocument) {
      entry.newDocument = true;
      entry.doc = doc;
    } else if (!entry.newDocument) {
      // After a new-document commit, a same-document update happens in that
      // same document, so only an earlier one may name the document.
      entry.sameDocument = true;
      if (doc) entry.doc = doc;
    }
  };
  const current = () => (boundTab === null ? null : (seen.get(boundTab) || null));
  const listen = (event, listener) => {
    if (!event || typeof event.addListener !== 'function') return;
    try { event.addListener(listener); listeners.push([event, listener]); } catch (_) { /* best-effort */ }
  };
  listen(events.onCommitted, (details) => record(details, true));
  listen(events.onReferenceFragmentUpdated, (details) => record(details, false));
  listen(events.onHistoryStateUpdated, (details) => record(details, false));
  return {
    required: true,
    // tab: the evaluator's latest chrome.tabs.get result for the bound tab.
    isCommitted: (tab) => {
      const entry = current();
      if (!entry) return false;
      if (entry.newDocument) return true;
      if (!entry.sameDocument) return false;
      return !(tab && typeof tab.pendingUrl === 'string' && tab.pendingUrl.length > 0);
    },
    documentId: () => {
      const entry = current();
      return entry ? entry.doc : null;
    },
    bindTab(id) {
      if (boundTab !== null || !Number.isFinite(id)) return;
      boundTab = id;
      for (const key of Array.from(seen.keys())) {
        if (key !== id) seen.delete(key);
      }
    },
    dispose() {
      while (listeners.length > 0) {
        const [event, listener] = listeners.pop();
        try { event.removeListener(listener); } catch (_) { /* best-effort */ }
      }
      for (const key of Array.from(seen.keys())) {
        if (key !== boundTab) seen.delete(key);
      }
    }
  };
}

// D-19: expect_result rides only on success:true or mayHaveExecuted:true
// results; definitive failures keep today's shape. success is never changed
// and nothing here throws. Evaluation never re-dispatches the action.
async function _attachExpectResult(response, expectCtx, tabId, commit) {
  if (!expectCtx || !response || typeof response !== 'object') return response;
  if (response.success !== true && response.mayHaveExecuted !== true) return response;
  const evaluator = expectCtx.evaluator || _resolveExpectEvaluator();
  if (!evaluator) return response;
  const targetTabId = Number.isFinite(tabId) ? tabId : (Number.isFinite(response.tabId) ? response.tabId : null);
  const normalized = expectCtx.normalized;
  if (!normalized || normalized.ok !== true) {
    try { response.expect_result = evaluator.buildUncertainExpectResult(null, 'invalid_expect'); } catch (_) { /* never throws */ }
    return response;
  }
  const spec = normalized.spec;
  try {
    response.expect_result = await evaluator.evaluateExpectation({
      tabId: targetTabId,
      spec,
      deps: {
        tabsGet: async (id) => {
          try {
            if (typeof chrome === 'undefined' || !chrome.tabs || typeof chrome.tabs.get !== 'function') return null;
            return (await chrome.tabs.get(id)) || null;
          } catch (_) { return null; }
        },
        executeProbe: _injectProbe,
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))
      },
      commit: commit || undefined,
      pageUnresponsive: response.errorCode === 'PAGE_UNRESPONSIVE' || response.code === 'PAGE_UNRESPONSIVE'
    });
  } catch (_) {
    try { response.expect_result = evaluator.buildUncertainExpectResult(spec, 'evaluator_failed'); } catch (__) { /* never throws */ }
  }
  return response;
}

// Gate-skip path with expect. Navigation tools subscribe the commit watcher
// before execute(); a throw from execute() disposes it and propagates exactly
// as the bare return execute() does.
async function _executeWithExpect(expectCtx, execute, tabId) {
  const watcher = expectCtx.isNav ? _watchMainFrameCommit(tabId, expectCtx.toolName) : null;
  try {
    const response = await execute();
    if (watcher && !Number.isFinite(tabId) && response && Number.isFinite(response.tabId)) {
      watcher.bindTab(response.tabId);
    }
    return await _attachExpectResult(response, expectCtx, tabId, watcher);
  } finally {
    if (watcher) watcher.dispose();
  }
}

/**
 * Wrap an action tool dispatch with a change_report harvest.
 *
 * @param {Object} ctx
 * @param {string} ctx.toolName
 * @param {number|null} ctx.tabId
 * @param {Object} ctx.params
 * @param {Function} ctx.execute - async () => response  (the actual tool dispatch)
 * @returns {Promise<Object>} response, possibly with .change_report attached
 */
async function wrapWithChangeReport(ctx) {
  const toolName = ctx && ctx.toolName;
  const tabId = ctx && Number.isFinite(ctx.tabId) ? ctx.tabId : null;
  const params = (ctx && ctx.params) || {};
  const execute = ctx && ctx.execute;
  if (typeof execute !== 'function') {
    return { success: false, error: 'wrapWithChangeReport requires execute callback' };
  }

  // Gate 1: per-tool flag
  const toolDef = (typeof _mcp_getToolByNameOrVerb === 'function') ? _mcp_getToolByNameOrVerb(toolName) : null;
  const flagOn = !!(toolDef && toolDef._emitChangeReport === true);
  // Gate 2: global toggle
  const globalOn = !!fsbChangeReportsEnabled;
  // Phase 69 D-17: same-call expect; null (today's path) without one.
  const expectCtx = _resolveExpectSpec(ctx && ctx.expect, toolName);

  if (!flagOn || !globalOn || !Number.isFinite(tabId) ||
      ['navigate', 'close_tab', 'refresh', 'go_back', 'go_forward', 'open_tab', 'switch_tab'].includes(toolName)) {
    if (!expectCtx) return execute();
    return _executeWithExpect(expectCtx, execute, tabId);
  }

  // Begin harvest. If injection fails (cross-origin start, restricted page,
  // missing chrome.scripting), skip wrap and run action without change_report.
  const beforeUrl = await _safeGetTabUrl(tabId);
  const targetSelector = _resolveTargetSelector(params);
  const harvestToken = `${Date.now()}-${++_changeReportSeq}`;
  const startResult = await _injectFn(tabId, _fsbHarvestStartInPage,
    [targetSelector, harvestToken, Date.now() + _PAGE_INJECTION_TIMEOUT_MS]);
  const startedHarvest = !!(startResult && startResult.ok);
  // A start that timed out can still run once the page is idle. Queue its
  // stop behind it so that observer is torn down as soon as it exists.
  if (!startedHarvest) _injectFn(tabId, _fsbHarvestStopInPage, [harvestToken]);

  let response;
  try {
    response = await execute();
  } catch (err) {
    // Surface the error; harvest cleanup happens below.
    response = { success: false, error: err && err.message ? err.message : String(err) };
  }

  if (!startedHarvest) return expectCtx ? await _attachExpectResult(response, expectCtx, tabId, null) : response;

  // click and type_text already waited for page stability in the content
  // script after acting. That wait cannot see the page's own requests, so its
  // "stable" means only that the DOM was quiet. The report is taken now when
  // that wait saw the page settle and the harvest has already recorded a page
  // mutation. FSB's own glow does not count: a ref or text= target leaves the
  // harvest watching the whole document, where every such click draws it. An
  // action that has changed nothing yet may still be loading its result
  // ("Load more", a type-ahead list), so the settle wait below runs, as it
  // does when the content wait did not run or timed out.
  const canonicalTool = (toolDef && typeof toolDef.name === 'string') ? toolDef.name : toolName;
  let contentSettled = _CONTENT_SETTLED_TOOLS.indexOf(canonicalTool) !== -1
    && !!response && typeof response === 'object' && response.pageStable === true;
  if (contentSettled) {
    const peek = await _injectFn(tabId, _fsbHarvestPeekInPage, [harvestToken]);
    contentSettled = !!(peek && peek.ok === true && peek.pageMutationCount > 0);
  }

  // Race waitStable vs 500ms safety net. partial:true on safety hit.
  // execute_js may also end early when no page mutation has been recorded and
  // its code starts nothing that can change the page later.
  const quietExit = canonicalTool === 'execute_js'
    && !(typeof params.code === 'string' && _EXECUTE_JS_LATER_EFFECT_PATTERN.test(params.code));
  let partial = false;
  if (!contentSettled) {
    try {
      const winner = await _awaitChangeReportSettle(tabId, harvestToken, quietExit);
      partial = (winner === 'safety');
    } catch (_) { partial = true; }
  }

  try {
    const afterUrl = await _safeGetTabUrl(tabId);
    const beforeOrigin = _originOf(beforeUrl);
    const afterOrigin = _originOf(afterUrl);
    const crossOrigin = !!(beforeOrigin && afterOrigin && beforeOrigin !== afterOrigin);

    let stop = null;
    if (!crossOrigin) {
      stop = await _injectFn(tabId, _fsbHarvestStopInPage, [harvestToken]);
    }

    const builders = _resolveChangeReportBuilders();
    if (!builders) {
      // Builder unavailable; clean up the page-side handle and skip.
      if (!crossOrigin) await _injectFn(tabId, _fsbHarvestStopInPage, [harvestToken]);
      return expectCtx ? await _attachExpectResult(response, expectCtx, tabId, null) : response;
    }

    let beforeState = (startResult && startResult.beforeState) || {};
    let afterState = (stop && stop.afterState) || { url: afterUrl };
    let mutations = (stop && stop.mutations) || [];
    let settleMs = (stop && typeof stop.settle_ms === 'number') ? stop.settle_ms : 0;
    let mutationCount = (stop && typeof stop.mutation_count === 'number') ? stop.mutation_count : undefined;

    if (crossOrigin) {
      beforeState = beforeState || { url: beforeUrl };
      afterState = { url: afterUrl };
      mutations = [];
      mutationCount = undefined;
    }

    const raw = builders.buildChangeReport(
      beforeState,
      afterState,
      mutations,
      { crossOrigin, settleMs, mutationCount }
    );
    if (partial) raw.partial = true;
    const capped = builders.applyChangeReportSizeCap(raw);
    const report = capped && capped.report ? capped.report : raw;
    const truncated = !!(capped && capped.truncated);

    if (response && typeof response === 'object') {
      response.change_report = report;
      if (truncated) response.change_report_hint = 'truncated; call read_page for full state';
    }
  } catch (err) {
    // Never block tool response on report failure.
    try {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[FSB MCP Dispatcher] change_report harvest failed:', err && err.message ? err.message : err);
      }
    } catch (_) { /* logging never throws */ }
  }

  return expectCtx ? await _attachExpectResult(response, expectCtx, tabId, null) : response;
}

// =============================================================================
// Page views on MCP action results
// =============================================================================
//
// After a navigation the host's next call is almost always a page read. The
// results of navigate, open_tab, go_back, go_forward, refresh, search and
// switch_tab, of any action whose change_report shows a URL change or an
// opened dialog, and of an action answered by the navigation it started
// (runActionAcrossNavigation), therefore carry `view`: a compact text list of
// the page's headings and interactive elements with refs the next call can use
// (built by FSB.buildPageView in content/dom-analysis.js). Other results carry
// no view: the host can predict the page they leave, and a view on every
// action would cost more text than it saves.
//
// The view is read from the document the action left in the tab. A tool whose
// result can arrive before that document commits waits for the commit; the
// document then has to reach DOMContentLoaded (not the full load), the content
// script is injected if the document has none, and the view is built. All of
// it shares one PAGE_VIEW_WAIT_MS budget counted from the moment the action
// result is ready. When the budget runs out the result carries
// view_pending: true instead, so the host reads the page itself. Failed
// actions, restricted pages and documents that cannot be scripted get neither
// field.

const PAGE_VIEW_WAIT_MS = 2500;
const _PAGE_VIEW_TOOLS = Object.freeze(['navigate', 'open_tab', 'go_back', 'go_forward', 'refresh', 'search', 'switch_tab']);
// The tab is gone afterwards, whatever its change_report says.
const _PAGE_VIEW_EXCLUDED_TOOLS = Object.freeze(['close_tab']);
// How often the readiness probe repeats while it waits for DOMContentLoaded.
const _PAGE_VIEW_PROBE_INTERVAL_MS = 250;
const _PAGE_VIEW_TIMED_OUT = Symbol('fsb-page-view-timed-out');
// Marks a result that runActionAcrossNavigation built from a navigation, so
// its view is read whatever its change_report says. A Symbol key never
// reaches the wire or storage.
const _ACTION_NAVIGATED = Symbol('fsb-action-navigated');

function _pageViewToolName(toolNameOrVerb) {
  try {
    const def = (typeof _mcp_getToolByNameOrVerb === 'function') ? _mcp_getToolByNameOrVerb(toolNameOrVerb) : null;
    if (def && typeof def.name === 'string') return def.name;
  } catch (_) { /* fall back to the raw name */ }
  return typeof toolNameOrVerb === 'string' ? toolNameOrVerb : '';
}

function _pageViewWanted(toolName, response) {
  if (!response || typeof response !== 'object' || response.success !== true) return false;
  if (_PAGE_VIEW_EXCLUDED_TOOLS.indexOf(toolName) !== -1) return false;
  if (_PAGE_VIEW_TOOLS.indexOf(toolName) !== -1) return true;
  if (response[_ACTION_NAVIGATED] === true) return true;
  const report = response.change_report;
  if (!report || typeof report !== 'object') return false;
  if (report.url && typeof report.url === 'object' && report.url.changed === true) return true;
  return Array.isArray(report.dialogs_opened) && report.dialogs_opened.length > 0;
}

// Records main-frame commits from before the action runs, so a commit that
// lands before the result arrives is not missed. With a null tabId the last
// few commits of every tab are kept until bindTab picks one (open_tab, and
// navigate when it creates the tab). With newDocumentsOnly, updates within
// the same document (fragment and history-state changes) are not recorded.
function _watchPageViewCommits(tabId, newDocumentsOnly) {
  const events = (typeof chrome !== 'undefined' && chrome.webNavigation) ? chrome.webNavigation : null;
  if (!events || !events.onCommitted || typeof events.onCommitted.addListener !== 'function') return null;
  let boundTab = Number.isFinite(tabId) ? tabId : null;
  let seq = 0;
  let wake = null;
  const byTab = new Map();
  const listeners = [];
  const record = (details, newDocument) => {
    if (!details || details.frameId !== 0 || !Number.isFinite(details.tabId)) return;
    if (boundTab !== null && details.tabId !== boundTab) return;
    let list = byTab.get(details.tabId);
    if (!list) { list = []; byTab.set(details.tabId, list); }
    list.push({ seq: ++seq, url: typeof details.url === 'string' ? details.url : '', newDocument });
    if (list.length > 8) list.shift();
    if (wake) wake();
  };
  const listen = (event, listener) => {
    if (!event || typeof event.addListener !== 'function') return;
    try { event.addListener(listener); listeners.push([event, listener]); } catch (_) { /* best-effort */ }
  };
  listen(events.onCommitted, (details) => record(details, true));
  if (newDocumentsOnly !== true) {
    listen(events.onReferenceFragmentUpdated, (details) => record(details, false));
    listen(events.onHistoryStateUpdated, (details) => record(details, false));
  }
  const find = (accept, afterSeq) => {
    const list = boundTab === null ? null : byTab.get(boundTab);
    if (!list) return null;
    for (const commit of list) {
      if (commit.seq > afterSeq && accept(commit)) return commit;
    }
    return null;
  };
  return {
    bindTab(id) {
      if (boundTab !== null || !Number.isFinite(id)) return;
      boundTab = id;
      for (const key of Array.from(byTab.keys())) {
        if (key !== id) byTab.delete(key);
      }
    },
    lastSeq() {
      const list = boundTab === null ? null : byTab.get(boundTab);
      return list && list.length > 0 ? list[list.length - 1].seq : 0;
    },
    // The last commit recorded for the bound tab ({seq, url}), or null.
    last() {
      const list = boundTab === null ? null : byTab.get(boundTab);
      return list && list.length > 0 ? list[list.length - 1] : null;
    },
    // The first commit after afterSeq that accept() takes, or null at the deadline.
    async waitFor(accept, deadline, afterSeq) {
      for (;;) {
        const hit = find(accept, afterSeq || 0);
        if (hit) return hit;
        const remaining = deadline - Date.now();
        if (remaining <= 0) return null;
        await new Promise((resolve) => {
          const timer = setTimeout(done, remaining);
          function done() { clearTimeout(timer); wake = null; resolve(); }
          wake = done;
        });
      }
    },
    dispose() {
      while (listeners.length > 0) {
        const [event, listener] = listeners.pop();
        try { event.removeListener(listener); } catch (_) { /* best-effort */ }
      }
      if (wake) wake();
    }
  };
}

// Which commit a tool's result has to be followed by before its view is read,
// or null when the result already describes the committed document.
function _pageViewCommitRule(toolName, response) {
  const notBlank = (commit) => !/^about:blank(?:[?#]|$)/i.test(commit.url);
  switch (toolName) {
    case 'refresh': return (commit) => commit.newDocument;
    case 'go_back':
    case 'go_forward': return () => true;
    case 'open_tab':
    case 'navigate': return notBlank;
    case 'search': return response && response.method === 'google-fallback' ? () => true : null;
    default: return null;
  }
}

// Runs in the page's isolated world, so page scripts cannot change what it reads.
function _fsbPageViewProbeInPage() {
  try {
    return { readyState: document.readyState, fsbLoaded: window.__FSB_CONTENT_SCRIPT_LOADED__ === true };
  } catch (_) {
    return null;
  }
}

// Runs in the content script's isolated world, where FSB lives.
function _fsbBuildPageViewInPage() {
  try {
    const fsb = window.FSB;
    if (!fsb || typeof fsb.buildPageView !== 'function') return null;
    const built = fsb.buildPageView();
    return built && typeof built.view === 'string' ? { view: built.view } : null;
  } catch (_) {
    return null;
  }
}

// Resolves when the tab's document has reached DOMContentLoaded (ready), when
// it cannot be scripted (blocked), or at the deadline (neither).
async function _awaitPageViewDocument(tabId, deadline) {
  const events = (typeof chrome !== 'undefined' && chrome.webNavigation) ? chrome.webNavigation : null;
  const dcl = events && events.onDOMContentLoaded && typeof events.onDOMContentLoaded.addListener === 'function'
    ? events.onDOMContentLoaded
    : null;
  let fired = false;
  let wake = null;
  const listener = (details) => {
    if (!details || details.tabId !== tabId || details.frameId !== 0) return;
    fired = true;
    if (wake) wake();
  };
  let listening = false;
  if (dcl) {
    try { dcl.addListener(listener); listening = true; } catch (_) { /* the probe still polls */ }
  }
  try {
    for (;;) {
      fired = false;
      const probe = await _injectProbe(tabId, _fsbPageViewProbeInPage, []);
      const page = probe.ok && probe.result && typeof probe.result === 'object' ? probe.result : null;
      if (page && typeof page.readyState === 'string' && page.readyState !== 'loading') {
        return { ready: true, documentId: probe.documentId || null, fsbLoaded: page.fsbLoaded === true };
      }
      if (!probe.ok && probe.reason !== 'timeout' && probe.reason !== 'no_result') {
        return { ready: false, blocked: true };
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) return { ready: false, blocked: false };
      if (fired) continue;
      await new Promise((resolve) => {
        const timer = setTimeout(done, Math.min(remaining, _PAGE_VIEW_PROBE_INTERVAL_MS));
        function done() { clearTimeout(timer); wake = null; resolve(); }
        wake = done;
      });
    }
  } finally {
    if (listening) {
      try { dcl.removeListener(listener); } catch (_) { /* best-effort */ }
    }
  }
}

// The promise's value, or _PAGE_VIEW_TIMED_OUT if the deadline comes first.
// A rejection resolves to null.
function _pageViewBefore(deadline, promise) {
  let timer = null;
  return Promise.race([
    Promise.resolve(promise).then((value) => value, () => null),
    new Promise((resolve) => { timer = setTimeout(() => resolve(_PAGE_VIEW_TIMED_OUT), Math.max(0, deadline - Date.now())); })
  ]).finally(() => { if (timer !== null) clearTimeout(timer); });
}

// The view is built through _injectProbe, the dispatcher's one isolated-world
// injector: the content script's FSB lives in that world. A build that
// outlasts the injector's timeout counts as the budget running out.
async function _buildPageViewInTab(tabId) {
  const built = await _injectProbe(tabId, _fsbBuildPageViewInPage, []);
  if (built.ok) return built.result;
  return built.reason === 'timeout' ? _PAGE_VIEW_TIMED_OUT : null;
}

// The view text, _PAGE_VIEW_TIMED_OUT, or null when no view can be read.
async function _collectPageView(state, response, tabId, deadline) {
  const toolName = state.toolName;
  const destination = state.params && typeof state.params.url === 'string' ? state.params.url : null;
  if (toolName === 'open_tab' && isRestrictedMcpUrl(destination || 'about:blank')) return null;
  if (toolName === 'navigate' && destination !== null && isRestrictedMcpUrl(destination)) return null;

  let watcher = state.watcher;
  if (watcher) watcher.bindTab(tabId);
  const rule = _pageViewCommitRule(toolName, response);
  if (rule && watcher) {
    const commit = await watcher.waitFor(rule, deadline, 0);
    if (!commit) return _PAGE_VIEW_TIMED_OUT;
  }

  // A navigation still pending (a script redirect, or a result that came
  // before its commit) is waited out as well.
  let tab = await _safeGetTab(tabId);
  if (tab && typeof tab.pendingUrl === 'string' && tab.pendingUrl) {
    if (!watcher) {
      watcher = _watchPageViewCommits(tabId);
      state.watcher = watcher;
      tab = await _safeGetTab(tabId);
    }
    let since = watcher ? watcher.lastSeq() : 0;
    while (tab && typeof tab.pendingUrl === 'string' && tab.pendingUrl) {
      if (!watcher) return _PAGE_VIEW_TIMED_OUT;
      const commit = await watcher.waitFor(() => true, deadline, since);
      if (!commit) return _PAGE_VIEW_TIMED_OUT;
      since = commit.seq;
      tab = await _safeGetTab(tabId);
    }
  }
  if (!tab || isRestrictedMcpUrl(tab.url)) return null;

  const page = await _awaitPageViewDocument(tabId, deadline);
  if (!page.ready) return page.blocked ? null : _PAGE_VIEW_TIMED_OUT;

  // A document with no FSB script is injected without the waits kept for a
  // script whose port may be reconnecting (a page restored from the
  // back/forward cache keeps its script and is never marked).
  if (!page.fsbLoaded && typeof markContentScriptKnownEmpty === 'function') {
    try { markContentScriptKnownEmpty({ tabId, documentId: page.documentId, transitionQualifiers: [] }); }
    catch (_) { /* injection keeps its usual waits */ }
  }
  if (typeof ensureContentScriptInjected === 'function') {
    const injected = await _pageViewBefore(deadline, ensureContentScriptInjected(tabId, 3, { domReady: true }));
    if (injected === _PAGE_VIEW_TIMED_OUT) return _PAGE_VIEW_TIMED_OUT;
    if (injected !== true) return null;
  }
  const built = await _pageViewBefore(deadline, _buildPageViewInTab(tabId));
  if (built === _PAGE_VIEW_TIMED_OUT) return _PAGE_VIEW_TIMED_OUT;
  return built && typeof built.view === 'string' && built.view ? built.view : null;
}

/**
 * Run one MCP action and attach a page view to its result when the page
 * changed in a way the caller cannot predict (see the section comment).
 *
 * @param {Object} ctx
 * @param {string} ctx.toolName - MCP tool name or wire verb
 * @param {number|null} ctx.tabId - target tab when the call names one
 * @param {Object} ctx.params - the call's parameters
 * @param {Function} ctx.execute - async () => response
 * @param {Function} [ctx.resolveTabId] - async () => tab id, for results that carry none
 * @returns {Promise<Object>} the response, with view or view_pending when one applies
 */
async function runActionWithPageView(ctx) {
  const execute = ctx && ctx.execute;
  if (typeof execute !== 'function') {
    return { success: false, error: 'runActionWithPageView requires execute callback' };
  }
  const toolName = _pageViewToolName(ctx.toolName);
  if (_PAGE_VIEW_EXCLUDED_TOOLS.indexOf(toolName) !== -1) return execute();
  const state = {
    toolName,
    params: (ctx.params && typeof ctx.params === 'object') ? ctx.params : {},
    watcher: _PAGE_VIEW_TOOLS.indexOf(toolName) !== -1
      ? _watchPageViewCommits(Number.isFinite(ctx.tabId) ? ctx.tabId : null)
      : null
  };
  try {
    const response = await execute();
    if (!_pageViewWanted(toolName, response)) return response;
    try {
      const deadline = Date.now() + PAGE_VIEW_WAIT_MS;
      let tabId = Number.isFinite(response.tabId) ? response.tabId : (Number.isFinite(ctx.tabId) ? ctx.tabId : null);
      if (tabId === null && typeof ctx.resolveTabId === 'function') {
        const resolved = await _pageViewBefore(deadline, ctx.resolveTabId());
        tabId = Number.isFinite(resolved) ? resolved : null;
      }
      if (tabId === null) return response;
      const view = await _collectPageView(state, response, tabId, deadline);
      if (view === _PAGE_VIEW_TIMED_OUT) response.view_pending = true;
      else if (typeof view === 'string' && view) response.view = view;
      if (response[_ACTION_NAVIGATED] === true) await _refreshNavigatedActionResult(response, tabId);
    } catch (_) { /* a view never changes the action's result */ }
    return response;
  } finally {
    if (state.watcher) state.watcher.dispose();
  }
}

// =============================================================================
// Actions answered by the navigation they started
// =============================================================================
//
// A click or an Enter that starts a navigation often loses its content script
// before the script can answer: the document is replaced and the connection
// closes. On its own a closed connection is an unknown outcome. When the tab
// also navigated after the action was sent (its URL changed, or its main frame
// committed a new document), the action is reported as a success that
// navigated, with the tab's new URL and title, and runActionWithPageView adds
// the view of the new page.
//
// Nothing waits unless the connection closed, and then only while a commit is
// due: a navigation is pending, or the main frame already holds a new document
// whose commit has not been reported yet. That wait ends with the commit or
// after ACTION_NAVIGATION_WAIT_MS. The unknown outcome is returned unchanged
// when the tab shows no navigation, when none commits in that time, and when
// the tab was already navigating as the action was sent, since that navigation
// is not the action's. Reads and sheet fills are never rewritten: their answer
// is their product, which a navigation cannot stand in for.
//
// A click or an Enter can also be answered before its navigation commits. A
// link to a slow page, or a form whose server takes a second to reply, leaves
// the old document in place and unchanged, so its content script answers
// "dispatched, effect not confirmed" while the navigation is still pending.
// That answer is checked the same way: when a navigation is due as the answer
// arrives, its commit is awaited for at most ACTION_LATE_NAVIGATION_WAIT_MS
// and the action is then reported as the navigation. With no navigation due,
// the unknown outcome is returned at once.

const ACTION_NAVIGATION_WAIT_MS = 1000;
const ACTION_LATE_NAVIGATION_WAIT_MS = 3000;
const _LATE_NAVIGATION_TOOLS = Object.freeze(['click', 'press_enter']);

function _actionMayNavigateLate(toolNameOrVerb) {
  let def = null;
  try {
    def = (typeof _mcp_getToolByNameOrVerb === 'function') ? _mcp_getToolByNameOrVerb(toolNameOrVerb) : null;
  } catch (_) { def = null; }
  return !!def && _LATE_NAVIGATION_TOOLS.includes(def.name);
}

function _actionAnswersWithNavigation(toolNameOrVerb) {
  let def = null;
  try {
    def = (typeof _mcp_getToolByNameOrVerb === 'function') ? _mcp_getToolByNameOrVerb(toolNameOrVerb) : null;
  } catch (_) { def = null; }
  return !!def && def._route === 'content' && def._readOnly !== true && def.name !== 'fill_sheet';
}

// The tab with the id of the document in its main frame, or null when the
// tab is gone. documentId is null where the browser does not report one.
async function _readTabDocument(tabId) {
  const events = (typeof chrome !== 'undefined' && chrome.webNavigation) ? chrome.webNavigation : null;
  let frameRead = null;
  if (events && typeof events.getFrame === 'function') {
    try { frameRead = Promise.resolve(events.getFrame({ tabId, frameId: 0 })).then((frame) => frame, () => null); }
    catch (_) { frameRead = null; }
  }
  const [tab, frame] = await Promise.all([_safeGetTab(tabId), frameRead]);
  if (!tab) return null;
  return {
    tab,
    url: typeof tab.url === 'string' ? tab.url : '',
    pending: typeof tab.pendingUrl === 'string' && tab.pendingUrl.length > 0,
    documentId: (frame && typeof frame.documentId === 'string' && frame.documentId) ? frame.documentId : null
  };
}

// The tab once the navigation that followed an action has committed, or null
// when it shows none by the deadline. `before` is the tab as it was when the
// action was sent, with the number of new documents `watcher` had recorded in
// its main frame by then.
async function _awaitActionNavigation(tabId, before, watcher, deadline) {
  if (!before || before.pending) return null;
  for (;;) {
    const seen = watcher ? watcher.lastSeq() : 0;
    const now = await _readTabDocument(tabId);
    if (!now) return null;
    const navigated = seen > before.commits || (before.url !== '' && now.url !== '' && now.url !== before.url);
    if (navigated && !now.pending) return now.tab;
    // A changed document id alone is not taken as a navigation: it only says
    // that a commit is about to be reported.
    const commitDue = now.pending
      || (before.documentId !== null && now.documentId !== null && now.documentId !== before.documentId);
    if (!commitDue || !watcher || Date.now() >= deadline) return navigated ? now.tab : null;
    const commit = await watcher.waitFor(() => true, deadline, seen);
    if (!commit) return navigated ? now.tab : null;
  }
}

// The page view waited for the new document to parse, so the tab now has the
// title the document gave itself and the URL any redirect left it on.
async function _refreshNavigatedActionResult(response, tabId) {
  const tab = await _safeGetTab(tabId);
  if (!tab || typeof tab.url !== 'string' || !tab.url) return;
  response.url = tab.url;
  response.domain = getDomainFromUrl(tab.url);
  response.title = tab.title || '';
}

/**
 * Run one content-script action of a live MCP call. When its connection
 * closes and the tab navigated after the action was sent, the navigation is
 * the answer (see the section comment); every other response is returned as
 * execute() gave it.
 *
 * @param {Object} ctx
 * @param {string} ctx.toolName - MCP tool name or wire verb
 * @param {number} ctx.tabId - the tab the action runs in
 * @param {Function} ctx.execute - async () => response
 * @param {Function} ctx.connectionClosed - () => true once the action was sent
 *   and its connection closed before an answer. A click or an Enter that was
 *   answered with an unknown outcome is checked for a navigation as well.
 * @param {Function} [ctx.watchDispatch] - (callback) => void; the sender calls
 *   callback synchronously just before each attempt to send the message.
 * @returns {Promise<Object>} the response, or a success that names the navigation
 */
async function runActionAcrossNavigation(ctx) {
  const execute = ctx && ctx.execute;
  if (typeof execute !== 'function') {
    return { success: false, error: 'runActionAcrossNavigation requires execute callback' };
  }
  const tabId = Number.isFinite(ctx.tabId) ? ctx.tabId : null;
  if (tabId === null || typeof ctx.connectionClosed !== 'function' || !_actionAnswersWithNavigation(ctx.toolName)) {
    return execute();
  }
  const watcher = _watchPageViewCommits(tabId, true);
  try {
    // Read before the action is sent. A click can start, and even commit, its
    // navigation within a few milliseconds, so a read made alongside the send
    // would already show the new page and hide the navigation.
    let sentFrom = await _readTabDocument(tabId).then(
      (doc) => (doc ? { ...doc, commits: watcher ? watcher.lastSeq() : 0 } : null),
      () => null
    );
    // Delivery can take seconds (injection waits while a tab loads). When the
    // page commits a new document in that time, the action reaches that
    // document, so its commit is where the action started: a navigation the
    // page made on its own before the send is not the action's.
    if (typeof ctx.watchDispatch === 'function' && watcher) {
      ctx.watchDispatch(() => {
        const last = watcher.last();
        if (!sentFrom || !last || last.seq <= sentFrom.commits) return;
        sentFrom = { ...sentFrom, url: last.url, pending: false, documentId: null, commits: last.seq };
      });
    }
    const response = await execute();
    if (!response || typeof response !== 'object' || response.success === true || response.mayHaveExecuted !== true) {
      return response;
    }
    const closed = ctx.connectionClosed() === true;
    // The content script answered, but could not confirm an effect: only a
    // click or an Enter is looked at again, and only for a navigation.
    const answeredUnconfirmed = !closed && response.outcome === 'unknown' && _actionMayNavigateLate(ctx.toolName);
    if (!closed && !answeredUnconfirmed) return response;
    try {
      const wait = closed ? ACTION_NAVIGATION_WAIT_MS : ACTION_LATE_NAVIGATION_WAIT_MS;
      const tab = await _awaitActionNavigation(tabId, sentFrom, watcher, Date.now() + wait);
      if (!tab) return response;
      const navigated = sanitizeSingleTab(_pageViewToolName(ctx.toolName), tab, { hadEffect: true, navigationTriggered: true });
      Object.defineProperty(navigated, _ACTION_NAVIGATED, { value: true });
      return navigated;
    } catch (_) {
      return response;
    }
  } finally {
    if (watcher) watcher.dispose();
  }
}

const _mcp_dispatcher_exports = {
  dispatchMcpToolRoute,
  dispatchMcpMessageRoute,
  hasMcpToolRoute,
  hasMcpMessageRoute,
  getMcpRouteContracts,
  buildRestrictedMcpResponse,
  MCP_NAVIGATION_RECOVERY_TOOLS,
  createMcpRouteError,
  MCP_PHASE199_TOOL_ROUTES,
  MCP_PHASE199_MESSAGE_ROUTES,
  MCP_PHASE199_EXCLUDED_BACKGROUND_TOOLS,
  // Phase 238: agent identity route handlers exported for unit-test access.
  handleAgentRegisterRoute,
  handleAgentReleaseRoute,
  handleAgentStatusRoute,
  // Phase 245: change_report harvest wrap-around + toggle accessors (test-only).
  wrapWithChangeReport,
  // Page views on action results.
  runActionWithPageView,
  PAGE_VIEW_WAIT_MS,
  // Actions answered by the navigation they started.
  runActionAcrossNavigation,
  ACTION_NAVIGATION_WAIT_MS,
  ACTION_LATE_NAVIGATION_WAIT_MS,
  _getChangeReportsEnabled,
  _setChangeReportsEnabledForTest,
  // Phase 69 same-call expect helpers (test-only accessors).
  _injectProbe,
  _resolveExpectSpec,
  _watchMainFrameCommit,
  // Telemetry client-label extraction (regression guard against the
  // bridge-object-as-client leak that recorded every event as 'unknown').
  extractMcpClientLabel,
  // Connection-scoped fallback resolver + cache reset (regression guard
  // against the non-action message route 'unknown' leak: agent:register,
  // mcp:get-tabs, mcp:get-dom, mcp:get-diagnostics, mcp:read-page).
  resolveMcpClientLabel,
  clearLastKnownMcpClientLabel,
  _peekLastKnownMcpClientLabel,
  // Quick task 260524-7n9 -- storage key that mirrors the per-agent
  // client-label cache to chrome.storage.session so popup + sidepanel
  // surfaces (different contexts from the SW where _agentClientLabelCache
  // lives) can read it and render "owned by <ClientName>" in the chip.
  FSB_AGENT_CLIENT_LABELS_KEY,
  // Phase 66 call timing (test-only)
  readDispatcherCallStamp,
  buildDispatcherCallTiming,
  // Phase 66.1 settings routes and their write lock (test access).
  handleGetSettingsMessageRoute,
  handleSetSettingMessageRoute,
  _withSettingsWriteLock,
  // Phase 66.1 D-19 recording sanitizers (test access).
  sanitizeMcpMessageRequestForRecording,
  sanitizeMcpMessageResponseForRecording,
  // Extension pages are never an MCP target (test access).
  isMcpExtensionPageTarget
};

if (typeof globalThis !== 'undefined') {
  globalThis.fsbMcpToolDispatcher = _mcp_dispatcher_exports;
  globalThis.dispatchMcpToolRoute = dispatchMcpToolRoute;
  globalThis.dispatchMcpMessageRoute = dispatchMcpMessageRoute;
  globalThis.hasMcpToolRoute = hasMcpToolRoute;
  globalThis.hasMcpMessageRoute = hasMcpMessageRoute;
  globalThis.getMcpRouteContracts = getMcpRouteContracts;
  globalThis.buildRestrictedMcpResponse = buildRestrictedMcpResponse;
  globalThis.MCP_NAVIGATION_RECOVERY_TOOLS = MCP_NAVIGATION_RECOVERY_TOOLS;
  globalThis.createMcpRouteError = createMcpRouteError;
  // Phase 245: expose harvest wrapper to mcp-bridge-client.js (which runs in
  // the same SW global scope) so action-tool dispatch can opt into the
  // change_report wrap-around without a circular import.
  globalThis.wrapWithChangeReport = wrapWithChangeReport;
  // The bridge client runs each MCP action call through this to attach page views.
  globalThis.runActionWithPageView = runActionWithPageView;
  // The bridge client sends each content-script action of a live call through this.
  globalThis.runActionAcrossNavigation = runActionAcrossNavigation;
  // Surface the connection-scoped client-label cache reset so the bridge
  // client can clear it on every fresh _ws.onopen (different MCP client
  // attaching on the same port must not inherit the prior client's label).
  globalThis.clearLastKnownMcpClientLabel = clearLastKnownMcpClientLabel;
  // 260707-7id review fix: the bridge-level session tap
  // (MCPBridgeClient._recordMcpSessionAction) resolves the canonical MCP
  // client label the same way the dispatcher hooks do.
  globalThis.resolveMcpClientLabel = resolveMcpClientLabel;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _mcp_dispatcher_exports;
}
