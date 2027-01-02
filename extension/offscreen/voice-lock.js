/**
 * The voice lock: whose words voice input hears. It runs in the offscreen
 * document beside the microphone (voice-host.js, which is handed it), and asks
 * the speaker model (voice-speaker.js) how alike two voices are.
 *
 *   starter   whoever starts a talk. Their first sentence teaches the voice,
 *             which is kept in memory and gone when the talk ends;
 *   me        the voice the user saved in the Control Panel, and nobody else.
 *
 * It is a filter and no proof of who speaks: a recording of the voice passes.
 *
 * The rules and their numbers are the phone's (VoiceLock.kt and LockedEar.kt
 * under android/). tests/voice-lock-parity.test.js holds the two together, so
 * a change here is a change there.
 *
 * One global: FsbVoiceLock (also module.exports for tests).
 */
(function initVoiceLock(root) {
  'use strict';

  const RATE = 16000;
  const FRAME_MS = 20;
  const FRAME = RATE * FRAME_MS / 1000;
  const PER_MS = RATE / 1000;

  /**
   * A score is how alike two signatures are: 1 for the same, about 0 for two
   * strangers. The numbers come from 28 recorded meetings, heard once close to
   * the mouth and once from the middle of the table. With them, after a first
   * command of about a second, the lock ignored 5 to 7 in 100 of the next
   * twelve sentences of whoever gave it, and 3 in 4 of everybody else's.
   */
  const LIMITS = Object.freeze({
    piece: RATE * 3 / 2,     // the model is asked about 1.5 s of sound at a time,
    hop: RATE * 3 / 4,       // and about the next 1.5 s from 0.75 s later on
    rest: RATE * 3 / 10,     // one more piece ends with the sentence when 0.3 s of it are in no piece yet

    // A sentence is heard from here on; a short one, which tells too little of
    // who spoke, from less; and any from less still until startMs are learnt.
    heard: 0.30,
    heardShort: 0.25,
    heardEarly: 0.20,
    shortMs: 1000,
    // With a saved voice any sentence is heard from here on. In the meetings,
    // with 20 s of a voice saved from another meeting, that let 93 to 98 in 100
    // of its owner's sentences of 1 to 4 s through, and 2 to 5 of anybody else's.
    // Two hops in a row below it are cut out of a sentence that is heard, when
    // all of them together are below `clear`: whoever talks on after the owner
    // is not carried by the owner's score.
    heardSaved: 0.40,

    // Two hops in a row are clearly somebody else when each is below `strange`
    // and all of them together are below `strangeMean`.
    strange: 0.25,
    strangeMean: 0.20,
    // What is left of a sentence after a cut is heard from here on, and so are
    // two hops in a row of one that is too unlike as a whole. A sentence that is
    // still being spoken shows from here on.
    clear: 0.35,

    firstMs: 600,            // a sentence with this much voice is enough to know whom to listen to
    startMs: 3000,           // from here on the voice is well known
    mostMs: 60000,           // and no more than this is learnt
    agree: 0.25,             // the pieces of a sentence that teaches match each other at least so well: two voices do not
    join: 0.35,              // until the voice is well known, the next sentence is added from here on
    sure: 0.45,              // then a piece goes on teaching from here on

    lateMs: 1000,            // the model answers within this, or the sentence goes on without it
    failures: 3,             // so many checks in a row without an answer end the lock for this talk
    parkMs: 5000             // a verdict waits this long for the sentence before it to be sorted
  });

  /** How alike two signatures of length 1 are. */
  function alike(one, other) {
    let sum = 0;
    for (let i = 0; i < one.length; i += 1) sum += one[i] * other[i];
    return sum;
  }

  /** `values` at length 1, or null when they are no direction at all. */
  function unit(values) {
    let sum = 0;
    for (let i = 0; i < values.length; i += 1) sum += values[i] * values[i];
    const length = Math.sqrt(sum);
    if (!Number.isFinite(length) || length < 1e-6) return null;
    return Float32Array.from(values, (value) => value / length);
  }

  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

  /** From which score on a sentence is heard, compared with a voice as it is known. */
  function bar(known, short) {
    if (known.saved) return LIMITS.heardSaved;
    if (known.ms < LIMITS.startMs) return LIMITS.heardEarly;
    return short ? LIMITS.heardShort : LIMITS.heard;
  }

  // ---- what of a sentence is a voice's ----------------------------------------------

  /** Each hop's score: the mean of the pieces that cover it. `before`: hops of the part before. */
  function scores(voice, pieces, before, end) {
    const likeness = pieces.map((piece) => alike(voice, piece.print));
    const mean = average(likeness);
    return Array.from({ length: before + Math.max(1, Math.ceil(end / LIMITS.hop)) }, (_, hop) => {
      const from = (hop - before) * LIMITS.hop;
      const to = Math.min(from + LIMITS.hop, end);
      let sum = 0;
      let shared = 0;
      pieces.forEach((piece, i) => {
        const share = Math.min(to, piece.to) - Math.max(from, piece.from);
        if (share <= 0) return;
        sum += likeness[i] * share;
        shared += share;
      });
      return shared > 0 ? sum / shared : mean;
    });
  }

  /** Two hops or more in a row that all `match`, as lists of hops. */
  function runs(hops, match) {
    const found = [];
    let run = [];
    for (let hop = 0; hop <= hops.length; hop += 1) {
      if (hop < hops.length && match(hops[hop])) { run.push(hop); continue; }
      if (run.length >= 2) found.push(run);
      run = [];
    }
    return found;
  }

  /**
   * What of a part of a sentence, `end` samples long, is `voice`'s. Before it
   * lie `lead` samples of the part before, which are judged with it and never
   * heard again. `least`: from which score on it is heard.
   *
   * What is clearly somebody else's is cut out first, so that a command is not
   * lost to who talks on after it. With a `saved` voice each stretch of it has to
   * be alike too.
   *
   * { keep      what is heard, in order, as [from, to) in samples. Empty: nobody it knows spoke
   *   score     how alike what is heard is to the voice, or, with nothing heard, how alike all of it is
   *   strangeEnd   it ends with a piece or more of somebody else
   *   clearTo   up to here somebody spoke who clearly is the voice, in samples }
   */
  function judge(voice, pieces, lead, end, least, saved = false) {
    const before = Math.floor(lead / LIMITS.hop);
    const hops = scores(voice, pieces, before, end);
    const kept = hops.map(() => true);
    const of = (run) => average(run.map((hop) => hops[hop]));
    const set = (run, value) => { for (const hop of run) kept[hop] = value; };
    const own = hops.map((_, hop) => hop).slice(before);
    const mine = () => own.filter((hop) => kept[hop]);

    const strange = runs(hops, (score) => score < LIMITS.strange).filter((run) => of(run) < LIMITS.strangeMean);
    for (const run of strange) set(run, false);
    const clear = Math.max(least, LIMITS.clear);
    if (!mine().length || of(mine()) < (strange.length ? clear : least)) {
      kept.fill(false);
      for (const run of runs(hops, (score) => score >= clear)) set(run, true);
    } else if (saved) {
      for (const run of runs(hops, (score) => score < least)) if (of(run) < LIMITS.clear) set(run, false);
    }

    const heard = mine();
    const keep = [];
    for (const hop of heard) {
      const from = (hop - before) * LIMITS.hop;
      const to = Math.min(from + LIMITS.hop, end);
      const last = keep[keep.length - 1];
      if (last && last[1] === from) last[1] = to;
      else keep.push([from, to]);
    }
    const clearly = hops.reduce((last, score, hop) => (score >= clear ? hop : last), -1);
    return {
      keep,
      score: of(heard.length ? heard : own),
      strangeEnd: strange.some((run) => run[run.length - 1] === hops.length - 1),
      clearTo: Math.min(end, Math.max(0, (clearly - before + 1) * LIMITS.hop))
    };
  }

  // ---- the voice of a talk ------------------------------------------------------------

  /**
   * The voice a talk belongs to: of whoever starts it. Their first sentence
   * teaches it, and the next ones make it surer. It holds no sound, runs no model
   * and knows no time.
   */
  function createLock() {
    let sum = null;
    let learntMs = 0;
    let turn = 0;
    const unsorted = new Map();   // what the first sentences taught, each until it is sorted

    /** { print, ms, turn }: the voice as it is known now, or null before a sentence taught it one. */
    function voice() {
      const print = sum && unit(sum);
      return print ? { print, ms: learntMs, turn, saved: false } : null;
    }

    function clear() {
      if (sum) sum.fill(0);
      sum = null;
      learntMs = 0;
    }

    function forget() {
      clear();
      turn += 1;
    }

    /** How much of `ms` it still had room for. */
    function add(print, ms) {
      const share = Math.min(ms, LIMITS.mostMs - learntMs);
      if (share <= 0) return 0;
      if (!sum) sum = new Float32Array(print.length);
      for (let i = 0; i < sum.length; i += 1) sum[i] += print[i] * share / 1000;
      learntMs += share;
      return share;
    }

    const agree = (prints) => prints.every((one, a) => prints.slice(0, a).every((other) => alike(one, other) >= LIMITS.agree));

    return {
      voice,
      /** Whether `known` is still the voice of this talk, and what taught it was not taken back. */
      holds: (known) => known.turn === turn,
      /** Nothing that taught the voice is sorted yet, so all of it may still be taken back. */
      unsure: () => learntMs > 0 && learntMs === Array.from(unsorted.values()).reduce((ms, taught) => ms + taught.ms, 0),

      /**
       * Sentence `n` was heard, with `voiceMs` of voice in it, and teaches at
       * once: whoever speaks right after the first command is to be told from who
       * gave it.
       */
      heard(n, prints, voiceMs) {
        if (!prints.length) return;
        const known = voice();
        if (known && known.ms >= LIMITS.startMs) {
          // What grows on a voice that is taken back later would stay, and with it a video's.
          if (unsorted.size) return;
          for (const print of prints) {
            const now = voice();
            if (now && alike(now.print, print) >= LIMITS.sure) add(print, LIMITS.hop / PER_MS);
          }
          return;
        }
        if (voiceMs < LIMITS.firstMs || !agree(prints)) return;
        if (known && average(prints.map((print) => alike(known.print, print))) < LIMITS.join) return;
        const mean = Float32Array.from(prints[0], (_, i) => average(prints.map((print) => print[i])));
        unsorted.set(n, { print: mean, ms: add(mean, voiceMs) });
      },

      /**
       * What sentence `n` came to. One that was `ignored` takes back what it
       * taught: a video that says nothing FSB should do, a noise without a word
       * in it, or what nobody could write down, which may have been either.
       */
      sorted(n, ignored) {
        const taught = unsorted.get(n);
        if (!taught) return;
        unsorted.delete(n);
        if (!ignored) return;
        learntMs -= taught.ms;
        if (learntMs <= 0) { forget(); return; }
        for (let i = 0; i < sum.length; i += 1) sum[i] -= taught.print[i] * taught.ms / 1000;
      },

      /**
       * Forgets the voice. A sentence that began before is then compared with
       * nobody, and lets whoever spoke it be heard. If it `stands`, what it began
       * with still tells who spoke.
       */
      wipe(stands = false) {
        if (stands) clear(); else forget();
        unsorted.clear();
      }
    };
  }

  // ---- the lock of one talk --------------------------------------------------------------

  /**
   * What the lock makes of a part of a sentence, by name:
   *   heard      the voice it knows
   *   learning   no voice is known yet, so everybody is heard
   *   open       the user let everybody be heard
   *   failed     the model gave no answer: everybody is heard
   *   short      too short to tell, and unlike the voice it knows: it can stop a task, and nothing else
   *   other      somebody else. No more of it is sent, but what passed for the voice it knows while it was being spoken was sent already
   *   unsure     only the saved voice is to be heard, and the model gave no answer, or no voice is saved. Nobody is heard
   */
  const drops = (heed) => heed === 'other' || heed === 'unsure';

  /**
   * It has each sentence compared with the voice the talk belongs to while it is
   * being spoken, and says what of it is heard.
   *
   * Nothing waits for the model for longer than lateMs. Where it does not answer,
   * the sentence is heard: a lock that fails must not take the user's voice away.
   * With the saved voice it is the other way round: what is not known to be the
   * user's is never heard, and nothing but the setting ends that.
   *
   * @param {Object} deps
   *   whom()           'me', 'starter' or 'everyone': whom the user wants heard. Asked as each sentence begins
   *   saved()          { print, ms, saved: true }, or null when there is no saved voice to be had
   *   ask(piece, done) the speaker model: done(print) with a signature of length 1, or null
   *   later(ms, then)  returns a function that cancels it
   *   working()        whether a task works, so that there is something to stop
   *   clock()          in milliseconds
   *   tailMs           the silence that is sent along with the last word
   *   show             unknown(on): whoever speaks is not known to be the voice of this talk, or
   *                    somebody else speaks now, or no more. failed(): the model gave no answer
   */
  function createEar({ whom, saved, ask, later, working, clock, tailMs, show }) {
    const lock = createLock();
    let off = false;        // the user let everybody be heard, or the model failed too often: until the talk ends
    let closed = false;     // the talk is over, and a check that is still under way says nothing
    let failures = 0;
    let parked = null;      // the verdict on somebody who sounds like another, until the voice it was compared with is sorted

    // Not at once: whoever says how a sentence was sorted is not done with it yet.
    function resume() {
      if (!parked) return;
      const { verdict, cancel } = parked;
      parked = null;
      cancel();
      later(0, verdict);
    }

    // The sentence before is sorted by the worker, which may have gone to sleep.
    function park(verdict) {
      parked = { verdict, cancel: later(LIMITS.parkMs, () => { parked = null; verdict(); }) };
    }

    /** A part of a sentence was judged, or failed to be. Too many of those let everybody be heard, but not where only `mine` is wanted. */
    function counted(failed, mine) {
      if (!mine) {
        failures = failed ? failures + 1 : 0;
        if (failures >= LIMITS.failures) off = true;
      }
      if (failed) show.failed();
    }

    /**
     * One sentence, whose `frames` grow while it is spoken. That of a video can
     * last for minutes, so each part of it is compared with the voice that is
     * known as the part begins. `mine`: only the saved voice is heard in all of it.
     */
    function createSentence(n, firstFrames, leadMs, mine) {
      const owner = mine ? saved() : null;
      let hidden = false;    // the pill shows nothing of whoever speaks
      let acted = false;
      let ended = false;
      const taught = [];
      let taughtMs = 0;
      let ms = 0;
      let known = false;     // something of it was heard in the parts before, as far as is known yet
      let unsure = false;    // of a part before nobody can say whose it was
      let part = createPart(firstFrames, new Float32Array(0));

      // Whether somebody else is ignored in the part at hand.
      const acts = () => mine || (!!part.voice() && !off && !part.failed());
      // Only the saved voice is to be heard, and whether it spoke is not known of any part so far: all of it is dropped.
      const blind = () => mine && !known && (!owner || part.failed()) && !(part.judged && part.judged.keep.length);
      // Only the saved voice is to be heard, and of some of it nobody can say whose it was. Nothing comes of it, so nothing shows.
      const lost = () => mine && (unsure || part.failed());

      function hide(now) {
        if (now === hidden) return;
        hidden = now;
        show.unknown(now);
      }

      // Nobody is known as somebody begins to speak, and once everybody is heard, nobody is hidden.
      function watch() {
        if (lost()) { hide(true); return; }
        if (acts() === acted) return;
        acted = !acted;
        hide(acted);
      }

      // The pill moves once some of it is the voice the lock knows, for as long as that one speaks.
      function judged() {
        if (acts() && !ended) hide(lost() || !part.passed.length || part.quiet());
      }

      // Nobody speaks it any more.
      function drop() {
        ended = true;
        hide(false);
      }

      const voiceIn = (soundMs) => soundMs - leadMs - tailMs;

      /** A part that is over after `samples`. */
      function close(done, samples, last) {
        const at = clock();
        done.close(samples);
        ms += samples / PER_MS;

        function judgement() {
          const pieces = done.pieces();
          const voice = done.voice();
          if (off && !mine) return { heed: 'open', score: null, keep: null };
          // The user's last word was the last of the part before, and this one is empty.
          if (samples === 0) return { heed: 'other', score: null, keep: [] };
          const short = voiceIn(ms) < LIMITS.shortMs;
          const failed = done.failed() || !pieces.length;
          if (mine && (failed || !voice)) return short && working() ? { heed: 'short', score: null, keep: null } : { heed: 'unsure', score: null, keep: [] };
          if (failed) return { heed: 'failed', score: null, keep: null };
          if (!voice) return { heed: 'learning', score: null, keep: null };
          const { keep, score } = judge(voice.print, pieces, done.lead.length, samples, bar(voice, short), voice.saved);
          if (keep.length) return { heed: 'heard', score, keep };
          return short && working() ? { heed: 'short', score, keep: null } : { heed: 'other', score, keep: [] };
        }

        // The voice was heard from beginning to end, with nobody else cut out.
        const whole = ({ heed, keep }) => heed === 'heard' && keep.length === 1 && keep[0][0] === 0 && keep[0][1] === samples;

        function decide(told, then) {
          if (told.heed === 'unsure') unsure = true;
          // Where somebody else was cut out, the pieces beside that hold both voices, and would teach both.
          if (told.heed === 'learning' || whole(told)) {
            taught.push(...done.prints());
            taughtMs += samples / PER_MS;
          }
          // Each part counts: the sentence of a video that never pauses has no last one.
          if (told.heed !== 'open' && samples > 0) counted(done.failed() || (mine && !owner), mine);
          if (last && !off && !mine) lock.heard(n, taught, voiceIn(taughtMs));
          then(told);
        }

        /** Says what is heard of it, once the model has answered or its time is up: { heed, score, keep }. keep null: all of it. */
        function verdict(then) {
          done.settled(at, () => {
            const told = judgement();
            if (closed) { then(told); return; }
            const against = !mine && samples > 0 && (told.heed === 'other' || told.heed === 'short' || (told.heed === 'heard' && !whole(told)));
            // All it was compared with may be a video's, which is taken back in a moment, and this the user's command,
            // or what was cut out of it.
            if (against && lock.unsure()) park(() => decide(off || !done.voice() ? judgement() : told, then));
            else decide(told, then);
          });
        }

        return { verdict };
      }

      /** A part of the sentence, in pieces. `lead` is the end of the part before it, which is only judged. */
      function createPart(frames, lead) {
        const grid = [];
        let end = null;        // the piece that ends where the voice did. A voice that goes on takes it away again
        let next = -lead.length;
        let waiting = null;
        let compared = null;

        const asked = () => (end ? grid.concat(end) : grid);
        const open = (piece) => !piece.print && !piece.failed;
        const failed = () => asked().some((piece) => piece.failed);
        // One missing answer decides, so the others are not waited for.
        const told = () => failed() || !asked().some(open);

        // What it is compared with, or null while no voice is known. It stays the same to the
        // end of the part, and once it was taken back the part is compared with nobody.
        function voice() {
          if (mine) return owner;
          if (!compared) compared = lock.voice();
          return compared && lock.holds(compared) ? compared : null;
        }

        function sound(from, to) {
          const out = new Float32Array(to - from);
          for (let i = 0; i < out.length; i += 1) {
            const at = from + i;
            out[i] = at < 0 ? lead[lead.length + at] : frames[Math.floor(at / FRAME)][at % FRAME];
          }
          return out;
        }

        function query(piece) {
          const own = sound(piece.from, piece.to);
          // Too short a sound is heard over and over until it fills the piece, which tells as much as its own length does.
          const full = own.length === LIMITS.piece ? own : Float32Array.from({ length: LIMITS.piece }, (_, i) => own[i % own.length]);
          ask(full, (print) => {
            if (piece.failed) return;       // too late: it was decided without it
            piece.print = print;
            piece.failed = !print;
            answered();
          });
        }

        // Asks about what no other piece holds, up to `to`.
        function rest(to) {
          const last = grid[grid.length - 1];
          if (!lead.length && to < LIMITS.piece) end = { from: 0, to, at: clock(), print: null, failed: false };
          else if (to - (last ? last.to : 0) >= LIMITS.rest) end = { from: to - LIMITS.piece, to, at: clock(), print: null, failed: false };
          else end = null;
          if (end) query(end);
        }

        function answered() {
          const missing = grid.findIndex((piece) => !piece.print);
          const ready = missing < 0 ? grid : grid.slice(0, missing);
          const against = voice();
          if (against && ready.length && ready[ready.length - 1].to > 0) {
            self.judgedTo = ready[ready.length - 1].to;
            // Its first pieces tell less than all of it will. With a lower bar the words of many another would show for a moment.
            const now = judge(against.print, ready, lead.length, self.judgedTo, Math.max(LIMITS.clear, bar(against, false)), against.saved);
            self.judged = now;
            // At its end it has that bar all the same, so somebody who is heard then is not nobody now.
            self.heard = now.keep.length > 0 || judge(against.print, ready, lead.length, self.judgedTo, bar(against, false), against.saved).keep.length > 0;
            self.passed = self.quiet() ? now.keep.map(([from, to]) => [from, Math.min(to, now.clearTo)]).filter(([from, to]) => to > from) : now.keep;
            if (self === part) judged();
          }
          if (told() && waiting) waiting();
        }

        const self = {
          frames, lead, voice, failed,
          judged: null,        // what the answers so far make of it
          judgedTo: 0,
          heard: false,        // something of it would be heard if it ended there
          passed: [],          // what of it shows while it is being spoken: not somebody half alike who talks on
          // Whom the lock knows has not spoken for a piece of it.
          quiet: () => !!self.judged && self.judgedTo - self.judged.clearTo >= LIMITS.piece,

          grown(silentMs) {
            for (const piece of asked()) if (open(piece) && clock() - piece.at > LIMITS.lateMs) piece.failed = true;
            if (failed()) return;           // it is decided, whatever a model that is too slow already would say of the rest
            if (silentMs === 0) end = null;
            const samples = frames.length * FRAME;
            if (silentMs <= tailMs) {
              while (next + LIMITS.piece <= samples) {
                const piece = { from: next, to: next + LIMITS.piece, at: clock(), print: null, failed: false };
                grid.push(piece);
                next += LIMITS.hop;
                query(piece);
              }
            }
            // The sound that is sent ends here if nobody goes on, so the answer can be there when the sentence is over.
            if (silentMs === tailMs) rest(samples);
          },

          close(samples) {
            // Cut off at what was judged, it does not wait for a piece that goes on past that.
            for (let i = grid.length - 1; i >= 0; i -= 1) if (open(grid[i]) && grid[i].to > samples) grid.splice(i, 1);
            if (!failed() && !(end && end.to === samples)) rest(samples);
          },

          /** Runs `then` once each piece has its answer or one has none, or lateMs after `at`. */
          settled(at, then) {
            let cancel = null;
            let over = false;
            const now = () => {
              if (over) return;
              over = true;
              waiting = null;
              if (cancel) cancel();
              for (const piece of asked()) if (open(piece)) piece.failed = true;
              then();
            };
            const left = at + LIMITS.lateMs - clock();
            if (left <= 0 || told()) { now(); return; }
            waiting = now;
            cancel = later(left, now);
          },

          pieces: () => asked().filter((piece) => piece.print),
          /** The signatures of its own sound. */
          prints: () => asked().filter((piece) => piece.to > 0 && piece.print).map((piece) => piece.print),
          /** The last of its first `samples`, for the part after it. */
          end: (samples) => sound(samples - LIMITS.piece, samples)
        };
        return self;
      }

      const sentence = {
        mine,
        acts,
        /** What of the part at hand is known to be the voice the lock knows, as [from, to) in samples from the part's beginning. */
        passed: () => part.passed,
        /** How far the part at hand is judged, in samples. */
        judgedTo: () => (blind() ? part.frames.length * FRAME : part.judgedTo),
        /** Nobody the lock knows has spoken in the part at hand. */
        nobody: () => acts() && (blind() || (!!part.judged && !part.heard)),
        /** The user has spoken, and somebody else talks on. */
        over: () => acts() && !!part.judged && part.judged.strangeEnd && (known || part.judged.keep.length > 0),

        /** One more frame is there, after `silentMs` without a voice. */
        grown(silentMs) {
          part.grown(silentMs);
          watch();
        },

        /** The part at hand is over after `samples`, and `frames` will hold the next. The verdict on it is asked for in its turn. */
        next(samples, frames) {
          const done = part;
          const over = close(done, samples, false);
          known = known || !acts() || done.heard;
          part = createPart(frames, done.end(samples));
          return over;
        },

        /** The sentence is over, `samples` into the part at hand. */
        last(samples) {
          const over = close(part, samples, true);
          drop();
          return over;
        },

        drop,

        /** All of it is dropped for a part that could not be judged. That was said at the time, which may be long ago. */
        dropped: () => show.failed()
      };
      watch();
      return sentence;
    }

    return {
      /** Whether open() would let more people be heard. */
      opens: () => !off && whom() === 'starter',

      /** Everybody is heard from here on, until the talk ends, with what is being said now. The saved voice stays the only one. */
      open() {
        if (whom() === 'me') return;
        off = true;
        lock.wipe();
        resume();
      },

      /** What sentence `n` came to. `ignored`: nothing, because it was not meant for FSB or no word of it was written down. */
      sorted(n, ignored) {
        lock.sorted(n, ignored);
        if (!lock.unsure()) resume();
      },

      /** The talk is over: the voice is forgotten. */
      close() {
        closed = true;
        off = true;
        lock.wipe();
        if (parked) parked.cancel();
        parked = null;
      },

      /** Sentence `n` begins with `frames`, the first `leadMs` of which came before the voice. Null without a lock. */
      begin(n, frames, leadMs) {
        const to = whom();
        // "Only me" lets nobody in who was ignored a moment ago: a stranger's sentence may still wait for its verdict.
        if (to !== 'starter' || off) lock.wipe(to === 'me');
        if (to === 'me') return createSentence(n, frames, leadMs, true);
        return to === 'starter' && !off ? createSentence(n, frames, leadMs, false) : null;
      },

      /** Only the saved voice may be heard by now, and `sentence` began before that. It may be one that never ends. */
      shuts: (sentence) => whom() === 'me' && !(sentence && sentence.mine)
    };
  }

  const api = Object.freeze({ LIMITS, RATE, FRAME, alike, unit, bar, judge, drops, createLock, createEar });
  root.FsbVoiceLock = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
