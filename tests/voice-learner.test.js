'use strict';

/**
 * offscreen/voice-learner.js: one voice, learnt from what its owner reads, with
 * a speaker model made of numbers. These are the Android app's own tests
 * (VoiceLearnerTest.kt), one for one and with the same numbers, but for what is
 * about the phone's own sound: the half that is heard in another way, and the
 * gap where a screen reader speaks.
 *
 * Then the same in offscreen/voice-host.js: what the worker asks for and is
 * told while the user reads, and every way it ends.
 *
 * Run: node tests/voice-learner.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const {
  Host, Lock, Learner, FRAME_MS, VOICE, STRANGER, ROOM, SAVED, noise, quietAtEnd, createClock, createRig, flush
} = require('./helpers/voice-lock-rig.js');

const { savedMs: SAVED_MS, quietMs: QUIET_MS, mostMs: MOST_MS } = Learner.LIMITS;
const { tailMs: TAIL_MS } = Host.LIMITS;
const equal = assert.deepStrictEqual;
const near = (value, expected, by, message) => assert.ok(Math.abs(value - expected) <= by, `${message || 'it is'}: ${value}, not ${expected}`);
const within = (value, from, to, message) => assert.ok(value >= from && value <= to, `${message || 'it is'}: ${value}, not ${from} to ${to}`);

// The learner wipes what it was given, so each is a new one.
const owner = () => Float32Array.of(1, 0, 0);
const somebody = () => Float32Array.of(0, 1, 0);

/** A learner without a host around it. */
function rig() {
  const clock = createClock();
  const w = {
    clock, learnt: [], done: [], broken: 0, pieces: [],
    open: [],                 // the answers of the model while it is slow
    slow: false,
    print: () => owner()      // its answer to each piece, by its number
  };
  w.learner = Learner.createLearner({
    detector: Host.createDetector(), ear: Host.LIMITS, later: clock.later,
    ask(piece, done) {
      const told = w.print(w.pieces.length);
      w.pieces.push(piece);
      if (w.slow) w.open.push(() => done(told)); else done(told);
    },
    show: {
      learnt(ms) { w.learnt.push(ms); },
      done(print) { w.done.push(print); },
      broken() { w.broken += 1; }
    }
  });
  w.pass = (ms) => {
    clock.at += ms;
    for (const timer of clock.due()) if (clock.clear(timer)) timer.then();
    return w;
  };
  w.play = (sound, ms) => {
    for (let at = FRAME_MS; at <= ms; at += FRAME_MS) { w.learner.frame(typeof sound === 'function' ? sound() : sound); w.pass(FRAME_MS); }
    return w;
  };
  w.read = (ms) => w.play(VOICE, ms).play(ROOM, 700);
  /** Sentences of 2.5 s, until it is over. */
  w.all = () => { for (let n = 0; n < 12 && !w.done.length; n += 1) w.read(2500); return w; };
  return w;
}

test('it learns from twenty seconds of a voice, over as many sentences as that takes', () => {
  const w = rig();
  for (let n = 0; n < 7; n += 1) w.read(2500);
  assert.strictEqual(w.done.length, 0);
  within(w.learnt.at(-1), 15000, SAVED_MS - 1);
  w.read(2500).read(2500);
  assert.strictEqual(w.done.length, 1);
  near(w.done[0][0], 1, 1e-6);
  assert.strictEqual(w.learnt.at(-1), SAVED_MS);
  equal(w.learnt, w.learnt.slice().sort((a, b) => a - b), 'the bar never goes back');
  const asked = w.pieces.length;
  w.read(2500);
  equal([w.pieces.length, w.done.length], [asked, 1], 'and it is over');
});

test('the silence between is not counted, and never asked about', () => {
  const w = rig().read(2500).play(ROOM, 20000).read(2500);
  within(w.learnt.at(-1), 4000, 5600);
  for (const piece of w.pieces) assert.ok(quietAtEnd(piece) <= 200, `${quietAtEnd(piece)} ms`);
});

test('one long breath is as good as many sentences', () => {
  const w = rig();
  while (!w.done.length && w.clock.at < 30000) w.play(VOICE, 20);
  assert.strictEqual(w.done.length, 1);
  assert.ok(w.done[0]);
  within(w.clock.at, SAVED_MS, SAVED_MS + 1000, 'after');
});

test('the end of a sentence teaches as much as its beginning', () => {
  const w = rig().read(2000);
  assert.strictEqual(w.pieces.length, 2);
  assert.strictEqual(quietAtEnd(w.pieces.at(-1)), TAIL_MS, 'up to the last word, with the short silence the ear hears too');
});

test('without anybody reading it ends', () => {
  // Whoever talks near a computer that was left is not its owner.
  const w = rig().read(2500).play(ROOM, QUIET_MS - 5000);
  assert.strictEqual(w.done.length, 0);
  w.read(2500).play(ROOM, QUIET_MS - 5000);
  assert.strictEqual(w.done.length, 0, 'another sentence begins the time anew');
  w.play(ROOM, 10000);
  equal(w.done, [null]);
  assert.strictEqual(w.clock.timers.length, 0, 'nothing waits any more');
  w.all();
  assert.strictEqual(w.done.length, 1);
  // The microphone may give nothing at all.
  equal(rig().pass(QUIET_MS).done, [null]);
});

test('nor does it go on for ever with a sentence now and then', () => {
  const w = rig();
  while (!w.done.length && w.clock.at < 2 * MOST_MS) w.read(1600).play(ROOM, 50000);
  equal(w.done, [null]);
  within(w.clock.at, MOST_MS, MOST_MS + 55000, 'after');
  const read = rig().all();
  equal([read.clock.timers.length, read.done.length], [0, 1], 'what is over has no time left to run out');
  const left = rig();
  left.learner.close();
  assert.strictEqual(left.clock.timers.length, 0);
});

test('what is too short, or no voice, teaches nothing', () => {
  const w = rig();
  for (let n = 0; n < 30; n += 1) w.read(500);
  equal([w.learnt.length, w.pieces.length], [0, 0], 'a word is no piece');
  const hiss = noise(0.2);
  w.play(VOICE, 60).play(hiss, 4000).play(ROOM, 700);
  assert.strictEqual(w.learnt.at(-1) || 0, 0);
  // One that rings now and then lasts as long as a sentence, and is no voice either.
  w.play(VOICE, 60);
  for (let n = 0; n < 8; n += 1) w.play(hiss, 400).play(VOICE, 20);
  w.play(ROOM, 700);
  equal([w.learnt.length, w.pieces.length], [0, 0]);
});

test('it is over once the last answer is there', () => {
  const w = rig();
  w.slow = true;
  w.all();
  assert.strictEqual(w.done.length, 0);
  const last = w.open.pop();
  for (const answer of w.open) answer();
  assert.strictEqual(w.done.length, 0);
  last();
  assert.strictEqual(w.done.length, 1);
});

test('two voices are no voice, and a model that fails is said at once', () => {
  for (const often of [2, 3, 4]) {
    const two = rig();
    two.print = (piece) => (piece % often === 0 ? somebody() : owner());
    equal(two.all().done, [null], `every ${often}. piece`);
  }
  const failing = rig();
  failing.print = (piece) => (piece === 3 ? null : owner());
  failing.all();
  equal([failing.broken, failing.done.length, failing.pieces.length], [1, 0, 4], 'not after twenty seconds of reading, and not as if the room were to blame');
  assert.strictEqual(failing.clock.timers.length, 0);
});

test("a cough of somebody else's does not change the voice", () => {
  const w = rig();
  w.print = (piece) => (piece === 5 ? somebody() : owner());
  assert.strictEqual(w.all().done.length, 1);
  near(w.done[0][0], 1, 1e-6);
});

test('one voice that was heard in two ways is one', () => {
  // By two microphones, for one. Both are to be known.
  const one = Float32Array.of(1, 0);
  const near60 = Lock.unit(Float32Array.of(0.6, 0.8));
  const near50 = Lock.unit(Float32Array.of(0.5, 0.87));
  const voiceOf = (ones, others, other) => Learner.voiceOf([...Array(ones).fill(one), ...Array(others).fill(other)]);
  assert.ok(Lock.alike(voiceOf(5, 5, near60), near60) > 0.85, '0.60 alike');
  assert.strictEqual(voiceOf(5, 5, near50), null, '0.50 alike');
  near(voiceOf(12, 2, near50)[0], 1, 1e-6, 'what little is unlike is left out');
  assert.strictEqual(voiceOf(11, 2, near50), null, 'but not much');
});

test('once closed it says nothing more', () => {
  const w = rig();
  w.slow = true;
  w.all();
  w.learner.close();
  for (const answer of w.open) answer();
  w.read(2500);
  assert.strictEqual(w.done.length, 0);
});

test('what it was told of a voice is gone once it is over', () => {
  for (const over of [(w) => w.all(), (w) => w.read(2500).learner.close()]) {
    const w = rig();
    const told = [];
    w.print = () => { told.push(owner()); return told.at(-1); };
    over(w);
    assert.ok(told.length > 1);
    assert.ok(told.every((print) => print.every((value) => value === 0)));
  }
});

test('of no answers there is no voice', () => {
  assert.strictEqual(Learner.voiceOf([]), null);
  assert.strictEqual(Learner.voiceOf([Float32Array.of(1, 0), Float32Array.of(-1, 0)]), null);
});

// ---------------------------------------------------------------------------
// In the host: what the worker asks for, and what it is told
// ---------------------------------------------------------------------------

/** The user is asked to read, and the microphone is on, unless `set` says otherwise. */
async function lesson(set = {}, over) {
  const w = createRig(over);
  Object.assign(w, set);
  w.id = 'l1';
  w.tell('learn');
  await flush();
  return w;
}
const read = async (w, person, ms) => { await w.play(person, ms); await w.play(ROOM, 700); };
/** Nothing is on any more, and nothing waits. */
const allOff = (w) => equal(
  [w.host.busy(), w.clock.timers.length, w.mics.every((mic) => mic.closed === 1), w.speakers.every((model) => model.closed === 1)], [false, 0, true, true]);

test('the worker is told how much of the voice is learnt, and gets it once all of it is', async () => {
  const w = await lesson();
  equal(w.sent, [{ type: 'learning', id: 'l1', ms: 0, of: SAVED_MS }], 'the first one says that the microphone is on');
  assert.ok(w.speakers[0].warm && w.host.busy());
  for (let n = 0; n < 12 && !w.ofType('learnt').length; n += 1) await read(w, VOICE, 2500);
  const steps = (told) => told.slice(1).map((message, i) => message.ms - told[i].ms);
  const told = w.ofType('learning');
  assert.ok(steps(told).every((step) => step >= 0), `it never goes back: ${steps(told)}`);
  equal(told.at(-1), { type: 'learning', id: 'l1', ms: SAVED_MS, of: SAVED_MS });
  const breath = await lesson();
  await breath.play(VOICE, 21000);
  equal(breath.sent.slice(-2).map((message) => message.ms), [SAVED_MS, undefined], 'to the end, however little is missing');
  // The first 1.5 s of a sentence are heard before they count.
  const moves = steps(breath.ofType('learning')).slice(1, -1);
  within(Math.min(...moves), 200, 300, 'the bar moves often, but not with each frame');
  within(Math.max(...moves), 200, 300, 'the bar moves often, but not with each frame');
  const last = w.sent.at(-1);
  equal(Object.keys(last), ['type', 'id', 'print']);
  assert.ok(Array.isArray(last.print), 'a message is JSON, which has no Float32Array');
  near(last.print[0], 1, 1e-3);
  allOff(w);
  const { length } = w.sent;
  await read(w, VOICE, 2500);
  assert.strictEqual(w.sent.length, length, 'and it is over');
});

test('the voice that was learnt is the one that is heard', async () => {
  const w = await lesson();
  for (let n = 0; n < 12 && !w.ofType('learnt').length; n += 1) await read(w, VOICE, 2500);
  const { print } = w.ofType('learnt')[0];
  w.id = 's1';
  await w.start({ to: 'me', print });
  equal([(await w.say(VOICE, 2000)).sound.lock, (await w.say(STRANGER, 2000)).sound.lock], ['heard', 'other']);
});

test('somebody who takes a breath is told as well, so that the worker stays awake', async () => {
  const w = await lesson();
  let last = 0;
  for (let at = 0; at < 30000; at += FRAME_MS) {
    const before = w.sent.length;
    await w.play(at > 10000 && at < 13000 ? VOICE : ROOM, FRAME_MS);
    if (w.sent.length > before) last = w.clock.at;
    assert.ok(w.clock.at - last <= 5000, `nothing since ${last}, at ${w.clock.at}`);
  }
  assert.ok(w.ofType('learning').at(-1).ms > 2000, 'and what is learnt is not forgotten meanwhile');
});

test('without a microphone the worker hears why', async () => {
  for (const state of ['prompt', 'denied']) {
    const w = await lesson({ state });
    equal([w.sent, w.mics.length], [[{ type: 'unlearnt', id: 'l1', why: 'denied', state }], 0]);
    allOff(w);
  }
  for (const [error, why] of [['NotFoundError', 'no_mic'], ['NotReadableError', 'busy'], ['NotAllowedError', 'denied'], ['TypeError', 'failed']]) {
    const w = await lesson({ error });
    equal(w.sent, [{ type: 'unlearnt', id: 'l1', why }]);
    allOff(w);
  }
});

/** What the lesson came to, after its last 'learning'. */
const outcome = (w) => w.sent.filter((message) => message.type !== 'learning');

test('a microphone that is lost, and a model that does not run, end it', async () => {
  const lost = await lesson();
  await read(lost, VOICE, 2500);
  lost.lost();
  equal(outcome(lost), [{ type: 'unlearnt', id: 'l1', why: 'mic_lost' }]);
  allOff(lost);
  const broken = await lesson({ broken: true });
  await read(broken, VOICE, 2500);
  equal(outcome(broken), [{ type: 'unlearnt', id: 'l1', why: 'broken' }]);
  allOff(broken);
  const none = await lesson({}, { lock: null });
  equal([none.sent, none.mics.length], [[{ type: 'unlearnt', id: 'l1', why: 'broken' }], 0], 'nor does it begin where the lock is not offered');
  allOff(none);
});

test('of two voices, or of nobody, comes no voice', async () => {
  const two = await lesson();
  for (let n = 0; n < 12 && two.host.busy(); n += 1) await read(two, n % 2 ? STRANGER : VOICE, 2500);
  equal(outcome(two), [{ type: 'unlearnt', id: 'l1', why: 'mixed' }]);
  allOff(two);
  const nobody = await lesson();
  await nobody.play(ROOM, QUIET_MS + 1000);
  equal(outcome(nobody), [{ type: 'unlearnt', id: 'l1', why: 'mixed' }]);
  allOff(nobody);
});

test('cancelled, it ends without a word', async () => {
  const w = await lesson();
  await read(w, VOICE, 2500);
  w.host.handle({ type: 'cancel', id: 'l0' });
  assert.ok(w.host.busy(), 'only by its own number');
  w.tell('cancel');
  equal(outcome(w), []);
  allOff(w);
  const { length } = w.sent;
  await read(w, VOICE, 2500);
  await w.pass(5000);
  assert.strictEqual(w.sent.length, length);
  // Before the microphone is on, too: it opens only after that here.
  let opens = null;
  const early = await lesson({ opening: new Promise((resolve) => { opens = resolve; }) });
  early.tell('cancel');
  opens();
  await flush();
  equal([early.sent, early.mics.length], [[], 1]);
  allOff(early);
});

test('it ends a session, and a session ends it', async () => {
  const w = createRig();
  await w.start({ to: 'starter', print: null });
  await w.play(VOICE, 1000);
  const { length } = w.sent;
  w.host.handle({ type: 'learn', id: 'l1' });
  await flush();
  equal(w.sent.slice(length), [{ type: 'learning', id: 'l1', ms: 0, of: SAVED_MS }], 'the session says nothing more');
  equal([w.mics.map((mic) => mic.closed), w.speakers.map((model) => model.closed)], [[1, 0], [1, 0]]);
  await w.start({ to: 'me', print: SAVED });
  equal(w.sent.slice(-2), [{ type: 'unlearnt', id: 'l1', why: 'ended' }, { type: 'open', id: 's1' }]);
  equal([w.mics.map((mic) => mic.closed), w.speakers.map((model) => model.closed)], [[1, 1, 0], [1, 1, 0]]);
  assert.strictEqual((await w.say(VOICE, 1000)).sound.lock, 'heard');
});

test('a second one begins anew', async () => {
  const w = await lesson();
  await read(w, VOICE, 2500);
  w.id = 'l2';
  w.tell('learn');
  await flush();
  equal(w.sent.slice(-2), [{ type: 'unlearnt', id: 'l1', why: 'ended' }, { type: 'learning', id: 'l2', ms: 0, of: SAVED_MS }]);
  equal([w.mics.map((mic) => mic.closed), w.speakers.map((model) => model.closed)], [[1, 0], [1, 0]]);
});
