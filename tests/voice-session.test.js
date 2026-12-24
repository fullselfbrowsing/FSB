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
const H = require('../extension/utils/fsb-transcription.js');

const TAB = 7;
const NOW = 1800000000000;
const HOST = 'chrome-extension://x/offscreen/lattice-host.html';
const KEYED = { voiceInputEnabled: true, openrouterApiKey: 'sk-or-1', fsbVoiceNotices: { openrouter: true } };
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
    drafts: { [TAB]: '' }, cards: [], pushes: []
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
        tabs: { create: async (options) => { w.tabs.push(options); return { id: 90 + w.tabs.length }; } }
      },
      bar: {
        push: (tabId) => w.pushes.push({ tabId, mic: w.voice.mic(tabId) }),
        draft: (tabId) => w.drafts[tabId],
        setDraft: (tabId, text) => { w.drafts[tabId] = text; },
        voiceCard: (tabId, card) => w.cards.push({ tabId, ...card })
      },
      models: M, speech: S, hosted: H, openHost: async () => { w.opened += 1; },
      fetchImpl: async (url) => { w.fetches.push(url); throw new TypeError('offline'); },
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
  const hosted = rig({ openrouterApiKey: '', fsbVoiceNotices: undefined });
  await hosted.press();
  assert.strictEqual(hosted.cards[0].engine, 'fsb');
  await hosted.voice.accept(TAB, 'fsb');
  assert.strictEqual(hosted.local.data.fsbVoiceState.noticeShown, true);
  const start = hosted.sent('start')[0].engine;
  assert.deepStrictEqual([start.engine, H.isVoiceId(start.voiceId), start.voiceId === hosted.local.data.fsbVoiceId, start.maxSeconds > 0], ['fsb', true, true, true]);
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

test("FSB's transcription: every reply counts, and its notices show", async () => {
  const noted = { openrouterApiKey: '', fsbVoiceState: H.withNoticeShown(null) };
  const quota = { secondsPerMonth: 3600, resetsAt: '2027-02-01T00:00:00.000Z', maxClipSeconds: 120 };
  const w = rig(noted);
  await w.on();
  await w.host('hosted', { reply: { ok: true, text: 'Find a kettle.', secondsUsed: 4, secondsLeft: 2, ...quota } });
  await w.host('closed', { why: 'done' });
  assert.deepStrictEqual([w.drafts[TAB], w.cards, w.local.data.fsbVoiceState.blockedReason], ['Find a kettle.', [{ tabId: TAB, why: 'used_up', lost: false }], 'quota_exhausted']);
  await w.press();
  assert.deepStrictEqual(w.cards.slice(-1), [{ tabId: TAB, why: 'first', engine: 'browser' }], 'then the browser listens');

  const lost = rig(noted);
  await lost.on();
  await lost.host('hosted', { reply: { ok: false, reason: 'spend_cap_reached', resetsAt: null } });
  await lost.host('closed', { why: 'done' });
  assert.deepStrictEqual(lost.cards, [{ tabId: TAB, why: 'paused', lost: true }]);
  const busy = rig(noted);
  await busy.on();
  await busy.host('hosted', { reply: { ok: false, reason: 'busy' } });
  await busy.host('closed', { why: 'done' });
  assert.deepStrictEqual(busy.cards, [{ tabId: TAB, why: 'clip_busy' }]);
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
