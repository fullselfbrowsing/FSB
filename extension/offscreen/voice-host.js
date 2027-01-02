/**
 * The microphone of voice input. It runs in the offscreen document, because a
 * navigation ends the frames of the bar on the page, the microphone grant
 * belongs to the extension, and a page's own microphone policy does not reach
 * here.
 *
 * Safari has no such document and lets no hidden page hear a microphone, so
 * there the same host runs in the worker and hears through FSB's Mac app
 * (inWorker below, utils/native-mic.js).
 *
 * It listens, finds where speech begins and ends, and turns it into words with
 * the engine the worker names: the user's own key, the FSB free trial, or the
 * browser's speech recognition. Nothing is sent while nobody speaks.
 * What the words mean is the worker's business (utils/voice-session.js).
 *
 * In Chrome it can listen to one voice (voice-lock.js, handed in): whoever starts
 * the talk, or the user's own, which it learns here too (voice-learner.js). What
 * another voice says is then not written down, and the bar does not move for it.
 *
 * A voice is told from a noise by its pitch. Breath, keys and fans have none,
 * however loud they are, and neither has a whisper, which is not heard.
 *
 * The two talk over a port named fsb-voice that either side may open. The
 * worker sleeps while nobody speaks: the next word opens a new port and wakes
 * it. The key comes with the start message and stays in memory for that
 * session. The free trial's key is its trial ID.
 *
 *   from the worker: start { id, mode, engine, languages, lock }, finish { id }, cancel { id }, still { id },
 *                    and with a lock { to, print }, print being the user's saved voice or null:
 *                    lock { id, to, print }    whom the user wants heard now
 *                    everyone { id }           everybody is heard until this session ends
 *                    sorted { id, n, ignored } what sentence n came to
 *                    working { id, on }        whether a task works, or is about to
 *                    learn { id }              hears the user read, to save their voice; cancel ends it
 *   to the worker, each with the session's id:
 *     asking                        the microphone's owner asks the user first (macOS, in Safari)
 *     open                          the microphone is on
 *     failed { why, state }         it could not be opened
 *     speech { on, n, unknown }     the user began sentence n, or stopped speaking; unknown: it is not known to be the
 *                                   voice that is to be heard, so nothing shows of it. It comes again when that changes
 *     words { n, text, count }      sentence n so far, as two transcripts agree
 *     final { n, text, failed, sound, stopOnly }   sentence n, finished; sound: its numbers, for the log;
 *                                   stopOnly: too short to tell whose it is, so it can stop a task and nothing else
 *     unlocked { off }              the lock could not tell whose a sentence was; off: it does not try again
 *     noise { count, ms, ... }      what was heard since the last message and was no speech
 *     refused { service, model, reason }   the key or the model is no good; from the free
 *                                   trial also { trial, resetsAt }: its server's own reason
 *     idle                          nobody has spoken for five minutes
 *     here                          the answer to still
 *     closed { why, reason }        the microphone is off
 *     learning { ms, of }           so much of the user's voice is learnt
 *     learnt { print }              all of it: the voice to save
 *     unlearnt { why, state }       nothing came of it: 'mixed', 'broken', or why the microphone was not there
 *
 *   final and closed also carry used { service, model, input, output, usd }: what
 *   the clips sent since the last one used, where the replies said so.
 *
 * One global: FsbVoiceHost (also module.exports for tests).
 */
(function initVoiceHost(root) {
  'use strict';

  const PORT = 'fsb-voice';
  const FRAME_MS = 20;
  const T = root.FsbVoiceTranscribe || (typeof require === 'function' ? require('../utils/voice-transcribe.js') : null);

  // Chosen with made-up voices and noises, before a live browser was measured.
  const LIMITS = Object.freeze({
    prerollMs: 400,          // the beginning of the first word, up to its first vowel
    onsetMs: 40,             // this much pitch starts a sentence
    hangMs: 240,             // a sound this soon after a pitch is part of the voice: "s", "t"
    endMs: 700,              // this much silence ends it
    endAfterStopMs: 350,     // or this much, once the words read as a whole sentence
    tailMs: 200,             // silence sent along with the last word
    minVoiceMs: 80,          // of pitch; less is no word. The "o" of "stop" can be this short
    minVoiceShare: 0.2,      // of what is loud; a sigh that rings for a moment has less
    noiseGapMs: 200,         // this much silence between two noises
    partialEveryMs: T.PARTIAL_EVERY_MS,
    cutMs: 26000,            // Whisper hears 30 s at a time
    silenceMs: 8000,         // dictation ends by itself
    dictationMs: 300000,
    idleMs: 300000,          // continuous mode asks whether to go on
    shutEveryMs: 500,        // so often it is asked whether whoever speaks may still be heard
    sortedMs: 10000,         // a sentence the worker says nothing about counts as sorted after this
    toldMs: 250,             // how much of a voice is learnt is told when it grew by this much,
    stillMs: 5000,           // or after this long, so that the worker does not sleep meanwhile
    failures: 3
  });

  // A pitch between low and high, looked for in the last 40 ms at half the rate
  // and below 1 kHz, where a short vowel repeats itself best. Above high, a sigh
  // would seem to have one: the mouth rings with it.
  const PITCH = Object.freeze({ low: 70, high: 400, below: 1000, samples: 320, limit: 0.45 });
  const SMOOTH = 1 - Math.exp(-2 * Math.PI * PITCH.below / T.SAMPLE_RATE);
  const LONGEST = Math.round(T.SAMPLE_RATE / 2 / PITCH.low);
  const SHORTEST = Math.round(T.SAMPLE_RATE / 2 / PITCH.high);

  /**
   * How far a sound is from repeating itself: near 0 for a voice, near 1 for a
   * noise. It is the normalized difference of the YIN pitch estimator.
   */
  function roughness(samples) {
    const span = samples.length - LONGEST;
    let sum = 0;
    let best = 1;
    for (let lag = 1; lag <= LONGEST; lag += 1) {
      let difference = 0;
      for (let i = 0; i < span; i += 1) {
        const d = samples[i] - samples[i + lag];
        difference += d * d;
      }
      sum += difference;
      if (lag >= SHORTEST && sum > 0) best = Math.min(best, difference * lag / sum);
    }
    return best;
  }

  /**
   * Tells a voice from the room and its noises. A sound is loud when it stands
   * out of the room, and pitched when it also has the pitch of a voice. The room
   * is followed down fast and up slowly, and slower still during a voice.
   */
  function createDetector() {
    const recent = new Float32Array(PITCH.samples);
    let room = -50;
    let first = true;
    let sincePitch = Infinity;
    let smooth = 0;
    let smoother = 0;
    return {
      /**
       * { loud, pitched, voiced, over, rough, room }. voiced: pitched, or loud
       * just after a pitch. over: how far above the room, in dB.
       */
      push(frame) {
        const half = frame.length >> 1;
        recent.copyWithin(0, half);
        let sum = 0;
        for (let i = 0; i < frame.length; i += 1) {
          sum += frame[i] * frame[i];
          smooth += SMOOTH * (frame[i] - smooth);
          smoother += SMOOTH * (smooth - smoother);
          if (i & 1) recent[PITCH.samples - half + (i >> 1)] = smoother;
        }
        const db = 10 * Math.log10(sum / (frame.length || 1) + 1e-10);
        if (first) { room = Math.min(-35, db); first = false; }
        room = Math.max(room, -70);     // a muted room is no measure for a voice
        const over = db - room;
        const loud = over > 9 && db > -52;
        const rough = loud ? roughness(recent) : 1;
        const pitched = loud && rough < PITCH.limit;
        sincePitch = pitched ? 0 : sincePitch + FRAME_MS;
        const voiced = loud && sincePitch <= LIMITS.hangMs;
        if (db < room) room += (db - room) * 0.3;
        else room += Math.min(db - room, voiced ? 0.01 : 0.06);
        return { loud, pitched, voiced, over, rough, room };
      }
    };
  }

  const nothingUsed = () => ({ input: 0, output: 0, usd: 0 });
  // Sounds that were no speech, counted for the log.
  const silence = () => ({ count: 0, ms: 0, peak: 0, rough: 1 });

  function join(frames) {
    let length = 0;
    for (const frame of frames) length += frame.length;
    const out = new Float32Array(length);
    let at = 0;
    for (const frame of frames) { out.set(frame, at); at += frame.length; }
    return out;
  }

  // What of a sound is in `ranges`, as [from, to) in samples, or all of it without any.
  function only(samples, ranges) {
    if (!ranges) return samples;
    return join(ranges.map(([from, to]) => samples.subarray(from, to)));
  }
  const lengthOf = (ranges) => (ranges || []).reduce((sum, [from, to]) => sum + to - from, 0);
  // What of `ranges`, or of all `length` samples without any, comes after the first `from` samples.
  const past = (ranges, from, length) => (ranges || [[0, length]]).map(([a, b]) => [Math.max(a, from), b]).filter(([a, b]) => b > a);

  const hundredths = (value) => Math.round(value * 100) / 100;
  const PASSING = ['timeout', 'network', 'unavailable'];

  /**
   * @param {Object} deps
   *   send(message)            to the worker
   *   permission()             'granted', 'prompt' or 'denied'; or 'asks' where
   *                            openMic itself asks the user, and waits for the answer
   *   openMic(onFrame, onLost) resolves to { close() }
   *   recognize(on)            the browser's recognition: { stop(), abort() }, or null without one
   *   transcribe(request)      FsbVoiceTranscribe.transcribe
   *   setTimer, clearTimer
   *   lock                     what listening to one voice needs, or nothing where that is not offered:
   *                            { createEar, drops, piece, createLearner, savedMs, speaker(), clock() }.
   *                            speaker() makes the speaker model: { warm(), ask(piece, done), close() }
   */
  function createHost(deps) {
    let session = null;
    let lesson = null;       // the user reads aloud, and their voice is learnt

    const later = (ms, then) => {
      const id = deps.setTimer(then, ms);
      return () => deps.clearTimer(id);
    };
    const say = (s, type, detail) => { if (s === session) deps.send(Object.assign({ type, id: s.id }, detail)); };

    function release(s) {
      clearTimer(s);
      s.stop.abort();
      if (s.mic) { s.mic.close(); s.mic = null; }
      if (s.recognition) { s.recognition.abort(); s.recognition = null; }
      if (s.sentence && s.sentence.call) s.sentence.call.abort();
      s.sentence = null;
      if (s.ear) { s.ear.close(); s.ear = null; }
      if (s.speaker) { s.speaker.close(); s.speaker = null; }
    }

    // --- Listening to one voice ---

    /** Whom the user wants heard: `lock` is { to, print }, or nothing for everybody. */
    function heed(s, lock) {
      s.to = lock && (lock.to === 'me' || lock.to === 'starter') ? lock.to : 'everyone';
      // With nothing here to tell voices apart, the user's own is not heard either, before everybody is.
      if (s.to === 'me' && (!deps.lock || s.engine.engine === 'browser')) { fail(s, 'failed'); return; }
      if (!deps.lock) return;
      const print = s.to === 'me' && lock.print && lock.print.length ? Float32Array.from(lock.print) : null;
      s.saved = print ? { print, ms: deps.lock.savedMs, saved: true } : null;
      if (s.to === 'everyone' || s.engine.engine === 'browser') return;
      if (!s.speaker) s.speaker = deps.lock.speaker();
      if (!s.ear) s.ear = createEar(s);
      s.speaker.warm();
    }

    const createEar = (s) => deps.lock.createEar({
      whom: () => s.to,
      saved: () => s.saved,
      ask: (piece, done) => s.speaker.ask(piece, done),
      later,
      // The command before a "stop" may still be on its way to being a task.
      working: () => s.working || Array.from(s.unsorted.values()).some((at) => deps.lock.clock() - at < LIMITS.sortedMs),
      clock: deps.lock.clock,
      tailMs: LIMITS.tailMs,
      show: {
        unknown(on) {
          s.unknown = on;
          if (s.sentence) tellSpeech(s);
        },
        failed: () => say(s, 'unlocked', { off: s.to !== 'me' && !s.ear.opens() })
      }
    });

    const tellSpeech = (s) => say(s, 'speech', Object.assign({ on: true, n: s.sentence.n }, s.unknown ? { unknown: true } : {}));

    /** What sentence n came to, once it is known. */
    function sorted(s, n, ignored) {
      s.unsorted.delete(n);
      if (s.ear) s.ear.sorted(n, ignored);
    }

    // Tells the worker of a finished sentence. One without a word came to nothing, and
    // dictation takes every other. What the rest came to only the worker can say.
    function sayFinal(s, detail) {
      const { n, text, failed } = detail;
      say(s, 'final', Object.assign(detail, takeUsed(s)));
      if (!s.ear) return;
      if (s.mode !== 'continuous' || (!text && !failed)) sorted(s, n, !text);
      else s.unsorted.set(n, deps.lock.clock());
    }

    /** For `ms` nobody spoke whom the user wants heard. The next sentence may have begun before that was known. */
    function quiet(s, ms) {
      if (s.sentence) s.sentence.quietMs += ms; else s.quietMs += ms;
    }

    function clearTimer(s) {
      if (s.timer) deps.clearTimer(s.timer);
      s.timer = null;
    }

    function close(s, why, reason) {
      if (s !== session) return;
      release(s);
      reportNoise(s);
      say(s, 'closed', Object.assign(reason ? { why, reason } : { why }, takeUsed(s)));
      session = null;
    }

    // --- What was no speech ---

    function countNoise(s, { loud, over, rough }) {
      const { sound } = s;
      if (loud) {
        sound.ms += FRAME_MS;
        sound.peak = Math.max(sound.peak, over);
        sound.rough = Math.min(sound.rough, rough);
        s.gapMs = 0;
        return;
      }
      s.gapMs += FRAME_MS;
      if (!sound.ms || s.gapMs < LIMITS.noiseGapMs) return;
      const { noise } = s;
      s.noise = { count: noise.count + 1, ms: noise.ms + sound.ms, peak: Math.max(noise.peak, sound.peak), rough: Math.min(noise.rough, sound.rough) };
      s.sound = silence();
    }

    // Told only when there is something else to say: a noise does not wake the worker.
    function reportNoise(s) {
      const { count, ms, peak, rough } = s.noise;
      if (count) say(s, 'noise', { count, ms, peak: Math.round(peak), rough: hundredths(rough), room: Math.round(s.room) });
      s.noise = silence();
    }

    // --- A key, or the free trial: sentence by sentence ---

    function begin(s) {
      reportNoise(s);
      s.sound = silence();
      s.count += 1;
      const frames = s.before.slice();
      // After a sentence that somebody else talked over, more is held than what comes before a voice, and that is voice too.
      const ear = s.ear ? s.ear.begin(s.count, frames, Math.min(frames.length * FRAME_MS, LIMITS.prerollMs)) : null;
      s.sentence = {
        n: s.count, pieces: [], heard: '', frames, fresh: s.onset, silentMs: 0,
        // With a lock: how much of the piece being spoken was in its last transcript, in samples; whether something of it
        // was heard; whether of a part of it nobody can say whose it was, which drops all of it: what is left could say
        // something else, without a "but don't send it" at its end; and what the lock made of it, for the log.
        ear, sent: 0, known: false, unsure: false, heed: '', quietMs: s.quietMs,
        // Whether it was written down to its very end; and the same of the sentence before, where this one begins with the
        // last `shared` samples of that (see endUnder).
        end: { written: false }, follows: s.shared ? s.under : null, shared: s.shared * frames[0].length,
        ms: s.onset, loudMs: s.onset, loudSinceMs: 0, pitchedMs: s.onset, voicedMs: s.onset,
        sinceMs: 0, peak: 0, agreement: T.createAgreement(), call: null
      };
      s.before = [];
      s.spare = 0;
      s.shared = 0;
      s.onset = 0;
      tellSpeech(s);
    }

    async function request(s, samples, timeoutMs, signal) {
      const reply = await deps.transcribe({
        service: s.engine.engine, model: s.engine.model, key: s.engine.key, samples, rate: T.SAMPLE_RATE, timeoutMs, signal
      });
      if (reply.used) for (const key of Object.keys(s.used)) s.used[key] += reply.used[key] || 0;
      return reply;
    }

    // What the requests since the last call used, for the worker to count: a
    // sentence is sent several times while it is spoken.
    function takeUsed(s) {
      const { used } = s;
      s.used = nothingUsed();
      return used.input || used.output || used.usd ? { used: Object.assign({ service: s.engine.engine, model: s.engine.model }, used) } : {};
    }

    /** True when the reply ended the session. */
    function refused(s, reply) {
      if (reply.ok || !T.isRefusal(reply.reason)) return false;
      say(s, 'refused', Object.assign({ service: s.engine.engine, model: s.engine.model, reason: reply.reason },
        reply.trial ? { trial: reply.trial, resetsAt: reply.resetsAt } : {}));
      close(s, 'refused', reply.reason);
      return true;
    }

    // Why a reply holds nothing the user said, or ''.
    const silent = (s, reply, clip) => T.silenceReason(reply.text, Object.assign({}, clip, {
      noSpeech: reply.noSpeech, logprob: reply.logprob, language: reply.language, languages: Array.from(s.languages)
    }));
    const soFar = (sentence) => (sentence.unsure ? '' : sentence.pieces.reduce(T.join, ''));
    const clipOf = (sentence) => ({ seconds: sentence.voicedMs / 1000, quiet: sentence.peak < 15 });
    const hasVoice = ({ pitchedMs, loudMs }) => pitchedMs >= LIMITS.minVoiceMs && pitchedMs >= loudMs * LIMITS.minVoiceShare;
    // The numbers of a sentence, for the log. No word is among them.
    const soundOf = (s, sentence) => ({
      ms: sentence.ms, loudMs: sentence.loudMs, pitchedMs: sentence.pitchedMs, peak: Math.round(sentence.peak), room: Math.round(s.room)
    });
    const heedOf = (sentence) => (sentence.heed ? { lock: sentence.heed } : {});

    // Whether there is more to write down than last time. With a lock that is more of the voice it knows, not more sound.
    function more(sentence) {
      if (sentence.unsure) return false;
      if (!sentence.ear || !sentence.ear.acts()) return sentence.fresh >= LIMITS.minVoiceMs;
      return lengthOf(sentence.ear.passed()) > sentence.sent;
    }

    // The sentence so far, sent again.
    function partial(s, sentence) {
      const call = new AbortController();
      sentence.call = call;
      sentence.sinceMs = 0;
      sentence.fresh = 0;
      const passed = sentence.ear && sentence.ear.acts() ? sentence.ear.passed() : null;
      sentence.sent = lengthOf(passed);
      request(s, only(join(sentence.frames), passed), T.PARTIAL_TIMEOUT_MS, call.signal).then((reply) => {
        if (sentence.call !== call) return;   // finished, cut or closed meanwhile
        sentence.call = null;
        if (refused(s, reply) || !reply.ok) return;
        const { text } = reply;
        if (silent(s, reply, clipOf(sentence))) return;
        sentence.heard = text;
        const agreed = sentence.agreement.add(text);
        if (!agreed.grew) return;
        const before = soFar(sentence);
        say(s, 'words', { n: sentence.n, text: T.join(before, agreed.text), count: agreed.count + T.words(before).length });
      });
    }

    async function settle(s, heard, samples, clip) {
      let reply = await request(s, samples, T.FINAL_TIMEOUT_MS, s.stop.signal);
      if (!reply.ok && PASSING.includes(reply.reason)) reply = await request(s, samples, T.FINAL_TIMEOUT_MS, s.stop.signal);
      if (s !== session || refused(s, reply)) return null;
      s.failures = reply.ok ? 0 : s.failures + 1;
      if (!reply.ok) return { text: heard, failed: reply.reason };   // the last words heard are better than none
      const { ok, text, used, ...scores } = reply;
      const dropped = silent(s, reply, clip);
      if (dropped) return { text: '', scores: Object.assign(scores, { dropped }) };
      // A longer sentence shows which languages are spoken here.
      if (reply.language && clip.seconds >= T.SHORT_CLIP_SECONDS) s.languages.add(reply.language);
      return { text, scores };
    }

    // The words of a finished piece. Pieces settle in the order they were spoken.
    function finishPiece(s, sentence, last) {
      if (sentence.call) sentence.call.abort();
      sentence.call = null;
      const extra = Math.max(0, Math.floor((sentence.silentMs - LIMITS.tailMs) / FRAME_MS));
      const samples = join(extra && last ? sentence.frames.slice(0, -extra) : sentence.frames);
      const { heard } = sentence;
      const clip = clipOf(sentence);
      const sound = soundOf(s, sentence);
      const place = sentence.pieces.push(heard) - 1;   // until its own transcript is there
      sentence.frames = [];
      sentence.sent = 0;
      sentence.heard = '';
      sentence.agreement = T.createAgreement();
      const over = !sentence.ear ? null : last ? sentence.ear.last(samples.length) : sentence.ear.next(samples.length, sentence.frames);
      s.tail = s.tail.then(async () => {
        if (s !== session) return;
        // A sentence that began while everybody was heard has no ear, and is lost too when the user then chose Only me.
        const told = over || sentence.unsure ? await verdict(s, sentence, over, last) : { keep: null };
        if (s !== session) return;
        let done = { text: '', scores: { dropped: 'other_voice' } };
        if (told) {
          // If the one before was heard to its end after all, what both of them hold is not written down twice.
          const twice = place === 0 && sentence.follows && sentence.follows.written;
          const mine = only(samples, twice ? past(told.keep, sentence.shared, samples.length) : told.keep);
          const voice = mine.length === samples.length ? clip : Object.assign({}, clip, { seconds: clip.seconds * mine.length / samples.length });
          done = mine.length ? await settle(s, heard, mine, voice) : { text: '', scores: {} };
          if (!done) return;
        } else if (sentence.known && !sentence.unsure) done.scores = {};   // somebody else only talked on
        sentence.pieces[place] = done.text;
        if (!last) return;
        sentence.end.written = !!told && !!done.text && !done.failed && (!told.keep || told.keep[told.keep.length - 1][1] === samples.length);
        sayFinal(s, Object.assign({ n: sentence.n, text: soFar(sentence), sound: Object.assign(sound, done.scores, heedOf(sentence)) },
          done.failed ? { failed: done.failed } : {}, told && told.heed === 'short' ? { stopOnly: true } : {}));
        if (s.failures >= LIMITS.failures) close(s, 'failing', done.failed);
      });
    }

    /** What the lock makes of a finished part: its verdict, or null when nothing of it is to be written down. */
    async function verdict(s, sentence, over, last) {
      // Somebody else's sentence is silence: a video does not keep the microphone open.
      const nobody = () => { if (last && !sentence.known) quiet(s, sentence.quietMs + sentence.ms); };
      if (!sentence.unsure) {
        const told = await new Promise((resolve) => { over.verdict(resolve); });
        const dropped = deps.lock.drops(told.heed);
        if (told.heed === 'unsure') sentence.unsure = true;
        if (!dropped && told.heed !== 'short') sentence.known = true;
        if (!sentence.heed || !dropped || sentence.unsure) sentence.heed = told.heed;
        if (!dropped) {
          nobody();
          return told;
        }
      } else if (last) explain(sentence);
      nobody();
      return null;
    }

    // Nothing comes of all that was said because a part of it could not be judged, and the bar says so now that it is over.
    function explain(sentence) {
      if (sentence.unsure && sentence.heed === 'unsure') sentence.ear.dropped();
    }

    function end(s) {
      const sentence = s.sentence;
      s.sentence = null;
      s.quietMs = 0;
      say(s, 'speech', { on: false });
      if (!hasVoice(sentence)) {
        if (sentence.call) sentence.call.abort();
        sentence.call = null;
        if (sentence.ear) sentence.ear.drop();
        const sound = Object.assign(soundOf(s, sentence), { dropped: 'no_voice' });
        // What was agreed on, if anything, is still a sentence.
        s.tail = s.tail.then(() => {
          if (s !== session) return;
          if (sentence.ear) {
            // A cough in front of a video does not keep the microphone open either.
            if (!sentence.known) quiet(s, sentence.quietMs + sentence.ms);
            explain(sentence);
          }
          sayFinal(s, { n: sentence.n, text: soFar(sentence), sound: Object.assign(sound, heedOf(sentence)) });
        });
        return;
      }
      finishPiece(s, sentence, true);
    }

    /**
     * Ends a sentence that somebody else talks over, `judged` samples into the
     * piece at hand: up to there it is known who spoke. The user may just have
     * begun the next one, so the last of the sound is kept for it, and what is not
     * judged yet is that one's alone. The rest of what is kept is in both, and is
     * cut out of this one, unless the voice it is compared with is taken back.
     */
    function endUnder(s, judged) {
      const done = s.sentence;
      const { frames } = done;
      const length = frames[0].length;
      const kept = frames.slice(-deps.lock.piece / length);
      const unjudged = frames.length - Math.floor(judged / length);
      frames.length -= unjudged;
      done.silentMs = 0;
      end(s);
      s.before = s.before.concat(kept);
      s.shared = Math.max(0, kept.length - unjudged);
      s.under = done.end;
      s.spare = Math.max(0, s.before.length - LIMITS.prerollMs / FRAME_MS);
    }

    // --- Listening ---

    function onFrame(s, frame) {
      if (s !== session || s.closing) return;
      const heard = s.detector.push(frame);
      const { loud, pitched, voiced, over } = heard;
      s.openMs += FRAME_MS;
      s.room = heard.room;
      const sentence = s.sentence;
      if (!sentence) {
        s.before.push(frame);
        while (s.before.length > LIMITS.prerollMs / FRAME_MS + s.spare) {
          s.before.shift();
          s.shared = Math.max(0, s.shared - 1);
        }
        s.spare = Math.max(0, s.spare - 1);
        s.onset = pitched ? s.onset + FRAME_MS : Math.max(0, s.onset - FRAME_MS);
        s.quietMs += FRAME_MS;
        countNoise(s, heard);
        if (s.onset >= LIMITS.onsetMs) { begin(s); return; }
        if (s.mode === 'continuous') {
          if (s.quietMs >= LIMITS.idleMs) { s.quietMs = 0; reportNoise(s); say(s, 'idle'); }
        } else if (s.quietMs >= LIMITS.silenceMs) finish(s, 'silence');
        return;
      }
      sentence.sinceMs += FRAME_MS;
      sentence.ms += FRAME_MS;
      if (loud) sentence.loudSinceMs += FRAME_MS;
      if (pitched) {
        sentence.pitchedMs += FRAME_MS;
        sentence.fresh += FRAME_MS;
      }
      if (voiced) {
        sentence.voicedMs += FRAME_MS;
        sentence.loudMs += sentence.loudSinceMs;   // up to here: a breath after the last word does not count
        sentence.loudSinceMs = 0;
        sentence.silentMs = 0;
        sentence.peak = Math.max(sentence.peak, over);
      } else {
        sentence.silentMs += FRAME_MS;   // a breath after the last word is silence too
      }
      sentence.frames.push(frame);
      const { ear } = sentence;
      if (ear) ear.grown(sentence.silentMs);
      if (s.ear && sentence.ms % LIMITS.shutEveryMs === 0 && s.ear.shuts(ear)) {
        sentence.unsure = true;
        sentence.known = true;   // it was heard until now, so it was no silence
        end(s);
        return;
      }
      const endMs = sentence.heard && T.endsSentence(sentence.heard) ? LIMITS.endAfterStopMs : LIMITS.endMs;
      if (sentence.silentMs >= endMs) { end(s); return; }
      // A video that never pauses would hold the user's command back.
      if (ear && ear.over()) { endUnder(s, ear.judgedTo()); return; }
      if (sentence.frames.length * FRAME_MS >= LIMITS.cutMs) {
        // All of a sentence that is lost is dropped at its end, and that of a video has none.
        if (ear && (ear.nobody() || (sentence.unsure && sentence.ms >= LIMITS.idleMs))) { endUnder(s, ear.judgedTo()); return; }
        finishPiece(s, sentence, false);
        sentence.sinceMs = 0;
        return;
      }
      if (!sentence.call && sentence.sinceMs >= LIMITS.partialEveryMs && more(sentence) && hasVoice(sentence)) partial(s, sentence);
      if (s.mode !== 'continuous' && s.openMs >= LIMITS.dictationMs) finish(s, 'limit');
    }

    /** The user is done, or the time is up: the words that are left, then the end. */
    function finish(s, why) {
      if (s !== session || s.closing) return;
      s.closing = true;
      s.why = why;
      clearTimer(s);
      if (s.recognition) { s.recognition.stop(); return; }   // its end event closes the session
      if (s.sentence) end(s);
      if (s.mic) { s.mic.close(); s.mic = null; }
      s.tail.then(() => close(s, why));
    }

    // --- The browser's own recognition ---

    function recognize(s) {
      let done = '';
      let speaking = false;
      const speech = (on) => { if (speaking !== on) { speaking = on; say(s, 'speech', { on }); } };
      const quiet = () => {
        clearTimer(s);
        s.timer = deps.setTimer(() => finish(s, 'silence'), LIMITS.silenceMs);
      };
      s.recognition = deps.recognize({
        start: () => { say(s, 'open'); quiet(); },
        result: (final, interim) => {
          speech(!!interim);
          done += final;
          say(s, 'words', { n: 1, text: (done + interim).trim(), count: T.words(done + interim).length });
          if (!s.closing) quiet();
        },
        pause: () => speech(false),
        end: () => {
          s.recognition = null;
          say(s, 'final', { n: 1, text: done.trim() });
          close(s, s.why || 'silence');
        },
        error: (why) => { s.recognition = null; close(s, 'recognition', why); }
      });
      if (!s.recognition) fail(s, 'unsupported');
    }

    // --- Start ---

    function fail(s, why, state) {
      if (s !== session) return;
      release(s);
      say(s, 'failed', state ? { why, state } : { why });
      session = null;
    }

    const WHY = {
      NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'no_mic', OverconstrainedError: 'no_mic',
      NotReadableError: 'busy', AbortError: 'busy', NotSupportedError: 'unsupported'
    };

    async function start(message) {
      if (session) { const old = session; session = null; release(old); }
      if (lesson) unlearn('ended');
      const s = session = {
        id: message.id, mode: message.mode, engine: message.engine, languages: new Set(message.languages),
        detector: createDetector(), mic: null, recognition: null, stop: new AbortController(), timer: null, closing: false, why: '',
        before: [], onset: 0, count: 0, sentence: null, tail: Promise.resolve(), failures: 0, openMs: 0, quietMs: 0,
        room: 0, sound: silence(), noise: silence(), gapMs: 0, used: nothingUsed(),
        ear: null, speaker: null, to: 'everyone', saved: null, working: false, unsorted: new Map(), unknown: false,
        // Of `before`: how many frames it may hold beyond the usual, and how many of its first are also in the sentence
        // before, whose end is `under`.
        spare: 0, shared: 0, under: null
      };
      try {
        // Before anything is waited for, so that a newer choice, which may come any moment, is not undone. The speaker
        // model loads while the microphone opens.
        heed(s, message.lock);
        // Nothing here can show Chrome's prompt, so a missing grant is the worker's to get.
        // A microphone outside the browser asks by itself as it opens, however long the user takes.
        const state = await deps.permission();
        if (s !== session) return;
        if (state === 'asks') say(s, 'asking');
        else if (state !== 'granted') { fail(s, 'denied', state); return; }
        if (s.engine.engine === 'browser') { recognize(s); return; }
        const mic = await deps.openMic((frame) => onFrame(s, frame), () => close(s, 'mic_lost'));
        if (s !== session) { mic.close(); return; }
        s.mic = mic;
        say(s, 'open');
      } catch (error) {
        fail(s, WHY[error && error.name] || 'failed');
      }
    }

    // --- Learning the user's voice ---

    function unlearn(why, detail) {
      const l = lesson;
      if (!l) return;
      lesson = null;
      if (l.cancelStill) l.cancelStill();
      if (l.mic) l.mic.close();
      if (l.learner) l.learner.close();
      if (l.speaker) l.speaker.close();
      if (why) deps.send(Object.assign({ type: 'unlearnt', id: l.id, why }, detail));
    }

    async function learn(message) {
      if (session) { const old = session; session = null; release(old); }
      unlearn('ended');
      const l = lesson = { id: message.id, mic: null, learner: null, speaker: null, ms: 0, told: 0, cancelStill: null };
      if (!deps.lock) { unlearn('broken'); return; }
      // The worker sleeps when nothing is said to it for half a minute.
      const tell = () => {
        if (l !== lesson) return;
        if (l.cancelStill) l.cancelStill();
        l.told = l.ms;
        deps.send({ type: 'learning', id: l.id, ms: l.ms, of: deps.lock.savedMs });
        l.cancelStill = later(LIMITS.stillMs, tell);
      };
      try {
        const state = await deps.permission();
        if (l !== lesson) return;
        if (state !== 'granted') { unlearn('denied', { state }); return; }
        l.speaker = deps.lock.speaker();
        l.speaker.warm();
        const mic = await deps.openMic((frame) => { if (l === lesson && l.learner) l.learner.frame(frame); }, () => { if (l === lesson) unlearn('mic_lost'); });
        if (l !== lesson) { mic.close(); return; }
        l.mic = mic;
        tell();
        l.learner = deps.lock.createLearner({
          detector: createDetector(), ear: LIMITS, ask: l.speaker.ask, later,
          show: {
            learnt(ms) {
              l.ms = ms;
              if (ms - l.told >= LIMITS.toldMs || (ms >= deps.lock.savedMs && l.told < ms)) tell();
            },
            done(print) {
              if (l !== lesson) return;
              if (print) deps.send({ type: 'learnt', id: l.id, print: Array.from(print) });
              unlearn(print ? '' : 'mixed');
            },
            broken: () => unlearn('broken')
          }
        });
      } catch (error) {
        if (l === lesson) unlearn(WHY[error && error.name] || 'failed');
      }
    }

    function handle(message) {
      if (!message || typeof message !== 'object') return;
      if (message.type === 'start') { start(message); return; }
      if (message.type === 'learn') { learn(message); return; }
      if (lesson && lesson.id === message.id) { if (message.type === 'cancel') unlearn(''); return; }
      const mine = session && session.id === message.id ? session : null;
      if (message.type === 'still') { deps.send({ type: mine ? 'here' : 'closed', id: message.id, ...(mine ? {} : { why: 'gone' }) }); return; }
      if (!mine) return;
      if (message.type === 'finish') finish(mine, 'done');
      else if (message.type === 'cancel') { release(mine); session = null; }
      else if (message.type === 'lock') heed(mine, message);
      else if (message.type === 'everyone') { if (mine.ear) mine.ear.open(); }
      else if (message.type === 'sorted') sorted(mine, message.n, message.ignored === true);
      else if (message.type === 'working') mine.working = message.on === true;
    }

    return { handle, busy: () => !!(session || lesson) };
  }

  // ---------------------------------------------------------------------------
  // In the offscreen document
  // ---------------------------------------------------------------------------

  async function openMic(onFrame, onLost) {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    let context = null;
    const close = () => {
      for (const track of stream.getTracks()) { track.onended = null; track.stop(); }
      if (context && context.state !== 'closed') context.close().catch(() => {});
    };
    try {
      context = new AudioContext({ sampleRate: T.SAMPLE_RATE });
      await context.audioWorklet.addModule(chrome.runtime.getURL('offscreen/voice-worklet.js'));
      const frames = new AudioWorkletNode(context, 'fsb-voice-frames', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
      frames.port.onmessage = (event) => onFrame(event.data);
      context.createMediaStreamSource(stream).connect(frames);
      frames.connect(context.destination);   // it writes nothing there; unconnected nodes may not run
      context.resume().catch(() => {});
    } catch (error) {
      close();
      throw error;
    }
    for (const track of stream.getTracks()) track.onended = onLost;
    return { close };
  }

  function recognize(on) {
    const Recognition = root.SpeechRecognition || root.webkitSpeechRecognition;
    if (!Recognition) return null;
    const recognition = new Recognition();
    let over = false;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-US';
    recognition.onstart = () => on.start();
    recognition.onspeechend = () => on.pause();
    recognition.onresult = (event) => {
      let final = '';
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const text = event.results[i][0].transcript;
        if (event.results[i].isFinal) final += text; else interim += text;
      }
      if (!over) on.result(final, interim);
    };
    // 'no-speech' and 'aborted' are followed by an end like any other.
    recognition.onerror = (event) => { if (!over && event.error !== 'no-speech' && event.error !== 'aborted') { over = true; on.error(event.error); } };
    recognition.onend = () => { if (!over) { over = true; on.end(); } };
    recognition.start();
    return {
      stop: () => recognition.stop(),
      abort: () => { over = true; recognition.abort(); }
    };
  }

  async function permission() {
    try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch (_error) { return 'granted'; }   // the call itself will tell
  }

  /** What tells voices apart in this page, or null. Safari's worker and the website's assistant load none of it. */
  function lockOf({ FsbVoiceLock: Lock, FsbVoiceLearner: Learner, FsbVoiceSpeaker: Speaker }) {
    return Lock && Learner && Speaker ? {
      createEar: Lock.createEar, drops: Lock.drops, piece: Lock.LIMITS.piece,
      createLearner: Learner.createLearner, savedMs: Learner.LIMITS.savedMs,
      speaker: () => Speaker.createSpeaker(), clock: () => performance.now()
    } : null;
  }

  /** Answers the worker's port, and opens one of its own when that has gone. */
  function install(runtime) {
    let port = null;
    let host = null;

    function adopt(next) {
      const old = port;
      port = next;
      if (old && old !== next) { try { old.disconnect(); } catch (_error) { /* gone */ } }
      next.onMessage.addListener((message) => { if (port === next) host.handle(message); });
      next.onDisconnect.addListener(() => { void runtime.lastError; if (port === next) port = null; });
    }

    function send(message) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (!port) adopt(runtime.connect({ name: PORT }));
        try { port.postMessage(message); return; } catch (_error) { port = null; }   // it closed this moment
      }
    }

    host = createHost({
      send, permission, openMic, recognize,
      transcribe: T.transcribe,
      lock: lockOf(root),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (id) => clearTimeout(id)
    });
    runtime.onConnect.addListener((next) => {
      if (!next || next.name !== PORT) return;
      // Only this extension's own worker may ask: a page's frame has a tab.
      if (!next.sender || next.sender.id !== runtime.id || next.sender.tab) { try { next.disconnect(); } catch (_error) { /* closed */ } return; }
      adopt(next);
    });
    return host;
  }

  // ---------------------------------------------------------------------------
  // In the worker (Safari)
  // ---------------------------------------------------------------------------

  /**
   * The host in the worker itself, for a browser without an offscreen document.
   * It hears through a microphone that is not the browser's, and talks to
   * utils/voice-session.js over a pair of ports in the same worker
   * (utils/port-pair.js): link(port) takes the host's end of a new pair.
   *
   * It has the engines that need no page: the user's own key and the free
   * trial. The session offers no other (utils/voice-session.js, without).
   *
   * @param {Object} deps
   *   status()                  resolves to { permission }: 'undetermined' until the user was asked
   *   open(onFrame, onLost)     the microphone: resolves to { close() }, or rejects with an
   *                             error whose name is one of WHY's (utils/native-mic.js)
   *   transcribe, setTimer, clearTimer   for tests
   */
  function inWorker(deps) {
    let port = null;
    const host = createHost({
      send(message) {
        if (!port) return;
        try { port.postMessage(message); } catch (_error) { port = null; }   // it closed this moment
      },
      // The owner of the microphone asks the user as it opens, and says no there too.
      permission: async () => {
        let state = null;
        try { state = await deps.status(); } catch (_error) { state = null; }
        return state && state.permission === 'undetermined' ? 'asks' : 'granted';
      },
      openMic: deps.open,
      recognize: () => null,
      transcribe: deps.transcribe || T.transcribe,
      setTimer: deps.setTimer || ((fn, ms) => setTimeout(fn, ms)),
      clearTimer: deps.clearTimer || ((id) => clearTimeout(id))
    });

    /** The host's end of a new pair. What it says from now on goes there. */
    function link(next) {
      const old = port;
      port = next;
      if (old && old !== next) { try { old.disconnect(); } catch (_error) { /* gone */ } }
      next.onMessage.addListener((message) => { if (port === next) host.handle(message); });
      next.onDisconnect.addListener(() => { if (port === next) port = null; });
    }

    return { link, busy: host.busy };
  }

  const api = Object.freeze({ PORT, FRAME_MS, LIMITS, createDetector, createHost, lockOf, install, inWorker });
  root.FsbVoiceHost = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  // Only the offscreen document answers a runtime port. Safari's worker loads
  // this file too, and joins the host to its session itself (background.js).
  else if (typeof document !== 'undefined' && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onConnect && chrome.runtime.id) install(chrome.runtime);
})(typeof globalThis !== 'undefined' ? globalThis : this);
