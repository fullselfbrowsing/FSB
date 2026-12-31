'use strict';

/**
 * The voice lock of the extension (offscreen/voice-lock.js, voice-learner.js and
 * what voice-host.js does with them) and the one of FSB on Android come to the
 * same verdicts. Both run the same made-up talks, drawn from the same numbers,
 * and write down what they made of them. The phone's test wrote
 * tests/fixtures/voice-lock-parity.txt and is held to it too:
 * android/app/src/test/java/com/fullselfbrowsing/phone/voice/VoiceLockParityTest.kt,
 * which says how to write it anew. This file is its twin, function by function.
 *
 * Run: node tests/voice-lock-parity.test.js [another file the phone's test wrote]
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Host = require('../extension/offscreen/voice-host.js');
const Lock = require('../extension/offscreen/voice-lock.js');
const Learner = require('../extension/offscreen/voice-learner.js');
const Words = require('../extension/utils/voice-transcribe.js');

const FIXTURE = path.join(__dirname, 'fixtures', 'voice-lock-parity.txt');
const { piece: PIECE, hop: HOP } = Lock.LIMITS;
const { FRAME } = Lock;
const { FRAME_MS } = Host;

// One frame of a voice: the harmonics of 150 Hz, which begins again in each frame.
const sound = (level) => Float32Array.from({ length: FRAME }, (_, i) => level * [1, 2, 3, 4, 5].reduce((sum, h) => sum + Math.sin(2 * Math.PI * 150 * h * i / Lock.RATE) / h, 0));
const VOICE = sound(0.2);
const ROOM = sound(0.0005);
const STRANGER = VOICE.map((value) => value * 0.7);
const LOUDEST = Math.max(...VOICE);
const SAVED = [1, 0, 0];

function createDice(seed) {
  const next = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const of = (sides) => Math.floor(next() * sides);
  return { next, of, one: (list) => list[of(list.length)], chance: (percent) => of(100) < percent };
}

const print = (score) => { const one = Math.fround(score); return Float32Array.of(one, Math.sqrt(1 - one * one)); };
const rounded = (value) => String(Math.floor(value * 10000 + 0.5));

/** What of a part of a sentence is heard. */
function judged(dice) {
  const lead = dice.chance(40) ? PIECE : 0;
  let end = FRAME * (1 + dice.of(700));
  let spans = [];
  for (let from = -lead; from + PIECE <= end; from += HOP) spans.push([from, from + PIECE]);
  if (!spans.length || dice.chance(50)) spans.push([lead === 0 ? Math.max(0, end - PIECE) : end - PIECE, end]);
  // While it is being spoken, only the first answers are there.
  if (dice.chance(40)) {
    const some = spans.slice(0, 1 + dice.of(spans.length));
    if (some.at(-1)[1] > 1) {
      spans = some;
      end = some.at(-1)[1];
    }
  }
  let level = dice.next();
  const pieces = spans.map(([from, to]) => {
    if (dice.chance(30)) level = dice.next();
    return { from, to, print: print(level * 0.8 + dice.next() * 0.2 - 0.1) };
  });
  const ms = dice.one([700, 2999, 3000, 60000]);
  const known = { print: Float32Array.of(1, 0), ms, saved: dice.chance(40) };
  const bar = Lock.bar(known, dice.chance(30));
  const { keep, score, strangeEnd, clearTo } = Lock.judge(known.print, pieces, lead, end, bar, known.saved);
  return `${lead} ${end} ${rounded(bar)} ${keep.map(([from, to]) => from + '-' + to).join()} ${rounded(score)} ${strangeEnd ? 'strange' : ''} ${clearTo}`;
}

/** The one voice in what was read aloud, or none. */
function voice(dice) {
  const point = (around, by) => around.map((value) => value + (dice.next() * 2 - 1) * by);
  const people = Array.from({ length: 1 + dice.of(3) }, () => point([0, 0, 0, 0, 0, 0], 1));
  const others = dice.of(50);
  const spread = dice.next() * 1.2;
  const prints = Array.from({ length: 2 + dice.of(28) }, () => {
    const who = dice.chance(others) ? dice.one(people) : people[0];
    return Lock.unit(Float32Array.from(point(who, spread)));
  }).filter(Boolean);
  const one = Learner.voiceOf(prints);
  return `${prints.length} ${one ? Array.from(one, rounded).join() : 'none'}`;
}

/** How much of a sound is the user's and how much a stranger's, in ms. A stranger is a little quieter here. */
function heard(samples) {
  let user = 0;
  let stranger = 0;
  for (let from = 0; from < samples.length; from += FRAME) {
    const loudest = samples.subarray(from, from + FRAME).reduce((most, value) => Math.max(most, value), -1);
    if (loudest > LOUDEST * 0.9) user += FRAME_MS; else if (loudest >= 0.02) stranger += FRAME_MS;
  }
  return [user, stranger];
}

// What waits here waits for answers that are there already, never for a timer.
// A trip through the event loop after each of 200,000 frames takes minutes on a busy computer.
async function settled() {
  for (let turn = 0; turn < 24; turn += 1) await null;
}

/** A talk with the user, a stranger, and a model and a worker that are at times late or fail. */
async function talk(dice) {
  const told = [];
  let timers = [];
  let at = 0;
  let to = dice.one(['me', 'starter', 'starter']);
  let saved = true;
  let working = false;
  let delay = 0;
  let broken = false;
  let reply = 'words';
  let sortMs = 0;
  let ignored = false;
  let shows = false;
  let speaks = false;
  let frame = null;

  const tell = (what) => told.push(at / FRAME_MS + ':' + what);
  const setTimer = (fn, ms) => { const timer = { at: at + ms, fn }; timers.push(timer); return timer; };
  const clearTimer = (timer) => { timers = timers.filter((one) => one !== timer); };
  const lock = () => ({ to, print: to === 'me' && saved ? SAVED : null });

  function sort(n, ignored) {
    const sorted = () => host.handle({ type: 'sorted', id: 'talk', n, ignored });
    if (sortMs === 0) queueMicrotask(sorted); else setTimer(sorted, sortMs);
  }

  const on = {
    open: () => {},
    speech: (message) => { speaks = message.on && message.unknown !== true; },
    words: ({ n, count }) => tell(`words${n}=${count}`),
    final({ n, text, failed, stopOnly, sound }) {
      tell(`end${n}=${sound.lock || ''},${sound.dropped || ''},${failed || ''},${stopOnly ? 'stop' : ''},${Words.words(text).length},${sound.ms}`);
      if (text || failed) sort(n, ignored || !text);    // the host sorts one without a word itself
    },
    unlocked: () => tell('!'),
    idle: () => tell('idle'),
    closed: ({ why }) => tell('closed=' + why),
    noise: ({ count }) => tell('noise=' + count)
  };

  const host = Host.createHost({
    send: (message) => on[message.type](message),
    permission: async () => 'granted',
    openMic: async (onFrame) => { frame = onFrame; return { close() {} }; },
    recognize: () => null,
    async transcribe({ samples, timeoutMs }) {
      tell(`${timeoutMs === Words.FINAL_TIMEOUT_MS ? 'all' : 'some'}=${heard(samples).join('+')}`);
      const frames = Math.floor(samples.length / FRAME);
      if (reply === 'words') return { ok: true, text: `Words of ${frames} frames${frames % 3 === 0 ? '.' : ''}` };
      return reply === 'none' ? { ok: true, text: '' } : { ok: false, reason: 'timeout' };
    },
    lock: {
      createEar: Lock.createEar, drops: Lock.drops, piece: PIECE,
      createLearner: Learner.createLearner, savedMs: Learner.LIMITS.savedMs, clock: () => at,
      speaker: () => ({
        warm() {},
        close() {},
        ask(samples, done) {
          const answer = broken ? null : Lock.unit(Float32Array.of(...heard(samples), 0.01));
          if (delay > 0) setTimer(() => done(answer), delay); else done(answer);
        }
      })
    },
    setTimer, clearTimer
  });

  async function play(samples, ms) {
    for (let left = Math.floor(ms / FRAME_MS); left > 0; left -= 1) {
      frame(samples);
      await settled();
      at += FRAME_MS;
      for (const timer of timers.filter((one) => one.at <= at)) {
        if (!timers.includes(timer)) continue;
        clearTimer(timer);
        timer.fn();
        await settled();
      }
      if (speaks !== shows) tell(speaks ? 'shows' : 'quiet');
      shows = speaks;
    }
  }
  async function say(person, ms) {
    for (let left = Math.floor(ms / 500); left > 0; left -= 1) {
      await play(person, 400);
      await play(ROOM, 100);
    }
  }

  async function turn() {
    const roll = dice.of(100);
    if (roll < 30) delay = dice.one([0, 100, 100, 100, 400, 400, 900, 900, 1500]);
    else if (roll < 35) broken = !broken && dice.chance(60);
    else if (roll < 43) to = dice.one(['everyone', 'me', 'starter']);
    else if (roll < 46) saved = !saved;
    else if (roll < 54) { working = !working; host.handle({ type: 'working', id: 'talk', on: working }); }
    else if (roll < 66) { sortMs = dice.one([0, 300, 1500, 3500]); ignored = dice.chance(40); }
    else if (roll < 73) reply = dice.one(['words', 'words', 'none', 'late']);
    else if (roll === 73) host.handle({ type: 'everyone', id: 'talk' });
    else if (roll === 74) await say(STRANGER, 320000);   // a video that nobody stops
    if (roll >= 35 && roll < 46) host.handle({ type: 'lock', id: 'talk', ...lock() });
    // One after the other, over each other's end, or with a pause between them.
    for (let left = 1 + dice.of(3); left > 0; left -= 1) {
      await say(dice.chance(55) ? VOICE : STRANGER, 500 * (1 + dice.of(dice.chance(10) ? 60 : 9)));
      if (dice.chance(40)) await play(ROOM, 20 * (5 + dice.of(60)));
    }
    if (dice.chance(80)) await play(ROOM, 900);
  }

  const began = to;
  host.handle({ type: 'start', id: 'talk', mode: 'continuous', engine: { engine: 'openrouter', model: 'm', key: 'k' }, languages: [], lock: lock() });
  await settled();
  for (let left = 8; left > 0; left -= 1) await turn();
  sortMs = 0;
  await play(ROOM, 6000);
  return [began].concat(told).join(' ');
}

const KINDS = { judge: [0, judged], voice: [1000000, voice], talk: [2000000, talk] };

(async () => {
  const lines = fs.readFileSync(process.argv[2] || FIXTURE, 'utf8').trimEnd().split('\n');
  const count = { judge: 0, voice: 0, talk: 0 };
  for (const line of lines) {
    const [kind, number] = line.split(' ', 2);
    const [first, run] = KINDS[kind];
    count[kind] += 1;
    const mine = `${kind} ${number} ${await run(createDice(first + Number(number)))}`.split(' ');
    const theirs = line.split(' ');
    const at = theirs.findIndex((one, i) => one !== mine[i]);
    if (at < 0 && mine.length === theirs.length) continue;
    const from = Math.max(0, (at < 0 ? theirs.length : at) - 8);
    assert.fail(`${kind} ${number}: the phone has ...${theirs.slice(from, from + 14).join(' ')}\n  the extension ...${mine.slice(from, from + 14).join(' ')}`);
  }
  if (!process.argv[2]) assert.deepEqual(count, { judge: 1000, voice: 200, talk: 40 }, 'the phone wrote all of it');
  console.log('The extension and the phone agree on', count);
})().catch((error) => { console.error(error); process.exit(1); });
