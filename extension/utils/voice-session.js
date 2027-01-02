/**
 * Voice input in the service worker (self.fsbVoice): what a press of the mic in
 * Heads up does, and what becomes of the words.
 *
 * The microphone itself is in the offscreen document (offscreen/voice-host.js,
 * which lists the messages both ways). In Safari, which has no such document,
 * the same host runs in this worker and hears through FSB's Mac app
 * (connectHost below). This side picks the engine
 * (utils/voice-models.js), says where the audio goes before an engine is used
 * for the first time, gets the microphone grant, and decides what the words do:
 *
 *   dictation        they go in the text box, and the user sends them;
 *   continuous mode  (setting voiceContinuous) each sentence is a task, or goes
 *                    to the one that works. The microphone stays open until the
 *                    user ends it, says goodbye, or says nothing for 5 minutes.
 *
 * Continuous mode does not wait for the end of a sentence: with nothing at work,
 * its first words start a task, which may look around but change nothing until
 * the rest is there (ai/agent-loop-pi.js heard). A finished sentence is sorted
 * by one short call to the locked model: a task or a steer, the next task, stop,
 * goodbye, or not meant for FSB. Without an answer it counts as a task or a
 * steer, so nothing said to FSB is lost. A sentence of nothing but "okay" or
 * "thank you" is not even sorted, unless FSB has just asked something.
 *
 * What the microphone took for speech, and what became of it, is in the log as
 * numbers and verdicts. The words never are.
 *
 * The user can have it listen to one voice (setting voiceListenTo): whoever starts
 * the talk, or the user's own. The offscreen document tells the voices apart, and
 * this side hands it the setting and the saved voice, and says what became of each
 * sentence. It shows nothing of a voice that is not known to be the one. A sentence
 * too short to tell whose it is can stop the task at work, since anybody may, and
 * does nothing else. The user's voice is learnt over there too, while the Control
 * Panel shows how far it is (setup).
 *
 * One session at a time, tied to its tab. It lives in memory and in
 * chrome.storage.session, because the worker sleeps while nobody speaks and
 * the next word wakes it. The key goes to the offscreen document with the start
 * message and is not kept with the session, and neither are the words of
 * continuous mode. On the free trial (utils/fsb-trial.js) the key is the trial
 * ID, and FSB's server stands where OpenRouter does with a key of the user's.
 *
 * createVoice(deps) makes an instance. deps, all from background.js:
 *   chrome        runtime, storage and tabs;
 *   bar           utils/heads-up-controller.js: push, draft, setDraft, voiceCard,
 *                 and for continuous mode said, work, start, heard, drop, say, stop;
 *   models, speech, trial    FsbVoiceModels, FsbVoiceTranscribe, FsbTrial;
 *   openHost()    opens the offscreen document;
 *   connectHost() a port to a host in this worker, where there is one (Safari).
 *                 Without it the host is the offscreen document's;
 *   without       the engines such a host does not have: 'browser';
 *   micCards      its own cards for a microphone that did not open, by why:
 *                 { denied, unsupported, failed };
 *   ask(want)     one short question to a model (FsbPiLoop.ask);
 *   count(provider, model, { input, output, cost })   what a call of voice input
 *                 used, for the control panel's figures;
 *   canAsk        false, or a function that says so: a build without the
 *                 built-in autopilot, or Enterprise mode is on;
 *   languages()   what the user may speak: FSB's language and the browser's;
 *   log(message, data)        an entry in the log;
 *   prints        whom to listen to, and the user's saved voice (FsbVoicePrints),
 *                 where the host can tell voices apart;
 *   warn(message, error), now, setTimer, clearTimer.
 *
 * One global: FsbVoice (also module.exports for tests).
 */
(function (root) {
  'use strict';

  const PORT = 'fsb-voice';
  const KEY = 'fsbVoice';
  const NOTICES_KEY = 'fsbVoiceNotices';     // the engines whose first-use card was answered
  const TALK = 'continuous';                 // the card of continuous mode on the user's key,
  const TALK_TRIAL = 'continuous_fsb';       // and the one of continuous mode on the free trial
  const PERMISSION_PAGE = 'ui/microphone-permission.html';
  const GRANTED = 'fsb:microphone-permission-granted';
  const OPEN_MS = 10000;                     // the offscreen document has this long to open the microphone
  const STILL_MS = 1500;                     // and this long to say that a session is still on

  // Continuous mode. Chosen before anything was measured in a live browser.
  const TOGGLE = 'voiceContinuous';
  const EARLY_WORDS = 3;                     // agreed words that start a task
  const SORT_MS = 2500;                      // a sentence waits this long to be sorted
  const SORT_TOKENS = 40;
  const CHECK_MS = 2500;                     // a press waits this long for the lists nobody has read yet
  const OVER_MS = 3000;                      // the pill says this long that the microphone was closed
  const UNLOCKED_MS = 4000;                  // and this long that voices could not be told apart

  // What a sentence can be. The first list is for one said while a task works.
  const SORTS = {
    working: [
      'steer: a change, an answer or an addition to the task at work. Write the colon, then in at most six words, in the language of the user, what changes',
      'next: something else to do once the task at work has ended',
      'stop: the task at work must stop now',
      'bye: the user ends the talk with FSB, such as "goodbye" or "that is all"; the task at work goes on',
      'ignore: not meant for FSB, or no more than a noise, a filler, thanks or an "okay", also in a whole sentence, such as "alright, thank you so much for doing that"'
    ],
    idle: [
      'task: something FSB should do, find or answer, also when it follows up on the last task',
      'stop: the user takes back what they began to say, such as "never mind"',
      'bye: the user ends the talk with FSB, such as "goodbye" or "that is all"',
      'ignore: not meant for FSB, or no more than a noise, a filler, thanks or an "okay" that answers nothing FSB asked, also in a whole sentence, such as "alright, thank you so much for doing that". Thanks with a request after them are a task'
    ]
  };

  // What the log may hold of a sound: numbers and names, never a word of it.
  const LOGGED = ['count', 'ms', 'loudMs', 'pitchedMs', 'peak', 'rough', 'room', 'noSpeech', 'logprob', 'language', 'dropped', 'lock'];
  const numbers = (sound) => Object.fromEntries(LOGGED.filter((key) => sound && sound[key] !== undefined).map((key) => [key, sound[key]]));

  const sortRules = (working) => [
    'FSB is an assistant that works in the web browser of the user, who talks to it through a microphone. You are given one sentence the microphone heard. Speech recognition wrote it down, so a word can be wrong. The user may also be talking to somebody else, or a video may be playing.',
    'Say what the sentence is. Reply with one line that starts with one of these words, and nothing else:'
  ].concat((working ? SORTS.working : SORTS.idle).map((line) => '- ' + line), 'When you are not sure, reply ' + (working ? 'steer' : 'task') + '.').join('\n');

  // The model's line as { what, note }, or null when it is no answer.
  function readSort(line, working) {
    const found = /^[\s"'`*-]*(task|steer|next|stop|bye|ignore)\b[\s"'`*:.,-]*(.*)$/im.exec(String(line || ''));
    if (!found) return null;
    let what = found[1].toLowerCase();
    if (working && what === 'task') what = 'steer';
    if (!working && (what === 'steer' || what === 'next')) what = 'task';
    const note = what === 'steer' ? found[2].replace(/[\s"'`*]+$/, '').slice(0, 80) : '';
    return { what, note };
  }

  function createVoice(deps) {
    const { chrome: chromeApi, bar, models, speech, trial } = deps;
    const now = deps.now || Date.now;
    const setTimer = deps.setTimer || ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = deps.clearTimer || ((id) => clearTimeout(id));
    const canAsk = () => (typeof deps.canAsk === 'function' ? deps.canAsk() !== false : deps.canAsk !== false);
    const without = Array.isArray(deps.without) ? deps.without : [];
    const prints = deps.prints || null;
    const LOCK = prints ? [prints.KEYS.listenTo, prints.KEYS.print] : [];

    const SETTINGS = ['sttProvider', 'voiceInputEnabled', TOGGLE, 'openrouterApiKey', 'openaiApiKey',
      trial.KEYS.id, trial.KEYS.state, models.STORAGE_KEY, NOTICES_KEY].concat(LOCK);

    let data = {};             // the stored settings, kept up to date by onSettings
    let session = null;
    let port = null;           // to the offscreen document
    let loading = null;
    let queue = Promise.resolve();
    let timer = null;
    let to = 'everyone';       // whom the user wants heard
    let lesson = null;         // the user reads aloud in the Control Panel: { id, port }

    // Of continuous mode, and only in memory: a worker that slept had nothing to
    // do. Words are kept nowhere else.
    let speaking = null;       // the sentence being spoken: { n, text, count }
    let waiting = null;        // the last one that waits to be sorted: { n, text }. It shows until it is, whatever is heard meanwhile
    let early = null;          // the task that began on its first words: { n, text, given, on, tail }
    let sorting = Promise.resolve();   // the finished sentences, in order
    let unsorted = 0;
    let begins = false;        // the sentence at hand was sorted as a task, and the bar may not show it yet
    let closedIn = null;       // the tab whose pill says that the microphone was closed
    let unlockedIn = null;     // the tab whose pill says that voices could not be told apart, as { tabId }

    const warn = (message, error) => { if (deps.warn) deps.warn(message, error); };

    // Voice input has calls of its own, beside those of a run: each sentence is
    // written down, and in continuous mode sorted. A fault here costs no words.
    function count(provider, model, used) {
      if (!deps.count || !used || !(used.input || used.output || (used.cost && used.cost.total))) return;
      try { deps.count(provider, model, used); } catch (error) { warn('A call of voice input was not counted', error); }
    }

    // What became of a sentence, and who said so: a rule here or in the
    // offscreen document, the model, or nobody in time (default).
    function record(s, { n, sound, failed }, became, by) {
      if (deps.log) deps.log('Voice sentence', { session: s.id, mode: s.mode, n, ...numbers(sound), ...(failed ? { failed } : {}), became, by });
      if (s.mode === 'continuous' && session === s && locks(s)) tell({ type: 'sorted', id: s.id, n, ignored: became === 'ignore' });
    }

    // Presses and the host's messages take their turn.
    function inTurn(work) {
      const turn = queue.then(work);
      queue = turn.catch((error) => warn('Voice input failed', error));
      return queue;
    }

    // ---- settings ----------------------------------------------------------------

    // As they are saved, encrypted: enough to see that there is one and to tell it from another.
    const keys = () => ({ openrouter: data.openrouterApiKey, openai: data.openaiApiKey });
    // Decrypted only for a call.
    const openKey = async (service) => (deps.openKey ? deps.openKey(models.KEY_FIELDS[service], keys()[service]) : keys()[service]);
    const allowed = () => canAsk() && data.voiceInputEnabled === true;

    async function store(patch) {
      Object.assign(data, patch);
      try { await chromeApi.storage.local.set(patch); } catch (error) { warn('A voice setting was not saved', error); }
    }

    function ready() {
      if (!loading) {
        loading = (async () => {
          try { data = (await chromeApi.storage.local.get(SETTINGS)) || {}; } catch (_error) { data = {}; }
          await heed();
          let kept = null;
          try { kept = (await chromeApi.storage.session.get(KEY))[KEY]; } catch (_error) { /* no session */ }
          if (kept && typeof kept.id === 'string' && !session) {
            session = kept;
            stillThere();
          }
        })();
      }
      return loading;
    }

    /** chrome.storage.onChanged: true when the mic shows differently now. */
    async function onSettings(changes, area) {
      if (area !== 'local' || !SETTINGS.some((key) => changes[key])) return false;
      await ready();
      const before = allowed();
      for (const key of SETTINGS) if (changes[key]) data[key] = changes[key].newValue;
      // A key that was refused, or an engine chosen again, gets another try.
      if (changes.sttProvider) await store({ [models.STORAGE_KEY]: models.clearRefusals(data[models.STORAGE_KEY]) });
      if (changes.openrouterApiKey || changes.openaiApiKey || (!before && allowed())) checkModels().catch(() => {});
      if (session && (!allowed() || (session.mode === 'continuous' && !canTalk(session.engine.engine)))) {
        const { tabId } = session;
        cancel();
        bar.push(tabId);
      }
      if (LOCK.some((key) => changes[key])) await inTurn(relock);
      return before !== allowed();
    }

    // ---- listening to one voice ---------------------------------------------------

    /** Reads whom the user wants heard. A build that cannot tell voices apart does nothing for whoever starts. */
    async function heed() {
      const chosen = prints ? prints.listenTo(data) : 'everyone';
      to = chosen === 'starter' && !(await prints.tells()) ? 'everyone' : chosen;
    }

    // The browser's own recognition gives FSB no sound to compare.
    const locks = (s) => to !== 'everyone' && s.engine.engine !== 'browser';

    /** What the host needs to know of it. The voice is opened for this message and kept nowhere here. */
    async function lock() {
      const print = to === 'me' ? await prints.open() : null;
      return { to, print: print && Array.from(print) };
    }

    // The user chose somebody else meanwhile, and it counts from the next sentence on.
    async function relock() {
      await heed();
      const s = session;
      if (!s) return;
      // The browser's recognition hears everybody.
      if (to === 'me' && s.engine.engine === 'browser') cancel();
      else {
        const now = await lock();
        if (session !== s) return;
        tell(Object.assign({ type: 'lock', id: s.id }, now));
      }
      bar.push(s.tabId);
    }

    /** Whether "Listen to everyone" would let more people be heard in this tab. */
    function opens(tabId) {
      const s = session;
      return !!s && s.tabId === tabId && s.phase === 'on' && to === 'starter' && locks(s) && !s.opened;
    }

    /** "Listen to everyone": until this session ends. The setting stays as it is. */
    function everyone(tabId) {
      return inTurn(async () => {
        await ready();
        if (!opens(tabId)) return;
        session.opened = true;
        save();
        tell({ type: 'everyone', id: session.id });
        bar.push(tabId);
      });
    }

    /** For a moment after voices could not be told apart in this tab, for the pill. */
    const unlocked = (tabId) => !!unlockedIn && unlockedIn.tabId === tabId;

    function onUnlocked(s, off) {
      if (off) s.opened = true;
      save();
      if (deps.log) deps.log('Voice lock failed', { session: s.id, off });
      const mine = unlockedIn = { tabId: s.tabId };
      setTimer(() => {
        if (unlockedIn !== mine) return;
        unlockedIn = null;
        bar.push(mine.tabId);
      }, UNLOCKED_MS);
      bar.push(s.tabId);
    }

    // ---- learning the user's voice --------------------------------------------------

    const UNLEARNT = { ended: 'busy', failed: 'no_mic', unsupported: 'no_mic' };

    /**
     * The Control Panel has the user read aloud, over a port of its own:
     *   from it: start, cancel. Closing the port cancels too.
     *   to it:   reading { ms, of }, then one of saved, or failed { why }: 'denied', 'no_mic',
     *            'busy', 'mic_lost', 'mixed' (no one voice came of it), 'broken' (voices cannot be
     *            told apart here), 'not_kept' (it could not be saved), 'off' (Enterprise mode).
     */
    function setup(next) {
      next.onMessage.addListener((message) => {
        if (message && message.type === 'start') inTurn(() => teach(next));
        else if (message && message.type === 'cancel') inTurn(() => leave(next));
      });
      next.onDisconnect.addListener(() => { void chromeApi.runtime.lastError; inTurn(() => leave(next)); });
    }

    function report(to, message) {
      try { to.postMessage(message); } catch (_error) { /* the page has gone */ }
    }

    async function teach(next) {
      await ready();
      if (!prints || !(await prints.tells())) { report(next, { type: 'failed', why: 'broken' }); return; }
      if (!canAsk()) { report(next, { type: 'failed', why: 'off' }); return; }
      unteach('busy');
      if (session) {
        const { tabId } = session;
        cancel();
        bar.push(tabId);
      }
      const mine = lesson = { id: 'lesson_' + now() + '_' + Math.random().toString(36).slice(2, 8), port: next };
      await deps.openHost();
      if (lesson !== mine) return;
      wait(OPEN_MS, () => { if (lesson === mine) unteach('no_mic'); });
      tell({ type: 'learn', id: mine.id });
    }

    /** Ends the lesson from here, and says why where the page still wants to know. */
    function unteach(why) {
      const l = lesson;
      if (!l) return;
      lesson = null;
      wait(0);
      tell({ type: 'cancel', id: l.id });
      if (why) report(l.port, { type: 'failed', why });
    }

    function leave(from) {
      if (lesson && lesson.port === from) unteach('');
    }

    async function onLesson(message) {
      const l = lesson;
      wait(0);
      if (message.type === 'learning') { report(l.port, { type: 'reading', ms: message.ms, of: message.of }); return; }
      if (message.type !== 'learnt' && message.type !== 'unlearnt') return;
      lesson = null;
      const why = message.type === 'unlearnt' ? UNLEARNT[message.why] || message.why : await prints.save(message.print) ? '' : 'not_kept';
      report(l.port, why ? { type: 'failed', why } : { type: 'saved' });
    }

    let checking = null;
    /** Reads what OpenRouter and OpenAI list, when that is due or asked for. */
    function checkModels({ force = false } = {}) {
      if (!canAsk()) return Promise.resolve();
      if (checking) return checking;
      checking = (async () => {
        await ready();
        const services = force ? models.SERVICES : models.due(data[models.STORAGE_KEY], keys(), now());
        if (!services.length) return;
        const state = await models.check({ state: data[models.STORAGE_KEY], keys: keys(), openKey, now: now(), services, fetchImpl: deps.fetchImpl });
        await store({ [models.STORAGE_KEY]: state });
      })().finally(() => { checking = null; });
      return checking;
    }

    // The free trial's key: the install's trial ID, made here if it has none
    // yet. FSB's server counts what the trial has used by it.
    async function trialId() {
      if (!trial.isTrialId(data[trial.KEYS.id])) data[trial.KEYS.id] = await trial.ensureId(chromeApi.storage.local);
      return data[trial.KEYS.id] || '';
    }
    // Whether the next call may go to the trial, as far as anyone here knows.
    const trialOn = () => trial.usable(data[trial.KEYS.state], now());

    const engines = () => {
      const has = { provider: data.sttProvider, keys: keys(), state: data[models.STORAGE_KEY], now: now(), trial: trialOn() };
      return to === 'me' ? models.routeForLock(has) : models.route(Object.assign(has, { without }));
    };

    const talk = () => models.continuous({ voiceOn: allowed(), keys: keys(), state: data[models.STORAGE_KEY], now: now(), trial: trialOn() });
    const hasKey = () => !!String(keys()[models.LOOP_PROVIDER] || '').trim();
    // Whether a session of continuous mode may go on with what it runs on: its
    // key is still there, or the trial can still be used. What a call was
    // refused with ends it on its own (onHost).
    const canTalk = (service) => data[TOGGLE] === true && allowed() && (service === models.TRIAL ? trialOn() : hasKey());

    /**
     * What a task of voice mode runs on: { providerKey, model }. The provider
     * is the one its session speaks through, the user's OpenRouter key or the
     * free trial, or the one a session begun now would.
     */
    async function runsOn() {
      await ready();
      const live = session && session.mode === 'continuous' ? session.engine.engine : '';
      const providerKey = live || talk().service || (hasKey() ? models.LOOP_PROVIDER : models.TRIAL);
      return { providerKey, model: loopModel(providerKey) };
    }
    // The model of the runs and the sorting: the trial serves its own.
    const loopModel = (service) => (service === models.TRIAL ? trial.CONTRACT.CHAT_MODEL : models.LOOP_MODEL);

    // ---- the offscreen document ------------------------------------------------------

    function adopt(next) {
      port = next;
      next.onMessage.addListener((message) => { inTurn(() => onHost(message)); });
      next.onDisconnect.addListener(() => { void chromeApi.runtime.lastError; if (port === next) port = null; });
    }

    /** The offscreen document opened a port: it has something to say. */
    function servePort(next) {
      const sender = next.sender || {};
      const page = chromeApi.runtime.getURL('offscreen/lattice-host.html');
      if (sender.id !== chromeApi.runtime.id || sender.tab || String(sender.url || '').split(/[?#]/)[0] !== page) {
        try { next.disconnect(); } catch (_error) { /* already gone */ }
        return;
      }
      adopt(next);
    }

    function tell(message) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          if (!port) adopt(deps.connectHost ? deps.connectHost() : chromeApi.runtime.connect({ name: PORT }));
          port.postMessage(message);
          return;
        } catch (_error) { port = null; }   // it closed this moment
      }
    }

    // ---- the session --------------------------------------------------------------------

    function save() {
      const kept = session;
      const write = kept ? chromeApi.storage.session.set({ [KEY]: kept }) : chromeApi.storage.session.remove(KEY);
      Promise.resolve(write).catch(() => { /* the session in memory stands */ });
    }

    function wait(ms, then) {
      if (timer) clearTimer(timer);
      timer = ms ? setTimer(() => { timer = null; inTurn(then); }, ms) : null;
    }

    // The session is over. Everything it wrote stays.
    function over(card) {
      const s = session;
      if (!s) return;
      session = null;
      wait(0);
      save();
      letGo(s);
      if (card) bar.voiceCard(s.tabId, card, { always: s.mode === 'continuous' });
      else bar.push(s.tabId);
    }

    // Over at once, and what is still being heard is dropped. The bar is told by the caller.
    function cancel() {
      const s = session;
      if (!s) return;
      session = null;
      wait(0);
      save();
      letGo(s);
      tell({ type: 'cancel', id: s.id });
    }

    /** Enterprise mode has turned the autopilot off: the microphone closes at once. */
    async function autopilotOff() {
      await ready();
      unteach('off');
      if (!session) return;
      const { tabId } = session;
      cancel();
      bar.push(tabId);
    }

    // A worker that slept through part of a session asks whether it is still on.
    function stillThere() {
      const s = session;
      if (s.phase === 'asking') return;    // the permission page's own events settle it
      tell({ type: 'still', id: s.id });
      wait(STILL_MS, () => { if (session === s) over(); });
    }

    function fail(why, detail) {
      over(Object.assign({ why }, detail));
    }

    // ---- a press of the mic ----------------------------------------------------------------

    /** The mic in the text box, or its stop square. */
    function press(tabId) {
      return inTurn(async () => {
        await ready();
        if (!allowed()) return;
        if (session && session.tabId === tabId) { finish(); return; }
        if (session) {
          const other = session.tabId;
          cancel();
          bar.push(other);
        }
        await begin(tabId);
      });
    }

    /** "Start listening" on the first-use card. */
    function accept(tabId, engine) {
      return inTurn(async () => {
        await ready();
        // The card of continuous mode says all that the one of its engine does.
        const also = engine === TALK ? { [models.LOOP_PROVIDER]: true } : engine === TALK_TRIAL ? { [models.TRIAL]: true } : {};
        await store({ [NOTICES_KEY]: Object.assign({}, data[NOTICES_KEY], { [engine]: true }, also) });
        if (allowed() && !session) await begin(tabId);
      });
    }

    const noticeDue = (engine) => !(data[NOTICES_KEY] && data[NOTICES_KEY][engine] === true);

    // What continuous mode runs on when it is switched on and can run: the
    // user's OpenRouter key or the free trial. '' means dictation.
    async function talkNow() {
      if (data[TOGGLE] !== true) return '';
      if (talk().reason === 'unchecked') {
        let id = null;
        const late = new Promise((resolve) => { id = setTimer(resolve, CHECK_MS); });
        await Promise.race([checkModels({ force: true }), late]);
        clearTimer(id);
      }
      return talk().service;
    }

    async function begin(tabId) {
      const service = await talkNow();
      const mode = service ? 'continuous' : 'dictate';
      if (!allowed()) return;              // switched off meanwhile
      checkModels().catch(() => {});       // for the next press
      await heed();
      if (to === 'me' && (!(await prints.tells()) || await prints.state() !== 'ready')) {
        bar.voiceCard(tabId, { why: 'no_voice' });
        return;
      }
      const engine = service ? { engine: service, model: models.SPEECH_MODEL } : engines()[0];
      // Only where the browser itself recognises no speech (without) or may not, since it hears
      // everybody: neither a key that works nor the trial is left, or the user picked the browser.
      if (!engine) {
        bar.voiceCard(tabId, to !== 'me' ? { why: 'no_engine' } : { why: 'no_engine_me', picked: models.normalizeProvider(data.sttProvider) === 'browser' });
        return;
      }
      const notice = !service ? engine.engine : service === models.TRIAL ? TALK_TRIAL : TALK;
      if (noticeDue(notice)) {
        bar.voiceCard(tabId, { why: 'first', engine: notice });
        return;
      }
      // The trial is asked by its ID. Without one nothing would hear a word.
      if (engine.engine === models.TRIAL && !(await trialId())) {
        bar.voiceCard(tabId, { why: 'refused', service: models.TRIAL, reason: 'unavailable', next: 'none' });
        return;
      }
      if (!allowed()) return;              // or since then: the saved voice takes a moment to read
      session = Object.assign({
        id: 'voice_' + now() + '_' + Math.random().toString(36).slice(2, 8), tabId, mode,
        engine, phase: 'opening', hearing: false, permissionTab: null
      }, mode === 'continuous' ? { n: 0, cut: 0 } : { base: bar.draft(tabId), parts: [] });
      closedIn = null;
      unlockedIn = null;
      await open();
    }

    async function open() {
      const s = session;
      unteach('busy');
      s.phase = 'opening';
      save();
      bar.push(s.tabId);
      const engine = Object.assign({}, s.engine);
      if (engine.engine === models.TRIAL) engine.key = await trialId();
      else if (engine.engine !== 'browser') engine.key = await openKey(engine.engine);
      const heard = to === 'everyone' ? {} : { lock: await lock() };
      await deps.openHost();
      if (session !== s) return;
      wait(OPEN_MS, () => { if (session === s && s.phase === 'opening') { cancel(); bar.voiceCard(s.tabId, { why: FAILED.failed }); } });
      tell({ type: 'start', id: s.id, mode: s.mode, engine, languages: deps.languages ? deps.languages() : [], ...heard });
    }

    // The words that are left still come; then the host says closed.
    function finish() {
      const s = session;
      if (s.phase === 'ending') return;
      if (s.phase !== 'on') {
        cancel();
        bar.push(s.tabId);
        return;
      }
      s.phase = 'ending';
      s.hearing = false;
      save();
      tell({ type: 'finish', id: s.id });
      bar.push(s.tabId);
    }

    // ---- the grant -------------------------------------------------------------------------

    // Only a page in a tab of its own can show Chrome's prompt. The answer comes
    // as a message from it (onGranted), or the tab closes (onTabRemoved).
    async function askPermission(blocked) {
      const s = session;
      let tab = null;
      try {
        tab = await chromeApi.tabs.create({ url: chromeApi.runtime.getURL(PERMISSION_PAGE), active: true, openerTabId: s.tabId });
      } catch (error) { warn('The microphone page did not open', error); }
      if (session !== s) return;
      if (blocked || !tab) { fail(tab ? 'blocked' : 'mic_failed'); return; }
      s.phase = 'asking';
      s.permissionTab = tab.id;
      save();
      bar.push(s.tabId);
    }

    function onGranted(sender) {
      const from = sender && sender.id === chromeApi.runtime.id && sender.tab ? sender.tab.id : null;
      return inTurn(async () => {
        await ready();
        if (!session || session.phase !== 'asking' || session.permissionTab !== from) return;
        session.permissionTab = null;
        await open();
      });
    }

    function onTabRemoved(tabId) {
      return inTurn(async () => {
        await ready();
        if (!session) return;
        if (session.phase === 'asking' && session.permissionTab === tabId) fail('not_enabled');
        else if (session.tabId === tabId) cancel();
      });
    }

    // ---- the words ---------------------------------------------------------------------------

    // What is left of a sentence after its first words, which the user has edited.
    function after(text, count) {
      if (!count) return text;
      const words = speech.words(text);
      return words.length > count ? text.slice(words[count - 1].end).replace(/^[\s\p{P}]+/u, '') : '';
    }

    function write() {
      const s = session;
      const said = s.parts.reduce((text, part) => speech.join(text, after(part.text, part.skip)), '');
      if (!said && !s.wrote) return;
      s.wrote = true;
      bar.setDraft(s.tabId, /\s$/.test(s.base) ? s.base + said : speech.join(s.base, said));
    }

    function hear(n, text) {
      const s = session;
      let part = s.parts.find((one) => one.n === n);
      if (!part) {
        part = { n, text: '', skip: 0 };
        s.parts.push(part);
        s.parts.sort((a, b) => a.n - b.n);
      }
      part.text = text;
      write();
      save();
    }

    /** The user typed in the box: what was heard so far is theirs now, and new words go behind it. */
    function edited(tabId, text) {
      const s = session;
      if (!s || s.tabId !== tabId || s.mode !== 'dictate') return;
      s.base = text;
      for (const part of s.parts) part.skip = speech.words(part.text).length;
      save();
    }

    /** The box closed or its text was sent: dictation is over. Called before the bar draws itself. */
    function closed(tabId) {
      if (session && session.tabId === tabId && session.mode === 'dictate') cancel();
    }

    // ---- continuous mode: what a sentence does ------------------------------------------------------

    const busy = (s) => bar.work(s.tabId).running;

    // Tells the microphone page whether there is something a short "stop" could end.
    function tellWork(s) {
      if (session === s && locks(s)) tell({ type: 'working', id: s.id, on: begins || busy(s) });
    }

    // Speech from a video must not become a task. A browser that does not
    // filter by sound gives every tab of the window, with what it knows of each.
    async function playing(tabId) {
      try {
        const { windowId } = await chromeApi.tabs.get(tabId);
        const loud = await chromeApi.tabs.query({ windowId, audible: true });
        return loud.some((tab) => tab.audible !== false && !(tab.mutedInfo && tab.mutedInfo.muted));
      } catch (_error) { return false; }
    }

    // More of the sentence being spoken, as two transcripts agree on it.
    function onWords(s, { n, text, count }) {
      if (n <= s.cut) return;
      speaking = { n, text: String(text || ''), count };
      bar.said(s.tabId, speaking.text);
      if (early && early.n === n) {
        early.text = speaking.text;
        goOn(s);
      } else beginEarly(s);
    }

    // With nothing at work, the first words of a sentence start its task.
    function beginEarly(s) {
      const first = speaking;
      if (!first || first.count < EARLY_WORDS || speech.mayBeSilence(first.text) || early || unsorted || busy(s)) return;
      const mine = early = { n: first.n, text: first.text, given: first.count, on: false, tail: null };
      mine.tail = (async () => {
        if (await playing(s.tabId)) return;
        mine.on = await bar.start(s.tabId, first.text, { open: true }) === true;
      })().catch((error) => warn('A spoken task did not start', error));
      goOn(s);
    }

    // The words since go to it. Those that come while it starts go together.
    function goOn(s) {
      const mine = early;
      mine.tail = mine.tail.then(async () => {
        const last = speaking;
        if (!mine.on || !last || last.n !== mine.n || last.count <= mine.given) return;
        const more = after(last.text, mine.given);
        mine.given = last.count;
        if (more) await bar.heard(s.tabId, { more });
      }).catch((error) => warn('Spoken words did not reach the task', error));
    }

    // The rest of a sentence will not come: what was heard of it is the task.
    // The next sentence may have begun meanwhile, and its words are not.
    function letGo(s) {
      const mine = early;
      early = null;
      speaking = null;
      waiting = null;
      if (mine) mine.tail.then(() => (mine.on ? bar.heard(s.tabId, { final: mine.text }) : null)).catch(() => { /* it goes on with what it has */ });
    }

    // A sentence is over. They are sorted one at a time, in order.
    function onFinal(s, message) {
      const { n, text, failed } = message;
      const last = speaking && speaking.n === n ? speaking.text : '';
      if (last) speaking = null;
      if (n <= s.cut) { record(s, message, 'cut', 'rule'); return; }
      const mine = early && early.n === n ? early : null;
      if (mine) early = null;
      const words = String(text || (failed ? last : '')).trim();
      if (words && !message.stopOnly) waiting = { n, text: words };
      bar.said(s.tabId, (waiting || speaking || { text: '' }).text);
      if (!words && !mine) { record(s, message, 'ignore', 'rule'); return; }   // a noise
      unsorted += 1;
      sorting = sorting.then(() => settle(s, message, words, mine))
        .catch((error) => warn('A spoken sentence was not sorted', error))
        .then(() => {
          unsorted -= 1;
          begins = false;
          if (waiting && waiting.n === n) waiting = null;
          if (session !== s) return;
          bar.said(s.tabId, (speaking || waiting || { text: '' }).text);
          beginEarly(s);                   // the next one may have begun meanwhile
        });
    }

    async function settle(s, message, words, mine) {
      if (mine) await mine.tail;
      const on = !!mine && mine.on;        // the task began on the first words
      const working = !on && busy(s);
      const { what, note, by } = message.stopOnly ? await stopOr(s, words, working) : await sort(s, words, working);
      const cut = message.n <= s.cut;      // the user pressed Stop meanwhile
      const ends = what === 'ignore' || what === 'stop' || what === 'bye';
      // Before the page hears that it is sorted: a "stop" that began meanwhile is judged by what it knows then.
      if (!cut && !ends) {
        begins = true;
        tellWork(s);
      }
      record(s, message, cut ? 'cut' : what, cut ? 'rule' : by);
      if (cut) return;
      const mode = session === s;          // it may have ended while this was sorted
      if (ends) {
        if (on) await bar.drop(s.tabId);
        else if (what === 'stop' && working) await bar.stop(s.tabId);
        if (what === 'bye' && mode) {
          cancel();
          bar.push(s.tabId);
        }
        return;
      }
      if (on && await bar.heard(s.tabId, { final: words })) return;
      await bar.say(s.tabId, words, { later: what === 'next', note });
    }

    // Of a sentence that may be anybody's, only "stop" counts.
    async function stopOr(s, words, working) {
      const none = (by) => ({ what: 'ignore', note: '', by });
      if (!working) return none('rule');
      const sorted = await sort(s, words, working);
      return sorted.what === 'stop' ? sorted : none(sorted.by);
    }

    // What a finished sentence is, and who decided: { what, note, by }.
    async function sort(s, words, working) {
      const work = bar.work(s.tabId);
      if (!words || (speech.isFiller(words) && (working || !work.asked))) return { what: 'ignore', note: '', by: 'rule' };
      const about = working ? 'The task at work: ' + work.task.slice(0, 500)
        : !work.last ? 'No task yet.'
          : 'The last task, now ended: ' + work.last.slice(0, 300) + (work.end ? '\nHow the answer of FSB to it ended: ' + work.end : '');
      let id = null;
      const late = new Promise((resolve) => { id = setTimer(() => resolve(null), SORT_MS); });
      // The model that sorts is the one that runs the tasks, at the same place.
      const provider = s.engine.engine;
      const apiKey = provider === models.TRIAL ? await trialId() : await openKey(provider);
      const asked = Promise.resolve(deps.ask({
        providerKey: provider, model: loopModel(provider), apiKey, reasoning: 'off',
        system: sortRules(working), text: about + '\n\nHeard: ' + words,
        maxTokens: SORT_TOKENS, ms: SORT_MS
      })).catch(() => null);
      asked.then((reply) => count(provider, loopModel(provider), reply));   // also an answer that came too late
      const answer = await Promise.race([late, asked]);
      clearTimer(id);
      const sorted = answer && answer.ok ? readSort(answer.text, working) : null;
      return sorted ? Object.assign(sorted, { by: 'model' }) : { what: working ? 'steer' : 'task', note: '', by: 'default' };
    }

    /** The user pressed Stop: what they are saying, and what is not sorted yet, was for that task. */
    function stopped(tabId) {
      const s = session;
      if (!s || s.mode !== 'continuous' || s.tabId !== tabId) return;
      s.cut = s.n;
      early = null;
      speaking = null;
      waiting = null;
      save();
      bar.said(tabId, '');
    }

    /** A task took its work to another tab, and the talk goes with it. */
    function moved(from, to) {
      if (!session || session.mode !== 'continuous' || session.tabId !== from) return;
      session.tabId = to;
      save();
    }

    // Nobody has spoken for five minutes. A task that works may still need a word.
    function onIdle(s) {
      if (busy(s) || unsorted || s.hearing) return;
      cancel();
      closedIn = s.tabId;
      setTimer(() => {
        if (closedIn !== s.tabId) return;
        closedIn = null;
        bar.push(s.tabId);
      }, OVER_MS);
      bar.push(s.tabId);
    }

    /** Continuous mode in a tab, for the pill: 'listening', 'hearing', 'closed' for a moment after it ended by itself, or null. */
    function live(tabId) {
      if (closedIn === tabId) return 'closed';
      const s = session;
      if (!s || s.mode !== 'continuous' || s.tabId !== tabId || s.phase !== 'on') return null;
      return s.hearing ? 'hearing' : 'listening';
    }

    // ---- from the offscreen document ------------------------------------------------------------

    const RECOGNITION = { 'not-allowed': 'blocked', 'audio-capture': 'no_mic', 'service-not-allowed': 'unsupported', network: 'speech_network', 'language-not-supported': 'speech_language' };
    // Why the microphone did not open, as the card that says so. `failed` is for
    // every other reason, and for a microphone that never answered.
    const FAILED = Object.assign({ no_mic: 'no_mic', busy: 'mic_busy', unsupported: 'unsupported', denied: 'mic_refused', failed: 'mic_failed' }, deps.micCards);

    // The bar does not hear of a voice that is not known to be the one.
    function hears(s, on) {
      if (s.hearing === on) return;
      s.hearing = on;
      bar.push(s.tabId);
    }

    async function onHost(message) {
      await ready();
      const s = session;
      if (!message) return;
      if (lesson && message.id === lesson.id) { await onLesson(message); return; }
      if (!s || message.id !== s.id) {
        // This worker slept or was updated while the user read, and the page that wanted it lost its port.
        if (message.type === 'learning') tell({ type: 'cancel', id: message.id });
        return;
      }
      const { used } = message;
      if (used) count(used.service, used.model, { input: used.input, output: used.output, cost: { total: used.usd } });
      // The host is there. While the microphone's owner asks the user, there is no hurry either.
      if (s.phase !== 'opening' || ['open', 'here', 'asking'].includes(message.type)) wait(0);
      switch (message.type) {
        case 'here':
        case 'open':
          if (s.phase !== 'opening') return;
          s.phase = 'on';
          save();
          bar.push(s.tabId);
          return;
        case 'failed':
          if (message.why === 'denied' && message.state) { await askPermission(message.state === 'denied'); return; }
          fail(FAILED[message.why] || FAILED.failed);
          return;
        case 'speech':
          if (message.on === true && message.n && s.mode === 'continuous') {
            s.n = message.n;
            tellWork(s);
          }
          hears(s, message.on === true && message.unknown !== true);
          save();
          return;
        case 'words':
          if (s.mode === 'continuous') onWords(s, message);
          else hear(message.n, String(message.text || ''));
          return;
        case 'unlocked':
          onUnlocked(s, message.off === true);
          return;
        case 'idle':
          if (s.mode === 'continuous') onIdle(s);
          return;
        case 'noise':
          if (deps.log) deps.log('Voice noise', { session: s.id, mode: s.mode, ...numbers(message) });
          return;
        case 'final':
          if (s.mode !== 'continuous') record(s, message, message.text ? 'text' : 'ignore', 'rule');
          if (s.mode === 'continuous') onFinal(s, message);
          else if (message.text) hear(message.n, String(message.text));
          else if (message.failed) s.problem = { why: 'clip_failed' };
          else if (s.parts.some((part) => part.n === message.n)) hear(message.n, '');   // it was no speech after all
          return;
        case 'refused': {
          const onTrial = message.service === models.TRIAL;
          // The trial's own reason. Without one, something in the way refused, and the trial is left alone for a while.
          const reason = !onTrial ? message.reason : trial.CONTRACT.GATEWAY_REASONS.includes(message.trial) ? message.trial : 'unavailable';
          const saved = store(onTrial
            ? { [trial.KEYS.state]: trial.applyRefusal(data[trial.KEYS.state], reason, message.resetsAt, now()) }
            : { [models.STORAGE_KEY]: models.refused(data[models.STORAGE_KEY], keys(), message.service, message.reason, message.model, now()) });
          // The card first: what was stored may end a session of continuous mode by itself (onSettings).
          fail('refused', { service: message.service, reason, next: (engines()[0] || { engine: 'none' }).engine });
          await saved;
          return;
        }
        case 'closed':
          // The last sentence still gets its place.
          if (s.mode === 'continuous') sorting = sorting.then(() => { if (session === s) onClosed(s, message); });
          else onClosed(s, message);
          return;
        default:
      }
    }

    function onClosed(s, message) {
      if (message.why === 'recognition') fail(RECOGNITION[message.reason] || 'speech_failed');
      else if (message.why === 'failing') fail('failing', { reason: message.reason });
      else if (message.why === 'mic_lost') fail('mic_lost');
      else over(s.problem);
    }

    /** What the text box draws: null without a mic, else { state, hearing, talk }; talk: continuous mode. */
    function mic(tabId) {
      if (!allowed()) return null;
      const s = session && session.tabId === tabId ? session : null;
      if (!s) return { state: 'idle', hearing: false };
      const state = s.phase === 'on' ? 'on' : s.phase === 'ending' ? 'ending' : 'starting';
      return Object.assign({ state, hearing: s.hearing }, s.mode === 'continuous' ? { talk: true } : {});
    }

    return {
      ready, press, accept, edited, closed, stopped, moved, mic, live, unlocked, opens, everyone, runsOn, servePort, setup, onGranted, onTabRemoved, onSettings, checkModels, autopilotOff,
      /** The tab whose microphone is on or opening, or null. */
      tab: () => (session ? session.tabId : null),
      // For tests.
      idle: () => queue, current: () => session
    };
  }

  const exported = { createVoice, readSort, PORT, KEY, NOTICES_KEY, TOGGLE, GRANTED, PERMISSION_PAGE, EARLY_WORDS, SORT_MS, OVER_MS, UNLOCKED_MS };
  root.FsbVoice = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
