/**
 * Tells voices apart, for the voice lock (voice-lock.js, voice-learner.js): the
 * signature of the voice in a piece of sound. Two pieces of one voice have
 * signatures that point the same way. The model runs in a worker of the
 * offscreen document (voice-speaker-worker.js), and nothing leaves this computer.
 *
 * Whoever asks always gets an answer, or closed the speaker: when the worker
 * does not start, dies or falls silent, the answers are null from then on. A new
 * speaker is the way to try again.
 *
 * One global: FsbVoiceSpeaker (also module.exports for tests).
 */
(function initVoiceSpeaker(root) {
  'use strict';

  const SAMPLES = 24000;   // a piece: 1.5 s at 16 kHz
  const SIZE = 192;        // the numbers of a signature
  // Loading takes under a second, and a few on a slow computer. A worker that
  // says nothing for this long will not speak again.
  const SILENT_MS = 20000;

  /**
   *   warm()             starts the worker, which loads the model
   *   ask(piece, done)   done(print) later, in the order of the asks: a
   *                      Float32Array(192) of length 1, or null
   *   close()            no answer comes after it, and the worker ends
   *
   * makeWorker is for tests.
   */
  function createSpeaker({ makeWorker } = {}) {
    const make = makeWorker || (() => new root.Worker('voice-speaker-worker.js'));
    const open = new Map();   // the asks without an answer, oldest first
    let worker = null;
    let asked = 0;
    let broken = false;
    let closed = false;
    let watch = null;

    // Later and one by one, so that nobody is called back while asking, and one
    // listener that throws does not cost the next its answer.
    const tell = (done, print) => queueMicrotask(() => { if (!closed) done(print); });

    function guard() {
      clearTimeout(watch);
      watch = open.size && !broken ? setTimeout(fail, SILENT_MS) : null;
    }

    function end() {
      clearTimeout(watch);
      watch = null;
      const gone = worker;
      worker = null;
      if (gone) try { gone.terminate(); } catch (_error) { /* gone */ }
    }

    function fail() {
      if (broken || closed) return;
      broken = true;
      end();
      for (const done of open.values()) tell(done, null);
      open.clear();
    }

    function hear(message) {
      const { id, print } = message || {};
      const done = open.get(id);
      if (!done) return;
      open.delete(id);
      guard();
      tell(done, print instanceof Float32Array && print.length === SIZE ? print : null);
    }

    function warm() {
      if (worker || broken || closed) return;
      try {
        const made = make();
        worker = made;
        made.onmessage = (event) => { if (worker === made) hear(event.data); };
        made.onmessageerror = made.onerror = () => { if (worker === made) fail(); };
      } catch (_error) {
        fail();
      }
    }

    function ask(piece, done) {
      if (closed) return;
      warm();
      if (broken) {
        tell(done, null);
        return;
      }
      const id = ++asked;
      open.set(id, done);
      if (open.size === 1) guard();
      // A copy of its own: the piece may be a part of a longer sound, and it stays
      // the asker's. What is no piece is asked for too, and answered in its turn.
      const sent = piece instanceof Float32Array && piece.length === SAMPLES ? piece.slice() : null;
      try { worker.postMessage({ id, piece: sent }, sent ? [sent.buffer] : []); } catch (_error) { fail(); }
    }

    function close() {
      if (closed) return;
      closed = true;
      open.clear();
      end();
    }

    return { warm, ask, close };
  }

  const api = Object.freeze({ SAMPLES, SIZE, createSpeaker });
  root.FsbVoiceSpeaker = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
