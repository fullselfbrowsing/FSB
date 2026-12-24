'use strict';

/**
 * offscreen/voice-host.js with a microphone made of numbers: where speech
 * begins and ends, what is sent and when, the three engines, the ends of a
 * session, and the port that either side may open.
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
const tone = (level) => Float32Array.from({ length: 320 }, (_, i) => Math.sin(i) * level);
const VOICE = tone(0.2);
const ROOM = tone(0.002);

const OWN = { engine: 'openrouter', model: 'openai/whisper-large-v3-turbo', key: 'sk-or-1' };
const HOSTED = { engine: 'fsb', voiceId: 'v1', maxSeconds: 60 };

function rig(over) {
  const w = {
    sent: [], calls: [], answers: [], timers: new Map(), state: 'granted', mics: 0, closed: 0, clips: 0, hosted: [], reply: { ok: true, text: 'hello there' }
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
      return { close: () => { w.closed += 1; }, record: () => ({ stop: async () => { w.clips += 1; return { size: 9 }; } }) };
    },
    recognize: (lang, on) => { w.lang = lang; w.on = on; return w.deaf ? null : { stop: () => { w.stopped = true; }, abort: () => { w.aborted = true; } }; },
    transcribe: (request) => new Promise((resolve) => {
      const call = { ...request, seconds: request.samples.length / request.rate, resolve };
      w.calls.push(call);
      if (w.answers.length) resolve(w.answers.shift());
    }),
    hosted: async (request) => { w.hosted.push(request); return w.reply; },
    minClipMs: 600,
    setTimer: (fn, ms) => { timer += 1; w.timers.set(timer, { fn, ms }); return timer; },
    clearTimer: (id) => w.timers.delete(id),
    ...over
  });
  w.start = async (engine, mode) => { w.host.handle({ type: 'start', id: 's1', mode: mode || 'dictate', engine, lang: 'en-GB' }); await flush(); };
  w.play = async (frame, ms) => { for (let at = 0; at < ms; at += FRAME_MS) w.frame(frame); await flush(); };
  // Speech has small gaps; a tone without any becomes part of the room.
  w.talk = async (ms) => { for (let at = 0; at < ms; at += 500) { await w.play(VOICE, 400); await w.play(ROOM, 100); } };
  w.ofType = (type) => w.sent.filter((m) => m.type === type);
  w.types = () => w.sent.map((m) => m.type);
  w.answer = async (reply, at) => { w.calls[at === undefined ? w.calls.length - 1 : at].resolve(typeof reply === 'string' ? { ok: true, text: reply } : reply); await flush(); };
  return w;
}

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
  assert.ok(w.calls[0].seconds >= 0.95 && w.calls[0].seconds < 1.1, 'with a little of what came before: ' + w.calls[0].seconds);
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
  assert.deepStrictEqual(w.ofType('final'), [{ type: 'final', id: 's1', n: 1, text: 'Find a kettle under fifty euros.' }]);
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
  assert.deepStrictEqual(w.ofType('final'), [{ type: 'final', id: 's1', n: 1, text: 'the long beginning and the end' }]);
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
  assert.deepStrictEqual(w.sent.slice(-2), [{ type: 'final', id: 's1', n: 1, text: 'Go home' }, { type: 'closed', id: 's1', why: 'done' }]);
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

test("FSB's transcription gets one clip a press, and none without a voice in it", async () => {
  const w = rig();
  await w.start(HOSTED);
  assert.deepStrictEqual(Array.from(w.timers.values()).map((t) => t.ms), [60000], 'the clip cap');
  await w.play(VOICE, 900);
  await w.play(ROOM, 800);
  assert.deepStrictEqual([w.ofType('speech').map((m) => m.on), w.calls.length], [[true, false], 0]);
  await w.play(ROOM, LIMITS.silenceMs);
  assert.deepStrictEqual(w.hosted.map((r) => r.voiceId), ['v1']);
  assert.deepStrictEqual(w.sent.slice(-2), [{ type: 'hosted', id: 's1', reply: w.reply }, { type: 'closed', id: 's1', why: 'silence' }]);
  const empty = rig();
  await empty.start(HOSTED);
  await empty.play(ROOM, 2000);
  empty.host.handle({ type: 'finish', id: 's1' });
  await flush();
  assert.deepStrictEqual([empty.hosted.length, empty.sent.slice(-1)[0].why], [0, 'done']);
});

test("the browser's recognition: words as they come, and its own errors", async () => {
  const w = rig();
  await w.start({ engine: 'browser' });
  assert.strictEqual(w.mics, 0, 'it opens the microphone itself');
  assert.strictEqual(w.lang, 'en-GB');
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

test('a steady noise becomes the room after a while', () => {
  const detector = H.createDetector();
  for (let i = 0; i < 50; i += 1) detector.push(ROOM);
  assert.strictEqual(detector.push(VOICE).voiced, true);
  const fan = tone(0.01);
  let voiced = true;
  for (let i = 0; i < 60000 / FRAME_MS; i += 1) ({ voiced } = detector.push(fan));
  assert.strictEqual(voiced, false);
  assert.strictEqual(detector.push(VOICE).voiced, true);
});

test('the port: the worker\'s is taken, a page\'s is not, and a new one is opened when it has gone', async () => {
  const opened = [];
  const listeners = [];
  const event = () => { const fns = []; return { fns, addListener: (fn) => fns.push(fn) }; };
  const makePort = (sender) => ({ name: H.PORT, sender, sent: [], onMessage: event(), onDisconnect: event(), postMessage(m) { if (this.dead) throw new Error('closed'); this.sent.push(m); }, disconnect() { this.dead = true; } });
  const T = require('../extension/utils/voice-transcribe.js');
  global.FsbTranscription = require('../extension/utils/fsb-transcription.js');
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
  assert.ok(at('../utils/fsb-transcription.js') > 0 && at('../utils/voice-transcribe.js') > 0 && at('voice-host.js') > at('../utils/voice-transcribe.js'));
});
