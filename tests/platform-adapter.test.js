/**
 * Unit tests for extension/utils/platform-adapter.js
 *
 * The adapter is the Safari port's central shim. Its single most important
 * property is that it is a HARD NO-OP on Chrome -- if install() mutates
 * anything on a Chromium runtime the entire 626-file suite is at risk.
 *
 * Covers platform detection, Safari shims, CDP fallbacks and worker startup.
 *
 * Run: node tests/platform-adapter.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const MODULE_PATH = path.join(__dirname, '..', 'extension', 'utils', 'platform-adapter.js');
const SOURCE = fs.readFileSync(MODULE_PATH, 'utf8');

let passed = 0;
let failed = 0;

function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}

function passAssertEqual(actual, expected, msg) {
  passAssert(actual === expected, msg + ' (got ' + JSON.stringify(actual) + ')');
}

/**
 * Evaluate the adapter against a synthetic global scope. The adapter is an
 * IIFE that takes its scope as an argument, so we can instantiate it many
 * times over different fake runtimes without cross-talk.
 */
function loadAdapter(scope) {
  const sandbox = scope;
  sandbox.console = sandbox.console || { log() {}, warn() {}, error() {} };
  const fn = new Function('globalThis', 'self', 'module', SOURCE + '\nreturn globalThis.FsbPlatform;');
  return fn(sandbox, sandbox, undefined);
}

function chromeLikeScope() {
  return {
    chrome: {
      runtime: { id: 'abc', getURL: (p) => 'chrome-extension://abc/' + p, onMessage: { addListener() {}, removeListener() {} }, sendMessage() {} },
      debugger: { attach() {}, detach() {}, sendCommand() {}, onEvent: { addListener() {} }, onDetach: { addListener() {} } },
      sidePanel: { open() {}, setOptions() {}, close() {}, setPanelBehavior() {} },
      offscreen: { hasDocument() {}, createDocument() {} },
      tabs: { query() {}, get() {}, create() {}, update() {}, onActivated: { addListener() {} }, onRemoved: { addListener() {} } },
      windows: { create() {}, update() {}, remove() {}, onRemoved: { addListener() {} } },
      storage: { session: { set() {} } }
    }
  };
}

function safariLikeScope(overrides) {
  const calls = { windowsCreate: [], tabsCreate: [], windowsUpdate: [], tabsUpdate: [], windowsRemove: [] };
  const scope = {
    __FSB_FORCE_PLATFORM__: 'safari',
    _calls: calls,
    chrome: {
      runtime: {
        id: 'sfr',
        getURL: (p) => 'safari-web-extension://sfr/' + p,
        onMessage: { addListener() {}, removeListener() {} },
        sendMessage() { return Promise.resolve(); }
      },
      tabs: {
        query: () => Promise.resolve([]),
        get: (id) => Promise.resolve({ id, url: 'https://example.com/' }),
        create: (o) => { calls.tabsCreate.push(o); return Promise.resolve({ id: 77 }); },
        update: (id, o) => { calls.tabsUpdate.push([id, o]); return Promise.resolve({ id }); },
        onActivated: { addListener() {} },
        onRemoved: { addListener() {} }
      },
      windows: {
        create: (o) => { calls.windowsCreate.push(o); return Promise.resolve({ id: 5, tabs: [{ id: 55 }] }); },
        update: (id, o) => { calls.windowsUpdate.push([id, o]); return Promise.resolve({ id }); },
        remove: (id) => { calls.windowsRemove.push(id); return Promise.resolve(); },
        onRemoved: { addListener() {} }
      },
      storage: { session: { set: () => Promise.resolve() } }
    }
  };
  if (overrides) overrides(scope);
  return scope;
}

(async function run() {
  console.log('\n=== 1. detect() ===');
  passAssertEqual(loadAdapter({ __FSB_FORCE_PLATFORM__: 'safari' }).id, 'safari', 'forced override -> safari');
  passAssertEqual(loadAdapter({ __FSB_FORCE_PLATFORM__: 'chrome', chrome: {} }).id, 'chrome', 'forced override -> chrome');
  passAssertEqual(loadAdapter(chromeLikeScope()).id, 'chrome', 'sidePanel+debugger+offscreen present -> chrome');
  passAssertEqual(loadAdapter({ chrome: { runtime: { getURL: (p) => 'safari-web-extension://x/' + p } } }).id,
    'safari', 'safari-web-extension:// getURL -> safari');
  // The shape of a CHROME content script: chrome.runtime, but none of the
  // privileged namespaces. Safari content scripts look identical apart from the
  // URL scheme, which is why detection keys on getURL and not on debugger.
  passAssertEqual(loadAdapter({ chrome: { runtime: { getURL: (p) => 'chrome-extension://x/' + p } } }).id,
    'chrome', 'chrome-extension:// getURL -> chrome (content-script shape)');
  passAssertEqual(loadAdapter({ chrome: { runtime: {} } }).id, 'chrome', 'runtime with no getURL -> chrome (safe default)');
  passAssertEqual(loadAdapter({}).id, 'chrome', 'no extension API at all -> chrome (safe default)');

  console.log('\n=== 2. caps ===');
  const chromeCaps = loadAdapter(chromeLikeScope()).caps;
  passAssert(chromeCaps.cdp && chromeCaps.trustedInput && chromeCaps.offscreen, 'chrome caps all true');
  passAssertEqual(chromeCaps.nativeMessaging, false, 'chrome nativeMessaging false');
  const safariCaps = loadAdapter(safariLikeScope()).caps;
  passAssert(!safariCaps.cdp && !safariCaps.trustedInput && !safariCaps.offscreen, 'safari caps all false');
  passAssertEqual(safariCaps.nativeMessaging, true, 'safari nativeMessaging true');

  console.log('\n=== 2b. the autopilot, and the parts of it a browser has ===');
  // Each browser has its own switch, so one can go back to MCP-only alone.
  passAssert(/^  var CHROME_BUILT_IN_AI = true;$/m.test(SOURCE) && /^  var SAFARI_BUILT_IN_AI = true;$/m.test(SOURCE),
    'the autopilot is switched on in Chrome and in Safari, each by its own line');
  passAssert(/^  var SAFARI_VOICE_INPUT = true;$/m.test(SOURCE), 'the mic in Heads up is switched on in Safari, by a line of its own');
  const chromePlat = loadAdapter(chromeLikeScope());
  const safariPlat = loadAdapter(safariLikeScope());
  passAssertEqual(JSON.stringify([chromeCaps.builtInAI, chromeCaps.delegation, chromeCaps.runTask, chromeCaps.voiceInput, chromeCaps.micHost]),
    JSON.stringify([true, true, true, true, 'offscreen']),
    'Chrome: the autopilot, coding agents as its engine, run_task, the mic, heard in the offscreen document');
  passAssertEqual(JSON.stringify([safariCaps.builtInAI, safariCaps.delegation, safariCaps.runTask, safariCaps.voiceInput, safariCaps.micHost]),
    JSON.stringify([true, false, false, true, 'native']),
    'Safari: the autopilot and the mic, which the Mac app hears, without coding agents and run_task');

  // What cannot be changed in a browser, and why.
  const reasons = (plat) => ['modelProvider', 'apiKey', 'providerKind', 'agentProviderId', 'sttProvider', 'voiceInputEnabled', 'voiceContinuous', 'debugMode', 'fsbBackgroundRenderingEnabled']
    .map((key) => plat.unavailableSetting(key)).join(',');
  passAssertEqual(reasons(chromePlat), ',,,,,,,,', 'Chrome: every setting can be changed');
  passAssertEqual(reasons(safariPlat), ',,agents,agents,,,,,background',
    'Safari: the provider, its key and the voice settings can be changed, the coding agent and drawing tabs in the background cannot');
  // The mic has a switch of its own, so Safari's bar can lose it alone.
  const micOff = new Function('globalThis', 'self', 'module',
    SOURCE.replace('\n  var SAFARI_VOICE_INPUT = true;\n', '\n  var SAFARI_VOICE_INPUT = false;\n') + '\nreturn globalThis.FsbPlatform;')(
    Object.assign(safariLikeScope(), { console: { log() {}, warn() {}, error() {} } }), undefined, undefined);
  passAssertEqual(JSON.stringify([micOff.caps.builtInAI, micOff.caps.voiceInput, micOff.caps.micHost]), JSON.stringify([true, false, 'native']),
    'with that switch off Safari keeps the autopilot and loses the mic in the bar');
  passAssertEqual(reasons(micOff), ',,agents,agents,voice,voice,voice,,background', 'and its voice settings cannot be changed');
  passAssert(safariPlat.isUnavailableSetting('providerKind') && !safariPlat.isUnavailableSetting('modelProvider')
    && !chromePlat.isUnavailableSetting('providerKind'), 'isUnavailableSetting says the same as a yes or no');

  // The refusals keep the feature name the MCP server hands on as it is
  // (mcp/src/errors.ts): any other name would be buried under general advice.
  const agents = safariPlat.delegationUnavailable();
  const runTask = safariPlat.runTaskUnavailable();
  passAssertEqual(JSON.stringify([agents.errorCode, agents.feature, agents.success, agents.ok]),
    JSON.stringify(['capability_unavailable', 'autopilot', false, false]), 'a coding agent as engine is refused as a missing capability');
  passAssertEqual(agents.error, 'Coding agents cannot run FSB\'s autopilot in Safari. Choose an API provider in the Control Panel.',
    'and the refusal says what to do');
  passAssertEqual(JSON.stringify([runTask.errorCode, runTask.feature]), JSON.stringify(['capability_unavailable', 'autopilot']),
    'run_task is refused the same way');
  passAssertEqual(runTask.error, 'run_task is not available in Safari. Use the direct MCP browser tools, such as open_tab, read_page and click.',
    'and names the tools to use');
  passAssert(!/no built-in Autopilot/.test(agents.error + runTask.error), 'neither says Safari has no autopilot: it has one');

  console.log('\n=== 2c. Enterprise mode holds the autopilot ===');
  for (const [name, scope] of [['Chrome', chromeLikeScope], ['Safari', safariLikeScope]]) {
    const plat = loadAdapter(scope());
    const before = JSON.stringify(plat.caps);
    const ai = () => JSON.stringify([plat.caps.builtInAI, plat.caps.delegation, plat.caps.runTask, plat.caps.voiceInput]);
    passAssertEqual(JSON.stringify(plat.built), before, name + ': what is built is what counts until something holds it');
    plat.holdAutopilot(true);
    passAssertEqual(ai(), JSON.stringify([false, false, false, false]), name + ': held, nothing of the autopilot is left');
    passAssertEqual(JSON.stringify([plat.held, plat.caps.cdp, plat.caps.offscreen, plat.caps.micHost]),
      JSON.stringify([true, plat.built.cdp, plat.built.offscreen, plat.built.micHost]), name + ': and what the browser can do stays');
    passAssertEqual(JSON.stringify(plat.built), before, name + ': what the build has does not change');
    passAssert(Object.isFrozen(plat.built), name + ': and cannot be changed');
    for (const refuse of ['aiUnavailable', 'delegationUnavailable', 'runTaskUnavailable']) {
      const refusal = plat[refuse]();
      passAssertEqual(JSON.stringify([refusal.errorCode, refusal.feature, refusal.error]), JSON.stringify(['capability_unavailable', 'autopilot',
        'Enterprise mode has turned off FSB\'s autopilot. Use the direct MCP browser tools, such as open_tab, read_page and click.']),
        name + ': ' + refuse + ' says who turned it off');
    }
    passAssertEqual(reasons(plat), 'enterprise,enterprise,enterprise,enterprise,enterprise,enterprise,enterprise,,' + (plat.id === 'safari' ? 'background' : ''),
      name + ': only the autopilot\'s settings are locked, and what the browser cannot do keeps its own reason');
    plat.holdAutopilot(false);
    passAssertEqual(JSON.stringify([plat.held, JSON.stringify(plat.caps)]), JSON.stringify([false, before]), name + ': let go, all of it is back');
  }
  const without = new Function('globalThis', 'self', 'module',
    SOURCE.replace('\n  var CHROME_BUILT_IN_AI = true;\n', '\n  var CHROME_BUILT_IN_AI = false;\n') + '\nreturn globalThis.FsbPlatform;')(
    Object.assign(chromeLikeScope(), { console: { log() {}, warn() {}, error() {} } }), undefined, undefined);
  without.holdAutopilot(true);
  passAssertEqual(JSON.stringify([without.held, without.unavailableSetting('maxIterations')]), JSON.stringify([false, 'autopilot']),
    'a build without the autopilot has nothing to hold, and says so in its own words');

  console.log('\n=== 3. install() on Chrome mutates NOTHING ===');
  const cScope = chromeLikeScope();
  const beforeKeys = Object.keys(cScope.chrome).sort().join(',');
  const beforeDebugger = cScope.chrome.debugger;
  const beforeSidePanel = cScope.chrome.sidePanel;
  const beforeSend = cScope.chrome.runtime.sendMessage;
  const beforeAdd = cScope.chrome.runtime.onMessage.addListener;
  const cPlat = loadAdapter(cScope);
  const res = cPlat.install();
  passAssertEqual(Object.keys(cScope.chrome).sort().join(','), beforeKeys, 'chrome key set unchanged');
  passAssert(cScope.chrome.debugger === beforeDebugger, 'chrome.debugger identity unchanged');
  passAssert(cScope.chrome.sidePanel === beforeSidePanel, 'chrome.sidePanel identity unchanged');
  passAssert(cScope.chrome.runtime.sendMessage === beforeSend, 'runtime.sendMessage NOT wrapped on Chrome');
  passAssert(cScope.chrome.runtime.onMessage.addListener === beforeAdd, 'onMessage.addListener NOT wrapped on Chrome');
  passAssertEqual(res.installed.length, 0, 'install() reports zero installs on Chrome');
  passAssert(cScope.chrome.runtime.__fsbLoopbackInstalled === undefined, 'no loopback marker on Chrome');

  console.log('\n=== 4. chrome.debugger shim semantics ===');
  const sScope = safariLikeScope();
  const sPlat = loadAdapter(sScope);
  sPlat.install();
  passAssert(!!sScope.chrome.debugger, 'debugger namespace installed');
  let attachErr = null;
  try { await sScope.chrome.debugger.attach({ tabId: 1 }, '1.3'); } catch (e) { attachErr = e; }
  passAssertEqual(attachErr && attachErr.code, 'capability_unavailable', 'attach() rejects with capability_unavailable');
  let cmdErr = null;
  try { await sScope.chrome.debugger.sendCommand({ tabId: 1 }, 'Input.dispatchMouseEvent', {}); } catch (e) { cmdErr = e; }
  passAssertEqual(cmdErr && cmdErr.code, 'capability_unavailable', 'sendCommand() rejects with capability_unavailable');
  let detachOk = false;
  try { await sScope.chrome.debugger.detach({ tabId: 1 }); detachOk = true; } catch (_e) { detachOk = false; }
  passAssert(detachOk, 'detach() RESOLVES (every CDP site ends in finally{await detach()})');
  let evtOk = true;
  try {
    sScope.chrome.debugger.onEvent.addListener(() => {});
    sScope.chrome.debugger.onDetach.addListener(() => {});
  } catch (_e) { evtOk = false; }
  passAssert(evtOk, 'onEvent/onDetach addListener are callable no-ops');

  console.log('\n=== 5. offscreen + system.memory ===');
  passAssert(!sScope.chrome.offscreen, 'no browser AI host is installed');
  let memErr = null;
  try { await sScope.chrome.system.memory.getInfo(); } catch (e) { memErr = e; }
  passAssertEqual(memErr && memErr.code, 'capability_unavailable', 'system.memory.getInfo rejects typed');

  console.log('\n=== 6. idempotence ===');
  const firstDebugger = sScope.chrome.debugger;
  const again = sPlat.install();
  passAssertEqual(again.installed.length, 0, 'second install() is a no-op');
  passAssert(sScope.chrome.debugger === firstDebugger, 'debugger identity stable across installs');

  passAssert(!sScope.chrome.sidePanel, 'Safari has no emulated panel');
  passAssert(!sScope.chrome.runtime.__fsbLoopbackInstalled, 'Safari runs no provider loopback');

  console.log('\n=== 10. CDP_DOM_FALLBACKS coverage ===');
  const toolDefs = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ai', 'tool-definitions.js'), 'utf8');
  const cdpVerbs = new Set();
  const verbRe = /_cdpVerb:\s*'([A-Za-z]+)'/g;
  let m;
  while ((m = verbRe.exec(toolDefs)) !== null) cdpVerbs.add(m[1]);
  const adapter = loadAdapter(safariLikeScope());
  const map = adapter.CDP_DOM_FALLBACKS;
  const noFallback = adapter.CDP_NO_DOM_FALLBACK;
  passAssert(cdpVerbs.size > 0, 'found _cdpVerb entries in tool-definitions.js (found ' + cdpVerbs.size + ')');
  let missing = [];
  cdpVerbs.forEach((v) => { if (!map[v] && !noFallback.includes(v)) missing.push(v); });
  passAssertEqual(missing.length, 0, 'every _cdpVerb has a DOM fallback or is explicitly unavailable' + (missing.length ? ' -- missing: ' + missing.join(',') : ''));
  passAssertEqual(noFallback.filter((v) => map[v]).length, 0, 'no verb is both mapped and declared unavailable');

  console.log('\n=== 11. source hygiene ===');
  passAssert(!/\bimportScripts\b/.test(SOURCE),
    'adapter source contains no importScripts token (background.js pins 325/322)');

  console.log('\n=== 12. Safari service worker: WebSocket guard + runtime.onSuspend ===');
  {
    // Safari runs the background worker on its WebContent main thread, where
    // `new WebSocket()` deadlocks the whole process. The guard must turn that
    // into a synchronous SecurityError, which the MCP bridge classifies as
    // 'security' and pins transport=native on.
    function NativeWebSocket(url) { this.url = url; }
    NativeWebSocket.CONNECTING = 0;
    NativeWebSocket.OPEN = 1;
    NativeWebSocket.CLOSING = 2;
    NativeWebSocket.CLOSED = 3;
    function workerScope(base) {
      function ServiceWorkerGlobalScope() {}
      const scope = Object.create(ServiceWorkerGlobalScope.prototype);
      Object.assign(scope, base);
      scope.ServiceWorkerGlobalScope = ServiceWorkerGlobalScope;
      scope.WebSocket = NativeWebSocket;
      return scope;
    }
    function constructError(Ctor) {
      try { new Ctor('ws://localhost:7225'); return null; } catch (err) { return err; }
    }

    const sw = workerScope(safariLikeScope());
    const swRes = loadAdapter(sw).install();
    passAssert(swRes.installed.includes('WebSocket.workerGuard'), 'install() reports the worker WebSocket guard');
    passAssert(sw.WebSocket !== NativeWebSocket, 'the worker WebSocket is replaced on Safari');
    const err = constructError(sw.WebSocket);
    passAssertEqual(err && err.name, 'SecurityError', 'new WebSocket() throws SecurityError synchronously');
    passAssertEqual(sw.WebSocket.OPEN, 1, 'WebSocket.OPEN survives the guard');
    passAssertEqual(sw.WebSocket.CONNECTING, 0, 'WebSocket.CONNECTING survives the guard');
    passAssertEqual(sw.WebSocket.CLOSED, 3, 'WebSocket.CLOSED survives the guard');
    passAssert(sw.WebSocket.prototype === NativeWebSocket.prototype, 'the native prototype is kept');

    const guarded = sw.WebSocket;
    const again = loadAdapter(sw).install({ force: true });
    passAssert(sw.WebSocket === guarded && !again.installed.includes('WebSocket.workerGuard'),
      'a forced second install() does not wrap the guard again');

    const swDom = workerScope(safariLikeScope());
    swDom.DOMException = DOMException;
    loadAdapter(swDom).install();
    const domErr = constructError(swDom.WebSocket);
    passAssert(domErr instanceof DOMException && domErr.name === 'SecurityError',
      'a DOMException SecurityError is thrown when the scope has DOMException');

    const page = safariLikeScope();
    page.WebSocket = NativeWebSocket;
    loadAdapter(page).install({ loopback: false, trackTabs: false });
    passAssert(page.WebSocket === NativeWebSocket, 'an extension page keeps the real WebSocket (not a worker)');

    const chromeSw = workerScope(chromeLikeScope());
    loadAdapter(chromeSw).install();
    passAssert(chromeSw.WebSocket === NativeWebSocket, 'Chrome service worker WebSocket is untouched');

    // background.js calls chrome.runtime.onSuspend.addListener at top level;
    // Safari's worker has no onSuspend, so the unguarded call aborted it.
    const susp = safariLikeScope();
    const suspRes = loadAdapter(susp).install();
    passAssert(suspRes.installed.includes('runtime.onSuspend'), 'install() reports the runtime.onSuspend stand-in');
    let threw = false;
    try { susp.chrome.runtime.onSuspend.addListener(() => {}); } catch (_e) { threw = true; }
    passAssert(!threw, 'runtime.onSuspend.addListener no longer throws on Safari');

    const own = { addListener() {}, removeListener() {}, hasListener() { return true; } };
    const kept = safariLikeScope((s) => { s.chrome.runtime.onSuspend = own; });
    const keptRes = loadAdapter(kept).install();
    passAssert(kept.chrome.runtime.onSuspend === own && !keptRes.installed.includes('runtime.onSuspend'),
      'a native runtime.onSuspend is left alone');

    const chromeNoSusp = chromeLikeScope();
    loadAdapter(chromeNoSusp).install();
    passAssert(chromeNoSusp.chrome.runtime.onSuspend === undefined, 'Chrome runtime is not given an onSuspend stand-in');
  }

  console.log('\n---');
  console.log('passed:', passed, 'failed:', failed);
  if (failed > 0) process.exit(1);
})().catch((err) => {
  console.error('TEST HARNESS ERROR:', err);
  process.exit(1);
});
