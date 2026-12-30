/**
 * Two ends of a port inside one worker (extension/utils/port-pair.js).
 *
 * Safari's worker holds the autopilot's provider host itself, and the loop
 * reaches it through a pair made here in place of a chrome.runtime port. The
 * code on both sides was written for a runtime port, so the pair has to behave
 * as one does. That behaviour is what this locks:
 *
 *   1. a message arrives as a JSON copy, a turn later and in order;
 *   2. those posted just before a disconnect still arrive, then the other end
 *      hears onDisconnect, once;
 *   3. an end that disconnected hears nothing more and cannot post;
 *   4. listeners are a runtime port's: add, remove, has, and one that throws
 *      does not keep the message from the next.
 *
 * Run: node tests/port-pair.test.js
 */

'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'extension', 'utils', 'port-pair.js');
const turn = () => new Promise((resolve) => setImmediate(resolve));

// Loaded as Safari's worker has it: a classic script that sets one global.
function load() {
  const realm = { console: { error: () => {} } };
  vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), realm, { filename: 'utils/port-pair.js' });
  return realm;
}
const pair = (name) => load().FsbPortPair.create(name);
const plain = (value) => JSON.parse(JSON.stringify(value));

test('the file sets one global, and each end is a port by the given name', () => {
  const realm = load();
  assert.deepEqual(Object.keys(realm).sort(), ['FsbPortPair', 'console']);
  assert.deepEqual(Object.keys(realm.FsbPortPair), ['create']);
  assert.ok(Object.isFrozen(realm.FsbPortPair));
  const [a, b] = realm.FsbPortPair.create('fsb-pi');
  assert.notEqual(a, b);
  for (const end of [a, b]) {
    assert.equal(end.name, 'fsb-pi');
    assert.deepEqual([typeof end.postMessage, typeof end.disconnect], ['function', 'function']);
    for (const event of [end.onMessage, end.onDisconnect]) {
      assert.deepEqual([typeof event.addListener, typeof event.removeListener, typeof event.hasListener], ['function', 'function', 'function']);
    }
    // The host tells its own worker from a page by the sender (offscreen/pi-host.js install).
    // A pair never goes through that check: it has no sender to claim.
    assert.equal(end.sender, undefined);
  }
  assert.equal(realm.FsbPortPair.create().at(0).name, '', 'a pair without a name has an empty one');
});

test('a message arrives at the other end only, a turn later, in order, as a copy', async () => {
  const [a, b] = pair('p');
  const heard = { a: [], b: [] };
  a.onMessage.addListener((message, port) => heard.a.push([message, port === a]));
  b.onMessage.addListener((message, port) => heard.b.push([message, port === b]));
  const sent = { type: 'stream', nested: { list: [1, 2] }, dropped: undefined, fn: () => 1, when: new Date(0) };
  a.postMessage(sent);
  a.postMessage('second');
  a.postMessage(3);
  assert.deepEqual(heard, { a: [], b: [] }, 'nothing is heard in the same turn');
  sent.nested.list.push(99);   // a change after the post does not reach the other end
  await turn();
  assert.deepEqual(heard.a, [], 'the sender does not hear itself');
  assert.equal(heard.b.length, 3);
  assert.deepEqual(plain(heard.b.map((one) => one[0])), [{ type: 'stream', nested: { list: [1, 2] }, when: '1970-01-01T00:00:00.000Z' }, 'second', 3],
    'what JSON cannot hold does not arrive, as with a runtime port');
  assert.ok(heard.b.every((one) => one[1] === true), 'a listener gets the message and its own end');
  b.postMessage({ type: 'answer' });
  await turn();
  assert.deepEqual(plain(heard.a), [[{ type: 'answer' }, true]], 'and it works the other way round');
  assert.throws(() => { const loop = {}; loop.self = loop; a.postMessage(loop); }, /circular/i, 'what cannot be copied is the sender\'s error');
  a.postMessage(undefined);
  await turn();
  assert.equal(heard.b.length, 4, 'undefined goes through as it is');
  assert.equal(heard.b[3][0], undefined);
});

test('messages posted just before a disconnect arrive, then the other end hears it once', async () => {
  const [a, b] = pair('p');
  const log = [];
  b.onMessage.addListener((message) => log.push(message));
  b.onDisconnect.addListener((port) => log.push(port === b ? 'disconnected' : 'wrong end'));
  a.onDisconnect.addListener(() => log.push('the end that left heard its own disconnect'));
  a.postMessage('last words');
  a.postMessage('really last');
  a.disconnect();
  assert.equal(a.closed, true);
  assert.equal(b.closed, false, 'the other end learns of it a turn later');
  await turn();
  assert.deepEqual(log, ['last words', 'really last', 'disconnected']);
  assert.equal(b.closed, true);
  a.disconnect();
  b.disconnect();
  await turn();
  assert.deepEqual(log, ['last words', 'really last', 'disconnected'], 'a second disconnect, from either end, says nothing');
});

test('an end that disconnected hears nothing more, and neither end can post', async () => {
  const [a, b] = pair('p');
  const heard = [];
  a.onMessage.addListener((message) => heard.push(message));
  b.postMessage('on its way');
  a.disconnect();   // before the message was delivered
  await turn();
  assert.deepEqual(heard, [], 'a message still on its way is not delivered to an end that left');
  assert.throws(() => a.postMessage('x'), /Attempting to use a disconnected port object/, 'Chrome\'s own words, which callers already catch');
  assert.throws(() => b.postMessage('x'), /Attempting to use a disconnected port object/, 'the end that was left cannot post either');

  // Both ends leave in the same turn: neither hears the other.
  const [c, d] = pair('p');
  let told = 0;
  c.onDisconnect.addListener(() => { told += 1; });
  d.onDisconnect.addListener(() => { told += 1; });
  c.disconnect();
  d.disconnect();
  await turn();
  assert.equal(told, 0);
});

test('listeners are added once, removed, and one that throws does not stop the next', async () => {
  const errors = [];
  const realm = { console: { error: (...args) => errors.push(args) } };
  vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), realm);
  const [a, b] = realm.FsbPortPair.create('p');
  const heard = [];
  const first = (message) => heard.push('first:' + message);
  const second = (message) => heard.push('second:' + message);
  b.onMessage.addListener(first);
  b.onMessage.addListener(first);   // the same function twice is one listener
  b.onMessage.addListener(() => { throw new Error('a listener of its own'); });
  b.onMessage.addListener(second);
  b.onMessage.addListener('not a function');
  assert.deepEqual([b.onMessage.hasListener(first), b.onMessage.hasListener(() => {})], [true, false]);
  a.postMessage('one');
  await turn();
  assert.deepEqual(heard, ['first:one', 'second:one']);
  assert.equal(errors.length, 1, 'the failure is logged');
  b.onMessage.removeListener(first);
  assert.equal(b.onMessage.hasListener(first), false);
  // A listener removed while a message is being delivered still gets that message, and no later one.
  b.onMessage.addListener(function once(message) { heard.push('once:' + message); b.onMessage.removeListener(once); });
  a.postMessage('two');
  a.postMessage('three');
  await turn();
  assert.deepEqual(heard.slice(2), ['second:two', 'once:two', 'second:three']);
});

test('two pairs do not hear each other', async () => {
  const realm = load();
  const [a1, b1] = realm.FsbPortPair.create('fsb-pi');
  const [a2, b2] = realm.FsbPortPair.create('fsb-pi');
  const heard = [];
  b1.onMessage.addListener((message) => heard.push('1:' + message));
  b2.onMessage.addListener((message) => heard.push('2:' + message));
  a1.postMessage('x');
  a2.postMessage('y');
  a1.disconnect();
  await turn();
  assert.deepEqual(heard, ['1:x', '2:y']);
  assert.deepEqual([b1.closed, b2.closed, a2.closed], [true, false, false], 'one call\'s port closing leaves the next call\'s open');
});

test('only Safari\'s worker gets the file', () => {
  const build = fs.readFileSync(path.join(ROOT, 'scripts', 'build-safari.mjs'), 'utf8');
  assert.match(build, /path: 'utils\/port-pair\.js',/, 'the Safari build inlines it into the worker');
  for (const file of ['background.js', 'ui/control_panel.html', 'ui/heads-up.html', 'offscreen/lattice-host.html', 'manifest.json']) {
    const text = file === 'background.js' ? readWorkerSource() : fs.readFileSync(path.join(ROOT, 'extension', file), 'utf8');
    assert.ok(!text.includes('port-pair'), file + ' does not load it');
  }
  // As a module, for the suites that need a pair: the same object.
  const api = require(FILE);
  assert.equal(typeof api.create, 'function');
  delete globalThis.FsbPortPair;
});
