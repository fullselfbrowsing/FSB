// Only the fixed labels constructed here may enter failure diagnostics.
(() => {
  'use strict';

  const toolFamilies = {
    click: 'click', click_at: 'click', right_click: 'click', double_click: 'click',
    double_click_at: 'click', click_and_hold: 'click',
    type: 'type', type_text: 'type', insert_text: 'type', clear_input: 'type',
    capture_screenshot: 'screenshot', navigate: 'navigate', refresh: 'navigate',
    go_back: 'navigate', go_forward: 'navigate', open_tab: 'open_tab', close_tab: 'close_tab',
    read_page: 'read_page', get_text: 'read_page', get_attribute: 'read_page',
    get_dom_snapshot: 'snapshot', get_page_snapshot: 'snapshot', execute_js: 'execute_js',
    run_task: 'task', fail_task: 'task', partial_task: 'task', complete_task: 'task'
  };
  const messageTools = {
    'mcp:get-dom': 'get_dom_snapshot', 'mcp:get-page-snapshot': 'get_page_snapshot',
    'mcp:read-page': 'read_page', 'mcp:capture-screenshot': 'capture_screenshot',
    'mcp:start-automation': 'run_task'
  };
  const excludedMessages = new Set([
    'mcp:task-accounting', 'mcp:get-task-snapshot', 'mcp:get-diagnostics', 'mcp:get-status',
    'mcp:stop-automation', 'mcp:stop-agent', 'mcp:stop-trigger', 'mcp:pong'
  ]);
  const reasonCodes = {
    ELEMENT_NOT_FOUND: 'target_not_found', element_not_found: 'target_not_found',
    TAB_NOT_OWNED: 'tab_ownership', active_tab_not_owned: 'tab_ownership',
    active_tab_close_rejected: 'active_tab_guard', restricted_active_tab: 'restricted_page',
    TRIGGER_PAGE_BLOCKED: 'restricted_page', mcp_route_invalid_params: 'invalid_arguments',
    invalid_client_label: 'invalid_arguments', VISUAL_FIELDS_REQUIRED: 'invalid_arguments',
    BADGE_NOT_ALLOWED: 'invalid_arguments', mcp_route_unavailable: 'route_unavailable',
    capability_unavailable: 'route_unavailable', PAGE_UNRESPONSIVE: 'page_unresponsive',
    ACTION_RESPONSE_TIMEOUT: 'timeout', SCREENSHOT_DEBUGGER_BUSY: 'debugger_busy',
    FOREIGN_EXTENSION_FRAME: 'debugger_busy',
    TAB_NOT_FOREGROUND: 'foreground_required', AGENT_NOT_REGISTERED: 'bridge_unavailable',
    BROWSER_NOT_CONNECTED: 'bridge_unavailable', extension_not_connected: 'bridge_unavailable',
    mcp_authority_not_ready: 'bridge_unavailable', delegation_authority_not_ready: 'bridge_unavailable'
  };
  const setupReasons = new Set([
    'tab_ownership', 'active_tab_guard', 'restricted_page', 'invalid_arguments',
    'permission_denied', 'route_unavailable'
  ]);
  const ignoredOutcomes = new Set([
    'stopped', 'cancelled', 'canceled', 'aborted', 'user_cancelled', 'user_canceled',
    'user_declined', 'idle_timeout', 'expired'
  ]);

  function label(labels, key) {
    return typeof key === 'string' && Object.hasOwn(labels, key) ? labels[key] : null;
  }

  function errorReason(response, detail) {
    if (response.mayHaveExecuted === true || response.outcome === 'unknown' ||
        detail?.mayHaveExecuted === true || detail?.outcome === 'unknown') return 'effect_uncertain';
    const typed = label(reasonCodes, response.errorCode) || label(reasonCodes, response.code) ||
      label(reasonCodes, detail?.errorCode) || label(reasonCodes, detail?.code);
    if (typed) return typed;
    // Some older handlers expose only a message. Match the FSB-authored prefix;
    // interpolated selectors, page text and exception details stay local.
    const error = typeof response.error === 'string' ? response.error : response.message;
    if (typeof error !== 'string') return 'unknown';
    const exact = label(reasonCodes, error);
    if (exact) return exact;
    if (/^(Element not found\b|Input element not found\b|No visible element found\b)/i.test(error)) return 'target_not_found';
    if (/^Element not ready\b/i.test(error)) return 'target_not_ready';
    if (/^(Target is not editable|Element is not editable)\b/i.test(error)) return 'target_not_editable';
    if (/^(Unknown tool:|Unknown MCP (tool|message type)\b)/i.test(error)) return 'route_unavailable';
    if (/^(Refused to evaluate a string as JavaScript|Evaluating a string as JavaScript violates)\b/i.test(error)) return 'script_policy';
    if (/^(Action \w+ timed out\b|Task timed out\b)/i.test(error)) return 'timeout';
    return 'unknown';
  }

  function record(stage, tool, reason, args, recovery = 'unknown') {
    const row = { stage, tool, reason, recovery };
    if (tool === 'close_tab' && (reason === 'active_tab_guard' || reason === 'tab_ownership') &&
        typeof args?.allow_active === 'boolean') {
      row.active_close_override = args.allow_active;
    } else if ((stage === 'browser_action' || stage === 'effect_verification') &&
               ['click', 'type', 'read_page'].includes(tool) && args) {
      if (Object.hasOwn(args, 'selector')) row.target_method = 'selector';
      else if (Object.hasOwn(args, 'ref') || Object.hasOwn(args, 'elementId') || Object.hasOwn(args, 'element_id')) row.target_method = 'reference';
      else if (Object.hasOwn(args, 'x') && Object.hasOwn(args, 'y')) row.target_method = 'coordinates';
      else if (Object.hasOwn(args, 'text') && tool === 'click') row.target_method = 'other';
    }
    try {
      const pending = globalThis.fsbFailureDiagnostics?.record(row);
      pending?.catch?.(() => {});
    } catch (_) { /* Diagnostics must not interrupt an action or its response. */ }
  }

  function action(name, args, result, thrown = false, preflightReason = null) {
    if (!result || (!thrown && result.success !== false && result.ok !== false)) return;
    const detail = result.result;
    if ([result.status, result.outcome, result.reason, result.code, result.errorCode,
         detail?.reason, detail?.code, detail?.errorCode].some(value => ignoredOutcomes.has(value))) return;
    const vaultPrompt = result.declined === true ? result : detail?.declined === true ? detail : null;
    if (vaultPrompt && ['timeout', 'closed', 'replaced'].includes(vaultPrompt.reason)) return;
    const reason = preflightReason === 'invalid_arguments' || preflightReason === 'permission_denied'
      ? preflightReason : errorReason(result, detail);
    let stage = 'browser_action';
    if (reason === 'effect_uncertain') stage = 'effect_verification';
    else if (reason === 'bridge_unavailable') stage = 'connection';
    else if (setupReasons.has(reason) || name === 'run_task') stage = 'setup';
    // The coordinate fallback reports both its use and whether the effect
    // could be verified. An ambiguous primary action alone says nothing
    // about later recovery.
    const attemptedFallback = result.fallbackUsed === true || detail?.fallbackUsed === true;
    record(stage, label(toolFamilies, name) || 'other', reason, args,
      reason === 'effect_uncertain' && attemptedFallback ? 'unverified' : 'unknown');
  }

  function mcp(type, payload, result, thrown = false) {
    if (typeof type !== 'string' || !type.startsWith('mcp:') || excludedMessages.has(type)) return;
    // The first stale-registration response triggers a transparent host retry.
    // The retry carries accountingCall and is the externally visible result.
    if (payload?.recordingCallId && !payload.accountingCall &&
        (result?.code === 'AGENT_NOT_REGISTERED' || result?.errorCode === 'AGENT_NOT_REGISTERED')) return;
    let tool = type === 'mcp:execute-action' || type === 'mcp:task-status'
      ? payload?.tool : label(messageTools, type);
    if (type === 'mcp:task-status' && tool === 'fail_task' && result?.status === 'failed') {
      record('task', 'task', 'task_failed');
      return;
    }
    // An accepted run's terminal result is also returned to its MCP caller.
    // The agent loop records the terminal failure at the point of diagnosis.
    if (type === 'mcp:start-automation' && result?.sessionId) {
      if (result.partial_outcome === 'timeout') record('task', 'task', 'timeout');
      return;
    }
    // Wire verbs such as cdpClickAt use the registry's canonical MCP name.
    if (type === 'mcp:execute-action' && (thrown || result?.success === false) && typeof getToolByNameOrVerb === 'function') {
      tool = getToolByNameOrVerb(tool)?.name || tool;
    }
    action(tool, payload?.params ?? payload, result, thrown);
  }

  function terminal(reason, providerStatus, hasPriorActions = false) {
    if (reason === 'task') record('task', 'task', 'task_failed');
    else if (reason === 'setup') record('setup', 'task', 'task_failed');
    else if (reason === 'provider') {
      const code = providerStatus === 401 || providerStatus === 403 ? 'provider_auth'
        : providerStatus === 400 ? 'provider_request' : 'provider_error';
      record(hasPriorActions === true ? 'task' : 'setup', 'provider', code);
    }
  }

  function missingContent() {
    record('setup', 'task', 'page_unresponsive');
  }

  globalThis.FsbFailureClassifier = Object.freeze({ action, mcp, terminal, missingContent });
})();
