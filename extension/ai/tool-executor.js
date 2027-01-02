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
// Autopilot's login and card tools, defined outside TOOL_REGISTRY (see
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
 * @param {Function} [__fsbCompiled] - The code already compiled, in place of
 *   __fsbCode: background/cdp-tools.js evaluateExecuteJsWithDebugger writes it into the
 *   expression it evaluates, on a page whose policy refuses to compile a string
 * @returns {Object} The caller's usual result shape, plus `blocked` when an
 *   activation was dropped, or `blockedByPolicy` when the page's policy refused
 *   to compile the code ('function' mode only) and none of it ran
 */
function fsbRunGuardedPageScript(__fsbCode, __fsbMode, __fsbCompiled) {
  function __fsbDescribe(error) {
    var message = String((error && error.message) || error) || 'The script threw an error without a message.';
    if (/Trusted ?Type/i.test(message)) {
      return message + ' This page enforces Trusted Types and did not allow FSB to create a policy, so execute_js cannot run code here.';
    }
    return message;
  }

  // Compiling and running are kept apart. Only a compile the page's policy
  // refused (a Content Security Policy without 'unsafe-eval', or Trusted
  // Types) comes back as blockedByPolicy: none of the code ran, so FSB may run
  // it another way. Code that started running is never run a second time.
  var __fsbBody = typeof __fsbCompiled === 'function' ? __fsbCompiled : null;
  if (__fsbMode === 'function' && !__fsbBody) {
    // A page that enforces Trusted Types (require-trusted-types-for 'script',
    // e.g. YouTube) refuses to turn a plain string into code. A policy that
    // hands back the caller's own code passes that gate and adds nothing, since
    // this function already runs in the page. It is created once per page
    // because a trusted-types directive can forbid duplicate names; a page
    // whose directive forbids new names keeps the plain string and gets the
    // page's own refusal.
    var __fsbSource = __fsbCode;
    var __fsbPolicy = null;
    var __fsbTypes = globalThis.trustedTypes;
    if (__fsbTypes && typeof __fsbTypes.createPolicy === 'function') {
      var __fsbPolicyKey = Symbol.for('fsb.executeJsPolicy');
      try {
        if (!globalThis[__fsbPolicyKey]) {
          Object.defineProperty(globalThis, __fsbPolicyKey, {
            value: __fsbTypes.createPolicy('fsb-execute-js', { createScript: function(s) { return s; } }),
            configurable: true
          });
        }
        __fsbPolicy = globalThis[__fsbPolicyKey];
        __fsbSource = __fsbPolicy.createScript(__fsbCode);
      } catch (_policyError) { /* the page's directive refused the policy */ }
    }
    try {
      try {
        // Function constructor: return values and multi-statement code.
        __fsbBody = new Function(__fsbSource);
      } catch (functionError) {
        // An engine that accepts TrustedScript in eval but not in the Function
        // constructor compiles the same body through eval.
        if (!__fsbPolicy || !(functionError instanceof EvalError)) throw functionError;
        __fsbBody = (0, eval)(__fsbPolicy.createScript('(function () {\n' + __fsbCode + '\n})'));
      }
    } catch (compileError) {
      var __fsbCompileText = (compileError && compileError.message) || String(compileError);
      var __fsbRefused = compileError instanceof EvalError
        || /Content Security Policy|unsafe-eval|Trusted ?Type/i.test(__fsbCompileText);
      return __fsbRefused && !(compileError instanceof SyntaxError)
        ? { error: __fsbDescribe(compileError), blockedByPolicy: true }
        : { error: __fsbDescribe(compileError) };
    }
  }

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
      var __fsbValue = __fsbBody();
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
    __fsbOutcome = __fsbMode === 'function' ? { error: __fsbDescribe(__fsbError) } : { success: false, error: __fsbMessage };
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

/**
 * MCP's execute_js result when the guard dropped an activation. The page and
 * the debugger path (background/cdp-tools.js evaluateExecuteJsWithDebugger) share it.
 * @param {Object} value - fsbRunGuardedPageScript() result with `blocked`
 * @returns {Object}
 */
function blockedPageScriptResult(value) {
  return {
    success: false,
    tool: 'execute_js',
    errorCode: 'TARGET_DISABLED',
    error: describeBlockedPageActivations(value.blocked),
    recoveryHint: 'Do what the page asks for first, such as filling its required fields, and wait until the control is enabled.',
    blocked: value.blocked,
    result: value.error ? undefined : value.value
  };
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

/**
 * Sends an action to the tab's content script and returns its answer.
 *
 * Safari leaves the message pending when the action opens another page, and
 * sometimes answers it with nothing, so there it goes through background.js
 * sendMessageWithRetry (the same worker scope), as MCP's actions do. That ends
 * the wait once a new page is there, and asks again after an empty answer. The
 * deadline is the agent loop's own (ai/loop-tools.js LIMITS.callMs): without
 * one the watch for the new page ends after 15 s. An answer that is empty all
 * the same is no known failure: an action may have run. Chrome closes the
 * port itself, and its message goes out directly.
 */
async function sendContentAction(tool, message, tabId) {
  if (!globalThis.FsbPlatform || globalThis.FsbPlatform.id !== 'safari') {
    return chrome.tabs.sendMessage(tabId, message);
  }
  const answer = typeof sendMessageWithRetry === 'function'
    ? await sendMessageWithRetry(tabId, Object.assign({}, message, { _fsbDeadlineAt: Date.now() + 150000 }))
    : await chrome.tabs.sendMessage(tabId, message);
  if (answer && typeof answer === 'object') return answer;
  return emptyPageAnswer(tool._readOnly !== true);
}

// What a call reports when Safari hands back nothing for it: the page did not
// run the message, or went away before it answered.
function emptyPageAnswer(mayHaveRun) {
  return {
    success: false,
    errorCode: 'PAGE_UNRESPONSIVE',
    outcome: mayHaveRun ? 'unknown' : 'failed',
    mayHaveExecuted: mayHaveRun,
    error: 'The page answered with nothing. '
      + (mayHaveRun ? 'The action may have run: inspect the page before repeating it.' : 'Refresh this page and try again.')
  };
}

/**
 * Dispatch a content-route tool to the page's content script.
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
    const response = autopilotSelectionResult(tabId, await sendContentAction(tool, {
      action: 'executeAction',
      tool: tool._contentVerb,
      params: params
    }, tabId));

    // Normalize content script response into structured result.
    // Read-only tools (read_page, get_text, get_attribute, read_sheet) must
    // report hadEffect=false even on success -- otherwise the autopilot reads
    // them as a confirmed effect and clears its repeat counter (see count in
    // ai/agent-loop-pi.js), and MCP clients see an effect that never happened.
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
 * background/cdp-tools.js executeCDPToolDirect via options.cdpHandler.
 *
 * @param {Object} tool - Tool definition from registry
 * @param {Object} params - Tool parameters
 * @param {number} tabId - Chrome tab ID
 * @param {Function} cdpHandler - Callback: (cdpVerb, params, tabId) => Promise<result>
 * @returns {Promise<Object>} Structured result
 */
async function executeCdpTool(tool, params, tabId, cdpHandler) {
  // Safari has no chrome.debugger, so there is no trusted-input path for the
  // seven _route:'cdp' tools. Rather than hard-fail them, route to the DOM
  // equivalents in content/actions.js. Those return trusted:false + degraded:
  // true, so the agent still sees honestly that the input was untrusted.
  //
  // The mapping lives in utils/platform-adapter.js rather than on the tool
  // definitions because tests/tool-definitions-parity.test.js pins a SHA-256
  // over the whole registry (cross-checked against mcp/ai/tool-definitions.cjs);
  // adding a field there would break both files. For the same reason the tool
  // object is SHALLOW-CLONED here -- mutating the shared registry entry would
  // change that hash at runtime.
  //
  // globalThis.FsbPlatform is undefined on Chrome and in the Node test
  // harnesses, so Chrome always falls through to the cdpHandler path below.
  const platform = globalThis.FsbPlatform;
  if (platform && platform.caps && platform.caps.trustedInput === false) {
    const domVerb = platform.CDP_DOM_FALLBACKS && platform.CDP_DOM_FALLBACKS[tool._cdpVerb];
    if (domVerb) {
      return executeContentTool(Object.assign({}, tool, { _contentVerb: domVerb }), params, tabId);
    }
    // A verb whose handler carries its own non-CDP path (screenshots through
    // tabs.captureVisibleTab) still goes to the handler below.
    const handled = Array.isArray(platform.CDP_PLATFORM_HANDLED)
      && platform.CDP_PLATFORM_HANDLED.indexOf(tool._cdpVerb) !== -1;
    if (!handled) {
      return makeResult({
        success: false,
        error: `capability_unavailable: ${tool.name} requires chrome.debugger, which this browser does not provide`
      });
    }
  }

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
 * The refusal when one of these addresses is an extension's own page, or null.
 *
 * The autopilot works on web pages. In FSB's Control Panel it could change
 * settings past the rules of its settings tool. The check and its words are the
 * ones MCP's navigate, open_tab and switch_tab use (ws/mcp-tool-dispatcher.js,
 * which the worker loads before this file). Only where a call leads is judged,
 * so a task whose tab shows such a page can always leave it.
 *
 * If that file did not load, the address goes through: an extension page takes
 * no click, typing or file either way (background/cdp-tools.js).
 */
function extensionPageRefusal(name, ...urls) {
  if (typeof isMcpExtensionPageTarget !== 'function' || typeof refuseMcpExtensionPage !== 'function') return null;
  const url = urls.find((candidate) => isMcpExtensionPageTarget(candidate));
  if (url === undefined) return null;
  const { error, errorCode, currentUrl, pageType } = refuseMcpExtensionPage(name, url);
  return makeResult({ success: false, error, result: { errorCode, currentUrl, pageType } });
}

// The same for the page a tab shows, or is on its way to. Null for a tab that
// is gone.
async function extensionTabRefusal(name, tabId) {
  let tab = null;
  try { tab = await chrome.tabs.get(tabId); } catch (_) { /* the tab is gone */ }
  return tab ? extensionPageRefusal(name, tab.url, tab.pendingUrl) : null;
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
        const refusal = extensionPageRefusal('navigate', url);
        if (refusal) return refusal;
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

      case 'go_back':
      case 'go_forward': {
        const back = tool.name === 'go_back';
        // Phase 243 plan 02 (BG-04): stamp BEFORE the step so the
        // webNavigation.onCommitted listener suppresses its
        // agent-tab-user-navigation emission within the 500ms window.
        try {
          if (typeof globalThis !== 'undefined'
              && globalThis.fsbAgentRegistryInstance
              && typeof globalThis.fsbAgentRegistryInstance.stampAgentNavigation === 'function') {
            globalThis.fsbAgentRegistryInstance.stampAgentNavigation(tabId);
          }
        } catch (_e) { /* best-effort */ }
        // Chrome's own Back and Forward pass over the pages FSB left itself,
        // by a click or a navigation, and refuse when there is no other: in a
        // task that is nearly always. So the step is the one MCP's tools take
        // (ws/mcp-tool-dispatcher.js).
        let step = { moved: true };
        if (typeof globalThis.fsbStepThroughHistory === 'function') step = await globalThis.fsbStepThroughHistory(tool.name, tabId);
        else await (back ? chrome.tabs.goBack(tabId) : chrome.tabs.goForward(tabId));
        if (step.noEntry) {
          return makeResult({
            success: false,
            error: `There is no ${back ? 'earlier' : 'later'} page in this tab's history. Use navigate with the URL of the page you want.`
          });
        }
        // The user may have had the Control Panel in this tab before. Chrome
        // names the page of a step only once the tab is there.
        const refusal = await extensionTabRefusal(tool.name, tabId);
        if (refusal) return Object.assign(refusal, { hadEffect: true, navigationTriggered: true });
        return makeResult({
          success: true,
          hadEffect: true,
          navigationTriggered: step.reported !== false,
          result: { direction: back ? 'back' : 'forward' }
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
        const refusal = extensionPageRefusal('open_tab', url);
        if (refusal) return refusal;
        const active = params?.active === true;
        // The autopilot's loop says where: beside the tab its run works in,
        // and behind it until the run has it (ai/loop-tools.js dispatch).
        const place = {};
        if (Number.isInteger(params?.windowId)) place.windowId = params.windowId;
        if (Number.isInteger(params?.index)) place.index = params.index;
        const newTab = await chrome.tabs.create({ url, active, ...place });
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
        // The user may have opened the Control Panel in a tab of this task.
        const refusal = await extensionTabRefusal('switch_tab', targetTabId);
        if (refusal) return refusal;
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
          title: globalThis.FsbPlatform?.pageTitle ? globalThis.FsbPlatform.pageTitle(t.title) : t.title,   // without FSB's own sign
          url: t.url,
          active: t.active,
          windowId: t.windowId,
          pinned: t.pinned === true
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
        const failure = makeResult({ success: false, error: execResult?.error || 'JS execution returned no result' });
        // The script threw or did not compile, and its message is passed on
        // as it is. A code beside it says so, as MCP's execute_js does, so
        // the failure log (utils/failure-classifier.js) never reads a
        // script's own words for a cause. One message has a code of its own:
        // the engine's refusal to compile a string on a page whose policy
        // forbids that, where none of the script ran.
        if (execResult) {
          failure.code = /^(?:Refused to evaluate a string as JavaScript|Evaluating a string as JavaScript violates)/.test(failure.error)
            ? 'EXECUTE_JS_BLOCKED_BY_CSP' : 'EXECUTE_JS_SCRIPT_ERROR';
        }
        return failure;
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
        return makeResult({
          success: false,
          error: (r && r.error) || 'upload_file failed',
          // The refusal of an extension page names itself, for the failure log.
          result: r && r.errorCode ? { errorCode: r.errorCode, currentUrl: r.currentUrl, pageType: r.pageType } : null
        });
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
              }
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
              }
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
// Autopilot vault tools (list_credentials, fill_credential,
// list_payment_methods, fill_payment_method)
// ---------------------------------------------------------------------------

// Like the capability tools, these are out of TOOL_REGISTRY, so executeTool()
// routes them here before _te_getToolByName. They run against the FSB vault
// (vault/vault-fill.js, self.fsbVaultFill): the model sends a login or card id
// at most, and gets metadata back, never a password, a code or a card number.

/** The autopilot vault tool named name, or null. */
function autopilotVaultTool(name) {
  return _te_autopilotVaultTools.find((tool) => tool && tool.name === name) || null;
}

// The version of the vault's prompts the autopilot can wait for: FSB asks on the
// page, for as long as the user takes (vault/vault-fill.js VAULT_PROTOCOL).
const AUTOPILOT_VAULT_PROTOCOL = 2;

// Every vault refusal tells the model this, as the MCP server's do.
const VAULT_NEVER_IN_CHAT = 'Never ask for a password, PIN, one-time code or card number in chat, and never type one with type_text.';

// What the model should do next, for the refusals where that is not plain
// from the text itself.
const VAULT_NEXT_STEP = {
  logins_disabled: 'Do not retry. Tell the user they can turn on Enable Auto-Login on FSB\'s Vault page, or sign in themselves.',
  credential_not_provided: 'Do not ask again on this page. Go on without signing in if the task allows it, or end with partial_task.',
  sign_in_limit: 'Do not retry. Read the page, and tell the user that the sign-in did not work.',
  payments_disabled: 'Do not retry. Tell the user they can turn on Enable Saved Payment Methods on FSB\'s Vault page, or enter the card themselves.'
};
const LOGINS_WHILE_LOCKED = 'Call fill_credential on the sign-in page: FSB asks the user there to unlock the vault.';
const AFTER_SIGN_IN_FILL = 'FSB did not press the sign-in button: click it once, then read the page again.';
const LIST_WHILE_LOCKED = 'Call fill_payment_method without paymentMethodId on the checkout page: FSB asks the user there to unlock the vault and choose a card.';

function vaultToolFailure(fill, fallback, next) {
  const extra = { errorCode: (fill && typeof fill.errorCode === 'string' && fill.errorCode) || 'vault_unavailable' };
  if (fill && typeof fill.reason === 'string') extra.reason = fill.reason;
  if (fill && fill.declined === true) extra.declined = true;
  if (fill && Array.isArray(fill.needsPerson) && fill.needsPerson.length) extra.needsPerson = fill.needsPerson;
  // The vault layer's texts have no closing stop; each part gets one.
  const sentence = (text) => (/[.!?]$/.test(text) ? text : text + '.');
  const parts = [sentence(String((fill && typeof fill.error === 'string' && fill.error) || fallback).trim())];
  if (Object.prototype.hasOwnProperty.call(VAULT_NEXT_STEP, extra.errorCode)) parts.push(VAULT_NEXT_STEP[extra.errorCode]);
  if (next) parts.push(next);
  parts.push(VAULT_NEVER_IN_CHAT);
  return makeResult({
    success: false,
    hadEffect: false,
    error: parts.join(' '),
    result: extra
  });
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

/**
 * What a vault fill of the autopilot's gets besides the message sender
 * (vault/vault-fill.js, the file comment): the on-page pill with the toolbar
 * key badge while FSB asks something, and options' stillRunning, signal and
 * asking. background.js fsbAutopilotSignIn uses it too.
 */
function autopilotVaultHooks(tabId, options) {
  const given = options || {};
  const icon = (typeof globalThis !== 'undefined' && globalThis.fsbActionIcon) || null;
  const hooks = {
    status: async (state) => {
      if (icon && typeof icon.setAsking === 'function') icon.setAsking(tabId, !!state && state.phase === 'ask');
      const reply = await sendVaultFillMessage(tabId, { action: 'vaultPill', state: Object.assign({}, state, { client: '' }) });
      return reply && typeof reply === 'object' ? reply : null;
    }
  };
  if (typeof given.stillRunning === 'function') hooks.stillWanted = given.stillRunning;
  if (given.signal) hooks.signal = given.signal;
  if (typeof given.asking === 'function') hooks.asking = given.asking;
  return hooks;
}

/** Whether a vault switch in the settings is on. One that cannot be read counts as off. */
async function autopilotVaultSettingOn(key) {
  try {
    const stored = await chrome.storage.local.get(key);
    return !!(stored && stored[key] === true);
  } catch (_error) {
    return false;
  }
}

/**
 * Runs an autopilot vault tool.
 *
 * list_credentials lists the logins saved for the tab's site as metadata.
 * fill_credential fills the sign-in step the page shows, as background.js
 * fsbAutopilotSignIn does before a model turn; FSB's sheet on the page asks
 * for the vault PIN, for one of several logins, or for one to type. Both only
 * while Enable Auto-Login is on. options.signIns, when given, is the run's
 * record of its sign-ins (background.js fsbAutopilotSignIns): a page where the
 * user declined, or where a password went in twice, is not filled again.
 *
 * list_payment_methods lists the saved cards as metadata. fill_payment_method
 * fills one into the tab's checkout: https pages only, while Enable Saved
 * Payment Methods is on, and only after the user approved it on the page.
 * FSB's sheet there also asks for the vault PIN when the vault is locked, and
 * for the card when the model named none. Once options.stillRunning() answers
 * false (the run stopped), nothing more is read or filled.
 *
 * @param {Object} tool - Definition from AUTOPILOT_VAULT_TOOLS
 * @param {Object} params - Tool parameters
 * @param {number} tabId - Chrome tab ID the autopilot is acting against
 * @param {Object} [options={}] - stillRunning, signal, asking and signIns from the agent loop
 * @returns {Promise<Object>} makeResult-shaped result
 */
async function executeVaultToolForAutopilot(tool, params, tabId, options = {}) {
  const vaultFill = (typeof globalThis !== 'undefined' && globalThis.fsbVaultFill) || null;
  if (!vaultFill) {
    return vaultToolFailure({ errorCode: 'vault_unavailable' }, 'The FSB vault is not available.');
  }
  if (tool._setting && !await autopilotVaultSettingOn(tool._setting)) {
    return vaultToolFailure({ errorCode: 'logins_disabled' }, 'Auto-Login is off in FSB, so the autopilot does not use saved logins.');
  }
  try {
    if (tool.name === 'list_credentials') {
      const listed = await vaultFill.listLogins({ tabId });
      if (!listed || listed.success !== true) {
        return vaultToolFailure(listed, 'The FSB vault could not list its logins.',
          listed && listed.errorCode === 'vault_locked' ? LOGINS_WHILE_LOCKED : '');
      }
      return makeResult({
        success: true,
        hadEffect: false,
        result: {
          credentials: (Array.isArray(listed.credentials) ? listed.credentials : []).map((login) => ({
            id: login.id, title: login.title, username: login.username, group: login.group, hasOneTimeCode: login.hasOneTimeCode === true
          }))
        }
      });
    }

    if (tool.name === 'fill_credential') {
      const rawLogin = params && typeof params.credentialId === 'string' ? params.credentialId
        : (params && typeof params.credential_id === 'string' ? params.credential_id : '');
      const credentialId = rawLogin.trim();
      if (credentialId.length > 140) {
        return vaultToolFailure({ errorCode: 'invalid_request' },
          'credentialId is not a login id. Use one from list_credentials, or leave it out.');
      }
      const visit = options.signIns ? await options.signIns.visit() : null;
      if (visit && visit.refusal) return vaultToolFailure(visit.refusal, 'The sign-in form was not filled.');
      const itemId = credentialId || (visit && visit.credentialId) || undefined;
      const signIn = await vaultFill.fillLoginInTab(
        tabId,
        { itemId, askUser: true, requireUnique: true, chooseSaved: true, vaultProtocol: AUTOPILOT_VAULT_PROTOCOL },
        sendVaultFillMessage,
        autopilotVaultHooks(tabId, options)
      );
      if (visit) visit.note(signIn);
      if (!signIn || signIn.success !== true) {
        return vaultToolFailure(signIn, 'The sign-in form was not filled.');
      }
      const filled = {
        site: signIn.site || null,
        filled: Array.isArray(signIn.filled) ? signIn.filled : [],
        next: AFTER_SIGN_IN_FILL
      };
      if (signIn.credentialId) filled.credentialId = signIn.credentialId;
      if (signIn.by === 'you') filled.typedByUser = true;
      if (typeof signIn.step === 'string') filled.step = signIn.step;
      if (Array.isArray(signIn.unfilled)) filled.unfilled = signIn.unfilled;
      if (Array.isArray(signIn.needsPerson)) filled.needsPerson = signIn.needsPerson;
      return makeResult({ success: true, hadEffect: true, result: filled });
    }

    if (tool.name === 'list_payment_methods') {
      const listed = await vaultFill.listCards();
      if (!listed || listed.success !== true) {
        return vaultToolFailure(listed, 'The FSB vault could not list its cards.',
          listed && listed.errorCode === 'vault_locked' ? LIST_WHILE_LOCKED : '');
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
    if (paymentMethodId.length > 140) {
      return vaultToolFailure({ errorCode: 'invalid_request' },
        'paymentMethodId is not a card id. Use one from list_payment_methods, or leave it out and the user chooses a card.');
    }
    const fill = await vaultFill.fillCardInTab(
      tabId,
      paymentMethodId,
      sendVaultFillMessage,
      { askUser: true, vaultProtocol: AUTOPILOT_VAULT_PROTOCOL },
      autopilotVaultHooks(tabId, options)
    );
    if (!fill || fill.success !== true) {
      return vaultToolFailure(fill, 'The card was not filled.');
    }
    return makeResult({
      success: true,
      hadEffect: true,
      result: {
        paymentMethodId: fill.paymentMethodId || paymentMethodId,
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
 * @param {Function} [options.stillRunning] - () => boolean; false once the session stopped
 * @param {AbortSignal} [options.signal] - Ends a vault prompt that is open when the run stops
 * @param {Function} [options.asking] - (open) => void, as a vault prompt opens and ends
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
  module.exports = { executeTool, isReadOnly, executeCapabilityToolForAutopilot, executeVaultToolForAutopilot, fsbRunGuardedPageScript, describeBlockedPageActivations, blockedPageScriptResult };
}
