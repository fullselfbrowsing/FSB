/**
 * The Mac's microphone as Safari's worker reads it (extension/utils/native-mic.js).
 *
 * Safari has no hidden page to hear the microphone in, so FSB's native side
 * opens it and the worker asks for what it heard over native messages. This
 * drives the shipped module against a stand-in for that native side
 * (safari/FSB/Shared/MicCapture.swift; its frame buffer has its own suite,
 * tests/safari-native-mic-frames.test.js).
 *
 * Locks:
 *   1. the bytes of an answer become the same 20 ms frames Chrome's worklet makes;
 *   2. the level of a meter is the one the app shows (MicLevel in MicFrames.swift);
 *   3. open() is the voice host's openMic: frames in order, errors by the names it knows;
 *   4. the microphone closes when it is closed, lost or no longer answered;
 *   5. the Control Panel's test gets levels, never sound, and one test runs at a time;
 *   6. settings() asks the app to open the microphone's list in System Settings.
 *
 * Run: node tests/native-mic.test.js
 */

'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const M = require(path.join(ROOT, 'extension', 'utils', 'native-mic.js'));

const decode = (text) => Buffer.from(text, 'base64').toString('binary');
const settle = async (turns = 6) => { for (let i = 0; i < turns; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

/** base64 of 16-bit samples, as MicCapture sends them. */
function pcm(samples) {
  const bytes = Buffer.alloc(samples.length * 2);
  samples.forEach((value, i) => bytes.writeInt16LE(value, i * 2));
  return bytes.toString('base64');
}
const frame = (value) => new Array(M.FRAME).fill(value);
const frames = (...values) => pcm(values.flatMap(frame));

/** The native side: answers by script, and holds each micPoll until the test answers it. */
function nativeSide(overrides) {
  const side = {
    sent: [], polls: [],
    status: { ok: true, permission: 'granted', listening: false, processing: 'none', host: 'helper' },
    start: { ok: true, session: 'S1', sampleRate: 16000, frame: 320, processing: 'voice', host: 'helper' },
    send(message) {
      side.sent.push(message);
      if (message.t === 'micStatus') return side.status instanceof Error ? Promise.reject(side.status) : Promise.resolve(side.status);
      if (message.t === 'micStart') return typeof side.start === 'function' ? side.start() : Promise.resolve(side.start);
      if (message.t === 'micPoll') return new Promise((resolve, reject) => side.polls.push({ message, resolve, reject }));
      return Promise.resolve({ v: 1, t: 'ack' });
    },
    of: (type) => side.sent.filter((message) => message.t === type),
    /** Answers the poll that waits, and lets the reader take it. */
    async answer(reply) {
      const poll = side.polls.shift();
      assert.ok(poll, 'a poll is waiting');
      if (reply instanceof Error) poll.reject(reply); else poll.resolve(reply);
      await settle();
      return poll.message;
    }
  };
  return Object.assign(side, overrides);
}

function timers() {
  const list = [];
  return {
    list,
    setTimer: (fn, ms) => { const timer = { fn, ms, cleared: false }; list.push(timer); return timer; },
    clearTimer: (timer) => { if (timer) timer.cleared = true; },
    /** Fires what waits for `ms`, oldest first. */
    async fire(ms) {
      const due = list.filter((timer) => !timer.cleared && !timer.fired && timer.ms === ms);
      for (const timer of due) { timer.fired = true; timer.fn(); }
      await settle();
      return due.length;
    }
  };
}

function micOf(side, clock, logs) {
  return M.create({ send: side.send, decode, setTimer: clock.setTimer, clearTimer: clock.clearTimer, log: (message, data) => logs.push([message, data]) });
}

function fakePort() {
  const port = { sent: [], listeners: {},
    onMessage: { addListener(fn) { port.listeners.message = fn; } },
    onDisconnect: { addListener(fn) { port.listeners.disconnect = fn; } },
    postMessage(message) { if (port.closed) throw new Error('Attempting to use a disconnected port object'); port.sent.push(message); },
    async say(message) { port.listeners.message(message); await settle(); },
    async close() { port.closed = true; port.listeners.disconnect(); await settle(); },
    of: (type) => port.sent.filter((message) => message.type === type) };
  return port;
}

test('an answer\'s bytes become frames of 320 samples between -1 and 1', () => {
  assert.deepEqual([M.SAMPLE_RATE, M.FRAME], [16000, 320], 'the frames of offscreen/voice-worklet.js');
  const got = M.framesOf(pcm([...frame(16384), ...frame(-32768), 32767, 0, -1]), decode);
  assert.equal(got.length, 2, 'what does not fill a frame is left out');
  assert.ok(got.every((f) => f instanceof Float32Array && f.length === 320));
  assert.deepEqual([got[0][0], got[0][319], got[1][0], got[1][319]], [0.5, 0.5, -1, -1]);
  const edge = M.framesOf(pcm([32767, -1, 1, ...frame(0).slice(3)]), decode)[0];
  assert.deepEqual([edge[0], edge[1], edge[2], edge[3]], [32767 / 32768, -1 / 32768, 1 / 32768, 0].map(Math.fround));
  assert.deepEqual(M.framesOf('', decode), []);
  assert.deepEqual(M.framesOf(undefined, decode), []);
  assert.deepEqual(M.framesOf('not base64', () => { throw new Error('bad'); }), [], 'bytes that cannot be read are no frames');
});

test('the level is the app\'s: decibels from -60 dBFS to full scale', () => {
  const tone = (amplitude) => Float32Array.from({ length: 1600 }, (_x, i) => amplitude * Math.sin(2 * Math.PI * 440 * i / 16000));
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.005, actual + ' is about ' + expected);
  assert.equal(M.levelOf([]), 0);
  assert.equal(M.levelOf([new Float32Array(320)]), 0, 'silence');
  assert.equal(M.levelOf([new Float32Array(320).fill(-1)]), 1, 'full scale');
  near(M.levelOf([tone(0.1 * Math.SQRT2)]), 2 / 3);
  near(M.levelOf([tone(0.01 * Math.SQRT2)]), 1 / 3);
  assert.equal(M.levelOf([new Float32Array(320).fill(8 / 32768)]), 0, 'below the floor');
  near(M.levelOf([tone(0.1 * Math.SQRT2).subarray(0, 800), tone(0.1 * Math.SQRT2).subarray(800)]), 2 / 3);
  // The same numbers safari/Tests/MicFrames checks of MicLevel, so the app's meter and this one agree.
  const swift = fs.readFileSync(path.join(ROOT, 'safari', 'FSB', 'Shared', 'MicFrames.swift'), 'utf8');
  assert.match(swift, /static let floorDb = -60\.0/);
  assert.match(fs.readFileSync(path.join(ROOT, 'extension', 'utils', 'native-mic.js'), 'utf8'), /const FLOOR_DB = -60;/);
});

test('status says what macOS says, and "unknown" when the app does not answer', async () => {
  const side = nativeSide();
  const mic = micOf(side, timers(), []);
  assert.deepEqual(await mic.status(), { ok: true, permission: 'granted', listening: false, host: 'helper' });
  assert.deepEqual(side.sent, [{ v: 1, t: 'micStatus' }]);
  side.status = { ok: true, permission: 'denied', listening: true, host: 'app' };
  assert.deepEqual(await mic.status(), { ok: true, permission: 'denied', listening: true, host: 'app' });
  const none = { ok: false, permission: 'unknown', listening: false, host: '' };
  side.status = new Error('native messaging unavailable');
  assert.deepEqual(await mic.status(), none);
  side.status = { v: 1, t: 'error', error: 'unknown_type' };   // an app from before the microphone
  assert.deepEqual(await mic.status(), none);
  side.status = null;
  assert.deepEqual(await mic.status(), none);
});

test('settings() asks the app to open the microphone\'s list, and says whether it did', async () => {
  const side = nativeSide();
  const mic = micOf(side, timers(), []);
  const replies = [{ v: 1, t: 'micSettings', ok: true }, { v: 1, t: 'micSettings', ok: false }, null, { v: 1, t: 'error', error: 'unknown_type' }];
  const send = side.send;
  side.send = (message) => (message.t === 'micSettings' ? (side.sent.push(message), Promise.resolve(replies.shift())) : send(message));
  const again = micOf(side, timers(), []);
  assert.deepEqual([await again.settings(), await again.settings(), await again.settings(), await again.settings()], [true, false, false, false]);
  assert.deepEqual(side.of('micSettings')[0], { v: 1, t: 'micSettings' });
  assert.equal(typeof mic.settings, 'function');
  // The app opens macOS's own list: the same place its window's button leads to.
  const handler = fs.readFileSync(path.join(ROOT, 'safari', 'FSB', 'FSB Extension', 'SafariWebExtensionHandler.swift'), 'utf8');
  const capture = fs.readFileSync(path.join(ROOT, 'safari', 'FSB', 'Shared', 'MicCapture.swift'), 'utf8');
  const window = fs.readFileSync(path.join(ROOT, 'safari', 'FSB', 'FSB', 'ViewController.swift'), 'utf8');
  assert.match(capture, /static let settingsURL = URL\(string: "x-apple\.systempreferences:com\.apple\.preference\.security\?Privacy_Microphone"\)/);
  assert.match(handler, /case "micSettings":\s+let opened = MicCapture\.settingsURL\.map \{ NSWorkspace\.shared\.open\(\$0\) \} \?\? false/);
  assert.match(window, /case "mic-settings":\s+if let url = MicCapture\.settingsURL \{/);
});

test('open() gives the voice host its frames, in order and from where it was', async () => {
  const side = nativeSide();
  const clock = timers();
  const mic = micOf(side, clock, []);
  const heard = [];
  const lost = [];
  const opened = await mic.open((f) => heard.push(f[0]), (why) => lost.push(why));
  await settle();
  assert.deepEqual(side.sent[0], { v: 1, t: 'micStart' });
  assert.deepEqual([opened.processing, opened.host, typeof opened.close, typeof opened.record], ['voice', 'helper', 'function', 'function']);
  assert.deepEqual(side.polls.length, 1, 'one question at a time');
  assert.deepEqual(side.polls[0].message, { v: 1, t: 'micPoll', session: 'S1', after: 0, waitMs: 400, min: 5 },
    'it waits for five frames, so about ten questions a second and not fifty');

  await side.answer({ ok: true, session: 'S1', seq: 5, skipped: 0, pcm: frames(1638, 3277, 4915, 6554, 8192) });
  assert.deepEqual(heard.map((v) => Math.round(v * 100)), [5, 10, 15, 20, 25]);
  assert.equal(side.polls[0].message.after, 5, 'the next question starts after the last frame it has');
  assert.equal(clock.list.length, 0, 'and goes out at once');

  // Nothing new within the wait: a short pause, so a side that answers at once cannot spin the worker.
  await side.answer({ ok: true, session: 'S1', seq: 5, skipped: 0, pcm: '' });
  assert.deepEqual([side.polls.length, clock.list.map((t) => t.ms)], [0, [40]]);
  assert.equal(await clock.fire(40), 1);
  assert.equal(side.polls[0].message.after, 5);

  // The reader fell behind: the native side says how many frames it dropped.
  await side.answer({ ok: true, session: 'S1', seq: 31, skipped: 24, pcm: frames(-16384, 16384) });
  assert.deepEqual(heard.slice(5), [-0.5, 0.5]);
  assert.deepEqual([side.polls[0].message.after, opened.skipped()], [31, 24]);

  // A listener of its own that throws does not stop the microphone.
  let thrown = 0;
  const other = nativeSide();
  const second = await micOf(other, timers(), []).open(() => { thrown += 1; throw new Error('listener'); }, () => {});
  await settle();
  await other.answer({ ok: true, session: 'S1', seq: 2, skipped: 0, pcm: frames(1, 2) });
  assert.deepEqual([thrown, other.polls.length], [2, 1]);
  second.close();

  opened.close();
  await settle();
  assert.deepEqual(side.of('micStop'), [{ v: 1, t: 'micStop', session: 'S1' }]);
  await side.answer({ ok: true, session: 'S1', seq: 32, skipped: 0, pcm: frames(999) });
  assert.deepEqual([heard.length, side.polls.length, lost], [7, 0, []], 'a closed microphone gives no frame and asks no more');
  opened.close();
  assert.equal(side.of('micStop').length, 1, 'closing twice stops once');
  assert.equal(await (await opened.record().stop()), null, 'no clip for FSB\'s own transcription yet');
});

test('a microphone that does not open says why, by the names the voice host knows', async () => {
  const host = fs.readFileSync(path.join(ROOT, 'extension', 'offscreen', 'voice-host.js'), 'utf8');
  const cases = [
    [{ ok: false, reason: 'denied', permission: 'denied', host: 'helper' }, 'NotAllowedError', 'denied', 'denied'],
    [{ ok: false, reason: 'restricted', permission: 'restricted' }, 'NotAllowedError', 'restricted', 'restricted'],
    [{ ok: false, reason: 'no_input', permission: 'granted' }, 'NotFoundError', 'no_input', 'granted'],
    [{ ok: false, reason: 'start_failed', permission: 'granted' }, 'NotReadableError', 'start_failed', 'granted'],
    [{ ok: false, reason: 'format', permission: 'granted' }, 'NotReadableError', 'format', 'granted'],
    [{ ok: false }, 'Error', 'failed', 'unknown'],
    [{ ok: true }, 'Error', 'failed', 'unknown'],
    [null, 'NotSupportedError', 'native_unavailable', 'unknown']
  ];
  for (const [reply, name, reason, permission] of cases) {
    const side = nativeSide({ start: () => (reply === null ? Promise.reject(new Error('no app')) : Promise.resolve(reply)) });
    const error = await micOf(side, timers(), []).open(() => {}, () => {}).then(() => null, (e) => e);
    assert.ok(error, 'rejects: ' + reason);
    assert.deepEqual([error.name, error.reason, error.permission], [name, reason, permission]);
    assert.equal(side.of('micPoll').length, 0, 'and asks for no frames');
    if (name !== 'Error') assert.ok(host.includes(name + ':'), 'voice-host.js maps ' + name);
  }
});

test('a microphone that ends by itself is told once, and one that stops answering is closed', async () => {
  {
    const side = nativeSide();
    const lost = [];
    await micOf(side, timers(), []).open(() => {}, (why) => lost.push(why));
    await settle();
    await side.answer({ ok: false, reason: 'idle' });
    assert.deepEqual([lost, side.polls.length], [['idle'], 0]);
    assert.equal(side.of('micStop').length, 1, 'the native side is told to stop, in case it still listens');
  }
  {
    // The input device changed and no engine could go on with the new one.
    const side = nativeSide();
    const lost = [];
    await micOf(side, timers(), []).open(() => {}, (why) => lost.push(why));
    await settle();
    await side.answer({ ok: false });
    assert.deepEqual(lost, ['ended']);
  }
  {
    // The app went away: three questions without an answer, with a pause between.
    const side = nativeSide();
    const clock = timers();
    const lost = [];
    const opened = await micOf(side, clock, []).open(() => {}, (why) => lost.push(why));
    await settle();
    await side.answer(new Error('native messaging unavailable'));
    assert.deepEqual([lost, clock.list.map((t) => t.ms)], [[], [150]]);
    await clock.fire(150);
    await side.answer(null);
    await clock.fire(150);
    assert.deepEqual(lost, []);
    await side.answer(new Error('native messaging unavailable'));
    assert.deepEqual(lost, ['native_unavailable']);
    assert.equal(side.polls.length, 0);
    opened.close();
    assert.equal(side.of('micStop').length, 1);
  }
  {
    // One answer in between starts the count again.
    const side = nativeSide();
    const clock = timers();
    const lost = [];
    await micOf(side, clock, []).open(() => {}, (why) => lost.push(why));
    await settle();
    for (let round = 0; round < 3; round += 1) {
      await side.answer(null);
      await clock.fire(150);
      await side.answer(null);
      await clock.fire(150);
      await side.answer({ ok: true, session: 'S1', seq: round + 1, skipped: 0, pcm: frames(1) });
    }
    assert.deepEqual(lost, []);
  }
});

test('the Control Panel\'s port gets the state at once, and a test sends levels, never sound', async () => {
  const side = nativeSide();
  const clock = timers();
  const logs = [];
  const mic = micOf(side, clock, logs);
  const port = fakePort();
  mic.servePort(port);
  await settle();
  assert.deepEqual(port.sent, [{ type: 'status', ok: true, permission: 'granted', listening: false, host: 'helper' }]);
  await port.say({ type: 'status' });
  assert.equal(port.of('status').length, 2);
  await port.say(null);
  await port.say({ type: 'stop' });
  assert.equal(port.sent.length, 2, 'nothing to stop, nothing said');

  await port.say({ type: 'start' });
  assert.deepEqual(port.sent[2], { type: 'listening', processing: 'voice', host: 'helper', ms: M.TEST_MS });
  assert.equal(M.TEST_MS, 10000);
  assert.deepEqual(clock.list.map((t) => t.ms), [10000], 'a test ends by itself');
  await port.say({ type: 'start' });
  assert.equal(side.of('micStart').length, 1, 'a second start while it listens does nothing');

  // One level for every five frames: 100 ms.
  await side.answer({ ok: true, session: 'S1', seq: 4, skipped: 0, pcm: frames(0, 0, 0, 0) });
  assert.equal(port.of('level').length, 0);
  await side.answer({ ok: true, session: 'S1', seq: 11, skipped: 0, pcm: frames(0, 3277, 3277, 3277, 3277, 3277, 3277) });
  assert.deepEqual(port.of('level'), [{ type: 'level', level: 0 }, { type: 'level', level: 0.67 }],
    'silence, then a tenth of full scale: -20 dBFS, two thirds of the bar');
  assert.ok(port.sent.every((message) => !('pcm' in message) && !('frames' in message)), 'no sound crosses to the page');

  assert.equal(await clock.fire(10000), 1);
  assert.deepEqual(port.sent.at(-1), { type: 'done', heard: true, processing: 'voice', host: 'helper' });
  assert.deepEqual(side.of('micStop'), [{ v: 1, t: 'micStop', session: 'S1' }], 'the microphone closes with the test');
  assert.deepEqual(logs, [['Microphone test', { outcome: 'heard', host: 'helper', processing: 'voice' }]],
    'the log gets the outcome, and nothing of what was heard');

  // A test in which nobody spoke.
  side.start = { ok: true, session: 'S2', processing: 'plain', host: 'helper' };
  await port.say({ type: 'start' });
  await side.answer({ ok: true, session: 'S2', seq: 5, skipped: 0, pcm: frames(8, 8, 8, 8, 8) });
  await clock.fire(10000);
  assert.deepEqual(port.sent.at(-1), { type: 'done', heard: false, processing: 'plain', host: 'helper' });
  assert.deepEqual(logs.at(-1), ['Microphone test', { outcome: 'silent', host: 'helper', processing: 'plain' }]);

  // The user stops it.
  side.start = { ok: true, session: 'S3', processing: 'plain', host: 'helper' };
  await port.say({ type: 'start' });
  await port.say({ type: 'stop' });
  assert.deepEqual([port.sent.at(-1), side.of('micStop').at(-1).session], [{ type: 'ended', why: 'stopped' }, 'S3']);
});

test('a test that cannot run says why and tells the state again', async () => {
  const side = nativeSide({ start: { ok: false, reason: 'denied', permission: 'denied', host: 'helper' } });
  side.status = { ok: true, permission: 'denied', listening: false, host: 'helper' };
  const logs = [];
  const port = fakePort();
  micOf(side, timers(), logs).servePort(port);
  await settle();
  await port.say({ type: 'start' });
  assert.deepEqual(port.sent.slice(1), [
    { type: 'failed', why: 'denied', permission: 'denied', host: 'helper' },
    { type: 'status', ok: true, permission: 'denied', listening: false, host: 'helper' }
  ]);
  assert.deepEqual(logs, [['Microphone test', { outcome: 'failed', reason: 'denied', permission: 'denied', host: 'helper' }]]);

  // The microphone is lost in the middle.
  const other = nativeSide();
  const lostLogs = [];
  const second = fakePort();
  micOf(other, timers(), lostLogs).servePort(second);
  await settle();
  await second.say({ type: 'start' });
  await other.answer({ ok: false, reason: 'device_changed' });
  assert.deepEqual(second.sent.at(-1), { type: 'ended', why: 'device_changed' });
  assert.equal(lostLogs[0][1].outcome, 'lost');
  assert.equal(lostLogs[0][1].reason, 'device_changed');
});

test('a page that closes, and a second page, each end the test that runs', async () => {
  {
    const side = nativeSide();
    const clock = timers();
    const logs = [];
    const port = fakePort();
    micOf(side, clock, logs).servePort(port);
    await settle();
    await port.say({ type: 'start' });
    await port.close();
    assert.deepEqual(side.of('micStop'), [{ v: 1, t: 'micStop', session: 'S1' }], 'a closed page closes the microphone');
    assert.equal(clock.list[0].cleared, true);
    assert.equal(logs[0][1].outcome, 'page_closed');
    await side.answer({ ok: true, session: 'S1', seq: 5, skipped: 0, pcm: frames(1, 1, 1, 1, 1) });
    assert.equal(side.polls.length, 0, 'and nothing more is asked or sent');
  }
  {
    // The page closes while macOS still asks: the microphone that then opens is closed at once.
    let allow;
    const side = nativeSide({ start: () => new Promise((resolve) => { allow = resolve; }) });
    const port = fakePort();
    micOf(side, timers(), []).servePort(port);
    await settle();
    await port.say({ type: 'start' });
    await port.close();
    allow({ ok: true, session: 'S9', processing: 'voice', host: 'helper' });
    await settle();
    assert.deepEqual(side.of('micStop'), [{ v: 1, t: 'micStop', session: 'S9' }]);
  }
  {
    // The native side has one microphone: a second page's test ends the first.
    const side = nativeSide();
    const mic = micOf(side, timers(), []);
    const first = fakePort();
    const second = fakePort();
    mic.servePort(first);
    mic.servePort(second);
    await settle();
    await first.say({ type: 'start' });
    side.start = { ok: true, session: 'S2', processing: 'voice', host: 'helper' };
    await second.say({ type: 'start' });
    assert.deepEqual(first.sent.at(-1), { type: 'ended', why: 'replaced' });
    assert.equal(second.sent.at(-1).type, 'listening');
    // The first page may test again afterwards, which ends the second.
    side.start = { ok: true, session: 'S3', processing: 'voice', host: 'helper' };
    await first.say({ type: 'start' });
    assert.deepEqual([second.sent.at(-1), first.sent.at(-1).type], [{ type: 'ended', why: 'replaced' }, 'listening']);
  }
});

test('only Safari\'s worker loads the module, and only the Control Panel may ask', () => {
  const build = fs.readFileSync(path.join(ROOT, 'scripts', 'build-safari.mjs'), 'utf8');
  assert.match(build, /path: 'utils\/native-mic\.js',/, 'Safari\'s build inlines it into the worker');
  const background = fs.readFileSync(path.join(ROOT, 'extension', 'background.js'), 'utf8');
  assert.ok(!/importScripts\([^)]*native-mic/.test(background), 'Chrome\'s worker never loads it');
  const at = background.indexOf("if (port.name === 'fsb-mic-test') {");
  assert.ok(at > 0, 'the worker has a branch for the port');
  const branch = background.slice(at, background.indexOf('\n  }\n', at));
  assert.match(branch, /FsbVaultService\?\.pageOfSender\?\.\(port\.sender, chrome\.runtime\.id\)/);
  assert.match(branch, /if \(globalThis\.fsbNativeMic && page === 'vault_page'\) globalThis\.fsbNativeMic\.servePort\(port\);\s*else port\.disconnect\(\);/,
    'the Control Panel in the top frame of its tab, and nobody else: a frame on a page is refused');
  assert.equal(M.PORT, 'fsb-mic-test');
  // The messages the native side knows.
  const handler = fs.readFileSync(path.join(ROOT, 'safari', 'FSB', 'FSB Extension', 'SafariWebExtensionHandler.swift'), 'utf8');
  for (const type of ['micStatus', 'micStart', 'micPoll', 'micStop', 'micSettings']) assert.ok(handler.includes('case "' + type + '":'), type);
  assert.match(handler, /minFrames: \(msg\["min"\] as\? Int\) \?\? 1/);
});
