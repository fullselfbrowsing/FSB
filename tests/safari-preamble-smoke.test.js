/**
 * Executes the ACTUAL generated Safari preamble from build/safari/background.js.
 *
 * Everything else tests the adapter in isolation. This is the only test that
 * proves the thing that really ships works: the build output's preamble, run as
 * the service worker would run it, installing every shim before background.js's
 * body executes.
 *
 * That ordering is load-bearing -- background.js registers
 * chrome.debugger.onEvent and chrome.debugger.onDetach listeners at TOP LEVEL.
 * If the shim were not installed first those would throw TypeError during
 * service-worker evaluation and the extension would fail to boot at all.
 *
 * Requires `npm run build:safari` to have run.
 *
 * Run: node tests/safari-preamble-smoke.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const BG = path.join(__dirname, '..', 'build', 'safari', 'background.js');

let passed = 0;
let failed = 0;
function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}

if (!fs.existsSync(BG)) {
  console.error('  SKIP: build/safari/background.js missing -- run `npm run build:safari` first');
  process.exit(1);
}

const bg = fs.readFileSync(BG, 'utf8');
const MARKER = '// --------------------------- END SAFARI PREAMBLE ---------------------------';
const end = bg.indexOf(MARKER);
if (end < 0) {
  console.error('  FAIL: preamble end marker not found in the generated background.js');
  process.exit(1);
}
const preamble = bg.slice(0, end + MARKER.length);

function makeScope() {
  const scope = {
    errors: [],
    console: { log() {}, warn() {}, error(...args) { scope.errors.push(args.join(' ')); } },
    chrome: {
      runtime: {
        id: 'x',
        getURL: (p) => 'safari-web-extension://x/' + p,
        onMessage: { addListener() {}, removeListener() {} },
        sendMessage() {}
      },
      tabs: { onActivated: { addListener() {} }, onRemoved: { addListener() {} }, get() {}, query() {} },
      windows: { onRemoved: { addListener() {} } },
      storage: { session: { set() {} }, local: { get() {}, set() {} } }
    }
  };
  scope.globalThis = scope;
  scope.self = scope;
  return scope;
}

// Runs the preamble as the worker would. `importScripts` is the worker's own:
// the preamble uses it for the bundles a worker can load only while it starts.
function evaluate(scope, importScripts) {
  new Function(
    'globalThis', 'self', 'module', 'chrome', 'console', 'setTimeout', 'clearTimeout',
    'TextEncoder', 'TextDecoder', 'btoa', 'atob', 'crypto', 'queueMicrotask', 'importScripts', preamble
  )(scope, scope, undefined, scope.chrome, scope.console, setTimeout, clearTimeout,
    TextEncoder, TextDecoder, btoa, atob, crypto, queueMicrotask, importScripts);
}

(async function run() {
  const scope = makeScope();
  const loads = [];
  // What the preamble has defined by the time it loads a bundle.
  let definedAtLoad = null;
  let threw = null;
  try {
    evaluate(scope, (...files) => {
      loads.push(...files);
      definedAtLoad = ['FsbPlatform', 'FsbNativeBridgeSocket', 'FsbPortPair', 'FsbWorkerAwake'].filter((name) => !!scope[name]);
    });
  } catch (e) { threw = e; }

  console.log('\n=== 1. the generated preamble evaluates cleanly ===');
  passAssert(threw === null, 'no throw during evaluation' + (threw ? ': ' + threw.message : ''));
  if (threw) { console.log('passed:', passed, 'failed:', failed); process.exit(1); }

  console.log('\n=== 2. platform is forced, not sniffed ===');
  passAssert(scope.FsbPlatform && scope.FsbPlatform.id === 'safari', 'FsbPlatform.id === safari');
  passAssert(scope.FsbPlatform.caps.cdp === false, 'caps.cdp false');
  passAssert(scope.FsbPlatform.caps.trustedInput === false, 'caps.trustedInput false');
  passAssert(scope.FsbPlatform.caps.nativeMessaging === true, 'caps.nativeMessaging true');
  passAssert(scope.FsbPlatform.caps.builtInAI === true, 'caps.builtInAI true: Safari ships with the autopilot (decision 0063)');
  passAssert(scope.FsbPlatform.caps.delegation === false && scope.FsbPlatform.caps.runTask === false,
    'caps.delegation and caps.runTask false: no coding agents, no run_task');
  passAssert(scope.FsbPlatform.caps.offscreen === false && scope.FsbPlatform.caps.micHost === 'native',
    'caps.offscreen false, caps.micHost native');

  console.log('\n=== 3. top-level debugger listeners cannot throw ===');
  passAssert(!!scope.chrome.debugger, 'chrome.debugger installed');
  let evOk = true;
  try {
    scope.chrome.debugger.onEvent.addListener(() => {});
    scope.chrome.debugger.onDetach.addListener(() => {});
  } catch (_e) { evOk = false; }
  passAssert(evOk, 'onEvent/onDetach addListener callable (background.js:398 and :15597)');

  console.log('\n=== 4. shim semantics ===');
  let detachOk = false;
  try { await scope.chrome.debugger.detach({ tabId: 1 }); detachOk = true; } catch (_e) { /* */ }
  passAssert(detachOk, 'debugger.detach() RESOLVES');
  let code = null;
  try { await scope.chrome.debugger.attach({ tabId: 1 }, '1.3'); } catch (e) { code = e.code; }
  passAssert(code === 'capability_unavailable', 'debugger.attach() rejects capability_unavailable');
  passAssert(!scope.chrome.offscreen && !scope.chrome.sidePanel && !scope.chrome.search,
    'no stand-in for chrome.offscreen, chrome.sidePanel or chrome.search: their callers ask whether they exist');
  passAssert(typeof scope.chrome.system.memory.getInfo === 'function', 'system.memory shim present');

  console.log('\n=== 5. the MCP native transport is available to the bridge client ===');
  passAssert(typeof scope.FsbNativeBridgeSocket === 'function',
    'FsbNativeBridgeSocket defined by the preamble');
  passAssert(scope.FsbNativeFileReader && typeof scope.FsbNativeFileReader.readFile === 'function',
    'FsbNativeFileReader defined by the preamble (upload_file depends on it)');
  passAssert(!scope.chrome.runtime.__fsbLoopbackInstalled, 'provider loopback is absent');
  passAssert(typeof scope.FsbNativeFileReader.sendNative === 'function',
    'FsbNativeFileReader.sendNative: the one way to FSB\'s Mac app, which the microphone uses too');

  console.log('\n=== 6. the autopilot has what Chrome keeps in its offscreen document ===');
  passAssert(scope.FsbPortPair && typeof scope.FsbPortPair.create === 'function',
    'FsbPortPair defined by the preamble (ai/agent-loop-pi.js joins itself to the host with it)');
  passAssert(scope.FsbWorkerAwake && typeof scope.FsbWorkerAwake.create === 'function',
    'FsbWorkerAwake defined by the preamble (background.js builds its watch from it)');
  passAssert(JSON.stringify(loads) === '["dist/offscreen/pi-host.js"]',
    'the preamble loads the provider host, and nothing else (got ' + JSON.stringify(loads) + ')');
  passAssert(JSON.stringify(definedAtLoad) === '["FsbPlatform","FsbNativeBridgeSocket","FsbPortPair","FsbWorkerAwake"]',
    'after the adapter and the inlined modules');
  passAssert(preamble.trimEnd().split('\n').slice(-2)[0].startsWith('try { importScripts("dist/offscreen/pi-host.js"); } catch (e) {'),
    'as its last statement, inside a try');
  const out = path.dirname(BG);
  for (const file of ['dist/offscreen/pi-host.js', 'dist/pi/agent.js', 'ai/agent-loop-pi.js', 'ui/heads-up.html', 'ui/heads-up.js', 'ui/heads-up.css', 'content/heads-up.js']) {
    passAssert(fs.existsSync(path.join(out, file)), 'the build ships ' + file);
  }
  // Chrome's hidden page, replay's host that needs it, and the sources of the bundles.
  for (const file of ['offscreen/lattice-host.html', 'offscreen/lattice-host.js', 'dist/offscreen/lattice-host.js', 'pi']) {
    passAssert(!fs.existsSync(path.join(out, file)), 'the build leaves out ' + file);
  }
  // Of that page's folder the worker needs one file: the voice host, which
  // hears through FSB's Mac app in Safari (background.js loads it).
  passAssert(JSON.stringify(fs.readdirSync(path.join(out, 'offscreen'))) === '["voice-host.js"]',
    'of the offscreen folder the build ships the voice host and nothing else');
  // A bundle that fails to load must not take the worker with it: the MCP
  // tools still work, and a task says that the autopilot did not load.
  const broken = makeScope();
  let brokenThrew = null;
  try { evaluate(broken, () => { throw new Error('planted load failure'); }); } catch (e) { brokenThrew = e; }
  passAssert(brokenThrew === null, 'a host that fails to load does not stop the preamble');
  passAssert(broken.errors.some((line) => line.includes('Failed to load the autopilot provider host:') && line.includes('planted load failure')),
    'and the failure is logged with its reason');
  passAssert(!!broken.FsbNativeBridgeSocket && !!broken.FsbPortPair, 'with everything before it in place');

  console.log('\n=== 7. the Mac\'s microphone ===');
  passAssert(scope.FsbNativeMic && scope.FsbNativeMic.PORT === 'fsb-mic-test' && scope.FsbNativeMic.SAMPLE_RATE === 16000,
    'FsbNativeMic defined by the preamble');
  passAssert(scope.fsbNativeMic && typeof scope.fsbNativeMic.servePort === 'function' && typeof scope.fsbNativeMic.open === 'function',
    'fsbNativeMic, its one instance, is ready for background.js to hand the Control Panel\'s port to');
  passAssert(/if \(port\.name === 'fsb-mic-test'\) \{/.test(bg), 'background.js has the branch for that port');

  console.log('\n---');
  console.log('passed:', passed, 'failed:', failed);
  if (failed > 0) process.exit(1);
})().catch((e) => { console.error('TEST HARNESS ERROR:', e); process.exit(1); });
