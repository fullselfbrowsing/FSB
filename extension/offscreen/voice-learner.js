/**
 * Learns one voice for "Only me" from sentences that its owner reads aloud. They
 * are cut into the same pieces as what is heard later (voice-lock.js), and the
 * voice is the mean of them, if it is one voice.
 *
 * It keeps no sound: a sentence goes when it is over, and the signatures of its
 * pieces go with the result. It does not wait for good: whoever speaks near a
 * computer that was left meanwhile is not its owner.
 *
 * The phone does the same (VoiceLearner.kt), and hears half of it while it plays
 * sound, because it opens its microphone in another way then. A browser does not.
 *
 * One global: FsbVoiceLearner (also module.exports for tests).
 */
(function initVoiceLearner(root) {
  'use strict';

  const Lock = root.FsbVoiceLock || (typeof require === 'function' ? require('./voice-lock.js') : null);
  const { RATE, FRAME, alike, unit } = Lock;
  const { piece: PIECE, hop: HOP, rest: REST } = Lock.LIMITS;
  const FRAME_MS = FRAME * 1000 / RATE;

  const LIMITS = Object.freeze({
    savedMs: 20000,     // so much of a voice is learnt. From half of it, the lock refused its owner a third to a half more often
    quietMs: 60000,     // without more of a voice for so long it ends. A pass through the sentences takes about 40 s,
    mostMs: 180000,     // and it is never longer than this
    pauseMs: 500,       // a breath between two sentences
    // What was read is put into two groups of pieces that are alike. Those of one
    // person are at least so alike, also where they were heard by two microphones.
    // In 28 recorded meetings 1 in 100 recordings of one person were not, and 95
    // to 97 in 100 of those where somebody else spoke a quarter of the time or
    // half of it.
    one: 0.55,
    share: 0.15,        // of two groups that are not alike, a smaller one than this is a cough or a word of somebody else's, and is left out
    rounds: 10
  });

  function mean(prints) {
    if (!prints.length) return null;
    return unit(Float32Array.from(prints[0], (_, i) => prints.reduce((sum, print) => sum + print[i], 0)));
  }

  /** Two groups around the two that are least alike. Each piece goes to the group it is nearer to, a few times over. */
  function groups(prints) {
    let least = Infinity;
    let one = null;
    let other = null;
    for (let a = 0; a < prints.length; a += 1) {
      for (let b = 0; b < a; b += 1) {
        const score = alike(prints[a], prints[b]);
        if (score < least) { least = score; one = prints[a]; other = prints[b]; }
      }
    }
    if (!one) return [prints, []];
    let found = [prints, []];
    for (let round = 0; round < LIMITS.rounds; round += 1) {
      const nearer = (print) => alike(print, one) >= alike(print, other);
      found = [prints.filter(nearer), prints.filter((print) => !nearer(print))];
      const means = found.map(mean);
      if (!means[0] || !means[1]) break;
      [one, other] = means;
    }
    return found;
  }

  /** The one voice in `prints`, or null when there are two. */
  function voiceOf(prints) {
    const [most, rest] = groups(prints).sort((a, b) => b.length - a.length);
    const voice = mean(most);
    const other = mean(rest);
    if (!voice || !other) return voice;
    if (alike(voice, other) >= LIMITS.one) return mean(prints);
    return rest.length >= prints.length * LIMITS.share ? null : voice;
  }

  /**
   * @param {Object} deps
   *   detector         tells a voice from a noise (createDetector in voice-host.js)
   *   ear              the limits of what hears later (LIMITS in voice-host.js): prerollMs, onsetMs, tailMs, minVoiceShare
   *   ask(piece, done) the speaker model: done(print) with a signature of length 1, or null
   *   later(ms, then)  returns a function that cancels it
   *   show             learnt(ms): this much voice is learnt, of savedMs. done(print): it is over, with
   *                    the voice, or null when no one voice came of it: two spoke, or nobody for too
   *                    long. broken(): it is over, because the model gives no answer
   */
  function createLearner({ detector, ear, ask, later, show }) {
    let before = [];
    let onset = 0;
    let sentence = null;
    let told = [];
    let learntMs = 0;
    let open = 0;
    let read = false;     // enough was read, and the last answers are waited for
    let over = false;

    const cancelMost = later(LIMITS.mostMs, () => settled(null));
    let cancelIdle = later(LIMITS.quietMs, () => settled(null));

    /** Nothing more is wanted: what was learnt so far is forgotten. */
    function close() {
      over = true;
      cancelMost();
      cancelIdle();
      sentence = null;
      before = [];
      for (const print of told) print.fill(0);
      told = [];
    }

    function settled(voice) {
      if (over) return;
      close();
      show.done(voice);
    }

    function settle() {
      if (read && open === 0 && !over) settled(voiceOf(told));
    }

    // In samples, with the short silence that the ear hears after a last word too.
    const endOf = (now) => (now.frames.length - Math.max(0, now.silentMs - ear.tailMs) / FRAME_MS) * FRAME;
    const voiceMs = (now) => now.frames.length * FRAME_MS - now.leadMs - now.silentMs;
    // What is too short for a piece, or has too little of a voice, teaches nothing.
    const counts = (now) => endOf(now) >= PIECE && now.pitchedMs >= now.loudMs * ear.minVoiceShare;

    function query(now, from) {
      now.asked = from + PIECE;
      open += 1;
      cancelIdle();
      cancelIdle = later(LIMITS.quietMs, () => settled(null));
      const piece = Float32Array.from({ length: PIECE }, (_, i) => now.frames[Math.floor((from + i) / FRAME)][(from + i) % FRAME]);
      ask(piece, (print) => {
        if (over) return;
        if (!print) {
          close();
          show.broken();
          return;
        }
        open -= 1;
        told.push(print);
        settle();
      });
    }

    function end(now) {
      sentence = null;
      if (!counts(now)) return;
      if (endOf(now) - now.asked >= REST) query(now, endOf(now) - PIECE);
      learntMs += voiceMs(now);
      if (learntMs < LIMITS.savedMs) return;
      read = true;
      settle();
    }

    function waiting(frame, heard) {
      before.push(frame);
      if (before.length > ear.prerollMs / FRAME_MS) before.shift();
      onset = heard.pitched ? onset + FRAME_MS : Math.max(0, onset - FRAME_MS);
      if (onset < ear.onsetMs) return;
      sentence = { frames: before, leadMs: before.length * FRAME_MS, silentMs: 0, loudMs: 0, pitchedMs: 0, next: 0, asked: 0 };
      before = [];
      onset = 0;
    }

    function reading(now, frame, heard) {
      now.frames.push(frame);
      if (heard.loud) now.loudMs += FRAME_MS;
      if (heard.pitched) now.pitchedMs += FRAME_MS;
      now.silentMs = heard.voiced ? 0 : now.silentMs + FRAME_MS;
      const enough = counts(now);
      if (enough) {
        while (now.next + PIECE <= endOf(now)) {
          query(now, now.next);
          if (over) return;     // the model gave no answer, at once
          now.next += HOP;
        }
        show.learnt(Math.min(learntMs + voiceMs(now), LIMITS.savedMs));
      }
      // Whoever reads without a pause is done too. Not before it counts: cut off sooner,
      // the last sentence would teach nothing, and neither would any after it.
      if (now.silentMs >= LIMITS.pauseMs || (enough && learntMs + voiceMs(now) >= LIMITS.savedMs)) end(now);
    }

    return {
      close,
      /** The next 20 ms of sound, from -1 to 1. */
      frame(frame) {
        if (over || read) return;
        const heard = detector.push(frame);
        if (sentence) reading(sentence, frame, heard); else waiting(frame, heard);
      }
    };
  }

  const api = Object.freeze({ LIMITS, voiceOf, createLearner });
  root.FsbVoiceLearner = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
