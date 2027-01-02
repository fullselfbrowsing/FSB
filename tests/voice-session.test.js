'use strict';

/**
 * utils/voice-session.js: a press of the mic from the first-use card to the
 * words in the box, with a bar, an offscreen document and a browser that only
 * keep notes.
 *
 * Run: node tests/voice-session.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const V = require('../extension/utils/voice-session.js');
const M = require('../extension/utils/voice-models.js');
const S = require('../extension/utils/voice-transcribe.js');
const Trial = require('../extension/utils/fsb-trial.js');

const TAB = 7;
const NOW = 1800000000000;
const HOST = 'chrome-extension://x/offscreen/lattice-host.html';
const KEYED = { voiceInputEnabled: true, openrouterApiKey: 'sk-or-1', fsbVoiceNotices: { openrouter: true } };
// A free trial that is used up. Without a stored state the trial is new, and can be used.
const NO_TRIAL = { fsbTrialState: { state: 'spent', usedUsd: 1, limitUsd: 1 } };
const TRIAL_ID = '3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b';
const flush = async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

function area(data) {
  return {
    data,
    get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, structuredClone(data[k])])),
    set: async (patch) => { Object.assign(data, structuredClone(patch)); },
    remove: async (key) => { delete data[key]; }
  };
}

function rig(settings, over) {
  const w = {
    local: area({ ...KEYED, ...settings }), session: area({}), clock: NOW, timers: new Map(), opened: 0, ports: [], tabs: [], fetches: [],
    drafts: { [TAB]: '' }, cards: [], pushes: [],
    // Continuous mode: what the bar was asked, what works in the tab, the model's next answers, the tabs with sound.
    bar: [], said: [], working: null, last: '', reply: '', logs: [], starts: true, takes: true, asks: [], answers: [], loud: []
  };
  let timer = 0;
  const event = () => { const fns = []; return { fns, addListener: (fn) => fns.push(fn), emit: (...args) => fns.forEach((fn) => fn(...args)) }; };
  const makePort = (sender) => {
    const port = { sender, sent: [], onMessage: event(), onDisconnect: event(), postMessage: (m) => port.sent.push(structuredClone(m)), disconnect: () => { port.gone = true; } };
    w.ports.push(port);
    return port;
  };
  w.makePort = makePort;
  w.build = () => {
    w.voice = V.createVoice({
      chrome: {
        runtime: { id: 'x', getURL: (path) => 'chrome-extension://x/' + path, connect: () => makePort() },
        storage: { local: w.local, session: w.session },
        tabs: {
          create: async (options) => { w.tabs.push(options); return { id: 90 + w.tabs.length }; },
          get: async (id) => ({ id, windowId: 3 }),
          query: async (want) => (want.windowId === 3 && want.audible ? w.loud : [])
        }
      },
      bar: {
        push: (tabId) => w.pushes.push({ tabId, mic: w.voice.mic(tabId) }),
        draft: (tabId) => w.drafts[tabId],
        setDraft: (tabId, text) => { w.drafts[tabId] = text; },
        voiceCard: (tabId, card, options) => { w.cards.push({ tabId, ...card }); w.always = !!(options && options.always); },
        said: (tabId, text) => w.said.push(text),
        work: () => ({ running: !!w.working, task: w.working || '', last: w.last, end: w.reply, asked: w.reply.endsWith('?') }),
        start: async (tabId, text, spoken) => { w.bar.push(['start', text, spoken.open]); if (w.hold) await w.hold; if (w.starts) w.working = text; return w.starts; },
        heard: async (tabId, words) => { w.bar.push(['heard', words]); return w.takes; },
        drop: async () => { w.bar.push(['drop']); w.working = null; },
        say: async (tabId, text, options) => { w.bar.push(['say', text, options]); if (w.hold) await w.hold; if (w.starts) w.working = w.working || text; return w.starts; },
        stop: async () => { w.bar.push(['stop']); w.working = null; return true; }
      },
      ask: async (want) => { w.asks.push(want); const answer = await w.answers.shift(); return answer === undefined ? new Promise(() => {}) : { ok: answer !== null, text: answer || '' }; },
      models: M, speech: S, trial: Trial, openHost: async () => { w.opened += 1; },
      fetchImpl: async (url) => { w.fetches.push(url); throw new TypeError('offline'); },
      languages: () => ['de', 'en-US'],
      log: (message, data) => w.logs.push([message, structuredClone(data)]),
      warn: (message, error) => { throw error || new Error(message); },
      now: () => w.clock,
      setTimer: (fn, ms) => { timer += 1; w.timers.set(timer, { fn, ms }); return timer; },
      clearTimer: (id) => w.timers.delete(id),
      ...over
    });
  };
  w.build();
  w.port = () => w.ports[w.ports.length - 1];
  w.press = async (tabId = TAB) => { await w.voice.press(tabId); await flush(); };
  w.sent = (type) => w.ports.flatMap((p) => p.sent).filter((m) => !type || m.type === type);
  w.host = async (type, detail) => {
    const id = w.voice.current() ? w.voice.current().id : w.lastId;
    w.lastId = id;
    w.port().onMessage.emit({ type, id, ...detail });
    await flush();
  };
  w.on = async () => { await w.press(); await w.host('open'); };
  // One sentence of continuous mode: its words so far, then the whole of it and how the model sorts it.
  w.begin = async (n, text) => { await w.host('speech', { on: true, n }); if (text) await w.words(n, text); };
  w.words = (n, text) => w.host('words', { n, text, count: S.words(text).length });
  w.end = async (n, text, answer, detail) => { if (answer !== undefined) w.answers.push(answer); await w.host('speech', { on: false }); await w.host('final', { n, text, ...detail }); };
  w.mic = () => w.voice.mic(TAB) && w.voice.mic(TAB).state;
  w.ring = async (ms) => { for (const [id, one] of Array.from(w.timers)) if (one.ms === ms) { w.timers.delete(id); one.fn(); } await flush(); };
  return w;
}

test('no mic while voice input is off, or without the autopilot', async () => {
  const off = rig({ voiceInputEnabled: false });
  await off.press();
  assert.deepStrictEqual([off.mic(), off.sent().length, off.cards.length], [null, 0, 0]);
  const none = rig({}, { canAsk: false });
  await none.voice.ready();
  assert.strictEqual(none.mic(), null);
});

test('Enterprise mode closes the microphone at once, and lets it open again later', async () => {
  let held = false;
  const w = rig({}, { canAsk: () => !held });
  await w.on();
  assert.strictEqual(w.mic(), 'on');
  held = true;
  await w.voice.autopilotOff();
  assert.deepStrictEqual([w.sent('cancel').length, w.voice.current(), w.mic()], [1, null, null]);
  assert.strictEqual(w.pushes[w.pushes.length - 1].tabId, TAB, 'the bar hears of it');
  await w.press();
  await w.voice.checkModels({ force: true });
  assert.deepStrictEqual([w.sent('start').length, w.voice.current()], [1, null], 'a press does nothing');
  await w.voice.autopilotOff();
  assert.strictEqual(w.sent('cancel').length, 1, 'and with no microphone open there is nothing to close');
  held = false;
  await w.press();
  assert.deepStrictEqual([w.mic(), w.sent('start').length], ['starting', 2]);
});

test('a press, the words, and a second press', async () => {
  const w = rig();
  w.drafts[TAB] = 'Please';
  await w.press();
  assert.strictEqual(w.mic(), 'starting');
  const start = w.sent('start')[0];
  assert.deepStrictEqual([w.opened, start.mode, start.engine], [1, 'dictate', { engine: 'openrouter', model: M.SPEECH_MODEL, key: 'sk-or-1' }]);
  await w.host('open');
  assert.strictEqual(w.mic(), 'on');
  await w.host('speech', { on: true });
  assert.deepStrictEqual(w.voice.mic(TAB), { state: 'on', hearing: true });
  await w.host('words', { n: 1, text: 'find a kettle' });
  assert.strictEqual(w.drafts[TAB], 'Please find a kettle');
  await w.host('final', { n: 1, text: 'find a kettle under 50 euros.' });
  await w.host('words', { n: 2, text: 'Only stovetop' });
  assert.strictEqual(w.drafts[TAB], 'Please find a kettle under 50 euros. Only stovetop');
  await w.press();
  assert.deepStrictEqual([w.mic(), w.sent('finish').length], ['ending', 1]);
  await w.press();
  assert.strictEqual(w.sent('finish').length, 1);
  await w.host('final', { n: 2, text: 'Only stovetop kettles.' });
  await w.host('closed', { why: 'done' });
  assert.deepStrictEqual([w.mic(), w.drafts[TAB], w.cards], ['idle', 'Please find a kettle under 50 euros. Only stovetop kettles.', []]);
  assert.ok(!('fsbVoice' in w.session.data));
});

test('a later sentence can come before the end of an earlier one', async () => {
  const w = rig();
  await w.on();
  await w.host('words', { n: 1, text: 'go to' });
  await w.host('words', { n: 2, text: 'and then' });
  await w.host('final', { n: 1, text: 'Go to the shop.' });
  assert.strictEqual(w.drafts[TAB], 'Go to the shop. and then');
  await w.host('final', { n: 2, text: '' });
  assert.strictEqual(w.drafts[TAB], 'Go to the shop.', 'it was no speech after all');
});

test('what the user types while they dictate is theirs', async () => {
  const w = rig();
  await w.on();
  await w.host('words', { n: 1, text: 'find a cattle' });
  w.drafts[TAB] = 'find a kettle';
  w.voice.edited(TAB, 'find a kettle');
  await w.host('words', { n: 1, text: 'find a cattle under fifty' });
  assert.strictEqual(w.drafts[TAB], 'find a kettle under fifty');
  await w.host('final', { n: 1, text: 'Find a cattle under fifty euros.' });
  assert.strictEqual(w.drafts[TAB], 'find a kettle under fifty euros.');
});

test('an engine says where the audio goes before its first use, once', async () => {
  const w = rig({ fsbVoiceNotices: undefined });
  await w.press();
  assert.deepStrictEqual([w.cards, w.sent().length, w.opened], [[{ tabId: TAB, why: 'first', engine: 'openrouter' }], 0, 0], 'nothing listens yet');
  await w.voice.accept(TAB, 'openrouter');
  assert.deepStrictEqual([w.sent('start').length, w.local.data.fsbVoiceNotices], [1, { openrouter: true }]);
  // Without a key the free trial hears, and its trial ID goes where a key does.
  const trial = rig({ openrouterApiKey: '', fsbVoiceNotices: undefined });
  await trial.press();
  assert.deepStrictEqual([trial.cards, trial.sent().length, trial.local.data.fsbTrialId], [[{ tabId: TAB, why: 'first', engine: 'fsb' }], 0, undefined],
    'no trial ID is made before the user said yes');
  await trial.voice.accept(TAB, 'fsb');
  assert.deepStrictEqual(trial.local.data.fsbVoiceNotices, { fsb: true });
  const start = trial.sent('start')[0].engine;
  assert.deepStrictEqual([start.engine, start.model, Trial.isTrialId(start.key), start.key === trial.local.data.fsbTrialId, Object.keys(start).sort()],
    ['fsb', M.SPEECH_MODEL, true, true, ['engine', 'key', 'model']]);
  const kept = rig({ openrouterApiKey: '', fsbVoiceNotices: { fsb: true }, fsbTrialId: TRIAL_ID });
  await kept.press();
  assert.deepStrictEqual([kept.sent('start')[0].engine.key, kept.local.data.fsbTrialId], [TRIAL_ID, TRIAL_ID], 'an install keeps the trial ID it has');
  // An ID that cannot be made or kept: no microphone opens for a server that would not know whom to hear.
  const none = rig({ openrouterApiKey: '', fsbVoiceNotices: { fsb: true } }, { trial: { ...Trial, ensureId: async () => null } });
  await none.press();
  assert.deepStrictEqual([none.cards, none.sent('start'), none.opened, none.mic()], [[{ tabId: TAB, why: 'refused', service: 'fsb', reason: 'unavailable', next: 'none' }], [], 0, 'idle']);
});

test('the grant: a page asks for it, and the session goes on when it comes', async () => {
  const w = rig();
  await w.press();
  await w.host('failed', { why: 'denied', state: 'prompt' });
  assert.deepStrictEqual(w.tabs, [{ url: 'chrome-extension://x/ui/microphone-permission.html', active: true, openerTabId: TAB }]);
  assert.strictEqual(w.mic(), 'starting');
  w.build();   // the worker slept meanwhile
  await w.voice.onGranted({ id: 'x', tab: { id: 12 } });
  assert.strictEqual(w.sent('start').length, 1, 'only that page counts');
  await w.voice.onGranted({ id: 'x', tab: { id: 91 } });
  await w.voice.onTabRemoved(91);
  assert.strictEqual(w.sent('start').length, 2);
  assert.strictEqual(w.sent('start')[1].engine.key, 'sk-or-1', 'the key is read again, not kept');
  await w.host('open');
  assert.strictEqual(w.mic(), 'on');

  const closed = rig();
  await closed.press();
  await closed.host('failed', { why: 'denied', state: 'prompt' });
  await closed.voice.onTabRemoved(91);
  assert.deepStrictEqual([closed.cards, closed.mic()], [[{ tabId: TAB, why: 'not_enabled' }], 'idle']);
  const blocked = rig();
  await blocked.press();
  await blocked.host('failed', { why: 'denied', state: 'denied' });
  assert.deepStrictEqual([blocked.tabs.length, blocked.cards[0].why, blocked.mic()], [1, 'blocked', 'idle']);
});

test('a refused key is left alone, and the next press uses the next engine', async () => {
  const w = rig();
  await w.on();
  await w.host('refused', { service: 'openrouter', model: M.SPEECH_MODEL, reason: 'billing' });
  assert.deepStrictEqual([w.cards, w.mic()], [[{ tabId: TAB, why: 'refused', service: 'openrouter', reason: 'billing', next: 'fsb' }], 'idle']);
  await w.host('closed', { why: 'refused', reason: 'billing' });
  await w.press();
  assert.deepStrictEqual(w.cards.slice(1), [{ tabId: TAB, why: 'first', engine: 'fsb' }]);
  await w.voice.onSettings({ sttProvider: { newValue: 'whisper' } }, 'local');
  await w.press();
  assert.strictEqual(w.sent('start').slice(-1)[0].engine.engine, 'openrouter', 'choosing the engine again gives the key another try');
});

test('the free trial: words like a key\'s, and its server\'s no is kept with the trial', async () => {
  const noted = { openrouterApiKey: '', fsbVoiceNotices: { fsb: true }, fsbTrialId: TRIAL_ID };
  const refusal = (trial, resetsAt) => ['refused', { service: 'fsb', model: M.SPEECH_MODEL, reason: 'trial', ...(trial ? { trial, resetsAt } : {}) }];
  const w = rig(noted);
  await w.on();
  assert.deepStrictEqual(w.sent('start')[0].engine, { engine: 'fsb', model: M.SPEECH_MODEL, key: TRIAL_ID });
  await w.host('words', { n: 1, text: 'Find a' });
  await w.host('final', { n: 1, text: 'Find a kettle.' });
  assert.strictEqual(w.drafts[TAB], 'Find a kettle.', 'sentence by sentence, with the words while they are spoken');
  await w.host(...refusal('trial_spent', null));
  assert.deepStrictEqual([w.cards, w.mic()], [[{ tabId: TAB, why: 'refused', service: 'fsb', reason: 'trial_spent', next: 'browser' }], 'idle']);
  assert.deepStrictEqual([Trial.view(w.local.data.fsbTrialState, NOW).reason, w.local.data.fsbVoiceModels], ['trial_spent', undefined], 'kept with the trial, not with the keys');
  await w.host('closed', { why: 'refused', reason: 'trial' });
  await w.press();
  assert.deepStrictEqual(w.cards.slice(1), [{ tabId: TAB, why: 'first', engine: 'browser' }], 'then the browser listens');

  // A pause ends on a day the server names. NOW is in January 2027.
  const paused = rig(noted);
  await paused.on();
  await paused.host(...refusal('trial_paused', '2027-02-01T00:00:00.000Z'));
  const view = Trial.view(paused.local.data.fsbTrialState, NOW);
  assert.deepStrictEqual([paused.cards[0].reason, view.phase, view.until], ['trial_paused', 'paused', Date.UTC(2027, 1, 1)]);

  // Something in the way said no, or the host made a reason up: the trial is left alone for an hour.
  for (const message of [refusal(), refusal('made_up'), ['refused', { service: 'fsb', model: M.SPEECH_MODEL, reason: 'missing_model' }]]) {
    const odd = rig(noted);
    await odd.on();
    await odd.host(...message);
    assert.deepStrictEqual(odd.cards, [{ tabId: TAB, why: 'refused', service: 'fsb', reason: 'unavailable', next: 'browser' }], JSON.stringify(message));
    assert.deepStrictEqual([Trial.usable(odd.local.data.fsbTrialState, NOW), Trial.usable(odd.local.data.fsbTrialState, NOW + Trial.CONTRACT.COOLDOWN_MS.unavailable)], [false, true]);
  }

  // A trial that is known to be over is not asked at all.
  const over = rig({ ...noted, ...NO_TRIAL, fsbVoiceNotices: { fsb: true, browser: true } });
  await over.press();
  assert.strictEqual(over.sent('start')[0].engine.engine, 'browser');
  const chosen = rig({ ...noted, ...NO_TRIAL, sttProvider: 'fsb', fsbVoiceNotices: { fsb: true, browser: true } });
  await chosen.press();
  assert.strictEqual(chosen.sent('start')[0].engine.engine, 'browser', 'also when it was the choice');
});

test('every other end says what happened, or nothing when there is nothing to say', async () => {
  for (const [message, card] of [
    [['failed', { why: 'no_mic' }], 'no_mic'], [['failed', { why: 'busy' }], 'mic_busy'], [['failed', { why: 'denied' }], 'mic_refused'],
    [['closed', { why: 'recognition', reason: 'network' }], 'speech_network'], [['closed', { why: 'recognition', reason: 'bad-grammar' }], 'speech_failed'],
    [['closed', { why: 'mic_lost' }], 'mic_lost'], [['closed', { why: 'silence' }], null], [['closed', { why: 'gone' }], null]
  ]) {
    const w = rig();
    await w.press();
    await w.host(...message);
    assert.deepStrictEqual([w.cards.map((c) => c.why), w.mic()], [card ? [card] : [], 'idle'], JSON.stringify(message));
  }
  const three = rig();
  await three.on();
  await three.host('closed', { why: 'failing', reason: 'network' });
  assert.deepStrictEqual(three.cards, [{ tabId: TAB, why: 'failing', reason: 'network' }]);
  const one = rig();
  await one.on();
  await one.host('final', { n: 1, text: '', failed: 'timeout' });
  await one.host('closed', { why: 'done' });
  assert.deepStrictEqual(one.cards.map((c) => c.why), ['clip_failed']);
});

test('a microphone that never opens is given up', async () => {
  const w = rig();
  await w.press();
  await w.ring(10000);
  assert.deepStrictEqual([w.cards.map((c) => c.why), w.sent('cancel').length, w.mic()], [['mic_failed'], 1, 'idle']);
});

test('sending or closing ends it at once, and late words change nothing', async () => {
  const w = rig();
  await w.on();
  await w.host('words', { n: 1, text: 'find a kettle' });
  w.lastId = w.voice.current().id;
  w.voice.closed(TAB);
  w.drafts[TAB] = '';
  await flush();
  assert.strictEqual(w.sent('cancel').length, 1);
  await w.host('final', { n: 1, text: 'Find a kettle.' });
  assert.deepStrictEqual([w.drafts[TAB], w.mic()], ['', 'idle']);
  await w.press();
  await w.press();
  assert.deepStrictEqual([w.mic(), w.sent('cancel').length], ['idle', 2], 'a second press before it opened takes it back');
});

test('one session at a time; a closed tab and a switched-off setting end it', async () => {
  const w = rig();
  w.drafts[8] = '';
  await w.on();
  await w.press(8);
  assert.deepStrictEqual([w.mic(), w.voice.mic(8).state, w.sent('cancel').length, w.pushes.some((p) => p.tabId === TAB && p.mic.state === 'idle')], ['idle', 'starting', 1, true]);
  await w.voice.onTabRemoved(8);
  assert.strictEqual(w.voice.current(), null);
  await w.on();
  assert.strictEqual(await w.voice.onSettings({ voiceInputEnabled: { newValue: false } }, 'local'), true, 'the boxes have to be drawn again');
  assert.deepStrictEqual([w.voice.current(), w.mic()], [null, null]);
});

test('a worker that slept picks the session up, or ends it when nobody listens any more', async () => {
  const w = rig();
  await w.on();
  await w.host('words', { n: 1, text: 'find a' });
  const { id } = w.voice.current();
  assert.ok(!JSON.stringify(w.session.data).includes('sk-or-1'), 'the key is not kept with the session');
  w.build();
  const port = w.makePort({ id: 'x', url: HOST });
  w.voice.servePort(port);
  port.onMessage.emit({ type: 'words', id, n: 1, text: 'find a kettle' });
  await flush();
  assert.deepStrictEqual([w.drafts[TAB], w.timers.size, w.mic()], ['find a kettle', 0, 'on']);
  w.build();
  await w.voice.ready();
  assert.deepStrictEqual(w.port().sent, [{ type: 'still', id }]);
  await w.ring(1500);
  assert.strictEqual(w.mic(), 'idle');
});

test('only the offscreen document may bring words', async () => {
  const w = rig();
  for (const sender of [{ id: 'y', url: HOST }, { id: 'x', url: 'chrome-extension://x/ui/heads-up.html', tab: { id: 3 } }, { id: 'x', url: 'chrome-extension://x/ui/control_panel.html' }]) {
    const port = w.makePort(sender);
    w.voice.servePort(port);
    assert.strictEqual(port.gone, true);
  }
});

test('the models are checked when a key is saved, and once a day', async () => {
  const w = rig();
  await w.voice.ready();
  await w.voice.onSettings({ openrouterApiKey: { newValue: 'sk-or-2' } }, 'local');
  await w.voice.checkModels();
  assert.deepStrictEqual(w.fetches.sort(), [M.LISTS.speech, M.LISTS.loop].sort());
  await w.voice.checkModels();
  assert.strictEqual(w.fetches.length, 2, 'not again at once');
  await w.voice.checkModels({ force: true });
  assert.strictEqual(w.fetches.length, 4);
  assert.strictEqual(await w.voice.onSettings({ sttProvider: { newValue: 'fsb' } }, 'sync'), false);
});

// ---- continuous mode ----------------------------------------------------------------------------

const LISTED = { openrouter: { key: M.keyMark('sk-or-1'), checkedAt: NOW, triedAt: NOW, refusedUntil: 0, speech: true, loop: true } };
const TALK = { voiceContinuous: true, fsbVoiceModels: LISTED, fsbVoiceNotices: { continuous: true } };

test('a key saved encrypted is opened for each call that needs it, and stays encrypted where it is saved', async () => {
  const saved = { openrouterApiKey: 'fsb-key/1:openrouterApiKey', openaiApiKey: 'fsb-key/1:openaiApiKey' };
  const openKey = async (field, value) => (value === saved[field] ? 'sk-' + field : '');
  const asked = {};
  const fetchImpl = async (url, init) => { asked[new URL(url).host] = init.headers.Authorization; throw new TypeError('offline'); };
  const listed = { openrouter: { ...LISTED.openrouter, key: M.keyMark(saved.openrouterApiKey) } };   // read for the key as it is saved
  const w = rig({ ...TALK, ...saved, fsbVoiceModels: listed }, { openKey, fetchImpl });
  await w.on();
  assert.strictEqual(w.sent('start')[0].engine.key, 'sk-openrouterApiKey', 'the microphone');
  await w.begin(1, 'find a kettle');
  await w.end(1, 'Find a kettle.', 'NEW');
  assert.strictEqual(w.asks[0].apiKey, 'sk-openrouterApiKey', 'the model that sorts what was said');
  await w.voice.checkModels({ force: true });
  assert.strictEqual(asked['api.openai.com'], 'Bearer sk-openaiApiKey', 'and OpenAI\'s list of models');
  assert.deepStrictEqual([w.local.data.openrouterApiKey, w.local.data.openaiApiKey], Object.values(saved));
});

test('continuous mode starts with the locked model, after a card of its own', async () => {
  const w = rig({ ...TALK, sttProvider: 'browser', fsbVoiceNotices: {} });
  await w.press();
  assert.deepStrictEqual([w.cards, w.sent('start').length], [[{ tabId: TAB, why: 'first', engine: 'continuous' }], 0]);
  await w.voice.accept(TAB, 'continuous');
  await flush();
  const start = w.sent('start')[0];
  assert.deepStrictEqual([start.mode, start.engine], ['continuous', { engine: 'openrouter', model: M.SPEECH_MODEL, key: 'sk-or-1' }], 'whatever dictation uses');
  assert.deepStrictEqual(w.local.data.fsbVoiceNotices, { continuous: true, openrouter: true }, 'its card says what the other one does');
  assert.strictEqual(w.voice.live(TAB), null, 'the pill waits for the microphone');
  await w.host('open');
  assert.deepStrictEqual([w.voice.live(TAB), w.voice.live(8), w.voice.mic(TAB)], ['listening', null, { state: 'on', hearing: false, talk: true }]);
  await w.host('speech', { on: true, n: 1 });
  assert.strictEqual(w.voice.live(TAB), 'hearing');
  w.voice.closed(TAB);
  assert.strictEqual(w.mic(), 'on', 'it goes on while the box is closed');
});

test('without the setting a press dictates, and without the key or a model too once the free trial is over', async () => {
  const none = { openrouter: { ...LISTED.openrouter, loop: false } };
  const refused = { openrouter: { ...LISTED.openrouter, refusedUntil: NOW + 1000 } };
  const noted = { continuous: true, continuous_fsb: true, openrouter: true, browser: true, openai: true, fsb: true };
  for (const settings of [{ voiceContinuous: false }, { openrouterApiKey: '' }, { fsbVoiceModels: none }, { fsbVoiceModels: refused }]) {
    const w = rig({ ...TALK, ...NO_TRIAL, fsbVoiceNotices: noted, sttProvider: 'browser', ...settings });
    await w.press();
    assert.strictEqual(w.sent('start')[0].mode, 'dictate', JSON.stringify(settings));
  }
  // While the trial can be used, it runs the mode where the key cannot.
  for (const settings of [{ openrouterApiKey: '' }, { fsbVoiceModels: none }, { fsbVoiceModels: refused }]) {
    const w = rig({ ...TALK, fsbVoiceNotices: noted, sttProvider: 'browser', fsbTrialId: TRIAL_ID, ...settings });
    await w.press();
    const start = w.sent('start')[0];
    assert.deepStrictEqual([start.mode, start.engine], ['continuous', { engine: 'fsb', model: M.SPEECH_MODEL, key: TRIAL_ID }], JSON.stringify(settings));
  }
  const off = rig({ ...TALK, fsbVoiceNotices: noted, voiceContinuous: false, openrouterApiKey: '' });
  await off.press();
  assert.deepStrictEqual([off.sent('start')[0].mode, off.sent('start')[0].engine.engine], ['dictate', 'fsb'], 'the switch is the user\'s, trial or not');
});

test('on the free trial, continuous mode has a card of its own, and its tasks and its sorting go to FSB\'s server', async () => {
  const w = rig({ voiceContinuous: true, openrouterApiKey: '', fsbVoiceNotices: { continuous: true, fsb: true }, fsbTrialId: TRIAL_ID });
  assert.deepStrictEqual(await w.voice.runsOn(), { providerKey: 'fsb', model: Trial.CONTRACT.CHAT_MODEL }, 'before a session, what one would run on');
  await w.press();
  assert.deepStrictEqual([w.cards, w.sent('start').length], [[{ tabId: TAB, why: 'first', engine: 'continuous_fsb' }], 0],
    'the yes to a key of one\'s own, or to dictation on the trial, is no yes to this');
  await w.voice.accept(TAB, 'continuous_fsb');
  await flush();
  const start = w.sent('start')[0];
  assert.deepStrictEqual([start.mode, start.engine], ['continuous', { engine: 'fsb', model: M.SPEECH_MODEL, key: TRIAL_ID }]);
  assert.deepStrictEqual(w.local.data.fsbVoiceNotices, { continuous: true, fsb: true, continuous_fsb: true });
  await w.host('open');
  assert.deepStrictEqual([w.voice.live(TAB), await w.voice.runsOn()], ['listening', { providerKey: 'fsb', model: Trial.CONTRACT.CHAT_MODEL }]);
  await w.begin(1, 'find a kettle');
  await w.end(1, 'Find a kettle.', 'task');
  assert.deepStrictEqual(w.asks.map((want) => [want.providerKey, want.model, want.apiKey]), [['fsb', Trial.CONTRACT.CHAT_MODEL, TRIAL_ID]], 'the trial ID is the key of the sorting call');

  // The trial ends while it listens: a refused sentence says so, and a stored end closes it quietly.
  await w.host('refused', { service: 'fsb', model: M.SPEECH_MODEL, reason: 'trial', trial: 'trial_spent', resetsAt: null });
  assert.deepStrictEqual([w.cards.slice(-1), w.always, w.voice.current()],
    [[{ tabId: TAB, why: 'refused', service: 'fsb', reason: 'trial_spent', next: 'browser' }], true, null]);
  const quiet = rig({ voiceContinuous: true, openrouterApiKey: '', fsbVoiceNotices: { continuous_fsb: true }, fsbTrialId: TRIAL_ID });
  await quiet.on();
  const pushes = quiet.pushes.length;
  await quiet.voice.onSettings({ fsbTrialState: { newValue: NO_TRIAL.fsbTrialState } }, 'local');
  assert.deepStrictEqual([quiet.voice.current(), quiet.pushes.length, quiet.cards.length], [null, pushes + 1, 0], 'a task\'s own card says why');

  // A key of the user's comes first, and its session is its key's: the trial does not keep it open.
  const keyed = rig(TALK);
  assert.deepStrictEqual(await keyed.voice.runsOn(), { providerKey: 'openrouter', model: M.LOOP_MODEL });
  await keyed.on();
  await keyed.begin(1, 'find a kettle');
  await keyed.end(1, 'Find a kettle.', 'task');
  assert.deepStrictEqual(keyed.asks.map((want) => [want.providerKey, want.apiKey]), [['openrouter', 'sk-or-1']]);
  await keyed.voice.onSettings({ fsbTrialState: { newValue: NO_TRIAL.fsbTrialState } }, 'local');
  assert.ok(keyed.voice.current(), 'the end of a trial it does not use is nothing to it');
});

test('lists nobody has read are read first, for a moment', async () => {
  const answers = async (url) => ({ status: 200, text: async () => JSON.stringify({ data: { id: url } }) });
  const quick = rig({ ...TALK, fsbVoiceModels: undefined }, { fetchImpl: answers });
  await quick.press();
  assert.strictEqual(quick.sent('start')[0].mode, 'continuous');
  let answer = null;
  const never = new Promise((resolve) => { answer = resolve; });
  const slow = rig({ ...TALK, fsbVoiceModels: undefined, fsbVoiceNotices: { openrouter: true } }, { fetchImpl: () => never });
  slow.voice.press(TAB);
  await flush();
  assert.strictEqual(slow.sent('start').length, 0);
  await slow.ring(2500);
  assert.strictEqual(slow.sent('start')[0].mode, 'dictate', 'then the press is for dictation');
  answer({ status: 500, text: async () => '' });
  await flush();
});

test('three agreed words start the task, the next ones follow, and the whole sentence ends it', async () => {
  const w = rig(TALK);
  await w.on();
  await w.begin(1, 'go to');
  assert.deepStrictEqual([w.bar, w.said], [[], ['go to']], 'two words are too few');
  await w.words(1, 'go to the');
  await w.words(1, 'go to the shop and find');
  assert.deepStrictEqual(w.bar, [['start', 'go to the', true], ['heard', { more: 'shop and find' }]]);
  await w.end(1, 'Go to the shop and find a kettle.', 'task');
  assert.deepStrictEqual(w.bar.slice(2), [['heard', { final: 'Go to the shop and find a kettle.' }]]);
  assert.deepStrictEqual(w.said.slice(-2), ['Go to the shop and find a kettle.', ''], 'then the pill is the task\'s again');
  const ask = w.asks[0];
  assert.deepStrictEqual([ask.providerKey, ask.model, ask.apiKey, ask.reasoning, ask.maxTokens, ask.ms], ['openrouter', M.LOOP_MODEL, 'sk-or-1', 'off', 40, 2500]);
  assert.ok(ask.text.startsWith('No task yet.') && ask.text.endsWith('Heard: Go to the shop and find a kettle.'));
  assert.ok(!JSON.stringify(w.session.data).includes('kettle'), 'no word is kept');
});

test('the calls of voice input itself are counted: writing a sentence down, and sorting it', async () => {
  const counted = [];
  const w = rig(TALK, {
    count: (...args) => counted.push(args),
    ask: async (want) => { w.asks.push(want); return w.answers.shift(); }
  });
  await w.on();
  const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.0002, totalFromProvider: true };
  await w.end(1, 'Open YouTube.', { ok: true, text: 'task', input: 420, output: 3, cost }, { used: { service: 'openrouter', model: M.SPEECH_MODEL, input: 0, output: 0, usd: 0.00001 } });
  assert.deepStrictEqual(counted.map(([provider, model, used]) => [provider, model, used.input, used.output, used.cost.total]), [
    ['openrouter', M.SPEECH_MODEL, 0, 0, 0.00001],
    ['openrouter', M.LOOP_MODEL, 420, 3, 0.0002]
  ]);
  assert.deepStrictEqual(w.bar[0].slice(0, 2), ['say', 'Open YouTube.'], 'and the sentence does what it says');
  counted.length = 0;
  // An answer that comes too late to sort the sentence was still paid for; one that never came was not.
  let late = null;
  w.answers.push(new Promise((resolve) => { late = resolve; }));
  await w.host('final', { n: 2, text: 'Only stovetop.' });
  await w.ring(V.SORT_MS);
  assert.deepStrictEqual(counted, []);
  late({ ok: true, text: 'steer', input: 430, output: 2, cost });
  await flush();
  assert.deepStrictEqual(counted.map(([, , used]) => used.input), [430]);
  await w.end(3, 'And in black.', { ok: false, text: '', error: 'offline', input: 0, output: 0, cost: null });
  assert.strictEqual(counted.length, 1, 'a refused call used nothing');
});

test('a fault in the counting costs no words', async () => {
  const warned = [];
  const w = rig({}, { count: () => { throw new Error('no figures'); }, warn: (message) => warned.push(message) });
  await w.on();
  await w.host('final', { n: 1, text: 'find a kettle', used: { service: 'openrouter', model: M.SPEECH_MODEL, input: 0, output: 0, usd: 0.1 } });
  assert.deepStrictEqual([w.drafts[TAB], warned.length], ['find a kettle', 1]);
});

test('a short sentence starts its task when it is over', async () => {
  const w = rig(TALK);
  await w.on();
  await w.begin(1, 'open youtube');
  await w.end(1, 'Open YouTube.', 'task');
  assert.deepStrictEqual(w.bar, [['say', 'Open YouTube.', { later: false, note: '' }]]);
});

test('words that come while the task starts go to it together', async () => {
  const w = rig(TALK);
  await w.on();
  let begun = null;
  w.hold = new Promise((resolve) => { begun = resolve; });
  await w.begin(1, 'find me a');
  await w.words(1, 'find me a cheap');
  await w.words(1, 'find me a cheap flight');
  assert.deepStrictEqual(w.bar, [['start', 'find me a', true]]);
  begun();
  await flush();
  assert.deepStrictEqual(w.bar.slice(1), [['heard', { more: 'cheap flight' }]]);
});

test('no task starts early while a tab in the window plays sound, or while one works', async () => {
  const w = rig(TALK);
  await w.on();
  w.loud = [{ id: 9, mutedInfo: { muted: false } }];
  await w.begin(1, 'buy the new phone');
  await w.end(1, 'Buy the new phone today.', 'ignore');
  assert.deepStrictEqual(w.bar, [], 'a video is not the user');
  w.loud = [{ id: 9, mutedInfo: { muted: true } }];
  await w.begin(2, 'open the news');
  assert.deepStrictEqual(w.bar, [['start', 'open the news', true]], 'a muted one makes no sound');
  await w.end(2, 'Open the news.', 'task');
  w.bar.length = 0;
  await w.begin(3, 'only the sports part');
  assert.deepStrictEqual([w.bar, w.said.slice(-1)], [[], ['only the sports part']], 'the words show, and nothing else happens');
});

test('while a task works, each answer does what it says', async () => {
  const cases = [
    ['steer: Only stovetop kettles', [['say', 'x', { later: false, note: 'Only stovetop kettles' }]]],
    ['task', [['say', 'x', { later: false, note: '' }]]],
    ['next', [['say', 'x', { later: true, note: '' }]]],
    ['stop', [['stop']]],
    ['ignore', []],
    ['bye', []]
  ];
  for (const [answer, does] of cases) {
    const w = rig(TALK);
    w.working = 'Find a kettle';
    await w.on();
    await w.begin(1, 'x');
    await w.end(1, 'x', answer);
    assert.deepStrictEqual(w.bar, does, answer);
    assert.ok(w.asks[0].text.startsWith('The task at work: Find a kettle\n'), 'the model knows the task');
    assert.ok(w.asks[0].system.includes('- steer:') && !w.asks[0].system.includes('- task:'));
    assert.strictEqual(w.mic(), answer === 'bye' ? 'idle' : 'on', answer + ': only goodbye closes the microphone');
    if (answer === 'bye') assert.deepStrictEqual([w.sent('cancel').length, w.working], [1, 'Find a kettle'], 'and the task goes on');
  }
});

test('a task that began on words not meant for FSB ends without a trace', async () => {
  for (const answer of ['ignore', 'stop', 'bye']) {
    const w = rig(TALK);
    w.last = 'Find a kettle';
    await w.on();
    await w.begin(1, 'so I told her');
    await w.end(1, 'So I told her to call me.', answer);
    assert.deepStrictEqual(w.bar, [['start', 'so I told her', true], ['drop']], answer);
    assert.ok(w.asks[0].text.startsWith('The last task, now ended: Find a kettle\n') && w.asks[0].system.includes('- task:'));
    assert.strictEqual(w.mic(), answer === 'bye' ? 'idle' : 'on');
  }
  const w = rig(TALK);
  await w.on();
  await w.begin(1, 'open the news');
  await w.end(1, '');
  assert.deepStrictEqual([w.bar.slice(1), w.asks.length], [[['drop']], 0], 'a transcript that was no speech needs no question');
});

test('"okay" and "thank you" start nothing, steer nothing and are asked about nowhere', async () => {
  const w = rig(TALK);
  w.last = 'Find a kettle';
  w.reply = 'It costs 12 euros.';
  await w.on();
  let n = 0;
  for (const text of ['Okay.', 'Thank you very much.', 'Alright, thank you very well.', 'はい', 'Wow.']) {
    n += 1;
    await w.begin(n, text);
    await w.host('speech', { on: false });
    await w.host('final', { n, text });
  }
  w.working = 'Find a kettle';
  await w.begin(9);
  await w.host('final', { n: 9, text: 'Yes, okay.' });
  assert.deepStrictEqual([w.bar, w.asks.length, w.mic()], [[], 0, 'on']);
  w.working = null;
  await w.begin(10);
  await w.end(10, 'Thank you, now open YouTube.', 'task');
  assert.deepStrictEqual(w.bar, [['say', 'Thank you, now open YouTube.', { later: false, note: '' }]], 'a request after the thanks is a task');
  assert.ok(w.asks[0].system.includes('also in a whole sentence') && w.asks[0].system.includes('Thanks with a request after them are a task'), 'and the sorter is told so');
});

test('an answer that asks something can be answered with "yes"', async () => {
  const w = rig(TALK);
  w.last = 'Book a table';
  w.reply = 'There is one at 7 and one at 9. Do you want the one at 7?';
  await w.on();
  await w.begin(1);
  await w.end(1, 'Yes.', 'task');
  assert.deepStrictEqual(w.bar, [['say', 'Yes.', { later: false, note: '' }]]);
  assert.ok(w.asks[0].text.startsWith('The last task, now ended: Book a table\nHow the answer of FSB to it ended: There is one at 7') && w.asks[0].text.endsWith('\n\nHeard: Yes.'), w.asks[0].text);
  w.working = 'Yes.';
  await w.begin(2);
  await w.end(2, 'Yes.');
  assert.deepStrictEqual([w.asks.length, w.bar.length], [1, 1], 'a task at work asks nothing');
});

test("no task starts early on what may be one of Whisper's lines", async () => {
  const w = rig(TALK);
  await w.on();
  await w.begin(1, 'thank you very much');
  await w.begin(2, "I'm going to");
  assert.deepStrictEqual(w.bar, []);
  await w.words(2, "I'm going to need a");
  assert.deepStrictEqual(w.bar, [['start', "I'm going to need a", true]], 'the next word shows that it is none');
});

test('the log says what became of each sentence, and holds no word of it', async () => {
  const w = rig(TALK);
  await w.on();
  const sound = { ms: 900, loudMs: 400, pitchedMs: 300, peak: 30, room: -60, noSpeech: 0.01, logprob: -0.2, language: 'english', text: 'kettle' };
  await w.host('noise', { count: 3, ms: 2000, peak: 12, rough: 0.7, room: -60, heard: 'kettle' });
  await w.begin(1);
  await w.end(1, 'Find a kettle.', 'task: kettle', { sound });
  await w.begin(2);
  await w.end(2, 'Only the red kettle.', 'steer: red kettle', { sound });
  await w.begin(3);
  await w.end(3, 'Okay.', undefined, { sound });
  await w.begin(4);
  await w.end(4, '', undefined, { sound: { ...sound, dropped: 'stock' } });
  await w.begin(5);
  await w.end(5, 'Kettles.', null, { sound });
  await w.begin(6);
  w.voice.stopped(TAB);
  await w.end(6, 'The blue kettle.', undefined, { sound });
  await w.begin(7);
  await w.end(7, '', undefined, { sound, failed: 'timeout' });
  assert.deepStrictEqual(w.logs[0], ['Voice noise', { session: w.voice.current().id, mode: 'continuous', count: 3, ms: 2000, peak: 12, rough: 0.7, room: -60 }]);
  assert.deepStrictEqual(w.logs.slice(1).map(([what, data]) => [what, data.n, data.became, data.by]), [
    ['Voice sentence', 1, 'task', 'model'], ['Voice sentence', 2, 'steer', 'model'], ['Voice sentence', 3, 'ignore', 'rule'], ['Voice sentence', 4, 'ignore', 'rule'],
    ['Voice sentence', 5, 'steer', 'default'], ['Voice sentence', 6, 'cut', 'rule'], ['Voice sentence', 7, 'ignore', 'rule']
  ]);
  const { text, ...numbers } = sound;
  assert.deepStrictEqual(w.logs[1][1], { session: w.voice.current().id, mode: 'continuous', n: 1, ...numbers, became: 'task', by: 'model' });
  assert.deepStrictEqual([w.logs[4][1].dropped, w.logs[7][1].failed], ['stock', 'timeout']);
  assert.ok(!/kettle|okay|red/i.test(JSON.stringify(w.logs)), JSON.stringify(w.logs));
  const typed = rig();
  await typed.on();
  await typed.host('final', { n: 1, text: 'Find a kettle.', sound });
  await typed.host('final', { n: 2, text: '', sound });
  assert.deepStrictEqual(typed.logs.map(([, data]) => [data.mode, data.became]), [['dictate', 'text'], ['dictate', 'ignore']]);
  assert.ok(!/kettle/.test(JSON.stringify(typed.logs)));
});

test('the microphone is told which languages to expect', async () => {
  const w = rig(TALK);
  await w.press();
  assert.deepStrictEqual(w.sent('start')[0].languages, ['de', 'en-US']);
});

test('"stop" with nothing at work does nothing', async () => {
  const w = rig(TALK);
  await w.on();
  await w.begin(1, 'never mind');
  await w.end(1, 'Never mind.', 'stop');
  assert.deepStrictEqual([w.bar, w.mic()], [[], 'on']);
});

test('a press in another tab takes the microphone there, and leaves the task what was heard', async () => {
  const w = rig(TALK);
  await w.on();
  await w.begin(1, 'open the news');
  await w.words(1, 'open the news and read');
  await w.press(8);
  assert.deepStrictEqual([w.voice.current().tabId, w.bar.slice(-1)], [8, [['heard', { final: 'open the news and read' }]]]);
});

test('a late, failed or strange answer counts as a task or a steer', async () => {
  for (const answer of [null, 'I think the user wants a kettle.', '']) {
    const w = rig(TALK);
    await w.on();
    await w.begin(1);
    await w.end(1, 'Kettles.', answer);
    w.working = 'Kettles.';
    await w.begin(2);
    await w.end(2, 'Red ones.', answer);
    assert.deepStrictEqual(w.bar, [['say', 'Kettles.', { later: false, note: '' }], ['say', 'Red ones.', { later: false, note: '' }]], String(answer));
  }
  const late = rig(TALK);
  await late.on();
  await late.begin(1);
  await late.end(1, 'Kettles.');
  assert.deepStrictEqual(late.bar, []);
  await late.ring(2500);
  assert.deepStrictEqual(late.bar, [['say', 'Kettles.', { later: false, note: '' }]]);
});

test('a task that is gone, or never began, does not take its sentence with it', async () => {
  const gone = rig(TALK);
  await gone.on();
  await gone.begin(1, 'open the shop');
  gone.takes = false;
  await gone.end(1, 'Open the shop and buy it.', 'task');
  assert.deepStrictEqual(gone.bar.slice(1), [['heard', { final: 'Open the shop and buy it.' }], ['say', 'Open the shop and buy it.', { later: false, note: '' }]]);
  const never = rig(TALK);
  never.starts = false;
  await never.on();
  await never.begin(1, 'open the shop');
  await never.words(1, 'open the shop and buy');
  await never.end(1, 'Open the shop and buy it.', 'task');
  assert.deepStrictEqual(never.bar, [['start', 'open the shop', true], ['say', 'Open the shop and buy it.', { later: false, note: '' }]], 'one try a sentence');
});

test('sentences are sorted in order, and the next one waits with its early start', async () => {
  const w = rig(TALK);
  await w.on();
  await w.begin(1);
  await w.end(1, 'Kettles.');
  await w.begin(2, 'and then the toasters');
  assert.deepStrictEqual(w.bar, [], 'nobody knows yet whether the first is a task');
  await w.ring(2500);
  assert.deepStrictEqual([w.bar, w.said.slice(-1)], [[['say', 'Kettles.', { later: false, note: '' }]], ['and then the toasters']]);
  const noise = rig(TALK);
  let say = null;
  await noise.on();
  await noise.begin(1);
  await noise.end(1, 'So I told her.', new Promise((resolve) => { say = resolve; }));
  await noise.begin(2, 'open the news');
  assert.deepStrictEqual(noise.bar, []);
  say('ignore');
  await flush();
  assert.deepStrictEqual(noise.bar, [['start', 'open the news', true]], 'the first was nothing, so the second starts at once');
});

test('Stop in the bar takes what is being said with it', async () => {
  const w = rig(TALK);
  await w.on();
  await w.begin(1, 'open the shop');
  w.working = null;
  w.voice.stopped(TAB);
  await w.words(1, 'open the shop and buy');
  await w.end(1, 'Open the shop and buy it.', 'task');
  assert.deepStrictEqual([w.bar, w.asks.length, w.mic()], [[['start', 'open the shop', true]], 0, 'on'], 'it does not start again');
  await w.begin(2, 'open the news');
  assert.deepStrictEqual(w.bar.slice(1), [['start', 'open the news', true]], 'the next sentence is a new one');
  const sorted = rig(TALK);
  sorted.working = 'Find a kettle';
  await sorted.on();
  await sorted.begin(1);
  await sorted.end(1, 'Red ones.');
  sorted.voice.stopped(TAB);
  await sorted.ring(2500);
  assert.deepStrictEqual(sorted.bar, [], 'nor does one that was being sorted');
  assert.deepStrictEqual(sorted.logs.map(([, data]) => [data.became, data.by]), [['cut', 'rule']]);
});

test('the red square ends it after the last sentence, and five quiet minutes with nothing at work', async () => {
  const w = rig(TALK);
  await w.on();
  await w.begin(1, 'open the news');
  await w.press();
  assert.deepStrictEqual([w.mic(), w.voice.live(TAB), w.sent('finish').length], ['ending', null, 1]);
  await w.end(1, 'Open the news.');
  await w.host('closed', { why: 'done' });
  assert.strictEqual(w.mic(), 'ending', 'the sentence is still being sorted');
  await w.ring(2500);
  assert.deepStrictEqual([w.bar.slice(1), w.mic(), w.cards], [[['heard', { final: 'Open the news.' }]], 'idle', []]);

  const idle = rig(TALK);
  await idle.on();
  idle.working = 'Find a kettle';
  await idle.host('idle');
  assert.strictEqual(idle.mic(), 'on', 'a task that works may need a word');
  idle.working = null;
  await idle.host('idle');
  assert.deepStrictEqual([idle.mic(), idle.voice.live(TAB), idle.sent('cancel').length], ['idle', 'closed', 1]);
  const pushes = idle.pushes.length;
  await idle.ring(V.OVER_MS);
  assert.deepStrictEqual([idle.voice.live(TAB), idle.pushes.length], [null, pushes + 1], 'the pill says so for a moment');
});

test('an end nobody asked for says why, and leaves the task what was heard', async () => {
  const w = rig(TALK);
  await w.on();
  await w.begin(1, 'open the news');
  await w.words(1, 'open the news and read');
  await w.host('closed', { why: 'mic_lost' });
  assert.deepStrictEqual([w.cards, w.always], [[{ tabId: TAB, why: 'mic_lost' }], true], 'also with the box closed');
  assert.deepStrictEqual(w.bar.slice(-1), [['heard', { final: 'open the news and read' }]]);
  const refused = rig(TALK);
  await refused.on();
  await refused.host('refused', { service: 'openrouter', model: M.SPEECH_MODEL, reason: 'no_credit' });
  assert.deepStrictEqual([refused.cards[0].why, refused.cards[0].service, refused.mic()], ['refused', 'openrouter', 'idle']);
  await refused.press();
  assert.strictEqual(refused.voice.current() && refused.voice.current().mode, null, 'the next press dictates, with another engine and its own card');
  const failing = rig(TALK);
  await failing.on();
  await failing.begin(1, 'open the news');
  await failing.end(1, '', undefined, { failed: 'network' });
  await failing.ring(2500);
  assert.deepStrictEqual(failing.bar.slice(1), [['heard', { final: 'open the news' }]], 'a transcript that failed leaves the words so far');
  await failing.host('closed', { why: 'failing', reason: 'network' });
  assert.deepStrictEqual(failing.cards, [{ tabId: TAB, why: 'failing', reason: 'network' }]);
});

test('a task gets the words of its own sentence, also when the next one has begun', async () => {
  const began = async () => {
    const w = rig(TALK);
    await w.on();
    await w.begin(1, 'open the first kettle');
    await w.words(1, 'open the first kettle you find');
    await w.host('speech', { on: false });
    await w.begin(2, 'my phone is');   // the first sentence is still being written down
    return w;
  };
  const own = [['heard', { final: 'open the first kettle you find' }]];
  const lost = await began();
  await lost.host('closed', { why: 'mic_lost' });
  assert.deepStrictEqual(lost.bar.slice(-1), own);
  const pressed = await began();
  await pressed.press(8);
  assert.deepStrictEqual(pressed.bar.slice(-1), own, 'and when another tab takes the microphone');
  const ignored = await began();
  await ignored.host('final', { n: 2, text: '' });
  await ignored.host('closed', { why: 'mic_lost' });
  assert.deepStrictEqual(ignored.bar.slice(-1), own, 'and when the next one was over first');
});

test('it follows its task to another tab, and ends with its tab, its setting or its key', async () => {
  const w = rig(TALK);
  await w.on();
  w.voice.moved(8, 9);
  w.voice.moved(TAB, 8);
  assert.deepStrictEqual([w.voice.live(TAB), w.voice.live(8), w.session.data.fsbVoice.tabId], [null, 'listening', 8]);
  await w.voice.onTabRemoved(8);
  assert.strictEqual(w.voice.current(), null);
  for (const [key, value] of [['voiceContinuous', false], ['openrouterApiKey', ''], ['voiceInputEnabled', false]]) {
    const on = rig(TALK);
    await on.on();
    const pushes = on.pushes.length;
    await on.voice.onSettings({ [key]: { newValue: value } }, 'local');
    assert.deepStrictEqual([on.voice.current(), on.pushes.length], [null, pushes + 1], key);
  }
  const typed = rig(TALK);
  await typed.on();
  await typed.voice.onSettings({ sttProvider: { newValue: 'browser' } }, 'local');
  assert.strictEqual(typed.mic(), 'on', 'the engine of dictation is another matter');
});

// Safari: the host is in the worker, hears through FSB's Mac app, and has
// every engine but the browser's own (background.js gives these three).
function inSafari(settings) {
  const w = rig(settings, {
    connectHost: () => { w.linked += 1; return w.makePort(); },
    without: M.NATIVE_WITHOUT,
    micCards: { denied: 'mac_mic_off', unsupported: 'mac_app_silent', failed: 'mac_mic_failed' }
  });
  w.linked = 0;
  return w;
}

test('a host in the worker is reached over its own pair of ports', async () => {
  const w = inSafari();
  assert.strictEqual(w.voice.tab(), null);
  await w.press();
  assert.deepStrictEqual([w.linked, w.ports.length, w.sent('start')[0].engine, w.voice.tab()],
    [1, 1, { engine: 'openrouter', model: M.SPEECH_MODEL, key: 'sk-or-1' }, TAB]);
  await w.host('open');
  await w.host('words', { n: 1, text: 'find a kettle' });
  assert.deepStrictEqual([w.mic(), w.drafts[TAB], w.linked], ['on', 'find a kettle', 1]);
  await w.press();
  await w.host('closed', { why: 'done' });
  assert.deepStrictEqual([w.mic(), w.voice.tab(), w.cards], ['idle', null, []]);
});

test('while the owner of the microphone asks the user, the session waits; without the question it does not', async () => {
  const asked = inSafari();
  await asked.press();
  assert.ok(Array.from(asked.timers.values()).some((one) => one.ms === 10000));
  await asked.host('asking');
  assert.deepStrictEqual([asked.mic(), Array.from(asked.timers.values()).filter((one) => one.ms === 10000).length, asked.cards], ['starting', 0, []],
    'the user may take as long as they like over the question of macOS');
  await asked.host('failed', { why: 'denied' });
  assert.deepStrictEqual([asked.cards.map((c) => c.why), asked.mic(), asked.tabs], [['mac_mic_off'], 'idle', []], 'and their no is said in the words of the Mac, with no page of Chrome');
  // A second press while macOS still asks takes the press back.
  const again = inSafari();
  await again.press();
  await again.host('asking');
  await again.press();
  assert.deepStrictEqual([again.mic(), again.sent('cancel').length, again.cards], ['idle', 1, []]);
  const never = inSafari();
  await never.press();
  await never.ring(10000);
  assert.deepStrictEqual([never.cards.map((c) => c.why), never.sent('cancel').length, never.mic()], [['mac_mic_failed'], 1, 'idle']);
});

test('a microphone that is not the browser\'s has its own words where the browser\'s name Chrome', async () => {
  for (const [why, card] of [['denied', 'mac_mic_off'], ['unsupported', 'mac_app_silent'], ['failed', 'mac_mic_failed'], ['something_new', 'mac_mic_failed'],
    ['no_mic', 'no_mic'], ['busy', 'mic_busy']]) {
    const w = inSafari();
    await w.press();
    await w.host('failed', { why });
    assert.deepStrictEqual([w.cards.map((c) => c.why), w.mic()], [[card], 'idle'], why);
  }
  // Chrome's are as they were.
  for (const [why, card] of [['unsupported', 'unsupported'], ['failed', 'mic_failed'], ['something_new', 'mic_failed']]) {
    const w = rig();
    await w.press();
    await w.host('failed', { why });
    assert.deepStrictEqual(w.cards.map((c) => c.why), [card], why);
  }
});

test('without a page that recognises speech, a key that works and the free trial are the engines', async () => {
  const none = inSafari({ openrouterApiKey: '', ...NO_TRIAL });
  await none.press();
  assert.deepStrictEqual([none.cards, none.sent().length, none.mic(), none.voice.tab()], [[{ tabId: TAB, why: 'no_engine' }], 0, 'idle', null]);
  // The native microphone's frames feed the trial as they feed a key.
  const trial = inSafari({ openrouterApiKey: '', fsbVoiceNotices: { fsb: true }, fsbTrialId: TRIAL_ID });
  await trial.press();
  assert.deepStrictEqual(trial.sent('start')[0].engine, { engine: 'fsb', model: M.SPEECH_MODEL, key: TRIAL_ID });
  const chosen = inSafari({ sttProvider: 'fsb', fsbVoiceNotices: { fsb: true }, fsbTrialId: TRIAL_ID });
  await chosen.press();
  assert.strictEqual(chosen.sent('start')[0].engine.engine, 'fsb', 'and it can be chosen there');
  // A stored choice of an engine this build has not reads as Automatic.
  for (const sttProvider of ['browser', 'auto', 'whisper']) {
    const w = inSafari({ sttProvider });
    await w.press();
    assert.strictEqual(w.sent('start')[0].engine.engine, 'openrouter', sttProvider);
  }
  const openai = inSafari({ openrouterApiKey: '', openaiApiKey: 'sk-oa-1', fsbVoiceNotices: { openai: true } });
  await openai.press();
  assert.strictEqual(openai.sent('start')[0].engine.engine, 'openai');
  // A refused key with the trial after it, and with nothing after it: the card says so, and the next press has no engine.
  const next = inSafari();
  await next.on();
  await next.host('refused', { service: 'openrouter', model: M.SPEECH_MODEL, reason: 'auth' });
  assert.deepStrictEqual(next.cards, [{ tabId: TAB, why: 'refused', service: 'openrouter', reason: 'auth', next: 'fsb' }]);
  const w = inSafari(NO_TRIAL);
  await w.on();
  await w.host('refused', { service: 'openrouter', model: M.SPEECH_MODEL, reason: 'auth' });
  assert.deepStrictEqual(w.cards, [{ tabId: TAB, why: 'refused', service: 'openrouter', reason: 'auth', next: 'none' }]);
  await w.host('closed', { why: 'refused', reason: 'auth' });
  await w.press();
  assert.deepStrictEqual(w.cards.slice(1), [{ tabId: TAB, why: 'no_engine' }]);
  // The trial's own end with nothing after it.
  const last = inSafari({ openrouterApiKey: '', fsbVoiceNotices: { fsb: true }, fsbTrialId: TRIAL_ID });
  await last.on();
  await last.host('refused', { service: 'fsb', model: M.SPEECH_MODEL, reason: 'trial', trial: 'trial_spent', resetsAt: null });
  assert.deepStrictEqual(last.cards, [{ tabId: TAB, why: 'refused', service: 'fsb', reason: 'trial_spent', next: 'none' }]);
});

test('a browser that does not filter tabs by sound still tells which one plays', async () => {
  const w = inSafari(TALK);
  await w.on();
  w.loud = [{ id: 8, audible: false }, { id: 9, audible: true, mutedInfo: { muted: false } }];
  await w.begin(1, 'buy the new phone');
  await w.end(1, 'Buy the new phone today.', 'ignore');
  assert.deepStrictEqual(w.bar, [], 'a video is not the user');
  w.loud = [{ id: 8, audible: false }, { id: 9, audible: true, mutedInfo: { muted: true } }];
  await w.begin(2, 'open the news');
  assert.deepStrictEqual(w.bar, [['start', 'open the news', true]], 'silent tabs and muted ones make no sound');
});

// Listening to one voice (setting voiceListenTo, decision 0088). The offscreen
// document tells the voices apart (tests/voice-host.test.js and voice-lock.test.js).
const Prints = require('../extension/utils/voice-print-store.js');
const Sounds = require('./helpers/voice-lock-rig.js');
const VOICE = Array.from({ length: 192 }, (_, i) => Math.fround(Math.cos(i) / 10));
// The saved voice as a stand-in for its store, which tests/voice-print-store.test.js tests.
function printStore({ tells = true, voice = VOICE, keeps = true } = {}) {
  const prints = { KEYS: Prints.KEYS, listenTo: Prints.listenTo, voice, saved: [], opened: 0 };
  return Object.assign(prints, {
    tells: async () => tells,
    state: async () => (prints.voice ? 'ready' : 'none'),
    open: async () => { prints.opened += 1; return prints.voice && Float32Array.from(prints.voice); },
    save: async (print) => { prints.saved.push(print); return keeps; }
  });
}
const lockRig = (to, settings, store, over) => {
  const prints = printStore(store);
  const w = rig({ ...TALK, fsbVoiceNotices: { openrouter: true, continuous: true, browser: true, fsb: true }, ...(to ? { voiceListenTo: to } : {}), ...settings }, { prints, ...over });
  w.prints = prints;
  w.choose = async (next) => {
    const before = w.local.data.voiceListenTo;
    w.local.data.voiceListenTo = next;
    await w.voice.onSettings({ voiceListenTo: { oldValue: before, newValue: next } }, 'local');
    await flush();
  };
  return w;
};

test('the microphone is told whom to listen to, and the saved voice is kept nowhere else', async () => {
  const locks = {};
  for (const to of ['', 'starter', 'me']) {
    const w = lockRig(to);
    await w.on();
    const [start] = w.sent('start');
    assert.strictEqual(start.mode, 'continuous');
    locks[to] = start.lock;
    assert.strictEqual(w.prints.opened, to === 'me' ? 1 : 0);
    const kept = JSON.stringify([w.session.data, w.logs, w.pushes, w.cards]);
    assert.ok(!kept.includes(String(VOICE[0])) && !kept.includes('print'), to);
  }
  assert.deepStrictEqual(locks, { '': undefined, starter: { to: 'starter', print: null }, me: { to: 'me', print: VOICE } });
});

test('dictation listens to one voice too', async () => {
  const w = lockRig('me', { voiceContinuous: false });
  await w.on();
  assert.deepStrictEqual([w.sent('start')[0].mode, w.sent('start')[0].lock.to], ['dictate', 'me']);
  await w.host('speech', { on: true, n: 1, unknown: true });
  assert.deepStrictEqual(w.voice.mic(TAB), { state: 'on', hearing: false });
  await w.host('final', { n: 1, text: '', sound: { ms: 900, dropped: 'other_voice', lock: 'other' } });
  await w.host('speech', { on: true, n: 2 });
  await w.host('final', { n: 2, text: 'Buy milk', sound: { lock: 'heard' } });
  assert.strictEqual(w.drafts[TAB], 'Buy milk');
  assert.deepStrictEqual([w.sent('working'), w.sent('sorted')], [[], []], 'nothing works for it, and nothing is sorted');
  assert.deepStrictEqual(w.logs.map(([, one]) => [one.n, one.lock, one.dropped, one.became]), [[1, 'other', 'other_voice', 'ignore'], [2, 'heard', undefined, 'text']]);
});

test('without the model whoever starts is everybody, and "only me" is nobody', async () => {
  const w = lockRig('starter', {}, { tells: false });
  await w.on();
  assert.deepStrictEqual([w.mic(), w.sent('start')[0].lock, w.voice.opens(TAB)], ['on', undefined, false]);
  const me = lockRig('me', {}, { tells: false });
  await me.press();
  assert.deepStrictEqual([me.mic(), me.opened, me.cards], ['idle', 0, [{ tabId: TAB, why: 'no_voice' }]]);
});

test('"only me" needs a saved voice that can be read', async () => {
  const w = lockRig('me', {}, { voice: null });
  await w.press();
  assert.deepStrictEqual([w.mic(), w.sent(), w.cards], ['idle', [], [{ tabId: TAB, why: 'no_voice' }]]);
  w.prints.voice = VOICE;
  await w.press();
  assert.strictEqual(w.sent('start').length, 1, 'and goes on as soon as there is one');
});

test('"only me" leaves out the browser\'s recognition, which gives FSB no sound to compare', async () => {
  const none = lockRig('me', { openrouterApiKey: '', ...NO_TRIAL });
  await none.press();
  assert.deepStrictEqual([none.sent(), none.cards], [[], [{ tabId: TAB, why: 'no_engine_me', picked: false }]]);
  const chosen = lockRig('me', { voiceContinuous: false, sttProvider: 'browser' });
  await chosen.press();
  assert.deepStrictEqual([chosen.sent(), chosen.cards], [[], [{ tabId: TAB, why: 'no_engine_me', picked: true }]], 'nor a key in place of what the user picked');
  const talks = lockRig('me', { sttProvider: 'browser' });
  await talks.press();
  assert.strictEqual(talks.sent('start')[0].engine.engine, 'openrouter', 'continuous mode has its own engine');
  const starter = lockRig('starter', { voiceContinuous: false, sttProvider: 'browser' });
  await starter.on();
  assert.strictEqual(starter.sent('start')[0].engine.engine, 'browser');
  assert.strictEqual(starter.voice.opens(TAB), false, 'everybody is heard there already');
  await starter.choose('me');
  assert.deepStrictEqual([starter.voice.current(), starter.sent('cancel').length], [null, 1], 'and it ends when only the user may be heard');
});

test('what is switched off while the saved voice is read opens no microphone', async () => {
  for (const off of ['voice', 'enterprise']) {
    let held = false;
    const w = lockRig('me', {}, {}, { canAsk: () => !held });
    const { state } = w.prints;
    w.prints.state = async () => {
      if (off === 'enterprise') held = true;
      else {
        w.local.data.voiceInputEnabled = false;
        await w.voice.onSettings({ voiceInputEnabled: { oldValue: true, newValue: false } }, 'local');
      }
      return state();
    };
    await w.press();
    assert.deepStrictEqual([w.sent('start'), w.voice.current(), w.cards], [[], null, []], off);
  }
});

test('nothing shows of a voice that is not known to be the one', async () => {
  const w = lockRig('starter');
  await w.on();
  const pushes = w.pushes.length;
  await w.host('speech', { on: true, n: 1, unknown: true });
  assert.deepStrictEqual([w.voice.live(TAB), w.voice.mic(TAB).hearing], ['listening', false]);
  assert.strictEqual(w.pushes.length, pushes, 'and the bar does not even hear of it');
  assert.strictEqual(w.voice.current().n, 1, 'a Stop takes this sentence with it all the same');
  await w.host('speech', { on: true, n: 1 });
  assert.deepStrictEqual([w.voice.live(TAB), w.voice.mic(TAB).hearing], ['hearing', true]);
  await w.host('speech', { on: true, n: 1, unknown: true });
  assert.strictEqual(w.voice.live(TAB), 'listening');
  await w.host('speech', { on: false });
  await w.host('final', { n: 1, text: '', sound: { lock: 'other', dropped: 'other_voice' } });
  assert.deepStrictEqual([w.said.filter(Boolean), w.bar, w.asks], [[], [], []]);
});

test('the microphone hears whether a task works, and what each sentence came to', async () => {
  const w = lockRig('starter');
  await w.on();
  await w.host('speech', { on: true, n: 1 });
  await w.end(1, 'Open the news', 'task');
  await w.host('speech', { on: true, n: 2 });
  await w.end(2, 'What a day it was', 'ignore');
  await w.host('speech', { on: true, n: 3 });
  await w.host('final', { n: 3, text: '' });
  const id = w.voice.current().id;
  // Sentence 1 begins, becomes a task, and then 2 and 3 begin.
  assert.deepStrictEqual(w.sent('working'), [false, true, true, true].map((on) => ({ type: 'working', id, on })));
  assert.deepStrictEqual(w.sent('sorted'), [{ type: 'sorted', id, n: 1, ignored: false }, { type: 'sorted', id, n: 2, ignored: true }, { type: 'sorted', id, n: 3, ignored: true }]);
  const open = lockRig('');
  await open.on();
  await open.host('speech', { on: true, n: 1 });
  await open.end(1, 'Open the news', 'task');
  assert.deepStrictEqual([open.sent('working'), open.sent('sorted')], [[], []], 'and nothing where everybody is heard');
});

test('a command counts as a task at work before it is no longer being sorted, so a "stop" that began meanwhile is heard', async () => {
  for (const [answer, became] of [['task', true], [null, true], ['ignore', false], ['stop', false], ['bye', false]]) {
    const w = lockRig('starter');
    await w.on();
    await w.host('speech', { on: true, n: 1 });
    const before = w.sent().length;
    await w.end(1, 'Open the news', answer);
    const told = w.sent().slice(before).filter(({ type }) => type !== 'cancel').map(({ type, on }) => [type, on]);
    assert.deepStrictEqual(told, became ? [['working', true], ['sorted', undefined]] : [['sorted', undefined]], String(answer));
  }
});

test('nor does it stop counting while the bar takes it', async () => {
  const w = lockRig('starter');
  await w.on();
  let taken;
  w.hold = new Promise((resolve) => { taken = resolve; });
  w.starts = false;                  // no task comes of it in the end
  const told = () => w.sent('working').map(({ on }) => on);
  await w.host('speech', { on: true, n: 1 });
  await w.end(1, 'Open the news', 'task');
  assert.deepStrictEqual([w.bar.length, w.working, told()], [1, null, [false, true]]);
  await w.host('speech', { on: true, n: 2 });
  assert.deepStrictEqual(told(), [false, true, true], 'the bar shows no task yet');
  taken();
  await flush();
  await w.host('speech', { on: false });
  await w.host('speech', { on: true, n: 3 });
  assert.deepStrictEqual(told(), [false, true, true, false], 'and then nothing works');
});

// The microphone page itself (offscreen/voice-host.js) at the other end of the port, which hears voices made of numbers.
async function joined(to) {
  const sorts = [];
  const w = lockRig(to, {}, {}, { ask: ({ text }) => new Promise((resolve) => { sorts.push({ text, as: async (what) => { resolve({ ok: true, text: what }); await pump(); } }); }) });
  const h = Sounds.createRig();
  h.sorts = () => {};                // the session does
  h.says = (clip) => (Sounds.msOf(clip, 1) > 0 ? 'Stop.' : 'Open news');
  let [heard, said] = [0, 0];
  async function pump() {
    await flush();
    while (heard < w.sent().length || said < h.sent.length) {
      for (const message of w.sent().slice(heard)) {
        heard += 1;
        if (message.type === 'start') Object.assign(h, { id: message.id, mode: message.mode, to: message.lock.to });
        h.host.handle(message.lock && message.lock.print ? { ...message, lock: { to, print: Sounds.SAVED } } : message);
      }
      await flush();
      for (const { type, id, ...detail } of h.sent.slice(said)) { said += 1; await w.host(type, detail); }
    }
  }
  const play = async (sound, ms) => { for (let at = 0; at < ms; at += Sounds.FRAME_MS) { await h.play(sound, Sounds.FRAME_MS); await pump(); } };
  const talk = async (person, ms) => { for (let at = 0; at < ms; at += 500) { await play(person, 400); await play(Sounds.ROOM, 100); } };
  await w.press();
  await pump();
  return { w, h, sorts, play, talk };
}

test('anybody\'s "stop" ends the task that the command before it became while it was spoken', async () => {
  const { VOICE: USER, STRANGER, ROOM } = Sounds;
  for (const to of ['starter', 'me']) {
    for (const what of ['task', 'ignore']) {
      const { w, h, sorts, play, talk } = await joined(to);
      await talk(USER, 3000);        // whoever starts is known from here on
      await play(ROOM, 900);
      await sorts.shift().as('task');
      w.working = null;              // and that task is over
      w.bar.length = 0;
      await talk(USER, 1000);
      await play(ROOM, 900);
      const sent = h.done.length;
      await play(STRANGER, 400);
      assert.deepStrictEqual([h.finals().length, sorts.length, h.speech.on], [2, 1, true], 'the command is being sorted, and somebody speaks');
      await sorts.shift().as(what);
      await play(ROOM, 900);
      const { sound, stopOnly } = h.finals()[2];
      if (what === 'ignore') {
        assert.deepStrictEqual([sound.lock, h.done.length, sorts.length, w.bar], ['other', sent, 0, []], `${to}: with nothing to stop it is not sent`);
        continue;
      }
      assert.deepStrictEqual([sound.lock, stopOnly, h.done.length], ['short', true, sent + 1], to);
      await sorts.shift().as('stop');
      assert.deepStrictEqual([w.bar.map(([done]) => done), w.working], [['say', 'stop'], null], to);
    }
  }
});

test('what may be anybody\'s can stop the task, and do nothing else', async () => {
  const w = lockRig('starter');
  await w.on();
  await w.host('speech', { on: true, n: 1 });
  await w.end(1, 'stop', undefined, { stopOnly: true });
  assert.deepStrictEqual([w.asks, w.bar], [[], []], 'with nothing at work it is not even asked about');
  w.working = 'Find a flight';
  const before = w.said.length;
  for (const answer of ['steer: cheaper', 'next', 'bye', 'ignore', null]) {
    const n = w.voice.current().n + 1;
    await w.host('speech', { on: true, n });
    await w.end(n, 'buy it', answer, { stopOnly: true });
    assert.deepStrictEqual([answer, w.bar, w.mic(), w.logs.at(-1)[1].became], [answer, [], 'on', 'ignore']);
  }
  const n = w.voice.current().n + 1;
  await w.host('speech', { on: true, n });
  await w.end(n, 'stop', 'stop', { stopOnly: true });
  assert.deepStrictEqual([w.bar, w.working], [[['stop']], null]);
  assert.deepStrictEqual(w.said.slice(before).filter(Boolean), [], 'and none of its words show');
});

test('a stranger does not take the user\'s words off the pill', async () => {
  const w = lockRig('starter');
  await w.on();
  w.working = 'Find a flight';
  await w.host('speech', { on: true, n: 1 });
  await w.end(1, 'only in the morning');
  assert.strictEqual(w.said.at(-1), 'only in the morning');
  await w.host('final', { n: 2, text: '', sound: { lock: 'other' } });
  await w.host('final', { n: 3, text: 'stop', stopOnly: true });
  assert.strictEqual(w.said.at(-1), 'only in the morning', 'it waits to be sorted, and shows meanwhile');
  await w.ring(V.SORT_MS);
  assert.strictEqual(w.said.at(-1), '');
  assert.deepStrictEqual(w.bar[0].slice(0, 2), ['say', 'only in the morning']);
});

test('when voices cannot be told apart the pill says so for a moment, and the log how often', async () => {
  const w = lockRig('starter');
  await w.on();
  assert.deepStrictEqual([w.voice.unlocked(TAB), w.voice.opens(TAB)], [false, true]);
  let pushes = w.pushes.length;
  await w.host('unlocked', { off: false });
  assert.deepStrictEqual([w.voice.unlocked(TAB), w.voice.unlocked(8), w.voice.opens(TAB), w.pushes.length], [true, false, true, pushes + 1]);
  await w.ring(V.UNLOCKED_MS);
  assert.deepStrictEqual([w.voice.unlocked(TAB), w.pushes.length], [false, pushes + 2]);
  await w.host('unlocked', { off: true });
  assert.deepStrictEqual([w.voice.unlocked(TAB), w.voice.opens(TAB)], [true, false], 'after the third time everybody is heard anyway');
  assert.deepStrictEqual(w.logs.map(([message, data]) => [message, data.off]), [['Voice lock failed', false], ['Voice lock failed', true]]);
});

test('"Listen to everyone" is for this talk alone', async () => {
  const w = lockRig('starter');
  await w.voice.everyone(TAB);
  await w.press();
  assert.strictEqual(w.voice.opens(TAB), false, 'not before the microphone is on');
  await w.host('open');
  await w.voice.everyone(8);
  assert.deepStrictEqual([w.voice.opens(TAB), w.voice.opens(8), w.sent('everyone')], [true, false, []]);
  await w.voice.everyone(TAB);
  await w.voice.everyone(TAB);
  assert.deepStrictEqual([w.voice.opens(TAB), w.sent('everyone').length, w.local.data.voiceListenTo], [false, 1, 'starter']);
  w.build();                         // the worker slept
  await w.voice.ready();
  assert.strictEqual(w.voice.opens(TAB), false);
  await w.press();
  await w.host('closed', { why: 'done' });
  await w.on();
  assert.strictEqual(w.voice.opens(TAB), true);
  const me = lockRig('me');
  await me.on();
  assert.strictEqual(me.voice.opens(TAB), false, 'and "only me" has no such button');
});

test('a change of the setting counts in the talk that is on', async () => {
  const w = lockRig('');
  await w.on();
  const { id } = w.voice.current();
  await w.choose('starter');
  await w.choose('me');
  await w.choose(undefined);
  assert.deepStrictEqual(w.sent('lock'), [{ type: 'lock', id, to: 'starter', print: null }, { type: 'lock', id, to: 'me', print: VOICE }, { type: 'lock', id, to: 'everyone', print: null }]);
  assert.strictEqual(w.mic(), 'on');
  const none = lockRig('');
  await none.voice.ready();
  await none.choose('starter');
  assert.deepStrictEqual(none.sent(), [], 'and with no talk there is nobody to tell');
});

test('the Control Panel has the user\'s voice learnt', async () => {
  const w = lockRig('', { voiceInputEnabled: false });
  const page = w.makePort();
  const say = async (type) => { page.onMessage.emit({ type }); await flush(); };
  const lesson = () => w.sent('learn').at(-1).id;
  const host = async (type, detail, id = lesson()) => { w.ports.filter((one) => one !== page).at(-1).onMessage.emit({ type, id, ...detail }); await flush(); };
  w.voice.setup(page);
  await say('start');
  assert.deepStrictEqual([w.opened, w.sent('learn').length, page.sent], [1, 1, []]);
  await host('learning', { ms: 0, of: 20000 });
  await host('learning', { ms: 750, of: 20000 });
  assert.strictEqual(w.timers.size, 0, 'it is under way');
  await host('learnt', { print: VOICE });
  assert.deepStrictEqual(page.sent, [{ type: 'reading', ms: 0, of: 20000 }, { type: 'reading', ms: 750, of: 20000 }, { type: 'saved' }], 'and the page never sees the voice');
  assert.deepStrictEqual(w.prints.saved, [VOICE]);

  for (const [why, told] of Object.entries({ mixed: 'mixed', broken: 'broken', denied: 'denied', mic_lost: 'mic_lost', busy: 'busy', no_mic: 'no_mic', failed: 'no_mic', unsupported: 'no_mic', ended: 'busy' })) {
    await say('start');
    await host('unlearnt', { why });
    assert.deepStrictEqual([why, page.sent.at(-1)], [why, { type: 'failed', why: told }]);
  }
  assert.strictEqual(w.prints.saved.length, 1);

  await say('start');
  await w.ring(10000);
  assert.deepStrictEqual([page.sent.at(-1), w.sent('cancel').at(-1).id], [{ type: 'failed', why: 'no_mic' }, lesson()], 'a microphone that never answers');
  await host('learnt', { print: VOICE });
  assert.strictEqual(w.prints.saved.length, 1, 'and what comes later is nobody\'s');

  await say('start');
  const told = page.sent.length;
  await say('cancel');
  assert.deepStrictEqual([page.sent.length, w.sent('cancel').at(-1).id], [told, lesson()]);
  await say('start');
  page.onDisconnect.emit();
  await flush();
  assert.strictEqual(w.sent('cancel').at(-1).id, lesson(), 'the page is closed');
  await host('learning', { ms: 100, of: 20000 }, 'lesson_from_before');
  assert.strictEqual(w.sent('cancel').at(-1).id, 'lesson_from_before', 'nobody waits for a lesson this worker does not know');
});

test('a voice that could not be saved is not said to be', async () => {
  const w = lockRig('', {}, { keeps: false });
  const page = w.makePort();
  w.voice.setup(page);
  page.onMessage.emit({ type: 'start' });
  await flush();
  w.port().onMessage.emit({ type: 'learnt', id: w.sent('learn')[0].id, print: VOICE });
  await flush();
  assert.deepStrictEqual(page.sent, [{ type: 'failed', why: 'not_kept' }]);
});

test('one microphone: learning a voice ends a talk, a talk ends the learning, and so does another page', async () => {
  const w = lockRig('starter');
  await w.on();
  const [page, other] = [w.makePort(), w.makePort()];
  w.makePort();
  w.voice.setup(page);
  w.voice.setup(other);
  page.onMessage.emit({ type: 'start' });
  await flush();
  assert.deepStrictEqual([w.voice.current(), w.mic(), w.sent('learn').length], [null, 'idle', 1]);
  other.onMessage.emit({ type: 'start' });
  await flush();
  assert.deepStrictEqual([page.sent, w.sent('learn').length], [[{ type: 'failed', why: 'busy' }], 2]);
  page.onDisconnect.emit();
  await flush();
  assert.strictEqual(w.sent('cancel').length, 2, 'the first page has nothing left to end');
  await w.press();
  assert.deepStrictEqual([other.sent, w.mic()], [[{ type: 'failed', why: 'busy' }], 'starting']);
  assert.strictEqual(w.sent('cancel').at(-1).id, w.sent('learn').at(-1).id);
});

test('no voice is learnt in Enterprise mode, or where voices cannot be told apart', async () => {
  let held = false;
  const w = lockRig('', {}, {}, { canAsk: () => !held });
  const page = w.makePort();
  w.voice.setup(page);
  page.onMessage.emit({ type: 'start' });
  await flush();
  held = true;
  await w.voice.autopilotOff();
  assert.deepStrictEqual([page.sent, w.sent('cancel').length], [[{ type: 'failed', why: 'off' }], 1]);
  page.onMessage.emit({ type: 'start' });
  await flush();
  assert.deepStrictEqual([page.sent.length, w.sent('learn').length], [2, 1]);
  held = false;
  w.prints.tells = async () => { held = true; return true; };
  page.onMessage.emit({ type: 'start' });
  await flush();
  assert.deepStrictEqual([page.sent.at(-1), w.sent('learn').length], [{ type: 'failed', why: 'off' }, 1], 'switched on while the page waits');
  for (const over of [{ prints: null }, { prints: printStore({ tells: false }) }]) {
    const none = rig({}, over);
    const there = none.makePort();
    none.voice.setup(there);
    there.onMessage.emit({ type: 'start' });
    await flush();
    assert.deepStrictEqual([there.sent, none.sent('learn')], [[{ type: 'failed', why: 'broken' }], []]);
  }
});

test('what the model says about a sentence', () => {
  const read = (line, working) => V.readSort(line, working);
  assert.deepStrictEqual(read('steer: only red ones.', true), { what: 'steer', note: 'only red ones.' });
  assert.deepStrictEqual(read('**Steer:** "solo los rojos"', true), { what: 'steer', note: 'solo los rojos' });
  assert.deepStrictEqual(read('- stop', true), { what: 'stop', note: '' });
  assert.deepStrictEqual(read('Bye.', false), { what: 'bye', note: '' });
  assert.deepStrictEqual(read('next: book a table', true), { what: 'next', note: '' });
  assert.deepStrictEqual(read('next', false), { what: 'task', note: '' }, 'with nothing at work there is nothing to wait for');
  assert.deepStrictEqual(read('task', true), { what: 'steer', note: '' });
  assert.strictEqual(read('taskbar', false), null);
  assert.strictEqual(read(undefined, true), null);
});
