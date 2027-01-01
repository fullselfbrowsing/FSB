'use strict';

/**
 * Voices made of numbers for the tests of the voice lock, and a host (offscreen/voice-host.js) between a microphone, a
 * clock, a speaker model and a transcriber that are made of them too. The same voices as in tests/voice-host.test.js and
 * in the Android app's tests (Sounds.kt). A stranger's is a little quieter, and the speaker model goes by that.
 */

const assert = require('node:assert');
const Host = require('../../extension/offscreen/voice-host.js');
const Lock = require('../../extension/offscreen/voice-lock.js');
const Learner = require('../../extension/offscreen/voice-learner.js');
const T = require('../../extension/utils/voice-transcribe.js');

const { FRAME_MS } = Host;
const { RATE, FRAME } = Lock;

// One frame of a voice: the harmonics of 150 Hz, which begins again in each frame.
const voice = (level) => Float32Array.from({ length: FRAME }, (_, i) => level * [1, 2, 3, 4, 5].reduce((sum, h) => sum + Math.sin(2 * Math.PI * 150 * h * i / RATE) / h, 0));
const VOICE = voice(0.2);
const STRANGER = VOICE.map((value) => value * 0.7);
const ROOM = voice(0.0005);
const LOUDEST = Math.max(...VOICE);

/** A noise has no frame that repeats, so it is made as it plays. The same one in every run. */
function noise(level) {
  let seed = 7;
  return () => Float32Array.from({ length: FRAME }, () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return (((x ^ (x >>> 14)) >>> 0) / 2147483648 - 1) * level;
  });
}

/** Of each frame of a sound: the user (0), a stranger (1), or nobody (null). */
function who(sound) {
  const people = [];
  for (let at = 0; at < sound.length; at += FRAME) {
    let loudest = 0;
    for (let i = at; i < at + FRAME && i < sound.length; i += 1) loudest = Math.max(loudest, sound[i]);
    people.push(loudest < 0.02 ? null : loudest > LOUDEST * 0.9 ? 0 : 1);
  }
  return people;
}
/** How long the user (0) or a stranger (1) is in a sound. */
const msOf = (sound, person) => who(sound).filter((one) => one === person).length * FRAME_MS;
const msOfAll = (sound) => sound.length / FRAME * FRAME_MS;
/** The silence at the end of a sound. */
const quietAtEnd = (sound) => { const people = who(sound); return (people.length - 1 - people.findLastIndex((one) => one !== null)) * FRAME_MS; };

/** Timers that go by `at`, which the test moves on. */
function createClock() {
  const timers = [];
  const clock = {
    at: 0,
    timers,
    set(then, ms) { const timer = { at: clock.at + ms, then }; timers.push(timer); return timer; },
    /** Whether it was still to come. */
    clear(timer) { const place = timers.indexOf(timer); if (place >= 0) timers.splice(place, 1); return place >= 0; },
    later(ms, then) { const timer = clock.set(then, ms); return () => { clock.clear(timer); }; },
    due: () => timers.filter((timer) => timer.at <= clock.at)
  };
  return clock;
}

// The next tick comes once no promise is left to go on. A turn of the event loop would do too, but takes milliseconds on a
// busy computer, and there are half a million of them here.
const flush = () => new Promise((resolve) => { process.nextTick(resolve); });

const OWN = { engine: 'openrouter', model: 'openai/whisper-large-v3-turbo', key: 'sk-or-1' };
/** The user's voice as they had it saved, in a message. */
const SAVED = [1, 0, 0];
// What the worker may be told of a sentence, all of which it logs. Of a voice that is what the lock made of it, by name.
const NUMBERS = ['ms', 'loudMs', 'pitchedMs', 'peak', 'room', 'dropped', 'lock'];

/** A host that has nothing to do yet. `over`: other deps. */
function createRig(over = {}) {
  const clock = createClock();
  const w = {
    clock,
    sent: [],            // to the worker
    calls: [],           // the clips that were sent to be written down
    done: [],            // those of them that were sent once a sentence was over, and not on the way
    pieces: [],          // the sound of each question to the speaker model
    open: [],            // its questions while `slow` keeps it from answering
    asked: 0,
    slow: false,
    delay: 0,            // it answers this much later
    broken: false,
    like: null,          // how alike the voice it knows is to each piece, by its number (see likes)
    speakers: [],        // each model that was made: { warm, closed }
    mics: [],            // each microphone that was opened: { closed }
    ear: null,           // the lock of the session, once there is one
    verdicts: [],        // what it made of each part of a sentence: { n, heed, score }
    failed: 0,           // how often the pill said that the lock did not work
    hidden: false,       // the pill shows nothing of whoever speaks
    changes: 0,          // how often that changed
    movedMs: 0,          // for how long its bars moved: somebody spoke, and it showed
    speech: null,        // the last message about that
    ignored: false,      // what is said is not meant for FSB
    sorts: null,         // gets the numbers of the sentences, to sort them later
    says: (clip) => (clip.length ? `Words of ${clip.length / FRAME} frames` : ''),
    state: 'granted',    // of the microphone permission
    opening: null,       // a promise the microphone waits for as it opens
    error: ''            // the name of what goes wrong then
  };

  function print(piece) {
    if (w.broken) return null;
    if (w.like) {
      const alike = w.like(w.asked - 1);
      return alike === null ? null : Float32Array.of(alike, Math.sqrt(1 - alike * alike), 0);
    }
    const people = who(piece);
    return Lock.unit(Float32Array.of(people.filter((one) => one === 0).length, people.filter((one) => one === 1).length, 0.01));
  }

  function speaker() {
    const model = { warm: 0, closed: 0 };
    w.speakers.push(model);
    return {
      warm() { model.warm += 1; },
      close() { model.closed += 1; },
      ask(piece, done) {
        w.asked += 1;
        w.pieces.push(piece);
        if (w.slow) w.open.push({ piece, done });
        else if (w.delay) { const told = print(piece); clock.set(() => done(told), w.delay); }
        else done(print(piece));
      }
    };
  }

  // The lock itself, and beside it what the worker is not told.
  function createEar(deps) {
    const ear = w.ear = Lock.createEar({
      ...deps,
      show: {
        unknown(on) { assert.notStrictEqual(on, w.hidden, 'told twice'); w.hidden = on; w.changes += 1; deps.show.unknown(on); },
        failed() { w.failed += 1; deps.show.failed(); }
      }
    });
    const noted = (n, over) => ({ verdict: (then) => over.verdict((told) => { w.verdicts.push({ n, heed: told.heed, score: told.score }); then(told); }) });
    return {
      ...ear,
      begin(n, frames, leadMs) {
        const sentence = ear.begin(n, frames, leadMs);
        return sentence && { ...sentence, next: (samples, next) => noted(n, sentence.next(samples, next)), last: (samples) => noted(n, sentence.last(samples)) };
      }
    };
  }

  function send(message) {
    if (message.type === 'speech') {
      assert.notDeepStrictEqual(message, w.speech, 'told twice');
      w.speech = message;
    }
    w.sent.push(message);
    if (message.type !== 'final') return;
    assert.deepStrictEqual(Object.keys(message.sound).filter((key) => !NUMBERS.includes(key)), [], 'nothing else about a voice');
    if (w.sorts) w.sorts(message.n);
    else if (w.mode === 'continuous') queueMicrotask(() => w.tell('sorted', { n: message.n, ignored: w.ignored }));
  }

  w.host = Host.createHost({
    send,
    permission: async () => w.state,
    openMic: async (onFrame, onLost) => {
      if (w.opening) await w.opening;
      if (w.error) throw Object.assign(new Error('no'), { name: w.error });
      const mic = { closed: 0 };
      w.mics.push(mic);
      w.frame = onFrame;
      w.lost = onLost;
      return { close: () => { mic.closed += 1; } };
    },
    recognize: () => ({ stop() {}, abort() {} }),
    transcribe: async ({ samples, timeoutMs }) => {
      w.calls.push(samples);
      if (timeoutMs === T.FINAL_TIMEOUT_MS) w.done.push(samples);
      const said = w.says(samples);
      return typeof said === 'string' ? { ok: true, text: said } : said;
    },
    lock: {
      createEar, drops: Lock.drops, piece: Lock.LIMITS.piece, createLearner: Learner.createLearner, savedMs: Learner.LIMITS.savedMs,
      speaker, clock: () => clock.at
    },
    setTimer: clock.set,
    clearTimer: clock.clear,
    ...over
  });

  w.id = 's1';
  w.tell = (type, detail) => w.host.handle({ type, id: w.id, ...detail });
  w.start = async (lock, { mode = 'continuous', engine = OWN } = {}) => {
    w.mode = mode;
    w.to = lock ? lock.to : 'everyone';
    w.tell('start', lock === undefined ? { mode, engine } : { mode, engine, lock });
    await flush();
  };
  /** The user's choice changes while voice is on. */
  w.listen = (to, print = SAVED) => { w.to = to; w.tell('lock', { to, print: to === 'me' ? print : null }); };
  w.sorted = async (n, ignored) => { w.tell('sorted', { n, ignored }); await flush(); };
  w.on = () => w.to === 'me' || w.ear.opens();
  w.likes = (like) => { w.like = like; w.asked = 0; };
  w.answer = async (right = true) => {
    for (const { piece, done } of w.open.splice(0)) done(right ? print(piece) : null);
    await flush();
  };

  /** Time goes by, and what is due happens. */
  w.pass = async (ms) => {
    clock.at += ms;
    for (const timer of clock.due()) if (clock.clear(timer)) { timer.then(); await flush(); }
  };
  w.play = async (sound, ms) => {
    for (let at = FRAME_MS; at <= ms; at += FRAME_MS) {
      w.frame(typeof sound === 'function' ? sound() : sound);
      await flush();
      const speaking = !!w.speech && w.speech.on;
      if (speaking) assert.strictEqual(!!w.speech.unknown, w.hidden, 'the worker knows whether it shows');
      if (speaking && !w.hidden) w.movedMs += FRAME_MS;
      await w.pass(FRAME_MS);
    }
  };
  // Speech has small gaps; a tone without any becomes part of the room.
  w.talk = async (person, ms) => { for (let at = 500; at <= ms; at += 500) { await w.play(person, 400); await w.play(ROOM, 100); } };
  /** Somebody says something and stops. What became of it, or null when that is not known yet. */
  w.say = async (person, ms) => {
    const { length } = w.finals();
    await w.talk(person, ms);
    await w.play(ROOM, 900);
    return w.finals().slice(length).at(-1) || null;
  };
  w.ofType = (type) => w.sent.filter((message) => message.type === type);
  w.finals = () => w.ofType('final');
  return w;
}

/** Voice is on, and hears whoever starts, or as `lock` says. */
async function talking(lock = { to: 'starter', print: null }, how) {
  const w = createRig();
  await w.start(lock, how);
  return w;
}
const onlyMe = (print = SAVED, how) => talking({ to: 'me', print }, how);

/** The voice of whoever started is learnt, and nothing of that counts any more. */
async function learnt(how) {
  const w = await talking(undefined, how);
  await w.say(VOICE, 4000);
  assert.deepStrictEqual(w.finals().map((said) => said.sound.lock), ['learning']);
  for (const list of [w.sent, w.calls, w.done, w.pieces, w.verdicts]) list.length = 0;
  w.movedMs = 0;
  w.changes = 0;
  return w;
}

module.exports = {
  Host, Lock, Learner, FRAME_MS, FRAME, VOICE, STRANGER, ROOM, SAVED,
  noise, who, msOf, msOfAll, quietAtEnd, createClock, createRig, talking, onlyMe, learnt, flush
};
