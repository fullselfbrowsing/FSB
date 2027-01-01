'use strict';

/**
 * What the voice lock is promised by its speaker model (offscreen/voice-speaker.js):
 * whoever asks gets an answer, in the order of the asks, or closed the speaker. The
 * worker and the clock are made up; tests/voice-speaker-worker.test.js has the real
 * worker script, and scripts/voice-lock-engine-check.mjs the real model.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { SAMPLES, SIZE, createSpeaker } = require('../extension/offscreen/voice-speaker.js');

const settle = () => new Promise((resolve) => setImmediate(resolve));
const piece = (level = 0.1) => new Float32Array(SAMPLES).fill(level);
const print = (first = 1) => { const values = new Float32Array(SIZE); values[0] = first; return values; };

/** Speakers whose workers do nothing by themselves. */
function rig({ refuse = false } = {}) {
  const workers = [];
  const makeWorker = () => {
    if (refuse) { workers.push(null); throw new Error('no worker here'); }
    const worker = {
      sent: [],
      ended: 0,
      postMessage(message, transfer) { this.sent.push({ message, transfer }); },
      terminate() { this.ended++; },
      answer(id, value) { this.onmessage({ data: { id, print: value } }); },
    };
    workers.push(worker);
    return worker;
  };
  const told = [];
  const speaker = createSpeaker({ makeWorker });
  return { speaker, workers, told, ask: (name, ...what) => speaker.ask(what.length ? what[0] : piece(), (value) => told.push([name, value])) };
}

/** The speaker's own timers, moved by hand. */
async function withClock(run) {
  const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const timers = new Map();
  let now = 0;
  let last = 0;
  globalThis.setTimeout = (done, ms) => { timers.set(++last, { done, at: now + ms }); return last; };
  globalThis.clearTimeout = (id) => { timers.delete(id); };
  try {
    await run({
      waiting: () => timers.size,
      pass(ms) {
        now += ms;
        for (const [id, { done, at }] of [...timers]) if (at <= now && timers.delete(id)) done();
      },
    });
  } finally {
    Object.assign(globalThis, real);
  }
}

test('one worker serves the speaker, started by the first who needs it', () => {
  const { speaker, workers, ask } = rig();
  assert.equal(workers.length, 0);
  speaker.warm();
  assert.equal(workers.length, 1);
  assert.equal(workers[0].sent.length, 0);
  speaker.warm();
  ask('a');
  ask('b');
  assert.equal(workers.length, 1);
  assert.equal(workers[0].sent.length, 2);
  speaker.close();
});

test('left to itself it starts the worker script that lies beside it', () => {
  const had = globalThis.Worker;
  const made = [];
  globalThis.Worker = class { constructor(address) { made.push(address); } postMessage() {} terminate() {} };
  try {
    const speaker = createSpeaker();
    speaker.warm();
    speaker.close();
  } finally {
    globalThis.Worker = had;
  }
  assert.deepEqual(made, ['voice-speaker-worker.js']);
});

test('each ask is answered once, with the signature, and later than the ask', async () => {
  const { speaker, workers, told, ask } = rig();
  ask('a');
  ask('b');
  const [a, b] = workers[0].sent.map(({ message }) => message.id);
  assert.notEqual(a, b);
  workers[0].answer(a, print(1));
  workers[0].answer(b, print(-1));
  assert.deepEqual(told, []);
  await settle();
  assert.deepEqual(told, [['a', print(1)], ['b', print(-1)]]);
  workers[0].answer(a, print(1));
  workers[0].answer(99, print(1));
  await settle();
  assert.equal(told.length, 2);
  speaker.close();
});

test('the worker gets a copy of the piece, and the asker keeps his', () => {
  const { speaker, workers, ask } = rig();
  const long = Float32Array.from({ length: 3 * SAMPLES }, (_, i) => i / (3 * SAMPLES));
  const middle = long.subarray(SAMPLES, 2 * SAMPLES);
  ask('a', middle);
  const { message, transfer } = workers[0].sent[0];
  assert.deepEqual(message.piece, middle);
  assert.notEqual(message.piece.buffer, long.buffer);
  assert.equal(message.piece.buffer.byteLength, SAMPLES * 4);
  assert.deepEqual(transfer, [message.piece.buffer]);
  speaker.close();
});

test('what is no piece is never sent as one, and is answered in its turn', async () => {
  const { speaker, workers, told, ask } = rig();
  ask('good');
  for (const [i, what] of [new Float32Array(SAMPLES - 1), new Array(SAMPLES).fill(0), new Float64Array(SAMPLES), null, undefined].entries()) ask(`bad ${i}`, what);
  ask('good too');
  assert.deepEqual(workers[0].sent.map(({ message }) => message.piece instanceof Float32Array), [true, false, false, false, false, false, true]);
  for (const { message } of workers[0].sent) workers[0].answer(message.id, message.piece ? print() : null);
  await settle();
  assert.deepEqual(told.map(([name, value]) => [name, value !== null]),
    [['good', true], ['bad 0', false], ['bad 1', false], ['bad 2', false], ['bad 3', false], ['bad 4', false], ['good too', true]]);
  speaker.close();
});

test('an answer that is no signature counts as none', async () => {
  const { speaker, workers, told, ask } = rig();
  const answers = [null, undefined, new Float32Array(SIZE - 1), new Array(SIZE).fill(0), 'yes'];
  answers.forEach((_, i) => ask(i));
  workers[0].sent.forEach(({ message }, i) => workers[0].answer(message.id, answers[i]));
  await settle();
  assert.deepEqual(told, answers.map((_, i) => [i, null]));
  speaker.close();
});

test('where no worker can be made, every answer is null and it is not tried again', async () => {
  const { speaker, workers, told, ask } = rig({ refuse: true });
  speaker.warm();
  ask('a');
  ask('b');
  assert.deepEqual(told, []);
  await settle();
  assert.deepEqual(told, [['a', null], ['b', null]]);
  assert.equal(workers.length, 1);
  speaker.close();
});

for (const death of ['onerror', 'onmessageerror']) {
  test(`a worker that dies (${death}) answers all open and later asks with null`, async () => {
    const { speaker, workers, told, ask } = rig();
    ask('answered');
    ask('open');
    ask('open too');
    workers[0].answer(workers[0].sent[0].message.id, print());
    workers[0][death]({});
    ask('later');
    // What it still says is not heard: these are answered already.
    workers[0].answer(workers[0].sent[1].message.id, print());
    await settle();
    assert.deepEqual(told, [['answered', print()], ['open', null], ['open too', null], ['later', null]]);
    assert.equal(workers[0].ended, 1);
    assert.equal(workers.length, 1);
    speaker.close();
  });
}

test('a worker that cannot be written to counts as dead', async () => {
  const { speaker, workers, told, ask } = rig();
  ask('open');
  workers[0].postMessage = () => { throw new Error('gone'); };
  ask('a');
  ask('b');
  await settle();
  assert.deepEqual(told, [['open', null], ['a', null], ['b', null]]);
  speaker.close();
});

test('a worker that falls silent is given up after twenty seconds without an answer', async () => {
  await withClock(async ({ pass, waiting }) => {
    const { speaker, workers, told, ask } = rig();
    speaker.warm();
    assert.equal(waiting(), 0, 'nobody waits for an answer yet');
    ask('a');
    pass(15000);
    ask('b');
    ask('c');
    workers[0].answer(workers[0].sent[0].message.id, print());
    // The answer shows that it lives: the time begins again.
    pass(19999);
    await settle();
    assert.deepEqual(told, [['a', print()]]);
    pass(1);
    await settle();
    assert.deepEqual(told, [['a', print()], ['b', null], ['c', null]]);
    assert.equal(workers[0].ended, 1);
    ask('later');
    await settle();
    assert.deepEqual(told.at(-1), ['later', null]);
    assert.equal(waiting(), 0);
    speaker.close();
  });
});

test('a quiet speaker is not a silent one', async () => {
  await withClock(async ({ pass, waiting }) => {
    const { speaker, workers, told, ask } = rig();
    ask('a');
    workers[0].answer(workers[0].sent[0].message.id, print());
    assert.equal(waiting(), 0);
    pass(600000);
    ask('b');
    workers[0].answer(workers[0].sent[1].message.id, print());
    await settle();
    assert.deepEqual(told.map(([, value]) => value !== null), [true, true]);
    speaker.close();
  });
});

test('after close there is no answer, not even one that was under way', async () => {
  await withClock(async ({ pass, waiting }) => {
    const { speaker, workers, told, ask } = rig();
    ask('under way');
    ask('open');
    workers[0].answer(workers[0].sent[0].message.id, print());
    speaker.close();
    speaker.close();
    ask('later');
    speaker.warm();
    workers[0].answer(workers[0].sent[1].message.id, print());
    workers[0].onerror({});
    pass(600000);
    await settle();
    assert.deepEqual(told, []);
    assert.equal(workers[0].ended, 1);
    assert.equal(workers.length, 1);
    assert.equal(waiting(), 0);
  });
});

test('after close a new speaker works', async () => {
  const had = globalThis.Worker;
  const made = [];
  globalThis.Worker = class {
    constructor() { made.push(this); }
    postMessage({ id }) { queueMicrotask(() => this.onmessage({ data: { id, print: print() } })); }
    terminate() { this.ended = true; }
  };
  try {
    for (let i = 0; i < 2; i++) {
      const speaker = createSpeaker();
      assert.deepEqual(await new Promise((done) => speaker.ask(piece(), done)), print());
      speaker.close();
    }
  } finally {
    globalThis.Worker = had;
  }
  assert.equal(made.length, 2);
  assert.ok(made.every((worker) => worker.ended));
});
