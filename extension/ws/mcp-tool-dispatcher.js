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

// Adaptive waits (#223), on unless chrome.storage.local.fsbMcpFastWaits is
// false. An action answers once the page has been quiet for a moment and the
// requests it started have ended, where it otherwise waits a fixed window
// (wrapWithChangeReport), and a navigation waits for its page to load. On by
// default since agents did 14 of 14 navigating tasks with it (2026-12-24);
// the stored false is the way back, with no UI.
let fsbMcpFastWaits = true;
try {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local
      && typeof chrome.storage.local.get === 'function') {
    chrome.storage.local.get('fsbMcpFastWaits', (data) => {
      try { fsbMcpFastWaits = !(data && data.fsbMcpFastWaits === false); } catch (_e) { /* best-effort */ }
    });
    if (chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
      chrome.storage.onChanged.addListener((changes, area) => {
        try {
          if (area === 'local' && changes && Object.prototype.hasOwnProperty.call(changes, 'fsbMcpFastWaits')) {
            fsbMcpFastWaits = changes.fsbMcpFastWaits.newValue !== false;
          }
        } catch (_e) { /* listener best-effort */ }
      });
    }
  }
} catch (_e) { /* chrome.storage unavailable in test harness; default stays on */ }

function _getFastWaits() { return fsbMcpFastWaits; }
function _setFastWaitsForTest(v) { fsbMcpFastWaits = v === true; }

// Frames (#223), off unless chrome.storage.local.fsbMcpFrames is true. The
// page outline and read_page then read the frames of a page too, and an
// action can name an element inside one by its ref (f12e7). FSB's content
// scripts are put into a frame the first time it is read. Off by default: it
// changes what a result holds, which is switched on for everyone only with
// numbers from real agents, and it runs FSB's scripts in documents that have
// not had them before.
let fsbMcpFrames = false;
try {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local
      && typeof chrome.storage.local.get === 'function') {
    chrome.storage.local.get('fsbMcpFrames', (data) => {
      try { fsbMcpFrames = !!(data && data.fsbMcpFrames === true); } catch (_e) { /* best-effort */ }
    });
    if (chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
      chrome.storage.onChanged.addListener((changes, area) => {
        try {
          if (area === 'local' && changes && Object.prototype.hasOwnProperty.call(changes, 'fsbMcpFrames')) {
            fsbMcpFrames = changes.fsbMcpFrames.newValue === true;
          }
        } catch (_e) { /* listener best-effort */ }
      });
    }
  }
} catch (_e) { /* chrome.storage unavailable in test harness; default stays off */ }

function _getFrames() { return fsbMcpFrames; }
function _setFramesForTest(v) { fsbMcpFrames = v === true; }

// The page in results (#195, #223), off unless
// chrome.storage.local.fsbMcpPageInResults is true. A call that changes the
// page then answers with the page's outline, or with the lines of it that
// changed, in `page` (fsbPageForResult), and a navigation waits for its page
// to load. Off by default for the same reason: it adds to every result, and
// whether it saves more reads than it costs is for real agents to show.
let fsbMcpPageInResults = false;
try {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local
      && typeof chrome.storage.local.get === 'function') {
    chrome.storage.local.get('fsbMcpPageInResults', (data) => {
      try { fsbMcpPageInResults = !!(data && data.fsbMcpPageInResults === true); } catch (_e) { /* best-effort */ }
    });
    if (chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
      chrome.storage.onChanged.addListener((changes, area) => {
        try {
          if (area === 'local' && changes && Object.prototype.hasOwnProperty.call(changes, 'fsbMcpPageInResults')) {
            fsbMcpPageInResults = changes.fsbMcpPageInResults.newValue === true;
          }
        } catch (_e) { /* listener best-effort */ }
      });
    }
  }
} catch (_e) { /* chrome.storage unavailable in test harness; default stays off */ }

function _getPageInResults() { return fsbMcpPageInResults; }
function _setPageInResultsForTest(v) { fsbMcpPageInResults = v === true; }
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
// so the bar on the page (background.js fsbHeadsUpForeignOwner) still knows the
// canonical MCP client name after the worker restarts.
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
  // so the frozen INV-01 registry hash never moves. Typed RECIPE_* reasons surface verbatim, with a
  // recovery hint (withRecipeRecoveryHint) that errors.ts shows as the next action.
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

// What Chrome says when a tab or a window is gone, or when it has no window
// to open a tab in. Each entry is the start of the browser's own message.
const MCP_TAB_GONE_MESSAGES = [
  'No tab with id',                  // chrome.tabs.get, update and remove
  'No tab with given id',            // chrome.debugger
  'No window with id',               // chrome.windows.update
  'No current window',               // chrome.tabs.create with no window open
  'Browser windows not allowed'      // ... and none may be opened
];
// Safari's wording: "Invalid call to tabs.get(). Tab not found.",
// "Invalid call to tabs.remove(). Tab '5' was not found." and
// "Invalid call to windows.update(). Window not found."
const MCP_SAFARI_TAB_GONE = /^Invalid call to (?:tabs|windows)\.\w+\(\)\. (?:Tab|Window)(?: '\d+' was)? not found\b/;
// What Chrome says of a URL it will not open.
const MCP_URL_REFUSED_MESSAGES = [
  'Invalid url',                           // not a URL at all
  'JavaScript URLs are not allowed',       // javascript:
  'Cannot navigate to ',                   // devtools://, chrome-untrusted://, file:// without file access
  "I'm sorry. I'm afraid I can't do that." // chrome://crash and the like
];
// Safari: "... The 'url' value is invalid, because it cannot be a JavaScript URL."
const MCP_SAFARI_URL_REFUSED = /The 'url' value is invalid, because /;

// The code for a failure the browser reported, read from the browser's own
// message: the tab or window is gone (tab_unavailable), the URL was refused
// (mcp_route_invalid_params), or anything else (tool_failed).
function mcpBrowserFailureCode(message) {
  const text = typeof message === 'string' ? message : '';
  if (MCP_TAB_GONE_MESSAGES.some((start) => text.startsWith(start)) || MCP_SAFARI_TAB_GONE.test(text)) {
    return 'tab_unavailable';
  }
  if (MCP_URL_REFUSED_MESSAGES.some((start) => text.startsWith(start)) || MCP_SAFARI_URL_REFUSED.test(text)) {
    return 'mcp_route_invalid_params';
  }
  return 'tool_failed';
}

// The next step for each of those codes. An MCP server that does not know a
// code shows this hint as it is.
const MCP_TOOL_FAILURE_HINTS = {
  tab_unavailable: 'Call list_tabs to see the tabs you have, or open_tab to open a new one. If the browser has no window open, ask the user to open one first.',
  mcp_route_invalid_params: 'Pass a full http:// or https:// URL that the browser can open.',
  navigation_failed: 'Check the URL, then call the tool again.',
  tool_failed: 'Retry once. If it fails the same way, tell the user what the error says.'
};

// A tool that failed in the browser. The result says that the tool failed,
// shows the browser's own message, and carries the code that message stands
// for, or extra.errorCode when the caller knows better.
function createMcpToolFailure(tool, routeFamily, error, extra = {}) {
  const message = (error && error.message) || String(error);
  const errorCode = extra.errorCode || mcpBrowserFailureCode(message);
  return createMcpRouteError(tool, routeFamily, MCP_TOOL_FAILURE_HINTS[errorCode] || MCP_ROUTE_RECOVERY_HINT, {
    ...extra,
    errorCode,
    error: `${tool} failed: ${message}`
  });
}

// The debugger's answer to DOM.setFileInputFiles while the browser's "Allow
// access to file URLs" setting is off for FSB:
// {"code":-32000,"message":"Not allowed"}. The setting is on the extension's
// Details page, and is off for an extension installed from the store.
// executeUploadFile (background/cdp-tools.js) puts "upload_file failed: " before the
// answer. The message must be that answer and nothing else: other failures
// quote the caller's selector, and a selector can hold the same words.
const MCP_FILE_ACCESS_REFUSED = /^upload_file failed: \{\s*"code"\s*:\s*-?\d+\s*,\s*"message"\s*:\s*"Not allowed"\s*\}$/;

// upload_file did not set the file. `result` is what executeUploadFile
// (background/cdp-tools.js) answered: its own code is kept when it has one, and its
// message decides the code otherwise.
function createMcpUploadFailure(result) {
  const error = (result && typeof result.error === 'string' && result.error) || 'upload_file failed';
  const fail = (errorCode, recoveryHint, extra = {}) => createMcpRouteError('upload_file', 'browser', recoveryHint, {
    errorCode,
    error,
    reason: result && result.reason,
    ...extra
  });
  if (result && typeof result.code === 'string' && result.code) {
    return fail(result.code, MCP_ROUTE_RECOVERY_HINT);
  }
  if (MCP_FILE_ACCESS_REFUSED.test(error)) {
    return fail('upload_not_allowed',
      'Ask the user to open the browser\'s extensions page (chrome://extensions), choose Details under FSB, and turn on "Allow access to file URLs". Then call upload_file again.',
      { error: 'upload_file failed: the browser refused to set the file ("Not allowed"). Its "Allow access to file URLs" setting is off for FSB, so a retry cannot work until the user turns it on.' });
  }
  // The selector or the path was refused before the browser was asked.
  if (/^upload_file (?:requires|blocked)\b/.test(error)) {
    return fail('mcp_route_invalid_params', 'Pass a selector for the file input and the absolute path of a file that FSB may upload.');
  }
  if (mcpBrowserFailureCode(error.replace(/^upload_file failed: /, '')) === 'tab_unavailable') {
    return fail('tab_unavailable', MCP_TOOL_FAILURE_HINTS.tab_unavailable);
  }
  const said = error.startsWith('upload_file ') ? {} : { error: `upload_file failed: ${error}` };
  if (/no element matched selector|selector did not resolve/.test(error)) {
    return fail('tool_failed',
      'Check with read_page or get_dom_snapshot that the selector names an <input type="file">, or an element that holds one, then retry.',
      said);
  }
  return fail('tool_failed', MCP_TOOL_FAILURE_HINTS.tool_failed, said);
}

// get_page_snapshot's page did not give what was asked. The page's own code
// is kept when its answer has one (PAGE_UNRESPONSIVE, TAB_HIDDEN,
// restricted_active_tab); without one the tool failed.
function createMcpSnapshotFailure(answer, fallback) {
  const message = (answer && typeof answer.error === 'string' && answer.error) || fallback;
  const own = answer && (answer.errorCode || answer.code);
  if (typeof own !== 'string' || !own) {
    return createMcpToolFailure('get_page_snapshot', 'read-only', { message }, { errorCode: 'tool_failed' });
  }
  return createMcpRouteError('get_page_snapshot', 'read-only', MCP_ROUTE_RECOVERY_HINT, { errorCode: own, error: message });
}

// While FSB's vault sheet asks the user on a tab (a PIN, a login), nothing
// may click, type or take a screenshot there: the refusal
// (vault_sheet_open) from vault/vault-fill.js sheetGuard, or null.
function vaultSheetRefusal(tabId, tool, readOnly) {
  const vaultFill = typeof globalThis !== 'undefined' ? globalThis.fsbVaultFill : null;
  if (!vaultFill || typeof vaultFill.sheetGuard !== 'function' || !Number.isFinite(tabId)) return null;
  return vaultFill.sheetGuard(tabId, tool, readOnly === true);
}

// While a JavaScript dialog blocks a tab's page, a call that reaches the page
// would wait on it: the refusal (DIALOG_OPEN) from utils/dialog-watch.js, or
// null.
function dialogRefusal(tabId, tool) {
  const watch = typeof globalThis !== 'undefined' ? globalThis.FsbDialogWatch : null;
  if (!watch || typeof watch.refusal !== 'function' || !Number.isFinite(tabId)) return null;
  return watch.refusal(tabId, tool);
}

// Watches a tab for a dialog while a navigation FSB started waits: opened
// resolves with the dialog, until dispose().
function watchTabDialogs(tabId) {
  const watch = typeof globalThis !== 'undefined' ? globalThis.FsbDialogWatch : null;
  if (!watch || !watch.onOpened || typeof watch.blockedNavigation !== 'function') return null;
  let listener;
  const opened = new Promise((resolve) => {
    listener = (openedTabId, dialog) => { if (openedTabId === tabId) resolve(dialog); };
    watch.onOpened.addListener(listener);
  });
  return { opened, dispose: () => watch.onOpened.removeListener(listener) };
}

function hasOpenDialog(tabId) {
  const watch = typeof globalThis !== 'undefined' ? globalThis.FsbDialogWatch : null;
  return !!watch && typeof watch.current === 'function' && !!watch.current(tabId);
}

// What `work` resolves to, or null as soon as a dialog opens on the tab: its
// page then answers nothing until the dialog is answered.
function unlessDialogOpens(tabId, work) {
  const dialogs = watchTabDialogs(tabId);
  if (!dialogs) return work;
  return Promise.race([work, dialogs.opened.then(() => null)]).finally(dialogs.dispose);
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

// origin 'opened' marks a tab the agent created itself; when the agent
// leaves, the tab becomes an orphan other agents may close or take over.
async function bindClaimedTabOrError({ tool, tabId, agentId, origin }) {
  if (!agentId || !Number.isFinite(tabId)
      || typeof globalThis === 'undefined'
      || !globalThis.fsbAgentRegistryInstance
      || typeof globalThis.fsbAgentRegistryInstance.bindTab !== 'function') {
    return null;
  }
  try {
    const bindResult = origin
      ? await globalThis.fsbAgentRegistryInstance.bindTab(agentId, tabId, { origin })
      : await globalThis.fsbAgentRegistryInstance.bindTab(agentId, tabId);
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

// Taking over an orphan (a tab an agent opened and then left): the tab must
// sit in the agent's pinned window, as every tab it holds does, or each later
// call on it would fail the gate's cross_window check. The refusal, or null.
async function orphanAdoptionRefusal({ tabId, agentId }) {
  const reg = (typeof globalThis !== 'undefined') ? globalThis.fsbAgentRegistryInstance : null;
  if (!reg || typeof reg.isOrphanTab !== 'function' || !reg.isOrphanTab(tabId)) return null;
  const pinnedWindowId = typeof reg.getAgentWindowId === 'function' ? reg.getAgentWindowId(agentId) : null;
  if (!Number.isFinite(pinnedWindowId)) return null;
  let tab = null;
  try { tab = await chrome.tabs.get(tabId); } catch (_error) { return null; }
  if (tab && Number.isFinite(tab.windowId) && tab.windowId !== pinnedWindowId) {
    return createMcpOwnershipError('TAB_OUT_OF_SCOPE', { tabId, reason: 'cross_window' });
  }
  return null;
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
    } else if (!ownerAgentId && tool === 'close_tab'
        && typeof reg.isOrphanTab === 'function' && reg.isOrphanTab(tabId)) {
      // An orphan, a tab an agent opened and then left: any agent may close
      // it. handleCloseTabRoute reserves it before closing. The user's own
      // tabs are never orphans, so close_tab still refuses them.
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
// mapping into chrome.storage.session, so the bar on the page can say which
// client works in a tab instead of "agent_<hex>".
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

async function dispatchMcpToolRoute({ tool, params = {}, client = null, tab = null, payload = {} }) {
  const route = MCP_PHASE199_TOOL_ROUTES[tool];
  if (!route) {
    return createMcpRouteError(tool, 'tool', MCP_ROUTE_RECOVERY_HINT);
  }

  if (typeof route.handler !== 'function') {
    return createMcpRouteError(tool, route.routeFamily, MCP_ROUTE_RECOVERY_HINT);
  }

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
        globalThis.fsbMcpSessionRecorder.recordTaskOutcome({ tool, params, payload, response });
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
  _mcpLapCall(payload, 'readGate');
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
              : Object.assign({}, readRouteInspection.recordContext || {}, { routeFamily: route.routeFamily })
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
  const blockedByDialog = dialogRefusal(resolved.tabId, 'capture_screenshot');
  if (blockedByDialog) return blockedByDialog;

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

  // With adaptive waits the default 250 ms wait before the picture ends as
  // soon as the page is at rest.
  if (fsbMcpFastWaits === true) return engine.capture(payload, resolved.tabId, { adaptiveSettle: true });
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
  const restrictedProtocols = ['chrome://', 'chrome-extension://', 'moz-extension://', 'safari-web-extension://', 'edge://', 'about:', 'file://'];
  return restrictedProtocols.some(protocol => url.startsWith(protocol));
}

// MCP agents automate web pages, never an extension's own pages: a click in
// FSB's Control Panel would change settings (or grant consent) around the
// settings tool's rules. chrome.tabs.create/update resolve a relative URL
// against the extension's origin ('ui/control_panel.html' opens the Control
// Panel), so a target is judged by the URL Chrome would actually open.
const MCP_EXTENSION_PAGE_ERROR = 'Extension pages cannot be opened or driven over MCP. '
  + 'Use the settings tool to read or change FSB settings, and a full https:// URL to open a web page.';

// The URLs a target may be read as: as sent, which is how Chrome resolves
// it (the URL parser strips the same ASCII spaces Chrome does), and
// trimmed. trim() also strips Unicode spaces (U+00A0, U+FEFF, U+3000) the
// parser keeps: " https://x/../ui/control_panel.html" reads as https
// once trimmed, yet Chrome, finding no scheme in it, resolves it against
// the extension's root. A target is judged by both.
function resolveMcpTargetUrls(raw) {
  // A blank URL names no page: open_tab falls back to about:blank, and a tab
  // that has not committed yet reports url '' beside its pendingUrl. Resolved
  // against the base it would read as the extension's own root.
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  let base = 'chrome-extension://invalid/';
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
      base = chrome.runtime.getURL('');
    }
  } catch (_e) { /* keep the placeholder base: relative input still resolves to an extension page */ }
  const resolved = [];
  for (const form of [raw, raw.trim()]) {
    try {
      resolved.push(new URL(form, base));
    } catch (_e) { /* a form that does not parse opens nothing */ }
  }
  return resolved;
}

// An extension's own pages, as Chrome, Safari and Firefox spell their scheme.
const MCP_EXTENSION_PAGE_PROTOCOLS = ['chrome-extension:', 'safari-web-extension:', 'moz-extension:'];

function isMcpExtensionPageTarget(raw) {
  return resolveMcpTargetUrls(raw).some((resolved) => MCP_EXTENSION_PAGE_PROTOCOLS.includes(resolved.protocol));
}

function refuseMcpExtensionPage(tool, url) {
  const page = resolveMcpTargetUrls(url).find((resolved) => MCP_EXTENSION_PAGE_PROTOCOLS.includes(resolved.protocol));
  return buildRestrictedMcpResponse({
    currentUrl: typeof url === 'string' ? url : '',
    pageType: getPageTypeDescriptionForMcp(page ? page.href : (typeof url === 'string' ? url : '')),
    tool,
    error: MCP_EXTENSION_PAGE_ERROR
  });
}

function getPageTypeDescriptionForMcp(url) {
  if (!url) return 'Restricted page';
  if (url.startsWith('chrome://')) return 'Chrome internal page';
  if (url.startsWith('chrome-extension://')) return 'Chrome extension page';
  if (url.startsWith('safari-web-extension://')) return 'Safari extension page';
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

// A tab's title without the sign FSB puts before it in Safari (content/tab-glow.js).
function titleOfTab(tab) {
  const platform = globalThis.FsbPlatform;
  return (platform?.pageTitle ? platform.pageTitle(tab?.title) : tab?.title) || '';
}

function sanitizeTab(tab) {
  return {
    id: tab?.id ?? null,
    title: titleOfTab(tab) || 'Untitled Tab',
    isActive: Boolean(tab?.active),
    domain: getDomainFromUrl(tab?.url),
    windowId: tab?.windowId ?? null
  };
}

// Native input requires either a visibility lease or the active tab of the focused window.
async function describeTabVisibility(tab) {
  let foreground = false;
  if (tab?.active && Number.isInteger(tab.windowId)) {
    try {
      const win = await chrome.windows.get(tab.windowId);
      foreground = win.focused === true && typeof win.state === 'string' && win.state !== 'minimized';
    } catch (_) { /* Window state can change while selecting a tab. */ }
  }
  const rendersInBackground = globalThis.FsbVisibilityLease?.isHeld?.(tab?.id) === true;
  const described = { foreground, rendersInBackground };
  if (!foreground && !rendersInBackground) {
    described.note = tab?.active
      ? 'Foreground access is unconfirmed. Use switch_tab with active:true for native input and capture.'
      : 'This tab is in the background and its page is hidden: content that renders only while visible will be missing, and screenshots and native input need switch_tab with active:true.';
  }
  return described;
}

function sanitizeSingleTab(tool, tab, extra = {}) {
  // A tab that is still loading keeps its destination in pendingUrl, while its
  // url and title describe the page it is leaving (about:blank for a tab just
  // opened). Such a tab reports the destination, no title, and that it is loading.
  const loading = !!tab?.pendingUrl && tab.pendingUrl !== tab.url;
  const url = loading ? tab.pendingUrl : (tab?.url || tab?.pendingUrl || '');
  return {
    success: true,
    tool,
    tabId: tab?.id ?? null,
    url,
    domain: getDomainFromUrl(url),
    title: loading ? '' : titleOfTab(tab),
    ...(loading ? { status: 'loading' } : {}),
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
    dialogs_opened: response.dialog ? [{ type: response.dialog.type, text: response.dialog.message }] : [],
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

// `beforeRequest` runs once the page being left answers and the debugger session
// is there, right before the navigation is asked for.
async function navigateTabAndWaitForCommit(tabId, url, beforeRequest = null) {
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
  // "Leave site?" holds the navigation until it is answered, which FSB leaves
  // to the agent (utils/dialog-watch.js).
  listen(globalThis.FsbDialogWatch?.onOpened, (openedTabId, dialog) => {
    if (openedTabId === tabId) finish(globalThis.FsbDialogWatch.blockedNavigation('navigate', tabId, dialog));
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
      if (typeof beforeRequest === 'function') {
        try { await beforeRequest(); } catch (_error) { /* a watch is optional */ }
        if (settled) return;
      }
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

function navigationFailure(result) {
  if (result.error !== 'The browser is shutting down.') return result;
  return {
    ...result,
    errorCode: 'BROWSER_NOT_CONNECTED',
    outcome: 'unknown',
    mayHaveExecuted: true,
    retryable: false,
    recoveryHint: 'Reconnect the same browser profile and check whether navigation completed before retrying.'
  };
}

async function handleNavigateRoute({ params, client, tab }) {
  const { agentId } = params || {};
  // Phase 240: agentId now load-bearing for the bindTab D-08 site below.
  if (!params?.url || typeof params.url !== 'string') {
    return createMcpInvalidParamsError('navigate', 'navigate requires url');
  }
  if (isMcpExtensionPageTarget(params.url)) return refuseMcpExtensionPage('navigate', params.url);

  // Opened before the navigation is asked for, so no event of the new page is
  // missed (wait_until), and closed however the call ends.
  let loadWatch = null;
  try {
    getChromeTabsApi();
    const targetTabId = Number.isFinite(params.tabId)
      ? params.tabId
      : (tab && Number.isFinite(tab.id) ? tab.id : null);

    if (targetTabId === null) {
      const { tab: createdTab, bindResult } = await createMcpControlledTab({
        tool: 'navigate', url: params.url, active: false, agentId,
        beforeNavigate: (tabId) => {
          loadWatch = watchTabLoad(tabId);
          return _fsbWatchPageRequests(loadWatch, params);
        }
      });
      if (bindResult && bindResult.success === false) return bindResult;
      const extra = (bindResult && bindResult.ownershipToken)
        ? { ownershipToken: bindResult.ownershipToken }
        : {};
      if (createdTab && Number.isFinite(createdTab.id)) {
        await showUserStartedAgentTab(agentId, createdTab.id);
        const pageWait = await _fsbAwaitPageLoad(createdTab.id, params, loadWatch, { tool: 'navigate', awaitCommit: true });
        if (pageWait) {
          return sanitizeSingleTab('navigate', (await _safeGetTab(createdTab.id)) || createdTab, { ...extra, ...pageWait });
        }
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

    // Taking over an orphan binds it before the navigation, so the commit is
    // the agent's own (not a user navigation that would hand the tab to the
    // user) and no close_tab can remove the tab mid-navigation.
    const navigationRegistry = globalThis.fsbAgentRegistryInstance;
    if (navigationRegistry
        && typeof navigationRegistry.isOrphanTab === 'function'
        && navigationRegistry.isOrphanTab(targetTabId)) {
      const outOfScope = await orphanAdoptionRefusal({ tabId: targetTabId, agentId });
      if (outOfScope) return outOfScope;
      const adopted = await bindClaimedTabOrError({ tool: 'navigate', tabId: targetTabId, agentId });
      if (adopted && adopted.success === false) return adopted;
    }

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
    if (_fsbPageWaitFor(params) !== 'commit') loadWatch = watchTabLoad(targetTabId);
    const navigation = await navigateTabAndWaitForCommit(targetTabId, params.url,
      () => _fsbWatchPageRequests(loadWatch, params));
    if (!navigation.success) return navigationFailure(navigation);
    let updatedTab = navigation.tab;
    await showUserStartedAgentTab(agentId, targetTabId);

    // Phase 240 D-08: bindTab on the navigated tab BEFORE returning success
    // so the originating agent owns the tab; the freshly minted ownershipToken
    // threads back through sanitizeSingleTab so AgentScope can capture it.
    let bindResult = await bindClaimedTabOrError({ tool: 'navigate', tabId: targetTabId, agentId });
    if (bindResult && bindResult.success === false) return bindResult;
    const extra = (bindResult && bindResult.ownershipToken)
      ? { ownershipToken: bindResult.ownershipToken }
      : {};
    if (navigation.recovered) extra.recovered = true;
    const pageWait = await _fsbAwaitPageLoad(targetTabId, params, loadWatch, { tool: 'navigate' });
    if (pageWait) {
      // The page as it is now: its title, and its URL after any redirect.
      updatedTab = (await _safeGetTab(targetTabId)) || updatedTab;
      Object.assign(extra, pageWait);
    }
    return sanitizeSingleTab('navigate', { ...updatedTab, id: targetTabId, url: updatedTab?.url || params.url }, extra);
  } catch (error) {
    // The code says what the browser reported, as for the tab tools.
    // mcpErrorCode: the first tab's navigation was refused (createMcpControlledTab).
    const message = (error && error.message) || String(error);
    const errorCode = (error && error.mcpErrorCode) || mcpBrowserFailureCode(message);
    return navigationFailure(createMcpRouteError('navigate', 'browser',
      MCP_TOOL_FAILURE_HINTS[errorCode] || MCP_ROUTE_RECOVERY_HINT, { error: message, errorCode }));
  } finally {
    if (loadWatch) loadWatch.dispose();
  }
}

// go_back and go_forward wait this long for the tab to report the step;
// refresh waits for the reloaded document as long as navigate waits for its
// destination.
const HISTORY_STEP_WAIT_MS = 2000;
const RELOAD_COMMIT_WAIT_MS = 10000;

function _stampAgentNavigation(tabId) {
  try {
    if (typeof globalThis !== 'undefined'
        && globalThis.fsbAgentRegistryInstance
        && typeof globalThis.fsbAgentRegistryInstance.stampAgentNavigation === 'function') {
      globalThis.fsbAgentRegistryInstance.stampAgentNavigation(tabId);
    }
  } catch (_e) { /* best-effort */ }
}

// Runs in the page: one step through the tab's own history, when there is an
// entry on that side. history.length counts the entries on both sides, so it
// cannot tell the first or last entry by itself. The Navigation API lists
// this frame's same-origin entries; when it lists every entry of the history,
// its canGoBack and canGoForward are exact. With cross-origin or frame entries
// it lists fewer, and a history of more than one entry takes the step as
// before: history.back() at the first entry then does nothing, and the caller
// reports a step the tab never confirmed.
// Returns { length, stepped }.
function _fsbHistoryStepInPage(step) {
  const length = window.history.length;
  let stepped = length > 1;
  const nav = window.navigation;
  if (nav && typeof nav.entries === 'function') {
    try {
      if (nav.entries().length === length) stepped = step < 0 ? nav.canGoBack === true : nav.canGoForward === true;
    } catch (_) { /* history.length decides */ }
  }
  if (stepped) {
    if (step < 0) window.history.back();
    else window.history.forward();
  }
  return { length, stepped };
}

function _fsbPageAnswersInPage() {
  return true;
}

// One step back or forward through a tab's history. Chrome's own Back and
// Forward (tabs.goBack / goForward) pass over entries that were added without
// a user gesture, which is how FSB's navigate and click add them: they refuse
// when every entry on that side is such an entry, and otherwise jump past
// them, so go_forward from a tab's first entry can land on its last page.
// The step therefore goes through the debugger's list of the tab's entries
// when FSB holds a session on the tab: exactly one entry, and the list says
// exactly when there is none on that side. Without a session Chrome's own
// Back or Forward runs, and where it refuses, history.back() or
// history.forward() in the page takes the step.
// Resolves to { moved: true } or { noEntry: true }.
async function _stepThroughHistory(tool, tabId) {
  const back = tool === 'go_back';
  const sessions = globalThis.FsbDebuggerSessions;
  if (sessions && typeof sessions.isReady === 'function' && sessions.isReady(tabId)
      && chrome.debugger && typeof chrome.debugger.sendCommand === 'function') {
    try {
      const history = await chrome.debugger.sendCommand({ tabId }, 'Page.getNavigationHistory');
      const entries = history && Array.isArray(history.entries) ? history.entries : null;
      if (entries && Number.isInteger(history.currentIndex)) {
        const target = entries[history.currentIndex + (back ? -1 : 1)];
        if (!target) return { noEntry: true };
        await chrome.debugger.sendCommand({ tabId }, 'Page.navigateToHistoryEntry', { entryId: target.id });
        return { moved: true };
      }
    } catch (_) { /* Chrome's own Back and Forward below */ }
  }
  let refusal;
  try {
    await (back ? chrome.tabs.goBack(tabId) : chrome.tabs.goForward(tabId));
    return { moved: true };
  } catch (error) {
    refusal = error;
  }
  _stampAgentNavigation(tabId);
  const inPage = await _injectFn(tabId, _fsbHistoryStepInPage, [back ? -1 : 1]);
  if (!inPage || typeof inPage.stepped !== 'boolean') {
    const reason = refusal && refusal.message ? refusal.message : String(refusal);
    throw new Error(`Chrome could not go ${back ? 'back' : 'forward'} in this tab (${reason}), and the page's own history could not be reached.`);
  }
  return inPage.stepped ? { moved: true } : { noEntry: true };
}

// go_back and go_forward for the built-in autopilot (ai/tool-executor.js): the
// same step, until the tab reports it. The autopilot's loop then waits for the
// page, and for the user when the page asks "Leave site?" (ai/loop-tools.js).
// Resolves to { noEntry: true }, or to { moved: true, reported } where
// reported is false when the tab told of no change within two seconds.
async function fsbStepThroughHistory(tool, tabId) {
  const watcher = watchTabCommits(tabId);
  const dialogs = watchTabDialogs(tabId);
  const step = (async () => {
    const taken = await _stepThroughHistory(tool, tabId);
    if (taken.noEntry) return taken;
    const reported = watcher ? await watcher.waitFor(() => true, Date.now() + HISTORY_STEP_WAIT_MS, 0) : true;
    return { moved: true, reported: !!reported };
  })();
  // Left behind when a dialog opens first.
  step.catch(() => {});
  try {
    return await (dialogs ? Promise.race([step, dialogs.opened.then(() => ({ moved: true, reported: true }))]) : step);
  } finally {
    if (watcher) watcher.dispose();
    if (dialogs) dialogs.dispose();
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
    _stampAgentNavigation(targetTabId);
    // Watch from before the call: a step can commit before the call returns.
    const watcher = watchTabCommits(targetTabId);
    // "Leave site?" holds the step until it is answered, which FSB leaves to
    // the agent (utils/dialog-watch.js); so does Page.navigateToHistoryEntry.
    const dialogs = watchTabDialogs(targetTabId);
    const unlessDialog = (work) => (dialogs
      ? Promise.race([work, dialogs.opened.then((dialog) => ({ blockedByDialog: dialog }))])
      : work);
    const blockedBy = (value) => (value && typeof value === 'object' && value.blockedByDialog) || null;
    let note = null;
    try {
      if (tool === 'refresh') {
        // tabs.reload resolves once the reload is requested, before the page
        // reloads, so the result waits for the new document.
        const reloaded = await unlessDialog(chrome.tabs.reload(targetTabId).then(() => (watcher
          ? watcher.waitFor((commit) => commit.newDocument, Date.now() + RELOAD_COMMIT_WAIT_MS, 0)
          : true)));
        if (blockedBy(reloaded)) return globalThis.FsbDialogWatch.blockedNavigation(tool, targetTabId, blockedBy(reloaded));
        if (!reloaded) {
          return {
            success: false, errorCode: 'PAGE_UNRESPONSIVE', tool, tabId: targetTabId,
            outcome: 'unknown', mayHaveExecuted: true, retryable: false,
            error: 'The reload did not commit before its deadline. Use navigate or close_tab to recover the tab.'
          };
        }
      } else {
        const step = await unlessDialog(_stepThroughHistory(tool, targetTabId));
        if (blockedBy(step)) return globalThis.FsbDialogWatch.blockedNavigation(tool, targetTabId, blockedBy(step));
        if (step.noEntry) {
          return {
            success: false, errorCode: 'navigation_unavailable', tool, tabId: targetTabId,
            error: tool === 'go_back'
              ? "There is no earlier page in this tab's history."
              : "There is no later page in this tab's history.",
            recoveryHint: 'Use navigate with the URL of the page you want.'
          };
        }
        const reported = watcher ? await unlessDialog(watcher.waitFor(() => true, Date.now() + HISTORY_STEP_WAIT_MS, 0)) : true;
        if (blockedBy(reported)) return globalThis.FsbDialogWatch.blockedNavigation(tool, targetTabId, blockedBy(reported));
        if (!reported) {
          // No new document, fragment or history-state change. A page that
          // still answers may have handled the step itself; one that does not
          // answer is stuck.
          if (await _injectFn(targetTabId, _fsbPageAnswersInPage, []) !== true) {
            return {
              success: false, errorCode: 'PAGE_UNRESPONSIVE', tool, tabId: targetTabId,
              outcome: 'unknown', mayHaveExecuted: true, retryable: false,
              error: 'The tab did not report the history step, and its page does not answer. Use navigate or close_tab to recover the tab.'
            };
          }
          note = 'The tab did not report a history change within 2 seconds, though its page answers. Read the page to see where it is before acting on it.';
        }
      }
    } finally {
      if (watcher) watcher.dispose();
      if (dialogs) dialogs.dispose();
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
    // A step the tab did not report moved to no page there is to wait for.
    const pageWait = note ? null : await _fsbAwaitPageLoad(targetTabId, params, null, { tool });
    // The page the tab shows now, as navigate reports it.
    const tab = await _safeGetTab(targetTabId);
    return sanitizeSingleTab(tool, tab || { id: targetTabId }, {
      ...(bindResult && bindResult.ownershipToken ? { ownershipToken: bindResult.ownershipToken } : {}),
      ...(note ? { note } : {}),
      ...(pageWait || {})
    });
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
    return {
      success: true,
      status: 'no_history',
      resultingUrl: preUrl,
      historyDepth: prechecked ? historyDepth : 1,
      tabId: targetTabId,
      tool: 'back'
    };
  }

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
  return response;
}

async function createMcpControlledTab({ tool, url = 'about:blank', active = false, agentId, beforeNavigate = null }) {
  const sessions = globalThis.FsbDebuggerSessions;
  const tab = await chrome.tabs.create({ url: sessions ? 'about:blank' : url, active });
  const bindResult = await bindClaimedTabOrError({ tool, tabId: tab?.id, agentId, origin: 'opened' });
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
  if (url !== 'about:blank' && typeof beforeNavigate === 'function') {
    try { await beforeNavigate(tab.id); } catch (_error) { /* a watch is optional */ }
  }
  if (url === 'about:blank') return { tab, bindResult };
  let updated;
  try {
    updated = await chrome.tabs.update(tab.id, { url });
  } catch (error) {
    // The browser refused the navigation. The tab was opened only for it, so
    // the tab is closed and the agent's hold on it released; its debugger
    // session ends with it. A tab that will not close stays the agent's, to
    // close later.
    const closed = await chrome.tabs.remove(tab.id).then(() => true, () => false);
    if (closed) {
      try { await globalThis.fsbAgentRegistryInstance?.releaseTab?.(tab.id); }
      catch (_error) { /* chrome.tabs.onRemoved also clears the registry */ }
    }
    // A URL the browser will not open is the caller's to correct. Any other
    // refusal is a navigation that did not happen.
    const failure = error && typeof error === 'object' ? error : new Error(String(error));
    const code = mcpBrowserFailureCode(failure.message);
    failure.mcpErrorCode = code === 'tool_failed' ? 'navigation_failed' : code;
    throw failure;
  }
  return { tab: updated, bindResult };
}

async function handleOpenTabRoute({ params }) {
  const { agentId } = params || {};
  if (params && typeof params.url === 'string' && isMcpExtensionPageTarget(params.url)) {
    return refuseMcpExtensionPage('open_tab', params.url);
  }
  // Opened before the navigation is asked for, so none of its events is
  // missed, and closed however the call ends.
  let loadWatch = null;
  // Phase 240: agentId now load-bearing for the bindTab D-08 site below.
  try {
    getChromeTabsApi();
    // Phase 246 D-05: default to background; explicit active:true required to
    // steal focus. This eliminates the "open_tab steals user focus mid-task"
    // multi-agent UX bug. The bindTab + ownershipToken contract (D-08) below
    // is preserved byte-for-byte.
    const { tab, bindResult } = await createMcpControlledTab({
      tool: 'open_tab', url: params.url || 'about:blank', active: params.active === true, agentId,
      beforeNavigate: (tabId) => {
        loadWatch = watchTabLoad(tabId);
        return _fsbWatchPageRequests(loadWatch, params);
      }
    });
    if (bindResult?.success === false) return bindResult;
    if (Number.isFinite(tab?.id)) await showUserStartedAgentTab(agentId, tab.id);
    const pageWait = Number.isFinite(tab?.id) && params.url && params.url !== 'about:blank'
      ? await _fsbAwaitPageLoad(tab.id, params, loadWatch, { tool: 'open_tab', awaitCommit: true })
      : null;
    const current = await _safeGetTab(tab?.id);
    const extra = (bindResult && bindResult.ownershipToken)
      ? { ownershipToken: bindResult.ownershipToken }
      : {};
    if (pageWait) Object.assign(extra, pageWait);
    const visibility = await describeTabVisibility(current || { id: tab?.id });
    // Both notes hold for a page that opened a dialog in a background tab.
    if (extra.note && visibility.note) extra.note = `${extra.note} ${visibility.note}`;
    return attachOpenTabChangeReport(sanitizeSingleTab('open_tab', current || tab, { ...visibility, ...extra }), params);
  } catch (error) {
    // mcpErrorCode: the new tab's navigation was refused (createMcpControlledTab).
    const refused = error && error.mcpErrorCode;
    return createMcpToolFailure('open_tab', 'browser', error, refused ? { errorCode: refused, url: params.url } : {});
  } finally {
    if (loadWatch) loadWatch.dispose();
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
    return createMcpUploadFailure(result);
  } catch (error) {
    return createMcpUploadFailure({ error: `upload_file failed: ${error.message || String(error)}` });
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
    const outOfScope = await orphanAdoptionRefusal({ tabId: params.tabId, agentId });
    if (outOfScope) return outOfScope;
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
    // The working tab of a run the user started always comes forward, even when the
    // agent did not ask for it. No-op for ordinary MCP clients.
    if (!forceForeground) await showUserStartedAgentTab(agentId, params.tabId);

    // The selected tab starts rendering now, not at its first action.
    try { await globalThis.FsbDebuggerSessions?.retain?.(params.tabId); }
    catch (_error) { /* the tab is driven hidden, as before */ }
    tab = await chrome.tabs.get(params.tabId);

    const extra = (bindResult && bindResult.ownershipToken)
      ? { ownershipToken: bindResult.ownershipToken }
      : {};
    return sanitizeSingleTab('switch_tab', tab, { tabId: params.tabId, previousTabId, ...await describeTabVisibility(tab), ...extra });
  } catch (error) {
    return createMcpToolFailure('switch_tab', 'browser', error, { tabId: params.tabId });
  }
}

// close_tab leaves the active tab alone unless the call says allow_active:true.
// The refusal, or null when the close may go ahead. The bridge asks the same
// before it answers a "Leave site?" dialog for the close (utils/dialog-watch.js).
function closeTabRefusal(tabId, tab, params) {
  if (!(tab && tab.active === true) || (params && params.allow_active === true)) return null;
  return createMcpRouteError('close_tab', 'browser', 'Pass allow_active:true only if you intentionally want to close the active tab.', {
    errorCode: 'active_tab_close_rejected',
    tabId,
    error: 'close_tab refused to close the active tab without allow_active:true'
  });
}

async function handleCloseTabRoute({ params }) {
  const tabId = params && Number.isFinite(params.tabId) ? params.tabId : null;
  if (!Number.isFinite(tabId)) {
    return createMcpInvalidParamsError('close_tab', 'close_tab requires numeric tabId');
  }

  // A tab the caller does not hold may be closed only when it is an orphan,
  // and only once reserved: the reservation stops another agent from taking
  // the tab over while it closes, and fails for a tab the user has since
  // brought forward or navigated.
  const reg = (typeof globalThis !== 'undefined') ? globalThis.fsbAgentRegistryInstance : null;
  const agentId = params && typeof params.agentId === 'string' ? params.agentId : null;
  let orphanClaimed = false;
  if (agentId && reg
      && typeof reg.isOrphanTab === 'function'
      && typeof reg.claimOrphanForClose === 'function'
      && getRegistryOwner(reg, tabId) !== agentId) {
    try { orphanClaimed = (await reg.claimOrphanForClose(tabId, agentId)) === true; }
    catch (_error) { orphanClaimed = false; }
    if (!orphanClaimed) {
      return createMcpOwnershipError('TAB_NOT_OWNED', {
        ownerAgentId: getRegistryOwner(reg, tabId),
        requestedTabId: tabId,
        requestingAgentId: agentId
      });
    }
  }

  try {
    getChromeTabsApi();
    const tab = await chrome.tabs.get(tabId);
    const refused = closeTabRefusal(tabId, tab, params);
    if (refused) return refused;

    // Closing the active tab makes Chrome bring a neighbour forward, often an
    // orphan beside it. Noted first, so background.js does not take that for
    // the user choosing the orphan, whichever browser event comes first.
    if (tab && tab.active === true
        && typeof globalThis !== 'undefined'
        && typeof globalThis.fsbNoteTabClosingInWindow === 'function') {
      try { globalThis.fsbNoteTabClosingInWindow(tab.windowId); } catch (_error) { /* best-effort */ }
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
    return createMcpToolFailure('close_tab', 'browser', error, { tabId });
  } finally {
    if (orphanClaimed && typeof reg.releaseOrphanCloseClaim === 'function') {
      try { reg.releaseOrphanCloseClaim(tabId, agentId); } catch (_error) { /* memory only */ }
    }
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

    // Orphans: tabs an agent opened and then left. They are listed apart, so
    // tabs, totalTabs and activeTabId still describe only the caller's own
    // tabs. Any agent may close an orphan, or take it over with switch_tab or
    // navigate. The field is present only when there is one.
    let orphanTabs = [];
    if (typeof reg.listOrphanTabs === 'function') {
      const orphanIds = reg.listOrphanTabs().map((row) => row && row.tabId).filter(Number.isFinite);
      const resolvedOrphans = (await Promise.all(orphanIds.map(async (tabId) => {
        try { return await chrome.tabs.get(tabId); }
        catch (_error) { return null; }
      }))).filter((tab) => tab && tab.incognito !== true);
      const visibleOrphans = params?.currentWindowOnly === true
        ? (activeTab ? resolvedOrphans.filter((tab) => tab.windowId === activeTab.windowId) : [])
        : resolvedOrphans;
      orphanTabs = visibleOrphans.map(sanitizeTab);
    }
    return {
      success: true,
      tool: 'list_tabs',
      tabs: sanitizedTabs,
      activeTabId: activeTab && visibleIds.has(activeTab.id) ? activeTab.id : null,
      totalTabs: sanitizedTabs.length,
      ...(orphanTabs.length > 0 ? { orphanTabs } : {})
    };
  } catch (error) {
    return createMcpToolFailure('list_tabs', 'browser', error);
  }
}

async function handleExecuteJsRoute({ payload } = {}) {
  const { agentId } = payload || {};
  // Phase 240 will validate agent_id; Phase 238 deliberately ignores it.
  void agentId;
  return createMcpRouteError('execute_js', 'browser', MCP_ROUTE_RECOVERY_HINT, { error: 'execute_js remains handled by the bridge client direct scripting path' });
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
      success: Boolean(result.success),
      ...(result.error ? { error: boundedString(result.error, 500) } : {})
    }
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
  return sanitized;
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
  const legacy = isLegacyOrMissingMcpAgent(agentId);
  return new Map(Array.from(sessions).filter(([, session]) =>
    session && !session.isTerminating && (legacy || session.agentId === agentId)
    && (session.status === 'running'
      || (session.isReplay && (session.status === 'replaying' || session.status === 'replay_paused')))
  ));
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

async function handleTriggerToolMessageRoute({ type, payload = {}, route, client = null }) {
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
  let gatePayload = normalizedPayload;
  // A trigger that names no tab watches the agent's own tab, as the other
  // tools do: the only tab it owns, or the selected one of several. A tab the
  // call does name keeps the handling it had.
  if (toolName === 'trigger'
      && requestPayload.tabId == null
      && requestPayload.tab_id == null
      && requestPayload.target_tab_id == null
      && typeof globalThis !== 'undefined'
      && typeof globalThis.resolveAgentTabOrError === 'function') {
    const resolved = await globalThis.resolveAgentTabOrError(normalizedPayload.agentId || null, normalizedPayload, client);
    if (!resolved || resolved.success === false || !Number.isFinite(resolved.tabId)) {
      const code = resolved && resolved.code ? resolved.code : 'NO_OWNED_TAB';
      return {
        success: false,
        error: code,
        errorCode: code,
        ...(resolved || {})
      };
    }
    normalizedPayload.tabId = resolved.tabId;
    normalizedPayload.target_tab_id = resolved.tabId;
    // A legacy surface's active tab is not one it owns, so its gate stays the
    // agent check it always had.
    if (resolved.skipGate === true) gatePayload = { ...normalizedPayload, tabId: undefined };
  }
  const gateResult = checkOwnershipGate({
    tool: toolName,
    params: gatePayload,
    payload: gatePayload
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

// Hands the tab a task was typed in to a freshly registered delegated agent,
// so it continues in the user's tab instead of opening a new one. Every refusal
// returns null, leaving the agent owning nothing -- i.e. today's open_tab flow.
const fsbDelegatedAgentIds = new Set();
const FSB_DELEGATED_AGENT_LIMIT = 64;

// Did the user start this run on a page? Only those may take focus: an
// API-provider autopilot run (a legacy:* surface agent) or a delegated CLI run.
// Ordinary MCP clients keep the Phase 246 D-05 background default.
//
// The registry is consulted rather than trusting in-memory state, because the service
// worker can be evicted between agent:register and the first tab action.
function isUserStartedAgent(agentId) {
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

// The user watches such a run live, so the tab it is working in is brought to
// the front. Best-effort: a failure here never fails the tool call.
// Foreground-audit note: this is the one foreground path outside the per-tool
// _forceForeground opt-in. It is scoped to runs the user started themselves;
// ordinary MCP clients never reach chrome.tabs.update({ active: true }) here.
async function showUserStartedAgentTab(agentId, tabId) {
  const userStarted = isUserStartedAgent(agentId);
  let outcome = 'skipped_not_user_started';
  if (userStarted && Number.isFinite(tabId)) {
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
  } else if (userStarted) {
    outcome = 'skipped_bad_tab_id';
  }
  if (typeof automationLogger !== 'undefined') {
    automationLogger.info('Tab activation for a run the user started', {
      phase: 'user-run-activation',
      agentId: typeof agentId === 'string' ? agentId.slice(0, 12) : null,
      tabId: Number.isFinite(tabId) ? tabId : null,
      userStarted: userStarted,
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
    await globalThis.fsbTaskTokens?.openDelegation(delegationId,'unknown',agentId);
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
  // A released agent's triggers stop with it, as they do when its connection's
  // grace runs out (agent-registry.js _fireStagedRelease).
  if (released
      && globalThis.FsbTriggerLifecycle
      && typeof globalThis.FsbTriggerLifecycle.handleTriggerOwnerReleased === 'function') {
    try {
      const cleanup = globalThis.FsbTriggerLifecycle.handleTriggerOwnerReleased(agentId);
      if (cleanup && typeof cleanup.catch === 'function') cleanup.catch(() => {});
    } catch (_error) { /* best-effort */ }
  }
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
  // A worker that has just started may not have read the policy yet.
  await globalThis.FsbEnterpriseMode?.ready;
  if (globalThis.FsbPlatform?.caps?.runTask === false) return globalThis.FsbPlatform.runTaskUnavailable();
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

  const sessionId = payload?.sessionId || sessions.keys().next().value;
  const session = sessions.get(sessionId);
  if (!session) {
    if (payload?.sessionId) {
      const owner = getActiveSessionsMap().get(sessionId);
      if (!owner || (!isLegacyOrMissingMcpAgent(agentId) && owner.agentId !== agentId)) {
        return createMcpOwnershipError('TAB_NOT_OWNED', { requestingAgentId: agentId || null, sessionId });
      }
    }
    return {
      success: false,
      errorCode: 'session_not_found',
      tool: 'stop_task',
      routeFamily: 'autopilot',
      error: 'No active automation session to stop',
      recoveryHint: 'Use get_task_status to confirm whether a session is running before calling stop_task.'
    };
  }

  const tab = Number.isFinite(session.tabId) ? { id: session.tabId } : await getActiveTabFromClient(client).catch(() => null);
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
  const blockedByDialog = dialogRefusal(resolved.tabId, 'get_page_snapshot');
  if (blockedByDialog) return blockedByDialog;

  const charBudget = boundedPositiveInt(payload?.charBudget, 12000, 32000);
  const maxElements = boundedPositiveInt(payload?.maxElements, 80, 250);
  // format: "outline", or any of the parameters only the outline has, asks
  // for the page as one line per element (content/dom-analysis.js buildOutline).
  const outlineOptions = _fsbOutlineOptions(payload);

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
    if (outlineOptions) {
      const readFrames = fsbMcpFrames === true;
      // With the page in results every outline notes the page's text, so
      // that the next result can say which text is new.
      if (fsbMcpPageInResults === true) outlineOptions.texts = true;
      let outline = await sendToContentScript(resolved.tabId, {
        action: 'getOutline',
        options: readFrames ? { ...outlineOptions, frames: true } : outlineOptions
      });
      // With frames read, each frame's own outline goes under its line.
      if (readFrames && outline && outline.success && typeof outline.outline === 'string') {
        outline = await fsbOutlineWithFrames(resolved.tabId, outline, outlineOptions);
      }
      if (outline && outline.success && typeof outline.outline === 'string') {
        return {
          success: true,
          tool: 'get_page_snapshot',
          format: 'outline',
          snapshot: outline.outline,
          elementCount: outline.elementCount || 0,
          ...(typeof outline.truncated === 'boolean' ? { truncated: outline.truncated } : {}),
          ...(typeof outline.totalElements === 'number' ? { totalElements: outline.totalElements } : {}),
          ...(outline.framesRead > 0 ? { framesRead: outline.framesRead } : {}),
          ...(outline.framesSkipped ? { framesSkipped: outline.framesSkipped } : {}),
          ...(typeof outline.note === 'string' && outline.note ? { note: outline.note } : {}),
          url: tab.url || '',
          tabId: resolved.tabId
        };
      }
      if (outline && outline.refused === 'within' && typeof outline.error === 'string') {
        // The caller named an element the page does not have: its own
        // argument to correct, not a route that failed.
        return {
          success: false,
          tool: 'get_page_snapshot',
          errorCode: 'element_not_found',
          selector: outlineOptions.within,
          error: outline.error,
          recoveryHint: 'Pass within a ref from an outline of this page, or a CSS selector the page has. An outline without within lists the page.'
        };
      }
      return createMcpSnapshotFailure(outline, 'Outline unavailable');
    }
    const response = await sendToContentScript(resolved.tabId, {
      action: 'getMarkdownSnapshot',
      // With the page in results the page also notes how it stands, for the
      // diff in the next action's result.
      options: { charBudget, maxElements, ...(fsbMcpPageInResults === true ? { baseline: true } : {}) }
    });
    if (response && response.success && response.markdownSnapshot) {
      const elementCount = response.elementCount || 0;
      // The snapshot keeps a fixed number of elements. When the page has
      // more, say so and how to reach the rest; the tool has no parameter
      // that raises the limit.
      const notes = [];
      if (response.truncated === true) {
        notes.push(`The snapshot lists ${elementCount} of the ${response.totalElements} interactive elements on the page. To reach the rest, scroll and take another snapshot, or use CSS selectors.`);
      }
      if (typeof response.note === 'string' && response.note) notes.push(response.note);
      return {
        success: true,
        tool: 'get_page_snapshot',
        snapshot: response.markdownSnapshot,
        elementCount,
        ...(typeof response.truncated === 'boolean' ? { truncated: response.truncated } : {}),
        ...(typeof response.totalElements === 'number' ? { totalElements: response.totalElements } : {}),
        ...(response.framesSkipped ? { framesSkipped: response.framesSkipped } : {}),
        ...(notes.length > 0 ? { note: notes.join(' ') } : {}),
        url: tab.url || '',
        tabId: resolved.tabId
      };
    }
    return createMcpSnapshotFailure(response, 'Snapshot unavailable');
  } catch (error) {
    return createMcpToolFailure('get_page_snapshot', 'read-only', error);
  }
}

// What a get_page_snapshot call asks of the outline, or null for the markdown
// snapshot: format "outline", or a parameter only the outline has.
function _fsbOutlineOptions(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const find = typeof p.find === 'string' && p.find.trim() ? p.find.trim().slice(0, 200) : null;
  const within = typeof p.within === 'string' && p.within.trim() ? p.within.trim().slice(0, 500) : null;
  const maxItems = Number.isFinite(p.max_items) && p.max_items >= 1 ? Math.floor(p.max_items) : null;
  const scope = p.scope === 'all' || p.scope === 'main' ? p.scope : null;
  const asked = p.format === 'outline' || find || within || maxItems !== null || scope
    || p.diff === true || p.links === true;
  if (!asked || p.format === 'markdown') return null;
  return {
    ...(find ? { find } : {}),
    ...(within ? { within } : {}),
    ...(maxItems !== null ? { maxItems } : {}),
    ...(scope ? { scope } : {}),
    ...(p.diff === true ? { diff: true } : {}),
    ...(p.links === true ? { links: true } : {})
  };
}

// ---------------------------------------------------------------------------
// Frames (#223, behind fsbMcpFrames)
// ---------------------------------------------------------------------------
//
// A frame is a document of its own, often from another site, with its own
// copy of FSB's content scripts. The background finds the tab's frames
// (webNavigation.getAllFrames), puts the scripts into one the first time it
// is read, and talks to it by its frame id. That id is in every ref of the
// frame, f12e7 for element e7 of frame 12, so an action finds its frame
// without anything remembered here: a worker that was stopped and started
// again routes the ref the same way.

const FSB_FRAME_LIMIT = 8;        // frames one answer reads
const FSB_FRAME_DEPTH = 3;        // frames inside frames
const FSB_FRAME_ITEMS = 40;       // elements listed for one frame
const FSB_FRAME_TEXT = 8000;      // characters read_page takes from one frame
const FSB_FRAME_MIN_SIDE = 20;    // smaller is a tracking pixel or a helper
const FSB_FRAME_READ_MS = 3000;
const FSB_FRAME_ACTION_MS = 12000;

// "f12e7" is element e7 of the tab's frame 12; "f12" is the frame.
function fsbParseFrameRef(value) {
  const match = typeof value === 'string' ? /^f(\d+)(e\d+)?$/i.exec(value.trim()) : null;
  return match ? { frameId: Number(match[1]), ref: match[2] ? match[2].toLowerCase() : null } : null;
}

const FSB_FRAME_NEW_OUTLINE_HINT = 'Take a new outline (get_page_snapshot with format: "outline") and use the refs it lists.';

function _fsbFrameFailure(errorCode, error, extra) {
  return { success: false, errorCode, error, recoveryHint: FSB_FRAME_NEW_OUTLINE_HINT, ...(extra || {}) };
}

function _fsbFrameGone(error) {
  const reason = String((error && error.message) || error || '');
  return _fsbFrameFailure('FRAME_GONE', /no frame with id|no tab with id/i.test(reason)
    ? 'This frame is no longer on the page.'
    : `The frame left before it answered (${reason}).`);
}

// One message to the content script of one frame. Never throws.
//
// A read (inject, the default) puts FSB's content scripts into a frame that
// has none and asks again. An action (inject: false) is sent once, and only
// to a frame that has them: its ref came from an outline of the frame's
// document, so a frame without the scripts has loaded another document since
// and the ref names nothing there.
//
// A failure with mayHaveRun: true may have reached the frame; one without it
// did not.
async function fsbSendToFrame(tabId, frameId, message, options) {
  const waitMs = options && Number.isFinite(options.waitMs) ? options.waitMs : FSB_FRAME_READ_MS;
  const inject = !(options && options.inject === false);
  const reasonOf = (error) => String((error && error.message) || error || '');
  // Resolves { answer }, { absent } (no script in the frame took it),
  // { empty } (taken, or not, and nothing said) or { failure }.
  const send = () => new Promise((resolve) => {
    const timer = setTimeout(() => resolve({
      failure: _fsbFrameFailure('FRAME_UNRESPONSIVE', 'The frame did not answer in time.', { mayHaveRun: true })
    }), waitMs);
    Promise.resolve()
      .then(() => chrome.tabs.sendMessage(tabId, { ...message, _fsbFrame: true }, { frameId }))
      .then((answer) => {
        clearTimeout(timer);
        resolve(answer && typeof answer === 'object' ? { answer } : { empty: true });
      }, (error) => {
        clearTimeout(timer);
        const reason = reasonOf(error);
        if (/receiving end does not exist|could not establish connection/i.test(reason)) resolve({ absent: true });
        else if (/no frame with id|no tab with id/i.test(reason)) resolve({ failure: _fsbFrameGone(error) });
        // The channel closed under a script that had the message.
        else resolve({ failure: { ..._fsbFrameGone(error), mayHaveRun: true } });
      });
  });
  const first = await send();
  if (first.answer) return first.answer;
  if (first.failure) return first.failure;
  if (!inject) {
    return first.absent
      ? _fsbFrameFailure('FRAME_GONE', 'The frame has loaded another document since the outline, or has left the page.')
      : _fsbFrameFailure('FRAME_UNRESPONSIVE', 'The frame answered with nothing.', { mayHaveRun: true });
  }
  // A frame without the scripts (in some browsers it answers with nothing
  // where others say there is no receiver) gets them, and is asked again.
  const files = typeof CONTENT_SCRIPT_FILES !== 'undefined' && Array.isArray(CONTENT_SCRIPT_FILES) ? CONTENT_SCRIPT_FILES : null;
  if (!files || !chrome.scripting || typeof chrome.scripting.executeScript !== 'function') {
    return _fsbFrameFailure('FRAME_UNREACHABLE', 'FSB cannot run in this frame.');
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] }, files, world: 'ISOLATED', injectImmediately: true
    });
  } catch (error) {
    if (/no frame with id|no tab with id/i.test(reasonOf(error))) return _fsbFrameGone(error);
    return _fsbFrameFailure('FRAME_UNREACHABLE', `FSB cannot run in this frame: ${reasonOf(error)}`);
  }
  const second = await send();
  if (second.answer) return second.answer;
  if (second.failure) return second.failure;
  return second.absent
    ? _fsbFrameFailure('FRAME_UNREACHABLE', 'FSB did not start in this frame.')
    : _fsbFrameFailure('FRAME_UNRESPONSIVE', 'The frame answered with nothing.');
}

// The frames directly inside one frame of a tab: [{ frameId, url, index,
// width, height }]. index is the frame's place among its parent's frames,
// which the frame works out itself (parent[i] === window, a comparison a
// page from another site may make). That place is how a frame line of an
// outline, which names it too, is matched to a frame id. -1 when unknown.
async function fsbChildFrames(tabId, parentFrameId) {
  if (!chrome.webNavigation || typeof chrome.webNavigation.getAllFrames !== 'function') return [];
  let all;
  try { all = await chrome.webNavigation.getAllFrames({ tabId }); } catch (_error) { return []; }
  const children = (all || []).filter((frame) => frame && frame.parentFrameId === parentFrameId && frame.errorOccurred !== true);
  if (children.length === 0 || !chrome.scripting || typeof chrome.scripting.executeScript !== 'function') return [];
  const probe = () => {
    let index = -1;
    try {
      for (let i = 0; i < parent.length; i++) {
        if (parent[i] === window) { index = i; break; }
      }
    } catch (_error) { index = -1; }
    return { index, width: window.innerWidth, height: window.innerHeight };
  };
  const ask = (frameIds) => chrome.scripting.executeScript({
    target: { tabId, frameIds }, world: 'ISOLATED', injectImmediately: true, func: probe
  });
  let answers = [];
  try {
    answers = await ask(children.map((frame) => frame.frameId));
  } catch (_error) {
    // One frame no script may enter fails the whole call: ask each alone.
    const each = await Promise.all(children.map((frame) => ask([frame.frameId]).catch(() => [])));
    answers = each.flat();
  }
  const byFrame = new Map();
  for (const answer of answers || []) {
    if (answer && Number.isFinite(answer.frameId) && answer.result) byFrame.set(answer.frameId, answer.result);
  }
  return children.map((frame) => {
    const found = byFrame.get(frame.frameId) || {};
    return {
      frameId: frame.frameId,
      url: typeof frame.url === 'string' ? frame.url : '',
      index: Number.isInteger(found.index) ? found.index : -1,
      width: Number(found.width) || 0,
      height: Number(found.height) || 0,
      reachable: byFrame.has(frame.frameId)
    };
  });
}

// The page's outline with each frame's own outline under the frame's line:
//
//   - frame "Card details" [f12]
//     - textbox "Card number" [f12e1]
//     - frame "Receipt" [f14]
//       - button "Print" [f14e1]
//
// answer is the top document's (content/dom-analysis.js buildOutline with
// frames: true): its frame lines end in [frame:N], N the frame's place among
// the document's frames, and answer.frames lists them. Returns the answer
// with the text put together and the counts summed. A frame that cannot be
// read keeps its line, marked "(not read)".
async function fsbOutlineWithFrames(tabId, answer, options) {
  const state = { read: 0, notRead: 0 };
  try {
    const nested = await _fsbNestFrames(tabId, 0, answer, options || {}, state, 1);
    // find and diff end in a sentence when the page's own document has
    // nothing to list ("> Nothing on the page matches ..."). With a match or
    // a change inside a frame that sentence is no longer true of the page.
    const own = Number(answer.elementCount) || 0;
    if ((answer.mode === 'find' || answer.mode === 'diff') && own === 0 && nested.elementCount > 0) {
      const said = nested.lines.findIndex((line) => /^> (No element (.+ )?changed since the last outline\.|Nothing (on the page|inside that element) matches )/.test(line));
      if (said >= 0) nested.lines.splice(said, 1);
    }
    return {
      ...answer,
      outline: nested.lines.join('\n'),
      elementCount: nested.elementCount,
      totalElements: nested.totalElements,
      truncated: nested.elementCount < nested.totalElements,
      framesRead: state.read,
      ...(state.notRead > 0 ? { framesSkipped: { count: state.notRead } } : {})
    };
  } catch (_error) {
    // The page's own outline is still good without its frames.
    return {
      ...answer,
      outline: String(answer.outline).replace(/ \[frame:-?\d+\]$/gm, ' (not read)'),
      framesRead: 0
    };
  }
}

async function _fsbNestFrames(tabId, parentFrameId, answer, options, state, depth) {
  const lines = String(answer.outline || '').split('\n');
  let elementCount = Number(answer.elementCount) || 0;
  let totalElements = Number(answer.totalElements) || 0;
  const named = Array.isArray(answer.frames) ? answer.frames : [];
  const done = () => ({ lines, elementCount, totalElements });
  // A frame the document could not place among its window's frames (one
  // inside a shadow root) is already marked by the document itself.
  state.notRead += lines.filter((line) => /^- frame\b.* \(not read\)$/.test(line)).length;
  if (named.length === 0) return done();
  const children = depth <= FSB_FRAME_DEPTH ? await fsbChildFrames(tabId, parentFrameId) : [];
  const listsAll = !(options.find || options.diff === true);
  for (const frame of named) {
    const label = `frame${frame.name ? ` "${frame.name}"` : ''}`;
    const placeholder = `- ${label} [frame:${frame.index}]`;
    const at = frame.placed ? lines.indexOf(placeholder) : -1;
    const notRead = () => {
      state.notRead++;
      if (at >= 0) lines[at] = `- ${label} (not read)`;
    };
    const child = children.find((candidate) => candidate.index === frame.index);
    if (!child || state.read >= FSB_FRAME_LIMIT) { notRead(); continue; }
    const asked = Number(options.maxItems);
    const inner = await fsbSendToFrame(tabId, child.frameId, {
      action: 'getOutline',
      options: {
        asFrame: true,
        refPrefix: `f${child.frameId}`,
        frames: true,
        maxItems: Number.isFinite(asked) && asked >= 1 ? Math.min(asked, FSB_FRAME_ITEMS) : FSB_FRAME_ITEMS,
        ...(options.find ? { find: options.find } : {}),
        ...(options.diff === true ? { diff: true } : {}),
        ...(options.links === true ? { links: true } : {}),
        ...(options.texts === true ? { texts: true } : {})
      }
    });
    if (!inner || inner.success !== true || typeof inner.outline !== 'string') { notRead(); continue; }
    state.read++;
    const nested = await _fsbNestFrames(tabId, child.frameId, inner, options, state, depth + 1);
    // find and diff head their lists with a sentence of their own, which the
    // page's answer has already said for the page.
    let body = nested.lines.filter((line) => (listsAll ? line.trim() !== '' : /^\s*[-+~] /.test(line)));
    // In a diff "- " marks an element that is gone. A frame that had given
    // no outline (it loaded another document) answers with all it has, and
    // those lines are new; the frame's own line is neither new nor gone.
    const inDiff = options.diff === true && !frame.placed;
    if (inDiff && inner.mode !== 'diff') body = body.map((line) => line.replace(/^(\s*)- /, '$1+ '));
    const block = [`${inDiff ? '~' : '-'} ${label} [f${child.frameId}]`, ...body.map((line) => `  ${line}`)];
    if (at >= 0) lines.splice(at, 1, ...block);
    else if (body.length > 0) lines.push(...block);
    elementCount += nested.elementCount;
    totalElements += nested.totalElements;
  }
  return done();
}

// What read_page adds for the frames of a page: the text of each, under a
// heading that names the frame. Returns { text, framesRead, framesSkipped }.
async function fsbReadFrames(tabId, params) {
  const state = { read: 0, skipped: 0, parts: [] };
  const walk = async (parentFrameId, depth) => {
    for (const child of await fsbChildFrames(tabId, parentFrameId)) {
      if (child.reachable && (child.width < FSB_FRAME_MIN_SIDE || child.height < FSB_FRAME_MIN_SIDE)) continue;
      if (!child.reachable || depth > FSB_FRAME_DEPTH || state.read >= FSB_FRAME_LIMIT) { state.skipped++; continue; }
      const answer = await fsbSendToFrame(tabId, child.frameId, {
        action: 'readPage',
        params: { full: params && params.full === true, scope: 'all', frames: true }
      });
      if (!answer || answer.success !== true || typeof answer.text !== 'string') { state.skipped++; continue; }
      state.read++;
      const text = answer.text.trim();
      if (text) {
        const cut = text.length > FSB_FRAME_TEXT ? `${text.slice(0, FSB_FRAME_TEXT)}\n[The frame's text goes on: ${text.length - FSB_FRAME_TEXT} more characters.]` : text;
        state.parts.push(`--- Frame f${child.frameId} (${_fsbFrameAddress(child.url)}) ---\n${cut}`);
      }
      await walk(child.frameId, depth + 1);
    }
  };
  try { await walk(0, 1); } catch (_error) { /* what was read stands */ }
  return { text: state.parts.join('\n\n'), framesRead: state.read, framesSkipped: state.skipped };
}

function _fsbFrameAddress(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`.slice(0, 80);
  } catch (_error) {
    return String(url || 'no address').slice(0, 80);
  }
}

// An action whose selector is a frame ref: where it goes, or why it cannot.
// null when the call names no frame (or frames are off): the page's own
// content script takes it as before.
function fsbFrameTarget(toolDef, params) {
  if (fsbMcpFrames !== true || !params || typeof params !== 'object') return null;
  const target = fsbParseFrameRef(params.selector);
  if (!target) return null;
  const tool = (toolDef && toolDef.name) || 'this tool';
  if (!target.ref) {
    return { refusal: _fsbFrameFailure('FRAME_REF_NOT_AN_ELEMENT',
      `${params.selector} names a frame, not an element.`,
      { tool, recoveryHint: `Pass the ref of an element inside the frame, such as ${params.selector}e1, from the outline.` }) };
  }
  if (!toolDef || (toolDef._route && toolDef._route !== 'content')) {
    return { refusal: _fsbFrameFailure('FRAME_TOOL_UNAVAILABLE',
      `${tool} cannot act inside a frame.`,
      { tool, recoveryHint: 'The element tools can: click, type_text, select_option, check_box, clear_input, press_enter, hover, focus, get_text and get_attribute.' }) };
  }
  return { frameId: target.frameId, label: `f${target.frameId}`, params: { ...params, selector: target.ref } };
}

// The document a frame shows: { id, url }, null when the tab has no such
// frame, undefined when the browser cannot say.
async function _fsbFrameDocument(tabId, frameId) {
  if (!chrome.webNavigation || typeof chrome.webNavigation.getFrame !== 'function') return undefined;
  try {
    const frame = await chrome.webNavigation.getFrame({ tabId, frameId });
    return frame ? { id: typeof frame.documentId === 'string' ? frame.documentId : null, url: typeof frame.url === 'string' ? frame.url : '' } : null;
  } catch (_error) {
    return undefined;
  }
}

function _fsbSameFrameDocument(a, b) {
  return a.id && b.id ? a.id === b.id : a.url === b.url;
}

// Runs a content-script action inside a frame. The frame's script checks
// what the action did in its own document; the page's change report does not
// look into frames, so the answer carries none.
//
// An action that makes its frame load another document, or closes the frame
// (the Accept button of a consent frame), ends the script before it can
// answer. As with a click that navigates the tab, what became of the frame
// is then the answer; a frame that still shows the same document leaves the
// outcome unknown.
async function fsbRunFrameAction(tabId, target, tool) {
  const frame = target.label;
  const before = await _fsbFrameDocument(tabId, target.frameId);
  if (before === null) {
    return _fsbFrameFailure('FRAME_GONE', 'This frame is no longer on the page.', { tool, frame });
  }
  const answer = await fsbSendToFrame(tabId, target.frameId, {
    action: 'executeAction',
    tool,
    params: target.params,
    source: 'mcp-manual',
    // With adaptive waits the action's last wait is the short one a page
    // action gets from its change report (wrapWithChangeReport).
    ...(fsbMcpFastWaits === true
      ? { settleWindow: { minMs: _FAST_SETTLE.minMs, quietMs: _FAST_SETTLE.quietMs, fullMs: _CHANGE_REPORT_SETTLE_WINDOW_MS } }
      : {})
  }, { waitMs: FSB_FRAME_ACTION_MS, inject: false });
  const { mayHaveRun, _fsbSettled, _fsbSettledMs, ...result } = answer;
  if (mayHaveRun !== true) return { ...result, frame };

  let after = before;
  if (before) {
    // The script's connection closes as the new document takes the frame.
    const until = Date.now() + 300;
    for (;;) {
      after = await _fsbFrameDocument(tabId, target.frameId);
      if (!after || !_fsbSameFrameDocument(before, after) || Date.now() >= until) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  const answeredByFrame = !!_actionAnsweredByNavigation(tool);
  if (answeredByFrame && before && after === null) {
    return { success: true, frame, hadEffect: true, frameClosed: true, note: 'The frame left the page after the action.' };
  }
  if (answeredByFrame && before && after && !_fsbSameFrameDocument(before, after)) {
    return {
      success: true, frame, hadEffect: true, frameNavigated: true, frameUrl: _fsbFrameAddress(after.url),
      note: 'The frame loaded another document after the action. Its refs are new: take a new outline.'
    };
  }
  return { ...result, tool, frame, outcome: 'unknown', mayHaveExecuted: true };
}

async function handleGetSiteGuidesRoute() {
  return { success: true, guide: null };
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
    sessions: (Array.isArray(sessions) ? sessions : []).slice(0, limit).map(sanitizeSessionMetadata).filter(Boolean)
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

// MCP sessions are kept in the lattice journal (IndexedDB); fsbSessionIndex
// holds only their index rows, so automationLogger.loadSession never finds
// them. Their detail is built from the journal's own call events, in the
// legacy session shape so sanitizeSessionDetail applies unchanged: only each
// call's tool, time, success, selector, domain and error pass, never its
// recorded request or result.
const MCP_JOURNAL_DETAIL_PAGE_SIZE = 500;
const MCP_JOURNAL_DETAIL_MAX_PAGES = 40;
const MCP_JOURNAL_DETAIL_CALLS_KEPT = 100;

function mcpJournalCallToAction(event) {
  const metadata = (event && event.metadata && typeof event.metadata === 'object') ? event.metadata : {};
  const request = metadata.request && typeof metadata.request === 'object' ? metadata.request.inline : null;
  const result = metadata.result && typeof metadata.result === 'object' ? metadata.result.inline : null;
  const params = {};
  if (request && typeof request === 'object') {
    if (typeof request.selector === 'string') params.selector = request.selector;
    if (typeof request.url === 'string') params.url = request.url;
  }
  return {
    tool: metadata.tool || null,
    timestamp: event && event.timestamp ? event.timestamp : null,
    iteration: event && Number.isFinite(event.sequence) ? event.sequence : null,
    params,
    result: {
      success: metadata.success !== false,
      ...(result && typeof result === 'object' && typeof result.error === 'string' ? { error: result.error } : {})
    }
  };
}

async function readMcpJournalSession(sessionId, format) {
  const journal = (typeof globalThis !== 'undefined') ? globalThis.FsbMcpLatticeJournal : null;
  if (!journal || typeof journal.hasSession !== 'function' || typeof journal.getSessionDetail !== 'function') {
    return null;
  }
  let known = false;
  try {
    known = await journal.hasSession(sessionId);
  } catch (_error) {
    return null; // an unreadable journal leaves the other stores to answer
  }
  if (!known) return null;
  try {
    if (format === 'text' && typeof journal.exportHumanReadable === 'function') {
      return { success: true, format: 'text', text: await journal.exportHumanReadable(sessionId) };
    }
    let page = await journal.getSessionDetail({ sessionId, limit: MCP_JOURNAL_DETAIL_PAGE_SIZE });
    if (!page || !page.session) return null;
    const summary = page.session;
    const calls = [];
    let callCount = 0;
    let pages = 1;
    let truncated = false;
    while (page) {
      for (const event of (Array.isArray(page.events) ? page.events : [])) {
        if (!event || event.kind !== 'tool.call') continue;
        callCount++;
        calls.push(event);
        if (calls.length > MCP_JOURNAL_DETAIL_CALLS_KEPT) calls.shift();
      }
      if (!page.hasMore || !Number.isFinite(page.nextSequence)) break;
      if (pages >= MCP_JOURNAL_DETAIL_MAX_PAGES) {
        truncated = true;
        break;
      }
      page = await journal.getSessionDetail({
        sessionId,
        afterSequence: page.nextSequence,
        limit: MCP_JOURNAL_DETAIL_PAGE_SIZE
      });
      pages++;
    }
    let replay = null;
    if (typeof journal.getReplayMetadata === 'function') {
      try { replay = await journal.getReplayMetadata(sessionId); } catch (_error) { replay = null; }
    }
    const session = {
      ...summary,
      sessionId,
      final: summary.status !== 'running',
      callCount,
      ...(truncated ? { truncated: true } : {}),
      logs: [],
      actionHistory: calls.map(mcpJournalCallToAction),
      ...(replay && typeof replay === 'object' ? { replay } : {})
    };
    return { success: true, session: sanitizeSessionDetail(session) };
  } catch (error) {
    return createMcpRouteError('get_session_detail', 'observability', MCP_ROUTE_RECOVERY_HINT, {
      error: `Session journal could not be read: ${error && error.message ? error.message : String(error)}`
    });
  }
}

// A row the journal could not back with events (a recording gap) exists only
// in fsbSessionIndex. list_sessions shows it, so its summary is what detail has.
async function readIndexOnlySession(sessionId, format) {
  if (typeof automationLogger === 'undefined' || typeof automationLogger?.listSessions !== 'function') return null;
  let rows;
  try {
    rows = await automationLogger.listSessions();
  } catch (_error) {
    return null;
  }
  const row = Array.isArray(rows) ? rows.find(entry => entry && entry.id === sessionId) : null;
  if (!row) return null;
  const note = 'Only this session\'s summary was kept; its calls were not recorded.';
  if (format === 'text') {
    const lines = [
      `Session ID: ${sessionId}`,
      `Task: ${row.task || 'MCP agent session'}`,
      `Status: ${row.status || 'unknown'}`,
      `Recording: ${row.recordingState || 'unknown'}`
    ];
    if (row.degradedReason) lines.push(`Degraded: ${row.degradedReason}`);
    lines.push(note);
    return { success: true, format: 'text', text: lines.join('\n') };
  }
  return {
    success: true,
    session: {
      ...sanitizeSessionMetadata(row),
      sessionId,
      final: row.status !== 'running',
      logs: [],
      actionHistory: [],
      note
    }
  };
}

async function handleGetSessionMessageRoute({ payload }) {
  if (!payload.sessionId) {
    return createMcpInvalidParamsError('get_session_detail', 'get_session_detail requires sessionId', { routeFamily: 'observability' });
  }
  const journalSession = await readMcpJournalSession(payload.sessionId, payload.format);
  if (journalSession) return journalSession;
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

  const outcome = await globalThis.FsbLatticeReplay?.getTerminalReplayOutcome?.(payload.sessionId);
  if (outcome) {
    if (payload.format === 'text') {
      const lines = [
        `Replay ${outcome.id}`,
        `Status: ${outcome.status}`,
        `Started at (Unix ms): ${outcome.startedAt ?? 'unknown'}`,
        `Finished at (Unix ms): ${outcome.finishedAt ?? 'unknown'}`,
        `Next step index: ${outcome.nextStep}`,
        `Recorded actions: ${outcome.actionCount}`
      ];
      if (outcome.error) lines.push(`Error: ${outcome.error}`);
      return { success: true, format: 'text', text: lines.join('\n') };
    }
    return { success: true, session: { ...outcome, sessionId: outcome.id, final: true } };
  }

  const indexOnly = await readIndexOnlySession(payload.sessionId, payload.format);
  if (indexOnly) return indexOnly;

  return {
    success: false,
    errorCode: 'session_not_found',
    tool: 'get_session_detail',
    routeFamily: 'observability',
    error: `Session ${payload.sessionId} not found in active or historical sessions`,
    recoveryHint: 'Use list_sessions to see historical sessions, or get_task_status to check for an active session.'
  };
}

// Replay seals and checks its manifests in the Lattice host, which runs in
// Chrome's offscreen document (offscreen/lattice-host.*). Safari has no
// offscreen documents (FsbPlatform.caps.offscreen is false), so both replay
// routes answer at once there instead of failing in the host with "Lattice
// replay host rejected the request". The MCP server shows
// mcp_route_unavailable with the recovery hint as the next action;
// reason and feature say what is missing, as FsbPlatform.aiUnavailable() does.
function sessionReplayUnavailableHere(tool, routeFamily) {
  const caps = typeof globalThis !== 'undefined' && globalThis.FsbPlatform ? globalThis.FsbPlatform.caps : null;
  if (!caps || caps.offscreen !== false) return null;
  return createMcpRouteError(tool, routeFamily,
    'Read what a session did with get_session_detail, and repeat its steps with the browser tools.', {
      reason: 'capability_unavailable',
      feature: 'session replay',
      error: 'This browser cannot replay a recorded session: replay runs in an offscreen document, which Safari does not have.'
    });
}

async function handleGetSessionReplayMessageRoute({ payload }) {
  if (!payload.sessionId) {
    return createMcpInvalidParamsError('get_session_replay', 'get_session_replay requires sessionId', {
      routeFamily: 'observability'
    });
  }
  const unavailable = sessionReplayUnavailableHere('get_session_replay', 'observability');
  if (unavailable) return unavailable;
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
  const unavailable = sessionReplayUnavailableHere('replay_session', 'replay');
  if (unavailable) return unavailable;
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

// A setting only the built-in AI reads, in a version that runs without it.
// Neither updating FSB nor the Control Panel, which greys it out, changes it.
const SETTING_BUILT_IN_AI_OFF_HINT = 'Leave it as it is: the MCP browser tools do not use it.';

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
  // The hosted providers and the free trial: the ones whose models are a known list.
  if (typeof schema.hasModelList === 'function') return schema.hasModelList(provider);
  return Array.isArray(schema.HOSTED_PROVIDERS) && schema.HOSTED_PROVIDERS.indexOf(provider) !== -1;
}

// D-18 operator line in automationLogs, written whether or not session
// recording is on. Fire-and-forget: it never gates or changes the response.
// writer: 'MCP' or 'Autopilot'.
function _logSettingsWrite(writer, level, data) {
  try {
    if (typeof automationLogger === 'undefined' || !automationLogger) return;
    const method = level === 'warn' ? 'warn' : 'info';
    if (typeof automationLogger[method] !== 'function') return;
    const message = writer + (method === 'warn' ? ' settings write refused' : ' settings write');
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
    // First: Enterprise mode decides which settings are read-only, and whether
    // the provider may be asked for its models.
    const enterprise = globalThis.FsbEnterpriseMode;
    if (enterprise) await enterprise.ready;
    const stored = await _readSettingsStorage(schema.keys());
    const provider = key === 'modelName' ? _settingsCurrentProvider(schema, stored) : '';
    const hosted = provider !== '' && _isHostedSettingsProvider(schema, provider);
    const ctx = await _buildSettingsContext(schema, stored, hosted ? provider : null);
    const locked = enterprise?.current.enabled ? enterprise.forced : null;
    if (locked) Object.assign(stored, locked);
    // Report the same effective preference the collector enforces. The MCP
    // write path still lets a caller opt out while the master switch is off.
    if (enterprise?.current?.values?.fsbFailureDiagnosticsOptOut !== false ||
        globalThis.navigator?.globalPrivacyControl === true) {
      stored.fsbFailureDiagnosticsOptOut = true;
    }
    if (key === undefined) {
      const result = schema.projectAll(stored, ctx);
      if (locked) result.readOnly = [...new Set([...result.readOnly, ...Object.keys(locked)])];
      return Object.assign({ success: true }, result);
    }
    const described = schema.describe(key, stored, ctx);
    if (!described) {
      return _settingsFailure('SETTING_UNKNOWN_KEY', SETTING_UNKNOWN_KEY_ERROR, { key: schema.safeKeyLabel(key) });
    }
    const reply = Object.assign({ success: true }, described);
    if (locked && Object.hasOwn(locked, key)) {
      reply.writable = false;
      delete reply.values;
    }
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

function _settingsSchemaOrNull() {
  try { return _resolveSettingsSchema(); } catch (_e) { return null; }
}

// Refusals log the safe key label and the code only (D-18).
function _refuseSettingsWrite(writer, clientLabel, request, code, error, extra) {
  let keyLabel = '[invalid]';
  try {
    const schema = _settingsSchemaOrNull();
    if (schema && request) keyLabel = schema.safeKeyLabel(request.key);
  } catch (_e) { keyLabel = '[invalid]'; }
  _logSettingsWrite(writer, 'warn', { key: keyLabel, code, client: clientLabel, at: new Date().toISOString() });
  return _settingsFailure(code, error, extra);
}

async function handleSetSettingMessageRoute({ payload, client } = {}) {
  const request = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : null;
  let clientLabel = 'unknown';
  try {
    const resolved = resolveMcpClientLabel(request);
    if (typeof resolved === 'string' && resolved !== '') clientLabel = resolved;
  } catch (_e) { clientLabel = 'unknown'; }
  const refuse = (code, error) => _refuseSettingsWrite('MCP', clientLabel, request, code, error);

  if (!request) return refuse('SETTING_REQUEST_INVALID', 'The settings request is malformed.');
  if (!_settingsSchemaOrNull()) return refuse('SETTING_UNSUPPORTED', 'This FSB build has no settings schema.');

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
  return fsbWriteSetting(request, 'MCP', clientLabel);
}

/**
 * One settings write: { key, value }, checked against the schema, Enterprise
 * mode and the platform, then stored under the settings lock. The caller has
 * decided that its client may write at all: handleSetSettingMessageRoute for
 * MCP, and ai/loop-tools.js for the autopilot, whose tasks the user started.
 * @param {Object} request - { key, value }
 * @param {'MCP'|'Autopilot'} writer - Who writes, for the operator log
 * @param {string} clientLabel - The client's name there
 */
async function fsbWriteSetting(request, writer, clientLabel) {
  const refuse = (code, error, extra) => _refuseSettingsWrite(writer, clientLabel, request, code, error, extra);
  const schema = _settingsSchemaOrNull();
  if (!request || typeof request !== 'object') return refuse('SETTING_REQUEST_INVALID', 'The settings request is malformed.');
  if (!schema) return refuse('SETTING_UNSUPPORTED', 'This FSB build has no settings schema.');
  try {
    return await _withSettingsWriteLock(async function () {
      const key = request.key;
      const enterprise = globalThis.FsbEnterpriseMode;
      if (enterprise) await enterprise.ready;
      const enterpriseHolds = () => refuse('SETTING_ENTERPRISE_MODE', 'Enterprise mode controls this setting.', {
        key, recoveryHint: enterprise?.current?.managed
          ? 'Your organization manages Enterprise mode. Contact your administrator.'
          : 'Change Enterprise mode in Advanced settings.'
      });
      // Why this build cannot use the setting, if it cannot (utils/platform-adapter.js).
      const unused = globalThis.FsbPlatform?.unavailableSetting?.(key);
      if (unused === 'enterprise') return enterpriseHolds();
      if (unused) {
        const safari = globalThis.FsbPlatform?.id === 'safari';
        const why = unused === 'agents' ? `${key} chooses a coding agent to run the autopilot, which Safari cannot do, so it is read-only.`
          : unused === 'background' ? `${key} keeps an agent's tabs drawing in the background, which Safari cannot do, so it is read-only.`
          : unused === 'voice' ? `${key} belongs to voice input, which FSB does not have in ${safari ? 'Safari' : 'this browser'} yet, so it is read-only.`
          : safari ? 'Built-in AI settings are disabled in Safari.'
          : `${key} belongs to FSB's built-in AI, which this version runs without, so it is read-only.`;
        return refuse('SETTING_UNSUPPORTED', why, { key, recoveryHint: SETTING_BUILT_IN_AI_OFF_HINT });
      }
      const stored = await _readSettingsStorage(schema.keys());
      const provider = key === 'modelName' ? _settingsCurrentProvider(schema, stored) : '';
      const ctx = await _buildSettingsContext(schema, stored,
        provider !== '' && _isHostedSettingsProvider(schema, provider) ? provider : null);
      if (key === 'fsbEnterpriseMode') {
        return refuse('SETTING_PROTECTED_KEY', 'Only the employee or Chrome managed policy can change Enterprise mode.', {
          key, recoveryHint: 'Open Advanced settings or contact your administrator.'
        });
      }
      if (enterprise?.current.enabled && typeof key === 'string' && Object.hasOwn(enterprise.forced, key)) return enterpriseHolds();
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
      _logSettingsWrite(writer, 'info', logged);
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

// The next action each RECIPE_* refusal from search_capabilities and
// invoke_capability carries. mcp/src/errors.ts shows a result's recoveryHint
// as the next action, except for failures of the site or the network, which it
// words itself (CAPABILITY_ERROR_GUIDANCE). The code, error and reason stay as
// the capability engine wrote them.
const RECIPE_DOM_TOOLS = 'the DOM tools (read_page, click, type_text)';
const RECIPE_RECOVERY_HINTS = Object.freeze({
  RECIPE_NOT_FOUND: `No capability with this slug runs on the tab's site. Call search_capabilities on the tab to list the ones that do, or use ${RECIPE_DOM_TOOLS}.`,
  RECIPE_CONSENT_REQUIRED: `FSB could not confirm that capability calls are allowed on this site. Use ${RECIPE_DOM_TOOLS}.`,
  RECIPE_CONSENT_MUTATING_REQUIRED: `This capability changes data on a sensitive site, and writes there need the user's approval in the FSB Control Panel, under Advanced Settings, Consent & Audit. Until then, use ${RECIPE_DOM_TOOLS}.`,
  RECIPE_CONSENT_BLOCKED: `FSB does not run capabilities on this site. Use ${RECIPE_DOM_TOOLS}.`,
  RECIPE_LEARN_PENDING: `FSB has not learned this capability yet. Use ${RECIPE_DOM_TOOLS} for this task.`,
  RECIPE_DOM_FALLBACK_PENDING: `This capability cannot run as a direct call here. Continue the task with ${RECIPE_DOM_TOOLS}.`,
  RECIPE_WRITE_REFUSED: 'The error names what the site refused. Correct that before repeating the write.',
  RECIPE_NOT_SENT: 'Nothing was sent, so the write can be repeated.',
  RECIPE_SCHEMA_INVALID: `Check the params against the capability's search_capabilities hit, then call again. If they match, use ${RECIPE_DOM_TOOLS}.`,
  default: `Call search_capabilities on the tab to see what runs there, or use ${RECIPE_DOM_TOOLS}.`
});

// An origin as a refusal names it, capped so an odd URL cannot swell it.
function _recipeSite(origin) {
  return typeof origin === 'string' && origin ? origin.slice(0, 200) : '';
}

// The two capability tools refuse an origin hint that is not the tab's own
// site. The code and reason stay; the hint names both sites.
function _capabilityOriginHintMismatch(tool, suppliedOrigin, tabOrigin) {
  const supplied = _recipeSite(suppliedOrigin);
  const tabSite = _recipeSite(tabOrigin);
  const recoveryHint = tool === 'search_capabilities'
    ? `The tab is on ${tabSite}, not ${supplied}. Leave origin out to search the tab's site, or open a tab on ${supplied} with open_tab and pass its tab_id.`
    : `The tab is on ${tabSite}, not ${supplied}. Leave origin out, or open a tab on ${supplied} with open_tab and call invoke_capability with its tab_id.`;
  return createMcpRouteError(tool, 'capabilities', recoveryHint, {
    errorCode: 'RECIPE_CONSENT_REQUIRED',
    error: 'RECIPE_CONSENT_REQUIRED',
    reason: 'supplied origin does not match the target tab origin'
  });
}

// A RECIPE_* refusal with the hint its code calls for. A hint the engine
// already wrote is kept, and every other result passes through unchanged.
function withRecipeRecoveryHint(result) {
  if (!result || typeof result !== 'object' || result.success !== false) return result;
  const code = typeof result.code === 'string' ? result.code
    : (typeof result.errorCode === 'string' ? result.errorCode : '');
  if (code.indexOf('RECIPE_') !== 0) return result;
  if (typeof result.recoveryHint === 'string' && result.recoveryHint.trim()) return result;
  let recoveryHint;
  if (code === 'RECIPE_ORIGIN_MISMATCH') {
    const capabilitySite = _recipeSite(result.origin);
    const tabSite = _recipeSite(result.tabOrigin);
    recoveryHint = capabilitySite
      ? `This capability runs on ${capabilitySite}${tabSite && tabSite !== capabilitySite ? `, and the tab is on ${tabSite}` : ''}. Open a tab on ${capabilitySite} with open_tab, then call invoke_capability with its tab_id.`
      : 'The capability and the tab are on different sites. Open a tab on the capability\'s site with open_tab, then call invoke_capability with its tab_id.';
  } else if (code === 'RECIPE_CONSENT_REQUIRED' && !result.reason) {
    // With a reason, FSB's own consent check failed; the table covers that.
    const site = _recipeSite(result.origin);
    recoveryHint = site
      ? `Capability calls on ${site} need the user's consent. The user can give it in the FSB Control Panel, under Advanced Settings, Consent & Audit. Until then, use ${RECIPE_DOM_TOOLS}.`
      : 'Capabilities run only on a tab with a website open. Open the capability\'s site with open_tab, then call invoke_capability with its tab_id.';
  } else if (code === 'RECIPE_LEARN_PENDING' && typeof result.message === 'string' && result.message.trim()) {
    recoveryHint = `${result.message.trim()} Until then, use ${RECIPE_DOM_TOOLS}.`;
  } else {
    recoveryHint = Object.prototype.hasOwnProperty.call(RECIPE_RECOVERY_HINTS, code)
      ? RECIPE_RECOVERY_HINTS[code]
      : RECIPE_RECOVERY_HINTS.default;
  }
  return { ...result, recoveryHint };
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
      return _capabilityOriginHintMismatch('search_capabilities', payload.origin, ownedOrigin);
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
// RECIPE_DOM_FALLBACK_PENDING) surface verbatim, with the recovery hint
// withRecipeRecoveryHint adds for errors.ts to show. The reroute is internal-only --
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
    return _capabilityOriginHintMismatch('invoke_capability', payload.origin, origin);
  }
  // A capability that writes acts as the user on the tab; only one that
  // reads may run while FSB's vault sheet asks there.
  const sheetRefusal = vaultSheetRefusal(tabId, 'invoke_capability',
    replayCatalogEntry?.descriptor?.sideEffectClass === 'read');
  if (sheetRefusal) return sheetRefusal;
  const blockedByDialog = dialogRefusal(tabId, 'invoke_capability');
  if (blockedByDialog) return blockedByDialog;
  // Safari: a capability that writes is an action, so it lets a dialog the
  // page guard dismissed go, as any other action does; one that reads keeps
  // it. An unknown capability counts as a write, as the replay record does.
  if (tabId !== null && replayCatalogEntry?.descriptor?.sideEffectClass !== 'read') {
    const watch = typeof globalThis !== 'undefined' ? globalThis.FsbDialogWatch : null;
    if (watch && typeof watch.forgetDismissed === 'function') watch.forgetDismissed(tabId);
  }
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
      sendSessionStatus(tabId, {
        phase: 'calling',
        guarded: false,
        capability: {
          chipText: previewService + ' · ' + String(payload.slug || ''),
          guarded: false,
          readinessLabel: previewReady ? 'T1 ready' : 'Guarded',
          readinessClass: previewReady ? 'ready' : 'guarded',
          noteText: null
        }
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
          }
        });
      }
    } catch (_guardedErr) {
      // Non-blocking: overlay status is best-effort, never alters the real result.
    }
  }

  return withRecipeRecoveryHint(invokeResult);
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
// Where an MCP action's time goes (internal)
// =============================================================================
//
// Stage durations of the last MCP_STAGE_TIMING_LIMIT calls, change-reported
// actions and content-script sends, kept in the service worker's memory to
// find the slow stages. An entry holds a tool or message name and milliseconds, never
// a URL, a parameter or page text. Nothing is stored, sent anywhere or
// returned to the caller. In the worker's console:
// fsbMcpStageTimings.summary() or fsbMcpStageTimings.recent(20).

const MCP_STAGE_TIMING_LIMIT = 200;
const _mcpStageTimings = [];

function _mcpStageNow() {
  return (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now() : Date.now();
}

// kind: 'call', 'action' or 'send'. stages: { name: ms }. extra: flags and counts.
function recordMcpStageTiming(kind, name, stages, extra) {
  try {
    const entry = { kind: String(kind), name: typeof name === 'string' ? name.slice(0, 64) : '', stages: {}, at: Date.now() };
    for (const key of Object.keys(stages || {})) {
      const ms = stages[key];
      if (typeof ms === 'number' && Number.isFinite(ms)) entry.stages[key] = Math.round(ms * 10) / 10;
    }
    for (const key of Object.keys(extra || {})) {
      const value = extra[key];
      if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) entry[key] = value;
    }
    _mcpStageTimings.push(entry);
    if (_mcpStageTimings.length > MCP_STAGE_TIMING_LIMIT) _mcpStageTimings.shift();
  } catch (_) { /* timing never affects an action */ }
}

// One action's clock: lap(stage) adds the time since the previous lap.
function _mcpStageClock() {
  const startedAt = _mcpStageNow();
  let last = startedAt;
  const stages = {};
  return {
    stages,
    lap(stage) {
      const now = _mcpStageNow();
      stages[stage] = (stages[stage] || 0) + (now - last);
      last = now;
    },
    total() { return _mcpStageNow() - startedAt; }
  };
}

// One clock per inbound call, kept by the call's payload object, so a handler
// adds a lap without the clock being passed down to it.
const _mcpCallClocks = new WeakMap();

function _mcpStartCallClock(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const clock = _mcpStageClock();
  _mcpCallClocks.set(payload, clock);
  return clock;
}

function _mcpLapCall(payload, stage) {
  const clock = payload && typeof payload === 'object' ? _mcpCallClocks.get(payload) : null;
  if (clock) clock.lap(stage);
}

// Count, median, p95 and max of every stage, per kind and name.
function _summarizeMcpStageTimings() {
  const groups = new Map();
  for (const entry of _mcpStageTimings) {
    const key = `${entry.kind}:${entry.name}`;
    if (!groups.has(key)) groups.set(key, {});
    const group = groups.get(key);
    for (const [stage, ms] of Object.entries(entry.stages)) {
      (group[stage] || (group[stage] = [])).push(ms);
    }
  }
  const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const summary = {};
  for (const [key, group] of groups) {
    summary[key] = {};
    for (const [stage, values] of Object.entries(group)) {
      const sorted = values.slice().sort((a, b) => a - b);
      summary[key][stage] = { n: sorted.length, median: at(sorted, 0.5), p95: at(sorted, 0.95), max: sorted[sorted.length - 1] };
    }
  }
  return summary;
}

if (typeof globalThis !== 'undefined') {
  globalThis.fsbMcpStageTimings = {
    record: recordMcpStageTiming,
    startCall: _mcpStartCallClock,
    lap: _mcpLapCall,
    recent: (count) => _mcpStageTimings.slice(-(Number.isFinite(count) && count > 0 ? count : 20)),
    summary: _summarizeMcpStageTimings,
    clear: () => { _mcpStageTimings.length = 0; }
  };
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
// - Cross-origin transition (D-08) skips DOM inspection and emits URL-only
//   report with cross_origin:true.
// - All harvest failures are swallowed (try/catch); the underlying action
//   result is never blocked by report failures.
//
// Returns the original response with `change_report` (and optionally
// `change_report_hint`) attached, or the unmodified response on any error.

const _CHANGE_REPORT_SAFETY_NET_MS = 500;
const _PAGE_INJECTION_TIMEOUT_MS = 750;
// A content-script action handed this settle window waits at least this long
// after it acts (content/actions.js waitForPageStability, option settle), so
// a change that lands that long after the action is in its report.
const _CHANGE_REPORT_SETTLE_WINDOW_MS = 450;
let _changeReportSeq = 0;

// Page-context harvest start: captures beforeState and starts a scoped
// MutationObserver. Stores the handle under its token in
// window.__fsbChangeReportHandles so overlapping harvests stay separate.
// This function is serialized and injected via chrome.scripting.executeScript;
// it must be self-contained (no closures over SW scope).
function _fsbHarvestStartInPage(targetSelector, token, deadline, wide) {
  try {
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
    // A field whose value FSB's own reads hide (a password box, a field the
    // page draws as dots) is reported as [hidden]. This runs in the content
    // scripts' world, so the content script's check decides where it is
    // loaded (content/utils.js isSecretField); the same check stands in for
    // it elsewhere. buildChangeReport keeps a field hidden on both sides once
    // it reads as hidden on one. The values FSB filled from the vault are
    // scrubbed out of the whole report by value afterwards, whichever field
    // holds them (vault/secret-registry.js).
    function isSecretInput(el) {
      if (!el || typeof el.tagName !== 'string') return false;
      try {
        const fsb = typeof window !== 'undefined' ? window.FSB : null;
        if (fsb && typeof fsb.isSecretField === 'function') return fsb.isSecretField(el);
      } catch (_) { /* no content script here */ }
      if (String(el.type || '').toLowerCase() === 'password') return true;
      try {
        const inline = el.style && typeof el.style.getPropertyValue === 'function'
          ? String(el.style.getPropertyValue('-webkit-text-security') || '').trim().toLowerCase() : '';
        if (inline && inline !== 'none') return true;
        const computed = typeof getComputedStyle === 'function'
          ? String(getComputedStyle(el).getPropertyValue('-webkit-text-security') || '').trim().toLowerCase() : '';
        return !!computed && computed !== 'none';
      } catch (_) { return false; }
    }
    function readableInput(el) {
      const value = el.value || el.textContent || '';
      return value && isSecretInput(el) ? '[hidden]' : value;
    }
    // With `wide` (adaptive waits) a checkbox or radio reads as its state,
    // since its value never changes, and select boxes are read too.
    function captureState(wide) {
      const state = {
        url: window.location.href,
        title: document.title,
        inputValues: {},
        activeElementSelector: null,
        timestamp: Date.now()
      };
      const inputs = document.querySelectorAll(wide
        ? 'input, textarea, select, [contenteditable="true"]'
        : 'input, textarea, [contenteditable="true"]');
      for (let i = 0; i < inputs.length && i < 20; i++) {
        const inp = inputs[i];
        const kind = wide ? String(inp.type || '').toLowerCase() : '';
        if (kind === 'checkbox' || kind === 'radio') {
          // Radios of one group share a name; each is told apart by its value.
          const key = inp.id || (inp.name ? (kind === 'radio' ? inp.name + '=' + inp.value : inp.name) : ('input_' + i));
          state.inputValues[key] = inp.checked ? 'checked' : 'unchecked';
          continue;
        }
        const key = inp.id || inp.name || ('input_' + i);
        state.inputValues[key] = readableInput(inp);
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
    const beforeState = captureState(wide === true);
    const root = resolveScope(targetSelector);
    const handle = { beforeState, mutations: [], mutationCount: 0, startedAt: Date.now(), wide: wide === true };
    // While the user is on another tab, FSB draws its mark into this tab's
    // icon (content/tab-glow.js): a link of its own in the head that changes
    // every beat, with the page's icon links set aside. The page did none of it.
    function isTabGlow(rec) {
      const attr = (el, name) => (el && typeof el.getAttribute === 'function' ? el.getAttribute(name) : null);
      const ours = (el) => attr(el, 'data-fsb-overlay') === 'tab-glow';
      if (rec.type === 'attributes') {
        if (ours(rec.target)) return true;
        if (rec.attributeName !== 'rel') return false;
        const rel = attr(rec.target, 'rel');
        return rel === 'icon-aside' || rec.oldValue === 'icon-aside' || rec.oldValue === rel;
      }
      const nodes = Array.from(rec.addedNodes || []).concat(Array.from(rec.removedNodes || []));
      return nodes.length > 0 && nodes.every(ours);
    }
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
    // FSB's overlays come and go around an action, and are no change of the
    // page's (content/utils.js isFsbNode).
    const fsb = typeof window !== 'undefined' ? window.FSB : null;
    if (wide === true && fsb && typeof fsb.countLoadingSigns === 'function') {
      handle.loading = fsb.countLoadingSigns();
      handle.before = { clock: document.timeline.currentTime };
    }
    const isOwn = (node) => !!(fsb && typeof fsb.isFsbNode === 'function' && fsb.isFsbNode(node));
    const isOwnRecord = (record) => {
      if (isOwn(record.target)) return true;
      const nodes = [...(record.addedNodes || []), ...(record.removedNodes || [])];
      return nodes.length > 0 && nodes.every(isOwn);
    };
    const observer = new MutationObserver((records) => {
      for (let i = 0; i < records.length; i++) {
        if (isOwnRecord(records[i]) || isTabGlow(records[i])) continue;
        handle.mutationCount++;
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
// With `settle` ({ quietMs, capMs, deadline }) the page first gets time to go
// quiet: no mutation under its body for quietMs, capMs at most, and never past
// `deadline` (a Date.now() time the service worker set). settle_partial marks
// a wait the deadline cut short. Without `settle` it answers at once. `wide` is
// the start's, for a document that replaced the one it was called in.
// With settle.stillMs the quiet time is that long until the action has reached
// the page: while nothing but attributes has changed since the start, or a
// loading sign shows that was not there then. What the action set in motion
// has to come to rest as well, within capMs. (content/actions.js
// fsbEffectReached and fsbPageMoves have both for the actions that wait
// themselves.) With settle.keep the harvest goes on after the answer, for a
// later stop; { drop: true } ends it and reads nothing.
function _fsbHarvestStopInPage(token, settle, wide) {
  try {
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
    // A field whose value FSB's own reads hide (a password box, a field the
    // page draws as dots) is reported as [hidden]. This runs in the content
    // scripts' world, so the content script's check decides where it is
    // loaded (content/utils.js isSecretField); the same check stands in for
    // it elsewhere. buildChangeReport keeps a field hidden on both sides once
    // it reads as hidden on one. The values FSB filled from the vault are
    // scrubbed out of the whole report by value afterwards, whichever field
    // holds them (vault/secret-registry.js).
    function isSecretInput(el) {
      if (!el || typeof el.tagName !== 'string') return false;
      try {
        const fsb = typeof window !== 'undefined' ? window.FSB : null;
        if (fsb && typeof fsb.isSecretField === 'function') return fsb.isSecretField(el);
      } catch (_) { /* no content script here */ }
      if (String(el.type || '').toLowerCase() === 'password') return true;
      try {
        const inline = el.style && typeof el.style.getPropertyValue === 'function'
          ? String(el.style.getPropertyValue('-webkit-text-security') || '').trim().toLowerCase() : '';
        if (inline && inline !== 'none') return true;
        const computed = typeof getComputedStyle === 'function'
          ? String(getComputedStyle(el).getPropertyValue('-webkit-text-security') || '').trim().toLowerCase() : '';
        return !!computed && computed !== 'none';
      } catch (_) { return false; }
    }
    function readableInput(el) {
      const value = el.value || el.textContent || '';
      return value && isSecretInput(el) ? '[hidden]' : value;
    }
    // With `wide` (adaptive waits) a checkbox or radio reads as its state,
    // since its value never changes, and select boxes are read too.
    function captureState(wide) {
      const state = {
        url: window.location.href,
        title: document.title,
        inputValues: {},
        activeElementSelector: null,
        timestamp: Date.now()
      };
      const inputs = document.querySelectorAll(wide
        ? 'input, textarea, select, [contenteditable="true"]'
        : 'input, textarea, [contenteditable="true"]');
      for (let i = 0; i < inputs.length && i < 20; i++) {
        const inp = inputs[i];
        const kind = wide ? String(inp.type || '').toLowerCase() : '';
        if (kind === 'checkbox' || kind === 'radio') {
          // Radios of one group share a name; each is told apart by its value.
          const key = inp.id || (inp.name ? (kind === 'radio' ? inp.name + '=' + inp.value : inp.name) : ('input_' + i));
          state.inputValues[key] = inp.checked ? 'checked' : 'unchecked';
          continue;
        }
        const key = inp.id || inp.name || ('input_' + i);
        state.inputValues[key] = readableInput(inp);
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
    // As in the start: FSB's own nodes (content/utils.js isFsbNode).
    const fsb = typeof window !== 'undefined' ? window.FSB : null;
    const isOwn = (node) => !!(fsb && typeof fsb.isFsbNode === 'function' && fsb.isFsbNode(node));
    function tearDown() {
      const handles = window.__fsbChangeReportHandles || {};
      const handle = handles[token];
      if (!handle) return;
      delete handles[token];
      clearTimeout(handle.expiry);
      if (handle.observer && typeof handle.observer.disconnect === 'function') {
        try { handle.observer.disconnect(); } catch (_) { /* idempotent */ }
      }
    }
    function stopNow(keep) {
      const handle = (window.__fsbChangeReportHandles || {})[token];
      // The action replaced the document that was started on: read this one as
      // that one was read, or the two could not be compared.
      if (!handle) return { ok: true, mutations: [], afterState: captureState(wide === true), settle_ms: 0, replaced: true };
      if (!keep) tearDown();
      const settle_ms = Date.now() - (handle.startedAt || Date.now());
      const serialized = [];
      for (let i = 0; i < handle.mutations.length; i++) {
        const rec = handle.mutations[i];
        // A page that swaps out its whole document takes FSB's overlays with it.
        const pageNodes = (nodes) => Array.from(nodes || []).filter((node) => !isOwn(node)).map(serializeNode);
        const added = pageNodes(rec.addedNodes);
        const removed = pageNodes(rec.removedNodes);
        // Pages mirror what is typed into attributes (React keeps a
        // controlled input's value attribute in step), so on a secret field
        // only structural attributes keep their earlier value.
        const keepsOldValue = rec.type !== 'attributes' || !isSecretInput(rec.target)
          || /^(id|class|type|name|disabled|readonly|required|role|aria-[a-z-]+)$/.test(rec.attributeName || '');
        const entry = {
          type: rec.type,
          attributeName: rec.attributeName || null,
          oldValue: rec.oldValue == null ? null : (keepsOldValue || rec.oldValue === '' ? String(rec.oldValue) : '[hidden]'),
          target: serializeNode(rec.target),
          addedNodes: added,
          removedNodes: removed
        };
        // The attribute as it is now: the report is built in the service
        // worker, which cannot ask the node.
        if (handle.wide && rec.type === 'attributes' && rec.target && typeof rec.target.getAttribute === 'function') {
          let now = null;
          try { now = rec.target.getAttribute(rec.attributeName); } catch (_) { now = null; }
          entry.attributeValue = now == null ? null : (keepsOldValue || now === '' ? String(now) : '[hidden]');
        }
        serialized.push(entry);
      }
      const afterState = captureState(handle.wide === true);
      return { ok: true, mutations: serialized, afterState, settle_ms, mutation_count: handle.mutationCount };
    }
    if (!settle || typeof settle !== 'object') return stopNow();
    if (settle.drop) { tearDown(); return { ok: true }; }
    const finish = (cut) => {
      let result;
      try { result = stopNow(settle.keep === true); } catch (e) { result = { ok: false, error: String(e && e.message || e) }; }
      if (cut) result.settle_partial = true;
      return result;
    };
    const deadline = typeof settle.deadline === 'number' ? settle.deadline : Infinity;
    const capAt = Date.now() + (settle.capMs || 0);
    // The service worker has stopped waiting: stop at once.
    if (Date.now() >= deadline) return finish(true);
    const target = document.body || document.documentElement;
    if (!target || typeof MutationObserver === 'undefined') return finish(false);
    const started = (window.__fsbChangeReportHandles || {})[token];
    // What is typed into a rich text field is not yet what the page makes of it.
    const focused = document.activeElement;
    const editor = focused && focused.isContentEditable === true && typeof focused.contains === 'function' ? focused : null;
    const isContent = (record) => record.type !== 'attributes' && !isOwn(record.target) && !(editor && editor.contains(record.target))
      && (record.type !== 'childList' || [...(record.addedNodes || []), ...(record.removedNodes || [])].some((node) => !isOwn(node)));
    // A document that replaced the one the action was started in is its effect.
    let reached = !settle.stillMs || !started || started.mutations.some(isContent);
    const stillLoading = () => !!(started && fsb && typeof fsb.countLoadingSigns === 'function'
      && fsb.countLoadingSigns() > (started.loading || 0));
    let lastScroll = 0;
    const noteScroll = () => { lastScroll = Date.now(); };
    // The content script also noted the control it acted on (actions.js).
    const noted = started && fsb && fsb._mcpBefore;
    const before = noted && started.before && noted.clock >= started.before.clock ? noted : started && started.before;
    const moving = () => Date.now() - lastScroll < 60
      || !!(started && fsb && typeof fsb.pageMoves === 'function' && fsb.pageMoves(before));
    const isQuiet = () => {
      const quietFor = Date.now() - lastTick;
      if (quietFor <= (settle.quietMs || 0)) return false;
      return !settle.stillMs || ((quietFor > settle.stillMs || (reached && !stillLoading())) && !moving());
    };
    let lastTick = Date.now();
    return new Promise((resolve) => {
      let ended = false;
      let observer = null;
      let interval = null;
      let timer = null;
      const end = (cut) => {
        if (ended) return;
        ended = true;
        try { if (observer) observer.disconnect(); } catch (_) { /* idempotent */ }
        if (settle.stillMs) document.removeEventListener('scroll', noteScroll, true);
        clearInterval(interval);
        clearTimeout(timer);
        resolve(finish(cut));
      };
      try {
        observer = new MutationObserver((records) => {
          lastTick = Date.now();
          if (!reached) reached = Array.from(records || []).some(isContent);
        });
        observer.observe(target, { subtree: true, childList: true, attributes: true, ...(settle.stillMs ? { characterData: true } : {}) });
      } catch (_) { end(false); return; }
      if (settle.stillMs) document.addEventListener('scroll', noteScroll, { capture: true, passive: true });
      interval = setInterval(() => { if (isQuiet()) end(false); }, 50);
      timer = setTimeout(() => end(deadline < capAt), Math.max(0, Math.min(capAt, deadline) - Date.now()));
    });
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

// Wait for DOM-stable before the stop when the action's own last wait did not
// stand for it: no mutation under the body for 300 ms, 450 ms at most, the
// wait every change report had before content-script actions could carry a
// settle window. The service worker's 500 ms safety net bounds it as well.
const _CHANGE_REPORT_SETTLE = Object.freeze({ quietMs: 300, capMs: 450 });

// With adaptive waits (fsbMcpFastWaits) and a watch on the tab's requests
// (utils/net-quiet.js): the page has to be quiet this long, and an action
// waits at least this long after it acts, so a handler that starts a request
// or changes the page a moment later is caught. A request the action started
// is waited for, and its answer given the same quiet time to reach the page
// and to start the next request.
// Until the action has reached the page the old quiet time stays (stillMs), so
// an effect that a timer or a socket brings is reported as it was before; and
// what it set in motion has to come to rest. The wait stays within the fixed
// window's 450 ms, but for an answer that arrives as the window ends.
const _FAST_SETTLE = Object.freeze({ quietMs: 120, minMs: 120, stillMs: _CHANGE_REPORT_SETTLE.quietMs });

// The watch, or null when there is none to be had: the fixed wait then stays.
async function _fsbWatchRequests(tabId) {
  try {
    const netQuiet = typeof globalThis !== 'undefined' ? globalThis.FsbNetQuiet : null;
    if (!netQuiet || typeof netQuiet.watch !== 'function') return null;
    const sessions = globalThis.FsbDebuggerSessions;
    // The action itself would take the session a moment later (background.js
    // sendMessageWithRetry); the watch has to be open before the action runs.
    if (sessions && typeof sessions.isReady === 'function' && !sessions.isReady(tabId)
        && typeof sessions.retain === 'function'
        && globalThis.fsbAgentRegistryInstance?.getOwner?.(tabId)) {
      try { await sessions.retain(tabId); } catch (_error) { /* no session: no watch */ }
    }
    return await netQuiet.watch(tabId);
  } catch (_error) {
    return null;
  }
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
async function _injectFn(tabId, func, args, timeoutMs) {
  if (typeof chrome === 'undefined' || !chrome.scripting || typeof chrome.scripting.executeScript !== 'function') {
    return null;
  }
  try {
    const injection = chrome.scripting.executeScript({
      target: { tabId },
      world: 'ISOLATED',
      // Otherwise Chrome holds it until the page is idle, which a page that
      // waits for one of its own scripts or style sheets is not: each action
      // there sat out the limit below twice and had no change report.
      injectImmediately: true,
      func,
      args: args || []
    });
    const limit = Number.isFinite(timeoutMs) ? timeoutMs : _PAGE_INJECTION_TIMEOUT_MS;
    const results = await Promise.race([
      injection,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Page injection timed out')), limit))
    ]);
    return results && results[0] ? results[0].result : null;
  } catch (_) {
    return null;
  }
}

// The change report of an action that opened a JavaScript dialog, which keeps
// the page from being read until it is answered.
function _dialogChangeReport(beforeUrl, afterUrl, dialog) {
  const before = beforeUrl || null;
  const after = afterUrl || before;
  return {
    url: { before, after, changed: before !== after },
    title_changed: false,
    dialogs_opened: [{ type: dialog.type, text: dialog.message }],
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
}

// An action's answer with the dialog it opened, as FsbDialogWatch.race words
// it for a dialog that ends the action itself. The dialog is the action's
// effect, so one that could not confirm its effect otherwise is a success
// (content/messaging.js fsbWithDialogs does the same in Safari). Any other
// failure keeps its error.
function _withOpenedDialog(response, held) {
  if (!held || response.dialog) return response;
  const note = [response.note, held.note].filter(Boolean).join(' ');
  if (response.success === false && response.outcome === 'unknown' && !response.errorCode) {
    const { error: _error, outcome: _outcome, mayHaveExecuted: _mayHaveExecuted, ...rest } = response;
    return { ...rest, success: true, ...('hadEffect' in response ? { hadEffect: true } : {}), dialog: held.dialog, note };
  }
  return { ...response, dialog: held.dialog, note };
}

async function _safeGetTabUrl(tabId) {
  try {
    if (typeof chrome === 'undefined' || !chrome.tabs || typeof chrome.tabs.get !== 'function') return null;
    const t = await chrome.tabs.get(tabId);
    return (t && typeof t.url === 'string') ? t.url : null;
  } catch (_) { return null; }
}

function _originOf(url) {
  if (!url) return null;
  try { return new URL(url).origin; } catch (_) { return null; }
}

/**
 * Wrap an action tool dispatch with a change_report harvest.
 *
 * @param {Object} ctx
 * @param {string} ctx.toolName
 * @param {number|null} ctx.tabId
 * @param {Object} ctx.params
 * @param {Function} ctx.execute - async () => response  (the actual tool dispatch)
 * @param {Object} [ctx.settle] - { window }: once the harvest runs, the window
 *   a content-script action may carry; its answer then says _fsbSettled when
 *   its own last wait stood for the report's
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

  if (!flagOn || !globalOn || !Number.isFinite(tabId) ||
      ['navigate', 'close_tab', 'refresh', 'go_back', 'go_forward', 'open_tab', 'switch_tab'].includes(toolName)) {
    return execute();
  }
  const fast = fsbMcpFastWaits === true;
  // A script is mostly run to read a value. With adaptive waits it answers
  // when it has run; report:true asks for the change report as before.
  if (fast && toolDef.name === 'execute_js' && params.report !== true) return execute();
  // A JavaScript dialog blocks the page, so nothing can be injected there
  // until it is answered (utils/dialog-watch.js).
  const dialogWatch = typeof globalThis !== 'undefined' ? globalThis.FsbDialogWatch : null;
  const openDialog = () => (dialogWatch && typeof dialogWatch.current === 'function' ? dialogWatch.current(tabId) : null);
  if (openDialog()) return execute();

  const clock = _mcpStageClock();
  const finishTiming = (flags) => recordMcpStageTiming('action', toolName,
    { ...clock.stages, total: clock.total() }, flags);

  // A session Chrome ended is taken again before the harvest: another
  // extension's frame may have to leave the page for it
  // (utils/debugger-sessions.js), and that is not the action's doing.
  await globalThis.FsbDebuggerSessions?.ensure?.(tabId);
  clock.lap('session');

  // Begin harvest. If injection fails (cross-origin start, restricted page,
  // missing chrome.scripting), skip wrap and run action without change_report.
  const beforeUrl = await _safeGetTabUrl(tabId);
  clock.lap('tabUrl');
  const targetSelector = _resolveTargetSelector(params);
  const harvestToken = `${Date.now()}-${++_changeReportSeq}`;
  const startResult = await _injectFn(tabId, _fsbHarvestStartInPage,
    [targetSelector, harvestToken, Date.now() + _PAGE_INJECTION_TIMEOUT_MS, ...(fast ? [true] : [])]);
  const startedHarvest = !!(startResult && startResult.ok);
  // A start that timed out can still run once the page is idle. Queue its
  // stop behind it so that observer is torn down as soon as it exists.
  if (!startedHarvest) _injectFn(tabId, _fsbHarvestStopInPage, [harvestToken]);
  // Adaptive waits need the tab's requests; without them the fixed wait stays.
  const net = (fast && startedHarvest) ? await _fsbWatchRequests(tabId) : null;
  // A content-script action carries this window (ws/mcp-bridge-client.js).
  const settleRef = ctx && ctx.settle && typeof ctx.settle === 'object' ? ctx.settle : null;
  if (startedHarvest && settleRef) {
    settleRef.window = net
      ? { minMs: _FAST_SETTLE.minMs, quietMs: _FAST_SETTLE.quietMs, fullMs: _CHANGE_REPORT_SETTLE_WINDOW_MS }
      : { minMs: _CHANGE_REPORT_SETTLE_WINDOW_MS };
  }
  clock.lap('harvestStart');

  let response;
  try {
    response = await execute();
  } catch (err) {
    // Surface the error; harvest cleanup happens below.
    response = { success: false, error: err && err.message ? err.message : String(err) };
  }
  clock.lap('execute');
  // The action's own last wait stood for the settle below. The mark is
  // internal and never leaves this wrapper.
  const settled = !!(response && typeof response === 'object' && response._fsbSettled === true);
  // With adaptive waits, how much of the window the action's own waits used.
  const settledMs = settled && Number.isFinite(response._fsbSettledMs) ? response._fsbSettledMs : null;
  if (settled) delete response._fsbSettled;
  if (response && typeof response === 'object') delete response._fsbSettledMs;

  // The action opened a dialog: report it and leave the page alone. A started
  // harvest stops once the dialog is answered.
  const answerWithDialog = async (opened) => {
    if (net) net.end();
    if (startedHarvest) _injectFn(tabId, _fsbHarvestStopInPage, [harvestToken]);
    if (response && typeof response === 'object') {
      const held = typeof dialogWatch.duringTool === 'function' ? dialogWatch.duringTool(tabId, toolDef.name) : null;
      response = _withOpenedDialog(response, held);
      response.change_report = _dialogChangeReport(beforeUrl, await _safeGetTabUrl(tabId), opened);
    }
    finishTiming({ dialog: true });
    return response;
  };
  const dialog = openDialog();
  if (dialog) return answerWithDialog(dialog);
  // One can still open in the waits below: when the answer to a request the
  // action started arrives, or from a timer. The page then runs nothing until
  // the dialog is answered, so a wait on it ends there, with null.
  const unlessBlocked = async (wait) => (openDialog() ? null : unlessDialogOpens(tabId, wait()));

  if (!startedHarvest) {
    finishTiming({ harvested: false });
    return response;
  }

  // The page settles before the stop: in the action's own last wait when it
  // stood for this one, else in the page as the stop's first step (one
  // injection), cut off by the 500 ms safety net. partial:true when the page
  // was too slow to settle and stop within it.
  let partial = false;
  let reportCrossOrigin = false;
  let requestsPending = false;
  // The stop is told how the start read the page (`wide`).
  const stopArgs = (settle) => (fast ? [harvestToken, settle, true] : settle ? [harvestToken, settle] : [harvestToken]);
  try {
    const settleFrom = Date.now();
    let stop = null;
    if (net) {
      // The action's own waits, when they stood for this one, have used part
      // of the window already: all of it when the action saw no effect and
      // kept looking (content/actions.js fsbAwaitLateEffect).
      const { quietMs } = _FAST_SETTLE;
      const usedMs = settled ? (settledMs === null ? _FAST_SETTLE.minMs : settledMs) : 0;
      const windowEndsAt = settleFrom + Math.max(0, _CHANGE_REPORT_SETTLE.capMs - usedMs);
      // An answer that has just arrived still has to reach the page. A page
      // that did not come to rest in twice the window (it changes all the
      // time) will not do so for its latest answer either.
      const restless = usedMs >= 2 * _CHANGE_REPORT_SETTLE.capMs;
      const answered = () => !restless && net.seen() > 0 && Date.now() - net.lastActivityAt() < quietMs;
      // An action that waited itself has judged whether it reached the page:
      // what its answers set in motion is all there is left to wait for.
      const stillMs = settled ? quietMs : _FAST_SETTLE.stillMs;
      // The answer to one request often starts the next. The watch stays open
      // while an answer is given its time to reach the page, and what began
      // meanwhile is waited for in its turn, to the end of the window. (What a
      // page that replaced this one asks for is runActionAcrossNavigation's.)
      let stale = false;
      do {
        stale = !!stop && net.busy();
        if (net.busy()) requestsPending = !(await unlessBlocked(() => net.idle(windowEndsAt)));
        clock.lap('requests');
        if ((settled || stop) && !answered()) break;
        const capMs = Math.max(quietMs, windowEndsAt - Date.now());
        stop = await unlessBlocked(() => _injectFn(tabId, _fsbHarvestStopInPage,
          stopArgs({ quietMs, stillMs, keep: true, capMs, deadline: settleFrom + _CHANGE_REPORT_SAFETY_NET_MS }),
          _CHANGE_REPORT_SAFETY_NET_MS + _PAGE_INJECTION_TIMEOUT_MS));
        stale = false;
        clock.lap('settle');
      } while (stop && !stop.replaced && !requestsPending && Date.now() < windowEndsAt);
      // One that began as the window ended.
      if (stop && !stop.replaced && net.busy()) requestsPending = true;
      net.end();
      // The harvest was kept for another stop: a last one, or nobody's.
      if (stale) stop = (await unlessBlocked(() => _injectFn(tabId, _fsbHarvestStopInPage, stopArgs(null)))) || stop;
      else if (stop && !stop.replaced) _injectFn(tabId, _fsbHarvestStopInPage, [harvestToken, { drop: true }]);
    } else if (!settled) {
      stop = await unlessBlocked(() => _injectFn(tabId, _fsbHarvestStopInPage,
        stopArgs({ ..._CHANGE_REPORT_SETTLE, deadline: settleFrom + _CHANGE_REPORT_SAFETY_NET_MS }),
        _CHANGE_REPORT_SAFETY_NET_MS + _PAGE_INJECTION_TIMEOUT_MS));
    }
    const settledIn = Date.now() - settleFrom;
    clock.lap('settle');

    const afterUrl = await _safeGetTabUrl(tabId);
    const beforeOrigin = _originOf(beforeUrl);
    const afterOrigin = _originOf(afterUrl);
    const crossOrigin = !!(beforeOrigin && afterOrigin && beforeOrigin !== afterOrigin);
    reportCrossOrigin = crossOrigin;

    // The stop itself, after the action's own wait, or after a settle whose
    // injection failed at once (a document being replaced), as it once
    // followed the separate wait. Never on the far side of an origin change.
    if (!crossOrigin && !stop && (settled || settledIn < _CHANGE_REPORT_SAFETY_NET_MS)) {
      stop = await unlessBlocked(() => _injectFn(tabId, _fsbHarvestStopInPage, stopArgs(null)));
    }
    const lateDialog = openDialog();
    if (lateDialog) return await answerWithDialog(lateDialog);
    partial = stop ? stop.settle_partial === true : Date.now() - settleFrom >= _CHANGE_REPORT_SAFETY_NET_MS;
    clock.lap('stop');

    const builders = _resolveChangeReportBuilders();
    if (!builders) {
      // Builder unavailable; clean up the page-side handle and skip.
      if (!crossOrigin) await _injectFn(tabId, _fsbHarvestStopInPage, [harvestToken]);
      finishTiming({ built: false });
      return response;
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
      { crossOrigin, settleMs, mutationCount, ...(fast ? { serialized: true } : {}) }
    );
    if (partial) raw.partial = true;
    // Requests the action started were still in flight when the window closed.
    if (requestsPending) {
      raw.requests_pending = true;
      // An action that could not confirm its effect answers without a report
      // (the MCP server words it as "outcome unknown"), so its reason says it.
      if (response && typeof response === 'object' && response.outcome === 'unknown'
          && typeof response.error === 'string' && response.error) {
        response.error += ' A request the action started had not been answered yet.';
        response.requests_pending = true;
      }
    }
    const capped = builders.applyChangeReportSizeCap(raw);
    const report = capped && capped.report ? capped.report : raw;
    const truncated = !!(capped && capped.truncated);

    if (response && typeof response === 'object') {
      response.change_report = report;
      if (truncated) response.change_report_hint = 'truncated; call read_page for full state';
    }
    clock.lap('report');
  } catch (err) {
    // Never block tool response on report failure.
    try {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[FSB MCP Dispatcher] change_report harvest failed:', err && err.message ? err.message : err);
      }
    } catch (_) { /* logging never throws */ }
  }

  finishTiming({ partial, crossOrigin: reportCrossOrigin, settled, ...(net ? { adaptive: true } : {}) });
  return response;
}

// =============================================================================
// The page in results (#195, #223, behind fsbMcpPageInResults)
// =============================================================================
//
// A call that changes the page answers with what an agent would read next,
// in `page`: the text get_page_snapshot gives for format "outline", without
// the title and URL lines (the result says them itself) and 3,000 characters
// at most.
//   navigate, open_tab, refresh,  the outline of the page the tab shows now
//   go_back, go_forward,
//   switch_tab
//   every other call that acts    the lines that changed since the page last
//                                 gave an outline (diff: true), with the
//                                 text that is new on the page; the whole
//                                 outline of a page that has given none, as
//                                 after a click that opened it
// Its refs are good for the next call, so a step is one call where it was an
// action and a read. A page that cannot be read (a dialog is open, a browser
// page, a page that did not load, no answer within 1.5 s) leaves the result
// as it was: no call fails, or waits long, for its page.

const _PAGE_IN_RESULT = Object.freeze({ chars: 3000, waitMs: 1500 });
const _PAGE_IN_RESULT_WHOLE = Object.freeze(['navigate', 'open_tab', 'refresh', 'go_back', 'go_forward', 'switch_tab']);
// Tools without a change report that change what the page shows all the
// same: a search opens its results, a pointer over a menu opens it, and a
// list that loads as it is scrolled grows.
const _PAGE_IN_RESULT_ALSO = Object.freeze(['search', 'hover', 'scroll']);

// 'outline' or 'diff', or null for a call whose result gets no page.
function _fsbPageInResultKind(toolNameOrVerb, params, result) {
  if (!result || typeof result !== 'object' || result.success !== true) return null;
  let def = null;
  try {
    def = (typeof _mcp_getToolByNameOrVerb === 'function') ? _mcp_getToolByNameOrVerb(toolNameOrVerb) : null;
  } catch (_) { def = null; }
  // The tools that act are the ones that report what they changed, less
  // close_tab, whose page is gone. No tool that only reads is among them.
  if (!def || def.name === 'close_tab') return null;
  if (def._emitChangeReport !== true && !_PAGE_IN_RESULT_ALSO.includes(def.name)) return null;
  // A script is mostly run to read a value; report: true asks what it changed.
  if (def.name === 'execute_js' && !(params && params.report === true)) return null;
  // A page that did not load, or one that has not come yet.
  if (result.loaded === false) return null;
  if (result.status === 'loading' && result.pending !== true) return null;
  if (_PAGE_IN_RESULT_WHOLE.includes(def.name)) {
    // switch_tab shows a page that was there before the call. The others
    // can answer at commit (wait_until: "commit"), when there is no page yet.
    return (def.name === 'switch_tab' || result.loaded === true || result.pending === true) ? 'outline' : null;
  }
  return 'diff';
}

// The text for `page`, or null. `send` reaches the content script of the
// page's own document.
async function _fsbReadPageForResult(tabId, kind, send) {
  const readFrames = fsbMcpFrames === true;
  const options = { bare: true, texts: true, maxChars: _PAGE_IN_RESULT.chars, ...(kind === 'diff' ? { diff: true } : {}) };
  // notAfter: the page does not take an outline that reaches it after this
  // call has given up on it.
  const notAfter = Date.now() + _PAGE_IN_RESULT.waitMs;
  let own = null;
  const read = (async () => {
    own = await send({ action: 'getOutline', options: { ...options, notAfter, ...(readFrames ? { frames: true } : {}) } });
    if (readFrames && own && own.success === true && typeof own.outline === 'string') {
      return fsbOutlineWithFrames(tabId, own, options);
    }
    return own;
  })();
  read.catch(() => {});
  let timer = null;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve('late'), _PAGE_IN_RESULT.waitMs); });
  let outline = null;
  try {
    outline = await Promise.race([read, late]);
  } catch (_error) {
    outline = null;
  } finally {
    clearTimeout(timer);
  }
  if (outline === 'late') {
    // The page answered and its frames did not: the page's own lines stand,
    // since its next diff starts from them.
    if (!own || own.success !== true || typeof own.outline !== 'string') return null;
    outline = { ...own, outline: own.outline.replace(/ \[frame:-?\d+\]$/gm, ' (not read)') };
  }
  if (!outline || outline.success !== true || typeof outline.outline !== 'string') return null;
  let text = outline.outline;
  // Frames the outline does not read are said with the whole page, not with
  // every change.
  if (outline.mode !== 'diff' && typeof outline.note === 'string' && outline.note) text += `\n> ${outline.note}`;
  return _fsbFitPageInResult(text);
}

// The outline keeps to the limit by listing fewer elements; this cut is for
// what it does not count (the lines of frames, a note).
function _fsbFitPageInResult(text) {
  const limit = _PAGE_IN_RESULT.chars;
  if (text.length <= limit) return text;
  const rest = '> The rest is not listed here; get_page_snapshot lists it.';
  const room = limit - rest.length - 1;
  const lineEnd = text.lastIndexOf('\n', room);
  return `${text.slice(0, lineEnd > 0 ? lineEnd : room)}\n${rest}`;
}

/**
 * The result of a call with the page in it, or the result as it was.
 *
 * @param {Object} ctx
 * @param {number} ctx.tabId - the tab the call left its page in
 * @param {string} ctx.toolName - MCP tool name or wire verb
 * @param {Object} ctx.params - the call's arguments
 * @param {Object} ctx.result - the call's result
 * @param {Function} ctx.send - async (message) => the answer of the content
 *   script in the tab's own document
 * @param {string} [ctx.only] - 'outline' or 'diff': the caller's place in
 *   the call is right for that kind alone (a navigation's page is read
 *   where its route answers, an action's after its change report)
 * @returns {Promise<Object>} the result, with `page` when the page was read
 */
async function fsbPageForResult(ctx) {
  const result = ctx && ctx.result;
  if (fsbMcpPageInResults !== true) return result;
  try {
    const tabId = Number.isFinite(ctx.tabId) ? ctx.tabId : null;
    const kind = _fsbPageInResultKind(ctx.toolName, ctx.params, result);
    if (!kind || (ctx.only && ctx.only !== kind)) return result;
    if (tabId === null || typeof ctx.send !== 'function') return result;
    // A JavaScript dialog blocks its page until it is answered.
    const dialogWatch = typeof globalThis !== 'undefined' ? globalThis.FsbDialogWatch : null;
    if (dialogWatch && typeof dialogWatch.current === 'function' && dialogWatch.current(tabId)) return result;
    const tab = await _safeGetTab(tabId);
    if (!tab || isRestrictedMcpUrl(tab.url || '')) return result;
    const text = await _fsbReadPageForResult(tabId, kind, ctx.send);
    return text === null ? result : { ...result, page: text };
  } catch (_error) {
    return result;
  }
}

// =============================================================================
// Actions answered by the navigation they start
// =============================================================================
//
// An action that navigates the tab (a click on a link, Enter in a search box)
// unloads the page before its content script can answer, and the message
// connection closes. On its own a closed connection is an unknown outcome.
// When the tab also navigated after the action was sent (its URL changed, or
// its main frame committed a new document), the action is reported as a
// success that navigated, with the tab's new URL and title.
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
// A page can also answer while it is leaving: it keeps running until the new
// one arrives, and a click has long been judged by then when the server is
// slow. The content script marks such an answer (content/messaging.js
// _fsbUnloading), and the action is reported as if the connection had closed.
// This navigation is known to have begun, so it gets as long as a page load
// does, commit and load together. The page's own answer stands when the
// navigation ends without a new page (a download, an empty answer, a stop, a
// "Leave site?" answered with stay), and when the action failed for a reason
// of its own. One still on its way at the limit is said to be: the page's
// answer gains navigationTriggered and pending. A page that asked "Leave
// site?" does not take its leaving as the action's effect (content/actions.js
// askedToLeave), and an answer it stayed for says that it asked. (In Chrome
// the open dialog has answered the action by then, utils/dialog-watch.js.)

const ACTION_NAVIGATION_WAIT_MS = 1000;
// How often the tab is looked at again once a navigation failed while another
// one still seems to be on its way.
const _NAVIGATION_FAILED_RECHECK_MS = 150;

// Records the main-frame navigations of one tab from the moment it is called,
// so one that lands before the caller looks is not missed. New documents,
// fragment changes and history-state changes all count; with
// newDocumentsOnly, only new documents do. With failures, navigations that
// ended without a new page are counted too, apart from the others, and
// errorPage() is the error of the one whose error page the tab shows. Null
// where the browser offers no navigation events.
function watchTabCommits(tabId, options) {
  const events = (typeof chrome !== 'undefined' && chrome.webNavigation) ? chrome.webNavigation : null;
  if (!Number.isFinite(tabId) || !events || !events.onCommitted
      || typeof events.onCommitted.addListener !== 'function') return null;
  const newDocumentsOnly = !!(options && options.newDocumentsOnly === true);
  const commits = [];
  const listeners = [];
  let seq = 0;
  let failures = 0;
  let errorPage = null;
  let wake = null;
  let disposed = false;
  const record = (details, newDocument) => {
    if (!details || details.tabId !== tabId || details.frameId !== 0) return;
    if (newDocument) errorPage = null;
    commits.push({ seq: ++seq, url: typeof details.url === 'string' ? details.url : '', newDocument });
    if (commits.length > 8) commits.shift();
    if (wake) wake();
  };
  const listen = (event, listener) => {
    if (!event || typeof event.addListener !== 'function') return;
    try { event.addListener(listener); listeners.push([event, listener]); } catch (_) { /* best-effort */ }
  };
  listen(events.onCommitted, (details) => record(details, true));
  if (!newDocumentsOnly) {
    listen(events.onReferenceFragmentUpdated, (details) => record(details, false));
    listen(events.onHistoryStateUpdated, (details) => record(details, false));
  }
  if (options && options.failures === true) {
    listen(events.onErrorOccurred, (details) => {
      if (!details || details.tabId !== tabId || details.frameId !== 0) return;
      failures += 1;
      if (details.error !== _NAVIGATION_ABORTED) {
        errorPage = typeof details.error === 'string' && details.error ? details.error : 'The page did not load.';
      }
      if (wake) wake();
    });
  }
  const find = (accept, afterSeq) => {
    for (const commit of commits) {
      if (commit.seq > afterSeq && accept(commit)) return commit;
    }
    return null;
  };
  return {
    lastSeq() {
      return commits.length > 0 ? commits[commits.length - 1].seq : 0;
    },
    failures() {
      return failures;
    },
    errorPage() {
      return errorPage;
    },
    // The first navigation after afterSeq that accept() takes, or null at the
    // deadline, once the watcher is disposed, or, given afterFailures, once
    // more navigations than that have failed.
    async waitFor(accept, deadline, afterSeq, afterFailures) {
      const take = typeof accept === 'function' ? accept : () => true;
      for (;;) {
        const hit = find(take, afterSeq || 0);
        if (hit) return hit;
        if (Number.isFinite(afterFailures) && failures > afterFailures) return null;
        const remaining = deadline - Date.now();
        if (disposed || remaining <= 0) return null;
        await new Promise((resolve) => {
          const timer = setTimeout(done, remaining);
          function done() { clearTimeout(timer); if (wake === done) wake = null; resolve(); }
          wake = done;
        });
      }
    },
    dispose() {
      disposed = true;
      while (listeners.length > 0) {
        const [event, listener] = listeners.pop();
        try { event.removeListener(listener); } catch (_) { /* best-effort */ }
      }
      if (wake) wake();
    }
  };
}

// =============================================================================
// When a navigation tool answers (wait_until)
// =============================================================================
//
// navigate, open_tab, go_back, go_forward and refresh answer when the
// navigation has committed: the page has started to arrive, and a read sent
// at once may find it half built. wait_until says how much longer to wait:
//
//   commit  no longer;
//   load    until the page's load event;
//   settle  after that, until its requests and its DOM have been quiet for
//           120 ms, 1 s at most. The requests are watched from before the
//           navigation, so one the page sent as it loaded is waited for.
//           Where they cannot be (Safari, a tab with no debugger session, a
//           step through the history), the DOM has to be quiet for 500 ms.
//
// The default is load, and an action whose click or Enter opened a new page
// waits for that page the same way. With adaptive waits (fsbMcpFastWaits)
// and the page in results (fsbMcpPageInResults) both off, it is commit. A
// page whose load event has not come 2 s after its DOM was parsed, 5 s after
// the page arrived (a script in it that never comes keeps its DOM from being
// parsed), or 10 s after the wait began, is answered as it is, with pending:
// true: it can be read, and something on it is still loading. The wait
// follows the browser's own events; nothing is polled.

const _PAGE_WAITS = Object.freeze(['commit', 'load', 'settle']);
const _PAGE_LOAD = Object.freeze({ capMs: 10000, afterCommitMs: 5000, afterDomMs: 2000 });
const _PAGE_SETTLE = Object.freeze({ quietMs: 120, unwatchedQuietMs: 500, capMs: 1000 });

function _fsbPageWaitFor(params) {
  const asked = params && typeof params.wait_until === 'string' ? params.wait_until : null;
  if (asked && _PAGE_WAITS.includes(asked)) return asked;
  return (fsbMcpFastWaits === true || fsbMcpPageInResults === true) ? 'load' : 'commit';
}

function _fsbReadyStateInPage() {
  return document.readyState;
}

// Resolves { quiet: true } once nothing under the document changed for
// quietMs, { quiet: false } after maxMs.
function _fsbDomQuietInPage(quietMs, maxMs) {
  return new Promise((resolve) => {
    let observer = null;
    let quietTimer = null;
    let capTimer = null;
    const end = (quiet) => {
      try { if (observer) observer.disconnect(); } catch (_) { /* idempotent */ }
      clearTimeout(quietTimer);
      clearTimeout(capTimer);
      resolve({ quiet });
    };
    const rest = () => {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => end(true), quietMs);
    };
    try {
      observer = new MutationObserver(rest);
      observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    } catch (_) { end(true); return; }
    capTimer = setTimeout(() => end(false), maxMs);
    rest();
  });
}

// What Chrome reports for a navigation that ended without a page: a download,
// one that another navigation replaced, a load that was stopped. It never
// shows an error page.
const _NAVIGATION_ABORTED = 'net::ERR_ABORTED';

// Follows the load of the document in a tab's main frame from the moment it
// is called, so an event that comes before the caller looks is not missed.
// Null where the browser offers no navigation events.
function watchTabLoad(tabId) {
  const events = (typeof chrome !== 'undefined' && chrome.webNavigation) ? chrome.webNavigation : null;
  if (!Number.isFinite(tabId) || !events || !events.onCompleted
      || typeof events.onCompleted.addListener !== 'function') return null;
  const listeners = [];
  let commits = 0;
  let arrivedAt = 0;
  let domAt = 0;
  let loaded = false;
  let failed = null;
  let aborted = false;
  let gone = false;
  let wake = null;
  let disposed = false;
  // True while until() waits for a navigation that has not committed.
  let waitingForCommit = false;
  let requests = null;
  const changed = () => { if (wake) wake(); };
  const mainFrame = (details) => !!details && details.tabId === tabId && details.frameId === 0;
  const listen = (event, listener) => {
    if (!event || typeof event.addListener !== 'function') return;
    try { event.addListener(listener); listeners.push([event, listener]); } catch (_) { /* best-effort */ }
  };
  listen(events.onCommitted, (details) => {
    if (!mainFrame(details)) return;
    commits += 1; arrivedAt = Date.now(); domAt = 0; loaded = false; failed = null; aborted = false;
    changed();
  });
  listen(events.onDOMContentLoaded, (details) => {
    if (!mainFrame(details)) return;
    domAt = Date.now();
    changed();
  });
  listen(events.onCompleted, (details) => {
    if (!mainFrame(details)) return;
    loaded = true;
    if (!domAt) domAt = Date.now();
    changed();
  });
  listen(events.onErrorOccurred, (details) => {
    if (!mainFrame(details)) return;
    if (details.error === _NAVIGATION_ABORTED) aborted = true;
    else failed = typeof details.error === 'string' && details.error ? details.error : 'The page did not load.';
    changed();
  });
  // The tab's own status, for a page whose load event the navigation events
  // do not report (an error page). While a navigation has yet to commit it
  // describes the page being left.
  listen(chrome.tabs && chrome.tabs.onUpdated, (updatedId, changeInfo) => {
    if (updatedId !== tabId || !changeInfo || changeInfo.status !== 'complete' || waitingForCommit) return;
    loaded = true;
    changed();
  });
  listen(chrome.tabs && chrome.tabs.onRemoved, (removedId) => {
    if (removedId !== tabId) return;
    gone = true;
    changed();
  });
  // A page that opens a dialog while it loads is held there until the dialog
  // is answered, so its load event cannot come.
  listen(globalThis.FsbDialogWatch?.onOpened, (openedTabId) => {
    if (openedTabId === tabId) changed();
  });
  const pause = (ms) => new Promise((resolve) => {
    const timer = setTimeout(done, Math.max(0, ms));
    function done() { clearTimeout(timer); if (wake === done) wake = null; resolve(); }
    wake = done;
  });
  return {
    /**
     * Resolves { state } once the document has loaded ('complete'), failed
     * ('failed', with error), its tab closed ('gone'), a JavaScript dialog
     * stopped it ('dialog'), or a limit passed: 'interactive' when its DOM is
     * parsed, 'loading' when not even that.
     * awaitCommit: the caller asked for a navigation it has not seen commit.
     * onlyCommit: 'committed' once the page has started to arrive.
     */
    async until({
      capMs = _PAGE_LOAD.capMs, afterCommitMs = _PAGE_LOAD.afterCommitMs, afterDomMs = _PAGE_LOAD.afterDomMs,
      awaitCommit = false, onlyCommit = false
    } = {}) {
      const beganAt = Date.now();
      const capAt = beganAt + capMs;
      // What happened before the watch opened shows on the tab and in its page.
      let tab = await _safeGetTab(tabId);
      if (!tab) return { state: 'gone' };
      waitingForCommit = commits === 0 && (!!tab.pendingUrl || (awaitCommit && (!tab.url || tab.url === 'about:blank')));
      // A navigation the caller asked for in a tab it opened leaves no page
      // whose aborted load could be reported in its place. Once a page is
      // there, an aborted navigation is not its end: it may be a download the
      // page started, or the page may be about to give way to another. A page
      // whose own load was stopped shows it in the tab's status.
      const failure = () => {
        if (!waitingForCommit) return failed;
        return awaitCommit ? failed || (aborted ? _NAVIGATION_ABORTED : null) : null;
      };
      if (waitingForCommit && failure()) return { state: 'failed', error: failure() };
      if (!waitingForCommit && !loaded && !failed && !onlyCommit) {
        if (tab.status === 'complete') loaded = true;
        else if (!domAt && !hasOpenDialog(tabId)) {
          const seenCommits = commits;
          const readyState = await unlessDialogOpens(tabId, _injectFn(tabId, _fsbReadyStateInPage, []));
          if (seenCommits === commits && !domAt) {
            if (readyState === 'complete') loaded = true;
            if (readyState === 'complete' || readyState === 'interactive') domAt = Date.now();
          }
        }
      }
      for (;;) {
        if (gone) return { state: 'gone' };
        if (waitingForCommit && commits > 0) waitingForCommit = false;
        if (failure()) return { state: 'failed', error: failure() };
        if (!waitingForCommit && loaded) return { state: 'complete' };
        if (!waitingForCommit && onlyCommit) return { state: 'committed' };
        if (hasOpenDialog(tabId)) return { state: 'dialog' };
        const now = Date.now();
        // A page that was there before the watch opened counts from this wait.
        const limit = waitingForCommit ? capAt
          : Math.min(capAt, (arrivedAt || beganAt) + afterCommitMs, domAt ? domAt + afterDomMs : Infinity);
        if (disposed || now >= limit) {
          // An event the browser never sent must not cost the page its state.
          tab = await _safeGetTab(tabId);
          if (!tab) return { state: 'gone' };
          if (!waitingForCommit && tab.status === 'complete' && !tab.pendingUrl) return { state: 'complete' };
          return { state: !waitingForCommit && domAt ? 'interactive' : 'loading' };
        }
        await pause(limit - now);
      }
    },
    /**
     * Opens a watch on the tab's requests too (utils/net-quiet.js), where the
     * tab has a debugger session. Called before the navigation is asked for,
     * so that it sees every request of the new page.
     */
    async watchRequests() {
      const opened = (await globalThis.FsbNetQuiet?.watch?.(tabId)) || null;
      if (disposed) opened?.end();
      else requests = opened;
    },
    /** That watch, or null when there is none. */
    requests: () => requests,
    dispose() {
      disposed = true;
      if (requests) requests.end();
      requests = null;
      while (listeners.length > 0) {
        const [event, listener] = listeners.pop();
        try { event.removeListener(listener); } catch (_) { /* best-effort */ }
      }
      changed();
    }
  };
}

// For settle, has a watchTabLoad watch the page's requests as well.
function _fsbWatchPageRequests(watch, params) {
  return watch && _fsbPageWaitFor(params) === 'settle' ? watch.watchRequests() : null;
}

// True once the tab's requests and its DOM were quiet together for quietMs,
// false when they were not by the deadline or a dialog stopped the page. `net`
// is a watch on its requests, or null: the DOM alone then decides.
async function _fsbAwaitPageQuiet(tabId, net, deadlineAt, quietMs = _PAGE_SETTLE.quietMs) {
  for (;;) {
    if (hasOpenDialog(tabId)) return false;
    if (net && net.busy() && !(await unlessDialogOpens(tabId, net.idle(deadlineAt)))) return false;
    const left = deadlineAt - Date.now();
    if (left <= 0) return false;
    const dom = await unlessDialogOpens(tabId, _injectFn(tabId, _fsbDomQuietInPage,
      [quietMs, Math.max(quietMs, left)], left + quietMs + _PAGE_INJECTION_TIMEOUT_MS));
    if (!dom) return false;
    const requestsQuiet = !net || (!net.busy() && Date.now() - net.lastActivityAt() >= quietMs);
    if (dom.quiet === true && requestsQuiet) return true;
    if (Date.now() >= deadlineAt) return false;
  }
}

/**
 * Waits as wait_until asks for the page a navigation tool brought into a
 * tab, and resolves what its result gains: for commit null (nothing more is
 * known than before), or { status: 'loading' } in a tab opened for the page,
 * else { loaded: true }, or { pending: true, status: 'loading' } for a page
 * still loading at the limit, or { loaded: false, loadError } for one that
 * failed; with settle, also { settled }. A page that shows a JavaScript dialog
 * is answered at once, with { dialog, note }: it loads no further, and nothing
 * runs there, until the dialog is answered.
 * `watch` is a watchTabLoad opened before the navigation was asked for, when
 * the caller could open one; it is disposed here. `options.tool` names the
 * tool that waits.
 */
async function _fsbAwaitPageLoad(tabId, params, watch, options) {
  const mode = (options && options.mode) || _fsbPageWaitFor(params);
  const awaitCommit = !!(options && options.awaitCommit);
  // The page has started to arrive in a tab that was there before: navigate
  // has seen it. A tab opened for the page has only been asked for it, and
  // shows about:blank, which no tool can read, until the server answers.
  const seen = mode === 'commit' && !awaitCommit;
  const loadWatch = watch || (seen ? null : watchTabLoad(tabId));
  if (seen || !loadWatch) {
    if (loadWatch) loadWatch.dispose();
    return null;
  }
  // Opened now, a watch does not see the requests the page has already sent:
  // it only adds those still to come to what the DOM shows.
  let lateNet = null;
  try {
    const net = loadWatch.requests();
    if (mode === 'settle' && !net) lateNet = await _fsbWatchRequests(tabId);
    const load = await loadWatch.until({
      awaitCommit,
      onlyCommit: mode === 'commit',
      ...(options && Number.isFinite(options.capMs) ? { capMs: options.capMs } : {})
    });
    const gained = load.state === 'complete' ? { loaded: true }
      : load.state === 'committed' ? { status: 'loading' }
        : load.state === 'failed' ? { loaded: false, loadError: load.error }
          : load.state === 'gone' ? { loaded: false }
            : { pending: true, status: 'loading' };
    if (mode === 'settle' && (load.state === 'complete' || load.state === 'interactive')) {
      gained.settled = await _fsbAwaitPageQuiet(tabId, net || lateNet, Date.now() + _PAGE_SETTLE.capMs,
        net ? _PAGE_SETTLE.quietMs : _PAGE_SETTLE.unwatchedQuietMs);
    }
    const held = globalThis.FsbDialogWatch?.duringTool?.(tabId, (options && options.tool) || 'the page load');
    return held ? { ...gained, ...held } : gained;
  } catch (_error) {
    return null;
  } finally {
    loadWatch.dispose();
    if (lateNet) lateNet.end();
  }
}

async function _safeGetTab(tabId) {
  try {
    if (typeof chrome === 'undefined' || !chrome.tabs || typeof chrome.tabs.get !== 'function') return null;
    return (await chrome.tabs.get(tabId)) || null;
  } catch (_) { return null; }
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
// action was sent, with the number of new documents and of failed navigations
// `watcher` had recorded in its main frame by then. `announced`: the page said
// it was leaving, so the navigation has a moment to show on the tab, and null
// before the deadline means that it ended without a new page.
async function _awaitActionNavigation(tabId, before, watcher, deadline, announced = false) {
  if (!before || before.pending) return null;
  const showsBy = announced ? Math.min(deadline, Date.now() + ACTION_NAVIGATION_WAIT_MS) : 0;
  for (;;) {
    const seen = watcher ? watcher.lastSeq() : 0;
    const failures = watcher ? watcher.failures() : 0;
    const now = await _readTabDocument(tabId);
    if (!now) return null;
    const newDocument = before.documentId !== null && now.documentId !== null && now.documentId !== before.documentId;
    const failed = announced && failures > before.failures;
    // The page that announced a navigation is still there, and may change its
    // URL itself (history.pushState) before the new page comes. An error page
    // is not reported as a commit, but as a failure at a new URL.
    const urlMoved = before.url !== '' && now.url !== '' && now.url !== before.url
      && (!announced || newDocument || failed);
    const navigated = seen > before.commits || urlMoved;
    if (navigated && !now.pending) return now.tab;
    // A changed document id alone is not taken as a navigation: it only says
    // that a commit is about to be reported. Safari has no pendingUrl: there
    // the tab's status shows a navigation the page announced.
    const commitDue = now.pending || newDocument
      || (announced && !failed && before.tab.status === 'complete' && now.tab.status === 'loading');
    if (failed && !commitDue) return null;
    let until = commitDue ? deadline : showsBy;
    if (!watcher || Date.now() >= until) return navigated ? now.tab : null;
    // After a failure the tab may not show its end yet, or it may be on its
    // way to another page (a second navigation cancels the first).
    if (failed) until = Math.min(until, Date.now() + _NAVIGATION_FAILED_RECHECK_MS);
    const commit = await watcher.waitFor(() => true, until, seen, announced ? failures : undefined);
    if (!commit && !announced) return navigated ? now.tab : null;
  }
}

// Whether the page marked its answer as given while it was leaving: 'asked'
// when it asked "Leave site?" first, else true. The marks are internal and
// are taken off here.
function _takeUnloadMark(response) {
  if (!response || typeof response !== 'object' || response._fsbUnloading === undefined) return false;
  const leaving = response._fsbUnloading === true && (response._fsbAskedToLeave === true ? 'asked' : true);
  delete response._fsbUnloading;
  delete response._fsbAskedToLeave;
  return leaving;
}

const _ASKED_TO_LEAVE_NOTE = 'The page asked "Leave site?" and is still open. If the answer was to stay, nothing was opened or submitted. Read the page before acting on it.';

function _actionAnsweredByNavigation(toolNameOrVerb) {
  let def = null;
  try {
    def = (typeof _mcp_getToolByNameOrVerb === 'function') ? _mcp_getToolByNameOrVerb(toolNameOrVerb) : null;
  } catch (_) { def = null; }
  if (!def || def._route !== 'content' || def._readOnly === true || def.name === 'fill_sheet') return null;
  return def.name;
}

/**
 * Run one content-script action. When its connection closes and the tab
 * navigated after the action was sent, or the page answered while it was
 * leaving, the navigation is the answer (see the section comment); every
 * other response is returned as execute() gave it.
 *
 * @param {Object} ctx
 * @param {string} ctx.toolName - MCP tool name or wire verb
 * @param {number} ctx.tabId - the tab the action runs in
 * @param {Function} ctx.execute - async () => response
 * @param {Function} ctx.connectionClosed - () => true once the action was sent
 *   and its connection closed before an answer
 * @returns {Promise<Object>} the response, or a success that names the navigation
 */
async function runActionAcrossNavigation(ctx) {
  const execute = ctx && ctx.execute;
  if (typeof execute !== 'function') {
    return { success: false, error: 'runActionAcrossNavigation requires execute callback' };
  }
  const tabId = Number.isFinite(ctx.tabId) ? ctx.tabId : null;
  const toolName = _actionAnsweredByNavigation(ctx.toolName);
  if (tabId === null || typeof ctx.connectionClosed !== 'function' || !toolName) {
    const answer = await execute();
    _takeUnloadMark(answer);
    return answer;
  }
  const watcher = watchTabCommits(tabId, { newDocumentsOnly: true, failures: true });
  try {
    // Read before the action is sent. A click can start, and even commit, its
    // navigation within a few milliseconds, so a read made alongside the send
    // would already show the new page and hide the navigation.
    const sentFrom = await _readTabDocument(tabId).then(
      (doc) => (doc ? {
        ...doc, commits: watcher ? watcher.lastSeq() : 0, failures: watcher ? watcher.failures() : 0
      } : null),
      () => null
    );
    const response = await execute();
    const closed = ctx.connectionClosed() === true;
    const mark = _takeUnloadMark(response);
    const leaving = !!mark && !closed;
    if (!closed && !leaving) return response;
    if (!response || typeof response !== 'object') return response;
    // A closed connection leaves an unknown outcome to replace; a page that
    // answered may have confirmed its action, or not. What failed before it
    // ran did not open the page.
    if (closed && response.success === true) return response;
    if (response.success !== true && response.mayHaveExecuted !== true) return response;
    const deadline = Date.now() + (leaving ? _PAGE_LOAD.capMs : ACTION_NAVIGATION_WAIT_MS);
    try {
      const tab = await _awaitActionNavigation(tabId, sentFrom, watcher, deadline, leaving);
      if (!tab) {
        if (leaving && Date.now() >= deadline) return { ...response, navigationTriggered: true, pending: true };
        return leaving && mark === 'asked'
          ? { ...response, note: response.note ? `${response.note} ${_ASKED_TO_LEAVE_NOTE}` : _ASKED_TO_LEAVE_NOTE } : response;
      }
      // With adaptive waits, or with the page in results, the page the
      // action opened is waited for as navigate waits for its own
      // (wait_until: load). A watch opened now has missed the failure that
      // brought an error page, which loads like any other page.
      const errorPage = watcher && watcher.failures() > sentFrom.failures ? watcher.errorPage() : null;
      const pageWait = !(fsbMcpFastWaits === true || fsbMcpPageInResults === true) ? null
        : errorPage ? { loaded: false, loadError: errorPage }
          : await _fsbAwaitPageLoad(tabId, null, null, {
            tool: toolName, mode: 'load', ...(leaving ? { capMs: Math.max(0, deadline - Date.now()) } : {})
          });
      const shown = pageWait ? ((await _safeGetTab(tabId)) || tab) : tab;
      // What the page said of the action itself and nobody else can: the
      // dialogs it answered, a warning about how the input was sent.
      const said = {};
      if (leaving) {
        for (const key of ['dialogs', 'note', 'warning']) if (response[key]) said[key] = response[key];
      }
      return sanitizeSingleTab(toolName, shown, { hadEffect: true, navigationTriggered: true, ...said, ...(pageWait || {}) });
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
  // Actions answered by the navigation they started.
  runActionAcrossNavigation,
  fsbStepThroughHistory,
  closeTabRefusal,
  watchTabCommits,
  watchTabLoad,
  _fsbAwaitPageLoad,
  ACTION_NAVIGATION_WAIT_MS,
  _getChangeReportsEnabled,
  _setChangeReportsEnabledForTest,
  _getFastWaits,
  _setFastWaitsForTest,
  _getFrames,
  _setFramesForTest,
  _getPageInResults,
  _setPageInResultsForTest,
  fsbPageForResult,
  fsbParseFrameRef,
  fsbSendToFrame,
  fsbChildFrames,
  fsbOutlineWithFrames,
  fsbReadFrames,
  fsbFrameTarget,
  fsbRunFrameAction,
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
  // client-label cache to chrome.storage.session, where the bar on the page
  // finds the name of the client that works in a tab.
  FSB_AGENT_CLIENT_LABELS_KEY,
  // Phase 66.1 settings routes and their write lock (test access).
  handleGetSettingsMessageRoute,
  handleSetSettingMessageRoute,
  fsbWriteSetting,
  _withSettingsWriteLock,
  SETTING_BUILT_IN_AI_OFF_HINT,
  // The hints capability refusals carry (test access).
  RECIPE_RECOVERY_HINTS,
  withRecipeRecoveryHint,
  // Phase 66.1 D-19 recording sanitizers (test access).
  sanitizeMcpMessageRequestForRecording,
  sanitizeMcpMessageResponseForRecording,
  // Extension pages are never an MCP target (test access).
  isMcpExtensionPageTarget,
  // The code a browser's own failure message stands for (test access).
  mcpBrowserFailureCode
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
  // The bridge hands content-script actions to this, so an action whose
  // navigation closed the connection reports the page it opened.
  globalThis.runActionAcrossNavigation = runActionAcrossNavigation;
  // The built-in autopilot's go_back and go_forward (ai/tool-executor.js).
  globalThis.fsbStepThroughHistory = fsbStepThroughHistory;
  // Frames (#223): the bridge routes an action whose selector is a frame ref,
  // and adds the frames' text to read_page.
  globalThis.fsbFrameTarget = fsbFrameTarget;
  globalThis.fsbRunFrameAction = fsbRunFrameAction;
  globalThis.fsbReadFrames = fsbReadFrames;
  globalThis.fsbFramesOn = _getFrames;
  // The page in results (#195): the bridge adds it to an action's result.
  globalThis.fsbPageForResult = fsbPageForResult;
  globalThis.fsbPageInResultsOn = _getPageInResults;
  // The bridge asks close_tab's active-tab check before it answers a
  // "Leave site?" dialog for the close.
  globalThis.closeTabRefusal = closeTabRefusal;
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
