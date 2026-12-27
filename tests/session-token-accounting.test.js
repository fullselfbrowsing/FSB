'use strict';

require('fake-indexeddb/auto');
const assert = require('node:assert/strict');
const test = require('node:test');
const { create, normalize } = require('../extension/utils/session-accounting');
require('../extension/utils/session-token-model');

function fixture() {
  const db = {};
  const indexedDB = new (require('fake-indexeddb').IDBFactory)();
  const records = require('../extension/utils/task-accounting-store');
  const reports = new Map();
  let time = Date.now();
  let allowed = true;
  const store = {
    get: async () => structuredClone(db),
    set: async (value) => Object.assign(db, structuredClone(value)),
    remove: async (key) => {
      delete db[key];
    },
  };
  const worker = (reportingSince, canSend) =>
    create({
      storage: store, indexedDB,
      model: globalThis.FsbSessionModel,
      enabled: async () => allowed,
      reportingSince,
      canSend,
      now: () => time,
    });
  return {
    worker,
    records: records.create(store, indexedDB),
    store, indexedDB,
    reports,
    db,
    advance: (ms) => {
      time += ms;
    },
    pause: () => {
      allowed = false;
    },
    begin: (w, scope, callId, explicit = false) =>
      w.begin({
        scope,
        callId,
        explicit,
        client: 'Claude',
        tool: 'read_page',
        args: { text: 'private request' },
      }),
    flush: (w) =>
      w.flush('install', 'unused', async (_, init) => {
        const r = JSON.parse(init.body);
        reports.set(r.task_id, r);
        return { ok: true };
      }),
  };
}

test('a resumed reporting window drops pending receipts from before a worker restart', async () => {
  const f = fixture();
  let since = 0;
  let w = f.worker(() => since);
  await w.response('earlier', 1, 'anthropic', { id: 'first', usage: { input_tokens: 9, output_tokens: 1 } });
  await w.finishAutopilot('earlier', 1);
  since = 1234;
  w = f.worker(() => since);
  await f.flush(w);
  assert.equal(f.reports.size, 0);
  await w.response('later', 1, 'anthropic', { id: 'second', usage: { input_tokens: 2, output_tokens: 1 } });
  await w.finishAutopilot('later', 1);
  await f.flush(w);
  assert.deepEqual([...f.reports.values()].map(r => r.tokens), [3]);
});

test('a durable opt-out discovered immediately before POST erases the queued receipt', async () => {
  const f = fixture();
  let permitted = true;
  const w = f.worker(undefined, async () => permitted);
  await w.response('earlier', 1, 'anthropic', { id: 'first', usage: { input_tokens: 9, output_tokens: 1 } });
  await w.finishAutopilot('earlier', 1);
  permitted = false;
  await f.flush(w);
  assert.equal(f.reports.size, 0);
  permitted = true;
  await f.flush(w);
  assert.equal(f.reports.size, 0);
});

test('provider counters include read and write cache, reasoning and output exactly once', () => {
  assert.deepEqual(
    normalize('anthropic', {
      input_tokens: 10,
      output_tokens: 7,
      cache_read_input_tokens: 4,
      cache_creation_input_tokens: 3,
    }),
    { tokens: 24, cached: 4 }
  );
  assert.deepEqual(
    normalize('openai', {
      prompt_tokens: 10,
      completion_tokens: 8,
      prompt_tokens_details: { cached_tokens: 6 },
      completion_tokens_details: { reasoning_tokens: 5 },
    }),
    { tokens: 18, cached: 6 }
  );
  assert.deepEqual(
    normalize('gemini', {
      totalTokenCount: 20,
      candidatesTokenCount: 2,
      thoughtsTokenCount: 11,
      cachedContentTokenCount: 4,
    }),
    { tokens: 20, cached: 4 }
  );
  assert.equal(normalize('anthropic', { input_tokens: 1 }), null);
});

test('parallel agents, cross-tab overlap, replay timeout, retries and a worker restart', async () => {
  const f = fixture();
  let w = f.worker();
  const first = await f.begin(w, 'agent:A', 'first');
  await w.end(first, { text: 'private result' });
  f.advance(90_000);
  const long = await f.begin(w, 'agent:A', 'second');
  assert.equal(long.id, first.id);
  const other = await f.begin(w, 'agent:B', 'third');
  assert.notEqual(other.id, first.id);
  await w.end(other, {}, true);
  f.advance(31 * 60000);
  await f.flush(w);
  assert.equal(f.reports.size, 1);
  const concurrent = await f.begin(w, 'agent:A', 'fourth');
  assert.equal(concurrent.id, long.id);
  await w.end(concurrent, {}, true);
  await w.end(long, {});
  w = f.worker();
  const retry = await f.begin(w, 'agent:A', 'first');
  assert.equal(retry.id, first.id);
  await w.end(retry, {});
  await f.flush(w);
  assert.equal(f.reports.size, 2);
  assert.equal(f.reports.get(first.id).task_type, 'unknown');
  assert.equal(f.reports.get(first.id).source, 'estimated');
  assert.ok(!JSON.stringify(f.db).includes('private'));
  const next = await f.begin(w, 'agent:A', 'after-completion');
  assert.notEqual(next.id, first.id);
});

test('clients may reuse local call IDs while a parallel request is being retried', async () => {
  const f = fixture();
  const w = f.worker();
  const first = await f.begin(w, 'agent:A', '1');
  const retry = await f.begin(w, 'agent:A', '1');
  const other = await f.begin(w, 'agent:B', '1');
  await w.end(first, {});
  f.advance(31 * 60000);
  await f.flush(w);
  assert.equal(f.reports.size, 0);
  await w.end(other, {}, true);
  await w.end(retry, {}, true);
  await f.flush(w);
  assert.equal(f.reports.size, 2);
});

test('inferred idle boundaries survive restarts and explicit interrupted jobs are not reported as complete', async () => {
  const f = fixture();
  let w = f.worker();
  const seen = await f.begin(w, 'opaque', 'call');
  await w.end(seen, {});
  await f.begin(w, 'explicit', 'interrupted', true);
  w = f.worker();
  f.advance(31 * 60000);
  await f.flush(w);
  assert.equal(f.reports.size, 1);
  assert.equal(f.reports.get(seen.id).source, 'estimated');
  const later = await f.begin(w, 'opaque', 'later');
  assert.notEqual(later.id, seen.id);
  await w.clear();
  f.pause();
  await f.begin(w, 'disabled', 'private');
  assert.deepEqual(f.db, {});
});

test('Autopilot deduplicates responses and rejects incomplete coverage', async () => {
  const f = fixture(),
    w = f.worker();
  const data = { id: 'first', usage: { input_tokens: 10, output_tokens: 3, cache_read_input_tokens: 5 } };
  await w.response('native', 1, 'anthropic', data);
  await w.response('native', 1, 'anthropic', data);
  await w.response('native', 2, 'anthropic', { id: 'final', usage: { input_tokens: 2, output_tokens: 4 } });
  await w.finishAutopilot('native', 2);
  await w.response('partial', 2, 'anthropic', data);
  await w.finishAutopilot('partial', 2);
  await f.flush(w);
  const complete = [...f.reports.values()].find(r => r.source === 'measured');
  const partial = [...f.reports.values()].find(r => r.source === 'estimated');
  assert.deepEqual(
    [complete.client, complete.task_type, complete.tokens, complete.cached],
    ['Autopilot', 'fsb_only', 24, 5]
  );
  assert.equal(partial.source, 'estimated');
});

test('an autopilot run that was cut off is reported once, as an estimate, an hour later', async () => {
  const MINUTE = 60_000;
  const reply = (id, tokens) => ({ id, usage: { input_tokens: tokens, output_tokens: 0 } });
  // The worker died, the browser closed or the extension was reloaded: nobody closed the account.
  const f = fixture();
  let w = f.worker();
  await w.response('lost', 1, 'anthropic', reply('one', 900));
  await w.response('lost', 2, 'anthropic', reply('two', 100));
  const job = await f.begin(w, 'delegate:job', 'call', true);
  await w.end(job, {});
  w = f.worker();
  f.advance(59 * MINUTE);
  await f.flush(w);
  assert.equal(f.reports.size, 0, 'a run may be this quiet and still go on');
  f.advance(2 * MINUTE);
  await f.flush(w);
  const [report] = [...f.reports.values()];
  assert.deepEqual([f.reports.size, report.client, report.task_type, report.source, report.cached], [1, 'Autopilot', 'fsb_only', 'estimated', null],
    'the run is reported; the job of another agent still waits for the count its client sends');
  assert.ok(report.tokens > 0 && report.low <= report.tokens && report.tokens <= report.high);
  await f.flush(w);
  f.advance(3 * 60 * MINUTE);
  await f.flush(w);
  assert.equal(f.reports.size, 1, 'once');

  // A run that is still at work is not taken for a lost one, and ends with the real count.
  const g = fixture();
  w = g.worker();
  for (let call = 1; call <= 4; call++) {
    await w.response('long', call, 'anthropic', reply('call' + call, 10));
    g.advance(50 * MINUTE);
    await g.flush(w);
  }
  assert.equal(g.reports.size, 0);
  await w.finishAutopilot('long', 4);
  await g.flush(w);
  assert.deepEqual([...g.reports.values()].map(r => [r.source, r.tokens]), [['measured', 40]]);

  // Nor is one inside a single action that takes long: its call is open.
  const h = fixture();
  w = h.worker();
  await w.response('waiting', 1, 'anthropic', reply('one', 10));
  const wait = await w.begin({ scope: 'autopilot:waiting', explicit: true, client: 'Autopilot', callId: 'wait', tool: 'wait_for_element', args: {} });
  h.advance(90 * MINUTE);
  await h.flush(w);
  assert.equal(h.reports.size, 0);
  await w.end(wait, {});
  await w.finishAutopilot('waiting', 1);
  await h.flush(w);
  assert.deepEqual([...h.reports.values()].map(r => [r.source, r.tokens]), [['measured', 10]]);
});

test('late measured totals replace estimates and attribute an inclusive delegated child once', async () => {
  const f = fixture(),
    w = f.worker();
  const p = await f.begin(w, 'client:parent', 'one', true);
  const c = await f.begin(w, 'client:child', 'two', true);
  await w.end(p, {});
  await w.end(c, {});
  await w.complete('client:parent', 'unknown', null);
  await f.flush(w);
  assert.equal(f.reports.get(p.id).source, 'estimated');
  await w.complete('client:parent', 'mixed', { tokens: 110, cached: 12 }, ['client:child', 'client:child']);
  await w.complete('client:child', 'fsb_only', { tokens: 35, cached: 8 });
  await w.complete('client:parent', 'mixed', { tokens: 110, cached: 12 }, ['client:child']);
  await f.flush(w);
  assert.deepEqual(
    [f.reports.get(p.id).tokens, f.reports.get(p.id).cached, f.reports.get(p.id).task_type],
    [75, 4, 'mixed']
  );
  assert.equal(f.reports.get(c.id).tokens, 35);
});

test('explicit receipts retain their ID for late measurement after raw calls expire', async () => {
  const f = fixture();
  const worker = f.worker();
  const handle = await f.begin(worker, 'client:task', 'one', true);
  await worker.end(handle, {});
  await worker.complete('client:task', 'unknown', null);
  await f.flush(worker);
  f.advance(8 * 86400000);
  const resumed = f.worker();
  await f.flush(resumed);
  const state = await f.records.run(records => records.get(handle.id));
  assert.equal(state.calls, undefined);
  await resumed.complete('client:task', 'mixed', { tokens: 190, cached: null });
  await f.flush(resumed);
  assert.equal(f.reports.size, 1);
  assert.equal(f.reports.get(handle.id).tokens, 190);
});

test('privacy resets abort a report in flight and clear pending retries', async () => {
  const f = fixture();
  const worker = f.worker();
  const handle = await f.begin(worker, 'agent:A', 'one');
  await worker.end(handle, {}, true);
  let started;
  const sending = new Promise(resolve => { started = resolve; });
  const flushing = worker.flush('install', 'unused', async (_, init) => {
    started();
    await new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  });
  await sending;
  f.pause();
  await worker.clear();
  await flushing;
  assert.deepEqual(f.db, {});
});

const DAY = 86400_000;
const rawUsage = (tokens, cached) => ({ tokens, cached });

test('nested contributions subtract direct inclusive usage across restarts and compaction', async () => {
  for (const reverse of [false, true]) {
    const f = fixture();
    let worker = f.worker();
    const ids = {};
    const tasks = [
      ['parent', rawUsage(100, 40), ['child', 'child']],
      ['child', rawUsage(50, 19), ['grandchild']],
      ['grandchild', rawUsage(20, 7), []],
    ];
    for (const [name] of tasks) {
      const call = await f.begin(worker, name, name, true);
      ids[name] = call.id;
      await worker.end(call, {});
      await worker.complete(name, 'mixed', null);
    }
    for (const [name, usage, children] of reverse ? tasks.slice().reverse() : tasks) {
      await worker.complete(name, 'mixed', usage, children);
      await worker.complete(name, 'mixed', usage, children);
      f.advance(8 * DAY);
      worker = f.worker();
      await f.flush(worker);
      if (!reverse && name === 'child') {
        assert.equal(f.reports.get(ids.parent).tokens, 50);
        assert.equal(f.reports.get(ids.parent).cached, 21);
        assert.equal(f.reports.get(ids.child).source, 'estimated');
      }
    }
    assert.deepEqual(tasks.map(([name]) => {
      const { tokens, cached } = f.reports.get(ids[name]);
      return [tokens, cached];
    }), [[50, 21], [30, 12], [20, 7]]);
  }
});

test('an upload acknowledges only its revision and a day-seven correction survives compaction', async () => {
  const f = fixture(), w = f.worker();
  const h = await f.begin(w, 'task', 'call', true);
  await w.end(h, {});
  await w.complete('task', 'unknown', null);
  await f.flush(w);
  assert.equal(f.reports.get(h.id).source, 'estimated');
  f.advance(7 * DAY - 1000);
  await w.complete('task', 'mixed', null);
  let sent, acknowledge;
  const sending = new Promise(resolve => { sent = resolve; });
  const request = w.flush('install', 'test', async () => {
    sent();
    return new Promise(resolve => { acknowledge = () => resolve({ ok: true }); });
  });
  await sending;
  await w.complete('task', 'mixed', rawUsage(300, null));
  acknowledge();
  await request;
  f.advance(2000);
  const uploads = [];
  const restarted = f.worker();
  for (let i = 0; i < 2; i++) {
    await restarted.flush('install', 'test', async (_, init) => {
      uploads.push(JSON.parse(init.body));
      return { ok: true };
    });
  }
  assert.deepEqual(uploads.map(r => [r.task_id, r.source, r.tokens]), [[h.id, 'measured', 300]]);
});

test('retrying legacy migration preserves committed records, IDs and pending delivery', async () => {
  const f = fixture();
  const id = crypto.randomUUID();
  const scope = require('node:crypto').createHash('sha256').update('child').digest('hex');
  const report = { task_id: id, source: 'measured', tokens: 12, cached: null, task_type: 'mixed' };
  f.db.fsbTaskAccountingV1 = { [id]: { id, scope, explicit: true, compact: true,
    client: 'Claude', finished: Date.now(), kind: 'mixed', pending: true, report } };
  const remove = f.store.remove;
  f.store.remove = async () => { throw new Error('interrupted after commit'); };
  await assert.rejects(f.records.run(r => r.get(id)), /interrupted/);
  assert.ok(f.db.fsbTaskAccountingV1);
  f.db.fsbTaskAccountingV1[id].report.tokens = 999;
  f.store.remove = remove;
  const worker = f.worker();
  await f.flush(worker);
  assert.equal(f.reports.get(id).tokens, 12);
  assert.deepEqual(f.db, {});

  const parent = await f.begin(worker, 'parent', 'call', true);
  await worker.end(parent, {});
  await worker.complete('parent', 'mixed', rawUsage(50, null), ['child']);
  await f.flush(worker);
  assert.equal(f.reports.get(parent.id).source, 'estimated');
  await worker.complete('child', 'mixed', rawUsage(20, null));
  await f.flush(worker);
  assert.equal(f.reports.get(parent.id).tokens, 30);
  await worker.clear();
  assert.equal(await f.records.run(r => r.get(id)), undefined);
});

test('erasure before first use clears legacy and indexed receipts without importing stale data', async () => {
  const f = fixture();
  f.db.fsbTaskAccountingV1 = { old: { id: 'old', scope: 'old', compact: true, pending: true } };
  await f.worker().clear();
  assert.deepEqual(f.db, {});
  await f.flush(f.worker());
  assert.equal(f.reports.size, 0);
  assert.equal(await f.records.run(r => r.get('old')), undefined);
});

test('a long session keeps a bounded record: old closed calls are forgotten, counts and recent replays are not', async () => {
  const f = fixture(), w = f.worker();
  let first;
  for (let i = 0; i < 300; i++) {
    const h = await f.begin(w, 'agent:long', 'call-' + i);
    first ??= h;
    assert.equal(h.id, first.id);
    await w.end(h, {});
  }
  const open = await f.begin(w, 'agent:long', 'still-open');
  const stored = await f.records.run(records => records.get(first.id));
  const calls = Object.values(stored.calls);
  // The 64 most recent closed calls and the open one. Each kept call is also
  // an index key the store rewrites on every put, so the bound is the point.
  assert.equal(calls.length, 65);
  assert.equal(calls.filter(c => c.open).length, 1);
  assert.equal(stored.replayKeys.length, 65);
  // Every call was counted once (features[0]: read tools).
  assert.equal(stored.features[0], 301);
  // A replay of a recent call is still recognised, and counts nothing.
  const replay = await f.begin(w, 'agent:long', 'call-299');
  assert.equal(replay.id, first.id);
  await w.end(replay, {});
  await w.end(open, {});
  const after = await f.records.run(records => records.get(first.id));
  assert.equal(after.features[0], 301);
  assert.equal(Object.keys(after.calls).length, 64);
});

test('a call left open or waiting for its retry is never forgotten', async () => {
  const f = fixture(), w = f.worker();
  const held = await f.begin(w, 'agent:long', 'held-open');
  const lost = await f.begin(w, 'agent:long', 'retry-me');
  await w.end(lost, { errorCode: 'AGENT_NOT_REGISTERED' });
  for (let i = 0; i < 200; i++) await w.end(await f.begin(w, 'agent:long', 'call-' + i), {});
  const stored = await f.records.run(records => records.get(held.id));
  const kept = Object.values(stored.calls);
  assert.equal(kept.filter(c => c.open).length, 1);
  assert.equal(kept.filter(c => c.retry).length, 1);
  assert.equal(kept.length, 66);
  // The retry reopens its own call instead of counting a new one.
  const retried = await f.begin(w, 'agent:long', 'retry-me');
  assert.equal(retried.id, held.id);
  await w.end(retried, {});
  await w.end(held, {});
  const after = await f.records.run(records => records.get(held.id));
  assert.equal(after.features[0], 202);
});

test('normal tool calls use indexed lookups and only write their own task', async t => {
  const f = fixture(), worker = f.worker();
  await f.records.run(async records => {
    for (let i = 0; i < 100; i++) {
      await records.put({ id: 'old' + i, scope: 'scope' + i, compact: true, finished: 1 });
    }
  });
  const { IDBObjectStore, IDBIndex } = require('fake-indexeddb');
  const methods = [];
  for (const api of [IDBObjectStore, IDBIndex]) {
    for (const name of ['getAll', 'getAllKeys', 'openCursor', 'get', 'put']) {
      if (api.prototype[name]) methods.push([name, t.mock.method(api.prototype, name)]);
    }
  }
  const h = await f.begin(worker, 'current', 'call');
  await worker.end(h, {});
  for (const [name, method] of methods) {
    for (const { arguments: args, this: receiver } of method.mock.calls) {
      if (receiver.name === 'meta') continue;
      assert.ok(['get', 'put'].includes(name), 'unexpected unbounded read: ' + name);
      if (name === 'put') assert.equal(args[0].id, h.id);
      if (receiver.name === 'tasks' && name === 'get') assert.equal(args[0], h.id);
    }
  }
});

test('an aborted migration rolls back earlier records and leaves the legacy ledger available', async () => {
  const f = fixture();
  f.db.fsbTaskAccountingV1 = {
    valid: { id: 'first', scope: 'first', explicit: true, compact: true },
    incomplete: { scope: 'missing primary key' },
  };
  await assert.rejects(f.records.run(r => r.get('first')), { name: 'DataError' });
  assert.ok(f.db.fsbTaskAccountingV1);
  f.db.fsbTaskAccountingV1 = { corrected: { id: 'corrected', scope: 'second', compact: true } };
  assert.equal(await f.records.run(r => r.get('first')), undefined);
  assert.equal((await f.records.run(r => r.get('corrected'))).id, 'corrected');
});
