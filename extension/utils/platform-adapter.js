/**
 * Browser capabilities used by FSB's worker and extension pages.
 *
 * The Safari port (branch safari-extension-port) introduced this file and its
 * names. This is the subset Chrome needs, with the same global (FsbPlatform)
 * and the same methods, so every gate reads the same on both browsers:
 *
 *   if (globalThis.FsbPlatform?.caps?.builtInAI === false) { ... }
 *
 * A context that never loads this file sees no FsbPlatform and keeps the
 * full behaviour. Tests that cut functions out of background.js rely on that.
 */
'use strict';

(function (globalScope) {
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
    // A positive signal only: the extension URL scheme is available in every
    // extension context, while a missing chrome.debugger also describes a
    // Chrome content script.
    try {
      if (c.runtime && typeof c.runtime.getURL === 'function' &&
          c.runtime.getURL('').indexOf('safari-web-extension:') === 0) return 'safari';
    } catch (_e) { /* getURL unavailable in this context */ }
    if (typeof g.safari !== 'undefined') return 'safari';
    return 'chrome';
  }

  function buildCaps(id) {
    // Safari has no built-in AI at all; Chrome follows the switch above.
    return { builtInAI: id === 'chrome' && CHROME_BUILT_IN_AI === true };
  }

  // ---------------------------------------------------------------------------
  // The toolbar opens the Control Panel while the side panel is off
  //
  // Clicks are serialized until the requested tab exists. A worker restart can
  // rediscover the page, including when it is showing a section (#vault).
  // ---------------------------------------------------------------------------

  var openingPanel = null;
  function openControlPanel(tab) {
    if (openingPanel) return openingPanel;
    var c = api();
    var url = c.runtime.getURL('ui/control_panel.html');
    openingPanel = (async function () {
      var tabs = await c.tabs.query({});
      var existing = tabs.find(function (candidate) {
        return !candidate.incognito &&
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
      if (tab?.incognito) {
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
    })().finally(function () { openingPanel = null; });
    return openingPanel;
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
    'captchaSolverEnabled', 'captchaApiKey', 'autoAnalyzeMemories'
  ]);

  function aiUnavailable() {
    var error = FsbPlatform.id === 'safari'
      ? 'Safari has no built-in Autopilot. Use the direct MCP browser tools, such as open_tab, read_page and click.'
      : 'FSB\'s built-in autopilot is off in this version. Use the direct MCP browser tools, such as open_tab, read_page and click.';
    return { ok: false, success: false, errorCode: 'capability_unavailable', feature: 'autopilot', error: error };
  }

  // ---------------------------------------------------------------------------
  // Public surface
  // ---------------------------------------------------------------------------

  var FsbPlatform = {
    id: detect(globalScope),
    detect: detect,
    caps: null,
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
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
