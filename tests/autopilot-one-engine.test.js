'use strict';

/**
 * Pi is the autopilot's only engine: what background.js loads, the one
 * offscreen document behind it, the control panel's connection test, and that
 * no name of the code it replaced comes back.
 *
 *   node --test tests/autopilot-one-engine.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cutFunction } = require('./fixtures/loop-harness.js');
const { validatePublicLatticePin } = require('./helpers/lattice-public-pin.js');
const { readWorkerSource } = require('./helpers/worker-source.js');

const ROOT = path.join(__dirname, '..');
const EXTENSION = path.join(ROOT, 'extension');
const read = (rel) => fs.readFileSync(path.join(EXTENSION, rel), 'utf8');
const background = readWorkerSource();
const options = read('ui/options.js');
const count = (source, pattern) => (source.match(pattern) || []).length;

test('the worker loads each script once, and every one exists', () => {
  // The file itself: `background` has the parts put back in place of the lines that load them.
  const code = read('background.js').split('\n').filter((line) => !/^\s*\/\//.test(line)).join('\n');
  const loaded = [...code.matchAll(/importScripts\(([^)]*)\)/g)].flatMap((call) => [...call[1].matchAll(/'([^']+)'/g)].map((name) => name[1]));
  assert.ok(loaded.length > 200, `read ${loaded.length} loads`);
  assert.deepEqual(loaded.filter((file, at) => loaded.indexOf(file) !== at), [], 'none twice');
  assert.deepEqual(loaded.filter((file) => !fs.existsSync(path.join(EXTENSION, file))), [], 'none missing');
  const before = (first, second) => assert.ok(loaded.indexOf(first) >= 0 && loaded.indexOf(first) < loaded.indexOf(second), `${first} loads before ${second}`);
  before('utils/cdp-lease.js', 'utils/debugger-sessions.js');
  before('ai/universal-provider.js', 'ai/agent-loop-pi.js');
  before('ai/tool-definitions.js', 'ai/tool-executor.js');
  before('ai/tool-executor.js', 'ai/agent-loop-pi.js');
});

test('one offscreen document hosts the model calls and the replay services', () => {
  assert.equal(count(background, /chrome\.offscreen\.createDocument/g), 1);
  assert.equal(count(background, /url:\s*'offscreen\/lattice-host\.html'/g), 1);
  // USER_MEDIA is for the microphone of voice input (offscreen/voice-host.js).
  assert.equal(count(background, /reasons:\s*\['WORKERS', 'BLOBS', 'USER_MEDIA'\]/g), 1);
  const open = cutFunction(background, 'ensureLatticeOffscreen');
  assert.ok(open.indexOf('chrome.offscreen.hasDocument') >= 0 && open.indexOf('chrome.offscreen.hasDocument') < open.indexOf('createDocument('), 'it looks for an open one first');
  const page = read('offscreen/lattice-host.html');
  const scripts = [...page.matchAll(/<script[^>]* src="([^"]+)"/g)].map((tag) => path.posix.join('offscreen', tag[1]));
  assert.deepEqual(scripts.filter((file) => !fs.existsSync(path.join(EXTENSION, file))), [], 'every script of the page exists');
  assert.ok(scripts.includes('dist/offscreen/pi-host.js') && scripts.includes('dist/offscreen/lattice-host.js'));
  for (const file of ['offscreen/lattice-host.js', 'dist/offscreen/lattice-host.js']) {
    assert.equal(count(read(file), /lattice-provider-(?:execute|abort)|lattice-step-transition/g), 0, `${file} makes no provider call and signs no step`);
    assert.equal(count(read(file), /"lattice-replay-(?:seal|materialize|authorize|checkpoint)"/g), 4, `${file} answers the four replay requests`);
  }
  const pin = validatePublicLatticePin(ROOT);
  assert.ok(pin.ok, 'the public Lattice package is pinned: ' + (pin.errors || []).join('; '));
});

test('the control panel tests what is in the form', () => {
  const check = cutFunction(options, 'checkApiConnection');
  assert.match(check, /chrome\.runtime\.sendMessage\(\s*\{ action: 'test-connection', provider: provider, config: config \}/);
  assert.match(check, /elements\.apiKey\?\.value/, 'the key comes from the field, not from storage');
  assert.equal(count(check, /storage\.local\.get/g), 0);
  assert.match(background, /case 'test-connection':\s*handleTestConnection\(request\)/);
  assert.ok(count(cutFunction(options, 'saveSettings'), /\.trim\(\)/g) >= 9, 'saved keys, addresses and the model name are trimmed');
  // LM Studio is not tested on its own: that would load a model nobody asked for.
  assert.match(options, /discoveryResult = await setProviderSelection\([\s\S]*?settings\.modelProvider === ['"]lmstudio['"][\s\S]*?discoveryResult && discoveryResult\.ok && discoveryResult\.selectedModel[\s\S]*?checkApiConnection\(\);/,
    'on opening, a hosted provider is tested once its model list has loaded');
});

test('nothing of the engines before pi is left in the extension', () => {
  const RETIRED = ['FsbLoop', 'agent-loop-next', 'fsbLoopEngine', 'AIIntegration', 'ai-integration', 'UniversalProvider', 'parseCliResponse',
    'executeViaBridge', 'startAutomationLoop', 'sendLatticeStepTransition', 'MemoryExtractor', 'summarizeTask', 'lattice-test-connection'];
  const pattern = new RegExp('(?<![\\w$-])(?:' + RETIRED.join('|') + ')(?![\\w$-])');
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(EXTENSION, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, entry.name);
      if (rel === 'dist') continue;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(?:js|mjs|html|json)$/.test(entry.name)) {
        read(rel).split('\n').forEach((line, at) => { if (pattern.test(line)) found.push(`${rel}:${at + 1} ${line.trim().slice(0, 100)}`); });
      }
    }
  };
  walk('.');
  // The two settings that once picked a loop are deleted on install and update.
  const cleanup = "'fsbLoopEngine', 'fsbLoopDriver',";
  assert.deepEqual(found.filter((line) => !line.endsWith(cleanup)), []);
  assert.equal(found.length, 1, 'the clean-up itself is still there');
});
