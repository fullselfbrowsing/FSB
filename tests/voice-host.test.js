'use strict';

/**
 * offscreen/voice-host.js with a microphone made of numbers: what is a voice
 * and what a noise, where speech begins and ends, what is sent and when, the
 * three engines, the ends of a session, the port that either side may open,
 * and the host in a worker, for a browser without an offscreen document.
 *
 * Run: node tests/voice-host.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('../extension/offscreen/voice-host.js');

const { LIMITS, FRAME_MS } = H;
const flush = async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
const RATE = 16000;
// One frame of a voice: the harmonics of 150 Hz, which begins again in each frame.
const voice = (level) => Float32Array.from({ length: 320 }, (_, i) => level * [1, 2, 3, 4, 5].reduce((sum, h) => sum + Math.sin(2 * Math.PI * 150 * h * i / RATE) / h, 0));
const VOICE = voice(0.2);
const ROOM = voice(0.0005);

// Noises have no frame that repeats, so they are made as they play. The same ones in every run.
function noise(level, { low = 0, high = 0, rings = [], shape = () => 1 } = {}) {
  let seed = 7;
  let t = 0;
  let a = 0;
  let b = 0;
  const ringing = rings.map((hertz) => ({ turn: 2 * 0.971 * Math.cos(2 * Math.PI * hertz / RATE), last: 0, before: 0 }));
  const random = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 2147483648 - 1;
  };
  const pass = (hertz) => 1 - Math.exp(-2 * Math.PI * hertz / RATE);
  return () => Float32Array.from({ length: 320 }, () => {
    let x = random();
    if (high) { a += pass(high) * (x - a); x = a; }
    if (low) { b += pass(low) * (x - b); x -= b; }
    if (rings.length) {
      x = ringing.reduce((sum, one) => {
        const next = 0.05 * x + one.turn * one.last - 0.971 * 0.971 * one.before;
        one.before = one.last;
        one.last = next;
        return sum + next;
      }, 0);
    }
    t += 1 / RATE;
    return x * level * shape(t);
  });
}
const puffs = (on, off) => (t) => (t % (on + off) < on ? Math.sin(Math.PI * (t % (on + off)) / on) : 0);
const breath = (level) => noise(level, { low: 300, high: 1500, shape: puffs(1.2, 1.3) });
const sigh = (level) => noise(level, { rings: [600, 1100], shape: puffs(1.8, 1.5) });
const hiss = (level) => noise(level);
const keys = (level) => noise(level, { low: 1000, shape: (t) => Math.exp(-(t % 0.21) * 180) });

const OWN = { engine: 'openrouter', model: 'openai/whisper-large-v3-turbo', key: 'sk-or-1' };
// The free trial: FSB's server in the place of OpenRouter, the trial ID in the place of a key.
const TRIAL = { engine: 'fsb', model: 'openai/whisper-large-v3-turbo', key: '3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b' };

function rig(over) {
  const w = {
    sent: [], calls: [], answers: [], timers: new Map(), state: 'granted', mics: 0, closed: 0
  };
  let timer = 0;
  w.host = H.createHost({
    send: (message) => w.sent.push(message),
    permission: async () => w.state,
    openMic: async (onFrame, onLost) => {
      if (w.error) throw Object.assign(new Error('no'), { name: w.error });
      w.mics += 1;
      w.frame = onFrame;
      w.lost = onLost;
      return { close: () => { w.closed += 1; } };
    },
    recognize: (on) => { w.on = on; return w.deaf ? null : { stop: () => { w.stopped = true; }, abort: () => { w.aborted = true; } }; },
    transcribe: (request) => new Promise((resolve) => {
      const call = { ...request, seconds: request.samples.length / request.rate, resolve };
      w.calls.push(call);
      if (w.answers.length) resolve(w.answers.shift());
    }),
    setTimer: (fn, ms) => { timer += 1; w.timers.set(timer, { fn, ms }); return timer; },
    clearTimer: (id) => w.timers.delete(id),
    ...over
  });
  w.start = async (engine, mode) => { w.host.handle({ type: 'start', id: 's1', mode: mode || 'dictate', engine }); await flush(); };
  w.play = async (frame, ms) => { for (let at = 0; at < ms; at += FRAME_MS) w.frame(typeof frame === 'function' ? frame() : frame); await flush(); };
  // Speech has small gaps; a tone without any becomes part of the room.
  w.talk = async (ms) => { for (let at = 0; at < ms; at += 500) { await w.play(VOICE, 400); await w.play(ROOM, 100); } };
  w.ofType = (type) => w.sent.filter((m) => m.type === type);
  w.types = () => w.sent.map((m) => m.type);
  w.answer = async (reply, at) => { w.calls[at === undefined ? w.calls.length - 1 : at].resolve(typeof reply === 'string' ? { ok: true, text: reply } : reply); await flush(); };
  return w;
}

const spoken = (messages) => messages.map(({ sound, ...rest }) => rest);   // without the numbers for the log

test('what the clips of a sentence used is told once, with the sentence', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(ROOM, 1000);
  await w.play(VOICE, 800);
  await w.answer({ ok: true, text: 'Find a', used: { input: 0, output: 0, usd: 0.25 } });
  await w.play(VOICE, 800);
  await w.answer({ ok: true, text: 'Find a kettle', used: { input: 0, output: 0, usd: 0.5 } });
  await w.play(ROOM, LIMITS.endMs + 100);
  await w.answer({ ok: true, text: 'Find a kettle.', used: { input: 3, output: 1, usd: 1 } });
  const [first] = w.ofType('final');
  assert.deepStrictEqual(first.used, { service: 'openrouter', model: OWN.model, input: 3, output: 1, usd: 1.75 }, 'the sentence so far, sent twice, and the whole of it');
  assert.ok(!('used' in first.sound), 'and not among the numbers for the log');
  assert.ok(w.ofType('words').every((m) => !('used' in m)));
  await w.play(ROOM, 1000);
  await w.play(VOICE, 400);
  await w.play(ROOM, LIMITS.endMs + 100);
  await w.answer({ ok: true, text: 'Stop.' });
  assert.ok(!('used' in w.ofType('final')[1]), 'the next sentence begins at nothing, and a reply without a price adds nothing');
});

test('what was used after the last sentence is told when the microphone closes', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(ROOM, 1000);
  await w.play(VOICE, 800);
  await w.answer({ ok: true, text: 'Find a', used: { input: 0, output: 0, usd: 0.25 } });
  w.lost();
  await flush();
  assert.deepStrictEqual(w.ofType('closed'), [{ type: 'closed', id: 's1', why: 'mic_lost', used: { service: 'openrouter', model: OWN.model, input: 0, output: 0, usd: 0.25 } }]);
});

test('nothing is sent while nobody speaks', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(ROOM, 60000);
  assert.deepStrictEqual([w.types(), w.calls.length], [['open'], 0]);
});

test('a sentence: agreed words while it is spoken, the whole of it at the end', async () => {
  const w = rig();
  await w.start(OWN);
  await w.play(ROOM, 1000);
  await w.play(VOICE, 800);
  assert.deepStrictEqual(w.ofType('speech').map((m) => m.on), [true]);
  assert.strictEqual(w.calls.length, 1, 'the sentence so far');
  assert.ok(w.calls[0].seconds >= 1.05 && w.calls[0].seconds < 1.2, 'with a little of what came before: ' + w.calls[0].seconds);
  assert.deepStrictEqual([w.calls[0].key, w.calls[0].model, w.calls[0].service], ['sk-or-1', OWN.model, 'openrouter']);
  await w.play(VOICE, 800);
  assert.strictEqual(w.calls.length, 1, 'one call at a time');
  await w.answer('Find a kettle');
  assert.strictEqual(w.ofType('words').length, 0, 'one transcript is not enough');
  await w.play(VOICE, 40);
  assert.strictEqual(w.calls.length, 2);
  await w.answer('Find a kettle under');
  assert.deepStrictEqual(w.ofType('words'), [{ type: 'words', id: 's1', n: 1, text: 'Find a kettle', count: 3 }]);
  await w.play(ROOM, 680);
  assert.strictEqual(w.ofType('speech').length, 1, 'a pause is not the end');
  await w.play(ROOM, 40);
  assert.deepStrictEqual(w.ofType('speech').map((m) => m.on), [true, false]);
  await w.answer('Find a kettle under fifty euros.');
  assert.deepStrictEqual(spoken(w.ofType('final')), [{ type: 'final', id: 's1', n: 1, text: 'Find a kettle under fifty euros.' }]);
});

test('a whole sentence ends after a shorter pause', async () => {
  const w = rig();
  await w.start(OWN);
  await w.play(VOICE, 900);
  await w.answer('Open the first one.');
  await w.play(ROOM, LIMITS.endAfterStopMs + 20);
  assert.deepStrictEqual(w.ofType('speech').map((m) => m.on), [true, false]);
});

test('a click is no sentence, and silence has no words', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(VOICE, 60);
  await w.play(ROOM, 800);
  assert.strictEqual(w.calls.length, 0, 'too short to be a word');
  assert.deepStrictEqual(w.ofType('final').map((m) => m.text), ['']);
  await w.play(VOICE, 300);
  await w.play(ROOM, 800);
  await w.answer('Thanks for watching!');
  assert.deepStrictEqual(w.ofType('final').map((m) => m.text), ['', '']);
});

test('a long sentence is heard in pieces and stays one sentence', async () => {
  const w = rig({ transcribe: async (request) => ({ ok: true, text: request.samples.length / request.rate > 20 ? 'the long beginning' : 'and the end' }) });
  await w.start(OWN, 'continuous');
  await w.talk(LIMITS.cutMs + 3000);
  await w.play(ROOM, 800);
  assert.deepStrictEqual(spoken(w.ofType('final')), [{ type: 'final', id: 's1', n: 1, text: 'the long beginning and the end' }]);
  const texts = w.ofType('words').map((m) => m.text);
  assert.ok(texts.every((text, i) => i === 0 || text.length >= texts[i - 1].length), 'the words never get fewer: ' + texts);
});

test('dictation ends when it is pressed again, with the words that are left', async () => {
  const w = rig();
  await w.start(OWN);
  await w.play(VOICE, 500);
  w.host.handle({ type: 'finish', id: 's1' });
  await flush();
  assert.strictEqual(w.closed, 1, 'the microphone is off at once');
  assert.ok(!w.types().includes('closed'), 'the words come first');
  await w.answer('Go home');
  assert.deepStrictEqual(spoken(w.sent.slice(-2)), [{ type: 'final', id: 's1', n: 1, text: 'Go home' }, { type: 'closed', id: 's1', why: 'done' }]);
  assert.strictEqual(w.host.busy(), false);
});

test('dictation ends after 8 s of silence; continuous mode asks after 5 minutes', async () => {
  const w = rig();
  await w.start(OWN);
  await w.play(ROOM, LIMITS.silenceMs);
  assert.deepStrictEqual(w.sent.slice(-1), [{ type: 'closed', id: 's1', why: 'silence' }]);
  const c = rig();
  await c.start(OWN, 'continuous');
  await c.play(ROOM, LIMITS.idleMs - 20);
  assert.strictEqual(c.ofType('idle').length, 0);
  await c.play(ROOM, 20);
  assert.strictEqual(c.ofType('idle').length, 1);
  assert.strictEqual(c.host.busy(), true, 'the worker decides');
});

test('a refused key ends the session at once and says which model it was', async () => {
  const w = rig();
  await w.start(OWN);
  await w.play(VOICE, 800);
  await w.answer({ ok: false, reason: 'auth' });
  assert.deepStrictEqual(w.sent.slice(-2), [
    { type: 'refused', id: 's1', service: 'openrouter', model: OWN.model, reason: 'auth' }, { type: 'closed', id: 's1', why: 'refused', reason: 'auth' }
  ]);
  assert.strictEqual(w.closed, 1);
});

test('a lost network keeps the words that were heard, and three in a row end it', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(VOICE, 800);
  await w.answer('Find a kettle');
  const lost = { ok: false, reason: 'network' };
  for (let i = 0; i < 3; i += 1) {
    if (i) await w.play(VOICE, 400);
    w.answers = [lost, lost, lost];
    await w.play(ROOM, 800);
    w.answers = [];
  }
  assert.deepStrictEqual(w.ofType('final').map((m) => [m.text, m.failed]), [['Find a kettle', 'network'], ['', 'network'], ['', 'network']]);
  assert.deepStrictEqual(w.sent.slice(-1), [{ type: 'closed', id: 's1', why: 'failing', reason: 'network' }]);
});

test('the free trial is heard sentence by sentence, like a key: words while it is spoken, and nothing without a voice', async () => {
  const w = rig();
  await w.start(TRIAL);
  assert.strictEqual(w.timers.size, 0, 'no cap of its own on a press');
  await w.play(VOICE, 800);
  assert.deepStrictEqual([w.calls[0].service, w.calls[0].model, w.calls[0].key], ['fsb', TRIAL.model, TRIAL.key], 'the trial ID goes where a key does');
  await w.answer('Find a kettle');
  await w.play(VOICE, 800);
  await w.answer('Find a kettle under');
  assert.deepStrictEqual(spoken(w.ofType('words')), [{ type: 'words', id: 's1', n: 1, text: 'Find a kettle', count: 3 }]);
  await w.play(ROOM, 800);
  await w.answer('Find a kettle under fifty.');
  assert.deepStrictEqual(spoken(w.ofType('final')), [{ type: 'final', id: 's1', n: 1, text: 'Find a kettle under fifty.' }]);
  assert.ok(w.calls.every((call) => call.service === 'fsb' && call.key === TRIAL.key));
  const empty = rig();
  await empty.start(TRIAL);
  await empty.play(ROOM, 2000);
  empty.host.handle({ type: 'finish', id: 's1' });
  await flush();
  assert.deepStrictEqual([empty.calls.length, empty.sent.slice(-1)[0].why], [0, 'done']);
});

test('a free trial that is over ends the session with the server\'s own reason', async () => {
  const w = rig();
  await w.start(TRIAL, 'continuous');
  await w.play(VOICE, 800);
  await w.answer({ ok: false, reason: 'trial', trial: 'trial_paused', resetsAt: '2027-01-01T00:00:00.000Z' });
  assert.deepStrictEqual(w.sent.slice(-2), [
    { type: 'refused', id: 's1', service: 'fsb', model: TRIAL.model, reason: 'trial', trial: 'trial_paused', resetsAt: '2027-01-01T00:00:00.000Z' },
    { type: 'closed', id: 's1', why: 'refused', reason: 'trial' }
  ]);
  assert.strictEqual(w.closed, 1);
  // A sentence its server could not take is one failed sentence, and the mic stays on.
  const busy = rig();
  await busy.start(TRIAL);
  await busy.play(VOICE, 800);
  await busy.answer({ ok: false, reason: 'unavailable' });
  assert.deepStrictEqual([busy.ofType('refused').length, busy.closed], [0, 0]);
});

test("the browser's recognition: words as they come, and its own errors", async () => {
  const w = rig();
  await w.start({ engine: 'browser' });
  assert.strictEqual(w.mics, 0, 'it opens the microphone itself');
  w.on.start();
  w.on.result('', 'find a');
  w.on.result('Find a kettle', '');
  assert.deepStrictEqual(w.ofType('words').map((m) => m.text), ['find a', 'Find a kettle']);
  assert.deepStrictEqual(Array.from(w.timers.values()).map((t) => t.ms), [LIMITS.silenceMs]);
  w.host.handle({ type: 'finish', id: 's1' });
  assert.strictEqual(w.stopped, true);
  w.on.end();
  assert.deepStrictEqual(w.sent.slice(-2), [{ type: 'final', id: 's1', n: 1, text: 'Find a kettle' }, { type: 'closed', id: 's1', why: 'done' }]);
  const broken = rig();
  await broken.start({ engine: 'browser' });
  broken.on.error('network');
  assert.deepStrictEqual(broken.sent, [{ type: 'closed', id: 's1', why: 'recognition', reason: 'network' }]);
  const none = rig();
  none.deaf = true;
  await none.start({ engine: 'browser' });
  assert.deepStrictEqual(none.sent, [{ type: 'failed', id: 's1', why: 'unsupported' }]);
});

test('a microphone that cannot be opened says why', async () => {
  for (const state of ['prompt', 'denied']) {
    const w = rig();
    w.state = state;
    await w.start(OWN);
    assert.deepStrictEqual([w.sent, w.mics], [[{ type: 'failed', id: 's1', why: 'denied', state }], 0]);
  }
  for (const [error, why] of [['NotFoundError', 'no_mic'], ['NotReadableError', 'busy'], ['NotAllowedError', 'denied'], ['TypeError', 'failed']]) {
    const w = rig();
    w.error = error;
    await w.start(OWN);
    assert.deepStrictEqual(w.sent, [{ type: 'failed', id: 's1', why }]);
  }
});

test('cancel is silent, a lost microphone is not, and a new session ends the old one', async () => {
  const w = rig();
  await w.start(OWN);
  await w.play(VOICE, 800);
  w.host.handle({ type: 'cancel', id: 's1' });
  assert.strictEqual(w.calls[0].signal.aborted, true);
  await w.answer('Too late');
  assert.deepStrictEqual([w.types(), w.closed, w.host.busy()], [['open', 'speech'], 1, false]);
  await w.start(OWN);
  w.host.handle({ type: 'start', id: 's2', mode: 'dictate', engine: OWN });
  await flush();
  assert.strictEqual(w.closed, 2);
  w.host.handle({ type: 'finish', id: 's1' });
  w.host.handle({ type: 'still', id: 's1' });
  w.host.handle({ type: 'still', id: 's2' });
  assert.deepStrictEqual(w.sent.slice(-2), [{ type: 'closed', id: 's1', why: 'gone' }, { type: 'here', id: 's2' }]);
  w.lost();
  assert.deepStrictEqual(w.sent.slice(-1), [{ type: 'closed', id: 's2', why: 'mic_lost' }]);
});

test('a voice has a pitch, from low to high and in some noise; a noise has none', () => {
  const heard = (sound, frames = 100) => {
    const detector = H.createDetector();
    for (let i = 0; i < 50; i += 1) detector.push(ROOM);
    const all = Array.from({ length: frames }, () => detector.push(sound()));
    return all.filter((one) => one.pitched).length / all.length;
  };
  for (const hertz of [80, 100, 150, 220, 390]) {
    let t = 0;
    const hum = noise(0.03);
    const speaking = () => hum().map((x) => { t += 1 / RATE; return x + 0.2 * [1, 2, 3, 4, 5].reduce((sum, h) => sum + Math.sin(2 * Math.PI * hertz * h * t) / h, 0); });
    assert.ok(heard(speaking) > 0.95, hertz + ' Hz: ' + heard(speaking));
  }
  for (const [name, sound] of Object.entries({ breath: breath(0.5), sigh: sigh(0.5), hiss: hiss(0.1), keys: keys(0.8) })) {
    assert.ok(heard(sound, 1500) < 0.02, name + ': ' + heard(sound, 1500));
  }
});

test('a minute of breathing, typing or hiss starts nothing, and a voice after it is heard', async () => {
  for (const [name, sound] of Object.entries({ 'quiet breath': breath(0.05), 'loud breath': breath(0.6), keys: keys(0.8), hiss: hiss(0.1) })) {
    const w = rig();
    await w.start(OWN, 'continuous');
    await w.play(ROOM, 1000);
    await w.play(sound, 60000);
    assert.deepStrictEqual([w.types(), w.calls.length], [['open'], 0], name);
    await w.play(VOICE, 400);
    await w.play(ROOM, 800);
    assert.deepStrictEqual([w.ofType('speech').map((m) => m.on), w.calls.length > 0], [[true, false], true], name + ', then a word');
  }
});

test('a sigh can ring like a voice for a moment, and is not sent', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(ROOM, 1000);
  await w.play(sigh(0.5), 120000);
  const told = w.ofType('final');
  assert.ok(told.length > 0 && told.length < 6, 'a few of 36 begin a sentence: ' + told.length);
  assert.deepStrictEqual([w.calls.length, new Set(told.map((m) => m.sound.dropped))], [0, new Set(['no_voice'])]);
  assert.ok(told.some((m) => m.sound.pitchedMs >= LIMITS.minVoiceMs), 'also one with enough of a pitch, which is a small part of it');
});

test('what is loud beside a vowel is part of the word; a breath after the last one is not', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(ROOM, 500);
  const s = hiss(0.1);
  await w.play(VOICE, 200);
  await w.play(s, 200);       // "yes, six"
  await w.play(VOICE, 200);
  await w.play(s, 160);
  await w.play(breath(0.3), 640);
  assert.deepStrictEqual(w.ofType('speech').map((m) => m.on), [true], 'the pause is not long enough yet');
  await w.play(breath(0.3), 160);
  assert.deepStrictEqual(w.ofType('speech').map((m) => m.on), [true, false], 'the breath does not hold the sentence open');
  assert.ok(w.calls[0].seconds < 1.7, 'nor go along with it: ' + w.calls[0].seconds);
  for (const call of w.calls) call.resolve({ ok: true, text: 'Yes, six.' });
  await flush();
  const { sound } = w.ofType('final')[0];
  assert.ok(sound.pitchedMs >= 320 && sound.pitchedMs <= 460 && sound.loudMs > sound.pitchedMs + 200, JSON.stringify(sound));
});

test('a short word with a breath right after it is sent', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(ROOM, 1000);
  await w.play(VOICE, 120);
  await w.play(noise(0.3, { low: 300, high: 1500 }), 1000);
  for (const call of w.calls) call.resolve({ ok: true, text: 'Stop.' });
  await flush();
  assert.deepStrictEqual(w.ofType('final').map((m) => m.text), ['Stop.']);
});

test('a word can be short, and its first sound goes with it', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(ROOM, 1000);
  await w.play(hiss(0.1), 200);   // "st"
  await w.play(VOICE, 120);       // "o"
  await w.play(ROOM, 720);
  const { samples } = w.calls[w.calls.length - 1];
  const loudAt = samples.findIndex((x) => Math.abs(x) > 0.05) / RATE;
  const vowelAt = samples.findIndex((x) => Math.abs(x) > 0.15) / RATE;
  assert.ok(vowelAt - loudAt > 0.19 && vowelAt - loudAt < 0.21, 'the 200 ms before the vowel are in the clip: ' + [loudAt, vowelAt]);
  const { length } = w.calls;
  await w.play(VOICE, 60);
  await w.play(ROOM, 800);
  assert.strictEqual(w.ofType('speech').length, 4, 'it began');
  for (const call of w.calls) call.resolve({ ok: true, text: 'Stop.' });
  await flush();
  assert.deepStrictEqual([w.calls.length, w.ofType('final').map((m) => m.sound.dropped)], [length, [undefined, 'no_voice']], 'half of that is no word');
});

test('what Whisper makes of a noise is not shown while it goes on', async () => {
  const w = rig();
  await w.start(OWN, 'continuous');
  await w.play(ROOM, 1000);
  await w.play(VOICE, 800);
  await w.answer({ ok: true, text: 'Thank you.', noSpeech: 0.5 });
  await w.play(VOICE, 800);
  await w.answer({ ok: true, text: 'Thank you.', noSpeech: 0.5 });
  assert.deepStrictEqual([w.calls.length, w.ofType('words').length], [2, 0]);
});

test('a noise that stays becomes the room within seconds, and a voice does not', () => {
  const detector = H.createDetector();
  for (let i = 0; i < 50; i += 1) detector.push(ROOM);
  const fan = hiss(0.03);
  assert.strictEqual(detector.push(fan()).loud, true);
  let loud = 0;
  for (let i = 0; i < 9000 / FRAME_MS; i += 1) loud += detector.push(fan()).loud ? 1 : 0;
  assert.ok(loud * FRAME_MS < 8000 && !detector.push(fan()).loud, 'after ' + loud * FRAME_MS + ' ms');
  assert.strictEqual(detector.push(VOICE).loud, true);
  const other = H.createDetector();
  for (let i = 0; i < 50; i += 1) other.push(ROOM);
  for (let i = 0; i < 20000 / FRAME_MS; i += 1) other.push(VOICE);
  assert.strictEqual(other.push(VOICE).pitched, true, '20 s without a pause are still speech');
});

test('a sentence brings its numbers, and noises are told with the next thing there is to say', async () => {
  const w = rig();
  await w.start({ ...OWN }, 'continuous');
  await w.play(ROOM, 1000);
  await w.play(breath(0.3), 5000);
  assert.deepStrictEqual(w.types(), ['open'], 'a noise wakes nobody');
  await w.play(VOICE, 400);
  await w.play(ROOM, 720);
  await w.answer({ ok: true, text: 'Go home.', language: 'english', noSpeech: 0.01, logprob: -0.2 });
  assert.deepStrictEqual(w.types(), ['open', 'noise', 'speech', 'speech', 'final']);
  const [told] = w.ofType('noise');
  assert.deepStrictEqual([told.count, told.ms > 1000 && told.ms < 4000, told.peak > 9, told.rough > 0.45, told.room < -50], [2, true, true, true, true], JSON.stringify(told));
  const { sound } = w.ofType('final')[0];
  assert.deepStrictEqual([sound.language, sound.noSpeech, sound.logprob, 'dropped' in sound], ['english', 0.01, -0.2, false]);
  assert.ok(sound.pitchedMs >= 340 && sound.pitchedMs <= sound.loudMs && sound.loudMs <= 420 && sound.ms > 1000 && sound.peak > 15 && sound.room < -50, JSON.stringify(sound));
  await w.play(keys(0.8), 3000);
  await w.play(ROOM, 300);
  w.host.handle({ type: 'finish', id: 's1' });
  await flush();
  assert.deepStrictEqual(w.types().slice(-2), ['noise', 'closed'], 'at the latest when it ends');
  assert.strictEqual(w.ofType('noise')[1].count, 1, 'keys without a pause are one noise, and what was told is not told again');
  await w.start(OWN, 'continuous');
  await w.play(breath(0.3), 5000);
  await w.play(ROOM, LIMITS.idleMs - 5000);
  assert.deepStrictEqual(w.types().slice(-2), ['noise', 'idle']);
});

test("a short sound with one of Whisper's lines is dropped; a longer sentence shows which languages are spoken", async () => {
  const w = rig();
  w.host.handle({ type: 'start', id: 's1', mode: 'continuous', engine: OWN, languages: ['en-US'] });
  await flush();
  await w.play(ROOM, 1000);
  const word = async (reply, ms = 200) => {
    await w.play(VOICE, ms);
    for (const call of w.calls) call.resolve({ ok: true, ...reply });
    await w.play(ROOM, 800);
    for (const call of w.calls) call.resolve({ ok: true, ...reply });
    await flush();
    const { text, sound } = w.ofType('final').slice(-1)[0];
    return sound.dropped || text;
  };
  assert.strictEqual(await word({ text: 'Okay.', noSpeech: 0.5 }), 'stock');
  assert.strictEqual(await word({ text: 'Okay.', noSpeech: 0.1 }), 'Okay.');
  assert.strictEqual(await word({ text: 'Abre isto.', noSpeech: 0.1, language: 'portuguese' }), 'Abre isto.');
  assert.strictEqual(await word({ text: 'Abre isto.', noSpeech: 0.5, language: 'portuguese' }), 'language', 'one short word shows nothing');
  assert.strictEqual(await word({ text: 'Abre as notícias de hoje.', noSpeech: 0.05, language: 'portuguese' }, 1800), 'Abre as notícias de hoje.');
  assert.strictEqual(await word({ text: 'Abre isto.', noSpeech: 0.5, language: 'portuguese' }), 'Abre isto.');
});

test('the port: the worker\'s is taken, a page\'s is not, and a new one is opened when it has gone', async () => {
  const opened = [];
  const listeners = [];
  const event = () => { const fns = []; return { fns, addListener: (fn) => fns.push(fn) }; };
  const makePort = (sender) => ({ name: H.PORT, sender, sent: [], onMessage: event(), onDisconnect: event(), postMessage(m) { if (this.dead) throw new Error('closed'); this.sent.push(m); }, disconnect() { this.dead = true; } });
  const T = require('../extension/utils/voice-transcribe.js');
  const host = H.install({ id: 'x', onConnect: { addListener: (fn) => listeners.push(fn) }, connect: ({ name }) => { const port = makePort(); port.name = name; opened.push(port); return port; } });
  assert.ok(T && host);
  const page = makePort({ id: 'x', tab: { id: 3 } });
  listeners[0](page);
  assert.strictEqual(page.dead, true);
  const worker = makePort({ id: 'x' });
  listeners[0](worker);
  worker.onMessage.fns[0]({ type: 'still', id: 'a' });
  assert.deepStrictEqual(worker.sent, [{ type: 'closed', id: 'a', why: 'gone' }]);
  worker.onDisconnect.fns[0]();
  host.handle({ type: 'still', id: 'b' });
  assert.deepStrictEqual([opened.length, opened[0].name, opened[0].sent.length], [1, 'fsb-voice', 1], 'the next word wakes the worker');
  opened[0].dead = true;
  host.handle({ type: 'still', id: 'c' });
  assert.deepStrictEqual([opened.length, opened[1].sent.length], [2, 1]);
});

test('a microphone whose owner asks the user says so first, then opens or says no', async () => {
  const w = rig();
  w.state = 'asks';
  await w.start(OWN);
  assert.deepStrictEqual([w.types(), w.mics], [['asking', 'open'], 1]);
  const no = rig();
  no.state = 'asks';
  no.error = 'NotAllowedError';
  await no.start(OWN);
  assert.deepStrictEqual(no.sent, [{ type: 'asking', id: 's1' }, { type: 'failed', id: 's1', why: 'denied' }], 'a no after the question has no state: nothing is left to ask');
});

// Safari: the host in the worker, joined to its session by utils/port-pair.js.
function inWorker(over) {
  const P = require('../extension/utils/port-pair.js');
  const w = { status: { permission: 'granted' }, opened: 0, closed: 0, calls: [], text: 'Find a kettle.' };
  w.here = H.inWorker({
    status: async () => { if (w.silent) throw new Error('the app did not answer'); return w.status; },
    open: async (onFrame, onLost) => {
      if (w.error) throw Object.assign(new Error('no'), { name: w.error });
      w.opened += 1;
      w.frame = onFrame;
      w.lost = onLost;
      return { close: () => { w.closed += 1; } };
    },
    transcribe: async (request) => { w.calls.push(request); return { ok: true, text: w.text }; },
    setTimer: () => 1,
    clearTimer: () => {},
    ...over
  });
  w.connect = () => {
    const [mine, theirs] = P.create(H.PORT);
    const end = { port: mine, heard: [], gone: false };
    mine.onMessage.addListener((message) => end.heard.push(message));
    mine.onDisconnect.addListener(() => { end.gone = true; });
    w.here.link(theirs);
    end.types = () => end.heard.map((m) => m.type);
    end.start = async (engine, mode) => { mine.postMessage({ type: 'start', id: 's1', mode: mode || 'dictate', engine: engine || OWN, languages: ['en-US'] }); await flush(); };
    return end;
  };
  w.play = async (frame, ms) => { for (let at = 0; at < ms; at += FRAME_MS) w.frame(frame); await flush(); };
  return w;
}

test('in a worker: a sentence from the microphone it is given reaches the other end of the pair', async () => {
  const w = inWorker();
  const end = w.connect();
  await end.start();
  assert.deepStrictEqual([end.types(), w.opened, w.here.busy()], [['open'], 1, true]);
  await w.play(VOICE, 1000);
  await w.play(ROOM, 1000);
  const final = end.heard.filter((m) => m.type === 'final');
  assert.deepStrictEqual([final.length, final[0].n, final[0].text, final[0].id], [1, 1, 'Find a kettle.', 's1']);
  assert.ok(w.calls.length >= 1 && w.calls.every((call) => call.service === 'openrouter' && call.key === 'sk-or-1' && call.rate === RATE), 'the words come from the key of the user');
  end.port.postMessage({ type: 'finish', id: 's1' });
  await flush();
  assert.deepStrictEqual([end.types().slice(-1), w.closed, w.here.busy()], [['closed'], 1, false]);
});

test('in a worker: the owner of the microphone asks the user, and its no is a no', async () => {
  const first = inWorker();
  first.status = { permission: 'undetermined' };
  const asked = first.connect();
  await asked.start();
  assert.deepStrictEqual(asked.types(), ['asking', 'open'], 'the session is told that there is a question to answer');
  for (const [error, why] of [['NotAllowedError', 'denied'], ['NotSupportedError', 'unsupported'], ['NotFoundError', 'no_mic'], ['NotReadableError', 'busy'], ['Error', 'failed']]) {
    const w = inWorker();
    w.error = error;
    const end = w.connect();
    await end.start();
    assert.deepStrictEqual(end.heard, [{ type: 'failed', id: 's1', why }], error);
  }
  // An app that does not say what macOS thinks is found out as the microphone opens.
  const silent = inWorker();
  silent.silent = true;
  const end = silent.connect();
  await end.start();
  assert.deepStrictEqual(end.types(), ['open']);
});

test('in a worker: no page to recognise speech, and the last pair is the one', async () => {
  const w = inWorker();
  const browser = w.connect();
  await browser.start({ engine: 'browser' });
  assert.deepStrictEqual(browser.heard, [{ type: 'failed', id: 's1', why: 'unsupported' }]);
  const first = w.connect();
  await flush();
  assert.strictEqual(browser.gone, true, 'a new pair ends the one before');
  await first.start();
  const second = w.connect();
  await flush();
  second.port.postMessage({ type: 'still', id: 's1' });
  second.port.postMessage({ type: 'still', id: 'other' });
  await flush();
  assert.deepStrictEqual([second.heard, first.gone], [[{ type: 'here', id: 's1' }, { type: 'closed', id: 'other', why: 'gone' }], true]);
  first.port.onMessage.addListener(() => { throw new Error('the old end hears nothing more'); });
  await w.play(VOICE, 1000);
  await w.play(ROOM, 1000);
  assert.ok(second.types().includes('final'));
  // With no end at all, what it has to say goes nowhere and nothing breaks.
  second.port.disconnect();
  await flush();
  w.lost('device_changed');
  await flush();
  assert.strictEqual(w.here.busy(), false);
});

test('only a document answers the runtime port: a worker that loads the file joins the host itself', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'offscreen', 'voice-host.js'), 'utf8');
  const load = (extra) => {
    const listeners = [];
    const context = vm.createContext({
      chrome: { runtime: { id: 'x', onConnect: { addListener: (fn) => listeners.push(fn) }, connect: () => { throw new Error('nobody to call'); } } },
      FsbVoiceTranscribe: require('../extension/utils/voice-transcribe.js'),
      setTimeout, clearTimeout, ...extra
    });
    vm.runInContext(source, context);
    return { listeners, api: context.FsbVoiceHost };
  };
  const worker = load({});
  assert.deepStrictEqual([worker.listeners.length, typeof worker.api.inWorker, typeof worker.api.createHost], [0, 'function', 'function']);
  assert.strictEqual(load({ document: {} }).listeners.length, 1, 'the offscreen document still does');
});

test('the offscreen page has all it takes to listen to one voice', async () => {
  const at = path.join(__dirname, '..', 'extension', 'offscreen');
  const page = fs.readFileSync(path.join(at, 'lattice-host.html'), 'utf8');
  const listeners = [];
  const workers = [];
  const context = vm.createContext({
    chrome: { runtime: { id: 'x', getURL: (file) => 'chrome-extension://x/' + file, onConnect: { addListener: (fn) => listeners.push(fn) } } },
    document: {}, navigator: { permissions: { query: async () => ({ state: 'prompt' }) } }, performance, AbortController, URL,
    Worker: class { constructor(url) { workers.push(String(url)); } addEventListener() {} postMessage() {} terminate() {} },
    setTimeout, clearTimeout
  });
  context.self = context;
  // The page's own scripts for the microphone, in its own order.
  for (const [, file] of page.matchAll(/<script src="([^"]*(?:voice-|fsb-trial)[^"]*)"/g)) vm.runInContext(fs.readFileSync(path.join(at, file), 'utf8'), context, { filename: file });
  const lock = context.FsbVoiceHost.lockOf(context);
  const host = fs.readFileSync(path.join(at, 'voice-host.js'), 'utf8');
  for (const name of new Set(Array.from(host.matchAll(/deps\.lock\.(\w+)/g), ([, one]) => one))) assert.ok(['function', 'number'].includes(typeof lock[name]), name);

  const heard = [];
  const event = () => { const fns = []; return { addListener: (fn) => fns.push(fn), emit: (message) => fns.forEach((fn) => fn(message)) }; };
  const port = { name: 'fsb-voice', sender: { id: 'x' }, onMessage: event(), onDisconnect: event(), postMessage: (message) => heard.push(message), disconnect() {} };
  listeners[0](port);
  port.onMessage.emit({ type: 'start', id: 's1', mode: 'continuous', engine: { engine: 'openrouter', model: 'm', key: 'k' }, languages: ['en'], lock: { to: 'me', print: Array(192).fill(0.07) } });
  await flush();
  assert.strictEqual(workers.length, 1, 'the model is loaded for it');
  assert.deepStrictEqual(heard.map(({ type, why }) => [type, why]), [['failed', 'denied']], 'and only the microphone is missing here');
});

test('the worklet cuts the sound into frames of 20 ms', () => {
  let Processor;
  const context = vm.createContext({ AudioWorkletProcessor: class { constructor() { this.port = { posted: [], postMessage(frame) { this.posted.push(frame); } }; } }, registerProcessor: (_name, one) => { Processor = one; }, Float32Array });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'extension', 'offscreen', 'voice-worklet.js'), 'utf8'), context);
  const worklet = new Processor();
  for (let i = 0; i < 10; i += 1) assert.strictEqual(worklet.process([[Float32Array.from({ length: 128 }, (_, j) => i * 128 + j)]]), true);
  assert.strictEqual(worklet.process([[]]), true);
  assert.deepStrictEqual(worklet.port.posted.map((f) => [f.length, f[0], f[319]]), [[320, 0, 319], [320, 320, 639], [320, 640, 959], [320, 960, 1279]]);
});

test('the offscreen page loads the words before the host, and the host before nothing', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'extension', 'offscreen', 'lattice-host.html'), 'utf8');
  const at = (file) => page.indexOf('src="' + file + '"');
  // The words need the free trial's addresses (utils/fsb-trial.js), and the host needs the words.
  assert.ok(at('../utils/fsb-trial.js') > 0 && at('../utils/voice-transcribe.js') > at('../utils/fsb-trial.js') && at('voice-host.js') > at('../utils/voice-transcribe.js'));
  assert.strictEqual(at('../utils/fsb-transcription.js'), -1);
  const host = fs.readFileSync(path.join(__dirname, '..', 'extension', 'offscreen', 'voice-host.js'), 'utf8');
  assert.ok(!/MediaRecorder|FsbTranscription|hosted/.test(host), 'no clip is recorded for anyone: every engine but the browser gets the frames');
});
