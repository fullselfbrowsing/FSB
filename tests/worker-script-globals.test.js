'use strict';

/**
 * The service worker's classic scripts share one global scope.
 *
 * background.js loads its helpers with importScripts, as classic scripts.
 * In that one scope a later top-level function of the same name silently
 * replaces an earlier one, and a second top-level const, let or class of
 * the same name stops the later file from loading at all. Node's require
 * gives every file its own scope, so the other suites never see either.
 *
 *   1. No two files the worker loads declare the same top-level name,
 *      apart from the test seams listed below, which behave the same in
 *      both files.
 *   2. ws/mcp-tool-dispatcher.js and ai/tool-executor.js, loaded into one
 *      scope in the worker's order, still answer as each expects: MCP's
 *      screenshot refusal while FSB's vault sheet asks carries errorCode at
 *      the top level (the server reads it there to advise the agent), and
 *      autopilot's carries it in result. Both files once declared
 *      vaultSheetRefusal, and the executor's shape reached MCP.
 *
 * Run: node tests/worker-script-globals.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed += 1;
    console.log('  PASS:', msg);
  } else {
    failed += 1;
    console.error('  FAIL:', msg);
  }
}

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
// The file itself, not tests/helpers/worker-source.js: the lines that load the
// parts in extension/background/ are among those this test follows.
const BACKGROUND = read('extension/background.js');

// Every file background.js loads, in load order, background.js first.
function workerFiles() {
  const files = ['background.js'];
  const calls = /importScripts\(([^)]*)\)/g;
  let call;
  while ((call = calls.exec(BACKGROUND))) {
    const names = call[1].match(/'([^']+\.js)'/g) || [];
    for (const quoted of names) {
      const name = quoted.slice(1, -1);
      if (!files.includes(name)) files.push(name);
    }
  }
  return files;
}

// Top-level declarations: those written at the start of a line, as every
// file here writes them (anything nested is indented).
function topLevelNames(source) {
  const names = [];
  const pattern = /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(|^class\s+([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*[=;]/gm;
  let match;
  while ((match = pattern.exec(source))) {
    names.push(match[1] || match[2] || match[3]);
  }
  return names;
}

// Test seams that two telemetry files each keep, with the same behaviour:
// whichever loads last wins, and both read chrome.storage.local unless a
// Node test injects a fake into its own copy.
const SAME_IN_BOTH = {
  _storageShim: ['utils/mcp-metrics-recorder.js', 'utils/telemetry-collector.js'],
  _setStorageShim: ['utils/mcp-metrics-recorder.js', 'utils/telemetry-collector.js'],
  _resolveStorage: ['utils/mcp-metrics-recorder.js', 'utils/telemetry-collector.js'],
};

function checkNames() {
  console.log('\n--- one name, one file ---');
  const files = workerFiles();
  check(files.includes('ws/mcp-tool-dispatcher.js') && files.includes('ai/tool-executor.js')
      && files.indexOf('ws/mcp-tool-dispatcher.js') < files.indexOf('ai/tool-executor.js'),
    'the worker loads the MCP dispatcher, then the autopilot executor');
  const missing = files.filter((rel) => !fs.existsSync(path.join(ROOT, 'extension', rel)));
  check(missing.length === 0, 'every file the worker loads exists' + (missing.length ? ': ' + missing.join(', ') : ''));

  const declaredIn = new Map();
  for (const rel of files) {
    const file = path.join(ROOT, 'extension', rel);
    if (!fs.existsSync(file)) continue;
    for (const name of new Set(topLevelNames(fs.readFileSync(file, 'utf8')))) {
      if (!declaredIn.has(name)) declaredIn.set(name, []);
      declaredIn.get(name).push(rel);
    }
  }
  // About 870 names, since the side panel's code (decision 0054) and the first autopilot loop left.
  check(declaredIn.size > 800, 'the scan sees the worker\'s declarations (' + declaredIn.size + ' names)');
  const clashes = [];
  for (const [name, where] of declaredIn) {
    if (where.length < 2) continue;
    const allowed = SAME_IN_BOTH[name];
    if (allowed && JSON.stringify(allowed) === JSON.stringify(where)) continue;
    clashes.push(name + ' (' + where.join(', ') + ')');
  }
  check(clashes.length === 0, 'no top-level name is declared by two worker files'
    + (clashes.length ? ': ' + clashes.join('; ') : ''));
  const stale = Object.keys(SAME_IN_BOTH).filter((name) => !declaredIn.has(name) || declaredIn.get(name).length < 2);
  check(stale.length === 0, 'every listed exception is still declared twice' + (stale.length ? ': ' + stale.join(', ') : ''));
  check(declaredIn.get('vaultSheetRefusal').join() === 'ws/mcp-tool-dispatcher.js'
      && declaredIn.get('autopilotSheetRefusal').join() === 'ai/tool-executor.js',
    'MCP\'s sheet refusal and autopilot\'s have names of their own');
}

async function checkOneScope() {
  console.log('\n--- the dispatcher and the executor in one scope ---');
  const TAB = 41;
  const refusal = {
    success: false,
    errorCode: 'vault_sheet_open',
    error: 'FSB is asking the user something on this tab; capture_screenshot waits until they answer',
  };
  let captures = 0;
  const context = {
    console,
    URL,
    setTimeout,
    clearTimeout,
    chrome: {
      runtime: { id: 'fsb-test', sendMessage: async () => undefined, onMessage: { addListener() {} } },
      storage: {
        local: { get(_keys, callback) { if (typeof callback === 'function') callback({}); return Promise.resolve({}); } },
        onChanged: { addListener() {} },
      },
      tabs: { async get(tabId) { return { id: tabId, url: 'https://example.com/login' }; }, async query() { return []; }, async sendMessage() { return { success: true }; } },
    },
    fsbVaultFill: { sheetGuard: (tabId) => (tabId === TAB ? Object.assign({}, refusal) : null) },
    resolveAgentTabOrError: async () => ({ tabId: TAB, ownershipToken: null, skipGate: true }),
    FsbScreenshotCapture: { async capture() { captures += 1; return { success: true, image_data: 'x', metadata: {} }; } },
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  for (const rel of ['ai/tool-definitions.js', 'ws/mcp-tool-dispatcher.js', 'ai/tool-executor.js']) {
    vm.runInContext(read('extension/' + rel), context, { filename: 'extension/' + rel });
  }
  check(typeof context.dispatchMcpMessageRoute === 'function' && typeof context.executeTool === 'function'
      && typeof context.vaultSheetRefusal === 'function' && typeof context.autopilotSheetRefusal === 'function',
  'both files load into one scope, each with its own refusal');

  const shot = JSON.parse(JSON.stringify(await context.dispatchMcpMessageRoute({
    type: 'mcp:capture-screenshot',
    payload: { agentId: 'agent-1' },
  })));
  check(shot.success === false && shot.errorCode === 'vault_sheet_open' && captures === 0,
    'MCP\'s screenshot while the sheet asks is refused with errorCode vault_sheet_open at the top level');
  check(!('result' in shot) && !('hadEffect' in shot) && /capture_screenshot waits until they answer/.test(shot.error),
    'in the dispatcher\'s own shape, not autopilot\'s');

  const autopilot = JSON.parse(JSON.stringify(await context.executeTool('capture_screenshot', {}, TAB, {
    cdpHandler: async () => ({ success: true }),
  })));
  check(autopilot.success === false && autopilot.hadEffect === false && autopilot.result
      && autopilot.result.errorCode === 'vault_sheet_open',
    'autopilot\'s screenshot is refused in autopilot\'s shape, errorCode in result');
}

let finished = false;
process.on('exit', (code) => {
  if (finished || code !== 0) return;
  console.error('  FAIL: the run stopped before its last check');
  process.exitCode = 1;
});

async function run() {
  checkNames();
  await checkOneScope();
  finished = true;
  console.log(`\nworker-script-globals: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
