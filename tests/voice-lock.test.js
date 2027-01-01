'use strict';

/**
 * offscreen/voice-lock.js: whom the lock learns and what of a sentence it lets
 * through, with signatures made of numbers. Then the same lock in
 * offscreen/voice-host.js, with a microphone, a speaker model and a clock made
 * of numbers too: what of whose speech is sent, what is not, what shows, and
 * what happens when the model is late or fails.
 *
 * The first two parts are the Android app's own tests (VoiceLockTest.kt and
 * LockedEarTest.kt), one for one and with the same numbers, but for those about
 * the phone's own sound, which changes nothing in a browser. The last part is
 * about what only the extension has: dictation, and the messages between the
 * host and the worker.
 *
 * Run: node tests/voice-lock.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const {
  Host, Lock, FRAME_MS, FRAME, VOICE, STRANGER, ROOM, SAVED,
  noise, who, msOf, msOfAll, quietAtEnd, createRig, talking, onlyMe, learnt, flush
} = require('./helpers/voice-lock-rig.js');

const { LIMITS, alike, unit, bar, judge, createLock } = Lock;
const { cutMs: CUT_MS, idleMs: IDLE_MS, silenceMs: SILENCE_MS } = Host.LIMITS;
const HOP = LIMITS.hop;
const equal = assert.deepStrictEqual;
const near = (value, expected, by, message) => assert.ok(Math.abs(value - expected) <= by, `${message || 'it is'}: ${value}, not ${expected}`);
const within = (value, from, to, message) => assert.ok(value >= from && value <= to, `${message || 'it is'}: ${value}, not ${from} to ${to}`);

// ---------------------------------------------------------------------------
// The lock itself
// ---------------------------------------------------------------------------

/** A signature that is `score` alike to the owner's. `turn` makes two of them differ otherwise. */
function like(score, turn = 1) {
  const print = new Float32Array(4);
  print[0] = score;
  print[turn] = Math.sqrt(1 - score * score);
  return print;
}
const OWNER = like(1);
const hops = (count) => [[0, count * HOP]];

/** What is made of a sentence, by how alike each of its pieces is to the owner. */
function judged(scores, least = LIMITS.heard, saved = false) {
  const end = (scores.length + 1) * HOP;
  const pieces = scores.map((score, i) => ({ from: i * HOP, to: Math.min(i * HOP + LIMITS.piece, end), print: like(score) }));
  return judge(OWNER, pieces, 0, end, least, saved);
}
/** The hops that are heard. */
const heardIn = ({ keep }) => keep.flatMap(([from, to]) => Array.from({ length: Math.ceil(to / HOP) - from / HOP }, (_, i) => from / HOP + i));

function said(lock, n, prints, ms, ignored = false) {
  lock.heard(n, prints, ms);
  lock.sorted(n, ignored);
}
const likeness = (lock, print) => alike(lock.voice().print, print);

// ---- whom it learns ----

test('one command is enough to know a voice', () => {
  const lock = createLock();
  assert.strictEqual(lock.voice(), null);
  lock.heard(1, [OWNER], 599);
  assert.strictEqual(lock.voice(), null, 'less than that tells nothing of it');
  lock.heard(2, [OWNER], 600);
  near(likeness(lock, OWNER), 1, 1e-6, 'at once, and not only when it is sorted');
  assert.strictEqual(lock.voice().ms, 600);
});

test('a voice that is little known has a lower bar', () => {
  const lock = createLock();
  said(lock, 1, [OWNER], 2999);
  equal([true, false].map((short) => bar(lock.voice(), short)), [0.20, 0.20]);
  said(lock, 2, [OWNER], 600);
  equal([true, false].map((short) => bar(lock.voice(), short)), [0.25, 0.30]);
});

test('what was not meant for FSB is taken back', () => {
  const lock = createLock();
  lock.heard(1, [OWNER], 9000);
  const known = lock.voice();
  assert.ok(lock.holds(known));
  lock.sorted(1, true);
  assert.strictEqual(lock.voice(), null);
  assert.ok(!lock.holds(known), 'nor is anybody to be compared with it');
  lock.heard(2, [like(0.1)], 900);
  near(likeness(lock, like(0.1)), 1, 1e-6, 'whoever speaks next is the one');
  assert.ok(!lock.holds(known));
});

test('only what that sentence taught is taken back', () => {
  const lock = createLock();
  lock.heard(1, [OWNER], 2000);
  const known = lock.voice();
  lock.heard(2, [like(0.8)], 1000);
  assert.strictEqual(lock.voice().ms, 3000);
  lock.sorted(2, true);
  assert.strictEqual(lock.voice().ms, 2000);
  near(likeness(lock, OWNER), 1, 1e-6);
  assert.ok(lock.holds(known), 'it is the same voice still');
  lock.sorted(2, true);
  assert.strictEqual(lock.voice().ms, 2000, 'once');
  lock.sorted(1, false);
  lock.sorted(1, true);
  assert.strictEqual(lock.voice().ms, 2000, 'what was meant stays');
});

test('nothing of a voice stays once all it said was ignored', () => {
  // Two sentences of a video, and neither is meant for FSB.
  for (const second of [1300, 4000]) {
    const lock = createLock();
    lock.heard(1, [OWNER, OWNER], 4000);
    lock.heard(2, [OWNER, OWNER], second);
    lock.sorted(1, true);
    lock.sorted(2, true);
    assert.strictEqual(lock.voice(), null, `${second}`);
  }
  const lock = createLock();
  for (const n of [1, 2, 3, 4]) lock.heard(n, [OWNER], 1000);
  for (const n of [1, 2, 3, 4]) lock.sorted(n, true);
  assert.strictEqual(lock.voice(), null);
});

test('it is unsure while all of it may still be taken back', () => {
  const lock = createLock();
  assert.strictEqual(lock.unsure(), false);
  lock.heard(1, [OWNER], 1000);
  assert.strictEqual(lock.unsure(), true);
  lock.heard(2, [OWNER], 1000);
  lock.sorted(1, false);
  assert.strictEqual(lock.unsure(), false, 'the first one stays');
  lock.sorted(2, true);
  assert.strictEqual(lock.unsure(), false);
  lock.wipe();
  lock.heard(3, [OWNER], 1000);
  lock.sorted(3, true);
  assert.strictEqual(lock.unsure(), false, 'there is nothing to be unsure of');
});

test('two voices in one sentence teach nothing', () => {
  const lock = createLock();
  said(lock, 1, [OWNER, like(0.24)], 9000);
  assert.strictEqual(lock.voice(), null);
  said(lock, 2, [OWNER, like(0.26)], 9000);
  assert.notStrictEqual(lock.voice(), null);
});

test('until it is well known, only the same voice is added', () => {
  const lock = createLock();
  said(lock, 1, [OWNER], 2000);
  said(lock, 2, [like(0.34)], 2000);
  assert.strictEqual(lock.voice().ms, 2000, 'another one spoke second');
  said(lock, 3, [like(0.36)], 2000);
  assert.strictEqual(lock.voice().ms, 4000);
  assert.ok(likeness(lock, like(0.36)) > 0.5);
});

test('a signature has length one, is a copy, and silence has none', () => {
  const told = Float32Array.of(3, 4);
  const made = unit(told);
  near(alike(made, made), 1, 1e-6);
  told.fill(9);
  near(made[0], 0.6, 1e-6);
  assert.strictEqual(unit(new Float32Array(2)), null);
  assert.strictEqual(unit(Float32Array.of(NaN, 1)), null);
});

test('it goes on learning, piece by piece, from what is surely the same voice', () => {
  const lock = createLock();
  said(lock, 1, [OWNER], 3000);
  lock.heard(2, [like(0.44)], 4000);
  near(likeness(lock, OWNER), 1, 1e-6, 'not sure enough');
  const other = like(0.6);
  lock.heard(3, [like(0.1), other], 4000);
  assert.ok(likeness(lock, other) > 0.6 + 0.01, 'towards the sure one');
  assert.ok(likeness(lock, like(0.1)) < 0.1 + 0.25, 'and only that');
  assert.strictEqual(lock.voice().ms, 3750, 'a piece counts as what it adds');
});

test('it stops learning after a minute', () => {
  const lock = createLock();
  said(lock, 1, [OWNER], 3000);
  for (let n = 2; n < 202; n += 1) lock.heard(n, [OWNER], 750);
  assert.strictEqual(lock.voice().ms, 60000);
  for (let n = 300; n < 500; n += 1) lock.heard(n, [like(0.5)], 750);
  near(likeness(lock, OWNER), 1, 1e-6);
});

test('it forgets for good', () => {
  const lock = createLock();
  lock.heard(1, [OWNER], 9000);
  const known = lock.voice();
  lock.wipe();
  assert.strictEqual(lock.voice(), null);
  assert.ok(!lock.holds(known));
  lock.heard(1, [OWNER], 700);
  lock.sorted(1, false);
  assert.strictEqual(lock.voice().ms, 700, 'nothing from before comes back');
});

test('nothing from before a wipe is taken back after it', () => {
  const lock = createLock();
  lock.heard(1, [OWNER], 2000);   // is still being sorted
  lock.wipe();
  lock.heard(2, [OWNER], 2500);
  lock.sorted(1, true);
  assert.strictEqual(lock.voice().ms, 2500);
});

// ---- what it lets through ----

test('a sentence is heard as a whole from the bar on', () => {
  const heard = judged([0.31, 0.31, 0.31]);
  equal(heard.keep, hops(4));
  near(heard.score, 0.31, 1e-6);
  const ignored = judged([0.29, 0.29, 0.29]);
  equal(ignored.keep, []);
  near(ignored.score, 0.29, 1e-6);
  assert.strictEqual(judged([0.27], LIMITS.heardShort).keep.length, 1, 'a short one has a lower bar');
});

test('who talks on after the user is cut out', () => {
  const told = judged([0.7, 0.7, 0.05, 0.05, 0.05]);
  // The third hop is half the user's and half not.
  equal(heardIn(told), [0, 1, 2]);
  assert.ok(told.strangeEnd);
  assert.ok(told.score > 0.55, 'the score is of what is left');
});

test('the bars of a cut', () => {
  equal(heardIn(judged([0.7, 0.7, 0.15, 0.15, 0.15])), [0, 1, 2]);
  equal(heardIn(judged([0.7, 0.7, -0.16, 0.2, 0.1])), [0, 1, 2], '0.27 beside them is not');
  equal(heardIn(judged([0.7, 0.3, 0.3, 0.7, 0.05, 0.05, 0.05])), [0, 1, 2, 3, 4], "a lower hop of the user's stays");
});

test('a word from somebody else is not worth a hole', () => {
  equal(judged([0.7, 0.05, 0.7, 0.7]).keep, hops(5));
});

test("what is left after a cut has to be clearly the user's", () => {
  // A stranger whose voice comes near the user's for a moment.
  equal(judged([0.33, 0.33, 0.1, 0.1, 0.1]).keep, []);
  assert.strictEqual(judged([0.33, 0.33]).keep.length, 1, 'without a cut the same score is enough');
});

test('the clear part of a sentence that is too unlike as a whole is heard', () => {
  // Between the bars: nobody it knows, and nobody who clearly is another.
  const told = judged([0.22, 0.22, 0.22, 0.4, 0.4, 0.4, 0.22, 0.22, 0.22]);
  equal(heardIn(told), [4, 5], 'the hops that are clear, and not their neighbours');
  near(told.score, 0.4, 1e-6);
  equal(heardIn(judged([0.22, 0.22, 0.22, 0.4, 0.4, 0.22, 0.22, 0.22])), [], 'one hop alone is too little');
});

/** The pieces of a part whose lead is one piece long. */
const afterLead = (scores) => scores.map((score, i) => ({ from: i * HOP - LIMITS.piece, to: (i + 2) * HOP - LIMITS.piece, print: like(score) }));

test('the end of the part before is judged with it and not heard again', () => {
  equal(judge(OWNER, afterLead([0.7, 0.7, 0.7]), LIMITS.piece, 2 * HOP, LIMITS.heard).keep, hops(2));
});

test('it says how far the voice it knows was clearly there', () => {
  assert.strictEqual(judged([0.6, 0.28, 0.28, 0.28], LIMITS.clear).clearTo, 2 * HOP, 'the hop between them is half theirs');
  assert.strictEqual(judged([0.6, 0.6]).clearTo, 3 * HOP, 'up to the end, and no further');
  assert.strictEqual(judged([0.3, 0.3]).clearTo, 0);
  assert.strictEqual(judge(OWNER, afterLead([0.9, 0.1, 0.1]), LIMITS.piece, 2 * HOP, LIMITS.heard).clearTo, 0, 'what was before does not count');
});

test('a higher bar holds for what is found inside a sentence too', () => {
  assert.strictEqual(judged([0.22, 0.22, 0.38, 0.38, 0.38, 0.22, 0.22]).keep.length, 1);
  assert.strictEqual(judged([0.22, 0.22, 0.38, 0.38, 0.38, 0.22, 0.22], 0.40).keep.length, 0);
});

test('with a saved voice no stretch of a sentence is carried by the rest of it', () => {
  const cut = (...scores) => judged(scores, LIMITS.heardSaved, true);
  // 0.22 is too much for a clear stranger, and all of it comes to 0.44.
  equal(judged([0.65, 0.65, 0.65, 0.65, 0.22, 0.22, 0.22], LIMITS.heardSaved).keep, hops(8));
  equal(cut(0.65, 0.65, 0.65, 0.65, 0.22, 0.22, 0.22).keep, hops(5), "the one between is half the owner's");
  equal(cut(0.22, 0.22, 0.22, 0.65, 0.65, 0.65, 0.65).keep, [[3 * HOP, 8 * HOP]], 'before the owner');
  equal(heardIn(cut(0.65, 0.65, 0.22, 0.22, 0.22, 0.22, 0.65, 0.65)), [0, 1, 2, 6, 7, 8], 'and between their words');
  assert.strictEqual(cut(0.65, 0.20, 0.55, 0.65).keep.length, 1, 'one hop is no hole');
  assert.strictEqual(cut(0.65, 0.65, 0.38, 0.38, 0.38, 0.65).keep.length, 1, "nor are the owner's weaker words");
  const on = cut(0.65, 0.65, 0.65, 0.65, 0.22, 0.22, 0.22);
  assert.ok(!on.strangeEnd, 'it does not end the sentence: it may be the owner after all');
  near(on.score, 0.61, 0.01);
  assert.strictEqual(cut(0.38, 0.38, 0.38).keep.length, 0, 'nobody');
});

test('a sentence shorter than a piece is one hop or two', () => {
  const short = (score) => judge(OWNER, [{ from: 0, to: 10000, print: like(score) }], 0, 10000, LIMITS.heardShort).keep;
  equal(short(0.5), [[0, 10000]]);
  equal(short(0.1), [], 'nothing else can be cut from it');
});

// ---------------------------------------------------------------------------
// The lock in the host, as on the phone
// ---------------------------------------------------------------------------

/** What the lock made of a finished sentence, or null without a lock. */
const heed = (final) => final.sound.lock || null;
/** From how many transcripts its words are. */
const parts = (final) => final.text.split('Words').length - 1;
const sentAndShown = (w) => [w.calls.length, w.movedMs];
const longest = (clips) => Math.max(...clips.map((clip) => clip.length));
const idle = (w) => w.ofType('idle').length > 0;
/** How long `more` goes on, from `played` on, until nobody has spoken for too long: in ms, or twice that when it does not end. */
async function untilIdle(w, more, played = 0) {
  while (!idle(w) && played < 2 * IDLE_MS) played += await more();
  return played;
}
// Minutes of a voice take their time to be heard here too. Where it is tried in many ways, most begin after some silence.
const SILENT = 200000;

test('with everybody to be heard no model is asked and nothing is noted', async () => {
  const w = await talking({ to: 'everyone', print: null });
  assert.strictEqual(heed(await w.say(VOICE, 4000)), null);
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), null);
  assert.strictEqual(w.asked, 0);
  assert.ok(w.movedMs > 6000);
});

test('nothing a stranger says is sent anywhere, and the pill does not move', async () => {
  const w = await learnt();
  const other = await w.say(STRANGER, 4000);
  assert.strictEqual(w.calls.length, 0, 'not one request');
  equal([other.text, other.sound.dropped, heed(other)], ['', 'other_voice', 'other']);
  assert.ok(!('failed' in other), 'it did not fail');
  equal(w.ofType('speech').map((message) => message.on), [true, false], 'the session still learns that it began and ended');
  assert.strictEqual(w.movedMs, 0, 'not for a moment');
  assert.strictEqual(w.failed, 0, 'nor does it say anything');
  assert.ok((await w.say(VOICE, 2000)).text, 'the user is heard as before');
  assert.ok(w.movedMs > 0);
});

test('whoever starts is the user, and each talk starts anew', async () => {
  const w = await talking();
  await w.say(STRANGER, 4000);
  assert.strictEqual(heed(await w.say(VOICE, 4000)), 'other');
  await w.start({ to: 'starter', print: null });
  assert.strictEqual(heed(await w.say(VOICE, 4000)), 'learning');
});

test('one short command is enough to ignore whoever speaks next', async () => {
  // "Open the clock" holds about a second of a voice, and whoever speaks next is not to be heard.
  const w = await talking();
  assert.strictEqual(heed(await w.say(VOICE, 1000)), 'learning');
  assert.ok(w.movedMs >= 1000, 'it shows as it is spoken');
  w.calls.length = 0;
  w.movedMs = 0;
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'other');
  assert.ok(w.verdicts.at(-1).score < 0.1, `they are not alike: ${w.verdicts.at(-1).score}`);
  equal(sentAndShown(w), [0, 0]);
  assert.strictEqual(heed(await w.say(VOICE, 1000)), 'heard');
});

test('a word that is too short to know a voice by locks nobody out', async () => {
  const w = await talking();
  await w.say(VOICE, 500);
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'learning');
  assert.strictEqual(heed(await w.say(VOICE, 4000)), 'other', 'that one was long enough');
});

test('a voice that is little known is heard more easily', async () => {
  const w = await talking();
  await w.say(VOICE, 1000);
  w.likes(() => 0.22);
  w.calls.length = 0;
  w.movedMs = 0;
  const first = await w.say(VOICE, 4000);
  equal([heed(first), parts(first)], ['heard', 1]);
  equal(sentAndShown(w), [1, 0], 'but nothing of it shows before it is over');
  // Eight seconds of a voice would be well known, and have a higher bar.
  for (let n = 0; n < 2; n += 1) assert.strictEqual(heed(await w.say(VOICE, 4000)), 'heard', 'nor does it teach, so far from the voice it knows');
  const well = await learnt();
  well.likes(() => 0.34);
  assert.strictEqual(heed(await well.say(VOICE, 4000)), 'heard');
  equal(sentAndShown(well), [1, 0], 'nor does one that is not clear yet');
  well.likes(() => 0.22);
  assert.strictEqual(heed(await well.say(VOICE, 4000)), 'other');
});

test('what is not meant for FSB teaches no voice', async () => {
  const w = await talking();
  w.ignored = true;
  for (let n = 0; n < 3; n += 1) assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'learning');
  w.ignored = false;
  await w.say(VOICE, 4000);
  assert.strictEqual(heed(await w.say(VOICE, 4000)), 'heard');
});

test('a voice that is taken back ignores nobody, whoever speaks by then', async () => {
  // The user speaks while FSB still thinks about what the video said.
  for (const before of [500, 2000]) {
    const w = await talking();
    w.sorts = () => {};
    const { n } = await w.say(STRANGER, 3000);
    w.calls.length = 0;
    w.movedMs = 0;
    await w.talk(VOICE, before);
    equal(sentAndShown(w), [0, 0], 'it is compared with the video');
    await w.sorted(n, true);
    await w.talk(VOICE, 2000);
    assert.ok(w.movedMs >= 1900, `${before}: it shows`);
    await w.play(ROOM, 900);
    const user = w.finals().at(-1);
    assert.strictEqual(heed(user), 'learning', `${before}`);
    assert.ok(msOf(w.done.at(-1), 0) >= (before + 2000) * 4 / 5, `${before}: from the first word on`);
    await w.sorted(user.n, false);
    assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'other', `${before}: and it is the user's talk`);
  }
});

test('nor whoever has spoken by then', async () => {
  // Their command is over by then. Short ones are no exception, whether or not a task works.
  for (const ms of [500, 1000, 2000]) {
    for (const working of [false, true]) {
      const w = await talking();
      w.tell('working', { on: working });
      w.sorts = () => {};
      const { n } = await w.say(STRANGER, 3000);
      w.calls.length = 0;
      await w.talk(VOICE, ms);
      await w.play(ROOM, 1500);
      equal([w.finals().length, w.calls.length], [1, 0], `${ms}: nobody says yet that they were ignored`);
      await w.sorted(n, true);
      await w.play(ROOM, 40);
      const user = w.finals().at(-1);
      equal([user.n, heed(user), 'stopOnly' in user], [2, 'learning', false], `${ms} ${working}`);
      assert.ok(user.text);
    }
  }
});

/** Of what was written down at the end of a sentence, how much is the user's, in ms. What is in two sentences counts twice. */
const written = (w) => w.done.reduce((sum, clip) => sum + msOf(clip, 0), 0);
/** A video has said something, which is sorted `ms` later and ignored. It talks on for `video` ms, and the user after it. */
async function into(ms, video, user, delay = 0) {
  const w = await talking();
  w.sorts = (n) => { if (n === 1) w.clock.set(() => w.tell('sorted', { n, ignored: true }), ms); };
  await w.say(STRANGER, 1500);
  w.done.length = 0;
  w.delay = delay;
  await w.play(STRANGER, video);
  await w.play(VOICE, user);
  return w;
}

test("what was cut out of a video's sentence is heard once that voice is taken back", async () => {
  for (const ms of [500, 2500, 3500, 4500, 6000]) {
    const w = await into(ms, 1500, 1500);
    await w.play(ROOM, 7000);
    equal([w.finals().length, heed(w.finals().at(-1)), written(w)], [2, 'learning', 1500], `sorted after ${ms} ms`);
  }
});

test('a command that ended such a sentence is in both of them, and is written down once', async () => {
  for (const delay of [0, 400]) {
    for (const video of [1500, 2000]) {
      for (const user of [3100, 4000, 6000]) {
        const w = await into(6000, video, user, delay);
        await w.play(ROOM, 9000);
        equal([w.finals().map(heed), written(w)], [['learning', 'learning', 'learning'], user], `${delay} ${video} ${user}`);
      }
    }
  }
});

test('nor is anything missing when the command goes on past the cut', async () => {
  const w = await into(6000, 1500, 4000);
  await w.talk(VOICE, CUT_MS + 4000);
  await w.play(ROOM, 900);
  equal([w.finals().length, parts(w.finals().at(-1)), written(w)], [3, 2, 4000 + (CUT_MS + 4000) * 4 / 5]);
});

test('whoever stops as it ends loses nothing that was judged', async () => {
  for (const delay of [0, 400]) {
    const w = await into(6000, 2000, 2260, delay);
    await w.play(ROOM, 9000);
    equal(w.finals().filter((final) => final.text).map(heed), ['learning', 'learning'], 'no words came after it');
    within(written(w), 2200, 2260, `${delay}: of 2260 ms`);
  }
});

test('what is said after a pause is not taken for the end of the sentence before', async () => {
  for (const delay of [0, 400]) {
    for (const pause of [300, 700, 1000, 3000]) {
      const w = await into(7500, 2000, 2260, delay);
      await w.play(ROOM, pause);
      await w.play(VOICE, 2000);
      await w.play(ROOM, 9000);
      equal(w.finals().filter((final) => final.text).map(heed), ['learning', 'learning', 'learning'], `${delay} ${pause}`);
      within(written(w), 4200, 4260, `${delay}: after ${pause} ms, of 4260 ms`);
    }
  }
});

test('what nobody could write down the first time is in the next sentence', async () => {
  for (const reply of ['', { ok: false, reason: 'bad_reply' }]) {
    const w = await into(6000, 1500, 4000);
    const { says } = w;
    w.says = (clip) => (w.done.length === 1 ? reply : says(clip));
    await w.play(ROOM, 9000);
    equal(w.finals().length, 3);
    assert.ok(msOf(w.done[0], 0) + msOf(w.done.at(-1), 0) >= 4000 + 1000, `${w.done.map((clip) => msOf(clip, 0))}`);
  }
});

test('a sentence with a cut waits for the one before it too, and keeps the cut if that one counted', async () => {
  for (const sorted of [true, false]) {
    const w = await talking();
    w.sorts = () => {};
    await w.say(VOICE, 1000);
    await w.talk(VOICE, 3000);
    await w.talk(STRANGER, 4000);
    assert.strictEqual(w.finals().length, 1, 'nobody says yet whose voice it knows');
    if (sorted) { await w.sorted(1, false); await w.play(ROOM, 40); } else await w.play(ROOM, 5000);
    const user = w.finals()[1];
    equal([user.n, heed(user)], [2, 'heard'], `${sorted}`);
    assert.ok(msOf(w.done[1], 0) >= 2300 && msOf(w.done[1], 1) <= 1100, `the user's alone: ${[0, 1].map((one) => msOf(w.done[1], one))}`);
  }
});

test('somebody else is ignored as soon as the first command is sorted, and a later one at once', async () => {
  const w = await talking();
  w.sorts = () => {};
  await w.say(VOICE, 1000);
  await w.talk(STRANGER, 2000);
  await w.play(ROOM, 900);
  assert.strictEqual(w.finals().length, 1);
  await w.sorted(1, false);
  assert.strictEqual(w.finals().length, 1, 'not in the middle of the sorting');
  await w.play(ROOM, 40);
  assert.strictEqual(heed(w.finals().at(-1)), 'other');
  equal([w.done.length, w.movedMs <= 1700], [1, true], 'nothing of them was sent, and nothing showed');
  assert.strictEqual(heed(await w.say(STRANGER, 2000)), 'other');
  assert.strictEqual(w.clock.timers.length, 0, 'no timer is left');
});

test('whoever waits to be judged is heard with everyone, and gone with the talk', async () => {
  for (const open of [true, false]) {
    const w = await talking();
    w.sorts = () => {};
    await w.say(VOICE, 1000);
    await w.say(STRANGER, 2000);
    w.tell(open ? 'everyone' : 'cancel');
    await w.play(ROOM, 40);
    assert.strictEqual(heed(w.finals().at(-1)), open ? 'open' : 'learning');
  }
});

// ---- what the pill shows ----

test('the pill moves for the user once it knows them, and as long as they speak', async () => {
  const w = await learnt();
  await w.talk(VOICE, 1000);
  assert.strictEqual(w.movedMs, 0, 'not known yet');
  await w.talk(VOICE, 1000);
  within(w.movedMs, 400, 1000);
  const from = w.movedMs;
  await w.talk(VOICE, CUT_MS);
  assert.strictEqual(w.movedMs, from + CUT_MS, 'a long sentence is known from its first part on');
});

test('it stands still again when somebody else talks on', async () => {
  const w = await learnt();
  await w.talk(VOICE, 3000);
  let waited = 0;
  while (!w.finals().length) { await w.play(STRANGER, 20); waited += 20; }
  const moved = w.movedMs;
  assert.ok(waited <= 3000, `after ${waited} ms`);
  const told = w.sent.length;
  await w.talk(STRANGER, 10000);
  assert.strictEqual(w.movedMs, moved, 'nothing of the video shows');
  assert.ok(!w.sent.slice(told).some((message) => message.type === 'words'));
});

test('nor does it move for somebody half alike who talks on', async () => {
  // Too alike to be cut out, and not alike enough to be shown.
  const w = await learnt();
  w.likes((piece) => (piece < 3 ? 0.6 : 0.28));
  await w.talk(VOICE, 4000);
  const moved = w.movedMs;
  await w.talk(VOICE, 12000);
  assert.ok(w.movedMs - moved <= 1000, `${moved}, then ${w.movedMs}`);
  assert.ok(longest(w.calls) <= 5 * HOP, `${longest(w.calls)}`);
  assert.ok(w.hidden);
  w.likes(() => 0.6);
  await w.talk(VOICE, 3000);
  assert.ok(!w.hidden, 'and for the user again');
});

test('what is only half alike is heard at the end, and does not show before', async () => {
  // What shows is never less sure than LIMITS.clear, or the words of many another would stand there for a moment.
  const w = await learnt();
  w.likes((piece) => (piece < 5 ? 0.29 : 0.38));
  await w.talk(VOICE, 7500);
  const live = longest(w.calls) / FRAME * FRAME_MS;
  await w.play(ROOM, 900);
  equal(w.finals().map(heed), ['heard']);
  within(live, 1000, 4500);
  assert.strictEqual(w.done.length, 1);
  assert.ok(msOfAll(w.done[0]) > 7000);
});

test('whoever began before a voice was taken back is compared with nobody, though the next is known by then', async () => {
  const w = await talking();
  w.sorts = () => {};
  await w.say(STRANGER, 2000);   // a video, and that is found out only later
  w.slow = true;
  await w.talk(VOICE, 1000);
  await w.play(ROOM, 700);
  await w.play(STRANGER, 300);
  await w.sorted(1, true);
  await w.answer();
  w.slow = false;
  assert.strictEqual(heed(w.finals()[1]), 'learning', 'the user teaches');
  await w.talk(STRANGER, 2000);
  await w.play(ROOM, 900);
  assert.strictEqual(heed(w.finals()[2]), 'learning');
});

test('whoever begins before the first command is learnt is hidden from then on', async () => {
  const w = await talking();
  w.delay = 900;   // the model is slow, and the next one begins before it has answered
  await w.talk(VOICE, 1000);
  await w.play(ROOM, 800);
  w.movedMs = 0;
  await w.talk(STRANGER, 6000);
  within(w.movedMs, 20, 600);
  await w.play(ROOM, 2000);
  assert.strictEqual(heed(w.finals().at(-1)), 'other');
  equal(w.done.map((clip) => msOf(clip, 1)), [0], 'only the command was written down');
});

test("the user's words show while they speak, and no clip is sent twice", async () => {
  const w = await learnt();
  assert.strictEqual(heed(await w.say(VOICE, 6000)), 'heard');
  const sizes = w.calls.map((clip) => clip.length);
  assert.ok(sizes.length > 2, `there were some on the way: ${sizes}`);
  const live = sizes.slice(0, -1);
  assert.ok(live.every((size, i) => i === 0 || size > live[i - 1]), `each has more in it than the one before: ${live}`);
  assert.ok(w.ofType('words').length, 'the first words do not wait for the end');
});

test("a video that never pauses does not hold the user's command back", async () => {
  const w = await learnt();
  await w.talk(VOICE, 3000);
  let waited = 0;
  while (!w.finals().length && waited < 10000) { await w.talk(STRANGER, 500); waited += 500; }
  within(waited, 1500, 3000, 'it ended after');
  equal(w.finals().map(heed), ['heard']);
  assert.ok(msOf(w.calls.at(-1), 0) >= 2300, `all of the user's: ${msOf(w.calls.at(-1), 0)}`);
  // The hop after the user's last word is judged with it, and so may be kept.
  for (const clip of w.calls) assert.ok(msOf(clip, 1) <= 1100, `of the other less than a piece: ${msOf(clip, 1)}`);
  // The video goes on, and nothing more is sent.
  const calls = w.calls.length;
  await w.talk(STRANGER, 20000);
  assert.strictEqual(w.calls.length, calls);
});

test('what is sent while the user speaks into a video is theirs alone', async () => {
  const w = await learnt();
  await w.talk(STRANGER, 3000);
  await w.talk(VOICE, 3000);
  await w.talk(STRANGER, 4000);
  await w.play(ROOM, 900);
  assert.ok(w.calls.length > 2);
  for (const clip of w.calls) assert.ok(msOf(clip, 1) <= 1500, `of the video: ${msOf(clip, 1)}`);
});

test('a video the user talks over all evening is not learnt', async () => {
  // The pieces beside a cut are half the user's and half the video's, and would teach it a little with each command.
  const w = await learnt();
  for (let n = 0; n < 12; n += 1) {
    await w.talk(STRANGER, 5000);
    await w.talk(VOICE, 2000);
    await w.talk(STRANGER, 5000);
    await w.play(ROOM, 900);
  }
  assert.ok(w.finals().filter((final) => heed(final) === 'heard').length >= 12);
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'other', 'as much a stranger as before');
  assert.ok(w.verdicts.at(-1).score < 0.15, `${w.verdicts.at(-1).score}`);
});

test("a command after a video's few words is heard once", async () => {
  for (const delay of [0, 100, 400]) {
    for (let video = 1500; video <= 4500; video += 220) {
      const w = await learnt();
      w.delay = delay;
      await w.play(VOICE, 1400);
      await w.play(STRANGER, video);
      await w.play(VOICE, 2000);
      await w.play(ROOM, 2000);
      within(w.done.reduce((sum, clip) => sum + msOf(clip, 0), 0), 2700, 3440, `${delay} ms, video ${video} ms`);
    }
  }
});

test("the user's words are found in the middle of a video's", async () => {
  const w = await learnt();
  await w.talk(STRANGER, 3000);
  await w.talk(VOICE, 3000);
  await w.talk(STRANGER, 4000);
  await w.play(ROOM, 900);
  equal(w.finals().filter((final) => final.text).map(heed), ['heard']);
  assert.ok(msOf(w.calls.at(-1), 0) >= 1600);
});

test('one sentence after the other begins with the end of the one it was cut from', async () => {
  const w = await learnt();
  await w.talk(VOICE, 3000);
  while (!w.finals().length) await w.talk(STRANGER, 500);
  await w.talk(VOICE, 3000);
  await w.play(ROOM, 900);
  assert.strictEqual(heed(w.finals().at(-1)), 'heard', 'a new sentence, all of it');
  assert.ok(msOf(w.calls.at(-1), 0) >= 2300);
});

test("who begins before the video's sentence is over is heard from the first word on", async () => {
  const first = await learnt();
  await first.talk(VOICE, 3000);
  let ends = 0;
  while (!first.finals().length) { await first.play(STRANGER, 20); ends += 20; }
  const w = await learnt();
  await w.talk(VOICE, 3000);
  await w.play(STRANGER, ends - 20);
  w.slow = true;
  await w.play(STRANGER, 20);
  await w.play(VOICE, 600);   // the model takes that long
  await w.answer();
  w.slow = false;
  await w.play(VOICE, 1700);
  await w.play(ROOM, 900);
  assert.strictEqual(w.finals().length, 2);
  assert.ok(msOf(w.calls.at(-1), 0) >= 2240, `${msOf(w.calls.at(-1), 0)}`);
});

test('so is who begins just before it is, and is cut out of it', async () => {
  const first = await learnt();
  await first.talk(VOICE, 3000);
  let ends = 0;
  while (!first.finals().length) { await first.play(STRANGER, 20); ends += 20; }
  const w = await learnt();
  await w.talk(VOICE, 3000);
  await w.play(STRANGER, ends - 200);
  await w.play(VOICE, 200);
  equal(w.finals().map(heed), ['heard'], 'it ends where it did');
  await w.play(VOICE, 1800);
  await w.play(ROOM, 900);
  assert.strictEqual(msOf(w.done.at(-1), 0), 2000);
});

test('words that showed for a moment are not what an ignored sentence says', async () => {
  const w = await learnt();
  w.likes((piece) => (piece === 0 ? 0.36 : 0.22));
  const final = await w.say(VOICE, 4000);
  assert.ok(w.calls.length);
  equal([final.text, heed(final)], ['', 'other']);
});

test('a noise that is taken for a stranger never shows, and leaves nobody hidden', async () => {
  const w = await learnt();
  w.likes(() => 0.05);
  const hiss = noise(0.2);
  await w.play(VOICE, 60);
  for (let n = 0; n < 8; n += 1) { await w.play(hiss, 400); await w.play(VOICE, 20); }
  await w.play(ROOM, 900);
  equal(w.finals().map((final) => final.sound.dropped), ['no_voice']);
  equal([w.movedMs, w.hidden], [0, false]);
});

// ---- what the model is asked ----

test('a short sound is repeated, and asked about before the sentence is over', async () => {
  const w = await learnt();
  w.slow = true;
  await w.talk(VOICE, 500);
  await w.play(ROOM, 300);
  assert.strictEqual(w.open.length, 1);
  assert.strictEqual(w.open[0].piece.length, LIMITS.piece);
  assert.ok(who(w.open[0].piece).slice(-30).includes(0));
});

test('every piece ends with a voice, and the last one with the sentence', async () => {
  for (const ms of [2500, 3000, 4000]) {
    const w = await learnt();
    await w.say(VOICE, ms);
    assert.ok(w.pieces.every((piece) => quietAtEnd(piece) <= 300));
    assert.ok(quietAtEnd(w.pieces.at(-1)) >= 200);
  }
});

// ---- short ones ----

test("a stranger's short word can stop a task and do nothing else", async () => {
  const w = await learnt();
  w.tell('working', { on: true });
  const other = await w.say(STRANGER, 500);
  equal([heed(other), other.stopOnly], ['short', true]);
  assert.strictEqual(w.movedMs, 0, 'it never shows');
  assert.ok(other.text, 'so it has to be written down');
  const user = await w.say(VOICE, 500);
  equal([heed(user), 'stopOnly' in user], ['heard', false]);
});

test('with nothing to stop it is not even sent', async () => {
  const w = await learnt();
  const other = await w.say(STRANGER, 500);
  equal([heed(other), 'stopOnly' in other], ['other', false]);
  assert.strictEqual(w.calls.length, 0);
});

test("a stranger's longer sentence cannot stop a task", async () => {
  const w = await learnt();
  w.tell('working', { on: true });
  assert.strictEqual(heed(await w.say(STRANGER, 2000)), 'other');
  equal(sentAndShown(w), [0, 0]);
});

test('what is short is the voice, not the sound around it', async () => {
  const w = await learnt();
  w.tell('working', { on: true });
  assert.strictEqual(heed(await w.say(STRANGER, 1000)), 'short');
});

test('a video that ends soon after it was cut off is no short word', async () => {
  for (const more of [0, 500, 1000]) {
    const w = await learnt();
    w.tell('working', { on: true });
    await w.talk(VOICE, 3000);
    while (!w.finals().length) await w.play(STRANGER, 20);
    const calls = w.calls.length;
    await w.talk(STRANGER, more);
    await w.play(STRANGER, 100);
    await w.play(ROOM, 900);
    const rest = w.finals().at(-1);
    equal([heed(rest), 'stopOnly' in rest], ['other', false], `${more}`);
    assert.strictEqual(w.calls.length, calls, 'nothing of it is sent');
  }
});

test('what is held for the next sentence is let go of when nobody speaks', async () => {
  const w = await learnt();
  w.tell('working', { on: true });
  await w.talk(VOICE, 3000);
  while (!w.finals().length) await w.play(STRANGER, 20);
  await w.play(ROOM, 5000);
  assert.strictEqual(heed(await w.say(STRANGER, 500)), 'short', 'a word long after a video was cut off is a short one');
});

test('a short sentence has a lower bar', async () => {
  const w = await learnt();
  w.likes(() => 0.27);
  assert.strictEqual(heed(await w.say(VOICE, 500)), 'heard');
  assert.strictEqual(heed(await w.say(VOICE, 3000)), 'other');
});

// ---- long ones ----

test('a video that nobody talks over is dropped at the cut', async () => {
  const w = await learnt();
  await w.talk(STRANGER, CUT_MS + 5000);
  equal(w.finals().map((final) => final.sound.dropped), ['other_voice']);
  assert.strictEqual(w.calls.length, 0);
});

test("a long sentence of the user's stays one", async () => {
  const w = await learnt();
  const final = await w.say(VOICE, CUT_MS + 6000);
  assert.strictEqual(w.finals().length, 1);
  assert.strictEqual(parts(final), 2, 'both parts');
  assert.strictEqual(heed(final), 'heard');
});

/** The user has said one short command, and is half alike to it from then on. */
async function halfAlike() {
  const w = await talking();
  await w.say(VOICE, 1500);
  for (const list of [w.sent, w.calls, w.done]) list.length = 0;
  w.likes(() => 0.28);
  return w;
}

test('nor is one cut in two whose voice is little known and only half alike', async () => {
  // At its end it is heard, so at the cut it is not nobody's.
  const w = await halfAlike();
  const final = await w.say(VOICE, CUT_MS + 14000);
  equal([w.finals().length, heed(final), parts(final)], [1, 'heard', 2]);
  assert.strictEqual(written(w), (CUT_MS + 14000) * 4 / 5, 'each word once');
});

test('a video after that does not hold it back', async () => {
  const w = await halfAlike();
  await w.talk(VOICE, CUT_MS + 1000);
  w.likes(() => 0.05);
  let waited = 0;
  while (!w.finals().length && waited < 10000) { await w.talk(STRANGER, 500); waited += 500; }
  assert.ok(waited <= 4000, `${waited}`);
  equal(w.finals().map(heed), ['heard']);
});

test('a video after a long sentence does not hold it back', async () => {
  const w = await learnt();
  await w.talk(VOICE, CUT_MS - 1000);
  let waited = 0;
  while (!w.finals().length && waited < 10000) { await w.talk(STRANGER, 500); waited += 500; }
  assert.ok(waited <= 4000, `${waited}`);
  assert.strictEqual(w.finals().length, 1);
  assert.strictEqual(parts(w.finals()[0]), 1);
  assert.ok(!('dropped' in w.finals()[0].sound));
});

test('a last word after the cut is judged with what came before it', async () => {
  const w = await learnt();
  await w.talk(STRANGER, 3000);
  await w.talk(VOICE, CUT_MS - 3500);
  await w.play(STRANGER, 400);
  await w.play(ROOM, 900);
  equal(w.finals().map(parts), [2]);
});

test('a short end of a long sentence is no short sentence', async () => {
  const w = await learnt();
  w.tell('working', { on: true });
  w.likes(() => (w.clock.at < 4900 + CUT_MS ? 0.9 : 0.05));
  await w.talk(VOICE, CUT_MS);
  await w.play(ROOM, 900);
  const [final] = w.finals();
  assert.strictEqual(w.finals().length, 1);
  equal([heed(final), 'stopOnly' in final], ['heard', false], 'the log says what became of the sentence');
  assert.strictEqual(parts(final), 1, 'and the end of it is not sent');
});

test('a sentence that ends with the cut is heard, and the lock did not fail', async () => {
  // The cut comes in the silence after the last word, so there is nothing in the part after it.
  for (let ms = 24600; ms <= 26000; ms += 100) {
    const w = await learnt();
    w.broken = true;
    for (let n = 1; n < LIMITS.failures; n += 1) await w.say(VOICE, 2000);
    w.broken = false;
    w.calls.length = 0;
    await w.play(VOICE, ms);
    await w.play(ROOM, 900);
    assert.strictEqual(heed(w.finals().at(-1)), 'heard', `${ms}`);
    assert.ok(w.calls.every((clip) => clip.length), `${ms}: no empty clip is sent`);
  }
  const first = await talking();
  await first.play(VOICE, 25300);
  await first.play(ROOM, 900);
  assert.strictEqual(heed(await first.say(STRANGER, 4000)), 'other', 'it teaches as any other');
});

test('a model that fails is given up however the sentences end', async () => {
  // With nothing in the last part no model is asked about it, which is no sign that it works.
  for (let ms = 25000; ms <= 25400; ms += 100) {
    const w = await learnt();
    w.broken = true;
    for (let n = 0; n < LIMITS.failures; n += 1) {
      assert.ok(w.on(), `${ms}`);
      await w.play(VOICE, ms);
      await w.play(ROOM, 900);
    }
    assert.ok(!w.on(), `${ms}`);
  }
});

test('a video after a command that nobody judged does not hold it back', async () => {
  const w = await learnt();
  w.broken = true;
  await w.talk(VOICE, CUT_MS - 1000);
  w.broken = false;
  let waited = 0;
  while (!w.finals().length && waited < 10000) { await w.talk(STRANGER, 500); waited += 500; }
  assert.ok(waited <= 4000, `${waited}`);
  equal(w.finals().map(parts), [1], 'the command, and nothing of the other');
});

test('a voice that is learnt while a video talks on counts from then on', async () => {
  const w = await talking();
  w.delay = 900;   // it is judged after the video has begun
  await w.talk(VOICE, 4000);
  await w.play(ROOM, 800);
  await w.talk(STRANGER, 93000);
  assert.strictEqual(w.done.reduce((sum, clip) => sum + msOf(clip, 1), 0), 0, 'nothing of it is written down');
  assert.ok(w.calls.reduce((sum, clip) => sum + msOf(clip, 1), 0) <= 1500, 'and little is sent');
});

test('only the parts that teach count as learnt', async () => {
  // Nobody could judge the first one here. On the phone it plays sound meanwhile.
  const w = await talking();
  w.broken = true;
  await w.talk(VOICE, CUT_MS - 500);
  w.broken = false;
  await w.talk(VOICE, 1000);
  await w.play(ROOM, 900);
  equal(w.verdicts.map((verdict) => verdict.heed), ['failed', 'learning']);
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'learning', 'half a second of a voice is not enough');
});

test('words show in the second part too', async () => {
  const w = await learnt();
  await w.talk(VOICE, CUT_MS);
  const calls = w.calls.length;
  await w.talk(VOICE, 5000);
  assert.ok(w.calls.length > calls);
});

test('a command begun just before a video is cut off is heard once', async () => {
  for (const before of [24800, 25000, 25200]) {
    const w = await learnt();
    await w.play(STRANGER, before);
    await w.play(VOICE, 3000);
    await w.play(ROOM, 900);
    assert.strictEqual(w.finals().filter((final) => final.text).length, 1, `${before}`);
    assert.ok(msOf(w.calls.at(-1), 0) >= 2900, `${before}: all of it`);
  }
});

// ---- a model that is late, or fails ----

test('a model that does not answer in time takes no words from the user', async () => {
  const w = await learnt();
  w.slow = true;
  await w.talk(VOICE, 2000);
  await w.play(ROOM, 3000);
  equal(w.finals().map(heed), ['failed']);
  assert.ok(w.finals()[0].text);
  assert.strictEqual(w.failed, 1, 'the pill says so');
  // What comes after that decides nothing and teaches nothing.
  await w.answer();
  assert.strictEqual(w.finals().length, 1);
  w.slow = false;
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'other');
});

test('a model that answers nothing after a short sentence', async () => {
  const w = await learnt();
  w.slow = true;
  await w.talk(VOICE, 1000);
  await w.play(ROOM, 3000);
  equal(w.finals().map(heed), ['failed']);
  assert.strictEqual(w.failed, 1);
});

test('one piece without an answer decides against nobody', async () => {
  const w = await learnt();
  w.likes((piece) => (piece === 1 ? null : 0.05));
  const final = await w.say(VOICE, 4000);
  assert.strictEqual(heed(final), 'failed');
  assert.ok(final.text);
});

test('a sentence with a piece that failed waits for no other', async () => {
  const w = await learnt();
  w.slow = true;
  await w.talk(VOICE, 2000);
  await w.play(ROOM, 700);
  equal(w.finals().map(heed), ['failed'], 'the first piece was late before the sentence was over, and the second is still open');
  assert.ok(w.finals()[0].text);
  assert.strictEqual(w.clock.timers.length, 0, 'no timer is left');
  const none = await learnt();
  none.broken = true;
  await none.talk(VOICE, 1000);
  await none.play(ROOM, 640);
  equal(none.finals().map(heed), ['failed'], 'a computer that cannot open the model does not wait either');
});

test('a model that is too slow for a video that never pauses is given up', async () => {
  const w = await learnt();
  w.delay = 1200;
  await w.talk(STRANGER, 3 * CUT_MS + 5000);
  assert.ok(!w.on(), 'it never comes to the end of a sentence');
  assert.strictEqual(w.failed, LIMITS.failures);
  assert.ok(w.asked < 20, `and it is not asked in vain: ${w.asked}`);
});

test("a model that fails in the middle of a stranger's sentence hides nobody any more", async () => {
  const w = await learnt();
  await w.talk(STRANGER, 3000);
  assert.strictEqual(w.movedMs, 0);
  w.slow = true;
  await w.talk(STRANGER, 2500);
  assert.ok(w.movedMs > 0, 'everybody is heard again');
  assert.ok(w.calls.length);
});

test("while the model is late the user's words show as they do without a lock", async () => {
  const w = await learnt();
  w.slow = true;
  await w.talk(VOICE, 1500);
  assert.strictEqual(w.calls.length, 0, 'the first piece may still be answered');
  await w.talk(VOICE, 2500);
  assert.ok(w.calls.length);
  await w.answer();
  await w.talk(VOICE, 1000);
  assert.ok(msOfAll(w.calls.at(-1)) > 4000, 'an answer that late changes nothing');
});

test('an answer in time is waited for', async () => {
  const w = await learnt();
  w.slow = true;
  await w.talk(STRANGER, 1000);
  await w.play(ROOM, 800);
  assert.strictEqual(w.finals().length, 0, 'the sentence is over and nothing is decided');
  await w.answer();
  equal(w.finals().map(heed), ['other']);
  assert.strictEqual(w.calls.length, 0);
  assert.strictEqual(w.clock.timers.length, 0, 'no timer is left');
});

test('three failures in a row end the lock, and one good answer between them does not', async () => {
  const w = await learnt();
  for (const broken of [true, true, false, true, true]) {
    w.broken = broken;
    await w.say(VOICE, 2000);
  }
  assert.ok(w.on());
  await w.say(VOICE, 2000);
  assert.ok(!w.on());
  w.broken = false;
  const { asked } = w;
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), null, 'from then on there is no lock');
  assert.strictEqual(w.asked, asked);
});

// ---- the user changes their mind ----

test('listen to everyone holds for the sentence being spoken', async () => {
  const w = await learnt();
  await w.talk(STRANGER, 3000);
  assert.strictEqual(w.calls.length, 0);
  w.tell('everyone');
  await w.talk(STRANGER, 3000);
  assert.ok(w.calls.length, 'their words show while they speak');
  assert.strictEqual(w.movedMs, 3000);
  await w.play(ROOM, 900);
  equal(w.finals().map(heed), ['open']);
  assert.ok(msOf(w.calls.at(-1), 1) >= 3000, `from its beginning: ${msOf(w.calls.at(-1), 1)}`);
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), null, 'and for all that come');
  assert.ok(!w.on());
});

test('a change in the settings holds from the next sentence on', async () => {
  const w = await learnt();
  w.listen('everyone');
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), null);
  w.listen('starter');
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'learning', 'the voice from before is forgotten');
});

test('a talk that ends during a check leaves nothing behind', async () => {
  const w = await learnt();
  w.slow = true;
  await w.talk(STRANGER, 1000);
  await w.play(ROOM, 800);
  w.sent.length = 0;
  w.tell('cancel');
  await w.answer();
  await w.pass(LIMITS.lateMs);
  equal(w.sent, []);
  assert.strictEqual(w.calls.length, 0);
  assert.strictEqual(w.clock.timers.length, 0);
  assert.ok(!w.on());
});

test('strangers do not keep the microphone open', async () => {
  const w = await learnt();
  const played = await untilIdle(w, async () => { await w.say(STRANGER, 4000); return 4900; });
  within(played, IDLE_MS - 10000, IDLE_MS + 20000, 'after');
  const user = await learnt();
  for (let n = 0; n < Math.floor(IDLE_MS / 4900) + 5; n += 1) await user.say(VOICE, 4000);
  assert.ok(!idle(user));
});

test('nor does a video that never pauses, however long the model takes', async () => {
  // Its next sentence has begun by the time the model has judged the one before.
  for (const delay of [0, 100, 600]) {
    for (const pause of [0, 900]) {
      const w = await learnt();
      const silent = delay || pause ? SILENT : 0;
      await w.play(ROOM, silent);
      w.delay = delay;
      const played = await untilIdle(w, async () => { await w.talk(STRANGER, 35000); await w.play(ROOM, pause); return 35000 + pause; }, silent);
      within(played, IDLE_MS - 10000, IDLE_MS + 70000, `${delay} ms, pause ${pause}: after`);
    }
  }
  const w = await learnt();
  w.delay = 100;
  const video = async () => { await w.play(ROOM, SILENT); await w.talk(STRANGER, IDLE_MS - SILENT - 60000); };
  await video();
  await w.talk(VOICE, 3000);
  await video();
  assert.ok(!idle(w), "the user's command begins the time anew");
});

test('nor does one whose next sentence begins before the last is judged', async () => {
  const w = await learnt();
  w.delay = 800;
  const pauses = [600, 700, 800, 1000];
  const played = await untilIdle(w, async () => {
    pauses.push(pauses.shift());
    await w.talk(STRANGER, 4000);
    await w.play(ROOM, pauses[0]);
    return 4000 + pauses[0];
  });
  assert.ok(played <= IDLE_MS + 30000, `after ${played} ms`);
});

test('nor does a cough now and then in front of one', async () => {
  for (const every of [60000, 200000, 280000]) {
    const w = await learnt();
    w.delay = 100;
    let since = 0;
    const played = await untilIdle(w, async () => {
      await w.talk(STRANGER, 4000);
      await w.play(ROOM, 900);
      since += 4900;
      if (since < every) return 4900;
      since = 0;
      await w.play(VOICE, 60);
      await w.play(ROOM, 900);
      return 4900 + 960;
    });
    assert.ok(w.finals().some((final) => final.sound.dropped === 'no_voice'), `every ${every} ms: some were no voice`);
    assert.ok(played <= IDLE_MS + 20000, `every ${every} ms: after ${played} ms`);
  }
});

test('nor do short words that could only stop a task', async () => {
  const w = await learnt();
  w.tell('working', { on: true });
  const played = await untilIdle(w, async () => { await w.say(STRANGER, 500); return 1400; });
  assert.ok(played <= IDLE_MS + 20000, `after ${played} ms`);
});

// ---- only the saved voice ----

test('only the saved voice is heard, from the first word on', async () => {
  const w = await onlyMe();
  const other = await w.say(STRANGER, 4000);
  equal([other.text, other.sound.dropped, heed(other)], ['', 'other_voice', 'other'], 'nobody is learnt first');
  equal(sentAndShown(w), [0, 0], 'nothing is sent, and nothing shows');
  for (const ms of [500, 1000, 2000, 4000]) {
    const user = await w.say(VOICE, ms);
    equal([heed(user), 'stopOnly' in user], ['heard', false], `${ms}`);
    assert.ok(user.text, `${ms}`);
  }
  assert.ok(w.movedMs > 1500, 'a longer one shows as it is spoken');
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'other');
});

test('the saved voice has one bar for all, and a higher one', async () => {
  for (const ms of [500, 1000, 3000]) {
    const w = await onlyMe();
    w.likes(() => 0.39);
    assert.strictEqual(heed(await w.say(VOICE, ms)), 'other', `${ms}`);
    equal(sentAndShown(w), [0, 0], 'nothing of it shows either');
    w.likes(() => 0.41);
    assert.strictEqual(heed(await w.say(VOICE, ms)), 'heard', `${ms}`);
  }
});

test('no sentence changes the saved voice', async () => {
  const w = await onlyMe();
  w.likes(() => 0.5);
  for (let n = 0; n < 20; n += 1) assert.strictEqual(heed(await w.say(VOICE, 4000)), 'heard');
  w.likes(null);
  await w.say(VOICE, 2000);
  assert.ok(w.verdicts.at(-1).score > 0.99, `${w.verdicts.at(-1).score}`);
});

test('nor does how a sentence was sorted', async () => {
  const w = await onlyMe();
  w.ignored = true;
  for (let n = 0; n < 3; n += 1) assert.strictEqual(heed(await w.say(VOICE, 2000)), 'heard');
  w.sorts = () => {};   // nobody waits for that
  await w.say(VOICE, 2000);
  assert.strictEqual(heed(await w.say(STRANGER, 2000)), 'other');
});

test("the user's command is found in the middle of a video's sentence", async () => {
  const w = await onlyMe();
  await w.talk(STRANGER, 6000);
  await w.talk(VOICE, 3000);
  await w.talk(STRANGER, 6000);
  await w.play(ROOM, 900);
  assert.strictEqual(w.finals().filter((final) => final.text).length, 1);
  assert.ok(w.done.reduce((sum, clip) => sum + msOf(clip, 0), 0) >= 2200);
  for (const clip of w.calls) assert.ok(msOf(clip, 1) <= 1500, `of the video: ${msOf(clip, 1)}`);
});

test('where the model fails nobody is heard, however often', async () => {
  const w = await onlyMe();
  w.broken = true;
  for (let n = 1; n <= LIMITS.failures + 2; n += 1) {
    const final = await w.say(VOICE, 2000);
    equal([final.text, heed(final)], ['', 'unsure']);
    assert.strictEqual(w.failed, n, 'the pill says so each time');
  }
  equal(sentAndShown(w), [0, 0]);
  w.broken = false;
  assert.strictEqual(heed(await w.say(VOICE, 2000)), 'heard', 'and it goes on once the model answers');
  assert.strictEqual(heed(await w.say(STRANGER, 2000)), 'other');
  w.listen('starter');
  assert.ok(w.ear.opens(), 'another choice does not pay for it');
});

test('an answer that comes too late is none', async () => {
  const w = await onlyMe();
  w.slow = true;
  await w.talk(STRANGER, 2000);
  await w.play(ROOM, 900 + LIMITS.lateMs);
  equal(w.finals().map(heed), ['unsure']);
  await w.answer();
  await w.play(ROOM, 1000);
  equal([w.finals().length, ...sentAndShown(w)], [1, 0, 0]);
});

test('a check that fails takes all of a long sentence with it', async () => {
  // What is left of it could say something else: "but don't send it" may have been in the part that is missing.
  // In the middle of the first part, and after one that was the user's from end to end.
  for (const good of [24000, CUT_MS + 2000]) {
    const w = await onlyMe();
    await w.talk(VOICE, good);
    assert.ok(w.calls.length);
    w.broken = true;
    await w.talk(VOICE, 24000);
    w.broken = false;
    w.calls.length = 0;
    w.movedMs = 0;
    w.changes = 0;
    const words = w.ofType('words').length;
    await w.talk(VOICE, 10000);
    equal([w.movedMs, w.changes], [0, 0], 'the pill does not move for what is lost, not for one frame');
    const before = w.failed;
    await w.play(ROOM, 900);
    assert.ok(before > 0, 'it was said');
    assert.strictEqual(w.failed, before + 1, 'and again now that it is gone, or nobody would know why');
    equal(w.finals().map((final) => [heed(final), final.text, final.sound.dropped]), [['unsure', '', 'other_voice']], 'one sentence still');
    equal([w.calls.length, w.ofType('words').length], [0, words], 'nothing more of it is sent, or shows');
    assert.strictEqual(heed(await w.say(VOICE, 2000)), 'heard', 'the next one is heard');
    assert.strictEqual(w.failed, before + 1, 'and nothing is said of it');
    assert.ok(w.movedMs > 0);
  }
  const early = await onlyMe();
  early.broken = true;
  await early.talk(VOICE, 2000);
  early.broken = false;
  await early.talk(VOICE, 2000);
  await early.play(ROOM, 900);
  equal(early.finals().map((final) => final.text), [''], 'whichever part it was');
});

test('somebody half alike right after the user, or before them, is cut out', async () => {
  // Whoever talks straight on after the owner would not be heard alone, and is not carried by the owner's score.
  for (const theirs of [0.22, 0.30, 0.34]) {
    for (const first of [true, false]) {
      const w = await onlyMe();
      w.likes((piece) => ((piece < 4) === first ? 0.65 : theirs));
      await w.talk(VOICE, 7500);
      await w.play(ROOM, 900);
      equal(w.finals().map(heed), ['heard']);
      assert.strictEqual(w.done.length, 1);
      within(msOfAll(w.done[0]), 3000, 4600, `${theirs}, the user ${first ? 'first' : 'last'}`);
    }
  }
  const alone = await onlyMe();
  alone.likes((piece) => (piece === 4 ? 0.3 : 0.65));
  await alone.talk(VOICE, 7500);
  await alone.play(ROOM, 900);
  assert.strictEqual(alone.done.length, 1);
  assert.ok(msOfAll(alone.done[0]) > 7000, 'one weak piece leaves no hole');
});

test('without a saved voice nobody is heard', async () => {
  const w = await onlyMe(null);
  assert.strictEqual(heed(await w.say(VOICE, 4000)), 'unsure');
  await w.talk(VOICE, CUT_MS + 3000);
  await w.play(ROOM, 900);
  assert.strictEqual(heed(w.finals().at(-1)), 'unsure');
  equal(sentAndShown(w), [0, 0]);
  assert.ok(w.failed >= 2);
  assert.ok(w.on());
});

test("anybody's short word can stop a task, also where the model fails, and nothing else", async () => {
  for (const broken of [false, true]) {
    const w = await onlyMe();
    w.broken = broken;
    assert.ok(!('stopOnly' in await w.say(STRANGER, 500)), 'with nothing to stop it is not sent');
    assert.strictEqual(w.calls.length, 0);
    w.tell('working', { on: true });
    const other = await w.say(STRANGER, 500);
    equal([heed(other), other.stopOnly], ['short', true]);
    assert.ok(other.text);
    assert.strictEqual(w.movedMs, 0, 'it never shows');
    w.calls.length = 0;
    assert.ok(Lock.drops(heed(await w.say(STRANGER, 2000))));
    assert.strictEqual(w.calls.length, 0, 'a longer one is never sent');
  }
});

test('nothing but the settings let others in', async () => {
  // One press on the pill would take the lock away from whoever saved their voice.
  const w = await onlyMe();
  equal([w.on(), w.ear.opens()], [true, false], 'the pill has no row for it');
  await w.talk(STRANGER, 2000);
  w.tell('everyone');
  await w.talk(STRANGER, 2000);
  await w.play(ROOM, 900);
  equal(w.finals().map(heed), ['other']);
  assert.strictEqual(heed(await w.say(STRANGER, 2000)), 'other');
  equal(sentAndShown(w), [0, 0]);
  const starter = await talking();
  equal([starter.on(), starter.ear.opens()], [true, true]);
  w.listen('starter');
  assert.ok(w.ear.opens(), 'nor was it meant for later');
  starter.tell('everyone');
  equal([starter.on(), starter.ear.opens()], [false, false]);
  starter.listen('me');
  assert.strictEqual(heed(await starter.say(STRANGER, 2000)), 'other', 'what was open for whoever starts is not open here');
});

test('a change of the choice counts from the next sentence on, and starts anew', async () => {
  const w = await talking();
  await w.say(STRANGER, 4000);
  w.listen('me');
  assert.strictEqual(heed(await w.say(STRANGER, 2000)), 'other', 'they started the talk, and are not the saved voice');
  assert.strictEqual(heed(await w.say(VOICE, 4000)), 'heard');
  w.listen('starter');
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'learning', 'the saved voice taught nothing');
  w.listen('me');
  await w.talk(STRANGER, 2000);
  w.listen('everyone');
  await w.talk(STRANGER, 2000);
  await w.play(ROOM, 900);
  assert.strictEqual(heed(w.finals().at(-1)), 'other', 'this one began under the lock');
  assert.strictEqual(heed(await w.say(STRANGER, 2000)), null);
});

test('a sentence from before the choice teaches nobody and holds nobody up', async () => {
  const w = await talking();
  w.sorts = () => {};
  w.slow = true;
  await w.talk(STRANGER, 1000);
  await w.play(ROOM, 700);
  w.listen('me');
  await w.play(STRANGER, 300);
  await w.answer();
  w.slow = false;
  equal(w.finals().map(heed), ['learning'], 'it began under the other');
  await w.talk(STRANGER, 2000);
  await w.play(ROOM, 900);
  equal(w.finals().map(heed), ['learning', 'other']);
});

test('whoever is being heard as the choice is made is heard no longer', async () => {
  // One sentence of a video can last all evening, and the settings say already that nobody else is heard.
  for (const before of ['everyone', 'starter']) {
    const w = await talking({ to: before, print: null });
    await w.talk(STRANGER, 30000);
    assert.ok(w.calls.length);
    w.done.length = 0;
    w.listen('me');
    await w.talk(STRANGER, 500);
    w.calls.length = 0;
    w.movedMs = 0;
    equal(w.finals().map((final) => [final.text, final.sound.dropped]), [['', 'other_voice']], `${before}: nothing comes of what it said so far`);
    assert.strictEqual(w.done.length, 0, 'and it is not written down for nothing');
    assert.strictEqual(w.failed, 0, 'and nothing failed');
    await w.talk(STRANGER, 30000);
    equal(sentAndShown(w), [0, 0], before);
    await w.play(ROOM, 900);
    assert.strictEqual(heed(await w.say(VOICE, 2000)), 'heard');
  }
});

test('a choice made while the microphone is still opening counts', async () => {
  // The worker's message is handled at once, and the start still waits for the permission and the microphone.
  const w = createRig();
  const opening = w.start({ to: 'starter', print: null });
  w.listen('me');
  await opening;
  assert.strictEqual(heed(await w.say(STRANGER, 4000)), 'other', 'not whoever starts');
  assert.strictEqual(heed(await w.say(VOICE, 2000)), 'heard');
  const open = createRig();
  const starting = open.start({ to: 'starter', print: null });
  open.tell('everyone');
  await starting;
  await open.say(VOICE, 4000);
  assert.strictEqual(heed(await open.say(STRANGER, 2000)), null, '"Listen to everyone" too');
  assert.strictEqual(open.finals().at(-1).text !== '', true);
});

test('choosing Only me does not end voice', async () => {
  // Voice ends after five minutes without the user. What was heard until the choice was made is none of them.
  for (const before of ['everyone', 'starter']) {
    for (const quiet of [0, IDLE_MS - 10000]) {
      const w = await talking({ to: before, print: null });
      await w.play(ROOM, quiet);
      for (let n = quiet ? 2 : IDLE_MS / 10000 + 1; n > 0; n -= 1) { await w.talk(STRANGER, 10000); w.calls.length = 0; w.done.length = 0; }
      assert.strictEqual(w.finals().length, 0, 'one sentence, and it goes on');
      w.listen('me');
      await w.talk(STRANGER, 500);
      assert.strictEqual(w.finals().length, 1);
      await w.play(ROOM, 5000);
      assert.ok(!idle(w), `${before} after ${quiet} ms`);
      assert.strictEqual(heed(await w.say(VOICE, 2000)), 'heard');
    }
  }
});

test('choosing Only me lets nobody in who was ignored a moment ago', async () => {
  // The first command is still being sorted, or the model still thinks, as the settings change.
  for (const person of [STRANGER, VOICE]) {
    for (const sorting of [true, false]) {
      const w = await talking();
      if (sorting) w.sorts = () => {};
      await w.say(VOICE, 1500);
      w.slow = !sorting;
      await w.talk(person, 1000);
      await w.play(ROOM, 700);
      assert.strictEqual(w.finals().length, sorting && person === VOICE ? 2 : 1, 'not decided yet');
      w.calls.length = 0;
      w.listen('me');
      await w.play(person, 300);
      await w.answer();
      w.slow = false;
      await w.sorted(1, false);
      await w.play(ROOM, 900);
      const second = w.finals()[1];
      // While the command is being sorted it may become a task, which anybody's short word can stop.
      const stranger = sorting ? ['short', true, true] : ['other', false, false];
      equal([heed(second), second.text !== '', 'stopOnly' in second], person === VOICE ? ['heard', true, false] : stranger, `sorting ${sorting}`);
      if (person === STRANGER && !sorting) assert.strictEqual(w.calls.length, 0);
    }
  }
  const w = await talking();
  await w.say(VOICE, 1500);
  w.slow = true;
  await w.talk(STRANGER, 1000);
  await w.play(ROOM, 700);
  w.listen('everyone');
  await w.play(STRANGER, 300);
  await w.answer();
  await w.play(ROOM, 900);
  assert.ok(w.finals()[1].text, 'where everyone is chosen they are');
});

test('a talk that ends during a check says nothing any more', async () => {
  for (const right of [true, false]) {
    const w = await onlyMe();
    w.slow = true;
    await w.talk(VOICE, 1000);
    await w.play(ROOM, 800);
    equal([w.finals().length, w.failed], [0, 0], 'the sentence is over, and not judged yet');
    w.sent.length = 0;
    w.tell('cancel');
    await w.answer(right);
    await w.pass(LIMITS.lateMs);
    equal([w.sent, w.failed, w.calls.length], [[], 0, 0], `${right}`);
  }
});

test('a video does not keep the microphone open, whether or not it can be judged', async () => {
  // One that never pauses has no end of a sentence to count at.
  for (const pause of [0, 900]) {
    for (const set of [{}, { broken: true }, { saved: null }, { delay: LIMITS.lateMs + 500 }]) {
      const w = await onlyMe('saved' in set ? null : SAVED);
      const silent = Object.keys(set).length ? SILENT : 0;
      await w.play(ROOM, silent);
      Object.assign(w, set);
      const played = await untilIdle(w, async () => { await w.talk(STRANGER, 4000); await w.play(ROOM, pause); return 4000 + pause; }, silent);
      assert.ok(played <= IDLE_MS + 40000, `${JSON.stringify(set)}, pause ${pause}: after ${played} ms`);
      equal(sentAndShown(w), [0, 0]);
    }
  }
});

test('nor does one that goes on after the user, once the model fails', async () => {
  const w = await onlyMe();
  await w.talk(VOICE, 2000);
  assert.ok(w.movedMs > 0);
  w.broken = true;
  await w.talk(STRANGER, 1000);
  w.movedMs = 0;
  const played = await untilIdle(w, async () => { await w.talk(STRANGER, 4000); return 4000; });
  assert.ok(played <= IDLE_MS + 40000, `after ${played} ms`);
  assert.strictEqual(w.movedMs, 0, 'nor does the pill move for it');
  assert.strictEqual(w.finals().map((final) => final.text).join(''), '');
  assert.strictEqual(w.failed, 2, 'it is said when it fails and when all of it is gone, not all the time');
});

test('a command after a video that could not be judged is heard', async () => {
  // The sentence of a video that could not be judged ends at the cut, or the user's command would be lost with it.
  for (const failing of [true, false]) {
    const w = await onlyMe(failing ? SAVED : null);
    w.broken = failing;
    await w.talk(STRANGER, CUT_MS - 1000);
    w.broken = false;
    w.listen('me');
    await w.talk(STRANGER, 4000);
    await w.talk(VOICE, 3000);
    await w.play(ROOM, 900);
    equal(w.finals().map(heed).slice(0, 2), ['unsure', 'heard'], `${failing}`);
  }
});

test('an answer that does not come stops the bars too', async () => {
  const w = await onlyMe();
  await w.talk(VOICE, 2500);
  assert.ok(w.movedMs > 0);
  w.slow = true;
  await w.talk(STRANGER, 2500);
  w.movedMs = 0;
  await w.talk(STRANGER, 5000);
  assert.strictEqual(w.movedMs, 0);
});

test('whoever is heard is not cut off, however long they talk', async () => {
  const w = await onlyMe();
  for (let n = 0; n < IDLE_MS / 10000 + 4; n += 1) { await w.talk(VOICE, 10000); w.calls.length = 0; w.done.length = 0; }
  assert.strictEqual(w.finals().length, 0);
});

test('one answer that is missing stops the bars, and somebody who talks on ends the sentence', async () => {
  const w = await onlyMe();
  await w.talk(VOICE, 2000);
  w.broken = true;
  await w.talk(STRANGER, 1000);
  w.broken = false;
  w.movedMs = 0;
  await w.talk(STRANGER, 30000);
  equal([w.finals().length, w.movedMs], [1, 0]);
  assert.strictEqual(w.finals()[0].text, '');
});

test('an answer that is missing does not cut the user off', async () => {
  const w = await onlyMe();
  await w.talk(VOICE, 28000);
  w.broken = true;
  await w.talk(VOICE, 28000);
  assert.strictEqual(w.finals().length, 0, 'the sentence goes on');
});

// ---------------------------------------------------------------------------
// What only the extension has
// ---------------------------------------------------------------------------

const closed = (w) => w.ofType('closed').map(({ why }) => why);
const DICTATION = { mode: 'dictate' };

test('dictation listens to whoever starts, or to the saved voice, and to nobody else', async () => {
  for (const [w, first] of [[await talking(undefined, DICTATION), 'learning'], [await onlyMe(SAVED, DICTATION), 'heard']]) {
    const user = await w.say(VOICE, 2000);
    equal([heed(user), user.text !== ''], [first, true]);
    w.calls.length = 0;
    w.movedMs = 0;
    const other = await w.say(STRANGER, 2000);
    equal([heed(other), other.text, ...sentAndShown(w)], ['other', '', 0, 0], 'at once: no worker sorts what is dictated, and none is waited for');
    assert.strictEqual(heed(await w.say(VOICE, 1000)), 'heard');
    equal(closed(w), []);
  }
});

test('somebody else who talks on is silence to dictation, with a pause or without', async () => {
  for (const [how, start] of [['starter', () => learnt(DICTATION)], ['me', () => onlyMe(SAVED, DICTATION)]]) {
    for (const delay of [0, 100, 400]) {
      const w = await start();
      w.delay = delay;
      let played = 0;
      while (!closed(w).length && played < 60000) { await w.talk(STRANGER, 4000); await w.play(ROOM, 900); played += 4900; }
      equal(closed(w), ['silence'], how);
      within(played, SILENCE_MS, SILENCE_MS + 7000, `${how}, ${delay} ms: after`);
      equal(w.mics.map((mic) => mic.closed), [1]);
      assert.strictEqual(w.calls.length, 0);
      const video = await start();
      video.delay = delay;
      for (played = 0; !closed(video).length && played < 120000; played += 500) await video.talk(STRANGER, 500);
      within(played, SILENCE_MS, CUT_MS + 1000, `${how}, ${delay} ms: without a pause it is known at the cut, after`);
    }
  }
});

test('choosing Only me silences whoever is being heard within half a second', async () => {
  for (const before of ['everyone', 'starter']) {
    for (const ms of [2000, 3300, 4500]) {
      const w = await talking({ to: before, print: null });
      await w.play(STRANGER, ms);
      w.listen('me');
      await w.play(STRANGER, 500);
      equal(w.ofType('speech').slice(0, 2).map((message) => message.on), [true, false], `${before}, after ${ms} ms`);
    }
  }
});

test('somebody else in between does not end what the user dictates', async () => {
  const w = await learnt(DICTATION);
  for (let n = 0; n < 5; n += 1) { await w.say(VOICE, 1000); await w.say(STRANGER, 4000); }
  equal(closed(w), []);
  await w.play(ROOM, SILENCE_MS - 4900);
  equal(closed(w), ['silence'], 'what they said counts from the last word of the user on');
});

test('dictation that is ended still has its last words checked, and waits a second for that', async () => {
  for (const [to, made] of [['starter', 'failed'], ['me', 'unsure']]) {
    const w = await learnt(DICTATION);
    w.listen(to);
    w.slow = true;
    await w.talk(VOICE, 1000);
    w.tell('finish');
    await flush();
    equal([w.mics[0].closed, w.finals().length, closed(w)], [1, 0, []], 'the microphone is off at once');
    await w.pass(LIMITS.lateMs);
    equal([w.finals().map((final) => [heed(final), final.text !== '']), closed(w)], [[[made, made === 'failed']], ['done']]);
    assert.strictEqual(w.speakers[0].closed, 1);
  }
});

test('a sentence without a word teaches nobody, and no worker has to say so', async () => {
  for (const mode of ['dictate', 'continuous']) {
    const w = await talking(undefined, { mode });
    w.sorts = () => {};
    w.says = () => '';
    equal([heed(await w.say(STRANGER, 2000)), w.finals()[0].text], ['learning', '']);
    w.says = () => 'Words';
    assert.strictEqual(heed(await w.say(VOICE, 2000)), 'learning', mode);
  }
});

test('a verdict that waits for the sentence before it goes on by itself after five seconds', async () => {
  const w = await talking();
  w.sorts = () => {};
  await w.say(VOICE, 1000);
  await w.talk(STRANGER, 2000);
  // It is over after 0.7 s of silence, the first 0.1 s of which are there.
  await w.play(ROOM, 600 + 4900);
  assert.strictEqual(w.finals().length, 1);
  await w.play(ROOM, 200);
  equal(w.finals().map(heed), ['learning', 'other']);
  await w.sorted(1, false);
  await w.play(ROOM, 100);
  equal([w.finals().length, w.clock.timers.length], [2, 0], 'once');
});

test('a command that is still being sorted counts as a task at work, for ten seconds', async () => {
  // The other sentence is judged 1.4 s after that.
  for (const [ms, made] of [[0, 'short'], [8500, 'short'], [8700, 'other']]) {
    const w = await learnt();
    w.sorts = () => {};
    await w.say(VOICE, 2000);
    await w.play(ROOM, ms);
    const other = await w.say(STRANGER, 500);
    equal([heed(other), 'stopOnly' in other], [made, made === 'short'], `after ${ms} ms`);
  }
  const w = await learnt();
  w.tell('working', { on: true });
  w.tell('working', { on: false });
  assert.strictEqual(heed(await w.say(STRANGER, 500)), 'other', 'and a task that is over does not');
});

test('the worker hears whether what is being said shows', async () => {
  const w = await learnt();
  await w.say(VOICE, 3000);
  equal(w.ofType('speech'), [
    { type: 'speech', id: 's1', on: true, n: 2, unknown: true }, { type: 'speech', id: 's1', on: true, n: 2 }, { type: 'speech', id: 's1', on: false }
  ]);
  w.sent.length = 0;
  await w.say(STRANGER, 3000);
  equal(w.ofType('speech'), [{ type: 'speech', id: 's1', on: true, n: 3, unknown: true }, { type: 'speech', id: 's1', on: false }]);
});

test('of a sentence that is ignored the worker gets its numbers and the reason, and nothing else', async () => {
  const w = await learnt();
  const { sound, ...rest } = await w.say(STRANGER, 3000);
  equal(rest, { type: 'final', id: 's1', n: 2, text: '' });
  equal(Object.keys(sound).sort(), ['dropped', 'lock', 'loudMs', 'ms', 'peak', 'pitchedMs', 'room']);
  equal([sound.dropped, sound.lock], ['other_voice', 'other']);
  assert.ok(w.sent.every((message) => !/print|score|alike/.test(JSON.stringify(message))));
});

test('the worker is told each time the lock does not work, and when it is given up', async () => {
  const w = await learnt();
  w.broken = true;
  for (let n = 0; n < LIMITS.failures + 1; n += 1) await w.say(VOICE, 2000);
  equal(w.ofType('unlocked').map(({ off }) => off), [false, false, true], 'and no more after that');
  const mine = await onlyMe();
  mine.broken = true;
  for (let n = 0; n < LIMITS.failures + 1; n += 1) await mine.say(VOICE, 2000);
  equal(mine.ofType('unlocked').map(({ off }) => off), [false, false, false, false], 'the saved voice is never given up');
});

test('what is meant for another session changes nothing', async () => {
  const w = await learnt();
  for (const message of [{ type: 'everyone' }, { type: 'lock', to: 'everyone', print: null }, { type: 'working', on: true }]) w.host.handle({ ...message, id: 's0' });
  equal([heed(await w.say(STRANGER, 500)), heed(await w.say(STRANGER, 4000))], ['other', 'other']);
});

test('without a lock, or with everybody to be heard, the worker is told what it was before, and no model is made', async () => {
  const everybody = { to: 'everyone', print: null };
  for (const [lock, start] of [[null, undefined], [null, { to: 'starter', print: null }], ['there', undefined], ['there', everybody], ['there', { to: 'nobody', print: SAVED }]]) {
    const w = createRig(lock ? {} : { lock });
    await w.start(start);
    await w.play(ROOM, 1000);
    await w.play(noise(0.1), 300);
    await w.play(ROOM, 300);
    await w.say(VOICE, 1500);
    for (const [type, detail] of [['sorted', { n: 1, ignored: true }], ['working', { on: true }], ['everyone', {}]]) w.tell(type, detail);
    await w.say(STRANGER, 500);
    w.tell('finish');
    await flush();
    equal(w.sent.map(({ id, ...message }) => message), [
      { type: 'open' },
      { type: 'noise', count: 1, ms: 300, peak: 43, rough: 0.63, room: -67 },
      { type: 'speech', on: true, n: 1 },
      { type: 'words', n: 1, text: 'Words of', count: 2 },
      { type: 'speech', on: false },
      { type: 'final', n: 1, text: 'Words of 97 frames', sound: { ms: 2080, loudMs: 1180, pitchedMs: 1140, peak: 52, room: -67 } },
      { type: 'speech', on: true, n: 2 },
      { type: 'speech', on: false },
      { type: 'final', n: 2, text: 'Words of 45 frames', sound: { ms: 1080, loudMs: 380, pitchedMs: 380, peak: 49, room: -67 } },
      { type: 'closed', why: 'done' }
    ], JSON.stringify([lock, start]));
    equal([w.speakers.length, w.ear], [0, null]);
  }
});

test('"only me" with nothing to tell voices apart hears nobody', async () => {
  for (const [over, engine] of [[{ lock: null }, undefined], [{}, { engine: 'browser', model: '' }]]) {
    const w = createRig(over);
    await w.start({ to: 'me', print: SAVED }, engine ? { mode: 'dictate', engine } : {});
    equal([w.sent.map(({ type, why }) => [type, why]), w.mics.length, w.calls.length], [[['failed', 'failed']], 0, 0]);
  }
  // Nor when the choice comes while everybody is heard.
  const w = createRig({ lock: null });
  await w.start();
  w.tell('lock', { to: 'me', print: SAVED });
  await w.say(STRANGER, 1500);
  equal([w.sent.at(-1).type, w.mics.at(-1).closed, w.calls.length], ['failed', 1, 0]);
});

test('the speaker model is there as long as it is needed, and one is enough', async () => {
  const ends = {
    cancel: (w) => w.tell('cancel'),
    finish: (w) => w.tell('finish'),
    'the microphone is lost': (w) => w.lost(),
    'a key that is refused': async (w) => { w.says = () => ({ ok: false, reason: 'auth' }); await w.say(VOICE, 1000); },
    'another session': (w) => w.start(),
    'a voice to learn': (w) => { w.state = 'denied'; w.tell('learn', { id: 'l1' }); }
  };
  for (const [name, end] of Object.entries(ends)) {
    const w = await talking({ to: 'everyone', print: null });
    assert.strictEqual(w.speakers.length, 0, 'not before somebody is chosen');
    for (const to of ['starter', 'me', 'everyone', 'me']) w.listen(to);
    await w.say(VOICE, 1000);
    const { asked } = w;
    assert.ok(asked && w.speakers[0].warm, 'it is loaded before it is asked');
    equal(w.speakers.map((model) => model.closed), [0]);
    await end(w);
    await flush();
    equal(w.speakers.map((model) => model.closed), [1], name);
  }
  const deaf = createRig();
  deaf.error = 'NotReadableError';
  await deaf.start({ to: 'starter', print: null });
  equal([deaf.sent, deaf.speakers.map((model) => model.closed)], [[{ type: 'failed', id: 's1', why: 'busy' }], [1]], 'nor is one left when the microphone does not open');
  const browser = createRig();
  await browser.start({ to: 'starter', print: null }, { engine: { engine: 'browser' } });
  assert.strictEqual(browser.speakers.length, 0, "the browser's own recognition gives FSB no sound to compare");
});
