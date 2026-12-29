/**
 * Browser capabilities used by FSB's worker and extension pages.
 *
 * One global (FsbPlatform) does two jobs:
 *
 *   - The Safari port. caps names what each browser can do, and install()
 *     puts stand-ins where Safari lacks a Chrome API. scripts/build-safari.mjs
 *     inlines this file at the top of Safari's worker and calls install()
 *     before any listener registers.
 *   - The built-in AI switches. A browser runs MCP-only while its switch is
 *     false, and every gate reads the same on both browsers:
 *
 *   if (globalThis.FsbPlatform?.caps?.builtInAI === false) { ... }
 *
 *     What only one browser's autopilot can do has a capability of its own:
 *     caps.delegation (coding agents as its engine), caps.runTask (run_task
 *     from an outside agent) and caps.voiceInput (the mic in the bar).
 *
 *     Enterprise mode turns the same four off while it is on
 *     (utils/enterprise-mode.js calls holdAutopilot), so caps is what counts
 *     now: read it when it is needed, never once at the start. FsbPlatform.built
 *     is what the build has, whatever Enterprise mode says.
 *
 * A context that never loads this file sees no FsbPlatform and keeps the
 * full behaviour. Tests that cut functions out of background.js rely on that.
 */
'use strict';

(function (globalScope) {
  var TAG = '[FSB Platform]';

  // ---------------------------------------------------------------------------
  // The switches
  //
  // On: Chrome has the bar on the page and the built-in autopilot (run_task
  // included), now that the rewritten autopilot has shipped. To run Chrome
  // MCP-only again, set this to false; the toolbar icon then opens the Control
  // Panel. See design-system/decisions (0029, then 0051).
  // ---------------------------------------------------------------------------
  var CHROME_BUILT_IN_AI = true;

  // On: Safari has the bar and the built-in autopilot too (decision 0063). It
  // has no hidden page, so the model calls run in its worker, where the Safari
  // build loads dist/offscreen/pi-host.js. To run Safari MCP-only again, set
  // this to false. Coding agents as the engine and run_task stay Chrome's:
  // both need the pairing with FSB's local host.
  var SAFARI_BUILT_IN_AI = true;

  // On: the mic in Safari's bar (dictation and voice mode). The microphone
  // itself is FSB's Mac app's (caps.micHost 'native'), and what finds the
  // sentences in its sound runs in the worker; this only says whether the bar
  // offers it. To take the mic out of Safari's bar again, set this to false.
  var SAFARI_VOICE_INPUT = true;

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

  function buildCaps(id, held) {
    var isChrome = id === 'chrome';
    var builtInAI = held !== true && (isChrome ? CHROME_BUILT_IN_AI : SAFARI_BUILT_IN_AI) === true;
    return {
      // The bar on the page and the built-in autopilot: each browser's switch,
      // and off while Enterprise mode holds it.
      builtInAI: builtInAI,
      // A coding agent as the autopilot's engine. It needs the pairing with
      // FSB's local host, which Safari's sandbox cannot make.
      delegation: isChrome && builtInAI,
      // run_task: an outside agent hands the built-in autopilot a task. The
      // MCP server refuses it for Safari by itself, and so does the extension.
      runTask: isChrome && builtInAI,
      // Where the microphone is heard: Chrome's hidden page, or FSB's Mac app.
      micHost: isChrome ? 'offscreen' : 'native',
      // Whether the bar offers the mic.
      voiceInput: builtInAI && (isChrome || SAFARI_VOICE_INPUT === true),
      cdp: isChrome,
      trustedInput: isChrome,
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
  // The Control Panel, which the toolbar opens where the bar cannot be drawn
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

  // A tab's title as the page has it. In Safari FSB marks the tabs it works in with
  // a sign before the title (content/tab-glow.js), which is no part of the page.
  function pageTitle(title) {
    if (FsbPlatform.id !== 'safari' || typeof title !== 'string') return title;
    return title.replace(/[\u25D0\u25CF]\u00A0/g, '');
  }

  // ---------------------------------------------------------------------------
  // Safari's search homepage, which the toolbar icon opens where the bar cannot
  // be drawn. Chrome's search API leads to the user's own engine. Safari has no
  // such API and tells an extension nothing about its engine, so the user picks
  // it in the Control Panel's Toolbar Icon card, from the engines Safari offers.
  // ---------------------------------------------------------------------------

  var SEARCH_ENGINE_KEY = 'fsbSearchEngine';
  var SEARCH_ENGINES = {
    google: { name: 'Google', home: 'https://www.google.com/' },
    bing: { name: 'Bing', home: 'https://www.bing.com/' },
    duckduckgo: { name: 'DuckDuckGo', home: 'https://duckduckgo.com/' },
    ecosia: { name: 'Ecosia', home: 'https://www.ecosia.org/' },
    yahoo: { name: 'Yahoo', home: 'https://search.yahoo.com/' }
  };

  // The one saved, or Google, which Safari itself starts with.
  function searchEngine(saved) {
    return Object.prototype.hasOwnProperty.call(SEARCH_ENGINES, saved) ? saved : 'google';
  }

  // The saved engine's homepage, or '' where the user keeps FSB off that site: a
  // page without the bar would be no use, so the icon then opens the Control Panel.
  async function searchHome(saved) {
    var home = SEARCH_ENGINES[searchEngine(saved)].home;
    var allowed = await api().permissions.contains({ origins: [home + '*'] }).catch(function () { return true; });
    return allowed === false ? '' : home;
  }

  // ---------------------------------------------------------------------------
  // Settings that only the built-in AI reads. While it is off they are
  // read-only over MCP and greyed out in the Control Panel. So are, with it
  // on, the settings of a part this browser's autopilot does not have: the
  // coding agents and the mic. Drawing tabs in the background is no part of
  // the autopilot: it needs the debugger, whatever the built-in AI does.
  // ---------------------------------------------------------------------------

  var agentSettings = new Set(['providerKind', 'agentProviderId']);
  var voiceSettings = new Set(['sttProvider', 'voiceInputEnabled', 'voiceContinuous']);
  var aiSettings = new Set([
    'providerKind', 'agentProviderId', 'modelProvider', 'modelName', 'apiKey',
    'geminiApiKey', 'openaiApiKey', 'anthropicApiKey', 'customApiKey', 'customEndpoint',
    'openrouterApiKey', 'lmstudioBaseUrl', 'maxIterations',
    'sttProvider', 'voiceInputEnabled', 'voiceContinuous'
  ]);

  // Why a setting cannot be changed here, or '' when it can: 'background' (no
  // debugger to keep a tab drawing), 'enterprise' (Enterprise mode holds the
  // autopilot), 'autopilot' (the built-in AI is off), 'agents' or 'voice'.
  function unavailableSetting(key) {
    var caps = FsbPlatform.caps;
    if (!caps.cdp && key === 'fsbBackgroundRenderingEnabled') return 'background';
    if (FsbPlatform.held) return aiSettings.has(key) ? 'enterprise' : '';
    if (!caps.builtInAI) return aiSettings.has(key) ? 'autopilot' : '';
    if (!caps.delegation && agentSettings.has(key)) return 'agents';
    if (!caps.voiceInput && voiceSettings.has(key)) return 'voice';
    return '';
  }

  var DIRECT_TOOLS = ' Use the direct MCP browser tools, such as open_tab, read_page and click.';

  function refusal(feature, error) {
    return { ok: false, success: false, errorCode: 'capability_unavailable', feature: feature, error: error };
  }

  function aiUnavailable() {
    if (FsbPlatform.held) return refusal('autopilot', 'Enterprise mode has turned off FSB\'s autopilot.' + DIRECT_TOOLS);
    return refusal('autopilot', (FsbPlatform.id === 'safari'
      ? 'Safari has no built-in Autopilot.'
      : 'FSB\'s built-in autopilot is off in this version.') + DIRECT_TOOLS);
  }

  // The two below keep the feature name 'autopilot': the MCP server hands a
  // refusal with that name to the agent as it is (mcp/src/errors.ts), and
  // would bury any other under its general advice.

  // A coding agent was asked to drive the autopilot where none can.
  function delegationUnavailable() {
    if (!FsbPlatform.caps.builtInAI) return aiUnavailable();
    return refusal('autopilot', 'Coding agents cannot run FSB\'s autopilot in Safari. Choose an API provider in the Control Panel.');
  }

  // run_task was asked of a browser whose autopilot outside agents cannot start.
  function runTaskUnavailable() {
    if (!FsbPlatform.caps.builtInAI) return aiUnavailable();
    return refusal('autopilot', 'run_task is not available in Safari.' + DIRECT_TOOLS);
  }

  // Enterprise mode turns the autopilot off, and gives it back. It decides
  // nothing on a build that has none.
  function holdAutopilot(on) {
    FsbPlatform.held = on === true && FsbPlatform.built.builtInAI;
    FsbPlatform.caps = buildCaps(FsbPlatform.id, FsbPlatform.held);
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
    built: null,
    held: false,
    holdAutopilot: holdAutopilot,
    CDP_DOM_FALLBACKS: CDP_DOM_FALLBACKS,
    CDP_NO_DOM_FALLBACK: CDP_NO_DOM_FALLBACK,
    CDP_PLATFORM_HANDLED: CDP_PLATFORM_HANDLED,
    install: install,
    unavailable: unavailable,
    openControlPanel: openControlPanel,
    pageTitle: pageTitle,
    SEARCH_ENGINE_KEY: SEARCH_ENGINE_KEY,
    SEARCH_ENGINES: SEARCH_ENGINES,
    searchEngine: searchEngine,
    searchHome: searchHome,
    aiUnavailable: aiUnavailable,
    delegationUnavailable: delegationUnavailable,
    runTaskUnavailable: runTaskUnavailable,
    unavailableSetting: unavailableSetting,
    isUnavailableSetting: function (key) { return unavailableSetting(key) !== ''; }
  };
  FsbPlatform.built = Object.freeze(buildCaps(FsbPlatform.id));
  FsbPlatform.caps = buildCaps(FsbPlatform.id);
  globalScope.FsbPlatform = FsbPlatform;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FsbPlatform: FsbPlatform, detect: detect, buildCaps: buildCaps };
  }

  try {
    console.log(TAG, 'boot: platform=' + FsbPlatform.id);
  } catch (_e) { /* swallow if console unavailable */ }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
