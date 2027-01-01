import { FSB_EXTENSION_BRIDGE_URL } from './version.js';
import { PHONE_ONLY_HINT, onlyPhonesConnected } from './browser-routing.js';
import { protectedSessionTail } from './phone/interruption.js';
import { nothingAttachedNext, phoneNotConnectedText } from './phone/pairing-end.js';

export const FSB_ERROR_MESSAGES: Record<string, string> = {
  'extension_not_connected':
    `Extension WebSocket not connected. The FSB Chrome extension must be running with a WebSocket connection to ${FSB_EXTENSION_BRIDGE_URL}. Verify the extension is installed, enabled, and the browser is open.`,
  'no_active_tab':
    'No active browser tab found. Open a browser tab or use the navigate tool to go to a URL first.',
  'restricted_active_tab':
    'The active tab is a restricted/browser-internal page ({pageType}: {currentUrl}). Page-reading and interaction tools cannot run there because Chrome blocks content script injection. {restrictedRecovery}',
  'mcp_route_unavailable':
    'Missing direct MCP route for {tool} ({routeFamily}). {recoveryHint}',
  'task_already_running':
    'A task is already running. Wait for it to complete or use stop_task to cancel it. Read-only tools (read_page, get_dom_snapshot, list_tabs) still work while a task runs.',
  'element_not_found':
    'Element not found: {selector}. The selector did not match any element on the current page. Use get_dom_snapshot to see available elements and their selectors.',
  'navigation_failed':
    'Navigation to {url} failed. The URL may be invalid or unreachable. Verify the URL and try again.',
  'task_timeout':
    'Task timed out after {seconds} seconds. The automation did not complete within the allowed time. Try a simpler task or break it into smaller steps using manual mode tools.',
  'action_rejected':
    'Action rejected by the extension. The requested action could not be performed on the current page. Use read_page or get_dom_snapshot to check the current page state.',
  'content_script_failed':
    'Content script communication failed. The content script may not be injected or has lost connection. Try navigating to the page again.',
  'injection_failed':
    'Content script injection failed. The extension could not inject its scripts into the current page.',
  'PAGE_UNRESPONSIVE':
    'The page did not answer within the bounded wait. Navigation and tab close remain available. Inspect the page before retrying an action.',
  'ACTION_RESPONSE_TIMEOUT':
    'The operation exceeded its response deadline and may still be running. Wait and inspect its state before retrying.',
  'queue_timeout':
    'Tool call timed out waiting in queue. Another task is running and did not complete in time. Use stop_task to cancel the running task, or use read-only tools which bypass the queue.',
  'invalid_client_label':
    'The MCP client label is not on the trusted visual-session allowlist. Use one of the approved client names exactly as documented.',
  'visual_session_not_found':
    'The provided visual-session token does not match an active client-owned visual session. The token may be stale, already finalized, or already cleared. Omit session_token: the next action call that carries visual_reason and client starts a new visual session.',
  'visual_surface_busy':
    'The active visual surface is already owned by an FSB automation session. Wait for the current run to finish or stop it before starting a client-owned visual session.',
  'session_not_found':
    'The requested session id was not found in the active automation map or in the saved session history. The id may be stale, mistyped, or for a session that has been cleared.',
};

const DEFAULT_RESTRICTED_RECOVERY_TOOLS = ['navigate', 'open_tab', 'switch_tab', 'list_tabs'];
const LAYER_LABELS = {
  package: 'Package / version parity',
  configuration: 'Configuration',
  bridge: 'Bridge ownership',
  extension: 'Extension attachment',
  contentScript: 'Content script availability',
  pageResponsiveness: 'Page responsiveness',
  actionResponse: 'Action response deadline',
  toolRouting: 'Tool routing',
  agentScope: 'Agent scope',
  tabOwnership: 'Tab ownership',
  activeTabGuard: 'Active tab guard',
  restrictedPage: 'Restricted page',
  pageNavigation: 'Page navigation',
  pageState: 'Page state',
  pageDialog: 'Page dialog',
  tabVisibility: 'Tab visibility',
  visualSession: 'Visual session contract',
  sessionLookup: 'Session lookup',
  settings: 'Settings',
  capability: 'Capability',
  vault: 'FSB vault',
  vaultFill: 'FSB vault fill refused',
  browserChoice: 'Browser choice',
  tabUnavailable: 'Tab unavailable',
  fileAccess: 'File access',
  toolFailure: 'Tool failure',
} as const;

// Phase 66.1: the extension writes every SETTING_ sentence, Allowed clause and
// recovery hint; this is the one Next action used when a result carries none.
const SETTING_NEXT_ACTION_FALLBACK =
  'Call settings with only a key to see its type and allowed values, or with no arguments to list every setting.';

const CAPABILITY_ERROR_GUIDANCE = new Map<string, readonly [string, string]>([
  ['RECIPE_BAD_INPUT', ['The app rejected the capability inputs.', 'Check the parameter schema and supplied values.']],
  ['RECIPE_LOGGED_OUT', ['This capability requires a signed-in tab.', 'Sign in on the target tab before repeating the read.']],
  ['RECIPE_FORBIDDEN', ['The app refused access to this resource.', 'Check the active account and its access to the resource.']],
  ['RECIPE_HTTP_NOT_FOUND', ['The requested resource was not found.', 'Verify the resource identifier and the selected tab.']],
  ['RECIPE_ENDPOINT_RETIRED', ['The app says this endpoint has been retired.', 'Choose a different capability or use the app page.']],
  ['RECIPE_RATE_LIMITED', ['The app is limiting requests.', 'Wait before sending another request. Follow the retry delay if one is provided.']],
  ['RECIPE_TIMEOUT', ['The request exceeded its deadline.', 'Wait before repeating a read. Check the app state before repeating a write.']],
  ['RECIPE_NETWORK_ERROR', ['The request did not return a usable network result.', 'Check the connection before repeating a read. Check the app state before repeating a write.']],
  ['RECIPE_HTTP_5XX', ['The app returned a server error.', 'Wait before repeating a read. Check the app state before repeating a write.']],
  ['RECIPE_HTTP_4XX', ['The app rejected the request.', 'Check the current tab and the capability inputs.']],
  ['RECIPE_RESPONSE_TOO_LARGE', ['The response exceeded the capability size limit.', 'Use a narrower request or retrieve a smaller page.']],
  ['RECIPE_RESPONSE_SHAPE_INVALID', ['The app returned an unexpected response structure.', 'Try another verified capability or check the app page.']],
]);

// RECIPE_LOGGED_OUT with the reason 'redirected'. An app redirects a signed-out tab to its sign-in page, but
// also a request for something that was renamed or moved, and the browser does not say where a redirect leads.
const REDIRECTED_READ_GUIDANCE: readonly [string, string] = [
  'The app answered with a redirect. The tab may be signed out, or the resource may have been renamed or moved.',
  'Read the page. If it asks for a sign-in, that comes first. If not, open the resource there and use its current name or ID.',
];

// The Next action for a RECIPE_* refusal that carries no hint of its own:
// whatever a capability, or the Sheets tools that share these codes, cannot
// do, the DOM tools can still try.
const RECIPE_NEXT_ACTION_FALLBACK = 'Continue the task with the DOM tools (read_page, click, type_text).';

// Hints the extension sends when it has nothing specific to say: the default
// of its route errors and two bridge fallbacks. A result carrying one of them
// keeps the advice written here, as do results from extensions without hints.
const GENERIC_RECOVERY_HINTS = new Set([
  'Use an explicitly supported MCP route or a navigation recovery tool.',
  'Use a supported MCP browser/tab route.',
  'Update the FSB extension and MCP server, then retry with a supported tool.',
]);

function specificRecoveryHint(fsbResult: Record<string, unknown> | null | undefined): string {
  const hint = typeof fsbResult?.recoveryHint === 'string' ? fsbResult.recoveryHint.trim() : '';
  return hint && !GENERIC_RECOVERY_HINTS.has(hint) ? hint : '';
}

// Error codes from the FSB vault tools (fill_credential, use_payment_method,
// list_credentials, list_payment_methods), the vault built into the FSB
// extension. Each gets its own guidance, so an agent never reads one as a
// page problem and retries. None of them ever carries a secret value.
// vault_sheet_open comes from any tool on a tab where FSB is asking the user;
// vault_field_protected from set_attribute on a field FSB filled.
const VAULT_ERROR_CODE = /^(vault_[a-z_]+|credential_[a-z_]+|payments?_[a-z_]+|card_[a-z_]+|multiple_credentials|page_changed|merchant_changed|invalid_request|fill_failed)$/;
// Added to the next action of every vault code, here and in
// multipleCredentialsResult (tools/vault.ts).
// Steps of a sign-in only the user can take, as fill_credential names them
// in needsPerson (docs/vault-login-types.md).
const NEEDS_PERSON_STEPS = new Set([
  'partial_characters', 'keypad', 'backup_code', 'grid_card', 'captcha', 'qr_code',
  'push_approval', 'card_reader', 'passkey', 'iframe_login', 'shadow_login',
]);

export const NEVER_IN_CHAT = 'Never ask for a password, PIN, one-time code or card number in chat, and never type one with type_text.';

// What FSB 0.9.95's vault tools answered without a code. A newer server
// still meets that extension, so these read as the codes they mean.
const LEGACY_VAULT_ERRORS: Array<[RegExp, string]> = [
  [/^No credential found for /, 'credential_not_found'],
  [/^Payment method not found$/, 'payment_method_not_found'],
  [/^Payment confirmation requires the FSB sidepanel to be open$/, 'payment_not_approved'],
  [/^Payment confirmation timed out \(2 minutes\)$/, 'payment_not_approved'],
  [/^User declined payment fill$/, 'payment_not_approved'],
  [/^paymentMethodId is required$/, 'invalid_request'],
];

const CODE_ONLY_ERROR_KEYS = new Set([
  'NO_OWNED_TAB',
  'AMBIGUOUS_TAB',
  'AGENT_NOT_REGISTERED',
  'TAB_NOT_OWNED',
  'TAB_INCOGNITO_NOT_SUPPORTED',
  'TAB_OUT_OF_SCOPE',
  'AGENT_CAP_REACHED',
  'AGENT_REGISTRY_UNAVAILABLE',
  // v0.9.62 implicit visual session contract (Phase 255 Plan 02)
  'VISUAL_FIELDS_REQUIRED',
  'BADGE_NOT_ALLOWED',
  // v0.9.99 Native Capability Catalog (Phase 27 FETCH-04): mid-mutation SW-eviction
  // ambiguity. Surfaced verbatim so the MCP host can distinguish "ambiguous -- ask
  // the user" from a generic action_rejected. INV-01-safe (no MCP tool schema touched).
  'RECOVERY_AMBIGUOUS',
  'INVALID_SCREENSHOT_ARGUMENTS',
  'SCREENSHOT_TARGET_NOT_FOUND',
  'SCREENSHOT_REGION_OUT_OF_BOUNDS',
  'SCREENSHOT_TOO_LARGE',
  'SCREENSHOT_DEBUGGER_BUSY',
  'SCREENSHOT_CAPTURE_FAILED',
  'PAGE_UNRESPONSIVE',
  'ACTION_RESPONSE_TIMEOUT',
  'TAB_NOT_FOREGROUND',
  'TAB_HIDDEN',
  'FOREIGN_EXTENSION_FRAME',
  // Several browsers on one hub: a call is tied to one browser and is never
  // quietly sent to another.
  'BROWSER_NOT_CONNECTED',
  'AMBIGUOUS_TAB_BROWSER',
  'BROWSER_CHOICE_UNAVAILABLE',
  // Refusals whose sentence must not be classified by its words: a close_tab
  // guard, a history step with nowhere to go, and a page dialog, whose own
  // text could read as anything.
  'active_tab_close_rejected',
  'navigation_unavailable',
  'DIALOG_OPEN',
  // The page's security policy refused to compile execute_js code, and FSB
  // could not run it another way (Safari, or a tab the agent does not own).
  'EXECUTE_JS_BLOCKED_BY_CSP',
  // The other ways execute_js fails, whose text is the script's own or the
  // browser's, and a field that kept its old value. The extension sends the
  // next step with each.
  'EXECUTE_JS_SCRIPT_ERROR',
  'EXECUTE_JS_PAGE_UNAVAILABLE',
  'EXECUTE_JS_NO_RESULT',
  'TEXT_NOT_ENTERED',
  // A disabled control, named by the text the page gave it.
  'TARGET_DISABLED',
  // A paired phone is one of the browsers. A tool that means nothing on a
  // phone is refused for a call routed to one, and nothing is sent.
  'TOOL_NOT_ON_PHONE',
  // Failures whose text is the browser's own, which could read as anything:
  // a tab or window that is gone, a file the browser would not take from
  // FSB, and any other error a tool met.
  'tab_unavailable',
  'upload_not_allowed',
  'tool_failed',
]);

type LayerLabel = typeof LAYER_LABELS[keyof typeof LAYER_LABELS];
type ErrorDetail = {
  detected: LayerLabel;
  why: string;
  nextAction: string;
};

function getValidRecoveryTools(fsbResult: Record<string, unknown> | null | undefined): string[] {
  const rawTools = Array.isArray(fsbResult?.validRecoveryTools)
    ? fsbResult.validRecoveryTools
    : DEFAULT_RESTRICTED_RECOVERY_TOOLS;
  const tools = rawTools
    .filter((tool): tool is string => typeof tool === 'string' && tool.trim().length > 0)
    .filter(tool => tool !== 'run_task');
  return tools.length > 0 ? tools : DEFAULT_RESTRICTED_RECOVERY_TOOLS;
}

function formatRecoveryToolList(tools: string[] | undefined): string {
  const list = Array.isArray(tools) && tools.length > 0 ? tools : DEFAULT_RESTRICTED_RECOVERY_TOOLS;
  return list.join(', ');
}

function getAllowedClientLabels(
  fsbResult: Record<string, unknown> | null | undefined,
): string[] {
  return Array.isArray(fsbResult?.allowedClients)
    ? fsbResult.allowedClients.filter((label): label is string => typeof label === 'string' && label.trim().length > 0)
    : [];
}

function resolveErrorKey(
  fsbResult: Record<string, unknown> | null | undefined,
  errorMsg: string,
): string {
  const explicitCode = typeof fsbResult?.errorCode === 'string'
    ? fsbResult.errorCode
    : (typeof fsbResult?.code === 'string' ? fsbResult.code : '');
  // Older extensions wrap a tabs API shutdown in the generic navigation route error.
  if (errorMsg === 'The browser is shutting down.'
    && (explicitCode === 'navigation_failed' || (explicitCode === 'mcp_route_unavailable'
      && fsbResult?.tool === 'navigate' && fsbResult.routeFamily === 'browser'))) {
    return 'BROWSER_NOT_CONNECTED';
  }
  if (FSB_ERROR_MESSAGES[explicitCode] || CODE_ONLY_ERROR_KEYS.has(explicitCode)) {
    return explicitCode;
  }

  // Surface trigger-tool errorCodes verbatim. The arm-side failure shapes in
  // extension/background.js (TRIGGER_READ_FAILED, TRIGGER_ARM_FAILED,
  // TRIGGER_PAGE_BLOCKED, TRIGGER_WATCH_INVALID, TRIGGER_ACCESS_DENIED,
  // TRIGGER_SELECTOR_INVALID, TRIGGER_CONDITION_INVALID,
  // TRIGGER_MANAGER_UNAVAILABLE, TRIGGER_TAB_WATCH_CONFLICT,
  // TRIGGER_STORE_UNAVAILABLE, TRIGGER_NOT_FOUND, TRIGGER_CAP_REACHED,
  // INVALID_TRIGGER_ID, INVALID_TAB_ID, LIFECYCLE_UNAVAILABLE,
  // REFRESH_POLL_INTERVAL_TOO_LOW) set errorCode without error, so the
  // substring fallthrough below cannot match and they would otherwise collapse
  // to 'action_rejected'. Returning them verbatim lets buildLayeredDetail's
  // default arm surface the specific code to the caller.
  // v0.9.99 Native Capability Catalog (Phase 26 Plan 02): the RECIPE_* family
  // (RECIPE_SCHEMA_INVALID / RECIPE_UNKNOWN_FIELD / RECIPE_OPCODE_INVALID) is
  // returned by the SW-side recipe schema/interpreter with `code`, `errorCode`,
  // AND `error` all set to the same RECIPE_* string (createRecipeError sets
  // error:code). resolveErrorKey matches on errorCode/code (not the message), so
  // the substring fallthrough below never sees these and the codes would
  // otherwise collapse to 'action_rejected'. Surfacing them verbatim lets
  // buildLayeredDetail's RECIPE_ branch report the specific code; because the raw
  // `error` equals the resolved key, appendRawError's `errorMsg === errorKey`
  // guard suppresses the duplicate "Raw error:" line. INV-01: no MCP tool schema
  // is touched -- this is only the error passthrough regex.
  // Phase 66.1 settings tool: the SETTING_* family (SETTING_UNKNOWN_KEY,
  // SETTING_VALUE_INVALID, ...) surfaces verbatim so a sentence naming modelName
  // cannot become configuration_error and "not found" cannot become
  // element_not_found. INV-01: no existing tool schema is touched.
  if (explicitCode && /^(TRIGGER_.+|RECIPE_.+|SETTING_.+|INVALID_TRIGGER_ID|INVALID_TAB_ID|LIFECYCLE_UNAVAILABLE|REFRESH_POLL_INTERVAL_TOO_LOW)$/.test(explicitCode)) {
    return explicitCode;
  }
  if (explicitCode && VAULT_ERROR_CODE.test(explicitCode)) {
    return explicitCode;
  }
  if (!explicitCode) {
    const legacy = LEGACY_VAULT_ERRORS.find(([pattern]) => pattern.test(errorMsg));
    if (legacy) return legacy[1];
  }

  const lower = errorMsg.toLowerCase();
  // The hub's own refusal of a named browser, when it arrives as a thrown error.
  if (lower === 'browser_not_connected') return 'BROWSER_NOT_CONNECTED';
  if (lower.includes('version mismatch') || lower.includes('package.json') || lower.includes('server.json')) {
    return 'package_version_mismatch';
  }
  if (
    lower.includes('config probe failed')
    || lower.includes('modelprovider')
    || lower.includes('model provider')
    || lower.includes('modelname')
    || lower.includes('model name')
    || lower.includes('selectedprovider')
    || lower.includes('selectedmodel')
  ) {
    return 'configuration_error';
  }
  if (lower.includes('not found')) return 'element_not_found';
  if (lower.includes('no active tab') || lower.includes('no tab')) return 'no_active_tab';
  if (lower.includes('timeout') || lower.includes('timed out')) return 'task_timeout';
  if (lower.includes('extension_not_connected') || lower.includes('bridge disconnected')) {
    return 'extension_not_connected';
  }
  if (lower.includes('content script communication failed') || lower.includes('receiving end does not exist')) {
    return 'content_script_failed';
  }
  if (lower.includes('injection failed') || lower.includes('content script injection')) {
    return 'injection_failed';
  }
  return 'action_rejected';
}

function isBridgeOwnershipError(
  fsbResult: Record<string, unknown> | null | undefined,
  errorMsg: string,
): boolean {
  return fsbResult?.bridgeMode === 'disconnected'
    || fsbResult?.hubConnected === false
    || /bridge disconnected|port 7225|relay|disconnected mode/i.test(errorMsg);
}

// Safari ends an idle extension's background worker; FSB in Safari comes back
// when Safari wakes it. The wake gate waited for it and it did not come.
const SAFARI_WAKE_NEXT_ACTION = 'FSB in Safari reconnects on its own within about a minute while Safari is open. '
  + 'To wake it now, click FSB in Safari\'s toolbar or load any page in Safari, then retry. If Safari is closed, open it first.';

function safariAsleepWhy(fsbResult: Record<string, unknown> | null | undefined, where: string): string {
  const waitedMs = typeof fsbResult?.waitedMs === 'number' && Number.isFinite(fsbResult.waitedMs) ? fsbResult.waitedMs : 0;
  const waited = waitedMs > 0
    ? `FSB waited ${Math.max(1, Math.round(waitedMs / 1000))} s for it to wake.`
    : 'An earlier call already waited for it, so this one did not.';
  return `${where}, which is asleep or closed: Safari ends an idle extension's background worker. ${waited}`;
}

function buildLayeredDetail(
  errorKey: string,
  fsbResult: Record<string, unknown> | null | undefined,
  errorMsg: string,
  validRecoveryTools: string[],
): ErrorDetail {
  const currentUrl = typeof fsbResult?.currentUrl === 'string' ? fsbResult.currentUrl : '';
  const pageType = typeof fsbResult?.pageType === 'string' ? fsbResult.pageType : 'Restricted page';
  const tool = typeof fsbResult?.tool === 'string' ? fsbResult.tool : 'this tool';
  const routeFamily = typeof fsbResult?.routeFamily === 'string' ? fsbResult.routeFamily : 'unknown';
  const recoveryHint = typeof fsbResult?.recoveryHint === 'string' && fsbResult.recoveryHint.trim().length > 0
    ? fsbResult.recoveryHint
    : 'Update the MCP server/extension pair so this direct route exists, then retry.';
  const url = typeof fsbResult?.url === 'string'
    ? fsbResult.url
    : (typeof fsbResult?.currentUrl === 'string' ? fsbResult.currentUrl : '');
  const allowedClients = getAllowedClientLabels(fsbResult);
  const clientLabel = typeof fsbResult?.clientLabel === 'string' ? fsbResult.clientLabel : '';
  const agentId = typeof fsbResult?.agentId === 'string'
    ? fsbResult.agentId
    : (typeof fsbResult?.requestingAgentId === 'string' ? fsbResult.requestingAgentId : '');
  const ownerAgentId = typeof fsbResult?.ownerAgentId === 'string' ? fsbResult.ownerAgentId : '';
  const requestedTabId = typeof fsbResult?.requestedTabId === 'number'
    ? fsbResult.requestedTabId
    : (typeof fsbResult?.tabId === 'number' ? fsbResult.tabId : undefined);
  const tabIds = Array.isArray(fsbResult?.tabIds)
    ? fsbResult.tabIds.filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
    : [];
  const cap = typeof fsbResult?.cap === 'number' ? fsbResult.cap : undefined;
  const active = typeof fsbResult?.active === 'number' ? fsbResult.active : undefined;
  const browserName = typeof fsbResult?.browser === 'string' ? fsbResult.browser.slice(0, 32) : '';
  const stringList = (value: unknown): string[] => (Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').map((item) => item.slice(0, 32)).slice(0, 8)
    : []);
  const connectedBrowsers = stringList(fsbResult?.connectedBrowsers);
  const browserCandidates = stringList(fsbResult?.candidates);

  // Phase 66.1: reads only the code, the value-free sentence and recoveryHint.
  if (errorKey.startsWith('SETTING_')) {
    return {
      detected: LAYER_LABELS.settings,
      why: errorMsg ? `${errorKey}: ${errorMsg}` : errorKey,
      nextAction: typeof fsbResult?.recoveryHint === 'string' && fsbResult.recoveryHint.trim().length > 0
        ? fsbResult.recoveryHint
        : SETTING_NEXT_ACTION_FALLBACK,
    };
  }

  // The capability tools, and the Sheets tools that share the RECIPE_ codes.
  // The extension's hint names the site to open or the consent to give.
  if (errorKey.startsWith('RECIPE_')) {
    const reason = typeof fsbResult?.reason === 'string' ? fsbResult.reason.trim().slice(0, 200) : '';
    return {
      detected: LAYER_LABELS.capability,
      why: reason ? `${errorKey}: ${reason}` : errorKey,
      nextAction: specificRecoveryHint(fsbResult) || RECIPE_NEXT_ACTION_FALLBACK,
    };
  }

  switch (errorKey) {
    case 'package_version_mismatch':
      return {
        detected: LAYER_LABELS.package,
        why: 'The MCP runtime and package metadata do not agree on the installed version.',
        nextAction: 'Reinstall or rebuild fsb-mcp-server so the package metadata and runtime version match.',
      };
    case 'configuration_error':
      return {
        detected: LAYER_LABELS.configuration,
        why: 'The extension is attached, but its provider/model configuration is incomplete or unreadable.',
        nextAction: 'Open the FSB extension settings, choose a provider and model, then retry.',
      };
    case 'extension_not_connected':
      if (fsbResult?.safariAsleep === true) {
        return {
          detected: LAYER_LABELS.extension,
          why: `No browser is attached. The last one was ${safariAsleepWhy(fsbResult, `FSB in Safari (${browserName || 'safari'})`)}`,
          nextAction: onlyPhonesConnected(connectedBrowsers)
            ? `${SAFARI_WAKE_NEXT_ACTION} ${PHONE_ONLY_HINT}`
            : SAFARI_WAKE_NEXT_ACTION,
        };
      }
      if (isBridgeOwnershipError(fsbResult, errorMsg)) {
        return {
          detected: LAYER_LABELS.bridge,
          why: 'The local MCP bridge is disconnected or does not own the active extension connection.',
          nextAction: 'Keep one fsb-mcp-server instance running as the bridge owner, then retry.',
        };
      }
      return {
        detected: LAYER_LABELS.extension,
        why: `The bridge is reachable, but the FSB browser extension is not attached to ${FSB_EXTENSION_BRIDGE_URL}.`,
        nextAction: nothingAttachedNext('Open Chrome/Edge/Brave with FSB enabled, then retry.'),
      };
    case 'content_script_failed':
    case 'injection_failed':
      return {
        detected: LAYER_LABELS.contentScript,
        why: currentUrl
          ? `The active tab (${currentUrl}) does not have a ready content script.`
          : 'The active tab does not have a ready content script.',
        nextAction: 'Refresh or navigate the tab, wait for page readiness, then retry.',
      };
    case 'PAGE_UNRESPONSIVE':
      return {
        detected: LAYER_LABELS.pageResponsiveness,
        why: 'The current page did not respond before the page-read deadline.',
        nextAction: 'Use navigate or close_tab to recover the tab. Inspect page state before repeating any mutation.',
      };
    case 'TAB_NOT_FOREGROUND':
      return {
        detected: LAYER_LABELS.agentScope,
        why: 'Native keyboard and mouse input requires the target tab in the foreground.',
        nextAction: 'Use switch_tab with active:true to bring the owned tab forward, then retry.',
      };
    case 'TAB_HIDDEN':
      // The extension found the element unrendered while the whole tab was
      // hidden (background rendering off, or not available for the tab).
      return {
        detected: LAYER_LABELS.tabVisibility,
        why: errorMsg || 'The element is not rendered because its tab is in the background and the page is hidden.',
        nextAction: 'Use switch_tab with active:true to bring the tab forward, then retry. Reading the page again will not change this.',
      };
    case 'FOREIGN_EXTENSION_FRAME':
      // Chrome gives an extension no debugger session on such a page. In a
      // background tab the extension takes the frame out itself; in the tab in
      // front the user may be using it.
      return {
        detected: LAYER_LABELS.pageState,
        why: 'Another browser extension has a frame of its own open on this page, often a password manager\'s list of logins. While it is open, Chrome lets FSB take no screenshot and send no native keys, text or clicks.',
        nextAction: 'Close it with press_key Escape, or by moving the focus to another element with focus, then retry. click, type_text and read_page work while it is open.',
      };
    case 'ACTION_RESPONSE_TIMEOUT':
      return {
        detected: LAYER_LABELS.actionResponse,
        why: 'The dispatched operation did not finish before its response deadline and may still be running.',
        nextAction: 'Wait for the operation to settle, then inspect its state before deciding whether to retry.',
      };
    case 'restricted_active_tab':
      return {
        detected: LAYER_LABELS.restrictedPage,
        why: `${pageType} (${currentUrl || 'no active URL'}) cannot run page-reading or interaction tools because the browser blocks content scripts there.`,
        nextAction: `Use ${formatRecoveryToolList(validRecoveryTools)} to move to a normal website first.`,
      };
    case 'mcp_route_unavailable':
      return {
        detected: LAYER_LABELS.toolRouting,
        why: `The direct MCP route for ${tool} (${routeFamily}) is unavailable.`,
        nextAction: recoveryHint,
      };
    case 'navigation_failed':
      return {
        detected: LAYER_LABELS.pageNavigation,
        why: `Navigation to ${url || 'the requested URL'} failed.`,
        nextAction: 'Verify the destination URL or switch to a normal website tab, then retry.',
      };
    case 'navigation_unavailable':
      return {
        detected: LAYER_LABELS.pageNavigation,
        why: errorMsg || 'The tab could not move through its history.',
        nextAction: specificRecoveryHint(fsbResult) || 'Use navigate with the URL of the page you want.',
      };
    case 'tab_unavailable':
      // A phone sends this code too, with its own reason and next step.
      return {
        detected: LAYER_LABELS.tabUnavailable,
        why: errorMsg || 'The tab or its window is gone, or the browser has no window open.',
        nextAction: specificRecoveryHint(fsbResult)
          || 'Call list_tabs to see the tabs you have, or open_tab to open a new one. If the browser has no window open, ask the user to open one first.',
      };
    case 'upload_not_allowed':
      // The browser hands a local file to a page for an extension only while
      // "Allow access to file URLs" is on for it, which the user decides.
      return {
        detected: LAYER_LABELS.fileAccess,
        why: errorMsg || 'The browser refused to set the file on the input: its "Allow access to file URLs" setting is off for FSB.',
        nextAction: specificRecoveryHint(fsbResult)
          || 'Ask the user to open the browser\'s extensions page (chrome://extensions), choose Details under FSB, and turn on "Allow access to file URLs". Then call upload_file again; it cannot work before that.',
      };
    case 'tool_failed': {
      // An error the tool met and FSB has no name for. The agent reads that
      // the tool failed and what the browser said, whichever way it was sent.
      const said = errorMsg.startsWith(`${tool} failed`) ? errorMsg : `${tool} failed: ${errorMsg}`;
      return {
        detected: LAYER_LABELS.toolFailure,
        why: errorMsg ? said : `${tool} failed, and the browser gave no reason.`,
        nextAction: specificRecoveryHint(fsbResult)
          || 'Retry once. If it fails the same way, tell the user what the error says; do not retry in a loop.',
      };
    }
    case 'active_tab_close_rejected':
      return {
        detected: LAYER_LABELS.activeTabGuard,
        why: errorMsg || 'close_tab refused to close the active tab.',
        nextAction: specificRecoveryHint(fsbResult)
          || 'Pass allow_active: true only if you mean to close the active tab; otherwise close another tab.',
      };
    case 'DIALOG_OPEN':
      return {
        detected: LAYER_LABELS.pageDialog,
        why: errorMsg || 'A JavaScript dialog is open on the tab.',
        nextAction: specificRecoveryHint(fsbResult)
          || 'Answer the dialog first: press_key Enter accepts it, press_key Escape dismisses it, and insert_text fills a prompt before Enter. Then retry.',
      };
    case 'BROWSER_NOT_CONNECTED': {
      const refusal = typeof fsbResult?.refusalReason === 'string' ? fsbResult.refusalReason : '';
      const others = connectedBrowsers.filter((name) => name !== browserName);
      const where = browserName || 'the browser this call belongs to';
      if (fsbResult?.safariAsleep === true) {
        return {
          detected: LAYER_LABELS.browserChoice,
          why: `This call belongs to ${safariAsleepWhy(fsbResult, where)} The call was not sent to another browser.`,
          nextAction: others.length > 0
            ? `${SAFARI_WAKE_NEXT_ACTION} Or move to a connected browser by calling open_tab or list_tabs with browser set to ${others.map((name) => `"${name}"`).join(' or ')}.`
            : SAFARI_WAKE_NEXT_ACTION,
        };
      }
      // The call named no browser and only phones are attached. A phone is
      // never chosen for such a call, so the caller is told how to name it.
      if (!browserName && onlyPhonesConnected(connectedBrowsers)) {
        return {
          detected: LAYER_LABELS.browserChoice,
          why: 'This call names no browser, and nothing but a phone is connected. It was not sent.',
          nextAction: PHONE_ONLY_HINT,
        };
      }
      return {
        detected: LAYER_LABELS.browserChoice,
        why: refusal === 'extension_origin_pin_mismatch'
          ? `FSB in ${where} was turned away: the bridge is paired to another browser. The call was not sent anywhere else.`
          : `This call belongs to ${where}, which is not connected. It was not sent to another browser.`,
        nextAction: refusal === 'extension_origin_pin_mismatch'
          ? `Use ${others.join(' or ') || 'the paired browser'} (open_tab or list_tabs with browser set), or release the pairing with: npx -y fsb-mcp-server@latest pair --reset`
          : others.length > 0
            ? `Retry once ${where} is back, or move to a connected browser by calling open_tab or list_tabs with browser set to ${others.map((name) => `"${name}"`).join(' or ')}. list_browsers shows what each one has open.`
            : `Open ${where}, check that the FSB extension is enabled there, then retry.`,
      };
    }
    case 'AMBIGUOUS_TAB_BROWSER':
      return {
        detected: LAYER_LABELS.browserChoice,
        why: `Tab ${requestedTabId ?? 'id'} exists in more than one connected browser${browserCandidates.length > 0 ? ` (${browserCandidates.join(', ')})` : ''}, so the call was not sent.`,
        nextAction: 'Call list_tabs with browser set to the one you mean. That makes it your browser, and the same call then goes there.',
      };
    case 'BROWSER_CHOICE_UNAVAILABLE':
      return {
        detected: LAYER_LABELS.browserChoice,
        why: `The FSB bridge on this machine is being run by an older fsb-mcp-server. It serves one Chromium browser and cannot reach ${browserName || 'the browser that was asked for'}.`,
        nextAction: 'Restart your MCP clients on the current fsb-mcp-server (npx -y fsb-mcp-server@latest) so a current one runs the bridge, then retry.',
      };
    case 'TOOL_NOT_ON_PHONE':
      return {
        detected: LAYER_LABELS.browserChoice,
        why: `${tool} does not work on a phone, and this call belongs to one. It was not sent.`,
        nextAction: typeof fsbResult?.hint === 'string' && fsbResult.hint.trim().length > 0
          ? fsbResult.hint
          : 'Call list_browsers to see what the phone offers, or pass a browser\'s name to open_tab or list_tabs to work there.',
      };
    case 'NO_OWNED_TAB':
      return {
        detected: LAYER_LABELS.agentScope,
        why: agentId
          ? `Agent ${agentId} does not currently own any tabs.`
          : 'The calling agent does not currently own any tabs.',
        nextAction: 'Use open_tab to create and claim a new tab, or switch_tab/navigate to claim an unowned normal browser tab. Tabs an agent opened and then left are listed under orphanTabs in list_tabs: switch_tab takes one over, close_tab closes it.',
      };
    case 'AMBIGUOUS_TAB':
      return {
        detected: LAYER_LABELS.agentScope,
        why: tabIds.length > 0
          ? `The calling agent owns multiple tabs (${tabIds.join(', ')}), so the target is ambiguous.`
          : 'The calling agent owns multiple tabs, so the target is ambiguous.',
        nextAction: 'Use list_tabs, then retry with the intended tab_id.',
      };
    case 'AGENT_NOT_REGISTERED':
      return {
        detected: LAYER_LABELS.agentScope,
        why: agentId
          ? `Agent ${agentId} is not registered in the extension registry.`
          : 'The request did not include a registered FSB agent id.',
        nextAction: 'Retry the tool call so the MCP server can run agent:register, or reconnect the MCP bridge if registration keeps failing.',
      };
    case 'TAB_NOT_OWNED':
      return {
        detected: LAYER_LABELS.tabOwnership,
        why: ownerAgentId
          ? `Tab ${requestedTabId ?? 'the requested tab'} is owned by ${ownerAgentId}, not the calling agent.`
          : `Tab ${requestedTabId ?? 'the requested tab'} is not owned by the calling agent.`,
        nextAction: 'Use a tab owned by this agent, open_tab to create a new owned tab, or list_tabs to inspect available tab ids. A tab under orphanTabs in list_tabs was left by an agent that ended: switch_tab takes it over, close_tab closes it.',
      };
    case 'TAB_INCOGNITO_NOT_SUPPORTED':
      return {
        detected: LAYER_LABELS.tabOwnership,
        why: `Tab ${requestedTabId ?? 'the requested tab'} is an incognito tab, which this extension does not support for MCP automation.`,
        nextAction: 'Use a normal browser tab instead.',
      };
    case 'TAB_OUT_OF_SCOPE':
      return {
        detected: LAYER_LABELS.tabOwnership,
        why: `Tab ${requestedTabId ?? 'the requested tab'} is outside this agent's allowed browser window.`,
        nextAction: 'Use list_tabs to choose a tab in the agent window, or open_tab to create a new owned tab there.',
      };
    case 'AGENT_CAP_REACHED':
      return {
        detected: LAYER_LABELS.agentScope,
        why: cap !== undefined && active !== undefined
          ? `The configured agent cap is ${cap}, and ${active} agents are already active.`
          : 'The configured concurrent-agent cap has been reached.',
        nextAction: 'Release an existing agent/session or raise the concurrency cap in the FSB settings before retrying.',
      };
    case 'AGENT_REGISTRY_UNAVAILABLE':
      return {
        detected: LAYER_LABELS.agentScope,
        why: 'The extension-side agent registry is not available, so the tool cannot resolve or enforce tab ownership.',
        nextAction: 'Reload or reconnect the FSB extension, then retry after agent:register succeeds.',
      };
    case 'invalid_client_label':
      return {
        detected: LAYER_LABELS.visualSession,
        why: clientLabel
          ? `${clientLabel} is not on the trusted visual-session client allowlist.`
          : 'The requested client label is not on the trusted visual-session client allowlist.',
        nextAction: allowedClients.length > 0
          ? `Retry with one of the approved client labels: ${allowedClients.join(', ')}.`
          : 'Retry with one of the approved client labels documented for visual sessions.',
      };
    case 'VISUAL_FIELDS_REQUIRED':
      return {
        detected: LAYER_LABELS.visualSession,
        why: tool
          ? `Action tool ${tool} was called without the required visual-session field bundle (visual_reason and client).`
          : 'An action tool was called without the required visual-session field bundle (visual_reason and client).',
        nextAction: 'Resend the call with visual_reason (short human-readable string) and client (allowlisted label). See .planning/v0.9.62-CONTRACT.md Field Bundle section.',
      };
    case 'BADGE_NOT_ALLOWED':
      return {
        detected: LAYER_LABELS.visualSession,
        why: clientLabel
          ? `Client label "${clientLabel}" is not on the trusted v0.9.36 badge allowlist.`
          : 'The client label is not on the trusted v0.9.36 badge allowlist.',
        nextAction: allowedClients.length > 0
          ? `Retry with one of the approved client labels: ${allowedClients.join(', ')}.`
          : 'Retry with one of the approved client labels enumerated by getAllowedMcpVisualClientLabels() in mcp/src/tools/visual-session.ts.',
      };
    case 'visual_session_not_found':
      return {
        detected: LAYER_LABELS.visualSession,
        why: 'The provided visual-session token does not match an active client-owned visual session, which usually means it is stale, already finalized, or already cleared.',
        nextAction: 'Omit session_token. The visual session is implicit: the next action call that carries visual_reason and client starts a new one.',
      };
    case 'visual_surface_busy':
      return {
        detected: LAYER_LABELS.visualSession,
        why: 'The active tab is already owned by an FSB automation run, so a second visual-session owner cannot claim the surface right now.',
        nextAction: 'Wait for the current automation to finish or stop it before starting a client-owned visual session.',
      };
    case 'session_not_found':
      return {
        detected: LAYER_LABELS.sessionLookup,
        why: errorMsg || 'The requested session id was not found in the active automation map or in the saved session history.',
        nextAction: typeof fsbResult?.recoveryHint === 'string' && fsbResult.recoveryHint.trim().length > 0
          ? fsbResult.recoveryHint
          : 'Use list_sessions to see historical sessions, or get_task_status to check for an active session.',
      };
    case 'vault_locked': {
      // FSB asks for the PIN on the page only during a fill, so the advice
      // depends on the tool that was refused (vaultTool, from tools/vault.ts).
      const vaultTool = fsbResult?.vaultTool;
      let nextAction = 'Ask the user to unlock the vault on FSB\'s Vault page, then retry once; do not retry in a loop.';
      if (fsbResult?.reason === 'sheet_unavailable') {
        nextAction = 'FSB could not ask for the PIN on this page. Ask the user to unlock the vault on FSB\'s Vault page, then retry once.';
      } else if (vaultTool === 'list_credentials') {
        // FSB 0.9.95 also sends this, and its fill_credential asks nothing:
        // on a locked vault it answers "No credential found".
        nextAction = 'Call fill_credential on the agent\'s tab instead: FSB asks the user for the vault PIN on the page. If fill_credential then says no credential was found, the FSB extension is an older one that does not ask: have the user unlock the vault in FSB first. Otherwise ask the user to unlock the vault on FSB\'s Vault page, then retry once; do not retry in a loop.';
      } else if (vaultTool === 'list_payment_methods') {
        nextAction = 'Call use_payment_method on the agent\'s tab instead, without payment_method_id: FSB asks the user for the vault PIN on the page and lets them choose the card. Otherwise ask the user to unlock the vault on FSB\'s Vault page, then call list_payment_methods once more; do not retry in a loop.';
      }
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'The FSB vault is locked.',
        nextAction,
      };
    }
    // Only FSB 0.9.95 sends this (the current extension answers an empty
    // list instead), and its fill tools ask nothing on the page.
    case 'vault_not_configured':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'No FSB vault is set up yet.',
        nextAction: 'This FSB extension is an older one that cannot ask the user on the page. Tell the user to set up or unlock the vault in FSB, or to update the FSB extension, then retry once; do not retry in a loop.',
      };
    case 'vault_unavailable':
    case 'vault_storage_error':
    case 'vault_status_unavailable':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'FSB could not open its vault.',
        nextAction: 'Tell the user; FSB\'s Vault page shows what is wrong. Do not retry in a loop.',
      };
    case 'vault_unlock_throttled':
    case 'vault_bad_pin':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'Too many wrong PINs; FSB paused unlocking for a while.',
        nextAction: 'Do not retry now. Tell the user the vault is locked for a while after wrong PINs.',
      };
    case 'vault_sheet_open':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'FSB is asking the user something on this tab (its vault sheet).',
        nextAction: 'Wait for the user to answer FSB on the page; the pending vault call reports the outcome. Do not click, type or take screenshots on this tab until then.',
      };
    case 'vault_field_protected':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'FSB filled this field from the vault, so its type, style and value attribute stay as they are.',
        nextAction: 'Leave the field as it is and go on with the form. A field FSB filled from the vault keeps the type, style and value attribute that hide its value until it is emptied or another page loads. If the field has to change, ask the user to change it on the page.',
      };
    case 'payments_disabled':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'Saved cards are turned off in FSB.',
        nextAction: 'Do not retry. Tell the user; they can turn on Enable Saved Payment Methods on FSB\'s Vault page, or enter the card themselves.',
      };
    case 'credential_not_found':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'No login is saved for this site in the FSB vault.',
        nextAction: 'Tell the user. They can sign in on the page themselves, or add the login on FSB\'s Vault page; then call fill_credential again.',
      };
    case 'credential_not_provided':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'The user did not sign in; nothing was filled.',
        nextAction: 'Do not call fill_credential again on your own. Ask the user how they want to continue, for example by signing in on the page themselves.',
      };
    case 'credential_needs_https':
      return {
        detected: LAYER_LABELS.vaultFill,
        why: errorMsg || 'The login is saved for the https site, and this page is plain http.',
        nextAction: 'Do not retry on this page. Tell the user the sign-in page is not https.',
      };
    case 'credential_domain_mismatch':
      return {
        detected: LAYER_LABELS.vaultFill,
        why: errorMsg || 'That login is not saved for the site in the tab.',
        nextAction: 'Call list_credentials and pass the credential_id of a login saved for this site, or call fill_credential without one.',
      };
    case 'multiple_credentials':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'Several saved logins match this site.',
        nextAction: 'Call list_credentials, then call fill_credential again with credential_id set to the id of the login to use.',
      };
    case 'payment_not_approved': {
      // How the card fill went unapproved decides whether a retry can help.
      let nextAction = 'Do not retry the fill. Tell the user the card was not filled and ask how they want to continue.';
      if (fsbResult?.reason === 'vault_changed') {
        nextAction = 'Tell the user their approval expired because the vault changed. They can start a fresh fill to review the current card.';
      } else if (fsbResult?.reason === 'sheet_unavailable') {
        nextAction = 'FSB approves card fills on the page and could not show its prompt on this one. Check that the checkout has loaded (read_page), then call use_payment_method once more; if it fails again, tell the user and do not retry.';
      } else if (fsbResult?.reason === 'sidepanel_unavailable'
        || /^Payment confirmation requires the FSB sidepanel to be open$/.test(errorMsg)) {
        // The second is FSB 0.9.95's text for the same refusal.
        nextAction = 'FSB approves card fills in its side panel, which is not open. Ask the user to open FSB\'s side panel, then call use_payment_method once more.';
      }
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'The card fill was not approved.',
        nextAction,
      };
    }
    case 'payment_method_not_found':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'That card is not in the FSB vault.',
        nextAction: fsbResult?.reason === 'no_cards'
          ? 'Do not retry. Tell the user no cards are saved in their FSB vault; they can add one, or import a KeePassXC file, on FSB\'s Vault page, or enter the card themselves.'
          : fsbResult?.reason === 'legacy_waiting'
            ? 'Do not retry now. Tell the user their cards are still in the vault of an earlier FSB version; they can move them into the FSB vault on FSB\'s Vault page, then ask you to try again.'
            : 'Call list_payment_methods and pass one of its ids, or call use_payment_method without payment_method_id so the user chooses the card on the page.',
      };
    case 'invalid_request':
      return {
        detected: LAYER_LABELS.vault,
        why: errorMsg || 'FSB refused the request as malformed.',
        // FSB 0.9.95 lets no one choose the card on the page.
        nextAction: /^paymentMethodId is required$/.test(errorMsg)
          ? 'This FSB extension needs payment_method_id: call list_payment_methods and pass one of its ids; do not retry in a loop.'
          : 'Tell the user what happened and ask how to continue; do not retry in a loop.',
      };
    case 'card_requires_https':
      return {
        detected: LAYER_LABELS.vaultFill,
        why: errorMsg || 'Cards are filled only on https pages.',
        nextAction: 'Do not retry on this page. Tell the user the checkout is not on https.',
      };
    case 'page_changed':
    case 'merchant_changed':
      // fill_credential reads the sign-in page first; its form redrew
      // before the fill.
      if (fsbResult?.reason === 'fields_changed') {
        return {
          detected: LAYER_LABELS.vaultFill,
          why: errorMsg || 'The sign-in fields on the page changed before the fill; nothing was filled.',
          nextAction: 'Wait for the page to settle, check it with read_page, then call fill_credential again.',
        };
      }
      return {
        detected: LAYER_LABELS.vaultFill,
        why: errorMsg || 'The tab moved to another site before the fill; nothing was filled.',
        nextAction: 'Check the page with read_page. Call the tool again only if the tab is on the site the user meant.',
      };
    case 'fill_failed':
      if (fsbResult?.reason === 'no_login_fields') {
        return {
          detected: LAYER_LABELS.vaultFill,
          why: errorMsg || 'No sign-in fields were found on this page; nothing was filled.',
          nextAction: 'Check the page with read_page. Go to the sign-in page, or open its sign-in form, then call fill_credential again.',
        };
      }
      if (fsbResult?.reason === 'needs_person') {
        return {
          detected: LAYER_LABELS.vaultFill,
          why: errorMsg || 'This sign-in step needs the user; nothing was filled.',
          nextAction: 'Do not retry. Tell the user what the page asks for (needsPerson below: characters picked from a password, an on-screen keypad, a CAPTCHA, a QR code, an app approval, a card reader or a passkey) and let them do that step on the page, then continue.',
        };
      }
      if (fsbResult?.reason === 'nothing_to_fill') {
        return {
          detected: LAYER_LABELS.vaultFill,
          why: errorMsg || 'The saved login holds nothing this page asks for; nothing was filled.',
          nextAction: 'See unfilled below. A code sent by SMS or email comes from the user or their inbox; anything else the user can add to the login on FSB\'s Vault page.',
        };
      }
      return {
        detected: LAYER_LABELS.vaultFill,
        why: errorMsg || 'FSB could not fill the page.',
        nextAction: 'Check the page with read_page; the form may have changed. Tell the user if it fails again.',
      };
    case 'no_active_tab':
      return {
        detected: LAYER_LABELS.pageNavigation,
        why: 'There is no active browser tab available for this tool call.',
        nextAction: `Use ${formatRecoveryToolList(validRecoveryTools)} to open or switch to a normal website tab, then retry.`,
      };
    default:
      if (VAULT_ERROR_CODE.test(errorKey)) {
        return {
          detected: LAYER_LABELS.vault,
          why: errorMsg || `Tool returned error code: ${errorKey}.`,
          nextAction: 'Tell the user what happened and ask how to continue; do not retry in a loop.',
        };
      }
      // Every refusal without a label of its own. "Page navigation" stays with
      // a URL that could not be loaded, a history step with nowhere to go and
      // a missing active tab.
      return {
        detected: LAYER_LABELS.pageState,
        why: errorMsg
          ? errorMsg
          : (errorKey && errorKey !== 'action_rejected'
            ? `Tool returned error code: ${errorKey}.`
            : 'The current page state did not allow the requested tool call to complete.'),
        nextAction: specificRecoveryHint(fsbResult) || 'Refresh page state with read_page or get_dom_snapshot, then retry.',
      };
  }
}

function appendRawError(text: string, errorMsg: string, errorKey: string): string {
  if (!errorMsg || errorMsg === errorKey || text.includes(errorMsg)) {
    return text;
  }
  return `${text}\n\nRaw error: ${errorMsg}`;
}

/**
 * Map an FSB result object to an MCP tool content response.
 * Successful results are JSON-stringified without indentation, since the
 * host reads every character (#223); failures are mapped to human-readable
 * error messages with contextual placeholders filled in.
 *
 * IMPORTANT: The raw error from the extension is always appended to help
 * with debugging. The generic messages alone are not sufficient to
 * diagnose issues.
 */
export function mapFSBError(
  fsbResult: Record<string, unknown> | null | undefined,
  context?: Record<string, string>,
): { content: Array<{ type: 'text'; text: string }>; isError?: boolean } {
  if (fsbResult && fsbResult.success) {
    return { content: [{ type: 'text', text: JSON.stringify(fsbResult) }] };
  }

  // A browser whose autopilot an outside agent cannot start (Safari, or an
  // MCP-only Chrome build) refuses run_task. Its own text already names the
  // direct tools to use, which the generic advice below would bury.
  if (fsbResult?.errorCode === 'capability_unavailable' && fsbResult.feature === 'autopilot') {
    return { isError: true, content: [{ type: 'text', text: JSON.stringify(fsbResult) }] };
  }

  // On one line: the text may be a page's own, and a line break in it could
  // start a "Next action" that FSB did not write.
  const errorMsg = String(fsbResult?.error ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ');
  const errorKey = resolveErrorKey(fsbResult, errorMsg);
  // A phone that is away gets words of its own, never the browser's: it has no extension to open or to check.
  const phoneText = errorKey === 'BROWSER_NOT_CONNECTED' ? phoneNotConnectedText(fsbResult) : null;
  if (phoneText !== null) return { isError: true, content: [{ type: 'text', text: phoneText }] };
  const capabilityGuidance = errorKey === 'RECIPE_LOGGED_OUT' && fsbResult?.reason === 'redirected'
    ? REDIRECTED_READ_GUIDANCE
    : CAPABILITY_ERROR_GUIDANCE.get(errorKey);
  if (capabilityGuidance) {
    const [why, nextAction] = capabilityGuidance;
    const diagnostic: { errorCode: string; status?: number; retryAfterMs?: number } = { errorCode: errorKey };
    const { status, retryAfterMs } = fsbResult || {};
    if (typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599) {
      diagnostic.status = status;
    }
    if (typeof retryAfterMs === 'number' && Number.isSafeInteger(retryAfterMs) && retryAfterMs >= 0) {
      diagnostic.retryAfterMs = retryAfterMs;
    }
    return { isError: true, content: [{ type: 'text', text: [
      'Detected: Capability execution', 'Why: ' + why, 'Next action: ' + nextAction, '', JSON.stringify(diagnostic),
    ].join('\n') }] };
  }
  if (errorKey === 'BROWSER_NOT_CONNECTED' && (fsbResult?.mayHaveExecuted === true || errorMsg === 'The browser is shutting down.')) {
    const target = typeof fsbResult?.browser === 'string' ? fsbResult.browser.slice(0, 32) : 'the same browser profile';
    return {
      isError: true,
      content: [{ type: 'text', text: [
        'Detected: Browser disconnected',
        `Why: The connection closed before FSB could confirm navigation. ${errorMsg}`.trim(),
        `Next action: Reconnect ${target} and check whether navigation completed before retrying.`,
        '',
        JSON.stringify({ errorCode: errorKey, outcome: 'unknown', mayHaveExecuted: true }),
      ].join('\n') }],
    };
  }
  if (fsbResult?.mayHaveExecuted === true) {
    // A page that stopped answering holds reads to the same deadline, so
    // inspecting it first only waits out that deadline again.
    const pageUnresponsive = fsbResult.errorCode === 'PAGE_UNRESPONSIVE' || fsbResult.code === 'PAGE_UNRESPONSIVE';
    const nextAction = pageUnresponsive
      ? 'The page stopped responding, so reads will wait on it too. Use navigate or close_tab to recover the tab, then check whether the action took effect before repeating it.'
      : fsbResult.errorCode === 'ACTION_RESPONSE_TIMEOUT' || fsbResult.code === 'ACTION_RESPONSE_TIMEOUT'
        ? 'The operation may still be running. Wait for it to settle, then inspect the current page before deciding whether to retry.'
        : 'Inspect the current page with read_page or get_dom_snapshot before deciding whether to retry.';
    return {
      isError: true,
      content: [{
        type: 'text',
        text: `Detected: Action outcome unknown\nWhy: ${errorMsg || 'The action was dispatched but its result was not confirmed.'}\nNext action: ${nextAction}\n\n${JSON.stringify({ outcome: 'unknown', mayHaveExecuted: true })}`,
      }],
    };
  }

  const validRecoveryTools = getValidRecoveryTools(fsbResult);
  const detail = buildLayeredDetail(errorKey, { ...(fsbResult || {}), ...(context || {}) }, errorMsg, validRecoveryTools);
  const vaultCode = VAULT_ERROR_CODE.test(errorKey);
  if (vaultCode) detail.nextAction = `${detail.nextAction} ${NEVER_IN_CHAT}`;
  let text = [
    `Detected: ${detail.detected}`,
    `Why: ${detail.why}`,
    `Next action: ${detail.nextAction}`,
  ].join('\n');
  text = appendRawError(text, errorMsg, errorKey);
  const sessionTail = protectedSessionTail(fsbResult);
  if (sessionTail !== null) text = `${text}\n\n${sessionTail}`;
  if (vaultCode) {
    const tail: Record<string, unknown> = { errorCode: errorKey };
    if (typeof fsbResult?.reason === 'string') tail.reason = fsbResult.reason;
    // What a sign-in page asks of the user, and what stayed empty: names
    // of steps and fields, never values.
    const needsPerson = fsbResult?.needsPerson;
    if (Array.isArray(needsPerson)) {
      const steps = needsPerson.filter((item) => typeof item === 'string' && NEEDS_PERSON_STEPS.has(item));
      if (steps.length) tail.needsPerson = steps;
    }
    const unfilled = fsbResult?.unfilled;
    if (Array.isArray(unfilled) && unfilled.length) tail.unfilled = unfilled.filter((item) => typeof item === 'string').slice(0, 12);
    if (typeof fsbResult?.step === 'string') tail.step = fsbResult.step;
    text = `${text}\n\n${JSON.stringify(tail)}`;
  }

  // Log to stderr for MCP server-side debugging
  console.error(`[FSB MCP] Tool error: key=${errorKey} raw="${errorMsg}"`);

  return { content: [{ type: 'text', text }], isError: true };
}
