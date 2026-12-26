/**
 * The Mac's microphone, for voice input in Safari.
 *
 * Chrome hears the microphone in a hidden extension page
 * (offscreen/voice-host.js). Safari has no such page, starts a microphone only
 * on a page that is in front, and forgets the grant minutes after it goes
 * quiet. So in Safari FSB's native side opens the microphone
 * (safari/FSB/Shared/MicCapture.swift) and this module, in the worker, reads
 * what it hears over native messages: frames of 20 ms at 16 kHz, one channel,
 * the same frames Chrome's audio worklet makes.
 *
 *   status()               what macOS says about FSB and the microphone
 *   settings()             opens System Settings at the microphone's list
 *   open(onFrame, onLost)  the voice host's openMic: resolves to { close(), record() }
 *   servePort(port)        the Control Panel's "Test microphone": the state, and
 *                          on request a level about ten times a second
 *
 * Privacy. The microphone is open only between open() and close(). The worker
 * asks for frames in a loop, and the native side closes the microphone by
 * itself when the asking stops for five seconds, so a worker that Safari
 * unloads cannot leave it open. A test sends the page levels, never sound,
 * and nothing about the sound is logged.
 *
 * Only Safari's build loads this file (scripts/build-safari.mjs, WORKER_MODULES).
 */

'use strict';

(function (root) {
  const PORT = 'fsb-mic-test';
  const SAMPLE_RATE = 16000;
  const FRAME = 320;               // samples: 20 ms
  const FRAME_BYTES = FRAME * 2;
  const POLL_WAIT_MS = 400;        // the native side answers sooner once it has POLL_MIN_FRAMES
  const POLL_MIN_FRAMES = 5;       // about ten answers a second
  const EMPTY_PAUSE_MS = 40;       // after an answer without frames
  const MISS_PAUSE_MS = 150;       // after no answer at all
  const MAX_MISSES = 3;
  const TEST_MS = 10000;
  const LEVEL_FRAMES = 5;          // one level for every 100 ms
  const HEARD_LEVEL = 0.35;        // about -39 dBFS
  const FLOOR_DB = -60;

  // Why the microphone did not open, as the names the voice host knows
  // (offscreen/voice-host.js, WHY).
  const ERROR_NAMES = Object.freeze({
    denied: 'NotAllowedError', restricted: 'NotAllowedError', no_input: 'NotFoundError',
    start_failed: 'NotReadableError', voice_processing: 'NotReadableError', format: 'NotReadableError',
    native_unavailable: 'NotSupportedError'
  });

  /** The frames in one answer: base64 of 16-bit little-endian samples. */
  function framesOf(base64, decode) {
    let bytes = '';
    try { bytes = typeof base64 === 'string' && base64 ? decode(base64) : ''; } catch (_error) { bytes = ''; }
    const frames = [];
    for (let at = 0; at + FRAME_BYTES <= bytes.length; at += FRAME_BYTES) {
      const frame = new Float32Array(FRAME);
      for (let i = 0; i < FRAME; i += 1) {
        const value = bytes.charCodeAt(at + 2 * i) | (bytes.charCodeAt(at + 2 * i + 1) << 8);
        frame[i] = (value >= 0x8000 ? value - 0x10000 : value) / 32768;
      }
      frames.push(frame);
    }
    return frames;
  }

  /** How loud: 0 for -60 dBFS and below, 1 for full scale (MicLevel in MicFrames.swift). */
  function levelOf(frames) {
    let sum = 0;
    let count = 0;
    for (const frame of frames) {
      for (let i = 0; i < frame.length; i += 1) sum += frame[i] * frame[i];
      count += frame.length;
    }
    if (!count || sum <= 0) return 0;
    const db = 10 * Math.log10(sum / count);
    return Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB));
  }

  function refusal(reason, reply) {
    const why = typeof reason === 'string' && reason ? reason : 'failed';
    const error = new Error('The microphone did not open: ' + why);
    error.name = ERROR_NAMES[why] || 'Error';
    error.reason = why;
    error.permission = reply && typeof reply.permission === 'string' ? reply.permission : 'unknown';
    error.host = reply && typeof reply.host === 'string' ? reply.host : '';
    return error;
  }

  /**
   * @param {Object} [deps]
   *   send(message)  one native message, resolves to the reply
   *   decode(text)   base64 to a binary string (atob)
   *   setTimer, clearTimer
   *   log(message, data)
   */
  function create(deps) {
    const d = Object.assign({
      send: (message) => root.FsbNativeFileReader.sendNative(message),
      decode: (text) => root.atob(text),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (id) => clearTimeout(id),
      log: (message, data) => { if (root.automationLogger) root.automationLogger.info(message, data); }
    }, deps);
    const pause = (ms) => new Promise((resolve) => d.setTimer(resolve, ms));
    const ask = (message) => Promise.resolve().then(() => d.send(Object.assign({ v: 1 }, message))).catch(() => null);

    async function status() {
      const reply = await ask({ t: 'micStatus' });
      if (!reply || reply.ok !== true) return { ok: false, permission: 'unknown', listening: false, host: '' };
      return {
        ok: true,
        permission: typeof reply.permission === 'string' ? reply.permission : 'unknown',
        listening: reply.listening === true,
        host: typeof reply.host === 'string' ? reply.host : ''
      };
    }

    /**
     * Opens System Settings where the user turns the microphone on for FSB.
     * macOS asks only once, so after a no this is the way back. Resolves
     * whether it opened.
     */
    async function settings() {
      const reply = await ask({ t: 'micSettings' });
      return !!reply && reply.ok === true;
    }

    /**
     * Opens the microphone (macOS asks the user the first time) and calls
     * onFrame with each Float32Array of 320 samples, in order. onLost(why)
     * is called once if it ends by itself. Rejects with an error whose name
     * the voice host knows when it does not open.
     */
    async function open(onFrame, onLost) {
      const started = await ask({ t: 'micStart' });
      if (!started) throw refusal('native_unavailable');
      if (started.ok !== true || typeof started.session !== 'string') throw refusal(started.reason, started);
      const session = started.session;
      let closed = false;
      let skipped = 0;
      const close = () => {
        if (closed) return;
        closed = true;
        ask({ t: 'micStop', session });
      };
      const lost = (why) => {
        if (closed) return;
        closed = true;
        ask({ t: 'micStop', session });
        if (typeof onLost === 'function') onLost(why);
      };
      (async function read() {
        let after = 0;
        let misses = 0;
        while (!closed) {
          const reply = await ask({ t: 'micPoll', session, after, waitMs: POLL_WAIT_MS, min: POLL_MIN_FRAMES });
          if (closed) return;
          if (!reply) {
            misses += 1;
            if (misses >= MAX_MISSES) { lost('native_unavailable'); return; }
            await pause(MISS_PAUSE_MS);
            continue;
          }
          if (reply.ok !== true) { lost(typeof reply.reason === 'string' ? reply.reason : 'ended'); return; }
          misses = 0;
          if (Number.isInteger(reply.seq)) after = reply.seq;
          if (reply.skipped > 0) skipped += reply.skipped;
          const frames = framesOf(reply.pcm, d.decode);
          for (const frame of frames) {
            if (closed) return;
            try { onFrame(frame); } catch (_error) { /* the listener's own trouble */ }
          }
          if (!frames.length) await pause(EMPTY_PAUSE_MS);
        }
      })();
      return {
        close,
        // FSB's hosted transcription takes one compressed clip, which the
        // native side does not record yet: the engine is not offered in Safari.
        record: () => ({ stop: async () => null }),
        processing: typeof started.processing === 'string' ? started.processing : 'plain',
        host: typeof started.host === 'string' ? started.host : '',
        skipped: () => skipped
      };
    }

    let testing = null;   // one test at a time: the native side has one microphone

    /**
     * One port of the Control Panel (the caller has checked the sender). It
     * tells the state at once and on { type: 'status' }, and on
     * { type: 'start' } listens for ten seconds and sends levels.
     */
    function servePort(port) {
      let gone = false;
      let test = null;
      const say = (message) => {
        if (gone) return;
        try { port.postMessage(message); } catch (_error) { gone = true; }
      };
      const tell = async () => { say(Object.assign({ type: 'status' }, await status())); };

      function end(mine, message, outcome) {
        if (test !== mine) return;
        test = null;
        if (testing === mine) testing = null;
        d.clearTimer(mine.timer);
        if (mine.mic) mine.mic.close();
        d.log('Microphone test', Object.assign({ outcome }, mine.about));
        if (message) say(message);
      }

      async function start() {
        if (test) return;
        if (testing) testing.end();
        const mine = { mic: null, timer: null, heard: false, about: {}, end: () => end(mine, { type: 'ended', why: 'replaced' }, 'replaced') };
        test = testing = mine;
        let pending = [];
        try {
          const mic = await open((frame) => {
            if (test !== mine) return;
            pending.push(frame);
            if (pending.length < LEVEL_FRAMES) return;
            const level = levelOf(pending);
            pending = [];
            if (level >= HEARD_LEVEL) mine.heard = true;
            say({ type: 'level', level: Math.round(level * 100) / 100 });
          }, (why) => {
            mine.about.reason = why;
            end(mine, { type: 'ended', why }, 'lost');
          });
          if (test !== mine) { mic.close(); return; }
          mine.mic = mic;
          mine.about = { host: mic.host, processing: mic.processing };
          mine.timer = d.setTimer(() => {
            end(mine, { type: 'done', heard: mine.heard, processing: mic.processing, host: mic.host }, mine.heard ? 'heard' : 'silent');
          }, TEST_MS);
          say({ type: 'listening', processing: mic.processing, host: mic.host, ms: TEST_MS });
        } catch (error) {
          mine.about = { reason: error.reason || 'failed', permission: error.permission || 'unknown', host: error.host || '' };
          end(mine, { type: 'failed', why: mine.about.reason, permission: mine.about.permission, host: mine.about.host }, 'failed');
          tell();
        }
      }

      port.onMessage.addListener((message) => {
        if (!message || typeof message !== 'object') return;
        if (message.type === 'status') tell();
        else if (message.type === 'start') start();
        else if (message.type === 'stop' && test) end(test, { type: 'ended', why: 'stopped' }, 'stopped');
      });
      port.onDisconnect.addListener(() => {
        gone = true;
        if (test) end(test, null, 'page_closed');
      });
      tell();
    }

    return { status, settings, open, servePort };
  }

  const api = Object.freeze({ PORT, SAMPLE_RATE, FRAME, TEST_MS, framesOf, levelOf, create });
  root.FsbNativeMic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.fsbNativeMic = create();
})(typeof globalThis !== 'undefined' ? globalThis : self);
