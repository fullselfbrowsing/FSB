'use strict';

/**
 * The saved histories of the pi engine (extension/ai/loop-session-store.js):
 * what is kept, the cap on conversations and on size, and the link to the
 * side panel's conversation log. Each check runs on the in-memory backend and
 * on the IndexedDB backend, here against a small IndexedDB made for this test
 * (the parts the store uses: open, upgrade, one object store, get, put,
 * delete, transactions that commit asynchronously).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// FSB_PI_FAULT is set by tests/tools/agent-loop-pi-faults.js: the store then
// loads with that fault planted in its source.
const fault = process.env.FSB_PI_FAULT ? require('./tools/agent-loop-pi-faults.js').overridesFor(process.env.FSB_PI_FAULT) : null;
const Store = fault ? loadWith(fault) : require('../extension/ai/loop-session-store.js');

function loadWith(overrides) {
  const rel = 'ai/loop-session-store.js';
  const file = path.join(__dirname, '..', 'extension', rel);
  const source = fs.readFileSync(file, 'utf8');
  const module = { exports: {} };
  const wrapper = vm.runInThisContext('(function (module, exports) {' + (overrides[rel] ? overrides[rel](source) : source) + '\n})', { filename: file });
  wrapper(module, module.exports);
  return module.exports;
}

let passed = 0;
let failed = 0;
function check(condition, message) {
  if (condition) passed += 1;
  else { failed += 1; process.stdout.write('  FAIL: ' + message + '\n'); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- a small IndexedDB ------------------------------------------------------
function fakeIndexedDB() {
  const databases = new Map();
  const later = (fn) => setTimeout(fn, 0);
  const stats = { opens: 0, transactions: 0 };
  function request(fill) {
    const r = { onsuccess: null, onerror: null, result: undefined, error: null };
    later(() => { try { r.result = fill(); if (r.onsuccess) r.onsuccess(); } catch (error) { r.error = error; if (r.onerror) r.onerror(); } });
    return r;
  }
  function database(entry) {
    return {
      objectStoreNames: { contains: (name) => entry.stores.has(name) },
      createObjectStore: (name, options) => { entry.stores.set(name, { keyPath: options.keyPath, rows: new Map() }); },
      transaction: (name, mode) => {
        stats.transactions += 1;
        const store = entry.stores.get(name);
        const staged = new Map(store.rows);
        let open = 0;
        const tx = { oncomplete: null, onabort: null, onerror: null, error: null };
        const track = (fill, write) => {
          if (write && mode !== 'readwrite') throw new Error('ReadOnlyError');
          open += 1;
          const r = request(fill);
          later(() => later(() => { open -= 1; if (open === 0) later(commit); }));
          return r;
        };
        let committed = false;
        const commit = () => { if (committed || open > 0) return; committed = true; store.rows = staged; if (tx.oncomplete) tx.oncomplete(); };
        tx.objectStore = () => ({
          get: (key) => track(() => (staged.has(key) ? JSON.parse(JSON.stringify(staged.get(key))) : undefined)),
          put: (value) => track(() => { staged.set(value[store.keyPath], JSON.parse(JSON.stringify(value))); return value[store.keyPath]; }, true),
          delete: (key) => track(() => { staged.delete(key); }, true)
        });
        return tx;
      },
      close: () => {}
    };
  }
  return {
    stats,
    open(name, version) {
      stats.opens += 1;
      const r = { onsuccess: null, onerror: null, onupgradeneeded: null, result: null, transaction: null };
      later(() => {
        let entry = databases.get(name);
        const upgrade = !entry || entry.version < version;
        if (!entry) { entry = { version, stores: new Map() }; databases.set(name, entry); }
        r.result = database(entry);
        if (upgrade) { entry.version = version; if (r.onupgradeneeded) r.onupgradeneeded(); }
        if (r.onsuccess) r.onsuccess();
      });
      return r;
    }
  };
}

// ---- histories ---------------------------------------------------------------
const user = (text) => ({ role: 'user', content: [{ type: 'text', text }], timestamp: 1 });
const reply = (text, calls) => ({ role: 'assistant', content: [].concat(text ? [{ type: 'text', text }] : [], (calls || []).map((id) => ({ type: 'toolCall', id, name: 'click', arguments: { selector: '#' + id } }))), stopReason: calls && calls.length ? 'toolUse' : 'stop', usage: {}, timestamp: 1 });
const result = (id, extra) => ({ role: 'toolResult', toolCallId: id, toolName: 'click', content: [{ type: 'text', text: 'ok' }].concat(extra || []), isError: false, timestamp: 1 });
const IMAGE = { type: 'image', data: 'QUJDRA==', mimeType: 'image/png' };
const run = (task, n) => [user('Task: ' + task), reply('', ['c' + n]), result('c' + n), reply('', ['d' + n]), result('d' + n), user('Note: something'), reply('Done ' + n)];

async function scenarios(kind) {
  const factory = kind === 'indexeddb' ? fakeIndexedDB() : null;
  Store.useBackend(kind, factory);
  const label = (text) => '[' + kind + '] ' + text;
  check(Store.backend === kind, label('the backend is in use'));

  // A history is saved and read back as it was.
  const first = run('one', 1);
  check(await Store.save('conv_a', first) === true, label('a history is saved'));
  check(same(await Store.load('conv_a'), first), label('and read back as it was'));
  check(await Store.load('conv_none') === null, label('a conversation with nothing saved reads as null'));
  check(await Store.save('', first) === false && await Store.save('__order', first) === false, label('an empty id and the order record\'s own id are refused'));

  // What is left out.
  const messy = [{ role: 'system', content: 'prompt' }, user('Task: shots'), reply('', ['s1']), result('s1', [IMAGE]),
    { role: 'assistant', content: [], stopReason: 'error', errorMessage: '500', usage: {}, timestamp: 1 },
    reply('', ['s2', 's3']), result('s2')];
  await Store.save('conv_b', messy);
  const kept = await Store.load('conv_b');
  check(same(kept.map((m) => m.role), ['user', 'assistant', 'toolResult']), label('the system message, a failed reply and a reply whose calls were not all answered are left out'));
  check(!JSON.stringify(kept).includes('QUJDRA') && kept[2].content.length === 1, label('image bytes are left out'));
  check(messy[3].content.length === 2, label('the run\'s own history is not changed'));
  const onlyImage = [user('Task: x'), reply('', ['i1']), result('i1')];
  onlyImage[2].content = [IMAGE];
  await Store.save('conv_c', onlyImage);
  check((await Store.load('conv_c'))[2].content[0].text === '(image left out)', label('a result that was only an image keeps a line saying so'));

  // The size cap drops the oldest runs whole.
  const big = 'x'.repeat(Math.floor(Store.LIMITS.chars * 0.6));
  const long = run(big + '1', 1).concat(run(big + '2', 2), run('three', 3));
  await Store.save('conv_d', long);
  const trimmed = await Store.load('conv_d');
  check(trimmed[0].content[0].text.startsWith('Task: ' + big) && trimmed[0].content[0].text.endsWith('2') && trimmed.length === 14, label('over the size cap, the oldest run goes first'));
  await Store.save('conv_e', [user('Task: ' + 'y'.repeat(Store.LIMITS.chars + 10)), reply('ok')]);
  check(await Store.load('conv_e') === null, label('a single run over the cap is not saved'));
  await Store.save('conv_e2', run('small', 5));
  await Store.save('conv_e2', [user('Task: ' + 'y'.repeat(Store.LIMITS.chars + 10)), reply('ok')]);
  check(await Store.load('conv_e2') === null, label('and the history before it goes too: it no longer ends where the conversation does'));
  await Store.save('conv_a', []);
  check(await Store.load('conv_a') === null, label('saving an empty history forgets the conversation'));

  // The last 50 conversations are kept.
  for (let i = 0; i < Store.LIMITS.conversations + 3; i += 1) await Store.save('conv_n' + i, run('n' + i, i));
  check(await Store.load('conv_n0') === null && await Store.load('conv_n2') === null && await Store.load('conv_n3') !== null, label('the oldest conversations beyond 50 are dropped'));
  await Store.save('conv_n3', run('again', 9));
  await Store.save('conv_new', run('new', 10));
  check(await Store.load('conv_n3') !== null && await Store.load('conv_n4') === null, label('saving a conversation again makes it the newest'));

  // Saves run in order.
  const racing = [Store.save('conv_r', run('first', 1)), Store.save('conv_r', run('second', 2))];
  await Promise.all(racing);
  check((await Store.load('conv_r'))[0].content[0].text === 'Task: second', label('two saves land in the order they were made'));

  // Dropped with the side panel's log.
  const listeners = [];
  check(Store.followLog({ onChanged: { addListener: (fn) => listeners.push(fn) } }) === true && listeners.length === 1, label('the store follows the side panel\'s log'));
  await Store.save('conv_x', run('x', 1));
  await Store.save('conv_y', run('y', 2));
  const envelope = (ids) => ({ v: 1, byConv: Object.fromEntries(ids.map((id) => [id, { v: 1, messages: [] }])), lru: ids });
  listeners[0]({ fsbConversationMessages: { oldValue: envelope(['conv_x', 'conv_y']), newValue: envelope(['conv_y']) } }, 'local');
  listeners[0]({ other: { oldValue: 1 } }, 'local');
  listeners[0]({ fsbConversationMessages: { oldValue: envelope(['conv_y']), newValue: envelope([]) } }, 'session');
  await Store.load('conv_y');
  check(await Store.load('conv_x') === null && await Store.load('conv_y') !== null, label('a conversation the log drops is dropped here; other keys and areas are ignored'));
  listeners[0]({ fsbConversationMessages: { oldValue: envelope(['conv_y', 'conv_new']) } }, 'local');
  await Store.load('conv_y');
  check(await Store.load('conv_y') === null && await Store.load('conv_new') === null, label('a log that is removed takes its conversations with it'));
  await Store.drop(['conv_n3']);
  check(await Store.load('conv_n3') === null, label('drop forgets a conversation'));

  if (factory) check(factory.stats.opens === 1, label('the database is opened once'));
}

(async () => {
  for (const kind of ['memory', 'indexeddb']) {
    // A throw counts as a failure and the suite still runs to its results line.
    try { await scenarios(kind); } catch (error) { check(false, '[' + kind + '] threw: ' + (error && error.stack ? error.stack.split('\n').slice(0, 2).join(' | ') : error)); }
  }
  check(Store.prepare(null).length === 0 && Store.prepare([reply('', ['z'])]).length === 0, 'prepare takes nothing it cannot keep whole');
  // Exit once the output is written: to a pipe (the fault runner) writes are asynchronous.
  process.stdout.write('\n=== Results: ' + passed + ' passed, ' + failed + ' failed (loop-session-store) ===\n', () => process.exit(failed === 0 ? 0 : 1));
})().catch((error) => { process.stdout.write('threw: ' + (error && error.stack) + '\n'); process.exit(1); });
