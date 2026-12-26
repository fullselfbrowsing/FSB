'use strict';

/**
 * What the bar keeps: the messages of each conversation
 * (utils/conversation-log.js) and the conversation each tab is in
 * (utils/tab-conversations.js).
 *
 * Run: node tests/heads-up-stores.test.js
 */

const assert = require('assert');
const Log = require('../extension/utils/conversation-log.js');
const Tabs = require('../extension/utils/tab-conversations.js');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const say = (content, over) => Object.assign({ role: 'user', content, timestamp: 1, kind: 'text' }, over);

test('both keep the keys and shape the side panel stored under', () => {
  assert.deepStrictEqual([Log.STORAGE_KEY, Tabs.STORAGE_KEY], ['fsbConversationMessages', 'fsbSidepanelTabConversations']);
  assert.deepStrictEqual(Log.emptyEnvelope(), { v: 1, byConv: {}, lru: [] });
  assert.deepStrictEqual(Tabs.emptyEnvelope(), { v: 1, byTab: {}, lru: [] });
});

test('messages come back in the order they were said', () => {
  const env = Log.emptyEnvelope();
  Log.appendMessage(env, 'a', say('first', { timestamp: 100 }));
  Log.appendMessage(env, 'a', say('second', { timestamp: 200 }));
  Log.appendMessage(env, 'a', say('third', { timestamp: 300 }));
  assert.deepStrictEqual(Log.getMessages(env, 'a').map((m) => m.content), ['first', 'second', 'third']);
  assert.deepStrictEqual(Log.getMessages(env, 'nobody'), []);
});

test('fifty conversations are kept, the one used longest ago goes first', () => {
  const env = Log.emptyEnvelope();
  for (let i = 0; i < 50; i += 1) Log.appendMessage(env, 'c' + i, say('m' + i));
  Log.appendMessage(env, 'c0', say('again'));
  Log.appendMessage(env, 'c50', say('one more'));
  assert.strictEqual(env.lru.length, 50);
  assert.deepStrictEqual([env.lru[0], !!env.byConv.c0, env.byConv.c1], ['c50', true, undefined]);
});

test('a run\'s last message is found by its session', () => {
  const env = Log.emptyEnvelope();
  Log.appendMessage(env, 'a', say('working', { role: 'assistant', sessionId: 's1' }));
  assert.strictEqual(Log.hasTerminalForSession(env, 'a', 's1'), false);
  Log.appendMessage(env, 'a', say('done', { role: 'assistant', sessionId: 's1', terminal: true }));
  assert.deepStrictEqual(['s1', 's2', ''].map((id) => Log.hasTerminalForSession(env, 'a', id)), [true, false, false]);
});

test('how the last task ended is kept until the next one', () => {
  const env = Log.emptyEnvelope();
  assert.strictEqual(Log.setOutcome(env, 'a', 'done'), false, 'a conversation with no messages has no outcome');
  Log.appendMessage(env, 'a', say('tidy'));
  assert.strictEqual(Log.getOutcome(env, 'a'), null, 'nor does one whose task still runs');
  assert.strictEqual(Log.setOutcome(env, 'a', 'failed'), true);
  Log.appendMessage(env, 'a', say('It broke', { role: 'assistant' }));
  assert.deepStrictEqual([Log.getOutcome(env, 'a'), Log.isValidEnvelope(env)], ['failed', true]);
  assert.deepStrictEqual([Log.setOutcome(env, 'a', 'great'), Log.getOutcome(env, 'a')], [false, 'failed'], 'only the outcomes it knows');
  env.byConv.a.outcome = 'great';
  assert.strictEqual(Log.getOutcome(env, 'a'), null, 'a stored one as well');
  Log.setOutcome(env, 'a', 'stopped');
  Log.appendMessage(env, 'a', say('again'));
  assert.ok(!('outcome' in env.byConv.a), 'a new task clears it');
});

test('dropping a conversation twice is fine', () => {
  const env = Log.emptyEnvelope();
  Log.appendMessage(env, 'a', say('hi'));
  Log.dropConversationMessages(env, 'a');
  Log.dropConversationMessages(env, 'a');
  assert.deepStrictEqual(env, Log.emptyEnvelope());
});

function slowArea(data) {
  const wait = () => new Promise((resolve) => setImmediate(resolve));
  const area = {
    data,
    writes: 0,
    async get(key) { const value = structuredClone(area.data[key]); await wait(); return value === undefined ? {} : { [key]: value }; },
    async set(next) { await wait(); area.writes += 1; Object.assign(area.data, structuredClone(next)); }
  };
  return area;
}

test('two updates at once keep both messages', async () => {
  const area = slowArea({});
  await Promise.all(['one', 'two', 'three'].map((text) => Log.update(area, (env) => { Log.appendMessage(env, 'a', say(text)); })));
  assert.deepStrictEqual(Log.getMessages(area.data[Log.STORAGE_KEY], 'a').map((m) => m.content), ['one', 'two', 'three']);
});

test('an update can decline to write, and a failing one does not stop the next', async () => {
  const area = slowArea({ [Log.STORAGE_KEY]: 'not an envelope' });
  await Log.update(area, () => false);
  assert.strictEqual(area.writes, 0);
  await assert.rejects(Log.update(area, () => { throw new Error('boom'); }), /boom/);
  await Log.update(area, (env) => { Log.appendMessage(env, 'a', say('kept')); });
  assert.deepStrictEqual(Log.getMessages(area.data[Log.STORAGE_KEY], 'a').map((m) => m.content), ['kept']);
});

test('a tab gets one conversation and keeps it', () => {
  const env = Tabs.emptyEnvelope();
  const id = Tabs.ensureTabConversation(env, 42);
  assert.match(id, /^conv_/);
  assert.strictEqual(Tabs.ensureTabConversation(env, 42), id);
  assert.strictEqual(Tabs.getTabConversation(env, 7), null);
  Tabs.ensureTabConversation(env, 99);
  assert.deepStrictEqual([Tabs.getTabConversation(env, 42), env.lru], [id, ['99', '42']], 'looking does not count as use');
});

test('fifty tabs are kept', () => {
  const env = Tabs.emptyEnvelope();
  for (let tab = 1; tab <= 51; tab += 1) Tabs.ensureTabConversation(env, tab);
  assert.deepStrictEqual([Object.keys(env.byTab).length, env.lru.length, env.byTab[1], !!env.byTab[51]], [50, 50, undefined, true]);
});

test('dropping a tab twice is fine', () => {
  const env = Tabs.emptyEnvelope();
  Tabs.ensureTabConversation(env, 42);
  Tabs.dropTabConversation(env, 42);
  Tabs.dropTabConversation(env, 42);
  assert.deepStrictEqual(env, Tabs.emptyEnvelope());
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  PASS', name); } catch (error) { failed += 1; console.error('  FAIL', name, '\n', error); }
  }
  console.log(`heads-up-stores: ${tests.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
