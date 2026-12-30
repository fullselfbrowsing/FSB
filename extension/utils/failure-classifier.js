// Only the fixed labels constructed here may enter failure diagnostics.
// Every label must also be in shared/failure-diagnostics-schema.js, and the
// server must know it before a release sends it.
(() => {
  'use strict';

  const toolFamilies = {
    click: 'click', click_at: 'click', right_click: 'click', double_click: 'click',
    double_click_at: 'click', click_and_hold: 'click',
    type: 'type', type_text: 'type', insert_text: 'type', clear_input: 'type',
    capture_screenshot: 'screenshot', navigate: 'navigate', refresh: 'navigate',
    go_back: 'navigate', go_forward: 'navigate', search: 'navigate',
    open_tab: 'open_tab', close_tab: 'close_tab',
    read_page: 'read_page', get_text: 'read_page', get_attribute: 'read_page',
    get_dom_snapshot: 'snapshot', get_page_snapshot: 'snapshot', execute_js: 'execute_js',
    run_task: 'task', fail_task: 'task', partial_task: 'task', complete_task: 'task',
    press_enter: 'key', press_key: 'key',
    select_option: 'form_control', check_box: 'form_control', focus: 'form_control',
    select_text_range: 'form_control',
    hover: 'hover',
    scroll: 'scroll', scroll_at: 'scroll', scroll_to_top: 'scroll', scroll_to_bottom: 'scroll',
    scroll_to_element: 'scroll',
    wait_for_element: 'wait', wait_for_stable: 'wait',
    drag: 'drag', drag_drop: 'drag', drag_variable_speed: 'drag',
    upload_file: 'upload', drop_file: 'upload',
    switch_tab: 'tab', list_tabs: 'tab',
    fill_sheet: 'sheet', read_sheet: 'sheet',
    fill_credential: 'vault', list_credentials: 'vault', list_payment_methods: 'vault',
    // The card fill has two names: a connected agent's, then Autopilot's.
    use_payment_method: 'vault', fill_payment_method: 'vault',
    search_capabilities: 'capability', invoke_capability: 'capability',
    trigger: 'trigger', stop_trigger: 'trigger', get_trigger_status: 'trigger', list_triggers: 'trigger',
    settings: 'settings'
  };
  const messageTools = {
    'mcp:get-dom': 'get_dom_snapshot', 'mcp:get-page-snapshot': 'get_page_snapshot',
    'mcp:read-page': 'read_page', 'mcp:capture-screenshot': 'capture_screenshot',
    'mcp:start-automation': 'run_task', 'mcp:go-back': 'go_back', 'mcp:get-tabs': 'list_tabs',
    'mcp:fill-credential': 'fill_credential', 'mcp:list-credentials': 'list_credentials',
    'mcp:list-payments': 'list_payment_methods', 'mcp:use-payment-method': 'use_payment_method',
    'mcp:capabilities-search': 'search_capabilities', 'mcp:capabilities-discover': 'search_capabilities',
    'mcp:capabilities-invoke': 'invoke_capability',
    'mcp:trigger': 'trigger', 'mcp:get-trigger-status': 'get_trigger_status', 'mcp:list-triggers': 'list_triggers',
    'mcp:get-settings': 'settings', 'mcp:set-setting': 'settings'
  };
  const excludedMessages = new Set([
    'mcp:task-accounting', 'mcp:get-task-snapshot', 'mcp:get-diagnostics', 'mcp:get-status',
    'mcp:stop-automation', 'mcp:stop-agent', 'mcp:stop-trigger', 'mcp:pong'
  ]);
  const reasonCodes = {
    ELEMENT_NOT_FOUND: 'target_not_found', element_not_found: 'target_not_found',
    SCREENSHOT_TARGET_NOT_FOUND: 'target_not_found',
    TARGET_DISABLED: 'target_disabled',
    TAB_NOT_OWNED: 'tab_ownership', active_tab_not_owned: 'tab_ownership', NO_OWNED_TAB: 'tab_ownership',
    TAB_OUT_OF_SCOPE: 'tab_ownership', TAB_INCOGNITO_NOT_SUPPORTED: 'tab_ownership',
    tab_owned_by_other_agent: 'tab_ownership',
    active_tab_close_rejected: 'active_tab_guard', restricted_active_tab: 'restricted_page',
    TRIGGER_PAGE_BLOCKED: 'restricted_page', mcp_route_invalid_params: 'invalid_arguments',
    invalid_client_label: 'invalid_arguments', VISUAL_FIELDS_REQUIRED: 'invalid_arguments',
    BADGE_NOT_ALLOWED: 'invalid_arguments', INVALID_SCREENSHOT_ARGUMENTS: 'invalid_arguments',
    AMBIGUOUS_TAB: 'invalid_arguments', INVALID_TAB_ID: 'invalid_arguments',
    SETTING_UNKNOWN_KEY: 'invalid_arguments', SETTING_REQUEST_INVALID: 'invalid_arguments',
    SETTING_VALUE_INVALID: 'invalid_arguments',
    upload_not_allowed: 'permission_denied', SETTING_PROTECTED_KEY: 'permission_denied',
    SETTING_DELEGATED_WRITE_REFUSED: 'permission_denied', SETTING_ENTERPRISE_MODE: 'permission_denied',
    mcp_route_unavailable: 'route_unavailable',
    capability_unavailable: 'route_unavailable', PAGE_UNRESPONSIVE: 'page_unresponsive',
    FRAME_UNRESPONSIVE: 'page_unresponsive',
    ACTION_RESPONSE_TIMEOUT: 'timeout', SCREENSHOT_DEBUGGER_BUSY: 'debugger_busy',
    FOREIGN_EXTENSION_FRAME: 'debugger_busy',
    TAB_NOT_FOREGROUND: 'foreground_required', TAB_HIDDEN: 'foreground_required',
    AGENT_NOT_REGISTERED: 'bridge_unavailable',
    BROWSER_NOT_CONNECTED: 'bridge_unavailable', extension_not_connected: 'bridge_unavailable',
    mcp_authority_not_ready: 'bridge_unavailable', delegation_authority_not_ready: 'bridge_unavailable',
    AGENT_REGISTRY_UNAVAILABLE: 'bridge_unavailable', agent_registry_unavailable: 'bridge_unavailable',
    EXECUTE_JS_BLOCKED_BY_CSP: 'script_policy', EXECUTE_JS_SCRIPT_ERROR: 'script_error',
    EXECUTE_JS_PAGE_UNAVAILABLE: 'page_unavailable', SCREENSHOT_PAGE_NOT_SCRIPTABLE: 'page_unavailable',
    FRAME_GONE: 'page_unavailable', FRAME_UNREACHABLE: 'page_unavailable',
    SCREENSHOT_CAPTURE_FAILED: 'capture_failed', SCREENSHOT_REGION_OUT_OF_BOUNDS: 'out_of_bounds',
    DIALOG_OPEN: 'blocked_by_prompt', vault_sheet_open: 'blocked_by_prompt',
    navigation_failed: 'navigation_failed', navigation_unavailable: 'navigation_failed',
    tab_closed_during_back: 'navigation_failed',
    NO_ACTIVE_TAB: 'tab_unavailable', no_active_tab: 'tab_unavailable', tab_unavailable: 'tab_unavailable',
    tab_not_found: 'tab_unavailable',
    SCREENSHOT_TOO_LARGE: 'limit_reached', AGENT_CAP_REACHED: 'limit_reached', TRIGGER_CAP_REACHED: 'limit_reached',
    TEXT_NOT_ENTERED: 'no_effect',
    tool_failed: 'unexpected_error', EXECUTE_JS_NO_RESULT: 'unexpected_error',
    // What a capability call (invoke_capability, search_capabilities) came
    // back with. utils/capability-router.js and the handlers it runs write
    // these codes. First what the site's own API answered to the call:
    RECIPE_LOGGED_OUT: 'signed_out',
    RECIPE_FORBIDDEN: 'site_error', RECIPE_HTTP_NOT_FOUND: 'site_error', RECIPE_HTTP_4XX: 'site_error',
    RECIPE_HTTP_5XX: 'site_error', RECIPE_WRITE_REFUSED: 'site_error',
    RECIPE_NETWORK_ERROR: 'network_error', RECIPE_NOT_SENT: 'network_error',
    RECIPE_RATE_LIMITED: 'rate_limited',
    RECIPE_RESPONSE_SHAPE_INVALID: 'response_invalid', RECIPE_EXPIRED: 'response_invalid',
    RECIPE_ENDPOINT_RETIRED: 'response_invalid',
    RECIPE_RESPONSE_TOO_LARGE: 'limit_reached', RECIPE_TIMEOUT: 'timeout',
    // then what was turned down: the arguments (BAD_INPUT by the site, the
    // other two by FSB before it asked), a site the user has not allowed,
    // and a capability FSB cannot run here or will not trust.
    RECIPE_BAD_INPUT: 'invalid_arguments', RECIPE_SCHEMA_INVALID: 'invalid_arguments',
    RECIPE_ORIGIN_MISMATCH: 'invalid_arguments',
    RECIPE_CONSENT_REQUIRED: 'permission_denied', RECIPE_CONSENT_BLOCKED: 'permission_denied',
    RECIPE_CONSENT_MUTATING_REQUIRED: 'permission_denied', RECIPE_CONSENT_DENIED: 'permission_denied',
    RECIPE_CONSENT_SENSITIVE_UNCONFIRMED: 'permission_denied',
    RECIPE_NOT_FOUND: 'route_unavailable', RECIPE_DOM_FALLBACK_PENDING: 'route_unavailable',
    RECIPE_LEARN_PENDING: 'route_unavailable', RECIPE_UNKNOWN_FIELD: 'route_unavailable',
    RECIPE_OPCODE_INVALID: 'route_unavailable', RECIPE_SIGNATURE_INVALID: 'route_unavailable',
    // and what the Google Sheets calls say (utils/google-sheets-session.js).
    GOOGLE_SHEETS_ACTIVE_TAB_REQUIRED: 'invalid_arguments', GOOGLE_SHEETS_TARGET_MISMATCH: 'invalid_arguments',
    GOOGLE_SHEETS_SESSION_UNAVAILABLE: 'page_unavailable', GOOGLE_SHEETS_INVALID_ARGUMENT: 'invalid_arguments',
    GOOGLE_SHEETS_REQUEST_TOO_LARGE: 'limit_reached', GOOGLE_SHEETS_RESPONSE_TOO_LARGE: 'limit_reached'
  };
  // Refusals made before anything was done to a page.
  const setupReasons = new Set([
    'tab_ownership', 'active_tab_guard', 'restricted_page', 'invalid_arguments',
    'permission_denied', 'route_unavailable', 'tab_unavailable', 'blocked_by_prompt'
  ]);
  // Two capability codes whose reason reads like such a refusal, but which do
  // not say that nothing was sent: the site turned the arguments down (400,
  // 422), or the direct call fell through, which happens before a request and
  // after one. A call that ends in either is never filed under the setup stage.
  const afterRequestCodes = new Set(['RECIPE_BAD_INPUT', 'RECIPE_DOM_FALLBACK_PENDING']);
  // The capability router may file what the site answered under the
  // fall-through code, and then it names one of these codes in `reason`.
  const fallThroughCauses = new Set(['RECIPE_EXPIRED', 'RECIPE_HTTP_4XX', 'RECIPE_HTTP_5XX']);
  const ignoredOutcomes = new Set([
    'stopped', 'cancelled', 'canceled', 'aborted', 'user_cancelled', 'user_canceled',
    'user_declined', 'idle_timeout', 'expired'
  ]);
  // Tools that name an element. How the element was named is reported for these.
  const targetedFamilies = new Set(['click', 'type', 'read_page', 'key', 'form_control', 'hover',
    'scroll', 'wait', 'drag', 'upload']);
  // The readiness check in content/accessibility.js writes one of these after
  // "Element not ready". Each is FSB's own wording, never text from a page.
  const readinessReasons = [
    [/^(Element has zero dimensions|Element not visible|Element has display:none|Element has visibility:hidden|Element has opacity:0|Element is null or undefined)/, 'target_hidden'],
    [/^(Element is disabled|Ancestor button is disabled|Element has aria-disabled|Ancestor has aria-disabled|Element is inert)/, 'target_disabled'],
    [/^Element position is unstable/, 'target_unstable'],
    [/^Element is outside viewport/, 'target_offscreen'],
    [/^Element (is )?obscured\b/, 'target_obscured'],
    [/^(Element is readonly|Element has aria-readonly|Element has contenteditable)/, 'target_not_editable']
  ];
  // What Chrome and Safari say when a tab, a window or a page is not there to
  // work on, and what Autopilot's executor says of a tab that went away under
  // an action. Matched at the start only; the rest of the message stays local.
  const browserReasons = [
    [/^(No tab with (given )?id\b|No current window\b|No window with id\b|Browser windows not allowed\b|Tabs cannot be edited right now\b|The tab was closed\b|Tab was closed or became inaccessible\b|Invalid call to (tabs|windows)\.\w+\(\)\. (Tab|Window)( '\d+' was)? not found\b)/i, 'tab_unavailable'],
    [/^(Cannot access (a chrome|contents of|a chrome-extension)|The extensions gallery cannot be scripted|The New Tab Page cannot be scripted|This page cannot be scripted)/i, 'restricted_page'],
    [/^(Frame with ID \d+ (is showing error page|was removed|is not ready)|Tab containing frame with ID \d+ was removed|No frame with id\b)/i, 'page_unavailable'],
    [/^(Debugger is not attached\b|Another debugger is already attached\b|Cannot attach to this target\b)/i, 'debugger_busy']
  ];
  // Codes that say only that something failed. When FSB knows the browser's
  // sentence that came with one, the sentence says more.
  const catchAllCodes = new Set(['tool_failed', 'mcp_route_unavailable', 'SCREENSHOT_CAPTURE_FAILED', 'EXECUTE_JS_NO_RESULT']);

  function label(labels, key) {
    return typeof key === 'string' && Object.hasOwn(labels, key) ? labels[key] : null;
  }

  function match(rules, text) {
    for (const [pattern, reason] of rules) if (pattern.test(text)) return reason;
    return null;
  }

  // A tool's catch puts its own name before the browser's sentence, and
  // Autopilot's executor (ai/tool-executor.js) the route it took before that:
  // "navigate failed: ", "Background tool navigate failed: ".
  const caughtPrefix = /^(?:(?:Background|Content|CDP) tool )?[a-z_]+ failed: /;

  function browserReason(error) {
    return match(browserReasons, error.replace(caughtPrefix, ''));
  }

  function uncertain(response, detail) {
    return response.mayHaveExecuted === true || response.outcome === 'unknown' ||
      detail?.mayHaveExecuted === true || detail?.outcome === 'unknown';
  }

  // The code of a failed call, when the table knows it. Autopilot's results
  // carry the handler's own answer one level down.
  function knownCode(response, detail) {
    const code = [response.errorCode, response.code, detail?.errorCode, detail?.code].find(value => label(reasonCodes, value));
    if (code !== 'RECIPE_DOM_FALLBACK_PENDING') return code;
    // A capability call that fell through to the page says why when it knows.
    return [response.reason, detail?.reason].find(value => fallThroughCauses.has(value)) || code;
  }

  // `fault` says the error was one FSB did not expect: it was thrown.
  function errorReason(name, response, detail, fault, code) {
    const error = [response.error, response.message, detail?.error].find(text => typeof text === 'string');
    // Safari has no debugger, so it can only capture the tab on screen. It
    // says so under the general capture code, which would hide the cause.
    // Only a screenshot's message is read for this: another tool's message
    // may be words FSB did not write.
    if (typeof error === 'string' && label(toolFamilies, name) === 'screenshot' &&
        /^(Only the tab on screen\b|The tab left the screen\b|The browser returned no frame\b)/i.test(error)) return 'foreground_required';
    // A code says why. Read it first: a page that stopped answering mid-action
    // is "page unresponsive", and the stage records that the effect is unknown.
    const typed = label(reasonCodes, code);
    if (typed) return catchAllCodes.has(code) && typeof error === 'string' ? browserReason(error) || typed : typed;
    if (uncertain(response, detail)) return 'effect_uncertain';
    if (response.refStale === true || detail?.refStale === true) return 'target_not_found';
    // wait_for_element answers a timeout with found:false and no message.
    if (name === 'wait_for_element' && (response.found === false || detail?.found === false)) return 'timeout';
    const unnamed = fault ? 'unexpected_error' : 'unknown';
    // Some older handlers expose only a message. Match the FSB-authored prefix;
    // interpolated selectors, page text and exception details stay local.
    if (typeof error !== 'string') return unnamed;
    // execute_js hands back the message of the script it ran, and a script may
    // throw any words: "Element not found", "No tab with id". Both surfaces put
    // a code on a script's failure, so a message that came back without one
    // is read only behind the prefix FSB's own catch writes, where what
    // follows is the browser's sentence. What the bridge threw is FSB's too.
    if (name === 'execute_js' && !fault && !caughtPrefix.test(error)) return unnamed;
    // A capability's message may be the site's own words, so it is read behind
    // FSB's own prefix with the tool's name alone, too.
    if (label(toolFamilies, name) === 'capability' && !fault && !(caughtPrefix.test(error) && error.includes(name + ' failed: '))) return unnamed;
    const exact = label(reasonCodes, error);
    if (exact) return exact;
    if (/^(Element not found\b|Input element not found\b|No visible element found\b|Element no longer in DOM\b|Element became stale after scrolling\b|Select element not found\b|Checkbox\/radio element not found\b|(Source|Target|Dropzone) element not found\b|Element ref "|Unknown ref ")/i.test(error)) return 'target_not_found';
    const notReady = /^Element not ready(?: for [a-z ]+)?(?:: (.*))?/is.exec(error);
    if (notReady) return match(readinessReasons, notReady[1] || '') || 'target_not_ready';
    if (/^(Target is not editable|Element is not editable|Element is not an input field|Selector does not identify a single editable field|Selector must identify exactly one editable field|Target is not one editable field)\b/i.test(error)) return 'target_not_editable';
    if (/^(Unknown tool:|Unknown MCP (tool|message type)\b)/i.test(error)) return 'route_unavailable';
    if (/^(Refused to evaluate a string as JavaScript|Evaluating a string as JavaScript violates)\b/i.test(error)) return 'script_policy';
    if (/^(Action \w+ timed out\b|Task timed out\b)/i.test(error)) return 'timeout';
    return browserReason(error) || unnamed;
  }

  function targetMethod(args) {
    if (typeof args.selector === 'string' && /^e\d+$/i.test(args.selector.trim())) return 'reference';
    if (Object.hasOwn(args, 'selector')) return 'selector';
    if (Object.hasOwn(args, 'ref') || Object.hasOwn(args, 'elementId') || Object.hasOwn(args, 'element_id')) return 'reference';
    if (Object.hasOwn(args, 'x') && Object.hasOwn(args, 'y')) return 'coordinates';
    return null;
  }

  function record(surface, stage, tool, reason, args, recovery = 'unknown') {
    const row = { stage, tool, reason, recovery, surface };
    if (tool === 'close_tab' && (reason === 'active_tab_guard' || reason === 'tab_ownership') &&
        typeof args?.allow_active === 'boolean') {
      row.active_close_override = args.allow_active;
    } else if ((stage === 'browser_action' || stage === 'effect_verification') &&
               targetedFamilies.has(tool) && args && typeof args === 'object') {
      const method = targetMethod(args) || (Object.hasOwn(args, 'text') && tool === 'click' ? 'other' : null);
      if (method) row.target_method = method;
    }
    try {
      const pending = globalThis.fsbFailureDiagnostics?.record(row);
      pending?.catch?.(() => {});
    } catch (_) { /* Diagnostics must not interrupt an action or its response. */ }
  }

  // `fault` is false for an error that was thrown on purpose (see mcp below).
  function classify(surface, name, args, result, thrown, preflightReason, fault = thrown) {
    if (!result || (!thrown && result.success !== false && result.ok !== false)) return;
    const detail = result.result;
    if ([result.status, result.outcome, result.reason, result.code, result.errorCode,
         detail?.reason, detail?.code, detail?.errorCode].some(value => ignoredOutcomes.has(value))) return;
    // A sheet that nobody answered, or that closed, is not a failure of FSB.
    // The card sheet marks itself declined; the login sheet has its own code.
    const prompt = [result, detail].find(part => part &&
      (part.declined === true || part.errorCode === 'credential_not_provided'));
    if (prompt && ['timeout', 'closed', 'replaced'].includes(prompt.reason)) return;
    const code = knownCode(result, detail);
    const reason = preflightReason === 'invalid_arguments' || preflightReason === 'permission_denied'
      ? preflightReason : errorReason(name, result, detail, fault, code);
    const unsure = uncertain(result, detail) && !preflightReason;
    let stage = 'browser_action';
    if (unsure) stage = 'effect_verification';
    else if (reason === 'bridge_unavailable') stage = 'connection';
    else if ((setupReasons.has(reason) && !afterRequestCodes.has(code)) || name === 'run_task') stage = 'setup';
    // The coordinate fallback reports both its use and whether the effect
    // could be verified. An ambiguous primary action alone says nothing
    // about later recovery.
    const attemptedFallback = result.fallbackUsed === true || detail?.fallbackUsed === true;
    record(surface, stage, label(toolFamilies, name) || 'other', reason, args,
      unsure && attemptedFallback ? 'unverified' : 'unknown');
  }

  // Autopilot's loop calls this for each of its own tool calls.
  function action(name, args, result, thrown = false, preflightReason = null) {
    classify('autopilot', name, args, result, thrown, preflightReason);
  }

  // The bridge calls this for each message from a connected agent.
  function mcp(type, payload, result, thrown = false) {
    if (typeof type !== 'string' || !type.startsWith('mcp:') || excludedMessages.has(type)) return;
    // The first stale-registration response triggers a transparent host retry.
    // The retry carries accountingCall and is the externally visible result.
    if (payload?.recordingCallId && !payload.accountingCall &&
        (result?.code === 'AGENT_NOT_REGISTERED' || result?.errorCode === 'AGENT_NOT_REGISTERED')) return;
    let tool = type === 'mcp:execute-action' || type === 'mcp:task-status'
      ? payload?.tool : label(messageTools, type);
    if (type === 'mcp:task-status' && tool === 'fail_task' && result?.status === 'failed') {
      record('mcp', 'task', 'task', 'task_failed');
      return;
    }
    // An accepted run's terminal result is also returned to its MCP caller.
    // The agent loop records the terminal failure at the point of diagnosis.
    if (type === 'mcp:start-automation' && result?.sessionId) {
      if (result.partial_outcome === 'timeout') record('mcp', 'task', 'task', 'timeout');
      return;
    }
    // Wire verbs such as cdpClickAt use the registry's canonical MCP name.
    if (type === 'mcp:execute-action' && (thrown || result?.success === false) && typeof getToolByNameOrVerb === 'function') {
      tool = getToolByNameOrVerb(tool)?.name || tool;
    }
    // run_task turns a start down by throwing (ws/mcp-bridge-client.js
    // _handleStartAutomation): another task runs in the tab, the tab is gone.
    // FSB refused on purpose, so that is no error it did not expect. A code
    // or a sentence it knows still names the cause.
    classify('mcp', tool, payload?.params ?? payload, result, thrown, null, thrown && type !== 'mcp:start-automation');
  }

  function terminal(reason, providerStatus, hasPriorActions = false) {
    if (reason === 'task') record('autopilot', 'task', 'task', 'task_failed');
    else if (reason === 'setup') record('autopilot', 'setup', 'task', 'task_failed');
    else if (reason === 'provider') {
      const code = providerStatus === 401 || providerStatus === 403 ? 'provider_auth'
        : providerStatus === 400 ? 'provider_request' : 'provider_error';
      record('autopilot', hasPriorActions === true ? 'task' : 'setup', 'provider', code);
    }
  }

  function missingContent() {
    record('autopilot', 'setup', 'task', 'page_unresponsive');
  }

  globalThis.FsbFailureClassifier = Object.freeze({ action, mcp, terminal, missingContent });
})();
