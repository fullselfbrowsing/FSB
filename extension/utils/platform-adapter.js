/**
 * Browser capabilities used by FSB's worker and extension pages.
 *
 * One global (FsbPlatform) does two jobs:
 *
 *   - The Safari port. caps names what each browser can do, and install()
 *     puts stand-ins where Safari lacks a Chrome API. scripts/build-safari.mjs
 *     inlines this file at the top of Safari's worker and calls install()
 *     before any listener registers.
 *   - The built-in AI switch. Safari never has built-in AI, and Chrome runs
 *     MCP-only while CHROME_BUILT_IN_AI is false, so every gate reads the same
 *     on both browsers:
 *
 *   if (globalThis.FsbPlatform?.caps?.builtInAI === false) { ... }
 *
 * A context that never loads this file sees no FsbPlatform and keeps the
 * full behaviour. Tests that cut functions out of background.js rely on that.
 */
'use strict';

(function (globalScope) {
  var TAG = '[FSB Platform]';

  // ---------------------------------------------------------------------------
  // The switch
  //
  // Chrome runs MCP-only for now: no side panel, no popup chat and no built-in
  // autopilot (run_task included), until the rewritten autopilot ships. To turn
  // them back on, set this to true AND restore "side_panel" in manifest.json;
  // background.js then sets the toolbar icon to open the side panel again.
  // See design-system/decisions (Chrome MCP-only until the autopilot returns).
  // ---------------------------------------------------------------------------
  var CHROME_BUILT_IN_AI = false;

  // ---------------------------------------------------------------------------
  // chrome/browser handle
  // ---------------------------------------------------------------------------

  function api(scope) {
    var g = scope || globalScope;
    return g.chrome || g.browser || null;
  }

  // ---------------------------------------------------------------------------
  // Typed capability errors
  // ---------------------------------------------------------------------------

  function unavailable(feature, detail) {
    var msg = 'capability_unavailable: ' + feature + ' is not supported on this platform';
    if (detail) msg += ' (' + detail + ')';
    var err = new Error(msg);
    err.code = 'capability_unavailable';
    err.feature = feature;
    err.platform = FsbPlatform.id;
    if (detail) err.detail = detail;
    return err;
  }

  function rejectUnavailable(feature) {
    return function () {
      var detail = arguments.length > 1 && typeof arguments[1] === 'string' ? arguments[1] : null;
      return Promise.reject(unavailable(feature, detail));
    };
  }

  function noopEvent() {
    return {
      addListener: function () {},
      removeListener: function () {},
      hasListener: function () { return false; }
    };
  }

  // ---------------------------------------------------------------------------
  // Service-worker WebSocket guard
  //
  // Safari runs an extension's background service worker on its WebContent
  // process's MAIN thread (WorkerMainRunLoop). In a worker, `new WebSocket()`
  // goes through WorkerThreadableWebSocketChannel, which hands setup to the
  // main thread and blocks on a semaphore until it finishes. Here the worker
  // IS the main thread, so it waits on itself and the process deadlocks. Every
  // later fetch, extension resource load and extension page in that process
  // hangs with it, and Safari abandons the background after about two minutes
  // (WKWebExtensionContextErrorDomain Code=6). Seen on Safari 26.5 / macOS 26.6
  // by sampling the stuck process.
  //
  // Throwing SecurityError synchronously makes each caller fail fast instead:
  // the MCP bridge already reads a construct-time SecurityError as "pin
  // transport=native", and ws/ws-client.js schedules its usual reconnect.
  // Extension pages are not workers and keep the real WebSocket.
  // ---------------------------------------------------------------------------

  function isServiceWorker(g) {
    return !!g && typeof g.ServiceWorkerGlobalScope === 'function' && g instanceof g.ServiceWorkerGlobalScope;
  }

  function guardWorkerWebSocket(g) {
    var Native = g.WebSocket;
    if (typeof Native !== 'function' || Native.__fsbSafariWorkerGuard) return false;
    function WebSocket() {
      var msg = 'WebSocket is unavailable in the Safari extension service worker';
      if (typeof g.DOMException === 'function') throw new g.DOMException(msg, 'SecurityError');
      var err = new Error(msg);
      err.name = 'SecurityError';
      throw err;
    }
    WebSocket.prototype = Native.prototype;
    // readyState comparisons (`socket.readyState === WebSocket.OPEN`) still run
    // against native-transport sockets, so the constants must survive.
    WebSocket.CONNECTING = typeof Native.CONNECTING === 'number' ? Native.CONNECTING : 0;
    WebSocket.OPEN = typeof Native.OPEN === 'number' ? Native.OPEN : 1;
    WebSocket.CLOSING = typeof Native.CLOSING === 'number' ? Native.CLOSING : 2;
    WebSocket.CLOSED = typeof Native.CLOSED === 'number' ? Native.CLOSED : 3;
    WebSocket.__fsbSafariWorkerGuard = true;
    g.WebSocket = WebSocket;
    return true;
  }

  // ---------------------------------------------------------------------------
  // Detection
  // ---------------------------------------------------------------------------

  function detect(scope) {
    var g = scope || globalScope;
    if (g.__FSB_FORCE_PLATFORM__ === 'safari' || g.__FSB_FORCE_PLATFORM__ === 'chrome') {
      return g.__FSB_FORCE_PLATFORM__;
    }
    var c = g.chrome || g.browser || null;
    if (!c) return 'chrome';
    // POSITIVE signal only. The extension URL scheme is the one discriminator
    // available in every extension context -- and absence of chrome.debugger
    // cannot be used as a general platform discriminator because content
    // scripts have the same restricted namespace shape in both browsers:
    // neither browser hands a content script the privileged namespaces, so
    // "no chrome.debugger" describes a Chrome content script just as well as
    // it describes Safari.
    try {
      if (c.runtime && typeof c.runtime.getURL === 'function' &&
          c.runtime.getURL('').indexOf('safari-web-extension:') === 0) return 'safari';
    } catch (_e) { /* getURL unavailable in this context */ }
    if (typeof g.safari !== 'undefined') return 'safari';
    return 'chrome';
  }

  function buildCaps(id) {
    var isChrome = id === 'chrome';
    return {
      // Safari has no built-in AI at all; Chrome follows the switch above.
      builtInAI: isChrome && CHROME_BUILT_IN_AI === true,
      cdp: isChrome,
      trustedInput: isChrome,
      sidePanel: isChrome,
      offscreen: isChrome,
      systemMemory: isChrome,
      networkBodies: isChrome,
      nativeMessaging: !isChrome,
      // Safari tints any toolbar icon it detects as grayscale, so
      // utils/action-icon.js strokes a rim of FSB orange round the tile's
      // outermost pixel on every frame (TOOLBAR_RIM).
      tintsGrayscaleToolbarIcon: !isChrome
    };
  }

  // ---------------------------------------------------------------------------
  // CDP verb -> content-script DOM tool. Lives here rather than in
  // ai/tool-definitions.js because tests/tool-definitions-parity.test.js pins a
  // SHA-256 over the whole tool registry, cross-checked against
  // mcp/ai/tool-definitions.cjs. Adding a field there would break both files.
  // ---------------------------------------------------------------------------

  var CDP_DOM_FALLBACKS = {
    cdpClickAt: 'pointerClickAt',
    cdpClickAndHold: 'pointerClickAndHoldAt',
    cdpDrag: 'pointerDrag',
    cdpDragVariableSpeed: 'pointerDragVariableSpeed',
    cdpScrollAt: 'wheelScrollAt',
    cdpInsertText: 'domInsertTextAt',
    cdpDoubleClickAt: 'pointerDoubleClickAt'
  };

  // _cdpVerbs with no DOM equivalent. tool-executor answers these with a typed
  // capability_unavailable on Safari rather than faking a result: a DOM
  // re-render is not the composited page image capture_screenshot promises.
  var CDP_NO_DOM_FALLBACK = ['cdpCaptureScreenshot'];

  // Verbs with no DOM equivalent whose CDP handler has its own path for this
  // platform, so ai/tool-executor.js sends them to the handler instead of
  // failing them: utils/screenshot-capture.js captures through
  // tabs.captureVisibleTab when chrome.debugger is missing.
  var CDP_PLATFORM_HANDLED = ['cdpCaptureScreenshot'];

  // ---------------------------------------------------------------------------
  // The toolbar opens the Control Panel while the side panel is off
  //
  // Clicks are serialized until the requested tab exists. A worker restart can
  // rediscover the page, including when it is showing a section (#vault).
  // Chrome's extension is spanning: its pages live only in the regular
  // profile, so a click from an Incognito window shares the regular panel.
  // Safari keeps a private window's panel apart from the regular one.
  // ---------------------------------------------------------------------------

  var openingPanels = new Map();
  function openControlPanel(tab) {
    var spanning = FsbPlatform.id !== 'safari';
    var privateWindow = !spanning && tab?.incognito === true;
    if (openingPanels.has(privateWindow)) return openingPanels.get(privateWindow);
    var c = api();
    var url = c.runtime.getURL('ui/control_panel.html');
    var opening = (async function () {
      var tabs = await c.tabs.query({});
      var existing = tabs.find(function (candidate) {
        return (candidate.incognito === true) === privateWindow &&
          (candidate.pendingUrl || candidate.url || '').split('#')[0] === url;
      });
      if (existing) {
        try {
          await c.tabs.update(existing.id, { active: true });
          await c.windows.update(existing.windowId, { focused: true });
          return existing;
        } catch (error) {
          // A tab that closed during activation can be replaced.
          if (await c.tabs.get(existing.id).catch(() => null)) throw error;
        }
      }
      var options = { url: url, active: true };
      // A spanning extension can host its panel only in the regular profile.
      if (spanning && tab?.incognito) {
        var windows = await c.windows.getAll({ windowTypes: ['normal'] });
        var regular = windows.find(function (win) { return !win.incognito; });
        if (!regular) {
          var opened = await c.windows.create({ incognito: false, focused: true, url: url });
          return opened.tabs?.[0] || (await c.tabs.query({ windowId: opened.id, active: true }))[0];
        }
        options.windowId = regular.id;
        var panel = await c.tabs.create(options);
        await c.windows.update(regular.id, { focused: true });
        return panel;
      }
      if (Number.isInteger(tab?.windowId)) options.windowId = tab.windowId;
      return c.tabs.create(options);
    })().finally(function () { openingPanels.delete(privateWindow); });
    openingPanels.set(privateWindow, opening);
    return opening;
  }

  // ---------------------------------------------------------------------------
  // Settings that only the built-in AI reads. While it is off they are
  // read-only over MCP and greyed out in the Control Panel.
  // ---------------------------------------------------------------------------

  var aiSettings = new Set([
    'providerKind', 'agentProviderId', 'modelProvider', 'modelName', 'apiKey',
    'geminiApiKey', 'openaiApiKey', 'anthropicApiKey', 'customApiKey', 'customEndpoint',
    'openrouterApiKey', 'lmstudioBaseUrl', 'maxIterations', 'maxDOMElements',
    'domOptimization', 'prioritizeViewport', 'showSidepanelProgress', 'sttProvider', 'voiceInputEnabled',
    'autoAnalyzeMemories'
  ]);

  function aiUnavailable() {
    var error = FsbPlatform.id === 'safari'
      ? 'Safari has no built-in Autopilot. Use the direct MCP browser tools, such as open_tab, read_page and click.'
      : 'FSB\'s built-in autopilot is off in this version. Use the direct MCP browser tools, such as open_tab, read_page and click.';
    return { ok: false, success: false, errorCode: 'capability_unavailable', feature: 'autopilot', error: error };
  }

  var _installed = false;

  function install(opts) {
    opts = opts || {};
    var scope = opts.scope || globalScope;
    var c = opts.chrome || api(scope);
    var result = { installed: [], platform: FsbPlatform.id };

    // Hard no-op on Chrome. Nothing is patched.
    if (FsbPlatform.id === 'chrome') return result;
    if (_installed && !opts.force) return result;
    if (!c) return result;

    if (isServiceWorker(scope) && guardWorkerWebSocket(scope)) result.installed.push('WebSocket.workerGuard');

    // Safari's service worker has no runtime.onSuspend, and background.js
    // registers on it at top level. addListener on undefined throws a
    // TypeError that aborts the worker's initial evaluation, which Safari
    // reports as the background failing to load.
    if (c.runtime && !c.runtime.onSuspend) {
      c.runtime.onSuspend = noopEvent();
      result.installed.push('runtime.onSuspend');
    }

    if (!c.debugger) {
      c.debugger = {
        attach: rejectUnavailable('chrome.debugger.attach'),
        sendCommand: rejectUnavailable('chrome.debugger.sendCommand'),
        // Resolves: every CDP site ends in `finally { await detach() }`, and
        // detaching what was never attached is trivially successful.
        detach: function () { return Promise.resolve(); },
        getTargets: function () { return Promise.resolve([]); },
        onEvent: noopEvent(),
        onDetach: noopEvent()
      };
      result.installed.push('debugger');
    }

    if (!c.system || !c.system.memory) {
      c.system = c.system || {};
      c.system.memory = { getInfo: rejectUnavailable('chrome.system.memory.getInfo') };
      result.installed.push('system.memory');
    }

    _installed = true;
    return result;
  }

  // ---------------------------------------------------------------------------
  // Public surface
  // ---------------------------------------------------------------------------

  var FsbPlatform = {
    id: detect(globalScope),
    detect: detect,
    caps: null,
    CDP_DOM_FALLBACKS: CDP_DOM_FALLBACKS,
    CDP_NO_DOM_FALLBACK: CDP_NO_DOM_FALLBACK,
    CDP_PLATFORM_HANDLED: CDP_PLATFORM_HANDLED,
    install: install,
    unavailable: unavailable,
    openControlPanel: openControlPanel,
    aiUnavailable: aiUnavailable,
    isUnavailableSetting: function (key) { return !FsbPlatform.caps.builtInAI && aiSettings.has(key); }
  };
  FsbPlatform.caps = buildCaps(FsbPlatform.id);
  globalScope.FsbPlatform = FsbPlatform;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FsbPlatform: FsbPlatform, detect: detect, buildCaps: buildCaps };
  }

  try {
    console.log(TAG, 'boot: platform=' + FsbPlatform.id);
  } catch (_e) { /* swallow if console unavailable */ }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
