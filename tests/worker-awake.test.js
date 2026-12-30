/**
 * Safari's watch over what keeps its worker loaded (extension/utils/worker-awake.js).
 *
 * Safari unloads an extension's worker thirty seconds after its last event,
 * unless a page holds a port to it that the worker wrote to within two
 * minutes. FSB's pages hold such ports and the worker writes to each every
 * three seconds, so a task's worker stays for as long as one of those pages
 * does. This module looks after the case where none is left.
 *
 * Locks:
 *   1. it looks only while something holds the worker, at once and then every 20 s;
 *   2. with no page left it puts FSB's scripts into the tabs at work;
 *   3. it logs the loss once and the return once, never a hold that was never lost;
 *   4. a second holder keeps it going, and the last release ends it;
 *   5. the worker wires it to its page ports, its running tasks and its keep-alive.
 *
 * Run: node tests/worker-awake.test.js
 */

'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'extension', 'utils', 'worker-awake.js');
const settle = async () => { for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

function load() {
  const realm = {};
  vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), realm, { filename: 'utils/worker-awake.js' });
  return realm.FsbWorkerAwake;
}

/** A worker's world: how many pages hold a port, which tabs work, and what an injection does. */
function world(start) {
  const w = Object.assign({ pages: 1, tabs: [7], logs: [], injected: [], ticks: [], cleared: [], onInject: null }, start);
  w.awake = load().create({
    pages: () => w.pages,
    tabs: () => w.tabs.slice(),
    inject: async (tabId) => { w.injected.push(tabId); if (w.onInject) return w.onInject(tabId); return undefined; },
    log: (message, data) => w.logs.push([message, JSON.parse(JSON.stringify(data))]),
    setInterval: (fn, ms) => { const tick = { fn, ms }; w.ticks.push(tick); return tick; },
    clearInterval: (tick) => w.cleared.push(tick)
  });
  /** The 20 s tick. */
  w.tick = async () => { w.ticks[w.ticks.length - 1].fn(); await settle(); };
  return w;
}

test('nothing is looked at until something holds the worker, then at once and every twenty seconds', async () => {
  assert.equal(load().EVERY_MS, 20000, 'well inside the thirty seconds Safari gives an idle worker');
  const w = world({ pages: 0 });
  await settle();
  assert.deepEqual([w.ticks.length, w.injected, w.logs, w.awake.holding()], [0, [], [], false]);
  w.pages = 1;
  w.awake.hold('task');
  await settle();
  assert.deepEqual([w.ticks.map((tick) => tick.ms), w.awake.holding()], [[20000], true]);
  assert.deepEqual([w.injected, w.logs], [[], []], 'a page holds the worker: nothing to do and nothing to say');
  await w.tick();
  await w.tick();
  assert.deepEqual([w.injected, w.logs], [[], []]);
});

test('with no page left, FSB\'s scripts go into the tabs at work, and the loss and the return are logged once each', async () => {
  const w = world({ tabs: [7, 9] });
  w.awake.hold('task');
  await settle();
  // The task's tab went to a page that has no scripts of FSB's yet.
  w.pages = 0;
  w.onInject = (tabId) => { if (tabId === 9) w.pages = 1; };
  await w.tick();
  assert.deepEqual(w.injected, [7, 9], 'every tab at work, in order');
  assert.deepEqual(w.logs, [
    ['No page holds the worker: Safari may unload it', { reasons: ['task'] }],
    ['A page holds the worker again', { pages: 1 }]
  ]);
  await w.tick();
  assert.deepEqual([w.injected.length, w.logs.length], [2, 2], 'held again: no more injections, no more lines');
});

test('a page FSB cannot run in is tried again at every look, and said once', async () => {
  const w = world({ pages: 0 });
  w.onInject = () => { throw new Error('Cannot access contents of the page'); };
  w.awake.hold('task');
  await settle();
  assert.deepEqual(w.injected, [7]);
  assert.deepEqual(w.logs, [['No page holds the worker: Safari may unload it', { reasons: ['task'] }]]);
  assert.equal(await w.awake.look(), false, 'look() says whether a page holds the worker');
  await w.tick();
  assert.deepEqual([w.injected, w.logs.length], [[7, 7, 7], 1], 'one line for the whole stretch');
  // The user goes to a page FSB can run in.
  w.onInject = () => { w.pages = 2; };
  await w.tick();
  assert.deepEqual(w.logs[1], ['A page holds the worker again', { pages: 2 }]);
  assert.equal(await w.awake.look(), true);
});

test('a hold that starts without a page says so, and the first page is not called a return', async () => {
  const w = world({ pages: 0, tabs: [] });
  w.awake.hold('task');
  await settle();
  assert.deepEqual(w.logs, [['No page holds the worker: Safari may unload it', { reasons: ['task'] }]]);
  const fresh = world({ pages: 3 });
  fresh.awake.hold('task');
  await settle();
  assert.deepEqual(fresh.logs, [], 'held from the start: nothing came back');
});

test('one look at a time: a tick during a slow injection does not start a second', async () => {
  const w = world({ pages: 0 });
  let finish;
  w.onInject = () => new Promise((resolve) => { finish = resolve; });
  w.awake.hold('task');
  await settle();
  const again = w.awake.look();
  w.ticks[0].fn();
  await settle();
  assert.deepEqual(w.injected, [7], 'still the one injection');
  w.pages = 1;
  finish();
  assert.equal(await again, true);
  await settle();
  assert.deepEqual(w.logs.map((entry) => entry[0]), ['No page holds the worker: Safari may unload it', 'A page holds the worker again']);
});

test('a second holder keeps it going, and the last release ends it', async () => {
  const w = world({ pages: 0, tabs: [] });
  w.awake.hold('task');
  w.awake.hold('task');
  w.awake.hold('mic');
  await settle();
  assert.equal(w.ticks.length, 1, 'one timer, however many holders');
  w.awake.release('task');
  assert.deepEqual([w.awake.holding(), w.cleared.length], [true, 0], 'the microphone still needs the worker');
  w.awake.release('unknown');
  assert.equal(w.cleared.length, 0);
  w.awake.release('mic');
  assert.deepEqual([w.awake.holding(), w.cleared.length, w.cleared[0] === w.ticks[0]], [false, 1, true]);
  w.awake.release('mic');
  assert.equal(w.cleared.length, 1, 'a release with nothing held does nothing');
  // The next task starts afresh: a worker without a page is said again.
  w.awake.hold('task');
  await settle();
  assert.equal(w.ticks.length, 2);
  assert.deepEqual(w.logs.map((entry) => entry[1].reasons), [['task'], ['task']], 'each line names what held the worker when the look began');
  // Two holders at the time of a loss are both named.
  const both = world({ pages: 1, tabs: [] });
  both.awake.hold('task');
  both.awake.hold('mic');
  await settle();
  both.pages = 0;
  await both.tick();
  assert.deepEqual(both.logs, [['No page holds the worker: Safari may unload it', { reasons: ['task', 'mic'] }]]);
});

test('the worker wires it to its page ports, its running tasks and its keep-alive', () => {
  const background = readWorkerSource();
  const at = background.indexOf('if (globalThis.FsbWorkerAwake) {');
  assert.ok(at > 0, 'only where the module is loaded');
  const wiring = background.slice(at, background.indexOf('\n}\n', at));
  assert.match(wiring, /pages: \(\) => contentScriptPorts\.size,/, 'the pages that hold a port');
  assert.match(wiring, /\['running', 'replaying'\]\.includes\(session\.status\) && Number\.isInteger\(session\.tabId\)/, 'the tabs of tasks at work');
  assert.match(wiring, /inject: \(tabId\) => ensureContentScriptInjected\(tabId, 1\),/, 'one attempt at each look');
  const cut = (name) => { const from = background.indexOf('function ' + name + '() {'); return background.slice(from, background.indexOf('\n}\n', from)); };
  assert.match(cut('startKeepAlive'), /globalThis\.fsbWorkerAwake\?\.hold\('task'\);\n  if \(keepAliveInterval\) return;/, 'held from the first task on, also when the keep-alive already runs');
  assert.match(cut('stopKeepAlive'), /globalThis\.fsbWorkerAwake\?\.release\('task'\);/);
  // What the hold rests on: every page's port is written to well within WebKit's two minutes.
  assert.match(background, /portInfo\.port\.postMessage\(\{ type: 'heartbeat', timestamp: Date\.now\(\) \}\);/);
  assert.match(fs.readFileSync(path.join(ROOT, 'extension', 'content', 'lifecycle.js'), 'utf8'), /chrome\.runtime\.connect\(\{ name: 'content-script' \}\)/);
  // Chrome's worker never loads the module.
  assert.ok(!/importScripts\([^)]*worker-awake/.test(background));
  assert.match(fs.readFileSync(path.join(ROOT, 'scripts', 'build-safari.mjs'), 'utf8'), /path: 'utils\/worker-awake\.js',/);
});
