/**
 * Voice input in the service worker (self.fsbVoice): what a press of the mic in
 * Heads up does, and what becomes of the words.
 *
 * The microphone itself is in the offscreen document (offscreen/voice-host.js,
 * which lists the messages both ways). This side picks the engine
 * (utils/voice-models.js), says where the audio goes before an engine is used
 * for the first time, gets the microphone grant, and puts the words in the
 * text box. The user sends them.
 *
 * One session at a time, tied to its tab. It lives in memory and in
 * chrome.storage.session, because the worker sleeps while nobody speaks and
 * the next word wakes it. The key goes to the offscreen document with the start
 * message and is not kept with the session.
 *
 * createVoice(deps) makes an instance. deps, all from background.js:
 *   chrome        runtime, storage and tabs;
 *   bar           utils/heads-up-controller.js: push, draft, setDraft, voiceCard;
 *   models, speech, hosted   FsbVoiceModels, FsbVoiceTranscribe, FsbTranscription;
 *   openHost()    opens the offscreen document;
 *   canAsk        false on builds without the built-in autopilot;
 *   warn(message, error), now, setTimer, clearTimer.
 *
 * One global: FsbVoice (also module.exports for tests).
 */
(function (root) {
  'use strict';

  const PORT = 'fsb-voice';
  const KEY = 'fsbVoice';
  const NOTICES_KEY = 'fsbVoiceNotices';     // the engines whose first-use card was answered
  const PERMISSION_PAGE = 'ui/microphone-permission.html';
  const GRANTED = 'fsb:microphone-permission-granted';
  const OPEN_MS = 10000;                     // the offscreen document has this long to open the microphone
  const STILL_MS = 1500;                     // and this long to say that a session is still on

  function createVoice(deps) {
    const { chrome: chromeApi, bar, models, speech, hosted } = deps;
    const now = deps.now || Date.now;
    const setTimer = deps.setTimer || ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = deps.clearTimer || ((id) => clearTimeout(id));
    const canAsk = deps.canAsk !== false;

    const SETTINGS = ['sttProvider', 'voiceInputEnabled', 'openrouterApiKey', 'openaiApiKey',
      'fsbVoiceId', 'fsbVoiceState', models.STORAGE_KEY, NOTICES_KEY];

    let data = {};             // the stored settings, kept up to date by onSettings
    let session = null;
    let port = null;           // to the offscreen document
    let loading = null;
    let queue = Promise.resolve();
    let timer = null;

    const warn = (message, error) => { if (deps.warn) deps.warn(message, error); };

    // Presses and the host's messages take their turn.
    function inTurn(work) {
      const turn = queue.then(work);
      queue = turn.catch((error) => warn('Voice input failed', error));
      return queue;
    }

    // ---- settings ----------------------------------------------------------------

    const keys = () => ({ openrouter: data.openrouterApiKey, openai: data.openaiApiKey });
    const allowed = () => canAsk && data.voiceInputEnabled === true;

    async function store(patch) {
      Object.assign(data, patch);
      try { await chromeApi.storage.local.set(patch); } catch (error) { warn('A voice setting was not saved', error); }
    }

    function ready() {
      if (!loading) {
        loading = (async () => {
          try { data = (await chromeApi.storage.local.get(SETTINGS)) || {}; } catch (_error) { data = {}; }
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
      if (session && !allowed()) cancel();
      return before !== allowed();
    }

    let checking = null;
    /** Reads what OpenRouter and OpenAI list, when that is due or asked for. */
    function checkModels({ force = false } = {}) {
      if (!canAsk) return Promise.resolve();
      if (checking) return checking;
      checking = (async () => {
        await ready();
        const services = force ? models.SERVICES : models.due(data[models.STORAGE_KEY], keys(), now());
        if (!services.length) return;
        const state = await models.check({ state: data[models.STORAGE_KEY], keys: keys(), now: now(), services, fetchImpl: deps.fetchImpl });
        await store({ [models.STORAGE_KEY]: state });
      })().finally(() => { checking = null; });
      return checking;
    }

    // One random ID per install, made for the first clip that goes to FSB's
    // server, which counts the free minutes by it.
    async function voiceId() {
      if (hosted.isVoiceId(data.fsbVoiceId)) return data.fsbVoiceId.toLowerCase();
      const id = hosted.newVoiceId();
      if (id) await store({ fsbVoiceId: id });
      return id;
    }

    const engines = () => models.route({
      provider: data.sttProvider, keys: keys(), state: data[models.STORAGE_KEY], now: now(), hosted: hosted.route(data.fsbVoiceState, now())
    });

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
          if (!port) adopt(chromeApi.runtime.connect({ name: PORT }));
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
      if (card) bar.voiceCard(s.tabId, card);
      else bar.push(s.tabId);
    }

    // Over at once, and what is still being heard is dropped. The bar is told by the caller.
    function cancel() {
      const s = session;
      if (!s) return;
      session = null;
      wait(0);
      save();
      tell({ type: 'cancel', id: s.id });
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
        if (engine === 'fsb') await store({ fsbVoiceState: hosted.withNoticeShown(data.fsbVoiceState) });
        else await store({ [NOTICES_KEY]: Object.assign({}, data[NOTICES_KEY], { [engine]: true }) });
        if (allowed() && !session) await begin(tabId);
      });
    }

    const noticeDue = (engine) => (engine === 'fsb'
      ? hosted.noticeDue(data.fsbVoiceState) : !(data[NOTICES_KEY] && data[NOTICES_KEY][engine] === true));

    async function begin(tabId) {
      checkModels().catch(() => {});       // for the next press
      const engine = engines()[0];
      if (noticeDue(engine.engine)) {
        bar.voiceCard(tabId, { why: 'first', engine: engine.engine });
        return;
      }
      session = {
        id: 'voice_' + now() + '_' + Math.random().toString(36).slice(2, 8), tabId, mode: 'dictate',
        engine, phase: 'opening', hearing: false, permissionTab: null, base: bar.draft(tabId), parts: []
      };
      await open();
    }

    async function open() {
      const s = session;
      s.phase = 'opening';
      save();
      bar.push(s.tabId);
      const engine = Object.assign({}, s.engine);
      if (engine.engine === 'fsb') engine.voiceId = await voiceId();
      else if (engine.engine !== 'browser') engine.key = keys()[engine.engine];
      await deps.openHost();
      if (session !== s) return;
      wait(OPEN_MS, () => { if (session === s && s.phase === 'opening') { cancel(); bar.voiceCard(s.tabId, { why: 'mic_failed' }); } });
      tell({ type: 'start', id: s.id, mode: s.mode, engine });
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

    // ---- from the offscreen document ------------------------------------------------------------

    const RECOGNITION = { 'not-allowed': 'blocked', 'audio-capture': 'no_mic', 'service-not-allowed': 'unsupported', network: 'speech_network', 'language-not-supported': 'speech_language' };
    const FAILED = { no_mic: 'no_mic', busy: 'mic_busy', unsupported: 'unsupported', denied: 'mic_refused' };

    async function onHost(message) {
      await ready();
      const s = session;
      if (!message || !s || message.id !== s.id) return;
      if (s.phase !== 'opening' || message.type === 'open' || message.type === 'here') wait(0);   // the host is there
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
          fail(FAILED[message.why] || 'mic_failed');
          return;
        case 'speech':
          s.hearing = message.on === true;
          save();
          bar.push(s.tabId);
          return;
        case 'words':
          hear(message.n, String(message.text || ''));
          return;
        case 'final':
          if (message.text) hear(message.n, String(message.text));
          else if (message.failed) s.problem = { why: 'clip_failed' };
          else if (s.parts.some((part) => part.n === message.n)) hear(message.n, '');   // it was no speech after all
          return;
        case 'hosted':
          await onHosted(s, message.reply);
          return;
        case 'refused':
          await store({ [models.STORAGE_KEY]: models.refused(data[models.STORAGE_KEY], keys(), message.service, message.reason, message.model, now()) });
          if (session !== s) return;
          fail('refused', { service: message.service, reason: message.reason, next: engines()[0].engine });
          return;
        case 'closed':
          if (message.why === 'recognition') fail(RECOGNITION[message.reason] || 'speech_failed');
          else if (message.why === 'failing') fail('failing', { reason: message.reason });
          else if (message.why === 'mic_lost') fail('mic_lost');
          else over(s.problem);
          return;
        default:
      }
    }

    // FSB's server metered the clip whatever became of it, so every reply counts.
    async function onHosted(s, reply) {
      if (!reply || reply.reason === 'aborted') return;
      const outcome = hosted.apply(data.fsbVoiceState, reply, now());
      await store({ fsbVoiceState: outcome.state });
      if (session !== s) return;
      if (reply.ok && reply.text) hear(1, reply.text);
      if (outcome.notice) s.problem = { why: outcome.notice, lost: !reply.ok };
      else if (outcome.error) s.problem = { why: 'clip_' + outcome.error };
    }

    /** What the bar draws: null without a mic, else { state, hearing }. */
    function mic(tabId) {
      if (!allowed()) return null;
      const s = session && session.tabId === tabId ? session : null;
      if (!s) return { state: 'idle', hearing: false };
      return { state: s.phase === 'on' ? 'on' : s.phase === 'ending' ? 'ending' : 'starting', hearing: s.hearing };
    }

    return {
      ready, press, accept, edited, closed, mic, servePort, onGranted, onTabRemoved, onSettings, checkModels,
      // For tests.
      idle: () => queue, current: () => session
    };
  }

  const exported = { createVoice, PORT, KEY, NOTICES_KEY, GRANTED, PERMISSION_PAGE };
  root.FsbVoice = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
