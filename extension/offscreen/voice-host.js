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
 * the engine the worker names: the user's own key, FSB's hosted transcription,
 * or the browser's speech recognition. Nothing is sent while nobody speaks.
 * What the words mean is the worker's business (utils/voice-session.js).
 *
 * A voice is told from a noise by its pitch. Breath, keys and fans have none,
 * however loud they are, and neither has a whisper, which is not heard.
 *
 * The two talk over a port named fsb-voice that either side may open. The
 * worker sleeps while nobody speaks: the next word opens a new port and wakes
 * it. The key comes with the start message and stays in memory for that
 * session.
 *
 *   from the worker: start { id, mode, engine, languages }, finish { id }, cancel { id }, still { id }
 *   to the worker, each with the session's id:
 *     asking                        the microphone's owner asks the user first (macOS, in Safari)
 *     open                          the microphone is on
 *     failed { why, state }         it could not be opened
 *     speech { on, n }              the user began sentence n, or stopped speaking
 *     words { n, text, count }      sentence n so far, as two transcripts agree
 *     final { n, text, failed, sound }   sentence n, finished; sound: its numbers, for the log
 *     noise { count, ms, ... }      what was heard since the last message and was no speech
 *     hosted { reply }              FSB's server answered a clip
 *     refused { service, model, reason }   the key or the model is no good
 *     idle                          nobody has spoken for five minutes
 *     here                          the answer to still
 *     closed { why, reason }        the microphone is off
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

  const hundredths = (value) => Math.round(value * 100) / 100;
  const PASSING = ['timeout', 'network', 'unavailable'];

  /**
   * @param {Object} deps
   *   send(message)            to the worker
   *   permission()             'granted', 'prompt' or 'denied'; or 'asks' where
   *                            openMic itself asks the user, and waits for the answer
   *   openMic(onFrame, onLost) resolves to { record(options), close() }
   *   recognize(on)            the browser's recognition: { stop(), abort() }, or null without one
   *   transcribe(request)      FsbVoiceTranscribe.transcribe
   *   hosted(request)          FsbTranscription.transcribe
   *   minClipMs                shorter clips are not worth sending to the server
   *   setTimer, clearTimer
   */
  function createHost(deps) {
    let session = null;

    const say = (s, type, detail) => { if (s === session) deps.send(Object.assign({ type, id: s.id }, detail)); };

    function release(s) {
      clearTimer(s);
      s.stop.abort();
      if (s.mic) { s.mic.close(); s.mic = null; }
      if (s.recognition) { s.recognition.abort(); s.recognition = null; }
      if (s.sentence && s.sentence.call) s.sentence.call.abort();
      s.sentence = null;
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

    // --- The user's own key: sentence by sentence ---

    function begin(s) {
      reportNoise(s);
      s.sound = silence();
      s.sentence = {
        n: (s.count += 1), pieces: [], heard: '', frames: s.before.slice(), fresh: s.onset, silentMs: 0,
        ms: s.onset, loudMs: s.onset, loudSinceMs: 0, pitchedMs: s.onset, voicedMs: s.onset,
        sinceMs: 0, peak: 0, agreement: T.createAgreement(), call: null
      };
      s.before = [];
      s.onset = 0;
      say(s, 'speech', { on: true, n: s.count });
    }

    async function request(s, frames, timeoutMs, signal) {
      const reply = await deps.transcribe({
        service: s.engine.engine, model: s.engine.model, key: s.engine.key, samples: join(frames), rate: T.SAMPLE_RATE, timeoutMs, signal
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
      say(s, 'refused', { service: s.engine.engine, model: s.engine.model, reason: reply.reason });
      close(s, 'refused', reply.reason);
      return true;
    }

    // Why a reply holds nothing the user said, or ''.
    const silent = (s, reply, clip) => T.silenceReason(reply.text, Object.assign({}, clip, {
      noSpeech: reply.noSpeech, logprob: reply.logprob, language: reply.language, languages: Array.from(s.languages)
    }));
    const soFar = (sentence) => sentence.pieces.reduce(T.join, '');
    const clipOf = (sentence) => ({ seconds: sentence.voicedMs / 1000, quiet: sentence.peak < 15 });
    const hasVoice = ({ pitchedMs, loudMs }) => pitchedMs >= LIMITS.minVoiceMs && pitchedMs >= loudMs * LIMITS.minVoiceShare;
    // The numbers of a sentence, for the log. No word is among them.
    const soundOf = (s, sentence) => ({
      ms: sentence.ms, loudMs: sentence.loudMs, pitchedMs: sentence.pitchedMs, peak: Math.round(sentence.peak), room: Math.round(s.room)
    });

    // The sentence so far, sent again.
    function partial(s, sentence) {
      const call = new AbortController();
      sentence.call = call;
      sentence.sinceMs = 0;
      sentence.fresh = 0;
      const frames = sentence.frames;
      request(s, frames, T.PARTIAL_TIMEOUT_MS, call.signal).then((reply) => {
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

    async function settle(s, heard, frames, clip) {
      let reply = await request(s, frames, T.FINAL_TIMEOUT_MS, s.stop.signal);
      if (!reply.ok && PASSING.includes(reply.reason)) reply = await request(s, frames, T.FINAL_TIMEOUT_MS, s.stop.signal);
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
      const frames = extra && last ? sentence.frames.slice(0, -extra) : sentence.frames;
      const { heard } = sentence;
      const clip = clipOf(sentence);
      const sound = soundOf(s, sentence);
      const place = sentence.pieces.push(heard) - 1;   // until its own transcript is there
      sentence.frames = [];
      sentence.heard = '';
      sentence.agreement = T.createAgreement();
      s.tail = s.tail.then(async () => {
        if (s !== session) return;
        const done = await settle(s, heard, frames, clip);
        if (!done) return;
        sentence.pieces[place] = done.text;
        if (!last) return;
        say(s, 'final', Object.assign({ n: sentence.n, text: soFar(sentence), sound: Object.assign(sound, done.scores) }, done.failed ? { failed: done.failed } : {}, takeUsed(s)));
        if (s.failures >= LIMITS.failures) close(s, 'failing', done.failed);
      });
    }

    function end(s) {
      const sentence = s.sentence;
      s.sentence = null;
      s.quietMs = 0;
      say(s, 'speech', { on: false });
      if (!hasVoice(sentence)) {
        if (sentence.call) sentence.call.abort();
        sentence.call = null;
        const sound = Object.assign(soundOf(s, sentence), { dropped: 'no_voice' });
        // What was agreed on, if anything, is still a sentence.
        s.tail = s.tail.then(() => say(s, 'final', Object.assign({ n: sentence.n, text: soFar(sentence), sound }, takeUsed(s))));
        return;
      }
      finishPiece(s, sentence, true);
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
        if (s.before.length > LIMITS.prerollMs / FRAME_MS) s.before.shift();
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
      s.pitchedMs = Math.max(s.pitchedMs, sentence.pitchedMs);
      if (s.engine.engine === 'fsb') {   // one clip a press: the recorder has the sound
        if (sentence.silentMs >= LIMITS.endMs) { s.sentence = null; s.quietMs = sentence.silentMs; say(s, 'speech', { on: false }); }
        return;
      }
      sentence.frames.push(frame);
      const endMs = sentence.heard && T.endsSentence(sentence.heard) ? LIMITS.endAfterStopMs : LIMITS.endMs;
      if (sentence.silentMs >= endMs) { end(s); return; }
      if (sentence.frames.length * FRAME_MS >= LIMITS.cutMs) { finishPiece(s, sentence, false); sentence.sinceMs = 0; return; }
      if (!sentence.call && sentence.sinceMs >= LIMITS.partialEveryMs && sentence.fresh >= LIMITS.minVoiceMs && hasVoice(sentence)) partial(s, sentence);
      if (s.mode !== 'continuous' && s.openMs >= LIMITS.dictationMs) finish(s, 'limit');
    }

    /** The user is done, or the time is up: the words that are left, then the end. */
    function finish(s, why) {
      if (s !== session || s.closing) return;
      s.closing = true;
      s.why = why;
      clearTimer(s);
      if (s.recognition) { s.recognition.stop(); return; }   // its end event closes the session
      if (s.recorder) { finishClip(s, why); return; }
      if (s.sentence) end(s);
      if (s.mic) { s.mic.close(); s.mic = null; }
      s.tail.then(() => close(s, why));
    }

    // --- FSB's hosted transcription: one clip a press ---

    async function finishClip(s, why) {
      if (s.sentence) say(s, 'speech', { on: false });
      const audio = await s.recorder.stop();
      if (s !== session) return;
      if (s.mic) { s.mic.close(); s.mic = null; }
      if (audio && s.openMs >= deps.minClipMs && s.pitchedMs >= LIMITS.minVoiceMs) {
        const reply = await deps.hosted({ voiceId: s.engine.voiceId, audio, signal: s.stop.signal });
        say(s, 'hosted', { reply });
      }
      close(s, why);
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
      const s = session = {
        id: message.id, mode: message.mode, engine: message.engine, languages: new Set(message.languages),
        detector: createDetector(), mic: null, recorder: null, recognition: null, stop: new AbortController(), timer: null, closing: false, why: '',
        before: [], onset: 0, count: 0, sentence: null, tail: Promise.resolve(), failures: 0, openMs: 0, quietMs: 0, pitchedMs: 0,
        room: 0, sound: silence(), noise: silence(), gapMs: 0, used: nothingUsed()
      };
      try {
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
        if (s.engine.engine === 'fsb') {
          s.recorder = mic.record();
          if (s.engine.maxSeconds > 0) s.timer = deps.setTimer(() => finish(s, 'limit'), s.engine.maxSeconds * 1000);
        }
        say(s, 'open');
      } catch (error) {
        fail(s, WHY[error && error.name] || 'failed');
      }
    }

    function handle(message) {
      if (!message || typeof message !== 'object') return;
      if (message.type === 'start') { start(message); return; }
      const mine = session && session.id === message.id ? session : null;
      if (message.type === 'still') { deps.send({ type: mine ? 'here' : 'closed', id: message.id, ...(mine ? {} : { why: 'gone' }) }); return; }
      if (!mine) return;
      if (message.type === 'finish') finish(mine, 'done');
      else if (message.type === 'cancel') { release(mine); session = null; }
    }

    return { handle, busy: () => !!session };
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
    return { close, record: () => record(stream) };
  }

  // One clip in a container FSB's server takes.
  function record(stream) {
    const F = root.FsbTranscription;
    const mimeType = Object.keys(F.CONTRACT.AUDIO_TYPES).find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: F.RECORDING_BITS_PER_SECOND });
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
    const stopped = new Promise((resolve) => { recorder.onstop = resolve; recorder.onerror = resolve; });
    recorder.start(250);
    return {
      async stop() {
        if (recorder.state !== 'inactive') { recorder.stop(); await stopped; }
        return chunks.length ? new Blob(chunks, { type: mimeType }) : null;
      }
    };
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
      hosted: (request) => root.FsbTranscription.transcribe(request),
      minClipMs: root.FsbTranscription.CONTRACT.MIN_CLIP_MS,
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
   * It has the engines that need neither a page nor a recorded clip: the
   * user's own key. The session offers no other (utils/voice-session.js, without).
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
      hosted: async () => null,
      minClipMs: Infinity,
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

  const api = Object.freeze({ PORT, FRAME_MS, LIMITS, createDetector, createHost, install, inWorker });
  root.FsbVoiceHost = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  // Only the offscreen document answers a runtime port. Safari's worker loads
  // this file too, and joins the host to its session itself (background.js).
  else if (typeof document !== 'undefined' && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onConnect && chrome.runtime.id) install(chrome.runtime);
})(typeof globalThis !== 'undefined' ? globalThis : this);
