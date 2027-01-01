'use strict';

/**
 * A press of the mic in Safari's bar, from the Mac's microphone to the text box.
 *
 * Chrome hears the microphone in its offscreen document. Safari has none, so
 * FSB's Mac app is the microphone (utils/native-mic.js), the host that finds
 * the sentences runs in the worker (offscreen/voice-host.js, inWorker), and a
 * pair of ports joins it to the session (utils/port-pair.js,
 * utils/voice-session.js). Each part has a suite of its own. This one loads
 * what Safari's worker loads, in its order, and runs the lines of background.js
 * that join the parts, as they ship. Only the two far ends are stand-ins: the
 * native side (chrome.runtime.sendNativeMessage) and the provider (fetch).
 *
 * Locks:
 *   1. the worker loads the host after the words, and nothing answers a runtime port;
 *   2. a press opens the Mac's microphone, a sentence reaches the text box, a
 *      second press closes the microphone;
 *   3. while it listens the worker is held, with the session's tab as the one to keep;
 *   4. macOS asks the first time, the session waits, and a no has its own card;
 *   5. an app that does not answer, a microphone that ends by itself and a
 *      missing key each say so, and none leaves the microphone open;
 *      without a key the free trial hears, after its card;
 *   6. voice mode sorts a sentence and hands it to the bar;
 *   7. the log holds numbers and names, never a word that was said;
 *   8. Chrome's worker takes none of this path;
 *   9. what the words and the sorting cost is counted, as it is in Chrome.
 *
 * Run: node tests/safari-voice.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const EXT = path.join(__dirname, '..', 'extension');
const source = (file) => fs.readFileSync(path.join(EXT, file), 'utf8');
const background = readWorkerSource();

const TAB = 7;
const RATE = 16000;
const KEYED = { voiceInputEnabled: true, openrouterApiKey: 'sk-or-1', fsbVoiceNotices: { openrouter: true } };
const flush = async (turns = 12) => { for (let i = 0; i < turns; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
const until = async (what, said) => {
  for (let i = 0; i < 200; i += 1) { if (what()) return; await flush(2); }
  assert.fail('never happened: ' + said);
};

// One frame of a voice (the harmonics of 150 Hz) and one of a quiet room, as
// the 16-bit samples the Mac app sends.
const tone = (level) => Array.from({ length: 320 }, (_, i) => Math.round(32767 * level * [1, 2, 3, 4, 5].reduce((sum, h) => sum + Math.sin(2 * Math.PI * 150 * h * i / RATE) / h, 0)));
const VOICE = tone(0.2);
const ROOM = tone(0.0005);
function pcm(frame, count) {
  const bytes = Buffer.alloc(frame.length * 2 * count);
  for (let n = 0; n < count; n += 1) frame.forEach((value, i) => bytes.writeInt16LE(value, (n * frame.length + i) * 2));
  return bytes.toString('base64');
}

// The lines of background.js that this suite runs as they are.
function lines(from, to) {
  const start = background.indexOf(from);
  const end = background.indexOf(to, start);
  assert.ok(start >= 0 && end > start, 'background.js has: ' + from);
  return background.slice(start, end + to.length);
}
const LOAD = lines("if (globalThis.FsbPlatform?.caps?.micHost === 'native') {\n  try { importScripts('offscreen/voice-host.js');", '\n}\n');
const WATCH = lines('if (globalThis.FsbWorkerAwake) {\n  globalThis.fsbWorkerAwake = globalThis.FsbWorkerAwake.create({', '\n}\n');
const VOICE_LINES = lines("// Safari: the microphone's host in this worker (offscreen/voice-host.js,", 'globalThis.fsbVoice = fsbVoice;\n');

function area(data) {
  return {
    data,
    get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, structuredClone(data[k])])),
    set: async (patch) => { Object.assign(data, structuredClone(patch)); },
    remove: async (key) => { delete data[key]; }
  };
}

/**
 * A worker with what Safari's has of voice input, or Chrome's with platform
 * 'chrome'. settings: chrome.storage.local.
 */
function worker(settings, platform = 'safari') {
  const w = {
    native: [], poll: null, session: null, sessions: 0, permission: 'granted', asks: false, answers: true, settingsOpened: 0,
    fetches: [], text: 'Find a kettle.', usage: null, sortUsed: {}, counted: [], logs: [], cards: [], drafts: { [TAB]: '' }, bar: [], sorts: [], working: null,
    timers: new Map(), injected: [], connected: [], listeners: 0, offscreen: 0, loaded: []
  };

  // ---- the native side: FSB's Mac app (safari/FSB/Shared/MicCapture.swift) ----
  const ended = (reason) => ({ v: 1, t: 'micEnded', ok: false, reason });
  const opened = () => {
    w.sessions += 1;
    w.session = 'S' + w.sessions;
    return { v: 1, t: 'micStarted', ok: true, session: w.session, sampleRate: RATE, frame: 320, processing: 'voice', host: 'helper' };
  };
  const refused = () => ({ v: 1, t: 'micRefused', ok: false, reason: 'denied', permission: 'denied', host: 'helper' });
  function native(message) {
    switch (message.t) {
      case 'micStatus':
        return { v: 1, t: 'micStatus', ok: true, permission: w.permission, listening: !!w.session, processing: 'none', host: 'helper' };
      case 'micStart':
        if (w.permission === 'undetermined') {
          // macOS asks, and the reply waits for the answer.
          return new Promise((resolve) => { w.answer = (yes) => { w.permission = yes ? 'granted' : 'denied'; resolve(yes ? opened() : refused()); }; });
        }
        return w.permission === 'granted' ? opened() : refused();
      case 'micPoll':
        if (message.session !== w.session) return ended('stopped');
        return new Promise((resolve) => { w.poll = { message, resolve }; });
      case 'micStop':
        if (message.session === w.session) {
          w.session = null;
          if (w.poll) { w.poll.resolve(ended('stopped')); w.poll = null; }
        }
        return { v: 1, t: 'ack' };
      case 'micSettings':
        w.settingsOpened += 1;
        return { v: 1, t: 'micSettings', ok: true };
      default:
        return null;
    }
  }

  const runtime = {
    id: 'installed',
    lastError: null,
    getURL: (name) => (platform === 'safari' ? 'safari-web-extension://installed/' : 'chrome-extension://installed/') + name,
    onConnect: { addListener: () => { w.listeners += 1; } },
    connect: (options) => {
      w.connected.push(options.name);
      const event = () => ({ addListener: () => {} });
      return { name: options.name, postMessage: () => {}, disconnect: () => {}, onMessage: event(), onDisconnect: event() };
    },
    sendNativeMessage: (_app, message, done) => {
      w.native.push(JSON.parse(JSON.stringify(message)));   // a plain copy: the worker's objects are of another realm
      if (!w.answers) {
        // The app is not there: Safari answers with an error.
        setImmediate(() => { runtime.lastError = { message: 'no app' }; done(undefined); runtime.lastError = null; });
        return;
      }
      Promise.resolve(native(message)).then((reply) => done(reply));
    }
  };
  const chrome = {
    runtime,
    storage: { local: area({ ...KEYED, ...settings }), session: area({}) },
    tabs: {
      get: async (id) => ({ id, windowId: 3 }),
      query: async () => [],
      create: async () => { throw new Error('Safari has no page that asks for the microphone'); }
    },
    ...(platform === 'chrome' ? { offscreen: {} } : {})
  };

  // Timers of a second and more wait for the test (ring); shorter ones run.
  let timer = 0;
  const setTimer = (fn, ms) => {
    timer += 1;
    const id = timer;
    w.timers.set(id, { fn, ms: ms || 0 });
    if (!(ms >= 1000)) setTimeout(() => { if (w.timers.delete(id)) fn(); }, ms || 0);
    return id;
  };
  const clearTimer = (id) => { w.timers.delete(id); };

  const ctx = vm.createContext({
    chrome, __FSB_FORCE_PLATFORM__: platform, console, URL, AbortController, FormData, Blob, Intl, structuredClone, crypto: globalThis.crypto,
    setTimeout: setTimer, clearTimeout: clearTimer, setInterval: setTimer, clearInterval: clearTimer,
    atob: (text) => Buffer.from(text, 'base64').toString('binary'),
    navigator: { languages: ['en-US'] },
    // The provider. OpenRouter's lists are not reached; its transcription is.
    fetch: async (url, init) => {
      if (!String(url).endsWith('/audio/transcriptions')) throw new TypeError('offline');
      // A key's request is a form with the file in it; the free trial's is the WAV by itself.
      const form = typeof init.body.get === 'function';
      w.fetches.push({ url, key: init.headers.Authorization, model: form ? init.body.get('model') : '', bytes: form ? init.body.get('file').size : init.body.byteLength, type: init.headers['Content-Type'] || '' });
      return { status: 200, text: async () => JSON.stringify(Object.assign({ text: w.text }, w.usage ? { usage: w.usage } : {})) };
    },
    // What background.js has by the time it reaches the lines below.
    automationLogger: {
      info: (message, data) => w.logs.push(['info', message, structuredClone(data)]),
      warn: (message, data) => w.logs.push(['warn', message, structuredClone(data)])
    },
    contentScriptPorts: new Map(),
    activeSessions: new Map(),
    ensureContentScriptInjected: async (tabId) => { w.injected.push(tabId); },
    ensureLatticeOffscreen: async () => { w.offscreen += 1; },
    FsbPiLoop: { ask: async (want) => { w.sorts.push(want); return Object.assign({ ok: true, text: w.sort || 'task' }, w.sortUsed); } },
    initializeAnalytics: () => ({ trackUsage: async (...row) => { w.counted.push(row); } }),
    fsbHeadsUp: {
      push: () => {},
      draft: (tabId) => w.drafts[tabId],
      setDraft: (tabId, text) => { w.drafts[tabId] = text; },
      voiceCard: (tabId, card) => { w.cards.push({ tabId, ...card }); },
      said: () => {},
      work: () => ({ running: !!w.working, task: w.working || '', last: '', end: '', asked: false }),
      start: async (tabId, text) => { w.bar.push(['start', text]); w.working = text; return true; },
      heard: async (tabId, words) => { w.bar.push(['heard', words]); return true; },
      drop: async () => { w.bar.push(['drop']); w.working = null; },
      say: async (tabId, text, options) => { w.bar.push(['say', text, options]); return true; },
      stop: async () => { w.bar.push(['stop']); return true; }
    }
  });
  ctx.self = ctx;
  const evaluate = (file) => { w.loaded.push(file); vm.runInContext(source(file), ctx, { filename: file }); };
  ctx.importScripts = (...files) => files.forEach(evaluate);

  evaluate('utils/platform-adapter.js');
  if (platform === 'safari') {
    // What scripts/build-safari.mjs puts ahead of the worker (WORKER_MODULES), in its order.
    for (const file of ['utils/native-file-reader.js', 'utils/native-mic.js', 'utils/port-pair.js', 'utils/worker-awake.js']) evaluate(file);
  }
  evaluate('ai/loop-provider.js');   // costOf, with which background.js counts
  // The worker's own line, then the one that only Safari follows.
  ctx.importScripts('utils/fsb-trial.js', 'utils/voice-models.js', 'utils/voice-transcribe.js', 'utils/voice-session.js');
  ctx.importScripts('utils/voice-print-store.js');
  vm.runInContext(LOAD, ctx, { filename: 'background.js (the host)' });
  vm.runInContext(WATCH, ctx, { filename: 'background.js (the watch)' });
  vm.runInContext(VOICE_LINES, ctx, { filename: 'background.js (voice input)' });

  w.ctx = ctx;
  w.voice = ctx.fsbVoice;
  w.press = async () => { await w.voice.press(TAB); await flush(); };
  w.mic = () => { const mic = w.voice.mic(TAB); return mic && mic.state; };
  w.of = (type) => w.native.filter((message) => message.t === type);
  /** What the microphone hears next, a tenth of a second in each answer, as the app sends it. */
  w.play = async (frame, ms) => {
    for (let at = 0; at < ms; at += 100) {
      await until(() => w.poll, 'the worker asks for frames');
      const { message, resolve } = w.poll;
      w.poll = null;
      resolve({ v: 1, t: 'micFrames', ok: true, session: w.session, seq: message.after + 5, skipped: 0, pcm: pcm(frame, 5) });
      await flush(4);
    }
    await flush();
  };
  w.ring = async (ms) => { for (const [id, one] of Array.from(w.timers)) if (one.ms === ms) { w.timers.delete(id); one.fn(); } await flush(); };
  w.waits = (ms) => Array.from(w.timers.values()).filter((one) => one.ms === ms).length;
  w.logged = (message) => w.logs.filter((entry) => entry[1] === message).map((entry) => entry[2]);
  return w;
}

test('Safari\'s worker loads the host after the words, and nothing in it answers a runtime port', () => {
  const w = worker();
  assert.deepEqual(w.loaded.slice(-6), ['utils/fsb-trial.js', 'utils/voice-models.js', 'utils/voice-transcribe.js', 'utils/voice-session.js', 'utils/voice-print-store.js', 'offscreen/voice-host.js']);
  assert.equal(typeof w.ctx.FsbVoiceHost.inWorker, 'function');
  assert.equal(w.listeners, 0, 'the offscreen document\'s listener is not for a worker');
  assert.deepEqual([w.ctx.FsbPlatform.caps.micHost, w.ctx.FsbPlatform.caps.voiceInput, w.ctx.FsbPlatform.caps.offscreen], ['native', true, false]);
  // The load cannot take the worker with it.
  assert.match(LOAD, /try \{ importScripts\('offscreen\/voice-host\.js'\); \} catch \(e\) \{ console\.error\(/);
  assert.ok(background.indexOf(LOAD) > background.indexOf("importScripts('utils/fsb-trial.js', 'utils/voice-models.js', 'utils/voice-transcribe.js', 'utils/voice-session.js');"),
    'after the words the host needs as it loads');
  assert.equal((background.match(/importScripts\('offscreen\/voice-host\.js'\)/g) || []).length, 1);
});

test('a press, a sentence and a second press: from the Mac\'s microphone to the text box', async () => {
  const w = worker();
  w.drafts[TAB] = 'Please';
  assert.equal(w.mic(), null, 'no mic before the settings are read');
  await w.voice.ready();
  assert.equal(w.mic(), 'idle');
  await w.press();
  await until(() => w.mic() === 'on', 'the microphone opens');
  assert.deepEqual([w.of('micStatus').length, w.of('micStart').length, w.session, w.offscreen, w.connected], [1, 1, 'S1', 1, []],
    'macOS was asked what it thinks, the app opened the microphone, and no runtime port was opened');
  assert.deepEqual(w.logged('The microphone is open'), [{ host: 'helper', processing: 'voice' }]);

  // While it listens, the worker is held, and the session's tab is the one to keep a page in.
  assert.deepEqual([w.ctx.fsbWorkerAwake.holding(), w.voice.tab(), w.injected], [true, TAB, [TAB]]);

  await w.play(VOICE, 1200);
  await w.play(ROOM, 1200);
  await until(() => /kettle/.test(w.drafts[TAB]), 'the words reach the text box');
  assert.equal(w.drafts[TAB], 'Please Find a kettle.');
  assert.ok(w.fetches.length >= 1 && w.fetches.every((one) => one.url === 'https://openrouter.ai/api/v1/audio/transcriptions'
    && one.key === 'Bearer sk-or-1' && one.model === 'openai/whisper-large-v3-turbo' && one.bytes > 44), 'by the key of the user, as a WAV file');

  // Nothing is sent while nobody speaks.
  const sent = w.fetches.length;
  await w.play(ROOM, 3000);
  assert.equal(w.fetches.length, sent);

  await w.press();
  await until(() => w.mic() === 'idle', 'the microphone closes');
  assert.deepEqual([w.of('micStop'), w.session, w.ctx.fsbWorkerAwake.holding(), w.voice.tab(), w.cards],
    [[{ v: 1, t: 'micStop', session: 'S1' }], null, false, null, []]);
  assert.deepEqual(w.logged('The microphone is closed'), [{ skipped: 0 }]);
  const asked = w.of('micPoll').length;
  await flush(30);
  assert.equal(w.of('micPoll').length, asked, 'and the worker stops asking for frames');

  // The log has numbers and names. It never has a word that was said.
  const sentences = w.logged('Voice sentence');
  assert.ok(sentences.length >= 1 && sentences[0].became === 'text' && sentences[0].mode === 'dictate' && sentences[0].ms > 0);
  assert.ok(!/kettle/i.test(JSON.stringify(w.logs)));
});

test('macOS asks the first time: the session waits for the answer, and a no has its own card', async () => {
  const yes = worker();
  yes.permission = 'undetermined';
  await yes.press();
  await until(() => yes.answer, 'the app asks macOS');
  await flush();
  assert.deepEqual([yes.mic(), yes.waits(10000), yes.cards], ['starting', 0, []], 'no deadline runs while the question stands');
  yes.answer(true);
  await until(() => yes.mic() === 'on', 'the microphone opens after a yes');
  assert.equal(yes.ctx.fsbWorkerAwake.holding(), true);

  const no = worker();
  no.permission = 'undetermined';
  await no.press();
  await until(() => no.answer, 'the app asks macOS');
  no.answer(false);
  await until(() => no.cards.length, 'the card says so');
  assert.deepEqual([no.cards, no.mic(), no.session, no.ctx.fsbWorkerAwake.holding()], [[{ tabId: TAB, why: 'mac_mic_off' }], 'idle', null, false]);
  assert.deepEqual(no.logged('The microphone did not open'), [{ reason: 'denied', permission: 'denied', host: 'helper' }]);
  // macOS asks only once: the next press gets the same card at once, and the card's button leads to its list.
  await no.press();
  await until(() => no.cards.length === 2, 'the second card');
  assert.equal(no.cards[1].why, 'mac_mic_off');
  assert.equal(await no.ctx.fsbNativeMic.settings(), true);
  assert.deepEqual([no.settingsOpened, no.of('micSettings')], [1, [{ v: 1, t: 'micSettings' }]]);
  assert.match(background, /micSettings: globalThis\.fsbNativeMic \? \(\) => globalThis\.fsbNativeMic\.settings\(\) : null,/, 'which the bar is given');
});

test('an app that does not answer, a microphone that ends by itself and a missing key each say so', async () => {
  const silent = worker();
  silent.answers = false;
  await silent.press();
  await until(() => silent.cards.length, 'the card says so');
  assert.deepEqual([silent.cards, silent.mic()], [[{ tabId: TAB, why: 'mac_app_silent' }], 'idle']);

  const lost = worker();
  await lost.press();
  await until(() => lost.mic() === 'on', 'the microphone opens');
  await lost.play(ROOM, 300);
  await until(() => lost.poll, 'the worker asks for frames');
  lost.session = null;                                   // headphones came and went until the app gave up
  lost.poll.resolve({ v: 1, t: 'micEnded', ok: false, reason: 'device_changed' });
  await until(() => lost.cards.length, 'the card says so');
  assert.deepEqual([lost.cards, lost.mic(), lost.ctx.fsbWorkerAwake.holding()], [[{ tabId: TAB, why: 'mic_lost' }], 'idle', false]);
  assert.deepEqual(lost.logged('The microphone closed by itself'), [{ reason: 'device_changed' }]);

  // No key and a free trial that is over: nothing is left to hear with, since Safari has no recognition of its own.
  const none = worker({ openrouterApiKey: '', fsbTrialState: { state: 'spent', usedUsd: 1, limitUsd: 1, days: 30 } });
  await none.press();
  assert.deepEqual([none.cards, none.native, none.mic()], [[{ tabId: TAB, why: 'no_engine' }], [], 'idle'], 'without a key or a trial the Mac\'s microphone is not even asked about');

  // A stored choice of an engine Safari has not reads as Automatic.
  const chosen = worker({ sttProvider: 'browser' });
  await chosen.press();
  await until(() => chosen.mic() === 'on', 'the microphone opens');
  assert.equal(chosen.of('micStart').length, 1);
});

test('without a key the free trial hears: its card first, then the Mac\'s frames go to FSB\'s server', async () => {
  const w = worker({ openrouterApiKey: '', fsbVoiceNotices: {} });
  await w.press();
  assert.deepEqual([w.cards, w.native, w.mic()], [[{ tabId: TAB, why: 'first', engine: 'fsb' }], [], 'idle'], 'the card says where the audio goes before the microphone opens');
  await w.voice.accept(TAB, 'fsb');
  await until(() => w.mic() === 'on', 'the microphone opens');
  const id = w.ctx.chrome.storage.local.data.fsbTrialId;
  assert.ok(w.ctx.FsbTrial.isTrialId(id), 'the install has a trial ID by now');
  await w.play(VOICE, 1200);
  await w.play(ROOM, 1200);
  await until(() => /kettle/.test(w.drafts[TAB]), 'the words reach the text box');
  assert.ok(w.fetches.length >= 1 && w.fetches.every((one) => one.url === w.ctx.FsbTrial.URLS.speech
    && one.key === 'Bearer ' + id && one.type === 'audio/wav' && one.bytes > 44), 'as a WAV file, with the trial ID where a key would be');
  await w.press();
  await until(() => w.mic() === 'idle', 'the microphone closes');
});

test('a microphone that never opens is given up, in the words of the Mac', async () => {
  const w = worker();
  w.permission = 'granted';
  // The app takes the start and says nothing more.
  const real = w.ctx.chrome.runtime.sendNativeMessage;
  w.ctx.chrome.runtime.sendNativeMessage = (app, message, done) => (message.t === 'micStart' ? w.native.push({ t: message.t }) : real(app, message, done));
  await w.press();
  await until(() => w.of('micStart').length === 1, 'the start is sent');
  assert.deepEqual([w.mic(), w.waits(10000)], ['starting', 1]);
  await w.ring(10000);
  assert.deepEqual([w.cards, w.mic()], [[{ tabId: TAB, why: 'mac_mic_failed' }], 'idle']);
});

test('voice mode: a sentence is sorted and handed to the bar', async () => {
  const listed = (ctx) => ({ openrouter: { key: ctx.FsbVoiceModels.keyMark('sk-or-1'), checkedAt: Date.now(), triedAt: Date.now(), refusedUntil: 0, speech: true, loop: true } });
  const w = worker({ voiceContinuous: true, fsbVoiceNotices: { continuous: true } });
  await w.ctx.chrome.storage.local.set({ fsbVoiceModels: listed(w.ctx) });
  w.text = 'Open the news.';
  w.usage = { seconds: 1.4, cost: 0.00002 };
  w.sortUsed = { input: 420, output: 1, cost: { total: 0.0001, totalFromProvider: true } };
  await w.press();
  await until(() => w.mic() === 'on', 'the microphone opens');
  assert.equal(w.voice.live(TAB), 'listening');
  await w.play(VOICE, 1200);
  await w.play(ROOM, 1200);
  await until(() => w.bar.some((one) => one[0] === 'say' || one[0] === 'heard'), 'the sentence reaches the bar');
  const said = w.bar.find((one) => one[0] === 'say');
  assert.ok(said ? said[1] === 'Open the news.' : w.bar.some((one) => one[0] === 'heard' && one[1].final === 'Open the news.'), JSON.stringify(w.bar));
  assert.ok(w.sorts.length >= 1 && w.sorts[0].model === 'nvidia/nemotron-3.5-lightning' && w.sorts[0].apiKey === 'sk-or-1');
  assert.equal(w.mic(), 'on', 'the microphone stays open for the next sentence');
  await w.press();
  await until(() => w.mic() === 'idle', 'the microphone closes');
  assert.equal(w.session, null);

  // Every request to the provider is in the usage list: each sorting by its tokens, the words by their price.
  await flush();
  const of = (model) => w.counted.filter((row) => row[0] === model);
  assert.deepEqual(of('nvidia/nemotron-3.5-lightning'), w.sorts.map(() => ['nvidia/nemotron-3.5-lightning', 420, 1, true, 'automation', 'openrouter', 0.0001]));
  const words = of('openai/whisper-large-v3-turbo');
  assert.ok(words.length >= 1 && words.every((row) => row[5] === 'openrouter'));
  assert.equal(words.reduce((sum, row) => sum + row[6], 0).toFixed(6), (w.fetches.length * 0.00002).toFixed(6));
});

test('Chrome\'s worker takes none of this path: its microphone stays in the offscreen document', async () => {
  const w = worker({}, 'chrome');
  assert.ok(!w.loaded.includes('offscreen/voice-host.js') && !w.ctx.FsbVoiceHost && !w.ctx.fsbNativeMic);
  assert.deepEqual([w.ctx.FsbPlatform.caps.micHost, w.ctx.FsbPlatform.caps.voiceInput], ['offscreen', true]);
  await w.press();
  assert.deepEqual([w.offscreen, w.connected, w.native, w.mic()], [1, ['fsb-voice'], [], 'starting'], 'the offscreen document is opened and called over a runtime port');
});
