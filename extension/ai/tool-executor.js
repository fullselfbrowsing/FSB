/**
 * Unified Tool Executor for FSB Browser Automation
 *
 * Single dispatch function that routes shared browser tools to their correct
 * handler based on _route metadata from tool-definitions.js.
 *
 * Replaces duplicated routing logic in background.js (autopilot lines 10892-10955,
 * MCP lines 13647-13740) with one shared function.
 *
 * Routes:
 *   - 'content': chrome.tabs.sendMessage to content script
 *   - 'cdp': options.cdpHandler callback (delegates to executeCDPToolDirect)
 *   - 'background': chrome.tabs APIs or options.dataHandler callback
 *
 * @module tool-executor
 */

'use strict';

// In Chrome extension importScripts context, TOOL_REGISTRY and getToolByName
// are already globals from tool-definitions.js loaded before this file.
// In Node.js/test context, fall back to require().
// Prefix with _te_ to avoid collisions with agent-loop.js in shared global scope.
var _te_defs = (typeof TOOL_REGISTRY !== 'undefined')
  ? { TOOL_REGISTRY, getToolByName }
  : require('./tool-definitions.js');
var _te_getToolByName = _te_defs.getToolByName;
// Autopilot's saved-card tools, defined outside TOOL_REGISTRY (see
// tool-definitions.js AUTOPILOT_VAULT_TOOLS).
var _te_autopilotVaultTools = (typeof AUTOPILOT_VAULT_TOOLS !== 'undefined')
  ? AUTOPILOT_VAULT_TOOLS
  : (_te_defs.AUTOPILOT_VAULT_TOOLS || []);

// ---------------------------------------------------------------------------
// Structured result factory
// ---------------------------------------------------------------------------

/**
 * Create a structured tool result.
 * Every tool execution returns this shape for consistent downstream handling.
 *
 * @param {Object} fields
 * @param {boolean} fields.success - Whether the tool achieved its intended effect
 * @param {boolean} [fields.hadEffect=false] - Whether the page/state changed
 * @param {string|null} [fields.error=null] - Error message if success=false
 * @param {boolean} [fields.navigationTriggered=false] - Whether a page navigation occurred
 * @param {Object|null} [fields.result=null] - Tool-specific payload
 * @returns {Object} Structured result
 */
function makeResult({ success, hadEffect = false, error = null, navigationTriggered = false, result = null }) {
  return {
    success: Boolean(success),
    hadEffect: Boolean(hadEffect),
    error: error || null,
    navigationTriggered: Boolean(navigationTriggered),
    result: result || null
  };
}

function buildAutopilotTriggerParams(params, tabId) {
  const cleaned = Object.assign({}, params || {});
  const ownershipFields = ['agent_id', 'agentId', 'ownership_token', 'ownershipToken'];
  const tabAliasFields = ['tab_id', 'tabId', 'target_tab_id', 'targetTabId'];
  for (const field of ownershipFields) {
    delete cleaned[field];
  }
  if (Object.prototype.hasOwnProperty.call(cleaned, 'targetTabId')
      && !Object.prototype.hasOwnProperty.call(cleaned, 'target_tab_id')) {
    cleaned.target_tab_id = cleaned.targetTabId;
    delete cleaned.targetTabId;
  }
  const hasTabAlias = tabAliasFields.some((field) => (
    Object.prototype.hasOwnProperty.call(cleaned, field)
  ));
  if (!hasTabAlias && Number.isFinite(Number(tabId))) {
    cleaned.tab_id = Number(tabId);
  }
  return cleaned;
}

function autopilotTriggerHadEffect(toolName, response) {
  if (!response || response.success === false) return false;
  if (toolName === 'trigger') return true;
  if (toolName === 'stop_trigger') return response.stopped === true;
  return false;
}

// ---------------------------------------------------------------------------
// Guarded page scripts (execute_js)
// ---------------------------------------------------------------------------

/**
 * Run execute_js code in the page's MAIN world without letting it act through
 * a control the page has disabled (#156). Chrome refuses trusted clicks on a
 * disabled control, but a script can still dispatch a synthetic click at it,
 * submit its form, or re-enable it and click. Each of those carries out an
 * action the page is deliberately blocking.
 *
 * While the code runs, the script's own direct calls are checked. An
 * activation aimed at a disabled control (click(), dispatchEvent() of
 * click/dblclick/auxclick/submit, form.submit()/requestSubmit()) is dropped and
 * reported, and so is an attempt to re-enable one (the disabled property, the
 * disabled or aria-disabled attribute). Refusing the re-enable matters as much
 * as refusing the click: a button the script enabled would stay enabled for
 * the next tool call. Page code that runs inside the script's own calls is not
 * checked, so a page that enables its own button in response to the script
 * keeps working. That covers listeners for events the script dispatches,
 * clicks on enabled controls, focus and blur, typing through execCommand,
 * form reset, and custom-element callbacks run by the script's attribute
 * writes. Everything else the code does runs unchanged.
 *
 * Passed as chrome.scripting.executeScript({ func }), so it is serialized and
 * must stay self-contained. Only synchronous work is covered: the guard comes
 * off as soon as the code returns.
 *
 * @param {string} __fsbCode - Code to run
 * @param {'eval'|'function'} __fsbMode - 'eval' returns the completion value
 *   (autopilot shape), or runs code with a top-level return as a function
 *   body; 'function' runs the code as a function body (MCP shape)
 * @returns {Object} The caller's usual result shape, plus `blocked` when an
 *   activation was dropped
 */
function fsbRunGuardedPageScript(__fsbCode, __fsbMode) {
  var __fsbGuard = (function installDisabledControlGuard() {
    var CONTROL_TAGS = { BUTTON: true, INPUT: true, SELECT: true, TEXTAREA: true, OPTION: true, OPTGROUP: true };
    var ACTIVATION_EVENTS = { click: true, dblclick: true, auxclick: true };
    var blocked = [];
    var restorers = [];
    var state = { active: true, depth: 0 };

    function parentOf(node) {
      var parent = node.parentNode;
      return parent && parent.nodeType === 11 ? parent.host : parent;
    }

    function disabledReason(node) {
      if (CONTROL_TAGS[node.tagName]) {
        try { if (node.matches(':disabled')) return 'native_disabled'; } catch (_e) { /* :disabled unsupported */ }
      }
      if (node.getAttribute('aria-disabled') === 'true') return 'aria_disabled';
      return null;
    }

    function blockedTarget(target) {
      for (var node = target; node && node.nodeType === 1; node = parentOf(node)) {
        var reason = disabledReason(node);
        if (reason) return { node: node, reason: reason };
      }
      return null;
    }

    function defaultButton(form) {
      var controls = form.elements || [];
      for (var i = 0; i < controls.length; i++) {
        var el = controls[i];
        var type = String(el.type || '').toLowerCase();
        if ((el.tagName === 'BUTTON' && type === 'submit') || (el.tagName === 'INPUT' && (type === 'submit' || type === 'image'))) {
          return el;
        }
      }
      return null;
    }

    function record(action, hit) {
      blocked.push({
        action: action,
        reason: hit.reason,
        tag: hit.node.tagName,
        id: hit.node.id || null,
        text: String(hit.node.innerText || hit.node.value || hit.node.textContent || '').trim().slice(0, 60)
      });
    }

    function patchMethod(proto, name, makeWrapper) {
      if (!proto || typeof proto[name] !== 'function') return;
      var original = proto[name];
      proto[name] = makeWrapper(original);
      restorers.push(function() { proto[name] = original; });
    }

    // Runs page listeners triggered by the script without checking them.
    function passThrough(original, self, args) {
      state.depth++;
      try { return original.apply(self, args); } finally { state.depth--; }
    }

    function checking() { return state.active && state.depth === 0; }

    patchMethod(EventTarget.prototype, 'dispatchEvent', function(original) {
      return function(event) {
        if (checking() && event && this && this.nodeType === 1) {
          var hit = null;
          if (ACTIVATION_EVENTS[event.type]) hit = blockedTarget(this);
          else if (event.type === 'submit' && this.tagName === 'FORM') {
            var submitter = defaultButton(this);
            hit = submitter ? blockedTarget(submitter) : null;
          }
          if (hit) { record('dispatchEvent:' + event.type, hit); return false; }
        }
        return passThrough(original, this, arguments);
      };
    });
    patchMethod(HTMLElement.prototype, 'click', function(original) {
      return function() {
        if (checking()) {
          var hit = blockedTarget(this);
          if (hit) { record('click', hit); return undefined; }
        }
        return passThrough(original, this, arguments);
      };
    });
    ['submit', 'requestSubmit'].forEach(function(name) {
      patchMethod(HTMLFormElement.prototype, name, function(original) {
        return function(submitter) {
          if (checking()) {
            var target = (name === 'requestSubmit' && submitter) ? submitter : defaultButton(this);
            var hit = target ? blockedTarget(target) : null;
            if (hit) { record(name, hit); return undefined; }
          }
          return passThrough(original, this, arguments);
        };
      });
    });
    // Other calls that run page listeners synchronously: focus changes, typing
    // through execCommand (beforeinput/input), and form reset (reset).
    [
      [HTMLElement.prototype, ['focus', 'blur']],
      [Document.prototype, ['execCommand']],
      [HTMLFormElement.prototype, ['reset']]
    ].forEach(function(entry) {
      entry[1].forEach(function(name) {
        patchMethod(entry[0], name, function(original) {
          return function() { return passThrough(original, this, arguments); };
        });
      });
    });

    // Refuses the script's own attempt to re-enable a disabled control.
    // Returns true when the change must not be applied.
    function refuseEnable(el, attrName, enabling) {
      if (!checking() || !enabling || !el || el.nodeType !== 1) return false;
      var disabledNow = attrName === 'disabled'
        ? el.hasAttribute('disabled')
        : el.getAttribute('aria-disabled') === 'true';
      if (!disabledNow) return false;
      record('enable', { node: el, reason: attrName === 'disabled' ? 'native_disabled' : 'aria_disabled' });
      return true;
    }
    function isDisableAttr(name) {
      var lower = String(name).toLowerCase();
      return lower === 'disabled' || lower === 'aria-disabled' ? lower : null;
    }
    patchMethod(Element.prototype, 'removeAttribute', function(original) {
      return function(name) {
        var attr = isDisableAttr(name);
        if (attr && refuseEnable(this, attr, true)) return undefined;
        return passThrough(original, this, arguments);
      };
    });
    patchMethod(Element.prototype, 'removeAttributeNode', function(original) {
      return function(node) {
        var attr = node && isDisableAttr(node.name);
        if (attr && refuseEnable(this, attr, true)) return node;
        return passThrough(original, this, arguments);
      };
    });
    patchMethod(Element.prototype, 'setAttribute', function(original) {
      return function(name, value) {
        if (isDisableAttr(name) === 'aria-disabled' && refuseEnable(this, 'aria-disabled', String(value) !== 'true')) return undefined;
        return passThrough(original, this, arguments);
      };
    });
    patchMethod(Element.prototype, 'toggleAttribute', function(original) {
      return function(name, force) {
        var attr = isDisableAttr(name);
        if (attr) {
          var removing = force === undefined ? this.hasAttribute(attr) : !force;
          if (refuseEnable(this, attr, removing)) return true;
        }
        return passThrough(original, this, arguments);
      };
    });
    patchMethod(NamedNodeMap.prototype, 'removeNamedItem', function(original) {
      return function(name) {
        var attr = isDisableAttr(name);
        var owner = attr && this.getNamedItem(name) && this.getNamedItem(name).ownerElement;
        if (owner && refuseEnable(owner, attr, true)) return null;
        return passThrough(original, this, arguments);
      };
    });
    [HTMLButtonElement, HTMLInputElement, HTMLSelectElement, HTMLTextAreaElement, HTMLFieldSetElement, HTMLOptGroupElement, HTMLOptionElement].forEach(function(Ctor) {
      var proto = Ctor && Ctor.prototype;
      var desc = proto && Object.getOwnPropertyDescriptor(proto, 'disabled');
      if (!desc || typeof desc.set !== 'function') return;
      Object.defineProperty(proto, 'disabled', Object.assign({}, desc, {
        set: function(value) {
          if (refuseEnable(this, 'disabled', !value)) return;
          passThrough(desc.set, this, [value]);
        }
      }));
      restorers.push(function() { Object.defineProperty(proto, 'disabled', desc); });
    });
    var ariaDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'ariaDisabled');
    if (ariaDesc && typeof ariaDesc.set === 'function') {
      Object.defineProperty(Element.prototype, 'ariaDisabled', Object.assign({}, ariaDesc, {
        set: function(value) {
          if (refuseEnable(this, 'aria-disabled', String(value) !== 'true')) return;
          passThrough(ariaDesc.set, this, [value]);
        }
      }));
      restorers.push(function() { Object.defineProperty(Element.prototype, 'ariaDisabled', ariaDesc); });
    }

    return {
      blocked: blocked,
      remove: function() {
        state.active = false;
        for (var i = restorers.length - 1; i >= 0; i--) {
          try { restorers[i](); } catch (_e) { /* keep restoring the rest */ }
        }
      }
    };
  })();

  var __fsbOutcome;
  try {
    if (__fsbMode === 'function') {
      var __fsbValue = new Function(__fsbCode)();
      if (__fsbValue === undefined) __fsbOutcome = { value: 'undefined' };
      else if (__fsbValue === null) __fsbOutcome = { value: 'null' };
      else if (typeof __fsbValue === 'object') {
        try { __fsbOutcome = { value: JSON.stringify(__fsbValue) }; } catch (_e) { __fsbOutcome = { value: String(__fsbValue) }; }
      } else __fsbOutcome = { value: String(__fsbValue) };
    } else {
      var __fsbResult;
      try {
        __fsbResult = eval(__fsbCode);
      } catch (__fsbParseError) {
        // The tool text tells the model that code runs as a function body and
        // may use return (MCP's shape). A top-level return does not parse as
        // eval code, so nothing has run yet: run it as a function body. Only
        // the engines' own parse messages count, so code that threw while
        // running is never run twice.
        var __fsbReturnOutside = /^Illegal return statement$|^Return statements are only valid inside functions/;
        if (!(__fsbParseError instanceof SyntaxError) || !__fsbReturnOutside.test(__fsbParseError.message || '')) throw __fsbParseError;
        __fsbResult = new Function(__fsbCode)();
      }
      if (__fsbResult === undefined) {
        __fsbOutcome = { success: true, result: null };
      } else {
        // An array or a plain object comes back as JSON, as MCP's execute_js
        // returns it (see the execute_js case in executeBackgroundTool).
        var __fsbText = null;
        if (__fsbResult !== null && typeof __fsbResult === 'object') {
          var __fsbProto = Object.getPrototypeOf(__fsbResult);
          if (Array.isArray(__fsbResult) || __fsbProto === Object.prototype || __fsbProto === null) {
            try { __fsbText = JSON.stringify(__fsbResult); } catch (_jsonError) { __fsbText = null; }
          }
        }
        if (typeof __fsbText !== 'string') __fsbText = String(__fsbResult);
        __fsbOutcome = { success: true, result: __fsbText.substring(0, 5000) };
      }
    }
  } catch (__fsbError) {
    var __fsbMessage = (__fsbError && __fsbError.message) || String(__fsbError);
    __fsbOutcome = __fsbMode === 'function' ? { error: __fsbMessage } : { success: false, error: __fsbMessage };
  } finally {
    __fsbGuard.remove();
  }
  if (__fsbGuard.blocked.length > 0) __fsbOutcome.blocked = __fsbGuard.blocked;
  return __fsbOutcome;
}

/**
 * Error text for execute_js activations the guard dropped.
 * @param {Array<Object>} blocked - fsbRunGuardedPageScript().blocked
 * @returns {string}
 */
function describeBlockedPageActivations(blocked) {
  const first = blocked[0];
  const label = first.tag.toLowerCase() + (first.id ? '#' + first.id : '') + (first.text ? ' "' + first.text + '"' : '');
  return 'execute_js did not ' + first.action + ' ' + label + ': the page has it disabled. ' +
    'The page is blocking this action, so do not report it as done. ' +
    'Satisfy the page\'s precondition first (for example fill the required fields and wait for the control to enable) or call fail_task.';
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

/**
 * Dispatch a content-route tool via chrome.tabs.sendMessage.
 *
 * @param {Object} tool - Tool definition from registry
 * @param {Object} params - Tool parameters
 * @param {number} tabId - Chrome tab ID
 * @returns {Promise<Object>} Structured result
 */
async function executeContentTool(tool, params, tabId) {
  // Special case: get_dom_snapshot has no _contentVerb, uses dedicated message type
  if (tool.name === 'get_dom_snapshot') {
    try {
      const response = await chrome.tabs.sendMessage(tabId, {
        action: 'mcp:get-dom',
        params: params
      });
      return makeResult({
        success: true,
        hadEffect: false,
        result: response
      });
    } catch (err) {
      return makeResult({
        success: false,
        error: `get_dom_snapshot failed: ${err.message || err}`
      });
    }
  }

  // Standard content tools: dispatch via executeAction with the _contentVerb
  try {
    const response = autopilotSelectionResult(tabId, await chrome.tabs.sendMessage(tabId, {
      action: 'executeAction',
      tool: tool._contentVerb,
      params: params
    }));

    // Normalize content script response into structured result.
    // Read-only tools (read_page, get_text, get_attribute, read_sheet) must
    // report hadEffect=false even on success -- otherwise the autopilot reads
    // them as a confirmed effect and clears its repeat counter (see count in
    // ai/agent-loop-next.js), and MCP clients see an effect that never happened.
    const success = response && response.success !== false;
    const hadEffect = success && tool._readOnly !== true;
    return makeResult({
      success: success,
      hadEffect: hadEffect,
      error: response?.error || null,
      navigationTriggered: Boolean(response?.navigationTriggered),
      result: response
    });
  } catch (err) {
    const errMsg = err.message || String(err);

    // BF cache detection: content script unreachable because page moved to BF cache
    if (errMsg.includes('Receiving end does not exist') || errMsg.includes('Could not establish connection')) {
      // Check if URL changed (navigation success) -- the action may have triggered navigation
      try {
        const tab = await chrome.tabs.get(tabId);
        // We cannot compare previous URL here (caller has that context),
        // but we flag the navigation possibility for the caller
        return makeResult({
          success: true,
          hadEffect: true,
          navigationTriggered: true,
          result: { bfCacheDetected: true, currentUrl: tab?.url }
        });
      } catch (_tabErr) {
        // Tab no longer exists
        return makeResult({
          success: false,
          error: 'Tab was closed or became inaccessible',
          navigationTriggered: true
        });
      }
    }

    return makeResult({
      success: false,
      error: `Content tool ${tool.name} failed: ${errMsg}`
    });
  }
}

/**
 * Dispatch a CDP-route tool via the injected cdpHandler callback.
 *
 * The executor does NOT reimplement CDP logic -- it delegates to
 * background.js executeCDPToolDirect via options.cdpHandler.
 *
 * @param {Object} tool - Tool definition from registry
 * @param {Object} params - Tool parameters
 * @param {number} tabId - Chrome tab ID
 * @param {Function} cdpHandler - Callback: (cdpVerb, params, tabId) => Promise<result>
 * @returns {Promise<Object>} Structured result
 */
async function executeCdpTool(tool, params, tabId, cdpHandler) {
  if (typeof cdpHandler !== 'function') {
    return makeResult({
      success: false,
      error: `CDP tool ${tool.name} requires options.cdpHandler callback`
    });
  }

  try {
    // scroll_at asks where the wheel tick left the view, so the caller can
    // tell a tick that moved something from one that did not.
    const cdpParams = tool._cdpVerb === 'cdpScrollAt'
      ? Object.assign({}, params, { reportPosition: true })
      : params;
    const response = await cdpHandler(tool._cdpVerb, cdpParams, tabId);
    const success = response && response.success !== false;
    // Mirror executeContentTool: read-only CDP tools must not claim hadEffect.
    const hadEffect = success && tool._readOnly !== true;
    return makeResult({
      success: success,
      hadEffect: hadEffect,
      error: response?.error || null,
      result: response
    });
  } catch (err) {
    return makeResult({
      success: false,
      error: `CDP tool ${tool.name} failed: ${err.message || err}`
    });
  }
}

/**
 * Dispatch a background-route tool using chrome.tabs APIs or dataHandler.
 *
 * Navigation tools (navigate, go_back, go_forward, refresh, open_tab, switch_tab, list_tabs)
 * use chrome.tabs APIs directly since they are simple one-liners.
 *
 * @param {Object} tool - Tool definition from registry
 * @param {Object} params - Tool parameters
 * @param {number} tabId - Chrome tab ID
 * @param {Function|undefined} dataHandler - Optional callback for data tools
 * @returns {Promise<Object>} Structured result
 */
async function executeBackgroundTool(tool, params, tabId, dataHandler) {
  try {
    switch (tool.name) {
      case 'navigate': {
        const url = params?.url;
        if (!url) {
          return makeResult({ success: false, error: 'navigate requires url parameter' });
        }
        let fromUrl = null;
        try {
          const tab = await chrome.tabs.get(tabId);
          fromUrl = tab?.url;
        } catch (_) { /* tab may not be accessible */ }
        // Phase 243 plan 02 (BG-04): stamp BEFORE chrome.tabs.update so the
        // webNavigation.onCommitted listener suppresses its
        // agent-tab-user-navigation emission within the 500ms window.
        try {
          if (typeof globalThis !== 'undefined'
              && globalThis.fsbAgentRegistryInstance
              && typeof globalThis.fsbAgentRegistryInstance.stampAgentNavigation === 'function') {
            globalThis.fsbAgentRegistryInstance.stampAgentNavigation(tabId);
          }
        } catch (_e) { /* best-effort */ }
        await chrome.tabs.update(tabId, { url });
        // Brief wait for navigation to initiate
        await new Promise(r => setTimeout(r, 500));
        return makeResult({
          success: true,
          hadEffect: true,
          navigationTriggered: true,
          result: { navigatingTo: url, fromUrl }
        });
      }

      case 'go_back': {
        // Phase 243 plan 02 (BG-04): stamp BEFORE chrome.tabs.goBack so the
        // webNavigation.onCommitted listener suppresses its
        // agent-tab-user-navigation emission within the 500ms window.
        try {
          if (typeof globalThis !== 'undefined'
              && globalThis.fsbAgentRegistryInstance
              && typeof globalThis.fsbAgentRegistryInstance.stampAgentNavigation === 'function') {
            globalThis.fsbAgentRegistryInstance.stampAgentNavigation(tabId);
          }
        } catch (_e) { /* best-effort */ }
        await chrome.tabs.goBack(tabId);
        return makeResult({
          success: true,
          hadEffect: true,
          navigationTriggered: true,
          result: { direction: 'back' }
        });
      }

      case 'go_forward': {
        // Phase 243 plan 02 (BG-04): stamp BEFORE chrome.tabs.goForward.
        try {
          if (typeof globalThis !== 'undefined'
              && globalThis.fsbAgentRegistryInstance
              && typeof globalThis.fsbAgentRegistryInstance.stampAgentNavigation === 'function') {
            globalThis.fsbAgentRegistryInstance.stampAgentNavigation(tabId);
          }
        } catch (_e) { /* best-effort */ }
        await chrome.tabs.goForward(tabId);
        return makeResult({
          success: true,
          hadEffect: true,
          navigationTriggered: true,
          result: { direction: 'forward' }
        });
      }

      case 'refresh': {
        // Phase 243 plan 02 (BG-04): stamp BEFORE chrome.tabs.reload.
        try {
          if (typeof globalThis !== 'undefined'
              && globalThis.fsbAgentRegistryInstance
              && typeof globalThis.fsbAgentRegistryInstance.stampAgentNavigation === 'function') {
            globalThis.fsbAgentRegistryInstance.stampAgentNavigation(tabId);
          }
        } catch (_e) { /* best-effort */ }
        await chrome.tabs.reload(tabId);
        return makeResult({
          success: true,
          hadEffect: true,
          navigationTriggered: true,
          result: { action: 'refresh' }
        });
      }

      case 'open_tab': {
        const url = params?.url || 'about:blank';
        const active = params?.active === true;
        const newTab = await chrome.tabs.create({ url, active });
        return makeResult({
          success: true,
          hadEffect: true,
          result: { tabId: newTab.id, url, active }
        });
      }

      case 'switch_tab': {
        const targetTabId = params?.tabId;
        if (!targetTabId) {
          return makeResult({ success: false, error: 'switch_tab requires tabId parameter' });
        }
        // Phase 243 BG-02: gate the foreground transition behind the per-tool
        // _forceForeground flag from tool-definitions.js. switch_tab is the
        // only tool with the flag set to true (D-01); every other tool runs
        // background-only. The autopilot dispatch path mirrors the MCP route
        // gate in mcp-tool-dispatcher.js handleSwitchTabRoute.
        const switchTabDef = (typeof _te_getToolByName === 'function')
          ? _te_getToolByName('switch_tab')
          : null;
        const forceForeground = !!(switchTabDef && switchTabDef._forceForeground === true && params?.active === true);
        if (forceForeground) {
          await chrome.tabs.update(targetTabId, { active: true });
          // Focus the window containing the tab
          try {
            const tabWindow = await chrome.tabs.get(targetTabId);
            if (tabWindow.windowId) {
              await chrome.windows.update(tabWindow.windowId, { focused: true });
            }
          } catch (_) { /* window focus is best-effort */ }
        } else {
          // Background-safe path: still resolve the target tab to confirm it
          // exists, but do not steal focus.
          try { await chrome.tabs.get(targetTabId); } catch (_) { /* best-effort */ }
        }
        return makeResult({
          success: true,
          hadEffect: true,
          result: { tabId: targetTabId }
        });
      }

      case 'list_tabs': {
        const allTabs = await chrome.tabs.query({});
        const tabList = allTabs.map(t => ({
          id: t.id,
          title: t.title,
          url: t.url,
          active: t.active,
          windowId: t.windowId
        }));
        return makeResult({
          success: true,
          hadEffect: false,
          result: { tabs: tabList }
        });
      }

      case 'execute_js': {
        // Escape-hatch: run arbitrary JS in the page context via chrome.scripting.
        // Used when standard tools (click, type_text) fail due to overlays,
        // zero-dimension elements, or other DOM quirks on sites like Google Flights.
        const code = params?.code;
        if (!code) {
          return makeResult({ success: false, error: 'execute_js requires code parameter' });
        }
        // An array or a plain object comes back as JSON, as MCP's execute_js
        // returns it, so each value in it stands in its own quotes and the
        // worker's scrub of filled values (vault/secret-registry.js) can
        // tell a short one from the digits of a price.
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          func: fsbRunGuardedPageScript,
          args: [code, 'eval']
        });
        const execResult = results?.[0]?.result;
        if (execResult && Array.isArray(execResult.blocked) && execResult.blocked.length > 0) {
          return Object.assign(
            makeResult({ success: false, error: describeBlockedPageActivations(execResult.blocked), result: execResult }),
            { code: 'TARGET_DISABLED', blocked: true }
          );
        }
        if (execResult && execResult.success) {
          return makeResult({ success: true, hadEffect: true, result: execResult });
        }
        return makeResult({ success: false, error: execResult?.error || 'JS execution returned no result' });
      }

      case 'upload_file': {
        // Phase 34: set a real file from disk on an <input type=file> via CDP
        // DOM.setFileInputFiles. Same shared background helper the MCP front
        // door uses, so the path denylist + audit cover this autopilot path too.
        const selector = params?.selector;
        const filePath = params?.file_path;
        if (!selector || !filePath) {
          return makeResult({ success: false, error: 'upload_file requires selector and file_path' });
        }
        const uploadFn = (typeof globalThis !== 'undefined' && typeof globalThis.executeUploadFile === 'function')
          ? globalThis.executeUploadFile
          : null;
        if (!uploadFn) {
          return makeResult({ success: false, error: 'upload_file handler unavailable' });
        }
        const r = await uploadFn(tabId, selector, filePath);
        if (r && r.success) {
          return makeResult({ success: true, hadEffect: true, result: r });
        }
        return makeResult({ success: false, error: (r && r.error) || 'upload_file failed' });
      }

      case 'trigger':
      case 'stop_trigger':
      case 'get_trigger_status':
      case 'list_triggers': {
        const dispatch = (typeof globalThis !== 'undefined') ? globalThis.fsbTriggerDispatchToolRequest : null;
        if (typeof dispatch !== 'function') {
          return makeResult({
            success: false,
            error: 'fsbTriggerDispatchToolRequest unavailable'
          });
        }

        const finalParams = buildAutopilotTriggerParams(params, tabId);
        const response = await dispatch(tool.name, finalParams, { tabId, source: 'autopilot' });
        const success = response && response.success !== false;
        return makeResult({
          success,
          hadEffect: autopilotTriggerHadEffect(tool.name, response),
          error: success ? null : (response?.error || response?.errorCode || null),
          result: response
        });
      }

      case 'fill_credential': {
        // A login from the FSB vault (vault/vault-fill.js). The login is
        // chosen from the tab's real URL (any `domain` the model passes is
        // ignored) and an optional credential_id. Username, password, and
        // one-time code go background -> content only and never appear in
        // tool_use params or this result. Nothing is asked on the page: a
        // locked vault answers vault_locked. The autopilot model is not
        // offered this tool (it is in neither TOOL_REGISTRY nor
        // AUTOPILOT_VAULT_TOOLS): autopilot signs in through the login
        // hook in background.js (fsbAutopilotSignIn), which the agent loop
        // runs before each model turn.
        const vaultFill = (typeof globalThis !== 'undefined' && globalThis.fsbVaultFill) || null;
        if (!vaultFill) {
          return makeResult({ success: false, error: 'The FSB vault is not available' });
        }
        const itemId = typeof params?.credential_id === 'string' ? params.credential_id
          : (typeof params?.credentialId === 'string' ? params.credentialId : undefined);
        // Same contract as the MCP tool: several matching logins (personal and
        // work, say) fail with candidates instead of typing the newest one.
        const fill = await vaultFill.fillLoginInTab(
          tabId,
          { itemId, requireUnique: true },
          sendVaultFillMessage
        );
        return makeResult({
          success: fill.success === true,
          hadEffect: fill.success === true,
          error: fill.success ? null : (fill.error || 'Fill failed'),
          result: {
            site: fill.site || null,
            credentialId: fill.credentialId || null,
            filled: fill.filled || [],
            fieldsFound: fill.fieldsFound || {},
            errorCode: fill.success ? undefined : fill.errorCode,
            // id, title, username only: pass one id back as credential_id.
            candidates: !fill.success && Array.isArray(fill.candidates) ? fill.candidates : undefined
          }
        });
      }

      default: {
        // Data tools or other background tools -- delegate to dataHandler callback
        if (typeof dataHandler === 'function') {
          const response = await dataHandler(tool.name, params, tabId);
          const success = response && response.success !== false;
          const explicitHadEffect = typeof response?.hadEffect === 'boolean'
            ? response.hadEffect
            : null;
          return makeResult({
            success: success,
            hadEffect: success && (explicitHadEffect !== null ? explicitHadEffect : true),
            error: response?.error || null,
            result: response
          });
        }
        return makeResult({
          success: false,
          error: `Background tool ${tool.name} has no handler (no dataHandler callback provided)`
        });
      }
    }
  } catch (err) {
    return makeResult({
      success: false,
      error: `Background tool ${tool.name} failed: ${err.message || err}`
    });
  }
}

// ---------------------------------------------------------------------------
// Parameter transforms (tool-definitions param names -> content script names)
// ---------------------------------------------------------------------------

/**
 * Transforms for tools where tool-definitions.js parameter names differ from
 * the content script handler's expected parameter names.
 *
 * fill_sheet: tool-definitions uses {csvData}, content/actions.js expects {data}
 */
const AUTOPILOT_PARAM_TRANSFORMS = {
  fill_sheet: (p) => ({
    startCell: p.startCell,
    data: p.csvData,
    sheetName: p.sheetName,
  }),
};

// ---------------------------------------------------------------------------
// Capability autopilot front door (CAT-04 / INV-02 / D-11)
// ---------------------------------------------------------------------------

// The two capability tools are OUT-of-registry (INV-01), so _te_getToolByName()
// returns null for them and executeTool() would die at "Unknown tool" BEFORE the
// _route switch is ever consulted. The capability branch therefore CANNOT be an
// executeBackgroundTool switch case (the trigger branch lives there only because
// the trigger tools ARE in TOOL_REGISTRY). It MUST be a guard at the TOP of
// executeTool, before _te_getToolByName -- the Pitfall-1 correction.
const CAPABILITY_TOOL_NAMES = new Set(['invoke_capability', 'search_capabilities']);

/**
 * Autopilot front door for the capability tools (CAT-04 / INV-02).
 *
 * Mirrors the `trigger` branch SHAPE (strip ownership via buildAutopilotTriggerParams,
 * source:'autopilot', call the SW-global, wrap in makeResult) but at a DIFFERENT hook
 * point and against a DIFFERENT global: it calls the SAME globalThis.FsbCapabilityRouter
 * the MCP dispatcher calls -- one engine, two thin front doors. No parallel autopilot
 * stack. The router routes every credentialed call through executeBoundSpec, which
 * re-asserts the active-tab origin-pin, so this branch is not a pin bypass.
 *
 * @param {string} name - 'invoke_capability' | 'search_capabilities'
 * @param {Object} params - Tool params (slug/params for invoke; query for search)
 * @param {number} tabId - Chrome tab ID the autopilot is acting against
 * @param {Object} [options={}] - Presentation options from the owning agent session
 * @returns {Promise<Object>} makeResult-shaped { success, hadEffect, error, navigationTriggered, result }
 */
async function executeCapabilityToolForAutopilot(name, params, tabId, options = {}) {
  let capabilityIcon = null;
  if (name === 'invoke_capability' && options.animateActionIcon !== false) {
    try {
      const candidate = (typeof globalThis !== 'undefined') ? globalThis.fsbActionIcon : null;
      if (candidate
          && typeof candidate.beginCapability === 'function'
          && typeof candidate.endCapability === 'function') {
        candidate.beginCapability(tabId);
        capabilityIcon = candidate;
      }
    } catch (_e) { /* icon is presentation-only */ }
  }
  try {
    const router = (typeof globalThis !== 'undefined') ? globalThis.FsbCapabilityRouter : null;
    if (!router || typeof router.invoke !== 'function') {
      return makeResult({ success: false, error: 'FsbCapabilityRouter unavailable' });
    }

    // Strip agent_id/ownership_token, normalize the tab alias, inject tab_id -- the
    // same ownership-strip the trigger branch uses.
    const finalParams = buildAutopilotTriggerParams(params, tabId);

    // Resolve the active-tab origin as the catalog bias input. executeBoundSpec re-pins
    // the active tab regardless, so a null origin here is non-fatal (the pin still holds).
    let origin = null;
    let url = '';
    try {
      const tab = await chrome.tabs.get(tabId);
      origin = (tab && tab.url) ? new URL(tab.url).origin : null;
      url = (tab && typeof tab.url === 'string') ? tab.url : '';
    } catch (_) {
      origin = null;
      url = '';
    }

    let response;
    if (name === 'invoke_capability') {
      // A capability that writes acts as the user on the tab; only one that
      // reads may run while FSB's vault sheet asks there, as over MCP.
      const sheetEntry = (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
        && typeof FsbCapabilityCatalog.resolve === 'function')
        ? FsbCapabilityCatalog.resolve(finalParams.slug, origin)
        : null;
      const sheetRefusal = autopilotSheetRefusal(tabId, name,
        !!(sheetEntry && sheetEntry.descriptor && sheetEntry.descriptor.sideEffectClass === 'read'));
      if (sheetRefusal) return sheetRefusal;

      // Capability-call overlay treatment: same pre/post sendSessionStatus
      // instrumentation as the MCP front door (extension/ws/mcp-tool-dispatcher.js
      // handleCapabilitiesInvokeMessageRoute) -- one engine, two thin front
      // doors, both get overlay coverage. capability-router.js stays untouched.
      if (tabId !== null && typeof tabId === 'number') {
        try {
          const previewEntry = (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
            && typeof FsbCapabilityCatalog.resolve === 'function')
            ? FsbCapabilityCatalog.resolve(finalParams.slug, origin)
            : null;
          const previewService = (previewEntry && previewEntry.descriptor && previewEntry.descriptor.service) || origin || '';
          const previewReady = !!(previewEntry && (previewEntry.tier === 'T1a' || previewEntry.tier === 'T1b' || previewEntry.tier === 'T0'));
          const previewStoppable = (typeof getActiveSessionsMap === 'function')
            ? Array.from(getActiveSessionsMap().values()).some((s) => s && s.tabId === tabId && s.status === 'running')
            : false;
          if (typeof sendSessionStatus === 'function') {
            sendSessionStatus(tabId, {
              phase: 'calling',
              guarded: false,
              capability: {
                chipText: previewService + ' · ' + String(finalParams.slug || ''),
                guarded: false,
                readinessLabel: previewReady ? 'T1 ready' : 'Guarded',
                readinessClass: previewReady ? 'ready' : 'guarded',
                noteText: null
              },
              stoppable: previewStoppable
            });
          }
        } catch (_previewErr) {
          // Non-blocking: overlay preview is best-effort, never gates the real invoke.
        }
      }

      // Route a slug through the shared engine -- may mutate.
      response = await router.invoke(finalParams.slug, finalParams.params || {}, {
        origin,
        tabId,
        url,
        source: 'autopilot'
      });

      if (tabId !== null && typeof tabId === 'number' && response && response.success === false && response.code) {
        try {
          const guardedNoteText = (typeof FSBOverlayStateUtils !== 'undefined' && FSBOverlayStateUtils.mapCapabilityErrorToNote)
            ? FSBOverlayStateUtils.mapCapabilityErrorToNote(response.code)
            : null;
          if (guardedNoteText && typeof sendSessionStatus === 'function') {
            sendSessionStatus(tabId, {
              phase: 'calling',
              guarded: true,
              capability: {
                chipText: (origin || '') + ' · ' + String(finalParams.slug || ''),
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
    } else {
      // search_capabilities never mutates: it queries the MiniSearch index directly.
      const searchMod = (typeof FsbCapabilitySearch !== 'undefined') ? FsbCapabilitySearch : null;
      const results = (searchMod && typeof searchMod.search === 'function')
        ? searchMod.search(finalParams.query || '', origin, 5)
        : [];
      response = { success: true, results };
    }

    const success = response && response.success !== false;
    return makeResult({
      success,
      hadEffect: success && name === 'invoke_capability',   // invoke may change state; search never does
      error: success ? null : (response?.error || response?.errorCode || null),
      result: response
    });
  } finally {
    try {
      if (capabilityIcon) capabilityIcon.endCapability(tabId);
    } catch (_e) { /* icon is presentation-only */ }
  }
}

// ---------------------------------------------------------------------------
// Autopilot vault tools (list_payment_methods, fill_payment_method)
// ---------------------------------------------------------------------------

// Like the capability tools, these are out of TOOL_REGISTRY, so executeTool()
// routes them here before _te_getToolByName. They run against the FSB vault
// (vault/vault-fill.js, self.fsbVaultFill): the model sends a card id at
// most, and gets card metadata back, never a card number or security code.

/** The autopilot vault tool named name, or null. */
function autopilotVaultTool(name) {
  return _te_autopilotVaultTools.find((tool) => tool && tool.name === name) || null;
}

// Every vault refusal tells the model this, as the MCP server's do.
const VAULT_NEVER_IN_CHAT = 'Never ask for a password, PIN, one-time code or card number in chat, and never type one with type_text.';

// What the model should do next, for the refusals where that is not plain
// from the text itself.
const VAULT_NEXT_STEP = {
  payments_disabled: 'Do not retry. Tell the user they can turn on Enable Saved Payment Methods on FSB\'s Vault page, or enter the card themselves.'
};

function vaultToolFailure(fill, fallback) {
  const extra = { errorCode: (fill && typeof fill.errorCode === 'string' && fill.errorCode) || 'vault_unavailable' };
  if (fill && typeof fill.reason === 'string') extra.reason = fill.reason;
  if (fill && fill.declined === true) extra.declined = true;
  // The vault layer's texts have no closing stop; each part gets one.
  const sentence = (text) => (/[.!?]$/.test(text) ? text : text + '.');
  const parts = [sentence(String((fill && typeof fill.error === 'string' && fill.error) || fallback).trim())];
  if (Object.prototype.hasOwnProperty.call(VAULT_NEXT_STEP, extra.errorCode)) parts.push(VAULT_NEXT_STEP[extra.errorCode]);
  parts.push(VAULT_NEVER_IN_CHAT);
  return makeResult({
    success: false,
    hadEffect: false,
    error: parts.join(' '),
    result: extra
  });
}

/**
 * The one side-panel chat row for a card tool's outcome, metadata only, or
 * null. A declined prompt has none here: the side panel adds its own row
 * when the user declines there. listing: the outcome of
 * list_payment_methods, whose only prompt asks for the vault PIN, so a PIN
 * nobody typed leaves the vault locked rather than a card fill timed out.
 */
function vaultCardRow(fill, listing) {
  if (!fill) return null;
  if (fill.success === true) {
    return { outcome: 'card_filled', domain: fill.merchantDomain || '', title: fill.title || '', brand: fill.cardBrand || '', last4: fill.last4 || '' };
  }
  if (fill.errorCode === 'payments_disabled') return { outcome: 'payments_off' };
  if (fill.reason === 'timeout') return listing === true ? { outcome: 'vault_locked' } : { outcome: 'card_timeout' };
  if (fill.errorCode === 'card_requires_https') return { outcome: 'not_https', domain: fill.merchantDomain || '' };
  if (fill.errorCode === 'merchant_changed') return { outcome: 'page_changed' };
  if (fill.errorCode === 'vault_locked') return { outcome: 'vault_locked' };
  return null;
}

/**
 * Sends a vault fill's message to the tab's main-frame content script.
 * FSB injects its content script on demand, so a page autopilot has not
 * read since it loaded has none yet, and a bare chrome.tabs.sendMessage
 * fails there with "Receiving end does not exist". background.js
 * sendMessageWithRetry (the same worker scope) injects it first, as MCP's
 * fills do through mcp-bridge-client.js _sendToContentScript.
 */
function sendVaultFillMessage(targetTabId, message) {
  if (typeof sendMessageWithRetry === 'function') return sendMessageWithRetry(targetTabId, message);
  const injected = typeof ensureContentScriptInjected === 'function'
    ? Promise.resolve(ensureContentScriptInjected(targetTabId)).catch(() => false)
    : Promise.resolve(true);
  return injected.then(() => chrome.tabs.sendMessage(targetTabId, message, { frameId: 0 }));
}

// Rows name the run they belong to, so only its conversation shows them.
function postVaultRow(sessionId, row) {
  if (!row) return;
  try {
    const sent = chrome.runtime.sendMessage({ action: 'vaultResultRow', sessionId: sessionId || null, row });
    if (sent && typeof sent.catch === 'function') sent.catch(() => {});
  } catch (_error) {
    // No side panel is listening.
  }
}

/**
 * Runs an autopilot vault tool.
 *
 * list_payment_methods lists the saved cards as metadata. fill_payment_method
 * fills one into the tab's checkout: https pages only, while Enable Saved
 * Payment Methods is on, and only after the user approved it in the side
 * panel, which also asks for the vault PIN when the vault is locked. Once
 * options.stillRunning() answers false (the run stopped), nothing more is
 * read or filled.
 *
 * @param {Object} tool - Definition from AUTOPILOT_VAULT_TOOLS
 * @param {Object} params - Tool parameters
 * @param {number} tabId - Chrome tab ID the autopilot is acting against
 * @param {Object} [options={}] - sessionId and stillRunning from the agent loop
 * @returns {Promise<Object>} makeResult-shaped result
 */
async function executeVaultToolForAutopilot(tool, params, tabId, options = {}) {
  const vaultFill = (typeof globalThis !== 'undefined' && globalThis.fsbVaultFill) || null;
  if (!vaultFill) {
    return vaultToolFailure({ errorCode: 'vault_unavailable' }, 'The FSB vault is not available.');
  }
  const sessionId = typeof options.sessionId === 'string' ? options.sessionId : '';
  const hooks = typeof options.stillRunning === 'function' ? { stillWanted: options.stillRunning } : null;
  try {
    if (tool.name === 'list_payment_methods') {
      const listed = await vaultFill.listCards({ tabId, unlockInSidePanel: true, sessionId }, hooks);
      if (!listed || listed.success !== true) {
        postVaultRow(sessionId, vaultCardRow(listed, true));
        return vaultToolFailure(listed, 'The FSB vault could not list its cards.');
      }
      return makeResult({
        success: true,
        hadEffect: false,
        result: { paymentMethods: Array.isArray(listed.paymentMethods) ? listed.paymentMethods : [] }
      });
    }

    // fill_payment_method
    const given = params || {};
    const rawId = typeof given.paymentMethodId === 'string' ? given.paymentMethodId
      : (typeof given.payment_method_id === 'string' ? given.payment_method_id : '');
    const paymentMethodId = rawId.trim();
    if (!paymentMethodId || paymentMethodId.length > 140) {
      return vaultToolFailure({ errorCode: 'invalid_request' },
        'fill_payment_method needs paymentMethodId, a card id from list_payment_methods.');
    }
    const fill = await vaultFill.fillCardInTab(
      tabId,
      paymentMethodId,
      sendVaultFillMessage,
      { unlockInSidePanel: true, sessionId },
      hooks
    );
    postVaultRow(sessionId, vaultCardRow(fill));
    if (!fill || fill.success !== true) {
      return vaultToolFailure(fill, 'The card was not filled.');
    }
    return makeResult({
      success: true,
      hadEffect: true,
      result: {
        paymentMethodId,
        title: fill.title || '',
        cardBrand: fill.cardBrand || '',
        last4: fill.last4 || '',
        merchantDomain: fill.merchantDomain || null,
        filled: Array.isArray(fill.filled) ? fill.filled : [],
        totalFieldsDetected: fill.totalFieldsDetected || 0
      }
    });
  } catch (_error) {
    // The message of an error from the vault layer is never passed on.
    return vaultToolFailure({ errorCode: 'vault_unavailable' }, 'The FSB vault did not answer.');
  }
}

// ---------------------------------------------------------------------------
// FSB's vault sheet
// ---------------------------------------------------------------------------

/**
 * While FSB's vault sheet asks the user on tabId (a PIN, a login, a card
 * to approve), autopilot may not click, type or take a screenshot there,
 * just as MCP may not: otherwise a run could answer the sheet for the user,
 * or see it. A refusal (errorCode vault_sheet_open) from
 * vault/vault-fill.js sheetGuard, or null.
 *
 * Named apart from ws/mcp-tool-dispatcher.js vaultSheetRefusal on purpose:
 * both files load as classic scripts into the one worker scope, where a
 * later top-level function of the same name silently replaces the earlier
 * one, and the two return different shapes (this one nests errorCode in
 * result, as autopilot's results do; MCP reads it at the top level).
 *
 * @param {number} tabId
 * @param {string} name - Tool name
 * @param {boolean} readOnly - Whether the tool only reads the page
 * @returns {Object|null} makeResult-shaped refusal, or null
 */
function autopilotSheetRefusal(tabId, name, readOnly) {
  const vaultFill = (typeof globalThis !== 'undefined') ? globalThis.fsbVaultFill : null;
  if (!vaultFill || typeof vaultFill.sheetGuard !== 'function' || typeof tabId !== 'number') return null;
  const refusal = vaultFill.sheetGuard(tabId, name, readOnly === true);
  if (!refusal) return null;
  return makeResult({
    success: false,
    hadEffect: false,
    error: refusal.error || 'FSB is asking the user something on this tab; wait until they answer',
    result: { errorCode: refusal.errorCode || 'vault_sheet_open' }
  });
}

/**
 * A result as it leaves the executor: every secret value FSB filled into a
 * tab left out (vault/secret-registry.js), short ones as counted on tabId,
 * so whatever runs autopilot's tools (the agent loop, or anything else in
 * the worker) never holds one.
 *
 * @param {number} tabId
 * @param {Object} result - makeResult-shaped result
 * @returns {Object}
 */
function autopilotScrubbedResult(tabId, result) {
  const registry = (typeof globalThis !== 'undefined') ? globalThis.fsbSecretRegistry : null;
  return registry && typeof registry.scrub === 'function'
    ? registry.scrub(typeof tabId === 'number' ? tabId : null, result)
    : result;
}

/**
 * A content tool's response as it comes from the page: select_text_range's
 * carries the whole text of the element it selected in, which is taken out
 * here, the selection reading as hidden where that text shows a value FSB
 * filled (vault/secret-registry.js scrubSelection), as MCP's does in
 * background.js sendMessageWithRetry.
 *
 * @param {number} tabId
 * @param {Object} response - the content script's response
 * @returns {Object}
 */
function autopilotSelectionResult(tabId, response) {
  const registry = (typeof globalThis !== 'undefined') ? globalThis.fsbSecretRegistry : null;
  return registry && typeof registry.scrubSelection === 'function'
    ? registry.scrubSelection(typeof tabId === 'number' ? tabId : null, response)
    : response;
}

/**
 * set_attribute may not change the type, style or value attribute of a
 * field holding a value FSB filled from the vault, whatever node holds it
 * now, just as MCP's may not: the refusal (vault_field_protected) from
 * vault/secret-registry.js attributeWriteRefusal, makeResult-shaped, or
 * null.
 *
 * @param {number} tabId
 * @param {Object} params - set_attribute's parameters
 * @returns {Promise<Object|null>}
 */
async function autopilotProtectedFieldRefusal(tabId, params) {
  if (typeof tabId !== 'number') return null;
  const registry = (typeof globalThis !== 'undefined') ? globalThis.fsbSecretRegistry : null;
  if (!registry || typeof registry.attributeWriteRefusal !== 'function') return null;
  const refusal = await registry.attributeWriteRefusal(tabId, params && params.selector, params && params.attribute);
  if (!refusal) return null;
  return makeResult({
    success: false,
    hadEffect: false,
    error: refusal.error,
    result: { errorCode: refusal.errorCode }
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Execute a shared browser tool by name.
 *
 * Routes to the correct handler based on _route metadata from tool-definitions.js:
 *   - 'content' -> chrome.tabs.sendMessage (content script)
 *   - 'cdp' -> options.cdpHandler callback (executeCDPToolDirect)
 *   - 'background' -> chrome.tabs APIs or options.dataHandler callback
 *
 * @param {string} name - Tool name (snake_case, e.g. 'click', 'navigate', 'click_at')
 * @param {Object} params - Tool-specific parameters
 * @param {number} tabId - Chrome tab ID to execute against
 * @param {Object} [options={}] - Optional callbacks
 * @param {boolean} [options.animateActionIcon=true] - Whether capability invokes may animate the toolbar icon
 * @param {Function} [options.cdpHandler] - (cdpVerb, params, tabId) => Promise<result>
 * @param {Function} [options.dataHandler] - (toolName, params, tabId) => Promise<result>
 * @param {string} [options.sessionId] - The agent session, named in side-panel vault rows and prompts
 * @param {Function} [options.stillRunning] - () => boolean; false once the session stopped
 * @returns {Promise<Object>} Structured result: {success, hadEffect, error, navigationTriggered, result}
 */
async function executeTool(name, params, tabId, options = {}) {
  // Capability front door (CAT-04): the two capability tools are out-of-registry,
  // so this guard MUST run BEFORE _te_getToolByName (else they die at "Unknown tool").
  if (CAPABILITY_TOOL_NAMES.has(name)) {
    return autopilotScrubbedResult(tabId, await executeCapabilityToolForAutopilot(name, params, tabId, options));
  }
  // Autopilot vault tools: out of the registry too, so routed before it.
  const vaultTool = autopilotVaultTool(name);
  if (vaultTool) {
    const sheetRefusal = autopilotSheetRefusal(tabId, name, vaultTool._readOnly === true);
    if (sheetRefusal) return sheetRefusal;
    return executeVaultToolForAutopilot(vaultTool, params, tabId, options);
  }

  const tool = _te_getToolByName(name);

  if (!tool) {
    return makeResult({
      success: false,
      error: `Unknown tool: ${name}`
    });
  }

  const sheetRefusal = autopilotSheetRefusal(tabId, tool.name, tool._readOnly === true);
  if (sheetRefusal) return sheetRefusal;
  // Only set_attribute waits for this check; every other tool goes on in
  // the same turn, as before.
  if (tool.name === 'set_attribute') {
    const fieldRefusal = await autopilotProtectedFieldRefusal(tabId, params);
    if (fieldRefusal) return fieldRefusal;
  }

  // Apply parameter transforms (e.g., fill_sheet csvData -> data)
  const transform = AUTOPILOT_PARAM_TRANSFORMS[name];
  const finalParams = transform ? transform(params) : params;

  switch (tool._route) {
    case 'content':
      return autopilotScrubbedResult(tabId, await executeContentTool(tool, finalParams, tabId));

    case 'cdp':
      return autopilotScrubbedResult(tabId, await executeCdpTool(tool, finalParams, tabId, options.cdpHandler));

    case 'background':
      return autopilotScrubbedResult(tabId, await executeBackgroundTool(tool, finalParams, tabId, options.dataHandler));

    default:
      return makeResult({
        success: false,
        error: `Tool ${name} has unsupported route: ${tool._route}`
      });
  }
}

/**
 * Check whether a tool is read-only (bypasses mutation queue).
 *
 * Read-only tools: get_dom_snapshot, read_page, get_text, get_attribute, list_tabs, read_sheet
 *
 * @param {string} name - Tool name (snake_case)
 * @returns {boolean} True if tool is read-only, false otherwise
 */
function isReadOnly(name) {
  const tool = _te_getToolByName(name) || autopilotVaultTool(name);
  return tool ? tool._readOnly === true : false;
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

// CommonJS for Chrome extension context and Node.js require()
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { executeTool, isReadOnly, executeCapabilityToolForAutopilot, executeVaultToolForAutopilot, fsbRunGuardedPageScript, describeBlockedPageActivations };
}
